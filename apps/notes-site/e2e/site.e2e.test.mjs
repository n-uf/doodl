// The built site in headless Chromium: the home and /install/ on a desktop, a narrow window and a phone.
// Build first (`pnpm --filter doodl-notes-site build`), then `pnpm --filter doodl-notes-site test:browser`.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";
import { serveDist } from "../scripts/serve-dist.mjs";

const HAS_APART = (await readFile(new URL("../src/design/home/home.js", import.meta.url), "utf8")).includes("function apart(");

const DESK = { viewport: { width: 1440, height: 900 } };
const NARROW = { viewport: { width: 768, height: 900 } };
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SHOW_TAKES = 90_000;

let site, browser;
before(async () => {
  site = await serveDist();
  // DOODL_CHROMIUM: a Chromium of one's own, as the packages' browser checks take it.
  browser = await chromium.launch({ executablePath: process.env.DOODL_CHROMIUM || undefined });
});
after(async () => {
  await browser?.close();
  await site?.close();
});

/** A page that keeps what went wrong on it, what it asked for, and how much it moved by itself while it loaded. */
async function open(path, how, extra = {}) {
  const context = await browser.newContext({ ...how, ...extra, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true });
  await context.addInitScript(() => {
    window.__shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shift += entry.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  const page = await context.newPage();
  const errors = [];
  const asked = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  // (Vercel's analytics script is Vercel's to serve: a 404 here.)
  page.on("console", (message) => message.type() === "error" && !/_vercel|status of 404/.test(`${message.text()} ${message.location().url}`) && errors.push(message.text()));
  page.on("response", (response) => response.status() >= 400 && !response.url().includes("/_vercel/") && errors.push(`${response.status()} ${response.url()}`));
  context.on("request", (request) => asked.push(request.url()));
  await page.goto(`${site.url}${path}`);
  const check = async () => {
    assert.deepEqual(errors, []);
    for (const url of asked) assert.ok(url.startsWith(site.url) || /^(data|blob|about):/.test(url), `a request leaves the site: ${url}`);
  };
  return { page, context, check };
}

const bar = (page) =>
  page.evaluate(() => {
    const dock = window.doodlNotes?.host.shadowRoot.querySelector(".dock");
    if (!dock) return null;
    const box = dock.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height, window: document.documentElement.clientWidth };
  });
const hintShows = (page) => page.evaluate(() => !!window.doodlNotes.host.shadowRoot.querySelector(".hint")?.getClientRects().length);

/** Against the right edge: upright there, or lying in that corner. */
const atTheRight = (box) => box && box.right <= box.window + 0.5 && box.window - box.right <= 40 && (box.left + box.right) / 2 > box.window / 2;

async function copies(page, button, text) {
  await button.click();
  await page.waitForFunction((element) => element.hasAttribute("data-done"), await button.elementHandle());
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
}
async function downloads(page, link, name) {
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  assert.equal(download.suggestedFilename(), name);
  assert.equal(await download.failure(), null);
}

/** The tracker is a slider: arrows go from scene to scene, End and Home to the last and the first. */
async function tracks(page) {
  const ship = page.locator("#ship");
  await ship.focus();
  const at = (n) => page.waitForFunction((value) => document.getElementById("ship").getAttribute("aria-valuenow") === value, String(n));
  await page.keyboard.press("ArrowUp");
  await at(1);
  await page.keyboard.press("End");
  await at(6);
  await page.keyboard.press("Home");
  await at(0);
}

describe("the home", () => {
  for (const [name, how] of [["1440", DESK], ["768", NARROW]]) {
    test(`${name}, mouse: the show runs to its end with the bar at the right; Copy, Download, the tracker`, { timeout: SHOW_TAKES + 60_000 }, async () => {
      const { page, context, check } = await open("/", how);
      assert.equal(await page.locator("h1").count(), 1);
      await page.waitForFunction(() => window.doodlNotes);
      const box = await bar(page);
      assert.ok(atTheRight(box), JSON.stringify(box));
      // A first visit, and the tool's own hint does not open over the show.
      assert.equal(await hintShows(page), false);
      // On a wide screen it stands at the side edge (data-position="right"); under 1100 px it lies in the corner.
      assert.equal(box.height > box.width, how.viewport.width >= 1100, JSON.stringify(box));
      await page.waitForFunction(() => document.documentElement.dataset.played, undefined, { timeout: SHOW_TAKES });
      assert.equal(await page.evaluate(() => window.doodlNotes.getDocument().notes.length), 3);
      assert.ok((await page.evaluate(() => window.__shift)) < 0.05, "the page moved by itself");
      assert.equal(await page.locator("[data-way]").evaluateAll((all) => all.filter((e) => e.matches("button")).length), 0);
      await copies(page, page.locator(".get-copy"), '<script src="/doodl-notes.js"></script>');
      await downloads(page, page.locator(".get-down"), "doodl-notes.js");
      await tracks(page);
      await check();
      await context.close();
    });
  }

  for (const [name, how] of [["768", TABLET], ["390", PHONE]]) {
    test(`${name}, touch: no bar, the marks are drawn to the end, Copy and Download`, { timeout: SHOW_TAKES }, async () => {
      const { page, context, check } = await open("/", how);
      assert.equal(await page.locator("h1").count(), 1);
      await page.waitForFunction(() => document.querySelectorAll("#steps button[data-done]").length === 5, undefined, { timeout: 40_000 });
      assert.equal(await page.evaluate(() => !!window.doodlNotes), false);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "the page is wider than the screen");
      await copies(page, page.locator(".get-copy"), '<script src="/doodl-notes.js"></script>');
      await downloads(page, page.locator(".get-down"), "doodl-notes.js");
      await check();
      await context.close();
    });
  }

  // The demonstration's notes stay out of the browser's storage (apart() in the home's home.js), so a second tab with
  // its own demonstration can't mix in; a visitor's own notes are stored and pass between tabs as the tool does it.
  test("two tabs: both shows end right, and the visitor's own notes still pass between them", { timeout: SHOW_TAKES + 60_000, skip: !HAS_APART && "waits for the design's apart()" }, async () => {
    const first = await open("/", DESK);
    const second = { page: await first.context.newPage() };
    await second.page.goto(`${site.url}/`);
    const pages = [first.page, second.page];
    const comments = (page) => page.evaluate(() => (window.doodlNotes.getDocument().notes ?? []).map((note) => note.comment));
    for (const page of pages) {
      await page.bringToFront();
      await page.waitForFunction(() => document.documentElement.dataset.played, undefined, { timeout: SHOW_TAKES });
    }
    for (const page of pages) assert.deepEqual(await comments(page), ["Up.", "Bigger.", "Sunrise is prettier."]);
    // Nothing of the demonstration is kept.
    const kept = (page) => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("doodl-notes:notes:")).map(([, value]) => value).join(""));
    assert.doesNotMatch(await kept(first.page), /00000000-0000-4000-8000-/);
    // The visitor draws a box in the first tab and writes on it.
    await first.page.bringToFront();
    await first.page.evaluate(() => window.doodlNotes.startDrawing());
    await first.page.mouse.move(200, 80);
    await first.page.mouse.down();
    await first.page.mouse.move(320, 150, { steps: 8 });
    await first.page.mouse.up();
    await first.page.keyboard.type("mine");
    await first.page.evaluate(() => window.doodlNotes.stopDrawing());
    await first.page.waitForFunction(() => window.doodlNotes.getDocument().notes.some((note) => note.comment === "mine"));
    await second.page.bringToFront();
    await second.page.waitForFunction(() => window.doodlNotes.getDocument().notes?.some((note) => note.comment === "mine"));
    assert.match(await kept(second.page), /"mine"/);
    assert.doesNotMatch(await kept(second.page), /00000000-0000-4000-8000-/);
    await first.check();
    await first.context.close();
  });

  test("with less motion the page stands finished", async () => {
    const { page, context, check } = await open("/", DESK, { reducedMotion: "reduce" });
    await page.waitForFunction(() => window.doodlNotes?.getDocument().notes.length === 3);
    await tracks(page);
    await check();
    await context.close();
  });

  test("without JavaScript: the heading, the tag to copy and the questions", async () => {
    const { page, context, check } = await open("/", DESK, { javaScriptEnabled: false });
    assert.equal(await page.locator("h1").count(), 1);
    assert.ok(await page.locator("code[data-code=tag]").isVisible());
    assert.equal(await page.locator(".asked details").count(), 6);
    await check();
    await context.close();
  });
});

describe("/install/", () => {
  for (const [name, how] of [["1440", DESK], ["768", NARROW]]) {
    test(`${name}, mouse: the bar follows the choice to the right; Copy and Download`, async () => {
      const { page, context, check } = await open("/install/", how);
      assert.equal(await page.locator("h1").count(), 1);
      await page.waitForFunction(() => document.documentElement.dataset.dock === "on");
      assert.ok(atTheRight(await bar(page)), JSON.stringify(await bar(page)));
      assert.equal(await hintShows(page), false);
      await page.locator("label.up.r").click();
      await page.waitForFunction(() => document.getElementById("code").textContent.includes('data-position="right"'));
      await page.waitForFunction(() => {
        const box = window.doodlNotes?.host.shadowRoot.querySelector(".dock")?.getBoundingClientRect();
        return document.documentElement.dataset.dock === "on" && box && box.height > box.width;
      });
      assert.ok(atTheRight(await bar(page)), JSON.stringify(await bar(page)));
      await copies(page, page.locator("#pane-tag .get-copy"), '<script src="/doodl-notes.js"\n  data-position="right"></script>');
      await page.locator("input[name=live]").check({ force: true });
      const room = await page.locator(".files li[data-for=live] code").nth(1).textContent();
      for (const file of ["doodl-notes.js", "doodl-notes-live.js", room]) await downloads(page, page.getByRole("link", { name: `Download ${file}` }), file);
      await check();
      await context.close();
    });
  }

  for (const [name, how] of [["768", TABLET], ["390", PHONE]]) {
    test(`${name}, touch: one heading, no sideways scroll, Copy and Download`, async () => {
      const { page, context, check } = await open("/install/", how);
      assert.equal(await page.locator("h1").count(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "the page is wider than the screen");
      await copies(page, page.locator("#pane-tag .get-copy"), '<script src="/doodl-notes.js"></script>');
      await downloads(page, page.getByRole("link", { name: "Download doodl-notes.js" }), "doodl-notes.js");
      await check();
      await context.close();
    });
  }

  test("without JavaScript: a reference with the default tag", async () => {
    const { page, context, check } = await open("/install/", DESK, { javaScriptEnabled: false });
    assert.equal(await page.locator("h1").count(), 1);
    assert.ok(await page.locator("#code").isVisible());
    assert.ok(await page.locator("#options table").isVisible());
    await check();
    await context.close();
  });
});
