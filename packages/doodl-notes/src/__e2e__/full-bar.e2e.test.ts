/**
 * The idle bar shows all of its controls from the start, in real Chromium with real input: with no notes, one and twelve
 * the same buttons stand in the same place to half a pixel (flat, standing, on a phone's width, folded to a strip); what
 * needs a note is greyed until there is one, can be reached, says why, and does nothing; a narrow bar keeps to one row
 * and its menu has the rest. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createNotesDocument, serializeNotes } from "../format";
import type { Note } from "../format";

interface Handle {
  state: string;
  getDocument(): { notes: Array<{ comment: string }> };
  importNotes(text: string): { ok: boolean; added: number };
  use(addon: { name: string; setup(host: { setButton(button: object): void }): void }): void;
}
type W = Window & { overlay?: Handle; __ran?: string[] };

let tryout: { url: string; close(): Promise<void> };
let browser: Browser;
const contexts: BrowserContext[] = [];

beforeAll(async () => {
  const mod = (await import(new URL("../../scripts/try.mjs", import.meta.url).href)) as { startTry(): Promise<typeof tryout> };
  tryout = await mod.startTry();
  browser = await chromium.launch({ executablePath: process.env.DOODL_CHROMIUM });
});
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
});
afterAll(async () => {
  await browser?.close();
  await tryout?.close();
});

const STANDING = { corner: "bottom-right", dx: 16, dy: 16, up: true };

/** The page with two add-ons' buttons in the bar, as the demo has them. */
async function open(options: BrowserContextOptions, settings: object = {}): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext(options);
  contexts.push(context);
  await context.addInitScript((stored) => localStorage.setItem("doodl-notes:settings", stored), JSON.stringify({ hint: true, ...settings }));
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto(tryout.url);
  await page.waitForFunction(() => (window as W).overlay !== undefined);
  await page.evaluate(() => {
    const w = window as W;
    w.__ran = [];
    for (const button of [{ label: "Use on another site", icon: "globe" }, { label: "Work on these notes together, live", text: "Live" }]) {
      w.overlay!.use({ name: button.text ?? "anywhere", setup: (host) => host.setButton({ ...button, run: () => w.__ran!.push(button.label) }) });
    }
  });
  await settled(page);
  return { page, errors };
}

/** The bar has its size (its width change has run) and what sits by it was put again. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getAnimations({ subtree: true }).length === 0);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

/** A file of `count` notes, the first ones the same in every file. */
function fileOf(count: number): string {
  const notes = Array.from({ length: count }, (_, at) => ({
    id: `note-${at}`,
    kind: "drawing",
    comment: `Remark ${at + 1}`,
    createdAt: "2026-12-04T10:00:00.000Z",
    viewport: { width: 1440, height: 900, dpr: 1, scrollY: 0 },
    target: { selectors: [{ type: "CssSelector", value: "header.site" }], fingerprint: "t:000000", box: { x: 0, y: 0, width: 1440, height: 100 }, element: { tag: "header" } },
    shapes: [{ id: `shape-${at}`, type: "rect", x: 10 + at * 5, y: 10, width: 40, height: 30, style: { fill: "none", stroke: "#e5484d", strokeWidth: 3, strokeOpacity: 1, blendMode: "normal" } }],
  }));
  return serializeNotes({ ...createNotesDocument({ url: "https://example.com/", exportedAt: "2026-12-04T10:00:00.000Z" }), notes: notes as unknown as Note[] });
}

/** Bring the page to `count` notes. */
async function have(page: Page, count: number): Promise<void> {
  expect(await page.evaluate((text) => (window as W).overlay!.importNotes(text), fileOf(count))).toMatchObject({ ok: true });
  await page.waitForFunction((want) => (window as W).overlay!.getDocument().notes.length === want, count);
  await settled(page);
}

type Box = [x: number, y: number, width: number, height: number];
/** The bar, its grip and every control shown in it, in order: name and box. */
const boxes = (page: Page): Promise<Array<[string, Box]>> =>
  page.evaluate(() => {
    const bar = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".dock")!;
    return [bar, ...bar.querySelectorAll<HTMLElement>(".grip, button")]
      .filter((element) => element.getBoundingClientRect().width > 0)
      .map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const name = element === bar ? "bar" : element.classList.contains("grip") ? "grip" : (element.dataset.addon ?? element.className.replace(/^(quiet|primary) /, ""));
        return [name, [x, y, width, height]];
      });
  });

function same(now: Array<[string, Box]>, before: Array<[string, Box]>, when: string): void {
  expect(now.map(([name]) => name), when).toEqual(before.map(([name]) => name));
  now.forEach(([name, box], at) => box.forEach((value, side) => expect(Math.abs(value - before[at]![1][side]!), `${name}, ${["x", "y", "width", "height"][side]}, ${when}`).toBeLessThanOrEqual(0.5)));
}

const WIDE = ["bar", "grip", "launcher", "undo", "redo", "notes-list", "show-text", "share", "handoff", "anywhere", "Live", "copy"];
const NARROW = ["bar", "grip", "launcher", "notes-list", "show-text", "handoff", "copy"];

describe("every control keeps its place with no notes, one and twelve", () => {
  for (const [form, options, settings, controls] of [
    ["flat", { viewport: { width: 1440, height: 900 } }, {}, WIDE],
    ["flat, in the dark", { viewport: { width: 1440, height: 900 }, colorScheme: "dark" }, {}, WIDE],
    ["flat, at the left", { viewport: { width: 1440, height: 900 } }, { dock: { corner: "top-left", dx: 16, dy: 16 } }, WIDE],
    ["standing", { viewport: { width: 1440, height: 900 } }, { dock: STANDING }, WIDE],
    ["600 px wide", { viewport: { width: 600, height: 800 } }, {}, WIDE],
    ["390 px wide", { viewport: { width: 390, height: 844 } }, {}, NARROW],
    ["320 px wide", { viewport: { width: 320, height: 568 } }, {}, NARROW],
    ["390 px wide, touch only", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, {}, NARROW],
    ["folded to a strip", { viewport: { width: 1440, height: 900 } }, { min: true }, ["bar", "strip"]],
  ] as const) {
    it(form, async () => {
      const { page, errors } = await open(options, settings);
      const empty = await boxes(page);
      expect(empty.map(([name]) => name.replace(/^quiet /, ""))).toEqual(controls);
      const bar = empty[0]![1];
      if (form !== "standing") expect(bar[3], "one row").toBe(44);
      expect(bar[0]).toBeGreaterThanOrEqual(0);
      expect(bar[0] + bar[2]).toBeLessThanOrEqual(options.viewport.width);
      for (const count of [1, 12]) {
        await have(page, count);
        same(await boxes(page), empty, `with ${count}`);
      }
      if (form !== "folded to a strip") {
        // The last ones go: the bar of the start again.
        await page.locator(".dock .handoff").click();
        await page.locator(".menu .delete-all").click();
        await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.length === 0);
        await settled(page);
        same(await boxes(page), empty, "with none left");
      }
      expect(errors).toEqual([]);
    });
  }
});

const OFF = [
  [".notes-list", "Notes on this page: no notes yet"],
  [".show-text", "Show note text: no notes yet"],
  [".share", "Copy share link: no notes of your own yet"],
  [".copy", "Copy for agent: no notes of your own yet"],
] as const;

describe("a control that needs a note", () => {
  it("is off until there is one: greyed like Undo and Redo, reached with Tab, and named for what it waits for", async () => {
    const { page, errors } = await open({ viewport: { width: 1440, height: 900 } });
    const seen = (selector: string) =>
      page.locator(`.dock .idle ${selector}, .dock .addons ${selector}`).evaluate((button) => {
        const { opacity, color, backgroundColor, cursor } = getComputedStyle(button);
        return { off: button.getAttribute("aria-disabled"), look: [opacity, color, backgroundColor, cursor] };
      });
    const undo = await seen(".undo");
    expect(undo.off).toBe("true");
    for (const [selector, says] of OFF) {
      const button = page.locator(`.dock ${selector}`);
      expect(await seen(selector), selector).toEqual(undo);
      expect([await button.getAttribute("aria-label"), await button.getAttribute("title")]).toEqual([says, says]);
      expect(await button.evaluate((element) => (element as HTMLButtonElement).disabled)).toBe(false);
    }
    // The add-ons' buttons and the menu need none.
    for (const selector of [".handoff", ".launcher", "[data-addon=anywhere]", "[data-addon=Live]"]) expect(await page.locator(`.dock ${selector}`).getAttribute("aria-disabled"), selector).toBeNull();

    await page.locator(".dock .launcher").focus();
    const stops: Array<string | null> = [];
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press("Tab");
      stops.push(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.getAttribute("aria-label") ?? null));
    }
    expect(stops).toEqual(["Undo", "Redo", OFF[0][1], OFF[1][1], OFF[2][1], "More", "Use on another site", "Work on these notes together, live", OFF[3][1]]);

    await have(page, 1);
    for (const [selector, says] of OFF) {
      const button = page.locator(`.dock ${selector}`);
      expect(await button.getAttribute("aria-disabled"), selector).toBe("false");
      expect(await button.getAttribute("title")).toBe(says.replace(/:.*/, ""));
      expect(await button.getAttribute("aria-label")).toBe(selector === ".notes-list" ? "1 note" : says.replace(/:.*/, ""));
      expect((await seen(selector)).look[0]).toBe("1");
    }
    expect(errors).toEqual([]);
  });

  it("does nothing when it is pressed but say so above the bar, and moves nothing", async () => {
    const { page, errors } = await open({ viewport: { width: 1440, height: 900 } });
    const before = await boxes(page);
    for (const [selector, says] of OFF) {
      // (Playwright waits for a control that is off to come on: it is pressed all the same.)
      await page.locator(`.dock ${selector}`).click({ force: true });
      expect(await page.locator(".tip").textContent()).toBe(says);
      expect(await page.locator(".tip").isVisible()).toBe(true);
      same(await boxes(page), before, `after ${selector}`);
    }
    await page.locator(".dock .show-text").focus();
    await page.keyboard.press("Enter");
    expect(await page.locator(".tip").textContent()).toBe(OFF[1][1]);
    expect(await page.locator(".dock .show-text").getAttribute("aria-pressed")).toBe("false");
    expect(await page.locator(".list, .menu, .toast:visible").count()).toBe(0);
    expect(await page.locator(".dock .copy").getAttribute("data-copied")).toBeNull();
    expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("idle");
    // The words go by themselves.
    await expect.poll(() => page.locator(".tip").isVisible(), { timeout: 8000 }).toBe(false);
    expect(errors).toEqual([]);
  });

  it("fades between off and on, and not when reduced motion is asked for", async () => {
    for (const [reducedMotion, seconds] of [["no-preference", "0.15s"], ["reduce", "0s"]] as const) {
      const { page } = await open({ viewport: { width: 1440, height: 900 }, reducedMotion });
      expect(await page.locator(".dock .show-text").evaluate((button) => getComputedStyle(button).transitionDuration), reducedMotion).toBe(seconds);
    }
  });
});

it("in a narrow window the menu begins with what the bar has no room for, and each does its work from there", async () => {
  const { page, errors } = await open({ viewport: { width: 390, height: 844 } });
  const fromBar = () => page.locator(".menu .from-bar");
  const names = async () => (await fromBar().allTextContents()).map((text) => text.trim());
  const menu = () => page.locator(".dock .handoff").click();

  await menu();
  expect(await names()).toEqual(["Undo", "Redo", "Copy share link: no notes of your own yet", "Use on another site", "Work on these notes together, live"]);
  expect(await fromBar().evaluateAll((items) => items.map((item) => item.getAttribute("aria-disabled")))).toEqual(["true", "true", "true", null, null]);
  await fromBar().nth(4).click();
  expect(await page.evaluate(() => (window as W).__ran)).toEqual(["Work on these notes together, live"]);
  expect(await page.locator(".menu").count()).toBe(0);

  // A note drawn: Undo has a step to take back, and share is the menu's own item.
  await page.keyboard.press("Alt+Shift+D");
  await page.locator('.dock [data-tool="rect"]').click();
  await page.mouse.move(60, 220);
  await page.mouse.down();
  await page.mouse.move(220, 320, { steps: 8 });
  await page.mouse.up();
  await page.locator(".comment textarea").fill("Narrow");
  await page.keyboard.press("Control+Enter");
  await page.waitForFunction(() => (window as W).overlay!.state === "drawing");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => (window as W).overlay!.state === "idle");
  const count = () => page.evaluate(() => (window as W).overlay!.getDocument().notes.length);
  expect(await count()).toBe(1);
  await menu();
  expect(await names()).toEqual(["Undo: add note 1", "Redo", "Use on another site", "Work on these notes together, live"]);
  expect(await page.locator(".menu .item", { hasText: "Copy share link" }).count()).toBe(1);
  await fromBar().first().click();
  await expect.poll(count).toBe(0);
  await menu();
  expect((await names())[1]).toBe("Redo: add note 1");
  await fromBar().nth(1).click();
  await expect.poll(count).toBe(1);

  // Where the bar has room the menu repeats nothing.
  await page.setViewportSize({ width: 900, height: 844 });
  await menu();
  expect(await fromBar().count()).toBe(0);
  expect(errors).toEqual([]);
});
