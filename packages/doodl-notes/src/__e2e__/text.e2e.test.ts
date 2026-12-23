/**
 * "Show note text": the notes' comments on the page as frameless text in the note's colour beside the mark, in real
 * Chromium with real input. The dock's switch (off by default, remembered per site), the look of the text, selecting it
 * (dashed bounds, four handles), moving it within the pin's zone, scaling it from a corner, editing it in place (Esc
 * cancels, a click away saves, one undo step, no doodl key while typing), its presses being its own (the next mark does
 * not start on it, nothing outside its box is taken), the pin still opening the card, a share link, the read-only view
 * and fifty notes following a scroll. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
  getLink(): Promise<string | undefined>;
  importNotes(text: string): { ok: boolean; added: number; message: string };
}
/** (The handle is typed here, not on `Window`: the other e2e files declare theirs, and the declarations would clash.) */
type W = Window & { overlay?: Handle; __slash?: number; __slashCapture?: number };
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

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

describe("the notes' text on the page", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  /** The pages opened without a toggle key (`data-key="off"`): adding starts with the Add note button. */
  const noToggleKey = new WeakSet<Page>();
  async function open(path = "", options: { toggleKey?: false } = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    if (options.toggleKey === false) {
      await context.route("**/*", async (route) => {
        if (route.request().resourceType() !== "document") return route.continue();
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace('data-key="Alt+Shift+D"', 'data-key="off"') });
      });
    }
    // The first-contact hint is marked seen, as for a returning person (only when nothing is stored: a reload keeps what was set).
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    if (options.toggleKey === false) noToggleKey.add(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url + path);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const settings = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:settings") ?? "{}"));
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');
  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const near = (actual: number, expected: number, within = 1.5) => expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(within);
  const label = (page: Page) => page.locator(".label");
  const toggle = (page: Page) => page.locator(".dock .show-text");
  const mark = (page: Page) => page.locator(".note canvas").first();
  const undo = (page: Page) => page.locator(".dock .undo:visible");
  const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  /** The middle of a box, moved by (dx, dy): a press there is on the text itself, well clear of the corner handles' reach. */
  const mid = (r: Rect, dx = 0, dy = 0) => ({ x: r.x + r.width / 2 + dx, y: r.y + r.height / 2 + dy });

  async function startDrawing(page: Page): Promise<void> {
    if (noToggleKey.has(page)) await page.locator(".launcher").click();
    else await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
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
  async function endSession(page: Page): Promise<void> {
    await page.waitForFunction(() => ["drawing", "highlighting"].includes((window as W).overlay!.state));
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
  }
  /** Draw a note round the element and add it with this comment. */
  async function addNote(page: Page, target: Locator, comment: string, pad = 14): Promise<void> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await startDrawing(page);
    await loop(page, target, pad);
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Control+Enter");
    await endSession(page);
  }
  /** A note with the text switched on, the text placed (its box measured). */
  async function withText(comment = "Make this clearer") {
    const opened = await open();
    await addNote(opened.page, cta(opened.page), comment);
    await toggle(opened.page).click();
    await label(opened.page).waitFor();
    await settled(opened.page);
    return opened;
  }
  /** Wait for the text to be placed (one frame after it was made, and one for its size). */
  const settled = (page: Page) => page.waitForTimeout(120);
  async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, release = true): Promise<void> {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    if (release) await page.mouse.up();
  }
  const stored = async (page: Page) => (await notes(page))[0]!.label as { dx: number; dy: number; scale: number } | undefined;
  /** How far the text's box is from the mark's box on each axis (px, 0 when they touch or overlap there). */
  const gap = (a: Rect, b: Rect) => ({ x: Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), y: Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)) });
  /** Whether the focus is on a note's text (the focused one of the overlay's own elements). */
  const focusOnLabel = (page: Page) => page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.classList.contains("label") === true);
  /** The element on top at a point, among the overlay's own: which of its parts a press there would reach. */
  const topAt = (page: Page, at: { x: number; y: number }) =>
    page.evaluate(({ x, y }) => {
      const top = document.querySelector("doodl-notes")!.shadowRoot!.elementsFromPoint(x, y)[0];
      return top ? (top.closest(".badge") ? "badge" : top.closest(".label") ? "label" : top.tagName.toLowerCase()) : "none";
    }, at);

  it("has a switch in the dock, off by default, and shows no text until it is on; remembered per site", async () => {
    const { page, errors } = await open();
    // No notes: nothing to switch, and it says so.
    expect(await toggle(page).getAttribute("aria-disabled")).toBe("true");
    expect(await toggle(page).getAttribute("aria-label")).toBe("Show note text: no notes yet");
    await addNote(page, cta(page), "Make this clearer");
    expect(await toggle(page).getAttribute("aria-disabled")).toBe("false");
    expect(await toggle(page).getAttribute("aria-pressed")).toBe("false");
    expect(await toggle(page).getAttribute("aria-label")).toBe("Show note text");
    expect(await label(page).count()).toBe(0);
    // No key for it: the toolbar's keys are unchanged.
    expect(await toggle(page).getAttribute("aria-keyshortcuts")).toBeNull();

    await toggle(page).click();
    expect(await toggle(page).getAttribute("aria-pressed")).toBe("true");
    await label(page).waitFor();
    expect(await label(page).textContent()).toBe("Make this clearer");
    expect((await settings(page)).text).toBe(true);

    // After a reload: still on, with the text there.
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await label(page).waitFor();
    expect(await toggle(page).getAttribute("aria-pressed")).toBe("true");

    await toggle(page).click();
    expect(await label(page).count()).toBe(0);
    expect((await settings(page)).text).toBe(false);
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await toggle(page).waitFor();
    expect(await toggle(page).getAttribute("aria-pressed")).toBe("false");
    expect(await label(page).count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("shows the comment as frameless text in the note's colour, 16 px, beside the mark, and keeps the pin that opens the card", async () => {
    const { page, errors } = await withText("Make this clearer");
    const style = await label(page).evaluate((element) => {
      const css = getComputedStyle(element);
      return { size: css.fontSize, family: css.fontFamily, color: css.color, background: css.backgroundColor, border: css.borderTopWidth, width: css.maxWidth, events: css.pointerEvents };
    });
    expect(style).toMatchObject({ size: "16px", family: "sans-serif", color: "rgb(229, 72, 77)", background: "rgba(0, 0, 0, 0)", border: "0px", width: "220px" });
    // Right of the mark, level with its top, and no further than the gap.
    const m = await box(mark(page));
    const t = await box(label(page));
    near(t.x, m.x + m.width + 8, 1);
    near(t.y, m.y, 1);
    // The text does not take the page's scroll gestures (the overlay is mouse-only: nothing to cancel the browser's panning for).
    expect(await label(page).evaluate((element) => getComputedStyle(element).touchAction)).not.toBe("none");
    // A name that says whose text it is, and the key that edits it.
    expect(await label(page).getAttribute("aria-label")).toBe("Note 1 text: Make this clearer");
    expect(await label(page).getAttribute("aria-keyshortcuts")).toBe("Enter");
    // The pin is still there and still opens the card: and while the card is open its comment is in the card, not on the page too.
    await page.locator(".badge").click();
    await waitState(page, "viewing");
    expect(await page.locator(".card .text").textContent()).toBe("Make this clearer");
    expect(await label(page).count()).toBe(0);
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await label(page).waitFor();
    expect(await label(page).textContent()).toBe("Make this clearer");
    expect(errors).toEqual([]);
  });

  /** The halo of the text now: the colour set on it, and the shadow it is drawn with. */
  const halo = (page: Page) => label(page).evaluate((element) => ({ color: element.style.getPropertyValue("--halo"), shadow: getComputedStyle(element).textShadow }));
  /** The page's backgrounds, cleared (every ancestor of the button, and every plan card), before the note is made: the tests then set the ones they want. */
  async function clearBackdrops(page: Page): Promise<void> {
    await cta(page).evaluate((button) => {
      for (let element = button.parentElement; element && element !== document.documentElement; element = element.parentElement) element.style.setProperty("background", "transparent", "important");
      document.querySelectorAll<HTMLElement>(".plan").forEach((card) => card.style.setProperty("background", "transparent", "important"));
    });
  }
  /** A page whose backgrounds are cleared, then set by `prepare` (which runs in the page, given the button), with a note on the button and its text shown. */
  async function withBackdrop(prepare: (button: HTMLElement) => void = () => undefined) {
    const opened = await open();
    await clearBackdrops(opened.page);
    await cta(opened.page).evaluate(prepare);
    await addNote(opened.page, cta(opened.page), "Make this clearer");
    await toggle(opened.page).click();
    await label(opened.page).waitFor();
    await settled(opened.page);
    return opened;
  }
  /** (What `prepare` runs is serialised into the page: it names nothing of this file. The grid of the plans, `button.parentElement.parentElement`, is the section the text beside the button is over: the card itself is narrower than the text's reach.) */
  const bodyWhite = () => void document.body.style.setProperty("background", "#fff", "important");
  /** Wait for the text's halo colour. */
  const waitHalo = (page: Page, color: string) =>
    page.waitForFunction((want) => document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".label")!.style.getPropertyValue("--halo") === want, color);

  it("has a thin halo in the page's background colour: white for a mark over a white page", async () => {
    const { page, errors } = await withBackdrop(bodyWhite);
    const { color, shadow } = await halo(page);
    // (Not the blue of the button the mark is on: the text beside it is not over the button.)
    expect(color).toBe("rgb(255, 255, 255)");
    // Twelve shadows of the halo's colour, none of them further than 2 px from the glyph.
    expect(shadow.split("rgb(255, 255, 255)").length - 1).toBe(12);
    expect(shadow).not.toContain("blur");
    expect([...shadow.matchAll(/(-?[\d.]+)px/g)].every((m) => Math.abs(Number(m[1])) <= 2)).toBe(true);
    expect(errors).toEqual([]);
  });

  it("takes the colour of the dark section the mark sits in, and again when the text is laid out again", async () => {
    const { page, errors } = await withBackdrop((button) => {
      document.body.style.setProperty("background", "#fff", "important");
      button.parentElement!.parentElement!.style.setProperty("background", "rgb(17, 24, 39)", "important");
    });
    expect((await halo(page)).color).toBe("rgb(17, 24, 39)");
    expect((await halo(page)).shadow).toContain("rgb(17, 24, 39) 2px 0px 0px");
    // The section turns light and the window is resized (a layout of the notes): the halo follows.
    await cta(page).evaluate((button) => button.parentElement!.parentElement!.style.setProperty("background", "rgb(250, 240, 230)", "important"));
    await page.setViewportSize({ width: 1400, height: 900 });
    await waitHalo(page, "rgb(250, 240, 230)");
    expect(errors).toEqual([]);
  });

  it("blends a see-through background over what is under it into one opaque colour: a 4% tint on white is not a 4% halo", async () => {
    const { page, errors } = await withBackdrop((button) => {
      document.body.style.setProperty("background", "#fff", "important");
      button.parentElement!.parentElement!.style.setProperty("background", "rgba(0, 0, 0, 0.04)", "important");
    });
    const channels = (await halo(page)).color.match(/^rgb\((\d+), (\d+), (\d+)\)$/)!.slice(1).map(Number);
    // (255 x 0.96 = 244.8: 245, or 244 where the canvas truncates.)
    for (const channel of channels) near(channel, 245, 1);
    // Two tints over the page: a tint in a notation that is not rgb (oklch) is read by the canvas too, and is no longer the page's white.
    await cta(page).evaluate((button) => button.parentElement!.parentElement!.style.setProperty("background", "oklch(0.3 0.1 250 / 0.5)", "important"));
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.waitForFunction(() => /^rgb\(/.test(document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".label")!.style.getPropertyValue("--halo")) && document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".label")!.style.getPropertyValue("--halo") !== "rgb(245, 245, 245)");
    const [r, g, b] = (await halo(page)).color.match(/\d+/g)!.map(Number);
    // Half of a dark blue over white: mid-tone, blue the strongest.
    expect(r! > 60 && r! < 200 && b! > r!).toBe(true);
    expect(errors).toEqual([]);
  });

  it("takes the colour under where the text is, not only the mark's own ancestors: a dark sibling under a text that was moved", async () => {
    const { page, errors } = await withBackdrop(bodyWhite);
    await waitHalo(page, "rgb(255, 255, 255)");
    const t0 = await box(label(page));
    // A dark block of the page below the text's first place (not an ancestor of the button): the text is dragged onto it.
    await page.evaluate(({ x, y }) => {
      const block = document.createElement("div");
      block.id = "dark-block";
      block.style.cssText = `position:absolute;left:${x + scrollX - 10}px;top:${y + scrollY + 32}px;width:300px;height:160px;background:rgb(20, 30, 40)`;
      document.body.append(block);
    }, { x: t0.x, y: t0.y });
    await drag(page, mid(t0), mid(t0, 0, 50));
    await waitHalo(page, "rgb(20, 30, 40)");
    expect(errors).toEqual([]);
  });

  it("follows a change of the page's theme at once: data-theme on <html>, a style on the body and the system's dark mode", async () => {
    const opened = await open();
    const { page, errors } = opened;
    await page.evaluate(() => {
      const sheet = document.createElement("style");
      sheet.id = "theme-test";
      sheet.textContent = '.plan,.grid,main{background:transparent!important}body{background:#fff}html[data-theme="dark"] body{background:rgb(34, 34, 34)}';
      document.head.append(sheet);
    });
    await addNote(page, cta(page), "Make this clearer");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    await waitHalo(page, "rgb(255, 255, 255)");
    // An attribute of <html> (a theme switch of the page's own).
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await waitHalo(page, "rgb(34, 34, 34)");
    // A theme set only through a style.
    await page.evaluate(() => document.body.style.setProperty("background", "rgb(1, 2, 3)", "important"));
    await waitHalo(page, "rgb(1, 2, 3)");
    // The system's dark mode, on a page that follows it (the canvas: nothing in the page has a colour).
    await page.evaluate(() => {
      document.documentElement.removeAttribute("data-theme");
      document.body.style.removeProperty("background");
      // (The page's own colours go; the cards stay clear.)
      document.querySelector("#theme-test")!.textContent = ".plan,.grid,main,body{background:transparent!important}";
      document.documentElement.style.setProperty("color-scheme", "light dark");
    });
    await page.emulateMedia({ colorScheme: "light" });
    await waitHalo(page, "#fff");
    await page.emulateMedia({ colorScheme: "dark" });
    await waitHalo(page, "#111");
    expect(errors).toEqual([]);
  });

  it("reads the color-scheme meta tag of a page whose root says nothing: dark, and near-black for a canvas with no colour", async () => {
    const opened = await open();
    const { page, errors } = opened;
    await clearBackdrops(page);
    await page.evaluate(() => document.head.insertAdjacentHTML("beforeend", '<meta name="color-scheme" content="dark">'));
    await addNote(page, cta(page), "Make this clearer");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("normal");
    await waitHalo(page, "#111");
    expect(errors).toEqual([]);
  });

  it("does not read the halos again for a page that writes the root's style every frame, and still follows a real change meanwhile", async () => {
    const { page, errors } = await withBackdrop(bodyWhite);
    await waitHalo(page, "rgb(255, 255, 255)");
    // A scroll-driven CSS variable on <html>, every frame; every hit test of the document is counted.
    await page.evaluate(() => {
      const w = window as unknown as { __hits: number; __frames: number; __stop: boolean };
      w.__hits = w.__frames = 0;
      w.__stop = false;
      const real = document.elementsFromPoint.bind(document);
      document.elementsFromPoint = (x: number, y: number) => (w.__hits++, real(x, y));
      const tick = () => {
        document.documentElement.style.setProperty("--scroll", String(w.__frames++));
        if (!w.__stop) requestAnimationFrame(tick);
      };
      tick();
    });
    await page.waitForTimeout(1200);
    const idle = await page.evaluate(() => ({ hits: (window as unknown as { __hits: number }).__hits, frames: (window as unknown as { __frames: number }).__frames }));
    expect(idle.frames).toBeGreaterThan(30);
    expect(idle.hits).toBe(0);
    // A real change of the theme is still seen while the page animates.
    await page.evaluate(() => document.body.style.setProperty("background", "rgb(9, 8, 7)", "important"));
    await waitHalo(page, "rgb(9, 8, 7)");
    await page.evaluate(() => ((window as unknown as { __stop: boolean }).__stop = true));
    expect(errors).toEqual([]);
  });

  it("waits for a background transition of the page to end: the halo is the colour it ends on, never one on the way", async () => {
    const { page, errors } = await open();
    await page.evaluate(() => {
      const sheet = document.createElement("style");
      sheet.textContent = '.plan,.grid,main{background:transparent!important}body{background:#fff;transition:background-color 500ms linear}html[data-theme="dark"] body{background:rgb(34, 34, 34)}';
      document.head.append(sheet);
    });
    await addNote(page, cta(page), "Make this clearer");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    await waitHalo(page, "rgb(255, 255, 255)");
    // Every colour the halo is ever given from here on.
    await page.evaluate(() => {
      const w = window as unknown as { __seen: string[] };
      w.__seen = [];
      const text = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".label")!;
      new MutationObserver(() => w.__seen.push(text.style.getPropertyValue("--halo"))).observe(text, { attributes: true, attributeFilter: ["style"] });
      document.documentElement.setAttribute("data-theme", "dark");
    });
    await waitHalo(page, "rgb(34, 34, 34)");
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen)).toEqual(["rgb(34, 34, 34)"]);
    expect(errors).toEqual([]);
  });

  it("follows a theme switched by a data attribute on <html> that recolours only an app wrapper, under a transparent root and body", async () => {
    const { page, errors } = await open();
    await page.evaluate(() => {
      const sheet = document.createElement("style");
      sheet.textContent = '.plan,.grid,html,body{background:transparent!important}main{background:transparent}[data-theme="dark"] main{background:rgb(34, 34, 34)}';
      document.head.append(sheet);
    });
    await addNote(page, cta(page), "Make this clearer");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    await waitHalo(page, "#fff");
    // (Nothing of the root or the body changes, and the attribute is none of those the layout watches.)
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await waitHalo(page, "rgb(34, 34, 34)");
    await page.evaluate(() => document.documentElement.removeAttribute("data-theme"));
    await waitHalo(page, "#fff");
    expect(errors).toEqual([]);
  });

  it("never takes a colour on the way of a theme switched by a class with a fade, however the notes are placed meanwhile", async () => {
    const { page, errors } = await open();
    await page.evaluate(() => {
      const sheet = document.createElement("style");
      sheet.textContent = ".plan,.grid,main{background:transparent!important}body{background:#fff;transition:background-color 600ms linear}body.dark{background:rgb(34, 34, 34)}";
      document.head.append(sheet);
    });
    await addNote(page, cta(page), "Make this clearer");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    await waitHalo(page, "rgb(255, 255, 255)");
    await page.evaluate(() => {
      const w = window as unknown as { __seen: string[] };
      w.__seen = [];
      const text = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLElement>(".label")!;
      new MutationObserver(() => w.__seen.push(text.style.getPropertyValue("--halo"))).observe(text, { attributes: true, attributeFilter: ["style"] });
      document.body.classList.add("dark");
    });
    // A layout of the notes in the middle of the fade (a class change already placed them at its start).
    await page.waitForTimeout(200);
    await page.setViewportSize({ width: 1400, height: 900 });
    await waitHalo(page, "rgb(34, 34, 34)");
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen)).toEqual(["rgb(34, 34, 34)"]);
    expect(errors).toEqual([]);
  });

  it("sees a background inside an open shadow root over the text, which the document's own hit test stops at the host of", async () => {
    const { page, errors } = await withBackdrop(bodyWhite);
    await waitHalo(page, "rgb(255, 255, 255)");
    const t = await box(label(page));
    await page.evaluate(({ x, y, width, height }) => {
      const host = document.createElement("div");
      host.style.cssText = `position:absolute;left:${x + scrollX - 60}px;top:${y + scrollY - 20}px;width:${width + 120}px;height:${height + 40}px`;
      host.attachShadow({ mode: "open" }).innerHTML = '<div style="width:100%;height:100%;background:rgb(40, 20, 60)"></div>';
      document.body.append(host);
    }, t);
    await waitHalo(page, "rgb(40, 20, 60)");
    expect(errors).toEqual([]);
  });

  it("falls back to the page's colour scheme when no ancestor has a colour: white, or near-black for a dark page", async () => {
    const light = await withBackdrop();
    expect((await halo(light.page)).color).toBe("#fff");
    const dark = await open();
    await clearBackdrops(dark.page);
    await dark.page.evaluate(() => document.documentElement.style.setProperty("color-scheme", "dark"));
    await addNote(dark.page, cta(dark.page), "Make this clearer");
    await toggle(dark.page).click();
    await label(dark.page).waitFor();
    await settled(dark.page);
    expect((await halo(dark.page)).color).toBe("#111");
  });

  it("takes no room for the halo: the text's box is as wide and as high as without it, and the edit field has it too", async () => {
    const { page, errors } = await withBackdrop(bodyWhite);
    const before = await box(label(page));
    const { shadow } = await halo(page);
    expect(shadow).not.toBe("none");
    const without = await label(page).evaluate((element) => {
      const text = element.style.textShadow;
      element.style.textShadow = "none";
      const r = element.getBoundingClientRect();
      element.style.textShadow = text;
      return { width: r.width, height: r.height };
    });
    near(before.width, without.width, 0.5);
    near(before.height, without.height, 0.5);
    // The edit reads the same: the field takes the halo of the text it replaces.
    await page.mouse.dblclick(mid(before).x, mid(before).y);
    const area = page.locator(".label-edit");
    await area.waitFor();
    expect(await area.evaluate((element) => getComputedStyle(element).textShadow)).toBe(shadow);
    await page.keyboard.press("Escape");
    expect(errors).toEqual([]);
  });

  it("shows no text for the note whose card is open with Select either, and it comes back when the card goes", async () => {
    const { page, errors } = await withText("Make this clearer");
    await startDrawing(page);
    await page.keyboard.press("v");
    await page.locator(".badge").click();
    await page.locator(".card").waitFor();
    expect(await label(page).count()).toBe(0);
    // Esc deselects: the card goes, the session stays, and the text is back.
    await page.keyboard.press("Escape");
    await page.locator(".card").waitFor({ state: "detached" });
    expect(await state(page)).toBe("drawing");
    await label(page).waitFor();
    expect(await label(page).textContent()).toBe("Make this clearer");
    expect(errors).toEqual([]);
  });

  it("shows no text for a note with no comment, or blanks only, or the note whose comment box is open", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "First comment");
    await toggle(page).click();
    await label(page).waitFor();
    // A second note whose box is open: its (empty) comment shows nothing, and the first one's text stays.
    const team = page.locator('[data-testid="team-cta"]');
    await team.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await startDrawing(page);
    await loop(page, team);
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("Being written");
    expect(await label(page).count()).toBe(1);
    expect(await label(page).textContent()).toBe("First comment");
    await page.keyboard.press("Control+Enter");
    await label(page).nth(1).waitFor();
    expect(await label(page).count()).toBe(2);
    await endSession(page);
    // Blanks only (an older file's comment) is none, as in the agent brief.
    const doc = await page.evaluate(() => (window as W).overlay!.getDocument());
    const blank = { ...doc.notes[0], id: "blank-note", comment: "   " };
    expect((await page.evaluate((text) => (window as W).overlay!.importNotes(text), JSON.stringify({ ...doc, notes: [blank] }))).ok).toBe(true);
    await page.waitForTimeout(150);
    expect(await label(page).count()).toBe(2);
    expect(errors).toEqual([]);
  });

  it("selects on a click: dashed bounds and four square corner handles, gone when the page is pressed", async () => {
    const { page, errors } = await withText();
    expect(await page.locator(".label .frame, .label .handle").count()).toBe(0);
    const t = await box(label(page));
    await page.mouse.click(t.x + 6, t.y + 6);
    expect(await page.locator(".label .handle").count()).toBe(4);
    const frame = await page.locator(".label .frame").evaluate((element) => {
      const css = getComputedStyle(element);
      return { style: css.borderTopStyle, color: css.borderTopColor, width: css.borderTopWidth };
    });
    expect(frame).toEqual({ style: "dashed", color: "rgb(59, 130, 246)", width: "1px" });
    const handle = await page.locator('.label .handle[data-corner="se"]').evaluate((element) => {
      const css = getComputedStyle(element);
      const r = element.getBoundingClientRect();
      return { w: r.width, h: r.height, fill: css.backgroundColor, border: css.borderTopColor };
    });
    expect(handle).toEqual({ w: 9, h: 9, fill: "rgb(255, 255, 255)", border: "rgb(59, 130, 246)" });
    // The corners are the box's corners.
    const nw = await box(page.locator('.label .handle[data-corner="nw"]'));
    const se = await box(page.locator('.label .handle[data-corner="se"]'));
    near(centre(nw).x, t.x, 1);
    near(centre(nw).y, t.y, 1);
    near(centre(se).x, t.x + t.width, 1);
    near(centre(se).y, t.y + t.height, 1);
    // A press on the page clears it.
    await page.mouse.click(30, 300);
    expect(await page.locator(".label .handle").count()).toBe(0);
    expect(await page.locator(".label .frame").count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("moves with a drag within 48 px of the mark and on screen, and keeps the move", async () => {
    const { page, errors } = await withText();
    const m = await box(mark(page));
    const t0 = await box(label(page));
    // A small move: by exactly what the pointer did.
    await drag(page, mid(t0), mid(t0, -30, 25));
    const t1 = await box(label(page));
    near(t1.x, t0.x - 30, 1.5);
    near(t1.y, t0.y + 25, 1.5);
    expect(await stored(page)).toEqual({ dx: -30, dy: 25, scale: 1 });
    // One step of the history, named for the move.
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: move text of note 1");
    // Far away: stopped at the zone (the boxes at most 48 px apart).
    await drag(page, mid(t1), mid(t1, 700, 400));
    const t2 = await box(label(page));
    expect(gap(t2, m).x).toBeCloseTo(48, 0);
    expect(gap(t2, m).y).toBeCloseTo(48, 0);
    expect((await stored(page))!.dx).toBe(40);
    // And the other way, past the mark's top-left: still 48 px from it at most, and on screen.
    await drag(page, mid(t2), mid(t2, -1200, -700));
    const t3 = await box(label(page));
    expect(gap(t3, m).x).toBeLessThanOrEqual(48.5);
    expect(gap(t3, m).y).toBeLessThanOrEqual(48.5);
    expect(t3.x).toBeGreaterThanOrEqual(0);
    expect(t3.y).toBeGreaterThanOrEqual(0);
    expect(t3.x + t3.width).toBeLessThanOrEqual(m.x + 0.5);
    // Kept after a reload.
    const before = await box(label(page));
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await label(page).waitFor();
    await settled(page);
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".label") !== null);
    const after = await box(label(page));
    // (The page comes back at the top: compare where the text is from the mark.)
    const markNow = await box(mark(page));
    near(after.x - markNow.x, before.x - m.x, 1.5);
    near(after.y - markNow.y, before.y - m.y, 1.5);
    expect(errors).toEqual([]);
  });

  it("an Esc in the middle of a drag puts the text back, and a press that moves under 4 px is only a select", async () => {
    const { page, errors } = await withText();
    const t0 = await box(label(page));
    await drag(page, mid(t0), mid(t0, 30, 20), false);
    expect((await box(label(page))).x).toBeGreaterThan(t0.x + 25);
    await page.keyboard.press("Escape");
    near((await box(label(page))).x, t0.x, 0.5);
    await page.mouse.up();
    expect(await stored(page)).toBeUndefined();
    // A click: selected, not moved, nothing stored.
    await page.mouse.click(mid(t0).x, mid(t0).y);
    expect(await page.locator(".label .handle").count()).toBe(4);
    expect(await stored(page)).toBeUndefined();
    expect(errors).toEqual([]);
  });

  it("scales the font from a corner, the opposite corner staying put, and keeps the size", async () => {
    const { page, errors } = await withText("Make this clearer");
    const t0 = await box(label(page));
    await page.mouse.click(mid(t0).x, mid(t0).y);
    // The bottom-right handle, out along the diagonal.
    const se = centre(await box(page.locator('.label .handle[data-corner="se"]')));
    await drag(page, se, { x: se.x + 60, y: se.y + 30 });
    const t1 = await box(label(page));
    const size = await label(page).evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    expect(size).toBeGreaterThan(18);
    expect(t1.width).toBeGreaterThan(t0.width);
    // The top-left corner stayed.
    near(t1.x, t0.x, 1.5);
    near(t1.y, t0.y, 1.5);
    const scale = (await stored(page))!.scale;
    near(scale * 16, size, 0.2);
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: resize text of note 1");

    // The top-left handle, out: bigger still, the bottom-right corner staying.
    const nw = centre(await box(page.locator('.label .handle[data-corner="nw"]')));
    await drag(page, nw, { x: nw.x - 30, y: nw.y - 15 });
    const t2 = await box(label(page));
    expect(t2.width).toBeGreaterThan(t1.width);
    near(t2.x + t2.width, t1.x + t1.width, 1.5);
    near(t2.y + t2.height, t1.y + t1.height, 1.5);
    const bigger = (await stored(page))!.scale;
    expect(bigger).toBeGreaterThan(scale);

    // Never past the limits: a very long drag in stops at half size.
    const se2 = centre(await box(page.locator('.label .handle[data-corner="se"]')));
    await drag(page, se2, { x: se2.x - 4000, y: se2.y - 4000 });
    expect((await stored(page))!.scale).toBe(0.5);
    // It wraps by what it grows to (220 px at size 1).
    expect(await label(page).evaluate((element) => getComputedStyle(element).maxWidth)).toBe("110px");

    // After a reload the size is back.
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await label(page).waitFor();
    expect(await label(page).evaluate((element) => getComputedStyle(element).fontSize)).toBe("8px");
    expect(errors).toEqual([]);
  });

  for (const how of ["a drag of the mark", "a click on empty page"] as const) {
    it(`a press made with the Select key held saves the text being edited on the page, as any press away does: ${how}`, async () => {
      const { page, errors } = await open();
      await cta(page).evaluate((element) => element.scrollIntoView({ block: "center" }));
      await startDrawing(page);
      await page.locator('.dock [data-tool="rect"]').click();
      const r = await box(cta(page));
      const c = { x1: r.x - 14, y1: r.y - 14, x2: r.x + r.width + 14, y2: r.y + r.height + 14 };
      await drag(page, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
      await waitState(page, "commenting");
      await page.locator(".comment textarea").fill("hello");
      await page.keyboard.press("Control+Enter");
      await endSession(page);
      await toggle(page).click();
      await label(page).waitFor();
      await settled(page);
      // (Adding again, with the text on the page: the person edits it there while the session goes on.)
      await startDrawing(page);
      const t = await box(label(page));
      await page.mouse.dblclick(mid(t).x, mid(t).y);
      await page.locator(".label-edit").waitFor();
      await page.keyboard.type("!!");
      // The select key of the platform (a Mac's is Command), and the press at once, within the 120 ms: the press is what starts
      // the hold, and it is handed on to the canvas that Select has (a press on the canvas that is there already is its own).
      const key = (await page.evaluate(() => navigator.platform)).match(/Mac|iPhone|iPad/) ? "Meta" : "Control";
      await page.keyboard.down(key);
      if (how === "a drag of the mark") await drag(page, { x: c.x1, y: c.y1 + (c.y2 - c.y1) * 0.25 }, { x: c.x1 + 30, y: c.y1 + (c.y2 - c.y1) * 0.25 + 20 });
      else await page.mouse.click(700, 60);
      await page.keyboard.up(key);
      await page.waitForTimeout(150);
      expect(await page.locator(".label-edit").count(), "the field is closed").toBe(0);
      expect((await notes(page))[0]!.comment).toBe("hello!!");
      expect(errors).toEqual([]);
    });
  }

  it("edits in place on a double click: a click away saves as one undo step, Esc cancels, and the doodl keys stay quiet", async () => {
    const { page, errors } = await withText("Make this clearer");
    const t = await box(label(page));
    await page.mouse.dblclick(mid(t).x, mid(t).y);
    const area = page.locator(".label-edit");
    await area.waitFor();
    expect(await area.inputValue()).toBe("Make this clearer");
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.className)).toBe("label-edit");
    // The look of the text: no frame or border of its own.
    expect(await area.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe("0px");

    // Esc: cancelled, the text is as it was, and nothing else was left (the session is not what Esc ends).
    await page.keyboard.type(" and shorter");
    await page.keyboard.press("Escape");
    expect(await page.locator(".label-edit").count()).toBe(0);
    expect(await label(page).textContent()).toBe("Make this clearer");
    expect((await notes(page))[0]!.comment).toBe("Make this clearer");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 1");
    // The focus is back on the text (a keyboard person is where they were).
    expect(await focusOnLabel(page)).toBe(true);

    // Edit again; type page and doodl keys (tool letters, a digit, the page's own "/"): they are text.
    await page.mouse.dblclick(mid(t).x, mid(t).y);
    await page.locator(".label-edit").waitFor();
    await page.locator(".label-edit").fill("");
    await page.keyboard.type("vhbop1/ Made clear");
    expect(await page.locator(".label-edit").inputValue()).toBe("vhbop1/ Made clear");
    expect(await state(page)).toBe("idle");
    expect(await page.evaluate(() => (window as W).__slash)).toBe(0);
    // A click away saves.
    await page.mouse.click(30, 300);
    expect(await page.locator(".label-edit").count()).toBe(0);
    expect(await label(page).textContent()).toBe("vhbop1/ Made clear");
    expect((await notes(page))[0]!.comment).toBe("vhbop1/ Made clear");
    // One step: "edit comment of note 1".
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: edit comment of note 1");
    await undo(page).click();
    expect((await notes(page))[0]!.comment).toBe("Make this clearer");
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".label")!.textContent === "Make this clearer");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: add note 1");

    // Ctrl+Enter saves too; emptied, the text goes (an empty comment shows none).
    const t2 = await box(label(page));
    await page.mouse.dblclick(mid(t2).x, mid(t2).y);
    await page.locator(".label-edit").waitFor();
    await page.locator(".label-edit").fill("");
    await page.keyboard.type("Via keys");
    await page.keyboard.press("Control+Enter");
    expect(await label(page).textContent()).toBe("Via keys");
    expect(await focusOnLabel(page)).toBe(true);
    // (A click away does not pull the focus back: it went where the person pressed.)
    const t3 = await box(label(page));
    await page.mouse.dblclick(mid(t3).x, mid(t3).y);
    await page.locator(".label-edit").waitFor();
    await page.mouse.click(30, 300);
    expect(await page.locator(".label-edit").count()).toBe(0);
    expect(await focusOnLabel(page)).toBe(false);
    expect(errors).toEqual([]);
  });

  it("saves an edit when the press that ends it is cancelled by its target: a pin, a mark with Select, a dock tool", async () => {
    const { page, errors } = await withText("Make this clearer");
    const edit = async (words: string) => {
      const t = await box(label(page));
      await page.mouse.dblclick(mid(t).x, mid(t).y);
      await page.locator(".label-edit").waitFor();
      await page.locator(".label-edit").fill(words);
    };
    const saved = async (words: string) => {
      await page.waitForFunction((w) => (window as W).overlay!.getDocument().notes[0]!.comment === w, words);
      expect(await page.locator(".label-edit").count()).toBe(0);
    };

    // A pin (its press is cancelled, so the field never loses its focus): the edit is saved, and the card opens.
    await edit("Via the pin");
    await page.locator(".badge").click();
    await saved("Via the pin");
    await waitState(page, "viewing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await label(page).waitFor();

    // A mark with Select, in a session.
    await startDrawing(page);
    await page.keyboard.press("v");
    await settled(page);
    await edit("Via the mark");
    const m = await box(mark(page));
    await page.mouse.click(m.x + m.width - 2, m.y + m.height / 2);
    await saved("Via the mark");

    // A dock tool.
    await edit("Via the tool");
    await page.locator('.dock .tool[data-tool="freehand"]').click();
    await saved("Via the tool");
    expect(errors).toEqual([]);
  });

  it("keeps the page's keys out of an edit at rest too: no toggle key, a reload (no history), nothing else open", async () => {
    // (With a toggle key the overlay listens on the window at rest anyway, for that key: the guard must not depend on it.)
    const { page, errors } = await open("", { toggleKey: false });
    await addNote(page, cta(page), "Reload me");
    await toggle(page).click();
    await label(page).waitFor();
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await label(page).waitFor();
    await settled(page);
    const t = await box(label(page));
    await page.mouse.dblclick(mid(t).x, mid(t).y);
    await page.locator(".label-edit").waitFor();
    await page.keyboard.type("/j/k");
    expect(await page.locator(".label-edit").inputValue()).toBe("Reload me/j/k");
    // The page's own "/" shortcut, on the document in the capture phase and on the window, saw none of it.
    expect(await page.evaluate(() => [(window as W).__slashCapture, (window as W).__slash])).toEqual([0, 0]);
    await page.keyboard.press("Escape");
    expect(errors).toEqual([]);
  });

  it("keeps an edit open through a route change of a single-page app, and saves it under the old path when it ends", async () => {
    const { page, errors } = await open("spa/pricing");
    await addNote(page, page.locator('[data-testid="pricing-cta"]'), "Pricing words");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    const t = await box(label(page));
    await page.mouse.dblclick(mid(t).x, mid(t).y);
    await page.locator(".label-edit").waitFor();
    await page.locator(".label-edit").fill("Edited words");
    // The app's own link, clicked by script (a real press would end the edit first).
    await page.locator("a[data-link]", { hasText: "About" }).evaluate((element) => (element as HTMLElement).click());
    await page.waitForFunction(() => location.pathname === "/spa/about");
    await page.waitForTimeout(700);
    expect(await page.locator(".label-edit").count()).toBe(1);
    await page.keyboard.press("Control+Enter");
    // The notes of the new path are on now; the old path's are in storage with the edit.
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note").length === 0);
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("doodl-notes:notes:/spa/pricing")!).notes.map((note: { comment: string }) => note.comment));
    expect(kept).toEqual(["Edited words"]);
    expect(await notes(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("edits with the keyboard (Tab to the text, Enter), and Esc in an edit during a session leaves the session on", async () => {
    const { page, errors } = await withText("Keyboard comment");
    await label(page).evaluate((element) => (element as HTMLElement).focus());
    await page.keyboard.press("Enter");
    await page.locator(".label-edit").waitFor();
    await page.keyboard.press("Escape");
    expect(await page.locator(".label-edit").count()).toBe(0);
    // Inside an adding session: Esc drops the edit and the session goes on.
    await startDrawing(page);
    const t = await box(label(page));
    await page.mouse.dblclick(mid(t).x, mid(t).y);
    await page.locator(".label-edit").waitFor();
    // (Tool letters typed in the edit are text: the Pen stays the tool, and nothing was picked.)
    await page.keyboard.type("vhbo1");
    expect(await page.locator(".label-edit").inputValue()).toBe("Keyboard commentvhbo1");
    expect(await page.locator('.dock .tool[aria-pressed="true"]').getAttribute("data-tool")).toBe("freehand");
    await page.keyboard.press("Escape");
    expect(await page.locator(".label-edit").count()).toBe(0);
    expect(await state(page)).toBe("drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect((await notes(page))[0]!.comment).toBe("Keyboard comment");
    expect(errors).toEqual([]);
  });

  it("takes the press for itself while notes are added: no next mark starts on the text, and nothing outside its box is taken", async () => {
    const { page, errors } = await withText();
    await startDrawing(page);
    const t = await box(label(page));
    const count = (await notes(page)).length;
    // A pen press and drag on the text moves it (it is the text's), and no mark begins.
    await drag(page, mid(t), mid(t, 0, 30));
    expect(await state(page)).toBe("drawing");
    expect((await notes(page)).length).toBe(count);
    near((await box(label(page))).y, t.y + 30, 1.5);
    // A press that only selects it does the same.
    const t1 = await box(label(page));
    await page.mouse.click(mid(t1).x, mid(t1).y);
    expect(await state(page)).toBe("drawing");
    expect(await page.locator(".label .handle").count()).toBe(4);
    // Just outside the box (the handles' own reach is a few px), the press is the page's: it starts the next mark.
    await page.mouse.move(t1.x + t1.width + 20, t1.y + t1.height + 20);
    await page.mouse.down();
    await page.mouse.move(t1.x + t1.width + 70, t1.y + t1.height + 20, { steps: 6 });
    await page.mouse.move(t1.x + t1.width + 70, t1.y + t1.height + 70, { steps: 6 });
    await page.mouse.up();
    await waitState(page, "commenting");
    expect(errors).toEqual([]);
  });

  it("takes no press outside its own box: the page under the text beside it is reachable", async () => {
    const { page } = await withText();
    const t = await box(label(page));
    // The element at a point right beside the text's box is the page's, and so is the one just under its box.
    const hits = await page.evaluate(
      ({ x, y, w, h }) => {
        const host = document.querySelector("doodl-notes")!;
        const at = (px: number, py: number) => document.elementsFromPoint(px, py).includes(host);
        return { inside: at(x + w / 2, y + h / 2), right: at(x + w + 12, y + h / 2), below: at(x + w / 2, y + h + 12) };
      },
      { x: t.x, y: t.y, w: t.width, h: t.height },
    );
    expect(hits).toEqual({ inside: true, right: false, below: false });
  });

  it("keeps the pin of a neighbour reachable when a text lies over it: the pin is above the text, and opens its own card", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "A note whose words are long enough to fill the whole width of a line of its text");
    await addNote(page, page.locator('[data-testid="team-cta"]'), "The neighbour");
    await toggle(page).click();
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".label").length === 2);
    await settled(page);
    const a = label(page).first();
    const pinB = page.locator(".badge").nth(1);
    // Put A's text over B's pin (a drag within A's zone).
    const ta = await box(a);
    const pb = centre(await box(pinB));
    if (!(pb.x >= ta.x && pb.x <= ta.x + ta.width && pb.y >= ta.y && pb.y <= ta.y + ta.height)) {
      await drag(page, mid(ta), mid(ta, pb.x - mid(ta).x, pb.y - mid(ta).y));
      await settled(page);
    }
    const covered = await box(a);
    const pin = centre(await box(pinB));
    expect(pin.x, "the pin is under the text").toBeGreaterThanOrEqual(covered.x);
    expect(pin.x).toBeLessThanOrEqual(covered.x + covered.width);
    expect(pin.y).toBeGreaterThanOrEqual(covered.y);
    expect(pin.y).toBeLessThanOrEqual(covered.y + covered.height);
    expect(await topAt(page, pin)).toBe("badge");
    await page.mouse.click(pin.x, pin.y);
    await waitState(page, "viewing");
    expect(await page.locator(".card .text").textContent()).toBe("The neighbour");
    expect(errors).toEqual([]);
  });

  it("is above the drawing layer for a note on a fixed element too: a pen press on it draws no mark and selects it", async () => {
    const { page, errors } = await open("panel.html");
    await addNote(page, page.locator('[data-testid="head-cta"]'), "Sign in words", 8);
    expect((await notes(page))[0]!.mode).toBe("fixed");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    await startDrawing(page);
    const t = await box(label(page));
    expect(await topAt(page, mid(t))).toBe("label");
    await page.mouse.click(mid(t).x, mid(t).y);
    expect(await state(page)).toBe("drawing");
    expect(await page.locator(".label .handle").count()).toBe(4);
    expect((await notes(page)).length).toBe(1);
    // (And a drag with the pen on it moves it, drawing nothing.)
    await drag(page, mid(t), mid(t, 24, 0));
    expect(await state(page)).toBe("drawing");
    expect((await stored(page))!.dx).toBeGreaterThan(10);
    expect((await notes(page)).length).toBe(1);
    expect(errors).toEqual([]);
  });

  it("stays within the scroller its note is in: no text is cut off at the scroller's edge, and a drag stops there", async () => {
    const { page, errors } = await open("panel.html");
    // (A mark inside the panel, circled close: one that reaches out of it would be a note of the page.)
    await addNote(page, page.locator('[data-testid="rowbtn-3"]'), "Open first", 6);
    expect((await notes(page))[0]!.mode).toBe("scroller");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    const panel = await box(page.locator("#panel"));
    const inside = (r: Rect) => {
      expect(r.x, `left ${r.x} of ${panel.x}`).toBeGreaterThanOrEqual(panel.x - 0.5);
      expect(r.x + r.width, `right ${r.x + r.width} of ${panel.x + panel.width}`).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
    };
    // The row's button is at the panel's right edge: there is no room beside it (the page has plenty), so the text is below it, whole.
    inside(await box(label(page)));
    // A drag to the right (far) is stopped at the panel's edge.
    const t = await box(label(page));
    await drag(page, mid(t), mid(t, 400, 0));
    inside(await box(label(page)));
    expect(errors).toEqual([]);
  });

  it("lines a long text below a mark at the scroller's right edge up with that edge, whole, and stores a move as the offset from the default place", async () => {
    const { page, errors } = await open("panel.html");
    await addNote(page, page.locator('[data-testid="rowbtn-2"]'), "This button label is unclear to readers", 6);
    expect((await notes(page))[0]!.mode).toBe("scroller");
    await toggle(page).click();
    await label(page).waitFor();
    await settled(page);
    const panel = await box(page.locator("#panel"));
    const t = await box(label(page));
    // The whole text (it wraps at 220 px) is in the panel, not cut off by its edge.
    expect(t.x).toBeGreaterThanOrEqual(panel.x - 0.5);
    expect(t.x + t.width).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
    // It is below the mark (there is no room beside it), and nothing was stored for placing it there.
    const m = await box(mark(page));
    expect(t.y).toBeGreaterThanOrEqual(m.y + m.height);
    expect(await stored(page)).toBeUndefined();
    // A move from there stores the offset from the default place (the text's left edge level with the mark's).
    await drag(page, mid(t), mid(t, -20, 0));
    const t1 = await box(label(page));
    near(t1.x, t.x - 20, 1.5);
    near((await stored(page))!.dx, t1.x - m.x, 1);
    expect(errors).toEqual([]);
  });

  it("goes through a share link with its place and size, and the read-only view shows it without letting it be changed", async () => {
    const { page } = await withText("Shared words");
    const t0 = await box(label(page));
    // (The press selects it: its handles are there after the move.)
    await drag(page, mid(t0), mid(t0, -20, 20));
    const se = centre(await box(page.locator('.label .handle[data-corner="se"]')));
    await drag(page, se, { x: se.x + 40, y: se.y + 20 });
    const want = (await stored(page))!;
    expect(want.dx).toBeLessThan(0);
    expect(want.scale).toBeGreaterThan(1);
    const m = await box(mark(page));
    const t = await box(label(page));
    const link = (await page.evaluate(() => (window as W).overlay!.getLink()))!;

    const reader = await open(link.slice(tryout.url.length));
    await reader.page.locator(".shared").waitFor();
    await toggle(reader.page).click();
    await label(reader.page).waitFor();
    // (The note's mark is down the page: bring it into the window, as the maker's was.)
    await reader.page.evaluate(() => document.querySelector('[data-testid="pricing-cta"]')!.scrollIntoView({ block: "center" }));
    await reader.page.waitForTimeout(250);
    const rm = await box(mark(reader.page));
    const rt = await box(label(reader.page));
    expect(await label(reader.page).textContent()).toBe("Shared words");
    // The read-only view has the halo too (the page's own white or off-white behind the text, not the button's blue).
    expect(["rgb(255, 255, 255)", "rgb(250, 250, 247)"]).toContain((await halo(reader.page)).color);
    expect((await halo(reader.page)).shadow).not.toBe("none");
    near(rt.x - rm.x, t.x - m.x, 1.5);
    near(rt.y - rm.y, t.y - m.y, 1.5);
    near(rt.width, t.width, 1.5);
    // Read-only: no handle on a click, no edit on a double click, no drag, and it takes no press.
    expect(await label(reader.page).evaluate((element) => ({ own: element.hasAttribute("data-own"), events: getComputedStyle(element).pointerEvents, tab: element.getAttribute("tabindex") }))).toEqual({ own: false, events: "none", tab: null });
    await reader.page.mouse.dblclick(mid(rt).x, mid(rt).y);
    expect(await reader.page.locator(".label-edit, .label .handle").count()).toBe(0);
    await drag(reader.page, mid(rt), mid(rt, 50, 30));
    near((await box(label(reader.page))).x, rt.x, 0.5);
    expect(await reader.page.evaluate(() => (window as W).overlay!.getDocument().notes.length)).toBe(0);
  });

  it("is in the notes file and an import of it, an older note without it loads, and nonsense in it is dropped", async () => {
    const { page, errors } = await withText("In the file");
    const t0 = await box(label(page));
    await drag(page, mid(t0), mid(t0, 20, 10));
    const doc = await page.evaluate(() => (window as W).overlay!.getDocument());
    expect(doc.notes[0]!.label).toEqual({ dx: 20, dy: 10, scale: 1 });
    const other = await open();
    const without = JSON.parse(JSON.stringify(doc));
    delete without.notes[0].label;
    without.notes[0].id = "old-note";
    expect((await other.page.evaluate((text) => (window as W).overlay!.importNotes(text), JSON.stringify(without))).ok).toBe(true);
    await other.page.locator(".dock .show-text").click();
    await other.page.locator(".label").waitFor();
    const broken = JSON.parse(JSON.stringify(doc));
    broken.notes[0].id = "broken";
    broken.notes[0].label = { dx: "far", dy: null, scale: "big" };
    expect((await other.page.evaluate((text) => (window as W).overlay!.importNotes(text), JSON.stringify(broken))).ok).toBe(true);
    expect((await notes(other.page)).map((note) => note.label)).toEqual([undefined, undefined]);
    expect((await other.page.evaluate((text) => (window as W).overlay!.importNotes(text), JSON.stringify(doc))).ok).toBe(true);
    expect((await notes(other.page))[2]!.label).toEqual({ dx: 20, dy: 10, scale: 1 });
    expect(errors).toEqual([]);
    expect(other.errors).toEqual([]);
  });

  it("follows the page with fifty notes: every text keeps its place from its mark through a scroll", async () => {
    const { page, errors } = await withText("Fifty");
    const doc = await page.evaluate(() => (window as W).overlay!.getDocument());
    const many = Array.from({ length: 49 }, (_, i) => ({ ...doc.notes[0], id: `many-${i}`, comment: `Note text ${i + 2}`, label: { dx: i % 7, dy: (i % 5) * 3, scale: 1 + (i % 3) / 4 } }));
    expect((await page.evaluate((text) => (window as W).overlay!.importNotes(text), JSON.stringify({ ...doc, notes: many }))).ok).toBe(true);
    await page.waitForFunction(() => document.querySelectorAll("doodl-notes").length === 1 && document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".label").length === 50);
    await settled(page);
    const offsets = () =>
      page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        return [...root.querySelectorAll(".note")].map((note) => {
          const m = note.querySelector("canvas")!.getBoundingClientRect();
          const l = note.querySelector(".label")!.getBoundingClientRect();
          return [Math.round((l.left - m.left) * 10) / 10, Math.round((l.top - m.top) * 10) / 10, Math.round(l.width), Math.round(l.height)];
        });
      });
    const before = await offsets();
    expect(before).toHaveLength(50);
    for (const y of [180, 700, 40]) {
      await page.evaluate((to) => window.scrollTo(0, to), y);
      await page.waitForTimeout(100);
      expect(await offsets()).toEqual(before);
    }
    expect(errors).toEqual([]);
  });
});
