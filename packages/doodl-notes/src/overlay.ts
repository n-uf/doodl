/**
 * The overlay: `mount()` puts a shadow-DOM host on the page, `unmount()` takes
 * it off again.
 *
 * Idle cost, by design:
 * - the host is a zero-size, `pointer-events: none` element appended to
 *   `<html>`; nothing on the page is restyled, no history is patched;
 * - the only listener on the window is one `keydown` (capture) for the toggle
 *   key. It also carries Escape and Enter while a session is open, so there is
 *   still exactly one. (A page cannot be asked for a key without listening
 *   for keys; the launcher button works with no key listener at all, with
 *   `toggleKey: false`.)
 * - no core instance, no animation frame, no observers until a note exists.
 * - the path watcher (`popstate`, `hashchange`, one 500 ms timer) runs while
 *   mounted; autosave adds a `pagehide` listener only while a save is waiting.
 *   Neither is a key listener, and `history` is never patched.
 *
 * Notes are kept per path (see `storage.ts`): restored from `localStorage` on
 * mount, written 500 ms after a change, swapped when the path changes.
 *
 * A share link (`<page>#doodl=<payload>`, see `share.ts`) is read once, at mount: the fragment is taken off the
 * address with one `history.replaceState` (the only time the overlay touches history, and only for its own
 * fragment), and its notes are shown read-only until they are imported ("Import to edit") or closed. They are not
 * saved, and not exported.
 *
 * States: `idle` -> `drawing` (a draw session, with a core instance) ->
 * `commenting` (the instance is destroyed, the comment field is open) -> `idle`. One note is one mark: the stroke
 * that ends (an oval, a box, a pen stroke) opens the comment field at once.
 * `viewing`: the list of notes or one open note (its comment, status, colour, Edit, Delete) is on the page; it is
 * left like the other states (Esc, Close, another mode).
 * A highlight goes `idle` -> `highlighting` -> `commenting` -> `idle`: while it is on, one `mouseup` listener
 * (capture) reads the selection the person made on the page, in the page's own way; the page is not covered, and
 * nothing of it (cursor, styles, the selection's look) is touched. A selection in a field or an editable region is
 * never read.
 */

import { transformShape } from "@n-uf/doodl";
import type { DrawShape } from "@n-uf/doodl";
import { createTarget, findAnchorElement, nearestElement } from "./anchor";
import { openCommentField } from "./comment";
import type { CommentField } from "./comment";
import { startDrawSession } from "./draw-session";
import type { DrawPrefs, DrawSession } from "./draw-session";
import { createNotesLayer } from "./layer";
import type { NotesLayer } from "./layer";
import { briefFor, copyText, downloadText, fileStem, notesFileText, withStatus } from "./export";
import { el } from "./dom";
import { MAX_IMPORT_CHARS, MAX_NOTES, mergeNotes, openImportPanel } from "./import";
import { cleanPageUrl, createNotesDocument, parseNotes, serializeNotes } from "./notes";
import type { Note, NoteBox, NotesDocument, TextQuoteSelector } from "./notes";
import { openNoteList } from "./note-list";
import { openNoteView } from "./note-view";
import type { NoteView } from "./note-view";
import { OVERLAY_CSS } from "./overlay-css";
import { DEFAULT_COLOR, colorOf, defaultColor } from "./palette";
import { watchPath } from "./path-watch";
import { pinOf } from "./scroll";
import { LIMIT_NOTE, LINK_KEY, MAX_LINK_CHARS, compactForLink, decodeLink, encodeLink, linkVerdict, takeFragment } from "./share";
import { AUTOSAVE_DELAY_MS, loadNotes, pagePath, saveNotes, withoutStatus } from "./storage";
import { viewportToAnchor } from "./project";
import { atLeast, clampShape, shapesBox } from "./shape-geometry";
import { isEditableRegion, isFormControl } from "./text-flow";
import { action, ariaKeys, comboLabel, isApple } from "./ui";
import { wordsUnder } from "./words";

export const DEFAULT_TOGGLE_KEY = "Alt+Shift+D";

/** What a person should know before sending a share link (the button's tooltip, and said again when it is copied). */
const SHARE_NOTE =
  "Anyone who opens this link sees your notes, on a page where doodl-notes is installed. Nothing is uploaded. The link can end up in chat logs and browser history, and scripts on the page may record the address.";

export interface MountOptions {
  /**
   * The key that starts and leaves draw mode, such as `"Alt+Shift+D"` (the
   * default) or `"Ctrl+."`. `false` leaves only the launcher button, and then
   * the overlay listens for no key while idle.
   */
  toggleKey?: string | false;
  /** Show the launcher button and the export buttons (default true). */
  launcher?: boolean;
  /** `"light"` or `"dark"` forces the overlay's colours; `"auto"` (the default) follows the page's colour scheme preference. */
  theme?: "light" | "dark" | "auto";
  /**
   * The page's document (default: the global `document`). It must belong to
   * the current window: the draw session's core instance listens on the
   * global `window`, so a document of another window (an iframe's) is
   * rejected with an error.
   */
  document?: Document;
  /** Called after a note is added. */
  onChange?(doc: NotesDocument): void;
}

/**
 * `highlighting`: waiting for the person to select text on the page. `importing`: the import panel is open (a file
 * picker and a field for pasted notes JSON). `viewing`: the list of notes, or one open note, is shown.
 */
export type OverlayState = "idle" | "drawing" | "highlighting" | "commenting" | "importing" | "viewing";

/** What `importNotes` did: `ok` is false when the text was not a notes file (nothing changed), and `message` says why or what. */
export interface ImportResult {
  ok: boolean;
  added: number;
  message: string;
}

export interface NotesOverlay {
  /** The shadow host. Its shadow root is open, for tests. */
  readonly host: HTMLElement;
  readonly state: OverlayState;
  /** Start draw mode, or leave it (discarding the marks). */
  toggle(): void;
  startDrawing(): void;
  /**
   * Start highlight mode: the person selects text on the page as usual, and when the mouse is released the selection
   * becomes a highlight note (a quote, found again by its words). Escape or Cancel leaves it.
   */
  startHighlighting(): void;
  /** Leave draw mode, highlight mode or the comment field, discarding what is not saved. */
  stopDrawing(): void;
  /** The notes of the current path, as a notes document (no `status`: that is added when exporting). */
  getDocument(): NotesDocument;
  /** The agent brief for the current notes, with each note's status computed now. */
  getBrief(): string;
  /** "Copy for agent": copy the brief to the clipboard. Resolves to whether it was copied. */
  copyForAgent(): Promise<boolean>;
  /** Download the brief as a Markdown file. */
  downloadBrief(): void;
  /** Download the notes as a `*.doodl-notes.json` file. */
  downloadNotes(): void;
  /**
   * The share link: this page's address plus `#doodl=` and the notes, compressed (nothing is uploaded). Undefined when
   * there are no notes, or when the link would be over 8,000 characters (use the file instead).
   */
  getLink(): Promise<string | undefined>;
  /** "Copy link": copy the share link to the clipboard. Resolves to whether it was copied. */
  copyLink(): Promise<boolean>;
  /**
   * Merge notes JSON (the text of a `*.doodl-notes.json` file) into the notes of the current path, by note id: new
   * ids are added, the same note is left alone, and a different note with an id already here is not imported (yours
   * is kept). The result's `message` is also shown in the overlay. A text that is not a notes file changes nothing.
   */
  importNotes(text: string): ImportResult;
  /** Write the notes to storage now (autosave does this 500 ms after a change). */
  save(): void;
  unmount(): void;
}

// ── The toggle key ──────────────────────────────────────────────────────

interface KeyCombo {
  alt: boolean;
  shift: boolean;
  ctrl: boolean;
  meta: boolean;
  key: string;
}

function parseCombo(spec: string): KeyCombo {
  const combo: KeyCombo = { alt: false, shift: false, ctrl: false, meta: false, key: "" };
  for (const part of spec.split("+")) {
    const name = part.trim().toLowerCase();
    if (name === "alt" || name === "option") combo.alt = true;
    else if (name === "shift") combo.shift = true;
    else if (name === "ctrl" || name === "control") combo.ctrl = true;
    else if (name === "meta" || name === "cmd" || name === "command") combo.meta = true;
    else if (name) combo.key = name;
  }
  return combo;
}

/** Letters and digits match by physical key (Alt changes `key` on a Mac); anything else by `key`. */
function matches(event: KeyboardEvent, combo: KeyCombo): boolean {
  if (event.altKey !== combo.alt || event.shiftKey !== combo.shift) return false;
  if (event.ctrlKey !== combo.ctrl || event.metaKey !== combo.meta) return false;
  if (/^[a-z]$/.test(combo.key)) return event.code === `Key${combo.key.toUpperCase()}`;
  if (/^[0-9]$/.test(combo.key)) return event.code === `Digit${combo.key}`;
  return event.key.toLowerCase() === combo.key;
}

/** An element a person types into, where the toggle key should be left to the page. */
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "radio", "submit", "reset", "image", "file", "range", "color"]);
function isTypingTarget(target: unknown): boolean {
  // A text node is judged by the element it sits in.
  const element = target instanceof Element ? target : (target as Node | null | undefined)?.parentElement;
  if (!element) return false;
  if (element.localName === "input") return !NON_TEXT_INPUTS.has(((element as HTMLInputElement).type || "text").toLowerCase());
  return isFormControl(element) || isEditableRegion(element);
}

function newId(win: Window): string {
  const uuid = win.crypto?.randomUUID?.();
  return uuid ?? `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// ── mount ───────────────────────────────────────────────────────────────

/**
 * The mounted overlay is kept on the window, under a registered symbol, not in a module variable: a page that
 * loads `embed.js` twice, or `embed.js` and the library from a bundler, has several copies of this module, and
 * they must all see the one overlay (two would autosave over each other).
 */
const CURRENT = Symbol.for("doodl-notes.current");
type WindowWithCurrent = Window & { [CURRENT]?: NotesOverlay };

function currentOverlay(): NotesOverlay | undefined {
  if (typeof window === "undefined") return undefined;
  const found = (window as WindowWithCurrent)[CURRENT];
  if (found && !found.host.isConnected) {
    // The host was removed by something other than `unmount()` (a page that cleared <html>): let go of what it holds.
    found.unmount();
    return undefined;
  }
  return found;
}

function setCurrent(overlay: NotesOverlay | undefined): void {
  (window as WindowWithCurrent)[CURRENT] = overlay;
}

/** Put the overlay on the page. Mounting twice returns the overlay already there. */
export function mount(options: MountOptions = {}): NotesOverlay {
  const existing = currentOverlay();
  if (existing) return existing;
  const doc = options.document ?? document;
  if (doc.defaultView !== window) {
    throw new Error("doodl-notes: mount({ document }) needs a document of the current window (the draw session listens on it), not an iframe's.");
  }
  const win = window as Window & typeof globalThis;
  const toggleKey = options.toggleKey === undefined ? DEFAULT_TOGGLE_KEY : options.toggleKey;
  const combo = toggleKey === false ? undefined : parseCombo(toggleKey);

  // ── The host and its shadow root ──
  const host = doc.createElement("doodl-notes");
  const root = host.attachShadow({ mode: "open" });
  try {
    const sheet = new win.CSSStyleSheet();
    sheet.replaceSync(OVERLAY_CSS);
    root.adoptedStyleSheets = [sheet];
  } catch {
    // No constructable stylesheets: fall back to a style element.
    const style = doc.createElement("style");
    style.textContent = OVERLAY_CSS;
    root.append(style);
  }

  // A namespaced attribute: a page's own [data-theme] rules and scripts must not meet the overlay's.
  if (options.theme === "light" || options.theme === "dark") host.setAttribute("data-doodl-theme", options.theme);

  // ── A share link's notes: the fragment is taken off the address first, before anything reads the path ──
  const fragment = takeFragment(win);

  // ── The notes of the current path, restored from storage ──
  let path = pagePath(win.location);
  let document_: NotesDocument = createNotesDocument({ url: win.location.href, title: doc.title });
  let notes: Note[] = document_.notes;
  /** What to tell the person once the UI exists (a problem found while restoring). */
  let restoreProblem: string | undefined;
  /** The URL and title of the path, recorded when it is opened. */
  let recorded = { url: cleanPageUrl(win.location.href), title: doc.title };
  function openPath(next: string): void {
    path = next;
    recorded = { url: cleanPageUrl(win.location.href), title: doc.title };
    const loaded = loadNotes(win, next);
    if (loaded.kind === "ok") {
      document_ = loaded.document;
    } else {
      document_ = createNotesDocument(recorded);
      if (loaded.kind === "unreadable") {
        restoreProblem = "The notes saved for this page could not be read, so they were not loaded. They are still in this browser's storage.";
      }
    }
    notes = document_.notes;
  }
  /**
   * The page the notes are of. While the page is still on `path` the live URL and title are used (an app sets its
   * title after the route changes). Once the page has moved on (a route change deferred while a comment is typed)
   * the URL and title recorded for `path` are used, so notes are never written with another path's address.
   */
  function pageInfo(): { url: string; title?: string } {
    if (pagePath(win.location) === path) recorded = { url: cleanPageUrl(win.location.href), title: doc.title };
    return recorded.title ? { url: recorded.url, title: recorded.title } : { url: recorded.url };
  }
  openPath(path);
  let pending: Note | undefined;
  let state: OverlayState = "idle";
  let session: DrawSession | undefined;
  /** The tool and the colour the draw bar had when it closed: the next one starts with them. */
  let prefs: DrawPrefs | undefined;
  let commentField: CommentField | undefined;
  /** What `viewing` shows: an open note, or the list of notes. The element to give the focus back to when it closes. */
  let viewer: NoteView | undefined;
  let listPanel: { destroy(): void } | undefined;
  let opener: HTMLElement | undefined;
  /** The note deleted last, for "Undo" (kept with the path it was on). */
  let deleted: { note: Note; index: number; path: string } | undefined;
  /** The ids of the notes this tab deleted from this path (see `writeNow`). */
  const removed = new Set<string>();
  /** Set by `unmount()`: after it, the handle does nothing and nothing is added back. */
  let unmounted = false;

  /** The notes the layer could not find on the page ("lost"), or found with other content ("moved"): told in the list of notes. */
  let states: ReadonlyMap<string, "lost" | "moved"> = new Map();
  const layer: NotesLayer = createNotesLayer(
    doc,
    root,
    host,
    (next) => {
      states = next;
      syncNotesButton();
    },
    (id) => openNote(id, layer.badge(id)),
  );

  // ── The dock: the launcher and, once there are notes, the ways to hand them over ──
  const dock = el<HTMLDivElement>(doc, "div", { className: "dock" });
  const launcher = action(doc, "Add a note", {
    kind: "primary",
    name: "launcher",
    ...(combo ? { keys: ariaKeys(toggleKey as string) } : {}),
    onclick: () => overlay.startDrawing(),
  });
  launcher.title = combo ? `Add a note (${comboLabel(toggleKey as string, isApple(win))})` : "Add a note";
  const highlightButton = action(doc, "Highlight text", { name: "highlight", onclick: () => startHighlighting() });
  highlightButton.title = "Select text on the page to highlight it (Esc leaves)";
  const notesButton = action(doc, "Notes", { name: "notes-list", onclick: () => toggleList() });
  const copyButton = action(doc, "Copy for agent", { name: "copy", onclick: () => void overlay.copyForAgent() });
  const linkButton = action(doc, "Copy link", { name: "copy-link", onclick: () => void overlay.copyLink() });
  linkButton.title = `Copy a link to these notes (${LIMIT_NOTE}). ${SHARE_NOTE}`;
  const briefButton = action(doc, "Download brief", { name: "download-brief", onclick: () => overlay.downloadBrief() });
  const fileButton = action(doc, "Download notes", { name: "download-notes", onclick: () => overlay.downloadNotes() });
  const importButton = action(doc, "Import notes", { name: "import-notes", onclick: () => openImport() });
  dock.append(launcher, highlightButton, notesButton, copyButton, linkButton, briefButton, fileButton, importButton);
  if (options.launcher !== false) root.append(dock);

  // ── Notes from a share link: shown read-only (never saved or exported) until they are imported or closed ──
  let shared: { text: string; notes: Note[] } | undefined;
  const sharedNotes = (): Note[] => shared?.notes ?? [];
  // (Not `.status`: that is the draw bar's message line.)
  const sharedText = el<HTMLSpanElement>(doc, "span", { className: "shared" });
  const sharedBar = el<HTMLDivElement>(
    doc,
    "div",
    { className: "bar", hidden: true },
    sharedText,
    action(doc, "Close", { kind: "quiet", name: "close-shared", onclick: () => closeShared() }),
    action(doc, "Import to edit", {
      kind: "primary",
      name: "import-shared",
      onclick() {
        if (!shared) return;
        const result = importNotes(shared.text);
        notify(result.message);
        // A refused import (too many notes) leaves them here: nothing is lost by pressing the button.
        if (result.ok) closeShared();
      },
    }),
  );
  root.append(sharedBar);
  function closeShared(): void {
    shared = undefined;
    // An open shared note (or the list, which names them) goes with them; a note being edited stays.
    if (state === "viewing" && !viewer?.editing) stop();
    else showNotes();
  }

  /** A short message in the overlay (a restore problem, "storage is full", the result of a copy). */
  const toast = el<HTMLDivElement>(doc, "div", { className: "toast", hidden: true, onclick: () => (toast.hidden = true) });
  toast.setAttribute("role", "status");
  let toastTimer: number | undefined;
  root.append(toast);
  /** Say something in the status line for `ms` (8 s; 0 keeps it until it is clicked), with a button that does `act.run`. */
  function notify(message: string, act?: { label: string; run(): void }, ms = 8000): void {
    if (unmounted) return;
    toast.replaceChildren(message, ...(act ? [action(doc, act.label, { onclick: act.run })] : []));
    toast.hidden = false;
    if (toastTimer !== undefined) win.clearTimeout(toastTimer);
    toastTimer = ms
      ? win.setTimeout(() => {
          toast.hidden = true;
          toastTimer = undefined;
        }, ms)
      : undefined;
  }

  // ── The notes: "Notes (N)" in the dock, and the list it opens (the one place lost notes are told) ──
  /** The notes of a newer kind come from a file: their `comment` can be anything, and only a string is shown. */
  const unsupportedTexts = (): string[] =>
    (document_.unsupported ?? []).map((raw) => `${typeof raw.comment === "string" ? raw.comment : ""} (made by a newer doodl, can't show)`);
  function syncNotesButton(): void {
    const lost = [...states.values()].filter((s) => s === "lost").length;
    const total = notes.length + sharedNotes().length + (document_.unsupported?.length ?? 0);
    notesButton.textContent = `Notes (${total})${lost ? ` · ${lost} not found` : ""}`;
    notesButton.hidden = total === 0;
  }

  const syncDock = (): void => {
    // Highlight mode keeps the dock, with its button pressed: pressing it again leaves the mode. So does viewing.
    dock.hidden = state !== "idle" && state !== "highlighting" && state !== "viewing";
    highlightButton.ariaPressed = String(state === "highlighting");
    for (const element of [copyButton, linkButton, briefButton, fileButton]) element.hidden = notes.length === 0;
    sharedBar.hidden = !shared || (state !== "idle" && state !== "viewing");
    syncNotesButton();
  };

  /** Attach or detach the key listener: with no toggle key it exists only while a session is open. */
  let syncKeys = (): void => {};
  const setState = (next: OverlayState): void => {
    state = next;
    syncDock();
    syncKeys();
  };

  const showNotes = (): void => {
    layer.setNotes([...notes, ...sharedNotes(), ...(pending ? [pending] : [])]);
    syncDock();
  };
  showNotes();
  if (restoreProblem) notify(restoreProblem);
  restoreProblem = undefined;

  // ── Autosave: the notes JSON, 500 ms after the last change, never with `status` ──
  let saveTimer: number | undefined;
  let storageWarned = false;
  /**
   * `changed`: a save that was waiting. A page whose last note was deleted has nothing of its own to write: what is
   * stored loses the notes this tab deleted, and nothing else, so notes another tab added to the page are not wiped.
   */
  const writeNow = (changed = false): void => {
    let document = overlay.getDocument();
    if (notes.length === 0 && !document_.unsupported?.length) {
      const stored = changed ? loadNotes(win, path) : undefined;
      if (stored?.kind !== "ok") return;
      const kept = stored.document.notes.filter((note) => !removed.has(note.id));
      if (kept.length === stored.document.notes.length) return;
      document = { ...stored.document, page: document.page, notes: kept };
    }
    if (saveNotes(win, path, document) || storageWarned) return;
    storageWarned = true;
    notify("Notes could not be saved (storage is full or blocked). Use Copy for agent or Download notes to keep them.");
  };
  /** Write now if a save is waiting (the page is closing, the path changed, or the overlay is unmounted). */
  const flushSave = (): void => {
    if (saveTimer === undefined) return;
    win.clearTimeout(saveTimer);
    saveTimer = undefined;
    win.removeEventListener("pagehide", flushSave);
    writeNow(true);
  };
  const scheduleSave = (): void => {
    if (saveTimer !== undefined) win.clearTimeout(saveTimer);
    else win.addEventListener("pagehide", flushSave);
    saveTimer = win.setTimeout(flushSave, AUTOSAVE_DELAY_MS);
  };

  // ── Single-page apps: each path has its own notes ──
  /** Save this path's notes and swap to the notes of `next`, re-resolving them on the page. */
  function changePath(next: string): void {
    if (unmounted) return;
    if (state === "commenting" || viewer?.editing) {
      // A comment is being typed on a note of this path: leave it alone. The swap happens when the field closes
      // (the note is saved under this path first), or is dropped if the page came back to this path.
      deferredPath = next === path ? undefined : next;
      return;
    }
    deferredPath = undefined;
    if (next === path) return;
    stop();
    flushSave();
    // A deletion on the page left behind cannot be undone from the next one.
    if (deleted) {
      deleted = undefined;
      toast.hidden = true;
    }
    removed.clear();
    openPath(next);
    shared = undefined;
    showNotes();
    if (restoreProblem) notify(restoreProblem);
    restoreProblem = undefined;
  }
  /** A path change seen while the comment field was open. */
  let deferredPath: string | undefined;
  /** After the comment field closed: do the swap that waited, if the page is still elsewhere. */
  const applyDeferredPath = (): void => {
    if (deferredPath === undefined) return;
    const next = deferredPath;
    deferredPath = undefined;
    changePath(next);
  };
  const stopWatching = watchPath(win, changePath);

  /** The agent brief, with each note's status computed now. */
  function getBrief(): string {
    return briefFor(withStatus(overlay.getDocument(), doc, host));
  }

  function closeSession(): void {
    // The tool and the colour chosen stay chosen for the next note.
    if (session) prefs = session.prefs();
    session?.destroy();
    session = undefined;
  }

  function closeComment(): void {
    commentField?.destroy();
    commentField = undefined;
    pending = undefined;
  }

  // ── Import: a panel with a file picker and a field for pasted JSON ──
  let importPanel: { destroy(): void } | undefined;
  function closeImport(): void {
    importPanel?.destroy();
    importPanel = undefined;
  }
  function importNotes(text: string): ImportResult {
    if (unmounted) return { ok: false, added: 0, message: "Unmounted." };
    const merged = mergeNotes(overlay.getDocument(), text);
    if (merged.ok && merged.added > 0) {
      document_ = merged.document;
      notes = document_.notes;
      showNotes();
      scheduleSave();
      options.onChange?.(overlay.getDocument());
    }
    return { ok: merged.ok, added: merged.added, message: merged.message };
  }
  /** The share link's payload, read: its notes are shown read-only, with "Import to edit". A bad or oversized one says so once and changes nothing. */
  async function openShared(payload: string): Promise<void> {
    try {
      if (payload.length > MAX_LINK_CHARS) throw new Error("over the limit");
      const at = pagePath(win.location);
      const text = await decodeLink(payload);
      // Removed, or the app went to another route, while the link was decoded: these notes are not for what is shown now.
      if (unmounted || pagePath(win.location) !== at) return;
      if (text.length > MAX_IMPORT_CHARS) throw new Error("over the limit");
      // The same rules as an import: ids on the page (known notes and notes of a newer kind) are not taken twice, and
      // the page never holds more than MAX_NOTES.
      const unsupported = document_.unsupported ?? [];
      const mine = new Set<unknown>([...notes, ...unsupported].map((item) => item.id));
      const fresh = withoutStatus(parseNotes(text).notes).filter((note) => !mine.has(note.id));
      if (notes.length + unsupported.length + fresh.length > MAX_NOTES) throw new Error("too many notes");
      if (!fresh.length) return;
      shared = { text, notes: fresh };
      sharedText.textContent = `Shared notes (${fresh.length}), read-only.`;
      showNotes();
    } catch {
      notify("The notes in this link could not be read.");
    }
  }
  /** The share link: the page's address, `#doodl=` and the notes (with their status now) made smaller and deflated. Undefined when it is too long. */
  async function makeLink(): Promise<{ link: string; verdict: ReturnType<typeof linkVerdict> } | undefined> {
    const exported = compactForLink(withStatus(overlay.getDocument(), doc, host));
    const link = `${win.location.href.split(LINK_KEY)[0]}${LINK_KEY}${await encodeLink(serializeNotes(exported, 0))}`;
    const verdict = linkVerdict(link.length);
    if (verdict.size !== "over") return { link, verdict };
    // Stays until it is clicked away: a file is the way to share this many notes.
    notify(verdict.message, { label: "Download notes", run: () => overlay.downloadNotes() }, 0);
  }
  // ── Viewing: the list of notes, and one open note ──
  function closeView(): void {
    viewer?.destroy();
    listPanel?.destroy();
    viewer = listPanel = undefined;
  }
  /** Every note shown on the page, in badge order: the page's own, then the shared ones (read-only). */
  const shownNotes = (): Note[] => [...notes, ...sharedNotes()];
  const stateText = (id: string, own: boolean): string | undefined =>
    states.get(id) === "lost" ? "not found" : states.get(id) === "moved" ? "page changed here" : own ? undefined : "shared, read-only";

  /**
   * Leave the list or the open note for something else. False, and nothing done, while a comment is being edited:
   * what was typed is not thrown away by another button, another badge, or a key. (Highlight mode is left too: the
   * list and the badges work from it.)
   */
  function leaveView(): boolean {
    if (viewer?.editing) return false;
    if (state === "viewing" || state === "highlighting") stop();
    return true;
  }

  /** Open the note `id` beside its badge (`from`: what to give the focus back to). Only from rest, or from another view. */
  function openNote(id: string, from?: HTMLElement): void {
    if (unmounted || (state !== "idle" && state !== "viewing" && state !== "highlighting") || !leaveView()) return;
    // Looked up after leaving the view: closing it carries out a route change that waited, which swaps the notes, and
    // a note of the page left behind is not opened (read-only, with no badge).
    const note = shownNotes().find((item) => item.id === id);
    if (!note) return;
    opener = from ?? opener;
    setState("viewing");
    const own = notes.includes(note);
    viewer = openNoteView({
      doc,
      root,
      note,
      number: shownNotes().indexOf(note) + 1,
      readOnly: !own,
      near: () => layer.badge(id)?.getBoundingClientRect(),
      ...(stateText(id, own) ? { status: stateText(id, own)! } : {}),
      onSave: (comment) => change(id, (item) => ({ ...item, comment })),
      onColor: (color) => change(id, (item) => withColor(item, color)),
      onDelete: () => remove(id),
      onClose: stop,
    });
  }

  /** Replace a note of this page (the notes are kept as they are read, never changed in place). */
  function change(id: string, update: (note: Note) => Note): void {
    const index = notes.findIndex((item) => item.id === id);
    if (index < 0) return;
    notes[index] = update(notes[index]!);
    showNotes();
    scheduleSave();
    options.onChange?.(overlay.getDocument());
    viewer?.update(notes[index]!);
  }

  /**
   * The note in `color`, in the one place a colour is applied: the field is left out for the default of the kind of
   * note (red for a drawing, yellow for a highlight; an explicit red on a highlight is kept), and the marks carry the
   * stroke, which is how the layer draws them.
   */
  function withColor(note: Note, color: string): Note {
    const { color: _old, ...rest } = note;
    return {
      ...rest,
      ...(color === defaultColor(note.kind) ? {} : { color }),
      shapes: note.shapes.map((shape) => ({ ...shape, style: { ...shape.style, stroke: color } })),
    };
  }

  /** Delete a note at once; the status line offers "Undo" for a few seconds. */
  function remove(id: string): void {
    const index = notes.findIndex((item) => item.id === id);
    if (index < 0) return;
    deleted = { note: notes.splice(index, 1)[0]!, index, path };
    removed.add(id);
    // Saved before the view closes: closing may carry out a route change that waited, and that swaps the notes.
    scheduleSave();
    options.onChange?.(overlay.getDocument());
    stop();
    notify(`Note ${index + 1} deleted.`, { label: "Undo", run: undo }, 6000);
  }
  function undo(): void {
    const gone = deleted;
    deleted = undefined;
    // Not on another path (a route change since), and not after the overlay went.
    if (!gone || unmounted || gone.path !== path) return;
    notes.splice(Math.min(gone.index, notes.length), 0, gone.note);
    removed.delete(gone.note.id);
    showNotes();
    scheduleSave();
    options.onChange?.(overlay.getDocument());
  }

  /** "Notes (N)": open the list, or close it. */
  function toggleList(): void {
    if (unmounted) return;
    if (listPanel) return stop();
    if (!leaveView() || state !== "idle") return;
    opener = notesButton;
    setState("viewing");
    const own = new Set(notes);
    listPanel = openNoteList({
      doc,
      root,
      notes: shownNotes(),
      stateOf: (note) => stateText(note.id, own.has(note)),
      unsupported: unsupportedTexts(),
      onPick(id) {
        // `reveal` scrolls at once and brings the pinned notes up to date, so the box opens where the badge is now.
        layer.reveal(id);
        openNote(id, notesButton);
      },
    });
  }

  function openImport(): void {
    if (!leaveView() || state !== "idle") return;
    importPanel = openImportPanel({
      doc,
      root,
      onText(text) {
        const result = importNotes(text);
        if (result.ok) notify(result.message);
        return result;
      },
      onClose: stop,
    });
    setState("importing");
  }

  function stop(): void {
    if (unmounted) return;
    const wasViewing = state === "viewing";
    closeSession();
    closeComment();
    closeImport();
    closeView();
    showNotes();
    setState("idle");
    applyDeferredPath();
    // The focus goes back to where the view was opened from (the badge, the Notes button), or to the next of these that is shown.
    if (wasViewing) [opener, notesButton, launcher].find((e) => e?.isConnected && e.checkVisibility?.() !== false)?.focus({ preventScroll: true });
  }

  function startDrawing(): void {
    if (!leaveView() || unmounted || state !== "idle") return;
    // A router may have changed the path less than 500 ms ago: a new note belongs to the path it is drawn on.
    changePath(pagePath(win.location));
    session = startDrawSession({
      doc,
      root,
      ...(prefs ? { prefs } : {}),
      onDone: commit,
      onCancel: stop,
    });
    setState("drawing");
  }

  /** Start highlight mode, or leave it (the dock's button is pressed while it is on). */
  function startHighlighting(): void {
    if (state === "highlighting") return stop();
    if (state === "viewing" && !leaveView()) return;
    if (unmounted || state !== "idle") return;
    setState("highlighting");
  }

  /**
   * Mouse released in highlight mode: if the page has a selection, it becomes a note. Nothing is read from a field or
   * an editable region (a selection that starts or ends in one, or is made while one has the focus), and a selection
   * with too little text for a quote is not a note: the mode stays on.
   */
  function onSelect(event: MouseEvent): void {
    // The overlay's own buttons are not a selection (to the window, an event from the shadow root is the host's).
    if (event.target === host) return;
    const selection = win.getSelection();
    // (A selection that is not collapsed has a range.)
    const range = selection && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
    if (!range || [doc.activeElement, range.startContainer, range.endContainer].some(isTypingTarget)) return;
    // A router may have changed the path less than 500 ms ago: a new note belongs to the path it is made on.
    changePath(pagePath(win.location));

    const rect = range.getBoundingClientRect();
    // (For a range, `createTarget` does not read the box: the anchor and the quote come from the range.)
    const target = createTarget(rect, { document: doc, ignore: host, range });
    // No quote (a selection of fewer than three characters, or of nothing the page's text holds): not a note, and the
    // mode stays on.
    const quote = target.selectors.find((s) => s.type === "TextQuoteSelector") as TextQuoteSelector | undefined;
    if (quote) review(newNote(nearestElement(range), target, [], quote.exact), rect);
  }

  /** A note on `anchor`, in the placement mode its ancestors give it. A `fixed` note records its anchor's box in viewport px. */
  function newNote(anchor: Element, target: Note["target"], shapes: DrawShape[], words?: string, color?: string): Note {
    // (A highlight's anchor may be the panel itself, and then it is in it.)
    const { mode } = pinOf(anchor, shapes.length === 0);
    if (mode === "fixed") [target.box.x, target.box.y] = [target.box.x - win.scrollX, target.box.y - win.scrollY];
    return {
      id: newId(win),
      kind: shapes.length ? "drawing" : "highlight",
      comment: "",
      createdAt: new Date().toISOString(),
      viewport: { width: win.innerWidth, height: win.innerHeight, dpr: win.devicePixelRatio || 1, scrollY: win.scrollY },
      mode,
      target,
      shapes,
      ...(words ? { words } : {}),
      // Red is the default and is not written.
      ...(color && color !== DEFAULT_COLOR ? { color } : {}),
    };
  }

  /** The note is made: show it, and ask for its comment beside `box` (viewport px). */
  function review(note: Note, box: NoteBox): void {
    closeSession();
    pending = note;
    showNotes();
    setState("commenting");
    commentField = openCommentField({
      doc,
      root,
      box,
      color: colorOf(note),
      onSave(comment) {
        note.comment = comment;
        notes.push(note);
        commentField?.destroy();
        commentField = undefined;
        pending = undefined;
        showNotes();
        setState("idle");
        scheduleSave();
        options.onChange?.(overlay.getDocument());
        applyDeferredPath();
      },
      onCancel: stop,
    });
  }

  function commit(): void {
    if (unmounted || state !== "drawing" || !session) return;
    const { width, height } = session.size();
    const marks = session.shapes();
    const clamped: DrawShape[] = [];
    for (const mark of marks) {
      const shape = clampShape(mark, width, height);
      if (shape) clamped.push(shape);
    }
    const box = shapesBox(clamped);
    if (!box) {
      session.message("Draw inside the window");
      return;
    }

    // The box in document px, and its anchor.
    const sx = win.scrollX;
    const sy = win.scrollY;
    const docBox: NoteBox = atLeast({ x: box.x + sx, y: box.y + sy, width: box.width, height: box.height }, 8);
    const anchorOptions = { document: doc, ignore: host, shapes: clamped };
    const anchor = findAnchorElement(docBox, anchorOptions);
    const words = wordsUnder(doc, anchor, clamped, session.canvas);
    const target = createTarget(docBox, { ...anchorOptions, ...(words ? { words } : {}) });

    // Viewport px to anchor px: the same shift for every point.
    const shift = viewportToAnchor({ x: sx, y: sy }, { x: target.box.x, y: target.box.y, width: target.box.width }, 1);
    const shapes = clamped.map((shape) => transformShape(shape, shift));

    review(newNote(anchor, target, shapes, words, session.prefs().color), box);
  }

  // ── The one window key listener ──
  const onKey = (event: KeyboardEvent): void => {
    const origin = event.composedPath()[0];
    if (event.key === "Escape" && state !== "idle") {
      // The overlay's own listener, in the capture phase: before the core's, and before the field's.
      event.preventDefault();
      event.stopPropagation();
      // In a note that is edited, Esc leaves the edit; anywhere else it leaves the mode.
      if (state === "viewing" && viewer) viewer.dismiss();
      else stop();
      return;
    }
    const inside = origin instanceof Node && origin.getRootNode() === root;
    if (state === "commenting" || state === "importing" || (state === "viewing" && inside)) {
      // Keys typed in the overlay's own comment field (or import panel, or open note) are not the page's: not even a capture-phase shortcut sees them.
      if (inside) {
        // Immediate: also hides it from listeners the page added to the window after the overlay was mounted.
        event.stopImmediatePropagation();
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
          event.preventDefault();
          (commentField ?? viewer)?.submit();
        }
      }
      return;
    }
    // Drawing: P, O and B pick the pen, the oval and the box (not in a field, and never with a modifier).
    if (state === "drawing" && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) && !isTypingTarget(origin ?? undefined)) {
      if (session?.pick(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (combo && !event.repeat && matches(event, combo)) {
      // While idle, leave the key to a field the page types into: Option+Shift+D types a letter on a Mac.
      if (state === "idle" && isTypingTarget(origin ?? undefined)) return;
      event.preventDefault();
      event.stopPropagation();
      if (state === "idle" || state === "viewing") startDrawing();
      else stop();
    }
  };
  /** A press on the page while a note or the list is open closes it (a note being edited stays). The overlay's own parts are the host, to the window. */
  const onOutside = (event: MouseEvent): void => {
    if (event.target !== host && !viewer?.editing) stop();
  };
  /** While the comment field is open: keyup and keypress from the field stop here too. */
  const onKeyOther = (event: KeyboardEvent): void => {
    const origin = event.composedPath()[0];
    if (origin instanceof Node && origin.getRootNode() === root) event.stopImmediatePropagation();
  };
  /** The window listeners that are on now, by event type. */
  const listening = new Set<string>();
  syncKeys = (): void => {
    const field = state === "commenting" || state === "importing" || state === "viewing";
    // An unmounted overlay wants none.
    const wanted: [string, (event: never) => void, boolean][] = [
      ["keydown", onKey, !unmounted && (combo !== undefined || state !== "idle")],
      ["mouseup", onSelect, !unmounted && state === "highlighting"],
      ["mousedown", onOutside, !unmounted && state === "viewing"],
      ["keyup", onKeyOther, !unmounted && field],
      ["keypress", onKeyOther, !unmounted && field],
    ];
    for (const [type, handler, want] of wanted) {
      if (want === listening.has(type)) continue;
      if (want) listening.add(type);
      else listening.delete(type);
      win[want ? "addEventListener" : "removeEventListener"](type, handler as EventListener, true);
    }
  };
  syncKeys();

  doc.documentElement.append(host);

  const overlay: NotesOverlay = {
    host,
    get state() {
      return state;
    },
    toggle: () => {
      if (unmounted) return;
      if (state === "idle" || state === "viewing") startDrawing();
      else stop();
    },
    startDrawing,
    startHighlighting,
    stopDrawing: stop,
    getDocument: () => ({
      ...document_,
      page: { ...pageInfo(), exportedAt: new Date().toISOString() },
      notes: [...notes],
    }),
    getBrief,
    async copyForAgent() {
      if (unmounted) return false;
      if (notes.length === 0) {
        notify("There are no notes to copy yet.");
        return false;
      }
      const copied = await copyText(win, doc, root, getBrief());
      notify(
        copied
          ? `Copied the brief for ${notes.length === 1 ? "1 note" : `${notes.length} notes`}.`
          : "Could not copy to the clipboard. Use Download brief instead.",
      );
      return copied;
    },
    downloadBrief() {
      if (unmounted || notes.length === 0) return;
      downloadText(win, doc, root, `${fileStem(win)}.agent-brief.md`, getBrief(), "text/markdown;charset=utf-8");
    },
    downloadNotes() {
      if (unmounted || notes.length === 0) return;
      const exported = withStatus(overlay.getDocument(), doc, host);
      downloadText(win, doc, root, `${fileStem(win)}.doodl-notes.json`, notesFileText(exported), "application/json;charset=utf-8");
    },
    async getLink() {
      return unmounted || notes.length === 0 ? undefined : (await makeLink())?.link;
    },
    async copyLink() {
      if (unmounted) return false;
      if (notes.length === 0) {
        notify("There are no notes to copy yet.");
        return false;
      }
      const made = await makeLink();
      if (!made) return false;
      const copied = await copyText(win, doc, root, made.link);
      notify(copied ? `${made.verdict.message} ${SHARE_NOTE}` : "Could not copy to the clipboard. Use Download notes instead.");
      return copied;
    },
    importNotes,
    save() {
      if (unmounted) return;
      if (saveTimer !== undefined) flushSave();
      else writeNow();
    },
    unmount() {
      if (unmounted) return;
      flushSave();
      unmounted = true;
      if ((window as WindowWithCurrent)[CURRENT] === overlay) setCurrent(undefined);
      stopWatching();
      if (toastTimer !== undefined) win.clearTimeout(toastTimer);
      state = "idle";
      syncKeys();
      closeSession();
      closeComment();
      closeImport();
      closeView();
      layer.destroy();
      host.remove();
    },
  };
  setCurrent(overlay);
  if (fragment !== undefined) void openShared(fragment);
  return overlay;
}

/** Take the overlay off the page and remove everything it added. A no-op when nothing is mounted. */
export function unmount(): void {
  currentOverlay()?.unmount();
}
