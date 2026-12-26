// ربط صالون بـ Zakaty على API v2، على الخادم ويكمل بعد إغلاق الصفحة:
//   preparing   → ربط المنشأة والجهاز، إصدار مفتاح الصالون، حفظ العنوان، وتجهيز CSR
//   awaiting_otp → ينتظر رمز OTP من منصة فاتورة
//   activating  → التفعيل برمز OTP (شهادة الامتثال، فواتير الامتثال، شهادة الإنتاج)
//   ready       → الجهاز جاهز والإرسال التلقائي يعمل
//   attention   → خطأ يحتاج تصحيحاً (البيانات أو رمز OTP)، والمحاولة التالية يدوية
// كل خطوة في Zakaty آمنة للتكرار، والقفل يمنع عاملين على الصالون نفسه.
const crypto = require('node:crypto');
const Tenant = require('../models/Tenant');
const { encrypt } = require('../utils/encryption');
const {
  SELLER_FIELDS, normalizeSeller, prepareZakatyProvisioning, presentZakatyConfig, zakatySellerAddress, validateSeller,
} = require('./zakatyIntegration');
const {
  getProvisioningConfig, connectZakatySalon, issueZakatySalonKey, saveZakatySellerProfile,
  activateZakatyDevice, summarizeZakatyError,
} = require('./zakatyClient');

const WORKER_STATUSES = ['preparing', 'activating', 'finalizing'];
const ACTIVE_STATUSES = [...WORKER_STATUSES, 'awaiting_otp', 'ready'];
const LOCK_MS = 3 * 60 * 1000;
const RETRY_MS = 2 * 60 * 1000;

const setupError = (message, status = 409) => Object.assign(new Error(message), { status });
const loadTenant = (tenantId) => Tenant.findById(tenantId).select('salonName taxSettings').lean();
const isClientError = (status) => status >= 400 && status < 500;

const startZakatySetup = async (tenantId, input) => {
  const tenant = await loadTenant(tenantId);
  if (!tenant) throw setupError('الصالون غير موجود.', 404);
  const seller = normalizeSeller(input?.seller);
  const taxNumber = typeof input?.taxNumber === 'string' ? input.taxNumber.trim() : '';
  const { error, payload } = prepareZakatyProvisioning(tenant, seller, getProvisioningConfig().environment, taxNumber);
  if (error) throw setupError(error, 400);
  const config = tenant.taxSettings?.zakaty || {};
  if (config.tenantId && (config.registeredVatNumber !== taxNumber ||
      config.registeredCrNumber !== payload.tenant.crNumber ||
      config.seller?.legalName !== payload.tenant.name)) {
    throw setupError('بيانات المنشأة تختلف عن سجلها في Zakaty. ألغِ الربط أولاً إذا تغيرت الهوية.');
  }
  if (config.apiKey && !config.tenantId) throw setupError('يوجد مفتاح Zakaty يدوي من الإصدار السابق. ألغِ الربط ثم اربط من جديد.');
  if (config.keyIssuingAt) throw setupError('إصدار المفتاح السابق غير محسوم. راجع المسؤول قبل المحاولة مجدداً.');
  if (ACTIVE_STATUSES.includes(config.setup?.status)) return presentZakatyConfig(tenant);

  const changes = {
    'taxSettings.taxNumber': taxNumber,
    'taxSettings.zakaty.setup.status': 'preparing',
    'taxSettings.zakaty.setup.error': '',
    'taxSettings.zakaty.setup.nextAttemptAt': null,
    'taxSettings.zakaty.sellerProfileSyncedAt': null,
  };
  for (const key of SELLER_FIELDS) changes[`taxSettings.zakaty.seller.${key}`] = seller[key];
  const updated = await Tenant.findOneAndUpdate({
    _id: tenantId,
    'taxSettings.zakaty.setup.status': { $nin: ACTIVE_STATUSES },
  }, { $set: changes }, { returnDocument: 'after', select: 'taxSettings.zakaty' }).lean();
  if (!updated) return presentZakatyConfig(await loadTenant(tenantId));
  queueZakatySetup(tenantId);
  return presentZakatyConfig(updated);
};

const claimSetup = (tenantId, statuses) => {
  const now = new Date();
  const owner = crypto.randomUUID();
  return Tenant.findOneAndUpdate({
    _id: tenantId,
    'taxSettings.zakaty.setup.status': { $in: statuses },
    $and: [
      { $or: [{ 'taxSettings.zakaty.setup.lockUntil': null }, { 'taxSettings.zakaty.setup.lockUntil': { $lte: now } }] },
      { $or: [{ 'taxSettings.zakaty.setup.nextAttemptAt': null }, { 'taxSettings.zakaty.setup.nextAttemptAt': { $lte: now } }] },
    ],
  }, { $set: {
    'taxSettings.zakaty.setup.lockOwner': owner,
    'taxSettings.zakaty.setup.lockUntil': new Date(now.getTime() + LOCK_MS),
  } }, { returnDocument: 'after', select: 'salonName taxSettings' }).lean();
};

const updateClaimed = async (tenantId, owner, changes) => {
  const result = await Tenant.updateOne({ _id: tenantId, 'taxSettings.zakaty.setup.lockOwner': owner }, { $set: changes });
  if (!result.matchedCount) throw setupError('فُقد قفل تهيئة Zakaty.');
};

const finishClaim = async (tenantId, owner, { status, error = '', nextAttemptAt = null }) => {
  await updateClaimed(tenantId, owner, {
    'taxSettings.zakaty.setup.status': status,
    'taxSettings.zakaty.setup.error': error,
    'taxSettings.zakaty.setup.nextAttemptAt': nextAttemptAt,
    'taxSettings.zakaty.setup.lockOwner': '',
    'taxSettings.zakaty.setup.lockUntil': null,
  });
  // أول جاهزية فقط: العودة من تنبيه مؤقت لا تحرك بداية الإرسال التلقائي فتفوت مبيعات بينهما
  if (status === 'ready') {
    await Tenant.updateOne(
      { _id: tenantId, 'taxSettings.zakaty.setup.readyAt': null },
      { $set: { 'taxSettings.zakaty.setup.readyAt': new Date() } },
    );
  }
};

const issueKeyOnce = async (tenant, owner) => {
  const tenantId = tenant._id;
  const config = tenant.taxSettings.zakaty;
  if (config.keyIssuingAt) throw setupError('إصدار مفتاح الصالون غير محسوم ويحتاج مراجعة يدوية.');
  await updateClaimed(tenantId, owner, { 'taxSettings.zakaty.keyIssuingAt': new Date() });
  try {
    const result = await issueZakatySalonKey(config.tenantId, `Miqass salon ${tenantId}`);
    if (!result?.plaintextKey || !result?.apiKey?.id) throw setupError('Zakaty لم يعِد مفتاح الصالون ومعرّفه.');
    await updateClaimed(tenantId, owner, {
      'taxSettings.zakaty.apiKey': encrypt(result.plaintextKey),
      'taxSettings.zakaty.apiKeyId': result.apiKey.id,
      'taxSettings.zakaty.keyIssuingAt': null,
    });
  } catch (error) {
    // رفض صريح (4xx): لم يُصدر مفتاح فنحرر الحجز. انقطاع: النتيجة مجهولة فيبقى الحجز للمراجعة
    if (isClientError(Number(error.response?.status || 0))) {
      await updateClaimed(tenantId, owner, { 'taxSettings.zakaty.keyIssuingAt': null });
    }
    throw error;
  }
};

/** ربط المنشأة ومفتاحها وعنوانها (كل خطوة تُتخطى إن كانت منجزة) */
const ensureLinked = async (tenantId, owner) => {
  let tenant = await loadTenant(tenantId);
  let config = tenant.taxSettings.zakaty;
  if (!config.tenantId) {
    const { error, payload } = prepareZakatyProvisioning(tenant, config.seller, getProvisioningConfig().environment);
    if (error) throw setupError(error, 400);
    const result = await connectZakatySalon(payload);
    if (!result?.tenant?.id || !result?.egsUnit?.id) throw setupError('Zakaty لم يعِد معرّفات المنشأة والجهاز.');
    await updateClaimed(tenantId, owner, {
      'taxSettings.zakaty.tenantId': result.tenant.id,
      'taxSettings.zakaty.egsUnitId': result.egsUnit.id,
      'taxSettings.zakaty.registeredVatNumber': payload.tenant.vatNumber,
      'taxSettings.zakaty.registeredCrNumber': payload.tenant.crNumber,
    });
    tenant = await loadTenant(tenantId);
    config = tenant.taxSettings.zakaty;
  }
  if (!config.apiKey) {
    await issueKeyOnce(tenant, owner);
    tenant = await loadTenant(tenantId);
    config = tenant.taxSettings.zakaty;
  }
  if (!config.sellerProfileSyncedAt) {
    const sellerError = validateSeller(config.seller, true);
    if (sellerError) throw setupError(sellerError, 400);
    await saveZakatySellerProfile(config.tenantId, zakatySellerAddress(config.seller));
    await updateClaimed(tenantId, owner, { 'taxSettings.zakaty.sellerProfileSyncedAt': new Date() });
    tenant = await loadTenant(tenantId);
  }
  return tenant;
};

/** نتيجة طلب التفعيل إلى حالة الربط */
const activationOutcome = (error, { hadOtp, currentStatus }) => {
  if (!error) return { status: 'ready' };
  const provider = summarizeZakatyError(error);
  const httpStatus = Number(error.status || provider.status || 0);
  if (provider.code === 'OTP_REQUIRED') return { status: 'awaiting_otp', error: hadOtp ? provider.message : '' };
  // رمز OTP مرفوض: نعود لطلب رمز جديد بدل إيقاف الربط
  if (provider.code === 'ACTIVATION_STEP_FAILED' && error.response?.data?.details?.failedStep === 'request_compliance_csid' && isClientError(httpStatus)) {
    return { status: 'awaiting_otp', error: provider.message };
  }
  if (isClientError(httpStatus)) return { status: 'attention', error: provider.message };
  // انقطاع أو خطأ مؤقت: يكمل العامل بعد دقيقتين من الخطوة التي توقف عندها
  return {
    status: currentStatus === 'preparing' ? 'preparing' : 'activating',
    error: `${provider.message} ستُعاد المحاولة تلقائياً.`,
    nextAttemptAt: new Date(Date.now() + RETRY_MS),
  };
};

const runActivation = async (tenant, otp) => {
  try {
    await activateZakatyDevice(tenant, otp);
    return null;
  } catch (error) {
    return error;
  }
};

/** عامل الخلفية: يكمل الربط والتفعيل (بدون OTP، فإن كانت شهادة الامتثال ناقصة ينتظر الرمز) */
const processZakatySetup = async (tenantId) => {
  const claimed = await claimSetup(tenantId, WORKER_STATUSES);
  if (!claimed) return false;
  const owner = claimed.taxSettings.zakaty.setup.lockOwner;
  const currentStatus = claimed.taxSettings.zakaty.setup.status === 'preparing' ? 'preparing' : 'activating';
  let outcome;
  try {
    const tenant = await ensureLinked(tenantId, owner);
    outcome = activationOutcome(await runActivation(tenant, undefined), { hadOtp: false, currentStatus });
  } catch (cause) {
    const latest = await loadTenant(tenantId);
    if (latest?.taxSettings?.zakaty?.keyIssuingAt) {
      outcome = { status: 'attention', error: 'إصدار مفتاح الصالون غير محسوم. راجع مسؤول Zakaty قبل إعادة المحاولة.' };
    } else {
      outcome = activationOutcome(cause, { hadOtp: false, currentStatus });
    }
  }
  await finishClaim(tenantId, owner, outcome);
  return true;
};

const queueZakatySetup = (tenantId) => {
  setImmediate(() => processZakatySetup(tenantId).catch((error) => {
    console.error('Zakaty setup worker failed:', error.message);
  }));
};

/** رمز OTP من منصة فاتورة: التفعيل يتم في الطلب نفسه، والانقطاع يكمله العامل */
const submitZakatyOtp = async (tenantId, rawOtp) => {
  const otp = typeof rawOtp === 'string' ? rawOtp.trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)) : '';
  if (!/^\d{4,20}$/.test(otp)) throw setupError('رمز OTP أرقام فقط كما يظهر في منصة فاتورة.', 400);
  const tenant = await claimSetup(tenantId, ['awaiting_otp']);
  if (!tenant) throw setupError('الربط لا ينتظر رمز OTP حالياً، أو تجري معالجة طلب آخر.');
  const owner = tenant.taxSettings.zakaty.setup.lockOwner;
  await updateClaimed(tenantId, owner, { 'taxSettings.zakaty.setup.status': 'activating', 'taxSettings.zakaty.setup.error': '' });
  const outcome = activationOutcome(await runActivation(tenant, otp), { hadOtp: true, currentStatus: 'activating' });
  await finishClaim(tenantId, owner, outcome);
  const config = presentZakatyConfig(await loadTenant(tenantId));
  if (outcome.status === 'awaiting_otp' || outcome.status === 'attention') {
    throw Object.assign(setupError(outcome.error || 'تعذر التفعيل.', 400), { config });
  }
  return config;
};

const processPendingZakatySetups = async () => {
  const now = new Date();
  const tenants = await Tenant.find({
    'taxSettings.zakaty.setup.status': { $in: WORKER_STATUSES },
    $and: [
      { $or: [{ 'taxSettings.zakaty.setup.lockUntil': null }, { 'taxSettings.zakaty.setup.lockUntil': { $lte: now } }] },
      { $or: [{ 'taxSettings.zakaty.setup.nextAttemptAt': null }, { 'taxSettings.zakaty.setup.nextAttemptAt': { $lte: now } }] },
    ],
  }).select('_id').sort({ 'taxSettings.zakaty.setup.nextAttemptAt': 1, _id: 1 }).limit(10).lean();
  for (const tenant of tenants) {
    await processZakatySetup(tenant._id).catch((error) => {
      console.error('Zakaty setup recovery failed:', error.message);
    });
  }
};

module.exports = {
  startZakatySetup, submitZakatyOtp, processZakatySetup, processPendingZakatySetups, activationOutcome,
};
