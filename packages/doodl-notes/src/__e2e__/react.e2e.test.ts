/**
 * The React entry (`@n-uf/doodl-notes/react`) in a small Vite app (dev server, StrictMode, the package as tsup ships
 * it) and a small Next app (`next dev`, App Router, the component rendered by a server layout):
 * - the overlay mounts, once, and a note is drawn with the real mouse;
 * - the effect's cleanup works while the overlay is still loading (the chunk is held back, so it really is);
 * - 100 mount and unmount cycles leave no listeners, timers, observers or elements behind;
 * - a share link's fragment stays off the address in Next, also after `router.refresh()`;
 * - a `next build` (production, default settings) holds no overlay code.
 * The production build of the Vite app is checked in `__tests__/react-production.test.ts`.
 * See `vitest.e2e.config.ts` for how to run it. (`next dev` and `next build` are the heavy part: about 0.8 GB.)
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { INSTALL_LEAK_COUNTERS, readLeaks } from "./leaks";

interface Started {
  url: string;
  close(): Promise<void>;
}

declare global {
  interface Window {
    __notes?: { notes: unknown[] };
    __mounts?: number;
    next?: { router: { refresh(): void } };
  }
}

const VITE_PORT = 5340;
const NEXT_PORT = 5341;

let apps: {
  startVite(o: { port: number }): Promise<Started>;
  startNext(o: { port: number }): Promise<Started>;
  buildNextProduction(): Promise<{ files: { path: string; text: string }[]; log: string }>;
  OVERLAY_MARKERS: string[];
  REACT_ENTRY_DIR: string;
};
let browser: Browser;
let vite: Started | undefined;
let next: Started | undefined;

beforeAll(async () => {
  apps = await import(new URL("../../scripts/react-apps.mjs", import.meta.url).href);
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
});

afterAll(async () => {
  await browser?.close();
  await Promise.all([vite?.close(), next?.close()]);
});

const getVite = async () => {
  if (vite) return vite;
  vite = await apps.startVite({ port: VITE_PORT });
  // Vite pre-bundles the app's dependencies when it first sees them, and reloads the page once when it has: do that
  // now, so no test meets the reload.
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(vite.url);
  await page.locator("doodl-notes").waitFor({ state: "attached", timeout: 60_000 });
  await page.waitForTimeout(500);
  await context.close();
  return vite;
};
const getNext = async () => (next ??= await apps.startNext({ port: NEXT_PORT }));

const contexts: BrowserContext[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
});

/**
 * Counts the overlays really mounted: every host element (`<doodl-notes>`) that gets a shadow root. (`mount()` makes
 * the host and its root only when it puts a new overlay on the page; when one is there already it returns that one.)
 */
const COUNT_MOUNTS = () => {
  window.__mounts = 0;
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    if (this.localName === "doodl-notes") window.__mounts = (window.__mounts ?? 0) + 1;
    return attach.call(this, init);
  };
};

interface Open {
  /**
   * Hold the overlay's module back for this many ms (what the wrapper's `import("./index.mjs")` loads: Vite's dev
   * server pre-bundles it as `deps/doodl-notes-dist-<hash>.js`), as a slow network would.
   */
  delayOverlayMs?: number;
}

async function open(url: string, { delayOverlayMs }: Open = {}): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  contexts.push(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.addInitScript(INSTALL_LEAK_COUNTERS);
  await page.addInitScript(COUNT_MOUNTS);
  if (delayOverlayMs) {
    await page.route(/deps\/doodl-notes-dist-[A-Z0-9]+\.js/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, delayOverlayMs));
      await route.continue();
    });
  }
  await page.goto(url);
  return { page, errors };
}

const mounts = (page: Page) => page.evaluate(() => window.__mounts);
const hosts = (page: Page) => page.evaluate(() => document.getElementsByTagName("doodl-notes").length);

/** Draw a loop around the button with the real mouse, and save it with a comment. */
async function drawNote(page: Page, comment: string): Promise<void> {
  await page.locator("doodl-notes").waitFor({ state: "attached" });
  await page.keyboard.press("Alt+Shift+D");
  await page.locator('button[data-action="done"]').waitFor();
  const box = (await page.locator('[data-testid="cta"]').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const rx = box.width / 2 + 14;
  const ry = box.height / 2 + 14;
  await page.mouse.move(cx + rx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) {
    const angle = (i / 40) * Math.PI * 2;
    await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
  }
  await page.mouse.up();
  await page.locator('button[data-action="done"]').click();
  await page.locator(".comment textarea").fill(comment);
  await page.locator('.comment button[type="submit"]').click();
  await page.locator(".note canvas").first().waitFor({ state: "attached" });
}

describe("a Vite app (the package as tsup ships it)", () => {
  it("mounts <DoodlNotes /> once under StrictMode, with the overlay still loading, and draws a note", async () => {
    const app = await getVite();
    // StrictMode runs the effect, its cleanup and the effect again before the overlay's module has arrived.
    const { page, errors } = await open(app.url, { delayOverlayMs: 700 });
    await page.waitForTimeout(300);
    expect(await hosts(page)).toBe(0);
    await page.locator("doodl-notes").waitFor({ state: "attached" });
    await page.waitForTimeout(300);
    // One overlay really mounted. (This checks what StrictMode must not break; it would hold without the `cancelled`
    // flag too, because a second `mount()` returns the overlay that is there. The flag has its own tests below.)
    expect(await mounts(page)).toBe(1);
    expect(await hosts(page)).toBe(1);
    await drawNote(page, "Make this stand out");
    expect(await page.evaluate(() => window.__notes?.notes.length)).toBe(1);
    expect(await page.locator(".note").count()).toBe(1);
    expect(errors).toEqual([]);
  }, 120_000);

  it("the effect's cleanup runs while the overlay is loading: a component removed before then mounts nothing", async () => {
    const app = await getVite();
    const { page, errors } = await open(app.url, { delayOverlayMs: 800 });
    await page.locator("#toggle").waitFor();
    // The overlay's module is still on its way: take the component away.
    await page.locator("#toggle").click();
    expect(await hosts(page)).toBe(0);
    await page.waitForTimeout(1600);
    // It arrived, and mounted nothing: the `cancelled` flag held it back.
    expect(await mounts(page)).toBe(0);
    expect(await hosts(page)).toBe(0);
    // Put back, it mounts, once.
    await page.locator("#toggle").click();
    await page.locator("doodl-notes").waitFor({ state: "attached" });
    expect(await mounts(page)).toBe(1);
    expect(errors).toEqual([]);
  }, 120_000);

  it("takes the overlay off and puts it back with the component, and 100 cycles leave nothing behind", async () => {
    const app = await getVite();
    const { page, errors } = await open(app.url);
    await page.locator("doodl-notes").waitFor({ state: "attached" });
    await page.locator("#toggle").click();
    await page.waitForFunction(() => document.getElementsByTagName("doodl-notes").length === 0);
    const before = await readLeaks(page);
    expect(before.hosts).toBe(0);

    // The counters see a mounted overlay (so "back to the baseline" below means something).
    await page.locator("#toggle").click();
    await page.locator("doodl-notes").waitFor({ state: "attached" });
    const during = await readLeaks(page);
    expect(during.hosts).toBe(1);
    expect(during.listeners.length).toBeGreaterThan(before.listeners.length);
    expect(during.intervals).toBeGreaterThan(before.intervals);
    expect(during.elements).toBeGreaterThan(before.elements);
    await page.locator("#toggle").click();
    await page.waitForFunction(() => document.getElementsByTagName("doodl-notes").length === 0);
    expect(await readLeaks(page)).toEqual(before);

    // 100 cycles, each waiting for the overlay to be there and then gone.
    const mountedBefore = await mounts(page);
    await page.evaluate(async () => {
      const toggle = document.getElementById("toggle")!;
      const until = async (hosts: number) => {
        for (let i = 0; i < 400 && document.getElementsByTagName("doodl-notes").length !== hosts; i++) await new Promise((r) => setTimeout(r, 5));
        if (document.getElementsByTagName("doodl-notes").length !== hosts) throw new Error(`the overlay did not reach ${hosts} host(s)`);
      };
      for (let i = 0; i < 100; i++) {
        toggle.click();
        await until(1);
        toggle.click();
        await until(0);
      }
    });
    expect(await readLeaks(page)).toEqual(before);
    expect(await mounts(page)).toBe(mountedBefore! + 100);

    // 100 quick cycles: the component is back and gone again after 0 to 9 microtasks. The module is cached by now, so
    // its `import()` resolves within a few microtasks of the effect; for some of these delays the cleanup runs before
    // it does, and the `cancelled` flag is all that keeps that overlay from mounting after the component has gone
    // (without the flag, one is left on the page, and the checks below fail). For the others it mounted first and the
    // cleanup removes it.
    await page.evaluate(async () => {
      const toggle = document.getElementById("toggle")!;
      const ticks = async (n: number) => {
        for (let i = 0; i < n; i++) await new Promise<void>((resolve) => queueMicrotask(resolve));
      };
      for (let i = 0; i < 100; i++) {
        toggle.click();
        await ticks(i % 10);
        toggle.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
    await page.waitForTimeout(400);
    // Nothing is left: no host, and the same listeners, timers, observers and elements as before.
    expect(await hosts(page)).toBe(0);
    expect(await readLeaks(page)).toEqual(before);
    // Some of them cancelled before mounting: fewer than 100 overlays really mounted, and not all of them are zero.
    const quickMounts = (await mounts(page))! - (mountedBefore! + 100);
    expect(quickMounts).toBeLessThan(100);

    // And it still mounts after all that.
    await page.locator("#toggle").click();
    await page.locator("doodl-notes").waitFor({ state: "attached" });
    expect(errors).toEqual([]);
  }, 120_000);
});

describe("a Next app", () => {
  it("mounts <DoodlNotes /> from a server layout and draws a note", async () => {
    const app = await getNext();
    const { page, errors } = await open(app.url);
    await page.locator("doodl-notes").waitFor({ state: "attached", timeout: 60_000 });
    expect(await mounts(page)).toBe(1);
    await drawNote(page, "Make this stand out");
    expect(await page.locator(".note").count()).toBe(1);
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("doodl-notes:notes:")))).toEqual(["doodl-notes:notes:/"]);
    // (Next dev may log its own notices; an overlay error would be a page error.)
    expect(errors.filter((text) => /doodl/i.test(text))).toEqual([]);
  }, 180_000);

  it("keeps a share link's fragment off the address, also when the router refreshes", async () => {
    const app = await getNext();
    const { page } = await open(`${app.url}#doodl=not-a-link`);
    await page.locator("doodl-notes").waitFor({ state: "attached", timeout: 60_000 });
    await page.waitForFunction(() => location.hash === "");
    expect(await page.evaluate(() => location.href)).toBe(app.url);
    // Next's router keeps its own copy of the address: a refresh puts that copy back into the history entry.
    expect(await page.evaluate(() => typeof window.next?.router.refresh)).toBe("function");
    const refreshed = page.waitForResponse((response) => response.url().includes("_rsc="), { timeout: 30_000 });
    await page.evaluate(() => window.next!.router.refresh());
    await refreshed;
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => location.href)).toBe(app.url);
  }, 180_000);
});

describe("a production build of the Next app", () => {
  it("holds no overlay code (`next build`, default settings)", async () => {
    // One Next at a time: the dev server (about 0.8 GB) goes before the build starts.
    await next?.close();
    next = undefined;
    const built = await apps.buildNextProduction();
    expect(built.log).toMatch(/Compiled successfully|Build completed|Generating static pages/);
    // The app is in it (so the grep looks at the right files) ...
    expect(built.files.length).toBeGreaterThan(5);
    expect(built.files.some((file) => file.text.includes("Next fixture"))).toBe(true);
    // ... and none of the overlay.
    for (const file of built.files) {
      for (const marker of apps.OVERLAY_MARKERS) expect(file.text, `${file.path} holds "${marker}"`).not.toContain(marker);
    }
    // The control: the markers are what the overlay's chunk (the one the build leaves out) holds.
    const chunks = readdirSync(apps.REACT_ENTRY_DIR)
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFileSync(join(apps.REACT_ENTRY_DIR, name), "utf8"))
      .join("\n");
    for (const marker of apps.OVERLAY_MARKERS) expect(chunks, marker).toContain(marker);
  }, 300_000);
});
