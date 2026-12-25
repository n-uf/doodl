"use client";

import { type ReactElement, type RefObject, useEffect, useLayoutEffect, useRef } from "react";

export interface LeaderRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly right?: number;
  readonly bottom?: number;
}

export interface LeaderPoint {
  readonly x: number;
  readonly y: number;
}

export interface LeaderGeometryInput {
  readonly shellRect: LeaderRect | null;
  readonly shellOffsetWidth: number;
  readonly shellOffsetHeight: number;
  readonly stageClipRect: LeaderRect | null;
  readonly marginsClipRect: LeaderRect | null;
  readonly markRect: LeaderRect | null;
  readonly cardRect: LeaderRect | null;
}

export type LeaderGeometryResult =
  | { readonly visible: false }
  | {
      readonly visible: true;
      readonly d: string;
      readonly start: LeaderPoint;
      readonly end: LeaderPoint;
    };

export interface LeaderLineProps {
  readonly active: boolean;
  readonly shellRef: RefObject<HTMLElement | null>;
  readonly stageClipRef: RefObject<HTMLElement | null>;
  readonly marginsClipRef: RefObject<HTMLElement | null>;
  readonly getMarkRect: () => LeaderRect | null;
  readonly getCardRect: () => LeaderRect | null;
  readonly revision?: number | string;
  readonly className?: string;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function isValidRect(rect: LeaderRect | null | undefined): rect is LeaderRect {
  if (!rect) return false;
  if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top) || !Number.isFinite(rect.width) || !Number.isFinite(rect.height)) {
    return false;
  }
  if (rect.right !== undefined && !Number.isFinite(rect.right)) return false;
  if (rect.bottom !== undefined && !Number.isFinite(rect.bottom)) return false;
  return rect.width >= 0 && rect.height >= 0;
}

function toLocalBox(rect: LeaderRect, shellRect: LeaderRect, scaleX: number, scaleY: number): Box {
  const left = (rect.left - shellRect.left) / scaleX;
  const top = (rect.top - shellRect.top) / scaleY;
  return {
    left,
    top,
    right: left + rect.width / scaleX,
    bottom: top + rect.height / scaleY,
  };
}

function intersect(a: Box, b: Box): Box | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  if (!(right > left && bottom > top)) return null;
  return { left, top, right, bottom };
}

function clampCoord(value: number, min: number, max: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Math.max(min, Math.min(rounded, max));
}

/**
 * Pure geometry solver for `<LeaderLine />`.
 * Normalizes viewport rects into `.dg-shell` local CSS pixels, clips mark & card against their scrollports,
 * and returns a finite horizontal-elbow SVG path strictly inside `[0, shellOffsetWidth] × [0, shellOffsetHeight]`.
 */
export function computeLeaderGeometry({
  shellRect,
  shellOffsetWidth,
  shellOffsetHeight,
  stageClipRect,
  marginsClipRect,
  markRect,
  cardRect,
}: LeaderGeometryInput): LeaderGeometryResult {
  if (
    !Number.isFinite(shellOffsetWidth) ||
    !Number.isFinite(shellOffsetHeight) ||
    shellOffsetWidth <= 0 ||
    shellOffsetHeight <= 0 ||
    !isValidRect(shellRect) ||
    shellRect.width <= 0 ||
    shellRect.height <= 0 ||
    !isValidRect(stageClipRect) ||
    !isValidRect(marginsClipRect) ||
    !isValidRect(markRect) ||
    !isValidRect(cardRect)
  ) {
    return { visible: false };
  }

  const scaleX = shellRect.width / shellOffsetWidth;
  const scaleY = shellRect.height / shellOffsetHeight;
  if (!(Number.isFinite(scaleX) && Number.isFinite(scaleY) && scaleX > 0 && scaleY > 0)) {
    return { visible: false };
  }

  const shellBox: Box = { left: 0, top: 0, right: shellOffsetWidth, bottom: shellOffsetHeight };
  const stageClip = intersect(toLocalBox(stageClipRect, shellRect, scaleX, scaleY), shellBox);
  const marginsClip = intersect(toLocalBox(marginsClipRect, shellRect, scaleX, scaleY), shellBox);
  if (!stageClip || !marginsClip) return { visible: false };

  const visibleMark = intersect(toLocalBox(markRect, shellRect, scaleX, scaleY), stageClip);
  const visibleCard = intersect(toLocalBox(cardRect, shellRect, scaleX, scaleY), marginsClip);
  if (!visibleMark || !visibleCard) return { visible: false };

  const markMidY = clampCoord((visibleMark.top + visibleMark.bottom) / 2, stageClip.top, stageClip.bottom);
  const cardMidY = clampCoord((visibleCard.top + visibleCard.bottom) / 2, marginsClip.top, marginsClip.bottom);

  const cardLeftOfMark = visibleCard.right <= visibleMark.left;
  const rawStartX = cardLeftOfMark ? visibleMark.left : visibleMark.right;
  const rawEndX = cardLeftOfMark ? visibleCard.right : visibleCard.left;

  const start: LeaderPoint = {
    x: clampCoord(rawStartX, 0, shellOffsetWidth),
    y: clampCoord(markMidY, 0, shellOffsetHeight),
  };
  const end: LeaderPoint = {
    x: clampCoord(rawEndX, 0, shellOffsetWidth),
    y: clampCoord(cardMidY, 0, shellOffsetHeight),
  };
  const midX = clampCoord((start.x + end.x) / 2, 0, shellOffsetWidth);

  if (
    !Number.isFinite(start.x) ||
    !Number.isFinite(start.y) ||
    !Number.isFinite(end.x) ||
    !Number.isFinite(end.y) ||
    !Number.isFinite(midX)
  ) {
    return { visible: false };
  }

  return {
    visible: true,
    d: `M ${start.x} ${start.y} H ${midX} V ${end.y} H ${end.x}`,
    start,
    end,
  };
}

export function LeaderLine({
  active,
  shellRef,
  stageClipRef,
  marginsClipRef,
  getMarkRect,
  getCardRect,
  revision,
  className,
}: LeaderLineProps): ReactElement {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const startDotRef = useRef<SVGCircleElement | null>(null);
  const endDotRef = useRef<SVGCircleElement | null>(null);

  const getMarkRectRef = useRef(getMarkRect);
  const getCardRectRef = useRef(getCardRect);

  useLayoutEffect(() => {
    getMarkRectRef.current = getMarkRect;
    getCardRectRef.current = getCardRect;
  }, [getMarkRect, getCardRect]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    if (!active) {
      svg.setAttribute("data-dg-open", "false");
      return;
    }

    let rafId = 0;

    const update = (): void => {
      rafId = 0;
      const svgEl = svgRef.current;
      const pathEl = pathRef.current;
      const startEl = startDotRef.current;
      const endEl = endDotRef.current;
      const shellEl = shellRef.current;
      const stageEl = stageClipRef.current;
      const marginsEl = marginsClipRef.current;

      if (!svgEl || !pathEl || !startEl || !endEl || !shellEl || !stageEl || !marginsEl) {
        svgEl?.setAttribute("data-dg-open", "false");
        return;
      }

      const result = computeLeaderGeometry({
        shellRect: shellEl.getBoundingClientRect(),
        shellOffsetWidth: shellEl.offsetWidth,
        shellOffsetHeight: shellEl.offsetHeight,
        stageClipRect: stageEl.getBoundingClientRect(),
        marginsClipRect: marginsEl.getBoundingClientRect(),
        markRect: getMarkRectRef.current(),
        cardRect: getCardRectRef.current(),
      });

      if (!result.visible) {
        svgEl.setAttribute("data-dg-open", "false");
        return;
      }

      svgEl.setAttribute("viewBox", `0 0 ${shellEl.offsetWidth} ${shellEl.offsetHeight}`);
      pathEl.setAttribute("d", result.d);
      startEl.setAttribute("cx", String(result.start.x));
      startEl.setAttribute("cy", String(result.start.y));
      endEl.setAttribute("cx", String(result.end.x));
      endEl.setAttribute("cy", String(result.end.y));
      svgEl.setAttribute("data-dg-open", "true");
    };

    const schedule = (): void => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(update);
    };

    schedule();

    const shellEl = shellRef.current;
    const stageEl = stageClipRef.current;
    const marginsEl = marginsClipRef.current;

    const scrollOpts: AddEventListenerOptions = { passive: true, capture: true };
    stageEl?.addEventListener("scroll", schedule, scrollOpts);
    marginsEl?.addEventListener("scroll", schedule, scrollOpts);
    window.addEventListener("resize", schedule, { passive: true });

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    if (ro) {
      if (shellEl) ro.observe(shellEl);
      if (stageEl) ro.observe(stageEl);
      if (marginsEl) ro.observe(marginsEl);
    }

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      stageEl?.removeEventListener("scroll", schedule, scrollOpts);
      marginsEl?.removeEventListener("scroll", schedule, scrollOpts);
      window.removeEventListener("resize", schedule);
      ro?.disconnect();
    };
  }, [active, revision, shellRef, stageClipRef, marginsClipRef]);

  return (
    <svg
      ref={svgRef}
      className={className ? `dg-leader ${className}` : "dg-leader"}
      data-dg-open="false"
      aria-hidden="true"
      focusable="false"
    >
      <path ref={pathRef} className="dg-leader-path" />
      <circle ref={startDotRef} className="dg-leader-dot" r={2.5} />
      <circle ref={endDotRef} className="dg-leader-dot" r={2.5} />
    </svg>
  );
}
