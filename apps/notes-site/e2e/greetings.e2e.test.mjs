// The greeting pages in a browser: /christmas/ and /new-year/. Build first; the site is served from dist/.
// The promise of these pages is a card that somebody finishes by hand and that travels in a link, so that is what is
// tried here, with a mouse and with a finger.
import assert from "node:assert/strict";
import { after, before, test as run } from "node:test";
import * as playwright from "playwright";
import { SAMPLES } from "../scripts/greeting-samples.mjs";
import { serveDist } from "../scripts/serve-dist.mjs";
import { GREETINGS } from "../src/data/greetings.ts";
import { INKS, MAX_WORDS, readLink, writeLink } from "../src/design/greetings/link.js";

// NOTES_BROWSER as in site.e2e.test.mjs. (NOTES_PART chooses a part of that file: these pages are not in one.)
const ENGINE = process.env.NOTES_BROWSER || "chromium", FIREFOX = ENGINE === "firefox";
const test = (name, body, skip = false) => run(name, { skip: (process.env.NOTES_PART && `NOTES_PART=${process.env.NOTES_PART}`) || skip }, body);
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

const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
/** A page of its own, the errors it had, and what it copied or shared. The analytics script is Vercel's: here its address answers 404. */
async function open(path, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...options });
  await context.addInitScript(() => {
    window.copied = []; window.shared = [];
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => { if (window.noClipboard) throw new Error("no"); window.copied.push(text); } } });
    Object.defineProperty(navigator, "share", { value: async ({ url }) => { if (window.refusal) throw new DOMException("no", window.refusal); window.shared.push(url); } });
  });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(site.url + path);
  return { context, page, errors };
}
/** Two frames: the new size's rules apply, and the canvas is painted. */
const settle = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
/** Draw through these places, in units of the picture (1000 x 1000). One place is a tap. */
async function draw(page, ...places) {
  const box = await page.locator("#canvas").boundingBox(), at = ([x, y]) => [box.x + (x / 1000) * box.width, box.y + (y / 1000) * box.height];
  await page.mouse.move(...at(places[0]));
  await page.mouse.down();
  for (const place of places.slice(1)) await page.mouse.move(...at(place), { steps: 6 });
  await page.mouse.up();
  await settle(page);
}
const pick = (page, id) => page.locator(`.pick:has(input[value="${id}"])`).click();
const take = (page, name) => page.locator(`.pen[title="${name}"]`).click();
/** The colour of the drawing at a place, as [red, green, blue, opacity]. */
const ink = (page, x, y) => page.evaluate(([a, b]) => { const c = document.getElementById("canvas"); return [...c.getContext("2d").getImageData(Math.round((a / 1000) * c.width), Math.round((b / 1000) * c.height), 1, 1).data]; }, [x, y]);
const rgb = (name) => { const hex = INKS.find((one) => one.name === name).color; return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); };
const near = (got, want) => got[3] > 200 && want.every((v, i) => Math.abs(v - got[i]) < 12);
/** Press the button, and give the link that was copied. */
async function copy(page) {
  await page.click("#send");
  await page.waitForFunction(() => window.copied.length);
  return page.evaluate(() => window.copied.pop());
}
/** Where the controls stand on the page, however far it is scrolled. */
const BOXES = () => [...document.querySelectorAll("h1, .pick, .pen, .size, .tool, .do, .tag button, .card, .picture, .said")].filter((e) => e.getClientRects().length).map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return [`${e.tagName}.${e.className}`, x + scrollX, y + scrollY, width, height]; });

for (const { path, wishes, cards } of GREETINGS) {
  const [first, second] = cards;

  test(`${path}: nothing is wider than the window, from 320 to 1920`, async () => {
    const sent = writeLink(SAMPLES[path][0], path).url;
    for (const address of [path, sent]) {
      const { context, page, errors } = await open(address);
      for (const [width, height] of [[320, 640], [375, 812], [600, 900], [820, 1180], [844, 390], [1024, 640], [1100, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(([w, h]) => matchMedia(`(width: ${w}px) and (height: ${h}px)`).matches, [width, height]);
        await settle(page);
        const what = `${address.slice(0, 24)} at ${width} x ${height}`;
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, what);
        if (width >= 1280) assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), height, `${what}: all of it is in the window`);
        const cut = await page.evaluate(() => [...document.querySelectorAll("header a, h1, .do, .tool, .pen, .size, .said, .picture, footer p")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth + 0.5); }).map((e) => e.outerHTML.slice(0, 60)));
        assert.deepEqual(cut, [], `${what}: cut off at the side`);
        const { width: side, height: tall } = await page.locator("#picture").boundingBox();
        assert.ok(side >= 260 && Math.abs(side - tall) < 1, `${what}: the picture is ${side} x ${tall}`);
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  });

  test(`${path}: whatever is pressed, no control moves`, async () => {
    for (const options of [{}, { viewport: { width: 375, height: 812 } }]) {
      const { context, page } = await open(path, options), was = await page.evaluate(BOXES);
      const same = async (what) => {
        await settle(page);
        for (const [i, [name, ...box]] of (await page.evaluate(BOXES)).entries()) box.forEach((v, k) => assert.ok(Math.abs(v - was[i][k + 1]) <= 0.5, `after ${what}, ${name} moved from ${was[i].slice(1)} to ${box}`));
      };
      // (The shelf of a narrow window is scrolled to the card that is picked; the cards that are in sight stay.)
      await pick(page, second.id); await same("a card");
      await take(page, "Blue"); await same("a pen");
      await take(page, "Rubber"); await same("the rubber");
      await page.locator('.size[title="Broad"]').click(); await same("a width");
      await take(page, "Red"); await draw(page, [200, 200], [400, 300]); await same("a stroke");
      await page.click("#pick"); await same("the list of wishes"); await page.locator(".wish").nth(2).click(); await same("a wish");
      await page.click("#write"); await page.keyboard.type("Our own"); await same("a wish that is written");
      await copy(page); await same("the link");
      await page.click("#undo"); await same("undo");
      await context.close();
    }
  });

  test(`${path}: every card of the shelf lies on the desk with its picture, its hint and its pen`, async () => {
    const { context, page } = await open(path);
    for (const { id, picture, pen } of cards) {
      await pick(page, id);
      assert.equal(await page.locator("#scene").getAttribute("aria-label"), picture);
      for (const [what, svg] of [["card", "#scene"], ["hint", "#hint"]]) {
        assert.equal(await page.locator(`${svg} use`).getAttribute("href"), `#${what}-${id}`);
        assert.equal(await page.locator(`symbol#${what}-${id}`).count(), 1);
      }
      assert.equal(await page.locator(`.pen[title="${pen}"] input`).isChecked(), true, `${id}: the ${pen} pen lies ready`);
    }
    // A pen that the visitor took stays in hand.
    await take(page, "Green"); await pick(page, first.id);
    assert.equal(await page.locator('.pen[title="Green"] input').isChecked(), true);
    await context.close();
  });

  test(`${path}: a drawing and a wish travel in the link, to a computer and to a phone`, async () => {
    const { context, page, errors } = await open(path);
    await pick(page, second.id); await take(page, "Red"); await page.locator('.size[title="Broad"]').click();
    await draw(page, [300, 300], [600, 300], [600, 500]);
    await draw(page, [450, 640]); // (a tap leaves a dot)
    await page.fill("#words", "Hugs from Oslo\nand Львів");
    assert.ok(near(await ink(page, 450, 300), rgb("Red")) && near(await ink(page, 450, 640), rgb("Red")), "it is on the card");
    assert.equal(await page.locator("#hint").evaluate((e) => getComputedStyle(e).opacity), "0", "the hint has gone");
    const link = await copy(page), came = readLink(new URL(link).hash);
    assert.ok(link.startsWith(`${site.url}${path}#card=${second.id}.`) && link.length < 400, link);
    assert.deepEqual([came.card, came.words, came.strokes.length, came.whole], [second.id, "Hugs from Oslo\nand Львів", 2, true]);
    assert.equal(await page.locator("#said a").getAttribute("href"), link);
    assert.deepEqual(errors, []);
    await context.close();

    for (const options of FIREFOX ? [{}] : [{}, PHONE]) { // (Playwright's Firefox has no phone)
      const there = await open(link.slice(site.url.length), options), card = there.page;
      await settle(card);
      assert.equal(await card.locator("h1").innerText(), "Somebody drew this for you");
      assert.equal(await card.locator("#read").innerText(), "Hugs from Oslo\nand Львів");
      assert.equal(await card.locator("#scene use").getAttribute("href"), `#card-${second.id}`);
      for (const [x, y] of [[450, 300], [600, 420], [450, 640]]) assert.ok(near(await ink(card, x, y), rgb("Red")), `the ink is at ${x} ${y}`);
      assert.equal((await ink(card, 450, 420))[3], 0, "and nowhere else");
      assert.equal(await card.locator(".tray, .shelf, #send, #words").locator("visible=true").count(), 0, "a card that came is for looking at");
      assert.equal(card.url(), link, "the address is still the whole card, to be passed on");
      // The way to answer is the page as it is for everybody.
      await card.getByRole("link", { name: "Draw one back" }).click();
      await card.locator("#send").waitFor();
      assert.equal(card.url(), site.url + path);
      assert.equal(await card.evaluate(() => performance.getEntriesByType("navigation")[0].name.includes("#")), false);
      assert.deepEqual(there.errors, []);
      await there.context.close();
    }
  });

  test(`${path}: a card that came is drawn stroke by stroke, and again when asked`, async () => {
    const sample = SAMPLES[path][2], { context, page, errors } = await open(writeLink(sample, path).url, { reducedMotion: "no-preference" });
    const amount = () => page.evaluate(() => { const c = document.getElementById("canvas"), { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 3; i < data.length; i += 16) if (data[i]) n++; return n; });
    const over = () => page.waitForFunction(() => !("wait" in document.getElementById("read").dataset), null, { timeout: 15_000 });
    assert.equal(await page.locator("#read[data-wait]").count(), 1, "the wish waits for the drawing");
    await page.waitForTimeout(2200);
    const early = await amount(); await over(); const all = await amount();
    assert.ok(early > 0 && early < all, `${early} of ${all} after a moment`);
    await page.click("#again"); await page.waitForTimeout(60);
    assert.ok((await amount()) < all / 2, "it starts from an empty card");
    await over(); assert.equal(await amount(), all);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: a finger draws, the page stays where it is, and the phone's own menu sends it`, async () => {
    const { context, page, errors } = await open(path, PHONE), cdp = await context.newCDPSession(page), box = await page.locator("#canvas").boundingBox();
    const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: box.x + (x / 1000) * box.width, y: box.y + (y / 1000) * box.height }] });
    await touch("touchStart", 300, 800);
    for (let y = 780; y >= 200; y -= 20) await touch("touchMove", 300, y);
    await touch("touchEnd"); await settle(page);
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.equal((await ink(page, 300, 500))[3], 255);
    await page.locator("#send").tap();
    await page.waitForFunction(() => window.shared.length);
    assert.equal(readLink(new URL(await page.evaluate(() => window.shared[0])).hash).strokes.length, 1);
    // Who closes the menu is told nothing; where there is none after all, the link is copied.
    await page.evaluate(() => { window.refusal = "AbortError"; }); await page.locator("#send").tap(); await settle(page);
    assert.equal(await page.evaluate(() => window.copied.length), 0); assert.equal(await page.locator("#said a").count(), 0);
    await page.evaluate(() => { window.refusal = "NotAllowedError"; }); await page.locator("#send").tap();
    await page.waitForFunction(() => window.copied.length === 1);
    assert.deepEqual(errors, []);
    await context.close();
  }, ENGINE !== "chromium" && "touches are sent through Chromium's own protocol");

  test(`${path}: each card keeps its drawing, over undo, the rubber, another card and a reload`, async () => {
    const { context, page, errors } = await open(path), at = (x, y) => ink(page, x, y).then((c) => c[3] > 200);
    await take(page, "White");
    await draw(page, [200, 150], [500, 150]); await draw(page, [200, 250], [500, 250]);
    await page.click("#undo"); await settle(page); assert.deepEqual([await at(350, 150), await at(350, 250)], [true, false]);
    await page.keyboard.press("ControlOrMeta+Shift+z"); await settle(page); assert.equal(await at(350, 250), true);
    await take(page, "Rubber"); await draw(page, [350, 100], [350, 200]); assert.deepEqual([await at(350, 150), await at(350, 250)], [false, true]);
    await pick(page, second.id); await settle(page); assert.equal(await at(350, 250), false, "the other card is empty");
    assert.equal(await page.locator("#undo").isDisabled(), true, "and has nothing to undo");
    await take(page, "Blue"); await draw(page, [100, 500], [300, 500]);
    await page.fill("#words", "Mine");
    await page.reload(); await settle(page);
    assert.equal(await page.locator(`input[value="${second.id}"]`).isChecked(), true);
    assert.equal(await page.inputValue("#words"), "Mine"); assert.ok(near(await ink(page, 200, 500), rgb("Blue")));
    await pick(page, first.id); await settle(page); assert.equal(await at(350, 250), true);
    // Start over takes one card's drawing away, and undo brings it back.
    await page.click("#clear"); await settle(page); assert.equal(await at(350, 250), false); assert.equal(await page.locator("#hint").getAttribute("data-off"), null);
    await page.click("#undo"); await settle(page); assert.equal(await at(350, 250), true);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: a wish is picked from the list, or written, and one's own stays in the list`, async () => {
    const { context, page, errors } = await open(path), list = page.locator("#wishes"), rows = page.locator(".wish:visible"), current = page.locator(".wish[aria-current]");
    const opener = page.getByRole("button", { name: "Pick a wish" }), value = () => page.inputValue("#words"), isOpen = () => opener.getAttribute("aria-expanded").then((v) => v === "true");
    assert.equal(await list.isVisible(), false);
    for (const wish of [...wishes.slice(1), wishes[0]]) {
      await opener.click();
      assert.deepEqual(await rows.allTextContents(), wishes);
      await rows.getByText(wish, { exact: true }).click();
      assert.deepEqual([await value(), await isOpen(), await current.textContent()], [wish, false, wish]);
    }
    // Written on the line: the words that were there give way to what is typed.
    await page.getByRole("button", { name: "Write your own" }).click(); await page.keyboard.type("Hello Львів");
    assert.equal(await value(), "Hello Львів");
    await page.fill("#words", "One\nTwo\nThree"); assert.equal(await value(), "One\nTwo Three", "two lines");
    await opener.click(); assert.deepEqual(await rows.allTextContents(), [...wishes, "One\nTwo Three"]);
    await rows.nth(1).click(); assert.equal(await value(), wishes[1]);
    // By the keys alone: up from the second is the first, up again the last, which is one's own.
    await page.keyboard.press("Enter"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("Enter");
    assert.deepEqual([await value(), await isOpen()], ["One\nTwo Three", false]);
    await page.keyboard.press("Enter"); assert.equal(await isOpen(), true); await page.keyboard.press("Escape"); assert.equal(await isOpen(), false);
    assert.equal(await opener.evaluate((e) => e === document.activeElement), true);
    // A press on the picture folds the list, and draws nothing.
    await opener.click(); await draw(page, [500, 60]); assert.equal(await isOpen(), false); assert.equal((await ink(page, 500, 60))[3], 0);
    await draw(page, [500, 60]); assert.equal((await ink(page, 500, 60))[3], 255);
    assert.deepEqual(errors, []);
    // The focus that goes on closes it too.
    await opener.click(); await page.keyboard.press("End"); for (let i = 0; i < 8 && (await isOpen()); i++) await page.keyboard.press("Tab");
    assert.equal(await isOpen(), false);
    await context.close();
  });

  test(`${path}: every wish has its place on the card, and the list its place in the window`, async () => {
    for (const [width, height] of [[1440, 900], [375, 812], [320, 640], [844, 390]]) {
      const { context, page } = await open(path, { viewport: { width, height } }), size = `${width} x ${height}`;
      for (const words of [...wishes, "W".repeat(MAX_WORDS), "Щ".repeat(MAX_WORDS), "Hi"]) {
        await page.fill("#words", words);
        const { cut, off } = await page.evaluate(() => { const e = document.getElementById("words"), a = e.getBoundingClientRect(), b = document.querySelector(".line").getBoundingClientRect(); return { cut: e.scrollHeight - e.clientHeight, off: a.y + a.height / 2 - (b.y + b.height / 2) }; });
        assert.ok(cut <= 1, `${size}: ${words} is cut by ${cut}px`); assert.ok(Math.abs(off) <= 5, `${size}: ${words} stands ${off}px off the middle`);
      }
      await page.fill("#words", wishes[0]); assert.equal(await page.locator("#words").getAttribute("data-size"), "long", `${size}: an everyday wish is not written small`);
      await page.fill("#words", "Hi"); await page.click("#pick");
      const list = await page.locator("#wishes").boundingBox(), card = await page.locator("#card").boundingBox();
      assert.ok(list.x >= 0 && list.x + list.width <= width && list.y >= card.y - 1, `${size}: the list stays on the card`);
      await page.locator("#mine").scrollIntoViewIfNeeded(); await page.locator("#mine").click();
      assert.equal(await page.inputValue("#words"), "Hi", size);
      await context.close();
    }
  });

  test(`${path}: two windows with the page keep what is drawn in each`, async () => {
    const { context, page, errors } = await open(path), other = await context.newPage(), at = async (where, x, y) => (await ink(where, x, y))[3] > 200;
    await take(page, "White"); await draw(page, [200, 150], [500, 150]); await page.fill("#words", "From the first");
    await page.waitForTimeout(400);
    await other.goto(site.url + path); await pick(other, second.id); await take(other, "White"); await draw(other, [200, 600], [500, 600]); await other.waitForTimeout(400);
    await other.fill("#words", "From the second"); await other.waitForTimeout(400);
    // The first one goes on with its drawing, and is closed: of the rest it had nothing new to say.
    await draw(page, [200, 250], [500, 250]); await page.goto("about:blank");
    await other.reload(); await settle(other);
    assert.equal(await at(other, 350, 600), true); assert.equal(await other.inputValue("#words"), "From the second");
    await pick(other, first.id); await settle(other); assert.deepEqual([await at(other, 350, 150), await at(other, 350, 250)], [true, true]);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: where nothing can be kept, the card is made and sent all the same`, async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }), errors = [];
    await context.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new DOMException("no", "SecurityError"); } }); window.copied = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => void window.copied.push(text) } }); });
    const page = await context.newPage(); page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(site.url + path); await draw(page, [200, 150], [500, 150]); await page.waitForTimeout(400);
    assert.equal(readLink(new URL(await copy(page)).hash).strokes.length, 1);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: a link that was cut, or cannot be made, says so`, async () => {
    const whole = writeLink(SAMPLES[path][0], path).url, { context, page, errors } = await open(whole.slice(0, whole.length - 40));
    /** What is said has two lines, also where they are shortest: it moves nothing and covers nothing. */
    const isShort = async (where) => { for (const [width, height] of [[320, 640], [1024, 768], [1440, 900]]) { await where.setViewportSize({ width, height }); await settle(where); assert.ok(await where.locator("#said").evaluate((e) => e.scrollHeight <= e.clientHeight + 1), `${width} x ${height}: ${await where.locator("#said").innerText()}`); } };
    assert.match(await page.locator("#said[data-wrong]").innerText(), /its link was cut/); await isShort(page);
    assert.equal(await page.locator("#read").innerText(), SAMPLES[path][0].words, "what did arrive is shown");
    // No card at all: the page as it is for everybody.
    await page.goto(`${site.url}${path}#card=`); await page.locator("#send").waitFor();
    // The clipboard is refused: the link is there all the same.
    await page.evaluate(() => { window.noClipboard = true; }); await page.click("#send");
    await page.locator("#said[data-wrong] a").waitFor();
    assert.match(await page.locator("#said a").getAttribute("href"), /#card=/); await isShort(page);
    await page.evaluate(() => { window.noClipboard = false; }); await copy(page); await isShort(page);
    // As much ink as makes a long link, and more than a link can hold.
    for (const [strokes, said] of [[90, /^Copied\. Some chat apps cut links this long\./], [400, /^Too much ink/]]) {
      const scribble = Array.from({ length: strokes }, (_, i) => ({ ink: 1, size: 0, points: Array.from({ length: 12 }, (_, k) => ({ x: (i * 37 + k * 83) % 1000, y: (i * 91 + k * k * 47) % 1000 })) }));
      const full = await context.newPage();
      await full.addInitScript(([key, value]) => localStorage.setItem(key, value), [`doodl-cards:${path}`, JSON.stringify({ card: first.id, words: "", drawings: { [first.id]: writeLink({ card: first.id, words: "", strokes: scribble }, "").url } })]);
      await full.goto(site.url + path); await full.click("#send");
      await full.getByText(said).waitFor(); await isShort(full);
    }
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: without script the card stands complete, and offers no button that would do nothing`, async () => {
    const { context, page } = await open(path, { javaScriptEnabled: false });
    assert.ok(await page.locator("h1").isVisible());
    assert.ok(await page.locator("#picture").isVisible());
    assert.ok(await page.getByText("Drawing needs JavaScript").isVisible());
    assert.equal(await page.locator("button:visible, label:visible").count(), 0);
    await context.close();
  });
}

/** Made by the page as it was on its first day, 24 December 2026, with doodl-notes: a zigzag and "Hugs from Oslo". */
const FIRST_DAY =
  "#doodl=fVOxbtswEP0V47pStiSLTsWtyNIlyNCiRVNkoMmjRIQiBZKObRj69-IkJ3UzVBsf3909vne6gAlxkBkE6BC0W_uQMQGDV4zJBg-iYpB6OeKPG2CUHYK4wCE6ENDnPCax2cwNirnB2hcHs1Zh2Kg-2pQHmTbAINvsEAQ8YIzn1f3b1crEMKxuyoEBnsYQM-ovJK0u611R1UXNv5eN4K3g1Zpv6yeYGCwF4vcFrAYBfKtNq2pTlHvdFI2pZCFlyYud2kuuTbvfSgkMXqwnto7yaH0HDFQYBvQ07Ouhuyp6TC7QVUT5XyVV-USOWTySZjLmaHXuQVRNUzLo0XZ9BtGWJQM9xsVTFYNzv0CUE4MhaLJlwTCSUzJ2OLdK6FDlEJc35vNIzPuUvl1xmizdgdBPqUfMMD0zMNZ3GMdo5ydlUalWKw4M9uFEXU8g2pbBGcS2bNm73rqp_-rlNZ8YoMPFmAtk2ZFn9hVoBaiADtepDJSTKc1ZwAI9T9N1eW4CKodzbQ9qLOnbDcfxsxkHahiszwvvBII3d7O6tpnYAtxVM9DwN6Dd_cvY1R8Yu-ad8UzqQkINwkiXkEHKZzfvsLGOltgHj0BwDC-zl8YovtXv0M_Foe3b-XGUyubznOXeodcPS4aefidHi3mNykTEXno9x6KCC_FDd5kPCQTgSSrKbvoD";
for (const [path, greeting] of [["/christmas/", "Merry Christmas!"], ["/new-year/", "Happy New Year!"]]) test(`${path}: a link of the page's first day still shows its drawing`, async () => {
  const { context, page, errors } = await open(path + FIRST_DAY);
  await page.waitForFunction(() => window.doodlNotes?.host.shadowRoot.querySelector(".note:not([hidden]) canvas")?.getBoundingClientRect().width);
  const [note, picture] = await page.evaluate(() => [window.doodlNotes.host.shadowRoot.querySelector(".note:not([hidden]) canvas"), document.getElementById("picture")].map((e) => { const { x, y, right, bottom } = e.getBoundingClientRect(); return { x, y, right, bottom }; }));
  assert.ok(note.x >= picture.x && note.right <= picture.right && note.y >= picture.y && note.bottom <= picture.bottom, "it lies on the card");
  assert.equal(await page.locator("#read").innerText(), greeting);
  // A card's link that is opened in the same window is that card.
  await page.goto(writeLink(SAMPLES[path][0], site.url + path).url);
  await page.getByText(SAMPLES[path][0].words, { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});
