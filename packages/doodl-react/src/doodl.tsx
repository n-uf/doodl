"use client";

/**
 * Doodl - React component for canvas drawing
 *
 * A simple, self-contained drawing canvas component.
 * Supports Figma-like inline text editing.
 */

import {
  getShapeCreationBehavior,
  getToolColor,
  getToolCursor,
  getToolTargetShape,
  type Doodl as DoodlInstance,
  type DrawShape,
  type DrawTool,
  type ShapeStyle,
  type TextStyle,
} from "@n-uf/doodl";
import React, {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import { hideShape, showShape } from "./shape-hiding";
import { useTextEditing } from "./use-text-editing";
import { useDoodl, type UseDoodlOptions } from "./use-doodl";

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
    keyboard,
    touch,
    mergeHighlights,
    minStrokePx,
    selectionAdjustingTools,
    cursors,
    history,
    onBeforePress,
    performanceConfig,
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
    keyboard,
    touch,
    mergeHighlights,
    minStrokePx,
    selectionAdjustingTools,
    cursors,
    history,
    onBeforePress,
    performanceConfig,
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

  // The click, the double-click, the editor and its commit and cancel are the
  // shared hook's (`PageAnnotationLayer` uses it too)
  const {
    isTextTool,
    onDoubleClick: handleDoubleClick,
    overlay: textToolOverlay,
    editor: textEditor,
  } = useTextEditing({
    tool,
    scale,
    getCanvas: () => canvasRef.current,
    getShapes: () => shapes,
    getStyle: () => style,
    // New text takes the instance's text style, as of now
    getTextStyle: () => doodl?.getTextStyle() ?? textStyle,
    addShape: (shape) => doodl?.addShape(shape),
    // An edit of placed text is one undo step: the text is hidden while it is
    // edited (no history), put back as it was (text past the edge is not
    // moved), and a commit changes its words
    updateShape: (id, updates) => doodl?.updateShapes([{ id, updates }]),
    hideShape: (id) => (doodl ? hideShape(doodl, id) : null),
    showShape: (hidden) => (doodl ? showShape(doodl, hidden) : true),
    // The overlay covers the canvas, so it shows the tool's cursor in its place
    cursor: getToolCursor("text", getToolColor("text", style, textStyle), cursors),
    // A read-only instance opens no editor, whatever tool it is given
    disabled: readOnly,
  });

  // Determine if current tool requires text selection (shape-centric)
  const isTextSelectionMode = useMemo(() => {
    const targetShape = getToolTargetShape(tool);
    if (!targetShape) return false;
    const behavior = getShapeCreationBehavior(targetShape);
    return behavior.mode === "text-selection";
  }, [tool]);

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
            // (the core shows the marker's here while its tool is on, and puts this back)
            cursor: "default",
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
      {textToolOverlay}

      {/* Inline Text Editor (Figma-like) */}
      {textEditor}
    </div>
  );
});

export default Doodl;
