/**
 * Select, reshaping a mark, and undo and redo, in real Chromium with real input:
 * - the tools in order (Select, Highlight, Box, Oval, Pen) and V for Select;
 * - a mark just drawn is selected: it can be moved and resized before Add note, the comment box follows it, and keys
 *   typed right after the mouse-up are not lost;
 * - with Select, a click on a note's mark selects it: dragging moves it, a handle resizes it, the pin and the note's box
 *   follow, the saved note has the new geometry and survives a reload; Esc deselects; the page gets no click;
 * - moving or resizing the mark of a note that was not found with Select anchors it again (there is no "Adjust mark");
 * - undo and redo for every step (add, delete, delete all, edit the text on the page, colour, pin, move and resize a
 *   mark), from the buttons and from Ctrl/⌘+Z, Shift+Ctrl/⌘+Z and Ctrl+Y; per visit; named and announced.
 * With `DOODL_SHOTS_DIR` set it also saves screenshots (light and dark). See `vitest.e2e.config.ts` for how to run it.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  adding: boolean;
  getDocument(): { notes: Array<Record<string, any>> };
}
type W = Window & { overlay?: Handle; __clicks?: number };
type Rect = { x: number; y: number; width: number; height: number };

let tryout: { url: string; close(): Promise<void> };
let browser: Browser;
const shots = process.env.DOODL_SHOTS_DIR;

beforeAll(async () => {
  const mod = await import(new URL("../../scripts/try.mjs", import.meta.url).href);
  tryout = await mod.startTry();
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
  if (shots) mkdirSync(shots, { recursive: true });
});

afterAll(async () => {
  await browser?.close();
  await tryout?.close();
});

describe("Select, reshaping marks, undo and redo", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(path = "", { colorScheme = "light" as "light" | "dark" } = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(new URL(path, tryout.url).href);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, context, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');
  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const shot = async (page: Page, name: string) => {
    if (shots) await page.screenshot({ path: join(shots, `${name}.png`) });
  };
  const near = (actual: number, expected: number, within = 3) => expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(within);
  /** What a screen reader is told (the live region). */
  const said = (page: Page) => page.locator('.sr[role="status"]').textContent();
  /** The dock's undo and redo buttons (the idle bar's or the adding bar's: only one is shown). */
  const undo = (page: Page) => page.locator(".dock .undo:visible");
  const redo = (page: Page) => page.locator(".dock .redo:visible");
  const disabled = async (locator: Locator) => (await locator.getAttribute("aria-disabled")) === "true";

  async function startAdding(page: Page): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
  }

  /** A box (the Box tool, already chosen) drawn from the corners of `r`. */
  async function drawBox(page: Page, r: { x1: number; y1: number; x2: number; y2: number }): Promise<void> {
    await page.mouse.move(r.x1, r.y1);
    await page.mouse.down();
    await page.mouse.move(r.x2, r.y2, { steps: 8 });
    await page.mouse.up();
  }
  /** The corners of a box a little outside an element. */
  async function around(target: Locator, pad = 10): Promise<{ x1: number; y1: number; x2: number; y2: number }> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const r = await box(target);
    return { x1: r.x - pad, y1: r.y - pad, x2: r.x + r.width + pad, y2: r.y + r.height + pad };
  }

  /** Add a note: a box round the element, with this comment (the session stays on, in Box). */
  async function addBox(page: Page, target: Locator, comment: string): Promise<{ x1: number; y1: number; x2: number; y2: number }> {
    if ((await state(page)) === "idle") await startAdding(page);
    await page.locator('.dock [data-tool="rect"]').click();
    const corners = await around(target);
    await drawBox(page, corners);
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    return corners;
  }

  /** The document-px box of a saved note's first mark. */
  const docBox = (note: Record<string, any>) => {
    const shape = note.shapes[0];
    return { x: note.target.box.x + shape.x, y: note.target.box.y + shape.y, width: shape.width, height: shape.height };
  };

  async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, release = true): Promise<void> {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    if (release) await page.mouse.up();
  }

  /** A note's pin (the numbered circle), as the box of the note is opened from it. */
  const pinOf = (page: Page, n: number) => page.locator(`.badge[aria-label="Open note ${n}"]`);
  /** Open the box of note `n` the one way there is with Select: click its pin (visible, in view, then clicked). */
  async function openBox(page: Page, n = 1): Promise<void> {
    const pin = pinOf(page, n);
    await pin.waitFor({ state: "visible" });
    await pin.scrollIntoViewIfNeeded();
    await pin.click();
    await page.locator(".card").waitFor();
  }
  /** Two animation frames: what the page and the overlay move on a scroll has moved. */
  const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

  // ── The tools ──
  it("lists the tools Select, Highlight, Box, Oval, Pen, then the colours, undo, redo and Done; V picks Select", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    const names = await page.locator(".dock .group:not([hidden]) > button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? button.firstChild?.textContent));
    expect(names.slice(0, 5)).toEqual(["Select", "Highlight", "Box", "Oval", "Pen"]);
    expect(names.slice(-3)).toEqual(["Undo", "Redo", "Done"]);
    expect(await page.locator(".dock .swatches button").count()).toBe(6);
    expect(await page.locator(".dock .group:not([hidden]) > :is(button, i, div)").evaluateAll((parts) => parts.map((part) => part.className.split(" ")[0]))).toEqual([
      "tool", "tool", "tool", "tool", "tool", "rule", "swatches", "rule", "quiet", "quiet", "primary",
    ]);

    const select = page.locator('.dock [data-tool="select"]');
    // (The tooltip names the key, and for Select the key that holds it too; nothing is written under the icon.)
    expect(await select.getAttribute("title")).toMatch(/^Select \(V, hold (⌘|Ctrl)\)$/);
    expect(await select.textContent()).toBe("");
    expect(await select.getAttribute("aria-keyshortcuts")).toBe("V");
    expect(await select.getAttribute("aria-label")).toBe("Select");
    // (A new session starts with the pen, as before.)
    expect(await page.locator('.dock [data-tool="freehand"]').getAttribute("aria-pressed")).toBe("true");
    expect(await select.getAttribute("aria-pressed")).toBe("false");
    await page.keyboard.press("v");
    expect(await select.getAttribute("aria-pressed")).toBe("true");
    expect(await page.locator('.dock [data-tool="freehand"]').getAttribute("aria-pressed")).toBe("false");
    expect(await state(page)).toBe("drawing");
    for (const [key, tool] of [["h", "highlight"], ["b", "rect"], ["o", "ellipse"], ["p", "freehand"], ["v", "select"]] as const) {
      await page.keyboard.press(key);
      expect(await page.locator(`.dock [data-tool="${tool}"]`).getAttribute("aria-pressed"), key).toBe("true");
    }
    // The idle bar: + then undo and redo, both greyed with nothing done, and the rest, which waits for a note.
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(
      await page.locator(".dock .group:not([hidden]) button").evaluateAll((buttons) => buttons.filter((button) => (button as HTMLElement).checkVisibility()).map((button) => button.getAttribute("aria-label"))),
    ).toEqual([
      "Add note",
      "Undo",
      "Redo",
      "Notes on this page: no notes yet",
      "Show note text: no notes yet",
      "Copy share link: no notes of your own yet",
      "More",
      "Copy for agent: no notes of your own yet",
    ]);
    expect(await disabled(undo(page))).toBe(true);
    expect(await disabled(redo(page))).toBe(true);
    expect(errors).toEqual([]);
  });

  it("starts Add note with the last tool that adds a note, not with Select", async () => {
    const { page } = await open();
    await startAdding(page);
    await page.keyboard.press("b");
    await page.keyboard.press("v");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    expect(await page.locator('.dock [data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");
  });

  // ── A mark just drawn is selected ──
  it("selects the mark just drawn: it can be moved and resized before Add note, the box follows it, and typing right after the mouse-up is kept", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    await page.locator('.dock [data-tool="rect"]').click();
    const corners = await around(cta(page), 12);
    await page.mouse.move(corners.x1, corners.y1);
    await page.mouse.down();
    await page.mouse.move(corners.x2, corners.y2, { steps: 8 });
    await page.mouse.up();
    // Typed at once, with no wait for the box: nothing is lost, and no tool was switched by the keys.
    await page.keyboard.type("vhbop kept");
    await waitState(page, "commenting");
    expect(await page.locator(".comment textarea").inputValue()).toBe("vhbop kept");
    expect(await page.locator('.dock [data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");

    // Move the mark by dragging its edge (handles sit on the corners and the middles of the sides).
    const before = await box(page.locator(".comment"));
    const mid = { x: corners.x1, y: corners.y1 + (corners.y2 - corners.y1) * 0.25 };
    await drag(page, mid, { x: mid.x + 120, y: mid.y + 70 }, false);
    // (While the pointer is down the box and the pin already follow.)
    await page.waitForTimeout(50);
    near((await box(page.locator(".comment"))).x, before.x + 120, 8);
    await page.mouse.up();
    await page.waitForTimeout(100);
    const moved = await box(page.locator(".comment"));
    near(moved.x, before.x + 120, 8);
    near(moved.y, before.y + 70, 8);
    expect(await page.locator(".comment textarea").inputValue()).toBe("vhbop kept");
    expect(await state(page)).toBe("commenting");

    // Resize with the bottom-right corner handle.
    const corner = { x: corners.x2 + 120, y: corners.y2 + 70 };
    await drag(page, corner, { x: corner.x + 60, y: corner.y + 40 });
    await page.waitForTimeout(100);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    const [note] = await notes(page);
    expect(note!.comment).toBe("vhbop kept");
    const saved = docBox(note!);
    const scrollY = await page.evaluate(() => window.scrollY);
    near(saved.x, corners.x1 + 120);
    near(saved.y, corners.y1 + scrollY + 70);
    near(saved.width, corners.x2 - corners.x1 + 60, 6);
    near(saved.height, corners.y2 - corners.y1 + 40, 6);
    // The pin is on the mark's new top-left.
    const pin = await box(page.locator(".badge"));
    near(pin.x + pin.width / 2, corners.x1 + 120, 6);
    expect(errors).toEqual([]);
  });

  it("keeps a note's box and pin together while its mark is dragged, and the pin on the mark when the note is added", async () => {
    const { page } = await open();
    await startAdding(page);
    await page.locator('.dock [data-tool="rect"]').click();
    const corners = await around(cta(page), 12);
    await drawBox(page, corners);
    await waitState(page, "commenting");
    // (A new note's pin is hidden until a later frame gives it its box: measure after it.)
    await frames(page);
    const pinBefore = await box(page.locator(".badge"));
    const mid = { x: corners.x1, y: corners.y1 + (corners.y2 - corners.y1) * 0.25 };
    await drag(page, mid, { x: mid.x + 90, y: mid.y + 50 }, false);
    await page.waitForTimeout(50);
    const pinDuring = await box(page.locator(".badge"));
    near(pinDuring.x, pinBefore.x + 90, 4);
    near(pinDuring.y, pinBefore.y + 50, 4);
    await page.mouse.up();
    await page.waitForTimeout(100);
    const pinAfter = await box(page.locator(".badge"));
    near(pinAfter.x, pinBefore.x + 90, 4);
    near(pinAfter.y, pinBefore.y + 50, 4);
  });

  // ── Select on the marks of notes ──
  /** Add a note round the button, leave adding, and say where its mark is. */
  async function oneNote(page: Page, comment = "Make it stand out") {
    const corners = await addBox(page, cta(page), comment);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    return corners;
  }

  it("moves a note's mark with Select: the pin and the open box follow, the note keeps the new geometry, and it survives a reload", async () => {
    const { page, errors } = await open();
    await page.evaluate(() => {
      (window as W).__clicks = 0;
      // (Only the page's own clicks: one on the overlay is seen from the window as one on its host.)
      document.addEventListener("click", (event) => ((event.target as Element).localName !== "doodl-notes" ? ((window as W).__clicks! += 1) : 0), true);
    });
    const corners = await oneNote(page);
    const first = (await notes(page))[0]!;
    const start = docBox(first);

    await startAdding(page);
    await page.keyboard.press("v");
    // Nothing is selected yet: no box. Clicking empty page does nothing to the page.
    expect(await page.locator(".card").count()).toBe(0);
    await page.mouse.click(700, 120);
    expect(await page.evaluate(() => (window as W).__clicks)).toBe(0);
    expect(await state(page)).toBe("drawing");

    const mid = { x: corners.x1, y: corners.y1 + (corners.y2 - corners.y1) * 0.25 };
    await page.mouse.click(mid.x, mid.y);
    // Selected (to move and resize), and no box: the note's pin opens it.
    expect(await page.locator(".card").count()).toBe(0);
    await openBox(page);
    expect(await page.locator(".card .text").textContent()).toBe("Make it stand out");
    // (The clicks that made the note were the overlay's own: only the page's count from here.)
    await page.evaluate(() => ((window as W).__clicks = 0));
    const pinBefore = await box(page.locator(".badge"));
    const cardBefore = await box(page.locator(".card"));

    await drag(page, mid, { x: mid.x + 100, y: mid.y + 60 }, false);
    await page.waitForTimeout(50);
    // (Live: the pin and the box are already moving.)
    near((await box(page.locator(".badge"))).x, pinBefore.x + 100, 5);
    await page.mouse.up();
    await page.waitForTimeout(150);
    const pinAfter = await box(page.locator(".badge"));
    near(pinAfter.x, pinBefore.x + 100, 5);
    near(pinAfter.y, pinBefore.y + 60, 5);
    const cardAfter = await box(page.locator(".card"));
    near(cardAfter.x, cardBefore.x + 100, 12);
    near(cardAfter.y, cardBefore.y + 60, 12);
    // The page got no click from any of it.
    expect(await page.evaluate(() => (window as W).__clicks)).toBe(0);

    const saved = docBox((await notes(page))[0]!);
    near(saved.x, start.x + 100, 2);
    near(saved.y, start.y + 60, 2);
    near(saved.width, start.width, 1);
    expect((await notes(page))[0]!.id).toBe(first.id);

    // Esc deselects (the box goes, the session stays); the next Esc ends the session.
    await page.keyboard.press("Escape");
    await page.locator(".card").waitFor({ state: "detached" });
    expect(await state(page)).toBe("drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");

    // Idle again: the mark takes no click, so the page's button does.
    await cta(page).scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);

    // Through a reload the note keeps its new place.
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await page.locator(".badge").waitFor();
    const reloaded = docBox((await notes(page))[0]!);
    near(reloaded.x, start.x + 100, 2);
    const pinReloaded = await box(page.locator(".badge"));
    const scrollY = await page.evaluate(() => window.scrollY);
    near(pinReloaded.x + pinReloaded.width / 2, start.x + 100, 6);
    near(pinReloaded.y + pinReloaded.height / 2, start.y + 60 - scrollY, 6);
    expect(errors).toEqual([]);
  });

  it("resizes a note's mark with a handle, and the note is anchored where the mark is now", async () => {
    const { page } = await open();
    const corners = await oneNote(page);
    const start = docBox((await notes(page))[0]!);
    await startAdding(page);
    await page.keyboard.press("v");
    await page.mouse.click(corners.x1, (corners.y1 + corners.y2) / 2);
    expect(await page.locator(".card").count()).toBe(0);
    await drag(page, { x: corners.x2, y: corners.y2 }, { x: corners.x2 + 70, y: corners.y2 + 30 });
    await page.waitForTimeout(150);
    const saved = docBox((await notes(page))[0]!);
    near(saved.x, start.x, 3);
    near(saved.width, start.width + 70, 4);
    near(saved.height, start.height + 30, 4);
  });

  it("with Select, clicking a mark only selects it: the note's box opens from its pin (the circle), and from nothing else, while adding and at rest", async () => {
    const { page, errors } = await open();
    await oneNote(page, "First");
    await addBox(page, page.locator("h1"), "Second");
    await page.keyboard.press("v");
    expect(await page.locator('.dock [data-tool="select"]').getAttribute("aria-pressed")).toBe("true");
    const head = async () => ((await page.locator(".card .head .name").textContent()) ?? "");

    // A click on a mark selects it (to move and resize): no box, the session goes on, and the Delete key has a target.
    const first = await around(cta(page), 10);
    await frames(page);
    const onMark = { x: first.x1, y: first.y1 + (first.y2 - first.y1) * 0.25 };
    await page.mouse.click(onMark.x, onMark.y);
    expect(await page.locator(".card").count()).toBe(0);
    expect(await state(page)).toBe("drawing");
    await page.mouse.click(onMark.x, onMark.y);
    expect(await page.locator(".card").count()).toBe(0);
    // A drag of it moves it (a selection is for that), and still opens no box.
    await drag(page, onMark, { x: onMark.x + 30, y: onMark.y + 20 });
    await page.waitForTimeout(100);
    expect(await page.locator(".card").count()).toBe(0);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: move mark of note 1");

    // Its pin opens the box, with the mark selected (the pin is an ordinary button to the user: a click is enough).
    await pinOf(page, 1).click();
    await page.locator(".card").waitFor();
    expect(await head()).toBe("Note 1");
    expect(await page.locator(".card .text").textContent()).toBe("First");
    expect(await state(page)).toBe("drawing");
    // The other pin: its box replaces the first.
    await pinOf(page, 2).scrollIntoViewIfNeeded();
    await pinOf(page, 2).click();
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".card .head .name")?.textContent === "Note 2");
    expect(await page.locator(".card").count()).toBe(1);
    // Esc closes the box (and deselects); the session stays.
    await page.keyboard.press("Escape");
    await page.locator(".card").waitFor({ state: "detached" });
    expect(await state(page)).toBe("drawing");
    // Selecting a mark while a box is open takes the box away: the selection is what it was for.
    await pinOf(page, 1).scrollIntoViewIfNeeded();
    await pinOf(page, 1).click();
    await page.locator(".card").waitFor();
    const other = await around(page.locator("h1"), 10);
    await frames(page);
    await page.mouse.click(other.x1, other.y1 + (other.y2 - other.y1) * 0.25);
    await page.locator(".card").waitFor({ state: "detached" });
    expect(await state(page)).toBe("drawing");
    // With another tool a pin opens nothing, as before.
    await page.keyboard.press("p");
    await pinOf(page, 1).scrollIntoViewIfNeeded();
    await pinOf(page, 1).click({ force: true });
    expect(await page.locator(".card").count()).toBe(0);
    expect(await state(page)).toBe("drawing");

    // At rest the pin opens the note's box, as it always did.
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await pinOf(page, 1).scrollIntoViewIfNeeded();
    await pinOf(page, 1).click();
    await page.locator(".card").waitFor();
    expect(await head()).toBe("Note 1");
    expect(errors).toEqual([]);
  });

  it("never takes a page click while idle, and a click on the page with Select active changes nothing", async () => {
    const { page } = await open();
    await page.evaluate(() => {
      (window as W).__clicks = 0;
      // (Only the page's own clicks: one on the overlay is seen from the window as one on its host.)
      document.addEventListener("click", (event) => ((event.target as Element).localName !== "doodl-notes" ? ((window as W).__clicks! += 1) : 0), true);
    });
    const corners = await oneNote(page);
    // Idle: a click through the mark reaches the page.
    await page.mouse.click(corners.x1, (corners.y1 + corners.y2) / 2);
    expect(await page.evaluate(() => (window as W).__clicks)).toBe(1);
    await startAdding(page);
    await page.keyboard.press("v");
    await page.mouse.click(corners.x1 - 200, corners.y1);
    expect(await page.evaluate(() => (window as W).__clicks)).toBe(1);
    expect((await notes(page)).length).toBe(1);
  });

  it("cancels a move and a resize with Esc: the marks go back, the selection stays, and the release changes nothing", async () => {
    const { page, errors } = await open();
    const corners = await oneNote(page);
    const saved = JSON.stringify((await notes(page))[0]);
    await startAdding(page);
    await page.keyboard.press("v");
    const grab = { x: corners.x1, y: corners.y1 + (corners.y2 - corners.y1) * 0.25 };
    await page.mouse.click(grab.x, grab.y);
    await openBox(page);
    const pin = await box(page.locator(".badge"));
    const card = await box(page.locator(".card"));
    const unchanged = async (what: string) => {
      await page.waitForTimeout(150);
      expect(JSON.stringify((await notes(page))[0]), `${what}: the note`).toBe(saved);
      expect(await undo(page).getAttribute("aria-label"), `${what}: no step added`).toBe("Undo: add note 1");
      // The selection is kept: its box is still open, and the pin and the box are where they were.
      expect(await page.locator(".card").count(), `${what}: the selection`).toBe(1);
      expect(await state(page)).toBe("drawing");
      near((await box(page.locator(".badge"))).x, pin.x, 2);
      near((await box(page.locator(".badge"))).y, pin.y, 2);
      near((await box(page.locator(".card"))).x, card.x, 2);
      near((await box(page.locator(".card"))).y, card.y, 2);
    };

    // A move.
    await drag(page, grab, { x: grab.x + 120, y: grab.y + 80 }, false);
    await page.waitForTimeout(50);
    near((await box(page.locator(".badge"))).x, pin.x + 120, 5);
    await page.keyboard.press("Escape");
    await page.mouse.move(grab.x + 140, grab.y + 90, { steps: 3 });
    await page.mouse.up();
    await unchanged("move");

    // A resize, with the bottom-right handle.
    await drag(page, { x: corners.x2, y: corners.y2 }, { x: corners.x2 + 60, y: corners.y2 + 40 }, false);
    await page.waitForTimeout(50);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await unchanged("resize");

    // The selection was kept: the next Esc deselects, and the one after ends the session.
    await page.keyboard.press("Escape");
    await page.locator(".card").waitFor({ state: "detached" });
    expect(await state(page)).toBe("drawing");
    expect(errors).toEqual([]);
  });

  for (const key of ["Delete", "Backspace"]) {
    it(`deletes the note whose mark is selected with ${key}, as one step of the history, and only under the key rules`, async () => {
      const { page, errors } = await open();
      const corners = await oneNote(page);
      await startAdding(page);
      await page.keyboard.press("v");
      // Nothing selected: the key does nothing.
      await page.keyboard.press(key);
      expect((await notes(page)).length).toBe(1);
      await page.mouse.click(corners.x1, corners.y1 + (corners.y2 - corners.y1) * 0.25);
      expect(await page.locator(".card").count()).toBe(0);
      await openBox(page);

      // The focus in a field of the site: the key is the site's.
      await page.locator("#search").fill("abc");
      await page.locator("#search").focus();
      await page.keyboard.press(key);
      expect((await notes(page)).length).toBe(1);
      expect(await page.locator("#search").inputValue()).toBe(key === "Backspace" ? "ab" : "abc");

      // The focus on the dock: the note goes, in one step, and the session stays on.
      await page.locator('.dock [data-tool="select"]').focus();
      await page.keyboard.press(key);
      expect((await notes(page)).length).toBe(0);
      expect(await page.locator(".card").count()).toBe(0);
      expect(await state(page)).toBe("drawing");
      expect(await undo(page).getAttribute("aria-label")).toBe("Undo: delete note 1");
      await undo(page).click();
      expect((await notes(page)).map((note) => note.comment)).toEqual(["Make it stand out"]);
      expect(errors).toEqual([]);
    });
  }

  it("keeps Backspace and Delete for the text in the comment box and in a note's edited comment", async () => {
    const { page } = await open();
    await oneNote(page);
    await startAdding(page);
    await page.locator('.dock [data-tool="rect"]').click();
    await drawBox(page, await around(page.locator("h1"), 10));
    await waitState(page, "commenting");
    await page.keyboard.type("abc");
    await page.keyboard.press("Backspace");
    expect(await page.locator(".comment textarea").inputValue()).toBe("ab");
    await page.keyboard.press("Home");
    await page.keyboard.press("Delete");
    expect(await page.locator(".comment textarea").inputValue()).toBe("b");
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(2);

    // A selected mark's box, with its comment being edited.
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await page.keyboard.press("v");
    expect(await page.locator('.dock [data-tool="select"]').getAttribute("aria-pressed")).toBe("true");
    const at = await around(cta(page), 10);
    // (`around` scrolled the button into view: wait for the marks and the pins to follow before the click.)
    await frames(page);
    await page.mouse.click(at.x1, at.y1 + (at.y2 - at.y1) * 0.25);
    expect(await page.locator(".card").count()).toBe(0);
    await openBox(page, 1);
    await page.locator(".card .text").click();
    await page.locator(".card textarea").fill("hello");
    await page.keyboard.press("Backspace");
    expect(await page.locator(".card textarea").inputValue()).toBe("hell");
    expect((await notes(page)).length).toBe(2);
  });

  // ── A note that was not found ──
  it("anchors a note that was not found again when its mark is moved with Select; the note's box has no Adjust mark", async () => {
    const { page, errors } = await open();
    const corners = await oneNote(page, "Lost soon");
    // The button goes: the note is not found, and drawn dashed where it was.
    await cta(page).evaluate((button) => button.remove());
    await page.waitForFunction(() => /1 not found/.test(document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".notes-list")?.getAttribute("aria-label") ?? ""));
    await page.locator(".badge").click();
    await page.locator(".card").waitFor();
    expect(await page.locator(".card .head .muted").textContent()).toBe("not found");
    // No Adjust mark and no Done: Delete only. Escape closes the box.
    expect(await page.locator(".card button:not(.text):not(.swatch)").evaluateAll((all) => all.map((b) => b.textContent))).toEqual(["Delete"]);
    expect(await page.locator(".card button.adjust").count()).toBe(0);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    const old = (await notes(page))[0]!;
    // Select: the mark of the lost note is there (dashed), so it can be picked and moved.
    await startAdding(page);
    await page.keyboard.press("v");
    expect(await page.locator('.dock [data-tool="select"]').getAttribute("aria-pressed")).toBe("true");
    const mid = { x: corners.x1, y: corners.y1 + (corners.y2 - corners.y1) * 0.25 };
    await drag(page, mid, { x: mid.x + 30, y: mid.y + 20 });
    await page.waitForTimeout(150);
    // It anchors to what is under it now, and the status is gone.
    await page.waitForFunction(() => !/not found/.test(document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".notes-list")?.getAttribute("aria-label") ?? "x not found"));
    const fresh = (await notes(page))[0]!;
    expect(fresh.id).toBe(old.id);
    expect(fresh.comment).toBe("Lost soon");
    expect(JSON.stringify(fresh.target.selectors)).not.toBe(JSON.stringify(old.target.selectors));
    expect(await page.locator(".note.lost").count()).toBe(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    // One step: Undo puts the old anchor back.
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: move mark of note 1");
    await undo(page).click();
    expect(JSON.stringify((await notes(page))[0]!.target.selectors)).toBe(JSON.stringify(old.target.selectors));
    expect(errors).toEqual([]);
  });

  it("anchors a note that was not found again when its mark is resized with Select", async () => {
    const { page, errors } = await open();
    const corners = await oneNote(page, "Lost soon");
    const old = (await notes(page))[0]!;
    await cta(page).evaluate((button) => button.remove());
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note.lost") !== null);
    await startAdding(page);
    await page.keyboard.press("v");
    // Pick the mark (a click on its stroke), then drag its bottom-right handle.
    const edge = { x: corners.x1, y: corners.y1 + (corners.y2 - corners.y1) * 0.25 };
    await page.mouse.click(edge.x, edge.y);
    await page.waitForTimeout(100);
    await drag(page, { x: corners.x2, y: corners.y2 }, { x: corners.x2 + 40, y: corners.y2 + 30 });
    await page.waitForTimeout(150);
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note.lost") === null);
    expect(JSON.stringify((await notes(page))[0]!.target.selectors)).not.toBe(JSON.stringify(old.target.selectors));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: resize mark of note 1");
    expect(errors).toEqual([]);
  });

  // ── Undo and redo ──
  it("undoes and redoes every step from the buttons: add, edit the comment, colour, pin, move and resize a mark, delete, delete all", async () => {
    const { page, errors } = await open();
    const live = () => said(page);
    expect(await disabled(undo(page))).toBe(true);
    const corners = await addBox(page, cta(page), "First");
    await addBox(page, page.locator("h1"), "Second");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect((await notes(page)).length).toBe(2);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 2");
    // (The idle bar's tooltip carries the key: at rest it is not written under the icon.)
    expect(await undo(page).getAttribute("title")).toMatch(/^Undo: add note 2 \((⌘Z|Ctrl\+Z)\)$/);
    expect(await disabled(redo(page))).toBe(true);

    await undo(page).click();
    expect((await notes(page)).length).toBe(1);
    expect(await live()).toBe("Undid: add note 2");
    expect(await redo(page).getAttribute("aria-label")).toBe("Redo: add note 2");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 1");
    await redo(page).click();
    expect((await notes(page)).map((n) => n.comment)).toEqual(["First", "Second"]);
    expect(await live()).toBe("Redid: add note 2");
    expect(await disabled(redo(page))).toBe(true);

    // Edit the comment (from the note's box).
    await page.locator(".badge").first().click();
    await page.locator(".card .text").click();
    await page.locator(".card textarea").fill("First, again");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect((await notes(page))[0]!.comment).toBe("First, again");
    // Typing is not a step (the field has its own undo): the last step is still the add.
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 2");
    expect(await disabled(redo(page))).toBe(true);

    // Change the colour.
    await page.locator(".badge").first().click();
    await page.locator('.card .swatch[title="Blue"]').click();
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect((await notes(page))[0]!.color).toBe("#3e63dd");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: change colour of note 1");
    await undo(page).click();
    expect("color" in (await notes(page))[0]!).toBe(false);
    // (The text typed since is not taken back with the colour.)
    expect((await notes(page))[0]!.comment).toBe("First, again");
    await redo(page).click();
    expect((await notes(page))[0]!.color).toBe("#3e63dd");
    expect((await notes(page))[0]!.comment).toBe("First, again");

    // Move the pin.
    const pin = await box(page.locator(".badge").first());
    await drag(page, { x: pin.x + pin.width / 2, y: pin.y + pin.height / 2 }, { x: pin.x + 30, y: pin.y - 30 });
    await page.waitForTimeout(150);
    expect((await notes(page))[0]!.pin).toBeTruthy();
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: move pin of note 1");
    await undo(page).click();
    expect((await notes(page))[0]!.pin).toBeUndefined();
    await redo(page).click();
    expect((await notes(page))[0]!.pin).toBeTruthy();

    // Move and resize a mark, with Select.
    await cta(page).evaluate((element) => element.scrollIntoView({ block: "center" }));
    const at = await around(cta(page), 10);
    const startBox = docBox((await notes(page))[0]!);
    await startAdding(page);
    await page.keyboard.press("v");
    // (A quarter of the way down the left side: the middle of a side is a handle, which resizes.)
    const grab = { x: at.x1, y: at.y1 + (at.y2 - at.y1) * 0.25 };
    await drag(page, grab, { x: grab.x + 40, y: grab.y + 25 });
    await page.waitForTimeout(150);
    near(docBox((await notes(page))[0]!).x, startBox.x + 40, 3);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: move mark of note 1");
    await drag(page, { x: at.x2 + 40, y: at.y2 + 25 }, { x: at.x2 + 90, y: at.y2 + 65 });
    await page.waitForTimeout(150);
    near(docBox((await notes(page))[0]!).width, startBox.width + 50, 4);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: resize mark of note 1");
    // (Undo from the adding bar, with Select on: the mark on the canvas goes back too.)
    await undo(page).click();
    near(docBox((await notes(page))[0]!).width, startBox.width, 3);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: move mark of note 1");
    await undo(page).click();
    near(docBox((await notes(page))[0]!).x, startBox.x, 3);
    await redo(page).click();
    near(docBox((await notes(page))[0]!).x, startBox.x + 40, 3);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");

    // Delete a note (the message offers the same Undo), then everything.
    await page.locator(".badge").nth(1).click();
    await page.locator(".card button.danger").click();
    await waitState(page, "idle");
    expect((await notes(page)).length).toBe(1);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: delete note 2");
    expect(await page.locator(".toast").textContent()).toContain("Note 2 deleted.");
    await page.locator(".toast .act").click();
    expect((await notes(page)).map((n) => n.comment)).toEqual(["First, again", "Second"]);
    expect(await live()).toBe("Undid: delete note 2");
    await redo(page).click();
    expect((await notes(page)).length).toBe(1);
    await undo(page).click();

    await page.locator(".handoff").click();
    await page.locator('[role="menuitem"]', { hasText: "Delete all notes" }).click();
    expect((await notes(page)).length).toBe(0);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: delete all notes");
    await undo(page).click();
    expect((await notes(page)).length).toBe(2);
    await redo(page).click();
    expect((await notes(page)).length).toBe(0);
    // Storage follows: what is saved is what is shown.
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:notes:/") ?? '{"notes":[]}').notes.length)).toBe(0);
    await undo(page).click();
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:notes:/")!).notes.length)).toBe(2);
    expect(errors).toEqual([]);
    // (The mark's corners were used: keep the variable meaningful for a reader.)
    expect(corners.x2).toBeGreaterThan(corners.x1);
  });

  it("undoes and redoes from the keyboard: Ctrl+Z, Shift+Ctrl+Z and Ctrl+Y, while idle and while adding", async () => {
    const { page, errors } = await open();
    await oneNote(page, "One");
    await startAdding(page);
    await page.locator('.dock [data-tool="rect"]').click();
    await addBox(page, page.locator("h1"), "Two");
    expect((await notes(page)).length).toBe(2);
    // While adding, with the focus on the dock.
    await page.keyboard.press("Control+z");
    expect((await notes(page)).length).toBe(1);
    expect(await said(page)).toBe("Undid: add note 2");
    expect(await state(page)).toBe("drawing");
    await page.keyboard.press("Control+Shift+z");
    expect((await notes(page)).length).toBe(2);
    expect(await said(page)).toBe("Redid: add note 2");
    await page.keyboard.press("Control+z");
    // Ctrl+Y redoes where that is not a Mac (on a Mac it is not redo).
    const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform));
    await page.keyboard.press("Control+y");
    expect((await notes(page)).length).toBe(mac ? 1 : 2);
    await page.keyboard.press("Control+Shift+z");
    expect((await notes(page)).length).toBe(2);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    // Idle, with nobody holding the focus: the keys are the page's (a site with an undo of its own keeps it while doodl is
    // not in use), and the overlay does nothing.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const idleProbe = () =>
      page.evaluate(() => {
        const probe = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
        document.body.dispatchEvent(probe);
        return probe.defaultPrevented;
      });
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    expect((await notes(page)).length).toBe(2);
    expect(await idleProbe()).toBe(false);
    // With the focus inside the overlay (the dock) they act.
    await page.locator(".launcher").focus();
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    expect((await notes(page)).length).toBe(0);
    await page.keyboard.press("Control+Shift+z");
    expect((await notes(page)).length).toBe(1);
    // Nothing left to undo: the key is left to the page (not prevented).
    await page.keyboard.press("Control+z");
    expect((await notes(page)).length).toBe(0);
    const prevented = await page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const probe = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
          document.body.dispatchEvent(probe);
          resolve(probe.defaultPrevented);
        }),
    );
    expect(prevented).toBe(false);
    expect(errors).toEqual([]);
  });

  it("leaves Ctrl+Z to the text in the comment box, in an edited comment and in the site's own fields", async () => {
    const { page } = await open();
    await oneNote(page, "One");
    await startAdding(page);
    await page.locator('.dock [data-tool="rect"]').click();
    await drawBox(page, await around(page.locator("h1"), 10));
    await waitState(page, "commenting");
    await page.keyboard.type("abc");
    await page.keyboard.press("Control+z");
    // The note count did not change, and the box is still open: the text's own undo took the key.
    expect(await state(page)).toBe("commenting");
    expect((await notes(page)).length).toBe(2);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    // The site's search field.
    await page.locator("#search").fill("typed");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    expect((await notes(page)).length).toBe(2);
    expect(await disabled(redo(page))).toBe(true);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 2");
  });

  it("starts every visit with no history: a reload and a route change to another path", async () => {
    const { page } = await open("spa/pricing");
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await startAdding(page);
    await page.locator('.dock [data-tool="rect"]').click();
    await drawBox(page, await around(page.locator("h1"), 10));
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("Here");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await disabled(undo(page))).toBe(false);
    await page.evaluate(() => history.pushState({}, "", "/spa/about"));
    await page.waitForFunction(() => location.pathname === "/spa/about");
    await page.waitForTimeout(800);
    expect(await disabled(undo(page))).toBe(true);
    await page.evaluate(() => history.pushState({}, "", "/spa/pricing"));
    await page.waitForTimeout(800);
    expect(await disabled(undo(page))).toBe(true);
    expect((await notes(page)).length).toBe(1);
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    expect(await disabled(undo(page))).toBe(true);
    expect((await notes(page)).length).toBe(1);
  });

  it("names the undo and redo buttons for what they do, with their keys, and the shortcuts off leave them with no key", async () => {
    const { page } = await open();
    await oneNote(page, "One");
    expect(await undo(page).getAttribute("aria-keyshortcuts")).toBe("Control+Z Meta+Z");
    const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform));
    expect(await redo(page).getAttribute("aria-keyshortcuts")).toBe(`Control+Shift+Z Meta+Shift+Z${mac ? "" : " Control+Y"}`);
    expect(await undo(page).getAttribute("aria-disabled")).toBe("false");
    expect(await redo(page).getAttribute("aria-disabled")).toBe("true");
    // A press on a greyed button does nothing. (Forced, as it is greyed, so it does not wait for the button to stand still:
    // the bar slides for 200 ms when the adding ends, and Undo would be where Redo was. The slide has begun by now.)
    await page.locator(".dock").evaluate((bar) => Promise.allSettled(bar.getAnimations().map((slide) => slide.finished)));
    await redo(page).click({ force: true });
    expect((await notes(page)).length).toBe(1);
  });

  // ── Looks, light and dark ──
  for (const colorScheme of ["light", "dark"] as const) {
    it(`looks right in ${colorScheme}: the dock with undo and redo, the adding bar with Select, a selected mark with its box`, async () => {
      const { page, errors } = await open("", { colorScheme });
      await oneNote(page, "Make the button stand out");
      await page.mouse.move(300, 300);
      await page.waitForTimeout(400);
      await shot(page, `${colorScheme}-dock-undo-redo`);

      await startAdding(page);
      await page.keyboard.press("v");
      // (The bar grows into the adding one in 200 ms: the picture is taken once it has.)
      await page.waitForTimeout(400);
      await shot(page, `${colorScheme}-adding-select`);

      await page.keyboard.press("b");
      const corners = await around(page.locator("h1"), 12);
      await drawBox(page, corners);
      await waitState(page, "commenting");
      await page.keyboard.type("Wider, please");
      // Resized a little, as a person would.
      await drag(page, { x: corners.x2, y: corners.y2 }, { x: corners.x2 + 60, y: corners.y2 + 14 });
      await page.waitForTimeout(150);
      await shot(page, `${colorScheme}-selected-mark-with-box`);
      expect(errors).toEqual([]);
    });
  }
});
