// Saved drawings in the sidebar: save and name in place, reload, open, edit, rename, delete and Undo, on the web document,
// on a PDF and on the visitor's own; many of them, in low windows, in the drawer and in the framed phone. What is pressed
// and what stands beside it must keep its box.

import { readFile } from "node:fs/promises";
import { boxes, collectErrors, markPdfWords, near, openPdf, themedContext, touchInput } from "./lib.mjs";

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

/** Longer than anything in the list moves (0.3 s; the picture that flies into it 0.56 s). */
const MOVED = 700;
const FIELD = ".docs .nam .ni";
const row = (page, name) => page.locator("#docs .dw", { has: page.locator(".nm", { hasText: new RegExp(`^${name}$`) }) });
const documentRow = (page, key) => page.locator(`#docs [data-key="${key}"]`);
const names = (page) => page.locator("#docs .dw:not(.dead) .nm").allInnerTexts();
const current = (page) => page.locator("#docs [aria-current]").innerText();

async function save(page, name) {
  await page.locator("#save:visible, #save2:visible").first().click();
  await page.locator(FIELD).fill(name);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(MOVED);
}

/** Loads the page again and opens a drawing from the list, whose document may have to be unfolded first. */
async function openAfterReload(page, name, key = "web") {
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const fold = documentRow(page, key).locator(".tw");
  if ((await fold.getAttribute("aria-expanded")) === "false") {
    await fold.click();
    await page.waitForTimeout(MOVED);
  }
  await row(page, name).locator(".o").click();
}

/** Presses something and checks that all of `selectors` keep their boxes, right after it and when all has moved. */
async function keeps(page, ok, name, selectors, press) {
  const before = await boxes(page, selectors);
  await press();
  await page.waitForTimeout(60);
  const during = await boxes(page, selectors);
  await page.waitForTimeout(MOVED);
  const after = await boxes(page, selectors);
  ok(`${name}: nothing moves`, near(before, during) && near(before, after), `${before} -> ${during} -> ${after}`);
}

/** Copies the first stored drawing until there are `count`, and loads the page again. */
async function multiply(page, count) {
  await raw(page);
  await page.evaluate(
    ([key, n]) => {
      const list = JSON.parse(localStorage.getItem(key));
      const [first] = list.drawings;
      const day = 86_400_000;
      list.drawings = Array.from({ length: n }, (_, i) => ({ ...first, id: `copy-${i + 1}`, name: `Drawing ${i + 1}`, createdAt: Date.now() - (n - i) * day, updatedAt: Date.now() - (n - i) * day }));
      localStorage.setItem(key, JSON.stringify(list));
    },
    [DRAWINGS_KEY, count],
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(800);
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

/** Presses a row of another PDF, or of a drawing on it, and waits until the text of the one before has gone and its own is there. */
async function changePdf(page, button) {
  const before = await page.$(TEXT);
  await button.click();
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
  ok("saved web: nothing but the documents before the first save", (await page.locator("#docs .dw, #docs .kids, #docs .loose").count()) === 0 && (await page.locator("#save2").isDisabled()));
  await drawOver(page, "#memo h1");
  ok("saved web: a dot for marks that are not saved", (await page.locator("#docs .loose").count()) === 1);
  const place = await placeOf(page, 0, "#memo");
  const DOCK = ["#save2", "#export2", "#undo2", "#redo2"];
  await keeps(page, ok, "saved web, Save", [...DOCK, '[data-key="web"]'], () => page.locator("#save2").click());
  const typing = await page.evaluate((field) => {
    const e = document.querySelector(field);
    return { focused: e === document.activeElement, all: e?.selectionStart === 0 && e.selectionEnd === e.value.length && e.value.length > 0 };
  }, FIELD);
  ok("saved web: a name is there, selected, to be typed over", typing.focused && typing.all, JSON.stringify(typing));
  await picture(page, "saved-naming");
  await page.keyboard.type("Web check");
  await keeps(page, ok, "saved web, Enter", [...DOCK, "#docs .dw", "#openPdf"], () => page.keyboard.press("Enter"));
  ok("saved web: the row has the name and the focus", (await names(page)).join() === "Web check" && (await row(page, "Web check").locator(".o").evaluate((e) => e === document.activeElement)));
  ok("saved web: it is open, and Save says that it is kept", (await current(page)).startsWith("Web check") && (await page.locator("#save2.kept:disabled").count()) === 1 && (await page.locator("#docs .loose").count()) === 0);
  const before = await stored(page);
  const text = await raw(page);

  await openAfterReload(page, "Web check");
  ok("saved web: opens with its mark", await counts(page, 1));
  const again = await placeOf(page, 0, "#memo");
  ok("saved web: the mark is where it was", near(place, again), `${place} | ${again}`);
  ok("saved web: opening writes nothing", (await raw(page)) === text);
  await picture(page, "saved-web");

  await drawOver(page, "#memo h2");
  const after = (await stored(page))[0];
  ok("saved web: an edit adds to the drawing", after.marks.length === 2 && after.marks[0] === before[0].marks[0], after.marks.join(" "));
  await openAfterReload(page, "Web check");
  ok("saved web: a reload keeps it", (await stored(page))[0].marks.length === 2);
  ok("saved web: it opens again with both marks", await counts(page, 2));

  // the document itself has its own marks, and Ctrl/⌘+S saves them as another drawing
  await keeps(page, ok, "saved web, the document", [...DOCK, "#docs .dw", "#openPdf"], () => documentRow(page, "web").locator(".o").click());
  ok("saved web: the document closes the drawing", await counts(page, 0));
  await drawOver(page, "#memo h2");
  await page.keyboard.press("ControlOrMeta+s");
  await page.keyboard.type("Second");
  await page.keyboard.press("ControlOrMeta+s");
  await page.waitForTimeout(MOVED);
  ok("saved web: Ctrl/⌘+S saves and keeps the name, the newest first", (await names(page)).join() === "Second,Web check", (await names(page)).join());
  const ROWS = [...DOCK, "#docs .dw", "#docs .dw .sq", "#openPdf"];
  await keeps(page, ok, "saved web, opening", ROWS, () => row(page, "Web check").locator(".o").click());
  ok("saved web: the other one opens", (await counts(page, 2)) && (await current(page)).startsWith("Web check"));

  await row(page, "Web check").hover();
  await keeps(page, ok, "saved web, the pen", ROWS, () => row(page, "Web check").getByTitle("Rename", { exact: true }).click());
  await page.keyboard.type("Nothing");
  await keeps(page, ok, "saved web, Escape", ROWS, () => page.keyboard.press("Escape"));
  ok("saved web: Escape leaves the name", (await names(page)).join() === "Second,Web check");
  await page.keyboard.press("F2");
  await page.keyboard.type("Renamed");
  await page.keyboard.press("Enter");
  ok("saved web: the new name is kept", (await stored(page)).map((d) => d.name).sort().join() === "Renamed,Second");

  await row(page, "Renamed").hover();
  await keeps(page, ok, "saved web, Delete", ROWS, () => row(page, "Renamed").getByTitle("Delete").click());
  ok("saved web: it is deleted and leaves the page", (await stored(page)).length === 1 && (await counts(page, 0)));
  ok("saved web: the focus is on Undo", await page.evaluate(() => document.activeElement.matches(".dead .un")));
  await picture(page, "saved-deleted");
  await keeps(page, ok, "saved web, Undo", ROWS, () => page.keyboard.press("Enter"));
  ok("saved web: Undo brings it back onto the page", (await stored(page)).length === 2 && (await counts(page, 2)) && (await current(page)).startsWith("Renamed"));

  await row(page, "Second").hover();
  await row(page, "Second").getByTitle("Delete").click();
  await page.mouse.move(WIDTH / 2, HEIGHT / 2);
  await page.evaluate(() => document.activeElement.blur());
  await page.waitForTimeout(8000);
  ok("saved web: without Undo its row goes", (await page.locator("#docs .dw").count()) === 1);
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

  await openAfterReload(page, "PDF check", "sample:guide");
  ok("saved PDF: opens on its PDF with its marks", (await counts(page, 2)) && (await current(page)).startsWith("PDF check") && (await page.locator('#studio[data-doc="pdf"]').count()) === 1);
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

  // another PDF's marks stay out of it, and coming back to it goes on with it
  await changePdf(page, documentRow(page, "sample:agreement").locator(".o"));
  const drawn = await markPdfWords(page);
  ok("saved PDF: another PDF's marks stay out", drawn && (await counts(page, 1)) && JSON.stringify((await stored(page))[0]) === JSON.stringify(after));
  await changePdf(page, row(page, "PDF check").locator(".o"));
  await markPdfWords(page);
  const back = (await stored(page))[0];
  ok("saved PDF: coming back goes on with the drawing", back.marks.length === 4, back.marks.join(" "));
  ok("saved PDF: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

/** A drawing on the visitor's own PDF: the file is asked for again, known by its content, and never stored. */
async function onOwnPdf({ browser, url, picture, ok }) {
  const file = async (name, sample) => ({ name, mimeType: "application/pdf", buffer: await readFile(new URL(`../../public/${sample}`, import.meta.url)) });
  const lease = await file("lease.pdf", "sample-services-agreement.pdf");
  const other = await file("lease.pdf", "lumen-q3-2026-product-review.pdf");
  const context = await themedContext(browser, "light", { viewport: { width: WIDTH, height: HEIGHT } });
  const page = await context.newPage();
  const errors = collectErrors(page, { consoleErrors: true });
  /** Presses something that opens the file picker, and chooses there. */
  const choose = async (button, chosen) => {
    const [picker] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10000 }), button.click()]);
    await picker.setFiles(chosen);
    await page.waitForTimeout(MOVED);
  };
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await choose(page.locator("#openPdf"), lease);
  await page.locator(TEXT).first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
  ok("saved own PDF: a mark drawn", await markPdfWords(page));
  await save(page, "Lease check");
  const text = await raw(page);
  ok("saved own PDF: the PDF itself is not stored", text.length < 20_000 && !text.includes("%PDF"), `${text.length} characters`);

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const gone = page.locator("#docs .dc.gone");
  ok("saved own PDF: after a reload it is listed as not open", (await gone.innerText()).includes("NOT OPEN"), await gone.innerText());
  await gone.locator(".tw").click();
  await page.waitForTimeout(MOVED);
  await picture(page, "saved-own-not-open");
  const drawing = row(page, "Lease check").locator(".o");
  await choose(drawing, other);
  const toast = await page.locator(".toast").innerText();
  ok("saved own PDF: another file is refused", toast === "That is not the “lease.pdf” this drawing was made on" && (await gone.count()) === 1, toast);
  await picture(page, "saved-own-refused");
  ok("saved own PDF: and nothing is written", (await raw(page)) === text);
  await page.waitForTimeout(6000);
  await choose(drawing, other); // the very same file once more: the field must have been emptied
  ok("saved own PDF: refused again", (await page.locator(".toast.on").innerText()) === toast);
  await choose(drawing, { ...lease, name: "renamed.pdf" });
  ok("saved own PDF: the same file under another name opens it", (await counts(page, 1)) && (await gone.count()) === 0 && (await current(page)).startsWith("Lease check"));
  await page.locator(TEXT).first().waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
  await picture(page, "saved-own");
  ok("saved own PDF: opening writes nothing", (await raw(page)) === text);
  ok("saved own PDF: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

/** With 20 drawings the sidebar never overflows, and the shapes and the text under a mark keep their share. */
async function many({ browser, url, picture, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: WIDTH, height: HEIGHT } });
  const page = await context.newPage();
  const errors = collectErrors(page, { consoleErrors: true });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await drawOver(page, "#memo h1");
  await save(page, "First");
  await multiply(page, 20);
  ok("20 saved: the newest three and a row for the rest", (await names(page)).join() === "Drawing 20,Drawing 19,Drawing 18" && (await page.locator("#docs .dmo").innerText()).trim() === "17 more");
  await page.locator("#docs .dmo button").click();
  await page.waitForTimeout(MOVED);
  await row(page, "Drawing 1").locator(".o").click(); // the last one: the list has to scroll to it
  await counts(page, 1);
  await page.waitForTimeout(MOVED);
  // [height, least height of the marks' list]
  for (const [height, least] of [[HEIGHT, 3 * 38], [640, 100], [500, 0]]) {
    await page.setViewportSize({ width: WIDTH, height });
    await page.waitForTimeout(MOVED);
    const name = `20 saved, ${height} high`;
    const read = () =>
      page.evaluate(() => {
        const [sb, list, marks, open] = ["#sb", "#docs .dlist", "#mlist", "#docs .dw.cur"].map((s) => document.querySelector(s));
        const [l, o] = [list, open].map((e) => e.getBoundingClientRect());
        const text = document.querySelector("#sbtext.on .mt-scroll");
        return {
          over: sb.scrollHeight - sb.clientHeight,
          list: l.height,
          scrolls: list.scrollHeight > list.clientHeight,
          marks: marks.getBoundingClientRect().height,
          text: !!text && (text.scrollHeight <= text.clientHeight + 1 || text.clientHeight >= 56), // all of it, or three lines
          shown: o.top >= l.top - 0.5 && o.bottom <= l.bottom + 0.5,
        };
      });
    const plain = await read();
    if (height > 500) ok(`${name}: nothing overflows`, plain.over <= 1, `${plain.over} px`);
    ok(`${name}: the list scrolls in at least its old height`, plain.scrolls && plain.list >= 227.5, `${plain.list} px`);
    ok(`${name}: the marks keep their share`, plain.marks >= least, `${plain.marks} px`);
    if (height === HEIGHT) {
      ok(`${name}: the open row is in sight`, plain.shown, JSON.stringify(plain));
      await page.locator("#mlist .xr .xid").first().click();
      await page.waitForTimeout(MOVED);
      const marked = await read();
      ok(`${name}: the text under a mark has its place, and the list stays as it is`, marked.text && marked.list === plain.list, JSON.stringify(marked));
    }
    await picture(page, `saved-many-${height}`);
  }
  ok("20 saved: no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

/** In a low window the actions and the document's pill share the top row: they stay whatever the name, and a long one is cut. */
async function lowRow({ browser, url, picture, ok }, width) {
  const context = await themedContext(browser, "light", { viewport: { width, height: 600 } });
  const page = await context.newPage();
  const errors = collectErrors(page, { consoleErrors: true });
  const name = `documents ${width}x600`;
  const ACTIONS = ["#dact", "#undo2", "#redo2", "#export2", "#save2"];
  const loaded = async () => {
    await page.locator(TEXT).first().waitFor({ state: "attached", timeout: 20000 });
    await page.waitForTimeout(MOVED);
  };
  /** What the pill touches, or where it is not inside the card. */
  const faults = () =>
    page.evaluate(() => {
      const rect = (s) => document.querySelector(s).getBoundingClientRect();
      const pill = rect("#addrD");
      const card = rect("#card");
      const hit = (r) => r.width > 0 && pill.left < r.right - 0.5 && r.left < pill.right - 0.5 && pill.top < r.bottom - 0.5 && r.top < pill.bottom - 0.5;
      const wrong = ["#dact", "#pdfbar", "#chip", "#bar"].filter((s) => hit(rect(s)));
      if (pill.right > card.right - 7.5 || pill.left < card.left) wrong.push("the card's edge");
      if (pill.left < rect("#dact").right) wrong.push("the actions are not first");
      return wrong.join(", ");
    });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  ok(`${name}: the web page's pill is clear`, (await faults()) === "", await faults());
  await keeps(page, ok, `${name}, to a PDF`, ACTIONS, () => documentRow(page, "sample:guide").locator(".o").click());
  await loaded();
  ok(`${name}: a PDF's pill is clear`, (await faults()) === "", await faults());
  await keeps(page, ok, `${name}, to another PDF`, ACTIONS, () => documentRow(page, "sample:handbook").locator(".o").click());
  await loaded();
  const long = { name: `${"a very long name of a document ".repeat(6).trim()}.pdf`, mimeType: "application/pdf", buffer: await readFile(new URL("../../public/sample-services-agreement.pdf", import.meta.url)) };
  const line = () => page.locator("#pdfbar").evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const before = await line();
  await keeps(page, ok, `${name}, to a long name`, ACTIONS, async () => {
    const [picker] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10000 }), page.locator("#openPdf").click()]);
    await picker.setFiles(long);
  });
  await loaded();
  ok(`${name}: the PDF bar keeps its line`, (await line()) === before, `${before} -> ${await line()}`);
  ok(`${name}: the long name's pill is clear`, (await faults()) === "", await faults());
  ok(`${name}: the long name is cut`, await page.locator("#addrD .an").evaluate((e) => e.scrollWidth > e.clientWidth && e.clientWidth > 40));
  await picture(page, `saved-low-${width}`);
  await keeps(page, ok, `${name}, back to the web page`, ACTIONS, () => documentRow(page, "web").locator(".o").click());
  ok(`${name}: no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

/** The list in the phone's drawer, upright and sideways. */
async function inDrawer({ browser, url, picture, ok }, width, height) {
  const name = `saved ${width}x${height}`;
  const context = await themedContext(browser, "dark", { viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const touch = await touchInput(context, page);
  await page.locator("#pins [data-t=rect], .trow [data-t=rect]").locator("visible=true").first().tap();
  const heading = await page.locator("#memo h1").boundingBox();
  await touch("touchStart", heading.x + 4, heading.y + 4);
  for (let i = 1; i < 8; i++) await touch("touchMove", heading.x + 4 + i * 20, heading.y + 4 + i * 4);
  await touch("touchEnd");
  await page.waitForTimeout(500);

  await page.locator("#menu").tap();
  await page.waitForTimeout(MOVED);
  await keeps(page, ok, `${name}, Save`, ["#save", "#export", '[data-key="web"]'], () => page.locator("#save").tap());
  ok(`${name}: the name is typed in the drawer`, await page.evaluate((field) => document.activeElement.matches(field), FIELD));
  await picture(page, `saved-drawer-${width}-naming`);
  await page.locator(FIELD).fill("By finger");
  const ROWS = ["#save", "#docs .dw", "#docs .dw .sq", "#openPdf"];
  await keeps(page, ok, `${name}, the tick`, ROWS, () => page.locator("#docs .nam .ok").tap());
  ok(`${name}: the name is kept`, (await names(page)).join() === "By finger");
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("#docs button")]
      .filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map((e) => [e.getAttribute("aria-label") ?? e.textContent, e.getBoundingClientRect()])
      .filter(([, r]) => r.width < 35.5 || r.height < 35.5)
      .map(([label, r]) => `${label} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`),
  );
  ok(`${name}: everything is large enough for a finger`, !small.length, small.join(", "));
  await picture(page, `saved-drawer-${width}`);
  await keeps(page, ok, `${name}, Delete`, ROWS, () => row(page, "By finger").getByTitle("Delete").tap());
  ok(`${name}: it is deleted`, (await stored(page)).length === 0);
  await picture(page, `saved-drawer-${width}-deleted`);
  await keeps(page, ok, `${name}, Undo`, ROWS, () => page.locator("#docs .dead .un").tap());
  ok(`${name}: and back`, (await stored(page)).length === 1 && (await counts(page, 1)));

  await multiply(page, 20);
  await page.locator("#menu").tap();
  await page.waitForTimeout(MOVED);
  await page.locator("#docs .dmo button").tap();
  await page.waitForTimeout(MOVED);
  await picture(page, `saved-drawer-${width}-many`);
  await row(page, "Drawing 2").locator(".o").tap();
  await page.waitForTimeout(MOVED);
  ok(`${name}: a drawing far down opens, and the drawer closes`, (await counts(page, 1)) && (await page.locator("#studio.dr").count()) === 0);
  ok(`${name}: no page errors`, errors.length === 0, errors[0]);
  await context.close();
}

/** With reduced motion a new row has its height at once; without, it opens. */
async function motion({ browser, url, ok }) {
  for (const reducedMotion of ["reduce", "no-preference"]) {
    const context = await themedContext(browser, "light", { viewport: { width: WIDTH, height: HEIGHT }, reducedMotion });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    await drawOver(page, "#memo h1");
    const heights = await page.evaluate(async () => {
      document.querySelector("#save2").click();
      const seen = [];
      for (let i = 0; i < 40; i++) {
        await new Promise((next) => requestAnimationFrame(next));
        const box = document.querySelector("#docs .dw")?.closest(".rw");
        if (box) seen.push(Math.round(box.getBoundingClientRect().height));
      }
      return seen;
    });
    const steps = new Set(heights).size;
    const grows = heights.every((h, i) => i === 0 || h >= heights[i - 1]);
    ok(`saved, motion ${reducedMotion}: a new row ${reducedMotion === "reduce" ? "is there at once" : "opens smoothly"}`, reducedMotion === "reduce" ? steps === 1 : steps > 5 && grows, heights.join(" "));
    await context.close();
  }
}

/** The phone in its frame shows the drawings, and what is done to them there stays there. */
async function inFrame({ browser, url, picture, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: WIDTH, height: HEIGHT } });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await drawOver(page, "#memo h1");
  await save(page, "On the desk");
  const text = await raw(page);
  await page.goto(new URL("/phone", url).href, { waitUntil: "networkidle" });
  const frame = page.frameLocator(".pp-frame");
  await frame.locator("#menu").click({ timeout: 20000 });
  await page.waitForTimeout(MOVED);
  const inside = frame.locator("#docs .dw");
  ok("saved, framed: it has the drawing", (await inside.locator(".nm").innerText()) === "On the desk");
  await inside.hover();
  await inside.getByTitle("Delete").click();
  await page.waitForTimeout(MOVED);
  ok("saved, framed: deleting it there", (await frame.locator("#docs .dw.dead").count()) === 1);
  await picture(page, "saved-framed");
  ok("saved, framed: leaves the store as it was", (await raw(page)) === text);
  await context.close();
}

/** The page of saved drawings that was: its address leads to the studio. */
async function oldAddress({ browser, url, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: WIDTH, height: HEIGHT } });
  const page = await context.newPage();
  await page.goto(new URL("/gallery", url).href, { waitUntil: "networkidle" });
  ok("saved: /gallery leads to the studio", new URL(page.url()).pathname === "/" && (await page.locator("#studio").count()) === 1, page.url());
  await context.close();
}

export default async function saved(run) {
  await run.scene(() => onWeb(run));
  await run.scene(() => onPdf(run));
  await run.scene(() => onOwnPdf(run));
  await run.scene(() => many(run));
  await run.scene(() => lowRow(run, 1440));
  await run.scene(() => lowRow(run, 1000));
  await run.scene(() => inDrawer(run, 390, 844));
  await run.scene(() => inDrawer(run, 844, 390));
  await run.scene(() => inFrame(run));
  await run.scene(() => motion(run));
  await run.scene(() => oldAddress(run));
}
