// The same checks run on both databases (sqlite.test.ts, postgres.test.ts)
import { expect, test } from "bun:test";
import { createApp } from "../src/server/app";
import type { Db } from "../src/server/db";
import { crc16, promptpayPayload } from "../src/server/promptpay";

export function suite(getDb: () => Db) {
  let app: ReturnType<typeof createApp>;
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, auth = true) => {
    const res = await app.handle(
      new Request("http://localhost" + path, { method, headers: { "content-type": "application/json", ...(auth && cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }),
    );
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json, res };
  };

  test("setup, login, and the shop's API refuses strangers", async () => {
    app = createApp({ db: getDb(), port: 3000 });
    expect((await call("GET", "/api/state")).json).toMatchObject({ setup: false, loggedIn: false });
    for (const p of ["/api/s/menu", "/api/s/tables", "/api/s/kitchen", "/api/s/settings", "/api/s/backup", "/api/s/qr", "/api/s/report?from=a&to=b"]) expect((await call("GET", p)).status).toBe(401);
    expect((await call("POST", "/api/s/restore", {})).status).toBe(401);
    expect((await call("POST", "/api/setup", { shop: "ร้านทดสอบ", password: "123", tables: 3 })).status).toBe(400);
    expect((await call("POST", "/api/setup", { shop: "ร้านทดสอบ", password: "secret12", tables: 3 })).status).toBe(400); // the terms of use were not accepted
    expect((await call("POST", "/api/setup", { shop: "ร้านทดสอบ", password: "secret12", tables: 3, accept: true })).status).toBe(200);
    expect((await call("POST", "/api/setup", { shop: "x", password: "secret12", tables: 3 })).status).toBe(400);
    expect((await call("POST", "/api/login", { password: "wrong" })).status).toBe(401);
    const login = await call("POST", "/api/login", { password: "secret12" });
    expect(login.status).toBe(200);
    cookie = login.res.headers.get("set-cookie")!.split(";")[0];
    expect((await call("GET", "/api/state")).json).toMatchObject({ setup: true, loggedIn: true, shop: "ร้านทดสอบ" });
  });

  let cat = 0, pad = 0, tea = 0, t1: any;
  test("menu and tables", async () => {
    cat = (await call("POST", "/api/s/category", { name: "อาหารจานเดียว" })).json.id;
    pad = (await call("POST", "/api/s/item", { category_id: cat, name: "ผัดกะเพราหมูสับ", price: 60 })).json.id;
    tea = (await call("POST", "/api/s/item", { category_id: cat, name: "ชาไทย", price: 25.5 })).json.id;
    expect((await call("POST", "/api/s/item", { category_id: cat, name: "", price: 5 })).status).toBe(400);
    expect((await call("DELETE", `/api/s/category/${cat}`)).status).toBe(400);
    const tables = (await call("GET", "/api/s/tables")).json.tables;
    expect(tables.length).toBe(3);
    expect(tables[0].name).toBe("โต๊ะ 1");
    t1 = tables[0];
    const qr = (await call("GET", "/api/s/qr")).json;
    expect(qr.tables[0].url).toContain("/t/" + t1.token);
    expect(qr.tables[0].qr).toContain("<svg");
  });

  test("a customer orders, the kitchen sees it, the bill adds up", async () => {
    expect((await call("GET", "/api/t/nope", undefined, false)).status).toBe(404);
    const menu = (await call("GET", `/api/t/${t1.token}`, undefined, false)).json;
    expect(menu.items.length).toBe(2);
    expect(menu.shop).toBe("ร้านทดสอบ");
    expect((await call("POST", `/api/t/${t1.token}/order`, { items: [] }, false)).status).toBe(400);
    expect((await call("POST", `/api/t/${t1.token}/order`, { items: [{ id: pad, qty: 0 }] }, false)).status).toBe(400);
    const ok = await call("POST", `/api/t/${t1.token}/order`, { items: [{ id: pad, qty: 2, note: "ไม่เผ็ด" }, { id: tea, qty: 1 }] }, false);
    expect(ok.status).toBe(200);
    // too fast: refused
    expect((await call("POST", `/api/t/${t1.token}/order`, { items: [{ id: tea, qty: 1 }] }, false)).status).toBe(429);
    const kitchen = (await call("GET", "/api/s/kitchen")).json;
    expect(kitchen.items.length).toBe(2);
    expect(kitchen.items[0]).toMatchObject({ name: "ผัดกะเพราหมูสับ", qty: 2, note: "ไม่เผ็ด", status: "new", table_name: "โต๊ะ 1" });
    await call("POST", `/api/s/order-item/${kitchen.items[0].id}/status`, { status: "cooking" });
    const mine = (await call("GET", `/api/t/${t1.token}`, undefined, false)).json;
    expect(mine.ordered[0].status).toBe("cooking");
    expect(mine.total).toBe(2 * 6000 + 2550);
    // sold out: cannot be ordered; staff adds water... the tea is switched off
    await call("PUT", `/api/s/item/${tea}`, { available: false });
    expect((await call("POST", `/api/s/bill/${t1.id}/order`, { items: [{ id: tea, qty: 1 }] })).status).toBe(400);
    expect((await call("POST", `/api/s/bill/${t1.id}/order`, { items: [{ id: pad, qty: 1 }] })).status).toBe(200);
    // cancel that one
    const bill = (await call("GET", `/api/s/bill/${t1.id}`)).json;
    expect(bill.items.length).toBe(3);
    await call("POST", `/api/s/order-item/${bill.items[2].id}/status`, { status: "cancel" });
    const after = (await call("GET", `/api/s/bill/${t1.id}`)).json;
    expect(after.total).toBe(14550);
    expect((await call("GET", "/api/s/tables")).json.tables[0].bill).toMatchObject({ total: 14550, waiting: 2 });
    // call staff
    await call("POST", `/api/t/${t1.token}/call`, {}, false);
    await call("POST", `/api/t/${t1.token}/call`, {}, false);
    const calls = (await call("GET", "/api/s/kitchen")).json.calls;
    expect(calls.length).toBe(1);
    // pay
    expect((await call("POST", `/api/s/close-bill/${after.bill.id}`, { method: "gold" })).status).toBe(400);
    expect((await call("POST", `/api/s/close-bill/${after.bill.id}`, { method: "cash" })).json.total).toBe(14550);
    expect((await call("POST", `/api/s/close-bill/${after.bill.id}`, { method: "cash" })).status).toBe(400);
    expect((await call("GET", `/api/t/${t1.token}`, undefined, false)).json.ordered.length).toBe(0);
    expect((await call("GET", "/api/s/kitchen")).json).toMatchObject({ items: [], calls: [] });
    const receipt = (await call("GET", `/api/s/receipt/${after.bill.id}`)).json;
    expect(receipt.items.length).toBe(2);
    expect(receipt.total).toBe(14550);
  });

  test("report, settings, PromptPay QR, backup and restore", async () => {
    const r = (await call("GET", `/api/s/report?from=2000-01-01&to=2999-01-01`)).json;
    expect(r).toMatchObject({ total: 14550, cash: 14550, transfer: 0 });
    expect(r.top[0]).toMatchObject({ name: "ผัดกะเพราหมูสับ", qty: 2, amount: 12000 });
    expect((await call("PUT", "/api/s/settings", { shopName: "ร้านใหม่", promptpay: "12345" })).status).toBe(400);
    expect((await call("PUT", "/api/s/settings", { shopName: "ร้านใหม่", promptpay: "081-234-5678", wifiName: "Shop;WiFi", wifiPassword: "pass1234", publicUrl: "https://shop.example.com/" })).status).toBe(200);
    const qr = (await call("GET", "/api/s/qr")).json;
    expect(qr.base).toBe("https://shop.example.com");
    expect(qr.wifiQr).toContain("<svg");
    expect((await call("POST", `/api/s/bill/${t1.id}/order`, { items: [{ id: pad, qty: 1 }] })).status).toBe(200);
    expect((await call("GET", `/api/s/bill/${t1.id}`)).json.promptpayQr).toContain("<svg");
    // known PromptPay values
    expect(crc16("123456789")).toBe("29B1");
    expect(promptpayPayload("0812345678", 60)).toStartWith("00020101021229370016A000000677010111011300668123456785303764540560.005802TH6304");
    // backup -> wipe by restore of the same file -> same data, old login gone
    const backup = (await call("GET", "/api/s/backup")).json;
    expect(backup.data.items.length).toBe(2);
    expect((await call("POST", "/api/s/restore", { app: "other" })).status).toBe(400);
    expect((await call("POST", "/api/s/restore", backup)).status).toBe(200);
    expect((await call("GET", "/api/s/menu")).status).toBe(401);
    const login = await call("POST", "/api/login", { password: "secret12" });
    cookie = login.res.headers.get("set-cookie")!.split(";")[0];
    expect((await call("GET", "/api/s/menu")).json.items.length).toBe(2);
    // ids keep counting after a restore
    const id = (await call("POST", "/api/s/item", { category_id: cat, name: "น้ำเปล่า", price: 10 })).json.id;
    expect(id).toBeGreaterThan(tea);
    expect((await call("POST", "/api/s/password", { old: "secret12", new: "newsecret" })).status).toBe(200);
    expect((await call("POST", "/api/login", { password: "newsecret" })).status).toBe(200);
  });

  test("extras with a price, discount, service charge and VAT", async () => {
    const tables = (await call("GET", "/api/s/tables")).json.tables;
    const [, t2, t3] = tables;
    const rice = (await call("POST", "/api/s/item", { category_id: cat, name: "ข้าวผัด", price: 50, options: [{ name: "พิเศษ", price: 10 }, { name: "ไข่ดาว", price: 10 }, { name: "ไม่ใส่ผัก", price: 0 }, { name: "", price: 5 }] })).json.id;
    expect((await call("POST", "/api/s/item", { category_id: cat, name: "x", price: 5, options: [{ name: "แพง", price: -1 }] })).status).toBe(400);
    const seen = (await call("GET", `/api/t/${t2.token}`, undefined, false)).json.items.find((i: any) => i.id === rice);
    expect(seen.options).toEqual([{ name: "พิเศษ", price: 1000 }, { name: "ไข่ดาว", price: 1000 }, { name: "ไม่ใส่ผัก", price: 0 }]);
    // the phone only says which extras; a made-up one is refused, and the price comes from the menu
    expect((await call("POST", `/api/t/${t2.token}/order`, { items: [{ id: rice, qty: 1, opts: [7] }] }, false)).status).toBe(400);
    expect((await call("POST", `/api/t/${t2.token}/order`, { items: [{ id: rice, qty: 2, opts: [1, 0, 1], price: 1 }] }, false)).status).toBe(200);
    let bill = (await call("GET", `/api/s/bill/${t2.id}`)).json;
    expect(bill.items[0]).toMatchObject({ name: "ข้าวผัด", opts: "พิเศษ, ไข่ดาว", price: 7000, qty: 2 });
    expect(bill).toMatchObject({ subtotal: 14000, discount: 0, service: 0, vat: 0, total: 14000 });
    expect((await call("GET", "/api/s/kitchen")).json.items.find((i: any) => i.name === "ข้าวผัด").opts).toBe("พิเศษ, ไข่ดาว");
    // 10% service charge + 7% VAT, 40 baht off
    expect((await call("PUT", "/api/s/settings", { shopName: "ร้านใหม่", serviceRate: 10, vatRate: 7 })).status).toBe(200);
    expect((await call("POST", `/api/s/bill-discount/${bill.bill.id}`, { discount: -5 })).status).toBe(400);
    expect((await call("POST", `/api/s/bill-discount/${bill.bill.id}`, { discount: 40 })).status).toBe(200);
    bill = (await call("GET", `/api/s/bill/${t2.id}`)).json;
    expect(bill).toMatchObject({ subtotal: 14000, discount: 4000, service: 1000, vat: 770, total: 11770 });
    expect((await call("GET", `/api/t/${t2.token}`, undefined, false)).json).toMatchObject({ subtotal: 14000, total: 11770 });
    expect((await call("GET", "/api/s/tables")).json.tables[1].bill.total).toBe(11770);
    expect((await call("POST", `/api/s/close-bill/${bill.bill.id}`, { method: "transfer" })).json.total).toBe(11770);
    // a paid bill keeps its amounts when the shop changes its rates afterwards
    expect((await call("PUT", "/api/s/settings", { shopName: "ร้านใหม่", serviceRate: 0, vatRate: 0 })).status).toBe(200);
    expect((await call("GET", `/api/s/receipt/${bill.bill.id}`)).json).toMatchObject({ subtotal: 14000, discount: 4000, service: 1000, vat: 770, total: 11770 });
    const ticket = (await call("GET", `/api/s/ticket/${bill.items[0].order_id}`)).json;
    expect(ticket.order.table_name).toBe(t2.name);
    expect(ticket.items[0]).toMatchObject({ name: "ข้าวผัด", opts: "พิเศษ, ไข่ดาว", qty: 2 });
    expect(t3.kind).toBe("table");
  });

  test("staff accounts: kitchen and bills yes, reports, settings and menu prices no; the diary says who did what", async () => {
    expect((await call("POST", "/api/s/staff", { name: "", password: "staff99" })).status).toBe(400);
    expect((await call("POST", "/api/s/staff", { name: "นิด", password: "12" })).status).toBe(400);
    expect((await call("POST", "/api/s/staff", { name: "นิด", password: "newsecret" })).status).toBe(400); // the owner's
    const nid = (await call("POST", "/api/s/staff", { name: "นิด", password: "staff99" })).json.id;
    expect((await call("POST", "/api/s/staff", { name: "หน่อย", password: "staff99" })).status).toBe(400); // already used
    const noi = (await call("POST", "/api/s/staff", { name: "หน่อย", password: "staff77" })).json.id;
    const owner = cookie;
    const login = await call("POST", "/api/login", { password: "staff99" });
    expect(login.json).toMatchObject({ role: "staff", name: "นิด" });
    expect(login.res.headers.get("set-cookie")).not.toContain("Secure"); // plain http here
    cookie = login.res.headers.get("set-cookie")!.split(";")[0];
    expect((await call("GET", "/api/state")).json).toMatchObject({ role: "staff", name: "นิด" });
    for (const p of ["/api/s/kitchen", "/api/s/tables", "/api/s/menu", `/api/s/bill/${t1.id}`]) expect((await call("GET", p)).status).toBe(200);
    for (const p of ["/api/s/report?from=a&to=b", "/api/s/settings", "/api/s/backup", "/api/s/qr", "/api/s/staff", "/api/s/log"]) expect((await call("GET", p)).status).toBe(403);
    expect((await call("POST", "/api/s/item", { category_id: cat, name: "แอบเพิ่ม", price: 1 })).status).toBe(403);
    expect((await call("PUT", `/api/s/item/${pad}`, { category_id: cat, name: "ผัดกะเพราหมูสับ", price: 1 })).status).toBe(403);
    expect((await call("PUT", `/api/s/item/${pad}`, { available: false })).status).toBe(200);
    expect((await call("PUT", `/api/s/item/${pad}`, { available: true })).status).toBe(200);
    expect((await call("POST", "/api/s/staff", { name: "x", password: "abcd" })).status).toBe(403);
    expect((await call("POST", "/api/s/logout-all", {})).status).toBe(403);
    expect((await call("POST", "/api/s/restore", {})).status).toBe(403);
    expect((await call("POST", `/api/s/bill-discount/1`, { discount: 999 })).status).toBe(403);
    expect((await call("PUT", `/api/s/category/${cat}`, { station: "bar" })).status).toBe(403);
    expect((await call("POST", `/api/s/bill/${t1.id}/order`, { items: [{ id: pad, qty: 1 }] })).status).toBe(200);
    const mine = (await call("GET", `/api/s/bill/${t1.id}`)).json.items.at(-1);
    expect((await call("POST", `/api/s/order-item/${mine.id}/status`, { status: "cancel" })).status).toBe(200);
    // a https host (the proxy says so) gets a cookie that is only sent over https
    const secure = await app.handle(new Request("http://localhost/api/login", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-proto": "https" }, body: JSON.stringify({ password: "staff77" }) }));
    expect(secure.headers.get("set-cookie")).toContain("; Secure");
    const noiCookie = secure.headers.get("set-cookie")!.split(";")[0];
    // the owner reads the diary, renames, changes a password, removes an employee, logs every other device out
    cookie = owner;
    const log = (await call("GET", "/api/s/log")).json.log;
    expect(log[0]).toMatchObject({ who: "นิด", what: "ยกเลิกรายการ" });
    expect(log[0].detail).toContain("ผัดกะเพราหมูสับ");
    expect(log.some((l: any) => l.what === "ให้ส่วนลด" && l.who === "เจ้าของร้าน")).toBe(true);
    expect(log.some((l: any) => l.what === "รับเงิน ปิดบิล")).toBe(true);
    expect((await call("GET", "/api/s/staff")).json.staff.map((x: any) => x.name)).toEqual(["นิด", "หน่อย"]);
    expect((await call("PUT", `/api/s/staff/${nid}`, { password: "staff77" })).status).toBe(400); // หน่อย's
    expect((await call("PUT", `/api/s/staff/${nid}`, { name: "นิดหน่อย", password: "staff88" })).status).toBe(200);
    expect((await call("POST", "/api/login", { password: "staff99" })).status).toBe(401);
    expect((await call("POST", "/api/login", { password: "staff88" })).json.name).toBe("นิดหน่อย");
    expect((await call("DELETE", `/api/s/staff/${noi}`)).status).toBe(200);
    cookie = noiCookie;
    expect((await call("GET", "/api/s/kitchen")).status).toBe(401);
    cookie = owner;
    expect((await call("POST", "/api/login", { password: "staff77" })).status).toBe(401);
    expect((await call("POST", "/api/s/logout-all", {})).status).toBe(200);
    expect((await call("GET", "/api/s/settings")).status).toBe(200); // this device stays in
    expect((await call("DELETE", `/api/s/staff/${nid}`)).status).toBe(200);
  });

  test("open the table first, move and join tables, take-away", async () => {
    let tables = (await call("GET", "/api/s/tables")).json.tables;
    const [a, b, c] = tables; // a has an open bill (two pad), b and c are empty
    expect((await call("PUT", "/api/s/settings", { shopName: "ร้านใหม่", requireOpen: true })).status).toBe(200);
    // a table nobody opened: the customer sees the menu but cannot order or call
    expect((await call("GET", `/api/t/${c.token}`, undefined, false)).json.closed).toBe(true);
    expect((await call("POST", `/api/t/${c.token}/order`, { items: [{ id: pad, qty: 1 }] }, false)).status).toBe(403);
    expect((await call("POST", `/api/t/${c.token}/call`, {}, false)).status).toBe(403);
    expect((await call("GET", `/api/t/${a.token}`, undefined, false)).json.closed).toBe(false); // has a bill
    expect((await call("POST", `/api/s/open-table/${c.id}`, {})).status).toBe(200);
    expect((await call("GET", `/api/t/${c.token}`, undefined, false)).json.closed).toBe(false);
    expect((await call("POST", `/api/t/${c.token}/order`, { items: [{ id: pad, qty: 2 }] }, false)).status).toBe(200);
    // move a -> b (b is empty): the bill follows; then join b into c
    const before = (await call("GET", `/api/s/bill/${a.id}`)).json;
    expect((await call("POST", `/api/s/move-bill/${a.id}`, { to: a.id })).status).toBe(400);
    expect((await call("POST", `/api/s/move-bill/${a.id}`, { to: b.id })).json).toMatchObject({ ok: true, merged: false });
    expect((await call("GET", `/api/s/bill/${a.id}`)).json.bill).toBe(null);
    const moved = (await call("GET", `/api/s/bill/${b.id}`)).json;
    expect(moved.total).toBe(before.total);
    expect(moved.bill.table_name).toBe(b.name);
    expect((await call("POST", `/api/s/move-bill/${b.id}`, { to: c.id })).json).toMatchObject({ ok: true, merged: true });
    const joined = (await call("GET", `/api/s/bill/${c.id}`)).json;
    expect(joined.total).toBe(before.total + 2 * 6000);
    expect((await call("GET", "/api/s/kitchen")).json.items.every((i: any) => i.table_name === c.name)).toBe(true);
    // paying closes the table again
    expect((await call("POST", `/api/s/close-bill/${joined.bill.id}`, { method: "cash" })).status).toBe(200);
    expect((await call("GET", `/api/t/${c.token}`, undefined, false)).json.closed).toBe(true);
    // take-away: its own short-lived table, no QR sign, gone after paying
    const away = (await call("POST", "/api/s/takeaway", {})).json;
    expect(away.name).toBe("กลับบ้าน 1");
    expect((await call("POST", `/api/s/bill/${away.id}/order`, { items: [{ id: pad, qty: 1 }] })).status).toBe(200);
    tables = (await call("GET", "/api/s/tables")).json.tables;
    expect(tables.length).toBe(4);
    expect((await call("GET", "/api/s/qr")).json.tables.length).toBe(3);
    const bill = (await call("GET", `/api/s/bill/${away.id}`)).json;
    expect((await call("POST", `/api/s/close-bill/${bill.bill.id}`, { method: "cash" })).status).toBe(200);
    expect((await call("GET", "/api/s/tables")).json.tables.length).toBe(3);
    expect((await call("GET", `/api/s/receipt/${bill.bill.id}`)).json.bill.table_name).toBe("กลับบ้าน 1");
    expect((await call("POST", "/api/s/takeaway", {})).json.name).toBe("กลับบ้าน 2");
    expect((await call("PUT", "/api/s/settings", { shopName: "ร้านใหม่", requireOpen: false })).status).toBe(200);
  });

  test("choose-one options, English names, kitchen / bar screens", async () => {
    const tables = (await call("GET", "/api/s/tables")).json.tables;
    const t = tables[0];
    const drinks = (await call("POST", "/api/s/category", { name: "เครื่องดื่ม" })).json.id;
    expect((await call("PUT", `/api/s/category/${drinks}`, { station: "bar", name_en: "Drinks" })).status).toBe(200);
    expect((await call("PUT", `/api/s/category/${drinks}`, { name: "" })).status).toBe(400);
    const cola = (await call("POST", "/api/s/item", { category_id: drinks, name: "โคล่า", name_en: "Cola", price: 20 })).json.id;
    // a group needs two choices or more
    expect((await call("POST", "/api/s/item", { category_id: cat, name: "x", price: 5, options: [{ name: "หมู", group: "เนื้อ" }] })).status).toBe(400);
    const kp = (await call("POST", "/api/s/item", { category_id: cat, name: "กะเพรา", name_en: "Basil stir-fry", price: 50, options: [{ name: "หมู", en: "Pork", group: "เนื้อ" }, { name: "กุ้ง", en: "Shrimp", price: 20, group: "เนื้อ" }, { name: "ไข่ดาว", en: "Fried egg", price: 10 }] })).json.id;
    const seen = (await call("GET", `/api/t/${t.token}`, undefined, false)).json;
    expect(seen.items.find((i: any) => i.id === kp)).toMatchObject({ name_en: "Basil stir-fry", options: [{ name: "หมู", en: "Pork", group: "เนื้อ", price: 0 }, { name: "กุ้ง", en: "Shrimp", group: "เนื้อ", price: 2000 }, { name: "ไข่ดาว", en: "Fried egg", price: 1000 }] });
    expect(seen.categories.find((c: any) => c.id === drinks).name_en).toBe("Drinks");
    const order = (opts: number[]) => call("POST", `/api/s/bill/${t.id}/order`, { items: [{ id: kp, qty: 1, opts }, { id: cola, qty: 2 }] });
    expect((await order([2])).json.error).toContain("กรุณาเลือก");
    expect((await order([0, 1])).json.error).toContain("อย่างเดียว");
    expect((await order([1, 2])).status).toBe(200);
    const k = (await call("GET", "/api/s/kitchen")).json.items;
    expect(k.find((i: any) => i.name === "กะเพรา")).toMatchObject({ opts: "กุ้ง, ไข่ดาว", station: "kitchen" });
    expect(k.find((i: any) => i.name === "โคล่า")).toMatchObject({ station: "bar", qty: 2 });
  });

  test("split a bill, shop address on the receipt, open bills in the report", async () => {
    const t = (await call("GET", "/api/s/tables")).json.tables[0];
    let bill = (await call("GET", `/api/s/bill/${t.id}`)).json; // กะเพรา 80 + 2 โคล่า 40 = 120
    expect(bill.total).toBe(12000);
    const kp = bill.items.find((i: any) => i.name === "กะเพรา");
    const cola = bill.items.find((i: any) => i.name === "โคล่า");
    expect((await call("POST", `/api/s/split-bill/${bill.bill.id}`, { items: [] })).status).toBe(400);
    expect((await call("POST", `/api/s/split-bill/${bill.bill.id}`, { items: [{ id: cola.id, qty: 3 }] })).status).toBe(400);
    expect((await call("POST", `/api/s/split-bill/${bill.bill.id}`, { items: [{ id: cola.id, qty: 2 }, { id: kp.id, qty: 1 }] })).status).toBe(400); // nothing would be left
    const split = (await call("POST", `/api/s/split-bill/${bill.bill.id}`, { items: [{ id: cola.id, qty: 1 }] })).json;
    expect(split.name).toBe(`${t.name} (แยก 1)`);
    bill = (await call("GET", `/api/s/bill/${t.id}`)).json;
    expect(bill.total).toBe(10000);
    const part = (await call("GET", `/api/s/bill/${split.tableId}`)).json;
    expect(part.items).toMatchObject([{ name: "โคล่า", qty: 1, price: 2000, station: undefined }].map(({ station, ...x }) => x));
    expect(part.total).toBe(2000);
    expect((await call("GET", "/api/s/kitchen")).json.items.filter((i: any) => i.name === "โคล่า").map((i: any) => i.table_name).sort()).toEqual([t.name, split.name].sort());
    expect((await call("GET", "/api/s/qr")).json.tables.length).toBe(3);
    expect((await call("PUT", "/api/s/settings", { shopName: "ร้านใหม่", shopAddress: "12 ถนนสุขใจ กรุงเทพฯ", taxId: "0-1055-12345-67-8" })).status).toBe(200);
    expect((await call("POST", `/api/s/close-bill/${part.bill.id}`, { method: "cash" })).status).toBe(200);
    expect((await call("GET", `/api/s/receipt/${part.bill.id}`)).json).toMatchObject({ address: "12 ถนนสุขใจ กรุงเทพฯ", taxId: "0105512345678", total: 2000 });
    expect((await call("GET", "/api/s/tables")).json.tables.some((x: any) => x.kind === "split")).toBe(false);
    const r = (await call("GET", `/api/s/report?from=2000-01-01&to=2999-01-01`)).json;
    expect(r.open).toContain(t.name);
    expect(r.shop).toBe("ร้านใหม่");
    // the backup carries the new tables too
    const backup = (await call("GET", "/api/s/backup")).json;
    expect(backup.version).toBe(3);
    expect(backup.data.log.length).toBeGreaterThan(3);
    expect(backup.data.staff).toEqual([]);
  });
}
