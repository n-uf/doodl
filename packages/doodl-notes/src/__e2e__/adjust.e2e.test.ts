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

  /**
   * The page as the notes try serves it, or with the Free plan's button (the element the first mark is drawn round) on
   * fractions of a pixel, as a page with Linux fonts or a zoomed one has: `margin-left .019px`, `margin-top .567px`, a box of 207.277 x 44.463 px (a position where the antialiasing of the frame's 1 px lines flips the most).
   */
  async function open(options: { fractional?: boolean } = {}) {
    // (`DOODL_FRACTIONAL=1` runs the whole file on such a page.)
    const fractional = options.fractional ?? process.env.DOODL_FRACTIONAL === "1";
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
    if (fractional) {
      await page.addStyleTag({ content: '[data-testid="free-cta"] { margin-left: 0.019px; margin-top: 0.567px; box-sizing: border-box; width: 207.277px; height: 44.463px; }' });
    }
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

  /**
   * What the person sees on the session's canvas (the marks, the frame and the handles), as a person would say it: where
   * the painted pixels reach (their bounds) and how many there are. Not the exact pixels: a mark redrawn from its saved
   * place can sit a hundredth of a pixel off where the pointer drew it (an element on fractions of a pixel, as with Linux
   * fonts), which moves only the antialiasing, and the same happens on develop. `area` limits it to a part of the canvas.
   */
  type Ink = { count: number; x1: number; y1: number; x2: number; y2: number };
  const ink = (page: Page, area?: Corners): Promise<Ink> =>
    page.evaluate((limit) => {
      const canvas = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLCanvasElement>("canvas.draw")!;
      const scale = canvas.width / canvas.clientWidth;
      const { width, height } = canvas;
      const data = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
      const [ax1, ay1, ax2, ay2] = limit ? [limit.x1 * scale, limit.y1 * scale, limit.x2 * scale, limit.y2 * scale] : [0, 0, width, height];
      const found = { count: 0, x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
      for (let y = Math.max(0, Math.floor(ay1)); y < Math.min(height, Math.ceil(ay2)); y++)
        for (let x = Math.max(0, Math.floor(ax1)); x < Math.min(width, Math.ceil(ax2)); x++) {
          // Alpha under 64 is not counted. At 128 the frame's 1 px lines (about half covered) flip in and out of the count with the
          // antialiasing: the same picture then differs by more than 4 % at some positions. At 64 the worst same-picture difference
          // measured is 0.3 %, and the frame gone is 15.7 % or more.
          if (data[(y * width + x) * 4 + 3]! < 64) continue;
          found.count++;
          found.x1 = Math.min(found.x1, x / scale);
          found.y1 = Math.min(found.y1, y / scale);
          found.x2 = Math.max(found.x2, (x + 1) / scale);
          found.y2 = Math.max(found.y2, (y + 1) / scale);
        }
      return found;
    }, area);
  /** How far two pictures are apart: the most a bound of the painted pixels moved (px), and the share the number of pixels changed by. */
  const spread = (a: Ink, b: Ink) => ({
    edge: Math.max(Math.abs(a.x1 - b.x1), Math.abs(a.y1 - b.y1), Math.abs(a.x2 - b.x2), Math.abs(a.y2 - b.y2)),
    count: Math.abs(a.count - b.count) / Math.max(a.count, b.count, 1),
  });
  /** The same picture to the eye: bounds within 1.5 px, and the number of painted pixels within 4 %. */
  const expectSame = (actual: Ink, wanted: Ink, what: string) => {
    const d = spread(actual, wanted);
    expect(d.edge, `${what}: bounds ${JSON.stringify(actual)} vs ${JSON.stringify(wanted)}`).toBeLessThanOrEqual(1.5);
    expect(d.count, `${what}: painted pixels ${actual.count} vs ${wanted.count}`).toBeLessThanOrEqual(0.04);
  };
  /** Clearly another picture: a bound moved by more than 1.5 px, or the painted pixels changed by more than 8 %. */
  const expectApart = (actual: Ink, other: Ink, what: string) => {
    const d = spread(actual, other);
    expect(d.edge > 1.5 || d.count > 0.08, `${what}: ${JSON.stringify(actual)} vs ${JSON.stringify(other)}`).toBe(true);
  };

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

  // (Of these tests, only the Pen's move-and-resize one fails when the session's `selectionAdjustingTools` option is taken out:
  // Box and Oval are in the core's default list, so they adjust with or without it.)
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

    for (const fractional of [false, true]) it(`${tool}: Esc in the middle of a move or a resize puts the mark back, keeps it in hand and the box open${fractional ? " (the button on fractions of a pixel)" : ""}`, async () => {
      const { page, errors } = await open({ fractional });
      const c = await firstMark(page, tool);
      await page.waitForTimeout(150);
      // Where everything is before: the canvas (the mark, its frame and handles), the comment box and the number beside the mark.
      const image = await ink(page);
      const [form, pin] = [await box(page.locator(".comment")), await box(page.locator(".badge"))];
      for (const [from, to] of [
        [onLine(tool, c), { x: onLine(tool, c).x + 80, y: onLine(tool, c).y + 60 }],
        [{ x: c.x2, y: c.y2 }, { x: c.x2 + 70, y: c.y2 + 50 }],
      ] as const) {
        await drag(page, from, to, false);
        // (While the button is down the mark, the box and the number are on their way.)
        await page.waitForTimeout(50);
        expectApart(await ink(page), image, "the drag shows");
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await page.waitForTimeout(100);
        expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
        expectSame(await ink(page), image, "the canvas is as it was");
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
    for (const fractional of [false, true]) it(`${tool}: a Shift press on the mark in hand takes it out of the selection and draws nothing, and a second one brings it back${fractional ? " (the button on fractions of a pixel)" : ""}`, async () => {
      const { page, errors } = await open({ fractional });
      const c = await firstMark(page, tool);
      await page.waitForTimeout(150);
      const line = onLine(tool, c);
      const framed = await ink(page);
      await page.keyboard.down("Shift");
      await page.mouse.click(line.x, line.y);
      await page.keyboard.up("Shift");
      await page.waitForTimeout(150);
      // The frame and the handles are gone, and the mark is still there, alone (a stroke would be more pixels, not fewer).
      const bare = await ink(page);
      expectApart(bare, framed, "the frame is gone");
      expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
      await page.keyboard.down("Shift");
      await page.mouse.click(line.x, line.y);
      await page.keyboard.up("Shift");
      await page.waitForTimeout(150);
      expectSame(await ink(page), framed, "the frame is back, and nothing else was drawn");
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

  for (const end of ["a release", "Esc"] as const) {
    it(`a tool key in the middle of a drag of the mark is the tool when the drag ends in ${end}: the next press off the mark draws with it`, async () => {
      const { page, errors } = await open();
      const c = await firstMark(page, "rect");
      await page.keyboard.press("Tab");
      await page.waitForTimeout(100);
      const line = onLine("rect", c);
      await page.mouse.move(line.x, line.y);
      await page.mouse.down();
      await page.mouse.move(line.x + 60, line.y + 30, { steps: 6 });
      await page.keyboard.press("o");
      await page.mouse.move(line.x + 100, line.y + 50, { steps: 4 });
      if (end === "Esc") await page.keyboard.press("Escape");
      await page.mouse.up();
      await page.waitForTimeout(150);
      expect(await page.locator('.dock [data-tool="ellipse"]').getAttribute("aria-pressed"), "the Oval is picked").toBe("true");
      // A press off the mark closes the note and draws the next one, an oval now (and not a box).
      await drag(page, { x: 150, y: 150 }, { x: 290, y: 240 });
      await page.waitForTimeout(100);
      await page.locator(".comment textarea").click();
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      const saved = await notes(page);
      expect(saved.map((note) => note.shapes[0].type)).toEqual(["rect", "ellipse"]);
      // The first one is where the drag left it, or where Esc put it back.
      const first = bounds(saved[0]!);
      const scrollY = await page.evaluate(() => window.scrollY);
      near(first.x, c.x1 + (end === "Esc" ? 0 : 100), 6);
      near(first.y, c.y1 + scrollY + (end === "Esc" ? 0 : 50), 6);
      expect(errors).toEqual([]);
    });
  }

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
    // The press and its drag are in this part of the canvas, where the mark is not: nothing is painted there.
    const pressed = { x1: 1080, y1: 580, x2: 1240, y2: 670 };
    expect((await ink(page, pressed)).count, "nothing painted there before").toBe(0);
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
    expect((await ink(page, pressed)).count, "no line was drawn").toBe(0);
    expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("commenting");
    expect(errors).toEqual([]);
  });
});
