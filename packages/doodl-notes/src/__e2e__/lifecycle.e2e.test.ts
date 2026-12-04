/**
 * 100 `mount()` and `unmount()` cycles on a page leave no listeners, timers, animation frames, observers or
 * elements behind, with notes shown, a draw session opened and a share link read in the cycles.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INSTALL_LEAK_COUNTERS, readLeaks } from "./leaks";

interface Api {
  mount(options?: object): { importNotes(text: string): unknown; startDrawing(): void; startHighlighting(): void; unmount(): void };
}
declare global {
  interface Window {
    doodlNotesApi: Api;
  }
}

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

const notesText = readFileSync(join(__dirname, "..", "__tests__", "fixtures", "example-notes.json"), "utf8");

describe("mount and unmount", () => {
  it("100 cycles leave no listeners, timers, frames, observers or elements", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.addInitScript(INSTALL_LEAK_COUNTERS);
    // The fixture page without the script tag; `overlay.js` puts `mount` and `unmount` on `window.doodlNotesApi`.
    await page.goto(`${tryout.url}?nomount`);
    await page.waitForFunction(() => window.doodlNotesApi !== undefined);
    const before = await readLeaks(page);
    expect(before.hosts).toBe(0);

    // The counters see a mounted overlay with notes on the page.
    await page.evaluate(async (text) => {
      const overlay = window.doodlNotesApi.mount();
      overlay.importNotes(text);
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    }, notesText);
    const during = await readLeaks(page);
    expect(during.hosts).toBe(1);
    expect(during.listeners.length).toBeGreaterThan(before.listeners.length);
    expect(during.intervals).toBeGreaterThan(before.intervals);
    expect(during.observers).toBeGreaterThan(before.observers);
    await page.evaluate(() => window.doodlNotesApi.mount().unmount());
    expect(await readLeaks(page)).toEqual(before);

    await page.evaluate(
      async ({ text, link }) => {
        const api = window.doodlNotesApi;
        for (let i = 0; i < 100; i++) {
          const overlay = api.mount();
          overlay.importNotes(text);
          // Cycles differ in what is open when the overlay goes: nothing, a frame later, a draw session, highlight mode.
          if (i % 4 === 1) await new Promise((r) => requestAnimationFrame(() => r(undefined)));
          if (i % 4 === 2) overlay.startDrawing();
          if (i % 4 === 3) overlay.startHighlighting();
          overlay.unmount();
        }
        // A share link in the address, read by a mount that is removed before the payload is decoded.
        for (let i = 0; i < 20; i++) {
          history.replaceState(null, "", `${location.pathname}#doodl=${link}`);
          api.mount().unmount();
        }
        // Only the overlay's own fragment was taken off: the address is the page's again.
        if (location.hash !== "") throw new Error(`the fragment is still in the address: ${location.hash}`);
      },
      { text: notesText, link: "A".repeat(50) },
    );
    expect(await readLeaks(page)).toEqual(before);
    expect(errors).toEqual([]);
    await context.close();
  }, 120_000);
});
