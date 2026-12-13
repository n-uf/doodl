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
import { LINK_KEY, decodeLink } from "../share";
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
  /** This change comes from someone else, whatever the notes are here now. */
  const sent = (change: { put?: readonly unknown[]; remove?: readonly string[] }): void => host.applyNotes(() => change);
  return { overlay, host, heard, $, sent, comments: () => Object.fromEntries(host.getNotes().map(({ id, comment }) => [id, comment])) };
}

/** The message on the screen now. (One that is gone still has its words and its button, so a test that reads those alone cannot fail.) */
function told({ $ }: Pick<ReturnType<typeof start>, "$">): string {
  expect($(".toast")!.hidden, "a message is on the screen").toBe(false);
  return $(".toast .msg")!.textContent!;
}
/** Press the button of the message on the screen. */
function act(at: Pick<ReturnType<typeof start>, "$">): void {
  told(at);
  at.$<HTMLButtonElement>(".toast .act")!.click();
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
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.heard.length = 0;
    at.sent({ put: [note("a", "old", { color: "#00aa00" })] });
    expect(field.value).toBe("mine");
    await saved();
    expect(at.comments()).toEqual({ a: "mine" });
    expect(at.host.getNotes()[0]!.color).toBe("#00aa00");
    expect(at.heard.flatMap(({ put }) => put.map(({ comment }) => comment))).toEqual(["mine"]);
  });

  it("is saved over an old text that comes along with another change, each time, and the person is told", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    for (const color of ["#00aa00", "#0000aa"]) {
      at.sent({ put: [note("a", "old", { color })] });
      expect(told(at)).toContain("Your text is kept");
      await saved();
      expect(at.comments()).toEqual({ a: "mine" });
      expect(at.host.getNotes()[0]!.color).toBe(color);
      expect(field.value).toBe("mine");
    }
    act(at);
    expect(at.comments()).toEqual({ a: "old" });
    expect(field.value).toBe("old");
  });

  it("gives way to a new text that comes along with another change: only an old one is taken for left over", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.sent({ put: [note("a", "theirs", { color: "#00aa00" })] });
    expect(field.value).toBe("theirs");
    expect(told(at)).toContain("after you did");
    await saved();
    expect(at.comments()).toEqual({ a: "theirs" });
  });

  it("gives way to an old text that comes back alone: someone meant it", async () => {
    const at = start({ onChange: (now) => void now.notes.length });
    at.sent({ put: [note("a", "")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    type(field, "mine and more");
    await saved();
    at.heard.length = 0;
    // They take the last words away, clear it, bring the words back, and clear it again.
    for (const text of ["mine", "", "mine and more", ""]) {
      at.sent({ put: [note("a", text)] });
      expect(field.value).toBe(text);
      await saved();
      expect(at.comments()).toEqual({ a: text });
    }
    await wait(AUTOSAVE_DELAY_MS + 100);
    expect(JSON.parse(localStorage.getItem(KEY)!).notes[0].comment).toBe("");
    expect(at.heard).toEqual([]);
  });

  it("an old text is known also when the other change came in another order of fields, and is none when only the order differs", async () => {
    const at = start();
    at.sent({ put: [note("a", "old", { color: "#00aa00", pin: { dx: 1, dy: 2 } })] });
    const field = await edit(at, "a");
    // (A colour picked here puts the colour at the end of the note.)
    at.$<HTMLButtonElement>('.card .swatch[title="Green"]')!.click();
    type(field, "mine");
    await saved();
    const back = { ...at.host.getNotes()[0]!, comment: "old" };
    at.sent({ put: [Object.fromEntries(Object.entries(back).reverse())] });
    expect(field.value).toBe("old");
  });

  it("counts as saved when it was typed and taken back at once", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "old!");
    type(field, "old");
    at.sent({ put: [note("a", "theirs")] });
    expect(field.value).toBe("theirs");
    await saved();
    expect(at.comments()).toEqual({ a: "theirs" });
  });

  it("is brought back by Undo when another text took its place, whatever is said or changed after that", async () => {
    const at = start();
    at.sent({ put: [note("a", "old"), note("b", "other")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.sent({ put: [note("a", "their")] });
    // (They go on typing, and pick a colour.)
    at.sent({ put: [note("a", "their text")] });
    at.sent({ put: [note("a", "their text", { color: "#00aa00" })] });
    expect(field.value).toBe("their text");
    at.$(".card textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    at.$(".card")!.querySelector(".text")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    const undo = at.$<HTMLButtonElement>(".dock .undo:not([hidden])")!;
    expect(undo.getAttribute("aria-label")).toContain("replace your text of note 1");
    undo.click();
    expect(at.comments()).toEqual({ a: "mine", b: "other" });
    expect(at.host.getNotes()[0]!.color).toBe("#00aa00");
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "mine" }] });
  });

  it("the way back to it is not taken by an add-on's message, which comes after it", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.sent({ put: [note("a", "theirs")] });
    at.host.notify("Cy joined.");
    at.host.notify("Bob joined.");
    expect(at.$(".toast .act")!.textContent).toBe("Put mine back");
    act(at);
    expect(at.comments()).toEqual({ a: "mine" });
    expect(told(at)).toBe("Bob joined.");
    at.host.notify("Bob left.");
    expect(told(at)).toBe("Bob left.");
    // (Of the ones that wait, an error is not lost to what is said after it.)
    at.sent({ put: [note("a", "theirs again")] });
    at.host.notify("Connection lost.", "error");
    at.host.notify("Cy left.");
    act(at);
    expect(told(at)).toBe("Connection lost.");
  });

  it("in a composition is left alone until that ends, also one that starts before anything is typed", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    const compose = (name: string): boolean => field.dispatchEvent(new CompositionEvent(name));
    // Begun and given up: the field then shows their text.
    compose("compositionstart");
    at.sent({ put: [note("a", "theirs")] });
    expect(field.value).toBe("old");
    compose("compositionend");
    expect(field.value).toBe("theirs");
    await saved();
    expect(at.comments()).toEqual({ a: "theirs" });
    // Begun and finished: what was composed is saved over theirs, and the person is told.
    compose("compositionstart");
    at.sent({ put: [note("a", "theirs again")] });
    type(field, "theirs, 漢字");
    expect(at.comments()).toEqual({ a: "theirs again" });
    compose("compositionend");
    expect(field.value).toBe("theirs, 漢字");
    expect(told(at)).toContain("Your text is kept");
    await saved();
    expect(at.comments()).toEqual({ a: "theirs, 漢字" });
    // Handed over before its end: the same.
    compose("compositionstart");
    type(field, "字");
    at.sent({ put: [note("a", "late")] });
    await at.overlay.copyForAgent();
    expect(at.comments()).toEqual({ a: "字" });
    compose("compositionend");
    expect(field.value).toBe("字");
  });

  it("is in what the person hands over, though it was not saved yet: the brief, the link", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    // (A composition under way is what a plain read leaves out.)
    field.dispatchEvent(new CompositionEvent("compositionstart"));
    const made: Blob[] = [];
    const create = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => (made.push(blob as Blob), "blob:none"));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const copied = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    try {
      type(field, "for the brief");
      at.overlay.downloadBrief();
      expect(await made[0]!.text()).toContain("for the brief");
      type(field, "for the link");
      expect(at.comments()).toEqual({ a: "for the brief" });
      await at.overlay.copyLink();
      expect(at.comments()).toEqual({ a: "for the link" });
      expect(await decodeLink(copied.mock.calls.at(-1)![0].split(LINK_KEY)[1]!)).toContain("for the link");
    } finally {
      for (const spy of [create, click, copied]) spy.mockRestore();
    }
  });

  it("gives way to a new text once it is saved, however long the box stays open, and can be put back", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    at.heard.length = 0;
    at.sent({ put: [note("a", "mine, and theirs")] });
    expect(field.value).toBe("mine, and theirs");
    await wait(AUTOSAVE_DELAY_MS + 100);
    expect(at.heard).toEqual([]);
    expect(at.comments()).toEqual({ a: "mine, and theirs" });
    expect(told(at)).toContain("after you did");

    act(at);
    expect(at.$(".toast .act")?.textContent ?? "").not.toContain("theirs");
    expect(at.comments()).toEqual({ a: "mine" });
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "mine" }] });
    at.overlay.save();
    expect(at.comments()).toEqual({ a: "mine" });
  });

  it("stays when it is not saved yet, and the other text can be taken", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    at.sent({ put: [note("a", "theirs")] });
    expect(field.value).toBe("mine");
    expect(told(at)).toContain("Your text is kept");
    await saved();
    expect(at.comments()).toEqual({ a: "mine" });
    act(at);
    expect(at.comments()).toEqual({ a: "theirs" });
    // (Their own choice is not told back to them, as a change of someone else's.)
    expect(at.$(".toast")!.hidden).toBe(true);
    await saved();
    expect(at.comments()).toEqual({ a: "theirs" });
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "theirs" }] });
  });

  it("keeps the caret at the end of a text that changed under it", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    field.setSelectionRange(3, 3);
    at.sent({ put: [note("a", "their new text")] });
    expect([field.selectionStart, field.selectionEnd]).toEqual([14, 14]);
    field.setSelectionRange(2, 2);
    at.sent({ put: [note("a", "their newer text")] });
    expect([field.selectionStart, field.selectionEnd]).toEqual([2, 2]);
  });

  it("is told apart from what came from elsewhere, also on a site with its own onChange", async () => {
    const told: string[][] = [];
    const at = start({ onChange: (now) => void told.push(now.notes.map(({ comment }) => comment)) });
    at.sent({ put: [note("a", "old"), note("b", "other")] });
    const field = await edit(at, "a");
    type(field, "mine");
    at.heard.length = 0;
    at.sent({ put: [note("a", "theirs"), note("c", "new", { createdAt: "2026-12-11T11:00:00.000Z" })], remove: ["b"] });
    await saved();
    // (Only the typed note is the person's: neither the new one nor the deletion goes back to where it came from.)
    expect(at.heard).toMatchObject([{ put: [{ id: "a", comment: "mine" }], remove: [] }]);
    expect(told.at(-1)).toEqual(["mine", "new"]);
  });

  it("an open field nobody typed in shows the new comment", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    at.sent({ put: [note("a", "theirs")] });
    expect(field.value).toBe("theirs");
    await saved();
    expect(at.comments()).toEqual({ a: "theirs" });
  });

  it("keeps its note when that is deleted elsewhere, and the add-on is told that it stays", async () => {
    const at = start();
    at.sent({ put: [note("a", "old"), note("b", "other")] });
    const field = await edit(at, "a");
    type(field, "not saved yet");
    at.heard.length = 0;
    at.sent({ remove: ["a", "b"] });
    expect(at.comments()).toEqual({ a: "not saved yet" });
    expect(field.isConnected).toBe(true);
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "not saved yet" }], remove: [] });
    expect(told(at)).toContain("It stays");
  });

  it("an open note nobody types in goes, and the person is told", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    await edit(at, "a");
    at.sent({ remove: ["a"] });
    expect(at.comments()).toEqual({});
    expect(at.$(".card")).toBeNull();
    expect(told(at)).toContain("deleted elsewhere");
  });
});

describe("a comment the person wrote before, with no field they type in", () => {
  const leave = (at: ReturnType<typeof start>): void => {
    for (const selector of [".card textarea", ".card .text"]) at.$(selector)?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
  };
  const undo = (at: ReturnType<typeof start>) => at.$<HTMLButtonElement>(".dock .undo:not([hidden])")!;
  /** Close the message on the screen, so the next one that is read is a new one. */
  const dismiss = (at: ReturnType<typeof start>): void => at.$<HTMLButtonElement>(".toast .x")!.click();
  /** The note "a" with "mine" typed over "old", and its box closed. */
  async function wrote() {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    type(await edit(at, "a"), "mine");
    await saved();
    leave(at);
    return at;
  }
  /** The person is told that "mine" is gone, and both ways back work: the button, then (after they write again) Undo. */
  function expectWayBack(at: ReturnType<typeof start>): void {
    expect(told(at)).toContain("text of note 1 after you did");
    act(at);
    expect(at.comments()).toEqual({ a: "mine" });
    at.sent({ put: [note("a", "theirs, at last")] });
    expect(told(at)).toContain("text of note 1 after you did");
    leave(at);
    expect(undo(at).getAttribute("aria-label")).toContain("replace your text of note 1");
    undo(at).click();
    expect(at.comments()).toEqual({ a: "mine" });
  }

  it("is told of when another text takes its place after its box was closed", async () => {
    const at = await wrote();
    at.sent({ put: [note("a", "theirs")] });
    expectWayBack(at);
    // (Put back twice: one press of Undo was enough, and no step is left that does nothing.)
    expect(undo(at).getAttribute("aria-disabled")).toBe("true");
  });

  it("is told of when an old text comes along with a colour after its box was closed", async () => {
    const at = await wrote();
    at.sent({ put: [note("a", "old", { color: "#00aa00" })] });
    expectWayBack(at);
  });

  it("is told of when they type on after Undo brought it back", async () => {
    const at = await wrote();
    at.sent({ put: [note("a", "theirs")] });
    dismiss(at);
    undo(at).click();
    expect(at.comments()).toEqual({ a: "mine" });
    at.sent({ put: [note("a", "theirs, more")] });
    expectWayBack(at);
  });

  it("is told of when they type on after Put mine back, with the box still open", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    for (const text of ["theirs", "theirs, more"]) {
      at.sent({ put: [note("a", text)] });
      expect(field.value).toBe(text);
      act(at);
      expect(field.value).toBe("mine");
    }
    at.sent({ put: [note("a", "theirs, and more")] });
    expectWayBack(at);
  });

  it("is told of when its box was closed in a composition that changed nothing", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    await saved();
    field.dispatchEvent(new CompositionEvent("compositionstart"));
    at.sent({ put: [note("a", "theirs")] });
    expect(field.value).toBe("mine");
    at.overlay.host.shadowRoot!.querySelector<HTMLButtonElement>(".card .close")?.click();
    if (at.$(".card")) document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true }));
    expect(at.$(".card")).toBeNull();
    expect(at.comments()).toEqual({ a: "theirs" });
    expectWayBack(at);
  });

  it("is not called theirs: a text taken from them, or undone back to, gives way without a word", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    const field = await edit(at, "a");
    type(field, "mine");
    at.sent({ put: [note("a", "theirs")] });
    act(at);
    expect(at.comments()).toEqual({ a: "theirs" });
    leave(at);
    at.$<HTMLButtonElement>(".toast .x")!.click();
    at.sent({ put: [note("a", "theirs, more")] });
    expect(at.comments()).toEqual({ a: "theirs, more" });
    expect(at.$(".toast")!.hidden).toBe(true);
  });

  it("stays the person's own when the other one goes back to it, and it is typed again", async () => {
    const at = await wrote();
    at.sent({ put: [note("a", "theirs")] });
    at.sent({ put: [note("a", "mine")] });
    dismiss(at);
    const field = await edit(at, "a");
    for (const text of ["mine!", "mine"]) {
      type(field, text);
      await saved();
    }
    leave(at);
    at.sent({ put: [note("a", "theirs again")] });
    expectWayBack(at);
  });

  it("is not told of when only a space around it changed, and then still of another text", async () => {
    const at = await wrote();
    at.sent({ put: [note("a", "mine ")] });
    expect(at.$(".toast")!.hidden).toBe(true);
    at.sent({ put: [note("a", "theirs")] });
    expect(told(at)).toContain("after you did");
    act(at);
    expect(at.comments()).toEqual({ a: "mine " });
  });

  it("is told of by the note's number, when it is one of several", async () => {
    const at = start();
    at.sent({ put: ["a", "b"].map((id, at) => note(id, "old", { createdAt: `2026-12-11T10:0${at}:00.000Z` })) });
    type(await edit(at, "b"), "mine");
    await saved();
    leave(at);
    at.sent({ put: [note("b", "theirs", { createdAt: "2026-12-11T10:01:00.000Z" })] });
    expect(told(at)).toContain("text of note 2 after you did");
    act(at);
    expect(at.comments()).toEqual({ a: "old", b: "mine" });
  });
});

describe("a note's text that is edited on the page", () => {
  /** Start with "Show note text" on and one note, and open its text for editing. */
  async function editOnPage() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ text: true }));
    const at = start();
    at.sent({ put: [note("a", "old")] });
    await wait(50);
    at.$(".label")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, composed: true }));
    const field = at.$<HTMLTextAreaElement>(".label-edit")!;
    at.heard.length = 0;
    // (A whole click: a change from elsewhere waits for the release.)
    const clickAway = (): void => void ["pointerdown", "pointerup"].forEach((type) => document.body.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true })));
    return { at, field, clickAway };
  }

  it("stays with its note when that is deleted elsewhere, and what was typed is saved", async () => {
    const { at, field, clickAway } = await editOnPage();
    type(field, "mine");
    at.sent({ remove: ["a"] });
    expect(field.isConnected).toBe(true);
    expect(told(at)).toContain("It stays");
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a" }], remove: [] });
    clickAway();
    expect(at.comments()).toEqual({ a: "mine" });
    expect(at.heard.at(-1)).toMatchObject({ put: [{ id: "a", comment: "mine" }] });
  });

  it("shows a new comment from elsewhere when nobody typed in it, and saves nothing over that", async () => {
    const { at, field, clickAway } = await editOnPage();
    at.sent({ put: [note("a", "theirs")] });
    expect(field.value).toBe("theirs");
    clickAway();
    expect(field.isConnected).toBe(false);
    expect(at.comments()).toEqual({ a: "theirs" });
    expect(at.heard).toEqual([]);
  });

  it("is saved over a new comment from elsewhere when the person typed in it, also one that is empty", async () => {
    const { at, field, clickAway } = await editOnPage();
    type(field, "mine");
    at.sent({ put: [note("a", "theirs")] });
    expect(told(at)).toContain("press Esc to keep theirs");
    at.sent({ put: [note("a", "")] });
    expect(field.value).toBe("mine");
    clickAway();
    expect(at.comments()).toEqual({ a: "mine" });
  });

  it("is not warned about when only a space around the text changed elsewhere", async () => {
    const { at, field } = await editOnPage();
    type(field, "mine");
    at.sent({ put: [note("a", "old ")] });
    expect(at.$(".toast")!.hidden).toBe(true);
    expect(field.value).toBe("mine");
  });

  it("is told of when another text takes its place later, and Undo has it", async () => {
    const { at, field, clickAway } = await editOnPage();
    type(field, "mine");
    clickAway();
    expect(at.comments()).toEqual({ a: "mine" });
    at.sent({ put: [note("a", "theirs")] });
    expect(at.comments()).toEqual({ a: "theirs" });
    expect(told(at)).toContain("after you did");
    at.$<HTMLButtonElement>(".toast .x")!.click();
    at.$<HTMLButtonElement>(".dock .undo:not([hidden])")!.click();
    expect(at.comments()).toEqual({ a: "mine" });
  });

  it("goes with its note when nobody typed in it, and the person is told", async () => {
    const { at, field } = await editOnPage();
    at.sent({ remove: ["a"] });
    expect(field.isConnected).toBe(false);
    expect(at.comments()).toEqual({});
    expect(told(at)).toContain("deleted elsewhere");
  });
});

describe("an address that ends like an add-on's link", () => {
  const address = location.href;
  afterEach(() => history.replaceState(history.state, "", address));
  const open = (hash: string) => history.replaceState(history.state, "", `${location.pathname}${location.search}${hash}`);

  it("is the site's own when no add-on has that name", () => {
    open("#doodl-tips=3");
    start();
    expect(location.hash).toBe("#doodl-tips=3");
  });

  it("opens that add-on, also one that is put on after a router changed the address, and is taken off then", () => {
    open("#/team#doodl-late=abc");
    const at = start();
    expect(location.hash).toBe("#/team#doodl-late=abc");
    expect(at.host.path()).toBe(`${location.pathname}#/team`);
    const payloads: (string | undefined)[] = [];
    const late = { name: "late", setup: (host: AddonHost) => void payloads.push(host.linkPayload) };
    at.overlay.use(late);
    expect(location.hash).toBe("#/team");
    expect(at.host.path()).toBe(`${location.pathname}#/team`);
    unmount();
    open("#doodl-late=abc");
    const again = start();
    open("#/about");
    again.overlay.use(late);
    expect(payloads).toEqual(["abc", "abc"]);
    expect(location.hash).toBe("#/about");
  });
});

describe("an add-on that answers what the person did", () => {
  it("is seen in the open note: its text and its colour", async () => {
    const at = start();
    at.sent({ put: [note("a", "old")] });
    at.host.onNotes(({ put: [changed] }) => {
      if (changed?.comment === "hello") at.host.applyNotes(([first]) => ({ put: [{ ...first!, comment: "hello (checked)" }] }));
      else if (changed?.color === "#30a46c") at.host.applyNotes(([first]) => ({ put: [{ ...first!, color: "#3e63dd" }] }));
    });
    const field = await edit(at, "a");
    type(field, "hello");
    await saved();
    expect(at.comments()).toEqual({ a: "hello (checked)" });
    expect(field.value).toBe("hello (checked)");
    const picked = () => [...at.overlay.host.shadowRoot!.querySelectorAll('.card .swatch[aria-pressed="true"]')].map((swatch) => swatch.getAttribute("title"));
    at.$<HTMLButtonElement>('.card .swatch[title="Green"]')!.click();
    await wait(50);
    expect(at.host.getNotes()[0]!.color).toBe("#3e63dd");
    expect(picked()).toEqual(["Blue"]);
  });

  it("and another one that answers that, and so on, do not hold the page: timers run, and what is typed is saved", async () => {
    const at = start();
    at.sent({ put: [note("a", "old"), note("b")] });
    const field = await edit(at, "a");
    // (They give up in the end, so that this fails, and does not hang, without the break.)
    const until = performance.now() + 4000;
    let answers = 0;
    const answer = (host: AddonHost, color: string) =>
      host.onNotes(() => {
        if (performance.now() > until) return;
        answers++;
        host.applyNotes((notes) => ({ put: notes.filter(({ id }) => id === "b").map((one) => ({ ...one, color })) }));
      });
    answer(at.host, "#00aa00");
    const off = at.overlay.use({ name: "other", setup: (host) => answer(host, "#0000aa") });
    type(field, "first");
    await saved();
    const before = answers;
    type(field, "second");
    await saved();
    await wait(AUTOSAVE_DELAY_MS + 100);
    expect(performance.now()).toBeLessThan(until);
    expect(answers).toBeGreaterThan(before);
    expect(JSON.parse(localStorage.getItem(KEY)!).notes[0].comment).toBe("second");
    off();
  });
});

describe("notes from elsewhere", () => {
  it("are told to the site, when nobody types too", () => {
    const told: string[][] = [];
    const at = start({ onChange: (now) => void told.push(now.notes.map(({ id }) => id)) });
    at.sent({ put: [note("a")] });
    at.sent({ remove: ["a"] });
    expect(told).toEqual([["a"], []]);
    expect(at.heard).toEqual([]);
  });

  it("are in, whatever the site's own onChange does: its error is told in the console, and an unsaved text is told on too", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const at = start({ onChange: () => { throw new Error("the site's"); } });
    at.sent({ put: [note("a", "old"), note("b")] });
    const field = await edit(at, "a");
    type(field, "mine");
    at.heard.length = 0;
    // (The note is typed in, so what is typed is saved first: the site is told of that in the middle of the merge.)
    expect(() => at.sent({ put: [note("c", "new", { createdAt: "2026-12-11T11:00:00.000Z" })], remove: ["a", "b"] })).not.toThrow();
    expect(at.comments()).toEqual({ a: "mine", c: "new" });
    expect(at.heard[0]).toMatchObject({ put: [{ id: "a", comment: "mine" }] });
    expect(error.mock.calls.every((call) => call.join(" ").includes("the site's"))).toBe(true);
    error.mockRestore();
  });

  it("one that cannot be drawn does not get in, and the overlay mounts again", () => {
    const at = start();
    const bad = [{ type: "freehand", style: {} }, { type: "freehand", style: {}, points: null }, { type: "star", style: {} }];
    at.sent({ put: [...bad.map((shape, i) => ({ ...note(`bad${i}`), kind: "drawing", shapes: [{ id: "s", ...shape }] })), note("good")] });
    expect(Object.keys(at.comments())).toEqual(["good"]);
    unmount();
    expect(Object.keys(start().comments())).toEqual(["good"]);
  });

  it("that are the same as they were leave the person their Undo", async () => {
    const at = start();
    at.sent({ put: [note("a", "old"), note("b")] });
    await edit(at, "a");
    at.$<HTMLButtonElement>('.card .swatch[title="Green"]')!.click();
    const green = at.host.getNotes()[0]!.color;
    expect(green).toBeTruthy();
    at.$(".card textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    at.$(".card")!.querySelector(".text")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    const undo = at.$<HTMLButtonElement>(".dock .undo:not([hidden])")!;
    const label = undo.getAttribute("aria-label");
    expect(undo.getAttribute("aria-disabled")).toBe("false");
    at.host.applyNotes((notes) => ({ put: notes }));
    expect(undo.getAttribute("aria-label")).toBe(label);
    undo.click();
    expect(at.host.getNotes()[0]!.color).not.toBe(green);
  });

  it("stop at what the page can save, and the person's own notes are still saved", async () => {
    const at = start();
    const long = "x".repeat(90_000);
    for (let i = 0; i < 40; i++) at.sent({ put: [note(`n${i}`, long)] });
    expect(at.host.getNotes().length).toBeGreaterThan(15);
    expect(JSON.stringify(at.host.getNotes()).length).toBeLessThan(2_000_100);
    expect(told(at)).toContain("full");
    // (A note that is there can still be made shorter.)
    at.sent({ put: [note("n0", "short")] });
    expect(at.comments().n0).toBe("short");
    unmount();
    expect(localStorage.getItem(KEY)).toContain("short");
  });

  it("a thousand notes come in over a full history without holding the page", () => {
    const at = start();
    const many = Array.from({ length: 900 }, (_, i) => note(`n${i}`, "", { createdAt: new Date(1.7e12 + i).toISOString() }));
    at.sent({ put: [...many].reverse() });
    expect(at.host.getNotes().map(({ id }) => id)).toEqual(many.map(({ id }) => id));
  });
});

it("an add-on's panel has the focus where the add-on wants it, its styles while it is open, and closes by Escape", () => {
  const { host, overlay } = start();
  const root = overlay.host.shadowRoot!;
  const onClose = vi.fn();
  const content = document.createElement("div");
  content.className = "far-panel";
  content.innerHTML = `<input type="text" data-focus>`;
  host.openPanel({ title: "Far", content, styles: ".far-panel{width:123px}", onClose });
  expect(root.activeElement).toBe(content.querySelector("input"));
  expect(getComputedStyle(content).width).toBe("123px");
  const sheets = root.adoptedStyleSheets.length;
  root.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true, cancelable: true }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(root.querySelector(".panel")).toBeNull();
  expect(root.adoptedStyleSheets).toHaveLength(sheets - 1);
});

describe("what an add-on shows over the page", () => {
  const far = (text: string): HTMLElement => Object.assign(document.createElement("div"), { className: "far", innerHTML: `<button>${text}</button>` });
  const styles = (width: number): string => `.far{position:absolute;inset:0;width:${width}px;pointer-events:auto}`;
  const show = (at: ReturnType<typeof start>, text: string, width: number) => {
    const content = far(text);
    return { content, away: at.host.showOverPage(content, styles(width)), width: () => getComputedStyle(content).width };
  };

  it("is below the overlay's own bars, and presses and the focus go past it", () => {
    const at = start();
    const { content } = show(at, "here", 4000);
    // (A press on it is one on the page, though the content asks for presses.)
    const { x, y } = page.querySelector("#one")!.getBoundingClientRect();
    expect(document.elementFromPoint(x + 5, y + 5)!.id).toBe("one");
    content.querySelector("button")!.focus();
    expect(at.overlay.host.shadowRoot!.activeElement).toBeNull();
    const over = getComputedStyle(content.parentElement!);
    expect(Number(over.zIndex)).toBeLessThan(Number(getComputedStyle(at.$(".dock")!).zIndex));
    expect([over.position, over.width, over.height]).toEqual(["fixed", `${innerWidth}px`, `${innerHeight}px`]);
    // (What the add-on can tell the overlay by: see the design note.)
    expect((content.getRootNode() as ShadowRoot).host).toBe(at.overlay.host);
  });

  it("goes with its styles, once, and leaves another layer of the add-on alone", () => {
    const at = start();
    const before = at.overlay.host.shadowRoot!.adoptedStyleSheets.length;
    const one = show(at, "one", 100);
    const two = show(at, "two", 200);
    // (The later styles win where both name the same class, as on any page.)
    two.away();
    expect([one.content.isConnected, two.content.isConnected, one.width()]).toEqual([true, false, "100px"]);
    const three = show(at, "three", 300);
    expect(() => two.away()).not.toThrow();
    expect([one.content.isConnected, three.content.isConnected, three.width()]).toEqual([true, true, "300px"]);
    one.away();
    expect([three.content.isConnected, three.width()]).toEqual([true, "300px"]);
    three.away();
    expect(at.$(".over")).toBeNull();
    expect(at.overlay.host.shadowRoot!.adoptedStyleSheets).toHaveLength(before);
  });

  it("leaves no styles behind when its content cannot be put in", () => {
    const at = start();
    const before = at.overlay.host.shadowRoot!.adoptedStyleSheets.length;
    expect(() => at.host.showOverPage(document as unknown as HTMLElement, styles(100))).toThrow();
    expect(at.$(".over")).toBeNull();
    expect(at.overlay.host.shadowRoot!.adoptedStyleSheets).toHaveLength(before);
  });

  it("goes when the add-on is taken off, and nothing it does later brings it back or throws", () => {
    const at = start();
    let host!: AddonHost;
    const off = at.overlay.use({ name: "second", setup: (given) => void (host = given) });
    const mine = show(at, "far", 100);
    const content = far("second");
    const away = host.showOverPage(content, styles(200));
    off();
    expect([content.isConnected, mine.content.isConnected, mine.width()]).toEqual([false, true, "100px"]);
    expect(() => (away(), away())).not.toThrow();
    const late = far("late");
    expect(() => host.showOverPage(late)()).not.toThrow();
    host.showOverPage(late);
    expect([late.isConnected, mine.content.isConnected]).toEqual([false, true]);
  });
});

it("mount() on a page that has the overlay puts the add-ons on it", () => {
  const { overlay } = start();
  let got: AddonHost | undefined;
  expect(mount({ addons: [{ name: "second", setup: (host) => void (got = host) }] })).toBe(overlay);
  expect(got).toBeDefined();
});
