// The New Year cards' pictures, by the ids in src/data/greetings.ts. Links that were sent show them again, so what is
// drawn on has to stay where it is: a change of a picture moves nothing. No picture names a year: the visitor does.
import { arrow, dashes, disc, house, land, paper, type Picture, plain, put, says, sheet, sky, stars } from "./paper.ts";

const TWO = "M-37 -112C-36 -150 38 -156 38 -112C38 -78 -37 -50 -38 -20H42";
const ZERO = "M0 -140C-30 -140 -39 -108 -39 -79S-30 -18 0 -18 39 -50 39 -79 30 -140 0 -140Z";
/** A figure of thick cut paper: a wide line and its shadow. */
const figure = (d: string, x: number, color: string) =>
  `<g transform="translate(${x} 0)" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="35">${[[2, 3, 0.16], [5, 7, 0.12], [8, 12, 0.08]].map(([dx, dy, o]) => `<path stroke="#0a0634" transform="translate(${dx} ${dy})" d="${d}" stroke-opacity="${o}"/>`).join("")}<path d="${d}" stroke="${color}"/></g>`;

const year: Picture = {
  scene: [
    sky(["#22104f", "#2e1562", "#421c78", "#5f2689", "#853393", "#b04a93"], 470, 640),
    stars([[90, 90, 0.9], [240, 180, 0.6], [400, 80, 0.7], [600, 150, 0.6], [780, 70, 0.8], [920, 190, 0.6], [140, 330, 0.6], [936, 310, 0.6], [520, 290, 0.5]]),
    land(0, "#6d3aa0", 40), put(934, 666, 1.8, house("#c7432f", "#ffe9c9")),
    land(1, "#4f2a86", 60), put(460, 838, 1.78, figure(TWO, -180, "#fff0d2") + figure(ZERO, -60, "#ffd98a") + figure(TWO, 60, "#fff0d2")), land(2, "#331a63", 0),
  ].join(""),
  hint: dashes(sheet(698, 562, 172, 274, 40)) + says(690, 424, "Something is missing") + arrow([760, 450], [798, 486], [786, 542]),
};

/** A block of a town: its left side, width and height, and which of its windows have light. */
function block(x: number, w: number, h: number, color: string, seed: number, dark: string): string {
  const cols = Math.floor((w - 24) / 34), rows = Math.floor((h - 40) / 46), side = (w - cols * 34 + 14) / 2;
  const panes = Array.from({ length: cols * rows }, (_, i) => `<path d="M${x + side + (i % cols) * 34} ${1000 - h + 30 + Math.floor(i / cols) * 46}h20v26h-20Z" fill="${(i * 7 + seed * 5) % 11 < 4 ? "#ffd86b" : dark}"/>`).join("");
  return `${paper(`M${x} 1020V${1000 - h}H${x + w}V1020Z`, color)}${panes}`;
}
const night: Picture = {
  scene: [
    sky(["#0f1240", "#141750", "#1b1f63", "#252a78", "#333a90"], 500, 960),
    stars([[80, 80, 0.7], [310, 150, 0.5],[900, 110, 0.7], [700, 220, 0.4], [150, 300, 0.4], [860, 380, 0.5], [420, 330, 0.4]]),
    block(-20, 150, 300, "#3b3f94", 1, "#4a4fa8"), block(180, 130, 380, "#3b3f94", 4, "#4a4fa8"), block(440, 170, 330, "#3b3f94", 2, "#4a4fa8"), block(700, 120, 410, "#3b3f94", 6, "#4a4fa8"), block(880, 150, 290, "#3b3f94", 3, "#4a4fa8"),
    paper("M740 592L760 540 780 592Z", "#d9353f"), paper("M160 700L245 622 330 700Z", "#2b2e78", 0.5),
    block(80, 170, 220, "#262a6b", 5, "#343985"), block(300, 180, 270, "#262a6b", 8, "#343985"), block(560, 160, 210, "#262a6b", 7, "#343985"), block(780, 170, 240, "#262a6b", 9, "#343985"),
    paper("M66 784L165 700 264 784Z", "#c7432f", 0.6), paper("M548 794L640 716 732 794Z", "#8a4fd0", 0.6), land(2, "#171a4c", 60),
  ].join(""),
  hint: dashes("M500 250V170M500 330V410M420 290H340M580 290H660M444 234L388 178M556 234L612 178M444 346L388 402M556 346L612 402") + says(500, 90, "It is very quiet up here"),
};

const spot = (angle: number, r: number) => [500 + r * Math.sin((angle * Math.PI) / 180), 500 - r * Math.cos((angle * Math.PI) / 180)].map((n) => n.toFixed(1)).join(" ");
const clock: Picture = {
  scene: [
    sky(["#0d4a4e", "#115a5e", "#176c70", "#1f8083", "#2b9697"], 500, 500),
    paper(disc(270, 150, 84), "#e8a21f") + paper(disc(730, 150, 84), "#e8a21f") + paper("M476 96V26H524V96Z", "#b9770f", 0.6) + paper(sheet(440, 8, 120, 34, 17), "#e8a21f", 0.6),
    paper("M230 812L170 930 214 950 290 850Z", "#b9770f") + paper("M770 812L830 930 786 950 710 850Z", "#b9770f"),
    paper(disc(500, 500, 404), "#f2b632", 1.4), paper(disc(500, 500, 344), "#fff6e0", 0.4),
    `<g stroke="#2a1458" stroke-linecap="round">${Array.from({ length: 60 }, (_, i) => i).filter((i) => i % 15).map((i) => `<path d="M${spot(i * 6, i % 5 ? 318 : 296)}L${spot(i * 6, 326)}" stroke-width="${i % 5 ? 5 : 13}"/>`).join("")}</g>`,
    `<g class="hand" fill="#2a1458" text-anchor="middle" font-size="92"><text x="500" y="262">12</text><text x="768" y="532">3</text><text x="500" y="806">6</text><text x="232" y="532">9</text></g>`,
    paper(disc(500, 500, 22), "#d9353f", 0.4),
  ].join(""),
  hint: dashes("M500 462V296M474 326L500 292 526 326", "#8a6fc0") + says(500, 612, "Is it midnight yet?", "middle", "#6b4bab"),
};

const LINES = [470, 590, 710, 830];
const list: Picture = {
  scene: [
    `<rect width="1000" height="1000" fill="#e4573d"/>`, `<path d="M-20 260L260 -20M-20 520L520 -20M-20 780L780 -20M-20 1040L1040 -20M220 1040L1040 220M480 1040L1040 480M740 1040L1040 740" stroke="#ea6a4e" stroke-width="58"/>`,
    paper(sheet(150, 84, 700, 880, 40), "#8a4c2a", 1.4), paper(sheet(190, 150, 620, 780, 10), "#fffaf0", 0.6),
    `<g stroke="#b9c3ea" stroke-width="5" stroke-linecap="round">${LINES.map((y) => `<path d="M318 ${y}H758"/>`).join("")}</g>`, `<g fill="none" stroke="#23264d" stroke-width="7" stroke-linejoin="round">${LINES.map((y) => `<path d="${sheet(238, y - 44, 48, 48, 8)}"/>`).join("")}</g>`,
    `<text class="hand" x="500" y="330" text-anchor="middle" font-size="72" fill="#23264d">Next year I will</text>`,
    paper("M400 176V110C400 96 410 88 424 88H452C452 60 474 40 500 40S548 60 548 88H576C590 88 600 96 600 110V176Z", "#c3c9d6") + `<circle cx="500" cy="88" r="17" fill="#8a4c2a"/>`,
  ].join(""),
  hint: says(538, 456, "learn to draw?", "middle", "#8b93b8"),
};

const cat: Picture = {
  scene: [
    sky(["#c23b6e", "#cd4a7b", "#d95c8a", "#e4709b", "#ee87ae"], 500, 600),
    `<g fill="#fff" fill-opacity=".5">${[[90, 120], [230, 300], [110, 520], [880, 160], [930, 420], [780, 300], [850, 700], [150, 780]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 2 ? 9 : 13}"/>`).join("")}</g>`,
    paper("M700 960C800 940 860 860 840 760C832 716 880 700 896 742C930 860 850 1010 700 1030Z", "#231d38"),
    paper("M262 1040C256 880 340 780 500 780S744 880 738 1040Z", "#2e2748"),
    paper("M284 650C264 560 270 450 296 356C302 336 322 334 336 346L424 428C474 412 526 412 576 428L664 346C678 334 698 336 704 356C730 450 736 560 716 650C696 760 606 812 500 812S304 760 284 650Z", "#3a3159"),
    `<path d="M314 402L320 470 372 436ZM686 402L680 470 628 436Z" fill="#ee87ae"/>`,
    `<g fill="#ffe27a"><path d="M338 590A56 56 0 0 0 450 590Z"/><path d="M550 590A56 56 0 0 0 662 590Z"/></g><g fill="#1a1530"><path d="M380 590A15 44 0 0 0 410 590Z"/><path d="M590 590A15 44 0 0 0 620 590Z"/></g><path d="M330 590H458M542 590H670" stroke="#1a1530" stroke-width="12" stroke-linecap="round"/>`,
    `<path d="M500 700L474 674H526Z" fill="#ee87ae" stroke="#ee87ae" stroke-width="8" stroke-linejoin="round"/><path d="M500 704V728M456 744Q480 728 500 728T544 744" fill="none" stroke="#1a1530" stroke-width="8" stroke-linecap="round"/>`,
    `<path d="M392 690L250 668M392 712L252 726M608 690L750 668M608 712L748 726" stroke="#fff" stroke-opacity=".75" stroke-width="5" stroke-linecap="round"/>`,
    paper("M340 806C440 852 560 852 660 806L672 846C566 896 434 896 328 846Z", "#d9353f", 0.7), paper(disc(500, 884, 30), "#f2b632", 0.7), `<path d="M476 884H524M500 890V906" stroke="#8a5a00" stroke-width="7" stroke-linecap="round"/>`,
  ].join(""),
  hint: dashes("M412 400L500 170 588 400C530 424 470 424 412 400") + says(500, 106, "No hat, no party"),
};

const BITS: [number, number, number, string][] = [[96, 110, 20, "#ffd23f"], [170, 86, -30, "#ff9ed2"], [122, 190, 60, "#8fb4ff"], [230, 130, 10, "#3ddc84"], [900, 104, 40, "#ff8a3d"], [830, 88, -20, "#ffd23f"], [884, 186, 75, "#ff9ed2"], [776, 132, 15, "#8fb4ff"], [104, 896, -40, "#3ddc84"], [180, 914, 25, "#ffd23f"], [116, 812, 80, "#ff8a3d"], [896, 890, 12, "#ff9ed2"], [822, 912, -55, "#3ddc84"], [890, 806, 35, "#ffd23f"]];
const violet: Picture = {
  scene: plain("#3b1f78", "#8f6fd6", BITS.map(([x, y, turn, color], i) => put(x, y, 1, i % 3 ? `<path d="M-15-7H15V7H-15Z" fill="${color}"/>` : `<circle r="11" fill="${color}"/>`, turn)).join("")),
  hint: says(500, 510, "All yours"),
};

export const newYear: Readonly<Record<string, Picture>> = { year, sky: night, clock, list, cat, violet };
