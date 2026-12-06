/**
 * Touch, for now: doodl-notes is mouse-only (its draw session and the notes' bookkeeping hear the mouse), so on a touch
 * screen a finger drag during an adding session scrolls the page and draws nothing. The core's own touch drawing is off
 * for the session (`touch: false`): no `touch-action` on the draw canvas, no finger stroke that never becomes a note.
 * Real Chromium with a touch screen (CDP touch events). See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
}
type W = Window & { overlay?: Handle };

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

describe("a finger during an adding session", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open() {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    const cdp = await context.newCDPSession(page);
    return { page, cdp, errors };
  }

  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);

  /** One finger from `a` to `b` in `steps` moves, then lifted. */
  async function swipe(page: Page, cdp: Awaited<ReturnType<typeof open>>["cdp"], a: [number, number], b: [number, number], steps = 12) {
    const at = (x: number, y: number) => [{ x, y, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(...a) });
    for (let i = 1; i <= steps; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps) });
      await page.waitForTimeout(20);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(300);
  }

  for (const tool of ["freehand", "rect"] as const) {
    it(`scrolls the page and draws nothing while a note is being added with the ${tool === "rect" ? "Box" : "Pen"}`, async () => {
      const { page, cdp, errors } = await open();
      expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 400)).toBe(true);
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "drawing");
      if (tool === "rect") await page.locator('.dock [data-tool="rect"]').tap();

      // the draw canvas leaves the page's touch-action alone
      expect(await page.locator("canvas.draw").evaluate((canvas) => getComputedStyle(canvas).touchAction)).not.toBe("none");

      const before = await page.evaluate(() => scrollY);
      await swipe(page, cdp, [200, 600], [200, 200]);
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);

      // nothing was drawn: still drawing, no comment box, no note
      expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("drawing");
      expect(await page.locator(".comment").count()).toBe(0);
      expect(await notes(page)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});
