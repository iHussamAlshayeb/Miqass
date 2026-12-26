const express = require("express");
const { rejectDisallowedOrigins, corsOptions } = require("./utils/corsPolicy");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const path = require("path");
const fs = require("fs/promises");
const Tenant = require("./models/Tenant");
const checkMaintenanceMode = require("./middlewares/maintenanceMiddleware");
const { renderSalonSocialMeta } = require("./utils/salonSocialMeta");
const { renderSalonShareImage } = require("./utils/salonShareImage");
const { contentSecurityPolicy } = require("./config/csp");
const { parseLogoDataUri } = require("./utils/logoImage");

const app = express();
const frontendDistPath = path.join(__dirname, "..", "frontend", "dist");
const frontendIndexPath = path.join(frontendDistPath, "index.html");

app.set("trust proxy", 1);

app.use((req, res, next) => {
  if (process.env.NODE_ENV === "production" && req.hostname === "miqass.app") {
    return res.redirect(308, `https://www.miqass.app${req.originalUrl}`);
  }

  next();
});

app.use(helmet({ contentSecurityPolicy }));
app.use(compression());

// تقارير مخالفات CSP قبل فحص المصدر: المتصفح يرسلها من صفحات معزولة (طباعة الفاتورة، إطارات
// الدفع) بمصدر "null" فكانت تُرفض وتملأ السجل. المسار يسجّل فقط ومحدود المعدل.
// وقبل وضع الصيانة حتى تُستقبل دائماً.
app.use("/api/csp-report", require("./routes/cspReportRoutes"));

app.use(rejectDisallowedOrigins);
app.use(cors(corsOptions));

app.use(
  express.json({
    limit: "5mb",
    // Webhook Whatsi يُتحقق من توقيعه على الجسم الخام كما وصل
    verify: (req, res, buf) => {
      if (req.originalUrl?.startsWith("/api/whatsapp/whatsi/webhook") || req.originalUrl?.startsWith("/api/webhooks/zatca")) {
        req.rawBody = buf.toString("utf8");
      }
    },
  }),
);
app.use(express.urlencoded({ limit: "5mb", extended: true }));

// نتائج الفواتير من Zakaty (موقّعة)، قبل وضع الصيانة حتى لا تضيع أثناءه
app.post("/api/webhooks/zatca", require("./services/zakatyWebhook").handleZakatyWebhook);

app.use(checkMaintenanceMode);

// مسارات الـ API
app.use("/api/tenants", require("./routes/tenantRoutes"));
app.use("/api/appointments", require("./routes/appointmentRoutes"));
app.use("/api/sales", require("./routes/salesRoutes"));
app.use("/api/pos", require("./routes/posRoutes"));
app.use("/api/products", require("./routes/productsRoutes"));
app.use("/api/services", require("./routes/servicesRoutes"));
app.use("/api/expenses", require("./routes/expensesRoutes"));
app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/onboarding", require("./routes/onboardingRoutes"));
app.use("/api/admin", require("./routes/superAdminRoutes"));
app.use("/api/public", require("./routes/publicRoutes"));
app.use("/api/whatsapp", require("./routes/whatsappRoutes"));
app.use("/api/reviews", require("./routes/reviewRoutes"));
app.use("/api/zatca", require("./routes/zatcaRoutes"));
app.use("/api/notifications", require("./routes/notificationRoutes"));

app.get("/api/health", (req, res) => {
  res.status(200).json({ status: "running", version: "2.1.0-stable" });
});

// مسار جلب الشعار (يعمل كـ API Endpoint للواجهة)
app.get("/logo/:slug", async (req, res) => {
  try {
    const slug = String(req.params.slug || "").toLowerCase();
    const tenant = await Tenant.findOne({ slug })
      .select("branding.logoUrl")
      .lean();

    if (!tenant || !tenant.branding?.logoUrl) {
      return res.redirect("https://www.miqass.app/default-logo.png");
    }

    const logoData = tenant.branding.logoUrl;

    if (logoData.startsWith("data:image")) {
      // صيغ نقطية فقط (لا SVG) حتى لا يُخدم محتوى قابل للتنفيذ من نطاقنا
      const parsed = parseLogoDataUri(logoData);
      if (!parsed) return res.redirect("https://www.miqass.app/default-logo.png");

      res.writeHead(200, {
        "Content-Type": parsed.contentType,
        // الرابط المرفق برقم الإصدار (?v=) يتغير مع الشعار، فيمكن تخزينه سنة كاملة
        "Cache-Control": req.query.v
          ? "public, max-age=31536000, immutable"
          : "public, max-age=86400",
      });
      return res.end(parsed.buffer);
    }

    res.redirect(
      logoData.startsWith("http")
        ? logoData
        : "https://www.miqass.app/default-logo.png",
    );
  } catch (error) {
    res.status(500).send("Server Error");
  }
});

app.get("/share-image/:slug", async (req, res) => {
  try {
    const tenant = await Tenant.findOne({
      slug: req.params.slug.toLowerCase(),
      "subscription.status": "Active",
    })
      .select("branding.logoUrl")
      .lean();
    if (!tenant) return res.sendStatus(404);

    const image = await renderSalonShareImage(tenant.branding?.logoUrl);
    // الرابط المرفق برقم الإصدار يتغير مع الشعار أو طريقة الرسم، فيُخزَّن طويلاً
    res.setHeader("Cache-Control", req.query.v ? "public, max-age=604800" : "public, max-age=3600");
    res.type("jpeg").send(image);
  } catch (error) {
    console.error("Failed to generate salon share image:", error);
    res.sendStatus(500);
  }
});

app.use(
  express.static(frontendDistPath, {
    etag: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith("index.html") || filePath.endsWith("OneSignalSDKWorker.js")) {
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        return;
      }

      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }),
);

// نقطة البيع تُثبَّت كتطبيق مستقل يفتح على /pos مباشرة (وليس لوحة التحكم)،
// لذلك تُرسل صفحتها بملف manifest خاص بها قبل تحميل أي JavaScript.
const renderPosShell = (html) => html
  .replace('href="/manifest.json"', 'href="/manifest-pos.json"')
  .replace('href="/apple-touch-icon.png?v=2"', 'href="/apple-touch-icon-pos.png?v=2"')
  .replace('<meta name="theme-color" content="#F0F9FF" />', '<meta name="theme-color" content="#0f172a" />')
  .replace('<meta name="apple-mobile-web-app-title" content="مِقَص" />', '<meta name="apple-mobile-web-app-title" content="نقطة البيع" />')
  .replace('<meta name="application-name" content="مِقَص" />', '<meta name="application-name" content="نقطة البيع" />')
  .replace(/<title>[^<]*<\/title>/, "<title>نقطة البيع - مِقَص</title>");

app.get(["/pos", "/pos/"], async (req, res, next) => {
  try {
    const html = await fs.readFile(frontendIndexPath, "utf8");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.type("html").send(renderPosShell(html));
  } catch (error) {
    next(error);
  }
});

app.get("/:slug", async (req, res, next) => {
  try {
    const tenant = await Tenant.findOne({
      slug: req.params.slug.toLowerCase(),
      "subscription.status": "Active",
    })
      .select("salonName slug bio branding.logoUrl")
      .lean();

    if (!tenant) return next();

    const html = await fs.readFile(frontendIndexPath, "utf8");
    const origin =
      process.env.NODE_ENV === "production"
        ? "https://www.miqass.app"
        : `${req.protocol}://${req.get("host")}`;
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.type("html").send(renderSalonSocialMeta(html, tenant, origin));
  } catch (error) {
    next(error);
  }
});

app.use((req, res, next) => {
  if (
    req.method !== "GET" ||
    req.path === "/api" ||
    req.path.startsWith("/api/")
  ) {
    return next();
  }

  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  return res.sendFile(frontendIndexPath, (error) => {
    if (error) next(error);
  });
});

// مسار افتراضي (Fallback) للطلبات غير الموجودة
app.use((req, res) => {
  res.status(404).json({ error: "API Endpoint Not Found" });
});

module.exports = app;
