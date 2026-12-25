// The greeting pages in a browser: /christmas/ and /new-year/. Build first; the site is served from dist/.
// The promise of these pages is a card that somebody finishes by hand and that travels in a link, so that is what is
// tried here, with a mouse and with a finger.
import assert from "node:assert/strict";
import { after, before, test as run } from "node:test";
import * as playwright from "playwright";
import { SAMPLES } from "../scripts/greeting-samples.mjs";
import { serveDist } from "../scripts/serve-dist.mjs";
import { GREETINGS } from "../src/data/greetings.ts";
import { INKS, MAX_WORDS, PAPERS, readLink, writeLink } from "../src/design/greetings/link.js";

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
  if (options.javaScriptEnabled !== false && options.reducedMotion !== "no-preference") await ready(page);
  return { context, page, errors };
}
/** The desk is set, or the card that came stands complete. */
const ready = (page) => page.waitForFunction(() => document.documentElement.matches(".ready, .done"));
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
const stick = async (page, name) => { await page.getByRole("button", { name: "Stickers" }).click(); await page.locator(`#stickers button[aria-label="${name}"]`).click(); await settle(page); };
const letter = async (page, text) => { await page.getByRole("button", { name: "Text", exact: true }).click(); await page.fill("#type", text); await page.keyboard.press("Enter"); await page.waitForFunction(() => document.getElementById("typing").inert); await settle(page); };
/** The colour of the drawing at a place, as [red, green, blue, opacity]. */
const ink = (page, x, y) => page.evaluate(([a, b]) => { const c = document.getElementById(document.documentElement.classList.contains("got") ? "ink" : "canvas"); return [...c.getContext("2d").getImageData(Math.round((a / 1000) * c.width), Math.round((b / 1000) * c.height), 1, 1).data]; }, [x, y]);
const rgb = (name) => { const hex = INKS.find((one) => one.name === name).color; return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); };
const near = (got, want) => got[3] > 200 && want.every((v, i) => Math.abs(v - got[i]) < 12);
/** Press the button, and give the link that was copied. */
async function copy(page) {
  await page.click("#send");
  await page.waitForFunction(() => window.copied.length);
  return page.evaluate(() => window.copied.pop());
}
/** What the card on the desk has, as its link says it. */
const cardOf = async (page) => readLink(new URL(await copy(page)).hash);
/** Where the controls stand on the page, however far it is scrolled. */
const BOXES = () => [...document.querySelectorAll("h1, .pick, .pen, .size, .tool, .do, .tag button, #sign, .card, .picture, .said")].filter((e) => e.getClientRects().length).map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return [`${e.tagName}.${e.className}`, x + scrollX, y + scrollY, width, height]; });

for (const { path, wishes, cards, other } of GREETINGS) {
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
        assert.ok(side >= 240 && Math.abs(side - tall) < 1, `${what}: the picture is ${side} x ${tall}`);
        // A card that came is as large as the window allows: its height or its width is used.
        if (address === sent && height > 600) { const card = await page.locator("#card").boundingBox(); assert.ok(card.width >= width * 0.88 || card.height >= height * 0.77, `${what}: the card is only ${card.width} x ${card.height}`); }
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
      await stick(page, "Star"); await same("a sticker"); await letter(page, "Hey"); await same("a text");
      await page.click("#sign"); await same("the signature's field"); await page.fill("#name", "Mia"); await page.click("#signing .go"); await same("a signature");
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
    assert.deepEqual([came.card, came.words, came.things.length, came.whole], [second.id, "Hugs from Oslo\nand Львів", 2, true]);
    assert.equal(await page.locator("#said a").getAttribute("href"), link);
    assert.deepEqual(errors, []);
    await context.close();

    for (const options of FIREFOX ? [{}] : [{}, PHONE]) { // (Playwright's Firefox has no phone)
      const there = await open(link.slice(site.url.length), options), card = there.page;
      await settle(card);
      assert.equal(await card.title(), "A card for you");
      assert.equal(await card.locator("#read").innerText(), "Hugs from Oslo\nand Львів");
      assert.equal(await card.locator("#by").innerText(), "a secret artist", "nobody has signed it");
      assert.equal(await card.locator("#scene use").getAttribute("href"), `#card-${second.id}`);
      for (const [x, y] of [[450, 300], [600, 420], [450, 640]]) assert.ok(near(await ink(card, x, y), rgb("Red")), `the ink is at ${x} ${y}`);
      assert.equal((await ink(card, 450, 420))[3], 0, "and nowhere else");
      // The card is all there is, but for one line under it and one at the foot.
      assert.deepEqual(await card.evaluate(() => [...document.querySelectorAll("button, a, textarea, input, header, p")].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 1).map((e) => e.id || e.className || e.textContent)), ["again", "read", "reply if-came", "if-came", "doodl", "doodl-notes"]);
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
    const amount = () => page.evaluate(() => { const c = document.getElementById("ink"), { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 3; i < data.length; i += 16) if (data[i]) n++; return n; });
    const over = () => page.waitForFunction(() => document.documentElement.classList.contains("done"), null, { timeout: 20_000 });
    const ways = () => page.locator("#again, .reply").evaluateAll((all) => all.map((e) => e.checkVisibility({ visibilityProperty: true })));
    await page.locator("#read[data-wait]").waitFor({ state: "attached" }); assert.equal(await page.locator("#by[data-wait]").count(), 1, "the wish waits for the drawing, the signature for the wish");
    await page.waitForTimeout(2400);
    const early = await amount(); assert.deepEqual(await ways(), [false, false], "nothing asks for anything while it is drawn");
    await over(); const all = await amount();
    assert.ok(early > 0 && early < all, `${early} of ${all} after a moment`);
    assert.deepEqual(await ways(), [true, true]); assert.equal(await page.locator("[data-wait]").count(), 0);
    await page.click("#again"); await page.waitForTimeout(60);
    assert.ok((await amount()) < all / 2, "it starts from an empty card"); assert.deepEqual(await ways(), [false, false]);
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
    // A sticker is in hand when it is laid down: a finger moves it, and the page still stays.
    await page.locator(".stick").tap(); await page.locator('#stickers button[aria-label="Heart"]').tap(); await settle(page);
    const shared = async () => { await page.locator("#send").tap(); await page.waitForFunction(() => window.shared.length); return readLink(new URL(await page.evaluate(() => window.shared.pop())).hash).things; };
    const [, laid] = await shared(), top = await page.evaluate(() => scrollY), now = await page.locator("#canvas").boundingBox(); box.y = now.y;
    await touch("touchStart", laid.x, laid.y); for (let i = 1; i <= 10; i++) await touch("touchMove", laid.x + i * 10, laid.y + i * 20); await touch("touchEnd"); await settle(page);
    const things = await shared(); assert.equal(things.length, 2); assert.ok(Math.abs(things[1].x - laid.x - 100) < 4 && Math.abs(things[1].y - laid.y - 200) < 4, JSON.stringify(things[1]));
    assert.equal(await page.evaluate(() => scrollY), top);
    // The field for the signature is not covered by a keyboard: the name is not what has the focus.
    await page.locator("#sign").tap(); assert.equal(await page.evaluate(() => document.activeElement.id), "signing"); await page.locator("#signing .go").tap();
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
    await page.reload(); await ready(page); await settle(page);
    assert.equal(await page.locator(`input[value="${second.id}"]`).isChecked(), true);
    assert.equal(await page.inputValue("#words"), "Mine"); assert.ok(near(await ink(page, 200, 500), rgb("Blue")));
    await pick(page, first.id); await settle(page); assert.equal(await at(350, 250), true);
    // Start over takes one card's drawing away, and undo brings it back.
    await page.click("#clear"); await settle(page); assert.equal(await at(350, 250), false); assert.equal(await page.locator("#hint").getAttribute("data-off"), null);
    await page.click("#undo"); await settle(page); assert.equal(await at(350, 250), true);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: a sticker and a text are moved, resized, turned and taken away, and travel in the link`, async () => {
    const { context, page, errors } = await open(path); await pick(page, second.id); await take(page, "Red");
    await stick(page, "Heart"); let [heart] = (await cardOf(page)).things;
    // In hand from the start: a drag of it moves it, and draws nothing.
    await draw(page, [heart.x, heart.y], [300, 700]); let { things } = await cardOf(page);
    assert.equal(things.length, 1); assert.ok(Math.hypot(things[0].x - 300, things[0].y - 700) < 3, JSON.stringify(things)); [heart] = things;
    // By a corner it grows and keeps its proportions; the opposite corner stays.
    const corners = ({ x, y, width, turn }, sx, sy) => { const a = (turn * Math.PI) / 180, w = (sx * width) / 2, h = (sy * width * 0.92) / 2; return [x + w * Math.cos(a) - h * Math.sin(a), y + w * Math.sin(a) + h * Math.cos(a)]; };
    const [grip, held] = [corners(heart, 1, 1), corners(heart, -1, -1)]; await draw(page, grip, [grip[0] + (grip[0] - held[0]) / 2, grip[1] + (grip[1] - held[1]) / 2]);
    let [grown] = (await cardOf(page)).things; assert.ok(Math.abs(grown.width - heart.width * 1.5) < 5 && grown.turn === heart.turn, JSON.stringify(grown));
    corners(grown, -1, -1).forEach((v, i) => assert.ok(Math.abs(v - held[i]) < 4, "the other corner has moved"));
    // The knob over it turns it by a quarter.
    const side = await page.locator("#canvas").evaluate((e) => e.getBoundingClientRect().width), knob = (thing) => { const a = (thing.turn * Math.PI) / 180, r = (thing.width * 0.92) / 2 + (24 * 1000) / side; return [thing.x + r * Math.sin(a), thing.y - r * Math.cos(a)]; };
    const [kx, ky] = knob(grown); await draw(page, [kx, ky], [grown.x + (grown.y - ky), grown.y + (kx - grown.x)]);
    const [turned] = (await cardOf(page)).things; assert.ok(Math.abs(((turned.turn - grown.turn + 540) % 360) - 180 - 90) < 3, JSON.stringify([grown, turned]));
    // A stroke beside it lets it go, and then one over it is drawn on it. A tap takes it in hand again.
    await draw(page, [700, 100], [900, 100]); await draw(page, [turned.x - 40, turned.y], [turned.x + 40, turned.y]); assert.equal((await cardOf(page)).things.length, 3, "the pen draws on a sticker");
    await draw(page, [turned.x, turned.y + 60]); await page.keyboard.press("Delete"); ({ things } = await cardOf(page)); assert.deepEqual([things.length, things.some((thing) => "art" in thing)], [2, false]);
    await page.click("#undo"); assert.equal((await cardOf(page)).things.length, 3); await take(page, "Rubber"); await draw(page, [turned.x + 80, turned.y + 60], [turned.x + 60, turned.y + 60]); assert.equal((await cardOf(page)).things.filter((thing) => "art" in thing).length, 0, "the rubber takes it away");
    // A text gets the pen's colour, and another one while it is in hand; a double click opens it again.
    await take(page, "Red"); await letter(page, "З Новим роком"); await take(page, "Blue");
    let text = (await cardOf(page)).things.at(-1); assert.deepEqual([text.text, INKS[text.ink].name], ["З Новим роком", "Blue"]);
    const box = await page.locator("#canvas").boundingBox(); await page.mouse.dblclick(box.x + ((text.x + 60) / 1000) * box.width, box.y + ((text.y + 40) / 1000) * box.height);
    assert.equal(await page.inputValue("#type"), "З Новим роком"); await page.fill("#type", "Гоп!"); await page.keyboard.press("Enter"); await page.waitForFunction(() => document.getElementById("typing").inert); await settle(page);
    const link = await copy(page); text = readLink(new URL(link).hash).things.at(-1); assert.equal(text.text, "Гоп!");
    assert.ok((await ink(page, text.x + 20, text.y + 40))[3] > 0);
    const there = await open(link.slice(site.url.length)); await settle(there.page); const seen = async (where) => where.evaluate(() => { const c = document.getElementById(document.documentElement.classList.contains("got") ? "ink" : "canvas"), { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 128) n++; return n / (c.width * c.height); });
    await page.keyboard.press("Escape"); await settle(page); const [sent, came] = [await seen(page), await seen(there.page)]; assert.ok(sent > 0.01 && Math.abs(sent - came) < 0.002, `${sent} was sent, ${came} came`);
    assert.deepEqual([...errors, ...there.errors], []);
    await there.context.close(); await context.close();
  });

  test(`${path}: a signature is drawn or typed, stays for the next card, and travels`, async () => {
    const { context, page, errors } = await open(path), sign = page.getByRole("button", { name: "Sign the card" }), done = async () => { await page.click("#signing .go"); await settle(page); };
    const inked = (id, where = page) => where.evaluate((of) => { const c = document.getElementById(of); if (!c.width) return 0; const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 128) n++; return n; }, id);
    assert.ok(await page.getByText("Sign here").isVisible());
    await sign.click(); await settle(page); const pad = await page.locator("#pad").boundingBox(); await page.mouse.move(pad.x + 60, pad.y + 60); await page.mouse.down(); await page.mouse.move(pad.x + 160, pad.y + 110, { steps: 8 }); await page.mouse.move(pad.x + 300, pad.y + 50, { steps: 8 }); await page.mouse.up(); await done();
    assert.ok((await inked("sigInk")) > 50, "it is on the card"); assert.equal(await page.getByText("Sign here").evaluate((e) => getComputedStyle(e).opacity), "0");
    let card = await cardOf(page); assert.deepEqual([card.name, card.sign.length], ["", 1]);
    // It is on the next card too, and there after a reload.
    await pick(page, second.id); await page.reload(); await ready(page); await settle(page); assert.ok((await inked("sigInk")) > 50); assert.equal((await cardOf(page)).sign.length, 1);
    const drawn = await open((await copy(page)).slice(site.url.length)); await settle(drawn.page); assert.ok((await inked("sigInk", drawn.page)) > 50); assert.equal(await drawn.page.locator("#by").innerText(), ""); await drawn.context.close();
    // The last of the two counts.
    await sign.click(); await page.fill("#name", "  Оксана "); await done(); card = await cardOf(page); assert.deepEqual([card.name, card.sign.length, await inked("sigInk")], ["Оксана", 0, 0]);
    const typed = await open((await copy(page)).slice(site.url.length)); assert.deepEqual([await typed.page.locator("#by").innerText(), await typed.page.title()], ["Оксана", "A card from Оксана"]); await typed.context.close();
    await sign.click(); assert.equal(await page.inputValue("#name"), "Оксана"); await page.click("#unsign"); await done(); assert.equal((await cardOf(page)).name, ""); assert.ok(await page.getByText("Sign here").isVisible());
    // Who signed here has signed the other page's cards too.
    await sign.click(); await page.fill("#name", "Оксана"); await done(); await page.waitForTimeout(400); await page.goto(site.url + other.path); await ready(page); assert.equal((await cardOf(page)).name, "Оксана"); await page.goto(site.url + path); await ready(page);
    // Every name has its place, the widest too.
    for (const name of ["Bo", "Maximilian", "Anna and Christopher", "W".repeat(24)]) { await sign.click(); await page.fill("#name", name); await done(); const [by, whole] = [await page.locator("#by").boundingBox(), await page.locator("#card").boundingBox()]; assert.ok(by.x + by.width <= whole.x + whole.width && by.width < whole.width * 0.62, `${name}: ${by.width} of ${whole.width}`); }
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: the preview is what they will see, and the way back loses nothing`, async () => {
    const { context, page, errors } = await open(path); await draw(page, [200, 150], [500, 150]); await stick(page, "Star"); await page.fill("#words", "Look"); await page.click("#sign"); await page.fill("#name", "Mia"); await page.click("#signing .go");
    const link = await copy(page), there = await open(link.slice(site.url.length));
    await page.click("#preview"); await page.waitForFunction(() => document.documentElement.matches(".preview.done"));
    for (const where of [page, there.page]) { await settle(where); assert.deepEqual([await where.locator("#read").innerText(), await where.locator("#by").innerText(), (await ink(where, 350, 150))[3], await where.locator("#again").isVisible()], ["Look", "Mia", 255, true]); }
    assert.equal(await page.locator(".tray, .shelf, #words, #sign, header, .reply").locator("visible=true").count(), 0);
    await page.locator(".if-preview [data-send]").click(); await page.waitForFunction(() => window.copied.length); assert.equal(await page.evaluate(() => window.copied.pop()), link);
    await page.getByRole("button", { name: "Keep drawing" }).click(); await settle(page); assert.equal(await copy(page), link); assert.equal((await ink(page, 350, 150))[3], 255);
    await draw(page, [200, 850], [500, 850]); assert.equal((await cardOf(page)).things.length, 3);
    assert.deepEqual([...errors, ...there.errors], []);
    await there.context.close(); await context.close();
  });

  test(`${path}: a preview that is hurried, left halfway or played again is one preview`, async () => {
    const { context, page, errors } = await open(path, { reducedMotion: "no-preference" }); await ready(page);
    await draw(page, [200, 150], [500, 150], [500, 400], [200, 400]); await page.click("#sign"); await page.fill("#name", "Mia"); await page.click("#signing .go");
    await page.evaluate(() => { const b = document.getElementById("preview"); b.click(); b.click(); }); await page.waitForFunction(() => document.documentElement.classList.contains("preview")); await page.waitForTimeout(900);
    await page.evaluate(() => { const b = document.getElementById("back"); b.click(); b.click(); }); await page.waitForFunction(() => document.documentElement.classList.contains("make"));
    // Nothing of it goes on: the desk is as it was, and the signature is the maker's.
    await page.waitForTimeout(3500); assert.deepEqual(await page.evaluate(() => [document.documentElement.className.split(" ").sort().join(" "), document.querySelectorAll("[data-wait], .bit").length, document.getElementById("by").textContent]), ["js make ready", 0, "Mia"]);
    await page.click("#preview"); await page.waitForFunction(() => document.documentElement.matches(".preview.done"), null, { timeout: 15_000 });
    await page.click("#again"); await page.waitForFunction(() => !document.documentElement.classList.contains("done")); await page.waitForFunction(() => document.documentElement.matches(".preview.done"), null, { timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 640 }); await page.evaluate(() => { window.noClipboard = true; }); await page.locator(".if-preview [data-send]").click(); await page.locator("#said[data-wrong] a").waitFor();
    assert.ok(await page.locator("#said").evaluate((e) => e.scrollHeight <= e.clientHeight + 1), "what is said has its place"); await page.locator("#said a").scrollIntoViewIfNeeded(); assert.ok(await page.locator("#said a").isVisible());
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: a card with only a wish, or a sticker that this page does not know, arrives before it speaks`, async () => {
    for (const card of [{ card: first.id, words: "Hello" }, { card: first.id, words: "Hello", things: [{ art: 900, x: 500, y: 500, width: 200, turn: 0 }] }, { card: first.id }]) {
      const { context, page, errors } = await open(writeLink(card, path).url, { reducedMotion: "no-preference" });
      await page.locator("#by[data-wait]").waitFor({ state: "attached" }); await page.waitForTimeout(250); assert.equal(await page.locator("#read[data-wait]").count(), 1, "the wish waits until the card is there");
      await page.waitForFunction(() => document.documentElement.classList.contains("done"), null, { timeout: 8000 }); assert.deepEqual([await page.locator("#read").innerText(), errors], [card.words ?? "", []]);
      await context.close();
    }
  });

  test(`${path}: a sticker keeps its proportions and its size within limits, whatever its handles are put through`, async () => {
    const { context, page, errors } = await open(path); await stick(page, "Heart"); const one = async () => (await cardOf(page)).things[0], first = await one();
    const handle = ({ x, y, width, turn }, sx, sy) => { const a = (turn * Math.PI) / 180, w = (sx * width) / 2, h = (sy * width * 0.92) / 2; return [x + w * Math.cos(a) - h * Math.sin(a), y + w * Math.sin(a) + h * Math.cos(a)]; };
    // A side alone makes all of it larger. Over to the other side it is as small as it gets, and never gone or turned over.
    const [ex, ey] = handle(first, 1, 0), [wx, wy] = handle(first, -1, 0); await draw(page, [ex, ey], [ex + (ex - wx), ey + (ey - wy)]); const wide = await one(); assert.ok(Math.abs(wide.width - 2 * first.width) < 6, JSON.stringify([first, wide]));
    await draw(page, handle(wide, 1, 1), handle(wide, -1.6, -1.6)); const small = await one(); assert.equal(small.width, 40); assert.ok(Math.hypot(...handle(small, -1, -1).map((v, i) => v - handle(wide, -1, -1)[i])) < 4, "the other corner has moved");
    // Each of it is a step back.
    await page.click("#undo"); assert.deepEqual(await one(), wide); await page.click("#undo"); assert.deepEqual(await one(), first);
    // Under an open sheet the keys change nothing.
    await page.click("#pick"); await page.keyboard.press("Backspace"); await page.keyboard.press("ControlOrMeta+z"); await page.keyboard.press("Escape"); assert.deepEqual(await one(), first);
    // A text that is changed, coloured or emptied: each a step back too.
    await page.click("#clear"); await take(page, "Red"); await letter(page, "Hey 🎄"); await take(page, "Blue"); await page.click("#undo"); let text = await one(); assert.deepEqual([text.text, INKS[text.ink].name], ["Hey 🎄", "Red"]);
    const box = await page.locator("#canvas").boundingBox(), twice = () => page.mouse.dblclick(box.x + ((text.x + 40) / 1000) * box.width, box.y + ((text.y + 40) / 1000) * box.height);
    await twice(); await page.fill("#type", ""); await page.keyboard.press("Enter"); await page.waitForFunction(() => document.getElementById("typing").inert); assert.equal((await cardOf(page)).things.length, 0); await page.click("#undo"); assert.equal((await one()).text, "Hey 🎄");
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: the plain card has the colour one likes, and only that card`, async () => {
    const { context, page, errors } = await open(path), plain = cards.at(-1), papers = page.locator("#papers"), rect = (where, id) => where.evaluate((of) => getComputedStyle(document.querySelector(of)).getPropertyValue("--paper").trim(), id);
    assert.equal(await papers.isVisible(), false); await pick(page, plain.id); await papers.waitFor();
    // (The first of the strip is one page's own colour: a press on it changes nothing until another one was chosen.)
    for (const { name, color } of [...PAPERS.slice(2), PAPERS[1]]) { await page.locator(`.paper[title="${name}"]`).click(); assert.equal(await rect(page, "#scene"), color); }
    // On a light paper the hint is dark, and so is the pen that lies ready, until the visitor takes another.
    const pen = () => page.locator('input[name="pen"]:checked').getAttribute("aria-label"), hint = () => page.locator("#hint").evaluate((e) => e.style.getPropertyValue("--hint"));
    await page.locator('.paper[title="Snow"]').click(); assert.deepEqual([await pen(), await hint()], ["Coal", "#23264d"]); await page.locator('.paper[title="Rose"]').click(); assert.deepEqual([await pen(), await hint()], [plain.pen, ""]);
    await take(page, "Red"); await page.locator('.paper[title="Snow"]').click(); assert.equal(await pen(), "Red");
    await page.locator('.paper[title="Gold"]').click(); await pick(page, first.id); await papers.waitFor({ state: "hidden" }); assert.equal(await rect(page, "#scene"), "");
    await page.waitForTimeout(400); await page.reload(); await ready(page); await pick(page, plain.id); assert.equal(await page.locator('.paper[title="Gold"] input').isChecked(), true);
    const link = await copy(page), there = await open(link.slice(site.url.length)); assert.equal(await rect(there.page, "#scene"), PAPERS.find(({ name }) => name === "Gold").color);
    assert.deepEqual([...errors, ...there.errors], []);
    await there.context.close(); await context.close();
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
    await other.goto(site.url + path); await ready(other); await pick(other, second.id); await take(other, "White"); await draw(other, [200, 600], [500, 600]); await other.waitForTimeout(400);
    await other.fill("#words", "From the second"); await other.waitForTimeout(400);
    // The first one goes on with its drawing, and is closed: of the rest it had nothing new to say.
    await draw(page, [200, 250], [500, 250]); await page.goto("about:blank");
    await other.reload(); await ready(other); await settle(other);
    assert.equal(await at(other, 350, 600), true); assert.equal(await other.inputValue("#words"), "From the second");
    await pick(other, first.id); await settle(other); assert.deepEqual([await at(other, 350, 150), await at(other, 350, 250)], [true, true]);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`${path}: where nothing can be kept, the card is made and sent all the same`, async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }), errors = [];
    await context.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new DOMException("no", "SecurityError"); } }); window.copied = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => void window.copied.push(text) } }); });
    const page = await context.newPage(); page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(site.url + path); await ready(page); await draw(page, [200, 150], [500, 150]); await page.waitForTimeout(400);
    assert.equal((await cardOf(page)).things.length, 1);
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
    await page.goto(`${site.url}${path}#card=`); await page.locator("#send").waitFor(); await ready(page);
    // The clipboard is refused: the link is there all the same.
    await page.evaluate(() => { window.noClipboard = true; }); await page.click("#send");
    await page.locator("#said[data-wrong] a").waitFor();
    assert.match(await page.locator("#said a").getAttribute("href"), /#card=/); await isShort(page);
    await page.evaluate(() => { window.noClipboard = false; }); await copy(page); await isShort(page);
    // As much ink as makes a long link, and more than a link can hold.
    for (const [strokes, said] of [[90, /^Copied\. Some chat apps cut links this long\./], [400, /^Too much ink/]]) {
      const scribble = Array.from({ length: strokes }, (_, i) => ({ ink: 1, size: 0, points: Array.from({ length: 12 }, (_, k) => ({ x: (i * 37 + k * 83) % 1000, y: (i * 91 + k * k * 47) % 1000 })) }));
      const full = await context.newPage();
      await full.addInitScript(([key, value]) => localStorage.setItem(key, value), [`doodl-cards:${path}`, JSON.stringify({ card: first.id, words: "", pictures: { [first.id]: writeLink({ card: first.id, things: scribble }, "").url } })]);
      await full.goto(site.url + path); await ready(full); await full.click("#send");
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
