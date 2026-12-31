const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const required = ["index.html", "admin.html", "browser.js", "styles.css", "jobs.json"];
const missing = required.filter(file => !fs.existsSync(path.join(root, file)));

if (missing.length) {
  throw new Error(`File deployment yang diperlukan tidak ditemukan: ${missing.join(", ")}`);
}

const outputDir = path.join(root, ".vercel-output");
fs.mkdirSync(outputDir, { recursive: true });
for (const file of required) {
  fs.copyFileSync(path.join(root, file), path.join(outputDir, file));
}

console.log("Build Vercel siap: aset statis dan API tersedia.");
