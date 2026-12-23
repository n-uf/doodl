/**
 * The shortcut keys of the dock, in real Chromium: they are in the tooltips and nowhere else. While the shortcuts are on,
 * every button whose action has a key names it in its tooltip ("Add note (⌥⇧D)", "Box (B)", "Done (Esc)", "Undo (⌘Z)",
 * "Select (V, hold ⌘)"), in the idle bar and the adding bar alike, and nothing is written under the icons; the line above
 * the adding bar says "Esc to finish" and "hold ⌘ to select"; `aria-keyshortcuts` and every shortcut work as before; with
 * the shortcuts off (the person's switch, or the site's `keys: false`) the tooltips drop the keys; the bar is 44 px high
 * either way (phone and desktop), the icons centred in it. See `vitest.e2e.config.ts` for how to run it.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

type W = Window & {
  overlay?: { state: string; getDocument(): { notes: unknown[] } };
  doodlNotesApi?: { mount(options?: object): unknown; unmount(): void };
};

let tryout: { url: string; close(): Promise<void> };
let browser: Browser;

beforeAll(async () => {
  const mod = await import(new URL("../../scripts/try.mjs", import.meta.url).href);
  // (Ports 5332 and up, one that is free: the fixture's own range holds the owner's demo on 5325, which is left alone.)
  for (let port = 5332, bound = false; !bound; port++) {
    try {
      tryout = await mod.startTry({ port });
      bound = true;
    } catch (error) {
      if (port > 5350) throw error;
    }
  }
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
});

afterAll(async () => {
  await browser?.close();
  await tryout?.close();
});

interface Options {
  scheme?: "light" | "dark";
  /** What `navigator.platform` says: a Mac (the default here, so the labels do not depend on the machine) or not. */
  platform?: "MacIntel" | "Win32";
  width?: number;
  height?: number;
  touch?: boolean;
  /** The person's own switch for the shortcuts, off. */
  keysOff?: boolean;
  /** Stored by an earlier build's "Show shortcut keys" switch: ignored now. */
  oldTips?: boolean;
  /** A place for the dock, stored (`up` stands it at its side edge). */
  dock?: { corner: string; dx: number; dy: number; up?: true };
  /** Mount by hand with these options (on `/?nomount`) instead of the script tag. */
  mount?: object;
  path?: string;
}

describe("shortcut keys in the tooltips", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(options: Options = {}) {
    const context = await browser.newContext({
      viewport: { width: options.width ?? 1200, height: options.height ?? 800 },
      colorScheme: options.scheme ?? "light",
      ...(options.touch ? { isMobile: true, hasTouch: true } : {}),
    });
    contexts.push(context);
    await context.addInitScript(
      ([platform, keysOff, oldTips, dock]) => {
        localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true, ...(keysOff ? { keys: false } : {}), ...(oldTips ? { tips: false } : {}), ...(dock ? { dock } : {}) }));
        Object.defineProperty(navigator, "platform", { get: () => platform });
      },
      [options.platform ?? "MacIntel", options.keysOff ?? false, options.oldTips ?? false, options.dock ?? null] as const,
    );
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(tryout.url + (options.mount ? "?nomount" : options.path ?? ""));
    if (options.mount) {
      await page.addScriptTag({ url: "/overlay.js" });
      await page.evaluate((mount) => (window as unknown as W).doodlNotesApi!.mount(mount), options.mount);
      await page.waitForSelector("doodl-notes", { state: "attached" });
    } else {
      await page.waitForFunction(() => (window as unknown as W).overlay !== undefined);
    }
    return { page, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as unknown as W).overlay!.state);
  const startAdding = async (page: Page) => {
    await page.locator(".launcher").click();
    await page.waitForSelector(".dock .group:not([hidden]) .tool");
  };
  const dockBox = (page: Page) =>
    page.evaluate(() => {
      const r = document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom, right: r.right };
    });
  const save = async (page: Page, name: string) => {
    const dir = process.env.DOODL_SHOTS_DIR;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    const box = await dockBox(page);
    const [vw, vh] = [page.viewportSize()!.width, page.viewportSize()!.height];
    const [x, y] = [Math.max(0, box.x - 12), Math.max(0, box.y - 50)];
    await page.screenshot({ path: join(dir, `${name}.png`), clip: { x, y, width: Math.min(vw - x, box.width + 24), height: Math.min(vh - y, box.height + 62) } });
  };
  /** A pen loop round the page's heading, a comment, and Ctrl+Enter: one note, the session going on. */
  const addNote = async (page: Page, comment: string) => {
    const box = (await page.locator("h1").boundingBox())!;
    const [cx, cy, rx, ry] = [box.x + box.width / 2, box.y + box.height / 2, box.width / 2 + 12, box.height / 2 + 12];
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) await page.mouse.move(cx + rx * Math.cos((i / 40) * Math.PI * 2), cy + ry * Math.sin((i / 40) * Math.PI * 2));
    await page.mouse.up();
    await page.waitForSelector(".comment");
    await page.keyboard.type(comment);
    await page.keyboard.press("Control+Enter");
    await expect.poll(() => state(page)).toBe("drawing");
  };
  const noteCount = (page: Page) => page.evaluate(() => (window as unknown as W).overlay!.getDocument().notes.length);

  /** The tooltips and `aria-keyshortcuts` of the bar's buttons, by button. */
  const buttons = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const read = (selector: string) => {
        const node = root.querySelector<HTMLElement>(`.dock ${selector}`)!;
        return { title: node.title, keys: node.getAttribute("aria-keyshortcuts") };
      };
      return {
        launcher: read(".launcher"),
        select: read('[data-tool="select"]'),
        highlight: read('[data-tool="highlight"]'),
        box: read('[data-tool="rect"]'),
        oval: read('[data-tool="ellipse"]'),
        pen: read('[data-tool="freehand"]'),
        colours: Array.from(root.querySelectorAll<HTMLElement>(".dock .swatch")).map((dot) => ({ title: dot.title, keys: dot.getAttribute("aria-keyshortcuts") })),
        undo: read(".adding .undo"),
        redo: read(".adding .redo"),
        done: read(".adding .done"),
      };
    });
  /** What is written in the bar's buttons: no caption element, and the text of the launcher, the tools, colours, undo and redo, and Done. */
  const written = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      return {
        captions: root.querySelectorAll(".dock .key").length,
        launcher: root.querySelector(".dock .launcher")!.textContent,
        tools: Array.from(root.querySelectorAll(".dock .tool, .dock .swatch, .dock .undo, .dock .redo")).map((node) => node.textContent).join(""),
        done: root.querySelector(".dock .done")!.textContent,
      };
    });

  it("names the key of every control in its tooltip, in the idle bar and the adding bar, and writes nothing under the icons (a Mac)", async () => {
    const { page, errors } = await open({ platform: "MacIntel" });
    expect(await page.locator(".launcher").getAttribute("title")).toBe("Add note (⌥⇧D)");
    expect(await page.locator(".launcher").getAttribute("aria-keyshortcuts")).toBe("Alt+Shift+D");
    // (At rest the keys work only with the focus inside the overlay; the tooltip names them all the same.)
    expect(await page.locator(".dock .idle .undo").getAttribute("title")).toBe("Undo (⌘Z)");
    expect(await page.locator(".dock .idle .redo").getAttribute("title")).toBe("Redo (⇧⌘Z)");
    await save(page, "idle");
    await startAdding(page);
    await save(page, "adding");
    const adding = await buttons(page);
    expect(adding).toMatchObject({
      select: { title: "Select (V, hold ⌘)", keys: "V" },
      highlight: { title: "Highlight (H)", keys: "H" },
      box: { title: "Box (B)", keys: "B" },
      oval: { title: "Oval (O)", keys: "O" },
      pen: { title: "Pen (P)", keys: "P" },
      undo: { title: "Undo (⌘Z)", keys: "Control+Z Meta+Z" },
      redo: { title: "Redo (⇧⌘Z)", keys: "Control+Shift+Z Meta+Shift+Z" },
      done: { title: "Done (Esc)", keys: "Escape" },
    });
    expect(adding.colours).toEqual(
      ["Red", "Orange", "Yellow", "Green", "Blue", "Purple"].map((name, at) => ({ title: `${name} (${at + 1})`, keys: String(at + 1) })),
    );
    // Nothing is written under any icon: no caption element, and the buttons hold no text (Done is the one word).
    expect(await written(page)).toEqual({ captions: 0, launcher: "", tools: "", done: "Done" });
    // The accessible names are the names alone ("Done", not "Done (Esc)"): the tooltip is not the name.
    expect(await page.getByRole("button", { name: "Done", exact: true }).count()).toBe(1);
    expect(await page.getByRole("button", { name: "Pen", exact: true }).count()).toBe(1);
    expect(errors).toEqual([]);
  });

  it("names Ctrl+Z, Ctrl+Shift+Z and hold Ctrl off a Mac, and the step an undo acts on", async () => {
    const { page } = await open({ platform: "Win32" });
    expect(await page.locator(".launcher").getAttribute("title")).toBe("Add note (Alt+Shift+D)");
    await startAdding(page);
    expect(await buttons(page)).toMatchObject({
      select: { title: "Select (V, hold Ctrl)" },
      undo: { title: "Undo (Ctrl+Z)" },
      redo: { title: "Redo (Ctrl+Shift+Z)" },
      done: { title: "Done (Esc)" },
    });
    await addNote(page, "One");
    expect(await page.locator(".dock .adding .undo").getAttribute("title")).toBe("Undo: add note 1 (Ctrl+Z)");
    expect(await page.locator(".dock .adding .undo").getAttribute("aria-label")).toBe("Undo: add note 1");
  });

  it("takes the keys from the settings: the toggle key a site sets, and the tool keys of ADD_TOOLS", async () => {
    const { page } = await open({ mount: { toggleKey: "Ctrl+." }, platform: "MacIntel" });
    expect((await buttons(page)).launcher).toEqual({ title: "Add note (⌃.)", keys: "Control+." });
    const win = await open({ mount: { toggleKey: "Ctrl+Alt+Shift+D" }, platform: "Win32" });
    expect((await buttons(win.page)).launcher.title).toBe("Add note (Ctrl+Alt+Shift+D)");
    // No toggle key: nothing to name for the +; the tools' keys are still named.
    const none = await open({ mount: { toggleKey: false } });
    expect((await buttons(none.page)).launcher).toEqual({ title: "Add note", keys: null });
    await startAdding(none.page);
    expect((await buttons(none.page)).box).toEqual({ title: "Box (B)", keys: "B" });
    // The tool letters in the tooltips are the ones `aria-keyshortcuts` says.
    const pairs = await none.page.evaluate(() =>
      Array.from(document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll<HTMLElement>(".dock .tool, .dock .swatch")).map((button) => [button.title, button.getAttribute("aria-keyshortcuts")]),
    );
    expect(pairs.length).toBe(11);
    for (const [title, keys] of pairs) expect(title!).toMatch(new RegExp(`\\(${keys}(, hold (⌘|Ctrl))?\\)$`));
  });

  it("says Esc to finish and hold ⌘ to select above the adding bar, and neither on a touch-only device", async () => {
    const { page } = await open();
    expect(await page.locator(".tip").isVisible()).toBe(false);
    await startAdding(page);
    expect(await page.locator(".tip").textContent()).toBe("Draw around what should change · hold ⌘ to select · Esc to finish");
    await page.keyboard.press("h");
    expect(await page.locator(".tip").textContent()).toBe("Select text to highlight · hold ⌘ to select · Esc to finish");
    // (Select's own line is what it does; there is nothing to hold.)
    await page.keyboard.press("v");
    expect(await page.locator(".tip").textContent()).toBe("Drag a mark to move its note, or a number to move it alone · Esc to finish");
    const win = await open({ platform: "Win32" });
    await startAdding(win.page);
    expect(await win.page.locator(".tip").textContent()).toBe("Draw around what should change · hold Ctrl to select · Esc to finish");
    const touch = await open({ touch: true, width: 390, height: 800 });
    await startAdding(touch.page);
    expect(await touch.page.locator(".tip").textContent()).toBe("Draw around what should change");
    await save(touch.page, "adding-touch-390");
  });

  it("drops the keys from the tooltips and the attributes with the shortcuts off: the person's switch, the site's keys: false, and live from the menu", async () => {
    const person = await open({ keysOff: true });
    expect((await buttons(person.page)).launcher).toEqual({ title: "Add note", keys: null });
    await startAdding(person.page);
    expect(await buttons(person.page)).toMatchObject({
      select: { title: "Select", keys: null },
      box: { title: "Box", keys: null },
      undo: { title: "Undo", keys: null },
      redo: { title: "Redo", keys: null },
      done: { title: "Done", keys: null },
    });
    expect((await buttons(person.page)).colours.map(({ title }) => title)).toEqual(["Red", "Orange", "Yellow", "Green", "Blue", "Purple"]);
    // (The grip's own arrows are its, not a shortcut the switch turns off.)
    expect(await person.page.locator(".dock button[aria-keyshortcuts]").count()).toBe(0);
    // The line above still says how to finish; there is no key to hold for Select.
    expect(await person.page.locator(".tip").textContent()).toBe("Draw around what should change · Esc to finish");
    await save(person.page, "adding-keys-off");

    const site = await open({ mount: { keys: false } });
    expect((await buttons(site.page)).launcher).toEqual({ title: "Add note", keys: null });
    await startAdding(site.page);
    expect(await buttons(site.page)).toMatchObject({ select: { title: "Select" }, box: { title: "Box" }, done: { title: "Done" } });
    expect(await site.page.locator(".dock button[aria-keyshortcuts]").count()).toBe(0);

    // Live, from the menu: the switch is the only one (there is no "Show shortcut keys"), and the tooltips follow it both ways.
    const live = await open();
    await live.page.locator(".dock .handoff").click();
    const labels = (await live.page.locator(".menu [role^=menuitem]").allTextContents()).map((text) => text.replace(/(On|Off)$/, "").trim());
    expect(labels).toEqual(["Import notes…", "Minimize to a strip", "Keyboard shortcuts", "Dark mode"]);
    expect(await live.page.locator(".menu .tips-switch").count()).toBe(0);
    await live.page.locator(".menu .keys-switch").click();
    expect(await live.page.locator(".sr[role=status]").textContent()).toBe("Keyboard shortcuts off");
    expect(await live.page.locator(".launcher").getAttribute("title")).toBe("Add note");
    expect(await live.page.locator(".dock .idle .undo").getAttribute("title")).toBe("Undo");
    expect(await live.page.locator(".dock button[aria-keyshortcuts]").count()).toBe(0);
    await live.page.locator(".menu .keys-switch").click();
    expect(await live.page.locator(".sr[role=status]").textContent()).toBe("Keyboard shortcuts on");
    expect(await live.page.locator(".launcher").getAttribute("title")).toBe("Add note (⌥⇧D)");
    expect(await live.page.locator(".dock .idle .undo").getAttribute("title")).toBe("Undo (⌘Z)");
    expect(await live.page.locator(".launcher").getAttribute("aria-keyshortcuts")).toBe("Alt+Shift+D");
    expect(await live.page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings")!))).not.toHaveProperty("tips");
    expect([person.errors, site.errors, live.errors].flat()).toEqual([]);
  });

  it("ignores a `tips` setting an earlier build stored: the keys are in the tooltips, and the next save drops it", async () => {
    const { page, errors } = await open({ oldTips: true });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings")!).tips)).toBe(false);
    expect(await page.locator(".launcher").getAttribute("title")).toBe("Add note (⌥⇧D)");
    expect(await page.locator(".launcher").getAttribute("aria-keyshortcuts")).toBe("Alt+Shift+D");
    await startAdding(page);
    expect((await buttons(page)).box.title).toBe("Box (B)");
    expect(await written(page)).toEqual({ captions: 0, launcher: "", tools: "", done: "Done" });
    // Any setting the person changes writes the settings again, without it.
    await page.keyboard.press("Escape");
    await page.waitForSelector(".dock .handoff");
    await page.locator(".dock .handoff").click();
    await page.locator(".menu .dark-switch").click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings")!))).toEqual({ hint: true, dark: true });
    expect(errors).toEqual([]);
  });

  it("keeps the note box's own footer: esc to close", async () => {
    const { page } = await open();
    await startAdding(page);
    const box = (await page.locator("h1").boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(cx + box.width / 2 + 12, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) await page.mouse.move(cx + (box.width / 2 + 12) * Math.cos((i / 40) * Math.PI * 2), cy + (box.height / 2 + 12) * Math.sin((i / 40) * Math.PI * 2));
    await page.mouse.up();
    await page.waitForSelector(".comment");
    expect(await page.locator(".comment").textContent()).toContain("esc to close");
  });

  it("keeps every shortcut working: the toggle key, the tool and colour keys, Esc, and undo and redo pressed for real", async () => {
    const { page, errors } = await open();
    await page.keyboard.press("Alt+Shift+D");
    await expect.poll(() => state(page)).toBe("drawing");
    await page.keyboard.press("o");
    expect(await page.locator('.dock [data-tool="ellipse"]').getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("3");
    expect(await page.locator(".dock [data-color]").nth(2).getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("v");
    expect(await page.locator('.dock [data-tool="select"]').getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("p");
    // A note is a step; Ctrl+Z takes it back, Ctrl+Shift+Z brings it again.
    await addNote(page, "One");
    expect(await noteCount(page)).toBe(1);
    expect(await page.locator(".dock .adding .undo").getAttribute("aria-label")).toBe("Undo: add note 1");
    await page.keyboard.press("Control+z");
    expect(await noteCount(page)).toBe(0);
    expect(await page.locator(".dock .adding .undo").getAttribute("aria-disabled")).toBe("true");
    expect(await page.locator(".dock .adding .redo").getAttribute("aria-label")).toBe("Redo: add note 1");
    await page.keyboard.press("Control+Shift+z");
    expect(await noteCount(page)).toBe(1);
    await page.keyboard.press("Escape");
    await expect.poll(() => state(page)).toBe("idle");
    // The same keys with the focus on the dock's button, now that the bar is idle.
    await page.locator(".launcher").focus();
    await page.keyboard.press("Control+z");
    expect(await noteCount(page)).toBe(0);
    await page.keyboard.press("Control+Shift+z");
    expect(await noteCount(page)).toBe(1);
    // Only the person's "Keyboard shortcuts" switch turns them off.
    const off = await open({ keysOff: true });
    await off.page.keyboard.press("Alt+Shift+D");
    expect(await state(off.page)).toBe("idle");
    expect([errors, off.errors].flat()).toEqual([]);
  });

  it("moves the focus with a tool or a colour chosen by key, but only from a tool button or a colour dot", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    /** What has the focus in the dock: the tool, the colour (by index), or the class of the button. */
    const focused = () =>
      page.evaluate(() => {
        const active = document.querySelector("doodl-notes")!.shadowRoot!.activeElement as HTMLElement | null;
        if (!active) return null;
        const dots = Array.from(document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".dock .swatch"));
        return active.dataset.tool ?? (dots.includes(active) ? `colour ${dots.indexOf(active) + 1}` : active.classList[active.classList.length - 1]);
      });
    const pressed = () =>
      page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const dots = Array.from(root.querySelectorAll(".dock .swatch"));
        return [root.querySelector(".dock .tool[aria-pressed='true']")!.getAttribute("data-tool"), dots.findIndex((dot) => dot.getAttribute("aria-pressed") === "true") + 1];
      });
    const focusOn = (selector: string) => page.locator(`.dock ${selector}`).first().focus();

    // The focus is on a tool: a tool key moves it with the choice (no two tools look chosen).
    await focusOn('[data-tool="freehand"]');
    await page.keyboard.press("b");
    expect((await pressed())[0]).toBe("rect");
    expect(await focused()).toBe("rect");
    await page.keyboard.press("p");
    expect(await focused()).toBe("freehand");
    // ... and so does a colour dot's.
    await focusOn(".swatch:nth-child(3)");
    await page.keyboard.press("5");
    expect((await pressed())[1]).toBe(5);
    expect(await focused()).toBe("colour 5");
    await page.keyboard.press("2");
    expect(await focused()).toBe("colour 2");

    // A focus anywhere else stays: Done, undo, a colour dot (for a tool key), a tool button (for a colour key).
    await focusOn(".done");
    await page.keyboard.press("b");
    expect((await pressed())[0]).toBe("rect");
    expect(await focused()).toBe("done");
    await focusOn(".group:not([hidden]) .undo");
    await page.keyboard.press("o");
    expect((await pressed())[0]).toBe("ellipse");
    expect(await focused()).toBe("undo");
    await focusOn(".swatch:nth-child(4)");
    await page.keyboard.press("p");
    expect((await pressed())[0]).toBe("freehand");
    expect(await focused()).toBe("colour 4");
    await focusOn('[data-tool="highlight"]');
    await page.keyboard.press("3");
    expect(await focused()).toBe("highlight");

    // H and V are different, as they are on develop: they enter the tool through `enterTool`, which always puts the
    // focus on the tool's button, from wherever it was.
    await focusOn(".done");
    await page.keyboard.press("v");
    expect((await pressed())[0]).toBe("select");
    expect(await focused()).toBe("select");
    await focusOn(".group:not([hidden]) .undo");
    await page.keyboard.press("h");
    expect((await pressed())[0]).toBe("highlight");
    expect(await focused()).toBe("highlight");
    expect(errors).toEqual([]);
  });

  // ── The bar's size: one height whatever the shortcuts and the device ──
  it("is 44 px high, idle and adding, with the icons centred in it: the shortcuts on, off by the person's switch, off by the site", async () => {
    const heights: number[] = [];
    for (const options of [{}, { keysOff: true }, { mount: { keys: false } }, { platform: "Win32" as const }]) {
      const { page } = await open(options);
      const idle = await dockBox(page);
      await startAdding(page);
      // (The bar grows into the adding one in 200 ms, and its width is the animation's until then.)
      await page.waitForTimeout(300);
      const adding = await dockBox(page);
      heights.push(idle.height, adding.height);
      const centre = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const [dock, tool] = [root.querySelector(".dock")!.getBoundingClientRect(), root.querySelector(".tool")!.getBoundingClientRect()];
        return { offset: Math.abs(tool.top + tool.height / 2 - (dock.top + dock.height / 2)), height: tool.height };
      });
      expect(centre.offset).toBeLessThan(1);
      expect(centre.height).toBe(36);
    }
    expect(heights).toEqual(Array(8).fill(44));
  });

  it("keeps its size when the shortcuts switch is flipped: flat, narrow, and standing at the side edge", async () => {
    const flip = async (page: Page, label: string) => {
      const before = await dockBox(page);
      await page.locator(".dock .handoff").click();
      await page.locator(".menu .keys-switch").click();
      await page.waitForTimeout(100);
      const off = await dockBox(page);
      await page.locator(".menu .keys-switch").click();
      await page.waitForTimeout(100);
      const on = await dockBox(page);
      for (const box of [off, on]) {
        expect(box.height, label).toBe(before.height);
        expect(box.width, label).toBe(before.width);
      }
    };
    await flip((await open({ width: 1200 })).page, "flat");
    await flip((await open({ width: 375, height: 700 })).page, "narrow");
    const standing = await open({ width: 1200, dock: { corner: "bottom-left", dx: 16, dy: 16, up: true } });
    expect(await standing.page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.classList.contains("up"))).toBe(true);
    await flip(standing.page, "standing");
  });

  it("is as high on a touch-only device (44 px, a phone-width bar that sizes itself too), and its tooltips still name the keys", async () => {
    const { page } = await open({ touch: true, width: 390, height: 800 });
    expect(await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches)).toBe(true);
    const idle = await dockBox(page);
    expect(idle.height).toBe(44);
    expect(await written(page)).toMatchObject({ captions: 0, launcher: "" });
    expect(await page.locator(".launcher").getAttribute("title")).toBe("Add note (⌥⇧D)");
    await startAdding(page);
    expect(await written(page)).toEqual({ captions: 0, launcher: "", tools: "", done: "Done" });
    await save(page, "adding-touch-390-bar");
  });

  it("fits at 375 px with a long toggle key (it is in the tooltip, so the bar does not grow): the idle bar, and the adding bar with Done reachable", async () => {
    const { page, errors } = await open({ width: 375, height: 700, platform: "Win32", mount: { toggleKey: "Ctrl+Alt+Shift+D" } });
    const idle = await dockBox(page);
    expect(idle.x).toBeGreaterThanOrEqual(8);
    expect(idle.right).toBeLessThanOrEqual(375 - 8);
    expect(idle.height).toBe(44);
    expect(await page.locator(".launcher").getAttribute("title")).toBe("Add note (Ctrl+Alt+Shift+D)");
    await save(page, "idle-long-key-375");

    await startAdding(page);
    const adding = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const dock = root.querySelector(".dock")!.getBoundingClientRect();
      const inside = Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")).map((button) => {
        const r = button.getBoundingClientRect();
        return r.left >= dock.left && r.right <= dock.right && r.top >= dock.top && r.bottom <= dock.bottom;
      });
      return { dock: { left: dock.left, right: dock.right, bottom: dock.bottom }, inside: inside.every(Boolean), scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    expect(adding.dock.left).toBeGreaterThanOrEqual(8);
    expect(adding.dock.right).toBeLessThanOrEqual(375 - 8);
    expect(adding.dock.bottom).toBeLessThanOrEqual(700 - 8);
    expect(adding.inside).toBe(true);
    expect(adding.scroll).toBe(0);
    // Done can be pressed.
    await page.locator(".dock .done").click();
    await page.waitForSelector(".dock .launcher");
    await save(page, "adding-375");
    expect(errors).toEqual([]);
  });

  /** How the bar and the line above it sit now. */
  const layout = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const [dock, tip] = [root.querySelector(".dock")!.getBoundingClientRect(), root.querySelector(".tip")!.getBoundingClientRect()];
      // The rows: the controls' centres, in a new row where they are over 25 px apart.
      const centres = Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")).map((button) => button.getBoundingClientRect().top + button.getBoundingClientRect().height / 2).sort((a, b) => a - b);
      const rows = centres.filter((centre, at) => at === 0 || centre - (centres[at - 1] as number) > 25).length;
      return { x: dock.x, y: dock.y, right: dock.right, bottom: dock.bottom, width: dock.width, height: dock.height, rows, tipVisible: tip.height > 0, tipOverlaps: tip.height > 0 && tip.bottom > dock.top && tip.top < dock.bottom && tip.right > dock.left && tip.left < dock.right, vw: innerWidth };
    });

  it("follows a window that gets narrower while adding: the line above does not cover the bar that wrapped", async () => {
    const { page } = await open({ width: 800, height: 600 });
    await startAdding(page);
    await page.waitForTimeout(400);
    const wide = await layout(page);
    expect(wide.rows).toBe(1);
    expect(wide.height).toBe(44);
    expect(wide.tipOverlaps).toBe(false);
    await page.setViewportSize({ width: 375, height: 600 });
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getBoundingClientRect().height > 60);
    const narrow = await layout(page);
    expect(narrow.rows).toBeGreaterThan(1);
    // (The layout changes with the media query, a frame before the resize event moves the line: poll.)
    await expect.poll(async () => (await layout(page)).tipOverlaps).toBe(false);
    expect(narrow.right).toBeLessThanOrEqual(375 - 8);
    // Wider again: one row, nothing covered.
    await page.setViewportSize({ width: 800, height: 600 });
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getBoundingClientRect().height < 60);
    await expect.poll(async () => (await layout(page)).tipOverlaps).toBe(false);
  });

  it("keeps a moved bar as wide as its rows need at a narrow width: two rows at 375, one at 580, 8 px margins", async () => {
    for (const [width, rows] of [[375, 2], [580, 1]] as const) {
      const { page } = await open({ width, height: 700 });
      await startAdding(page);
      // (The bar grows into the adding one in 200 ms, and its width is the animation's until then.)
      await page.waitForTimeout(400);
      // Moved up with the keys: a bar this wide has its grip near a side edge, where a drag would stand it up (that is
      // dock-turn.e2e.test.ts's); this is the flat bar's width.
      await page.locator(".dock .grip").focus();
      for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowUp");
      const moved = await layout(page);
      expect(moved.rows, `rows at ${width}`).toBe(rows);
      expect(moved.x, `left margin at ${width}`).toBeGreaterThanOrEqual(8);
      expect(moved.right, `right margin at ${width}`).toBeLessThanOrEqual(width - 8);
      expect(moved.tipOverlaps).toBe(false);
      // Not squeezed: every control is whole and inside the bar.
      const squeezed = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const dock = root.querySelector(".dock")!.getBoundingClientRect();
        return Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")).some((button) => {
          const r = button.getBoundingClientRect();
          return r.left < dock.left || r.right > dock.right || r.bottom > dock.bottom;
        });
      });
      expect(squeezed, `squeezed at ${width}`).toBe(false);
    }
  });

  it("stays on screen in every corner, at rest and after a drag", async () => {
    for (const position of ["top-left", "top-right", "bottom-left", "bottom-right"]) {
      const { page } = await open({ width: 700, height: 500, mount: { position } });
      await startAdding(page);
      const box = await dockBox(page);
      expect(box.x, position).toBeGreaterThanOrEqual(8);
      expect(box.y, position).toBeGreaterThanOrEqual(8);
      expect(box.right, position).toBeLessThanOrEqual(700 - 8);
      expect(box.bottom, position).toBeLessThanOrEqual(500 - 8);
      // The line above (or below, from the top) the bar does not cover it.
      const overlap = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const [dock, tip] = [root.querySelector(".dock")!.getBoundingClientRect(), root.querySelector(".tip")!.getBoundingClientRect()];
        return tip.bottom > dock.top && tip.top < dock.bottom && tip.right > dock.left && tip.left < dock.right;
      });
      expect(overlap, position).toBe(false);
    }
    // A drag to the very bottom right corner (past the edge): clamped, Done still on screen.
    const { page } = await open({ width: 700, height: 500 });
    await startAdding(page);
    const grip = (await page.locator(".dock .grip").boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(690, 495, { steps: 8 });
    await page.mouse.move(2000, 2000, { steps: 3 });
    await page.mouse.up();
    // (The drag can be over before the bar has grown into the adding one, in 200 ms: until then its end is cut off.)
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getAnimations().length === 0);
    const box = await dockBox(page);
    expect(box.right).toBeLessThanOrEqual(700);
    expect(box.bottom).toBeLessThanOrEqual(500);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    const done = (await page.locator(".dock .done").boundingBox())!;
    expect(done.x + done.width).toBeLessThanOrEqual(700);
    expect(done.y + done.height).toBeLessThanOrEqual(500);
  });
});
