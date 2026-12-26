// إرسال الفواتير وإشعارات الاسترجاع إلى Zakaty أو الاستعلام عنها، من لوحة التحكم أو الإرسال التلقائي.
// الضمانات: قفل على المستند أثناء الاتصال، ومعرّف خارجي ثابت، والاستعلام قبل أي إعادة إرسال،
// فلا تُبلَّغ الفاتورة مرتين ولو انقطع الرد.
const crypto = require('crypto');
const Sale = require('../models/Sale');
const SaleItem = require('../models/SaleItem');
const SaleRefund = require('../models/SaleRefund');
const Tenant = require('../models/Tenant');
const { prepareZakatyInvoice, prepareZakatyCreditNote } = require('./zakatyIntegration');
const zakaty = require('./zakatyClient');

const FINAL_STATUSES = ['Accepted', 'AcceptedWithWarnings'];
const LOCK_MS = 120000;
// أخطاء في إعداد الربط وليست في الفاتورة: لا تُحسب محاولة فاشلة، وتُرسل بعد تصحيح الإعداد
const SETUP_CODES = ['SELLER_PROFILE_INCOMPLETE', 'EGS_UNIT_NOT_ACTIVE', 'NO_EGS_UNIT', 'EGS_UNIT_REQUIRED', 'TENANT_KEY_REQUIRED', 'UNAUTHORIZED', 'TENANT_ENVIRONMENT_MISMATCH'];

const presentStatus = (doc) => ({
  status: doc.zakaty?.status || 'NotSubmitted',
  externalInvoiceId: doc.zakaty?.externalInvoiceId || '',
  invoiceId: doc.zakaty?.invoiceId || '',
  submittedAt: doc.zakaty?.submittedAt || null,
  checkedAt: doc.zakaty?.checkedAt || null,
  lastError: doc.zakaty?.lastError || '',
});

const KINDS = {
  sale: { Model: Sale, label: 'الفاتورة', notFound: 'عملية البيع غير موجودة.' },
  refund: { Model: SaleRefund, label: 'الإشعار', notFound: 'إشعار الاسترجاع غير موجود.' },
};

const releaseLock = async (Model, id, tenantId, lockOwner, changes) => {
  const updates = Object.fromEntries(Object.entries(changes).map(([key, value]) => [`zakaty.${key}`, value]));
  const doc = await Model.findOneAndUpdate(
    { _id: id, tenantId, 'zakaty.lockOwner': lockOwner },
    { $set: updates, $unset: { 'zakaty.lockOwner': '', 'zakaty.lockExpiresAt': '' } },
    { returnDocument: 'after' },
  ).lean();
  if (!doc) throw new Error('تعذر تثبيت حالة المستند بعد الاتصال.');
  return doc;
};

const reply = (httpStatus, body) => ({ httpStatus, body });

/** المستند جاهز للإرسال؟ يرجع { payload } أو { error: reply } */
const buildPayload = async (kind, doc, tenant) => {
  if (kind === 'sale') {
    const items = await SaleItem.find({ tenantId: tenant._id, saleId: doc._id }).lean();
    return prepareZakatyInvoice({ tenant, sale: doc, items, baseUrl: process.env.ZAKATY_BASE_URL });
  }
  const sale = await Sale.findOne({ _id: doc.saleId, tenantId: tenant._id }).lean();
  if (!sale) return { ready: false, issues: ['الفاتورة الأصلية غير موجودة.'] };
  // الإشعار ينتظر قبول فاتورته الأصلية (قد تكون في الطريق)، وليس خطأ فيه
  if (!FINAL_STATUSES.includes(sale.zakaty?.status)) {
    return { ready: false, waiting: true, issues: [`أرسل الفاتورة الأصلية ${sale.invoiceNumber || ''} أولاً؛ الإشعار الدائن يُربط بها.`] };
  }
  return prepareZakatyCreditNote({ tenant, sale, refund: doc, baseUrl: process.env.ZAKATY_BASE_URL });
};

/**
 * auto: الإرسال التلقائي. يسجل سبب عدم الجاهزية على المستند حتى لا يُعاد كل دورة،
 * وخطأ إعداد الربط يوقف الإرسال التلقائي للصالون ويظهر له في الإعدادات.
 */
const processZakatyDocument = async ({ kind, id, tenantId, submit, auto = false }) => {
  const { Model, label, notFound } = KINDS[kind];
  let lockOwner = null;
  try {
    const doc = await Model.findOne({ _id: id, tenantId }).lean();
    if (!doc) return reply(404, { message: notFound });
    if (FINAL_STATUSES.includes(doc.zakaty?.status)) return reply(200, { zakaty: presentStatus(doc) });
    if (kind === 'sale' && doc.status !== 'Paid') return reply(409, { message: 'يجب إكمال دفع البيع قبل إرساله.' });

    const tenant = await Tenant.findById(tenantId).select('salonName taxSettings.taxNumber taxSettings.zakaty').lean();
    if (!tenant) return reply(404, { message: 'الصالون غير موجود.' });
    const config = tenant.taxSettings?.zakaty || {};
    if (!process.env.ZAKATY_BASE_URL || !config.apiKey) {
      return reply(409, { message: 'الصالون غير مربوط بالفوترة الإلكترونية. اربطه من الإعدادات.' });
    }
    if (submit && config.tenantId && config.setup?.status !== 'ready') {
      return reply(409, { message: 'أكمل تفعيل جهاز الفوترة برمز OTP من الإعدادات قبل الإرسال.' });
    }

    let payload = doc.zakaty?.payload;
    if (!payload) {
      if (!submit) return reply(409, { message: `لم يُرسل ${label} إلى Zakaty بعد.` });
      const prepared = await buildPayload(kind, doc, tenant);
      if (!prepared.ready) {
        if (auto && !prepared.waiting) {
          await Model.updateOne({ _id: id, tenantId, 'zakaty.payload': null }, {
            $set: { 'zakaty.lastError': prepared.issues.join(' ').slice(0, 500), 'zakaty.checkedAt': new Date() },
          });
        }
        return reply(409, { message: `${label} غير جاهز للإرسال.`, issues: prepared.issues });
      }
      payload = prepared.payload;
    }

    lockOwner = crypto.randomUUID();
    const now = new Date();
    const claimed = await Model.findOneAndUpdate(
      {
        _id: id, tenantId,
        ...(kind === 'sale' ? { status: 'Paid' } : {}),
        'zakaty.status': { $nin: FINAL_STATUSES },
        $or: [{ 'zakaty.lockExpiresAt': { $exists: false } }, { 'zakaty.lockExpiresAt': null }, { 'zakaty.lockExpiresAt': { $lte: now } }],
      },
      {
        $set: {
          'zakaty.status': 'Submitting',
          'zakaty.payload': payload,
          'zakaty.externalInvoiceId': payload.externalInvoiceId,
          'zakaty.lockOwner': lockOwner,
          'zakaty.lockExpiresAt': new Date(now.getTime() + LOCK_MS),
          'zakaty.lastError': '',
        },
        $inc: { 'zakaty.attempts': 1 },
      },
      { returnDocument: 'after' },
    ).lean();
    if (!claimed) {
      lockOwner = null;
      return reply(409, { message: `${label} قيد المعالجة أو مقبول بالفعل.` });
    }

    // أي محاولة سابقة: نسأل عن النتيجة أولاً، ولا نرسل إلا إذا لم يستلمها Zakaty
    let result = null;
    if (doc.zakaty?.attempts > 0 || !submit) result = await zakaty.getZakatyInvoiceStatus(tenant, payload.externalInvoiceId);
    if (!result && submit) result = await zakaty.submitZakatyInvoice(tenant, payload);

    if (!result) {
      const updated = await releaseLock(Model, id, tenantId, lockOwner, {
        status: 'Unknown', checkedAt: new Date(), lastError: `لم يُعثر على ${label} لدى Zakaty. يمكن إعادة الإرسال بالمعرّف نفسه.`,
      });
      return reply(202, { zakaty: presentStatus(updated) });
    }
    const updated = await releaseLock(Model, id, tenantId, lockOwner, zakaty.normalizeZakatyResult(result));
    return reply(200, { zakaty: presentStatus(updated) });
  } catch (error) {
    const summary = zakaty.summarizeZakatyError(error);
    if (lockOwner) {
      // مقبولة مسبقاً لدى Zakaty: نقرأ نتيجتها بدل تسجيل خطأ
      if (summary.code === 'INVOICE_ALREADY_ACCEPTED') {
        const tenant = await Tenant.findById(tenantId).select('taxSettings.zakaty').lean().catch(() => null);
        const doc = await Model.findById(id).select('zakaty.externalInvoiceId').lean().catch(() => null);
        const result = tenant && doc ? await zakaty.getZakatyInvoiceStatus(tenant, doc.zakaty.externalInvoiceId).catch(() => null) : null;
        if (result) {
          const updated = await releaseLock(Model, id, tenantId, lockOwner, zakaty.normalizeZakatyResult(result)).catch(() => null);
          if (updated) return reply(200, { zakaty: presentStatus(updated) });
        }
      }
      const setupProblem = SETUP_CODES.includes(summary.code);
      const status = setupProblem ? 'NotSubmitted'
        : summary.status === 409 ? 'Conflict'
          : summary.status >= 400 && summary.status < 500 && summary.status !== 429 ? 'Failed' : 'Unknown';
      await releaseLock(Model, id, tenantId, lockOwner, {
        status, checkedAt: new Date(),
        // خطأ الإعداد يُعرض في الإعدادات؛ المستند يبقى "لم يُرسل" فيُرسل تلقائياً بعد التصحيح
        lastError: setupProblem ? '' : summary.message,
        ...(setupProblem ? { payload: null, attempts: 0 } : {}),
      }).catch(() => {});
      if (setupProblem) {
        await Tenant.updateOne(
          { _id: tenantId, 'taxSettings.zakaty.setup.status': 'ready' },
          { $set: { 'taxSettings.zakaty.setup.status': 'attention', 'taxSettings.zakaty.setup.error': summary.message } },
        ).catch(() => {});
      }
    }
    return reply(summary.status === 409 ? 409 : summary.status === 429 ? 429 : 502, { message: summary.message });
  }
};

module.exports = { FINAL_STATUSES, presentStatus, processZakatyDocument };
