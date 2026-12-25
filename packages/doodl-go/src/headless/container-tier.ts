/** The studio's own size, never the window's: the steps are those of the `@container dg-studio` rules in `styles.css`. */
import { useLayoutEffect, useState, type RefObject } from "react";
import { STUDIO_BREAKPOINTS, type ContainerTier } from "./types";

/** The step a size is on. A size that is just a breakpoint is above it, as `width >= 560px` in the CSS. */
export function getContainerTier(width: number, height: number): ContainerTier {
  const { width: w, height: h } = STUDIO_BREAKPOINTS;
  return {
    width: width >= w.xl ? "xl" : width >= w.lg ? "lg" : width >= w.md ? "md" : width >= w.sm ? "sm" : "xs",
    height: height >= h.tall ? "tall" : height >= h.short ? "regular" : "short",
  };
}

/** The step of an element's content box. Until it is measured, and on a server: a desktop's. */
export function useContainerTier(ref: RefObject<HTMLElement | null>): ContainerTier {
  const [tier, setTier] = useState<ContainerTier>({ width: "xl", height: "tall" });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = (width: number, height: number): void => {
      // (hidden: the last step stays)
      if (!width || !height) return;
      const next = getContainerTier(width, height);
      setTier((was) => (was.width === next.width && was.height === next.height ? was : next));
    };
    // (the observed box has no border and no padding, so this is its content box; neither knows of a CSS transform)
    measure(element.clientWidth, element.clientHeight);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentBoxSize[0];
      if (box) measure(box.inlineSize, box.blockSize);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return tier;
}

/** A pointer's way in the element's own CSS pixels, also where something around it is scaled by a CSS transform. */
export function normalizeScaledDelta(element: HTMLElement, dx: number, dy: number): { readonly dx: number; readonly dy: number } {
  const { width, height } = element.getBoundingClientRect();
  return { dx: dx / (width / element.offsetWidth || 1), dy: dy / (height / element.offsetHeight || 1) };
}
