// The small phone over the tools and the phone view it opens (/phone): its place, the whole ride with the island, the
// settings, the teaser and the four shapes of the phone, haste, a first visit, reduced motion, Back, and the bars that
// keep clear of it.
// Also the floating line beside the status chip in a low window.

import { collectErrors, framedFinger, markPdfWords, near, openPdf, themedContext } from "./lib.mjs";

const SMALL = "#smallphone";
const STAGE = ".pp-stage";
/** In real time a flight takes about half a second; a loaded machine may need far longer for the framed page. */
const SOON = 5000;
const LOADED = 20000;

const visit = async ({ browser, url }, width, height, { theme = "light", path = "/", ...options } = {}) => {
  const context = await themedContext(browser, theme, { viewport: { width, height }, ...options });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(new URL(path, url).href, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  return { page, errors, close: () => context.close() };
};

/** The box of the first match, shown or not; null without one or without a size. */
const box = (page, selector) =>
  page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r && r.width && r.height ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
  }, selector);
const text = (b) => (b ? [b.x, b.y, b.width, b.height].map((v) => v.toFixed(1)).join() : "none");

/** Two boxes share more than half a pixel. */
const hit = (a, b) =>
  !!a &&
  !!b &&
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5;
const inside = (a, b) =>
  !!a && !!b && a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;

/** Whether the page comes to be so in time. */
const comes = (page, test, arg, timeout = SOON) =>
  page.waitForFunction(test, arg, { timeout }).then(
    () => true,
    () => false,
  );
const has = (page, selector, timeout) => comes(page, (s) => !!document.querySelector(s), selector, timeout);
const says = (page, line) => has(page, `.pp-island[data-line="${line}"]`);
/** The phone is back: nothing out, nothing on its way, and the address is the home page's. */
const isBack = (page) =>
  comes(
    page,
    ([stage, small]) =>
      !document.querySelector(stage)?.matches("[data-on],[data-back]") &&
      !document.querySelector(small).hasAttribute("data-out") &&
      location.pathname === "/",
    [STAGE, SMALL],
  );

/** The small phone stands over the dock, clear of it and of the pills, with the sidebar open and closed. */
async function place(run, width, height) {
  const { page, close } = await visit(run, width, height);
  const name = `phone ${width}x${height}`;
  for (const sidebar of ["open", "closed"]) {
    if (sidebar === "closed") {
      await page.locator("#collapse").click();
      await page.waitForTimeout(700);
    }
    const small = await box(page, SMALL);
    const card = await box(page, ".card");
    const inTheWay = [];
    for (const other of ["#bar", "#addrD", "#dact", "#chip"]) if (hit(small, await box(page, other))) inTheWay.push(other);
    run.ok(`${name} sidebar ${sidebar}: in the document area, clear of the bars`, inside(small, card) && !inTheWay.length, `${text(small)} ${inTheWay.join(" ")}`);
    const dock = await box(page, "#bar");
    // in a low window the dock lies flat at the bottom
    if (height > 620) run.ok(`${name} sidebar ${sidebar}: centred over the dock`, !!small && Math.abs(small.x + small.width / 2 - dock.x - dock.width / 2) < 1.5);
  }
  await run.picture(page, `phone-place-${width}x${height}`);
  await close();
}

/**
 * The phone, the settings and the teaser stand inside the document area, clear of each other and of the small phone's
 * place, and no words of the two are cut.
 */
async function standsClear(page, ok, name) {
  const area = await box(page, ".card");
  const parts = { phone: await box(page, ".pp-phone"), settings: await box(page, ".pp-code"), teaser: await box(page, ".pp-teaser") };
  const place = await box(page, SMALL);
  const wrong = [];
  const all = Object.entries(parts);
  for (const [i, [part, b]] of all.entries()) {
    if (!inside(b, area)) wrong.push(`${part} not inside`);
    if (hit(b, place)) wrong.push(`${part} on the small phone's place`);
    for (const [other, c] of all.slice(i + 1)) if (hit(b, c)) wrong.push(`${part} on ${other}`);
  }
  ok(`${name}: phone, settings and teaser inside, apart, off the dashed place`, !wrong.length, wrong.join(", ") || all.map(([, b]) => text(b)).join(" | "));
  const words = await page.evaluate(() => {
    const shown = (e) => !!e && e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const fits = (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1;
    const teaser = document.querySelector(".pp-teaser");
    const title = teaser.querySelector(":scope > .pp-title");
    // its parts by their own boxes: the teaser itself holds the copies its texts are measured by
    const right = teaser.getBoundingClientRect().right + 1;
    const lines = [...title.children].every((l) => {
      const range = document.createRange();
      range.selectNodeContents(l);
      return range.getBoundingClientRect().right <= right;
    });
    return { settings: fits(document.querySelector(".pp-code")), lines, size: parseFloat(getComputedStyle(title).fontSize), kept: shown(title) && shown(teaser.querySelector(".pp-get")) };
  });
  ok(`${name}: no words cut, the headline and the button there`, words.settings && words.lines && words.kept && words.size >= 26 && words.size <= 38, JSON.stringify(words));
  return parts;
}

/** On a lying phone the island speaks at the short edge, beside the framed page, with all of its words in it. */
async function speaksAtItsEdge(page, ok, name) {
  // it may still be saying who it is
  if (!(await page.locator(".pp-island[data-line=home]").count())) await page.locator(".pp-ask").click();
  await says(page, "home");
  await page.waitForTimeout(700);
  const [phone, island, words, framed] = [await box(page, ".pp-phone"), await box(page, ".pp-island"), await box(page, ".pp-home .pp-words"), await box(page, ".pp-frame")];
  ok(`${name}: the speaking island is off the page`, !hit(island, framed) && inside(island, phone), `${text(island)} | ${text(framed)}`);
  const middle = (b) => b.y + b.height / 2;
  ok(`${name}: it is long, not wide, and at the middle of the edge`, island.height > 4 * island.width && Math.abs(middle(island) - middle(phone)) < 1, text(island));
  ok(`${name}: its words fit`, inside(words, island), `${text(words)} | ${text(island)}`);
}

/** Opens it, draws in it, turns it into its four shapes, puts it back, and opens it again. */
async function ride(run, width, height, theme) {
  const { ok, picture } = run;
  const { page, errors, close } = await visit(run, width, height, { theme, permissions: ["clipboard-read", "clipboard-write"] });
  const name = `phone ride ${width}x${height}`;
  const shot = (suffix) => picture(page, `phone-ride-${width}-${suffix}`);
  const steps = await page.evaluate(() => history.length);
  const small = text(await box(page, SMALL));
  const dock = text(await box(page, "#bar"));

  await page.locator(SMALL).click();
  ok(`${name} the lock screen goes`, await has(page, `${STAGE}[data-unlocked]`, LOADED));
  ok(`${name} the island says hello`, await says(page, "hello"));
  await page.waitForTimeout(1200);
  await page.mouse.move(width - 60, height / 2);
  await shot("hello");
  ok(`${name} the address is /phone`, new URL(page.url()).pathname === "/phone");
  ok(`${name} its place stays`, near(small, text(await box(page, SMALL))));
  ok(`${name} no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // Draw a rectangle in the framed studio with the mouse.
  const frame = await (await page.locator(".pp-frame").elementHandle()).contentFrame();
  ok(`${name} no small phone inside the phone`, (await frame.locator(SMALL).locator("visible=true").count()) === 0);
  const scale = (await box(page, ".pp-phone")).width / 390;
  await frame.locator("#tray").getByRole("button", { name: /^rectangle/i }).first().click();
  const t = await frame.locator("#memo p >> nth=1").boundingBox();
  await page.mouse.move(t.x + 2, t.y + 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width - 8, t.y + 90 * scale, { steps: 8 });
  await page.mouse.up();
  ok(`${name} the island praises the stroke`, await says(page, "nice"));
  ok(`${name} the shape is where the mouse was`, await has(frame, "#mrow.on"), `scale ${scale.toFixed(2)}`);
  ok(`${name} the island says who it is`, await says(page, "home"));
  await page.waitForTimeout(600);
  const line = await page.evaluate(() => {
    const a = document.querySelector(".pp-home");
    return { fits: a.scrollWidth <= a.clientWidth, links: [a, document.querySelector(".pp-get")].every((x) => /^https?:/.test(x.href)) };
  });
  ok(`${name} its line fits, and leads somewhere as the teaser does`, line.fits && line.links);

  // The install command: a click copies it, and the button says so in its own size.
  const install = page.locator(".pp-install");
  const copied = () => page.evaluate(() => document.querySelector(".pp-install").hasAttribute("data-copied"));
  const button = text(await box(page, ".pp-install"));
  const command = await install.locator("code").textContent();
  await install.click();
  await page.waitForTimeout(400);
  ok(`${name} the command is copied, and the button says so`, (await copied()) && (await page.evaluate(() => navigator.clipboard.readText())) === command, command);
  ok(`${name} and keeps its size`, near(button, text(await box(page, ".pp-install"))));
  await comes(page, () => !document.querySelector(".pp-install").hasAttribute("data-copied"));
  ok(`${name} for a moment`, !(await copied()) && near(button, text(await box(page, ".pp-install"))));

  // The code changes the phone: four shapes, with the sidebar open and closed.
  const values = page.locator(".pp-value");
  const valueBoxes = async () => [await values.nth(0).boundingBox(), await values.nth(1).boundingBox()];
  const sizes = (list) => list.map((b) => `${b.width.toFixed(1)}x${b.height.toFixed(1)}`).join();
  const valueSizes = sizes(await valueBoxes());
  for (const [click, shape] of [[null, "iphone"], [0, "android"], [1, "android-lying"], [0, "iphone-lying"]]) {
    if (click !== null) {
      await values.nth(click).click();
      await page.waitForTimeout(1000);
    }
    const { phone } = await standsClear(page, ok, `${name} ${shape}`);
    ok(`${name} ${shape}: held so`, phone.width > phone.height === shape.endsWith("lying"));
    const now = await valueBoxes();
    const gap = now[1].y - now[0].y - now[0].height;
    ok(`${name} ${shape}: the values keep their size, 4 px apart`, sizes(now) === valueSizes && Math.abs(gap - 4) < 1.5, gap.toFixed(1));
    if (phone.width > phone.height) await speaksAtItsEdge(page, ok, `${name} ${shape}`);
    await shot(shape);
    await page.locator("#collapse").click();
    await page.waitForTimeout(900);
    await standsClear(page, ok, `${name} ${shape}, sidebar closed`);
    if (shape === "iphone") await shot("iphone-closed");
    // (its button is hidden with the studio's bars; the key works)
    await page.keyboard.press("\\");
    await page.waitForTimeout(900);
  }
  await values.nth(1).click();
  await page.waitForTimeout(900);

  await page.keyboard.press("Escape");
  ok(`${name} Escape puts it back`, await isBack(page));
  await page.waitForTimeout(400);
  ok(`${name} the focus is on the small phone`, (await page.evaluate(() => document.activeElement?.id)) === "smallphone");
  ok(`${name} the tools did not move`, near(dock, text(await box(page, "#bar"))));

  // The second time: the marks are there, the island is quiet until it is asked.
  await page.locator(SMALL).click();
  ok(`${name} opens again`, await has(page, `${STAGE}[data-unlocked]`));
  await page.waitForTimeout(1800);
  ok(`${name} again: the marks are still in it`, (await frame.locator("#mrow.on").count()) === 1);
  ok(`${name} again: the island is quiet`, (await page.locator(".pp-island[data-line]").count()) === 0);
  await page.locator(".pp-ask").click();
  ok(`${name} again: a click on the island brings its line`, await says(page, "home"));
  await page.locator(SMALL).click();
  ok(`${name} its place puts it back`, await isBack(page));
  const after = await page.evaluate(() => history.length);
  ok(`${name} the history does not pile up`, after <= steps + 1, `${steps} -> ${after}`);
  ok(`${name} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await close();
}

/** In the framed page the mouse is a finger: a drag scrolls where a finger's would, and draws where it would draw. */
async function finger(run) {
  const { ok, picture } = run;
  const { page, errors, close } = await visit(run, 1440, 900);
  await page.locator(SMALL).click();
  await has(page, `${STAGE}[data-unlocked]`, LOADED);
  await page.waitForTimeout(1500);
  const { frame, at, point, drag: through } = await framedFinger(page);
  const read = () =>
    frame.evaluate(() => ({
      top: document.querySelector("#desk").scrollTop,
      marks: Number(document.querySelector("#count").textContent),
      selected: String(getSelection()).length,
      address: location.href,
    }));
  const tool = async (name) => {
    await frame.locator("#tray").getByRole("button", { name }).first().click();
    await page.waitForTimeout(200);
  };
  /** Drags from (x, y) by (dx, dy) in the framed page's px; `rest` ms before letting go leave no fling. */
  const drag = (x, y, dx, dy, rest) => through([[x, y], [x + dx, y + dy]], rest);

  await tool(/^select/i);
  const start = await read();
  await drag(190, 520, 0, -250);
  await page.waitForTimeout(500);
  const scrolled = await read();
  const by = scrolled.top - start.top;
  ok("finger: a drag scrolls the page as far as it goes", by > 225 && by < 260, `${by.toFixed(0)} px of 250`);
  ok("finger: it makes no mark, selects no text and follows no link", scrolled.marks === start.marks && scrolled.selected === 0 && scrolled.address === start.address, JSON.stringify(scrolled));
  const spot = await frame.evaluate(() => {
    const tip = document.querySelector("phone-sim-finger");
    return { shown: tip && getComputedStyle(tip).opacity, cursor: getComputedStyle(document.querySelector("#desk")).cursor, dot: tip && /20,? 10,? 30/.test(getComputedStyle(tip).backgroundImage) };
  });
  ok("finger: the pointer is the spot with its dot, not the arrow", Number(spot.shown) > 0.9 && spot.cursor === "none" && spot.dot, JSON.stringify(spot));
  await picture(page, "finger-scrolled");

  // Let go in motion, it runs on; a press stops it, and is no click.
  await drag(190, 560, 0, -180, 0);
  const released = (await read()).top;
  const ran = await comes(frame, (top) => document.querySelector("#desk").scrollTop > top + 40, released);
  await page.mouse.down();
  const stopped = (await read()).top;
  await page.waitForTimeout(400);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await read();
  ok("finger: a fling runs on", ran, `${released.toFixed(0)} -> ${stopped.toFixed(0)}`);
  ok("finger: a press stops it, and does nothing else", Math.abs(after.top - stopped) <= 1 && after.marks === start.marks && after.address === start.address, `${stopped.toFixed(0)} -> ${after.top.toFixed(0)}`);

  // Rectangle: the same drag draws. Ten small ones, for a list that is longer than its box.
  await frame.evaluate(() => (document.querySelector("#desk").scrollTop = 0));
  await tool(/^rectangle/i);
  const before = await read();
  await drag(190, 520, 0.01, -250, 60);
  await page.waitForTimeout(300);
  await drag(60, 420, 110, -200, 60);
  await page.waitForTimeout(400);
  const drawn = await read();
  ok("finger: with Rectangle the drag draws and does not scroll", drawn.marks > before.marks && drawn.top === before.top, `${before.marks} -> ${drawn.marks} marks, ${drawn.top} px`);
  for (let i = 0; i < 10; i++) await drag(i % 2 ? 60 : 210, 100 + Math.floor(i / 2) * 60, 90, 34, 30);
  await page.waitForTimeout(500);

  await frame.locator(".mtgl").click();
  await page.waitForTimeout(500);
  await frame.locator("#mlistall").click();
  await page.waitForTimeout(600);
  const list = () =>
    frame.evaluate(() => {
      const e = document.querySelector(".mall").closest(".mfull-scroll");
      const r = e.getBoundingClientRect();
      return { top: e.scrollTop, more: e.scrollHeight - e.clientHeight, x: r.x + r.width / 2, y: r.y, height: r.height, rows: e.querySelectorAll("li").length };
    });
  const listed = await list();
  const desk = (await read()).top;
  await drag(listed.x, listed.y + listed.height * 0.8, 0, -Math.min(100, listed.height * 0.6));
  await page.waitForTimeout(300);
  const moved = await list();
  ok(
    "finger: the list of marks scrolls, the page under it does not, and no row is picked",
    listed.more > 20 && moved.top > Math.min(listed.more, 60) - 2 && (await read()).top === desk && (await frame.locator("#mlistall[aria-pressed=true]").count()) === 1,
    JSON.stringify({ rows: listed.rows, more: listed.more, from: listed.top, to: moved.top }),
  );
  await picture(page, "finger-list");

  // Escape in the middle of a drag ends the drag, not the phone view; let go outside the frame is let go.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await tool(/^select/i);
  await page.mouse.move(...point(190, 400));
  await page.mouse.down();
  await page.mouse.move(...point(190, 340), { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.move(...point(190, 200), { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  ok("finger: Escape ends the drag and leaves the phone out", (await page.locator(`${STAGE}[data-on]`).count()) === 1);
  await page.mouse.move(...point(190, 300));
  await page.mouse.down();
  await page.mouse.move(at.x - 60, at.y + 200, { steps: 6 });
  await page.mouse.up();
  const outside = (await read()).top;
  await page.mouse.move(...point(190, 200), { steps: 3 });
  await page.mouse.move(...point(190, 500), { steps: 3 });
  ok("finger: let go outside the frame, it is let go", Math.abs((await read()).top - outside) <= 1);
  ok("finger: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await close();
}

/**
 * Escape while the finger is down gives up its press, moved or not, and does nothing else, wherever the focus was; the
 * lift afterwards is no click. The next one is for what is open in the phone, one thing at a time, and the last for the
 * phone.
 */
async function escapeInPress(run) {
  const { ok } = run;
  const { page, errors, close } = await visit(run, 1440, 900);
  const takeOut = async () => {
    await page.locator(SMALL).click();
    await has(page, `${STAGE}[data-unlocked]`, LOADED);
    await page.waitForTimeout(1500);
  };
  await takeOut();
  const { frame, point, press, drag } = await framedFinger(page);
  const isOut = async () => (await page.locator(`${STAGE}[data-on]`).count()) === 1;
  await frame.evaluate(() => {
    window.__clicks = 0;
    document.addEventListener("click", (e) => (window.__clicks += e.isTrusted ? 1 : 0), true);
  });
  const read = () =>
    frame.evaluate(() => ({
      top: document.querySelector("#desk").scrollTop,
      marks: Number(document.querySelector("#count").textContent),
      list: !!document.querySelector("#mlistall[aria-pressed=true]"),
      text: !!document.querySelector("#mfull.up"),
      clicks: window.__clicks,
    }));
  // (chosen by script: a click in the phone would take the focus into it)
  const tool = (name) => frame.locator("#tray").getByRole("button", { name }).first().evaluate((b) => b.click());
  const toTop = () => frame.evaluate(() => (document.querySelector("#desk").scrollTop = 0));
  /** Presses and moves through the points, presses Escape, moves on and lets go. `during` is asked before the key. */
  const interrupted = async (points, on, during) => {
    const before = await read();
    await press(points);
    await page.waitForTimeout(100);
    const under = { ...(await read()), ...(await during?.()) };
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    await page.mouse.move(...point(...on), { steps: 4 });
    await page.waitForTimeout(100);
    await page.mouse.up();
    await page.waitForTimeout(600);
    return { before, under, rests: await read(), out: await isOut() };
  };
  const told = (s) => JSON.stringify(s);
  /** After one that put the phone away, and so has failed: the next part needs it. */
  const again = async () => {
    if (!(await isOut())) await takeOut();
  };

  await tool(/^select/i);
  await page.locator(SMALL).focus();
  let s = await interrupted([[190, 520], [190, 400]], [190, 260]);
  ok("Escape in a drag that scrolls, the focus outside: it had begun to scroll", s.under.top > 50, told(s));
  ok("Escape in a drag that scrolls, the focus outside: it ends there, and the phone stays", s.rests.top === s.under.top && s.out, told(s));
  await again();

  // A mark under way is seen on the page only: here its left edge, far from the fingertip.
  await toTop();
  await tool(/^rectangle/i);
  await page.locator(SMALL).focus();
  const aside = async () => {
    await page.mouse.move(...point(330, 560));
    await page.waitForTimeout(400);
  };
  const [x, y] = point(66, 330);
  const [right, bottom] = point(96, 390);
  const edge = () => page.screenshot({ clip: { x, y, width: right - x, height: bottom - y } });
  await aside();
  const blank = await edge();
  s = await interrupted([[80, 300], [220, 420]], [240, 440], async () => ({ drawing: !(await edge()).equals(blank) }));
  ok("Escape in a drag that draws, the focus outside: a mark was under way", s.under.drawing, told(s));
  await aside();
  ok("Escape in a drag that draws, the focus outside: it is gone, and the phone stays", s.rests.marks === 0 && (await edge()).equals(blank) && s.out, told(s));
  await again();

  // Less than the way at which a press becomes a drag: the canvas draws already.
  const short = [[100, 300], [110, 310]];
  await page.locator(SMALL).focus();
  s = await interrupted(short, short[1]);
  ok("Escape in a mark of 10 px, the focus outside: no mark, and the phone stays", s.rests.marks === 0 && s.out, told(s));
  await again();
  const marks = (await read()).marks;
  await drag(short, 80);
  await page.waitForTimeout(400);
  ok("without Escape the same one is a mark", (await read()).marks === marks + 1);

  await tool(/^select/i);
  await page.locator(SMALL).focus();
  s = await interrupted([[190, 400]], [190, 400]);
  ok("Escape in a press that has not moved, the focus outside: the phone stays, and it is no click", s.out && s.rests.clicks === s.before.clicks, told(s));
  await again();

  // With the text of a mark open, and the list of all marks in its place.
  await toTop();
  await tool(/^rectangle/i);
  await drag([[60, 420], [170, 220]], 80);
  await page.waitForTimeout(500);
  const openList = async () => {
    if (!(await read()).text) await frame.locator(".mtgl").click();
    await page.waitForTimeout(500);
    if (!(await read()).list) await frame.locator("#mlistall").click();
    await page.waitForTimeout(600);
  };
  const row = () =>
    frame.evaluate(() => {
      const r = document.querySelector(".mall li").getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    });
  await openList();
  let at = await row();
  s = await interrupted([at, [at[0], at[1] - 30]], [at[0], at[1] - 60]);
  ok("Escape in a drag over the open list: list, text and phone stay", s.before.list && s.rests.list && s.rests.text && s.out, told(s));
  await again();
  await openList();
  at = await frame.evaluate(() => {
    const r = document.querySelector(".mall").closest(".mfull-scroll").getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  });
  s = await interrupted([at], at);
  ok("Escape in a press on the open list that has not moved: list, text and phone stay", s.before.list && s.rests.list && s.rests.text && s.out, told(s));
  await again();
  await openList();
  at = await row();
  s = await interrupted([at], at);
  ok("Escape in a press on a row of it: they stay, and the row is not chosen", s.before.list && s.rests.list && s.rests.text && s.out && s.rests.clicks === s.before.clicks, told(s));
  await again();
  await openList();

  const next = async () => {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
    const { list, text: words } = await read();
    return { list, words, out: await isOut() };
  };
  let left = await next();
  ok("the next Escape closes the list only", !left.list && left.words && left.out, told(left));
  left = await next();
  ok("the one after it the text only", !left.words && left.out, told(left));
  await page.keyboard.press("Escape");
  ok("and the last puts the phone back", await isBack(page));
  ok("Escape while the finger is down: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await close();
}

/** Clicks and resizes in the middle of a flight end in a clean state. */
async function haste(run) {
  const { ok } = run;
  const { page, errors, close } = await visit(run, 1440, 900);
  const state = () =>
    page.evaluate(
      ([stage, small]) => {
        const s = document.querySelector(stage);
        return {
          on: !!s?.hasAttribute("data-on"),
          back: !!s?.hasAttribute("data-back"),
          out: document.querySelector(small).hasAttribute("data-out"),
          phone: location.pathname === "/phone",
        };
      },
      [STAGE, SMALL],
    );
  await page.locator(SMALL).dblclick();
  await page.waitForTimeout(2000);
  const twice = await state();
  ok("phone haste: a double click ends clean", twice.on === twice.out && twice.on === twice.phone && !twice.back, JSON.stringify(twice));
  if (twice.on) await page.keyboard.press("Escape");
  await isBack(page);

  await page.locator(SMALL).click();
  await page.waitForTimeout(250);
  await page.keyboard.press("Escape");
  ok("phone haste: Escape in flight ends clean", await isBack(page), JSON.stringify(await state()));

  await page.locator(SMALL).click();
  await page.waitForTimeout(200);
  await page.setViewportSize({ width: 1300, height: 700 });
  await page.waitForTimeout(1800);
  ok("phone haste: a resize in flight leaves the phone inside", inside(await box(page, ".pp-phone"), await box(page, ".card")));
  await page.setViewportSize({ width: 1000, height: 700 });
  ok("phone haste: a narrow window puts it back", await isBack(page));
  ok("phone haste: and has no small phone", !(await page.locator(SMALL).isVisible()));
  ok("phone haste: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await close();
}

/** The bubble shows by itself on a first visit only. */
async function firstVisit(run) {
  const { ok, picture } = run;
  const { page, close } = await visit(run, 1440, 900, { firstVisit: true });
  const hint = `${SMALL}[data-hint]`;
  ok("phone first visit: the bubble shows by itself", await has(page, hint));
  await picture(page, "phone-hint");
  ok("phone first visit: and goes", await comes(page, (s) => !document.querySelector(s), hint, 9000));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(2600);
  ok("phone second visit: no bubble", (await page.locator(hint).count()) === 0);
  await close();
}

async function reducedMotion(run) {
  const { page, close } = await visit(run, 1440, 900, { reducedMotion: "reduce" });
  await page.locator(SMALL).click();
  run.ok("phone reduced motion: opens", (await has(page, `${STAGE}[data-unlocked]`, LOADED)) && inside(await box(page, ".pp-phone"), await box(page, ".card")));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  run.ok("phone reduced motion: back at once", (await page.locator(`${SMALL}[data-out]`).count()) === 0);
  await close();
}

async function address(run) {
  const { page, close } = await visit(run, 1440, 900, { path: "/phone" });
  run.ok("/phone opens the phone", await has(page, `${STAGE}[data-on]`, LOADED));
  run.ok("/phone is kept out of search", /noindex/.test((await page.locator("meta[name=robots]").first().getAttribute("content")) ?? ""));
  await page.keyboard.press("Escape");
  run.ok("/phone: leaving goes to the home page", await isBack(page));
  await close();
}

/**
 * Taken out a second time, a link followed in the phone is a step that the first Back takes back. In haste: taken out
 * before the way back has ended, and the link followed as soon as the phone stands still.
 */
async function backInside(run, haste) {
  const { page, close } = await visit(run, 1440, 900);
  const name = `phone taken out again${haste ? " in haste" : ""}`;
  await page.locator(SMALL).click();
  await has(page, `${STAGE}[data-unlocked]`, LOADED);
  await page.waitForTimeout(1300);
  if (haste) {
    // both in one go: the step back always ends later
    await page.locator(SMALL).evaluate((a) => (a.click(), a.click()));
    await page.waitForTimeout(700);
  } else {
    await page.keyboard.press("Escape");
    await isBack(page);
    await page.waitForTimeout(600);
    await page.locator(SMALL).click();
    await page.waitForTimeout(1800);
  }
  const frame = async () => (await page.locator(".pp-frame").elementHandle()).contentFrame();
  const shows = async (docs) => {
    for (let i = 0; i < 40; i++) {
      const path = new URL((await frame()).url()).pathname;
      if (path.startsWith("/docs") === docs) return true;
      await page.waitForTimeout(250);
    }
    return false;
  };
  const link = (await frame()).locator("#memo a[href^='/docs']").first();
  await link.evaluate((a) => a.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(200);
  // A wrapped inline link's boundingBox() starts in the plain text before it; aim at its first line fragment instead.
  const spot = await link.evaluate((a) => {
    const r = [...a.getClientRects()].find((b) => b.width > 1 && b.height > 1) ?? a.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, width: a.ownerDocument.defaultView.innerWidth };
  });
  const screen = await box(page, ".pp-frame");
  const scale = screen.width / spot.width;
  await page.mouse.click(screen.x + spot.x * scale, screen.y + spot.y * scale);
  run.ok(`${name}: a link in it opens in it`, (await shows(true)) && new URL(page.url()).pathname === "/phone");
  await page.waitForTimeout(800);
  await page.evaluate(() => history.back());
  run.ok(`${name}: the first Back goes back in it`, (await shows(false)) && new URL(page.url()).pathname === "/phone");
  await close();
}

/** The bars at the top left start at its right; one dropped on it stays on top, and the phone fades. */
async function bars(run) {
  const { ok, picture } = run;
  const { page, close } = await visit(run, 1280, 640);
  await openPdf(page);
  await page.keyboard.press("ControlOrMeta+f");
  await page.waitForTimeout(700);
  const small = await box(page, SMALL);
  for (const bar of ["#pdfbar", "#findhost", "#bar", "#addrD"]) {
    const b = await box(page, bar);
    ok(`phone with a PDF: clear of ${bar}`, !!b && !hit(small, b), text(b));
  }
  await picture(page, "phone-pdf");
  await close();

  const other = await visit(run, 1440, 900);
  const from = await box(other.page, "#chip");
  const to = await box(other.page, SMALL);
  await other.page.mouse.move(from.x + from.width / 2, from.y + 4);
  await other.page.mouse.down();
  await other.page.mouse.move(to.x + 20, to.y + 40, { steps: 12 });
  await other.page.mouse.up();
  ok(
    "phone gives way to a bar dropped on it",
    await comes(other.page, (s) => document.querySelector(s).hasAttribute("data-covered") && getComputedStyle(document.querySelector(s)).opacity === "0", SMALL),
  );
  await other.close();
}

/** In a low window the dock pushes the status chip into the floating line's row: the line stands beside it. */
async function lowWindow(run, pdf) {
  const { ok, picture } = run;
  const { page, close } = await visit(run, 1280, 600);
  const name = `line 1280x600${pdf ? " PDF" : ""}`;
  if (pdf) {
    await openPdf(page);
    ok(`${name} words to mark`, await markPdfWords(page));
  } else {
    const from = await page.locator("#memo p >> nth=1").boundingBox();
    await page.keyboard.press("r");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 230, from.y + 60, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(900);
  }
  ok(`${name} shows`, (await page.locator(".mline-bar.on").count()) === 1);
  const line = await box(page, ".mline-bar");
  const chip = await box(page, "#chip");
  ok(`${name} clear of the chip and the tools`, !!line && !!chip && !hit(line, chip) && !hit(line, await box(page, "#bar")), `${text(line)} | ${text(chip)}`);
  if (!pdf) {
    const copy = async () => text(await box(page, ".mline-bar .mt-cp"));
    const before = await copy();
    await page.locator(".mline-cv").click();
    await page.waitForTimeout(700);
    ok(`${name} opened, its buttons stay`, near(before, await copy()));
  }
  await picture(page, `line-1280x600${pdf ? "-pdf" : ""}`);
  await close();
}

export default async function phone(run) {
  for (const [width, height] of [[1440, 900], [1280, 640], [1280, 600]]) await run.scene(() => place(run, width, height));
  await run.scene(() => ride(run, 1440, 900, "light"));
  await run.scene(() => ride(run, 1280, 640, "dark"));
  for (const part of [finger, escapeInPress, haste, firstVisit, reducedMotion, address, bars]) await run.scene(() => part(run));
  for (const hasty of [false, true]) await run.scene(() => backInside(run, hasty));
  for (const pdf of [false, true]) await run.scene(() => lowWindow(run, pdf));
}
