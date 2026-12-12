/**
 * A press on a mark that is not in hand moves it, anywhere on its line: the middle of a side and the corners too, where
 * its handles will be once it is in hand. The handles work from the next press on, when they are drawn; the cursor before
 * the press (`move`) tells the truth. With plain Select, and with the modifier held (Select for a drawing tool).
 * - the first drag from each side's middle and each corner moves the mark by the pointer, with its size kept ("move mark of note 1");
 * - a second drag from the same handle (now drawn) resizes it ("resize mark of note 1");
 * - a slip under 4 px from there is a click that takes the mark in hand, and changes nothing.
 * (The top-left corner is the note's number, which a press takes with any tool: that is its own rule, see `move.e2e.test.ts`.)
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
type Corners = { x1: number; y1: number; x2: number; y2: number };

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

describe("the first press on a mark not in hand moves it", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open() {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && !message.text().includes("404") && errors.push(message.text()));
    await page.goto(new URL("", tryout.url).href);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    const mac = /Mac|iPhone|iPad/.test(await page.evaluate(() => navigator.platform));
    return { page, errors, mod: mac ? "Meta" : "Control" };
  }

  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const near = (actual: number, expected: number, within = 4) => expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(within);
  const waitPressed = (page: Page, tool: string) => page.locator(`.dock [data-tool="${tool}"][aria-pressed="true"]`).waitFor();
  const undoLabel = (page: Page) => page.locator(".dock .undo:visible").getAttribute("title");
  const markOf = async (page: Page) => {
    const note = (await notes(page))[0]!;
    const shape = note.shapes[0];
    return { x: note.target.box.x + shape.x, y: note.target.box.y + shape.y, width: shape.width, height: shape.height };
  };
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');
  async function around(target: Locator, pad = 14): Promise<Corners> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const r = (await target.boundingBox())!;
    return { x1: r.x - pad, y1: r.y - pad, x2: r.x + r.width + pad, y2: r.y + r.height + pad };
  }
  async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }): Promise<void> {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 });
    await page.mouse.up();
    await frames(page);
  }

  /** A Box note round the button, its box closed, the session on with Box: the mark is not in hand. */
  async function boxNote(page: Page): Promise<Corners> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.locator('.dock [data-tool="rect"]').click();
    const c = await around(cta(page));
    await page.mouse.move(c.x1, c.y1);
    await page.mouse.down();
    await page.mouse.move(c.x2, c.y2, { steps: 8 });
    await page.mouse.up();
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("Make it louder");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await frames(page);
    return c;
  }
  /** Where a mark's handles are: the middle of each side and the corners (the top-left one is the number's). */
  const points = (c: Corners) => {
    const mx = (c.x1 + c.x2) / 2;
    const my = (c.y1 + c.y2) / 2;
    return {
      "middle of the left side": { x: c.x1, y: my },
      "middle of the right side": { x: c.x2, y: my },
      "middle of the top side": { x: mx, y: c.y1 },
      "middle of the bottom side": { x: mx, y: c.y2 },
      "top-right corner": { x: c.x2, y: c.y1 },
      "bottom-left corner": { x: c.x1, y: c.y2 },
      "bottom-right corner": { x: c.x2, y: c.y2 },
    };
  };

  for (const held of [false, true]) {
    for (const name of Object.keys(points({ x1: 0, y1: 0, x2: 1, y2: 1 }))) {
      it(`${held ? "holding the modifier" : "with Select"}: a first drag from the ${name} moves the mark, a second one from the same handle resizes it`, async () => {
        const { page, mod, errors } = await open();
        const c = await boxNote(page);
        const point = (points(c) as Record<string, { x: number; y: number }>)[name]!;
        if (held) {
          await page.keyboard.down(mod);
          await waitPressed(page, "select");
        } else {
          await page.locator('.dock [data-tool="select"]').click();
          await waitPressed(page, "select");
        }
        const before = await markOf(page);
        // The first press takes the mark in hand and moves it: its size is the same, it is where the pointer took it.
        await drag(page, point, { x: 80, y: 30 });
        const moved = await markOf(page);
        near(moved.x - before.x, 80);
        near(moved.y - before.y, 30);
        near(moved.width, before.width, 1);
        near(moved.height, before.height, 1);
        expect(await undoLabel(page)).toContain("move mark of note 1");
        // The handles are drawn now: the same handle, moved with the mark, resizes it.
        await drag(page, { x: point.x + 80, y: point.y + 30 }, { x: 12, y: 12 });
        const resized = await markOf(page);
        expect(Math.abs(resized.width - moved.width) + Math.abs(resized.height - moved.height), "the mark changed its size").toBeGreaterThan(6);
        expect(await undoLabel(page)).toContain("resize mark of note 1");
        if (held) await page.keyboard.up(mod);
        expect(errors).toEqual([]);
      });
    }

    it(`${held ? "holding the modifier" : "with Select"}: a slip under 4 px from a handle's place takes the mark in hand and changes nothing`, async () => {
      const { page, mod } = await open();
      const c = await boxNote(page);
      const point = { x: c.x1, y: (c.y1 + c.y2) / 2 };
      if (held) {
        await page.keyboard.down(mod);
        await waitPressed(page, "select");
      } else {
        await page.locator('.dock [data-tool="select"]').click();
        await waitPressed(page, "select");
      }
      const before = await markOf(page);
      const undo0 = await undoLabel(page);
      await drag(page, point, { x: 3, y: 0 });
      expect(await markOf(page)).toEqual(before);
      expect(await undoLabel(page)).toBe(undo0);
      // It is in hand now: its handles show, and the next drag from this handle resizes.
      await drag(page, point, { x: 40, y: 0 });
      expect(await undoLabel(page)).toContain("resize mark of note 1");
      if (held) await page.keyboard.up(mod);
    });
  }
});
