// The shop's page: first-time setup, login, then 5 tabs (tables, menu, QR, report, settings); staff see 2 of them
import { $, esc, baht, api, toast, live, onAct, badge, paint, timeTH, dateTH, icon, logo } from "/assets/common.js";

let state = null;
let tab = location.hash.slice(1) || "tables";
let d = {}; // data of the tab on screen
let modal = null; // { type, ... }
let range = "today";

const owner = () => state?.role !== "staff";
/** staff see the tables and the "sold out" switches only */
const tabs = () => (owner() ? TABS : TABS.filter(([k]) => k === "tables" || k === "menu"));
const TABS = [
  ["tables", "โต๊ะ / บิล", "table"],
  ["menu", "เมนูอาหาร", "list"],
  ["qr", "QR โต๊ะ", "qr"],
  ["report", "รายงาน", "chart"],
  ["settings", "ตั้งค่า", "gear"],
];

// ------------------------------------------------------------------ start
async function boot() {
  try {
    state = await api("GET", "/api/state");
  } catch (e) {
    return ($("#app").innerHTML = `<p class="p-10 text-center">${esc(e.message)}</p>`);
  }
  if (!state.setup || !state.loggedIn) return render();
  if (!tabs().some(([k]) => k === tab)) tab = "tables";
  if (new URLSearchParams(location.search).get("next") === "kitchen") return (location.href = "/kitchen"); // came from the kitchen screen
  await refresh();
  live("/api/s/events", () => {
    // only the screens that show orders reload by themselves (forms being typed in are left alone)
    if (tab === "tables" && (!modal || modal.type === "bill")) refresh();
  });
}

function range2() {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const from = new Date(day);
  const to = new Date(day);
  to.setDate(to.getDate() + 1);
  if (range === "yesterday") from.setDate(from.getDate() - 1), to.setDate(to.getDate() - 1);
  if (range === "week") from.setDate(from.getDate() - 6);
  if (range === "month") from.setDate(1);
  return `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`;
}

async function refresh() {
  const want = tab;
  try {
    // filled in first, shown after: a reload that finishes late (the tab was changed meanwhile) must not put its data on another tab's screen
    let next;
    if (want === "tables") {
      next = await api("GET", "/api/s/tables");
      next.menu = await api("GET", "/api/s/menu");
      const bill = modal?.type === "bill" ? await api("GET", `/api/s/bill/${modal.tableId}`) : null;
      if (bill && modal?.type === "bill") modal.bill = bill;
    } else if (want === "menu") next = await api("GET", "/api/s/menu");
    else if (want === "qr") next = await api("GET", "/api/s/qr");
    else if (want === "report") next = await api("GET", `/api/s/report?${range2()}`);
    else if (want === "settings") next = await api("GET", "/api/s/settings");
    if (want !== tab) return;
    d = next;
  } catch (e) {
    if (e.status === 401) return (state.loggedIn = false), render();
    toast(e.message, true);
  }
  render();
}

// ------------------------------------------------------------------ screens
function setupHtml() {
  return `<div class="mx-auto max-w-md px-5 py-10">
    <div class="text-center"><div class="flex justify-center">${logo(56)}</div><h1 class="mt-3 text-2xl font-semibold">ยินดีต้อนรับสู่ QR Order</h1><p class="mt-1 text-stone-500">ตั้งค่าครั้งแรก ใช้เวลาไม่ถึง 1 นาที</p></div>
    <div class="card mt-6 space-y-4 p-5">
      <div><label class="label" for="s-shop">ชื่อร้าน</label><input id="s-shop" data-keep class="input" placeholder="เช่น ครัวป้าแดง" /></div>
      <div><label class="label" for="s-tables">จำนวนโต๊ะ</label><input id="s-tables" data-keep class="input" type="number" min="1" max="200" value="10" /><p class="mt-1 text-sm text-stone-500">เพิ่ม ลด หรือเปลี่ยนชื่อโต๊ะทีหลังได้</p></div>
      <div><label class="label" for="s-pass">ตั้งรหัสผ่านเจ้าของร้าน (อย่างน้อย 6 ตัว)</label><input id="s-pass" data-keep class="input" type="password" autocomplete="new-password" /></div>
      <div><label class="label" for="s-pass2">พิมพ์รหัสผ่านอีกครั้ง</label><input id="s-pass2" data-keep class="input" type="password" autocomplete="new-password" /></div>
      ${state.needCode ? `<div><label class="label" for="s-code">รหัสตั้งค่า (SETUP_CODE ที่ใส่ไว้ในโฮสต์)</label><input id="s-code" data-keep class="input" /></div>` : ""}
      <button data-act="setup" class="btn btn-primary w-full py-3">เริ่มใช้งาน</button>
    </div>
    <p class="mt-4 text-center text-sm text-stone-500">จดรหัสผ่านไว้ด้วย ใช้เข้าหน้าหลังร้านและจอครัว</p></div>`;
}

function loginHtml() {
  return `<div class="mx-auto max-w-sm px-5 py-16">
    <div class="text-center"><div class="flex justify-center">${logo(56)}</div><h1 class="mt-3 text-2xl font-semibold">${esc(state.shop)}</h1><p class="mt-1 text-stone-500">เข้าสู่หน้าหลังร้าน</p></div>
    <form data-form="login" class="card mt-6 space-y-4 p-5">
      <div><label class="label" for="l-pass">รหัสผ่าน</label><input id="l-pass" data-keep class="input" type="password" autocomplete="current-password" autofocus /></div>
      <button class="btn btn-primary w-full py-3">เข้าสู่ระบบ</button>
    </form></div>`;
}

function tablesHtml() {
  const open = d.tables.filter((t) => t.bill);
  return `
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <div class="flex-1"><h2 class="text-xl font-bold">โต๊ะทั้งหมด</h2><p class="text-sm text-stone-500">มีลูกค้า ${open.length} โต๊ะ · ยอดค้างชำระ ฿${baht(open.reduce((s, t) => s + t.bill.total, 0))} · กดที่โต๊ะเพื่อดูบิล</p></div>
      <button data-act="takeaway" class="btn btn-soft">${icon("basket")} สั่งกลับบ้าน</button>
      ${owner() ? `<button data-act="table-add" class="btn btn-primary">+ เพิ่มโต๊ะ</button>` : ""}
    </div>
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      ${d.tables
        .map((t) => {
          const shut = d.requireOpen && !t.bill && !t.open; // the shop opens tables by hand, and this one is not open
          return `<button data-act="bill" data-id="${t.id}" class="relative overflow-hidden rounded-xl border p-4 text-left transition hover:border-stone-400 ${t.bill ? "border-amber-300 bg-amber-50" : shut ? "border-stone-200 bg-stone-100" : "border-stone-200 bg-white"}">${t.bill ? `<span class="absolute inset-y-0 left-0 w-1.5 ${t.bill.waiting ? "bg-amber-500" : "bg-brand-600"}"></span>` : ""}
            <div class="flex items-center gap-2 text-lg font-semibold">${t.kind === "takeaway" ? icon("basket") : ""}${esc(t.name)}</div>
            ${
              t.bill
                ? `<div class="price mt-2 text-2xl">฿${baht(t.bill.total)}</div>
                   <div class="mt-1 text-sm font-semibold ${t.bill.waiting ? "text-amber-800" : "text-brand-700"}">${t.bill.waiting ? `รอเสิร์ฟ ${t.bill.waiting} รายการ` : "เสิร์ฟครบแล้ว รอเช็กบิล"}</div>`
                : shut
                  ? `<div class="mt-2 text-2xl text-stone-400">ปิดอยู่</div><div class="mt-1 text-sm text-stone-500">กดเพื่อเปิดโต๊ะ</div>`
                  : `<div class="mt-2 text-2xl ${d.requireOpen ? "text-brand-700" : "text-stone-300"}">${d.requireOpen ? "เปิดแล้ว" : "ว่าง"}</div><div class="mt-1 text-sm text-stone-400">${d.requireOpen ? "รอลูกค้าสั่ง" : "ยังไม่มีออเดอร์"}</div>`
            }
          </button>`;
        })
        .join("")}
    </div>`;
}

function menuHtml() {
  if (!d.categories.length)
    return `<div class="card mx-auto max-w-lg p-8 text-center"><div class="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-50 text-2xl text-brand-700">${icon("list")}</div><h2 class="mt-2 text-xl font-bold">ยังไม่มีเมนู</h2>
      <p class="mt-1 text-stone-500">เริ่มจากสร้างหมวด (เช่น อาหารจานเดียว เครื่องดื่ม) แล้วเพิ่มเมนูในหมวดนั้น</p>
      <div class="mt-5 flex flex-wrap justify-center gap-3"><button data-act="cat-add" class="btn btn-primary">+ สร้างหมวดแรก</button><button data-act="sample" class="btn btn-soft">ใส่เมนูตัวอย่าง (มีรูปอาหารจริง)</button></div></div>`;
  return `
    <div class="mb-4 flex items-center gap-3"><div class="flex-1"><h2 class="text-xl font-bold">เมนูอาหาร</h2><p class="text-sm text-stone-500">ปิดสวิตช์ "มีขาย" เมื่อของหมด ลูกค้าจะสั่งรายการนั้นไม่ได้ทันที</p></div>
      ${owner() ? `<button data-act="cat-add" class="btn btn-primary">+ เพิ่มหมวด</button>` : ""}</div>
    <div class="space-y-5">
      ${d.categories
        .map((c) => {
          const items = d.items.filter((i) => i.category_id === c.id);
          return `<section class="card overflow-hidden">
            <div class="flex items-center gap-2 border-b border-stone-100 bg-stone-50 px-4 py-3">
              <h3 class="flex-1 text-lg font-semibold">${esc(c.name)} <span class="text-sm font-normal text-stone-400">${items.length} รายการ</span></h3>
              ${
                owner()
                  ? `<button data-act="cat-edit" data-id="${c.id}" class="btn btn-soft btn-sm">เปลี่ยนชื่อ</button>
              <button data-act="cat-del" data-id="${c.id}" class="btn btn-danger btn-sm">ลบหมวด</button>
              <button data-act="item-add" data-cat="${c.id}" class="btn btn-primary btn-sm">+ เพิ่มเมนู</button>`
                  : ""
              }
            </div>
            <div class="divide-y divide-stone-100">
              ${
                items
                  .map(
                    (i) => `<div class="flex items-center gap-3 px-4 py-2.5">
                      ${i.has_image ? `<img src="/api/img/${i.id}?v=${Date.now()}" alt="" class="h-12 w-12 flex-none rounded-lg object-cover" />` : `<div class="grid h-12 w-12 flex-none place-items-center rounded-lg bg-stone-100 text-xl text-stone-300">${icon("plate")}</div>`}
                      <div class="min-w-0 flex-1"><div class="truncate font-medium ${i.available ? "" : "text-stone-400"}">${esc(i.name)}</div>${i.detail ? `<div class="truncate text-sm text-stone-500">${esc(i.detail)}</div>` : ""}${i.options.length ? `<div class="truncate text-sm text-brand-700">ตัวเลือกเสริม: ${esc(i.options.map((o) => o.name + (o.price ? ` +${baht(o.price)}` : "")).join(" · "))}</div>` : ""}</div>
                      <div class="w-20 flex-none text-right font-semibold">฿${baht(i.price)}</div>
                      <button data-act="item-toggle" data-id="${i.id}" data-on="${i.available}" class="flex w-24 flex-none items-center gap-2 text-sm ${i.available ? "text-brand-700" : "text-stone-400"}">
                        <span class="relative h-6 w-11 rounded-full transition ${i.available ? "bg-brand-500" : "bg-stone-300"}"><span class="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${i.available ? "left-[22px]" : "left-0.5"}"></span></span>${i.available ? "มีขาย" : "หมด"}</button>
                      ${owner() ? `<button data-act="item-edit" data-id="${i.id}" class="btn btn-soft btn-sm">แก้ไข</button>
                      <button data-act="item-del" data-id="${i.id}" class="btn btn-danger btn-sm">ลบ</button>` : ""}
                    </div>`,
                  )
                  .join("") || `<p class="px-4 py-5 text-center text-stone-400">หมวดนี้ยังไม่มีเมนู</p>`
              }
            </div>
          </section>`;
        })
        .join("")}
    </div>`;
}

function qrHtml() {
  const lan = /^http:\/\/(\d+\.){3}\d+/.test(d.base);
  return `
    <div class="mb-4 flex flex-wrap items-center gap-3"><div class="flex-1"><h2 class="text-xl font-bold">QR ของแต่ละโต๊ะ</h2><p class="text-sm text-stone-500">พิมพ์แล้วติดไว้บนโต๊ะ ลูกค้าสแกนด้วยกล้องมือถือได้เลย ไม่ต้องลงแอป</p></div>
      <a href="/print/qr" target="_blank" class="btn btn-primary">${icon("printer")} พิมพ์ป้าย QR ทุกโต๊ะ</a></div>
    <div class="mb-4 rounded-xl border px-4 py-3 ${lan ? "border-amber-200 bg-amber-50" : "border-brand-200 bg-brand-50"}">
      <div>ที่อยู่ที่ฝังใน QR ตอนนี้: <b class="break-all">${esc(d.base)}</b></div>
      <div class="mt-1 text-sm text-stone-600">${
        lan
          ? `แบบ Wi-Fi ร้าน: ลูกค้าต้องต่อ Wi-Fi ของร้านก่อนสแกน${d.wifiName ? ` (ป้ายที่พิมพ์จะมี QR ต่อ Wi-Fi "${esc(d.wifiName)}" ให้ด้วย)` : ` — ใส่ชื่อ Wi-Fi ในหน้า "ตั้งค่า" เพื่อให้ป้ายมี QR ต่อ Wi-Fi`} ถ้าเลขที่อยู่ของคอมเครื่องนี้เปลี่ยน ต้องพิมพ์ QR ใหม่ (ดูวิธีล็อกเลขในคู่มือ)`
          : `แบบออนไลน์: ลูกค้าใช้อินเทอร์เน็ตของตัวเองสแกนได้เลย`
      }</div>
    </div>
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      ${d.tables
        .map(
          (t) => `<div class="card p-3 text-center">
            <div class="font-semibold">${esc(t.name)}</div>
            <div class="mx-auto my-2 w-full max-w-[150px]">${t.qr}</div>
            <a href="${esc(t.url)}" target="_blank" class="text-sm text-brand-700 underline">เปิดหน้าลูกค้า</a>
            <button data-act="qr-new" data-id="${t.id}" data-name="${esc(t.name)}" class="mt-1 block w-full text-xs text-stone-400 hover:text-red-600">สร้าง QR ใหม่ (อันเก่าใช้ไม่ได้)</button>
          </div>`,
        )
        .join("")}
    </div>`;
}

function reportHtml() {
  const R = [["today", "วันนี้"], ["yesterday", "เมื่อวาน"], ["week", "7 วันล่าสุด"], ["month", "เดือนนี้"]];
  const max = Math.max(1, ...d.top.map((t) => t.qty));
  const box = (label, value, cls = "") => `<div class="card p-4"><div class="text-sm text-stone-500">${label}</div><div class="mt-1 text-2xl font-semibold ${cls}">${value}</div></div>`;
  return `
    <div class="mb-4 flex flex-wrap items-center gap-2"><h2 class="mr-auto text-xl font-bold">รายงานยอดขาย</h2>
      ${R.map(([k, t]) => `<button data-act="range" data-r="${k}" class="btn btn-sm ${range === k ? "btn-primary" : "btn-soft"}">${t}</button>`).join("")}</div>
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      ${box("ยอดขายรวม", "฿" + baht(d.total), "text-brand-700")}${box("จำนวนบิล", d.bills.length)}${box("เงินสด", "฿" + baht(d.cash))}${box("เงินโอน", "฿" + baht(d.transfer))}
    </div>
    ${d.discount || d.service || d.vat ? `<p class="mt-3 text-sm text-stone-600">ในยอดขายรวมนี้: ส่วนลดที่ให้ไป ฿${baht(d.discount)} · ค่าบริการ ฿${baht(d.service)} · ภาษีมูลค่าเพิ่ม ฿${baht(d.vat)}</p>` : ""}
    <div class="mt-4 grid gap-4 lg:grid-cols-2">
      <section class="card p-4"><h3 class="mb-3 font-semibold">เมนูขายดี</h3>
        ${
          d.top
            .map(
              (t) => `<div class="mb-2.5"><div class="flex justify-between text-sm"><span>${esc(t.name)}</span><span class="text-stone-500">ขาย ${t.qty} · ฿${baht(t.amount)}</span></div>
                <div class="mt-1 h-2 rounded-full bg-stone-100"><div class="h-2 rounded-full bg-brand-500" style="width:${(t.qty / max) * 100}%"></div></div></div>`,
            )
            .join("") || `<p class="py-6 text-center text-stone-400">ยังไม่มียอดขายในช่วงนี้</p>`
        }
      </section>
      <section class="card p-4"><h3 class="mb-3 font-semibold">บิลที่ปิดแล้ว</h3>
        <div class="divide-y divide-stone-100">
          ${
            d.bills
              .map(
                (b) => `<div class="flex items-center gap-3 py-2 text-sm"><span class="w-28 flex-none text-stone-500">${dateTH(b.closed_at)} ${timeTH(b.closed_at)}</span><span class="flex-1">${esc(b.table_name)}</span>
                  <span class="badge ${b.pay_method === "cash" ? "bg-brand-100 text-brand-800" : "bg-sky-100 text-sky-800"}">${b.pay_method === "cash" ? "เงินสด" : "โอน"}</span>
                  <span class="w-20 text-right font-semibold">฿${baht(b.total)}</span><a href="/print/receipt/${b.id}" target="_blank" class="text-brand-700 underline">ใบเสร็จ</a></div>`,
              )
              .join("") || `<p class="py-6 text-center text-stone-400">ยังไม่มีบิล</p>`
          }
        </div>
      </section>
    </div>`;
}

function settingsHtml() {
  const f = (id, label, value, extra = "", hint = "") =>
    `<div><label class="label" for="${id}">${label}</label><input id="${id}" data-keep class="input" value="${esc(value)}" ${extra} />${hint ? `<p class="mt-1 text-sm text-stone-500">${hint}</p>` : ""}</div>`;
  return `<h2 class="mb-4 text-xl font-bold">ตั้งค่า</h2>
    <div class="grid items-start gap-4 lg:grid-cols-2">
      <section class="card space-y-4 p-5"><h3 class="font-semibold">ข้อมูลร้าน</h3>
        ${f("st-shop", "ชื่อร้าน", d.shopName)}
        ${f("st-pp", "พร้อมเพย์ของร้าน (เบอร์มือถือ หรือเลขบัตรประชาชน)", d.promptpay, 'inputmode="numeric" placeholder="เว้นว่างได้ถ้าไม่รับโอน"', "ใส่แล้วหน้าบิลจะมี QR ให้ลูกค้าสแกนจ่ายตามยอด ตรวจสอบชื่อบัญชีที่ขึ้นในแอปธนาคารก่อนใช้จริง")}
        <h3 class="pt-2 font-semibold">Wi-Fi ของร้าน (สำหรับแบบ Wi-Fi ร้าน)</h3>
        ${f("st-wn", "ชื่อ Wi-Fi", d.wifiName, 'placeholder="เว้นว่างได้"', "ใส่แล้วป้าย QR จะมี QR ต่อ Wi-Fi ให้ลูกค้าสแกนก่อน")}
        ${f("st-wp", "รหัส Wi-Fi", d.wifiPassword, 'placeholder="เว้นว่างถ้า Wi-Fi ไม่มีรหัส"')}
        <h3 class="pt-2 font-semibold">ที่อยู่ออนไลน์ (สำหรับแบบออนไลน์)</h3>
        ${f("st-url", "ที่อยู่เว็บของร้าน", d.publicUrl, `placeholder="${esc(d.envPublicUrl || "เว้นว่าง = ใช้ที่อยู่ในร้าน " + (d.lan[0] ?? ""))}"`, `QR จะฝังที่อยู่นี้ ตอนนี้ใช้: <b>${esc(d.base)}</b>`)}
        <h3 class="pt-2 font-semibold">ค่าบริการ และภาษี</h3>
        <div class="flex gap-3"><div class="flex-1">${f("st-svc", "ค่าบริการ (%)", d.serviceRate, 'type="number" min="0" max="100" step="0.5"')}</div><div class="flex-1">${f("st-vat", "ภาษีมูลค่าเพิ่ม (%)", d.vatRate, 'type="number" min="0" max="100" step="0.5"')}</div></div>
        <p class="-mt-2 text-sm text-stone-500">ใส่ 0 ถ้าไม่คิด ระบบบวกเพิ่มจากค่าอาหารให้เองในบิล ใบเสร็จ และ QR พร้อมเพย์ (ร้านที่ไม่ได้จด VAT ให้ใส่ 0)</p>
        <h3 class="pt-2 font-semibold">การเปิดโต๊ะ</h3>
        <label class="flex items-start gap-3"><input id="st-open" data-keep type="checkbox" class="mt-1 h-5 w-5 accent-[#137443]" ${d.requireOpen ? "checked" : ""} /><span><b>พนักงานต้องกดเปิดโต๊ะก่อน ลูกค้าจึงสั่งได้</b><span class="block text-sm text-stone-500">กันคนถ่ายรูป QR ไว้แล้วสั่งจากนอกร้าน (แนะนำสำหรับแบบออนไลน์) โต๊ะจะปิดเองเมื่อเช็กบิล</span></span></label>
        <button data-act="st-save" class="btn btn-primary w-full">บันทึก</button>
      </section>
      <div class="space-y-4">
        <section class="card space-y-3 p-5"><h3 class="font-semibold">สำรองและกู้ข้อมูล</h3>
          <p class="text-sm text-stone-500">ไฟล์สำรองเก็บทุกอย่าง (เมนู โต๊ะ บิล ยอดขาย การตั้งค่า) ใช้ย้ายเครื่อง หรือย้ายระหว่าง SQLite กับ Supabase ได้</p>
          <p class="text-sm text-stone-500">โปรแกรมบนคอมของร้านสำรองให้เองวันละครั้ง เก็บ 14 วันล่าสุดไว้ในโฟลเดอร์ <b>data\\backups</b> (ควรคัดลอกไปไว้ที่อื่นด้วย เช่น แฟลชไดรฟ์)</p>
          <div class="flex flex-wrap gap-3"><a href="/api/s/backup" class="btn btn-soft">${icon("download")} ดาวน์โหลดไฟล์สำรอง</a>
            <label class="btn btn-soft">${icon("upload")} กู้จากไฟล์สำรอง<input id="st-file" type="file" accept=".json,application/json" class="hidden" /></label></div>
        </section>
        <section class="card space-y-3 p-5"><h3 class="font-semibold">ฐานข้อมูล</h3>
          <p class="text-sm">ตอนนี้ใช้: <b>${d.db.kind === "sqlite" ? "SQLite (ไฟล์ในเครื่องนี้)" : "Supabase / Postgres"}</b><br /><span class="break-all text-stone-500">${esc(d.db.where)}</span></p>
          ${
            d.db.locked
              ? `<p class="text-sm text-stone-500">เครื่องนี้กำหนดฐานข้อมูลจากค่า DATABASE_URL ของโฮสต์ ถ้าจะเปลี่ยนให้แก้ที่หน้าตั้งค่าของโฮสต์</p>`
              : `<div class="flex gap-4 text-sm"><label class="flex items-center gap-2"><input type="radio" name="dbk" value="sqlite" ${d.db.kind === "sqlite" ? "checked" : ""} /> SQLite</label>
                   <label class="flex items-center gap-2"><input type="radio" name="dbk" value="postgres" ${d.db.kind === "postgres" ? "checked" : ""} /> Supabase</label></div>
                 <input id="st-dburl" data-keep class="input" placeholder="Connection string ของ Supabase (postgresql://...)" />
                 <p class="text-sm text-stone-500">ข้อมูลไม่ย้ายตามเอง: ดาวน์โหลดไฟล์สำรองก่อน เปลี่ยนฐานข้อมูล ปิดแล้วเปิดโปรแกรมใหม่ แล้วกู้จากไฟล์สำรอง</p>
                 <button data-act="db-save" class="btn btn-soft w-full">เปลี่ยนฐานข้อมูล</button>`
          }
        </section>
        <section class="card space-y-3 p-5"><h3 class="font-semibold">รหัสสำหรับพนักงาน <span class="badge ${d.hasStaffPassword ? "bg-brand-100 text-brand-800" : "bg-stone-100 text-stone-600"}">${d.hasStaffPassword ? "ตั้งไว้แล้ว" : "ยังไม่ได้ตั้ง"}</span></h3>
          <p class="text-sm text-stone-500">พนักงานเข้าด้วยรหัสนี้จะใช้ได้แค่ จอครัว โต๊ะ/บิล รับเงิน และปิด "ของหมด" — ไม่เห็นรายงาน ตั้งค่า และแก้ราคาเมนูไม่ได้</p>
          <input id="sp-new" data-keep class="input" type="password" placeholder="รหัสพนักงานใหม่ (อย่างน้อย 4 ตัว)" autocomplete="new-password" />
          <div class="flex gap-3"><button data-act="sp-save" class="btn btn-soft flex-1">${d.hasStaffPassword ? "เปลี่ยนรหัสพนักงาน" : "ตั้งรหัสพนักงาน"}</button>${d.hasStaffPassword ? `<button data-act="sp-off" class="btn btn-danger">ยกเลิกรหัสนี้</button>` : ""}</div>
        </section>
        <section class="card space-y-3 p-5"><h3 class="font-semibold">เปลี่ยนรหัสผ่านเจ้าของร้าน</h3>
          <input id="pw-old" data-keep class="input" type="password" placeholder="รหัสผ่านเดิม" autocomplete="current-password" />
          <input id="pw-new" data-keep class="input" type="password" placeholder="รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)" autocomplete="new-password" />
          <button data-act="pw-save" class="btn btn-soft w-full">เปลี่ยนรหัสผ่าน</button>
        </section>
        <p class="px-1 text-sm text-stone-500">รูปเมนูตัวอย่างเป็นภาพถ่ายจริงที่ใช้ได้ฟรี <a href="/assets/sample-credits.html" target="_blank" class="underline">ดูเครดิตผู้ถ่ายและฟอนต์</a></p>
      </div>
    </div>`;
}

// ------------------------------------------------------------------ pop-up windows
function modalHtml() {
  if (!modal) return "";
  const wrap = (inner, wide = false) => `<div class="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:items-center" data-act="modal-bg">
    <div class="w-full ${wide ? "max-w-3xl" : "max-w-md"} rounded-xl bg-white p-5 shadow-xl">${inner}</div></div>`;
  const m = modal;
  if (m.type === "ask")
    return wrap(`<h3 class="text-lg font-semibold">${esc(m.title)}</h3>${m.text ? `<p class="mt-2 text-stone-600">${esc(m.text)}</p>` : ""}
      <div class="mt-5 flex gap-3"><button data-act="modal-close" class="btn btn-soft flex-1">ไม่</button><button data-act="ask-yes" class="btn ${m.danger ? "bg-red-600 text-white" : "btn-primary"} flex-1">${esc(m.yes)}</button></div>`);
  if (m.type === "text")
    return wrap(`<h3 class="text-lg font-semibold">${esc(m.title)}</h3>
      <form data-form="text" class="mt-3"><input id="m-text" data-keep class="input" value="${esc(m.value)}" placeholder="${esc(m.placeholder ?? "")}" maxlength="60" autofocus />
      <div class="mt-5 flex gap-3"><button type="button" data-act="modal-close" class="btn btn-soft flex-1">ยกเลิก</button><button class="btn btn-primary flex-1">บันทึก</button></div></form>`);
  if (m.type === "item") {
    const i = m.item;
    return wrap(`<h3 class="text-lg font-semibold">${i.id ? "แก้ไขเมนู" : "เพิ่มเมนู"}</h3>
      <form data-form="item" class="mt-3 space-y-3">
        <div><label class="label" for="i-name">ชื่อเมนู</label><input id="i-name" data-keep class="input" value="${esc(i.name ?? "")}" maxlength="80" autofocus /></div>
        <div class="flex gap-3"><div class="flex-1"><label class="label" for="i-price">ราคา (บาท)</label><input id="i-price" data-keep class="input" type="number" min="0" step="0.5" value="${i.id ? i.price / 100 : ""}" /></div>
          <div class="flex-1"><label class="label" for="i-cat">หมวด</label><select id="i-cat" data-keep class="input">${d.categories.map((c) => `<option value="${c.id}" ${c.id === i.category_id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div></div>
        <div><label class="label" for="i-detail">คำอธิบายสั้นๆ (ไม่ใส่ก็ได้)</label><input id="i-detail" data-keep class="input" value="${esc(i.detail ?? "")}" maxlength="200" /></div>
        <div><span class="label">ตัวเลือกเสริมที่ลูกค้าติ๊กเพิ่มได้ (ไม่ใส่ก็ได้)</span>
          <div class="space-y-2">
            ${m.opts
              .map(
                (o) => `<div class="flex items-center gap-2"><input id="o-name-${o.k}" data-keep class="input min-w-0 flex-1" value="${esc(o.name)}" placeholder="เช่น พิเศษ / เพิ่มไข่ดาว / หมูกรอบ" maxlength="40" />
                  <span class="flex-none text-stone-500">+฿</span><input id="o-price-${o.k}" data-keep class="input w-24 flex-none" type="number" min="0" step="0.5" value="${o.price}" placeholder="0" />
                  <button type="button" data-act="opt-del" data-k="${o.k}" title="ลบตัวเลือกนี้" class="grid h-11 w-11 flex-none place-items-center rounded-lg border border-stone-300 text-red-600">${icon("x")}</button></div>`,
              )
              .join("")}
            <button type="button" data-act="opt-add" class="btn btn-soft btn-sm">+ เพิ่มตัวเลือก</button>
          </div>
          <p class="mt-1 text-sm text-stone-500">ราคาที่ใส่จะบวกเพิ่มจากราคาเมนู ใส่ 0 = ไม่คิดเงินเพิ่ม</p></div>
        <div><span class="label">รูป (ไม่ใส่ก็ได้)</span>
          <div class="flex items-center gap-3">
            ${m.image ? `<img src="${m.image}" alt="" class="h-20 w-20 rounded-xl object-cover" />` : i.has_image && m.image !== null ? `<img src="/api/img/${i.id}?v=${Date.now()}" alt="" class="h-20 w-20 rounded-xl object-cover" />` : `<div class="grid h-20 w-20 place-items-center rounded-xl bg-stone-100 text-2xl text-stone-300">${icon("plate")}</div>`}
            <label class="btn btn-soft btn-sm">เลือกรูป<input id="i-file" type="file" accept="image/*" class="hidden" /></label>
            ${m.image || (i.has_image && m.image !== null) ? `<button type="button" data-act="img-clear" class="btn btn-danger btn-sm">เอารูปออก</button>` : ""}
          </div></div>
        <div class="flex gap-3 pt-2"><button type="button" data-act="modal-close" class="btn btn-soft flex-1">ยกเลิก</button><button class="btn btn-primary flex-1">บันทึก</button></div>
      </form>`);
  }
  if (m.type === "paid")
    return wrap(`<div class="text-center"><div class="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand-100 text-3xl text-brand-700">${icon("check")}</div><h3 class="mt-2 text-xl font-bold">ปิดบิล ${esc(m.name)} แล้ว</h3><p class="price mt-1 text-3xl">฿${baht(m.total)}</p>
      <div class="mt-5 flex gap-3"><a href="/print/receipt/${m.billId}" target="_blank" class="btn btn-soft flex-1">${icon("printer")} พิมพ์ใบเสร็จ</a><button data-act="modal-close" class="btn btn-primary flex-1">เสร็จ</button></div></div>`);
  if (m.type === "move") {
    const others = d.tables.filter((t) => t.id !== m.from.id);
    return wrap(`<h3 class="text-lg font-semibold">ย้าย${esc(m.from.name)} ไปโต๊ะไหน</h3><p class="mt-1 text-sm text-stone-500">โต๊ะว่าง = ย้ายบิลไป · โต๊ะที่มีลูกค้า = รวมบิลเป็นใบเดียว</p>
      <div class="mt-4 grid grid-cols-3 gap-2">${others.map((t) => `<button data-act="move-to" data-id="${t.id}" data-name="${esc(t.name)}" data-busy="${t.bill ? 1 : 0}" class="rounded-lg border p-3 text-left ${t.bill ? "border-amber-300 bg-amber-50" : "border-stone-300 bg-white"}"><div class="font-semibold">${esc(t.name)}</div><div class="text-sm ${t.bill ? "text-amber-800" : "text-stone-500"}">${t.bill ? `รวมบิล ฿${baht(t.bill.total)}` : "ว่าง"}</div></button>`).join("")}</div>
      <button data-act="modal-close" class="btn btn-soft mt-5 w-full">ยกเลิก</button>`);
  }
  if (m.type === "bill") {
    const b = m.bill;
    const active = b.items.filter((i) => i.status !== "cancel");
    const pick = d.menu.items.filter((i) => i.available);
    const chosen = pick.find((i) => i.id === m.sItem) ?? pick[0];
    const row = (label, value) => `<div class="flex justify-between"><span>${label}</span><span class="tabular-nums">${value}</span></div>`;
    return wrap(
      `<div class="flex flex-wrap items-center gap-2"><h3 class="mr-auto text-xl font-bold">${esc(b.table.name)}</h3>
        ${b.bill ? `<button data-act="move" class="btn btn-soft btn-sm">${icon("right")} ย้าย / รวมโต๊ะ</button>` : ""}
        ${b.bill && owner() ? `<button data-act="discount" class="btn btn-soft btn-sm">ส่วนลด</button>` : ""}
        ${b.bill && active.length ? `<a href="/print/receipt/${b.bill.id}" target="_blank" class="btn btn-soft btn-sm">${icon("printer")} ใบแจ้งยอด</a>` : ""}
        ${owner() && b.table.kind !== "takeaway" ? `<button data-act="table-rename" class="btn btn-soft btn-sm">เปลี่ยนชื่อโต๊ะ</button>` : ""}${b.bill || !owner() ? "" : `<button data-act="table-del" class="btn btn-danger btn-sm">ลบโต๊ะ</button>`}
        <button data-act="modal-close" class="btn btn-soft btn-sm">${icon("x")} ปิด</button></div>
      ${
        b.requireOpen && !b.bill && b.table.kind !== "takeaway"
          ? `<div class="mt-4 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${b.table.open ? "border-brand-200 bg-brand-50" : "border-stone-300 bg-stone-100"}"><div class="flex-1"><b>${b.table.open ? "โต๊ะนี้เปิดอยู่" : "โต๊ะนี้ปิดอยู่"}</b><div class="text-sm text-stone-600">${b.table.open ? "ลูกค้าสแกน QR แล้วสั่งได้เลย" : "ลูกค้าสแกนแล้วเห็นเมนู แต่ยังสั่งไม่ได้"}</div></div>
              <button data-act="table-open" data-open="${b.table.open ? 0 : 1}" class="btn ${b.table.open ? "btn-soft" : "btn-primary"}">${b.table.open ? "ปิดโต๊ะ" : "เปิดโต๊ะให้ลูกค้าสั่ง"}</button></div>`
          : ""
      }
      <div class="mt-4 grid gap-5 ${b.promptpayQr ? "sm:grid-cols-[1fr_220px]" : ""}">
        <div>
          ${
            b.items.length
              ? `<div class="divide-y divide-stone-100 rounded-xl border border-stone-200">
                  ${b.items
                    .map(
                      (i) => `<div class="flex items-center gap-3 px-3 py-2.5 ${i.status === "cancel" ? "opacity-50" : ""}">
                        <span class="w-8 flex-none font-bold tabular-nums">${i.qty}×</span>
                        <span class="min-w-0 flex-1"><span class="font-medium">${esc(i.name)}</span>${i.opts ? `<span class="block text-sm text-stone-600">+ ${esc(i.opts)}</span>` : ""}${i.note ? `<span class="block text-sm text-stone-500">${esc(i.note)}</span>` : ""}</span>
                        ${badge(i.status)}<span class="w-16 flex-none text-right">฿${baht(i.price * i.qty)}</span>
                        ${i.status === "cancel" ? `<span class="w-14"></span>` : `<button data-act="oi-cancel" data-id="${i.id}" data-name="${esc(i.name)}" class="w-14 flex-none text-sm text-red-600 underline">ยกเลิก</button>`}
                      </div>`,
                    )
                    .join("")}
                </div>
                ${
                  b.total !== b.subtotal
                    ? `<div class="mt-3 space-y-1 px-1 text-sm text-stone-700">${row("ค่าอาหาร", "฿" + baht(b.subtotal))}${b.discount ? row("ส่วนลด", "−฿" + baht(b.discount)) : ""}${b.service ? row(`ค่าบริการ ${b.serviceRate}%`, "฿" + baht(b.service)) : ""}${b.vat ? row(`ภาษีมูลค่าเพิ่ม ${b.vatRate}%`, "฿" + baht(b.vat)) : ""}</div>`
                    : ""
                }
                <div class="mt-3 flex items-center justify-between rounded-xl bg-ink px-5 py-3 text-white"><span class="font-semibold">ยอดรวม</span><span class="text-3xl font-bold tabular-nums">฿${baht(b.total)}</span></div>`
              : `<p class="rounded-xl bg-stone-50 py-8 text-center text-stone-400">โต๊ะนี้ยังไม่มีออเดอร์</p>`
          }
          <div class="mt-4 rounded-xl bg-stone-50 p-3"><div class="mb-2 text-sm font-medium text-stone-600">สั่งให้ลูกค้า (กรณีลูกค้าไม่สะดวกสแกน)</div>
            <div class="flex flex-wrap gap-2">
              <select id="b-item" data-keep class="input basis-full">${pick.map((i) => `<option value="${i.id}">${esc(i.name)} — ฿${baht(i.price)}</option>`).join("")}</select>
              ${chosen?.options.length ? `<div class="flex basis-full flex-wrap gap-2">${chosen.options.map((o, n) => `<button type="button" data-act="s-opt" data-n="${n}" class="rounded-full border px-3 py-1.5 text-sm font-medium ${m.sOpts?.includes(n) ? "border-brand-600 bg-brand-600 text-white" : "border-stone-300 bg-white"}">${esc(o.name)}${o.price ? ` +${baht(o.price)}` : ""}</button>`).join("")}</div>` : ""}
              <input id="b-qty" data-keep class="input w-20 flex-none" type="number" min="1" max="99" value="1" />
              <input id="b-note" data-keep class="input min-w-0 flex-1" placeholder="หมายเหตุ" maxlength="200" />
              <button data-act="staff-order" class="btn btn-primary">ส่งเข้าครัว</button>
            </div></div>
        </div>
        ${b.promptpayQr ? `<div class="text-center"><div class="rounded-xl border border-stone-200 p-3">${b.promptpayQr}</div><p class="mt-2 text-sm text-stone-500">ให้ลูกค้าสแกนจ่าย ฿${baht(b.total)}<br />พร้อมเพย์ ${esc(b.promptpay)}</p></div>` : ""}
      </div>
      ${
        b.bill && active.length
          ? `<div class="mt-5 grid grid-cols-2 gap-3"><button data-act="pay" data-m="cash" class="btn btn-green py-3">${icon("cash")} รับเงินสด ปิดโต๊ะ</button><button data-act="pay" data-m="transfer" class="btn bg-sky-600 py-3 text-white hover:bg-sky-700">${icon("phone")} รับเงินโอน ปิดโต๊ะ</button></div>`
          : b.bill
            ? `<button data-act="pay" data-m="cash" class="btn btn-soft mt-5 w-full">ปิดโต๊ะ (ไม่มีรายการ)</button>`
            : ""
      }`,
      true,
    );
  }
  return "";
}

function render() {
  const app = $("#app");
  if (!state.setup) return paint(app, setupHtml());
  if (!state.loggedIn) return paint(app, loginHtml());
  const body = { tables: tablesHtml, menu: menuHtml, qr: qrHtml, report: reportHtml, settings: settingsHtml }[tab];
  paint(
    app,
    `<header class="sticky top-0 z-30 border-b border-stone-200 bg-white">
      <div class="mx-auto flex max-w-6xl items-center gap-3 px-4 pt-3">${logo(34)}<h1 class="flex-1 truncate text-lg font-bold">${esc(state.shop)}${owner() ? "" : ` <span class="badge bg-sky-100 align-middle text-sky-800">พนักงาน</span>`}</h1>
        <a href="/kitchen" target="_blank" class="btn btn-soft btn-sm">${icon("pot")} เปิดจอครัว</a>
        <button data-act="logout" class="btn btn-sm text-stone-500 hover:text-stone-800">${icon("out")} ออก</button></div>
      <nav class="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3">${tabs().map(([k, t, ic]) => `<button data-act="tab" data-t="${k}" class="flex items-center gap-2 border-b-[3px] px-3 py-2.5 font-semibold whitespace-nowrap ${tab === k ? "border-brand-600 text-brand-800" : "border-transparent text-stone-500 hover:text-stone-800"}">${icon(ic)}${t}</button>`).join("")}</nav>
    </header>
    <main class="mx-auto max-w-6xl px-4 py-5">${d && Object.keys(d).length ? body() : ""}</main>${modalHtml()}`,
  );
}

// ------------------------------------------------------------------ actions
const run = async (fn, okText) => {
  try {
    await fn();
    if (okText) toast(okText);
  } catch (e) {
    toast(e.message, true);
  }
  await refresh();
};
let optKey = 0; // names the rows of the extras editor
const ask = (title, text, yes, onYes, danger = true) => ((modal = { type: "ask", title, text, yes, onYes, danger, back: modal?.type === "bill" ? modal : null }), render());
const askText = (title, value, onSave, placeholder) => ((modal = { type: "text", title, value, onSave, placeholder, back: modal?.type === "bill" ? modal : null }), render());

/** a photo from the phone or PC -> a small JPEG (longest side 640) so the database stays small */
async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 640 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}

// the sample menu uses real photos of Thai food from Wikimedia Commons (free licences; see /assets/sample-credits.html)
const SAMPLE = [
  ["อาหารจานเดียว", [["ผัดกะเพราหมูสับ ไข่ดาว", 60, "กะเพราแท้ หอมพริกกระเทียม", "kaphrao"], ["ข้าวผัดหมู", 60, "ข้าวผัดหอมกระทะ บีบมะนาวเพิ่มได้", "friedrice"], ["ข้าวมันไก่", 55, "น้ำจิ้มเต้าเจี้ยวสูตรร้าน", "chickenrice"], ["ผัดไทยกุ้งสด", 75, "เส้นจันท์ กุ้งสด ถั่วคั่ว", "padthai"], ["ข้าวไข่เจียว", 45, "ไข่เจียวฟู กรอบนอกนุ่มใน", "omelette"]]],
  ["กับข้าว", [["ต้มยำกุ้งหม้อไฟ", 150, "น้ำข้น สำหรับ 2-3 คน", "tomyum"], ["ส้มตำไทย", 50, "", "somtam"], ["ผัดผักบุ้งไฟแดง", 60, "", "veg"]]],
  ["เครื่องดื่ม · ของหวาน", [["ชาไทยเย็น", 35, "", "thaitea"], ["กาแฟเย็น", 35, "", "coffee"], ["น้ำเปล่า", 10, "", "water"], ["ข้าวเหนียวมะม่วง", 80, "มะม่วงสุก กะทิสด", "mango"]]],
];

const SAMPLE_EXTRAS = {
  kaphrao: [{ name: "พิเศษ", price: 10 }, { name: "เพิ่มไข่ดาว", price: 10 }, { name: "เปลี่ยนเป็นหมูกรอบ", price: 15 }],
  friedrice: [{ name: "พิเศษ", price: 10 }, { name: "เพิ่มไข่ดาว", price: 10 }],
  chickenrice: [{ name: "พิเศษ", price: 10 }, { name: "ไก่ทอดผสม", price: 10 }],
  omelette: [{ name: "เพิ่มหมูสับ", price: 10 }],
  thaitea: [{ name: "แก้วใหญ่", price: 10 }, { name: "หวานน้อย", price: 0 }],
  coffee: [{ name: "แก้วใหญ่", price: 10 }, { name: "หวานน้อย", price: 0 }],
};

async function samplePicture(key) {
  const blob = await (await fetch(`/assets/sample-${key}.jpg`)).blob();
  return new Promise((done) => {
    const r = new FileReader();
    r.onload = () => done(r.result);
    r.readAsDataURL(blob);
  });
}

onAct({
  setup: async () => {
    if ($("#s-pass").value !== $("#s-pass2").value) return toast("รหัสผ่านสองช่องไม่ตรงกัน", true);
    try {
      await api("POST", "/api/setup", { shop: $("#s-shop").value, tables: $("#s-tables").value, password: $("#s-pass").value, code: $("#s-code")?.value });
      await api("POST", "/api/login", { password: $("#s-pass").value });
      tab = "menu";
      await boot();
    } catch (e) {
      toast(e.message, true);
    }
  },
  logout: async () => (await api("POST", "/api/logout", {}), location.reload()),
  tab: (el) => ((tab = el.dataset.t), (location.hash = tab), (d = {}), (modal = null), refresh()),
  range: (el) => ((range = el.dataset.r), refresh()),
  "modal-close": () => ((modal = modal?.back ?? null), render()),
  "modal-bg": (el, e) => e.target === el && ((modal = modal?.back ?? null), render()),
  "ask-yes": () => {
    const fn = modal.onYes;
    modal = modal.back ?? null;
    fn();
  },

  // tables + bills
  bill: async (el) => {
    modal = { type: "bill", tableId: +el.dataset.id, bill: await api("GET", `/api/s/bill/${el.dataset.id}`) };
    render();
  },
  takeaway: () =>
    run(async () => {
      const t = await api("POST", "/api/s/takeaway", {});
      modal = { type: "bill", tableId: t.id, bill: await api("GET", `/api/s/bill/${t.id}`) };
    }),
  "table-open": (el) => run(() => api("POST", `/api/s/open-table/${modal.tableId}`, { open: el.dataset.open === "1" }), el.dataset.open === "1" ? "เปิดโต๊ะแล้ว ลูกค้าสั่งได้" : "ปิดโต๊ะแล้ว"),
  move: () => ((modal = { type: "move", from: modal.bill.table, back: modal }), render()),
  "move-to": (el) => {
    const from = modal.from;
    const busy = el.dataset.busy === "1";
    modal = modal.back;
    ask(busy ? `รวมบิล${from.name} เข้ากับ${el.dataset.name}?` : `ย้าย${from.name} ไป${el.dataset.name}?`, busy ? "รายการของสองโต๊ะจะอยู่ในบิลเดียวกัน แยกกลับไม่ได้" : "รายการที่สั่งไว้ทั้งหมดจะย้ายตามไป", busy ? "รวมบิล" : "ย้ายโต๊ะ", async () => {
      try {
        await api("POST", `/api/s/move-bill/${from.id}`, { to: +el.dataset.id });
        modal = { type: "bill", tableId: +el.dataset.id, bill: await api("GET", `/api/s/bill/${el.dataset.id}`) };
        toast(busy ? "รวมบิลแล้ว" : "ย้ายโต๊ะแล้ว");
      } catch (e) {
        toast(e.message, true);
      }
      refresh();
    }, false);
  },
  discount: () => {
    const id = modal.bill.bill.id;
    askText("ส่วนลดของบิลนี้ (บาท)", String((modal.bill.discount ?? 0) / 100), (v) => run(() => api("POST", `/api/s/bill-discount/${id}`, { discount: v }), "บันทึกส่วนลดแล้ว"), "ใส่ 0 เพื่อยกเลิกส่วนลด");
  },
  "s-opt": (el) => {
    const n = +el.dataset.n;
    modal.sOpts = modal.sOpts?.includes(n) ? modal.sOpts.filter((x) => x !== n) : [...(modal.sOpts ?? []), n];
    render();
  },
  "table-add": () => askText("เพิ่มโต๊ะ", `โต๊ะ ${d.tables.length + 1}`, (name) => run(() => api("POST", "/api/s/table", { name }), "เพิ่มโต๊ะแล้ว")),
  "table-rename": () => {
    const id = modal.tableId;
    askText("เปลี่ยนชื่อโต๊ะ", modal.bill.table.name, (name) => run(() => api("PUT", `/api/s/table/${id}`, { name }), "เปลี่ยนชื่อแล้ว"));
  },
  "table-del": () => {
    const id = modal.tableId;
    ask(`ลบ${modal.bill.table.name}?`, "QR ของโต๊ะนี้จะใช้ไม่ได้อีก", "ลบโต๊ะ", () => ((modal = null), run(() => api("DELETE", `/api/s/table/${id}`), "ลบโต๊ะแล้ว")));
  },
  "oi-cancel": (el) => ask(`ยกเลิก "${el.dataset.name}"?`, "รายการนี้จะไม่ถูกคิดเงิน และหายจากจอครัว", "ยกเลิกรายการ", () => run(() => api("POST", `/api/s/order-item/${el.dataset.id}/status`, { status: "cancel" }))),
  "staff-order": () => {
    if (!$("#b-item").value) return toast("ยังไม่มีเมนูให้เลือก", true);
    const body = { items: [{ id: +$("#b-item").value, qty: +$("#b-qty").value, note: $("#b-note").value, opts: modal.sOpts ?? [] }] };
    run(async () => {
      await api("POST", `/api/s/bill/${modal.tableId}/order`, body);
      $("#b-note").value = "";
      $("#b-qty").value = 1;
      modal.sOpts = [];
    }, "ส่งเข้าครัวแล้ว");
  },
  pay: (el) => {
    const { bill, table, total } = modal.bill;
    const how = el.dataset.m === "cash" ? "เงินสด" : "เงินโอน";
    ask(`รับ${how} ฿${baht(total)} แล้วปิด${table.name}?`, "บิลจะถูกปิด และโต๊ะพร้อมรับลูกค้าใหม่", "รับเงินแล้ว ปิดโต๊ะ", async () => {
      try {
        await api("POST", `/api/s/close-bill/${bill.id}`, { method: el.dataset.m });
        modal = { type: "paid", billId: bill.id, name: table.name, total };
      } catch (e) {
        toast(e.message, true);
      }
      refresh();
    }, false);
  },

  // menu
  "cat-add": () => askText("ชื่อหมวดใหม่", "", (name) => run(() => api("POST", "/api/s/category", { name }), "เพิ่มหมวดแล้ว"), "เช่น อาหารจานเดียว"),
  "cat-edit": (el) => askText("เปลี่ยนชื่อหมวด", d.categories.find((c) => c.id === +el.dataset.id).name, (name) => run(() => api("PUT", `/api/s/category/${el.dataset.id}`, { name }))),
  "cat-del": (el) => ask("ลบหมวดนี้?", "ลบได้เฉพาะหมวดที่ไม่มีเมนูเหลืออยู่", "ลบหมวด", () => run(() => api("DELETE", `/api/s/category/${el.dataset.id}`), "ลบหมวดแล้ว")),
  "item-add": (el) => ((modal = { type: "item", item: { category_id: +el.dataset.cat }, opts: [] }), render()),
  "item-edit": (el) => {
    const item = d.items.find((i) => i.id === +el.dataset.id);
    modal = { type: "item", item, opts: item.options.map((o) => ({ k: ++optKey, name: o.name, price: o.price / 100 })) };
    render();
  },
  "opt-add": () => (modal.opts.push({ k: ++optKey, name: "", price: "" }), render(), $(`#o-name-${optKey}`).focus()),
  "opt-del": (el) => ((modal.opts = modal.opts.filter((o) => o.k !== +el.dataset.k)), render()),
  "item-del": (el) => ask(`ลบ "${d.items.find((i) => i.id === +el.dataset.id).name}"?`, "ยอดขายเก่าของเมนูนี้ยังอยู่ในรายงาน", "ลบเมนู", () => run(() => api("DELETE", `/api/s/item/${el.dataset.id}`), "ลบเมนูแล้ว")),
  "item-toggle": (el) => run(() => api("PUT", `/api/s/item/${el.dataset.id}`, { available: el.dataset.on !== "1" })),
  "img-clear": () => ((modal.image = null), render()),
  sample: () =>
    run(async () => {
      for (const [cat, items] of SAMPLE) {
        const { id } = await api("POST", "/api/s/category", { name: cat });
        for (const [name, price, detail, key] of items) await api("POST", "/api/s/item", { category_id: id, name, price, detail, image: await samplePicture(key), options: SAMPLE_EXTRAS[key] ?? [] });
      }
    }, "ใส่เมนูตัวอย่างแล้ว แก้ไขหรือลบได้ตามต้องการ"),

  // QR
  "qr-new": (el) => ask(`สร้าง QR ใหม่ให้${el.dataset.name}?`, "QR ที่พิมพ์ไปแล้วของโต๊ะนี้จะใช้ไม่ได้ ต้องพิมพ์ใหม่", "สร้าง QR ใหม่", () => run(() => api("PUT", `/api/s/table/${el.dataset.id}`, { newQr: true }), "สร้าง QR ใหม่แล้ว")),

  // settings
  "st-save": () =>
    run(async () => {
      await api("PUT", "/api/s/settings", { shopName: $("#st-shop").value, promptpay: $("#st-pp").value, wifiName: $("#st-wn").value, wifiPassword: $("#st-wp").value, publicUrl: $("#st-url").value, serviceRate: $("#st-svc").value, vatRate: $("#st-vat").value, requireOpen: $("#st-open").checked });
      state.shop = $("#st-shop").value.trim();
    }, "บันทึกแล้ว"),
  "sp-save": () =>
    run(async () => {
      if (!$("#sp-new").value) throw new Error("กรุณาพิมพ์รหัสพนักงาน");
      await api("POST", "/api/s/staff-password", { password: $("#sp-new").value });
      $("#sp-new").value = "";
    }, "ตั้งรหัสพนักงานแล้ว"),
  "sp-off": () => ask("ยกเลิกรหัสพนักงาน?", "พนักงานที่เข้าอยู่จะถูกออกจากระบบทันที", "ยกเลิกรหัส", () => run(() => api("POST", "/api/s/staff-password", { password: "" }), "ยกเลิกรหัสพนักงานแล้ว")),
  "pw-save": () =>
    run(async () => {
      await api("POST", "/api/s/password", { old: $("#pw-old").value, new: $("#pw-new").value });
      $("#pw-old").value = $("#pw-new").value = "";
    }, "เปลี่ยนรหัสผ่านแล้ว"),
  "db-save": () => {
    const kind = document.querySelector('input[name="dbk"]:checked').value;
    const url = $("#st-dburl").value;
    ask("เปลี่ยนฐานข้อมูล?", "ดาวน์โหลดไฟล์สำรองไว้ก่อนหรือยัง ข้อมูลจะไม่ย้ายตามไปเอง", "เปลี่ยน", async () => {
      try {
        const r = await api("POST", "/api/s/database", { kind, url });
        modal = { type: "ask", title: r.message, text: "", yes: "ตกลง", onYes: () => render(), danger: false };
      } catch (e) {
        toast(e.message, true);
      }
      render();
    });
  },
});

document.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target.dataset.form;
  if (form === "login")
    return api("POST", "/api/login", { password: $("#l-pass").value }).then(boot, (err) => toast(err.message, true));
  if (form === "text") {
    const v = $("#m-text").value.trim();
    if (!v) return toast("กรุณาพิมพ์ชื่อ", true);
    const fn = modal.onSave;
    modal = modal.back ?? null;
    return fn(v);
  }
  if (form === "item") {
    const i = modal.item;
    const options = modal.opts.map((o) => ({ name: $(`#o-name-${o.k}`).value, price: +$(`#o-price-${o.k}`).value || 0 }));
    const body = { category_id: +$("#i-cat").value, name: $("#i-name").value, price: $("#i-price").value === "" ? NaN : +$("#i-price").value, detail: $("#i-detail").value, available: i.id ? !!i.available : true, options };
    if (modal.image !== undefined) body.image = modal.image;
    return api(i.id ? "PUT" : "POST", i.id ? `/api/s/item/${i.id}` : "/api/s/item", body).then(
      () => ((modal = null), toast("บันทึกเมนูแล้ว"), refresh()),
      (err) => toast(err.message, true),
    );
  }
});

document.addEventListener("change", async (e) => {
  if (e.target.id === "b-item") return (modal.sItem = +e.target.value), (modal.sOpts = []), render();
  const file = e.target.files?.[0];
  if (!file) return;
  if (e.target.id === "i-file") {
    try {
      modal.image = await shrink(file);
      render();
    } catch {
      toast("เปิดรูปนี้ไม่ได้ ลองไฟล์ JPG หรือ PNG", true);
    }
  }
  if (e.target.id === "st-file") {
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      return toast("ไฟล์นี้ไม่ใช่ไฟล์สำรองของ QR Order", true);
    }
    ask("กู้ข้อมูลจากไฟล์นี้?", `ข้อมูลทั้งหมดตอนนี้จะถูกแทนที่ด้วยข้อมูลในไฟล์ (สำรองเมื่อ ${backup.at ? new Date(backup.at).toLocaleString("th-TH") : "ไม่ทราบ"}) และต้องเข้าสู่ระบบใหม่ด้วยรหัสผ่านของไฟล์นั้น`, "กู้ข้อมูล", async () => {
      try {
        await api("POST", "/api/s/restore", backup);
        location.reload();
      } catch (err) {
        toast(err.message, true);
        render();
      }
    });
  }
});

addEventListener("hashchange", () => {
  const t = location.hash.slice(1);
  if (state?.loggedIn && t !== tab && tabs().some(([k]) => k === t)) (tab = t), (d = {}), (modal = null), refresh();
});

boot();
