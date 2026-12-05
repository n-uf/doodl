/**
 * The status line, in real Chromium with the page's clock under the test's control (`page.clock`, so no test waits for
 * a real 6 s): every message goes away on its own (a plain one after about 5 s, "Note N deleted. Undo" after 6 s, "All
 * notes deleted. Undo" after 8 s, "Download notes" on the share-link limit after 10 s), holding the pointer or the focus
 * on it holds the time, and the × closes it now. The history keeps the step, so Undo is still there in the dock after the
 * message is gone. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { serializeNotes } from "../format";
import { pageWith } from "../__tests__/fixtures/link-notes";

interface Handle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
  copyLink(): Promise<boolean>;
  importNotes(text: string): { ok: boolean; added: number; message: string };
}
type W = Window & { overlay?: Handle };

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

describe("status messages go away on their own", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open({ reducedMotion = "no-preference" as "no-preference" | "reduce" } = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(tryout.url).origin });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, errors };
  }

  const toast = (page: Page) => page.locator(".toast");
  const shown = (page: Page) => toast(page).isVisible();
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);

  /** Take over the page's clock: from here on it moves only when the test says. */
  async function freeze(page: Page): Promise<void> {
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
  }

  async function addBox(page: Page, comment: string, target: Locator): Promise<void> {
    if ((await page.evaluate(() => (window as W).overlay!.state)) === "idle") {
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "drawing");
    }
    await page.locator('.dock [data-tool="rect"]').click();
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const r = (await target.boundingBox())!;
    await page.mouse.move(r.x - 10, r.y - 10);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width + 10, r.y + r.height + 10, { steps: 8 });
    await page.mouse.up();
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.locator('.comment button[type="submit"]').click();
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
  }

  /** A plain message: "There are no notes to copy yet." (the share link of a page with no notes). */
  const plain = (page: Page) => page.evaluate(() => void (window as W).overlay!.copyLink());

  it("hides a plain message after about 5 s, tells a screen reader once, and slides in only without reduced motion", async () => {
    const { page, errors } = await open();
    await freeze(page);
    await plain(page);
    await toast(page).waitFor();
    expect(await toast(page).locator(".msg").getAttribute("role")).toBe("status");
    expect(await toast(page).locator(".msg").textContent()).toBe("There are no notes to copy yet.");
    // (The × is not part of the live region, so it is not read out with the text.)
    expect(await toast(page).locator(".x").evaluate((x) => x.closest('[role="status"]') === null)).toBe(true);
    expect(await toast(page).locator(".x").getAttribute("aria-label")).toBe("Close message");
    expect(await toast(page).evaluate((t) => getComputedStyle(t).animationName)).toBe("toast-in");
    await page.clock.runFor(4800);
    expect(await shown(page)).toBe(true);
    await page.clock.runFor(400);
    expect(await shown(page)).toBe(false);
    expect(errors).toEqual([]);

    const calm = await open({ reducedMotion: "reduce" });
    await freeze(calm.page);
    await plain(calm.page);
    await toast(calm.page).waitFor();
    expect(await toast(calm.page).evaluate((t) => getComputedStyle(t).animationName)).toBe("none");
  });

  it("holds the time while the pointer is over it or the focus is in it, and runs on when both have left", async () => {
    const { page, errors } = await open();
    await freeze(page);
    await plain(page);
    await toast(page).waitFor();
    await page.clock.runFor(3000);
    await toast(page).hover();
    await page.clock.runFor(60_000);
    expect(await shown(page)).toBe(true);
    // The pointer leaves: what was left (2 s) runs on.
    await page.mouse.move(5, 5);
    await page.clock.runFor(1800);
    expect(await shown(page)).toBe(true);
    await page.clock.runFor(400);
    expect(await shown(page)).toBe(false);

    // The focus holds it too (a keyboard user reading it), and so does the pointer and the focus together.
    await plain(page);
    await toast(page).waitFor();
    await toast(page).locator(".x").focus();
    await page.clock.runFor(60_000);
    expect(await shown(page)).toBe(true);
    await toast(page).hover();
    await page.mouse.move(5, 5);
    await page.clock.runFor(60_000);
    expect(await shown(page), "the focus is still in it").toBe(true);
    await toast(page).locator(".x").blur();
    await page.clock.runFor(5200);
    expect(await shown(page)).toBe(false);
    expect(errors).toEqual([]);
  });

  it("closes at once with the ×, and a click on the text closes it too", async () => {
    const { page, errors } = await open();
    await freeze(page);
    await plain(page);
    await toast(page).waitFor();
    await toast(page).locator(".x").click();
    expect(await shown(page)).toBe(false);
    await plain(page);
    await toast(page).waitFor();
    await toast(page).locator(".msg").click();
    expect(await shown(page)).toBe(false);
    expect(errors).toEqual([]);
  });

  it("hides 'Note N deleted. Undo' after 6 s and 'All notes deleted. Undo' after 8 s, and Undo is still in the dock", async () => {
    const { page, errors } = await open();
    await addBox(page, "First", page.locator('[data-testid="pricing-cta"]'));
    await addBox(page, "Second", page.locator('[data-testid="team-cta"]'));
    expect(await notes(page)).toHaveLength(2);
    await freeze(page);

    // One note: the card's Delete.
    await page.locator(".badge").nth(1).click();
    await page.locator(".card button.danger").click();
    expect(await toast(page).textContent()).toBe("Note 2 deleted.Undo");
    await page.clock.runFor(5800);
    expect(await shown(page)).toBe(true);
    await page.clock.runFor(400);
    expect(await shown(page)).toBe(false);
    // Gone, but the history keeps the step: the dock's Undo brings the note back.
    await page.locator(".dock .undo:visible").click();
    expect(await notes(page)).toHaveLength(2);

    // Everything: the menu.
    await page.locator(".dock .handoff").click();
    await page.locator(".menu .delete-all").click();
    expect(await notes(page)).toEqual([]);
    expect(await toast(page).textContent()).toBe("All notes deleted.Undo");
    await page.clock.runFor(7800);
    expect(await shown(page)).toBe(true);
    await page.clock.runFor(400);
    expect(await shown(page)).toBe(false);
    await page.keyboard.press("Control+z");
    expect(await notes(page)).toHaveLength(2);

    // While it is over, the toast stays; its Undo works.
    await page.locator(".dock .handoff").click();
    await page.locator(".menu .delete-all").click();
    await toast(page).hover();
    await page.clock.runFor(30_000);
    await toast(page).locator(".act").click();
    expect(await notes(page)).toHaveLength(2);
    expect(await shown(page)).toBe(false);
    expect(errors).toEqual([]);
  });

  it("hides the share-link limit message, with its Download notes button, after 10 s", async () => {
    const { page, errors } = await open();
    const result = await page.evaluate((text) => (window as W).overlay!.importNotes(text), serializeNotes(pageWith(80), 0));
    expect(result).toMatchObject({ ok: true, added: 80 });
    await freeze(page);
    await page.evaluate(() => void (window as W).overlay!.copyLink());
    await toast(page).filter({ hasText: "would be" }).waitFor();
    expect(await toast(page).locator(".act").textContent()).toBe("Download notes");
    await page.clock.runFor(9800);
    expect(await shown(page)).toBe(true);
    await page.clock.runFor(400);
    expect(await shown(page)).toBe(false);
    expect(errors).toEqual([]);
  });
});
