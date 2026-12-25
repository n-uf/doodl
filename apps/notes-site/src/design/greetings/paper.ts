// What the greeting pages' pictures are made of, as SVG text: cut paper (the home's hills, clouds, houses and balloon)
// and ink over it, drawn as a person with doodl-notes would draw it. One unit is 1/444 of the picture's height.
//
// Everything that has a place is put there by `at`, with a second place for a tall window (a phone); greeting.css
// chooses between the two. Plain functions on strings, without imports.

export const INK = { red: "#ff5a5f", orange: "#ff8a3d", yellow: "#ffd23f", green: "#3ddc84", blue: "#8fb4ff", pink: "#ff9ed2" } as const;
/** The same inks where they lie on white paper: dark enough to be read. */
export const INK_ON_WHITE = { red: "#c62a2f", orange: "#b54708", yellow: "#8a5a00", green: "#18794e", blue: "#3451b2", pink: "#b0276f" } as const;
export type Ink = keyof typeof INK;

interface Spot {
  x: number;
  y: number;
  s?: number;
}
/** `inner` at a place: `wide` in a wide window, `tall` in a tall one (`null`: not there). */
export function at(wide: Spot, tall: Spot | null, inner: string, cls = ""): string {
  const place = (p: Spot, t = "") => `--${t}x:${p.x};--${t}y:${p.y};--${t}s:${p.s ?? 1}`;
  return `<g class="at${tall ? "" : " wide-only"}${cls ? ` ${cls}` : ""}" style="${place(wide)};${place(tall ?? wide, "t")}">${inner}</g>`;
}

/** What stands only in a tall window, at its own coordinates. */
export const tallOnly = (inner: string): string => `<g class="tall-only">${inner}</g>`;

/** A sheet of paper and its soft shadow, which falls down and to the right. */
export function paper(d: string, fill: string, rest = ""): string {
  const shade = [[2, 2, 0.1], [4, 5, 0.08], [6, 9, 0.05]].map(([x, y, o]) => `<path class="sh" transform="translate(${x} ${y})" d="${d}" fill-opacity="${o}"/>`).join("");
  return `${shade}<path d="${d}" fill="${fill}"${rest}/>`;
}

/** Rings of paper around a place in the sky, from the outermost sheet inwards, and the light in their middle if there is one. */
export function rings(colors: readonly string[], cx: number, cy: number, light?: string): string {
  const radii = [760, 590, 450, 336, 238, 150];
  const sheets = colors.slice(1).map((color, i) => {
    const r = radii[i] ?? 100;
    const shade = [17, 12, 7, 3].map((more, k) => `<circle class="sh" cx="${cx}" cy="${cy + 3}" r="${r + more}" fill-opacity="${0.03 + k * 0.012}"/>`).join("");
    return `${shade}<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`;
  });
  return `<rect x="-1400" y="-1600" width="4000" height="2600" fill="${colors[0]}"/>${sheets.join("")}${light ? `<circle class="sh" cx="${cx}" cy="${cy + 3}" r="66" fill-opacity=".12"/><circle cx="${cx}" cy="${cy}" r="58" fill="${light}"/>` : ""}`;
}

const HILLS = [
  "M-1400 330C-1100 300 -500 392 -340 392S-150 366 -60 338C130 278 270 312 420 330S640 278 790 304 1040 352 1310 282 1620 350 2600 320V1500H-1400Z",
  "M-1400 380C-1100 350 -480 410 -340 410S-190 401 -60 378C170 338 330 384 540 364S860 332 1010 356 1180 350 1310 336 1650 376 2600 350V1500H-1400Z",
  "M-1400 410C-1100 390 -480 432 -340 432S-200 429 -60 414C220 384 430 426 670 406S1040 388 1310 404 1700 384 2600 398V1500H-1400Z",
];
export function hill(which: 0 | 1 | 2, color: string): string {
  const d = HILLS[which];
  const shade = [14, 10, 7, 4, 2].map((up, i) => `<path class="sh" transform="translate(0 ${-up})" d="${d}" fill-opacity="${0.022 + i * 0.007}"/>`).join("");
  return `${shade}<path d="${d}" fill="${color}"/>`;
}

export const stars = (places: readonly (readonly [number, number, number])[]): string =>
  `<g fill="#fff6cf">${places.map(([x, y, s]) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-9L2.2-2.2 9 0 2.2 2.2 0 9-2.2 2.2-9 0-2.2-2.2Z"/>`).join("")}</g>`;

/** The home's little house, its foot at 0 0; `snow` lies on its roof. */
export const house = (roof: string, wall: string, snow = false): string =>
  `<path d="M4-18v-22h7v22Z" fill="${roof}"/><path d="M-13 0V-17L0-28 13-17V0Z" fill="${wall}"/><path d="M-17-15L0-31 17-15 13-11 0-23-13-11Z" fill="${snow ? "#fff" : roof}"/>${snow ? '<path d="M3-42h9v4H3Z" fill="#fff"/>' : ""}<path d="M-9-13h7v7h-7ZM2-13h7v7H2Z" fill="#ffd23f"/>`;

/** A spruce of cut paper, its foot at 0 0, 100 high. */
export const spruce = (color: string): string =>
  `<path d="M-3-12h6V2h-6Z" fill="#5b3420"/><path d="M0-100L19-64H9L27-36H13L33-8H-33L-13-36H-27L-9-64H-19Z" fill="${color}" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`;

/** The home's balloon, 160 x 222, with room for what lies in its basket. `id`: of its own shine. */
export const balloon = (id: string, load = ""): string =>
  `<path class="sh" transform="translate(9 13)" fill-opacity=".17" d="M80 6C16 6-38 92 61 168L99 168C198 92 144 6 80 6Z"/><path d="M62 168L68 190M98 168L92 190M74 168L76 190M86 168L84 190" stroke="#3a1a12" stroke-width="1.6"/><path fill="#e2341f" d="M80 6C16 6-38 92 61 168L99 168C198 92 144 6 80 6Z"/><path fill="#fff0d2" d="M80 6C36.5 6-.2 92 67.1 168L92.9 168C160.2 92 123.5 6 80 6Z"/><path fill="#ff5138" d="M80 6C64.6 6 51.7 92 75.4 168L84.6 168C108.3 92 95.4 6 80 6Z"/><path d="M80 6C16 6-38 92 61 168L99 168C198 92 144 6 80 6Z" fill="url(#${id})"/><path d="M61 167h38l-3 8H64Z" fill="#b3220f"/>${load}<path d="M65 190h30v15a5 5 0 0 1-5 5H70a5 5 0 0 1-5-5Z" fill="#9a4b22"/><path d="M65 190h30v5H65Z" fill="#c97237"/><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2=".5"><stop offset=".08" stop-color="#fff" stop-opacity=".26"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#3b0420" stop-opacity=".3"/></linearGradient></defs>`;

/** A present, `w` x `h`, its foot at `x` `y`. */
export const present = (x: number, y: number, w: number, h: number, box: string, ribbon: string): string =>
  `<g transform="translate(${x} ${y})">${paper(`M0 0V${-h}H${w}V0Z`, box)}<path d="M${w / 2 - 2.5} 0V${-h}h5V0ZM0 ${-h * 0.62}v5H${w}v-5Z" fill="${ribbon}"/><path d="M${w / 2} ${-h}c-9-11-16-2-9 0Zc9-11 16-2 9 0Z" fill="none" stroke="${ribbon}" stroke-width="3" stroke-linejoin="round"/></g>`;

/** Ink: strokes that draw themselves one after the other. `after`: in seconds, when the first one begins. */
export function ink(color: Ink, after: number, strokes: readonly string[], width = 5, each = 0.42): string {
  return `<g class="ink" stroke="${INK[color]}" stroke-width="${width}">${strokes.map((d, i) => `<path pathLength="1" style="--d:${(after + i * each * 0.8).toFixed(2)}s;--l:${each}s" d="${d}"/>`).join("")}</g>`;
}

/** A firework in ink: rays of uneven length around 0 0. The same each time. */
export function firework(color: Ink, after: number, size = 1, rays = 11): string {
  const lines = Array.from({ length: rays }, (_, i) => {
    const a = (i / rays) * 2 * Math.PI + 0.13 * Math.sin(i * 7.3);
    const [from, to] = [13 * size, (43 + 11 * Math.sin(i * 4.7 + 1)) * size];
    const p = (r: number, turn = 0) => `${(Math.cos(a + turn) * r).toFixed(1)} ${(Math.sin(a + turn) * r).toFixed(1)}`;
    return `M${p(from)}Q${p((from + to) / 2, 0.09)} ${p(to)}`;
  });
  return ink(color, after, lines, 4.5, 0.2);
}

/** A note as the home shows one: its number at the mark, its words on a cloud. */
export function note(n: number, color: Ink, after: number, pin: readonly [number, number], cloud: Spot, words: string): string {
  const d = "M-62 26a20 20 0 0 1 6-39 30 30 0 0 1 54-12 24 24 0 0 1 40 14 19 19 0 0 1 14 37Z";
  return `<g class="pop note" style="--d:${after}s"><g transform="translate(${cloud.x} ${cloud.y}) scale(${cloud.s ?? 1})"><g transform="scale(1.16 1)">${paper(d, "#fff")}</g><text x="-9" y="12" fill="${INK_ON_WHITE[color]}">${words}</text></g><g transform="translate(${pin[0]} ${pin[1]})"><circle r="10.5" fill="${INK[color]}"/><text class="n" y="4.2">${n}</text></g></g>`;
}
