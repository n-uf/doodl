"use client";

/**
 * ImageAnnotation - draw marks over an image, stored in image pixels.
 *
 * A thin wrapper over `PageAnnotationLayer`: the image is the page. Its native
 * size (`naturalWidth` x `naturalHeight`, read on load) is the page size, and
 * the scale is the displayed width over the native width, so a mark drawn at
 * any display size, zoom or device pixel ratio is saved in image pixels and
 * sits on the same image pixel when the image is shown at another size.
 *
 * The image is shown in a stage whose size is a whole number of CSS pixels,
 * the size of the layer's canvas, so the marks cover the image box exactly.
 * No new engine code: this file only measures and sizes.
 */

import type {
  ActivationAnimationType,
  DrawShape,
  DrawTool,
  ShapeStyle,
  TextStyle,
} from "@n-uf/doodl";
import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { PageAnnotationController } from "./page-annotation-controller";
import { PageAnnotationLayer } from "./page-annotation-layer";

export interface ImageAnnotationProps {
  /** The image URL (any `<img src>`: a path, a data URL, a blob URL). */
  src: string;
  /** Alternative text of the image (required: the marks are not text). */
  alt: string;
  /**
   * Shapes in IMAGE PIXELS (the image's natural size), so a saved file does
   * not depend on how large the image is shown.
   */
  shapes?: DrawShape[];
  /** Called with the shapes in image pixels when they change. */
  onShapesChange?: (shapes: DrawShape[]) => void;
  /** Current tool (default `"select"`) */
  tool?: DrawTool;
  /**
   * Style of new shapes. Its pixel values (stroke width, font size) are in
   * image pixels too, so they scale with the image.
   */
  style?: ShapeStyle;
  /** The text style for new text, as of `PageAnnotationLayer`. */
  textStyle?: Partial<TextStyle>;
  /** Called when the text style for new text changes. */
  onTextStyleChange?: (style: TextStyle) => void;
  /** Called when undo or redo becomes (un)available. */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** Selection only: no drawing, editing, dragging or resizing (default false). */
  readOnly?: boolean;
  /** Whether the annotation layer is mounted (default true); the image shows either way. */
  enabled?: boolean;
  /** Allow activation-frame `ping()` animation (default true). */
  enablePing?: boolean;
  /** Default `ping()` animation when `type` is omitted. */
  defaultActivationAnimation?: ActivationAnimationType;
  /**
   * CSS width of the component: a number (px) or any CSS length. Default
   * `"100%"`: the image fits its container's width, keeps its aspect ratio and
   * is redrawn, marks included, when the container is resized.
   */
  width?: number | string;
  /**
   * A multiplier on the fitted size, for hosts that zoom (default 1). At 2 the
   * image is twice as wide as the box `width` gives; the part beyond the box
   * overflows it, so put a scrolling container around. The shapes are not
   * changed, they stay in image pixels.
   */
  zoom?: number;
  /** Additional className of the outer wrapper (looks only). */
  className?: string;
  /** Additional styles of the outer wrapper. */
  wrapperStyle?: React.CSSProperties;
  /** Expose the page controller (the layer's, in image pixels). */
  controllerRef?: React.MutableRefObject<PageAnnotationController | null>;
  /** Called once the image has loaded, with its natural size. */
  onLoad?: (size: { width: number; height: number }) => void;
  /** Called when the image fails to load. No annotation layer is shown then. */
  onError?: () => void;
}

interface Natural {
  src: string;
  width: number;
  height: number;
}

export const ImageAnnotation: React.FC<ImageAnnotationProps> = ({
  src,
  alt,
  shapes,
  onShapesChange,
  tool = "select",
  style,
  textStyle,
  onTextStyleChange,
  onHistoryChange,
  readOnly = false,
  enabled = true,
  enablePing,
  defaultActivationAnimation,
  width = "100%",
  zoom = 1,
  className,
  wrapperStyle,
  controllerRef,
  onLoad,
  onError,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState<Natural | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // The wrapper's content width in CSS pixels (null until measured)
  const [available, setAvailable] = useState<number | null>(null);

  const onLoadRef = useRef(onLoad);
  const onErrorRef = useRef(onError);
  onLoadRef.current = onLoad;
  onErrorRef.current = onError;
  // The src whose outcome was reported (the load event and the check of an
  // image that was already complete at mount must not both report it)
  const settledRef = useRef<string | null>(null);

  const settle = useCallback(
    (img: HTMLImageElement, forSrc: string) => {
      if (settledRef.current === forSrc) return;
      settledRef.current = forSrc;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        const size = { width: img.naturalWidth, height: img.naturalHeight };
        setFailedSrc(null);
        setNatural({ src: forSrc, ...size });
        onLoadRef.current?.(size);
      } else {
        setNatural(null);
        setFailedSrc(forSrc);
        onErrorRef.current?.();
      }
    },
    [],
  );

  // An image that finished loading before React attached its handlers (cached,
  // or loaded before hydration) fires no event we can hear
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (img?.complete && settledRef.current !== src) settle(img, src);
  }, [src, settle]);

  // The width the image may take: the wrapper's content box, kept by a ResizeObserver
  useLayoutEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    setAvailable(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setAvailable(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const failed = failedSrc === src;
  const nat = !failed && natural?.src === src ? natural : null;

  // The stage is a whole number of CSS pixels, as the layer's canvas is
  // (`round(native * scale)`), so the canvas and the image have the same box.
  const factor = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  let stage: { width: number; height: number; scale: number } | null = null;
  if (nat && available !== null && available > 0) {
    const stageWidth = Math.round(available * factor);
    const scale = stageWidth / nat.width;
    const stageHeight = Math.round(nat.height * scale);
    if (stageWidth > 0 && stageHeight > 0) {
      stage = { width: stageWidth, height: stageHeight, scale };
    }
  }

  return (
    <div
      ref={wrapperRef}
      className={className}
      data-doodl-image-annotation=""
      style={{ width, ...wrapperStyle }}
    >
      {failed ? (
        <div role="img" aria-label={alt} data-doodl-image-error="">
          {alt}
        </div>
      ) : (
        <div
          data-doodl-image-stage=""
          style={{
            position: "relative",
            width: stage ? stage.width : "100%",
            height: stage ? stage.height : undefined,
          }}
        >
          <img
            ref={imgRef}
            src={src}
            alt={alt}
            draggable={false}
            onLoad={(event) => settle(event.currentTarget, src)}
            onError={(event) => settle(event.currentTarget, src)}
            style={{
              display: "block",
              width: "100%",
              height: stage ? "100%" : "auto",
            }}
          />
          {nat && stage ? (
            <PageAnnotationLayer
              pageWidth={nat.width}
              pageHeight={nat.height}
              scale={stage.scale}
              shapes={shapes}
              onShapesChange={onShapesChange}
              tool={tool}
              style={style}
              textStyle={textStyle}
              onTextStyleChange={onTextStyleChange}
              onHistoryChange={onHistoryChange}
              readOnly={readOnly}
              enabled={enabled}
              enablePing={enablePing}
              defaultActivationAnimation={defaultActivationAnimation}
              controllerRef={controllerRef}
            />
          ) : null}
        </div>
      )}
    </div>
  );
};

export default ImageAnnotation;
