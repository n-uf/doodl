"use client";

import { type ReactElement, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from "react";

export type PopoverPlacement = "bottom-start" | "bottom-end" | "top-start" | "top-end" | "right-start";

export interface PopoverRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PopoverPositionInput {
  readonly anchorRect: PopoverRect;
  readonly shellRect: PopoverRect;
  readonly shellOffsetWidth: number;
  readonly shellOffsetHeight: number;
  readonly popoverWidth: number;
  readonly popoverHeight: number;
  readonly placement?: PopoverPlacement;
  readonly offset?: number;
  readonly padding?: number;
}

export interface PopoverPosition {
  readonly left: number;
  readonly top: number;
  readonly placement: PopoverPlacement;
}

export interface PopoverProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly anchorRef?: RefObject<HTMLElement | null>;
  readonly anchorEl?: HTMLElement | null;
  readonly shellRef: RefObject<HTMLElement | null>;
  readonly placement?: PopoverPlacement;
  readonly padded?: boolean;
  readonly ariaLabel?: string;
  readonly role?: "dialog" | "menu";
  readonly className?: string;
  readonly children: ReactNode;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(value, Math.max(min, max)));
}

/**
 * Computes shell-local, CSS-scale-normalized coordinates for a popover,
 * auto-flipping when the preferred side overflows and clamping inside `[padding, shell - pop - padding]`.
 */
export function computePopoverPosition({
  anchorRect,
  shellRect,
  shellOffsetWidth,
  shellOffsetHeight,
  popoverWidth,
  popoverHeight,
  placement = "bottom-start",
  offset = 6,
  padding = 8,
}: PopoverPositionInput): PopoverPosition {
  const scaleX = shellOffsetWidth > 0 && shellRect.width > 0 ? shellRect.width / shellOffsetWidth : 1;
  const scaleY = shellOffsetHeight > 0 && shellRect.height > 0 ? shellRect.height / shellOffsetHeight : 1;
  const shellW = shellOffsetWidth > 0 ? shellOffsetWidth : shellRect.width;
  const shellH = shellOffsetHeight > 0 ? shellOffsetHeight : shellRect.height;

  const aLeft = (anchorRect.left - shellRect.left) / scaleX;
  const aTop = (anchorRect.top - shellRect.top) / scaleY;
  const aRight = aLeft + anchorRect.width / scaleX;
  const aBottom = aTop + anchorRect.height / scaleY;

  let resolved: PopoverPlacement = placement;
  let rawLeft: number;
  let rawTop: number;

  if (placement === "right-start") {
    const rightLeft = aRight + offset;
    const leftSide = aLeft - offset - popoverWidth;
    rawLeft = rightLeft + popoverWidth > shellW - padding && leftSide >= padding ? leftSide : rightLeft;
    rawTop = aTop;
  } else {
    const belowTop = aBottom + offset;
    const aboveTop = aTop - offset - popoverHeight;
    const isBottom = placement.startsWith("bottom");
    const isEnd = placement.endsWith("-end");

    if (isBottom) {
      if (belowTop + popoverHeight > shellH - padding && (aboveTop >= padding || aTop > shellH - aBottom)) {
        rawTop = aboveTop;
        resolved = isEnd ? "top-end" : "top-start";
      } else {
        rawTop = belowTop;
      }
    } else if (aboveTop < padding && (belowTop + popoverHeight <= shellH - padding || shellH - aBottom > aTop)) {
      rawTop = belowTop;
      resolved = isEnd ? "bottom-end" : "bottom-start";
    } else {
      rawTop = aboveTop;
    }

    rawLeft = isEnd ? aRight - popoverWidth : aLeft;
  }

  return {
    left: clamp(rawLeft, padding, shellW - popoverWidth - padding),
    top: clamp(rawTop, padding, shellH - popoverHeight - padding),
    placement: resolved,
  };
}

export function Popover({
  open,
  onOpenChange,
  anchorRef,
  anchorEl,
  shellRef,
  placement = "bottom-start",
  padded = false,
  ariaLabel,
  role = "dialog",
  className,
  children,
}: PopoverProps): ReactElement {
  const popRef = useRef<HTMLDivElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  useLayoutEffect(() => {
    if (!open) return;

    const position = (): void => {
      const pop = popRef.current;
      const shell = shellRef.current;
      const anchor = anchorEl ?? anchorRef?.current ?? null;
      if (!pop || !shell || !anchor) return;

      const shellRect = shell.getBoundingClientRect();
      const anchorRect = anchor.getBoundingClientRect();
      const scaleX = shell.offsetWidth > 0 && shellRect.width > 0 ? shellRect.width / shell.offsetWidth : 1;
      const scaleY = shell.offsetHeight > 0 && shellRect.height > 0 ? shellRect.height / shell.offsetHeight : 1;
      const popRect = pop.getBoundingClientRect();
      const popoverWidth = pop.offsetWidth > 0 ? pop.offsetWidth : popRect.width / scaleX;
      const popoverHeight = pop.offsetHeight > 0 ? pop.offsetHeight : popRect.height / scaleY;

      const pos = computePopoverPosition({
        anchorRect,
        shellRect,
        shellOffsetWidth: shell.offsetWidth,
        shellOffsetHeight: shell.offsetHeight,
        popoverWidth,
        popoverHeight,
        placement,
      });

      pop.style.left = `${pos.left}px`;
      pop.style.top = `${pos.top}px`;
    };

    position();

    const shell = shellRef.current;
    const pop = popRef.current;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(position) : null;
    if (ro) {
      if (shell) ro.observe(shell);
      if (pop) ro.observe(pop);
    }
    window.addEventListener("resize", position, { passive: true });

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", position);
    };
  }, [open, anchorEl, anchorRef, shellRef, placement]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent): void => {
      const target = e.target as Node | null;
      if (!target) return;
      const anchor = anchorEl ?? anchorRef?.current ?? null;
      if (popRef.current?.contains(target) || anchor?.contains(target)) return;
      onOpenChangeRef.current(false);
    };

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onOpenChangeRef.current(false);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open, anchorEl, anchorRef]);

  const classes = ["dg-float", "dg-popover", padded ? "dg-popover-pad" : "", className ?? ""].filter(Boolean).join(" ");

  return (
    <div
      ref={popRef}
      role={role}
      aria-label={ariaLabel}
      aria-hidden={!open ? true : undefined}
      data-dg-open={open ? "true" : "false"}
      className={classes}
      style={{ position: "absolute" }}
    >
      {children}
    </div>
  );
}
