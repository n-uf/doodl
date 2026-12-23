/**
 * Reading shared notes on a phone: a link made on a desktop (1440 px) opened at 390 and 320 px with a touch screen.
 * Every number and its label are whole and beside their mark, a highlight's words stay readable, the bar of the shared
 * notes is one line, the dock has only what reading needs, the numbers are easy to tap, and an open note is clear of
 * the bar and the dock. A desktop keeps what it had. Real Chromium. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createNotesDocument, serializeNotes } from "../format";
import type { Note, PlacementMode } from "../format";
import { encodeLink } from "../share";

interface Handle {
  state: string;
  getDocument(): { notes: Array<Record<string, unknown>> };
  getLink(): Promise<string | undefined>;
  importNotes(text: string): { ok: boolean; added: number };
}
type W = Window & { overlay?: Handle; __pointer?: (touchOnly: boolean) => void };
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

const HIGHLIGHTED = "Lumen keeps long articles readable on every screen. It remembers where you stopped";

let tryout: { url: string; close(): Promise<void> };
let browser: Browser;
let link: string;
const contexts: BrowserContext[] = [];

async function open(url: string, options: BrowserContextOptions, init?: () => void): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext(options);
  contexts.push(context);
  if (init) await context.addInitScript(init);
  await context.addInitScript(() => {
    if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto(url);
  await page.waitForFunction(() => (window as W).overlay !== undefined);
  return { page, errors };
}

/** The shared notes are on the page, all of them placed and shown (a note that waits for its anchor is there, and hidden). */
async function placed(page: Page, count = 4): Promise<void> {
  await page.locator(".bar").waitFor();
  await page.waitForFunction((want) => {
    const notes = [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll<HTMLElement>(".note")];
    return notes.length === want && notes.every((note) => !note.hidden && note.querySelector(".badge")!.getBoundingClientRect().width > 0);
  }, count);
}

const PHONE: BrowserContextOptions = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

/** The link (or another one, with `count` notes) on a phone of this size, its notes on the page. */
async function phone(width: number, height: number, { url = link, count = 4, ...more }: BrowserContextOptions & { url?: string; count?: number } = {}) {
  const opened = await open(url, { viewport: { width, height }, ...PHONE, ...more });
  await placed(opened.page, count);
  return opened;
}

/** A note with a box of this place and size on the first element `selector` finds, which was `width` px wide. What it recorded of the element is not what is there, so its label is the long one ("page changed here" too). */
function craft(id: string, selector: string, width: number, [x, y, w, h]: [number, number, number, number], mode: PlacementMode = "document"): Note {
  // (The mark's box is 4 px larger than the shape on every side: half its stroke, and a little.)
  const shape = { id: `${id}-shape`, type: "rect", x: x + 4, y: y + 4, width: w - 8, height: h - 8, style: { fill: "none", stroke: "#e5484d", strokeWidth: 3, strokeOpacity: 1, blendMode: "normal" } };
  return {
    id,
    kind: "drawing",
    comment: `A longer remark, to be read beside the mark: ${id}.`,
    createdAt: "2026-12-04T10:00:00.000Z",
    viewport: { width: 1440, height: 900, dpr: 1, scrollY: 0 },
    mode,
    target: { selectors: [{ type: "CssSelector", value: selector }], fingerprint: "t:000000", box: { x: 0, y: 0, width, height: 100 }, element: { tag: "div" } },
    shapes: [shape],
  } as unknown as Note;
}
const fileOf = (notes: Note[]): string => serializeNotes({ ...createNotesDocument({ url: "https://example.com/", exportedAt: "2026-12-04T10:00:00.000Z" }), notes });
const linkOf = async (notes: Note[]): Promise<string> => `${tryout.url}#doodl=${await encodeLink(fileOf(notes))}`;

/** The mark, the number and the label of each note, in document px. */
const parts = (page: Page) =>
  page.evaluate(() => {
    const plain = ({ left, top, right, bottom }: DOMRect) => ({ left, right, top: top + scrollY, bottom: bottom + scrollY });
    return [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note")].map((note) => ({
      mark: plain(note.querySelector("canvas")!.getBoundingClientRect()),
      pin: plain(note.querySelector(".badge")!.getBoundingClientRect()),
      tag: plain(note.querySelector(".tag")!.getBoundingClientRect()),
      says: note.querySelector(".tag")!.textContent,
    }));
  });
type NoteParts = Awaited<ReturnType<typeof parts>>[number];
type Part = NoteParts["pin"];
/** How far two boxes are from each other (below 0: they overlap). */
const distance = (a: Part, b: Part): number => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const dockButtons = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll<HTMLElement>(".dock button")].filter((button) => button.offsetWidth > 0).map((button) => button.className.replace(/^(quiet|primary) /, "")),
  );
const READING = ["notes-list", "show-text", "handoff"];
/** The idle bar, notes or none: whole, and up to 500 px wide (the rest is in its menu). */
const FULL = ["launcher", "undo", "redo", "notes-list", "show-text", "share", "handoff", "copy"];
const NARROW = ["launcher", "notes-list", "show-text", "handoff", "copy"];
/** What a pixel's fraction may do to a place (px). */
const ROUNDING = 0.5;

const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);

/** The boxes of the parts of the overlay that match, in viewport px (the ones that are shown). */
const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.evaluate(
    (s) =>
      [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(s)]
        .map((element) => element.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .map(({ left, top, right, bottom, width, height }) => ({ left, top, right, bottom, width, height })),
    selector,
  );
/** The notes' texts, once all of them are where they go: a text is made first, placed in the next frame, and once more when its size is known. */
async function texts(page: Page, count: number): Promise<Box[]> {
  const settled = () =>
    page.evaluate(async (want) => {
      const read = () =>
        [...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll<HTMLElement>(".label")].map((label) => {
          const { left, top, width, height } = label.getBoundingClientRect();
          return label.style.left && width > 0 ? [left, top, width, height].join() : "not placed";
        });
      const before = read();
      for (let frame = 0; frame < 3; frame++) await new Promise((done) => requestAnimationFrame(done));
      return before.length === want && !before.includes("not placed") && before.join("|") === read().join("|");
    }, count);
  await expect.poll(settled).toBe(true);
  return boxes(page, ".label");
}
const box = async (page: Page, selector: string): Promise<Box> => (await boxes(page, selector))[0]!;
const apart = (a: Box, b: Box): boolean => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

/** Two frames: the overlay answers a scroll or a resize in the next one. */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Scroll so that note `n` (from 1) has its number at this part of the window's height. */
async function bring(page: Page, n: number, part = 0.5): Promise<void> {
  await page
    .locator(".badge")
    .nth(n - 1)
    .evaluate((pin, at) => scrollTo({ top: pin.getBoundingClientRect().top + scrollY - innerHeight * at, behavior: "instant" }), part);
  await frames(page);
}

/** The filter on the first note's mark, the highlight, now. */
const highlightFilter = (page: Page) =>
  page
    .locator(".note canvas")
    .first()
    .evaluate((canvas) => getComputedStyle(canvas).filter);

/** The contrast between the darkest and the lightest pixel of the right half of the highlight's first line. */
async function contrast(page: Page): Promise<number> {
  const mark = await box(page, ".note canvas");
  const png = await page.screenshot({ clip: { x: mark.left + mark.width / 2, y: mark.top + 3, width: mark.width / 2 - 24, height: 14 } });
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, image.width, image.height);
    const linear = (value: number) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
    let [low, high] = [1, 0];
    for (let i = 0; i < px.length; i += 4) {
      const light = 0.2126 * linear(px[i]!) + 0.7152 * linear(px[i + 1]!) + 0.0722 * linear(px[i + 2]!);
      [low, high] = [Math.min(low, light), Math.max(high, light)];
    }
    return (high + 0.05) / (low + 0.05);
  }, png.toString("base64"));
}

beforeAll(async () => {
  const mod = await import(new URL("../../scripts/try.mjs", import.meta.url).href);
  tryout = await mod.startTry();
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });

  // The link, made on a desktop: a highlight, a box that begins left of its heading (at the page's edge on a phone), and
  // an oval and a box round one button, so that their numbers are close together.
  const { page } = await open(tryout.url, { viewport: { width: 1440, height: 900 } });
  const save = async (comment: string) => {
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
  };
  await page.keyboard.press("Alt+Shift+D");
  await waitState(page, "drawing");
  await page.locator('.dock [data-tool="highlight"]').click();
  await waitState(page, "highlighting");
  await page.evaluate((words) => {
    const text = document.querySelector("#intro p")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, words.length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  }, HIGHLIGHTED);
  await save("Is this true for every screen?");
  const drag = async (tool: string, from: [number, number], to: [number, number]) => {
    await page.keyboard.press("Alt+Shift+D");
    await page.locator(`.dock [data-tool="${tool}"]`).click();
    await waitState(page, "drawing");
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 8 });
    await page.mouse.up();
  };
  const title = (await page.locator("#intro h1").boundingBox())!;
  await drag("rect", [title.x - 44, title.y - 4], [title.x + 420, title.y + title.height + 2]);
  await save("Shorter, please.");
  const button = page.locator('[data-testid="free-cta"]');
  await button.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const b = (await button.boundingBox())!;
  await drag("ellipse", [b.x - 28, b.y - 28], [b.x + b.width + 28, b.y + b.height + 28]);
  await save("Say what happens next.");
  await drag("rect", [b.x - 2, b.y - 2], [b.x + b.width + 2, b.y + b.height + 2]);
  await save("A stronger colour.");
  link = (await page.evaluate(() => (window as W).overlay!.getLink()))!;
  expect(link).toContain("#doodl=");
});

afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
});

afterAll(async () => {
  await browser?.close();
  await tryout?.close();
});

for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const) {
  describe(`a shared link on a phone, ${width} px wide`, () => {
    it("shows every number and its label whole, beside its mark, with no sideways scroll, and no label on a highlight's words", async () => {
      const { page, errors } = await phone(width, height);
      const found = await parts(page);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      expect(found).toHaveLength(4);
      for (const { mark, pin, tag, says } of found) {
        expect(says).toBe("drawn at 1440 px");
        for (const part of [pin, tag]) {
          expect(part.left).toBeGreaterThanOrEqual(-ROUNDING);
          expect(part.right).toBeLessThanOrEqual(width + ROUNDING);
          expect(part.top).toBeGreaterThanOrEqual(-ROUNDING);
        }
        // The number touches its mark (a pixel or two), and the label is beside the number.
        expect(distance(mark, pin)).toBeLessThanOrEqual(3);
        expect(distance(pin, tag)).toBeLessThanOrEqual(8);
      }
      // The box that begins at the page's edge: its number would be cut off at its corner.
      expect(found[1]!.mark.left).toBeLessThan(9);
      // (The first 2 px of a line's box are the empty room over its letters.)
      const words = found[0]!;
      expect(words.tag.bottom).toBeLessThanOrEqual(words.mark.top + 2 + ROUNDING);
      expect(errors).toEqual([]);
    });

    it("keeps the number, the label and the text whole of a mark at each edge of the page, and turns the label where it does not fit", async () => {
      const empty = await open(tryout.url, { viewport: { width, height }, ...PHONE });
      const pageHeight = await empty.page.evaluate(() => document.documentElement.scrollHeight);
      // (The site's header begins at the page's corner and is as wide as the page: a place on it is a place on the page.)
      const at = (id: string, x: number, y: number) => craft(id, "header.site", width, [x, y, 60, 30]);
      const notes = [at("left", -6, 400), at("right", width - 5, 480), at("top", 195, 2), at("middle", 195, 300), at("bottom", 40, pageHeight - 5)];
      const { page, errors } = await phone(width, height, { url: await linkOf(notes), count: notes.length });
      const found = await parts(page);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      expect(found).toHaveLength(notes.length);
      for (const { mark, pin, tag, says } of found) {
        expect(says).toBe("page changed here · drawn at 1440 px");
        for (const part of [pin, tag]) {
          expect(part.left).toBeGreaterThanOrEqual(-ROUNDING);
          expect(part.right).toBeLessThanOrEqual(width + ROUNDING);
          expect(part.top).toBeGreaterThanOrEqual(-ROUNDING);
          expect(part.bottom).toBeLessThanOrEqual(pageHeight + ROUNDING);
        }
        expect(distance(mark, pin)).toBeLessThanOrEqual(3);
        expect(distance(pin, tag)).toBeLessThanOrEqual(8);
        expect(distance(pin, tag)).toBeGreaterThanOrEqual(0);
      }
      const [left, right, top, middle, bottom] = found as [NoteParts, NoteParts, NoteParts, NoteParts, NoteParts];
      // Each mark is where its number would be cut off on its corner.
      expect(left.mark.left).toBeLessThan(0);
      expect(width - right.mark.left).toBeLessThan(9);
      expect(top.mark.top).toBeLessThan(9);
      expect(pageHeight - bottom.mark.top).toBeLessThan(9);
      // The label is at the number's right, else at its left, else above it, else below it.
      expect(left.tag.left).toBeGreaterThan(left.pin.right);
      expect(right.tag.right).toBeLessThan(right.pin.left);
      expect(middle.tag.bottom).toBeLessThan(middle.pin.top);
      expect(top.tag.top).toBeGreaterThan(top.pin.bottom);

      await page.locator(".dock .show-text").tap();
      for (const text of await texts(page, notes.length)) {
        expect(text.left).toBeGreaterThanOrEqual(-ROUNDING);
        expect(text.right).toBeLessThanOrEqual(width + ROUNDING);
      }
      expect(errors).toEqual([]);
    });

    it("keeps the number, the label and the text whole while a table scrolls sideways, and lets them go with a mark that is gone", async () => {
      const mark: [number, number, number, number] = [10, 40, 128, 48];
      const notes = [craft("first", ".plan:nth-of-type(1)", 300, mark, "scroller"), craft("third", ".plan:nth-of-type(3)", 300, mark, "scroller")];
      const { page, errors } = await phone(width, height, { url: await linkOf(notes), count: 2 });
      await page.addStyleTag({ content: ".grid{display:flex!important;overflow-x:auto}.plan{flex:none;width:300px}" });
      await page.locator(".grid").evaluate((grid) => grid.scrollIntoView({ block: "center", behavior: "instant" }));
      await page.locator(".dock .show-text").tap();
      await texts(page, 2);
      const seen = (await page.locator(".grid").boundingBox())!;
      const [from, to] = [seen.x - ROUNDING, seen.x + seen.width + ROUNDING];
      /** The number, the label and the text of one note. */
      const of = async (n: 0 | 1) => [(await boxes(page, ".badge"))[n]!, (await boxes(page, ".tag"))[n]!, (await boxes(page, ".label"))[n]!];
      const whole = async (n: 0 | 1) => (await of(n)).map((part) => part.left >= from && part.right <= to);
      const scroll = (left: number) => page.locator(".grid").evaluate((grid, x) => grid.scrollTo({ left: x, behavior: "instant" }), left);

      await expect.poll(() => whole(0)).toEqual([true, true, true]);
      // The third plan is not in sight yet, and nothing of its note waits at the edge.
      await expect.poll(async () => (await of(1)).map((part) => part.left >= to - 1)).toEqual([true, true, true]);
      // The mark is half gone, with nothing else changed on the page.
      await scroll(60);
      await expect.poll(async () => (await boxes(page, ".note canvas"))[0]!.left).toBeLessThan(0);
      await expect.poll(() => whole(0)).toEqual([true, true, true]);
      // It is gone.
      await scroll(9999);
      await expect.poll(async () => (await of(0)).map((part) => part.right <= from + 1)).toEqual([true, true, true]);
      expect(errors).toEqual([]);
    });

    it("shares tap areas by where the numbers are on the screen, also between a fixed header and the page", async () => {
      const box: [number, number, number, number] = [200, 40, 60, 30];
      // On the screen, with the page scrolled by 1000 px, the second is 20 px under the first; in the page the third is.
      const notes = [craft("fixed", "header.site", width, box, "fixed"), craft("near", "main", width, [200, 1060, 60, 30]), craft("far", "main", width, [200, 60, 60, 30])];
      const { page, errors } = await phone(width, height, { url: await linkOf(notes), count: 3 });
      await page.addStyleTag({ content: "header.site{position:fixed!important;top:0;left:0;right:0}" });
      await page.evaluate(() => scrollTo({ top: 1000, behavior: "instant" }));
      // (Placed again, as after any change of the page.)
      await page.evaluate(() => document.body.classList.add("changed"));
      const taps = () => page.locator("doodl-notes .badge").evaluateAll((pins) => pins.map((pin) => (pin as HTMLElement).style.getPropertyValue("--tap")));
      await expect.poll(taps).toEqual(["-2px", "-2px", "-12px"]);
      expect(errors).toEqual([]);
    });

    it("says what is shown in one short line at the top", async () => {
      const { page } = await phone(width, height);
      const bar = await box(page, ".bar");
      expect(bar.height).toBeLessThanOrEqual(44);
      expect(bar.top).toBeLessThanOrEqual(8);
      expect(bar.left).toBeGreaterThanOrEqual(4);
      expect(bar.right).toBeLessThanOrEqual(width - 4);
      const inside = await boxes(page, ".bar > *");
      expect(inside).toHaveLength(3);
      const middle = (bar.top + bar.bottom) / 2;
      for (const part of inside) expect(Math.abs((part.top + part.bottom) / 2 - middle)).toBeLessThanOrEqual(1);
      // The whole sentence is still there for a screen reader.
      expect(await page.locator(".bar .shared").textContent()).toBe("Shared notes (4), read-only.");
      // Pressing a button moves nothing.
      const close = page.locator(".bar .close-shared");
      const was = await close.boundingBox();
      await page.locator(".dock .show-text").tap();
      expect(await close.boundingBox()).toEqual(was);
    });

    it("has only what reading needs in the dock, and the whole dock again when the shared notes are closed", async () => {
      const { page, errors } = await phone(width, height);
      expect(await dockButtons(page)).toEqual(READING);
      // Pressing them does not move or resize them.
      const before = await boxes(page, ".dock button");
      expect(before).toHaveLength(READING.length);
      await page.locator(".dock .show-text").tap();
      const shown = await texts(page, 4);
      expect(await boxes(page, ".dock button")).toEqual(before);
      // The note text is whole too.
      for (const text of shown) {
        expect(text.left).toBeGreaterThanOrEqual(-ROUNDING);
        expect(text.right).toBeLessThanOrEqual(width + ROUNDING);
      }
      // More: nothing for a keyboard.
      await page.locator(".dock .handoff").tap();
      expect(await page.locator(".menu .item > span").allTextContents()).toEqual(["Import notes…", "Minimize to a strip", "Dark mode"]);
      // The menu was for reading: it goes when the shared notes do.
      await page.locator(".bar .close-shared").tap();
      await page.locator(".bar").waitFor({ state: "hidden" });
      expect(await page.locator(".menu").count()).toBe(0);
      expect(await dockButtons(page)).toEqual(width > 500 ? FULL : NARROW);
      expect(errors).toEqual([]);
    });

    it("closes the menu when the shared notes are imported", async () => {
      const { page } = await phone(width, height);
      await page.locator(".dock .handoff").tap();
      await page.locator(".menu").waitFor();
      await page.locator(".bar .import-shared").tap();
      await page.locator(".bar").waitFor({ state: "hidden" });
      expect(await page.locator(".menu").count()).toBe(0);
      expect(await page.evaluate(() => (window as W).overlay!.getDocument().notes.length)).toBe(4);
    });

    it("does not start drawing, undo or redo by key while the notes are only read", async () => {
      const { page } = await phone(width, height);
      const own = () => page.evaluate(() => (window as W).overlay!.getDocument().notes.length);
      // A step of the person's own, which there is something to undo of.
      const file = fileOf([craft("own", "header.site", width, [200, 90, 60, 30])]);
      expect(await page.evaluate((text) => (window as W).overlay!.importNotes(text), file)).toMatchObject({ ok: true, added: 1 });
      await page.locator(".dock .notes-list").focus();
      await page.keyboard.press("Control+Z");
      await page.keyboard.press("Alt+Shift+D");
      expect(await own()).toBe(1);
      expect(await page.evaluate(() => (window as W).overlay!.state)).toBe("idle");
      expect(await dockButtons(page)).toEqual(READING);
      // With the shared notes closed the same keys work.
      await page.locator(".bar .close-shared").tap();
      await page.locator(".bar").waitFor({ state: "hidden" });
      await page.locator(".dock .notes-list").focus();
      await page.keyboard.press("Control+Z");
      expect(await own()).toBe(0);
      await page.keyboard.press("Alt+Shift+D");
      await waitState(page, "drawing");
    });

    it("gives each number a tap area of about 40 px, shared fairly where two are close, with the number as small as it was", async () => {
      const { page } = await phone(width, height);
      const reach = (n: number) =>
        page.evaluate((index) => {
          const root = document.querySelector("doodl-notes")!.shadowRoot!;
          const pin = root.querySelectorAll(".badge")[index]!;
          const r = pin.getBoundingClientRect();
          const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
          const far = (dx: number, dy: number) => {
            let at = 0;
            while (at < 60 && root.elementFromPoint(x + dx * (at + 1), y + dy * (at + 1)) === pin) at++;
            return at;
          };
          return { size: r.width, left: far(-1, 0), right: far(1, 0), up: far(0, -1), down: far(0, 1), x, y };
        }, n - 1);
      await bring(page, 1);
      const alone = await reach(1);
      expect(alone.size).toBe(18);
      expect(alone.left + alone.right).toBeGreaterThanOrEqual(Math.min(36, alone.x + 17));
      expect(alone.up + alone.down).toBeGreaterThanOrEqual(36);
      expect(alone.right).toBeLessThanOrEqual(21);
      await bring(page, 3);
      const [oval, inner] = [await reach(3), await reach(4)];
      const gap = Math.max(Math.abs(inner.x - oval.x), Math.abs(inner.y - oval.y));
      // They are close enough for two areas of 40 px to overlap, and far enough for each to be a number of its own.
      expect(gap).toBeGreaterThan(18);
      expect(gap).toBeLessThan(40);
      expect(oval.size).toBe(18);
      for (const [pin, id] of [
        [oval, 3],
        [inner, 4],
      ] as const) {
        expect(pin.left + pin.right).toBeGreaterThanOrEqual(gap - 3);
        expect(pin.up + pin.down).toBeGreaterThanOrEqual(gap - 3);
        // A tap just off the number, towards the other one, opens that note, not its neighbour.
        const off = gap / 2 - 1.5;
        await page.touchscreen.tap(pin.x + (id === 3 ? off : -off), pin.y + (id === 3 ? off : -off));
        await page.locator(".card").waitFor();
        expect(await page.locator(".card .name").textContent()).toBe(`Note ${id}`);
        await page.locator(".card .head-action").tap();
        await page.locator(".card").waitFor({ state: "detached" });
      }
    });

    for (const colorScheme of ["light", "dark"] as const) {
      it(`keeps the words of an opened highlight readable on a ${colorScheme} page`, async () => {
        const { page } = await phone(width, height, { colorScheme });
        if (colorScheme === "dark") await page.addStyleTag({ content: "body{background:#111!important;color:#eee!important}" });
        await bring(page, 1);
        const rest = await contrast(page);
        await page.locator(".badge").first().tap();
        await page.locator(".card").waitFor();
        await page.waitForTimeout(300);
        // The finger's hover stays on the number after a tap: this is the look that hid the words.
        expect(await highlightFilter(page)).toBe("brightness(0.8)");
        const opened = await contrast(page);
        // (It was about 1.4 with the words hidden.)
        expect(opened).toBeGreaterThanOrEqual(4.5);
        expect(opened).toBeGreaterThanOrEqual(rest * 0.8);
      });
    }

    it("opens a note inside the window, clear of the bar, the dock and its own mark, and its Close is easy to tap", async () => {
      const { page, errors } = await phone(width, height);
      for (const [n, part] of [
        [2, 0.2],
        [1, 0.5],
        [3, 0.7],
        [4, 0.3],
      ] as const) {
        await bring(page, n, part);
        await page
          .locator(".badge")
          .nth(n - 1)
          .tap();
        await page.locator(".card").waitFor();
        await page.waitForTimeout(250);
        const [card, bar, dock, close, mark] = [await box(page, ".card"), await box(page, ".bar"), await box(page, ".dock"), await box(page, ".card .head-action"), (await boxes(page, ".note canvas"))[n - 1]!];
        expect(card.left).toBeGreaterThanOrEqual(8);
        expect(card.right).toBeLessThanOrEqual(width - 8);
        expect(card.top).toBeGreaterThanOrEqual(8);
        expect(apart(card, bar)).toBe(true);
        expect(apart(card, dock)).toBe(true);
        expect(apart(card, mark)).toBe(true);
        expect(close.width).toBeGreaterThanOrEqual(44);
        expect(close.height).toBeGreaterThanOrEqual(44);
        // It stays clear of them while the page scrolls under it.
        await page.evaluate(
          () =>
            new Promise<void>((done) => {
              scrollBy({ top: 300, behavior: "instant" });
              // (The card follows in the next frame: until then it is where it was, which is clear of them too.)
              requestAnimationFrame(() => requestAnimationFrame(() => done()));
            }),
        );
        const later = await box(page, ".card");
        expect(apart(later, bar) && apart(later, dock)).toBe(true);
        await page.locator(".card .head-action").tap();
        await page.locator(".card").waitFor({ state: "detached" });
      }
      // From the list, which stays open: the note is brought to where nothing covers it.
      await page.locator(".dock .notes-list").tap();
      await page.locator(".list .pick").nth(2).tap();
      await page.locator(".card").waitFor();
      await expect
        .poll(async () => {
          const [card, list, bar, pin] = [await box(page, ".card"), await box(page, ".list"), await box(page, ".bar"), (await boxes(page, ".badge"))[2]!];
          return [apart(card, list), apart(card, bar), apart(card, pin), apart(pin, list)];
        })
        .toEqual([true, true, true, true]);
      expect(errors).toEqual([]);
    });

    it("keeps the dock and the bar off the notch and the home indicator, and still when the address bar folds away", async () => {
      const { page } = await phone(width, height);
      const [dock, bar] = [await box(page, ".dock"), await box(page, ".bar")];
      expect(height - dock.bottom).toBe(16);
      // The address bar folds away: the window gets taller, and the dock keeps its distance from the bottom.
      await page.setViewportSize({ width, height: height + 60 });
      await page.waitForFunction((want) => innerHeight === want, height + 60);
      await frames(page);
      const taller = await box(page, ".dock");
      expect([taller.left, height + 60 - taller.bottom, taller.width, taller.height]).toEqual([dock.left, 16, dock.width, dock.height]);
      expect(await box(page, ".bar")).toEqual(bar);
      await page.setViewportSize({ width, height });
      // A page that fills the whole screen (`viewport-fit=cover`) has these insets.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top: 47, bottom: 34 } } as never);
      await expect.poll(async () => [height - (await box(page, ".dock")).bottom, (await box(page, ".bar")).top]).toEqual([34 + 8, bar.top + 47]);
      // Its panels go with it, and a nudge moves it from where it is.
      await page.locator(".dock .notes-list").tap();
      expect((await box(page, ".list")).bottom).toBeLessThanOrEqual((await box(page, ".dock")).top);
      await page.locator(".dock .grip").focus();
      await page.keyboard.press("ArrowUp");
      await expect.poll(async () => height - (await box(page, ".dock")).bottom).toBe(34 + 8 + 16);
    });
  });
}

it("keeps the panels of a phone on its side below the notch", async () => {
  const { page } = await phone(640, 300);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top: 40, bottom: 21 } } as never);
  // The window (300) less the dock with its gap (44 + 8) and its distance from the bottom (21 + 8), the margin (8) and the notch (40).
  await expect.poll(() => page.locator(".stack").evaluate((stack) => Math.round(parseFloat(getComputedStyle(stack).maxHeight)))).toBe(300 - 52 - 29 - 8 - 40);
});

it.each([0, 1])("follows a tablet that gets a mouse, and loses it again (notes of the person's own: %i)", async (own) => {
  // (The browser has no way to change the pointer while a page is open: the question the overlay asks is answered here.)
  const { page, errors } = await open(link, { viewport: { width: 820, height: 1180 }, ...PHONE }, () => {
    const query = "(hover: none) and (pointer: coarse)";
    const real = window.matchMedia.bind(window);
    const answer = Object.assign(new EventTarget(), { media: query, matches: true, onchange: null });
    window.matchMedia = (asked: string) => (asked === query ? (answer as unknown as MediaQueryList) : real(asked));
    (window as W).__pointer = (touchOnly) => {
      answer.matches = touchOnly;
      answer.dispatchEvent(new Event("change"));
    };
  });
  await placed(page);
  if (own) {
    const file = fileOf([craft("own", "header.site", 820, [400, 10, 60, 30])]);
    expect(await page.evaluate((text) => (window as W).overlay!.importNotes(text), file)).toMatchObject({ ok: true, added: 1 });
    await placed(page, 5);
  }
  const pointer = (touchOnly: boolean) => page.evaluate((only) => (window as W).__pointer!(only), touchOnly);
  /** The number of the box that begins left of the page: whole on a small screen, on its corner elsewhere. */
  const pin = async () => (await boxes(page, ".badge"))[1]!.left;
  expect(await dockButtons(page)).toEqual(READING);
  expect(await pin()).toBeGreaterThanOrEqual(-ROUNDING);
  await page.locator(".dock .handoff").tap();
  await page.locator(".menu").waitFor();

  await pointer(false);
  expect(await page.locator(".menu").count()).toBe(0);
  // (The same buttons with notes of one's own and without.)
  await expect.poll(() => dockButtons(page)).toEqual(FULL);
  expect(await page.locator(".dock .copy").getAttribute("aria-disabled")).toBe(String(!own));
  await expect.poll(pin).toBeLessThan(-9);

  await pointer(true);
  await expect.poll(() => dockButtons(page)).toEqual(READING);
  await expect.poll(pin).toBeGreaterThanOrEqual(-ROUNDING);
  expect(errors).toEqual([]);
});

describe("a shared link where there is a mouse", () => {
  it("keeps the whole dock and the small numbers, also in a narrow window, where the bar is one line and the numbers are whole", async () => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const { page } = await open(link, { viewport });
      await placed(page);
      expect(await dockButtons(page)).toEqual(viewport.width > 500 ? FULL : NARROW);
      expect((await box(page, ".bar")).height).toBeLessThanOrEqual(44);
      expect(await page.locator(".badge").first().evaluate((pin) => getComputedStyle(pin, "::before").content)).toBe("none");
      const pins = await boxes(page, ".badge");
      expect(pins).toHaveLength(4);
      for (const pin of pins) expect(pin.left).toBeGreaterThanOrEqual(-ROUNDING);
    }
  });

  it("shows a highlight under the mouse a little darker, and its words stay readable", async () => {
    const { page } = await open(link, { viewport: { width: 1440, height: 900 } });
    await placed(page);
    await bring(page, 1);
    await page.mouse.move(5, 5);
    await expect.poll(() => highlightFilter(page)).toBe("none");
    const rest = await contrast(page);
    await page.locator(".badge").first().hover();
    await expect.poll(() => highlightFilter(page)).toBe("brightness(0.8)");
    // (One screen pixel to a CSS pixel: thin letters never reach their own colour, so the least is lower than on a phone.)
    expect(await contrast(page)).toBeGreaterThanOrEqual(Math.max(3, rest * 0.8));
    await page.mouse.move(5, 5);
    await expect.poll(() => highlightFilter(page)).toBe("none");
  });
});
