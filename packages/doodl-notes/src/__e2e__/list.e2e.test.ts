/**
 * The list of notes and the way to a note, in real Chromium with real input: the list stays open until it is closed on
 * purpose (its × button, the Notes button, Esc inside it), through picks, page clicks, open notes, adding notes and
 * scrolling; it follows the notes live; a picked note is scrolled to smoothly (at once with reduced motion, not at all
 * when it is already on screen), its box opens only after the scroll, beside its pin and clear of the list, and its
 * mark pulses once. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  adding: boolean;
  getDocument(): { notes: Array<Record<string, any>> };
}
type W = Window & { overlay?: Handle };
type Rect = { x: number; y: number; width: number; height: number };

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

const VIEW = { width: 1440, height: 900 };

describe("the list of notes and the way to a note", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(query = "", reducedMotion: "reduce" | "no-preference" = "no-preference") {
    const context = await browser.newContext({ viewport: VIEW, reducedMotion });
    contexts.push(context);
    await context.addInitScript(() => localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true })));
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url + query);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, errors };
  }

  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
  const list = (page: Page) => page.locator(".list");
  const rows = (page: Page) => page.locator(".list .pick");
  const card = (page: Page) => page.locator(".card");
  const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

  async function loop(page: Page, target: Locator, pad = 14): Promise<void> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    const r = await box(target);
    const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
    const [rx, ry] = [r.width / 2 + pad, r.height / 2 + pad];
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) {
      const angle = (i / 40) * Math.PI * 2;
      await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
    }
    await page.mouse.up();
  }

  /** Add a note round `target` with the dock, type the comment and end the session. */
  async function addNote(page: Page, target: Locator, comment: string): Promise<void> {
    await page.locator(".dock .launcher").click();
    await waitState(page, "drawing");
    await loop(page, target);
    await waitState(page, "commenting");
    await page.keyboard.type(comment);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await page.locator(".dock .done").click();
    // (Back to rest: `viewing` when the list of notes is open.)
    await page.waitForFunction(() => ["idle", "viewing"].includes((window as W).overlay!.state));
    await page.waitForTimeout(250);
  }

  /** Three notes down the page: the heading, the pricing button, a paragraph far below; back at the top. */
  async function withThreeNotes(page: Page): Promise<void> {
    await addNote(page, page.locator("h1"), "Top");
    await addNote(page, page.locator('[data-testid="pricing-cta"]'), "Middle");
    await addNote(page, page.locator(".shortcut-log"), "Lower");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(150);
  }

  /** The note's number on the badge, and where the badge and its mark are now. */
  const pin = (page: Page, n: number) => page.locator(`.badge[aria-label="Open note ${n}"]`);

  it("stays open through picking notes, a page click, an open note and a scroll, and closes only by its ×, the Notes button or Esc inside it", async () => {
    const { page, errors } = await open();
    await withThreeNotes(page);
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    expect(await rows(page).count()).toBe(3);
    // Pick two notes in a row: the list is still there, and the second box replaces the first.
    await rows(page).nth(2).click();
    await card(page).waitFor();
    expect(await list(page).count()).toBe(1);
    expect(await card(page).getAttribute("aria-label")).toBe("Note 3");
    await rows(page).nth(1).click();
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".card")?.getAttribute("aria-label") === "Note 2");
    expect(await list(page).count()).toBe(1);
    expect(await card(page).count()).toBe(1);
    // A click on the page closes the card (as it always did), not the list.
    await page.mouse.click(40, 40);
    await page.waitForTimeout(100);
    expect(await card(page).count()).toBe(0);
    expect(await list(page).count()).toBe(1);
    // A scroll leaves it too.
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(200);
    expect(await list(page).count()).toBe(1);
    // Adding a note leaves it open (the dock is the drawing bar then).
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    expect(await list(page).count()).toBe(1);
    await page.keyboard.press("Escape");
    await waitState(page, "viewing");
    expect(await list(page).count()).toBe(1);
    // The × closes it.
    await page.getByRole("button", { name: "Close notes list" }).click();
    expect(await list(page).count()).toBe(0);
    expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("idle");
    // The Notes button toggles it.
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    await page.locator(".dock .notes-list").click();
    expect(await list(page).count()).toBe(0);
    // Esc while the focus is in the list closes it (the focus starts on its first row).
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.closest(".list") !== null)).toBe(true);
    await page.keyboard.press("Escape");
    expect(await list(page).count()).toBe(0);
    // Esc with the focus on the page does nothing to an open list.
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    await page.locator("#search").focus();
    await page.keyboard.press("Escape");
    expect(await list(page).count()).toBe(1);
    expect(errors).toEqual([]);
  });

  it("scrolls to a picked note smoothly and opens its box only when the scroll has ended, beside the pin, with no box at a stale place on the way", async () => {
    const { page, errors } = await open();
    await withThreeNotes(page);
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    const before = await scrollY(page);
    expect(before).toBe(0);
    await rows(page).nth(2).click();
    // While the page is on its way no box is on the page (and it is a slide: more than one position was seen).
    const seen = new Set<number>();
    let cardDuringScroll = false;
    for (let i = 0; i < 120; i++) {
      const [y, cards] = await page.evaluate(() => [window.scrollY, document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".card").length] as const);
      seen.add(Math.round(y));
      if (cards && seen.size < 3) cardDuringScroll = true;
      if (cards) break;
      await page.waitForTimeout(16);
    }
    expect(cardDuringScroll, "a box before the scroll had ended").toBe(false);
    expect(seen.size, "positions seen on the way").toBeGreaterThan(2);
    await card(page).waitFor();
    // Arrived: the scroll is over and stays so, the note is on screen, the box is beside its pin and not on the list.
    const arrived = await scrollY(page);
    await page.waitForTimeout(300);
    expect(await scrollY(page)).toBe(arrived);
    expect(arrived).toBeGreaterThan(200);
    const [b, c, l] = [await box(pin(page, 3)), await box(card(page)), await box(list(page))];
    expect(b.y).toBeGreaterThan(0);
    expect(b.y).toBeLessThan(VIEW.height);
    expect(overlaps(c, l), "the box over the list").toBe(false);
    // Beside the pin: within a box's height of it.
    expect(Math.abs(c.y + c.height / 2 - (b.y + b.height / 2))).toBeLessThan(c.height + 80);
    expect(Math.abs(c.x + c.width / 2 - (b.x + b.width / 2))).toBeLessThan(c.width + 80);
    expect(await list(page).count()).toBe(1);
    expect(errors).toEqual([]);
  });

  it("pulses the mark once on arrival (about 400 ms), and not with reduced motion", async () => {
    for (const reduced of [false, true]) {
      const { page, errors } = await open("", reduced ? "reduce" : "no-preference");
      await withThreeNotes(page);
      await page.locator(".dock .notes-list").click();
      await list(page).waitFor();
      // Watch the mark's animations from the pick on.
      await page.evaluate(() => {
        const canvases = [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note canvas")] as HTMLCanvasElement[];
        (window as any).__flashes = [];
        const timer = setInterval(() => {
          for (const [index, canvas] of canvases.entries()) {
            for (const animation of canvas.getAnimations()) (window as any).__flashes.push({ index, ms: (animation.effect as KeyframeEffect).getTiming().duration });
          }
        }, 20);
        (window as any).__stopWatch = () => clearInterval(timer);
      });
      await rows(page).nth(2).click();
      await card(page).waitFor();
      await page.waitForTimeout(600);
      const flashes: Array<{ index: number; ms: number }> = await page.evaluate(() => (window as any).__flashes);
      if (reduced) expect(flashes).toEqual([]);
      else {
        expect(flashes.length).toBeGreaterThan(0);
        expect(new Set(flashes.map((f) => f.index))).toEqual(new Set([2]));
        expect(new Set(flashes.map((f) => f.ms))).toEqual(new Set([400]));
      }
      expect(errors).toEqual([]);
    }
  });

  it("jumps at once with reduced motion, even on a page that has scroll-behavior: smooth of its own, and the box opens beside the pin", async () => {
    const { page, errors } = await open("", "reduce");
    await page.addStyleTag({ content: "html{scroll-behavior:smooth}" });
    await withThreeNotes(page);
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    await rows(page).nth(2).click();
    // Within a few frames the page is there, and so is the box; the page did not slide.
    await card(page).waitFor({ timeout: 1000 });
    const first = await scrollY(page);
    expect(first).toBeGreaterThan(200);
    await page.waitForTimeout(300);
    expect(await scrollY(page)).toBe(first);
    const [b, c] = [await box(pin(page, 3)), await box(card(page))];
    expect(Math.abs(c.y + c.height / 2 - (b.y + b.height / 2))).toBeLessThan(c.height + 80);
    expect(errors).toEqual([]);
  });

  it("slides on a page with scroll-behavior: smooth of its own too, and arrives with the box beside the pin", async () => {
    const { page, errors } = await open();
    await page.addStyleTag({ content: "html{scroll-behavior:smooth}" });
    await withThreeNotes(page);
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    await rows(page).nth(2).click();
    await card(page).waitFor();
    const arrived = await scrollY(page);
    await page.waitForTimeout(300);
    expect(await scrollY(page)).toBe(arrived);
    const [b, c] = [await box(pin(page, 3)), await box(card(page))];
    expect(b.y).toBeGreaterThan(0);
    expect(Math.abs(c.y + c.height / 2 - (b.y + b.height / 2))).toBeLessThan(c.height + 80);
    expect(errors).toEqual([]);
  });

  it("does not scroll to a note that is already fully on screen: the box opens at once, and the mark pulses", async () => {
    const { page, errors } = await open();
    await addNote(page, page.locator('[data-testid="pricing-cta"]'), "Here");
    // (The note is in the middle of the window.)
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    const y = await scrollY(page);
    await rows(page).first().click();
    await card(page).waitFor({ timeout: 600 });
    expect(await scrollY(page)).toBe(y);
    expect(await page.locator(".note canvas").first().evaluate((canvas) => canvas.getAnimations().length)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  it("puts the box clear of the list: the list keeps its place, and the box goes to the other side of the pin or beside the list", async () => {
    const { page, errors } = await open();
    await addNote(page, page.locator('[data-testid="pricing-cta"]'), "Under the list");
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    // Drag the list (by its header) over the place the box would take: just under the note.
    const m = await box(page.locator(".note canvas").first());
    const head = await box(list(page).locator(".head"));
    const target = { x: m.x + m.width / 2, y: m.y + m.height + 120 };
    await page.mouse.move(head.x + 60, head.y + 10);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const l = await box(list(page));
    await rows(page).first().click();
    await card(page).waitFor();
    await page.waitForTimeout(100);
    const [c, l2] = [await box(card(page)), await box(list(page))];
    expect(l2).toEqual(l);
    expect(overlaps(c, l2), "the box over the list").toBe(false);
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.y).toBeGreaterThanOrEqual(0);
    expect(c.x + c.width).toBeLessThanOrEqual(VIEW.width);
    expect(c.y + c.height).toBeLessThanOrEqual(VIEW.height);
    expect(errors).toEqual([]);
  });

  describe("an open note keeps clear of the list when either moves", () => {
    const bar = (page: Page) => page.locator(".dock");
    const onScreen = (r: Rect) => r.x >= 0 && r.y >= 0 && r.x + r.width <= VIEW.width && r.y + r.height <= VIEW.height;
    /** Press on `from` (its centre) and drag to `to` (the button is let go unless `release` is false). */
    async function dragBy(page: Page, from: Rect, to: { x: number; y: number }): Promise<void> {
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(300);
    }
    /** A note on the pricing button, the list open, the note picked: the box is open beside its pin and clear of the list. */
    async function withBoxAndList() {
      const opened = await open();
      await addNote(opened.page, opened.page.locator('[data-testid="pricing-cta"]'), "Clear of the list");
      await opened.page.locator(".dock .notes-list").click();
      await list(opened.page).waitFor();
      await rows(opened.page).first().click();
      await card(opened.page).waitFor();
      await opened.page.waitForTimeout(500);
      expect(overlaps(await box(card(opened.page)), await box(list(opened.page)))).toBe(false);
      return opened;
    }
    const clear = async (page: Page, what: string) => {
      const [c, l] = [await box(card(page)), await box(list(page))];
      expect(overlaps(c, l), `${what}: the box ${JSON.stringify(c)} over the list ${JSON.stringify(l)}`).toBe(false);
      expect(onScreen(c), `${what}: the box on screen`).toBe(true);
      expect(onScreen(l), `${what}: the list on screen`).toBe(true);
    };

    it("after the dock is dragged to each corner (the list follows it)", async () => {
      const { page, errors } = await withBoxAndList();
      for (const [name, left, top] of [
        ["top-left", 30, 30],
        ["top-right", VIEW.width - 220, 30],
        ["bottom-left", 30, VIEW.height - 80],
        ["middle", 500, 350],
        ["bottom-right", VIEW.width - 220, VIEW.height - 80],
      ] as const) {
        const rect = await box(bar(page));
        const grip = await box(page.locator(".dock .grip"));
        await dragBy(page, grip, { x: grip.x + grip.width / 2 + (left - rect.x), y: grip.y + grip.height / 2 + (top - rect.y) });
        expect(await list(page).count(), `${name}: the list stays open`).toBe(1);
        expect(await card(page).count(), `${name}: the box stays open`).toBe(1);
        await clear(page, name);
      }
      expect(errors).toEqual([]);
    });

    it("after the list is dragged onto the box, and after the box is dragged onto the list", async () => {
      const { page, errors } = await withBoxAndList();
      // The list, by its header, onto the box.
      let c = await box(card(page));
      let head = await box(list(page).locator(".head"));
      await dragBy(page, { x: head.x + 60, y: head.y + 10, width: 0, height: 0 }, { x: c.x + c.width / 2, y: c.y + c.height / 2 });
      await clear(page, "the list dropped on the box");
      // The box, by its header, onto the list: its place is its own, but not on the list.
      const l = await box(list(page));
      c = await box(card(page));
      head = await box(card(page).locator(".head"));
      await dragBy(page, { x: head.x + 60, y: head.y + 8, width: 0, height: 0 }, { x: l.x + l.width / 2, y: l.y + l.height / 2 });
      await clear(page, "the box dropped on the list");
      // The box a person put somewhere clear stays there (it is not pulled back to the pin).
      c = await box(card(page));
      head = await box(card(page).locator(".head"));
      const l2 = await box(list(page));
      const free = l2.x > 500 ? { x: 120, y: 120 } : { x: VIEW.width - 400, y: 120 };
      await dragBy(page, { x: head.x + 60, y: head.y + 8, width: 0, height: 0 }, free);
      const placed = await box(card(page));
      await clear(page, "the box dropped clear");
      expect(Math.abs(placed.x - c.x) + Math.abs(placed.y - c.y)).toBeGreaterThan(100);
      expect(errors).toEqual([]);
    });

    it("after the window is resized and after the list changes size", async () => {
      const { page, errors } = await withBoxAndList();
      await page.setViewportSize({ width: 1100, height: 760 });
      await page.waitForTimeout(300);
      const size = { width: 1100, height: 760 };
      const [c, l] = [await box(card(page)), await box(list(page))];
      expect(overlaps(c, l), "after a resize").toBe(false);
      expect(c.x + c.width <= size.width && c.y + c.height <= size.height).toBe(true);
      // More rows make the list taller: the box still keeps clear of it.
      await page.setViewportSize(VIEW);
      for (const text of ["Two", "Three", "Four"]) await addNote(page, page.locator("h1"), text);
      await rows(page).first().click();
      await card(page).waitFor();
      await page.waitForTimeout(500);
      await clear(page, "after the list grew");
      expect(errors).toEqual([]);
    });
  });

  it("follows the notes live: added, recoloured, deleted and not found show in the open list, and the focus stays on its row", async () => {
    const { page, errors } = await open();
    await addNote(page, page.locator("h1"), "First");
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    expect(await rows(page).count()).toBe(1);
    // Added, while the list is open: a second row.
    await addNote(page, page.locator('[data-testid="pricing-cta"]'), "Second");
    expect(await list(page).count()).toBe(1);
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".list .pick").length === 2);
    expect(await list(page).locator(".head .muted").textContent()).toBe("2");
    expect(await rows(page).nth(1).textContent()).toContain("Second");
    // Recoloured in the open box: the dot of the row follows.
    await rows(page).nth(1).click();
    await card(page).waitFor();
    const dotBefore = await rows(page).nth(1).locator(".dot").evaluate((dot) => getComputedStyle(dot).backgroundColor);
    await card(page).locator(".swatch").nth(3).click();
    await page.waitForTimeout(100);
    const dotAfter = await rows(page).nth(1).locator(".dot").evaluate((dot) => getComputedStyle(dot).backgroundColor);
    expect(dotAfter).not.toBe(dotBefore);
    // Edited: the row shows the new comment.
    await card(page).locator("button.text").click();
    await card(page).locator("textarea").fill("Second, edited");
    await page.keyboard.press("Control+Enter");
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".list .pick")[1]?.textContent?.includes("Second, edited"));
    // A note that is not on the page any more gets its status.
    await page.locator('[data-testid="pricing-cta"]').evaluate((element) => element.remove());
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".list .pick")[1]?.textContent?.includes("not found"));
    // Deleted from the open box: one row, the list still open.
    await card(page).locator(".danger").click();
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".list .pick").length === 1);
    expect(await list(page).count()).toBe(1);
    expect(await list(page).locator(".head .muted").textContent()).toBe("1");
    expect((await notes(page)).length).toBe(1);
    expect(errors).toEqual([]);
  });

  it("keeps the tool keys, the colour keys and the toggle working from the dock while the list is open, and the toggle from a focused row", async () => {
    const { page, errors } = await open();
    await addNote(page, page.locator("h1"), "One");
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    // Add note: the focus goes to the pressed tool button, in the dock, with the list still open.
    await page.locator(".dock .launcher").click();
    await waitState(page, "drawing");
    expect(await list(page).count()).toBe(1);
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.closest(".dock") !== null)).toBe(true);
    const pressed = (selector: string) => page.locator(selector).getAttribute("aria-pressed");
    expect(await pressed('.dock [data-tool="freehand"]')).toBe("true");
    await page.keyboard.press("o");
    expect(await pressed('.dock [data-tool="ellipse"]')).toBe("true");
    expect(await pressed('.dock [data-tool="freehand"]')).toBe("false");
    await page.keyboard.press("3");
    expect(await page.locator(".dock .swatch").nth(2).getAttribute("aria-pressed")).toBe("true");
    expect(await page.locator(".dock .swatch").nth(0).getAttribute("aria-pressed")).toBe("false");
    // The toggle ends the session; the list stays open.
    await page.keyboard.press("Alt+Shift+D");
    await page.waitForFunction(() => !(window as W).overlay!.adding);
    expect(await list(page).count()).toBe(1);
    expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("viewing");
    // From a focused row of the list, at rest, the toggle starts a session (and the row's own keys are not the page's).
    await rows(page).first().focus();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    expect(await list(page).count()).toBe(1);
    await page.keyboard.press("Alt+Shift+D");
    await page.waitForFunction(() => !(window as W).overlay!.adding);
    // A key typed on a row is hidden from the page (the fixture counts "/"), and the list's Esc still closes it.
    await rows(page).first().focus();
    await page.keyboard.press("/");
    expect(await page.evaluate(() => [(window as any).__slash, (window as any).__slashCapture])).toEqual([0, 0]);
    await page.keyboard.press("Escape");
    expect(await list(page).count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("closes with a button named Close notes list in its header, beside the grip and the title", async () => {
    const { page, errors } = await open();
    await addNote(page, page.locator("h1"), "One");
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    const close = page.getByRole("button", { name: "Close notes list" });
    expect(await close.count()).toBe(1);
    expect(await close.evaluate((button) => button.closest(".head") !== null)).toBe(true);
    const [g, h, x] = [await box(list(page).locator(".grip")), await box(list(page).locator(".head")), await box(close)];
    expect(g.x).toBeLessThan(x.x);
    expect(x.x + x.width).toBeLessThanOrEqual(h.x + h.width + 1);
    // A press on it that wanders is not a drag of the list; a click closes.
    const before = await box(list(page));
    await page.mouse.move(x.x + 5, x.y + 5);
    await page.mouse.down();
    await page.mouse.move(x.x - 200, x.y - 100, { steps: 4 });
    await page.mouse.up();
    expect(await box(list(page))).toEqual(before);
    await close.click();
    expect(await list(page).count()).toBe(0);
    expect(errors).toEqual([]);
  });

  // ── Delete from the list ──
  const where = (page: Page) =>
    page.evaluate(() => {
      const active = document.querySelector("doodl-notes")!.shadowRoot!.activeElement;
      return { cls: active?.className ?? null, row: active?.closest(".row")?.querySelector("b")?.textContent ?? null };
    });
  const trash = (page: Page, n: number) => page.locator(".list .row").nth(n - 1).locator(".trash");
  const comments = async (page: Page) => (await notes(page)).map((note) => note.comment);

  it("has a trash button on each row (Delete note N) that shows on hover and focus, deletes that note as one step with the usual Undo, and does not open the note", async () => {
    const { page, errors } = await open();
    await withThreeNotes(page);
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    expect(await page.locator(".list .trash").count()).toBe(3);
    expect(await trash(page, 2).getAttribute("aria-label")).toBe("Delete note 2");
    expect(await trash(page, 2).getAttribute("title")).toBe("Delete");
    const opacity = (n: number) => trash(page, n).evaluate((button) => getComputedStyle(button).opacity);
    // Quiet until the row is hovered or has the focus (and always there for the keyboard).
    await page.mouse.move(700, 400);
    expect(await opacity(2)).toBe("0");
    await page.locator(".list .row").nth(1).hover();
    expect(await opacity(2)).toBe("1");
    await page.mouse.move(700, 400);
    await trash(page, 3).focus();
    expect(await opacity(3)).toBe("1");

    // A note is open (picked from the list); the trash of another row deletes that one, the box goes with the view,
    // the list stays, and the focus stays in it.
    await rows(page).nth(0).click();
    await card(page).waitFor();
    await trash(page, 2).click();
    expect(await comments(page)).toEqual(["Top", "Lower"]);
    expect(await card(page).count()).toBe(0);
    expect(await list(page).count()).toBe(1);
    expect(await rows(page).count()).toBe(2);
    expect((await where(page)).cls).toContain("trash");
    expect(await page.locator(".toast").textContent()).toBe("Note 2 deleted.Undo");
    expect(await page.locator(".dock .undo:visible").getAttribute("aria-label")).toBe("Undo: delete note 2");
    // The toast's Undo puts it back, in its place, and the list shows it again.
    await page.locator(".toast .act").click();
    expect(await comments(page)).toEqual(["Top", "Middle", "Lower"]);
    expect(await rows(page).count()).toBe(3);
    expect(await rows(page).nth(1).locator(".snip").textContent()).toBe("Middle");
    // One step: one Undo more does not touch the others (the dock's Redo deletes it again).
    await page.locator(".dock .redo:visible").click();
    expect(await comments(page)).toEqual(["Top", "Lower"]);
    expect(errors).toEqual([]);
  });

  it("has 'Delete all' in the header (Delete all notes): one step with Undo, greyed with no notes, the focus goes to the × then", async () => {
    const { page, errors } = await open();
    await withThreeNotes(page);
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    const all = page.locator(".list .delete-all");
    expect(await all.getAttribute("aria-label")).toBe("Delete all notes");
    expect(await all.textContent()).toBe("Delete all");
    expect(await all.isDisabled()).toBe(false);
    expect(await all.evaluate((button) => button.closest(".head") !== null)).toBe(true);
    await all.click();
    expect(await comments(page)).toEqual([]);
    expect(await rows(page).count()).toBe(0);
    expect(await all.isDisabled()).toBe(true);
    expect((await where(page)).cls).toContain("close-list");
    expect(await list(page).count()).toBe(1);
    expect(await page.locator(".toast").textContent()).toBe("All notes deleted.Undo");
    expect(await page.locator(".dock .undo:visible").getAttribute("aria-label")).toBe("Undo: delete all notes");
    await page.locator(".toast .act").click();
    expect(await comments(page)).toEqual(["Top", "Middle", "Lower"]);
    expect(await rows(page).count()).toBe(3);
    expect(await all.isDisabled()).toBe(false);
    // The same from the keys, with the focus in the list.
    await all.click();
    await page.keyboard.press("Control+z");
    expect(await comments(page)).toEqual(["Top", "Middle", "Lower"]);
    expect(errors).toEqual([]);
  });

  it("deletes from the keyboard: Tab reaches each trash button, Enter deletes, and the focus goes to the next row, the one before for the last, and the × when none is left", async () => {
    const { page, errors } = await open();
    await withThreeNotes(page);
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    expect(await where(page)).toEqual({ cls: "quiet pick", row: "1" });
    // pick 1, trash 1, pick 2, trash 2, pick 3, trash 3
    for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
    expect(await where(page)).toEqual({ cls: "quiet trash", row: "3" });
    await page.keyboard.press("Enter");
    expect(await comments(page)).toEqual(["Top", "Middle"]);
    // The last row went: the focus is on the one before it.
    expect(await where(page)).toEqual({ cls: "quiet trash", row: "2" });
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    expect(await where(page)).toEqual({ cls: "quiet trash", row: "1" });
    await page.keyboard.press("Enter");
    expect(await comments(page)).toEqual(["Middle"]);
    expect(await where(page)).toEqual({ cls: "quiet trash", row: "1" });
    await page.keyboard.press("Enter");
    expect(await comments(page)).toEqual([]);
    expect((await where(page)).cls).toContain("close-list");
    // Each was its own step: Undo from the keys brings back the last one.
    await page.keyboard.press("Control+z");
    expect(await comments(page)).toEqual(["Middle"]);
    expect(errors).toEqual([]);
  });

  it("deletes from the list while notes are being added, and the session goes on", async () => {
    const { page, errors } = await open();
    await withThreeNotes(page);
    await page.locator(".dock .notes-list").click();
    await list(page).waitFor();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await trash(page, 1).click();
    expect(await comments(page)).toEqual(["Middle", "Lower"]);
    expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("drawing");
    await page.locator(".list .delete-all").click();
    expect(await comments(page)).toEqual([]);
    expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("drawing");
    expect(errors).toEqual([]);
  });
});
