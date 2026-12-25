/**
 * Committed notes on the page.
 *
 * Each note is drawn once into its own small canvas (its marks' box times the
 * device pixel ratio and the note's scale) with the core's `schema.render`, and
 * placed in document coordinates, so scrolling costs nothing. There is no
 * document of the core, no animation loop and no document-tall canvas.
 *
 * Placement modes (stored on the note, chosen when it was made, see `scroll.ts`):
 * - `document`: as above;
 * - `scroller`: the anchor sits in an `overflow: auto/scroll` element. The note stays in document coordinates (so
 *   the page's own scrolling still costs nothing) and is placed again when that scroller scrolls (a passive
 *   `scroll` listener on it, at most once a frame, only while a note lives in it), clipped to the scroller's
 *   visible box;
 * - `fixed`: the anchor has a fixed or sticky ancestor. The note is `position: fixed`, in viewport px, and is
 *   placed again on the scroll of the scrollers around the anchor, and of the page too when the ancestor is sticky.
 *
 * A highlight (`kind: "highlight"`) has no marks: its canvas fills the rectangles of the quote's range (one path, so
 * rectangles that overlap do not darken), read again on every placement.
 *
 * A note is placed by resolving its target again (`resolveTargets`, one pass
 * for all notes) and projecting its shapes from anchor px onto the anchor's
 * current top-left, scaled by the anchor's current width. Placement runs only
 * on reflow: a `ResizeObserver` on the anchors and on the root element, a
 * `MutationObserver` on the page, and the window's `resize`, each folded into
 * at most one pass a frame. A batch of `style`-only mutations (which a page may
 * animate every frame) starts no frame: one trailing 250 ms check compares the
 * anchors' document positions with the last placement and places only if one
 * moved. With no notes there are no observers and no listeners.
 *
 * A drawing with a second target (`Note.endTarget`, one that reaches over several blocks) is stretched between the two: its
 * top left corner keeps to the first block, its bottom right corner to the last (`spanBox`), and its strokes stay as wide as
 * they are. While the last one is not found it is placed by the first alone, as any other.
 *
 * A note on something that is hidden in the page's current state (a closed section, a slide that is not its turn, see
 * `visibility.ts`) is `hidden`: it is not drawn, as its marks would lie over what is shown there now. The nearest thing around
 * it that can be seen has a small button instead, "2 notes inside", which opens what HTML can open (`reveal`) and goes to
 * the first of them. What hides and shows without changing the page's size (a fade, a wrapper that shrinks) is looked at
 * again when a transition ends, in the same trailing check as the `style` changes.
 *
 * With "Show note text" on, a note's comment is shown beside its mark as text of the note's own (`note-label.ts`),
 * a child of the note's element, so it is placed with the note and follows it for free. It is above the draw canvas,
 * so a press on it is its own, and it takes no press outside its box.
 *
 * What a note shows beside its marks (a small tag):
 * - `moved`: "page changed here" (the anchor is where it was, its content is not);
 * - a viewport on the other side of 640 px from the recorded one: "drawn at 1440 px".
 *
 * A note whose anchor is not found is `lost`, and is not dropped: it is drawn dashed where it was recorded
 * (its position in the document, scaled by the window width over the recorded width), and reported to the
 * overlay (`onLost`) for its list. A note that has never been found gets a grace period: anchors that
 * only exist after the page's scripts ran (hydration) are looked for again every 250 ms for about 2 s
 * before the note counts as lost. (After that, a node change finds it by itself.)
 */

import { resolveTargets } from "./anchor";
import { fitCanvas } from "./canvas";
import { openAround } from "./disclosure";
import { attrs, el } from "./dom";
import { clampTo, draggable, viewportSize } from "./drag";
import { schema, stretchMarks, toMarks } from "./marks";
import type { Mark } from "./marks";
import { pageThemeKey, themeTransitions } from "./label-halo";
import { createNoteLabels } from "./note-label";
import type { LabelHooks, LabelTarget, NoteLabels } from "./note-label";
import type { Note, NotePin } from "./notes";
import { colorOf, inkOn } from "./palette";
import { anchorScale, anchorToViewport, crossesBreakpoint, spanBox } from "./project";
import { pinOf, resolvable } from "./scroll";
import type { Pin } from "./scroll";
import type { Point } from "./project";
import { marksExtent, placeShape, shapesBox } from "./shape-geometry";
import { smallScreen } from "./ui";
import type { PeerDraft, Span } from "./ui";
import { clipsOf, isClosedDetails, isHidden, visibleAround } from "./visibility";
import type { Edges } from "./visibility";

/** How long a note that was never found waits for its anchor before it counts as lost, and how often it looks. */
const GRACE_MS = 2000;
const RETRY_MS = 250;

/** The dash of a lost note's marks (8 on, 6 off). */
const LOST_DASH = [8, 6];

/** How long after a `style`-only mutation batch the anchors' positions are compared. */
const SOFT_CHECK_MS = 250;

/** The events that end what fades and folds on the page, or slides by (a carousel that a script scrolls). */
const ENDINGS = ["transitionend", "animationend", "scrollend"] as const;

/** How long after a change of the page's theme (an attribute of <html> or <body>, the system's dark mode) the texts' halos are read again. */
const THEME_MS = 100;

/** How long the pulse that says where a note is lasts; how long without a `scroll` event ends a scroll, and the longest a scroll is waited for. */
const FLASH_MS = 400;
const SCROLL_QUIET_MS = 150;
const SCROLL_GIVE_UP_MS = 2000;

/** A pin can be dragged this far from its mark's box on every side (px), as long as it stays on screen (its radius from the edge). */
const PIN_ZONE = 48;
const PIN_RADIUS = 9;
/** A pin dropped this close to its default corner (displayed px) snaps back there: its offset is removed. */
const PIN_SNAP = 8;
/** A pin with no offset of its own sits this far (px) out from the corner of a mark in hand, clear of its top-left handle (see `.placed` in the style sheet). */
const PIN_SIT_OUT = -12;
/**
 * A highlight's pin and tag sit this far (px) up while the tag is shown: on top of the words, not on them. (They reach 2 px
 * into the line's box, the empty room over its letters, so that the line above is covered less.)
 */
const PIN_LIFT = -7;
/** On a small screen a tag is kept this far (px) from the edge of what can be seen, and a pin's centre this far. */
const EDGE = 2;
const PIN_ROOM = PIN_RADIUS + EDGE;
/** Where the tag begins, from the pin's centre. */
const TAG_LEFT = 14;
/** How far above or below its usual place the tag goes, clear of the pin. */
const TAG_STEP = 20;
/** How far (px) from a pin's centre a finger may land on each side: 40 px in all, less towards another pin that is near. */
const TAP_REACH = 20;
/** The "2 notes inside" button: this far (px) in from the right end of what it is on, half over its top edge. */
const INSIDE_INSET = 8;
const INSIDE_HEIGHT = 20;
/** On a small screen a note picked in the list is brought this far (px) below what covers the window's top, unless it is in view with this much room below it, for its box. */
const SPAN_MARGIN = 14;
const BOX_ROOM = 130;

/** What the layer asks of the overlay about the pins it draws. */
export interface PinHooks {
  /** Is this note the person's own (shared, read-only notes are not): its pin shows a grab cursor. */
  own(id: string): boolean;
  /** May the pin of this note be dragged right now (at rest and while notes are added, with any tool). */
  can(id: string): boolean;
  /** The pin was dropped: its new offset from the default place, in anchor px (`undefined`: back at the default). */
  set(id: string, pin: NotePin | undefined): void;
}

/** An element's box in document px, to a tenth of a pixel. */
function rectKey(rect: DOMRect, sx: number, sy: number): string {
  return [rect.left + sx, rect.top + sy, rect.width, rect.height].map((n) => n.toFixed(1)).join();
}

/** What the page as it is does to a note: not found, found with other content, or on something that is hidden now. */
export type NoteState = "lost" | "moved" | "hidden";

/** The button for the notes that are inside something closed. */
interface Rollup {
  /** What it is on, which can be seen. */
  host: Element;
  button: HTMLButtonElement;
  ids: string[];
  pin: Pin;
}

interface Entry {
  note: Note;
  element: HTMLElement;
  canvas: HTMLCanvasElement;
  badge: HTMLElement;
  /** "page changed here", "drawn at 1440 px", or nothing. */
  tag: HTMLElement;
  /** The note's shapes as the core draws them, in anchor px. */
  marks: readonly Mark[];
  /** The marks' box in anchor px, with room for the stroke, as they were made. */
  extent: { x: number; y: number; width: number; height: number };
  /** The box of what is drawn: `extent`, of a stretched drawing the box as it is stretched, and of a highlight the range's (at 0, 0). */
  bounds: { x: number; y: number; width: number; height: number };
  /** A drawing between two targets, stretched to where they are: its marks, and the box they were stretched to. */
  stretched?: { marks: readonly Mark[]; box: { x: number; y: number; width: number; height: number } } | undefined;
  /** What it is on is hidden in the page's current state: a way to look again, and what was seen. */
  look?: (() => boolean) | undefined;
  hidden?: boolean;
  /** The element was moved by this much for a drag under way (see `shift`). */
  shifted?: Point | undefined;
  /** What others type in the note now. */
  draft?: HTMLElement | undefined;
  /** A highlight's rectangles, relative to its box. */
  rects?: [number, number, number, number][];
  /** What holds the note in place, with how to find where its anchor is now (see `follow`). Not set for `document`. */
  pin?: Pin;
  /** What the note is on: its anchor element, or a highlight's range. Where it is now says where the note goes. */
  subject?: Element | Range;
  /** The element the note is anchored to as of the last placement (a highlight's too), or none while it is lost: the text's halo is the background behind it. */
  anchor?: Element;
  /** When the note was first shown (see the grace period); minus infinity once its anchor was found. */
  born: number;
  /** What the canvas was last drawn at, so it is redrawn only when this changes. */
  drawn?: { scale: number; dpr: number; lost: boolean; note: Note; marks: readonly Mark[] };
  /** The note's number in the list (its badge's), as of the last `setNotes`. */
  number: number;
  /** What the note's text is told of the note (see `note-label.ts`). */
  target: LabelTarget;
  /** What can be seen of the note's space, counted from the mark's top-left (see `put`): left, top, right, bottom. */
  seen: [number, number, number, number];
  /** Where the badge is shown, from its default corner (px; see `seatOf`). */
  seat: Point;
  /** The badge is being dragged: a placement leaves it where the pointer has it. */
  dragging?: boolean;
  /** The badge's drag: taking the note away (or the layer) cancels a drag in progress. */
  drag?: { destroy(): void };
}

export interface NotesLayer {
  /** Show exactly these notes (new ones are drawn, gone ones removed), then place them. */
  setNotes(notes: readonly Note[]): void;
  /** The badge of a note (the number you click to open it), or undefined when the note is not shown. */
  badge(id: string): HTMLElement | undefined;
  /**
   * Bring the note's place into view: a note that is fully on screen is left where it is; otherwise the page (and the
   * scrollers around the note) scroll so that it is centred, at once or `smooth`ly. Resolves once the scroll has
   * finished (`scrollend`, or no scroll event for a moment, for a browser without it) and the notes that follow a
   * scroller are in place: the note's box can open then. False when the note is not shown (or the layer went).
   *
   * A note on something hidden: the sections around it that HTML itself can open are opened first (`openAround`). When it is
   * still hidden then (a widget of the page's own), what is around it is brought into view, and `hidden` says so.
   */
  reveal(id: string, options?: { smooth?: boolean }): Promise<boolean>;
  /** Is what the note is on hidden in the page's current state? */
  hidden(id: string): boolean;
  /** What others are typing now, by note: shown at the note's pin. The notes that are not in it show nothing. */
  setDrafts(drafts: ReadonlyMap<string, PeerDraft>): void;
  /** The marks of these notes are drawn faint: someone else has them in hand, and what they do is shown over the page. */
  fade(ids: ReadonlySet<string>): void;
  /** A short pulse of the note's outline (about 400 ms), to say where it is. Nothing with reduced motion. */
  flash(id: string): void;
  /** Place the notes again on the next frame. */
  refresh(): void;
  /** Place the notes now, if a placement is waiting for the next frame (a note was just replaced: its pin and marks are where they go). */
  settle(): void;
  /**
   * The marks of a note as they are on the screen now, in viewport px (scaled and moved as drawn, in the note's colour),
   * or undefined for a note that is not shown (a highlight has none). It places the notes first if a placement waits. (Where the
   * page has them: a `shift` for a drag under way is not in it.)
   */
  marks(id: string): Mark[] | undefined;
  /** The box of a note's mark and its pin now, in viewport px (a box beside the note goes outside it, not on it), or of the button that stands for a hidden note; undefined when it has none. */
  box(id: string): { x: number; y: number; width: number; height: number } | undefined;
  /**
   * The notes whose marks are not drawn here (a draw session shows them, in hand: frame and handles); the badges stay, above the
   * session's canvas, and sit a little way out from the mark's corner, clear of its top-left handle. `hand`: the notes whose
   * pin sits out so (the ones with a frame and handles; all of `ids` by default): with ⌘ held the pins stay where they are
   * until a mark is pressed.
   */
  hideMarks(ids: ReadonlySet<string>, hand?: ReadonlySet<string>): void;
  /**
   * What the pins are for now: `rest` (they open a note and, for the person's own, are dragged), `adding` (notes are being
   * added: a pin is not dragged, and shows the pointer), `select` (adding with Select: the pins are above the draw canvas,
   * so the press that opens a note's box is the pin's, and sit a little way out from the mark's corner, clear of its
   * top-left handle), `highlight` (adding with Highlight: the page has the presses, and a pin opens its note).
   */
  setMode(mode: "rest" | "adding" | "select" | "highlight"): void;
  /** Move a note's whole element by (dx, dy) screen px, for a mark being dragged (the pin goes with it); `undefined` puts it back. */
  shift(id: string, by: { x: number; y: number } | undefined): void;
  /**
   * Show the notes' comments as text beside their marks (`on`), except for the notes in `skip` (the one being written).
   * A note with no comment has none. Also the way a changed `skip` is told.
   */
  setLabels(on: boolean, skip: ReadonlySet<string>): void;
  /** The notes' texts: whether one is edited, and the ways to end that edit and to clear the selection (the overlay's keys and presses use them). */
  readonly labels: NoteLabels;
  destroy(): void;
}

export function createNotesLayer(
  root: ShadowRoot,
  host: HTMLElement,
  /** Called after every placement with the notes that are not as they were: "lost" (not on the page), "moved" (the content there changed) or "hidden" (inside something that is closed now). */
  onLost: (states: ReadonlyMap<string, NoteState>) => void = () => {},
  /** Called when a note's badge is clicked (or pressed with the keyboard). */
  onOpen: (id: string) => void = () => {},
  /** The pins can be dragged (without it they cannot). */
  pins?: PinHooks,
  /** What the notes' texts ask of the overlay (without it they are not moved or edited). */
  texts?: LabelHooks,
  /** The part of the window's height a note is brought to: all of it or, on a small screen, what the bars and the list leave free. */
  span: () => Span = () => [0, viewportSize().height],
  /** The "2 notes inside" button was pressed (`ids`: the notes inside, in the order of their numbers). */
  onInside: (ids: readonly string[]) => void = ([id]) => onOpen(id!),
): NotesLayer {
  const container = el<HTMLElement>("div", { className: "notes" });
  root.append(container);

  const labels = createNoteLabels(texts);
  const entries = new Map<string, Entry>();
  /** The buttons for the notes that are inside something closed, by what they are on. */
  const rollups = new Map<Element, Rollup>();
  let frame = 0;
  let destroyed = false;
  let resizeObserver: ResizeObserver | undefined;
  let mutationObserver: MutationObserver | undefined;
  /** The attributes of <html> and <body>, and the system's dark mode: the page's theme (see `retheme`). */
  let themeObserver: MutationObserver | undefined;
  let themeQuery: MediaQueryList | undefined;
  let themeTimer: number | undefined;
  /** `pageThemeKey` as of the last time the halos were read (a placement, or a look at the theme). */
  let themeKey = "";
  /** An attribute other than `style` of <html> or <body> changed (or a transition got in the way): the next look reads the halos whatever the key says. */
  let themeForce = false;
  let watching = false;
  const observed = new Set<Element>();
  /** Each anchor's box in the document, as of the last placement (see `softCheck`). */
  const placed = new Map<Element, string>();
  let softTimer: number | undefined;
  let retryTimer: number | undefined;
  /** Where the host sits in the document, as of the last placement. */
  let originX = 0;
  let originY = 0;
  /** The page's own scroll size, and whether the screen is a small one, as of the last placement. */
  let pageSize = { width: 0, height: 0 };
  let small = false;
  /** What has a `scroll` listener of ours: the scrollers that hold a pinned note, and the window for a sticky one. */
  let followed = new Set<EventTarget>();
  let followFrame = 0;

  const schedule = (): void => {
    if (frame || destroyed) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      place();
    });
  };

  const placeNow = (): void => {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    place();
  };

  /**
   * The page's theme may have changed (an attribute of <html> or <body>, the system's dark mode). A change starts one
   * timer (a throttle: more changes while it runs start none, so a page that writes the root's `style` every frame
   * costs one look per `THEME_MS`), and the look is cheap: `rethemed`. A change of any attribute but `style` (a
   * `data-theme`, a `class`) sets `themeForce`: it may recolour what the key does not see (an app wrapper under a
   * transparent root and body), so the halos are read again whatever the key says.
   */
  const retheme = (): void => {
    if (themeTimer !== undefined || destroyed || !watching) return;
    themeTimer = window.setTimeout(rethemed, THEME_MS);
  };
  /**
   * The look at the page's theme: the halos are read again if an attribute other than `style` changed (`themeForce`),
   * else only if what they depend on at the top of the page changed (`pageThemeKey`: the root's and the body's
   * background and colour scheme, the meta tag, the system's preference) since the last time they were read: a batch
   * of nothing but `style` writes (a CSS variable every frame) costs the key and no more. A background that is in a
   * transition shows a colour on the way: the look waits for it to end, and takes it again.
   */
  function rethemed(): void {
    themeTimer = undefined;
    if (destroyed || !watching) return;
    const running = themeTransitions();
    if (running.length > 0) {
      void Promise.allSettled(running.map((animation) => animation.finished)).then(retheme);
      return;
    }
    const key = pageThemeKey();
    if (!themeForce && key === themeKey) return;
    themeForce = false;
    themeKey = key;
    labels.halos(true);
  }

  const startWatching = (): void => {
    if (watching) return;
    watching = true;
    resizeObserver = new window.ResizeObserver(schedule);
    const mutations = new window.MutationObserver((records) => {
      // A batch of nothing but `style` changes may be an animation (a carousel, a marquee) that changes the
      // style every frame: it never starts a frame. It starts one trailing check instead (see `softCheck`).
      if (records.every((record) => record.type === "attributes" && record.attributeName === "style")) return lookSoon();
      schedule();
    });
    mutationObserver = mutations;
    mutations.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden", "open", "src"],
    });
    // The page's theme: an attribute of <html> or <body> (`data-theme`, a `style` that sets the colours, a class) and the
    // system's dark mode. The texts' halos are read again, once, a little after the last change (no subtree, so it
    // costs nothing while the page works inside its body).
    themeObserver = new window.MutationObserver((records) => {
      if (records.some((record) => record.attributeName !== "style")) themeForce = true;
      retheme();
    });
    for (const root of [document.documentElement, document.body]) if (root) themeObserver.observe(root, { attributes: true });
    themeQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
    themeQuery?.addEventListener?.("change", retheme);
    // The root's size changes when content above an anchor changes (a lazy image loads, a banner opens).
    resizeObserver.observe(document.documentElement);
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("load", schedule);
    // (What fades or folds is there, or gone, when it has ended.)
    for (const type of ENDINGS) document.addEventListener(type, lookSoon, { capture: true, passive: true });
    void document.fonts?.ready.then(schedule);
  };

  /** Look at the anchors a little later (`softCheck`), however many changes come until then. */
  function lookSoon(): void {
    if (softTimer === undefined && !destroyed) softTimer = window.setTimeout(softCheck, SOFT_CHECK_MS);
  }

  /**
   * After a batch of `style`-only mutations, or the end of a transition: at most once every 250 ms, compare where the anchors
   * are in the document, and whether they can be seen, with what it was when the notes were last placed, and place again only if
   * something changed. Lost notes are left out (a style change cannot create a missing element). An animated page costs a few
   * rect reads four times a second, and no animation frame.
   */
  function softCheck(): void {
    softTimer = undefined;
    if (destroyed || !watching) return;
    for (const { look, hidden } of entries.values()) if (look && look() !== hidden) return schedule();
    const sx = window.scrollX;
    const sy = window.scrollY;
    for (const [element, last] of placed) {
      if (!element.isConnected || rectKey(element.getBoundingClientRect(), sx, sy) !== last) {
        schedule();
        return;
      }
    }
  }

  const stopWatching = (): void => {
    if (!watching) return;
    watching = false;
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    themeObserver?.disconnect();
    themeQuery?.removeEventListener?.("change", retheme);
    themeQuery = undefined;
    if (themeTimer !== undefined) window.clearTimeout(themeTimer);
    themeTimer = undefined;
    if (softTimer !== undefined) window.clearTimeout(softTimer);
    softTimer = undefined;
    window.clearTimeout(retryTimer);
    retryTimer = undefined;
    observed.clear();
    placed.clear();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("load", schedule);
    for (const type of ENDINGS) document.removeEventListener(type, lookSoon, true);
    for (const host of rollups.keys()) dropRollup(host);
    syncFollowed(); // (there are no notes: it lets go of every scroller)
  };

  // ── Pinned notes (`scroller`, `fixed`): placed again when what holds them scrolls ──
  const onScroll = (): void => {
    if (!followFrame) followFrame = window.requestAnimationFrame(follow);
  };

  /** The note's space is the document (px from its top-left) or, for `fixed`, the viewport: the offset between them. */
  const offset = (entry: Entry): [number, number] => (entry.note.mode === "fixed" ? [0, 0] : [window.scrollX, window.scrollY]);

  /** Where a note's top-left goes for an anchor rectangle (client px), in the space of the note's mode. */
  function spot(entry: Entry, rect: DOMRect, scale: number): { x: number; y: number } {
    const [dx, dy] = offset(entry);
    return anchorToViewport(entry.bounds, { x: rect.left + dx, y: rect.top + dy, width: rect.width }, scale);
  }

  // ── Bringing a note into view ──
  /** Is the note's mark fully on screen, and inside the scroller that holds it? */
  function inView(entry: Entry): boolean {
    const r = entry.canvas.getBoundingClientRect();
    if (entry.element.hidden || (!r.width && !r.height)) return false;
    const [top, bottom] = span();
    if (r.left < 0 || r.top < top || r.right > viewportSize().width || r.bottom > bottom - (small ? BOX_ROOM : 0)) return false;
    // (A pixel of rounding is not a mark that is cut off.)
    const { seen } = entry;
    return seen[0] < 1 && seen[1] < 1 && r.width < seen[2] + 1 && r.height < seen[3] + 1;
  }

  /**
   * Resolves when the scrolling that was just started has ended: on `scrollend` (from the page or from any scroller),
   * or, for a browser without it, when no `scroll` event came for a moment. Never waits more than a couple of seconds.
   */
  function scrollSettled(): Promise<void> {
    return new Promise((resolve) => {
      let timer: number | undefined;
      const wait = (ms: number): void => {
        window.clearTimeout(timer);
        timer = window.setTimeout(done, ms);
      };
      const onScroll = (): void => wait(SCROLL_QUIET_MS);
      // (A little after `scrollend`: another scroller may still be on its way.)
      const onEnd = (): void => wait(40);
      const cap = window.setTimeout(done, SCROLL_GIVE_UP_MS);
      function done(): void {
        window.clearTimeout(timer);
        window.clearTimeout(cap);
        window.removeEventListener("scroll", onScroll, true);
        window.removeEventListener("scrollend", onEnd, true);
        resolve();
      }
      window.addEventListener("scroll", onScroll, { capture: true, passive: true });
      window.addEventListener("scrollend", onEnd, true);
      // (A scroll that never starts, because the note was nearly there: no waiting for long.)
      wait(SCROLL_QUIET_MS + 100);
    });
  }

  /** The box of a note's mark and its pin now, in viewport px; undefined while it has no size (not placed, hidden). */
  function markBox(entry: Entry): { left: number; top: number; right: number; bottom: number } | undefined {
    if (entry.element.hidden) return undefined;
    const mark = entry.canvas.getBoundingClientRect();
    if (!mark.width && !mark.height) return undefined;
    const pin = entry.badge.getBoundingClientRect();
    return { left: Math.min(mark.left, pin.left), top: Math.min(mark.top, pin.top), right: Math.max(mark.right, pin.right), bottom: Math.max(mark.bottom, pin.bottom) };
  }

  /**
   * How far to scroll so that the span [a, b] sits in the window [lo, hi]: centred, or with its start a margin from the
   * window's start when it is too long to fit (the pin is at its start). With `onlyIfOut`, nothing when it is inside already.
   */
  function scrollDelta(a: number, b: number, lo: number, hi: number, onlyIfOut = false): number {
    if (onlyIfOut && a >= lo && b <= hi) return 0;
    const margin = 24;
    return b - a > hi - lo - 2 * margin ? a - lo - margin : (a + b) / 2 - (lo + hi) / 2;
  }

  /** Scroll the scrollers around the note, then the page, so the note's mark (and pin) is centred. False when there is nothing to centre on. */
  function centreMark(entry: Entry, behavior: ScrollBehavior): boolean {
    follow();
    if (!markBox(entry)) return false;
    for (const holder of entry.pin?.scrollers ?? []) {
      const box = markBox(entry);
      if (!box) break;
      const h = holder.getBoundingClientRect();
      const [left, top] = [h.left + holder.clientLeft, h.top + holder.clientTop];
      holder.scrollBy({
        left: scrollDelta(box.left, box.right, left, left + holder.clientWidth, true),
        top: scrollDelta(box.top, box.bottom, top, top + holder.clientHeight, true),
        behavior: "instant",
      });
      follow();
    }
    // A note in a fixed element does not move with the page.
    if (entry.note.mode === "fixed" && !entry.pin?.sticky) return true;
    const box = markBox(entry);
    if (!box) return true;
    const [top, bottom] = span();
    // (Where there is little room the mark goes to the top of it, and its box has the rest below.)
    window.scrollBy({ left: scrollDelta(box.left, box.right, 0, viewportSize().width, true), top: small ? box.top - top - SPAN_MARGIN : scrollDelta(box.top, box.bottom, top, bottom), behavior });
    return true;
  }

  // ── The badge, the pin the person may have dragged: shown `offset` px (displayed) from where it sits by default ──
  /** A note's pin offset in displayed px, kept inside the zone around the mark (its box grown by `PIN_ZONE`): a file's value may be anything. */
  function pinOffset(entry: Entry, scale: number): { x: number; y: number } {
    const { pin } = entry.note;
    if (!pin) return { x: 0, y: 0 };
    return {
      x: clampTo(pin.dx * scale, -PIN_ZONE, entry.bounds.width * scale + PIN_ZONE),
      y: clampTo(pin.dy * scale, -PIN_ZONE, entry.bounds.height * scale + PIN_ZONE),
    };
  }
  /** The badge, and the tag that sits beside it, moved by (x, y) from their default place (the tag by (dx, dy) more). */
  function paintPin(entry: Entry, x: number, y: number, dx = 0, dy = 0): void {
    entry.badge.style.translate = `${x}px ${y}px`;
    entry.tag.style.translate = `${x + dx}px ${y + dy}px`;
    if (entry.draft) entry.draft.style.translate = entry.tag.style.translate;
    // A pin with an offset of its own (or being dragged) sits where it was put; only the default one sits out from the handle.
    entry.badge.classList.toggle("placed", entry.dragging || entry.note.pin !== undefined);
  }
  /** Where a pin with no offset is shown, from its default corner: out from the handle of a mark in hand, else on the corner. */
  function homeOf(entry: Entry): { x: number; y: number } {
    // (On a small screen it stays on the corner, so that it is not cut off: the style sheet says so too.)
    const out = !small && (entry.element.classList.contains("hand") || container.classList.contains("select"));
    return out ? { x: PIN_SIT_OUT, y: PIN_SIT_OUT } : { x: 0, y: 0 };
  }

  /**
   * Where the badge goes, from its default corner: the note's own offset (`pinned`), or its resting place, which is the corner,
   * and on top of a highlight's words while the tag is shown. On a small screen it is whole in sight, if any of the mark is.
   */
  function seatOf(entry: Entry, pinned = entry.note.pin !== undefined): Point {
    const scale = entry.drawn?.scale ?? 1;
    const { x, y } = pinned ? pinOffset(entry, scale) : { x: 0, y: entry.rects && !entry.tag.hidden ? PIN_LIFT : 0 };
    if (!small) return { x, y };
    const { seen, bounds } = entry;
    // (No further than just past the mark's own box: a mark that is out of sight takes its pin along.)
    const keep = (n: number, from: number, to: number, size: number): number => clampTo(n, Math.min(from, size) + PIN_ROOM, Math.max(to, 0) - PIN_ROOM);
    return { x: keep(x, seen[0], seen[2], bounds.width * scale), y: keep(y, seen[1], seen[3], bounds.height * scale) };
  }

  /** Put the badges and the tags where they go now: after a placement, and on a small screen after a scroll of what holds a note. */
  function seatPins(): void {
    const shown = [...entries.values()].filter((entry) => !entry.element.hidden && !entry.dragging);
    for (const entry of shown) {
      const { x, y } = (entry.seat = seatOf(entry));
      const { seen } = entry;
      // On a small screen the tag is at the badge's right, or at its left where that is cut off, or above it where both
      // are (below it, where there is no room above).
      const width = entry.tag.offsetWidth;
      // (A mark that is out of sight takes its tag along, too.)
      const [lo, hi] = [seen[0] + EDGE - x, Math.max(seen[2], 0) - EDGE - width - x];
      const left = small && TAG_LEFT > hi ? clampTo(-TAG_LEFT - width, lo, hi) : TAG_LEFT;
      paintPin(entry, x, y, left - TAG_LEFT, left < 0 && left + width > -PIN_RADIUS ? (y - PIN_RADIUS - TAG_STEP < seen[1] ? TAG_STEP : -TAG_STEP) : 0);
    }
    // The note's text: right of the mark if there is room to its right (to the end of the page, of the window for a fixed
    // note, of the box of the scroller the note sits in: it is clipped to that), else below it.
    // (On a small screen a mark may begin left of the page: its text is still whole.)
    for (const { note, seen } of shown) labels.place(note.id, seen[2], small ? seen[0] + EDGE : undefined);
    if (!small) return;
    // By touch a badge takes a tap this far from its centre, and no further than halfway to another one, so that no two areas overlap.
    // (`--tap` is counted from the inside of its 1 px border. All as they are in the window now, whatever each is placed in.)
    const rects = shown.map(({ badge }) => badge.getBoundingClientRect());
    rects.forEach((a, index) => {
      let reach = TAP_REACH;
      for (const b of rects) if (a !== b) reach = Math.min(reach, Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / 2);
      shown[index]!.badge.style.setProperty("--tap", `${PIN_RADIUS - 1 - Math.max(PIN_RADIUS, reach)}px`);
    });
  }

  /** Make the badge draggable (see `PinHooks`): within the zone around the mark, on screen; a press that moves under 4 px is a click. */
  function dragPin(entry: Entry): void {
    if (!pins) return;
    let start = { x: 0, y: 0 };
    let now = start;
    let zone = { x: [0, 0], y: [0, 0] } as { x: [number, number]; y: [number, number] };
    entry.drag = draggable(entry.badge, {
      grab: () => pins.can(entry.note.id),
      begin() {
        entry.dragging = true;
        // (Where the pin is shown now: the default one sits out from the handle, and goes on from there with no jump.)
        const sat = entry.note.pin ? { x: 0, y: 0 } : homeOf(entry);
        start = now = { x: entry.seat.x + sat.x, y: entry.seat.y + sat.y };
        paintPin(entry, start.x, start.y);
        const mark = entry.canvas.getBoundingClientRect();
        const { width, height } = viewportSize();
        // The pin's centre is at the mark's top-left when it has not been moved: the limits are for how far from there.
        const limit = (low: number, high: number, at: number, size: number): [number, number] => {
          const [lo, hi] = [Math.max(low, PIN_RADIUS - at), Math.min(high, size - PIN_RADIUS - at)];
          // A mark scrolled out of the window leaves no room on screen inside the zone: the zone alone holds then.
          return lo <= hi ? [lo, hi] : [low, high];
        };
        zone = {
          x: limit(-PIN_ZONE, mark.width + PIN_ZONE, mark.left, width),
          y: limit(-PIN_ZONE, mark.height + PIN_ZONE, mark.top, height),
        };
      },
      move(dx, dy) {
        now = { x: clampTo(start.x + dx, ...zone.x), y: clampTo(start.y + dy, ...zone.y) };
        paintPin(entry, now.x, now.y);
      },
      end() {
        const scale = entry.drawn?.scale ?? 1;
        // Dropped close to its default place (where it sits with no offset), the pin goes back there (no offset is kept).
        const [rest, out] = [seatOf(entry, false), homeOf(entry)];
        const home = Math.hypot(now.x - rest.x - out.x, now.y - rest.y - out.y) <= PIN_SNAP;
        const [dx, dy] = home ? [0, 0] : [Math.round(now.x / scale), Math.round(now.y / scale)];
        entry.dragging = false;
        pins.set(entry.note.id, dx || dy ? { dx, dy } : undefined);
        // (A drop that changes nothing, or snaps to where the pin already was, leaves no placement to put it right.)
        seatPins();
      },
      cancel() {
        entry.dragging = false;
        seatPins();
      },
    });
  }

  /**
   * Put an element of the layer at (x, y), clipped to the innermost scroller's visible box if what it is for sits in one.
   * Returns what can be seen of its space, counted from its own top-left: left, top, right, bottom.
   */
  function putAt({ style }: HTMLElement, fixed: boolean, pin: Pin | undefined, x: number, y: number): [number, number, number, number] {
    const [ox, oy] = fixed ? [0, 0] : [originX, originY];
    style.left = `${x - ox}px`;
    style.top = `${y - oy}px`;
    // The innermost scroller's visible box (inside its borders and scrollbars), in the note's space, as `clip` wants
    // it: top, right, bottom, left, counted from the note's own top-left. (`clip` is the old way, and the shorter.)
    // (What is in sight is that, inside the page or, for `fixed`, the window.)
    const all = fixed ? viewportSize() : pageSize;
    const s = pin?.scrollers[0];
    if (!s) {
      style.clip = "";
      return [-x, -y, all.width - x, all.height - y];
    }
    const [dx, dy] = fixed ? [0, 0] : [window.scrollX, window.scrollY];
    const r = s.getBoundingClientRect();
    const [l, t] = [r.left + s.clientLeft + dx - x, r.top + s.clientTop + dy - y];
    const [right, bottom] = [l + s.clientWidth, t + s.clientHeight];
    style.clip = `rect(${t}px ${right}px ${bottom}px ${l}px)`;
    return [Math.max(l, -x), Math.max(t, -y), Math.min(right, all.width - x), Math.min(bottom, all.height - y)];
  }
  /** Put a note's box at (x, y). */
  function put(entry: Entry, x: number, y: number): void {
    entry.seen = putAt(entry.element, entry.note.mode === "fixed", entry.pin, x, y);
  }

  // ── Notes inside something closed: one button on the nearest thing that can be seen ──
  function dropRollup(host: Element): void {
    rollups.get(host)?.button.remove();
    rollups.delete(host);
  }
  /** At the top right corner of what it is on, half over its edge, and inside the page. */
  function placeRollup({ host, button, pin }: Rollup): void {
    const fixed = pin.mode === "fixed";
    const [dx, dy] = fixed ? [0, 0] : [window.scrollX, window.scrollY];
    const rect = host.getBoundingClientRect();
    const right = Math.min(rect.right + dx, fixed ? viewportSize().width : pageSize.width) - INSIDE_INSET;
    putAt(button, fixed, pin, Math.max(EDGE, right - button.offsetWidth), Math.max(EDGE, rect.top + dy - INSIDE_HEIGHT / 2));
  }
  /** Show a button on each of these, for the notes it has, and on nothing else. */
  function syncRollups(inside: ReadonlyMap<Element, readonly Entry[]>): void {
    for (const host of rollups.keys()) if (!inside.has(host)) dropRollup(host);
    for (const [host, list] of inside) {
      let rollup = rollups.get(host);
      if (!rollup) {
        const button = el<HTMLButtonElement>("button", { type: "button", className: "inside", onclick: () => onInside(rollups.get(host)?.ids ?? []) });
        rollups.set(host, (rollup = { host, button, ids: [], pin: pinOf(host) }));
        container.append(button);
      }
      rollup.pin = pinOf(host);
      rollup.ids = list.map(({ note }) => note.id);
      const { button } = rollup;
      const words = list.length === 1 ? "1 note inside" : `${list.length} notes inside`;
      if (button.textContent !== words) button.textContent = words;
      const numbers = list.map(({ number }) => number).join(", ");
      button.title = `Show ${list.length === 1 ? "note" : "notes"} ${numbers}`;
      attrs(button, { "aria-label": `${words}: ${numbers}. Show` });
      button.classList.toggle("fix", rollup.pin.mode === "fixed");
      placeRollup(rollup);
    }
  }
  /** What stands for a note that is inside something closed. */
  const rollupOf = (id: string): Rollup | undefined => [...rollups.values()].find(({ ids }) => ids.includes(id));

  /** A scroller (or the page) that holds a pinned note scrolled: move those notes, without resolving anything. */
  function follow(): void {
    followFrame = 0;
    for (const entry of entries.values()) {
      if (!entry.pin) continue;
      // (A pinned note has been placed: it has a subject, and was drawn.)
      const at = spot(entry, entry.subject!.getBoundingClientRect(), entry.drawn!.scale);
      put(entry, at.x, at.y);
    }
    for (const rollup of rollups.values()) if (rollup.pin.mode !== "document") placeRollup(rollup);
    if (small) seatPins();
  }

  /** Listen to the scrollers of the pinned notes that are placed, and to nothing else. */
  function syncFollowed(): void {
    const want = new Set<EventTarget>();
    for (const { pin } of [...entries.values(), ...rollups.values()]) {
      pin?.scrollers.forEach((scroller) => want.add(scroller));
      // The page's own scroll matters to a note on a sticky element only (it moves until it sticks).
      if (pin?.sticky) want.add(window);
    }
    for (const target of followed) if (!want.has(target)) target.removeEventListener("scroll", onScroll);
    // Adding a listener that is already there does nothing.
    (followed = want).forEach((target) => target.addEventListener("scroll", onScroll, { passive: true }));
  }

  function draw(entry: Entry, scale: number, lost = false): void {
    const dpr = window.devicePixelRatio || 1;
    const last = entry.drawn;
    const marks = entry.stretched?.marks ?? entry.marks;
    // A highlight's rectangles can change with the page's layout: it is drawn again at every placement. A note that
    // was replaced (its colour or marks changed) is drawn again too, and one that is stretched to another size.
    if (!entry.rects && last && last.scale === scale && last.dpr === dpr && last.lost === lost && last.note === entry.note && last.marks === marks) return;
    const ctx = fitCanvas(entry.canvas, entry.bounds, scale, dpr);
    if (!ctx) return;
    if (entry.rects) {
      // One path, filled once: rectangles that overlap (nested inline boxes) do not darken.
      ctx.fillStyle = colorOf(entry.note); // yellow unless the note has a colour
      ctx.globalAlpha = 0.4; // translucent, so the text shows through
      ctx.beginPath();
      for (const rect of entry.rects) ctx.rect(...rect);
      ctx.fill();
    } else {
      // A note with a colour draws its marks in it, so a file whose strokes differ stays in step with the badge (the
      // overlay writes both together); a note without one is drawn as stored. A lost note is dashed.
      const { color } = entry.note;
      schema.render(
        ctx,
        color || lost ? marks.map((s) => ({ ...s, style: { ...s.style, ...(color ? { stroke: color } : {}), ...(lost ? { strokeDash: LOST_DASH } : {}) } })) : marks,
        { scale, dpr },
      );
    }
    entry.drawn = { scale, dpr, lost, note: entry.note, marks };
  }

  /** The part of a drawing that was over its anchor when it was made, where that is now (client px). Undefined: all of it was beside the anchor. */
  function partOnAnchor({ note, extent }: Entry, rect: DOMRect, scale: number): Edges | undefined {
    const { width, height } = note.target.box;
    const [left, top] = [Math.max(0, extent.x), Math.max(0, extent.y)];
    const [right, bottom] = [Math.min(width, extent.x + extent.width), Math.min(height, extent.y + extent.height)];
    if (right <= left || bottom <= top) return undefined;
    return { left: rect.left + left * scale, top: rect.top + top * scale, right: rect.left + right * scale, bottom: rect.top + bottom * scale };
  }
  /**
   * Is what the note is on hidden in the page's current state (see `visibility.ts`)? Of a drawing the part it was on counts, and
   * not the whole anchor, which can be a long text that is folded away but for its first lines. In a layout of another width
   * that part may be somewhere else in the anchor, so there both have to be out of sight.
   */
  function outOfSight(entry: Entry, element: Element, subject: Element | Range): boolean {
    const rect = subject.getBoundingClientRect();
    if (!rect.width || !rect.height) return true;
    if (subject !== element) return isHidden(element, [rect]);
    const recorded = entry.note.target.box.width;
    const part = partOnAnchor(entry, rect, anchorScale(rect.width, recorded)) ?? rect;
    const steady = Math.abs(rect.width - recorded) < Math.max(1, recorded * 0.02);
    // (The section itself is the anchor, and is closed: what was in it is below what is left of it.)
    if (steady && isClosedDetails(element) && part.top >= rect.bottom - 1) return true;
    return isHidden(element, steady ? [part] : [part, rect], steady);
  }
  /**
   * Stretch a drawing that has two targets to where its two blocks are now. False: it is placed by the first alone (there is no
   * second, it was not found, or the blocks have changed their order).
   */
  function stretch(entry: Entry, start: DOMRect, end: Element | undefined): boolean {
    const { note, marks } = entry;
    const from = note.endTarget && end ? shapesBox(marks) : null;
    if (!from || !end || !note.endTarget) return false;
    // (The last block is inside something closed: the drawing ends with what is left of that.)
    const closed = !end.getBoundingClientRect().height || isHidden(end);
    const shown = closed ? visibleAround(end) : end;
    if (!shown) return false;
    const box = spanBox(from, { was: note.target.box, now: start }, { was: note.endTarget.box, now: shown.getBoundingClientRect(), closed });
    if (!box) return false;
    const last = entry.stretched?.box;
    const same = (a: typeof box): boolean => Math.abs(a.x - box.x) + Math.abs(a.y - box.y) + Math.abs(a.width - box.width) + Math.abs(a.height - box.height) < 0.1;
    if (!last || !same(last)) {
      const stretched = same(from) ? marks : stretchMarks(marks, from, box);
      entry.stretched = { marks: stretched, box };
      entry.bounds = marksExtent(stretched) ?? entry.extent;
    }
    return true;
  }
  /** The drawing as it was made, not stretched. */
  function unstretch(entry: Entry): void {
    if (!entry.stretched) return;
    entry.stretched = undefined;
    entry.bounds = entry.extent;
  }

  function place(): void {
    if (destroyed) return;
    const list = [...entries.values()];
    if (list.length === 0) return;

    // Clip the notes' width to the page's own scroll width, measured without them: a note
    // scaled up past the right edge after a reflow must not add a scrollbar. Only the width:
    // the container's height stays 0 (see overlay-css.ts), so the notes add no scroll height
    // of their own and no stale height can outlive a page that got shorter.
    container.hidden = true;
    const pageWidth = document.documentElement.scrollWidth;
    const pageHeight = document.documentElement.scrollHeight;
    container.style.width = `${pageWidth}px`;
    container.hidden = false;
    pageSize = { width: pageWidth, height: pageHeight };
    small = smallScreen();

    // Read everything first, then write.
    const highlights = list.map((entry) => entry.note.kind === "highlight");
    // (The second targets of drawings are looked up in the same pass, after the first ones.)
    const spanning = list.filter((entry) => entry.note.endTarget);
    const resolved = resolveTargets(
      [...list.map((entry) => resolvable(entry.note)), ...spanning.map(({ note }) => resolvable({ mode: note.mode, target: note.endTarget! }))],
      { ignore: host, reach: list.map((entry) => entry.extent), ranges: highlights },
    );
    const endOf = (entry: Entry): Element | undefined => {
      const at = spanning.indexOf(entry);
      const end = at < 0 ? undefined : resolved[list.length + at];
      return end && end.status !== "lost" ? end.element : undefined;
    };
    /** The notes that are inside something closed, by what stands for them. */
    const inside = new Map<Element, Entry[]>();
    const sx = window.scrollX;
    const sy = window.scrollY;
    // Where the host sits in the document, so placement holds even if <html> is positioned.
    const hostRect = host.getBoundingClientRect();
    originX = hostRect.left + sx;
    originY = hostRect.top + sy;

    const nowObserved = new Set<Element>();
    const states = new Map<string, NoteState>();
    const now = Date.now();
    let waiting = false;
    placed.clear();
    /** Place the notes again when this element changes its size or its place. */
    const watch = (element: Element): void => {
      nowObserved.add(element);
      // Zero-size anchors too: the rectangle comparison of `softCheck` sees one that gets a size.
      placed.set(element, rectKey(element.getBoundingClientRect(), sx, sy));
    };
    /** Show a note with its top-left anchor (document px, or viewport px for `fixed`) and scale, and its tag. */
    const show = (entry: Entry, x: number, y: number, scale: number, lost: boolean, moved: boolean): void => {
      const { note } = entry;
      const tag = [
        moved ? "page changed here" : "",
        crossesBreakpoint(note.viewport.width, window.innerWidth) ? `drawn at ${note.viewport.width} px` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      entry.tag.textContent = tag;
      entry.tag.hidden = !tag;
      entry.element.classList.toggle("lost", lost);
      entry.element.hidden = false;
      draw(entry, scale, lost);
      put(entry, x, y);
    };
    list.forEach((entry, index) => {
      const result = resolved[index];
      const { note } = entry;
      const highlight = highlights[index];
      // A drawing resolved by its text has a range too: only a highlight is drawn from one.
      const range = highlight && result && result.status !== "lost" ? result.range : undefined;
      entry.pin = undefined;
      entry.look = undefined;
      entry.hidden = false;
      entry.anchor = result && result.status !== "lost" ? result.element : undefined;
      if (!result || result.status === "lost" || (highlight && !range)) {
        unstretch(entry);
        if (now - entry.born < GRACE_MS) {
          entry.element.hidden = true;
          waiting = true;
          return;
        }
        // Lost: drawn dashed where it was recorded, scaled by the window width over the recorded one, and kept inside
        // the page (so it adds no scroll size). Nothing else to compare: only a node, class or attribute change can
        // bring a missing element back, and those schedule a placement by themselves.
        // (A highlight has no marks to dash: it loses its rectangles, and only its badge shows where its anchor was.)
        states.set(note.id, "lost");
        if (highlight) entry.rects = undefined;
        const s = window.innerWidth / note.viewport.width;
        const { box } = note.target;
        const { bounds } = entry;
        // (A `fixed` note was recorded in viewport px: the same arithmetic puts it back inside the page.)
        show(
          entry,
          Math.max(0, Math.min((box.x + bounds.x) * s, pageWidth - bounds.width * s)),
          Math.max(0, Math.min((box.y + bounds.y) * s, pageHeight - bounds.height * s)),
          s,
          true,
          false,
        );
        return;
      }
      entry.born = -Infinity;
      const { element } = result;
      const subject = range ?? element;
      const rect = subject.getBoundingClientRect();
      watch(element);
      // (A wrapper that folds away what is in it does not change the anchor's own box.)
      for (const clip of clipsOf(element)) nowObserved.add(clip.element);
      entry.look = () => outOfSight(entry, element, subject);
      if (entry.look()) {
        entry.hidden = true;
        entry.element.hidden = true;
        states.set(note.id, "hidden");
        const stands = visibleAround(element);
        // (Not for something as large as the window, a page behind a dialog say: "inside" would tell nothing. The list has the note.)
        const box = stands?.getBoundingClientRect();
        if (stands && box && box.width * box.height < window.innerWidth * window.innerHeight) {
          watch(stands);
          inside.set(stands, [...(inside.get(stands) ?? []), entry]);
        }
        return;
      }
      let scale = 1;
      if (range) {
        entry.bounds.width = rect.width;
        entry.bounds.height = rect.height;
        entry.rects = [...range.getClientRects()].map((r): [number, number, number, number] => [r.left - rect.left, r.top - rect.top, r.width, r.height]);
      } else {
        const end = endOf(entry);
        if (end) watch(end);
        if (!stretch(entry, rect, end)) {
          unstretch(entry);
          scale = anchorScale(rect.width, note.target.box.width);
        }
      }
      entry.subject = subject;
      // A highlight's anchor may be the panel itself (a selection across its paragraphs): it counts as in it.
      if (note.mode !== "document") entry.pin = pinOf(result.element, highlight);
      const at = spot(entry, rect, scale);
      if (result.status === "moved") states.set(note.id, "moved");
      show(entry, at.x, at.y, scale, false, result.status === "moved");
    });
    syncRollups(inside);
    seatPins();
    // The texts' halos, read together now that every text is placed: one layout for all of them. Not while the root or
    // the body fades between two backgrounds: the colour read would be one on the way. The look at the theme, which is
    // already waiting for the end of the transition (or is asked to now), reads them then.
    if (themeTransitions().length > 0) {
      themeForce = true;
      retheme();
    } else {
      labels.halos();
      themeKey = pageThemeKey();
    }
    syncFollowed();

    onLost(states);
    if (waiting && retryTimer === undefined) {
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        place();
      }, RETRY_MS);
    }

    if (resizeObserver) {
      for (const element of observed) {
        if (!nowObserved.has(element) && element !== document.documentElement) resizeObserver.unobserve(element);
      }
      for (const element of nowObserved) if (!observed.has(element)) resizeObserver.observe(element);
      observed.clear();
      for (const element of nowObserved) observed.add(element);
    }
  }

  return {
    setNotes(notes) {
      const keep = new Set(notes.map((note) => note.id));
      for (const [id, entry] of entries) {
        if (!keep.has(id)) {
          entry.drag?.destroy();
          labels.forget(id);
          entry.element.remove();
          entries.delete(id);
        }
      }
      notes.forEach((note, index) => {
        let entry = entries.get(note.id);
        if (!entry) {
          // A highlight has no marks: its box is the range's, set at every placement.
          const marks = note.kind === "highlight" ? [] : toMarks(note.shapes);
          const extent = note.kind === "highlight" ? { x: 0, y: 0, width: 0, height: 0 } : marksExtent(marks);
          if (!extent) return;
          const canvas = el<HTMLCanvasElement>("canvas", { className: note.kind });
          const badge = el<HTMLButtonElement>("button", { type: "button", className: "badge", onclick: () => onOpen(note.id) });
          const tag = el<HTMLElement>("span", { className: "tag", hidden: true });
          const element = el<HTMLElement>("div", { className: note.mode === "fixed" ? "note fix" : "note", hidden: true }, canvas, badge, tag);
          element.dataset.noteId = note.id;
          container.append(element);
          const made: Entry = {
            note,
            element,
            canvas,
            badge,
            tag,
            born: Date.now(),
            marks,
            extent,
            bounds: { ...extent },
            number: index + 1,
            seen: [0, 0, 0, 0],
            seat: { x: 0, y: 0 },
            target: {
              element,
              canvas,
              note: () => made.note,
              anchor: () => made.anchor,
              mark: () => {
                const scale = made.drawn?.scale ?? 1;
                return { width: made.bounds.width * scale, height: made.bounds.height * scale, scale };
              },
              visible: () => {
                const { width, height } = viewportSize();
                const { x, y } = canvas.getBoundingClientRect();
                const [left, top, right, bottom] = made.seen;
                return { left: Math.max(0, x + left), top: Math.max(0, y + top), right: Math.min(width, x + right), bottom: Math.min(height, y + bottom) };
              },
            },
          };
          entry = made;
          entries.set(note.id, entry);
          dragPin(entry);
        }
        // Marks that changed (moved, resized, re-anchored): the canvas is made for the new box.
        if (entry.note.shapes !== note.shapes && note.kind !== "highlight") {
          entry.marks = toMarks(note.shapes);
          entry.extent = marksExtent(entry.marks) ?? entry.extent;
          entry.stretched = undefined;
          entry.bounds = entry.extent;
        }
        entry.note = note;
        entry.number = index + 1;
        labels.sync(entry.target, entry.number);
        // (A shared, read-only note's badge only opens it.)
        entry.badge.toggleAttribute("data-movable", pins?.own(note.id) === true);
        entry.badge.textContent = String(index + 1);
        entry.badge.title = note.comment;
        attrs(entry.badge, { "aria-label": `Open note ${index + 1}` });
        entry.element.style.setProperty("--c", colorOf(note));
        // The badge's digits: black or white, whichever reads on the colour.
        entry.element.style.setProperty("--c-fg", inkOn(colorOf(note)));
        attrs(entry.element, { "aria-label": note.comment ? `Note ${index + 1}: ${note.comment}` : `Note ${index + 1}` });
      });
      if (entries.size > 0) {
        startWatching();
        schedule();
      } else {
        stopWatching();
        onLost(new Map());
        // An empty container must not hold a stale size: it would count toward the page's scroll size.
        container.style.width = "0";
      }
    },
    badge(id) {
      // A pinned note follows its scroller on the next frame: bring it up to date, so the badge is where it is now.
      follow();
      return entries.get(id)?.badge;
    },
    async reveal(id, { smooth = false } = {}) {
      const entry = entries.get(id);
      if (!entry) return false;
      if (entry.hidden && entry.anchor && openAround(entry.anchor)) {
        // (What the page does when it hears that a section opened comes after its event: one more look, a frame later.)
        placeNow();
        if (entry.hidden) {
          await new Promise((resolve) => window.requestAnimationFrame(resolve));
          placeNow();
        }
        if (destroyed || !entries.has(id)) return false;
      }
      follow();
      const around = entry.hidden ? rollupOf(id)?.host : undefined;
      if (entry.hidden) {
        // Still inside something the page opens by a script of its own: as near as can be.
        around?.scrollIntoView({ block: "center", inline: "nearest", behavior: smooth ? "smooth" : "instant" });
        if (around && smooth) await scrollSettled();
      }
      // Already fully on screen: nothing to scroll.
      else if (!inView(entry)) {
        // The mark and its pin are what is brought into view and centred, not the anchor: an anchor can be far taller than
        // the window (a 3000 px block), and centring that leaves the mark off screen. The scrollers around the note scroll
        // at once, the page as asked. An explicit behavior, so a page with `scroll-behavior: smooth` of its own does not
        // make the jump a slide (or the slide a jump).
        const behavior = smooth ? "smooth" : "instant";
        if (!centreMark(entry, behavior)) {
          // No box to centre on (not placed yet, or hidden): the anchor (or the highlight's text) is the best there is.
          const { subject } = entry;
          const where = entry.drawn?.lost || !subject ? entry.element : subject instanceof Element ? subject : subject.startContainer.parentElement;
          (where ?? entry.element).scrollIntoView({ block: "center", inline: "nearest", behavior });
        }
        if (smooth) await scrollSettled();
      }
      if (destroyed) return false;
      follow();
      return true;
    },
    flash(id) {
      const entry = entries.get(id);
      if (!entry || destroyed || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || !entry.canvas.animate) return;
      const glow = colorOf(entry.note);
      // (A highlight gets darker, as under the mouse: a shadow would show through its fill and hide the words.)
      const pulse = entry.rects ? "brightness(.6)" : `drop-shadow(0 0 6px ${glow}) drop-shadow(0 0 2px ${glow})`;
      entry.canvas.animate({ filter: ["none", pulse, "none"], offset: [0, 0.4, 1] }, { duration: FLASH_MS, easing: "ease-out" });
    },
    refresh: schedule,
    settle() {
      if (frame) placeNow();
    },
    hidden: (id) => entries.get(id)?.hidden === true,
    setDrafts(drafts) {
      for (const [id, entry] of entries) {
        const draft = drafts.get(id);
        entry.badge.classList.toggle("typing", draft !== undefined);
        if (!draft) {
          entry.draft?.remove();
          entry.draft = undefined;
          continue;
        }
        if (!entry.draft) {
          entry.draft = el<HTMLElement>("span", { className: "draft" });
          entry.draft.dir = "auto";
          entry.draft.style.translate = entry.tag.style.translate;
          entry.tag.after(entry.draft);
        }
        entry.draft.style.setProperty("--peer", draft.color);
        entry.draft.textContent = `${draft.author}: ${draft.text || "…"}`;
      }
    },
    fade(ids) {
      for (const [id, entry] of entries) entry.element.classList.toggle("faint", ids.has(id));
    },
    marks(id) {
      const entry = entries.get(id);
      if (!entry || destroyed) return undefined;
      // A placement that waits is done now, and the pinned notes follow their scroller, so the marks are where they are.
      this.settle();
      follow();
      if (entry.rects || entry.element.hidden || !entry.drawn) return undefined;
      const rect = entry.canvas.getBoundingClientRect();
      const { scale } = entry.drawn;
      const { x, y } = entry.shifted ?? { x: 0, y: 0 };
      const [dx, dy] = [rect.left - x - entry.bounds.x * scale, rect.top - y - entry.bounds.y * scale];
      const { color } = entry.note;
      return (entry.stretched?.marks ?? entry.marks).map((mark) => placeShape(color ? { ...mark, style: { ...mark.style, stroke: color } } : mark, scale, dx, dy));
    },
    box(id) {
      const entry = entries.get(id);
      if (!entry || destroyed) return undefined;
      this.settle();
      follow();
      const stands = entry.hidden ? rollupOf(id)?.button.getBoundingClientRect() : undefined;
      const found = stands ?? markBox(entry);
      return found && { x: found.left, y: found.top, width: found.right - found.left, height: found.bottom - found.top };
    },
    hideMarks(ids, hand = ids) {
      // A mark the session shows is in hand (frame and handles): its pin is above the session's canvas and sits out
      // from its top-left handle (`.hand`), and stays there whatever happens to the pin or the mark.
      for (const [id, entry] of entries) {
        entry.element.classList.toggle("bare", ids.has(id));
        entry.element.classList.toggle("hand", hand.has(id));
      }
      container.classList.toggle("hand", hand.size > 0);
    },
    setMode(mode) {
      container.classList.toggle("adding", mode !== "rest");
      container.classList.toggle("select", mode === "select");
      container.classList.toggle("highlight", mode === "highlight");
    },
    shift(id, by) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.shifted = by;
      entry.element.style.translate = by ? `${by.x}px ${by.y}px` : "";
    },
    setLabels(on, skip) {
      labels.want(on, skip);
      for (const entry of entries.values()) labels.sync(entry.target, entry.number);
      // The texts that were just made are placed with the notes.
      if (entries.size > 0) schedule();
    },
    labels,
    destroy() {
      destroyed = true;
      labels.destroy();
      if (frame) window.cancelAnimationFrame(frame);
      if (followFrame) window.cancelAnimationFrame(followFrame);
      for (const entry of entries.values()) entry.drag?.destroy();
      entries.clear();
      stopWatching();
      container.remove();
    },
  };
}
