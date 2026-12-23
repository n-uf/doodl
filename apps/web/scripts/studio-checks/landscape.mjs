// A phone held sideways: the two rails, the document between them, the line of a selected mark, a PDF's controls, turning,
// and the same layout in the phone view's lying frame.

import { boxes, collectErrors, near, openPdf, themedContext, touchInput } from "./lib.mjs";

const SIZES = [[667, 331], [740, 360], [844, 390], [932, 430]];
const SPOTS = ["#memo h1", "#memo p >> nth=1", "#memo li >> nth=1"];
/** The line's buttons, whose boxes must stay put. */
const LINE = ["#mprev", "#mlistall", "#mnext", "#mside .mtgl", "#mside .mcp", "#mdel"];

async function open({ browser }, width, height, theme) {
  const context = await themedContext(browser, theme, { viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = collectErrors(page);
  return { context, page, errors };
}

/** What is wrong with the rails and the sheet, in a page or a frame: nothing, when all is well. */
const faults = (target) =>
  target.evaluate(() => {
    const wrong = [];
    const seen = (e) => !!e && e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const rect = (e) => e.getBoundingClientRect();
    const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const within = (a, b) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
    const screen = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const [left, right, desk] = ["#bar", "#mtop", "#desk"].map((s) => document.querySelector(s));
    const parts = { "left rail": rect(left), "right rail": rect(right), document: rect(desk) };
    const all = Object.entries(parts);
    for (const [i, [name, r]] of all.entries()) {
      if (!within(r, screen)) wrong.push(`${name} not inside`);
      for (const side of ["top", "bottom"]) if (Math.abs(r[side] - all[0][1][side]) > 0.5) wrong.push(`${name}: its ${side} is at ${r[side]}, the left rail's at ${all[0][1][side]}`);
      for (const [other, o] of all.slice(i + 1)) if (hit(r, o)) wrong.push(`${name} on ${other}`);
    }
    const rail = (name, root, buttons) => {
      const list = buttons.filter(seen);
      const rects = list.map(rect);
      const label = (b) => b.id || b.dataset.t || b.dataset.a;
      for (const [i, r] of rects.entries()) {
        if (!within(r, rect(root))) wrong.push(`${name}: ${label(list[i])} not inside`);
        if (r.width < 39.5 || r.height < 31.5) wrong.push(`${name}: ${label(list[i])} is ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        for (const [j, o] of rects.entries()) if (j > i && hit(r, o)) wrong.push(`${name}: ${label(list[i])} on ${label(list[j])}`);
      }
      return list.length;
    };
    const tools = rail("left", left, [...left.querySelectorAll("#pins button, #schip")]);
    if (tools !== 9) wrong.push(`${tools} of 9 buttons at the left`);
    rail("right", right, [...right.querySelectorAll(":scope > button, #pdfmore")]);
    for (const s of ["#menu", "#undoM", "#redoM", "#exportM"]) if (!seen(document.querySelector(s))) wrong.push(`${s} not seen`);
    for (const s of ["#chip", "#addrD", "#dact", "#pdfbar", "#smallphone", ".mline"]) if (seen(document.querySelector(s))) wrong.push(`${s} still there`);
    const between = parts["right rail"].right - parts["left rail"].left;
    const sheet = rect(document.querySelector("#memo:not([hidden])") ?? desk);
    if (sheet.width / between < 0.8) wrong.push(`the sheet has ${Math.round((sheet.width / between) * 100)} %`);
    if (desk.scrollTop === 0 && sheet.top > 12) wrong.push(`the sheet starts at ${sheet.top}`);
    if (document.documentElement.scrollWidth > innerWidth) wrong.push("the page scrolls sideways");
    if (!document.querySelector("#memo").hidden && desk.scrollWidth > desk.clientWidth + 1) wrong.push("the document scrolls sideways");
    return wrong;
  });

/** Draws a rectangle with a finger over each of the spots. */
async function drawMarks(context, page) {
  const touch = await touchInput(context, page);
  for (const spot of SPOTS) {
    await page.locator("#pins [data-t=rect]").tap();
    const element = page.locator(spot).first();
    await element.evaluate((x) => x.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(150);
    const r = await element.boundingBox();
    const desk = await page.locator("#desk").boundingBox();
    const [x0, x1] = [Math.max(r.x + 1, desk.x + 4), Math.min(r.x + r.width - 3, desk.x + desk.width - 16)];
    const [y0, y1] = [Math.max(r.y, desk.y + 6), Math.min(r.y + r.height, desk.y + desk.height - 6)];
    await touch("touchStart", x0, y0);
    for (let i = 1; i < 8; i++) await touch("touchMove", x0 + ((x1 - x0) * i) / 7, y0 + ((y1 - y0) * i) / 7);
    await touch("touchEnd");
    await page.waitForTimeout(350);
  }
  await page.locator("#pins [data-t=select]").tap();
}

const lineOn = (page) => page.locator("#mside.on").count();
const boxOf = (page, selector) => page.locator(selector).boundingBox();

/** The web document: marks, their line, the style strip, the document's end and a turn. */
async function web(run, width, height, theme) {
  const { ok, picture } = run;
  const { context, page, errors } = await open(run, width, height, theme);
  const name = `sideways ${width}x${height} ${theme}`;
  const shot = (suffix) => picture(page, `sideways-${width}-${theme}-${suffix}`);
  await page.goto(run.url, { waitUntil: "domcontentloaded" });
  const parts = ["#bar", "#mtop", "#desk", "#pins [data-t=rect]", "#schip", "#menu", "#exportM"];
  const first = await boxes(page, parts);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(900);
  const settled = await boxes(page, parts);
  ok(`${name} first paint = final layout`, near(first, settled), `${first} -> ${settled}`);
  const wrong = await faults(page);
  ok(`${name} rails and sheet`, !wrong.length, wrong.join("; "));
  const takeaways = await page.evaluate(() => {
    const heading = document.querySelector(".ds-takeaways h2");
    return { over: heading.getBoundingClientRect().top - heading.parentElement.getBoundingClientRect().top, size: parseFloat(getComputedStyle(heading).fontSize) };
  });
  ok(`${name} the takeaways' heading stands at the top of its box`, takeaways.over <= 18 && takeaways.size <= 18, JSON.stringify(takeaways));
  await shot("0");

  await drawMarks(context, page);
  // a drawn shape is selected (the library's rule), so its line is there; a tap beside the text lets go of it
  ok(`${name} a mark just drawn has its line`, (await lineOn(page)) === 1);
  const desk = await boxOf(page, "#desk");
  await page.touchscreen.tap(desk.x + 8, desk.y + desk.height / 2);
  await page.waitForTimeout(600);
  ok(`${name} no line without a selected mark`, (await lineOn(page)) === 0 && !(await page.locator(".tbox").isVisible()));
  await page.locator(SPOTS[1]).first().evaluate((x) => x.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(200);
  const at = await page.locator(SPOTS[1]).first().boundingBox();
  await page.touchscreen.tap(at.x + at.width / 2, Math.min(Math.max(at.y + at.height / 2, desk.y + 20), desk.y + desk.height - 20));
  await page.waitForTimeout(600);
  if (!(await lineOn(page))) {
    ok(`${name} a tap on a mark brings its line`, false);
    await shot("no-line");
    await context.close();
    return;
  }
  ok(`${name} a tap on a mark brings its line`, true);
  const tools = await boxOf(page, "#bar");
  const actions = await boxOf(page, "#mtop");
  const line = await boxOf(page, ".tbox");
  ok(
    `${name} the line stands between the rails`,
    line.x >= tools.x + tools.width && line.x + line.width <= actions.x && line.y + line.height <= height && line.height <= 46,
    JSON.stringify(line),
  );
  ok(`${name} the line says the text`, (await page.locator("#mline-text-1").innerText()).trim().length > 20);
  await shot("line");

  const stay = await boxes(page, LINE);
  await page.locator("#mside .mopen").tap();
  await page.waitForTimeout(600);
  const opened = await boxOf(page, ".tbox");
  ok(`${name} the text opens, half the height at most`, opened.height > line.height + 20 && opened.height <= height / 2 + 1, String(opened.height));
  ok(`${name} no button moves`, near(stay, await boxes(page, LINE)));
  await shot("text");
  const cleared = () =>
    page.evaluate(() => {
      const d = document.querySelector("#desk");
      d.scrollTop = d.scrollHeight;
      return [document.querySelector("#memo").getBoundingClientRect().bottom, document.querySelector(".tbox").getBoundingClientRect().top];
    });
  const before = await page.evaluate(() => document.querySelector("#desk").scrollTop);
  for (const [state, wait] of [["opened", 500], ["closed", 600]]) {
    if (state === "closed") await page.locator("#mside .mtgl").tap();
    await page.waitForTimeout(wait);
    const [end, top] = await cleared();
    ok(`${name} the document's end is clear of the ${state} line`, end <= top, `${end} ${top}`);
  }
  await page.evaluate((y) => (document.querySelector("#desk").scrollTop = y), before);
  await page.waitForTimeout(300);

  await page.locator("#mlistall").tap();
  await page.waitForTimeout(500);
  ok(`${name} the number opens the list of all marks`, (await page.locator(".mall li").count()) === SPOTS.length);
  ok(`${name} no button moves with the list`, near(stay, await boxes(page, LINE)));
  ok(`${name} the line says how many there are`, (await page.locator("#mside .mwc").innerText()).trim() === `${SPOTS.length} marks`);
  await shot("list");
  await page.locator(".mall .mrw").nth(1).tap();
  await page.waitForTimeout(1200);
  ok(`${name} a tap on a row goes there`, (await page.locator("#mlistall").innerText()).trim().startsWith("2"));
  if (await page.locator("#mfull.up").count()) await page.locator("#mside .mtgl").tap();
  await page.waitForTimeout(500);

  await page.locator("#schip").tap();
  await page.waitForTimeout(400);
  const strip = await boxOf(page, "#stylepop");
  const under = await boxOf(page, ".tbox");
  ok(
    `${name} the style opens beside the rail, clear of the line`,
    strip.x >= tools.x + tools.width && strip.x + strip.width <= actions.x + 0.5 && strip.y >= 0 && strip.y + strip.height <= under.y + 0.5,
    `${JSON.stringify(strip)} ${JSON.stringify(under)}`,
  );
  await shot("style");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // A turn upright and back: the selection, the tool and the place.
  const state = () =>
    page.evaluate(() => ({
      top: document.querySelector("#desk").scrollTop,
      number: document.querySelector("#mlistall")?.textContent,
      tool: document.querySelector("#pins [aria-pressed=true], .trow [aria-pressed=true]")?.dataset.t,
      picked: !document.querySelector("#mdel")?.disabled,
    }));
  const start = await state();
  await page.setViewportSize({ width: height, height: width });
  await page.waitForTimeout(1500);
  ok(`${name} upright it is the phone's layout`, (await page.locator("#tray .trow").count()) === 1 && (await page.locator("#mside").count()) === 0);
  ok(`${name} upright the mark is still selected`, (await state()).picked);
  await shot("upright");
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(1500);
  const back = await state();
  ok(
    `${name} a turn and back keeps the mark, the tool and the place`,
    back.picked && back.number === start.number && back.tool === start.tool && Math.abs(back.top - start.top) <= 2,
    `${JSON.stringify(start)} -> ${JSON.stringify(back)}`,
  );

  await page.locator("#mdel").tap();
  await page.waitForTimeout(600);
  ok(`${name} the line leaves with its mark`, (await lineOn(page)) === 0 && !(await page.locator(".tbox").isVisible()));
  ok(`${name} no page errors`, errors.length === 0, errors[0]);
  await context.close();
}

/** A PDF: its controls in the right rail, the strip with the rest, the find bar, and a turn. */
async function pdf(run, width, height, theme) {
  const { ok, picture } = run;
  const { context, page, errors } = await open(run, width, height, theme);
  const name = `sideways pdf ${width}x${height}`;
  const shot = (suffix) => picture(page, `sideways-pdf-${width}-${suffix}`);
  await page.goto(run.url, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await page.locator("#menu").tap();
  await page.waitForTimeout(500);
  await shot("drawer");
  await openPdf(page);
  const wrong = await faults(page);
  ok(`${name} rails`, !wrong.length, wrong.join("; "));
  const sheet = await boxOf(page, ".react-pdf__Page >> nth=0");
  const [left, right] = [await boxOf(page, "#bar"), await boxOf(page, "#mtop")];
  ok(`${name} the page takes its room, from the top`, sheet.width / (right.x + right.width - left.x) >= 0.8 && sheet.y <= 12, JSON.stringify(sheet));
  await shot("0");

  const number = async () => (await page.locator("#mtop .pg").innerText()).trim();
  const stay = ["#menu", "#mtop [data-a=prev]", "#mtop [data-a=next]", "#pdfmore", "#undoM", "#exportM"];
  const still = await boxes(page, stay);
  await page.locator("#mtop > [data-a=next]").tap();
  await page.waitForTimeout(1200);
  ok(`${name} a step to the next page`, (await number()).startsWith("2"), await number());
  await page.locator("#pdfmore").tap();
  await page.waitForTimeout(400);
  const strip = await boxOf(page, "#pdfstrip");
  ok(`${name} the rest opens beside the rail`, strip.x >= left.x + left.width && strip.x + strip.width <= right.x && strip.y >= 0 && strip.y + strip.height <= height, JSON.stringify(strip));
  ok(`${name} one fit button is seen`, (await page.locator("#mtop [data-a=fit]").locator("visible=true").count()) === 1);
  await shot("more");
  await page.keyboard.press("Escape");
  await page.locator("#mtop > [data-a=find]").tap();
  await page.waitForTimeout(400);
  const find = await boxOf(page, "#findhost .fb");
  ok(`${name} the find bar stands clear of the rail`, find.x >= left.x + left.width && find.x + find.width <= right.x, JSON.stringify(find));
  ok(`${name} no button of the rail moved`, near(still, await boxes(page, stay)));
  await shot("find");
  await page.locator("#mtop > [data-a=find]").tap();

  const before = await number();
  await page.setViewportSize({ width: height, height: width });
  await page.waitForTimeout(2200);
  ok(`${name} upright the PDF is still open`, await page.locator("#pdfbar").isVisible());
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(2200);
  ok(`${name} a turn and back keeps the page`, (await number()) === before, `${before} -> ${await number()}`);
  ok(`${name} no page errors`, errors.length === 0, errors[0]);
  await context.close();
}

/** The lying frame of the phone view, as both phones. */
async function framed(run, theme) {
  const { ok, picture } = run;
  const context = await themedContext(run.browser, theme, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(run.url, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await page.locator("#smallphone").click();
  await page.waitForSelector(".pp-stage[data-unlocked]", { timeout: 20000 });
  await page.waitForTimeout(1500);
  const values = page.locator(".pp-value");
  await values.nth(1).click();
  for (const phone of ["iphone", "android"]) {
    if (phone === "android") await values.nth(0).click();
    await page.waitForTimeout(1500);
    const frame = await (await page.locator(".pp-frame").elementHandle()).contentFrame();
    const size = await frame.evaluate(() => `${innerWidth}x${innerHeight}`);
    const wrong = await faults(frame);
    ok(`sideways framed ${phone} ${theme}`, !wrong.length, `${size} ${wrong.join("; ")}`);
    await picture(page, `sideways-framed-${phone}-${theme}`);
  }
  await context.close();
}

/** Where the layout begins and ends, and the lowest rail. */
async function limits(run) {
  const { context, page } = await open(run, 667, 320, "light");
  await page.goto(run.url, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const wrong = await faults(page);
  run.ok("sideways 667x320: every tool without scrolling", !wrong.length, wrong.join("; "));
  for (const [width, height, sideways] of [[760, 500, true], [960, 500, true], [961, 500, false], [760, 501, false], [1280, 480, false]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);
    const rails = await page.evaluate(() => document.querySelector("#mtop").checkVisibility());
    run.ok(`sideways ${width}x${height}: ${sideways ? "the rails" : "the floating bars"}`, rails === sideways && (await page.locator("#chip").isVisible()) === !sideways);
  }
  await context.close();
}

export default async function landscape(run) {
  for (const [width, height] of SIZES) for (const theme of ["light", "dark"]) await run.scene(() => web(run, width, height, theme));
  await run.scene(() => pdf(run, 667, 331, "light"));
  await run.scene(() => pdf(run, 844, 390, "dark"));
  for (const theme of ["light", "dark"]) await run.scene(() => framed(run, theme));
  await run.scene(() => limits(run));
}
