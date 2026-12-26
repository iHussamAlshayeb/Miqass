const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const Tenant = require("../src/models/Tenant");
const { encrypt } = require("../src/utils/encryption");
const { postText, getCampaignMessageInfo } = require("../src/utils/whatsapp");
const {
  isSessionDisconnectedError,
  applyProviderSessionStatus,
} = require("../src/services/whatsappSession");

const TENANT_ID = "64b000000000000000000001";
const salon = (extra = {}) => ({
  _id: TENANT_ID,
  salonName: "بالون",
  whatsappSettings: { provider: "wasender", isEnabled: true, apiKey: encrypt("k-1"), ...extra },
});

// يسجّل استدعاءات Tenant.updateOne ويحاكي أن التحديث غيّر وثيقة واحدة
const stubTenant = (t, { modified = 1 } = {}) => {
  const updates = [];
  const originals = { updateOne: Tenant.updateOne, findById: Tenant.findById };
  Tenant.updateOne = async (filter, update) => { updates.push({ filter, update }); return { modifiedCount: modified }; };
  Tenant.findById = () => ({ select() { return this; }, lean: async () => ({ salonName: "بالون", ownerName: "حسام", email: "" }) });
  const quiet = { warn: console.warn, log: console.log };
  console.warn = () => {}; console.log = () => {};
  t.after(() => { Object.assign(Tenant, originals); Object.assign(console, quiet); });
  return updates;
};

const sessionError = () => Object.assign(new Error("Request failed with status code 400"), {
  response: { status: 400, data: { success: false, message: "Your Whatsapp Session is not connected please connect your session first." } },
});

test("recognises the provider's disconnected-session refusals", () => {
  assert.equal(isSessionDisconnectedError(sessionError()), true);
  assert.equal(isSessionDisconnectedError(new Error("Your Whatsapp Session is not connected")), true);
  assert.equal(isSessionDisconnectedError({ response: { data: "session logged out" } }), true);
  assert.equal(isSessionDisconnectedError({ response: { data: { message: "The provided JID does not exist on WhatsApp." } } }), false);
  assert.equal(isSessionDisconnectedError(Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" })), false);
});

test("a disconnected-session refusal records the outage once and still fails the send", async (t) => {
  const updates = stubTenant(t);
  const original = axios.post;
  axios.post = async () => { throw sessionError(); };
  t.after(() => { axios.post = original; });

  await assert.rejects(() => postText(salon(), "k-1", { to: "966555555555", text: "hi" }));
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].filter, { _id: TENANT_ID, "whatsappSettings.disconnectedAt": null });
  assert.ok(updates[0].update.$set["whatsappSettings.disconnectedAt"] instanceof Date);
  assert.equal(updates[0].update.$set["whatsappSettings.sessionStatus"], "DISCONNECTED");
});

test("other provider errors do not mark the salon disconnected", async (t) => {
  const updates = stubTenant(t);
  const original = axios.post;
  axios.post = async () => { throw Object.assign(new Error("bad"), { response: { status: 422, data: { message: "The provided JID does not exist on WhatsApp." } } }); };
  t.after(() => { axios.post = original; });

  await assert.rejects(() => postText(salon(), "k-1", { to: "966555555555", text: "hi" }));
  assert.equal(updates.length, 0);
});

test("the first successful send after an outage clears it; normal sends touch nothing", async (t) => {
  const updates = stubTenant(t);
  const original = axios.post;
  axios.post = async () => ({ data: { success: true, data: { msgId: 1 } } });
  t.after(() => { axios.post = original; });

  await postText(salon(), "k-1", { to: "966555555555", text: "hi" });
  assert.equal(updates.length, 0, "connected salons cost no extra write");

  await postText(salon({ disconnectedAt: new Date() }), "k-1", { to: "966555555555", text: "hi" });
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].update.$set, { "whatsappSettings.disconnectedAt": null, "whatsappSettings.sessionStatus": "CONNECTED" });
});

test("provider session webhooks set and clear the outage", async (t) => {
  const updates = stubTenant(t);
  await applyProviderSessionStatus({ _id: TENANT_ID }, "logged_out");
  await applyProviderSessionStatus({ _id: TENANT_ID }, "connected");
  await applyProviderSessionStatus({ _id: TENANT_ID }, "connecting");
  assert.equal(updates.length, 2);
  assert.equal(updates[0].update.$set["whatsappSettings.sessionStatus"], "DISCONNECTED");
  assert.equal(updates[1].update.$set["whatsappSettings.sessionStatus"], "CONNECTED");
});

test("message info the provider will not give (422) stops being polled, quietly", async (t) => {
  const original = axios.get;
  axios.get = async () => { throw Object.assign(new Error("422"), { response: { status: 422, data: {} } }); };
  const warn = console.warn; let warned = false; console.warn = () => { warned = true; };
  t.after(() => { axios.get = original; console.warn = warn; });

  const info = await getCampaignMessageInfo("98784699", salon());
  assert.deepEqual(info, { unavailable: true });
  assert.equal(warned, false);
});

test("WaSender's 200 success:false 'session not connected' reply also records the outage", async (t) => {
  const updates = stubTenant(t);
  const original = axios.post;
  axios.post = async () => ({ data: { success: false, message: "Your Whatsapp Session is not connected please connect your session first." } });
  t.after(() => { axios.post = original; });

  const response = await postText(salon({ disconnectedAt: new Date(0) }), "k-1", { to: "966555555555", text: "hi" });
  assert.equal(response.data.success, false, "the caller still sees the refusal");
  assert.equal(updates.length, 1, "records the outage and does not clear it");
  assert.equal(updates[0].update.$set["whatsappSettings.sessionStatus"], "DISCONNECTED");
});

test("re-linking reuses the salon's existing WaSender session instead of creating another", async (t) => {
  const { createWhatsappSession } = require("../src/controllers/whatsappController");
  const updates = stubTenant(t);
  Tenant.findById = () => ({ select() { return this; }, lean: async () => ({ _id: TENANT_ID, slug: "balloon", whatsappSettings: { provider: "wasender", sessionId: "123499", apiKey: encrypt("k-1") } }) });
  const calls = [];
  const original = axios.post;
  axios.post = async (url) => { calls.push(url); return { data: { success: true } }; };
  t.after(() => { axios.post = original; });

  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await createWhatsappSession({ tenantId: TENANT_ID, body: { provider: "wasender" } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls, ["https://www.wasenderapi.com/api/whatsapp-sessions/123499/connect"]);
  assert.equal(updates[0].update.$set["whatsappSettings.sessionStatus"], "STARTING");
});

test("hitting the WaSender session limit returns a clear message", async (t) => {
  const { createWhatsappSession } = require("../src/controllers/whatsappController");
  stubTenant(t);
  Tenant.findById = () => ({ select() { return this; }, lean: async () => ({ _id: TENANT_ID, slug: "balloon", whatsappSettings: {} }) });
  const original = axios.post;
  const env = process.env.BACKEND_URL;
  process.env.BACKEND_URL = "https://www.miqass.app";
  axios.post = async () => { throw Object.assign(new Error("422"), { response: { status: 422, data: { success: false, message: "You have reached your WhatsApp session limit. Please upgrade your plan to add more sessions." } } }); };
  const err = console.error; console.error = () => {};
  t.after(() => { axios.post = original; process.env.BACKEND_URL = env; console.error = err; });

  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await createWhatsappSession({ tenantId: TENANT_ID, body: { provider: "wasender" } }, res);
  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /للحد الأقصى من الجلسات/);
});
