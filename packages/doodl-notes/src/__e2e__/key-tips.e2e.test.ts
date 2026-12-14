/**
 * The key tips of the dock, in real Chromium: the key of a control written under its icon, always, in the adding bar and
 * the idle bar (V H B O P, the colours' digits, "esc" under Done, the toggle key as the options write it); from the real
 * key settings, never from the markup; quiet, 11 px, in the accent for the active tool and colour; at least 4.5:1 in
 * light and dark; aria-hidden, with `aria-keyshortcuts` kept and the tooltips naming the control only; none (and the
 * icons centred again, at the same bar height) with the shortcuts off or on a touch-only device; and the bar fitting
 * at a phone width, with a long toggle key, in every corner. With `DOODL_SHOTS_DIR` set it also saves screenshots.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

type W = Window & { overlay?: { state: string }; doodlNotesApi?: { mount(options?: object): unknown; unmount(): void } };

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
  /** The person's own switch for the shortcuts. */
  keysOff?: boolean;
  /** The person's own "Show shortcut keys" switch, off. */
  tipsOff?: boolean;
  /** Mount by hand with these options (on `/?nomount`) instead of the script tag. */
  mount?: object;
  path?: string;
}

/** The relative luminance of an `rgb(...)` colour, and the contrast of two (WCAG 2). */
const luminance = (rgb: string): number => {
  const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map((part) => {
    const v = Number(part) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe("key tips", () => {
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
      ([platform, keysOff, tipsOff]) => {
        localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true, ...(keysOff ? { keys: false } : {}), ...(tipsOff ? { tips: false } : {}) }));
        Object.defineProperty(navigator, "platform", { get: () => platform });
      },
      [options.platform ?? "MacIntel", options.keysOff ?? false, options.tipsOff ?? false] as const,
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

  const startAdding = async (page: Page) => {
    await page.locator(".launcher").click();
    await page.waitForSelector(".dock .group:not([hidden]) .tool");
  };
  /** The key tips that show (not hidden, not display: none), as `selector=text`, in bar order. */
  const shown = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const rows: string[] = [];
      for (const key of Array.from(root.querySelectorAll<HTMLElement>(".dock .key"))) {
        if (key.closest("[hidden]") || key.hidden || getComputedStyle(key).display === "none") continue;
        const button = key.closest("button") as HTMLElement;
        rows.push(`${button.dataset.tool ?? (button.dataset.color ? "colour" : button.classList[button.classList.length - 1])}=${key.textContent}`);
      }
      return rows;
    });
  /** The toggle key's tip alone. */
  const toggleTip = async (page: Page) => (await shown(page)).filter((row) => row.startsWith("launcher="));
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

  it("writes the keys under the icons: the toggle key in the idle bar, the tools, digits and esc in the adding bar", async () => {
    const { page, errors } = await open();
    // (Undo and redo keys are not written in the idle bar: at rest they work only with the focus inside the overlay.)
    expect(await shown(page)).toEqual(["launcher=⌥⇧D"]);
    await save(page, "idle-light");
    await startAdding(page);
    expect(await shown(page)).toEqual([
      "select=V", "highlight=H", "rect=B", "ellipse=O", "freehand=P",
      "colour=1", "colour=2", "colour=3", "colour=4", "colour=5", "colour=6",
      "undo=⌘Z", "redo=⇧⌘Z", "done=esc",
    ]);
    await save(page, "adding-light");
    // Each tip is under its icon (the icon's bottom is above the tip's top), centred on the button, 11 px.
    const geometry = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      return Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) .tool")).map((tool) => {
        const [icon, key] = [tool.querySelector("svg")!.getBoundingClientRect(), tool.querySelector(".key")!.getBoundingClientRect()];
        const box = tool.getBoundingClientRect();
        return { below: key.top >= icon.bottom, centred: Math.abs(key.left + key.width / 2 - (box.left + box.width / 2)), size: getComputedStyle(tool.querySelector(".key")!).fontSize, frame: getComputedStyle(tool.querySelector(".key")!).borderTopWidth };
      });
    });
    for (const row of geometry) expect(row).toMatchObject({ below: true, size: "11px", frame: "0px" });
    for (const row of geometry) expect(row.centred).toBeLessThan(1.5);
    expect(errors).toEqual([]);
  });

  it("takes the keys from the settings: the toggle key a site sets, and the tool keys of ADD_TOOLS", async () => {
    const { page } = await open({ mount: { toggleKey: "Ctrl+." }, platform: "MacIntel" });
    expect(await toggleTip(page)).toEqual(["launcher=⌃."]);
    const win = await open({ mount: { toggleKey: "Ctrl+." }, platform: "Win32" });
    expect(await toggleTip(win.page)).toEqual(["launcher=Ctrl+."]);
    // No toggle key: no tip under the +.
    const none = await open({ mount: { toggleKey: false } });
    expect(await toggleTip(none.page)).toEqual([]);
    await startAdding(none.page);
    expect(await shown(none.page)).toContain("select=V");
    // The tool letters are the ones `aria-keyshortcuts` says.
    const pairs = await none.page.evaluate(() =>
      Array.from(document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll<HTMLElement>(".dock .tool, .dock .swatch")).map((button) => [button.querySelector(".key")!.textContent, button.getAttribute("aria-keyshortcuts")]),
    );
    for (const [text, keys] of pairs) expect(text!.toUpperCase()).toBe(keys);
  });

  it("hides the tips from a screen reader, keeps aria-keyshortcuts, and names the control only in the tooltip", async () => {
    const { page } = await open();
    await startAdding(page);
    const rows = await page.evaluate(() =>
      Array.from(document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")).map((button) => ({
        hidden: Array.from(button.querySelectorAll(".key")).every((key) => key.getAttribute("aria-hidden") === "true"),
        title: button.title,
        name: button.getAttribute("aria-label") ?? button.textContent,
        keys: button.getAttribute("aria-keyshortcuts"),
      })),
    );
    for (const row of rows) {
      expect(row.hidden).toBe(true);
      expect(row.keys, row.name!).not.toBeNull();
      // The tooltip names the control, and repeats no key that is written under it.
      expect(row.title).not.toMatch(/\((?:[A-Z0-9]|Esc|⌘Z|⇧⌘Z)\)$/);
    }
    // The accessible name of Done is "Done", not "Doneesc".
    expect(await page.getByRole("button", { name: "Done", exact: true }).count()).toBe(1);
    expect(await page.locator('.dock [data-tool="freehand"]').getAttribute("title")).toBe("Pen");
  });

  it("puts undo and redo keys under the icons of the adding bar only, and only where they fit; elsewhere they stay in the tooltip", async () => {
    const mac = await open({ platform: "MacIntel" });
    // At rest the keys work only with the focus inside the overlay: the tip is in the tooltip, not under the icon.
    expect(await mac.page.locator(".dock .undo").first().getAttribute("title")).toBe("Undo (⌘Z)");
    expect(await mac.page.locator(".dock .redo").first().getAttribute("title")).toBe("Redo (⇧⌘Z)");
    expect(await shown(mac.page)).toEqual(["launcher=⌥⇧D"]);
    await startAdding(mac.page);
    expect(await mac.page.locator(".dock .group:not([hidden]) .undo").getAttribute("title")).toBe("Undo");
    expect((await shown(mac.page)).filter((row) => /^(undo|redo)=/.test(row))).toEqual(["undo=⌘Z", "redo=⇧⌘Z"]);
    const win = await open({ platform: "Win32" });
    await startAdding(win.page);
    expect((await shown(win.page)).filter((row) => /^(undo|redo)=/.test(row))).toEqual([]);
    expect(await win.page.locator(".dock .group:not([hidden]) .undo").getAttribute("title")).toBe("Undo (Ctrl+Z)");
    expect(await win.page.locator(".dock .group:not([hidden]) .redo").getAttribute("title")).toBe("Redo (Ctrl+Shift+Z)");
    // The button keeps its width either way.
    const widths = await win.page.evaluate(() => Array.from(document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) .undo, .dock .group:not([hidden]) .tool")).map((button) => button.getBoundingClientRect().width));
    expect(new Set(widths).size).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    it(`has at least 4.5:1 contrast for every letter, the active one's included, in ${scheme}`, async () => {
      const { page } = await open({ scheme });
      await startAdding(page);
      await save(page, `adding-${scheme}`);
      const colours = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const background = getComputedStyle(root.querySelector(".dock")!).backgroundColor;
        const keys = Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) .key")).filter((key) => !key.hidden);
        return {
          background,
          rows: keys.map((key) => ({ text: key.textContent, color: getComputedStyle(key).color, pressed: key.closest("button")!.getAttribute("aria-pressed") === "true", font: getComputedStyle(key).fontWeight })),
        };
      });
      expect(colours.rows.length).toBe(14);
      for (const row of colours.rows) expect(contrast(row.color, colours.background), `${row.text} in ${scheme}`).toBeGreaterThanOrEqual(4.5);
      // The active tool's and colour's are in the accent, and the others are quieter than the text.
      const accent = colours.rows.filter((row) => row.pressed).map((row) => row.text);
      expect(accent).toEqual(["P", "1"]);
      const quiet = colours.rows.find((row) => row.text === "V")!;
      expect(colours.rows.find((row) => row.text === "P")!.color).not.toBe(quiet.color);
      // The digits are lighter than the letters.
      expect(Number(colours.rows.find((row) => row.text === "3")!.font)).toBeLessThan(Number(quiet.font));
      // The idle bar's letter too.
      await page.keyboard.press("Escape");
      await page.waitForSelector(".dock .launcher .key:not([hidden])");
      const idle = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        return [getComputedStyle(root.querySelector(".launcher .key")!).color, getComputedStyle(root.querySelector(".dock")!).backgroundColor];
      });
      expect(contrast(idle[0]!, idle[1]!)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("shows no tips and centres the icons again with the shortcuts off, at the same bar height; the line above names Esc then", async () => {
    const on = await open();
    const onIdle = await dockBox(on.page);
    await startAdding(on.page);
    const onAdding = await dockBox(on.page);
    expect(await on.page.locator(".tip").textContent()).toMatch(/^Draw around what should change · hold (⌘|Ctrl) to select$/);

    // The person's own switch (in the menu while idle).
    const off = await open({ keysOff: true });
    expect(await shown(off.page)).toEqual([]);
    const offIdle = await dockBox(off.page);
    expect(offIdle.height).toBe(onIdle.height);
    await startAdding(off.page);
    expect(await shown(off.page)).toEqual([]);
    const offAdding = await dockBox(off.page);
    expect(offAdding.height).toBe(onAdding.height);
    expect(await off.page.locator(".tip").textContent()).toBe("Draw around what should change · Esc to finish");
    await save(off.page, "adding-keys-off");
    // The icons are centred in the bar again (a 36 px button, centred), and nothing has a key attribute.
    const centre = await off.page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const [dock, tool] = [root.querySelector(".dock")!.getBoundingClientRect(), root.querySelector(".tool")!.getBoundingClientRect()];
      return { offset: Math.abs(tool.top + tool.height / 2 - (dock.top + dock.height / 2)), height: tool.height, keys: root.querySelectorAll(".dock button[aria-keyshortcuts]").length };
    });
    expect(centre.offset).toBeLessThan(1);
    expect(centre.height).toBe(36);
    expect(centre.keys).toBe(0);

    // The site's own `keys: false`.
    const site = await open({ mount: { keys: false } });
    expect(await shown(site.page)).toEqual([]);
    // (A site that has no shortcuts keeps no room for their tips: the bar is 44 px high, not the 56 of the tips' room.
    // The person's own switch keeps the height, as it can be flipped live.)
    expect((await dockBox(site.page)).height).toBe(44);

    // Flipping the person's switch in the menu moves nothing, and the tips come and go.
    await on.page.keyboard.press("Escape");
    await on.page.waitForSelector(".dock .more");
    const before = await dockBox(on.page);
    await on.page.locator(".dock .more").click();
    await on.page.locator(".menu .keys-switch").click();
    expect(await shown(on.page)).toEqual([]);
    expect((await dockBox(on.page)).height).toBe(before.height);
    await on.page.locator(".menu .keys-switch").click();
    expect(await toggleTip(on.page)).toEqual(["launcher=⌥⇧D"]);
    expect((await dockBox(on.page)).height).toBe(before.height);
  });

  /** What the tooltips of the bar's buttons say, by button. */
  const titles = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const title = (selector: string) => root.querySelector<HTMLElement>(`.dock ${selector}`)!.title;
      return {
        launcher: root.querySelector<HTMLElement>(".dock .launcher")?.title,
        select: title('[data-tool="select"]'),
        box: title('[data-tool="rect"]'),
        pen: title('[data-tool="freehand"]'),
        yellow: root.querySelector<HTMLElement>('.dock [data-color]')?.title,
        done: root.querySelector<HTMLElement>(".dock .done")?.title,
        undo: root.querySelector<HTMLElement>(".dock .adding .undo")?.title,
        redo: root.querySelector<HTMLElement>(".dock .adding .redo")?.title,
      };
    });

  it("hides the captions with the menu's Show shortcut keys, names the keys in the tooltips and the line above instead, and keeps the bar's height", async () => {
    const on = await open();
    const onIdle = await dockBox(on.page);
    await startAdding(on.page);
    const onAdding = await dockBox(on.page);
    expect((await shown(on.page)).length).toBeGreaterThan(10);

    // Stored off: no caption in either bar, the same heights, the keys still announced, and named in the tooltips.
    const off = await open({ tipsOff: true });
    expect(await shown(off.page)).toEqual([]);
    expect((await dockBox(off.page)).height).toBe(onIdle.height);
    expect(await off.page.locator(".launcher").getAttribute("title")).toBe("Add note (⌥⇧D)");
    expect(await off.page.locator(".launcher").getAttribute("aria-keyshortcuts")).toBe("Alt+Shift+D");
    await startAdding(off.page);
    expect(await shown(off.page)).toEqual([]);
    expect((await dockBox(off.page)).height).toBe(onAdding.height);
    expect(await titles(off.page)).toMatchObject({
      select: "Select (V, hold ⌘)",
      box: "Box (B)",
      pen: "Pen (P)",
      yellow: expect.stringMatching(/\(1\)$/),
      done: "Done (Esc)",
      undo: "Undo (⌘Z)",
      redo: "Redo (⇧⌘Z)",
    });
    expect(await off.page.locator('.dock [data-tool="rect"]').getAttribute("aria-keyshortcuts")).toBe("B");
    expect(await off.page.locator(".dock .done").getAttribute("aria-keyshortcuts")).toBe("Escape");
    expect(await off.page.locator(".tip").textContent()).toMatch(/^Draw around what should change · hold (⌘|Ctrl) to select · Esc to finish$/);
    // The icons stay centred in the 56 px bar, as with the shortcuts off.
    const centre = await off.page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const [dock, tool] = [root.querySelector(".dock")!.getBoundingClientRect(), root.querySelector(".tool")!.getBoundingClientRect()];
      return { offset: Math.abs(tool.top + tool.height / 2 - (dock.top + dock.height / 2)), height: tool.height };
    });
    expect(centre.offset).toBeLessThan(1);
    expect(centre.height).toBe(36);
    // The keys still work with the captions hidden.
    await off.page.keyboard.press("b");
    expect(await off.page.locator('.dock [data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");

    // The note box's own footer is not the dock's: "esc to close" stays.
    const box = (await off.page.locator("h1").boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await off.page.keyboard.press("p");
    await off.page.mouse.move(cx + box.width / 2 + 12, cy);
    await off.page.mouse.down();
    for (let i = 1; i <= 40; i++) await off.page.mouse.move(cx + (box.width / 2 + 12) * Math.cos((i / 40) * Math.PI * 2), cy + (box.height / 2 + 12) * Math.sin((i / 40) * Math.PI * 2));
    await off.page.mouse.up();
    await off.page.waitForSelector(".comment");
    expect(await off.page.locator(".comment").textContent()).toContain("esc to close");

    // Flipped live from the menu (idle): the captions and the names come and go, nothing moves, and the choice is stored.
    await on.page.keyboard.press("Escape");
    await on.page.waitForSelector(".dock .more");
    const before = await dockBox(on.page);
    await on.page.locator(".dock .more").click();
    const item = on.page.locator(".menu .tips-switch");
    expect(await item.textContent()).toContain("Show shortcut keys");
    expect(await item.getAttribute("role")).toBe("menuitemcheckbox");
    expect(await item.getAttribute("aria-checked")).toBe("true");
    expect(await item.getAttribute("aria-disabled")).toBeNull();
    // (Right under "Keyboard shortcuts".)
    expect(await on.page.evaluate(() => Array.from(document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".menu .item")).map((node) => node.classList[2]).slice(-3))).toEqual(["keys-switch", "tips-switch", "dark-switch"]);
    await item.click();
    expect(await item.getAttribute("aria-checked")).toBe("false");
    expect(await shown(on.page)).toEqual([]);
    expect(await on.page.locator(".launcher").getAttribute("title")).toBe("Add note (⌥⇧D)");
    expect((await dockBox(on.page)).height).toBe(before.height);
    expect(await on.page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings")!).tips)).toBe(false);
    expect(await on.page.locator(".sr[role=status]").textContent()).toBe("Shortcut keys hidden");
    await item.click();
    expect(await item.getAttribute("aria-checked")).toBe("true");
    expect(await toggleTip(on.page)).toEqual(["launcher=⌥⇧D"]);
    expect(await on.page.locator(".launcher").getAttribute("title")).toBe("Add note");
    expect((await dockBox(on.page)).height).toBe(before.height);
    expect(await on.page.locator(".sr[role=status]").textContent()).toBe("Shortcut keys shown");
  });

  it("greys out Show shortcut keys, with a note, while the shortcuts are off: the person's switch, the site's option, and live", async () => {
    // Stored off.
    const stored = await open({ keysOff: true });
    await stored.page.locator(".dock .more").click();
    const item = stored.page.locator(".menu .tips-switch");
    expect(await item.getAttribute("aria-disabled")).toBe("true");
    expect(await item.textContent()).toContain("Needs keyboard shortcuts");
    await item.click({ force: true });
    expect(await item.getAttribute("aria-checked")).toBe("true");
    expect(await stored.page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings")!).tips)).toBeUndefined();

    // The site's `keys: false`.
    const site = await open({ mount: { keys: false } });
    await site.page.locator(".dock .more").click();
    expect(await site.page.locator(".menu .tips-switch").getAttribute("aria-disabled")).toBe("true");
    expect(await site.page.locator(".menu .tips-switch").textContent()).toContain("Turned off by this site");

    // Live: the shortcuts switch greys it, and turning them on again brings it back, with the choice kept (off).
    const live = await open({ tipsOff: true });
    await live.page.locator(".dock .more").click();
    const [keys, tips] = [live.page.locator(".menu .keys-switch"), live.page.locator(".menu .tips-switch")];
    expect(await tips.getAttribute("aria-disabled")).toBeNull();
    await keys.click();
    expect(await tips.getAttribute("aria-disabled")).toBe("true");
    expect(await tips.textContent()).toContain("Needs keyboard shortcuts");
    expect(await tips.getAttribute("aria-checked")).toBe("false");
    await keys.click();
    expect(await tips.getAttribute("aria-disabled")).toBeNull();
    expect(await tips.textContent()).not.toContain("Needs keyboard shortcuts");
    expect(await shown(live.page)).toEqual([]);
    expect(await live.page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings")!).tips)).toBe(false);
  });

  it("keeps every shortcut working with the captions hidden: the toggle key, the tool and colour keys, undo and Esc", async () => {
    const { page, errors } = await open({ tipsOff: true });
    const state = () => page.evaluate(() => (window as unknown as W).overlay!.state);
    await page.keyboard.press("Alt+Shift+D");
    await expect.poll(state).toBe("drawing");
    await page.keyboard.press("o");
    expect(await page.locator('.dock [data-tool="ellipse"]').getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("3");
    expect(await page.locator('.dock [data-color]').nth(2).getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("v");
    expect(await page.locator('.dock [data-tool="select"]').getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("Escape");
    await expect.poll(state).toBe("idle");
    // Only the person's "Keyboard shortcuts" switch turns them off.
    const off = await open({ tipsOff: true, keysOff: true });
    await off.page.keyboard.press("Alt+Shift+D");
    expect(await off.page.evaluate(() => (window as unknown as W).overlay!.state)).toBe("idle");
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

  it("shows no tips on a touch-only device, and the line above does not name Esc", async () => {
    const { page } = await open({ touch: true, width: 390, height: 800 });
    expect(await shown(page)).toEqual([]);
    // (A phone-width bar sizes itself: 36 px buttons and the padding, 46 px.)
    expect((await dockBox(page)).height).toBeLessThanOrEqual(46);
    await startAdding(page);
    expect(await shown(page)).toEqual([]);
    expect(await page.locator(".tip").textContent()).toBe("Draw around what should change");
    await save(page, "adding-touch-390");
  });

  it("fits at 375 px: the idle bar with a long toggle key, and the adding bar with Done reachable", async () => {
    const { page, errors } = await open({ width: 375, height: 700, platform: "Win32", mount: { toggleKey: "Ctrl+Alt+Shift+D" } });
    const idle = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const [dock, key] = [root.querySelector(".dock")!.getBoundingClientRect(), root.querySelector(".launcher .key")!.getBoundingClientRect()];
      return { dock: { left: dock.left, right: dock.right, top: dock.top, bottom: dock.bottom }, key: { left: key.left, right: key.right, bottom: key.bottom }, text: root.querySelector(".launcher .key")!.textContent };
    });
    expect(idle.text).toBe("Ctrl+Alt+Shift+D");
    expect(idle.dock.left).toBeGreaterThanOrEqual(8);
    expect(idle.dock.right).toBeLessThanOrEqual(375 - 8);
    // The long tip runs on under the bar's next buttons and stays inside the bar.
    expect(idle.key.left).toBeGreaterThanOrEqual(idle.dock.left);
    expect(idle.key.right).toBeLessThanOrEqual(idle.dock.right);
    expect(idle.key.bottom).toBeLessThanOrEqual(idle.dock.bottom);
    await save(page, "idle-long-key-375");

    await startAdding(page);
    const adding = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const dock = root.querySelector(".dock")!.getBoundingClientRect();
      const inside = Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) button")).map((button) => {
        const r = button.getBoundingClientRect();
        return r.left >= dock.left && r.right <= dock.right && r.top >= dock.top && r.bottom <= dock.bottom;
      });
      const keys = Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) .key")).filter((key) => !key.hidden).map((key) => key.getBoundingClientRect().bottom <= dock.bottom);
      return { dock: { left: dock.left, right: dock.right, bottom: dock.bottom }, inside: inside.every(Boolean), keys: keys.every(Boolean), scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    expect(adding.dock.left).toBeGreaterThanOrEqual(8);
    expect(adding.dock.right).toBeLessThanOrEqual(375 - 8);
    expect(adding.dock.bottom).toBeLessThanOrEqual(700 - 8);
    expect(adding.inside).toBe(true);
    expect(adding.keys).toBe(true);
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
    expect(wide.tipOverlaps).toBe(false);
    await page.setViewportSize({ width: 375, height: 600 });
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getBoundingClientRect().height > 70);
    const narrow = await layout(page);
    expect(narrow.rows).toBeGreaterThan(1);
    // (The layout changes with the media query, a frame before the resize event moves the line: poll.)
    await expect.poll(async () => (await layout(page)).tipOverlaps).toBe(false);
    expect(narrow.right).toBeLessThanOrEqual(375 - 8);
    // Wider again: one row, nothing covered.
    await page.setViewportSize({ width: 800, height: 600 });
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".dock")!.getBoundingClientRect().height < 70);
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

  it("keeps the bar's height when the shortcuts switch is flipped, at a narrow width too", async () => {
    const on = await open({ width: 375, height: 700 });
    const off = await open({ width: 375, height: 700, keysOff: true });
    const idle = [(await layout(on.page)).height, (await layout(off.page)).height];
    expect(idle[0]).toBe(idle[1]);
    await startAdding(on.page);
    await startAdding(off.page);
    // (The bar grows into the adding one in 200 ms, and its width is the animation's until then.)
    await on.page.waitForTimeout(400);
    const adding = [await layout(on.page), await layout(off.page)];
    expect(adding[0]!.height).toBe(adding[1]!.height);
    expect(adding[0]!.tipOverlaps).toBe(false);
    expect(adding[1]!.tipOverlaps).toBe(false);
    // Flipped live, from the idle bar's menu.
    await on.page.keyboard.press("Escape");
    await on.page.waitForSelector(".dock .more");
    const before = await layout(on.page);
    await on.page.locator(".dock .more").click();
    await on.page.locator(".menu .keys-switch").click();
    expect(await shown(on.page)).toEqual([]);
    expect((await layout(on.page)).height).toBe(before.height);
    await on.page.locator(".menu .keys-switch").click();
    expect((await layout(on.page)).height).toBe(before.height);
  });

  it("does not draw a long toggle key over another control's tip on a Mac, in either bar", async () => {
    const { page } = await open({ width: 700, height: 500, platform: "MacIntel", mount: { toggleKey: "Ctrl+Alt+Shift+Meta+D" } });
    expect(await toggleTip(page)).toEqual(["launcher=⌃⌥⇧⌘D"]);
    // Idle: that tip is the only one in the bar.
    expect(await shown(page)).toEqual(["launcher=⌃⌥⇧⌘D"]);
    const rect = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const [dock, key] = [root.querySelector(".dock")!.getBoundingClientRect(), root.querySelector(".launcher .key")!.getBoundingClientRect()];
      return key.left >= dock.left && key.right <= dock.right && key.bottom <= dock.bottom;
    });
    expect(rect).toBe(true);
    await startAdding(page);
    // Adding: the launcher is not there; the tips do not meet.
    const overlap = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const boxes = Array.from(root.querySelectorAll<HTMLElement>(".dock .group:not([hidden]) .key")).filter((key) => !key.hidden).map((key) => key.getBoundingClientRect());
      return boxes.some((a, at) => boxes.some((b, other) => other > at && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
    });
    expect(overlap).toBe(false);
  });

  it("stays on screen in every corner, at rest and after a drag, with the tips on", async () => {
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
    // A drag to the very bottom right corner (past the edge): clamped, the bottom tips still on screen.
    const { page } = await open({ width: 700, height: 500 });
    await startAdding(page);
    const grip = (await page.locator(".dock .grip").boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(690, 495, { steps: 8 });
    await page.mouse.move(2000, 2000, { steps: 3 });
    await page.mouse.up();
    const box = await dockBox(page);
    expect(box.right).toBeLessThanOrEqual(700);
    expect(box.bottom).toBeLessThanOrEqual(500);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(await shown(page)).toContain("done=esc");
  });
});
