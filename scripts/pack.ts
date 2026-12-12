// Builds the folder and zip that shop owners download: release/QR-Order-<version>.zip
// Inside: the program, Bun itself (runtime/bun.exe, so nothing has to be installed), QR-Order.bat and the manuals.
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { $ } from "bun";
import pkg from "../package.json";

const name = `QR-Order-${pkg.version}`;
const out = join("release", name);
rmSync("release", { recursive: true, force: true });
mkdirSync(join(out, "runtime"), { recursive: true });

await $`bun scripts/css.ts`.quiet();
for (const f of ["src", "package.json", "bun.lock", "QR-Order.bat", "QR-Order-autostart-on.bat", "QR-Order-autostart-off.bat", "README.md", "LICENSE", "Dockerfile", "render.yaml", ".dockerignore", "docs"]) if (existsSync(f)) cpSync(f, join(out, f), { recursive: true });
rmSync(join(out, "src", "web", "styles.css"), { force: true });
await $`bun install --production --frozen-lockfile`.cwd(out).quiet();
cpSync(process.execPath, join(out, "runtime", "bun.exe"));

await $`powershell -NoProfile -Command ${`Compress-Archive -Path ${name} -DestinationPath ${name}.zip -CompressionLevel Optimal`}`.cwd("release");
const mb = (statSync(join("release", `${name}.zip`)).size / 1e6).toFixed(1);
console.log(`release/${name}.zip  ${mb} MB  (Bun ${Bun.version})`);
