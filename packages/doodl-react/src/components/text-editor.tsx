"use client";

/**
 * TextEditor - Inline text editing component for Figma-like text insertion
 *
 * Features:
 * - Contenteditable div positioned at click point
 * - Matches font/style from current drawing settings
 * - Commits on blur, Enter (without Shift), or explicit commit
 * - Cancels on Escape
 * - Supports multiline with Shift+Enter
 */

import type { Point, ShapeStyle } from "@n-uf/doodl";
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
  /** Position to place the editor (canvas coordinates) */
  position: Point;
  /** Current shape style (for color) */
  style: ShapeStyle;
  /** Font size in pixels */
  fontSize: number;
  /** Font family */
  fontFamily: string;
  /** Font weight */
  fontWeight?: "normal" | "bold" | number;
  /** Font style */
  fontStyle?: "normal" | "italic";
  /**
   * Text alignment. The editor sits at `position`, which is the text's anchor:
   * for "center" and "right" the box grows around it as the shape's text does.
   */
  textAlign?: "left" | "center" | "right";
  /** Text opacity, 0 to 1 (default 1) */
  opacity?: number;
  /** Initial text (for editing existing text shapes) */
  initialText?: string;
  /** Scale factor (for coordinate transformation) */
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

export interface TextEditorState {
  /** Position where editor should appear */
  position: Point;
  /** ID of shape being edited (undefined for new text) */
  editingShapeId?: string;
  /** Initial text content (for editing existing) */
  initialText?: string;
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
  opacity = 1,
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
    editor.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);

  // Commit handler
  const handleCommit = useCallback(() => {
    if (committedRef.current) return;

    // From the DOM; when it is already gone (the surface was removed in the
    // same commit that flushes this) what was last typed
    const live = editorRef.current;
    const text = (live ? live.innerText : lastTextRef.current)?.trim() ?? "";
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

  // Calculate scaled position
  const scaledX = position.x * scale;
  const scaledY = position.y * scale;

  // Determine text color from style
  const textColor =
    style.fill && style.fill !== "none" ? style.fill : "#000000";

  // Build font weight string
  const fontWeightValue =
    typeof fontWeight === "number" ? fontWeight : fontWeight;

  return (
    <div
      ref={editorRef}
      contentEditable
      suppressContentEditableWarning
      onBlur={handleBlur}
      onInput={(e) => {
        lastTextRef.current = e.currentTarget.innerText;
      }}
      onKeyDown={handleKeyDown}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      className={`outline-none ${className}`}
      style={{
        position: "absolute",
        left: scaledX,
        top: scaledY,
        // Centred and right-aligned text grows around the anchor, so the box
        // is as wide as its longest line: an absolutely positioned box is
        // otherwise only as wide as the room right of `left`, wraps there, and
        // the translate below is applied after the wrapping (the text jumps on
        // commit, when the canvas draws one line). Left text keeps its width.
        width: textAlign === "left" ? undefined : "max-content",
        minWidth: 20,
        minHeight: fontSize * 1.2 * scale,
        padding: "2px 4px",
        margin: "-2px -4px", // Offset padding so text aligns with click point
        // The editor's own line height, 1.2 em. The canvas draws a text shape
        // as a single `fillText` line, so this does not match anything there.
        lineHeight: 1.2,
        fontSize: fontSize * scale,
        fontFamily,
        fontWeight: fontWeightValue,
        fontStyle,
        textAlign,
        // The box is 4 px wider than the text on each side (padding), and the
        // margin only moves its left edge. A percentage is taken of the padded
        // box, so add back the 4 px (centre) or 8 px (right) of padding that
        // would otherwise put the typed text left of where the canvas draws it.
        transform:
          textAlign === "center"
            ? "translateX(calc(-50% + 4px))"
            : textAlign === "right"
              ? "translateX(calc(-100% + 8px))"
              : undefined,
        // Opacity goes on the colour, not the box, so the edit outline stays visible
        color:
          opacity < 1
            ? `color-mix(in srgb, ${textColor} ${Math.max(0, opacity) * 100}%, transparent)`
            : textColor,
        background: "transparent",
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        cursor: "text",
        zIndex,
        // Visual feedback that we're in edit mode
        boxShadow: "0 0 0 1px rgba(59, 130, 246, 0.5)",
        borderRadius: 2,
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
