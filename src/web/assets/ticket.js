// The slip for the kitchen: one order, big letters (72 mm slip printer; also prints on A4)
import { $, esc, api, icon } from "/assets/common.js";

try {
  const d = await api("GET", `/api/s/ticket/${location.pathname.split("/").pop()}`);
  const station = new URLSearchParams(location.search).get("station");
  if (station === "kitchen" || station === "bar") d.items = d.items.filter((i) => i.station === station);
  const when = new Date(d.order.created_at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  $("#app").innerHTML = `
    <div class="mx-auto w-[72mm] max-w-full p-2 text-[13pt] leading-snug">
      <div class="flex items-end justify-between border-b-2 border-black pb-1"><span class="text-[22pt] leading-tight font-bold">${esc(d.order.table_name)}</span><span>${when}</span></div>
      <div class="text-[10pt]">ออเดอร์ #${d.order.id}${d.order.source === "staff" ? " · พนักงานสั่ง" : ""}${station === "bar" ? " · บาร์น้ำ" : station === "kitchen" ? " · ครัว" : ""}</div>
      <div class="mt-1">
        ${d.items
          .map(
            (i) => `<div class="flex gap-2 border-b border-dashed border-stone-500 py-1.5"><span class="w-9 flex-none text-[16pt] font-bold">${i.qty}×</span>
              <span class="flex-1"><span class="font-bold">${esc(i.name)}</span>${i.opts ? `<span class="block">+ ${esc(i.opts)}</span>` : ""}${i.note ? `<span class="block font-bold">* ${esc(i.note)}</span>` : ""}</span></div>`,
          )
          .join("")}
      </div>
      <button class="btn btn-primary mt-4 w-full print:hidden" onclick="print()">${icon("printer")} พิมพ์</button>
    </div>`;
  if (new URLSearchParams(location.search).get("auto")) setTimeout(() => print(), 300);
} catch (e) {
  if (e.status === 401) location.href = "/admin";
  else $("#app").textContent = e.message;
}
