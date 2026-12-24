/**
 * "Use on another site" (`doodl-notes-anywhere.js`) finds the notes script by its file name, among the page's script
 * tags, and copies that one: not another file of the family that stands before it. See `vitest.e2e.config.ts` for how
 * to run it.
 */
import { chromium } from "playwright";
import type { Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";

interface Tryout {
  url: string;
  close(): Promise<void>;
}

let tryout: Tryout;
let browser: Browser;

beforeAll(async () => {
  const mod = await import(new URL("../../scripts/try.mjs", import.meta.url).href);
  tryout = await mod.startTry();
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
});

afterAll(async () => {
  await browser?.close();
  await tryout?.close();
});

it("copies the doodl-notes.js the page runs", async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(tryout.url).origin });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") errors.push(message.text());
  });
  // Stand in for the live add-on's file and for a script whose query names ours: only their addresses matter here.
  await page.route(/\/(doodl-notes-live|loader)\.js/, (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto(new URL("?nomount", tryout.url).href);
  const urls = ["/doodl-notes-live.js", "/loader.js?next=/doodl-notes.js", "/doodl-notes.js#v1", "/doodl-notes-anywhere.js"];
  for (const url of urls) await page.addScriptTag({ url });

  await page.getByRole("button", { name: /Use on another site/ }).click();
  await page.getByRole("button", { name: "Copy script" }).click();
  await page.getByRole("button", { name: "Copied" }).waitFor();

  const script = await (await fetch(new URL("/doodl-notes.js", tryout.url))).text();
  expect(script.length).toBeGreaterThan(10_000);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(script);
  expect(errors).toEqual([]);
  await context.close();
});
