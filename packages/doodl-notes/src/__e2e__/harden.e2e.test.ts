/**
 * Stage 4 acceptance, in real Chromium with real input, at DPR 1 and 2: the `moved` and `lost` statuses, the
 * lost-notes panel, the "drawn at 1440 px" tag, the late-anchor retry, file export and import, and closed
 * shapes anchoring to what they enclose. See `vitest.e2e.config.ts` for how to run it.
 */
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parseNotes } from "../format";

interface Tryout {
  url: string;
  close(): Promise<void>;
}

// The same declaration as overlay.e2e.test.ts (all the e2e files merge into one global).
interface OverlayHandle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
  toggle(): void;
  unmount(): void;
}
declare global {
  interface Window {
    overlay?: OverlayHandle;
    __dashes?: number[][];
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

/** Records each time a canvas is given the lost notes' dash pattern (8 on, 6 off), so a test can tell a note was drawn dashed. */
const RECORD_DASHES = () => {
  window.__dashes = [];
  const native = CanvasRenderingContext2D.prototype.setLineDash;
  CanvasRenderingContext2D.prototype.setLineDash = function (segments: Iterable<number>) {
    const list = Array.from(segments);
    if (list.join() === "8,6") window.__dashes!.push(list);
    return native.call(this, list);
  };
};

for (const dpr of [1, 2]) {
  describe(`stage 4 at DPR ${dpr}`, () => {
    const contexts: BrowserContext[] = [];
    afterEach(async () => {
      await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
    });

    async function open(path = "", size = { width: 1440, height: 900 }, context?: BrowserContext) {
      const owned = context ?? (await browser.newContext({ viewport: size, deviceScaleFactor: dpr, acceptDownloads: true }));
      if (!context) contexts.push(owned);
      const page = await owned.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.addInitScript(RECORD_DASHES);
      await page.goto(new URL(path, tryout.url).href);
      await page.waitForFunction(() => window.overlay !== undefined);
      return { page, context: owned, errors };
    }

    const testid = (page: Page, id: string) => page.locator(`[data-testid="${id}"]`);
    const notes = (page: Page) => page.evaluate(() => window.overlay!.getDocument().notes);
    const state = (page: Page) => page.evaluate(() => window.overlay?.state);
    /** The agent brief, with each note's status computed now. */
    const brief = (page: Page) => page.evaluate(() => (window.overlay as unknown as { getBrief(): string }).getBrief());
    const dashes = (page: Page) => page.evaluate(() => window.__dashes!.length);
    /** How many notes of this kind the overlay shows. */
    const count = (page: Page, selector: string) =>
      page.evaluate((s) => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(s).length, selector);
    /** The "N notes" button: its text counts the notes; an amber dot says some are not on the page. */
    const notesLabel = async (page: Page) => (await page.locator(".notes-list").textContent())!.trim();
    /** Press an item of the dock's menu (the arrow, or the "⋯" when there are no notes). */
    async function menuItem(page: Page, selector: string): Promise<void> {
      await page.locator(".dock .handoff:visible, .dock .more:visible").click();
      await page.locator(`.menu ${selector}`).click();
    }
    /** After a note the session goes on (back to drawing): Esc ends it. */
    async function endSession(page: Page): Promise<void> {
      await page.waitForFunction(() => window.overlay?.state === "drawing");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => window.overlay?.state === "idle");
    }
    const waitCount = (page: Page, selector: string, n: number) =>
      page.waitForFunction(([s, want]) => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(s as string).length === want, [selector, n] as const);
    const tagText = (page: Page) =>
      page.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note .tag:not([hidden])")?.textContent ?? null);

    async function startDrawing(page: Page): Promise<void> {
      await page.keyboard.press("Alt+Shift+D");
      await page.waitForFunction(() => window.overlay?.state === "drawing");
    }

    /** Draw around an element, `grow` times its half-size, with the pen, the oval or the box tool. */
    async function drawAround(page: Page, target: Locator, tool: "pen" | "ellipse" | "rect" = "pen", grow = 1.4): Promise<void> {
      const box = (await target.boundingBox())!;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const rx = (box.width / 2) * grow;
      const ry = (box.height / 2) * grow;
      // (The tool chosen for one note stays chosen for the next: say which.)
      await page.locator(`button[data-tool="${tool === "pen" ? "freehand" : tool}"]`).click();
      if (tool === "pen") {
        await page.mouse.move(cx + rx, cy);
        await page.mouse.down();
        for (let i = 1; i <= 40; i++) {
          const angle = (i / 40) * Math.PI * 2;
          await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
        }
        await page.mouse.up();
      } else {
        // A drag cannot start outside the window (a button near the left edge of a phone-width page).
        const width = page.viewportSize()!.width;
        await page.mouse.move(Math.max(4, cx - rx), cy - ry);
        await page.mouse.down();
        await page.mouse.move(Math.min(width - 4, cx + rx), cy + ry, { steps: 8 });
        await page.mouse.up();
      }
      await page.waitForTimeout(50);
    }

    async function addNote(page: Page, target: Locator, comment: string, tool: "pen" | "ellipse" | "rect" = "pen", grow = 1.4): Promise<void> {
      // Mid-window: the toolbar sits along the top edge of the window.
      await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await startDrawing(page);
      await drawAround(page, target, tool, grow);
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      await page.locator(".comment textarea").type(comment);
      await page.locator('.comment button[type="submit"]').click();
      await endSession(page);
    }

    /** Wait until autosave holds this many notes of the path. */
    const saved = (page: Page, n = 1, path = "/") =>
      page.waitForFunction(
        ([key, want]) => JSON.parse(localStorage.getItem(key as string) ?? '{"notes":[]}').notes.length === want,
        [`doodl-notes:notes:${path}`, n] as const,
      );

    it("shows a note whose anchor text was edited as moved, with a page-changed mark, and exports it as moved", async () => {
      const { page, errors } = await open();
      const cta = testid(page, "pricing-cta");
      await addNote(page, cta, "Make this stand out");
      expect(await tagText(page)).toBeNull();

      await page.evaluate(() => {
        document.querySelector('[data-testid="pricing-cta"]')!.textContent = "Begin now";
      });
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note .tag:not([hidden])")?.textContent === "page changed here");
      // Still on the button, not listed as missing, not dashed.
      expect(await count(page, ".note.lost")).toBe(0);
      expect(await notesLabel(page)).toBe("1 note");
      const note = (await page.locator(".note canvas").boundingBox())!;
      const button = (await cta.boundingBox())!;
      expect(button.x + button.width / 2).toBeGreaterThan(note.x);
      expect(button.x + button.width / 2).toBeLessThan(note.x + note.width);
      expect(await brief(page)).toContain("- Status: moved (found by its selector, but the content there has changed)");
      expect(await dashes(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    it("shows a note whose anchor was removed as lost: dashed where it was drawn, listed in the panel, and still exported", async () => {
      const { page, errors } = await open();
      await addNote(page, testid(page, "pricing-cta"), "Make this stand out");
      await saved(page);
      const before = (await page.locator(".note canvas").boundingBox())!;

      await page.evaluate(() => document.querySelector('[data-testid="pricing-cta"]')!.remove());
      await waitCount(page, ".note.lost:not([hidden])", 1);
      // The Notes button says so, and the list tells which.
      await page.locator(".notes-list .warn").waitFor();
      expect(await page.locator(".notes-list").getAttribute("aria-label")).toBe("1 note on this page, 1 not found");
      await page.locator(".notes-list").click();
      await waitCount(page, ".list button", 1);
      expect(await page.locator(".list button").textContent()).toContain("Make this stand out");
      expect(await page.locator(".list button").textContent()).toContain("not found");
      await page.keyboard.press("Escape");
      // Drawn dashed, at the position it was recorded at.
      expect(await dashes(page)).toBeGreaterThan(0);
      const after = (await page.locator(".note.lost canvas").boundingBox())!;
      expect(Math.abs(after.x - before.x)).toBeLessThan(2);
      expect(Math.abs(after.y - before.y)).toBeLessThan(2);
      expect(await notes(page)).toHaveLength(1);

      // Never dropped: the brief and the file still hold it, as lost.
      expect(await brief(page)).toContain("- Status: lost");
      const [download] = await Promise.all([page.waitForEvent("download"), menuItem(page, ".download-notes")]);
      const file = parseNotes(await readFile((await download.path())!, "utf8"));
      expect(file.notes.map((note) => [note.comment, note.status])).toEqual([["Make this stand out", "lost"]]);

      // The anchor comes back: the note is back on it, and leaves the panel.
      await page.evaluate(() => {
        const b = document.createElement("button");
        b.className = "cta";
        b.dataset.testid = "pricing-cta";
        b.textContent = "Start free trial";
        document.querySelector(".plan:nth-child(2)")!.append(b);
      });
      await waitCount(page, ".note.lost", 0);
      await page.locator(".notes-list", { hasText: /^1 note$/ }).waitFor();
      await page.locator(".notes-list .warn").waitFor({ state: "hidden" });
      expect(await page.locator(".note:not([hidden])").count()).toBe(1);
      expect(errors).toEqual([]);
    });

    it("lists a note of a kind this version cannot show, and keeps it in the export", async () => {
      const { page, errors } = await open();
      await addNote(page, testid(page, "pricing-cta"), "Mine");
      await saved(page);
      await page.evaluate(() => {
        const doc = JSON.parse(localStorage.getItem("doodl-notes:notes:/")!);
        doc.notes.push({ ...doc.notes[0], id: "from-newer", kind: "sticker", comment: "Made by a newer doodl" });
        // A hostile file: the comment of a note of a newer kind is not checked, so it can be any value.
        doc.notes.push({ ...doc.notes[0], id: "hostile", kind: "sticker", comment: { toString: 1 } });
        localStorage.setItem("doodl-notes:notes:/", JSON.stringify(doc));
      });
      await page.reload();
      await page.waitForFunction(() => window.overlay !== undefined);
      // One note of ours and two of a newer kind: all three are counted, and the two are told in the list (not clickable).
      await page.locator(".notes-list", { hasText: /^3 notes$/ }).click();
      await waitCount(page, ".list p", 2);
      expect(await page.locator(".list p").first().textContent()).toContain("made by a newer doodl, can't show");
      expect(await page.locator(".list p").nth(1).textContent()).toBe(" (made by a newer doodl, can't show)");
      expect(await page.locator(".list button").count()).toBe(1);
      await page.keyboard.press("Escape");
      expect(await page.locator(".note:not([hidden])").count()).toBe(1);
      // The overlay still works: it takes another note, and its dock and state are intact.
      expect(await state(page)).toBe("idle");
      const [download] = await Promise.all([page.waitForEvent("download"), menuItem(page, ".download-notes")]);
      const raw = JSON.parse(await readFile((await download.path())!, "utf8"));
      expect(raw.notes.map((note: { id: string }) => note.id)).toEqual(expect.arrayContaining(["from-newer", "hostile"]));
      expect(errors).toEqual([]);
    });

    it("finds an anchor that only exists after the page's script ran, and counts a note as lost only after the retry", async () => {
      const { page, context } = await open();
      await addNote(page, testid(page, "pricing-cta"), "On the late button");
      await saved(page);

      // The button arrives after 800 ms: inside the grace period, so the note is never shown as lost or listed.
      const late = await open("?late=800", undefined, context);
      expect(await testid(late.page, "pricing-cta").count()).toBe(0);
      await waitCount(late.page, ".note", 1);
      expect(await count(late.page, ".note:not([hidden])")).toBe(0);
      expect(await notesLabel(late.page)).toBe("1 note");
      await waitCount(late.page, ".note:not([hidden])", 1);
      expect(await count(late.page, ".note.lost")).toBe(0);
      expect(await notesLabel(late.page)).toBe("1 note");
      expect(await late.page.locator(".notes-list .warn").isVisible()).toBe(false);
      expect(await brief(late.page)).toContain("- Status: exact");
      const note = (await late.page.locator(".note canvas").boundingBox())!;
      const button = (await testid(late.page, "pricing-cta").boundingBox())!;
      expect(button.y + button.height / 2).toBeGreaterThan(note.y);
      expect(button.y + button.height / 2).toBeLessThan(note.y + note.height);
      expect(await dashes(late.page)).toBe(0);
      expect(late.errors).toEqual([]);

      // After about 2 s it counts as lost (listed, dashed); when the button finally arrives it is found again.
      const later = await open("?late=3500", undefined, context);
      await waitCount(later.page, ".note.lost:not([hidden])", 1);
      await later.page.locator(".notes-list .warn").waitFor();
      expect(await later.page.locator(".notes-list").getAttribute("aria-label")).toBe("1 note on this page, 1 not found");
      expect(await dashes(later.page)).toBeGreaterThan(0);
      await waitCount(later.page, ".note.lost", 0);
      await later.page.locator(".notes-list .warn").waitFor({ state: "hidden" });
      expect(await count(later.page, ".note:not([hidden])")).toBe(1);
      expect(later.errors).toEqual([]);
    }, 60_000);

    it('tags a note viewed on the other side of 640 px: "drawn at 1440 px" at 390, and "drawn at 390 px" at 1440', async () => {
      const wide = await open();
      await addNote(wide.page, testid(wide.page, "pricing-cta"), "Drawn wide");
      expect(await tagText(wide.page)).toBeNull();
      await wide.page.setViewportSize({ width: 390, height: 844 });
      await testid(wide.page, "pricing-cta").scrollIntoViewIfNeeded();
      await wide.page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note .tag:not([hidden])")?.textContent === "drawn at 1440 px");
      await wide.page.setViewportSize({ width: 1000, height: 900 });
      await wide.page.waitForFunction(() => !document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note .tag:not([hidden])"));
      expect(wide.errors).toEqual([]);

      const narrow = await open("", { width: 390, height: 844 });
      await addNote(narrow.page, testid(narrow.page, "pricing-cta"), "Drawn narrow");
      expect(await tagText(narrow.page)).toBeNull();
      await narrow.page.setViewportSize({ width: 1440, height: 900 });
      await testid(narrow.page, "pricing-cta").scrollIntoViewIfNeeded();
      await narrow.page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note .tag:not([hidden])")?.textContent === "drawn at 390 px");
      expect(narrow.errors).toEqual([]);
    });

    it("round-trips through a file: export, clear storage, import, and the notes are back; says why when it cannot import", async () => {
      const { page, errors } = await open();
      await addNote(page, testid(page, "pricing-cta"), "Make this stand out");
      await addNote(page, testid(page, "team-cta"), "Rename to Contact sales");
      await saved(page, 2);
      const original = await notes(page);
      const [download] = await Promise.all([page.waitForEvent("download"), menuItem(page, ".download-notes")]);
      const filePath = (await download.path())!;

      // Clear the page's storage and reload: nothing left.
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.waitForFunction(() => window.overlay !== undefined);
      expect(await notes(page)).toEqual([]);
      // With no notes the menu holds no download.
      await page.locator(".dock .more").click();
      expect(await page.locator(".menu .download-notes").count()).toBe(0);
      await page.keyboard.press("Escape");

      // Import it with the file picker.
      await menuItem(page, ".import-notes");
      await page.waitForFunction(() => window.overlay?.state === "importing");
      await page.locator(".import input[type=file]").setInputFiles(filePath);
      await page.waitForFunction(() => window.overlay?.state === "idle");
      expect(await page.locator(".toast").textContent()).toBe("Imported 2 notes.");
      const restored = await notes(page);
      expect(restored.map((note) => [note.id, note.comment])).toEqual(original.map((note) => [note.id, note.comment]));
      await waitCount(page, ".note:not([hidden])", 2);
      expect(await brief(page)).toContain("- Notes: 2 (2 exact)");
      // Autosaved, so they survive a reload.
      await saved(page, 2);
      await page.reload();
      await page.waitForFunction(() => window.overlay !== undefined);
      expect((await notes(page)).map((note) => note.id)).toEqual(original.map((note) => note.id));

      // Pasting the same text again adds nothing, and says so.
      const text = await readFile(filePath, "utf8");
      await menuItem(page, ".import-notes");
      await page.locator(".import textarea").fill(text);
      await page.locator('.import button[type="submit"]').click();
      await page.waitForFunction(() => window.overlay?.state === "idle");
      expect(await page.locator(".toast").textContent()).toBe("Nothing new to import.");
      expect(await notes(page)).toHaveLength(2);

      // Something that is not a notes file stays open with a clear message, and changes nothing.
      await menuItem(page, ".import-notes");
      await page.locator(".import textarea").fill("{ not json");
      await page.locator('.import button[type="submit"]').click();
      expect(await page.locator(".import .status").textContent()).toBe("Could not import: Not a notes file: the text is not valid JSON.");
      await page.locator(".import textarea").fill(JSON.stringify({ format: "other", version: 1 }));
      await page.locator('.import button[type="submit"]').click();
      expect(await page.locator(".import .status").textContent()).toMatch(/^Could not import: Not a doodl notes file: expected format "doodl.notes", found "other"\./);
      expect(await state(page)).toBe("importing");
      // Escape closes the panel.
      await page.keyboard.press("Escape");
      expect(await state(page)).toBe("idle");
      expect(await count(page, ".import")).toBe(0);
      expect(await notes(page)).toHaveLength(2);

      // A note with an id that is already here but different keeps yours, and says which.
      const edited = JSON.parse(text);
      edited.notes[1].comment = "Edited in the file";
      await menuItem(page, ".import-notes");
      await page.locator(".import textarea").fill(JSON.stringify(edited));
      await page.locator('.import button[type="submit"]').click();
      await page.waitForFunction(() => window.overlay?.state === "idle");
      expect(await page.locator(".toast").textContent()).toBe("Nothing new to import. Kept your 1 note: the file has others with the same id.");
      expect((await notes(page))[1]!.comment).toBe("Rename to Contact sales");
      expect(errors).toEqual([]);
    });

    for (const [tool, label] of [
      ["pen", "a loose pen loop"],
      ["ellipse", "a loose oval"],
      ["rect", "a loose box"],
    ] as const) {
      for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        it(`anchors ${label} around a button to the button, at ${size.width} px`, async () => {
          const { page, errors } = await open("", size);
          await addNote(page, testid(page, "pricing-cta"), "Make this stand out", tool, 1.8);
          const [note] = await notes(page);
          expect(note!.target.element.tag).toBe("button");
          expect(note!.target.selectors[0].value).toContain("pricing-cta");
          expect(note!.words).toContain("Start free trial");
          // It resolves to the button again after a reload.
          await saved(page);
          await page.reload();
          await page.waitForFunction(() => window.overlay !== undefined);
          await waitCount(page, ".note:not([hidden])", 1);
          expect(await brief(page)).toContain("- Status: exact");
          expect(errors).toEqual([]);
        });
      }
    }
  });
}
