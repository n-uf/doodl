"use client";

/**
 * DoodlCanvas - a drawing on one canvas
 *
 * A box with a `PageAnnotationLayer` over it, and under that a text layer if you want one. The box has the
 * size you give, or fills its parent and follows it.
 *
 * The document is the `doc` prop, else that of a `<DoodlDocumentProvider>`, else one of the canvas's own.
 */

import { DEFAULT_STYLE, type DoodlDocument, type PageSnapshot, type PageView, type ShapeStyle, type TextStyle } from "@n-uf/doodl";
import type { HistoryOptions } from "@n-uf/doodl/history";
import { parseState, serializeState } from "@n-uf/doodl/state";
import React, { useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { annotationSchema, createAnnotationDocument, setPageShapes, type AnnotationShape } from "./annotation-document";
import { useOwnDocument, useProvidedDocument } from "./document-context";
import { PageAnnotationLayer, type PageAnnotationLayerProps } from "./page-annotation-layer";

type LayerProps = PageAnnotationLayerProps<AnnotationShape>;

export interface DoodlCanvasRef {
  /** The drawing: its shapes, tool, styles, selection and undo, and every call that changes them */
  readonly doc: DoodlDocument<AnnotationShape>;
  /** The view, once the canvas is mounted */
  readonly view: PageView<AnnotationShape> | null;
  readonly canvas: HTMLCanvasElement | null;
  /** The element of `withTextLayer` */
  readonly textLayer: HTMLElement | null;
  /** The drawing as JSON, of the format of `@n-uf/doodl/state` */
  exportJSON(): string;
  /**
   * Replaces the drawing by a saved one, also one of version 26.x. The undo begins anew. Shapes that are not
   * valid are left out and counted. Throws, and changes nothing, for what is no drawing or is from a newer doodl.
   */
  importJSON(json: string): { readonly version: number; readonly dropped: number };
}

/**
 * What a drawing begins with (`initialShapes`, `initialTool`, `initialStyle`, `toolColors` and `history`) is for a
 * canvas that makes its own document. One that is given, by `doc` or by a `<DoodlDocumentProvider>`, stays as it is.
 */
export interface DoodlCanvasProps
  extends Omit<
    LayerProps,
    | "pageWidth"
    | "pageHeight"
    | "scale"
    | "shapes"
    | "tool"
    | "style"
    | "style_"
    | "textLayerRef"
    | "textLayerElement"
    | "maxDevicePixelRatio"
  > {
  ref?: React.Ref<DoodlCanvasRef>;
  /** Shapes to begin with (without `doc`) */
  initialShapes?: PageSnapshot<AnnotationShape>;
  /** Tool to begin with (without `doc`; default `"select"`) */
  initialTool?: string;
  /**
   * Style to begin with, laid over the default one (without `doc`). With it the highlighter and the text markup
   * tools draw in the document's style too; without it they have their own colours. (`toolColors` says otherwise.)
   */
  initialStyle?: ShapeStyle;
  /** Style of new text to begin with, and after that what changes in it */
  textStyle?: Partial<TextStyle>;
  /** Options of the undo, or `false` for none (without `doc`) */
  history?: HistoryOptions | false;
  /**
   * Width of the drawing in CSS pixels. Left out, it is as wide as its parent, and follows it: the parent
   * needs a size of its own.
   */
  width?: number;
  /** Height of the drawing in CSS pixels (see `width`) */
  height?: number;
  /** CSS pixels per unit of the drawing (default 1) */
  scale?: number;
  /** Cap on the canvas's pixel ratio */
  maxDpr?: number;
  /** Painted under the shapes (default: nothing, what is behind the canvas shows) */
  backgroundColor?: string;
  /** Additional className of the drawing layer */
  className?: string;
  /** Additional styles of the drawing layer */
  style?: React.CSSProperties;
  /** A layer of DOM text under the drawing, for the text markup tools */
  withTextLayer?: boolean;
  /** What is in it */
  textLayerContent?: React.ReactNode;
  textLayerClassName?: string;
  textLayerStyle?: React.CSSProperties;
}

/** The size of an element's content box, kept as it changes. */
function useSizeOf(ref: React.RefObject<HTMLElement | null>, isOn: boolean): { readonly width: number; readonly height: number } | null {
  const [size, setSize] = useState<{ readonly width: number; readonly height: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!isOn || !element) return;
    const update = (): void => {
      const { clientWidth: width, clientHeight: height } = element;
      // (hidden: the last size stays, and with it the view)
      if (width && height) setSize((was) => (was?.width === width && was.height === height ? was : { width, height }));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, isOn]);
  return size;
}

/**
 * A canvas to draw on, with undo, keys and an editor for text.
 *
 * ```tsx
 * const drawing = useRef<DoodlCanvasRef>(null);
 * <DoodlCanvas ref={drawing} width={800} height={600} initialTool="arrow" />
 * drawing.current?.doc.setTool("rect");
 * ```
 */
export function DoodlCanvas({
  ref,
  doc: givenDoc,
  pageId = "main",
  initialShapes,
  initialTool,
  initialStyle,
  toolColors,
  textStyle,
  history,
  renderConfig,
  width: givenWidth,
  height: givenHeight,
  scale = 1,
  maxDpr,
  backgroundColor,
  className,
  style,
  withTextLayer = false,
  textLayerContent,
  textLayerClassName,
  textLayerStyle,
  keyboard = true,
  viewRef,
  ...layer
}: DoodlCanvasProps): React.ReactElement {
  const provided = useProvidedDocument();
  const doc = useOwnDocument(givenDoc ?? provided, () =>
    createAnnotationDocument({
      pages: [{ id: pageId, shapes: initialShapes }],
      tool: initialTool,
      ...(initialStyle && { style: { ...DEFAULT_STYLE, ...initialStyle } }),
      toolColors: toolColors ?? (initialStyle ? "document" : "tool"),
      textStyle,
      history,
      renderConfig,
    })
  );

  const boxRef = useRef<HTMLDivElement>(null);
  const measured = useSizeOf(boxRef, givenWidth === undefined || givenHeight === undefined);
  const width = givenWidth ?? measured?.width;
  const height = givenHeight ?? measured?.height;

  const [textLayer, setTextLayer] = useState<HTMLElement | null>(null);
  const [view, setView] = useState<PageView<AnnotationShape> | null>(null);
  useImperativeHandle(viewRef, () => view!, [view]);
  useImperativeHandle(
    ref,
    () => ({
      doc,
      view,
      canvas: view?.canvas ?? null,
      textLayer,
      exportJSON: () => JSON.stringify(serializeState(doc)),
      importJSON(json) {
        const { state, sourceVersion, dropped } = parseState(json, annotationSchema);
        setPageShapes(
          doc,
          pageId,
          state.pages.flatMap(({ shapes }) => shapes),
          { origin: "host" }
        );
        doc.clearHistory();
        return { version: sourceVersion, dropped: dropped.length };
      },
    }),
    [doc, pageId, view, textLayer]
  );

  return (
    // Everything the layout depends on is an inline style, so it needs no stylesheet.
    <div ref={boxRef} style={{ position: "relative", width: givenWidth ?? "100%", height: givenHeight ?? "100%" }}>
      {withTextLayer && (
        <div
          ref={setTextLayer}
          className={textLayerClassName}
          style={{
            position: "absolute",
            inset: 0,
            overflow: "auto",
            zIndex: 1,
            // (a text tool makes it selectable while it is on)
            userSelect: "none",
            cursor: "default",
            ...textLayerStyle,
          }}
        >
          {textLayerContent}
        </div>
      )}
      {width && height ? (
        <PageAnnotationLayer
          {...layer}
          doc={doc}
          pageId={pageId}
          pageWidth={width / scale}
          pageHeight={height / scale}
          scale={scale}
          textLayerElement={textLayer}
          textStyle={textStyle}
          renderConfig={renderConfig}
          maxDevicePixelRatio={maxDpr}
          keyboard={keyboard}
          viewRef={setView}
          className={className}
          style_={{ zIndex: 10, background: backgroundColor, ...style }}
        />
      ) : null}
    </div>
  );
}

export default DoodlCanvas;
