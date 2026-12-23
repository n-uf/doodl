// Saved drawings: save, reload, open from the gallery and edit, on the web document and on a PDF.

import { collectErrors, markPdfWords, near, openPdf, themedContext } from "./lib.mjs";

const DRAWINGS_KEY = "doodl-studio-drawings";
const WIDTH = 1440;
const HEIGHT = 900;
const TEXT = ".react-pdf__Page__textContent span";

/** What is stored, to the letter. Edits are written 0.3 s after the last one. */
async function raw(page) {
  await page.waitForTimeout(600);
  return page.evaluate((key) => localStorage.getItem(key), DRAWINGS_KEY);
}

/** The stored drawings: name, document and "page:mark id" of each mark. */
const stored = async (page) =>
  JSON.parse((await raw(page)) ?? '{"drawings":[]}').drawings.map((d) => ({
    name: d.name,
    document: d.document?.id ?? d.document?.kind,
    marks: d.shapes.map((m) => `${m.page ?? "-"}:${m.shape.id}`),
  }));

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

/** Chooses another PDF and waits until the text of the one before it has gone and its own is there. */
async function changePdf(page, name) {
  const before = await page.$(TEXT);
  await page.locator("#docs button", { hasText: name }).click();
  await page.waitForFunction((span) => !span?.isConnected, before, { timeout: 20000 });
  await page.locator(TEXT).first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
}

/** Goes to a page of the open PDF by the sidebar and waits for its text. */
async function goToPage(page, n) {
  await page.locator(`#prail [data-pg="${n}"]`).click();
  await page.locator(`.pcont[data-pn="${n}"] ${TEXT}`).first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
}

/** Where a listed mark lies on its page: the outline shown while its row is hovered, from the page's corner. */
async function placeOf(page, row, origin) {
  await page.locator("#mlist .xr").nth(row).locator(".xid").click();
  await page.waitForTimeout(1200);
  await page.locator("#mlist .xr").nth(row).hover();
  await page.waitForTimeout(300);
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
  const place = await placeOf(page, 0, "#memo");
  const toast = await save(page, "Web check");
  ok("saved web: the toast says so", toast === "Saved “Web check”", toast);
  const before = await stored(page);
  const text = await raw(page);

  await openFromGallery(page, url, "Web check");
  ok("saved web: opens with its mark", await counts(page, 1));
  const again = await placeOf(page, 0, "#memo");
  ok("saved web: the mark is where it was", near(place, again), `${place} | ${again}`);
  ok("saved web: opening writes nothing", (await raw(page)) === text);
  await picture(page, "saved-web");

  await drawOver(page, "#memo h2");
  const after = (await stored(page))[0];
  ok("saved web: an edit adds to the drawing", after.marks.length === 2 && after.marks[0] === before[0].marks[0], after.marks.join(" "));
  await page.reload({ waitUntil: "networkidle" });
  ok("saved web: a reload keeps it", (await stored(page))[0].marks.length === 2);
  await openFromGallery(page, url, "Web check");
  ok("saved web: it opens again with both marks", await counts(page, 2));
  ok("saved web: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

async function onPdf({ browser, url, picture, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: WIDTH, height: HEIGHT } });
  const page = await context.newPage();
  const errors = collectErrors(page, { consoleErrors: true });
  await page.goto(url, { waitUntil: "networkidle" });
  await openPdf(page);
  const first = await markPdfWords(page);
  await goToPage(page, 2);
  if (!first || !(await markPdfWords(page))) {
    ok("saved PDF: a mark drawn on two pages", false);
    await context.close();
    return;
  }
  const SECOND = '.pcont[data-pn="2"]';
  const place = await placeOf(page, 1, SECOND);
  await save(page, "PDF check");
  const before = (await stored(page))[0];
  const text = await raw(page);
  ok(
    "saved PDF: its document and pages are kept",
    before.document === "guide" && before.marks.length === 2 && before.marks[0].startsWith("1:") && before.marks[1].startsWith("2:"),
    JSON.stringify(before),
  );

  await openFromGallery(page, url, "PDF check");
  ok("saved PDF: opens on its PDF with its marks", (await counts(page, 2)) && (await page.locator("#docs button.on").innerText()).includes("doodl guide.pdf"));
  await page.locator(TEXT).first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
  await goToPage(page, 2);
  const again = await placeOf(page, 1, SECOND);
  ok("saved PDF: the mark on page 2 is where it was", near(place, again), `${place} | ${again}`);
  ok("saved PDF: opening writes nothing", (await raw(page)) === text);
  await picture(page, "saved-pdf");
  await markPdfWords(page);
  const after = (await stored(page))[0];
  ok("saved PDF: an edit adds to the drawing", after.marks.length === 3 && before.marks.every((mark) => after.marks.includes(mark)), after.marks.join(" "));

  // another PDF's marks stay out of it, and coming back goes on with it
  await changePdf(page, "Sample: services agreement.pdf");
  const drawn = await markPdfWords(page);
  ok("saved PDF: another PDF's marks stay out", drawn && (await counts(page, 1)) && JSON.stringify((await stored(page))[0]) === JSON.stringify(after));
  await changePdf(page, "doodl guide.pdf");
  await markPdfWords(page);
  const back = (await stored(page))[0];
  ok("saved PDF: coming back goes on with the drawing", back.marks.length === 4, back.marks.join(" "));
  ok("saved PDF: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

export default async function saved(run) {
  await run.scene(() => onWeb(run));
  await run.scene(() => onPdf(run));
}
