// The greeting pages in a browser: /christmas/ and /new-year/. Build first; the site is served from dist/.
// The promise of these pages is a card that somebody finishes by hand and that travels in a link, so that is what is
// tried here, with a mouse and with a finger.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test as run } from "node:test";
import * as playwright from "playwright";
import { SAMPLES } from "../scripts/greeting-samples.mjs";
import { serveDist } from "../scripts/serve-dist.mjs";
import { GREETINGS } from "../src/data/greetings.ts";
import { INKS, MAX_WORDS, PAPERS, readLink, writeLink } from "../src/design/greetings/link.js";
import { READY } from "../src/design/greetings/ready.js";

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
/** A card that came slides in: until it stands still, a place measured on it is not where it will be. */
const arrived = (page) => page.waitForFunction(() => document.querySelector(".card").getAnimations().every(({ playState }) => playState === "finished"));
/** Take the snow off a card that came, by a key. */
async function uncover(page) { await page.locator(".cover canvas").press("Enter"); await page.locator(".cover").waitFor({ state: "detached" }); }
/** Press the button, and give the link that was copied. */
async function copy(page) {
  await page.click("#send");
  await page.waitForFunction(() => window.copied.length);
  return page.evaluate(() => window.copied.pop());
}
/** What the card on the desk has, as its link says it. */
const cardOf = async (page) => readLink(new URL(await copy(page)).hash);
/** Where the controls stand on the page, however far it is scrolled. */
const BOXES = () => [...document.querySelectorAll("h1, #south, .pick, .pen, .size, .tile, .tool, .do, .tag button, #sign, .card, .picture, .said")].filter((e) => e.getClientRects().length).map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return [`${e.tagName}.${e.className}`, x + scrollX, y + scrollY, width, height]; });

for (const greeting of GREETINGS) {
  const { path, wishes, cards, other } = greeting, [first, second] = cards;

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
      await page.click("#undo"); await same("undo"); await page.click("#redo"); await same("redo");
      await take(page, "Move and change"); await same("the hand"); await page.click("#idle"); await same("the ideas"); await page.locator(".idea").first().click(); await same("an idea"); await page.keyboard.press("Escape");
      await page.click("#clear"); await same("the bin"); await page.locator("#said button").click(); await same("a reset"); await page.locator("#said button").click(); await same("the way back from it");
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
      assert.deepEqual(await card.evaluate(() => [...document.querySelectorAll("button, a, textarea, input, header, p")].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 1).map((e) => e.id || e.className || e.textContent)), ["again", "read", "reply", "film", "if-came", "doodl", "doodl-notes"]);
      assert.equal(card.url(), link, "the address is still the whole card, to be passed on");
      // The way to answer is the same desk, with this card on it.
      await card.getByRole("link", { name: "Draw one back" }).click();
      await card.locator("#send").waitFor(); await ready(card);
      assert.ok(card.url().startsWith(`${site.url}${path}#back=${second.id}.`)); assert.equal(await card.locator("#theirs").isVisible(), true);
      assert.deepEqual(there.errors, []);
      await there.context.close();
    }
  });

  test(`${path}: a card that came is drawn stroke by stroke, and again when asked`, async () => {
    const sample = SAMPLES[path][2], { context, page, errors } = await open(writeLink(sample, path).url, { reducedMotion: "no-preference" });
    const amount = () => page.evaluate(() => { const c = document.getElementById("ink"), { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 3; i < data.length; i += 16) if (data[i]) n++; return n; });
    const over = () => page.waitForFunction(() => document.documentElement.classList.contains("done"), null, { timeout: 20_000 });
    const ways = () => page.locator("#again, a.reply").evaluateAll((all) => all.map((e) => e.checkVisibility({ visibilityProperty: true })));
    await page.locator("#read[data-wait]").waitFor({ state: "attached" }); assert.equal(await page.locator("#by[data-wait]").count(), 1, "the wish waits for the drawing, the signature for the wish");
    await uncover(page); await page.waitForTimeout(1500);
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
    // A phone that takes too long over a GIF wants a second press for its menu: the button says so until the card is another one.
    await page.evaluate(() => { Object.defineProperty(navigator, "canShare", { value: () => true }); }); const gif = page.locator(".acts.if-make [data-film]"); await gif.tap(); await gif.getByText("Save").waitFor({ timeout: 60_000 });
    await page.locator("h1").tap(); await settle(page); assert.equal(await gif.innerText(), "Save"); await page.locator("#sign").tap(); await page.fill("#name", "Mia"); assert.equal(await gif.innerText(), "GIF");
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
      await uncover(page); await page.waitForFunction(() => document.documentElement.classList.contains("done"), null, { timeout: 8000 }); assert.deepEqual([await page.locator("#read").innerText(), errors], [card.words ?? "", []]);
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

  test(`${path}: a card that came lies under something to wipe off: with the mouse, a key, or by itself`, async () => {
    const sent = writeLink(SAMPLES[path][2], path).url, amount = (page) => page.evaluate(() => { const c = document.getElementById("ink"), { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); return data.some((v) => v > 0); }), isDone = (page) => page.waitForFunction(() => document.documentElement.classList.contains("done"), null, { timeout: 20_000 });
    for (const options of [{}, { viewport: { width: 375, height: 812 } }]) {
      const { context, page, errors } = await open(sent, { reducedMotion: "no-preference", ...options }), layer = page.locator(".cover"); await layer.waitFor(); await arrived(page); const box = await page.locator("#picture").boundingBox(), to = (x, y, steps = 12) => page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps });
      assert.equal(await amount(page), false, "nothing of the drawing is given away"); assert.equal(await page.locator("#again").isVisible(), false);
      // A press on it opens a hole, and no more; a few strokes across are enough, long before all of it is off.
      const left = (x, y) => page.locator(".cover canvas").evaluate((c, [a, d]) => c.getContext("2d").getImageData(Math.round(a * c.width), Math.round(d * c.height), 1, 1).data[3], [x, y]);
      await to(0.5, 0.5); await page.mouse.down(); await page.mouse.up(); assert.deepEqual([await left(0.5, 0.5), await left(0.5, 0.8)], [0, 255], "where it is wiped, nothing of it is left"); await page.waitForTimeout(700); assert.equal(await layer.count(), 1);
      await to(0.1, 0.15); await page.mouse.down(); for (const [x, y] of [[0.9, 0.2], [0.1, 0.38], [0.9, 0.52], [0.1, 0.7], [0.9, 0.85]]) await to(x, y); await page.mouse.up(); await layer.waitFor({ state: "detached" }); await isDone(page); assert.equal(await amount(page), true);
      // It is not put back when the card is played again.
      await page.click("#again"); assert.equal(await layer.count(), 0); await isDone(page); assert.deepEqual(errors, []); await context.close();
    }
    const key = await open(sent, { reducedMotion: "no-preference" }); await uncover(key.page); await isDone(key.page); assert.deepEqual(key.errors, []); await key.context.close();
    // Nor does it stay for whoever only presses: a second press where it is clear opens it, and so does a screen reader's, which has no pointer.
    const taps = await open(sent, { reducedMotion: "no-preference" }); await taps.page.locator(".cover canvas").click(); await taps.page.waitForTimeout(200); assert.equal(await taps.page.locator(".cover").count(), 1); await taps.page.locator(".cover canvas").click(); await taps.page.locator(".cover").waitFor({ state: "detached", timeout: 3000 }); await taps.context.close();
    const reader = await open(sent, { reducedMotion: "no-preference" }); await reader.page.locator(".cover canvas").evaluate((c) => c.click()); await reader.page.locator(".cover").waitFor({ state: "detached", timeout: 3000 }); await reader.context.close();
    // A browser that has no moves in between to tell of: the one it tells of counts.
    const plain = await open(path, { reducedMotion: "no-preference" }); await plain.context.addInitScript(() => { PointerEvent.prototype.getCoalescedEvents = () => []; }); const fresh = await plain.context.newPage(); await fresh.goto(site.url + sent); await fresh.locator(".cover").waitFor(); await arrived(fresh); const area = await fresh.locator("#picture").boundingBox();
    await fresh.mouse.move(area.x + 30, area.y + 0.2 * area.height); await fresh.mouse.down(); for (const y of [0.2, 0.38, 0.55, 0.72, 0.88]) for (const x of [0.08, 0.92]) await fresh.mouse.move(area.x + x * area.width, area.y + y * area.height, { steps: 5 }); await fresh.locator(".cover").waitFor({ state: "detached", timeout: 2500 }); await fresh.mouse.up(); await plain.context.close();
    // Whoever only looks at it sees the card too, a little later. And with less motion there is nothing to wipe.
    const idle = await open(sent, { reducedMotion: "no-preference" }); await idle.page.locator(".cover").waitFor(); await idle.page.locator(".cover").waitFor({ state: "detached", timeout: 12_000 }); await isDone(idle.page); await idle.context.close();
    const calm = await open(sent); assert.equal(await calm.page.locator(".cover").count(), 0); assert.equal(await amount(calm.page), true); await calm.context.close();
    // The preview shows it, and takes it off by itself; the way back takes it away.
    const desk = await open(path, { reducedMotion: "no-preference" }); await ready(desk.page); await draw(desk.page, [200, 150], [500, 150]); await desk.page.click("#preview"); await desk.page.locator(".cover").waitFor(); await desk.page.click("#back"); await desk.page.waitForFunction(() => document.documentElement.classList.contains("make")); assert.equal(await desk.page.locator(".cover").count(), 0); await desk.page.waitForTimeout(700); await desk.page.click("#preview"); await isDone(desk.page); assert.deepEqual(desk.errors, []); await desk.context.close();
  });

  test(`${path}: a card is answered with one that has it clipped on, and both travel`, async () => {
    const theirs = { ...SAMPLES[path][1], name: "Nadia" }, came = await open(writeLink(theirs, path).url), { page } = came, desk = async () => { await page.waitForFunction(() => document.documentElement.matches(".make.ready")); await settle(page); };
    const painted = (where) => where.locator("#theirs canvas").evaluate((c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v) => v > 0)), same = ({ card, paper, things }) => [card, paper ?? 0, JSON.stringify(things)];
    await page.click("#reply"); await desk(); assert.match(await page.locator(".words p").first().innerText(), /^Nadia drew you a card\./); assert.match(await page.locator("#said").innerText(), /^Send the link back to Nadia\./);
    // It is the same card, new, with theirs beside it.
    assert.equal(await page.locator(`input[value="${theirs.card}"]`).isChecked(), true); assert.equal(await painted(page), true); assert.equal((await cardOf(page)).things.length, 0); assert.equal(await page.inputValue("#words"), "Thank you! Here is one back.");
    await take(page, "Red"); await draw(page, [300, 700], [600, 700]); const link = await copy(page), sent = readLink(new URL(link).hash); assert.deepEqual([sent.card, sent.things.length, sent.whole], [theirs.card, 1, true]); assert.deepEqual(same(sent.to), same(readLink(writeLink(theirs, "").url)));
    // Another card keeps theirs, and so does a reload. The desk for one's own cards knows nothing of it.
    await pick(page, first.id); assert.equal((await cardOf(page)).to.card, theirs.card); await pick(page, theirs.card); await page.waitForTimeout(400); await page.reload(); await desk(); assert.equal((await cardOf(page)).things.length, 1); assert.equal((await cardOf(page)).to.card, theirs.card);
    const own = await came.context.newPage(); await own.goto(site.url + path); await ready(own); assert.equal(await own.locator("#theirs").isVisible(), false); await own.click("#send"); await own.waitForFunction(() => window.copied.length); const alone = readLink(new URL(await own.evaluate(() => window.copied.pop())).hash); assert.deepEqual([alone.things.length, alone.to], [0, undefined]); await own.close();
    // The preview has it, and whoever gets the answer sees their own card on it, and can answer again.
    await page.click("#preview"); await page.waitForFunction(() => document.documentElement.matches(".preview.done")); assert.equal(await page.locator("#theirs").isVisible(), true); assert.equal(await page.locator("#unclip").isVisible(), false); await page.click("#back"); await settle(page); assert.equal(await page.locator("#theirs").isVisible(), true);
    const there = await open(link.slice(site.url.length)); assert.deepEqual([await there.page.locator("#theirs").isVisible(), await painted(there.page), await there.page.locator("#theirs use").getAttribute("href")], [true, true, `#card-${theirs.card}`]); const next = readLink(new URL(await there.page.locator("#reply").evaluate((a) => a.href)).hash); assert.deepEqual([next.card, next.things.length, next.to], [theirs.card, 1, undefined]); assert.deepEqual(there.errors, []); await there.context.close();
    // Taken off, it stays behind.
    await page.click("#unclip"); await page.locator("#theirs").waitFor({ state: "hidden" }); assert.equal((await cardOf(page)).to, undefined);
    assert.deepEqual(came.errors, []); await came.context.close();
    // Names come out of a link that anybody can have made: none is left blank, and none is too wide for its place.
    const back = (card) => writeLink(card, path).url.replace("#card=", "#back=");
    for (const [name, says] of [["   ", /^Somebody drew you a card\./], ["W".repeat(24), /^W{24} drew you a card\./], ["Maximilian", /^Maximilian drew/], ["<b>Bo</b>", /^<b>Bo<\/b> drew/]]) {
      const { context, page: one, errors } = await open(back({ ...theirs, name })); assert.match(await one.locator(".words p").first().innerText(), says);
      for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768], [375, 812], [320, 640]]) { await one.setViewportSize({ width, height }); await settle(one); assert.ok(await one.locator("#said").evaluate((e) => e.scrollHeight <= e.clientHeight + 1), `${name} at ${width} x ${height}: ${await one.locator("#said").innerText()}`); assert.equal(await one.evaluate(() => document.documentElement.scrollWidth), width); }
      assert.deepEqual(errors, []); await context.close();
    }
    // The plain card's colours can all be pressed beside it, and stay where they are when it is taken off.
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1020, height: 700 }, { width: 375, height: 812 }, { width: 320, height: 640 }]) {
      const { context, page: one } = await open(back({ card: cards.at(-1).id }), { viewport }), where = () => one.locator(".paper").evaluateAll((all) => all.map((e) => { e.scrollIntoView({ block: "center" }); const { x, y, width, height } = e.getBoundingClientRect(); return [e.contains(document.elementFromPoint(x + width / 2, y + height / 2)), x, width]; })), was = await where();
      assert.ok(was.length === PAPERS.length - 1 && was.every(([free, x, width]) => free && x >= 0 && x + width <= viewport.width), `${viewport.width}: ${JSON.stringify(was)}`); await one.click("#unclip"); await one.locator("#theirs").waitFor({ state: "hidden" }); assert.deepEqual(await where(), was); await context.close();
    }
    // Two windows, two answers: the one that goes on keeps all that it had.
    const [one, two] = await (async () => { const { context, page: a } = await open(back(theirs)), b = await context.newPage(); return [a, b]; })(); await take(one, "Red"); await draw(one, [300, 700], [600, 700]); await one.fill("#words", "Ours"); await one.waitForTimeout(400);
    await two.goto(site.url + back({ card: second.id })); await ready(two); await draw(two, [300, 800], [600, 800]); await two.waitForTimeout(400); await pick(one, first.id === theirs.card ? second.id : first.id); await draw(one, [300, 200], [600, 200]); await one.waitForTimeout(400); await one.reload(); await ready(one); await settle(one);
    assert.equal(await one.inputValue("#words"), "Ours"); assert.equal((await cardOf(one)).things.length, 1); await pick(one, theirs.card); assert.equal((await cardOf(one)).things.length, 1, "the first card of it is still there"); await one.context().close();
    // Another card to answer is another desk; a card that this page does not have is none to answer.
    const other = await open(writeLink({ card: second.id, things: [] }, path).url.replace("#card=", "#back=")); assert.equal((await cardOf(other.page)).to.card, second.id); await other.context.close();
    const odd = await open(`${path}#back=nothing.AgAAAAAA`); assert.equal(await odd.page.locator("#theirs").isVisible(), false); assert.equal((await cardOf(odd.page)).to, undefined); assert.deepEqual(odd.errors, []); await odd.context.close();
  });

  test(`${path}: a ready drawing is drawn on the card with one press, and goes with another`, async () => {
    const { context, page, errors } = await open(path), idea = (i) => page.locator(".idea").nth(i), pressed = () => page.locator(".idea").evaluateAll((all) => all.map((e) => e.getAttribute("aria-pressed") === "true")), count = async () => (await cardOf(page)).things.length;
    const [a, b] = READY[first.id].map(({ things }) => things.length), painted = (i) => idea(i).locator("canvas").evaluate((c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v) => v > 0));
    await page.click("#idle"); await settle(page); assert.deepEqual(await page.locator(".idea .name").allTextContents(), READY[first.id].map(({ name }) => name)); assert.deepEqual([await painted(0), await painted(3)], [true, true]);
    // The list stays open, so that two of them can be tried together.
    await idea(0).click(); await settle(page); assert.deepEqual(await pressed(), [true, false, false, false]); await idea(1).click(); await settle(page); assert.deepEqual(await pressed(), [true, true, false, false]); assert.equal(await count(), a + b);
    await page.click("#idle"); await idea(0).click(); await settle(page); assert.deepEqual(await pressed(), [false, true, false, false]); assert.equal(await count(), b);
    await page.click("#undo"); assert.equal(await count(), a + b); await page.click("#clear"); await page.click("#idle"); assert.deepEqual(await pressed(), [false, false, false, false]);
    // On light paper white ink would not be seen.
    const plain = cards.at(-1), white = READY[plain.id].findIndex(({ things }) => things.some(({ ink: one }) => one === 0)); await pick(page, plain.id); await page.locator('.paper[title="Snow"]').click(); await page.click("#idle"); await idea(white).click(); await settle(page);
    const { things } = await cardOf(page); assert.ok(things.length > 0 && things.every((thing) => thing.ink !== 0));
    assert.deepEqual(errors, []); await context.close();

    // Drawn before one's eyes; whoever does not wait for it has all of it.
    const live = await open(path, { reducedMotion: "no-preference" }); await ready(live.page); await live.page.click("#idle"); await live.page.locator(".idea").nth(0).click(); assert.equal(await live.page.locator("canvas.leaving").count(), 1); assert.equal((await cardOf(live.page)).things.length, a); assert.equal(await live.page.locator("canvas.leaving").count(), 0);
    await live.page.click("#idle"); await live.page.locator(".idea").nth(1).click(); await pick(live.page, second.id); assert.equal((await cardOf(live.page)).things.length, 0, "it belongs to the card it was meant for"); await pick(live.page, first.id); assert.equal((await cardOf(live.page)).things.length, a + b);
    // Whoever leaves in the middle of it finds it there.
    await pick(live.page, second.id); await live.page.click("#idle"); await live.page.locator(".idea").nth(0).click(); await live.page.reload(); await ready(live.page); assert.equal((await cardOf(live.page)).things.length, READY[second.id][0].things.length);
    assert.deepEqual(live.errors, []); await live.context.close();
  });

  test(`${path}: what is on the card is taken in hand, and changed with a tap`, async () => {
    for (const options of [{}, { viewport: { width: 375, height: 812 } }]) {
      const { context, page, errors } = await open(path, options), bar = page.locator("#handy"), things = async () => (await cardOf(page)).things, at = async (id) => { const { x, y } = await page.locator(`#${id}`).boundingBox(); return [x, y]; };
      assert.equal(await bar.isVisible(), false); await stick(page, "Heart"); await bar.waitFor(); const [heart] = await things();
      // Larger, larger, smaller: the next press finds the button where it was.
      const place = await at("larger"); await page.click("#larger"); await page.click("#larger"); assert.deepEqual(await at("larger"), place); let [now] = await things(); assert.ok(Math.abs(now.width - heart.width * 1.18 ** 2) < 3 && Math.hypot(now.x - heart.x, now.y - heart.y) < 3, JSON.stringify([heart, now]));
      await page.click("#smaller"); [now] = await things(); assert.ok(Math.abs(now.width - heart.width * 1.18) < 3); assert.equal(await page.locator("#change").isVisible(), false, "there is no text to change");
      for (let i = 0; i < 16; i++) await page.click("#larger"); assert.ok((await things())[0].width < 1600); for (let i = 0; i < 30; i++) await page.click("#smaller"); assert.ok((await things())[0].width >= 36); await page.click("#undo"); await settle(page);
      // One more of it, and that one is in hand; the arrows move it, and a key takes it away.
      await page.click("#copy"); assert.deepEqual(await at("larger"), place); let [one, two] = await things(); assert.deepEqual([two.art, two.width], [one.art, one.width]); assert.ok(Math.hypot(two.x - one.x, two.y - one.y) > 40);
      await page.keyboard.press("ArrowRight"); await page.keyboard.press("Shift+ArrowDown"); const [, moved] = await things(); assert.deepEqual([moved.x - two.x, moved.y - two.y], [8, 40]);
      await page.keyboard.press("ControlOrMeta+d"); assert.equal((await things()).length, 3); await page.click("#drop"); assert.equal((await things()).length, 2); assert.equal(await bar.isVisible(), false);
      // A menu that is opened over the picture does not hide the bar for good, and a key pressed in the bar leaves the focus where one can go on from.
      await stick(page, "Star"); await bar.waitFor(); const canvas = await page.locator("#canvas").boundingBox(); await page.mouse.click(canvas.x + 20, canvas.y + 20, { button: "right" }); await page.waitForTimeout(250); assert.equal(await bar.isVisible(), true);
      await page.locator("#larger").focus(); await page.keyboard.press("Backspace"); await page.waitForFunction(() => document.activeElement.id === "undo"); assert.equal((await things()).length, 2);
      // The hand takes hold of a stroke too, moves it, and a pen that is taken then gives it its colour.
      await page.click("#clear"); await take(page, "Red"); await draw(page, [200, 300], [600, 300]); await letter(page, "Hey"); await page.keyboard.press("Escape"); await take(page, "Move and change"); await draw(page, [400, 300], [400, 700]);
      [one] = await things(); assert.ok(one.points.every(({ y }) => Math.abs(y - 700) < 6), JSON.stringify(one.points)); await bar.waitFor(); await take(page, "Blue"); await page.locator('.size[title="Broad"]').click(); [one] = await things(); assert.deepEqual([INKS[one.ink].name, one.size], ["Blue", 2]);
      await take(page, "Move and change"); await page.click("#front"); assert.deepEqual((await things()).map((thing) => "text" in thing), [true, false]);
      // An empty place lets it go, and nothing is drawn there.
      await draw(page, [900, 60]); assert.equal(await bar.isVisible(), false); assert.equal((await things()).length, 2);
      // The bar stays in the picture, wherever the thing is.
      const picture = await page.locator("#picture").boundingBox(); await stick(page, "Heart"); let [x, y] = (([thing]) => [thing.x, thing.y])((await things()).slice(-1));
      for (const to of [[60, 60], [950, 60], [950, 950], [60, 950]]) { await draw(page, [x, y], to); [x, y] = to; const box = await bar.boundingBox(); assert.ok(box.x >= picture.x && box.y >= picture.y && box.x + box.width <= picture.x + picture.width && box.y + box.height <= picture.y + picture.height, `at ${to}: ${JSON.stringify([box, picture])}`); }
      // A text is opened by the bar.
      await letter(page, "Hello"); await page.click("#change"); assert.equal(await page.inputValue("#type"), "Hello"); await page.fill("#type", "Bye"); await page.keyboard.press("Enter"); await page.waitForFunction(() => document.getElementById("typing").inert); await settle(page); assert.equal((await things()).at(-1).text, "Bye");
      assert.deepEqual(errors, []); await context.close();
    }
  });

  test(`${path}: the bin takes the drawing, then the wish and the paper, and all of it can be taken back`, async () => {
    const { context, page, errors } = await open(path), bin = page.getByRole("button", { name: "Start over" }), offer = (name) => page.locator("#said").getByRole("button", { name }), plain = cards.at(-1); assert.equal(await bin.isDisabled(), true, "there is nothing to throw away yet");
    await pick(page, plain.id); await page.locator('.paper[title="Snow"]').click(); assert.equal(await bin.isDisabled(), false); await take(page, "Red"); await draw(page, [200, 200], [500, 200]); await stick(page, "Star"); await page.fill("#words", "Mine"); await page.click("#sign"); await page.fill("#name", "Mia"); await page.click("#signing .go");
    // One press costs the drawing alone, and undo has it.
    const before = await cardOf(page); await bin.click(); await settle(page); assert.deepEqual(await cardOf(page), { ...before, things: [] }); await page.click("#undo"); await settle(page); assert.deepEqual(await cardOf(page), before);
    // The rest goes when one says so, but not the signature.
    await bin.click(); await offer("Reset the rest too").click(); await settle(page); let now = await cardOf(page); assert.deepEqual([now.things, now.paper, now.words, now.name], [[], 0, wishes[0], "Mia"], "the signature stays"); assert.equal(await bin.isDisabled(), true);
    await page.fill("#words", "Mine"); await bin.click(); assert.equal(await page.inputValue("#words"), wishes[0], "with nothing drawn it is the first press"); await offer("Bring mine back").click(); assert.equal(await page.inputValue("#words"), "Mine");
    await bin.click(); await offer("Bring mine back").waitFor(); await pick(page, first.id); assert.equal(await offer("Bring mine back").count(), 0, "the offer was for that card");
    // A card with its own wish and paper has nothing more to reset.
    await draw(page, [200, 200], [500, 200]); await bin.click(); await settle(page); assert.equal(await page.locator("#said button").count(), 0); now = await cardOf(page); assert.deepEqual(now.things, []);
    assert.deepEqual(errors, []); await context.close();
  });

  test(`${path}: a step back and forth lie under the thumb, and nothing there takes a card away`, async () => {
    const { context, page, errors } = await open(path, PHONE), count = async () => { await page.locator("#send").tap(); await page.waitForFunction(() => window.shared.length); return readLink(new URL(await page.evaluate(() => window.shared.pop())).hash).things.length; }, off = () => page.evaluate(() => ["undo", "redo"].map((id) => document.getElementById(id).disabled));
    assert.deepEqual(await off(), [true, true]);
    await draw(page, [200, 200], [500, 200]); await draw(page, [200, 400], [500, 400]); assert.deepEqual(await off(), [false, true]);
    await page.locator("#undo").tap(); await settle(page); assert.deepEqual(await off(), [false, false]); assert.equal(await count(), 1); await page.locator("#redo").tap(); await settle(page); assert.equal(await count(), 2); assert.deepEqual(await off(), [false, true]);
    assert.deepEqual(await page.locator(".tag button").evaluateAll((all) => all.map(({ id }) => id)), ["pick", "write", "undo", "redo"]);
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 812 }); await settle(page);
      for (const { id, box } of await page.locator(".tag button").evaluateAll((all) => all.map((one) => { const { x, right, width: w, height: h } = one.getBoundingClientRect(); return { id: one.id, box: [x, right, w, h] }; }))) assert.ok(box[0] >= 0 && box[1] <= width && box[2] >= 42 && box[3] >= 44, `${id} at ${width}: ${box}`);
    }
    assert.equal(await page.locator("#phone").isVisible(), false, "a phone needs no phone"); assert.deepEqual(errors, []); await context.close();
  }, FIREFOX && "Playwright's Firefox has no phone");

  /** The phone view of a page: its switch, the page on the phone, and a wait until that has all that lay on the desk. */
  const phoneOf = (page) => { const glass = page.frameLocator(".booth iframe"); return { turn: page.getByRole("switch", { name: "Phone view" }), glass, met: () => glass.locator("html.ready main:not([inert])").waitFor({ timeout: 20_000 }), gone: () => page.locator(".booth").waitFor({ state: "detached" }) }; };
  /** A stroke of the mouse on the phone, `at` a part of the picture's height. */
  async function drawThere(page, glass, at) { const box = await glass.locator("#canvas").boundingBox(), y = box.y + box.height * at; await page.mouse.move(box.x + box.width * 0.2, y); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.6, y, { steps: 6 }); await page.mouse.up(); }

  test(`${path}: nothing that is made is lost between the desk and the phone`, async () => {
    // A browser that can keep nothing more, and still has an older card.
    const { context, page, errors } = await open(path), { turn, glass, met, gone } = phoneOf(page), plain = cards.at(-1); await page.fill("#words", "Old"); await page.reload(); await ready(page); assert.equal(await page.inputValue("#words"), "Old");
    const full = () => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; }; await context.addInitScript(full); await page.evaluate(full);
    await pick(page, plain.id); await page.locator('.paper[title="Snow"]').click(); await take(page, "Red"); await draw(page, [200, 200], [500, 200]); await page.fill("#words", "New"); await page.click("#sign"); await page.fill("#name", "Mia"); await page.click("#signing .go");
    const before = await cardOf(page); await turn.click(); await met(); assert.deepEqual([await glass.locator("#words").inputValue(), await glass.locator(".pick :checked").inputValue()], ["New", plain.id]); await turn.click(); await gone(); assert.deepEqual(await cardOf(page), before);
    // Put away before it has loaded; and pressed twice.
    await turn.click(); await turn.click(); await turn.click(); await page.waitForTimeout(100); if (await page.locator(".booth").count()) { if (await turn.getAttribute("aria-checked") === "true") await turn.click(); await gone(); } assert.deepEqual(await cardOf(page), before);
    // The page on the phone goes to the other cards: what was made on it before is here.
    await turn.click(); await met(); await drawThere(page, glass, 0.6); await glass.getByRole("link", { name: other.label }).click(); await glass.locator(`header a[href="${path}"]`).waitFor(); await turn.click(); await gone(); let card = await cardOf(page); assert.deepEqual([card.things.length, card.words, card.paper, card.name], [2, "New", before.paper, "Mia"]);
    // And what is changed there comes back: the paper, the signature, another card.
    await turn.click(); await met(); await glass.locator('.paper[title="Pine"]').click(); await glass.locator("#sign").click(); await glass.locator("#name").fill("Ann"); await glass.locator("#signing .go").click(); await turn.click(); await gone(); card = await cardOf(page); assert.deepEqual([card.things.length, PAPERS[card.paper || 0].name, card.name], [2, "Pine", "Ann"]);
    await turn.click(); await met(); await glass.locator(`.pick:has(input[value="${second.id}"])`).click(); await turn.click(); await gone(); assert.equal((await cardOf(page)).card, second.id);
    assert.deepEqual(errors, []); await context.close();
  });

  test(`${path}: Escape on the phone closes what is open there, and then the phone; and a phone that does not come leaves the desk`, async () => {
    const { context, page, errors } = await open(path), { turn, glass, met, gone } = phoneOf(page); await turn.click(); await met();
    await glass.locator("#pick").click(); await page.keyboard.press("Escape"); await glass.locator("#wishes[inert]").waitFor({ state: "attached" }); await page.waitForTimeout(150); assert.equal(await page.locator(".booth").count(), 1, "the list of wishes had that key");
    await glass.locator("#words").focus(); await page.keyboard.press("Escape"); await gone(); assert.equal(await page.evaluate(() => document.activeElement.id), "phone", "the focus is not lost"); assert.equal(await page.locator("main").evaluate((main) => main.inert), false);
    // An answer that lets go of the card it answers, there.
    await context.close(); const answer = await open(writeLink(SAMPLES[path][1], path).url.replace("#card=", "#back=")), one = phoneOf(answer.page); await one.turn.click(); await one.met(); await one.glass.locator("#unclip").click(); await one.turn.click(); await one.gone(); assert.equal((await cardOf(answer.page)).to, undefined); await answer.context.close();
    // No phone: it says so, the desk is as it was, and the next press asks for it again.
    const none = await open(path), late = phoneOf(none.page); await none.page.route("**/greetings-phone.*", (route) => route.abort()); await draw(none.page, [200, 200], [500, 200]); await late.turn.click(); await none.page.locator("#said[data-wrong]").waitFor();
    assert.deepEqual([await late.turn.getAttribute("aria-checked"), await none.page.locator("main").evaluate((main) => main.inert), await none.page.locator(".booth").count(), (await cardOf(none.page)).things.length], ["false", false, 0, 1]);
    await none.page.unroute("**/greetings-phone.*"); await late.turn.click(); await late.met(); await late.turn.click(); await late.gone(); assert.deepEqual([errors, answer.errors, none.errors], [[], [], []]); await none.context.close();
  });

  test(`${path}: the page is seen on a phone, and one card is made on both`, async () => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 640 }]) {
      const { context, page, errors } = await open(path, { viewport }), turn = page.getByRole("switch", { name: "Phone view" }), glass = page.frameLocator(".booth iframe"), where = () => page.evaluate(() => [...document.querySelectorAll("header :is(a, button)")].map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return [x, y, width, height].map(Math.round); })), was = await where();
      await draw(page, [200, 200], [500, 200]); await page.fill("#words", "Here"); await turn.click(); await glass.locator("html.ready").waitFor({ timeout: 20_000 }); assert.equal(await turn.getAttribute("aria-checked"), "true"); assert.deepEqual(await where(), was, "the head of the page stands still");
      const box = await page.locator("phone-sim").boundingBox(); assert.ok(Math.abs(box.x * 2 + box.width - viewport.width) <= 2 && box.y >= 40 && box.y + box.height <= viewport.height, `the phone is at ${JSON.stringify(box)} of ${JSON.stringify(viewport)}`);
      assert.equal(await page.locator("main").isVisible(), false); assert.equal(await glass.locator("#words").inputValue(), "Here"); assert.equal(await glass.locator("#phone").isVisible(), false);
      // The mouse is a finger there. What it draws is on the desk again, after the stroke that was there before, and can be undone.
      const paper = await glass.locator("#canvas").boundingBox(), y = paper.y + paper.height * 0.4; await page.mouse.move(paper.x + paper.width * 0.2, y); await page.mouse.down(); await page.mouse.move(paper.x + paper.width * 0.6, y, { steps: 6 }); await page.mouse.up();
      await glass.locator("#words").fill("There"); await turn.click(); await page.locator(".booth").waitFor({ state: "detached" }); const card = await cardOf(page); assert.deepEqual([card.things.length, card.words], [2, "There"]); assert.deepEqual(await where(), was);
      await page.click("#undo"); await settle(page); assert.equal((await cardOf(page)).things.length, 1);
      // Escape puts it away too, and so does a window that has no room for it.
      await turn.click(); await glass.locator("html.ready").waitFor(); await page.keyboard.press("Escape"); await page.locator(".booth").waitFor({ state: "detached" }); assert.equal(await turn.getAttribute("aria-checked"), "false");
      await turn.click(); await glass.locator("html.ready").waitFor(); await page.setViewportSize({ width: 700, height: 900 }); await page.locator(".booth").waitFor({ state: "detached" }); assert.equal(await page.locator("main").isVisible(), true); assert.equal((await cardOf(page)).things.length, 1);
      assert.deepEqual(errors, []); await context.close();
    }
  });

  test(`${path}: the shelf goes south and back, each card keeps its drawing, and a card from there travels`, async () => {
    const { context, page, errors } = await open(path), south = page.getByRole("switch", { name: "Go south" }), names = () => page.locator(".pick:visible .name").allTextContents(), value = () => page.inputValue("#words");
    const wide = [...greeting.south.cards.map(({ name }) => name), cards.at(-1).name]; assert.deepEqual(await names(), cards.map(({ name }) => name)); assert.equal(await south.getAttribute("aria-checked"), "false");
    await take(page, "White"); await draw(page, [200, 150], [500, 150]); await south.click(); await settle(page);
    assert.deepEqual([await south.getAttribute("aria-checked"), await names(), await value()], ["true", wide, greeting.south.wishes[0]]); let card = await cardOf(page); assert.deepEqual([card.card, card.things.length], [greeting.south.cards[0].id, 0]);
    for (const [i, { id, picture }] of greeting.south.cards.entries()) { await pick(page, id); assert.equal(await page.locator("#scene").getAttribute("aria-label"), picture); await page.click("#idle"); assert.deepEqual(await page.locator(".idea .name").allTextContents(), READY[id].map(({ name }) => name), `${i}`); }
    await page.click("#pick"); assert.deepEqual(await page.locator(".wish:visible").allTextContents(), greeting.south.wishes); await page.keyboard.press("Escape"); await page.getByRole("button", { name: "Stickers" }).click(); assert.equal(await page.locator("#stickers button:visible").count(), 10); await page.keyboard.press("Escape");
    // It is there after a reload, and the drawing up north is where it was. A wish of one's own goes along.
    await draw(page, [200, 750], [500, 750]); await page.fill("#words", "Ours"); const link = await copy(page); await page.waitForTimeout(400); await page.reload(); await ready(page); await settle(page); assert.deepEqual([await south.getAttribute("aria-checked"), (await cardOf(page)).things.length], ["true", 1]);
    await south.click(); await pick(page, first.id); await settle(page); card = await cardOf(page); assert.deepEqual([card.words, card.things.length, await names()], ["Ours", 1, cards.map(({ name }) => name)]);
    // The plain card is at home in both.
    await pick(page, cards.at(-1).id); await south.click(); assert.equal((await cardOf(page)).card, cards.at(-1).id); await page.waitForTimeout(400); await page.reload(); await ready(page); assert.equal(await south.getAttribute("aria-checked"), "true");
    const there = await open(link.slice(site.url.length)); await settle(there.page); assert.equal(await there.page.locator("#scene use").getAttribute("href"), `#card-${greeting.south.cards.at(-1).id}`); assert.ok((await ink(there.page, 350, 750))[3] > 200);
    assert.deepEqual([...errors, ...there.errors], []); await there.context.close(); await context.close();
  });

  test(`${path}: a finished card is saved as a GIF that shows how it was made`, async () => {
    const { context, page, errors } = await open(writeLink(SAMPLES[path][2], path).url, { acceptDownloads: true }), film = page.locator("#film"), kind = path.replaceAll("/", ""), was = await film.boundingBox();
    const save = async () => { const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), film.click()]); return [file.suggestedFilename(), await readFile(await file.path())]; };
    const [name, gif] = await save(); assert.equal(name, `${kind}-card.gif`); assert.deepEqual([gif.toString("latin1", 0, 6), gif.at(-1)], ["GIF89a", 0x3b]); assert.ok(gif.length > 20_000 && gif.length < 1_500_000, `${gif.length} bytes`);
    const frames = gif.toString("latin1").split("\x21\xf9\x04").length - 1; assert.ok(frames > 20, `${frames} pictures`);
    await page.waitForFunction(() => document.getElementById("film").textContent === "Save as GIF"); const now = await film.boundingBox(); assert.deepEqual([now.x, now.width], [was.x, was.width]);
    const [, again] = await save(); assert.ok(gif.equals(again));
    assert.deepEqual(errors, []); await context.close();
    // From the desk and from the preview too: the same card, and the same file. With more on the card it is another one.
    const desk = await open(path, { acceptDownloads: true }), from = async (where) => { const button = desk.page.locator(`${where} [data-film]`), at = await button.boundingBox(), [file] = await Promise.all([desk.page.waitForEvent("download", { timeout: 60_000 }), button.click()]), bytes = await readFile(await file.path()); await desk.page.getByText("The GIF is saved").waitFor(); assert.deepEqual([await button.innerText(), await button.boundingBox()], ["GIF", at]); return bytes; };
    await draw(desk.page, [200, 150], [500, 150]); const one = await from(".acts.if-make"); await desk.page.click("#preview"); await desk.page.waitForFunction(() => document.documentElement.matches(".preview.done")); assert.ok(one.equals(await from(".acts.if-preview")));
    // How far it is, and that it wants a second press, is said in the room that the button has.
    for (const [width, height] of [[1440, 900], [390, 844], [320, 640]]) { await desk.page.setViewportSize({ width, height }); await settle(desk.page); const boxes = await desk.page.evaluate(() => { const row = document.querySelector(".acts.if-preview"), label = row.querySelector("[data-film] span"), was = label.textContent, all = ["GIF", "0%", "99%", "Save"].map((words) => { label.textContent = words; return [...row.children].map((e) => [e.getBoundingClientRect().x, e.getBoundingClientRect().width]).flat().join(); }); label.textContent = was; return new Set(all).size; }); assert.equal(boxes, 1, `${width} x ${height}`); } await desk.page.setViewportSize({ width: 1440, height: 900 });
    await desk.page.click("#back"); await settle(desk.page); await draw(desk.page, [200, 250], [500, 250]); assert.ok(!one.equals(await from(".acts.if-make"))); assert.deepEqual(desk.errors, []); await desk.context.close();
  });

  test(`${path}: without script the card stands complete, and offers no button that would do nothing`, async () => {
    const { context, page } = await open(path, { javaScriptEnabled: false });
    assert.ok(await page.locator("h1").isVisible());
    assert.ok(await page.locator("#picture").isVisible());
    assert.ok(await page.getByText("Drawing needs JavaScript").isVisible());
    assert.equal(await page.locator("button:visible, label:visible, #said:visible").count(), 0);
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
  // There is nothing to play again, and nothing to make a GIF of: the drawing is the tool's.
  assert.deepEqual([await page.locator("#again").isVisible(), await page.locator("#film").isVisible()], [false, false]);
  // A card's link that is opened in the same window is that card.
  await page.goto(writeLink(SAMPLES[path][0], site.url + path).url);
  await page.getByText(SAMPLES[path][0].words, { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});
