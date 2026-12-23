// Every tool of the phone's row with the mouse as the finger, in the phone that is out: what it draws lies where the
// finger was, on the web document and on a page of a PDF. It needs nothing of one engine alone: DOODL_ENGINE names another
// (run.mjs).

import { collectErrors, framedFinger, themedContext } from "./lib.mjs";

const STAGE = ".pp-stage";
const LOADED = 20000;
/** px of the framed page: a drag for the shapes, and a line for Freehand. */
const FROM = [80, 300];
const TO = [220, 420];
const LINE = [FROM, [130, 360], [190, 310], [250, 400]];
const CORNERS = [FROM, [200, 300], [200, 400]];

/** The copied text stays in the page: whether a script may use the clipboard differs from engine to engine. */
const keepCopies = () =>
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: (text) => {
        window.__copied = text;
        return Promise.resolve();
      },
    },
  });

/** The shapes among exported marks, however they are wrapped. */
function shapesIn(value) {
  if (Array.isArray(value)) return value.flatMap(shapesIn);
  if (!value || typeof value !== "object") return [];
  return typeof value.type === "string" && value.id ? [value] : Object.values(value).flatMap(shapesIn);
}

/** The box round a shape's own numbers, in its document's units. */
function boxOf(shape) {
  if (shape.type === "ellipse") return [shape.cx - shape.rx, shape.cy - shape.ry, shape.cx + shape.rx, shape.cy + shape.ry];
  if (shape.type === "rect") return [shape.x, shape.y, shape.x + shape.width, shape.y + shape.height];
  const [xs, ys] = [shape.points.map((p) => p.x), shape.points.map((p) => p.y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

async function openGuide(frame, page) {
  await frame.locator("#docs button", { hasText: "doodl guide.pdf" }).evaluate((button) => button.click());
  await frame.locator(".react-pdf__Page__textContent span").first().waitFor({ state: "attached", timeout: LOADED });
  await page.waitForTimeout(2500);
}

/** A line of words to mark: its left end, its middle height and its width, in the framed page's window. */
const wordsOf = (frame, pdf) =>
  frame.evaluate((onPdf) => {
    if (!onPdf) {
      const r = document.querySelectorAll("#memo p")[1].getBoundingClientRect();
      return { x: r.x, y: r.y + 12, width: Math.min(r.width, 280) };
    }
    const seen = [...document.querySelectorAll(".react-pdf__Page__textContent span")].map((span) => span.getBoundingClientRect()).filter((r) => r.y > 250 && r.bottom < 560 && r.x > 20 && r.right < innerWidth - 20);
    const r = seen.sort((a, b) => b.width - a.width)[0];
    return r && { x: r.x, y: r.y + r.height / 2, width: r.width };
  }, pdf);

async function byFinger(run, pdf) {
  const { browser, url, ok, picture } = run;
  const where = pdf ? "a PDF page" : "the web page";
  const context = await themedContext(browser, "light", { viewport: { width: 1920, height: 1080 } });
  await context.addInitScript(keepCopies);
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.locator("#smallphone").click();
  await page.locator(`${STAGE}[data-unlocked]`).waitFor({ state: "attached", timeout: LOADED });
  await page.waitForTimeout(1500);
  const { frame, drag, tap } = await framedFinger(page);
  if (pdf) await openGuide(frame, page);

  const tool = async (id) => {
    await frame.locator(`#pins [data-t=${id}], .trow [data-t=${id}]`).locator("visible=true").first().click();
    await page.waitForTimeout(250);
  };
  const top = () => frame.evaluate(() => document.querySelector("#desk").scrollTop);
  /** The marks as Export copies them. */
  const marks = async () => {
    await frame.evaluate(() => {
      window.__copied = null;
      document.querySelector("#exportM").click();
    });
    await page.waitForTimeout(150);
    return shapesIn(JSON.parse((await frame.evaluate(() => window.__copied)) ?? "[]"));
  };
  const undoAll = async () => {
    await tool("select");
    for (let i = 0; i < 30 && (await frame.locator("#undoM:not([disabled])").count()); i++) {
      await frame.locator("#undoM").evaluate((button) => button.click());
      await page.waitForTimeout(40);
    }
  };
  /** What a tool leaves behind, from the top of the document. */
  const withTool = async (id, act) => {
    await tool(id);
    await frame.evaluate(() => (document.querySelector("#desk").scrollTop = 0));
    await act();
    await page.waitForTimeout(400);
    return { shapes: await marks(), top: await top() };
  };
  const told = (r) => `${r.top} px, ${JSON.stringify(r.shapes).slice(0, 220)}`;

  // The rectangle tells how the document's units lie under the finger; the others are measured by it.
  const rect = await withTool("rect", () => drag([FROM, TO], 80));
  const drawn = rect.shapes.length === 1 && rect.shapes[0].type === "rect" ? boxOf(rect.shapes[0]) : null;
  const unit = drawn ? (drawn[2] - drawn[0]) / (TO[0] - FROM[0]) : NaN;
  const unitY = drawn ? (drawn[3] - drawn[1]) / (TO[1] - FROM[1]) : NaN;
  ok(`${where}: Rectangle draws, and does not scroll`, rect.top === 0 && unit > 0 && Math.abs(unit - unitY) < 0.03 * unit && (pdf || Math.abs(unit - 1) < 0.02), told(rect));
  /** The box these points of the finger make in the document. */
  const under = (points) => {
    const [xs, ys] = [points.map(([x]) => drawn[0] + (x - FROM[0]) * unit), points.map(([, y]) => drawn[1] + (y - FROM[1]) * unit)];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const lies = (shape, points) => !!drawn && under(points).every((v, i) => Math.abs(v - boxOf(shape)[i]) <= 2.5 * unit);

  await tool("select");
  // Its corner first, then its upper line, away from the handles.
  await tap(TO[0] - 100, FROM[1]);
  await drag([TO, [250, 450]]);
  const larger = await marks();
  ok(`${where}: Select resizes it by its corner`, larger.length === 1 && lies(larger[0], [FROM, [250, 450]]), JSON.stringify(larger).slice(0, 160));
  await drag([[FROM[0] + 40, FROM[1]], [FROM[0] + 70, FROM[1] + 40]]);
  const moved = await marks();
  ok(`${where}: and moves it by its line`, moved.length === 1 && lies(moved[0], [[FROM[0] + 30, FROM[1] + 40], [280, 490]]), JSON.stringify(moved).slice(0, 160));
  await undoAll();

  for (const [name, id, type, points, act] of [
    ["Ellipse", "ellipse", "ellipse", [FROM, TO], () => drag([FROM, TO], 80)],
    ["Freehand", "freehand", "freehand", LINE, () => drag(LINE, 80)],
    ["Polygon", "polygon", "polygon", CORNERS, async () => {
      for (const corner of [...CORNERS, FROM]) await tap(...corner);
    }],
    // less than the way at which a press becomes a drag: the canvas has it all the same
    ["Rectangle, 6 px small,", "rect", "rect", [FROM, [86, 306]], () => drag([FROM, [86, 306]], 80)],
    ["Freehand, 8 px short,", "freehand", "freehand", [FROM, [88, 300]], () => drag([FROM, [88, 300]], 80)],
  ]) {
    const made = await withTool(id, act);
    ok(`${where}: ${name} draws where the finger was`, made.top === 0 && made.shapes.length === 1 && made.shapes[0].type === type && lies(made.shapes[0], points), told(made));
    await undoAll();
  }

  await frame.evaluate(() => (document.querySelector("#desk").scrollTop = 0));
  const words = await wordsOf(frame, pdf);
  ok(`${where}: there are words to mark`, !!words && words.width > 100, JSON.stringify(words));
  if (words) {
    const [left, right] = [words.x + 6, words.x + words.width - 6];
    const marked = await withTool("text-highlight", () => drag([[left, words.y], [right, words.y]], 80));
    const width = (shape) => shape.rects.reduce((most, r) => Math.max(most, r.width), 0);
    ok(`${where}: Marker marks the words it goes over`, marked.top === 0 && marked.shapes.length === 1 && marked.shapes[0].type === "text-highlight" && width(marked.shapes[0]) > 0.7 * (right - left) * unit, told(marked));
    await picture(page, `tools-${pdf ? "pdf" : "web"}`);
    const middle = (left + right) / 2;
    const cut = await withTool("text-unhighlight", () => drag([[middle - 22, words.y], [middle + 22, words.y]], 80));
    ok(`${where}: Eraser takes the middle out of it`, cut.shapes.length === 2 && cut.shapes.every((s) => width(s) < width(marked.shapes[0])), told(cut));
    await undoAll();
  }

  await tool("text");
  await tap(140, 330);
  await page.waitForTimeout(300);
  await page.keyboard.type("hello");
  await page.waitForTimeout(150);
  const typed = await frame.evaluate(() => document.activeElement?.isContentEditable && document.activeElement.textContent.trim());
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  const note = await marks();
  ok(`${where}: Text takes a tap and what is typed`, typed === "hello" && note.length === 1 && note[0].type === "text", `${typed}, ${JSON.stringify(note).slice(0, 120)}`);

  ok(`${where}: no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

export default async function tools(run) {
  for (const pdf of [false, true]) await run.scene(() => byFinger(run, pdf));
}
