/**
 * The overlay: `mount()` puts a shadow-DOM host on the page, `unmount()` takes
 * it off again.
 *
 * Idle cost, by design:
 * - the host is a zero-size, `pointer-events: none` element appended to
 *   `<html>`; nothing on the page is restyled, no history is patched;
 * - the only listener on the window is one `keydown` (capture) for the toggle
 *   key. It also carries the tool and colour keys, Escape and Ctrl/⌘+Enter while
 *   a session is open, so there is still exactly one. (A page cannot be asked
 *   for a key without listening for keys; the launcher button works with no key
 *   listener at all, with `toggleKey: false`, and with `keys: false` (or the
 *   person's switch) the overlay listens on no `window` key at all: what it
 *   needs from the keyboard is read on its own elements, inside its shadow root.)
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
 * Adding notes is a session (`adding`): the dock turns into the drawing bar, and the person adds note after note with
 * the same tool and colour, until Done or Esc. Inside it: `drawing` (a draw session, with a core instance) ->
 * `commenting` (the instance is destroyed, the comment field is open) -> back to `drawing` (or `highlighting`). Esc
 * steps back one level: the comment field (discarding the mark), then the session. One note is one mark: the stroke
 * that ends (an oval, a box, a pen stroke) opens the comment field at once. `idle` is when no session is on.
 * `viewing`: the list of notes or one open note (its comment, status, colour, Edit, Delete) is on the page; it is
 * left like the other states (Esc, Close, another mode).
 * A highlight (the fourth tool) is `highlighting` -> `commenting` -> `highlighting`: while it is on, one `mouseup` listener
 * (capture) reads the selection the person made on the page, in the page's own way; the page is not covered, and
 * nothing of it (cursor, styles, the selection's look) is touched. A selection in a field or an editable region is
 * never read.
 */

import { transformShape } from "@n-uf/doodl";
import type { DrawShape } from "@n-uf/doodl";
import { createTarget, findAnchorElement, nearestElement } from "./anchor";
import { openCommentField } from "./comment";
import type { CommentField } from "./comment";
import { ADD_TOOLS, createDock } from "./dock";
import type { AddTool } from "./dock";
import { startDrawSession } from "./draw-session";
import type { DrawSession } from "./draw-session";
import { escapeDrag, nudgeKey } from "./drag";
import { colorIndexOf, focusIsOurs, isBareKey, isEditable } from "./keys";
import { createNotesLayer } from "./layer";
import { openMenu } from "./menu";
import type { Menu, MenuItem } from "./menu";
import type { NotesLayer } from "./layer";
import { briefFor, copyText, downloadText, fileStem, notesFileText, withStatus } from "./export";
import { el } from "./dom";
import { MAX_IMPORT_CHARS, MAX_NOTES, mergeNotes, openImportPanel } from "./import";
import { cleanPageUrl, createNotesDocument, parseNotes, serializeNotes } from "./notes";
import type { Note, NoteBox, NotesDocument, TextQuoteSelector } from "./notes";
import { openNoteList } from "./note-list";
import type { NoteList } from "./note-list";
import { openNoteView } from "./note-view";
import type { NoteView } from "./note-view";
import { OVERLAY_CSS } from "./overlay-css";
import { COLORS, DEFAULT_COLOR, YELLOW, colorOf, defaultColor } from "./palette";
import { watchPath } from "./path-watch";
import { pinOf } from "./scroll";
import { asCorner, loadSettings, saveSettings } from "./settings";
import type { Corner } from "./settings";
import { LIMIT_NOTE, LINK_KEY, MAX_LINK_CHARS, compactForLink, decodeLink, encodeLink, linkVerdict, takeFragment } from "./share";
import { AUTOSAVE_DELAY_MS, loadNotes, pagePath, saveNotes, withoutStatus } from "./storage";
import { viewportToAnchor } from "./project";
import { atLeast, clampShape, shapesBox } from "./shape-geometry";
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
  /**
   * `false` turns every keyboard shortcut off for everyone on the site: the toggle, the tool and colour keys and the
   * window-level Escape. The overlay then attaches no `keydown` listener to the window or the document (adding starts
   * with the Add note button, and the tooltips name no key). The keys inside the overlay's own fields and menus
   * (Esc and Ctrl/⌘+Enter in a comment, the arrows in a menu) stay: they are read on its own elements. Default true;
   * the person has a switch of their own in the menu, remembered per site.
   */
  keys?: boolean;
  /** Show the dock (default true). `false` leaves only the bar that appears while notes are added. */
  launcher?: boolean;
  /**
   * The corner the dock sits in until the person moves it: `"bottom-right"` (the default), `"bottom-left"`,
   * `"top-right"` or `"top-left"`. Where the person drops it is remembered per site and wins over this.
   */
  position?: Corner;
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
  /** True while an adding session is on (drawing, highlighting, or commenting inside it). */
  readonly adding: boolean;
  /** Start adding notes with the tool and colour used last (the pen, red, the first time), or end the session (discarding what is not saved). */
  toggle(): void;
  /** Start an adding session with the last drawing tool (the pen the first time). */
  startDrawing(): void;
  /**
   * Start an adding session with the Highlight tool: the person selects text on the page as usual, and when the mouse
   * is released the selection becomes a highlight note (a quote, found again by its words). Escape or Done ends it.
   */
  startHighlighting(): void;
  /** End the session, the comment field or the open view, discarding what is not saved. */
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
  // The shortcuts: off for everyone when the site says so (`keys: false`), otherwise off when the person turned them off.
  const siteKeysOff = options.keys === false;
  const settings = loadSettings(win);
  let keysOn = !siteKeysOff && settings.keys !== false;
  let hintSeen = settings.hint === true;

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
  /** An adding session is on: the dock is the drawing bar, and each note leads on to the next. */
  let adding = false;
  let session: DrawSession | undefined;
  /**
   * The tool of the last session, and the colours: one shared by Pen, Oval and Box (a colour picked for one carries to
   * the others), and Highlight's own, yellow to begin with. The next session starts with them; switching to Highlight and
   * back restores both.
   */
  let tool: AddTool = "freehand";
  const colors = { draw: DEFAULT_COLOR, highlight: YELLOW };
  const colorFor = (of: AddTool): string => (of === "highlight" ? colors.highlight : colors.draw);
  /** What had the focus before adding started: it gets it back when the session ends. */
  let returnFocus: HTMLElement | undefined;
  let menu: Menu | undefined;
  let commentField: CommentField | undefined;
  /** What `viewing` shows: an open note, or the list of notes. The element to give the focus back to when it closes. */
  let viewer: NoteView | undefined;
  let listPanel: NoteList | undefined;
  let opener: HTMLElement | undefined;
  /** The notes deleted last (one, or all), for "Undo" (kept with the path they were on). */
  let deleted: { items: { note: Note; index: number }[]; path: string } | undefined;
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
      // (Called after every placement: the list is made again only when a status really changed.)
      const changed = [...next].join() !== [...states].join();
      states = next;
      syncNotesButton();
      if (changed) refreshList();
    },
    (id) => openNote(id, layer.badge(id)),
    {
      // Only the person's own notes (not a share link's read-only ones), and only from rest.
      own: (id) => notes.some((item) => item.id === id),
      can: (id) => (state === "idle" || state === "viewing" || state === "highlighting") && notes.some((item) => item.id === id),
      set(id, pin) {
        change(id, (note) => {
          const { pin: _old, ...rest } = note;
          return pin ? { ...rest, pin } : rest;
        });
      },
    },
  );

  // ── The dock: Add note, the list, and the hand-off; while notes are added, the tools, colours and Done ──
  // The panels above the dock (the tip, the hint, the menu, the list, the import panel) and the message line are stacked
  // in one column, so that none covers another: the toast goes on top of whichever is open. The dock anchors the column.
  const stack = el<HTMLDivElement>(doc, "div", { className: "stack" });
  /** The panels the person can move (the list, the import panel): put back on screen when the dock or the window moved. */
  let clampPanels = (): void => {};
  const dock = createDock(
    doc,
    {
      add: () => startAdding(),
      list: () => toggleList(),
      copy: () => void overlay.copyForAgent(),
      share: () => void overlay.copyLink(),
      menu: () => toggleMenu(),
      done: () => finish(),
      tool: (next) => pickTool(next),
      color: (value) => pickColor(value),
      dismissHint: () => markHintSeen(),
    },
    {
      home: { corner: asCorner(options.position) ?? "bottom-right", dx: 16, dy: 16 },
      ...(settings.dock ? { saved: settings.dock } : {}),
      stack,
      onPlace: (spot) => void saveSettings(win, { dock: spot }),
      moved: () => clampPanels(),
    },
  );
  const { launcher, list: notesButton } = dock;
  const toggleLabel = combo ? { label: comboLabel(toggleKey as string, isApple(win)), aria: ariaKeys(toggleKey as string) } : undefined;
  /** Tooltips and `aria-keyshortcuts` name a key only while the shortcuts are on. */
  const syncKeyHints = (): void => dock.setKeys(keysOn, toggleLabel);
  syncKeyHints();
  stack.append(dock.tip, dock.hint);
  root.append(dock.bar, stack);
  /** What a screen reader is told ("Note 4 added", "Copied for agent"). */
  const live = el<HTMLDivElement>(doc, "div", { className: "sr" });
  live.setAttribute("role", "status");
  root.append(live);
  const announce = (text: string): void => {
    live.textContent = text;
  };

  // ── Notes from a share link: shown read-only (never saved or exported) until they are imported or closed ──
  let shared: { text: string; notes: Note[] } | undefined;
  const sharedNotes = (): Note[] => shared?.notes ?? [];
  // (Not `.status`: that is the import panel's message line.)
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
  stack.append(toast);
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
    syncDock();
  }

  /** Show the dock as the overlay is now: its variant, the count, the tool and colour chosen. */
  function syncDock(): void {
    const total = notes.length + sharedNotes().length + (document_.unsupported?.length ?? 0);
    dock.update({
      adding,
      busy: state === "commenting",
      tool,
      color: colorFor(tool),
      own: notes.length,
      total,
      lost: [...states.values()].filter((s) => s === "lost").length,
      menuOpen: menu !== undefined,
    });
    // The import panel stands where the dock is read; `launcher: false` leaves only the bar that adding turns it into.
    const hidden = state === "importing" || (!adding && options.launcher === false);
    dock.bar.hidden = hidden;
    dock.tip.hidden = hidden || !dock.tip.textContent;
    // First contact: a page with no notes, in a browser that has not seen the hint yet.
    dock.hint.hidden = hidden || hintSeen || adding || state !== "idle" || total > 0 || menu !== undefined;
    sharedBar.hidden = !shared || (state !== "idle" && state !== "viewing");
  }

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
    // The list, if it is open, shows the notes as they are now (added, deleted, recoloured, renumbered).
    refreshList();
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
    // (The tool and the colours chosen stay chosen for the next note: `tool` and `colors` outlive the session.)
    session?.destroy();
    session = undefined;
  }

  function closeComment(): void {
    commentField?.destroy();
    commentField = undefined;
    pending = undefined;
  }

  // ── Import: a panel with a file picker and a field for pasted JSON ──
  let importPanel: { destroy(): void; clamp(): void } | undefined;
  // The panels the person may have moved are put back on screen when the dock (which anchors them) moves.
  clampPanels = () => {
    listPanel?.clamp();
    importPanel?.clamp();
    // The list moved with the dock: an open note keeps clear of it.
    viewer?.place();
  };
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
  // ── Viewing: one open note (the `viewing` state), and the list of notes, which is open on its own until it is closed on purpose ──
  function closeView(): void {
    viewer?.destroy();
    viewer = undefined;
  }
  /** Close the list (`focus`: the focus goes back to the Notes button). Only the person does this: its × button, the Notes button, Esc in it. */
  function closeList(focus = false): void {
    if (!listPanel) return;
    listPanel.destroy();
    listPanel = undefined;
    viewer?.place();
    syncDock();
    syncKeys();
    if (focus && notesButton.checkVisibility?.() !== false) notesButton.focus({ preventScroll: true });
  }
  /** What the list shows now (it is made again whenever the notes, their colours or their statuses change). */
  function listData(): { notes: Note[]; stateOf(note: Note): string | undefined; unsupported: string[] } {
    const own = new Set(notes);
    return { notes: shownNotes(), stateOf: (note) => stateText(note.id, own.has(note)), unsupported: unsupportedTexts() };
  }
  function refreshList(): void {
    if (!listPanel) return;
    listPanel.update(listData());
    viewer?.place();
  }
  /** Every note shown on the page, in badge order: the page's own, then the shared ones (read-only). */
  const shownNotes = (): Note[] => [...notes, ...sharedNotes()];
  const stateText = (id: string, own: boolean): string | undefined =>
    states.get(id) === "lost" ? "not found" : states.get(id) === "moved" ? "page changed here" : own ? undefined : "shared, read-only";

  /**
   * Leave the open note for something else (the list stays). False, and nothing done, while a comment is being edited:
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
      // The open list keeps its place, and the box is put beside the pin, not on it.
      avoid: () => listPanel?.rect(),
      ...(stateText(id, own) ? { status: stateText(id, own)! } : {}),
      onSave: (comment) => change(id, (item) => ({ ...item, comment })),
      onColor: (color) => change(id, (item) => withColor(item, color)),
      onDelete: () => remove(id),
      onClose: stop,
    });
  }

  /** Replace a note of this page (the notes are kept as they are read, never changed in place). */
  function change(id: string, update: (note: Note) => Note): void {
    // (After unmount nothing is written: a pin dropped as the overlay went is not a change.)
    if (unmounted) return;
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
    deleted = { items: [{ note: notes.splice(index, 1)[0]!, index }], path };
    removed.add(id);
    // Saved before the view closes: closing may carry out a route change that waited, and that swaps the notes.
    scheduleSave();
    options.onChange?.(overlay.getDocument());
    stop();
    notify(`Note ${index + 1} deleted.`, { label: "Undo", run: undo }, 6000);
    announce(`Note ${index + 1} deleted`);
  }
  /** "Delete all notes…" in the menu: at once, with "Undo" for 10 s. */
  function removeAll(): void {
    if (notes.length === 0) return;
    deleted = { items: notes.splice(0).map((note, index) => ({ note, index })), path };
    for (const { note } of deleted.items) removed.add(note.id);
    scheduleSave();
    options.onChange?.(overlay.getDocument());
    stop();
    notify("All notes deleted.", { label: "Undo", run: undo }, 10000);
    announce("All notes deleted");
    // The menu closed with the focus on the arrow, which is hidden now (no notes): the "⋯" is the next control.
    dock.more.focus({ preventScroll: true });
  }
  function undo(): void {
    const gone = deleted;
    deleted = undefined;
    // Not on another path (a route change since), and not after the overlay went.
    if (!gone || unmounted || gone.path !== path) return;
    for (const { note, index } of gone.items) {
      notes.splice(Math.min(index, notes.length), 0, note);
      removed.delete(note.id);
    }
    showNotes();
    scheduleSave();
    options.onChange?.(overlay.getDocument());
  }

  /** "N notes": open the list, or close it. It then stays open (through a pick, a page click, an open note, adding, scrolling) until it is closed on purpose. */
  function toggleList(): void {
    if (unmounted) return;
    if (listPanel) return closeList(true);
    // From rest, or beside an open note (not while a comment is typed, or the import panel is open).
    if (state !== "idle" && state !== "viewing") return;
    closeMenu();
    opener = notesButton;
    listPanel = openNoteList({
      doc,
      root: stack,
      ...listData(),
      onPick: (id) => void pickNote(id),
      onClose: () => closeList(true),
      // An open note keeps clear of the list as it is moved.
      onMoved: () => viewer?.place(),
    });
    // A note that is open is put beside its pin, not on the list.
    viewer?.place();
    syncDock();
    syncKeys();
  }

  /** The note picked in the list is the latest: a pick that is still scrolling when another comes is dropped. */
  let pickToken = 0;
  const reducedMotion = (): boolean => win.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  /**
   * A note picked in the list: the one that was open closes (so no box waits at a stale place), the page scrolls to the
   * note smoothly (at once with reduced motion, and not at all when it is already fully on screen), and when the scroll
   * has finished its box opens beside the pin and its mark pulses once. The list stays open throughout.
   */
  async function pickNote(id: string): Promise<void> {
    if (unmounted || (state !== "idle" && state !== "viewing" && state !== "highlighting") || viewer?.editing) return;
    const token = ++pickToken;
    if (state === "viewing") stop();
    if (!(await layer.reveal(id, { smooth: !reducedMotion() }))) return;
    // Something else took over while the page scrolled (another pick, adding notes, an unmount): nothing opens.
    if (token !== pickToken || unmounted || (state !== "idle" && state !== "highlighting")) return;
    openNote(id, notesButton);
    layer.flash(id);
  }

  function openImport(): void {
    if (!leaveView() || state !== "idle") return;
    closeMenu();
    importPanel = openImportPanel({
      doc,
      root: stack,
      onText(text) {
        const result = importNotes(text);
        if (result.ok) notify(result.message);
        return result;
      },
      onClose: stop,
    });
    setState("importing");
  }

  /** Back to rest: the session, the comment field, the panels and the menu go. The focus returns to where it was. */
  function stop(): void {
    if (unmounted) return;
    const wasViewing = state === "viewing";
    const wasAdding = adding;
    adding = false;
    dropClick?.();
    closeSession();
    closeComment();
    closeImport();
    closeMenu();
    closeView();
    showNotes();
    setState("idle");
    applyDeferredPath();
    // The focus goes back to where the view was opened from (the badge, the list button), or to the next of these that is shown.
    if (wasViewing) [opener, notesButton, launcher].find((e) => e?.isConnected && e.checkVisibility?.() !== false)?.focus({ preventScroll: true });
    // After adding: to what had it before the session (or, when that is gone, the Add note button).
    else if (wasAdding) [returnFocus, launcher].find((e) => e?.isConnected && e.checkVisibility?.() !== false)?.focus({ preventScroll: true });
    if (wasAdding) returnFocus = undefined;
  }

  /**
   * Start an adding session: the dock turns into the drawing bar and the tool starts (`next`, or the last one used,
   * with its colour). The focus moves to the dock, so the tool keys work. Notes are added one after another until
   * `finish` or Esc.
   */
  function startAdding(next?: AddTool): void {
    if (unmounted) return;
    if (adding) return next ? pickTool(next) : undefined;
    if (!leaveView() || state !== "idle") return;
    closeMenu();
    // A router may have changed the path less than 500 ms ago: a new note belongs to the path it is drawn on.
    changePath(pagePath(win.location));
    if (next) tool = next;
    // (First contact is over once the person does what the hint says.)
    markHintSeen();
    const active = doc.activeElement;
    returnFocus = active instanceof HTMLElement && active !== doc.body && active !== host ? active : undefined;
    adding = true;
    enterTool();
  }

  /** Start the tool chosen: the canvas and the core for a drawing tool, the selection reader for Highlight. */
  function enterTool(): void {
    closeSession();
    if (tool === "highlight") {
      setState("highlighting");
    } else {
      // With the shortcuts off the core attaches no key listener either (so none is on the window in a draw session). The
      // person's switch is in the menu, which is not shown while adding, so a change applies from the next session.
      session = startDrawSession({
        doc,
        root,
        tool,
        color: colors.draw,
        keyboard: keysOn,
        onDone: commit,
        onMessage: (text) => (dock.message(text), announce(text)),
      });
      setState("drawing");
    }
    dock.focusTool(tool);
  }

  function pickTool(next: AddTool): void {
    if (!adding || state === "commenting") return;
    const was = tool;
    tool = next;
    // Among the drawing tools the canvas and the core stay; to or from Highlight they change.
    if (session && next !== "highlight" && was !== "highlight") {
      session.setTool(next);
      session.setColor(colors.draw);
      syncDock();
    } else enterTool();
  }

  function pickColor(color: string): void {
    if (!adding || state === "commenting") return;
    colors[tool === "highlight" ? "highlight" : "draw"] = color;
    session?.setColor(color);
    syncDock();
  }

  /** Done: the session ends. A comment that was typed is kept as a note; an empty one is dropped. */
  function finish(): void {
    if (state === "commenting" && commentField?.value()) commentField.submit();
    stop();
  }

  /** Esc in the comment field: the mark is dropped, and the person is back to drawing the next one. */
  function discard(): void {
    closeComment();
    showNotes();
    enterTool();
    applyDeferredPath();
  }

  /** The focus is in the list of notes (its rows, its header, its × button). */
  const focusInList = (): boolean => listPanel?.contains(root.activeElement) === true;

  /** Esc, one level at a time: the list when the focus is in it, the menu, an open note's edit or the note, the comment field, then the session. */
  function stepBack(): void {
    if (focusInList()) closeList(true);
    else if (menu) closeMenu(true);
    else if (state === "viewing" && viewer) viewer.dismiss();
    else if (state === "commenting" && adding) discard();
    else stop();
  }

  /** The hand-off menu: open it above the dock, or close it. */
  function toggleMenu(): void {
    if (unmounted) return;
    if (menu) return closeMenu(true);
    if (viewer?.editing || adding) return;
    if (state === "viewing") stop();
    if (state !== "idle") return;
    const items: MenuItem[] = [];
    if (notes.length) {
      items.push(
        { label: "Download brief (.md)", icon: "download", name: "download-brief", run: () => overlay.downloadBrief() },
        {
          label: "Copy share link",
          icon: "link",
          name: "copy-link",
          title: `Copy a link to these notes (${LIMIT_NOTE}). ${SHARE_NOTE}`,
          run: () => void overlay.copyLink(),
        },
        { label: "Download notes file (.json)", icon: "download", name: "download-notes", run: () => overlay.downloadNotes() },
      );
    }
    items.push({ label: "Import notes…", icon: "import", name: "import-notes", run: () => openImport() });
    if (notes.length) items.push({ label: "Delete all notes…", icon: "trash", name: "delete-all", run: () => removeAll() });
    items.push({
      label: "Keyboard shortcuts",
      icon: "keyboard",
      name: "keys-switch",
      separated: true,
      checked: keysOn,
      disabled: siteKeysOff,
      ...(siteKeysOff ? { note: "Turned off by this site" } : {}),
      run: () => setKeys(!keysOn),
    });
    // Each item closes the menu first (the focus goes back to its opener), then does its work. The switch stays open.
    menu = openMenu({
      doc,
      root: stack,
      label: "More ways to share",
      items: items.map((item) => ({
        ...item,
        run() {
          if (item.checked !== undefined) return item.run();
          closeMenu(true);
          item.run();
        },
      })),
    });
    setState(state);
  }

  /** Close the menu (`focus`: the focus goes back to its button). */
  function closeMenu(focus = false): void {
    if (!menu) return;
    menu.destroy();
    menu = undefined;
    setState(state);
    if (focus) [notes.length ? dock.handoff : dock.more].find((e) => e.checkVisibility?.() !== false)?.focus({ preventScroll: true });
  }

  /** The person's switch for the keyboard shortcuts (the site's own `keys: false` wins over it). */
  function setKeys(on: boolean): void {
    if (siteKeysOff || on === keysOn) return;
    keysOn = on;
    saveSettings(win, { keys: on });
    syncKeyHints();
    syncKeys();
    menu?.setChecked("keys-switch", on);
    announce(on ? "Keyboard shortcuts on" : "Keyboard shortcuts off");
  }

  /** The first-contact hint is dismissed ("Got it", or the person started adding): never shown again on this site. */
  function markHintSeen(): void {
    if (hintSeen) return;
    hintSeen = true;
    saveSettings(win, { hint: true });
    syncDock();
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
    if (!range || [doc.activeElement, range.startContainer, range.endContainer].some((target) => isEditable(doc, target, false))) return;
    // A router may have changed the path less than 500 ms ago: a new note belongs to the path it is made on.
    changePath(pagePath(win.location));

    const rect = range.getBoundingClientRect();
    // (For a range, `createTarget` does not read the box: the anchor and the quote come from the range.)
    const target = createTarget(rect, { document: doc, ignore: host, range });
    // No quote (a selection of fewer than three characters, or of nothing the page's text holds): not a note, and the
    // mode stays on.
    const quote = target.selectors.find((s) => s.type === "TextQuoteSelector") as TextQuoteSelector | undefined;
    if (quote) {
      // The click that follows this mouse-up (it ends a drag over a link or a card) is not the page's: it makes a
      // note, and must not follow the link or run the page's handler.
      cancelNextClick();
      review(newNote(nearestElement(range), target, [], quote.exact, colors.highlight), rect);
    }
  }

  /** Takes the one click that follows a mouse-up that made a highlight (a capture listener on the window, only for a moment). */
  let dropClick: (() => void) | undefined;
  function cancelNextClick(): void {
    dropClick?.();
    const off = (): void => {
      win.removeEventListener("click", stopClick, true);
      win.clearTimeout(timer);
      dropClick = undefined;
    };
    const stopClick = (event: MouseEvent): void => {
      // The overlay's own buttons are not the page's (to the window, an event from the shadow root is the host's).
      if (event.target === host) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      off();
    };
    // (A click always follows at once; if none does, the listener must not wait for a later, ordinary one.)
    const timer = win.setTimeout(off, 300);
    win.addEventListener("click", stopClick, true);
    dropClick = off;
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
      // The default of the kind (red for a drawing, yellow for a highlight) is not written.
      ...(color && color !== defaultColor(shapes.length ? "drawing" : "highlight") ? { color } : {}),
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
      title: `Note ${notes.length + sharedNotes().length + 1}`,
      onSave(comment) {
        note.comment = comment;
        notes.push(note);
        commentField?.destroy();
        commentField = undefined;
        pending = undefined;
        showNotes();
        // The session goes on: the same tool and colour, ready for the next mark.
        if (adding) enterTool();
        else setState("idle");
        scheduleSave();
        options.onChange?.(overlay.getDocument());
        announce(`Note ${notes.length} added`);
        applyDeferredPath();
      },
      onCancel: discard,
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

    review(newNote(anchor, target, shapes, words, colors.draw), box);
  }

  // ── Keys ──
  // The rule is in `keys.ts`: the overlay acts on a key, and only then calls `preventDefault`, when focus is its own
  // or nobody's, the target is not a field, and the key means something now. Anything else is left to the page.

  /** Events the overlay has acted on (the window listener saw it first: the one on the shadow root must not act twice). */
  const handled = new WeakSet<Event>();
  /**
   * The keys of the overlay's own parts: Esc steps back one level, and Ctrl/⌘+Enter saves the comment, the edit or
   * the import. Used by the window listener (while shortcuts are on) and by the listener on the shadow root, which
   * is the only one there is with them off. True when the key was acted on.
   */
  function ownKey(event: KeyboardEvent, inside: boolean): boolean {
    if (handled.has(event)) return true;
    // Esc cancels a drag in progress (and is not a step back); an arrow key on a focused grip moves its piece.
    if (escapeDrag(event) || (inside && nudgeKey(event))) {
      handled.add(event);
      return true;
    }
    // (Not during an IME composition, where Esc cancels the composition, and not with a modifier held.)
    if (event.key === "Escape" && !event.isComposing && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) && (state !== "idle" || menu !== undefined || focusInList())) {
      handled.add(event);
      event.preventDefault();
      event.stopPropagation();
      stepBack();
      return true;
    }
    if (inside && event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing && (state === "commenting" || state === "importing" || state === "viewing")) {
      handled.add(event);
      event.preventDefault();
      event.stopPropagation();
      (commentField ?? viewer)?.submit();
      return true;
    }
    return false;
  }

  /** A field of the overlay is open (the comment box, the import panel, an open note): what is typed there is not the page's, and not the shortcuts'. */
  const fieldState = (): boolean => state === "commenting" || state === "importing" || state === "viewing";
  /** The one window key listener (capture: before the core's, and before the field's). On only while the shortcuts are on. */
  const onKey = (event: KeyboardEvent): void => {
    if (handled.has(event)) return;
    const origin = event.composedPath()[0];
    const inside = origin instanceof Node && origin.getRootNode() === root;
    const fieldOpen = fieldState();
    // (A key from inside the open list of notes is the overlay's own too, but only from there: the dock's tool and
    // colour keys and the toggle work from the dock while the list is open, and the toggle from a row of it.)
    const inList = inside && listPanel?.contains(origin as Node) === true;
    if (inside) {
      // Keys typed in the overlay's own comment field (or import panel, or open note) are not the page's: not even a
      // capture-phase shortcut sees them. Immediate: also hides it from listeners the page added to the window after the
      // overlay was mounted.
      if (fieldOpen || inList) event.stopImmediatePropagation();
      if (ownKey(event, true) || fieldOpen) return;
    } else if (event.key === "Escape" && focusIsOurs(doc, host, root) && !isEditable(doc, origin)) {
      if (ownKey(event, false)) return;
    }
    // While adding: P, O, B and H pick the tool, 1 to 6 the colour (bare keys, with the focus not in a field).
    if (adding && (state === "drawing" || state === "highlighting") && isBareKey(event) && focusIsOurs(doc, host, root) && !isEditable(doc, origin)) {
      const found = ADD_TOOLS.find((entry) => entry.key === event.key.toLowerCase());
      const at = found ? -1 : colorIndexOf(event);
      if (found || at >= 0) {
        event.preventDefault();
        event.stopPropagation();
        if (found) pickTool(found.tool);
        else pickColor(COLORS[at]!.value);
        return;
      }
    }
    // The toggle (read from the physical key: Option+Shift+D types a letter on a Mac). Never into a field of the page;
    // from a link or a button of the page it works.
    if (combo && !event.repeat && matches(event, combo) && !isEditable(doc, origin, false)) {
      event.preventDefault();
      event.stopPropagation();
      toggle();
    }
  };
  /** Start adding (from rest or from a view), or end the session, the field or the panel. */
  function toggle(): void {
    if (unmounted) return;
    // The toggle ends a session the way Done does: a comment that was typed is kept.
    if (adding) finish();
    else if (state !== "idle" && state !== "viewing") stop();
    else startAdding();
  }
  // With the shortcuts off this is all the keyboard the overlay reads: keys typed on its own elements.
  root.addEventListener("keydown", (event) => void ownKey(event as KeyboardEvent, true));
  /** A press on the page while a note, the list or the menu is open closes it (a note being edited stays). The overlay's own parts are the host, to the window. */
  const onOutside = (event: MouseEvent): void => {
    if (event.target === host) return;
    if (menu) closeMenu();
    if (state === "viewing" && !viewer?.editing) stop();
  };
  /** While the comment field is open: keyup and keypress from the field stop here too. */
  const onKeyOther = (event: KeyboardEvent): void => {
    const origin = event.composedPath()[0];
    if (origin instanceof Node && origin.getRootNode() === root && (fieldState() || listPanel?.contains(origin) === true)) event.stopImmediatePropagation();
  };
  /** The window listeners that are on now, by event type. */
  const listening = new Set<string>();
  syncKeys = (): void => {
    // (Also while the list is open: its keys are hidden from the page, those of the dock are not.)
    const field = fieldState() || listPanel !== undefined;
    // An unmounted overlay wants none, and with the shortcuts off no key listener is on the window at all.
    const keys = !unmounted && keysOn;
    const wanted: [string, (event: never) => void, boolean][] = [
      ["keydown", onKey, keys && (combo !== undefined || state !== "idle" || menu !== undefined)],
      ["mouseup", onSelect, !unmounted && state === "highlighting"],
      ["mousedown", onOutside, !unmounted && (state === "viewing" || menu !== undefined)],
      ["keyup", onKeyOther, keys && field],
      ["keypress", onKeyOther, keys && field],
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
      // The open list of notes is `viewing` too, while nothing else is going on.
      return state === "idle" && listPanel ? "viewing" : state;
    },
    get adding() {
      return adding;
    },
    toggle,
    startDrawing: () => startAdding(tool === "highlight" ? "freehand" : tool),
    startHighlighting: () => startAdding("highlight"),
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
      // The button says "Copied" for a moment (and a screen reader is told); only a failure takes the message line.
      if (copied && !unmounted) {
        dock.flashCopied();
        announce(`Copied the brief for ${notes.length === 1 ? "1 note" : `${notes.length} notes`}`);
      } else notify("Could not copy to the clipboard. Use Download brief instead.");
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
      adding = false;
      dropClick?.();
      syncKeys();
      closeSession();
      closeComment();
      closeImport();
      menu?.destroy();
      menu = undefined;
      closeView();
      listPanel?.destroy();
      listPanel = undefined;
      dock.destroy();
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
