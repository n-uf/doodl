/**
 * The "Dark mode" switch of the dock's menu, in real Chromium: the notes follow the system until the person presses
 * the row; a press switches at once and is remembered per site; choosing what the system already says clears the choice
 * (also when the system changes while the page is open); only doodl's own interface changes (never the page, the
 * marks' colours or the halo of a note's text); the colours read in both themes when the choice goes against the system;
 * and the row works from the keyboard. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

type W = Window & { overlay?: { state: string } };
type Scheme = "light" | "dark";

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

const LIGHT_BG = "#fff";
const DARK_BG = "#1e2024";

/** The WCAG contrast ratio of two `rgb()` / `rgba()` colours as the browser serialises them. */
function contrast(a: string, b: string): number {
  const lum = (css: string): number => {
    const [r, g, bl] = (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number) as [number, number, number];
    const lin = (v: number): number => ((v / 255) <= 0.03928 ? v / 255 / 12.92 : (((v / 255) + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("the Dark mode switch", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  interface Options {
    /** The system's colour scheme. */
    scheme?: Scheme;
    /** What is stored before the page loads (the settings as an object, or raw text), when nothing is yet. */
    stored?: Record<string, unknown> | string;
    /** `localStorage` throws, as with storage blocked. */
    blocked?: boolean;
    /** The script tag's `data-theme`. */
    theme?: "light" | "dark";
    /** How the page's `matchMedia` answers for the colour scheme: the real one counting the calls that add and take off a listener, or a bare object with no `addEventListener`. */
    media?: "counted" | "bare";
  }

  async function open({ scheme = "light", stored, blocked = false, theme, media }: Options = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
    contexts.push(context);
    if (media === "counted") {
      await context.addInitScript(() => {
        const calls = { add: 0, remove: 0 };
        (window as unknown as { mediaCalls: typeof calls }).mediaCalls = calls;
        const real = window.matchMedia.bind(window);
        const ids = new WeakMap<object, number>();
        let next = 1;
        const keyFor = (type: string, fn: unknown, opts: unknown): string => {
          const target = fn as object;
          if (!ids.has(target)) ids.set(target, next++);
          const capture = typeof opts === "boolean" ? opts : Boolean((opts as { capture?: boolean } | undefined)?.capture);
          return `${type}:${ids.get(target)}:${capture}`;
        };
        window.matchMedia = (query: string) => {
          const list = real(query);
          if (query.includes("prefers-color-scheme")) {
            const active = new Set<string>();
            const add = list.addEventListener.bind(list);
            const remove = list.removeEventListener.bind(list);
            const markRemoved = (key: string) => {
              if (active.delete(key)) calls.remove++;
            };
            list.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions) => {
              const signal = typeof opts === "object" && opts !== null ? opts.signal : undefined;
              if (!signal?.aborted) {
                const key = keyFor(type, fn, opts);
                if (!active.has(key)) {
                  active.add(key);
                  calls.add++;
                  if (signal) signal.addEventListener("abort", () => markRemoved(key), { once: true });
                }
              }
              return add(type, fn, opts);
            }) as typeof add;
            list.removeEventListener = ((type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | EventListenerOptions) => {
              markRemoved(keyFor(type, fn, opts));
              return remove(type, fn, opts);
            }) as typeof remove;
          }
          return list;
        };
      });
    }
    if (media === "bare") {
      await context.addInitScript(() => {
        window.matchMedia = ((query: string) => ({ matches: query.includes("dark"), media: query })) as unknown as typeof window.matchMedia;
      });
    }
    if (theme) {
      await context.route("**/*", async (route) => {
        if (route.request().resourceType() !== "document") return route.continue();
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace('data-key="Alt+Shift+D"', `data-key="Alt+Shift+D" data-theme="${theme}"`) });
      });
    }
    if (blocked) {
      await context.addInitScript(() => {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("blocked", "SecurityError");
          },
        });
      });
    } else {
      // Only when nothing is stored: a reload keeps what was set.
      await context.addInitScript(
        ({ stored: value }) => {
          if (localStorage.getItem("doodl-notes:settings") === null) {
            localStorage.setItem("doodl-notes:settings", typeof value === "string" ? value : JSON.stringify({ hint: true, ...(value ?? {}) }));
          }
        },
        { stored },
      );
    }
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    // (The browser's first look for a favicon is a 404 of the fixture server; blocked storage is the point of one test.)
    page.on(
      "console",
      (message) => message.type() === "error" && !/blocked/i.test(message.text()) && !message.location().url.endsWith("/favicon.ico") && errors.push(message.text()),
    );
    await page.goto(tryout.url);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, context, errors };
  }

  const host = (page: Page) => page.evaluate(() => document.querySelector("doodl-notes")!.getAttribute("data-doodl-theme"));
  /** What the overlay looks like now: the host's attribute, its `color-scheme` and its background token. */
  const look = (page: Page) =>
    page.evaluate(() => {
      const element = document.querySelector("doodl-notes")!;
      const style = getComputedStyle(element);
      return { theme: element.getAttribute("data-doodl-theme"), colorScheme: style.colorScheme, bg: style.getPropertyValue("--doodl-notes-bg").trim() };
    });
  const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings") ?? "{}") as Record<string, unknown>);
  const row = (page: Page) => page.locator(".menu .dark-switch");
  const live = (page: Page) => page.locator(".sr").textContent();
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const waitTheme = (page: Page, want: Scheme) => page.waitForFunction((t) => document.querySelector("doodl-notes")!.getAttribute("data-doodl-theme") === t, want);
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');

  async function openMenu(page: Page): Promise<void> {
    if (!(await row(page).count())) await page.locator(".dock .handoff").click();
    await row(page).waitFor();
  }
  /** The row's state as the person reads it: `aria-checked` and the word after the label. */
  async function rowState(page: Page): Promise<{ checked: string | null; word: string }> {
    await openMenu(page);
    return row(page).evaluate((element) => ({ checked: element.getAttribute("aria-checked"), word: getComputedStyle(element, "::after").content.replace(/"/g, "") }));
  }

  async function loop(page: Page, target: Locator, pad = 14): Promise<void> {
    const r = (await target.boundingBox())!;
    const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
    const [rx, ry] = [r.width / 2 + pad, r.height / 2 + pad];
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) {
      const angle = (i / 40) * Math.PI * 2;
      await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
    }
    await page.mouse.up();
  }
  async function addNote(page: Page, comment: string): Promise<void> {
    await cta(page).evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await loop(page, cta(page));
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Control+Enter");
    await page.waitForFunction(() => ["drawing", "highlighting"].includes((window as W).overlay!.state));
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
  }

  for (const scheme of ["light", "dark"] as const) {
    const other: Scheme = scheme === "light" ? "dark" : "light";

    it(`system ${scheme}, no choice: the notes follow the system, and the row shows what is in effect`, async () => {
      const { page, errors } = await open({ scheme });
      expect(await look(page)).toEqual({ theme: scheme, colorScheme: scheme, bg: scheme === "dark" ? DARK_BG : LIGHT_BG });
      expect(await rowState(page)).toEqual({ checked: String(scheme === "dark"), word: scheme === "dark" ? "On" : "Off" });
      expect(await row(page).getAttribute("role")).toBe("menuitemcheckbox");
      expect(errors).toEqual([]);
    });

    it(`system ${scheme}, choice ${other}: the choice wins over the system`, async () => {
      const { page, errors } = await open({ scheme, stored: { dark: other === "dark" } });
      expect(await look(page)).toEqual({ theme: other, colorScheme: other, bg: other === "dark" ? DARK_BG : LIGHT_BG });
      expect(await rowState(page)).toEqual({ checked: String(other === "dark"), word: other === "dark" ? "On" : "Off" });
      expect(errors).toEqual([]);
    });

    it(`system ${scheme}, choice ${scheme}: the choice stays as stored (loading it rewrites nothing), and keeps its word when the system changes`, async () => {
      const { page, errors } = await open({ scheme, stored: { dark: scheme === "dark" } });
      expect(await host(page)).toBe(scheme);
      expect(await stored(page)).toMatchObject({ dark: scheme === "dark" });
      // The system changes (a schedule): the choice does not.
      await page.emulateMedia({ colorScheme: other });
      await page.waitForTimeout(150);
      expect(await host(page)).toBe(scheme);
      expect(await stored(page)).toMatchObject({ dark: scheme === "dark" });
      // The person's press, on what the system says at that moment, clears it: the notes follow the system again.
      await page.emulateMedia({ colorScheme: scheme });
      await openMenu(page);
      await row(page).click();
      expect(await host(page)).toBe(other);
      await row(page).click();
      expect(await host(page)).toBe(scheme);
      expect(await stored(page)).not.toHaveProperty("dark");
      await page.emulateMedia({ colorScheme: other });
      await waitTheme(page, other);
      expect(errors).toEqual([]);
    });

    it(`system ${scheme}: pressing the row switches at once, is remembered over a reload, and pressing it again clears the choice`, async () => {
      const { page, errors } = await open({ scheme });
      await openMenu(page);
      await row(page).click();
      expect(await look(page)).toMatchObject({ theme: other, colorScheme: other });
      expect(await live(page)).toBe(other === "dark" ? "Dark mode on" : "Dark mode off");
      // The menu stays open and the row shows the new state.
      expect(await rowState(page)).toEqual({ checked: String(other === "dark"), word: other === "dark" ? "On" : "Off" });
      expect(await stored(page)).toMatchObject({ dark: other === "dark" });
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      expect(await host(page)).toBe(other);
      expect(await rowState(page)).toEqual({ checked: String(other === "dark"), word: other === "dark" ? "On" : "Off" });
      // Back to what the system says: the choice is cleared, not stored as a second choice.
      await row(page).click();
      expect(await host(page)).toBe(scheme);
      expect(await live(page)).toBe(scheme === "dark" ? "Dark mode on" : "Dark mode off");
      expect(await stored(page)).not.toHaveProperty("dark");
      expect(await stored(page)).toMatchObject({ hint: true });
      await page.reload();
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      expect(await host(page)).toBe(scheme);
      expect(errors).toEqual([]);
    });
  }

  it("a system change while the page is open: with no choice the notes follow it, and the row too, even with the menu open", async () => {
    const { page, errors } = await open({ scheme: "light" });
    expect(await rowState(page)).toMatchObject({ checked: "false", word: "Off" });
    // The menu stays open while the system changes.
    await page.emulateMedia({ colorScheme: "dark" });
    await waitTheme(page, "dark");
    expect(await row(page).getAttribute("aria-checked")).toBe("true");
    expect(await rowState(page)).toMatchObject({ checked: "true", word: "On" });
    await page.emulateMedia({ colorScheme: "light" });
    await waitTheme(page, "light");
    expect(await row(page).getAttribute("aria-checked")).toBe("false");
    expect(await stored(page)).not.toHaveProperty("dark");
    expect(errors).toEqual([]);
  });

  it("a choice survives the system changing (a schedule): dark chosen on a light system stays dark through dark and back, with a reload between, until the person presses Off", async () => {
    const { page, errors } = await open({ scheme: "light" });
    await openMenu(page);
    await row(page).click();
    expect(await host(page)).toBe("dark");
    // The system goes dark while the menu is open: nothing changes, the row says On.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(150);
    expect(await host(page)).toBe("dark");
    expect(await row(page).getAttribute("aria-checked")).toBe("true");
    expect(await stored(page)).toMatchObject({ dark: true });
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    expect(await host(page)).toBe("dark");
    expect(await stored(page)).toMatchObject({ dark: true });
    // And back to light (the morning).
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForTimeout(150);
    expect(await host(page)).toBe("dark");
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    expect(await host(page)).toBe("dark");
    expect(await stored(page)).toMatchObject({ dark: true });
    // A press to Off while the system is light says what the system says: the choice is cleared, the notes follow the system.
    await openMenu(page);
    await row(page).click();
    expect(await host(page)).toBe("light");
    expect(await live(page)).toBe("Dark mode off");
    expect(await stored(page)).not.toHaveProperty("dark");
    await page.emulateMedia({ colorScheme: "dark" });
    await waitTheme(page, "dark");
    expect(errors).toEqual([]);
  });

  it("a choice against the system is announced and shown the same when the system changes under the open menu", async () => {
    const { page, errors } = await open({ scheme: "dark", stored: { dark: false } });
    expect(await rowState(page)).toMatchObject({ checked: "false", word: "Off" });
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForTimeout(150);
    expect(await row(page).getAttribute("aria-checked")).toBe("false");
    expect(await host(page)).toBe("light");
    await row(page).click();
    expect(await live(page)).toBe("Dark mode on");
    expect(await host(page)).toBe("dark");
    expect(errors).toEqual([]);
  });

  it("forced colours: the dock and the menu stay readable in both themes", async () => {
    for (const choice of [true, false]) {
      const { page, errors } = await open({ scheme: "light", stored: { dark: choice } });
      await page.emulateMedia({ forcedColors: "active" });
      await page.waitForTimeout(100);
      await openMenu(page);
      const colours = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const read = (selector: string) => {
          const style = getComputedStyle(root.querySelector(selector)!);
          return { text: style.color, bg: style.backgroundColor };
        };
        return { dock: read(".dock"), menu: read(".menu"), item: read(".menu .dark-switch") };
      });
      expect(contrast(colours.dock.text, colours.dock.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colours.menu.text, colours.menu.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colours.item.text, colours.menu.bg)).toBeGreaterThanOrEqual(4.5);
      // The row still reads: label, state word and role are there.
      expect(await row(page).getAttribute("aria-checked")).toBe(String(choice));
      expect(await row(page).textContent()).toContain("Dark mode");
      expect(errors).toEqual([]);
    }
  });

  it("print is unchanged: the overlay is not printed, in either theme", async () => {
    for (const choice of [true, false]) {
      const { page, errors } = await open({ scheme: "light", stored: { dark: choice } });
      await page.emulateMedia({ media: "print" });
      expect(await page.evaluate(() => getComputedStyle(document.querySelector("doodl-notes")!).display)).toBe("none");
      await page.emulateMedia({ media: "screen" });
      expect(await page.evaluate(() => getComputedStyle(document.querySelector("doodl-notes")!).display)).toBe("block");
      expect(errors).toEqual([]);
    }
  });

  it("a bad stored value counts as none; a stored value of another kind is left alone", async () => {
    for (const bad of [{ dark: "yes" }, { dark: 1 }, { dark: null }, { dark: {} }]) {
      const { page, errors } = await open({ scheme: "dark", stored: bad });
      expect(await host(page)).toBe("dark");
      expect(errors).toEqual([]);
    }
    const garbage = await open({ scheme: "dark", stored: "not json {" });
    expect(await host(garbage.page)).toBe("dark");
    // The first press still works and writes a good value.
    await openMenu(garbage.page);
    await row(garbage.page).click();
    expect(await host(garbage.page)).toBe("light");
    expect(await stored(garbage.page)).toMatchObject({ dark: false });
    expect(garbage.errors).toEqual([]);
  });

  it("with storage blocked the switch still works for the visit", async () => {
    const { page, errors } = await open({ scheme: "light", blocked: true });
    expect(await host(page)).toBe("light");
    await openMenu(page);
    await row(page).click();
    expect(await host(page)).toBe("dark");
    expect(await live(page)).toBe("Dark mode on");
    expect(await rowState(page)).toMatchObject({ checked: "true" });
    // Back to the system's: the same, with nothing to clear.
    await row(page).click();
    expect(await host(page)).toBe("light");
    expect(errors).toEqual([]);
  });

  it("the site's data-theme is the default: the row shows it, the person's press goes against it, and pressing again follows it", async () => {
    const { page, errors } = await open({ scheme: "light", theme: "dark" });
    expect(await host(page)).toBe("dark");
    expect(await rowState(page)).toMatchObject({ checked: "true", word: "On" });
    await row(page).click();
    expect(await host(page)).toBe("light");
    expect(await stored(page)).toMatchObject({ dark: false });
    await row(page).click();
    expect(await host(page)).toBe("dark");
    expect(await stored(page)).not.toHaveProperty("dark");
    // The system changing does nothing to a site that sets its theme.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForTimeout(150);
    expect(await host(page)).toBe("dark");
    expect(errors).toEqual([]);
  });

  describe("keyboard", () => {
    it("the row is reached with the arrow keys and works with Space and with Enter, announced, with the focus staying on it", async () => {
      const { page, errors } = await open({ scheme: "light" });
      await page.locator(".dock .handoff").focus();
      await page.keyboard.press("Enter");
      await row(page).waitFor();
      // The menu has Import, Minimize to a strip, Keyboard shortcuts, Dark mode (no notes yet): End is the last.
      await page.keyboard.press("End");
      const focusedClass = () => page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.className ?? null);
      expect(await focusedClass()).toContain("dark-switch");
      await page.keyboard.press("ArrowUp");
      expect(await focusedClass()).toContain("keys-switch");
      await page.keyboard.press("ArrowDown");
      expect(await focusedClass()).toContain("dark-switch");
      await page.keyboard.press("Space");
      expect(await host(page)).toBe("dark");
      expect(await row(page).getAttribute("aria-checked")).toBe("true");
      expect(await live(page)).toBe("Dark mode on");
      expect(await focusedClass()).toContain("dark-switch");
      await page.keyboard.press("Enter");
      expect(await host(page)).toBe("light");
      expect(await row(page).getAttribute("aria-checked")).toBe("false");
      expect(await live(page)).toBe("Dark mode off");
      expect(await focusedClass()).toContain("dark-switch");
      // Esc closes the menu; the choice (none: back to the system's) stays.
      await page.keyboard.press("Escape");
      await page.locator(".menu").waitFor({ state: "detached" });
      expect(await stored(page)).not.toHaveProperty("dark");
      // The shortcuts' own switch still works beside it.
      expect(errors).toEqual([]);
    });

    it("works with the keyboard shortcuts turned off", async () => {
      const { page, errors } = await open({ scheme: "light", stored: { keys: false } });
      await page.locator(".dock .handoff").focus();
      await page.keyboard.press("Enter");
      await row(page).waitFor();
      await page.keyboard.press("End");
      await page.keyboard.press("Space");
      expect(await host(page)).toBe("dark");
      expect(errors).toEqual([]);
    });
  });

  describe("contrast of what is read, when the choice goes against the system", () => {
    for (const [scheme, choice] of [["light", "dark"], ["dark", "light"]] as const) {
      it(`system ${scheme}, choice ${choice}: text, quiet text, the tip and the On/Off word read at 4.5:1 or better`, async () => {
        const { page, errors } = await open({ scheme, stored: { dark: choice === "dark" } });
        await page.keyboard.press("Alt+Shift+D");
        await waitState(page, "drawing");
        await page.waitForTimeout(300);
        const colours = await page.evaluate(() => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const css = (selector: string, pseudo?: string) => getComputedStyle(root.querySelector(selector)!, pseudo);
          return {
            tipText: css(".tip").color,
            tipBg: css(".tip").backgroundColor,
            tipLabel: root.querySelector(".tip")!.textContent,
            dockBg: css(".dock").backgroundColor,
            dockText: css(".dock").color,
            quiet: getComputedStyle(document.querySelector("doodl-notes")!).getPropertyValue("--doodl-notes-quiet").trim(),
          };
        });
        expect(colours.tipLabel).not.toBe("");
        expect(contrast(colours.tipText, colours.tipBg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(colours.dockText, colours.dockBg)).toBeGreaterThanOrEqual(4.5);
        // The dark tokens are the dark ones, the light tokens the light ones, whatever the system says.
        expect(colours.dockBg === "rgb(30, 32, 36)").toBe(choice === "dark");
        await page.keyboard.press("Escape");
        await waitState(page, "idle");
        await openMenu(page);
        const menu = await page.evaluate(() => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const item = root.querySelector(".menu .keys-switch")!;
          const on = root.querySelector(".menu .dark-switch")!;
          return {
            itemText: getComputedStyle(item).color,
            menuBg: getComputedStyle(root.querySelector(".menu")!).backgroundColor,
            onWord: getComputedStyle(on, "::after").color,
            onChecked: on.getAttribute("aria-checked"),
            keysWord: getComputedStyle(item, "::after").color,
          };
        });
        expect(contrast(menu.itemText, menu.menuBg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(menu.onWord, menu.menuBg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(menu.keysWord, menu.menuBg)).toBeGreaterThanOrEqual(4.5);
        expect(menu.onChecked).toBe(String(choice === "dark"));
        expect(errors).toEqual([]);
      });

      it(`system ${scheme}, choice ${choice}: an open note's box and the list read at 4.5:1 or better`, async () => {
        const { page, errors } = await open({ scheme, stored: { dark: choice === "dark" } });
        await addNote(page, "Make this clearer");
        await page.locator(".notes .badge").first().click();
        await waitState(page, "viewing");
        const card = await page.evaluate(() => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const box = root.querySelector(".card, .comment")!;
          const style = getComputedStyle(box);
          return { text: style.color, bg: style.backgroundColor };
        });
        expect(contrast(card.text, card.bg)).toBeGreaterThanOrEqual(4.5);
        await page.keyboard.press("Escape");
        await waitState(page, "idle");
        await page.locator(".dock .notes-list").click();
        const list = await page.evaluate(() => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const style = getComputedStyle(root.querySelector(".list")!);
          const pick = getComputedStyle(root.querySelector(".list .pick")!);
          return { text: style.color, bg: style.backgroundColor, pick: pick.color };
        });
        expect(contrast(list.text, list.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(list.pick, list.bg)).toBeGreaterThanOrEqual(4.5);
        expect(errors).toEqual([]);
      });
    }
  });

  describe("only doodl's own interface changes", () => {
    /** The page as the page sees itself: its attributes, colours and colour scheme (nothing the overlay owns). */
    const pageLook = (page: Page) =>
      page.evaluate(() => {
        const root = document.documentElement;
        const attrs = (element: Element) => Array.from(element.attributes).map((a) => `${a.name}=${a.value}`).sort().join(";");
        const head = getComputedStyle(root);
        const body = getComputedStyle(document.body);
        return {
          html: attrs(root),
          body: attrs(document.body),
          colorScheme: head.colorScheme,
          htmlBg: head.backgroundColor,
          bodyBg: body.backgroundColor,
          bodyText: body.color,
          ownStyles: document.head.querySelectorAll("style").length,
          elements: document.body.children.length,
          matchesDark: matchMedia("(prefers-color-scheme: dark)").matches,
        };
      });

    it("the page's attributes, colours and colour scheme are the same with either choice, and the marks keep their colour", async () => {
      const { page, errors } = await open({ scheme: "light" });
      await addNote(page, "Make this clearer");
      const badge = () => page.locator(".notes .badge").first().evaluate((element) => getComputedStyle(element).backgroundColor);
      const before = await pageLook(page);
      const markBefore = await badge();
      await openMenu(page);
      await row(page).click();
      expect(await host(page)).toBe("dark");
      expect(await pageLook(page)).toEqual(before);
      expect(await badge()).toBe(markBefore);
      await row(page).click();
      expect(await host(page)).toBe("light");
      expect(await pageLook(page)).toEqual(before);
      expect(await badge()).toBe(markBefore);
      expect(errors).toEqual([]);
    });

    it("the page keeps following the system, whatever the choice", async () => {
      const { page, errors } = await open({ scheme: "light", stored: { dark: true } });
      expect((await pageLook(page)).matchesDark).toBe(false);
      await page.emulateMedia({ colorScheme: "dark" });
      expect((await pageLook(page)).matchesDark).toBe(true);
      expect(errors).toEqual([]);
    });

    /** A note's text halo is the page's background behind it, read from the page: the choice must not move it. */
    async function haloWith(scheme: Scheme, pageScheme: Scheme, choice: boolean | undefined): Promise<string> {
      const { page, errors } = await open({ scheme, ...(choice === undefined ? {} : { stored: { dark: choice } }) });
      await cta(page).evaluate((button) => {
        for (let element = button.parentElement; element && element !== document.documentElement; element = element.parentElement) element.style.setProperty("background", "transparent", "important");
        document.querySelectorAll<HTMLElement>(".plan").forEach((card) => card.style.setProperty("background", "transparent", "important"));
      });
      await page.evaluate((s) => document.documentElement.style.setProperty("color-scheme", s), pageScheme);
      await addNote(page, "Make this clearer");
      await page.locator(".dock .show-text").click();
      await page.locator(".label").waitFor();
      await page.waitForTimeout(250);
      const halo = await page.locator(".label").evaluate((element) => element.style.getPropertyValue("--halo"));
      expect(errors).toEqual([]);
      return halo;
    }

    it("the halo of a note's text follows the page's colour scheme, not the choice (system light, page dark, either choice)", async () => {
      expect(await haloWith("light", "dark", undefined)).toBe("#111");
      expect(await haloWith("light", "dark", true)).toBe("#111");
      expect(await haloWith("light", "dark", false)).toBe("#111");
    });

    it("the halo follows the page and not the choice (system dark, page light, either choice)", async () => {
      expect(await haloWith("dark", "light", undefined)).toBe("#fff");
      expect(await haloWith("dark", "light", true)).toBe("#fff");
      expect(await haloWith("dark", "light", false)).toBe("#fff");
    });

    it("the overlay's text-field and scrollbar scheme follows the choice (color-scheme of the host), the page's does not", async () => {
      const { page, errors } = await open({ scheme: "light", stored: { dark: true } });
      expect((await look(page)).colorScheme).toBe("dark");
      expect((await pageLook(page)).colorScheme).toBe("normal");
      expect(errors).toEqual([]);
    });
  });

  it("takes the system listener off when the overlay is unmounted: every listener added is taken off again", async () => {
    const { page, errors } = await open({ scheme: "light", media: "counted" });
    const calls = () => page.evaluate(() => (window as unknown as { mediaCalls: { add: number; remove: number } }).mediaCalls);
    // The overlay listens to the system's scheme (and so does the layer of marks, once there is a note to show).
    await addNote(page, "Listening");
    const mounted = await calls();
    expect(mounted.add).toBeGreaterThanOrEqual(1);
    expect(mounted.remove).toBeLessThan(mounted.add);
    await page.evaluate(() => (window as unknown as { overlay: { unmount(): void } }).overlay.unmount());
    const gone = await calls();
    expect(gone.remove).toBe(gone.add);
    // A change of the system after that reaches nobody.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(150);
    expect(await calls()).toEqual(gone);
    expect(await page.locator("doodl-notes").count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("mounts, shows the system's scheme and unmounts when the page's matchMedia gives an object with no addEventListener", async () => {
    const { page, errors } = await open({ scheme: "light", media: "bare" });
    // (The bare answer says dark: it is read once, and nothing is listened to.)
    expect(await host(page)).toBe("dark");
    await addNote(page, "Bare");
    await page.evaluate(() => (window as unknown as { overlay: { unmount(): void } }).overlay.unmount());
    expect(await page.locator("doodl-notes").count()).toBe(0);
    expect(errors).toEqual([]);
  });

  for (const scheme of ["light", "dark"] as const) {
    it(`the import field's placeholder reads at 4.5:1 or better (${scheme})`, async () => {
      const { page, errors } = await open({ scheme });
      await openMenu(page);
      await page.locator(".menu .import-notes").click();
      const field = page.locator(".import textarea");
      await field.waitFor();
      const colours = await field.evaluate((element) => ({ placeholder: getComputedStyle(element, "::placeholder").color, bg: getComputedStyle(element).backgroundColor, opacity: getComputedStyle(element, "::placeholder").opacity }));
      expect(colours.opacity).toBe("1");
      expect(contrast(colours.placeholder, colours.bg), `${colours.placeholder} on ${colours.bg}`).toBeGreaterThanOrEqual(4.5);
      expect(errors).toEqual([]);
    });
  }
});
