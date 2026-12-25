// The Christmas cards' pictures, by the ids in src/data/greetings.ts. Links that were sent show them again, so what is
// drawn on has to stay where it is: a change of a picture moves nothing.
import { allYours, arrow,dashes, disc, house, land, paper, type Picture, plain, put, says, sheet, sky, spruce, stars } from "./paper.ts";

const tier = (top: number, foot: number, half: number) => `M0 ${top}C${half * 0.2} ${top + (foot - top) * 0.45} ${half * 0.55} ${foot - 18} ${half} ${foot}Q${half * 0.5} ${foot + 15} 0 ${foot + 9}Q${-half * 0.5} ${foot + 15} ${-half} ${foot}C${-half * 0.55} ${foot - 18} ${-half * 0.2} ${top + (foot - top) * 0.45} 0 ${top}Z`;
const bigTree = `<path d="M-11-24h22V14h-22Z" fill="#6e3d22"/>${paper(tier(-168, -20, 112), "#11604f", 0.5)}${paper(tier(-212, -74, 90), "#19765a", 0.5)}${paper(tier(-248, -128, 67), "#228b65", 0.5)}${paper(tier(-276, -180, 44), "#2fa173", 0.5)}`;

const tree: Picture = {
  scene: [
    sky(["#171b60", "#1d2370", "#252d82", "#303a96", "#3f4bac"], 500, 420),
    stars([[96, 120, 0.9], [240, 210, 0.6], [180, 400, 0.7], [820, 90, 0.8], [940, 190, 0.6], [330, 80, 0.6], [690, 200, 0.5], [60, 540, 0.6], [930, 470, 0.8]]),
    land(0, "#8f9ae6"), put(120, 690, 1.9, spruce("#22456f")), put(210, 712, 2.6, spruce("#1b3a63")), put(900, 690, 2.4, spruce("#1b3a63")), put(800, 676, 1.6, spruce("#22456f")),
    land(1, "#c3ccf8"), put(500, 912, 2.7, bigTree), land(2, "#f4f6ff", 14),
  ].join(""),
  hint: dashes("M500 44L522 96 578 100 535 136 549 190 500 160 451 190 465 136 422 100 478 96Z") + says(800, 300, "Decorate me") + arrow([780, 330], [764, 410], [664, 432]),
};

export const ball = (y: number, r: number) => `${paper(disc(0, y, r), "#d5dff8")}<circle cx="${-r * 0.07}" cy="${y - r * 0.07}" r="${r * 0.92}" fill="#fff"/>`;
const snowman: Picture = {
  scene: [
    sky(["#0b3d4d", "#0f4c5e", "#145d70", "#1b7083", "#268496"], 500, 380),
    stars([[110, 110, 0.8], [260, 260, 0.6], [800, 120, 0.7], [900, 330, 0.8], [140, 440, 0.5], [660, 70, 0.5], [370, 90, 0.5]], "#d9f4f5"),
    land(0, "#7fbfca"), put(150, 700, 2.3, spruce("#0f4a55")), put(870, 690, 2, spruce("#145863")), put(790, 672, 1.3, spruce("#0f4a55")),
    land(1, "#c4e4ea"),
    `<path d="M392 606C330 590 280 540 246 468M296 548L232 552M608 606C670 590 720 540 754 468M704 548L768 552" fill="none" stroke="#5b3420" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`,
    put(500, 0, 1, ball(806, 166) + ball(592, 124) + ball(402, 104)), land(2, "#f5fcfd", 30),
  ].join(""),
  hint: says(786, 214, "I can’t see") + says(786, 268, "a thing") + arrow([708, 296], [666, 372], [598, 388]) + dashes("M388 304H612M420 300V170H580V300"),
};

/** The reindeer, up to the neck: what it wears there is the card's own. */
export const reindeer = [
    paper("M262 1040C270 880 350 800 500 800S730 880 738 1040Z", "#87502c"),
    paper("M338 500C268 480 206 498 158 548C220 600 300 604 356 566Z", "#9a5f36") + `<path d="M322 520C278 510 236 520 204 548C246 574 300 578 336 556Z" fill="#e2a9a0"/>`,
    paper("M662 500C732 480 794 498 842 548C780 600 700 604 644 566Z", "#9a5f36") + `<path d="M678 520C722 510 764 520 796 548C754 574 700 578 664 556Z" fill="#e2a9a0"/>`,
    paper("M500 420C606 420 676 486 668 586C660 672 624 704 612 770C600 844 560 884 500 884S400 844 388 770C376 704 340 672 332 586C324 486 394 420 500 420Z", "#b0703f"),
    `<path d="M500 420C470 440 462 470 470 506C482 490 492 486 500 488C508 486 518 490 530 506C538 470 530 440 500 420Z" fill="#87502c"/>`,
    paper("M500 690C572 690 606 736 598 792C590 852 554 880 500 880S410 852 402 792C394 736 428 690 500 690Z", "#e6b98a", 0.4),
    `<g fill="#23264d"><ellipse cx="424" cy="606" rx="21" ry="26"/><ellipse cx="576" cy="606" rx="21" ry="26"/></g><g fill="#fff"><circle cx="431" cy="596" r="7"/><circle cx="583" cy="596" r="7"/></g>`,
    `<path d="M396 556Q420 540 446 552M604 556Q580 540 554 552" fill="none" stroke="#6b3c1f" stroke-width="9" stroke-linecap="round"/>`,
    paper("M500 700C540 700 562 720 562 744S536 792 500 792 438 768 438 744 460 700 500 700Z", "#e5343f", 0.5) + `<ellipse cx="482" cy="724" rx="15" ry="9" fill="#fff" fill-opacity=".55" transform="rotate(-18 482 724)"/>`,
    `<path d="M452 826Q500 858 548 826" fill="none" stroke="#6b3c1f" stroke-width="8" stroke-linecap="round"/>`,
].join("");
export const antlers = "M430 416C410 330 350 300 330 190M372 300C320 296 280 270 262 220M350 250C340 210 350 170 372 140M570 416C590 330 650 300 670 190M628 300C680 296 720 270 738 220M650 250C660 210 650 170 628 140";
const deer: Picture = {
  scene: [
    sky(["#3a1536", "#4a1b43", "#5e2452", "#743064", "#8d3f78"], 500, 470),
    stars([[90, 160, 0.8], [170, 560, 0.6], [880, 130, 0.7], [930, 520, 0.8], [840, 700, 0.5], [120, 760, 0.6]], "#ffe3f1"), reindeer,
    paper("M306 908C420 960 580 960 694 908L716 966C590 1026 410 1026 284 966Z", "#2f9a68"), `<path d="M360 930L348 990M430 948L424 1004M500 952V1010M570 948L576 1004M640 930L652 990" stroke="#fff" stroke-width="9" stroke-opacity=".8"/>`,
  ].join(""),
  hint: dashes(antlers) + says(500, 92, "I had antlers yesterday"),
};

const stocking = "M0 0H128V196C130 222 146 236 176 246C226 264 226 340 166 340H66C22 340 0 316 0 274Z";
const sock = (color: string, toe: string) => `${paper(stocking, color)}<path d="M0 262V274C0 316 22 340 66 340H92C70 300 40 274 0 262Z" fill="${toe}"/><path d="M176 246C226 264 226 340 166 340H150C176 316 184 280 176 246Z" fill="${toe}"/>${paper(sheet(-13, -18, 154, 70, 16), "#fff8ea", 0.5)}`;
const bricks = Array.from({ length: 13 }, (_, row) => { const y = 336 + row * 54, off = row % 2 ? 0 : 62; return `M130 ${y}H870${Array.from({ length: 7 }, (_, i) => { const x = 130 + off + i * 124; return x > 130 && x < 870 ? `M${x} ${y}V${Math.min(y + 54, 1000)}` : ""; }).join("")}`; }).join("");
/** A fire, and a shelf over it with something that hangs there. */
export const fireside = (hung: string) => [
    `<rect width="1000" height="1000" fill="#1c5560"/>`, `<path d="M0 0V1000M100 0V1000M200 0V1000M300 0V1000M400 0V1000M500 0V1000M600 0V1000M700 0V1000M800 0V1000M900 0V1000" stroke="#236672" stroke-width="34" transform="translate(50 0)"/>`,
    paper("M130 300H870V1040H130Z", "#a2412f"), `<path d="${bricks}" stroke="#7f2e21" stroke-width="6" fill="none"/>`,
    paper("M270 1040V660C270 560 370 520 500 520S730 560 730 660V1040Z", "#2a1224", 0.3),
    paper("M350 1040C320 930 390 900 400 800C450 840 460 870 470 900C490 830 470 760 520 690C540 780 610 800 610 890C625 870 630 850 632 830C680 900 680 980 650 1040Z", "#f0672f", 0.4), paper("M410 1040C390 970 440 940 446 890C480 920 484 940 490 960C510 920 506 880 526 840C540 900 586 930 580 1040Z", "#ffc53a", 0.4), `<path d="M470 1040C462 1000 490 980 496 950C520 980 534 1000 528 1040Z" fill="#fff1b8"/>`,
    hung, paper("M84 268H916V344H84Z", "#8a4c2a"), paper("M56 236H944V288H56Z", "#b26a3c", 0.6),
].join("");
const socks: Picture = {
  scene: fireside(put(180, 356, 1, sock("#d9353f", "#fff8ea"), 3) + put(424, 356, 1, sock("#f2b632", "#d9353f")) + put(668, 356, 1, sock("#2f9a68", "#fff8ea"), -3)),
  hint: says(500, 88, "Nobody has filled us yet") + arrow([300, 118], [262, 160], [256, 214]) + arrow([500, 118], [494, 160], [496, 214]) + arrow([700, 118], [742, 160], [746, 214]),
};

const snow: Picture = {
  scene: [
    sky(["#241c5c", "#2f2470", "#3f2f88", "#563f9f", "#7355b5"], 730, 200, "#fdf0cf"),
    stars([[90, 90, 0.9], [220, 200, 0.6], [340, 70, 0.7], [470, 180, 0.5], [120, 320, 0.6], [560, 60, 0.6], [930, 90, 0.6], [930, 330, 0.5]]),
    `<g transform="translate(0 -230)">${land(0, "#a7a0e8")}</g>`, put(236, 442, 2.7, house("#b3301f", "#ffe9c9", true)), put(120, 440, 1.5, spruce("#2c2a6b")), put(328, 460, 1.1, spruce("#2c2a6b")), put(840, 398, 1.4, spruce("#2c2a6b")), put(906, 410, 1.9, spruce("#24235c")),
    `<g transform="translate(0 -300)">${land(1, "#dfe1fb")}</g>`, `<g transform="translate(0 -290)">${land(2, "#f8f9ff")}</g>`,
    `<path d="M-20 740C200 700 380 790 620 742S900 716 1020 744M-20 880C240 846 420 920 660 880S920 862 1020 880" fill="none" stroke="#e6e8fa" stroke-width="10" stroke-linecap="round"/>`,
  ].join(""),
  hint: says(500, 736, "Nobody has written here yet", "middle", "#6a63c4") + `<path d="M190 768C330 756 420 782 560 768S740 760 812 772" stroke="#6a63c4"/>`,
};

const flake = (s: number) => `<g transform="scale(${s})" fill="none" style="stroke:var(--seam,#bfe8d3)" stroke-width="6" stroke-linecap="round">${[0, 60, 120, 180, 240, 300].map((a) => `<path transform="rotate(${a})" d="M0 0V-50M0-30L-14-43M0-30L14-43"/>`).join("")}</g>`;
const green: Picture = {
  scene: plain("#0f5a45", "#6cc09e", put(118, 118, 0.7, flake(1)) + put(882, 118, 0.5, flake(1)) + put(118, 882, 0.5, flake(1)) + put(882, 882, 0.7, flake(1), 30)),
  hint: allYours,
};

export const christmas: Readonly<Record<string, Picture>> = { tree, snowman, deer, socks, snow, green };
