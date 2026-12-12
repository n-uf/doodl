/**
 * Moving a note: what you grab is what moves, and what belongs to it comes along. In real Chromium with real input:
 * - dragging the mark moves the whole note (mark, pin, text), the same at rest (an opened note has its mark in hand) and
 *   with Select; dragging the pin moves the number alone, at rest and with Select (and with a drawing tool);
 * - a closed note's mark never takes a press: a button under it still gets its click;
 * - an open note's box sits beside its mark, not on it, and follows it;
 * - the pin snaps back to its corner when dropped near it; Esc puts a drag back; each drag is one undo step;
 * - a text highlight has no mark in hand; a note that was not found is anchored again by moving its mark;
 * - a note that is shared (read-only) moves nothing;
 * - after a route change during the edit of a note opened with Select, leaving the edit carries the change out.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  adding: boolean;
  getDocument(): { notes: Array<Record<string, any>> };
  getLink(): Promise<string | undefined>;
}
type W = Window & { overlay?: Handle; __clicks?: number };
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

describe("moving a note: the mark moves the note, the number moves alone", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(path = "") {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    // (The fixture has no favicon: that 404 is not the overlay's.)
    page.on("console", (message) => message.type() === "error" && !message.text().includes("404") && errors.push(message.text()));
    await page.goto(new URL(path, tryout.url).href);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, context, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');
  const near = (actual: number, expected: number, within = 3) => expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(within);
  const pinOf = (page: Page, n = 1) => page.locator(`.badge[aria-label="Open note ${n}"]`);
  const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  /** The mark's first shape in document px, from the saved note. */
  const markAt = (note: Record<string, any>) => {
    const shape = note.shapes[0];
    return { x: note.target.box.x + shape.x, y: note.target.box.y + shape.y };
  };

  async function startAdding(page: Page): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
  }
  async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, release = true): Promise<void> {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    if (release) await page.mouse.up();
  }
  async function around(target: Locator, pad = 14): Promise<Corners> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const r = await box(target);
    return { x1: r.x - pad, y1: r.y - pad, x2: r.x + r.width + pad, y2: r.y + r.height + pad };
  }
  /** A note with a mark round `target` (`kind`: the tool, Box, Oval or Pen) with this comment; the session ends unless `stay`. Returns the corners drawn. */
  async function addNote(page: Page, kind: "rect" | "ellipse" | "freehand", target: Locator, comment: string, stay = false, pad = 14): Promise<Corners> {
    if ((await state(page)) === "idle") await startAdding(page);
    await page.locator(`.dock [data-tool="${kind}"]`).click();
    const c = await around(target, pad);
    if (kind === "freehand") {
      // A loop round the target: a pen mark has a frame, but no line inside it.
      await page.mouse.move(c.x1, c.y1);
      await page.mouse.down();
      for (const [x, y] of [[c.x2, c.y1], [c.x2, c.y2], [c.x1, c.y2], [c.x1, c.y1 + 2]] as const) await page.mouse.move(x, y, { steps: 6 });
      await page.mouse.up();
    } else await drag(page, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    if (!stay) {
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
    }
    return c;
  }
  const addBoxNote = (page: Page, target: Locator, comment: string, stay = false) => addNote(page, "rect", target, comment, stay);
  /** A point on the top edge of a box mark, a quarter of the way along (the middle is the top handle's). */
  const topEdge = (c: Corners) => ({ x: c.x1 + (c.x2 - c.x1) * 0.25, y: c.y1 });
  async function openNote(page: Page, n = 1): Promise<void> {
    await pinOf(page, n).click();
    await page.locator(".card").waitFor();
    await frames(page);
  }
  const card = (page: Page) => box(page.locator(".card"));
  const noteCanvas = (page: Page, n = 1) => box(page.locator(".note canvas").nth(n - 1));
  const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const undoLabel = (page: Page) => page.locator(".dock .undo:visible").getAttribute("title");
  const clicks = (page: Page) => page.evaluate(() => (window as W).__clicks);
  const countClicks = (page: Page) =>
    page.evaluate(() => {
      (window as W).__clicks = 0;
      document.addEventListener("click", (event) => ((event.target as Element).localName !== "doodl-notes" ? ((window as W).__clicks! += 1) : 0), true);
    });

  it("a closed note's mark never takes a press: the button under it gets its click", async () => {
    const { page, errors } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await countClicks(page);
    await cta(page).click();
    expect(await clicks(page)).toBe(1);
    // A press on the mark's stroke itself is the page's too (there is no draw canvas at rest).
    await page.mouse.click(topEdge(c).x, topEdge(c).y);
    expect(await page.locator("canvas.draw").count()).toBe(0);
    expect(await state(page)).toBe("idle");
    expect(errors).toEqual([]);
  });

  it("opening a note puts its mark in hand: frame and handles, the box beside it and not on it", async () => {
    const { page, errors } = await open();
    await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    expect(await state(page)).toBe("viewing");
    expect(await page.locator("canvas.draw").count()).toBe(1);
    const [mark, c] = [await noteCanvas(page), await card(page)];
    expect(overlaps(c, mark), "the box does not cover the mark").toBe(false);
    expect(overlaps(c, await box(pinOf(page))), "nor the pin").toBe(false);
    expect(errors).toEqual([]);
  });

  it("dragging the open mark moves the whole note: mark, pin and box; the page gets no click; one undo step brings it back", async () => {
    const { page, errors } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await countClicks(page);
    const before = (await notes(page))[0]!;
    await openNote(page);
    // (With the mark in hand the number sits a little way out from its corner.)
    const pin0 = await box(pinOf(page));
    const cardBefore = await card(page);
    const at = topEdge(c);
    await drag(page, at, { x: at.x + 130, y: at.y + 70 });
    await frames(page);
    const after = (await notes(page))[0]!;
    const [a, b] = [markAt(before), markAt(after)];
    near(b.x - a.x, 130, 4);
    near(b.y - a.y, 70, 4);
    // The pin went with it, and the box after it.
    const pin1 = await box(pinOf(page));
    near(pin1.x - pin0.x, 130, 4);
    near(pin1.y - pin0.y, 70, 4);
    const cardAfter = await card(page);
    near(cardAfter.x - cardBefore.x, 130, 6);
    expect(overlaps(cardAfter, await noteCanvas(page))).toBe(false);
    expect(after).not.toHaveProperty("pin");
    expect(await clicks(page)).toBe(0);
    // The note stays open, and the move is one step.
    expect(await state(page)).toBe("viewing");
    expect(await page.locator(".card").count()).toBe(1);
    expect(await undoLabel(page)).toContain("move mark of note 1");
    await page.locator(".dock .undo:visible").click();
    const undone = markAt((await notes(page))[0]!);
    near(undone.x, a.x, 1);
    near(undone.y, a.y, 1);
    expect(errors).toEqual([]);
  });

  it("a press on the open mark that does not drag does nothing and keeps the note open; a press elsewhere closes it", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    const before = JSON.stringify((await notes(page))[0]);
    await page.mouse.click(topEdge(c).x, topEdge(c).y);
    expect(await state(page)).toBe("viewing");
    expect(JSON.stringify((await notes(page))[0])).toBe(before);
    await page.mouse.click(30, 700);
    await waitState(page, "idle");
    expect(await page.locator("canvas.draw").count()).toBe(0);
  });

  it("dragging the number moves the number alone, at rest and with the note open; a click still opens", async () => {
    const { page, errors } = await open();
    await addBoxNote(page, cta(page), "Make it louder");
    const before = (await notes(page))[0]!;
    const mark0 = await noteCanvas(page);
    const pin0 = centre(await box(pinOf(page)));
    await drag(page, pin0, { x: pin0.x + 34, y: pin0.y + 26 });
    await frames(page);
    let now = (await notes(page))[0]!;
    expect(now.pin).toEqual({ dx: 34, dy: 26 });
    expect(markAt(now)).toEqual(markAt(before));
    const mark1 = await noteCanvas(page);
    near(mark1.x, mark0.x, 0.5);
    expect(await state(page)).toBe("idle");
    expect(await undoLabel(page)).toContain("move pin of note 1");
    // Open it (a click), then drag the number again: the mark stays, the note stays open.
    await openNote(page);
    const pin1 = centre(await box(pinOf(page)));
    await drag(page, pin1, { x: pin1.x + 12, y: pin1.y - 40 });
    await frames(page);
    now = (await notes(page))[0]!;
    expect(now.pin).toEqual({ dx: 46, dy: -14 });
    expect(markAt(now)).toEqual(markAt(before));
    expect(await state(page)).toBe("viewing");
    expect(errors).toEqual([]);
  });

  it("a pin dropped within 8 px of its corner snaps back there (no offset is kept)", async () => {
    const { page } = await open();
    await addBoxNote(page, cta(page), "Make it louder");
    const pin0 = centre(await box(pinOf(page)));
    await drag(page, pin0, { x: pin0.x + 40, y: pin0.y + 30 });
    expect((await notes(page))[0]!.pin).toEqual({ dx: 40, dy: 30 });
    const moved = centre(await box(pinOf(page)));
    await drag(page, moved, { x: pin0.x + 5, y: pin0.y + 4 });
    await frames(page);
    expect((await notes(page))[0]!).not.toHaveProperty("pin");
    const back = centre(await box(pinOf(page)));
    near(back.x, pin0.x, 0.5);
    near(back.y, pin0.y, 0.5);
  });

  it("with Select: the mark moves the whole note and the number moves alone, the same rule", async () => {
    const { page, errors } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder", true);
    await page.keyboard.press("v");
    await frames(page);
    // The line above the bar says the rule (no "Esc to finish": the key letters show it).
    expect(await page.locator(".tip").textContent()).toBe("Drag a mark to move its note · drag a number to move only the number");
    const before = (await notes(page))[0]!;
    const pin0 = centre(await box(pinOf(page)));
    // The number alone.
    await drag(page, pin0, { x: pin0.x + 36, y: pin0.y + 28 });
    await frames(page);
    let now = (await notes(page))[0]!;
    // (With Select the number sits 12 px out from the corner; it was moved 36 and 28 from there.)
    expect(now.pin).toEqual({ dx: 24, dy: 16 });
    expect(markAt(now)).toEqual(markAt(before));
    // The mark: the note, with its number's offset.
    const at = topEdge(c);
    await drag(page, at, { x: at.x + 90, y: at.y + 50 });
    await frames(page);
    now = (await notes(page))[0]!;
    near(markAt(now).x - markAt(before).x, 90, 4);
    near(markAt(now).y - markAt(before).y, 50, 4);
    expect(now.pin).toEqual({ dx: 24, dy: 16 });
    expect(errors).toEqual([]);
  });

  it("the number moves with a drawing tool on too; a click on it then opens nothing", async () => {
    const { page } = await open();
    await addBoxNote(page, cta(page), "Make it louder", true);
    expect(await state(page)).toBe("drawing");
    const pin0 = centre(await box(pinOf(page)));
    await drag(page, pin0, { x: pin0.x + 30, y: pin0.y + 20 });
    await frames(page);
    expect((await notes(page))[0]!.pin).toEqual({ dx: 30, dy: 20 });
    expect(await state(page)).toBe("drawing");
    const moved = centre(await box(pinOf(page)));
    await page.mouse.click(moved.x, moved.y);
    expect(await state(page)).toBe("drawing");
    expect(await page.locator(".card").count()).toBe(0);
    expect((await notes(page)).length).toBe(1);
  });

  it("Esc during a mark drag puts the note back and keeps it open", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    const before = JSON.stringify((await notes(page))[0]);
    const pin0 = await box(pinOf(page));
    const at = topEdge(c);
    await drag(page, at, { x: at.x + 100, y: at.y + 60 }, false);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await frames(page);
    expect(JSON.stringify((await notes(page))[0])).toBe(before);
    expect(await state(page)).toBe("viewing");
    const pin1 = await box(pinOf(page));
    near(pin1.x, pin0.x, 0.5);
    near(pin1.y, pin0.y, 0.5);
  });

  it("the moved note is anchored again and survives a reload", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    const before = markAt((await notes(page))[0]!);
    const at = topEdge(c);
    await drag(page, at, { x: at.x + 80, y: at.y + 40 });
    await frames(page);
    await page.evaluate(() => (window as W).overlay!.getDocument());
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await page.locator(".badge").first().waitFor();
    const after = markAt((await notes(page))[0]!);
    near(after.x - before.x, 80, 4);
    near(after.y - before.y, 40, 4);
  });

  it("a text highlight has no mark to hold: opening it draws no frame, and its number moves", async () => {
    const { page } = await open();
    await startAdding(page);
    await page.keyboard.press("h");
    const para = page.locator("article p").first();
    await para.scrollIntoViewIfNeeded();
    const r = await box(para);
    await drag(page, { x: r.x + 4, y: r.y + 6 }, { x: r.x + 220, y: r.y + 6 });
    await waitState(page, "commenting");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await pinOf(page).click();
    await page.locator(".card").waitFor();
    expect(await page.locator("canvas.draw").count()).toBe(0);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    const pin0 = centre(await box(pinOf(page)));
    await drag(page, pin0, { x: pin0.x + 30, y: pin0.y + 24 });
    expect((await notes(page))[0]!.pin).toEqual({ dx: 30, dy: 24 });
  });

  it("a shared, read-only note moves nothing: its pin and its mark stay", async () => {
    const { page } = await open();
    await addBoxNote(page, cta(page), "Make it louder");
    const link = await page.evaluate(() => (window as W).overlay!.getLink());
    expect(link).toBeTruthy();
    // Another person's browser: a fresh context opens the link.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    await context.addInitScript(() => localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true })));
    const other = { page: await context.newPage() };
    await other.page.goto(link!);
    await other.page.waitForFunction(() => (window as W).overlay !== undefined);
    await pinOf(other.page).waitFor();
    await pinOf(other.page).scrollIntoViewIfNeeded();
    const pin0 = centre(await box(pinOf(other.page)));
    await drag(other.page, pin0, { x: pin0.x + 30, y: pin0.y + 20 });
    near(centre(await box(pinOf(other.page))).x, pin0.x, 0.5);
    await pinOf(other.page).click();
    await other.page.locator(".card").waitFor();
    expect(await other.page.locator("canvas.draw").count()).toBe(0);
    expect(await notes(other.page)).toEqual([]);
  });

  it("moving the mark of a note that was not found anchors it again and clears the status in the open box", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    // The page changes under the note: the button it was on goes away.
    await page.evaluate(() => {
      document.querySelectorAll('[data-testid="pricing-cta"]').forEach((e) => e.remove());
    });
    await page.waitForFunction(() => document.querySelector("doodl-notes")?.shadowRoot?.querySelector(".note.lost") !== null, null, { timeout: 8000 });
    await openNote(page);
    expect(await page.locator(".card .muted").first().textContent()).toContain("not found");
    const mark = await noteCanvas(page);
    const at = { x: mark.x + mark.width / 2, y: mark.y + 2 };
    void c;
    await drag(page, at, { x: at.x + 20, y: at.y + 100 });
    await frames(page);
    await page.waitForFunction(() => document.querySelector("doodl-notes")?.shadowRoot?.querySelector(".note.lost") === null, null, { timeout: 5000 });
    expect(await page.locator(".card .muted:visible").count()).toBe(0);
  });

  it("an open note's box follows when the mark is dragged, and a place the person dragged the box to is kept", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    // Drag the box away by its header, then move the mark: the box keeps its offset from where it follows.
    const head = await box(page.locator(".card .head .name"));
    await drag(page, centre(head), { x: centre(head).x - 160, y: centre(head).y + 90 });
    const moved = await card(page);
    const at = topEdge(c);
    await drag(page, at, { x: at.x + 60, y: at.y + 10 });
    await frames(page);
    const now = await card(page);
    near(now.x - moved.x, 60, 8);
  });

  it("an open note near the bottom edge of the window has its box above the mark, not on it", async () => {
    const { page, errors } = await open();
    await page.setViewportSize({ width: 900, height: 420 });
    await addBoxNote(page, cta(page), "Make it louder");
    // The mark sits low in the window: no room below it for the box.
    await cta(page).evaluate((element) => {
      const r = element.getBoundingClientRect();
      window.scrollBy(0, r.bottom - (window.innerHeight - 40));
    });
    await frames(page);
    await openNote(page);
    const [mark, c] = [await noteCanvas(page), await card(page)];
    expect(overlaps(c, mark), "the box does not cover the mark").toBe(false);
    expect(overlaps(c, await box(pinOf(page)))).toBe(false);
    expect(c.y + c.height).toBeLessThanOrEqual(420);
    expect(errors).toEqual([]);
  });

  it("an open note at the right edge of the window has its box inside the window and off the mark", async () => {
    const { page } = await open();
    await page.setViewportSize({ width: 700, height: 900 });
    const team = page.locator('[data-testid="team-cta"]');
    await addNote(page, "rect", team, "Right edge");
    await team.evaluate((element) => {
      const r = element.getBoundingClientRect();
      window.scrollBy(r.right - (window.innerWidth - 20), 0);
    });
    await frames(page);
    await openNote(page);
    const [mark, c] = [await noteCanvas(page), await card(page)];
    expect(overlaps(c, mark)).toBe(false);
    expect(c.x + c.width).toBeLessThanOrEqual(700);
    expect(c.x).toBeGreaterThanOrEqual(0);
  });

  it("a note in a scrolling panel: its mark in hand moves, and follows the panel when it scrolls", async () => {
    const { page, errors } = await open("panel.html");
    const row = page.locator('[data-testid="rowbtn-3"]');
    await row.evaluate((element) => element.scrollIntoView({ block: "center" }));
    // (A snug box: a panel's row is not much taller than its button.)
    const c = await addNote(page, "rect", row, "In the panel", false, 6);
    await openNote(page);
    const markY = (await noteCanvas(page)).y;
    await page.locator("#panel").evaluate((element) => (element.scrollTop += 30));
    await frames(page);
    await frames(page);
    near((await noteCanvas(page)).y, markY - 30, 3);
    // The mark in hand is where the panel has it: a press inside its frame moves the note.
    const frame = await noteCanvas(page);
    const inside = { x: frame.x + frame.width * 0.25, y: frame.y + frame.height / 2 };
    const before = markAt((await notes(page))[0]!);
    await drag(page, inside, { x: inside.x + 40, y: inside.y + 10 });
    await frames(page);
    const after = markAt((await notes(page))[0]!);
    near(after.x - before.x, 40, 4);
    void c;
    expect(await state(page)).toBe("viewing");
    expect(errors).toEqual([]);
  });

  // ── The mark in hand is grabbed anywhere inside its frame ──
  describe("a slip of the hand is a click", () => {
    for (const slip of [1, 3]) {
      for (const [where, pick] of [
        ["inside the frame", (c: Corners) => ({ x: c.x1 + (c.x2 - c.x1) * 0.25, y: (c.y1 + c.y2) / 2 })],
        ["on the line", topEdge],
        ["on a handle", (c: Corners) => ({ x: c.x2, y: c.y2 })],
      ] as const) {
        it(`${slip} px ${where} of the open mark moves nothing and adds no step`, async () => {
          const { page, errors } = await open();
          const c = await addBoxNote(page, cta(page), "Make it louder");
          await openNote(page);
          const before = JSON.stringify((await notes(page))[0]);
          const undo0 = await undoLabel(page);
          const pin0 = await box(pinOf(page));
          const at = pick(c);
          await page.mouse.move(at.x, at.y);
          await page.mouse.down();
          await page.mouse.move(at.x + slip, at.y);
          await page.mouse.up();
          await frames(page);
          expect(JSON.stringify((await notes(page))[0])).toBe(before);
          expect(await undoLabel(page)).toBe(undo0);
          expect(await state(page)).toBe("viewing");
          const pin1 = await box(pinOf(page));
          near(pin1.x, pin0.x, 0.5);
          near(pin1.y, pin0.y, 0.5);
          // A real drag from there still moves the note.
          await drag(page, at, { x: at.x + 40, y: at.y + 20 });
          await frames(page);
          expect(JSON.stringify((await notes(page))[0])).not.toBe(before);
          expect(errors).toEqual([]);
        });
      }
    }
  });

  it("a release nobody saw ends the drag: the mark moved so far stays, and the pointer's later moves do not move it", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    const before = markAt((await notes(page))[0]!);
    const at = topEdge(c);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 60, at.y + 40, { steps: 6 });
    // The button is up (the page was left, the release went elsewhere): a move with no button down says so.
    await page.evaluate(([x, y]) => window.dispatchEvent(new MouseEvent("mousemove", { clientX: x!, clientY: y!, buttons: 0, bubbles: true })), [at.x + 60, at.y + 40]);
    await page.mouse.move(at.x + 160, at.y + 140, { steps: 6 });
    await page.mouse.up();
    await frames(page);
    const after = markAt((await notes(page))[0]!);
    near(after.x - before.x, 60, 6);
    near(after.y - before.y, 40, 6);
    expect(await undoLabel(page)).toContain("move mark of note 1");
  });

  it("a note closed in the middle of a drag leaves its number on its mark", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder", true);
    await page.keyboard.press("v");
    const mark = await noteCanvas(page);
    const at = topEdge(c);
    await drag(page, at, { x: at.x + 90, y: at.y + 60 }, false);
    await page.keyboard.press("Alt+Shift+D");
    await page.mouse.up();
    await frames(page);
    expect(await state(page)).toBe("idle");
    const [pin, now] = [centre(await box(pinOf(page))), await noteCanvas(page)];
    near(now.x, mark.x, 1);
    near(now.y, mark.y, 1);
    near(pin.x, now.x, 3);
    near(pin.y, now.y, 3);
  });

  it("a move keeps the whole mark where it reaches past the window's edge; a resize is cut there", async () => {
    const { page, errors } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    const before = (await notes(page))[0]!.shapes[0];
    const at = topEdge(c);
    // Far enough right that the mark's right part is outside the window, the pointer is not.
    const by = 1440 - c.x2 + 90;
    await drag(page, at, { x: at.x + by, y: at.y });
    await frames(page);
    const moved = (await notes(page))[0]!;
    expect(moved.shapes[0].width).toBeCloseTo(before.width, 0);
    expect(moved.shapes[0].height).toBeCloseTo(before.height, 0);
    expect(await undoLabel(page)).toContain("move mark of note 1");
    expect(errors).toEqual([]);
  });

  it("a number that was dragged keeps its place when its note is opened (the 12 px sit-out is for the default one)", async () => {
    const { page } = await open();
    await addBoxNote(page, cta(page), "Make it louder");
    const pin0 = centre(await box(pinOf(page)));
    await drag(page, pin0, { x: pin0.x + 40, y: pin0.y + 30 });
    await frames(page);
    const placed = centre(await box(pinOf(page)));
    await openNote(page);
    const open1 = centre(await box(pinOf(page)));
    near(open1.x, placed.x, 0.5);
    near(open1.y, placed.y, 0.5);
    // And no jump when a drag of it starts and ends.
    await drag(page, open1, { x: open1.x + 20, y: open1.y + 10 });
    await frames(page);
    const end = centre(await box(pinOf(page)));
    near(end.x, open1.x + 20, 1);
    near(end.y, open1.y + 10, 1);
  });

  it("a number of a shared note takes no press while notes are added (the drawing goes on under it); one's own does", async () => {
    const { page } = await open();
    await addBoxNote(page, cta(page), "Make it louder");
    const link = await page.evaluate(() => (window as W).overlay!.getLink());
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    await context.addInitScript(() => localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true })));
    const other = await context.newPage();
    await other.goto(link!);
    await other.waitForFunction(() => (window as W).overlay !== undefined);
    await pinOf(other).waitFor();
    const events = (p: Page) => pinOf(p).evaluate((badge) => getComputedStyle(badge).pointerEvents);
    expect(await events(other)).toBe("auto");
    await other.keyboard.press("Alt+Shift+D");
    await waitState(other, "drawing");
    expect(await events(other)).toBe("none");
    // With Highlight the page has the presses, and the number still opens its note.
    await other.locator('.dock [data-tool="highlight"]').click();
    expect(await events(other)).toBe("auto");
    await startAdding(page);
    expect(await events(page)).toBe("auto");
  });

  it("an edit saved while it is typed leaves Undo on the dock", async () => {
    const { page } = await open();
    await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    await page.locator(".card button.text").click();
    await page.keyboard.type(" and wider");
    await page.waitForTimeout(900);
    await page.keyboard.press("Escape");
    await frames(page);
    expect(await page.locator(".dock .undo:visible").count()).toBe(1);
    expect(await page.locator(".dock .undo:visible").isDisabled()).toBe(false);
  });

  it("Esc after a wheel during a mark drag leaves the mark where the page shows it: it can be grabbed there", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    const before = markAt((await notes(page))[0]!);
    const at = topEdge(c);
    const scroll0 = await page.evaluate(() => window.scrollY);
    await drag(page, at, { x: at.x + 60, y: at.y + 30 }, false);
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(250);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await frames(page);
    const dy = (await page.evaluate(() => window.scrollY)) - scroll0;
    expect(await state(page)).toBe("viewing");
    near(markAt((await notes(page))[0]!).x, before.x, 0.5);
    // The mark is where the page has it now: a press there takes it.
    const from = { x: at.x, y: at.y - dy };
    await drag(page, from, { x: from.x + 50, y: from.y + 20 });
    await frames(page);
    const moved = markAt((await notes(page))[0]!);
    near(moved.x - before.x, 50, 5);
    near(moved.y - before.y, 20, 5);
  });

  it("a press on the open mark, a wheel scroll and a release with no drag: the mark is where the page shows it", async () => {
    const { page } = await open();
    const c = await addBoxNote(page, cta(page), "Make it louder");
    await openNote(page);
    const before = markAt((await notes(page))[0]!);
    const at = topEdge(c);
    const scroll0 = await page.evaluate(() => window.scrollY);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(250);
    await page.mouse.up();
    await frames(page);
    const dy = (await page.evaluate(() => window.scrollY)) - scroll0;
    expect(dy).toBeGreaterThan(0);
    expect(await state(page)).toBe("viewing");
    // A press where the page shows the mark takes it.
    const from = { x: at.x, y: at.y - dy };
    await drag(page, from, { x: from.x + 50, y: from.y + 20 });
    await frames(page);
    const moved = markAt((await notes(page))[0]!);
    near(moved.x - before.x, 50, 5);
    near(moved.y - before.y, 20, 5);
  });

  describe("a route change while the open note is edited", () => {
    async function openEdited(path: string) {
      const { page, errors } = await open(path);
      const c = await addBoxNote(page, cta(page), "first");
      await openNote(page);
      await page.locator(".card button.text").click();
      await page.locator(".card textarea").waitFor();
      await page.evaluate(() => history.pushState({}, "", "/spa/about"));
      await page.waitForTimeout(1200);
      return { page, errors, c };
    }
    const storedUnder = (page: Page, part: string) =>
      page.evaluate((p) => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("doodl-notes:") && k.includes(p));
        return key ? (JSON.parse(localStorage.getItem(key)!).notes as Array<Record<string, any>>) : [];
      }, part);

    it("Esc leaves the edit and carries the route change out: the note stays with the page it was drawn on", async () => {
      const { page, errors } = await openEdited("spa/pricing");
      const before = JSON.stringify(await storedUnder(page, "/spa/pricing"));
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      expect(await notes(page)).toEqual([]);
      await page.waitForTimeout(700);
      expect(JSON.stringify(await storedUnder(page, "/spa/pricing"))).toBe(before);
      expect(await storedUnder(page, "/spa/about")).toEqual([]);
      expect(errors).toEqual([]);
    });

    it("a drag of the mark while the edit is still open puts the mark back: it is not anchored on the new page", async () => {
      const { page, c } = await openEdited("spa/pricing");
      const before = JSON.stringify(await storedUnder(page, "/spa/pricing"));
      const at = topEdge(c);
      await drag(page, at, { x: at.x + 90, y: at.y + 50 });
      await frames(page);
      expect(JSON.stringify(await storedUnder(page, "/spa/pricing"))).toBe(before);
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      await page.waitForTimeout(700);
      expect(JSON.stringify(await storedUnder(page, "/spa/pricing"))).toBe(before);
      expect(await storedUnder(page, "/spa/about")).toEqual([]);
    });

    it("the same for a note still being written", async () => {
      const { page } = await open("spa/pricing");
      await startAdding(page);
      await page.locator('.dock [data-tool="rect"]').click();
      const c = await around(cta(page), 12);
      await drag(page, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
      await waitState(page, "commenting");
      const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
      await page.evaluate(() => history.pushState({}, "", "/spa/about"));
      await page.waitForTimeout(1200);
      const written = await box(page.locator(".comment"));
      const at = topEdge(c);
      await drag(page, at, { x: at.x + 70, y: at.y + 40 });
      await frames(page);
      // The mark went back, and the box that followed it went back with it.
      const again = await box(page.locator(".comment"));
      near(again.x, written.x, 1);
      near(again.y, written.y, 1);
      await page.locator(".comment textarea").fill("second");
      await page.keyboard.press("Control+Enter");
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      await page.waitForTimeout(700);
      const stored = await storedUnder(page, "/spa/pricing");
      expect(stored).toHaveLength(1);
      expect(await storedUnder(page, "/spa/about")).toHaveLength(0);
      // The mark was not moved by the drag that came after the route change.
      const now = markAt(stored[0]!);
      near(now.x, c.x1 + scroll.x, 4);
      near(now.y, c.y1 + scroll.y, 4);
    });
  });

  describe("a mark in hand is grabbed anywhere inside its frame", () => {
    for (const kind of ["rect", "ellipse", "freehand"] as const) {
      it(`${kind}: at rest, a press inside the frame (off the line) moves the note, and the page gets no click`, async () => {
        const { page, errors } = await open();
        const c = await addNote(page, kind, cta(page), "Make it louder");
        await countClicks(page);
        // (Where the mark is drawn: ellipses and pen marks have no `x`, `y` to read from the note.)
        const before = await noteCanvas(page);
        await openNote(page);
        // Inside the frame, off the line: a quarter of the way in from the left, level with the middle.
        const inside = { x: c.x1 + (c.x2 - c.x1) * 0.25, y: (c.y1 + c.y2) / 2 };
        await drag(page, inside, { x: inside.x + 90, y: inside.y + 45 });
        await frames(page);
        const after = await noteCanvas(page);
        near(after.x - before.x, 90, 4);
        near(after.y - before.y, 45, 4);
        expect(await clicks(page)).toBe(0);
        expect(await state(page)).toBe("viewing");
        expect(await undoLabel(page)).toContain("move mark of note 1");
        expect(errors).toEqual([]);
      });
    }

    it("a closed mark takes no press inside its frame: the page's button is clicked", async () => {
      const { page } = await open();
      await addBoxNote(page, cta(page), "Make it louder");
      await countClicks(page);
      await cta(page).click();
      expect(await clicks(page)).toBe(1);
      expect(await state(page)).toBe("idle");
    });

    it("Esc during a move from inside the frame puts the note back", async () => {
      const { page } = await open();
      const c = await addBoxNote(page, cta(page), "Make it louder");
      await openNote(page);
      const before = JSON.stringify((await notes(page))[0]);
      const inside = { x: c.x1 + (c.x2 - c.x1) * 0.25, y: (c.y1 + c.y2) / 2 };
      await drag(page, inside, { x: inside.x + 70, y: inside.y + 30 }, false);
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await frames(page);
      expect(JSON.stringify((await notes(page))[0])).toBe(before);
      expect(await state(page)).toBe("viewing");
    });

    it("with Select: a press inside the selected mark's frame moves it", async () => {
      const { page } = await open();
      const c = await addBoxNote(page, cta(page), "Make it louder", true);
      await page.keyboard.press("v");
      await page.mouse.click(topEdge(c).x, topEdge(c).y);
      const before = markAt((await notes(page))[0]!);
      const inside = { x: c.x1 + (c.x2 - c.x1) * 0.25, y: (c.y1 + c.y2) / 2 };
      await drag(page, inside, { x: inside.x + 60, y: inside.y + 40 });
      await frames(page);
      const after = markAt((await notes(page))[0]!);
      near(after.x - before.x, 60, 4);
      near(after.y - before.y, 40, 4);
      expect((await notes(page)).length).toBe(1);
    });

    // ── A tool key in the middle of a move with Select (a mark selected, no box open): the move is made and saved, then the tool changes. ──
    /** Select on, the Free plan's and the Pricing button's marks (Box) in the page, the Pricing one selected. */
    async function selected(page: Page, both = false) {
      await addBoxNote(page, cta(page), "Make it louder", true);
      if (both) await addBoxNote(page, page.locator('[data-testid="free-cta"]'), "And this", true);
      await page.keyboard.press("v");
      await frames(page);
      // (Where the marks are now in the window, from the saved notes: the page may have scrolled for the second one.)
      const scrollY = await page.evaluate(() => window.scrollY);
      const where = async (n: number) => {
        const note = (await notes(page))[n]!;
        const shape = note.shapes[0];
        return { x: markAt(note).x, y: markAt(note).y - scrollY, width: shape.width as number, height: shape.height as number };
      };
      const one = await where(0);
      const line = { x: one.x + one.width * 0.25, y: one.y };
      await page.mouse.click(line.x, line.y);
      if (both) {
        const two = await where(1);
        await page.keyboard.down("Shift");
        await page.mouse.click(two.x + two.width * 0.25, two.y);
        await page.keyboard.up("Shift");
      }
      return { line, one, where };
    }
    const toolOn = async (page: Page, tool: string) => (await page.locator(`.dock [data-tool="${tool}"]`).getAttribute("aria-pressed")) === "true";
    const moveOf = async (page: Page, before: { x: number; y: number }, n = 0) => {
      const now = markAt((await notes(page))[n]!);
      return { dx: now.x - before.x, dy: now.y - before.y };
    };

    for (const [how, key, tool] of [
      ["by its line", "p", "freehand"],
      ["from inside its frame", "o", "ellipse"],
      ["from a handle (a resize)", "b", "rect"],
    ] as const) {
      it(`a tool key in the middle of a drag with Select, ${how}: the drag is made and saved as one step, then the tool is on`, async () => {
        const { page, errors } = await open();
        const { one, where } = await selected(page);
        const doc = (await notes(page))[0]!;
        const start0 = markAt(doc);
        const from =
          how === "by its line" ? { x: one.x + one.width * 0.25, y: one.y } : how === "from inside its frame" ? { x: one.x + one.width * 0.25, y: one.y + one.height / 2 } : { x: one.x + one.width, y: one.y + one.height };
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 50, from.y + 30, { steps: 6 });
        await page.keyboard.press(key);
        await page.mouse.move(from.x + 90, from.y + 50, { steps: 6 });
        await page.mouse.up();
        await frames(page);
        const now = (await notes(page))[0]!;
        if (how === "from a handle (a resize)") {
          near(now.shapes[0].width - doc.shapes[0].width, 90, 4);
          near(now.shapes[0].height - doc.shapes[0].height, 50, 4);
          near(markAt(now).x, start0.x, 4);
        } else {
          near(markAt(now).x - start0.x, 90, 4);
          near(markAt(now).y - start0.y, 50, 4);
        }
        expect(await toolOn(page, tool), `${tool} is on`).toBe(true);
        // One step: a single Undo brings the mark back to where it was.
        await page.locator(".dock .undo:visible").click();
        await frames(page);
        near((await where(0)).x, one.x, 4);
        near((await where(0)).y, one.y, 4);
        near((await where(0)).width, one.width, 4);
        expect(errors).toEqual([]);
      });
    }

    it("a tool key in the middle of a drag with several marks selected: all of them move, saved as one step, then the tool is on", async () => {
      const { page, errors } = await open();
      const { line } = await selected(page, true);
      const before = [markAt((await notes(page))[0]!), markAt((await notes(page))[1]!)];
      await page.mouse.move(line.x, line.y);
      await page.mouse.down();
      await page.mouse.move(line.x + 40, line.y + 30, { steps: 6 });
      await page.keyboard.press("h");
      await page.mouse.move(line.x + 80, line.y + 50, { steps: 6 });
      await page.mouse.up();
      await frames(page);
      for (const n of [0, 1]) {
        const moved = await moveOf(page, before[n]!, n);
        near(moved.dx, 80, 4);
        near(moved.dy, 50, 4);
      }
      await waitState(page, "highlighting");
      // One step for each note (as for a drag with no key): two Undos bring both marks back, and no more were made.
      for (let i = 0; i < 2; i++) {
        await page.locator(".dock .undo:visible").click();
        await frames(page);
      }
      for (const n of [0, 1]) {
        const moved = await moveOf(page, before[n]!, n);
        near(moved.dx, 0, 2);
        near(moved.dy, 0, 2);
      }
      expect(errors).toEqual([]);
    });

    it("Esc in the middle of a drag after a tool key puts the mark back, and the tool is on", async () => {
      const { page, errors } = await open();
      const { line } = await selected(page);
      const before = markAt((await notes(page))[0]!);
      await page.mouse.move(line.x, line.y);
      await page.mouse.down();
      await page.mouse.move(line.x + 60, line.y + 30, { steps: 6 });
      await page.keyboard.press("p");
      await page.keyboard.press("Escape");
      await page.mouse.move(line.x + 90, line.y + 50, { steps: 4 });
      await page.mouse.up();
      await frames(page);
      const moved = await moveOf(page, before);
      near(moved.dx, 0, 2);
      near(moved.dy, 0, 2);
      expect(await toolOn(page, "freehand")).toBe(true);
      expect(await state(page)).toBe("drawing");
      expect(errors).toEqual([]);
    });

    it("a second tool key after Esc in the middle of a drag is the tool: P, Esc, O, release ends on the Oval", async () => {
      const { page, errors } = await open();
      const { line } = await selected(page);
      await page.mouse.move(line.x, line.y);
      await page.mouse.down();
      await page.mouse.move(line.x + 60, line.y + 30, { steps: 6 });
      await page.keyboard.press("p");
      await page.keyboard.press("Escape");
      await page.keyboard.press("o");
      await page.mouse.move(line.x + 90, line.y + 50, { steps: 4 });
      await page.mouse.up();
      await frames(page);
      expect(await toolOn(page, "ellipse"), "the last key's tool").toBe(true);
      expect(await toolOn(page, "freehand")).toBe(false);
      expect(errors).toEqual([]);
    });

    it("a tool key in a drag whose release never came is not carried into the next session: it ends, starts again, and Box draws a box", async () => {
      const { page, errors } = await open();
      const { line } = await selected(page);
      await page.mouse.move(line.x, line.y);
      await page.mouse.down();
      await page.mouse.move(line.x + 60, line.y + 30, { steps: 6 });
      await page.keyboard.press("p");
      // The session ends in the middle (the toggle key) and starts again; the release of the first press comes only later.
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "idle");
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "drawing");
      await page.keyboard.press("b");
      await page.mouse.up();
      await frames(page);
      expect(await toolOn(page, "rect"), "Box stays on").toBe(true);
      const c = await around(page.locator('[data-testid="free-cta"]'));
      await drag(page, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
      await waitState(page, "commenting");
      await page.locator(".comment textarea").fill("a box");
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      const saved = await notes(page);
      expect(saved[saved.length - 1]!.shapes[0].type).toBe("rect");
      expect(await toolOn(page, "rect")).toBe(true);
      expect(errors).toEqual([]);
    });

    it("the key of the tool that is on (V with Select) in the middle of a drag changes nothing: the drag is made and Select stays", async () => {
      const { page, errors } = await open();
      const { line } = await selected(page);
      const before = markAt((await notes(page))[0]!);
      await page.mouse.move(line.x, line.y);
      await page.mouse.down();
      await page.mouse.move(line.x + 40, line.y + 30, { steps: 6 });
      await page.keyboard.press("v");
      await page.mouse.move(line.x + 80, line.y + 50, { steps: 6 });
      await page.mouse.up();
      await frames(page);
      const moved = await moveOf(page, before);
      near(moved.dx, 80, 4);
      near(moved.dy, 50, 4);
      expect(await toolOn(page, "select")).toBe(true);
      expect(errors).toEqual([]);
    });

    it("with Box on and the Select key held: the key let go and a tool key pressed in the middle of a drag of a mark, the tool after the drag is the key's, and not Box", async () => {
      const { page, errors } = await open();
      const c = await addBoxNote(page, cta(page), "Make it louder", true);
      const before = markAt((await notes(page))[0]!);
      const line = { x: c.x1 + (c.x2 - c.x1) * 0.25, y: c.y1 };
      const key = (await page.evaluate(() => navigator.platform)).match(/Mac|iPhone|iPad/) ? "Meta" : "Control";
      await page.keyboard.down(key);
      await page.waitForTimeout(250);
      expect(await toolOn(page, "select")).toBe(true);
      await page.mouse.move(line.x, line.y);
      await page.mouse.down();
      await page.mouse.move(line.x + 50, line.y + 30, { steps: 6 });
      // The key is let go in the middle (the hold's end waits for the release of the mouse), and then a tool's key is a bare one.
      await page.keyboard.up(key);
      await page.keyboard.press("o");
      await page.mouse.move(line.x + 90, line.y + 50, { steps: 6 });
      await page.mouse.up();
      await frames(page);
      const moved = await moveOf(page, before);
      near(moved.dx, 90, 4);
      near(moved.dy, 50, 4);
      expect(await toolOn(page, "ellipse"), "the key's tool, not the one the hold came from").toBe(true);
      expect(errors).toEqual([]);
    });

    for (const kind of ["rect", "ellipse"] as const) {
      it(`with ${kind} active, the mark just drawn is moved from inside its frame, and the comment box stays`, async () => {
        const { page } = await open();
        await startAdding(page);
        await page.locator(`.dock [data-tool="${kind}"]`).click();
        const c = await around(cta(page));
        await drag(page, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
        await waitState(page, "commenting");
        // (A new note's element is hidden until a later frame gives it its box: measure after it.)
        await frames(page);
        const inside = { x: c.x1 + (c.x2 - c.x1) * 0.25, y: (c.y1 + c.y2) / 2 };
        const from = await noteCanvas(page);
        await drag(page, inside, { x: inside.x + 50, y: inside.y + 30 });
        await frames(page);
        expect(await state(page)).toBe("commenting");
        expect((await notes(page)).length).toBe(1);
        const to = await noteCanvas(page);
        near(to.x - from.x, 50, 4);
        near(to.y - from.y, 30, 4);
      });
    }

    it("with Pen active, a press inside the mark's frame draws: the box closes and the next mark is made", async () => {
      const { page } = await open();
      await startAdding(page);
      await page.locator('.dock [data-tool="rect"]').click();
      const c = await around(cta(page));
      await drag(page, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
      await waitState(page, "commenting");
      await page.locator('.dock [data-tool="freehand"]').click();
      const inside = { x: c.x1 + (c.x2 - c.x1) * 0.25, y: (c.y1 + c.y2) / 2 };
      await page.mouse.move(inside.x, inside.y);
      await page.mouse.down();
      await page.mouse.move(inside.x + 40, inside.y + 40, { steps: 5 });
      await page.mouse.move(inside.x + 80, inside.y, { steps: 5 });
      await page.mouse.up();
      await waitState(page, "commenting");
      expect((await notes(page)).length).toBe(2);
    });
  });
});

describe("a route change while the comment of a note opened with Select is edited", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  it("is carried out when the edit is left: the next note is of the page it is drawn on", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    await page.goto(new URL("spa/pricing", tryout.url).href);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    const waitState = (want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
    await page.keyboard.press("Alt+Shift+D");
    await waitState("drawing");
    await page.locator('.dock [data-tool="rect"]').click();
    const target = page.locator('[data-testid="pricing-cta"]');
    const r = (await target.boundingBox())!;
    await page.mouse.move(r.x - 12, r.y - 12);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width + 12, r.y + r.height + 12, { steps: 8 });
    await page.mouse.up();
    await waitState("commenting");
    await page.locator(".comment textarea").fill("first");
    await page.keyboard.press("Control+Enter");
    await waitState("drawing");
    // Select, open the note's box from its pin and start to edit its comment.
    await page.keyboard.press("v");
    await page.locator('.badge[aria-label="Open note 1"]').click();
    await page.locator(".card").waitFor();
    await page.locator(".card button.text").click();
    await page.locator(".card textarea").waitFor();
    // The app goes to another route; the watcher sees it (500 ms), and the swap waits for the edit.
    await page.evaluate(() => history.pushState({}, "", "/spa/about"));
    await page.waitForTimeout(1200);
    expect(await page.locator('.badge[aria-label="Open note 1"]').count()).toBe(1);
    // Leaving the edit carries the swap out: the notes of /spa/about (none) are shown, and the session has ended.
    await page.keyboard.press("Escape");
    await waitState("idle");
    expect(await page.evaluate(() => (window as W).overlay!.getDocument().notes.length)).toBe(0);
    // The next note is stored under the page it is drawn on.
    await page.keyboard.press("Alt+Shift+D");
    await waitState("drawing");
    await page.locator('.dock [data-tool="rect"]').click();
    await page.mouse.move(300, 300);
    await page.mouse.down();
    await page.mouse.move(420, 380, { steps: 8 });
    await page.mouse.up();
    await waitState("commenting");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Escape");
    await waitState("idle");
    await page.waitForTimeout(700);
    const stored = await page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith("doodl-notes:") && !key.endsWith("settings"))
        .map((key) => ({ key, count: JSON.parse(localStorage.getItem(key)!).notes?.length ?? 0 })),
    );
    const about = stored.find((item) => item.key.includes("/spa/about"));
    const pricing = stored.find((item) => item.key.includes("/spa/pricing"));
    expect(about?.count).toBe(1);
    expect(pricing?.count).toBe(1);
  });
});

describe("by touch", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  it("a finger drags the number alone, and a swipe over the open mark scrolls the page and leaves the note as it is", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(tryout.url);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    const cdp = await context.newCDPSession(page);
    const waitState = (want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
    const notes = () => page.evaluate(() => (window as W).overlay!.getDocument().notes);
    const finger = async (a: [number, number], b: [number, number], steps = 12) => {
      const at = (x: number, y: number) => [{ x, y, id: 1 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(...a) });
      for (let i = 1; i <= steps; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps) });
        await page.waitForTimeout(20);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(300);
    };
    // A note by mouse (a mouse still works on a touch screen).
    await page.keyboard.press("Alt+Shift+D");
    await waitState("drawing");
    await page.locator('.dock [data-tool="rect"]').tap();
    await page.mouse.move(40, 90);
    await page.mouse.down();
    await page.mouse.move(200, 190, { steps: 8 });
    await page.mouse.up();
    await waitState("commenting");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Escape");
    await waitState("idle");
    const before = (await notes())[0]!;
    // The number, by finger.
    const pin = (await page.locator(".badge").boundingBox())!;
    await finger([pin.x + pin.width / 2, pin.y + pin.height / 2], [pin.x + pin.width / 2 + 40, pin.y + pin.height / 2 + 30]);
    expect((await notes())[0]!.pin).toEqual({ dx: 40, dy: 30 });
    // Open it, and swipe over the mark: the page scrolls, the note is as it was.
    await page.locator(".badge").tap();
    await page.locator(".card").waitFor();
    const scrolled = await page.evaluate(() => scrollY);
    await finger([120, 140], [120, 100]);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(scrolled);
    const after = (await notes())[0]!;
    expect(after.shapes).toEqual(before.shapes);
    expect(after.target.box).toEqual(before.target.box);
    expect(errors).toEqual([]);
  });
});
