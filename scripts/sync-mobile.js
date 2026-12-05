const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const srcDir = path.join(root, "mobile");
const destDir = path.join(root, "app", "mobile");

function copyRecursive(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === "firebase-config.json") continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

fs.rmSync(destDir, { recursive: true, force: true });
copyRecursive(srcDir, destDir);

const catalogSrc = path.join(root, "scripts", "stickers-catalog.json");
if (fs.existsSync(catalogSrc)) {
  fs.copyFileSync(catalogSrc, path.join(root, "app", "stickers-catalog.json"));
  fs.copyFileSync(catalogSrc, path.join(srcDir, "stickers-catalog.json"));
  fs.copyFileSync(catalogSrc, path.join(destDir, "stickers-catalog.json"));
}

console.log("[sync-mobile] Synced mobile/ -> app/mobile/ and stickers-catalog.json");
