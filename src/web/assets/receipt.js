// A simple receipt (fits an 80 mm slip printer, also prints on A4)
import { $, esc, api, baht, icon } from "/assets/common.js";

try {
  const d = await api("GET", `/api/s/receipt/${location.pathname.split("/").pop()}`);
  const when = new Date(d.bill.closed_at ?? d.bill.opened_at).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
  $("#app").innerHTML = `
    <div class="mx-auto w-[72mm] max-w-full p-2 text-[11pt] leading-snug">
      <div class="text-center"><div class="text-[15pt] font-bold">${esc(d.shop)}</div>${d.address ? `<div class="text-[9pt]">${esc(d.address)}</div>` : ""}${d.taxId ? `<div class="text-[9pt]">เลขประจำตัวผู้เสียภาษี ${esc(d.taxId)}</div>` : ""}<div>${d.bill.closed_at ? "ใบเสร็จรับเงิน" : "ใบแจ้งยอด"}</div></div>
      <div class="mt-2 flex justify-between border-t border-dashed border-stone-500 pt-2"><span>${esc(d.bill.table_name)}</span><span>บิล #${d.bill.id}</span></div>
      <div>${when}</div>
      <div class="mt-2 border-t border-dashed border-stone-500 pt-2">
        ${d.items.map((i) => `<div class="flex gap-2"><span class="w-6 flex-none">${i.qty}</span><span class="flex-1">${esc(i.name)}${i.opts ? `<span class="block text-[9pt]">+ ${esc(i.opts)}</span>` : ""}</span><span>${baht(i.price * i.qty)}</span></div>`).join("")}
      </div>
      ${
        d.total !== d.subtotal
          ? `<div class="mt-2 border-t border-dashed border-stone-500 pt-2">
              <div class="flex justify-between"><span>ค่าอาหาร</span><span>${baht(d.subtotal)}</span></div>
              ${d.discount ? `<div class="flex justify-between"><span>ส่วนลด</span><span>-${baht(d.discount)}</span></div>` : ""}
              ${d.service ? `<div class="flex justify-between"><span>ค่าบริการ</span><span>${baht(d.service)}</span></div>` : ""}
              ${d.vat ? `<div class="flex justify-between"><span>ภาษีมูลค่าเพิ่ม</span><span>${baht(d.vat)}</span></div>` : ""}</div>`
          : ""
      }
      <div class="mt-2 flex justify-between border-t border-dashed border-stone-500 pt-2 text-[14pt] font-bold"><span>รวมทั้งสิ้น</span><span>฿${baht(d.total)}</span></div>
      <div>${d.bill.closed_at ? `ชำระโดย: ${d.bill.pay_method === "cash" ? "เงินสด" : "เงินโอน"}` : "(ยังไม่ได้ชำระ)"}</div>
      <div class="mt-3 text-center">ขอบคุณที่ใช้บริการ</div>
      <button class="btn btn-primary mt-4 w-full print:hidden" onclick="print()">${icon("printer")} พิมพ์</button>
    </div>`;
} catch (e) {
  if (e.status === 401) location.href = "/admin";
  else $("#app").textContent = e.message;
}
