/**
 * The dock: one small bar at the bottom right that holds the overlay's controls, and turns into the drawing bar in
 * place while notes are being added.
 *
 * - idle, icons only (each control a square with its name as the accessible name and the tooltip): the grip, `[+]`
 *   (Add note, the one filled button), undo and redo, `[≡ N]` (the list, the count a small number on the icon, none at 0,
 *   with an amber dot when a note is not found), "Show note text", share (Copy share link, with the menu item's link
 *   icon: they do the same thing) and `[▾]` for the rest, then the add-ons' buttons, and last of all Copy for agent (the
 *   copy icon and "AI" on a tint, so it stands out as the hand-off without competing with the filled +; a check and "AI"
 *   for a moment after a click). It is the end of the bar, in the flat and the upright form alike, and so the last stop
 *   of the Tab order. The add-ons' buttons are for this idle bar only: the adding bar never shows them (an add-on's panel
 *   and what it shows on the page stay as they are), and they come back, in their place, when adding ends;
 * - all of them are there from the start, so nothing moves when the first note comes or the last one goes: what needs a
 *   note is off (greyed) until there is one, and its name and tooltip say why ("Show note text: no notes yet"). Up to
 *   500 px wide the bar is one row of the grip, `[+]`, the list, "Show note text", `[▾]` and Copy for agent, and its
 *   menu has the rest (`overflow`); an add-on's button that is on stays, for something goes on that must be seen;
 * - "Show note text" (`[T]`, a switch with `aria-pressed`, off until the person turns it on; remembered per site) follows the
 *   list: the comments are shown on the page beside the marks (see `note-label.ts`);
 * - shortcut keys are in the tooltips only, never written under the icons: while the shortcuts are on, every button whose
 *   action has a key names it ("Add note (⌥⇧D)", as `comboLabel` writes the toggle key; "Box (B)", "Yellow (3)", "Done
 *   (Esc)", "Undo (⌘Z)", "Select (V, hold ⌘)": see `hold.ts`), and with them off (the person's switch, or the site's
 *   `keys: false`) the tooltips name no key. The line above the adding bar says "Esc to finish" and, with the shortcuts on,
 *   "hold ⌘ to select" (or "hold Ctrl"). The bar is 44 px high either way (see `SIZE` in `overlay-css.ts`);
 * - minimized (the menu's "Minimize to a strip", remembered per site as `min`): while idle the bar is folded to a strip, 12 px
 *   wide and as high as the bar, flush against the side edge of the corner it is in (a top or bottom corner too: the
 *   left or the right edge) and at the bar's height there, inside the window's own scrollbar. One button, "Show notes",
 *   fills it; pressing it (Enter and Space too) shows the bar again, where it was (the place and the turn are kept).
 *   Adding shows the whole adding bar, by the toggle key as always, and Done folds it again, as it was before. The keys
 *   work as with the whole idle bar (they never looked at the bar), the marks, labels and boxes on the page are not
 *   touched, and a standing bar folds flat (and stands again when shown). The menu's fold and the strip's button have no
 *   animation of their own; Done into the strip and the toggle key out of it fold and unfold with the bar's usual width
 *   change (200 ms, `update` below; none with reduced motion);
 * - undo and redo (`[↶] [↷]`, icon buttons) follow the `[+]` in the idle bar and come before `[Done]` in the adding one:
 *   greyed (`aria-disabled`, still focusable, so their tooltip can be read) when there is nothing to undo or redo,
 *   and named for the step they act on ("Undo: delete note 3");
 * - reading: while a share link's notes are shown on a device with touch only (drawing needs a mouse), the idle bar has
 *   the list, "Show note text" and `[▾]` alone; what still makes sense there is in its menu;
 * - adding: the tools Select, Highlight, Box, Oval and Pen (icon buttons, one pressed), the six colour dots (one
 *   pressed, the colour of the tool chosen), undo and redo, and `[Done]`; the hint above says what to do.
 * - a side start (`position: "left"` or `"right"`, see `homeSpot`): the bar stands at that side edge from the first
 *   frame, in the middle of the window's height for the length it has then, until the person moves it. From then on its
 *   top stays where it is and it grows and shrinks at its lower end (moving up only while a longer bar does not fit
 *   below), so no control above a change moves; it is centred again when the window's size changes and when it is sent
 *   back. A window with no room for it to stand has it in that side's bottom corner;
 * - At its left is the grip (2 x 3 dots). The bar moves by the grip or by any empty part of it (padding, gaps,
 *   dividers), never by a button. On release it snaps to a corner: a bar within 48 px of that corner's default margin
 *   (16 px) on BOTH sides goes to the margin, and otherwise stays where it was dropped, remembered as the nearest corner
 *   plus an offset, so a window resize keeps it in the same relative spot. The place is the person's (`DockPlace.onPlace`
 *   stores it); the site's default is one of the four corners or a side. Double-clicking the grip, or Home or Enter on it,
 *   puts it back (flat in the default corner, or standing at the default side). The column of
 *   panels (`stack`: the tip, hint, menu, list, import panel and toast) is anchored to the bar in whatever corner it is
 *   in and opens away from the screen's edge.
 * - turning: dragged to a side edge (the pointer within `TURN_IN` of it, after `TURN_TRAVEL` of travel) the bar stands up
 *   in one column (class `up`, `aria-orientation="vertical"`), and lies flat again beyond `TURN_OUT`; the arrow keys follow
 *   the same rule. The spot is the person's intent (`up` is stored with it); `upright` is the form it has now, which also
 *   needs the window to fit it (`standsUp`: at least `UP_MIN_WIDTH` wide, and the column's height within the window), each
 *   of the idle and the adding bar checking its own. An upright bar's panels open beside it, towards the middle.
 *
 * This module is the look and the buttons; what they do is the overlay's (`DockHandlers`). `update` takes the whole
 * state to show, so the bar never drifts from it.
 */

import type { AddonButton } from "./addons";
import { clampTo, draggable, gripFor, SCREEN_MARGIN, viewportSize } from "./drag";
import { el } from "./dom";
import { icon } from "./icons";
import type { IconName } from "./icons";
import { COLORS } from "./palette";
import type { DockSpot } from "./settings";
import { ESCAPE_KEY, action, comboLabel, isApple, touchOnly } from "./ui";

/** The default margin of a corner (px), and how near to it a dropped bar is pulled to it. */
const MARGIN = 16;
const SNAP = 48;
/** A dragged bar stands up when the pointer is within `TURN_IN` px of a side edge, and lies flat again beyond `TURN_OUT` px (the gap between them is the hysteresis); a drag turns it only after `TURN_TRAVEL` px of travel. */
const TURN_IN = 70;
const TURN_OUT = 200;
const TURN_TRAVEL = 40;
/** Narrower than this (px) the bar lies flat: the panels need the room beside it. */
const UP_MIN_WIDTH = 460;

export type AddTool = "select" | "highlight" | "rect" | "ellipse" | "freehand";

/** The tools, in bar order, each with the key that picks it while adding. */
export const ADD_TOOLS: readonly { tool: AddTool; label: string; key: string; icon: IconName }[] = [
  { tool: "select", label: "Select", key: "v", icon: "select" },
  { tool: "highlight", label: "Highlight", key: "h", icon: "highlight" },
  { tool: "rect", label: "Box", key: "b", icon: "box" },
  { tool: "ellipse", label: "Oval", key: "o", icon: "oval" },
  { tool: "freehand", label: "Pen", key: "p", icon: "pen" },
];

export interface DockHandlers {
  add(): void;
  undo(): void;
  redo(): void;
  list(): void;
  /** The "Show note text" switch was pressed. */
  text(): void;
  copy(): void;
  /** The share button: copy the share link (the menu item does the same). */
  share(): void;
  /** The arrow was pressed: open or close the bar's menu. */
  menu(): void;
  done(): void;
  tool(tool: AddTool): void;
  color(color: string): void;
  dismissHint(): void;
  /** The strip a minimized dock folds to was pressed: show the dock again. */
  show(): void;
  /** Tell a screen reader. */
  announce(text: string): void;
}

/** What the bar shows. */
export interface DockView {
  adding: boolean;
  /** Shared notes are only read here (a device with touch only, where drawing needs a mouse): the idle bar has the list, "Show note text" and the arrow, and nothing else. */
  reading: boolean;
  /** A comment box is open: the tools and colours wait. */
  busy: boolean;
  tool: AddTool;
  /** The colour of the tool chosen. */
  color: string;
  /** The notes of this page that can be copied (the person's own). */
  own: number;
  /** Every note shown, shared and unsupported ones too. */
  total: number;
  /** How many are not found on the page. */
  lost: number;
  menuOpen: boolean;
  /** The list is open: its button closes it, also when there is no note left. */
  listOpen: boolean;
  /** "Show note text" is on: the notes' comments are shown on the page. */
  text: boolean;
  /** The step Undo would undo and the step Redo would redo, named ("delete note 3"); undefined when there is none, or when it cannot be done now. */
  undo: string | undefined;
  redo: string | undefined;
}

/** Where the dock is, and what follows it. */
export interface DockPlace {
  /** The site's default place (`data-position`, the `position` option; bottom right unless set). */
  home: DockSpot;
  /** Where the person put it, if they did (read from the settings). */
  saved?: DockSpot;
  /** The column of panels that is anchored to the bar, above it or below it. */
  stack: HTMLElement;
  /** The person moved the dock (the spot to remember), or put it back (undefined). */
  onPlace(spot: DockSpot | undefined): void;
  /** The bar moved or changed size: what sits by it may need to be clamped again. */
  moved?(): void;
}

export interface Dock {
  readonly bar: HTMLDivElement;
  /** The grip at the bar's left: the dock's handle (drag, or the arrow keys when it has the focus). */
  readonly grip: HTMLSpanElement;
  /** The line above the bar (what to do while adding; a short message). */
  readonly tip: HTMLDivElement;
  /** The first-contact hint. */
  readonly hint: HTMLDivElement;
  readonly launcher: HTMLButtonElement;
  readonly list: HTMLButtonElement;
  readonly handoff: HTMLButtonElement;
  /** The button of the strip a minimized dock folds to (shown only then). */
  readonly strip: HTMLButtonElement;
  /** The buttons that a narrow bar has no room for now: they are in its menu, each by its name, with its icon's (`data-icon`). */
  overflow(): HTMLButtonElement[];
  /** Fold the idle dock to a strip at its side edge, or show it again; the adding bar is always whole. */
  setMinimized(on: boolean): void;
  update(view: DockView): void;
  /** The add-ons' buttons (see `addons.ts`). */
  setButtons(buttons: readonly (AddonButton & { name: string })[]): void;
  /**
   * Tooltips and `aria-keyshortcuts`: the keys are named in the tooltips while the shortcuts are on, and with them off
   * the tooltips and the attributes say no key. `toggle` is the toggle key as written and as `aria-keyshortcuts` writes it.
   */
  setKeys(on: boolean, toggle?: { label: string; aria: string }): void;
  /** The pressed tool button takes the focus (the keys work from there). */
  focusTool(tool: AddTool): void;
  /** "Copy for agent" says "Copied" for a moment. */
  flashCopied(): void;
  /** Say something above the bar for a while, and to a screen reader. */
  message(text: string): void;
  destroy(): void;
}

const TIPS: Record<"draw" | "highlight" | "select", string> = {
  draw: "Draw around what should change",
  highlight: "Select text to highlight",
  select: "Drag a mark to move its note, or a number to move it alone",
};
/** Said after the tip, on a device with a keyboard (a touch-only one has no Esc to press). */
const ESC_TAIL = " · Esc to finish";

const count = (n: number): string => `${n} ${n === 1 ? "note" : "notes"}`;

export function createDock(doc: Document, handlers: DockHandlers, place: DockPlace): Dock {
  const win = doc.defaultView as Window;
  const button = (className: string, label: string, children: Node[], onclick: () => void): HTMLButtonElement => {
    const made = el<HTMLButtonElement>(doc, "button", { type: "button", className }, ...children);
    // A button that is off is greyed with `aria-disabled` (not `disabled`): it stays focusable and keeps its tooltip, and a
    // press does nothing. One that says what it is waiting for (see `need`) says it above the bar then.
    made.onclick = () => {
      if (made.ariaDisabled !== "true") onclick();
      else if (made.dataset.off) {
        say(made.title);
        why = made;
      }
    };
    if (label) made.ariaLabel = label;
    return made;
  };
  /** A button of the idle bar that needs a note: it is always there, in its place, and `off` says why it does nothing yet ("" when it works). */
  const need = (made: HTMLButtonElement, name: string, off: string): void => {
    made.dataset.off = off;
    made.ariaDisabled = String(off !== "");
    made.ariaLabel = made.title = name + off;
  };

  // ── Idle: icons only, each a square button with its name as the accessible name and the tooltip (which names the key, see `setKeys`) ──
  const launcher = button("primary launcher", "Add note", [icon(doc, "plus")], handlers.add);
  // Undo and redo, one pair in the idle bar and one in the adding bar.
  const historyButton = (name: "undo" | "redo", press: () => void): HTMLButtonElement => {
    const made = button(`quiet ${name}`, "", [icon(doc, name)], press);
    made.dataset.icon = name;
    return made;
  };
  const history = [
    { undo: historyButton("undo", handlers.undo), redo: historyButton("redo", handlers.redo) },
    { undo: historyButton("undo", handlers.undo), redo: historyButton("redo", handlers.redo) },
  ] as const;
  // The count is a small number on the list icon; the amber dot at the other corner says a note is not found.
  const listText = el<HTMLSpanElement>(doc, "span", { className: "count" });
  const warn = el<HTMLElement>(doc, "i", { className: "warn" });
  const list = button("quiet notes-list", "", [icon(doc, "list"), listText, warn], handlers.list);
  // "Show note text": a switch (pressed while the comments are on the page), next to the list.
  const showText = button("quiet show-text", "", [icon(doc, "text")], handlers.text);
  // The same icon as the menu's "Copy share link": the two do the same thing.
  const share = button("quiet share", "", [icon(doc, "link")], handlers.share);
  share.dataset.icon = "link";
  // Copy for agent: the copy icon and the word "AI" (hidden from a screen reader: the name says it) on a tint.
  const ai = el<HTMLSpanElement>(doc, "span", { className: "ai", textContent: "AI" });
  ai.setAttribute("aria-hidden", "true");
  const copy = button("quiet copy", "", [icon(doc, "copy"), ai], handlers.copy);
  // The one button of the menu, with and without notes.
  const handoff = button("quiet handoff", "More", [icon(doc, "chevron")], handlers.menu);
  handoff.title = "More";
  handoff.ariaHasPopup = "menu";
  const idle = el<HTMLDivElement>(doc, "div", { className: "group idle" }, launcher, history[0].undo, history[0].redo, list, showText, share, handoff);

  // ── Adding ──
  /** A note's box is open (the view's `busy`): a click on a tool takes no focus, so the caret stays in the box's field. */
  let writing = false;
  const tools = ADD_TOOLS.map(({ tool, icon: name }) => {
    const made = button("tool", "", [icon(doc, name)], () => handlers.tool(tool));
    made.dataset.tool = tool;
    // (Cancelling the press keeps the focus where it is in every browser: Safari and Firefox on macOS give a clicked button
    // none at all, Chromium gives it, and either way the next letters typed must reach the field.)
    made.addEventListener("mousedown", (event) => writing && event.preventDefault());
    return made;
  });
  const dots = COLORS.map(({ value }) => {
    const made = el<HTMLButtonElement>(doc, "button", { type: "button", className: "swatch", onclick: () => handlers.color(value) });
    made.style.setProperty("--c", value);
    made.dataset.color = value;
    return made;
  });
  const done = action(doc, "Done", { kind: "primary", name: "done", onclick: handlers.done });
  done.dataset.action = "done";
  const rule = (): HTMLElement => el(doc, "i", { className: "rule" });
  const colors = el<HTMLDivElement>(doc, "div", { className: "swatches" }, ...dots);
  colors.setAttribute("role", "group");
  colors.setAttribute("aria-label", "Colour");
  const adding = el<HTMLDivElement>(doc, "div", { className: "group adding" }, ...tools, rule(), colors, rule(), history[1].undo, history[1].redo, done);

  // The tail of the idle bar: the add-ons' buttons, then Copy for agent, the very last control (the add-ons' buttons are
  // replaced as they change, `copy` stays at the end). The adding bar has none of it.
  const addons = el<HTMLDivElement>(doc, "div", { className: "group addons" }, copy);
  /** The adding bar is the one shown (the tail is for the idle bar only). */
  let addingNow = false;
  /** The person minimized the dock; it is folded to the strip while it is idle (the adding bar is whole whatever this says). */
  let minimized = false;
  const folded = (): boolean => minimized && !addingNow;
  /** The bar is a strip, or whole. */
  const paintFold = (): void => {
    bar.classList.toggle("min", folded());
    strip.hidden = !folded();
  };

  const grip = gripFor(doc, "Move the notes bar", true);
  // Minimized, the idle bar is a strip at the side edge: its parts are hidden and this one button fills it (hidden otherwise).
  const strip = button("strip", "Show notes", [], handlers.show);
  strip.title = "Show notes";
  strip.hidden = true;
  const bar = el<HTMLDivElement>(doc, "div", { className: "dock" }, grip, idle, adding, addons, strip);
  bar.setAttribute("role", "toolbar");

  const tip = el<HTMLDivElement>(doc, "div", { className: "tip", hidden: true });
  const hint = el<HTMLDivElement>(doc, "div", { className: "hint", hidden: true }, el(doc, "span", { textContent: "Mark what should change on this page, then copy it for your coding agent." }));
  hint.setAttribute("role", "region");
  hint.setAttribute("aria-label", "First steps");
  hint.append(action(doc, "Got it", { name: "got-it", onclick: handlers.dismissHint }));

  let said: string | undefined;
  /** The button whose reason for being off is what is said now. */
  let why: HTMLButtonElement | undefined;
  let messageTimer: number | undefined;
  let copiedTimer: number | undefined;
  let tipKind: keyof typeof TIPS | undefined;
  /** The key that makes any tool Select while it is held (`hold.ts`): ⌘ on a Mac, Ctrl elsewhere. */
  const holdKey = isApple(win) ? "⌘" : "Ctrl";
  const showTip = (): void => {
    // (The reason goes as soon as it is not true any more, or its button is not there: while adding, or in a strip.)
    if (why && !(why.dataset.off && why.offsetWidth)) said = why = undefined;
    // (With the keys on, a drawing tool's line says the spring-loaded Select; Select's own line is what it does.)
    const hold = shortcuts && tipKind !== "select" ? ` · hold ${holdKey} to select` : "";
    const tail = touchOnly(win) ? "" : hold + ESC_TAIL;
    tip.textContent = said ?? (tipKind ? TIPS[tipKind] + tail : "");
    tip.hidden = !tip.textContent;
  };
  /** Say something above the bar for a while, and to a screen reader. */
  function say(text: string): void {
    why = undefined;
    said = text;
    showTip();
    handlers.announce(text);
    win.clearTimeout(messageTimer);
    messageTimer = win.setTimeout(() => {
      said = undefined;
      showTip();
    }, 4000);
  }

  // Undo and redo name their key in the tooltip, in both bars ("Undo: delete note 3 (Ctrl+Z)"; ⌘Z, ⇧⌘Z on a Mac). At
  // rest the keys work only with the focus inside the overlay; the tooltip still says them (they are the same keys).
  const apple = isApple(win);
  // Undo: Ctrl or ⌘ with Z; redo: with Shift too, and Ctrl+Y where that is not a Mac.
  const historyKeys = [
    ["undo", "Undo", apple ? comboLabel("Meta+Z", true) : "Ctrl+Z", "Control+Z Meta+Z"],
    ["redo", "Redo", apple ? comboLabel("Shift+Meta+Z", true) : "Ctrl+Shift+Z", `Control+Shift+Z Meta+Shift+Z${apple ? "" : " Control+Y"}`],
  ] as const;
  /** The step each would act on, named; none when it is off. */
  let steps: Partial<Pick<DockView, "undo" | "redo">> = {};
  /** The shortcuts are on: the tooltips name the keys. */
  let shortcuts = false;
  const paintHistory = (): void => {
    for (const [kind, verb, label, keys] of historyKeys) {
      const step = steps[kind];
      const name = step ? `${verb}: ${step}` : verb;
      for (const { [kind]: made } of history) {
        made.ariaDisabled = String(!step);
        made.ariaLabel = name;
        made.title = shortcuts ? `${name} (${label})` : name;
        // (Null takes the attribute off.)
        made.ariaKeyShortcuts = shortcuts ? keys : null;
      }
    }
  };

  const reduced = (): boolean => win.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  let lastAdding = false;
  let lastTool: AddTool | undefined;
  let lastColor: string | undefined;
  /** The bar is growing or shrinking (its size is the animation's until it ends). */
  let running: Animation | undefined;
  /**
   * A frame has been laid out with the bar styled (the bar's observer says so). Its own `position` tells: WebKit applies
   * the shadow root's constructed style sheet a frame late, and until then the bar is a block of the page, as wide as
   * the page's own styles make it.
   */
  let framed = false;
  /**
   * Where a side start's standing bar has its top (px): the middle for the length of the idle bar, add-ons' buttons and
   * all, whichever bar is shown. It is taken at the first frame and then stays, so that a bar that grows or shrinks does
   * so at its lower end. It is forgotten, and the bar centred again, when the window's size changes or the person sends
   * the bar back.
   */
  let hung: number | undefined;

  // ── Where the bar is ──
  const { stack, home } = place;
  let spot: DockSpot = place.saved ?? home;
  /** The bar's size as last seen: a hidden bar (the import panel stands in its place) has none to measure. */
  const size = { width: 300, height: 44 };
  const measure = (): void => {
    if (bar.offsetWidth) [size.width, size.height] = [bar.offsetWidth, bar.offsetHeight];
  };
  /** The same form at the same place, to a pixel. */
  const samePlace = (a: DockSpot, b: DockSpot): boolean => a.up === b.up && a.corner === b.corner && Math.abs(a.dx - b.dx) < 1 && Math.abs(a.dy - b.dy) < 1;
  // (A place the person chose has no `mid`: a bar put in the bottom corner of a side start is not the start place.)
  const isHome = (s: DockSpot): boolean => s.mid === home.mid && samePlace(s, home);
  /** The bar stands up now (the person's choice, and it fits the window as it is now: see `standsUp`). */
  let upright = false;
  /**
   * Whether the bar, in the form it has now (idle, or adding: they differ a lot in length), stands up: the person wants
   * it (`spot.up`), the window is wide enough for the panels beside it, and the column fits the window's height. It is
   * measured by standing the bar up for a moment (a reflow, no paint) when it lies, so the answer does not depend on how
   * it is drawn now, and the bar never flips back and forth. The person's choice is kept in `spot`: a window that has
   * the room again gets the standing bar back.
   */
  const standsUp = (): boolean => {
    if (!spot.up) return false;
    const { width, height } = viewportSize(doc);
    if (width < UP_MIN_WIDTH) return false;
    // (A bar that is growing has the animation's height, and one that is hidden has none: both keep the last answer.)
    if (running || !bar.offsetWidth) return upright;
    const lying = !bar.classList.contains("up");
    if (lying) bar.classList.add("up");
    const need = bar.offsetHeight;
    if (lying) bar.classList.remove("up");
    return need + 2 * SCREEN_MARGIN <= height;
  };
  /** Stand the bar up or lay it down by `spot.up` and the room; the toolbar's `aria-orientation` follows. */
  const orient = (): void => {
    // (A strip is flat: the person's choice to stand the bar up is kept, and it stands again when the bar is shown.)
    upright = !folded() && standsUp();
    bar.classList.toggle("up", upright);
    bar.setAttribute("aria-orientation", upright ? "vertical" : "horizontal");
  };
  const sides = (s: DockSpot): { top: boolean; left: boolean } => ({ top: s.corner.startsWith("top"), left: s.corner.endsWith("left") });
  /** Keep a spot's offsets on screen (8 px margin). */
  const kept = (s: DockSpot): DockSpot => {
    const { width, height } = viewportSize(doc);
    return { ...s, dx: clampTo(s.dx, SCREEN_MARGIN, width - size.width - SCREEN_MARGIN), dy: clampTo(s.dy, SCREEN_MARGIN, height - size.height - SCREEN_MARGIN) };
  };
  /** The spot of a bar whose top-left is at (left, top): the nearest corner (by the bar's centre) and the distance from it. */
  const spotAt = (left: number, top: number): DockSpot => {
    const { width, height } = viewportSize(doc);
    const isTop = top + size.height / 2 < height / 2;
    const isLeft = left + size.width / 2 < width / 2;
    return {
      corner: `${isTop ? "top" : "bottom"}-${isLeft ? "left" : "right"}`,
      dx: isLeft ? left : width - left - size.width,
      dy: isTop ? top : height - top - size.height,
    };
  };
  /** The length of the idle bar standing, whatever is shown now: measured on a copy that is never painted. */
  const idleLength = (): number => {
    const copy = bar.cloneNode(true) as HTMLElement;
    copy.hidden = false;
    copy.classList.add("up");
    copy.classList.remove("min");
    // (The bar's parts are the grip, the idle buttons, the tools, the add-ons' buttons and the strip's button: the third
    // and the last are not the idle bar's.)
    [...copy.children].forEach((part, at) => ((part as HTMLElement).hidden = at === 2 || at === 4));
    bar.after(copy);
    const length = copy.offsetHeight;
    copy.remove();
    return length;
  };
  /** Put the bar, and the column of panels that goes with it, at `spot`. */
  function apply(): void {
    // (The spot is the person's; what is drawn is kept on the screen, so a window that is small for a while does not move it for good.)
    // (A strip is flush against the side edge of the corner the bar is in, at the bar's height there.)
    // (A strip is kept on the screen at the start place too: a window can be lower than the strip and its margin.)
    const placed = isHome(spot) && !folded() ? spot : kept(spot);
    const shown = folded() ? { ...placed, dx: 0 } : placed;
    const { width, height } = viewportSize(doc);
    // A side start: the standing bar is placed by its top (`hung`), and moves up by what is missing while a longer bar
    // does not fit below it. Its strip is in the middle of the height where the idle bar can stand, and else where the
    // flat bar is.
    const mid = shown.mid && (upright || (folded() && width >= UP_MIN_WIDTH && idleLength() + 2 * SCREEN_MARGIN <= height));
    let y = (height - size.height) >> 1;
    if (mid && upright) {
      if (framed) hung ??= (height - idleLength()) >> 1;
      y = hung ?? y;
    }
    const dy = mid ? height - y - size.height : shown.dy;
    const { top, left } = sides(shown);
    const px = (n: number): string => `${n}px`;
    // (Clear of a phone's notch and home indicator, on a page that fills the screen: the insets are 0 elsewhere.)
    const rise = `max(${px(dy)}, env(safe-area-inset-${top ? "top" : "bottom"}, 0px) + 8px)`;
    /** This far from the two edges of the corner, and free of the other two. */
    const from = (dy: string, dx: number) => ({ top: top ? dy : "auto", bottom: top ? "auto" : dy, left: left ? px(dx) : "auto", right: left ? "auto" : px(dx) });
    // (A side start's bar by its top, so that not a fraction of a pixel moves at that end; its panels as for the corner.
    // The top is where `rise` puts the lower end: at `y`, and higher while the bar would pass the margin or the inset.)
    Object.assign(bar.style, from(rise, shown.dx), mid && { top: `calc(100% - ${rise} - ${px(size.height)})`, bottom: "auto" });
    Object.assign(stack.style, { flexDirection: top ? "column" : "column-reverse", alignItems: left ? "flex-start" : "flex-end" });
    // (The side a standing bar is on: its arrow points to the middle of the page, where the menu opens.)
    bar.dataset.side = left ? "left" : "right";
    // The column of panels is no taller than the room the bar leaves (the menu, which scrolls, takes the rest: a window
    // a few hundred px high does not cut its top row off).
    const roomFor = (gap: number): string => `calc(${px(height - gap - SCREEN_MARGIN)} - ${rise} - env(safe-area-inset-${top ? "bottom" : "top"}, 0px))`;
    if (upright) {
      // The panels: beside the bar on the side of the middle of the page, from the bar's own end (top or bottom) towards
      // the other end, and no wider than the window leaves room for.
      const beside = shown.dx + size.width + 8;
      Object.assign(stack.style, {
        ...from(rise, beside),
        maxWidth: px(Math.max(0, width - beside - SCREEN_MARGIN)),
        maxHeight: roomFor(0),
      });
    } else {
      // The panels: beside the bar on its inner side (above a bar at the bottom, below one at the top), lined up with its
      // outer edge, and no wider than the window leaves room for.
      const reach = Math.min(340, width - 32);
      const edge = clampTo(shown.dx, SCREEN_MARGIN, Math.max(SCREEN_MARGIN, width - SCREEN_MARGIN - reach));
      const gap = size.height + 8;
      Object.assign(stack.style, {
        ...from(`calc(${rise} + ${px(gap)})`, edge),
        maxWidth: "",
        maxHeight: roomFor(gap),
      });
    }
    place.moved?.();
  }
  /** The bar stands up or lies down by the room, and what it is drawn at is kept on the screen: after the window or the bar changed size. */
  const reclamp = (): void => {
    orient();
    measure();
    apply();
    // The button with the focus went into a narrow bar's menu, or its add-on took it away: the menu's button has it now.
    // (A browser takes the focus off a hidden button before or after this, or not at all: it is on the button, or on the
    // page's body. Anything else that has it, in the overlay or a field of the page, keeps it.)
    if (focused && !focused.offsetWidth) {
      if ([null, doc.body, focused].includes(((bar.getRootNode() as ShadowRoot).activeElement ?? doc.activeElement) as HTMLElement | null)) handoff.focus({ preventScroll: true });
      focused = undefined;
    }
  };
  /** Ends a growth that runs, and puts the bar and what is by it as they are now. */
  const grown = (): void => {
    running?.cancel();
    running = undefined;
    bar.style.overflow = bar.style.flexWrap = "";
    reclamp();
  };
  /** The control of the idle bar with the focus, also when it lost it by being hidden. (Not the tools, Done or the strip: the overlay says where the focus goes from there.) */
  let focused: HTMLElement | undefined;
  for (const part of [idle, addons]) part.addEventListener("focusin", ({ target }) => (focused = target as HTMLElement));
  bar.addEventListener("focusout", () => focused?.offsetWidth && (focused = undefined));
  // A resize can leave the screen (a bar that was put near an edge), wrap the bar into two rows (a narrow window: it gets
  // taller, and the panels beside it must follow) and take or give the room a standing bar needs. A side start's bar is
  // centred again.
  const recentre = (): void => {
    hung = undefined;
    grown();
  };
  win.addEventListener("resize", recentre, { passive: true });
  // The bar's own size (it has none until it is on the page: a standing bar is measured then; fonts and a wrapped row
  // change it too): what sits by it is put again. (Not while it grows: its size is then the animation's.) The first call
  // comes with the first frame, and one more when styles that are late change the size.
  const Observer = (win as Window & typeof globalThis).ResizeObserver;
  const sized = Observer
    ? new Observer(() => {
        framed ||= win.getComputedStyle(bar).position === "fixed";
        if (!running) reclamp();
      })
    : undefined;
  sized?.observe(bar);
  /** Slide from where the bar was to where it is now (a snap), unless the person asks for less motion. */
  const glide = (from: DOMRect): void => {
    const to = bar.getBoundingClientRect();
    const [mx, my] = [from.left - to.left, from.top - to.top];
    if (reduced() || !bar.animate || (Math.abs(mx) < 1 && Math.abs(my) < 1)) return;
    bar.animate([{ transform: `translate(${mx}px, ${my}px)` }, { transform: "none" }], { duration: 150, easing: "ease-out" });
  };
  const settle = (from: DOMRect, next: DockSpot | undefined): void => {
    spot = next ?? home;
    grown();
    place.onPlace(next && !isHome(next) ? next : undefined);
    glide(from);
  };
  const reset = (): void => {
    const from = bar.getBoundingClientRect();
    hung = undefined;
    settle(from, undefined);
  };
  let started: DockSpot = spot;
  let origin: DOMRect;
  /** Where the bar is drawn as a drag starts, and in which form. */
  let was: DockSpot;
  /** Where the pointer holds the bar (from its top-left): a bar that turns mid-drag is picked up by its grip. */
  let held: { x: number; y: number } | undefined;
  /** Stand the bar up (`want`) or lay it flat while it is dragged. True when its form changed (it may not, when the window has no room to stand it up: the person's choice is kept). */
  const turn = (want: boolean): boolean => {
    if (!!spot.up === want) return false;
    // A window with no room beside the bar for the panels is not one it can stand in: the person is not asked for it there.
    if (want && viewportSize(doc).width < UP_MIN_WIDTH) return false;
    const was = upright;
    spot = { corner: spot.corner, dx: spot.dx, dy: spot.dy, ...(want ? { up: true as const } : {}) };
    orient();
    measure();
    return upright !== was;
  };
  const drag = draggable(bar, {
    // Any empty part of the bar: padding, gaps, dividers, the grip. Not a button.
    grab: (target) => !target.closest("button"),
    keys: grip,
    begin() {
      grown();
      started = spot;
      origin = bar.getBoundingClientRect();
      was = { ...spotAt(origin.left, origin.top), up: upright || undefined };
      held = undefined;
    },
    move(dx, dy, pointer) {
      const { width, height } = viewportSize(doc);
      let left: number;
      let top: number;
      if (pointer) {
        held ??= { x: pointer.x - dx - origin.left, y: pointer.y - dy - origin.top };
        // A real drag (not a nudge of a bar that lies near an edge) turns it: the pointer's distance to the side edge.
        let turned = false;
        if (Math.hypot(dx, dy) >= TURN_TRAVEL) {
          const near = Math.min(pointer.x, width - pointer.x);
          if (turn(spot.up ? near <= TURN_OUT : near < TURN_IN)) {
            // The new form is picked up by its grip.
            turned = true;
            const g = grip.getBoundingClientRect();
            const b = bar.getBoundingClientRect();
            held = { x: g.left + g.width / 2 - b.left, y: g.top + g.height / 2 - b.top };
          }
        }
        [left, top] = [pointer.x - held.x, pointer.y - held.y];
        if (turned) {
          // The window keeps a bar this size off the pointer (a column taller than the room below the grip, a flat bar
          // wider than the room beside it): it is held where it ends up, so that it follows the pointer from here on.
          const [kl, kt] = [clampTo(left, SCREEN_MARGIN, width - size.width - SCREEN_MARGIN), clampTo(top, SCREEN_MARGIN, height - size.height - SCREEN_MARGIN)];
          held = { x: pointer.x - kl, y: pointer.y - kt };
        }
      } else {
        // An arrow key: a step that takes the bar to a side edge (it would go past the edge's margin) stands it up; a step
        // away from the edge that ends beyond TURN_OUT lays it flat (the same distance as a pointer's). The bar keeps its
        // near edge and its anchored end.
        const onLeft = origin.left + origin.width / 2 < width / 2;
        const onTop = origin.top + origin.height / 2 < height / 2;
        const towards = dx !== 0 && (onLeft ? dx < 0 : dx > 0);
        const reach = onLeft ? origin.left + dx : width - (origin.left + origin.width + dx);
        if (spot.up ? dx !== 0 && !towards && reach > TURN_OUT : towards && reach < SCREEN_MARGIN) turn(!spot.up);
        left = onLeft ? origin.left + dx : origin.left + origin.width + dx - size.width;
        top = onTop ? origin.top + dy : origin.top + origin.height + dy - size.height;
      }
      left = clampTo(left, SCREEN_MARGIN, width - size.width - SCREEN_MARGIN);
      top = clampTo(top, SCREEN_MARGIN, height - size.height - SCREEN_MARGIN);
      spot = { ...spotAt(left, top), ...(spot.up ? { up: true as const } : {}) };
      apply();
    },
    end(by) {
      // Dropped near a corner (within the snap distance of its margin on BOTH sides): pulled to that corner; a standing
      // bar is pulled to the margin of its edge and of its end by itself, since it is meant to sit along an edge. Anywhere
      // else it stays where it was dropped, as the nearest corner and an offset. (An arrow key's small step is never
      // pulled back.)
      const near = (n: number): boolean => by === "pointer" && Math.abs(n - MARGIN) <= SNAP;
      const snapX = upright ? near(spot.dx) : near(spot.dx) && near(spot.dy);
      const snapY = upright ? near(spot.dy) : snapX;
      const dropped = bar.getBoundingClientRect();
      // It is put down as it is drawn: a bar that lies for want of room is not stored as one that stands.
      const next = kept({ ...spot, dx: snapX ? MARGIN : spot.dx, dy: snapY ? MARGIN : spot.dy, up: upright || undefined });
      // A drop that leaves it where it was (a nudge that snaps back) leaves its place as it was: the start stays the start.
      settle(dropped, samePlace(next, was) ? started : next);
    },
    cancel() {
      spot = started;
      reclamp();
    },
    // Home and Enter on the grip, like a double click on it: the default place.
    home: reset,
  });
  grip.addEventListener("dblclick", reset);
  reclamp();

  /**
   * The bar as it is on screen now, as a keyframe: what a change of its length grows or shrinks it from. (`up` is no CSS
   * property.) A lying bar changes its width alone: its height is what its rows need at each width it passes, and held
   * to another it would leave buttons outside (a narrow window, where the adding bar wraps).
   */
  const shape = () => ({ width: `${bar.offsetWidth}px`, up: +upright, ...(upright && { height: `${bar.offsetHeight}px`, top: `${bar.offsetTop}px` }) });
  /**
   * The bar's content changed: with `animate` it grows or shrinks from what it was `before` (to the left when the dock
   * sits at the right edge; down or up when it stands), unless the person asks for less motion. A change that comes while
   * it grows goes on from where it is. (A bar that changes form grows nowhere, it is simply drawn in its new form.)
   */
  const morph = (before: ReturnType<typeof shape>, animate: boolean): void => {
    animate ||= !!running;
    // (The panels beside the bar are put by the size it will have, not by the one it passes through.)
    grown();
    const after = shape();
    const changed = before.width !== after.width || before.height !== after.height;
    // (A hidden bar measures nothing before and after alike, so it is not animated.)
    // (Every browser this is built for has `animate`.)
    if (animate && changed && before.up === after.up && !reduced()) {
      // (And the add-ons' buttons go to a second row, if they do, only at that size.)
      bar.style.overflow = "hidden";
      bar.style.flexWrap = "nowrap";
      const made = (running = bar.animate([before, after], { duration: 200, easing: "ease-out" }));
      // The bar's size is read once it has grown (while it grows, it is the animation's). Also when the browser cancels
      // the growth; an animation that was ended or replaced here says nothing.
      made.onfinish = made.oncancel = () => running === made && grown();
    }
  };

  return {
    bar,
    grip,
    tip,
    hint,
    launcher,
    list,
    handoff,
    strip,
    // (With notes of one's own the menu has "Copy share link" at any width.)
    overflow: () =>
      [history[0].undo, history[0].redo, share, ...addons.querySelectorAll<HTMLButtonElement>(".addon")].filter(
        (made) => !made.offsetWidth && (made !== share || made.dataset.off),
      ),
    setMinimized(on) {
      if (on === minimized) return;
      minimized = on;
      paintFold();
      // (No animation here: the menu's fold and the strip's button change the bar in one step, and end one that runs.
      // Adding and Done are the bar's usual width change in `update`, strip included.)
      grown();
    },
    update(view) {
      const before = shape();
      writing = view.busy;
      idle.hidden = addons.hidden = view.adding;
      adding.hidden = !view.adding;
      bar.setAttribute("aria-label", view.adding ? "Add a note" : "Notes");
      listText.textContent = view.total > 99 ? "99+" : String(view.total);
      listText.hidden = view.total === 0;
      const none = view.total ? "" : ": no notes yet";
      need(list, "Notes on this page", view.listOpen ? "" : none);
      if (view.total) list.ariaLabel = `${count(view.total)}${view.lost ? `, ${view.lost} not found` : ""}`;
      warn.hidden = view.lost === 0;
      need(showText, "Show note text", none);
      showText.setAttribute("aria-pressed", String(view.text));
      // Sharing and copying need the person's own notes.
      const noneOwn = view.own ? "" : ": no notes of your own yet";
      need(share, "Copy share link", noneOwn);
      need(copy, "Copy for agent", noneOwn);
      addingNow = view.adding;
      // (The style sheet leaves out what is not for reading.)
      const turned = bar.classList.contains("reading") !== view.reading || view.adding !== lastAdding;
      bar.classList.toggle("reading", view.reading);
      paintFold();
      handoff.ariaExpanded = String(view.menuOpen);
      for (const made of tools) {
        // (Also while a note's box is open: the tool is the next mark's. The colours wait, the open note's is its own.)
        made.setAttribute("aria-pressed", String(made.dataset.tool === view.tool));
      }
      for (const made of dots) {
        made.setAttribute("aria-pressed", String(made.dataset.color === view.color));
        made.disabled = view.busy;
      }
      // A key changed the tool (or the colour) while a tool button (or a colour dot) had the focus: the focus goes to
      // the one now chosen, so its ring does not sit on the old one beside the new one's pressed look. A focus
      // anywhere else (a field, undo, Done, the other row) stays where it is.
      const active = (bar.getRootNode() as Document | ShadowRoot).activeElement;
      const toolChanged = lastTool !== undefined && view.tool !== lastTool;
      if (toolChanged && active && tools.includes(active as HTMLButtonElement)) {
        tools.find((made) => made.dataset.tool === view.tool)?.focus({ preventScroll: true });
      } else if (!toolChanged && lastColor !== undefined && view.color !== lastColor && active && dots.includes(active as HTMLButtonElement)) {
        dots.find((made) => made.dataset.color === view.color)?.focus({ preventScroll: true });
      }
      lastTool = view.tool;
      lastColor = view.color;
      steps = view;
      paintHistory();
      tipKind = view.adding && !view.busy ? (view.tool === "highlight" ? "highlight" : view.tool === "select" ? "select" : "draw") : undefined;
      showTip();
      morph(before, turned);
      lastAdding = view.adding;
    },
    setButtons(shown) {
      const before = shape();
      // (A button already there stays, so a press or the focus on it is not lost when what it says changes.)
      const made = [...addons.children].filter((child) => child !== copy) as HTMLButtonElement[];
      const next = shown.map(({ name, label, run, icon: drawn, text, discs = [], on = false }) => {
        const each = made.find((child) => child.dataset.addon === name) ?? button("quiet addon", "", [], run);
        each.dataset.addon = name;
        each.dataset.icon = drawn ?? "plus";
        each.onclick = run;
        each.ariaLabel = each.title = label;
        each.classList.toggle("on", on);
        each.classList.toggle("bare", text === undefined && discs.length === 0);
        each.classList.toggle("people", discs.length > 0);
        each.replaceChildren(
          ...(discs.length === 0 && drawn ? [icon(doc, drawn)] : []),
          ...(discs.length
            ? [
                el(
                  doc,
                  "span",
                  { className: "discs" },
                  ...discs.map(({ text: letters, color }) => {
                    const disc = el(doc, "i", { className: "disc", textContent: letters });
                    disc.style.background = color;
                    return disc;
                  }),
                ),
              ]
            : []),
          // (Its text is a `span`: a bar that stands up leaves it out beside an icon or the discs.)
          ...(text === undefined ? [] : [el(doc, "span", { textContent: text })]),
        );
        return each;
      });
      // (Stale buttons go, and the new ones are put before `copy`, which is never taken out, so the focus on it is kept.
      // From the end, so a button that is already where it belongs is not moved, and keeps the focus it has.)
      for (const gone of made) if (!next.includes(gone)) gone.remove();
      let following: ChildNode = copy;
      for (let at = next.length - 1; at >= 0; at--) {
        const each = next[at] as HTMLButtonElement;
        if (each.nextSibling !== following) following.before(each);
        following = each;
      }
      // (A standing bar grows into a button that comes late; one that is there by the first frame is simply there.)
      morph(before, framed && upright);
    },
    setKeys(on, toggle) {
      // The keys are named in the tooltips, and only there (nothing is written under the icons, so the bar is one
      // height whether the shortcuts are on or not); with the shortcuts off the tooltips name no key.
      shortcuts = on;
      const named = (name: string, keys: string): string => (on ? `${name} (${keys})` : name);
      showTip();
      launcher.title = toggle ? named("Add note", toggle.label) : "Add note";
      // (Null takes the attribute off.)
      launcher.ariaKeyShortcuts = on && toggle ? toggle.aria : null;
      ADD_TOOLS.forEach(({ tool, label, key }, at) => {
        const made = tools[at] as HTMLButtonElement;
        // Select is also what any tool becomes while ⌘ (Ctrl) is held: the tooltip says so.
        made.title = on && tool === "select" ? `${label} (${key.toUpperCase()}, hold ${holdKey})` : named(label, key.toUpperCase());
        made.ariaLabel = label;
        made.ariaKeyShortcuts = on ? key.toUpperCase() : null;
      });
      COLORS.forEach(({ name }, at) => {
        const made = dots[at] as HTMLButtonElement;
        made.title = named(name, String(at + 1));
        made.ariaLabel = name;
        made.ariaKeyShortcuts = on ? String(at + 1) : null;
      });
      paintHistory();
      done.title = named("Done", "Esc");
      done.ariaKeyShortcuts = on ? ESCAPE_KEY : null;
    },
    focusTool(tool) {
      tools.find((made) => made.dataset.tool === tool)?.focus({ preventScroll: true });
    },
    flashCopied() {
      // The button's icon is a check for a moment (the name stays "Copy for agent"; the live region says it was copied).
      copy.replaceChildren(icon(doc, "check"), ai);
      copy.dataset.copied = "";
      win.clearTimeout(copiedTimer);
      copiedTimer = win.setTimeout(() => {
        copy.replaceChildren(icon(doc, "copy"), ai);
        delete copy.dataset.copied;
      }, 1500);
    },
    message: say,
    destroy() {
      win.clearTimeout(copiedTimer);
      win.clearTimeout(messageTimer);
      drag.destroy();
      win.removeEventListener("resize", recentre);
      sized?.disconnect();
      bar.remove();
      tip.remove();
      hint.remove();
    },
  };
}
