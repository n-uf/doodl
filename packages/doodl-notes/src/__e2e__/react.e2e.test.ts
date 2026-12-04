/**
 * The React entry (`@n-uf/doodl-notes/react`) in a small Vite app (dev server, StrictMode) and a small Next app
 * (`next dev`, App Router, the component rendered by a server layout): the overlay mounts, a note is drawn with the
 * real mouse, and 100 mount and unmount cycles leave no listeners, timers, observers or elements behind.
 * The production build of the Vite app is checked in `__tests__/react-production.test.ts`.
 * See `vitest.e2e.config.ts` for how to run it. (`next dev` is the heavy part: about 0.8 GB and 10 to 30 s.)
 */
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
  }
}

const VITE_PORT = 5340;
const NEXT_PORT = 5341;

let apps: { startVite(o: { port: number }): Promise<Started>; startNext(o: { port: number }): Promise<Started> };
let browser: Browser;
const started: Started[] = [];

beforeAll(async () => {
  apps = await import(new URL("../../scripts/react-apps.mjs", import.meta.url).href);
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
});

afterAll(async () => {
  await browser?.close();
  await Promise.all(started.splice(0).map((app) => app.close()));
});

const contexts: BrowserContext[] = [];
afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
});

async function open(url: string): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  contexts.push(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.addInitScript(INSTALL_LEAK_COUNTERS);
  await page.goto(url);
  return { page, errors };
}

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

describe("a Vite app", () => {
  it("mounts <DoodlNotes /> (once, under StrictMode) and draws a note", async () => {
    const app = await apps.startVite({ port: VITE_PORT });
    started.push(app);
    const { page, errors } = await open(app.url);
    await page.locator("doodl-notes").waitFor({ state: "attached" });
    await page.waitForTimeout(300);
    expect(await page.locator("doodl-notes").count()).toBe(1);
    await drawNote(page, "Make this stand out");
    expect(await page.evaluate(() => window.__notes?.notes.length)).toBe(1);
    expect(await page.locator(".note").count()).toBe(1);
    expect(errors).toEqual([]);
  }, 120_000);

  it("takes the overlay off and puts it back with the component, and 100 cycles leave nothing behind", async () => {
    const app = started[0] ?? (await apps.startVite({ port: VITE_PORT }));
    if (!started.includes(app)) started.push(app);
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

    // 100 quick cycles: removed again before the overlay had loaded (the effect's cleanup runs first).
    await page.evaluate(async () => {
      const toggle = document.getElementById("toggle")!;
      for (let i = 0; i < 100; i++) {
        toggle.click();
        await new Promise((r) => setTimeout(r, 0));
        toggle.click();
        await new Promise((r) => setTimeout(r, 0));
      }
    });
    await page.waitForTimeout(300);
    expect(await readLeaks(page)).toEqual(before);

    // And it still mounts after all that.
    await page.locator("#toggle").click();
    await page.locator("doodl-notes").waitFor({ state: "attached" });
    expect(errors).toEqual([]);
  }, 120_000);
});

describe("a Next app", () => {
  it("mounts <DoodlNotes /> from a server layout and draws a note", async () => {
    const app = await apps.startNext({ port: NEXT_PORT });
    started.push(app);
    const { page, errors } = await open(app.url);
    await page.locator("doodl-notes").waitFor({ state: "attached", timeout: 60_000 });
    expect(await page.locator("doodl-notes").count()).toBe(1);
    await drawNote(page, "Make this stand out");
    expect(await page.locator(".note").count()).toBe(1);
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("doodl-notes:notes:")))).toEqual(["doodl-notes:notes:/"]);
    // (Next dev may log its own notices; an overlay error would be a page error.)
    expect(errors.filter((text) => /doodl/i.test(text))).toEqual([]);
  }, 180_000);
});
