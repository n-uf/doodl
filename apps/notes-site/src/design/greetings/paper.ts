// What the greeting cards' pictures are made of, as SVG text: cut paper, one sheet over the other. A picture is
// 1000 x 1000 units. Plain functions on strings, without imports.
//
// A picture leaves something out, and its `hint` says so in white ink, as a person would write it on the card. The hint
// goes when the visitor begins to draw, and is not on the card that is sent.

export interface Picture {
  scene: string;
  hint: string;
}

const SHADE = "#0a0634";
/** Three soft shadows of a sheet, which fall down and to the right. */
const shades = (d: string, k: number): string =>
  [[3, 4, 0.13], [7, 10, 0.09], [13, 19, 0.05]].map(([x = 0, y = 0, o]) => `<path fill="${SHADE}" transform="translate(${x * k} ${y * k})" d="${d}" fill-opacity="${o}"/>`).join("");

/** A sheet of paper and its shadow. `k`: how high it lies. */
export const paper = (d: string, fill: string, k = 1, rest = ""): string => `${shades(d, k)}<path d="${d}" fill="${fill}"${rest}/>`;

export const put = (x: number, y: number, s: number, inner: string, turn = 0): string => `<g transform="translate(${x} ${y})${turn ? ` rotate(${turn})` : ""}${s === 1 ? "" : ` scale(${s})`}">${inner}</g>`;

/** A round-cornered sheet as a path. */
export const sheet = (x: number, y: number, w: number, h: number, r = 0): string =>
  `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
export const disc = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

/** The outline of a star or a sun with `count` points around 0 0. */
export const spikes = (count: number, inner: number, outer: number): string => `M${Array.from({ length: count * 2 }, (_, i) => { const a = (i * Math.PI) / count, r = i % 2 ? inner : outer; return `${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`; }).join("L")}Z`;

/** A sky of paper rings, from the outermost sheet inwards, around a place, and the light in their middle if there is one. */
export function sky(colors: readonly string[], cx: number, cy: number, light?: string): string {
  const radii = [820, 640, 480, 340, 215];
  const sheets = colors.slice(1).map((color, i) => {
    const r = radii[i] ?? 120;
    const edge = [20, 13, 7, 3].map((more, k) => `<circle fill="${SHADE}" cx="${cx}" cy="${cy + 5}" r="${r + more}" fill-opacity="${0.03 + k * 0.012}"/>`).join("");
    return `${edge}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`;
  });
  return `<rect width="1000" height="1000" fill="${colors[0]}"/>${sheets.join("")}${light ? paper(disc(cx, cy, 78), light) : ""}`;
}

const LANDS = [
  "M-40 640C120 575 270 690 440 652S760 556 1040 640V1400H-40Z",
  "M-40 770C170 700 330 806 540 754S870 704 1040 772V1400H-40Z",
  "M-40 890C200 836 420 922 620 880S900 846 1040 878V1400H-40Z",
];
/** Land from side to side: far, nearer, nearest. Its shadow falls up, on what stands behind it. */
export function land(which: 0 | 1 | 2, color: string, down = 0): string {
  const d = LANDS[which] ?? "";
  const edge = [22, 15, 9, 4].map((up, i) => `<path fill="${SHADE}" transform="translate(0 ${-up})" d="${d}" fill-opacity="${0.02 + i * 0.009}"/>`).join("");
  return `<g transform="translate(0 ${down})">${edge}<path d="${d}" fill="${color}"/></g>`;
}

export const stars = (places: readonly (readonly [x: number, y: number, s: number])[], color = "#fff6cf"): string =>
  `<g fill="${color}">${places.map(([x, y, s]) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-15L3.6-3.6 15 0 3.6 3.6 0 15-3.6 3.6-15 0-3.6-3.6Z"/>`).join("")}</g>`;

/** A little house, its foot at 0 0; `snow` lies on its roof. */
export const house = (roof: string, wall: string, snow = false): string =>
  `<path d="M4-18v-22h7v22Z" fill="${roof}"/><path d="M-13 0V-17L0-28 13-17V0Z" fill="${wall}"/><path d="M-17-15L0-31 17-15 13-11 0-23-13-11Z" fill="${snow ? "#fff" : roof}"/>${snow ? '<path d="M3-42h9v4H3Z" fill="#fff"/>' : ""}<path d="M-9-13h7v7h-7ZM2-13h7v7H2Z" fill="#ffd23f"/>`;

/** A small spruce, its foot at 0 0, 100 high. */
export const spruce = (color: string): string =>
  `<path d="M-3-12h6V2h-6Z" fill="#5b3420"/><path d="M0-100L19-64H9L27-36H13L33-8H-33L-13-36H-27L-9-64H-19Z" fill="${color}" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`;

/** A plain sheet: a seam near its edge, and what lies in its corners. The visitor chooses its colour (`--paper`, `--seam`: PAPERS in link.js). */
export const plain = (color: string, seam: string, corners: string): string =>
  `<rect width="1000" height="1000" style="fill:var(--paper,${color});transition:fill .3s ease"/><path d="${sheet(48, 48, 904, 904, 26)}" fill="none" style="stroke:var(--seam,${seam})" stroke-width="5" stroke-linecap="round" stroke-dasharray="20 19"/>${corners}`;

/** The hint: words in handwriting, an arrow, and the dashed outline of what is missing. */
export const says = (x: number, y: number, words: string, anchor: "start" | "middle" | "end" = "middle", color = "#fff"): string => `<text x="${x}" y="${y}" text-anchor="${anchor}" style="fill:${color}">${words}</text>`;
/** On a plain card, whose paper may be a light one (`--hint`: show.js). */
export const allYours = says(500, 505, "All yours", "middle", "var(--hint,#fff)");
export const dashes = (d: string, color = "#fff"): string => `<path d="${d}" stroke="${color}" stroke-dasharray="17 19"/>`;
/** A curved arrow with its head at the end: from, the bend, to. */
export function arrow([x0, y0]: readonly [number, number], [bx, by]: readonly [number, number], [x, y]: readonly [number, number], color = "#fff"): string {
  const a = Math.atan2(y - by, x - bx), wing = (turn: number) => `${(x - 30 * Math.cos(a + turn)).toFixed(0)} ${(y - 30 * Math.sin(a + turn)).toFixed(0)}`;
  return `<path d="M${x0} ${y0}Q${bx} ${by} ${x} ${y}M${wing(0.5)}L${x} ${y}L${wing(-0.5)}" stroke="${color}"/>`;
}
