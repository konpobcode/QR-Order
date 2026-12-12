// Shared by the screenshot and review-video scripts: a throwaway copy of the program + a headless Edge
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const PASSWORD = "demo1234"; // only for the throwaway demo data
export const STAFF_PASSWORD = "staff55"; // same: the demo shop's employee login
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startDemo(port: number, edgeArgs: string[] = []) {
  const dataDir = mkdtempSync(join(tmpdir(), "qro-demo-"));
  const server = Bun.spawn([process.execPath, "src/server/main.ts"], { env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), HOST: "127.0.0.1", PUBLIC_URL: "http://192.168.1.10:3000", AUTO_BACKUP: "0", KEEP_AWAKE: "0" }, stdout: "ignore", stderr: "inherit" });
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 50; i++) {
    if (await fetch(base + "/api/health").then((r) => r.ok, () => false)) break;
    await sleep(200);
  }
  // Edge restarts itself after launch, so it is started by hand with a debugging port and then joined
  const profile = resolve("release/.edge-tmp");
  rmSync(profile, { recursive: true, force: true });
  const debugPort = port + 6000;
  Bun.spawn(["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "--headless=new", `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=1", "--autoplay-policy=no-user-gesture-required", ...edgeArgs, "about:blank"], { stdout: "ignore", stderr: "ignore" });
  let browser!: Browser;
  for (let i = 0; i < 50; i++) {
    try {
      browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${debugPort}`, defaultViewport: null });
      break;
    } catch {
      await sleep(300);
    }
  }
  if (!browser) throw new Error("Edge did not start");
  return {
    base,
    browser,
    async stop() {
      await browser.close();
      server.kill();
      await server.exited;
      await sleep(1500);
      for (const d of [dataDir, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    },
  };
}

/** click a [data-act] element (optionally matching extra attributes) */
export const act = (page: Page, sel: string) => page.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);
export const setVal = (page: Page, sel: string, v: string) => page.evaluate((s, v) => ((document.querySelector(s) as HTMLInputElement).value = v), sel, v);
export const api = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(async (m, p, b) => (await fetch(p, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) })).json(), method, path, body);

/** waits for something on a page; polls by timer, so it also works on a tab that is not in front */
export const until = (page: Page, fn: string | (() => unknown), timeout = 20000) => page.waitForFunction(fn as any, { polling: 100, timeout });
