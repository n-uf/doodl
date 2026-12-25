/** Inline code up to this many characters stays on one line; it fits the narrowest page (320 px). */
export const SHORT_CODE = 22;
/** Longer names stay on one line too where the page is wide enough for them. */
export const LONG_NAME = 40;

/**
 * Inline code cut where it may break: after a slash between two names ("@n-uf/" + "doodl-react-pdf/" + "hooks"), and before
 * a call inside a call ("JSON.stringify(" + "serializeState(doc))").
 */
export function codeParts(text: string): string[] {
  return text.split(/(?<=[\w.-]\/)(?=\w)|(?<=\w\()(?=[\w.]+\()/);
}

/** How a piece of inline code wraps: never, only on phones, or freely (it has spaces, or is too long for a line). */
export function codeWrap(piece: string): "never" | "phone" | "free" {
  if (piece.length <= SHORT_CODE) return "never";
  return piece.length <= LONG_NAME && !/\s/.test(piece) ? "phone" : "free";
}
