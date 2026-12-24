/**
 * Add-ons: the one way something that is not in this package works with the notes (`overlay.use(addon)`). An add-on
 * gets an `AddonHost`: read the notes, hear what the person changed, put in changes from elsewhere, a few menu items,
 * one button in the dock, one panel above it, what it shows over the page and the message line. Nothing else of the overlay
 * is reachable, so the overlay can change without breaking an add-on, and it knows nothing of what an add-on does.
 *
 * The rules:
 * - **Data goes in, the overlay draws.** An add-on is given no element of the overlay. The content of its panel, and of its
 *   layer over the page, is its own element; the frame, Escape and the focus are the overlay's.
 * - **No add-on, no cost.** Without one, no listener is added, no notes are compared and nothing is kept.
 * - **An add-on is not trusted with the notes' shape.** What it puts in may come from another person's browser, so
 *   every note goes through `parseNotes`, like a file does; a note that does not read is left out.
 * - **A change from an add-on is not the person's.** It is saved, but it is no step of their undo history, and the
 *   add-on that made it does not hear of it again (the other add-ons do).
 * - **An add-on that throws does not break the notes.** The error goes to the console and the notes go on.
 */

import type { CursorDescriptor } from "@n-uf/doodl";
import { MAX_COMMENT_CHARS, changedBesideComment } from "./comment";
import type { IconName } from "./icons";
import { toMarks } from "./marks";
import { NOTES_FORMAT, NOTES_VERSION, parseNotes } from "./notes";
import type { Note, NoteShape } from "./notes";
import { marksExtent } from "./shape-geometry";
import { takeFragment } from "./share";

/** Notes that are new or changed, and the ids of notes that are gone. */
export interface NotesChange {
  put: readonly Note[];
  remove: readonly string[];
}

export interface AddonMenuItem {
  label: string;
  run(): void;
  icon?: IconName;
  /** A tooltip. */
  title?: string;
}

/** The add-on's button in the dock. */
export interface AddonButton {
  /** Its name for a screen reader, and its tooltip. */
  label: string;
  run(): void;
  icon?: IconName;
  /** Beside the icon. Left out where there is no room for both: in a bar that stands up, and in a narrow window. */
  text?: string;
  /** Small discs in place of the icon: a letter or two on a colour (the people in a session). */
  discs?: readonly { text: string; color: string }[];
  /** The add-on is doing something the person should know of: the button is tinted, and stays in the bar of a window up to 500 px wide (the others are in its menu there). */
  on?: boolean;
}

/** A panel above the dock. The overlay draws its frame and header; what is in it is the add-on's. */
export interface AddonPanelOptions {
  title: string;
  /** An element with `data-focus` in it takes the focus. A form is the way to act on Enter. */
  content: HTMLElement;
  /** Styles for the content, there while the panel is open. Begin each selector with the add-on's own class. */
  styles?: string;
  /** It was closed, by the person or because something else took its place. */
  onClose?(): void;
}

export interface AddonPanel {
  close(): void;
}

/**
 * What someone is doing with a mark at this moment: drawing it, or moving or resizing marks that are there. Nothing of it is
 * saved, and it is in no undo. Everything is said relative to an element of the page, so it is in the same place in a window
 * of another size.
 */
export interface PeerEphemeral {
  /** `transform`: marks of notes that are there (`noteIds`) are moved or resized. */
  kind: "draw" | "transform";
  /** The tool in hand: `freehand`, `rect`, `ellipse` or `select`, or one a later version has. */
  tool: string;
  /** `#rrggbb` */
  color: string;
  noteIds: string[];
  /** The element it is said relative to: a CSS selector that matches it alone, and the size it has (CSS px). */
  anchor: { selector: string; width: number; height: number };
  /** The marks as they are at this moment, in px from the element's top left corner. Empty while there is nothing to see. */
  shapes: NoteShape[];
  /** Where the pointer is, in the same px. */
  cursor?: { x: number; y: number };
  /** A name to show at the pointer. */
  label?: string;
}

/** The person's own gesture. It begins with `start` and ends with `commit` (the note follows, in `onNotes`) or `cancel`. */
export interface LocalEphemeral extends PeerEphemeral {
  phase: "start" | "move" | "commit" | "cancel";
}

/** What someone is typing in a note, before it is saved. */
export interface DraftComment {
  noteId: string;
  text: string;
  /** Who types. The overlay does not know the person's own name: an add-on adds it for the others. */
  author?: string;
  /** `#rrggbb`, of the one who types. */
  color?: string;
}

/** What the person has before them: to tell people whose windows differ, and to follow one another. */
export interface ViewportState {
  /** The window, in CSS px. */
  width: number;
  height: number;
  dpr: number;
  scrollX: number;
  scrollY: number;
  /** The element in the middle of the window, and how far down in it the middle is (0 to 1). None: there is only the page. */
  centre?: { selector: string; y: number };
  /** The sections, tabs and panels that can be opened (the first 100), and how each is. */
  disclosures: { selector: string; open: boolean }[];
  /** The ids of the notes that are inside something closed. */
  hidden: string[];
}

export interface AddonHost {
  /**
   * The payload of a link made for this add-on, `<page>#doodl-<name>=<payload>`, if the page was opened with one. It is
   * off the address already.
   */
  readonly linkPayload: string | undefined;
  /** The path whose notes are shown (a single-page app has many). */
  path(): string;
  /**
   * The person's own notes of that path, in order. (Copies, here and in the calls below: changing one changes nothing. All
   * are copied each time, so this is not for every move of the pointer.)
   */
  getNotes(): Note[];
  /**
   * Put in notes from elsewhere, and take out those that are gone. `change` is given the notes as they are and returns what
   * to put in (`put`: only the notes that changed) and which ids to take out (`remove`); with neither, nothing changes. It is
   * called once: now, or a little later. So make a changed note from the one it is given, not from a copy kept from before:
   * that would undo what the person did meanwhile.
   *
   * - **It waits while the person is pressing something,** as they may be dragging a mark, and goes in after the release.
   * - **Calls go in one after the other.** One made inside `change`, `onNotes` or `onPath` goes in after what is under way.
   *   When there are many, the page gets a break between them, and the person may change something then.
   * - **A later call is given what the first one put in.** What was refused (a note that cannot be drawn, or that the page
   *   has no room for) is as it was before: a new one is not there, a known one is unchanged.
   * - **A call that waits is dropped when the page goes to another path or is closed**, and `change` is not called: it was
   *   for the notes of the path before. Keep what must not be lost, and take it up in `onPath` or on the next visit.
   * - **`change` does not wait for anything itself:** one that returns a promise changes nothing. Get the data, then call.
   * - When much comes in, keep one call waiting and gather the changes for it: each one costs the page some work.
   *
   * **A note that is put in replaces the whole note with its id**, not only what differs: when two people change one note
   * at the same time, one its text and the other its place, the last one put in wins with both. (One that says the same as
   * the note that is there changes nothing.) A new id is added in the order of `createdAt`. Only what the person is typing
   * wins over it: a note they type in is not taken away, and what they typed and is not saved yet is saved over a new
   * comment. `onNotes` then tells the add-on of that note, as a change of the person's.
   */
  applyNotes(change: (notes: Note[]) => { put?: readonly unknown[]; remove?: readonly string[] } | undefined): void;
  /** The notes changed, by the person or by another add-on. */
  onNotes(listener: (change: NotesChange) => void): void;
  /** The page went to another path, whose notes are shown now. */
  onPath(listener: () => void): void;
  /** The add-on's items in the dock's menu (an empty list takes them away). */
  setMenu(items: readonly AddonMenuItem[]): void;
  /** The add-on's button in the dock, or none. */
  setButton(button: AddonButton | undefined): void;
  /** Open a panel above the dock. There is one at a time: it takes the place of another, and of the list of notes. */
  openPanel(options: AddonPanelOptions): AddonPanel;
  /**
   * Show an element over the page, below the overlay's own boxes and bars: in a layer as large as the window, where presses
   * go through to the page. Returns what takes it away (calling it again does nothing). Each call is a layer of its own.
   *
   * Give it an element of its own: one that is on the page is taken out of it. `styles` are there as long as the layer is,
   * and reach the whole overlay and other add-ons' layers, so begin each selector with the add-on's own class.
   *
   * A screen reader does not find the layer and nothing in it takes the focus, so let nothing a person needs be only there.
   */
  showOverPage(content: HTMLElement, styles?: string): () => void;
  /** Say something in the message line. */
  notify(message: string, kind?: "info" | "error"): void;
  /** Copy text to the clipboard. Resolves to whether it was copied. */
  copy(text: string): Promise<boolean>;

  // ── Working together, live ──
  /**
   * The person draws a mark, or moves or resizes marks: called as the gesture begins, with every move of the pointer (as often
   * as the browser tells of one, so pass on what a connection can take), and as it ends.
   */
  onEphemeral(listener: (entry: LocalEphemeral) => void): void;
  /**
   * Show what someone else is doing with a mark now, and their pointer with the tool in hand, in the place of what was shown for
   * `peerId` before. `null`: nothing any more. It is drawn over the page, and is no note. What comes from another person's
   * browser can be given as it is: one that does not read is taken for `null`.
   */
  setPeerEphemeral(peerId: string, entry: PeerEphemeral | null): void;
  /**
   * The pointer of a tool as a drawing: the inside of a 24 by 24 `<svg>` in a colour, and the pixel of it that points. The
   * overlay's own tools, and the core's, have one; for any other word it is Select's.
   */
  getCursorDescriptor(toolId: string): CursorDescriptor;
  /** The person types in the comment of a note: told ten times a second at most, with the text as it is in the field. `null`: they stopped. (The saved comment comes with `onNotes`, as ever.) */
  onDraftComment(listener: (draft: DraftComment | null) => void): void;
  /** Show what someone else is typing now: at the note's pin, and in its box where it is open. `null`: nothing any more. */
  setPeerDraftComment(peerId: string, draft: DraftComment | null): void;
  /** What the person has before them now. (It is looked up on the page: ask when something changed, not all the time.) */
  getViewportState(): ViewportState;
  /**
   * Open or close one `<details>`, or press one button that says it only does that (`aria-expanded`), or one tab, so that this
   * page is in the state another person's is. False, and nothing is done, for anything else: a link, a field, a button that
   * sends a form or opens a menu or a dialog, or a selector that does not match one element.
   */
  applySafeDisclosure(selector: string, open: boolean): boolean;
}

export interface NotesAddon {
  /** Lower-case letters, digits and dashes: it names the add-on's links (`#doodl-<name>=`). One add-on per name. */
  name: string;
  /** Called once. Returns what takes it off again (also run when the overlay is unmounted). */
  setup(host: AddonHost): (() => void) | void;
}

/** What the overlay gives the add-ons to work with. */
export interface AddonsDeps {
  win: Window;
  /** The link the page was opened with, if it was one for an add-on. */
  fragment?: { name: string; payload: string };
  notes(): readonly Note[];
  path(): string;
  /** Is a mark being moved or resized? */
  dragging(): boolean;
  /** Returns the notes that were to go and stayed, because the person is typing in them. */
  merge(change: NotesChange): readonly Note[];
  /** Tell the site of a merge, after the add-ons know of it. */
  tellSite(): void;
  setButtons(buttons: readonly (AddonButton & { name: string })[]): void;
  openPanel(options: AddonPanelOptions): AddonPanel;
  /** Returns what takes it away, and may be called again. */
  showOverPage(content: HTMLElement, styles?: string): () => void;
  notify(message: string, kind: "info" | "error"): void;
  copy(text: string): Promise<boolean>;
  /** (`key` names one person of one add-on.) */
  setPeerEphemeral(key: string, entry: PeerEphemeral | undefined): void;
  setPeerDraft(key: string, draft: (DraftComment & { author: string; color: string }) | undefined): void;
  cursor(toolId: string): CursorDescriptor;
  viewport(): ViewportState;
  disclose(selector: string, open: boolean): boolean;
}

export interface Addons {
  use(addon: NotesAddon): () => void;
  /** Does an add-on watch the person's gestures? (Without one they are not worked out.) */
  readonly watched: boolean;
  /** The person's gesture went on. */
  gesture(entry: LocalEphemeral): void;
  /** The person typed in a note, or stopped (no text). */
  typing(noteId: string, text: string | undefined): void;
  /** The notes may have changed: tell the add-ons what did. */
  changed(): void;
  /** The notes of another path are shown now. */
  pathChanged(): void;
  menu(): AddonMenuItem[];
  destroy(): void;
}

/** A note is refused over this many characters of JSON (a long pen stroke is a few thousand). The page has a limit of its own for all of them. */
export const MAX_ADDON_NOTE_CHARS = 100_000;

/** Can the layer draw these shapes? (`parseNotes` leaves a shape's own fields to the core, which takes them as they are.) */
function drawable(shapes: readonly NoteShape[]): boolean {
  const marks = toMarks(shapes);
  if (marks.length < shapes.length || marks.some(({ style }) => !Number.isFinite(style.strokeWidth ?? 0))) return false;
  // (What the layer does first with them: numbers that only overflow together are caught here.)
  const box = marksExtent(marks);
  return shapes.length === 0 || (box !== undefined && Object.values(box).every(Number.isFinite));
}

/** The most characters of a selector, of a name and of a text that come from another person's browser. */
const MAX_SELECTOR = 1000;
const MAX_LABEL = 40;
const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const NO_COLOR = "#687076";
/** (`"5" > 0` and `[5] > 0` too.) */
const isSize = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/** A gesture from another person's browser, or undefined when it does not read. */
export function readPeerEphemeral(raw: unknown): PeerEphemeral | undefined {
  try {
    const text = JSON.stringify(raw);
    if (text === undefined || text.length > MAX_ADDON_NOTE_CHARS) return undefined;
    const { kind, tool, color, noteIds, anchor, shapes, cursor, label } = JSON.parse(text) as Record<keyof PeerEphemeral, unknown>;
    const { selector, width, height } = anchor as Record<keyof PeerEphemeral["anchor"], unknown>;
    if (typeof selector !== "string" || selector === "" || selector.length > MAX_SELECTOR || !isSize(width) || !isSize(height)) return undefined;
    const sound = Array.isArray(shapes) && shapes.every((shape: NoteShape | null) => typeof shape?.id === "string" && typeof shape.style === "object" && shape.style !== null) && drawable(shapes);
    const { x, y } = (cursor ?? {}) as { x?: unknown; y?: unknown };
    const hasCursor = Number.isFinite(x) && Number.isFinite(y);
    if (!sound || (shapes.length === 0 && !hasCursor)) return undefined;
    return {
      kind: kind === "transform" ? "transform" : "draw",
      tool: typeof tool === "string" ? tool : "select",
      color: isColor(color) ? color : NO_COLOR,
      noteIds: Array.isArray(noteIds) ? noteIds.filter((id) => typeof id === "string") : [],
      anchor: { selector, width, height },
      shapes,
      ...(hasCursor ? { cursor: { x: x as number, y: y as number } } : {}),
      ...(typeof label === "string" ? { label: label.slice(0, MAX_LABEL) } : {}),
    };
  } catch {
    return undefined;
  }
}

/** What someone types, from another person's browser, or undefined when it does not read. */
export function readDraft(raw: unknown): (DraftComment & { author: string; color: string }) | undefined {
  /** A field of the thing itself, never one it inherits. */
  const own = (key: keyof DraftComment): unknown => (raw != null && Object.hasOwn(raw, key) ? (raw as DraftComment)[key] : undefined);
  const [noteId, text, author, color] = [own("noteId"), own("text"), own("author"), own("color")];
  if (typeof noteId !== "string" || typeof text !== "string") return undefined;
  const name = typeof author === "string" ? author.trim().slice(0, MAX_LABEL) : "";
  return { noteId, text: text.slice(0, MAX_COMMENT_CHARS), author: name || "Someone", color: isColor(color) ? color : NO_COLOR };
}

/** A note from elsewhere, read the way a file's notes are. Undefined when it is not one this version can show. */
export function readNote(raw: unknown): Note | undefined {
  try {
    const text = JSON.stringify(raw);
    if (text === undefined || text.length > MAX_ADDON_NOTE_CHARS) return undefined;
    const page = { url: "https://example.invalid/", exportedAt: "1970-01-01T00:00:00.000Z" };
    const [note] = parseNotes({ format: NOTES_FORMAT, version: NOTES_VERSION, page, notes: [JSON.parse(text)] }).notes;
    if (!note || !drawable(note.shapes)) return undefined;
    const { status: _status, ...rest } = note;
    return rest;
  } catch {
    return undefined;
  }
}

/** For an add-on, which may change what it gets. (As JSON, which is how notes are saved: a site may have put more on them.) */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The add-ons hear of what is typed this often (ms) at most. */
const DRAFT_MS = 100;

/** Changes go in for this long without a break. */
const MAX_TURN_MS = 30;

interface Entry {
  name: string;
  notes: ((change: NotesChange) => void)[];
  paths: (() => void)[];
  gestures: ((entry: LocalEphemeral) => void)[];
  drafts: ((draft: DraftComment | null) => void)[];
  menu: readonly AddonMenuItem[];
  button: AddonButton | undefined;
  /** What to undo when it is taken off: its open panel, and what it shows over the page. */
  made: Set<() => void>;
  off: (() => void) | undefined;
}

export function createAddons(deps: AddonsDeps): Addons {
  const { win } = deps;
  let { fragment } = deps;
  const entries = new Map<string, Entry>();
  /** The notes as the add-ons know them (notes are never changed in place, so the same object is the same note). */
  let known = new Map<string, Note>();
  const look = (): void => {
    known = new Map(deps.notes().map((note) => [note.id, note]));
  };
  /** Run an add-on's code. False when it threw (one that fails later, an async function, is caught too). */
  const safely = (name: string, run: () => unknown): boolean => {
    const failed = (error: unknown): void => console.error(`doodl-notes: the add-on "${name}" failed.`, error);
    try {
      const made = run();
      if (typeof (made as PromiseLike<unknown> | null | undefined)?.then === "function") void Promise.resolve(made).catch(failed);
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  };

  function changed(from?: Entry): void {
    if (entries.size === 0) return;
    const was = known;
    look();
    // (Another object can be the same note: the history makes new ones when it takes in what was typed.)
    const put = [...known.values()].filter((note) => {
      const old = was.get(note.id);
      return old !== note && !(old && JSON.stringify(old) === JSON.stringify(note));
    });
    const remove = [...was.keys()].filter((id) => !known.has(id));
    if (put.length === 0 && remove.length === 0) return;
    inTurn(() => {
      for (const entry of [...entries.values()]) {
        if (entry !== from) for (const tell of entry.notes) safely(entry.name, () => tell(copy({ put, remove })));
      }
    });
  }

  // ── What the person is doing at this moment ──
  function tellAll<T>(listeners: (entry: Entry) => readonly ((value: T) => void)[], value: T): void {
    inTurn(() => {
      for (const entry of [...entries.values()]) for (const tell of listeners(entry)) safely(entry.name, () => tell(copy(value)));
    });
  }
  /** What is typed now, `null` when that was ended, and what the add-ons know of it. */
  let draft: DraftComment | null = null;
  let toldDraft: DraftComment | null = null;
  /** The add-ons were told a moment ago. */
  let resting = false;
  function tellDraft(): void {
    if (draft === toldDraft) return;
    toldDraft = draft;
    tellAll((entry) => entry.drafts, draft);
    if (resting) return;
    resting = true;
    win.setTimeout(() => {
      resting = false;
      tellDraft();
    }, DRAFT_MS);
  }

  // ── Changes go in one after the other, and wait for the pointer to be up ──
  let pressed = false;
  /** What waits goes in once the work under way is done: a timer is set for it. */
  let due = false;
  /** A change is going in, or the add-ons are being told of something: what an add-on asks for meanwhile comes after it. */
  let busy = false;
  const waiting: (() => void)[] = [];
  /** Tell the add-ons. (What they ask for goes in later: the overlay is in the middle of what it tells of.) */
  function inTurn(run: () => void): void {
    if (busy) return run();
    busy = true;
    try {
      run();
    } finally {
      busy = false;
    }
    later();
  }
  function later(): void {
    if (due || waiting.length === 0) return;
    due = true;
    win.setTimeout(() => {
      due = false;
      next();
    }, 0);
  }
  function next(): void {
    const start = performance.now();
    while (waiting.length > 0 && !busy && !pressed && !due && !deps.dragging()) {
      // (Many changes, or two add-ons that go on answering each other, do not hold the page.)
      if (performance.now() - start > MAX_TURN_MS) return later();
      busy = true;
      waiting.shift()!();
      busy = false;
    }
  }
  // (The main button only: it is what drags a mark, and after a context menu the browser may never tell of a release.)
  const press = (event: Event): void => {
    if ((event as PointerEvent).button !== 0) return;
    pressed = true;
    win.addEventListener("pointermove", move, true);
  };
  // (A release outside the window, or in a frame of the page, may never be told: a pointer that moves with no button down is up.)
  const move = (event: Event): void => {
    if (!((event as PointerEvent).buttons & 1)) release();
  };
  const release = (): void => {
    pressed = false;
    win.removeEventListener("pointermove", move, true);
    // (After the release is handled: what the press changed is told to the add-ons first.)
    later();
  };
  // (The window lost the focus, or the browser took the pointer: no release may follow. But a mark that is still dragged
  // after that was handled is in the hand until the pointer says that it is not.)
  const lost = (): void => {
    win.setTimeout(() => {
      if (!deps.dragging()) release();
    }, 0);
  };
  const watchPointer = (on: boolean): void => {
    const set = on ? "addEventListener" : "removeEventListener";
    win[set]("pointerdown", press, true);
    win[set]("pointerup", release, true);
    for (const type of ["pointercancel", "blur"]) win[set](type, lost, true);
    if (!on) release();
  };

  const syncButtons = (): void =>
    deps.setButtons([...entries.values()].flatMap(({ name, button }) => (button ? [{ ...button, name, run: () => safely(name, button.run) }] : [])));

  function drop(entry: Entry): void {
    if (entries.get(entry.name) !== entry) return;
    entries.delete(entry.name);
    if (entry.off) safely(entry.name, entry.off);
    for (const undo of [...entry.made]) safely(entry.name, undo);
    syncButtons();
    if (entries.size === 0) watchPointer(false);
  }

  return {
    use(addon) {
      if (!/^[a-z][a-z0-9-]{0,30}$/.test(addon.name)) throw new Error(`doodl-notes: "${addon.name}" is not an add-on name (lower-case letters, digits and dashes).`);
      if (entries.has(addon.name)) {
        // (Whoever put the first one on takes it off.)
        console.warn(`doodl-notes: the add-on "${addon.name}" is on already.`);
        return () => undefined;
      }
      if (entries.size === 0) {
        look();
        watchPointer(true);
      }
      const entry: Entry = { name: addon.name, notes: [], paths: [], gestures: [], drafts: [], menu: [], button: undefined, made: new Set(), off: undefined };
      entries.set(entry.name, entry);
      /** After it is taken off, an add-on's late calls (an answer from the network) do nothing. */
      const on = (): boolean => entries.get(entry.name) === entry;
      // (The link is for the visit it opened, once: an add-on taken off and put on again does not open it a second time.)
      const payload = fragment?.name === addon.name ? fragment.payload : undefined;
      if (payload !== undefined) {
        fragment = undefined;
        takeFragment(win, `#doodl-${addon.name}=`);
      }
      /** What takes away what is shown for each person. (It goes with the add-on.) */
      const shown = new Map<string, () => void>();
      function show<T>(peerId: string, what: string, value: T | undefined, set: (key: string, value: T | undefined) => void): void {
        if (!on()) return;
        const key = JSON.stringify([entry.name, peerId]);
        const id = `${what} ${key}`;
        const away = shown.get(id);
        if (value === undefined) {
          if (!away) return;
          shown.delete(id);
          entry.made.delete(away);
          return away();
        }
        set(key, value);
        if (away) return;
        const undo = (): void => set(key, undefined);
        shown.set(id, undo);
        entry.made.add(undo);
      }
      const host: AddonHost = {
        linkPayload: payload,
        path: deps.path,
        getNotes: () => copy([...deps.notes()]),
        applyNotes(change) {
          const path = deps.path();
          const apply = (): void => {
            if (!on() || deps.path() !== path) return;
            const notes = deps.notes();
            const made: unknown = change(copy([...notes]));
            if (typeof (made as PromiseLike<unknown> | null | undefined)?.then === "function") {
              void Promise.resolve(made).catch(() => undefined);
              throw new Error("The function given to applyNotes returned a promise, so nothing was changed. Get the data first, then call applyNotes.");
            }
            const { put, remove } = (made ?? {}) as { put?: readonly unknown[] | null; remove?: readonly string[] | null };
            // (One note per id, the last one.)
            const read = new Map((put ?? []).flatMap((raw) => readNote(raw) ?? []).map((note) => [note.id, note]));
            // (The same note again is left out: it would take the person's last step with that note out of their Undo.)
            for (const old of notes) {
              const now = read.get(old.id);
              if (now && now.comment === old.comment && !changedBesideComment(readNote(old) ?? old, now)) read.delete(old.id);
            }
            const ids = (remove ?? []).filter((id) => known.has(id));
            if (read.size === 0 && ids.length === 0) return;
            const stayed = deps.merge({ put: [...read.values()], remove: ids });
            changed(entry);
            if (stayed.length > 0) for (const tell of entry.notes) safely(entry.name, () => tell(copy({ put: stayed, remove: [] })));
            deps.tellSite();
          };
          waiting.push(() => void safely(entry.name, apply));
          next();
        },
        onNotes: (listener) => void entry.notes.push(listener),
        onPath: (listener) => void entry.paths.push(listener),
        setMenu: (items) => void (entry.menu = items),
        setButton(button) {
          if (!on()) return;
          entry.button = button;
          syncButtons();
        },
        openPanel(options) {
          if (!on()) return { close() {} };
          const panel = deps.openPanel({
            ...options,
            onClose() {
              entry.made.delete(panel.close);
              if (options.onClose) safely(entry.name, options.onClose);
            },
          });
          entry.made.add(panel.close);
          return panel;
        },
        showOverPage(content, styles) {
          if (!on()) return () => undefined;
          const away = deps.showOverPage(content, styles);
          entry.made.add(away);
          return () => void (entry.made.delete(away) && away());
        },
        notify: (message, kind = "info") => void (on() && deps.notify(message, kind)),
        copy: deps.copy,
        onEphemeral: (listener) => void entry.gestures.push(listener),
        setPeerEphemeral: (peerId, given) => show(peerId, "gesture", given === null ? undefined : readPeerEphemeral(given), deps.setPeerEphemeral),
        getCursorDescriptor: deps.cursor,
        onDraftComment: (listener) => void entry.drafts.push(listener),
        setPeerDraftComment: (peerId, given) => show(peerId, "draft", given === null ? undefined : readDraft(given), deps.setPeerDraft),
        getViewportState: deps.viewport,
        applySafeDisclosure: (selector, open) => on() && deps.disclose(selector, open),
      };
      const ran = safely(entry.name, () => {
        const off: unknown = addon.setup(host);
        if (typeof off === "function") entry.off = off as () => void;
        return off;
      });
      // (What an add-on that failed halfway had set up goes with it, and it can be tried again.)
      if (!ran) drop(entry);
      return () => drop(entry);
    },
    get watched() {
      return [...entries.values()].some(({ gestures }) => gestures.length > 0);
    },
    gesture(entry) {
      tellAll((each) => each.gestures, entry);
    },
    typing(noteId, text) {
      if (![...entries.values()].some(({ drafts }) => drafts.length > 0)) return;
      if (text === undefined && draft?.noteId !== noteId) return;
      draft = text === undefined ? null : { noteId, text };
      // (The first letter and the end are told at once, and what comes in between by the clock.)
      if (!resting || draft === null) tellDraft();
    },
    changed: () => changed(),
    pathChanged() {
      if (entries.size === 0) return;
      look();
      inTurn(() => {
        for (const entry of [...entries.values()]) for (const tell of entry.paths) safely(entry.name, tell);
      });
    },
    menu: () =>
      [...entries.values()].flatMap((entry) => entry.menu.map((item) => ({ ...item, run: () => safely(entry.name, item.run) }))),
    destroy() {
      for (const entry of [...entries.values()]) drop(entry);
    },
  };
}
