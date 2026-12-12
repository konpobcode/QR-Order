// PromptPay QR text (EMVCo). target = mobile number (10 digits) or national ID (13 digits); amount in baht.
const f = (id: string, v: string) => id + String(v.length).padStart(2, "0") + v;

export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function promptpayPayload(target: string, amount?: number): string {
  const t = target.replace(/\D/g, "");
  const account = t.length === 13 ? f("02", t) : f("01", "0066" + t.replace(/^0/, ""));
  const body =
    f("00", "01") +
    f("01", amount ? "12" : "11") +
    f("29", f("00", "A000000677010111") + account) +
    f("53", "764") +
    (amount ? f("54", amount.toFixed(2)) : "") +
    f("58", "TH") +
    "6304";
  return body + crc16(body);
}
