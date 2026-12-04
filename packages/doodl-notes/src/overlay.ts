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
 * States: `idle` -> `drawing` (a draw session, with a core instance) ->
 * `commenting` (the instance is destroyed, the comment field is open) -> `idle`.
 */

import { transformShape } from "@n-uf/doodl";
import type { DrawShape } from "@n-uf/doodl";
import { createTarget, findAnchorElement } from "./anchor";
import { openCommentField } from "./comment";
import type { CommentField } from "./comment";
import { startDrawSession } from "./draw-session";
import type { DrawSession } from "./draw-session";
import { createNotesLayer } from "./layer";
import type { NotesLayer } from "./layer";
import { briefFor, copyText, downloadText, fileStem, notesFileText, withStatus } from "./export";
import { cleanPageUrl, createNotesDocument } from "./notes";
import type { Note, NoteBox, NotesDocument } from "./notes";
import { OVERLAY_CSS } from "./overlay-css";
import { watchPath } from "./path-watch";
import { AUTOSAVE_DELAY_MS, loadNotes, pagePath, saveNotes } from "./storage";
import { viewportToAnchor } from "./project";
import { atLeast, clampShape, shapesBox } from "./shape-geometry";
import { isEditableRegion, isFormControl } from "./text-flow";
import { wordsUnder } from "./words";

export const DEFAULT_TOGGLE_KEY = "Alt+Shift+D";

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

export type OverlayState = "idle" | "drawing" | "commenting";

export interface NotesOverlay {
  /** The shadow host. Its shadow root is open, for tests. */
  readonly host: HTMLElement;
  readonly state: OverlayState;
  /** Start draw mode, or leave it (discarding the marks). */
  toggle(): void;
  startDrawing(): void;
  /** Leave draw mode or the comment field, discarding what is not saved. */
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
function isTypingTarget(target: EventTarget | undefined): boolean {
  if (!target || typeof (target as Element).localName !== "string") return false;
  const element = target as Element;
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
    throw new Error(
      "doodl-notes: mount({ document }) needs a document of the current window. The draw session listens on the global window, so a document of an iframe or another window cannot be used.",
    );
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
  let commentField: CommentField | undefined;
  /** Set by `unmount()`: after it, the handle does nothing and nothing is added back. */
  let unmounted = false;

  const layer: NotesLayer = createNotesLayer(doc, root, host);

  // ── The dock: the launcher and, once there are notes, the ways to hand them over ──
  const dock = doc.createElement("div");
  dock.className = "dock";
  const button = (className: string, label: string, onClick: () => void): HTMLButtonElement => {
    const element = doc.createElement("button");
    element.type = "button";
    element.className = className;
    element.textContent = label;
    element.addEventListener("click", onClick);
    return element;
  };
  const launcher = button("launcher", "Add a note", () => overlay.startDrawing());
  const copyButton = button("copy", "Copy for agent", () => void overlay.copyForAgent());
  const briefButton = button("download-brief", "Download brief", () => overlay.downloadBrief());
  const fileButton = button("download-notes", "Download notes", () => overlay.downloadNotes());
  dock.append(launcher, copyButton, briefButton, fileButton);
  if (options.launcher !== false) root.append(dock);

  /** A short message in the overlay (a restore problem, "storage is full", the result of a copy). */
  const toast = doc.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.hidden = true;
  let toastTimer: number | undefined;
  toast.addEventListener("click", () => {
    toast.hidden = true;
  });
  root.append(toast);
  function notify(message: string): void {
    if (unmounted) return;
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer !== undefined) win.clearTimeout(toastTimer);
    toastTimer = win.setTimeout(() => {
      toast.hidden = true;
      toastTimer = undefined;
    }, 8000);
  }

  const syncDock = (): void => {
    dock.hidden = state !== "idle";
    for (const element of [copyButton, briefButton, fileButton]) element.hidden = notes.length === 0;
  };

  /** Attach or detach the key listener: with no toggle key it exists only while a session is open. */
  let syncKeys = (): void => {};
  const setState = (next: OverlayState): void => {
    state = next;
    syncDock();
    syncKeys();
  };

  const showNotes = (): void => {
    layer.setNotes(pending ? [...notes, pending] : notes);
    syncDock();
  };
  showNotes();
  if (restoreProblem) notify(restoreProblem);
  restoreProblem = undefined;

  // ── Autosave: the notes JSON, 500 ms after the last change, never with `status` ──
  let saveTimer: number | undefined;
  let storageWarned = false;
  const writeNow = (): void => {
    if (notes.length === 0 && !document_.unsupported?.length) return;
    if (saveNotes(win, path, overlay.getDocument()) || storageWarned) return;
    storageWarned = true;
    notify("Notes could not be saved in this browser (storage is full or blocked). Use Copy for agent or Download notes to keep them.");
  };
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

  // ── Single-page apps: each path has its own notes ──
  /** Save this path's notes and swap to the notes of `next`, re-resolving them on the page. */
  function changePath(next: string): void {
    if (unmounted) return;
    if (state === "commenting") {
      // A comment is being typed on a note of this path: leave it alone. The swap happens when the field closes
      // (the note is saved under this path first), or is dropped if the page came back to this path.
      deferredPath = next === path ? undefined : next;
      return;
    }
    deferredPath = undefined;
    if (next === path) return;
    stop();
    flushSave();
    openPath(next);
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
    session?.destroy();
    session = undefined;
  }

  function closeComment(): void {
    commentField?.destroy();
    commentField = undefined;
    pending = undefined;
  }

  function stop(): void {
    if (unmounted) return;
    closeSession();
    closeComment();
    showNotes();
    setState("idle");
    applyDeferredPath();
  }

  function startDrawing(): void {
    if (unmounted || state !== "idle") return;
    // A router may have changed the path less than 500 ms ago: a new note belongs to the path it is drawn on.
    changePath(pagePath(win.location));
    session = startDrawSession({
      doc,
      root,
      onDone: commit,
      onCancel: stop,
    });
    setState("drawing");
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
      session.message(marks.length === 0 ? "Draw something first" : "Draw inside the window");
      return;
    }

    // The box in document px, and its anchor.
    const sx = win.scrollX;
    const sy = win.scrollY;
    const docBox: NoteBox = atLeast({ x: box.x + sx, y: box.y + sy, width: box.width, height: box.height }, 8);
    const anchorOptions = { document: doc, ignore: host };
    const anchor = findAnchorElement(docBox, anchorOptions);
    const words = wordsUnder(doc, anchor, clamped, session.canvas);
    const target = createTarget(docBox, { ...anchorOptions, ...(words ? { words } : {}) });

    // Viewport px to anchor px: the same shift for every point.
    const shift = viewportToAnchor({ x: sx, y: sy }, { x: target.box.x, y: target.box.y, width: target.box.width }, 1);
    const shapes = clamped.map((shape) => transformShape(shape, shift));

    closeSession();
    const note: Note = {
      id: newId(win),
      kind: "drawing",
      comment: "",
      createdAt: new Date().toISOString(),
      viewport: { width: win.innerWidth, height: win.innerHeight, dpr: win.devicePixelRatio || 1, scrollY: sy },
      mode: "document",
      target,
      shapes,
      ...(words ? { words } : {}),
    };
    pending = note;
    showNotes();
    setState("commenting");
    commentField = openCommentField({
      doc,
      root,
      box,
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

  // ── The one window key listener ──
  const onKey = (event: KeyboardEvent): void => {
    const origin = event.composedPath()[0];
    if (event.key === "Escape" && state !== "idle") {
      // The overlay's own listener, in the capture phase: before the core's, and before the field's.
      event.preventDefault();
      event.stopPropagation();
      stop();
      return;
    }
    if (state === "commenting") {
      // Keys typed in the overlay's own comment field are not the page's: not even a capture-phase shortcut sees them.
      if (origin instanceof Node && origin.getRootNode() === root) {
        // Immediate: also hides it from listeners the page added to the window after the overlay was mounted.
        event.stopImmediatePropagation();
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
          event.preventDefault();
          commentField?.submit();
        }
      }
      return;
    }
    if (combo && !event.repeat && matches(event, combo)) {
      // While idle, leave the key to a field the page types into: Option+Shift+D types a letter on a Mac.
      if (state === "idle" && isTypingTarget(origin ?? undefined)) return;
      event.preventDefault();
      event.stopPropagation();
      if (state === "idle") startDrawing();
      else stop();
      return;
    }
    if (event.key === "Enter" && state === "drawing") {
      if (origin instanceof win.HTMLElement && (origin.localName === "button" || origin.localName === "textarea")) return;
      event.preventDefault();
      commit();
    }
  };
  /** While the comment field is open: keyup and keypress from the field stop here too. */
  const onKeyOther = (event: KeyboardEvent): void => {
    const origin = event.composedPath()[0];
    if (origin instanceof Node && origin.getRootNode() === root) event.stopImmediatePropagation();
  };
  let listening = false;
  let listeningOther = false;
  syncKeys = (): void => {
    if (unmounted) return;
    const want = combo !== undefined || state !== "idle";
    if (want !== listening) {
      listening = want;
      if (want) win.addEventListener("keydown", onKey, true);
      else win.removeEventListener("keydown", onKey, true);
    }
    const wantOther = state === "commenting";
    if (wantOther !== listeningOther) {
      listeningOther = wantOther;
      for (const type of ["keyup", "keypress"] as const) {
        if (wantOther) win.addEventListener(type, onKeyOther, true);
        else win.removeEventListener(type, onKeyOther, true);
      }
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
      if (state === "idle") startDrawing();
      else stop();
    },
    startDrawing,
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
          ? `Copied the brief for ${notes.length === 1 ? "1 note" : `${notes.length} notes`}. Paste it to your coding agent.`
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
      win.removeEventListener("keydown", onKey, true);
      win.removeEventListener("keyup", onKeyOther, true);
      win.removeEventListener("keypress", onKeyOther, true);
      listening = false;
      listeningOther = false;
      closeSession();
      closeComment();
      layer.destroy();
      host.remove();
      state = "idle";
    },
  };
  setCurrent(overlay);
  return overlay;
}

/** Take the overlay off the page and remove everything it added. A no-op when nothing is mounted. */
export function unmount(): void {
  currentOverlay()?.unmount();
}
