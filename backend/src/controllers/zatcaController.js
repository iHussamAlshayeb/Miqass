// إعدادات الفوترة الإلكترونية للصالون عبر Zakaty (API v2)
const { isZakatyEnabled } = require('../utils/zakatySwitch');
const Tenant = require('../models/Tenant');
const {
  ADDRESS_FIELDS, normalizeSeller, presentZakatyConfig, validateZakatyConfig, zakatySellerAddress,
} = require('../services/zakatyIntegration');
const {
  getProvisioningConfig, revokeZakatySalonKey, saveZakatySellerProfile, getZakatyAccount, summarizeZakatyError,
} = require('../services/zakatyClient');
const { startZakatySetup, submitZakatyOtp } = require('../services/zakatySetupService');

const presentZakatyResponse = (tenant) => {
  let provisioningEnvironment = '';
  try { provisioningEnvironment = getProvisioningConfig().environment; } catch { /* غير مضبوط في بيئة التطوير */ }
  return {
    config: presentZakatyConfig(tenant),
    serviceConfigured: isZakatyEnabled() && !!process.env.ZAKATY_BASE_URL,
    serviceEnabled: isZakatyEnabled(),
    provisioningConfigured: !!provisioningEnvironment,
    provisioningEnvironment,
  };
};

const providerFailure = (res, error, fallbackStatus = 502) => {
  const provider = summarizeZakatyError(error);
  const status = Number(error.status || 0) || (provider.status >= 400 && provider.status < 500 ? provider.status : fallbackStatus);
  return res.status(status).json({ message: provider.message, code: provider.code || undefined, ...(error.config ? { config: error.config } : {}) });
};

const getZakatyConfig = async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.tenantId).select('taxSettings.zakaty taxSettings.taxNumber').lean();
    if (!tenant) return res.status(404).json({ message: 'الصالون غير موجود' });
    return res.json({ ...presentZakatyResponse(tenant), taxNumber: tenant.taxSettings?.taxNumber || '' });
  } catch {
    return res.status(500).json({ message: 'تعذر قراءة إعدادات Zakaty' });
  }
};

/**
 * حفظ العنوان الوطني للمنشأة. بعد الربط يُحفظ في Zakaty أولاً (seller profile) ثم محلياً،
 * حتى لا تختلف الفاتورة المطبوعة عن المرسلة. الاسم القانوني والسجل لا يتغيران بعد الربط.
 */
const updateZakatyConfig = async (req, res) => {
  try {
    const current = await Tenant.findById(req.tenantId).select('salonName taxSettings').lean();
    if (!current) return res.status(404).json({ message: 'الصالون غير موجود' });
    const config = current.taxSettings?.zakaty || {};
    const seller = normalizeSeller({
      ...req.body?.seller,
      ...(config.tenantId ? { legalName: config.seller?.legalName, crNumber: config.registeredCrNumber || config.seller?.crNumber } : {}),
    });
    const error = validateZakatyConfig({ seller });
    if (error) return res.status(400).json({ message: error });

    const changes = {};
    for (const key of ADDRESS_FIELDS) changes[`taxSettings.zakaty.seller.${key}`] = seller[key];
    if (!config.tenantId) {
      changes['taxSettings.zakaty.seller.legalName'] = seller.legalName;
      changes['taxSettings.zakaty.seller.crNumber'] = seller.crNumber;
    } else {
      await saveZakatySellerProfile(config.tenantId, zakatySellerAddress(seller));
      changes['taxSettings.zakaty.sellerProfileSyncedAt'] = new Date();
    }
    const tenant = await Tenant.findByIdAndUpdate(req.tenantId, { $set: changes }, {
      returnDocument: 'after', select: 'taxSettings.zakaty',
    }).lean();
    return res.json({
      message: config.tenantId ? 'تم حفظ العنوان في مقص وZakaty.' : 'تم حفظ العنوان.',
      config: presentZakatyConfig(tenant),
    });
  } catch (error) {
    return providerFailure(res, error);
  }
};

/**
 * فك الربط الكامل مع Zakaty: يُلغى مفتاح الصالون ثم تُمسح بيانات الربط المحلية
 * (المنشأة، الجهاز، الأرقام المسجلة، حالة التهيئة) حتى يمكن الربط من جديد ولو بهوية مختلفة.
 * يبقى الرقم الضريبي والعنوان لأنهما يُطبعان على الفاتورة، وتبقى الفواتير المرسلة كما هي.
 */
const disconnectZakatyConfig = async (req, res) => {
  try {
    const current = await Tenant.findById(req.tenantId).select('taxSettings.zakaty').lean();
    if (!current) return res.status(404).json({ message: 'الصالون غير موجود' });
    const config = current.taxSettings?.zakaty || {};
    const setup = config.setup || {};
    if (setup.lockUntil && new Date(setup.lockUntil) > new Date()) {
      return res.status(409).json({ message: 'خطوة من تجهيز الربط تعمل الآن. حاول بعد دقيقة.' });
    }
    if (config.keyIssuingAt) return res.status(409).json({ message: 'إصدار المفتاح غير محسوم. راجع المسؤول قبل الفصل.' });
    if (config.apiKeyId) await revokeZakatySalonKey(config.apiKeyId);

    const tenant = await Tenant.findByIdAndUpdate(req.tenantId, {
      $set: {
        'taxSettings.zakaty.apiKey': '',
        'taxSettings.zakaty.apiKeyId': '',
        'taxSettings.zakaty.tenantId': '',
        'taxSettings.zakaty.egsUnitId': '',
        'taxSettings.zakaty.registeredVatNumber': '',
        'taxSettings.zakaty.registeredCrNumber': '',
        'taxSettings.zakaty.keyIssuingAt': null,
        'taxSettings.zakaty.sellerProfileSyncedAt': null,
        'taxSettings.zakaty.setup': {
          status: '', error: '', lockOwner: '', lockUntil: null, nextAttemptAt: null, complianceCheckedAt: null, readyAt: null,
        },
      },
    }, { returnDocument: 'after', select: 'taxSettings.zakaty' }).lean();
    if (!tenant) return res.status(404).json({ message: 'الصالون غير موجود' });
    return res.json({
      message: 'تم إلغاء الربط مع Zakaty. توقف إرسال الفواتير، وبقيت الفواتير المرسلة سابقاً كما هي. يمكنك الربط من جديد في أي وقت.',
      config: presentZakatyConfig(tenant),
    });
  } catch {
    return res.status(502).json({ message: 'تعذر إلغاء المفتاح من Zakaty، فلم يُلغَ الربط. حاول مرة أخرى.' });
  }
};

const startAutomaticZakatySetup = async (req, res) => {
  try {
    const config = await startZakatySetup(req.tenantId, req.body);
    return res.status(202).json({ message: 'بدأ ربط الصالون. ستظهر خانة رمز OTP عند جاهزية الجهاز.', config });
  } catch (error) {
    return providerFailure(res, error);
  }
};

const completeAutomaticZakatySetup = async (req, res) => {
  try {
    const config = await submitZakatyOtp(req.tenantId, req.body?.otp);
    const message = config.setupStatus === 'ready'
      ? 'اكتمل التفعيل. الفواتير الجديدة تُرسل لهيئة الزكاة تلقائياً.'
      : 'استُلم الرمز ويكمل التفعيل على الخادم.';
    return res.json({ message, config });
  } catch (error) {
    return providerFailure(res, error);
  }
};

/** حالة الصالون كما يراها Zakaty: جاهزية الإرسال، الأجهزة، والخطوات الناقصة */
const getZakatyStatus = async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.tenantId).select('taxSettings.zakaty').lean();
    if (!tenant?.taxSettings?.zakaty?.apiKey) return res.status(409).json({ message: 'اربط الصالون أولاً.' });
    const account = await getZakatyAccount(tenant);
    return res.json({
      readyToInvoice: !!account.readyToInvoice,
      sellerProfileComplete: !!account.sellerProfile?.complete,
      missing: account.sellerProfile?.missing || [],
      devices: (account.devices || []).map((d) => ({ name: d.name, status: d.status, ready: !!d.readyForInvoices })),
      environment: account.tenant?.environment || '',
    });
  } catch (error) {
    return providerFailure(res, error);
  }
};

module.exports = {
  getZakatyConfig,
  updateZakatyConfig,
  disconnectZakatyConfig,
  startAutomaticZakatySetup,
  completeAutomaticZakatySetup,
  getZakatyStatus,
};
