/**
 * The dock and the adding session, in real Chromium with real input: several notes in a row, Esc one level at a time,
 * the tool and colour memory, the hand-off arrow and its menu, Copy for agent at the end of the bar, the first-contact hint, a page click in idle,
 * and the names and keys the bar carries. With `DOODL_SHOTS_DIR` set it also saves screenshots of the idle, adding,
 * menu and first-contact states, light and dark. See `vitest.e2e.config.ts` for how to run it.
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
  getBrief(): string;
  startHighlighting(): void;
}
type W = Window & { overlay?: Handle; __clicks?: number };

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

describe("the dock and the adding session", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(colorScheme: "light" | "dark" = "light", seen = true, stored: object = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme });
    contexts.push(context);
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(tryout.url).origin });
    // Most checks are not about the first-contact hint: it is marked seen, as a returning person would have it.
    if (seen) await context.addInitScript((settings) => localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true, ...settings })), stored);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, context, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const adding = (page: Page) => page.evaluate(() => (window as W).overlay!.adding);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const testid = (page: Page, id: string) => page.locator(`[data-testid="${id}"]`);
  const pressed = (page: Page, tool: string) => page.locator(`.dock [data-tool="${tool}"]`).getAttribute("aria-pressed");
  const dockFocus = (page: Page) =>
    page.evaluate(() => {
      const active = document.querySelector("doodl-notes")!.shadowRoot!.activeElement;
      return active ? `${active.localName}.${active.className || active.getAttribute("data-tool") || ""}` : null;
    });

  /** A pen loop round an element. */
  async function loop(page: Page, target: Locator, pad = 14): Promise<void> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const box = (await target.boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const [rx, ry] = [box.width / 2 + pad, box.height / 2 + pad];
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) {
      const angle = (i / 40) * Math.PI * 2;
      await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
    }
    await page.mouse.up();
  }

  /** A drag from corner to corner (the oval and the box tools). */
  async function drag(page: Page, target: Locator): Promise<void> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x - 8, box.y - 8);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 8, box.y + box.height + 8, { steps: 6 });
    await page.mouse.up();
  }

  /** Draw round `target`, type the comment and add the note with the key: the session goes on. */
  async function addNext(page: Page, target: Locator, comment: string, draw = loop): Promise<void> {
    await draw(page, target);
    await waitState(page, "commenting");
    await page.keyboard.type(comment);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
  }

  it("adds three notes in a row without touching the dock between them, and Done ends the session", async () => {
    const { page, errors } = await open();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    expect(await adding(page)).toBe(true);

    // No click on the dock from here to the end of the three notes: the session stays on, with the pen.
    await addNext(page, testid(page, "free-cta"), "First");
    expect(await adding(page)).toBe(true);
    expect(await pressed(page, "freehand")).toBe("true");
    await addNext(page, testid(page, "pricing-cta"), "Second");
    await addNext(page, testid(page, "team-cta"), "Third");
    expect((await notes(page)).map((note) => note.comment)).toEqual(["First", "Second", "Third"]);
    expect(await adding(page)).toBe(true);

    await page.locator(".dock .done").click();
    await waitState(page, "idle");
    expect(await adding(page)).toBe(false);
    expect(await page.locator(".dock .launcher").isVisible()).toBe(true);
    expect(await page.locator(".dock .done").isVisible()).toBe(false);
    expect((await page.locator(".notes-list").textContent())!.trim()).toBe("3");
    expect(await page.getByRole("button", { name: "3 notes" }).count()).toBe(1);
    expect(errors).toEqual([]);
  });

  it("loses no key typed right after the mark: the comment box is open and focused by the mouse-up itself, and a letter like o goes into the comment, not to the tools", async () => {
    const { page, errors } = await open();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.keyboard.press("b");
    expect(await pressed(page, "rect")).toBe("true");
    const targets = ["free-cta", "pricing-cta", "team-cta"];
    const texts = ["one fast", "two over eight", "bop 123"];
    for (const [at, id] of targets.entries()) {
      const target = testid(page, id);
      await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
      const box = (await target.boundingBox())!;
      await page.mouse.move(box.x - 8, box.y - 8);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width + 8, box.y + box.height + 8, { steps: 6 });
      // The mouse-up and the first keys go out together, with no wait between them (what a fast typist does).
      const up = page.mouse.up();
      const typed = page.keyboard.type(texts[at]!);
      await Promise.all([up, typed]);
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      // The letters "o", "b" and "p" typed right after the mark are text, not tool keys: the box is still the tool.
      expect(await pressed(page, "rect"), texts[at]).toBe("true");
      expect(await pressed(page, "ellipse"), texts[at]).toBe("false");
      expect((await notes(page)).map((note) => note.comment)).toEqual(texts.slice(0, at + 1));
    }
    expect(errors).toEqual([]);
  });

  it("steps back one level at a time with Esc: the comment box, then the session", async () => {
    const { page, errors } = await open();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await loop(page, testid(page, "pricing-cta"));
    await waitState(page, "commenting");
    await page.keyboard.type("A draft");

    // First Esc: the box closes, the note stays with what was typed, and the session goes on, ready for the next mark.
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await adding(page)).toBe(true);
    expect(await page.locator(".comment").count()).toBe(0);
    expect((await notes(page)).map((note) => note.comment)).toEqual(["A draft"]);
    expect(await pressed(page, "freehand")).toBe("true");

    // Second Esc: the session ends, and the dock is the idle bar again.
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await adding(page)).toBe(false);
    expect(await page.locator(".dock .launcher").isVisible()).toBe(true);

    // The menu is a level of its own: Esc closes it and nothing else.
    // (There is a note now, so the menu opens from the hand-off button.)
    await page.locator(".dock .handoff").click();
    expect(await page.locator(".menu").isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    expect(await page.locator(".menu").count()).toBe(0);
    expect(await dockFocus(page)).toBe("button.quiet handoff");
    expect(errors).toEqual([]);
  });

  it("starts with the pen and red, shares a picked colour across Pen, Oval and Box, keeps Highlight's own (yellow), and picks both by key", async () => {
    const { page, errors } = await open();
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    expect(await pressed(page, "freehand")).toBe("true");
    const colour = (name: string) => page.locator(`.dock .swatch[aria-label="${name}"]`).getAttribute("aria-pressed");
    expect(await colour("Red")).toBe("true");

    // The focus moved to the dock, so the keys work: 5 is Blue, and it carries to the box and the oval.
    expect(await dockFocus(page)).toBe("button.tool");
    await page.keyboard.press("5");
    expect(await colour("Blue")).toBe("true");
    await page.keyboard.press("b");
    expect(await pressed(page, "rect")).toBe("true");
    expect(await colour("Blue")).toBe("true");
    await page.keyboard.press("o");
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(await colour("Blue")).toBe("true");
    // A colour picked on the oval carries back to the pen.
    await page.keyboard.press("4");
    await page.keyboard.press("p");
    expect(await colour("Green")).toBe("true");
    // Highlight has its own: yellow to begin with, and picking one there does not change the drawing colour.
    await page.keyboard.press("h");
    expect(await pressed(page, "highlight")).toBe("true");
    expect(await colour("Yellow")).toBe("true");
    expect(await state(page)).toBe("highlighting");
    await page.keyboard.press("6");
    expect(await colour("Purple")).toBe("true");
    // Back to the pen: its green; to Highlight again: its purple. Both are restored.
    await page.keyboard.press("p");
    expect(await colour("Green")).toBe("true");
    expect(await state(page)).toBe("drawing");
    await page.keyboard.press("h");
    expect(await colour("Purple")).toBe("true");
    await page.keyboard.press("2");
    await page.keyboard.press("3");
    await page.keyboard.press("p");
    expect(await colour("Green")).toBe("true");
    // (Highlight's colour went back to yellow, 3, and the pen is still green: the two are independent.)
    await page.keyboard.press("5");
    expect(await colour("Blue")).toBe("true");
    // An ordinary click does the same as the key.
    await page.locator('.dock [data-tool="ellipse"]').click();
    expect(await pressed(page, "ellipse")).toBe("true");
    await page.locator('.dock .swatch[aria-label="Purple"]').click();
    expect(await colour("Purple")).toBe("true");

    // The next note starts with the tool and colour as they were left, also after Done.
    await addNext(page, testid(page, "pricing-cta"), "Purple oval", drag);
    const [note] = await notes(page);
    expect(note!.shapes[0].type).toBe("ellipse");
    expect(note!.color).toBe("#8e4ec6");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    expect(await pressed(page, "ellipse")).toBe("true");
    expect(await colour("Purple")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("highlights text as a tool of the bar, and the session goes on after the note", async () => {
    const { page, errors } = await open();
    await page.locator(".launcher").click();
    await page.locator('.dock [data-tool="highlight"]').click();
    await waitState(page, "highlighting");
    expect(await page.locator(".tip").textContent()).toMatch(/^Select text to highlight · hold (⌘|Ctrl) to select · Esc to finish$/);
    await page.evaluate(() => {
      const text = document.querySelector("article p")!.firstChild!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 30);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
    await waitState(page, "commenting");
    await page.keyboard.type("A phrase");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "highlighting");
    const [note] = await notes(page);
    expect(note!.kind).toBe("highlight");
    expect("color" in note!).toBe(false);
    expect(await adding(page)).toBe(true);
    // The pen's own tip comes back with the pen.
    await page.keyboard.press("p");
    expect(await page.locator(".tip").textContent()).toMatch(/^Draw around what should change · hold (⌘|Ctrl) to select · Esc to finish$/);
    expect(errors).toEqual([]);
  });

  it("copies for agent the same brief the overlay builds, and says Copied for a moment", async () => {
    const { page, errors } = await open();
    expect(await page.locator(".dock .copy").getAttribute("aria-disabled")).toBe("true");
    await page.keyboard.press("Alt+Shift+D");
    await addNext(page, testid(page, "pricing-cta"), "Make this button stand out");
    await addNext(page, testid(page, "team-cta"), "Rename it");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");

    expect(await page.locator(".dock .copy").getAttribute("aria-disabled")).toBe("false");
    await page.locator(".dock .copy").click();
    // The icon turns into a check (the name stays the same).
    await page.locator(".dock .copy[data-copied]").waitFor();
    expect(await page.locator(".dock .copy[data-copied] path").getAttribute("d")).toBe("M5 10.5l3 3 7-7");
    // ("AI" stays beside the check.)
    expect(await page.locator(".dock .copy[data-copied]").textContent()).toBe("AI");
    expect(await page.locator(".dock .copy").getAttribute("aria-label")).toBe("Copy for agent");
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    // (The time of the export moves on between the two.)
    const noTime = (text: string) => text.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>");
    const brief = await page.evaluate(() => (window as W).overlay!.getBrief());
    expect(noTime(clip)).toBe(noTime(brief));
    expect(clip).toMatch(/^# Review notes: /);
    expect(clip).toContain("Make this button stand out");
    // No toast for a success (it is the button that says it), and the label goes back.
    expect(await page.locator(".toast:not([hidden])").count()).toBe(0);
    await page.locator(".dock .copy:not([data-copied])").waitFor();
    expect(errors).toEqual([]);
  });

  /** The idle bar's visible buttons in the order they stand (their class or add-on name), and where each is. */
  const idleButtons = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const bar = root.querySelector(".dock")!.getBoundingClientRect();
      const buttons = [...root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")].filter((button) => button.offsetWidth);
      return {
        bar: { left: bar.left, top: bar.top, right: bar.right, bottom: bar.bottom },
        buttons: buttons.map((button) => {
          const { left, top, right, bottom } = button.getBoundingClientRect();
          return { name: button.dataset.addon ? `addon:${button.dataset.addon}` : button.classList[button.classList.length - 1]!, left, top, right, bottom };
        }),
      };
    });

  it("puts Copy for agent last in the idle bar, after the arrow and the add-ons' buttons: flat, standing and in narrow windows", async () => {
    for (const [width, height, up] of [
      [1440, 900, false],
      [1440, 900, true],
      [640, 700, false],
      [375, 700, false],
    ] as const) {
      const { page, errors } = await open("light", true, up ? { dock: { corner: "bottom-right", dx: 16, dy: 16, up: true } } : {});
      await page.keyboard.press("Alt+Shift+D");
      await addNext(page, testid(page, "pricing-cta"), "Make this button stand out");
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      await page.evaluate(() => {
        for (const [name, label, icon, text] of [["live", "Live", undefined, "Live"], ["anywhere", "Use on another site", "globe", undefined]] as const) {
          (window as any).overlay.use({ name, setup: (host: any) => host.setButton({ label, icon, text, run() {} }) });
        }
      });
      await page.setViewportSize({ width, height });
      // (After the bar has grown into its idle form, and what sits by it was put again.)
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getAnimations().length === 0);
      await page.waitForTimeout(150);
      const where = `${width} x ${height}${up ? ", standing" : ""}`;
      const now = await idleButtons(page);
      const names = now.buttons.map((button) => button.name);
      // (Up to 500 px the add-ons' buttons are in the menu.)
      expect(names.slice(-5), where).toEqual(width === 375 ? ["launcher", "notes-list", "show-text", "handoff", "copy"] : ["share", "handoff", "addon:live", "addon:anywhere", "copy"]);
      expect(names.indexOf("copy"), where).toBe(names.length - 1);
      // Every button is inside the bar, and the bar inside the window.
      for (const button of now.buttons) {
        expect(button.left, `${button.name} at ${where}`).toBeGreaterThanOrEqual(now.bar.left - 1);
        expect(button.right, `${button.name} at ${where}`).toBeLessThanOrEqual(now.bar.right + 1);
        expect(button.top, `${button.name} at ${where}`).toBeGreaterThanOrEqual(now.bar.top - 1);
        expect(button.bottom, `${button.name} at ${where}`).toBeLessThanOrEqual(now.bar.bottom + 1);
      }
      expect(now.bar.left, where).toBeGreaterThanOrEqual(0);
      expect(now.bar.right, where).toBeLessThanOrEqual(width);
      expect(now.bar.bottom, where).toBeLessThanOrEqual(height);
      // It stands after the last add-on button: below it, or on the same row and to its right.
      const [last, copy] = [now.buttons.at(-2)!, now.buttons.at(-1)!];
      expect(copy.top >= last.bottom - 1 || (Math.abs(copy.top - last.top) < 6 && copy.left >= last.right - 1), where).toBe(true);
      if (up) expect(copy.top, where).toBeGreaterThanOrEqual(last.bottom - 1);
      else if (width === 1440) expect(Math.abs(copy.top - last.top), where).toBeLessThan(6);
      if (width === 1440 && !up) {
        // The focus order follows: the arrow, the add-ons' buttons, then Copy for agent.
        await page.locator(".dock .handoff").focus();
        const order: Array<string | null> = [];
        for (let i = 0; i < 3; i++) {
          await page.keyboard.press("Tab");
          order.push(await dockFocus(page));
        }
        expect(order).toEqual(["button.quiet addon", "button.quiet addon bare", "button.quiet copy"]);
        // Its copied state (a check and "AI") stays at the end.
        await page.keyboard.press("Enter");
        await page.locator(".dock .copy[data-copied]").waitFor();
        const copied = await idleButtons(page);
        expect(copied.buttons.at(-1)!.name).toBe("copy");
        expect(await page.locator(".dock .copy[data-copied]").textContent()).toBe("AI");
        expect(await page.locator(".dock .copy[data-copied] path").getAttribute("d")).toBe("M5 10.5l3 3 7-7");
      }
      expect(errors, where).toEqual([]);
    }
  });

  it("holds the hand-off in a menu: the notes file, the brief, a link, import, delete all with Undo, and the keyboard switch", async () => {
    const { page, errors } = await open();
    // No notes: the import and the switches only.
    await page.locator(".dock .handoff").click();
    const empty = await page.locator(".menu [role^=menuitem]").allTextContents();
    expect(empty.map((text) => text.replace(/(On|Off)$/, "").trim())).toEqual(["Import notes…", "Minimize to a strip", "Keyboard shortcuts", "Dark mode"]);
    await page.keyboard.press("Escape");

    await page.keyboard.press("Alt+Shift+D");
    await addNext(page, testid(page, "pricing-cta"), "One");
    await addNext(page, testid(page, "team-cta"), "Two");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");

    // The arrow: a menu button with its state, and a menu whose first item has the focus.
    const arrow = page.locator(".dock .handoff");
    expect(await arrow.getAttribute("aria-label")).toBe("More");
    expect(await arrow.getAttribute("aria-haspopup")).toBe("menu");
    expect(await arrow.getAttribute("aria-expanded")).toBe("false");
    await arrow.click();
    expect(await arrow.getAttribute("aria-expanded")).toBe("true");
    expect(await page.getByRole("menu", { name: "More", exact: true }).count()).toBe(1);
    const labels = (await page.locator(".menu [role^=menuitem]").allTextContents()).map((text) => text.replace(/(On|Off)$/, "").trim());
    expect(labels).toEqual(["Download brief (.md)", "Copy share link", "Download notes file (.json)", "Import notes…", "Minimize to a strip", "Delete all notes…", "Keyboard shortcuts", "Dark mode"]);
    expect(await dockFocus(page)).toBe("button.item quiet download-brief");
    await page.keyboard.press("ArrowDown");
    expect(await dockFocus(page)).toBe("button.item quiet copy-link");
    await page.keyboard.press("End");
    expect(await dockFocus(page)).toBe("button.item quiet dark-switch");

    // Download brief, Download notes file: files, and the menu closes.
    const [brief] = await Promise.all([page.waitForEvent("download"), page.locator(".menu .download-brief").click()]);
    expect(brief.suggestedFilename()).toMatch(/\.agent-brief\.md$/);
    expect(await page.locator(".menu").count()).toBe(0);
    await arrow.click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator(".menu .download-notes").click()]);
    expect(file.suggestedFilename()).toMatch(/\.doodl-notes\.json$/);

    // Copy share link puts a #doodl= link on the clipboard.
    await arrow.click();
    await page.locator(".menu .copy-link").click();
    await page.waitForFunction(() => navigator.clipboard.readText().then((text) => text.includes("#doodl=")));

    // Import opens the panel above the dock, with the dock out of the way.
    await arrow.click();
    await page.locator(".menu .import-notes").click();
    expect(await page.locator(".import").isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    expect(await page.locator(".import").count()).toBe(0);

    // Delete all: at once, with Undo.
    await arrow.click();
    await page.locator(".menu .delete-all").click();
    expect(await notes(page)).toEqual([]);
    expect((await page.locator(".toast").textContent())!).toContain("All notes deleted.");
    // The arrow is there without notes, too, and has the focus.
    expect(await dockFocus(page)).toBe("button.quiet handoff");
    // (The next stops are Copy for agent, which is off now, and the toast's Undo.)
    await page.keyboard.press("Tab");
    expect(await dockFocus(page)).toBe("button.quiet copy");
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement!.closest(".toast") !== null)).toBe(true);
    await page.locator(".toast button", { hasText: "Undo" }).click();
    expect((await notes(page)).map((note) => note.comment)).toEqual(["One", "Two"]);
    expect(errors).toEqual([]);
  });

  it("closes the menu when the page is pressed, and when another panel opens", async () => {
    const { page } = await open();
    await page.keyboard.press("Alt+Shift+D");
    await addNext(page, testid(page, "pricing-cta"), "One");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await page.locator(".dock .handoff").click();
    await page.mouse.click(300, 300);
    expect(await page.locator(".menu").count()).toBe(0);
    await page.locator(".dock .handoff").click();
    await page.locator(".dock .notes-list").click();
    expect(await page.locator(".menu").count()).toBe(0);
    expect(await page.locator(".list").isVisible()).toBe(true);
  });

  it("lets a page click in idle reach the page, and takes it while adding", async () => {
    const { page } = await open();
    await page.evaluate(() => {
      (window as W).__clicks = 0;
      // (A click on the overlay reaches the document too, with the host as its target: only the page's own count.)
      document.addEventListener("click", (event) => {
        if ((event.target as Element).localName !== "doodl-notes") (window as W).__clicks!++;
      });
    });
    await page.mouse.click(300, 300);
    expect(await page.evaluate(() => (window as W).__clicks)).toBe(1);
    // The dock's own click is not the page's.
    await page.locator(".dock .launcher").click();
    await waitState(page, "drawing");
    expect(await page.evaluate(() => (window as W).__clicks)).toBe(1);
    await page.mouse.click(300, 300);
    expect(await page.evaluate(() => (window as W).__clicks)).toBe(1);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await page.mouse.click(300, 300);
    expect(await page.evaluate(() => (window as W).__clicks)).toBe(2);
  });

  it("moves the focus to the dock when adding starts, and gives it back to the page element that had it", async () => {
    const { page } = await open();
    await page.locator("a").first().focus();
    const link = await page.evaluate(() => document.activeElement!.outerHTML);
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    expect(await dockFocus(page)).toBe("button.tool");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await page.evaluate(() => document.activeElement!.outerHTML)).toBe(link);
  });

  it("names the parts: a toolbar, tools that say if they are pressed, colours by name, the keys in tooltips and aria-keyshortcuts", async () => {
    const { page } = await open();
    const dock = page.getByRole("toolbar", { name: "Notes" });
    expect(await dock.count()).toBe(1);
    // The idle dock is icons only: every control has its name as the accessible name (and the tooltip, which adds its key).
    expect(await page.locator(".launcher").textContent()).toBe("");
    expect(await dock.getByRole("button", { name: "Add note", exact: true }).count()).toBe(1);
    // (The key is in the tooltip, and nowhere else: see key-tooltips.e2e.test.ts.)
    expect(await page.locator(".launcher").getAttribute("title")).toMatch(/^Add note \((Alt\+Shift\+D|⌥⇧D)\)$/);
    expect(await dock.getByRole("button", { name: "Move the notes bar" }).count()).toBe(1);
    expect(await dock.getByRole("button", { name: "More", exact: true }).count()).toBe(1);
    expect(await page.locator(".launcher").getAttribute("aria-keyshortcuts")).toBe("Alt+Shift+D");

    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    const bar = page.getByRole("toolbar", { name: "Add a note" });
    expect(await bar.count()).toBe(1);
    for (const [name, key] of [["Pen", "P"], ["Oval", "O"], ["Box", "B"], ["Highlight", "H"]] as const) {
      const tool = bar.getByRole("button", { name, exact: true });
      expect(await tool.getAttribute("title"), name).toBe(`${name} (${key})`);
      expect(await tool.getAttribute("aria-keyshortcuts"), name).toBe(key);
      expect(await tool.getAttribute("aria-pressed"), name).toBe(name === "Pen" ? "true" : "false");
    }
    const colours = ["Red", "Orange", "Yellow", "Green", "Blue", "Purple"];
    for (const [at, name] of colours.entries()) {
      const dot = bar.getByRole("group", { name: "Colour" }).getByRole("button", { name, exact: true });
      expect(await dot.getAttribute("title"), name).toBe(`${name} (${at + 1})`);
      expect(await dot.getAttribute("aria-keyshortcuts"), name).toBe(String(at + 1));
    }
    const done = bar.getByRole("button", { name: "Done", exact: true });
    expect(await done.getAttribute("title")).toBe("Done (Esc)");
    // The line above the bar says what to do, how to select meanwhile and how to finish.
    expect(await page.locator(".tip").textContent()).toMatch(/^Draw around what should change · hold (⌘|Ctrl) to select · Esc to finish$/);
    // The colours wait while a comment is open; the tools do not (the tool is the next mark's).
    await loop(page, testid(page, "pricing-cta"));
    await waitState(page, "commenting");
    expect(await page.locator('.dock [data-tool="rect"]').isDisabled()).toBe(false);
    expect(await page.locator('.dock .swatch[title^="Blue"]').isDisabled()).toBe(true);
    expect(await page.locator(".tip").isVisible()).toBe(false);
  });

  it("tells a screen reader a note was added", async () => {
    const { page } = await open();
    await page.keyboard.press("Alt+Shift+D");
    await addNext(page, testid(page, "pricing-cta"), "Live");
    expect(await page.locator('.sr[role="status"]').textContent()).toBe("Note 1 added");
  });

  it("shows the notes count with an amber dot when a note is not found, and no number at 0 notes", async () => {
    const { page } = await open();
    expect(await page.locator(".dock .notes-list").isVisible()).toBe(true);
    expect(await page.locator(".dock .count").isVisible()).toBe(false);
    await page.keyboard.press("Alt+Shift+D");
    await addNext(page, testid(page, "pricing-cta"), "Will be lost");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    const count = page.locator(".dock .notes-list");
    expect((await count.textContent())!.trim()).toBe("1");
    expect(await count.getAttribute("aria-label")).toBe("1 note");
    expect(await count.getAttribute("title")).toBe("Notes on this page");
    expect(await count.locator(".warn").isVisible()).toBe(false);
    await testid(page, "pricing-cta").evaluate((button) => button.remove());
    await count.locator(".warn").waitFor({ state: "visible" });
    expect(await count.getAttribute("aria-label")).toBe("1 note, 1 not found");
  });

  it("ends the session the same way with Done and with the toggle key: the note is kept with what was typed, an empty one too", async () => {
    const { page, errors } = await open();
    const comment = async (text: string) => {
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "drawing");
      await loop(page, testid(page, "pricing-cta"));
      await waitState(page, "commenting");
      if (text) await page.keyboard.type(text);
    };
    // The toggle key is read with the focus on the page (not in the comment box): take the focus off the box first. (Not
    // with a press on the page: with a box open that adds the note and starts the next mark.)
    const toggleFromPage = async () => {
      await page.evaluate(() => (document.querySelector("doodl-notes")!.shadowRoot!.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "idle");
    };

    await comment("Kept by Done");
    await page.locator(".dock .done").click();
    await waitState(page, "idle");
    expect((await notes(page)).map((note) => note.comment)).toEqual(["Kept by Done"]);
    expect(await adding(page)).toBe(false);

    await comment("");
    await page.locator(".dock .done").click();
    await waitState(page, "idle");
    expect((await notes(page)).map((note) => note.comment)).toEqual(["Kept by Done", ""]);

    await comment("Kept by the key");
    await toggleFromPage();
    expect((await notes(page)).map((note) => note.comment)).toEqual(["Kept by Done", "", "Kept by the key"]);
    expect(await adding(page)).toBe(false);

    await comment("");
    await toggleFromPage();
    expect((await notes(page)).map((note) => note.comment)).toEqual(["Kept by Done", "", "Kept by the key", ""]);
    expect(await page.locator(".comment").count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("takes the click that ends a highlight, once: a real drag over a paragraph with a click handler and over a link fires neither, and the canvas steps aside", async () => {
    const { page, errors } = await open();
    await page.evaluate(() => {
      const p = document.createElement("p");
      p.id = "lp";
      p.innerHTML = 'A paragraph with a click handler and <a id="lk" href="#clicked" draggable="false">a link in the middle of it</a> and a tail of words.';
      const w = window as W & { __pclicks?: number; __lclicks?: number };
      w.__pclicks = 0;
      w.__lclicks = 0;
      p.addEventListener("click", () => w.__pclicks!++);
      // A link with its own handler (a JS "card" link): it counts its clicks and does not navigate.
      p.querySelector("#lk")!.addEventListener("click", (event) => {
        event.preventDefault();
        w.__lclicks!++;
      });
      document.querySelector("article")!.prepend(p);
      p.scrollIntoView({ block: "center" });
    });
    await page.locator(".launcher").click();
    await page.locator('.dock [data-tool="highlight"]').click();
    await waitState(page, "highlighting");
    // The canvas steps aside: no drawing canvas, and the page's own text is what is under the pointer.
    expect(await page.locator("canvas.draw").count()).toBe(0);

    /** A drag along `length` characters of the text node `selector` starts with (or of `child`), with the real mouse. */
    const dragOver = async (selector: string, length: number) => {
      const where = await page.evaluate(
        ([sel, n]) => {
          const element = document.querySelector(sel as string)!;
          const node = element.firstChild!;
          const range = document.createRange();
          range.setStart(node, 0);
          range.setEnd(node, Math.min(n as number, node.textContent!.length));
          const rects = range.getClientRects();
          const first = rects[0]!;
          const last = rects[rects.length - 1]!;
          return { x1: first.left + 1, y1: first.top + first.height / 2, x2: last.right - 1, y2: last.top + last.height / 2 };
        },
        [selector, length] as const,
      );
      expect(await page.evaluate(([x, y]) => document.elementFromPoint(x as number, y as number)!.localName, [where.x1 + 4, where.y1] as const)).not.toBe("doodl-notes");
      await page.mouse.move(where.x1, where.y1);
      await page.mouse.down();
      await page.mouse.move(where.x2, where.y2, { steps: 6 });
      await page.mouse.up();
    };
    const page_ = () => page.evaluate(() => ({ clicks: (window as W & { __pclicks?: number }).__pclicks, hash: location.hash }));

    // Over the paragraph's own words (the mouse-up and the mouse-down are both in it: a click would reach its handler).
    await dragOver("#lp", 30);
    await waitState(page, "commenting");
    expect(await page_()).toEqual({ clicks: 0, hash: "" });
    await page.keyboard.type("On the paragraph");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "highlighting");

    // A drag from the paragraph's words into the link's text: the link is not followed (and the paragraph's handler,
    // which a click would reach, does not run). A drag cannot start on the link itself: the browser does not select there.
    const into = await page.evaluate(() => {
      const first = document.querySelector("#lp")!.firstChild!;
      const start = document.createRange();
      start.setStart(first, 2);
      start.setEnd(first, 3);
      const link = document.querySelector("#lk")!.getBoundingClientRect();
      return { x1: start.getClientRects()[0]!.left, y1: link.top + link.height / 2, x2: link.left + link.width / 2, y2: link.top + link.height / 2 };
    });
    await page.mouse.move(into.x1, into.y1);
    await page.mouse.down();
    await page.mouse.move(into.x2, into.y2, { steps: 8 });
    await page.mouse.up();
    await waitState(page, "commenting");
    expect(await page_()).toEqual({ clicks: 0, hash: "" });
    await page.keyboard.type("Into the link");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "highlighting");

    expect(await page.evaluate(() => (window as W & { __lclicks?: number }).__lclicks)).toBe(0);
    expect((await notes(page)).map((note) => note.comment)).toEqual(["On the paragraph", "Into the link"]);

    // Only that one click is taken: an ordinary click on the paragraph, later, is the page's again.
    await page.waitForTimeout(400);
    const box = (await page.locator("#lp").boundingBox())!;
    await page.mouse.click(box.x + box.width - 20, box.y + 6);
    expect((await page_()).clicks).toBe(1);
    expect(errors).toEqual([]);
  });

  it("does not end the session on Escape during an IME composition or with a modifier held", async () => {
    const { page } = await open();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.locator('.dock [data-tool="freehand"]').evaluate((tool) => {
      tool.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, composed: true, cancelable: true }));
    });
    expect(await state(page)).toBe("drawing");
    for (const combo of ["Shift+Escape", "Control+Escape", "Alt+Escape"]) {
      await page.keyboard.press(combo);
      expect(await state(page), combo).toBe("drawing");
    }
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
  });

  it("stacks the message line above the menu, the list and the hint, so none covers another", async () => {
    const { page } = await open("light", false);
    await page.keyboard.press("Alt+Shift+D");
    await addNext(page, testid(page, "pricing-cta"), "One");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    // A toast from the menu, then the menu itself open under it.
    await page.locator(".dock .handoff").click();
    await page.locator(".menu .copy-link").click();
    await page.locator(".toast:not([hidden])").waitFor();
    const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    await page.locator(".dock .handoff").click();
    await page.locator(".menu").waitFor();
    expect(overlaps(await box(".toast"), await box(".menu")), "the toast and the menu").toBe(false);
    expect((await box(".toast")).y + (await box(".toast")).height).toBeLessThanOrEqual((await box(".menu")).y);
    await page.keyboard.press("Escape");
    // And under the list.
    await page.locator(".dock .notes-list").click();
    await page.locator(".list").waitFor();
    expect(overlaps(await box(".toast"), await box(".list")), "the toast and the list").toBe(false);
  });

  /** WCAG contrast of two reported colours (`rgb()` or `rgba()`, the second laid over `over` when it has an alpha). */
  const channels = (css: string): number[] => css.match(/[\d.]+/g)!.map(Number);
  const luminance = ([r, g, b]: number[]): number => {
    const [lr, lg, lb] = [r!, g!, b!].map((c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  };
  const contrast = (a: number[], b: number[]): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };

  for (const scheme of ["light", "dark"] as const) {
    it(`keeps the dock's controls readable in the ${scheme} scheme: the colour dots (their edge, ringed) at 3:1 on the dock, icons at 3:1, text at 4.5:1`, async () => {
      const { page, errors } = await open(scheme);
      await page.keyboard.press("Alt+Shift+D");
      await addNext(page, testid(page, "pricing-cta"), "One");
      const read = () =>
        page.evaluate(() => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const style = (selector: string) => getComputedStyle(root.querySelector(selector)!);
          return {
            bar: style(".dock").backgroundColor,
            dots: [...root.querySelectorAll(".dock .swatch")].map((dot) => ({
              name: dot.getAttribute("aria-label")!,
              fill: getComputedStyle(dot).backgroundColor,
              shadow: getComputedStyle(dot).boxShadow,
            })),
            tool: style('.dock [data-tool="ellipse"]').color,
            pressed: [style('.dock [data-tool="freehand"]').color, style('.dock [data-tool="freehand"]').backgroundColor],
            done: [style(".dock .done").color, style(".dock .done").backgroundColor],
          };
        });
      const adding_ = await read();
      const bar = channels(adding_.bar);
      expect(adding_.dots).toHaveLength(6);
      for (const dot of adding_.dots) {
        // The first shadow is the inset 1 px ring, a colour with an alpha, laid over the dot: the dot's visible edge.
        const [ring] = dot.shadow.match(/rgba?\([^)]*\)/g)!;
        const [rr, rg, rb, alpha = 1] = channels(ring!);
        const [fr, fg, fb] = channels(dot.fill);
        const edge = [rr! * alpha + fr! * (1 - alpha), rg! * alpha + fg! * (1 - alpha), rb! * alpha + fb! * (1 - alpha)];
        expect(contrast(edge, bar), `${dot.name}: the dot's edge on the dock`).toBeGreaterThanOrEqual(3);
      }
      expect(contrast(channels(adding_.tool), bar), "a tool's icon").toBeGreaterThanOrEqual(3);
      // The pressed tool: its accent icon on the tint (an icon: 3:1).
      expect(contrast(channels(adding_.pressed[0]!), channels(adding_.pressed[1]!)), "the pressed tool").toBeGreaterThanOrEqual(3);
      expect(contrast(channels(adding_.done[0]!), channels(adding_.done[1]!)), "Done").toBeGreaterThanOrEqual(4.5);

      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      await testid(page, "pricing-cta").evaluate((button) => button.remove());
      await page.locator(".dock .notes-list .warn").waitFor({ state: "visible" });
      const idle_ = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const style = (selector: string) => getComputedStyle(root.querySelector(selector)!);
        return {
          bar: style(".dock").backgroundColor,
          add: [style(".dock .launcher").color, style(".dock .launcher").backgroundColor],
          list: style(".dock .notes-list").color,
          share: style(".dock .share").color,
          copy: [style(".dock .copy").color, style(".dock .copy").backgroundColor, style(".dock .copy .ai").color],
          handoff: style(".dock .handoff").color,
          grip: style(".dock .grip").color,
          count: [style(".dock .count").color, style(".dock .count").backgroundColor],
          warn: style(".dock .warn").backgroundColor,
        };
      });
      // Icons (3:1 against the bar): the filled Add note on its accent (4.5:1), the list, share, copy and the arrow, the grip.
      expect(contrast(channels(idle_.add[0]!), channels(idle_.add[1]!)), "Add note").toBeGreaterThanOrEqual(4.5);
      for (const name of ["list", "share", "handoff", "grip"] as const) {
        expect(contrast(channels(idle_[name]), channels(idle_.bar)), `the ${name} icon`).toBeGreaterThanOrEqual(3);
      }
      // Copy for agent is the icon and the text "AI" on a tint: the text 4.5:1, the icon 3:1, on the tint; and the tint is
      // not the filled Add note's accent (it does not compete with it).
      const [copyIcon, copyTint, copyText] = idle_.copy as [string, string, string];
      expect(contrast(channels(copyText), channels(copyTint)), 'the text "AI"').toBeGreaterThanOrEqual(4.5);
      expect(contrast(channels(copyIcon), channels(copyTint)), "the copy icon").toBeGreaterThanOrEqual(3);
      expect(channels(copyTint)).not.toEqual(channels(idle_.add[1]!));
      expect(scheme === "dark" ? channels(copyTint) : channels(copyTint)).toEqual(scheme === "dark" ? [42, 53, 102] : [232, 237, 253]);
      // The small count is text: 4.5:1 on its own pill, and the pill (a shape) 3:1 on the bar.
      expect(contrast(channels(idle_.count[0]!), channels(idle_.count[1]!)), "the count").toBeGreaterThanOrEqual(4.5);
      expect(contrast(channels(idle_.count[1]!), channels(idle_.bar)), "the count's pill").toBeGreaterThanOrEqual(3);
      // Every control is a square of 32 to 36 px, and takes a visible focus ring (in the order of the bar, Copy for agent last).
      const sizes = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        return [".launcher", ".notes-list", ".show-text", ".share", ".copy", ".handoff"].map((selector) => {
          const r = root.querySelector(`.dock ${selector}`)!.getBoundingClientRect();
          return [selector, r.width, r.height] as const;
        });
      });
      for (const [selector, width, height] of sizes) {
        // (Copy for agent is the icon and "AI": about 20 px wider than a square, 34 px high.)
        expect(width, `${selector} width`).toBeGreaterThanOrEqual(32);
        expect(width, `${selector} width`).toBeLessThanOrEqual(selector === ".copy" ? 60 : 36);
        if (selector === ".copy") expect(width, "copy width").toBeGreaterThanOrEqual(50);
        expect(height, `${selector} height`).toBeLessThanOrEqual(36);
      }
      // (No key captions to make room for: Copy for agent is 34 px high, the bar 44.)
      expect(sizes.find(([selector]) => selector === ".copy")![2]).toBe(34);
      await page.locator(".dock .grip").focus();
      for (const selector of [".grip", ".launcher", ".undo", ".redo", ".notes-list", ".show-text", ".share", ".handoff", ".copy"]) {
        const ring = await page.evaluate(() => {
          const active = document.querySelector("doodl-notes")!.shadowRoot!.activeElement as HTMLElement;
          const style = getComputedStyle(active);
          return { name: active.className, style: style.outlineStyle, width: parseFloat(style.outlineWidth), visible: active.matches(":focus-visible") };
        });
        expect(ring.name, "the control that has the focus").toContain(selector.slice(1));
        expect(ring.visible, `${selector} shows a focus ring`).toBe(true);
        expect(ring.style, `${selector} focus ring`).toBe("solid");
        expect(ring.width, `${selector} focus ring`).toBeGreaterThanOrEqual(2);
        await page.keyboard.press("Tab");
      }
      expect(contrast(channels(idle_.warn), channels(idle_.bar)), "the amber dot").toBeGreaterThanOrEqual(3);
      expect(errors).toEqual([]);
    });
  }

  describe("the first-contact hint", () => {
    it("shows once per origin: until Got it, and not again after a reload", async () => {
      const { page, errors } = await open("light", false);
      const hint = page.locator(".hint");
      expect(await hint.isVisible()).toBe(true);
      expect(await hint.textContent()).toContain("Mark what should change on this page, then copy it for your coding agent.");
      await hint.getByRole("button", { name: "Got it" }).click();
      expect(await hint.isVisible()).toBe(false);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings")!).hint)).toBe(true);
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      expect(await page.locator(".hint").isVisible()).toBe(false);
      expect(errors).toEqual([]);
    });

    it("is over once the person starts adding a note", async () => {
      const { page } = await open("light", false);
      expect(await page.locator(".hint").isVisible()).toBe(true);
      await page.locator(".launcher").click();
      await waitState(page, "drawing");
      expect(await page.locator(".hint").isVisible()).toBe(false);
      await page.keyboard.press("Escape");
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      expect(await page.locator(".hint").isVisible()).toBe(false);
    });

    it("works when storage is blocked: it is shown, and Got it hides it for the visit", async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      contexts.push(context);
      await context.addInitScript(() => {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new Error("blocked");
          },
        });
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await page.goto(tryout.url);
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      expect(await page.locator(".hint").isVisible()).toBe(true);
      await page.locator(".hint").getByRole("button", { name: "Got it" }).click();
      expect(await page.locator(".hint").isVisible()).toBe(false);
      expect(errors).toEqual([]);
    });
  });

  const SHOTS = process.env.DOODL_SHOTS_DIR;
  for (const scheme of ["light", "dark"] as const) {
    it.runIf(SHOTS)(`saves screenshots of first contact, idle, adding and the hand-off menu, ${scheme}`, async () => {
      mkdirSync(SHOTS!, { recursive: true });
      const shot = (page: Page, name: string) => page.screenshot({ path: join(SHOTS!, `${scheme}-${name}.png`) });
      // The dock's corner, larger, for a closer look.
      const corner = (page: Page, name: string) =>
        page.screenshot({ path: join(SHOTS!, `${scheme}-${name}-corner.png`), clip: { x: 960, y: 600, width: 480, height: 300 } });
      const first = await open(scheme, false);
      await first.page.waitForTimeout(300);
      await shot(first.page, "1-first-contact");
      await corner(first.page, "1-first-contact");
      await first.context.close();

      const { page } = await open(scheme);
      await page.keyboard.press("Alt+Shift+D");
      await addNext(page, testid(page, "pricing-cta"), "Make this stand out");
      await addNext(page, testid(page, "team-cta"), "Rename to Contact sales");
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      // One note loses its anchor: the amber dot on the count.
      await testid(page, "pricing-cta").evaluate((button) => button.remove());
      await page.waitForTimeout(500);
      await shot(page, "2-idle");
      await corner(page, "2-idle");
      await page.locator(".launcher").click();
      await waitState(page, "drawing");
      await page.waitForTimeout(400);
      await shot(page, "3-adding");
      await corner(page, "3-adding");
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      await page.locator(".dock .handoff").click();
      await page.waitForTimeout(200);
      await shot(page, "4-handoff-menu");
      await corner(page, "4-handoff-menu");
    });
  }
});
