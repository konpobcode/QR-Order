// The database: one set of queries for both choices.
//   sqlite   -> a file in the data folder (the shop's own PC)
//   postgres -> Supabase (or any Postgres) through its connection string
import { SQL } from "bun";

export type DbKind = "sqlite" | "postgres";
export type Db = { sql: SQL; kind: DbKind; where: string };

export async function openDb(kind: DbKind, target: string): Promise<Db> {
  const sql =
    kind === "sqlite"
      ? new SQL(target === ":memory:" ? "sqlite://:memory:" : `sqlite://${target}`)
      : // prepare: false -> works through Supabase's connection pooler
        new SQL(target, { prepare: false, max: 5 });
  const db: Db = { sql, kind, where: kind === "sqlite" ? target : hideSecret(target) };
  await migrate(db);
  return db;
}

/** postgres://user:secret@host/db -> postgres://user:***@host/db (for showing on screen) */
export function hideSecret(url: string): string {
  return url.replace(/(:\/\/[^:/@]+):[^@]*@/, "$1:***@");
}

async function migrate({ sql, kind }: Db) {
  const id = kind === "sqlite" ? "integer primary key autoincrement" : "serial primary key";
  const ddl = [
    `create table if not exists settings (key text primary key, value text not null)`,
    `create table if not exists sessions (token text primary key, created_at text not null)`,
    `create table if not exists categories (id ${id}, name text not null, sort integer not null default 0)`,
    `create table if not exists items (
       id ${id}, category_id integer not null, name text not null, detail text not null default '',
       price integer not null, image text, available integer not null default 1,
       sort integer not null default 0, deleted integer not null default 0)`,
    `create table if not exists tables (id ${id}, name text not null, token text not null unique, sort integer not null default 0)`,
    `create table if not exists bills (
       id ${id}, table_id integer not null, table_name text not null, opened_at text not null,
       closed_at text, pay_method text, total integer)`,
    `create table if not exists orders (id ${id}, bill_id integer not null, table_id integer not null, created_at text not null, source text not null default 'customer')`,
    `create table if not exists order_items (
       id ${id}, order_id integer not null, bill_id integer not null, item_id integer not null,
       name text not null, price integer not null, qty integer not null, note text not null default '',
       status text not null default 'new')`,
    `create table if not exists calls (id ${id}, table_id integer not null, table_name text not null, created_at text not null, done integer not null default 0)`,
    `create table if not exists staff (id ${id}, name text not null, hash text not null, active integer not null default 1)`,
    `create table if not exists log (id ${id}, at text not null, who text not null, what text not null, detail text not null default '')`,
    `create index if not exists order_items_bill on order_items (bill_id)`,
    `create index if not exists bills_open on bills (table_id, closed_at)`,
  ];
  for (const q of ddl) await sql.unsafe(q);

  // columns added after 0.1.0 (a database made by an older copy gets them here)
  const add = async (table: string, column: string, type: string) => {
    if (kind === "postgres") return void (await sql.unsafe(`alter table ${table} add column if not exists ${column} ${type}`));
    const have: any[] = await sql.unsafe(`pragma table_info(${table})`);
    if (!have.some((c) => c.name === column)) await sql.unsafe(`alter table ${table} add column ${column} ${type}`);
  };
  await add("sessions", "role", "text not null default 'owner'"); // owner | staff
  await add("items", "options", "text not null default '[]'"); // [{ name, price }] extras the customer may tick
  await add("order_items", "opts", "text not null default ''"); // the extras that were ticked, as text
  await add("tables", "kind", "text not null default 'table'"); // table | takeaway
  await add("tables", "open", "integer not null default 0"); // opened by staff (only used when the shop turns that rule on)
  await add("bills", "discount", "integer not null default 0");
  await add("bills", "subtotal", "integer");
  await add("bills", "service", "integer");
  await add("bills", "vat", "integer");
  // added in 0.3.0
  await add("sessions", "staff_id", "integer not null default 0");
  await add("sessions", "name", "text not null default ''");
  await add("items", "name_en", "text not null default ''");
  await add("categories", "name_en", "text not null default ''");
  await add("categories", "station", "text not null default 'kitchen'"); // kitchen | bar: which screen its dishes go to
  await add("order_items", "station", "text not null default 'kitchen'");
  // 0.2.0 had one shared staff password: it becomes the first staff account
  const old = (await sql`select value from settings where key = 'staffHash'`)[0]?.value;
  if (old) {
    await sql`insert into staff (name, hash) values (${"พนักงาน"}, ${old})`;
    await sql`delete from settings where key = 'staffHash'`;
    await sql`delete from sessions where role = 'staff'`;
  }
}

/** everything in the shop as one JSON text (download, daily copy, moving between SQLite and Supabase) */
export async function makeBackup({ sql }: Db): Promise<string> {
  const data: Record<string, any[]> = {};
  for (const t of TABLES) data[t] = await sql.unsafe(`select * from ${t}`);
  return JSON.stringify({ app: "qr-order", version: 3, at: new Date().toISOString(), data });
}

export const TABLES = ["settings", "categories", "items", "tables", "bills", "orders", "order_items", "calls", "staff", "log"] as const;

/** after rows were put in with their old ids (restore), Postgres' counters must move past them */
export async function fixSequences({ sql, kind }: Db) {
  if (kind !== "postgres") return;
  for (const t of TABLES) {
    if (t === "settings") continue;
    await sql.unsafe(`select setval(pg_get_serial_sequence('${t}', 'id'), coalesce((select max(id) from ${t}), 0) + 1, false)`);
  }
}

export async function getSettings({ sql }: Db): Promise<Record<string, string>> {
  const rows = await sql`select key, value from settings`;
  return Object.fromEntries(rows.map((r: any) => [r.key, r.value]));
}

export async function setSetting({ sql }: Db, key: string, value: string) {
  await sql`delete from settings where key = ${key}`;
  await sql`insert into settings (key, value) values (${key}, ${value})`;
}
