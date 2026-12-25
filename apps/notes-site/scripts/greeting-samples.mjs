// Cards that somebody has finished: what the share pictures show (render-assets.mjs) and what the tests send. Each is
// what src/design/greetings/link.js puts in an address, in units of the picture (1000 x 1000).
import { STICKERS } from "../src/design/greetings/stickers.js";

const [WHITE, YELLOW, ORANGE, RED, GREEN, BLUE, COAL] = [0, 1, 2, 3, 4, 5, 6], [MEDIUM, BROAD] = [1, 2];

const stroke = (ink, size, points) => ({ ink, size, points: points.map(([x, y]) => ({ x: Math.round(x), y: Math.round(y) })) });
const sticker = (id, x, y, width, turn = 0) => ({ art: STICKERS.findIndex((one) => one.id === id), x, y, width, turn });
/** Through these places as a hand goes: never quite straight. The same each time. */
function through(...places) {
  const out = [places[0]];
  for (let i = 1; i < places.length; i++) {
    const [[a, b], [c, d]] = [places[i - 1], places[i]], length = Math.hypot(c - a, d - b), n = Math.max(2, Math.round(length / 24));
    for (let k = 1; k <= n; k++) { const off = k === n ? 0 : 3.4 * Math.sin(k * 2.1 + i * 1.7); out.push([a + ((c - a) * k) / n - ((d - b) / length) * off, b + ((d - b) * k) / n + ((c - a) / length) * off]); }
  }
  return out;
}
const arc = (cx, cy, rx, ry, from, to, n = 18) => Array.from({ length: n + 1 }, (_, i) => { const t = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; });
const dot = (ink, size, x, y) => stroke(ink, size, [[x, y], [x + 1, y]]);
const firework = (ink, x, y, r) => Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * 2 * Math.PI, far = r * (0.86 + 0.16 * Math.sin(i * 4.7)); return stroke(ink, MEDIUM, through([x + 0.3 * r * Math.cos(a), y + 0.3 * r * Math.sin(a)], [x + far * Math.cos(a + 0.06), y + far * Math.sin(a + 0.06)])); });
const antler = (side) => { const at = (x, y) => [500 + side * x, y]; return [stroke(YELLOW, BROAD, through(at(70, 416), at(100, 340), at(150, 280), at(176, 180))), stroke(YELLOW, BROAD, through(at(134, 300), at(196, 288), at(240, 226))), stroke(YELLOW, BROAD, through(at(158, 236), at(140, 190), at(118, 160)))]; };
/** A signature that is drawn, in its field of 1000 x 460: "Mia" and a line under it. */
const MIA = [through([150, 330], [190, 130], [260, 290], [340, 120], [390, 330]), through([470, 220], [478, 326]), [[470, 150], [472, 152]], [...arc(620, 275, 58, 56, -30, -330, 14), ...through([672, 236], [676, 334])], through([140, 398], [430, 376], [860, 372])].map((points) => stroke(COAL, MEDIUM, points));

const tree = {
  card: "tree", paper: 0, words: "Ho ho ho", name: "Tom", sign: [],
  things: [
    stroke(YELLOW, MEDIUM, through([452, 196], [500, 46], [548, 196], [420, 100], [582, 98], [452, 196])),
    stroke(WHITE, MEDIUM, arc(500, 380, 92, 44, 168, 20)), stroke(WHITE, MEDIUM, arc(500, 556, 160, 54, 168, 16, 26)), stroke(WHITE, MEDIUM, arc(500, 730, 236, 66, 166, 16, 34)),
    ...[[462, 352, RED], [530, 372, BLUE], [420, 500, ORANGE], [494, 520, RED], [574, 498, YELLOW], [360, 668, BLUE], [448, 696, YELLOW], [540, 694, RED], [634, 664, ORANGE], [320, 800, RED], [430, 838, ORANGE], [566, 838, BLUE], [676, 802, YELLOW]].map(([x, y, ink]) => dot(ink, BROAD, x, y)),
    sticker("gift", 300, 884, 130, 352),
  ],
};
const snowman = {
  card: "snowman", paper: 0, words: "Merry Christmas!", name: "", sign: MIA,
  things: [
    sticker("eyes", 500, 374, 150), sticker("carrot", 560, 430, 150, 8), stroke(COAL, MEDIUM, arc(490, 440, 58, 34, 150, 40)), sticker("santa", 486, 264, 270, 350),
    stroke(GREEN, BROAD, arc(500, 488, 98, 36, 172, 8)), stroke(GREEN, BROAD, through([560, 516], [580, 626])), dot(COAL, BROAD, 500, 600), dot(COAL, BROAD, 500, 670),
  ],
};
const deer = { card: "deer", paper: 0, words: "Found them!", name: "Nadia", sign: [], things: [...antler(-1), ...antler(1), dot(RED, BROAD, 262, 220), dot(BLUE, BROAD, 740, 220), dot(GREEN, BROAD, 326, 178), dot(ORANGE, BROAD, 676, 178)] };
const year = {
  card: "year", paper: 0, words: "Happy New Year!", name: "", sign: MIA,
  things: [stroke(RED, BROAD, through([706, 588], [856, 576], [812, 690], [780, 836])), stroke(RED, BROAD, through([752, 712], [842, 704])), ...firework(YELLOW, 250, 250, 112), ...firework(GREEN, 600, 190, 92), sticker("balloon", 850, 330, 110, 10)],
};
const night = { card: "sky", paper: 0, words: "Better", name: "Tom", sign: [], things: [...firework(YELLOW, 500, 250, 172), ...firework(RED, 210, 330, 118), ...firework(GREEN, 790, 210, 124), ...firework(WHITE, 330, 120, 66), ...firework(ORANGE, 660, 470, 84)] };
const cat = { card: "cat", paper: 0, words: "One hour.", name: "Nadia", sign: [], things: [sticker("party", 500, 292, 230, 4), sticker("shades", 500, 604, 380, 358), sticker("bow", 500, 858, 210), { text: "Meh.", ink: WHITE, x: 706, y: 420, size: 88, wrap: 0, turn: 10 }] };

/** The three cards of each page's share picture, the middle one last: it lies on top. */
export const SAMPLES = { "/christmas/": [tree, deer, snowman], "/new-year/": [night, cat, year] };
