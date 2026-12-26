// عميل خدمة Zakaty (وسيط الفوترة الإلكترونية مع هيئة الزكاة) على API v2.
// مفتاحان، كلاهما في x-api-key ولا يخرجان من الخادم:
//  - مفتاح التهيئة (integration:manage) لمقص: ربط الصالون، إصدار مفتاحه، عنوانه، والـ Webhook
//  - مفتاح الصالون: تفعيل جهازه وإرسال فواتيره (الصالون مفهوم من المفتاح، لا يُرسل tenantId)
const axios = require('axios');
const fs = require('node:fs');
const { decrypt } = require('../utils/encryption');
const { isZakatyEnabled, zakatyDisabledError } = require('../utils/zakatySwitch');

const DEFAULT_TIMEOUT = 15000;
// التفعيل يصدر الشهادات ويرسل فواتير الامتثال لهيئة الزكاة في طلب واحد؛ أقل من حد Cloudflare (100 ثانية)
const ACTIVATE_TIMEOUT = 90000;

const getBaseUrl = () => {
  if (!isZakatyEnabled()) throw zakatyDisabledError();
  const raw = process.env.ZAKATY_BASE_URL;
  if (!raw) throw new Error('عنوان خدمة Zakaty غير مضبوط على الخادم.');
  const url = new URL(raw);
  if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('عنوان خدمة Zakaty غير صالح.');
  }
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:' &&
      !['localhost', '127.0.0.1', 'host.docker.internal'].includes(url.hostname) && url.hostname.includes('.')) {
    throw new Error('اتصال Zakaty الخارجي يجب أن يستخدم HTTPS.');
  }
  return url;
};

const getApiKey = (tenant) => {
  const stored = tenant?.taxSettings?.zakaty?.apiKey;
  const key = stored && decrypt(stored);
  if (!key) throw new Error('مفتاح Zakaty للصالون غير متوفر.');
  return key;
};

const getProvisioningConfig = () => {
  let apiKey = process.env.ZAKATY_PROVISIONING_API_KEY;
  let environment = process.env.ZAKATY_PROVISIONING_ENVIRONMENT;
  if (!apiKey && process.env.ZAKATY_PROVISIONING_CONFIG_FILE) {
    const config = JSON.parse(fs.readFileSync(process.env.ZAKATY_PROVISIONING_CONFIG_FILE, 'utf8'));
    apiKey = config.ZAKATY_PROVISIONING_API_KEY;
    environment = config.environment;
  }
  if (typeof apiKey !== 'string' || !apiKey.trim() ||
      !['sandbox', 'simulation', 'production'].includes(environment)) {
    throw new Error('مفتاح تهيئة Zakaty أو بيئته غير مضبوطين على الخادم.');
  }
  return { apiKey, environment };
};

const url = (path) => new URL(path, getBaseUrl()).href;
const enc = encodeURIComponent;

// get/post/put بدل axios(config) حتى تبقى الطلبات قابلة للمراقبة في الاختبارات
const send = (method, target, data, config) => (method === 'get'
  ? axios.get(target, config)
  : axios[method](target, data, config)).then((response) => response.data);

const provisioning = (method, path, data, timeout = DEFAULT_TIMEOUT) => send(method, url(path), data, {
  headers: { 'x-api-key': getProvisioningConfig().apiKey, 'content-type': 'application/json' },
  timeout,
});

const asTenant = (tenant, method, path, { data, params, requestId, timeout = DEFAULT_TIMEOUT } = {}) => send(method, url(path), data, {
  params,
  headers: {
    'x-api-key': getApiKey(tenant),
    'content-type': 'application/json',
    ...(requestId ? { 'x-request-id': requestId } : {}),
  },
  timeout,
});

// --- الربط (نفس مسارات v1 في توثيق v2) ---
const connectZakatySalon = (payload) => provisioning('post', '/api/onboarding/connect', payload);
const issueZakatySalonKey = (zakatyTenantId, name) =>
  provisioning('post', `/api/integration/tenants/${enc(zakatyTenantId)}/api-keys`, { name });
const revokeZakatySalonKey = (keyId) =>
  provisioning('post', `/api/integration/api-keys/${enc(keyId)}/revoke`, {}).then(() => undefined);

// --- v2 ---
/** عنوان البائع يُحفظ مرة واحدة في Zakaty (الاسم والرقم الضريبي والسجل من بيانات المنشأة) */
const saveZakatySellerProfile = (zakatyTenantId, address) =>
  provisioning('put', `/api/v2/tenants/${enc(zakatyTenantId)}/seller-profile`, address);

/**
 * تفعيل جهاز الصالون: CSR ثم شهادة الامتثال (تحتاج OTP من منصة فاتورة) ثم فواتير الامتثال
 * ثم شهادة الإنتاج. الخطوات المنجزة تُتخطى، فإعادة الطلب آمنة. بدون OTP يجهز CSR ويرد OTP_REQUIRED.
 */
const activateZakatyDevice = (tenant, otp) => asTenant(tenant, 'post',
  `/api/v2/egs-units/${enc(tenant.taxSettings.zakaty.egsUnitId)}/activate`,
  { data: otp ? { otp } : {}, timeout: ACTIVATE_TIMEOUT });

/** حساب الصالون كما يراه Zakaty: العنوان، الأجهزة، readyToInvoice، والخطوات الناقصة */
const getZakatyAccount = (tenant) => asTenant(tenant, 'get', '/api/v2/me');

const submitZakatyInvoice = (tenant, payload) => {
  // النتائج تصل للـ Webhook الافتراضي لمقص؛ callbackUrl لكل فاتورة لم يعد لازماً
  const { callbackUrl, ...body } = payload || {};
  return asTenant(tenant, 'post', '/api/v2/invoices', { data: body, requestId: body.externalInvoiceId });
};

const getZakatyInvoiceStatus = async (tenant, externalInvoiceId) => {
  try {
    return await asTenant(tenant, 'get', `/api/v2/invoices/${enc(externalInvoiceId)}`, { requestId: externalInvoiceId });
  } catch (error) {
    if (error.response?.status === 404) return null;
    throw error;
  }
};

const getZakatyWebhook = () => provisioning('get', '/api/v2/webhook');
const setZakatyWebhook = (webhookUrl) => provisioning('put', '/api/v2/webhook', { url: webhookUrl });
const testZakatyWebhook = () => provisioning('post', '/api/v2/webhook/test', {});

const normalizeZakatyResult = (result) => {
  const status = String(result?.zatcaStatus || 'unknown').toLowerCase();
  const states = {
    accepted: 'Accepted',
    accepted_with_warnings: 'AcceptedWithWarnings',
    rejected: 'Rejected',
    retry_pending: 'RetryPending',
    failed: 'Failed',
  };
  return {
    status: states[status] || 'Unknown',
    invoiceId: String(result?.invoiceId || ''),
    uuid: String(result?.uuid || ''),
    invoiceHash: String(result?.invoiceHash || ''),
    qrBase64: String(result?.qrBase64 || ''),
    submittedAt: result?.submittedAt ? new Date(result.submittedAt) : null,
    lastError: String(result?.lastSubmissionError || result?.submission?.errorMessage || '').slice(0, 500),
    checkedAt: new Date(),
  };
};

// رموز أخطاء v2 الثابتة بعبارة يفهمها صاحب الصالون
const CODE_MESSAGES = {
  VALIDATION_FAILED: 'بيانات غير مكتملة أو غير صحيحة.',
  UNAUTHORIZED: 'مفتاح Zakaty غير صالح أو أُلغي. ألغِ الربط ثم اربط الصالون من جديد.',
  FORBIDDEN: 'المفتاح لا يملك صلاحية هذه العملية.',
  TENANT_ACCESS_DENIED: 'المفتاح لا يخص هذه المنشأة.',
  TENANT_KEY_REQUIRED: 'الإرسال يحتاج مفتاح الصالون، وليس مفتاح التهيئة.',
  SELLER_PROFILE_INCOMPLETE: 'عنوان المنشأة ناقص في Zakaty. أكمله واحفظه من إعدادات الفوترة الإلكترونية.',
  EGS_UNIT_REQUIRED: 'للمنشأة أكثر من جهاز في Zakaty؛ حدد الجهاز.',
  NO_EGS_UNIT: 'لا يوجد جهاز فوترة للمنشأة في Zakaty.',
  EGS_UNIT_NOT_ACTIVE: 'جهاز الفوترة لم يُفعَّل بعد. أكمل الربط برمز OTP.',
  OTP_REQUIRED: 'أدخل رمز OTP من منصة فاتورة لإكمال التفعيل.',
  COMPLIANCE_CHECK_FAILED: 'لم تقبل هيئة الزكاة فواتير الامتثال. راجع بيانات المنشأة ثم أعد المحاولة.',
  IDEMPOTENCY_CONFLICT: 'الفاتورة أُرسلت سابقاً ببيانات مختلفة.',
  INVOICE_ALREADY_ACCEPTED: 'الفاتورة مقبولة مسبقاً لدى هيئة الزكاة.',
  INVOICE_NOT_FOUND: 'الفاتورة غير موجودة لدى Zakaty.',
  TENANT_ENVIRONMENT_MISMATCH: 'بيئة المنشأة في Zakaty لا تطابق إعداد الخادم.',
  WEBHOOK_URL_NOT_ALLOWED: 'رابط استقبال النتائج غير مقبول؛ يجب أن يكون HTTPS عاماً.',
  RATE_LIMITED: 'ضغط على خدمة Zakaty، حاول بعد قليل.',
  UPSTREAM_ERROR: 'تعذر الاتصال بهيئة الزكاة حالياً. أعد المحاولة لاحقاً بنفس الفاتورة.',
};

const zakatyErrorCode = (error) => String(error?.response?.data?.code || '');

const summarizeZakatyError = (error) => {
  const status = Number(error?.response?.status || error?.statusCode || error?.status || 0);
  const code = String(error?.response?.data?.code || '');
  const data = error?.response?.data || {};
  let message = CODE_MESSAGES[code] || String(data.message || error?.message || 'تعذر الاتصال بخدمة Zakaty.');
  if (code === 'VALIDATION_FAILED' && Array.isArray(data.issues) && data.issues.length) {
    const fields = data.issues.map((issue) => issue.path || issue.field).filter(Boolean).slice(0, 4).join('، ');
    if (fields) message = `${message} (${fields})`;
  }
  if (code === 'ACTIVATION_STEP_FAILED') {
    const step = data.details?.failedStep;
    message = step === 'request_compliance_csid'
      ? 'رفضت هيئة الزكاة رمز OTP. أنشئ رمزاً جديداً من منصة فاتورة وأدخله خلال صلاحيته.'
      : `توقف تفعيل الجهاز عند خطوة ${step || 'غير معروفة'}. أعد المحاولة؛ الخطوات المنجزة لا تتكرر.`;
  }
  return { status, code, message: message.slice(0, 300) };
};

module.exports = {
  getBaseUrl,
  getProvisioningConfig,
  connectZakatySalon,
  issueZakatySalonKey,
  revokeZakatySalonKey,
  saveZakatySellerProfile,
  activateZakatyDevice,
  getZakatyAccount,
  submitZakatyInvoice,
  getZakatyInvoiceStatus,
  getZakatyWebhook,
  setZakatyWebhook,
  testZakatyWebhook,
  normalizeZakatyResult,
  summarizeZakatyError,
  zakatyErrorCode,
};
