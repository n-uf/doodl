// Shared helpers of the studio's layout checks (run.mjs).

/** The studio keeps its theme and layout under this localStorage key. */
export const PREFS_KEY = "doodl-studio-prefs";

/** One PASS or FAIL line per assertion; `failed()` counts the FAILs. */
export function reporter() {
  let bad = 0;
  return {
    ok(name, pass, more = "") {
      if (!pass) bad++;
      console.log(pass ? "PASS" : "FAIL", name, more);
    },
    failed: () => bad,
  };
}

/** A new context that starts in `theme`. A choice the page saves later survives a reload. */
export async function themedContext(browser, theme, options) {
  const context = await browser.newContext(options);
  await context.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ theme: value }));
    },
    [PREFS_KEY, theme],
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

/** Whether two box texts are the same within half a pixel. */
export function near(a, b) {
  const left = a.split(/[|,]/);
  const right = b.split(/[|,]/);
  return (
    left.length === right.length &&
    left.every((v, i) => Math.abs(Number(v) - Number(right[i])) <= 0.5 || v.trim() === right[i].trim())
  );
}

/** Touch input through the DevTools protocol (Chromium only). */
export async function touchInput(context, page) {
  const cdp = await context.newCDPSession(page);
  return (type, x, y) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
}
