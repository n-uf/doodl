/**
 * The dock's side starts (`data-position="left"` or `"right"`, the `position` option), in real Chromium with real input:
 * the bar stands at that edge from the first frame, in the middle of the window's height, and stays in the middle through
 * a change of the height or of the bar until the person moves it; in a low or narrow window it lies in that side's bottom
 * corner; a place the person chose wins, and "back to the start place" brings it here. See `vitest.e2e.config.ts`.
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
}

async function open({ position, width = 1100, height = 760, stored = {}, mount }: Options = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  contexts.push(context);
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
    await page.evaluate((options) => ((window as unknown as { overlay: unknown }).overlay = (window as unknown as { doodlNotesApi: { mount(o: object): unknown } }).doodlNotesApi.mount(options)), mount);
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

/** The bar's middle and height at each frame while `act` runs. */
async function follow(page: Page, act: () => Promise<void>): Promise<number[][]> {
  await page.evaluate(() => {
    const dock = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!;
    const seen: number[][] = ((window as W).frames_ = []);
    const record = (): void => {
      const r = dock.getBoundingClientRect();
      seen.push([r.y + r.height / 2, r.height]);
      if (seen.length < 40) requestAnimationFrame(record);
    };
    record();
  });
  await act();
  await page.waitForFunction(() => (window as W).frames_!.length >= 40);
  await settled(page);
  return page.evaluate(() => (window as W).frames_!);
}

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

    it("stays in the middle while the adding bar grows out of the idle one and back", async () => {
      const { page, errors } = await open({ position: side });
      const idle = (await read(page)).height;
      for (const act of [START_ADDING, END_ADDING]) {
        const frames = await follow(page, () => act(page));
        for (const [middle] of frames) near(middle!, 380, 1, "the middle, while it grows");
        // (It did grow or shrink: there are heights between the two.)
        expect(new Set(frames.map(([, height]) => Math.round(height!))).size).toBeGreaterThan(2);
        await inTheMiddle(page, side);
      }
      near((await read(page)).height, idle, 0.5);
      expect(await stored(page)).toBeUndefined();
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
      }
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
      await page.locator(".dock .handoff").click();
      await settled(page);
      const [bar, menu] = [await read(page), await read(page, ".menu")];
      if (side === "left") expect(menu.x).toBeGreaterThanOrEqual(bar.right);
      else expect(menu.right).toBeLessThanOrEqual(bar.x);
      expect(menu.y).toBeGreaterThanOrEqual(0);
      expect(menu.bottom).toBeLessThanOrEqual(760);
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

    it("takes an add-on's button and stays in the middle", async () => {
      const { page, errors } = await open({ position: side });
      const before = (await read(page)).height;
      await page.evaluate(() =>
        (window as W).overlay!.use({
          name: "live",
          setup: (host: { setButton(button: object): void }) => host.setButton({ label: "Who is here", discs: [{ text: "AB", color: "#b00" }, { text: "CD", color: "#06c" }], on: true, run() {} }),
        }),
      );
      await settled(page);
      expect((await read(page)).height).toBeGreaterThan(before);
      await inTheMiddle(page, side);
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

describe("a value of `data-position` that is not a corner or a side", () => {
  it("is the bottom right corner, the bar flat", async () => {
    for (const position of ["middle", "center-left", "bottom-middle"]) {
      const { page, errors } = await open({ position });
      await inTheCorner(page, "right");
      expect(errors).toEqual([]);
    }
  });
});
