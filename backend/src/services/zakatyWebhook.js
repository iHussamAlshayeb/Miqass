// نتائج الفواتير من Zakaty (Webhook موحد لمقص في API v2) وتسجيله.
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Sale = require('../models/Sale');
const SaleRefund = require('../models/SaleRefund');
const Tenant = require('../models/Tenant');
const zakaty = require('./zakatyClient');
const { isZakatyEnabled } = require('../utils/zakatySwitch');

const FINAL_STATUSES = ['Accepted', 'AcceptedWithWarnings'];
const WEBHOOK_PATH = '/api/webhooks/zatca';

const webhookSecret = () => String(process.env.ZAKATY_WEBHOOK_SECRET || '').trim();

/** x-zatca-signature = sha256=HMAC_SHA256_HEX(secret, "{timestamp}.{callback-id}.{raw body}") */
const verifyZakatySignature = ({ rawBody, timestamp, callbackId, signature, secret = webhookSecret() }) => {
  if (!secret || typeof rawBody !== 'string' || !timestamp || !callbackId || !signature) return false;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(`${timestamp}.${callbackId}.${rawBody}`).digest('hex')}`;
  const a = Buffer.from(String(signature));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// miqass:<tenantId>:<saleId>  أو  miqass:<tenantId>:refund:<refundId>
const parseExternalInvoiceId = (value) => {
  const parts = String(value || '').split(':');
  if (parts[0] !== 'miqass') return null;
  const [, tenantId, third, fourth] = parts;
  const isRefund = third === 'refund';
  const id = isRefund ? fourth : third;
  if (!mongoose.Types.ObjectId.isValid(tenantId) || !mongoose.Types.ObjectId.isValid(id) || parts.length !== (isRefund ? 4 : 3)) return null;
  return { tenantId, id, kind: isRefund ? 'refund' : 'sale' };
};

/** يطبق نتيجة الفاتورة. المقبول نهائي فلا يُستبدل، والنتيجة نفسها قد تصل أكثر من مرة */
const applyZakatyInvoiceUpdate = async (invoice) => {
  const target = parseExternalInvoiceId(invoice?.externalInvoiceId);
  if (!target) return { applied: false, reason: 'unknown_invoice' };
  const tenant = await Tenant.findById(target.tenantId).select('taxSettings.zakaty.tenantId').lean();
  // الفاتورة تخص منشأة هذا الصالون في Zakaty، وليست رسالة مزوّرة بمعرّف صالون آخر
  if (!tenant || (invoice.tenantId && tenant.taxSettings?.zakaty?.tenantId && invoice.tenantId !== tenant.taxSettings.zakaty.tenantId)) {
    return { applied: false, reason: 'tenant_mismatch' };
  }
  const Model = target.kind === 'refund' ? SaleRefund : Sale;
  const result = zakaty.normalizeZakatyResult(invoice);
  const changes = Object.fromEntries(Object.entries(result).map(([key, value]) => [`zakaty.${key}`, value]));
  const updated = await Model.updateOne(
    { _id: target.id, tenantId: target.tenantId, 'zakaty.externalInvoiceId': invoice.externalInvoiceId, 'zakaty.status': { $nin: FINAL_STATUSES } },
    { $set: changes },
  );
  return { applied: updated.modifiedCount > 0, status: result.status };
};

const handleZakatyWebhook = async (req, res) => {
  const valid = verifyZakatySignature({
    rawBody: req.rawBody,
    timestamp: req.headers['x-zatca-timestamp'],
    callbackId: req.headers['x-zatca-callback-id'],
    signature: req.headers['x-zatca-signature'],
  });
  if (!valid) return res.status(401).json({ received: false });
  const event = String(req.headers['x-zatca-event'] || req.body?.event || '');
  try {
    if (event === 'invoice.submission.updated' && req.body?.invoice) {
      const outcome = await applyZakatyInvoiceUpdate(req.body.invoice);
      if (outcome.applied) console.log(`🧾 [Zakaty] ${req.body.invoice.externalInvoiceId}: ${outcome.status}`);
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('Zakaty webhook error:', error.message);
    return res.status(500).json({ received: false });
  }
};

/**
 * يضبط Webhook مقص الافتراضي في Zakaty عند التشغيل (مرة لكل تغيير في العنوان).
 * يحتاج ZAKATY_WEBHOOK_SECRET (نفس ZATCA_CALLBACK_SIGNING_SECRET في Zakaty) وإلا لا يُسجَّل،
 * لأن مقص لن يستطيع التحقق من التوقيع، وتبقى النتائج تُقرأ بالاستعلام الدوري.
 */
const ensureZakatyWebhook = async () => {
  if (!isZakatyEnabled() || !webhookSecret()) return { configured: false, reason: 'disabled_or_no_secret' };
  const backend = String(process.env.BACKEND_URL || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(backend)) return { configured: false, reason: 'backend_not_https' };
  try { zakaty.getProvisioningConfig(); } catch { return { configured: false, reason: 'no_provisioning_key' }; }
  const wanted = `${backend}${WEBHOOK_PATH}`;
  const current = await zakaty.getZakatyWebhook().catch(() => null);
  if (current?.url === wanted) return { configured: true, changed: false, url: wanted };
  await zakaty.setZakatyWebhook(wanted);
  const test = await zakaty.testZakatyWebhook().catch((error) => ({ delivered: false, error: error.message }));
  console.log(`🧾 [Zakaty] Webhook ${wanted} ${test?.delivered ? 'يستقبل النتائج ✅' : `سُجل لكن الاختبار لم يصل (${test?.statusCode || test?.error || 'بدون رد'})`}`);
  return { configured: true, changed: true, url: wanted, delivered: !!test?.delivered };
};

module.exports = {
  WEBHOOK_PATH, verifyZakatySignature, parseExternalInvoiceId, applyZakatyInvoiceUpdate, handleZakatyWebhook, ensureZakatyWebhook,
};
