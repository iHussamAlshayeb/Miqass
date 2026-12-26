const mongoose = require("mongoose");

const tenantSchema = new mongoose.Schema(
  {
    salonName: { type: String, required: true, trim: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    ownerName: { type: String, required: true, trim: true },
    ownerPhone: { type: String, required: true, trim: true },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true },
    resetPasswordToken: String,
    resetPasswordExpires: Date,
    // أي توكن صادر قبل هذا التاريخ يُرفض
    passwordChangedAt: { type: Date, default: null },
    // يزداد عند إلغاء تفعيل أجهزة الكشك فتبطل مفاتيحها السابقة
    kioskTokenVersion: { type: Number, default: 0 },
    // قفل الكشك: بلا قيمة افتراضية حتى لا يُقفل كشك الصالونات القديمة تلقائياً (يُفعّل عند التسجيل)
    kioskLockEnabled: { type: Boolean },
    kioskActivationCode: { type: String, default: "" }, // مشفّر
    kioskCodeFailures: { type: Number, default: 0 },
    kioskCodeLockedUntil: { type: Date, default: null },
    // محاولات دخول الكاشير الخاطئة: قفل مؤقت بعد التكرار
    posLoginFailures: { type: Number, default: 0 },
    posLoginLockedUntil: { type: Date, default: null },
    // رمز تفعيل جهاز نقطة بيع لمرة واحدة (بصمته فقط) وصلاحيته ومحاولاته الخاطئة
    posActivationCodeHash: { type: String, default: "", select: false },
    posActivationCodeExpiresAt: { type: Date, default: null },
    posActivationFailures: { type: Number, default: 0 },
    // التهيئة الأولى بعد التسجيل: الصالونات الجديدة فقط (required=true) تُلزم بإكمالها قبل استقبال الحجوزات.
    // الصالونات القديمة بلا قيمة فلا تتأثر.
    onboarding: {
      required: { type: Boolean },
      completedAt: { type: Date, default: null },
      // خطوات أكّدها المالك صراحةً (مثل ساعات العمل التي لها قيم افتراضية)
      steps: { type: [String], default: undefined },
    },
    // دليل إعداد نقطة البيع في لوحة التحكم: أخفاه المالك نهائياً
    posSetupGuideDismissedAt: { type: Date, default: null },

    // الحذف المؤقت: يُحذف الصالون نهائياً بعد deletionInfo.purgeAfter
    deletedAt: { type: Date, default: null },
    deletionInfo: {
      purgeAfter: { type: Date },
      previousStatus: { type: String },
      previousWhatsappEnabled: { type: Boolean },
      pausedCampaignIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Campaign" }],
    },

    branding: {
      logoUrl: { type: String, default: "/default-logo.png" },
      primaryColor: { type: String, default: "#3b82f6" },
      secondaryColor: { type: String, default: "#ec4899" },
    },

    settings: {
      startTime: { type: String, default: "16:00" },
      endTime: { type: String, default: "22:00" },
      slotDuration: { type: Number, default: 30 },
      breakStart: { type: String, default: "" },
      breakEnd: { type: String, default: "" },
      closedDates: { type: [String], default: [] },
      maxBookingDate: { type: String, default: "" },
      locationUrl: { type: String, default: "" },
      // رقم التواصل الظاهر للعملاء في صفحة الحجز (منفصل عن جوال المالك)
      contactPhone: { type: String, default: "" },

      googleReviewLink: { type: String, default: "" },
      enableGoogleReviews: { type: Boolean, default: false },
      isLoyaltyEnabled: { type: Boolean, default: false },
      loyaltyVisitsRequired: { type: Number, default: 5 },
      isRetentionEnabled: { type: Boolean, default: false },
      retentionDays: { type: Number, default: 30 },
      // إلزام العميل باختيار خدمة واحدة على الأقل عند الحجز الإلكتروني (لا يشمل الكشك)
      requireServiceSelection: { type: Boolean, default: false },
    },

    taxSettings: {
      taxNumber: { type: String, default: "" },
      zakaty: {
        apiKey: { type: String, default: "" },
        tenantId: { type: String, default: "" },
        registeredVatNumber: { type: String, default: "" },
        registeredCrNumber: { type: String, default: "" },
        apiKeyId: { type: String, default: "" },
        keyIssuingAt: { type: Date, default: null },
        egsUnitId: { type: String, default: "" },
        setup: {
          status: { type: String, default: '' },
          error: { type: String, default: '' },
          lockOwner: { type: String, default: '' },
          lockUntil: { type: Date, default: null },
          nextAttemptAt: { type: Date, default: null },
          complianceCheckedAt: { type: Date, default: null },
          // وقت اكتمال التفعيل: الإرسال التلقائي يشمل المبيعات من هذا الوقت فقط
          readyAt: { type: Date, default: null },
        },
        // آخر حفظ ناجح لعنوان البائع في Zakaty (API v2 seller profile)
        sellerProfileSyncedAt: { type: Date, default: null },
        seller: {
          legalName: { type: String, default: "" },
          crNumber: { type: String, default: "" },
          street: { type: String, default: "" },
          buildingNumber: { type: String, default: "" },
          district: { type: String, default: "" },
          additionalNumber: { type: String, default: "" },
          city: { type: String, default: "" },
          postalCode: { type: String, default: "" },
        },
      },
    },

    whatsappSettings: {
      // وسيط الواتساب: wasender (الافتراضي) أو whatsi
      provider: { type: String, enum: ["wasender", "whatsi"], default: "wasender" },
      apiKey: { type: String, default: "" }, // مشفّر (encryption.js)
      apiKeyHash: { type: String, default: null }, // HMAC للبحث في الـ webhook
      isEnabled: { type: Boolean, default: false },
      sessionId: { type: String, default: null },
      sessionStatus: { type: String, default: "DISCONNECTED" },
      // وقت آخر انقطاع لرقم الصالون كشفه الإرسال (null = متصل). يظهر به تنبيه لوحة التحكم
      // وتتوقف المهام الآلية حتى يعود الاتصال (services/whatsappSession)
      disconnectedAt: { type: Date, default: null },
      webhookSecret: { type: String },
      // Whatsi: رقم الإرسال (اختياري) وسر توقيع الـ Webhook (مشفّر)
      whatsiFrom: { type: String, default: "" },
      whatsiWebhookSecret: { type: String, default: "" },
      templates: {
        confirmation: { type: String },
        cancellation: { type: String },
        reminder: { type: String },
        review: { type: String },
        loyalty: { type: String },
        retention: { type: String },
      },
    },

    subscription: {
      plan: {
        type: String,
        enum: ["Free", "Pro", "Premium"],
        default: "Free",
      },
      status: {
        type: String,
        enum: ["Active", "Pending_Approval", "Inactive", "Pending"],
        default: "Active",
      },
      endDate: {
        type: Date,
        default: null,
      },
      billingCycle: {
        type: String,
        enum: ["monthly", "annual"],
        default: "monthly",
      },
    },

    paymentSettings: {
      isOnlinePaymentEnabled: { type: Boolean, default: false },
      depositAmount: { type: Number, default: 0 },
      provider: {
        type: String,
        enum: ["moyasar"],
        default: "moyasar",
      },
      moyasarPublishableKey: { type: String, default: "" },
      moyasarSecretKey: { type: String, default: "" },
    },

    campaignCredits: { type: Number, default: 0 },
    invoiceCounter: {
      type: Number,
      default: 100,
    },
    posInvoiceCounter: { type: Number, default: 0 },
    // ترقيم إشعارات الاسترجاع (RF-1، RF-2...)
    refundCounter: { type: Number, default: 0 },

    bio: {
      type: String,
      default: "أهلاً بكم في صالوننا! نسعى لتقديم أفضل تجربة حلاقة وعناية.",
    },
    socialLinks: {
      instagram: { type: String, default: "" },
      tiktok: { type: String, default: "" },
      snapchat: { type: String, default: "" },
    },
  },
  { timestamps: true },
);

tenantSchema.index(
  { "subscription.status": 1, createdAt: -1 },
  { background: true },
);

tenantSchema.index(
  { "subscription.endDate": 1, "subscription.status": 1 },
  { background: true },
);

tenantSchema.index(
  { "whatsappSettings.sessionStatus": 1 },
  { background: true },
);

tenantSchema.index(
  { 'taxSettings.zakaty.setup.status': 1, 'taxSettings.zakaty.setup.nextAttemptAt': 1 },
  { background: true },
);

module.exports = mongoose.model("Tenant", tenantSchema);
