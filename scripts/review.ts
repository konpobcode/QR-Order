// Records the review video from the real program (a throwaway copy): video/QR-Order-review.mp4
//   bun scripts/review.ts            the whole video
//   bun scripts/review.ts --quick    only the first scenes (to check the recorder)
// The picture is a "stage" page (scripts/review/stage.html) holding the program in frames, a pointer and Thai captions.
import { readFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { mixSound } from "./review-sound";
import { PASSWORD, STAFF_PASSWORD, sleep, startDemo } from "./lib-demo";

const quick = process.argv.includes("--quick");
const out = quick ? "video/review-quick.mp4" : "video/QR-Order-review.mp4";
mkdirSync("video", { recursive: true });
const silent = out.replace(".mp4", ".silent.mp4"); // picture first; the sound is put on at the end, when every click and key time is known
const demo = await startDemo(3114);
const page = await demo.browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.log("page exception:", e.message));

// the stage is served from the program's own address, so it may reach inside the frames
await page.setRequestInterception(true);
// the download scenes show the real GitHub pages as pictures taken now (GitHub does not allow itself inside a frame)
const REPO = "github.com/konpobcode/QR-Order";
const gh = await demo.browser.newPage();
await gh.setViewport({ width: 1230, height: 634, deviceScaleFactor: 1.3 });
const ghShot = async (url: string, sel: string, block: "nearest" | "center") => {
  await gh.goto(url, { waitUntil: "networkidle2", timeout: 60000 });
  await gh.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); // the list of files of a release loads only when it comes into view
  await gh.waitForSelector(sel, { timeout: 30000 });
  const rect = () => gh.evaluate((s, b) => { const el = document.querySelector(s)!; el.scrollIntoView({ block: b as ScrollLogicalPosition, behavior: "instant" }); const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel, block);
  await rect();
  await sleep(1200);
  const r = await rect();
  return { img: Buffer.from(await gh.screenshot({ type: "png" })), r };
};
const shots = quick ? [] : await (async () => [
  await ghShot(`https://${REPO}`, 'a[href$="/releases/tag/v0.3.0"]', "center"),
  await ghShot(`https://${REPO}/releases/tag/v0.3.0`, 'a[href$="/releases/download/v0.3.0/QR-Order-0.3.0.zip"]', "center"),
])().catch(async (e) => { console.log("FAILED (GitHub pages):", e.message); await demo.stop(); process.exit(1); });
await gh.close();
const ghPage = (n: number) => { const { r } = shots[n]; return `<!doctype html><body style="margin:0;overflow:hidden"><img src="/__gh${n}.png" style="display:block;width:1230px"><a id="hit" style="position:absolute;left:${r.x - 8}px;top:${r.y - 6}px;width:${r.w + 16}px;height:${r.h + 12}px;border:3px solid #f59e0b;border-radius:8px;box-shadow:0 0 0 4px rgba(245,158,11,.25)"></a></body>`; };
page.on("request", (r) => {
  const u = r.url();
  if (u.endsWith("/__stage")) return r.respond({ contentType: "text/html; charset=utf-8", body: readFileSync("scripts/review/stage.html") });
  const w = u.match(/\/__win\/(w\d\.png)$/);
  if (w) return r.respond({ contentType: "image/png", body: readFileSync("scripts/review/win/" + w[1]) });
  if (u.endsWith("/__install")) return r.respond({ contentType: "text/html; charset=utf-8", body: readFileSync("scripts/review/install.html") });
  const m = u.match(/\/__gh(\d)(\.png)?$/);
  if (m) return m[2] ? r.respond({ contentType: "image/png", body: shots[+m[1]].img }) : r.respond({ contentType: "text/html; charset=utf-8", body: ghPage(+m[1]) });
  return r.continue();
});
await page.goto(demo.base + "/__stage");
await page.bringToFront();

// ---- recorder: every frame Edge paints goes to ffmpeg, repeated as needed to keep a steady 30 frames a second
const ff = Bun.spawn(
  ["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", "30", "-c:v", "mjpeg", "-i", "-",
    "-vf", "scale=1920:1080:out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709",
    "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-an", silent],
  { stdin: "pipe", stdout: "ignore", stderr: "inherit" },
);
const cdp = await page.createCDPSession();
let last: Buffer | null = null;
let t0 = 0;
let written = 0;
let got = 0;
let recording = true;
cdp.on("Page.screencastFrame", (f: any) => {
  cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  if (!recording) return;
  got++;
  const t = f.metadata.timestamp as number;
  if (!last) t0 = t;
  else for (const due = Math.round((t - t0) * 30); written < due; written++) ff.stdin.write(last);
  last = Buffer.from(f.data, "base64");
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });

// ---- helpers: each runs a piece of the stage's own code
const S = <T = void>(code: string) => page.evaluate(`(async () => { ${code} })()`) as Promise<T>;
const q = (s: string) => JSON.stringify(s);
const chapters: string[] = []; // where each part starts, for the YouTube description
let chipNow = "";
const cap = (chip: string, text: string, hold = 0) => (chip !== chipNow && (chipNow = chip, chapters.push(`${(written / 30).toFixed(1)}\t${chip}`)), S(`await S.caption(${q(chip)}, ${q(text)}, ${hold})`));
const click = (frame: string, sel: string, after = 500) => S(`await S.click(${q(frame)}, ${q(sel)}, ${after})`);
const type = (frame: string, sel: string, text: string) => S(`await S.type(${q(frame)}, ${q(sel)}, ${q(text)})`);
const go = (frame: string, url: string, shown?: string) => S(`await S.go(${q(frame)}, ${q(url)}${shown ? ", " + q(shown) : ""})`);
const until = (frame: string, fn: string) => S(`await S.until(${q(frame)}, (d) => ${fn})`);
const api = <T = any>(method: string, path: string, body?: unknown) => S<T>(`return await S.api(${q(method)}, ${q(path)}${body === undefined ? "" : ", " + JSON.stringify(body)})`);
const layout = (name: string, tag = "") => S(`await S.layout(${q(name)}, ${q(tag)})`);
const card = (html: string) => S(`await S.card(${q(html)})`);

try {
  // ---------------------------------------------------------------- opening
  await card(`<div class="photos"><img src="/assets/sample-kaphrao.jpg"><img src="/assets/sample-padthai.jpg"><img src="/assets/sample-tomyum.jpg"><img src="/assets/sample-somtam.jpg"><img src="/assets/sample-thaitea.jpg"><img src="/assets/sample-mango.jpg"></div><h1>QR <span>Order</span></h1><h2>ระบบสั่งอาหารด้วย QR สำหรับร้านอาหาร · ใช้ฟรี</h2>
    <div class="pills"><span class="pill">ลูกค้าสแกนแล้วสั่งเอง</span><span class="pill">ออเดอร์เข้าครัวทันที</span><span class="pill">เช็กบิล + QR พร้อมเพย์</span><span class="pill">รายงานยอดขาย</span></div>`);
  await sleep(4500);

  // ---------------------------------------------------------------- download from GitHub, unzip, start
  if (!quick) {
    await go("pc", "/__gh0", REPO);
    await layout("pc", "เว็บ GitHub");
    await cap("ดาวน์โหลด", `เปิดเว็บ ${REPO} โปรแกรมแจกฟรี ดาวน์โหลดได้เลย ไม่ต้องสมัครสมาชิก`, 5500);
    await cap("ดาวน์โหลด", "เลื่อนลงเล็กน้อย ทางขวามือมีหัวข้อ Releases กดที่ QR Order 0.3.0");
    await click("pc", "#hit", 1200);
    await go("pc", "/__gh1", REPO + "/releases");
    await cap("ดาวน์โหลด", "ในหัวข้อ Assets กดไฟล์ QR-Order-0.3.0.zip เพื่อดาวน์โหลด (ประมาณ 67 MB)", 2500);
    await click("pc", "#hit", 2500);
    await go("pc", "/__install", "This PC > Local Disk (C:) > QR-Order-demo");
    await layout("pc", "ภาพจอ Windows จริง");
    await cap("แตกไฟล์", "ไฟล์ที่ดาวน์โหลดจะอยู่ในโฟลเดอร์ Downloads (ในคลิปนี้ย้ายมาไว้ที่ C:\\QR-Order-demo) คลิกที่ไฟล์ 1 ครั้ง", 2500);
    await click("pc", "#hit", 1200);
    await cap("แตกไฟล์", "กดปุ่ม Extract all ด้านบน (หรือคลิกขวาที่ไฟล์ แล้วเลือก Extract All ก็ได้)", 1500);
    await click("pc", "#hit", 1500);
    await cap("แตกไฟล์", "ไม่ต้องแก้อะไร กด Extract แล้วรอสักครู่", 2000);
    await click("pc", "#hit", 1500);
    await S(`document.querySelector("#pcAddr").textContent = "This PC > Local Disk (C:) > QR-Order-demo > QR-Order-0.3.0"`);
    await cap("แตกไฟล์", "ได้โฟลเดอร์ QR-Order-0.3.0 ดับเบิลคลิกเข้าไปอีกหนึ่งชั้น", 2500);
    await click("pc", "#hit", 1200);
    await cap("แตกไฟล์", "นี่คือโฟลเดอร์ของโปรแกรม จะย้ายไปไว้ที่ไหนในเครื่องก็ได้ ข้อมูลของร้านจะเก็บอยู่ในโฟลเดอร์นี้", 5500);
    await cap("เปิดโปรแกรม", "ดับเบิลคลิกไฟล์ QR-Order (ช่อง Type เขียนว่า Windows Batch File) ไม่ต้องติดตั้งอะไรเพิ่ม", 2500);
    await click("pc", "#hit", 2000);
    await S(`document.querySelector("#pcAddr").textContent = "QR Order"`);
    await cap("เปิดโปรแกรม", "หน้าต่างสีดำนี้คือตัวโปรแกรม เปิดทิ้งไว้ตลอดเวลาที่ร้านเปิด ปิดหน้าต่าง = ปิดโปรแกรม", 6000);
    await until("pc", `(d.defaultView.next(), true)`);
    await cap("เปิดโปรแกรม", "ครั้งแรก Windows Firewall จะถามแบบนี้ กด Allow เพื่อให้มือถือใน Wi-Fi ของร้านเข้ามาสั่งได้", 7000);
    await cap("เปิดโปรแกรม", "ถ้ามีหน้าต่างสีฟ้า (Windows protected your PC) ขึ้นมาก่อน กด More info แล้วกด Run anyway", 6000);
  }

  // ---------------------------------------------------------------- 1 setup
  await go("pc", "/admin");
  await layout("pc", "คอมของร้าน");
  await cap("1 · ตั้งค่าครั้งแรก", "เบราว์เซอร์จะเปิดหน้านี้ขึ้นมาเอง (ถ้าไม่ขึ้น พิมพ์ localhost:3000/admin)", 5000);
  await cap("1 · ตั้งค่าครั้งแรก", "ใส่ชื่อร้าน จำนวนโต๊ะ และรหัสผ่านเจ้าของร้าน");
  await type("pc", "#s-shop", "ครัวบ้านสวน");
  await type("pc", "#s-tables", "8");
  await type("pc", "#s-pass", PASSWORD);
  await type("pc", "#s-pass2", PASSWORD);
  await click("pc", "#s-accept", 700);
  await click("pc", '[data-act="setup"]', 300);
  await until("pc", `d.querySelector('[data-act="sample"]')`);
  await sleep(800);

  // ---------------------------------------------------------------- 2 menu
  await cap("2 · เมนู", "ใส่เมนูของร้านเอง หรือกดใส่เมนูตัวอย่าง (รูปอาหารจริง) เพื่อลองเล่นก่อน", 2500);
  await click("pc", '[data-act="sample"]', 300);
  await until("pc", `d.querySelectorAll('[data-act="item-edit"]').length === 12`);
  await cap("2 · เมนู", "จัดเมนูเป็นหมวด แต่ละเมนูมีชื่อ ราคา คำอธิบาย และรูป", 4000);
  await click("pc", '[data-act="item-add"]');
  await cap("2 · เมนู", "เพิ่มเมนูใหม่ได้ในไม่กี่วินาที ถ่ายรูปจากมือถือใส่ได้เลย");
  await type("pc", "#i-name", "ข้าวหมูกรอบ");
  await type("pc", "#i-price", "65");
  await type("pc", "#i-detail", "หมูกรอบทอดเอง กรอบนอกนุ่มใน");
  await click("pc", 'form[data-form="item"] button.btn-primary', 300);
  await until("pc", `d.querySelectorAll('[data-act="item-edit"]').length === 13`);
  await sleep(1200);
  await click("pc", '[data-act="item-edit"][data-id="1"]', 300);
  await until("pc", `d.querySelectorAll('[data-act="opt-del"]').length === 5`);
  await cap("2 · เมนู", "ตัวเลือกของเมนู: แบบต้องเลือก 1 อย่าง (หมูสับ / ไก่ / หมูกรอบ) และแบบติ๊กเพิ่ม (พิเศษ +10 เพิ่มไข่ดาว +10)", 6000);
  await cap("2 · เมนู", "ใส่ชื่อภาษาอังกฤษได้ สำหรับลูกค้าต่างชาติ", 3500);
  await click("pc", '[data-act="modal-close"]', 600);
  await S(`await S.scroll("pc", '[data-act="cat-station"][data-to="kitchen"]', "center")`);
  await cap("2 · เมนู", "แต่ละหมวดเลือกได้ว่าส่งไปจอครัว หรือจอบาร์น้ำ", 4500);
  if (quick) throw "quick";

  // settings the viewer does not need to watch being typed
  await api("PUT", "/api/s/settings", { shopName: "ครัวบ้านสวน", shopAddress: "99 หมู่ 4 ต.บ้านสวน อ.เมือง จ.ชลบุรี 20000", promptpay: "0812345678", wifiName: "KruaBaanSuan", wifiPassword: "aroi1234", publicUrl: "" });
  await api("POST", "/api/s/staff", { name: "สมศรี", password: STAFF_PASSWORD });

  // ---------------------------------------------------------------- 3 QR
  await click("pc", '[data-act="tab"][data-t="qr"]', 300);
  await until("pc", `d.querySelector('[data-act="qr-new"]')`);
  await cap("3 · QR โต๊ะ", "ทุกโต๊ะมี QR ของตัวเอง ออเดอร์จะขึ้นชื่อโต๊ะตาม QR ที่ลูกค้าสแกน", 4500);
  await go("pc", "/print/qr");
  await until("pc", `d.querySelector("svg")`);
  await cap("3 · QR โต๊ะ", "กดพิมพ์ป้ายแล้วติดบนโต๊ะ ป้ายมี QR ต่อ Wi-Fi ร้านให้ลูกค้าด้วย", 5000);

  // ---------------------------------------------------------------- 4 the customer orders
  const qr = await api("GET", "/api/s/qr");
  const table = qr.tables[2];
  const token = table.url.split("/t/")[1];
  await S(`S.camera()`);
  await go("pc", "/kitchen");
  await layout("split", "จอครัว");
  await click("pc", '[data-act="sound"]', 300);
  await cap("4 · ลูกค้าสั่ง", "ลูกค้าเปิดกล้องมือถือส่อง QR บนโต๊ะ ไม่ต้องลงแอป ไม่ต้องสมัครสมาชิก", 4500);
  await go("phone", `/t/${token}`);
  await until("phone", `d.querySelector('[data-act="open"]')`);
  await cap("4 · ลูกค้าสั่ง", "ลูกค้าต่างชาติกด EN เมนูเปลี่ยนเป็นภาษาอังกฤษ");
  await click("phone", '[data-act="lang"]', 3500);
  await click("phone", '[data-act="lang"]', 800);
  await cap("4 · ลูกค้าสั่ง", "เห็นเมนูของร้านทันที แตะเมนูที่อยากสั่ง", 2500);
  await click("phone", '[data-act="open"][data-id="1"]');
  await cap("4 · ลูกค้าสั่ง", "วงกลม = ต้องเลือก 1 อย่าง · สี่เหลี่ยม = ติ๊กเพิ่มได้ ราคาบวกให้เอง");
  await click("phone", '[data-act="opt"][data-n="0"]', 900);
  await click("phone", '[data-act="opt"][data-n="2"]', 900);
  await click("phone", '[data-act="opt"][data-n="3"]', 700);
  await click("phone", '[data-act="opt"][data-n="4"]', 900);
  await cap("4 · ลูกค้าสั่ง", "แตะคำสั้นๆ เช่น ไม่เผ็ด หรือพิมพ์บอกครัวเองได้");
  await click("phone", '[data-act="quick"][data-q="ไม่เผ็ด"]', 400);
  await S(`const n = S.doc("phone").querySelector("#note"); n.scrollIntoView({ block: "center" }); for (const ch of " ไข่ดาวสุก") { n.value += ch; await S.wait(80); }`);
  await click("phone", '[data-act="item-qty"][data-d="1"]');
  await click("phone", '[data-act="add"]', 900);
  await click("phone", '[data-act="open"][data-id="6"]');
  await click("phone", '[data-act="add"]', 900);
  await click("phone", '[data-act="open"][data-id="9"]');
  await click("phone", '[data-act="add"]', 900);
  await cap("4 · ลูกค้าสั่ง", "แถบบอกขั้นตอนพาไปทีละขั้น: ดูตะกร้า แล้วกดยืนยันสั่งอาหาร");
  await click("phone", '[data-act="cart"]', 1800);
  await click("phone", '[data-act="send"]', 300);
  await until("pc", `d.querySelector('[data-act="next"]')`);
  await cap("5 · ครัว", "ออเดอร์ขึ้นจอครัวทันที พร้อมเสียงเตือน เห็นโต๊ะ จำนวน ตัวเลือกเสริม และหมายเหตุ", 5000);
  await cap("5 · ครัว", "กดรูปเครื่องพิมพ์เพื่อพิมพ์ใบออเดอร์ หรือเปิดให้พิมพ์เองทุกออเดอร์ใหม่", 4000);
  await cap("5 · ครัว", "ร้านที่มีบาร์น้ำ: ตั้งจอของบาร์ให้เห็นเฉพาะเครื่องดื่ม ครัวเห็นเฉพาะอาหาร");
  await click("pc", '[data-act="station"][data-s="bar"]', 3000);
  await click("pc", '[data-act="station"][data-s="kitchen"]', 3000);
  await click("pc", '[data-act="station"][data-s="all"]', 1200);

  // ---------------------------------------------------------------- 5 the kitchen
  await cap("5 · ครัว", "ครัวกดเริ่มทำ ลูกค้าเห็นสถานะเปลี่ยนบนมือถือเอง ไม่ต้องถามพนักงาน");
  await click("pc", '[data-act="next"][data-to="cooking"]', 1800);
  await click("pc", '[data-act="next"][data-to="done"]', 2500);
  await click("pc", '[data-act="all-served"]', 2500);
  await cap("5 · ครัว", "ลูกค้ากดเรียกพนักงานได้ เช่น ขอเช็กบิล จะขึ้นแถบแดงที่จอครัว");
  await click("phone", '[data-act="call"]', 300);
  await until("pc", `d.querySelector('[data-act="call-done"]')`);
  await sleep(3500);
  await click("pc", '[data-act="call-done"]', 1200);

  // sold out, live
  await go("pc", "/admin#menu");
  await S(`document.querySelector("#pcTag").textContent = "คอมของร้าน"`);
  await until("pc", `d.querySelector('[data-act="item-toggle"]')`);
  await click("phone", '[data-act="view"][data-v="menu"]', 600);
  await S(`await S.scroll("phone", '[data-act="open"][data-id="10"]')`);
  await cap("5 · ครัว", "ของหมด? ปิดสวิตช์ที่หน้าเมนู ลูกค้าทุกโต๊ะจะสั่งรายการนั้นไม่ได้ทันที");
  await click("pc", '[data-act="item-toggle"][data-id="10"]', 3500);

  // other tables, so the table screen and the report have something to show
  const order = (i: number, items: [number, number][]) => api("POST", `/api/s/bill/${qr.tables[i].id}/order`, { items: items.map(([id, qty]) => ({ id, qty, note: "", opts: id === 1 ? [0] : [] })) });
  for (const [i, items, pay] of [[0, [[2, 2], [8, 2]], "cash"], [5, [[5, 1], [6, 1], [7, 1], [11, 3]], "transfer"], [6, [[3, 3], [11, 3]], "cash"], [1, [[4, 2], [8, 1], [11, 1]], "cash"]] as const) {
    await order(i, items as any);
    const b = await api("GET", `/api/s/bill/${qr.tables[i].id}`);
    await api("POST", `/api/s/close-bill/${b.bill.id}`, { method: pay });
  }
  await order(4, [[1, 1], [3, 1], [9, 2]]);
  await order(7, [[5, 1], [6, 2]]);

  // ---------------------------------------------------------------- 6 bill
  await go("pc", "/admin");
  await S(`S.doc("pc").defaultView.location.hash = "tables"`);
  await layout("pc", "คอมของร้าน");
  await until("pc", `d.querySelector('[data-act="bill"]')`);
  await cap("6 · เช็กบิล", "หน้าโต๊ะ: เห็นว่าโต๊ะไหนมีลูกค้า ยอดเท่าไร เสิร์ฟครบหรือยัง อัปเดตเอง", 5000);
  await click("pc", `[data-act="bill"][data-id="${table.id}"]`, 300);
  await until("pc", `d.querySelector('[data-act="pay"]')`);
  await cap("6 · เช็กบิล", "บิลรวมทุกรายการของโต๊ะ มี QR พร้อมเพย์ให้ลูกค้าสแกนจ่ายตามยอดได้เลย", 5500);
  await cap("6 · เช็กบิล", "ให้ส่วนลดได้ในบิล ค่าบริการและ VAT ตั้งเป็นเปอร์เซ็นต์ครั้งเดียวในหน้าตั้งค่า");
  await click("pc", '[data-act="discount"]', 500);
  await S(`S.doc("pc").querySelector("#m-text").value = ""`);
  await type("pc", "#m-text", "20");
  await click("pc", 'form[data-form="text"] button.btn-primary', 300);
  await until("pc", `d.body.innerText.includes("ส่วนลด") && d.body.innerText.includes("ค่าอาหาร")`);
  await sleep(3000);
  await cap("6 · เช็กบิล", "ลูกค้าย้ายที่นั่ง หรือสองโต๊ะจ่ายรวมกัน กดย้าย / รวมโต๊ะ");
  await click("pc", '[data-act="move"]', 3500);
  await click("pc", '[data-act="modal-close"]', 700);
  await cap("6 · เช็กบิล", "ลูกค้าขอจ่ายแยก: เลือกรายการที่จะแยก ได้บิลใหม่ รับเงินทีละบิล");
  await click("pc", '[data-act="split"]', 1500);
  await S(`const b = [...S.doc("pc").querySelectorAll('[data-act="sp-all"]')].at(-1); b.dataset.pick = "1"`);
  await click("pc", '[data-act="sp-all"][data-pick]', 1500);
  await click("pc", '[data-act="split-go"]', 300);
  await until("pc", `d.querySelector("h3")?.textContent.includes("(แยก 1)") && d.querySelector('[data-act="pay"]')`);
  await sleep(3500);
  await click("pc", '[data-act="pay"][data-m="cash"]', 1500);
  await click("pc", '[data-act="ask-yes"]', 300);
  await until("pc", `d.body.innerText.includes("พิมพ์ใบเสร็จ")`);
  await sleep(2000);
  await click("pc", '[data-act="modal-close"]', 800);
  await click("pc", `[data-act="bill"][data-id="${table.id}"]`, 300);
  await until("pc", `d.querySelector('[data-act="pay"]')`);
  await cap("6 · เช็กบิล", "รับเงินแล้วกดปิดโต๊ะ เลือกเงินสดหรือเงินโอน แล้วพิมพ์ใบเสร็จได้");
  await click("pc", '[data-act="pay"][data-m="transfer"]', 1500);
  await click("pc", '[data-act="ask-yes"]', 300);
  await until("pc", `d.body.innerText.includes("พิมพ์ใบเสร็จ")`);
  await sleep(3000);
  await click("pc", '[data-act="modal-close"]', 800);

  // take-away + "staff opens the table first"
  await cap("6 · เช็กบิล", "ลูกค้าสั่งกลับบ้าน กดปุ่มเดียว ได้บิลแยก ไม่ต้องมีโต๊ะ");
  await click("pc", '[data-act="takeaway"]', 300);
  await until("pc", `d.querySelector("h3")?.textContent === "กลับบ้าน 1"`);
  await S(`const s = S.doc("pc").querySelector("#b-item"); s.value = "2"; s.dispatchEvent(new Event("change", { bubbles: true }))`);
  await until("pc", `d.querySelector('[data-act="s-opt"]')`);
  await click("pc", '[data-act="s-opt"][data-n="0"]', 700);
  await click("pc", '[data-act="staff-order"]', 300);
  await until("pc", `d.body.innerText.includes("+ พิเศษ")`);
  await sleep(3000);
  await click("pc", '[data-act="modal-close"]', 800);
  await api("PUT", "/api/s/settings", { shopName: "ครัวบ้านสวน", promptpay: "0812345678", wifiName: "KruaBaanSuan", wifiPassword: "aroi1234", publicUrl: "", requireOpen: true });
  await until("pc", `d.body.innerText.includes("ปิดอยู่")`);
  await cap("6 · เช็กบิล", "กันคนสั่งจากนอกร้าน: ตั้งให้พนักงานกดเปิดโต๊ะก่อน ลูกค้าจึงสั่งได้", 3500);
  await click("pc", `[data-act="bill"][data-id="${qr.tables[0].id}"]`, 300);
  await until("pc", `d.querySelector('[data-act="table-open"]')`);
  await sleep(1500);
  await click("pc", '[data-act="table-open"]', 2500);
  await click("pc", '[data-act="modal-close"]', 1800);

  // ---------------------------------------------------------------- 7 report
  await click("pc", '[data-act="tab"][data-t="report"]', 300);
  await until("pc", `d.body.innerText.includes("เมนูขายดี")`);
  await cap("7 · รายงาน", "ยอดขายวันนี้ จำนวนบิล แยกเงินสดกับเงินโอน และเมนูขายดี", 6000);
  await cap("7 · รายงาน", "สิ้นวันกดพิมพ์สรุปยอด หรือดาวน์โหลดเป็นไฟล์ Excel (CSV) ให้คนทำบัญชี", 4500);
  await S(`await S.scroll("pc", "section.mt-4", "center")`);
  await cap("7 · รายงาน", "บันทึกการทำงาน: ใครยกเลิกรายการ ให้ส่วนลด รับเงิน ย้ายหรือแยกบิล เมื่อไร", 6000);

  // ---------------------------------------------------------------- 8 settings
  await click("pc", '[data-act="tab"][data-t="settings"]', 300);
  await until("pc", `d.querySelector("#st-shop")`);
  // same as in the manual screenshots: a neutral path instead of this PC's temp folder
  await S(`for (const el of S.doc("pc").querySelectorAll("span.break-all")) if (/qro-demo/.test(el.textContent)) el.textContent = "C:\\\\QR-Order\\\\data\\\\qr-order.sqlite"`);
  await cap("8 · ตั้งค่า", "ใส่พร้อมเพย์ของร้าน และชื่อ Wi-Fi ที่จะพิมพ์ลงป้าย QR", 4000);
  await S(`await S.scroll("pc", "#st-open", "center")`);
  await cap("8 · ตั้งค่า", "ค่าบริการ ภาษีมูลค่าเพิ่ม และการเปิดโต๊ะ ตั้งที่นี่ครั้งเดียว", 4500);
  await S(`await S.scroll("pc", "#sf-name", "center")`);
  await cap("8 · ตั้งค่า", "พนักงานแต่ละคนมีรหัสของตัวเอง: ใช้จอครัวและเช็กบิลได้ แต่ไม่เห็นยอดขาย และแก้ราคาไม่ได้", 5500);
  await S(`await S.scroll("pc", "#st-dburl", "center")`);
  await cap("8 · ตั้งค่า", "เลือกฐานข้อมูลได้ 2 แบบ: SQLite (ไฟล์ในคอมร้าน) หรือ Supabase (ออนไลน์)", 5000);
  await cap("8 · ตั้งค่า", "สำรองให้เองทุกวัน และดาวน์โหลดทั้งร้านเป็นไฟล์เดียว ใช้ย้ายเครื่องหรือย้ายฐานข้อมูลได้", 4500);

  // ---------------------------------------------------------------- two ways + ending
  await S(`await S.hideCaption()`);
  await card(`<h2 style="font-size:64px;font-weight:700;color:#1c1917">ใช้ได้ 2 แบบ</h2><div class="cols">
    <div class="col"><b>แบบ Wi-Fi ร้าน</b><ul><li>โปรแกรมอยู่ในคอมของร้าน</li><li>ลูกค้าต่อ Wi-Fi ร้านแล้วสแกน</li><li>ไม่ต้องมีอินเทอร์เน็ต</li><li>ติดตั้งง่าย: แตกไฟล์ ดับเบิลคลิก</li></ul></div>
    <div class="col"><b>แบบออนไลน์</b><ul><li>โปรแกรมอยู่บนโฮสต์</li><li>ลูกค้าใช้เน็ตมือถือสแกนได้เลย</li><li>เก็บข้อมูลที่ Supabase</li><li>ร้านไม่ต้องเปิดคอมทิ้งไว้</li></ul></div></div>`);
  await sleep(8000);
  await card(`<div class="photos"><img src="/assets/sample-kaphrao.jpg"><img src="/assets/sample-padthai.jpg"><img src="/assets/sample-tomyum.jpg"><img src="/assets/sample-somtam.jpg"><img src="/assets/sample-thaitea.jpg"><img src="/assets/sample-mango.jpg"></div><h1>QR <span>Order</span></h1><h2>ดาวน์โหลดฟรีที่ github.com/konpobcode/QR-Order</h2>
    <div class="pills"><span class="pill">มีคู่มือภาษาไทย 3 เล่มในโฟลเดอร์ docs</span><span class="pill">เล่ม 1 ติดตั้งแบบ Wi-Fi ร้าน</span><span class="pill">เล่ม 2 ติดตั้งแบบออนไลน์</span><span class="pill">เล่ม 3 ใช้งานประจำวัน</span></div>`);
  await sleep(7000);
} catch (e) {
  if (e !== "quick") console.log("FAILED:", e);
} finally {
  // when each click and key happened, in seconds from the first frame (the page clock and the frame clock are both wall time)
  const ev = await S<[string, number][]>("return window.EV").then((a) => a.map(([k, ms]) => [k, ms / 1000 - t0] as [string, number])).catch(() => [] as [string, number][]);
  recording = false;
  await cdp.send("Page.stopScreencast").catch(() => {});
  if (last) for (let i = 0; i < 15; i++) ff.stdin.write(last);
  await ff.stdin.end();
  await ff.exited;
  const wav = out.replace(".mp4", ".wav");
  mixSound(ev, (written + 15) / 30, wav);
  await Bun.spawn(["ffmpeg", "-y", "-loglevel", "error", "-i", silent, "-i", wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out], { stdout: "ignore", stderr: "inherit" }).exited;
  rmSync(silent); rmSync(wav);
  writeFileSync(out.replace(".mp4", "-chapters.txt"), chapters.join("\n") + "\n");
  console.log(`sound: ${ev.filter((e) => e[0] === "k").length} keys, ${ev.filter((e) => e[0] === "c").length} clicks`);
  console.log(`${out}: ${got} frames captured, ${written + 15} written (${((written + 15) / 30).toFixed(1)} s), capture rate ${(got / (written / 30)).toFixed(1)} fps`);
  await demo.stop();
  process.exit(0);
}
