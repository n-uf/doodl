/**
 * The overlay's icons: one set of inline SVG line icons on a 20 x 20 grid (stroke 1.75, round caps), drawn in the
 * text colour. No icon library. Each button that carries one gives it an accessible name of its own; the icon is
 * hidden from a screen reader. Built with `createElementNS`, not parsed from a string, so a page that requires
 * Trusted Types for HTML does not block it.
 */

type Part = Record<string, string>;

const path = (d: string): Part => ({ tag: "path", d });
const dot = (cx: number, cy: number, r: number): Part => ({ tag: "circle", cx: String(cx), cy: String(cy), r: String(r), fill: "currentColor", stroke: "none" });

const PARTS = {
  // The pointer arrow: Select.
  select: [path("M5 3.5l10 6.3-4.4 1.2 2.7 4.6-1.9 1.1-2.7-4.6L5 15.4z")],
  undo: [path("M7.5 4.5L4 8l3.5 3.5M4 8h7a4.5 4.5 0 0 1 0 9H8")],
  redo: [path("M12.5 4.5L16 8l-3.5 3.5M16 8H9a4.5 4.5 0 0 0 0 9h3")],
  pen: [path("M4 16l.8-3.6L13.6 3.6a1.5 1.5 0 0 1 2.1 0l.7.7a1.5 1.5 0 0 1 0 2.1L7.6 15.2z"), path("M12 5.2l2.8 2.8")],
  oval: [{ tag: "ellipse", cx: "10", cy: "10", rx: "7.5", ry: "5" }],
  box: [{ tag: "rect", x: "3", y: "5", width: "14", height: "10", rx: "2" }],
  highlight: [
    path("M8 12.5l6.5-8.5 2.5 2-6.5 8.5z"),
    path("M8 12.5l-1.5 2h3"),
    { tag: "rect", x: "3", y: "16.5", width: "14", height: "2", rx: "1", fill: "currentColor", stroke: "none", opacity: ".45" },
  ],
  plus: [path("M10 4v12M4 10h12")],
  // A letter T: the notes' text on the page.
  text: [path("M4.5 5.5h11M10 5.5v10M7.5 15.5h5")],
  list: [path("M4 6h12M4 10h12M4 14h8")],
  copy: [
    { tag: "rect", x: "7", y: "7", width: "10", height: "10", rx: "2" },
    path("M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"),
  ],
  check: [path("M5 10.5l3 3 7-7")],
  close: [path("M5 5l10 10M15 5L5 15")],
  chevron: [path("M6 8l4 4 4-4")],
  more: [dot(5, 10, 1.3), dot(10, 10, 1.3), dot(15, 10, 1.3)],
  strip: [path("M16 4v12M4 10h8M9 7l3 3-3 3")],
  trash: [path("M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10")],
  download: [path("M10 3v10M6 9l4 4 4-4M4 17h12")],
  import: [path("M10 13V3M6 7l4-4 4 4M4 17h12")],
  link: [
    path("M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1"),
  ],
  keyboard: [{ tag: "rect", x: "2.5", y: "5.5", width: "15", height: "9", rx: "2" }, path("M6 9h.01M10 9h.01M14 9h.01M6.5 12h7")],
  // A crescent moon: the dark-mode switch.
  moon: [path("M15.5 11.8A6.3 6.3 0 1 1 8.2 4.5a5 5 0 0 0 7.3 7.3z")],
  // A globe: another site.
  globe: [{ tag: "circle", cx: "10", cy: "10", r: "7" }, path("M3 10h14M10 3c2.4 2 3.5 4.3 3.5 7s-1.1 5-3.5 7c-2.4-2-3.5-4.3-3.5-7s1.1-5 3.5-7z")],
  // Two people: an add-on's shared session.
  people: [
    { tag: "circle", cx: "7.5", cy: "7", r: "2.75" },
    path("M2.5 16a5 5 0 0 1 10 0M13 4.5a2.75 2.75 0 0 1 0 5M14.5 11.7a5 5 0 0 1 3 4.3"),
  ],
  // The grip is a half-width icon (10 x 20): 2 x 3 dots.
  grip: [dot(2.5, 4, 1.4), dot(7.5, 4, 1.4), dot(2.5, 10, 1.4), dot(7.5, 10, 1.4), dot(2.5, 16, 1.4), dot(7.5, 16, 1.4)],
} satisfies Record<string, Part[]>;

export type IconName = keyof typeof PARTS;

const NS = "http://www.w3.org/2000/svg";

/** An icon as an element (a fresh one each call). `size` is the drawn size in px (20 by default). */
export function icon(doc: Document, name: IconName, size = 20): SVGElement {
  const svg = doc.createElementNS(NS, "svg");
  const set = (target: Element, attrs: Record<string, string>): void => {
    for (const [key, value] of Object.entries(attrs)) target.setAttribute(key, value);
  };
  const half = name === "grip";
  set(svg, {
    viewBox: half ? "0 0 10 20" : "0 0 20 20",
    width: String(half ? size / 2 : size),
    height: String(size),
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.75",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false",
  });
  for (const { tag, ...attrs } of PARTS[name] as Part[]) {
    const part = doc.createElementNS(NS, tag as string);
    set(part, attrs);
    svg.append(part);
  }
  return svg;
}
