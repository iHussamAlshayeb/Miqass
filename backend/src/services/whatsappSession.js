// متابعة اتصال رقم واتساب الصالون بالوسيط.
// عندما يرفض الوسيط الإرسال لأن الرقم غير متصل نسجّل وقت الانقطاع مرة واحدة، فيظهر تنبيه
// في لوحة التحكم ويصل المالك بريد، وتتوقف المهام الآلية (التذكير، اشتقنالك، الحملات) بدل
// تكرار المحاولة كل دقائق. ويُمسح الانقطاع عند أول إرسال ناجح أو عندما يؤكد الوسيط عودة الجلسة.
const axios = require("axios");

const SESSION_ERROR_PATTERN = /session.{0,30}(not|dis)connect|not connected|logged ?out|no active session/i;
const CONNECTED_STATUSES = new Set(["CONNECTED", "WORKING"]);
const DISCONNECTED_STATUSES = new Set(["DISCONNECTED", "LOGGED_OUT", "NEED_SCAN", "EXPIRED", "FAILED"]);
const WASENDER_SESSIONS_URL = "https://www.wasenderapi.com/api/whatsapp-sessions";

const loadTenantModel = () => require("../models/Tenant");

const providerMessage = (error) => {
  const data = error?.response?.data;
  if (typeof data === "string") return data;
  return data?.message || data?.error || error?.message || "";
};

const isSessionDisconnectedError = (error) => SESSION_ERROR_PATTERN.test(String(providerMessage(error)));

const tenantIdOf = (tenant) => tenant?._id || tenant || null;

/** يسجّل الانقطاع مرة واحدة لكل حادثة ويرسل للمالك بريداً. يرجع true إن كانت حادثة جديدة. */
const markSessionDisconnected = async (tenant, { reason = "" } = {}) => {
  const tenantId = tenantIdOf(tenant);
  if (!tenantId) return false;
  const Tenant = loadTenantModel();
  try {
    const now = new Date();
    const result = await Tenant.updateOne(
      { _id: tenantId, "whatsappSettings.disconnectedAt": null },
      { $set: { "whatsappSettings.disconnectedAt": now, "whatsappSettings.sessionStatus": "DISCONNECTED" } },
    );
    if (!result.modifiedCount) return false;

    const owner = await Tenant.findById(tenantId).select("email ownerName salonName").lean();
    console.warn(`🔌 [واتساب] رقم صالون ${owner?.salonName || tenantId} غير متصل بالوسيط. تتوقف الرسائل الآلية حتى يُعاد الربط.${reason ? ` (${reason})` : ""}`);
    if (owner?.email) {
      // تحميل متأخر: خدمة البريد تقرأ متغيرات البيئة عند التحميل
      const { sendWhatsappDisconnectedEmail } = require("../utils/emailService");
      sendWhatsappDisconnectedEmail(owner.email, owner.ownerName, owner.salonName).catch(() => {});
    }
    return true;
  } catch (error) {
    console.error("تعذر تسجيل انقطاع واتساب:", error.message);
    return false;
  }
};

/** يمسح الانقطاع عند عودة الاتصال. يرجع true إن كان الرقم منقطعاً وعاد. */
const markSessionConnected = async (tenant) => {
  const tenantId = tenantIdOf(tenant);
  if (!tenantId) return false;
  try {
    const Tenant = loadTenantModel();
    const result = await Tenant.updateOne(
      { _id: tenantId, "whatsappSettings.disconnectedAt": { $ne: null } },
      { $set: { "whatsappSettings.disconnectedAt": null, "whatsappSettings.sessionStatus": "CONNECTED" } },
    );
    if (result.modifiedCount) {
      console.log(`🔌 [واتساب] عاد اتصال رقم الصالون ${tenant?.salonName || tenantId}.`);
      return true;
    }
  } catch (error) {
    console.error("تعذر تسجيل عودة اتصال واتساب:", error.message);
  }
  return false;
};

const isSessionDisconnected = (tenant) => Boolean(tenant?.whatsappSettings?.disconnectedAt);

/** يطبّق حالة جلسة وصلت من الوسيط (Webhook أو فحص) على علامة الانقطاع */
const applyProviderSessionStatus = async (tenant, rawStatus) => {
  const status = String(rawStatus || "").toUpperCase();
  if (CONNECTED_STATUSES.has(status)) return markSessionConnected(tenant);
  if (DISCONNECTED_STATUSES.has(status)) return markSessionDisconnected(tenant, { reason: `حالة الجلسة ${status}` });
  return false;
};

/**
 * فحص دوري للصالونات المنقطعة على WaSender: إذا عادت الجلسة (أعاد المالك الربط من تطبيق
 * الوسيط مباشرة) نمسح الانقطاع فتعود المهام الآلية دون انتظار رسالة يدوية.
 */
const probeDisconnectedSessions = async ({ limit = 50 } = {}) => {
  const token = String(process.env.WASENDER_MASTER_TOKEN || "").trim();
  if (!token) return 0;
  const Tenant = loadTenantModel();
  const tenants = await Tenant.find({
    "whatsappSettings.isEnabled": true,
    "whatsappSettings.disconnectedAt": { $ne: null },
    "whatsappSettings.provider": { $ne: "whatsi" },
    "whatsappSettings.sessionId": { $nin: [null, ""] },
  })
    .select("_id salonName whatsappSettings.sessionId")
    .limit(limit)
    .lean();

  let restored = 0;
  for (const tenant of tenants) {
    try {
      const response = await axios.get(`${WASENDER_SESSIONS_URL}/${encodeURIComponent(tenant.whatsappSettings.sessionId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 8000,
      });
      const status = String(response.data?.data?.status || "").toUpperCase();
      if (CONNECTED_STATUSES.has(status) && (await markSessionConnected(tenant))) restored += 1;
    } catch {
      // الفحص التالي يعيد المحاولة؛ لا نملأ السجل بأخطاء الشبكة
    }
  }
  return restored;
};

module.exports = {
  SESSION_ERROR_PATTERN,
  isSessionDisconnectedError,
  isSessionDisconnected,
  markSessionDisconnected,
  markSessionConnected,
  applyProviderSessionStatus,
  probeDisconnectedSessions,
};
