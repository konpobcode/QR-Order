// Starts the program.
//   On the shop's PC:  data/config.json says which database (made on the first run: SQLite file in data/)
//   On an online host: DATABASE_URL (Supabase), PUBLIC_URL, PORT and SETUP_CODE come from the host's settings
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createApp, lanAddresses } from "./app";
import { openDb, hideSecret, getSettings, makeBackup, setSetting, type DbKind } from "./db";

const dataDir = resolve(process.env.DATA_DIR ?? join(import.meta.dir, "..", "..", "data"));
mkdirSync(dataDir, { recursive: true });
const configPath = join(dataDir, "config.json");
type Config = { db: DbKind; databaseUrl: string; port: number };
const config: Config = { db: "sqlite", databaseUrl: "", port: 3000, ...(existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {}) };
if (!existsSync(configPath)) writeFileSync(configPath, JSON.stringify(config, null, 2));

const envUrl = process.env.DATABASE_URL?.trim();
const kind: DbKind = envUrl ? "postgres" : config.db;
const target = envUrl || (kind === "postgres" ? config.databaseUrl : join(dataDir, "qr-order.sqlite"));
const port = Number(process.env.PORT ?? config.port) || 3000;

let db;
try {
  db = await openDb(kind, target);
} catch (e: any) {
  console.error(`\nเปิดฐานข้อมูลไม่ได้ (${kind}: ${kind === "postgres" ? hideSecret(target) : target})\n${e.message}\n`);
  console.error(`ถ้าต้องการกลับไปใช้ไฟล์ในเครื่อง (SQLite): แก้ "db" ใน ${configPath} เป็น "sqlite" แล้วเปิดใหม่`);
  process.exit(1);
}

// Forgot the password: put the new one in data/reset-password.txt (shop PC) or in RESET_PASSWORD (online host), then start again
const resetFile = join(dataDir, "reset-password.txt");
const newPassword = (existsSync(resetFile) ? readFileSync(resetFile, "utf8") : (process.env.RESET_PASSWORD ?? "")).trim();
if (newPassword.length >= 6 && (await getSettings(db)).passwordHash) {
  await setSetting(db, "passwordHash", await Bun.password.hash(newPassword));
  await db.sql`delete from sessions`;
  if (existsSync(resetFile)) rmSync(resetFile);
  console.log("\nตั้งรหัสผ่านใหม่แล้ว" + (process.env.RESET_PASSWORD ? " (ลบค่า RESET_PASSWORD ออกจากโฮสต์ได้เลย)" : " (ลบไฟล์ reset-password.txt ให้แล้ว)"));
} else if (newPassword) console.log("\nรหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัว ยังไม่ได้เปลี่ยนให้");

const app = createApp({
  db,
  port,
  // Render gives its address in RENDER_EXTERNAL_URL, so the QR codes are right without typing anything
  publicUrl: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL,
  setupCode: process.env.SETUP_CODE,
  dbConfigLocked: !!envUrl,
  // checks that the new database opens before config.json is changed; used after the next start
  async saveDbChoice(newKind, url) {
    if (newKind === "postgres") {
      if (!/^postgres(ql)?:\/\//.test(url)) throw new Error("Connection string ต้องขึ้นต้นด้วย postgresql://");
      const test = await openDb("postgres", url).catch((e) => {
        throw new Error("ต่อ Supabase ไม่ได้: " + e.message);
      });
      await test.sql.close();
    }
    writeFileSync(configPath, JSON.stringify({ ...config, db: newKind, databaseUrl: newKind === "postgres" ? url : "" }, null, 2));
    return "บันทึกแล้ว ปิดโปรแกรมแล้วเปิดใหม่เพื่อเริ่มใช้ฐานข้อมูลนี้";
  },
});

try {
  app.listen({ port, hostname: process.env.HOST ?? "0.0.0.0" });
} catch (e: any) {
  console.error(`\nเปิดโปรแกรมที่ช่อง (port) ${port} ไม่ได้: ${e.code === "EADDRINUSE" ? "มีโปรแกรมอื่นใช้ช่องนี้อยู่ หรือเปิด QR Order ซ้อนกันสองหน้าต่าง" : e.message}`);
  console.error(`ปิดหน้าต่าง QR Order อันเก่าก่อน หรือแก้เลข "port" ใน ${configPath} เป็นเลขอื่น เช่น 3001 แล้วเปิดใหม่ (ถ้าเปลี่ยนเลข ต้องพิมพ์ QR ใหม่)\n`);
  process.exit(1);
}

// A copy of everything, once a day, in data/backups (the 14 newest are kept). On an online host the disk is wiped at
// every restart, so there the copy to rely on is Supabase's own; this one is for the shop's PC.
const backupDir = join(dataDir, "backups");
async function dailyBackup() {
  try {
    if (!(await getSettings(db!)).passwordHash) return; // nothing to keep before the first-time setup
    const day = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const file = join(backupDir, `qr-order-backup-${day}.json`);
    if (existsSync(file)) return;
    mkdirSync(backupDir, { recursive: true });
    writeFileSync(file, await makeBackup(db!));
    const old = readdirSync(backupDir).filter((f) => /^qr-order-backup-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -14);
    for (const f of old) rmSync(join(backupDir, f));
    console.log(`สำรองข้อมูลประจำวันแล้ว: ${file}`);
  } catch (e: any) {
    console.error("สำรองข้อมูลประจำวันไม่สำเร็จ: " + e.message);
  }
}
if (process.env.AUTO_BACKUP !== "0") {
  await dailyBackup();
  setInterval(dailyBackup, 30 * 60 * 1000).unref?.();
}

// Windows: ask the PC not to fall asleep while the shop program is running (the screen may still turn off)
let awake = false;
if (process.platform === "win32" && process.env.KEEP_AWAKE !== "0") {
  try {
    const { dlopen } = await import("bun:ffi");
    const k = dlopen("kernel32.dll", { SetThreadExecutionState: { args: ["u32"], returns: "u32" } });
    awake = k.symbols.SetThreadExecutionState(0x80000001) !== 0; // ES_CONTINUOUS | ES_SYSTEM_REQUIRED
  } catch {}
}

const line = "-".repeat(56);
console.log(`\n${line}\n QR Order เปิดแล้ว  (ฐานข้อมูล: ${kind === "sqlite" ? "ไฟล์ในเครื่อง " + target : "Supabase " + db.where})\n${line}`);
console.log(` หน้าหลังร้าน (เครื่องนี้):   http://localhost:${port}/admin`);
for (const a of lanAddresses()) console.log(` จากมือถือ/เครื่องอื่นใน Wi-Fi: http://${a}:${port}/admin`);
const online = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
if (online) console.log(` ที่อยู่ออนไลน์:              ${online}`);
console.log(` จอครัว: /kitchen     ปิดโปรแกรม: กด Ctrl+C หรือปิดหน้าต่างนี้`);
if (awake) console.log(` กันเครื่องหลับ: เปิดอยู่ (คอมจะไม่หลับเองระหว่างเปิดโปรแกรม)`);
console.log(`${line}\n`);

if (process.env.OPEN_BROWSER === "1") Bun.spawn(["cmd", "/c", "start", "", `http://localhost:${port}/admin`], { stdio: ["ignore", "ignore", "ignore"] });
