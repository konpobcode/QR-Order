// Small helpers shared by every page
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
/** money is kept in satang (1 baht = 100) */
export const baht = (satang) => (satang / 100).toLocaleString("th-TH", { minimumFractionDigits: satang % 100 ? 2 : 0, maximumFractionDigits: 2 });
export const timeTH = (iso) => new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
export const dateTH = (iso) => new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });

export const STATUS = {
  new: ["รอคิว", "bg-amber-100 text-amber-900"],
  cooking: ["กำลังทำ", "bg-sky-100 text-sky-900"],
  done: ["เสร็จแล้ว รอเสิร์ฟ", "bg-brand-100 text-brand-800"],
  served: ["เสิร์ฟแล้ว", "bg-stone-100 text-stone-600"],
  cancel: ["ยกเลิก", "bg-red-50 text-red-700 line-through"],
};
export const badge = (status) => `<span class="badge ${STATUS[status][1]}"><span class="dot"></span>${STATUS[status][0]}</span>`;

/** line icons drawn here (no emoji: they look different on every phone) */
const ICONS = {
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  "bell-off": '<path d="M6 9a6 6 0 0 1 9.5-4.9M18 9c0 6 2.5 7 2.5 7H8"/><path d="M10 20a2 2 0 0 0 4 0M3 3l18 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  basket: '<path d="M3 9h18l-1.6 9.2a2 2 0 0 1-2 1.8H6.600a2 2 0 0 1-2-1.800z"/><path d="M8 9l3-5M16 9l-3-5"/>',
  plate: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.500"/>',
  pot: '<path d="M4 10h16v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M2 10h20M9 6.500c0-1.500 1.500-1.500 1.500-3M13.500 6.500c0-1.500 1.500-1.500 1.500-3"/>',
  printer: '<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/>',
  download: '<path d="M12 3v12M7 10.500l5 5 5-5M4 20h16"/>',
  upload: '<path d="M12 16V4M7 8.500l5-5 5 5M4 20h16"/>',
  cash: '<rect x="2.500" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.800"/><path d="M6 9.500v5M18 9.500v5"/>',
  phone: '<rect x="6.500" y="2.500" width="11" height="19" rx="2.500"/><path d="M10.500 18h3"/>',
  table: '<path d="M3 8h18M5 8v11M19 8v11M3 8l2-3h14l2 3"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r=".8"/><circle cx="4" cy="12" r=".8"/><circle cx="4" cy="18" r=".8"/>',
  qr: '<rect x="3.500" y="3.500" width="6.500" height="6.500" rx="1"/><rect x="14" y="3.500" width="6.500" height="6.500" rx="1"/><rect x="3.500" y="14" width="6.500" height="6.500" rx="1"/><path d="M14 14h2.500v2.500H14zM18 18h2.500v2.500M20.500 14v1.500M14 20.500h1.500"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  out: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 8l-4 4 4 4M6 12h10"/>',
};
export const icon = (name, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
/** the program's mark: a bowl with steam on a green tile */
export const logo = (size = 36) => `<span class="grid flex-none place-items-center rounded-lg bg-brand-600 text-white" style="width:${size}px;height:${size}px"><svg class="ic" style="width:62%;height:62%" viewBox="0 0 24 24">${ICONS.pot}</svg></span>`;

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("ติดต่อร้านไม่ได้ ตรวจสอบว่าต่อ Wi-Fi หรืออินเทอร์เน็ตอยู่ แล้วลองใหม่");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `เกิดข้อผิดพลาด (${res.status})`), { status: res.status });
  return data;
}

let toastTimer;
export function toast(text, bad = false) {
  const el = $("#toast");
  el.innerHTML = `<div class="fixed inset-x-0 top-4 z-50 mx-auto w-fit max-w-[90vw] rounded-lg px-4 py-3 text-center font-medium text-white shadow-lg ${bad ? "bg-red-600" : "bg-ink"}">${esc(text)}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.innerHTML = ""), bad ? 5000 : 2500);
}

/** runs cb whenever the shop's data changes (and again after the connection comes back) */
export function live(url, cb) {
  const es = new EventSource(url);
  es.onmessage = (e) => e.data !== "beat" && e.data !== "hello" && cb(e.data);
  let wasDown = false;
  es.onerror = () => (wasDown = true);
  es.onopen = () => wasDown && ((wasDown = false), cb("back"));
  return es;
}

/** click handling: <button data-act="name"> calls handlers.name(element, event) */
export function onAct(handlers) {
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (el && handlers[el.dataset.act]) handlers[el.dataset.act](el, e);
  });
}

/** innerHTML, but what the user was typing (inputs with data-keep and an id) survives */
export function paint(root, html) {
  const kept = [...root.querySelectorAll("[id][data-keep]")].map((el) => [el.id, el.type === "checkbox" ? el.checked : el.value]);
  const focus = document.activeElement?.id;
  root.innerHTML = html;
  for (const [id, v] of kept) {
    const el = document.getElementById(id);
    if (el) el.type === "checkbox" ? (el.checked = v) : (el.value = v);
  }
  if (focus && root.contains(document.getElementById(focus))) document.getElementById(focus).focus();
}
