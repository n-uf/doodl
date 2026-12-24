"use client";

import type { DoodlDocument, BaseShape } from "@n-uf/doodl";
import { bindKeyboard, isEditableKeyboardTarget, type KeyboardOptions } from "@n-uf/doodl/keyboard";
import { useEffect, useRef, useLayoutEffect } from "react";

/** Elements by a CSS selector, which stands for all that is in them too, or by a test of the very element that was pressed. */
export type OutsideMatcher = string | ((target: EventTarget) => boolean);

export interface DocumentKeyboardOptions extends KeyboardOptions {
  /**
   * What is in the root and yet no part of the drawing: a side panel, a toolbar. A press there takes the keys away
   * from the document, as a press outside of the root does, until the drawing is pressed again.
   */
  readonly outside?: OutsideMatcher;
  /**
   * The empty space around the pages, in the root. A click there clears the selection. A drag does not, nor a click with
   * Shift, on a canvas or on something that takes clicks itself, nor one in a read-only document.
   */
  readonly gapArea?: OutsideMatcher;
}

/** Select all is the page's: a reader who copies its text means the text. */
const COMMANDS: NonNullable<KeyboardOptions["commands"]> = ["undo", "redo", "delete", "escape", "nudge"];
/** Takes a click itself, or is where the drawing is. */
const NO_GAP = 'canvas,button,a[href],input,textarea,select,[contenteditable]:not([contenteditable="false" i])';
/** A press that moves no more is a click, in CSS pixels. */
const DRAG_SLOP = 3;

/**
 * The drawing that was pressed last, for one that came later: a key that is aimed at nothing is not for it. Those that
 * were there at the press know by themselves.
 */
let lastPressed: Element | null = null;

const isElement = (node: EventTarget): node is Element => "matches" in node;

/** Whether one node is around another, also from outside of the shadow root that one is in, as `contains` does not say. */
function isAround(outer: Node, inner: Node): boolean {
  if (outer.contains(inner)) return true;
  const top = inner.getRootNode();
  return top instanceof ShadowRoot && isAround(outer, top.host);
}

/** Whether an event is on such an element. The path leads out of shadow roots, as `closest` does not. */
function isOn(event: Event, matcher: OutsideMatcher | undefined): boolean {
  if (!matcher) return false;
  const path = event.composedPath();
  if (typeof matcher === "string") return path.some((node) => isElement(node) && node.matches(matcher));
  return path[0] !== undefined && matcher(path[0]);
}

/**
 * Undo, redo, delete, escape and nudge by keys, for one document. A key counts when it is aimed at something
 * in the element `getRoot` gives, or at nothing on the page (`<body>`, or an element around the drawing) and the
 * last press was not somewhere else; so of several drawings on a page the one that was pressed last hears the latter.
 * Escape also counts from anywhere else while something is being drawn or dragged. A key that is typed into a field
 * never counts.
 *
 * Call it once for a document, however many layers show it. `accept` of the options is asked after that rule.
 */
export function useDocumentKeyboard<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  getRoot: () => Element | null,
  options: boolean | DocumentKeyboardOptions = true
): void {
  const latest = useRef({ getRoot, options });
  useLayoutEffect(() => {
    latest.current = { getRoot, options };
  });
  /** Where the last press was; `null` before the first. It is kept, and not the element: that can be gone by the next key. */
  const scope = useRef<"inside" | "outside" | null>(null);
  const isEnabled = options !== false;
  const { commands = COMMANDS, nudgeStep, nudgeStepShift } = typeof options === "object" ? options : {};
  const commandsKey = commands.join();

  useEffect(() => {
    if (!isEnabled) return;
    const now = (): DocumentKeyboardOptions => (typeof latest.current.options === "object" ? latest.current.options : {});
    const isInside = (event: Event, root: Element): boolean => event.composedPath().includes(root) && !isOn(event, now().outside);

    const isForUs = (event: KeyboardEvent): boolean => {
      const root = latest.current.getRoot();
      if (!root || isEditableKeyboardTarget(event)) return false;
      if (isInside(event, root)) return true;
      // (what is drawn here is this document's, wherever the focus is: on the button of the tool, say)
      if (event.key === "Escape" && doc.hasGesture) return true;
      // An element around the drawing counts as nothing: a press on the canvas gives it the focus, where it can have one
      // (`<main tabindex="-1">`, for a skip link).
      const [target] = event.composedPath();
      const isAimedAtNothing =
        target === document.body ||
        target === document.documentElement ||
        target === document ||
        target === window ||
        (target instanceof Node && target !== root && isAround(target, root));
      return isAimedAtNothing && (scope.current === "inside" || (scope.current === null && !lastPressed?.isConnected));
    };

    const isInGap = (event: PointerEvent): boolean => {
      const root = latest.current.getRoot();
      if (!root || event.button !== 0 || !event.isPrimary || event.shiftKey || doc.getSnapshot().readOnly || doc.hasGesture) return false;
      if (doc.getEphemeralSnapshot().some(({ actorId }) => actorId === "local")) return false;
      return isInside(event, root) && isOn(event, now().gapArea) && !isOn(event, NO_GAP);
    };
    /** A press in the gap, until it is let go or is a drag. */
    let press: { readonly id: number; readonly x: number; readonly y: number } | null = null;

    const onDown = (event: PointerEvent): void => {
      const root = latest.current.getRoot();
      if (!root) return;
      scope.current = isInside(event, root) ? "inside" : "outside";
      if (scope.current === "inside") lastPressed = root;
      // (Whatever was there: the page may not have seen its release. And a second finger is not in the gap for `isInGap`,
      // so it ends the press of the first: the two zoom or scroll.)
      press = isInGap(event) ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
    };
    const onMove = (event: PointerEvent): void => {
      if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > DRAG_SLOP) press = null;
    };
    const onUp = (event: PointerEvent): void => {
      onMove(event);
      if (press?.id !== event.pointerId) return;
      press = null;
      if (isInGap(event)) doc.clearSelection({ origin: "user" });
    };
    const onCancel = (): void => {
      press = null;
    };

    const page = latest.current.getRoot()?.ownerDocument ?? document;
    const listeners = new AbortController();
    const how = { capture: true, passive: true, signal: listeners.signal };
    page.addEventListener("pointerdown", onDown, how);
    page.addEventListener("pointermove", onMove, how);
    page.addEventListener("pointerup", onUp, how);
    page.addEventListener("pointercancel", onCancel, how);
    const unbind = bindKeyboard(doc, window, {
      commands: commandsKey.split(",") as KeyboardOptions["commands"],
      nudgeStep,
      nudgeStepShift,
      accept: (event) => isForUs(event) && (now().accept?.(event) ?? true),
    });
    return () => {
      listeners.abort();
      unbind();
    };
  }, [doc, isEnabled, commandsKey, nudgeStep, nudgeStepShift]);
}
