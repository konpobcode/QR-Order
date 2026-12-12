// The kitchen screen: every order not served yet, oldest first. New ones arrive by themselves, with a sound.
import { $, esc, api, toast, live, onAct, timeTH, icon } from "/assets/common.js";

let data = { items: [], calls: [] };
let seen = null; // ids already shown (to know what is new)
let sound = false;
let autoPrint = localStorage.getItem("qro-autoprint") === "1"; // print a slip for every new order (this device only)
let audio;
// which dishes this screen shows: all, the kitchen's, or the drinks bar's (kept per device; /kitchen?station=bar sets it)
const STATIONS = [["all", "ทั้งหมด"], ["kitchen", "ครัว"], ["bar", "บาร์น้ำ"]];
let station = new URLSearchParams(location.search).get("station") ?? localStorage.getItem("qro-station") ?? "all";
if (!STATIONS.some(([k]) => k === station)) station = "all";
const mine = (i) => station === "all" || i.station === station;

const NEXT = { new: ["cooking", "เริ่มทำ", "bg-amber-400 text-ink"], cooking: ["done", "ทำเสร็จ", "bg-sky-600 text-white"], done: ["served", "เสิร์ฟแล้ว", "bg-brand-600 text-white"] };
const LABEL = { new: "รอคิว", cooking: "กำลังทำ", done: "รอเสิร์ฟ" };

function beep() {
  if (!sound) return;
  audio ??= new AudioContext();
  [0, 0.18, 0.36].forEach((t, n) => {
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = n === 2 ? 1175 : 880;
    g.gain.setValueAtTime(0.0001, audio.currentTime + t);
    g.gain.exponentialRampToValueAtTime(0.3, audio.currentTime + t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + t + 0.16);
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + t);
    o.stop(audio.currentTime + t + 0.17);
  });
}

async function load() {
  try {
    data = await api("GET", "/api/s/kitchen");
  } catch (e) {
    if (e.status === 401) return (location.href = "/admin?next=kitchen");
    return toast(e.message, true);
  }
  const ids = new Set([...data.items.filter(mine).map((i) => "i" + i.id), ...data.calls.map((c) => "c" + c.id)]);
  if (seen && [...ids].some((id) => !seen.has(id))) beep();
  if (seen && autoPrint) for (const o of new Set(data.items.filter((i) => mine(i) && !seen.has("i" + i.id)).map((i) => i.order_id))) printTicket(o);
  seen = ids;
  render();
}

/** prints the kitchen slip of one order through a hidden frame (the browser shows its print window) */
function printTicket(orderId) {
  const f = Object.assign(document.createElement("iframe"), { src: `/print/ticket/${orderId}?auto=1&station=${station}` });
  f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.append(f);
  setTimeout(() => f.remove(), 60000);
}

function render() {
  const orders = new Map();
  const shown = data.items.filter(mine);
  for (const i of shown) {
    if (!orders.has(i.order_id)) orders.set(i.order_id, { id: i.order_id, table: i.table_name, at: i.created_at, source: i.source, items: [] });
    orders.get(i.order_id).items.push(i);
  }
  const mins = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  $("#app").innerHTML = `
    <header class="flex flex-wrap items-center gap-3 border-b border-stone-700 px-5 py-3 text-white">
      <h1 class="text-xl font-semibold">${station === "bar" ? "จอบาร์น้ำ" : "จอครัว"}</h1>
      <div class="flex rounded-lg bg-stone-700 p-1">${STATIONS.map(([k, t]) => `<button data-act="station" data-s="${k}" class="rounded-md px-3 py-1 text-sm font-semibold ${station === k ? "bg-white text-ink" : "text-stone-300"}">${t}</button>`).join("")}</div>
      <span class="rounded-full bg-stone-700 px-3 py-1 text-sm">${orders.size} ออเดอร์ · ${shown.length} รายการ</span>
      <div class="flex-1"></div>
      <button data-act="sound" class="btn btn-sm ${sound ? "bg-brand-600 text-white" : "bg-amber-400 text-stone-900"}">${sound ? `${icon("bell")} เสียงเตือนเปิดอยู่` : `${icon("bell-off")} แตะเพื่อเปิดเสียงเตือน`}</button>
      <button data-act="auto-print" class="btn btn-sm ${autoPrint ? "bg-brand-600 text-white" : "bg-stone-700 text-white"}">${icon("printer")} พิมพ์ใบออเดอร์เอง: ${autoPrint ? "เปิด" : "ปิด"}</button>
      <a href="/admin" class="btn btn-sm bg-stone-700 text-white">หลังร้าน</a>
    </header>
    ${data.calls
      .map(
        (c) => `<div class="mx-5 mt-4 flex items-center gap-3 rounded-xl bg-red-600 px-5 py-3 text-white">
          <span class="text-2xl">${icon("bell")}</span><span class="flex-1 text-lg font-semibold">${esc(c.table_name)} เรียกพนักงาน <span class="font-normal opacity-80">(${timeTH(c.created_at)})</span></span>
          <button data-act="call-done" data-id="${c.id}" class="btn btn-sm bg-white text-red-700">รับทราบ</button></div>`,
      )
      .join("")}
    <main class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] items-start gap-4 p-5">
      ${
        orders.size
          ? [...orders.values()]
              .map((o) => {
                const m = mins(o.at);
                return `<article class="overflow-hidden rounded-xl bg-white">
                  <div class="flex items-center gap-2 border-b-4 px-4 py-3 ${m >= 15 ? "border-red-500 bg-red-50" : "border-amber-400 bg-white"}">
                    <h2 class="flex-1 text-2xl font-bold">${esc(o.table)}</h2>
                    ${o.source === "staff" ? `<span class="badge bg-stone-100 text-stone-600">พนักงานสั่ง</span>` : ""}
                    <button data-act="ticket" data-id="${o.id}" title="พิมพ์ใบออเดอร์" class="grid h-9 w-9 place-items-center rounded-md border border-stone-300 text-stone-700">${icon("printer")}</button>
                    <span class="flex items-center gap-1 text-sm ${m >= 15 ? "font-bold text-red-700" : "text-stone-600"}">${icon("clock")} ${timeTH(o.at)} · รอ ${m} นาที</span>
                  </div>
                  <div class="divide-y divide-stone-100">
                    ${o.items
                      .map(
                        (i) => `<div class="flex items-center gap-3 px-4 py-3">
                          <div class="w-10 flex-none text-2xl font-bold tabular-nums">${i.qty}×</div>
                          <div class="min-w-0 flex-1"><div class="text-lg font-medium">${esc(i.name)}</div>${i.opts ? `<div class="font-semibold text-sky-800">+ ${esc(i.opts)}</div>` : ""}
                            ${i.note ? `<div class="font-semibold text-red-700">* ${esc(i.note)}</div>` : ""}<div class="text-sm text-stone-500">${LABEL[i.status]}</div></div>
                          <button data-act="next" data-id="${i.id}" data-to="${NEXT[i.status][0]}" class="btn btn-sm ${NEXT[i.status][2]}">${NEXT[i.status][1]}</button>
                        </div>`,
                      )
                      .join("")}
                  </div>
                  ${o.items.length > 1 ? `<button data-act="all-served" data-id="${o.id}" class="w-full border-t border-stone-100 py-2.5 text-sm font-medium text-brand-700 hover:bg-brand-50">เสิร์ฟครบทั้งออเดอร์</button>` : ""}
                </article>`;
              })
              .join("")
          : `<p class="col-span-full py-24 text-center text-xl text-stone-400">ยังไม่มีออเดอร์ค้าง<br /><span class="text-base">ออเดอร์ใหม่จะขึ้นที่นี่เองโดยไม่ต้องกดอะไร</span></p>`
      }
    </main>`;
}

const post = async (path, body) => {
  try {
    await api("POST", path, body);
  } catch (e) {
    toast(e.message, true);
  }
  await load();
};

onAct({
  ticket: (el) => printTicket(el.dataset.id),
  station: (el) => ((station = el.dataset.s), localStorage.setItem("qro-station", station), (seen = null), load()),
  "auto-print": () => ((autoPrint = !autoPrint), localStorage.setItem("qro-autoprint", autoPrint ? "1" : "0"), render()),
  sound: () => ((sound = !sound), sound && beep(), render()),
  next: (el) => post(`/api/s/order-item/${el.dataset.id}/status`, { status: el.dataset.to }),
  "all-served": (el) => post(`/api/s/order/${el.dataset.id}/status`, { status: "served" }),
  "call-done": (el) => post(`/api/s/call/${el.dataset.id}/done`, {}),
});

await load();
live("/api/s/events", load);
setInterval(render, 30000); // keeps the "minutes waiting" fresh
