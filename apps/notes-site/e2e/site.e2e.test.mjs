// The built site in headless Chromium (or Firefox, or WebKit): the home and /install/ on a desktop, a narrow window
// and a phone. Build first (`pnpm --filter doodl-notes-site build`), then `pnpm --filter doodl-notes-site test:browser`.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import * as playwright from "playwright";
import { serveDist } from "../scripts/serve-dist.mjs";

const DESK = { viewport: { width: 1440, height: 900 } };
const NARROW = { viewport: { width: 768, height: 900 } };
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SHOW_TAKES = 90_000;
/** The tracker's scenes, as its dots and its balloon name them. */
const SCENES = ["Draw", "Layers", "Copy for agent", "Find their place", "Share by a link", "Live sharing", "Your turn"];
// NOTES_BROWSER=firefox|webkit runs the same checks in that engine (the nuf sets `notes-site-firefox` and
// `notes-site-webkit*`); NOTES_PART=home|story|install one part alone.
const ENGINE = process.env.NOTES_BROWSER || "chromium";
const FIREFOX = ENGINE === "firefox";
const only = (part) => !!process.env.NOTES_PART && process.env.NOTES_PART !== part && `NOTES_PART=${process.env.NOTES_PART}`;
// (Playwright's Firefox gives a page a touch screen but not its media queries, so the page takes it for a mouse.)
const NO_TOUCH = FIREFOX && "needs a touch screen's media queries";
// How a test gets to read what was copied: a permission, or in Firefox a preference. DOODL_CHROMIUM: a Chromium of
// one's own, as the packages' browser checks take it. Firefox on a Linux without a screen finds no mouse, so it is told
// of one: 6 is a fine pointer (2) that can hover (4).
const LAUNCH = {
  chromium: { executablePath: process.env.DOODL_CHROMIUM || undefined },
  firefox: {
    firefoxUserPrefs: {
      "dom.events.testing.asyncClipboard": true,
      "ui.primaryPointerCapabilities": 6,
      "ui.allPointerCapabilities": 6,
    },
  },
  webkit: {},
};
const PERMISSIONS = { chromium: ["clipboard-read", "clipboard-write"], firefox: [], webkit: ["clipboard-read"] };

let site, browser;
before(async () => {
  site = await serveDist();
  browser = await playwright[ENGINE].launch(LAUNCH[ENGINE]);
});
after(async () => {
  await browser?.close();
  await site?.close();
});

/** A page that keeps what went wrong on it, what it asked for, and what moved by itself. `before`: what runs or is set up ahead of the page. */
async function open(path, how, { before: ahead, ...extra } = {}) {
  const options = { ...how, ...extra, acceptDownloads: true, permissions: PERMISSIONS[ENGINE] };
  if (FIREFOX) delete options.isMobile;
  const context = await browser.newContext(options);
  await ahead?.(context);
  // Each layout shift nobody asked for, with what moved (Chromium tells; a part in a shadow tree has no name).
  await context.addInitScript(() => {
    window.__shifts = [];
    const name = (node) => (!node ? "(in a shadow tree)" : node.nodeType === 3 ? `text "${node.textContent.slice(0, 30)}"` : `${node.localName}${node.id ? `#${node.id}` : ""}.${node.getAttribute("class") ?? ""}`);
    const box = (r) => [r.x, r.y, r.width, r.height].map(Math.round).join(" ");
    if (!PerformanceObserver.supportedEntryTypes.includes("layout-shift")) return;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__shifts.push({ at: Math.round(entry.startTime), value: entry.value, moved: entry.sources.map((s) => `${name(s.node)} [${box(s.previousRect)}] to [${box(s.currentRect)}]`) });
      }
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
/**
 * The page has not moved by itself, measured as browsers count it for a real visitor (Cumulative Layout Shift): the
 * worst burst of shifts, a burst ending after 1 s without one and lasting 5 s at most. (Over a whole show the shifts
 * add up past that: the tool's list opens and closes in the demonstration.) If it has, what moved, the largest first.
 */
async function still(page) {
  const shifts = (await page.evaluate(() => window.__shifts)).sort((a, b) => a.at - b.at);
  let worstBurst = 0;
  let burst = 0;
  let from = -Infinity;
  let last = -Infinity;
  for (const shift of shifts) {
    if (shift.at - last >= 1000 || shift.at - from >= 5000) [burst, from] = [0, shift.at];
    burst += shift.value;
    last = shift.at;
    worstBurst = Math.max(worstBurst, burst);
  }
  const largest = [...shifts].sort((a, b) => b.value - a.value).slice(0, 12);
  assert.ok(worstBurst < 0.05, `the page moved by itself (${worstBurst.toFixed(4)}):\n${largest.map((s) => `  ${s.at} ms, ${s.value.toFixed(4)}: ${s.moved.join(" | ")}`).join("\n")}`);
}

/** The home plays on by itself, scene after scene, until the visitor takes over; a check that looks at it takes over. */
async function takeOver(page) {
  await page.waitForFunction(() => window.wall?.story);
  await page.evaluate(() => window.wall.story.take());
}

/**
 * A real mouse at the middle of a control: it has to be the control that is there, not something lying over it.
 * `there(at)` may say that what lies over it stands for it already (and then nothing is pressed).
 */
async function press(page, selector, there) {
  const control = page.locator(selector);
  const box = await control.boundingBox();
  assert.ok(box, `${selector} is not on the screen`);
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const over = await control.evaluate(
    (element, at) => {
      const hit = document.elementFromPoint(at.x, at.y);
      return element.contains(hit) ? "" : `${hit?.localName}.${hit?.getAttribute("class")} ${hit?.textContent.trim().slice(0, 40)}`;
    },
    { x, y },
  );
  if (over && (await there?.({ x, y }))) return;
  assert.equal(over, "", `${selector}: at its middle lies ${over}`);
  await page.mouse.click(x, y);
}

/** To a scene by its dot, and until its words and its control stand. */
async function scene(page, n, part) {
  // The tracker's balloon stands on the dot of the scene the page is in, and may get there before the press does: then
  // the balloon, named as that dot's scene, is what lies over the dot, and the wait below holds the page to it.
  const balloon = (at) =>
    page.evaluate(([point, name]) => document.elementFromPoint(point.x, point.y)?.closest(".tr-ship")?.getAttribute("aria-valuetext") === name, [at, SCENES[n]]);
  await press(page, `#tracker button >> nth=${n}`, balloon);
  await page.waitForFunction((name) => document.querySelector(`[data-text="${name}"]`)?.hasAttribute("data-on"), part);
  await page.waitForTimeout(1200);
}

/** In the page: whether the last scene's "What it doesn't do" can be seen on the screen as it stands. */
const limitsShow = () => {
  const limits = document.getElementById("limits");
  const box = limits.getBoundingClientRect();
  return limits.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box.top < innerHeight && box.bottom > 0;
};

const hintShows = (page) =>page.evaluate(() => !!window.doodlNotes.host.shadowRoot.querySelector(".hint")?.getClientRects().length);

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

describe("the home", { skip: only("home") }, () => {
  for (const [name, how] of [["1440", DESK], ["768", NARROW]]) {
    test(`${name}, mouse: the show runs to its end with the bar at the right; Copy, Download, the tracker`, { timeout: SHOW_TAKES + 60_000 }, async () => {
      const { page, context, check } = await open("/", how);
      await takeOver(page);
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
      await still(page);
      assert.equal(await page.locator("[data-way]").evaluateAll((all) => all.filter((e) => e.matches("button")).length), 0);
      await copies(page, page.locator(".get-copy"), '<script src="/doodl-notes.js"></script>');
      await downloads(page, page.locator(".get-down"), "doodl-notes.js");
      await tracks(page);
      await check();
      await context.close();
    });
  }

  for (const [name, how] of [["768", TABLET], ["390", PHONE]]) {
    test(`${name}, touch: no bar, the marks are drawn to the end, Copy and Download`, { timeout: SHOW_TAKES, skip: NO_TOUCH }, async () => {
      const { page, context, check } = await open("/", how);
      await takeOver(page);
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

  // The words of the last scene are part of the same stage as the first: they are not to be seen until the story
  // gets there. (Wide and low enough, they are a block of their own further down.)
  for (const [name, how] of [["1440", DESK], ["1280x720", { viewport: { width: 1280, height: 720 } }], ["768", NARROW], ["768, touch", TABLET], ["390, touch", PHONE]]) {
    test(`${name}: "What it doesn't do" is not on the first screen`, { skip: how.hasTouch && NO_TOUCH }, async () => {
      const { page, context, check } = await open("/", how);
      await assert.rejects(page.waitForFunction(limitsShow, undefined, { timeout: 5000 }), { name: "TimeoutError" });
      await check();
      await context.close();
    });
  }

  for (const [name, how] of [["768", TABLET], ["390", PHONE]]) {
    test(`${name}, touch: left alone, the three marks are drawn before the page goes on`, { timeout: 60_000, skip: NO_TOUCH }, async () => {
      const { page, context, check } = await open("/", how);
      const gone = await page.waitForFunction(() => window.wall?.stage?.x > 0.05 && { steps: document.querySelectorAll("#steps button[data-done]").length }, undefined, { timeout: 45_000 });
      const { steps } = await gone.jsonValue();
      assert.ok(steps >= 3, `the page went on with ${steps} of the three marks drawn`);
      await check();
      await context.close();
    });
  }

  // Where the story plays, a phone's picture is at its start from the first moment: night, no marks, no step done. The
  // marks come one by one, and the third, the highlight, when the word it lies on reads "Sunrise".
  for (const [name, how] of [["768", TABLET], ["390", PHONE]]) {
    test(`${name}, touch: the first scene begins bare and its highlight comes with the sunrise`, { timeout: 60_000, skip: NO_TOUCH }, async () => {
      const { page, context, check } = await open("/", how, {
        before: (context) =>
          context.addInitScript(() => {
            window.__frames = [];
            (function look() {
              const site = document.getElementById("site");
              // (From when the page's own script has run.)
              if (site && document.documentElement.classList.contains("no-tool")) {
                window.__frames.push({ at: performance.now(), dawn: site.hasAttribute("data-dawn"), marks: site.querySelectorAll(".pinned").length, done: document.querySelectorAll("#steps button[data-done]").length });
              }
              requestAnimationFrame(look);
            })();
          }),
      });
      await page.waitForFunction(() => window.__frames.at(-1)?.marks === 3, undefined, { timeout: 30_000 });
      const frames = await page.evaluate(() => window.__frames);
      const early = frames.filter((frame) => frame.at - frames[0].at < 1500);
      assert.deepEqual(early.filter((frame) => frame.dawn || frame.marks || frame.done), [], "the picture does not begin bare");
      assert.ok(frames.every((frame) => frame.marks < 3 || frame.dawn), "the highlight lies on the night");
      assert.deepEqual([...new Set(frames.map((frame) => frame.marks))], [0, 1, 2, 3], "the marks do not come one by one");
      await check();
      await context.close();
    });
  }

  // The demonstration's notes stay out of the browser's storage (apart() in the home's home.js), so a second tab with
  // its own demonstration can't mix in; a visitor's own notes are stored and pass between tabs as the tool does it.
  test("two tabs: both shows end right, and the visitor's own notes still pass between them", { timeout: SHOW_TAKES + 60_000 }, async () => {
    const first = await open("/", DESK);
    await takeOver(first.page);
    const second = { page: await first.context.newPage() };
    await second.page.goto(`${site.url}/`);
    await takeOver(second.page);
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

  for (const [name, how, motion] of [["1440", DESK, "reduce"], ["768", NARROW, "reduce"], ["1440, with motion", DESK, "no-preference"]]) {
    test(`${name}: every control of every scene answers a real mouse at its middle`, { timeout: 150_000 }, async () => {
      const { page, context, check } = await open("/", how, { reducedMotion: motion });
      if (motion === "reduce") await page.waitForFunction(() => window.doodlNotes?.getDocument().notes.length === 3);
      else {
        await takeOver(page);
        await page.waitForFunction(() => window.doodlNotes);
      }
      const attribute = (selector, key) => page.locator(selector).getAttribute(key);
      const waitFor = (selector) => page.locator(selector).waitFor({ state: "attached", timeout: 5000 });
      // Draw: the card and the steps.
      await press(page, ".get-copy");
      await waitFor(".get-copy[data-done]");
      for (const step of ["draw", "live", "highlight", "notes", "text"]) {
        await page.evaluate(() => (document.getElementById("told").textContent = ""));
        await press(page, `#steps button[data-step="${step}"]`);
        await page.waitForFunction(() => /^Playing/.test(document.getElementById("told").textContent), undefined, { timeout: 5000 });
      }
      // Layers: the three, and the handle that turns them.
      await scene(page, 1, "apart");
      for (const layer of ["page", "marks", "words"]) {
        await press(page, `#layers button[data-layer="${layer}"]`);
        await waitFor(`#layers button[data-layer="${layer}"][aria-pressed="true"]`);
      }
      const turned = await attribute("#pull", "aria-valuenow");
      await press(page, "#pull");
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction((was) => document.getElementById("pull").getAttribute("aria-valuenow") !== was, turned);
      // Copy for agent.
      await scene(page, 2, "brief");
      await press(page, "#take");
      await waitFor("#take[data-done]");
      assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^# Review notes/);
      // Find their place.
      await scene(page, 3, "again");
      const arranged = await attribute("#arrange", "aria-pressed");
      await press(page, "#arrange");
      await page.waitForFunction((was) => document.getElementById("arrange").getAttribute("aria-pressed") !== was, arranged);
      // Share by a link.
      await scene(page, 4, "link");
      await press(page, "#share");
      await waitFor("#share[data-done]");
      assert.match(await page.evaluate(() => navigator.clipboard.readText()), /#doodl=/);
      // Live sharing.
      await scene(page, 5, "live");
      await press(page, "#who");
      await waitFor("#who-text[data-open]");
      await page.waitForTimeout(600);
      await press(page, "#who-close");
      await page.waitForFunction(() => document.getElementById("who").getAttribute("aria-expanded") === "false");
      // Your turn: the card again.
      await scene(page, 6, "end");
      assert.ok(await page.evaluate(limitsShow), `the last scene lacks "What it doesn't do"`);
      await page.waitForFunction(() => !document.querySelector(".get-copy[data-done]"), undefined, { timeout: 5000 });
      await press(page, ".get-copy");
      await waitFor(".get-copy[data-done]");
      await scene(page, 0, "draw");
      await check();
      await context.close();
    });
  }

  // The summary is a flex row: a question cut into pieces shows as gaps wider or narrower than a word space.
  test("each question reads as one line of text, with normal gaps between its words", async () => {
    const { page, context, check } = await open("/", DESK, { reducedMotion: "reduce" });
    const gaps = await page.locator(".asked summary").evaluateAll((all) =>
      all.map((summary) => {
        const words = [];
        const texts = document.createTreeWalker(summary, NodeFilter.SHOW_TEXT);
        for (let node; (node = texts.nextNode()); ) {
          for (const match of node.data.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            const rects = range.getClientRects();
            words.push({ word: match[0], left: rects[0].left, right: rects[rects.length - 1].right, top: rects[0].top });
          }
        }
        const size = parseFloat(getComputedStyle(summary).fontSize);
        return words.slice(1).flatMap((word, i) => {
          const gap = (word.left - words[i].right) / size;
          return Math.abs(word.top - words[i].top) < size / 2 && (gap < 0.1 || gap > 0.5) ? [`${words[i].word} ${word.word}: ${gap.toFixed(2)} em`] : [];
        });
      }),
    );
    assert.equal(gaps.length, 6);
    assert.deepEqual(gaps.flat(), []);
    await check();
    await context.close();
  });

  // A Linux without Helvetica shows DejaVu Sans, as wide as Verdana: no line of the headline block may leave its column
  // or lie under the install card.
  test("with a wide font the headline block stays in its column and clear of the card", async () => {
    const { page, context, check } = await open("/", DESK, { reducedMotion: "reduce" });
    await page.addStyleTag({ content: ':root { --sans: Verdana, "DejaVu Sans", sans-serif !important; }' });
    for (const [width, height] of [[1024, 768], [1280, 800], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(600);
      assert.match(await page.locator("[data-text=draw] .key").evaluate((e) => getComputedStyle(e).fontFamily), /^Verdana/);
      const wrong = await page.evaluate(() => {
        const column = document.querySelector("[data-text=draw] > div:first-child").getBoundingClientRect();
        const card = document.querySelector(".get-group").getBoundingClientRect();
        const found = new Set();
        for (const line of document.querySelectorAll("[data-text=draw] h1, [data-text=draw] .key, [data-text=draw] p.more:not(.phone), [data-text=draw] .side p, [data-text=draw] .facts li")) {
          const range = document.createRange();
          range.selectNodeContents(line);
          const name = line.id || line.className || line.localName;
          for (const box of range.getClientRects()) {
            if (box.width < 1) continue;
            if (line.closest("[data-text=draw] > div:first-child") && box.right > column.right + 1) found.add(`${name} leaves its column`);
            if (box.right > card.left + 1 && box.left < card.right - 1 && box.bottom > card.top + 1 && box.top < card.bottom - 1) found.add(`${name} lies under the card`);
            if (box.right > document.documentElement.clientWidth) found.add(`${name} leaves the page`);
          }
        }
        return [...found];
      });
      assert.deepEqual(wrong, [], `at ${width} x ${height}`);
    }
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

  test("without JavaScript: /#live-sharing comes to its words with who can see what, and nothing lies behind the picture", async () => {
    const { page, context, check } = await open("/#live-sharing", DESK, { javaScriptEnabled: false });
    const heading = await page.locator("[data-text=live] h2").boundingBox();
    assert.ok(heading.y >= 0 && heading.y < 200, `the heading is at ${heading.y}`);
    // (By its class: a search by text passes over what is in <noscript>.)
    const first = page.locator(".who-still dt").first();
    assert.ok(await first.isVisible());
    assert.equal(await first.textContent(), "Whoever has the link");
    const title = page.locator("#limits p");
    await title.scrollIntoViewIfNeeded();
    assert.ok(await title.evaluate((p) => {
      const box = p.getBoundingClientRect();
      return p.contains(document.elementFromPoint(box.x + 20, box.y + box.height / 2));
    }), `"What it doesn't do" is covered`);
    await check();
    await context.close();
  });

  // The story starts by itself and goes on for more than a moment: there is a button that stops it, and nothing else the
  // visitor presses in it sets it going again.
  test("the story can be stopped, and only its button sets it going again", { timeout: 90_000 }, async () => {
    const { page, context, check } = await open("/", DESK);
    const toggle = page.locator("#auto");
    const going = () => page.evaluate(() => window.wall.story.auto);
    await page.waitForFunction(() => window.wall?.story?.auto && window.doodlNotes);
    await page.waitForTimeout(1500);
    assert.equal(await toggle.getAttribute("aria-label"), "Pause");
    const box = await toggle.boundingBox();
    await toggle.click();
    assert.equal(await going(), false);
    assert.equal(await toggle.getAttribute("aria-label"), "Play");
    assert.deepEqual(await toggle.boundingBox(), box, "the button moved");
    // The show under way ended as it would have: its three notes stand.
    await page.waitForFunction(() => window.doodlNotes.getDocument().notes.length === 3);
    await press(page, '#steps button[data-step="draw"]');
    assert.equal(await going(), false, "a step set the story going");
    await scene(page, 5, "live");
    await page.locator("#tracker button >> nth=5").dispatchEvent("click");
    assert.equal(await going(), false, "a dot set the story going");
    const who = async () => {
      await press(page, "#who");
      await page.locator("#who-text[data-open]").waitFor();
      await page.waitForTimeout(700); // (the sheet is still coming down)
      await press(page, "#who-close");
      await page.waitForFunction(() => document.getElementById("who").getAttribute("aria-expanded") === "false");
      await page.waitForTimeout(700);
    };
    await who();
    assert.equal(await going(), false, "closing who can see what set the story going");
    const at = await page.evaluate(() => scrollY);
    await page.waitForTimeout(6000);
    assert.equal(await page.evaluate(() => scrollY), at, "the page moved after it was stopped");
    await press(page, "#auto");
    assert.equal(await going(), true);
    assert.equal(await toggle.getAttribute("aria-label"), "Pause");
    // And who reads who can see what is not carried on afterwards.
    await who();
    assert.equal(await going(), false);
    await check();
    await context.close();
  });

  // A desktop page zoomed to 200 % is a window of these sizes: every word of the first screen can be read, every step
  // can be pressed, and the picture is there.
  for (const [width, height] of [[960, 540], [720, 450], [640, 400], [512, 384]]) {
    test(`${width}x${height}, mouse (a page at 200 %): the words, the steps and the picture are all there`, async () => {
      const { page, context, check } = await open("/", { viewport: { width, height } }, { reducedMotion: "reduce" });
      await page.waitForFunction(() => window.doodlNotes?.getDocument().notes.length === 3);
      await page.waitForTimeout(600);
      const wrong = await page.evaluate(() => {
        const found = [];
        const band = document.querySelector(".stage .band").getBoundingClientRect();
        for (const line of document.querySelectorAll("[data-text=draw] h1, [data-text=draw] .key, [data-text=draw] p.more:not(.phone), [data-text=draw] .side p, [data-text=draw] .facts li, .get-copy")) {
          line.scrollIntoView({ block: "nearest" });
          const box = line.getBoundingClientRect();
          const name = line.id || line.className || line.localName;
          if (!box.height) found.push(`${name} is not shown`);
          else if (box.right > band.right + 1 || box.left < band.left - 1) found.push(`${name} is cut at the side`);
          else if (box.top < band.top - 1 || box.top > band.bottom - 8) found.push(`${name} cannot be scrolled to`);
        }
        for (const step of document.querySelectorAll("#steps button")) {
          const box = step.getBoundingClientRect();
          if (!step.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) found.push(`step ${step.dataset.step} is covered or off the screen`);
        }
        if (document.getElementById("wall").clientHeight < 80) found.push("the picture has no height");
        return found;
      });
      assert.deepEqual(wrong, []);
      await check();
      await context.close();
    });
  }

  // A phone: in one column the picture would stand over every question, so it does not go along. The stage leaves with
  // the last scene and the questions begin under it. A tablet and a desktop keep it, above or beside them.
  for (const [name, how, leaves] of [
    ["390x844, touch", PHONE, true],
    ["390x844, touch, less motion", { ...PHONE, reducedMotion: "reduce" }, true],
    ["844x390, touch", { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }, true],
    ["768x1024, touch", TABLET, false],
    ["1440x900", DESK, false],
  ]) {
    test(`${name}: ${leaves ? "the picture leaves with the last scene, before the questions" : "the picture goes along to the questions"}`, { timeout: 60_000, skip: how.hasTouch && NO_TOUCH }, async () => {
      const { page, context, check } = await open("/", how);
      await takeOver(page);
      const end = await page.evaluate(() => window.wall.stage.place(6));
      // Half a screen past the last scene, one screen past it, and the page's end.
      for (const past of [0.5, 1, 100]) {
        const found = await page.evaluate(
          async ([top, screens]) => {
            scrollTo({ top: top + screens * innerHeight, behavior: "instant" });
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            const box = (selector) => document.querySelector(selector).getBoundingClientRect();
            return { stage: box("#stage").bottom, picture: box("#win").bottom, ask: box("#questions").top, height: innerHeight, wider: document.documentElement.scrollWidth - document.documentElement.clientWidth };
          },
          [end, past],
        );
        const at = `${past} screens past the last scene: ${JSON.stringify(found)}`;
        if (leaves) assert.ok(found.stage <= found.ask + 1, `the stage lies over the questions, ${at}`);
        if (leaves && past >= 1) assert.ok(found.stage <= 1, `the stage is still there, ${at}`);
        if (!leaves) assert.ok(found.picture > 0 && found.picture <= found.height, `the picture is gone, ${at}`);
        assert.ok(found.wider <= 0, `the page scrolls sideways, ${at}`);
      }
      await check();
      await context.close();
    });
  }

  // The same by a finger, as a visitor gets there.
  test("375x812, touch: at the end of the page the picture is gone and covers no question", { skip: ENGINE !== "chromium" && "needs a touch gesture", timeout: 60_000 }, async () => {
    const { page, context, check } = await open("/", { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    const session = await context.newCDPSession(page);
    // Low-level touch events instead of Input.synthesizeScrollGesture: on Linux headless shell, synthetic touch scroll
    // gestures go through SyntheticGestureTargetAura and can leave scrollY at 0.
    for (let i = 0; i < 45; i++) {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 188, y: 620, id: 0 }] });
      for (let step = 1; step <= 8; step++) {
        await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 188, y: 620 - step * 50, id: 0 }] });
        await page.waitForTimeout(16);
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(120);
      if (await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY < 2)) break;
    }
    await page.waitForTimeout(1500);
    const found = await page.evaluate(() => {
      const covered = [...document.querySelectorAll(".asked summary")].filter((e) => {
        const box = e.getBoundingClientRect();
        const y = box.top + box.height / 2;
        return y > 0 && y < innerHeight && !e.contains(document.elementFromPoint(box.left + 40, y));
      });
      return {
        scrollY,
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight,
        covered: covered.map((e) => e.textContent.trim()),
        picture: document.getElementById("win").getBoundingClientRect().bottom,
      };
    });
    assert.ok(
      found.scrollHeight - found.innerHeight - found.scrollY < 2,
      `the swipes did not reach the end of the page: scrollY=${found.scrollY}, scrollHeight=${found.scrollHeight}, innerHeight=${found.innerHeight}`,
    );
    assert.deepEqual(found.covered, []);
    assert.ok(found.picture <= 0, `the picture still reaches down to ${found.picture}`);
    await check();
    await context.close();
  });

  // A note can come from storage, a link or a session. Its marks are put into the page's markup by the home, so what a
  // shape holds that is not a number must not get there.
  test("a kept note whose shape holds markup is not put into the page", { timeout: 60_000 }, async () => {
    const source = await open("/", DESK, { reducedMotion: "reduce" });
    await source.page.waitForFunction(() => window.doodlNotes?.getDocument().notes.length === 3);
    const kept = await source.page.evaluate(() => {
      const doc = window.doodlNotes.getDocument();
      const bad = structuredClone(doc.notes.find((note) => note.shapes[0]?.type === "rect"));
      Object.assign(bad, { id: "11111111-1111-4111-8111-111111111111", comment: "theirs" });
      bad.shapes[0].x = '0"/><img src="data:," onerror="window.__got=1">';
      return JSON.stringify({ ...doc, notes: [bad] });
    });
    await source.context.close();
    const { page, context } = await open("/", DESK, {
      reducedMotion: "reduce",
      before: (context) => context.addInitScript((text) => localStorage.getItem("doodl-notes:notes:/") ?? localStorage.setItem("doodl-notes:notes:/", text), kept),
    });
    await page.waitForFunction(() => window.doodlNotes?.getDocument().notes.some((note) => note.comment === "theirs"));
    await scene(page, 1, "apart");
    assert.equal(await page.evaluate(() => window.__got), undefined);
    assert.equal(await page.evaluate(() => document.querySelectorAll("#wall img").length), 0);
    await context.close();
  });

  test("back from the browser's cache the demo's notes stand again", async () => {
    const { page, context, check } = await open("/", DESK, { reducedMotion: "reduce" });
    const count = (n) => page.waitForFunction((n) => window.doodlNotes?.getDocument().notes.length === n, n, { timeout: 5000 });
    await count(3);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await count(0);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await count(3);
    await check();
    await context.close();
  });

  test("with storage blocked the page works", async () => {
    const { page, context, check } = await open("/", DESK, {
      reducedMotion: "reduce",
      before: (context) => context.addInitScript(() => Object.defineProperty(window, "localStorage", { configurable: true, get: () => { throw new DOMException("blocked", "SecurityError"); } })),
    });
    await page.waitForFunction(() => window.doodlNotes?.getDocument().notes.length === 3);
    assert.equal(await page.evaluate(() => (sessionStorage.setItem("kept", "yes"), sessionStorage.getItem("kept"))), "yes");
    await check();
    await context.close();
  });

  test("when the tool's file does not come, the page stands with its words and marks", async () => {
    const { page, context } = await open("/", DESK, { reducedMotion: "reduce", before: (context) => context.route("**/doodl-notes.js", (route) => route.abort()) });
    await page.waitForFunction(() => document.documentElement.classList.contains("no-tool") && document.querySelectorAll("#site .pinned").length === 3);
    assert.ok(await page.locator("h1").isVisible());
    await context.close();
  });

  test("when a script of the page does not come, every word is there as without script", async () => {
    const { page, context } = await open("/", DESK, { before: (context) => context.route("**/_design/home-stage.*", (route) => route.abort()) });
    await page.waitForFunction(() => !document.documentElement.classList.contains("js"));
    assert.ok(await page.getByRole("heading", { name: "Copy for agent" }).isVisible());
    await context.close();
  });

  // Opened at Live sharing, the play may set the dock in its window before the scroll's own picture of it does.
  test("opened at /#live-sharing and scrolled back, no picture of the dock is left behind", { timeout: 60_000 }, async () => {
    const { page, context, check } = await open("/#live-sharing", DESK);
    await page.waitForFunction(() => window.wall?.stage?.x === 5 && window.doodlNotes, undefined, { timeout: 20_000 });
    await page.waitForTimeout(5000);
    await page.locator("#ship").focus();
    await page.keyboard.press("Home");
    await page.waitForFunction(() => window.wall.stage.x === 0);
    await page.waitForTimeout(1500);
    assert.equal(await page.locator("[data-travel]").count(), 0);
    assert.equal(await page.evaluate(() => getComputedStyle(window.doodlNotes.host.shadowRoot.querySelector(".dock")).visibility), "visible");
    await check();
    await context.close();
  });

  test("a press on Live while the demo has its second person opens Live", { timeout: 60_000 }, async () => {
    const { page, context, check } = await open("/", DESK);
    await page.waitForFunction(() => document.querySelector('#steps button[data-step="live"]')?.hasAttribute("aria-current"), undefined, { timeout: 30_000 });
    await page.waitForTimeout(1500);
    const button = await page.evaluate(() => {
      const box = window.doodlNotes.host.shadowRoot.querySelector(".dock .addon").getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await page.mouse.click(button.x, button.y);
    await page.waitForFunction(() => window.doodlNotes.host.shadowRoot.querySelector(".live-field input")?.getClientRects().length, undefined, { timeout: 5000 });
    await check();
    await context.close();
  });
});

describe("the home left alone", { skip: only("story") }, () => {
  test("the story plays on by itself to its end", { timeout: 330_000 }, async () => {
    const { page, context, check } = await open("/", DESK);
    await page.waitForFunction(() => window.wall?.stage?.x >= 5.99, undefined, { timeout: 240_000 });
    assert.ok(await page.evaluate(() => scrollY > innerHeight), "the page did not go on");
    // The last scene plays to its end: then the story is over, with the star there and what the tool doesn't do.
    await page.waitForFunction(() => !window.wall.story.auto && window.wall.story.now >= window.wall.story.ALL - 0.5, undefined, { timeout: 60_000 });
    assert.ok(await page.locator("#wish").isVisible());
    assert.ok(await page.evaluate(limitsShow), `the last scene lacks "What it doesn't do"`);
    await check();
    await context.close();
  });
});

describe("/install/", { skip: only("install") }, () => {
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
      // No choice moves a control, and the bar comes by the tool's address, never as inline text (a strict
      // Content-Security-Policy allows the one and not the other).
      await page.evaluate(() => {
        window.__inline = 0;
        new MutationObserver((list) => {
          for (const change of list) for (const node of change.addedNodes) if (node.localName === "script" && !node.src) window.__inline++;
        }).observe(document.documentElement, { childList: true, subtree: true });
      });
      const places = () =>
        page.evaluate(() => [...document.querySelectorAll("label.up.r, label.br, #theme label, #key button, .switch, #pane-tag .get-copy")].map((e) => [e.getBoundingClientRect()].map((r) => [r.x, r.y + scrollY, r.width, r.height])[0]));
      const before = await places();
      const follows = () => page.waitForFunction(() => document.documentElement.dataset.dock === "on", undefined, { timeout: 15_000 });
      // (Each by its label, which is what a visitor presses.)
      for (const choice of ["input[name=live]", "input[name=anywhere]", "input[value=dark]", "input[value=auto]", "input[name=keys]", "input[name=keys]"]) {
        await page.locator(`label:has(${choice})`).first().click();
        await page.waitForTimeout(100);
        await follows();
        const moved = (await places()).filter((box, i) => box.some((value, side) => Math.abs(value - before[i][side]) > 0.5));
        assert.deepEqual(moved, [], `${choice} moved a control`);
      }
      assert.equal(await page.evaluate(() => window.__inline), 0);
      const room = await page.locator(".files li[data-for=live] code").nth(1).textContent();
      for (const file of ["doodl-notes.js", "doodl-notes-live.js", "doodl-notes-anywhere.js", room]) await downloads(page, page.getByRole("link", { name: `Download ${file}` }), file);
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

  // What an address names goes into the code to copy and into the page: only what the page itself offers is taken.
  for (const query of ["?way=npm", '?position="]', '?theme=x"y&key="><img src=x onerror=1>', "?position=__proto__&way=constructor"]) {
    test(`/install/${query} shows the default tag`, async () => {
      const { page, context, check } = await open(`/install/${query}`, DESK);
      await page.waitForFunction(() => document.documentElement.dataset.dock === "on");
      assert.equal((await page.locator("#code").innerText()).trim(), '<script src="/doodl-notes.js"></script>');
      // (Taken for the package way, the card would go blank: nothing stands there for a package yet.)
      assert.equal(await page.evaluate(() => document.documentElement.hasAttribute("data-packaged")), false);
      assert.ok(await page.locator("#pane-tag").isVisible());
      await check();
      await context.close();
    });
  }

  test("/install/ takes what the page offers from its address, and its heading reads as words", async () => {
    const { page, context, check } = await open("/install/?position=right&theme=dark&key=Ctrl%2B.", DESK);
    await page.waitForFunction(() => document.documentElement.dataset.dock === "on");
    const code = await page.locator("#code").innerText();
    for (const part of ['data-position="right"', 'data-theme="dark"', 'data-key="Ctrl+."']) assert.ok(code.includes(part), code);
    assert.match(await page.locator("h1").textContent(), /a website with/);
    await check();
    await context.close();
  });

  test("a share link stays on /install/ after the reader went to Options and made a choice", async () => {
    const source = await open("/", DESK, { reducedMotion: "reduce" });
    await source.page.waitForFunction(() => window.doodlNotes?.getDocument().notes.length === 3);
    const link = await source.page.evaluate(() => window.doodlNotes.getLink());
    await source.context.close();
    const { page, context, check } = await open(`/install/${link.slice(link.indexOf("#"))}`, DESK);
    const shared = () => page.waitForFunction(() => window.doodlNotes?.host.shadowRoot.querySelector(".shared")?.offsetParent, undefined, { timeout: 10_000 });
    await shared();
    await page.locator('.list a[href="#options"]').click();
    await page.locator("label:has(input[value=dark])").first().click();
    await page.waitForFunction(() => document.documentElement.dataset.dock === "on");
    await shared();
    // The tool has read its part and taken it off again: the reader's place in the address stays.
    assert.equal(await page.evaluate(() => location.hash), "#options");
    assert.match(await page.evaluate(() => window.doodlNotes.host.shadowRoot.querySelector(".shared").textContent), /^Shared notes \(3\)/);
    await check();
    await context.close();
  });

  test("without JavaScript: a reference with the default tag", async () => {
    const { page, context, check } = await open("/install/", DESK, { javaScriptEnabled: false });
    assert.equal(await page.locator("h1").count(), 1);
    assert.ok(await page.locator("#code").isVisible());
    assert.ok(await page.locator("#options table").isVisible());
    await check();
    await context.close();
  });
});
