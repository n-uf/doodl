/**
 * Stage 3a acceptance, in real Chromium with real input, at DPR 1 and 2.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Tryout {
  url: string;
  close(): Promise<void>;
}

interface OverlayHandle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
  toggle(): void;
  unmount(): void;
}
declare global {
  interface Window {
    overlay?: OverlayHandle;
    __slash?: number;
    __slashCapture?: number;
    __keyListeners?: () => Record<string, number>;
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

/** Wraps window key listeners, so a test can count them. Runs before the page's own scripts. */
const COUNT_KEY_LISTENERS = () => {
  const live = new Set<string>();
  const ids = new WeakMap<object, number>();
  let next = 1;
  const key = (type: string, fn: unknown, capture: unknown): string => {
    const target = fn as object;
    if (!ids.has(target)) ids.set(target, next++);
    const useCapture = typeof capture === "boolean" ? capture : Boolean((capture as { capture?: boolean } | undefined)?.capture);
    return `${type}:${ids.get(target)}:${useCapture}`;
  };
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  const isKey = (type: string) => type === "keydown" || type === "keyup" || type === "keypress";
  window.addEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
    const signal = typeof opts === "object" && opts !== null ? (opts as AddEventListenerOptions).signal : undefined;
    if (isKey(type) && fn && !signal?.aborted) {
      const k = key(type, fn, opts);
      live.add(k);
      if (signal) signal.addEventListener("abort", () => live.delete(k), { once: true });
    }
    return add(type, fn, opts as AddEventListenerOptions);
  }) as typeof window.addEventListener;
  window.removeEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
    if (isKey(type) && fn) live.delete(key(type, fn, opts));
    return remove(type, fn, opts as EventListenerOptions);
  }) as typeof window.removeEventListener;
  window.__keyListeners = () => {
    const counts: Record<string, number> = {};
    for (const entry of live) {
      const type = entry.split(":")[0] as string;
      counts[type] = (counts[type] ?? 0) + 1;
    }
    return counts;
  };
};

for (const dpr of [1, 2]) {
  describe(`overlay at DPR ${dpr}`, () => {
    // Every context a test opens is closed after it, pass or fail.
    const contexts: BrowserContext[] = [];
    afterEach(async () => {
      await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
    });

    async function open(
      query = "",
      size = { width: 1440, height: 900 },
    ): Promise<{ page: Page; errors: string[]; close(): Promise<void> }> {
      const context = await browser.newContext({ viewport: size, deviceScaleFactor: dpr });
      contexts.push(context);
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.addInitScript(COUNT_KEY_LISTENERS);
      await page.goto(tryout.url + query);
      await page.waitForFunction(() => window.overlay !== undefined || /nomount/.test(location.search));
      return { page, errors, close: () => context.close() };
    }

    const state = (page: Page) => page.evaluate(() => window.overlay?.state);
    const notes = (page: Page) => page.evaluate(() => window.overlay!.getDocument().notes);
    const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');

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
      await page.waitForTimeout(50);
    }

    async function startDrawing(page: Page): Promise<void> {
      await page.keyboard.press("Alt+Shift+D");
      await page.waitForFunction(() => window.overlay?.state === "drawing");
    }

    /** The mark just drawn has opened the comment box (one note is one mark): type the comment and add the note. */
    async function save(page: Page, comment: string): Promise<void> {
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      await page.locator(".comment textarea").type(comment);
      await page.keyboard.press("Control+Enter");
      await endSession(page);
    }

    /** The session goes on after a note (back to drawing, the same tool and colour): Esc ends it. */
    async function endSession(page: Page): Promise<void> {
      await page.waitForFunction(() => window.overlay?.state === "drawing");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => window.overlay?.state === "idle");
    }

    const noteCanvas = (page: Page) => page.locator(".note canvas").first();

    it("circles the pricing button, takes a comment with Backspace edits, and keeps the note on the button after a reflow", async () => {
      const { page, errors, close } = await open();
      await cta(page).scrollIntoViewIfNeeded();
      await startDrawing(page);
      await circle(page, cta(page));
      await page.waitForFunction(() => window.overlay?.state === "commenting");

      const field = page.locator(".comment textarea");
      await field.type("Make this bluee");
      await page.keyboard.press("Backspace");
      await page.keyboard.type("!");
      await page.keyboard.press("Backspace");
      expect(await field.inputValue()).toBe("Make this blue");
      await page.keyboard.press("Control+Enter");
      await endSession(page);

      const saved = await notes(page);
      expect(saved).toHaveLength(1);
      expect(saved[0]!.comment).toBe("Make this blue");
      expect(saved[0]!.words).toContain("Start free trial");
      expect(saved[0]!.mode).toBe("document");

      const covers = async () => {
        await page.waitForTimeout(150);
        const note = (await noteCanvas(page).boundingBox())!;
        const button = (await cta(page).boundingBox())!;
        const cx = button.x + button.width / 2;
        const cy = button.y + button.height / 2;
        return cx > note.x && cx < note.x + note.width && cy > note.y && cy < note.y + note.height;
      };
      expect(await covers()).toBe(true);

      // Reflow from 1440 to 390: the note follows its anchor.
      await page.setViewportSize({ width: 390, height: 844 });
      await cta(page).scrollIntoViewIfNeeded();
      expect(await covers()).toBe(true);
      await page.setViewportSize({ width: 1440, height: 900 });
      await cta(page).scrollIntoViewIfNeeded();
      expect(await covers()).toBe(true);

      expect(errors).toEqual([]);
      await close();
    });

    it("changes nothing on the page while idle, and adds exactly one window key listener", async () => {
      const snapshot = (page: Page) =>
        page.evaluate(() => {
          const rows: string[] = [];
          for (const element of Array.from(document.querySelectorAll("*"))) {
            if (element.localName === "doodl-notes") continue;
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            let css = "";
            for (let i = 0; i < style.length; i++) css += `${style[i]}:${style.getPropertyValue(style[i]!)};`;
            rows.push(`${element.localName}|${rect.x},${rect.y},${rect.width},${rect.height}|${css}`);
          }
          const root = document.documentElement;
          return {
            rows,
            scroll: [root.scrollWidth, root.scrollHeight],
            keys: window.__keyListeners!(),
            htmlChildren: Array.from(root.children).filter((c) => c.localName !== "doodl-notes").length,
            htmlAttributes: root.getAttributeNames().sort().join(","),
            bodyAttributes: document.body.getAttributeNames().sort().join(","),
            bodyStyle: document.body.getAttribute("style"),
            historyLength: history.length,
            pushState: String(history.pushState).includes("[native code]"),
          };
        });

      const bare = await open("?nomount");
      const without = await snapshot(bare.page);

      const mounted = await open();
      expect(await mounted.page.locator("doodl-notes").count()).toBe(1);
      const withOverlay = await snapshot(mounted.page);

      expect(withOverlay.rows).toEqual(without.rows);
      expect(withOverlay.scroll).toEqual(without.scroll);
      expect(withOverlay.htmlChildren).toBe(without.htmlChildren);
      expect(withOverlay.htmlAttributes).toBe(without.htmlAttributes);
      expect(withOverlay.bodyAttributes).toBe(without.bodyAttributes);
      expect(withOverlay.bodyStyle).toBe(without.bodyStyle);
      expect(withOverlay.pushState).toBe(true);
      expect(withOverlay.historyLength).toBe(without.historyLength);

      // The page's own "/" listener is the baseline; the overlay adds the toggle and nothing else.
      expect(without.keys).toEqual({ keydown: 1 });
      expect(withOverlay.keys).toEqual({ keydown: 2 });

      // A draw session adds no key listener: the core is given no keyboard (undo, redo and Esc are the overlay's, read by
      // the one listener that is there), so one Ctrl+Z means one thing.
      await startDrawing(mounted.page);
      const during = await mounted.page.evaluate(() => window.__keyListeners!());
      expect(during).toEqual({ keydown: 2 });
      await mounted.page.keyboard.press("Escape");
      expect(await state(mounted.page)).toBe("idle");
      expect(await mounted.page.evaluate(() => window.__keyListeners!())).toEqual({ keydown: 2 });
      expect(await snapshot(mounted.page).then((s) => s.rows)).toEqual(without.rows);

      // A saved note across the header at 1440, then the window narrowed to 390: the note
      // (scaled with its anchor) must not add scroll width or height to the page.
      await startDrawing(mounted.page);
      await mounted.page.locator('button[data-tool="rect"]').click();
      await mounted.page.mouse.move(10, 8);
      await mounted.page.mouse.down();
      await mounted.page.mouse.move(1430, 44, { steps: 6 });
      await mounted.page.mouse.up();
      await save(mounted.page, "header");
      expect(await notes(mounted.page)).toHaveLength(1);
      for (const p of [mounted.page, bare.page]) await p.setViewportSize({ width: 390, height: 844 });
      await mounted.page.waitForTimeout(300);
      const narrowWith = await snapshot(mounted.page);
      const narrowWithout = await snapshot(bare.page);
      expect(narrowWith.scroll).toEqual(narrowWithout.scroll);
      expect(await mounted.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
        await bare.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      );
      expect(narrowWith.rows).toEqual(narrowWithout.rows);
      for (const p of [mounted.page, bare.page]) await p.setViewportSize({ width: 1440, height: 900 });

      // The page gets shorter through CSS alone (a checkbox hides a 3000 px block) while scrolled to the
      // bottom: no stale height from the notes keeps it tall, and a placement pass does not move the scroll.
      const bothPages = [mounted.page, bare.page];
      const height = (p: Page) => p.evaluate(() => ({ height: document.documentElement.scrollHeight, y: scrollY }));
      for (const p of bothPages) await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await mounted.page.waitForTimeout(200);
      const tall = await height(bare.page);
      expect(await height(mounted.page)).toEqual(tall);
      for (const p of bothPages) {
        await p.evaluate(() => {
          (document.getElementById("hide-tall") as HTMLInputElement).checked = true;
        });
      }
      await mounted.page.waitForTimeout(200);
      const shorter = await height(bare.page);
      expect(await height(mounted.page)).toEqual(shorter);
      // Force a placement pass with a one-pixel resize.
      for (const p of bothPages) await p.setViewportSize({ width: 1439, height: 900 });
      await mounted.page.waitForTimeout(300);
      const afterPlacement = await height(bare.page);
      expect(await height(mounted.page)).toEqual(afterPlacement);
      expect(afterPlacement.height).toBeLessThan(tall.height - 2500);
      for (const p of bothPages) await p.setViewportSize({ width: 1440, height: 900 });

      // With no toggle key there is no overlay key listener at all while idle.
      await mounted.page.evaluate(() => window.overlay!.unmount());
      await mounted.page.addScriptTag({ url: "/overlay.js" });
      await mounted.page.evaluate(() => {
        window.overlay = (window as any).doodlNotesApi.mount({ toggleKey: false });
      });
      expect(await mounted.page.evaluate(() => window.__keyListeners!())).toEqual({ keydown: 1 });

      // Unmounting removes the host and the listener.
      await mounted.page.evaluate(() => (window as any).doodlNotesApi.unmount());
      expect(await mounted.page.locator("doodl-notes").count()).toBe(0);
      expect(mounted.errors).toEqual([]);
      expect(bare.errors).toEqual([]);
    });

    it("does not scroll on the wheel during a stroke, and scrolls on it between strokes", async () => {
      const { page, errors, close } = await open();
      await startDrawing(page);
      // Between strokes the wheel scrolls the page.
      await page.mouse.move(300, 300);
      await page.mouse.wheel(0, 300);
      await page.waitForFunction(() => scrollY > 0);
      await page.waitForTimeout(150);
      const before = await page.evaluate(() => scrollY);
      // During a stroke it does not.
      await page.mouse.down();
      await page.mouse.move(400, 360);
      await page.mouse.wheel(0, 400);
      await page.waitForTimeout(250);
      expect(await page.evaluate(() => scrollY)).toBe(before);
      await page.mouse.move(500, 380);
      await page.mouse.up();
      // Not cancelled (nothing scrolled): the stroke is the mark, and the comment box opens.
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      expect(errors).toEqual([]);
      await close();
    });

    it("cancels a stroke when the page scrolled in the middle of it", async () => {
      const { page, errors, close } = await open();
      await startDrawing(page);
      await page.mouse.move(300, 300);
      await page.mouse.down();
      await page.mouse.move(400, 360);
      await page.evaluate(() => window.scrollBy(0, 200));
      await page.mouse.move(500, 380);
      await page.mouse.up();
      await page.locator(".tip", { hasText: "Stroke cancelled: the page scrolled" }).waitFor();

      // Nothing was kept: no note was made, and the bar is still there to draw again.
      expect(await state(page)).toBe("drawing");
      expect(await page.locator(".comment").count()).toBe(0);
      expect(errors).toEqual([]);
      await close();
    });

    it("keeps marks over their content when the page scrolls between strokes, so a commit lands on the right element", async () => {
      const { page, errors, close } = await open();
      await cta(page).evaluate((el) => el.scrollIntoView({ block: "end" }));
      await page.waitForTimeout(100);
      await startDrawing(page);
      await circle(page, cta(page));
      const before = await page.evaluate(() => scrollY);
      await page.mouse.move(700, 400);
      await page.mouse.wheel(0, 180);
      await page.waitForFunction((y) => scrollY > y, before);
      await page.waitForTimeout(150);
      await save(page, "after a scroll");

      const [note] = await notes(page);
      expect(note!.words).toContain("Start free trial");
      expect(note!.target.element.name ?? note!.target.element.tag).toBeTruthy();
      await page.waitForTimeout(150);
      const canvas = (await noteCanvas(page).boundingBox())!;
      const button = (await cta(page).boundingBox())!;
      const cx = button.x + button.width / 2;
      const cy = button.y + button.height / 2;
      expect(cx > canvas.x && cx < canvas.x + canvas.width && cy > canvas.y && cy < canvas.y + canvas.height).toBe(true);
      expect(errors).toEqual([]);
      await close();
    });

    it("does not let the page's own shortcuts see keys typed in the comment field", async () => {
      const { page, errors, close } = await open();
      // A page listener added to the window, capture phase, after the overlay was mounted.
      await page.evaluate(() => {
        (window as any).__late = { keydown: 0, keyup: 0, keypress: 0 };
        for (const type of ["keydown", "keyup", "keypress"]) {
          window.addEventListener(type, (e) => {
            if ((e as KeyboardEvent).key === "/") (window as any).__late[type]++;
          }, true);
        }
      });
      const late = () => page.evaluate(() => (window as any).__late as { keydown: number; keyup: number; keypress: number });
      await startDrawing(page);
      await page.locator('button[data-tool="rect"]').click();
      await page.mouse.move(300, 300);
      await page.mouse.down();
      await page.mouse.move(380, 340, { steps: 5 });
      await page.mouse.up();
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      await page.locator(".comment textarea").type("a/b/c");
      expect(await page.locator(".comment textarea").inputValue()).toBe("a/b/c");
      expect(await page.evaluate(() => window.__slash)).toBe(0);
      // Not even the page's capture-phase listener (keydown, keyup and keypress) saw the "/" typed in the field,
      // nor a window keydown listener added after mount. (The window's keyup and keypress listeners of the
      // overlay exist only while the field is open, so one the page added earlier still runs first: not asserted.)
      expect(await page.evaluate(() => window.__slashCapture)).toBe(0);
      expect((await late()).keydown).toBe(0);

      // Ctrl+Enter saves, and the overlay's own listener reads it before the field does.
      await page.keyboard.press("Control+Enter");
      await endSession(page);
      expect((await notes(page))[0]!.comment).toBe("a/b/c");

      // The page's shortcuts still work once the field is gone, capture phase included.
      await page.keyboard.press("/");
      expect(await page.evaluate(() => window.__slash)).toBe(1);
      expect(await page.evaluate(() => window.__slashCapture)).toBeGreaterThan(0);
      expect((await late()).keydown).toBeGreaterThan(0);
      expect(errors).toEqual([]);
      await close();
    });

    it("clamps a drag past the viewport edge to the viewport", async () => {
      const { page, errors, close } = await open();
      await startDrawing(page);
      await page.locator('button[data-tool="rect"]').click();
      const size = await page.evaluate(() => ({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight }));
      await page.mouse.move(size.w - 120, size.h - 120);
      await page.mouse.down();
      await page.mouse.move(size.w + 200, size.h + 200, { steps: 5 });
      await page.mouse.up();
      await save(page, "edge");

      const [note] = await notes(page);
      const shape = note!.shapes[0];
      const scroll = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
      // Anchor px back to viewport px.
      const right = shape.x + shape.width + note!.target.box.x - scroll.x;
      const bottom = shape.y + shape.height + note!.target.box.y - scroll.y;
      expect(right).toBeLessThanOrEqual(size.w + 0.5);
      expect(bottom).toBeLessThanOrEqual(size.h + 0.5);
      expect(right).toBeGreaterThan(size.w - 5);
      await page.waitForTimeout(150);
      const canvas = (await noteCanvas(page).boundingBox())!;
      // The canvas adds the stroke's own half width (4 px with its margin) and no more.
      expect(canvas.x + canvas.width).toBeLessThanOrEqual(size.w + 5);
      expect(canvas.y + canvas.height).toBeLessThanOrEqual(size.h + 5);
      expect(errors).toEqual([]);
      await close();
    });

    it("leaves draw mode on Escape and removes the canvas (a press that draws nothing makes no note)", async () => {
      const { page, errors, close } = await open();
      await startDrawing(page);
      // (Not a line of one move: that is a mark, whose box the first Escape closes.)
      await page.mouse.move(300, 300);
      await page.mouse.down();
      await page.mouse.up();
      expect(await page.locator("canvas.draw").count()).toBe(1);
      await page.keyboard.press("Escape");
      expect(await state(page)).toBe("idle");
      expect(await page.locator("canvas.draw").count()).toBe(0);
      expect(await notes(page)).toHaveLength(0);
      expect(errors).toEqual([]);
      await close();
    });

    it("adds the note as soon as the mark is drawn, in a box with no buttons: Esc closes it and keeps the note (empty too), the next Esc and Done leave the session", async () => {
      const { page, errors } = await open();
      // (`by`: the next mark does not begin where the last one did: its number is there, and a press on a number is the number's.)
      const stroke = async (by = 0) => {
        await page.mouse.move(300 + by, 300 + by);
        await page.mouse.down();
        await page.mouse.move(420 + by, 360 + by, { steps: 8 });
        await page.mouse.up();
      };
      await startDrawing(page);
      await stroke();
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      // The note exists already, with no comment; the box is a header and the field, with no button (not Discard, not Add note).
      expect(await notes(page)).toHaveLength(1);
      expect((await notes(page))[0]!.comment).toBe("");
      // (The only buttons are the colour dots.)
      expect(await page.locator(".comment button:not(.swatch)").count()).toBe(0);
      expect(await page.locator(".comment .head").textContent()).toBe("Note 1");
      // Esc in the comment box closes it: the note stays, and the session goes on, ready for the next mark.
      await page.keyboard.press("Escape");
      expect(await state(page)).toBe("drawing");
      expect(await page.locator(".comment").count()).toBe(0);
      expect(await page.locator(".note").count()).toBe(1);
      expect(await notes(page)).toHaveLength(1);

      // Ctrl+Enter closes the box too.
      await stroke(60);
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      expect(await notes(page)).toHaveLength(2);
      await page.keyboard.press("Control+Enter");
      expect(await state(page)).toBe("drawing");
      expect(await page.locator(".comment").count()).toBe(0);
      expect(await notes(page)).toHaveLength(2);

      // Another Esc leaves the session, and the notes stay.
      await page.keyboard.press("Escape");
      expect(await state(page)).toBe("idle");
      expect(await notes(page)).toHaveLength(2);

      // Done in the dock, before any mark, adds nothing.
      await startDrawing(page);
      await page.locator('.dock button[data-action="done"]').click();
      expect(await state(page)).toBe("idle");
      expect(await page.locator("canvas.draw").count()).toBe(0);
      expect(await notes(page)).toHaveLength(2);

      // Done with the box open keeps the note, and what was typed in it.
      await startDrawing(page);
      await stroke(200);
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      await page.keyboard.type("Typed, then Done");
      await page.locator('.dock button[data-action="done"]').click();
      expect(await state(page)).toBe("idle");
      expect((await notes(page)).map((note) => note.comment)).toEqual(["", "", "Typed, then Done"]);
      expect(errors).toEqual([]);
    });

    it("unmounting during a session, or while the comment field is open, leaves nothing behind", async () => {
      const { page, errors } = await open();
      const baseline = await page.evaluate(() => window.__keyListeners!());
      expect(baseline).toEqual({ keydown: 2 });

      await startDrawing(page);
      await page.evaluate(() => window.overlay!.unmount());
      expect(await page.locator("doodl-notes").count()).toBe(0);
      expect(await page.evaluate(() => window.__keyListeners!())).toEqual({ keydown: 1 });
      // The toggle key is gone with it, and nothing comes back.
      await page.keyboard.press("Alt+Shift+D");
      await page.evaluate(() => window.overlay!.toggle());
      expect(await page.locator("doodl-notes").count()).toBe(0);
      expect(await page.evaluate(() => window.__keyListeners!())).toEqual({ keydown: 1 });

      // Again, while the comment field is open (it holds keyup and keypress listeners).
      await page.addScriptTag({ url: "/overlay.js" });
      await page.evaluate(() => {
        window.overlay = (window as any).doodlNotesApi.mount();
      });
      await startDrawing(page);
      await page.locator('button[data-tool="rect"]').click();
      await page.mouse.move(300, 300);
      await page.mouse.down();
      await page.mouse.move(420, 360, { steps: 5 });
      await page.mouse.up();
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      expect(await page.evaluate(() => window.__keyListeners!())).toMatchObject({ keyup: 1, keypress: 1 });
      await page.evaluate(() => window.overlay!.unmount());
      expect(await page.locator("doodl-notes").count()).toBe(0);
      expect(await page.evaluate(() => window.__keyListeners!())).toEqual({ keydown: 1 });
      expect(errors).toEqual([]);
    });

    it("leaves the toggle key to a field the page types into", async () => {
      const { page, errors } = await open();
      await page.locator("#search").focus();
      await page.keyboard.press("Alt+Shift+D");
      expect(await state(page)).toBe("idle");
      await page.locator("h1").click();
      await page.keyboard.press("Alt+Shift+D");
      await page.waitForFunction(() => window.overlay?.state === "drawing");
      // While drawing, the key still leaves draw mode.
      await page.keyboard.press("Alt+Shift+D");
      expect(await state(page)).toBe("idle");
      expect(errors).toEqual([]);
    });

    it("draws a note at a phone width, inside the page", async () => {
      const { page, errors } = await open("", { width: 390, height: 844 });
      await cta(page).scrollIntoViewIfNeeded();
      await startDrawing(page);
      await circle(page, cta(page));
      await save(page, "phone");
      await page.waitForTimeout(200);
      const canvas = (await noteCanvas(page).boundingBox())!;
      const button = (await cta(page).boundingBox())!;
      const cx = button.x + button.width / 2;
      const cy = button.y + button.height / 2;
      expect(cx > canvas.x && cx < canvas.x + canvas.width && cy > canvas.y && cy < canvas.y + canvas.height).toBe(true);
      expect(canvas.x).toBeGreaterThanOrEqual(-1);
      expect(canvas.x + canvas.width).toBeLessThanOrEqual(395);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      expect(errors).toEqual([]);
    });

    it("stays visible and clickable under a page's hostile CSS", async () => {
      const { page, errors } = await open("hostile.html");
      const style = await page.evaluate(() => {
        const host = document.querySelector("doodl-notes")!;
        const computed = getComputedStyle(host);
        return { display: computed.display, visibility: computed.visibility, opacity: computed.opacity, position: computed.position };
      });
      expect(style).toEqual({ display: "block", visibility: "visible", opacity: "1", position: "absolute" });
      const launcher = page.locator(".launcher");
      expect(await launcher.isVisible()).toBe(true);
      // The page's [data-theme] rules and short custom property names (--bg, --fg, ...) do not recolour the overlay.
      // (The launcher is the filled, main button: the overlay's accent as its background.)
      expect(await launcher.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(47, 91, 234)");
      expect(await launcher.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(255, 255, 255)");
      await launcher.click();
      expect(await state(page)).toBe("drawing");
      await circle(page, cta(page));
      await save(page, "hostile");
      await page.waitForTimeout(200);
      expect(await noteCanvas(page).isVisible()).toBe(true);
      const canvas = (await noteCanvas(page).boundingBox())!;
      const button = (await cta(page).boundingBox())!;
      const cx = button.x + button.width / 2;
      const cy = button.y + button.height / 2;
      expect(cx > canvas.x && cx < canvas.x + canvas.width && cy > canvas.y && cy < canvas.y + canvas.height).toBe(true);
      expect(errors).toEqual([]);
    });
  });
}
