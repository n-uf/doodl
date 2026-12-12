/**
 * What the review of "notes save as you type" found, in real Chromium with real input: an open note's Delete and colour
 * dots take the first click while its comment is edited, words typed just before a delete are kept, a new note's colour
 * survives an undo of something else, a press on a scrollbar keeps a box open, Ctrl/⌘+Enter leaves the edit of a note
 * opened with Select, the document, the brief and the saves hold the last typing, a click on the list is not lost to
 * the save, and a pin opens its note while the box of a new note is open with Highlight. See `vitest.e2e.config.ts`.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

type W = Window & { overlay?: any };
type Rect = { x: number; y: number; width: number; height: number };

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

describe("the review's fixes", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(url = tryout.url, touch = false, using: Browser = browser) {
    const context = await using.newContext(touch ? { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(url);
    if (!url.includes("nomount")) await page.waitForFunction(() => (window as W).overlay !== undefined);
    if (await page.locator('[data-testid="pricing-cta"]').count()) {
      await page.locator('[data-testid="pricing-cta"]').evaluate((element) => element.scrollIntoView({ block: "center" }));
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    }
    return { page, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay.state as string);
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay.getDocument().notes as Array<Record<string, any>>);
  const comments = async (page: Page) => (await notes(page)).map((note) => note.comment as string);
  const box = async (locator: Locator): Promise<Rect> => (await locator.boundingBox())!;
  const free = (page: Page) => page.locator('[data-testid="free-cta"]');
  const team = (page: Page) => page.locator('[data-testid="team-cta"]');
  const undo = (page: Page) => page.locator(".dock .undo:visible");
  const BLUE = "#3e63dd";
  const GREEN = "#30a46c";

  async function startAdding(page: Page, tool = "rect"): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.locator(`.dock [data-tool="${tool}"]`).click();
  }
  async function drawAround(page: Page, target: Locator, pad = 12): Promise<void> {
    const r = await box(target);
    await page.mouse.move(r.x - pad, r.y - pad);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width + pad, r.y + r.height + pad, { steps: 8 });
    await page.mouse.up();
    await waitState(page, "commenting");
  }
  /** One note round the Free plan's button with this comment, the session ended: the page is at rest. */
  async function oneNote(page: Page, comment: string, target = free(page)): Promise<void> {
    await startAdding(page);
    await drawAround(page, target);
    await page.keyboard.type(comment);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
  }
  /** Set the text of the open comment field the way typing does, and give back the page's view at that very moment. */
  const typeNow = (page: Page, selector: string, text: string) =>
    page.evaluate(
      ({ selector, text }) => {
        const field = document.querySelector("doodl-notes")!.shadowRoot!.querySelector<HTMLTextAreaElement>(selector)!;
        field.value = text;
        field.dispatchEvent(new Event("input", { bubbles: true }));
      },
      { selector, text },
    );
  const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

  it("takes the first click on Delete and on a colour dot while the comment of an opened note is edited, keeps the caret, and Undo brings back the last words", async () => {
    const { page, errors } = await open();
    await oneNote(page, "first");
    await page.locator(".badge").click();
    await waitState(page, "viewing");
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    await page.keyboard.type(" more");
    // One press on a dot picks it, and the field keeps the focus (the caret) and the words.
    await page.locator('.card .swatch[title="Blue"]').click();
    expect((await notes(page))[0]!.color).toBe(BLUE);
    expect(await page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.localName)).toBe("textarea");
    expect(await page.locator(".card textarea").inputValue()).toBe("first more");
    // The last words are typed in the same moment as the press on Delete: the first click deletes, and Undo brings the note back with them.
    await typeNow(page, ".card textarea", "first more words");
    const at = centre(await box(page.locator(".card .head .danger")));
    await page.mouse.click(at.x, at.y);
    expect(await notes(page)).toEqual([]);
    await page.waitForTimeout(450);
    expect(await notes(page)).toEqual([]);
    await undo(page).click();
    expect(await comments(page)).toEqual(["first more words"]);
    expect((await notes(page))[0]!.color).toBe(BLUE);
    expect(errors).toEqual([]);
  });

  it("keeps the colour of a new note when another step is undone later", async () => {
    const { page, errors } = await open();
    await oneNote(page, "label me");
    await page.locator(".dock .show-text").click();
    await page.locator(".label").waitFor();
    await page.waitForTimeout(150);
    await startAdding(page);
    await drawAround(page, team(page));
    await page.keyboard.type("second");
    // The text of note 1 is moved while the box of note 2 is open (a step of its own), then note 2 is made green.
    const label = await box(page.locator(".label"));
    const from = centre(label);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 30, { steps: 8 });
    await page.mouse.up();
    expect(await state(page)).toBe("commenting");
    await page.locator('.comment .swatch[title="Green"]').click();
    expect((await notes(page))[1]!.color).toBe(GREEN);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await undo(page).getAttribute("aria-label")).toBe("Undo: move text of note 1");
    await undo(page).click();
    expect((await notes(page))[1]!.color).toBe(GREEN);
    expect((await notes(page))[1]!.comment).toBe("second");
    expect(errors).toEqual([]);
  });

  it("does not close a box on a press on a scrollbar, the page's or a panel's, and still closes it on a press on the page", async () => {
    // (The shared browser hides its scrollbars, as headless Chromium does: this one draws them, so the presses are real.)
    const barred = await chromium.launch({
      headless: true,
      ignoreDefaultArgs: ["--hide-scrollbars"],
      ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
    });
    try {
      const { page, errors } = await open(tryout.url, false, barred);
      await oneNote(page, "keep me");
      await page.locator(".badge").click();
      await waitState(page, "viewing");
      const bars = await page.evaluate(() => {
        // (Styled bars take room whatever the system's own scrollbars are, overlay ones included.)
        const style = document.createElement("style");
        style.textContent = "html::-webkit-scrollbar,#panel::-webkit-scrollbar{width:15px;height:15px}html::-webkit-scrollbar-thumb,#panel::-webkit-scrollbar-thumb{background:#888}";
        document.head.append(style);
        const panel = document.createElement("div");
        panel.id = "panel";
        panel.style.cssText = "position:fixed;left:20px;top:300px;width:200px;height:120px;overflow:scroll;border:0;margin:0;padding:0;background:#eee;z-index:1";
        panel.innerHTML = '<div style="width:600px;height:600px"></div>';
        document.body.append(panel);
        const root = document.documentElement;
        return { panel: panel.offsetWidth - panel.clientWidth, page: window.innerWidth - root.clientWidth, panelRight: 20 + panel.clientWidth + 5 };
      });
      expect(bars.panel).toBeGreaterThan(0);
      expect(bars.page).toBeGreaterThan(0);
      // The page's bar, then the panel's: a press on one is not a press on the page.
      await page.mouse.move(1440 - bars.page / 2, 200);
      await page.mouse.down();
      await page.mouse.up();
      expect(await state(page)).toBe("viewing");
      await page.mouse.move(bars.panelRight, 330);
      await page.mouse.down();
      await page.mouse.up();
      expect(await state(page)).toBe("viewing");
      expect(await page.locator(".card").count()).toBe(1);
      // A press on the body of the panel is a press on the page.
      await page.mouse.click(60, 330);
      await waitState(page, "idle");
      expect(await page.locator(".card").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await barred.close();
    }
  });

  it("counts a press on a scaled element, and on the border of an element, as a press on the page, not on a scrollbar", async () => {
    const { page, errors } = await open();
    await oneNote(page, "close me");
    for (const where of ["scaled", "border", "link"]) {
      await page.locator(".badge").click();
      await waitState(page, "viewing");
      // The scaled element is 200x100 px laid out and drawn twice as large, with no scrollbar; the other has a thick border.
      const at = await page.evaluate((kind) => {
        document.getElementById("probe")?.remove();
        const probe = document.createElement("div");
        probe.id = "probe";
        if (kind === "link") {
          // An inline link: no client box (clientWidth 0), but a real offset size.
          probe.style.cssText = "position:fixed;left:40px;top:300px;width:300px;z-index:1;background:#eee";
          probe.innerHTML = '<a href="#probe-link" style="display:inline">a link in a line of text</a>';
          document.body.append(probe);
          const r = probe.querySelector("a")!.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
        probe.style.cssText =
          kind === "scaled"
            ? "position:fixed;left:40px;top:300px;width:200px;height:100px;overflow:auto;transform:scale(2);transform-origin:0 0;background:#eee;z-index:1"
            : "position:fixed;left:40px;top:300px;width:200px;height:100px;overflow:auto;border:20px solid #ccc;background:#eee;z-index:1";
        document.body.append(probe);
        // Far right of the scaled element (beyond its laid-out client width in screen px), or on the right border.
        return kind === "scaled" ? { x: 40 + 380, y: 360 } : { x: 40 + 200 + 30, y: 360 };
      }, where);
      await page.mouse.click(at.x, at.y);
      await waitState(page, "idle");
      expect(await page.locator(".card").count(), where).toBe(0);
      await page.evaluate(() => document.getElementById("probe")?.remove());
    }
    expect(errors).toEqual([]);
  });

  it("leaves the edit of a note opened with Select on Ctrl/⌘+Enter", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    const target = await box(free(page));
    await drawAround(page, free(page));
    await page.keyboard.type("one");
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await page.locator('.dock [data-tool="select"]').click();
    await page.mouse.click(target.x - 12, target.y + target.height / 2);
    await page.locator('.badge[aria-label="Open note 1"]').click();
    await page.locator(".card").waitFor();
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    await page.keyboard.type(" two");
    await page.keyboard.press("Control+Enter");
    await page.waitForFunction(() => !document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".card textarea"));
    expect(await page.locator(".card .text").textContent()).toBe("one two");
    expect(await comments(page)).toEqual(["one two"]);
    expect(await state(page)).toBe("drawing");
    expect(errors).toEqual([]);
  });

  it("puts the last typing in the document, the brief and the saves, at once", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    await drawAround(page, free(page));
    // Typed in the same moment as the call: nothing waits for the pause.
    const seen = await page.evaluate(() => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const field = () => root.querySelector<HTMLTextAreaElement>(".comment textarea")!;
      const type = (text: string) => {
        field().value = text;
        field().dispatchEvent(new Event("input", { bubbles: true }));
      };
      const overlay = (window as W).overlay;
      type("in the document");
      const fromDocument = overlay.getDocument().notes[0].comment;
      type("in the brief");
      const brief: string = overlay.getBrief();
      type("in the save");
      overlay.save();
      const stored = JSON.parse(localStorage.getItem("doodl-notes:notes:/")!).notes[0].comment;
      return { fromDocument, brief: brief.includes("in the brief"), stored };
    });
    expect(seen).toEqual({ fromDocument: "in the document", brief: true, stored: "in the save" });
    expect(errors).toEqual([]);
  });

  it("opens a list row, and deletes with a trash button, on the first click made right after typing", async () => {
    const { page, errors } = await open();
    await oneNote(page, "one");
    await oneNote(page, "two", team(page));
    await page.locator(".dock .notes-list").click();
    await page.locator(".list .row").first().waitFor();
    await page.locator(".list .row .pick").first().click();
    await waitState(page, "viewing");
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    await page.keyboard.type(" typed");
    // The click comes at once, before the save's pause: the rows are not made again under the pointer.
    const pick = centre(await box(page.locator(".list .row .pick").nth(1)));
    await page.mouse.click(pick.x, pick.y);
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".card")?.getAttribute("aria-label") === "Note 2");
    expect(await comments(page)).toEqual(["one typed", "two"]);
    // And the trash button, the same way.
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    await page.keyboard.type(" more");
    const trash = centre(await box(page.locator(".list .row .trash").first()));
    await page.mouse.click(trash.x, trash.y);
    await page.waitForFunction(() => (window as W).overlay.getDocument().notes.length === 1);
    expect(await comments(page)).toEqual(["two more"]);
    expect(errors).toEqual([]);
  });

  it("closes the box of a new note and opens another note from its pin, with Highlight", async () => {
    const { page, errors } = await open();
    await oneNote(page, "first");
    await startAdding(page, "highlight");
    const r = await box(page.locator("article p").nth(2));
    await page.mouse.move(r.x + 2, r.y + 8);
    await page.mouse.down();
    await page.mouse.move(r.x + 260, r.y + 8, { steps: 6 });
    await page.mouse.up();
    await waitState(page, "commenting");
    await page.keyboard.type("quoted");
    await page.locator('.badge[aria-label="Open note 1"]').click();
    await waitState(page, "viewing");
    expect(await page.locator(".comment").count()).toBe(0);
    expect(await page.locator(".card").getAttribute("aria-label")).toBe("Note 1");
    expect(await comments(page)).toEqual(["first", "quoted"]);
    expect(errors).toEqual([]);
  });

  it("shows an empty note as (no comment) in a share link too", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    await drawAround(page, free(page));
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    const link = (await page.evaluate(() => (window as W).overlay.getLink())) as string;
    expect(link).toContain("#doodl=");
    const { page: shared, errors: sharedErrors } = await open(link);
    await shared.locator(".badge").first().click();
    await shared.locator(".card").waitFor();
    expect(await shared.locator(".card .text").textContent()).toBe("(no comment)");
    expect(errors).toEqual([]);
    expect(sharedErrors).toEqual([]);
  });

  // ── Round 2 of the review ──
  /** The page without the overlay, then the overlay mounted with the host's own `onChange` (it reads the document, as hosts do). */
  async function openWithHost() {
    const opened = await open(new URL("/?nomount", tryout.url).href);
    await opened.page.addScriptTag({ url: "/overlay.js" });
    await opened.page.evaluate(() => {
      const w = window as any;
      w.__changes = 0;
      w.overlay = w.doodlNotesApi.mount({
        onChange: (document: { notes: unknown[] }) => {
          w.__changes += 1;
          w.__last = JSON.stringify(document.notes);
        },
      });
    });
    await opened.page.waitForFunction(() => document.querySelector("doodl-notes") !== null);
    return opened;
  }

  it("keeps the last typing in an opened note's box when a colour is picked right after it, with a host onChange", async () => {
    const { page, errors } = await openWithHost();
    await oneNote(page, "base");
    await page.locator(".badge").click();
    await waitState(page, "viewing");
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    const blue = centre(await box(page.locator('.card .swatch[title="Blue"]')));
    await typeNow(page, ".card textarea", "base more");
    await page.mouse.click(blue.x, blue.y);
    expect((await notes(page))[0]).toMatchObject({ comment: "base more", color: BLUE });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".card textarea"));
    expect(await page.locator(".card .text").textContent()).toBe("base more");
    expect(await page.evaluate(() => (window as any).__last as string)).toContain("base more");
    expect(errors).toEqual([]);
  });

  it("undoing an import keeps the words of the note being written", async () => {
    const { page: other } = await open();
    await oneNote(other, "imported", team(other));
    const text = await other.evaluate(() => JSON.stringify((window as W).overlay.getDocument()));
    const { page, errors } = await open();
    await startAdding(page);
    await drawAround(page, free(page));
    await typeNow(page, ".comment textarea", "being written");
    const result = await page.evaluate((json) => (window as W).overlay.importNotes(json), text);
    expect(result).toMatchObject({ ok: true, added: 1 });
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await comments(page)).toEqual(["being written", "imported"]);
    expect(await undo(page).getAttribute("aria-label")).toMatch(/^Undo: import/);
    await undo(page).click();
    expect(await comments(page)).toEqual(["being written"]);
    expect(errors).toEqual([]);
  });

  it("does not save an IME composition that is not ended when the document is read, and saves it when the note is deleted or the overlay goes", async () => {
    const { page, errors } = await open();
    await oneNote(page, "x");
    await page.locator(".badge").click();
    await waitState(page, "viewing");
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    const compose = () =>
      page.locator(".card textarea").evaluate((area: HTMLTextAreaElement) => {
        area.dispatchEvent(new CompositionEvent("compositionstart"));
        area.value = "你好";
        area.dispatchEvent(new InputEvent("input", { isComposing: true, data: "你好", inputType: "insertCompositionText" }));
      });
    await compose();
    // Read: the composition is not text yet.
    expect(await comments(page)).toEqual(["x"]);
    // Deleted while composing: Undo brings the note back with the composition.
    await page.locator(".card .head .danger").click();
    expect(await notes(page)).toEqual([]);
    await undo(page).click();
    expect(await comments(page)).toEqual(["你好"]);
    // The overlay goes while composing: the text is in storage.
    await page.locator(".badge").click();
    await waitState(page, "viewing");
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    await page.locator(".card textarea").evaluate((area: HTMLTextAreaElement) => {
      area.dispatchEvent(new CompositionEvent("compositionstart"));
      area.value = "再见";
      area.dispatchEvent(new InputEvent("input", { isComposing: true, data: "再见", inputType: "insertCompositionText" }));
    });
    await page.evaluate(() => (window as W).overlay.unmount());
    expect(await page.evaluate(() => localStorage.getItem("doodl-notes:notes:/")!.includes("再见"))).toBe(true);
    expect(errors).toEqual([]);
  });

  // ── The quiet tip at the right end of the colour row ──
  const tip = (page: Page) => page.locator(".esc-tip");
  /** WCAG contrast of the tip's text on the box it is in (both computed in the page, in the scheme it shows). */
  const tipContrast = (page: Page, boxSelector: string) =>
    page.evaluate((selector) => {
      const root = document.querySelector("doodl-notes")!.shadowRoot!;
      const text = root.querySelector(".esc-tip")!;
      const surface = root.querySelector(selector)!;
      const parse = (css: string) => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = ([r, g, b]: number[]) => {
        const [lr, lg, lb] = [r, g, b].map((v) => ((v! / 255) <= 0.03928 ? v! / 255 / 12.92 : (((v! / 255) + 0.055) / 1.055) ** 2.4));
        return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
      };
      const a = lum(parse(getComputedStyle(text).color));
      const b = lum(parse(getComputedStyle(surface).backgroundColor));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }, boxSelector);

  it("says esc to close in the box of a new note: quiet, 11 px, one line at the right end of the colour row, at least 4.5:1 in light and dark, with no frame, and not for a screen reader", async () => {
    const { page, errors } = await open();
    await startAdding(page);
    await drawAround(page, free(page));
    expect((await tip(page).textContent())!.trim()).toBe("esc to close");
    expect(await tip(page).getAttribute("aria-hidden")).toBe("true");
    const look = await tip(page).evaluate((element) => {
      const style = getComputedStyle(element);
      return { size: style.fontSize, border: style.borderTopWidth, background: style.backgroundColor, display: style.display };
    });
    expect(look).toMatchObject({ size: "11px", border: "0px", background: "rgba(0, 0, 0, 0)", display: "block" });
    const [row, text, last, form] = [await box(page.locator(".comment .swatches")), await box(tip(page)), await box(page.locator(".comment .swatch").last()), await box(page.locator(".comment"))];
    // One line, at the right end of the row, clear of the dots; the dots did not wrap and the box is as wide as before.
    expect(text.height).toBeLessThan(16);
    expect(Math.abs(row.x + row.width - (text.x + text.width))).toBeLessThan(2);
    expect(text.x).toBeGreaterThan(last.x + last.width);
    expect(row.height).toBeLessThan(24);
    expect(Math.round(form.width)).toBe(288);
    const tops = await page.locator(".comment .swatch").evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    await page.emulateMedia({ colorScheme: "light" });
    expect(await tipContrast(page, ".comment")).toBeGreaterThanOrEqual(4.5);
    await page.emulateMedia({ colorScheme: "dark" });
    expect(await tipContrast(page, ".comment")).toBeGreaterThanOrEqual(4.5);
    expect(errors).toEqual([]);
  });

  it("says esc to finish in an opened note only while its text is edited, and hides it when the box has no room", async () => {
    const { page, errors } = await open();
    await oneNote(page, "tip");
    await page.locator(".badge").click();
    await waitState(page, "viewing");
    await page.locator(".card .swatch").first().waitFor();
    expect(await tip(page).isVisible()).toBe(false);
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    expect(await tip(page).isVisible()).toBe(true);
    expect((await tip(page).textContent())!.trim()).toBe("esc to finish");
    expect(await tipContrast(page, ".card")).toBeGreaterThanOrEqual(4.5);
    // No room (a narrow window): the tip goes, the dots stay on one line, and the box does not grow.
    await page.setViewportSize({ width: 250, height: 800 });
    await page.waitForFunction(() => getComputedStyle(document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".esc-tip")!).display === "none");
    const tops = await page.locator(".card .swatch").evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    expect((await box(page.locator(".card"))).width).toBeLessThanOrEqual(250);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".card textarea"));
    expect(await tip(page).isVisible()).toBe(false);
    expect(errors).toEqual([]);
  });

  it("keeps the tip with the shortcuts switched off, where Esc works inside the box too", async () => {
    const { page, errors } = await open(new URL("/inputs.html?keys=off", tryout.url).href);
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    await page.locator('.dock [data-tool="rect"]').click();
    await drawAround(page, page.locator("#button"));
    expect((await tip(page).textContent())!.trim()).toBe("esc to close");
    expect(await tip(page).isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    expect(await page.locator(".comment").count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("has no tip on a touch-only device", async () => {
    const { page: desktop } = await open();
    await oneNote(desktop, "touch");
    const saved = await desktop.evaluate(() => JSON.stringify((window as W).overlay.getDocument()));
    const { page, errors } = await open(tryout.url, true);
    expect(await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches)).toBe(true);
    await page.evaluate((text) => (window as W).overlay.importNotes(text), saved);
    expect(await comments(page)).toEqual(["touch"]);
    await page.locator(".dock .notes-list").click();
    await page.locator(".list .row .pick").first().click();
    await page.locator(".card .text").click();
    await page.locator(".card textarea").waitFor();
    expect(await tip(page).count()).toBe(1);
    expect(await tip(page).isVisible()).toBe(false);
    expect(errors).toEqual([]);
  });
});
