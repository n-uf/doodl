// The phone on the home page, in a browser, against a built site that is being served (the demo with it):
//
//   node scripts/phone-check.mjs <base url> <folder for the pictures>
//
// Its place at several widths, what loads when, the whole ride with a pin tapped, the turned phone, Escape, Back, Forward,
// a reload, reduced motion, a page without scripts, and that nothing on the page moves. It prints a PASS or FAIL line for
// each and exits 1 on a FAIL. It drives the demo package's Playwright, which is no dependency of this app; DOODL_CHROMIUM
// names a browser to use instead of Playwright's own.
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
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

/**
 * What a visitor of the demo may have: notes of their own (the example notes: were they seen in the phone, the share link
 * would show none), the dock folded away, and in this tab a Live session and an invitation.
 */
const OWN = {
  localStorage: { "doodl-notes:notes:/demo/": await readFile(new URL("../../../packages/doodl-notes-demo/site/example-notes.json", import.meta.url), "utf8"), "doodl-notes:settings": '{"min":true}', "doodl-notes:live-name": "Ada" },
  sessionStorage: { "doodl-notes:live": '{"path":"/demo/"}', "doodl-notes:live-invite": '{"path":"/demo/"}' },
};

async function visit(width, height, { path = "/", firstVisit = false, own = null, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...options });
  await context.addInitScript(
    ([hint, kept]) => {
      window.__shift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shift += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
      // (the page in the phone has a storage of its own by now or later: what is set here is the visitor's)
      if (window.top !== window) return;
      if (hint) localStorage.setItem(hint, "1");
      for (const [name, entries] of Object.entries(kept ?? {})) for (const [key, value] of Object.entries(entries)) window[name].setItem(key, value);
    },
    [firstVisit ? null : HINT_KEY, own],
  );
  const page = await context.newPage();
  const errors = collectErrors(page);
  const asked = [];
  /** Bytes of the site's own scripts, unpacked, and everything that went to another host. */
  const got = { scripts: 0, elsewhere: [] };
  page.on("request", (request) => {
    const { pathname, origin } = new URL(request.url());
    asked.push(pathname);
    if (/^http/.test(origin) && origin !== new URL(url).origin) got.elsewhere.push(origin);
  });
  page.on("websocket", (socket) => got.elsewhere.push(socket.url()));
  page.on("response", async (response) => {
    if (!/\/_astro\/.*\.js$/.test(new URL(response.url()).pathname)) return;
    got.scripts += (await response.body().catch(() => "")).length;
  });
  await page.goto(new URL(path, url).href, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  return { page, errors, asked, got, picture: (name) => page.screenshot({ path: join(out, `${name}.png`) }), close: () => context.close() };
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
        const { page, asked, got, errors, picture, close } = await visit(width, height, { colorScheme });
        const name = `${width} ${colorScheme}`;
        const small = await box(page, SMALL);
        ok(`${name}: ${width >= 1000 ? "there, 54 x 114" : "not there"}`, width >= 1000 ? Math.abs(small?.width - 54) < 0.6 && Math.abs(small?.height - 114) < 0.6 : !small, text(small));
        ok(`${name}: no sideways scroll, one h1`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelectorAll("h1").length === 1));
        ok(`${name}: nothing shifted while it loaded`, (await page.evaluate(() => window.__shift)) === 0);
        ok(`${name}: no phone, frame or style of it before a click`, !asked.some((path) => /\/view\.|^\/demo\//.test(path)) && !(await page.content()).includes("pp-lockscreen"), asked.filter((p) => p.includes("_astro")).join());
        // (the phone's own script is about 75 kB: it is not in another one either)
        ok(`${name}: and only a little script`, got.scripts > 0 && got.scripts < 10_000, `${got.scripts} bytes`);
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
      const { page, errors, asked, got, picture, close } = await visit(1440, 900, { colorScheme, own: OWN });
      const name = `ride ${colorScheme}`;
      const [before, place] = [await fixed(page), await box(page, SMALL)];
      const keeps = () => page.evaluate(() => JSON.stringify([localStorage, sessionStorage].map((s) => Object.entries(s).sort())));
      const kept = await keeps();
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
        return { bar: root.querySelector(".bar .shared")?.textContent, add: shown(".dock .launcher"), addons: root.querySelectorAll(".addon").length, strip: document.querySelector("[data-strip]").checkVisibility(), sideways: document.documentElement.scrollWidth > innerWidth, address: location.hash };
      });
      ok(`${name}: they are only read, and the demo's instructions are not there`, /^Shared notes \(4\)/.test(reading.bar) && !reading.add && !reading.addons && !reading.strip && !reading.sideways && !reading.address, JSON.stringify(reading));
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
      // taken over in the phone, the notes are saved there: half a second later, and not with the visitor's own
      const button = await frame.evaluate(() => {
        const r = document.querySelector("doodl-notes").shadowRoot.querySelector(".bar .import-shared").getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      await tap(page, frame, button);
      await page.waitForTimeout(1500);
      const taken = await frame.evaluate(() => [window.doodlNotes.getDocument().notes.length, (localStorage.getItem("doodl-notes:notes:/demo/") ?? "").length > 100]);
      ok(`${name}: the notes can be taken over in the phone`, taken[0] === 4 && taken[1], JSON.stringify(taken));
      ok(`${name}: what the visitor keeps is untouched, for the site and in the tab`, (await keeps()) === kept);
      ok(`${name}: nothing connects to anything`, !got.elsewhere.length && !asked.some((path) => /\/room-/.test(path)), got.elsewhere.join());
      await page.keyboard.press("Escape");
      ok(`${name}: Escape puts the phone back`, await isBack(page));
      ok(`${name}: the focus is on its place`, await page.evaluate((s) => document.activeElement === document.querySelector(s), SMALL));
      ok(`${name}: nothing on the page has moved`, moved(before, await fixed(page)) <= 0.5);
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

  async "the focus, and the page behind"() {
    const { page, close } = await visit(1440, 900);
    const region = page.getByRole("region", { name: "Phone frame" });
    const at = () =>
      page.evaluate((s) => {
        const active = document.activeElement;
        return { place: active === document.querySelector(s), inside: !!active?.closest(".notes-phone"), page: !active || active === document.body, name: active?.className || active?.localName };
      }, SMALL);
    const behind = () => page.evaluate(() => [".skip", ".bar", "h1", ".actions .button", ".note", ".shot", ".foot"].filter((s) => !document.querySelector(s).closest("[inert]")).join());
    const ways = {
      "a click": () => page.locator(SMALL).click(),
      // as in a browser where a click does not focus a link
      "a click without focus": async () => {
        await page.evaluate(() => document.activeElement?.blur());
        await page.locator(SMALL).evaluate((a) => a.click());
      },
      Forward: () => page.evaluate(() => history.forward()),
      "a reload": async () => {
        await page.locator(SMALL).click();
        await page.waitForTimeout(800);
        await page.reload({ waitUntil: "networkidle" });
      },
      "its address": async () => {
        await page.goto("about:blank");
        await page.goto(new URL("/#phone", url).href, { waitUntil: "networkidle" });
      },
    };
    ok("before the phone is out nobody is told of it", (await region.count()) === 0);
    for (const [name, way] of Object.entries(ways)) {
      await way();
      await has(page, `${STAGE}[data-unlocked]`, LOADED);
      await page.waitForTimeout(1500);
      const first = await at();
      ok(`${name}: the focus is on its place`, first.place, first.name);
      ok(`${name}: the page behind is out of reach`, !(await behind()), await behind());
      ok(`${name}: the phone has a role and a name`, (await region.count()) === 1 && (await page.locator(SMALL).getAttribute("aria-expanded")) === "true");
      // through the page in the phone too; in between the focus may be the browser's own
      const strays = [];
      let round = false;
      for (let i = 0; i < 80 && !round; i++) {
        await page.keyboard.press("Tab");
        const now = await at();
        if (!now.inside && !now.page) strays.push(now.name);
        round = now.place;
      }
      ok(`${name}: Tab goes through the phone and comes back to its place`, round && !strays.length, strays.slice(0, 4).join() || (round ? "" : "not in 80 steps"));
      await page.keyboard.press("Escape");
      ok(`${name}: put back, all of the page is in reach again`, (await isBack(page)) && (await page.evaluate(() => [...document.querySelectorAll("[inert]")].every((e) => e.closest(".notes-phone")))) && (await at()).place);
      await page.waitForTimeout(600);
    }
    // put back by Back while the focus is in the framed page
    await takeOut(page);
    await page.locator(".pp-frame").focus();
    await page.evaluate(() => history.back());
    ok("Back with the focus in the phone: it goes to its place", (await isBack(page)) && (await at()).place);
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
