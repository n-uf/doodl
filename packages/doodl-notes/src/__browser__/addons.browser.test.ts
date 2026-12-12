/**
 * What an add-on's changes do to the overlay on the page: the person never loses what they type, a note that cannot be
 * drawn does not get in, and the page's limits hold. (`__tests__/addons.test.ts` has the rules that need no page.)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import example from "../__tests__/fixtures/example-notes.json";
import type { AddonHost, NotesChange } from "../addons";
import { COMMENT_SAVE_DELAY_MS } from "../comment";
import { parseNotes } from "../notes";
import type { Note } from "../notes";
import { mount, unmount } from "../overlay";
import type { MountOptions } from "../overlay";
import { SETTINGS_KEY } from "../settings";
import { AUTOSAVE_DELAY_MS } from "../storage";

const KEY = `doodl-notes:notes:${location.pathname}`;

let page: HTMLElement;
beforeEach(() => {
  localStorage.clear();
  page = document.createElement("div");
  page.innerHTML = `<p id="one" style="margin:200px 40px">Some words to write on.</p>`;
  document.body.append(page);
});
afterEach(() => {
  unmount();
  page.remove();
  localStorage.clear();
});

const note = (id: string, comment = "", more: Partial<Note> = {}): Note => ({
  ...(parseNotes(example).notes[1] as Note),
  id,
  comment,
  createdAt: "2026-12-11T10:00:00.000Z",
  target: { selectors: [{ type: "CssSelector", value: "#one" }], fingerprint: "x", box: { x: 0, y: 0, width: 100, height: 20 } },
  ...more,
});

function start(options: MountOptions = {}) {
  let host!: AddonHost;
  const heard: NotesChange[] = [];
  const overlay = mount({ ...options, addons: [{ name: "far", setup: (given) => void ((host = given), given.onNotes((change) => heard.push(change))) }] });
  const root = overlay.host.shadowRoot!;
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector);
  return { overlay, host, heard, $, comments: () => Object.fromEntries(host.getNotes().map(({ id, comment }) => [id, comment])) };
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const saved = () => wait(COMMENT_SAVE_DELAY_MS + 60);

/** Open the note with this number, and its comment for editing. */
async function edit({ $ }: ReturnType<typeof start>, id: string): Promise<HTMLTextAreaElement> {
  await wait(50);
  $<HTMLElement>(`[data-note-id="${id}"] .badge`)!.click();
  $<HTMLButtonElement>(".card button.text")!.click();
  return $<HTMLTextAreaElement>(".card textarea")!;
}
function type(field: HTMLTextAreaElement, text: string): void {
  field.value = text;
  field.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

describe("a comment that is being typed", () => {
  it("is not lost when a change from elsewhere wins: it is saved over it, and the add-on is told", async () => {
    const at = start();
    at.host.applyNotes({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.heard.length = 0;
    at.host.applyNotes({ put: [note("a", "old", { color: "#00aa00" })] });
    expect(field.value).toBe("mine");
    await saved();
    expect(at.comments()).toEqual({ a: "mine" });
    expect(at.host.getNotes()[0]!.color).toBe("#00aa00");
    expect(at.heard.flatMap(({ put }) => put.map(({ comment }) => comment))).toEqual(["mine"]);
  });

  it("is saved over an old text that comes back once, then when the box closes: two people in one field do not go on forever", async () => {
    const at = start();
    at.host.applyNotes({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.host.applyNotes({ put: [note("a", "old")] });
    await saved();
    expect(at.comments()).toEqual({ a: "mine" });
    at.host.applyNotes({ put: [note("a", "old")] });
    await saved();
    expect(at.comments()).toEqual({ a: "old" });
    expect(field.value).toBe("mine");
    expect(at.$(".toast")!.hidden).toBe(true);
    at.$(".card")!.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    expect(at.comments()).toEqual({ a: "mine" });
  });

  it("is not written over a later change by a save or by a site that reads the notes", async () => {
    const at = start({ onChange: (now) => void now.notes.length });
    at.host.applyNotes({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.host.applyNotes({ put: [note("a", "old")] });
    await saved();
    at.heard.length = 0;
    at.host.applyNotes({ put: [note("a", "old")] });
    at.overlay.getDocument();
    await wait(AUTOSAVE_DELAY_MS + 100);
    expect(at.heard).toEqual([]);
    expect(at.comments()).toEqual({ a: "old" });
    expect(JSON.parse(localStorage.getItem(KEY)!).notes[0].comment).toBe("old");
    expect(field.value).toBe("mine");
    // (Handed over by the person, the notes hold what they see in the box.)
    await at.overlay.copyForAgent();
    expect(at.comments()).toEqual({ a: "mine" });
  });

  it("gives way to a new text once it is saved, however long the box stays open, and can be put back", async () => {
    const at = start();
    at.host.applyNotes({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.heard.length = 0;
    at.host.applyNotes({ put: [note("a", "mine, and theirs")] });
    expect(field.value).toBe("mine, and theirs");
    await wait(AUTOSAVE_DELAY_MS + 100);
    expect(at.heard).toEqual([]);
    expect(at.comments()).toEqual({ a: "mine, and theirs" });
    expect(at.$(".toast .msg")!.textContent).toContain("after you did");

    at.$<HTMLButtonElement>(".toast .act")!.click();
    expect(at.$(".toast .act")?.textContent ?? "").not.toContain("theirs");
    expect(at.comments()).toEqual({ a: "mine" });
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "mine" }] });
    at.overlay.save();
    expect(at.comments()).toEqual({ a: "mine" });
  });

  it("stays when it is not saved yet, and the other text can be taken", async () => {
    const at = start();
    at.host.applyNotes({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    at.host.applyNotes({ put: [note("a", "theirs")] });
    expect(field.value).toBe("mine");
    expect(at.$(".toast .msg")!.textContent).toContain("Yours is kept");
    await saved();
    expect(at.comments()).toEqual({ a: "mine" });
    at.$<HTMLButtonElement>(".toast .act")!.click();
    expect(at.comments()).toEqual({ a: "theirs" });
    await saved();
    expect(at.comments()).toEqual({ a: "theirs" });
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "theirs" }] });
  });

  it("keeps the caret at the end of a text that changed under it", async () => {
    const at = start();
    at.host.applyNotes({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    field.setSelectionRange(3, 3);
    at.host.applyNotes({ put: [note("a", "their new text")] });
    expect([field.selectionStart, field.selectionEnd]).toEqual([14, 14]);
    field.setSelectionRange(2, 2);
    at.host.applyNotes({ put: [note("a", "their newer text")] });
    expect([field.selectionStart, field.selectionEnd]).toEqual([2, 2]);
  });

  it("is told apart from what came from elsewhere, also on a site with its own onChange", async () => {
    const told: string[][] = [];
    const at = start({ onChange: (now) => void told.push(now.notes.map(({ comment }) => comment)) });
    at.host.applyNotes({ put: [note("a", "old"), note("b", "other")] });
    const field = await edit(at, "a");
    type(field, "mine");
    at.heard.length = 0;
    at.host.applyNotes({ put: [note("a", "theirs"), note("c", "new", { createdAt: "2026-12-11T11:00:00.000Z" })], remove: ["b"] });
    await saved();
    // (Only the typed note is the person's: neither the new one nor the deletion goes back to where it came from.)
    expect(at.heard).toMatchObject([{ put: [{ id: "a", comment: "mine" }], remove: [] }]);
    expect(told.at(-1)).toEqual(["mine", "new"]);
  });

  it("an open field nobody typed in shows the new comment", async () => {
    const at = start();
    at.host.applyNotes({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    at.host.applyNotes({ put: [note("a", "theirs")] });
    expect(field.value).toBe("theirs");
    await saved();
    expect(at.comments()).toEqual({ a: "theirs" });
  });

  it("keeps its note when that is deleted elsewhere, and the add-on is told that it stays", async () => {
    const at = start();
    at.host.applyNotes({ put: [note("a", "old"), note("b", "other")] });
    const field = await edit(at, "a");
    type(field, "not saved yet");
    at.heard.length = 0;
    at.host.applyNotes({ remove: ["a", "b"] });
    expect(at.comments()).toEqual({ a: "not saved yet" });
    expect(field.isConnected).toBe(true);
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "not saved yet" }], remove: [] });
    expect(at.$(".toast .msg")!.textContent).toContain("It stays");
  });

  it("an open note nobody types in goes, and the person is told", async () => {
    const at = start();
    at.host.applyNotes({ put: [note("a", "old")] });
    await edit(at, "a");
    at.host.applyNotes({ remove: ["a"] });
    expect(at.comments()).toEqual({});
    expect(at.$(".card")).toBeNull();
    expect(at.$(".toast .msg")!.textContent).toContain("deleted elsewhere");
  });
});

describe("a note's text that is edited on the page", () => {
  /** Start with "Show note text" on and one note, and open its text for editing. */
  async function editOnPage() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ text: true }));
    const at = start();
    at.host.applyNotes({ put: [note("a", "old")] });
    await wait(50);
    at.$(".label")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, composed: true }));
    const field = at.$<HTMLTextAreaElement>(".label-edit")!;
    at.heard.length = 0;
    return { at, field, clickAway: () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true })) };
  }

  it("stays with its note when that is deleted elsewhere, and what was typed is saved", async () => {
    const { at, field, clickAway } = await editOnPage();
    type(field, "mine");
    at.host.applyNotes({ remove: ["a"] });
    expect(field.isConnected).toBe(true);
    expect(at.$(".toast .msg")!.textContent).toContain("It stays");
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a" }], remove: [] });
    clickAway();
    expect(at.comments()).toEqual({ a: "mine" });
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "mine" }] });
  });

  it("shows a new comment from elsewhere when nobody typed in it, and saves nothing over that", async () => {
    const { at, field, clickAway } = await editOnPage();
    at.host.applyNotes({ put: [note("a", "theirs")] });
    expect(field.value).toBe("theirs");
    clickAway();
    expect(field.isConnected).toBe(false);
    expect(at.comments()).toEqual({ a: "theirs" });
    expect(at.heard).toEqual([]);
  });

  it("is saved over a new comment from elsewhere when the person typed in it, also one that is empty", async () => {
    const { at, field, clickAway } = await editOnPage();
    type(field, "mine");
    at.host.applyNotes({ put: [note("a", "theirs")] });
    expect(at.$(".toast .msg")!.textContent).toContain("press Esc to keep theirs");
    at.host.applyNotes({ put: [note("a", "")] });
    expect(field.value).toBe("mine");
    clickAway();
    expect(at.comments()).toEqual({ a: "mine" });
  });

  it("goes with its note when nobody typed in it, and the person is told", async () => {
    const { at, field } = await editOnPage();
    at.host.applyNotes({ remove: ["a"] });
    expect(field.isConnected).toBe(false);
    expect(at.comments()).toEqual({});
    expect(at.$(".toast .msg")!.textContent).toContain("deleted elsewhere");
  });
});

describe("notes from elsewhere", () => {
  it("are told to the site, when nobody types too", () => {
    const told: string[][] = [];
    const at = start({ onChange: (now) => void told.push(now.notes.map(({ id }) => id)) });
    at.host.applyNotes({ put: [note("a")] });
    at.host.applyNotes({ remove: ["a"] });
    expect(told).toEqual([["a"], []]);
    expect(at.heard).toEqual([]);
  });

  it("are in, whatever the site's own onChange does: its error is told in the console, and an unsaved text is told on too", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const at = start({ onChange: () => { throw new Error("the site's"); } });
    at.host.applyNotes({ put: [note("a", "old"), note("b")] });
    const field = await edit(at, "a");
    type(field, "mine");
    at.heard.length = 0;
    // (The note is typed in, so what is typed is saved first: the site is told of that in the middle of the merge.)
    expect(() => at.host.applyNotes({ put: [note("c", "new", { createdAt: "2026-12-11T11:00:00.000Z" })], remove: ["a", "b"] })).not.toThrow();
    expect(at.comments()).toEqual({ a: "mine", c: "new" });
    expect(at.heard[0]).toMatchObject({ put: [{ id: "a", comment: "mine" }] });
    expect(error.mock.calls.every((call) => call.join(" ").includes("the site's"))).toBe(true);
    error.mockRestore();
  });

  it("one that cannot be drawn does not get in, and the overlay mounts again", () => {
    const at = start();
    const bad = [{ type: "freehand", style: {} }, { type: "freehand", style: {}, points: null }, { type: "star", style: {} }];
    at.host.applyNotes({ put: [...bad.map((shape, i) => ({ ...note(`bad${i}`), kind: "drawing", shapes: [{ id: "s", ...shape }] })), note("good")] });
    expect(Object.keys(at.comments())).toEqual(["good"]);
    unmount();
    expect(Object.keys(start().comments())).toEqual(["good"]);
  });

  it("stop at what the page can save, and the person's own notes are still saved", async () => {
    const at = start();
    const long = "x".repeat(90_000);
    for (let i = 0; i < 40; i++) at.host.applyNotes({ put: [note(`n${i}`, long)] });
    expect(at.host.getNotes().length).toBeGreaterThan(15);
    expect(JSON.stringify(at.host.getNotes()).length).toBeLessThan(2_000_100);
    expect(at.$(".toast .msg")!.textContent).toContain("full");
    // (A note that is there can still be made shorter.)
    at.host.applyNotes({ put: [note("n0", "short")] });
    expect(at.comments().n0).toBe("short");
    unmount();
    expect(localStorage.getItem(KEY)).toContain("short");
  });

  it("a thousand notes come in over a full history without holding the page", () => {
    const at = start();
    const many = Array.from({ length: 900 }, (_, i) => note(`n${i}`, "", { createdAt: new Date(1.7e12 + i).toISOString() }));
    at.host.applyNotes({ put: [...many].reverse() });
    expect(at.host.getNotes().map(({ id }) => id)).toEqual(many.map(({ id }) => id));
  });
});

it("mount() on a page that has the overlay puts the add-ons on it", () => {
  const { overlay } = start();
  let got: AddonHost | undefined;
  expect(mount({ addons: [{ name: "second", setup: (host) => void (got = host) }] })).toBe(overlay);
  expect(got).toBeDefined();
});
