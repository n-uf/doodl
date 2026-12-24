/**
 * The dock standing upright, in real Chromium with real pointer, touch and key input: it stands up when it is dragged
 * to the left or right window edge (the pointer within 70 px of it, after 40 px of travel) and lies flat again when it
 * is dragged away (beyond 200 px); both forms of the bar (idle, and adding with its tools, colours, undo, redo and
 * Done) do it, each checking its own fit to the window, so the bar never jumps when adding starts and ends; the
 * panels open beside it, towards the middle of the page, inside the window; the place is remembered with the flag
 * (a place stored before it reads flat); Home, Enter and a double click on the grip put it back flat in its default
 * corner; the arrow keys on the grip follow the same rule; `aria-orientation` follows the form; and the idle dock folds
 * to a strip at the side edge of its corner (from the menu), is shown again where it was, keeps every shortcut, and
 * leaves the page's marks and scrollbar alone. See
 * `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

type W = Window & { overlay?: { state: string } };
type Scheme = "light" | "dark";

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

/** A browser that shows classic scrollbars (Playwright hides them by default, which a test of a bar over one needs not to). */
let scrolling: Browser | undefined;
async function scrollingBrowser(): Promise<Browser> {
  scrolling ??= await chromium.launch({
    headless: true,
    ignoreDefaultArgs: ["--hide-scrollbars"],
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
  return scrolling;
}

afterAll(async () => {
  await scrolling?.close();
  await browser?.close();
  await tryout?.close();
});

/** The WCAG contrast ratio of two `rgb()` colours as the browser serialises them. */
function contrast(a: string, b: string): number {
  const lum = (css: string): number => {
    const [r, g, bl] = (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number) as [number, number, number];
    const lin = (v: number): number => (v / 255 <= 0.03928 ? v / 255 / 12.92 : (v / 255 / 1.055 + 0.055 / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

describe("the dock stands upright at a side edge", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  interface Options {
    width?: number;
    height?: number;
    scheme?: Scheme;
    /** The settings stored before the page loads (when nothing is yet); the first-contact hint is seen unless `hint` is false. */
    stored?: Record<string, unknown>;
    touch?: boolean;
    reducedMotion?: boolean;
    /** The script tag's `data-keys="off"`. */
    siteKeysOff?: boolean;
    /** A classic scrollbar this wide (px) on the page. */
    scrollbar?: number;
    /** What `navigator.platform` says (CI is Linux, where the toggle key is written "Alt+Shift+D", not "⌥⇧D"). */
    platform?: string;
    /** The script tag's `data-key` (the toggle key; the default is Alt+Shift+D). */
    toggleKey?: string;
    /** A phone-like device: touch only (no hover, a coarse pointer), which has no keys to press. */
    mobile?: boolean;
    /** Mount by hand with these options (on `/?nomount`) instead of the script tag. */
    mount?: object;
  }

  async function open({ width = 1100, height = 760, scheme = "light", stored = {}, touch = false, reducedMotion = false, siteKeysOff = false, scrollbar, platform, toggleKey, mobile, mount }: Options = {}) {
    const context = await (scrollbar ? await scrollingBrowser() : browser).newContext({
      viewport: { width, height },
      colorScheme: scheme,
      hasTouch: touch || mobile,
      isMobile: mobile,
      reducedMotion: reducedMotion ? "reduce" : "no-preference",
    });
    contexts.push(context);
    // Every error the page's window gets (a ResizeObserver loop is one: Playwright does not report it as a page error)
    // is written to the console, so each test's `errors` has it.
    await context.addInitScript(() => window.addEventListener("error", (event) => console.error(`window error: ${event.message}`)));
    if (platform) await context.addInitScript((value) => Object.defineProperty(Navigator.prototype, "platform", { get: () => value }), platform);
    if (siteKeysOff || toggleKey) {
      await context.route("**/*", async (route) => {
        if (route.request().resourceType() !== "document") return route.continue();
        const response = await route.fetch();
        const body = (await response.text()).replace('data-key="Alt+Shift+D"', `data-key="${toggleKey ?? "Alt+Shift+D"}"${siteKeysOff ? ' data-keys="off"' : ""}`);
        await route.fulfill({ response, body });
      });
    }
    await context.addInitScript(
      ({ stored: value }) => {
        if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true, ...value }));
      },
      { stored },
    );
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && !message.location().url.endsWith("/favicon.ico") && errors.push(message.text()));
    if (mount) {
      // Mounted by hand, with these options, on the page without the script tag.
      await page.goto(`${tryout.url}?nomount`);
      await page.addScriptTag({ url: "/overlay.js" });
      await page.evaluate((options) => ((window as unknown as { overlay: unknown }).overlay = (window as unknown as { doodlNotesApi: { mount(o: object): unknown } }).doodlNotesApi.mount(options)), mount);
    } else await page.goto(tryout.url);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    if (scrollbar) await page.addStyleTag({ content: `html::-webkit-scrollbar{width:${scrollbar}px;background:#ccc}html::-webkit-scrollbar-thumb{background:#888}` });
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await settled(page);
    return { page, context, errors };
  }

  // ── Reading the bar ──
  const dockHandle = (page: Page) => page.evaluateHandle(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock") as HTMLElement);
  const box = (page: Page, selector: string): Promise<Box> =>
    page.evaluate((s) => {
      const r = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(s)!.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    }, selector);
  const bar = (page: Page) => box(page, ".dock");
  const form = (page: Page) =>
    page.evaluate(() => {
      const dock = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!;
      return { up: dock.classList.contains("up"), orientation: dock.getAttribute("aria-orientation"), role: dock.getAttribute("role") };
    });
  const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings") ?? "{}") as Record<string, any>);
  const viewport = (page: Page) => page.evaluate(() => ({ width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }));
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  /** No animation is running on the bar (the growth, the glide). */
  const settled = (page: Page) =>
    page.waitForFunction(() => {
      const dock = document.querySelector("doodl-notes")?.shadowRoot?.querySelector(".dock") as HTMLElement | undefined;
      return dock !== undefined && dock.getAnimations().length === 0;
    });
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');

  // ── Moving it ──
  /** A drag by the grip: down on it, a path to `to`, and (unless `hold`) up. */
  async function dragGrip(page: Page, to: { x: number; y: number }, { hold = false, steps = 24 } = {}): Promise<void> {
    const g = await box(page, ".dock .grip");
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    if (!hold) {
      await page.mouse.up();
      await settled(page);
    }
  }
  const dragTo = (page: Page, x: number, y: number) => dragGrip(page, { x, y });

  async function loop(page: Page): Promise<void> {
    const r = (await cta(page).boundingBox())!;
    const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
    const [rx, ry] = [r.width / 2 + 14, r.height / 2 + 14];
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) await page.mouse.move(cx + rx * Math.cos((i / 40) * Math.PI * 2), cy + ry * Math.sin((i / 40) * Math.PI * 2));
    await page.mouse.up();
  }
  /** One note round the pricing button, with its comment; the session ends. */
  async function addNote(page: Page): Promise<void> {
    await cta(page).evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await loop(page);
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("Make this clearer");
    await page.keyboard.press("Control+Enter");
    await page.waitForFunction(() => ["drawing", "highlighting"].includes((window as W).overlay!.state));
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await settled(page);
  }
  async function startAdding(page: Page): Promise<void> {
    // (The Add note button: a site's keys: false has no toggle key.)
    await page.locator(".dock .launcher").click();
    await waitState(page, "drawing");
    await settled(page);
  }
  async function endAdding(page: Page): Promise<void> {
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await settled(page);
  }
  const LEFT = { corner: "top-left", dx: 16, dy: 120, up: true };
  const RIGHT = { corner: "top-right", dx: 16, dy: 120, up: true };
  const near = (a: number, b: number, within = 1) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(within);

  // ───────────────────────────────────────────────────────────────

  it("stands up when dragged to the left or right edge (the pointer within 70 px), and lies flat again beyond 200 px", async () => {
    const { page, errors } = await open();
    expect(await form(page)).toEqual({ up: false, orientation: "horizontal", role: "toolbar" });
    const flat = await bar(page);
    expect(flat.width).toBeGreaterThan(flat.height * 3);
    await dragTo(page, 30, 300);
    expect(await form(page)).toMatchObject({ up: true, orientation: "vertical" });
    const left = await bar(page);
    expect(left.height).toBeGreaterThan(left.width);
    expect(left.x).toBeGreaterThanOrEqual(8);
    expect(left.x).toBeLessThan(70);
    expect(await stored(page)).toMatchObject({ dock: { up: true } });
    // Away from the edge: flat again, and the flag is gone from what is stored.
    await dragTo(page, 500, 300);
    expect(await form(page)).toMatchObject({ up: false, orientation: "horizontal" });
    expect((await stored(page)).dock).not.toHaveProperty("up");
    // The right edge too.
    await dragTo(page, 1070, 300);
    expect(await form(page)).toMatchObject({ up: true, orientation: "vertical" });
    const right = await bar(page);
    expect(right.right).toBeLessThanOrEqual(1100 - 8);
    expect(right.x).toBeGreaterThan(900);
    expect(errors).toEqual([]);
  });

  it("turns while it is dragged, with the bar picked up by its grip, and the hysteresis holds between 70 and 200 px", async () => {
    const { page, errors } = await open();
    await dragGrip(page, { x: 62, y: 300 }, { hold: true });
    expect(await form(page)).toMatchObject({ up: true });
    // Held: the pointer is still on the grip, which is at the bar's top.
    const g = await box(page, ".dock .grip");
    near(g.x + g.width / 2, 62, 3);
    // 120 px from the edge, between the two distances: it stays as it is (standing).
    await page.mouse.move(120, 320, { steps: 10 });
    expect(await form(page)).toMatchObject({ up: true });
    // Beyond 200 px: flat, in the same drag.
    await page.mouse.move(260, 330, { steps: 10 });
    expect(await form(page)).toMatchObject({ up: false });
    // Back to 120 px: still flat.
    await page.mouse.move(120, 320, { steps: 10 });
    expect(await form(page)).toMatchObject({ up: false });
    await page.mouse.move(50, 320, { steps: 10 });
    expect(await form(page)).toMatchObject({ up: true });
    await page.mouse.up();
    await settled(page);
    expect(errors).toEqual([]);
  });

  it("after a turn the bar goes on following the pointer: dragged along the bottom to the left edge, it moves up the moment the pointer does", async () => {
    const { page, errors } = await open();
    const g = await box(page, ".dock .grip");
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    const y = g.y + g.height / 2;
    await page.mouse.move(30, y, { steps: 30 });
    expect(await form(page)).toMatchObject({ up: true });
    const before = await bar(page);
    // The window's edge holds the standing bar above the pointer (it is taller than the room below the grip).
    await page.mouse.move(30, y - 40, { steps: 8 });
    const after = await bar(page);
    near(before.y - after.y, 40, 3);
    near(after.x, before.x);
    await page.mouse.up();
    await settled(page);
    expect(errors).toEqual([]);
  });

  it("after a turn the bar goes on following the pointer: dragged inwards from the right edge it lies flat, and moves with the pointer at once", async () => {
    const { page, errors } = await open({ stored: { dock: { corner: "top-right", dx: 16, dy: 20, up: true } } });
    await startAdding(page);
    const g = await box(page, ".dock .grip");
    const [gx, gy] = [g.x + g.width / 2, g.y + g.height / 2];
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    // To where it lies flat (more than 200 px from the edge): the flat bar is wider than the room to the right of the pointer.
    await page.mouse.move(1100 - 215, gy + 30, { steps: 30 });
    expect(await form(page)).toMatchObject({ up: false });
    const before = await bar(page);
    await page.mouse.move(1100 - 245, gy + 30, { steps: 8 });
    const after = await bar(page);
    near(before.x - after.x, 30, 3);
    await page.mouse.up();
    await settled(page);
    expect(errors).toEqual([]);
  });

  it("in a window narrower than 460 px a drag to the edge does not stand the bar up, and nothing says it should (no `up` is stored)", async () => {
    const { page, errors } = await open({ width: 420, height: 760 });
    await dragTo(page, 30, 300);
    expect(await form(page)).toMatchObject({ up: false, orientation: "horizontal" });
    expect((await stored(page)).dock).toBeDefined();
    expect((await stored(page)).dock).not.toHaveProperty("up");
    // The same with the keys: a step to the edge's margin.
    await page.locator(".dock .grip").focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowLeft");
    expect(await form(page)).toMatchObject({ up: false });
    expect((await stored(page)).dock).not.toHaveProperty("up");
    // Widened, it is flat still: the person never asked for it to stand.
    await page.setViewportSize({ width: 900, height: 760 });
    await page.waitForTimeout(100);
    expect(await form(page)).toMatchObject({ up: false });
    expect(errors).toEqual([]);
  });

  it("a nudge near an edge (under 40 px of travel) does not turn it", async () => {
    // A flat bar at the bottom left has its grip within 70 px of the left edge from the start.
    const { page, errors } = await open({ stored: { dock: { corner: "bottom-left", dx: 16, dy: 16 } } });
    const g = await box(page, ".dock .grip");
    const [gx, gy] = [g.x + g.width / 2, g.y + g.height / 2];
    expect(gx).toBeLessThan(70);
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    // 30 px of travel: a nudge, not a turn.
    await page.mouse.move(gx + 10, gy - 28, { steps: 6 });
    expect(await form(page)).toMatchObject({ up: false });
    // 60 px: a drag, and the pointer is still at the edge.
    await page.mouse.move(gx + 10, gy - 58, { steps: 6 });
    expect(await form(page)).toMatchObject({ up: true });
    await page.mouse.up();
    await settled(page);
    expect(errors).toEqual([]);
  });

  it("Esc during a drag that turned it puts it back flat where it was", async () => {
    const { page, errors } = await open();
    const before = await bar(page);
    await dragGrip(page, { x: 40, y: 300 }, { hold: true });
    expect(await form(page)).toMatchObject({ up: true });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await settled(page);
    expect(await form(page)).toMatchObject({ up: false });
    const after = await bar(page);
    near(after.x, before.x);
    near(after.y, before.y);
    expect((await stored(page)).dock).toBeUndefined();
    expect(errors).toEqual([]);
  });

  it("a drop within reach of the margins pulls the standing bar to 16 px from its edge and its end; elsewhere it stays", async () => {
    const { page, errors } = await open();
    await dragTo(page, 30, 40);
    const corner = await bar(page);
    near(corner.x, 16);
    near(corner.y, 16);
    await dragTo(page, 30, 330);
    const middle = await bar(page);
    near(middle.x, 16);
    expect(middle.y).toBeGreaterThan(100);
    expect(errors).toEqual([]);
  });

  it("both forms stand up: the idle bar and the adding bar (tools, colours, undo, redo and Done in one column, in the same order)", async () => {
    const { page, errors } = await open({ stored: { dock: LEFT } });
    expect(await form(page)).toMatchObject({ up: true });
    const idle = await bar(page);
    expect(idle.height).toBeGreaterThan(idle.width);
    await startAdding(page);
    expect(await form(page)).toMatchObject({ up: true, orientation: "vertical" });
    const adding = await bar(page);
    expect(adding.height).toBeGreaterThan(idle.height);
    const order = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const items = Array.from(root.querySelectorAll<HTMLElement>(".dock .adding > :not([hidden]), .dock .adding .swatch")).filter((e) => e.offsetParent !== null && e.getBoundingClientRect().height > 0);
      return items.filter((e) => e.matches("button")).map((e) => ({ top: e.getBoundingClientRect().top, left: e.getBoundingClientRect().left, name: e.dataset.tool ?? e.dataset.color ?? e.className }));
    });
    // One column: each button below the one before, none beside another (the dots and the icons share a column).
    for (let i = 1; i < order.length; i++) expect(order[i]!.top, order[i]!.name).toBeGreaterThan(order[i - 1]!.top);
    expect(errors).toEqual([]);
  });

  it("the buttons keep their size (36 px), the count badge stays on the list button, the arrow is a button of its own and the AI button ends the column", async () => {
    const { page, errors } = await open({ stored: { dock: LEFT } });
    await addNote(page);
    const sizes = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const r = (s: string) => root.querySelector(s)!.getBoundingClientRect();
      const list = r(".notes-list");
      const count = r(".notes-list .count");
      return {
        launcher: [r(".launcher").width, r(".launcher").height],
        list: [list.width, list.height],
        countInside: count.left >= list.left - 1 && count.right <= list.right + 1 && count.top >= list.top - 1 && count.bottom <= list.bottom + 1,
        copy: r(".dock .copy").toJSON(),
        handoff: r(".dock .handoff").toJSON(),
        bar: r(".dock").toJSON(),
        aiVisible: getComputedStyle(root.querySelector(".dock .copy .ai")!).display !== "none",
      };
    });
    expect(sizes.launcher).toEqual([36, 36]);
    expect(sizes.list).toEqual([36, 36]);
    expect(sizes.countInside).toBe(true);
    // The arrow and the AI button: one above the other, the same width, the AI button last (below the arrow), inside the bar.
    near(sizes.copy.x, sizes.handoff.x);
    near(sizes.copy.width, sizes.handoff.width);
    expect(sizes.copy.top).toBeGreaterThanOrEqual(sizes.handoff.bottom);
    expect(sizes.copy.right).toBeLessThanOrEqual(sizes.bar.right);
    expect(sizes.copy.bottom).toBeLessThanOrEqual(sizes.bar.bottom);
    expect(sizes.aiVisible).toBe(true);
    // The arrow points to the middle of the page: towards the right at the left edge.
    const arrow = await page.evaluate(() => getComputedStyle(document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock .handoff svg")!).transform);
    expect(arrow).not.toBe("none");
    expect(errors).toEqual([]);
  });

  // ── Idle <-> adding without a jump ──
  for (const [name, spot] of [
    ["left, near the top", { corner: "top-left", dx: 16, dy: 100, up: true }],
    ["left, near the bottom", { corner: "bottom-left", dx: 16, dy: 100, up: true }],
    ["right, near the top", { corner: "top-right", dx: 16, dy: 100, up: true }],
    ["right, near the bottom", { corner: "bottom-right", dx: 16, dy: 100, up: true }],
  ] as const) {
    it(`idle and adding stand at the same edge and the same end (${name}): the bar does not jump, and the panels are put beside it after`, async () => {
      const { page, errors } = await open({ stored: { dock: spot } });
      await addNote(page);
      const idle = await bar(page);
      await startAdding(page);
      const adding = await bar(page);
      const onLeft = spot.corner.endsWith("left");
      const onTop = spot.corner.startsWith("top");
      // The edge it stands at and the end it is anchored by stay put; the column grows towards the middle.
      near(onLeft ? adding.x : adding.right, onLeft ? idle.x : idle.right);
      near(onTop ? adding.y : adding.bottom, onTop ? idle.y : idle.bottom);
      // The tip is beside the (grown) bar, towards the middle, inside the window.
      const tip = await box(page, ".tip");
      const vp = await viewport(page);
      if (onLeft) expect(tip.x).toBeGreaterThanOrEqual(adding.right);
      else expect(tip.right).toBeLessThanOrEqual(adding.x);
      expect(tip.x).toBeGreaterThanOrEqual(0);
      expect(tip.right).toBeLessThanOrEqual(vp.width);
      await endAdding(page);
      const again = await bar(page);
      near(again.x, idle.x);
      near(again.y, idle.y);
      near(again.width, idle.width);
      near(again.height, idle.height);
      expect(errors).toEqual([]);
    });
  }

  it("no growth animation is left running after adding starts and ends, and none at all when motion is reduced", async () => {
    const { page, errors } = await open({ stored: { dock: RIGHT }, reducedMotion: true });
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    expect(await page.evaluate(() => (document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock") as HTMLElement).getAnimations().length)).toBe(0);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await page.evaluate(() => (document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock") as HTMLElement).getAnimations().length)).toBe(0);
    // A drag's drop glides nowhere either.
    await dragGrip(page, { x: 30, y: 300 }, { hold: true });
    await page.mouse.up();
    expect(await page.evaluate(() => (document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock") as HTMLElement).getAnimations().length)).toBe(0);
    expect(errors).toEqual([]);
  });

  // ── Loading ──
  for (const [name, stored] of [
    ["a standing bar at the right", { dock: RIGHT }],
    ["a standing bar at the left, the first-contact hint open", { dock: LEFT, hint: false }],
    ["a standing bar at the bottom left", { dock: { corner: "bottom-left", dx: 16, dy: 16, up: true } }],
  ] as const) {
    it(`loading a page with ${name} sends no error to the page's window (no ResizeObserver loop)`, async () => {
      const { page, errors } = await open({ stored });
      // (The error event is raised after the first frames: let them pass.)
      await page.evaluate(() => new Promise<void>((done) => setTimeout(() => requestAnimationFrame(() => done()), 200)));
      expect(await form(page)).toMatchObject({ up: true });
      expect(errors).toEqual([]);
    });
  }

  it("with launcher: false the bar is first shown when adding starts: a standing bar sends no error to the window then either", async () => {
    const { page, errors } = await open({ stored: { dock: RIGHT }, mount: { launcher: false } });
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".dock")!.hidden)).toBe(true);
    await page.evaluate(() => (window as unknown as { overlay: { startDrawing(): void } }).overlay.startDrawing());
    await waitState(page, "drawing");
    await page.evaluate(() => new Promise<void>((done) => setTimeout(() => requestAnimationFrame(() => done()), 200)));
    expect(await form(page)).toMatchObject({ up: true });
    expect(errors).toEqual([]);
  });

  it("loading a page that has notes, with the list open on the next visit's first press, sends no error either", async () => {
    const { page, errors } = await open({ stored: { dock: LEFT } });
    await addNote(page);
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await page.locator(".dock .notes-list").click();
    await page.locator(".list").waitFor();
    await page.evaluate(() => new Promise<void>((done) => setTimeout(() => requestAnimationFrame(() => done()), 200)));
    expect(errors).toEqual([]);
  });

  // ── Remembering ──
  it("the place is remembered with the flag over a reload; a place stored without it (or with a bad value) reads flat", async () => {
    const { page, errors } = await open();
    await dragTo(page, 30, 300);
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    expect(await form(page)).toMatchObject({ up: true });
    expect(errors).toEqual([]);
    for (const dock of [{ corner: "bottom-left", dx: 16, dy: 200 }, { corner: "bottom-left", dx: 16, dy: 200, up: "yes" }, { corner: "bottom-left", dx: 16, dy: 200, up: false }]) {
      const flat = await open({ stored: { dock } });
      expect(await form(flat.page)).toMatchObject({ up: false, orientation: "horizontal" });
      const b = await bar(flat.page);
      expect(b.width).toBeGreaterThan(b.height * 3);
      expect(flat.errors).toEqual([]);
    }
  });

  it("a double click on the grip, Home and Enter put a standing bar back flat in its default corner", async () => {
    for (const how of ["dblclick", "Home", "Enter"] as const) {
      const { page, errors } = await open({ stored: { dock: LEFT } });
      expect(await form(page)).toMatchObject({ up: true });
      if (how === "dblclick") await page.locator(".dock .grip").dblclick();
      else {
        await page.locator(".dock .grip").focus();
        await page.keyboard.press(how);
      }
      await settled(page);
      expect(await form(page)).toMatchObject({ up: false, orientation: "horizontal" });
      const b = await bar(page);
      near(b.right, 1100 - 16);
      near(b.bottom, 760 - 16);
      expect((await stored(page)).dock).toBeUndefined();
      expect(errors, how).toEqual([]);
    }
  });

  // ── The keyboard ──
  it("the arrow keys on the grip follow the same rule: towards an edge it stands up, away from it it lies flat", async () => {
    const { page, errors } = await open();
    await page.locator(".dock .grip").focus();
    // One step away from the right edge (the default place is 16 px from it): nothing turns.
    await page.keyboard.press("ArrowLeft");
    expect(await form(page)).toMatchObject({ up: false });
    // Towards it: within 70 px of the edge, it stands up there.
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await settled(page);
    expect(await form(page)).toMatchObject({ up: true, orientation: "vertical" });
    const up = await bar(page);
    expect(up.right).toBeLessThanOrEqual(1100 - 8 + 0.5);
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.className)).toContain("grip");
    // Away from it with Shift (64 px a step): flat once it is beyond 200 px of the edge; not before.
    for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowLeft");
    expect(await form(page)).toMatchObject({ up: true });
    for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowLeft");
    expect(await form(page)).toMatchObject({ up: false, orientation: "horizontal" });
    expect(errors).toEqual([]);
  });

  it("stays as it was turned when it is put down where it was, in the top left corner (dragged, and by an arrow key)", async () => {
    const { page, errors } = await open({ stored: { dock: { corner: "top-left", dx: 16, dy: 16 } } });
    const inTheTopLeft = async (up: boolean): Promise<void> => {
      expect(await form(page)).toMatchObject({ up });
      const { x, y } = await bar(page);
      near(x, 16);
      near(y, 16);
      expect((await stored(page)).dock).toEqual({ corner: "top-left", dx: 16, dy: 16, ...(up && { up: true }) });
    };
    // Down along the edge, where it stands up, and back into the corner.
    await dragGrip(page, { x: 30, y: 300 }, { hold: true });
    expect(await form(page)).toMatchObject({ up: true });
    await page.mouse.move(30, 30, { steps: 24 });
    await page.mouse.up();
    await settled(page);
    await inTheTopLeft(true);
    // Away from the edge, where it lies flat, and back: by its grip, between the two distances, so that it stays flat.
    await dragGrip(page, { x: 500, y: 30 }, { hold: true });
    expect(await form(page)).toMatchObject({ up: false });
    // (74 px: just beyond where it would stand up, and near enough to the corner to be pulled into it.)
    await page.mouse.move(74, 38, { steps: 24 });
    expect(await form(page)).toMatchObject({ up: false });
    await page.mouse.up();
    await settled(page);
    await inTheTopLeft(false);
    // At the edge's margin, one more step towards it stands it up in its place.
    await page.evaluate(() => localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true, dock: { corner: "top-left", dx: 8, dy: 16 } })));
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await settled(page);
    await page.locator(".dock .grip").focus();
    await page.keyboard.press("ArrowLeft");
    await settled(page);
    expect(await form(page)).toMatchObject({ up: true });
    expect((await stored(page)).dock).toMatchObject({ corner: "top-left", up: true });
    expect(errors).toEqual([]);
  });

  it("a bar the person stood up keeps that choice when its adding bar, which lies for want of room, is moved out of the way", async () => {
    const { page, errors } = await open({ height: 500, stored: { dock: RIGHT } });
    expect(await form(page)).toMatchObject({ up: true });
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await settled(page);
    expect(await form(page)).toMatchObject({ up: false });
    const before = await bar(page);
    await page.locator(".dock .grip").focus();
    for (const key of ["Shift+ArrowUp", "ArrowUp"]) await page.keyboard.press(key);
    await settled(page);
    expect((await bar(page)).y).toBeLessThan(before.y - 40);
    expect((await stored(page)).dock).toMatchObject({ up: true });
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await settled(page);
    expect(await form(page)).toMatchObject({ up: true });
    expect(errors).toEqual([]);
  });

  it("the focus order inside a standing bar is the one of the flat bar: the grip, then the buttons from the top", async () => {
    const { page, errors } = await open({ stored: { dock: LEFT } });
    await addNote(page);
    await page.locator(".dock .grip").focus();
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      order.push(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.className ?? ""));
    }
    expect(order.map((c) => c.split(" ").find((n) => ["launcher", "undo", "redo", "notes-list", "show-text", "share", "copy", "handoff"].includes(n)))).toEqual(["launcher", "undo", "redo", "notes-list", "show-text", "share"]);
    expect(errors).toEqual([]);
  });

  // ── Panels ──
  for (const [name, spot] of [["left", LEFT], ["right", RIGHT]] as const) {
    it(`the menu, the list, the first-contact hint and a toast open beside the standing bar (${name}), towards the middle, inside the window`, async () => {
      const { page, errors } = await open({ stored: { dock: spot, hint: false } });
      const vp = await viewport(page);
      const inside = (b: Box) => {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(vp.width);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.bottom).toBeLessThanOrEqual(vp.height);
      };
      const beside = (b: Box, k: Box) => (name === "left" ? expect(b.x).toBeGreaterThanOrEqual(k.right) : expect(b.right).toBeLessThanOrEqual(k.x));
      // The hint first.
      const hint = await box(page, ".hint");
      beside(hint, await bar(page));
      inside(hint);
      await page.locator(".hint [data-action='got-it'], .hint .got-it").first().click();
      await addNote(page);
      const k = await bar(page);
      // The menu.
      await page.locator(".dock .handoff").click();
      const menu = await box(page, ".menu");
      beside(menu, k);
      inside(menu);
      await page.keyboard.press("Escape");
      // The list.
      await page.locator(".dock .notes-list").click();
      const list = await box(page, ".list");
      beside(list, k);
      inside(list);
      await page.keyboard.press("Escape");
      // A toast (the note is deleted from its trash button in the list: "Note 1 deleted. Undo").
      await page.locator(".dock .notes-list").click();
      await page.locator(".list .row").first().hover();
      await page.locator(".list .trash").first().click();
      await page.locator(".toast").waitFor();
      const toast = await box(page, ".toast");
      beside(toast, await bar(page));
      inside(toast);
      expect(errors).toEqual([]);
    });
  }

  it("the panels open from the bar's own end: a bar in the lower half has them grow upwards, one in the upper half downwards", async () => {
    const low = await open({ stored: { dock: { corner: "bottom-left", dx: 16, dy: 60, up: true } } });
    await low.page.locator(".dock .handoff").click();
    const lowMenu = await box(low.page, ".menu");
    const lowBar = await bar(low.page);
    near(lowMenu.bottom, lowBar.bottom, 2);
    const high = await open({ stored: { dock: { corner: "top-left", dx: 16, dy: 60, up: true } } });
    await high.page.locator(".dock .handoff").click();
    const highMenu = await box(high.page, ".menu");
    const highBar = await bar(high.page);
    near(highMenu.y, highBar.y, 2);
    expect([low.errors, high.errors].flat()).toEqual([]);
  });

  // ── A menu taller than the window ──
  for (const [name, height, stored] of [
    ["flat, at the bottom right", 320, undefined],
    ["flat, at the top left", 340, { corner: "top-left", dx: 16, dy: 16 }],
    ["standing, beside the bar", 440, { corner: "top-left", dx: 16, dy: 16, up: true }],
  ] as const) {
    it(`a menu that does not fit the window scrolls, with its first row reachable and the focused row in view (${name}, ${height} px high)`, async () => {
      const { page, errors } = await open({ height, stored: stored ? { dock: stored } : {} });
      await addNote(page);
      await page.locator(".dock .handoff").click();
      const menu = page.locator(".menu");
      await menu.waitFor();
      // (Made taller than any room that is left, whatever the window: copies of the menu's last row after it, each a row
      // of its own that the keys do not visit.)
      await menu.evaluate((element) => {
        for (let i = 0; i < 12; i++) element.append(element.lastElementChild!.cloneNode(true));
      });
      const m = await box(page, ".menu");
      const k = await bar(page);
      expect(m.y, "top of the menu").toBeGreaterThanOrEqual(0);
      expect(m.bottom, "bottom of the menu").toBeLessThanOrEqual(height);
      if (name.startsWith("flat")) expect(m.bottom <= k.y + 1 || m.y >= k.bottom - 1, "clear of the bar").toBe(true);
      expect(await menu.evaluate((element) => ({ scrolls: element.scrollHeight > element.clientHeight, overflow: getComputedStyle(element).overflowY }))).toEqual({ scrolls: true, overflow: "auto" });
      // The first row is at the top of the menu, whole, and can be pressed.
      const first = await page.locator(".menu .item").first().boundingBox();
      expect(first!.y).toBeGreaterThanOrEqual(m.y);
      // The keyboard: the last row, focused, scrolls into view inside the menu.
      await page.locator(".menu .item").first().focus();
      await page.keyboard.press("End");
      const last = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const item = root.activeElement as HTMLElement;
        const [r, panel] = [item.getBoundingClientRect(), root.querySelector(".menu")!.getBoundingClientRect()];
        return { inside: r.top >= panel.top - 1 && r.bottom <= panel.bottom + 1, inMenu: root.querySelector(".menu")!.contains(item) };
      });
      expect(last).toEqual({ inside: true, inMenu: true });
      expect(errors).toEqual([]);
    });
  }

  it("a window that is small for a while keeps the bar on screen, and leaves the stored place as the person put it", async () => {
    const place = { corner: "top-left", dx: 600, dy: 600 };
    const { page, errors } = await open({ stored: { dock: place } });
    const before = await bar(page);
    near(before.x, 600);
    near(before.y, 600);
    await page.setViewportSize({ width: 700, height: 500 });
    await page.waitForTimeout(100);
    const small = await bar(page);
    expect(small.x).toBeGreaterThanOrEqual(8);
    expect(small.right).toBeLessThanOrEqual(700 - 8 + 0.5);
    expect(small.y).toBeGreaterThanOrEqual(8);
    expect(small.bottom).toBeLessThanOrEqual(500 - 8 + 0.5);
    // The window has room for it on one row: it moves, and keeps its size.
    near(small.width, before.width, 0.5);
    near(small.height, before.height, 0.5);
    // Adding and ending, while it is small, writes nothing over the place.
    await startAdding(page);
    await endAdding(page);
    expect((await stored(page)).dock).toEqual(place);
    await page.setViewportSize({ width: 1100, height: 760 });
    await page.waitForTimeout(100);
    const back = await bar(page);
    near(back.x, 600);
    near(back.y, 600);
    expect((await stored(page)).dock).toEqual(place);
    expect(errors).toEqual([]);
  });

  for (const [side, spot] of [["left", LEFT], ["right", RIGHT]] as const) {
    it(`the panels are put beside the bar's final size when adding starts (${side} edge), not beside the size it grows from`, async () => {
      const { page, errors } = await open({ stored: { dock: spot } });
      // In the same task as the press: the bar has begun to grow, and the tip is where it will stay.
      const at = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        (root.querySelector(".dock .launcher") as HTMLElement).click();
        const tip = root.querySelector(".tip")!.getBoundingClientRect();
        return { x: tip.x, right: tip.right, grown: root.querySelector(".dock")!.getAnimations().length };
      });
      expect(at.grown, "the bar is growing").toBeGreaterThan(0);
      await waitState(page, "drawing");
      await settled(page);
      const k = await bar(page);
      if (side === "left") expect(at.x).toBeGreaterThanOrEqual(k.right);
      else expect(at.right).toBeLessThanOrEqual(k.x);
      expect(errors).toEqual([]);
    });
  }

  const overlaps = (a: Box, b: Box): boolean => a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;
  for (const [side, spot] of [["right", { corner: "top-right", dx: 16, dy: 40, up: true }], ["left", { corner: "top-left", dx: 16, dy: 40, up: true }]] as const) {
    it(`a note's box stays clear of the standing bar (${side} edge): the new note's field, and an open note`, async () => {
      const { page, errors } = await open({ stored: { dock: spot } });
      // A mark next to the bar: the page's button put where the box would open on the bar.
      await cta(page).evaluate((element, at) => {
        Object.assign((element as HTMLElement).style, { position: "fixed", top: "300px", [at]: "130px", zIndex: "1" });
      }, side);
      await startAdding(page);
      await loop(page);
      await waitState(page, "commenting");
      const field = page.locator(".comment");
      await field.waitFor();
      expect(overlaps(await box(page, ".comment"), await bar(page)), "the new note's field on the bar").toBe(false);
      await page.locator(".comment textarea").fill("Next to the bar");
      await page.keyboard.press("Control+Enter");
      await page.waitForFunction(() => ["drawing", "highlighting"].includes((window as W).overlay!.state));
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      await settled(page);
      // An open note (its badge pressed, from the list).
      await page.locator(".dock .notes-list").click();
      await page.locator(".list .row").first().click();
      await page.locator(".card").waitFor();
      expect(overlaps(await box(page, ".card"), await bar(page)), "the open note's box on the bar").toBe(false);
      const vp = await viewport(page);
      const card = await box(page, ".card");
      expect(card.x).toBeGreaterThanOrEqual(0);
      expect(card.right).toBeLessThanOrEqual(vp.width);
      expect(errors).toEqual([]);
    });
  }

  // ── A wide tip and a wide font (CI's fonts are not the Mac's) ──
  /** The overlay's text in a wide font, and the line above the bar as long as Select's is (the shipped cap of 520 px stays). */
  async function widen(page: Page, tip: string): Promise<void> {
    await page.evaluate((text) => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const style = document.createElement("style");
      style.textContent = `*{font-family:Verdana,"DejaVu Sans","Bitstream Vera Sans",sans-serif!important}`;
      root.append(style);
      const element = root.querySelector(".tip")!;
      element.textContent = text;
      (element as HTMLElement).hidden = false;
    }, tip);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await page.waitForTimeout(80);
  }
  const LONG_TIP = "Drag a mark to move its note, or a number to move it alone · Esc to finish";
  for (const [side, spot] of [["left", LEFT], ["right", RIGHT]] as const) {
    for (const width of [1100, 700, 520]) {
      it(`a wide tip in a wide font stands beside the bar at the ${side} edge, inside the window, clear of the bar and of the panels' own column (${width} px wide)`, async () => {
        const { page, errors } = await open({ width, height: 760, stored: { dock: spot } });
        await startAdding(page);
        await widen(page, LONG_TIP);
        expect(await form(page)).toMatchObject({ up: true });
        const k = await bar(page);
        const tip = await box(page, ".tip");
        expect(tip.x).toBeGreaterThanOrEqual(0);
        expect(tip.right).toBeLessThanOrEqual(width);
        if (side === "left") expect(tip.x).toBeGreaterThanOrEqual(k.right);
        else expect(tip.right).toBeLessThanOrEqual(k.x);
        // At 700 px and up there is room for one line (about 450 px in the wide font); under that the tip wraps, inside the room it has.
        const lines = await page.evaluate(() => {
          const element = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".tip") as HTMLElement;
          return Math.round((element.getBoundingClientRect().height - 8 - 2) / parseFloat(getComputedStyle(element).lineHeight));
        });
        if (width >= 700) expect(lines, "lines of the tip").toBe(1);
        else expect(lines).toBeGreaterThanOrEqual(1);
        // The bar itself is whole in the wide font: every button inside it, none squeezed under 30 px.
        const squeezed = await page.evaluate(() => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const dock = root.querySelector(".dock")!.getBoundingClientRect();
          return Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")).filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 0 && (r.left < dock.left - 0.5 || r.right > dock.right + 0.5 || r.top < dock.top - 0.5 || r.bottom > dock.bottom + 0.5);
          }).length;
        });
        expect(squeezed).toBe(0);
        expect(k.height).toBeLessThanOrEqual(760 - 16);
        expect(errors).toEqual([]);
      });
    }
  }

  it("the idle and the adding bars stay at their edge, and every button stays inside the column, in a wide font", async () => {
    const { page, errors } = await open({ stored: { dock: RIGHT } });
    await widen(page, LONG_TIP);
    await page.locator(".tip").evaluate((element) => ((element as HTMLElement).hidden = true));
    const idle = await bar(page);
    await startAdding(page);
    await widen(page, LONG_TIP);
    const adding = await bar(page);
    near(adding.right, idle.right);
    near(adding.y, idle.y);
    expect(await form(page)).toMatchObject({ up: true });
    // Every button of the adding column is whole and inside the bar.
    expect(await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const dock = root.querySelector(".dock")!.getBoundingClientRect();
      return Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")).every((b) => {
        const r = b.getBoundingClientRect();
        return r.left >= dock.left - 0.5 && r.right <= dock.right + 0.5;
      });
    })).toBe(true);
    await endAdding(page);
    expect(errors).toEqual([]);
  });

  // ── The window ──
  it("each form checks its own fit: at 500 px high the idle bar stands and the adding bar lies flat, and the person's choice is kept", async () => {
    const { page, errors } = await open({ height: 500, stored: { dock: { corner: "top-left", dx: 16, dy: 60, up: true } } });
    expect(await form(page)).toMatchObject({ up: true });
    await startAdding(page);
    expect(await form(page)).toMatchObject({ up: false, orientation: "horizontal" });
    const flat = await bar(page);
    expect(flat.x).toBeGreaterThanOrEqual(8);
    expect(flat.right).toBeLessThanOrEqual(1100 - 8);
    expect(flat.y).toBeGreaterThanOrEqual(8);
    expect(flat.bottom).toBeLessThanOrEqual(500 - 8);
    // The choice is still the person's: what is stored says standing.
    expect(await stored(page)).toMatchObject({ dock: { up: true } });
    // Back to idle: it stands again, where it stood.
    await endAdding(page);
    expect(await form(page)).toMatchObject({ up: true });
    const b = await bar(page);
    near(b.x, 16);
    near(b.y, 60);
    expect(errors).toEqual([]);
  });

  it("at 600 px high the adding bar stands and fits; at 500 px high the idle one does too", async () => {
    const tall = await open({ height: 600, stored: { dock: { corner: "top-left", dx: 16, dy: 16, up: true } } });
    await startAdding(tall.page);
    expect(await form(tall.page)).toMatchObject({ up: true });
    const b = await bar(tall.page);
    expect(b.y).toBeGreaterThanOrEqual(8);
    expect(b.bottom).toBeLessThanOrEqual(600 - 8);
    const short = await open({ height: 500, stored: { dock: LEFT } });
    expect(await form(short.page)).toMatchObject({ up: true });
    const s = await bar(short.page);
    expect(s.bottom).toBeLessThanOrEqual(500 - 8);
    expect([tall.errors, short.errors].flat()).toEqual([]);
  });

  it("page zoom 175 % (a viewport of 823 x 514 CSS px): the idle bar stands, the adding bar lies flat, both inside the window", async () => {
    const { page, errors } = await open({ width: 823, height: 514, stored: { dock: { corner: "top-right", dx: 16, dy: 40, up: true } } });
    expect(await form(page)).toMatchObject({ up: true });
    await startAdding(page);
    expect(await form(page)).toMatchObject({ up: false });
    const b = await bar(page);
    expect(b.x).toBeGreaterThanOrEqual(8);
    expect(b.right).toBeLessThanOrEqual(823 - 8);
    // 200 %: 720 x 450: the idle bar (about 380 px high) still stands.
    await page.setViewportSize({ width: 720, height: 450 });
    await endAdding(page);
    expect(await form(page)).toMatchObject({ up: true });
    expect(errors).toEqual([]);
  });

  it("a window narrower than 460 px lays it flat (the panels need the room beside it), and it stands again when the window is wide again", async () => {
    const { page, errors } = await open({ stored: { dock: LEFT } });
    await page.setViewportSize({ width: 420, height: 760 });
    await page.waitForFunction(() => !document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.classList.contains("up"));
    const flat = await bar(page);
    expect(flat.right).toBeLessThanOrEqual(420 - 8 + 0.5);
    await page.setViewportSize({ width: 900, height: 760 });
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.classList.contains("up"));
    expect(errors).toEqual([]);
  });

  it("a resize while adding, and with the menu open: the bar and the panels follow, inside the window", async () => {
    const { page, errors } = await open({ stored: { dock: LEFT } });
    await addNote(page);
    await startAdding(page);
    expect(await form(page)).toMatchObject({ up: true });
    await page.setViewportSize({ width: 1100, height: 480 });
    await page.waitForFunction(() => !document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.classList.contains("up"));
    expect(await form(page)).toMatchObject({ up: false, orientation: "horizontal" });
    const tip = await box(page, ".tip");
    const flat = await bar(page);
    // The tip is above the flat bar (or below it, at the top), not under it.
    expect(tip.bottom <= flat.y + 1 || tip.y >= flat.bottom - 1).toBe(true);
    await page.setViewportSize({ width: 1100, height: 760 });
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.classList.contains("up"));
    await endAdding(page);
    // The menu open, then the window gets lower and narrower.
    await page.locator(".dock .handoff").click();
    await page.locator(".menu").waitFor();
    await page.setViewportSize({ width: 700, height: 620 });
    await page.waitForTimeout(100);
    const menu = await box(page, ".menu");
    const k = await bar(page);
    expect(menu.x).toBeGreaterThanOrEqual(k.right);
    expect(menu.right).toBeLessThanOrEqual(700);
    expect(menu.bottom).toBeLessThanOrEqual(620);
    expect(menu.y).toBeGreaterThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  it("the idle bar at its default place, when the window narrows, keeps what fits and its panels follow it at once (they are not left where the wide bar was)", async () => {
    const { page, errors } = await open();
    await page.locator(".dock .handoff").click();
    await page.locator(".menu").waitFor();
    await page.setViewportSize({ width: 330, height: 700 });
    await page.waitForTimeout(100);
    const menu = await box(page, ".menu");
    const k = await bar(page);
    expect(menu.bottom).toBeLessThanOrEqual(k.y + 1);
    expect(k.right).toBeLessThanOrEqual(330);
    expect(errors).toEqual([]);
  });

  it("the standing bar stays clear of a page scrollbar at the right edge, and the turn is measured from where the page ends", async () => {
    const { page, errors } = await open({ scrollbar: 15 });
    const vp = await viewport(page);
    expect(vp.width).toBeLessThan(1100);
    // Dragged to the edge of the page (the scrollbar's side).
    await dragTo(page, vp.width - 24, 300);
    expect(await form(page)).toMatchObject({ up: true });
    const b = await bar(page);
    expect(b.right).toBeLessThanOrEqual(vp.width - 8 + 0.5);
    await page.locator(".dock .handoff").click();
    const menu = await box(page, ".menu");
    expect(menu.right).toBeLessThanOrEqual(b.x);
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  // ── Minimized to a strip ──
  /** Fold the idle dock from its menu ("Minimize to a strip"). */
  async function minimize(page: Page): Promise<void> {
    await page.locator(".dock .handoff").click();
    await page.locator(".menu .minimize").click();
    await page.waitForSelector(".dock.min");
    await settled(page);
  }
  const noteCount = (page: Page) => page.evaluate(() => (window as unknown as { overlay: { getDocument(): { notes: unknown[] } } }).overlay.getDocument().notes.length);
  const activeClass = (page: Page) => page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.className ?? null);
  const isStrip = (page: Page) => page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.classList.contains("min"));

  it("folds to a strip from the menu, flush at the window's edge inside a page scrollbar, and shows the dock again where it was", async () => {
    const { page, errors } = await open({ scrollbar: 15, stored: { dock: { corner: "bottom-right", dx: 40, dy: 60 } } });
    await addNote(page);
    const [before, vp, notes] = [await bar(page), await viewport(page), await page.locator(".notes .note").count()];
    expect(before.right).toBeCloseTo(vp.width - 40, 0);
    await minimize(page);
    const strip = await bar(page);
    // A thin strip (8 to 12 px) as high as the bar, against the edge of the page (left of its scrollbar), at the bar's height.
    expect(strip.width).toBeGreaterThanOrEqual(8);
    expect(strip.width).toBeLessThanOrEqual(12);
    near(strip.height, before.height, 0.5);
    near(strip.height, 44, 0.5);
    near(strip.right, vp.width, 0.5);
    near(strip.bottom, vp.height - 60, 0.5);
    expect(await page.locator(".dock .launcher").isVisible()).toBe(false);
    expect(await page.locator(".dock .grip").isVisible()).toBe(false);
    expect(await page.locator(".dock .copy").isVisible()).toBe(false);
    const button = page.locator(".dock .strip");
    expect(await button.isVisible()).toBe(true);
    expect(await button.getAttribute("aria-label")).toBe("Show notes");
    expect(await button.getAttribute("title")).toBe("Show notes");
    expect(await page.getByRole("button", { name: "Show notes" }).count()).toBe(1);
    expect(await activeClass(page)).toBe("strip");
    expect(await page.locator(".sr[role=status]").textContent()).toBe("Notes minimized to a strip");
    // Remembered, with the place kept; the marks on the page do not change.
    expect(await stored(page)).toMatchObject({ min: true, dock: { corner: "bottom-right", dx: 40, dy: 60 } });
    expect(await page.locator(".notes .note").count()).toBe(notes);
    expect(notes).toBeGreaterThan(0);
    // The page's own scrollbar stays reachable: the strip does not cover it.
    expect(strip.right).toBeLessThanOrEqual(vp.width + 0.5);

    await button.click();
    expect(await isStrip(page)).toBe(false);
    const after = await bar(page);
    near(after.x, before.x);
    near(after.y, before.y);
    near(after.width, before.width);
    expect(await activeClass(page)).toContain("launcher");
    expect((await stored(page)).min).toBeUndefined();
    expect((await stored(page)).dock).toEqual({ corner: "bottom-right", dx: 40, dy: 60 });
    expect(await page.locator(".sr[role=status]").textContent()).toBe("Notes shown");
    expect(errors).toEqual([]);
  });

  it("stays a strip when the page is loaded again, and Enter or Space on it shows the dock", async () => {
    const { page, errors } = await open({ stored: { min: true } });
    expect(await isStrip(page)).toBe(true);
    for (const key of ["Enter", "Space"]) {
      await page.locator(".dock .strip").focus();
      await page.keyboard.press(key);
      expect(await isStrip(page), key).toBe(false);
      expect(await page.locator(".dock .launcher").isVisible(), key).toBe(true);
      await minimize(page);
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      expect(await isStrip(page), `${key}: after a reload`).toBe(true);
      expect((await stored(page)).min).toBe(true);
    }
    // The hint of first contact waits for the dock.
    const first = await open({ stored: { hint: false, min: true } });
    expect(await first.page.locator(".hint").isVisible()).toBe(false);
    await first.page.locator(".dock .strip").click();
    expect(await first.page.locator(".hint").isVisible()).toBe(true);
    expect([errors, first.errors].flat()).toEqual([]);
  });

  for (const [corner, dx, dy] of [
    ["top-left", 16, 120],
    ["top-right", 16, 120],
    ["bottom-left", 16, 120],
    ["bottom-right", 16, 120],
    ["bottom-right", 200, 50],
  ] as const) {
    for (const up of [false, true]) {
      it(`goes to the ${corner.endsWith("left") ? "left" : "right"} edge, at the dock's height, for a dock in the ${corner} corner (${dx} px, ${dy} px${up ? ", standing" : ""})`, async () => {
        const dock = { corner, dx, dy, ...(up ? { up } : {}) };
        const { page, errors } = await open({ stored: { dock, min: true } });
        const [vp, strip] = [await viewport(page), await bar(page)];
        expect(await isStrip(page)).toBe(true);
        expect(await form(page)).toMatchObject({ up: false });
        expect(strip.width).toBeLessThanOrEqual(12);
        if (corner.endsWith("left")) near(strip.x, 0, 0.5);
        else near(strip.right, vp.width, 0.5);
        if (corner.startsWith("top")) near(strip.y, dy, 0.5);
        else near(strip.bottom, vp.height - dy, 0.5);
        // Shown again, it is where it was: lying, or standing again.
        await page.locator(".dock .strip").click();
        expect(await form(page)).toMatchObject({ up });
        const back = await bar(page);
        if (!up) near(corner.endsWith("left") ? back.x : vp.width - back.right, dx, 0.5);
        expect((await stored(page)).dock).toEqual(dock);
        expect(errors).toEqual([]);
      });
    }
  }

  it("every shortcut works while it is a strip: the toggle key from the page and from the strip, the tool keys, Esc, and undo by the same focus rule as the whole dock", async () => {
    const { page, errors } = await open({ stored: { min: true }, platform: "Linux x86_64" });
    // The toggle key with the focus on the page: adding starts with the whole adding bar.
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    expect(await isStrip(page)).toBe(false);
    expect(await page.locator(".dock .done").isVisible()).toBe(true);
    expect(await page.locator(".dock .strip").isVisible()).toBe(false);
    // A tool key, as always.
    await page.keyboard.press("b");
    expect(await page.locator('.dock [data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("p");
    expect(await page.locator('.dock [data-tool="freehand"]').getAttribute("aria-pressed")).toBe("true");
    // Esc ends the session: back to the strip, as it was before.
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await settled(page);
    expect(await isStrip(page)).toBe(true);
    expect((await stored(page)).min).toBe(true);
    // The toggle key with the focus on the strip itself; Done folds it again, and the focus is on the strip.
    await page.locator(".dock .strip").focus();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    expect(await isStrip(page)).toBe(false);
    await page.locator(".dock .done").click();
    await waitState(page, "idle");
    await settled(page);
    expect(await isStrip(page)).toBe(true);
    expect(await activeClass(page)).toBe("strip");
    // A note drawn from the strip with the keys alone, then undo: only with the focus inside the overlay, as at rest.
    await addNote(page);
    expect(await isStrip(page)).toBe(true);
    expect(await noteCount(page)).toBe(1);
    await page.locator("body").evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Control+z");
    expect(await noteCount(page), "the focus on the page").toBe(1);
    await page.locator(".dock .strip").focus();
    await page.keyboard.press("Control+z");
    expect(await noteCount(page), "the focus on the strip").toBe(0);
    await page.keyboard.press("Control+Shift+z");
    expect(await noteCount(page)).toBe(1);
    expect(await isStrip(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  it("keeps the shortcuts of the person's switch: with them off the strip has no toggle key, and the strip still shows the dock", async () => {
    const { page, errors } = await open({ stored: { min: true, keys: false } });
    await page.keyboard.press("Alt+Shift+D");
    expect(await isStrip(page)).toBe(true);
    await page.locator(".dock .strip").click();
    await page.locator(".dock .launcher").click();
    await waitState(page, "drawing");
    await page.keyboard.press("b");
    expect(await page.locator('.dock [data-tool="rect"]').getAttribute("aria-pressed")).not.toBe("true");
    expect(errors).toEqual([]);
  });

  for (const scheme of ["light", "dark"] as const) {
    it(`is drawn in the dock's colours, and its line reads at 3:1 (${scheme})`, async () => {
      const { page, errors } = await open({ scheme, stored: { min: true } });
      const look = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const [dock, strip] = [root.querySelector(".dock")!, root.querySelector(".strip")!];
        return { back: getComputedStyle(dock).backgroundColor, line: getComputedStyle(strip, "::after").backgroundColor, border: getComputedStyle(dock).borderTopColor };
      });
      expect(contrast(look.line, look.back)).toBeGreaterThanOrEqual(3);
      expect(look.back).toBe(scheme === "dark" ? "rgb(30, 32, 36)" : "rgb(255, 255, 255)");
      const whole = await open({ scheme });
      expect(await whole.page.evaluate(() => getComputedStyle(document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!).backgroundColor)).toBe(look.back);
      expect(errors).toEqual([]);
    });
  }

  it("folds with the bar's usual width change: Done into the strip and the toggle key out of it run the 200 ms change, none with reduced motion", async () => {
    for (const reducedMotion of [false, true]) {
      const { page, errors } = await open({ reducedMotion });
      await minimize(page);
      /** The bar's animations right after `act`, with their duration. */
      const running = async (act: () => Promise<unknown>) => {
        await page.evaluate(() => {
          const bar = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!;
          const seen: number[] = ((window as any).__seen = []);
          const watch = (): void => void seen.push(...bar.getAnimations().map((a) => Number(a.effect?.getTiming().duration)));
          (window as any).__watch = setInterval(watch, 16);
        });
        await act();
        await page.waitForTimeout(80);
        const seen = await page.evaluate(() => {
          clearInterval((window as any).__watch);
          return [...new Set<number>((window as any).__seen)];
        });
        await settled(page);
        return seen;
      };
      // The toggle key out of the strip: the whole adding bar, by the bar's width change.
      const out = await running(() => page.keyboard.press("Alt+Shift+D"));
      await waitState(page, "drawing");
      expect(out, `toggle key out of the strip, reduced ${reducedMotion}`).toEqual(reducedMotion ? [] : [200]);
      // Done: the bar folds to the strip the same way.
      const back = await running(() => page.locator(".dock .done").click());
      await waitState(page, "idle");
      expect(await isStrip(page)).toBe(true);
      expect(back, `Done into the strip, reduced ${reducedMotion}`).toEqual(reducedMotion ? [] : [200]);
      expect(errors).toEqual([]);
    }
  });

  it("has no animation of its own: nothing runs when it folds or is shown, with reduced motion or not", async () => {
    for (const reducedMotion of [true, false]) {
      const { page, errors } = await open({ reducedMotion });
      await minimize(page);
      expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getAnimations().length), `folded, reduced ${reducedMotion}`).toBe(0);
      await page.locator(".dock .strip").click();
      expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getAnimations().length), `shown, reduced ${reducedMotion}`).toBe(0);
      expect(errors).toEqual([]);
    }
  });

  // ── Touch ──
  it("a drag by touch turns it too", async () => {
    const { page, context, errors } = await open({ touch: true });
    const cdp = await context.newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number, y?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] });
    const g = await box(page, ".dock .grip");
    const [sx, sy] = [g.x + g.width / 2, g.y + g.height / 2];
    await touch("touchStart", sx, sy);
    for (let i = 1; i <= 20; i++) await touch("touchMove", sx + ((1076 - sx) * i) / 20, sy + ((300 - sy) * i) / 20);
    await touch("touchEnd");
    await settled(page);
    expect(await form(page)).toMatchObject({ up: true });
    expect(await stored(page)).toMatchObject({ dock: { up: true } });
    // And away again.
    const g2 = await box(page, ".dock .grip");
    const [ax, ay] = [g2.x + g2.width / 2, g2.y + g2.height / 2];
    await touch("touchStart", ax, ay);
    for (let i = 1; i <= 20; i++) await touch("touchMove", ax + ((400 - ax) * i) / 20, ay);
    await touch("touchEnd");
    await settled(page);
    expect(await form(page)).toMatchObject({ up: false });
    expect(errors).toEqual([]);
  });

  // ── The keys are in the tooltips, never beside the icons ──
  it("the standing columns are as narrow as their buttons on every platform: no key letters beside or under the icons, the keys in the tooltips", async () => {
    const widths: { idle: number; adding: number }[] = [];
    for (const platform of ["MacIntel", "Linux x86_64", "Win32"]) {
      const { page, errors } = await open({ stored: { dock: LEFT }, platform });
      const read = () =>
        page.evaluate(() => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const dock = root.querySelector(".dock")!.getBoundingClientRect();
          const wider = Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")).filter((b) => b.offsetWidth > 0 && (b.getBoundingClientRect().right > dock.right + 0.5 || b.getBoundingClientRect().left < dock.left - 0.5)).length;
          return { width: dock.width, wider, keys: root.querySelectorAll(".dock .key").length, text: root.querySelector(".dock .launcher")!.textContent };
        });
      const idle = await read();
      expect(await form(page), platform).toMatchObject({ up: true });
      expect(idle.keys).toBe(0);
      expect(idle.text).toBe("");
      expect(idle.wider).toBe(0);
      // An icon column: 36 px, the bar's padding and its border.
      expect(idle.width, `idle width on ${platform}`).toBeLessThan(56);
      expect(await page.locator(".dock .launcher").getAttribute("title")).toMatch(/^Add note \(.+\)$/);
      await startAdding(page);
      const adding = await read();
      expect(await form(page), platform).toMatchObject({ up: true });
      expect(adding.keys).toBe(0);
      expect(adding.wider).toBe(0);
      expect(await page.locator(".dock .adding").textContent()).toBe("Done");
      expect(await page.locator(".dock .adding .done").getAttribute("title")).toBe("Done (Esc)");
      expect(await page.locator('.dock .adding [data-tool="rect"]').getAttribute("title")).toBe("Box (B)");
      widths.push({ idle: idle.width, adding: adding.width });
      expect(errors).toEqual([]);
    }
    // The same on every platform: no label's width is in it.
    for (const w of widths) {
      near(w.idle, widths[0]!.idle, 0.5);
      near(w.adding, widths[0]!.adding, 0.5);
    }
  });

  it("a touch-only device: the standing bar is as wide with the shortcuts on as with them off", async () => {
    const on = await open({ mobile: true, width: 900, height: 900, stored: { dock: LEFT } });
    const off = await open({ mobile: true, width: 900, height: 900, stored: { dock: LEFT, keys: false } });
    expect(await on.page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches)).toBe(true);
    expect(await form(on.page)).toMatchObject({ up: true });
    const [idleOn, idleOff] = [await bar(on.page), await bar(off.page)];
    near(idleOn.width, idleOff.width);
    await startAdding(on.page);
    await startAdding(off.page);
    const [addingOn, addingOff] = [await bar(on.page), await bar(off.page)];
    expect(await form(on.page)).toMatchObject({ up: true });
    near(addingOn.width, addingOff.width);
    near(addingOn.height, addingOff.height);
    expect([on.errors, off.errors].flat()).toEqual([]);
  });

  for (const key of ["Alt+Shift+D", "Ctrl+Alt+Shift+D"]) {
    it(`a long toggle key (${key}) does not widen the standing column: it is in the tooltip only`, async () => {
      const { page, errors } = await open({ stored: { dock: RIGHT }, platform: "Linux x86_64", toggleKey: key });
      const idle = await bar(page);
      expect(await form(page)).toMatchObject({ up: true });
      expect(await page.locator(".dock .launcher").getAttribute("title")).toBe(`Add note (${key})`);
      expect(await page.locator(".dock .launcher").textContent()).toBe("");
      // An icon column, whatever the key is called; and at its edge.
      expect(idle.width).toBeLessThan(56);
      expect(idle.right).toBeLessThanOrEqual(1100 - 8);
      expect(errors).toEqual([]);
    });
  }

  // ── Keys off ──
  it("the flat bar is 44 px high with the shortcuts on, off by the person's switch and off by the site's `keys: false`, and the standing column is as wide in all three", async () => {
    const opened = [
      await open(),
      await open({ stored: { keys: false } }),
      await open({ siteKeysOff: true }),
    ];
    for (const { page } of opened) near((await bar(page)).height, 44, 0.5);
    const columns = [
      await open({ stored: { dock: LEFT }, platform: "MacIntel" }),
      await open({ stored: { keys: false, dock: LEFT }, platform: "MacIntel" }),
      await open({ siteKeysOff: true, stored: { dock: LEFT }, platform: "MacIntel" }),
    ];
    for (const { page } of columns) await startAdding(page);
    const widths = [];
    for (const { page } of columns) widths.push((await bar(page)).width);
    near(widths[1]!, widths[0]!, 0.5);
    near(widths[2]!, widths[0]!, 0.5);
    // With them off the tooltips drop the keys.
    expect(await columns[0]!.page.locator('.dock .adding [data-tool="rect"]').getAttribute("title")).toBe("Box (B)");
    expect(await columns[1]!.page.locator('.dock .adding [data-tool="rect"]').getAttribute("title")).toBe("Box");
    expect(await columns[2]!.page.locator('.dock .adding [data-tool="rect"]').getAttribute("title")).toBe("Box");
    expect([...opened, ...columns].flatMap(({ errors }) => errors)).toEqual([]);
  });

  it("the theme does not change the form: dark and light stand alike", async () => {
    const light = await open({ scheme: "light", stored: { dock: LEFT } });
    const dark = await open({ scheme: "dark", stored: { dock: LEFT } });
    const [a, b] = [await bar(light.page), await bar(dark.page)];
    near(a.width, b.width);
    near(a.height, b.height);
    expect([light.errors, dark.errors].flat()).toEqual([]);
  });
});
