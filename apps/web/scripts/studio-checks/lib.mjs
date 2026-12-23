// Shared helpers of the studio's layout checks (run.mjs).

/** The studio keeps its theme and layout under this localStorage key. */
export const PREFS_KEY = "doodl-studio-prefs";

/** One PASS or FAIL line per assertion; `failed()` counts the FAILs, and `summary()` names them again at the end. */
export function reporter() {
  let good = 0;
  const bad = [];
  return {
    ok(name, pass, more = "") {
      if (pass) good++;
      else bad.push(name);
      console.log(pass ? "PASS" : "FAIL", name, more);
    },
    failed: () => bad.length,
    summary: () => [...bad.map((name) => `failed: ${name}`), `${good} passed, ${bad.length} failed`].join("\n"),
  };
}

/** Set once the small phone's bubble has shown by itself, which it does on a first visit. */
const HINT_KEY = "doodl-phone-hint";

/**
 * A new context that starts in `theme`. A choice the page saves later survives a reload. It is not a first visit, so the
 * small phone's bubble does not come up over the page in the middle of a check; `firstVisit` makes it one.
 */
export async function themedContext(browser, theme, { firstVisit = false, ...options } = {}) {
  const context = await browser.newContext(options);
  await context.addInitScript(
    ([prefs, value, hint]) => {
      if (!localStorage.getItem(prefs)) localStorage.setItem(prefs, JSON.stringify({ theme: value }));
      if (hint) localStorage.setItem(hint, "1");
    },
    [PREFS_KEY, theme, firstVisit ? null : HINT_KEY],
  );
  return context;
}

/**
 * The page's uncaught errors and, with `consoleErrors`, its console errors. Errors from `/_vercel/` are ignored: the
 * analytics script exists only on Vercel.
 */
export function collectErrors(page, { consoleErrors = false } = {}) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (consoleErrors) {
    page.on("console", (m) => {
      if (m.type() === "error" && !/_vercel\//.test(m.location().url)) errors.push(m.text().slice(0, 200));
    });
  }
  return errors;
}

/** The boxes of the first match of each selector, as text: "x,y,width,height | …". */
export function boxes(page, selectors) {
  return page.evaluate(
    (list) =>
      list
        .map((selector) => {
          const element = document.querySelector(selector);
          if (!element) return `${selector} none`;
          const r = element.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height].map((v) => v.toFixed(1)).join();
        })
        .join(" | "),
    selectors,
  );
}

/** Whether two box texts are the same within half a pixel. An element that is not there has no place to keep. */
export function near(a, b) {
  const left = a.split(/[|,]/);
  const right = b.split(/[|,]/);
  return (
    !/\bnone\b/.test(`${a} ${b}`) &&
    left.length === right.length &&
    left.every((v, i) => Math.abs(Number(v) - Number(right[i])) <= 0.5 || v.trim() === right[i].trim())
  );
}

/** Opens the studio's guide PDF and waits for its first page and that page's text. */
export async function openPdf(page) {
  await page.locator("#docs button", { hasText: "doodl guide.pdf" }).click();
  await page.locator(".react-pdf__Page__canvas").first().waitFor({ timeout: 20000 });
  await page.locator(".react-pdf__Page__textContent span").first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
}

/** Draws a rectangle round some words of the open PDF, in the part of the page no bar covers. False without such words. */
export async function markPdfWords(page) {
  const find = () =>
    page.evaluate(() => {
      const card = document.querySelector(".card").getBoundingClientRect();
      const free = (r) => r.top > card.top + 70 && r.bottom < card.bottom - 140 && r.left > card.left + 90 && r.right < card.right - 60;
      for (const span of document.querySelectorAll(".react-pdf__Page__textContent span")) {
        const r = span.getBoundingClientRect();
        if (span.textContent.trim().length > 11 && r.width > 40 && r.height > 6 && free(r)) return [r.left, r.top, r.right, r.bottom];
      }
      return null;
    });
  let words = await find();
  for (let i = 0; !words && i < 6; i++) {
    await page.evaluate(() => document.querySelector("#desk").scrollBy(0, 150));
    await page.waitForTimeout(300);
    words = await find();
  }
  if (!words) return false;
  await page.keyboard.press("r");
  await page.mouse.move(words[0] - 6, words[1] - 4);
  await page.mouse.down();
  await page.mouse.move(words[0] + 30, words[1] + 8, { steps: 3 });
  await page.mouse.move(words[2] + 6, words[3] + 4, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  return true;
}

/**
 * The mouse in the phone that is out, in the framed page's own px: `drag` through some points, at rest for `rest` ms before
 * it lets go (less leaves a fling), and `tap`. It works in every engine.
 */
export async function framedFinger(page) {
  const element = page.locator(".pp-frame");
  const frame = await (await element.elementHandle()).contentFrame();
  const at = await element.boundingBox();
  const scale = at.width / (await frame.evaluate(() => innerWidth));
  /** A point of the framed page, on the screen. */
  const point = (x, y) => [at.x + x * scale, at.y + y * scale];
  const path = async (points, steps = 12) => {
    await page.mouse.move(...point(...points[0]));
    await page.mouse.down();
    for (let p = 1; p < points.length; p++) {
      const [[x0, y0], [x1, y1]] = [points[p - 1], points[p]];
      // (waits before each move, not after the last: a finger that rests before it is lifted makes no fling)
      for (let i = 1; i <= steps; i++) {
        await page.waitForTimeout(12);
        await page.mouse.move(...point(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps));
      }
    }
  };
  return {
    frame,
    at,
    point,
    /** The same without letting go. */
    press: path,
    async drag(points, rest = 250) {
      await path(points);
      if (rest) await page.waitForTimeout(rest);
      await page.mouse.up();
    },
    async tap(x, y) {
      await page.mouse.move(...point(x, y));
      await page.mouse.down();
      await page.waitForTimeout(30);
      await page.mouse.up();
      await page.waitForTimeout(300);
    },
  };
}

/** Touch input through the DevTools protocol (Chromium only). */
export async function touchInput(context, page) {
  const cdp = await context.newCDPSession(page);
  return (type, x, y) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
}
