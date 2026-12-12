// The customer's page (opened by scanning the table's QR): menu -> basket -> order -> follow the status
import { $, esc, baht, api, toast, live, onAct, badge, paint, icon } from "/assets/common.js";

const token = location.pathname.split("/")[2];
const cartKey = "qro-cart-" + token;
let data = null;
let cart = JSON.parse(localStorage.getItem(cartKey) || "[]"); // [{ id, qty, note, opts: [positions of the extras ticked] }]
let view = "menu"; // menu | ordered
let sheet = null; // { type: "item", id, qty, opts: [] } | { type: "cart" }
let busy = false;

const itemOf = (id) => data.items.find((i) => i.id === id);
const saveCart = () => localStorage.setItem(cartKey, JSON.stringify(cart));
const cartCount = () => cart.reduce((s, l) => s + l.qty, 0);
/** price of one piece: the dish plus the extras ticked */
const unit = (id, opts = []) => (itemOf(id)?.price ?? 0) + opts.reduce((s, n) => s + (itemOf(id)?.options[n]?.price ?? 0), 0);
const optNames = (id, opts = []) => opts.map((n) => itemOf(id)?.options[n]?.name).filter(Boolean).join(", ");
const cartTotal = () => cart.reduce((s, l) => s + unit(l.id, l.opts) * l.qty, 0);

async function load() {
  try {
    data = await api("GET", `/api/t/${token}`);
    document.title = `${data.table.name} · ${data.shop}`;
    cart = cart.filter((l) => itemOf(l.id)?.available && (l.opts ?? []).every((n) => itemOf(l.id).options[n]));
    saveCart();
    render();
  } catch (e) {
    if (data) return toast(e.message, true);
    $("#app").innerHTML = `<div class="mx-auto max-w-md p-8 text-center"><p class="mt-10 text-lg font-semibold">${esc(e.message)}</p>
      <button class="btn btn-primary mt-6" onclick="location.reload()">ลองใหม่</button></div>`;
  }
}

const stepper = (act, qty, attrs = "") => `
  <div class="flex items-center gap-1 rounded-lg border border-stone-300 bg-white p-1">
    <button data-act="${act}" data-d="-1" ${attrs} aria-label="ลด" class="grid h-10 w-10 place-items-center rounded-md text-stone-700 active:bg-stone-100">${icon("minus")}</button>
    <span class="w-8 text-center text-lg font-bold tabular-nums">${qty}</span>
    <button data-act="${act}" data-d="1" ${attrs} aria-label="เพิ่ม" class="grid h-10 w-10 place-items-center rounded-md bg-brand-600 text-white active:bg-brand-700">${icon("plus")}</button>
  </div>`;

const photo = (i, cls) =>
  i.has_image
    ? `<img src="/api/img/${i.id}" alt="" loading="lazy" class="${cls} object-cover ${i.available ? "" : "grayscale"}" />`
    : `<div class="${cls} grid place-items-center bg-stone-100 text-3xl text-stone-300">${icon("plate")}</div>`;

/** the three steps of ordering, with the one to do now lit up: it leads the eye to the next thing to press */
function stepsHtml() {
  const now = sheet?.type === "cart" ? 3 : cartCount() ? 2 : 1;
  const step = (n, text) => `<div class="flex items-center gap-1.5 ${n === now ? "font-semibold text-brand-800" : n < now ? "text-stone-500" : "text-stone-400"}">
    <span class="grid h-5 w-5 flex-none place-items-center rounded-full text-xs font-bold ${n === now ? "bg-brand-600 text-white" : n < now ? "bg-brand-100 text-brand-700" : "bg-stone-200 text-stone-500"}">${n < now ? icon("check", "!h-3 !w-3") : n}</span>${text}</div>`;
  const line = `<span class="h-px min-w-2 flex-1 bg-stone-300"></span>`;
  return `<div class="mx-auto flex max-w-2xl items-center gap-2 px-4 py-2 text-sm">${step(1, "เลือกเมนู")}${line}${step(2, "ดูตะกร้า")}${line}${step(3, "กดสั่ง")}</div>`;
}

function menuHtml(cats) {
  if (!cats.length) return `<p class="p-10 text-center text-stone-500">ร้านยังไม่ได้ใส่เมนู</p>`;
  const inCart = (id) => cart.filter((l) => l.id === id).reduce((s, l) => s + l.qty, 0);
  return `
    <main class="mx-auto max-w-2xl pb-28">
      ${data.closed ? `<div class="mx-4 mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4"><div class="font-bold">โต๊ะนี้ยังไม่เปิดรับออเดอร์</div><div class="mt-0.5 text-sm text-stone-700">ดูเมนูได้เลย เมื่อพร้อมสั่ง กรุณาแจ้งพนักงานให้เปิดโต๊ะ</div></div>` : ""}
      ${cats
        .map(
          (c) => `<section id="c${c.id}" data-cat="${c.id}" class="scroll-mt-[var(--head)]">
            <h2 class="flex items-baseline gap-2 bg-paper px-4 pt-5 pb-2 text-lg font-bold">${esc(c.name)}<span class="text-sm font-normal text-stone-500">${c.items.length} รายการ</span></h2>
            <div class="divide-y divide-stone-100 border-y border-stone-200 bg-white">
              ${c.items
                .map((i) => {
                  const n = inCart(i.id);
                  return `<button ${i.available ? `data-act="open" data-id="${i.id}"` : "disabled"} class="flex w-full items-stretch gap-3 px-4 py-3 text-left ${i.available ? "active:bg-brand-50" : ""}">
                    <div class="relative flex-none">${photo(i, "h-24 w-24 rounded-lg")}
                      ${i.available ? "" : `<span class="absolute inset-0 grid place-items-center rounded-lg bg-black/45 text-sm font-bold text-white">หมด</span>`}</div>
                    <div class="flex min-w-0 flex-1 flex-col ${i.available ? "" : "opacity-50"}">
                      <div class="font-semibold leading-snug">${esc(i.name)}</div>
                      ${i.detail ? `<div class="mt-0.5 line-clamp-2 text-sm text-stone-500">${esc(i.detail)}</div>` : ""}
                      <div class="mt-auto flex items-end justify-between pt-1.5">
                        <span class="price text-lg">฿${baht(i.price)}</span>
                        ${
                          !i.available
                            ? ""
                            : n
                              ? `<span class="flex h-9 items-center gap-1.5 rounded-full bg-egg px-3 text-sm font-bold text-ink">${icon("basket")} ${n}</span>`
                              : `<span class="grid h-9 w-9 place-items-center rounded-full bg-brand-600 text-white">${icon("plus")}</span>`
                        }
                      </div>
                    </div>
                  </button>`;
                })
                .join("")}
            </div>
          </section>`,
        )
        .join("")}
    </main>
    ${
      cartCount()
        ? `<div class="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-6px_20px_rgba(0,0,0,.08)]">
            <button data-act="cart" class="btn btn-primary mx-auto flex w-full max-w-2xl justify-between py-3 text-lg">
              <span class="flex items-center gap-2.5"><span class="grid h-7 min-w-7 place-items-center rounded-full bg-egg px-1.5 text-base font-bold text-ink">${cartCount()}</span>ดูตะกร้า</span>
              <span class="flex items-center gap-1 tabular-nums">฿${baht(cartTotal())}${icon("right")}</span>
            </button></div>`
        : ""
    }`;
}

function orderedHtml() {
  const rows = data.ordered;
  const live = rows.filter((r) => r.status !== "cancel");
  const waiting = live.filter((r) => r.status !== "served").length;
  return `<main class="mx-auto max-w-2xl pb-10">
    ${
      rows.length
        ? `<div class="flex items-center gap-3 px-4 pt-4 pb-3">
            <span class="grid h-11 w-11 flex-none place-items-center rounded-full ${waiting ? "bg-amber-100 text-amber-800" : "bg-brand-100 text-brand-700"} text-xl">${icon(waiting ? "clock" : "check")}</span>
            <div><div class="font-bold">${waiting ? `กำลังเตรียม ${waiting} รายการ` : "เสิร์ฟครบทุกรายการแล้ว"}</div><div class="text-sm text-stone-500">สถานะเปลี่ยนเองที่หน้านี้ ไม่ต้องกดอะไร</div></div>
          </div>
          <div class="divide-y divide-stone-100 border-y border-stone-200 bg-white">
            ${rows
              .map(
                (r) => `<div class="flex items-start gap-3 px-4 py-3 ${r.status === "cancel" ? "opacity-60" : ""}">
                  <div class="w-8 flex-none text-lg font-bold tabular-nums">${r.qty}×</div>
                  <div class="min-w-0 flex-1"><div class="font-semibold leading-snug">${esc(r.name)}</div>${r.opts ? `<div class="text-sm text-stone-600">+ ${esc(r.opts)}</div>` : ""}${r.note ? `<div class="text-sm text-stone-500">${esc(r.note)}</div>` : ""}<div class="mt-1.5">${badge(r.status)}</div></div>
                  <div class="flex-none tabular-nums text-stone-700">฿${baht(r.price * r.qty)}</div>
                </div>`,
              )
              .join("")}
            ${
              data.total !== data.subtotal
                ? `<div class="space-y-1 px-4 py-3 text-sm text-stone-600">
                    <div class="flex justify-between"><span>ค่าอาหาร</span><span class="tabular-nums">฿${baht(data.subtotal)}</span></div>
                    ${data.discount ? `<div class="flex justify-between"><span>ส่วนลด</span><span class="tabular-nums">−฿${baht(data.discount)}</span></div>` : ""}
                    ${data.service ? `<div class="flex justify-between"><span>ค่าบริการ ${data.serviceRate}%</span><span class="tabular-nums">฿${baht(data.service)}</span></div>` : ""}
                    ${data.vat ? `<div class="flex justify-between"><span>ภาษีมูลค่าเพิ่ม ${data.vatRate}%</span><span class="tabular-nums">฿${baht(data.vat)}</span></div>` : ""}</div>`
                : ""
            }
            <div class="flex items-center justify-between px-4 py-3.5"><span class="font-semibold">ยอดรวมตอนนี้</span><span class="price text-2xl">฿${baht(data.total)}</span></div>
          </div>
          <div class="grid grid-cols-2 gap-3 px-4 pt-4">
            <button data-act="view" data-v="menu" class="btn btn-primary">${icon("plus")} สั่งเพิ่ม</button>
            <button data-act="call" class="btn btn-soft">${icon("bell")} ขอเช็กบิล</button>
          </div>`
        : `<div class="px-6 py-14 text-center"><div class="mx-auto grid h-16 w-16 place-items-center rounded-full bg-stone-200 text-3xl text-stone-500">${icon("plate")}</div>
            <p class="mt-4 font-semibold">ยังไม่ได้สั่งอาหาร</p><p class="mt-1 text-stone-500">เลือกเมนูใส่ตะกร้า แล้วกด "ยืนยันสั่งอาหาร"</p>
            <button data-act="view" data-v="menu" class="btn btn-primary mt-5">ไปเลือกเมนู</button></div>`
    }
  </main>`;
}

const QUICK = ["ไม่เผ็ด", "เผ็ดน้อย", "ไม่ใส่ผัก", "หวานน้อย"];

function sheetHtml() {
  if (!sheet) return "";
  const wrap = (inner) => `<div class="fixed inset-0 z-30 flex items-end bg-black/55" data-act="close-bg">
    <div class="mx-auto max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white">${inner}</div></div>`;
  const close = `<button data-act="close" class="flex h-9 flex-none items-center gap-1 rounded-full bg-white/95 px-3 text-sm font-semibold text-stone-800 shadow ring-1 ring-black/10">${icon("x")} ปิด</button>`;
  if (sheet.type === "item") {
    const i = itemOf(sheet.id);
    if (!i) return "";
    return wrap(`
      ${i.has_image ? `<div class="relative"><img src="/api/img/${i.id}" alt="" class="aspect-[4/3] w-full object-cover" /><div class="absolute top-3 right-3">${close}</div></div>` : `<div class="flex justify-end p-3 pb-0">${close}</div>`}
      <div class="p-4 pb-6">
        <div class="flex items-start justify-between gap-4"><h3 class="text-xl font-bold leading-snug">${esc(i.name)}</h3><span class="price flex-none text-xl">฿${baht(i.price)}</span></div>
        ${i.detail ? `<p class="mt-1 text-stone-600">${esc(i.detail)}</p>` : ""}
        ${
          i.options.length
            ? `<div class="label mt-5">เพิ่มเติม <span class="font-normal text-stone-500">(เลือกได้หลายอย่าง)</span></div>
               <div class="divide-y divide-stone-100 rounded-lg border border-stone-300">
                 ${i.options
                   .map((o, n) => {
                     const on = sheet.opts.includes(n);
                     return `<button type="button" data-act="opt" data-n="${n}" class="flex w-full items-center gap-3 px-3 py-2.5 text-left ${on ? "bg-brand-50" : ""}">
                       <span class="grid h-6 w-6 flex-none place-items-center rounded-md border-2 ${on ? "border-brand-600 bg-brand-600 text-white" : "border-stone-400"}">${on ? icon("check", "!h-4 !w-4") : ""}</span>
                       <span class="flex-1 font-medium">${esc(o.name)}</span><span class="tabular-nums text-stone-600">${o.price ? `+฿${baht(o.price)}` : "ฟรี"}</span></button>`;
                   })
                   .join("")}
               </div>`
            : ""
        }
        <label class="label mt-5" for="note">บอกครัวเพิ่ม <span class="font-normal text-stone-500">(ไม่ใส่ก็ได้)</span></label>
        <div class="mb-2 flex flex-wrap gap-2">${QUICK.map((q) => `<button type="button" data-act="quick" data-q="${q}" class="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-sm active:bg-brand-50">${q}</button>`).join("")}</div>
        <input id="note" data-keep class="input" maxlength="200" placeholder="หรือพิมพ์เอง เช่น ไข่ดาวสุก" />
        <div class="mt-5 flex items-center gap-3">
          ${stepper("item-qty", sheet.qty)}
          <button data-act="add" class="btn btn-primary flex-1 justify-between py-3 text-lg"><span>ใส่ตะกร้า</span><span class="tabular-nums">฿${baht(unit(i.id, sheet.opts) * sheet.qty)}</span></button>
        </div>
      </div>`);
  }
  return wrap(`
    <div class="flex items-center gap-3 border-b border-stone-200 px-4 py-3"><h3 class="flex-1 text-lg font-bold">ตะกร้า · ${esc(data.table.name)}</h3>${close}</div>
    <div class="divide-y divide-stone-100 px-4">
      ${cart
        .map(
          (l, n) => `<div class="flex items-center gap-3 py-3">
            <div class="min-w-0 flex-1"><div class="font-semibold leading-snug">${esc(itemOf(l.id).name)}</div>${l.opts?.length ? `<div class="text-sm text-stone-600">+ ${esc(optNames(l.id, l.opts))}</div>` : ""}${l.note ? `<div class="text-sm text-red-700">* ${esc(l.note)}</div>` : ""}
              <div class="text-sm tabular-nums text-stone-600">฿${baht(unit(l.id, l.opts) * l.qty)}</div></div>
            ${stepper("cart-qty", l.qty, `data-n="${n}"`)}
          </div>`,
        )
        .join("")}
    </div>
    <div class="border-t border-stone-200 bg-paper p-4 pb-6">
      <div class="flex items-center justify-between"><span class="font-semibold">รวม ${cartCount()} รายการ</span><span class="price text-2xl">฿${baht(cartTotal())}</span></div>
      <button data-act="send" ${busy ? "disabled" : ""} class="btn btn-primary mt-3 w-full py-3.5 text-lg">${busy ? "กำลังส่ง..." : `${icon("check")} ยืนยันสั่งอาหาร`}</button>
      <p class="mt-2 text-center text-sm text-stone-600">ออเดอร์จะเข้าครัวทันที · จ่ายเงินตอนเช็กบิล</p>
      <button data-act="close" class="btn btn-soft mt-3 w-full">เลือกเมนูเพิ่ม</button>
    </div>`);
}

function render() {
  const waiting = data.ordered.filter((r) => r.status !== "cancel").length;
  const cats = data.categories.map((c) => ({ ...c, items: data.items.filter((i) => i.category_id === c.id) })).filter((c) => c.items.length);
  const tab = (v, text) => `<button data-act="view" data-v="${v}" class="flex-1 border-b-[3px] py-2.5 font-semibold ${view === v ? "border-brand-600 text-brand-800" : "border-transparent text-stone-500"}">${text}</button>`;
  paint(
    $("#app"),
    `<header id="head" class="sticky top-0 z-20 border-b border-stone-200 bg-white">
      <div class="mx-auto flex max-w-2xl items-center gap-3 px-4 pt-3">
        <div class="min-w-0 flex-1"><div class="truncate text-lg leading-tight font-bold">${esc(data.shop)}</div>
          <div class="mt-1 inline-flex items-center gap-1.5 rounded-md bg-ink px-2 py-0.5 text-sm font-semibold text-white">${icon("table")} ${esc(data.table.name)}</div></div>
        ${data.closed ? "" : `<button data-act="call" class="btn btn-soft btn-sm !min-h-10">${icon("bell")} เรียกพนักงาน</button>`}
      </div>
      <div class="mx-auto mt-2 flex max-w-2xl px-4">${tab("menu", "เมนู")}${tab("ordered", `ที่สั่งแล้ว${waiting ? ` (${waiting})` : ""}`)}</div>
      ${
        view === "menu" && cats.length
          ? `<div class="border-t border-stone-100 bg-brand-50/60">${stepsHtml()}</div>
             <nav id="cats" class="mx-auto flex max-w-2xl gap-2 overflow-x-auto border-t border-stone-100 px-4 py-2">
               ${cats.map((c) => `<a href="#c${c.id}" data-cat="${c.id}" class="rounded-full border border-stone-300 px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-stone-700">${esc(c.name)}</a>`).join("")}</nav>`
          : ""
      }
    </header>
    ${view === "menu" ? menuHtml(cats) : orderedHtml()}${sheetHtml()}`,
  );
  document.documentElement.style.setProperty("--head", $("#head").offsetHeight + "px");
  spy();
}

/** lights up the category the customer is reading */
function spy() {
  const head = $("#head")?.offsetHeight ?? 0;
  let now = null;
  for (const s of document.querySelectorAll("section[data-cat]")) if (s.getBoundingClientRect().top <= head + 24) now = s.dataset.cat;
  now ??= document.querySelector("section[data-cat]")?.dataset.cat;
  for (const a of document.querySelectorAll("#cats a")) {
    const on = a.dataset.cat === now;
    a.classList.toggle("bg-ink", on);
    a.classList.toggle("!text-white", on);
    a.classList.toggle("!border-ink", on);
    if (on && a.dataset.cat !== spy.last) a.scrollIntoView({ block: "nearest", inline: "center" });
  }
  spy.last = now;
}
addEventListener("scroll", spy, { passive: true });

onAct({
  view: (el) => ((view = el.dataset.v), (sheet = null), render(), scrollTo(0, 0)),
  open: (el) => (data.closed ? toast("โต๊ะนี้ยังไม่เปิด กรุณาแจ้งพนักงานให้เปิดโต๊ะก่อน", true) : ((sheet = { type: "item", id: +el.dataset.id, qty: 1, opts: [] }), render())),
  opt: (el) => {
    const n = +el.dataset.n;
    sheet.opts = sheet.opts.includes(n) ? sheet.opts.filter((x) => x !== n) : [...sheet.opts, n].sort((a, b) => a - b);
    render();
  },
  cart: () => ((sheet = { type: "cart" }), render()),
  close: () => ((sheet = null), render()),
  "close-bg": (el, e) => e.target === el && ((sheet = null), render()),
  quick: (el) => {
    const n = $("#note");
    const parts = n.value.split(" ").filter(Boolean);
    n.value = (parts.includes(el.dataset.q) ? parts.filter((p) => p !== el.dataset.q) : [...parts, el.dataset.q]).join(" ");
  },
  "item-qty": (el) => ((sheet.qty = Math.min(99, Math.max(1, sheet.qty + +el.dataset.d))), render()),
  add: () => {
    const note = $("#note").value.trim();
    const same = cart.find((l) => l.id === sheet.id && l.note === note && String(l.opts ?? []) === String(sheet.opts));
    if (same) same.qty = Math.min(99, same.qty + sheet.qty);
    else cart.push({ id: sheet.id, qty: sheet.qty, note, opts: sheet.opts });
    saveCart();
    sheet = null;
    render();
    toast("ใส่ตะกร้าแล้ว");
  },
  "cart-qty": (el) => {
    const l = cart[+el.dataset.n];
    l.qty = Math.min(99, l.qty + +el.dataset.d);
    if (l.qty <= 0) cart.splice(+el.dataset.n, 1);
    if (!cart.length) sheet = null;
    saveCart();
    render();
  },
  send: async () => {
    if (busy) return;
    busy = true;
    render();
    try {
      await api("POST", `/api/t/${token}/order`, { items: cart });
      cart = [];
      saveCart();
      sheet = null;
      view = "ordered";
      toast("ส่งออเดอร์เข้าครัวแล้ว");
    } catch (e) {
      toast(e.message, true);
    }
    busy = false;
    await load();
    scrollTo(0, 0);
  },
  call: async () => {
    try {
      await api("POST", `/api/t/${token}/call`, {});
      toast("แจ้งพนักงานแล้ว รอสักครู่");
    } catch (e) {
      toast(e.message, true);
    }
  },
});

await load();
if (data) live(`/api/t/${token}/events`, load);
