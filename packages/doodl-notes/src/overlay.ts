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
 *
 * States: `idle` -> `drawing` (a draw session, with a core instance) ->
 * `commenting` (the instance is destroyed, the comment field is open) -> `idle`.
 */

import { extractShapeText, transformShape } from "@n-uf/doodl";
import type { DrawShape } from "@n-uf/doodl";
import { createTarget, findAnchorElement } from "./anchor";
import { openCommentField } from "./comment";
import type { CommentField } from "./comment";
import { startDrawSession } from "./draw-session";
import type { DrawSession } from "./draw-session";
import { createNotesLayer } from "./layer";
import type { NotesLayer } from "./layer";
import { cleanPageUrl, createNotesDocument } from "./notes";
import type { Note, NoteBox, NotesDocument } from "./notes";
import { OVERLAY_CSS } from "./overlay-css";
import { viewportToAnchor } from "./project";
import { atLeast, clampShape, shapesBox } from "./shape-geometry";

export const DEFAULT_TOGGLE_KEY = "Alt+Shift+D";

export interface MountOptions {
  /**
   * The key that starts and leaves draw mode, such as `"Alt+Shift+D"` (the
   * default) or `"Ctrl+."`. `false` leaves only the launcher button, and then
   * the overlay listens for no key while idle.
   */
  toggleKey?: string | false;
  /** Show the launcher button (default true). */
  launcher?: boolean;
  /** The page's document (default: the global `document`). */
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
  /** The notes made so far, as a notes document. */
  getDocument(): NotesDocument;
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

// ── Words under the marks ───────────────────────────────────────────────

/**
 * The words under the marks, by the core's `extractShapeText`. The text layer
 * is the anchor element (or its nearest non-inline ancestor), never the whole
 * page. The offset is the text layer's top-left in canvas coordinates:
 * `layerRect - canvasRect`, read now. (The other sign returns nothing, silently.)
 */
function wordsUnder(doc: Document, anchor: Element, shapes: DrawShape[], canvas: HTMLCanvasElement): string | undefined {
  const win = doc.defaultView as Window & typeof globalThis;
  let found: Element | null = anchor;
  while (found && found !== doc.documentElement) {
    const display = win.getComputedStyle(found).display;
    if (display !== "inline" && display !== "contents") break;
    found = found.parentElement;
  }
  if (!(found instanceof win.HTMLElement) || found === doc.body) return undefined;
  const layer: HTMLElement = found;
  const layerRect = layer.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  const offset = { x: layerRect.left - canvasRect.left, y: layerRect.top - canvasRect.top };
  const parts: string[] = [];
  for (const shape of shapes) {
    const words = extractShapeText(shape, { textLayer: layer, scale: 1, offset }).content.trim();
    if (words && !parts.includes(words)) parts.push(words);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

function newId(win: Window): string {
  const uuid = win.crypto?.randomUUID?.();
  return uuid ?? `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// ── mount ───────────────────────────────────────────────────────────────

let current: NotesOverlay | undefined;

/** Put the overlay on the page. Mounting twice returns the overlay already there. */
export function mount(options: MountOptions = {}): NotesOverlay {
  if (current) return current;
  const doc = options.document ?? document;
  const win = doc.defaultView as Window & typeof globalThis;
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

  const document_ = createNotesDocument({ url: win.location.href, title: doc.title });
  const notes: Note[] = document_.notes;
  let pending: Note | undefined;
  let state: OverlayState = "idle";
  let session: DrawSession | undefined;
  let commentField: CommentField | undefined;

  const layer: NotesLayer = createNotesLayer(doc, root, host);

  const launcher = doc.createElement("button");
  launcher.type = "button";
  launcher.className = "launcher";
  launcher.textContent = "Add a note";
  launcher.addEventListener("click", () => overlay.startDrawing());
  if (options.launcher !== false) root.append(launcher);

  /** Attach or detach the key listener: with no toggle key it exists only while a session is open. */
  let syncKeys = (): void => {};
  const setState = (next: OverlayState): void => {
    state = next;
    launcher.hidden = next !== "idle";
    syncKeys();
  };

  const showNotes = (): void => layer.setNotes(pending ? [...notes, pending] : notes);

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
    closeSession();
    closeComment();
    showNotes();
    setState("idle");
  }

  function startDrawing(): void {
    if (state !== "idle") return;
    session = startDrawSession({
      doc,
      root,
      onDone: commit,
      onCancel: stop,
    });
    setState("drawing");
  }

  function commit(): void {
    if (state !== "drawing" || !session) return;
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
        options.onChange?.(overlay.getDocument());
      },
      onCancel: stop,
    });
  }

  // ── The one window key listener ──
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && state !== "idle") {
      // The overlay's own listener, in the capture phase: before the core's, and before the field's.
      event.preventDefault();
      event.stopPropagation();
      stop();
      return;
    }
    if (combo && state !== "commenting" && !event.repeat && matches(event, combo)) {
      event.preventDefault();
      event.stopPropagation();
      if (state === "idle") startDrawing();
      else stop();
      return;
    }
    if (event.key === "Enter" && state === "drawing") {
      const origin = event.composedPath()[0];
      if (origin instanceof win.HTMLElement && (origin.localName === "button" || origin.localName === "textarea")) return;
      event.preventDefault();
      commit();
    }
  };
  let listening = false;
  syncKeys = (): void => {
    const want = combo !== undefined || state !== "idle";
    if (want === listening) return;
    listening = want;
    if (want) win.addEventListener("keydown", onKey, true);
    else win.removeEventListener("keydown", onKey, true);
  };
  syncKeys();

  doc.documentElement.append(host);

  const overlay: NotesOverlay = {
    host,
    get state() {
      return state;
    },
    toggle: () => (state === "idle" ? startDrawing() : stop()),
    startDrawing,
    stopDrawing: stop,
    getDocument: () => ({
      ...document_,
      page: { ...document_.page, url: cleanPageUrl(win.location.href), title: doc.title, exportedAt: new Date().toISOString() },
      notes: [...notes],
    }),
    unmount() {
      if (current === overlay) current = undefined;
      win.removeEventListener("keydown", onKey, true);
      listening = false;
      closeSession();
      closeComment();
      layer.destroy();
      host.remove();
      state = "idle";
    },
  };
  current = overlay;
  return overlay;
}

/** Take the overlay off the page and remove everything it added. A no-op when nothing is mounted. */
export function unmount(): void {
  current?.unmount();
}
