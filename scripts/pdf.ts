// Makes a PDF of each manual (docs/*.pdf) with headless Edge, for people who prefer to print
import { resolve } from "node:path";
import { startDemo } from "./lib-demo";

const demo = await startDemo(3112);
try {
  const page = await demo.browser.newPage();
  for (const name of ["index", "1-wifi", "2-online", "3-daily"]) {
    await page.goto("file:///" + resolve(`docs/${name}.html`).replaceAll("\\", "/"), { waitUntil: "load" });
    await page.pdf({ path: `docs/${name}.pdf`, format: "A4", margin: { top: "14mm", bottom: "14mm", left: "14mm", right: "14mm" }, printBackground: true });
    console.log(`docs/${name}.pdf`);
  }
} finally {
  await demo.stop();
  process.exit(0);
}
