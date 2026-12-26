// الإرسال التلقائي لهيئة الزكاة: كل مبيعة مدفوعة بعد تفعيل جهاز الصالون تُرسل خلال دقائق
// (المبسطة يجب تبليغها خلال 24 ساعة)، والنتائج المعلّقة تُستعلم حتى تُحسم.
// المبيعات قبل التفعيل لا تُرسل تلقائياً، وتبقى أزرار الإرسال اليدوي في سجل المبيعات.
const Sale = require('../models/Sale');
const SaleRefund = require('../models/SaleRefund');
const Tenant = require('../models/Tenant');
const { processZakatyDocument } = require('./zakatyDocuments');

const PENDING_RECHECK_MS = 10 * 60 * 1000;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PER_TENANT = 15;

let running = false;

const dueDocuments = (Model, tenant, extra = {}) => {
  const now = Date.now();
  const since = new Date(Math.max(new Date(tenant.taxSettings.zakaty.setup.readyAt).getTime(), now - MAX_AGE_MS));
  const staleCheck = new Date(now - PENDING_RECHECK_MS);
  return Model.find({
    tenantId: tenant._id,
    createdAt: { $gte: since },
    ...extra,
    $or: [
      { 'zakaty.status': { $in: ['NotSubmitted', null] }, 'zakaty.payload': null, 'zakaty.lastError': { $in: ['', null] } },
      // نتيجة غير محسومة (انقطاع، أو بانتظار إعادة المحاولة لدى Zakaty، أو قفل انتهى)
      { 'zakaty.status': { $in: ['Unknown', 'RetryPending', 'Submitting'] }, 'zakaty.checkedAt': { $lte: staleCheck } },
      { 'zakaty.status': 'Submitting', 'zakaty.lockExpiresAt': { $lte: new Date(now) } },
    ],
  }).select('_id').sort({ createdAt: 1 }).limit(PER_TENANT).lean();
};

const runZakatyAutoSubmit = async () => {
  if (running) return 0;
  running = true;
  let processed = 0;
  try {
    const tenants = await Tenant.find({
      'taxSettings.zakaty.setup.status': 'ready',
      'taxSettings.zakaty.setup.readyAt': { $ne: null },
      'taxSettings.zakaty.apiKey': { $nin: ['', null] },
      deletedAt: null,
    }).select('_id taxSettings.zakaty.setup.readyAt').limit(50).lean();

    for (const tenant of tenants) {
      const sales = await dueDocuments(Sale, tenant, { status: 'Paid' });
      for (const sale of sales) {
        await processZakatyDocument({ kind: 'sale', id: sale._id, tenantId: tenant._id, submit: true, auto: true });
        processed += 1;
      }
      const refunds = await dueDocuments(SaleRefund, tenant);
      for (const refund of refunds) {
        await processZakatyDocument({ kind: 'refund', id: refund._id, tenantId: tenant._id, submit: true, auto: true });
        processed += 1;
      }
    }
  } catch (error) {
    console.error('Zakaty auto-submit failed:', error.message);
  } finally {
    running = false;
  }
  return processed;
};

module.exports = { runZakatyAutoSubmit };
