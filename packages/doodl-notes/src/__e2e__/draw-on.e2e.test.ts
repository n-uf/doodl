/**
 * Drawing the next mark while a comment box is open, in real Chromium with real input. During an adding session a
 * press on the page outside the open mark and its handles starts the next mark at once (the Pen, the Oval and the Box;
 * with Highlight, selecting text does): the press that closes the box is also the start of the new mark. The note before
 * is added as Add would (one undo step), with what was typed so far, kept even when that is nothing ("(no comment)").
 * Moving and resizing the open mark, typing in the box and Esc are as they were, and with Select a press on empty page
 * draws nothing. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  adding: boolean;
  getDocument(): { notes: Array<Record<string, any>> };
  getBrief(): string;
  startHighlighting(): void;
}
type W = Window & { overlay?: Handle };
type Rect = { x: number; y: number; width: number; height: number };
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

describe("drawing the next mark while a comment box is open", () => {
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
    // The three plans' buttons side by side, in the middle of the window: the marks are drawn round them, with no scrolling in between.
    await page.locator('[data-testid="pricing-cta"]').evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    return { page, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const adding = (page: Page) => page.evaluate(() => (window as W).overlay!.adding);
  const waitComments = (page: Page, want: string[]) =>
    page.waitForFunction((expected) => JSON.stringify((window as W).overlay!.getDocument().notes.map((note) => note.comment)) === JSON.stringify(expected), want);
  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const near = (actual: number, expected: number, within = 4) => expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(within);
  const free = (page: Page) => page.locator('[data-testid="free-cta"]');
  const team = (page: Page) => page.locator('[data-testid="team-cta"]');
  const field = (page: Page) => page.locator(".comment textarea");
  const undo = (page: Page) => page.locator(".dock .undo:visible");
  const redo = (page: Page) => page.locator(".dock .redo:visible");
  const disabled = async (locator: Locator) => (await locator.getAttribute("aria-disabled")) === "true";

  async function around(target: Locator, pad = 12): Promise<Corners> {
    const r = await box(target);
    return { x1: r.x - pad, y1: r.y - pad, x2: r.x + r.width + pad, y2: r.y + r.height + pad };
  }

  async function startAdding(page: Page, tool: "rect" | "ellipse" | "freehand"): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.locator(`.dock [data-tool="${tool}"]`).click();
  }

  /** One mark in the current tool: a drag corner to corner (the box, the oval) or a loop round it (the pen), the button released. */
  async function drawMark(page: Page, tool: string, c: Corners, release = true): Promise<void> {
    if (tool === "freehand") {
      const [cx, cy] = [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];
      const [rx, ry] = [(c.x2 - c.x1) / 2, (c.y2 - c.y1) / 2];
      await page.mouse.move(cx + rx, cy);
      await page.mouse.down();
      for (let i = 1; i <= 40; i++) {
        const angle = (i / 40) * Math.PI * 2;
        await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
      }
    } else {
      await page.mouse.move(c.x1, c.y1);
      await page.mouse.down();
      await page.mouse.move(c.x2, c.y2, { steps: 8 });
    }
    if (release) await page.mouse.up();
  }

  /** A box drawn round the Free plan's button, its comment box open: what most of these start from. */
  async function firstMark(page: Page, tool: "rect" | "ellipse" | "freehand" = "rect"): Promise<Corners> {
    await startAdding(page, tool);
    const corners = await around(free(page));
    await drawMark(page, tool, corners);
    await waitState(page, "commenting");
    return corners;
  }

  /** The point where a press for the next mark lands is not in the open comment box. */
  async function clearOfComment(page: Page, c: Corners): Promise<void> {
    const form = await box(page.locator(".comment"));
    const inside = (x: number, y: number) => x >= form.x && x <= form.x + form.width && y >= form.y && y <= form.y + form.height;
    expect(inside(c.x1, c.y1) || inside(c.x2, c.y2) || inside((c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2), "the test's second mark is clear of the comment box").toBe(false);
  }

  /** The document-px box of a saved note's first mark. */
  const docBox = (note: Record<string, any>): Rect => {
    const shape = note.shapes[0];
    return { x: note.target.box.x + shape.x, y: note.target.box.y + shape.y, width: shape.width, height: shape.height };
  };

  it("saves the open note with what was typed, and the same drag draws the next box, whose box is open", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("a");
    const second = await around(team(page));
    await clearOfComment(page, second);
    await drawMark(page, "rect", second);
    // The note before is kept with "a", the new mark is a note already (empty), and its box is open with the next note's number.
    await waitState(page, "commenting");
    const saved = await notes(page);
    expect(saved.map((note) => note.comment)).toEqual(["a", ""]);
    expect(saved[0]!.kind).toBe("drawing");
    expect(await page.locator(".comment").count()).toBe(1);
    expect(await field(page).inputValue()).toBe("");
    expect((await page.locator(".comment .head").textContent())!.trim()).toBe("Note 2");
    // The mark is the one just dragged (the press that closed the first box was its start), and the first note's pin is up.
    const scrollY = await page.evaluate(() => window.scrollY);
    const form = await box(page.locator(".comment"));
    expect(form.x).toBeGreaterThan(second.x2 - 4 - 288);
    await field(page).fill("b");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    const both = await notes(page);
    expect(both.map((note) => note.comment)).toEqual(["a", "b"]);
    const mark = docBox(both[1]!);
    near(mark.x, second.x1);
    near(mark.y, second.y1 + scrollY);
    near(mark.width, second.x2 - second.x1, 6);
    near(mark.height, second.y2 - second.y1, 6);
    expect(await page.locator(".badge").count()).toBe(2);
    // The session was on all along, and still is.
    expect(await adding(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  it("keeps the note when nothing was typed, with an empty comment that shows as (no comment) in the list, the box and the brief", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    const second = await around(team(page));
    await drawMark(page, "rect", second);
    await waitState(page, "commenting");
    expect((await notes(page)).map((note) => note.comment)).toEqual(["", ""]);
    // Another note, then the session ends (Esc closes the box that is open, nothing typed in it, and keeps the note).
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await page.locator(".comment").count()).toBe(0);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect((await notes(page)).length).toBe(2);
    expect(await page.evaluate(() => (window as W).overlay!.getBrief())).toContain("> (no comment)");
    await page.locator(".notes-list").click();
    await waitState(page, "viewing");
    expect((await page.locator(".list .pick .snip").first().textContent())!.trim()).toBe("(no comment)");
    await page.locator(".list .pick").first().click();
    await page.locator(".card").waitFor();
    expect((await page.locator(".card .text").textContent())!.trim()).toBe("(no comment)");
    expect(errors).toEqual([]);
  });

  for (const [tool, name] of [
    ["freehand", "Pen"],
    ["ellipse", "Oval"],
  ] as const) {
    it(`does the same with the ${name}: the stroke that closes the box is the next mark`, async () => {
      const { page, errors } = await open();
      await firstMark(page, tool);
      await page.keyboard.type("first");
      const second = await around(team(page));
      await drawMark(page, tool, second);
      await waitState(page, "commenting");
      expect((await notes(page)).map((note) => note.comment)).toEqual(["first", ""]);
      expect(await field(page).inputValue()).toBe("");
      // The tool is still the one chosen.
      expect(await page.locator(`.dock [data-tool="${tool}"]`).getAttribute("aria-pressed")).toBe("true");
      await field(page).fill("second");
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      const saved = await notes(page);
      expect(saved.map((note) => note.comment)).toEqual(["first", "second"]);
      expect(saved.map((note) => note.shapes[0].type)).toEqual(tool === "freehand" ? ["freehand", "freehand"] : ["ellipse", "ellipse"]);
      expect(errors).toEqual([]);
    });
  }

  it("does the same with Highlight: selecting text while a box is open adds that note and opens the new highlight's box", async () => {
    const { page, errors } = await open();
    await page.evaluate(() => (window as W).overlay!.startHighlighting());
    await waitState(page, "highlighting");
    /**
     * Select the first line's worth of text of the nth paragraph with the mouse. `scroll`: bring it to mid-window first (the
     * site's bar is sticky at the top, and the dock is at the bottom); not while a box is open, whose place is the window's.
     */
    const select = async (n: number, scroll = false): Promise<void> => {
      const paragraph = page.locator("article p").nth(n);
      if (scroll) await paragraph.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const r = await box(paragraph);
      await page.mouse.move(r.x + 2, r.y + 8);
      await page.mouse.down();
      await page.mouse.move(r.x + 260, r.y + 8, { steps: 6 });
      await page.mouse.up();
    };
    await select(0, true);
    await waitState(page, "commenting");
    await page.keyboard.type("quote one");
    // (A paragraph further down: the box of the first is beside it, over the next two.)
    await select(6);
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 2);
    await waitState(page, "commenting");
    const saved = await notes(page);
    expect(saved.map((note) => [note.kind, note.comment])).toEqual([
      ["highlight", "quote one"],
      ["highlight", ""],
    ]);
    expect(await field(page).inputValue()).toBe("");
    expect((await page.locator(".comment .head").textContent())!.trim()).toBe("Note 2");
    expect(await page.locator(".comment").count()).toBe(1);
    await page.keyboard.type("quote two");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "highlighting");
    const both = await notes(page);
    expect(both.map((note) => note.comment)).toEqual(["quote one", "quote two"]);
    expect(both[0]!.words).not.toBe(both[1]!.words);
    expect(await adding(page)).toBe(true);
    // A drag of the box over the page does not read the old selection again as a new highlight.
    await select(3, true);
    await waitState(page, "commenting");
    const head = await box(page.locator(".comment .head"));
    await page.mouse.move(head.x + 90, head.y + 6);
    await page.mouse.down();
    await page.mouse.move(head.x + 90, head.y + 220, { steps: 6 });
    await page.mouse.up();
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(3);
    expect(errors).toEqual([]);
  });

  it("still resizes and moves the open mark from its handles and its stroke, and starts no mark", async () => {
    const { page, errors } = await open();
    const corners = await firstMark(page);
    await page.keyboard.type("kept");
    const before = await box(page.locator(".comment"));
    // The bottom-right handle: a resize, and the box stays open with what was typed.
    await page.mouse.move(corners.x2, corners.y2);
    await page.mouse.down();
    await page.mouse.move(corners.x2 + 60, corners.y2 + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(1);
    expect(await field(page).inputValue()).toBe("kept");
    // The stroke's left edge: a move, and the comment box follows it.
    const mid = { x: corners.x1, y: corners.y1 + (corners.y2 - corners.y1) * 0.25 };
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x - 30, mid.y + 20, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(1);
    near((await box(page.locator(".comment"))).x, before.x - 30, 8);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    const [note] = await notes(page);
    expect(note!.comment).toBe("kept");
    const saved = docBox(note!);
    near(saved.width, corners.x2 - corners.x1 + 60, 6);
    near(saved.height, corners.y2 - corners.y1 + 40, 6);
    near(saved.x, corners.x1 - 30, 4);
    expect(errors).toEqual([]);
  });

  it("leaves the box and its text alone for a click in it, and Esc keeps the second note: one Undo takes the second, then the first", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    // A click in the field and a press on the box's header are the box's: no mark starts, the box stays.
    await field(page).click();
    await page.keyboard.type("a");
    await page.mouse.click((await box(page.locator(".comment .head"))).x + 100, (await box(page.locator(".comment .head"))).y + 6);
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(1);
    expect(await field(page).inputValue()).toBe("a");
    // The next mark: the first is kept, the second's box is open.
    const second = await around(team(page));
    await drawMark(page, "rect", second);
    await waitState(page, "commenting");
    await page.keyboard.type("draft");
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    // Esc closes the box and keeps both notes, with their pins.
    await waitComments(page, ["a", "draft"]);
    expect(await page.locator(".comment").count()).toBe(0);
    expect(await adding(page)).toBe(true);
    expect(await page.locator(".badge").count()).toBe(2);
    // One step each: Undo takes the second note, then the first.
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 2");
    await page.keyboard.press("Control+z");
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 1);
    expect((await notes(page))[0]!.comment).toBe("a");
    await page.keyboard.press("Control+z");
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 0);
    expect(await disabled(undo(page))).toBe(true);
    expect(await disabled(redo(page))).toBe(false);
    await page.keyboard.press("Control+Shift+z");
    await page.keyboard.press("Control+Shift+z");
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 2);
    expect((await notes(page)).map((note) => note.comment)).toEqual(["a", "draft"]);
    expect(errors).toEqual([]);
  });

  it("undoes the notes made this way one at a time, newest first", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("one");
    await drawMark(page, "rect", await around(team(page)));
    await waitState(page, "commenting");
    await page.keyboard.type("two");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    expect((await notes(page)).map((note) => note.comment)).toEqual(["one", "two"]);
    await page.keyboard.press("Control+z");
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 1);
    expect((await notes(page))[0]!.comment).toBe("one");
    await page.keyboard.press("Control+z");
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 0);
    expect(errors).toEqual([]);
  });

  it("loses no key typed right after the second mark is drawn", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("x");
    const second = await around(team(page));
    await drawMark(page, "rect", second);
    // Typed at once, with no wait for the box: the letters are Pen, Oval, Box and Highlight's keys, and none switches a tool.
    await page.keyboard.type("vhbop kept");
    await waitState(page, "commenting");
    expect(await field(page).inputValue()).toBe("vhbop kept");
    expect(await page.locator('.dock [data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");
    await waitComments(page, ["x", "vhbop kept"]);
    expect(errors).toEqual([]);
  });

  it("starts nothing from a press on the page with Select, whatever box is open", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("one");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    // Select, and the note's own box opened from its pin.
    await page.locator('.dock [data-tool="select"]').click();
    await page.locator('.badge[aria-label="Open note 1"]').click();
    await page.locator(".card").waitFor();
    const spot = await around(team(page), 6);
    await page.mouse.move(spot.x1, spot.y1);
    await page.mouse.down();
    await page.mouse.move(spot.x2, spot.y2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    expect(await state(page)).toBe("drawing");
    expect(await page.locator(".comment").count()).toBe(0);
    expect((await notes(page)).map((note) => note.comment)).toEqual(["one"]);
    expect(await adding(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  it("leaves the page its own presses outside an adding session; with a box open the press that starts the next mark is the overlay's", async () => {
    const { page, errors } = await open();
    // The presses the page itself gets (not the overlay's own: to the window they come from its host).
    await page.evaluate(() => {
      (window as any).__downs = 0;
      window.addEventListener(
        "mousedown",
        (event) => {
          if (event.target !== document.querySelector("doodl-notes")) (window as any).__downs++;
        },
        true,
      );
    });
    const downs = () => page.evaluate(() => (window as any).__downs as number);
    // Idle: the page has its press.
    const spot = await box(team(page));
    await page.mouse.click(spot.x + 5, spot.y + 5);
    expect(await downs()).toBe(1);
    expect(await state(page)).toBe("idle");
    expect(await adding(page)).toBe(false);
    // A session with a box open: nothing of the next mark's press reaches the page.
    await firstMark(page);
    expect(await downs()).toBe(1);
    await drawMark(page, "rect", await around(team(page)));
    await waitState(page, "commenting");
    expect(await downs()).toBe(1);
    expect(errors).toEqual([]);
  });

  // ── Picking a tool while a box is open ──
  /** The tools' own cursors, told by their hot spot and the browser's cursor after the comma. */
  const CROSS = /^url\(.*\) 10 10, crosshair$/;
  const MARKER = /^url\(.*\) 6 21, text$/;
  const ARROW = /^url\(.*\) 3 3, default$/;
  /** What the pointer shows over this point (the overlay's element, or the page's), after moving it there. */
  const cursorAt = async (page: Page, x: number, y: number) => {
    await page.mouse.move(x, y);
    return page.evaluate(
      ([px, py]) => {
        const top = document.elementFromPoint(px!, py!);
        const inner = top?.localName === "doodl-notes" ? top.shadowRoot!.elementFromPoint(px!, py!) : null;
        return { cursor: getComputedStyle((inner ?? top)!).cursor, overlay: inner !== null };
      },
      [x, y],
    );
  };
  const pressed = (page: Page, tool: string) => page.locator(`.dock [data-tool="${tool}"]`).getAttribute("aria-pressed");
  /** Take the focus off the box's field without a press on the page (a press there starts the next mark). */
  const blurField = (page: Page) => page.evaluate(() => (document.querySelector("doodl-notes")!.shadowRoot!.activeElement as HTMLElement | null)?.blur());

  it("switches the tool for the next mark from the dock while a box is open: the box stays, and the next mark closes it with its text", async () => {
    const { page, errors } = await open();
    await firstMark(page, "rect");
    await page.keyboard.type("box note");
    await page.locator('.dock [data-tool="ellipse"]').click();
    // The tool changed, and nothing else: the box is open, with its text and the caret in it (the note is the one it was).
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(await pressed(page, "rect")).toBe("false");
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).map((note) => note.shapes[0].type)).toEqual(["rect"]);
    expect(await field(page).inputValue()).toBe("box note");
    await page.keyboard.type("!");
    expect(await field(page).inputValue()).toBe("box note!");
    // The pointer over empty page is the Oval's, and the open mark is still the box's to move.
    expect(await cursorAt(page, 700, 60)).toEqual({ cursor: expect.stringMatching(CROSS), overlay: true });
    // The next mark is an oval, and the box note has what was typed by the press that started it.
    await drawMark(page, "ellipse", await around(team(page)));
    await waitState(page, "commenting");
    const saved = await notes(page);
    expect(saved.map((note) => [note.comment, note.shapes[0].type])).toEqual([
      ["box note!", "rect"],
      ["", "ellipse"],
    ]);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    expect((await notes(page)).map((note) => note.shapes[0].type)).toEqual(["rect", "ellipse"]);
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("shows the Pen's ring over empty page once the Pen is picked with a box open", async () => {
    const { page, errors } = await open();
    await firstMark(page, "rect");
    await page.locator('.dock [data-tool="freehand"]').click();
    const over = await cursorAt(page, 700, 60);
    expect(over.overlay).toBe(true);
    expect(over.cursor).toMatch(/^url\(/);
    await drawMark(page, "freehand", await around(team(page)));
    await waitState(page, "commenting");
    expect((await notes(page)).map((note) => note.shapes[0].type)).toEqual(["rect", "freehand"]);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(errors).toEqual([]);
  });

  it("switches the tool with its key while a box is open, unless the focus is in the box's field, where the letter is text", async () => {
    const { page, errors } = await open();
    await firstMark(page, "rect");
    // In the field: "o" and "p" are text, and the tool is still the Box.
    await page.keyboard.type("opo");
    expect(await field(page).inputValue()).toBe("opo");
    expect(await pressed(page, "rect")).toBe("true");
    // Out of it: O picks the Oval, and the box stays open.
    await blurField(page);
    await page.keyboard.press("o");
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(1);
    expect(await field(page).inputValue()).toBe("opo");
    // The colour keys are not for a note being written.
    await page.keyboard.press("5");
    expect(await page.locator('.dock .swatch[aria-pressed="true"]').getAttribute("title")).toMatch(/^Red/);
    await drawMark(page, "ellipse", await around(team(page)));
    await waitState(page, "commenting");
    expect((await notes(page)).map((note) => [note.comment, note.shapes[0].type])).toEqual([
      ["opo", "rect"],
      ["", "ellipse"],
    ]);
    // Back in the new box's field the keys are text again.
    await page.keyboard.type("b");
    expect(await field(page).inputValue()).toBe("b");
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("picks Select with a box open: the box stays, and a press on empty page closes it and draws nothing", async () => {
    const { page, errors } = await open();
    await firstMark(page, "rect");
    await page.keyboard.type("keep me");
    await page.locator('.dock [data-tool="select"]').click();
    expect(await pressed(page, "select")).toBe("true");
    expect(await state(page)).toBe("commenting");
    expect(await field(page).inputValue()).toBe("keep me");
    expect(await page.locator(".comment").count()).toBe(1);
    // A drag on empty page: the press is outside the box, which closes with its text; no mark is made.
    await drawMark(page, "rect", await around(team(page)));
    await page.waitForTimeout(150);
    expect(await state(page)).toBe("drawing");
    expect(await page.locator(".comment").count()).toBe(0);
    expect((await notes(page)).map((note) => note.comment)).toEqual(["keep me"]);
    expect(await pressed(page, "select")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("picks Highlight with a drawing's box open: the page takes the presses, and the next selection of text saves the drawing and opens the highlight's box", async () => {
    const { page, errors } = await open();
    const corners = await firstMark(page, "rect");
    await page.keyboard.type("the box");
    await page.locator('.dock [data-tool="highlight"]').click();
    expect(await pressed(page, "highlight")).toBe("true");
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(1);
    // The page is the pointer's now, outside the mark: the marker's cursor on it, no canvas over it.
    expect(await cursorAt(page, 400, 200)).toEqual({ cursor: expect.stringMatching(MARKER), overlay: false });
    // The mark and its handles are still the canvas's.
    expect((await cursorAt(page, corners.x1, (corners.y1 + corners.y2) / 2)).overlay).toBe(true);
    // Select some text, away from the box: the "Pricing" heading, above the plans.
    const heading = await box(page.locator("#pricing"));
    await page.mouse.move(heading.x + 2, heading.y + 18);
    await page.mouse.down();
    await page.mouse.move(heading.x + 70, heading.y + 18, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 2);
    await waitState(page, "commenting");
    expect((await notes(page)).map((note) => [note.kind, note.comment])).toEqual([
      ["drawing", "the box"],
      ["highlight", ""],
    ]);
    expect(await field(page).inputValue()).toBe("");
    expect((await page.locator(".comment .head").textContent())!.trim()).toBe("Note 2");
    await page.keyboard.type("the quote");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "highlighting");
    expect((await notes(page)).map((note) => [note.kind, note.comment])).toEqual([
      ["drawing", "the box"],
      ["highlight", "the quote"],
    ]);
    expect(errors).toEqual([]);
  });

  it("picks a drawing tool with a highlight's box open, and the next mark is drawn with it", async () => {
    const { page, errors } = await open();
    await page.evaluate(() => (window as W).overlay!.startHighlighting());
    await waitState(page, "highlighting");
    const paragraph = page.locator("article p").nth(0);
    await paragraph.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const p = await box(paragraph);
    await page.mouse.move(p.x + 2, p.y + 8);
    await page.mouse.down();
    await page.mouse.move(p.x + 260, p.y + 8, { steps: 6 });
    await page.mouse.up();
    await waitState(page, "commenting");
    await page.keyboard.type("a quote");
    await page.locator('.dock [data-tool="ellipse"]').click();
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(1);
    expect(await field(page).inputValue()).toBe("a quote");
    // An oval, drawn clear of the box (a paragraph further down, in the window as it is).
    await drawMark(page, "ellipse", await around(page.locator("article p").nth(7), 4));
    await waitState(page, "commenting");
    expect((await notes(page)).map((note) => [note.kind, note.comment])).toEqual([
      ["highlight", "a quote"],
      ["drawing", ""],
    ]);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    expect((await notes(page)).map((note) => [note.kind, note.shapes[0]?.type])).toEqual([
      ["highlight", undefined],
      ["drawing", "ellipse"],
    ]);
    expect(errors).toEqual([]);
  });

  it("scrolls the page with the wheel while a drawing's box is open, and the box follows its mark", async () => {
    const { page, errors } = await open();
    const corners = await firstMark(page, "rect");
    const [formBefore, scrollBefore] = [await box(page.locator(".comment")), await page.evaluate(() => window.scrollY)];
    await page.mouse.move(700, 60);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction((was) => window.scrollY > was + 100, scrollBefore);
    await page.waitForTimeout(150);
    const moved = (await page.evaluate(() => window.scrollY)) - scrollBefore;
    // The page moved, the box is still open, and it is where the mark is now (it went up with the page).
    expect(await state(page)).toBe("commenting");
    near((await box(page.locator(".comment"))).y, formBefore.y - moved, 6);
    // So is the mark: a press on its edge still moves it, not the page's press.
    const edge = { x: corners.x1, y: corners.y1 - moved + (corners.y2 - corners.y1) * 0.25 };
    await page.mouse.move(edge.x, edge.y);
    await page.mouse.down();
    await page.mouse.move(edge.x - 20, edge.y + 10, { steps: 6 });
    await page.mouse.up();
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(1);
    expect(errors).toEqual([]);
  });

  /** A highlight of the "Pricing" heading, its box open (Highlight, by the mouse). */
  async function highlightHeading(page: Page): Promise<Rect> {
    await page.evaluate(() => (window as W).overlay!.startHighlighting());
    await waitState(page, "highlighting");
    const heading = await box(page.locator("#pricing"));
    await page.mouse.move(heading.x + 2, heading.y + 18);
    await page.mouse.down();
    await page.mouse.move(heading.x + 70, heading.y + 18, { steps: 6 });
    await page.mouse.up();
    await waitState(page, "commenting");
    return heading;
  }

  it("goes back to selecting when Select is picked after a drawing tool over a highlight's box: a press on the page draws nothing", async () => {
    const { page, errors } = await open();
    await highlightHeading(page);
    await page.keyboard.type("the quote");
    await page.locator('.dock [data-tool="rect"]').click();
    expect(await cursorAt(page, 700, 60)).toEqual({ cursor: expect.stringMatching(CROSS), overlay: true });
    await page.locator('.dock [data-tool="select"]').click();
    expect(await pressed(page, "select")).toBe("true");
    // The arrow over empty page, not the Box's cross, and a drag there makes no mark: it closes the box, with its text.
    expect(await cursorAt(page, 700, 60)).toEqual({ cursor: expect.stringMatching(ARROW), overlay: true });
    expect(await state(page)).toBe("commenting");
    expect(await field(page).inputValue()).toBe("the quote");
    await drawMark(page, "rect", await around(team(page)));
    await page.waitForTimeout(150);
    expect(await cursorAt(page, 700, 60)).toEqual({ cursor: expect.stringMatching(ARROW), overlay: true });
    expect(await state(page)).toBe("drawing");
    // The highlight is the only note, and the session goes on in Select.
    expect((await notes(page)).map((note) => [note.kind, note.comment])).toEqual([["highlight", "the quote"]]);
    expect(await pressed(page, "select")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("keeps the focus in the box's field through a mouse press on a tool in the dock", async () => {
    const { page, errors } = await open();
    await firstMark(page, "rect");
    await page.keyboard.type("ab");
    const inField = () => page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.localName);
    expect(await inField()).toBe("textarea");
    const oval = await box(page.locator('.dock [data-tool="ellipse"]'));
    await page.mouse.move(oval.x + oval.width / 2, oval.y + oval.height / 2);
    await page.mouse.down();
    // At the press itself, not only after the click: no browser may give the button the focus.
    expect(await inField()).toBe("textarea");
    await page.mouse.up();
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(await inField()).toBe("textarea");
    // The next letters are the comment's, whatever they are (space would scroll the page, "o" would pick a tool).
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await page.keyboard.type(" op v");
    expect(await field(page).inputValue()).toBe("ab op v");
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("with Highlight over a drawing's box, a text selection that ends over the mark still ends: the mouse-up reaches the page", async () => {
    const { page, errors } = await open();
    const corners = await firstMark(page, "rect");
    await page.keyboard.type("the drawing");
    await page.locator('.dock [data-tool="highlight"]').click();
    const heading = await box(page.locator("#pricing"));
    await page.mouse.move(heading.x + 2, heading.y + 18);
    await page.mouse.down();
    // Down to the mark's left edge and onto it, the button held all the way.
    await page.mouse.move(corners.x1, (corners.y1 + corners.y2) / 2, { steps: 12 });
    await page.mouse.up();
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 2);
    await waitState(page, "commenting");
    expect((await notes(page)).map((note) => [note.kind, note.comment])).toEqual([
      ["drawing", "the drawing"],
      ["highlight", ""],
    ]);
    expect((await page.locator(".comment .head").textContent())!.trim()).toBe("Note 2");
    expect(errors).toEqual([]);
  });

  it("with Highlight over a drawing's box, the mark is the canvas's again when the page scrolls it under a pointer that did not move", async () => {
    const { page, errors } = await open();
    const corners = await firstMark(page, "rect");
    await page.locator('.dock [data-tool="highlight"]').click();
    // Over empty page above the mark, on the line its left edge will reach when the page scrolls 120 px.
    const spot = { x: corners.x1, y: corners.y1 - 90 };
    expect((await cursorAt(page, spot.x, spot.y)).overlay).toBe(false);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction((was) => window.scrollY > was + 100, scrollBefore);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await page.waitForTimeout(100);
    // (The pointer is where it was: nothing moved it.)
    const over = await page.evaluate(
      ([x, y]) => {
        const top = document.elementFromPoint(x!, y!);
        return top?.localName === "doodl-notes" && top.shadowRoot!.elementFromPoint(x!, y!)?.localName === "canvas";
      },
      [spot.x, spot.y],
    );
    expect(over).toBe(true);
    expect(errors).toEqual([]);
  });
});
