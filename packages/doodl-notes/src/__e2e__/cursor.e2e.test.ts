/**
 * The cursor in every tool and state, in real Chromium with real input. What is read is what the browser shows: the
 * computed `cursor` of the element the pointer is over (the overlay's own, or the page's, whichever is on top there;
 * an element that lets the pointer through is not on top):
 * - Select: doodl's arrow over empty page, `move` over a mark, the resize cursor of each handle of the selected mark
 *   (`nwse`, `nesw`, `ns`, `ew`), `grabbing` while a mark is moved (a resize keeps its handle's), the pointer over a pin;
 * - Pen, Box, Oval: the tool's own (the core's SVG cursors, the crosshair their fallback) in the colour chosen; over the
 *   page, a mark and a pin alike;
 * - Highlight: nothing of the overlay is under the pointer, and the page has the marker's cursor while the tool is on; its
 *   links, buttons and fields keep their own, and nothing of it is left after;
 * - at rest: the page's own cursors; a pin is `grab` (the person's own, which is dragged) and the dock's grips too, the
 *   dock's buttons the pointer, and `grabbing` while a grip is dragged;
 * - a note being written: the drawing tool's cursor over empty page (a press there starts the next mark), and `move` over
 *   the mark.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
}
type W = Window & { overlay?: Handle };
type Corners = { x1: number; y1: number; x2: number; y2: number };

let tryout: { url: string; close(): Promise<void> };
let browser: Browser;

beforeAll(async () => {
  const mod = await import(new URL("../../scripts/try.mjs", import.meta.url).href);
  tryout = await mod.startTry();
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
});

afterAll(async () => {
  await browser?.close();
  await tryout?.close();
});

/** A cursor of the core's as the browser shows it, in this colour (none: any): told from the others by its hot spot and its fallback. */
const drawn = (at: string, color = "") => new RegExp(`^url\\("data:image/svg\\+xml,.*${color.replace("#", "fill='%23")}.*"\\) ${at}$`);
const ARROW = drawn("3 3, default");
const CROSS = (color?: string) => drawn("10 10, crosshair", color);
const PEN = (color?: string) => drawn("8 24, crosshair", color);
const MARKER = (color?: string) => drawn("6 21, text", color);
const RED = "#e5484d";
const YELLOW = "#ffc53d";
const GREEN = "#30a46c";

describe("the cursor of every tool and state", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open() {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');
  const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

  /** What the pointer is over at (x, y) now, and its cursor: the overlay's element on top there, or the page's. */
  const under = (page: Page) =>
    page.evaluate(
      ([x, y]) => {
        const top = document.elementFromPoint(x!, y!);
        // (The overlay's elements are seen from the page as their host.)
        const inner = top?.localName === "doodl-notes" ? top.shadowRoot!.elementFromPoint(x!, y!) : null;
        const hit = inner ?? top;
        return { cursor: hit ? getComputedStyle(hit).cursor : "none", overlay: inner !== null, what: hit ? `${hit.localName}.${hit.className}` : "nothing" };
      },
      [lastX, lastY],
    );
  let lastX = 0;
  let lastY = 0;
  /** Move the pointer to (x, y) and say what it is over, with the cursor the browser shows there. */
  async function at(page: Page, x: number, y: number) {
    await page.mouse.move(x, y);
    [lastX, lastY] = [x, y];
    return under(page);
  }

  async function startAdding(page: Page): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
  }
  async function pick(page: Page, tool: string): Promise<void> {
    await page.locator(`.dock [data-tool="${tool}"]`).click();
    expect(await page.locator(`.dock [data-tool="${tool}"]`).getAttribute("aria-pressed")).toBe("true");
  }
  async function around(target: Locator, pad = 10): Promise<Corners> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    const r = (await target.boundingBox())!;
    return { x1: r.x - pad, y1: r.y - pad, x2: r.x + r.width + pad, y2: r.y + r.height + pad };
  }
  async function drawBox(page: Page, c: Corners): Promise<void> {
    await page.mouse.move(c.x1, c.y1);
    await page.mouse.down();
    await page.mouse.move(c.x2, c.y2, { steps: 8 });
    await page.mouse.up();
  }
  /** A note on the pricing button (a box round it), the session ended: back at rest. */
  async function oneNote(page: Page): Promise<Corners> {
    await startAdding(page);
    await pick(page, "rect");
    const corners = await around(cta(page), 12);
    await drawBox(page, corners);
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("A note");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    return corners;
  }

  it("Select: the arrow over empty page, move over a mark, each handle's resize cursor, grabbing while a mark is moved, the pointer over a pin", async () => {
    const { page, errors } = await open();
    const corners = await oneNote(page);
    await startAdding(page);
    await page.keyboard.press("v");
    expect(await page.locator('.dock [data-tool="select"]').getAttribute("aria-pressed")).toBe("true");
    await frames(page);
    const { x1, y1, x2, y2 } = corners;
    const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];

    // Empty page: doodl's arrow (the canvas covers the page, so the page's own cursors are not shown).
    expect(await at(page, 700, 60)).toMatchObject({ cursor: expect.stringMatching(ARROW), overlay: true });
    // A mark, not yet selected.
    expect(await at(page, x1, y1 + (y2 - y1) * 0.25)).toMatchObject({ cursor: "move", overlay: true });
    // A pin: grab (it is dragged, and a click opens its box).
    const pin = (await page.locator(".badge").boundingBox())!;
    expect(await at(page, pin.x + pin.width / 2, pin.y + pin.height / 2)).toMatchObject({ cursor: "grab", what: "button.badge" });

    // Selected: the handles. Corners and the middles of the sides.
    await page.mouse.click(x1, y1 + (y2 - y1) * 0.25);
    expect(await page.locator(".card").count()).toBe(0);
    const handles: Array<[string, number, number, string]> = [
      ["top-left", x1, y1, "nwse-resize"],
      ["top", mx, y1, "ns-resize"],
      ["top-right", x2, y1, "nesw-resize"],
      ["right", x2, my, "ew-resize"],
      ["bottom-right", x2, y2, "nwse-resize"],
      ["bottom", mx, y2, "ns-resize"],
      ["bottom-left", x1, y2, "nesw-resize"],
      ["left", x1, my, "ew-resize"],
    ];
    for (const [name, x, y, cursor] of handles) expect(await at(page, x, y), name).toMatchObject({ cursor, overlay: true });
    // Over the mark's stroke (not a handle) it is still move; so it is over the middle of the box (a mark in hand is
    // grabbed anywhere inside its frame); outside the frame, empty page.
    expect(await at(page, mx + 30, y1)).toMatchObject({ cursor: "move" });
    expect(await at(page, mx, my)).toMatchObject({ cursor: "move" });
    expect(await at(page, x2 + 60, y2 + 60)).toMatchObject({ cursor: expect.stringMatching(ARROW) });

    // A move: grabbing while the button is down, `move` again after.
    const grab = { x: mx + 30, y: y1 };
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x + 40, grab.y + 30, { steps: 6 });
    [lastX, lastY] = [grab.x + 40, grab.y + 30];
    expect(await under(page)).toMatchObject({ cursor: "grabbing" });
    await page.mouse.up();
    expect(await under(page)).toMatchObject({ cursor: "move" });
    // A resize keeps its handle's cursor while it goes on.
    const br = { x: x2 + 40, y: y2 + 30 };
    await page.mouse.move(br.x, br.y);
    await page.mouse.down();
    await page.mouse.move(br.x + 30, br.y + 20, { steps: 6 });
    [lastX, lastY] = [br.x + 30, br.y + 20];
    expect(await under(page)).toMatchObject({ cursor: "nwse-resize" });
    await page.mouse.up();
    expect(errors).toEqual([]);
  });

  for (const [tool, name, cursor] of [["freehand", "Pen", PEN], ["rect", "Box", CROSS], ["ellipse", "Oval", CROSS]] as const) {
    it(`${name}: the tool's own in the colour chosen, over the page, over a mark and over a pin`, async () => {
      const { page, errors } = await open();
      const corners = await oneNote(page);
      await startAdding(page);
      await pick(page, tool);
      await frames(page);
      const pin = (await page.locator(".badge").boundingBox())!;
      for (const [what, x, y] of [
        ["empty page", 700, 60],
        ["a mark", corners.x1, (corners.y1 + corners.y2) / 2],
        ["a pin", pin.x + pin.width / 2, pin.y + pin.height / 2],
        ["a link of the page", ...(await centreOf(cta(page)))],
      ] as const) {
        const seen = await at(page, x, y);
        expect(seen.overlay, what).toBe(true);
        // (A pin is grab with any tool: it is dragged, above the drawing canvas.)
        if (what === "a pin") expect(seen.cursor, what).toBe("grab");
        else expect(seen.cursor, what).toMatch(cursor(RED));
      }
      // A colour picked is on the cursor at once, with the pointer at rest over the page.
      await at(page, 700, 60);
      await page.keyboard.press("4");
      expect((await under(page)).cursor).toMatch(cursor(GREEN));
      expect(errors).toEqual([]);
    });
  }

  // Leaving Select (or Highlight) starts a new canvas, which the core must give its tool's cursor itself.
  for (const [from, to, name] of [
    ["select", "freehand", "Select to Pen"],
    ["select", "rect", "Select to Box"],
    ["highlight", "freehand", "Highlight to Pen"],
    ["freehand", "select", "Pen to Select to Pen"],
  ] as const) {
    it(`${name}: the new tool's own cursor, not a leftover`, async () => {
      const { page, errors } = await open();
      await oneNote(page);
      await startAdding(page);
      await pick(page, from);
      await frames(page);
      await pick(page, to);
      await frames(page);
      if (name === "Pen to Select to Pen") {
        await pick(page, "freehand");
        await frames(page);
      }
      const canvasCursor = await page.locator(".draw").evaluate((canvas) => getComputedStyle(canvas).cursor);
      expect(canvasCursor).toMatch(to === "rect" ? CROSS(RED) : PEN(RED));
      expect(errors).toEqual([]);
    });
  }

  async function centreOf(target: Locator): Promise<[number, number]> {
    const r = (await target.boundingBox())!;
    return [r.x + r.width / 2, r.y + r.height / 2];
  }

  describe("Highlight: the marker over the page, which is not covered", () => {
    /** What the page looks like to itself: its markup, its own style sheets, the cursor of every element. */
    const look = (page: Page) =>
      page.evaluate(() => ({
        html: document.documentElement.outerHTML,
        sheets: document.styleSheets.length + document.adoptedStyleSheets.length,
        cursors: [...document.querySelectorAll("*")].map((element) => getComputedStyle(element).cursor).join(),
      }));
    /** The middle of the page's heading, where the pointer is over its text. */
    async function overHeading(page: Page) {
      const heading = page.locator("h1");
      await heading.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
      return at(page, ...(await centreOf(heading)));
    }
    async function highlighting(page: Page): Promise<void> {
      // (A session starts with the last tool used: the Pen the first time, Highlight itself after it.)
      await page.keyboard.press("Alt+Shift+D");
      await page.waitForFunction(() => (window as W).overlay?.state !== "idle");
      await pick(page, "highlight");
      await waitState(page, "highlighting");
    }

    it("over text and over empty page, in the marker's colour; a colour picked is there at once", async () => {
      const { page, errors } = await open();
      await highlighting(page);
      expect(await page.locator(".draw").count()).toBe(0);
      // The page's heading is what is on top (not the overlay).
      expect(await overHeading(page)).toMatchObject({ overlay: false, what: "h1.", cursor: expect.stringMatching(MARKER(YELLOW)) });
      expect(await at(page, 5, 450)).toMatchObject({ overlay: false, cursor: expect.stringMatching(MARKER(YELLOW)) });
      await page.keyboard.press("4");
      expect((await under(page)).cursor).toMatch(MARKER(GREEN));
      expect(errors).toEqual([]);
    });

    it("links, buttons, fields and what is edited keep the cursor they have without it", async () => {
      const { page, errors } = await open();
      await page.evaluate(() => {
        const box = document.createElement("div");
        box.id = "own";
        box.innerHTML = `<a href="#x">link <b>bold</b></a><button>button</button><input value="field"><textarea>area</textarea>
          <select><option>one</option></select><label>label</label><input type="checkbox"><p contenteditable>edit <i>me</i></p>
          <details><summary>more</summary>text</details><span style="cursor:help">help</span><div id="host"></div>
          <em id="fixed" contenteditable="False">not editable</em>`;
        for (const role of ["button", "link", "tab", "menuitem", "menuitemcheckbox", "checkbox", "textbox", "combobox", "radio", "switch", "option", "slider"]) {
          box.append(Object.assign(document.createElement("span"), { role, textContent: role }));
        }
        document.querySelector("main")!.prepend(box);
        box.querySelector("#host")!.attachShadow({ mode: "open" }).innerHTML = `<button>in a shadow root</button>`;
      });
      const cursorOf = (selector: string) => page.evaluate((at) => getComputedStyle(document.querySelector(at)!).cursor, selector);
      const own = () =>
        page.evaluate(() =>
          [
            ...document.querySelectorAll("#own a, #own b, #own button, #own input, #own textarea, #own select, #own label, #own p, #own i, #own summary, #own span"),
            document.querySelector("#host")!.shadowRoot!.querySelector("button")!,
          ].map((element) => `${element.localName} ${element.role} ${getComputedStyle(element).cursor}`),
        );
      const before = await own();
      await highlighting(page);
      expect(await own()).toEqual(before);
      expect(await cursorOf("#fixed")).toMatch(MARKER(YELLOW)); // (`False` is false: text like any other)
      expect(await at(page, ...(await centreOf(page.locator("#own a"))))).toMatchObject({ overlay: false, cursor: "pointer" });
      // (The page's own button, with the cursor the page gave it.)
      await cta(page).evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
      expect(await at(page, ...(await centreOf(cta(page))))).toMatchObject({ overlay: false, cursor: "pointer" });
      expect(errors).toEqual([]);
    });

    it("while a highlight's box is open too, and gone without a trace with another tool, with Done and with the overlay", async () => {
      const { page, errors } = await open();
      const before = await look(page);
      await highlighting(page);
      const { html, sheets } = await look(page);
      expect(html).toBe(before.html); // no element, no attribute: one constructed style sheet
      expect(sheets).toBe(before.sheets + 1);

      const heading = page.locator("h1");
      await overHeading(page);
      const r = (await heading.boundingBox())!;
      await page.mouse.move(r.x + 4, r.y + r.height / 2);
      await page.mouse.down();
      await page.mouse.move(r.x + 200, r.y + r.height / 2, { steps: 6 });
      await page.mouse.up();
      await waitState(page, "commenting");
      expect((await overHeading(page)).cursor).toMatch(MARKER(YELLOW));
      await page.keyboard.press("Escape");
      await waitState(page, "highlighting");

      await pick(page, "rect");
      expect(await look(page)).toEqual(before);
      await pick(page, "highlight");
      expect((await look(page)).sheets).toBe(before.sheets + 1);
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      expect(await look(page)).toEqual(before);

      await highlighting(page);
      expect((await look(page)).sheets).toBe(before.sheets + 1);
      await page.evaluate(() => (window as unknown as { overlay: { unmount(): void } }).overlay.unmount());
      const after = await look(page);
      expect(after.sheets).toBe(before.sheets);
      expect(after.cursors.split(",").every((cursor) => !cursor.startsWith("url"))).toBe(true);
      expect(errors).toEqual([]);
    });

    it("goes from the page also when taking the overlay off fails half-way", async () => {
      const { page } = await open();
      await highlighting(page);
      expect((await overHeading(page)).cursor).toMatch(MARKER(YELLOW));
      const thrown = await page.evaluate(() => {
        document.removeEventListener = () => {
          throw new Error("the page's own");
        };
        try {
          (window as unknown as { overlay: { unmount(): void } }).overlay.unmount();
          return "nothing";
        } catch (error) {
          return String(error);
        }
      });
      expect(thrown).toContain("the page's own");
      expect(await page.evaluate(() => [document.adoptedStyleSheets.length, getComputedStyle(document.querySelector("h1")!).cursor])).toEqual([0, "auto"]);
    });

    // The strictest page that can load doodl-notes.js at all: no inline style, no image but its own. (`data:` in img-src or not.)
    for (const images of ["'self' data:", "'self'"]) {
      it(`on a page with a strict Content-Security-Policy (img-src ${images}): the marker with the text cursor behind it, and the policy has nothing against how it is put there`, async () => {
        const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
        contexts.push(context);
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
        await page.route("**/strict.html", (route) =>
          route.fulfill({
            contentType: "text/html",
            headers: { "content-security-policy": `default-src 'none'; script-src 'self'; img-src ${images}` },
            body: `<!doctype html><title>Strict</title><link rel="icon" href="/none.png"><h1>Words to mark on a strict page</h1><p><a href="#x">A link</a></p><script src="/doodl-notes.js"></script>`,
          }),
        );
        await page.route("**/none.png", (route) => route.fulfill({ status: 204 }));
        await page.goto(`${tryout.url}strict.html`);
        await page.waitForFunction(() => (window as unknown as { doodlNotes?: unknown }).doodlNotes !== undefined);
        const violated = await page.evaluateHandle(() => {
          const seen: string[] = [];
          document.addEventListener("securitypolicyviolation", (event) => seen.push(`${event.effectiveDirective} ${event.blockedURI}`));
          return seen;
        });
        await page.evaluate(() => (window as unknown as { doodlNotes: { startHighlighting(): void } }).doodlNotes.startHighlighting());
        expect((await at(page, ...(await centreOf(page.locator("h1"))))).cursor).toMatch(MARKER(YELLOW));
        expect((await at(page, ...(await centreOf(page.locator("a"))))).cursor).toBe("pointer");
        await page.waitForTimeout(300);
        // (Where the policy allows no data: image, the browser says so about the image alone, and shows what is after the comma.)
        const seen = await violated.jsonValue();
        const allowed = images.includes("data:") ? [] : ["img-src data"];
        expect(seen.filter((each) => !allowed.includes(each))).toEqual([]);
        expect(errors.filter((error) => !(allowed.length > 0 && /img-src/.test(error)))).toEqual([]);
      });
    }

    it("with ⌘ (Ctrl) held it is Select's arrow, and the marker again when the key is let go", async () => {
      const { page, errors } = await open();
      const key = (await page.evaluate(() => /Mac/.test(navigator.platform))) ? "Meta" : "Control";
      const before = await look(page);
      await highlighting(page);
      await overHeading(page);
      await page.keyboard.down(key);
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".draw") !== null);
      expect(await under(page)).toMatchObject({ overlay: true, cursor: expect.stringMatching(ARROW) });
      expect((await look(page)).cursors).toBe(before.cursors);
      await page.keyboard.up(key);
      await waitState(page, "highlighting");
      expect(await under(page)).toMatchObject({ overlay: false, cursor: expect.stringMatching(MARKER(YELLOW)) });
      expect(errors).toEqual([]);
    });
  });

  it("at rest: the page's own cursors, a pin is grab (it can be dragged), the grips grab then grabbing, the dock's buttons the pointer", async () => {
    const { page, errors } = await open();
    await oneNote(page);
    const [bx, by] = await centreOf(cta(page));
    const own = await at(page, bx, by);
    expect(own.overlay).toBe(false);
    expect(own.cursor).toBe(await cta(page).evaluate((element) => getComputedStyle(element).cursor));
    const [px, py] = await centreOf(page.locator(".badge"));
    expect(await at(page, px, py)).toMatchObject({ cursor: "grab", what: "button.badge" });
    // The dock (once it has finished growing): buttons are the pointer, the grip is grab.
    await page.waitForTimeout(500);
    const [lx, ly] = await centreOf(page.locator(".dock .launcher"));
    expect(await at(page, lx, ly)).toMatchObject({ cursor: "pointer" });
    const [gx, gy] = await centreOf(page.locator(".dock .grip"));
    expect(await at(page, gx, gy)).toMatchObject({ cursor: "grab" });
    // While the dock is dragged by it: grabbing.
    await page.mouse.down();
    await page.mouse.move(gx - 60, gy - 20, { steps: 6 });
    [lastX, lastY] = [gx - 60, gy - 20];
    expect(await under(page)).toMatchObject({ cursor: "grabbing" });
    await page.mouse.up();
    // While adding, a pin is still grab (it is dragged with any tool).
    await startAdding(page);
    await pick(page, "highlight");
    await frames(page);
    const [qx, qy] = await centreOf(page.locator(".badge"));
    expect(await at(page, qx, qy)).toMatchObject({ cursor: "grab", what: "button.badge" });
    // The adding bar's tools are the pointer too.
    const [tx, ty] = await centreOf(page.locator('.dock [data-tool="rect"]'));
    expect(await at(page, tx, ty)).toMatchObject({ cursor: "pointer", overlay: true });
    expect(errors).toEqual([]);
  });

  it("a note being written (Box): the tool's own over empty page, move over the mark", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    await pick(page, "rect");
    const corners = await around(cta(page), 12);
    await drawBox(page, corners);
    await waitState(page, "commenting");
    await frames(page);
    // The canvas takes the presses of a note being written (a press off the mark starts the next mark): over empty page the
    // cursor is the drawing tool's, move over the mark.
    expect(await at(page, 700, 60)).toMatchObject({ overlay: true, cursor: expect.stringMatching(CROSS(RED)) });
    expect(await at(page, corners.x1, (corners.y1 + corners.y2) / 2)).toMatchObject({ cursor: expect.stringMatching(/^(move|ew-resize)$/), overlay: true });
    expect(await at(page, corners.x1 + 30, corners.y1)).toMatchObject({ cursor: "move", overlay: true });
    expect(errors).toEqual([]);
  });

  it("a note being written (Pen): the Pen's own over empty page", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    await pick(page, "freehand");
    const corners = await around(cta(page), 12);
    await drawBox(page, corners);
    await waitState(page, "commenting");
    await frames(page);
    const free = await at(page, 700, 60);
    expect(free.overlay).toBe(true);
    expect(free.cursor).toMatch(PEN(RED));
    expect(errors).toEqual([]);
  });
});
