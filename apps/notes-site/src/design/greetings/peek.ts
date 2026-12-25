// Who looks over the card's edge while one draws: the sun. In the south it is all there, dressed for the day. Up north a
// few of its rays are all there is: sorry, no sun. When the desk goes south it comes up, and then gets its hat
// (greeting.css). 200 x 200 units; the card's edge is at 118.
import { disc, paper, sheet, spikes } from "./paper.ts";

const santaHat = `${paper("M-44 0C-40 -46 -4 -74 44 -58C56 -54 62 -44 60 -32C50 -40 40 -36 42 -22L44 0Z", "#d9353f", 0.4)}<path d="M-14 -10C-10 -34 6 -48 30 -50" fill="none" stroke="#a81f2b" stroke-width="4" stroke-linecap="round"/><circle cx="59" cy="-26" r="11" fill="#fffaf0"/>${paper(sheet(-52, -10, 104, 22, 11), "#fffaf0", 0.4)}`;
const partyHat = `${paper("M-34 4L4 -78 38 4C16 12 -12 12 -34 4Z", "#4a5fd0", 0.4)}<path d="M-26 -14C-6 -6 12 -8 30 -16L22 -34C8 -28 -6 -28 -18 -31ZM-9 -50C-2 -47 8 -47 15 -51L4 -78Z" fill="#ffd23f"/><circle cx="4" cy="-80" r="12" fill="#ee3b6b"/>`;

export function peek(kind: "christmas" | "new-year"): string {
  const rays = spikes(16, 71, 92).replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${(Number(x) + 100).toFixed(1)} ${(Number(y) + 122).toFixed(1)}`);
  return `<svg class="sun" viewBox="0 0 200 200">${paper(rays, kind === "christmas" ? "#ff9a2e" : "#f0603c", 0.5)}${paper(disc(100, 122, 62), "#ffd95e", 0.5)}<path d="M54 86H148L146 96C143 110 116 111 111 97L108 93H94L91 97C86 111 59 110 56 96Z" fill="#23264d"/><path d="M68 92L62 101M78 92L70 104M124 92L118 101M134 92L126 104" stroke="#8fa0f2" stroke-width="4" stroke-linecap="round"/><g class="hat"><g transform="translate(112 70) rotate(14)">${kind === "christmas" ? santaHat : partyHat}</g></g></svg>`;
}
