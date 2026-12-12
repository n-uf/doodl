/**
 * An add-on hears of everything a person does to a new note, in real Chromium with real input: that it was drawn, the
 * colour picked while its box is open, and what is typed in it. See `vitest.e2e.config.ts`.
 */
import { chromium } from "playwright";
import type { Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";

let tryout: { url: string; close(): Promise<void> };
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

it("an add-on hears of a new note, of the colour picked in its box and of what is typed there", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(tryout.url);
  await page.waitForFunction(() => (window as any).overlay !== undefined);
  await page.evaluate(() => {
    const heard: Array<{ comment: string; color?: string }> = ((window as any).heard = []);
    (window as any).overlay.use({ name: "far", setup: (host: any) => host.onNotes(({ put }: any) => heard.push(...put)) });
  });
  const last = () => page.evaluate(() => (window as any).heard.at(-1) as { comment: string; color?: string } | undefined);

  const target = page.locator('[data-testid="free-cta"]');
  await target.scrollIntoViewIfNeeded();
  await page.keyboard.press("Alt+Shift+D");
  await page.waitForFunction(() => (window as any).overlay.state === "drawing");
  await page.locator('.dock [data-tool="rect"]').click();
  const at = (await target.boundingBox())!;
  await page.mouse.move(at.x - 12, at.y - 12);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width + 12, at.y + at.height + 12, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => (window as any).overlay.state === "commenting");
  expect(await last()).toMatchObject({ comment: "" });

  await page.locator('.comment .swatch[title="Green"]').click();
  expect(await last()).toMatchObject({ comment: "", color: "#30a46c" });

  await page.keyboard.type("make it bigger");
  await page.waitForFunction(() => (window as any).heard.at(-1)?.comment === "make it bigger");
  expect(await last()).toMatchObject({ color: "#30a46c" });
  expect(errors).toEqual([]);
  await page.close();
});
