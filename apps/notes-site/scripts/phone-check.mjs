// The phone on the home page, in a browser, against a built site that is being served (the demo with it):
//
//   node scripts/phone-check.mjs <base url> <folder for the pictures>
//
// Its place at several widths, what loads when, the whole ride with a pin tapped, the turned phone, Escape, Back, Forward,
// a reload, reduced motion, a page without scripts, and that nothing on the page moves. It prints a PASS or FAIL line for
// each and exits 1 on a FAIL. It drives the demo package's Playwright, which is no dependency of this app; DOODL_CHROMIUM
// names a browser to use instead of Playwright's own.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { collectErrors, reporter } from "../../web/scripts/studio-checks/lib.mjs";

/* global document, window, location, history, innerWidth, innerHeight */

const { chromium } = createRequire(new URL("../../../packages/doodl-notes-demo/package.json", import.meta.url))("playwright");
const [url, out] = process.argv.slice(2);
if (!url || !out) {
  console.error("usage: phone-check.mjs <base url> <folder for the pictures>");
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const SMALL = ".notes-phone .pp-small";
const STAGE = ".pp-stage";
const HINT_KEY = "notes-phone-hint";
/** In real time a flight takes about half a second; a loaded machine may need far longer for the framed page. */
const SOON = 5000;
const LOADED = 20000;

const browser = await chromium.launch(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {});
const { ok, failed, summary } = reporter();

async function visit(width, height, { path = "/", firstVisit = false, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...options });
  await context.addInitScript(
    ([hint]) => {
      window.__shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shift += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
      if (hint) localStorage.setItem(hint, "1");
    },
    [firstVisit ? null : HINT_KEY],
  );
  const page = await context.newPage();
  const errors = collectErrors(page);
  const asked = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto(new URL(path, url).href, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  return { page, errors, asked, picture: (name) => page.screenshot({ path: join(out, `${name}.png`) }), close: () => context.close() };
}

const comes = (page, test, arg, timeout = SOON) =>
  page.waitForFunction(test, arg, { timeout }).then(
    () => true,
    () => false,
  );
const has = (page, selector, timeout) => comes(page, (s) => !!document.querySelector(s), selector, timeout);
const says = (page, line) => has(page, `.pp-island[data-line="${line}"]`, 8000);
const isOut = (page) => page.locator(`${STAGE}[data-on]`).count().then((n) => n === 1);
/** The phone is in its place again, and the address is the page's own. */
const isBack = (page) =>
  comes(
    page,
    ([stage, small]) => !document.querySelector(stage)?.matches("[data-on],[data-back]") && !document.querySelector(small).hasAttribute("data-out") && location.hash === "" && document.documentElement.style.overflow === "",
    [STAGE, SMALL],
  );
const box = (page, selector) =>
  page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r && r.width && r.height ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
  }, selector);
const hit = (a, b) => !!a && !!b && a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
const text = (b) => (b ? [b.x, b.y, b.width, b.height].map((v) => v.toFixed(1)).join() : "none");
const contentFrame = async (page) => (await page.locator(".pp-frame").elementHandle()).contentFrame();

/** What must not move, whatever the phone does: the page's words, buttons, notes and pictures, and the small phone's place. */
const fixed = (page, small) =>
  page.evaluate(
    (s) =>
      [".bar", "h1", ".lead", ".actions .button", ".actions .plain", ".note", ".shot img", ".foot", ...(s ? [s] : [])].map((selector) => {
        const r = document.querySelector(selector).getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      }),
    small,
  );
const moved = (a, b) => Math.max(...a.flatMap((r, i) => r.map((v, j) => Math.abs(v - b[i][j]))));

async function takeOut(page) {
  await page.locator(SMALL).click();
  const unlocked = await has(page, `${STAGE}[data-unlocked]`, LOADED);
  await page.waitForTimeout(1500);
  return unlocked;
}

/** The pins one can tap now: in the frame's window, with nothing over them. */
const pins = (frame) =>
  frame.evaluate(() => {
    const root = document.querySelector("doodl-notes")?.shadowRoot;
    return [...(root?.querySelectorAll("button.badge") ?? [])].flatMap((b) => {
      const r = b.getBoundingClientRect();
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      return x > 0 && y > 0 && x < innerWidth && y < innerHeight && root.elementFromPoint(x, y) === b ? [{ x, y, name: b.getAttribute("aria-label") }] : [];
    });
  });
const waitForPins = (frame) => comes(frame, () => document.querySelector("doodl-notes")?.shadowRoot.querySelectorAll("button.badge").length > 0, undefined, LOADED);
/** Taps a point of the framed page with the mouse. */
async function tap(page, frame, { x, y }) {
  const at = await box(page, ".pp-frame");
  const scale = at.width / (await frame.evaluate(() => innerWidth));
  await page.mouse.click(at.x + x * scale, at.y + y * scale);
}

/** The phone, its settings and its teaser are in the window, apart from each other and from the small phone's place. */
async function apart(page, name) {
  const parts = { phone: await box(page, ".pp-phone"), settings: await box(page, ".pp-code"), teaser: await box(page, ".pp-teaser"), place: await box(page, SMALL) };
  const { width, height } = page.viewportSize();
  const wrong = [];
  const names = Object.keys(parts);
  names.forEach((a, i) => {
    const b = parts[a];
    if (!b || b.x < -0.5 || b.y < -0.5 || b.x + b.width > width + 0.5 || b.y + b.height > height + 0.5) wrong.push(`${a} not in the window`);
    for (const other of names.slice(i + 1)) if (hit(b, parts[other])) wrong.push(`${a} on ${other}`);
  });
  ok(`${name}: all in the window, nothing on another or on its place`, !wrong.length, wrong.join("; ") || names.map((n) => `${n} ${text(parts[n])}`).join(" | "));
}

const scenes = {
  async "its place"() {
    for (const [width, height] of [[375, 812], [768, 1024], [999, 800], [1000, 800], [1440, 900]]) {
      for (const colorScheme of ["light", "dark"]) {
        const { page, asked, errors, picture, close } = await visit(width, height, { colorScheme });
        const name = `${width} ${colorScheme}`;
        const small = await box(page, SMALL);
        ok(`${name}: ${width >= 1000 ? "there, 54 x 114" : "not there"}`, width >= 1000 ? Math.abs(small?.width - 54) < 0.6 && Math.abs(small?.height - 114) < 0.6 : !small, text(small));
        ok(`${name}: no sideways scroll, one h1`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelectorAll("h1").length === 1));
        ok(`${name}: nothing shifted while it loaded`, (await page.evaluate(() => window.__shift)) === 0);
        ok(`${name}: no phone, frame or style of it before a click`, !asked.some((path) => /\/view\.|^\/demo\//.test(path)) && !(await page.content()).includes("pp-lockscreen"), asked.filter((p) => p.includes("_astro")).join());
        if (small) {
          const notes = await box(page, ".notes");
          ok(`${name}: in the margin, under the note, no higher row`, small.x >= notes.x && small.y > (await box(page, ".note")).y && small.y + small.height <= (await box(page, ".row")).y + (await box(page, ".row")).height + 0.5);
          ok(`${name}: the row is as high as its text`, Math.abs((await box(page, ".row")).height - (await box(page, ".row .text")).height) < 1);
        }
        ok(`${name}: no page errors`, !errors.length, errors.join(" | "));
        await picture(`place-${width}-${colorScheme}`);
        await close();
      }
    }
  },

  async "the ride"() {
    for (const colorScheme of ["light", "dark"]) {
      const { page, errors, picture, close } = await visit(1440, 900, { colorScheme });
      const name = `ride ${colorScheme}`;
      const [before, place] = [await fixed(page), await box(page, SMALL)];
      ok(`${name}: comes out`, await takeOut(page));
      ok(`${name}: the island says what to do`, await says(page, "hello"));
      ok(`${name}: the page behind has not moved`, moved(before, await fixed(page)) <= 0.5 && text(await box(page, SMALL)) === text(place));
      await apart(page, name);
      const frame = await contentFrame(page);
      ok(`${name}: the notes are there`, await waitForPins(frame));
      await page.waitForTimeout(500);
      const reading = await frame.evaluate(() => {
        const root = document.querySelector("doodl-notes").shadowRoot;
        const shown = (s) => root.querySelector(s)?.checkVisibility() === true;
        return { bar: root.querySelector(".bar .shared")?.textContent, add: shown(".dock .launcher"), strip: document.querySelector("[data-strip]").checkVisibility(), sideways: document.documentElement.scrollWidth > innerWidth, address: location.hash };
      });
      ok(`${name}: they are only read, and the demo's instructions are not there`, /^Shared notes \(4\)/.test(reading.bar) && !reading.add && !reading.strip && !reading.sideways && !reading.address, JSON.stringify(reading));
      const [pin] = await pins(frame);
      ok(`${name}: a pin can be tapped without scrolling`, !!pin, pin?.name);
      await picture(`ride-${colorScheme}-out`);
      if (pin) {
        await tap(page, frame, pin);
        ok(`${name}: the note opens`, await comes(frame, () => !!document.querySelector("doodl-notes").shadowRoot.querySelector(".card")));
        ok(`${name}: the island answers`, await says(page, "nice"));
        await picture(`ride-${colorScheme}-note`);
        ok(`${name}: and says who it is`, await says(page, "home"));
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);
        ok(`${name}: Escape closes the note and leaves the phone`, (await isOut(page)) && !(await frame.evaluate(() => !!document.querySelector("doodl-notes").shadowRoot.querySelector(".card"))));
      }
      await page.keyboard.press("Escape");
      ok(`${name}: Escape puts the phone back`, await isBack(page));
      ok(`${name}: the focus is on its place`, await page.evaluate((s) => document.activeElement === document.querySelector(s), SMALL));
      ok(`${name}: nothing on the page has moved`, moved(before, await fixed(page)) <= 0.5);
      const kept = await page.evaluate(() => Object.keys(localStorage));
      ok(`${name}: the visitor's own notes and settings are untouched`, kept.join() === HINT_KEY, kept.join());
      ok(`${name}: no page errors`, !errors.length, errors.join(" | "));
      await close();
    }
  },

  async "turned, and in small windows"() {
    for (const [width, height] of [[1440, 900], [1280, 640], [1000, 700], [1920, 1080]]) {
      const { page, picture, close } = await visit(width, height);
      const name = `${width}x${height}`;
      await takeOut(page);
      await apart(page, `${name} upright`);
      await picture(`size-${name}`);
      const value = page.locator(".pp-value").nth(1);
      const size = await box(page, ".pp-value:not(.pp-preset)");
      await value.click();
      await page.waitForTimeout(1200);
      const phone = await box(page, ".pp-phone");
      ok(`${name}: turns`, phone.width > phone.height, text(phone));
      await apart(page, `${name} turned`);
      const now = await box(page, ".pp-value:not(.pp-preset)");
      ok(`${name}: the setting keeps its size`, Math.abs(size.width - now.width) <= 0.5 && Math.abs(size.height - now.height) <= 0.5);
      const frame = await contentFrame(page);
      await frame.evaluate(() => document.querySelector(".hero .cta-row").scrollIntoView({ block: "center" }));
      await page.waitForTimeout(500);
      const [pin] = await pins(frame);
      ok(`${name} turned: a pin can be tapped`, !!pin, pin?.name);
      await picture(`size-${name}-turned`);
      await page.keyboard.press("Escape");
      ok(`${name} turned: goes back`, await isBack(page));
      await close();
    }
  },

  async "Back, Forward and a reload"() {
    const { page, close } = await visit(1440, 900, { path: "/?a=1" });
    const search = () => page.evaluate(() => location.search);
    const steps = await page.evaluate(() => history.length);
    await takeOut(page);
    ok("the address says so", new URL(page.url()).hash === "#phone" && (await search()) === "?a=1");
    await page.evaluate(() => history.back());
    ok("Back puts it back", (await isBack(page)) && (await search()) === "?a=1");
    await page.waitForTimeout(600);
    await page.evaluate(() => history.forward());
    ok("Forward takes it out", await has(page, `${STAGE}[data-on]`));
    await page.waitForTimeout(1500);
    await page.keyboard.press("Escape");
    ok("Escape puts it back", await isBack(page));
    for (let i = 0; i < 2; i++) {
      await takeOut(page);
      await page.locator(SMALL).click();
      ok("its place puts it back", await isBack(page));
      await page.waitForTimeout(600);
    }
    const now = await page.evaluate(() => history.length);
    ok("the history does not pile up", now <= steps + 1, `${steps} -> ${now}`);

    await takeOut(page);
    await page.reload({ waitUntil: "networkidle" });
    ok("a reload keeps it out", await has(page, `${STAGE}[data-unlocked]`, LOADED));
    ok("with the notes", await waitForPins(await contentFrame(page)));
    await (await contentFrame(page)).evaluate(() => location.reload()).catch(() => {});
    await page.waitForTimeout(2500);
    ok("also when only the page in it is loaded again", await waitForPins(await contentFrame(page)));
    await page.keyboard.press("Escape");
    ok("Escape after a reload", (await isBack(page)) && (await search()) === "?a=1");
    await close();
  },

  async "other ways back"() {
    const { page, close } = await visit(1440, 900);
    const before = await fixed(page, SMALL);
    await takeOut(page);
    await page.mouse.click(1420, 880);
    ok("a click on the dimmed page puts it back", await isBack(page));
    await page.waitForTimeout(600);
    await page.locator(SMALL).dblclick();
    await page.waitForTimeout(1500);
    const agree = await page.evaluate((s) => !!document.querySelector(s) === (location.hash === "#phone"), `${STAGE}[data-on]`);
    ok("a double click ends clean", agree);
    if (await isOut(page)) await page.keyboard.press("Escape");
    ok("and goes back", await isBack(page));
    ok("nothing has moved", moved(before, await fixed(page, SMALL)) <= 0.5);
    await takeOut(page);
    await page.setViewportSize({ width: 900, height: 800 });
    ok("a narrow window puts it back", await isBack(page));
    ok("and has none", !(await box(page, SMALL)) && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)));
    await close();
  },

  async "a first visit"() {
    const { page, picture, close } = await visit(1440, 900, { firstVisit: true });
    ok("the bubble comes by itself", await has(page, `${SMALL}[data-hint]`));
    await page.waitForTimeout(400);
    await picture("bubble");
    ok("no sideways scroll with it", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(2500);
    ok("and not again", (await page.locator(`${SMALL}[data-hint]`).count()) === 0);
    await close();
  },

  async "reduced motion"() {
    const { page, close } = await visit(1440, 900, { reducedMotion: "reduce" });
    // from here on each frame is looked at, so that a short movement is seen too
    await page.evaluate(() => {
      window.__moved = new Set();
      const look = () => {
        for (const a of document.getAnimations()) {
          const { target, pseudoElement } = a.effect;
          const { duration, delay } = a.effect.getTiming();
          window.__moved.add(`${target.className || target.localName}${pseudoElement ?? ""}: ${a.transitionProperty ?? a.animationName ?? "script"}, ${duration + delay} ms`);
        }
        window.requestAnimationFrame(look);
      };
      look();
    });
    /** What has moved since the last time it was asked. */
    const moving = () =>
      page.evaluate(() => {
        const names = [...window.__moved];
        window.__moved.clear();
        return names.join("; ");
      });
    await page.locator(SMALL).click();
    ok("comes out at once", await has(page, `${STAGE}[data-unlocked]`, LOADED));
    await page.waitForTimeout(500);
    const away = await moving();
    ok("nothing moves on the way out", !away, away);
    await page.keyboard.press("Escape");
    ok("and goes back at once", await comes(page, (s) => !document.querySelector(s).hasAttribute("data-out"), SMALL, 400));
    await page.waitForTimeout(500);
    const back = await moving();
    ok("nothing moves on the way back", !back, back);
    await close();
  },

  async "without scripts"() {
    const { page, close } = await visit(1440, 900, { javaScriptEnabled: false, firstVisit: true });
    const link = page.locator(SMALL);
    ok("it is there, and a link to the demo with the notes", (await link.isVisible()) && /^\/demo\/#doodl=[\w-]+$/.test(await link.getAttribute("href")));
    await link.click();
    await page.waitForURL(/\/demo\/#doodl=/);
    ok("the link goes there", true);
    await close();
  },
};

try {
  for (const [name, scene] of Object.entries(scenes)) {
    console.log(`== ${name}`);
    try {
      await scene();
    } catch (error) {
      ok(`${name} ran to the end`, false, String(error?.message ?? error).slice(0, 500));
    }
  }
} finally {
  await browser.close();
}
console.log(`== summary\n${summary()}\npictures: ${out}\n${failed() ? `${failed()} FAILED` : "ALL PASS"}`);
process.exit(failed() ? 1 : 0);
