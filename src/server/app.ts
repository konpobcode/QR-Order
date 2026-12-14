// The web server: pages + API. One app for both ways of running it (shop Wi-Fi or online).
import { Elysia } from "elysia";
import QRCode from "qrcode";
import { join } from "node:path";
import { networkInterfaces } from "node:os";
import { type Db, TABLES, fixSequences, getSettings, makeBackup, setSetting } from "./db";
import { promptpayPayload } from "./promptpay";

export type AppOptions = {
  db: Db;
  port: number;
  /** env PUBLIC_URL: the address customers reach when the program runs on an online host */
  publicUrl?: string;
  /** env SETUP_CODE: asked on the first-time setup page (so a stranger cannot claim an online copy) */
  setupCode?: string;
  /** called when the owner saves another database choice (main.ts writes config.json) */
  saveDbChoice?: (kind: "sqlite" | "postgres", url: string) => Promise<string>;
  dbConfigLocked?: boolean;
};

const WEB = join(import.meta.dir, "..", "web");
const STATUS = ["new", "cooking", "done", "served", "cancel"];
const now = () => new Date().toISOString();
const token = (n = 16) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const int = (v: unknown) => Number(v ?? 0);
const bad = (set: any, code: number, error: string) => ((set.status = code), { error });
const percent = (v: unknown) => Math.min(100, Math.max(0, Number(v) || 0));
type Opt = { name: string; price: number; en?: string; group?: string };
const parseOpts = (text: unknown): Opt[] => {
  try {
    const v = JSON.parse(String(text || "[]"));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** what a staff login may do; everything else under /api/s is for the owner only */
const STAFF_OK = [
  /^GET \/api\/s\/(events|kitchen|tables|menu)$/,
  /^GET \/api\/s\/(bill|receipt|ticket)\/\d+$/,
  /^POST \/api\/s\/(order-item|order)\/\d+\/status$/,
  /^POST \/api\/s\/call\/\d+\/done$/,
  /^POST \/api\/s\/bill\/\d+\/order$/,
  /^POST \/api\/s\/(close-bill|open-table|move-bill|split-bill)\/\d+$/,
  /^POST \/api\/s\/takeaway$/,
  /^PUT \/api\/s\/item\/\d+$/, // only the "sold out" switch (checked in the handler)
];

/** this PC's addresses on the shop network (for the QR codes of the Wi-Fi way) */
export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) out.push(a.address);
  }
  // home/shop routers first
  return out.sort((a, b) => Number(b.startsWith("192.168.")) - Number(a.startsWith("192.168.")));
}

export function createApp(o: AppOptions) {
  const { db } = o;
  const { sql } = db;

  // ---- live updates: every open page gets a ping when something changes, then reloads its data
  const listeners = new Set<ReadableStreamDefaultController>();
  const enc = new TextEncoder();
  const ping = (what = "change") => {
    for (const c of listeners) {
      try {
        c.enqueue(enc.encode(`data: ${what}\n\n`));
      } catch {
        listeners.delete(c);
      }
    }
  };
  const beat = setInterval(() => ping("beat"), 20000);
  const events = () => {
    let me: ReadableStreamDefaultController;
    const stream = new ReadableStream({
      start(c) {
        me = c;
        listeners.add(c);
        c.enqueue(enc.encode("data: hello\n\n"));
      },
      cancel() {
        listeners.delete(me);
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" } });
  };

  // ---- small helpers
  const settings = () => getSettings(db);
  const baseUrl = async () => {
    const s = await settings();
    const fixed = (s.publicUrl || o.publicUrl || "").replace(/\/+$/, "");
    if (fixed) return fixed;
    return `http://${lanAddresses()[0] ?? "localhost"}:${o.port}`;
  };
  const cookieOf = (request: Request) => /(?:^|;\s*)qro=([a-f0-9]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  /** who is logged in: { role: "owner" | "staff", name } or null */
  const whoIs = async (request: Request): Promise<{ role: string; name: string } | null> => {
    const t = cookieOf(request);
    if (!t) return null;
    const row = (await sql`select role, name from sessions where token = ${t}`)[0];
    return row ? { role: row.role, name: row.role === "owner" ? "เจ้าของร้าน" : row.name || "พนักงาน" } : null;
  };
  const roleOf = async (request: Request) => (await whoIs(request))?.role ?? null;
  /** the shop's diary: who gave a discount, cancelled a dish, took the money ... (the owner reads it in the report tab) */
  const note = async (request: Request, what: string, detail = "") => {
    const who = (await whoIs(request))?.name ?? "?";
    await sql`insert into log (at, who, what, detail) values (${now()}, ${who}, ${what}, ${detail.slice(0, 300)})`;
  };
  const https = (request: Request) => request.headers.get("x-forwarded-proto") === "https" || request.url.startsWith("https:");
  const page = (name: string) => () => new Response(Bun.file(join(WEB, name)), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
  const qrSvg = (text: string) => QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" });

  const openBill = async (tableId: number) => (await sql`select * from bills where table_id = ${tableId} and closed_at is null order by id desc limit 1`)[0];
  const billItems = (billId: number) => sql`select id, order_id, item_id, name, opts, price, qty, note, status from order_items where bill_id = ${billId} order by id`;
  const totalOf = (items: any[]) => items.filter((i) => i.status !== "cancel").reduce((s, i) => s + i.price * i.qty, 0);
  /** food - discount, + service charge, + VAT (all in satang; the two rates are the shop's settings, 0 = not used) */
  const sumsOf = (subtotal: number, discount: unknown, s: Record<string, string>) => {
    const d = Math.min(Math.max(0, int(discount)), subtotal);
    const serviceRate = percent(s.serviceRate);
    const vatRate = percent(s.vatRate);
    const service = Math.round(((subtotal - d) * serviceRate) / 100);
    const vat = Math.round(((subtotal - d + service) * vatRate) / 100);
    return { subtotal, discount: d, service, vat, total: subtotal - d + service + vat, serviceRate, vatRate };
  };
  const tableByToken = async (t: string) => (await sql`select id, name, kind, open from tables where token = ${t}`)[0];
  /** with the "staff opens the table first" rule on, a table takes orders only after staff opened it */
  const canOrder = async (table: any, s: Record<string, string>) => s.requireOpen !== "1" || !!table.open || !!(await openBill(table.id));

  /** puts an order on the table's open bill (opens one if the table has none) */
  async function placeOrder(table: any, lines: any, source: "customer" | "staff") {
    if (!Array.isArray(lines) || lines.length === 0 || lines.length > 60) throw new Error("ไม่มีรายการอาหาร");
    const ids = [...new Set(lines.map((l: any) => int(l.id)))];
    const menu: any[] = await sql`select i.id, i.name, i.price, i.available, i.options, c.station from items i left join categories c on c.id = i.category_id where i.deleted = 0 and i.id in ${sql(ids)}`;
    const byId = new Map(menu.map((m) => [m.id, m]));
    const rows = lines.map((l: any) => {
      const m = byId.get(int(l.id));
      const qty = Math.floor(int(l.qty));
      if (!m) throw new Error("มีเมนูที่ไม่อยู่ในร้านแล้ว กรุณาเลือกใหม่");
      if (!m.available) throw new Error(`"${m.name}" หมดแล้ว กรุณาเอาออกจากตะกร้า`);
      if (!(qty >= 1 && qty <= 99)) throw new Error("จำนวนไม่ถูกต้อง");
      // extras: the customer sends which ones (by position); names and prices are read from the menu, never from the phone
      const all = parseOpts(m.options);
      const picked = [...new Set((Array.isArray(l.opts) ? l.opts : []).map((n: any) => Math.floor(int(n))))].sort((a: any, b: any) => a - b).map((n: any) => all[n]);
      if (picked.some((o) => !o)) throw new Error(`ตัวเลือกของ "${m.name}" เปลี่ยนไปแล้ว กรุณาเลือกใหม่`);
      // options that share a group name are "choose exactly one" (pork / chicken / shrimp)
      for (const g of new Set(all.map((o) => o.group).filter(Boolean))) {
        const n = picked.filter((o) => o.group === g).length;
        if (n !== 1) throw new Error(n ? `"${m.name}": เลือก "${g}" ได้อย่างเดียว` : `"${m.name}": กรุณาเลือก "${g}"`);
      }
      return { item_id: m.id, station: m.station === "bar" ? "bar" : "kitchen", name: m.name, opts: picked.map((o) => o.name).join(", "), price: m.price + picked.reduce((s, o) => s + o.price, 0), qty, note: String(l.note ?? "").slice(0, 200) };
    });
    let orderId = 0;
    await sql.begin(async (tx) => {
      let bill = (await tx`select id from bills where table_id = ${table.id} and closed_at is null order by id desc limit 1`)[0];
      if (!bill) bill = (await tx`insert into bills (table_id, table_name, opened_at) values (${table.id}, ${table.name}, ${now()}) returning id`)[0];
      const order = (await tx`insert into orders (bill_id, table_id, created_at, source) values (${bill.id}, ${table.id}, ${now()}, ${source}) returning id`)[0];
      orderId = order.id;
      await tx`insert into order_items ${tx(rows.map((r) => ({ ...r, order_id: order.id, bill_id: bill.id })))}`;
    });
    ping("order");
    return orderId;
  }

  /** a staff password must be long enough and open exactly one account */
  const staffPasswordProblem = async (pw: string, exceptId = 0) => {
    if (pw.length < 4) return "รหัสพนักงานต้องยาวอย่างน้อย 4 ตัว";
    if (await Bun.password.verify(pw, (await settings()).passwordHash)) return "รหัสพนักงานต้องไม่เหมือนรหัสเจ้าของร้าน";
    for (const st of (await sql`select id, hash from staff`) as any[]) if (st.id !== exceptId && (await Bun.password.verify(pw, st.hash))) return "รหัสนี้มีพนักงานคนอื่นใช้อยู่ ตั้งรหัสอื่น";
    return "";
  };

  const lastOrderAt = new Map<number, number>();
  const loginFails = { n: 0, until: 0 };

  const app = new Elysia()
    // ---------------------------------------------------------------- pages
    .get("/", ({ redirect }) => redirect("/admin"))
    .get("/admin", page("admin.html"))
    .get("/kitchen", page("kitchen.html"))
    .get("/t/:token", page("customer.html"))
    .get("/print/qr", page("print-qr.html"))
    .get("/print/receipt/:id", page("receipt.html"))
    .get("/print/ticket/:id", page("ticket.html"))
    .get("/print/day", page("day.html"))
    .get("/assets/:file", ({ params, set }) => {
      if (!/^[\w.-]+\.(css|js|svg|png|jpg|woff2|html|mp3)$/.test(params.file)) return bad(set, 404, "not found");
      return new Response(Bun.file(join(WEB, "assets", params.file)), { headers: { "cache-control": "no-cache" } });
    })
    .get("/api/health", () => ({ ok: true, app: "qr-order", db: db.kind }))

    // ---------------------------------------------------------------- customer (no login: the table's secret link)
    .get("/api/t/:token", async ({ params, set }) => {
      const table = await tableByToken(params.token);
      if (!table) return bad(set, 404, "ไม่พบโต๊ะนี้ กรุณาสแกน QR บนโต๊ะอีกครั้ง หรือเรียกพนักงาน");
      const s = await settings();
      const categories = await sql`select id, name, name_en from categories order by sort, id`;
      const items: any[] = await sql`select id, category_id, name, name_en, detail, price, available, options, case when image is null then 0 else 1 end as has_image from items where deleted = 0 order by sort, id`;
      const bill = await openBill(table.id);
      const ordered = bill ? await billItems(bill.id) : [];
      return {
        shop: s.shopName ?? "",
        table: { id: table.id, name: table.name },
        closed: !(await canOrder(table, s)),
        categories,
        items: items.map((i) => ({ ...i, options: parseOpts(i.options) })),
        ordered,
        ...sumsOf(totalOf(ordered), bill?.discount, s),
      };
    })
    .post("/api/t/:token/order", async ({ params, body, set }) => {
      const table = await tableByToken(params.token);
      if (!table) return bad(set, 404, "ไม่พบโต๊ะนี้");
      if (!(await canOrder(table, await settings()))) return bad(set, 403, "โต๊ะนี้ยังไม่เปิด กรุณาแจ้งพนักงานให้เปิดโต๊ะก่อน");
      if (Date.now() - (lastOrderAt.get(table.id) ?? 0) < 2000) return bad(set, 429, "กดสั่งเร็วเกินไป รอสักครู่แล้วลองใหม่");
      try {
        const id = await placeOrder(table, (body as any)?.items, "customer");
        lastOrderAt.set(table.id, Date.now());
        return { ok: true, orderId: id };
      } catch (e: any) {
        return bad(set, 400, e.message);
      }
    })
    .post("/api/t/:token/call", async ({ params, set }) => {
      const table = await tableByToken(params.token);
      if (!table) return bad(set, 404, "ไม่พบโต๊ะนี้");
      if (!(await canOrder(table, await settings()))) return bad(set, 403, "โต๊ะนี้ยังไม่เปิด กรุณาแจ้งพนักงานที่ร้าน");
      const open = await sql`select id from calls where table_id = ${table.id} and done = 0`;
      if (open.length === 0) await sql`insert into calls (table_id, table_name, created_at) values (${table.id}, ${table.name}, ${now()})`;
      ping("call");
      return { ok: true };
    })
    .get("/api/t/:token/events", events)
    .get("/api/img/:id", async ({ params, set, request }) => {
      const row = (await sql`select image from items where id = ${int(params.id)}`)[0];
      const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(row?.image ?? "");
      if (!m) return bad(set, 404, "no image");
      // the phone keeps the picture, and asks again only to learn whether it changed
      const etag = `"${Bun.hash(m[2]).toString(36)}"`;
      if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { etag } });
      return new Response(Buffer.from(m[2], "base64"), { headers: { "content-type": m[1], "cache-control": "no-cache", etag } });
    })

    // ---------------------------------------------------------------- first-time setup + login
    .get("/api/state", async ({ request }) => {
      const s = await settings();
      const me = await whoIs(request);
      const role = me?.role ?? null;
      return { setup: !!s.passwordHash, loggedIn: !!role, role, name: me?.name ?? "", shop: s.shopName ?? "", needCode: !!o.setupCode && !s.passwordHash };
    })
    .post("/api/setup", async ({ body, set }) => {
      const b = body as any;
      if ((await settings()).passwordHash) return bad(set, 400, "ตั้งค่าครั้งแรกไปแล้ว");
      if (o.setupCode && String(b?.code ?? "") !== o.setupCode) return bad(set, 403, "รหัสตั้งค่า (SETUP_CODE) ไม่ถูกต้อง");
      const shop = String(b?.shop ?? "").trim().slice(0, 80);
      const password = String(b?.password ?? "");
      const count = Math.floor(int(b?.tables));
      if (!shop) return bad(set, 400, "กรุณาใส่ชื่อร้าน");
      if (password.length < 6) return bad(set, 400, "รหัสผ่านต้องยาวอย่างน้อย 6 ตัว");
      if (!(count >= 1 && count <= 200)) return bad(set, 400, "จำนวนโต๊ะต้องอยู่ระหว่าง 1 ถึง 200");
      // the terms of use (no warranty, no liability) are shown on the setup screen; setup does not go through without the tick
      if (b?.accept !== true) return bad(set, 400, "กรุณาอ่านข้อตกลงการใช้งาน แล้วติ๊กยอมรับก่อน");
      await setSetting(db, "termsAcceptedAt", new Date().toISOString());
      await setSetting(db, "shopName", shop);
      await setSetting(db, "passwordHash", await Bun.password.hash(password));
      await sql`insert into tables ${sql(Array.from({ length: count }, (_, i) => ({ name: `โต๊ะ ${i + 1}`, token: token(8), sort: i + 1 })))}`;
      return { ok: true };
    })
    .post("/api/login", async ({ body, set, request }) => {
      if (Date.now() < loginFails.until) return bad(set, 429, "ใส่รหัสผิดหลายครั้ง รอ 1 นาทีแล้วลองใหม่");
      const s = await settings();
      const given = String((body as any)?.password ?? "");
      // the owner's password opens everything; each employee has their own, which opens the kitchen, tables and bills only
      let me: { role: string; id: number; name: string } | null = null;
      if (s.passwordHash && (await Bun.password.verify(given, s.passwordHash))) me = { role: "owner", id: 0, name: "" };
      else for (const st of (await sql`select id, name, hash from staff where active = 1 order by id`) as any[]) if (await Bun.password.verify(given, st.hash)) me = { role: "staff", id: st.id, name: st.name };
      if (!me) {
        if (++loginFails.n >= 5) (loginFails.until = Date.now() + 60000), (loginFails.n = 0);
        return bad(set, 401, "รหัสผ่านไม่ถูกต้อง");
      }
      loginFails.n = 0;
      const t = token(24);
      // a login lasts 30 days; older ones (and the diary past 90 days) are cleared here
      await sql`delete from sessions where created_at < ${new Date(Date.now() - 30 * 864e5).toISOString()}`;
      await sql`delete from log where at < ${new Date(Date.now() - 90 * 864e5).toISOString()}`;
      await sql`insert into sessions (token, created_at, role, staff_id, name) values (${t}, ${now()}, ${me.role}, ${me.id}, ${me.name})`;
      set.headers["set-cookie"] = `qro=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${https(request) ? "; Secure" : ""}`;
      return { ok: true, role: me.role, name: me.name };
    })
    .post("/api/logout", async ({ request, set }) => {
      const t = cookieOf(request);
      if (t) await sql`delete from sessions where token = ${t}`;
      set.headers["set-cookie"] = "qro=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
      return { ok: true };
    })

    // ---------------------------------------------------------------- the shop's side (login needed)
    .group("/api/s", (s) =>
      s
        .onBeforeHandle(async ({ request, set }) => {
          const role = await roleOf(request);
          if (!role) return bad(set, 401, "กรุณาเข้าสู่ระบบ");
          if (role !== "owner" && !STAFF_OK.some((r) => r.test(`${request.method} ${new URL(request.url).pathname}`))) return bad(set, 403, "ส่วนนี้สำหรับเจ้าของร้านเท่านั้น");
        })
        .get("/events", events)

        // kitchen screen: every dish not served yet, oldest first, and the tables calling for staff
        .get("/kitchen", async () => {
          const rows = await sql`
            select oi.id, oi.order_id, oi.name, oi.opts, oi.qty, oi.note, oi.status, oi.station, o.created_at, o.source, b.table_name
            from order_items oi join orders o on o.id = oi.order_id join bills b on b.id = oi.bill_id
            where b.closed_at is null and oi.status in ('new', 'cooking', 'done') order by oi.id`;
          const calls = await sql`select id, table_name, created_at from calls where done = 0 order by id`;
          return { items: rows, calls };
        })
        .post("/order-item/:id/status", async ({ params, body, set, request }) => {
          const status = String((body as any)?.status);
          if (!STATUS.includes(status)) return bad(set, 400, "สถานะไม่ถูกต้อง");
          await sql`update order_items set status = ${status} where id = ${int(params.id)}`;
          if (status === "cancel") {
            const r = (await sql`select oi.name, oi.qty, oi.price, b.table_name from order_items oi join bills b on b.id = oi.bill_id where oi.id = ${int(params.id)}`)[0];
            if (r) await note(request, "ยกเลิกรายการ", `${r.table_name}: ${r.qty}x ${r.name} (${(r.price * r.qty) / 100} บาท)`);
          }
          ping();
          return { ok: true };
        })
        .post("/order/:id/status", async ({ params, body, set }) => {
          const status = String((body as any)?.status);
          if (!STATUS.includes(status)) return bad(set, 400, "สถานะไม่ถูกต้อง");
          await sql`update order_items set status = ${status} where order_id = ${int(params.id)} and status <> 'cancel'`;
          ping();
          return { ok: true };
        })
        .post("/call/:id/done", async ({ params }) => {
          await sql`update calls set done = 1 where id = ${int(params.id)}`;
          ping();
          return { ok: true };
        })

        // menu
        .get("/menu", async () => ({
          categories: await sql`select id, name, name_en, station, sort from categories order by sort, id`,
          items: ((await sql`select id, category_id, name, name_en, detail, price, available, options, sort, case when image is null then 0 else 1 end as has_image from items where deleted = 0 order by sort, id`) as any[]).map((i) => ({ ...i, options: parseOpts(i.options) })),
        }))
        .post("/category", async ({ body, set }) => {
          const name = String((body as any)?.name ?? "").trim().slice(0, 60);
          if (!name) return bad(set, 400, "กรุณาใส่ชื่อหมวด");
          const sort = int((await sql`select cast(coalesce(max(sort), 0) as integer) as m from categories`)[0].m) + 1;
          const row = (await sql`insert into categories (name, sort) values (${name}, ${sort}) returning id`)[0];
          ping();
          return { id: row.id };
        })
        .put("/category/:id", async ({ params, body, set }) => {
          const b = body as any;
          const id = int(params.id);
          if (b && "name" in b) {
            const name = String(b.name ?? "").trim().slice(0, 60);
            if (!name) return bad(set, 400, "กรุณาใส่ชื่อหมวด");
            await sql`update categories set name = ${name} where id = ${id}`;
          }
          if (b && "name_en" in b) await sql`update categories set name_en = ${String(b.name_en ?? "").trim().slice(0, 60)} where id = ${id}`;
          // which screen this category's dishes go to (orders already placed keep theirs)
          if (b?.station === "kitchen" || b?.station === "bar") await sql`update categories set station = ${b.station} where id = ${id}`;
          ping();
          return { ok: true };
        })
        .delete("/category/:id", async ({ params, set }) => {
          const n = int((await sql`select cast(count(*) as integer) as n from items where deleted = 0 and category_id = ${int(params.id)}`)[0].n);
          if (n > 0) return bad(set, 400, `หมวดนี้ยังมีเมนู ${n} รายการ ลบหรือย้ายเมนูก่อน`);
          await sql`delete from categories where id = ${int(params.id)}`;
          ping();
          return { ok: true };
        })
        .post("/item", async ({ body, set }) => {
          const v = itemFrom(body);
          if (typeof v === "string") return bad(set, 400, v);
          const sort = int((await sql`select cast(coalesce(max(sort), 0) as integer) as m from items`)[0].m) + 1;
          const row = (await sql`insert into items ${sql({ ...v, sort })} returning id`)[0];
          ping();
          return { id: row.id };
        })
        .put("/item/:id", async ({ params, body, set, request }) => {
          const b = body as any;
          const id = int(params.id);
          if (b && Object.keys(b).length === 1 && "available" in b) {
            await sql`update items set available = ${b.available ? 1 : 0} where id = ${id}`;
          } else {
            if ((await roleOf(request)) !== "owner") return bad(set, 403, "แก้เมนูได้เฉพาะเจ้าของร้าน");
            const v = itemFrom(b);
            if (typeof v === "string") return bad(set, 400, v);
            await sql`update items set category_id = ${v.category_id}, name = ${v.name}, name_en = ${v.name_en}, detail = ${v.detail}, price = ${v.price}, available = ${v.available}, options = ${v.options} where id = ${id}`;
            if (b.image !== undefined) await sql`update items set image = ${v.image} where id = ${id}`;
          }
          ping();
          return { ok: true };
        })
        .delete("/item/:id", async ({ params }) => {
          await sql`update items set deleted = 1 where id = ${int(params.id)}`;
          ping();
          return { ok: true };
        })

        // tables + QR
        .get("/tables", async () => {
          const s = await settings();
          const tables: any[] = await sql`select id, name, token, sort, kind, open from tables order by sort, id`;
          const open: any[] = await sql`
            select b.table_id, b.id as bill_id, b.opened_at, b.discount,
                   cast(coalesce(sum(case when oi.status <> 'cancel' then oi.price * oi.qty else 0 end), 0) as integer) as subtotal,
                   cast(coalesce(sum(case when oi.status in ('new', 'cooking', 'done') then 1 else 0 end), 0) as integer) as waiting
            from bills b left join order_items oi on oi.bill_id = b.id where b.closed_at is null group by b.table_id, b.id, b.opened_at, b.discount`;
          const byTable = new Map(open.map((r) => [r.table_id, { ...r, total: sumsOf(int(r.subtotal), r.discount, s).total }]));
          return { requireOpen: s.requireOpen === "1", tables: tables.map((t) => ({ ...t, bill: byTable.get(t.id) ?? null })) };
        })
        // staff opens / closes a table for ordering (only matters when the shop turned that rule on)
        .post("/open-table/:id", async ({ params, body }) => {
          await sql`update tables set open = ${(body as any)?.open === false ? 0 : 1} where id = ${int(params.id)}`;
          ping();
          return { ok: true };
        })
        // a take-away order gets its own short-lived "table" (it goes away when its bill is closed)
        .post("/takeaway", async () => {
          const n = int((await settings()).takeawaySeq) + 1;
          await setSetting(db, "takeawaySeq", String(n));
          const row = (await sql`insert into tables (name, token, sort, kind, open) values (${`กลับบ้าน ${n}`}, ${token(8)}, ${100000 + n}, 'takeaway', 1) returning id`)[0];
          ping();
          return { id: row.id, name: `กลับบ้าน ${n}` };
        })
        // the customers changed seats, or two tables pay together
        .post("/move-bill/:tableId", async ({ params, body, set, request }) => {
          const from = (await sql`select id, name, kind from tables where id = ${int(params.tableId)}`)[0];
          const to = (await sql`select id, name, kind from tables where id = ${int((body as any)?.to)}`)[0];
          if (!from || !to || from.id === to.id) return bad(set, 400, "เลือกโต๊ะปลายทาง");
          const bill = await openBill(from.id);
          if (!bill) return bad(set, 400, "โต๊ะนี้ไม่มีบิลให้ย้าย");
          const target = await openBill(to.id);
          await sql.begin(async (tx) => {
            if (target) {
              await tx`update order_items set bill_id = ${target.id} where bill_id = ${bill.id}`;
              await tx`update orders set bill_id = ${target.id}, table_id = ${to.id} where bill_id = ${bill.id}`;
              await tx`update bills set discount = ${int(target.discount) + int(bill.discount)} where id = ${target.id}`;
              await tx`delete from bills where id = ${bill.id}`;
            } else {
              await tx`update bills set table_id = ${to.id}, table_name = ${to.name} where id = ${bill.id}`;
              await tx`update orders set table_id = ${to.id} where bill_id = ${bill.id}`;
            }
            await tx`update calls set table_id = ${to.id}, table_name = ${to.name} where table_id = ${from.id} and done = 0`;
            await tx`update tables set open = 1 where id = ${to.id}`;
            if (from.kind !== "table") await tx`delete from tables where id = ${from.id}`;
            else await tx`update tables set open = 0 where id = ${from.id}`;
          });
          await note(request, target ? "รวมบิล" : "ย้ายโต๊ะ", `${from.name} → ${to.name}`);
          ping();
          return { ok: true, merged: !!target };
        })
        .post("/table", async ({ body, set }) => {
          const name = String((body as any)?.name ?? "").trim().slice(0, 40);
          if (!name) return bad(set, 400, "กรุณาใส่ชื่อโต๊ะ");
          const sort = int((await sql`select cast(coalesce(max(sort), 0) as integer) as m from tables`)[0].m) + 1;
          const row = (await sql`insert into tables (name, token, sort) values (${name}, ${token(8)}, ${sort}) returning id`)[0];
          return { id: row.id };
        })
        .put("/table/:id", async ({ params, body, set }) => {
          const b = body as any;
          const id = int(params.id);
          if (b?.newQr) {
            // a new secret link: the old printed QR stops working
            await sql`update tables set token = ${token(8)} where id = ${id}`;
            return { ok: true };
          }
          const name = String(b?.name ?? "").trim().slice(0, 40);
          if (!name) return bad(set, 400, "กรุณาใส่ชื่อโต๊ะ");
          await sql`update tables set name = ${name} where id = ${id}`;
          return { ok: true };
        })
        .delete("/table/:id", async ({ params, set }) => {
          if (await openBill(int(params.id))) return bad(set, 400, "โต๊ะนี้ยังมีบิลค้างอยู่ เช็กบิลก่อนลบ");
          await sql`delete from tables where id = ${int(params.id)}`;
          return { ok: true };
        })
        .get("/qr", async () => {
          const s = await settings();
          const base = await baseUrl();
          const tables: any[] = await sql`select id, name, token from tables where kind = 'table' order by sort, id`;
          const wifi = s.wifiName ? `WIFI:T:${s.wifiPassword ? "WPA" : "nopass"};S:${wifiEsc(s.wifiName)};P:${wifiEsc(s.wifiPassword ?? "")};;` : "";
          return {
            shop: s.shopName ?? "",
            base,
            wifiName: s.wifiName ?? "",
            wifiPassword: s.wifiPassword ?? "",
            wifiQr: wifi ? await qrSvg(wifi) : "",
            tables: await Promise.all(tables.map(async (t) => ({ id: t.id, name: t.name, url: `${base}/t/${t.token}`, qr: await qrSvg(`${base}/t/${t.token}`) }))),
          };
        })

        // bills
        .get("/bill/:tableId", async ({ params, set }) => {
          const table = (await sql`select id, name, token, kind, open from tables where id = ${int(params.tableId)}`)[0];
          if (!table) return bad(set, 404, "ไม่พบโต๊ะ");
          const bill = await openBill(table.id);
          const items = bill ? await billItems(bill.id) : [];
          const s = await settings();
          const sums = sumsOf(totalOf(items), bill?.discount, s);
          const pay = s.promptpay && sums.total > 0 ? await qrSvg(promptpayPayload(s.promptpay, sums.total / 100)) : "";
          return { table, bill: bill ?? null, items, ...sums, requireOpen: s.requireOpen === "1", promptpayQr: pay, promptpay: s.promptpay ?? "" };
        })
        .post("/bill/:tableId/order", async ({ params, body, set }) => {
          const table = (await sql`select id, name from tables where id = ${int(params.tableId)}`)[0];
          if (!table) return bad(set, 404, "ไม่พบโต๊ะ");
          try {
            return { ok: true, orderId: await placeOrder(table, (body as any)?.items, "staff") };
          } catch (e: any) {
            return bad(set, 400, e.message);
          }
        })
        // some of the table pay on their own: the chosen dishes go to a new bill (its own short-lived "table")
        .post("/split-bill/:id", async ({ params, body, set, request }) => {
          const bill = (await sql`select * from bills where id = ${int(params.id)}`)[0];
          if (!bill || bill.closed_at) return bad(set, 400, "บิลนี้ปิดไปแล้ว");
          const lines: any[] = (await billItems(bill.id)).filter((i: any) => i.status !== "cancel");
          const want = new Map<number, number>();
          for (const w of Array.isArray((body as any)?.items) ? (body as any).items : []) {
            const line = lines.find((l) => l.id === int(w?.id));
            const qty = Math.floor(int(w?.qty));
            if (!line || !(qty >= 1 && qty <= line.qty)) return bad(set, 400, "รายการที่เลือกไม่ถูกต้อง ลองใหม่อีกครั้ง");
            want.set(line.id, qty);
          }
          if (!want.size) return bad(set, 400, "เลือกรายการที่จะแยกจ่ายก่อน");
          if (lines.every((l) => want.get(l.id) === l.qty)) return bad(set, 400, "ต้องเหลืออย่างน้อย 1 รายการในบิลเดิม");
          const n = int((await settings()).splitSeq) + 1;
          await setSetting(db, "splitSeq", String(n));
          const name = `${bill.table_name} (แยก ${n})`.slice(0, 40);
          let tableId = 0;
          await sql.begin(async (tx) => {
            const t = (await tx`insert into tables (name, token, sort, kind, open) values (${name}, ${token(8)}, ${200000 + n}, 'split', 1) returning id`)[0];
            tableId = t.id;
            const nb = (await tx`insert into bills (table_id, table_name, opened_at) values (${t.id}, ${name}, ${now()}) returning id`)[0];
            for (const [id, qty] of want) {
              const l = lines.find((x) => x.id === id);
              if (qty === l.qty) await tx`update order_items set bill_id = ${nb.id} where id = ${id}`;
              else {
                await tx`update order_items set qty = ${l.qty - qty} where id = ${id}`;
                const full = (await tx`select * from order_items where id = ${id}`)[0];
                const { id: _, ...copy } = full;
                await tx`insert into order_items ${tx({ ...copy, qty, bill_id: nb.id })}`;
              }
            }
          });
          await note(request, "แยกบิล", `${bill.table_name} → ${name}`);
          ping();
          return { ok: true, tableId, name };
        })
        .post("/bill-discount/:id", async ({ params, body, set, request }) => {
          const discount = Math.round(Number((body as any)?.discount) * 100);
          if (!(discount >= 0 && discount <= 100_000_000)) return bad(set, 400, "ส่วนลดไม่ถูกต้อง");
          const bill = (await sql`select id, closed_at, table_name from bills where id = ${int(params.id)}`)[0];
          if (!bill || bill.closed_at) return bad(set, 400, "บิลนี้ปิดไปแล้ว");
          await sql`update bills set discount = ${discount} where id = ${bill.id}`;
          await note(request, "ให้ส่วนลด", `${bill.table_name}: ${discount / 100} บาท`);
          ping();
          return { ok: true };
        })
        .post("/close-bill/:id", async ({ params, body, set, request }) => {
          const method = String((body as any)?.method);
          if (!["cash", "transfer"].includes(method)) return bad(set, 400, "เลือกวิธีรับเงิน");
          const id = int(params.id);
          const bill = (await sql`select id, table_id, table_name, closed_at, discount from bills where id = ${id}`)[0];
          if (!bill || bill.closed_at) return bad(set, 400, "บิลนี้ปิดไปแล้ว");
          const m = sumsOf(totalOf(await billItems(id)), bill.discount, await settings());
          await sql`update order_items set status = 'served' where bill_id = ${id} and status in ('new', 'cooking', 'done')`;
          await sql`update bills set closed_at = ${now()}, pay_method = ${method}, subtotal = ${m.subtotal}, discount = ${m.discount}, service = ${m.service}, vat = ${m.vat}, total = ${m.total} where id = ${id}`;
          await sql`update calls set done = 1 where table_id = ${bill.table_id}`;
          await sql`update tables set open = 0 where id = ${bill.table_id}`;
          await sql`delete from tables where id = ${bill.table_id} and kind <> 'table'`;
          await note(request, "รับเงิน ปิดบิล", `${bill.table_name}: ${m.total / 100} บาท (${method === "cash" ? "เงินสด" : "เงินโอน"})`);
          ping();
          return { ok: true, total: m.total };
        })
        .get("/receipt/:id", async ({ params, set }) => {
          const bill = (await sql`select * from bills where id = ${int(params.id)}`)[0];
          if (!bill) return bad(set, 404, "ไม่พบบิล");
          const items = (await billItems(bill.id)).filter((i: any) => i.status !== "cancel");
          const s = await settings();
          // a closed bill keeps the amounts it was paid with, even if the shop changes its rates later
          const sums = bill.closed_at && bill.subtotal != null ? { subtotal: bill.subtotal, discount: bill.discount, service: bill.service, vat: bill.vat, total: bill.total } : sumsOf(totalOf(items), bill.discount, s);
          return { shop: s.shopName ?? "", address: s.shopAddress ?? "", taxId: s.taxId ?? "", bill, items, ...sums };
        })
        // the slip for the kitchen: one order
        .get("/ticket/:id", async ({ params, set }) => {
          const order = (await sql`select o.id, o.created_at, o.source, b.table_name from orders o join bills b on b.id = o.bill_id where o.id = ${int(params.id)}`)[0];
          if (!order) return bad(set, 404, "ไม่พบออเดอร์");
          const items = await sql`select name, opts, qty, note, station from order_items where order_id = ${order.id} and status <> 'cancel' order by id`;
          return { shop: (await settings()).shopName ?? "", order, items };
        })

        // reports (closed bills; days are the shop's local days, from the browser's time zone offset)
        .get("/report", async ({ query }) => {
          const from = String(query.from ?? "");
          const to = String(query.to ?? "");
          const bills: any[] = await sql`select id, table_name, closed_at, pay_method, total, discount, service, vat from bills where closed_at is not null and closed_at >= ${from} and closed_at < ${to} order by closed_at desc`;
          const top: any[] =
            bills.length === 0
              ? []
              : await sql`
                select oi.name, cast(sum(oi.qty) as integer) as qty, cast(sum(oi.qty * oi.price) as integer) as amount
                from order_items oi join bills b on b.id = oi.bill_id
                where b.closed_at is not null and b.closed_at >= ${from} and b.closed_at < ${to} and oi.status <> 'cancel'
                group by oi.name order by 2 desc, 1 limit 30`;
          const sum = (m: string) => bills.filter((b) => b.pay_method === m).reduce((s, b) => s + int(b.total), 0);
          const add = (k: string) => bills.reduce((s, b) => s + int(b[k]), 0);
          const open: any[] = await sql`select table_name from bills where closed_at is null order by id`;
          return { shop: (await settings()).shopName ?? "", open: open.map((b) => b.table_name), bills, top, total: sum("cash") + sum("transfer"), cash: sum("cash"), transfer: sum("transfer"), discount: add("discount"), service: add("service"), vat: add("vat") };
        })

        // settings
        .get("/settings", async () => {
          const s = await settings();
          return {
            shopName: s.shopName ?? "",
            promptpay: s.promptpay ?? "",
            wifiName: s.wifiName ?? "",
            wifiPassword: s.wifiPassword ?? "",
            publicUrl: s.publicUrl ?? "",
            serviceRate: percent(s.serviceRate),
            vatRate: percent(s.vatRate),
            requireOpen: s.requireOpen === "1",
            shopAddress: s.shopAddress ?? "",
            taxId: s.taxId ?? "",
            envPublicUrl: o.publicUrl ?? "",
            base: await baseUrl(),
            lan: lanAddresses().map((a) => `http://${a}:${o.port}`),
            db: { kind: db.kind, where: db.where, locked: !!o.dbConfigLocked },
          };
        })
        .put("/settings", async ({ body, set }) => {
          const b = body as any;
          const shop = String(b?.shopName ?? "").trim().slice(0, 80);
          if (!shop) return bad(set, 400, "กรุณาใส่ชื่อร้าน");
          const pp = String(b?.promptpay ?? "").replace(/[\s-]/g, "");
          if (pp && !/^(\d{10}|\d{13})$/.test(pp)) return bad(set, 400, "พร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลขบัตรประชาชน 13 หลัก");
          const url = String(b?.publicUrl ?? "").trim().replace(/\/+$/, "");
          if (url && !/^https?:\/\/[^\s/]+/.test(url)) return bad(set, 400, "ที่อยู่ออนไลน์ต้องขึ้นต้นด้วย http:// หรือ https://");
          await setSetting(db, "shopName", shop);
          await setSetting(db, "promptpay", pp);
          await setSetting(db, "wifiName", String(b?.wifiName ?? "").trim().slice(0, 64));
          await setSetting(db, "wifiPassword", String(b?.wifiPassword ?? "").slice(0, 64));
          await setSetting(db, "publicUrl", url);
          if (b?.serviceRate !== undefined) await setSetting(db, "serviceRate", String(percent(b.serviceRate)));
          if (b?.vatRate !== undefined) await setSetting(db, "vatRate", String(percent(b.vatRate)));
          if (b?.requireOpen !== undefined) await setSetting(db, "requireOpen", b.requireOpen ? "1" : "");
          if (b?.shopAddress !== undefined) await setSetting(db, "shopAddress", String(b.shopAddress).trim().slice(0, 200));
          if (b?.taxId !== undefined) await setSetting(db, "taxId", String(b.taxId).replace(/[\s-]/g, "").slice(0, 20));
          ping();
          return { ok: true };
        })
        .post("/password", async ({ body, set }) => {
          const b = body as any;
          const s = await settings();
          if (!(await Bun.password.verify(String(b?.old ?? ""), s.passwordHash))) return bad(set, 400, "รหัสผ่านเดิมไม่ถูกต้อง");
          if (String(b?.new ?? "").length < 6) return bad(set, 400, "รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัว");
          await setSetting(db, "passwordHash", await Bun.password.hash(String(b.new)));
          return { ok: true };
        })
        // employees: each has a name and a password of their own (kitchen, tables and bills; no reports, settings or menu prices)
        .get("/staff", async () => ({ staff: await sql`select id, name, active from staff order by id` }))
        .post("/staff", async ({ body, set, request }) => {
          const name = String((body as any)?.name ?? "").trim().slice(0, 40);
          const wrong = name ? await staffPasswordProblem(String((body as any)?.password ?? "")) : "กรุณาใส่ชื่อพนักงาน";
          if (wrong) return bad(set, 400, wrong);
          const row = (await sql`insert into staff (name, hash) values (${name}, ${await Bun.password.hash(String((body as any).password))}) returning id`)[0];
          await note(request, "เพิ่มพนักงาน", name);
          return { id: row.id };
        })
        .put("/staff/:id", async ({ params, body, set }) => {
          const b = body as any;
          const id = int(params.id);
          if (b?.name !== undefined) {
            const name = String(b.name).trim().slice(0, 40);
            if (!name) return bad(set, 400, "กรุณาใส่ชื่อพนักงาน");
            await sql`update staff set name = ${name} where id = ${id}`;
            await sql`update sessions set name = ${name} where staff_id = ${id}`;
          }
          if (b?.password !== undefined) {
            const wrong = await staffPasswordProblem(String(b.password), id);
            if (wrong) return bad(set, 400, wrong);
            await sql`update staff set hash = ${await Bun.password.hash(String(b.password))} where id = ${id}`;
            await sql`delete from sessions where staff_id = ${id}`;
          }
          return { ok: true };
        })
        .delete("/staff/:id", async ({ params, request }) => {
          const st = (await sql`select name from staff where id = ${int(params.id)}`)[0];
          await sql`delete from staff where id = ${int(params.id)}`;
          await sql`delete from sessions where staff_id = ${int(params.id)} and role = 'staff'`;
          if (st) await note(request, "ลบพนักงาน", st.name);
          return { ok: true };
        })
        .get("/log", async () => ({ log: await sql`select at, who, what, detail from log order by id desc limit 200` }))
        // a phone was lost, or an employee left with the tablet still logged in
        .post("/logout-all", async ({ request }) => {
          await sql`delete from sessions where token <> ${cookieOf(request) ?? ""}`;
          return { ok: true };
        })
        .get("/backup", async () => {
          const body = await makeBackup(db);
          return new Response(body, { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="qr-order-backup-${now().slice(0, 10)}.json"` } });
        })
        .post("/restore", async ({ body, set }) => {
          const b = body as any;
          if (b?.app !== "qr-order" || !b?.data?.settings) return bad(set, 400, "ไฟล์นี้ไม่ใช่ไฟล์สำรองของ QR Order");
          await sql.begin(async (tx) => {
            for (const t of TABLES) {
              await tx.unsafe(`delete from ${t}`);
              const rows = b.data[t] ?? [];
              for (let i = 0; i < rows.length; i += 50) await tx`insert into ${tx(t)} ${tx(rows.slice(i, i + 50))}`;
            }
          });
          await fixSequences(db);
          await sql`delete from sessions`;
          ping();
          return { ok: true };
        })
        .post("/database", async ({ body, set }) => {
          const b = body as any;
          if (!o.saveDbChoice || o.dbConfigLocked) return bad(set, 400, "ฐานข้อมูลของเครื่องนี้กำหนดจากค่า DATABASE_URL ของโฮสต์ เปลี่ยนที่หน้าตั้งค่าของโฮสต์");
          try {
            return { ok: true, message: await o.saveDbChoice(b?.kind === "postgres" ? "postgres" : "sqlite", String(b?.url ?? "").trim()) };
          } catch (e: any) {
            return bad(set, 400, e.message);
          }
        }),
    )
    .onStop(() => clearInterval(beat));

  return app;
}

function wifiEsc(s: string) {
  return s.replace(/([\\;,:"])/g, "\\$1");
}

/** checks a menu item sent by the admin page; a string = what is wrong */
function itemFrom(b: any): string | { category_id: number; name: string; detail: string; price: number; image: string | null; available: number; options: string; name_en: string } {
  const name = String(b?.name ?? "").trim().slice(0, 80);
  const price = Math.round(Number(b?.price) * 100);
  const image = b?.image ? String(b.image) : null;
  if (!name) return "กรุณาใส่ชื่อเมนู";
  if (!(price >= 0 && price <= 10_000_000)) return "ราคาไม่ถูกต้อง";
  if (!int(b?.category_id)) return "กรุณาเลือกหมวด";
  if (image && (!/^data:image\/(jpeg|png|webp);base64,/.test(image) || image.length > 600_000)) return "รูปใหญ่เกินไป หรือไม่ใช่ไฟล์รูป";
  // extras the customer may tick, e.g. [{ name: "พิเศษ", price: 10 }] (price in baht, 0 = free)
  const options: Opt[] = [];
  for (const o of Array.isArray(b?.options) ? b.options.slice(0, 20) : []) {
    const n = String(o?.name ?? "").trim().slice(0, 40);
    const p = Math.round(Number(o?.price ?? 0) * 100);
    if (!n) continue;
    if (!(p >= 0 && p <= 1_000_000)) return `ราคาของตัวเลือก "${n}" ไม่ถูกต้อง`;
    const opt: Opt = { name: n, price: p };
    const en = String(o?.en ?? "").trim().slice(0, 40);
    const group = String(o?.group ?? "").trim().slice(0, 30); // same group name = the customer must choose exactly one of them
    if (en) opt.en = en;
    if (group) opt.group = group;
    options.push(opt);
  }
  for (const g of new Set(options.map((o) => o.group).filter(Boolean))) if (options.filter((o) => o.group === g).length < 2) return `กลุ่ม "${g}" ต้องมีอย่างน้อย 2 ตัวเลือก`;
  return { category_id: int(b.category_id), name, detail: String(b?.detail ?? "").trim().slice(0, 200), price, image, available: b?.available === false || b?.available === 0 ? 0 : 1, options: JSON.stringify(options), name_en: String(b?.name_en ?? "").trim().slice(0, 80) };
}
