/** The notes store on its own, without the overlay: notes of a newer kind that another tab deletes, and what stays after `destroy`. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotesDocument } from "../notes";
import { createNotesDocument } from "../notes";
import { createNotesStore } from "../overlay-sync";
import type { NotesStore } from "../overlay-sync";
import { AUTOSAVE_DELAY_MS, loadNotes, saveNotes, storageKey, storedText } from "../storage";
import { openPage } from "./page";
import type { Page } from "./page";

const PATH = "/pricing";
const newer = (id: string) => ({ id, kind: "sticker", mode: "document", comment: "from a newer doodl" });

let page: Page;
let store: NotesStore;
const onNotes = vi.fn();

beforeEach(() => {
  page = openPage(`<main data-box="0 0 600 400">Words</main>`);
  onNotes.mockReset();
  store = createNotesStore({ quiet: () => true, flushTyping: () => {}, onNotes, onFull: () => {} });
});
afterEach(() => {
  store.destroy();
  vi.useRealTimers();
  page.close();
});

/** What another tab does: it writes the notes (`deleted`: the ids it deleted), and this tab hears of it. */
function otherTabSaves(ids: readonly string[], deleted: readonly string[] = []): void {
  const document = { ...createNotesDocument({ url: "https://example.com/pricing", title: "" }), unsupported: ids.map(newer) } as unknown as NotesDocument;
  saveNotes(PATH, document, Object.fromEntries(deleted.map((id) => [id, Date.now()])));
  page.win.dispatchEvent(new page.win.StorageEvent("storage", { key: storageKey(PATH) }));
}
const ids = (): string[] => store.unsupported().map(({ id }) => id);

describe("notes of a kind this version cannot show", () => {
  it("go when another tab deletes them, the last one too, and the next save does not bring it back", () => {
    otherTabSaves(["a", "b"]);
    store.open(PATH);
    expect(ids()).toEqual(["a", "b"]);

    otherTabSaves(["b"], ["a"]);
    expect(ids()).toEqual(["b"]);

    onNotes.mockReset();
    otherTabSaves([], ["a", "b"]);
    expect(onNotes).toHaveBeenCalledOnce();
    expect(ids()).toEqual([]);
    expect(store.document().unsupported ?? []).toEqual([]);

    store.write();
    const saved = loadNotes(PATH);
    expect(saved.kind === "ok" && [saved.document.notes, saved.document.unsupported ?? []]).toEqual([[], []]);
  });
});

describe("destroy", () => {
  it("drops the save that waits, and its listener for the page going away", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    // (the timers of the store are the window's)
    vi.spyOn(page.win, "setTimeout").mockImplementation(((run: () => void, ms: number) => setTimeout(run, ms)) as never);
    vi.spyOn(page.win, "clearTimeout").mockImplementation(((id: never) => clearTimeout(id)) as never);
    store.open(PATH);
    store.adopt({ ...store.document(), unsupported: [newer("a")] } as unknown as NotesDocument);

    store.save();
    expect(store.waiting).toBe(true);
    store.destroy();
    expect(store.waiting).toBe(false);
    page.win.dispatchEvent(new page.win.Event("pagehide"));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    expect(storedText(PATH)).toBeNull();

    // (the same without `destroy`: it is written)
    store.save();
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
    expect(storedText(PATH)).toContain("sticker");
  });

  it("leaves no listener for the page going away", () => {
    const remove = vi.spyOn(page.win, "removeEventListener");
    const add = vi.spyOn(page.win, "addEventListener");
    store.open(PATH);
    store.save();
    const [, flush] = add.mock.calls.find(([type]) => type === "pagehide")!;
    store.destroy();
    expect(remove.mock.calls.some(([type, run]) => (type as string) === "pagehide" && run === flush)).toBe(true);
  });
});
