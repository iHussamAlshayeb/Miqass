/**
 * علامة مِقَص: مقص مفتوح بنصلين عريضين وحلقتين، ومحور نحاسي.
 * مصدر واحد لكل نسخ الشعار؛ تُولَّد منه الملفات بـ frontend/brand/build.cjs
 */
const COLORS = {
  petrol: "#0F4C47",
  paper: "#F6F7F5",
  brass: "#A8772E",
  ink: "#14211F",
};

// scale: حجم المقص داخل المربع (1 = الحجم الأساسي)، للنسخ التي تقصّ أطرافها الأنظمة
const scissors = ({ blade, ring, pivot, hole, scale = 1 }) => `
  <g transform="translate(256 262) scale(${scale}) translate(-256 -262)">
    <g fill="${blade}">
      <path d="M196 318 C214 334 236 344 262 348 L360 104 C368 86 352 80 342 94 Z"/>
      <path d="M316 318 C298 334 276 344 250 348 L152 104 C144 86 160 80 170 94 Z"/>
    </g>
    <g fill="none" stroke="${ring}" stroke-width="36">
      <circle cx="186" cy="376" r="48"/>
      <circle cx="326" cy="376" r="48"/>
    </g>
    <circle cx="256" cy="268" r="22" fill="${pivot}"/>
    <circle cx="256" cy="268" r="8" fill="${hole}"/>
  </g>`;

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}\n</svg>\n`;

const VARIANTS = {
  // العلامة الأساسية: مربع بترولي بزوايا دائرية (الويب، الأيقونة، الصفحة الرئيسية)
  mark: svg(`
  <rect width="512" height="512" rx="116" fill="${COLORS.petrol}"/>${scissors({ blade: COLORS.paper, ring: COLORS.paper, pivot: COLORS.brass, hole: COLORS.petrol })}`),
  // أيقونة التطبيق: مربع كامل (النظام يقصّ الزوايا) والمقص داخل المنطقة الآمنة
  app: svg(`
  <rect width="512" height="512" fill="${COLORS.petrol}"/>${scissors({ blade: COLORS.paper, ring: COLORS.paper, pivot: COLORS.brass, hole: COLORS.petrol, scale: 0.84 })}`),
  // نقطة البيع: نحاسي حتى تتميز أيقونتها عن لوحة التحكم على نفس الجهاز
  pos: svg(`
  <rect width="512" height="512" fill="${COLORS.brass}"/>${scissors({ blade: COLORS.paper, ring: COLORS.paper, pivot: COLORS.petrol, hole: COLORS.brass, scale: 0.84 })}`),
  // شعار الصالون الافتراضي: محايد بلا هوية مِقَص اللونية
  salonDefault: svg(`
  <rect width="512" height="512" fill="#FFFFFF"/>${scissors({ blade: COLORS.ink, ring: COLORS.ink, pivot: "#9AA3A0", hole: "#FFFFFF", scale: 0.8 })}`),
};

module.exports = { COLORS, VARIANTS };
