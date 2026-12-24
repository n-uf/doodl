/**
 * The dock's side starts (`data-position="left"` or `"right"`, the `position` option), in real Chromium with real input:
 * the bar stands at that edge from the first frame, in the middle of the window's height for the length it has then; from
 * then on its top stays and it grows and shrinks at its lower end, so the grip and the buttons above a change do not move;
 * it is centred again when the window's size changes; in a low or narrow window it lies in that side's bottom corner; a
 * place the person chose wins, and "back to the start place" brings it here. See `vitest.e2e.config.ts`.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

type W = Window & { overlay?: { state: string; use(addon: object): void }; frames_?: number[][] };
type Side = "left" | "right";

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

const contexts: BrowserContext[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
});

interface Options {
  /** The script tag's `data-position`; none for a mount by hand (`mount`) or the default. */
  position?: string;
  width?: number;
  height?: number;
  /** The settings stored before the page loads (when nothing is yet); the first-contact hint is seen. */
  stored?: Record<string, unknown>;
  mount?: object;
  /** Mount with an add-on that has a button from the start. */
  addon?: boolean;
  /** Start adding in the same task as the mount by hand. */
  drawing?: boolean;
  /** The overlay's style sheet takes effect a frame late. */
  late?: boolean;
  /** Styles of the page's own, there before the overlay is. */
  css?: string;
  /** Animations take five times as long, so that a slow machine sees frames of them. */
  slow?: boolean;
  reducedMotion?: boolean;
}

async function open({ position, width = 1100, height = 760, stored = {}, mount, addon = false, drawing = false, late = false, css = "", slow = false, reducedMotion = false }: Options = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: reducedMotion ? "reduce" : "no-preference" });
  contexts.push(context);
  if (slow)
    await context.addInitScript(() => {
      const native = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        const timing = options as KeyframeAnimationOptions;
        return native.call(this, frames, { ...timing, duration: Number(timing.duration) * 5 });
      };
    });
  if (css)
    await context.route("**/*", async (route) => {
      if (route.request().resourceType() !== "document") return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace("<head>", `<head><style>${css}</style>`) });
    });
  if (late)
    await context.addInitScript(() => {
      const native = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "adoptedStyleSheets")!;
      let wanted: CSSStyleSheet[] = [];
      Object.defineProperty(ShadowRoot.prototype, "adoptedStyleSheets", {
        configurable: true,
        get: () => wanted,
        set(this: ShadowRoot, sheets: CSSStyleSheet[]) {
          wanted = sheets;
          // (In the second frame: the observer of the first still sees the bar unstyled.)
          requestAnimationFrame(() => requestAnimationFrame(() => native.set!.call(this, wanted)));
        },
      });
    });
  await context.addInitScript(() => window.addEventListener("error", (event) => console.error(`window error: ${event.message}`)));
  await context.addInitScript((value) => {
    if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true, ...value }));
    // The bar's box from the moment the overlay is on the page, and at each of the frames that follow.
    const seen: number[][] = ((window as W).frames_ = []);
    new MutationObserver((_, observer) => {
      const root = document.querySelector("doodl-notes")?.shadowRoot;
      if (!root) return;
      observer.disconnect();
      const record = (): void => {
        const r = root.querySelector(".dock")!.getBoundingClientRect();
        seen.push([r.x, r.y, r.width, r.height]);
        if (seen.length < 20) requestAnimationFrame(record);
      };
      record();
    }).observe(document, { childList: true, subtree: true });
  }, stored);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && !message.location().url.endsWith("/favicon.ico") && errors.push(message.text()));
  if (mount) {
    await page.goto(`${tryout.url}?nomount`);
    await page.addScriptTag({ url: "/overlay.js" });
    await page.evaluate(
      ({ options, addon: added, drawing: adding }) => {
        const addons = added ? [{ name: "early", setup: (host: { setButton(button: object): void }) => host.setButton({ icon: "globe", label: "Early", run() {} }) }] : [];
        const overlay = (window as unknown as { doodlNotesApi: { mount(o: object): { startDrawing(): void } } }).doodlNotesApi.mount({ ...options, addons });
        (window as unknown as { overlay: unknown }).overlay = overlay;
        if (adding) overlay.startDrawing();
      },
      { options: mount, addon, drawing },
    );
  } else await page.goto(`${tryout.url}${position === undefined ? "" : `?position=${position}`}`);
  await page.waitForFunction(() => (window as W).overlay !== undefined);
  await settled(page);
  return { page, errors };
}

/** Two frames have passed and no animation is running on the bar. */
async function settled(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await page.waitForFunction(() => {
    const dock = document.querySelector("doodl-notes")?.shadowRoot?.querySelector(".dock") as HTMLElement | undefined;
    return dock !== undefined && dock.getAnimations().length === 0;
  });
}

const read = (page: Page, selector = ".dock") =>
  page.evaluate((s) => {
    const element = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(s) as HTMLElement;
    const r = element.getBoundingClientRect();
    return {
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      right: r.right,
      bottom: r.bottom,
      up: element.classList.contains("up"),
      orientation: element.getAttribute("aria-orientation"),
    };
  }, selector);
const stored = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem("doodl-notes:settings") ?? "{}") as Record<string, unknown>).dock);
const near = (a: number, b: number, within = 1, what = "") => expect(Math.abs(a - b), `${what} ${a} vs ${b}`).toBeLessThanOrEqual(within);

/** The bar stands at that side, 16 px from the edge, in the middle of the window's height. */
async function inTheMiddle(page: Page, side: Side): Promise<void> {
  const bar = await read(page);
  const view = page.viewportSize()!;
  expect(bar).toMatchObject({ up: true, orientation: "vertical" });
  near(side === "left" ? bar.x : view.width - bar.right, 16, 1, "from the side");
  near(bar.y + bar.height / 2, view.height / 2, 1, "the middle");
}

/** The bar lies flat in that side's bottom corner. */
async function inTheCorner(page: Page, side: Side): Promise<void> {
  const bar = await read(page);
  const view = page.viewportSize()!;
  expect(bar).toMatchObject({ up: false, orientation: "horizontal" });
  near(side === "left" ? bar.x : view.width - bar.right, 16, 1, "from the side");
  near(view.height - bar.bottom, 16, 1, "from the bottom");
}

async function resize(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await settled(page);
}

/** A drag by the grip, through `path`. */
async function dragGrip(page: Page, ...path: { x: number; y: number }[]): Promise<void> {
  const grip = await read(page, ".dock .grip");
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  for (const { x, y } of path) await page.mouse.move(x, y, { steps: 20 });
  await page.mouse.up();
  await settled(page);
}

/**
 * The grip's place and the bar's top and height at each frame, from before `act` until the bar has settled after it
 * (however long the act takes to reach the page).
 */
async function follow(page: Page, act: () => Promise<void>): Promise<number[][]> {
  await page.evaluate(() => {
    const dock = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!;
    const seen: number[][] = ((window as W).frames_ = []);
    const record = (): void => {
      const [g, r] = [dock.querySelector(".grip")!.getBoundingClientRect(), dock.getBoundingClientRect()];
      seen.push([g.x, g.y, r.y, r.height]);
      if ((window as W).frames_ === seen) requestAnimationFrame(record);
    };
    record();
  });
  await act();
  await settled(page);
  return page.evaluate(() => {
    const seen = (window as W).frames_!;
    (window as W).frames_ = [];
    return seen;
  });
}

/** Where the grip and the first `count` buttons that show are (x and y). */
const places = (page: Page, count = 4) =>
  page.evaluate((n) => {
    const dock = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!;
    const shown = [...dock.querySelectorAll<HTMLElement>("button")].filter((button) => button.offsetWidth);
    return [dock.querySelector(".grip")!, ...shown.slice(0, n)].map((element) => {
      const { x, y } = element.getBoundingClientRect();
      return [x, y];
    });
  }, count);
/** Each is where it was, to half a pixel. */
const unmoved = (now: number[][], before: number[][], what: string): void => {
  expect(now.length, what).toBe(before.length);
  now.forEach(([x, y], at) => {
    near(x!, before[at]![0]!, 0.5, `${what}, x of ${at}`);
    near(y!, before[at]![1]!, 0.5, `${what}, y of ${at}`);
  });
};
/** It passed through sizes or places between the first and the last: it was animated. */
const between = (values: number[]): number => new Set(values.map(Math.round)).size - 2;

/** An add-on whose button is people's discs, one for each of `names`. */
const addLive = (page: Page, names: string[]) =>
  page.evaluate((people) => {
    const w = window as unknown as W & { live?: { setButton(button: object): void } };
    const button = { label: "Who is here", discs: people.map((text) => ({ text, color: "#06c" })), text: "Live", on: true, run() {} };
    if (w.live) w.live.setButton(button);
    else w.overlay!.use({ name: "live", setup: (host: { setButton(button: object): void }) => (w.live = host).setButton(button) });
  }, names);

const START_ADDING = async (page: Page): Promise<void> => {
  await page.locator(".dock .launcher").click();
  await page.waitForFunction(() => (window as W).overlay!.state === "drawing");
};
const END_ADDING = async (page: Page): Promise<void> => {
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => (window as W).overlay!.state === "idle");
};

for (const side of ["left", "right"] as const) {
  const other = side === "left" ? "right" : "left";
  /** A point `from` px inside that side's edge. */
  const at = (from: number, y: number) => ({ x: side === "left" ? from : 1100 - from, y });

  describe(`a dock that starts at the ${side}`, () => {
    it("stands there in the middle from the first frame, and nothing is stored", async () => {
      const { page, errors } = await open({ position: side });
      await inTheMiddle(page, side);
      await page.waitForFunction(() => (window as W).frames_!.length >= 20);
      const frames = await page.evaluate(() => (window as W).frames_!);
      for (const frame of frames) expect(frame).toEqual(frames.at(-1));
      const bar = await read(page);
      expect(frames[0]).toEqual([bar.x, bar.y, bar.width, bar.height]);
      expect(await stored(page)).toBeUndefined();
      expect(errors).toEqual([]);
    });

    it("keeps the grip and the buttons where they are when + and Done are pressed: the bar grows and shrinks at its lower end", async () => {
      const { page, errors } = await open({ position: side, slow: true });
      const [idle, at] = [await read(page), await places(page)];
      for (const act of [START_ADDING, END_ADDING]) {
        const frames = await follow(page, () => act(page));
        for (const [x, y, top] of frames) {
          near(x!, at[0]![0]!, 0.5, "the grip's x, while it grows");
          near(y!, at[0]![1]!, 0.5, "the grip's y, while it grows");
          near(top!, idle.y, 0.5, "the top, while it grows");
        }
        expect(between(frames.map((frame) => frame[3]!))).toBeGreaterThan(0);
        // (The first tools are where Add note, undo, redo and the list were, and the other way about.)
        unmoved(await places(page), at, act === START_ADDING ? "after +" : "after Done");
        near((await read(page)).width, idle.width, 0.5, "the width");
      }
      expect(await stored(page)).toBeUndefined();
      expect(errors).toEqual([]);
    });

    it("moves up by what is missing when the adding bar does not fit below, and comes back", async () => {
      const { page, errors } = await open({ position: side, height: 600, slow: true });
      await inTheMiddle(page, side);
      const [idle, at] = [await read(page), await places(page)];
      const up = await follow(page, () => START_ADDING(page));
      const adding = await read(page);
      expect(adding).toMatchObject({ up: true });
      // (The case: from the idle bar's top it would end below the window's margin.)
      expect(idle.y + adding.height).toBeGreaterThan(600 - 8);
      near(adding.bottom, 600 - 8, 0.5);
      expect(between(up.map((frame) => frame[2]!))).toBeGreaterThan(0);
      const down = await follow(page, () => END_ADDING(page));
      expect(between(down.map((frame) => frame[2]!))).toBeGreaterThan(0);
      unmoved(await places(page), at, "after Done");
      expect(errors).toEqual([]);
    });

    it("stays in the middle after the window's height changes", async () => {
      const { page, errors } = await open({ position: side });
      for (const height of [620, 900, 760]) {
        await resize(page, 1100, height);
        await inTheMiddle(page, side);
      }
      expect(await stored(page)).toBeUndefined();
      expect(errors).toEqual([]);
    });

    it("lies in that side's bottom corner in a low window and in a narrow one, and stands again when there is room", async () => {
      for (const [width, height] of [[1100, 300], [420, 760]] as const) {
        const { page, errors } = await open({ position: side, width, height });
        await inTheCorner(page, side);
        await resize(page, 1100, 760);
        await inTheMiddle(page, side);
        await resize(page, width, height);
        await inTheCorner(page, side);
        expect(await stored(page)).toBeUndefined();
        expect(errors).toEqual([]);
        await page.context().close();
      }
    });

    it("folds to a strip where the flat bar is in a low window, and the strip stays on the screen", async () => {
      const { page, errors } = await open({ position: side, height: 300 });
      const flat = await read(page);
      await page.locator(".dock .handoff").click();
      await page.locator(".menu").getByText("Minimize to a strip").click();
      await settled(page);
      // (56 px: 16 px from the bottom, as at the start place, the strip would leave the window at the top.)
      for (const height of [300, 60, 56]) {
        await resize(page, 1100, height);
        const strip = await read(page);
        near(strip.height, 44);
        near(height - strip.bottom, 8, 8, "from the bottom");
        expect(strip.y).toBeGreaterThanOrEqual(0);
      }
      await resize(page, 1100, 300);
      await page.locator(".dock .strip").click();
      await settled(page);
      near((await read(page)).y, flat.y, 0.5, "the bar, shown again");
      expect(errors).toEqual([]);
    });

    it("stores no standing for a bar moved while it lies for want of room, and a nudge that snaps back is the start", async () => {
      for (const [width, height] of [[420, 760], [1100, 300]] as const) {
        const { page, errors } = await open({ position: side, width, height });
        // By its grip, a little and back into the corner: nothing is stored.
        const grip = await read(page, ".dock .grip");
        await dragGrip(page, { x: grip.x + grip.width / 2 + 6, y: grip.y + grip.height / 2 - 6 });
        expect(await stored(page), "a nudge").toBeUndefined();
        await inTheCorner(page, side);
        // Away from the corner, within reach of a side edge: the person's place, flat.
        await dragGrip(page, { x: side === "left" ? 90 : width - 90, y: 100 });
        expect(await stored(page), "moved").toBeDefined();
        expect(await stored(page)).not.toHaveProperty("up");
        await resize(page, 1100, 760);
        expect(await read(page)).toMatchObject({ up: false });
        expect(errors).toEqual([]);
        await page.context().close();
      }
      // A standing bar nudged sideways snaps back: still the start, centred again with the window.
      const { page, errors } = await open({ position: side });
      const grip = await read(page, ".dock .grip");
      await dragGrip(page, { x: grip.x + grip.width / 2 + (side === "left" ? 8 : -8), y: grip.y + grip.height / 2 });
      expect(await stored(page)).toBeUndefined();
      await resize(page, 1100, 900);
      await inTheMiddle(page, side);
      expect(errors).toEqual([]);
    });

    it("lies down for the adding bar alone when only that one does not fit the height", async () => {
      const { page, errors } = await open({ position: side, height: 440 });
      await inTheMiddle(page, side);
      await START_ADDING(page);
      await settled(page);
      await inTheCorner(page, side);
      await END_ADDING(page);
      await settled(page);
      await inTheMiddle(page, side);
      expect(errors).toEqual([]);
    });

    it("opens its menu beside it, towards the page, inside the window", async () => {
      const { page, errors } = await open({ position: side });
      const at = await places(page);
      await page.locator(".dock .handoff").click();
      await settled(page);
      unmoved(await places(page), at, "with the menu open");
      const [bar, menu] = [await read(page), await read(page, ".menu")];
      if (side === "left") expect(menu.x).toBeGreaterThanOrEqual(bar.right);
      else expect(menu.right).toBeLessThanOrEqual(bar.x);
      expect(menu.y).toBeGreaterThanOrEqual(0);
      expect(menu.bottom).toBeLessThanOrEqual(760);
      expect(errors).toEqual([]);
    });

    it("opens the hint, the tip, the list and an add-on's panel beside it, towards the page, inside the window", async () => {
      const { page, errors } = await open({ position: side, stored: { hint: false } });
      const beside = async (selector: string): Promise<void> => {
        await page.locator(selector).waitFor();
        await settled(page);
        const [bar, panel] = [await read(page), await read(page, selector)];
        if (side === "left") expect(panel.x, selector).toBeGreaterThanOrEqual(bar.right);
        else expect(panel.right, selector).toBeLessThanOrEqual(bar.x);
        expect(Math.min(panel.x, panel.y), selector).toBeGreaterThanOrEqual(0);
        expect(panel.right, selector).toBeLessThanOrEqual(1100);
        expect(panel.bottom, selector).toBeLessThanOrEqual(760);
      };
      await beside(".hint");
      await START_ADDING(page);
      await beside(".tip");
      // A note, so that there is a list.
      await page.mouse.move(400, 300);
      await page.mouse.down();
      await page.mouse.move(520, 360, { steps: 8 });
      await page.mouse.up();
      await page.locator(".comment textarea").fill("A note");
      await page.keyboard.press("Control+Enter");
      await page.waitForFunction(() => (window as W).overlay!.state === "drawing");
      await END_ADDING(page);
      await page.locator(".dock .notes-list").click();
      await beside(".list");
      await page.keyboard.press("Escape");
      await page.evaluate(() =>
        (window as W).overlay!.use({
          name: "panel",
          setup: (host: { setButton(button: object): void; openPanel(panel: object): void }) =>
            host.setButton({ icon: "globe", label: "Panel", run: () => host.openPanel({ title: "Panel", content: document.createElement("p") }) }),
        }),
      );
      await settled(page);
      await page.locator('.dock [data-addon="panel"]').click();
      await beside(".stack .panel");
      expect(errors).toEqual([]);
    });

    it("animates nothing when less motion is asked for, and keeps its top all the same", async () => {
      const { page, errors } = await open({ position: side, reducedMotion: true });
      const at = await places(page);
      const running = () => page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getAnimations().length);
      for (const act of [START_ADDING, END_ADDING, (other: Page) => addLive(other, ["AB"])]) {
        await act(page);
        expect(await running()).toBe(0);
        unmoved(await places(page), at, "with less motion");
      }
      await page.locator(".dock .grip").dblclick();
      expect(await running()).toBe(0);
      await inTheMiddle(page, side);
      expect(errors).toEqual([]);
    });

    it("folds to a strip at that side in the middle, after a reload too, and stands there again when shown", async () => {
      const { page, errors } = await open({ position: side });
      await page.locator(".dock .handoff").click();
      await page.locator(".menu").getByText("Minimize to a strip").click();
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await page.waitForFunction(() => (window as W).overlay !== undefined);
        await settled(page);
        const strip = await read(page);
        near(strip.width, 12);
        near(side === "left" ? strip.x : 1100 - strip.right, 0);
        near(strip.y + strip.height / 2, 380);
      }
      await page.locator(".dock .strip").click();
      await settled(page);
      await inTheMiddle(page, side);
      expect(errors).toEqual([]);
    });

    it("grows into an add-on's button that comes late, and into Live's initials, at its lower end only", async () => {
      const { page, errors } = await open({ position: side, slow: true });
      // (All there is before the add-on's button: it goes before Copy for agent, which moves down.)
      const [at, idle] = [await places(page, 7), await read(page)];
      let height = idle.height;
      for (const names of [["AB"], ["AB", "CD", "EF"]]) {
        const frames = await follow(page, () => addLive(page, names));
        for (const [x, y] of frames) {
          near(x!, at[0]![0]!, 0.5, "the grip's x");
          near(y!, at[0]![1]!, 0.5, "the grip's y");
        }
        expect(between(frames.map((frame) => frame[3]!))).toBeGreaterThan(0);
        unmoved(await places(page, 7), at, `with ${names.length} discs`);
        const bar = await read(page);
        expect(bar.height).toBeGreaterThan(height);
        near(bar.width, idle.width, 0.5, "the width");
        height = bar.height;
      }
      // (An add-on with a long text and no icon makes the column no wider.)
      await page.evaluate(() => (window as W).overlay!.use({ name: "wordy", setup: (host: { setButton(button: object): void }) => host.setButton({ label: "A long name", text: "A long name", run() {} }) }));
      await settled(page);
      unmoved(await places(page, 7), at, "with a text add-on");
      near((await read(page)).width, idle.width, 0.5, "the width");
      expect(errors).toEqual([]);
    });

    it("has its top from the idle bar's length, not from the adding bar's: started minimized, and resized while adding", async () => {
      // Folded from the start, then adding before the idle bar was ever seen: the adding bar's length is not kept.
      const folded = await open({ position: side, stored: { min: true } });
      await folded.page.keyboard.press("Alt+Shift+D");
      await folded.page.waitForFunction(() => (window as W).overlay!.state === "drawing");
      await settled(folded.page);
      await END_ADDING(folded.page);
      await settled(folded.page);
      await folded.page.locator(".dock .strip").click();
      await settled(folded.page);
      await inTheMiddle(folded.page, side);
      const top = (await read(folded.page)).y;
      await START_ADDING(folded.page);
      await settled(folded.page);
      near((await read(folded.page)).y, top, 0.5, "the adding bar hangs from the idle one's top");
      expect(folded.errors).toEqual([]);
      // The window's width changes while adding: centred again, for the idle bar.
      const { page, errors } = await open({ position: side });
      const at = await places(page);
      await START_ADDING(page);
      await settled(page);
      await resize(page, 1050, 760);
      await END_ADDING(page);
      await settled(page);
      await inTheMiddle(page, side);
      unmoved(await places(page), side === "left" ? at : at.map(([x, y]) => [x! - 50, y!]), "after Done");
      expect(errors).toEqual([]);
    });

    it("ends cleanly when the browser cancels its growth, and ends a growth that runs before it folds or goes back", async () => {
      const { page, errors } = await open({ position: side });
      const [at, bar] = [await places(page), await read(page)];
      /** Presses + and, while the bar grows, does `then`; what the bar is left with, in the same task. */
      const whileGrowing = (then: "cancel" | "fold" | "home") =>
        page.evaluate((what) => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const dock = root.querySelector<HTMLElement>(".dock")!;
          (root.querySelector(".dock .launcher") as HTMLElement).click();
          const [growth] = dock.getAnimations();
          if (what === "cancel") growth!.cancel();
          if (what === "home") root.querySelector(".dock .grip")!.dispatchEvent(new MouseEvent("dblclick"));
          return { grew: growth !== undefined, running: dock.getAnimations().filter((each) => each === growth).length };
        }, then);
      // (A cancelled animation tells of it a moment later: the bar is then drawn as it is, with nothing held.)
      expect((await whileGrowing("cancel")).grew).toBe(true);
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".dock")!.style.overflow === "");
      expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".dock")!.style.flexWrap)).toBe("");
      await END_ADDING(page);
      await settled(page);
      unmoved(await places(page), at, "after a cancelled growth");
      expect(await whileGrowing("home")).toEqual({ grew: true, running: 0 });
      await END_ADDING(page);
      await settled(page);
      near((await read(page)).height, bar.height, 0.5);
      // Folded while an add-on's button grows it: the strip at once, at its own size.
      const strip = await page.evaluate(async () => {
        const overlay = (window as W).overlay!;
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        (root.querySelector(".dock .handoff") as HTMLElement).click();
        const fold = [...root.querySelectorAll<HTMLElement>(".menu button")].find((button) => button.textContent!.includes("Minimize"))!;
        overlay.use({ name: "late", setup: (host: { setButton(button: object): void }) => host.setButton({ icon: "globe", label: "Late", run() {} }) });
        fold.click();
        const { width, height } = root.querySelector(".dock")!.getBoundingClientRect();
        return [width, height];
      });
      expect(strip).toEqual([12, 44]);
      expect(errors).toEqual([]);
    });

    it("is centred by its styled length when its styles come a frame late, as in WebKit", async () => {
      // (Without page styles the unstyled bar is as wide as the window; with them it is narrower, as a styled bar is.)
      for (const [css, widest] of [
        ["", 1100],
        ["html{max-width:960px;margin:0 auto;padding:16px}", 960],
      ] as const) {
        const { page, errors } = await open({ position: side, late: true, css });
        await page.waitForFunction(() => (window as W).frames_!.length >= 20);
        // (The case: the first frame had the bar unstyled, a block as wide as the page lets it be.)
        const width = (await page.evaluate(() => (window as W).frames_!))[0]![2]!;
        expect(width).toBeGreaterThan(widest - 100);
        expect(width).toBeLessThanOrEqual(widest);
        await inTheMiddle(page, side);
        expect(errors).toEqual([]);
        await page.context().close();
      }
    });

    it("is centred by its styled length when adding starts before its styles are there", async () => {
      const { page, errors } = await open({ mount: { position: side }, late: true, drawing: true });
      expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("drawing");
      await END_ADDING(page);
      await settled(page);
      await inTheMiddle(page, side);
      expect(errors).toEqual([]);
    });

    it("is left alone by a growth that ends after the unmount", async () => {
      const { page, errors } = await open({ mount: { position: side } });
      // (`open` reads the bar at each of the first 20 frames: it has to be there for them.)
      await page.waitForFunction(() => (window as W).frames_!.length >= 20);
      const overflow = await page.evaluate(async () => {
        const dock = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".dock")!;
        dock.querySelector<HTMLElement>(".launcher")!.click();
        if (!dock.getAnimations().length) return "it did not grow";
        (window as unknown as { doodlNotesApi: { unmount(): void } }).doodlNotesApi.unmount();
        for (let frame = 0; frame < 20; frame++) await new Promise(requestAnimationFrame);
        // (Put as it is now by the end of its growth, it would have none.)
        return dock.style.overflow;
      });
      expect(overflow).toBe("hidden");
      expect(errors).toEqual([]);
    });

    it("is centred with the buttons of the add-ons that are there by its first frame", async () => {
      const { page, errors } = await open({ mount: { position: side }, addon: true });
      await inTheMiddle(page, side);
      expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".dock .addon").length)).toBe(1);
      expect(errors).toEqual([]);
    });

    it("is left where the person puts it, and Home, Enter and a double click on the grip bring it back to the middle", async () => {
      for (const how of ["Home", "Enter", "dblclick"] as const) {
        const { page, errors } = await open({ position: side });
        await dragGrip(page, at(24, 100));
        const put = await read(page);
        expect(put).toMatchObject({ up: true });
        near(put.y, 92, 16);
        expect(await stored(page)).toMatchObject({ corner: `top-${side}`, up: true });
        // Not the middle any more: the window's height changes, and it keeps its distance from the top.
        await resize(page, 1100, 900);
        near((await read(page)).y, put.y);
        await page.reload();
        await page.waitForFunction(() => (window as W).overlay !== undefined);
        await settled(page);
        near((await read(page)).y, put.y);
        if (how === "dblclick") await page.locator(".dock .grip").dblclick();
        else {
          await page.locator(".dock .grip").focus();
          await page.keyboard.press(how);
        }
        await settled(page);
        await inTheMiddle(page, side);
        expect(await stored(page)).toBeUndefined();
        expect(errors, how).toEqual([]);
        await page.context().close();
      }
    });

    it("moves from the middle with the arrow keys, and lies flat when they take it away from the edge", async () => {
      const { page, errors } = await open({ position: side });
      const before = await read(page);
      await page.locator(".dock .grip").focus();
      await page.keyboard.press("ArrowUp");
      await settled(page);
      near((await read(page)).y, before.y - 16);
      expect(await stored(page)).toMatchObject({ up: true });
      for (let i = 0; i < 4; i++) await page.keyboard.press(`Shift+Arrow${other === "left" ? "Left" : "Right"}`);
      await settled(page);
      expect(await read(page)).toMatchObject({ up: false });
      expect(await stored(page)).not.toHaveProperty("up");
      expect(errors).toEqual([]);
    });

    it("keeps a bar the person laid flat in the bottom corner there: that is their place, not the start", async () => {
      const { page, errors } = await open({ position: side });
      const grip = await read(page, ".dock .grip");
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      // Far from both edges it lies flat; then it is let go near the corner, which pulls it in. (Not all the way there: on
      // the left the grip would come within 70 px of the edge, and the bar would stand up.)
      await page.mouse.move(550, 400, { steps: 20 });
      const flat = await read(page);
      expect(flat).toMatchObject({ up: false });
      const x = side === "left" ? 62 : 1100 - 62 - flat.width;
      await page.mouse.move(550 + (x - flat.x), 400 + (760 - 40 - flat.height - flat.y), { steps: 20 });
      await page.mouse.up();
      await settled(page);
      await inTheCorner(page, side);
      expect(await stored(page)).toEqual({ corner: `bottom-${side}`, dx: 16, dy: 16 });
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      await settled(page);
      await inTheCorner(page, side);
      expect(errors).toEqual([]);
    });

    it("keeps a standing bar the person put at the bottom of its side there, though the start has the same offsets", async () => {
      const { page, errors } = await open({ position: side });
      await dragGrip(page, at(24, 740));
      const put = await read(page);
      expect(put).toMatchObject({ up: true });
      near(760 - put.bottom, 16);
      expect(await stored(page)).toEqual({ corner: `bottom-${side}`, dx: 16, dy: 16, up: true });
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      await settled(page);
      near(760 - (await read(page)).bottom, 16);
      expect(errors).toEqual([]);
    });

    it("gives way to a place stored before, and the way back to the start place leads here", async () => {
      const { page, errors } = await open({ position: side, stored: { dock: { corner: `top-${other}`, dx: 16, dy: 16 } } });
      const bar = await read(page);
      expect(bar).toMatchObject({ up: false });
      near(bar.y, 16);
      near(other === "left" ? bar.x : 1100 - bar.right, 16);
      await page.locator(".dock .grip").dblclick();
      await settled(page);
      await inTheMiddle(page, side);
      expect(await stored(page)).toBeUndefined();
      expect(errors).toEqual([]);
    });

    it("is the same with the `position` option, and on a right-to-left page", async () => {
      const { page, errors } = await open({ mount: { position: side } });
      await inTheMiddle(page, side);
      await page.evaluate(() => (document.documentElement.dir = "rtl"));
      await resize(page, 1100, 800);
      await inTheMiddle(page, side);
      expect(errors).toEqual([]);
    });
  });
}

/**
 * Presses a button of the bar, and lists the buttons that are not wholly in the bar at once and at each frame while it
 * grows or shrinks (each as its name and the frame).
 */
const outsideWhilePressing = (page: Page, selector: string) =>
  page.evaluate(async (s) => {
    const root = document.querySelector("doodl-notes")!.shadowRoot!;
    const dock = root.querySelector(".dock")!;
    const out: string[] = [];
    const look = (frame: number): void => {
      const d = dock.getBoundingClientRect();
      for (const button of dock.querySelectorAll<HTMLElement>(".group:not([hidden]) button")) {
        const r = button.getBoundingClientRect();
        if (r.width && (r.left < d.left - 0.5 || r.right > d.right + 0.5 || r.top < d.top - 0.5 || r.bottom > d.bottom + 0.5)) out.push(`${button.ariaLabel ?? button.textContent} at frame ${frame}`);
      }
    };
    (root.querySelector(s) as HTMLElement).click();
    look(0);
    for (let frame = 1; frame < 30; frame++) {
      await new Promise(requestAnimationFrame);
      look(frame);
    }
    return out;
  }, selector);

describe("a lying bar in a narrow window, where the adding bar wraps into rows", () => {
  for (const width of [320, 375, 390]) {
    for (const live of [false, true]) {
      it(`has every button in it while it grows and shrinks, ${width} px wide, in every corner and from both sides${live ? ", with Live's button" : ""}`, async () => {
        for (const position of ["bottom-right", "bottom-left", "top-right", "top-left", "left", "right"]) {
          const { page, errors } = await open({ position, width, height: 700 });
          if (live) await addLive(page, ["AB", "CD"]);
          await settled(page);
          for (const press of [".dock .launcher", ".dock .done"]) {
            expect(await outsideWhilePressing(page, press), `${position}, ${press}`).toEqual([]);
            await settled(page);
            const [bar, what] = [await read(page), `${position}, after ${press}`];
            expect(bar.up, what).toBe(false);
            expect(bar.x, what).toBeGreaterThanOrEqual(8);
            expect(bar.right, what).toBeLessThanOrEqual(width - 8);
            expect(bar.y, what).toBeGreaterThanOrEqual(8);
            expect(bar.bottom, what).toBeLessThanOrEqual(700 - 8);
          }
          expect(errors, position).toEqual([]);
          await page.context().close();
        }
      });
    }
  }
});

describe("a value of `data-position` that is not a corner or a side", () => {
  it("is the bottom right corner, the bar flat", async () => {
    for (const position of ["middle", "center-left", "bottom-middle"]) {
      const { page, errors } = await open({ position });
      await inTheCorner(page, "right");
      expect(errors).toEqual([]);
      await page.context().close();
    }
  });
});
