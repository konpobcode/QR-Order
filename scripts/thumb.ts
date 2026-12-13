// Makes the YouTube cover of the review video: video/QR-Order-thumbnail.jpg (1920 x 1080)
//   bun scripts/thumb.ts
// The QR code on it is a real one: it opens the download page on GitHub.
import QRCode from "qrcode";
import { readFileSync, mkdirSync } from "node:fs";
import { sleep, startDemo } from "./lib-demo";

mkdirSync("video", { recursive: true });
const qr = await QRCode.toString("https://github.com/konpobcode/QR-Order", { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#1c1917", light: "#ffffff" } });
const demo = await startDemo(3116);
try {
  const page = await demo.browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on("request", (r) => (r.url().endsWith("/__thumb") ? r.respond({ contentType: "text/html; charset=utf-8", body: readFileSync("scripts/review/thumb.html") }) : r.continue()));
  await page.goto(demo.base + "/__thumb", { waitUntil: "networkidle0" });
  await page.evaluate((svg) => { document.querySelector("#qr")!.innerHTML = svg; }, qr);
  await page.evaluate(() => document.fonts.ready);
  await sleep(500);
  await page.screenshot({ path: "video/QR-Order-thumbnail.jpg", type: "jpeg", quality: 92 });
  console.log("video/QR-Order-thumbnail.jpg");
} finally {
  await demo.stop();
}
process.exit(0);
