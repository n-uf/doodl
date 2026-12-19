/**
 * Hold ⌘ (Ctrl off the Mac) for Select, in real Chromium with real input: while the modifier is held with Highlight, Box, Oval
 * or Pen on, the overlay acts as Select, and the tool is back when it is let go.
 * - the bar shows Select while it is held (after 120 ms alone, or at once on a press with it), the tool and its colour come back;
 *   the tool chosen is not changed (Add note starts with it next time);
 * - nothing on the page moves because the key is down: numbers and marks stay where they are until a mark is pressed;
 * - the moving rule is Select's: the mark moves the whole note, the number moves alone, a slip under 4 px is a click;
 * - Cmd+Z, Cmd+C and the like are not a Select (nothing flickers), and keep working;
 * - a press with the modifier is read from the press itself (also when the key went down unseen) and ends with it;
 * - a lost key up (window blur, the page hidden, a press with no modifier) gives the tool back;
 * - a gesture begun under the hold ends as a Select gesture, also when the key is let go first; a drawing under way is not switched;
 * - a box with text open keeps its text; a click on a page element under the canvas is not the page's;
 * - the other modifier (Ctrl on a Mac) does nothing, and nothing happens with the shortcuts off;
 * - after the release the mark is not in hand, and a box opened during the hold has closed with its text kept;
 * - the hints say it, on one line, with ⌘ and with Ctrl.
 * See `vitest.e2e.config.ts` for how to run it.
 */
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
type Corners = { x1: number; y1: number; x2: number; y2: number };
type Tool = "select" | "highlight" | "rect" | "ellipse" | "freehand";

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

describe("hold the modifier for Select", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  /** `platform`: what the page is told it runs on (the modifier is Meta on a Mac, Control elsewhere). `keys: false` turns the shortcuts off. */
  async function open(options: { platform?: "Mac" | "Win"; keys?: boolean; path?: string } = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
    contexts.push(context);
    await context.addInitScript(
      ([platform, keys]) => {
        if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true, ...(keys === false ? { keys: false } : {}) }));
        if (platform) Object.defineProperty(Navigator.prototype, "platform", { get: () => (platform === "Mac" ? "MacIntel" : "Win32") });
      },
      [options.platform, options.keys] as const,
    );
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    // (The fixture has no favicon: that 404 is not the overlay's.)
    page.on("console", (message) => message.type() === "error" && !message.text().includes("404") && errors.push(message.text()));
    await page.goto(new URL(options.path ?? "", tryout.url).href);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    const platform = await page.evaluate(() => navigator.platform);
    const mac = /Mac|iPhone|iPad/.test(platform);
    return { page, context, errors, mod: mac ? "Meta" : "Control", other: mac ? "Control" : "Meta", mac };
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
  const noteCanvas = (page: Page) => box(page.locator(".note canvas").first());
  const markAt = (note: Record<string, any>) => ({ x: note.target.box.x + note.shapes[0].x, y: note.target.box.y + note.shapes[0].y });
  const undoLabel = (page: Page) => page.locator(".dock .undo:visible").getAttribute("title");
  /** The tool pressed in the bar. */
  const pressed = (page: Page) => page.locator('.dock [data-tool][aria-pressed="true"]').getAttribute("data-tool");
  const waitPressed = (page: Page, tool: Tool) => page.locator(`.dock [data-tool="${tool}"][aria-pressed="true"]`).waitFor();
  const colour = (page: Page) => page.locator(".dock [data-color][aria-pressed='true']").getAttribute("data-color");
  const countClicks = (page: Page) =>
    page.evaluate(() => {
      (window as W).__clicks = 0;
      document.addEventListener("click", (event) => ((event.target as Element).localName !== "doodl-notes" ? ((window as W).__clicks! += 1) : 0), true);
    });
  const clicks = (page: Page) => page.evaluate(() => (window as W).__clicks);

  async function startAdding(page: Page, tool: Tool = "rect"): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    if (tool !== "freehand") await page.locator(`.dock [data-tool="${tool}"]`).click();
    if (tool === "highlight") await waitState(page, "highlighting");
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
  /** A note with a Box round the button, the session going on with Box (or `tool`). */
  async function addBoxNote(page: Page, comment: string, tool: Tool = "rect"): Promise<Corners> {
    await startAdding(page, "rect");
    const c = await around(cta(page));
    await drag(page, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    if (tool !== "rect") {
      await page.locator(`.dock [data-tool="${tool}"]`).click();
      await waitState(page, tool === "highlight" ? "highlighting" : "drawing");
    }
    await frames(page);
    return c;
  }
  /** A point on the top edge of a box mark, a quarter of the way along (the middle is the top handle's). */
  const topEdge = (c: Corners) => ({ x: c.x1 + (c.x2 - c.x1) * 0.25, y: c.y1 });
  /** Every number and every mark's canvas, where they are on the screen now. */
  const layout = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const at = (element: Element) => {
        const r = element.getBoundingClientRect();
        return [Math.round(r.x * 10) / 10, Math.round(r.y * 10) / 10, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10];
      };
      return { pins: [...root.querySelectorAll(".badge")].map(at), marks: [...root.querySelectorAll(".note canvas")].map(at) };
    });
  /** A press with the modifier on it and no key event: what a press does when the key went down where the page did not see it. */
  async function cdpDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, modifiers: number): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", x: number, y: number, buttons: number) =>
      cdp.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1, modifiers });
    await send("mouseMoved", from.x, from.y, 0);
    await send("mousePressed", from.x, from.y, 1);
    for (let i = 1; i <= 8; i++) await send("mouseMoved", from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8, 1);
    await send("mouseReleased", to.x, to.y, 0);
    await cdp.detach();
  }

  it("shows Select in the bar while the modifier is held and gives Box back, with its colour, when it is let go; Add note next time starts with Box", async () => {
    const { page, mod, errors } = await open();
    await startAdding(page, "rect");
    await page.locator('.dock [data-color]').nth(2).click();
    const chosen = await colour(page);
    expect(await pressed(page)).toBe("rect");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    expect(await state(page)).toBe("drawing");
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
    expect(await colour(page)).toBe(chosen);
    // The session ends while the key is down: the next one starts with Box, not Select.
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.locator('.dock [data-action="done"]').click();
    await waitState(page, "idle");
    await page.keyboard.up(mod);
    await startAdding(page, "freehand");
    expect(await pressed(page)).toBe("rect");
    expect(errors).toEqual([]);
  });

  it("Highlight too: Select while held, Highlight (and its selection reading) back on release", async () => {
    const { page, mod } = await open();
    await startAdding(page, "highlight");
    expect(await state(page)).toBe("highlighting");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    expect(await state(page)).toBe("drawing");
    await page.keyboard.up(mod);
    await waitPressed(page, "highlight");
    await waitState(page, "highlighting");
  });

  for (const tool of ["rect", "ellipse", "freehand"] as const) {
    it(`${tool}: a click on the page's button under the canvas, ⌘ held, is not the page's, and opens nothing`, async () => {
      const { page, context, mod } = await open();
      await startAdding(page, tool);
      await countClicks(page);
      const popups: string[] = [];
      context.on("page", (made) => popups.push(made.url()));
      const url = page.url();
      const c = await around(cta(page), 0);
      await page.keyboard.down(mod);
      await waitPressed(page, "select");
      await page.mouse.click((c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2);
      await page.keyboard.up(mod);
      await waitPressed(page, tool);
      expect(await clicks(page)).toBe(0);
      expect(popups).toEqual([]);
      expect(page.url()).toBe(url);
    });
  }

  it("nothing on the page moves because the key is down: numbers and marks stay until a mark is pressed, then that note's number steps out", async () => {
    const { page, mod } = await open();
    const c = await addBoxNote(page, "Make it louder");
    const before = await layout(page);
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await frames(page);
    expect(await layout(page)).toEqual(before);
    // Pressing the mark selects it: its frame and handles show, and its number steps out from the corner, as with Select.
    const at = topEdge(c);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.up();
    await frames(page);
    const during = await layout(page);
    near(during.pins[0]![0]! - before.pins[0]![0]!, -12, 1);
    expect(during.marks).toEqual(before.marks);
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
    await frames(page);
    // Released: the number is where it was.
    expect(await layout(page)).toEqual(before);
  });

  it("Cmd+Z, Cmd+C and a quick tap of the key are not a Select: the bar never shows it, and the shortcuts work", async () => {
    const { page, mod } = await open();
    await addBoxNote(page, "Make it louder");
    await page.evaluate(() => {
      (window as W & { __select?: number }).__select = 0;
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      new MutationObserver(() => {
        if (root.querySelector('.dock [data-tool="select"][aria-pressed="true"]')) (window as W & { __select?: number }).__select! += 1;
      }).observe(root, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
    });
    await page.keyboard.press(`${mod}+c`);
    await page.keyboard.press(mod);
    await page.keyboard.press(`${mod}+z`);
    await page.waitForTimeout(350);
    expect(await page.evaluate(() => (window as W & { __select?: number }).__select)).toBe(0);
    expect(await pressed(page)).toBe("rect");
    // The undo went through: the note added is gone.
    expect(await notes(page)).toHaveLength(0);
  });

  it("with the modifier held the mark moves the whole note and the number moves alone, and a slip under 4 px is a click", async () => {
    const { page, mod, errors } = await open();
    const c = await addBoxNote(page, "Make it louder");
    const before = (await notes(page))[0]!;
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    const at = topEdge(c);
    // A slip of 3 px: nothing changes, and no step.
    const undo0 = await undoLabel(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 3, at.y);
    await page.mouse.up();
    await frames(page);
    expect(JSON.stringify((await notes(page))[0])).toBe(JSON.stringify(before));
    expect(await undoLabel(page)).toBe(undo0);
    // The mark: the whole note, with its number.
    await drag(page, at, { x: at.x + 120, y: at.y + 60 });
    await frames(page);
    const moved = (await notes(page))[0]!;
    near(markAt(moved).x - markAt(before).x, 120, 4);
    near(markAt(moved).y - markAt(before).y, 60, 4);
    expect(moved).not.toHaveProperty("pin");
    expect(await undoLabel(page)).toContain("move mark of note 1");
    // The number: alone.
    const pin = centre(await box(pinOf(page)));
    await drag(page, pin, { x: pin.x + 40, y: pin.y + 30 });
    await frames(page);
    const pinned = (await notes(page))[0]!;
    expect(markAt(pinned)).toEqual(markAt(moved));
    expect(pinned.pin).toBeTruthy();
    expect(await undoLabel(page)).toContain("move pin of note 1");
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
    expect(errors).toEqual([]);
  });

  it("a press with the modifier on it and no key event is Select's, at once, and the tool is back with the next press that has none", async () => {
    const { page, mac } = await open();
    const c = await addBoxNote(page, "Make it louder");
    const before = markAt((await notes(page))[0]!);
    const at = topEdge(c);
    // (The key went down where the page did not see it: Chromium's modifier bits are Ctrl 2, Meta 4.)
    await cdpDrag(page, at, { x: at.x + 90, y: at.y + 50 }, mac ? 4 : 2);
    await frames(page);
    const after = markAt((await notes(page))[0]!);
    near(after.x - before.x, 90, 4);
    near(after.y - before.y, 50, 4);
    expect(await pressed(page)).toBe("select");
    expect(await notes(page)).toHaveLength(1);
    // A press with no modifier on it: the key was let go unseen. The press is Box's: it draws the next mark.
    const empty = { x: 1000, y: 120 };
    await cdpDrag(page, empty, { x: empty.x + 120, y: empty.y + 70 }, 0);
    await waitState(page, "commenting");
    expect(await pressed(page)).toBe("rect");
    expect(await notes(page)).toHaveLength(2);
  });

  it("a key up that never arrives: the window losing focus, the page hidden, give the tool back", async () => {
    const { page, mod } = await open();
    await startAdding(page, "ellipse");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await waitPressed(page, "ellipse");
    await page.keyboard.up(mod);
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitPressed(page, "ellipse");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    });
    await page.keyboard.up(mod);
    // A blur of an element of the page is not the window's.
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.evaluate(() => document.querySelector("input")?.dispatchEvent(new FocusEvent("blur")));
    await page.waitForTimeout(150);
    expect(await pressed(page)).toBe("select");
    await page.keyboard.up(mod);
    await waitPressed(page, "ellipse");
  });

  it("a gesture begun with the modifier held ends as a Select gesture, also when the key is let go first", async () => {
    const { page, mod } = await open();
    const c = await addBoxNote(page, "Make it louder");
    const before = markAt((await notes(page))[0]!);
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    const at = topEdge(c);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 50, at.y + 30, { steps: 5 });
    await page.keyboard.up(mod);
    await page.mouse.move(at.x + 110, at.y + 60, { steps: 5 });
    // (Still Select: the press is not over.)
    expect(await pressed(page)).toBe("select");
    await page.mouse.up();
    await waitPressed(page, "rect");
    await frames(page);
    const after = markAt((await notes(page))[0]!);
    near(after.x - before.x, 110, 4);
    near(after.y - before.y, 60, 4);
    expect(await notes(page)).toHaveLength(1);
    expect(await undoLabel(page)).toContain("move mark of note 1");
  });

  it("a drawing under way is never switched: the key goes down in the middle of a stroke, the mark is drawn with the tool", async () => {
    const { page, mod } = await open();
    await startAdding(page, "rect");
    const c = await around(cta(page));
    await page.mouse.move(c.x1, c.y1);
    await page.mouse.down();
    await page.mouse.move((c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2, { steps: 4 });
    await page.keyboard.down(mod);
    await page.waitForTimeout(350);
    expect(await pressed(page)).toBe("rect");
    await page.mouse.move(c.x2, c.y2, { steps: 4 });
    await page.mouse.up();
    await waitState(page, "commenting");
    const [note] = await notes(page);
    expect(note!.shapes[0].type).toBe("rect");
    near(note!.shapes[0].width, c.x2 - c.x1, 6);
    await page.keyboard.up(mod);
  });

  it("a note's box with text open: the modifier makes Select, the text is kept, and the box stays", async () => {
    const { page, mod } = await open();
    await startAdding(page, "rect");
    const c = await around(cta(page));
    await drag(page, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("first words");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    expect(await state(page)).toBe("commenting");
    expect(await page.locator(".comment textarea").inputValue()).toBe("first words");
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
    expect(await state(page)).toBe("commenting");
    expect(await page.locator(".comment textarea").inputValue()).toBe("first words");
    await page.locator(".comment textarea").fill("first words, more");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    expect((await notes(page))[0]!.comment).toBe("first words, more");
  });

  it("with a box open, a press with the modifier on another mark closes the box (the note kept) and selects that mark", async () => {
    const { page, mod } = await open();
    const c = await addBoxNote(page, "Under the button");
    // A second note, its box left open.
    const other = { x1: 300, y1: 300, x2: 440, y2: 380 };
    await drag(page, { x: other.x1, y: other.y1 }, { x: other.x2, y: other.y2 });
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("second");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    const at = topEdge(c);
    await page.mouse.click(at.x, at.y);
    await frames(page);
    expect(await page.locator(".comment").count()).toBe(0);
    expect((await notes(page)).map((note) => note.comment)).toEqual(["Under the button", "second"]);
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
  });

  it("after the release the mark is not in hand: a press inside its frame draws the next mark", async () => {
    const { page, mod } = await open();
    const c = await addBoxNote(page, "Make it louder");
    const before = markAt((await notes(page))[0]!);
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    const at = topEdge(c);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
    // Inside the frame of the mark that was selected: Box draws (a note is added), it does not move the mark.
    const inside = { x: c.x1 + 20, y: c.y1 + 20 };
    await drag(page, inside, { x: inside.x + 60, y: inside.y + 30 });
    await waitState(page, "commenting");
    const all = await notes(page);
    expect(all).toHaveLength(2);
    expect(markAt(all[0]!)).toEqual(before);
  });

  it("a box opened during the hold (a click on a number) closes on release, with the text edited there kept", async () => {
    const { page, mod } = await open();
    await addBoxNote(page, "Make it louder");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await pinOf(page).click();
    await page.locator(".card").waitFor();
    await page.locator(".card button.text").click();
    await page.locator(".card textarea").fill("edited under the hold");
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".card") === null);
    expect((await notes(page))[0]!.comment).toBe("edited under the hold");
    expect(await state(page)).toBe("drawing");
    // The box had the focus and has closed: the focus is on the page, and the tool keys work from there.
    await page.keyboard.press("o");
    await waitPressed(page, "ellipse");
  });

  it("the focus stays where it is: a field of the page keeps its caret, and an edit of the page goes on, while the key is held and after", async () => {
    const { page, mod, errors } = await open({ path: "/inputs.html" });
    await startAdding(page, "rect");
    const active = () => page.evaluate(() => document.activeElement?.id);
    await page.locator("#text").focus();
    await page.keyboard.type("ab");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.waitForTimeout(250);
    expect(await active()).toBe("text");
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
    expect(await active()).toBe("text");
    await page.keyboard.type("cd");
    expect(await page.locator("#text").inputValue()).toBe("abcd");
    // An edit in the page (a contenteditable) is not closed by the key.
    await page.locator("#editable").focus();
    await page.keyboard.type("x");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.waitForTimeout(250);
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
    expect(await active()).toBe("editable");
    await page.keyboard.type("y");
    expect(await page.locator("#editable").textContent()).toBe("xy");
    expect(errors).toEqual([]);
  });

  it("with the list of notes open and the focus in it, the key up is seen: the tool is back", async () => {
    const { page, mod } = await open();
    await addBoxNote(page, "Make it louder");
    await page.locator('.dock [data-action="done"]').click();
    await waitState(page, "idle");
    await page.locator(".dock .notes-list").click();
    await page.locator(".list").waitFor();
    await startAdding(page, "rect");
    expect(await page.locator(".list").count()).toBe(1);
    await page.locator(".list .pick").first().focus();
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
  });

  it("a key up that is lost is noticed when the pointer moves with no modifier on it", async () => {
    const { page, mod } = await open();
    // (A listener ahead of the overlay's hides every key up of the modifier from it.)
    await page.evaluate((key) => window.addEventListener("keyup", (event) => event.key === key && event.stopImmediatePropagation(), true), mod);
    await startAdding(page, "ellipse");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.keyboard.up(mod);
    await page.waitForTimeout(200);
    expect(await pressed(page)).toBe("select");
    await page.mouse.move(600, 300);
    await page.mouse.move(640, 320);
    await waitPressed(page, "ellipse");
  });

  it("a press with the modifier on a number, within the 120 ms, starts the hold and opens its note, as with Select", async () => {
    const { page, mod } = await open();
    await addBoxNote(page, "Make it louder");
    const pin = centre((await pinOf(page).boundingBox())!);
    await page.keyboard.down(mod);
    // (No wait: the key alone has not started the hold yet.)
    await page.mouse.click(pin.x, pin.y);
    await page.locator(".card").waitFor();
    expect(await pressed(page)).toBe("select");
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
  });

  it("Highlight: the key pressed while a text is being selected with the mouse does not drop the selection", async () => {
    const { page, mod } = await open();
    await startAdding(page, "highlight");
    const r = (await page.locator("article p").first().boundingBox())!;
    await page.mouse.move(r.x + 4, r.y + 8);
    await page.mouse.down();
    await page.mouse.move(r.x + 220, r.y + 8, { steps: 6 });
    await page.keyboard.down(mod);
    await page.waitForTimeout(350);
    expect(await pressed(page)).toBe("highlight");
    await page.mouse.up();
    await waitState(page, "commenting");
    expect((await notes(page))[0]!.kind).toBe("highlight");
    await page.keyboard.up(mod);
  });

  it("the key let go and pressed again in the middle of a gesture: the hold goes on after it", async () => {
    const { page, mod } = await open();
    const c = await addBoxNote(page, "Make it louder");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    const at = topEdge(c);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y + 20, { steps: 4 });
    await page.keyboard.up(mod);
    await page.keyboard.down(mod);
    await page.mouse.move(at.x + 80, at.y + 40, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    expect(await pressed(page)).toBe("select");
    await page.keyboard.up(mod);
    await waitPressed(page, "rect");
  });

  it("a press with the modifier that the page would take does not leave it the focus (Highlight: the press is Select's)", async () => {
    const { page, mac } = await open({ path: "/inputs.html" });
    await startAdding(page, "highlight");
    const target = (await page.locator("#role-box").boundingBox())!;
    const at = centre(target);
    await cdpDrag(page, at, at, mac ? 4 : 2);
    await page.waitForTimeout(100);
    expect(await pressed(page)).toBe("select");
    expect(await page.evaluate(() => document.activeElement?.id)).not.toBe("role-box");
  });

  // What the code relies on, each of which can be taken out of it without any other test noticing:
  it("a key pressed with the modifier is a shortcut, not a Select, even when the modifier is held past the 120 ms", async () => {
    const { page, mod } = await open();
    await startAdding(page, "rect");
    await page.keyboard.down(mod);
    await page.keyboard.press("c");
    await page.waitForTimeout(400);
    expect(await pressed(page)).toBe("rect");
    await page.keyboard.up(mod);
  });

  it("a key that comes with no modifier on it ends the hold (the key up was lost)", async () => {
    const { page, mod } = await open();
    await startAdding(page, "rect");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true, composed: true })));
    await waitPressed(page, "rect");
    await page.keyboard.up(mod);
  });

  it("a press with the modifier on the bar starts no hold", async () => {
    const { page, mac } = await open();
    await startAdding(page, "rect");
    const dot = centre((await page.locator(".dock [data-color]").nth(2).boundingBox())!);
    await cdpDrag(page, dot, dot, mac ? 4 : 2);
    await page.waitForTimeout(250);
    expect(await pressed(page)).toBe("rect");
  });

  it("picking Select itself while the key is held keeps it after the key is let go", async () => {
    const { page, mod } = await open();
    await startAdding(page, "rect");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.locator('.dock [data-tool="select"]').click();
    await page.keyboard.up(mod);
    await page.waitForTimeout(250);
    expect(await pressed(page)).toBe("select");
  });

  it("a tool picked while the key is held stays: the hold has nothing to give back", async () => {
    const { page, mod } = await open();
    await startAdding(page, "rect");
    await page.keyboard.down(mod);
    await waitPressed(page, "select");
    await page.locator('.dock [data-tool="ellipse"]').click();
    await waitPressed(page, "ellipse");
    await page.keyboard.up(mod);
    await page.waitForTimeout(250);
    expect(await pressed(page)).toBe("ellipse");
  });

  it("the other modifier does nothing (Ctrl on a Mac stays a right click), and with the shortcuts off nothing does", async () => {
    const { page, other } = await open();
    await startAdding(page, "rect");
    await page.keyboard.down(other);
    await page.waitForTimeout(300);
    expect(await pressed(page)).toBe("rect");
    await page.keyboard.up(other);

    const off = await open({ keys: false });
    await off.page.keyboard.press("Alt+Shift+D").catch(() => undefined);
    // (With the shortcuts off the toggle key is off too: start from the launcher.)
    await off.page.locator(".dock .launcher").click();
    await waitState(off.page, "drawing");
    await off.page.locator('.dock [data-tool="rect"]').click();
    await waitPressed(off.page, "rect");
    await off.page.keyboard.down(off.mod);
    await off.page.waitForTimeout(300);
    expect(await pressed(off.page)).toBe("rect");
    await off.page.keyboard.up(off.mod);
  });

  // The font of the line: the one the page has, and a wide one (the width of the text differs from one system to the next: a
  // Linux font is wider than the Mac's, and a line that fits on the Mac must fit there too). Verdana is wide, and so is DejaVu Sans.
  const FONTS = { "the system font": undefined, "a wide font": "Verdana,'DejaVu Sans',sans-serif" } as const;
  for (const platform of ["Mac", "Win"] as const) {
    for (const [fontName, font] of Object.entries(FONTS)) {
      it(`the hints say it on one line, for every tool (${platform === "Mac" ? "⌘" : "Ctrl"}, ${fontName})`, async () => {
        const { page } = await open({ platform });
        const key = platform === "Mac" ? "⌘" : "Ctrl";
        await startAdding(page, "rect");
        if (font) await page.evaluate((family) => {
          const style = document.createElement("style");
          style.textContent = `.tip,:host{font-family:${family}!important}`;
          document.querySelector("doodl-notes")!.shadowRoot!.append(style);
        }, font);
        const lines = async () =>
          page.evaluate(() => {
            const tip = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".tip")!;
            const range = document.createRange();
            range.selectNodeContents(tip);
            return { text: tip.textContent, lines: range.getClientRects().length, hidden: tip.hidden };
          });
        for (const tool of ["rect", "ellipse", "freehand", "highlight"] as const) {
          await page.locator(`.dock [data-tool="${tool}"]`).click();
          await waitPressed(page, tool);
          const seen = await lines();
          expect(seen.text, tool).toContain(`hold ${key} to select`);
          expect(seen.lines, `${tool}: ${seen.text}`).toBe(1);
        }
        // Select's own line says what it does and how to finish (also on one line); its tooltip says the keys.
        await page.locator('.dock [data-tool="select"]').click();
        await waitPressed(page, "select");
        const own = await lines();
        expect(own.text).toBe("Drag a mark to move its note · drag a number to move only the number · Esc to finish");
        // (With "Esc to finish" after it, a wide font such as Verdana takes the 520 px cap's second line for Select's long sentence.)
        expect(own.lines, `select: ${own.text}`).toBeLessThanOrEqual(font ? 2 : 1);
        expect(await page.locator('.dock [data-tool="select"]').getAttribute("title")).toBe(`Select (V, hold ${key})`);
      });
    }
  }
});
