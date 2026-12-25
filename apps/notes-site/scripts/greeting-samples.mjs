// Cards that somebody has finished: what the share pictures show (render-assets.mjs) and what the tests send. Each is
// what src/design/greetings/link.js puts in an address, in units of the picture (1000 x 1000).
import { arc, dot, firework, sticker, stroke, through } from "../src/design/greetings/ready.js";

const [WHITE, YELLOW, ORANGE, RED, GREEN, BLUE, COAL] = [0, 1, 2, 3, 4, 5, 6], [MEDIUM, BROAD] = [1, 2];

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
