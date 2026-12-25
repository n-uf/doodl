// The New Year picture: the old year stands on the hill in big paper figures, and somebody has corrected it in red ink.
// For another year: the figures here, the wishes and the descriptions in src/data/greetings.ts.
import { at, balloon, firework, hill, house, ink, note, rings, stars, tallOnly } from "./paper.ts";

const TWO = "M-37 -112C-36 -150 38 -156 38 -112C38 -78 -37 -50 -38 -20H42";
const ZERO = "M0 -140C-30 -140 -39 -108 -39 -79S-30 -18 0 -18 39 -50 39 -79 30 -140 0 -140Z";
const SIX = "M31 -138C-14 -138 -40 -96 -40 -57C-40 -30 -22 -18 0 -18C24 -18 40 -34 40 -56C40 -78 24 -91 2 -91C-18 -91 -34 -80 -40 -62";
/** A figure of thick cut paper: a wide line, its shadow, and a light edge on the upper left. */
const figure = (d: string, x: number, color: string) =>
  `<g transform="translate(${x} 0)" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="35">${[[2, 3, 0.16], [5, 7, 0.12], [8, 12, 0.08]].map(([dx, dy, o]) => `<path class="shl" transform="translate(${dx} ${dy})" d="${d}" stroke-opacity="${o}"/>`).join("")}<path d="${d}" stroke="${color}"/></g>`;

const year =
  figure(TWO, -180, "#fff0d2") + figure(ZERO, -60, "#ffd98a") + figure(TWO, 60, "#fff0d2") + figure(SIX, 182, "#ffd98a") +
  ink("red", 0.8, ["M124 -156C152 -116 200 -54 240 -4", "M242 -154C206 -108 164 -52 126 -2"], 9, 0.4) +
  ink("red", 1.6, ["M268 -146C290 -152 322 -152 346 -147C328 -104 308 -52 298 -6", "M284 -76C300 -81 318 -80 334 -77"], 12, 0.6);

const FLUTE = ["M-14 -80C-13 -64 -13 -52 -11 -40C-9 -25 9 -25 11 -40C13 -52 13 -66 14 -80C4 -83 -6 -78 -14 -80", "M0 -29C1 -18 -1 -8 0 3M-14 5C-6 1 8 1 15 4", "M-12 -60C-5 -64 4 -56 12 -60"];
const cheers =
  `<g transform="translate(-37 0) rotate(17)">${ink("yellow", 4.4, FLUTE, 4.4, 0.36)}</g><g transform="translate(37 0) rotate(-17)">${ink("yellow", 5, FLUTE, 4.4, 0.36)}</g>` +
  ink("pink", 5.8, ["M0 -98C1 -106 0 -112 0 -120", "M-17 -95C-21 -101 -25 -106 -30 -110", "M17 -95C21 -101 25 -106 30 -110"], 4, 0.2);

const HAT = ["M46 14C58 -8 70 -30 82 -52C92 -30 104 -8 114 13C94 4 66 4 46 14", "M57 -4C70 2 84 -2 97 -20M67 -24C76 -20 84 -24 90 -34", "M82 -52C74 -62 72 -66 70 -68M82 -52C83 -62 84 -67 84 -72M82 -52C90 -60 94 -64 98 -66"];
const FACE = ["M58 72C58 76 58 80 59 84", "M98 72C98 76 98 80 99 84", "M48 104C62 124 94 124 110 103"];
const guest = `<g transform="scale(.86)">${balloon("shine")}${ink("green", 3, HAT, 5.4, 0.4)}${ink("blue", 4, FACE, 6, 0.26).replace(/stroke="#[0-9a-f]+"/, 'stroke="#2a1458"')}</g>`;

export const newYear = [
  rings(["#22104f", "#2e1562", "#421c78", "#5f2689", "#853393", "#b04a93"], 560, 330),
  stars([[96, 40, 0.8], [300, 34, 0.5], [470, 44, 0.6], [790, 16, 0.5], [1180, 60, 0.8], [40, 200, 0.6], [330, 210, 0.5], [980, 250, 0.5], [1210, 250, 0.6], [220, -40, 0.7], [560, -30, 0.5], [820, -56, 0.8], [1050, -30, 0.5]]),
  hill(0, "#6d3aa0"),
  at({ x: 268, y: 330, s: 1.15 }, null, house("#c7432f", "#ffe9c9")), at({ x: 306, y: 330, s: 0.9 }, null, house("#8a4fd0", "#ffdfe9")), at({ x: 966, y: 346, s: 1 }, null, house("#c7432f", "#ffe9c9")), at({ x: 1000, y: 348, s: 0.8 }, null, house("#8a4fd0", "#ffdfe9")),
  hill(1, "#4f2a86"),
  at({ x: 560, y: 404, s: 1.14 }, { x: 597, y: 408, s: 0.52 }, year),
  hill(2, "#331a63"),
  at({ x: 172, y: 398, s: 1.06 }, { x: 524, y: 304, s: 0.95 }, cheers),
  at({ x: 170, y: 118, s: 1.15 }, { x: 506, y: 66, s: 0.8 }, firework("blue", 2.6), "fw"), at({ x: 392, y: 100, s: 1.35 }, { x: 610, y: 118, s: 0.95 }, firework("yellow", 2.2), "fw"), at({ x: 690, y: 84, s: 1.05 }, { x: 750, y: 46, s: 0.58 }, firework("pink", 3.2), "fw"), at({ x: 868, y: 66, s: 0.8 }, null, firework("green", 3.7), "fw"),
  at({ x: 1000, y: 130 }, { x: 640, y: 116, s: 0.74 }, guest, "bob"),
  `<g id="bursts"></g>`,
  at({ x: 0, y: 0 }, null, note(1, "red", 2.6, [690, 214], { x: 884, y: 184, s: 0.98 }, "Change 6 to 7.") + note(2, "yellow", 4.2, [326, 44], { x: 538, y: 150, s: 0.98 }, "More of these.") + note(3, "green", 5.2, [1034, 96], { x: 996, y: 46, s: 0.86 }, "Dress code.")),
  tallOnly(note(1, "red", 2.6, [660, 322], { x: 728, y: 296, s: 0.74 }, "Change 6 to 7.") + note(2, "yellow", 4.2, [566, 66], { x: 622, y: 38, s: 0.74 }, "More of these.")),
].join("");
