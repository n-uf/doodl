/**
 * The dock: one small bar at the bottom right that holds the overlay's controls, and turns into the drawing bar in
 * place while notes are being added.
 *
 * - idle, icons only (each control a square with its name as the accessible name and the tooltip): the grip, `[+]`
 *   (Add note, the one filled button), `[≡ N]` (the list, the count a small number on the icon; hidden at 0, with an
 *   amber dot when a note is not found), then, once there are notes, share (Copy share link, with the menu item's link
 *   icon: they do the same thing) and `[▾]` for the rest (replaced by `⋯` when there are no notes), then the add-ons'
 *   buttons, and last of all Copy for agent (the copy icon and "AI" on a tint, so it stands out as the hand-off
 *   without competing with the filled +; a check and "AI" for a moment after a click). It is the end of the bar, in the
 *   flat and the upright form alike, and so the last stop of the Tab order. The add-ons' buttons are for this idle bar
 *   only: the adding bar never shows them (an add-on's panel and what it shows on the page stay as they are), and they
 *   come back, in their place, when adding ends;
 * - "Show note text" (`[T]`, a switch with `aria-pressed`, off until the person turns it on; remembered per site) follows the
 *   list, for as long as there are notes: the comments are shown on the page beside the marks (see `note-label.ts`);
 * - key tips: while the shortcuts are on and so is the menu's "Show shortcut keys" (and the device has a pointer), the key
 *   of a control is written under its icon, always: the toggle key under `[+]` (as `comboLabel` writes it: ⌥⇧D on a Mac), the tool letters, the colour digits,
 *   "esc" under Done, and Undo and Redo's keys where they fit the button (⌘Z; elsewhere they are in the tooltip). The
 *   tooltips then keep the name only, and the line above the bar drops "Esc to finish" and says "hold ⌘ to select" (or
 *   "hold Ctrl"; Select's tooltip says "Select (hold ⌘)": see `hold.ts`). With "Show shortcut keys" off (the shortcuts
 *   still on) there are no captions: the tooltips name the keys ("Box (B)", "Done (Esc)", "Undo (⌘Z)") and the line above
 *   the bar says "Esc to finish" again. The bar is 56 px high whether they show or not (see `KEY_TIPS` in
 *   `overlay-css.ts`);
 * - minimized (the menu's "Minimize to a strip", remembered per site as `min`): while idle the bar is folded to a strip, 12 px
 *   wide and as high as the bar, flush against the side edge of the corner it is in (a top or bottom corner too: the
 *   left or the right edge) and at the bar's height there, inside the window's own scrollbar. One button, "Show notes",
 *   fills it; pressing it (Enter and Space too) shows the bar again, where it was (the place and the turn are kept).
 *   Adding shows the whole adding bar, by the toggle key as always, and Done folds it again, as it was before. The keys
 *   work as with the whole idle bar (they never looked at the bar), the marks, labels and boxes on the page are not
 *   touched, and a standing bar folds flat (and stands again when shown). No animation of its own;
 * - undo and redo (`[↶] [↷]`, icon buttons) follow the `[+]` in the idle bar and come before `[Done]` in the adding one:
 *   greyed (`aria-disabled`, still focusable, so their tooltip can be read) when there is nothing to undo or redo,
 *   and named for the step they act on ("Undo: delete note 3");
 * - adding: the tools Select, Highlight, Box, Oval and Pen (icon buttons, one pressed), the six colour dots (one
 *   pressed, the colour of the tool chosen), undo and redo, and `[Done]`; the hint above says what to do.
 * - At its left is the grip (2 x 3 dots). The bar moves by the grip or by any empty part of it (padding, gaps,
 *   dividers), never by a button. On release it snaps to a corner: a bar within 48 px of that corner's default margin
 *   (16 px) on BOTH sides goes to the margin, and otherwise stays where it was dropped, remembered as the nearest corner
 *   plus an offset, so a window resize keeps it in the same relative spot. The place is the person's (`DockPlace.onPlace`
 *   stores it); the site's default is one of the four corners. Double-clicking the grip, or Home or Enter on it, puts it back
 *   (flat, in the default corner). The column of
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
import { ESCAPE_KEY, action, comboLabel, isApple } from "./ui";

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
  /** The arrow (or the `⋯`) was pressed: open or close the hand-off menu. */
  menu(): void;
  done(): void;
  tool(tool: AddTool): void;
  color(color: string): void;
  dismissHint(): void;
  /** The strip a minimized dock folds to was pressed: show the dock again. */
  show(): void;
}

/** What the bar shows. */
export interface DockView {
  adding: boolean;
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
  readonly more: HTMLButtonElement;
  /** The button of the strip a minimized dock folds to (shown only then). */
  readonly strip: HTMLButtonElement;
  /** Fold the idle dock to a strip at its side edge, or show it again; the adding bar is always whole. */
  setMinimized(on: boolean): void;
  update(view: DockView): void;
  /** The add-ons' buttons (see `addons.ts`). */
  setButtons(buttons: readonly (AddonButton & { name: string })[]): void;
  /**
   * Tooltips and `aria-keyshortcuts`: with the shortcuts off they say no key. `toggle` is the toggle key as written and
   * as `aria-keyshortcuts` writes it. `tips` (default true) writes the keys under the icons; false names them in the
   * tooltips instead (and the bar keeps its height).
   */
  setKeys(on: boolean, toggle?: { label: string; aria: string }, switchable?: boolean, tips?: boolean): void;
  /** The pressed tool button takes the focus (the keys work from there). */
  focusTool(tool: AddTool): void;
  /** "Copy for agent" says "Copied" for a moment. */
  flashCopied(): void;
  /** Say something above the bar for `ms`. */
  message(text: string, ms?: number): void;
  destroy(): void;
}

const TIPS: Record<"draw" | "highlight" | "select", string> = {
  draw: "Draw around what should change",
  highlight: "Select text to highlight",
  select: "Drag a mark to move its note · drag a number to move only the number",
};
/** Said after the tip while no "esc" is written under Done: with the shortcuts off, on a device with a keyboard (a touch-only one has no Esc to press). */
const ESC_TAIL = " · Esc to finish";

const count = (n: number): string => `${n} ${n === 1 ? "note" : "notes"}`;

export function createDock(doc: Document, handlers: DockHandlers, place: DockPlace): Dock {
  const win = doc.defaultView as Window;
  const button = (className: string, label: string, children: Node[], onclick: () => void): HTMLButtonElement => {
    const made = el<HTMLButtonElement>(doc, "button", { type: "button", className, onclick }, ...children);
    if (label) made.setAttribute("aria-label", label);
    return made;
  };

  // The key tip: the control's key under its icon, always (see `setKeys`). A caption, hidden from a screen reader (the
  // button's `aria-keyshortcuts` says it) and empty, so hidden, while the shortcuts are off.
  const keyTip = (): HTMLSpanElement => {
    const made = el<HTMLSpanElement>(doc, "span", { className: "key", hidden: true });
    made.setAttribute("aria-hidden", "true");
    return made;
  };
  const showKey = (tip: HTMLSpanElement, text: string): void => {
    tip.textContent = text;
    tip.hidden = !text;
  };

  // ── Idle: icons only, each a square button with its name as the accessible name and the tooltip ──
  const launcherKey = keyTip();
  const launcher = button("primary launcher", "Add note", [icon(doc, "plus"), launcherKey], handlers.add);
  // Undo and redo, one pair in the idle bar and one in the adding bar. Greyed with `aria-disabled` (not `disabled`): they
  // stay focusable and keep their tooltip, and a press does nothing.
  const historyKeys = { undo: [] as HTMLSpanElement[], redo: [] as HTMLSpanElement[] };
  const historyButton = (name: "undo" | "redo", press: () => void): HTMLButtonElement => {
    const tip = keyTip();
    historyKeys[name].push(tip);
    const made: HTMLButtonElement = button(`quiet ${name}`, "", [icon(doc, name), tip], () => {
      if (made.getAttribute("aria-disabled") !== "true") press();
    });
    return made;
  };
  const history = [
    { undo: historyButton("undo", handlers.undo), redo: historyButton("redo", handlers.redo) },
    { undo: historyButton("undo", handlers.undo), redo: historyButton("redo", handlers.redo) },
  ] as const;
  const undoButtons = history.map((pair) => pair.undo);
  const redoButtons = history.map((pair) => pair.redo);
  // The count is a small number on the list icon; the amber dot at the other corner says a note is not found.
  const listText = el<HTMLSpanElement>(doc, "span", { className: "count" });
  const warn = el<HTMLElement>(doc, "i", { className: "warn" });
  const list = button("quiet notes-list", "", [icon(doc, "list"), listText, warn], handlers.list);
  list.title = "Notes on this page";
  // "Show note text": a switch (pressed while the comments are on the page), next to the list, for as long as there are notes.
  const showText = button("quiet show-text", "Show note text", [icon(doc, "text")], handlers.text);
  showText.title = "Show note text";
  // The same icon as the menu's "Copy share link": the two do the same thing.
  const share = button("quiet share", "Copy share link", [icon(doc, "link")], handlers.share);
  share.title = "Copy share link";
  // Copy for agent: the copy icon and the word "AI" (hidden from a screen reader: the name says it) on a tint.
  const ai = el<HTMLSpanElement>(doc, "span", { className: "ai", textContent: "AI" });
  ai.setAttribute("aria-hidden", "true");
  const copy = button("quiet copy", "Copy for agent", [icon(doc, "copy"), ai], handlers.copy);
  copy.title = "Copy for agent";
  const handoff = button("quiet handoff", "More ways to share", [icon(doc, "chevron")], handlers.menu);
  handoff.title = "More ways to share";
  const more = button("quiet more", "More", [icon(doc, "more")], handlers.menu);
  more.title = "More";
  for (const opener of [handoff, more]) {
    opener.setAttribute("aria-haspopup", "menu");
    opener.setAttribute("aria-expanded", "false");
  }
  const idle = el<HTMLDivElement>(doc, "div", { className: "group idle" }, launcher, history[0].undo, history[0].redo, list, showText, share, handoff, more);

  // ── Adding ──
  /** A note's box is open (the view's `busy`): a click on a tool takes no focus, so the caret stays in the box's field. */
  let writing = false;
  const toolKeys = ADD_TOOLS.map(keyTip);
  const tools = ADD_TOOLS.map(({ tool, icon: name }, at) => {
    const made = button("tool", "", [icon(doc, name), toolKeys[at] as HTMLSpanElement], () => handlers.tool(tool));
    made.dataset.tool = tool;
    // (Cancelling the press keeps the focus where it is in every browser: Safari and Firefox on macOS give a clicked button
    // none at all, Chromium gives it, and either way the next letters typed must reach the field.)
    made.addEventListener("mousedown", (event) => writing && event.preventDefault());
    return made;
  });
  const dotKeys = COLORS.map(keyTip);
  const dots = COLORS.map(({ value }, at) => {
    const made = el<HTMLButtonElement>(doc, "button", { type: "button", className: "swatch", onclick: () => handlers.color(value) }, dotKeys[at] as HTMLSpanElement);
    made.style.setProperty("--c", value);
    made.dataset.color = value;
    return made;
  });
  const done = action(doc, "Done", { kind: "primary", name: "done", onclick: handlers.done });
  done.dataset.action = "done";
  const doneKey = keyTip();
  done.append(doneKey);
  const rule = (): HTMLElement => el(doc, "i", { className: "rule" });
  const colors = el<HTMLDivElement>(doc, "div", { className: "swatches" }, ...dots);
  colors.setAttribute("role", "group");
  colors.setAttribute("aria-label", "Colour");
  const adding = el<HTMLDivElement>(doc, "div", { className: "group adding" }, ...tools, rule(), colors, rule(), history[1].undo, history[1].redo, done);

  // The tail of the idle bar: the add-ons' buttons, then Copy for agent, the very last control (the add-ons' buttons are
  // replaced as they change, `copy` stays at the end). The adding bar has none of it.
  const addons = el<HTMLDivElement>(doc, "div", { className: "group addons", hidden: true }, copy);
  let addonCount = 0;
  let ownNotes = 0;
  /** The adding bar is the one shown (the tail is for the idle bar only). */
  let addingNow = false;
  /** The person minimized the dock; it is folded to the strip while it is idle (the adding bar is whole whatever this says). */
  let minimized = false;
  const folded = (): boolean => minimized && !addingNow;
  /** The tail shows in the idle bar, when there is an add-on's button or a note to copy; `with-addons` lets an add-on's room wrap it to a second row. */
  const paintTail = (): void => {
    addons.hidden = addingNow || (addonCount === 0 && ownNotes === 0);
    bar.classList.toggle("with-addons", addonCount > 0 && !addingNow && !folded());
  };
  /** The bar is a strip, or whole. */
  const paintFold = (): void => {
    bar.classList.toggle("min", folded());
    strip.hidden = !folded();
    paintTail();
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
  let messageTimer: number | undefined;
  let copiedTimer: number | undefined;
  let tipKind: keyof typeof TIPS | undefined;
  /** The key that makes any tool Select while it is held (`hold.ts`): ⌘ on a Mac, Ctrl elsewhere. */
  const holdKey = isApple(win) ? "⌘" : "Ctrl";
  const showTip = (): void => {
    const touchOnly = win.matchMedia?.("(hover: none) and (pointer: coarse)").matches === true;
    // (With the keys on, a drawing tool's line says the spring-loaded Select; Select's own line is what it does.)
    // (With the keys on but no captions under the icons, "Esc to finish" is said here again: nothing else names it.)
    const hold = shortcuts && tipKind !== "select" ? ` · hold ${holdKey} to select` : "";
    const tail = touchOnly ? "" : hold + (captions() ? "" : ESC_TAIL);
    tip.textContent = said ?? (tipKind ? TIPS[tipKind] + tail : "");
    tip.hidden = !tip.textContent;
  };

  // Undo and redo: the key under the icon in the adding bar only, and only where it fits the button's width (⌘Z, ⇧⌘Z on
  // a Mac). At rest the keys work only with the focus inside the overlay, so a caption there would promise what often
  // does not happen, and elsewhere "Ctrl+Z" is wider than the 36 px button: in both cases the key is in the tooltip
  // ("Undo: delete note 3 (Ctrl+Z)"). `historyKeys` and the buttons are [idle, adding].
  const apple = isApple(win);
  const historyLabels = { undo: apple ? comboLabel("Meta+Z", true) : "Ctrl+Z", redo: apple ? comboLabel("Shift+Meta+Z", true) : "Ctrl+Shift+Z" };
  const historyNames = { undo: "Undo", redo: "Redo" };
  /** The shortcuts are on; and whether the person wants their keys written under the icons (`tips`: they are named in the tooltips when not). */
  let shortcuts = false;
  let tips = true;
  const captions = (): boolean => shortcuts && tips;
  const paintHistory = (): void => {
    for (const kind of ["undo", "redo"] as const) {
      const label = historyLabels[kind];
      (kind === "undo" ? undoButtons : redoButtons).forEach((made, at) => {
        const inline = captions() && at === 1 && label.length <= 4;
        showKey(historyKeys[kind][at] as HTMLSpanElement, inline ? label : "");
        made.title = shortcuts && !inline ? `${historyNames[kind]} (${label})` : historyNames[kind];
      });
    }
  };

  const reduced = (): boolean => win.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  let lastAdding = false;
  let lastTool: AddTool | undefined;
  let lastColor: string | undefined;
  /** The bar is growing or shrinking into the other variant (its width is the animation's until it ends). */
  let growing = false;

  // ── Where the bar is ──
  const { stack, home } = place;
  let spot: DockSpot = place.saved ?? home;
  /** The bar's size as last seen: a hidden bar (the import panel stands in its place) has none to measure. */
  const size = { width: 300, height: 56 };
  const measure = (): void => {
    if (bar.offsetWidth) [size.width, size.height] = [bar.offsetWidth, bar.offsetHeight];
  };
  const isHome = (s: DockSpot): boolean => s.up !== true && s.corner === home.corner && s.dx === home.dx && s.dy === home.dy;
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
    if (growing || !bar.offsetWidth) return upright;
    const lying = !bar.classList.contains("up");
    if (lying) bar.classList.add("up");
    const need = bar.offsetHeight;
    if (lying) bar.classList.remove("up");
    return need + 2 * SCREEN_MARGIN <= height;
  };
  /**
   * A standing column is as wide as its key letters need (they are set by the label, so by the font and the platform:
   * "⌘Z" beside an icon, "Ctrl+Alt+Shift+D" under the +): the bar's own group gets the width of the widest one, and none
   * where there are no letters on show (the shortcuts off, or a touch-only device) or the bar lies flat.
   */
  const fit = (): void => {
    for (const group of [idle, adding]) {
      group.style.minWidth = "";
      if (!upright || group.hidden) continue;
      const at = group.getBoundingClientRect().left;
      let need = 0;
      for (const key of Array.from(group.querySelectorAll<HTMLElement>(".key"))) {
        if (key.hidden || !key.offsetWidth) continue;
        // Under a button (+ and Done): centred, so as wide as the letters. Beside an icon: from the column's left edge to the letters' right end, and a few px more.
        need = Math.max(need, key.closest(".launcher, .done") ? key.offsetWidth : key.getBoundingClientRect().right - at + 4);
      }
      if (need > 0) group.style.minWidth = `${Math.ceil(need)}px`;
    }
  };
  /** Stand the bar up or lay it down by `spot.up` and the room; the toolbar's `aria-orientation` follows. */
  const orient = (): void => {
    // (A strip is flat: the person's choice to stand the bar up is kept, and it stands again when the bar is shown.)
    upright = !folded() && standsUp();
    bar.classList.toggle("up", upright);
    bar.setAttribute("aria-orientation", upright ? "vertical" : "horizontal");
    fit();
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
  /** Put the bar, and the column of panels that goes with it, at `spot`. */
  function apply(): void {
    // (The spot is the person's; what is drawn is kept on the screen, so a window that is small for a while does not move it for good.)
    // (A strip is flush against the side edge of the corner the bar is in, at the bar's height there.)
    const placed = isHome(spot) ? spot : kept(spot);
    const shown = folded() ? { ...placed, dx: 0 } : placed;
    const { top, left } = sides(shown);
    const px = (n: number): string => `${n}px`;
    Object.assign(bar.style, { top: top ? px(shown.dy) : "auto", bottom: top ? "auto" : px(shown.dy), left: left ? px(shown.dx) : "auto", right: left ? "auto" : px(shown.dx) });
    // (The side a standing bar is on: its arrow points to the middle of the page, where the menu opens.)
    bar.dataset.side = left ? "left" : "right";
    const { width, height } = viewportSize(doc);
    // The column of panels is no taller than the room the bar leaves (the menu, which scrolls, takes the rest: a window
    // a few hundred px high does not cut its top row off).
    const roomFor = (taken: number): string => px(Math.max(0, height - taken - SCREEN_MARGIN));
    if (upright) {
      // The panels: beside the bar on the side of the middle of the page, from the bar's own end (top or bottom) towards
      // the other end, and no wider than the window leaves room for.
      const beside = shown.dx + size.width + 8;
      Object.assign(stack.style, {
        top: top ? px(shown.dy) : "auto",
        bottom: top ? "auto" : px(shown.dy),
        left: left ? px(beside) : "auto",
        right: left ? "auto" : px(beside),
        maxWidth: px(Math.max(0, width - beside - SCREEN_MARGIN)),
        maxHeight: roomFor(shown.dy),
        flexDirection: top ? "column" : "column-reverse",
        alignItems: left ? "flex-start" : "flex-end",
      });
    } else {
      // The panels: beside the bar on its inner side (above a bar at the bottom, below one at the top), lined up with its
      // outer edge, and no wider than the window leaves room for.
      const reach = Math.min(340, width - 32);
      const edge = clampTo(shown.dx, SCREEN_MARGIN, Math.max(SCREEN_MARGIN, width - SCREEN_MARGIN - reach));
      const gap = `${shown.dy + size.height + 8}px`;
      Object.assign(stack.style, {
        top: top ? gap : "auto",
        bottom: top ? "auto" : gap,
        left: left ? px(edge) : "auto",
        right: left ? "auto" : px(edge),
        maxWidth: "",
        maxHeight: roomFor(shown.dy + size.height + 8),
        flexDirection: top ? "column" : "column-reverse",
        alignItems: left ? "flex-start" : "flex-end",
      });
    }
    place.moved?.();
  }
  /** The bar stands up or lies down by the room, and what it is drawn at is kept on the screen: after the window or the bar changed size. */
  const reclamp = (): void => {
    orient();
    measure();
    apply();
  };
  // A resize can leave the screen (a bar that was put near an edge), wrap the bar into two rows (a narrow window: it gets
  // taller, and the panels beside it must follow) and take or give the room a standing bar needs.
  win.addEventListener("resize", reclamp, { passive: true });
  // The bar's own size (it has none until it is on the page: a standing bar is measured then; fonts, a wrapped row, the
  // keys' captions change it too): what sits by it is put again. (Not while it grows: its size is then the animation's.)
  const Observer = (win as Window & typeof globalThis).ResizeObserver;
  const sized = Observer
    ? new Observer(() => {
        if (!growing) reclamp();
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
    reclamp();
    place.onPlace(next && !isHome(next) ? next : undefined);
    glide(from);
  };
  const reset = (): void => settle(bar.getBoundingClientRect(), undefined);
  let started: DockSpot = spot;
  let origin: DOMRect;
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
      measure();
      started = spot;
      origin = bar.getBoundingClientRect();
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
      settle(dropped, kept({ ...spot, dx: snapX ? MARGIN : spot.dx, dy: snapY ? MARGIN : spot.dy }));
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

  return {
    bar,
    grip,
    tip,
    hint,
    launcher,
    list,
    handoff,
    more,
    strip,
    setMinimized(on) {
      if (on === minimized) return;
      minimized = on;
      paintFold();
      // (No animation: the strip and the bar are one element, so it is the same for reduced motion.)
      reclamp();
    },
    update(view) {
      const before = { width: bar.offsetWidth, height: bar.offsetHeight, up: upright };
      writing = view.busy;
      idle.hidden = view.adding;
      adding.hidden = !view.adding;
      bar.setAttribute("aria-label", view.adding ? "Add a note" : "Notes");
      listText.textContent = view.total > 99 ? "99+" : String(view.total);
      list.hidden = view.total === 0;
      list.setAttribute("aria-label", `${count(view.total)}${view.lost ? `, ${view.lost} not found` : ""}`);
      warn.hidden = view.lost === 0;
      showText.hidden = view.total === 0;
      showText.setAttribute("aria-pressed", String(view.text));
      // Sharing and copying need the person's own notes.
      share.hidden = handoff.hidden = copy.hidden = view.own === 0;
      ownNotes = view.own;
      addingNow = view.adding;
      paintFold();
      more.hidden = view.own > 0;
      for (const opener of [handoff, more]) opener.setAttribute("aria-expanded", String(view.menuOpen));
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
      for (const [buttons, step, verb] of [
        [undoButtons, view.undo, "Undo"],
        [redoButtons, view.redo, "Redo"],
      ] as const) {
        const name = step ? `${verb}: ${step}` : verb;
        historyNames[verb === "Undo" ? "undo" : "redo"] = name;
        for (const made of buttons) {
          made.setAttribute("aria-disabled", String(!step));
          made.setAttribute("aria-label", name);
        }
      }
      paintHistory();
      tipKind = view.adding && !view.busy ? (view.tool === "highlight" ? "highlight" : view.tool === "select" ? "select" : "draw") : undefined;
      showTip();
      // The bar grows in place (to the left when the dock sits at the right edge; down or up when it stands), unless the
      // person asks for less motion. (The other variant may fit the window differently: a bar that changes form grows
      // nowhere, it is simply drawn in its new form.)
      orient();
      const after = { width: bar.offsetWidth, height: bar.offsetHeight };
      const [from, to] = upright ? [before, after] : [{ width: before.width }, { width: after.width }];
      const changed = upright ? before.width !== after.width || before.height !== after.height : before.width !== after.width;
      if (view.adding !== lastAdding && changed && before.width && after.width && before.up === upright && !reduced() && bar.animate) {
        // The panels beside the bar are put by the size it will have, not by the one it passes through.
        reclamp();
        // (And the add-ons' buttons go to a second row, if they do, only at that size.)
        bar.style.overflow = "hidden";
        bar.style.flexWrap = "nowrap";
        growing = true;
        const px = (size: { width?: number; height?: number }) => ({ ...(size.width === undefined ? {} : { width: `${size.width}px` }), ...(size.height === undefined ? {} : { height: `${size.height}px` }) });
        const animation = bar.animate([px(from), px(to)], { duration: 200, easing: "ease-out" });
        // The bar's size is read once it has grown (while it grows, its width is the animation's), and only then a bar
        // that was put near an edge is brought back on screen.
        const grown = (): void => {
          bar.style.overflow = "";
          bar.style.flexWrap = "";
          growing = false;
          reclamp();
        };
        animation.onfinish = grown;
        animation.oncancel = grown;
      }
      lastAdding = view.adding;
      // The bar changed size, so a bar that was put near an edge may stick out now.
      if (!growing) reclamp();
    },
    setButtons(shown) {
      // (A button already there stays, so a press or the focus on it is not lost when what it says changes.)
      const made = [...addons.children].filter((child) => child !== copy) as HTMLButtonElement[];
      const next = shown.map(({ name, label, run, icon: drawn, text, discs = [], on = false }) => {
        const each = made.find((child) => child.dataset.addon === name) ?? button("quiet addon", "", [], run);
        each.dataset.addon = name;
        each.onclick = run;
        each.title = label;
        each.setAttribute("aria-label", label);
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
      if (next.length !== made.length || next.some((each, at) => each !== made[at])) addons.replaceChildren(...next, copy);
      addonCount = shown.length;
      paintTail();
      if (!growing) reclamp();
    },
    setKeys(on, toggle, switchable = true, shown = true) {
      // The keys are written under the icons (the `key` captions), so the tooltips keep the name only; the bar's `keys`
      // class sets the icons up for the captions (and, with none, centres them again at the same bar height). A
      // person's switch can turn them on again, so the bar keeps its height whether they show or not; where the site
      // turned them off for good (`switchable` false: `no-keys`) there is nothing to keep room for. With the shortcuts
      // on and the captions off (`shown` false: the person's "Show shortcut keys") the keys are named in the tooltips
      // instead, and the line above the bar says "Esc to finish" again, so they can still be found.
      shortcuts = on;
      tips = shown;
      const written = captions();
      const named = (name: string, keys: string): string => (on && !written ? `${name} (${keys})` : name);
      bar.classList.toggle("keys", written);
      bar.classList.toggle("no-keys", !switchable);
      showTip();
      launcher.title = toggle ? named("Add note", toggle.label) : "Add note";
      showKey(launcherKey, written && toggle ? toggle.label : "");
      launcherKey.classList.toggle("long", launcherKey.textContent.length > 11);
      if (on && toggle) launcher.setAttribute("aria-keyshortcuts", toggle.aria);
      else launcher.removeAttribute("aria-keyshortcuts");
      ADD_TOOLS.forEach(({ tool, label, key }, at) => {
        const made = tools[at] as HTMLButtonElement;
        // Select is also what any tool becomes while ⌘ (Ctrl) is held: the tooltip says so (the key under the icon is V).
        made.title = on && tool === "select" ? (written ? `${label} (hold ${holdKey})` : `${label} (${key.toUpperCase()}, hold ${holdKey})`) : named(label, key.toUpperCase());
        showKey(toolKeys[at] as HTMLSpanElement, written ? key.toUpperCase() : "");
        made.setAttribute("aria-label", label);
        if (on) made.setAttribute("aria-keyshortcuts", key.toUpperCase());
        else made.removeAttribute("aria-keyshortcuts");
      });
      COLORS.forEach(({ name }, at) => {
        const made = dots[at] as HTMLButtonElement;
        made.title = named(name, String(at + 1));
        showKey(dotKeys[at] as HTMLSpanElement, written ? String(at + 1) : "");
        made.setAttribute("aria-label", name);
        if (on) made.setAttribute("aria-keyshortcuts", String(at + 1));
        else made.removeAttribute("aria-keyshortcuts");
      });
      paintHistory();
      // Undo: Ctrl or ⌘ with Z; redo: with Shift too, and Ctrl+Y where that is not a Mac.
      const undoKeys = "Control+Z Meta+Z";
      const redoKeys = `Control+Shift+Z Meta+Shift+Z${isApple(win) ? "" : " Control+Y"}`;
      for (const [buttons, keys] of [
        [undoButtons, undoKeys],
        [redoButtons, redoKeys],
      ] as const) {
        for (const made of buttons) {
          if (on) made.setAttribute("aria-keyshortcuts", keys);
          else made.removeAttribute("aria-keyshortcuts");
        }
      }
      done.title = named("Done", "Esc");
      showKey(doneKey, written ? "esc" : "");
      if (on) done.setAttribute("aria-keyshortcuts", ESCAPE_KEY);
      else done.removeAttribute("aria-keyshortcuts");
      // (A narrow bar wraps, and a standing one is as wide as its letters: the tips change its size, so the panels' places are worked out again.)
      if (!growing) reclamp();
    },
    focusTool(tool) {
      tools.find((made) => made.dataset.tool === tool)?.focus({ preventScroll: true });
    },
    flashCopied() {
      // The button's icon is a check for a moment (the name stays "Copy for agent"; the live region says it was copied).
      copy.replaceChildren(icon(doc, "check"), ai);
      copy.dataset.copied = "";
      if (copiedTimer !== undefined) win.clearTimeout(copiedTimer);
      copiedTimer = win.setTimeout(() => {
        copy.replaceChildren(icon(doc, "copy"), ai);
        delete copy.dataset.copied;
        copiedTimer = undefined;
      }, 1500);
    },
    message(text, ms = 4000) {
      said = text;
      showTip();
      if (messageTimer !== undefined) win.clearTimeout(messageTimer);
      messageTimer = win.setTimeout(() => {
        said = undefined;
        showTip();
      }, ms);
    },
    destroy() {
      if (copiedTimer !== undefined) win.clearTimeout(copiedTimer);
      if (messageTimer !== undefined) win.clearTimeout(messageTimer);
      drag.destroy();
      win.removeEventListener("resize", reclamp);
      sized?.disconnect();
      bar.remove();
      tip.remove();
      hint.remove();
    },
  };
}
