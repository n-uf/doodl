// Saved drawings: save, reload, open from the gallery and edit, on the web document and on a PDF.

import { collectErrors, markPdfWords, near, openPdf, themedContext } from "./lib.mjs";

const DRAWINGS_KEY = "doodl-app-drawings";
const WIDTH = 1440;
const HEIGHT = 900;

/** The stored drawings: name, document and "page:mark id" of each mark. */
const stored = (page) =>
  page.evaluate(
    (key) =>
      JSON.parse(localStorage.getItem(key) ?? "[]").map((d) => ({
        name: d.name,
        document: d.document?.id ?? d.document?.kind,
        marks: d.shapes.map((m) => `${m.page ?? "-"}:${m.shape.id}`),
      })),
    DRAWINGS_KEY,
  );

/** Draws a rectangle over the first match of a selector on the web document. */
async function drawOver(page, selector) {
  const element = page.locator(selector).first();
  await element.evaluate((x) => x.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(200);
  const r = await element.boundingBox();
  await page.keyboard.press("r");
  await page.mouse.move(r.x + 2, r.y + 2);
  await page.mouse.down();
  await page.mouse.move(r.x + 60, r.y + 10, { steps: 3 });
  await page.mouse.move(r.x + 200, r.y + 20, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(500);
}

async function save(page, name) {
  await page.locator("#save:visible, #save2:visible").first().click();
  await page.getByRole("textbox", { name: "Drawing name" }).fill(name);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  return page.locator(".toast").innerText();
}

/** A new load of the gallery, then its Open button. */
async function openFromGallery(page, url, name) {
  await page.goto(new URL("/gallery", url).href, { waitUntil: "networkidle" });
  await page.locator("h3", { hasText: name }).locator("xpath=../..").getByRole("button", { name: "OPEN" }).click();
  await page.locator("#studio").waitFor({ timeout: 20000 });
}

/** Waits until the sidebar counts so many marks; false when it never does. */
async function counts(page, n) {
  try {
    await page.waitForFunction((want) => document.querySelector("#count")?.textContent === String(want), n, { timeout: 20000 });
    return true;
  } catch {
    return false;
  }
}

/** Where the first listed mark lies on its page: the outline shown while the list is hovered, from the page's corner. */
async function placeOfFirst(page, origin) {
  await page.locator("#mlist .xr").first().locator(".xid").click();
  await page.waitForTimeout(900);
  await page.locator("#mlist .xr").first().hover();
  await page.waitForTimeout(200);
  return page.evaluate((selector) => {
    const flash = document.querySelector("#flash").getBoundingClientRect();
    const from = document.querySelector(selector).getBoundingClientRect();
    return [flash.x - from.x, flash.y - from.y, flash.width, flash.height].map((v) => v.toFixed(1)).join();
  }, origin);
}

async function onWeb({ browser, url, picture, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: WIDTH, height: HEIGHT } });
  const page = await context.newPage();
  const errors = collectErrors(page, { consoleErrors: true });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await drawOver(page, "#memo h1");
  const place = await placeOfFirst(page, "#memo");
  const toast = await save(page, "Web check");
  ok("saved web: the toast says so", toast === "Saved “Web check”", toast);
  const before = await stored(page);

  await openFromGallery(page, url, "Web check");
  ok("saved web: opens with its mark", await counts(page, 1));
  ok("saved web: opening writes nothing", JSON.stringify(await stored(page)) === JSON.stringify(before));
  const again = await placeOfFirst(page, "#memo");
  ok("saved web: the mark is where it was", near(place, again), `${place} | ${again}`);
  await picture(page, "saved-web");

  await drawOver(page, "#memo h2");
  const after = (await stored(page))[0];
  ok("saved web: an edit adds to the drawing", after.marks.length === 2 && after.marks[0] === before[0].marks[0], after.marks.join(" "));
  await page.reload({ waitUntil: "networkidle" });
  ok("saved web: a reload keeps it", (await stored(page))[0].marks.length === 2);
  ok("saved web: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

async function onPdf({ browser, url, picture, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: WIDTH, height: HEIGHT } });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await openPdf(page);
  if (!(await markPdfWords(page))) {
    ok("saved PDF: a mark drawn", false);
    await context.close();
    return;
  }
  await save(page, "PDF check");
  const before = await stored(page);
  ok("saved PDF: its document and page are kept", before[0].document === "guide" && /^[1-9]/.test(before[0].marks[0] ?? ""), JSON.stringify(before));

  await openFromGallery(page, url, "PDF check");
  ok("saved PDF: opens on its PDF with its mark", (await counts(page, 1)) && (await page.locator("#docs button.on").innerText()).includes("doodl guide.pdf"));
  await page.locator(".react-pdf__Page__textContent span").first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
  await picture(page, "saved-pdf");
  await markPdfWords(page);
  const after = (await stored(page))[0];
  ok("saved PDF: an edit adds to the drawing", after.marks.length === 2 && after.marks.includes(before[0].marks[0]), after.marks.join(" "));

  // another PDF's marks stay out of it
  await page.locator("#docs button", { hasText: "Sample: services agreement.pdf" }).click();
  await page.locator(".react-pdf__Page__textContent span").first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
  const drawn = await markPdfWords(page);
  ok("saved PDF: another PDF's marks stay out", drawn && (await counts(page, 1)) && JSON.stringify((await stored(page))[0]) === JSON.stringify(after));
  ok("saved PDF: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

export default async function saved(run) {
  await run.scene(() => onWeb(run));
  await run.scene(() => onPdf(run));
}
