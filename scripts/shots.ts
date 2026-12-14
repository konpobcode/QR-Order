// Takes the screenshots used in the manuals (docs/img/*.png) from a throwaway copy of the program
import { act, api, PASSWORD, STAFF_PASSWORD, setVal, sleep, startDemo, until } from "./lib-demo";

setTimeout(() => (console.log("watchdog: took too long"), process.exit(2)), 420000).unref();
const demo = await startDemo(3111);
const { base, browser } = demo;
try {
  const pc = await browser.newPage();
  pc.on("console", (m) => m.type() === "error" && console.log("page error:", m.text()));
  pc.on("pageerror", (e) => console.log("page exception:", e.message));
  await pc.setViewport({ width: 1280, height: 800 });
  const phone = await browser.newPage();
  await phone.setViewport({ width: 390, height: 780, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // a screenshot sometimes never comes back from headless Edge: give it 15 s, then ask again
  const shot = async (page: typeof pc, name: string) => {
    await page.bringToFront();
    await sleep(900);
    for (let n = 1; ; n++) {
      const ok = await Promise.race([page.screenshot({ path: `docs/img/${name}.png` }).then(() => true), sleep(15000).then(() => false)]);
      if (ok) return console.log(name);
      if (n === 3) throw new Error("no screenshot: " + name);
      console.log("  retry " + name);
    }
  };

  // first-time setup
  await pc.goto(base + "/admin");
  await until(pc, `!!document.querySelector(${JSON.stringify("#s-shop")})`);
  await setVal(pc, "#s-shop", "ครัวบ้านสวน");
  await setVal(pc, "#s-tables", "8");
  await setVal(pc, "#s-pass", PASSWORD);
  await setVal(pc, "#s-pass2", PASSWORD);
  await act(pc, "#s-accept");
  await shot(pc, "01-setup");
  await act(pc, '[data-act="setup"]');
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="sample"]')})`);
  await shot(pc, "02-menu-empty");
  await act(pc, '[data-act="sample"]');
  await until(pc, () => document.querySelectorAll('[data-act="item-edit"]').length === 12);
  await sleep(600);
  await pc.evaluate(() => (document.querySelector("#toast")!.innerHTML = ""));
  await shot(pc, "03-menu");
  await act(pc, '[data-act="item-add"]');
  await setVal(pc, "#i-name", "ข้าวหมูกรอบ");
  await setVal(pc, "#i-price", "65");
  await setVal(pc, "#i-detail", "หมูกรอบทอดเอง กรอบนอกนุ่มใน");
  await shot(pc, "04-item-add");
  await act(pc, '[data-act="modal-close"]');
  await act(pc, '[data-act="item-edit"][data-id="1"]');
  await until(pc, () => document.querySelectorAll('[data-act="opt-del"]').length === 5);
  await shot(pc, "22-item-options");
  await act(pc, '[data-act="modal-close"]');
  await api(pc, "PUT", "/api/s/settings", { shopName: "ครัวบ้านสวน", shopAddress: "99 หมู่ 4 ต.บ้านสวน อ.เมือง จ.ชลบุรี 20000", taxId: "0205567001234", promptpay: "0812345678", wifiName: "KruaBaanSuan", wifiPassword: "aroi1234", publicUrl: "" });
  await api(pc, "PUT", "/api/s/item/10", { available: false });

  // QR
  await act(pc, '[data-act="tab"][data-t="qr"]');
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="qr-new"]')})`);
  await shot(pc, "05-qr");
  const qr = await api(pc, "GET", "/api/s/qr");
  const token = (i: number) => qr.tables[i].url.split("/t/")[1];
  await pc.goto(base + "/print/qr");
  await until(pc, `!!document.querySelector(${JSON.stringify("svg")})`);
  await shot(pc, "06-print-qr");

  // the customer's phone
  await phone.goto(`${base}/t/${token(2)}`);
  await until(phone, `!!document.querySelector(${JSON.stringify('[data-act="open"]')})`);
  await shot(phone, "07-phone-menu");
  await act(phone, '[data-act="open"][data-id="1"]');
  await setVal(phone, "#note", "ไม่เผ็ด ไข่ดาวสุก");
  await act(phone, '[data-act="item-qty"][data-d="1"]');
  // the dish cannot go into the basket before one of the "choose 1" group is picked
  await act(phone, '[data-act="add"]');
  if (!(await phone.evaluate(() => !!document.querySelector('[data-act="add"]') && document.querySelector("#toast")!.textContent!.includes("กรุณาเลือก")))) throw new Error("a dish went into the basket without its required choice");
  await act(phone, '[data-act="opt"][data-n="1"]');
  await act(phone, '[data-act="opt"][data-n="0"]'); // replaces the first pick
  if ((await phone.evaluate(() => document.querySelectorAll('[data-act="opt"] .bg-brand-600').length)) !== 1) throw new Error("two choices of one group are picked");
  await act(phone, '[data-act="opt"][data-n="3"]');
  await act(phone, '[data-act="opt"][data-n="4"]');
  await phone.evaluate(() => (document.querySelector("#toast")!.innerHTML = ""));
  if (!(await phone.evaluate(() => document.querySelector('[data-act="add"]')!.textContent!.includes("160")))) throw new Error("extras are not added to the price");
  await shot(phone, "08-phone-item");
  await act(phone, '[data-act="add"]');
  for (const id of [6, 9]) (await act(phone, `[data-act="open"][data-id="${id}"]`), await act(phone, '[data-act="add"]'));
  await sleep(2700);
  await shot(phone, "09-phone-basket-bar");
  await act(phone, '[data-act="cart"]');
  await shot(phone, "10-phone-basket");
  await act(phone, '[data-act="send"]');
  await until(phone, () => document.body.innerText.includes("ยอดรวมตอนนี้"));
  await sleep(2700);
  await shot(phone, "11-phone-ordered");

  // a second table, then the kitchen
  await api(pc, "POST", `/api/s/bill/${qr.tables[4].id}/order`, { items: [{ id: 3, qty: 2, note: "" }, { id: 9, qty: 2, note: "หวานน้อย" }] });
  await api(phone, "POST", `/api/t/${token(2)}/call`, {});
  await pc.goto(base + "/kitchen");
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="next"]')})`);
  await act(pc, '[data-act="next"]');
  await sleep(500);
  await shot(pc, "12-kitchen");
  await act(pc, '[data-act="call-done"]');
  await sleep(2500);
  await shot(phone, "13-phone-status");

  // tables + bill + pay
  await pc.goto(base + "/admin#tables");
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="bill"]')})`);
  await shot(pc, "14-tables");
  await act(pc, `[data-act="bill"][data-id="${qr.tables[2].id}"]`);
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="pay"]')})`);
  await shot(pc, "15-bill");
  await act(pc, '[data-act="pay"][data-m="transfer"]');
  await shot(pc, "16-pay-ask");
  await act(pc, '[data-act="ask-yes"]');
  await until(pc, () => document.body.innerText.includes("พิมพ์ใบเสร็จ"));
  await shot(pc, "17-paid");
  await pc.goto(base + "/print/receipt/1");
  await until(pc, () => document.body.innerText.includes("ใบเสร็จรับเงิน"));
  await pc.setViewport({ width: 420, height: 520 });
  await shot(pc, "18-receipt");
  await pc.setViewport({ width: 1280, height: 800 });

  // discount, service charge, VAT; moving a table; take-away; the kitchen slip
  await api(pc, "PUT", "/api/s/settings", { shopName: "ครัวบ้านสวน", promptpay: "0812345678", wifiName: "KruaBaanSuan", wifiPassword: "aroi1234", publicUrl: "", serviceRate: 10, vatRate: 7 });
  await pc.goto(base + "/admin#tables");
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="bill"]')})`);
  await act(pc, `[data-act="bill"][data-id="${qr.tables[4].id}"]`);
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="discount"]')})`);
  await act(pc, '[data-act="discount"]');
  await setVal(pc, "#m-text", "20");
  await pc.evaluate(() => (document.querySelector('[data-form="text"] button.btn-primary') as HTMLElement).click());
  await until(pc, () => document.body.innerText.includes("ส่วนลด") && document.body.innerText.includes("ภาษีมูลค่าเพิ่ม 7%"));
  await sleep(2700);
  await shot(pc, "23-bill-discount");
  await act(pc, '[data-act="move"]');
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="move-to"]')})`);
  await shot(pc, "24-move");
  await act(pc, `[data-act="move-to"][data-id="${qr.tables[6].id}"]`);
  await act(pc, '[data-act="ask-yes"]');
  await until(pc, () => document.querySelector("h3")?.textContent === "โต๊ะ 7");
  // split: one of the two iced teas goes to a bill of its own
  await act(pc, '[data-act="split"]');
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="split-go"]')})`);
  await pc.evaluate(() => ((document.querySelectorAll('input[id^="sp-"]')[1] as HTMLInputElement).value = "1"));
  await shot(pc, "32-split");
  await act(pc, '[data-act="split-go"]');
  await until(pc, () => document.querySelector("h3")?.textContent === "โต๊ะ 7 (แยก 1)" && document.body.innerText.includes("ชาไทยเย็น"));
  await sleep(2700);
  await shot(pc, "33-split-bill");
  await act(pc, '[data-act="modal-close"]');
  await act(pc, '[data-act="takeaway"]');
  await until(pc, () => document.querySelector("h3")?.textContent === "กลับบ้าน 1");
  await pc.select("#b-item", "2");
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="s-opt"]')})`);
  await act(pc, '[data-act="s-opt"][data-n="0"]');
  await act(pc, '[data-act="staff-order"]');
  await until(pc, () => document.body.innerText.includes("+ พิเศษ"));
  await sleep(2700);
  await shot(pc, "25-takeaway");
  await act(pc, '[data-act="modal-close"]');
  const away = (await api(pc, "GET", "/api/s/tables")).tables.find((t: any) => t.kind === "takeaway");
  const awayBill = await api(pc, "GET", `/api/s/bill/${away.id}`);
  await pc.goto(`${base}/print/ticket/${awayBill.items[0].order_id}`);
  await until(pc, () => document.body.innerText.includes("กลับบ้าน 1"));
  await pc.setViewport({ width: 420, height: 420 });
  await shot(pc, "26-ticket");
  await pc.setViewport({ width: 1280, height: 800 });

  // "staff opens the table first"
  await api(pc, "PUT", "/api/s/settings", { shopName: "ครัวบ้านสวน", promptpay: "0812345678", wifiName: "KruaBaanSuan", wifiPassword: "aroi1234", publicUrl: "", requireOpen: true });
  await api(pc, "POST", `/api/s/open-table/${qr.tables[1].id}`, {});
  await pc.goto(base + "/admin#tables");
  await until(pc, () => document.body.innerText.includes("ปิดอยู่") && document.body.innerText.includes("เปิดแล้ว"));
  await shot(pc, "27-tables-open-mode");
  await act(pc, `[data-act="bill"][data-id="${qr.tables[0].id}"]`);
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="table-open"]')})`);
  await shot(pc, "28-open-table");
  await act(pc, '[data-act="modal-close"]');
  await phone.goto(`${base}/t/${token(0)}`);
  await until(phone, () => document.body.innerText.includes("ยังไม่เปิดรับออเดอร์"));
  await shot(phone, "29-phone-closed");
  // English for visitors (table 2 was opened above)
  await phone.goto(`${base}/t/${token(1)}`);
  await until(phone, `!!document.querySelector(${JSON.stringify('[data-act="lang"]')})`);
  await act(phone, '[data-act="lang"]');
  await until(phone, () => document.body.innerText.includes("Call staff") && document.body.innerText.includes("Rice & noodles"));
  await shot(phone, "34-phone-en");
  await act(phone, '[data-act="open"][data-id="1"]');
  await until(phone, () => document.body.innerText.includes("Crispy pork") && document.body.innerText.includes("(choose 1)"));
  await shot(phone, "35-phone-en-item");
  await act(phone, '[data-act="close"]');
  await act(phone, '[data-act="lang"]');

  // report + settings
  const bill = await api(pc, "GET", `/api/s/bill/${qr.tables[6].id}`);
  await api(pc, "POST", `/api/s/close-bill/${bill.bill.id}`, { method: "cash" });
  await pc.goto(base + "/admin#report");
  await until(pc, () => document.body.innerText.includes("เมนูขายดี") && document.body.innerText.includes("บันทึกการทำงาน") && document.body.innerText.includes("แยกบิล"));
  await pc.setViewport({ width: 1280, height: 1250 });
  await shot(pc, "19-report");
  const href = await pc.evaluate(() => (document.querySelector('a[href^="/print/day"]') as HTMLAnchorElement).href);
  await pc.goto(href);
  await until(pc, () => document.body.innerText.includes("สรุปยอดขาย") && document.body.innerText.includes("ยังไม่ได้ปิดบิล"));
  await pc.setViewport({ width: 420, height: 760 });
  await shot(pc, "36-day-summary");
  await pc.setViewport({ width: 1280, height: 800 });
  await pc.goto(base + "/admin#settings");
  await pc.reload();
  await until(pc, `!!document.querySelector(${JSON.stringify("#st-shop")})`);
  await pc.setViewport({ width: 1280, height: 1620 });
  // the demo's data folder is in this PC's temp folder: show a neutral path in the manual instead
  await pc.evaluate(`(() => { for (const el of document.querySelectorAll("span.break-all")) if (/qro-demo/.test(el.textContent)) el.textContent = "C:\\\\QR-Order\\\\data\\\\qr-order.sqlite"; })()`);
  await shot(pc, "20-settings");
  await pc.setViewport({ width: 1280, height: 800 });
  await api(pc, "POST", "/api/s/staff", { name: "สมศรี", password: STAFF_PASSWORD });
  await pc.reload();
  await until(pc, () => document.body.innerText.includes("สมศรี"));
  await pc.evaluate(`(() => { for (const el of document.querySelectorAll("span.break-all")) if (/qro-demo/.test(el.textContent)) el.textContent = "C:\\\\QR-Order\\\\data\\\\qr-order.sqlite"; })()`);
  await pc.setViewport({ width: 1280, height: 1620 });
  await shot(pc, "20-settings");
  await pc.setViewport({ width: 1280, height: 800 });
  await act(pc, '[data-act="logout"]');
  await until(pc, `!!document.querySelector(${JSON.stringify("#l-pass")})`);
  await pc.setViewport({ width: 1280, height: 600 });
  await shot(pc, "21-login");

  // an employee logs in: tables and "sold out" switches only
  await setVal(pc, "#l-pass", STAFF_PASSWORD);
  await pc.evaluate(() => (document.querySelector('[data-form="login"] button') as HTMLElement).click());
  await until(pc, () => document.body.innerText.includes("พนักงาน · สมศรี") && !!document.querySelector('[data-act="bill"]'));
  const seen = await pc.evaluate(() => [...document.querySelectorAll('[data-act="tab"]')].map((b) => (b as HTMLElement).dataset.t).join(","));
  if (seen !== "tables,menu") throw new Error("staff sees tabs: " + seen);
  if ((await api(pc, "GET", "/api/s/report?from=a&to=b")).error !== "ส่วนนี้สำหรับเจ้าของร้านเท่านั้น") throw new Error("staff can read the report");
  await pc.setViewport({ width: 1280, height: 640 });
  await shot(pc, "30-staff");
  await act(pc, '[data-act="tab"][data-t="menu"]');
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="item-toggle"]')})`);
  if (await pc.evaluate(() => !!document.querySelector('[data-act="item-edit"]'))) throw new Error("staff sees the edit buttons");
  await pc.goto(base + "/kitchen");
  await until(pc, `!!document.querySelector(${JSON.stringify('[data-act="ticket"]')})`);
  await pc.setViewport({ width: 1280, height: 800 });
  await shot(pc, "31-kitchen-ticket");
  // the drinks bar's screen shows the drinks only
  const all = await pc.evaluate(() => document.querySelectorAll('[data-act="next"]').length);
  await act(pc, '[data-act="station"][data-s="bar"]');
  await until(pc, () => document.querySelector("h1")?.textContent === "จอบาร์น้ำ");
  const bar = await pc.evaluate(() => [...document.querySelectorAll("article .text-lg")].map((e) => e.textContent).join("|"));
  if (!bar || /ข้าว|กะเพรา/.test(bar) || bar.split("|").length >= all) throw new Error("bar screen shows: " + bar + " of " + all);
  await shot(pc, "37-kitchen-bar");
  await act(pc, '[data-act="station"][data-s="all"]');
} catch (e) {
  console.log("FAILED:", e);
} finally {
  await demo.stop();
  process.exit(0);
}
