/**
 * The notes of the page's path, and the copy of them in storage: restored when the path is opened, written 500 ms after a
 * change, and made one with what another tab of the page saved (see `sync.ts`, which has the rules, and `storage.ts`).
 *
 * The overlay changes `notes` in place (the notes in it are never changed: one is replaced), and says so with `save`. What
 * another tab did is put in when nothing is going on here (`StoreHooks.quiet`), and the overlay is told.
 */

import { MAX_NOTES } from "./import";
import { cleanPageUrl, createNotesDocument } from "./notes";
import type { Note, NotesDocument } from "./notes";
import { AUTOSAVE_DELAY_MS, loadNotes, pagePath, saveNotes, storageKey, storedText } from "./storage";
import { sync } from "./sync";
import type { Tombs } from "./sync";

/** How often it is looked whether what another tab did can be shown now. */
const QUIET_POLL_MS = 250;

export interface StoreHooks {
  /** Nothing is being pressed, dragged or typed, and no note is open: what came from another tab can be shown. */
  quiet(): boolean;
  /** Put what is typed in an open box in its note now: the notes are about to be read. */
  flushTyping(): void;
  /** What another tab did is in the notes. */
  onNotes(): void;
  /** The notes could not be written: storage is full or blocked. (Said once.) */
  onFull(): void;
}

export interface NotesStore {
  /** The notes of the path: the same array for as long as the overlay is there. */
  readonly notes: Note[];
  /** The path they are of. */
  readonly path: string;
  /** The notes of a kind this version cannot show, as notes to count and to merge (they are kept by id, like the others). */
  unsupported(): Note[];
  /** Take the notes of another path. Returns what to tell the person, if they could not be read. */
  open(path: string): string | undefined;
  /** The notes as a document, with what is typed in an open box. */
  document(): NotesDocument;
  /** Take the notes of this document, which is this one with others added. */
  adopt(document: NotesDocument): void;
  /** This note was undone back into this tab: an older copy of the list of deleted notes does not delete it again. */
  revive(id: string): void;
  /** Something changed: write it a moment after the last change. */
  save(): void;
  /** A change is waiting to be written. */
  readonly waiting: boolean;
  /** Write now if a change is waiting (the page is closing, the path changes, or the overlay goes). */
  flush(): void;
  /** Write now, waiting or not. */
  write(): void;
  /** Stop listening. A save that waits is dropped: `flush` first to keep it. */
  destroy(): void;
}

/** The notes of the path the page is on now. (`open` it first: nothing is read before.) */
export function createNotesStore(hooks: StoreHooks): NotesStore {
  const notes: Note[] = [];
  let path = "";
  /** The document they came from: its `notes` are not kept up to date, the rest is as it was read. */
  let source: NotesDocument;
  /** The URL and title of the path, recorded when it is opened. */
  let recorded: { url: string; title: string };
  /** The notes as this tab last took them in from storage, or wrote them (see `sync.ts`). */
  let base: Note[] = [];
  /** The saved text this tab last took in or wrote: a pull of the same text has nothing new to take. */
  let lastText: string | null = null;
  /** Something that came from another tab is not shown yet (something is going on here). */
  let unshown = false;
  /** When each note was last undone back into this tab (ms). */
  const revived: Tombs = {};
  let saveTimer: number | undefined;
  let pullTimer: number | undefined;
  let warned = false;

  const record = (): void => void (recorded = { url: cleanPageUrl(window.location.href), title: document.title });
  const put = (next: readonly Note[]): void => void notes.splice(0, notes.length, ...next);
  const unsupported = (): Note[] => (source.unsupported ?? []) as unknown as Note[];

  function currentDocument(): NotesDocument {
    // What was typed in an open box in the last moment is in the document (the brief, the copy, the downloads, the
    // share link and the saves all read it here).
    hooks.flushTyping();
    // The page the notes are of. While it is still on `path` the live URL and title are used (an app sets its title after the
    // route changes). Once it has moved on (a route change deferred while a comment is typed) the URL and title recorded for
    // `path` are used, so notes are never written with another path's address.
    if (pagePath(window.location) === path) record();
    const { url, title } = recorded;
    return { ...source, page: { url, ...(title ? { title } : {}), exportedAt: new Date().toISOString() }, notes: [...notes] };
  }

  /** Wait for quiet (looking only at that, not at storage), then take in what came from the other tab. */
  const poll = (): void => {
    pullTimer = window.setTimeout(() => (hooks.quiet() ? reconcile(false, true) : poll()), QUIET_POLL_MS);
  };
  /**
   * This tab's notes and the saved ones are made one (see `sync.ts`). `save`: a save that was waiting; otherwise another tab
   * saved (`pull`). What is stored is always merged with this tab's notes, also while something is going on here; what the
   * merge brings in is shown only when it is quiet, and waits for that otherwise. `force`: also when the text is the same.
   */
  function reconcile(save: boolean, force = save): void {
    window.clearTimeout(pullTimer);
    const text = storedText(path);
    if (!force && !unshown && text === lastText) return;
    const read = loadNotes(path);
    // (A cleared or unreadable copy is not another tab's work: this tab keeps its notes, and writes them with its next save.)
    if (read.kind !== "ok" && !save) {
      lastText = text;
      return;
    }
    // (The document first: it takes in what was typed in the last moment.)
    const mine = currentDocument();
    const theirs = read.kind === "ok" ? ((read.document.unsupported ?? []) as unknown as Note[]) : [];
    const kinds = new Set([...theirs, ...unsupported()].map((note) => note.id));
    const done = sync(
      { base, notes: [...notes, ...unsupported()], revived },
      read.kind === "ok" ? { notes: [...read.document.notes, ...theirs], deleted: read.deleted } : undefined,
      save,
      hooks.quiet(),
      Date.now(),
      MAX_NOTES,
      // (The notes of a kind this version cannot show are in the list, and go back into the file's notes with the others.)
      (saved) => saveNotes(path, { ...mine, notes: saved.notes, unsupported: [] }, saved.deleted),
    );
    unshown = !!done.later;
    if (unshown) poll();
    if (done.base) base = [...done.base];
    if (done.show) {
      const other = done.show.filter((note) => kinds.has(note.id));
      put(done.show.filter((note) => !kinds.has(note.id)));
      // (None: the other tab deleted the last one, and it goes here too.)
      source.unsupported = other.length ? (other as unknown as NotesDocument["unsupported"]) : undefined;
      hooks.onNotes();
    }
    lastText = storedText(path);
    if (done.failed && !warned) {
      warned = true;
      hooks.onFull();
    }
  }

  const flush = (): void => void (saveTimer !== undefined && write());
  /** No save waits any more. */
  function dropSave(): void {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
    window.removeEventListener("pagehide", flush);
  }
  function write(): void {
    dropSave();
    reconcile(true);
  }

  // Another tab saved (any change in storage: a pull that finds nothing new does nothing), or this page came back (from the
  // back/forward cache or a tab brought to the front: it turns visible): take it in.
  const pull = (): void => reconcile(false);
  const gone = new AbortController();
  window.addEventListener("storage", ({ key }) => void ((key === storageKey(path) || key === null) && pull()), { signal: gone.signal });
  document.addEventListener("visibilitychange", pull, { signal: gone.signal });

  return {
    notes,
    get path() {
      return path;
    },
    unsupported,
    open(next) {
      path = next;
      record();
      const loaded = loadNotes(next);
      source = loaded.kind === "ok" ? loaded.document : createNotesDocument(recorded);
      put(source.notes);
      base = [...notes, ...unsupported()];
      lastText = storedText(next);
      return loaded.kind === "unreadable" ? "The notes saved for this page could not be read, so they were not loaded. They are still in this browser's storage." : undefined;
    },
    document: currentDocument,
    adopt(document) {
      source = document;
      put(document.notes);
    },
    revive: (id) => void (revived[id] = Date.now()),
    save() {
      window.clearTimeout(saveTimer);
      window.addEventListener("pagehide", flush);
      saveTimer = window.setTimeout(flush, AUTOSAVE_DELAY_MS);
    },
    get waiting() {
      return saveTimer !== undefined;
    },
    flush,
    write,
    destroy() {
      gone.abort();
      window.clearTimeout(pullTimer);
      dropSave();
    },
  };
}
