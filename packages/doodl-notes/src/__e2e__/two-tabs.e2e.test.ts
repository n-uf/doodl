/**
 * Tabs on one page keep each other's notes, in real Chromium with real input and several pages in one browser context
 * (they share one saved copy): a note added in one tab, changed in another and deleted in a third ends the same in all of
 * them and in storage; what another tab saved shows by itself, never in the middle of a press, a drag or typed text; what
 * is written is merged also while something is going on; undo undoes only what was done in its tab; and the awkward cases
 * (saves at nearly the same time, storage cleared or full, a file of an older version, a tab brought back) lose nothing and
 * do not save back and forth. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  getDocument(): { notes: Array<Record<string, unknown>> };
  getBrief(): string;
  importNotes(text: string): { ok: boolean; added: number; message: string };
}
type W = Window & { overlay?: Handle; __writes?: number; __merges?: number; __full?: boolean; __refused?: number };

const KEY = "doodl-notes:notes:/";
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

describe("tabs on one page keep each other's notes", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  /** `count` tabs of the pricing page in one context; each counts what it writes to the notes' storage (and can be made to refuse). */
  async function open(count = 2) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    await context.addInitScript(() => {
      if (localStorage.getItem("doodl-notes:settings") === null) localStorage.setItem("doodl-notes:settings", JSON.stringify({ hint: true }));
      const set = Storage.prototype.setItem;
      const w = window as unknown as { __writes: number; __full: boolean; __refused: number };
      w.__writes = 0;
      w.__refused = 0;
      // A merge reads the saved notes, which is one parse of a notes file: count those.
      const w2 = window as unknown as { __merges: number };
      w2.__merges = 0;
      const parse = JSON.parse;
      JSON.parse = function (this: unknown, text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) {
        if (typeof text === "string" && text.startsWith('{"format":"doodl.notes"')) w2.__merges++;
        return parse.call(this, text, reviver);
      } as typeof JSON.parse;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key.startsWith("doodl-notes:notes:")) {
          if (w.__full) {
            w.__refused++;
            throw new DOMException("full", "QuotaExceededError");
          }
          w.__writes++;
        }
        return set.call(this, key, value);
      };
    });
    const pages: Page[] = [];
    const errors: string[] = [];
    for (let i = 0; i < count; i++) {
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("console", (message) => message.type() === "error" && !/QuotaExceeded|full/i.test(message.text()) && errors.push(message.text()));
      await page.goto(tryout.url);
      await page.waitForFunction(() => (window as W).overlay !== undefined);
      await page.locator('[data-testid="pricing-cta"]').evaluate((element) => element.scrollIntoView({ block: "center" }));
      pages.push(page);
    }
    return { context, pages, errors };
  }

  /** (Polling by time, not by frame: a tab behind another paints no frames.) */
  const POLL = { polling: 100 };
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want, POLL);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  const comments = async (page: Page) => (await notes(page)).map((note) => note.comment as string);
  /** The notes' comments in storage, sorted (the order is not what these tests are about). */
  const stored = (page: Page) =>
    page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw === null ? null : (JSON.parse(raw).notes as Array<{ comment: string }>).map((note) => note.comment).sort();
    }, KEY);
  /** Storage comes to hold exactly these comments (in any order). */
  const waitStored = (page: Page, want: string[]) =>
    page.waitForFunction(([key, expected]) => JSON.stringify((JSON.parse(localStorage.getItem(key as string) ?? '{"notes":[]}').notes as Array<{ comment: string }>).map((n) => n.comment).sort()) === JSON.stringify(expected), [KEY, [...want].sort()] as const, { timeout: 6000, ...POLL });
  const writes = (page: Page) => page.evaluate(() => (window as W).__writes!);
  /** Every page shows exactly these comments (in any order), and so does storage, by itself. */
  async function converge(pages: Page[], want: string[], extra: string[] = []): Promise<void> {
    const sorted = [...want].sort();
    try {
      for (const page of pages)
        await page.waitForFunction((expected) => JSON.stringify((window as W).overlay!.getDocument().notes.map((n) => n.comment as string).sort()) === JSON.stringify(expected), sorted, { timeout: 8000, ...POLL });
      await waitStored(pages[0]!, [...sorted, ...extra]);
    } catch (error) {
      const seen = await Promise.all(pages.map(async (page) => `${JSON.stringify((await comments(page)).sort())} (${await page.evaluate(() => (window as W).overlay!.state)})`));
      throw new Error(`wanted ${JSON.stringify(sorted)}; the tabs show ${seen.join(" | ")}; storage has ${JSON.stringify(await stored(pages[0]!))}`, { cause: error });
    }
  }

  const target = (page: Page, which: "free" | "team" | "pricing"): Locator => page.locator(`[data-testid="${which}-cta"]`);
  async function startAdding(page: Page): Promise<void> {
    await page.bringToFront();
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
    await page.locator('.dock [data-tool="rect"]').click();
  }
  async function around(locator: Locator, pad = 12) {
    const r = (await locator.boundingBox())!;
    return { x1: r.x - pad, y1: r.y - pad, x2: r.x + r.width + pad, y2: r.y + r.height + pad };
  }
  /** One rectangle round a button, the comment box open (the mouse may be left down). */
  async function mark(page: Page, which: "free" | "team" | "pricing" | number, release = true): Promise<void> {
    // (A number is a slot in a row of empty page, clear of the marks of the other slots.)
    const c = typeof which === "number" ? { x1: 40 + (which % 20) * 60, y1: 740 + Math.floor(which / 20) * 70, x2: 80 + (which % 20) * 60, y2: 770 + Math.floor(which / 20) * 70 } : await around(target(page, which));
    await page.mouse.move(c.x1, c.y1);
    await page.mouse.down();
    await page.mouse.move(c.x2, c.y2, { steps: 8 });
    if (release) {
      await page.mouse.up();
      await waitState(page, "commenting");
    }
  }
  /** A note with this comment on a button, the session ended. */
  async function addNote(page: Page, which: "free" | "team" | "pricing" | number, comment: string): Promise<void> {
    await startAdding(page);
    await mark(page, which);
    await page.keyboard.type(comment);
    await page.keyboard.press("Escape");
    await waitState(page, "drawing");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
  }
  /** The note to work on went away (another tab's deletion was shown a moment ago). */
  class Gone extends Error {}
  async function indexOf(page: Page, comment: string): Promise<number> {
    const at = (await comments(page)).indexOf(comment);
    if (at < 0) throw new Gone(`"${comment}" is not in this tab`);
    return at;
  }
  const badge = async (page: Page, comment: string): Promise<string> => {
    await page.bringToFront();
    // (The badge shows the note's number; the pins are not in the notes' order in the page after an undo.)
    const at = await indexOf(page, comment);
    try {
      await page.locator(".badge", { hasText: new RegExp(`^${at + 1}$`) }).dispatchEvent("click", undefined, { timeout: 5000 });
      await page.locator(".card").waitFor({ timeout: 5000 });
    } catch (error) {
      const seen = await page.evaluate(() => [[...document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".badge")].map((b) => b.textContent), (window as W).overlay!.getDocument().notes.map((n) => n.comment), (window as W).overlay!.state]);
      throw new Error(`no badge ${at + 1} opened "${comment}": badges ${JSON.stringify(seen[0])}, notes ${JSON.stringify(seen[1])}, ${seen[2]}`, { cause: error });
    }
    // What the open note reads (the page does not change under an open note, so this is the note that was opened).
    return ((await page.locator(".card .text").textContent()) ?? "").trim();
  };
  /** Open the note, change its text (`text`: the new one, from what the opened note reads), close it. Resolves to what the note read. */
  async function editNote(page: Page, comment: string, text: string | ((was: string) => string)): Promise<string> {
    const was = await badge(page, comment);
    await page.locator(".card .text").click();
    await page.locator(".card textarea").fill(typeof text === "string" ? text : text(was));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    return was;
  }
  async function deleteNote(page: Page, comment: string): Promise<string> {
    const was = await badge(page, comment);
    await page.locator(".card .danger").click();
    await waitState(page, "idle");
    return was;
  }
  const undoButton = (page: Page) => page.locator(".dock .undo:visible");
  const redoButton = (page: Page) => page.locator(".dock .redo:visible");

  it("a note added in one tab, changed in another and deleted in a third ends the same in all three and in storage", async () => {
    const { pages, errors } = await open(3);
    const [one, two, three] = pages as [Page, Page, Page];
    await addNote(one, "free", "Free note");
    await addNote(one, "team", "Team note");
    await addNote(one, "pricing", "Pricing note");
    // The others show them by themselves (no reload).
    await converge(pages, ["Free note", "Team note", "Pricing note"]);

    // At nearly the same time: tab two changes one, tab three deletes another, tab one adds a new one.
    await editNote(two, "Free note", "Free changed in two");
    await deleteNote(three, "Team note");
    await converge(pages, ["Free changed in two", "Pricing note"]);
    await addNote(one, "team", "New in one");
    await converge(pages, ["Free changed in two", "Pricing note", "New in one"]);

    // The list of deleted notes is in storage and in no document, brief or file the person takes out.
    const deletedId = await one.evaluate((key) => Object.keys(JSON.parse(localStorage.getItem(key)!).deleted)[0]!, KEY);
    expect(deletedId.length).toBeGreaterThan(0);
    expect(JSON.stringify(await one.evaluate(() => (window as W).overlay!.getDocument()))).not.toMatch(new RegExp(`"deleted"|${deletedId}`));
    expect(await one.evaluate(() => (window as W).overlay!.getBrief())).not.toContain(deletedId);

    // And it stays: nothing is saved back and forth once they agree.
    const before = await Promise.all(pages.map(writes));
    await one.waitForTimeout(1500);
    expect(await Promise.all(pages.map(writes))).toEqual(before);
    expect(errors).toEqual([]);
  });

  it("taking in what another tab saved does not make a tab save", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Only one writes");
    await converge(pages, ["Only one writes"]);
    await two.waitForTimeout(1200);
    expect(await writes(two)).toBe(0);
    expect(errors).toEqual([]);
  });

  it("types in one tab through several autosaves while another adds, changes and deletes: nothing of the other's is lost in storage", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Free note");
    await addNote(one, "team", "Team note");
    await converge(pages, ["Free note", "Team note"]);

    await badge(one, "Free note");
    await one.locator(".card .text").click();
    await one.locator(".card textarea").fill("");
    await one.keyboard.type("typing", { delay: 20 });
    await waitStored(one, ["typing", "Team note"]);
    // Tab two works meanwhile.
    await addNote(two, "pricing", "Pricing from two");
    await editNote(two, "Team note", "Team changed in two");
    await one.bringToFront();
    await one.keyboard.type(" more", { delay: 20 });
    // Storage has the typed text and all of tab two's work, though the box is still open and typing goes on.
    await waitStored(one, ["Pricing from two", "Team changed in two", "typing more"]);
    await deleteNote(two, "Team changed in two");
    await one.bringToFront();
    await one.keyboard.type(" and more", { delay: 20 });
    await waitStored(one, ["Pricing from two", "typing more and more"]);
    // Nothing was shown in the middle of it: the text is as typed, with the caret and the focus where they were.
    expect(await one.locator(".card textarea").inputValue()).toBe("typing more and more");
    expect(await one.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.localName)).toBe("textarea");
    expect(await comments(one)).toEqual(["typing more and more", "Team note"]);
    // It shows when the box is closed.
    await one.keyboard.press("Escape");
    await one.keyboard.press("Escape");
    await waitState(one, "idle");
    await converge(pages, ["typing more and more", "Pricing from two"]);
    expect(errors).toEqual([]);
  });

  it("typing in a note that another tab deleted: the typed text wins, and the note comes back in the other tab", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Doomed");
    await converge(pages, ["Doomed"]);
    await badge(one, "Doomed");
    await one.locator(".card .text").click();
    await one.locator(".card textarea").fill("Doomed but typed on");
    await waitStored(one, ["Doomed but typed on"]);
    await deleteNote(two, "Doomed but typed on");
    await one.bringToFront();
    await one.keyboard.type(" and on", { delay: 20 });
    await waitStored(one, ["Doomed but typed on and on"]);
    expect(await one.locator(".card textarea").inputValue()).toBe("Doomed but typed on and on");
    await one.keyboard.press("Escape");
    await one.keyboard.press("Escape");
    await converge(pages, ["Doomed but typed on and on"]);
    expect(errors).toEqual([]);
  });

  it("shows what another tab saved only when nothing is pressed or dragged, and writes meanwhile", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Free note");
    await converge(pages, ["Free note"]);
    // Tab one has a mark half drawn (the mouse is down).
    await startAdding(one);
    await mark(one, "team", false);
    await addNote(two, "pricing", "From two");
    await waitStored(one, ["Free note", "From two"]);
    await one.waitForTimeout(600);
    expect(await comments(one)).toEqual(["Free note"]);
    // The mark ends: its comment box is open, which is not the time either.
    await one.bringToFront();
    await one.mouse.up();
    await waitState(one, "commenting");
    await one.keyboard.type("Team from one");
    await waitStored(one, ["Free note", "From two", "Team from one"]);
    expect(await comments(one)).toEqual(["Free note", "Team from one"]);
    await one.keyboard.press("Escape");
    await waitState(one, "drawing");
    await one.keyboard.press("Escape");
    await waitState(one, "idle");
    await converge(pages, ["Free note", "From two", "Team from one"]);
    expect(errors).toEqual([]);
  });

  it("undoes only what was done in this tab, and redoes it", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Added in one");
    await converge(pages, ["Added in one"]);
    await addNote(two, "pricing", "Added in two");
    await converge(pages, ["Added in one", "Added in two"]);
    await one.bringToFront();
    await one.keyboard.press("Alt+Shift+D");
    await waitState(one, "drawing");
    await undoButton(one).click();
    await converge(pages, ["Added in two"]);
    await redoButton(one).click();
    await converge(pages, ["Added in one", "Added in two"]);
    // A deletion made here is undone here, and the other tab's note stays.
    await one.keyboard.press("Escape");
    await waitState(one, "idle");
    await deleteNote(one, "Added in one");
    await converge(pages, ["Added in two"]);
    await one.bringToFront();
    await one.keyboard.press("Alt+Shift+D");
    await waitState(one, "drawing");
    await undoButton(one).click();
    await converge(pages, ["Added in one", "Added in two"]);
    expect(errors).toEqual([]);
  });

  it("a note changed in one tab and deleted in the other is kept as changed", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Contested");
    await converge(pages, ["Contested"]);
    // Tab one has the note open and types; tab two deletes it.
    await badge(one, "Contested");
    await one.locator(".card .text").click();
    await deleteNote(two, "Contested");
    await one.locator(".card textarea").fill("Contested and kept");
    await one.keyboard.press("Escape");
    await one.keyboard.press("Escape");
    await converge(pages, ["Contested and kept"]);
    expect(errors).toEqual([]);
  });

  it("keeps this tab's notes when storage is cleared, and writes them with the next save", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Survivor");
    await converge(pages, ["Survivor"]);
    await two.evaluate(() => localStorage.clear());
    await one.waitForTimeout(600);
    expect(await comments(one)).toEqual(["Survivor"]);
    expect(await comments(two)).toEqual(["Survivor"]);
    await addNote(one, "team", "After the clear");
    await converge(pages, ["Survivor", "After the clear"]);
    expect(errors).toEqual([]);
  });

  it("a full storage fails the save without losing the notes, and the next save after it writes them all", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Before it filled");
    await converge(pages, ["Before it filled"]);
    await one.evaluate(() => ((window as W).__full = true));
    await addNote(one, "team", "While full");
    await one.waitForFunction(() => (window as W).__refused! > 0, undefined, POLL);
    expect(await comments(one)).toEqual(["Before it filled", "While full"]);
    expect(await stored(two)).toEqual(["Before it filled"]);
    await one.bringToFront();
    await one.evaluate(() => ((window as W).__full = false));
    await addNote(one, "pricing", "After it emptied");
    await converge(pages, ["Before it filled", "While full", "After it emptied"]);
    expect(errors).toEqual([]);
  });

  it("a file of an older version (no list of deleted notes) wipes no notes: what it lacks is kept and written back with the list", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Kept");
    await addNote(one, "team", "Not known to the old version");
    await converge(pages, ["Kept", "Not known to the old version"]);
    // What a tab of an older doodl-notes writes: its own notes only, and no list.
    const old = await two.evaluate((key) => {
      const doc = JSON.parse(localStorage.getItem(key)!);
      delete doc.deleted;
      doc.notes = doc.notes.filter((n: { comment: string }) => n.comment === "Kept");
      return JSON.stringify(doc);
    }, KEY);
    await two.evaluate(([key, text]) => localStorage.setItem(key as string, text as string), [KEY, old] as const);
    // Both tabs still have both notes, and the saved copy has them again, with a list.
    await converge(pages, ["Kept", "Not known to the old version"]);
    expect(await one.evaluate((key) => JSON.parse(localStorage.getItem(key)!).deleted, KEY)).toEqual({});
    expect(errors).toEqual([]);
  });

  it("while a note's box is open and the other tab saved, what this tab saved is not taken for the other tab's work", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "one");
    await converge(pages, ["one"]);
    await badge(one, "one");
    await one.locator(".card .text").click();
    // Tab two adds a note, so that something waits to be shown in tab one while the box is open.
    await addNote(two, "team", "From two");
    await waitStored(one, ["one", "From two"]);
    await one.bringToFront();
    await one.keyboard.type(" SECRET", { delay: 20 });
    await waitStored(one, ["one SECRET", "From two"]);
    // The words are taken out again: the saved copy follows (it does not keep the older words).
    for (let i = 0; i < " SECRET".length; i++) await one.keyboard.press("Backspace");
    await waitStored(one, ["one", "From two"]);
    await one.waitForTimeout(1200);
    expect(await stored(one)).toEqual(["From two", "one"]);
    // And a note deleted from its open box stays deleted, in every tab and in storage.
    await one.keyboard.type(" and more", { delay: 20 });
    await waitStored(one, ["one and more", "From two"]);
    await one.locator(".card .danger").click();
    await waitState(one, "idle");
    await one.waitForTimeout(1500);
    await converge(pages, ["From two"]);
    expect(errors).toEqual([]);
  });

  it("merges and saves notes of a kind this version cannot show", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "Plain note");
    await converge(pages, ["Plain note"]);
    const file = await one.evaluate(() => {
      const doc = (window as W).overlay!.getDocument();
      return JSON.stringify({ ...doc, notes: [{ ...doc.notes[0], id: "later-1", kind: "sticker", comment: "From a newer doodl" }] });
    });
    expect((await one.evaluate((text) => (window as W).overlay!.importNotes(text), file)).added).toBe(1);
    const unsupported = (page: Page) => page.evaluate(() => ((window as W).overlay!.getDocument() as { unsupported?: unknown[] }).unsupported?.length ?? 0);
    // It is saved (develop wrote nothing for it), the other tab shows it by itself, and a reload keeps it.
    await one.waitForFunction((key) => localStorage.getItem(key)?.includes("later-1"), KEY, POLL);
    await two.waitForFunction(() => ((window as W).overlay!.getDocument() as { unsupported?: unknown[] }).unsupported?.length === 1, undefined, POLL);
    await addNote(two, "team", "Added in two");
    // (The saved notes list the one of a newer kind too.)
    await converge(pages, ["Plain note", "Added in two"], ["From a newer doodl"]);
    expect([await unsupported(one), await unsupported(two)]).toEqual([1, 1]);
    expect(await one.evaluate((key) => localStorage.getItem(key)!.includes("later-1"), KEY)).toBe(true);
    await one.reload();
    await one.waitForFunction(() => (window as W).overlay !== undefined);
    expect(await unsupported(one)).toBe(1);
    expect(errors).toEqual([]);
  });

  it("merges only for this page's saved notes: a site writing to other keys causes none, and a box that waits does not poll storage", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    // (The checks below read storage in tab two: reading it in tab one would be counted as a merge there.)
    await addNote(one, "free", "First");
    await converge([two, one], ["First"]);
    const merges = (page: Page) => page.evaluate(() => (window as W).__merges!);
    const before = await merges(one);
    await two.evaluate(() => {
      for (let i = 0; i < 30; i++) localStorage.setItem("site:ticker", String(i));
    });
    await one.waitForTimeout(600);
    expect(await merges(one)).toBe(before);
    // The tab shown again with nothing new: nothing to merge either.
    await one.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(await merges(one)).toBe(before);
    // One save in the other tab is one merge here.
    const savesBefore = await writes(two);
    await addNote(two, "team", "Second");
    await converge([two, one], ["First", "Second"]);
    const after = await merges(one);
    // (A new note is saved when its mark ends and again with its words: each save is at most one merge here.)
    expect(after - before).toBeGreaterThanOrEqual(1);
    expect(after - before).toBeLessThanOrEqual((await writes(two)) - savesBefore);
    // With a box open and something waiting, the tab merges again at most for that save, not on a timer.
    await badge(one, "First");
    await one.locator(".card .text").click();
    await addNote(two, "pricing", "Third");
    await waitStored(two, ["First", "Second", "Third"]);
    await one.waitForTimeout(800);
    const waiting = await merges(one);
    await one.waitForTimeout(1500);
    expect(await merges(one)).toBe(waiting);
    expect(waiting - after).toBeLessThanOrEqual(2);
    await one.keyboard.press("Escape");
    await one.keyboard.press("Escape");
    await converge([two, one], ["First", "Second", "Third"]);
    expect(errors).toEqual([]);
  });

  it("keeps the focus on its note in the open list when the other tab deletes another one: Enter deletes the note it was on", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(one, "free", "n1");
    await addNote(one, "team", "n2");
    await addNote(one, "pricing", "n3");
    await converge(pages, ["n1", "n2", "n3"]);
    await one.bringToFront();
    await one.locator(".dock .notes-list").click();
    await one.locator(".list").waitFor();
    const trash = (n: number) => one.locator(".list .row").nth(n - 1).locator(".trash");
    await trash(2).focus();
    await deleteNote(two, "n1");
    await waitStored(one, ["n2", "n3"]);
    await one.bringToFront();
    // The list now has two rows; the focus is on the trash of "n2", which is the first row.
    await one.waitForFunction(() => document.querySelectorAll("doodl-notes")[0]!.shadowRoot!.querySelectorAll(".list .row").length === 2, undefined, POLL);
    expect(await one.evaluate(() => document.querySelector("doodl-notes")!.shadowRoot!.activeElement?.getAttribute("aria-label"))).toBe("Delete note 1");
    await one.keyboard.press("Enter");
    await converge(pages, ["n3"]);
    expect(errors).toEqual([]);
  });

  it("takes in what was saved while the tab was away (a tab brought back, or restored from the back/forward cache)", async () => {
    const { pages, errors } = await open(2);
    const [one, two] = pages as [Page, Page];
    await addNote(two, "free", "Seen at once");
    await converge(pages, ["Seen at once"]);
    // A save the tab never heard of (its events were missed): written under its feet, then it is shown again.
    await one.evaluate((key) => {
      const doc = JSON.parse(localStorage.getItem(key)!);
      doc.notes.push({ ...doc.notes[0], id: "missed-" + doc.notes[0].id, comment: "Saved while away" });
      localStorage.setItem(key, JSON.stringify(doc));
    }, KEY);
    expect(await comments(one)).toEqual(["Seen at once"]);
    await one.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await converge([one], ["Seen at once", "Saved while away"]);
    expect(errors).toEqual([]);
  });

  it("three tabs doing things at random end the same, lose no note nobody deleted, and bring back no deleted one", async () => {
    const { pages, errors } = await open(3);
    let seed = Number(process.env.TWO_TABS_SEED ?? 20261212);
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    // What was done to each note (named n1, n2 ...; a change adds "~" to the name, so the name says which note it is).
    const done = new Map<string, { deleted: boolean; edited: boolean }>();
    let counter = 0;
    const base = (comment: string) => comment.replace(/~+$/, "");
    for (let step = 0; step < Number(process.env.TWO_TABS_STEPS ?? 18); step++) {
      const page = pick(pages);
      // (A note another tab has just added may still be without its text for a moment: wait for what is shown to be whole notes.)
      await page.bringToFront();
      await page.waitForFunction(() => (window as W).overlay!.getDocument().notes.every((n) => /^n\d+~*$/.test(n.comment as string)), undefined, { timeout: 6000, ...POLL });
      const mine = await comments(page);
      const roll = random();
      try {
        if (roll < 0.4 || mine.length === 0) {
          const name = `n${++counter}`;
          await addNote(page, counter, name);
          done.set(name, { deleted: false, edited: false });
        } else if (roll < 0.7) {
          const comment = await editNote(page, pick(mine), (was) => was + "~");
          expect(done.has(base(comment)), `a note reads "${comment}"`).toBe(true);
          done.get(base(comment))!.edited = true;
        } else {
          const comment = await deleteNote(page, pick(mine));
          expect(done.has(base(comment)), `a note reads "${comment}"`).toBe(true);
          done.get(base(comment))!.deleted = true;
        }
      } catch (error) {
        if (!(error instanceof Gone)) throw error;
      }
      if (random() < 0.5) await page.waitForTimeout(Math.floor(random() * 400));
    }
    // All of them agree, by themselves.
    await pages[0]!.waitForTimeout(1200);
    const [first, ...others] = await Promise.all(pages.map(async (page) => [...(await comments(page))].sort()));
    for (const other of others) expect(other).toEqual(first);
    expect(await stored(pages[0]!)).toEqual(first);
    const names = (first as string[]).map(base);
    expect(new Set(names).size).toBe(names.length);
    for (const [name, what] of done) {
      if (!what.deleted) expect(names, `${name} was lost`).toContain(name);
      if (what.deleted && !what.edited) expect(names, `${name} was deleted and is back`).not.toContain(name);
    }
    expect(errors).toEqual([]);
  }, 180_000);
});
