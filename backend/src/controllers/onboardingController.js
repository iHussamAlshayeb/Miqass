// التهيئة الأولى بعد التسجيل: بيانات الصالون، ساعات العمل، الحلاقون، الخدمات.
// تعمل فقط والصالون في مرحلة التهيئة؛ بعدها تُعدَّل البيانات من الإعدادات.
const mongoose = require("mongoose");
const Tenant = require("../models/Tenant");
const Barber = require("../models/Barber");
const Service = require("../models/Service");
const { compressLogoDataUri, isDataUriLogo, publicLogoUrl } = require("../utils/logoImage");
const { toPrice } = require("../utils/servicePricing");
const {
  SLOT_DURATIONS,
  buildChecklist,
  hasCustomLogo,
  isChecklistComplete,
  isHttpUrl,
  isOnboardingPending,
  isValidTime,
  normalizeSaudiPhone,
} = require("../utils/onboarding");

const MAX_BARBERS_FREE = 2;
const MAX_BARBERS = 30;
const MAX_SERVICES = 60;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const text = (value, max) => String(value ?? "").trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ message });

const TENANT_FIELDS = "salonName slug ownerName ownerPhone bio branding settings subscription onboarding";

const loadState = async (tenantId) => {
  const tenant = await Tenant.findById(tenantId).select(TENANT_FIELDS).lean();
  if (!tenant) return null;
  const [barbers, services] = await Promise.all([
    Barber.find({ tenantId: tenant._id }).select("name").sort({ createdAt: 1 }).lean(),
    Service.find({ tenantId: tenant._id, isActive: true, archivedAt: null })
      .select("name price duration")
      .sort({ createdAt: 1 })
      .lean(),
  ]);
  const checklist = buildChecklist(tenant, { barbersCount: barbers.length, servicesCount: services.length });
  const plan = tenant.subscription?.plan || "Free";
  return {
    tenant,
    body: {
      pending: isOnboardingPending(tenant),
      completedAt: tenant.onboarding?.completedAt || null,
      slug: tenant.slug,
      plan,
      maxBarbers: plan === "Free" ? MAX_BARBERS_FREE : MAX_BARBERS,
      salon: {
        salonName: tenant.salonName || "",
        ownerName: tenant.ownerName || "",
        ownerPhone: tenant.ownerPhone || "",
        contactPhone: tenant.settings?.contactPhone || "",
        locationUrl: tenant.settings?.locationUrl || "",
        bio: tenant.bio || "",
        primaryColor: tenant.branding?.primaryColor || "",
        logoUrl: hasCustomLogo(tenant) ? publicLogoUrl(tenant.slug, tenant.branding.logoUrl) : "",
      },
      hours: {
        startTime: tenant.settings?.startTime || "16:00",
        endTime: tenant.settings?.endTime || "22:00",
        slotDuration: tenant.settings?.slotDuration || 30,
        breakStart: tenant.settings?.breakStart || "",
        breakEnd: tenant.settings?.breakEnd || "",
      },
      barbers: barbers.map((b) => ({ _id: b._id, name: b.name })),
      services: services.map((s) => ({ _id: s._id, name: s.name, price: s.price, duration: s.duration })),
      checklist,
      ready: isChecklistComplete(checklist),
    },
  };
};

// كل عمليات الحفظ تمر من هنا: الصالون موجود وما زال في مرحلة التهيئة
const withPendingTenant = (handler) => async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.tenantId).select(TENANT_FIELDS);
    if (!tenant) return fail(res, 404, "الصالون غير موجود");
    if (!isOnboardingPending(tenant)) {
      return fail(res, 409, "اكتملت تهيئة الصالون. عدّل البيانات من الإعدادات.");
    }
    const handled = await handler(req, res, tenant);
    if (handled) return undefined;
    const state = await loadState(req.tenantId);
    return res.json(state.body);
  } catch (error) {
    if (error.statusCode) return fail(res, error.statusCode, error.message);
    if (error.code === 11000) return fail(res, 400, "يوجد اسم مكرر. استخدم أسماء مختلفة.");
    console.error("Onboarding Error:", error);
    return fail(res, 500, "تعذر حفظ البيانات. حاول مرة أخرى.");
  }
};

const getOnboarding = async (req, res) => {
  try {
    const state = await loadState(req.tenantId);
    if (!state) return fail(res, 404, "الصالون غير موجود");
    return res.json(state.body);
  } catch (error) {
    console.error("Onboarding Load Error:", error);
    return fail(res, 500, "تعذر تحميل بيانات التهيئة.");
  }
};

const saveSalon = withPendingTenant(async (req, res, tenant) => {
  const body = req.body || {};
  const salonName = text(body.salonName, 80);
  const ownerName = text(body.ownerName, 60);
  const contactPhone = normalizeSaudiPhone(body.contactPhone);
  const locationUrl = text(body.locationUrl, 500);
  const bio = text(body.bio, 300);
  const primaryColor = text(body.primaryColor, 7);

  if (!salonName) return fail(res, 400, "اكتب اسم الصالون.");
  if (!ownerName) return fail(res, 400, "اكتب اسم المدير.");
  if (!contactPhone) return fail(res, 400, "رقم التواصل يجب أن يكون رقم جوال سعودياً يبدأ بـ 05.");
  if (locationUrl && !isHttpUrl(locationUrl)) return fail(res, 400, "رابط الموقع يجب أن يبدأ بـ https://");
  if (primaryColor && !HEX_COLOR.test(primaryColor)) return fail(res, 400, "لون الصالون غير صالح.");

  const logo = body.logo;
  if (logo !== undefined && logo !== null && logo !== "") {
    if (!isDataUriLogo(logo)) return fail(res, 400, "ارفع الشعار كصورة PNG أو JPG أو WebP.");
    if (!tenant.branding) tenant.branding = {};
    tenant.branding.logoUrl = await compressLogoDataUri(logo);
  }
  if (!hasCustomLogo(tenant)) return fail(res, 400, "ارفع شعار الصالون.");

  tenant.salonName = salonName;
  tenant.ownerName = ownerName;
  tenant.bio = bio;
  if (primaryColor) tenant.branding.primaryColor = primaryColor;
  if (!tenant.settings) tenant.settings = {};
  tenant.settings.contactPhone = contactPhone;
  tenant.settings.locationUrl = locationUrl;
  await tenant.save();
  return false;
});

const saveHours = withPendingTenant(async (req, res, tenant) => {
  const body = req.body || {};
  const startTime = text(body.startTime, 5);
  const endTime = text(body.endTime, 5);
  const slotDuration = Number(body.slotDuration);
  const breakStart = text(body.breakStart, 5);
  const breakEnd = text(body.breakEnd, 5);

  if (!isValidTime(startTime) || !isValidTime(endTime)) return fail(res, 400, "حدّد وقت بداية الدوام ونهايته.");
  if (startTime === endTime) return fail(res, 400, "وقت النهاية يجب أن يختلف عن وقت البداية.");
  if (!SLOT_DURATIONS.includes(slotDuration)) return fail(res, 400, "اختر مدة الموعد من القائمة.");
  if (Boolean(breakStart) !== Boolean(breakEnd)) return fail(res, 400, "حدّد بداية الاستراحة ونهايتها معاً، أو اتركهما فارغين.");
  if (breakStart && (!isValidTime(breakStart) || !isValidTime(breakEnd) || breakStart === breakEnd)) {
    return fail(res, 400, "وقت الاستراحة غير صحيح.");
  }

  if (!tenant.settings) tenant.settings = {};
  Object.assign(tenant.settings, { startTime, endTime, slotDuration, breakStart, breakEnd });
  const steps = new Set(tenant.onboarding?.steps || []);
  steps.add("hours");
  tenant.onboarding.steps = [...steps];
  await tenant.save();
  return false;
});

// يُبقي المعرفات الموجودة كما هي، ويضيف الجديد ويحذف ما أزاله المالك (لا حجوزات قبل اكتمال التهيئة)
const syncList = async (Model, tenantId, items, toDoc, extraFilter = {}) => {
  const existing = await Model.find({ tenantId, ...extraFilter }).select("_id").lean();
  const existingIds = new Set(existing.map((doc) => String(doc._id)));
  const kept = [];
  for (const item of items) {
    const id = String(item._id || "");
    if (mongoose.Types.ObjectId.isValid(id) && existingIds.has(id)) {
      await Model.updateOne({ _id: id, tenantId }, { $set: toDoc(item) });
      kept.push(id);
    }
  }
  await Model.deleteMany({ tenantId, ...extraFilter, _id: { $nin: kept } });
  for (const item of items) {
    const id = String(item._id || "");
    if (!kept.includes(id)) await Model.create({ tenantId, ...toDoc(item) });
  }
};

const saveTeam = withPendingTenant(async (req, res, tenant) => {
  const list = Array.isArray(req.body?.barbers) ? req.body.barbers : null;
  const max = (tenant.subscription?.plan || "Free") === "Free" ? MAX_BARBERS_FREE : MAX_BARBERS;
  if (!list || list.length === 0) return fail(res, 400, "أضف حلاقاً واحداً على الأقل.");
  if (list.length > max) {
    return fail(res, 400, max === MAX_BARBERS_FREE
      ? "الباقة المجانية تسمح بحلاقين اثنين. يمكنك الترقية لاحقاً لإضافة المزيد."
      : `الحد الأقصى ${max} حلاقاً.`);
  }
  const barbers = list.map((b) => ({ _id: b?._id, name: text(b?.name, 40) }));
  if (barbers.some((b) => !b.name)) return fail(res, 400, "اكتب اسم كل حلاق.");
  const names = barbers.map((b) => b.name.toLowerCase());
  if (new Set(names).size !== names.length) return fail(res, 400, "أسماء الحلاقين يجب ألا تتكرر.");

  await syncList(Barber, tenant._id, barbers, (b) => ({ name: b.name, isActive: true }));
  return false;
});

const saveServices = withPendingTenant(async (req, res, tenant) => {
  const list = Array.isArray(req.body?.services) ? req.body.services : null;
  if (!list || list.length === 0) return fail(res, 400, "أضف خدمة واحدة على الأقل.");
  if (list.length > MAX_SERVICES) return fail(res, 400, `الحد الأقصى ${MAX_SERVICES} خدمة في التهيئة.`);
  const services = list.map((s) => ({
    _id: s?._id,
    name: text(s?.name, 60),
    price: toPrice(s?.price),
    duration: Number(s?.duration),
  }));
  if (services.some((s) => !s.name)) return fail(res, 400, "اكتب اسم كل خدمة.");
  if (services.some((s) => s.price === null)) return fail(res, 400, "اكتب سعراً صحيحاً لكل خدمة.");
  if (services.some((s) => !Number.isInteger(s.duration) || s.duration < 5 || s.duration > 480)) {
    return fail(res, 400, "مدة كل خدمة بين 5 دقائق و8 ساعات.");
  }
  const names = services.map((s) => s.name.toLowerCase());
  if (new Set(names).size !== names.length) return fail(res, 400, "أسماء الخدمات يجب ألا تتكرر.");

  await syncList(
    Service,
    tenant._id,
    services,
    (s) => ({ name: s.name, price: s.price, duration: s.duration, isActive: true }),
    { archivedAt: null },
  );
  return false;
});

const completeOnboarding = async (req, res) => {
  try {
    const state = await loadState(req.tenantId);
    if (!state) return fail(res, 404, "الصالون غير موجود");
    if (!state.body.pending) return res.json(state.body);
    if (!state.body.ready) {
      return res.status(400).json({ message: "أكمل الخطوات المتبقية أولاً.", checklist: state.body.checklist });
    }
    await Tenant.updateOne(
      { _id: req.tenantId, "onboarding.completedAt": null },
      { $set: { "onboarding.completedAt": new Date() } },
    );
    const next = await loadState(req.tenantId);
    return res.json(next.body);
  } catch (error) {
    console.error("Onboarding Complete Error:", error);
    return fail(res, 500, "تعذر إنهاء التهيئة. حاول مرة أخرى.");
  }
};

module.exports = {
  getOnboarding,
  saveSalon,
  saveHours,
  saveTeam,
  saveServices,
  completeOnboarding,
};
