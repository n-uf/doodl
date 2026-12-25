/**
 * The keys of the overlay, in real Chromium with real input (design 2e and 2f):
 * - doodl's keys never interfere with the site's own inputs: with the focus in a field of the page (an input, a
 *   textarea, a select, an editable region, a role="textbox", a field inside an open or a closed shadow root, a field
 *   in an iframe), P O B H, 1 to 6, ? / Esc and Alt+Shift+D reach the page, are not prevented, type what was typed,
 *   and change nothing in the overlay, in every state of the overlay;
 * - a link or a button of the page may start adding (the toggle), and anything else it does not take;
 * - with the shortcuts off, by the site (`data-keys="off"`, `keys: false`) or by the person (the switch in the menu),
 *   no `keydown` listener is attached to the window or the document by the overlay, and what is read on its own
 *   elements still works.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  adding: boolean;
}
type W = Window & {
  overlay?: Handle;
  __keys: unknown[];
  /** What the site's window listener saw, with `prevented` read now (after every listener has run). */
  __keyLog(): Array<{ key: string; code: string; prevented: boolean; target: string }>;
  __captured: number;
  __slash: number;
  __help: number;
  __keydownListeners(): number;
  doodlNotesApi?: { mount(options?: object): unknown; unmount(): void };
};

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

/** Counts the `keydown` listeners on the window and the document (wraps `addEventListener` before the page's own scripts run). */
const COUNT_KEYDOWN = () => {
  const live = new Set<string>();
  const ids = new WeakMap<object, number>();
  let next = 1;
  const proto = EventTarget.prototype;
  const add = proto.addEventListener;
  const remove = proto.removeEventListener;
  const key = (target: EventTarget, fn: unknown, capture: unknown): string => {
    const id = fn as object;
    if (!ids.has(id)) ids.set(id, next++);
    const useCapture = typeof capture === "boolean" ? capture : Boolean((capture as { capture?: boolean } | undefined)?.capture);
    return `${target === window ? "window" : "document"}:${ids.get(id)}:${useCapture}`;
  };
  const watched = (target: EventTarget): boolean => target === window || target === document;
  proto.addEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
    const signal = typeof opts === "object" && opts !== null ? opts.signal : undefined;
    if (type === "keydown" && fn && watched(this) && !signal?.aborted) {
      const k = key(this, fn, opts);
      live.add(k);
      if (signal) add.call(signal, "abort", () => live.delete(k), { once: true });
    }
    return add.call(this, type, fn, opts);
  } as typeof proto.addEventListener;
  proto.removeEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions) {
    if (type === "keydown" && fn && watched(this)) live.delete(key(this, fn, opts));
    return remove.call(this, type, fn, opts);
  } as typeof proto.removeEventListener;
  (window as unknown as W).__keydownListeners = () => live.size;
};

describe("the overlay's keys and the site's inputs", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(path = "/inputs.html", { seen = true, origin = tryout.url } = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    // (Only when nothing is stored yet: a reload must keep what the person set.)
    if (seen) {
      await context.addInitScript(() => {
        if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
      });
    }
    await context.addInitScript(COUNT_KEYDOWN);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(new URL(path, origin).href);
    if (!/nomount/.test(path)) await page.waitForFunction(() => (window as unknown as W).overlay !== undefined);
    return { page, context, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as unknown as W).overlay!.state);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as unknown as W).overlay?.state === s, want);
  const listeners = (page: Page) => page.evaluate(() => (window as unknown as W).__keydownListeners());
  /** The keydown listeners of a page with no overlay: the site's own. */
  async function baseline(path: string, origin = tryout.url): Promise<number> {
    const { page } = await open(path, { origin });
    return listeners(page);
  }
  /** What can change in the overlay: its state, the tool pressed, the panels and the comment box. */
  const snapshot = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      return {
        state: (window as unknown as W).overlay!.state,
        adding: (window as unknown as W).overlay!.adding,
        pressed: [...root.querySelectorAll(".dock [aria-pressed='true']")].map((node) => node.getAttribute("data-tool") ?? node.getAttribute("aria-label")),
        panels: ["list", "card", "comment", "menu", "import"].filter((name) => root.querySelector(`.${name}`)),
      };
    });

  /** A pen loop round the page's heading, then the comment, then the key that adds it. */
  async function addNote(page: Page, comment: string): Promise<void> {
    const box = (await page.locator("h1").boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(cx + box.width / 2 + 12, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) {
      const angle = (i / 40) * Math.PI * 2;
      await page.mouse.move(cx + (box.width / 2 + 12) * Math.cos(angle), cy + (box.height / 2 + 12) * Math.sin(angle));
    }
    await page.mouse.up();
    await waitState(page, "commenting");
    await page.keyboard.type(comment);
  }

  // ── The matrix: every place a site types into, in every state of the overlay ──
  const TARGETS: { name: string; focus(page: Page): Promise<void>; read(page: Page): Promise<string | null>; accepts: RegExp | null; noEscape?: boolean }[] = [
    { name: "input type=text", focus: (p) => p.locator("#text").focus(), read: (p) => p.locator("#text").inputValue(), accepts: /./ },
    { name: "input type=search", focus: (p) => p.locator("#search").focus(), read: (p) => p.locator("#search").inputValue(), accepts: /./, noEscape: true },
    { name: "input type=number", focus: (p) => p.locator("#number").focus(), read: (p) => p.locator("#number").inputValue(), accepts: /[0-9]/ },
    { name: "textarea", focus: (p) => p.locator("#area").focus(), read: (p) => p.locator("#area").inputValue(), accepts: /./ },
    { name: "select", focus: (p) => p.locator("#select").focus(), read: async () => null, accepts: null },
    { name: "contenteditable", focus: (p) => p.locator("#editable").focus(), read: (p) => p.locator("#editable").textContent(), accepts: /./ },
    { name: "contenteditable plaintext-only", focus: (p) => p.locator("#plain").focus(), read: (p) => p.locator("#plain").textContent(), accepts: /./ },
    // (A div with role=textbox is not editable for the browser: the keys are not typed, but still go to the page.)
    { name: 'role="textbox"', focus: (p) => p.locator("#role-box").focus(), read: async () => null, accepts: null },
    { name: "input in an open shadow root", focus: (p) => p.locator("open-field input").focus(), read: (p) => p.locator("open-field input").inputValue(), accepts: /./ },
    {
      name: "input in a closed shadow root",
      focus: (p) => p.evaluate(() => (document.getElementById("closed") as unknown as { input: HTMLElement }).input.focus()),
      read: (p) => p.evaluate(() => (document.getElementById("closed") as unknown as { input: HTMLInputElement }).input.value),
      accepts: /./,
    },
    {
      name: "input in a closed shadow root inside an open one",
      focus: (p) => p.evaluate(() => (document.getElementById("nested") as unknown as { inner: { input: HTMLElement } }).inner.input.focus()),
      read: (p) => p.evaluate(() => (document.getElementById("nested") as unknown as { inner: { input: HTMLInputElement } }).inner.input.value),
      accepts: /./,
    },
    { name: "input in an iframe", focus: (p) => p.frameLocator("#frame").locator("#inner").focus(), read: (p) => p.frameLocator("#frame").locator("#inner").inputValue(), accepts: /./ },
  ];
  const KEYS = ["p", "o", "b", "h", "v", "1", "2", "3", "4", "5", "6", "?", "/"];

  const STATES: { name: string; enter(page: Page): Promise<void> }[] = [
    { name: "idle", enter: async () => undefined },
    {
      name: "adding",
      enter: async (page) => {
        await page.locator(".launcher").click();
        await waitState(page, "drawing");
      },
    },
    {
      name: "adding, comment open",
      enter: async (page) => {
        await page.locator(".launcher").click();
        await waitState(page, "drawing");
        await addNote(page, "A draft");
      },
    },
    {
      name: "list open",
      enter: async (page) => {
        await page.locator(".launcher").click();
        await waitState(page, "drawing");
        await addNote(page, "One");
        await page.keyboard.press("Control+Enter");
        await waitState(page, "drawing");
        await page.keyboard.press("Escape");
        await waitState(page, "idle");
        await page.locator(".notes-list").click();
        await waitState(page, "viewing");
      },
    },
    {
      name: "card open",
      enter: async (page) => {
        await page.locator(".launcher").click();
        await waitState(page, "drawing");
        await addNote(page, "One");
        await page.keyboard.press("Control+Enter");
        await waitState(page, "drawing");
        await page.keyboard.press("Escape");
        await waitState(page, "idle");
        await page.locator(".badge").click();
        await waitState(page, "viewing");
      },
    },
  ];

  // (Whether an event was prevented is read after every listener has run: the page's log keeps the events. While a draw
  // session lives the core's keyboard driver listens on the window too, so its prevention would show here.)

  /** Focus the target, press every key of the matrix, and say what the site saw. */
  async function typeAt(page: Page, target: (typeof TARGETS)[number]) {
    await target.focus(page);
    if (target.accepts) {
      // (Start from an empty field.)
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Delete");
    }
    const keys = [...KEYS, "Alt+Shift+D", ...(target.noEscape ? [] : ["Escape"])];
    await page.evaluate(() => ((window as unknown as W).__keys.length = 0));
    for (const key of keys) await page.keyboard.press(key);
    return page.evaluate(() => (window as unknown as W).__keyLog());
  }

  for (const { name: stateName, enter } of STATES) {
    for (const target of TARGETS) {
      const cell = `${stateName} | ${target.name}`;
      it(`${cell}: the overlay leaves the site's input alone (keys arrive, type what was typed, change nothing, the overlay prevents nothing)`, async () => {
        const { page, errors } = await open();
        await enter(page);
        const before = await snapshot(page);
        const seen = await typeAt(page, target);
        expect(await snapshot(page), "the overlay").toEqual(before);
        if (target.accepts) {
          expect(await target.read(page), "the value").toBe(KEYS.filter((key) => target.accepts?.test(key)).join(""));
        }
        // The iframe's keys never reach this document at all (and nothing threw); everything else reached the page.
        if (target.name !== "input in an iframe") {
          for (const key of KEYS) expect(seen.some((entry) => entry.key === key), `the page saw "${key}"`).toBe(true);
          expect(seen.some((entry) => entry.code === "KeyD" && entry.key.toLowerCase() === "d"), "the page saw Alt+Shift+D").toBe(true);
          // Nobody prevents anything: not the overlay, and not the core's driver, which is on the window while a draw
          // session lives (its guard leaves a role=textbox, a field in a closed shadow root and a link alone, Esc included).
          expect(seen.filter((entry) => entry.prevented).map((entry) => entry.key), "nothing was prevented").toEqual([]);
        }
        expect(errors).toEqual([]);
      });
    }
  }

  // ── Undo and redo follow the same rule: never into a field of the site, whatever the overlay is doing ──
  /** What undo and redo would do, and the notes there are. */
  const historyNow = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const visible = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)].find((node) => node.checkVisibility())!;
      return {
        undo: visible(".dock .undo").getAttribute("aria-label"),
        redo: visible(".dock .redo").getAttribute("aria-label"),
        notes: (window as unknown as { overlay: { getDocument(): { notes: unknown[] } } }).overlay.getDocument().notes.length,
        state: (window as unknown as W).overlay!.state,
      };
    });
  const HISTORY_KEYS = ["Control+z", "Control+Shift+z", "Control+y", "Meta+z", "Meta+Shift+z"];

  for (const [stateName, enter] of [
    [
      "idle, with a step to undo",
      async (page: Page) => {
        await page.locator(".launcher").click();
        await waitState(page, "drawing");
        await addNote(page, "One");
        await page.keyboard.press("Control+Enter");
        await waitState(page, "drawing");
        await page.keyboard.press("Escape");
        await waitState(page, "idle");
      },
    ],
    [
      "adding, with a step to undo",
      async (page: Page) => {
        await page.locator(".launcher").click();
        await waitState(page, "drawing");
        await addNote(page, "One");
        await page.keyboard.press("Control+Enter");
        await waitState(page, "drawing");
      },
    ],
  ] as const) {
    for (const target of TARGETS) {
      it(`${stateName} | ${target.name}: Ctrl/⌘+Z, Shift+Ctrl/⌘+Z and Ctrl+Y are the site's (not prevented, nothing undone), and V is just a letter`, async () => {
        const { page, errors } = await open();
        await enter(page);
        const before = await historyNow(page);
        expect(before.undo).toBe("Undo: add note 1");
        await target.focus(page);
        await page.evaluate(() => ((window as unknown as W).__keys.length = 0));
        for (const key of HISTORY_KEYS) await page.keyboard.press(key);
        expect(await historyNow(page), "the overlay").toEqual(before);
        const seen = await page.evaluate(() => (window as unknown as W).__keyLog());
        if (target.name !== "input in an iframe") {
          expect(seen.filter((entry) => entry.key.toLowerCase() === "z" || entry.key.toLowerCase() === "y").length, "the page saw them").toBeGreaterThanOrEqual(HISTORY_KEYS.length);
          expect(seen.filter((entry) => entry.prevented).map((entry) => entry.key), "nothing was prevented").toEqual([]);
        }
        expect(errors).toEqual([]);
      });
    }
  }

  it("while idle undoes and redoes only with the focus inside the overlay, and while adding also with the focus on the body; a link, a button or a field of the page keeps the keys", async () => {
    const { page } = await open();
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    await addNote(page, "One");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    for (const selector of ["#link", "#button"]) {
      await page.locator(selector).focus();
      await page.keyboard.press("Control+z");
      expect((await historyNow(page)).notes, `the focus on ${selector}`).toBe(1);
    }
    // Idle, with nobody holding the focus: the page's (a site with its own document-level Ctrl+Z keeps it).
    await page.locator("body").evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.evaluate(() => ((window as unknown as W).__keys.length = 0));
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    expect((await historyNow(page)).notes).toBe(1);
    const seen = await page.evaluate(() => (window as unknown as W).__keyLog());
    expect(seen.filter((entry) => entry.key.toLowerCase() === "z").length, "the page saw them").toBe(2);
    expect(seen.filter((entry) => entry.prevented).map((entry) => entry.key), "nothing was prevented").toEqual([]);
    // With the focus inside the overlay (the dock's button) they act.
    await page.locator(".launcher").focus();
    await page.keyboard.press("Control+z");
    expect((await historyNow(page)).notes).toBe(0);
    await page.keyboard.press("Control+Shift+z");
    expect((await historyNow(page)).notes).toBe(1);
    // While adding, with the focus on the body, they act too.
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    await page.locator("body").evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Control+z");
    expect((await historyNow(page)).notes).toBe(0);
    await page.keyboard.press("Control+Shift+z");
    expect((await historyNow(page)).notes).toBe(1);
  });

  it("leaves Ctrl+Z to the text of doodl's own comment box", async () => {
    const { page } = await open();
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    await addNote(page, "One");
    await page.keyboard.press("Control+Enter");
    await waitState(page, "drawing");
    await addNote(page, "typing");
    await page.evaluate(() => ((window as unknown as W).__keys.length = 0));
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    expect(await state(page)).toBe("commenting");
    expect((await historyNow(page)).notes).toBe(2);
    // The page's capture and window listeners never see a key typed in the overlay's own field.
    expect(await page.evaluate(() => (window as unknown as W).__keyLog().filter((entry) => entry.key.toLowerCase() === "z").length)).toBe(0);
  });

  it("leaves the site's own / and ? shortcuts to the page with the focus on the body: idle, and adding (where ? is the page's until the cheat sheet)", async () => {
    const { page } = await open();
    await page.keyboard.press("/");
    await page.keyboard.press("?");
    expect(await page.evaluate(() => [(window as unknown as W).__slash, (window as unknown as W).__help])).toEqual([1, 1]);
    expect(await state(page)).toBe("idle");
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.locator("body").evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("/");
    await page.keyboard.press("?");
    expect(await page.evaluate(() => [(window as unknown as W).__slash, (window as unknown as W).__help])).toEqual([2, 2]);
    expect(await state(page)).toBe("drawing");
  });

  for (const [name, selector] of [["link", "#link"], ["button", "#button"]] as const) {
    it(`lets Alt+Shift+D start adding from a page ${name}, and gives it only that: P, 1, ? and Esc there are the page's`, async () => {
      const { page } = await open();
      await page.locator(selector).focus();
      for (const key of ["p", "1", "?", "Escape"]) await page.keyboard.press(key);
      expect(await state(page)).toBe("idle");
      const seen = await page.evaluate(() => (window as unknown as W).__keyLog().filter((entry) => !entry.prevented).map((entry) => entry.key));
      for (const key of ["p", "1", "?", "Escape"]) expect(seen).toContain(key);

      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "drawing");
      // The focus is the dock's now, so the tool keys work; while it was on the page element they did not.
      await page.keyboard.press("o");
      expect(await snapshot(page)).toMatchObject({ pressed: expect.arrayContaining(["ellipse"]) });
      // With the focus back on a page element (the page moved it), the tool keys are the page's again.
      await page.locator(selector).focus();
      await page.keyboard.press("b");
      expect(await snapshot(page)).toMatchObject({ pressed: expect.arrayContaining(["ellipse"]) });
      // The toggle still ends the session from there, and the focus goes back where it was.
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "idle");
    });
  }

  // During a draw session the core's keyboard driver is on the window too: it leaves a link's Esc alone (the core's guard).
  it("adding | link: nobody prevents Esc, the core's driver included", async () => {
    const { page } = await open();
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    await page.evaluate(() => ((window as unknown as W).__keys.length = 0));
    await page.locator("#link").focus();
    await page.keyboard.press("Escape");
    const seen = await page.evaluate(() => (window as unknown as W).__keyLog());
    expect(seen.some((entry) => entry.key === "Escape")).toBe(true);
    expect(seen.filter((entry) => entry.key === "Escape" && entry.prevented)).toEqual([]);
  });

  // The overlay's side of the same: with the focus on a link, Esc is the page's. The overlay does not end the session.
  it("adding | link: Esc is the page's, and the overlay keeps the session", async () => {
    const { page } = await open();
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    await page.locator("#link").focus();
    await page.keyboard.press("Escape");
    expect(await state(page)).toBe("drawing");
    expect((await page.evaluate(() => (window as unknown as W).__keyLog())).some((entry) => entry.key === "Escape")).toBe(true);
  });

  // ── Dragging adds no key listener: Esc and the arrows are read on the overlay's own elements ──
  describe("a drag", () => {
    /** Press on the dock's grip and drag it (the button stays down), with the focus on a site's own field to begin with. */
    async function startDrag(page: Page): Promise<void> {
      await page.locator("#text").click();
      const grip = (await page.locator(".dock .grip").boundingBox())!;
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(grip.x - 300, grip.y - 200, { steps: 6 });
    }
    const dockLeft = (page: Page) => page.locator(".dock").evaluate((element) => element.getBoundingClientRect().left);

    for (const keys of ["off", "on"] as const) {
      it(`keeps the window and document keydown listeners at baseline, with the shortcuts ${keys}, and Esc cancels it from the overlay's own elements`, async () => {
        const nomount = await baseline("/inputs.html?nomount");
        const { page, errors } = await open(keys === "off" ? "/inputs.html?keys=off" : "/inputs.html");
        const idle = await listeners(page);
        expect(idle, "idle").toBe(keys === "off" ? nomount : nomount + 1);
        const left = await dockLeft(page);
        await startDrag(page);
        expect(await dockLeft(page)).toBeLessThan(left - 200);
        expect(await listeners(page), "during a drag").toBe(idle);
        // The focus moved into the overlay (to the grip), so Esc reaches its own listener, and never the site.
        await page.keyboard.press("Escape");
        expect(await dockLeft(page)).toBe(left);
        expect(await listeners(page), "after Esc").toBe(idle);
        await page.mouse.up();
        expect(await listeners(page), "after the drop").toBe(idle);
        // The site never saw the Esc that cancelled the drag.
        const seen = await page.evaluate(() => (window as unknown as W).__keyLog());
        expect(seen.filter((entry) => entry.key === "Escape")).toEqual([]);
        // And a drop in the ordinary way adds none either.
        await startDrag(page);
        await page.mouse.up();
        expect(await listeners(page), "after a drop").toBe(idle);
        expect(errors).toEqual([]);
      });
    }
  });

  // ── The switch: the site's, and the person's ──
  describe("with the shortcuts off", () => {
    it("by data-keys=off: the overlay attaches no keydown listener to the window or the document, in any state, and the keys inside its own parts still work", async () => {
      const base = await baseline("/inputs.html?nomount");
      const { page, errors } = await open("/inputs.html?keys=off");
      expect(await listeners(page), "idle").toBe(base);
      // The toggle key does nothing; the button starts adding.
      await page.keyboard.press("Alt+Shift+D");
      expect(await state(page)).toBe("idle");
      expect(await page.locator(".launcher").getAttribute("title")).toBe("Add note");
      expect(await page.locator(".launcher").getAttribute("aria-keyshortcuts")).toBeNull();

      await page.locator(".launcher").click();
      await waitState(page, "drawing");
      // Tooltips name no key, and the tool keys do nothing.
      expect(await page.locator('.dock [data-tool="freehand"]').getAttribute("title")).toBe("Pen");
      expect(await page.locator('.dock [data-tool="freehand"]').getAttribute("aria-keyshortcuts")).toBeNull();
      expect(await page.locator('.dock .swatch[aria-label="Blue"]').getAttribute("title")).toBe("Blue");
      for (const key of ["o", "b", "h", "5"]) await page.keyboard.press(key);
      expect(await snapshot(page)).toMatchObject({ pressed: expect.arrayContaining(["freehand", "Red"]) });
      // A draw session is the core's, and the overlay asks it for no keyboard (`keyboard: false`): not one listener on
      // the window or the document, even while a stroke can be drawn.
      expect(await listeners(page), "drawing").toBe(base);

      // The highlight tool has no core: nothing at all.
      await page.locator('.dock [data-tool="highlight"]').click();
      await waitState(page, "highlighting");
      expect(await listeners(page), "highlighting").toBe(base);
      await page.locator('.dock [data-tool="freehand"]').click();
      await waitState(page, "drawing");

      // Comment open: Esc in the box and Ctrl+Enter close it, and the note stays: both are read on the overlay's own elements.
      await addNote(page, "First");
      expect(await listeners(page), "commenting").toBe(base);
      await page.keyboard.press("Escape");
      await waitState(page, "drawing");
      await addNote(page, "Second");
      await page.keyboard.press("Control+Enter");
      await waitState(page, "drawing");
      expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note").length)).toBe(2);
      // Esc on the dock leaves the session.
      await page.keyboard.press("Escape");
      await waitState(page, "idle");

      // Menu, list: no listener either, and Esc in them closes them.
      await page.locator(".dock .handoff").click();
      expect(await listeners(page), "menu open").toBe(base);
      expect(await page.locator(".menu .keys-switch").getAttribute("aria-disabled")).toBe("true");
      expect(await page.locator(".menu .keys-switch").textContent()).toContain("Turned off by this site");
      // (Disabled: a press changes nothing.)
      await page.locator(".menu .keys-switch").click({ force: true });
      expect(await page.locator(".menu .keys-switch").getAttribute("aria-checked")).toBe("false");
      await page.keyboard.press("Escape");
      expect(await page.locator(".menu").count()).toBe(0);
      await page.locator(".dock .notes-list").click();
      await waitState(page, "viewing");
      expect(await listeners(page), "list open").toBe(base);
      await page.keyboard.press("Escape");
      await waitState(page, "idle");
      expect(await listeners(page), "idle again").toBe(base);

      // Select and undo, with the shortcuts off: the buttons work, nothing listens on the window or the document, and
      // Ctrl+Z is not read.
      const marks = () => page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note").length);
      expect(await page.locator(".dock .undo:visible").getAttribute("aria-keyshortcuts")).toBeNull();
      await page.locator(".launcher").click();
      await waitState(page, "drawing");
      await page.locator('.dock [data-tool="select"]').click();
      expect(await listeners(page), "select").toBe(base);
      await page.keyboard.press("Control+z");
      expect(await marks()).toBe(2);
      await page.locator(".dock .undo:visible").click();
      expect(await marks()).toBe(1);
      expect(await listeners(page), "after undo").toBe(base);
      await page.locator(".dock .redo:visible").click();
      expect(await marks()).toBe(2);
      await page.locator(".dock .done").click();
      await waitState(page, "idle");
      expect(await listeners(page), "idle after Select").toBe(base);
      expect(errors).toEqual([]);
    });

    it("by the person's switch in the menu: no listener, remembered on this origin across a reload, and not on another origin", async () => {
      const base = await baseline("/inputs.html?nomount");
      const { page, errors } = await open();
      expect(await listeners(page), "on by default: the toggle's listener").toBe(base + 1);
      await page.locator(".dock .handoff").click();
      const switchItem = page.locator(".menu .keys-switch");
      expect(await switchItem.getAttribute("role")).toBe("menuitemcheckbox");
      expect(await switchItem.getAttribute("aria-checked")).toBe("true");
      await switchItem.click();
      expect(await switchItem.getAttribute("aria-checked")).toBe("false");
      expect(await page.locator(".menu").count()).toBe(1);
      expect(await listeners(page), "turned off").toBe(base);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Alt+Shift+D");
      expect(await state(page)).toBe("idle");
      expect(await page.locator(".launcher").getAttribute("title")).toBe("Add note");
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings")!).keys)).toBe(false);

      // Across a reload: still off, with no listener from the start.
      await page.reload();
      await page.waitForFunction(() => (window as unknown as W).overlay !== undefined);
      expect(await listeners(page), "after a reload").toBe(base);
      await page.keyboard.press("Alt+Shift+D");
      expect(await state(page)).toBe("idle");
      // A draw session adds none either: the core is asked for no keyboard.
      await page.locator(".launcher").click();
      await waitState(page, "drawing");
      expect(await listeners(page), "drawing, keys off by the switch").toBe(base);
      await page.keyboard.press("Escape");
      await waitState(page, "idle");

      // Turned on again: the keys work at once.
      await page.locator(".dock .handoff").click();
      await page.locator(".menu .keys-switch").click();
      await page.keyboard.press("Escape");
      expect(await listeners(page), "turned on again").toBe(base + 1);
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "drawing");
      expect(await page.locator('.dock [data-tool="freehand"]').getAttribute("title")).toBe("Pen (P)");
      expect(errors).toEqual([]);

      // Another origin has its own switch (localhost is not 127.0.0.1): there the keys are on.
      const other = await open("/inputs.html", { origin: tryout.url.replace("127.0.0.1", "localhost") });
      await other.page.locator(".dock .handoff").click();
      expect(await other.page.locator(".menu .keys-switch").getAttribute("aria-checked")).toBe("true");
    });

    it("by keys: false in mount(): the same", async () => {
      const { page } = await open("/?nomount");
      const base = await listeners(page);
      await page.addScriptTag({ url: "/overlay.js" });
      await page.evaluate(() => {
        (window as unknown as { __ov: Handle }).__ov = (window as unknown as W).doodlNotesApi!.mount({ keys: false }) as unknown as Handle;
      });
      await page.waitForFunction(() => document.querySelector("doodl-notes") !== null);
      expect(await listeners(page)).toBe(base);
      await page.keyboard.press("Alt+Shift+D");
      expect(await page.evaluate(() => (window as unknown as { __ov: Handle }).__ov.state)).toBe("idle");
      // A draw session adds none either: the core is asked for no keyboard.
      await page.evaluate(() => (window as unknown as { __ov: { startDrawing(): void } }).__ov.startDrawing());
      await page.waitForFunction(() => (window as unknown as { __ov: Handle }).__ov.state === "drawing");
      expect(await listeners(page), "drawing, keys: false").toBe(base);
      await page.evaluate(() => {
        (window as unknown as W).doodlNotesApi!.unmount();
        (window as unknown as W).doodlNotesApi!.mount({});
      });
      expect(await listeners(page)).toBe(base + 1);
    });
  });
});
