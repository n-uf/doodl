// The studio's "text under the mark": where it shows, its copy button, and the phone panel that carries it.

import { boxes, collectErrors, markPdfWords, near, openPdf, themedContext, touchInput } from "./lib.mjs";

/** A phrase of the home page's own text, under the mark the checks draw. */
const PHRASE = "vanilla TypeScript core";
const CLIPBOARD = ["clipboard-read", "clipboard-write"];

/** The first long paragraph of the document: the one the checks draw a rectangle over. */
function paragraphBox(page, bottomLimit) {
  return page.evaluate((limit) => {
    const element = [...document.querySelectorAll("#memo p")].find((x) => x.textContent.length > 150);
    const r = element.getBoundingClientRect();
    const tray = limit ? document.querySelector("#tray").getBoundingClientRect().top - 10 : Infinity;
    return [r.x, r.y, r.right, Math.min(r.bottom, tray - 70)];
  }, bottomLimit);
}

async function desktop({ browser, url, picture, ok }, theme, width, height) {
  const context = await themedContext(browser, theme, { viewport: { width, height }, permissions: CLIPBOARD });
  const page = await context.newPage();
  const errors = collectErrors(page, { consoleErrors: true });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  const name = `${theme}-${width}x${height}`;
  const shot = (suffix) => picture(page, `${name}-${suffix}`);
  await shot("0");

  // Draw a rectangle over a whole paragraph.
  await page.keyboard.press("r");
  const t = await paragraphBox(page, false);
  await page.mouse.move(t[0] - 8, t[1] - 5);
  await page.mouse.down();
  await page.mouse.move(t[0] + 200, t[1] + 40, { steps: 4 });
  await page.mouse.move(t[2] + 8, Math.min(t[3] + 5, height - 60), { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  await shot("1");

  const places = await page.evaluate(
    (phrase) =>
      [...document.querySelectorAll("#studio *, .dl *")]
        .filter(
          (e) =>
            !e.closest("#memo") &&
            e.children.length === 0 &&
            e.textContent.includes(phrase) &&
            e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }),
        )
        .map((e) => `${e.closest("aside,.sb") ? "sidebar" : "page"}:${e.className || e.tagName}`),
    PHRASE,
  );
  console.log("  places showing the text", JSON.stringify(places));
  ok(`${name} old card gone`, (await page.locator(".seltext").count()) === 0);

  const copy = page.locator(".mt-cp").locator("visible=true").first();
  const before = await copy.boundingBox();
  await copy.click();
  await page.waitForTimeout(250);
  const after = await copy.boundingBox();
  ok(`${name} copy keeps its box`, JSON.stringify(before) === JSON.stringify(after));
  ok(`${name} copied the text`, (await page.evaluate(() => navigator.clipboard.readText())).includes(PHRASE));
  ok(`${name} no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // With the sidebar closed, the floating line carries the text; it opens and Escape closes it.
  if (width === 1440) {
    await page.keyboard.press("\\");
    await page.waitForTimeout(700);
    await shot("2-closed");
    const opener = page.locator(".mline-cv").locator("visible=true");
    if (await opener.count()) {
      await opener.click();
      await page.waitForTimeout(600);
      await shot("3-open");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      ok(`${name} Escape closes`, (await opener.getAttribute("aria-expanded")) === "false");
    }
  }
  ok(`${name} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

async function phone({ browser, url, picture, ok }, theme, width) {
  const context = await themedContext(browser, theme, {
    viewport: { width, height: width === 390 ? 844 : 640 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    permissions: CLIPBOARD,
  });
  const page = await context.newPage();
  const errors = collectErrors(page);
  const name = `${theme}-phone-${width}`;
  const shot = (suffix) => picture(page, `${name}-${suffix}`);

  await page.goto(url, { waitUntil: "domcontentloaded" });
  const first = await boxes(page, ["#tray"]);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(900);
  const settled = await boxes(page, ["#tray"]);
  ok(`${name} first paint = final panel`, near(first, settled), `${first} -> ${settled}`);

  const touch = await touchInput(context, page);
  const toggle = page.locator("#mtoggle");
  const rectangle = () => page.locator("#tray").getByRole("button", { name: /^rectangle/i }).first();
  await rectangle().tap();
  await page.waitForTimeout(150);
  const t = await paragraphBox(page, true);
  const draw = async () => {
    await touch("touchStart", t[0] + 2, t[1] + 2);
    for (let i = 1; i <= 10; i++) {
      await touch("touchMove", t[0] + 2 + ((t[2] - t[0] - 4) * i) / 10, t[1] + 2 + ((t[3] - t[1] - 4) * i) / 10);
    }
    await touch("touchEnd");
    await page.waitForTimeout(700);
  };
  await draw();
  await shot("1");

  // The panel's tool buttons, each with its id or label: they must not move when the text is shown or hidden.
  const toolButtons = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("#tray button")]
        .filter((e) =>
          /rectangle|ellipse|delete|text under|show text|hide text|line colour|fill colour/i.test(
            e.getAttribute("aria-label") || e.title || e.textContent,
          ),
        )
        .map((e) => {
          const r = e.getBoundingClientRect();
          return {
            key: e.id || e.getAttribute("aria-label") || e.title || e.textContent.trim(),
            box: [r.x, r.y, r.width, r.height].map((v) => v.toFixed(1)).join(),
            visible: r.width > 0 && e.checkVisibility({ visibilityProperty: true }),
          };
        }),
    );
  const tools = async () => (await toolButtons()).map((b) => b.box).join(" | ");
  const panelHeight = () =>
    page.evaluate(() =>
      Math.round((document.querySelector(".tbox") ?? document.querySelector("#tray")).getBoundingClientRect().height),
    );
  const tap = async (ms = 450) => {
    await toggle.tap();
    await page.waitForTimeout(ms);
  };

  const base = await tools();
  const shown = await panelHeight();
  const document0 = await boxes(page, ["#memo", ".card"]);
  console.log("  panel height with text", shown);
  for (let i = 0; i < 3; i++) {
    await tap();
    const off = await panelHeight();
    ok(`${name} off ${i + 1}`, off < shown && near(base, await tools()), `${off} px`);
    if (i === 0) await shot("2-off");
    await tap();
    ok(`${name} on ${i + 1}`, (await panelHeight()) === shown && near(base, await tools()));
  }

  const closedButtons = await toolButtons();
  await page.locator("#tray [aria-expanded=false]").locator("visible=true").first().tap();
  await page.waitForTimeout(600);
  await shot("3-open");
  const opened = await panelHeight();
  // Opening hides a button on purpose ("Show the whole text" on the text line), so only those shown both times count.
  const openButtons = new Map((await toolButtons()).filter((b) => b.visible).map((b) => [b.key, b.box]));
  const both = closedButtons.filter((b) => b.visible && openButtons.has(b.key));
  const movedButtons = both.filter((b) => !near(b.box, openButtons.get(b.key))).map((b) => b.key);
  ok(
    `${name} opened, rows stay`,
    opened > shown && both.length > 0 && movedButtons.length === 0,
    `${opened} px, ${both.length} buttons compared${movedButtons.length ? `, moved: ${movedButtons.join(", ")}` : ""}`,
  );
  ok(`${name} page did not move`, near(document0, await boxes(page, ["#memo", ".card"])));

  // The end of the document can be scrolled clear of the panel, whatever its height.
  const gap = await page.evaluate(async () => {
    const memo = document.querySelector("#memo");
    let scroller = memo;
    while (
      scroller &&
      !(scroller.scrollHeight > scroller.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))
    ) {
      scroller = scroller.parentElement;
    }
    scroller ??= document.scrollingElement;
    const was = scroller.scrollTop;
    scroller.scrollTop = 1e9;
    await new Promise((resolve) => setTimeout(resolve, 400));
    const blocks = [...memo.querySelectorAll("a, p, li")].filter((x) => x.getClientRects().length);
    const last = Math.max(...blocks.map((x) => x.getBoundingClientRect().bottom));
    const top = (document.querySelector(".tbox") ?? document.querySelector("#tray")).getBoundingClientRect().top;
    scroller.scrollTop = was;
    return Math.round(top - last);
  });
  ok(`${name} end of page clear of the open panel`, gap >= 0, `${gap} px`);
  await tap();
  await tap();
  ok(`${name} off and on while open`, (await panelHeight()) >= shown);

  const small = await page.evaluate(() =>
    [...document.querySelectorAll("#tray button")]
      .filter((e) => e.checkVisibility())
      .map((e) => [e.getAttribute("aria-label") || e.textContent.trim(), e.getBoundingClientRect()])
      .filter(([, r]) => r.width < 35.5 || r.height < 35.5)
      .map(([label, r]) => `${label} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`),
  );
  ok(`${name} buttons 36 px or more`, small.length === 0, small.join(", "));
  ok(`${name} no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // Hiding the text is remembered across a reload.
  await tap(300);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await rectangle().tap();
  await draw();
  const kept = await panelHeight();
  ok(`${name} choice kept after reload`, kept < shown, `${kept} px`);
  await tap();
  ok(`${name} on again after reload`, (await panelHeight()) === shown);
  ok(`${name} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

/** With a PDF open in a low window the sidebar has no height left for the text: the floating line shows it. */
async function pdfInLowWindow({ browser, url, picture, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: 1280, height: 640 } });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await openPdf(page);
  const name = "PDF 1280x640";
  ok(`${name} words to mark`, await markPdfWords(page));
  const line = await page.evaluate(() => {
    const bar = document.querySelector(".mline-bar.on");
    return { shown: !!bar?.checkVisibility({ opacityProperty: true, visibilityProperty: true }), words: bar?.querySelector("p").textContent.trim() ?? "" };
  });
  ok(`${name} the floating line shows the words`, line.shown && line.words.length > 3, JSON.stringify(line.words.slice(0, 60)));
  await picture(page, "pdf-1280x640");
  await context.close();
}

/**
 * The home page's contents row counts its numbered sections from 01 upwards (10 on the current home copy). The numbers
 * are CSS counter content, which the page's scripts and the accessibility names don't give, so the check proves the
 * parts they come from: the row has a box and resets one counter, its links match the numbered section headings in
 * order, each link steps the counter once and prints it, and nothing between them resets it. It takes a picture of the
 * row too.
 */
async function contentsRow({ browser, url, picture, ok }) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url, { waitUntil: "networkidle" });
  const row = await page.evaluate(() => {
    const nav = document.querySelector(".ds-contents");
    if (!nav) return null;
    const style = (element, pseudo) => getComputedStyle(element, pseudo);
    const links = [...nav.querySelectorAll("a")];
    const sections = [...document.querySelectorAll("#memo :is(.ds-section, .ds-faq) > h2")].map((h) => h.id);
    const between = [...nav.querySelectorAll("*")];
    const box = nav.getBoundingClientRect();
    return {
      box: box.width > 0 && box.height > 0,
      reset: style(nav).counterReset,
      links: links.length,
      sections: sections.length,
      matchesSections: links.length === sections.length && links.every((a, i) => a.getAttribute("href") === `#${sections[i]}`),
      steps: [...new Set(links.map((a) => style(a).counterIncrement))],
      printed: links.every((a) => /counter\(ct, decimal-leading-zero\)/.test(style(a, "::before").content)),
      otherResets: between.filter((e) => style(e).counterReset !== "none").map((e) => e.tagName),
      otherSteps: between.filter((e) => e.tagName !== "A" && style(e).counterIncrement !== "none").map((e) => e.tagName),
    };
  });
  if (row) await picture(page.locator(".ds-contents"), "contents-row");
  ok(
    "contents row counts every section from 01",
    !!row &&
      row.box &&
      row.reset === "ct 0" &&
      row.links > 1 &&
      row.matchesSections &&
      // a section dropped together with its link still matches
      row.sections >= 10 &&
      row.steps.join() === "ct 1" &&
      row.printed &&
      row.otherResets.length === 0 &&
      row.otherSteps.length === 0,
    JSON.stringify(row),
  );
  await page.close();
}

/** Escape in Find closes Find, whatever is open behind it; elsewhere it closes that, and Find stays. */
async function escapeInFind({ browser, url, picture, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  await openPdf(page);
  await page.keyboard.press("r");
  const opened = () => page.evaluate(() => ["#findhost .fb", "#bar.open"].filter((s) => document.querySelector(s)).join(" "));
  const press = async (key) => {
    await page.keyboard.press(key);
    await page.waitForTimeout(400);
    return opened();
  };
  const style = async () => {
    await page.locator("#schip").click();
    await page.waitForTimeout(400);
    return opened();
  };

  const over = [await style(), await press("ControlOrMeta+f")];
  await picture(page, "find-over-style");
  over.push(await press("Escape"), await press("Escape"));
  ok("Escape in Find leaves the popover opened before it", over.join(" | ") === "#bar.open | #findhost .fb #bar.open | #bar.open | ", over.join(" | "));

  // the popover opened after it, first with the focus on its button, then back in Find
  const under = [await press("ControlOrMeta+f"), await style(), await press("Escape"), await style()];
  await page.locator("#findhost input").focus();
  under.push(await press("Escape"), await press("Escape"));
  ok(
    "Escape beside Find closes the popover, and in Find closes Find",
    under.join(" | ") === "#findhost .fb | #findhost .fb #bar.open | #findhost .fb | #findhost .fb #bar.open | #bar.open | ",
    under.join(" | "),
  );
  ok("Escape in Find: no page errors", errors.length === 0, errors[0]);
  await context.close();
}

/** With the text of a mark open, Escape first ends a half-drawn polygon, then closes the text. */
async function escapeInHand({ browser, url, picture, ok }) {
  const context = await themedContext(browser, "light", { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(900);
  await page.keyboard.press("\\");
  await page.waitForTimeout(700);
  await page.keyboard.press("r");
  const [x, y, right] = await paragraphBox(page, false);
  await page.mouse.move(x - 8, y - 5);
  await page.mouse.down();
  await page.mouse.move(Math.min(right, x + 400), y + 50, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  await page.locator(".mline-cv").click();
  await page.waitForTimeout(500);
  const text = async () => ((await page.locator(".mline-bar.up").count()) ? "open" : "closed");
  const marks = () => page.evaluate(() => Number(document.querySelector("#count").textContent));
  /** The document round the corners, with the pointer in one place, so that only a polygon makes a difference. */
  const shown = async () => {
    await page.mouse.move(x + 160, y + 120);
    await page.waitForTimeout(400);
    return (await page.screenshot({ clip: { x: x + 20, y: y + 105, width: 160, height: 30 } })).toString("base64");
  };
  await page.keyboard.press("p");
  const [empty, before] = [await shown(), await marks()];
  for (const dx of [40, 160]) await page.mouse.click(x + dx, y + 120);
  const drawn = await shown();
  await picture(page, "polygon-half-drawn");
  ok("a polygon is half drawn", drawn !== empty && (await marks()) === before);
  const seen = [await text()];
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  seen.push(await text());
  ok("Escape takes the half-drawn polygon away", (await shown()) === empty);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  seen.push(await text());
  ok("Escape ends a half-drawn polygon, then closes the text", seen.join() === "open,open,closed", seen.join());
  // a third corner and a click on the first would finish it, if it were still there
  await page.mouse.click(x + 100, y + 170);
  await page.mouse.click(x + 40, y + 120);
  await page.waitForTimeout(500);
  ok("a cancelled polygon is not finished by further clicks", (await marks()) === before, `${before} -> ${await marks()}`);
  ok("Escape with a polygon in hand: no page errors", errors.length === 0, errors[0]);
  await context.close();
}

export default async function markText(run) {
  for (const theme of ["light", "dark"]) {
    for (const [width, height] of [[1440, 900], [1280, 640], [820, 1100]]) await run.scene(() => desktop(run, theme, width, height));
    for (const width of [390, 360, 320]) await run.scene(() => phone(run, theme, width));
  }
  await run.scene(() => pdfInLowWindow(run));
  await run.scene(() => escapeInFind(run));
  await run.scene(() => escapeInHand(run));
  await run.scene(() => contentsRow(run));
}
