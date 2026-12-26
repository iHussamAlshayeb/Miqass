const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Sale = require('../src/models/Sale');
const Tenant = require('../src/models/Tenant');
const {
  verifyZakatySignature, parseExternalInvoiceId, handleZakatyWebhook,
} = require('../src/services/zakatyWebhook');

const SECRET = 'whsec-test-secret';
const TENANT = '507f1f77bcf86cd799439011';
const SALE = '507f1f77bcf86cd799439012';

const signed = (body, { secret = SECRET, id = 'delivery-1', ts = '2026-12-26T12:00:00.000Z', event = 'invoice.submission.updated' } = {}) => {
  const raw = JSON.stringify(body);
  const signature = `sha256=${crypto.createHmac('sha256', secret).update(`${ts}.${id}.${raw}`).digest('hex')}`;
  return {
    rawBody: raw,
    body,
    headers: { 'x-zatca-timestamp': ts, 'x-zatca-callback-id': id, 'x-zatca-signature': signature, 'x-zatca-event': event },
  };
};
const response = () => ({ status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('signatures follow the Zakaty contract and reject tampering', () => {
  const req = signed({ event: 'webhook.test' });
  const input = { rawBody: req.rawBody, timestamp: req.headers['x-zatca-timestamp'], callbackId: 'delivery-1', signature: req.headers['x-zatca-signature'], secret: SECRET };
  assert.equal(verifyZakatySignature(input), true);
  assert.equal(verifyZakatySignature({ ...input, rawBody: `${req.rawBody} ` }), false);
  assert.equal(verifyZakatySignature({ ...input, secret: 'other' }), false);
  assert.equal(verifyZakatySignature({ ...input, secret: '' }), false, 'no secret configured means nothing is trusted');
});

test('only Miqass invoice ids are recognised', () => {
  assert.deepEqual(parseExternalInvoiceId(`miqass:${TENANT}:${SALE}`), { tenantId: TENANT, id: SALE, kind: 'sale' });
  assert.deepEqual(parseExternalInvoiceId(`miqass:${TENANT}:refund:${SALE}`), { tenantId: TENANT, id: SALE, kind: 'refund' });
  assert.equal(parseExternalInvoiceId('ORDER-1001'), null);
  assert.equal(parseExternalInvoiceId(`miqass:${TENANT}:not-an-id`), null);
});

test('a signed result updates the sale once; forged or foreign results change nothing', async (t) => {
  process.env.ZAKATY_WEBHOOK_SECRET = SECRET;
  t.after(() => { delete process.env.ZAKATY_WEBHOOK_SECRET; });
  t.mock.method(Tenant, 'findById', () => ({ select: () => ({ lean: async () => ({ taxSettings: { zakaty: { tenantId: 'zk-tenant' } } }) }) }));
  const update = t.mock.method(Sale, 'updateOne', async () => ({ modifiedCount: 1 }));
  const log = t.mock.method(console, 'log', () => {});
  const invoice = { externalInvoiceId: `miqass:${TENANT}:${SALE}`, tenantId: 'zk-tenant', zatcaStatus: 'accepted', qrBase64: 'QR', invoiceId: 'zk-inv' };

  const ok = response();
  await handleZakatyWebhook(signed({ event: 'invoice.submission.updated', invoice }), ok);
  assert.equal(ok.statusCode, 200);
  assert.equal(update.mock.callCount(), 1);
  const [filter, change] = update.mock.calls[0].arguments;
  assert.deepEqual(filter['zakaty.status'], { $nin: ['Accepted', 'AcceptedWithWarnings'] }, 'an accepted invoice is final');
  assert.equal(change.$set['zakaty.status'], 'Accepted');
  assert.equal(change.$set['zakaty.qrBase64'], 'QR');

  const forged = response();
  await handleZakatyWebhook(signed({ event: 'invoice.submission.updated', invoice }, { secret: 'attacker' }), forged);
  assert.equal(forged.statusCode, 401);

  const foreign = response();
  await handleZakatyWebhook(signed({ event: 'invoice.submission.updated', invoice: { ...invoice, tenantId: 'someone-else' } }), foreign);
  assert.equal(foreign.statusCode, 200, 'acknowledged so it is not retried');
  assert.equal(update.mock.callCount(), 1);

  const ping = response();
  await handleZakatyWebhook(signed({ event: 'webhook.test' }, { event: 'webhook.test' }), ping);
  assert.equal(ping.statusCode, 200);
  assert.ok(log);
});
