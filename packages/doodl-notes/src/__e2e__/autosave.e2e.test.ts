/**
 * The comment box of a new note has no buttons, in real Chromium with real input: the note is added as soon as its mark
 * ends (one step of the history), what is typed is saved as it is typed (not a step: the field has its own undo), and
 * the box closes with Escape, Ctrl/⌘+Enter or a click outside it, leaving the note as it is. See `vitest.e2e.config.ts`
 * for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
  unmount(): void;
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

describe("the comment box of a new note saves as you type", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(path = "") {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url + path);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await page.locator('[data-testid="pricing-cta"]').evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    return { page, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const comments = async (page: Page) => (await notes(page)).map((note) => note.comment);
  const waitComments = (page: Page, want: string[]) =>
    page.waitForFunction((expected) => JSON.stringify((window as W).overlay!.getDocument().notes.map((note) => note.comment)) === JSON.stringify(expected), want);
  /** The comments of the notes in storage (what a reload would restore). */
  const stored = (page: Page, key = "doodl-notes:notes:/") =>
    page.evaluate((k) => {
      const raw = localStorage.getItem(k);
      return raw === null ? null : (JSON.parse(raw).notes as Array<{ comment: string }>).map((note) => note.comment);
    }, key);
  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const field = (page: Page) => page.locator(".comment textarea");
  const free = (page: Page) => page.locator('[data-testid="free-cta"]');
  const team = (page: Page) => page.locator('[data-testid="team-cta"]');
  const undo = (page: Page) => page.locator(".dock .undo:visible");
  const redo = (page: Page) => page.locator(".dock .redo:visible");
  const disabled = async (locator: Locator) => (await locator.getAttribute("aria-disabled")) === "true";

  async function around(target: Locator, pad = 12): Promise<Corners> {
    const r = await box(target);
    return { x1: r.x - pad, y1: r.y - pad, x2: r.x + r.width + pad, y2: r.y + r.height + pad };
  }
  async function startAdding(page: Page, tool: "rect" | "ellipse" | "freehand" = "rect"): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.locator(`.dock [data-tool="${tool}"]`).click();
  }
  /** One mark in the current tool: a drag corner to corner, or a loop round it (the pen). */
  async function drawMark(page: Page, tool: string, c: Corners, release = true): Promise<void> {
    if (tool === "freehand") {
      const [cx, cy] = [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];
      const [rx, ry] = [(c.x2 - c.x1) / 2, (c.y2 - c.y1) / 2];
      await page.mouse.move(cx + rx, cy);
      await page.mouse.down();
      for (let i = 1; i <= 40; i++) await page.mouse.move(cx + rx * Math.cos((i / 40) * Math.PI * 2), cy + ry * Math.sin((i / 40) * Math.PI * 2));
    } else {
      await page.mouse.move(c.x1, c.y1);
      await page.mouse.down();
      await page.mouse.move(c.x2, c.y2, { steps: 8 });
    }
    if (release) await page.mouse.up();
  }
  /** A mark round the Free plan's button, its comment box open. */
  async function firstMark(page: Page, tool: "rect" | "ellipse" | "freehand" = "rect"): Promise<Corners> {
    await startAdding(page, tool);
    const corners = await around(free(page));
    await drawMark(page, tool, corners);
    await waitState(page, "commenting");
    return corners;
  }
  /** A spot of empty page, clear of the marks and of the open box. */
  const EMPTY = { x: 720, y: 60 };

  it("adds the note when the mark ends and saves what is typed a moment after the last key: it is there after a reload", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    // The note is there at once, with no comment (its undo step waits for the box to close: the dock's Undo is off while it is open).
    expect(await comments(page)).toEqual([""]);
    expect(await disabled(undo(page))).toBe(true);
    await page.keyboard.type("Make it bigger");
    await waitComments(page, ["Make it bigger"]);
    // Nothing was done to the box while it saved: the field has its text and the focus.
    expect(await field(page).inputValue()).toBe("Make it bigger");
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.localName)).toBe("textarea");
    // Storage has it a moment later, without the box having been closed.
    await page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/")?.includes("Make it bigger"));
    expect(await state(page)).toBe("commenting");
    // Typing made no step: closing the box shows the add as the one step.
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 1");
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    expect(await comments(page)).toEqual(["Make it bigger"]);
    expect(errors).toEqual([]);
  });

  it("does not move the caret or change the text while it saves, and the field's own undo is saved too", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("hello");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await waitComments(page, ["hello"]);
    await page.waitForTimeout(400);
    expect(await field(page).evaluate((area: HTMLTextAreaElement) => [area.selectionStart, area.selectionEnd])).toEqual([3, 3]);
    await page.keyboard.type("X");
    expect(await field(page).inputValue()).toBe("helXlo");
    await waitComments(page, ["helXlo"]);
    // Ctrl+Z in the field is the text's own undo (not the overlay's), and what it leaves is saved.
    await page.keyboard.press("ControlOrMeta+z");
    expect(await field(page).inputValue()).toBe("hello");
    await waitComments(page, ["hello"]);
    expect(await state(page)).toBe("commenting");
    expect(await notes(page)).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("waits for an IME composition to end before it saves what is in the field", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await field(page).evaluate((area: HTMLTextAreaElement) => {
      area.focus();
      area.dispatchEvent(new CompositionEvent("compositionstart"));
      area.value = "你好";
      area.dispatchEvent(new InputEvent("input", { isComposing: true, data: "你好", inputType: "insertCompositionText" }));
    });
    await page.waitForTimeout(700);
    expect(await comments(page)).toEqual([""]);
    await field(page).evaluate((area: HTMLTextAreaElement) => area.dispatchEvent(new CompositionEvent("compositionend", { data: "你好" })));
    await waitComments(page, ["你好"]);
    expect(await field(page).inputValue()).toBe("你好");
    expect(errors).toEqual([]);
  });

  it("flushes at once when the page is left, when the box closes, on Done and on unmount", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("left in a hurry");
    // pagehide: the text is in the note and in storage in the same task, with no wait for the moments that would save it.
    const [inNote, inStorage] = await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide"));
      return [(window as W).overlay!.getDocument().notes[0]!.comment, localStorage.getItem("doodl-notes:notes:/")?.includes("left in a hurry") === true];
    });
    expect(inNote).toBe("left in a hurry");
    expect(inStorage).toBe(true);

    // The box closes with Escape: the typed text is in the note before the next frame.
    await field(page).fill("closed in a hurry");
    await page.keyboard.press("Escape");
    expect(await comments(page)).toEqual(["closed in a hurry"]);
    expect(await state(page)).toBe("drawing");

    // Done, with a box open: the note stays with its text.
    await drawMark(page, "rect", await around(team(page)));
    await waitState(page, "commenting");
    await page.keyboard.type("done in a hurry");
    await page.locator('.dock button[data-action="done"]').click();
    expect(await comments(page)).toEqual(["closed in a hurry", "done in a hurry"]);
    expect(await state(page)).toBe("idle");

    // Unmount, with a box open: nothing typed is lost.
    await startAdding(page);
    // (Further out than the first mark round it: a press on that mark's number is the number's.)
    await drawMark(page, "rect", await around(free(page), 36));
    await waitState(page, "commenting");
    await page.keyboard.type("unmounted in a hurry");
    const kept = await page.evaluate(() => {
      const overlay = (window as W).overlay!;
      overlay.unmount();
      const raw = localStorage.getItem("doodl-notes:notes:/");
      return raw === null ? null : (JSON.parse(raw).notes as Array<{ comment: string }>).map((note) => note.comment);
    });
    expect(kept).toEqual(["closed in a hurry", "done in a hurry", "unmounted in a hurry"]);
    expect(errors).toEqual([]);
  });

  it("flushes when the route changes under an open box: the text is stored under the page it was typed on", async () => {
    const { page, errors } = await open("spa/pricing");
    await startAdding(page);
    await drawMark(page, "rect", await around(page.locator('[data-testid="pricing-cta"]')));
    await waitState(page, "commenting");
    await page.keyboard.type("typed on pricing");
    // (The app's own navigation: a press on the page would be outside the box, which it would close.)
    await page.locator("a[data-link]", { hasText: "About" }).evaluate((anchor) => (anchor as HTMLElement).click());
    await page.waitForFunction(() => location.pathname === "/spa/about");
    await page.waitForTimeout(900);
    // The swap waits for the box; what was typed is in storage already, under the page it belongs to.
    expect(await state(page)).toBe("commenting");
    expect(await stored(page, "doodl-notes:notes:/spa/pricing")).toEqual(["typed on pricing"]);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await stored(page, "doodl-notes:notes:/spa/pricing")).toEqual(["typed on pricing"]);
    expect(errors).toEqual([]);
  });

  it("is one undo step for a new note with its mark and what was typed in it, and redo brings both back", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("first note");
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await drawMark(page, "rect", await around(team(page)));
    await waitState(page, "commenting");
    await page.keyboard.type("second note");
    // The box closes with an outside click; the box's own typing has made no step.
    await page.mouse.click(EMPTY.x, EMPTY.y);
    await waitState(page, "drawing");
    expect(await comments(page)).toEqual(["first note", "second note"]);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 2");
    await undo(page).click();
    expect(await comments(page)).toEqual(["first note"]);
    expect(await page.locator(".note").count()).toBe(1);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 1");
    expect(await redo(page).getAttribute("aria-label")).toBe("Redo: add note 2");
    await redo(page).click();
    expect(await comments(page)).toEqual(["first note", "second note"]);
    expect(await page.locator(".note").count()).toBe(2);
    expect(await disabled(redo(page))).toBe(true);
    // Both go with two steps, and come back with two.
    await undo(page).click();
    await undo(page).click();
    expect(await notes(page)).toEqual([]);
    expect(await disabled(undo(page))).toBe(true);
    await redo(page).click();
    await redo(page).click();
    expect(await comments(page)).toEqual(["first note", "second note"]);
    expect(errors).toEqual([]);
  });

  it("makes typing no step: undoing or redoing another step keeps the typed text, and redoing an add keeps it", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("v1");
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    // A colour step, then a new text in the open note's box (typing: no step).
    await page.locator(".badge").click();
    await page.locator('.card .swatch[title="Green"]').click();
    await page.locator(".card .text").click();
    await page.locator(".card textarea").fill("v2");
    await page.keyboard.press("Escape");
    await waitComments(page, ["v2"]);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: change colour of note 1");
    // Undo the colour: the text stays what was typed, not what it was when the colour changed.
    await undo(page).click();
    expect((await notes(page))[0]!.comment).toBe("v2");
    expect((await notes(page))[0]!.color).toBeUndefined();
    await redo(page).click();
    expect((await notes(page))[0]!.comment).toBe("v2");
    expect((await notes(page))[0]!.color).toBe("#30a46c");
    // Undo the colour and the add; redo the add: the note is back with its latest text, and so is the redone colour.
    await undo(page).click();
    await undo(page).click();
    expect(await notes(page)).toEqual([]);
    await redo(page).click();
    expect(await comments(page)).toEqual(["v2"]);
    await redo(page).click();
    expect((await notes(page))[0]!.comment).toBe("v2");
    // A deleted note comes back with its latest text.
    await page.locator(".badge").click();
    await page.locator(".card .text").click();
    await page.locator(".card textarea").fill("v3");
    await page.keyboard.press("Escape");
    await page.locator(".card .danger").click();
    expect(await notes(page)).toEqual([]);
    await undo(page).click();
    expect(await comments(page)).toEqual(["v3"]);
    expect(errors).toEqual([]);
  });

  it("keeps the note and its text with Escape, and an empty comment too", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("kept by Escape");
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await comments(page)).toEqual(["kept by Escape"]);
    expect(await page.locator(".comment").count()).toBe(0);
    await drawMark(page, "rect", await around(team(page)));
    await waitState(page, "commenting");
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await comments(page)).toEqual(["kept by Escape", ""]);
    // The next Escape ends the session, as before.
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await comments(page)).toEqual(["kept by Escape", ""]);
    expect(errors).toEqual([]);
  });

  for (const tool of ["rect", "ellipse", "freehand"] as const) {
    it(`closes the box with a click outside it and makes no mark (${tool}); a press that drags starts the next mark with that same press`, async () => {
      const { page, errors } = await open();
      await firstMark(page, tool);
      await page.keyboard.type("one");
      // A click: pressed and released on the spot.
      await page.mouse.click(EMPTY.x, EMPTY.y);
      await waitState(page, "drawing");
      expect(await page.locator(".comment").count()).toBe(0);
      expect(await comments(page)).toEqual(["one"]);
      // The next note, its box open.
      await drawMark(page, tool, await around(team(page)));
      await waitState(page, "commenting");
      expect(await notes(page)).toHaveLength(2);
      await page.keyboard.type("two");
      // A press that moves less than the drag threshold is a click too: the box closes, and no mark is made.
      await drawMark(page, tool, { x1: EMPTY.x, y1: EMPTY.y, x2: EMPTY.x + 2, y2: EMPTY.y + 2 });
      await page.waitForTimeout(150);
      expect(await state(page)).toBe("drawing");
      expect(await comments(page)).toEqual(["one", "two"]);
      // The next note again, then a drag outside the box and the mark: the box closes (with its text) and the same
      // drag is the next mark. (Further out than the second one: a press on its number is the number's.)
      await drawMark(page, tool, await around(team(page), 30));
      await waitState(page, "commenting");
      await page.keyboard.type("three");
      await drawMark(page, tool, { x1: EMPTY.x, y1: EMPTY.y, x2: EMPTY.x + 160, y2: EMPTY.y + 70 });
      await waitState(page, "commenting");
      expect(await comments(page)).toEqual(["one", "two", "three", ""]);
      expect(await page.locator(".comment .head").textContent()).toBe("Note 4");
      await page.keyboard.press("Escape");
      await waitState(page, "drawing");
      expect(await page.locator(`.dock [data-tool="${tool}"]`).getAttribute("aria-pressed")).toBe("true");
      expect(errors).toEqual([]);
    });
  }

  it("does not count a click in the box, on the mark, on its handle or in the dock as outside", async () => {
    const { page, errors } = await open();
    const corners = await firstMark(page);
    await page.keyboard.type("stays open");
    // The box's header and field.
    const head = await box(page.locator(".comment .head"));
    await page.mouse.click(head.x + head.width / 2, head.y + head.height / 2);
    await field(page).click();
    expect(await state(page)).toBe("commenting");
    // The mark's stroke and a handle (a press and release in place).
    await page.mouse.click(corners.x1, (corners.y1 + corners.y2) / 2);
    expect(await state(page)).toBe("commenting");
    await page.mouse.click(corners.x2, corners.y2);
    expect(await state(page)).toBe("commenting");
    // A tool and (the colours are off while the box is open) the dock's grip.
    await page.locator('.dock [data-tool="ellipse"]').click();
    expect(await state(page)).toBe("commenting");
    expect(await field(page).inputValue()).toBe("stays open");
    expect(await notes(page)).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("closes the box with a click outside with Select, and the click draws nothing", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("select next");
    await page.locator('.dock [data-tool="select"]').click();
    expect(await state(page)).toBe("commenting");
    await page.mouse.click(EMPTY.x, EMPTY.y);
    await waitState(page, "drawing");
    expect(await page.locator(".comment").count()).toBe(0);
    expect(await comments(page)).toEqual(["select next"]);
    expect(await page.locator('.dock [data-tool="select"]').getAttribute("aria-pressed")).toBe("true");
    // Select goes on: the mark of the note can be picked and moved, as with any note.
    expect(await page.locator(".draw").count()).toBe(1);
    expect(errors).toEqual([]);
  });

  it("closes the box with a click outside with Highlight, and the page gets the click as it does today", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("highlight next");
    await page.locator('.dock [data-tool="highlight"]').click();
    expect(await state(page)).toBe("commenting");
    await page.evaluate(() => {
      (window as any).__clicks = 0;
      document.addEventListener("click", () => ((window as any).__clicks += 1));
    });
    const paragraph = await box(page.locator("article p").first());
    await page.mouse.click(paragraph.x + 4, paragraph.y + 4);
    await waitState(page, "highlighting");
    expect(await page.locator(".comment").count()).toBe(0);
    expect(await comments(page)).toEqual(["highlight next"]);
    expect(await page.evaluate(() => (window as any).__clicks as number)).toBe(1);
    // A selection afterwards is the next note, as before.
    const r = await box(page.locator("article p").nth(2));
    await page.mouse.move(r.x + 2, r.y + 8);
    await page.mouse.down();
    await page.mouse.move(r.x + 260, r.y + 8, { steps: 6 });
    await page.mouse.up();
    await waitState(page, "commenting");
    expect(await notes(page)).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it("puts the focus on the tool of the dock when the box of a new note is closed", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.getAttribute("data-tool"))).toBe("rect");
    expect(errors).toEqual([]);
  });

  it("moves the mark of a new note while its box is open as part of the step that added it", async () => {
    const { page, errors } = await open();
    const corners = await firstMark(page);
    await page.keyboard.type("moved");
    const mid = { x: corners.x1, y: corners.y1 + (corners.y2 - corners.y1) * 0.25 };
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x - 30, mid.y + 20, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    expect(await state(page)).toBe("commenting");
    const [note] = await notes(page);
    const x = note!.target.box.x + note!.shapes[0].x;
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    // Still the one step: undo takes the note away, and redo brings it back where it was moved to.
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 1");
    await undo(page).click();
    expect(await notes(page)).toEqual([]);
    await redo(page).click();
    const [back] = await notes(page);
    expect(back!.comment).toBe("moved");
    expect(Math.abs(back!.target.box.x + back!.shapes[0].x - x)).toBeLessThan(1);
    expect(errors).toEqual([]);
  });

  // ── The colour of a new note ──
  const BLUE = "#3e63dd";
  const GREEN = "#30a46c";
  const dot = (page: Page, name: string) => page.locator(`.comment .swatch[title="${name}"]`);
  const borderOf = (page: Page) => page.locator(".comment").evaluate((form) => getComputedStyle(form).borderTopColor);
  const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;

  it("has the open note's row of six colour dots under the field: same names, order and pressed ring", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    const names = await page.locator(".comment .swatch").evaluateAll((all) => all.map((b) => [b.getAttribute("title"), b.getAttribute("aria-label"), b.getAttribute("aria-pressed")]));
    expect(names).toEqual([
      ["Red", "Red", "true"],
      ["Orange", "Orange", "false"],
      ["Yellow", "Yellow", "false"],
      ["Green", "Green", "false"],
      ["Blue", "Blue", "false"],
      ["Purple", "Purple", "false"],
    ]);
    expect(await page.locator(".comment .swatches").getAttribute("aria-label")).toBe("Colour");
    // Under the field, in the same place as in an open note's box (the last row).
    const [fieldBox, rowBox, formBox] = [await box(field(page)), await box(page.locator(".comment .swatches")), await box(page.locator(".comment"))];
    expect(rowBox.y).toBeGreaterThan(fieldBox.y + fieldBox.height - 1);
    expect(formBox.y + formBox.height - (rowBox.y + rowBox.height)).toBeLessThan(14);
    // The open note's box has the same ones (same size too).
    const own = await box(page.locator(".comment .swatch").first());
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await page.locator(".badge").click();
    await page.locator(".card").waitFor();
    const mine = await box(page.locator(".card .swatch").first());
    const mineNames = await page.locator(".card .swatch").evaluateAll((all) => all.map((b) => b.getAttribute("title")));
    expect(mineNames).toEqual(names.map((entry) => entry[0]));
    expect(mine.width).toBeCloseTo(own.width, 0);
    expect(mine.height).toBeCloseTo(own.height, 0);
    expect(errors).toEqual([]);
  });

  it("recolours this note at once: the mark, the pin, the box and its header dot; the dock's colour for the next notes stays; the caret stays in the field", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("ab");
    const before = await borderOf(page);
    // A mouse press on a dot (not a script click): the field keeps the focus and the caret.
    const target = await box(dot(page, "Blue"));
    await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.localName)).toBe("textarea");
    await page.keyboard.type("c");
    expect(await field(page).inputValue()).toBe("abc");
    // Digits typed in the field stay text (they are the dock's colour keys elsewhere).
    await page.keyboard.type("5");
    expect(await field(page).inputValue()).toBe("abc5");
    const [note] = await notes(page);
    expect(note!.color).toBe(BLUE);
    expect(note!.shapes.every((shape: any) => shape.style.stroke === BLUE)).toBe(true);
    expect(await borderOf(page)).toBe(rgb(BLUE));
    expect(await borderOf(page)).not.toBe(before);
    expect(await dot(page, "Blue").getAttribute("aria-pressed")).toBe("true");
    expect(await dot(page, "Red").getAttribute("aria-pressed")).toBe("false");
    expect(await page.locator(".comment .head .dot").evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(rgb(BLUE));
    // The pin (the badge) has the note's colour; the dock's colour for the next notes is still red.
    expect(await page.locator(".badge").first().evaluate((badge) => getComputedStyle(badge).backgroundColor)).toBe(rgb(BLUE));
    expect(await page.locator('.dock .swatch[aria-pressed="true"]').getAttribute("title")).toMatch(/^Red/);
    // The mark on the canvas is the note's colour too: the next note is red again.
    await waitComments(page, ["abc5"]);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await drawMark(page, "rect", await around(team(page)));
    await waitState(page, "commenting");
    expect((await notes(page))[1]!.color).toBeUndefined();
    // Storage has the colour, like the text.
    await page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/")?.includes("#3e63dd"));
    expect(errors).toEqual([]);
  });

  it("reaches the dots with Tab after the field, with a focus ring, and Enter on one picks it", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("keys");
    await page.keyboard.press("Tab");
    const focus = () => page.evaluate(() => { const a = document.querySelector("doodl-notes")!.shadowRoot!.activeElement as HTMLElement | null; return [a?.localName, a?.getAttribute("title")]; });
    expect(await focus()).toEqual(["button", "Red"]);
    expect(await dot(page, "Red").evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe("none");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    expect(await focus()).toEqual(["button", "Green"]);
    await page.keyboard.press("Enter");
    expect((await notes(page))[0]!.color).toBe(GREEN);
    // The key reached the dot, not the page or the session: the box is open, with its text.
    expect(await state(page)).toBe("commenting");
    expect(await field(page).inputValue()).toBe("keys");
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(errors).toEqual([]);
  });

  it("is part of the note's add: one Undo takes the note back, Redo brings it with its last colour and text; a closed note's colour is its own step", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await page.keyboard.type("coloured");
    await dot(page, "Blue").click();
    await dot(page, "Purple").click();
    await waitComments(page, ["coloured"]);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 1");
    await undo(page).click();
    expect(await notes(page)).toEqual([]);
    expect(await disabled(undo(page))).toBe(true);
    await redo(page).click();
    const [back] = await notes(page);
    expect(back!.comment).toBe("coloured");
    expect(back!.color).toBe("#8e4ec6");
    expect(back!.shapes.every((shape: any) => shape.style.stroke === "#8e4ec6")).toBe(true);
    // On the closed note a colour is a step of its own, as before.
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await page.locator(".badge").click();
    await page.locator('.card .swatch[title="Green"]').click();
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: change colour of note 1");
    expect(errors).toEqual([]);
  });

  it("recolours a note that is still empty, and a highlight note", async () => {
    const { page, errors } = await open();
    await firstMark(page);
    await dot(page, "Orange").click();
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await comments(page)).toEqual([""]);
    expect((await notes(page))[0]!.color).toBe("#f76b15");
    // A highlight note: yellow by default, the dot recolours it.
    await page.locator('.dock [data-tool="highlight"]').click();
    await waitState(page, "highlighting");
    const paragraph = await box(page.locator("article p").first());
    await page.mouse.move(paragraph.x + 2, paragraph.y + 8);
    await page.mouse.down();
    await page.mouse.move(paragraph.x + 260, paragraph.y + 8, { steps: 6 });
    await page.mouse.up();
    await waitState(page, "commenting");
    expect(await dot(page, "Yellow").getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.type("quote");
    await dot(page, "Green").click();
    expect(await field(page).inputValue()).toBe("quote");
    const second = (await notes(page))[1]!;
    expect(second.kind).toBe("highlight");
    expect(second.color).toBe(GREEN);
    expect(await borderOf(page)).toBe(rgb(GREEN));
    await page.keyboard.press("Escape");
    await waitState(page, "highlighting");
    await undo(page).click();
    expect((await notes(page)).map((note) => note.kind)).toEqual(["drawing"]);
    await redo(page).click();
    expect((await notes(page))[1]!.color).toBe(GREEN);
    expect((await notes(page))[1]!.comment).toBe("quote");
    expect(errors).toEqual([]);
  });

  it("keeps the taller box clear of the mark and on screen near the bottom edge", async () => {
    const { page, errors } = await open();
    await page.setViewportSize({ width: 1440, height: 640 });
    await free(page).evaluate((element) => element.scrollIntoView({ block: "end" }));
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const corners = await firstMark(page);
    const form = await box(page.locator(".comment"));
    expect(form.y).toBeGreaterThanOrEqual(0);
    expect(form.y + form.height).toBeLessThanOrEqual(640);
    expect(form.x + form.width).toBeLessThanOrEqual(1440);
    // Not on the mark: above it when there is no room below.
    const overlap = form.x < corners.x2 && form.x + form.width > corners.x1 && form.y < corners.y2 && form.y + form.height > corners.y1;
    expect(overlap).toBe(false);
    // The row is whole inside the window.
    const row = await box(page.locator(".comment .swatches"));
    expect(row.y + row.height).toBeLessThanOrEqual(640);
    expect(errors).toEqual([]);
  });
});
