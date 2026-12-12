// The printable table signs: one card per table (4 on an A4 page), with the Wi-Fi QR when the shop set one
import { $, esc, api, icon } from "/assets/common.js";

try {
  const d = await api("GET", "/api/s/qr");
  $("#app").innerHTML = `
    <div class="mx-auto flex max-w-[190mm] items-center gap-3 p-4 print:hidden">
      <div class="flex-1"><b>ป้าย QR ${d.tables.length} โต๊ะ</b><div class="text-sm text-stone-500">QR ชี้ไปที่ ${esc(d.base)} · กระดาษ A4 แนวตั้ง 4 ป้ายต่อแผ่น</div></div>
      <button class="btn btn-primary" onclick="print()">${icon("printer")} พิมพ์</button>
    </div>
    <div class="mx-auto grid max-w-[190mm] grid-cols-2 gap-[6mm] p-[4mm] print:p-0">
      ${d.tables
        .map(
          (t) => `<div class="flex h-[128mm] break-inside-avoid flex-col items-center rounded-[5mm] border-2 border-stone-800 p-[5mm] text-center">
            <div class="text-[13pt] text-stone-600">${esc(d.shop)}</div>
            <div class="text-[26pt] leading-tight font-bold">${esc(t.name)}</div>
            <div class="my-[2mm] w-[52mm]">${t.qr}</div>
            <div class="text-[14pt] font-semibold">สแกนเพื่อสั่งอาหาร</div>
            <div class="text-[9pt] text-stone-600">เปิดกล้องมือถือ ส่องที่ QR แล้วแตะลิงก์ที่ขึ้นมา</div>
            ${
              d.wifiQr
                ? `<div class="mt-auto flex w-full items-center gap-[3mm] border-t border-dashed border-stone-400 pt-[3mm] text-left">
                    <div class="w-[22mm] flex-none">${d.wifiQr}</div>
                    <div class="text-[9pt] leading-snug"><b>ทำข้อนี้ก่อน: ต่อ Wi-Fi ร้าน</b><br />สแกน QR เล็กนี้ หรือเลือก Wi-Fi<br />ชื่อ <b>${esc(d.wifiName)}</b>${d.wifiPassword ? ` รหัส <b>${esc(d.wifiPassword)}</b>` : ""}</div>
                  </div>`
                : ""
            }
          </div>`,
        )
        .join("")}
    </div>`;
} catch (e) {
  if (e.status === 401) location.href = "/admin";
  else $("#app").textContent = e.message;
}
