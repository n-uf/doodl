/**
 * The note's text on the page (the dock's "Show note text"): each saved note's comment as frameless text in the note's
 * colour beside its mark, in the look of doodl's Text tool (16 px sans-serif, wrapped at 220 px; dashed bounds and
 * four square corner handles when it is selected). It is DOM text inside the note's element, not a shape of the core,
 * so it wraps, scales with its font and is read by a screen reader.
 *
 * - The layer owns it (`layer.ts` creates one `NoteLabels`): it syncs a note's text after the note changed, and
 *   places it when the note is placed (`place`, with the room to the end of the page). The text is shown for a saved
 *   note with a comment (blanks only is none) while the switch is on, never for a note being written (`skip`).
 * - A press on the person's own text selects it (it takes the press: the next mark does not start there, and nothing
 *   outside the text's own box is taken). A drag moves it, within 48 px of the mark's box and on screen (the pin's zone,
 *   `label-geometry.ts`); a drag of a corner handle scales the font from the opposite corner, as doodl's text resizes;
 *   a double click, or Enter on the focused text, edits the comment in place. A press anywhere else clears the
 *   selection. Each move, resize and edit is one step (`LabelHooks`).
 * - The edit is a borderless textarea in the text's own spot: Esc cancels, Ctrl/⌘+Enter or a click away saves (the
 *   overlay's key handling calls `cancel` and `commit`: it reads Esc first). Keys typed there are guarded like every
 *   field of the overlay (`guardKeys`), and the overlay counts it as a field (`LabelHooks.editing`).
 * - A shared (read-only) note's text is shown and takes no press.
 * - The text has a thin halo in the colour of the page behind it (`label-halo.ts`; `--halo` on the text, a
 *   `text-shadow` in `overlay-css.ts`), so it reads over the page's own text. It takes no room, and the edit field
 *   inherits it. A text is marked when it is placed or measured, and `halos` reads the page for all the marked ones
 *   together (every read, then every write: one layout, not one per text); `halos(true)` does every text again (the
 *   layer calls it when the page's theme changes).
 */

import { guardKeys, MAX_COMMENT_CHARS, swapText, typingTeller } from "./comment";
import { el } from "./dom";
import { draggable } from "./drag";
import { haloFor } from "./label-halo";
import { LABEL_FONT, defaultSpot, factorFor, keepIn, keepRoom, keepScale, onScreen, resizedFrom, wrapWidth, zone } from "./label-geometry";
import type { Size, Spot } from "./label-geometry";
import type { Note, NoteLabel } from "./notes";

/** What the layer asks of the overlay about the texts it draws. */
export interface LabelHooks {
  /** Is this note the person's own (a share link's are read-only): its text can be selected, moved, resized and edited. */
  own(id: string): boolean;
  /** May this note's text be pressed right now (not while its comment is edited elsewhere, or the import panel is open). */
  can(id: string): boolean;
  /** The text was moved or resized: its new place and size (`undefined`: back at the default). */
  set(id: string, label: NoteLabel | undefined, what: "move" | "resize"): void;
  /** The comment was edited in place (already trimmed). */
  edit(id: string, comment: string): void;
  /** A text is being edited (the overlay counts it as an open field), or the edit ended. */
  editing(on: boolean): void;
  /** The person types in a text: what is in the field at each key, and undefined when they stopped a while ago or left the field. */
  typing?(id: string, text: string | undefined): void;
}

/** What a text needs to know of its note's element. */
export interface LabelTarget {
  /** The note's element: the text is its child, positioned from its top-left, which is the mark's. */
  element: HTMLElement;
  /** The mark's canvas (its viewport rectangle says where the mark is). */
  canvas: HTMLElement;
  /** The note now. */
  note(): Note;
  /** The element the mark is anchored to (none while it is lost): the text's halo is the background behind it. */
  anchor(): Element | undefined;
  /** The mark's size as shown (px), and the factor from anchor px to the px shown. */
  mark(): { width: number; height: number; scale: number };
  /** Where the text can be seen, in viewport px: the window, narrowed to the visible box of the scroller the note sits in. */
  visible(): { left: number; top: number; right: number; bottom: number };
}

export interface NoteLabels {
  /** The notes whose text is shown: `on` says whether any is, `skip` the ids that never are (the note being written). */
  want(on: boolean, skip: ReadonlySet<string>): void;
  /** Make, update or take off a note's text, after the note changed (`number` is its badge's). */
  sync(target: LabelTarget, number: number): void;
  /** Put a note's text where it goes: `room` is the space from the mark's left edge to the end of the page (or window, or the scroller's visible box). `from` is where it may begin at the earliest (from the mark's left edge), if anywhere. Its halo is marked to be read (`halos`). */
  place(id: string, room: number, from?: number): void;
  /** Read the page behind the texts that were marked (all of them with `all`) and set their halos: after a batch of placements, and when the page's theme changed. */
  halos(all?: boolean): void;
  /** The note is gone: its text goes (an edit of it is dropped). */
  forget(id: string): void;
  /** Is a text being edited? */
  readonly editing: boolean;
  /** The note whose text is being edited, and whether the person typed in it. What they typed is never lost to a change from elsewhere. */
  readonly edited: { readonly id: string; readonly typed: boolean } | undefined;
  /** Save the edit (Ctrl/⌘+Enter, a click away). */
  commit(): void;
  /** Drop the edit (Esc). */
  cancel(): void;
  /** Clear the selection. */
  deselect(): void;
  /** The text of a note (for tests and for the layer's own use), or undefined. */
  element(id: string): HTMLElement | undefined;
  destroy(): void;
}

interface Label {
  id: string;
  target: LabelTarget;
  number: number;
  box: HTMLElement;
  text: HTMLElement;
  /** The size the box was last seen at (px; from a ResizeObserver, so zero until it is shown). */
  size: Size;
  /** The space to the end of the page, as of the last placement. */
  room: number;
  /** Where the box may begin at the earliest, as of the last placement (see `place`). */
  from?: number | undefined;
  /** Where the box's top-left is now, in the note's element's space. */
  at: Spot;
  /** The size factor shown (the person's resize is shown at once, before it is stored). */
  scale: number;
  /** The halo colour set on the box (`--halo`), or none yet. */
  halo?: string;
  /** A move or a resize in progress: a placement leaves the box as the pointer has it. */
  live: boolean;
  /** Dashed bounds and the four handles, while selected. */
  chrome?: HTMLElement[];
  drags: { destroy(): void }[];
}

/** The text that is being edited in place. */
interface Editing {
  label: Label;
  area: HTMLTextAreaElement;
  /** The person typed in it. */
  typed: boolean;
  closed: boolean;
  /** Put in a comment that came from elsewhere. */
  show(comment: string): void;
  typing: ReturnType<typeof typingTeller>;
}

const CORNERS = [
  { name: "nw", x: 0, y: 0 },
  { name: "ne", x: 1, y: 0 },
  { name: "se", x: 1, y: 1 },
  { name: "sw", x: 0, y: 1 },
] as const;

export function createNoteLabels(doc: Document, hooks: LabelHooks | undefined): NoteLabels {
  const win = doc.defaultView as Window & typeof globalThis;
  const labels = new Map<string, Label>();
  const byBox = new WeakMap<Element, Label>();
  let on = false;
  let skip: ReadonlySet<string> = new Set();
  let selected: Label | undefined;
  let editing: Editing | undefined;
  let watcher: ResizeObserver | undefined;
  /** The texts whose halo is to be read (see `halos`). */
  const stale = new Set<Label>();

  const mine = (label: Label): boolean => hooks?.own(label.id) === true;
  /** May the person act on this text now (select, move, resize, edit)? */
  const can = (label: Label): boolean => mine(label) && hooks?.can(label.id) === true;

  const measured = (entries: ResizeObserverEntry[]): void => {
    for (const entry of entries) {
      const label = byBox.get(entry.target);
      const { width, height } = entry.contentRect;
      // (A text that is not shown has no size: the last one stays.)
      if (!label || (!width && !height) || (label.size.width === width && label.size.height === height)) continue;
      label.size = { width, height };
      // The zone depends on the size: the text goes where it belongs now (and may be over other things).
      apply(label);
      stale.add(label);
    }
    halos();
  };

  /** The default place of the text, and the place it has with the person's offset, kept in the zone of the mark. */
  function spots(label: Label, scale = label.scale): { home: Spot; at: Spot } {
    const mark = label.target.mark();
    const home = defaultSpot(mark, scale, label.room);
    const stored = label.target.note().label;
    const off = { x: (stored?.dx ?? 0) * mark.scale, y: (stored?.dy ?? 0) * mark.scale };
    // (Kept in the zone, and from running past the end of the room: a text below a mark at the edge is lined up with it.)
    const inZone = keepIn({ x: home.x + off.x, y: home.y + off.y }, zone(mark, label.size));
    return { home, at: keepRoom(inZone, mark, label.size, label.room, label.from) };
  }
  function paint(label: Label, at: Spot): void {
    label.at = at;
    label.box.style.left = `${at.x}px`;
    label.box.style.top = `${at.y}px`;
  }
  function apply(label: Label): void {
    if (label.live) return;
    paint(label, spots(label).at);
  }
  /** The halo colours of the marked texts (or of all): the page behind each one's middle. All the reads first, then all the writes; never per frame. */
  function halos(all = false): void {
    if (all) for (const label of labels.values()) stale.add(label);
    if (stale.size === 0) return;
    const todo = [...stale];
    stale.clear();
    const colors = todo.map((label) => {
      const r = label.box.getBoundingClientRect();
      // (A text that is not shown has no box: it keeps its halo until it is.)
      if (!label.box.isConnected || (!r.width && !r.height)) return undefined;
      const host = (label.box.getRootNode() as ShadowRoot).host;
      return haloFor(doc, label.target.anchor(), { x: r.left + r.width / 2, y: r.top + r.height / 2 }, host);
    });
    todo.forEach((label, i) => {
      const color = colors[i];
      if (color !== undefined && color !== label.halo) label.box.style.setProperty("--halo", (label.halo = color));
    });
  }
  function setScale(label: Label, scale: number): void {
    label.scale = scale;
    label.box.style.fontSize = `${LABEL_FONT * scale}px`;
    // (Never wider than the window: a large text on a phone wraps sooner.)
    label.box.style.maxWidth = `min(${wrapWidth(scale)}px, 100vw - 16px)`;
    if (editing?.label === label) editing.area.style.width = `${wrapWidth(scale)}px`;
  }

  // ── The limits of a move: the zone, narrowed to the window ──
  function limits(label: Label): { x: [number, number]; y: [number, number] } {
    const mark = label.target.mark();
    const rect = label.target.canvas.getBoundingClientRect();
    const view = label.target.visible();
    const size = { width: label.box.offsetWidth, height: label.box.offsetHeight };
    const z = zone(mark, size);
    return { x: onScreen(z.x, rect.left, size.width, view.left, view.right), y: onScreen(z.y, rect.top, size.height, view.top, view.bottom) };
  }

  /** What to store for a text at `at` with the factor `scale`: the offset from the default place there, in anchor px. */
  function stored(label: Label, at: Spot, scale: number): NoteLabel | undefined {
    const mark = label.target.mark();
    const home = defaultSpot(mark, scale, label.room);
    const dx = Math.round((at.x - home.x) / mark.scale);
    const dy = Math.round((at.y - home.y) / mark.scale);
    return dx || dy || scale !== 1 ? { dx, dy, scale } : undefined;
  }

  function dragMove(label: Label): { destroy(): void } {
    let start: Spot = { x: 0, y: 0 };
    let now = start;
    let lim = limits(label);
    return draggable(label.box, {
      grab: (target) => editing?.label !== label && can(label) && !target.closest(".handle"),
      begin() {
        label.live = true;
        start = now = label.at;
        lim = limits(label);
      },
      move(dx, dy) {
        now = keepIn({ x: start.x + dx, y: start.y + dy }, lim);
        paint(label, now);
      },
      end() {
        label.live = false;
        hooks?.set(label.id, stored(label, now, label.scale), "move");
      },
      cancel() {
        label.live = false;
        paint(label, start);
      },
    });
  }

  function dragCorner(label: Label, handle: HTMLElement, corner: (typeof CORNERS)[number]): { destroy(): void } {
    let box: Spot & Size = { x: 0, y: 0, width: 0, height: 0 };
    let from = 1;
    let to = 1;
    let at: Spot = { x: 0, y: 0 };
    return draggable(handle, {
      grab: () => can(label),
      begin() {
        label.live = true;
        box = { ...label.at, width: label.box.offsetWidth, height: label.box.offsetHeight };
        from = to = label.scale;
        at = label.at;
      },
      move(dx, dy) {
        to = keepScale(from * factorFor(box, corner, dx, dy));
        // The corner opposite the handle stays where it is.
        at = resizedFrom(box, corner, to / from);
        setScale(label, to);
        paint(label, at);
      },
      end() {
        label.live = false;
        const mark = label.target.mark();
        // Kept in the zone at its new size.
        const size = { width: label.box.offsetWidth, height: label.box.offsetHeight };
        const kept = keepRoom(keepIn(at, zone(mark, size)), mark, size, label.room, label.from);
        paint(label, kept);
        hooks?.set(label.id, stored(label, kept, to), "resize");
      },
      cancel() {
        label.live = false;
        setScale(label, from);
        paint(label, box);
      },
    });
  }

  // ── Selection: dashed bounds and four square handles, as doodl's select tool draws them ──
  const away = (event: Event): void => {
    if (selected && !event.composedPath().includes(selected.box)) deselect();
  };
  function select(label: Label): void {
    if (selected === label || !can(label)) return;
    deselect();
    selected = label;
    label.box.classList.add("selected");
    const frame = el<HTMLElement>(doc, "i", { className: "frame" });
    const handles = CORNERS.map((corner) => {
      const handle = el<HTMLElement>(doc, "i", { className: "handle" });
      handle.dataset.corner = corner.name;
      label.drags.push(dragCorner(label, handle, corner));
      return handle;
    });
    // (The four handles' drags go with the chrome: `deselect` takes them off again.)
    label.chrome = [frame, ...handles];
    label.box.append(...label.chrome);
    win.addEventListener("mousedown", away, true);
  }
  function deselect(): void {
    const label = selected;
    if (!label) return;
    selected = undefined;
    win.removeEventListener("mousedown", away, true);
    label.box.classList.remove("selected");
    // The handles' drags are the ones after the text's own move.
    for (const drag of label.drags.splice(1)) drag.destroy();
    label.chrome?.forEach((part) => part.remove());
    label.chrome = undefined;
  }

  // ── The edit in place ──
  /** A press outside the text being edited: the edit is saved (a press whose mousedown is cancelled, as a pin's or a mark's, takes no focus from the field, so the blur would not come). */
  const pressAway = (event: Event): void => {
    if (editing && !event.composedPath().includes(editing.label.box)) finish(true, false);
  };
  /** Close the field and say nothing yet: the caller saves what was typed first, and then tells the overlay (`hooks.editing(false)`), which may swap the notes of a route change that waited. */
  function endEdit(): Editing | undefined {
    const open = editing;
    if (!open || open.closed) return undefined;
    open.closed = true;
    editing = undefined;
    win.removeEventListener("pointerdown", pressAway, true);
    open.area.remove();
    open.label.text.hidden = false;
    open.label.box.classList.remove("editing");
    return open;
  }
  /** End the edit: keep what was typed (`save`) or drop it, and give the focus back to the text (`refocus`: for a key, not for a press or a blur). */
  function finish(save: boolean, refocus: boolean): void {
    const open = endEdit();
    if (!open) return;
    const comment = open.label.target.note().comment.trim();
    if (save && open.typed) {
      const value = open.area.value.trim();
      if (value !== comment) hooks?.edit(open.label.id, value);
    } else if (comment === "") remove(open.label);
    open.typing.end();
    hooks?.editing(false);
    if (refocus && open.label.box.isConnected) open.label.box.focus({ preventScroll: true });
  }
  function startEdit(label: Label): void {
    if (editing || !can(label)) return;
    const comment = label.target.note().comment;
    const area = el<HTMLTextAreaElement>(doc, "textarea", { className: "label-edit", rows: 1, maxLength: MAX_COMMENT_CHARS, value: comment });
    area.setAttribute("aria-label", `Text of note ${label.number}`);
    area.dir = "auto";
    area.style.width = `${wrapWidth(label.scale)}px`;
    guardKeys(area);
    const grow = (): void => {
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
    };
    // A click away (or the focus going anywhere else) saves.
    area.addEventListener("blur", () => finish(true, false));
    const edit: Editing = {
      label,
      area,
      typed: false,
      closed: false,
      show(comment: string) {
        swapText(area, comment);
        grow();
      },
      typing: typingTeller(win, (text) => hooks?.typing?.(label.id, text)),
    };
    editing = edit;
    area.addEventListener("input", () => {
      edit.typed = true;
      grow();
      edit.typing.typed(area.value);
    });
    win.addEventListener("pointerdown", pressAway, true);
    label.box.classList.add("editing");
    label.text.hidden = true;
    label.box.prepend(area);
    hooks?.editing(true);
    area.focus({ preventScroll: true });
    area.setSelectionRange(area.value.length, area.value.length);
    grow();
  }
  // (The keys: the text takes the focus back, so the keyboard stays where it was.)
  const commit = (): void => finish(true, true);
  const cancel = (): void => finish(false, true);

  function make(target: LabelTarget): Label {
    const note = target.note();
    const text = el<HTMLElement>(doc, "span", { className: "label-text" });
    text.dir = "auto";
    const box = el<HTMLElement>(doc, "div", { className: "label" }, text);
    const label: Label = { id: note.id, target, number: 0, box, text, size: { width: 0, height: 0 }, room: Infinity, at: { x: 0, y: 0 }, scale: 1, live: false, drags: [] };
    labels.set(label.id, label);
    byBox.set(box, label);
    box.dataset.noteId = note.id;
    target.element.append(box);
    watcher ??= new win.ResizeObserver(measured);
    watcher.observe(box);
    // A press on the text selects it (it is the text's: nothing else sees it).
    box.addEventListener("pointerdown", (event) => {
      if (event.button === 0 && event.isPrimary && editing?.label !== label) select(label);
    });
    box.addEventListener("dblclick", () => startEdit(label));
    box.addEventListener("keydown", (event) => {
      if (event.target !== box || event.isComposing) return;
      if (event.key === "Enter" && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
        startEdit(label);
      } else if (event.key === "Escape" && selected === label) deselect();
    });
    label.drags.push(dragMove(label));
    return label;
  }

  function remove(label: Label): void {
    if (editing?.label === label) {
      // The note is gone (or its text is not shown): the edit goes with it.
      endEdit();
      // (Told after the caller is done with its notes: the notice may carry out a route change that waited, which swaps them.)
      queueMicrotask(() => hooks?.editing(false));
    }
    if (selected === label) deselect();
    for (const drag of label.drags.splice(0)) drag.destroy();
    watcher?.unobserve(label.box);
    label.box.remove();
    labels.delete(label.id);
    stale.delete(label);
  }

  return {
    want(next, skipped) {
      on = next;
      skip = skipped;
    },
    sync(target, number) {
      const note = target.note();
      let label = labels.get(note.id);
      const open = editing && editing.label === label ? editing : undefined;
      // (Changed elsewhere while it is edited here: what was typed stays, and is saved over it. A text nobody typed in shows the new one.)
      const wanted = on && !skip.has(note.id) && (note.comment.trim() !== "" || open?.typed === true);
      if (!wanted) {
        if (label) remove(label);
        return;
      }
      label ??= make(target);
      label.target = target;
      label.number = number;
      const own = mine(label);
      label.box.toggleAttribute("data-own", own);
      if (own) {
        label.box.tabIndex = 0;
        label.box.setAttribute("role", "button");
        // The name has the comment (a name replaces the content for a screen reader); Enter edits it.
        label.box.setAttribute("aria-label", `Note ${number} text: ${note.comment}`);
        label.box.setAttribute("aria-keyshortcuts", "Enter");
      } else {
        label.box.removeAttribute("tabindex");
        label.box.removeAttribute("role");
        label.box.removeAttribute("aria-label");
        label.box.removeAttribute("aria-keyshortcuts");
      }
      if (label.text.textContent !== note.comment) {
        label.text.textContent = note.comment;
        if (open && !open.typed) open.show(note.comment);
      }
      if (!label.live) setScale(label, note.label?.scale ?? 1);
    },
    place(id, room, from) {
      const label = labels.get(id);
      if (!label) return;
      label.room = room;
      label.from = from;
      apply(label);
      // (The text is laid out again: the page behind it may have changed. The layer reads it after the batch.)
      stale.add(label);
    },
    halos,
    forget(id) {
      const label = labels.get(id);
      if (label) remove(label);
    },
    get editing() {
      return editing !== undefined && !editing.closed;
    },
    get edited() {
      return editing && { id: editing.label.id, typed: editing.typed };
    },
    commit,
    cancel,
    deselect,
    element: (id) => labels.get(id)?.box,
    destroy() {
      // (Nobody is told: the overlay is going.)
      endEdit();
      for (const label of [...labels.values()]) remove(label);
      watcher?.disconnect();
      watcher = undefined;
    },
  };
}
