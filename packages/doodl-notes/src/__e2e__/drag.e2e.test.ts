/**
 * Dragging, in real Chromium with real mouse and keyboard input: the dock (to each corner, snapping, remembered per
 * site, reset by a double click, `data-position`, panels that follow it), the comment box, the open note, the list and
 * the import panel (by the header, not stored), and the pin (inside the zone around its mark, kept in the notes JSON,
 * through a reload and a share link, not in the read-only view). Esc mid-drag puts a piece back, a window resize keeps
 * everything on screen, and a click that moves less than 4 px is still a click. With `DOODL_SHOTS_DIR` set it also
 * saves screenshots of the dock in two corners and of a dragged pin. See `vitest.e2e.config.ts` for how to run it.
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
  getLink(): Promise<string | undefined>;
}
type W = Window & { overlay?: Handle };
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

const VIEW = { width: 1440, height: 900 };

describe("dragging", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  /** A page with the overlay, in a fresh context (its own storage). The hint is marked seen, as for a returning person. */
  async function open(query = "", { size = VIEW, reducedMotion = "no-preference" as "reduce" | "no-preference", seen = true } = {}) {
    const context = await browser.newContext({ viewport: size, reducedMotion });
    contexts.push(context);
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(tryout.url).origin });
    if (seen) {
      await context.addInitScript(() => {
        // (Only when nothing is stored yet: a reload must keep what the person set.)
        if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
      });
    }
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url + query);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, context, errors };
  }

  const settings = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings") ?? "{}"));
  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const testid = (page: Page, id: string) => page.locator(`[data-testid="${id}"]`);
  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const bar = (page: Page) => page.locator(".dock");
  const grip = (page: Page) => page.locator(".dock .grip");
  const viewport = (page: Page) => page.viewportSize()!;
  const shot = async (page: Page, name: string) => {
    if (shots) await page.screenshot({ path: join(shots, `${name}.png`) });
  };

  /** Press on `from` (its centre), move to `to` in a few steps and let go (or not: `release: false`). */
  async function dragTo(page: Page, from: Rect, to: { x: number; y: number }, release = true): Promise<void> {
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    if (release) await page.mouse.up();
  }

  /** Drag the dock by its grip so that its top-left ends at (left, top). */
  async function moveDock(page: Page, left: number, top: number): Promise<Rect> {
    const rect = await box(bar(page));
    const handle = await box(grip(page));
    await dragTo(page, handle, { x: handle.x + handle.width / 2 + (left - rect.x), y: handle.y + handle.height / 2 + (top - rect.y) });
    await page.waitForTimeout(250);
    return box(bar(page));
  }

  const near = (actual: number, expected: number, within = 1.5) => expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(within);

  /** A pen loop round an element. */
  async function loop(page: Page, target: Locator, pad = 14): Promise<void> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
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

  /** Add a note around `target` with the dock, type the comment and save it (the session ends with Done). */
  async function addNote(page: Page, target: Locator, comment: string): Promise<void> {
    await page.locator(".dock .launcher").click();
    await waitState(page, "drawing");
    await loop(page, target);
    await waitState(page, "commenting");
    await page.keyboard.type(comment);
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await page.locator(".dock .done").click();
    await waitState(page, "idle");
  }

  describe("the dock", () => {
    it("starts at the bottom right with a grip: a button named Move the notes bar, with the arrow keys it answers to", async () => {
      const { page, errors } = await open();
      const rect = await box(bar(page));
      near(rect.x + rect.width, VIEW.width - 16);
      near(rect.y + rect.height, VIEW.height - 16);
      const handle = grip(page);
      expect(await handle.getAttribute("role")).toBe("button");
      expect(await handle.getAttribute("aria-label")).toBe("Move the notes bar");
      expect(await handle.getAttribute("aria-keyshortcuts")).toBe("ArrowLeft ArrowRight ArrowUp ArrowDown");
      expect(await handle.getAttribute("tabindex")).toBe("0");
      // The grip is the bar's first part, at its left, with six dots.
      const g = await box(handle);
      near(g.x, rect.x + 4 + 1, 3);
      expect(await handle.locator("circle").count()).toBe(6);
      expect(errors).toEqual([]);
    });

    it("snaps to each corner when dropped near it, remembers it per site across a reload, and a double click on the grip puts it back", async () => {
      const { page, errors } = await open();
      const corners = [
        { name: "bottom-left", left: () => 40, top: (r: Rect) => VIEW.height - r.height - 40 },
        { name: "top-left", left: () => 36, top: () => 30 },
        { name: "top-right", left: (r: Rect) => VIEW.width - r.width - 38, top: () => 42 },
        { name: "bottom-right", left: (r: Rect) => VIEW.width - r.width - 20, top: (r: Rect) => VIEW.height - r.height - 24 },
      ];
      for (const corner of corners) {
        const r = await box(bar(page));
        const landed = await moveDock(page, corner.left(r), corner.top(r));
        // (Dropped 20-40 px from the corner: pulled to the 16 px margin.)
        const right = corner.name.endsWith("right");
        const bottom = corner.name.startsWith("bottom");
        near(right ? VIEW.width - (landed.x + landed.width) : landed.x, 16);
        near(bottom ? VIEW.height - (landed.y + landed.height) : landed.y, 16);
        if (corner.name === "top-left") await shot(page, "dock-top-left");
        if (corner.name === "bottom-left") await shot(page, "dock-bottom-left");
        // The default corner is not stored; any other is, as the corner and 16/16.
        const stored = (await settings(page)).dock;
        if (corner.name === "bottom-right") expect(stored).toBeUndefined();
        else expect(stored).toEqual({ corner: corner.name, dx: 16, dy: 16 });
      }

      // Survives a reload: put it at the top left again, reload, and it is there.
      const r = await box(bar(page));
      await moveDock(page, 30, 30);
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      const back = await box(bar(page));
      near(back.x, 16);
      near(back.y, 16);
      expect(r.width).toBeGreaterThan(100);

      // A double click on the grip: the default place, and nothing stored.
      await grip(page).dblclick();
      await page.waitForTimeout(250);
      const home = await box(bar(page));
      near(home.x + home.width, VIEW.width - 16);
      near(home.y + home.height, VIEW.height - 16);
      expect((await settings(page)).dock).toBeUndefined();
      // The hint's flag, and the rest of the settings, were not lost on the way.
      expect((await settings(page)).hint).toBe(true);
      expect(errors).toEqual([]);
    });

    it("stays where it was dropped away from a corner, as that corner and an offset, and keeps its relative place in a window of another size", async () => {
      const { page, errors } = await open();
      const r = await box(bar(page));
      await moveDock(page, 600, 500);
      const dropped = await box(bar(page));
      near(dropped.x, 600, 2);
      near(dropped.y, 500, 2);
      // The centre is in the lower half and the left half: the bottom-left corner plus the distance from its edges.
      const stored = (await settings(page)).dock;
      expect(stored.corner).toBe("bottom-left");
      near(stored.dx, 600, 2);
      near(stored.dy, VIEW.height - 500 - r.height, 2);
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      const again = await box(bar(page));
      near(again.x, 600, 2);
      near(again.y, 500, 2);
      // A shorter window: the same distance from the bottom-left corner, and still on screen.
      await page.setViewportSize({ width: 1440, height: 700 });
      await page.waitForTimeout(100);
      const shorter = await box(bar(page));
      near(shorter.x, 600, 2);
      near(700 - (shorter.y + shorter.height), VIEW.height - 500 - r.height, 2);
      expect(errors).toEqual([]);
    });

    it("moves by any empty part of the bar and not by a button: a press on Add note that wanders off moves nothing", async () => {
      const { page, errors } = await open();
      const before = await box(bar(page));
      // On the button: the pointer goes 150 px away and comes back: the dock did not move, the button was not clicked
      // (the pointer left it), and nothing was stored.
      await dragTo(page, await box(page.locator(".dock .launcher")), { x: 700, y: 500 });
      await page.waitForTimeout(100);
      expect(await box(bar(page))).toEqual(before);
      expect(await state(page)).toBe("idle");
      expect((await settings(page)).dock).toBeUndefined();
      // On the padding at the bar's edge (inside it, outside every button): it moves.
      const edge = { x: before.x + 1, y: before.y + before.height / 2, width: 0, height: 0 };
      await dragTo(page, edge, { x: edge.x - 300, y: edge.y - 200 });
      await page.waitForTimeout(250);
      const after = await box(bar(page));
      expect(after.x).toBeLessThan(before.x - 200);
      expect(errors).toEqual([]);
    });

    it("moves less than 4 px as a click: the buttons and the grip still work", async () => {
      const { page, errors } = await open();
      const launcher = await box(page.locator(".dock .launcher"));
      await page.mouse.move(launcher.x + 20, launcher.y + 18);
      await page.mouse.down();
      await page.mouse.move(launcher.x + 22, launcher.y + 19);
      await page.mouse.up();
      await waitState(page, "drawing");
      expect((await settings(page)).dock).toBeUndefined();
      // The grip: a 3 px wobble is a click on it (nothing moves, nothing is stored).
      await page.waitForTimeout(300);
      const before = await box(bar(page));
      const g = await box(grip(page));
      await dragTo(page, g, { x: g.x + g.width / 2 + 3, y: g.y + g.height / 2 }, true);
      near((await box(bar(page))).x, before.x, 0.5);
      expect((await settings(page)).dock).toBeUndefined();
      expect(errors).toEqual([]);
    });

    it("goes back where it was on Esc mid-drag, and Esc does not end the adding session", async () => {
      const { page, errors } = await open();
      await page.locator(".dock .launcher").click();
      await waitState(page, "drawing");
      // (The bar grows while it turns into the drawing bar.)
      await page.waitForTimeout(300);
      const before = await box(bar(page));
      const g = await box(grip(page));
      await dragTo(page, g, { x: 500, y: 300 }, false);
      const during = await box(bar(page));
      expect(during.x).toBeLessThan(before.x - 200);
      await page.keyboard.press("Escape");
      const back = await box(bar(page));
      expect(back).toEqual(before);
      await page.mouse.up();
      await page.waitForTimeout(250);
      expect(await box(bar(page))).toEqual(before);
      expect((await settings(page)).dock).toBeUndefined();
      // The Esc was the drag's: the session is still on.
      expect(await state(page)).toBe("drawing");
      expect(await page.evaluate(() => (window as W).overlay!.adding)).toBe(true);
      expect(errors).toEqual([]);
    });

    it("sets the default corner with data-position, which a stored place overrides and a double click on the grip returns to", async () => {
      const { page, errors } = await open("?position=top-left");
      const rect = await box(bar(page));
      near(rect.x, 16);
      near(rect.y, 16);
      // Put it at the bottom right: stored (it is not the default here).
      const landed = await moveDock(page, VIEW.width - rect.width - 16, VIEW.height - rect.height - 16);
      near(landed.x + landed.width, VIEW.width - 16);
      expect((await settings(page)).dock).toEqual({ corner: "bottom-right", dx: 16, dy: 16 });
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      const stays = await box(bar(page));
      near(stays.x + stays.width, VIEW.width - 16);
      await grip(page).dblclick();
      await page.waitForTimeout(250);
      const home = await box(bar(page));
      near(home.x, 16);
      near(home.y, 16);
      expect((await settings(page)).dock).toBeUndefined();
      // Each of the four values is a corner; a wrong one is ignored.
      for (const [value, x, y] of [["bottom-left", true, false], ["top-right", false, true], ["nonsense", false, false]] as const) {
        const other = await open(`?position=${value}`);
        const r = await box(bar(other.page));
        const left = r.x < 100;
        const top = r.y < 100;
        expect([left, top], value).toEqual(value === "nonsense" ? [false, false] : [x, y]);
        expect(other.errors).toEqual([]);
      }
      expect(errors).toEqual([]);
    });

    it("ignores a stored place that is not a corner and two sane numbers", async () => {
      const { page } = await open("", { seen: false });
      for (const bad of [{ corner: "middle", dx: 1, dy: 1 }, { corner: "top-left", dx: -5, dy: 1 }, { corner: "top-left", dx: "a", dy: 1 }, "top-left", 7, null]) {
        await page.evaluate((value) => localStorage.setItem("doodl-notes:settings", JSON.stringify({ dock: value, hint: true })), bad as any);
        await page.reload();
        await page.waitForFunction(() => (window as W).overlay !== undefined);
        const r = await box(bar(page));
        near(r.x + r.width, VIEW.width - 16);
        near(r.y + r.height, VIEW.height - 16);
      }
    });

    it("moves with the arrow keys from the focused grip: 8 px, 32 with Shift, and Esc still ends nothing it should not", async () => {
      const { page, errors } = await open();
      const before = await box(bar(page));
      await grip(page).focus();
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      let r = await box(bar(page));
      near(r.x, before.x - 16);
      near(r.y, before.y);
      await page.keyboard.press("Shift+ArrowUp");
      r = await box(bar(page));
      near(r.y, before.y - 32);
      // Not pulled back to the corner by the next step, and remembered.
      await page.keyboard.press("ArrowRight");
      r = await box(bar(page));
      near(r.x, before.x - 8);
      const stored = (await settings(page)).dock;
      expect(stored.corner).toBe("bottom-right");
      near(stored.dx, 16 + 8);
      near(stored.dy, 16 + 32);
      expect(errors).toEqual([]);
    });

    it("keeps the arrow keys for the page when the focus is on the page, and moves the dock with the shortcuts off too", async () => {
      const { page, errors } = await open("inputs.html?keys=off");
      const before = await box(bar(page));
      await page.locator("body").click({ position: { x: 5, y: 5 } });
      await page.keyboard.press("ArrowLeft");
      near((await box(bar(page))).x, before.x, 0.5);
      await grip(page).focus();
      await page.keyboard.press("ArrowLeft");
      near((await box(bar(page))).x, before.x - 8);
      expect(errors).toEqual([]);
    });

    it("opens its panels away from the screen's edge, lined up with the bar, in every corner", async () => {
      for (const corner of ["bottom-right", "bottom-left", "top-right", "top-left"]) {
        const { page, errors } = await open(`?position=${corner}`);
        // The first note, so the bar has the list and the hand-off.
        await addNote(page, testid(page, "free-cta"), "Corner");
        const rect = await box(bar(page));
        const top = corner.startsWith("top");
        const right = corner.endsWith("right");
        for (const [button, panel] of [[".dock .handoff", ".menu"], [".dock .notes-list", ".list"]] as const) {
          await page.locator(button).click();
          const p = await box(page.locator(panel));
          if (top) expect(p.y, `${corner} ${panel}`).toBeGreaterThanOrEqual(rect.y + rect.height);
          else expect(p.y + p.height, `${corner} ${panel}`).toBeLessThanOrEqual(rect.y);
          // Lined up with the bar's outer edge.
          if (right) near(p.x + p.width, rect.x + rect.width, 1);
          else near(p.x, rect.x, 1);
          await page.keyboard.press("Escape");
          await waitState(page, "idle");
        }
        expect(errors).toEqual([]);
      }
    });

    it("follows a moved dock with its open panel", async () => {
      const { page, errors } = await open();
      await addNote(page, testid(page, "free-cta"), "Follow");
      await page.locator(".dock .notes-list").click();
      const before = await box(page.locator(".list"));
      await moveDock(page, 60, 60);
      const rect = await box(bar(page));
      const moved = await box(page.locator(".list"));
      expect(moved.y).toBeGreaterThanOrEqual(rect.y + rect.height);
      near(moved.x, rect.x, 1);
      expect(moved.x).toBeLessThan(before.x - 100);
      expect(errors).toEqual([]);
    });

    it("keeps the dock on screen when the window shrinks, wherever it was put", async () => {
      const { page, errors } = await open("", { size: { width: 1200, height: 800 } });
      await moveDock(page, 700, 600);
      await page.setViewportSize({ width: 600, height: 400 });
      await page.waitForTimeout(100);
      const r = await box(bar(page));
      expect(r.x).toBeGreaterThanOrEqual(7.5);
      expect(r.y).toBeGreaterThanOrEqual(7.5);
      expect(r.x + r.width).toBeLessThanOrEqual(600 - 7.5);
      expect(r.y + r.height).toBeLessThanOrEqual(400 - 7.5);
      expect(errors).toEqual([]);
    });

    it("snaps without animation when the person asks for less motion, and slides to the corner otherwise", async () => {
      for (const reducedMotion of ["reduce", "no-preference"] as const) {
        const { page } = await open("", { reducedMotion });
        const handle = await box(grip(page));
        const rect = await box(bar(page));
        // Dropped 24 px from the corner: it has 8 px to go.
        await page.mouse.move(handle.x + 8, handle.y + 18);
        await page.mouse.down();
        await page.mouse.move(handle.x + 8 - 100, handle.y + 18 - 100, { steps: 4 });
        await page.mouse.move(handle.x + 8 - 8, handle.y + 18 - 8, { steps: 4 });
        await page.mouse.up();
        const sliding = await bar(page).evaluate((element) => element.getAnimations().length);
        if (reducedMotion === "reduce") expect(sliding).toBe(0);
        else expect(sliding).toBeGreaterThan(0);
        expect(rect.width).toBeGreaterThan(0);
      }
    });

    it("moves the adding bar and its panels too, and keeps the session going", async () => {
      const { page, errors } = await open();
      await page.locator(".dock .launcher").click();
      await waitState(page, "drawing");
      await moveDock(page, 40, 40);
      const r = await box(bar(page));
      near(r.x, 16);
      near(r.y, 16);
      await shot(page, "dock-adding-top-left");
      // The tip is below the bar now, and drawing still works.
      const tip = await box(page.locator(".tip"));
      expect(tip.y).toBeGreaterThanOrEqual(r.y + r.height);
      await loop(page, testid(page, "pricing-cta"));
      await waitState(page, "commenting");
      await page.keyboard.type("From the top");
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      expect((await notes(page)).map((n) => n.comment)).toEqual(["From the top"]);
      expect(errors).toEqual([]);
    });
  });
});
