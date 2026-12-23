/** The few movements the studio makes by script, in the curve of studio.css `--ease`. With reduced motion there are none. */

export const EASE = "cubic-bezier(.2,.8,.2,1)";

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Animates an element, or returns `null` where nothing is to move: what would follow the animation is due at once. */
export function animate(el: Element | null | undefined, frames: Keyframe[], ms: number, easing = EASE): Animation | null {
  if (!el?.animate || still()) return null;
  return el.animate(frames, { duration: ms, easing });
}

export const fadeIn = (el: Element | null | undefined, ms: number, from = 0) => animate(el, [{ opacity: from }, { opacity: 1 }], ms, "ease");

/** A little longer than a divider's move (0.3 s), so a list that is scrolled along with it ends where it should. */
const GLIDE_MS = 320;

/** Scrolls a list to `to`. Returns its end. */
export function glide(list: HTMLElement, to: number): () => void {
  let frame = 0;
  const from = list.scrollTop;
  if (to === from) return () => {};
  if (still()) {
    // the list takes its new height at once
    frame = requestAnimationFrame(() => (list.scrollTop = to));
  } else {
    let start: number | null = null;
    const step = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / GLIDE_MS);
      list.scrollTop = from + (to - from) * (1 - (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }
  return () => cancelAnimationFrame(frame);
}
