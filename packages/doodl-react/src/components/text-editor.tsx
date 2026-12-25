"use client";

/**
 * TextEditor - Inline text editing component for Figma-like text insertion
 *
 * Features:
 * - Contenteditable div laid out as the canvas lays out a `TextShape`: its lines, the width its words wrap at,
 *   its line height, alignment, turn and the box behind it, so nothing moves on commit
 * - Commits on blur, Enter (without Shift), or explicit commit
 * - Cancels on Escape
 * - Shift+Enter starts a new line
 * - Home, End, PageUp and PageDown move the caret and never scroll the page
 */

import type { Point, ShapeStyle } from "@n-uf/doodl";
import type { TextShape } from "@n-uf/doodl/shapes";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

// =============================================================================
// TYPES
// =============================================================================

export interface TextEditorProps {
  /**
   * Where the text is, in page units: the `x` and `y` of a text shape. For the
   * alignments "center" and "right" the lines are around it or before it.
   */
  position: Point;
  /** The text's style: its fill and fill opacity are what the letters have */
  style: ShapeStyle;
  /** Font size in page units, as every length here */
  fontSize: number;
  /** Font family */
  fontFamily: string;
  /** Font weight */
  fontWeight?: TextShape["fontWeight"];
  /** Font style */
  fontStyle?: TextShape["fontStyle"];
  /** Text alignment */
  textAlign?: TextShape["textAlign"];
  /** Which part of the text `position.y` is (default "top", the first line's letters) */
  textBaseline?: TextShape["textBaseline"];
  /** A multiple of the font size (default 1.25, as for a text shape) */
  lineHeight?: number;
  /** The width the words wrap at. Left out: a line is as long as it is typed. */
  maxWidth?: number;
  /** Radians, about `position` */
  rotation?: number;
  /** The box behind the text */
  box?: TextShape["box"];
  /** The text it opens with, all of it selected. `\n` is a new line. */
  initialText?: string;
  /** CSS pixels per page unit (default 1) */
  scale?: number;
  /** Callback when text is committed */
  onCommit: (text: string) => void;
  /** Callback when editing is cancelled */
  onCancel: () => void;
  /** Additional className */
  className?: string;
  /** Z-index for the editor */
  zIndex?: number;
  /**
   * Set to a function that commits what is typed now (as Enter does; an empty
   * text cancels). A host that is about to tear the surface down calls it, so
   * the text is not lost to the 100 ms blur commit that would find nothing
   * left. A no-op once the editor has committed or cancelled.
   */
  commitRef?: React.MutableRefObject<(() => void) | null>;
}

/** What a text shape without a `lineHeight` has. */
const LINE_HEIGHT = 1.25;

const isPainted = (color: string | undefined): color is string => !!color && color !== "none";

/** What is typed, with `\n` for its line breaks. (A document without a layout has no `innerText`.) */
const readText = (editor: HTMLElement): string => (editor.innerText as string | undefined) ?? editor.textContent ?? "";

// =============================================================================
// CARET KEYS
// =============================================================================

const CARET_KEYS = new Set(["Home", "End", "PageUp", "PageDown"]);

/**
 * Home, End, PageUp and PageDown move the caret inside the editor and never
 * scroll anything. Left to the browser they can scroll an ancestor instead:
 * Chrome takes the first End after a select-all (the editor opens with its
 * text selected) as a scroll command and the page jumps to its end.
 *
 * - Home and End go to the start or end of the line, with Ctrl or Cmd to the
 *   start or end of the whole text;
 * - PageUp and PageDown go to the start or end of the whole text;
 * - Shift extends the selection instead of moving the caret.
 */
function moveCaret(
  editor: HTMLElement,
  key: string,
  shift: boolean,
  wholeText: boolean
): void {
  const selection = window.getSelection();
  if (!selection) return;
  const forward = key === "End" || key === "PageDown";
  const toDocument = wholeText || key === "PageUp" || key === "PageDown";

  // A selection that is not in the editor starts from the editor's text
  if (!selection.focusNode || !editor.contains(selection.focusNode)) {
    const start = document.createRange();
    start.selectNodeContents(editor);
    start.collapse(true);
    selection.removeAllRanges();
    selection.addRange(start);
  }

  if (typeof selection.modify === "function") {
    const direction = forward ? "forward" : "backward";
    const granularity = toDocument ? "documentboundary" : "lineboundary";
    // A plain move, or Shift on a caret: the browser does it as it does
    // natively. Collapsing first would drop the caret's side of a soft wrap
    // (End on a wrapped line must stay at the end of that line, not jump on)
    if (!shift || selection.isCollapsed) {
      selection.modify(shift ? "extend" : "move", direction, granularity);
      return;
    }
    // Shift on a selection: Chrome's "extend" moves the start for a backward
    // step and the end for a forward one, wherever the anchor is, so with the
    // anchor in the middle Shift+Home after Shift+End would not turn the
    // selection around. Move the caret from the focus, then select from the
    // anchor to where it went
    const { anchorNode, anchorOffset } = selection;
    if (selection.focusNode) {
      selection.collapse(selection.focusNode, selection.focusOffset);
    }
    selection.modify("move", direction, granularity);
    if (anchorNode && selection.focusNode) {
      selection.setBaseAndExtent(
        anchorNode,
        anchorOffset,
        selection.focusNode,
        selection.focusOffset
      );
    }
    return;
  }

  // No `Selection.modify`: the start or end of the editor's text (for a line
  // boundary too, which is the whole line on a single line of text)
  const target = document.createRange();
  target.selectNodeContents(editor);
  target.collapse(!forward);
  if (shift && selection.anchorNode && editor.contains(selection.anchorNode)) {
    selection.setBaseAndExtent(
      selection.anchorNode,
      selection.anchorOffset,
      target.startContainer,
      target.startOffset
    );
  } else {
    selection.removeAllRanges();
    selection.addRange(target);
  }
}

// =============================================================================
// COMPONENT
// =============================================================================

export function TextEditor({
  position,
  style,
  fontSize,
  fontFamily,
  fontWeight = "normal",
  fontStyle = "normal",
  textAlign = "left",
  textBaseline = "top",
  lineHeight = LINE_HEIGHT,
  maxWidth,
  rotation = 0,
  box,
  initialText = "",
  scale = 1,
  onCommit,
  onCancel,
  className = "",
  zIndex = 100,
  commitRef,
}: TextEditorProps): React.ReactElement {
  const editorRef = useRef<HTMLDivElement>(null);
  const [isComposing, setIsComposing] = useState(false);
  const committedRef = useRef(false);
  // The text as last typed (see `handleCommit`)
  const lastTextRef = useRef(initialText);

  // Focus and select all on mount
  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    // Focus the editor
    editor.focus();

    // If there's initial text, select it all
    if (initialText) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }, [initialText]);

  // Prevent scroll when editor appears
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    // Scroll into view if needed, but gently
    editor.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, []);

  // Commit handler
  const handleCommit = useCallback(() => {
    if (committedRef.current) return;

    // From the DOM; when it is already gone (the surface was removed in the
    // same commit that flushes this) what was last typed
    const live = editorRef.current;
    const text = (live ? readText(live) : lastTextRef.current).trim();
    // Either way this is the end of the session: a later blur commit must not
    // run it again (it would restore edited text twice)
    committedRef.current = true;
    if (text.length > 0) {
      onCommit(text);
    } else {
      onCancel();
    }
  }, [onCommit, onCancel]);

  // Let the host commit it from outside (see `commitRef`)
  useLayoutEffect(() => {
    if (!commitRef) return;
    // Left set when the editor goes: a host that flushes in the same commit
    // that removes the editor (its own cleanup runs after the editor's) still
    // reaches it, and a finished editor ignores the call
    commitRef.current = handleCommit;
  }, [commitRef, handleCommit]);

  // Cancel handler
  const handleCancel = useCallback(() => {
    if (committedRef.current) return;
    committedRef.current = true;
    onCancel();
  }, [onCancel]);

  // Blur handler
  const handleBlur = useCallback(() => {
    // Don't commit if we're in the middle of IME composition
    if (isComposing) return;

    // Small delay to allow click events to fire first
    setTimeout(() => {
      if (!committedRef.current) {
        handleCommit();
      }
    }, 100);
  }, [isComposing, handleCommit]);

  // Keyboard handler
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Escape cancels
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleCancel();
        return;
      }

      // Enter without Shift commits (Shift+Enter creates new line)
      if (e.key === "Enter" && !e.shiftKey && !isComposing) {
        e.preventDefault();
        e.stopPropagation();
        handleCommit();
        return;
      }

      // Home, End, PageUp and PageDown move the caret here and never scroll
      // the page (not while an IME composes: it owns the keys then)
      if (
        CARET_KEYS.has(e.key) &&
        !e.altKey &&
        !isComposing &&
        !e.nativeEvent.isComposing
      ) {
        e.preventDefault();
        moveCaret(e.currentTarget, e.key, e.shiftKey, e.ctrlKey || e.metaKey);
      }

      // Prevent event from bubbling to canvas handlers
      e.stopPropagation();
    },
    [isComposing, handleCommit, handleCancel]
  );

  // IME composition handlers (for CJK input)
  const handleCompositionStart = useCallback(() => {
    setIsComposing(true);
  }, []);

  const handleCompositionEnd = useCallback(() => {
    setIsComposing(false);
  }, []);

  const color = isPainted(style.fill) ? style.fill : "#000000";
  const opacity = style.fillOpacity ?? 1;

  // The element's own place is the text's point, and it is moved from there: first to where its lines are,
  // then it is turned about that point, as the canvas does with the shape.
  const padding = (box?.padding ?? 0) * scale;
  /** The line height's space above the first line's letters, and below the last one's. */
  const lead = ((lineHeight - 1) / 2) * fontSize * scale;
  const moveX = textAlign === "center" ? "-50%" : textAlign === "right" ? `calc(-100% + ${padding}px)` : `${-padding}px`;
  const moveY =
    textBaseline === "middle" ? "-50%" : textBaseline === "bottom" ? `calc(-100% + ${lead + padding}px)` : `${-lead - padding}px`;
  /** Half of the box's stroke is inside its edge and half outside. */
  const halfStroke = isPainted(box?.stroke) ? ((box.strokeWidth ?? 1) * scale) / 2 : 0;

  return (
    <div
      ref={editorRef}
      contentEditable
      suppressContentEditableWarning
      onBlur={handleBlur}
      onInput={(e) => {
        lastTextRef.current = readText(e.currentTarget);
      }}
      onKeyDown={handleKeyDown}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      className={className || undefined}
      style={{
        position: "absolute",
        left: position.x * scale,
        top: position.y * scale,
        transform: `${rotation ? `rotate(${rotation}rad) ` : ""}translate(${moveX}, ${moveY})`,
        transformOrigin: "0 0",
        boxSizing: "content-box",
        // As wide as its longest line, or as the words may be: left to itself an absolutely positioned box is
        // only as wide as the room right of it, and wraps where the canvas does not.
        width: maxWidth ? maxWidth * scale : "max-content",
        minWidth: maxWidth ? undefined : 20,
        minHeight: fontSize * lineHeight * scale,
        margin: 0,
        padding,
        lineHeight,
        fontSize: fontSize * scale,
        fontFamily,
        fontWeight,
        fontStyle,
        letterSpacing: "normal",
        textAlign,
        // Opacity goes on the colour, not the box, so the edit outline stays visible
        color:
          opacity < 1
            ? `color-mix(in srgb, ${color} ${Math.max(0, opacity) * 100}%, transparent)`
            : color,
        background: isPainted(box?.fill) ? box.fill : "transparent",
        borderRadius: (box?.cornerRadius ?? 0) * scale,
        boxShadow: halfStroke ? `0 0 0 ${halfStroke}px ${box!.stroke}, inset 0 0 0 ${halfStroke}px ${box!.stroke}` : "none",
        // Words wrap where the canvas wraps them, and a word that is too long alone is broken
        whiteSpace: maxWidth ? "pre-wrap" : "pre",
        overflowWrap: maxWidth ? "anywhere" : "normal",
        cursor: "text",
        // (the layer it is in leaves the pointer to its children)
        pointerEvents: "auto",
        zIndex,
        // Shows that this is being edited, outside of the text's own box
        outline: "1px solid rgba(59, 130, 246, 0.6)",
        outlineOffset: 3 + halfStroke,
      }}
      // Prevent default drag behavior
      onDragStart={(e) => e.preventDefault()}
      // Prevent mousedown from bubbling to canvas
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {initialText}
    </div>
  );
}

export default TextEditor;
