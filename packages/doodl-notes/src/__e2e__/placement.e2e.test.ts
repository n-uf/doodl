/**
 * Stage 5 acceptance, in real Chromium with real input, at DPR 1 and 2: notes in a scrolling panel and on sticky
 * bars, the wheel in draw mode, and highlight notes. See `vitest.e2e.config.ts` for how to run it.
 *
 * The fixture is `/panel.html` (see its comment).
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Tryout {
  url: string;
  close(): Promise<void>;
}

// `window.overlay` is declared by `overlay.e2e.test.ts` (the same handle); `startHighlighting` is read through a cast.
declare global {
  interface Window {
    __scrollTargets?: () => string[];
    __frames?: number;
  }
}

let tryout: Tryout;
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

/** Records which targets have a `scroll` listener, and counts animation frames. Runs before the page's own scripts. */
const WATCH = () => {
  const live = new Map<EventTarget, Set<unknown>>();
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, fn: unknown, opts?: unknown) {
    const signal = typeof opts === "object" && opts !== null ? (opts as AddEventListenerOptions).signal : undefined;
    if (type === "scroll" && fn && !signal?.aborted) {
      const set = live.get(this) ?? new Set();
      set.add(fn);
      live.set(this, set);
      if (signal) add.call(signal, "abort", () => set.delete(fn), { once: true });
    }
    return add.call(this, type, fn as EventListener, opts as AddEventListenerOptions);
  };
  EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, fn: unknown, opts?: unknown) {
    if (type === "scroll" && fn) live.get(this)?.delete(fn);
    return remove.call(this, type, fn as EventListener, opts as EventListenerOptions);
  };
  window.__scrollTargets = () =>
    [...live].filter(([, fns]) => fns.size > 0).map(([target]) => (target === window ? "window" : (target as Element).id || (target as Element).localName));
  window.__frames = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => {
    window.__frames = (window.__frames ?? 0) + 1;
    return raf(callback);
  };
};

for (const dpr of [1, 2]) {
  describe(`panels, sticky bars and highlights at DPR ${dpr}`, () => {
    const contexts: BrowserContext[] = [];
    afterEach(async () => {
      await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
    });

    async function open(size = { width: 1440, height: 1500 }): Promise<{ page: Page; errors: string[] }> {
      const context = await browser.newContext({ viewport: size, deviceScaleFactor: dpr });
      contexts.push(context);
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.addInitScript(WATCH);
      await page.goto(`${tryout.url}panel.html`);
      await page.waitForFunction(() => window.overlay !== undefined);
      return { page, errors };
    }

    const notes = (page: Page) => page.evaluate(() => window.overlay!.getDocument().notes);
    const row = (page: Page, n: number) => page.locator(`[data-testid="rowbtn-${n}"]`);

    /** Draw a loop around an element with the mouse (real events). */
    async function circle(page: Page, target: Locator, pad = 14): Promise<void> {
      const box = (await target.boundingBox())!;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const rx = box.width / 2 + pad;
      const ry = box.height / 2 + pad;
      await page.mouse.move(cx + rx, cy);
      await page.mouse.down();
      for (let i = 1; i <= 40; i++) {
        const angle = (i / 40) * Math.PI * 2;
        await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
      }
      await page.mouse.up();
      await page.waitForTimeout(60);
    }

    async function startDrawing(page: Page): Promise<void> {
      await page.keyboard.press("Alt+Shift+D");
      await page.waitForFunction(() => window.overlay?.state === "drawing");
    }

    async function save(page: Page, comment: string): Promise<void> {
      // The stroke just drawn has opened the comment box.
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      await page.locator(".comment textarea").fill(comment);
      await page.keyboard.press("Control+Enter");
      // The session goes on after a note (back to its tool): Esc ends it.
      await page.waitForFunction(() => window.overlay?.state === "drawing" || window.overlay?.state === "highlighting");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => window.overlay?.state === "idle");
    }

    /** Draw a loop round `target` and save it as a note. (A snug loop: a panel's row is not much taller than its button.) */
    async function note(page: Page, target: Locator, comment: string): Promise<void> {
      await startDrawing(page);
      await circle(page, target, 6);
      await save(page, comment);
    }

    /** Scroll the panel by script, to a position a test can rely on (the wheel's size depends on the device). */
    const scrollPanelTo = async (page: Page, top: number) => {
      await page.evaluate((y) => (document.getElementById("panel")!.scrollTop = y), top);
      await page.waitForTimeout(80);
    };

    /** The centre of an element, and of the note the layer shows for the nth note, in viewport px. */
    const centre = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    async function noteBox(page: Page, index = 0) {
      return (await page.locator(".note").nth(index).locator("canvas").boundingBox())!;
    }
    async function expectOn(page: Page, target: Locator, index = 0): Promise<void> {
      await page.waitForTimeout(120); // a frame or two for the scroll listeners
      const a = centre((await target.boundingBox())!);
      const b = centre(await noteBox(page, index));
      expect(Math.abs(a.x - b.x), `x of the note ${b.x} against the element ${a.x}`).toBeLessThan(3);
      expect(Math.abs(a.y - b.y), `y of the note ${b.y} against the element ${a.y}`).toBeLessThan(3);
    }

    /** The part of a note that shows (its box cut by its `clip: rect(top, right, bottom, left)`), in viewport px. */
    async function visible(page: Page, index = 0) {
      return page.locator(".note").nth(index).evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const m = /rect\(([-\d.e]+)px,? ([-\d.e]+)px,? ([-\d.e]+)px,? ([-\d.e]+)px\)/.exec((element as HTMLElement).style.clip);
        if (!m) return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, clipped: false };
        const [t, r, b, l] = m.slice(1).map(Number) as [number, number, number, number];
        // The clip box is counted from the note's own top-left; where it reaches past the note's edge it cuts nothing.
        return {
          left: Math.max(rect.left, rect.left + l),
          top: Math.max(rect.top, rect.top + t),
          right: Math.min(rect.right, rect.left + r),
          bottom: Math.min(rect.bottom, rect.top + b),
          clipped: true,
        };
      });
    }

    const panelScroll = (page: Page) => page.evaluate(() => document.getElementById("panel")!.scrollTop);
    const pageScroll = (page: Page) => page.evaluate(() => window.scrollY);

    async function overPanel(page: Page, dx = 200, dy = 120): Promise<void> {
      const box = (await page.locator("#panel").boundingBox())!;
      await page.mouse.move(box.x + dx, box.y + dy);
    }

    it("keeps a note on its row while the panel scrolls, and clips it at the panel's edge", async () => {
      const { page, errors } = await open();
      await note(page, row(page, 3), "Make this button stand out");
      const [first] = await notes(page);
      expect(first).toMatchObject({ kind: "drawing", mode: "scroller" });
      expect(JSON.stringify(first!.target.selectors)).toContain("rowbtn-3");
      await expectOn(page, row(page, 3));

      // Scrolled by the wheel with no draw mode: the note moves with the row.
      await overPanel(page);
      await page.mouse.wheel(0, 40);
      await expect.poll(() => panelScroll(page)).toBeGreaterThan(0);
      await expectOn(page, row(page, 3));
      expect((await visible(page)).clipped).toBe(true);

      // The row slides under the panel's top edge: the note is cut there, and does not show above the panel.
      await scrollPanelTo(page, 130);
      await expectOn(page, row(page, 3));
      const panel = (await page.locator("#panel").boundingBox())!;
      const border = 2;
      const shown = await visible(page);
      const rowBox = (await row(page, 3).boundingBox())!;
      expect(rowBox.y).toBeLessThan(panel.y + border + 14); // the row is at the edge now (or past it)
      expect(shown.top).toBeGreaterThanOrEqual(panel.y + border - 0.6);
      expect(shown.bottom).toBeLessThanOrEqual(panel.y + panel.height - border + 0.6);

      // Far past the edge: nothing of the note shows.
      await scrollPanelTo(page, 530);
      await page.waitForTimeout(120);
      const gone = await visible(page);
      expect(gone.bottom - gone.top <= 0 || gone.right - gone.left <= 0).toBe(true);

      // And back: it returns to the row.
      await scrollPanelTo(page, 0);
      await expectOn(page, row(page, 3));
      expect(errors).toEqual([]);
    });

    it("keeps a note on the sticky header while the page scrolls, and on a sub-navigation that sticks later", async () => {
      const { page, errors } = await open({ width: 1440, height: 900 });
      await note(page, page.locator('[data-testid="head-cta"]'), "Sign in is easy to miss");
      await note(page, page.locator('[data-testid="subnav-cta"]'), "Subscribe belongs higher");
      const found = await notes(page);
      expect(found.map((n) => n.mode)).toEqual(["fixed", "fixed"]);
      // A fixed note records its anchor's box in viewport px: the header is at the top of the window.
      expect(found[0]!.target.box.y).toBeLessThan(10);

      const head = page.locator('[data-testid="head-cta"]');
      const sub = page.locator('[data-testid="subnav-cta"]');
      await expectOn(page, head, 0);
      await expectOn(page, sub, 1);

      await page.mouse.move(100, 450); // beside the page's column (the panel is not under the pointer)
      await page.mouse.wheel(0, 100); // the sub-navigation has not stuck yet: it moves with the page
      await expect.poll(() => pageScroll(page)).toBeGreaterThan(0);
      await expectOn(page, head, 0);
      await expectOn(page, sub, 1);

      await page.evaluate(() => window.scrollTo(0, 1000)); // it has stuck under the header
      await expectOn(page, head, 0);
      await expectOn(page, sub, 1);
      expect(errors).toEqual([]);
    });

    it("keeps no scroll listener and no animation frame beyond what the notes need", async () => {
      const { page } = await open();
      expect(await page.evaluate(() => window.__scrollTargets!())).toEqual([]);

      await note(page, page.locator("#quote"), "A document note: nothing to follow");
      expect((await notes(page))[0]!.mode).toBe("document");
      expect(await page.evaluate(() => window.__scrollTargets!())).toEqual([]);

      await note(page, row(page, 2), "A note in the panel");
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => window.__scrollTargets!())).toEqual(["panel"]);

      await note(page, page.locator('[data-testid="head-cta"]'), "A note on the header");
      await page.waitForTimeout(200);
      expect((await page.evaluate(() => window.__scrollTargets!())).sort()).toEqual(["panel", "window"]);

      // Settled: no frame is asked for while nothing happens.
      await page.waitForTimeout(400);
      const before = await page.evaluate(() => window.__frames);
      await page.waitForTimeout(700);
      expect(await page.evaluate(() => window.__frames)).toBe(before);

      await page.evaluate(() => window.overlay!.unmount());
      expect(await page.evaluate(() => window.__scrollTargets!())).toEqual([]);
    });

    it("scrolls the panel with the wheel in draw mode, and the page where no panel can scroll", async () => {
      const { page } = await open();
      await startDrawing(page);

      await overPanel(page);
      await page.mouse.wheel(0, 120);
      await expect.poll(() => panelScroll(page)).toBeGreaterThan(0);
      expect(await pageScroll(page)).toBe(0);

      // Outside the panel the page scrolls.
      const inPanel = await panelScroll(page);
      await page.mouse.move(100, 450);
      await page.mouse.wheel(0, 100);
      await expect.poll(() => pageScroll(page)).toBeGreaterThan(0);
      expect(await panelScroll(page)).toBe(inPanel);

      // A panel at its end passes the wheel on to the page.
      await scrollPanelTo(page, 100000);
      const end = await panelScroll(page);
      const was = await pageScroll(page);
      await overPanel(page);
      await page.mouse.wheel(0, 100);
      await expect.poll(() => pageScroll(page)).toBeGreaterThan(was);
      expect(await panelScroll(page)).toBe(end);

      // During a stroke nothing scrolls, the panel included.
      await scrollPanelTo(page, 0);
      const now = await pageScroll(page);
      await overPanel(page);
      await page.mouse.down();
      await page.mouse.move(520, 600, { steps: 4 });
      await page.mouse.wheel(0, 150);
      await page.waitForTimeout(80);
      expect(await panelScroll(page)).toBe(0);
      expect(await pageScroll(page)).toBe(now);
      await page.mouse.up();
    });

    it("lands a mark drawn, then scrolled with the panel, on its own element", async () => {
      const { page, errors } = await open();
      await startDrawing(page);
      await circle(page, row(page, 3), 6);
      // The mark's row moves up under it: the mark goes with it.
      await overPanel(page);
      await page.mouse.wheel(0, 100);
      await expect.poll(() => panelScroll(page)).toBeGreaterThan(0);
      await page.waitForTimeout(100);
      await save(page, "This row");
      const [made] = await notes(page);
      expect(made).toMatchObject({ mode: "scroller" });
      expect(JSON.stringify(made!.target.selectors)).toContain("rowbtn-3");
      await expectOn(page, row(page, 3));

      // A mark on row 7 (its row is in view once the panel is scrolled by script), then the page scrolled
      // and the panel scrolled again, with the mark still in the draw session.
      await scrollPanelTo(page, 150);
      await startDrawing(page);
      await circle(page, row(page, 7), 6);
      await page.mouse.move(100, 450);
      await page.mouse.wheel(0, 60); // the page
      await expect.poll(() => pageScroll(page)).toBeGreaterThan(0);
      await overPanel(page);
      await page.mouse.wheel(0, 48); // and the panel
      await page.waitForTimeout(150);
      await save(page, "Row seven");
      const second = (await notes(page))[1]!;
      expect(JSON.stringify(second.target.selectors)).toContain("rowbtn-7");
      await expectOn(page, row(page, 7), 1);
      expect(errors).toEqual([]);
    });

    /** Bring an element to the middle of the window, in the page's own scrolling. */
    const reveal = async (page: Page, selector: string) => {
      await page.evaluate((s) => document.querySelector(s)!.scrollIntoView({ block: "center" }), selector);
      await page.waitForTimeout(80);
    };
    const over = async (page: Page, selector: string) => {
      const box = (await page.locator(selector).boundingBox())!;
      await page.mouse.move(box.x + 300, box.y + box.height / 2);
    };
    const scrollPanelBy = (page: Page, selector: string, by: number) =>
      page.evaluate(([s, n]) => (document.querySelector(s as string)!.scrollTop += n as number), [selector, by] as const);
    const scrollOf = (page: Page, selector: string) =>
      page.evaluate((s) => ({ top: document.querySelector(s)!.scrollTop, left: document.querySelector(s)!.scrollLeft }), selector);

    it("takes only the axes that scroll: a carousel with overflow-y hidden leaves a vertical wheel to the page", async () => {
      const { page } = await open();
      await reveal(page, "#carousel");
      await startDrawing(page);
      await over(page, "#carousel");
      const was = await pageScroll(page);
      await page.mouse.wheel(0, 100);
      await expect.poll(() => pageScroll(page)).toBeGreaterThan(was);
      expect((await scrollOf(page, "#carousel")).top).toBe(0);
      // Its own axis is taken.
      const now = await pageScroll(page);
      await over(page, "#carousel");
      await page.mouse.wheel(100, 0);
      await expect.poll(async () => (await scrollOf(page, "#carousel")).left).toBeGreaterThan(0);
      expect(await pageScroll(page)).toBe(now);
    });

    it("scrolls a smooth-scrolling panel at once, without the page scrolling too", async () => {
      const { page } = await open();
      await reveal(page, "#smooth");
      await startDrawing(page);
      await over(page, "#smooth");
      const was = await pageScroll(page);
      await page.mouse.wheel(0, 100);
      await expect.poll(async () => (await scrollOf(page, "#smooth")).top).toBeGreaterThan(0);
      await page.waitForTimeout(300);
      expect(await pageScroll(page)).toBe(was);
    });

    it("leaves a wheel with the Ctrl key (zoom, pinch) to the browser", async () => {
      const { page } = await open();
      await startDrawing(page);
      await overPanel(page);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, 100);
      await page.keyboard.up("Control");
      await page.waitForTimeout(150);
      expect(await panelScroll(page)).toBe(0);
    });

    it("listens to the page's scroll for a note on a sticky element only, and keeps a note on a fixed one", async () => {
      const { page } = await open({ width: 1440, height: 900 });
      await startDrawing(page);
      await circle(page, page.locator("#fixedtag"), 6);
      await save(page, "Beta tag");
      expect((await notes(page))[0]).toMatchObject({ mode: "fixed" });
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => window.__scrollTargets!())).toEqual([]);
      await page.mouse.move(100, 450);
      await page.mouse.wheel(0, 300);
      await expect.poll(() => pageScroll(page)).toBeGreaterThan(0);
      await expectOn(page, page.locator("#fixedtag"));
    });

    describe("highlights", () => {
      /** Where to press and release the mouse to select characters `from` to `to` of an element's first text node. */
      async function across(page: Page, selector: string, from: number, to: number) {
        return page.evaluate(
          ([sel, a, b]) => {
            const walker = document.createTreeWalker(document.querySelector(sel as string)!, NodeFilter.SHOW_TEXT);
            const node = walker.nextNode()!;
            const range = document.createRange();
            range.setStart(node, a as number);
            range.setEnd(node, b as number);
            const rects = range.getClientRects();
            const first = rects[0]!;
            const last = rects[rects.length - 1]!;
            return { x1: first.left + 1, y1: first.top + first.height / 2, x2: last.right - 1, y2: last.top + last.height / 2 };
          },
          [selector, from, to] as const,
        );
      }

      async function select(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.mouse.up();
        await page.waitForTimeout(60);
      }

      const startHighlighting = async (page: Page) => {
        await page.evaluate(() => (window.overlay as unknown as { startHighlighting(): void }).startHighlighting());
        await page.waitForFunction(() => window.overlay?.state === "highlighting");
      };

      /** What the host page looks like to itself: markup with its inline styles, the root's style, every cursor. */
      const pageLook = (page: Page) =>
        page.evaluate(() => ({
          body: document.body.outerHTML,
          rootStyle: document.documentElement.getAttribute("style"),
          rootClass: document.documentElement.getAttribute("class"),
          cursors: [...document.querySelectorAll("*")].map((element) => getComputedStyle(element).cursor).join(","),
        }));

      /** The union of the rectangles of a quote in an element, in viewport px. */
      const quoteBox = (page: Page, selector: string, text: string) =>
        page.evaluate(
          ([sel, quote]) => {
            const walker = document.createTreeWalker(document.querySelector(sel as string)!, NodeFilter.SHOW_TEXT);
            const node = walker.nextNode()!;
            const at = node.textContent!.indexOf(quote as string);
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + (quote as string).length);
            const r = range.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
          },
          [selector, text] as const,
        );

      it("highlights selected text, and the highlight survives a reflow from 1440 to 390 px", async () => {
        const { page, errors } = await open({ width: 1440, height: 1500 });
        const before = await pageLook(page);
        await startHighlighting(page);
        const where = await across(page, "#quote", 0, 41); // "Highlights stay on the words you chose, e"
        await select(page, { x: where.x1, y: where.y1 }, { x: where.x2, y: where.y2 });
        await page.waitForFunction(() => window.overlay?.state === "commenting");
        await save(page, "Say this in fewer words");

        const [made] = await notes(page);
        expect(made).toMatchObject({ kind: "highlight", mode: "document", shapes: [] });
        const quote = made!.target.selectors.find((s: { type: string }) => s.type === "TextQuoteSelector");
        expect(quote.exact.startsWith("Highlights stay on the words")).toBe(true);
        expect(made!.words).toBe(quote.exact);
        expect(made!.target.selectors.some((s: { type: string }) => s.type === "CssSelector")).toBe(true);

        const check = async () => {
          await page.waitForTimeout(250);
          const box = await quoteBox(page, "#quote", quote.exact);
          const shown = await noteBox(page);
          expect(Math.abs(shown.x - box.x), "left").toBeLessThan(2);
          expect(Math.abs(shown.y - box.y), "top").toBeLessThan(2);
          expect(Math.abs(shown.width - box.width), "width").toBeLessThan(2);
          expect(Math.abs(shown.height - box.height), "height").toBeLessThan(2);
          // It is drawn (not an empty canvas), and over text.
          const ink = await page
            .locator(".note canvas")
            .first()
            .evaluate((canvas) => {
              const c = canvas as HTMLCanvasElement;
              const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
              let on = 0;
              for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) on++;
              return on;
            });
          expect(ink).toBeGreaterThan(100);
        };
        await check();
        await page.setViewportSize({ width: 390, height: 1500 });
        await check();
        const narrow = await quoteBox(page, "#quote", quote.exact);
        expect(narrow.height).toBeGreaterThan(30); // it did wrap: two lines at least
        await page.setViewportSize({ width: 1440, height: 1500 });
        await check();

        // Nothing of the host page changed: markup, inline styles, and, once the session (the marker's cursor) is over, cursors.
        await page.evaluate(() => (window.overlay as unknown as { stopDrawing(): void }).stopDrawing());
        expect(await pageLook(page)).toEqual(before);
        expect(errors).toEqual([]);
      });

      /** How many pixels of a note's canvas are drawn on. */
      const ink = (page: Page, index = 0) =>
        page
          .locator(".note canvas")
          .nth(index)
          .evaluate((canvas) => {
            const c = canvas as HTMLCanvasElement;
            const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
            let on = 0;
            for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) on++;
            return on;
          });

      it("follows a panel, and is cut at its edge, when the selection runs across the panel's paragraphs", async () => {
        const { page, errors } = await open({ width: 1440, height: 1000 });
        await reveal(page, "#docpanel");
        await startHighlighting(page);
        const start = await across(page, "#docpanel p:nth-child(1)", 0, 5);
        const end = await across(page, "#docpanel p:nth-child(2)", 0, 22);
        await select(page, { x: start.x1, y: start.y1 }, { x: end.x2, y: end.y2 });
        await page.waitForFunction(() => window.overlay?.state === "commenting");
        await save(page, "Both of these");

        const [made] = await notes(page);
        expect(made).toMatchObject({ kind: "highlight", mode: "scroller" });
        expect(JSON.stringify(made!.target.selectors)).toContain("First release note");
        expect(JSON.stringify(made!.target.selectors)).toContain("Second release note");
        await page.waitForTimeout(200);
        const before = await noteBox(page);
        expect((await visible(page)).clipped).toBe(true);

        await scrollPanelBy(page, "#docpanel", 60);
        await page.waitForTimeout(150);
        const after = await noteBox(page);
        expect(Math.abs(before.y - 60 - after.y)).toBeLessThan(3);
        const panel = (await page.locator("#docpanel").boundingBox())!;
        const shown = await visible(page);
        expect(shown.top).toBeGreaterThanOrEqual(panel.y + 2 - 0.6);
        expect(shown.bottom).toBeLessThanOrEqual(panel.y + panel.height - 2 + 0.6);
        expect(errors).toEqual([]);
      });

      it("draws nothing but its badge once its text is gone", async () => {
        const { page } = await open({ width: 1440, height: 1500 });
        await startHighlighting(page);
        const where = await across(page, "#quote", 0, 41);
        await select(page, { x: where.x1, y: where.y1 }, { x: where.x2, y: where.y2 });
        await page.waitForFunction(() => window.overlay?.state === "commenting");
        await save(page, "Say this in fewer words");
        await page.waitForTimeout(250);
        expect(await ink(page)).toBeGreaterThan(100);

        await page.evaluate(() => (document.getElementById("quote")!.textContent = "Something else entirely now."));
        await page.waitForTimeout(500);
        expect(await ink(page)).toBe(0);
        expect(await page.locator(".note .badge").first().isVisible()).toBe(true);
        expect(await page.locator(".notes-list").getAttribute("aria-label")).toContain("1 not found");
      });

      it("never reads a selection inside a field or an editable region, nor their text in one that passes by", async () => {
        const { page, errors } = await open({ width: 1440, height: 1500 });
        await startHighlighting(page);

        // Drag inside the textarea, and inside the editable region, and triple-click in each.
        for (const selector of ["#draft", "#editor"]) {
          const box = (await page.locator(selector).boundingBox())!;
          await select(page, { x: box.x + 12, y: box.y + 16 }, { x: box.x + 260, y: box.y + 16 });
          await page.mouse.dblclick(box.x + 40, box.y + 16);
          await page.mouse.click(box.x + 40, box.y + 16, { clickCount: 3 });
          await page.waitForTimeout(80);
          expect(await page.evaluate(() => window.overlay!.state), selector).toBe("highlighting");
        }
        // The text selected in the textarea by script, then a mouse-up on the page.
        await page.evaluate(() => (document.getElementById("draft") as HTMLTextAreaElement).select());
        await page.mouse.click(1300, 40);
        expect(await page.evaluate(() => window.overlay!.state)).toBe("highlighting");

        // From page text into the editable region: refused. (It ends inside it.)
        const quote = await across(page, "#quote", 0, 20);
        const editor = (await page.locator("#editor").boundingBox())!;
        await select(page, { x: quote.x1, y: quote.y1 }, { x: editor.x + 100, y: editor.y + 10 });
        expect(await page.evaluate(() => window.overlay!.state)).toBe("highlighting");
        expect(await notes(page)).toEqual([]);

        // From page text to the block below the fields: a highlight, and the fields' text is not in it.
        await page.evaluate(() => window.getSelection()!.removeAllRanges());
        const filler = (await page.locator(".filler").boundingBox())!;
        await select(page, { x: quote.x1, y: quote.y1 }, { x: filler.x + 300, y: filler.y + 14 });
        await page.waitForFunction(() => window.overlay?.state === "commenting");
        await save(page, "A long one");
        const [made] = await notes(page);
        expect(made!.kind).toBe("highlight");
        const text = JSON.stringify(made);
        expect(text).not.toContain("4417");
        expect(text).not.toContain("access code");
        expect(text).not.toContain("blue heron");
        expect(text).not.toContain("Private draft");
        expect(errors).toEqual([]);
      });

      it("leaves highlight mode on Escape and with Done, and a click that selects nothing changes nothing", async () => {
        const { page } = await open({ width: 1440, height: 1500 });
        await startHighlighting(page);
        await page.mouse.click(700, 300); // a click: no selection
        expect(await page.evaluate(() => window.overlay!.state)).toBe("highlighting");
        await page.keyboard.press("Escape");
        expect(await page.evaluate(() => window.overlay!.state)).toBe("idle");

        // Highlight is a tool of the bar: pressed while it is on, and Done leaves the session.
        await page.locator("doodl-notes .launcher").click();
        await page.locator('doodl-notes [data-tool="highlight"]').click();
        expect(await page.evaluate(() => window.overlay!.state)).toBe("highlighting");
        expect(await page.locator('doodl-notes [data-tool="highlight"]').getAttribute("aria-pressed")).toBe("true");
        await page.locator("doodl-notes .done").click();
        expect(await page.evaluate(() => window.overlay!.state)).toBe("idle");
        expect(await notes(page)).toEqual([]);
      });
    });
  });
}
