/**
 * Smoke test of the demo, in real Chromium with real mouse and keyboard input: it builds `dist`, serves it under
 * `/demo/` (a plain static server, as the site does) and checks that the page works from there.
 * No live session is started, and any request to another origin (the relays included) is refused and fails the test.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemo } from "../../scripts/serve.mjs";

interface Overlay {
  host?: HTMLElement;
  state: string;
  getDocument(): { notes: Array<Record<string, unknown>> };
}
declare global {
  interface Window {
    doodlNotes?: Overlay;
    __shift?: number;
    __shiftAll?: number;
  }
}

let demo: { url: string; requests: string[]; close(): Promise<void> };
let browser: Browser;

beforeAll(async () => {
  demo = await startDemo({ base: "/demo/" });
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
});

afterAll(async () => {
  await browser?.close();
  await demo?.close();
});

const contexts: BrowserContext[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
});

/**
 * Sums the layout shifts from the first paint on, in two counts: the page's own elements (`__shift`), and all of them
 * (`__shiftAll`). The overlay's dock is a fixed bar in a shadow root that gets wider as the add-ons put their buttons
 * in and as notes appear; the browser counts that as a (tiny) shift, but no content of the page moves.
 */
const COUNT_SHIFTS = () => {
  window.__shift = 0;
  window.__shiftAll = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as unknown as Array<{ value: number; hadRecentInput: boolean; sources: Array<{ node: Node | null }> }>) {
      if (entry.hadRecentInput) continue;
      window.__shiftAll = (window.__shiftAll ?? 0) + entry.value;
      if (entry.sources.some((source) => source.node)) window.__shift = (window.__shift ?? 0) + entry.value;
    }
  }).observe({ type: "layout-shift", buffered: true });
};

async function open(
  size = { width: 1440, height: 900 },
  device: { isMobile?: boolean; hasTouch?: boolean } = {},
): Promise<{ page: Page; errors: string[]; foreign: string[]; urls: string[] }> {
  const context = await browser.newContext({ viewport: size, ...device });
  contexts.push(context);
  const origin = new URL(demo.url).origin;
  const foreign: string[] = [];
  const urls: string[] = [];
  // Only the demo's own server: anything else is refused, and recorded.
  await context.route(
    (url) => url.origin !== origin,
    (route) => {
      foreign.push(route.request().url());
      return route.abort();
    },
  );
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("request", (request) => urls.push(request.url()));
  await page.addInitScript(COUNT_SHIFTS);
  await page.goto(demo.url);
  await page.waitForFunction(() => window.doodlNotes?.host?.isConnected === true);
  return { page, errors, foreign, urls };
}

const noteCount = (page: Page) => page.evaluate(() => window.doodlNotes!.getDocument().notes.length);
const waitState = (page: Page, state: string) => page.waitForFunction((want) => window.doodlNotes?.state === want, state);

describe("the demo server", () => {
  it("answers a bad percent escape with 400 and goes on serving", async () => {
    expect((await fetch(`${demo.url}%E0%A4%A`)).status).toBe(400);
    expect((await fetch(`${demo.url}no-such-file`)).status).toBe(404);
    expect((await fetch(demo.url)).status).toBe(200);
  });
});

describe("the demo page", () => {
  it("is static HTML with the site's marker, one h1, relative paths, and the right words", async () => {
    const html = await readFile(join(import.meta.dirname, "../../dist/index.html"), "utf8");
    expect(html.match(/<!-- site-head -->/g)).toHaveLength(1);
    expect(html.match(/<!-- site-home -->/g)).toHaveLength(1);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).not.toMatch(/open[- ]source/i);
    expect(html).not.toMatch(/<link[^>]+rel="(canonical|icon)"|<meta[^>]+name="robots"|property="og:/i);
    // Every address is relative: no leading slash, no scheme, no `//`.
    const addresses = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map((m) => m[1]!);
    expect(addresses.length).toBeGreaterThan(4);
    for (const address of addresses) expect(address, address).toMatch(/^(\.\/|#)/);
    // The strip's three texts are in the HTML, readable without a script.
    expect(html).toContain("How to try it");
    expect(html).toContain("public Nostr relays");
    expect(html).toContain("Drawing needs a mouse or trackpad");
    // Title and description are within the limits the site asks for.
    const title = /<title>(.*?)<\/title>/.exec(html)![1]!;
    const description = /name="description" content="(.*?)"/.exec(html)![1]!;
    expect(title.startsWith("Try doodl-notes")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(60);
    expect(description.length).toBeGreaterThanOrEqual(120);
    expect(description.length).toBeLessThanOrEqual(155);
  });

  it("mounts the overlay, with Live and Use on another site in the dock, and contacts nothing outside", async () => {
    const { page, errors, foreign, urls } = await open();
    expect(await page.evaluate(() => window.doodlNotes?.host?.isConnected)).toBe(true);
    // The Live button (the word "Live" on it; its accessible name says what it does).
    const live = page.getByRole("button", { name: /together, live/ });
    await live.waitFor();
    expect(await live.count()).toBe(1);
    expect((await live.textContent())?.trim()).toBe("Live");
    // "Use on another site" is in the dock (its name is its tooltip and accessible name).
    expect(await page.getByRole("button", { name: /Use on another site/ }).count()).toBe(1);
    // The overlay's script, the add-ons and the page's own files, all from the demo's folder; the code that connects
    // to the relays (a chunk of doodl-notes-live.js) is not even fetched until someone starts a session.
    const base = new URL(demo.url);
    expect(urls.every((url) => url.startsWith(base.origin + "/demo/"))).toBe(true);
    expect(urls.some((url) => /\/doodl-notes-room-/.test(url))).toBe(false);
    expect(foreign).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("adds a note by drawing", async () => {
    const { page, errors, foreign } = await open();
    const target = page.locator(".hero .cta-row .button").first();
    await target.scrollIntoViewIfNeeded();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    const box = (await target.boundingBox())!;
    const [cx, cy, rx, ry] = [box.x + box.width / 2, box.y + box.height / 2, box.width / 2 + 14, box.height / 2 + 14];
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) await page.mouse.move(cx + rx * Math.cos((i / 40) * Math.PI * 2), cy + ry * Math.sin((i / 40) * Math.PI * 2));
    await page.mouse.up();
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("Make this stand out");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await noteCount(page)).toBe(1);
    expect(foreign).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("loads four example notes, and loading them again changes nothing", async () => {
    const { page, errors, foreign } = await open();
    const load = page.getByRole("button", { name: "Load example notes" });
    expect(await load.isEnabled()).toBe(true);
    await load.click();
    await page.waitForFunction(() => window.doodlNotes!.getDocument().notes.length === 4);
    expect(await page.locator("[data-status]").textContent()).toBe("Imported 4 notes.");
    await load.click();
    await page.waitForFunction(() => document.querySelector("[data-status]")?.textContent === "Nothing new to import.");
    expect(await noteCount(page)).toBe(4);
    // Each kind is there, and the page is not wider or taller for them.
    const kinds = await page.evaluate(() => window.doodlNotes!.getDocument().notes.map((note) => note.kind));
    expect(kinds.sort()).toEqual(["drawing", "drawing", "drawing", "highlight"]);
    expect(foreign).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("shifts nothing when the dock mounts or the example notes load, and the strip can be dismissed", async () => {
    const { page } = await open();
    const top = () => page.locator("h1").evaluate((h1) => h1.getBoundingClientRect().top + scrollY);
    const before = await top();
    await page.getByRole("button", { name: "Load example notes" }).click();
    await page.waitForFunction(() => window.doodlNotes!.getDocument().notes.length === 4);
    await page.waitForTimeout(300);
    expect(await top()).toBe(before);
    expect(await page.evaluate(() => window.__shift)).toBe(0);
    expect(await page.evaluate(() => window.__shiftAll)).toBeLessThan(0.02);
    await page.getByRole("button", { name: "Dismiss these instructions" }).click();
    expect(await page.locator("[data-strip]").isHidden()).toBe(true);
  });

  it("says that drawing needs a mouse on a touch device, keeps the instructions for a mouse in a narrow window, and reads at 375 px without sideways scrolling", async () => {
    const touch = await open({ width: 375, height: 812 }, { isMobile: true, hasTouch: true });
    expect(await touch.page.locator(".touch-line").isVisible()).toBe(true);
    expect(await touch.page.locator(".desk-line").isVisible()).toBe(false);
    expect(await touch.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // A mouse or trackpad in a narrow window: the desktop instructions stay.
    const narrow = await open({ width: 375, height: 812 });
    expect(await narrow.page.locator(".touch-line").isVisible()).toBe(false);
    expect(await narrow.page.locator(".desk-line").isVisible()).toBe(true);
    expect(await narrow.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const wide = await open();
    expect(await wide.page.locator(".touch-line").isVisible()).toBe(false);
    expect(await wide.page.locator(".desk-line").isVisible()).toBe(true);
  });
});
