"use client";

/**
 * Doodl - React component for canvas drawing
 *
 * A simple, self-contained drawing canvas component.
 * Supports Figma-like inline text editing.
 */

import {
  getShapeBounds,
  getShapeCreationBehavior,
  getToolTargetShape,
  type Doodl as DoodlInstance,
  type DrawShape,
  type DrawTool,
  type Point,
  type ShapeStyle,
  type TextShape,
  type TextStyle,
} from "@n-uf/doodl";
import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { TextEditor, type TextEditorState } from "./components";
import { createStyledTextShape, newTextShapeStyle } from "./text-shape";
import { useDoodl, type UseDoodlOptions } from "./use-doodl";

/**
 * What the inline editor is doing: the editor's own state, plus the text style
 * it was opened with (so what you type looks like what you get, even if the
 * `textStyle` prop changes meanwhile) and, when editing placed text, the
 * original shape, which a commit or a cancel puts back with its own font.
 */
interface TextEditSession extends TextEditorState {
  textStyle: TextStyle;
  shape?: TextShape;
}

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

export interface DoodlProps extends Omit<UseDoodlOptions, "sizeRef"> {
  /**
   * Canvas width in CSS pixels. Omit it, together with `height`, and the
   * component fills its parent: the parent needs a size, and the canvas buffer
   * follows it (times the device pixel ratio) as it changes.
   * Calling `setDimensions` on the instance stops the following.
   */
  width?: number;
  /** Canvas height in CSS pixels (see `width`) */
  height?: number;
  /** Additional className for canvas */
  className?: string;
  /** Additional styles for canvas */
  style?: React.CSSProperties;
  /** Whether to include a text layer for text-highlight tool */
  withTextLayer?: boolean;
  /** Content to render in text layer (for text-highlight tool) */
  textLayerContent?: React.ReactNode;
  /** Additional className for text layer */
  textLayerClassName?: string;
  /** Additional styles for text layer */
  textLayerStyle?: React.CSSProperties;
}

export interface DoodlRef {
  /** Doodl instance */
  doodl: DoodlInstance | null;
  /** Canvas element */
  canvas: HTMLCanvasElement | null;
  /** Text layer element */
  textLayer: HTMLElement | null;
  /** Current shapes */
  shapes: DrawShape[];
  /** Current tool */
  tool: DrawTool;
  /** Current style */
  style: ShapeStyle;
  /** The text style for new text, as of the last render */
  textStyle: TextStyle;
  /** Selected shape IDs */
  selectedIds: string[];
  /** Can undo */
  canUndo: boolean;
  /** Can redo */
  canRedo: boolean;
  /** Set current tool */
  setTool: (tool: DrawTool) => void;
  /** Set current style */
  setStyle: (style: Partial<ShapeStyle>) => void;
  /**
   * Change the text style for new text (font family, size, weight, style,
   * alignment, colour, opacity). Placed text keeps what it has.
   */
  setTextStyle: (style: Partial<TextStyle>) => void;
  /** The text style for new text, read from the instance now (always current) */
  getTextStyle: () => TextStyle;
  /** Set shapes */
  setShapes: (shapes: DrawShape[]) => void;
  /** Undo last action */
  undo: () => void;
  /** Redo last undone action */
  redo: () => void;
  /** Clear all shapes */
  clear: () => void;
  /** Delete selected shapes */
  deleteSelected: () => void;
  /** Export state as JSON string */
  exportJSON: () => string;
  /**
   * Import state from a JSON string. Returns the file's `version` and how many
   * invalid shapes were `dropped`; throws, and changes nothing, for a file the
   * core refuses (not JSON, not a drawing, made by a newer doodl).
   */
  importJSON: (json: string) => { version: number; dropped: number } | undefined;
}

/**
 * Doodl React Component
 *
 * A self-contained canvas drawing component with optional text layer support.
 *
 * @example
 * ```tsx
 * // Basic usage
 * <Doodl width={800} height={600} />
 *
 * // With ref for imperative control
 * const doodlRef = useRef<DoodlRef>(null);
 * <Doodl ref={doodlRef} width={800} height={600} />
 * doodlRef.current?.setTool("rect");
 *
 * // With text layer for highlighting
 * <Doodl
 *   width={800}
 *   height={600}
 *   withTextLayer
 *   textLayerContent={<p>Selectable text...</p>}
 * />
 * ```
 */
export const Doodl = forwardRef<DoodlRef, DoodlProps>(function Doodl(
  {
    width,
    height,
    className = "",
    style: styleProp,
    withTextLayer = false,
    textLayerContent,
    textLayerClassName = "",
    textLayerStyle,
    // UseDoodlOptions
    initialShapes,
    initialTool,
    initialStyle,
    textStyle: textStyleProp,
    backgroundColor,
    scale = 1,
    readOnly,
    enablePing,
    defaultActivationAnimation,
    selectionOptions,
    clampInput,
    boundsPolicy,
    onShapesChange,
    onSelectionChange,
    onToolChange,
    onStyleChange,
    onTextStyleChange,
    onHistoryChange,
  },
  ref
) {
  // The box the buffer follows when `width` / `height` are not given
  const boxRef = useRef<HTMLDivElement>(null);
  const {
    doodl,
    doodlRef,
    canvasRef,
    textLayerRef,
    shapes,
    tool,
    style,
    textStyle,
    selectedIds,
    canUndo,
    canRedo,
    setTool,
    setStyle,
    setTextStyle,
    setShapes,
    undo,
    redo,
    clear,
    deleteSelected,
    exportJSON,
    importJSON,
  } = useDoodl({
    width,
    height,
    sizeRef: boxRef,
    initialShapes,
    initialTool,
    initialStyle,
    textStyle: textStyleProp,
    backgroundColor,
    scale,
    readOnly,
    enablePing,
    defaultActivationAnimation,
    selectionOptions,
    clampInput,
    boundsPolicy,
    onShapesChange,
    onSelectionChange,
    onToolChange,
    onStyleChange,
    onTextStyleChange,
    onHistoryChange,
  });

  // =========================================================================
  // TEXT EDITING STATE (Figma-like inline text)
  // =========================================================================

  const [textEditState, setTextEditState] = useState<TextEditSession | null>(
    null
  );

  // Check if text tool is active
  const isTextTool = tool === "text";

  // Determine if current tool requires text selection (shape-centric)
  const isTextSelectionMode = useMemo(() => {
    const targetShape = getToolTargetShape(tool);
    if (!targetShape) return false;
    const behavior = getShapeCreationBehavior(targetShape);
    return behavior.mode === "text-selection";
  }, [tool]);

  // Get canvas point from pointer event
  const getCanvasPoint = useCallback(
    (e: React.PointerEvent | React.MouseEvent): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };

      const rect = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) / scale,
        y: (e.clientY - rect.top) / scale,
      };
    },
    [canvasRef, scale]
  );

  // Handle pointer down - intercept BEFORE core doodl handles it for text tool
  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      // Only intercept for text tool when not currently editing
      if (!isTextTool || textEditState) return;

      // Prevent the core doodl PointerDriver from handling this
      e.stopPropagation();
      e.preventDefault();

      const point = getCanvasPoint(e);
      // New text takes the instance's text style, as of now
      setTextEditState({
        position: point,
        textStyle: doodl?.getTextStyle() ?? textStyle,
      });
    },
    [isTextTool, textEditState, getCanvasPoint, doodl, textStyle]
  );

  // Handle double-click to edit existing text shape
  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (textEditState) return;

      const point = getCanvasPoint(e);

      // Find text shape at this point. The bounds are the core's, measured on
      // the canvas, so they follow the font (a serif or cursive text is not
      // 0.6 em per character) and the alignment.
      const ctx = canvasRef.current?.getContext("2d") ?? undefined;
      const textShape = shapes.find((s): s is TextShape => {
        if (s.type !== "text") return false;
        const b = getShapeBounds(s, ctx);
        return (
          point.x >= b.x &&
          point.x <= b.x + b.width &&
          point.y >= b.y &&
          point.y <= b.y + b.height
        );
      });

      if (textShape) {
        // Enter edit mode for this shape
        e.stopPropagation();
        e.preventDefault();
        setTextEditState({
          position: { x: textShape.x, y: textShape.y },
          editingShapeId: textShape.id,
          initialText: textShape.text,
          // The text keeps its own font, size and colour while it is edited
          textStyle: textStyleOfShape(textShape),
          shape: textShape,
        });
        // Remove the shape while editing (will re-add on commit)
        doodl?.removeShape(textShape.id);
      }
    },
    [textEditState, getCanvasPoint, shapes, doodl, canvasRef]
  );

  // Handle text commit
  const handleTextCommit = useCallback(
    (text: string) => {
      if (!textEditState) return;

      // Edited text keeps its own font and style (only the words change); new
      // text is made as the core's text tool makes it, from the text style the
      // editor was opened with.
      const newShape: TextShape = textEditState.shape
        ? { ...textEditState.shape, text }
        : createStyledTextShape(
            text,
            textEditState.position.x,
            textEditState.position.y,
            textEditState.textStyle,
            style
          );

      doodl?.addShape(newShape);
      setTextEditState(null);
    },
    [textEditState, style, doodl]
  );

  // Handle text cancel
  const handleTextCancel = useCallback(() => {
    // If we were editing an existing shape, put it back as it was
    if (textEditState?.shape) {
      doodl?.addShape(textEditState.shape);
    }
    setTextEditState(null);
  }, [textEditState, doodl]);

  // =========================================================================
  // IMPERATIVE HANDLE
  // =========================================================================

  // Expose imperative handle. `doodl`, `canvas` and `textLayer` are getters on
  // the live refs, so the handle is right from the parent's first effect on,
  // not after the first re-render.
  useImperativeHandle(
    ref,
    () => ({
      get doodl() {
        return doodlRef.current;
      },
      get canvas() {
        return canvasRef.current;
      },
      get textLayer() {
        return textLayerRef.current;
      },
      shapes,
      tool,
      style,
      textStyle,
      selectedIds,
      canUndo,
      canRedo,
      setTool,
      setStyle,
      setTextStyle,
      getTextStyle: () => doodlRef.current?.getTextStyle() ?? textStyle,
      setShapes,
      undo,
      redo,
      clear,
      deleteSelected,
      exportJSON,
      importJSON,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the refs are stable, don't need to be in deps
    [
      doodl,
      shapes,
      tool,
      style,
      textStyle,
      selectedIds,
      canUndo,
      canRedo,
      setTool,
      setStyle,
      setTextStyle,
      setShapes,
      undo,
      redo,
      clear,
      deleteSelected,
      exportJSON,
      importJSON,
    ]
  );

  // =========================================================================
  // RENDER
  // =========================================================================

  return (
    // Everything the layout depends on is an inline style, so the component
    // needs no stylesheet and no utility-class framework.
    <div
      ref={boxRef}
      style={{
        position: "relative",
        width: width ?? "100%",
        height: height ?? "100%",
      }}
    >
      {/* Text layer (optional, for text selection tools) */}
      {withTextLayer && (
        <div
          ref={textLayerRef as React.RefObject<HTMLDivElement>}
          className={textLayerClassName || undefined}
          style={{
            position: "absolute",
            inset: 0,
            overflow: "auto",
            zIndex: 1,
            userSelect: isTextSelectionMode ? "text" : "none",
            cursor: isTextSelectionMode ? "text" : "default",
            ...textLayerStyle,
          }}
        >
          {textLayerContent}
        </div>
      )}

      {/* Canvas */}
      {/* NOTE: Do NOT set width/height attributes here!
          RenderDriver handles canvas buffer sizing with DPR for crisp Retina rendering.
          Setting dimensions here would override DPR-aware sizing and cause blurry rendering. */}
      <canvas
        ref={canvasRef}
        className={className || undefined}
        style={{
          position: "absolute",
          inset: 0,
          // CSS dimensions for layout (RenderDriver also sets these for DPR).
          // Left out when auto-sizing: the instance writes the measured size.
          ...(width !== undefined ? { width } : null),
          ...(height !== undefined ? { height } : null),
          zIndex: 10,
          pointerEvents: isTextSelectionMode || isTextTool ? "none" : "auto",
          ...styleProp,
        }}
        onDoubleClick={handleDoubleClick}
      />

      {/* Text tool overlay - intercepts clicks before core doodl */}
      {isTextTool && !textEditState && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 15,
            cursor: "text",
            background: "transparent",
          }}
          onPointerDown={handlePointerDown}
        />
      )}

      {/* Inline Text Editor (Figma-like) */}
      {textEditState && (
        <TextEditor
          position={textEditState.position}
          style={newTextShapeStyle(textEditState.textStyle, style)}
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
        />
      )}
    </div>
  );
});

export default Doodl;
