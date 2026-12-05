/**
 * The note colours: six that read on a light page and on a dark one (mid-tone, so a thin stroke keeps its contrast
 * on white and on black). A note stores its colour as `#rrggbb` in the optional `color`; without one it is the first,
 * the red the overlay always used.
 */

import { el } from "./dom";

export const COLORS: readonly { name: string; value: string }[] = [
  { name: "Red", value: "#e5484d" },
  { name: "Orange", value: "#f76b15" },
  { name: "Green", value: "#30a46c" },
  { name: "Blue", value: "#0090ff" },
  { name: "Purple", value: "#8e4ec6" },
  { name: "Pink", value: "#d6409f" },
];

export const DEFAULT_COLOR = "#e5484d";

/** A row of round swatches, one pressed (the current colour). `onPick` gets the chosen `#rrggbb`. */
export function swatches(doc: Document, current: string, onPick: (color: string) => void): HTMLDivElement {
  const row = el<HTMLDivElement>(doc, "div", { className: "swatches" });
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Colour");
  const buttons = COLORS.map(({ name, value }) => {
    const swatch = el<HTMLButtonElement>(doc, "button", {
      type: "button",
      className: "swatch",
      title: name,
      onclick: () => {
        for (const other of buttons) other.ariaPressed = String(other === swatch);
        onPick(value);
      },
    });
    swatch.style.setProperty("--c", value);
    swatch.setAttribute("aria-label", name);
    swatch.ariaPressed = String(value.toLowerCase() === current.toLowerCase());
    return swatch;
  });
  row.append(...buttons);
  return row;
}
