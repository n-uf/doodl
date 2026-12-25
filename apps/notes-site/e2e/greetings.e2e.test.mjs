// The greeting pages in a browser: /christmas/ and /new-year/. Build first; the site is served from dist/.
// The promise of these pages is a drawing that travels in a link, so that is what is tried here, with the real tool.
import assert from "node:assert/strict";
import { after, before, test as run } from "node:test";
import * as playwright from "playwright";
import { serveDist } from "../scripts/serve-dist.mjs";
import { GREETINGS } from "../src/data/greetings.ts";

// NOTES_BROWSER as in site.e2e.test.mjs. (NOTES_PART chooses a part of that file: these pages are not in one.)
const ENGINE = process.env.NOTES_BROWSER || "chromium", FIREFOX = ENGINE === "firefox";
const test = (name, body) => run(name, { skip: !!process.env.NOTES_PART && `NOTES_PART=${process.env.NOTES_PART}` }, body);
// (6: a mouse, for a Firefox on a Linux without a screen.)
const LAUNCH = FIREFOX ? { firefoxUserPrefs: { "ui.primaryPointerCapabilities": 6, "ui.allPointerCapabilities": 6 } } : { executablePath: process.env.DOODL_CHROMIUM || undefined };
let site, browser;
before(async () => {
  site = await serveDist();
  browser = await playwright[ENGINE].launch(LAUNCH);
});
after(async () => {
  await browser?.close();
  await site?.close();
});

/** A page of its own, and the errors it had. The analytics script is Vercel's: here its address answers 404. */
async function open(path, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...options });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(site.url + path);
  return { context, page, errors };
}
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };
const notes = (page) => page.evaluate(() => window.doodlNotes.getDocument().notes.map((n) => n.id));

/** The middle of the drawing, as a part of the scene's sheet. */
const PLACE = () => { const n = window.doodlNotes.host.shadowRoot.querySelector(".note:not([hidden]) canvas").getBoundingClientRect(), s = document.getElementById("sheet").getBoundingClientRect(); return [(n.x + n.width / 2 - s.x) / s.width, (n.y + n.height / 2 - s.y) / s.height]; };

for (const { path, wishes } of GREETINGS) {
  test(`${path}: nothing is wider than the window, from 320 to 1920`, async () => {
    const { context, page, errors } = await open(path);
    for (const [width, height] of [[320, 640], [375, 812], [600, 900], [820, 1180], [1024, 640], [1440, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      // (The window has its new size a frame before the rules for that size apply.)
      await page.waitForFunction(([w, h]) => matchMedia(`(width: ${w}px) and (height: ${h}px)`).matches, [width, height]);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `${width} x ${height}`);
      if (width >= 1440) assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), height, `${width} x ${height}: the card fits its window`);
      const cut = await page.evaluate(() => [...document.querySelectorAll("header a, h1, .do, .side p, .window, footer p")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth + 0.5); }).map((e) => e.outerHTML.slice(0, 60)));
      assert.deepEqual(cut, [], `${width} x ${height}: cut off at the side`);
      assert.ok((await page.locator("#picture").boundingBox()).height >= 160, `${width} x ${height}: the picture has its height`);
      assert.equal(await page.locator(".wide-only").first().isVisible(), true, `${width} x ${height}: whoever can draw has the wide scene, where a wish keeps its place`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: "Another wish" goes through all of them, and nothing moves`, async () => {
    const { context, page } = await open(path);
    const boxes = () => page.evaluate(() => [...document.querySelectorAll("h1, .do, .window")].map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return [x, y, width, height]; }));
    const was = await boxes();
    for (let i = 1; i <= wishes.length; i++) {
      await page.click("#wish");
      assert.deepEqual(await page.locator("#wishes [data-on]").allTextContents(), [wishes[i % wishes.length]]);
      (await boxes()).forEach((box, k) => box.forEach((v, j) => assert.ok(Math.abs(v - was[k][j]) <= 0.5, `element ${k} moved`)));
    }
    await context.close();
  });

  test(`${path}: a press on the picture leaves a drawing for a moment`, async () => {
    const { context, page } = await open(path);
    await page.locator("#picture").click({ position: { x: 300, y: 80 } });
    assert.equal(await page.locator(".burst").count(), 1);
    await page.waitForFunction(() => !document.querySelector(".burst"), null, { timeout: 8000 });
    await context.close();
  });

  test(`${path}: a wish drawn on the picture travels in its link, to a computer and to a phone`, async () => {
    const { context, page, errors } = await open(path);
    await page.waitForFunction(() => window.doodlNotes);
    await page.click("#draw");
    await page.waitForFunction(() => window.doodlNotes.adding);
    const box = await page.locator("#picture").boundingBox(), at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
    await page.mouse.move(...at(0.44, 0.3));
    await page.mouse.down();
    for (const [x, y] of [[0.46, 0.22], [0.48, 0.3], [0.5, 0.22], [0.52, 0.3]]) await page.mouse.move(...at(x, y), { steps: 6 });
    await page.mouse.up();
    await page.keyboard.type("Hugs from Oslo");
    assert.equal(await page.locator(".burst").count(), 0, "a press that draws a wish draws nothing else");
    await page.evaluate(() => window.doodlNotes.stopDrawing());
    const mine = await notes(page), link = await page.evaluate(() => window.doodlNotes.getLink());
    assert.equal(mine.length, 1);
    assert.equal(await page.evaluate(() => window.doodlNotes.getDocument().notes[0].target.selectors[0].value), "#sheet");
    assert.ok(link.startsWith(`${site.url}${path}#doodl=`), link.slice(0, 80));
    const sent = await page.evaluate(PLACE);
    assert.deepEqual(errors, []);
    await context.close();

    for (const options of FIREFOX ? [{}] : [{}, PHONE]) { // (Playwright's Firefox has no phone)
      const there = await open(link.slice(site.url.length), options);
      await there.page.waitForFunction(() => window.doodlNotes);
      await there.page.getByText("Hugs from Oslo").first().waitFor(); // (to be read at once, without a press)
      // It lies on the same place of the scene, and in sight.
      await there.page.waitForFunction(() => { const n = window.doodlNotes.host.shadowRoot.querySelector(".note:not([hidden]) canvas")?.getBoundingClientRect(), p = document.getElementById("picture").getBoundingClientRect(); return n?.width && n.left >= p.left && n.right <= p.right && n.top >= p.top && n.bottom <= p.bottom; });
      if (options === PHONE) { // passed on from a phone, it is the whole link, though the tool has taken the wish off the address
        await there.page.evaluate(() => { navigator.share = async (what) => void (window.shared = what.url); });
        assert.ok(!there.page.url().includes("#doodl"), "the tool has read the wish");
        await there.page.click("#send");
        assert.equal(await there.page.evaluate(() => window.shared), link);
      }
      const got = await there.page.evaluate(PLACE);
      for (const [i, v] of got.entries()) assert.ok(Math.abs(v - sent[i]) < 0.012, `${v} is not ${sent[i]}`);
      assert.deepEqual(there.errors, []);
      await there.context.close();
    }
  });

  test(`${path}: "Copy link" copies the card, and the drawing with it; the card changes no setting of the site`, async () => {
    const { context, page } = await open(path);
    // (What the page and the tool write to the clipboard, in any browser.)
    await page.evaluate(() => { window.copied = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => void window.copied.push(text) } }); });
    await page.waitForFunction(() => window.doodlNotes);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings"))), { hint: true });
    const copied = async () => { await page.click("#link"); await page.waitForFunction(() => "done" in document.getElementById("link").dataset); return page.evaluate(() => window.copied.at(-1)); };
    assert.equal(await copied(), site.url + path);
    await page.waitForFunction(() => !("done" in document.getElementById("link").dataset));
    await page.click("#draw");
    const box = await page.locator("#picture").boundingBox();
    await page.mouse.move(box.x + 500, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 560, box.y + 150, { steps: 6 });
    await page.mouse.up();
    await page.evaluate(() => window.doodlNotes.stopDrawing());
    const link = await copied();
    assert.ok(link.startsWith(`${site.url}${path}#doodl=`), link.slice(0, 80));
    await context.close();

    // Passed on, it is still the whole link, though the tool has taken it off the address.
    const there = await open(link.slice(site.url.length));
    await there.page.evaluate(() => { window.copied = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => void window.copied.push(text) } }); });
    await there.page.waitForFunction(() => window.doodlNotes);
    await there.page.click("#link");
    await there.page.waitForFunction(() => window.copied.length);
    assert.equal(await there.page.evaluate(() => window.copied[0]), link);
    await there.context.close();
  });

  test(`${path}: when the tool does not load, the page says so, and a second press loads it`, async () => {
    const { context, page } = await open("/404.html");
    await page.route("**/doodl-notes.js", (route) => route.abort());
    await page.goto(site.url + path);
    await page.click("#draw");
    await page.locator("#said[data-wrong]").waitFor();
    assert.match(await page.locator("#said").textContent(), /did not load/);
    await page.unroute("**/doodl-notes.js");
    await page.click("#draw");
    await page.waitForFunction(() => window.doodlNotes?.adding);
    await context.close();
  });

  test(`${path}: without script the card stands complete, and offers no button that would do nothing`, async () => {
    const { context, page } = await open(path, { javaScriptEnabled: false });
    assert.ok(await page.locator("h1").isVisible());
    assert.ok(await page.getByText(wishes[0]).isVisible());
    assert.equal(await page.locator("button:visible").count(), 0);
    await context.close();
  });
}
