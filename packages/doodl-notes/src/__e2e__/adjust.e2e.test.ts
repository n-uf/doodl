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

  /** What the session's canvas shows (the marks, the frame and the handles): its pixels as a data URL. */
  const canvasImage = (page: Page) =>
    page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLCanvasElement>("canvas.draw")!.toDataURL());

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

  // (What these tests prove for the session's `selectionAdjustingTools` option is the Pen's: Box and Oval are in the core's default
  // list, so they adjust with or without it, and with the option removed it is the three Pen tests that fail.)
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
      await page.waitForTimeout(150);
      // Where everything is before: the canvas (the mark, its frame and handles), the comment box and the number beside the mark.
      const image = await canvasImage(page);
      const [form, pin] = [await box(page.locator(".comment")), await box(page.locator(".badge"))];
      for (const [from, to] of [
        [onLine(tool, c), { x: onLine(tool, c).x + 80, y: onLine(tool, c).y + 60 }],
        [{ x: c.x2, y: c.y2 }, { x: c.x2 + 70, y: c.y2 + 50 }],
      ] as const) {
        await drag(page, from, to, false);
        // (While the button is down the mark, the box and the number are on their way.)
        await page.waitForTimeout(50);
        expect(await canvasImage(page), "the drag shows").not.toBe(image);
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await page.waitForTimeout(100);
        expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
        expect(await canvasImage(page), "the canvas is as it was").toBe(image);
        const [again, badge] = [await box(page.locator(".comment")), await box(page.locator(".badge"))];
        near(again.x, form.x, 1.5);
        near(again.y, form.y, 1.5);
        near(badge.x, pin.x, 1.5);
        near(badge.y, pin.y, 1.5);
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
  for (const tool of ["freehand", "rect", "ellipse"] as const) {
    it(`${tool}: a Shift press on the mark in hand takes it out of the selection and draws nothing, and a second one brings it back`, async () => {
      const { page, errors } = await open();
      const c = await firstMark(page, tool);
      await page.waitForTimeout(150);
      const line = onLine(tool, c);
      const framed = await canvasImage(page);
      await page.keyboard.down("Shift");
      await page.mouse.click(line.x, line.y);
      await page.keyboard.up("Shift");
      await page.waitForTimeout(150);
      // The frame and the handles are gone, and the mark is still there, alone (a stroke would be more pixels, not fewer).
      const bare = await canvasImage(page);
      expect(bare, "the frame is gone").not.toBe(framed);
      expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
      await page.keyboard.down("Shift");
      await page.mouse.click(line.x, line.y);
      await page.keyboard.up("Shift");
      await page.waitForTimeout(150);
      expect(await canvasImage(page), "the frame is back, and nothing else was drawn").toBe(framed);
      expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
      expect(errors).toEqual([]);
    });
  }

  it("a tool key in the middle of a drag of the mark does not throw the drag away", async () => {
    const { page, errors } = await open();
    const c = await firstMark(page, "rect");
    await page.keyboard.type("kept");
    // The focus goes from the field to a button of the bar, so a letter is a tool's.
    await page.keyboard.press("Tab");
    await page.waitForTimeout(100);
    const [form, pin] = [await box(page.locator(".comment")), await box(page.locator(".badge"))];
    const line = onLine("rect", c);
    await page.mouse.move(line.x, line.y);
    await page.mouse.down();
    await page.mouse.move(line.x + 60, line.y + 30, { steps: 6 });
    await page.keyboard.press("v");
    await page.mouse.move(line.x + 150, line.y + 90, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    // The mark, the number and the box went with the pointer to its end.
    const [formAfter, pinAfter] = [await box(page.locator(".comment")), await box(page.locator(".badge"))];
    near(formAfter.x, form.x + 150, 4);
    near(formAfter.y, form.y + 90, 4);
    near(pinAfter.x, pin.x + 150, 4);
    near(pinAfter.y, pin.y + 90, 4);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    const saved = bounds((await notes(page))[0]!);
    const scrollY = await page.evaluate(() => window.scrollY);
    near(saved.x, c.x1 + 150, 6);
    near(saved.y, c.y1 + scrollY + 90, 6);
    expect(await page.locator('.dock [data-tool="select"]').getAttribute("aria-pressed")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("the Select key pressed in the middle of a drag of the mark changes nothing: the drag goes on and Box stays", async () => {
    const { page, errors } = await open();
    const c = await firstMark(page, "rect");
    await page.waitForTimeout(150);
    const pin = await box(page.locator(".badge"));
    const line = onLine("rect", c);
    await page.mouse.move(line.x, line.y);
    await page.mouse.down();
    await page.mouse.move(line.x + 60, line.y + 30, { steps: 6 });
    const key = (await page.evaluate(() => navigator.platform)).match(/Mac|iPhone|iPad/) ? "Meta" : "Control";
    await page.keyboard.down(key);
    await page.waitForTimeout(250);
    // (A press without the key is down: the key alone starts no hold meanwhile, see `hold.ts`.)
    await page.mouse.move(line.x + 150, line.y + 90, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up(key);
    await page.waitForTimeout(200);
    const pinAfter = await box(page.locator(".badge"));
    near(pinAfter.x, pin.x + 150, 4);
    near(pinAfter.y, pin.y + 90, 4);
    expect(await page.locator('.dock [data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("with Highlight picked after the Pen, a press the page scrolled off the mark draws nothing", async () => {
    const { page, errors } = await open();
    await firstMark(page, "freehand");
    await page.locator('.dock [data-tool="highlight"]').click();
    await page.waitForTimeout(150);
    const image = await canvasImage(page);
    // The canvas takes only the presses on the mark, but the page may move the mark away in the very frame of a press: the
    // press that comes anyway is sent to the canvas by hand, off the mark.
    await page.evaluate(() => {
      const canvas = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLCanvasElement>("canvas.draw")!;
      const at = (x: number, y: number, buttons: number) => ({ clientX: x, clientY: y, button: 0, buttons, bubbles: true, composed: true });
      canvas.dispatchEvent(new MouseEvent("mousedown", at(1100, 600, 1)));
      for (const [x, y] of [[1130, 620], [1170, 650], [1210, 640]] as const) window.dispatchEvent(new MouseEvent("mousemove", at(x, y, 1)));
      window.dispatchEvent(new MouseEvent("mouseup", at(1210, 640, 0)));
    });
    await page.waitForTimeout(150);
    expect(await canvasImage(page), "no line was drawn").toBe(image);
    expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
    expect(errors).toEqual([]);
  });
});
