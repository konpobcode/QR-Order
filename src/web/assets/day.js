// The end-of-day slip: sales of the chosen days, to print and keep with the cash (72 mm slip printer or A4)
import { $, esc, api, baht, icon } from "/assets/common.js";

try {
  const q = new URLSearchParams(location.search);
  const d = await api("GET", `/api/s/report?from=${encodeURIComponent(q.get("from"))}&to=${encodeURIComponent(q.get("to"))}`);
  const day = (iso) => new Date(iso).toLocaleDateString("th-TH", { dateStyle: "medium" });
  const last = new Date(new Date(q.get("to")).getTime() - 1);
  const span = day(q.get("from")) === day(last) ? day(last) : `${day(q.get("from"))} – ${day(last)}`;
  const row = (label, value, cls = "") => `<div class="flex justify-between ${cls}"><span>${label}</span><span>${value}</span></div>`;
  $("#app").innerHTML = `
    <div class="mx-auto w-[72mm] max-w-full p-2 text-[11pt] leading-snug">
      <div class="text-center"><div class="text-[15pt] font-bold">${esc(d.shop)}</div><div>สรุปยอดขาย</div><div>${span}</div></div>
      <div class="mt-2 border-t border-dashed border-stone-500 pt-2">
        ${row("จำนวนบิล", d.bills.length)}${row("เงินสด", baht(d.cash))}${row("เงินโอน", baht(d.transfer))}
      </div>
      <div class="mt-2 border-t border-dashed border-stone-500 pt-2 text-[14pt] font-bold">${row("ยอดขายรวม", "฿" + baht(d.total))}</div>
      ${d.discount || d.service || d.vat ? `<div class="mt-2 border-t border-dashed border-stone-500 pt-2">${row("ส่วนลดที่ให้", baht(d.discount))}${row("ค่าบริการ", baht(d.service))}${row("ภาษีมูลค่าเพิ่ม", baht(d.vat))}</div>` : ""}
      ${d.open.length ? `<div class="mt-2 border-t border-dashed border-stone-500 pt-2 font-bold">ยังไม่ได้ปิดบิล ${d.open.length} โต๊ะ: <span class="font-normal">${esc(d.open.join(", "))}</span></div>` : ""}
      <div class="mt-2 border-t border-dashed border-stone-500 pt-2"><div class="font-bold">เมนูที่ขาย</div>
        ${d.top.map((t) => `<div class="flex gap-2"><span class="w-7 flex-none">${t.qty}</span><span class="flex-1">${esc(t.name)}</span><span>${baht(t.amount)}</span></div>`).join("") || "<div>-</div>"}
      </div>
      <div class="mt-3 text-[9pt]">พิมพ์เมื่อ ${new Date().toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" })}</div>
      <button class="btn btn-primary mt-4 w-full print:hidden" onclick="print()">${icon("printer")} พิมพ์</button>
    </div>`;
} catch (e) {
  if (e.status === 401) location.href = "/admin";
  else $("#app").textContent = e.message;
}
