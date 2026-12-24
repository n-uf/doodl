"use client";

import type { DoodlDocument, BaseShape } from "@n-uf/doodl";
import { bindKeyboard, isEditableKeyboardTarget, type KeyboardOptions } from "@n-uf/doodl/keyboard";
import { useEffect, useRef, useLayoutEffect } from "react";

/** Select all is the page's: a reader who copies its text means the text. */
const COMMANDS: NonNullable<KeyboardOptions["commands"]> = ["undo", "redo", "delete", "escape", "nudge"];

/** The surface that was pressed last. A key that is aimed at nothing (`<body>`) is for it. */
let lastPressed: Element | null = null;

/**
 * Undo, redo, delete, escape and nudge by keys, for one document. A key counts when it is aimed at something
 * in the element `getRoot` gives, or at nothing on the page; of several drawings on a page the one that was
 * pressed last hears the latter. A key that is typed into a field never counts.
 *
 * Call it once for a document, however many layers show it. `accept` of the options is asked after that rule.
 */
export function useDocumentKeyboard<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  getRoot: () => Element | null,
  options: boolean | KeyboardOptions = true
): void {
  const latest = useRef({ getRoot, options });
  useLayoutEffect(() => {
    latest.current = { getRoot, options };
  });
  const isOn = options !== false;
  const { commands = COMMANDS, nudgeStep, nudgeStepShift } = typeof options === "object" ? options : {};
  const commandsKey = commands.join();

  useEffect(() => {
    if (!isOn) return;
    const isForUs = (event: KeyboardEvent): boolean => {
      const root = latest.current.getRoot();
      if (!root || isEditableKeyboardTarget(event)) return false;
      const target = event.composedPath()[0];
      if (target instanceof Node && root.contains(target)) return true;
      const isAimedAtNothing = target === document.body || target === document.documentElement || target === document || target === window;
      return isAimedAtNothing && (lastPressed === root || !lastPressed?.isConnected);
    };
    const onPress = (event: Event): void => {
      const root = latest.current.getRoot();
      const target = event.composedPath()[0];
      if (root && target instanceof Node && root.contains(target)) lastPressed = root;
    };
    window.addEventListener("pointerdown", onPress, true);
    const unbind = bindKeyboard(doc, window, {
      commands: commandsKey.split(",") as KeyboardOptions["commands"],
      nudgeStep,
      nudgeStepShift,
      accept(event) {
        const { options: now } = latest.current;
        return isForUs(event) && (typeof now !== "object" || (now.accept?.(event) ?? true));
      },
    });
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      unbind();
    };
  }, [doc, isOn, commandsKey, nudgeStep, nudgeStepShift]);
}
