// The Christmas picture: a quiet paper night that somebody has drawn on. The star, the snowman's hat and the reindeer
// are the ink; each has its note.
import { at, balloon, hill, house, ink, note, paper, present, rings, spruce, stars, tallOnly } from "./paper.ts";

const tier = (top: number, foot: number, half: number) => `M0 ${top}C${half * 0.2} ${top + (foot - top) * 0.45} ${half * 0.55} ${foot - 18} ${half} ${foot}Q${half * 0.5} ${foot + 15} 0 ${foot + 9}Q${-half * 0.5} ${foot + 15} ${-half} ${foot}C${-half * 0.55} ${foot - 18} ${-half * 0.2} ${top + (foot - top) * 0.45} 0 ${top}Z`;
const BALLS: [number, number, string][] = [[-52, -34, "#ff5a5f"], [4, -26, "#ffd23f"], [55, -38, "#fff0d2"], [-30, -84, "#fff0d2"], [31, -88, "#ff5a5f"], [-20, -138, "#ffd23f"], [19, -142, "#fff0d2"], [0, -190, "#ff5a5f"]];
const tree =
  `<path d="M-10-24h20V6h-20Z" fill="#6e3d22"/>${paper(tier(-168, -20, 98), "#11604f")}${paper(tier(-212, -74, 78), "#19765a")}${paper(tier(-248, -128, 58), "#228b65")}${paper(tier(-276, -180, 38), "#2fa173")}` +
  BALLS.map(([x, y, c]) => `<circle class="sh" cx="${x + 1.5}" cy="${y + 3}" r="7" fill-opacity=".25"/><circle cx="${x}" cy="${y}" r="7" fill="${c}"/>`).join("") +
  present(-92, 10, 40, 30, "#e2341f", "#fff0d2") + present(48, 12, 34, 42, "#3e63dd", "#ffd23f") + present(84, 12, 26, 22, "#ffd23f", "#e2341f");
/** One line, five points, as anybody draws a star. */
const STAR = "M-18 -262C-12 -280 -5 -300 1 -320C8 -302 14 -282 21 -264C6 -276 -14 -290 -30 -299C-10 -301 14 -301 33 -299C16 -286 -2 -274 -20 -261";

const snowman =
  `<g fill="#fff">${[[0, -36, 43], [0, -98, 32], [0, -147, 24]].map(([x, y, r]) => `<circle class="sh" cx="${x + 3}" cy="${y + 5}" r="${r}" fill-opacity=".14"/><circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}</g><g fill="#262a55"><circle cx="-8" cy="-152" r="3"/><circle cx="8" cy="-152" r="3"/><circle cx="0" cy="-104" r="3.2"/><circle cx="0" cy="-90" r="3.2"/></g><path d="M-1-148L-24-141-1-140Z" fill="#ff8a3d"/>`;
const HAT = ["M-27 -161C-12 -171 13 -172 28 -162", "M-22 -168C-18 -194 0 -216 38 -206C28 -200 24 -186 23 -168", "M38 -206C46 -214 54 -204 46 -198C38 -193 32 -202 40 -207"];
const SCARF = ["M-26 -124C-10 -114 12 -114 27 -125", "M14 -118C20 -106 21 -96 17 -84M22 -120C30 -108 32 -98 30 -88"];
const ARMS = ["M-31 -104C-46 -108 -58 -120 -68 -138M-60 -125L-76 -124", "M31 -104C46 -108 56 -118 66 -136M58 -123L74 -124"];

const DEER = [
  "M-38 2C-34 -14 16 -17 32 -7C42 2 38 17 25 19C4 23 -28 21 -38 12Z",
  "M-36 4C-44 -8 -48 -20 -51 -31C-60 -32 -72 -27 -75 -20C-73 -13 -60 -13 -52 -17",
  "M-52 -32C-51 -46 -58 -55 -68 -60M-53 -45C-46 -51 -42 -58 -42 -67M-56 -50L-70 -47M-46 -54L-34 -57",
  "M-28 17C-36 27 -48 29 -57 25M-18 20C-22 34 -32 42 -41 45",
  "M20 19C28 30 39 33 50 30M10 21C17 34 21 42 32 47",
  "M34 -4C40 -8 43 -13 44 -19",
];
const load = `<path d="M66 192v-14h12v14Z" fill="#3e63dd"/><path d="M76 192v-20h11v20Z" fill="#ffd23f"/><path d="M85 192v-12h9v12Z" fill="#30a46c"/><path d="M71 178v14M81 172v20" stroke="#fff" stroke-width="2.4"/>`;
const sleigh =
  `<g transform="scale(.82)">${balloon("shine", load)}</g><g transform="translate(-72 148)">${ink("yellow", 3.1, DEER, 4.6, 0.34)}<circle class="pop" style="--d:4.9s" cx="-76" cy="-20" r="5.5" fill="#ff5a5f"/><circle class="pop" style="--d:4.7s" cx="-62" cy="-24" r="2.4" fill="#ffd23f"/></g>` +
  ink("yellow", 5, ["M-37 148C-14 164 20 170 54 160"], 3.2);

/** Where a flake stands is where it lies with less motion; else it falls from above the picture (`--from`). */
const FLAKES = Array.from({ length: 40 }, (_, i) => {
  const [x, r] = [(i * 263) % 1300 - 30, 2 + ((i * 7) % 5) * 0.75];
  const y = (i * 137) % 400;
  return `<circle cx="${x}" cy="${y}" r="${r}" style="--from:${-y - 24}px;--w:${((i * 0.61) % 4.4).toFixed(2)}s;--t:${(5 + ((i * 5) % 7) * 0.7).toFixed(1)}s"/>`;
}).join("");

export const christmas = [
  rings(["#171b60", "#1d2370", "#252d82", "#303a96", "#3f4bac", "#5563c4"], 752, 104, "#fdf6dc"),
  stars([[118, 60, 0.9], [246, 120, 0.6], [330, 40, 0.7], [560, 30, 0.5], [900, 40, 0.6], [1120, 130, 0.8], [1150, 40, 0.5], [30, 150, 0.7], [1230, 210, 0.7], [470, 150, 0.4], [180, -34, 0.6], [420, -52, 0.8], [690, -30, 0.5], [960, -58, 0.7], [1090, -20, 0.5]]),
  hill(0, "#8f9ae6"),
  at({ x: 96, y: 336, s: 0.62 }, null, spruce("#22456f")), at({ x: 134, y: 330, s: 0.84 }, null, spruce("#1b3a63")), at({ x: 300, y: 326, s: 0.72 }, null, spruce("#22456f")),
  at({ x: 976, y: 338, s: 0.5 }, { x: 626, y: 318, s: 0.5 }, spruce("#22456f")), at({ x: 1092, y: 338, s: 0.62 }, { x: 762, y: 318, s: 0.62 }, spruce("#1b3a63")), at({ x: 1128, y: 332, s: 0.44 }, null, spruce("#22456f")),
  at({ x: 214, y: 366, s: 2.5 }, { x: 486, y: 372, s: 1.5 }, house("#b3301f", "#ffe9c9", true) + ink("pink", 6.2, ["M8 -45C2 -51 14 -56 8 -62C4 -67 8 -70 9 -72", "M9 -72C1 -82 -4 -76 0 -71C2 -67 6 -65 9 -62C12 -66 18 -69 19 -73C21 -80 13 -82 9 -72"], 2)),
  hill(1, "#c3ccf8"),
  at({ x: 440, y: 404 }, { x: 556, y: 410, s: 0.8 }, tree + ink("yellow", 0.7, [STAR], 5.5, 1.1)),
  at({ x: 700, y: 416 }, { x: 716, y: 420, s: 0.86 }, snowman + ink("red", 1.9, HAT) + ink("green", 2.5, SCARF) + ink("orange", 2.8, ARMS, 4.5) + ink("red", 3, ["M-10 -136C-5 -129 5 -129 11 -136"], 3.4)),
  hill(2, "#f4f6ff"),
  `<g class="snow" fill="#fff">${FLAKES}</g>`,
  at({ x: 1000, y: 16 }, { x: 664, y: 4, s: 0.74 }, sleigh, "bob"),
  `<g id="bursts"></g>`,
  at({ x: 0, y: 0 }, null, note(1, "yellow", 1.7, [402, 84], { x: 562, y: 78, s: 0.98 }, "Star goes here.") + note(2, "red", 3.6, [660, 214], { x: 868, y: 266, s: 0.98 }, "He looked cold.") + note(3, "orange", 5.4, [838, 92], { x: 1064, y: 252, s: 0.98 }, "One deer will do.")),
  tallOnly(note(1, "yellow", 1.7, [522, 152], { x: 652, y: 200, s: 0.8 }, "Star goes here.") + note(2, "orange", 5.4, [540, 72], { x: 538, y: 34, s: 0.8 }, "One deer will do.")),
].join("");
