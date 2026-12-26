const express = require("express");
const router = express.Router();
const rateLimit = require("../middlewares/rateLimit");
// وسيط الفوترة الإلكترونية الوحيد: Zakaty (API v2)
const zatcaController = require("../controllers/zatcaController");
const { protect } = require("../middlewares/authMiddleware");
const { requireZakatyEnabled } = require("../utils/zakatySwitch");

const generalZatcaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { message: "تجاوزت الحد المسموح من الطلبات، يرجى المحاولة لاحقاً." },
  standardHeaders: true,
  legacyHeaders: false,
});

router.get('/zakaty/config', protect, zatcaController.getZakatyConfig);

router.use(generalZatcaLimiter);
// كل ما بعد هذا السطر يتصل بـ Zakaty أو يغيّر حالة الربط
router.use(requireZakatyEnabled);

router.put('/zakaty/config', protect, zatcaController.updateZakatyConfig);
router.delete('/zakaty/config', protect, zatcaController.disconnectZakatyConfig);
router.post('/zakaty/setup', protect, zatcaController.startAutomaticZakatySetup);
router.post('/zakaty/setup/otp', protect, zatcaController.completeAutomaticZakatySetup);
router.get('/zakaty/status', protect, zatcaController.getZakatyStatus);

module.exports = router;
