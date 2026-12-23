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

/** A tool, in the rail or in the upright phone's row. */
const tool = (page, name) => page.locator(`#pins [data-t=${name}], .trow [data-t=${name}]`).locator("visible=true").first();
/** Draws a rectangle with a finger, from one corner to the other. */
async function drag(touch, [x0, y0], [x1, y1]) {
  await touch("touchStart", x0, y0);
  for (let i = 1; i < 8; i++) await touch("touchMove", x0 + ((x1 - x0) * i) / 7, y0 + ((y1 - y0) * i) / 7);
  await touch("touchEnd");
}
/** Draws one over each of the spots. */
async function drawMarks(context, page, spots = SPOTS) {
  const touch = await touchInput(context, page);
  for (const spot of spots) {
    await tool(page, "rect").tap();
    const element = page.locator(spot).first();
    await element.evaluate((x) => x.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(150);
    const r = await element.boundingBox();
    const desk = await page.locator("#desk").boundingBox();
    const [x0, x1] = [Math.max(r.x + 1, desk.x + 4), Math.min(r.x + r.width - 3, desk.x + desk.width - 16)];
    const [y0, y1] = [Math.max(r.y, desk.y + 6), Math.min(r.y + r.height, desk.y + desk.height - 6)];
    await drag(touch, [x0, y0], [x1, y1]);
    await page.waitForTimeout(350);
  }
  await tool(page, "select").tap();
}

const lineOn = (page) => page.locator("#mside.on").count();
const boxOf = (page, selector) => page.locator(selector).boundingBox();

/**
 * What stands at the top of the document, under an upright phone's PDF bar: the start of a text, or the number of a page;
 * and how far it is scrolled. Every block is looked at, unlike in the studio's own search.
 */
const atTop = (page) =>
  page.evaluate(() => {
    const desk = document.querySelector("#desk");
    const bar = document.querySelector("#pdfbar");
    const line = Math.max(desk.getBoundingClientRect().top, bar.checkVisibility() && innerWidth <= 640 ? bar.getBoundingClientRect().bottom : 0);
    const isPdf = document.querySelector("#studio").dataset.doc === "pdf";
    const block = [...desk.querySelectorAll(isPdf ? "#pdf .pcont" : "#memo .memo-in :is(p,li,h2,h3)")].find((b) => {
      const r = b.getBoundingClientRect();
      return r.height > 0 && r.bottom > line + 1;
    });
    return { top: desk.scrollTop, most: desk.scrollHeight - desk.clientHeight, what: (isPdf ? block?.dataset.pn : block?.textContent.trim().slice(0, 48)) ?? "nothing" };
  });

/** Scrolls so that a block of text about `part` of the way down lies across the top. */
const scrollInto = (page, part) =>
  page.evaluate((share) => {
    const desk = document.querySelector("#desk");
    const top = desk.getBoundingClientRect().top;
    const block = [...desk.querySelectorAll("#memo .memo-in p")].find((b) => {
      const r = b.getBoundingClientRect();
      return r.height > 40 && r.top - top + desk.scrollTop > share * desk.scrollHeight;
    });
    const r = block.getBoundingClientRect();
    desk.scrollTop += r.top - top + r.height * 0.4;
  }, part);

/** Turns the phone, and waits until everything stands. */
async function turn(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(1500);
}
const same = (a, b) => a.what === b.what && Math.abs(a.top - b.top) <= 2;
const told = (...places) => places.map((p) => `${p.top.toFixed(0)} of ${p.most.toFixed(0)} "${p.what}"`).join(" -> ");

/** What a phone's turns lose of the place in the web document: nothing, when all is well. It starts and ends sideways. */
async function lostInText(page, width, height) {
  const lost = [];
  for (const [name, part, rest] of [["deep in the text", 0.4, 600], ["right after a scroll", 0.6, 50]]) {
    await scrollInto(page, part);
    await page.waitForTimeout(rest);
    const start = await atTop(page);
    if (start.top < 500) lost.push(`${name}: it did not scroll`);
    await turn(page, height, width);
    const upright = await atTop(page);
    if (upright.what !== start.what) lost.push(`${name}, upright: ${told(start, upright)}`);
    await turn(page, width, height);
    const back = await atTop(page);
    if (!same(start, back)) lost.push(`${name}, back: ${told(start, back)}`);
  }
  // near the end upright, there is less than a screen left of it sideways: it goes as far as it can, and comes back
  await turn(page, height, width);
  await page.evaluate(() => {
    const desk = document.querySelector("#desk");
    desk.scrollTop = desk.scrollHeight - desk.clientHeight - 10;
  });
  await page.waitForTimeout(600);
  const end = await atTop(page);
  if (end.top < 500) lost.push("at the end: it did not scroll");
  await turn(page, width, height);
  const cut = await atTop(page);
  if (cut.what !== end.what && cut.top < cut.most - 2) lost.push(`at the end, sideways: ${told(end, cut)}`);
  await turn(page, height, width);
  const again = await atTop(page);
  if (!same(end, again)) lost.push(`at the end, back: ${told(end, again)}`);
  await turn(page, width, height);
  return lost;
}

/** The same in a PDF, from the top of its fourth page: the page seen and the number told, upright and back. */
async function lostInPdf(page, width, height) {
  const lost = [];
  const number = async () => Number((await page.locator("#mtop .pg, #pdfbar .pg").locator("visible=true").first().innerText()).split("/")[0]);
  while ((await number()) < 4) {
    const before = await number();
    await page.locator("#mtop > [data-a=next]").tap();
    await page.waitForTimeout(1200);
    if ((await number()) === before) break;
  }
  const start = await atTop(page);
  if (start.what !== "4" || (await number()) !== 4) lost.push(`it is not at page 4: ${told(start)}`);
  await turn(page, height, width);
  await page.waitForTimeout(800);
  const upright = await atTop(page);
  if (upright.what !== "4" || (await number()) !== 4) lost.push(`upright: ${told(start, upright)}, number ${await number()}`);
  await turn(page, width, height);
  await page.waitForTimeout(800);
  const back = await atTop(page);
  if (back.what !== "4" || (await number()) !== 4 || Math.abs(back.top - start.top) > 2) lost.push(`back: ${told(start, back)}, number ${await number()}`);
  return lost;
}

/**
 * The turns, in a browser that does not keep a place by itself (as Safari); and the same with the studio's own keeping
 * switched off, where each of them has to be found lost: else the check would see nothing.
 */
async function turning(run, doc, off) {
  const [width, height] = [844, 390];
  const { context, page, errors } = await open(run, width, height, "light");
  if (off) {
    // use-keep-place.ts is the one that observes the document's stage: its observer hears of nothing
    await context.addInitScript(() => {
      const Native = window.ResizeObserver;
      window.ResizeObserver = class extends Native {
        observe(target, options) {
          if (target.id === "stage") this.disconnect();
          else super.observe(target, options);
        }
      };
    });
  }
  await page.goto(run.url, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "#desk{overflow-anchor:none}" });
  await page.waitForTimeout(700);
  if (doc === "pdf") {
    await page.locator("#menu").tap();
    await page.waitForTimeout(500);
    await openPdf(page);
  }
  const lost = await (doc === "pdf" ? lostInPdf : lostInText)(page, width, height);
  const name = `sideways turning, ${doc}`;
  if (!off) {
    run.ok(`${name}: the place is kept`, !lost.length, lost.join("; "));
    run.ok(`${name}: no page errors`, errors.length === 0, errors[0]);
  } else {
    const cases = doc === "pdf" ? ["upright"] : ["deep in the text", "right after a scroll", "at the end, back"];
    const unseen = cases.filter((one) => !lost.some((l) => l.startsWith(one)));
    run.ok(`${name}: without the keeping, each case is seen to be lost`, !unseen.length, `not seen: ${unseen.join(", ")}; seen: ${lost.join("; ")}`);
  }
  await context.close();
}

/** The insets of a phone with a notch, held sideways and upright (a browser on a desk reports none). */
const NOTCH = { sideways: { t: 0, r: 59, b: 21, l: 59 }, upright: { t: 59, r: 0, b: 34, l: 0 } };
const vars = (name, insets) => Object.entries(insets).map(([side, px]) => `--${name}-${side}:${px}px`).join(";");
/** The insets as they were before anything but the rails and the tray heeded them: the palette's script reads none. */
const unheeded = (insets) => `
  .dl{${vars("safe", { t: 0, r: 0, b: 0, l: 0 })};${vars("edge", Object.fromEntries(Object.entries(insets).map(([side, px]) => [side, Math.max(8, px)])))}}
  .dl .panel{bottom:18px!important;max-height:calc(100% - 28px)!important}
  .dl .modalw{padding:16px!important}
  .dl.app:not(.dr) .sb{transform:translateX(calc(-100% - 24px))!important}`;

/** What reaches under the notch, the corners or the home bar, of all that stands or opens at an edge. */
async function underNotch(page, held) {
  const under = [];
  const insets = NOTCH[held];
  const check = async (name, selector) => {
    const wrong = await page.evaluate(
      ([s, i]) => {
        const e = document.querySelector(s);
        if (!e?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return "is not there";
        const r = e.getBoundingClientRect();
        const by = [["left", i.l - r.left], ["top", i.t - r.top], ["right", r.right - (innerWidth - i.r)], ["bottom", r.bottom - (innerHeight - i.b)]].filter(([, px]) => px > 0.5);
        return by.map(([side, px]) => `${px.toFixed(0)} px too far ${side}`).join(", ");
      },
      [selector, insets],
    );
    if (wrong) under.push(`${name}: ${wrong}`);
  };
  const tap = async (selector) => {
    await page.locator(selector).locator("visible=true").first().tap();
    await page.waitForTimeout(500);
  };
  const escape = async () => {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
  };
  for (const [name, selector] of [["the actions", "#mtop"], ["the document", "#card"], ...(held === "sideways" ? [["the tools", "#bar"], ["the line", ".tbox"]] : [["the tray", ".tbox"]])]) await check(name, selector);

  await tap("#menu");
  await check("the drawer", "#sb");
  await tap("#bKeys");
  await check("the panel", ".panel.on");
  if (await page.locator(".lnote").isVisible()) under.push("the panel: it tells how to drag what can't be dragged");
  const drawer = await page.evaluate(() => document.querySelector("#sb").getBoundingClientRect().right);
  if (drawer > 0) under.push(`the closed drawer: ${drawer.toFixed(0)} px of it in the window`);
  await escape();

  if (held === "sideways") await tap("#schip");
  await tap("#bLine");
  await check("the palette", "#pal");
  await escape();
  await escape();

  await tap("#menu");
  await tap("#save");
  await check("the dialog", ".modal");
  const room = await page.evaluate(() => {
    const s = getComputedStyle(document.querySelector(".modalw"));
    return { t: s.paddingTop, r: s.paddingRight, b: s.paddingBottom, l: s.paddingLeft };
  });
  for (const [side, px] of Object.entries(insets)) if (parseFloat(room[side]) < px) under.push(`the dialog: its room has ${room[side]} at ${side}`);
  await page.locator(".modal [data-c]").tap();
  return under;
}

async function notch(run, held) {
  const [width, height] = held === "sideways" ? [844, 390] : [390, 844];
  for (const heeded of [true, false]) {
    const { context, page, errors } = await open(run, width, height, "dark");
    await page.goto(run.url, { waitUntil: "networkidle" });
    await page.addStyleTag({ content: heeded ? `.dl{${vars("safe", NOTCH[held])}}` : unheeded(NOTCH[held]) });
    await page.waitForTimeout(700);
    await drawMarks(context, page, [SPOTS[0]]);
    await page.waitForTimeout(500);
    if (heeded) await run.picture(page, `sideways-notch-${held}`);
    const under = await underNotch(page, held);
    if (heeded) {
      run.ok(`${held} with a notch: everything stands clear of it`, !under.length, under.join("; "));
      run.ok(`${held} with a notch: no page errors`, errors.length === 0, errors[0]);
    } else {
      // (upright no inset is at a side: the palette and the drawer have nothing to heed there)
      const cases = held === "sideways" ? ["the panel", "the closed drawer", "the palette", "the dialog"] : ["the panel", "the dialog"];
      const unseen = cases.filter((one) => !under.some((u) => u.startsWith(one)));
      run.ok(`${held} with a notch: unheeded, each is seen to lie under it`, !unseen.length, `not seen: ${unseen.join(", ")}; seen: ${under.join("; ")}`);
    }
    await context.close();
  }
}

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
  const chosen = async () => (await page.locator("#mlistall").innerText()).trim().split(" ")[0];
  const old = await chosen();
  await page.locator(".mall .mrw").nth(2).tap();
  await page.waitForTimeout(1200);
  ok(`${name} a tap on another row goes there`, old === "2" && (await chosen()) === "3", `${old} -> ${await chosen()}`);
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
  const frames = await page.evaluate(async () => {
    const own = window.requestAnimationFrame;
    let asked = 0;
    window.requestAnimationFrame = (run) => (asked++, own.call(window, run));
    await new Promise((done) => setTimeout(done, 500));
    window.requestAnimationFrame = own;
    return asked;
  });
  ok(`${name} the open style runs no frame loop`, frames < 5, `${frames} frames asked for in half a second`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  // opened over the text, it closes before it
  const open2 = () => page.evaluate(() => [".mfull.up", ".bar.open"].map((s) => !!document.querySelector(s)).join());
  await page.locator("#mside .mopen").tap();
  await page.waitForTimeout(500);
  await page.locator("#schip").tap();
  await page.waitForTimeout(400);
  const order = [await open2()];
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    order.push(await open2());
  }
  ok(`${name} Escape closes the style, then the text under it`, order.join(" ") === "true,true true,false false,false", order.join(" "));

  // A turn upright and back: the selection, the tool and the place. (`turning` has the places that are hard to keep.)
  const state = async () => ({
    ...(await atTop(page)),
    ...(await page.evaluate(() => {
      const bin = document.querySelector("#mdel");
      return {
        number: document.querySelector("#mlistall")?.textContent,
        tool: document.querySelector("#pins [aria-pressed=true], .trow [aria-pressed=true]")?.dataset.t,
        picked: !!bin && !bin.disabled,
      };
    })),
  });
  await scrollInto(page, 0.3);
  await page.waitForTimeout(400);
  const start = await state();
  ok(`${name} a mark is selected, and the document scrolled, before the turn`, start.picked && start.tool === "select" && start.top > 300, JSON.stringify(start));
  await turn(page, height, width);
  const upright = await state();
  ok(`${name} upright it is the phone's layout`, (await page.locator("#tray .trow").count()) === 1 && (await page.locator("#mside").count()) === 0);
  ok(`${name} upright the mark is still selected, and the same text is at the top`, upright.picked && upright.what === start.what, `${JSON.stringify(start)} -> ${JSON.stringify(upright)}`);
  await shot("upright");
  await turn(page, width, height);
  const back = await state();
  ok(
    `${name} a turn and back keeps the mark, the tool and the place`,
    back.picked && back.number === start.number && back.tool === start.tool && same(start, back),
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
  await page.waitForTimeout(300);

  // the strip opens over the opened text of a mark, not behind it
  const touch = await touchInput(context, page);
  const desk = await boxOf(page, "#desk");
  await tool(page, "rect").tap();
  await drag(touch, [desk.x + 60, desk.y + 50], [desk.x + desk.width - 120, desk.y + desk.height - 60]);
  await page.waitForTimeout(500);
  await tool(page, "select").tap();
  await page.locator("#mside .mopen").tap();
  await page.waitForTimeout(600);
  await page.locator("#pdfmore").tap();
  await page.waitForTimeout(400);
  /** What a finger meets in the middle of where the strip and the text overlap. */
  const meets = () =>
    page.evaluate(() => {
      const [a, b] = ["#pdfstrip", ".tbox"].map((s) => document.querySelector(s).getBoundingClientRect());
      const [x0, x1, y0, y1] = [Math.max(a.left, b.left), Math.min(a.right, b.right), Math.max(a.top, b.top), Math.min(a.bottom, b.bottom)];
      if (x1 - x0 < 4 || y1 - y0 < 4) return "they do not overlap";
      const at = document.elementFromPoint((x0 + x1) / 2, (y0 + y1) / 2);
      return at?.closest("#pdfstrip") ? "the strip" : at?.closest(".tbox") ? "the text" : "neither";
    });
  await shot("more-over-text");
  ok(`${name} the strip lies over the text of a mark`, (await meets()) === "the strip", await meets());
  // (the same with the rail under the tray, where the check has to see the strip behind it)
  const behind = await page.addStyleTag({ content: "#mtop{z-index:4!important}" });
  ok(`${name} the strip behind the text would be seen`, (await meets()) === "the text", await meets());
  await behind.evaluate((e) => e.remove());
  const both = () => page.evaluate(() => [".mfull.up", ".pstrip.on"].map((s) => !!document.querySelector(s)).join());
  const order = [await both()];
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    order.push(await both());
  }
  ok(`${name} Escape closes the strip, then the text under it`, order.join(" ") === "true,true true,false false,false", order.join(" "));

  // with both open and the focus in Find, Find closes first
  const opened = () => page.evaluate(() => ["#findhost .fb", ".pstrip.on", ".mfull.up"].filter((s) => document.querySelector(s)).join(" "));
  await page.locator("#mside .mopen").tap();
  await page.waitForTimeout(500);
  await page.locator("#pdfmore").tap();
  await page.waitForTimeout(400);
  await page.keyboard.press("ControlOrMeta+f");
  await page.waitForTimeout(400);
  const closing = [await opened()];
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    closing.push(await opened());
  }
  ok(`${name} Escape in Find closes Find, then the strip, then the text`, closing.join(" | ") === "#findhost .fb .pstrip.on .mfull.up | .pstrip.on .mfull.up | .mfull.up | ", closing.join(" | "));

  await turn(page, height, width);
  ok(`${name} upright the PDF is still open`, await page.locator("#pdfbar").isVisible());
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
  for (const doc of ["text", "pdf"]) for (const off of [false, true]) await run.scene(() => turning(run, doc, off));
  for (const held of ["sideways", "upright"]) await run.scene(() => notch(run, held));
  for (const theme of ["light", "dark"]) await run.scene(() => framed(run, theme));
  await run.scene(() => limits(run));
}
