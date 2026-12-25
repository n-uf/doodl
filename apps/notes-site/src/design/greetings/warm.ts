// The New Year cards, gone south (src/data/greetings.ts), and what the pictures of the south are made of. Links that were
// sent show them again, so what is drawn on has to stay where it is (christmas.ts says more).
import { arrow, dashes, disc, land, paper, type Picture, put, says, sheet, sky, spikes, stars } from "./paper.ts";

/** The hints' ink on a bright sky. */
const DARK = "#7a2418";
/** A sun of cut paper with its rays, around 0 0. */
export const sun = (r: number, color = "#fff3b8", ray = "#ffe07a"): string => `<path d="${spikes(18, r * 1.24, r * 1.52)}" fill="${ray}"/>${paper(disc(0, 0, r), color, 0.6)}`;
/** A palm, its foot at 0 0, about 300 high, that leans a little. */
const palm = (trunk = "#8a5230", leaf = "#1f8a63"): string =>
  `<path d="M-12 0C-8 -110 6 -190 40 -262L58 -254C30 -180 18 -100 20 0Z" fill="${trunk}"/><path d="M-9 -40L18 -44M-6 -84L19 -90M0 -128L24 -136M10 -172L33 -182M24 -214L46 -226" stroke="#6b3c1f" stroke-width="5" stroke-opacity=".6"/>` +
  ["M50 -262C0 -330 -80 -330 -130 -270C-90 -286 -70 -270 -62 -250C-40 -284 0 -280 50 -262Z", "M50 -262C20 -350 -30 -390 -90 -372C-50 -356 -50 -336 -36 -326C-10 -330 20 -310 50 -262Z", "M50 -262C60 -350 120 -392 176 -366C140 -356 138 -334 122 -326C98 -330 70 -310 50 -262Z", "M50 -262C110 -326 186 -318 226 -252C190 -270 170 -258 160 -238C134 -274 96 -276 50 -262Z", "M50 -262C100 -262 140 -224 146 -160C126 -192 108 -190 98 -176C94 -214 74 -240 50 -262Z", "M50 -262C6 -262 -40 -226 -44 -162C-26 -194 -8 -192 2 -178C6 -216 26 -240 50 -262Z"].map((d, i) => `<path d="${d}" fill="${i % 2 ? leaf : "#2fa173"}"/>`).join("");
export const wave = (y: number, color: string): string => `<path d="M-40 ${y}C60 ${y - 26} 140 ${y + 24} 250 ${y}S440 ${y - 24} 550 ${y}S740 ${y + 24} 850 ${y}S980 ${y - 18} 1040 ${y}V1400H-40Z" fill="${color}"/>`;
const BULBS = ["#ff4b55", "#ffd23f", "#4fd18b", "#6ea8ff"];
export const bulb = (x: number, y: number, i: number, r = 9) => `<circle cx="${x}" cy="${y}" r="${r * 1.9}" fill="${BULBS[i % 4]}" fill-opacity=".28"/><circle cx="${x}" cy="${y}" r="${r}" fill="${BULBS[i % 4]}"/>`;
/** A palm as they stand there in December: with lights wound around it. */
export const litPalm = (trunk?: string, leaf?: string) => {
  const turns = [[4, -30], [5, -66], [8, -102], [14, -138], [22, -174], [33, -210]] as const;
  return palm(trunk, leaf) + `<path d="${turns.map(([x, y]) => `M${x - 19} ${y + 9}Q${x} ${y + 8} ${x + 19} ${y - 9}`).join("")}" stroke="#14351f" stroke-width="4" fill="none"/>` + turns.map(([x, y], i) => bulb(x - 9, y + 7, i, 6.5) + bulb(x + 12, y - 4, i + 2, 6.5)).join("");
};
/** A string of lights that hangs from one place to another. */
export function garland(x0: number, y0: number, x1: number, y1: number, sag: number, count: number): string {
  const at = (t: number) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + 4 * sag * t * (1 - t)] as const;
  return `<path d="M${Array.from({ length: 25 }, (_, i) => at(i / 24).map((n) => n.toFixed(1)).join(" ")).join("L")}" fill="none" stroke="#1d2340" stroke-width="5"/>` + Array.from({ length: count }, (_, i) => { const [x, y] = at((i + 0.5) / count); return bulb(Math.round(x), Math.round(y + 10), i); }).join("");
}

/* ---------- New Year ---------- */
const TWO = "M-37 -112C-36 -150 38 -156 38 -112C38 -78 -37 -50 -38 -20H42", ZERO = "M0 -140C-30 -140 -39 -108 -39 -79S-30 -18 0 -18 39 -50 39 -79 30 -140 0 -140Z";
/** A figure of neon: a glow, the tube, and the light in it. */
const tube = (d: string, x: number, color: string, glow: string) => `<g transform="translate(${x} 0)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="${glow}" stroke-width="34" stroke-opacity=".22"/><path d="${d}" stroke="${glow}" stroke-width="24" stroke-opacity=".35"/><path d="${d}" stroke="${color}" stroke-width="14"/><path d="${d}" stroke="#fff" stroke-width="5" stroke-opacity=".9"/></g>`;
const bulbs = Array.from({ length: 34 }, (_, i) => { const [x, y] = i < 14 ? [70 + i * 66, 520] : i < 28 ? [70 + (i - 14) * 66, 868] : i < 31 ? [70, 607 + (i - 28) * 87] : [928, 607 + (i - 31) * 87]; return `<circle cx="${x}" cy="${y}" r="9" fill="${i % 2 ? "#ffd23f" : "#fff6cf"}"/>`; }).join("");
const neon: Picture = {
  scene: [
    sky(["#1c0f3a", "#2b154f", "#421c63", "#652674", "#8f3480"], 500, 760), stars([[90, 90, 0.9], [240, 180, 0.6], [400, 80, 0.7], [600, 150, 0.6], [780, 70, 0.8], [920, 190, 0.6], [140, 330, 0.6], [936, 330, 0.6]]),
    paper("M-40 700L120 600H260L340 690H700L780 620H900L1040 700V1400H-40Z", "#3a1a4d", 0.6), `<path d="M250 860V1040M750 860V1040" stroke="#140a26" stroke-width="26"/>`, paper(sheet(40, 490, 920, 408, 34), "#241042", 1.2), bulbs, put(470, 828, 1.6, tube(TWO, -176, "#ff5f8f", "#ff2f6f") + tube(ZERO, -56, "#5be0e6", "#18c0cf") + tube(TWO, 64, "#ff5f8f", "#ff2f6f")), land(2, "#c7653f", 70),
  ].join(""),
  hint: dashes(sheet(676, 562, 178, 274, 40)) + says(690, 424, "Place your bets") + arrow([740, 450], [780, 486], [768, 542]),
};

const tower = (x: number, w: number, h: number, color: string, seed: number, lit = "#fff0b8"): string => { const cols = Math.floor((w - 20) / 32), rows = Math.floor((h - 40) / 44), side = (w - cols * 32 + 12) / 2; return `${paper(`M${x} 1020V${1000 - h + 26}A26 26 0 0 1 ${x + 26} ${1000 - h}H${x + w - 26}A26 26 0 0 1 ${x + w} ${1000 - h + 26}V1020Z`, color)}${Array.from({ length: cols * rows }, (_, i) => `<path d="M${x + side + (i % cols) * 32} ${1000 - h + 34 + Math.floor(i / cols) * 44}h20v20h-20Z" fill="${(i * 7 + seed * 5) % 11 < 4 ? lit : "#fff"}" fill-opacity="${(i * 7 + seed * 5) % 11 < 4 ? 1 : 0.22}"/>`).join("")}`; };
const miami: Picture = {
  scene: [
    sky(["#5b2a86", "#8a3492", "#c44492", "#ee6a86", "#ff9a76"], 500, 960), stars([[80, 80, 0.7], [310, 130, 0.5], [900, 110, 0.7], [700, 220, 0.4]]), tower(-20, 170, 270, "#d86aa8", 1), tower(200, 130, 360, "#ff8fa3", 4), tower(420, 170, 300, "#f7b267", 2), tower(690, 130, 390, "#66c7c4", 6), tower(870, 160, 280, "#d86aa8", 3), tower(90, 150, 190, "#66c7c4", 5), tower(310, 160, 230, "#f4d6cc", 8, "#ffb347"), tower(560, 170, 200, "#ff8fa3", 7), tower(780, 150, 210, "#f7b267", 9),
    `<path d="M-40 960H1040V1100H-40Z" fill="#2a1540"/>`, put(80, 980, 1.25, palm("#2a1540", "#2a1540").replaceAll("#2fa173", "#3a1d55")), put(480, 984, 0.95, palm("#2a1540", "#2a1540").replaceAll("#2fa173", "#3a1d55")), put(900, 980, 1.35, palm("#2a1540", "#2a1540").replaceAll("#2fa173", "#3a1d55")),
  ].join(""),
  hint: dashes("M500 250V170M500 330V410M420 290H340M580 290H660M444 234L388 178M556 234L612 178M444 346L388 402M556 346L612 402") + says(500, 90, "Too quiet for Miami"),
};

const spot = (angle: number, r: number) => [500 + r * Math.sin((angle * Math.PI) / 180), 500 - r * Math.cos((angle * Math.PI) / 180)].map((n) => n.toFixed(1)).join(" ");
const never: Picture = {
  scene: [
    sky(["#e0603f", "#e8734a", "#f08858", "#f69f6a", "#fbb880"], 500, 500), paper("M-40 700L80 560H190L250 660H760L830 540H950L1040 640V1400H-40Z", "#b8452f", 0.6), land(1, "#d9774a", 60), `<g fill="none" stroke="#1f7a58" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"><path d="M80 960V700M80 860H26V790M80 820H136V750"/><path d="M930 980V740M930 890H880V830M930 850H982V780"/></g>`, [[72, 716], [90, 760], [72, 800], [90, 846], [26, 806], [136, 764], [922, 756], [938, 800], [922, 844], [938, 900], [880, 844], [982, 794]].map(([x = 0, y = 0], i) => bulb(x, y, i, 6)).join(""),
    paper("M230 812L170 930 214 950 290 850Z", "#7a4526") + paper("M770 812L830 930 786 950 710 850Z", "#7a4526"), paper(disc(500, 500, 404), "#2c9aa0", 1.4), paper(disc(500, 500, 344), "#fff6e0", 0.4), `<g stroke="#7a2a1c" stroke-linecap="round">${Array.from({ length: 60 }, (_, i) => i).filter((i) => i % 15).map((i) => `<path d="M${spot(i * 6, i % 5 ? 318 : 296)}L${spot(i * 6, 326)}" stroke-width="${i % 5 ? 5 : 13}"/>`).join("")}</g>`,
    `<g class="hand" fill="#7a2a1c" text-anchor="middle" font-size="92"><text x="500" y="262">12</text><text x="768" y="532">3</text><text x="500" y="806">6</text><text x="232" y="532">9</text></g>`, paper(disc(500, 500, 22), "#ffc93c", 0.4),
  ].join(""),
  hint: dashes("M500 462V296M474 326L500 292 526 326", "#c26a4a") + says(500, 606, "We never change", "middle", "#b04a2c") + says(500, 658, "our clocks", "middle", "#b04a2c"),
};

const LINES = [470, 590, 710, 830];
const towel: Picture = {
  scene: [
    `<rect width="1000" height="1000" fill="#f7d694"/>`, `<path d="M-20 120C200 90 380 160 620 120S900 100 1020 124M-20 940C240 906 420 980 660 940S920 922 1020 940" fill="none" stroke="#eec27a" stroke-width="10" stroke-linecap="round"/>`, `<g transform="rotate(-7 500 500)">${paper(sheet(60, -60, 880, 1120, 10), "#1f9aa6", 0.8)}<path d="M60 60H940M60 190H940M60 810H940M60 940H940" stroke="#fffaf0" stroke-width="44"/></g>`,
    paper(sheet(150, 84, 700, 880, 40), "#8a4c2a", 1.4), paper(sheet(190, 150, 620, 780, 10), "#fffaf0", 0.6), `<g stroke="#b9c3ea" stroke-width="5" stroke-linecap="round">${LINES.map((y) => `<path d="M318 ${y}H758"/>`).join("")}</g>`, `<g fill="none" stroke="#23264d" stroke-width="7" stroke-linejoin="round">${LINES.map((y) => `<path d="${sheet(238, y - 44, 48, 48, 8)}"/>`).join("")}</g>`,
    `<text class="hand" x="500" y="330" text-anchor="middle" font-size="72" fill="#23264d">Next year I will</text>`, paper("M400 176V110C400 96 410 88 424 88H452C452 60 474 40 500 40S548 60 548 88H576C590 88 600 96 600 110V176Z", "#ff8a6b") + `<circle cx="500" cy="88" r="17" fill="#8a4c2a"/>`,
  ].join(""),
  hint: says(538, 450, "surf? again?", "middle", "#8b93b8"),
};

const rodeo: Picture = {
  scene: [
    sky(["#e8843c", "#ee954a", "#f3a65a", "#f8b86d", "#fccb84"], 500, 600), put(170, 200, 0.55, sun(110, "#fff3c2", "#ffdf8a")), paper("M-40 720C160 690 420 742 640 714S900 696 1040 722V1400H-40Z", "#c9653a", 0.5), `<path d="M-40 800H1040M-40 890H1040M110 740V1000M890 740V1000" stroke="#6b3420" stroke-width="22" stroke-linecap="round"/>`, garland(-60, 806, 110, 790, 34, 3), garland(110, 790, 330, 800, 36, 4), garland(690, 800, 890, 790, 36, 4), garland(890, 790, 1060, 806, 34, 3),
    paper("M700 960C800 940 860 860 840 760C832 716 880 700 896 742C930 860 850 1010 700 1030Z", "#231d38"), paper("M262 1040C256 880 340 780 500 780S744 880 738 1040Z", "#2e2748"),
    paper("M284 650C264 560 270 450 296 356C302 336 322 334 336 346L424 428C474 412 526 412 576 428L664 346C678 334 698 336 704 356C730 450 736 560 716 650C696 760 606 812 500 812S304 760 284 650Z", "#3a3159"), `<path d="M314 402L320 470 372 436ZM686 402L680 470 628 436Z" fill="#ee87ae"/>`,
    `<g fill="#ffe27a"><path d="M338 590A56 56 0 0 0 450 590Z"/><path d="M550 590A56 56 0 0 0 662 590Z"/></g><g fill="#1a1530"><path d="M380 590A15 44 0 0 0 410 590Z"/><path d="M590 590A15 44 0 0 0 620 590Z"/></g><path d="M330 590H458M542 590H670" stroke="#1a1530" stroke-width="12" stroke-linecap="round"/>`,
    `<path d="M500 700L474 674H526Z" fill="#ee87ae" stroke="#ee87ae" stroke-width="8" stroke-linejoin="round"/><path d="M500 704V728M456 744Q480 728 500 728T544 744" fill="none" stroke="#1a1530" stroke-width="8" stroke-linecap="round"/><path d="M392 690L250 668M392 712L252 726M608 690L750 668M608 712L748 726" stroke="#fff" stroke-opacity=".75" stroke-width="5" stroke-linecap="round"/>`,
    paper("M326 806C440 852 560 852 674 806L632 880 500 1000 368 880Z", "#d9353f", 0.7), `<g fill="#fffaf0">${[[400, 860], [450, 890], [500, 868], [550, 890], [600, 860], [500, 930]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="10"/>`).join("")}</g>`,
  ].join(""),
  hint: dashes("M250 388C330 420 420 396 440 388C440 300 452 236 480 232C492 230 494 244 500 244S508 230 520 232C548 236 560 300 560 388C580 396 670 420 750 388", DARK) + says(500, 106, "No hat, no rodeo", "middle", DARK),
};

export const warmNewYear: Readonly<Record<string, Picture>> = { neon, miami, never, towel, rodeo };
