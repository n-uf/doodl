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
 * Layout, in three parts:
 * - the wrapper (the component's box, `width` wide) is positioned and, once the
 *   image is known, as high as the stage;
 * - the SIZER sits in the wrapper's flow, takes the fit width (the wrapper's
 *   width, capped by `maxHeight`, and by the natural width where the parent
 *   shrinks to its content) and is what the ResizeObserver measures. It never
 *   contains the stage, so a zoom cannot feed back into the measure, whatever
 *   the parent does (inline-block, float, flex, table cell);
 * - the STAGE holds the image, the layer and the children. Its size is a whole
 *   number of CSS pixels, the size of the layer's canvas, so the marks cover the
 *   image exactly. With a known image it is out of the flow, `zoom` times the
 *   fit width wide.
 *
 * No new engine code: this file only measures and sizes.
 */

import type {
  ActivationAnimationType,
  DrawShape,
  DrawTool,
  ShapeStyle,
  TextStyle,
} from "@n-uf/doodl";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { PageAnnotationController } from "./page-annotation-controller";
import { PageAnnotationLayer } from "./page-annotation-layer";

/** What `ImageAnnotation` reports about its rendered size. */
export interface ImageAnnotationLayout {
  /** Displayed size over natural size: multiply an image pixel by it for CSS pixels. */
  scale: number;
  /** The stage's (image's) width in CSS pixels. */
  width: number;
  /** The stage's (image's) height in CSS pixels. */
  height: number;
}

export interface ImageAnnotationProps {
  /** The image URL (any `<img src>`: a path, a data URL, a blob URL). */
  src: string;
  /**
   * Alternative text of the image (required: the marks are not text). An empty
   * string marks the image as decorative.
   */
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
   * image pixels too, so they scale with the image. (`style` is the CSS of the
   * wrapper, as on `<Doodl>`.)
   */
  shapeStyle?: ShapeStyle;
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
   * is redrawn, marks included, when the container is resized. Where the
   * container shrinks to its content (inline-block, float, a table cell) the
   * natural width is the fit.
   */
  width?: number | string;
  /**
   * The image fits within both the available width and this height, keeping its
   * aspect ratio (for tall screenshots): a number (px) or a CSS length such as
   * `"80vh"`. A percentage is not supported (it would refer to the component's
   * own height). Applies once the natural size is known.
   */
  maxHeight?: number | string;
  /**
   * A multiplier on the fitted size, for hosts that zoom (default 1). At 2 the
   * image is twice as wide as the fit; the part beyond the component's box
   * overflows it (the box grows in height only), so put a scrolling container
   * around. The shapes are not changed, they stay in image pixels.
   */
  zoom?: number;
  /** className of the outer wrapper (looks only). */
  className?: string;
  /** CSS of the outer wrapper (not `position` and `height`, which the component sets). */
  style?: React.CSSProperties;
  /**
   * Content over the image, in the stage's box (CSS pixels, origin at the
   * image's top left; place it with the `scale` that `onLayout` reports), for
   * pins, tooltips and hotspots. It sits above the marks inside a container
   * with `pointer-events: none`, so it never blocks drawing; a child that
   * should take clicks sets `pointer-events: auto` itself.
   */
  children?: React.ReactNode;
  /**
   * Called when the rendered size or the scale changes (and once when the
   * layout first exists): `width` and `height` are the stage's CSS pixels.
   */
  onLayout?: (layout: ImageAnnotationLayout) => void;
  /**
   * Accessible name of the annotated image area. The marks are canvas
   * drawing, which assistive technology cannot read; when set, the stage is a
   * `role="group"` with this `aria-label`, so the area is announced.
   */
  annotationsLabel?: string;
  /** Expose the page controller (the layer's, in image pixels). */
  controllerRef?: React.RefObject<PageAnnotationController | null>;
  /** The `<img>`'s `crossOrigin` (needed to read the pixels back, e.g. to export a flattened PNG). */
  crossOrigin?: React.ImgHTMLAttributes<HTMLImageElement>["crossOrigin"];
  /** The `<img>`'s `referrerPolicy`. */
  referrerPolicy?: React.ImgHTMLAttributes<HTMLImageElement>["referrerPolicy"];
  /** The `<img>`'s `loading`. */
  loading?: React.ImgHTMLAttributes<HTMLImageElement>["loading"];
  /** The `<img>`'s `decoding`. */
  decoding?: React.ImgHTMLAttributes<HTMLImageElement>["decoding"];
  /**
   * Called once the image has loaded, with its natural size. An image with no
   * natural size of its own (an SVG without `width` and `height`) reports the
   * size of its `viewBox` when that can be read (a data URL, or a same-origin or
   * CORS-readable URL), else 300 x 150.
   */
  onLoad?: (size: { width: number; height: number }) => void;
  /** Called when the image fails to load. No annotation layer is shown then. */
  onError?: () => void;
}

interface Natural {
  src: string;
  width: number;
  height: number;
}

/** What an image with no natural size is treated as (the CSS default replaced-element size). */
const DEFAULT_SIZE = { width: 300, height: 150 };

/** The size of an SVG's `viewBox`, when its source can be read; else null. */
async function readSvgViewBox(
  src: string,
): Promise<{ width: number; height: number } | null> {
  try {
    let text: string;
    if (src.startsWith("data:")) {
      const comma = src.indexOf(",");
      const head = src.slice(5, comma);
      const body = src.slice(comma + 1);
      text = head.includes(";base64") ? atob(body) : decodeURIComponent(body);
    } else {
      const response = await fetch(src);
      if (!response.ok) return null;
      text = await response.text();
    }
    const svg = new DOMParser().parseFromString(text, "image/svg+xml")
      .documentElement;
    const parts = svg
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (!parts || parts.length !== 4) return null;
    const width = parts[2]!;
    const height = parts[3]!;
    return width > 0 && height > 0 ? { width, height } : null;
  } catch {
    return null;
  }
}

export const ImageAnnotation: React.FC<ImageAnnotationProps> = ({
  src,
  alt,
  shapes,
  onShapesChange,
  tool = "select",
  shapeStyle,
  textStyle,
  onTextStyleChange,
  onHistoryChange,
  readOnly = false,
  enabled = true,
  enablePing,
  defaultActivationAnimation,
  width = "100%",
  maxHeight,
  zoom = 1,
  className,
  style,
  children,
  onLayout,
  annotationsLabel,
  controllerRef,
  crossOrigin,
  referrerPolicy,
  loading,
  decoding,
  onLoad,
  onError,
}) => {
  const sizerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState<Natural | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // The fit width in CSS pixels: the last good measure of the sizer. A measure
  // of 0 (a hidden container) is ignored, so the layer and its state stay.
  const [measured, setMeasured] = useState<number | null>(null);

  const onLoadRef = useRef(onLoad);
  const onErrorRef = useRef(onError);
  const onLayoutRef = useRef(onLayout);
  const srcRef = useRef(src);
  onLoadRef.current = onLoad;
  onErrorRef.current = onError;
  onLayoutRef.current = onLayout;
  srcRef.current = src;
  // The src whose outcome was reported (the load event and the check of an
  // image that was already complete at mount must not both report it)
  const settledRef = useRef<string | null>(null);

  const succeed = useCallback(
    (forSrc: string, size: { width: number; height: number }) => {
      setFailedSrc(null);
      setNatural({ src: forSrc, ...size });
      onLoadRef.current?.(size);
    },
    [],
  );

  const settle = useCallback(
    (
      img: HTMLImageElement,
      forSrc: string,
      event: "load" | "error" | "check",
    ) => {
      if (settledRef.current === forSrc) return;
      if (event === "error") {
        settledRef.current = forSrc;
        setNatural(null);
        setFailedSrc(forSrc);
        onErrorRef.current?.();
        return;
      }
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        settledRef.current = forSrc;
        succeed(forSrc, { width: img.naturalWidth, height: img.naturalHeight });
        return;
      }
      // Loaded with no natural size (an SVG without width and height): not an
      // error. A check of an already-complete image cannot tell that from a
      // failure, so it waits for the events.
      if (event === "load") {
        settledRef.current = forSrc;
        void readSvgViewBox(forSrc).then((box) => {
          if (srcRef.current !== forSrc) return;
          succeed(forSrc, box ?? DEFAULT_SIZE);
        });
      }
    },
    [succeed],
  );

  // An image that finished loading before React attached its handlers (cached,
  // or loaded before hydration) fires no event we can hear
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (img?.complete) settle(img, src, "check");
  }, [src, settle]);

  // The fit width: the sizer's content box, first by its layout width and then
  // kept by a ResizeObserver. A hidden box (0) keeps the last good width.
  useLayoutEffect(() => {
    const el = sizerRef.current;
    if (!el) return;
    if (el.clientWidth > 0) setMeasured(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry && entry.contentRect.width > 0) {
        setMeasured(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const failed = failedSrc === src;
  const nat = !failed && natural?.src === src ? natural : null;

  // Before there is a good measure (the box was hidden from the start): the
  // natural width, capped by a numeric `width` and `maxHeight`
  let fit = measured;
  if (fit === null && nat) {
    fit = nat.width;
    if (typeof width === "number") fit = Math.min(fit, width);
    if (typeof maxHeight === "number") {
      fit = Math.min(fit, (maxHeight * nat.width) / nat.height);
    }
  }

  // The stage is a whole number of CSS pixels, as the layer's canvas is
  // (`round(native * scale)`), so the canvas and the image have the same box.
  const factor = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  let stage: { width: number; height: number; scale: number } | null = null;
  if (nat && fit !== null && fit > 0) {
    const stageWidth = Math.max(1, Math.round(fit * factor));
    const scale = stageWidth / nat.width;
    const stageHeight = Math.max(1, Math.round(nat.height * scale));
    stage = { width: stageWidth, height: stageHeight, scale };
  }

  const stageWidth = stage?.width;
  const stageHeight = stage?.height;
  const stageScale = stage?.scale;
  useEffect(() => {
    if (stageWidth && stageHeight && stageScale) {
      onLayoutRef.current?.({
        scale: stageScale,
        width: stageWidth,
        height: stageHeight,
      });
    }
  }, [stageWidth, stageHeight, stageScale]);

  // The sizer's width: the wrapper's, up to `maxHeight` at the image's aspect
  let sizerMaxWidth = "100%";
  if (nat && maxHeight !== undefined && maxHeight !== null) {
    const limit = typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight;
    sizerMaxWidth = `min(100%, calc(${limit} * ${nat.width / nat.height}))`;
  }

  return (
    <div
      className={className}
      data-doodl-image-annotation=""
      style={{
        width,
        ...style,
        position: "relative",
        height: stage ? stage.height : undefined,
      }}
    >
      {/* Measured, never holds the stage. Its inner box gives a shrink-to-fit
          parent the natural width to size itself to (a percentage max-width
          does not count there), whatever the zoom. */}
      <div
        ref={sizerRef}
        aria-hidden="true"
        style={{
          display: "block",
          width: "100%",
          maxWidth: sizerMaxWidth,
          height: 0,
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            width: nat ? nat.width : 0,
            maxWidth: "100%",
            height: 0,
          }}
        />
      </div>
      {failed ? (
        alt === "" ? (
          <div aria-hidden="true" data-doodl-image-error="" />
        ) : (
          <div role="img" aria-label={alt} data-doodl-image-error="">
            {alt}
          </div>
        )
      ) : (
        <div
          data-doodl-image-stage=""
          role={annotationsLabel ? "group" : undefined}
          aria-label={annotationsLabel || undefined}
          style={
            stage
              ? {
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: stage.width,
                  height: stage.height,
                }
              : { position: "relative", width: "100%" }
          }
        >
          <img
            ref={imgRef}
            src={src}
            alt={alt}
            crossOrigin={crossOrigin}
            referrerPolicy={referrerPolicy}
            loading={loading}
            decoding={decoding}
            draggable={false}
            onLoad={(event) => settle(event.currentTarget, src, "load")}
            onError={(event) => settle(event.currentTarget, src, "error")}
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
              style={shapeStyle}
              textStyle={textStyle}
              onTextStyleChange={onTextStyleChange}
              onHistoryChange={onHistoryChange}
              readOnly={readOnly}
              enabled={enabled}
              enablePing={enablePing}
              defaultActivationAnimation={defaultActivationAnimation}
              controllerRef={controllerRef as PageAnnotationControllerRef}
            />
          ) : null}
          {stage && children ? (
            <div
              data-doodl-image-children=""
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: stage.width,
                height: stage.height,
                zIndex: 30,
                pointerEvents: "none",
              }}
            >
              {children}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};

/** `PageAnnotationLayer` still types its ref as the older mutable ref object. */
type PageAnnotationControllerRef = React.MutableRefObject<PageAnnotationController | null>;

export default ImageAnnotation;
