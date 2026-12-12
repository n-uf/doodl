/**
 * The note colours: six that read on a light page and on a dark one (mid-tone, so a thin stroke keeps its contrast
 * on white and on black). A note stores its colour as `#rrggbb` in the optional `color`. "No colour" means one thing
 * everywhere: the default of the kind of note, red for a drawing and yellow for a highlight (the swatches, the
 * badge, the list dot and the marks all show it). An explicit colour, red included, is stored and shown as it is.
 */

import { el } from "./dom";
import type { Note, NoteKind } from "./notes";

export type Swatch = { name: string; value: string };

export const DEFAULT_COLOR = "#e5484d";
export const YELLOW = "#ffc53d";

/** The six colours, in the order of the keys 1 to 6. */
export const COLORS: readonly Swatch[] = [
  { name: "Red", value: DEFAULT_COLOR },
  { name: "Orange", value: "#f76b15" },
  { name: "Yellow", value: YELLOW },
  { name: "Green", value: "#30a46c" },
  { name: "Blue", value: "#3e63dd" },
  { name: "Purple", value: "#8e4ec6" },
];

/** What a note of this kind is when it has no colour. */
export const defaultColor = (kind: NoteKind): string => (kind === "highlight" ? YELLOW : DEFAULT_COLOR);

/** The colour a note is shown in. */
export const colorOf = (note: Pick<Note, "kind" | "color">): string => note.color ?? defaultColor(note.kind);

/**
 * The ink for text on a note colour, black or white, whichever reads better (the WCAG contrast of the better one is at
 * least 4.58 for any colour, so the badge's digits pass 4.5). The crossover is the relative luminance 0.179.
 */
export function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(color.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff";
}

/** Show this colour as the one picked, in a row of swatches. */
export function pressSwatch(row: ParentNode, color: string): void {
  for (const swatch of row.querySelectorAll<HTMLElement>(".swatch")) swatch.ariaPressed = String(swatch.style.getPropertyValue("--c") === color.toLowerCase());
}

/**
 * A row of round swatches, one pressed (`current`). `onPick` gets the chosen `#rrggbb`. `tip`: a quiet word of the keys
 * at the right end of the row ("esc to close"), for a screen reader nothing (the field's description says it), hidden
 * when the row is narrow and on touch-only devices (it is the `.esc-tip` of the style sheet).
 */
export function swatches(doc: Document, current: string, onPick: (color: string) => void, tip?: string): HTMLDivElement {
  const row = el<HTMLDivElement>(doc, "div", { className: "swatches" });
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Colour");
  const buttons = COLORS.map(({ name, value }) => {
    const swatch = el<HTMLButtonElement>(doc, "button", {
      type: "button",
      className: "swatch",
      title: name,
      onclick: () => {
        pressSwatch(row, value);
        onPick(value);
      },
    });
    swatch.style.setProperty("--c", value);
    swatch.setAttribute("aria-label", name);
    return swatch;
  });
  row.append(...buttons);
  pressSwatch(row, current);
  if (tip) {
    const quiet = el<HTMLSpanElement>(doc, "span", { className: "esc-tip", textContent: tip });
    quiet.setAttribute("aria-hidden", "true");
    row.append(quiet);
  }
  return row;
}
