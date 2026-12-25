/** Keys of the studio: which are its own, what Escape closes first, and where the focus goes in the list of marks. */
import type { DoodlDocument } from "@n-uf/doodl";
import { ANNOTATION_TOOL_DEFINITIONS, useDocumentKeyboard, type AnnotationShape, type AnnotationToolId, type OutsideMatcher } from "@n-uf/doodl-react";
import { isEditableKeyboardTarget } from "@n-uf/doodl/keyboard";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { StudioController } from "./types";

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

export type StudioCommand =
  | { readonly type: "tool"; readonly tool: AnnotationToolId }
  | { readonly type: "undo" | "redo" | "find" | "escape" }
  | { readonly type: "page"; readonly to: "previous" | "next" | "first" | "last" };

const PAGE_KEYS: Readonly<Record<string, "previous" | "next" | "first" | "last">> = {
  ArrowLeft: "previous",
  PageUp: "previous",
  ArrowRight: "next",
  PageDown: "next",
  Home: "first",
  End: "last",
};

/** What has letters of its own: a list one searches by typing, the notes with their `C`. */
const OWN_LETTERS = "tree|treegrid|grid|listbox|menu|menubar|dialog|alertdialog";
/** And what the arrow keys move in. */
const OWN_ARROWS = `${OWN_LETTERS}|toolbar|tablist|radiogroup|slider|separator|spinbutton`;

const isIn = (event: Event, roles: string): boolean =>
  event.composedPath().some((node) => new RegExp(`^(${roles})$`).test((node as Partial<Element>).getAttribute?.("role") ?? ""));

/** The letter of a key, lower case; on a layout with other letters (я) the one at that place. */
const letterOf = ({ key, code }: KeyboardEvent): string =>
  /^[a-z]$/i.test(key) ? key.toLowerCase() : /^\p{L}$/u.test(key) && /^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : "";

export interface StudioKeyContext {
  /** Marks are selected: the arrow keys move them. */
  readonly hasSelection?: boolean;
  /** There is a file to search. */
  readonly hasFind?: boolean;
  /** It shows one page at a time. (Where all pages scroll, these keys scroll them.) */
  readonly hasPages?: boolean;
}

/**
 * What a key asks of the studio it is aimed at, or `null`: somebody has used it, it is typed into a field or put together
 * by an input method, it belongs to a control, or it moves the selected marks. Escape alone counts in a field too, for
 * what lies over the page.
 */
export function resolveStudioKey(event: KeyboardEvent, { hasSelection = false, hasFind = false, hasPages = false }: StudioKeyContext = {}): StudioCommand | null {
  const { key, shiftKey, repeat } = event;
  if (event.defaultPrevented || event.isComposing || event.altKey) return null;
  const isPlain = !event.ctrlKey && !event.metaKey;
  if (key === "Escape") return isPlain && !repeat ? { type: "escape" } : null;
  if (isEditableKeyboardTarget(event)) return null;
  const letter = letterOf(event);
  if (!isPlain) {
    if (letter === "z") return { type: shiftKey ? "redo" : "undo" };
    if (shiftKey) return null;
    return letter === "y" ? { type: "redo" } : letter === "f" && hasFind && !repeat ? { type: "find" } : null;
  }
  if (letter) {
    const tool = !repeat && !isIn(event, OWN_LETTERS) && ANNOTATION_TOOL_DEFINITIONS.find(({ shortcut }) => shortcut?.toLowerCase() === letter);
    return tool ? { type: "tool", tool: tool.id } : null;
  }
  const to = Object.hasOwn(PAGE_KEYS, key) && PAGE_KEYS[key];
  return to && hasPages && !hasSelection && !shiftKey && !isIn(event, OWN_ARROWS) ? { type: "page", to } : null;
}

// ---------------------------------------------------------------------------
// Escape
// ---------------------------------------------------------------------------

/** What Escape closes, the first of these first. */
const ESCAPE_LAYERS = ["popover", "findBar", "overlayMarginsSheet", "activeGesture", "selection"] as const;
export type EscapeLayer = (typeof ESCAPE_LAYERS)[number];

export interface EscapeStack {
  /** Something opened. Call the result when it is gone. `close` can say `false`: it had nothing to do. */
  push(layer: EscapeLayer, close: () => boolean | void): () => void;
  /** Closes the topmost thing: by layer, and in a layer what came last. `false`: there was none, so the key is the host's. */
  run(layers?: readonly EscapeLayer[]): boolean;
}

export function createEscapeStack(): EscapeStack {
  let open: { readonly layer: EscapeLayer; readonly close: () => boolean | void }[] = [];
  return {
    push(layer, close) {
      const one = { layer, close };
      open.push(one);
      return () => {
        open = open.filter((other) => other !== one);
      };
    },
    run: (layers = ESCAPE_LAYERS) => ESCAPE_LAYERS.some((layer) => layers.includes(layer) && open.filter((one) => one.layer === layer).reverse().some(({ close }) => close() !== false)),
  };
}

// ---------------------------------------------------------------------------
// The hook
// ---------------------------------------------------------------------------

export interface StudioShortcutsOptions {
  readonly controller: Pick<StudioController, "doc" | "setTool" | "undo" | "redo" | "pdf">;
  /** The studio's root element. */
  readonly getRoot: () => HTMLElement | null;
  /** What popovers, the find bar and the margins sheet are put on. */
  readonly escapeStack?: EscapeStack;
  /** What is in the root and no part of the drawing, for Delete and the arrow keys: see `useDocumentKeyboard`. */
  readonly outside?: OutsideMatcher;
  /** Default `true`. */
  readonly isEnabled?: boolean;
}

/**
 * The studio's keys, for one studio of possibly several on a page. A key is for the studio that has the focus, or that was
 * pressed or focused last while nothing has it. Until then the page's keys are the page's.
 *
 * It has the document's own keys too (`useDocumentKeyboard` for Delete and nudging): do not bind them again.
 */
export function useStudioShortcuts({ controller, getRoot, escapeStack, outside, isEnabled = true }: StudioShortcutsOptions): void {
  const { doc } = controller;
  const latest = useRef({ controller, getRoot, escapeStack });
  useLayoutEffect(() => {
    latest.current = { controller, getRoot, escapeStack };
  });
  useDocumentKeyboard(doc as DoodlDocument<AnnotationShape>, getRoot, isEnabled && { commands: ["delete", "nudge"], outside });

  useEffect(() => {
    if (!isEnabled) return;
    let isLast = false;
    const isInside = (event: Event): boolean => {
      const root = latest.current.getRoot();
      return !!root && event.composedPath().includes(root);
    };
    const onEnter = (event: Event): void => {
      isLast = isInside(event);
    };
    const isForUs = (event: KeyboardEvent): boolean => {
      if (isInside(event)) return true;
      const [target] = event.composedPath();
      const root = latest.current.getRoot();
      // (aimed at nothing: the page itself, or an element around the studio that took the focus)
      return isLast && !!root && (target === window || (target instanceof Node && target.contains(root)));
    };
    const run = (event: KeyboardEvent): boolean => {
      const { undo, redo, setTool, pdf, doc: now } = latest.current.controller;
      const { selection } = now.getSnapshot();
      const command = resolveStudioKey(event, { hasSelection: selection.ids.length > 0, hasFind: pdf?.status === "ready", hasPages: pdf?.status === "ready" && pdf.viewMode === "single" });
      switch (command?.type) {
        case "tool":
          setTool(command.tool);
          return true;
        case "undo":
          return undo();
        case "redo":
          return redo();
        case "find":
          pdf!.setFindOpen(true);
          return true;
        case "page": {
          const { page, pageCount, goToPage } = pdf!;
          const next = { previous: page - 1, next: page + 1, first: 1, last: pageCount }[command.to];
          if (next < 1 || next > pageCount || next === page) return false;
          goToPage(next);
          return true;
        }
        case "escape": {
          const { escapeStack: stack } = latest.current;
          // (in a field it closes what the field is in, and leaves the drawing alone)
          if (isEditableKeyboardTarget(event)) return !!stack?.run(["popover", "findBar", "overlayMarginsSheet"]);
          return !!stack?.run(["popover", "findBar", "overlayMarginsSheet", "activeGesture"]) || now.cancelGesture() || !!stack?.run(["selection"]) || now.clearSelection({ origin: "user" });
        }
        default:
          return false;
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (isForUs(event) && run(event)) event.preventDefault();
    };
    const ends = new AbortController();
    const { signal } = ends;
    window.addEventListener("pointerdown", onEnter, { capture: true, passive: true, signal });
    window.addEventListener("focusin", onEnter, { capture: true, passive: true, signal });
    window.addEventListener("keydown", onKey, { signal });
    return () => ends.abort();
  }, [isEnabled]);
}

// ---------------------------------------------------------------------------
// The one tab stop of the list of marks
// ---------------------------------------------------------------------------

/** A row that is shown, in the order of the list. */
export interface RovingItem {
  readonly id: string;
  /** The group it is in. */
  readonly parentId?: string | null;
  /** `true` or `false`: it can be opened, and is or is not. */
  readonly isExpanded?: boolean;
  /** A group is a heading, and is not copied or deleted. */
  readonly isGroup?: boolean;
  /** It takes the focus, and does nothing (`aria-disabled`). */
  readonly isDisabled?: boolean;
}

export interface RovingStep {
  /** The row with `tabIndex={0}`. `null`: there is no row left, so the focus goes to the search field. */
  readonly activeId: string | null;
  /** What the key asks for. */
  readonly action?: { readonly type: "expand" | "collapse" | "activate" | "copy" | "delete"; readonly id: string };
}

/** The row that is the tab stop: the active one, or when that is gone the one that took its place in the list before. */
export function resolveRovingFocus(items: readonly RovingItem[], activeId: string | null, before: readonly RovingItem[] = []): string | null {
  const there = new Set(items.map(({ id }) => id));
  if (activeId !== null && there.has(activeId)) return activeId;
  const at = before.findIndex(({ id }) => id === activeId);
  const next = before.slice(at + 1).find(({ id }) => there.has(id)) ?? before.slice(0, Math.max(at, 0)).reverse().find(({ id }) => there.has(id));
  return (at < 0 ? undefined : next?.id) ?? items[0]?.id ?? null;
}

/**
 * One key in the list or tree of marks. `null`: the key is not the list's. For a delete, move the focus to `activeId`
 * first and delete then, so that it never falls to the page.
 */
export function rovingFocusStep(items: readonly RovingItem[], activeId: string | null, key: string): RovingStep | null {
  const id = resolveRovingFocus(items, activeId);
  const at = items.findIndex((item) => item.id === id);
  const item = items[at];
  if (!item) return null;
  const { isExpanded, isGroup, isDisabled, parentId } = item;
  const go = (index: number): RovingStep => ({ activeId: items[Math.min(Math.max(index, 0), items.length - 1)]!.id });
  const act = (type: NonNullable<RovingStep["action"]>["type"], isOff = isDisabled): RovingStep => (isOff ? { activeId: item.id } : { activeId: item.id, action: { type, id: item.id } });
  switch (key) {
    case "ArrowDown":
      return go(at + 1);
    case "ArrowUp":
      return go(at - 1);
    case "Home":
      return go(0);
    case "End":
      return go(items.length - 1);
    case "ArrowRight":
      return isExpanded === false ? act("expand", false) : go(items[at + 1]?.parentId === item.id ? at + 1 : at);
    case "ArrowLeft":
      return isExpanded ? act("collapse", false) : { activeId: items.find((other) => other.id === parentId)?.id ?? item.id };
    case "Enter":
    case " ":
      return act("activate");
    case "c":
    case "C":
      return act("copy", isDisabled || isGroup);
    case "Delete":
    case "Backspace": {
      const step = act("delete", isDisabled || isGroup);
      if (!step.action) return step;
      // (a group goes with the last mark in it)
      const isLastOfGroup = parentId != null && !items.some((other) => other !== item && other.parentId === parentId);
      const left = items.filter((other) => other.id !== item.id && !(isLastOfGroup && other.id === parentId));
      return { ...step, activeId: resolveRovingFocus(left, item.id, items) };
    }
    default:
      return null;
  }
}

/** A handler that does nothing on a control with `aria-disabled="true"`, which keeps the focus and so still gets clicks and keys. */
export const guardAriaDisabled =
  <TEvent extends { readonly currentTarget: EventTarget; preventDefault(): void }>(handler: (event: TEvent) => void) =>
  (event: TEvent): void => {
    if ((event.currentTarget as Partial<Element>).getAttribute?.("aria-disabled") === "true") event.preventDefault();
    else handler(event);
  };
