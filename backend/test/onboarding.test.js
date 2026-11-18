const test = require("node:test");
const assert = require("node:assert/strict");

const Tenant = require("../src/models/Tenant");
const {
  buildChecklist,
  isChecklistComplete,
  isOnboardingPending,
  normalizeSaudiPhone,
  isValidTime,
  isHttpUrl,
} = require("../src/utils/onboarding");
const { getTenantBySlug } = require("../src/controllers/tenantController");

test("only tenants created with required onboarding are gated", () => {
  assert.equal(isOnboardingPending({}), false, "old tenants are never gated");
  assert.equal(isOnboardingPending({ onboarding: {} }), false);
  assert.equal(isOnboardingPending({ onboarding: { required: true, completedAt: null } }), true);
  assert.equal(isOnboardingPending({ onboarding: { required: true, completedAt: new Date() } }), false);
});

test("checklist needs salon data with a real logo, confirmed hours, a barber and a service", () => {
  const base = {
    salonName: "صالون",
    ownerName: "حسام",
    settings: { contactPhone: "0551234567" },
    branding: { logoUrl: "/default-logo.png" },
    onboarding: { required: true, steps: [] },
  };
  let list = buildChecklist(base, { barbersCount: 1, servicesCount: 1 });
  assert.equal(list.salon, false, "default logo does not count");
  assert.equal(list.hours, false, "default hours must be confirmed");
  assert.equal(isChecklistComplete(list), false);

  list = buildChecklist(
    { ...base, branding: { logoUrl: "data:image/webp;base64,AAAA" }, onboarding: { required: true, steps: ["hours"] } },
    { barbersCount: 1, servicesCount: 1 },
  );
  assert.deepEqual(list, { salon: true, hours: true, team: true, services: true });
  assert.equal(isChecklistComplete(list), true);

  list = buildChecklist({ ...base, branding: { logoUrl: "x" }, onboarding: { steps: ["hours"] } }, { barbersCount: 0, servicesCount: 2 });
  assert.equal(list.team, false);
});

test("input helpers", () => {
  assert.equal(normalizeSaudiPhone("055 123 4567"), "0551234567");
  assert.equal(normalizeSaudiPhone("+966551234567"), "0551234567");
  assert.equal(normalizeSaudiPhone("551234567"), "0551234567");
  assert.equal(normalizeSaudiPhone("0151234567"), null);
  assert.equal(isValidTime("09:30"), true);
  assert.equal(isValidTime("24:00"), false);
  assert.equal(isValidTime("9:30"), false);
  assert.equal(isHttpUrl("https://maps.app.goo.gl/x"), true);
  assert.equal(isHttpUrl("javascript:alert(1)"), false);
});

test("public booking page is closed while onboarding is pending", async () => {
  const original = Tenant.findOne;
  Tenant.findOne = () => ({
    select() { return this; },
    async lean() { return { _id: "t1", slug: "new", salonName: "جديد", onboarding: { required: true, completedAt: null } }; },
  });
  try {
    const res = {
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    await getTenantBySlug({ params: { slug: "new" } }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, "SALON_SETUP_PENDING");
    assert.equal(res.body.tenant, undefined);
  } finally {
    Tenant.findOne = original;
  }
});
