/**
 * The note's everyday use, in real Chromium with real input: one mark per note, its colour, opening a note from its
 * badge (read, edit, recolour, delete with Undo), the list of notes, the read-only view of a shared note, the
 * shortcut hints, and both colour schemes. See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

interface Handle {
  state: string;
  adding: boolean;
  getDocument(): { notes: Array<Record<string, any>> };
  getLink(): Promise<string | undefined>;
  importNotes(text: string): { ok: boolean; added: number; message: string };
  startHighlighting(): void;
  startDrawing(): void;
  stopDrawing(): void;
  toggle(): void;
}
/** (The handle is typed here, not on `Window`: the other e2e files declare theirs, and the declarations would clash.) */
type W = Window & { overlay?: Handle };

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

describe("the note's everyday use", () => {
  const contexts: BrowserContext[] = [];
  afterEach(async () => {
    await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
  });

  async function open(path = "", colorScheme: "light" | "dark" = "light") {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme });
    contexts.push(context);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(tryout.url + path);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    return { page, errors };
  }

  const state = (page: Page) => page.evaluate(() => (window as W).overlay!.state);
  const notes = (page: Page) => page.evaluate(() => (window as W).overlay!.getDocument().notes);
  /** Wait until autosave holds this (the notes it has stored, as a test on them). */
  const savedWhere = (page: Page, test: (stored: Array<Record<string, any>>) => boolean) =>
    page.waitForFunction(
      (source) => {
        const raw = localStorage.getItem("doodl-notes:notes:/");
        return raw !== null && (0, eval)(source)(JSON.parse(raw).notes);
      },
      test.toString(),
    );
  const cta = (page: Page) => page.locator('[data-testid="pricing-cta"]');
  const waitState = (page: Page, want: string) => page.waitForFunction((s) => (window as W).overlay?.state === s, want);
  /** The element of the overlay that has the focus, as `tag.class`. */
  const focused = (page: Page) =>
    page.evaluate(() => {
      const active = document.querySelector("doodl-notes")!.shadowRoot!.activeElement;
      return active ? `${active.localName}.${active.className}` : null;
    });

  async function startDrawing(page: Page): Promise<void> {
    await page.keyboard.press("Alt+Shift+D");
    await waitState(page, "drawing");
  }

  /** One pen loop round an element. */
  async function loop(page: Page, target: Locator, pad = 14): Promise<void> {
    const box = (await target.boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const [rx, ry] = [box.width / 2 + pad, box.height / 2 + pad];
    await page.mouse.move(cx + rx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) {
      const angle = (i / 40) * Math.PI * 2;
      await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
    }
    await page.mouse.up();
  }

  /** Draw a note round the element (the tool and colour as chosen) and add it with this comment. */
  async function addNote(page: Page, target: Locator, comment: string): Promise<void> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await startDrawing(page);
    await loop(page, target);
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Control+Enter");
    await endSession(page);
  }

  /** The session goes on after a note (back to its tool, with its colour): Esc ends it. */
  async function endSession(page: Page): Promise<void> {
    await page.waitForFunction(() => ["drawing", "highlighting"].includes((window as W).overlay!.state));
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
  }

  it("makes one mark a note: the comment box opens at once, and the tool and colour stay for the next note", async () => {
    const { page, errors } = await open();
    await cta(page).scrollIntoViewIfNeeded();
    await startDrawing(page);
    await page.locator('[data-tool="rect"]').click();
    await page.locator('.dock .swatch[title^="Blue"]').click();
    const box = (await cta(page).boundingBox())!;
    await page.mouse.move(box.x - 8, box.y - 8);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 8, box.y + box.height + 8, { steps: 6 });
    await page.mouse.up();
    // No "Save note" step: the box is open, and there is no such button.
    await waitState(page, "commenting");
    expect(await page.locator('.comment button[data-action="done"]').count()).toBe(0);
    // The frame and the focus ring of the box take the note's colour (blue), not red.
    const frame = await page.locator(".comment").evaluate((form) => getComputedStyle(form).borderTopColor);
    const ring = await page.locator(".comment textarea").evaluate((field) => getComputedStyle(field).outlineColor);
    expect(frame).toBe("rgb(62, 99, 221)");
    // The ring is the colour toned toward the text colour, so that it shows on the box in every colour: still blue.
    const [red, , blue] = channels(ring);
    expect(blue! - red!).toBeGreaterThan(80);
    await page.keyboard.type("Frame it");
    await page.keyboard.press("Control+Enter");
    // The session goes on, with the same tool and colour, ready for the next mark.
    await waitState(page, "drawing");

    const [note] = await notes(page);
    expect(note!.shapes).toHaveLength(1);
    expect(note!.shapes[0].type).toBe("rect");
    expect(note!.shapes[0].style.stroke).toBe("#3e63dd");
    expect(note!.color).toBe("#3e63dd");
    expect(await page.locator(".note .badge").evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(62, 99, 221)");
    expect(await page.locator('[data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");
    expect(await page.locator('.swatch[title^="Blue"]').getAttribute("aria-pressed")).toBe("true");

    // A new session starts with the same tool and colour, too.
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    await startDrawing(page);
    expect(await page.locator('[data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");
    expect(await page.locator('.swatch[title^="Blue"]').getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("Escape");
    expect(await state(page)).toBe("idle");
    expect(errors).toEqual([]);
  });

  it("leaves a red note without a color field, and picks the pen, the oval and the box by their keys", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Red is the default");
    const [note] = await notes(page);
    expect("color" in note!).toBe(false);
    expect(note!.shapes[0].style.stroke).toBe("#e5484d");

    await startDrawing(page);
    await page.keyboard.press("o");
    expect(await page.locator('[data-tool="ellipse"]').getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("b");
    expect(await page.locator('[data-tool="rect"]').getAttribute("aria-pressed")).toBe("true");
    await page.keyboard.press("p");
    expect(await page.locator('[data-tool="freehand"]').getAttribute("aria-pressed")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("writes the shortcuts on the buttons and in the tooltips", async () => {
    const { page } = await open();
    // The keys are written under the icons (see key-tips.e2e.test.ts); the tooltips keep the names.
    const keyOf = (selector: string) => page.locator(`${selector} .key`).textContent();
    expect(await page.locator(".launcher").getAttribute("title")).toBe("Add note");
    expect(await keyOf(".launcher")).toMatch(/^(Alt\+Shift\+D|⌥⇧D)$/);
    await startDrawing(page);
    expect(await page.locator('[data-tool="freehand"]').getAttribute("title")).toBe("Pen");
    expect(await keyOf('[data-tool="freehand"]')).toBe("P");
    expect(await keyOf('[data-tool="ellipse"]')).toBe("O");
    expect(await keyOf('[data-tool="rect"]')).toBe("B");
    expect(await keyOf('[data-tool="highlight"]')).toBe("H");
    expect(await page.locator(".dock .done").getAttribute("title")).toBe("Done");
    expect(await keyOf(".dock .done")).toBe("esc");
    await page.keyboard.press("Escape");
    // The key named in the options is the one written.
    await page.addScriptTag({ url: "/overlay.js" });
    const label = await page.evaluate(() => {
      (window as any).doodlNotesApi.unmount();
      (window as any).doodlNotesApi.mount({ toggleKey: "Ctrl+." });
      return document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".launcher .key")!.textContent;
    });
    expect(label).toMatch(/^(Ctrl\+\.|⌃\.)$/);
  });

  it("names everything a person using a screen reader or the keyboard meets", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Named parts");

    // The draw bar's colours are named by their colour, and say which is chosen.
    await startDrawing(page);
    for (const name of ["Red", "Orange", "Yellow", "Green", "Blue", "Purple"]) {
      expect(await page.getByRole("button", { name, exact: true }).count(), name).toBe(1);
    }
    expect(await page.getByRole("button", { name: "Red", exact: true }).getAttribute("aria-pressed")).toBe("true");
    expect(await page.getByRole("group", { name: "Colour" }).count()).toBe(1);
    await page.keyboard.press("Escape");

    // The badge, the list and the open note are named.
    expect(await page.getByRole("button", { name: "Open note 1" }).count()).toBe(1);
    await page.locator(".notes-list").click();
    expect(await page.getByRole("dialog", { name: "Notes" }).count()).toBe(1);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Open note 1" }).click();
    expect(await page.getByRole("dialog", { name: "Note 1" }).count()).toBe(1);
    expect(await page.getByRole("group", { name: "Colour" }).getByRole("button", { name: "Green", exact: true }).count()).toBe(1);
    await page.keyboard.press("Escape");

    // A highlight is yellow by default, and its colour is pressed in the open note.
    await page.evaluate(() => (window as W).overlay!.startHighlighting());
    await page.evaluate(() => {
      const text = document.querySelector("article p")!.firstChild!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 30);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
    await waitState(page, "commenting");
    await page.keyboard.press("Control+Enter");
    await endSession(page);
    await page.getByRole("button", { name: "Open note 2" }).click();
    expect(await page.getByRole("button", { name: "Yellow", exact: true }).getAttribute("aria-pressed")).toBe("true");
    expect(errors).toEqual([]);
  });

  it("opens a note from its badge, and Escape closes it and gives the focus back", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Make this stand out");
    await page.locator(".badge").click();
    await waitState(page, "viewing");
    const card = page.locator(".card");
    expect(await card.locator(".head").textContent()).toBe("Note 1Delete");
    expect(await card.locator(".text").textContent()).toBe("Make this stand out");
    // Delete is the only button: no Done, no Adjust mark, no Edit and no Cancel (Esc or a click outside closes the box).
    expect(await card.locator("button:not(.text):not(.swatch)").evaluateAll((all) => all.map((b) => [b.className, b.textContent]))).toEqual([["quiet danger head-action", "Delete"]]);
    // The text is the way to edit: it says so, and has the focus.
    expect(await card.locator("button.text").getAttribute("title")).toBe("Click to edit");
    expect(await focused(page)).toBe("button.text");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");
    expect(await card.count()).toBe(0);
    expect(await focused(page)).toBe("button.badge");

    // The badge is a button: the keyboard opens it, too. A click outside the box closes it.
    await page.keyboard.press("Enter");
    await waitState(page, "viewing");
    await page.locator("h1").click();
    await waitState(page, "idle");
    expect(await card.count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("edits the comment in place with no buttons: it saves as you type, Esc, Ctrl+Enter or a click outside the field leave the edit, a click outside the box closes it", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Old words");
    await page.locator(".badge").click();
    const text = page.locator(".card .text");
    const before = (await text.boundingBox())!;
    await text.click();
    // The field is in the same spot, as wide as the text, with no button in it or under it but Delete.
    const field = page.locator(".card textarea");
    expect(await field.inputValue()).toBe("Old words");
    const at = (await field.boundingBox())!;
    expect(Math.abs(at.x - before.x)).toBeLessThan(2);
    expect(Math.abs(at.width - before.width)).toBeLessThan(2);
    expect(Math.abs(at.y - before.y)).toBeLessThan(2);
    expect(await page.locator(".card form button, .card textarea ~ button").count()).toBe(0);
    expect(await page.locator(".card button:not(.text):not(.swatch)").evaluateAll((all) => all.map((b) => b.textContent))).toEqual(["Delete"]);
    // Its keys are its description for a screen reader.
    const described = await field.evaluate((area) => (area.getRootNode() as ShadowRoot).querySelector(`#${area.getAttribute("aria-describedby")}`)?.textContent);
    expect(described).toMatch(/Escape stops editing.*(Control|Command)\+Enter.*saved as you type/);

    // It grows with what is typed, and what is typed is saved without a key to say so (not a step of the history).
    await field.fill("one\ntwo\nthree\nfour\nfive\nsix");
    expect((await field.boundingBox())!.height).toBeGreaterThan(at.height + 40);
    await field.fill("Changed my mind");
    await page.waitForFunction(() => (window as W).overlay!.getDocument().notes[0]!.comment === "Changed my mind");

    // Escape leaves the edit and keeps the text (not the note); the second Escape closes the note.
    await page.keyboard.press("Escape");
    expect(await text.textContent()).toBe("Changed my mind");
    expect((await notes(page))[0]!.comment).toBe("Changed my mind");
    expect(await page.locator(".card textarea").count()).toBe(0);
    expect(await state(page)).toBe("viewing");
    expect(await focused(page)).toBe("button.text");
    await page.keyboard.press("Escape");
    await waitState(page, "idle");

    // Enter on the focused text starts the edit; a click on the box outside the field leaves it, with the text.
    await page.locator(".badge").click();
    await page.keyboard.press("Enter");
    await page.locator(".card textarea").fill("New words");
    await page.locator(".card .head").click();
    expect(await text.textContent()).toBe("New words");
    expect(await page.locator(".card textarea").count()).toBe(0);
    expect(await state(page)).toBe("viewing");

    // Ctrl+Enter leaves the edit with the text, and the note stays open.
    await text.click();
    await page.locator(".card textarea").fill("Newest words");
    await page.keyboard.press("Control+Enter");
    expect(await text.textContent()).toBe("Newest words");
    expect(await state(page)).toBe("viewing");

    // A click outside the box, with an edit under way, ends the edit and closes the box: nothing typed is lost, even
    // before the moment that saves it has passed.
    await text.click();
    await page.locator(".card textarea").fill("Outside saves this");
    await page.locator("h1").click();
    await waitState(page, "idle");
    expect(await page.locator(".card").count()).toBe(0);
    expect((await notes(page))[0]!.comment).toBe("Outside saves this");
    // It is saved: the same id, the same time. Typing was never a step: the one step is still the add.
    await savedWhere(page, (stored) => stored[0]!.comment === "Outside saves this");
    expect(await page.locator(".dock .undo:visible").getAttribute("aria-label")).toBe("Undo: add note 1");
    expect(errors).toEqual([]);
  });

  it("changes the colour of an open note, and keeps it in the saved file and the marks", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Colour me");
    await page.locator(".badge").click();
    expect(await page.locator('.card .swatch[aria-pressed="true"]').getAttribute("title")).toBe("Red");
    await page.locator('.card .swatch[title="Green"]').click();
    const [note] = await notes(page);
    expect(note!.color).toBe("#30a46c");
    expect(note!.shapes[0].style.stroke).toBe("#30a46c");
    expect(await page.locator(".note .badge").evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(48, 164, 108)");
    expect(await page.locator(".card .dot").evaluate((d) => getComputedStyle(d).backgroundColor)).toBe("rgb(48, 164, 108)");
    await savedWhere(page, (stored) => stored[0]!.color === "#30a46c");
    // The marks are drawn in it.
    const ink = await page.locator(".note canvas").evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
      let green = 0;
      let red = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! > 200 && data[i + 1]! > 120 && data[i]! < 80) green++;
        if (data[i + 3]! > 200 && data[i]! > 200 && data[i + 1]! < 100) red++;
      }
      return { green, red };
    });
    expect(ink.green).toBeGreaterThan(50);
    expect(ink.red).toBe(0);
    // Back to red: the field is gone again.
    await page.locator('.card .swatch[title="Red"]').click();
    expect("color" in (await notes(page))[0]!).toBe(false);
    expect(errors).toEqual([]);
  });

  it("deletes at once and offers Undo in the status line, which puts the note back where it was", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "First");
    await addNote(page, page.locator("h2#pricing"), "Second");
    expect((await notes(page)).map((n) => n.comment)).toEqual(["First", "Second"]);

    await page.locator(".badge").first().click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    // No confirm box: the note is gone, the box is closed, and the status line says so.
    expect(await page.locator(".card").count()).toBe(0);
    expect((await notes(page)).map((n) => n.comment)).toEqual(["Second"]);
    const toast = page.locator(".toast");
    expect(await toast.textContent()).toBe("Note 1 deleted.Undo");
    expect(await state(page)).toBe("idle");
    await savedWhere(page, (stored) => stored.length === 1);

    await toast.getByRole("button", { name: "Undo" }).click();
    expect((await notes(page)).map((n) => n.comment)).toEqual(["First", "Second"]);
    await savedWhere(page, (stored) => stored.length === 2);

    // The last note too: nothing comes back after a reload.
    await page.locator(".badge").first().click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.locator(".badge").first().click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    expect(await notes(page)).toHaveLength(0);
    await savedWhere(page, (stored) => stored.length === 0);
    await page.reload();
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    expect(await notes(page)).toHaveLength(0);
    expect(await page.locator(".note").count()).toBe(0);
    expect(errors).toEqual([]);
  });

  it("lists the notes, and picking one scrolls to it and opens it", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Make the button stand out");
    await addNote(page, page.locator("h1"), "A very long comment that goes on and on and on about the title of this page, and would not fit in a row of the list");
    await page.locator('.badge').nth(1).click();
    await page.locator('.card .swatch[title="Purple"]').click();
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.scrollTo(0, 0));

    const button = page.locator(".notes-list");
    expect((await button.textContent())!.trim()).toBe("2");
    expect(await button.getAttribute("aria-label")).toBe("2 notes");
    await button.click();
    await waitState(page, "viewing");
    const rows = page.locator(".list .pick");
    expect(await rows.count()).toBe(2);
    expect(await rows.nth(0).locator("b").textContent()).toBe("1");
    expect(await rows.nth(0).locator(".snip").textContent()).toBe("Make the button stand out");
    expect(await rows.nth(1).locator(".dot").evaluate((d) => getComputedStyle(d).backgroundColor)).toBe("rgb(142, 78, 198)");
    // The long comment is cut by the style sheet, not wrapped.
    expect(await rows.nth(1).locator(".snip").evaluate((s) => s.scrollWidth > s.clientWidth)).toBe(true);
    expect(await focused(page)).toBe("button.quiet pick");
    // The button again closes it.
    await button.click();
    await waitState(page, "idle");
    expect(await page.locator(".list").count()).toBe(0);

    await button.click();
    await rows.nth(0).click();
    // (The page slides to the note, and the box opens when it has arrived.)
    await page.locator(".card").waitFor();
    expect(await page.locator(".card .head").textContent()).toBe("Note 1Delete");
    // Scrolled to it: the button is inside the window.
    const at = (await cta(page).boundingBox())!;
    expect(at.y).toBeGreaterThan(0);
    expect(at.y + at.height).toBeLessThan(900);
    // Esc closes the box; the list stays open (it is closed on purpose), and the focus goes back to the Notes button.
    await page.keyboard.press("Escape");
    await page.locator(".card").waitFor({ state: "detached" });
    expect(await page.locator(".list").count()).toBe(1);
    expect(await focused(page)).toBe("button.quiet notes-list");
    await button.click();
    await waitState(page, "idle");
    expect(errors).toEqual([]);
  });

  it("tells a lost note in the list and in the open note", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Where did it go");
    await page.evaluate(() => document.querySelector('[data-testid="pricing-cta"]')!.remove());
    await page.locator(".notes-list .warn").waitFor();
    await page.locator(".notes-list").click();
    expect(await page.locator(".list .pick .muted").textContent()).toBe("not found");
    await page.locator(".list .pick").click();
    await page.locator(".card").waitFor();
    expect(await page.locator(".card .head").textContent()).toBe("Note 1not foundDelete");
    expect(errors).toEqual([]);
  });

  it("still loads and draws a saved note that holds several marks, and an older one without a colour", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Two marks now");
    const doc = await page.evaluate(() => (window as W).overlay!.getDocument());
    const first = doc.notes[0]!;
    // A note of the old kind: a second mark in the same note, and a stored file that never heard of colours.
    const shifted = { ...first.shapes[0], id: "extra", points: first.shapes[0].points.map((p: { x: number; y: number }) => ({ ...p, x: p.x + 40 })) };
    const old: Record<string, any> = { ...first, id: "old-note", comment: "Old kind", shapes: [first.shapes[0], shifted] };
    delete old.color;
    const result = await page.evaluate((text) => (window as W).overlay!.importNotes(text), JSON.stringify({ ...doc, notes: [first, old] }));
    expect(result).toMatchObject({ ok: true, added: 1 });
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 2);
    expect((await notes(page))[1]!.shapes).toHaveLength(2);
    // The second badge opens it, in the default colour.
    await page.locator(".badge").nth(1).click();
    expect(await page.locator(".card .text").textContent()).toBe("Old kind");
    expect(await page.locator(".note .badge").nth(1).evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(229, 72, 77)");
    expect(errors).toEqual([]);
  });

  it("opens a note of a share link to read it, with nothing to change", async () => {
    const maker = await open();
    await addNote(maker.page, cta(maker.page), "Look at this");
    const link = (await maker.page.evaluate(() => (window as W).overlay!.getLink()))!;
    // (Opened as a new visit: the address of the page, with the fragment.)
    const reader = await open(link.slice(tryout.url.length));
    await reader.page.locator(".shared").waitFor();
    await reader.page.locator(".badge").waitFor();
    await reader.page.locator(".badge").click();
    const card = reader.page.locator(".card");
    // Plain text: nothing to click, no tooltip, no way into an edit.
    expect(await card.locator("p.text").textContent()).toBe("Look at this");
    expect(await card.locator("button.text").count()).toBe(0);
    expect(await card.locator("p.text").getAttribute("title")).toBeNull();
    await card.locator("p.text").click();
    expect(await card.locator("textarea").count()).toBe(0);
    expect(await card.locator(".head").textContent()).toContain("shared, read-only");
    // Close is in the place of Delete: at the right end of the header.
    expect(await card.locator("button:not(.text)").evaluateAll((all) => all.map((b) => b.textContent))).toEqual(["Close"]);
    expect(await card.locator(".head > button").count()).toBe(1);
    expect(await card.locator(".head > button").getAttribute("title")).toBe("Close (Esc)");
    expect(await card.locator(".swatch").count()).toBe(0);
    expect(await reader.page.locator(".card textarea").count()).toBe(0);
    await reader.page.keyboard.press("Escape");
    expect(await reader.page.evaluate(() => (window as W).overlay!.getDocument().notes.length)).toBe(0);
    expect(maker.errors).toEqual([]);
    expect(reader.errors).toEqual([]);
  });

  it("closes an open note when the page is pressed, and when another mode starts", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Closing");
    await page.locator(".badge").click();
    await waitState(page, "viewing");
    await page.locator("h1").click();
    await waitState(page, "idle");
    expect(await page.locator(".card").count()).toBe(0);

    await page.locator(".badge").click();
    await waitState(page, "viewing");
    await page.locator(".launcher").click();
    await waitState(page, "drawing");
    expect(await page.locator(".card").count()).toBe(0);
    await page.keyboard.press("Escape");

    // A note being edited is not lost to a click on the page: the box closes, with the text as it was typed.
    await page.locator(".badge").click();
    await page.locator(".card .text").click();
    await page.locator(".card textarea").fill("half typed");
    await page.locator("h1").click();
    await waitState(page, "idle");
    expect(await page.locator(".card").count()).toBe(0);
    expect((await notes(page))[0]!.comment).toBe("half typed");
    expect(errors).toEqual([]);
  });

  it("puts Delete at the right end of the header, on the line of the grip, dot and name; the box ends with the colours", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Header");
    await page.locator(".badge").click();
    const card = page.locator(".card");
    await card.waitFor();
    const remove = card.locator(".head > button.danger");
    expect(await remove.textContent()).toBe("Delete");
    // The focus opened on the comment, not on Delete; Delete keeps its name.
    expect(await focused(page)).toBe("button.text");
    expect(await remove.getAttribute("aria-label")).toBeNull();
    expect(await page.getByRole("button", { name: "Delete", exact: true }).count()).toBe(1);
    // Same line as the grip and the name, at the right end of the header, in red; a comfortable click area.
    const at = async (selector: string) => (await card.locator(selector).first().boundingBox())!;
    const [head, grip, name, del, colours] = [await at(".head"), await at(".head .grip"), await at(".head .name"), await at(".head > button.danger"), await at(".swatches")];
    const cardBox = (await card.boundingBox())!;
    expect(Math.abs(del.y + del.height / 2 - (grip.y + grip.height / 2))).toBeLessThan(6);
    expect(del.x).toBeGreaterThan(name.x + name.width);
    expect(head.x + head.width - (del.x + del.width)).toBeLessThan(4);
    expect(del.height).toBeGreaterThanOrEqual(28);
    expect(await remove.evaluate((button) => getComputedStyle(button).color)).not.toBe(await card.locator(".head .name").evaluate((span) => getComputedStyle(span).color));
    // No row of buttons below: the box ends with the colours.
    expect(await card.locator(".actions").count()).toBe(0);
    expect(cardBox.y + cardBox.height - (colours.y + colours.height)).toBeLessThan(14);

    // A press on Delete that wanders off does not move the box (the note is not deleted: the release is elsewhere). The
    // rest of the header drags it.
    const before = cardBox;
    await page.mouse.move(del.x + del.width / 2, del.y + del.height / 2);
    await page.mouse.down();
    await page.mouse.move(del.x - 120, del.y + 90, { steps: 6 });
    await page.mouse.up();
    expect((await card.boundingBox())!.x).toBeCloseTo(before.x, 0);
    expect((await card.boundingBox())!.y).toBeCloseTo(before.y, 0);
    expect(await notes(page)).toHaveLength(1);
    await page.mouse.move(name.x + name.width / 2, name.y + name.height / 2);
    await page.mouse.down();
    await page.mouse.move(name.x + name.width / 2 + 60, name.y + name.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    expect((await card.boundingBox())!.x).toBeGreaterThan(before.x + 40);

    // A long status shortens with an ellipsis, in one line, with its full text as the title, and Delete stays in the box.
    await card.locator(".head").evaluate((header) => {
      const status = document.createElement("span");
      status.className = "muted";
      status.textContent = "page changed here, so this note was looked for again and not found anywhere near it";
      status.title = status.textContent;
      header.querySelector("button")!.before(status);
    });
    const [h2, d2, c2] = [await at(".head"), await at(".head > button.danger"), (await card.boundingBox())!];
    expect(h2.height).toBeLessThan(head.height + 4);
    expect(d2.x + d2.width).toBeLessThanOrEqual(c2.x + c2.width);
    const status = card.locator(".head .muted");
    expect(await status.evaluate((span) => span.scrollWidth > span.clientWidth && getComputedStyle(span).textOverflow === "ellipsis")).toBe(true);
    expect(await status.getAttribute("title")).toContain("not found anywhere");

    // Delete works from the header.
    await remove.click();
    expect(await notes(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("gives a new note's box no Delete", async () => {
    const { page, errors } = await open();
    await cta(page).evaluate((element) => element.scrollIntoView({ block: "center" }));
    await startDrawing(page);
    await loop(page, cta(page));
    await waitState(page, "commenting");
    // The only buttons are the six colour dots.
    expect(await page.locator(".comment button:not(.swatch)").count()).toBe(0);
    expect(await page.locator(".comment button.swatch").count()).toBe(6);
    expect(await page.getByRole("button", { name: "Delete", exact: true }).count()).toBe(0);
    expect(errors).toEqual([]);
  });

  /** The box of the open note is beside its mark and badge (below them, or above), whole inside the window, and not at the corner. */
  async function cardBesideBadge(page: Page): Promise<{ gap: number }> {
    const card = (await page.locator(".card").boundingBox())!;
    const number = (await page.locator(".card .head").textContent())!.match(/\d+/)![0];
    const pin = page.locator(".badge", { hasText: new RegExp(`^${number}$`) });
    const own = (await pin.boundingBox())!;
    // The mark and the badge together: the box sits beside both.
    const mark = (await page.locator(".note", { has: pin }).locator("canvas").boundingBox())!;
    const badge = {
      x: Math.min(own.x, mark.x),
      y: Math.min(own.y, mark.y),
      width: Math.max(own.x + own.width, mark.x + mark.width) - Math.min(own.x, mark.x),
      height: Math.max(own.y + own.height, mark.y + mark.height) - Math.min(own.y, mark.y),
    };
    const size = page.viewportSize()!;
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(size.width);
    expect(card.y + card.height).toBeLessThanOrEqual(size.height);
    expect(own.y).toBeGreaterThanOrEqual(0);
    expect(own.y + own.height).toBeLessThanOrEqual(size.height);
    const below = card.y - (badge.y + badge.height);
    const above = badge.y - (card.y + card.height);
    expect(Math.max(below, above)).toBeGreaterThanOrEqual(0);
    expect(Math.min(...[below, above].filter((gap) => gap >= 0))).toBeLessThan(40);
    return { gap: below >= 0 ? below : above };
  }

  it("opens a note picked from the list beside its badge on a page with smooth scrolling, and the box follows the scroll", async () => {
    const { page, errors } = await open();
    await addNote(page, page.locator("h1"), "Near the top");
    await addNote(page, page.locator("p", { hasText: "Closing paragraph 4." }), "Near the bottom");
    await page.addStyleTag({ content: "html{scroll-behavior:smooth}" });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.locator(".notes-list").click();
    await page.locator(".list .pick").nth(1).click();
    // (The page slides there, and the box opens once it has arrived, however the page's own scroll-behavior is set.)
    await page.locator(".card").waitFor();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(300);
    await cardBesideBadge(page);

    // The box keeps its place beside the badge as the page scrolls.
    const before = await cardBesideBadge(page);
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, 60);
    await page.waitForTimeout(400);
    const after = await cardBesideBadge(page);
    expect(Math.abs(after.gap - before.gap)).toBeLessThan(3);
    expect(errors).toEqual([]);
  });

  it("brings the mark into view, not its anchor, when a note on a tall element is picked in the list", async () => {
    const { page, errors } = await open();
    // Far down inside the 3000 px block, a small box: its anchor is the block, which is taller than the window.
    await page.evaluate(() => window.scrollTo({ top: document.getElementById("tall")!.getBoundingClientRect().top + scrollY + 2300, behavior: "instant" }));
    await startDrawing(page);
    await page.locator('[data-tool="rect"]').click();
    await page.mouse.move(500, 300);
    await page.mouse.down();
    await page.mouse.move(720, 380, { steps: 6 });
    await page.mouse.up();
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("Deep in the block");
    await page.keyboard.press("Control+Enter");
    await endSession(page);
    expect(JSON.stringify((await notes(page))[0]!.target.selectors)).toContain("tall");

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.locator(".notes-list").click();
    await page.locator(".list .pick").first().click();
    await page.locator(".card").waitFor();
    await page.waitForTimeout(150);
    const size = page.viewportSize()!;
    const mark = (await page.locator(".note canvas").boundingBox())!;
    const badge = (await page.locator(".badge").boundingBox())!;
    // The whole mark and its pin are on screen, around the middle of the window (the anchor's middle would be 600 px lower).
    for (const part of [mark, badge]) {
      expect(part.y).toBeGreaterThanOrEqual(0);
      expect(part.y + part.height).toBeLessThanOrEqual(size.height);
    }
    expect(Math.abs(mark.y + mark.height / 2 - size.height / 2)).toBeLessThan(80);
    await cardBesideBadge(page);
    expect(errors).toEqual([]);
  });

  it("opens a note picked from the list beside its badge for a note in a scrolling panel and for one on a fixed element", async () => {
    const { page, errors } = await open("panel.html");
    await page.evaluate(() => window.scrollTo(0, 0));
    const row = page.locator('[data-testid="rowbtn-25"]');
    await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await startDrawing(page);
    await loop(page, row, 6);
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("Row 25");
    await page.keyboard.press("Control+Enter");
    await endSession(page);
    expect((await notes(page))[0]!.mode).toBe("scroller");

    const tag = page.locator('[data-testid="fixed-tag"]');
    await tag.scrollIntoViewIfNeeded();
    await startDrawing(page);
    await loop(page, tag, 6);
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill("The fixed tag");
    await page.keyboard.press("Control+Enter");
    await endSession(page);
    expect((await notes(page))[1]!.mode).toBe("fixed");

    for (const index of [0, 1, 0]) {
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        document.getElementById("panel")!.scrollTop = 0;
      });
      await page.waitForTimeout(100);
      await page.locator(".notes-list").click();
      await page.locator(".list .pick").nth(index).click();
      await page.locator(".card").waitFor();
      await page.waitForTimeout(100);
      await cardBesideBadge(page);
      // Esc closes the box; the list stays until it is closed on purpose (the Notes button).
      await page.keyboard.press("Escape");
      await page.locator(".card").waitFor({ state: "detached" });
      await page.locator(".notes-list").click();
      await waitState(page, "idle");
    }
    expect(errors).toEqual([]);
  });

  it("puts the box in the middle of the window, not at the corner, when the badge is hidden", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Waiting for its button");
    // The button has no size for now (hidden by the page): its note is hidden with it, and so is its badge.
    await cta(page).evaluate((button) => (button.style.display = "none"));
    await page.locator(".note[hidden]").waitFor({ state: "attached" });
    await page.locator(".notes-list").click();
    await page.locator(".list .pick").click();
    await page.locator(".card").waitFor();
    const card = (await page.locator(".card").boundingBox())!;
    expect(card.x).toBeGreaterThan(300);
    expect(card.y).toBeGreaterThan(50);
    expect(card.y).toBeLessThan(450);
    expect(errors).toEqual([]);
  });

  it("shows a highlight's colour the same everywhere: yellow by default, and an explicit red stays red", async () => {
    const { page, errors } = await open();
    await page.evaluate(() => (window as W).overlay!.startHighlighting());
    await page.evaluate(() => {
      const text = document.querySelector("article p")!.firstChild!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 40);
      const selection = getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
    await waitState(page, "commenting");
    // The box takes the highlight's colour, too.
    expect(await page.locator(".comment").evaluate((form) => getComputedStyle(form).borderTopColor)).toBe("rgb(255, 197, 61)");
    await page.locator(".comment textarea").fill("A phrase");
    await page.keyboard.press("Control+Enter");
    await endSession(page);
    expect("color" in (await notes(page))[0]!).toBe(false);

    const badge = page.locator(".note .badge");
    const background = () => badge.evaluate((b) => getComputedStyle(b).backgroundColor);
    expect(await background()).toBe("rgb(255, 197, 61)");
    await page.locator(".notes-list").click();
    expect(await page.locator(".list .dot").evaluate((d) => getComputedStyle(d).backgroundColor)).toBe("rgb(255, 197, 61)");
    await page.keyboard.press("Escape");

    await badge.click();
    // Yellow is pressed in its row; picking red stores red, and yellow takes the field away again.
    expect(await page.locator('.card .swatch[aria-pressed="true"]').getAttribute("title")).toBe("Yellow");
    await page.locator('.card .swatch[title="Red"]').click();
    expect((await notes(page))[0]!.color).toBe("#e5484d");
    expect(await background()).toBe("rgb(229, 72, 77)");
    await page.locator('.card .swatch[title="Yellow"]').click();
    expect("color" in (await notes(page))[0]!).toBe(false);
    expect(await background()).toBe("rgb(255, 197, 61)");
    expect(errors).toEqual([]);
  });

  it("does not throw away a comment being edited: whatever is pressed next, what was typed is in the note", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "First");
    await addNote(page, page.locator("h1"), "Second");
    let n = 0;
    /** Open note 1, type in it, do `next`: the note has the text, and the overlay is where `next` took it. */
    const typedThen = async (next: () => Promise<unknown>) => {
      await page.evaluate(() => (window as W).overlay!.stopDrawing());
      // (The list of notes is a view of its own: Esc closes it.)
      if ((await state(page)) !== "idle") await page.keyboard.press("Escape");
      await waitState(page, "idle");
      await page.locator(".badge").first().click();
      await page.locator(".card .text").click();
      const text = `half typed ${++n}`;
      await page.locator(".card textarea").fill(text);
      await next();
      await page.waitForFunction((want) => (window as W).overlay!.getDocument().notes[0]!.comment === want, text);
      expect((await notes(page))[1]!.comment).toBe("Second");
    };
    for (const name of [".launcher", ".notes-list", ".handoff"]) await typedThen(() => page.locator(name).click());
    await typedThen(() => page.locator(".badge").nth(1).click());
    await typedThen(() =>
      page.evaluate(() => {
        const overlay = (window as W).overlay!;
        overlay.toggle();
        overlay.startDrawing();
        overlay.startHighlighting();
      }),
    );
    await typedThen(() => page.keyboard.press("Alt+Shift+D"));
    expect(errors).toEqual([]);
  });

  it("works the badges from highlight mode (the list waits: the bar is the drawing bar then), and opening one ends the session", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "A note");
    await page.locator(".launcher").click();
    await page.locator('.dock [data-tool="highlight"]').click();
    await waitState(page, "highlighting");
    expect(await page.locator(".notes-list").isVisible()).toBe(false);
    await page.locator(".badge").click();
    await page.locator(".card").waitFor();
    expect(await state(page)).toBe("viewing");
    expect(await page.evaluate(() => (window as W).overlay!.adding)).toBe(false);
    // The idle dock is back, with the list.
    expect(await page.locator(".notes-list").isVisible()).toBe(true);
    expect(errors).toEqual([]);
  });

  it("leaves no Undo behind after a route change, and the shared bar closes the box and the list that name shared notes", async () => {
    const { page, errors } = await open("spa/pricing");
    await addNote(page, cta(page), "On the pricing route");
    await page.locator(".badge").click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    expect(await page.locator(".toast .act").count()).toBe(1);
    await page.locator("a[data-link]", { hasText: "About" }).click();
    await page.waitForFunction(() => location.pathname === "/spa/about");
    await page.waitForTimeout(900);
    expect(await page.locator(".toast").isHidden()).toBe(true);

    const maker = await open();
    await addNote(maker.page, cta(maker.page), "Shared");
    const link = (await maker.page.evaluate(() => (window as W).overlay!.getLink()))!;
    const reader = await open(link.slice(tryout.url.length));
    await reader.page.locator(".shared").waitFor();
    await reader.page.locator(".badge").click();
    await reader.page.locator(".card").waitFor();
    await reader.page.locator(".close-shared").click();
    await waitState(reader.page, "idle");
    expect(await reader.page.locator(".card").count()).toBe(0);
    expect(await reader.page.locator(".badge").count()).toBe(0);
    expect(errors).toEqual([]);
    expect(maker.errors).toEqual([]);
    expect(reader.errors).toEqual([]);
  });

  it("deleting the last note does not wipe the notes another tab added to the page", async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    contexts.push(context);
    const one = await context.newPage();
    const two = await context.newPage();
    for (const page of [one, two]) {
      await page.goto(tryout.url);
      await page.waitForFunction(() => (window as W).overlay !== undefined);
    }
    await addNote(one, cta(one), "Tab one");
    await savedWhere(one, (stored) => stored.length === 1);
    // The second tab opens after that, sees it, and adds its own.
    await two.reload();
    await two.waitForFunction(() => (window as W).overlay !== undefined);
    await addNote(two, two.locator("h1"), "Tab two");
    await savedWhere(two, (stored) => stored.length === 2);

    // The first tab deletes its own note (it has the other tab's by now, which it took in by itself): the stored notes lose
    // that one, and keep the other tab's.
    await one.locator(".badge").first().click();
    await one.getByRole("button", { name: "Delete", exact: true }).click();
    expect((await notes(one)).map((n) => n.comment)).toEqual(["Tab two"]);
    await one.waitForTimeout(900);
    const stored = JSON.parse((await one.evaluate(() => localStorage.getItem("doodl-notes:notes:/")))!);
    expect(stored.notes.map((n: { comment: string }) => n.comment)).toEqual(["Tab two"]);
  });

  /** A colour as the browser reports it (`rgb()`, `rgba()` or `color(srgb …)`) as 0-255 channels. */
  const channels = (css: string): number[] => {
    const numbers = css.match(/[\d.]+/g)!.map(Number).slice(0, 3);
    return css.startsWith("color(") ? numbers.map((n) => n * 255) : numbers;
  };
  /** The WCAG contrast ratio of two reported colours. */
  const contrast = (a: string, b: string): number => {
    const luminance = (css: string): number => {
      const [r, g, bl] = channels(css).map((c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };

  /** A highlight of the first words of the first paragraph, with this comment. */
  async function addHighlight(page: Page, comment: string): Promise<void> {
    await page.evaluate(() => (window as W).overlay!.startHighlighting());
    await page.evaluate(() => {
      const text = document.querySelector("article p")!.firstChild!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 30);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
    await waitState(page, "commenting");
    await page.locator(".comment textarea").fill(comment);
    await page.keyboard.press("Control+Enter");
    await endSession(page);
  }

  for (const scheme of ["light", "dark"] as const) {
    it(`keeps the badge digits at 4.5:1 and the focus ring at 3:1 on every note colour, ${scheme} scheme`, async () => {
      const { page, errors } = await open("", scheme);
      await addNote(page, cta(page), "Contrast");
      await addHighlight(page, "Contrast too");

      /** Open note `index`, and for each colour: the badge's digits on its colour, and the focus ring in the edit field on the box and the field. */
      const check = async (index: number, names: string[]) => {
        await page.locator(".badge").nth(index).click();
        for (const name of names) {
          await page.locator(`.card .swatch[title="${name}"]`).click();
          const [ink, fill] = await page.locator(".badge").nth(index).evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]);
          expect(contrast(ink!, fill!), `${name}: the badge's digits on the badge`).toBeGreaterThanOrEqual(4.5);
          await page.locator(".card .text").click();
          const [ring, field, card] = await page.locator(".card textarea").evaluate((f) => [
            getComputedStyle(f).outlineColor,
            getComputedStyle(f).backgroundColor,
            getComputedStyle(f.closest(".card")!).backgroundColor,
          ]);
          expect(contrast(ring!, field!), `${name}: the ring on the field`).toBeGreaterThanOrEqual(3);
          expect(contrast(ring!, card!), `${name}: the ring on the box`).toBeGreaterThanOrEqual(3);
          await page.keyboard.press("Escape");
        }
        await page.keyboard.press("Escape");
        await waitState(page, "idle");
      };
      const six = ["Red", "Orange", "Yellow", "Green", "Blue", "Purple"];
      await check(0, six);
      await check(1, six);

      // A lost note's hollow badge: its digits on the overlay's own surface (the badge is filled with it).
      await cta(page).evaluate((button) => button.remove());
      await page.locator(".note.lost").first().waitFor({ state: "attached" });
      const [ink, fill] = await page.locator(".note.lost .badge").evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]);
      expect(contrast(ink!, fill!), "lost badge").toBeGreaterThanOrEqual(4.5);
      expect(errors).toEqual([]);
    });
  }

  it("says the keys of a box with no buttons in the field's description, and keeps the box named", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Hints");
    expect(await page.locator(".launcher").getAttribute("aria-keyshortcuts")).toBe("Alt+Shift+D");
    await startDrawing(page);
    await loop(page, cta(page));
    await waitState(page, "commenting");
    // The box has a name; the field has a name and a description with Escape, Ctrl+Enter and the autosave.
    expect(await page.locator(".comment").getAttribute("aria-label")).toBe("Comment on this note");
    const field = page.locator(".comment textarea");
    expect(await field.getAttribute("aria-label")).toBe("Comment");
    const described = await field.evaluate((area) => (area.getRootNode() as ShadowRoot).querySelector(`#${area.getAttribute("aria-describedby")}`)?.textContent);
    expect(described).toMatch(/Escape closes this box.*(Control|Command)\+Enter.*saved as you type/);
    // No button but the colour dots: the header, the field and the dots.
    expect(await page.locator(".comment button:not(.swatch)").count()).toBe(0);
    // A screen reader is told once that the note was added (when the mark ended), and not again when the box closes.
    expect(await page.locator('.sr[role="status"]').textContent()).toBe("Note 2 added");
    await page.keyboard.press("Escape");
    expect(await page.locator('.sr[role="status"]').textContent()).toBe("Note 2 added");
    expect(errors).toEqual([]);
  });

  it("keeps the open note inside a narrow window", async () => {
    const context = await browser.newContext({ viewport: { width: 300, height: 700 } });
    contexts.push(context);
    const page = await context.newPage();
    await page.goto(tryout.url);
    await page.waitForFunction(() => (window as W).overlay !== undefined);
    await addNote(page, cta(page), "Narrow");
    await page.locator(".badge").click();
    const card = (await page.locator(".card").boundingBox())!;
    expect(card.width).toBeLessThanOrEqual(284.5);
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(300);
  });

  it("draws a note's marks in its colour, so a file whose strokes differ stays in step with the badge", async () => {
    const { page, errors } = await open();
    await addNote(page, cta(page), "Red marks");
    const doc = await page.evaluate(() => (window as W).overlay!.getDocument());
    const first = doc.notes[0]!;
    // Imported: a blue colour on red strokes.
    const mixed = { ...first, id: "blue-on-red", comment: "Blue badge", color: "#0090ff" };
    await page.evaluate((text) => (window as W).overlay!.importNotes(text), JSON.stringify({ ...doc, notes: [first, mixed] }));
    await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 2);
    const ink = await page.locator(".note canvas").nth(1).evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
      let blue = 0;
      let red = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! > 200 && data[i + 2]! > 200 && data[i]! < 60) blue++;
        if (data[i + 3]! > 200 && data[i]! > 200 && data[i + 2]! < 100) red++;
      }
      return { blue, red };
    });
    expect(ink.blue).toBeGreaterThan(50);
    expect(ink.red).toBe(0);
    expect(errors).toEqual([]);
  });

  it("does not open the old page's note after a route change that waited: edit, route change, leave the edit, another badge", async () => {
    const { page, errors } = await open("spa/pricing");
    await addNote(page, cta(page), "First");
    await addNote(page, page.locator("h1"), "Second");
    await page.locator(".badge").first().click();
    await page.locator(".card .text").click();
    await page.locator(".card textarea").fill("Edited while the route changes");
    // (The route changes by itself, not by a press on the page: a press outside the box would close it.)
    await page.locator("a[data-link]", { hasText: "About" }).evaluate((link: HTMLElement) => link.click());
    await page.waitForFunction(() => location.pathname === "/spa/about");
    await page.waitForTimeout(900);
    // The change waits for the edit: the note is still open, with its text.
    expect(await page.locator(".card textarea").inputValue()).toBe("Edited while the route changes");
    await page.locator(".card textarea").focus();
    await page.keyboard.press("Control+Enter");
    // Leaving the edit lets the route change through at once (the note is of the page it was written on, and is gone with it):
    // no other badge of the old page can be opened, and a mark moved now is not anchored on the new page.
    await waitState(page, "idle");
    expect(await page.locator(".card").count()).toBe(0);
    expect(await notes(page)).toHaveLength(0);
    // Saved under the page it was written on.
    await page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/spa/pricing") !== null);
    const saved = JSON.parse((await page.evaluate(() => localStorage.getItem("doodl-notes:notes:/spa/pricing")))!);
    expect(saved.notes.map((n: { comment: string }) => n.comment)).toEqual(["Edited while the route changes", "Second"]);
    expect(errors).toEqual([]);
  });

  for (const scheme of ["light", "dark"] as const) {
    it(`reads in the ${scheme} scheme: the dock's main button is filled, the box's quiet one is not, and the text has contrast`, async () => {
      const { page, errors } = await open("", scheme);
      await addNote(page, cta(page), "Colours");
      await page.locator(".badge").click();
      const look = await page.evaluate(() => {
        const root = document.querySelector("doodl-notes")!.shadowRoot!;
        const style = (selector: string) => getComputedStyle(root.querySelector(selector)!);
        return {
          card: style(".card").backgroundColor,
          text: style(".card .text").color,
          primary: [style(".dock .launcher").backgroundColor, style(".dock .launcher").color],
          quiet: style(".card .danger").backgroundColor,
        };
      });
      const light = scheme === "light";
      // The council's tokens: the surface and the text of each scheme.
      expect(look.card).toBe(light ? "rgb(255, 255, 255)" : "rgb(30, 32, 36)");
      expect(look.text).toBe(light ? "rgb(27, 29, 33)" : "rgb(236, 237, 239)");
      // Filled with the accent, in the ink that reads on it (white on the light blue, black on the dark one).
      expect(look.primary).toEqual(light ? ["rgb(47, 91, 234)", "rgb(255, 255, 255)"] : ["rgb(91, 127, 255)", "rgb(0, 0, 0)"]);
      expect(contrast(look.primary[1]!, look.primary[0]!), "the main button's text").toBeGreaterThanOrEqual(4.5);
      expect(look.quiet).toBe("rgba(0, 0, 0, 0)");
      expect(errors).toEqual([]);
    });
  }
});
