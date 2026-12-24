/**
 * The overlay: `mount()` puts a shadow-DOM host on the page, `unmount()` takes
 * it off again.
 *
 * Idle cost, by design:
 * - the host is a zero-size, `pointer-events: none` element appended to
 *   `<html>`; nothing on the page is restyled, no history is patched;
 * - the only listener on the window is one `keydown` (capture) for the toggle
 *   key. It also carries the tool and colour keys, Escape and Ctrl/⌘+Enter while
 *   a session is open, and Ctrl/⌘+Z and Shift+Ctrl/⌘+Z (Ctrl+Y) for undo and redo, so there is still exactly one.
 *   (A draw session's core is given no keyboard: its undo and Esc are the overlay's.) (A page cannot be asked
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
 * `commenting` (the comment field is open; the core instance stays, on the tool that drew the mark, with the new mark
 * selected, so the mark can be moved and resized and the field follows it) -> back to `drawing` (or `highlighting`). One note is one
 * mark: the stroke that ends (an oval, a box, a pen stroke) adds the note at once, as one step of the history, and opens
 * the comment field for it. The comment is saved as it is typed (not a step: the field has its own undo), and the box
 * has no buttons: Esc, Ctrl/⌘+Enter or a press outside it closes it and the note stays, with whatever comment it has (an
 * empty one shows as "(no comment)"). Esc steps back one level: the comment field, then the session. `idle` is when no
 * session is on.
 * The Select tool (`drawing` with the select tool) shows the marks of the notes on the core's select tool: a click
 * selects one (its note's box opens beside it), a drag moves it, a handle resizes it, and when the press ends the note
 * is anchored again where the mark is (`editMarks`, which also finds a note that was not found on the page again).
 * Everything done to the notes is a step of one history (`history.ts`): undo and redo, from the dock and by key.
 * `viewing`: the list of notes or one open note (its comment, status, colour, Delete) is on the page; it is
 * left like the other states (Esc, a press outside the note, Close for a shared one, another mode).
 * A highlight (the fourth tool) is `highlighting` -> `commenting` -> `highlighting`: while it is on, one `mouseup` listener
 * (capture) reads the selection the person made on the page, in the page's own way; the page is not covered, and
 * nothing of it (its markup, its styles, the selection's look) is touched but one thing: its cursor is the marker, from a
 * style sheet of the overlay's that goes with the tool. A selection in a field or an editable region is never read.
 */

import { CURSORS, cursorToCss } from "@n-uf/doodl";
import type { CursorDescriptor } from "@n-uf/doodl";
import { createTarget, cssSelectorFor, elementOf, findAnchorElement, nearestElement, spanEnds } from "./anchor";
import { changedBesideComment, openCommentField } from "./comment";
import type { CommentBox } from "./comment";
import { ADD_TOOLS, createDock } from "./dock";
import type { AddTool } from "./dock";
import { enclosedElement } from "./enclose";
import { startDrawSession } from "./draw-session";
import type { DrawSession, LiveGesture, SessionTool } from "./draw-session";
import { dragOn, escapeDrag, nudgeKey, viewportSize } from "./drag";
import { openAddonPanel } from "./addon-ui";
import type { OpenPanel } from "./addon-ui";
import { createAddons } from "./addons";
import type { DraftComment, NotesAddon, NotesChange, ViewportState } from "./addons";
import { disclosuresOf, setDisclosure } from "./disclosure";
import { createPeers } from "./peers";
import { createHistory, inOrder } from "./history";
import { watchHold } from "./hold";
import type { Step } from "./history";
import { colorIndexOf, deepActive, focusIsOurs, isBareKey, isEditable } from "./keys";
import { createNotesLayer } from "./layer";
import { openMenu } from "./menu";
import type { Menu, MenuItem } from "./menu";
import type { IconName } from "./icons";
import type { NoteState, NotesLayer } from "./layer";
import { moveMark, toNoteShape } from "./marks";
import type { Mark } from "./marks";
import { briefFor, copyText, downloadText, fileStem, notesFileText, withStatus } from "./export";
import { el } from "./dom";
import { MAX_IMPORT_CHARS, MAX_NOTES, mergeNotes, openImportPanel } from "./import";
import { cleanPageUrl, createNotesDocument, parseNotes, serializeNotes } from "./notes";
import type { Note, NoteBox, NoteShape, NotesDocument, TextQuoteSelector } from "./notes";
import { openNoteList } from "./note-list";
import type { NoteList } from "./note-list";
import { createToast } from "./toast";
import type { ToastOptions } from "./toast";
import { openNoteView } from "./note-view";
import type { NoteView } from "./note-view";
import { OVERLAY_CSS } from "./overlay-css";
import { COLORS, DEFAULT_COLOR, YELLOW, colorOf, defaultColor } from "./palette";
import { watchPath } from "./path-watch";
import { pinOf } from "./scroll";
import { homeSpot, loadSettings, saveSettings } from "./settings";
import type { Corner } from "./settings";
import { LIMIT_NOTE, LINK_KEY, MAX_LINK_CHARS, compactForLink, decodeLink, encodeLink, linkVerdict, readAddonFragment, takeFragment } from "./share";
import { AUTOSAVE_DELAY_MS, loadNotes, pagePath, saveNotes, storageKey, storedText, withoutStatus } from "./storage";
import { mergeNotes as mergeTabs, sync } from "./sync";
import type { Tombs } from "./sync";
import { viewportToAnchor } from "./project";
import { atLeast, clampShape, shapesBox } from "./shape-geometry";
import { action, ariaKeys, comboLabel, isApple, smallScreen, touchOnly, touchQuery } from "./ui";
import type { PeerDraft, Span } from "./ui";
import { wordsUnder } from "./words";

export const DEFAULT_TOGGLE_KEY = "Alt+Shift+D";

/** What a person should know before sending a share link (the button's tooltip, and said again when it is copied). */
const SHARE_NOTE =
  "Anyone who opens this link sees your notes, on a page where doodl-notes is installed. Nothing is uploaded. The link can end up in chat logs and browser history, and scripts on the page may record the address.";

/** How long the buttons of a message are offered: "Note N deleted. Undo", "All notes deleted. Undo", and "Download notes" on the share-link limit. (The history keeps the step, so Undo stays in the dock and on the keys after.) */
const UNDO_TOAST_MS = 6000;
const UNDO_ALL_TOAST_MS = 8000;
const SHARE_LIMIT_TOAST_MS = 10000;

/** How many of the page's sections, tabs and panels an add-on is told of. */
const MAX_DISCLOSURES = 100;

/** What is said beside a note that is not as it was (see `NoteState`). */
const STATE_TEXT: Readonly<Record<string, string>> = { lost: "not found", moved: "page changed here", hidden: "Hidden in current page state" };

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
   * Where the dock is until the person moves it: a corner, where the bar lies (`"bottom-right"`, the default,
   * `"bottom-left"`, `"top-right"` or `"top-left"`), or `"left"` or `"right"`, where it stands at that side edge, in the
   * middle of the window's height (in a window with no room for that it lies in that side's bottom corner). Where the
   * person drops it is remembered per site and wins over this.
   */
  position?: Corner | "left" | "right";
  /** `"light"` or `"dark"` sets the overlay's colours; `"auto"` (the default) follows the page's colour scheme preference. The person's own "Dark mode" switch in the menu wins over it. */
  theme?: "light" | "dark" | "auto";
  /**
   * The page's document (default: the global `document`). It must belong to
   * the current window: the draw session's core instance listens on the
   * global `window`, so a document of another window (an iframe's) is
   * rejected with an error.
   */
  document?: Document;
  /**
   * Called after the notes changed: a note was added, deleted, moved, recoloured or imported, and at each pause in the
   * typing of a comment (a moment after the last key), with the document as it is then.
   */
  onChange?(doc: NotesDocument): void;
  /** Add-ons to start with (the same as `overlay.use` for each). */
  addons?: readonly NotesAddon[];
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
  /** Start adding notes with the tool and colour used last (the pen, red, the first time), or end the session (the notes added stay). */
  toggle(): void;
  /** Start an adding session with the last drawing tool (the pen the first time). */
  startDrawing(): void;
  /**
   * Start an adding session with the Highlight tool: the person selects text on the page as usual, and when the mouse
   * is released the selection becomes a highlight note (a quote, found again by its words). Escape or Done ends it.
   */
  startHighlighting(): void;
  /** End the session, the comment field or the open view (the notes stay, with what was typed). */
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
  /** Add an add-on (see `NotesAddon`). Returns what takes it off again. */
  use(addon: NotesAddon): () => void;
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
 * loads `doodl-notes.js` twice, or `doodl-notes.js` and the library from a bundler, has several copies of this module, and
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
  if (existing) {
    for (const addon of options.addons ?? []) existing.use(addon);
    return existing;
  }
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
  /** The idle dock is folded to a strip at the side edge (the menu's "Minimize to a strip"); remembered per site. Adding shows the whole bar, and Done folds it again. */
  let minOn = settings.min === true;
  let hintSeen = settings.hint === true;
  /** "Show note text" (the dock's switch): the notes' comments are shown on the page. Off until the person turns it on; remembered per site. */
  let textOn = settings.text === true;
  const NO_IDS: ReadonlySet<string> = new Set();
  /** The notes whose text is not on the page now: the one whose comment box is open, and the one whose card is open (its comment is in the card). */
  const hiddenText = (): ReadonlySet<string> => {
    const ids = [writing, viewerId, selCardId].filter((id): id is string => id !== undefined);
    return ids.length > 0 ? new Set(ids) : NO_IDS;
  };

  // ── The host and its shadow root ──
  const host = doc.createElement("doodl-notes");
  const root = host.attachShadow({ mode: "open" });
  /** Returns what takes it away. A style sheet of the page (`to`) is a constructed one or none: no element, so no trace in its markup, and nothing its Content-Security-Policy is against. */
  function addSheet(css: string, to: DocumentOrShadowRoot = root): () => void {
    try {
      const sheet = new win.CSSStyleSheet();
      sheet.replaceSync(css);
      to.adoptedStyleSheets = [...to.adoptedStyleSheets, sheet];
      return () => void (to.adoptedStyleSheets = to.adoptedStyleSheets.filter((each) => each !== sheet));
    } catch {
      if (to !== root) return () => {};
      // No constructable stylesheets: fall back to a style element.
      const style = doc.createElement("style");
      style.textContent = css;
      root.append(style);
      return () => style.remove();
    }
  }
  addSheet(OVERLAY_CSS);

  // The overlay's own look, light or dark, always on the host (a namespaced attribute: a page's own [data-theme] rules and
  // scripts must not meet the overlay's). It is the person's choice (the menu's "Dark mode"), else the site's `theme`, else the
  // system's; only the overlay's interface follows it. The page, the marks' colours and the texts' halos (read from the page)
  // follow the page, never this.
  const systemDark = win.matchMedia?.("(prefers-color-scheme: dark)");
  const siteDark = options.theme === "dark" ? true : options.theme === "light" ? false : undefined;
  /** What the notes look like without a choice. */
  const defaultDark = (): boolean => siteDark ?? systemDark?.matches === true;
  /**
   * The person's choice: absent while the notes follow the default. Only the person's own press changes it (a press that
   * lands on what the default says at that moment clears it): never a change of the system (it may switch with the time
   * of day) and never loading it, so a choice stays as stored even while it equals the default.
   */
  let darkChoice: boolean | undefined = settings.dark;
  const darkOn = (): boolean => darkChoice ?? defaultDark();
  const syncTheme = (): void => host.setAttribute("data-doodl-theme", darkOn() ? "dark" : "light");
  syncTheme();
  /** The system changed its mind: the notes without a choice follow it; one with a choice keeps it. The menu's row shows what is in effect. */
  const onSystemTheme = (): void => {
    syncTheme();
    menu?.setChecked("dark-switch", darkOn());
  };
  systemDark?.addEventListener?.("change", onSystemTheme);

  // ── A share link's notes: the fragment is taken off the address first, before anything reads the path ──
  const fragment = takeFragment(win);
  // (And a link an add-on made: read now, before a router changes the address, and taken off it by the add-on.)
  const addonFragment = readAddonFragment(win);

  // ── The notes of the current path, restored from storage ──
  let path = pagePath(win.location);
  let document_: NotesDocument = createNotesDocument({ url: win.location.href, title: doc.title });
  let notes: Note[] = document_.notes;
  /** The notes as this tab last took them in from storage, or wrote them (see `sync.ts`). */
  let base: Note[] = [];
  /** The saved text this tab last took in or wrote: a pull of the same text has nothing new to take. */
  let lastText: string | null = null;
  /** Something that came from another tab is not shown yet (something is going on here). */
  let unshown = false;
  /** When each note was last undone back into this tab (ms): an older copy of the list of deleted notes does not delete it again. */
  const revived: Tombs = {};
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
    base = [...notes, ...unsupported()];
    lastText = storedText(win, next);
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
  /** The id of the note whose comment box is open: the note is one of `notes` already. */
  let writing: string | undefined;
  /** The note whose comment box is open, as it is now. */
  const written = (): Note | undefined => (writing === undefined ? undefined : notes.find((item) => item.id === writing));
  /** The selection the last highlight was made from: a mouse-up that leaves it as it is does not start another. */
  let pendingRange: Range | undefined;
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
  /** While ⌘ (Ctrl off the Mac) is held the overlay acts as Select (`tool` is "select"); this is the tool the person chose, which comes back. */
  let holdFrom: AddTool | undefined;
  /** The hold is changing the tool (not the person: a tool the person picks while it is held stays). */
  let switching = false;
  const holding = (): boolean => holdFrom !== undefined && tool === "select";
  /** The last tool that adds a note (not Select): Add note starts with it when Select was the last one used. */
  let drawTool: AddTool = "freehand";
  const colors = { draw: DEFAULT_COLOR, highlight: YELLOW };
  const colorFor = (of: AddTool): string => (of === "highlight" ? colors.highlight : colors.draw);
  /** What had the focus before adding started: it gets it back when the session ends. */
  let returnFocus: HTMLElement | undefined;
  let menu: Menu | undefined;
  let commentField: CommentBox | undefined;
  /** What `viewing` shows: an open note, or the list of notes. The element to give the focus back to when it closes. */
  let viewer: NoteView | undefined;
  let listPanel: NoteList | undefined;
  let opener: HTMLElement | undefined;
  /**
   * What the person did to the notes of this path in this visit, one step each (see `history.ts`). The one model behind
   * the Undo and Redo buttons, their keys, and the "Undo" of the deleted-note message. It starts empty on a reload and
   * when the path changes.
   */
  const history = createHistory();
  /** The step the message line offers to undo ("Note 2 deleted. Undo"): it counts only while it is still the last one. */
  let toastStep: Step | undefined;
  /**
   * With the Select tool on: the box of the selected note's mark (the same box as an open note, beside the mark, which it
   * follows). `selCardId` is the note it is for.
   */
  let selCard: NoteView | undefined;
  let selCardId: string | undefined;
  /** The note the open note's box (`viewer`) is for. */
  let viewerId: string | undefined;
  /** The ids of the notes whose marks the draw session shows (the notes layer does not draw those). */
  let shownIds = new Set<string>();
  /** Set by `unmount()`: after it, the handle does nothing and nothing is added back. */
  let unmounted = false;

  /** The notes the layer could not find on the page ("lost"), found with other content ("moved") or inside something that is closed now ("hidden"): told in the list of notes. */
  let states: ReadonlyMap<string, NoteState> = new Map();
  const layer: NotesLayer = createNotesLayer(
    doc,
    root,
    host,
    (next) => {
      // (Called after every placement: the list is made again only when a status really changed.)
      const changed = [...next].join() !== [...states].join();
      states = next;
      syncNotesButton();
      if (changed) {
        refreshList();
        refreshStatus();
      }
    },
    // A pin opens its note's box: from rest or from Highlight (the session ends), or beside the mark selected with Select
    // (the session goes on). Selecting a mark never does. With a drawing tool a click on a pin does nothing (it is dragged, not opened).
    (id) => {
      if (state === "drawing" && tool === "select") return openMarkBox(id);
      if (adding && tool !== "highlight" && tool !== "select") return;
      // The box of a new note is open (with Highlight the pins stay live): it closes, the note stays, and this note opens, as at rest.
      if (state === "commenting" && adding && commentField && writing !== id) closeBox(stop);
      openNote(id, layer.badge(id));
    },
    {
      // Only the person's own notes (not a share link's read-only ones), at rest and while notes are added, with any tool.
      own: (id) => notes.some((item) => item.id === id),
      can: (id) => state !== "importing" && notes.some((item) => item.id === id),
      set(id, pin) {
        change(
          id,
          (note) => {
            const { pin: _old, ...rest } = note;
            return pin ? { ...rest, pin } : rest;
          },
          "move pin of note",
        );
      },
    },
    {
      // The note's text: the person's own notes only, and not while the same comment is edited in a box (or the import panel is open).
      own: (id) => notes.some((item) => item.id === id),
      can: (id) => notes.some((item) => item.id === id) && state !== "importing" && !viewer?.editing && !selCard?.editing,
      set(id, label, what) {
        change(
          id,
          (note) => {
            const { label: _old, ...rest } = note;
            return label ? { ...rest, label } : rest;
          },
          `${what} text of note`,
        );
      },
      edit: (id, comment) => change(id, (item) => ({ ...item, comment }), "edit comment of note", true),
      typing: (id, text) => addons.typing(id, text),
      editing() {
        // The edit is a field of the overlay now (or it ended): its keys, the history and a route change wait or go on.
        syncKeys();
        syncDock();
        applyDeferredPath();
      },
    },
    () => freeSpan(0, listPanel?.rect()),
    (ids) => void openInside(ids),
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
      undo: () => undoStep(),
      redo: () => redoStep(),
      list: () => toggleList(),
      text: () => toggleText(),
      copy: () => void overlay.copyForAgent(),
      share: () => void overlay.copyLink(),
      menu: () => toggleMenu(),
      // (Done: the session ends. The open note stays, with what was typed: the box saves it as it closes.)
      done: () => stop(),
      tool: (next) => pickTool(next),
      color: (value) => pickColor(value),
      dismissHint: () => markHintSeen(),
      show: () => showDock(),
      announce: (text) => announce(text),
    },
    {
      home: homeSpot(options.position),
      ...(settings.dock ? { saved: settings.dock } : {}),
      stack,
      onPlace: (spot) => void saveSettings(win, { dock: spot }),
      moved: () => clampPanels(),
    },
  );
  const { launcher, list: notesButton } = dock;
  dock.setMinimized(minOn);
  /** What a note's box keeps clear of: the list of notes while it is open, and the bar while it stands (it covers a column of the window's edge). */
  const keepClear = (): DOMRect | undefined => {
    const rects = [listPanel?.rect(), dock.bar.classList.contains("up") && !dock.bar.hidden ? dock.bar.getBoundingClientRect() : undefined].filter((rect): rect is DOMRect => rect !== undefined);
    if (rects.length < 2) return rects[0];
    const [left, top] = [Math.min(...rects.map((r) => r.left)), Math.min(...rects.map((r) => r.top))];
    return new win.DOMRect(left, top, Math.max(...rects.map((r) => r.right)) - left, Math.max(...rects.map((r) => r.bottom)) - top);
  };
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
  /** A link's notes are being unpacked: with touch only the dock waits for them, so that it is not the whole one for a moment first. */
  let opening = fragment !== undefined;
  /** Shared notes are only read here: drawing needs a mouse, and this device has touch only. */
  const reading = (): boolean => shared !== undefined && !adding && touchOnly(win);
  /** A tablet got a mouse, or lost it: the dock, its menu and the notes are for the other kind of device now. */
  const touch = touchQuery(win);
  const onTouch = (): void => {
    closeMenu();
    syncDock();
    layer.refresh();
  };
  touch?.addEventListener?.("change", onTouch);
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
        notify(result.message, { kind: result.ok ? "info" : "error" });
        // A refused import (too many notes) leaves them here: nothing is lost by pressing the button.
        if (result.ok) closeShared();
      },
    }),
  );
  root.append(sharedBar);
  /**
   * The part of the window's height for something this high: all of it or, on a small screen, what is between the bar of the
   * shared notes, the dock and `other` (the open list), each at the end of the window it is nearer to, if it fits there.
   */
  function freeSpan(size: number, other?: DOMRect): Span {
    const { height } = viewportSize(doc);
    let [top, bottom] = [0, height];
    if (smallScreen(win)) {
      for (const rect of [sharedBar.getBoundingClientRect(), dock.bar.getBoundingClientRect(), other]) {
        if (!rect?.height) continue;
        if (rect.top + rect.bottom < height) top = Math.max(top, rect.bottom);
        else bottom = Math.min(bottom, rect.top);
      }
    }
    return bottom - top < size + 16 ? [0, height] : [top, bottom];
  }
  function closeShared(): void {
    shared = undefined;
    // (The menu's items were for the notes as they were.)
    closeMenu();
    // An open shared note (or the list, which names them) goes with them; a note being edited stays.
    if (state === "viewing" && !viewer?.editing) stop();
    else showNotes();
  }

  /** A short message in the overlay (a restore problem, "storage is full", the result of a copy). */
  // (Every message goes away on its own, see toast.ts. A message that is gone has no claim on the last step.)
  const toast = createToast(doc, () => {
    toastStep = undefined;
    toastActs = false;
    const next = addonMessage;
    addonMessage = undefined;
    if (next) notify(next.message, { kind: next.kind });
  });
  stack.append(toast.element);
  /** The message on screen has a button, so one of an add-on's waits until it is gone (the last one, if there are more; the last error, if there is one). */
  let toastActs = false;
  let addonMessage: { message: string; kind: "info" | "error" } | undefined;
  /** Say something in the status line: it goes by itself after a time that suits it (`ms` names one), with a button that does `act.run` if there is one. */
  function notify(message: string, options: ToastOptions = {}): void {
    if (unmounted) return;
    // (A message of another kind than "Note 2 deleted. Undo" is not about the last step.)
    toastStep = undefined;
    toastActs = options.act !== undefined;
    toast.show(message, options);
  }

  // ── Add-ons: what they may do with the notes and the dock (see `addons.ts`; nothing runs until one is used) ──
  const addons = createAddons({
    win,
    ...(addonFragment ? { fragment: addonFragment } : {}),
    notes: () => notes,
    path: () => path,
    dragging: () => session?.gesturing() === true,
    merge: (change) => mergeFromAddon(change),
    tellSite,
    setButtons: (buttons) => !unmounted && dock.setButtons(buttons),
    openPanel(options) {
      closeMenu();
      closeList();
      closeAddonPanel();
      const unstyle = options.styles ? addSheet(options.styles) : undefined;
      const closing = (): void => {
        if (addonPanel?.panel !== panel) return;
        const focused = panel.contains(root.activeElement);
        addonPanel = undefined;
        panel.destroy();
        unstyle?.();
        syncKeys();
        options.onClose?.();
        // (Back to the add-on's button, unless closing it opened something else that took the focus. The button is not
        // there while adding (the adding bar has none) or when its add-on took it away, and a hidden button takes no
        // focus: then the active tool has it, or the Add note button when idle (the strip when the dock is folded).)
        if (focused && !root.activeElement) {
          const shown = (element: HTMLElement | null | undefined): element is HTMLElement => element?.isConnected === true && element.checkVisibility?.() !== false;
          if (shown(opened)) opened.focus({ preventScroll: true });
          else if (adding) dock.focusTool(tool);
          else [dock.launcher, dock.strip].find(shown)?.focus({ preventScroll: true });
        }
      };
      const opened = root.activeElement as HTMLElement | null;
      const panel = openAddonPanel(doc, stack, options, closing);
      addonPanel = { panel, close: closing };
      syncKeys();
      return { close: closing };
    },
    showOverPage(content, styles) {
      // (`inert`: no focus, no press and no screen reader, whatever the content is.)
      const layer = el<HTMLDivElement>(doc, "div", { className: "over", inert: true }, content);
      root.append(layer);
      // (Last: content that cannot be put in throws before this, and would leave its styles for good.)
      const unstyle = styles ? addSheet(styles) : undefined;
      return () => {
        layer.remove();
        unstyle?.();
      };
    },
    notify(message, kind) {
      if (!toastActs) notify(message, { kind });
      // (An error that waits is not lost to a later "Cy joined".)
      else if (kind === "error" || addonMessage?.kind !== "error") addonMessage = { message, kind };
    },
    copy: (text) => copyText(win, doc, root, text),
    setPeerEphemeral: (key, entry) => !unmounted && peers.set(key, entry),
    setPeerDraft(key, draft) {
      if (draft) peerDrafts.set(key, draft);
      else peerDrafts.delete(key);
      if (!unmounted) showDrafts();
    },
    cursor: cursorOf,
    viewport: viewportState,
    disclose(selector, open) {
      const element = elementOf(doc, selector, host);
      return element !== null && setDisclosure(element, open);
    },
  });
  // ── What others are doing at this moment (an add-on brings it) ──
  /** The pointer of a tool, as the core draws it (Highlight marks text). For a word that is no tool: Select's. */
  function cursorOf(toolId: string): CursorDescriptor {
    const name = toolId === "highlight" ? "text-markup" : toolId;
    return Object.hasOwn(CURSORS, name) ? CURSORS[name as keyof typeof CURSORS] : CURSORS.select;
  }
  const peers = createPeers(doc, root, host, cursorOf, (ids) => layer.fade(ids));
  /** What each of them types, by the person. */
  const peerDrafts = new Map<string, DraftComment & PeerDraft>();
  /** At the pins, and in the boxes that are open. (Of two who type in one note the one who began last is shown.) */
  function showDrafts(): void {
    const drafts = new Map([...peerDrafts.values()].map((draft) => [draft.noteId, draft]));
    const of = (id: string | undefined): PeerDraft | undefined => (id === undefined ? undefined : drafts.get(id));
    commentField?.setDraft(of(writing));
    viewer?.setDraft(of(viewerId));
    selCard?.setDraft(of(selCardId));
    // (Not at the pin of a note whose box is open: it says so.)
    for (const id of [writing, viewerId, selCardId]) if (id !== undefined) drafts.delete(id);
    layer.setDrafts(drafts);
  }

  // ── What the person is doing at this moment, for the add-ons ──
  /** The element the gesture under way is said relative to: the one it began on. */
  let gestureOn: { element: Element; selector: string; noteIds: string[] } | undefined;
  /** The nearest block at a point of the window that a selector finds again, and that selector. */
  function blockAt(x: number, y: number): { element: Element; selector: string } | undefined {
    let at: Element | null | undefined = doc.elementsFromPoint(x, y).find((element) => element !== host);
    for (; at; at = at.parentElement) {
      if (/^(inline|contents)/.test(win.getComputedStyle(at).display)) continue;
      const selector = cssSelectorFor(at, { ignore: host });
      if (selector) return { element: at, selector };
    }
    return undefined;
  }
  function tellGesture({ phase, kind, tool: hand, shapes, point }: LiveGesture): void {
    if (!addons.watched) return;
    if (phase === "start" || !gestureOn?.element.isConnected) {
      const block = blockAt(point.x, point.y);
      gestureOn = block && { ...block, noteIds: kind === "transform" ? [...new Set(shapes.map(({ id }) => noteIdOf(id)))] : [] };
    }
    if (!gestureOn) return;
    const { element, selector, noteIds } = gestureOn;
    const { left, top, width, height } = element.getBoundingClientRect();
    const held = notes.find((note) => note.id === noteIds[0]);
    addons.gesture({
      phase,
      kind,
      tool: hand,
      color: held ? colorOf(held) : colors.draw,
      noteIds,
      anchor: { selector, width, height },
      shapes: shapes.map((mark) => toNoteShape(moveMark(mark, -left, -top))),
      cursor: { x: point.x - left, y: point.y - top },
    });
    if (phase === "commit" || phase === "cancel") gestureOn = undefined;
  }
  function viewportState(): ViewportState {
    const { width, height } = viewportSize(doc);
    const centre = blockAt(width / 2, height / 2);
    const box = centre?.element.getBoundingClientRect();
    return {
      width,
      height,
      dpr: win.devicePixelRatio || 1,
      scrollX: win.scrollX,
      scrollY: win.scrollY,
      ...(centre && box?.height ? { centre: { selector: centre.selector, y: (height / 2 - box.top) / box.height } } : {}),
      disclosures: disclosuresOf(doc, MAX_DISCLOSURES).flatMap(({ element, open }) => {
        const selector = cssSelectorFor(element, { ignore: host });
        return selector ? [{ selector, open }] : [];
      }),
      hidden: notes.filter((note) => layer.hidden(note.id)).map((note) => note.id),
    };
  }
  /** The panel an add-on has open. */
  let addonPanel: { panel: OpenPanel; close(): void } | undefined;
  const closeAddonPanel = (): void => addonPanel?.close();
  const focusInAddonPanel = (): boolean => addonPanel?.panel.contains(root.activeElement) === true;

  // ── The notes: "Notes (N)" in the dock, and the list it opens (the one place lost notes are told) ──
  /** The notes of a newer kind come from a file: their `comment` can be anything, and only a string is shown. */
  const unsupportedTexts = (): string[] =>
    (document_.unsupported ?? []).map((raw) => `${typeof raw.comment === "string" ? raw.comment : ""} (made by a newer doodl, can't show)`);
  function syncNotesButton(): void {
    syncDock();
  }

  /** Show the dock as the overlay is now: its variant, the count, the tool and colour chosen. */
  function syncDock(): void {
    // (With ⌘ held the layer stays as it is for a drawing tool: the pins do not step out until a mark is pressed.)
    layer.setMode(!adding ? "rest" : holding() ? "adding" : tool === "select" && state === "drawing" ? "select" : tool === "highlight" ? "highlight" : "adding");
    const total = notes.length + sharedNotes().length + (document_.unsupported?.length ?? 0);
    // The import panel stands where the dock is read; `launcher: false` leaves only the bar that adding turns it into.
    // (Shown before the dock is updated: a bar that is first shown is measured, and turns if it must, there, not in its
    // own ResizeObserver, where the page's window gets a loop error.)
    const hidden = state === "importing" || (!adding && options.launcher === false) || (opening && touchOnly(win));
    dock.bar.hidden = hidden;
    dock.update({
      adding,
      reading: reading(),
      busy: state === "commenting",
      tool,
      color: colorFor(tool),
      own: notes.length,
      total,
      lost: [...states.values()].filter((s) => s === "lost").length,
      menuOpen: menu !== undefined,
      listOpen: listPanel !== undefined,
      text: textOn,
      undo: stepAllowed() ? history.peekUndo()?.label : undefined,
      redo: stepAllowed() ? history.peekRedo()?.label : undefined,
    });
    dock.tip.hidden = hidden || !dock.tip.textContent;
    // First contact: a page with no notes, in a browser that has not seen the hint yet.
    dock.hint.hidden = hidden || hintSeen || adding || state !== "idle" || total > 0 || menu !== undefined || minOn;
    sharedBar.hidden = !shared || (state !== "idle" && state !== "viewing");
    // (Undo and redo keys need the key listener while there is a step, with no toggle key too.)
    syncKeys();
  }

  /** Attach or detach the key listener: with no toggle key it exists only while a session is open or a step can be undone. */
  let syncKeys = (): void => {};
  const setState = (next: OverlayState): void => {
    state = next;
    syncDock();
    syncKeys();
  };

  const showNotes = (): void => {
    // (The text of a note is shown for saved notes only: never for the one whose comment box is open, nor one whose card is.)
    layer.setLabels(textOn, hiddenText());
    layer.setNotes([...notes, ...sharedNotes()]);
    if (peerDrafts.size > 0) showDrafts();
    syncDock();
    // The list, if it is open, shows the notes as they are now (added, deleted, recoloured, renumbered).
    refreshList();
  };
  showNotes();
  if (restoreProblem) notify(restoreProblem, { kind: "error" });
  restoreProblem = undefined;

  // ── Autosave: the notes JSON, 500 ms after the last change, never with `status` ──
  let saveTimer: number | undefined;
  let storageWarned = false;
  let pullTimer: number | undefined;
  /** Nothing is being pressed, dragged or typed, and no note is open: what came from another tab can be shown. */
  const quiet = (): boolean => stepAllowed() && !viewer && !selCard && !session?.gesturing() && !session?.drawing() && !dragOn();
  /** Wait for quiet (looking only at that, not at storage), then take in what came from the other tab. */
  const poll = (): void => {
    pullTimer = win.setTimeout(() => (quiet() ? reconcile(false, true) : poll()), 250);
  };
  /** The notes of a kind this version cannot show, as notes to merge (they are kept by id, like the others). */
  function unsupported(): Note[] {
    return (document_.unsupported ?? []) as unknown as Note[];
  }
  /**
   * This tab's notes and the saved ones are made one (see `sync.ts`). `save`: a save that was waiting; otherwise another tab
   * saved (`pull`). What is stored is always merged with this tab's notes, also while something is going on here; what the
   * merge brings in is shown only when it is quiet, and waits for that otherwise. `force`: also when the text is the same.
   */
  const reconcile = (save: boolean, force = save): void => {
    win.clearTimeout(pullTimer);
    const text = storedText(win, path);
    if (!force && !unshown && text === lastText) return;
    const read = loadNotes(win, path);
    // (A cleared or unreadable copy is not another tab's work: this tab keeps its notes, and writes them with its next save.)
    if (read.kind !== "ok" && !save) {
      lastText = text;
      return;
    }
    // (The document first: it takes in what was typed in the last moment.)
    const document = overlay.getDocument();
    const theirs = read.kind === "ok" ? ((read.document.unsupported ?? []) as unknown as Note[]) : [];
    const kinds = new Set([...theirs, ...unsupported()].map((note) => note.id));
    const done = sync({ base, notes: [...notes, ...unsupported()], revived }, read.kind === "ok" ? { notes: [...read.document.notes, ...theirs], deleted: read.deleted } : undefined, save, quiet(), Date.now(), MAX_NOTES, (saved) =>
      // (The notes of a kind this version cannot show are in the list, and go back into the file's notes with the others.)
      saveNotes(win, path, { ...document, notes: saved.notes, unsupported: [] }, saved.deleted),
    );
    unshown = !!done.later;
    if (unshown) poll();
    if (done.base) base = [...done.base];
    if (done.show) {
      const other = done.show.filter((note) => kinds.has(note.id));
      notes.splice(0, notes.length, ...done.show.filter((note) => !kinds.has(note.id)));
      if (other.length) document_.unsupported = other as unknown as NotesDocument["unsupported"];
      showNotes();
      // (The add-ons too: what another tab of this page changed goes on from here, as this tab's own changes do.)
      tellChanged();
      reloadMarks();
    }
    lastText = storedText(win, path);
    if (done.failed && !storageWarned) {
      storageWarned = true;
      notify("Notes could not be saved (storage is full or blocked). Use Copy for agent or Download notes to keep them.", { kind: "error" });
    }
  };
  const writeNow = (): void => reconcile(true);
  /** Write now if a save is waiting (the page is closing, the path changed, or the overlay is unmounted). */
  const flushSave = (): void => {
    if (saveTimer === undefined) return;
    win.clearTimeout(saveTimer);
    saveTimer = undefined;
    win.removeEventListener("pagehide", flushSave);
    writeNow();
  };
  const scheduleSave = (): void => {
    if (saveTimer !== undefined) win.clearTimeout(saveTimer);
    else win.addEventListener("pagehide", flushSave);
    saveTimer = win.setTimeout(flushSave, AUTOSAVE_DELAY_MS);
  };
  // Another tab saved (any change in storage: a pull that finds nothing new does nothing), or this page came back (from the back/forward cache or a tab brought to the front: it turns visible): take it in.
  const pull = (): void => reconcile(false);
  const onStorage = (event: StorageEvent): void => {
    if (event.key === storageKey(path) || event.key === null) pull();
  };
  win.addEventListener("storage", onStorage);
  doc.addEventListener("visibilitychange", pull);

  // ── Single-page apps: each path has its own notes ──
  /** Save this path's notes and swap to the notes of `next`, re-resolving them on the page. */
  function changePath(next: string): void {
    if (unmounted) return;
    if (state === "commenting" || viewer?.editing || selCard?.editing || layer.labels.editing) {
      // A comment is being typed on a note of this path: leave it alone. The swap happens when the field closes
      // (the note is saved under this path first), or is dropped if the page came back to this path. What is typed
      // is saved now, so it is in storage whatever happens next.
      deferredPath = next === path ? undefined : next;
      flushTyping();
      return;
    }
    deferredPath = undefined;
    if (next === path) return;
    stop();
    flushSave();
    // What was done on the page left behind cannot be undone from the next one: the history is for one path, one visit.
    history.clear();
    if (toastStep) toast.hide();
    openPath(next);
    // (What others do was on the page that was left.)
    peers.clear();
    peerDrafts.clear();
    shared = undefined;
    showNotes();
    if (restoreProblem) notify(restoreProblem, { kind: "error" });
    restoreProblem = undefined;
    addons.pathChanged();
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
    closeSelCard();
    session?.destroy();
    session = undefined;
    // The notes layer draws every mark again, each where its note is (a move that was under way when the session ended has
    // no end: the pin that followed the pointer goes back to the mark).
    for (const id of shownIds) layer.shift(id, undefined);
    shownIds = new Set();
    layer.hideMarks(shownIds);
  }

  /** Close the comment box (what was typed is saved first); the note stays. */
  function closeComment(): void {
    commentField?.destroy();
    commentField = undefined;
    writing = undefined;
  }
  /** Save what is typed in a comment box now, if it was not saved yet (the path changes, the page is left). */
  function flushTyping(force = false): void {
    commentField?.flush(force);
    viewer?.flush(force);
    selCard?.flush(force);
  }

  // ── Import: a panel with a file picker and a field for pasted JSON ──
  let importPanel: { destroy(): void; clamp(): void } | undefined;
  // The panels the person may have moved are put back on screen when the dock (which anchors them) moves.
  clampPanels = () => {
    listPanel?.clamp();
    importPanel?.clamp();
    addonPanel?.panel.clamp();
    // The list moved with the dock: an open note keeps clear of it, and of the bar.
    viewer?.place();
    selCard?.place();
    commentField?.place();
  };
  function closeImport(): void {
    importPanel?.destroy();
    importPanel = undefined;
  }
  function importNotes(text: string): ImportResult {
    if (unmounted) return { ok: false, added: 0, message: "Unmounted." };
    // What is typed in a box is in its note first: the step holds it, and Undo does not blank the note being written.
    flushTyping();
    const before = [...notes];
    const merged = mergeNotes(overlay.getDocument(), text);
    if (merged.ok && merged.added > 0) {
      document_ = merged.document;
      notes = document_.notes;
      record(`import ${merged.added} ${merged.added === 1 ? "note" : "notes"}`, before);
      showNotes();
      scheduleSave();
      tellChanged();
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
      // (The second half is not shown in a narrow window: see the style sheet.)
      sharedText.replaceChildren(`Shared notes (${fresh.length})`, el(doc, "span", { className: "more-words", textContent: ", read-only." }));
      showNotes();
    } catch {
      notify("The notes in this link could not be read.", { kind: "error" });
    } finally {
      // (The dock that waited for the notes is shown, whether there are any or not.)
      opening = false;
      if (!unmounted) syncDock();
    }
  }
  /** The share link: the page's address, `#doodl=` and the notes (with their status now) made smaller and deflated. Undefined when it is too long. */
  async function makeLink(): Promise<{ link: string; verdict: ReturnType<typeof linkVerdict> } | undefined> {
    const exported = compactForLink(withStatus(overlay.getDocument(), doc, host));
    const link = `${win.location.href.split(LINK_KEY)[0]}${LINK_KEY}${await encodeLink(serializeNotes(exported, 0))}`;
    const verdict = linkVerdict(link.length);
    if (verdict.size !== "over") return { link, verdict };
    // Goes by itself like the rest, after a longer window for its button: a file is the way to share this many notes.
    notify(verdict.message, { act: { label: "Download notes", run: () => overlay.downloadNotes() }, ms: SHARE_LIMIT_TOAST_MS });
  }
  /** Copy the share link, and say so. The clipboard is asked before the link is made (see `copyText`): nothing is awaited until then. */
  async function shareLink(): Promise<boolean> {
    flushTyping(true);
    const turn = ++copies;
    // (Freed when the link is made, not when the browser has answered: it may never do that, and the next press must work.)
    const making = makeLink().finally(() => (copying = undefined));
    // (No link, no text: the promise rejects, and nothing is copied. `makeLink` has said why.)
    const copied = await copyText(win, doc, root, making.then((made) => made!.link));
    const made = await making;
    // (Two at a time get in each other's way in Safari: the later one cancels the earlier, or is refused once that one has
    // written. So one says that it failed only if no other was started, or has copied the link, since.)
    if (copied) copies++;
    if (made && (copied || turn === copies)) notify(copied ? `${made.verdict.message} ${SHARE_NOTE}` : "Could not copy to the clipboard. Use Download notes instead.", { kind: copied ? "info" : "error" });
    return copied;
  }
  /** The copy of the share link whose link is being made, and a number that goes up when a copy starts and when one has worked. */
  let copying: Promise<boolean> | undefined;
  let copies = 0;
  // ── Viewing: one open note (the `viewing` state), and the list of notes, which is open on its own until it is closed on purpose ──
  function closeView(): void {
    viewer?.destroy();
    viewer = undefined;
    viewerId = undefined;
    layer.setLabels(textOn, hiddenText());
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
  function listData(): { notes: Note[]; stateOf(note: Note): string | undefined; deletable(note: Note): boolean; unsupported: string[] } {
    const own = new Set(notes);
    // (Shared notes are read-only: no trash button for them.)
    return { notes: shownNotes(), stateOf: (note) => stateText(note.id, own.has(note)), deletable: (note) => own.has(note), unsupported: unsupportedTexts() };
  }
  function refreshList(): void {
    if (!listPanel) return;
    listPanel.update(listData());
    viewer?.place();
  }
  /** Every note shown on the page, in badge order: the page's own, then the shared ones (read-only). */
  const shownNotes = (): Note[] => [...notes, ...sharedNotes()];
  const stateText = (id: string, own: boolean): string | undefined =>
    STATE_TEXT[states.get(id) ?? ""] ?? (own ? undefined : "shared, read-only");
  /** The same for the header of a note's box, which has room for two words. */
  const boxStateText = (id: string, own: boolean): string | undefined => (states.get(id) === "hidden" ? "Hidden now" : stateText(id, own));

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
      ...noteViewBasics(id, own),
      note,
      number: shownNotes().indexOf(note) + 1,
      readOnly: !own,
      onClose: stop,
    });
    viewerId = id;
    layer.setLabels(textOn, hiddenText());
    if (peerDrafts.size > 0) showDrafts();
    if (own && !layer.hidden(id)) takeInHand(id);
  }

  /**
   * An open note has its mark in hand: the draw session shows it selected (frame and handles), so it can be dragged (the whole
   * note moves) or resized, and the note's box and pin follow. The session's canvas takes presses only on that mark and its
   * handles (`page`): every other press is the page's, and closes the note. A highlight has no mark to hold.
   */
  function takeInHand(id: string): void {
    const note = notes.find((item) => item.id === id);
    if (!note || note.kind !== "drawing" || note.shapes.length === 0 || state !== "viewing") return;
    openSession("select");
    loadMarks([id]);
    session!.setOffMark("page");
    // (The pin has moved out of the mark's corner: the box that opened a moment ago is put beside the whole of it again.)
    viewer?.place();
  }

  /** The note's status beside its number (not found, page changed here) as it is now, in the boxes that are open. */
  function refreshStatus(): void {
    if (viewer && viewerId !== undefined) viewer.setStatus(boxStateText(viewerId, notes.some((item) => item.id === viewerId)));
    if (selCard && selCardId !== undefined) selCard.setStatus(boxStateText(selCardId, true));
  }

  /** Where an open note's box goes, and what it does with its comment and its colour (the box of a mark selected with Select does the same). */
  function noteViewBasics(id: string, own: boolean): Omit<Parameters<typeof openNoteView>[0], "note" | "number" | "readOnly" | "onClose"> {
    const status = boxStateText(id, own);
    return {
      doc,
      root,
      // Beside the whole mark and its pin (below it, or above), so the box never covers the mark that is in hand, nor its
      // handles; it follows the mark when that moves, and a place the person dragged the box to is kept.
      near: () => layer.box(id),
      // The open list keeps its place, and the box is put beside the mark, not on the list.
      avoid: keepClear,
      span: (height) => freeSpan(height),
      ...(status ? { status } : {}),
      onDelete: () => remove(id),
      // A route change that came while the comment was edited is carried out now (the next note is of the page it is drawn on).
      onEditEnd: () => (syncKeys(), syncDock(), applyDeferredPath()),
      onSave: (comment, leaving) => setComment(id, comment, leaving),
      onElsewhere: (kept, other) => changedElsewhere(id, kept, other),
      onTyping: (text) => addons.typing(id, text),
      onColor: (color) => change(id, (item) => withColor(item, color), "change colour of note"),
    };
  }

  /**
   * A comment typed in a box (the new note's, an open note's): the note has it, and it is saved. Not a step of the history:
   * the field has its own undo. The steps that hold the note with the text it had take the new one (`history.retext`),
   * so no undo or redo of something else brings an old text back, and redoing an add brings the note back as typed.
   * `leaving`: the page is being left, so it is written to storage now.
   */
  function setComment(id: string, comment: string, leaving = false): void {
    const index = unmounted ? -1 : notes.findIndex((item) => item.id === id);
    const old = notes[index];
    if (old && old.comment !== comment) {
      const next = { ...old, comment };
      notes[index] = next;
      wrote(id, comment);
      history.retext(id, old.comment, comment);
      showNotes();
      scheduleSave();
      tellChanged();
      if (viewerId === id) viewer?.update(next);
      if (selCardId === id) selCard?.update(next);
    }
    if (leaving && !unmounted) flushSave();
  }

  /**
   * Replace a note of this page (the notes are kept as they are read, never changed in place). `label` names the step in
   * the history ("edit comment of note": the note's number follows it); without one the change is not a step.
   * A change that leaves the note as it was is not one. `edit`: the step edits the note's comment on the page (typing in a
   * comment box then leaves its text alone: see `history.retext`).
   */
  function change(id: string, update: (note: Note) => Note, label?: string, edit = false): void {
    // (After unmount nothing is written: a pin dropped as the overlay went is not a change.)
    if (unmounted) return;
    // What was typed in the last moment is in the note first: the change is made on it, and the box is not given the old text back.
    flushTyping();
    const index = notes.findIndex((item) => item.id === id);
    if (index < 0) return;
    const before = [...notes];
    const next = update(notes[index]!);
    if (JSON.stringify(next) === JSON.stringify(notes[index])) return;
    if (next.comment !== notes[index]!.comment) wrote(id, next.comment);
    notes[index] = next;
    if (label) record(`${label} ${index + 1}`, before, edit ? id : undefined);
    showNotes();
    scheduleSave();
    tellChanged();
    if (viewerId === id) viewer?.update(next);
    // With Select on, the marks shown are made again from the layer (the colour or the place may have changed).
    reloadMarks();
  }

  /** The notes changed: the site (`onChange`) and the add-ons are told. */
  function tellChanged(): void {
    tellSite();
    addons.changed();
  }
  /** (The change is in: an error of the site's own does not keep the rest from hearing of it.) */
  function tellSite(): void {
    if (unmounted || !options.onChange) return;
    const now = overlay.getDocument();
    try {
      options.onChange(now);
    } catch (error) {
      console.error("doodl-notes: the site's onChange failed.", error);
    }
  }

  // ── Add-ons (see `addons.ts`) ──
  /**
   * Put in notes an add-on brought from elsewhere. Saved like any change, but not a step: the steps there are take it in
   * (`history.rebase`), so undoing one's own step does not undo what someone else did meanwhile. What the person is typing
   * is never lost to it: a note they type in is not taken away. Returns the notes that stayed for that.
   */
  function mergeFromAddon({ put, remove }: NotesChange): readonly Note[] {
    if (unmounted) return [];
    const { edited } = layer.labels;
    const typing = (id: string): boolean =>
      (id === writing && commentField?.typed() === true) || (id === viewerId && viewer?.typed === true) || (id === selCardId && selCard?.typed === true) || (id === edited?.id && edited.typed);
    const typedIn = new Set(remove.filter(typing));
    if (typedIn.size > 0) flushTyping(true);
    const ids = remove.filter((id) => !typedIn.has(id));
    const known = new Map(notes.map((note) => [note.id, note]));
    const gone = new Set(ids);
    // (The limits of an import: a page never holds more than this, whoever adds it. Over them storage would be full, and
    // the person's own notes could not be saved.)
    let room = MAX_NOTES - notes.length - (document_.unsupported?.length ?? 0);
    let space = MAX_IMPORT_CHARS - notes.reduce((sum, note) => sum + charsOf(note), 0);
    let refused = false;
    const taken = put.filter((note) => {
      if (gone.has(note.id)) return false;
      const old = known.get(note.id);
      const more = charsOf(note) - (old ? charsOf(old) : 0);
      if ((!old && room < 1) || (more > 0 && more > space)) return !(refused = true);
      if (!old) room--;
      space -= more;
      return true;
    });
    if (refused && !toldFull) notify("This page is full: some notes from elsewhere are not shown.", { kind: "error" });
    toldFull ||= refused;
    const fresh = new Map(taken.map((note) => [note.id, note]));
    // (A field the person types in tells of its own text, see `CommentField.take`. Any other text they wrote is told of here.)
    const replaced = taken.flatMap(({ id, comment }) => {
      const was = known.get(id)?.comment;
      const [old, now, own] = [was?.trim(), comment.trim(), ownText.get(id)];
      if (old === now) return [];
      // (The person's own words that come back from elsewhere are still their own.)
      if (now !== own) theirText.set(id, now);
      return was && old && old === own && !typing(id) ? [{ id, was }] : [];
    });
    const next = inOrder(
      notes.filter((note) => !gone.has(note.id)).map((note) => fresh.get(note.id) ?? note),
      taken.filter((note) => !known.has(note.id)),
    );
    history.rebase(taken, ids, new Set(known.keys()));
    notes.splice(0, notes.length, ...next);
    // (A save that is waiting is not put off: changes from elsewhere may come one after the other for a long time.)
    if (saveTimer === undefined) scheduleSave();
    // (The site is told by `tellSite`, once the add-ons know what changed: reading the document saves what is typed, which
    // is a change of the person's, and must not be mixed up with this one.)
    // A box that is open on a note that is gone closes; one that is open on a changed note shows it (what is typed in it
    // and not saved yet stays, and is saved over the change: see `CommentField.take`).
    if (typedIn.size > 0) notify("The note you are typing in was deleted elsewhere. It stays, with what you typed.");
    else if ([writing, viewerId, selCardId, edited?.id].some((id) => id !== undefined && gone.has(id))) notify("The note you had open was deleted elsewhere.");
    // (A mark in the hand, with no box.)
    else if (session?.selection().some((id) => gone.has(noteIdOf(id)))) notify("The note you had selected was deleted elsewhere.");
    if (writing !== undefined && gone.has(writing)) closeWriting();
    const changed = writing === undefined ? undefined : fresh.get(writing);
    if (changed) {
      const was = known.get(changed.id);
      commentField?.take(changed.comment, was !== undefined && changedBesideComment(was, changed));
      commentField?.recolor(colorOf(changed));
    }
    if (viewerId !== undefined && gone.has(viewerId)) {
      if (state === "viewing") stop();
      else closeView();
    } else {
      const open = viewerId === undefined ? undefined : fresh.get(viewerId);
      if (open) viewer?.update(open);
    }
    if (selCardId !== undefined && gone.has(selCardId)) closeSelCard();
    showNotes();
    reloadMarks();
    for (const { id, was } of replaced) changedElsewhere(id, false, was);
    const onPage = edited?.typed ? fresh.get(edited.id) : undefined;
    if (onPage && onPage.comment.trim() !== known.get(onPage.id)?.comment.trim()) notify("The text you are editing was changed elsewhere. Yours is saved when you finish; press Esc to keep theirs.");
    return notes.filter((note) => typedIn.has(note.id));
  }
  /** The text the person wrote last in each note during this visit, and the last one that came from elsewhere (both without the space around them). */
  const ownText = new Map<string, string>();
  const theirText = new Map<string, string>();
  /** The note `id` has this comment by the person's doing. (Taking the other text, or undoing back to it, does not make it their own.) */
  function wrote(id: string, comment: string): void {
    const text = comment.trim();
    if (text === theirText.get(id)) ownText.delete(id);
    else ownText.set(id, text);
  }
  /**
   * One text of the note `id` took the place of another, and the person wrote one of them (in a field that is open, see
   * `CommentFormOptions.onElsewhere`, or before: see `mergeFromAddon`): they are told, with a way to the other text. When it
   * is theirs that went, that is a step too: the message goes by itself, and Undo still brings their text back.
   */
  function changedElsewhere(id: string, kept: boolean, other: string): void {
    const index = notes.findIndex((note) => note.id === id);
    if (choosing || index < 0) return;
    if (!kept) {
      const before = notes.map((note) => (note.id === id ? { ...note, comment: other } : note));
      record(`replace your text of note ${index + 1}`, before, id).theirs = true;
      syncDock();
    }
    const put = (): void => {
      choosing = true;
      try {
        change(id, (item) => ({ ...item, comment: other }), "edit comment of note", true);
        if (writing === id) commentField?.take(other);
      } finally {
        choosing = false;
      }
    };
    notify(kept ? "Someone else changed this note while you typed. Your text is kept." : `Someone else changed the text of note ${index + 1} after you did.`, {
      act: { label: kept ? "Use theirs" : "Put mine back", run: put },
      ms: UNDO_ALL_TOAST_MS,
    });
  }
  /** The person is taking the other text: their own choice is not told back to them. */
  let choosing = false;
  /** The person was told that the page takes no more notes from elsewhere: once is enough. */
  let toldFull = false;
  /** How long a note is as it is saved (kept for each: notes are never changed in place). */
  const chars = new WeakMap<Note, number>();
  function charsOf(note: Note): number {
    let size = chars.get(note);
    if (size === undefined) chars.set(note, (size = JSON.stringify(note).length));
    return size;
  }

  // ── The history: one step for each thing done to the notes, undone and redone from the dock or by key ──
  /** A step is done: it is the one to undo, and nothing is left to redo. */
  function record(label: string, before: Note[], edit?: string): Step {
    // The message that offered to undo the last deletion is about a step that is no longer the last one.
    if (toastStep) toast.hide();
    return history.record({ label, before, after: [...notes], ...(edit ? { edit } : {}) });
  }
  /** Undo and redo act when the notes are at rest: not while a note is being written or edited, or the import panel is open. */
  function stepAllowed(): boolean {
    return !unmounted && state !== "commenting" && state !== "importing" && !viewer?.editing && !selCard?.editing && !layer.labels.editing;
  }
  /** "Show note text": the notes' comments on the page, or not. Remembered per site. */
  function toggleText(): void {
    if (unmounted) return;
    textOn = !textOn;
    void saveSettings(win, { text: textOn });
    layer.setLabels(textOn, hiddenText());
    syncDock();
    announce(textOn ? "Note text shown on the page" : "Note text hidden");
  }
  /** Put the notes as they were before a step, or after it, and show them (the open note, the list, the pins, the marks, storage). */
  function restore(next: readonly Note[]): void {
    const was = notes.map((note) => note.id);
    const ids = new Set(next.map((note) => note.id));
    for (const id of ids) if (!was.includes(id)) revived[id] = Date.now();
    const had = new Map(notes.map((note) => [note.id, note.comment]));
    for (const { id, comment } of next) if (had.has(id) && had.get(id) !== comment) wrote(id, comment);
    notes.splice(0, notes.length, ...next);
    // An open note stays while it is still there in the same place; otherwise (its number may have changed) it closes.
    if (viewer) {
      const open = notes.find((note) => note.id === viewerId);
      if (open && was.length === next.length && was.every((id, at) => id === next[at]!.id)) viewer.update(open);
      else stop();
    }
    showNotes();
    scheduleSave();
    tellChanged();
    reloadMarks();
  }
  /** `expect`: only if that is still the step to undo (the message's button, after something else was done, does nothing). */
  function undoStep(expect?: Step): void {
    const step = history.peekUndo();
    if (!step || !stepAllowed() || (expect && step !== expect)) return;
    history.undo();
    if (toastStep === step) toast.hide();
    // (Only what the step did: the notes another tab brought in since stay.)
    restore(mergeTabs(step.after, notes, step.before));
    announce(`Undid: ${step.label}`);
  }
  function redoStep(): void {
    const step = history.peekRedo();
    if (!step || !stepAllowed()) return;
    history.redo();
    restore(mergeTabs(step.before, notes, step.after));
    announce(`Redid: ${step.label}`);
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

  /** Delete a note at once, as a step of the history; the status line offers "Undo" (that step) for a few seconds. */
  function remove(id: string): void {
    // What was typed in the last moment is in the note first: the step then holds it, and Undo brings the note back with it
    // (a composition not ended too: the note goes).
    flushTyping(true);
    const index = notes.findIndex((item) => item.id === id);
    if (index < 0) return;
    const before = [...notes];
    notes.splice(index, 1);
    const step = record(`delete note ${index + 1}`, before);
    // Saved before the view closes: closing may carry out a route change that waited, and that swaps the notes.
    scheduleSave();
    tellChanged();
    if (adding) {
      // (The note was selected with Select: the session goes on without it.)
      closeSelCard();
      showNotes();
      reloadMarks();
    } else stop();
    notify(`Note ${index + 1} deleted.`, { act: { label: "Undo", run: () => undoStep(step) }, ms: UNDO_TOAST_MS });
    toastStep = step;
    announce(`Note ${index + 1} deleted`);
  }
  /** "Delete all notes…" in the menu, or "Delete all" in the list (`fromList`): at once, with "Undo" for 8 s. */
  function removeAll(fromList = false): void {
    if (notes.length === 0) return;
    flushTyping(true);
    const before = [...notes];
    notes.splice(0);
    const step = record("delete all notes", before);
    scheduleSave();
    tellChanged();
    if (adding) {
      // (From the list, while notes are added: the session goes on without them.)
      closeSelCard();
      showNotes();
      reloadMarks();
    } else stop();
    notify("All notes deleted.", { act: { label: "Undo", run: () => undoStep(step) }, ms: UNDO_ALL_TOAST_MS });
    toastStep = step;
    announce("All notes deleted");
    // (The list looks after its own focus.)
    if (!fromList) dock.handoff.focus({ preventScroll: true });
  }

  /** "N notes": open the list, or close it. It then stays open (through a pick, a page click, an open note, adding, scrolling) until it is closed on purpose. */
  function toggleList(): void {
    if (unmounted) return;
    if (listPanel) return closeList(true);
    // From rest, or beside an open note (not while a comment is typed, or the import panel is open).
    if (state !== "idle" && state !== "viewing") return;
    closeMenu();
    closeAddonPanel();
    opener = notesButton;
    listPanel = openNoteList({
      doc,
      root: stack,
      ...listData(),
      onPick: (id) => void pickNote(id),
      // Deleting from the list is the same step as everywhere else (one step of the history, the message with Undo); not while a note is being written or edited.
      onDelete: (id) => stepAllowed() && remove(id),
      onDeleteAll: () => stepAllowed() && removeAll(true),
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
    // (What HTML can open was opened. A widget of the page's own is for the person to open: the note is told in the list, and its
    // box says why it has no mark.)
    const hidden = layer.hidden(id);
    if (hidden && !listPanel && state === "idle") toggleList();
    openNote(id, notesButton);
    if (hidden) announce(`${STATE_TEXT.hidden}: note ${shownNotes().findIndex((note) => note.id === id) + 1}`);
    else layer.flash(id);
  }

  /**
   * "2 notes inside" was pressed: what is closed around the first of them is opened, and the note, as if it was picked in the
   * list. While marks are drawn, or a note is written, only the section is opened: the work goes on.
   */
  async function openInside(ids: readonly string[]): Promise<void> {
    const id = ids.find((each) => shownNotes().some((note) => note.id === each));
    if (id === undefined || unmounted) return;
    if (state === "drawing" || state === "commenting") await layer.reveal(id, { smooth: !reducedMotion() });
    else await pickNote(id);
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
    waiting = undefined;
    // (The session ends while ⌘ is held: the next one starts with the tool the person chose, not with Select.)
    holdFrom = undefined;
    pendingRange = undefined;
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
    // (Not when the focus is in the list already: a note was deleted there, and the list has put it on the next row.)
    const inList = focusInList();
    if (wasViewing && !inList) [opener, notesButton, launcher, dock.strip].find((e) => e?.isConnected && e.checkVisibility?.() !== false)?.focus({ preventScroll: true });
    // After adding: to what had it before the session (or, when that is gone, the Add note button).
    else if (wasAdding && !inList) [returnFocus, launcher, dock.strip].find((e) => e?.isConnected && e.checkVisibility?.() !== false)?.focus({ preventScroll: true });
    if (wasAdding) returnFocus = undefined;
  }

  /**
   * Start an adding session: the dock turns into the drawing bar and the tool starts (`next`, or the last one used,
   * with its colour). The focus moves to the dock, so the tool keys work. Notes are added one after another until
   * Done or Esc.
   */
  function startAdding(next?: AddTool): void {
    if (unmounted) return;
    if (adding) return next ? pickTool(next) : undefined;
    if (!leaveView() || state !== "idle") return;
    closeMenu();
    // A router may have changed the path less than 500 ms ago: a new note belongs to the path it is drawn on.
    changePath(pagePath(win.location));
    // Add note starts with the last tool that adds a note: Select is for what is already there.
    tool = next ?? (tool === "select" ? drawTool : tool);
    if (tool !== "select") drawTool = tool;
    // (First contact is over once the person does what the hint says.)
    markHintSeen();
    const active = doc.activeElement;
    returnFocus = active instanceof HTMLElement && active !== doc.body && active !== host ? active : undefined;
    adding = true;
    enterTool();
  }

  /**
   * Start the tool chosen: the canvas and the core for a drawing tool or Select (which shows the marks of the notes, to be
   * moved and resized), the selection reader for Highlight. The core reads no key of its own (undo and Esc are the overlay's).
   */
  function enterTool(): void {
    closeSession();
    if (tool === "highlight") {
      setState("highlighting");
    } else {
      openSession(tool);
      setState("drawing");
      if (tool === "select") loadMarks([]);
    }
    // (Not for ⌘ held for Select, or let go: the focus stays where it is, in a field of the page, say, with its caret.)
    if (!switching) dock.focusTool(tool);
  }

  /** The canvas and the core, starting with this tool (a drawing tool, or Select). */
  function openSession(start: SessionTool): void {
    session = startDrawSession({
      doc,
      root,
      tool: start,
      color: colors.draw,
      onDone: commit,
      onMessage: dock.message,
      onEdit: editMarks,
      onCancel: cancelledMarks,
      onLive: tellGesture,
      onSelect: markSelected,
      onOutside: pressedOutside,
      // The mark in hand is grabbed anywhere inside its frame, except with Pen or Highlight, which always draw.
      frameGrab: () => state === "viewing" || tool === "select" || tool === "rect" || tool === "ellipse",
      reproject() {
        if (!session) return undefined;
        const shapes = marksOf(markedNotes());
        // The page scrolled or reflowed: the box of a note being written stays beside its mark.
        const box = writing && state === "commenting" ? shapesBox(shapes) : undefined;
        if (box) commentField?.follow(box);
        return shapes;
      },
    });
  }

  /**
   * A tool picked (the dock, or its key) while a note's box is open: the tool for the next mark changes, and the box stays
   * open (a press outside it closes it, see `pressedOutside`). A drawing tool: a press off the mark starts the next mark,
   * unless it is a click; Select: it starts nothing; Highlight: the page has the presses, and the next selection of text
   * is the next note. A note that is a highlight has no canvas, so the tool gets one (but Highlight needs none).
   */
  function pickWhileWriting(next: AddTool): void {
    const note = written();
    if (!note || next === tool) return;
    tool = next;
    if (next !== "select") drawTool = next;
    if (next === "highlight" && note.kind === "highlight") closeSession();
    else {
      if (!session) openSession(next === "highlight" ? "select" : next);
      if (next !== "highlight") {
        // (Select too: a canvas that was drawing, because a drawing tool was picked before it, goes back to selecting.)
        session!.setTool(next);
        if (next !== "select") session!.setColor(colors.draw);
      }
      session!.setOffMark(next === "highlight" ? "page" : next === "select" ? "none" : "next");
    }
    // (The focus is not moved. A click on a tool in the dock takes none while a box is open, see `dock.ts`, so the person
    // goes on typing in the field; with a key, or from the keyboard on a button, it is where it was, and the next key is a tool's.)
    syncDock();
  }

  /** The tool picked in the middle of a move or a resize, for the release (see `pickTool`). */
  let waiting: AddTool | undefined;
  function pickTool(next: AddTool): void {
    if (!adding) return;
    // A tool the person picks while ⌘ is held stays: the hold has nothing to give back.
    if (!switching) holdFrom = undefined;
    // In the middle of a move or a resize (a key) a new session would throw the drag away: the tool waits for the release (after
    // the session's own, which saves the drag; after Esc too). With a note's box open the session holds the tool back itself.
    // (The last key of the drag is the tool; a session that ended before the release takes none, see `stop`.)
    waiting = undefined;
    if (state !== "commenting" && session?.gesturing()) {
      waiting = next;
      return win.addEventListener("mouseup", () => waiting && pickTool(waiting), { once: true });
    }
    if (state === "commenting") return pickWhileWriting(next);
    const was = tool;
    if (next === was && next === "select") return dock.focusTool(next);
    tool = next;
    if (next !== "select") drawTool = next;
    // Among the pen, the oval and the box the canvas and the core stay; to or from Highlight or Select they change.
    const drawing = (of: AddTool): of is Exclude<AddTool, "highlight" | "select"> => of !== "highlight" && of !== "select";
    if (session && drawing(next) && drawing(was)) {
      session.setTool(next);
      session.setColor(colors.draw);
      syncDock();
    } else enterTool();
  }

  function pickColor(color: string): void {
    if (!adding || state === "commenting") return;
    colors[tool === "highlight" ? "highlight" : "draw"] = color;
    // (With Select the colour is for the next marks: the core would recolour the mark that is selected.)
    if (tool !== "select") session?.setColor(color);
    syncDock();
  }

  /**
   * The comment box closes (Esc, Ctrl/⌘+Enter, a press outside it, the next mark or the next selection): what was typed is
   * saved, the note stays as it is (an empty comment too, which every view of the notes shows as "(no comment)"), and
   * `then` says what the session does next, before the news of it.
   */
  function closeBox(then: () => void): void {
    if (!commentField) return;
    closeComment();
    showNotes();
    then();
    applyDeferredPath();
  }
  /** The box closes and the session is ready for the next mark, with the same tool and colour. */
  const closeWriting = (): void => closeBox(() => (adding ? enterTool() : setState("idle")));

  /** The focus is in the list of notes (its rows, its header, its × button). */
  const focusInList = (): boolean => listPanel?.contains(root.activeElement) === true;

  /** Esc, one level at a time: the list when the focus is in it, the menu, an open note's edit or the note, the comment box (the note stays), then the session. */
  function stepBack(): void {
    // A move or a resize under way (the pointer is down) is what Esc cancels: the marks go back, the selection stays.
    // (The pins and boxes that followed the drag go back first: the session reads where the marks are from them.)
    if (session && session.gesturing()) {
      for (const id of shownIds) layer.shift(id, undefined);
      session.cancelGesture();
      return cancelledMarks();
    }
    if (focusInList()) closeList(true);
    else if (focusInAddonPanel()) closeAddonPanel();
    else if (menu) closeMenu(true);
    else if (state === "viewing" && viewer) viewer.dismiss();
    else if (state === "commenting" && adding) closeWriting();
    // Select: an edit of the selected note's comment is left first, then the selection (Esc deselects).
    else if (state === "drawing" && selCard?.editing) selCard.dismiss();
    else if (state === "drawing" && tool === "select" && session && (session.selection().length > 0 || selCard)) {
      closeSelCard();
      session.deselect();
    } else stop();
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
    items.push({ label: "Minimize to a strip", icon: "strip", name: "minimize", title: "Fold the dock to a thin strip at the side of the window", run: () => minimize() });
    items.push(...addons.menu().map((item) => ({ icon: "plus" as const, ...item, name: "addon" })));
    if (notes.length) items.push({ label: "Delete all notes…", icon: "trash", name: "delete-all", run: () => removeAll() });
    // (Not where shared notes are only read, by touch: there is nothing to undo there, or to use a key for.)
    if (!reading()) {
      // What a narrow bar has no room for.
      items.unshift(...dock.overflow().map((made) => ({ label: made.ariaLabel!, icon: made.dataset.icon as IconName, name: "from-bar", disabled: made.ariaDisabled === "true", run: () => made.click() })));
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
    }
    items.push({ label: "Dark mode", icon: "moon", name: "dark-switch", checked: darkOn(), run: () => setDark(!darkOn()) });
    // Each item closes the menu first (the focus goes back to its opener), then does its work. The switch stays open.
    menu = openMenu({
      doc,
      root: stack,
      label: "More",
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
    if (focus) [dock.handoff, dock.strip].find((e) => e.checkVisibility?.() !== false)?.focus({ preventScroll: true });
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

  /** Fold the idle dock to a strip at the side edge of its corner: the menu closed first, so the strip takes the focus its opener had. */
  function minimize(): void {
    if (unmounted || minOn) return;
    minOn = true;
    saveSettings(win, { min: true });
    dock.setMinimized(true);
    syncDock();
    announce("Notes minimized to a strip");
    dock.strip.focus({ preventScroll: true });
  }

  /** The strip was pressed: the dock is whole again where it was, and Add note has the focus. */
  function showDock(): void {
    if (unmounted || !minOn) return;
    minOn = false;
    saveSettings(win, { min: undefined });
    dock.setMinimized(false);
    syncDock();
    announce("Notes shown");
    (reading() ? notesButton : launcher).focus({ preventScroll: true });
  }

  /** The person's switch for the overlay's look: pressing what is already in effect does nothing; choosing what the default says clears the choice. */
  function setDark(on: boolean): void {
    if (on === darkOn()) return;
    darkChoice = on === defaultDark() ? undefined : on;
    saveSettings(win, { dark: darkChoice });
    syncTheme();
    menu?.setChecked("dark-switch", on);
    announce(on ? "Dark mode on" : "Dark mode off");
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
   * with too little text for a quote is not a note: the mode stays on. While a highlight is being written a new
   * selection is the next one: the first stays as it is (its box closes, see `closeBox`), and the new one opens its own box.
   */
  function onSelect(event: MouseEvent): void {
    // The overlay's own buttons are not a selection (to the window, an event from the shadow root is the host's).
    if (event.target === host) return;
    const selection = win.getSelection();
    // (A selection that is not collapsed has a range.)
    const range = selection && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
    // (A click that left nothing selected: the next selection of the same words is a new one.)
    if (!range) pendingRange = undefined;
    if (!range || [doc.activeElement, deepActive(doc), range.startContainer, range.endContainer].some((target) => isEditable(doc, target, false))) return;
    // The selection the last note was made from (still there after a click away that closed its box, or a drag of the box):
    // not a new one. (The ranges are compared by their ends, not with `compareBoundaryPoints`, which throws for ranges in
    // different shadow roots.)
    if (pendingRange && sameRange(range, pendingRange)) return;
    // (The range is live: the box takes the focus when it opens, and that may move it. This copy is what is kept.)
    const kept = range.cloneRange();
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
      if (state === "commenting") {
        closeBox(() => {
          // (A drawing's box left open by picking Highlight: its canvas goes with it.)
          closeSession();
          setState("highlighting");
        });
        // (A path change that waited for the box may have ended the session with it: no next note then.)
        if ((state as OverlayState) !== "highlighting") return;
      }
      review(newNote(nearestElement(range), target, [], quote.exact, colors.highlight), rect);
      pendingRange = kept;
    }
  }
  /** The same text selected: both ends are the same node and offset (read directly: no `compareBoundaryPoints`, which throws across shadow roots). */
  const sameRange = (a: Range, b: Range): boolean =>
    a.startContainer === b.startContainer && a.startOffset === b.startOffset && a.endContainer === b.endContainer && a.endOffset === b.endOffset;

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
  function newNote(anchor: Element, target: Note["target"], shapes: NoteShape[], words?: string, color?: string, endTarget?: Note["target"]): Note {
    // (A highlight's anchor may be the panel itself, and then it is in it.)
    const { mode } = pinOf(anchor, shapes.length === 0);
    if (mode === "fixed") for (const { box } of [target, ...(endTarget ? [endTarget] : [])]) [box.x, box.y] = [box.x - win.scrollX, box.y - win.scrollY];
    return {
      id: newId(win),
      kind: shapes.length ? "drawing" : "highlight",
      comment: "",
      createdAt: new Date().toISOString(),
      viewport: { width: win.innerWidth, height: win.innerHeight, dpr: win.devicePixelRatio || 1, scrollY: win.scrollY },
      mode,
      target,
      ...(endTarget ? { endTarget } : {}),
      shapes,
      ...(words ? { words } : {}),
      // The default of the kind (red for a drawing, yellow for a highlight) is not written.
      ...(color && color !== defaultColor(shapes.length ? "drawing" : "highlight") ? { color } : {}),
    };
  }

  /**
   * The note is made, as soon as its mark ends: it is added, saved and recorded as one step of the history, and its
   * comment is asked for beside `box` (viewport px), in a box that saves what is typed as it is typed. A drawing keeps its
   * mark on the draw session's canvas (`marks`, viewport px), selected, so it can be moved or resized (by the core, with the drawing tool still on)
   * while the box is open (that is a step of its own), and the box follows it. The tool the person chose is not changed:
   * the next mark is drawn with it.
   */
  function review(note: Note, box: NoteBox, marks?: Mark[]): void {
    if (!marks) closeSession();
    const before = [...notes];
    notes.push(note);
    record(`add note ${notes.length}`, before);
    writing = note.id;
    showNotes();
    setState("commenting");
    if (marks && session) {
      const shapes = marks.map((shape, at) => ({ ...shape, id: `${note.id}#${at}` }));
      shownIds = new Set([note.id]);
      layer.hideMarks(shownIds);
      session.show(
        shapes,
        shapes.map((shape) => shape.id),
      );
      // The next mark can start while the box is open: a press that is not on the mark or its handles closes the box (the
      // note stays) and, if it drags, draws the next one (see `pressedOutside`).
      session.setOffMark("next");
    }
    commentField = openCommentField({
      doc,
      root,
      box,
      color: colorOf(note),
      title: `Note ${notes.length}`,
      onChange: (comment, leaving) => setComment(note.id, comment, leaving),
      onElsewhere: (kept, other) => changedElsewhere(note.id, kept, other),
      onTyping: (text) => addons.typing(note.id, text),
      onColor: (color) => setWritingColor(note.id, color),
      avoid: keepClear,
    });
    scheduleSave();
    tellChanged();
    announce(`Note ${notes.length} added`);
  }

  /**
   * A colour picked in the box of the note being written: this note takes it (the mark, the pin, the box's frame, the note's
   * text), as part of the step that added it (`history.amend`: one Undo takes the note back, one Redo brings it with this
   * colour and its text), and it is saved. The colour the dock draws the next notes with is not changed.
   */
  function setWritingColor(id: string, color: string): void {
    const index = notes.findIndex((item) => item.id === id);
    const old = notes[index];
    if (unmounted || !old || colorOf(old) === color) return;
    const next = withColor(old, color);
    notes[index] = next;
    history.amend(id, next);
    showNotes();
    scheduleSave();
    tellChanged();
    // (The marks on the canvas are made again from the layer, the mark still selected.)
    reloadMarks();
    commentField?.recolor(color);
  }

  /**
   * A press on the canvas, off the marks (the draw session calls it): the box closes and the note stays, with what is
   * typed so far (an empty comment too, which every view of the notes shows as "(no comment)"). With a drawing tool the
   * session then draws with that very press, if it drags; with Select the marks of the page are shown again.
   */
  function pressedOutside(): boolean {
    if (unmounted || state !== "commenting" || !adding || !session || !writing) return false;
    closeBox(() => {
      // The mark is the layer's again, and the canvas is the next mark's.
      shownIds = new Set();
      layer.hideMarks(shownIds);
      setState("drawing");
      if (tool === "select") loadMarks([]);
    });
    return true;
  }

  /**
   * Where marks (viewport px) belong on the page: their anchor element and target, the marks in anchor px, and the words under
   * them. Marks over several blocks are held by the first and the last of them (`spanEnds`), so that they keep to both.
   */
  function anchorFor(marks: readonly Mark[], canvas: HTMLCanvasElement) {
    const box = shapesBox(marks)!;
    // The box in document px, and its anchor.
    const sx = win.scrollX;
    const sy = win.scrollY;
    const docBox: NoteBox = atLeast({ x: box.x + sx, y: box.y + sy, width: box.width, height: box.height }, 8);
    const anchorOptions = { document: doc, ignore: host, shapes: marks };
    const whole = findAnchorElement(docBox, anchorOptions);
    const words = wordsUnder(doc, whole, marks, canvas);
    // (Two corners, and one block that holds neither: an element that the mark is drawn around is its anchor by itself.)
    const holds = enclosedElement(marks, doc, (element) => host.contains(element)) !== whole;
    const [anchor, end] = (holds && spanEnds(docBox, whole, anchorOptions)) || [whole];
    // (The words of the first of several blocks are its own: those of all of them are in the note.)
    const target = createTarget(docBox, { ...anchorOptions, element: anchor, ...(words && !end ? { words } : {}) });
    const endTarget = end && createTarget(docBox, { ...anchorOptions, element: end });
    // Viewport px to anchor px: the same shift for every point.
    const shift = viewportToAnchor({ x: sx, y: sy }, { x: target.box.x, y: target.box.y, width: target.box.width }, 1);
    return { anchor, target, endTarget, words, shapes: marks.map((mark) => toNoteShape(moveMark(mark, shift.x, shift.y))), box };
  }

  /** The marks kept inside the window (a note never extends past the area it was drawn in); none left: undefined. */
  function insideWindow(marks: readonly Mark[], size: { width: number; height: number }): Mark[] | undefined {
    const kept: Mark[] = [];
    for (const mark of marks) {
      const shape = clampShape(mark, size.width, size.height);
      if (shape) kept.push(shape);
    }
    return kept.length > 0 ? kept : undefined;
  }

  function commit(): void {
    if (unmounted || state !== "drawing" || !session) return;
    const clamped = insideWindow(session.shapes(), session.size());
    if (!clamped) {
      session.message("Draw inside the window");
      return;
    }
    const found = anchorFor(clamped, session.canvas);
    review(newNote(found.anchor, found.target, found.shapes, found.words, colors.draw, found.endTarget), found.box, clamped);
  }

  // ── Select: the marks of the notes, moved and resized by the core's select tool ──
  /** The id of a note from the id of one of the marks shown (`<note id>#<n>`). */
  const noteIdOf = (shapeId: string): string => shapeId.slice(0, shapeId.lastIndexOf("#"));

  /** The notes whose marks the draw session shows: the one being written, with Select the drawings of this page, or at rest the open note (its mark is in hand). */
  const markedNotes = (): Note[] => {
    if (state === "commenting" && written()) return [written()!];
    if (adding && tool === "select") return notes.filter((note) => note.kind === "drawing" && note.shapes.length > 0);
    const open = state === "viewing" ? notes.find((note) => note.id === viewerId) : undefined;
    return open && open.kind === "drawing" && open.shapes.length > 0 ? [open] : [];
  };

  /** These notes' marks where they are on the screen now, as the session wants them (their ids are the note's and the mark's number); the layer draws no mark that is shown here. */
  function marksOf(list: readonly Note[]): Mark[] {
    const shapes: Mark[] = [];
    for (const note of list) layer.marks(note.id)?.forEach((shape, at) => shapes.push({ ...shape, id: `${note.id}#${at}` }));
    shownIds = new Set(shapes.map((shape) => noteIdOf(shape.id)));
    layer.hideMarks(shownIds, handIds());
    return shapes;
  }
  /**
   * The notes whose number sits out from the mark's corner (the mark has its frame and handles). With ⌘ held nothing moves
   * because of the key alone: the pins stay, and the note whose mark is pressed (selected) steps out, as with Select.
   */
  function handIds(): ReadonlySet<string> {
    if (!holding() || !session) return shownIds;
    return new Set(session.selection().map(noteIdOf));
  }

  /** Show the marks of the notes for editing, with these notes selected. */
  function loadMarks(selected: readonly string[], notify = true): void {
    if (!session) return;
    const shapes = marksOf(markedNotes());
    session.show(
      shapes,
      shapes.filter((shape) => selected.includes(noteIdOf(shape.id))).map((shape) => shape.id),
      notify,
    );
    if (holding()) layer.hideMarks(shownIds, handIds());
  }

  /** The notes or their places changed: the marks shown are made again from the layer, the same ones selected (and the box of the selected one is kept up to date, or goes). */
  function reloadMarks(): void {
    if (!session || !((adding && state === "drawing" && tool === "select") || (adding && state === "commenting") || state === "viewing")) return;
    // (At rest the open note's mark is in hand: it stays selected, also when the selection was lost.)
    const held = state === "viewing" ? (viewerId !== undefined ? [viewerId] : []) : session.selection().map(noteIdOf);
    loadMarks(held, false);
    if (selCardId === undefined) return;
    const now = notes.find((note) => note.id === selCardId);
    // (A note with no mark, a highlight, has nothing to select: its box stays while it is open.)
    const marked = now?.kind === "drawing" && now.shapes.length > 0;
    if (now && (!marked || session.selection().some((id) => noteIdOf(id) === selCardId))) selCard?.update(now);
    else closeSelCard();
  }

  function closeSelCard(): void {
    if (!selCard) return;
    selCard.destroy();
    selCard = undefined;
    selCardId = undefined;
    if (peerDrafts.size > 0) showDrafts();
    layer.setLabels(textOn, hiddenText());
    syncKeys();
  }

  /**
   * The selection changed (a mark clicked, or none): a box that was open goes. Selecting a mark is for moving and resizing
   * it; it does not open the note's box (the note's pin does, see `openMarkBox`).
   */
  function markSelected(_ids: string[]): void {
    closeSelCard();
    if (holding()) layer.hideMarks(shownIds, handIds());
  }

  /**
   * A pin clicked while notes are added, with Select: its note's mark is selected (so it can be moved and resized
   * while the box is open) and the box opens beside it, without taking the focus. Not with another tool (the pin does nothing
   * then, as before), not for a shared note, and not while a comment is typed.
   */
  function openMarkBox(id: string): void {
    if (!session || state !== "drawing" || tool !== "select" || selCard?.editing) return;
    const note = notes.find((item) => item.id === id);
    if (!note || selCardId === id) return;
    loadMarks([id]);
    closeSelCard();
    selCardId = id;
    selCard = openNoteView({
      ...noteViewBasics(id, true),
      note,
      number: notes.indexOf(note) + 1,
      readOnly: false,
      // Escape, with no edit open: the box goes, and the mark is deselected.
      onClose: () => (closeSelCard(), session?.deselect()),
      focus: false,
    });
    if (peerDrafts.size > 0) showDrafts();
    layer.setLabels(textOn, hiddenText());
    syncKeys();
  }

  /** What a mark moved or resized with Select does to its note, as the press goes on (`move`: the pin and the boxes follow) and once it is let go (`end`: the note is kept, anchored where the mark is now). */
  function editMarks(shapes: Mark[], phase: "move" | "end", before: Mark[]): void {
    if (unmounted || !session) return;
    const groups = (list: readonly Mark[]): Map<string, Mark[]> => {
      const by = new Map<string, Mark[]>();
      for (const shape of list) by.set(noteIdOf(shape.id), [...(by.get(noteIdOf(shape.id)) ?? []), shape]);
      return by;
    };
    const was = groups(before);
    for (const [id, now] of groups(shapes)) {
      const old = was.get(id) ?? [];
      if (JSON.stringify(old) === JSON.stringify(now)) continue;
      const [from, to] = [shapesBox(old), shapesBox(now)];
      if (!from || !to) continue;
      if (phase === "move") {
        // The pin goes with the mark, and so do the box of a note being written and the box of the selected one.
        layer.shift(id, { x: to.x - from.x, y: to.y - from.y });
        if (writing === id) commentField?.follow(to);
        if (selCardId === id) selCard?.place();
        if (viewerId === id) viewer?.place();
        continue;
      }
      const note = notes.find((item) => item.id === id);
      const resized = Math.abs(to.width - from.width) >= 0.5 || Math.abs(to.height - from.height) >= 0.5;
      // A move keeps the whole mark, even where it reaches past the window (it is refused only when none of it is inside); a
      // resize is cut at the window's edge, as a new mark is.
      const inside = note && insideWindow(now, session.size());
      const clamped = inside && (resized ? inside : now);
      layer.shift(id, undefined);
      if (!note) {
        // Deleted elsewhere in the middle of the drag (an add-on's change waits for the release, but the window that lost the
        // focus does not tell of one): its mark goes too.
        reloadMarks();
        continue;
      }
      // The page went to another path while the note was open (the route change waits for the comment to be done): the note
      // is of the page it was opened on, and where it would be anchored now is the new page's.
      if (deferredPath !== undefined || pagePath(win.location) !== path) {
        session.show(before, session.selection(), false);
        session.message("The page changed: the mark stays where it was");
        cancelledMarks();
        continue;
      }
      const fresh = clamped && reanchor(note, clamped);
      if (!fresh) {
        // Nothing of the mark is inside the window: it goes back where it was.
        session.show(before, session.selection(), false);
        session.message("Keep the mark inside the window");
        cancelledMarks();
        continue;
      }
      if (writing === id) {
        // The note's box is still open: moving its mark is part of the step that added it.
        notes[notes.indexOf(note)] = fresh;
        history.amend(id, fresh);
        showNotes();
        scheduleSave();
        tellChanged();
        reloadMarks();
        commentField?.follow(to);
      } else {
        change(id, () => fresh, resized ? "resize mark of note" : "move mark of note");
      }
    }
  }

  /** A move or resize was cancelled (Esc): the pin goes back to the mark, and the boxes beside it too. */
  function cancelledMarks(): void {
    for (const id of shownIds) layer.shift(id, undefined);
    if (writing && session) {
      const box = shapesBox(session.shapes().filter((shape) => noteIdOf(shape.id) === writing));
      if (box) commentField?.follow(box);
    }
    selCard?.place();
    viewer?.place();
  }

  /** A note with its marks (viewport px) anchored on the page again: what they enclose or touch now. */
  function reanchor(note: Note, marks: Mark[]): Note | undefined {
    if (!session) return undefined;
    const found = anchorFor(marks, session.canvas);
    const made = newNote(found.anchor, found.target, found.shapes, found.words, undefined, found.endTarget);
    const { words: _words, endTarget: _end, ...rest } = note;
    const { mode, viewport, target, endTarget, shapes, words } = made;
    return { ...rest, mode, viewport, target, ...(endTarget ? { endTarget } : {}), shapes, ...(words ? { words } : {}) };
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
    // A note's text being edited on the page: Esc drops the edit (it is not a step back), Ctrl/⌘+Enter saves it.
    if (inside && layer.labels.editing && !event.isComposing) {
      const esc = event.key === "Escape" && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey);
      const send = event.key === "Enter" && (event.ctrlKey || event.metaKey);
      if (esc || send) {
        handled.add(event);
        event.preventDefault();
        event.stopPropagation();
        if (esc) layer.labels.cancel();
        else layer.labels.commit();
        return true;
      }
    }
    // (Not during an IME composition, where Esc cancels the composition, and not with a modifier held.)
    if (event.key === "Escape" && !event.isComposing && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) && (state !== "idle" || menu !== undefined || focusInList() || focusInAddonPanel())) {
      handled.add(event);
      event.preventDefault();
      event.stopPropagation();
      stepBack();
      return true;
    }
    if (inside && event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing && (state === "commenting" || state === "importing" || state === "viewing" || selCard?.editing === true)) {
      handled.add(event);
      event.preventDefault();
      event.stopPropagation();
      // (The comment box closes and the note stays; an open note's edit, from the list or with Select, is left, with its text.)
      if (state === "commenting") closeWriting();
      else (viewer ?? selCard)?.submit();
      return true;
    }
    return false;
  }

  /** A field of the overlay is open (the comment box, the import panel, an open note): what is typed there is not the page's, and not the shortcuts'. */
  const fieldState = (): boolean => state === "commenting" || state === "importing" || state === "viewing" || selCard?.editing === true || layer.labels.editing;

  /** Ctrl or ⌘ with Z is undo, with Shift too it is redo; Ctrl+Y is redo where that is not a Mac. */
  const historyKeyOf = (event: KeyboardEvent): "undo" | "redo" | undefined => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return undefined;
    const key = event.key.toLowerCase();
    if (key === "z") return event.shiftKey ? "redo" : "undo";
    return key === "y" && !event.shiftKey && !isApple(win) ? "redo" : undefined;
  };
  /**
   * Undo and redo from the keyboard, under the same rule as every other key (see `keys.ts`): focus is the overlay's or
   * nobody's, the target is not a field (not the page's, and not the overlay's own comment fields, where Ctrl+Z stays the
   * text's own), no auto-repeat, and there is a step to undo or redo now. Anything else is left to the page, untouched.
   * One more, the conservative reading of "doodl's keys never interfere with the site": while no adding session is on, the
   * keys act only when the focus is inside the overlay (a site with a Ctrl+Z of its own on the document keeps it whenever
   * doodl is not in use); during a session they also act from the body.
   */
  function historyKey(event: KeyboardEvent, origin: EventTarget | undefined): boolean {
    const kind = historyKeyOf(event);
    if (!kind || event.repeat || reading() || !stepAllowed() || !focusIsOurs(doc, host, root) || isEditable(doc, origin)) return false;
    if (!adding && deepActive(doc)?.getRootNode() !== root) return false;
    if (!(kind === "undo" ? history.peekUndo() : history.peekRedo())) return false;
    handled.add(event);
    event.preventDefault();
    event.stopPropagation();
    if (kind === "undo") undoStep();
    else redoStep();
    return true;
  }
  /** The one window key listener (capture: before the core's, and before the field's). On only while the shortcuts are on. */
  const onKey = (event: KeyboardEvent): void => {
    // (Hold ⌘ for Select watches every key, also those typed in the overlay's fields, which are hidden from what follows.)
    hold.keydown(event);
    if (handled.has(event)) return;
    const origin = event.composedPath()[0];
    const inside = origin instanceof Node && origin.getRootNode() === root;
    const fieldOpen = fieldState();
    // (A key from inside the open list of notes is the overlay's own too, but only from there: the dock's tool and
    // colour keys and the toggle work from the dock while the list is open, and the toggle from a row of it.)
    const inList = inside && (listPanel?.contains(origin as Node) === true || addonPanel?.panel.contains(origin as Node) === true);
    if (inside) {
      // Keys typed in the overlay's own comment field (or import panel, or open note) are not the page's: not even a
      // capture-phase shortcut sees them. Immediate: also hides it from listeners the page added to the window after the
      // overlay was mounted.
      if (fieldOpen || inList) event.stopImmediatePropagation();
      // (With a note's box open the tool keys are the exception: from the dock or the box's buttons, not from its field.)
      const toolKeys = state === "commenting" && !inList && !isEditable(doc, origin);
      if (ownKey(event, true) || historyKey(event, origin) || (fieldOpen && !toolKeys)) return;
    } else if (event.key === "Escape" && focusIsOurs(doc, host, root) && !isEditable(doc, origin)) {
      if (ownKey(event, false)) return;
    }
    if (!inside && historyKey(event, origin)) return;
    // While adding: V, H, B, O and P pick the tool, 1 to 6 the colour (bare keys, with the focus not in a field). With a
    // note's box open only the tools (the colour of that note is its own), and never from the box's field: typing is text.
    if (adding && (state === "drawing" || state === "highlighting" || state === "commenting") && isBareKey(event) && focusIsOurs(doc, host, root) && !isEditable(doc, origin)) {
      const found = ADD_TOOLS.find((entry) => entry.key === event.key.toLowerCase());
      const at = found || state === "commenting" ? -1 : colorIndexOf(event);
      if (found || at >= 0) {
        event.preventDefault();
        event.stopPropagation();
        if (found) pickTool(found.tool);
        else pickColor(COLORS[at]!.value);
        return;
      }
    }
    // Select: Delete or Backspace deletes the note whose mark is selected (one step of the history, as the button in its
    // box does). The same rule as the keys above: a bare key, not repeated, the focus the overlay's or nobody's, never in a field.
    if (
      adding &&
      state === "drawing" &&
      tool === "select" &&
      (event.key === "Delete" || event.key === "Backspace") &&
      isBareKey(event) &&
      focusIsOurs(doc, host, root) &&
      !isEditable(doc, origin)
    ) {
      const ids = [...new Set((session?.selection() ?? []).map(noteIdOf))];
      if (ids.length === 1) {
        event.preventDefault();
        event.stopPropagation();
        remove(ids[0]!);
        return;
      }
    }
    // The toggle (read from the physical key: Option+Shift+D types a letter on a Mac). Never into a field of the page;
    // from a link or a button of the page it works. (Not while shared notes are only read, by touch: nor do undo and redo.)
    if (combo && !reading() && !event.repeat && matches(event, combo) && !isEditable(doc, origin, false)) {
      event.preventDefault();
      event.stopPropagation();
      toggle();
    }
  };
  /** Start adding (from rest or from a view), or end the session, the field or the panel. */
  function toggle(): void {
    if (unmounted) return;
    // The toggle ends a session the way Done does: the open note, and what was typed in it, are kept.
    if (adding) stop();
    else if (state !== "idle" && state !== "viewing") stop();
    else startAdding();
  }
  // With the shortcuts off this is all the keyboard the overlay reads: keys typed on its own elements.
  root.addEventListener("keydown", (event) => void ownKey(event as KeyboardEvent, true));
  /** Is a press on the scrollbar of the element it is on (the page's, for the page itself)? Beyond its client box, on the side the bars are. */
  function onScrollbar(event: MouseEvent): boolean {
    const target = event.target;
    if (!(target instanceof Element)) return false;
    if (target === doc.documentElement || target === doc.body) {
      const root = doc.documentElement;
      return event.clientX >= root.clientWidth || event.clientY >= root.clientHeight;
    }
    // The press in the element's own px (a scaled or rotated element too), from its padding edge. A bar is there when the
    // element's size, less its borders, is more than its client box (an inline element has no client box: no bar; a press
    // on a border is not on a bar).
    const box = target as HTMLElement;
    // (An inline element, a link or a span, has no client box but a real offset size: it has no bar.)
    if (!box.clientWidth || !box.clientHeight) return false;
    const vertical = box.offsetWidth - 2 * box.clientLeft - box.clientWidth > 0;
    const horizontal = box.offsetHeight - 2 * box.clientTop - box.clientHeight > 0;
    return (vertical && event.offsetX >= box.clientWidth) || (horizontal && event.offsetY >= box.clientHeight);
  }
  /** A press on the page while a note, the comment box, the list or the menu is open closes it. The overlay's own parts are the host, to the window. */
  const onOutside = (event: MouseEvent): void => {
    if (event.target === host) return;
    // A press on a scrollbar (the page's, or a panel's of the page) is not a press on the page: it scrolls, and a box that
    // is open stays open.
    if (onScrollbar(event)) return;
    if (menu) closeMenu();
    // An open note closes (an edit of its comment ends first, with the text kept). The comment box of a new note closes
    // too, and the note stays; a press with another button than the main one (a context menu) does not.
    if (state === "viewing") stop();
    else if (state === "commenting" && event.button === 0) {
      // (With Highlight the press is the start of the next selection: the focus is not moved away from the page.)
      if (tool === "highlight") closeBox(() => (closeSession(), setState("highlighting")));
      else closeWriting();
    }
  };
  /** While the comment field is open: keyup and keypress from the field stop here too. */
  const onKeyOther = (event: KeyboardEvent): void => {
    // (A key up of ⌘ from the field or the list is the hold's too, which this listener would hide from it.)
    hold.keyup(event);
    const origin = event.composedPath()[0];
    if (origin instanceof Node && origin.getRootNode() === root && (fieldState() || listPanel?.contains(origin) === true || addonPanel?.panel.contains(origin) === true)) event.stopImmediatePropagation();
  };
  /** A note's number (its badge, or something in it). */
  const isPin = (node: EventTarget | undefined): boolean => node instanceof Element && node.getRootNode() === root && node.closest(".badge") !== null;
  // ── Hold ⌘ (Ctrl off the Mac) for Select: see `hold.ts` (`holdFrom`, `switching` and `holding` are with the tool, above). ──
  const hold = watchHold(win, doc, isApple(win), {
    can(press) {
      if (unmounted || !keysOn || !adding || tool === "select" || session?.drawing()) return false;
      if (state !== "drawing" && state !== "highlighting" && state !== "commenting") return false;
      // A press on the bar or a box of the overlay is theirs; on a number, the canvas or the page it is Select's.
      const origin = press?.composedPath()[0];
      return !(origin instanceof Node && origin.getRootNode() === root && origin !== session?.canvas && !isPin(origin));
    },
    // A number takes its press itself (a click opens its note, a drag moves it): the hold starts, and the press is not handed on.
    keeps: (press) => isPin(press.composedPath()[0]),
    start() {
      holdFrom = tool;
      switching = true;
      pickTool("select");
      switching = false;
    },
    end() {
      const back = holdFrom;
      holdFrom = undefined;
      if (back && adding && tool === "select") {
        switching = true;
        pickTool(back);
        switching = false;
      }
    },
    busy: () => session?.gesturing() === true,
    canvas: () => session?.canvas,
  });
  /**
   * The marker's cursor over the page while text is marked on it (Highlight): on the page's root and body, so what inherits
   * its cursor has it. Links, buttons and fields have a cursor of their own (the browser's style sheet, or the page's) and
   * keep it, as a click there does what the page says; what the browser gives none (a summary, an element with the role of a
   * control, an editable region) gets its own back here (`:where`: any rule of the page wins), and a label the arrow browsers
   * give it. (Not inside a shadow root of the page: there only what has a cursor of its own keeps it.) Empty: no style sheet
   * on the page.
   */
  let marker = "";
  let unmark: (() => void) | undefined;
  /** The window listeners that are on now, by event type. */
  const listening = new Set<string>();
  syncKeys = (): void => {
    // (Also while a highlight's box is open: a new selection is the next highlight.)
    const marking = !unmounted && adding && tool === "highlight" && (state === "highlighting" || state === "commenting");
    const css = marking
      ? `html,body{cursor:${cursorToCss(CURSORS["text-markup"], colors.highlight)}!important}:where(label){cursor:default}:where(summary,[role$=button],[role$=box],[role^=menuitem],[role=link],[role=tab],[role=radio],[role=switch],[role=option],[role=slider],[contenteditable]:not([contenteditable=false i])){cursor:auto}`
      : "";
    if (css !== marker) {
      marker = css;
      unmark?.();
      unmark = css ? addSheet(css, doc) : undefined;
    }
    // (Also while the list is open: its keys are hidden from the page, those of the dock are not.)
    const field = fieldState() || listPanel !== undefined || addonPanel !== undefined || selCard !== undefined;
    // An unmounted overlay wants none, and with the shortcuts off no key listener is on the window at all.
    const keys = !unmounted && keysOn;
    hold.enable(keys && adding);
    const wanted: [string, (event: never) => void, boolean][] = [
      ["keydown", onKey, keys && (field || combo !== undefined || state !== "idle" || menu !== undefined || history.peekUndo() !== undefined || history.peekRedo() !== undefined)],
      ["mouseup", onSelect, marking],
      ["mousedown", onOutside, !unmounted && (state === "viewing" || state === "commenting" || menu !== undefined)],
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
  // The bar has a size now: a standing one is measured, and turns if the window has no room, here, and not in the
  // bar's own ResizeObserver (a change of its size made there is told to the page as a loop error).
  syncDock();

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
    startDrawing: () => startAdding(drawTool === "highlight" ? "freehand" : drawTool),
    startHighlighting: () => startAdding("highlight"),
    stopDrawing: stop,
    getDocument() {
      // What was typed in an open box in the last moment is in the document (the brief, the copy, the downloads, the
      // share link and the saves all read it here).
      flushTyping();
      return {
        ...document_,
        page: { ...pageInfo(), exportedAt: new Date().toISOString() },
        notes: [...notes],
      };
    },
    getBrief,
    async copyForAgent() {
      if (unmounted) return false;
      if (notes.length === 0) {
        notify("There are no notes to copy yet.");
        return false;
      }
      // (What the person sees in an open box is what is handed over, whoever wrote last: here, and in the files and the link.)
      flushTyping(true);
      const copied = await copyText(win, doc, root, getBrief());
      // The button says "Copied" for a moment (and a screen reader is told); only a failure takes the message line.
      if (copied && !unmounted) {
        dock.flashCopied();
        announce(`Copied the brief for ${notes.length === 1 ? "1 note" : `${notes.length} notes`}`);
      } else notify("Could not copy to the clipboard. Use Download brief instead.", { kind: "error" });
      return copied;
    },
    downloadBrief() {
      if (unmounted || notes.length === 0) return;
      flushTyping(true);
      downloadText(win, doc, root, `${fileStem(win)}.agent-brief.md`, getBrief(), "text/markdown;charset=utf-8");
    },
    downloadNotes() {
      if (unmounted || notes.length === 0) return;
      flushTyping(true);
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
      // (A second press while the link is being made is the same copy: in Safari a new one would cancel it.)
      return (copying ??= shareLink());
    },
    importNotes,
    use: (addon) => (unmounted ? () => {} : addons.use(addon)),
    save() {
      if (unmounted) return;
      flushTyping();
      if (saveTimer !== undefined) flushSave();
      else writeNow();
    },
    unmount() {
      if (unmounted) return;
      // First, so that an error below (an add-on's, say) cannot leave the marker's cursor on the page.
      unmark?.();
      // What is typed in an open box is kept (a composition not ended too).
      flushTyping(true);
      addons.destroy();
      flushSave();
      unmounted = true;
      win.removeEventListener("storage", onStorage);
      doc.removeEventListener("visibilitychange", pull);
      win.clearTimeout(pullTimer);
      systemDark?.removeEventListener?.("change", onSystemTheme);
      touch?.removeEventListener?.("change", onTouch);
      if ((window as WindowWithCurrent)[CURRENT] === overlay) setCurrent(undefined);
      stopWatching();
      toast.destroy();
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
      peers.clear();
      layer.destroy();
      host.remove();
    },
  };
  setCurrent(overlay);
  if (fragment !== undefined) void openShared(fragment);
  for (const addon of options.addons ?? []) addons.use(addon);
  return overlay;
}

/** Take the overlay off the page and remove everything it added. A no-op when nothing is mounted. */
export function unmount(): void {
  currentOverlay()?.unmount();
}
