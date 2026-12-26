const test = require('node:test');
const assert = require('node:assert/strict');
const realClient = require('../src/services/zakatyClient');

const apiError = (status, code, details) => Object.assign(new Error(code), { response: { status, data: { code, message: code, details } } });

test('v2 setup: link once, wait for OTP, activate in one call, and survive lost responses', async () => {
  const tenantId = '507f1f77bcf86cd799439011';
  const seller = {
    legalName: 'شركة صالون الاختبار', crNumber: '1010000000', street: 'شارع الملك',
    buildingNumber: '١٢٣٤', district: 'العليا', additionalNumber: '5678', city: 'الرياض', postalCode: '12211',
  };
  const record = {
    _id: tenantId, salonName: 'صالون الاختبار',
    taxSettings: { taxNumber: '', zakaty: {
      apiKey: '', tenantId: '', egsUnitId: '', keyIssuingAt: null, sellerProfileSyncedAt: null,
      setup: { status: '', error: '', lockOwner: '', lockUntil: null, nextAttemptAt: null, readyAt: null },
      seller: {},
    } },
  };
  const calls = [];
  let activateLost = true;
  const clone = (value) => structuredClone(value);
  const get = (path) => path.split('.').reduce((value, part) => value?.[part], record);
  const set = (path, value) => {
    const parts = path.split('.');
    let target = record;
    for (const part of parts.slice(0, -1)) target = target[part] ||= {};
    target[parts.at(-1)] = value;
  };
  const matchesFilter = (filter) => {
    let ok = filter._id === tenantId;
    const status = get('taxSettings.zakaty.setup.status');
    const f = filter['taxSettings.zakaty.setup.status'];
    if (f?.$nin) ok &&= !f.$nin.includes(status);
    if (f?.$in) ok &&= f.$in.includes(status);
    if (typeof f === 'string') ok &&= f === status;
    if ('taxSettings.zakaty.setup.lockOwner' in filter) ok &&= get('taxSettings.zakaty.setup.lockOwner') === filter['taxSettings.zakaty.setup.lockOwner'];
    if ('taxSettings.zakaty.setup.readyAt' in filter) ok &&= get('taxSettings.zakaty.setup.readyAt') === filter['taxSettings.zakaty.setup.readyAt'];
    if (filter.$and) {
      const lockUntil = get('taxSettings.zakaty.setup.lockUntil');
      const nextAttempt = get('taxSettings.zakaty.setup.nextAttemptAt');
      ok &&= !lockUntil || lockUntil <= new Date();
      ok &&= !nextAttempt || nextAttempt <= new Date();
    }
    return ok;
  };
  const query = (value) => ({ select() { return this; }, lean: async () => (value ? clone(value) : null) });
  const Tenant = {
    findById: () => query(record),
    findOneAndUpdate: (filter, update) => {
      const ok = matchesFilter(filter);
      if (ok) Object.entries(update.$set || {}).forEach(([path, value]) => set(path, value));
      return query(ok ? record : null);
    },
    updateOne: async (filter, update) => {
      const ok = matchesFilter(filter);
      if (ok) Object.entries(update.$set || {}).forEach(([path, value]) => set(path, value));
      return { matchedCount: ok ? 1 : 0, modifiedCount: ok ? 1 : 0 };
    },
  };
  const device = { hasCsr: false, hasCompliance: false, ready: false };
  const client = {
    getProvisioningConfig: () => ({ apiKey: 'hidden', environment: 'production' }),
    connectZakatySalon: async (payload) => {
      calls.push('connect');
      assert.equal(payload.externalTenantId, tenantId);
      assert.equal(payload.tenant.crNumber, '1010000000');
      return { tenant: { id: 'zakaty-tenant-id' }, egsUnit: { id: 'zakaty-device-id' } };
    },
    issueZakatySalonKey: async () => {
      calls.push('issue');
      return { plaintextKey: 'salon-secret', apiKey: { id: 'salon-key-id' } };
    },
    saveZakatySellerProfile: async (zakatyTenantId, address) => {
      calls.push('profile');
      assert.equal(zakatyTenantId, 'zakaty-tenant-id');
      assert.deepEqual(address, {
        street: 'شارع الملك', buildingNumber: '1234', district: 'العليا', additionalNumber: '5678',
        city: 'الرياض', postalCode: '12211', country: 'SA',
      });
      return {};
    },
    activateZakatyDevice: async (tenant, otp) => {
      calls.push(otp ? `activate:${otp}` : 'activate');
      device.hasCsr = true;
      if (activateLost) { activateLost = false; throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }); }
      if (!device.hasCompliance) {
        if (!otp) throw apiError(400, 'OTP_REQUIRED');
        if (otp !== '123456') throw apiError(400, 'ACTIVATION_STEP_FAILED', { failedStep: 'request_compliance_csid' });
        device.hasCompliance = true;
      }
      device.ready = true;
      return { status: 'ready' };
    },
    summarizeZakatyError: realClient.summarizeZakatyError,
  };

  const replacements = [
    ['../src/models/Tenant', Tenant],
    ['../src/utils/encryption', { encrypt: (value) => `encrypted:${value}` }],
    ['../src/services/zakatyClient', client],
  ].map(([path, exports]) => [require.resolve(path), exports]);
  const originalCache = new Map(replacements.map(([path]) => [path, require.cache[path]]));
  const originalImmediate = global.setImmediate;
  const servicePath = require.resolve('../src/services/zakatySetupService');
  try {
    for (const [path, exports] of replacements) require.cache[path] = { id: path, filename: path, loaded: true, exports };
    delete require.cache[servicePath];
    global.setImmediate = () => 0;
    const setup = require(servicePath);

    await assert.rejects(
      setup.startZakatySetup(tenantId, { taxNumber: '300000000000003', seller: { ...seller, postalCode: '1221' } }),
      /الرمز البريدي 5 أرقام/,
    );

    const started = await setup.startZakatySetup(tenantId, { taxNumber: '300000000000003', seller });
    assert.equal(started.setupStatus, 'preparing');

    // الرد ضاع أثناء التفعيل: يبقى في التجهيز ويعيد المحاولة لاحقاً دون تكرار الربط أو المفتاح
    await setup.processZakatySetup(tenantId);
    assert.equal(get('taxSettings.zakaty.setup.status'), 'preparing');
    assert.ok(get('taxSettings.zakaty.setup.nextAttemptAt') > new Date());
    set('taxSettings.zakaty.setup.nextAttemptAt', null);
    await setup.processZakatySetup(tenantId);
    assert.equal(get('taxSettings.zakaty.setup.status'), 'awaiting_otp');
    assert.equal(get('taxSettings.zakaty.setup.error'), '');
    assert.equal(get('taxSettings.zakaty.apiKey'), 'encrypted:salon-secret');
    assert.deepEqual(calls, ['connect', 'issue', 'profile', 'activate', 'activate']);

    await assert.rejects(setup.submitZakatyOtp(tenantId, '12'), /OTP/);
    await assert.rejects(setup.submitZakatyOtp(tenantId, '000000'), /OTP/);
    assert.equal(get('taxSettings.zakaty.setup.status'), 'awaiting_otp', 'a rejected OTP asks for a new one');

    const done = await setup.submitZakatyOtp(tenantId, '١٢٣٤٥٦');
    assert.equal(done.setupStatus, 'ready');
    assert.ok(get('taxSettings.zakaty.setup.readyAt') instanceof Date);
    assert.deepEqual(calls.slice(5), ['activate:000000', 'activate:123456']);
    assert.equal(JSON.stringify(record).includes('123456'), false, 'the OTP is never stored');
    assert.equal(await setup.processZakatySetup(tenantId), false);
  } finally {
    global.setImmediate = originalImmediate;
    delete require.cache[servicePath];
    for (const [path] of replacements) {
      if (originalCache.get(path)) require.cache[path] = originalCache.get(path);
      else delete require.cache[path];
    }
  }
});

test('activation outcomes map provider answers to setup states', () => {
  const { activationOutcome } = require('../src/services/zakatySetupService');
  assert.equal(activationOutcome(null, {}).status, 'ready');
  assert.equal(activationOutcome(apiError(400, 'OTP_REQUIRED'), { hadOtp: false }).status, 'awaiting_otp');
  assert.equal(activationOutcome(apiError(409, 'COMPLIANCE_CHECK_FAILED'), {}).status, 'attention');
  const later = activationOutcome(apiError(502, 'UPSTREAM_ERROR'), { currentStatus: 'activating' });
  assert.equal(later.status, 'activating');
  assert.ok(later.nextAttemptAt > new Date());
});
