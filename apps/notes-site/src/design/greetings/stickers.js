// The stickers a visitor puts on a card: cut paper with a white edge, as SVG paths in a box of `w` x `h`.
// The place in the list is what a sent link says (link.js): never change the order, and add new ones at the end.
// No DOM: the page's buttons are written with it (`stickerSvg`), and a canvas paints it (shapes.js).
const COAL = "#23264d", CREAM = "#fffaf0", RED = "#e5343f", GOLD = "#ffc93c", GREEN = "#2f9a68", BLUE = "#4f7cf3", PINK = "#ff8fb8";
const disc = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
/** A part: its path, and what it is painted with. */
const fill = (d, color) => ({ d, fill: color });
const line = (d, color, width, dash) => ({ d, stroke: color, width, dash });

const star = "M50 5L62.500 35.500 95 38.500 70.500 60 78 92 50 75 22 92 29.500 60 5 38.500 37.500 35.500Z";
const flake = [0, 60, 120].map((a) => { const at = (r, turn) => { const t = ((a + turn) * Math.PI) / 180; return `${(50 + r * Math.sin(t)).toFixed(1)} ${(50 - r * Math.cos(t)).toFixed(1)}`; }; return `M${at(42, 0)}L${at(42, 180)}M${at(38, 22)}L${at(24, 0)}L${at(38, -22)}M${at(38, 202)}L${at(24, 180)}L${at(38, 158)}`; }).join("");
const rays = (from, to, turn) => Array.from({ length: 6 }, (_, i) => { const t = ((i * 60 + turn) * Math.PI) / 180; return `M${(50 + from * Math.cos(t)).toFixed(1)} ${(50 + from * Math.sin(t)).toFixed(1)}L${(50 + to * Math.cos(t)).toFixed(1)} ${(50 + to * Math.sin(t)).toFixed(1)}`; }).join("");

export const STICKERS = [
  { id: "eyes", name: "Googly eyes", w: 112, h: 60, parts: [fill(disc(30, 30, 26), "#fff"), fill(disc(82, 30, 26), "#fff"), line(disc(30, 30, 26) + disc(82, 30, 26), COAL, 3.5), fill(disc(37, 38, 12) + disc(73, 22, 12), COAL), fill(disc(33, 34, 4) + disc(69, 18, 4), "#fff")] },
  { id: "moustache", name: "Moustache", w: 120, h: 48, parts: [fill("M60 16C52 4 34 2 26 14C21 22 12 25 4 20C6 38 26 46 42 38C51 33 57 27 60 23C63 27 69 33 78 38C94 46 114 38 116 20C108 25 99 22 94 14C86 2 68 4 60 16Z", COAL), line("M20 32C30 37 40 34 48 28M100 32C90 37 80 34 72 28", "#565a8c", 2.5)] },
  { id: "santa", name: "Santa hat", w: 116, h: 96, parts: [fill("M16 68C20 36 42 8 72 8C92 9 104 24 106 46C96 36 88 34 82 37C88 48 90 58 92 68Z", RED), fill("M82 37C78 26 70 20 60 20C74 24 78 32 82 37Z", "#b8232f"), fill("M12 64C38 55 72 55 98 64C106 68 106 86 98 90C72 82 38 82 12 90C4 86 4 68 12 64Z", CREAM), fill(disc(105, 53, 10), CREAM)] },
  { id: "carrot", name: "Carrot nose", w: 116, h: 44, parts: [fill("M8 8C40 0 80 12 112 26C80 36 40 44 10 36C2 28 2 14 8 8Z", "#ff8a3d"), line("M32 9C30 14 30 18 32 22M54 38C52 34 52 30 54 26M72 15C71 18 71 21 73 24", "#d9621a", 3)] },
  { id: "star", name: "Star", w: 100, h: 97, parts: [fill(star, GOLD), fill(disc(40, 48, 4) + disc(60, 48, 4), COAL), line("M41 59Q50 67 59 59", COAL, 3.5)] },
  { id: "heart", name: "Heart", w: 100, h: 92, parts: [fill("M50 87C22 64 5 49 5 29C5 13 17 5 29 5C40 5 47 12 50 21C53 12 60 5 71 5C83 5 95 13 95 29C95 49 78 64 50 87Z", RED), line("M20 32C20 23 25 18 32 17", "#ff9aa2", 5)] },
  { id: "gift", name: "Present", w: 96, h: 100, parts: [fill("M12 42H84V94H12Z", BLUE), fill("M6 28H90V46H6Z", "#3a62d8"), fill("M41 28H55V94H41Z", GOLD), line("M48 27C34 6 14 12 22 24C28 30 40 28 48 27C62 6 82 12 74 24C68 30 56 28 48 27Z", GOLD, 6)] },
  { id: "cane", name: "Candy cane", w: 66, h: 104, parts: [line("M18 96V34C18 6 54 6 54 34V40", RED, 17), line("M18 96V34C18 6 54 6 54 34V40", CREAM, 17, [10, 12])] },
  { id: "holly", name: "Holly", w: 116, h: 76, parts: [fill("M56 52C46 60 40 50 32 60C28 48 16 52 6 40C18 38 18 26 30 28C36 16 48 28 58 24C56 34 60 42 56 52Z", GREEN), fill("M60 52C70 60 76 50 84 60C88 48 100 52 110 40C98 38 98 26 86 28C80 16 68 28 58 24C60 34 56 42 60 52Z", "#23805a"), fill(disc(50, 52, 9) + disc(67, 53, 9), RED), fill(disc(58, 64, 9), "#c4222e")] },
  { id: "flake", name: "Snowflake", w: 100, h: 100, parts: [line(flake, "#8fc1ff", 8)] },
  { id: "party", name: "Party hat", w: 84, h: 112, parts: [fill("M42 16L76 100C56 108 28 108 8 100Z", BLUE), fill("M34 36L62 66 67 78 28 48ZM22 66L46 104 32 104.500 16 80Z", GOLD), fill(disc(42, 14, 10), PINK)] },
  { id: "bow", name: "Bow tie", w: 112, h: 62, parts: [fill("M50 31C36 8 16 2 6 8C0 22 0 40 6 54C16 60 36 54 50 31ZM62 31C76 8 96 2 106 8C112 22 112 40 106 54C96 60 76 54 62 31Z", RED), fill("M46 18H66C70 26 70 36 66 44H46C42 36 42 26 46 18Z", "#b8232f")] },
  { id: "shades", name: "Sunglasses", w: 120, h: 50, parts: [fill("M4 8H116V16C112 16 110 18 109 22C107 38 98 45 86 45C72 45 65 36 64 20H56C55 36 48 45 34 45C22 45 13 38 11 22C10 18 8 16 4 16Z", COAL), line("M22 32L34 18M30 36L42 20M76 32L88 18M84 36L96 20", "#6f76b5", 4)] },
  { id: "balloon", name: "Balloon", w: 76, h: 122, parts: [line("M38 82C30 94 46 102 38 118", COAL, 3), fill("M38 78C14 66 5 48 5 34C5 16 20 5 38 5S71 16 71 34C71 48 62 66 38 78Z", PINK), fill("M38 75L30 86H46Z", "#e86a98"), line("M18 34C18 25 23 19 31 17", "#ffd3e2", 5)] },
  { id: "cheers", name: "Two glasses", w: 116, h: 104, parts: [fill("M16 22L48 12C54 34 52 50 38 56S14 44 16 22Z", "#dff3ff"), fill("M100 22L68 12C62 34 64 50 78 56S102 44 100 22Z", "#dff3ff"), fill("M17 32L51 24C53 40 48 52 38 55S16 48 17 32ZM99 32L65 24C63 40 68 52 78 55S100 48 99 32Z", GOLD), line("M38 56L44 88M32 92L56 85M78 56L72 88M84 92L60 85", "#8fb9d6", 5), line("M58 14V4M48 8L43 1M68 8L73 1", GOLD, 4)] },
  { id: "spark", name: "Firework", w: 100, h: 100, parts: [line(rays(15, 44, 0), GOLD, 7), line(rays(20, 38, 30), PINK, 7), fill(disc(50, 50, 6), "#fff")] },
  { id: "cowboy", name: "Cowboy hat", w: 128, h: 74, parts: [fill("M4 40C20 50 32 52 40 52C40 30 44 6 54 6C58 6 60 10 64 10S70 6 74 6C84 6 88 30 88 52C96 52 108 50 124 40C120 62 96 70 64 70S8 62 4 40Z", "#b06f42"), fill("M40 52C40 47 40.500 43 41 39H87C87.500 43 88 47 88 52C80 56 48 56 40 52Z", "#5b3420"), line("M54 14C56 20 60 22 64 22S72 20 74 14", "#8a5230", 3)] },
  { id: "sun", name: "Sun", w: 104, h: 104, parts: [line([0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const t = (a * Math.PI) / 180, at = (r) => `${(52 + r * Math.cos(t)).toFixed(1)} ${(52 + r * Math.sin(t)).toFixed(1)}`; return `M${at(37)}L${at(47)}`; }).join(""), "#ff9f1c", 8), fill(disc(52, 52, 29), GOLD), fill("M34 44H70V48C70 55 65 58 60 58C55 58 53 54 52 50C51 54 49 58 44 58C39 58 34 55 34 48Z", COAL), line("M44 66Q52 72 60 66", COAL, 3.5)] },
  { id: "drink", name: "Cold drink", w: 84, h: 112, parts: [line("M46 40L62 6", "#ff5f7e", 5), fill("M12 34H68L60 104C60 107 57 109 54 109H26C23 109 20 107 20 104Z", "#d9f3f7"), fill("M15 52H65L60 104C60 107 57 109 54 109H26C23 109 20 107 20 104Z", "#ff9f43"), fill("M26 60H40V74H26ZM42 72H55V85H42Z", "#ffc98a"), fill(disc(66, 34, 15), GOLD), line("M66 21V47M54 28L78 40M54 40L78 28", "#fff3c2", 2.5)] },
  { id: "crab", name: "Crab", w: 124, h: 84, parts: [line("M28 48L12 32M96 48L112 32M32 62L16 74M92 62L108 74M42 68L32 80M82 68L92 80", "#d9432f", 6), fill(disc(12, 22, 11) + disc(112, 22, 11), "#ee5a3f"), fill("M22 52C22 24 102 24 102 52C102 78 22 78 22 52Z", "#ee5a3f"), fill(disc(50, 28, 9) + disc(74, 28, 9), "#fff"), fill(disc(52, 29, 4.5) + disc(72, 29, 4.5), COAL), line("M52 58Q62 65 72 58", "#8f2416", 3.5)] },
];
/** How wide the white edge is, in units of the sticker. */
export const EDGE = 11;

/** A sticker as SVG, for a button. */
export function stickerSvg({ w, h, parts }) {
  const draw = ({ d, fill: color, stroke, width, dash }) => (stroke ? `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="${dash ? "butt" : "round"}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash.join(" ")}"` : ""}/>` : `<path d="${d}" fill="${color}"/>`);
  const edge = parts.map(({ d, width = 0 }) => `<path d="${d}" stroke-width="${EDGE + width}"/>`).join("");
  return `<svg viewBox="${-EDGE / 2} ${-EDGE / 2} ${w + EDGE} ${h + EDGE}" aria-hidden="true"><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">${edge}</g>${parts.map(draw).join("")}</svg>`;
}
