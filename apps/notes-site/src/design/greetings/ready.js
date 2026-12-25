// Drawings that are ready: a few for each card, by the ids in src/data/greetings.ts. A visitor lays one on the card with
// a press, and it is drawn there stroke by stroke. They are the same strokes and stickers that a hand makes (link.js), so
// they can be rubbed out, drawn over and sent. Units of the picture (1000 x 1000); each belongs to a place in its picture.
// No DOM: Astro reads it for the page's buttons, and Node for the samples.
import { INKS } from "./link.js";
import { STICKERS } from "./stickers.js";

const [WHITE, YELLOW, ORANGE, RED, GREEN, BLUE, COAL] = INKS.map((_, i) => i), [FINE, MEDIUM, BROAD] = [0, 1, 2];

export const stroke = (ink, size, points) => ({ ink, size, points: points.map(([x, y]) => ({ x: Math.round(x), y: Math.round(y) })) });
export const sticker = (id, x, y, width, turn = 0) => ({ art: STICKERS.findIndex((one) => one.id === id), x, y, width, turn });
/** Through these places as a hand goes: never quite straight. The same each time. */
export function through(...places) {
  const out = [places[0]];
  for (let i = 1; i < places.length; i++) {
    const [[a, b], [c, d]] = [places[i - 1], places[i]], length = Math.hypot(c - a, d - b) || 1, n = Math.max(2, Math.round(length / 24));
    for (let k = 1; k <= n; k++) { const off = k === n ? 0 : 3.4 * Math.sin(k * 2.1 + i * 1.7); out.push([a + ((c - a) * k) / n - ((d - b) / length) * off, b + ((d - b) * k) / n + ((c - a) / length) * off]); }
  }
  return out;
}
export const arc = (cx, cy, rx, ry, from, to, n = 18) => Array.from({ length: n + 1 }, (_, i) => { const t = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; });
export const dot = (ink, size, x, y) => stroke(ink, size, [[x, y], [x + 1, y]]);
export const firework = (ink, x, y, r) => Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * 2 * Math.PI, far = r * (0.86 + 0.16 * Math.sin(i * 4.7)); return stroke(ink, MEDIUM, through([x + 0.3 * r * Math.cos(a), y + 0.3 * r * Math.sin(a)], [x + far * Math.cos(a + 0.06), y + far * Math.sin(a + 0.06)])); });
/** The same on both sides of the picture's middle. */
const both = (draw) => [-1, 1].flatMap((side) => draw((x) => 500 + side * x));
/** A five-pointed star in one line. */
const star = (cx, cy, r, turn = 0) => through(...[0, 2, 4, 1, 3, 0].map((i) => { const a = ((i * 72 - 90 + turn) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }));
const flake = (ink, x, y, r) => [0, 60, 120].map((a) => { const t = (a * Math.PI) / 180; return stroke(ink, FINE, through([x - r * Math.cos(t), y - r * Math.sin(t)], [x + r * Math.cos(t), y + r * Math.sin(t)])); });
const heart = (cx, cy, s) => [...arc(cx - 0.5 * s, cy - 0.25 * s, 0.5 * s, 0.5 * s, 150, 360, 10), ...arc(cx + 0.5 * s, cy - 0.25 * s, 0.5 * s, 0.5 * s, 180, 390, 10), ...through([cx + 0.93 * s, cy], [cx, cy + 1.05 * s], [cx - 0.93 * s, cy])];

const antlers = both((x) => [stroke(YELLOW, BROAD, through([x(70), 416], [x(100), 340], [x(150), 280], [x(176), 180])), stroke(YELLOW, BROAD, through([x(134), 300], [x(196), 288], [x(240), 226])), stroke(YELLOW, BROAD, through([x(158), 236], [x(140), 190], [x(118), 160]))]);
const says = (text, ink, x, y, size, turn = 0) => ({ text, ink, x, y, size, wrap: 0, turn });
/** What somebody leaves who lay down in the snow, or in the sand, and moved the arms. */
const angel = (ink, x) => [stroke(ink, MEDIUM, arc(x, 640, 30, 32, 0, 360, 16)), stroke(ink, MEDIUM, [...through([x - 24, 672], [x - 36, 760], [x - 80, 862], [x + 80, 862], [x + 36, 760], [x + 24, 672])]), stroke(ink, MEDIUM, [...arc(x - 10, 730, 130, 96, 196, 262, 10)]), stroke(ink, MEDIUM, [...arc(x + 10, 730, 130, 96, -16, -82, 10)]), stroke(ink, FINE, through([x - 136, 708], [x - 36, 740])), stroke(ink, FINE, through([x + 136, 708], [x + 36, 740]))];
const blossom = (x, y) => [...Array.from({ length: 5 }, (_, i) => { const a = (i * 2 * Math.PI) / 5; return dot(RED, BROAD, x + 24 * Math.cos(a), y + 24 * Math.sin(a)); }), dot(YELLOW, BROAD, x, y)];
const die = (x, y, s, pips) => [stroke(WHITE, MEDIUM, through([x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s], [x - s, y - s])), ...pips.map(([a, b]) => dot(YELLOW, MEDIUM, x + a * s * 0.5, y + b * s * 0.5))];
const box = (ink, size, x, y, w, h) => stroke(ink, size, through([x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]));

const draws = {
  tree: [
    ["A star", [stroke(YELLOW, MEDIUM, star(500, 116, 74)), stroke(YELLOW, FINE, through([396, 84], [362, 70])), stroke(YELLOW, FINE, through([604, 84], [638, 70])), stroke(YELLOW, FINE, through([500, 24], [500, 8]))]],
    ["Garlands", [stroke(WHITE, MEDIUM, arc(500, 380, 92, 44, 168, 20)), stroke(WHITE, MEDIUM, arc(500, 556, 160, 54, 168, 16, 26)), stroke(WHITE, MEDIUM, arc(500, 730, 236, 66, 166, 16, 34))]],
    ["Lights", [[462, 352, RED], [530, 372, BLUE], [420, 500, ORANGE], [494, 520, RED], [574, 498, YELLOW], [360, 668, BLUE], [448, 696, YELLOW], [540, 694, RED], [634, 664, ORANGE], [320, 800, RED], [430, 838, ORANGE], [566, 838, BLUE], [676, 802, YELLOW]].map(([x, y, ink]) => dot(ink, BROAD, x, y))],
    ["Presents", [sticker("gift", 330, 880, 150, 352), sticker("gift", 660, 896, 118, 8), stroke(RED, BROAD, through([770, 934], [860, 934], [860, 872], [772, 874], [770, 934], [858, 902])), stroke(YELLOW, MEDIUM, through([816, 858], [816, 946])), stroke(YELLOW, FINE, [...arc(800, 846, 18, 13, 0, 330, 10)]), stroke(YELLOW, FINE, [...arc(834, 846, 18, 13, 180, -150, 10)])]],
  ],
  snowman: [
    ["A face", [dot(COAL, BROAD, 460, 384), dot(COAL, BROAD, 540, 384), stroke(ORANGE, BROAD, through([500, 408], [574, 426])), stroke(ORANGE, MEDIUM, through([574, 426], [592, 430])), stroke(COAL, MEDIUM, arc(496, 420, 54, 44, 162, 30))]],
    ["A top hat", [stroke(COAL, BROAD, through([392, 304], [608, 304])), ...[268, 232, 196].map((y) => stroke(COAL, BROAD, through([442, y], [558, y]))), stroke(RED, MEDIUM, through([430, 276], [572, 276]))]],
    ["A scarf", [stroke(RED, BROAD, arc(500, 480, 100, 36, 174, 6)), stroke(RED, BROAD, through([566, 512], [588, 640])), stroke(RED, MEDIUM, through([574, 660], [570, 682])), stroke(RED, MEDIUM, through([600, 658], [604, 680])), stroke(WHITE, MEDIUM, through([556, 566], [598, 558])), stroke(WHITE, MEDIUM, through([562, 610], [606, 602]))]],
    ["Buttons and mittens", [dot(COAL, BROAD, 500, 566), dot(COAL, BROAD, 500, 628), dot(COAL, BROAD, 500, 752), ...both((x) => [stroke(GREEN, BROAD, arc(x(262), 452, 24, 30, 0, 360, 14)), stroke(GREEN, BROAD, through([x(226), 462], [x(214), 444]))])]],
  ],
  deer: [
    ["Antlers", antlers],
    ["Small ones", both((x) => [stroke(ORANGE, BROAD, through([x(58), 424], [x(76), 372], [x(70), 330])), stroke(ORANGE, BROAD, through([x(74), 372], [x(112), 344]))])],
    ["Antlers with lights", [...antlers, stroke(GREEN, FINE, [...through([262, 224], [300, 300], [350, 262]), ...arc(500, 210, 152, 96, 160, 20, 14), ...through([650, 262], [700, 300], [738, 224])]), ...[[262, 224, RED], [300, 304, WHITE], [366, 246, BLUE], [430, 294, ORANGE], [500, 308, RED], [570, 294, GREEN], [634, 246, WHITE], [700, 304, BLUE], [738, 224, ORANGE]].map(([x, y, ink]) => dot(ink, BROAD, x, y))]],
    ["A flower", [...Array.from({ length: 6 }, (_, i) => { const a = (i * Math.PI) / 3; return stroke(WHITE, BROAD, through([664 + 18 * Math.cos(a), 470 + 18 * Math.sin(a)], [664 + 40 * Math.cos(a), 470 + 40 * Math.sin(a)])); }), dot(YELLOW, BROAD, 664, 470), stroke(GREEN, MEDIUM, through([700, 510], [736, 540], [742, 506], [704, 512]))]],
  ],
  socks: [
    ["Full to the top", [sticker("cane", 236, 330, 64, 350), sticker("gift", 292, 330, 74, 8), sticker("star", 470, 324, 82, 352), sticker("cane", 528, 322, 62, 14), sticker("gift", 716, 330, 78, 354), sticker("heart", 776, 330, 70, 10)]],
    ["Mum, Dad, me", [says("Mum", COAL, 196, 344, 50, 3), says("Dad", COAL, 442, 346, 50), says("Me!", RED, 690, 344, 50, 357)]],
    ["Patterns", [...[470, 520, 570].map((y, i) => stroke(WHITE, MEDIUM, through([198 - i * 3, y], [290 - i * 3, y + 5]))), ...[[462, 462], [512, 490], [462, 524], [516, 552]].map(([x, y]) => dot(RED, BROAD, x, y)), ...[0, 1, 2].map((i) => stroke(YELLOW, MEDIUM, through([688 + i * 4, 470 + i * 46], [712 + i * 4, 494 + i * 46], [736 + i * 4, 468 + i * 46], [764 + i * 4, 492 + i * 46])))]],
    ["A cat on the shelf", [stroke(COAL, BROAD, arc(780, 186, 34, 26, 0, 360, 16)), stroke(COAL, BROAD, through([780, 178], [780, 196])), stroke(COAL, BROAD, arc(736, 150, 18, 16, 0, 360, 12)), stroke(COAL, MEDIUM, through([720, 138], [718, 112], [736, 128])), stroke(COAL, MEDIUM, through([740, 128], [756, 112], [756, 140])), stroke(COAL, MEDIUM, [...through([820, 202], [860, 196]), ...arc(860, 172, 22, 24, 90, -90, 10)]), dot(YELLOW, FINE, 728, 148), dot(YELLOW, FINE, 744, 148)]],
  ],
  snow: [
    ["Footprints", Array.from({ length: 11 }, (_, i) => { const x = 262 + i * 58, y = 470 + 60 * Math.sin(i / 2.4) + i * 30; return stroke(BLUE, MEDIUM, through([x + (i % 2 ? 14 : -14), y], [x + (i % 2 ? 22 : -4), y + 18])); })],
    ["A snow angel", [...angel(BLUE, 700), stroke(YELLOW, MEDIUM, arc(700, 588, 36, 10, 0, 360, 16))]],
    ["Hello", [stroke(RED, BROAD, through([190, 590], [190, 760])), stroke(RED, BROAD, through([190, 676], [276, 676])), stroke(RED, BROAD, through([276, 590], [276, 760])), stroke(RED, BROAD, [...through([336, 704], [402, 700]), ...arc(370, 706, 36, 50, -12, -320, 14)]), stroke(RED, BROAD, through([462, 588], [462, 758])), stroke(RED, BROAD, through([520, 588], [520, 758])), stroke(RED, BROAD, arc(604, 710, 42, 48, -90, 270, 18)), stroke(RED, BROAD, through([700, 588], [698, 700])), dot(RED, BROAD, 698, 754)]],
    ["A sledge", [stroke(RED, MEDIUM, through([560, 800], [800, 800])), stroke(RED, MEDIUM, [...through([540, 846], [810, 846]), ...arc(810, 820, 34, 26, 90, -60, 10)]), ...[600, 680, 760].map((x) => stroke(RED, MEDIUM, through([x, 802], [x, 844]))), stroke(COAL, FINE, through([836, 800], [900, 750], [950, 756])), sticker("gift", 676, 742, 104, 356)]],
  ],
  green: [
    ["Snowfall", [[300, 300, 60], [640, 240, 44], [500, 470, 78], [250, 640, 46], [740, 560, 58], [560, 740, 48]].flatMap(([x, y, r]) => flake(WHITE, x, y, r))],
    ["A tree", [stroke(WHITE, BROAD, through([500, 190], [330, 440], [430, 430], [270, 660], [730, 660], [570, 430], [670, 440], [500, 190])), stroke(ORANGE, BROAD, through([500, 690], [500, 780])), stroke(YELLOW, MEDIUM, star(500, 176, 56)), dot(RED, BROAD, 440, 560), dot(BLUE, BROAD, 540, 510), dot(YELLOW, BROAD, 580, 610), dot(RED, BROAD, 510, 370), dot(YELLOW, BROAD, 380, 624)]],
    ["A heart", [stroke(RED, BROAD, heart(500, 460, 200)), stroke(WHITE, MEDIUM, arc(410, 410, 62, 62, 190, 270, 8))]],
    ["A wreath", [stroke(GREEN, BROAD, arc(500, 480, 230, 230, 0, 360, 40)), stroke(GREEN, BROAD, arc(500, 480, 190, 190, 20, 380, 36)), ...Array.from({ length: 9 }, (_, i) => { const a = (i * 2 * Math.PI) / 9; return dot(i % 3 ? RED : YELLOW, BROAD, 500 + 212 * Math.cos(a), 480 + 212 * Math.sin(a)); }), sticker("bow", 500, 706, 210)]],
  ],
  year: [
    ["A 7", [stroke(RED, BROAD, through([706, 588], [856, 576], [812, 690], [780, 836])), stroke(RED, BROAD, through([752, 712], [842, 704]))]],
    ["A question mark", [stroke(YELLOW, BROAD, [...arc(782, 632, 58, 56, 200, 400, 14), ...through([826, 668], [784, 722], [782, 760])]), dot(YELLOW, BROAD, 782, 826)]],
    ["Fireworks", [...firework(YELLOW, 250, 250, 112), ...firework(GREEN, 560, 190, 92), ...firework(BLUE, 840, 260, 84)]],
    ["Party hats", [sticker("party", 218, 528, 108, 352), sticker("party", 460, 526, 104, 4), sticker("party", 644, 528, 106, 8)]],
  ],
  sky: [
    ["Fireworks", [...firework(YELLOW, 500, 250, 172), ...firework(RED, 210, 330, 118), ...firework(GREEN, 790, 210, 124)]],
    ["A moon", [stroke(YELLOW, BROAD, [...arc(740, 200, 100, 100, -70, -290, 22), ...arc(790, 176, 104, 104, 122, 238, 14)]), dot(WHITE, MEDIUM, 560, 150), dot(WHITE, MEDIUM, 620, 300), dot(WHITE, MEDIUM, 440, 220)]],
    ["A rocket", [stroke(WHITE, BROAD, through([300, 470], [420, 300], [470, 210], [380, 270], [260, 430], [300, 470])), stroke(RED, BROAD, through([262, 428], [214, 432], [250, 380])), stroke(RED, BROAD, through([302, 470], [300, 520], [350, 470])), stroke(BLUE, MEDIUM, arc(376, 322, 20, 20, 0, 360, 12)), stroke(ORANGE, BROAD, through([250, 474], [200, 540])), stroke(YELLOW, MEDIUM, through([232, 462], [176, 506]))]],
    ["Balloons", [sticker("balloon", 240, 300, 130, 352), sticker("balloon", 500, 210, 150, 4), sticker("balloon", 760, 320, 124, 8)]],
  ],
  clock: [
    ["Midnight", [stroke(RED, BROAD, through([500, 500], [500, 262])), stroke(COAL, BROAD, through([500, 500], [500, 350])), stroke(RED, MEDIUM, through([470, 296], [500, 250], [530, 296]))]],
    ["One minute to go", [stroke(COAL, BROAD, through([500, 500], [494, 350])), stroke(RED, BROAD, through([500, 500], [470, 250]))]],
    ["A sleepy face", [stroke(COAL, MEDIUM, arc(406, 440, 44, 26, 10, 170, 10)), stroke(COAL, MEDIUM, arc(594, 440, 44, 26, 10, 170, 10)), stroke(COAL, MEDIUM, arc(500, 594, 26, 32, 0, 360, 14)), stroke(BLUE, MEDIUM, through([640, 356], [690, 356], [644, 404], [694, 404])), stroke(BLUE, FINE, through([706, 298], [740, 298], [708, 330], [742, 330]))]],
    ["It rings", both((x) => [stroke(WHITE, MEDIUM, arc(x(300), 110, 60, 60, x(1) > 500 ? -60 : 240, x(1) > 500 ? 20 : 160, 8)), stroke(WHITE, MEDIUM, arc(x(300), 110, 104, 104, x(1) > 500 ? -58 : 238, x(1) > 500 ? 14 : 166, 10))])],
  ],
  list: [
    ["All done", [470, 590, 710, 830].map((y) => stroke(GREEN, MEDIUM, through([244, y - 26], [260, y - 4], [300, y - 62])))],
    ["Sleep, eat, repeat", [[470, "nap"], [590, "eat"], [710, "nap"], [830, "eat"]].map(([y, text]) => says(text, BLUE, 340, y - 66, 62))],
    ["Same as last year", [says("jogging", COAL, 336, 404, 58), stroke(RED, MEDIUM, through([326, 440], [420, 430], [552, 436])), says("same as last year", RED, 332, 532, 46, 357)]],
    ["A doodle", [stroke(BLUE, MEDIUM, [...arc(420, 640, 40, 40, 0, 330, 14), ...arc(500, 640, 40, 40, 180, 510, 14), ...arc(580, 640, 40, 40, 180, 510, 14), ...arc(660, 640, 40, 40, 180, 480, 14)]), stroke(RED, FINE, heart(690, 780, 34)), stroke(YELLOW, MEDIUM, star(410, 790, 44))]],
  ],
  cat: [
    ["A party hat", [stroke(YELLOW, BROAD, through([416, 404], [500, 176], [586, 402])), stroke(YELLOW, BROAD, arc(500, 396, 84, 22, 176, 4)), stroke(BLUE, MEDIUM, through([452, 336], [546, 306])), stroke(BLUE, MEDIUM, through([478, 270], [526, 252])), dot(WHITE, BROAD, 500, 160), dot(WHITE, BROAD, 478, 146), dot(WHITE, BROAD, 522, 144)]],
    ["Glasses", [stroke(WHITE, MEDIUM, arc(394, 604, 72, 66, 0, 360, 24)), stroke(WHITE, MEDIUM, arc(606, 604, 72, 66, 0, 360, 24)), stroke(WHITE, MEDIUM, arc(500, 600, 34, 18, 190, 350, 8)), stroke(WHITE, MEDIUM, through([322, 590], [290, 572])), stroke(WHITE, MEDIUM, through([678, 590], [710, 572]))]],
    ["A crown", [stroke(YELLOW, BROAD, through([404, 420], [388, 290], [450, 356], [500, 262], [550, 356], [612, 290], [596, 420], [404, 420])), dot(RED, BROAD, 388, 276), dot(BLUE, BROAD, 500, 246), dot(RED, BROAD, 612, 276)]],
    ["A fish", [stroke(BLUE, BROAD, [...arc(800, 560, 74, 40, 20, 340, 20)]), stroke(BLUE, BROAD, through([870, 546], [916, 516], [914, 604], [870, 574])), dot(COAL, MEDIUM, 762, 550), stroke(WHITE, FINE, arc(790, 560, 20, 26, -70, 70, 8))]],
  ],
  violet: [
    ["Fireworks", [...firework(YELLOW, 330, 330, 130), ...firework(RED, 680, 280, 110), ...firework(GREEN, 520, 640, 140)]],
    ["Two glasses", [sticker("cheers", 500, 480, 420), ...[[250, 250], [760, 230], [220, 700], [790, 690]].map(([x, y]) => stroke(YELLOW, MEDIUM, star(x, y, 40)))]],
    ["A heart", [stroke(RED, BROAD, heart(500, 460, 200)), stroke(WHITE, MEDIUM, arc(410, 410, 62, 62, 190, 270, 8))]],
    ["Balloons", [sticker("balloon", 330, 420, 200, 350), sticker("balloon", 520, 340, 230, 4), sticker("balloon", 700, 440, 190, 12)]],
  ],

  // Gone south (warm-christmas.ts, warm.ts).
  cactus: [
    ["A star", [stroke(YELLOW, MEDIUM, star(500, 118, 74)), stroke(YELLOW, FINE, through([396, 86], [362, 72])), stroke(YELLOW, FINE, through([604, 86], [638, 72])), stroke(YELLOW, FINE, through([500, 26], [500, 10]))]],
    ["Lights", [stroke(WHITE, FINE, through([452, 300], [548, 350], [452, 410], [548, 470], [452, 530], [548, 590], [452, 760], [548, 820])), stroke(WHITE, FINE, through([246, 500], [328, 560], [246, 620])), stroke(WHITE, FINE, through([674, 420], [756, 480], [674, 540])), ...[[500, 324, RED], [500, 380, YELLOW], [500, 440, BLUE], [500, 500, ORANGE], [500, 560, RED], [500, 790, YELLOW], [286, 530, YELLOW], [286, 590, RED], [716, 450, BLUE], [716, 510, YELLOW]].map(([x, y, ink]) => dot(ink, BROAD, x, y))]],
    ["Santa, sort of", [sticker("santa", 508, 186, 190, 4), sticker("eyes", 500, 330, 116), sticker("moustache", 500, 402, 150)]],
    ["In bloom", [...blossom(500, 206), ...blossom(286, 424), ...blossom(714, 344), ...blossom(540, 660)]],
  ],
  melted: [
    ["A worried face", [dot(COAL, BROAD, 458, 378), dot(COAL, BROAD, 540, 378), stroke(COAL, FINE, through([434, 350], [470, 338])), stroke(COAL, FINE, through([528, 338], [564, 350])), stroke(ORANGE, BROAD, through([496, 402], [536, 410])), stroke(ORANGE, MEDIUM, through([536, 410], [562, 424], [566, 446])), stroke(COAL, MEDIUM, arc(490, 466, 30, 18, 200, 340, 10))]],
    ["On holiday", [sticker("shades", 500, 386, 190, 356), stroke(COAL, MEDIUM, arc(500, 424, 42, 28, 20, 160, 10)), sticker("drink", 790, 660, 130, 6)]],
    ["A parasol", [stroke(WHITE, BROAD, through([706, 900], [640, 270])), ...[[206, 116, RED], [174, 95, WHITE], [140, 76, RED], [104, 55, WHITE], [64, 34, RED], [24, 14, WHITE]].map(([rx, ry, ink]) => stroke(ink, BROAD, arc(626, 262, rx, ry, 178, 362, 22))), stroke(RED, BROAD, through([420, 264], [832, 264]))]],
    ["A rubber ring", [stroke(YELLOW, BROAD, arc(500, 640, 158, 46, 0, 360, 34)), stroke(YELLOW, BROAD, arc(500, 652, 152, 42, 0, 360, 34)), ...[30, 72, 114, 156].map((a) => { const t = (a * Math.PI) / 180, x = 500 + 156 * Math.cos(t), y = 646 + 44 * Math.sin(t); return stroke(RED, BROAD, through([x - 4, y - 14], [x + 4, y + 14])); })]],
  ],
  lei: [
    ["Antlers", antlers],
    ["Palm antlers", both((x) => [stroke(ORANGE, BROAD, through([x(60), 420], [x(84), 350], [x(120), 282])), ...[[24, 262, 60, 236], [44, 176, 82, 208], [140, 150, 136, 206], [214, 196, 176, 214], [230, 292, 192, 252]].map(([a, b, c, d]) => stroke(GREEN, BROAD, through([x(120), 280], [x(c), d], [x(a), b])))])],
    ["Sunglasses", [sticker("shades", 500, 612, 320)]],
    ["A cold drink", [sticker("drink", 838, 772, 220, 8), sticker("sun", 500, 200, 210)]],
  ],
  boots: [
    ["Full to the top", [sticker("cane", 142, 326, 84, 350), sticker("gift", 214, 330, 98, 8), sticker("star", 416, 322, 108, 352), sticker("cane", 496, 320, 82, 14), sticker("gift", 696, 330, 102, 354), sticker("heart", 776, 330, 92, 10)]],
    ["Mom, Dad, me", [says("Mom", COAL, 116, 352, 64, 1), says("Dad", COAL, 400, 354, 64), says("Me!", RED, 690, 352, 64, 359)]],
    ["Spurs", [[84, 818], [364, 818], [644, 810]].flatMap(([x, y]) => [stroke(YELLOW, MEDIUM, star(x, y, 40)), stroke(YELLOW, MEDIUM, through([x + 34, y], [x + 70, y - 4]))])],
    ["Hats off", [sticker("cowboy", 146, 60, 190, 352), sticker("santa", 868, 54, 160, 6)]],
  ],
  sand: [
    ["A sandman", [stroke(ORANGE, BROAD, arc(420, 864, 118, 84, 0, 360, 28)), stroke(ORANGE, BROAD, arc(420, 716, 84, 68, 0, 360, 24)), stroke(ORANGE, MEDIUM, arc(420, 586, 68, 62, 0, 360, 22)), dot(COAL, MEDIUM, 398, 584), dot(COAL, MEDIUM, 442, 584), stroke(RED, MEDIUM, through([420, 600], [452, 606])), stroke(COAL, FINE, arc(418, 612, 26, 16, 20, 160, 8)), stroke(COAL, MEDIUM, through([336, 700], [262, 640])), stroke(COAL, MEDIUM, through([504, 700], [582, 646])), sticker("cowboy", 420, 512, 200, 356)]],
    ["A sand angel", [...angel(ORANGE, 460), sticker("shades", 460, 636, 74)]],
    ["A castle", [stroke(ORANGE, BROAD, through([300, 890], [300, 700], [350, 700], [350, 740], [410, 740], [410, 700], [470, 700], [470, 740], [530, 740], [530, 700], [580, 700], [580, 890], [300, 890])), stroke(COAL, MEDIUM, [...through([406, 886], [406, 830]), ...arc(440, 830, 34, 38, 180, 360, 10), ...through([474, 830], [474, 886])]), stroke(COAL, FINE, through([440, 736], [440, 600])), stroke(RED, MEDIUM, through([446, 604], [524, 630], [446, 658], [450, 618], [496, 630], [454, 642])), stroke(BLUE, MEDIUM, [...arc(440, 910, 190, 26, 170, 10, 20)])]],
    ["Santa was here", Array.from({ length: 11 }, (_, i) => { const x = 232 + i * 25 + 34 * Math.sin(i / 2.2), y = 948 - i * 32; return stroke(COAL, MEDIUM, through([x + (i % 2 ? 18 : -18), y], [x + (i % 2 ? 24 : -12), y - 22])); })],
  ],
  neon: [
    ["A 7", [stroke(YELLOW, BROAD, through([708, 606], [826, 598], [788, 700], [756, 810])), stroke(YELLOW, BROAD, through([738, 712], [814, 704]))]],
    ["A question mark", [stroke(YELLOW, BROAD, [...arc(765, 648, 50, 50, 200, 400, 14), ...through([803, 680], [768, 722], [766, 752])]), dot(YELLOW, BROAD, 766, 806)]],
    ["Two sixes", [...die(250, 250, 74, [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]]), ...die(450, 316, 62, [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]])]],
    ["Fireworks", [...firework(YELLOW, 230, 230, 116), ...firework(GREEN, 540, 200, 104), ...firework(RED, 830, 260, 96)]],
  ],
  miami: [
    ["Fireworks", [...firework(YELLOW, 500, 280, 160), ...firework(WHITE, 200, 300, 110), ...firework(GREEN, 800, 230, 118)]],
    ["Balloons", [sticker("balloon", 240, 320, 130, 352), sticker("balloon", 500, 230, 150, 4), sticker("balloon", 760, 330, 124, 8)]],
    ["A plane", [stroke(WHITE, BROAD, through([108, 288], [256, 284])), stroke(WHITE, BROAD, through([112, 274], [170, 266])), stroke(WHITE, MEDIUM, through([250, 280], [276, 230], [284, 282])), stroke(RED, BROAD, through([168, 294], [216, 330])), stroke(WHITE, FINE, through([80, 250], [80, 320])),stroke(WHITE, FINE, through([284, 282], [350, 290])), box(WHITE, MEDIUM, 350, 236, 530, 104), says("Turn it down!", YELLOW, 392, 258, 66)]],
    ["A guest", [sticker("crab", 756, 584, 150), sticker("party", 754, 506, 66, 8), sticker("cheers", 556, 470, 130, 350)]],
  ],
  never: [
    ["Midnight", [stroke(RED, BROAD, through([500, 500], [500, 262])), stroke(COAL, BROAD, through([500, 500], [500, 350])), stroke(RED, MEDIUM, through([470, 296], [500, 250], [530, 296]))]],
    ["Two more minutes", [stroke(COAL, BROAD, through([500, 500], [492, 350])), stroke(RED, BROAD, through([500, 500], [450, 254]))]],
    ["Siesta", [stroke(COAL, MEDIUM, arc(406, 440, 44, 26, 10, 170, 10)), stroke(COAL, MEDIUM, arc(594, 440, 44, 26, 10, 170, 10)), stroke(COAL, MEDIUM, arc(500, 594, 26, 32, 0, 360, 14)), stroke(BLUE, MEDIUM, through([640, 356], [690, 356], [644, 404], [694, 404])), stroke(BLUE, FINE, through([706, 298], [740, 298], [708, 330], [742, 330]))]],
    ["Party cactuses", [sticker("cowboy", 84, 672, 170, 354), sticker("party", 930, 694, 96, 6), sticker("eyes", 82, 750, 62), sticker("eyes", 930, 792, 62)]],
  ],
  towel: [
    ["All done", [470, 590, 710, 830].map((y) => stroke(GREEN, MEDIUM, through([244, y - 26], [260, y - 4], [300, y - 62])))],
    ["Swim, nap, repeat", [[470, "swim"], [590, "nap"], [710, "snack"], [830, "nap"]].map(([y, text]) => says(text, BLUE, 340, y - 66, 62))],
    ["Same as last year", [says("find other shoe", COAL, 336, 412, 48), stroke(RED, FINE, through([326, 446], [480, 436], [716, 442])), says("buy new shoes", RED, 332, 530, 50, 358)]],
    ["Company", [sticker("crab", 660, 772, 200, 6), sticker("drink", 430, 744, 170, 354)]],
  ],
  rodeo: [
    ["A cowboy hat", [sticker("cowboy", 500, 356, 470, 358)]],
    ["Sunglasses", [sticker("shades", 500, 610, 350)]],
    ["The sheriff", [stroke(YELLOW, BROAD, star(500, 892, 74)), ...[0, 1, 2, 3, 4].map((i) => { const a = ((i * 72 - 90) * Math.PI) / 180; return dot(YELLOW, BROAD, 500 + 78 * Math.cos(a), 892 + 78 * Math.sin(a)); })]],
    ["A moustache", [sticker("moustache", 500, 732, 260)]],
  ],
};

/** @typedef {{ name: string, things: readonly import("./link.js").Thing[] }} Ready */
/** @type {Readonly<Record<string, readonly Ready[]>>} */
export const READY = Object.fromEntries(Object.entries(draws).map(([card, all]) => [card, all.map(([name, things]) => ({ name, things }))]));
