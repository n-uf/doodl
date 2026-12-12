/**
 * The mark just drawn stays in hand under the tool that drew it, in real Chromium with real input. The draw session lists
 * Pen, Box and Oval as the core's selection-adjusting tools, so with a note's box open a press on the mark's handles or
 * its line resizes or moves it (the core's own gesture, as Select's) and the tool stays on; any other press draws. What
 * is read is what the person sees: the notes saved, the box beside the mark, the pressed tool in the bar, the cursor.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
}
type W = Window & { overlay?: Handle };
type Rect = { x: number; y: number; width: number; height: number };
type Corners = { x1: number; y1: number; x2: number; y2: number };
type Tool = "freehand" | "rect" | "ellipse";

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

describe("a note's mark in hand under the tool that drew it", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open() {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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
    await page.locator('[data-testid="pricing-cta"]').evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    return { page, errors };
  }

  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const near = (actual: number, expected: number, within = 4) => expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(within);
  const undo = (page: Page) => page.locator(".dock .undo:visible");

  /** The bounds of a saved note's marks, in document px (a pen's stroke has points, an oval a centre and radii, a box a position and a size). */
  const bounds = (note: Record<string, any>): Rect => {
    let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const shape of note.shapes) {
      const points: Array<{ x: number; y: number }> = shape.points ??
        (shape.rx !== undefined
          ? [
              { x: shape.cx - shape.rx, y: shape.cy - shape.ry },
              { x: shape.cx + shape.rx, y: shape.cy + shape.ry },
            ]
          : [
              { x: shape.x, y: shape.y },
              { x: shape.x + shape.width, y: shape.y + shape.height },
            ]);
      for (const p of points) [x1, y1, x2, y2] = [Math.min(x1, p.x), Math.min(y1, p.y), Math.max(x2, p.x), Math.max(y2, p.y)];
    }
    return { x: note.target.box.x + x1, y: note.target.box.y + y1, width: x2 - x1, height: y2 - y1 };
  };

  /** One mark in `tool` round the Free plan's button, its comment box open, the tool still the bar's. */
  async function firstMark(page: Page, tool: Tool): Promise<Corners> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.locator(`.dock [data-tool="${tool}"]`).click();
    const r = await box(page.locator('[data-testid="free-cta"]'));
    const c = { x1: r.x - 14, y1: r.y - 14, x2: r.x + r.width + 14, y2: r.y + r.height + 14 };
    if (tool === "freehand") {
      const [cx, cy] = [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];
      const [rx, ry] = [(c.x2 - c.x1) / 2, (c.y2 - c.y1) / 2];
      await page.mouse.move(cx + rx, cy);
      await page.mouse.down();
      for (let i = 1; i <= 40; i++) await page.mouse.move(cx + rx * Math.cos((i / 40) * Math.PI * 2), cy + ry * Math.sin((i / 40) * Math.PI * 2));
      await page.mouse.up();
    } else {
      await page.mouse.move(c.x1, c.y1);
      await page.mouse.down();
      await page.mouse.move(c.x2, c.y2, { steps: 8 });
      await page.mouse.up();
    }
    await waitState(page, "commenting");
    return c;
  }

  async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, release = true): Promise<void> {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    if (release) await page.mouse.up();
  }

  /** A point on the mark's line that is no handle: the left edge of a box a quarter down, a point of the oval's curve for the oval and the pen's loop. */
  const onLine = (tool: Tool, c: Corners) =>
    tool === "rect"
      ? { x: c.x1, y: c.y1 + (c.y2 - c.y1) * 0.25 }
      : { x: (c.x1 + c.x2) / 2 - ((c.x2 - c.x1) / 2) * Math.SQRT1_2, y: (c.y1 + c.y2) / 2 - ((c.y2 - c.y1) / 2) * Math.SQRT1_2 };

  /** What the pointer is over at (x, y): the cursor the browser shows there. */
  async function cursorAt(page: Page, x: number, y: number): Promise<string> {
    await page.mouse.move(x, y);
    return page.evaluate(
      ([px, py]) => {
        const top = document.elementFromPoint(px!, py!);
        const inner = top?.localName === "doodl-notes" ? top.shadowRoot!.elementFromPoint(px!, py!) : null;
        const hit = inner ?? top;
        return hit ? getComputedStyle(hit).cursor : "none";
      },
      [x, y],
    );
  }

  for (const tool of ["freehand", "rect", "ellipse"] as const) {
    it(`${tool}: its line moves the mark and a handle resizes it, the box stays open, the tool stays on, and no mark is added`, async () => {
      const { page, errors } = await open();
      const c = await firstMark(page, tool);
      await page.keyboard.type("kept");
      const line = onLine(tool, c);
      await drag(page, line, { x: line.x + 90, y: line.y + 50 });
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
      await drag(page, { x: c.x2 + 90, y: c.y2 + 50 }, { x: c.x2 + 150, y: c.y2 + 90 });
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
      expect(await page.locator(`.dock [data-tool="${tool}"]`).getAttribute("aria-pressed")).toBe("true");
      expect(await page.locator(".comment textarea").inputValue()).toBe("kept");
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      const all = await notes(page);
      expect(all.length).toBe(1);
      const saved = bounds(all[0]!);
      const scrollY = await page.evaluate(() => window.scrollY);
      near(saved.x, c.x1 + 90, 6);
      near(saved.y, c.y1 + scrollY + 50, 6);
      near(saved.width, c.x2 - c.x1 + 60, 8);
      near(saved.height, c.y2 - c.y1 + 40, 8);
      // One step for the note: moving and resizing it while its box was open are part of the add.
      expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 1");
      expect(errors).toEqual([]);
    });

    it(`${tool}: Esc in the middle of a move or a resize puts the mark back, keeps it in hand and the box open`, async () => {
      const { page, errors } = await open();
      const c = await firstMark(page, tool);
      for (const [from, to] of [
        [onLine(tool, c), { x: onLine(tool, c).x + 80, y: onLine(tool, c).y + 60 }],
        [{ x: c.x2, y: c.y2 }, { x: c.x2 + 70, y: c.y2 + 50 }],
      ] as const) {
        await drag(page, from, to, false);
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await page.waitForTimeout(100);
        expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
      }
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      const saved = bounds((await notes(page))[0]!);
      const scrollY = await page.evaluate(() => window.scrollY);
      near(saved.x, c.x1, 6);
      near(saved.y, c.y1 + scrollY, 6);
      near(saved.width, c.x2 - c.x1, 8);
      near(saved.height, c.y2 - c.y1, 8);
      expect(errors).toEqual([]);
    });

    it(`${tool}: the cursor is the handle's resize cursor, move over the line, and the tool's own over empty page`, async () => {
      const { page, errors } = await open();
      const c = await firstMark(page, tool);
      const line = onLine(tool, c);
      expect(await cursorAt(page, c.x2, c.y2)).toBe("nwse-resize");
      expect(await cursorAt(page, line.x, line.y)).toBe("move");
      const empty = await cursorAt(page, 700, 60);
      if (tool === "freehand") expect(empty).toMatch(/^url\("data:image\/svg\+xml,.*"\) 8 8, crosshair$/);
      else expect(empty).toBe("crosshair");
      expect(errors).toEqual([]);
    });
  }
});
