/** The space a phone's notch, corners and home bar take, in px, as studio.css has it (`--safe-*` on the studio root). */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export function safeInsets(root: Element): Insets {
  const style = getComputedStyle(root);
  const px = (side: string) => parseFloat(style.getPropertyValue(`--safe-${side}`)) || 0;
  return { top: px("t"), right: px("r"), bottom: px("b"), left: px("l") };
}

/** The part of a window that a popup may use: `margin` from its edges, and clear of the insets. */
export function safeBounds(width: number, height: number, insets: Insets, margin: number): { x: number; y: number; w: number; h: number } {
  const x = Math.max(margin, insets.left);
  const y = Math.max(margin, insets.top);
  return { x, y, w: width - x - Math.max(margin, insets.right), h: height - y - Math.max(margin, insets.bottom) };
}
