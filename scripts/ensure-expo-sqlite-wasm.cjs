/**
 * The published `expo-sqlite` npm package often omits `wa-sqlite.wasm`, but web
 * bundling needs it beside `web/worker.ts`.
 *
 * 1) Copy from `vendor/wa-sqlite.wasm` (committed in repo, works offline / in CN).
 * 2) Else download from Expo monorepo.
 *
 * @see https://docs.expo.dev/versions/latest/sdk/sqlite/#web-setup
 */
const fs = require("fs");
const path = require("path");
const https = require("https");

const wasmPath = path.join(__dirname, "..", "node_modules", "expo-sqlite", "web", "wa-sqlite", "wa-sqlite.wasm");
const vendorPath = path.join(__dirname, "..", "vendor", "wa-sqlite.wasm");
const WASM_URL =
  "https://raw.githubusercontent.com/expo/expo/main/packages/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm";

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https
      .get(url, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          const next = res.headers.location;
          file.close();
          try {
            fs.unlinkSync(dest);
          } catch {
            /* ignore */
          }
          if (!next) {
            reject(new Error("Redirect without location"));
            return;
          }
          const absolute = next.startsWith("http") ? next : new URL(next, url).href;
          download(absolute, dest).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode !== 200) {
          file.close();
          try {
            fs.unlinkSync(dest);
          } catch {
            /* ignore */
          }
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        res.pipe(file);
        file.on("finish", () => file.close(() => resolve()));
      })
      .on("error", (err) => {
        file.close();
        try {
          fs.unlinkSync(dest);
        } catch {
          /* ignore */
        }
        reject(err);
      });
  });
}

async function main() {
  if (!fs.existsSync(path.dirname(wasmPath))) {
    console.warn("[ensure-expo-sqlite-wasm] expo-sqlite not installed, skip.");
    return;
  }
  if (fs.existsSync(wasmPath)) {
    const st = fs.statSync(wasmPath);
    if (st.size > 100000) {
      return;
    }
  }
  fs.mkdirSync(path.dirname(wasmPath), { recursive: true });
  if (fs.existsSync(vendorPath)) {
    const st = fs.statSync(vendorPath);
    if (st.size > 100000) {
      fs.copyFileSync(vendorPath, wasmPath);
      console.log("[ensure-expo-sqlite-wasm] Copied wa-sqlite.wasm from vendor/");
      return;
    }
  }
  console.log("[ensure-expo-sqlite-wasm] Downloading wa-sqlite.wasm (Expo monorepo)...");
  await download(WASM_URL, wasmPath);
  console.log("[ensure-expo-sqlite-wasm] Done.");
}

main()
  .catch((e) => {
    console.warn("[ensure-expo-sqlite-wasm]", e.message);
    console.warn(
      "  Web bundling needs vendor/wa-sqlite.wasm or network. Run: npm run postinstall"
    );
  })
  .then(() => process.exit(0));
