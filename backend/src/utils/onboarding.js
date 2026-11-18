// التهيئة الأولى للصالون: ما يلزم إكماله قبل أن تُفتح صفحة الحجز للعملاء

const DEFAULT_LOGO = "/default-logo.png";
const STEP_IDS = ["salon", "hours", "team", "services"];

const SETUP_PENDING_CODE = "SALON_SETUP_PENDING";
const SETUP_PENDING_MESSAGE = "هذا الصالون يجهّز صفحة الحجز الآن. جرّب مرة أخرى بعد قليل.";

const isOnboardingPending = (tenant) =>
  tenant?.onboarding?.required === true && !tenant?.onboarding?.completedAt;

const hasCustomLogo = (tenant) => {
  const logo = String(tenant?.branding?.logoUrl || "").trim();
  return Boolean(logo) && logo !== DEFAULT_LOGO;
};

/**
 * حالة كل خطوة. الخطوة تُعد مكتملة عندما تكون بياناتها صالحة، وساعات العمل
 * تحتاج تأكيداً صريحاً لأن لها قيماً افتراضية قد لا تناسب الصالون.
 */
const buildChecklist = (tenant, { barbersCount = 0, servicesCount = 0 } = {}) => {
  const steps = new Set(tenant?.onboarding?.steps || []);
  const salon = Boolean(
    String(tenant?.salonName || "").trim()
      && String(tenant?.ownerName || "").trim()
      && String(tenant?.settings?.contactPhone || "").trim()
      && hasCustomLogo(tenant),
  );
  return {
    salon,
    hours: steps.has("hours"),
    team: barbersCount > 0,
    services: servicesCount > 0,
  };
};

const isChecklistComplete = (checklist) => STEP_IDS.every((id) => checklist[id] === true);

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLOT_DURATIONS = [15, 20, 30, 45, 60];

const isValidTime = (value) => TIME_PATTERN.test(String(value || ""));

// رقم سعودي محلي 05XXXXXXXX أو دولي يبدأ بـ 966
const normalizeSaudiPhone = (value) => {
  const digits = String(value || "").replace(/\D/g, "");
  if (/^05\d{8}$/.test(digits)) return digits;
  if (/^9665\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
  if (/^5\d{8}$/.test(digits)) return `0${digits}`;
  return null;
};

const isHttpUrl = (value) => {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
};

module.exports = {
  DEFAULT_LOGO,
  STEP_IDS,
  SETUP_PENDING_CODE,
  SETUP_PENDING_MESSAGE,
  SLOT_DURATIONS,
  buildChecklist,
  hasCustomLogo,
  isChecklistComplete,
  isHttpUrl,
  isOnboardingPending,
  isValidTime,
  normalizeSaudiPhone,
};
