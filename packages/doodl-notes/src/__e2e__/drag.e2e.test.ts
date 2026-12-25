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
  async function open(
    query = "",
    { size = VIEW, reducedMotion = "no-preference" as "reduce" | "no-preference", seen = true, colorScheme = "light" as "light" | "dark" } = {},
  ) {
    const context = await browser.newContext({ viewport: size, reducedMotion, colorScheme });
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
      expect(await handle.getAttribute("aria-keyshortcuts")).toBe("ArrowLeft ArrowRight ArrowUp ArrowDown Home Enter");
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
        { name: "top-right", left: (r: Rect) => VIEW.width - r.width - 20, top: () => 42 },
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
        // A corner is at a side edge, so the bar stands up in it (see dock-turn.e2e.test.ts); each is stored, as the corner,
        // 16/16 and that it stands (the default corner too: standing is not the default place).
        const stored = (await settings(page)).dock;
        expect(stored).toEqual({ corner: corner.name, dx: 16, dy: 16, up: true });
      }

      // Survives a reload: put it at the top left again, reload, and it is there.
      await moveDock(page, 30, 30);
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      const back = await box(bar(page));
      near(back.x, 16);
      near(back.y, 16);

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
      await moveDock(page, 500, 500);
      const dropped = await box(bar(page));
      near(dropped.x, 500, 2);
      near(dropped.y, 500, 2);
      // The centre is in the lower half and the left half: the bottom-left corner plus the distance from its edges.
      const stored = (await settings(page)).dock;
      expect(stored.corner).toBe("bottom-left");
      near(stored.dx, 500, 2);
      near(stored.dy, VIEW.height - 500 - r.height, 2);
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      const again = await box(bar(page));
      near(again.x, 500, 2);
      near(again.y, 500, 2);
      // A shorter window: the same distance from the bottom-left corner, and still on screen.
      await page.setViewportSize({ width: 1440, height: 700 });
      await page.waitForTimeout(100);
      const shorter = await box(bar(page));
      near(shorter.x, 500, 2);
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

    it("moves with the arrow keys from the focused grip: 16 px, 64 with Shift; Home or Enter puts it back, and Space does nothing (it does not scroll the page)", async () => {
      const { page, errors } = await open();
      const before = await box(bar(page));
      await grip(page).focus();
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      let r = await box(bar(page));
      near(r.x, before.x - 32);
      near(r.y, before.y);
      await page.keyboard.press("Shift+ArrowUp");
      r = await box(bar(page));
      near(r.y, before.y - 64);
      // Not pulled back to the corner by the next step, and remembered.
      await page.keyboard.press("ArrowRight");
      r = await box(bar(page));
      near(r.x, before.x - 16);
      const stored = (await settings(page)).dock;
      expect(stored.corner).toBe("bottom-right");
      near(stored.dx, 16 + 16);
      near(stored.dy, 16 + 64);
      // Space is not a scroll of the page, and moves nothing.
      const scroll = await page.evaluate(() => window.scrollY);
      await page.keyboard.press("Space");
      expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
      near((await box(bar(page))).x, before.x - 16);
      // Home puts it back (nothing stored), and so does Enter.
      await page.keyboard.press("Home");
      await page.waitForTimeout(250);
      near((await box(bar(page))).x, before.x);
      near((await box(bar(page))).y, before.y);
      expect((await settings(page)).dock).toBeUndefined();
      expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
      await page.keyboard.press("Shift+ArrowLeft");
      near((await box(bar(page))).x, before.x - 64);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(250);
      near((await box(bar(page))).x, before.x);
      expect((await settings(page)).dock).toBeUndefined();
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
      near((await box(bar(page))).x, before.x - 16);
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
      // (The bar is growing into the drawing bar.)
      await page.waitForTimeout(300);
      await moveDock(page, 40, 40);
      const r = await box(bar(page));
      near(r.x, 16);
      near(r.y, 16);
      await shot(page, "dock-adding-top-left");
      // The bar stands at the left edge now, and the tip is beside it, towards the middle; drawing still works.
      const tip = await box(page.locator(".tip"));
      expect(tip.x).toBeGreaterThanOrEqual(r.x + r.width);
      expect(tip.y).toBeLessThan(r.y + r.height);
      await loop(page, testid(page, "pricing-cta"));
      await waitState(page, "commenting");
      await page.keyboard.type("From the top");
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      expect((await notes(page)).map((n) => n.comment)).toEqual(["From the top"]);
      expect(errors).toEqual([]);
    });
  });

  describe("keys, focus, snapping, unmounting and right-to-left", () => {
    it("snaps to a corner only when both distances are near it: dropped near one edge only, the dock stays where it was dropped", async () => {
      const { page, errors } = await open();
      const rect = await box(bar(page));
      // 20 px from the bottom (near), 500 px from the left (not near a corner): no snap to the edge.
      await moveDock(page, 500, VIEW.height - rect.height - 20);
      let stored = (await settings(page)).dock;
      expect(stored.corner).toBe("bottom-left");
      near(stored.dx, 500, 2);
      near(stored.dy, 20, 2);
      // Near both: the corner, at its margin.
      await moveDock(page, 30, VIEW.height - rect.height - 30);
      stored = (await settings(page)).dock;
      expect(stored).toEqual({ corner: "bottom-left", dx: 16, dy: 16, up: true });
      // Near the corner on one axis and just past the snap distance on the other: not pulled along that one
      // (the bar stands at the edge here, and it is its height that sets where the bottom margin is).
      const standing = await box(bar(page));
      await moveDock(page, 16 + 60, VIEW.height - standing.height - 16);
      stored = (await settings(page)).dock;
      near(stored.dx, 76, 2);
      near(stored.dy, 16, 2);
      expect(errors).toEqual([]);
    });

    it("keeps the caret in a field when a box is dragged by its header, and the arrow keys and Esc work from the grip the focus moves to when a drag starts from the page", async () => {
      const { page, errors } = await open("inputs.html?keys=off");
      const active = () => page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.className ?? null);
      // The focus is on the page (a site's own field): a drag of the dock moves it to the grip, inside the overlay.
      await page.locator("#text").click();
      expect(await page.evaluate(() => document.activeElement!.id)).toBe("text");
      const before = await box(bar(page));
      const g = await box(grip(page));
      await dragTo(page, g, { x: 500, y: 300 }, false);
      expect(await active()).toBe("grip");
      expect((await box(bar(page))).x).toBeLessThan(before.x - 200);
      // Esc is read on the overlay's own elements: it works with the shortcuts off, and the page never saw it.
      await page.keyboard.press("Escape");
      expect(await box(bar(page))).toEqual(before);
      await page.mouse.up();
      expect(await state(page)).toBe("idle");
      expect((await settings(page)).dock).toBeUndefined();
      expect(errors).toEqual([]);
    });

    it("cancels a drag in progress when the overlay is unmounted: nothing is stored, no listener is left, and no error", async () => {
      const { page, errors } = await open();
      await addNote(page, testid(page, "pricing-cta"), "Unmount me");
      // (The note is autosaved 500 ms after it was made, and the bar is growing back to its idle size.)
      await page.waitForTimeout(700);
      // Count the pointer listeners on the window from here on.
      await page.evaluate(() => {
        const live = new Set<string>();
        const ids = new WeakMap<object, number>();
        let next = 1;
        const isPointer = (type: string) => type === "pointermove" || type === "pointerup" || type === "pointercancel" || type === "wheel";
        const name = (type: string, fn: unknown, capture: unknown) => {
          if (!ids.has(fn as object)) ids.set(fn as object, next++);
          return `${type}:${ids.get(fn as object)}:${typeof capture === "boolean" ? capture : Boolean((capture as { capture?: boolean } | undefined)?.capture)}`;
        };
        const add = window.addEventListener.bind(window);
        const remove = window.removeEventListener.bind(window);
        window.addEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
          const signal = typeof opts === "object" && opts !== null ? (opts as AddEventListenerOptions).signal : undefined;
          if (isPointer(type) && fn && !signal?.aborted) {
            const key = name(type, fn, opts);
            live.add(key);
            if (signal) signal.addEventListener("abort", () => live.delete(key), { once: true });
          }
          return add(type, fn, opts as AddEventListenerOptions);
        }) as typeof window.addEventListener;
        window.removeEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
          if (isPointer(type) && fn) live.delete(name(type, fn, opts));
          return remove(type, fn, opts as EventListenerOptions);
        }) as typeof window.removeEventListener;
        (window as any).__pointerListeners = () => live.size;
      });
      const baseline = await page.evaluate(() => (window as any).__pointerListeners());
      const notesStored = await page.evaluate(() => localStorage.getItem([...Object.keys(localStorage)].find((k) => k.startsWith("doodl-notes:notes:"))!));

      // The dock, mid-drag.
      const handle = await box(grip(page));
      await dragTo(page, handle, { x: 400, y: 300 }, false);
      expect(await page.evaluate(() => (window as any).__pointerListeners())).toBeGreaterThan(baseline);
      await page.evaluate(() => (window as W).overlay!.unmount());
      await page.mouse.move(300, 200, { steps: 3 });
      await page.mouse.up();
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => (window as any).__pointerListeners())).toBe(baseline);
      expect(await settings(page)).toEqual({ hint: true });
      expect(await page.locator("doodl-notes").count()).toBe(0);

      // The pin, mid-drag, in a fresh overlay (the stored note comes back).
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      await page.waitForSelector(".badge");
      await page.waitForTimeout(150);
      const b = await box(page.locator(".badge").first());
      await dragTo(page, b, { x: b.x + b.width / 2 + 40, y: b.y + b.height / 2 + 30 }, false);
      await page.evaluate(() => (window as W).overlay!.unmount());
      await page.mouse.move(b.x + 100, b.y + 60, { steps: 3 });
      await page.mouse.up();
      await page.waitForTimeout(700);
      // Nothing was written by the dropped pin: the stored notes are as they were before the drag.
      expect(await page.evaluate(() => localStorage.getItem([...Object.keys(localStorage)].find((k) => k.startsWith("doodl-notes:notes:"))!))).toBe(notesStored);
      expect(errors).toEqual([]);
    });

    it("reads left to right on a right-to-left page: the dock and its panels keep their order and place, and a comment takes the direction of its own text", async () => {
      const { page, errors } = await open();
      await page.evaluate(() => {
        document.documentElement.dir = "rtl";
        document.documentElement.lang = "he";
      });
      await addNote(page, testid(page, "pricing-cta"), "RTL");
      // (The bar is still growing back to its idle size.)
      await page.waitForTimeout(300);
      const host = await page.evaluate(() => getComputedStyle(document.querySelector("doodl-notes")!).direction);
      expect(host).toBe("ltr");
      expect(await bar(page).evaluate((element) => getComputedStyle(element).direction)).toBe("ltr");
      expect(await page.locator(".stack").evaluate((element) => getComputedStyle(element).direction)).toBe("ltr");
      // The order of the controls is the same, left to right, and the dock is still at the bottom right.
      const xs = await page.evaluate(() =>
        [".grip", ".launcher", ".notes-list", ".share", ".handoff", ".copy"].map((selector) => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(`.dock ${selector}`)!.getBoundingClientRect().left),
      );
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      const rect = await box(bar(page));
      near(rect.x + rect.width, VIEW.width - 16);
      // Dragging still works.
      // (Away from the side edges, so that it lies flat as before.)
      const moved = await moveDock(page, 300, 40);
      near(moved.x, 300);
      near(moved.y, 40);
      // A menu opens below the dock, lined up with its left edge.
      await page.locator(".dock .handoff").click();
      const menu = await box(page.locator(".menu"));
      near(menu.x, moved.x, 1);
      expect(menu.y).toBeGreaterThanOrEqual(moved.y + moved.height);
      await page.keyboard.press("Escape");
      // The comment field takes the direction of what is typed in it.
      await page.locator(".dock .launcher").click();
      await waitState(page, "drawing");
      await loop(page, testid(page, "team-cta"));
      await waitState(page, "commenting");
      const field = page.locator(".comment textarea");
      expect(await field.getAttribute("dir")).toBe("auto");
      await page.keyboard.type("שלום עולם");
      expect(await field.evaluate((element) => element.matches(":dir(rtl)"))).toBe(true);
      await field.fill("hello");
      expect(await field.evaluate((element) => element.matches(":dir(ltr)"))).toBe(true);
      // The box itself stays left to right (its grip first).
      const comment = page.locator(".comment");
      const [gripBox, headBox] = [await box(comment.locator(".grip")), await box(comment.locator(".head"))];
      expect(gripBox.x - headBox.x).toBeLessThan(20);
      expect(errors).toEqual([]);
    });
  });

  describe("the compact dock", () => {
    it("has icons only, in order: the grip, Add note, undo and redo, the list with its count, the notes' text, Copy share link, the arrow and Copy for agent last; what needs a note is there and off", async () => {
      const { page, errors } = await open();
      const names = () =>
        page.evaluate(() =>
          [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".dock > .grip, .dock .group button")]
            .filter((element) => (element as HTMLElement).checkVisibility())
            .map((element) => element.getAttribute("aria-label")),
        );
      // No notes: the same controls, and the ones that need a note say so.
      expect(await names()).toEqual([
        "Move the notes bar",
        "Add note",
        "Undo",
        "Redo",
        "Notes on this page: no notes yet",
        "Show note text: no notes yet",
        "Copy share link: no notes of your own yet",
        "More",
        "Copy for agent: no notes of your own yet",
      ]);
      await addNote(page, testid(page, "pricing-cta"), "Compact");
      expect(await names()).toEqual(["Move the notes bar", "Add note", "Undo: add note 1", "Redo", "1 note", "Show note text", "Copy share link", "More", "Copy for agent"]);
      // No text in any of them: icons, and the count's number (the keys are in the tooltips, nothing is written under the icons).
      expect(await page.locator(".dock .launcher, .dock .share, .dock .handoff").evaluateAll((all) => all.map((e) => e.textContent))).toEqual(["", "", ""]);
      // Copy for agent is the copy icon and the word "AI", which a screen reader does not hear (the name is "Copy for agent").
      expect(await page.locator(".dock .copy").textContent()).toBe("AI");
      expect(await page.locator(".dock .copy .ai").getAttribute("aria-hidden")).toBe("true");
      expect(await page.getByRole("button", { name: "Copy for agent", exact: true }).count()).toBe(1);
      expect(await page.locator(".dock .notes-list").textContent()).toBe("1");
      // The share button has the same icon as the menu item of the same name (the link icon).
      const iconPath = (selector: string) => page.locator(`${selector} svg path`).first().getAttribute("d");
      const shareIcon = await iconPath(".dock .share");
      await page.locator(".dock .handoff").click();
      expect(await iconPath(".menu .copy-link")).toBe(shareIcon);
      expect(shareIcon).toMatch(/^M8\.5 11\.5/);
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      // (No sparkle any more: the copy glyph's own paths only.)
      expect(await page.locator(".dock .copy path[fill='currentColor']").count()).toBe(0);
      expect(await page.locator(".dock .share").getAttribute("title")).toBe("Copy share link");
      expect(await page.locator(".dock .copy").getAttribute("title")).toBe("Copy for agent");
      // The share button copies the link, with the message the menu item gives.
      await page.locator(".dock .share").click();
      await page.locator(".toast:not([hidden])").waitFor();
      expect(await page.locator(".toast").textContent()).toMatch(/^Copied the link\./);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("#doodl=");
      // The menu still has the item.
      await page.locator(".dock .handoff").click();
      expect(await page.locator(".menu .copy-link").count()).toBe(1);
      await shot(page, "dock-compact-light");
      expect(errors).toEqual([]);
    });

    it("reads in the dark scheme too", async () => {
      const { page, errors } = await open("", { colorScheme: "dark" });
      await addNote(page, testid(page, "pricing-cta"), "Dark");
      await page.locator(".dock .notes-list").hover();
      await shot(page, "dock-compact-dark");
      expect(errors).toEqual([]);
    });
  });

  describe("the pin", () => {
    const badge = (page: Page, n = 1) => page.locator(`.badge[aria-label="Open note ${n}"]`);
    const mark = (page: Page) => page.locator(".note canvas").first();
    /** The pin's centre minus the mark's top-left: where the pin is from where it sits by default (0, 0). */
    async function pinAt(page: Page, n = 1): Promise<{ x: number; y: number }> {
      const [b, m] = [await box(badge(page, n)), await box(page.locator(".note canvas").nth(n - 1))];
      return { x: b.x + b.width / 2 - m.x, y: b.y + b.height / 2 - m.y };
    }
    const pinOf = async (page: Page, n = 0) => (await notes(page))[n]!.pin as { dx: number; dy: number } | undefined;
    const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2, width: 0, height: 0 });

    /** A page with one note on the Pro button, idle, the mark in the middle of the window. */
    async function withNote(query = "") {
      const opened = await open(query);
      await addNote(opened.page, testid(opened.page, "pricing-cta"), "Pin test");
      await opened.page.waitForTimeout(100);
      return opened;
    }

    it("sits at the mark's top-left until it is moved, and has no pin field in the notes", async () => {
      const { page, errors } = await withNote();
      const at = await pinAt(page);
      near(at.x, 0, 1);
      near(at.y, 0, 1);
      expect((await notes(page))[0]).not.toHaveProperty("pin");
      expect(await badge(page).evaluate((element) => element.hasAttribute("data-movable"))).toBe(true);
      expect(errors).toEqual([]);
    });

    it("drags inside the zone and stays there, as an offset stored with the note, kept across a reload", async () => {
      const { page, errors } = await withNote();
      const from = await box(badge(page));
      await dragTo(page, from, { x: centre(from).x + 30, y: centre(from).y + 20 });
      const at = await pinAt(page);
      near(at.x, 30, 1.5);
      near(at.y, 20, 1.5);
      expect(await pinOf(page)).toEqual({ dx: 30, dy: 20 });
      // The drag did not open the note.
      expect(await page.locator(".card").count()).toBe(0);
      expect(await state(page)).toBe("idle");
      if (shots) {
        const m = await box(mark(page));
        await page.screenshot({ path: join(shots, "pin-dragged.png"), clip: { x: Math.max(0, m.x - 120), y: Math.max(0, m.y - 90), width: 520, height: 260 } });
      }
      // Reload: the same place (the notes come back from storage with the pin).
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      await page.waitForSelector(".badge");
      await page.waitForTimeout(150);
      const again = await pinAt(page);
      near(again.x, 30, 1.5);
      near(again.y, 20, 1.5);
      expect(await pinOf(page)).toEqual({ dx: 30, dy: 20 });
      expect(errors).toEqual([]);
    });

    it("is held to the zone around its mark, 48 px past its box on every side, when dragged far away", async () => {
      const { page, errors } = await withNote();
      const m = await box(mark(page));
      const from = await box(badge(page));
      // Far down and to the right: the box's far corner, and 48 px more.
      await dragTo(page, from, { x: centre(from).x + 900, y: centre(from).y + 500 });
      let at = await pinAt(page);
      near(at.x, m.width + 48, 1.5);
      near(at.y, m.height + 48, 1.5);
      expect(await pinOf(page)).toEqual({ dx: Math.round(m.width + 48), dy: Math.round(m.height + 48) });
      // And back up and to the left of the top-left corner: 48 px short of it.
      await page.waitForTimeout(80);
      const now = await box(badge(page));
      await dragTo(page, now, { x: centre(now).x - 1200, y: centre(now).y - 700 });
      at = await pinAt(page);
      near(at.x, -48, 1.5);
      near(at.y, -48, 1.5);
      expect(await pinOf(page)).toEqual({ dx: -48, dy: -48 });
      expect(errors).toEqual([]);
    });

    it("stays on screen too: a mark at the top edge keeps its pin in the window", async () => {
      const { page, errors } = await withNote();
      // Scroll so that the mark's top is 20 px from the top of the window: 48 px above it would be off screen.
      await page.evaluate(() => {
        const canvas = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note canvas")!;
        window.scrollBy(0, canvas.getBoundingClientRect().top - 20);
      });
      await page.waitForTimeout(100);
      const from = await box(badge(page));
      await dragTo(page, from, { x: centre(from).x, y: centre(from).y - 300 });
      const b = await box(badge(page));
      // The pin's centre is at least its radius (9 px) from the top of the window: its whole badge is visible.
      expect(b.y).toBeGreaterThanOrEqual(-0.5);
      const at = await pinAt(page);
      expect(at.y).toBeLessThan(-5);
      expect(errors).toEqual([]);
    });

    it("is a click under 4 px: it opens the note and moves nothing", async () => {
      const { page, errors } = await withNote();
      const from = await box(badge(page));
      await page.mouse.move(centre(from).x, centre(from).y);
      await page.mouse.down();
      await page.mouse.move(centre(from).x + 2, centre(from).y + 1);
      await page.mouse.up();
      await page.locator(".card").waitFor();
      expect(await pinOf(page)).toBeUndefined();
      // (The note is open, its mark in hand: the number sits 12 px out from the mark's corner, clear of the handle.)
      near((await pinAt(page)).x, -12, 1);
      // An ordinary click opens it too.
      await page.keyboard.press("Escape");
      await badge(page).click();
      await page.locator(".card").waitFor();
      expect(errors).toEqual([]);
    });

    it("goes back where it was on Esc mid-drag, and the drag leaves the note closed and the page unscrolled and unselected", async () => {
      const { page, errors } = await withNote();
      const from = await box(badge(page));
      const scroll = await page.evaluate(() => window.scrollY);
      await page.mouse.move(centre(from).x, centre(from).y);
      await page.mouse.down();
      await page.mouse.move(centre(from).x + 40, centre(from).y + 10, { steps: 5 });
      near((await pinAt(page)).x, 40, 1.5);
      // The wheel does not scroll the page under a drag; no text is selected by it.
      await page.mouse.wheel(0, 300);
      await page.mouse.move(centre(from).x + 20, centre(from).y + 400, { steps: 6 });
      expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
      expect(await page.evaluate(() => (getSelection() ?? { toString: () => "" }).toString())).toBe("");
      await page.keyboard.press("Escape");
      const back = await box(badge(page));
      near(back.x, from.x, 0.5);
      near(back.y, from.y, 0.5);
      await page.mouse.up();
      await page.waitForTimeout(100);
      expect(await pinOf(page)).toBeUndefined();
      expect(await page.locator(".card").count()).toBe(0);
      near((await box(badge(page))).x, from.x, 0.5);
      expect(errors).toEqual([]);
    });

    it("is in the notes file, in an import of it, and in a share link, and old notes without it load as before", async () => {
      const { page, errors } = await withNote();
      const from = await box(badge(page));
      await dragTo(page, from, { x: centre(from).x + 33, y: centre(from).y - 17 });
      expect(await pinOf(page)).toEqual({ dx: 33, dy: -17 });
      const doc = await page.evaluate(() => (window as W).overlay!.getDocument());
      const link = await page.evaluate(() => (window as W).overlay!.getLink());
      expect(link).toContain("#doodl=");

      // Another person's browser: a note file made without any pin still loads, the one with it brings it back.
      const other = await open();
      const without = JSON.parse(JSON.stringify(doc));
      delete without.notes[0].pin;
      without.notes[0].id = "old-note";
      const result = await other.page.evaluate((text) => (window as any).overlay.importNotes(text), JSON.stringify(without));
      expect(result.ok).toBe(true);
      expect(await pinOf(other.page, 0)).toBeUndefined();
      const withPin = await other.page.evaluate((text) => (window as any).overlay.importNotes(text), JSON.stringify(doc));
      expect(withPin.ok).toBe(true);
      expect(await pinOf(other.page, 1)).toEqual({ dx: 33, dy: -17 });
      await other.page.waitForTimeout(150);
      const imported = await pinAt(other.page, 2);
      near(imported.x, 33, 1.5);
      near(imported.y, -17, 1.5);
      // A pin with nonsense in a file is dropped, the note still loads.
      const broken = JSON.parse(JSON.stringify(doc));
      broken.notes[0].id = "broken";
      broken.notes[0].pin = { dx: "left", dy: null };
      expect((await other.page.evaluate((text) => (window as any).overlay.importNotes(text), JSON.stringify(broken))).ok).toBe(true);
      expect(await pinOf(other.page, 2)).toBeUndefined();
      expect(other.errors).toEqual([]);

      // The share link: the read-only view shows the pin where it was put, and does not let it be moved.
      const shared = await open(link!.slice(link!.indexOf("#")));
      await shared.page.waitForSelector(".note canvas", { state: "attached" });
      await shared.page.waitForTimeout(200);
      const there = await pinAt(shared.page);
      near(there.x, 33, 1.5);
      near(there.y, -17, 1.5);
      // (The mark is down the page: bring it into the window before the press.)
      await badge(shared.page).scrollIntoViewIfNeeded();
      await shared.page.waitForTimeout(100);
      const sharedBadge = await box(badge(shared.page));
      expect(await badge(shared.page).evaluate((element) => element.hasAttribute("data-movable"))).toBe(false);
      await dragTo(shared.page, sharedBadge, { x: centre(sharedBadge).x + 60, y: centre(sharedBadge).y + 40 });
      await shared.page.waitForTimeout(100);
      const stays = await box(badge(shared.page));
      near(stays.x, sharedBadge.x, 0.5);
      near(stays.y, sharedBadge.y, 0.5);
      // (Its click still opens the read-only note.)
      await badge(shared.page).click();
      await shared.page.locator(".card").waitFor();
      expect(await shared.page.locator(".card .head .head-action").textContent()).toMatch(/Close/);
      // Import to edit: the pin comes with the note, and it can be moved there.
      await shared.page.locator(".card .head .head-action").click();
      await shared.page.locator(".import-shared").click();
      await shared.page.waitForTimeout(200);
      expect(await pinOf(shared.page)).toEqual({ dx: 33, dy: -17 });
      const mine = await box(badge(shared.page));
      await dragTo(shared.page, mine, { x: centre(mine).x + 10, y: centre(mine).y + 10 });
      expect(await pinOf(shared.page)).toEqual({ dx: 43, dy: -7 });
      expect(shared.errors).toEqual([]);
      expect(errors).toEqual([]);
    });

    it("keeps a stored offset far outside the zone inside it when drawn, without changing the note, and lets the pin be pulled back", async () => {
      const { page, errors } = await withNote();
      const doc = await page.evaluate(() => (window as W).overlay!.getDocument());
      const m = await box(mark(page));
      const far = JSON.parse(JSON.stringify(doc));
      far.notes[0].id = "far";
      far.notes[0].pin = { dx: 9000, dy: -9000 };
      expect((await page.evaluate((text) => (window as any).overlay.importNotes(text), JSON.stringify(far))).ok).toBe(true);
      await page.waitForTimeout(200);
      const at = await pinAt(page, 2);
      // (The second note has the same mark, drawn on the same place.)
      near(at.x, m.width + 48, 1.5);
      near(at.y, -48, 1.5);
      expect((await pinOf(page, 1))!.dx).toBe(9000);
      expect(errors).toEqual([]);
    });

    it("does not start from a closed note's mark, and does while a session is on", async () => {
      const { page, errors } = await withNote();
      const m = await box(mark(page));
      // A press on the mark itself (idle) goes through to the page: the dragged-over page is not moved or selected.
      const before = await box(badge(page));
      await dragTo(page, { x: m.x + m.width / 2, y: m.y + m.height / 2, width: 0, height: 0 }, { x: m.x + m.width / 2 + 80, y: m.y + m.height / 2 + 40 });
      near((await box(badge(page))).x, before.x, 0.5);
      expect(await pinOf(page)).toBeUndefined();
      // During an adding session the pin is dragged too (the number moves alone, with any tool).
      await page.locator(".dock .launcher").click();
      await waitState(page, "drawing");
      const b = await box(badge(page));
      await page.mouse.move(centre(b).x, centre(b).y);
      await page.mouse.down();
      await page.mouse.move(centre(b).x + 40, centre(b).y + 40, { steps: 4 });
      await page.mouse.up();
      expect(await pinOf(page)).toEqual({ dx: 40, dy: 40 });
      expect(errors).toEqual([]);
    });
  });

  describe("the comment box, the open note, the list and the import panel", () => {
    const offscreen = (r: Rect, size = VIEW) => r.x < 7.5 || r.y < 7.5 || r.x + r.width > size.width - 7.5 || r.y + r.height > size.height - 7.5;

    it("moves the comment box by its header and by its frame, keeps the move while the person types and saves, and stores nothing of it", async () => {
      const { page, errors } = await open();
      await page.locator(".dock .launcher").click();
      await waitState(page, "drawing");
      await loop(page, testid(page, "pricing-cta"));
      await waitState(page, "commenting");
      const comment = page.locator(".comment");
      const before = await box(comment);
      // By the header: its grip, its title.
      const head = await box(comment.locator(".head"));
      await dragTo(page, { x: head.x + 60, y: head.y + 4, width: 0, height: 0 }, { x: head.x + 60 - 150, y: head.y + 4 + 120 });
      const moved = await box(comment);
      near(moved.x, before.x - 150, 2);
      near(moved.y, before.y + 120, 2);
      // By the frame (its padding): moves again.
      await dragTo(page, { x: moved.x + 3, y: moved.y + moved.height / 2, width: 0, height: 0 }, { x: moved.x + 3 + 40, y: moved.y + moved.height / 2 + 10 });
      const framed = await box(comment);
      near(framed.x, moved.x + 40, 2);
      // The caret stayed in the field through both drags, so typing goes on straight away, with no click on it: the text
      // lands in the field, and none of it is a key of the page ("/" is one: the page counts it).
      expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.localName)).toBe("textarea");
      await page.keyboard.type("Dragged/box");
      expect(await page.locator(".comment textarea").inputValue()).toBe("Dragged/box");
      expect(await page.evaluate(() => [(window as any).__slash, (window as any).__slashCapture])).toEqual([0, 0]);
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      expect((await notes(page)).map((n) => n.comment)).toEqual(["Dragged/box"]);
      expect(await page.locator(".comment").count()).toBe(0);
      // Not stored: no field of the note holds it, and the settings have no trace of it.
      const stored = JSON.stringify(await notes(page)) + JSON.stringify(await settings(page));
      expect(stored).not.toContain("translate");
      expect(await settings(page)).toEqual({ hint: true });
      // The next box opens beside its mark again, not where the last one was left.
      await loop(page, testid(page, "team-cta"));
      await waitState(page, "commenting");
      const next = await box(page.locator(".comment"));
      expect(Math.abs(next.x - framed.x) + Math.abs(next.y - framed.y)).toBeGreaterThan(50);
      expect(errors).toEqual([]);
    });

    it("never starts a drag from the comment text or a field: a press in the field selects text", async () => {
      const { page, errors } = await open();
      await page.locator(".dock .launcher").click();
      await waitState(page, "drawing");
      await loop(page, testid(page, "free-cta"));
      await waitState(page, "commenting");
      await page.keyboard.type("select this text");
      const comment = page.locator(".comment");
      const before = await box(comment);
      const field = await box(comment.locator("textarea"));
      await dragTo(page, { x: field.x + 10, y: field.y + 10, width: 0, height: 0 }, { x: field.x + 150, y: field.y + 10 });
      expect(await box(comment)).toEqual(before);
      expect(await comment.locator("textarea").evaluate((t: HTMLTextAreaElement) => t.selectionEnd - t.selectionStart)).toBeGreaterThan(3);
      expect(errors).toEqual([]);
    });

    it("puts the comment box back on Esc mid-drag without discarding the note", async () => {
      const { page, errors } = await open();
      await page.locator(".dock .launcher").click();
      await waitState(page, "drawing");
      await loop(page, testid(page, "free-cta"));
      await waitState(page, "commenting");
      await page.keyboard.type("keep me");
      const comment = page.locator(".comment");
      const before = await box(comment);
      const head = await box(comment.locator(".head"));
      await dragTo(page, { x: head.x + 60, y: head.y + 4, width: 0, height: 0 }, { x: head.x + 260, y: head.y + 200 }, false);
      expect((await box(comment)).x).toBeGreaterThan(before.x + 150);
      await page.keyboard.press("Escape");
      expect(await box(comment)).toEqual(before);
      await page.mouse.up();
      // The Esc was the drag's: the comment box is still open, with its text.
      expect(await state(page)).toBe("commenting");
      expect(await comment.locator("textarea").inputValue()).toBe("keep me");
      expect(errors).toEqual([]);
    });

    it("moves the open note's card by its header, keeps it through an edit and a save, and the card is back at its pin when reopened", async () => {
      const { page, errors } = await open();
      await addNote(page, testid(page, "pricing-cta"), "First");
      await page.locator('.badge[aria-label="Open note 1"]').click();
      const card = page.locator(".card");
      await card.waitFor();
      const before = await box(card);
      const head = await box(card.locator(".head"));
      await dragTo(page, { x: head.x + 50, y: head.y + 8, width: 0, height: 0 }, { x: head.x + 50 + 200, y: head.y + 8 - 30 });
      const moved = await box(card);
      near(moved.x, before.x + 200, 2);
      await page.waitForTimeout(80);
      // Edit the comment in place and save: the card stays where it was put.
      await card.locator("button.text").click();
      await card.locator("textarea").fill("Edited after the move");
      await page.keyboard.press("Control+Enter");
      await page.waitForFunction(() => (window as W).overlay!.getDocument().notes[0]!.comment === "Edited after the move");
      const after = await box(card);
      near(after.x, moved.x, 2);
      // Esc mid-drag restores it.
      const head2 = await box(card.locator(".head"));
      await dragTo(page, { x: head2.x + 50, y: head2.y + 8, width: 0, height: 0 }, { x: head2.x - 200, y: head2.y + 300 }, false);
      await page.keyboard.press("Escape");
      near((await box(card)).x, after.x, 0.5);
      near((await box(card)).y, after.y, 0.5);
      await page.mouse.up();
      expect(await card.count()).toBe(1);
      // Close and reopen: beside the pin again (the move is not stored).
      await page.keyboard.press("Escape");
      await page.locator('.badge[aria-label="Open note 1"]').click();
      const reopened = await box(page.locator(".card"));
      near(reopened.x, before.x, 2);
      near(reopened.y, before.y, 2);
      expect(JSON.stringify(await notes(page))).not.toContain("translate");
      expect(errors).toEqual([]);
    });

    it("moves the list by its header, not by a row or its scrollbar, and puts it back on screen when the dock moves or the window shrinks", async () => {
      const { page, errors } = await open();
      for (const [id, text] of [["free-cta", "A"], ["pricing-cta", "B"], ["team-cta", "C"]] as const) await addNote(page, testid(page, id), text);
      await page.locator(".dock .notes-list").click();
      const list = page.locator(".list");
      await list.waitFor();
      const before = await box(list);
      // A row is a button: a press on it that wanders is not a drag.
      const row = await box(list.locator("button").first());
      await dragTo(page, row, { x: row.x - 300, y: row.y - 200 });
      expect(await box(list)).toEqual(before);
      // The header moves it.
      const head = await box(list.locator(".head"));
      await dragTo(page, { x: head.x + 80, y: head.y + 8, width: 0, height: 0 }, { x: head.x + 80 - 400, y: head.y + 8 - 300 });
      const moved = await box(list);
      near(moved.x, before.x - 400, 2);
      near(moved.y, before.y - 300, 2);
      // Not stored; and a drag does not close it (nor does it pick a row).
      expect(await state(page)).toBe("viewing");
      expect(await settings(page)).toEqual({ hint: true });
      // Dropped far beyond the window: kept on screen with the margin.
      const head2 = await box(list.locator(".head"));
      await dragTo(page, { x: head2.x + 80, y: head2.y + 8, width: 0, height: 0 }, { x: -500, y: -500 });
      const edge = await box(list);
      near(edge.x, 8, 1);
      near(edge.y, 8, 1);
      await page.setViewportSize({ width: 500, height: 400 });
      await page.waitForTimeout(100);
      expect(offscreen(await box(list), { width: 500, height: 400 })).toBe(false);
      expect(errors).toEqual([]);
    });

    it("moves the import panel by its header and back on Esc, and a press in its field or on Close is not a drag", async () => {
      const { page, errors } = await open();
      await page.locator(".dock .handoff").click();
      await page.locator(".menu .import-notes").click();
      const panel = page.locator(".import");
      await panel.waitFor();
      expect(await state(page)).toBe("importing");
      const before = await box(panel);
      const area = await box(panel.locator("textarea"));
      await dragTo(page, { x: area.x + 20, y: area.y + 10, width: 0, height: 0 }, { x: area.x + 120, y: area.y + 10 });
      expect(await box(panel)).toEqual(before);
      const head = await box(panel.locator(".head"));
      await dragTo(page, { x: head.x + 70, y: head.y + 8, width: 0, height: 0 }, { x: head.x + 70 - 200, y: head.y + 8 - 250 }, false);
      await page.keyboard.press("Escape");
      expect(await box(panel)).toEqual(before);
      await page.mouse.up();
      expect(await state(page)).toBe("importing");
      await dragTo(page, { x: head.x + 70, y: head.y + 8, width: 0, height: 0 }, { x: head.x + 70 - 200, y: head.y + 8 - 250 });
      near((await box(panel)).x, before.x - 200, 2);
      // It still imports from where it is (a moment after the drag: the click that ends one is not a click).
      await page.waitForTimeout(80);
      await panel.locator("textarea").fill("not json");
      await panel.locator('button[type="submit"]').click();
      expect(await panel.locator(".status").textContent()).toMatch(/Could not import/);
      expect(errors).toEqual([]);
    });

    it("moves boxes with the arrow keys from their grips: 16 px, 64 with Shift; Home, Enter and Space do nothing there, and do not scroll the page", async () => {
      const { page, errors } = await open();
      await addNote(page, testid(page, "pricing-cta"), "Keys");
      await page.locator('.badge[aria-label="Open note 1"]').click();
      const card = page.locator(".card");
      await card.waitFor();
      const before = await box(card);
      await card.locator(".grip").focus();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Shift+ArrowRight");
      const moved = await box(card);
      near(moved.y, before.y + 16, 1);
      near(moved.x, before.x + 64, 1);
      expect(await card.locator(".grip").getAttribute("aria-label")).toBe("Move this box");
      expect(await card.locator(".grip").getAttribute("role")).toBe("button");
      expect(await card.locator(".grip").getAttribute("aria-keyshortcuts")).toBe("ArrowLeft ArrowRight ArrowUp ArrowDown");
      // Home, Enter and Space on a box's grip: nothing moves, the note stays open, the page does not scroll.
      const scroll = await page.evaluate(() => window.scrollY);
      for (const key of ["Home", "Enter", "Space"]) await page.keyboard.press(key);
      near((await box(card)).x, moved.x, 0.5);
      near((await box(card)).y, moved.y, 0.5);
      expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
      expect(await card.count()).toBe(1);
      expect(errors).toEqual([]);
    });

    it("keeps the comment box on screen when the window shrinks, wherever it was put", async () => {
      const { page, errors } = await open();
      await page.locator(".dock .launcher").click();
      await waitState(page, "drawing");
      await loop(page, testid(page, "pricing-cta"));
      await waitState(page, "commenting");
      const head = await box(page.locator(".comment .head"));
      await dragTo(page, { x: head.x + 60, y: head.y + 4, width: 0, height: 0 }, { x: 1350, y: 850 });
      const size = { width: 700, height: 500 };
      await page.setViewportSize(size);
      await page.waitForTimeout(150);
      expect(offscreen(await box(page.locator(".comment")), size)).toBe(false);
      expect(errors).toEqual([]);
    });

    it("keeps the card on screen when the window shrinks", async () => {
      const { page, errors } = await open();
      await addNote(page, testid(page, "pricing-cta"), "Small window");
      await page.locator('.badge[aria-label="Open note 1"]').click();
      const card = page.locator(".card");
      await card.waitFor();
      const head = await box(card.locator(".head"));
      await dragTo(page, { x: head.x + 50, y: head.y + 8, width: 0, height: 0 }, { x: 1300, y: 700 });
      const size = { width: 700, height: 500 };
      await page.setViewportSize(size);
      await page.waitForTimeout(150);
      expect(offscreen(await box(card), size)).toBe(false);
      expect(errors).toEqual([]);
    });
  });
});
