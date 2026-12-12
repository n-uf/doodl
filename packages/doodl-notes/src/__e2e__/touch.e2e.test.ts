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

  describe("with a comment box open", () => {
    /** The Box drawn round the top of the page by mouse (a mouse still works on a touch screen), its comment box open with `text` typed. */
    async function openBox(page: Page, text: string) {
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "drawing");
      await page.locator('.dock [data-tool="rect"]').tap();
      await page.mouse.move(40, 90);
      await page.mouse.down();
      await page.mouse.move(180, 170, { steps: 8 });
      await page.mouse.up();
      await waitState(page, "commenting");
      await page.locator(".comment textarea").fill(text);
    }

    const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
    const commentBox = (page: Page) => page.locator(".comment").boundingBox();

    it("scrolls the page on a finger swipe, adds nothing and keeps the box open beside its mark", async () => {
      const { page, cdp, errors } = await open();
      await openBox(page, "half typed");
      const before = await page.evaluate(() => scrollY);
      const formBefore = (await commentBox(page))!;

      // a swipe that starts on empty page, clear of the comment box and the dock
      const start: [number, number] = [330, 600];
      const dock = (await page.locator(".dock").boundingBox())!;
      expect(start[1] < dock.y || start[1] > dock.y + dock.height || start[0] < dock.x || start[0] > dock.x + dock.width).toBe(true);
      await swipe(page, cdp, start, [330, 250]);

      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
      // still writing the same note: no second note, nothing drawn
      expect(await state(page)).toBe("commenting");
      expect(await notes(page)).toHaveLength(1);
      expect(await page.locator(".comment textarea").inputValue()).toBe("half typed");
      // the box went up with its mark
      const formAfter = (await commentBox(page))!;
      expect(formAfter.y).toBeLessThan(formBefore.y - 50);
      expect(errors).toEqual([]);

      // and the note is still there to finish
      await page.locator(".comment textarea").press("Control+Enter");
      await waitState(page, "drawing");
      expect((await notes(page)).map((note) => note.comment)).toEqual(["half typed"]);
    });

    it("lets a finger tap close the box and keep the note, and the next mark starts, with nothing stuck", async () => {
      const { page, errors } = await open();
      await openBox(page, "first");

      // a tap on empty page, well clear of the mark and the comment box: it comes as compat mouse events
      const form = (await commentBox(page))!;
      const at = { x: 300, y: form.y > 400 ? 250 : 700 };
      await page.touchscreen.tap(at.x, at.y);

      // the box closed with the note as it is, and the session is ready for the next mark: no box left open, no mark held
      await waitState(page, "drawing");
      expect((await notes(page)).map((note) => note.comment)).toEqual(["first"]);
      expect(await page.locator(".comment").count()).toBe(0);

      // drawing goes on: the next mark opens its own box, and Esc closes it, keeping that note too
      // (Not from where the first mark began: its number is there, and a press on a number is the number's.)
      await page.mouse.move(260, 120);
      await page.mouse.down();
      await page.mouse.move(400, 200, { steps: 8 });
      await page.mouse.up();
      await waitState(page, "commenting");
      await page.keyboard.press("Escape");
      await waitState(page, "drawing");
      expect((await notes(page)).map((note) => note.comment)).toEqual(["first", ""]);

      // and the page still scrolls under a finger afterwards
      const cdp = await page.context().newCDPSession(page);
      const before = await page.evaluate(() => scrollY);
      await swipe(page, cdp, [330, 600], [330, 250]);
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
      expect(await state(page)).toBe("drawing");
      expect(errors).toEqual([]);
    });
  });
});
