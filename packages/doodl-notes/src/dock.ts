/**
 * The dock: one small bar at the bottom right that holds the overlay's controls, and turns into the drawing bar in
 * place while notes are being added.
 *
 * - idle, icons only (each control a square with its name as the accessible name and the tooltip): the grip, `[+]`
 *   (Add note, the one filled button), `[≡ N]` (the list, the count a small number on the icon; hidden at 0, with an
 *   amber dot when a note is not found), then, once there are notes, share (Copy share link, with the menu item's link
 *   icon: they do the same thing), Copy for agent (the copy icon and "AI" on a tint, so it stands out as the hand-off
 *   without competing with the filled +; a check and "AI" for a moment after a click) and `[▾]` for the rest (replaced
 *   by `⋯` when there are no notes);
 * - "Show note text" (`[T]`, a switch with `aria-pressed`, off until the person turns it on; remembered per site) follows the
 *   list, for as long as there are notes: the comments are shown on the page beside the marks (see `note-label.ts`);
 * - undo and redo (`[↶] [↷]`, icon buttons) follow the `[+]` in the idle bar and come before `[Done]` in the adding one:
 *   greyed (`aria-disabled`, still focusable, so their tooltip can be read) when there is nothing to undo or redo,
 *   and named for the step they act on ("Undo: delete note 3");
 * - adding: the tools Select, Highlight, Box, Oval and Pen (icon buttons, one pressed), the six colour dots (one
 *   pressed, the colour of the tool chosen), undo and redo, and `[Done]`; the hint above says what to do.
 * - At its left is the grip (2 x 3 dots). The bar moves by the grip or by any empty part of it (padding, gaps,
 *   dividers), never by a button. On release it snaps to a corner: a bar within 48 px of that corner's default margin
 *   (16 px) on BOTH sides goes to the margin, and otherwise stays where it was dropped, remembered as the nearest corner
 *   plus an offset, so a window resize keeps it in the same relative spot. The place is the person's (`DockPlace.onPlace`
 *   stores it); the site's default is one of the four corners. Double-clicking the grip, or Home or Enter on it, puts it back. The column of
 *   panels (`stack`: the tip, hint, menu, list, import panel and toast) is anchored to the bar in whatever corner it is
 *   in and opens away from the screen's edge.
 *
 * This module is the look and the buttons; what they do is the overlay's (`DockHandlers`). `update` takes the whole
 * state to show, so the bar never drifts from it.
 */

import { clampTo, draggable, gripFor, SCREEN_MARGIN, viewportSize } from "./drag";
import { el } from "./dom";
import { icon } from "./icons";
import type { IconName } from "./icons";
import { COLORS } from "./palette";
import type { DockSpot } from "./settings";
import { ESCAPE_KEY, action, isApple } from "./ui";

/** The default margin of a corner (px), and how near to it a dropped bar is pulled to it. */
const MARGIN = 16;
const SNAP = 48;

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
  update(view: DockView): void;
  /** Tooltips and `aria-keyshortcuts`: with the shortcuts off they say no key. `toggle` is the toggle key as written and as `aria-keyshortcuts` writes it. */
  setKeys(on: boolean, toggle?: { label: string; aria: string }): void;
  /** The pressed tool button takes the focus (the keys work from there). */
  focusTool(tool: AddTool): void;
  /** "Copy for agent" says "Copied" for a moment. */
  flashCopied(): void;
  /** Say something above the bar for `ms`. */
  message(text: string, ms?: number): void;
  destroy(): void;
}

const TIPS: Record<"draw" | "highlight" | "select", string> = {
  draw: "Draw around what should change · Esc to finish",
  highlight: "Select text to highlight · Esc to finish",
  select: "Click a mark to move or resize it · Esc to finish",
};

const count = (n: number): string => `${n} ${n === 1 ? "note" : "notes"}`;

export function createDock(doc: Document, handlers: DockHandlers, place: DockPlace): Dock {
  const win = doc.defaultView as Window;
  const button = (className: string, label: string, children: Node[], onclick: () => void): HTMLButtonElement => {
    const made = el<HTMLButtonElement>(doc, "button", { type: "button", className, onclick }, ...children);
    if (label) made.setAttribute("aria-label", label);
    return made;
  };

  // ── Idle: icons only, each a square button with its name as the accessible name and the tooltip ──
  const launcher = button("primary launcher", "Add note", [icon(doc, "plus")], handlers.add);
  // Undo and redo, one pair in the idle bar and one in the adding bar. Greyed with `aria-disabled` (not `disabled`): they
  // stay focusable and keep their tooltip, and a press does nothing.
  const historyButton = (name: "undo" | "redo", press: () => void): HTMLButtonElement => {
    const made: HTMLButtonElement = button(`quiet ${name}`, "", [icon(doc, name)], () => {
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
  const split = el<HTMLDivElement>(doc, "div", { className: "split" }, copy, handoff);
  const more = button("quiet more", "More", [icon(doc, "more")], handlers.menu);
  more.title = "More";
  for (const opener of [handoff, more]) {
    opener.setAttribute("aria-haspopup", "menu");
    opener.setAttribute("aria-expanded", "false");
  }
  const idle = el<HTMLDivElement>(doc, "div", { className: "group" }, launcher, history[0].undo, history[0].redo, list, showText, share, split, more);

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
  const adding = el<HTMLDivElement>(doc, "div", { className: "group" }, ...tools, rule(), colors, rule(), history[1].undo, history[1].redo, done);

  const grip = gripFor(doc, "Move the notes bar", true);
  const bar = el<HTMLDivElement>(doc, "div", { className: "dock" }, grip, idle, adding);
  bar.setAttribute("role", "toolbar");

  const tip = el<HTMLDivElement>(doc, "div", { className: "tip", hidden: true });
  const hint = el<HTMLDivElement>(doc, "div", { className: "hint", hidden: true }, el(doc, "span", { textContent: "Mark what should change on this page, then copy it for your coding agent." }));
  hint.setAttribute("role", "region");
  hint.setAttribute("aria-label", "First steps");
  hint.append(action(doc, "Got it", { name: "got-it", onclick: handlers.dismissHint }));

  let said: string | undefined;
  let messageTimer: number | undefined;
  let copiedTimer: number | undefined;
  let tipText = "";
  const showTip = (): void => {
    tip.textContent = said ?? tipText;
    tip.hidden = !tip.textContent;
  };

  const reduced = (): boolean => win.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  let lastAdding = false;
  /** The bar is growing or shrinking into the other variant (its width is the animation's until it ends). */
  let growing = false;

  // ── Where the bar is ──
  const { stack, home } = place;
  let spot: DockSpot = place.saved ?? home;
  /** The bar's size as last seen: a hidden bar (the import panel stands in its place) has none to measure. */
  const size = { width: 300, height: 44 };
  const measure = (): void => {
    if (bar.offsetWidth) [size.width, size.height] = [bar.offsetWidth, bar.offsetHeight];
  };
  const isHome = (s: DockSpot): boolean => s.corner === home.corner && s.dx === home.dx && s.dy === home.dy;
  const sides = (s: DockSpot): { top: boolean; left: boolean } => ({ top: s.corner.startsWith("top"), left: s.corner.endsWith("left") });
  /** Keep a spot's offsets on screen (8 px margin). */
  const kept = (s: DockSpot): DockSpot => {
    const { width, height } = viewportSize(doc);
    return { corner: s.corner, dx: clampTo(s.dx, SCREEN_MARGIN, width - size.width - SCREEN_MARGIN), dy: clampTo(s.dy, SCREEN_MARGIN, height - size.height - SCREEN_MARGIN) };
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
    const { top, left } = sides(spot);
    const px = (n: number): string => `${n}px`;
    Object.assign(bar.style, { top: top ? px(spot.dy) : "auto", bottom: top ? "auto" : px(spot.dy), left: left ? px(spot.dx) : "auto", right: left ? "auto" : px(spot.dx) });
    // The panels: beside the bar on its inner side (above a bar at the bottom, below one at the top), lined up with its
    // outer edge, and no wider than the window leaves room for.
    const { width } = viewportSize(doc);
    const reach = Math.min(340, width - 32);
    const edge = clampTo(spot.dx, SCREEN_MARGIN, Math.max(SCREEN_MARGIN, width - SCREEN_MARGIN - reach));
    const gap = `${spot.dy + size.height + 8}px`;
    Object.assign(stack.style, {
      top: top ? gap : "auto",
      bottom: top ? "auto" : gap,
      left: left ? px(edge) : "auto",
      right: left ? "auto" : px(edge),
      flexDirection: top ? "column" : "column-reverse",
      alignItems: left ? "flex-start" : "flex-end",
    });
    place.moved?.();
  }
  /** The bar's spot, kept on screen: after the window or the bar changed size. */
  const reclamp = (): void => {
    measure();
    if (!isHome(spot)) spot = kept(spot);
    apply();
  };
  // A resize listener only while the bar is not at the site's default place (a default place cannot leave the screen).
  let watching = false;
  const watch = (): void => {
    if (watching === !isHome(spot)) return;
    watching = !watching;
    win[watching ? "addEventListener" : "removeEventListener"]("resize", reclamp, { passive: true });
  };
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
    watch();
    place.onPlace(next && !isHome(next) ? next : undefined);
    glide(from);
  };
  const reset = (): void => settle(bar.getBoundingClientRect(), undefined);
  let started: DockSpot = spot;
  let origin: DOMRect;
  const drag = draggable(bar, {
    // Any empty part of the bar: padding, gaps, dividers, the grip. Not a button.
    grab: (target) => !target.closest("button"),
    keys: grip,
    begin() {
      measure();
      started = spot;
      origin = bar.getBoundingClientRect();
    },
    move(dx, dy) {
      const { width, height } = viewportSize(doc);
      const left = clampTo(origin.left + dx, SCREEN_MARGIN, width - origin.width - SCREEN_MARGIN);
      const top = clampTo(origin.top + dy, SCREEN_MARGIN, height - origin.height - SCREEN_MARGIN);
      spot = spotAt(left, top);
      apply();
    },
    end(by) {
      // Dropped near a corner (within the snap distance of its margin on BOTH sides): pulled to that corner. Anywhere
      // else it stays where it was dropped, as the nearest corner and an offset. (An arrow key's small step is never
      // pulled back.)
      const snap = by === "pointer" && Math.abs(spot.dx - MARGIN) <= SNAP && Math.abs(spot.dy - MARGIN) <= SNAP;
      const dropped = bar.getBoundingClientRect();
      settle(dropped, kept({ corner: spot.corner, dx: snap ? MARGIN : spot.dx, dy: snap ? MARGIN : spot.dy }));
    },
    cancel() {
      spot = started;
      apply();
    },
    // Home and Enter on the grip, like a double click on it: the default place.
    home: reset,
  });
  grip.addEventListener("dblclick", reset);
  apply();
  watch();

  return {
    bar,
    grip,
    tip,
    hint,
    launcher,
    list,
    handoff,
    more,
    update(view) {
      const before = bar.offsetWidth;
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
      share.hidden = split.hidden = view.own === 0;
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
      for (const [buttons, step, verb] of [
        [undoButtons, view.undo, "Undo"],
        [redoButtons, view.redo, "Redo"],
      ] as const) {
        const name = step ? `${verb}: ${step}` : verb;
        for (const made of buttons) {
          made.setAttribute("aria-disabled", String(!step));
          made.setAttribute("aria-label", name);
          made.title = name;
        }
      }
      tipText = view.adding && !view.busy ? TIPS[view.tool === "highlight" ? "highlight" : view.tool === "select" ? "select" : "draw"] : "";
      showTip();
      // The bar grows to the left in place (the dock sits at the right edge), unless the person asks for less motion.
      const after = bar.offsetWidth;
      if (view.adding !== lastAdding && before && after && before !== after && !reduced() && bar.animate) {
        bar.style.overflow = "hidden";
        growing = true;
        const animation = bar.animate([{ width: `${before}px` }, { width: `${after}px` }], { duration: 200, easing: "ease-out" });
        // The bar's size is read once it has grown (while it grows, its width is the animation's), and only then a bar
        // that was put near an edge is brought back on screen.
        const grown = (): void => {
          bar.style.overflow = "";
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
    setKeys(on, toggle) {
      launcher.title = on && toggle ? `Add note (${toggle.label})` : "Add note";
      if (on && toggle) launcher.setAttribute("aria-keyshortcuts", toggle.aria);
      else launcher.removeAttribute("aria-keyshortcuts");
      ADD_TOOLS.forEach(({ label, key }, at) => {
        const made = tools[at] as HTMLButtonElement;
        made.title = on ? `${label} (${key.toUpperCase()})` : label;
        made.setAttribute("aria-label", label);
        if (on) made.setAttribute("aria-keyshortcuts", key.toUpperCase());
        else made.removeAttribute("aria-keyshortcuts");
      });
      COLORS.forEach(({ name }, at) => {
        const made = dots[at] as HTMLButtonElement;
        made.title = on ? `${name} (${at + 1})` : name;
        made.setAttribute("aria-label", name);
        if (on) made.setAttribute("aria-keyshortcuts", String(at + 1));
        else made.removeAttribute("aria-keyshortcuts");
      });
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
      done.title = on ? "Done (Esc)" : "Done";
      if (on) done.setAttribute("aria-keyshortcuts", ESCAPE_KEY);
      else done.removeAttribute("aria-keyshortcuts");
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
      if (watching) win.removeEventListener("resize", reclamp);
      bar.remove();
      tip.remove();
      hint.remove();
    },
  };
}
