const Tenant = require("../models/Tenant");
const Barber = require("../models/Barber");
const Service = require("../models/Service");
const PromoCode = require("../models/PromoCode");
const SystemSettings = require("../models/SystemSettings");

const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const axios = require("axios");
const mongoose = require("mongoose");
const {
  sendWelcomeEmail,
  sendPasswordResetEmail,
} = require("../utils/emailService");

// مسارات الواجهة التي لا يجوز أن تكون رابط صالون
const RESERVED_SLUGS = new Set(["pos", "login", "register", "dashboard", "payment", "super-admin", "forgot-password", "reset-password", "kiosk", "rate", "barber", "tv", "maintenance", "api"]);

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72; // حد bcrypt الفعلي
const GENERIC_LOGIN_ERROR = "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
const GENERIC_RESET_MESSAGE =
  "إذا كان البريد مسجلاً لدينا، سيصلك رابط استعادة كلمة المرور خلال دقائق.";
// hash ثابت لمقارنة وهمية حتى لا يكشف زمن الرد وجود الحساب من عدمه
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("miqass-dummy-password", 10);

// يقبل النصوص فقط؛ أي كائن (مثل {"$ne": null}) يتحول إلى نص فارغ
const asString = (value) => (typeof value === "string" ? value.trim() : "");
const normalizeEmail = (value) => asString(value).toLowerCase();
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const isValidNewPassword = (password) =>
  typeof password === "string" &&
  password.length >= MIN_PASSWORD_LENGTH &&
  password.length <= MAX_PASSWORD_LENGTH;
const PASSWORD_RULE_MESSAGE = `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`;

// نخزن hash لرمز الاستعادة فقط، والرمز الأصلي يذهب في الرابط بالإيميل
const hashResetToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

const VALID_PLANS = ["Pro", "Premium"];
const VALID_BILLING_CYCLES = ["monthly", "annual"];

// الاشتراكات الجديدة سنوية فقط؛ "شهري" يبقى للتفعيل اليدوي من لوحة السوبر أدمن.
// honorPaidCycle: دفعة مكتملة لدى البوابة تُحترم مدتها كما دُفعت (مبلغها يُطابق بعدها)
const normalizeSubscriptionRequest = (plan, billingCycle, { honorPaidCycle = false } = {}) => {
  const normalizedPlan = VALID_PLANS.includes(plan) ? plan : null;
  const normalizedBillingCycle = honorPaidCycle && VALID_BILLING_CYCLES.includes(billingCycle)
    ? billingCycle
    : "annual";

  if (!normalizedPlan) return null;
  return { plan: normalizedPlan, billingCycle: normalizedBillingCycle };
};

const findValidPromo = async (promoCodeId) => {
  if (!promoCodeId) return null;
  if (!mongoose.Types.ObjectId.isValid(promoCodeId)) return null;

  return PromoCode.findOne({
    _id: promoCodeId,
    isActive: true,
    expiryDate: { $gt: new Date() },
    $expr: { $lt: ["$usedCount", "$maxUses"] },
  }).lean();
};

const calculateSubscriptionPrice = async (plan, billingCycle, promo = null) => {
  const settings = await SystemSettings.findOne({ isGlobal: true }).lean();
  const pricing = settings?.pricing || { pro: 99, premium: 199 };
  const planKey = plan.toLowerCase();

  let price = Number(pricing[planKey] || (plan === "Premium" ? 199 : 99));
  if (billingCycle === "annual") price *= 10;

  if (settings?.discount?.isActive) {
    const discountPercentage = Number(settings.discount.percentage || 0);
    price *= 1 - discountPercentage / 100;
  }

  if (promo) {
    if (promo.discountType === "percentage") {
      price *= 1 - Number(promo.discountValue || 0) / 100;
    } else if (promo.discountType === "fixed") {
      price -= Number(promo.discountValue || 0);
    }
  }

  return Math.max(0, Math.round(price));
};

const consumePromo = async (promoCodeId) => {
  if (!promoCodeId) return true;

  const result = await PromoCode.updateOne(
    {
      _id: promoCodeId,
      isActive: true,
      expiryDate: { $gt: new Date() },
      $expr: { $lt: ["$usedCount", "$maxUses"] },
    },
    { $inc: { usedCount: 1 } },
  );

  return result.modifiedCount === 1;
};

// 1. تسجيل صالون جديد
const registerTenant = async (req, res) => {
  try {
    const salonName = asString(req.body?.salonName);
    const slug = asString(req.body?.slug).toLowerCase();
    const ownerName = asString(req.body?.ownerName);
    const ownerPhone = asString(req.body?.ownerPhone);
    const email = normalizeEmail(req.body?.email);
    const { password } = req.body || {};

    if (!salonName || !slug || !ownerName || !ownerPhone || !isValidEmail(email)) {
      return res.status(400).json({ message: "يرجى تعبئة جميع البيانات بشكل صحيح." });
    }
    if (!isValidNewPassword(password)) {
      return res.status(400).json({ message: PASSWORD_RULE_MESSAGE });
    }
    if (RESERVED_SLUGS.has(slug)) {
      return res.status(400).json({ message: "رابط الصالون محجوز للنظام، اختر رابطاً آخر." });
    }

    const existingTenant = await Tenant.findOne({
      $or: [{ email }, { slug }],
    }).lean();
    if (existingTenant) {
      return res
        .status(400)
        .json({ message: "البريد الإلكتروني أو رابط الصالون مستخدم مسبقاً." });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newTenant = new Tenant({
      salonName,
      slug,
      ownerName,
      ownerPhone,
      email,
      password: hashedPassword,
      subscription: { plan: "Free", status: "Active" },
      // الصالونات الجديدة: الكشك يعمل على الأجهزة المفعّلة فقط
      kioskLockEnabled: true,
    });

    await newTenant.save();

    try {
      await Promise.all([
        Barber.create([
          { tenantId: newTenant._id, name: "كرسي 1", pin: "0000" },
          { tenantId: newTenant._id, name: "كرسي 2", pin: "1111" },
        ]),
        Service.create({
          tenantId: newTenant._id,
          name: "حلاقة أطفال",
          price: 30,
          duration: 30,
          category: "عام",
        }),
      ]);
    } catch (seedError) {
      console.error("⚠️ خطأ بسيط في حقن البيانات الافتراضية:", seedError);
    }

    sendWelcomeEmail(
      newTenant.email,
      newTenant.ownerName,
      newTenant.salonName,
    ).catch((err) => console.error("لم يتم إرسال بريد الترحيب:", err));

    const token = jwt.sign(
      { tenantId: newTenant._id },
      process.env.JWT_SECRET,
      { expiresIn: "7d" },
    );

    res.status(201).json({
      message: "تم إنشاء حسابك المجاني بنجاح! 🎉",
      token,
      tenant: { salonName: newTenant.salonName, slug: newTenant.slug },
    });
  } catch (error) {
    console.error("Register Error:", error);
    res.status(500).json({ message: "حدث خطأ في الخادم أثناء التسجيل" });
  }
};

// 2. التحقق من الدفع وتفعيل الترقية (من بوابة الدفع)
const verifyPaymentAndActivate = async (req, res) => {
  try {
    const { paymentId } = req.body;
    const tenantId = req.tenantId;

    const tenant = await Tenant.findById(tenantId);
    if (!tenant) return res.status(404).json({ message: "الصالون غير موجود" });

    const moyasarSecretKey = process.env.MOYASAR_SECRET_KEY;
    if (!moyasarSecretKey)
      return res.status(500).json({ message: "خطأ في إعدادات بوابة الدفع." });

    const gatewayResponse = await axios.get(
      `https://api.moyasar.com/v1/payments/${paymentId}`,
      { auth: { username: moyasarSecretKey, password: "" } },
    );

    if (gatewayResponse.data.status === "paid") {
      const metadata = gatewayResponse.data.metadata || {};
      if (String(metadata.tenantId || "") !== String(tenantId)) {
        return res
          .status(400)
          .json({ message: "بيانات الدفع لا تطابق حساب الصالون الحالي." });
      }

      const normalized = normalizeSubscriptionRequest(
        metadata.plan,
        metadata.billingCycle,
        { honorPaidCycle: true },
      );
      if (!normalized) {
        return res
          .status(400)
          .json({ message: "بيانات الباقة في عملية الدفع غير صالحة." });
      }

      const promoCodeId = metadata.promoCodeId || null;
      const promo = promoCodeId ? await findValidPromo(promoCodeId) : null;
      if (promoCodeId && !promo) {
        return res
          .status(400)
          .json({ message: "كود الخصم المرفق بعملية الدفع غير صالح." });
      }

      const expectedAmount = await calculateSubscriptionPrice(
        normalized.plan,
        normalized.billingCycle,
        promo,
      );
      const paidAmount = Number(gatewayResponse.data.amount || 0);

      if (expectedAmount <= 0 || paidAmount < expectedAmount * 100) {
        return res.status(400).json({
          message: "مبلغ الدفع لا يطابق قيمة الاشتراك المطلوبة.",
        });
      }

      const endDate = new Date();
      if (normalized.billingCycle === "annual") {
        endDate.setFullYear(endDate.getFullYear() + 1);
      } else {
        endDate.setMonth(endDate.getMonth() + 1);
      }

      tenant.subscription.plan = normalized.plan;
      tenant.subscription.status = "Active";
      tenant.subscription.endDate = endDate;
      tenant.subscription.billingCycle = normalized.billingCycle;
      await tenant.save();

      if (promoCodeId && !(await consumePromo(promoCodeId))) {
        console.error("فشل تحديث الكوبون بعد الدفع:", promoCodeId);
      }

      const token = jwt.sign({ tenantId: tenant._id }, process.env.JWT_SECRET, {
        expiresIn: "7d",
      });

      res.status(200).json({
        message: "تم تأكيد الدفع وترقية حسابك بنجاح! 🎉",
        token,
      });
    } else {
      res
        .status(400)
        .json({ message: "عذراً، عملية الدفع لم تكتمل أو تم رفضها من البنك." });
    }
  } catch (error) {
    res
      .status(500)
      .json({ message: "خطأ في الاتصال ببوابة الدفع، يرجى المحاولة لاحقاً." });
  }
};

// 3. التفعيل الفوري (إذا كان الكوبون مجاني 100%)
const freeActivation = async (req, res) => {
  try {
    const { plan, billingCycle, promoCodeId } = req.body;
    const tenantId = req.tenantId;

    const tenant = await Tenant.findById(tenantId);
    if (!tenant) return res.status(404).json({ message: "الصالون غير موجود" });

    const normalized = normalizeSubscriptionRequest(plan, billingCycle);
    if (!normalized) {
      return res.status(400).json({ message: "بيانات الباقة غير صالحة." });
    }

    const validPromo = await findValidPromo(promoCodeId);
    if (!validPromo) {
      return res.status(400).json({
        message: "عذراً، هذا الكود غير صالح، أو منتهي الصلاحية، أو نفدت كميته!",
      });
    }

    const finalPrice = await calculateSubscriptionPrice(
      normalized.plan,
      normalized.billingCycle,
      validPromo,
    );

    if (finalPrice > 0) {
      return res.status(400).json({
        message: "هذا الكود لا يغطي كامل قيمة الاشتراك ولا يصلح للتفعيل المجاني.",
      });
    }

    if (!(await consumePromo(promoCodeId))) {
      return res.status(400).json({
        message: "تعذر استخدام الكوبون لأنه استُخدم أو انتهت صلاحيته للتو.",
      });
    }

    const endDate = new Date();
    if (normalized.billingCycle === "annual") {
      endDate.setFullYear(endDate.getFullYear() + 1);
    } else {
      endDate.setMonth(endDate.getMonth() + 1);
    }

    tenant.subscription.plan = normalized.plan;
    tenant.subscription.status = "Active";
    tenant.subscription.endDate = endDate;
    tenant.subscription.billingCycle = normalized.billingCycle;
    await tenant.save();

    const token = jwt.sign({ tenantId: tenant._id }, process.env.JWT_SECRET, {
      expiresIn: "7d",
    });

    res.status(200).json({
      message: "تم تفعيل الاشتراك المجاني بنجاح! 🎁",
      token,
    });
  } catch (error) {
    res.status(500).json({ message: "خطأ في السيرفر أثناء التفعيل." });
  }
};

// 4. تسجيل الدخول
const loginTenant = async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    const tenant = email ? await Tenant.findOne({ email }).lean() : null;
    // نفس الرسالة ونفس زمن المعالجة تقريباً سواء كان الحساب موجوداً أم لا
    const isMatch = await bcrypt.compare(
      password,
      tenant?.password || DUMMY_PASSWORD_HASH,
    );
    if (!tenant || !isMatch || !password) {
      return res.status(401).json({ message: GENERIC_LOGIN_ERROR });
    }

    if (tenant.subscription.status === "Pending") {
      return res.status(403).json({
        message: "عذراً، يجب إكمال عملية الدفع لتفعيل الحساب.",
        requiresPayment: true,
        tenantId: tenant._id,
      });
    }

    if (tenant.subscription.status !== "Active") {
      return res
        .status(403)
        .json({ message: "عذراً، اشتراكك منتهي أو موقوف." });
    }

    const token = jwt.sign({ tenantId: tenant._id }, process.env.JWT_SECRET, {
      expiresIn: "7d",
    });

    res.status(200).json({
      message: "تم تسجيل الدخول بنجاح",
      token,
      tenant: { salonName: tenant.salonName, slug: tenant.slug },
    });
  } catch (error) {
    res.status(500).json({ message: "خطأ في الخادم أثناء تسجيل الدخول" });
  }
};

// 5. استلام طلب التحويل البنكي اليدوي
const submitBankTransfer = async (req, res) => {
  try {
    const { senderName, bankName, plan, billingCycle, promoCodeId } = req.body;
    const tenantId = req.tenantId;

    const normalized = normalizeSubscriptionRequest(plan, billingCycle);
    if (!normalized) {
      return res.status(400).json({ message: "بيانات الباقة غير صالحة." });
    }

    if (promoCodeId) {
      const promo = await findValidPromo(promoCodeId);
      if (!promo) {
        return res.status(400).json({
          message: "كود الخصم غير صالح أو انتهت صلاحيته.",
        });
      }
    }

    const tenant = await Tenant.findById(tenantId);
    if (!tenant) return res.status(404).json({ message: "الصالون غير موجود" });

    tenant.subscription.status = "Pending_Approval";
    tenant.subscription.plan = normalized.plan;
    tenant.subscription.billingCycle = normalized.billingCycle;

    await tenant.save();

    if (promoCodeId) {
      if (!(await consumePromo(promoCodeId))) {
        return res.status(400).json({
          message: "كود الخصم غير صالح أو انتهت صلاحيته.",
        });
      }
    }

    res.status(200).json({
      message: `تم استلام طلب الترقية لباقة (${normalized.plan}) الدفع (${normalized.billingCycle === "annual" ? "السنوي" : "الشهري"})، سيتم مراجعة الحوالة وتفعيل حسابك قريباً.`,
    });
  } catch (error) {
    console.error("❌ خطأ في إرسال الحوالة:", error);
    res.status(500).json({ message: "خطأ في الخادم أثناء إرسال طلب التحويل" });
  }
};

// 6. استعادة كلمة المرور
const forgotPassword = async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const tenant = isValidEmail(email) ? await Tenant.findOne({ email }) : null;

    // رد موحّد حتى لا يُستخدم هذا المسار لمعرفة الإيميلات المسجلة
    if (!tenant) return res.status(200).json({ message: GENERIC_RESET_MESSAGE });

    const resetToken = crypto.randomBytes(32).toString("hex");

    tenant.resetPasswordToken = hashResetToken(resetToken);
    tenant.resetPasswordExpires = Date.now() + 3600000; // 1 Hour
    await tenant.save();

    const resetLink = `${process.env.FRONTEND_URL}/reset-password/${resetToken}`;
    sendPasswordResetEmail(tenant.email, tenant.ownerName, resetLink).catch(
      (e) => console.error(e),
    );

    res.status(200).json({ message: GENERIC_RESET_MESSAGE });
  } catch (error) {
    console.error("Error in forgot password:", error);
    res.status(500).json({ message: "حدث خطأ أثناء معالجة الطلب." });
  }
};

// 7. تعيين كلمة المرور الجديدة
const resetPassword = async (req, res) => {
  try {
    const token = asString(req.params?.token);
    const { newPassword } = req.body || {};

    if (!/^[a-f0-9]{64}$/.test(token)) {
      return res
        .status(400)
        .json({ message: "رابط الاستعادة غير صالح أو انتهت صلاحيته." });
    }
    if (!isValidNewPassword(newPassword)) {
      return res.status(400).json({ message: PASSWORD_RULE_MESSAGE });
    }

    const tenant = await Tenant.findOne({
      resetPasswordToken: hashResetToken(token),
      resetPasswordExpires: { $gt: Date.now() },
    });

    if (!tenant)
      return res
        .status(400)
        .json({ message: "رابط الاستعادة غير صالح أو انتهت صلاحيته." });

    const salt = await bcrypt.genSalt(10);
    tenant.password = await bcrypt.hash(newPassword, salt);

    tenant.resetPasswordToken = undefined;
    tenant.resetPasswordExpires = undefined;
    // كل الجلسات الصادرة قبل هذه اللحظة تصبح غير صالحة (انظر authMiddleware)
    // نطرح ثانية لأن iat في JWT بالثواني، حتى لا يُرفض دخول يتم فوراً بعد التغيير
    tenant.passwordChangedAt = new Date(Date.now() - 1000);
    await tenant.save();

    res.status(200).json({
      message: "تم تغيير كلمة المرور بنجاح. يمكنك الآن تسجيل الدخول.",
    });
  } catch (error) {
    console.error("Error in reset password:", error);
    res.status(500).json({ message: "حدث خطأ أثناء تغيير كلمة المرور." });
  }
};

module.exports = {
  registerTenant,
  resetPassword,
  verifyPaymentAndActivate,
  forgotPassword,
  loginTenant,
  submitBankTransfer,
  freeActivation,
};
