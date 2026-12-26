process.env.ZAKATY_ENABLED = "true"; // هذه الاختبارات تفحص الاتصال نفسه
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const fs = require('node:fs');
const { encrypt } = require('../src/utils/encryption');
const {
  getZakatyInvoiceStatus,
  submitZakatyInvoice,
  connectZakatySalon,
  issueZakatySalonKey,
  saveZakatySellerProfile,
  activateZakatyDevice,
  normalizeZakatyResult,
  summarizeZakatyError,
} = require('../src/services/zakatyClient');

const withEnv = async (vars, run) => {
  const previous = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  Object.assign(process.env, vars);
  try { return await run(); } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
};
const stub = (name, impl) => { const original = axios[name]; axios[name] = impl; return () => { axios[name] = original; }; };

test('invoices go to API v2 with the salon key, a stable id, and no per-invoice callback', async () => {
  const tenant = { taxSettings: { zakaty: { apiKey: encrypt('tenant-only-key'), egsUnitId: 'egs-1' } } };
  const payload = { externalInvoiceId: 'miqass:tenant:sale', invoiceNumber: 'POS-1', callbackUrl: 'https://old.example/cb' };
  const restorePost = stub('post', async (url, body, config) => {
    assert.equal(url, 'https://zakaty.example.test/api/v2/invoices');
    assert.equal(body.callbackUrl, undefined);
    assert.equal(body.externalInvoiceId, payload.externalInvoiceId);
    assert.equal(config.headers['x-api-key'], 'tenant-only-key');
    assert.equal(config.headers['x-request-id'], payload.externalInvoiceId);
    return { data: { zatcaStatus: 'accepted', invoiceId: 'provider-id' } };
  });
  const restoreGet = stub('get', async (url, config) => {
    if (url.endsWith('missing')) throw Object.assign(new Error('nf'), { response: { status: 404, data: { code: 'INVOICE_NOT_FOUND' } } });
    assert.equal(url, 'https://zakaty.example.test/api/v2/invoices/miqass%3Atenant%3Asale');
    assert.equal(config.headers['x-api-key'], 'tenant-only-key');
    return { data: { zatcaStatus: 'accepted', invoiceId: 'provider-id' } };
  });
  try {
    await withEnv({ ZAKATY_BASE_URL: 'https://zakaty.example.test' }, async () => {
      assert.equal((await submitZakatyInvoice(tenant, payload)).invoiceId, 'provider-id');
      assert.equal((await getZakatyInvoiceStatus(tenant, payload.externalInvoiceId)).invoiceId, 'provider-id');
      assert.equal(await getZakatyInvoiceStatus(tenant, 'missing'), null);
    });
  } finally { restorePost(); restoreGet(); }
});

test('the provisioning key links the salon and saves its address; the salon key activates the device', async () => {
  const tenant = { taxSettings: { zakaty: { apiKey: encrypt('salon-only'), egsUnitId: 'egs-1' } } };
  const previousRead = fs.readFileSync;
  fs.readFileSync = () => JSON.stringify({ ZAKATY_PROVISIONING_API_KEY: 'provisioning-only', environment: 'production' });
  const seen = [];
  const restorePost = stub('post', async (url, body, config) => {
    seen.push(url.replace('https://zakaty.example.test', ''));
    if (url.endsWith('/activate')) {
      assert.equal(config.headers['x-api-key'], 'salon-only');
      assert.deepEqual(body, { otp: '123456' });
      assert.ok(config.timeout >= 60000, 'activation runs the compliance invoices, so it waits longer');
      return { data: { status: 'ready' } };
    }
    assert.equal(config.headers['x-api-key'], 'provisioning-only');
    if (url.endsWith('/api/onboarding/connect')) return { data: { tenant: { id: 'zakaty-tenant' }, egsUnit: { id: 'device' } } };
    return { data: { apiKey: { id: 'key-id' }, plaintextKey: 'salon-only' } };
  });
  const restorePut = stub('put', async (url, body, config) => {
    seen.push(url.replace('https://zakaty.example.test', ''));
    assert.equal(config.headers['x-api-key'], 'provisioning-only');
    assert.equal(body.district, 'العليا');
    return { data: { sellerProfile: { complete: true } } };
  });
  try {
    await withEnv({ ZAKATY_BASE_URL: 'https://zakaty.example.test', ZAKATY_PROVISIONING_CONFIG_FILE: 'test-secret.json' }, async () => {
      await connectZakatySalon({ externalTenantId: 'salon-id' });
      assert.equal((await issueZakatySalonKey('zakaty-tenant', 'Miqass salon salon-id')).plaintextKey, 'salon-only');
      await saveZakatySellerProfile('zakaty-tenant', { street: 's', district: 'العليا' });
      assert.equal((await activateZakatyDevice(tenant, '123456')).status, 'ready');
    });
    assert.deepEqual(seen, [
      '/api/onboarding/connect',
      '/api/integration/tenants/zakaty-tenant/api-keys',
      '/api/v2/tenants/zakaty-tenant/seller-profile',
      '/api/v2/egs-units/egs-1/activate',
    ]);
  } finally { fs.readFileSync = previousRead; restorePost(); restorePut(); }
});

test('provider state is normalized without treating retry pending as accepted', () => {
  assert.equal(normalizeZakatyResult({ zatcaStatus: 'accepted_with_warnings' }).status, 'AcceptedWithWarnings');
  assert.equal(normalizeZakatyResult({ zatcaStatus: 'retry_pending' }).status, 'RetryPending');
  assert.equal(normalizeZakatyResult({ zatcaStatus: 'rejected' }).status, 'Rejected');
});

test('v2 error codes become clear Arabic messages', () => {
  const error = (status, data) => Object.assign(new Error('x'), { response: { status, data } });
  assert.match(summarizeZakatyError(error(409, { code: 'EGS_UNIT_NOT_ACTIVE', message: 'Device not activated' })).message, /OTP/);
  assert.equal(summarizeZakatyError(error(409, { code: 'EGS_UNIT_NOT_ACTIVE' })).code, 'EGS_UNIT_NOT_ACTIVE');
  assert.match(summarizeZakatyError(error(400, { code: 'ACTIVATION_STEP_FAILED', details: { failedStep: 'request_compliance_csid' } })).message, /OTP/);
  assert.match(summarizeZakatyError(error(400, { code: 'VALIDATION_FAILED', issues: [{ path: 'seller.postalCode' }] })).message, /seller\.postalCode/);
  assert.equal(summarizeZakatyError(new Error('socket hang up')).message, 'socket hang up');
});
