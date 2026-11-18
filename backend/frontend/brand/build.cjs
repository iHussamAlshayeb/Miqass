/**
 * يولّد كل ملفات الشعار في frontend/public من scissors.js
 * التشغيل من مجلد backend:   node frontend/brand/build.cjs
 */
const fs = require("fs");
const path = require("path");
const sharp = require(require.resolve("sharp", { paths: [path.join(__dirname, "..", "..")] }));
const { VARIANTS } = require("./scissors.cjs");

const out = path.join(__dirname, "..", "public");
const render = (svg, size, { flatten } = {}) => {
  let image = sharp(Buffer.from(svg), { density: 384 }).resize(size, size);
  if (flatten) image = image.flatten({ background: flatten });
  return image.png({ compressionLevel: 9, palette: false }).toBuffer();
};

const FILES = [
  // [الملف، النسخة، المقاس، خلفية للصور التي لا تدعم الشفافية]
  ["favicon.svg", "mark"],
  ["logo.svg", "mark"],
  ["logo.png", "mark", 512],
  ["favicon-32.png", "mark", 32],
  ["icon-192.png", "app", 192],
  ["icon-512.png", "app", 512],
  ["apple-touch-icon.png", "app", 180, "#0F4C47"],
  ["icon-pos-192.png", "pos", 192],
  ["icon-pos-512.png", "pos", 512],
  ["apple-touch-icon-pos.png", "pos", 180, "#A8772E"],
  ["default-logo.png", "salonDefault", 512, "#FFFFFF"],
];

(async () => {
  for (const [file, variant, size, flatten] of FILES) {
    const target = path.join(out, file);
    if (file.endsWith(".svg")) fs.writeFileSync(target, VARIANTS[variant]);
    else fs.writeFileSync(target, await render(VARIANTS[variant], size, { flatten }));
    console.log(`${file.padEnd(28)} ${(fs.statSync(target).size / 1024).toFixed(1)} KB`);
  }
})();
