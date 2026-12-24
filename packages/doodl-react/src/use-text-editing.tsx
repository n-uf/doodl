"use client";

/**
 * Inline text editing over a canvas (Figma-like): the logic `<Doodl>` and
 * `PageAnnotationLayer` share.
 *
 * With the text tool a click opens the editor at the click point (new text, in
 * the instance's text style as of that click), or on the placed text under it
 * (an editable text: see below). A mouse click opens it on
 * pointerdown; a touch or pen tap on the click the browser sends after it, at
 * the pointerdown point, when the pointer moved 8 px or less (a swipe that
 * scrolls the page, a long press, or a touch that stops a scrolling page sends
 * no click and opens nothing, so a phone's keyboard does not rise). With any
 * tool a double-click on placed text opens it on that text. The text keeps its
 * id, font, width and rotation: only the words change. Enter commits, Escape
 * cancels and puts the text back.
 *
 * An edit of placed text is ONE undo step, and none when it is cancelled or
 * nothing changed. While the editor is open the text is hidden from the canvas
 * with no history (`hideShape`), so the canvas does not draw it under the
 * editor; a commit puts it back as it was (`showShape`, no bounds policy) and
 * then changes its words with `updateShape`: one step, whose undo restores the
 * old words, with the id kept.
 *
 * The hook owns the editing state and returns the pieces to render inside a
 * positioned box that sits over the canvas, at the canvas's top-left corner:
 * `overlay` (catches the click of the text tool) and `editor`; and
 * `onDoubleClick` for the canvas.
 */

import {
  getShapeBounds,
  isEditable,
  type DrawShape,
  type DrawTool,
  type Point,
  type ShapeStyle,
  type TextShape,
  type TextStyle,
} from "@n-uf/doodl";
import React, {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { TextEditor, type TextEditorState } from "./components";
import type { HiddenShape } from "./shape-hiding";
import { createStyledTextShape, newTextShapeStyle } from "./text-shape";

/**
 * What the inline editor is doing: the editor's own state, plus the text style
 * it was opened with (so what you type looks like what you get, even if the
 * `textStyle` prop changes meanwhile) and, when editing placed text, the
 * original shape (a commit changes its words, a cancel leaves it as it was)
 * and the hidden copy that puts it back on the canvas.
 */
interface TextEditSession extends TextEditorState {
  textStyle: TextStyle;
  shape?: TextShape;
  hidden?: HiddenShape | null;
}

/** A press of a finger or pen with the text tool: it opens the editor if it ends as a tap */
interface TextPress {
  pointerId: number;
  /** Where it went down, in client px (to measure the drift) */
  clientX: number;
  clientY: number;
  /** Where it went down, in canvas units (where the editor opens) */
  point: Point;
  /** The finger or pen has lifted; the click that makes it a tap may follow */
  up: boolean;
}

/** A press that moves farther than this (CSS px) is a swipe, not a tap */
const TAP_SLOP = 8;

const strayed = (
  press: TextPress,
  e: { clientX: number; clientY: number }
): boolean =>
  Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) > TAP_SLOP;

/** The text style a placed text shape has (what the editor renders it with) */
function textStyleOfShape(shape: TextShape): TextStyle {
  return {
    fontFamily: shape.fontFamily,
    fontSize: shape.fontSize,
    fontWeight: shape.fontWeight ?? "normal",
    fontStyle: shape.fontStyle ?? "normal",
    textAlign: shape.textAlign ?? "left",
    color: shape.style.fill,
    opacity: shape.style.fillOpacity ?? 1,
  };
}

export interface UseTextEditingOptions {
  /** The current tool: the editor opens on a click while it is "text" */
  tool: DrawTool;
  /** Canvas scale: a page's zoom, or the `scale` of `<Doodl>` */
  scale: number;
  /** The canvas the editor sits over (its box is the origin of shape units) */
  getCanvas: () => HTMLCanvasElement | null;
  /** The shapes a double-click can open (text shapes are the ones that count) */
  getShapes: () => DrawShape[];
  /** The drawing style: new text takes its fill when the text style has no colour */
  getStyle: () => ShapeStyle;
  /** The text style for new text, read each time a click opens the editor */
  getTextStyle: () => TextStyle;
  /** Add the committed shape (one undo step) */
  addShape: (shape: DrawShape) => void;
  /**
   * Change placed text as one undo step, with the bounds policy applied (a
   * lengthened text is held to the page). The id is kept.
   */
  updateShape: (id: string, updates: Partial<DrawShape>) => void;
  /**
   * Take placed text off the canvas while it is edited, with no undo step
   * (null when there is no canvas to take it off)
   */
  hideShape: (id: string) => HiddenShape | null;
  /**
   * Put hidden text back exactly as it was, with no undo step and no bounds
   * policy (text may sit past the page edge). False when the shapes were
   * replaced meanwhile: the text is dropped, and a commit changes nothing.
   */
  showShape: (hidden: HiddenShape) => boolean;
  /** The text tool's cursor, shown by its overlay (the core's `getToolCursor`) */
  cursor: string;
  /** Extra style of the text tool's overlay (for example `pointerEvents`) */
  overlayStyle?: React.CSSProperties;
  /** No editing at all (a read-only page): no overlay, and a double-click does nothing */
  disabled?: boolean;
}

export interface UseTextEditingReturn {
  /** True while the tool is "text" */
  isTextTool: boolean;
  /** True while the editor is open */
  editing: boolean;
  /**
   * Commit what is typed now, as Enter does (an empty text cancels, and placed
   * text goes back as it was). For a host that is about to tear the surface
   * down, while the editor is still in the DOM; does nothing when none is open.
   */
  flush: () => void;
  /** For the canvas's `onDoubleClick`: opens the editor on the text under the pointer */
  onDoubleClick: (e: React.MouseEvent) => void;
  /** The text tool's click catcher (null unless the tool is "text" and no editor is open) */
  overlay: React.ReactElement | null;
  /** The editor (null unless one is open) */
  editor: React.ReactElement | null;
}

export function useTextEditing(
  options: UseTextEditingOptions
): UseTextEditingReturn {
  const { tool, scale, cursor, overlayStyle, disabled = false } = options;

  // The latest options, read by the handlers: the callbacks below are stable
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  const [textEditState, setTextEditState] = useState<TextEditSession | null>(
    null
  );

  // Check if text tool is active
  const isTextTool = tool === "text" && !disabled;

  // Get canvas point from pointer event
  const getCanvasPoint = useCallback(
    (e: React.PointerEvent | React.MouseEvent): Point => {
      const canvas = optionsRef.current.getCanvas();
      if (!canvas) return { x: 0, y: 0 };

      const { scale: current } = optionsRef.current;
      const rect = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) / current,
        y: (e.clientY - rect.top) / current,
      };
    },
    []
  );

  // The topmost editable text shape under `point`. The bounds are the core's,
  // measured on the canvas, so they follow the font (a serif or cursive text
  // is not 0.6 em per character) and the alignment.
  const findEditableText = useCallback((point: Point): TextShape | undefined => {
    const ctx = optionsRef.current.getCanvas()?.getContext("2d") ?? undefined;
    const shapes = optionsRef.current.getShapes();
    for (let i = shapes.length - 1; i >= 0; i--) {
      const s = shapes[i]!;
      if (s.type !== "text") continue;
      // Text that cannot be edited (an anchored or backdrop shape) stays shut
      if (!isEditable(s.behavior)) continue;
      const b = getShapeBounds(s, ctx);
      if (
        point.x >= b.x &&
        point.x <= b.x + b.width &&
        point.y >= b.y &&
        point.y <= b.y + b.height
      ) {
        return s as TextShape;
      }
    }
    return undefined;
  }, []);

  // Open the editor on placed text. It keeps its own font, size and colour
  // while it is edited, and is hidden from the canvas (no undo step) until the
  // editor closes.
  const openShape = useCallback((textShape: TextShape) => {
    setTextEditState({
      position: { x: textShape.x, y: textShape.y },
      editingShapeId: textShape.id,
      initialText: textShape.text,
      textStyle: textStyleOfShape(textShape),
      shape: textShape,
      hidden: optionsRef.current.hideShape(textShape.id),
    });
  }, []);

  // Open the editor for a click of the text tool at `point`: on the editable
  // text under it, else for new text in the text style as of now
  const openAt = useCallback(
    (point: Point) => {
      const existing = findEditableText(point);
      if (existing) {
        openShape(existing);
        return;
      }
      setTextEditState({
        position: point,
        textStyle: optionsRef.current.getTextStyle(),
      });
    },
    [findEditableText, openShape]
  );

  // A touch or pen press that may become a tap (see `handleClick`)
  const pressRef = useRef<TextPress | null>(null);
  // The overlay is gone (another tool, an editor open): so is its press
  useLayoutEffect(() => {
    if (!isTextTool || textEditState) pressRef.current = null;
  }, [isTextTool, textEditState]);

  // Handle pointer down - intercept BEFORE core doodl handles it for text tool
  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      // Only intercept for text tool when not currently editing
      if (!isTextTool || textEditState) return;

      // Prevent the core doodl PointerDriver from handling this
      e.stopPropagation();

      if (e.pointerType !== "touch" && e.pointerType !== "pen") {
        // A click opens the editor at once. (A synthetic event with no
        // `pointerType` is treated as the mouse, as it was before.)
        e.preventDefault();
        pressRef.current = null;
        openAt(getCanvasPoint(e));
        return;
      }

      // Touch and pen: a press may be the start of a swipe (the page scrolls),
      // a pinch, a long press or a touch that stops a scrolling page, and an
      // editor opened now would take focus and raise the keyboard. Wait for
      // the click the browser sends after a tap (not `preventDefault`ed here:
      // iOS sends no click for a cancelled pointerdown).
      const stale = pressRef.current;
      if (stale && !stale.up) {
        // A second finger while the first is down: a gesture, not a tap
        pressRef.current = null;
        return;
      }
      // (a press that lifted and got no click is stale: this replaces it)
      if (!e.isPrimary) return;
      pressRef.current = {
        pointerId: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        point: getCanvasPoint(e),
        up: false,
      };
      // A pen has no implicit capture: keep its moves and its pointerup here
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // an unknown or released pointer: its events still reach the overlay
      }
    },
    [isTextTool, textEditState, getCanvasPoint, openAt]
  );

  // A press that strays too far is a swipe: no tap
  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    const press = pressRef.current;
    if (press?.pointerId === e.pointerId && strayed(press, e)) {
      pressRef.current = null;
    }
  }, []);

  // The finger or pen lifts: a tap if it stayed put, but only the click that
  // the browser sends next says so (it sends none for a long press or for a
  // touch that stops a scroll)
  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    if (strayed(press, e)) pressRef.current = null;
    else press.up = true;
  }, []);

  // A tap (touch or pen) opens the editor on its click, at the pointerdown
  // point. The editor takes focus in this event, a user gesture everywhere,
  // which is what lets a phone raise its keyboard. (A mouse click opened it on
  // pointerdown and has no press.)
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      const press = pressRef.current;
      if (!press?.up) return;
      pressRef.current = null;
      if (!strayed(press, e)) openAt(press.point);
    },
    [openAt]
  );

  // The browser took the touch (to scroll, say): no tap
  const handlePointerCancel = useCallback((e: React.PointerEvent) => {
    if (pressRef.current?.pointerId === e.pointerId) pressRef.current = null;
  }, []);

  // Handle double-click to edit existing text shape
  const onDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (textEditState || disabled) return;

      const textShape = findEditableText(getCanvasPoint(e));
      if (textShape) {
        e.stopPropagation();
        e.preventDefault();
        openShape(textShape);
      }
    },
    [textEditState, disabled, getCanvasPoint, findEditableText, openShape]
  );

  // Handle text commit
  const handleTextCommit = useCallback(
    (text: string) => {
      if (!textEditState) return;

      // Edited text keeps its own font and style (only the words change); new
      // text is made as the core's text tool makes it, from the text style the
      // editor was opened with.
      if (textEditState.shape) {
        const { shape, hidden } = textEditState;
        // The text goes back where it was, exactly: the bounds policy is off
        // for it (it may sit past the edge), and it is no undo step. If the
        // shapes were replaced meanwhile it is dropped, not carried over.
        const shown = hidden ? optionsRef.current.showShape(hidden) : true;
        // New words are the one undo step, and the bounds policy holds a
        // lengthened text to the canvas. The same words change nothing.
        if (shown && text !== shape.text) {
          optionsRef.current.updateShape(shape.id, { text });
        }
      } else {
        optionsRef.current.addShape(
          createStyledTextShape(
            text,
            textEditState.position.x,
            textEditState.position.y,
            textEditState.textStyle,
            optionsRef.current.getStyle()
          )
        );
      }
      setTextEditState(null);
    },
    [textEditState]
  );

  // Handle text cancel
  const handleTextCancel = useCallback(() => {
    // If we were editing an existing shape, put it back as it was (no undo step)
    if (textEditState?.hidden) {
      optionsRef.current.showShape(textEditState.hidden);
    }
    setTextEditState(null);
  }, [textEditState]);

  // Commit what is typed now (what Enter does), from outside the editor
  const commitRef = useRef<(() => void) | null>(null);
  const flush = useCallback(() => commitRef.current?.(), []);

  const overlay =
    isTextTool && !textEditState ? (
      // Text tool overlay - intercepts clicks before core doodl
      <div
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 15,
          cursor,
          background: "transparent",
          // Pan and pinch work; a tap is not held back for a double-tap zoom
          touchAction: "manipulation",
          ...overlayStyle,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={handleClick}
      />
    ) : null;

  const editor = textEditState ? (
    // Inline Text Editor (Figma-like)
    <TextEditor
      position={textEditState.position}
      style={newTextShapeStyle(textEditState.textStyle, options.getStyle())}
      fontSize={textEditState.textStyle.fontSize}
      fontFamily={textEditState.textStyle.fontFamily}
      fontWeight={textEditState.textStyle.fontWeight}
      fontStyle={textEditState.textStyle.fontStyle}
      textAlign={textEditState.textStyle.textAlign}
      opacity={textEditState.textStyle.opacity}
      initialText={textEditState.initialText}
      scale={scale}
      onCommit={handleTextCommit}
      onCancel={handleTextCancel}
      zIndex={20}
      commitRef={commitRef}
    />
  ) : null;

  return {
    isTextTool,
    editing: textEditState !== null,
    flush,
    onDoubleClick,
    overlay,
    editor,
  };
}
