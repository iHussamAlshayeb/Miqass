const express = require("express");
const router = express.Router();
const rateLimit = require("../middlewares/rateLimit");
const { protect } = require("../middlewares/authMiddleware");
const { listTenantMessages, resendTenantMessage, getOutageSummary, resendOutageMessages } = require("../controllers/whatsappMessagesController");

const {
  getWhatsappProviders,
  saveWhatsiSettings,
  handleWhatsiWebhook,
  createWhatsappSession,
  getWhatsappSessionData,
  disconnectWhatsappSession,
  handleWhatsappWebhook,
} = require("../controllers/whatsappController");

const createSessionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  message: {
    message:
      "حاولت توليد الباركود عدة مرات. يرجى الانتظار 15 دقيقة ثم المحاولة 🛑",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const whatsiSettingsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { message: "محاولات كثيرة لحفظ إعدادات Whatsi. انتظر قليلاً ثم حاول مجدداً." },
  standardHeaders: true,
  legacyHeaders: false,
});

const webhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3000,
  message: { message: "Too many webhook requests" },
  standardHeaders: true,
  legacyHeaders: false,
});

router.post(
  "/create-session",
  protect,
  createSessionLimiter,
  createWhatsappSession,
);

router.get("/providers", protect, getWhatsappProviders);
// سجل رسائل الصالون وإعادة إرسال رسالة
router.get("/messages", protect, listTenantMessages);
// انقطاع رقم الصالون: حالة التنبيه، وإعادة إرسال ما فشل بعد عودة الاتصال
router.get("/outage", protect, getOutageSummary);
router.post("/outage/resend", protect, rateLimit({ windowMs: 10 * 60 * 1000, max: 3, standardHeaders: true, legacyHeaders: false, message: { message: "أعدت الإرسال للتو، انتظر قليلاً." } }), resendOutageMessages);
router.post("/messages/:id/resend", protect, rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { message: "محاولات كثيرة، انتظر دقيقة." } }), resendTenantMessage);
router.put("/whatsi", protect, whatsiSettingsLimiter, saveWhatsiSettings);
router.get("/session-data", protect, getWhatsappSessionData);
router.post("/disconnect", protect, disconnectWhatsappSession);
router.post("/webhook", webhookLimiter, handleWhatsappWebhook);
router.post("/whatsi/webhook/:tenantId", webhookLimiter, handleWhatsiWebhook);

module.exports = router;
