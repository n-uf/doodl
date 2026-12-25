// The Christmas cards, gone south (src/data/greetings.ts). Each is the picture it has up north, with all of its Christmas,
// and one thing in it is of the place: that is the whole joke. Links that were sent show them again, so what is drawn on
// has to stay where it is (christmas.ts says more).
import { antlers, ball, fireside, reindeer } from "./christmas.ts";
import { arrow, dashes, disc, land, paper, type Picture, put, says, sheet, sky, stars } from "./paper.ts";
import { bulb, garland, litPalm, sun, wave } from "./warm.ts";

/** The hints' ink on a bright sky. */
const DARK = "#7a2418";
const bow = (color: string, dark: string) => `<path d="M-6 6L-34 62-12 56-2 70 8 10ZM6 6L34 62 12 56 2 70-8 10Z" fill="${dark}"/><path d="M0 0C-30 -40 -74 -34 -70 0S-30 40 0 0C30 -40 74 -34 70 0S30 40 0 0Z" fill="${color}"/><path d="M-14 -4Q-40 -20 -54 -2M14 -4Q40 -20 54 -2" fill="none" stroke="${dark}" stroke-width="5" stroke-linecap="round"/><circle r="15" fill="${dark}"/>`;

/* Arizona: the same night, and the tree of the place in a pot with a bow. */
const small = (color: string, first: number) => `<g fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round"><path d="M0 0V-84" stroke-width="24"/><path d="M0 -28H-28V-54M0 -40H26V-66" stroke-width="16"/></g>${[[-7, -76], [7, -58], [-6, -38], [8, -18], [-28, -50], [26, -58]].map(([x = 0, y = 0], i) => bulb(x, y, first + i, 3.4)).join("")}`;
const arm = (d: string) => `<path d="${d}" fill="none" stroke="#1f7a58" stroke-width="92" stroke-linecap="round" stroke-linejoin="round"/>`;
const TRUNK = "M456 1040V250A44 44 0 0 1 544 250V1040Z";
const thorns = [[456, 310], [544, 270], [456, 430], [544, 520], [456, 600], [544, 740], [332, 520], [760, 460], [240, 540], [668, 440], [500, 236], [500, 480], [500, 690], [286, 440], [714, 370], [390, 746], [610, 656]].map(([x = 0, y = 0]) => `M${x - 8} ${y - 8}L${x + 8} ${y + 8}M${x + 8} ${y - 8}L${x - 8} ${y + 8}`).join("");
const cactus: Picture = {
  scene: [
    sky(["#171b60", "#1d2370", "#252d82", "#303a96", "#3f4bac"], 500, 420),
    stars([[96, 120, 0.9], [240, 210, 0.6], [180, 370, 0.7], [820, 90, 0.8], [940, 190, 0.6], [330, 80, 0.6], [690, 200, 0.5], [60, 480, 0.6], [930, 440, 0.8]]),
    paper("M-40 620L60 520H210L286 640H740L800 560H930L1040 660V1400H-40Z", "#5a4a94", 0.6), land(0, "#8a6bb0", 40), put(116, 716, 1.3, small("#1b3a63", 0)), put(898, 716, 1.45, small("#1b3a63", 2)), put(808, 706, 0.85, small("#22456f", 1)),
    land(1, "#dfa98f", 16), paper(TRUNK, "#1f7a58", 0.7), arm("M500 700H330C300 700 286 684 286 654V470"), arm("M500 610H670C700 610 714 594 714 564V390"), `<path d="${TRUNK}" fill="#1f7a58"/>`,
    `<path d="M480 236V780M520 236V780M274 462V640M300 462V640M700 384V552M728 384V552" fill="none" stroke="#2fa173" stroke-width="9" stroke-linecap="round"/><path d="${thorns}" stroke="#d6f3df" stroke-width="5" stroke-linecap="round"/>`,
    paper("M400 806H600L572 990H428Z", "#fffaf0", 0.8), paper(sheet(384, 772, 232, 48, 8), "#fffaf0", 0.5), `<path d="M405 840H595L590 874H410Z" fill="#d9353f"/>`, put(500, 858, 0.86, bow("#ee4450", "#b8232f")), land(2, "#f6dfbd", 40),
  ].join(""),
  hint: dashes("M500 44L522 96 578 100 535 136 549 190 500 160 451 190 465 136 422 100 478 96Z") + says(236, 256, "Decorate me.") + says(236, 310, "Carefully.") + arrow([330, 330], [386, 370], [436, 420]),
};

/* Florida: the same snowman, in his scarf. He has begun to have doubts. */
const melted: Picture = {
  scene: [
    sky(["#f7a35c", "#f9b26a", "#fbc27c", "#fcd292", "#fde2ae"], 790, 210), put(790, 210, 0.62, sun(120, "#fff6cc", "#ffe58f")),
    `<rect y="560" width="1000" height="500" fill="#1d8f9b"/>`, wave(610, "#2ba9ae"), wave(664, "#5cc4c1"), put(92, 772, 1.35, litPalm()), put(930, 748, 1.15, litPalm("#7a4526")), garland(150, 432, 972, 462, 66, 13),
    paper("M-40 776C200 716 420 758 640 742S900 732 1040 764V1400H-40Z", "#f8dba6", 0.5), `<path d="M250 936C246 906 340 896 420 898S640 890 710 904 780 930 756 954 600 984 480 978 258 968 250 936Z" fill="#a9dff0"/><path d="M310 936C320 916 400 914 460 918S640 912 690 926 700 954 650 960 400 964 350 958 304 950 310 936Z" fill="#d8f3fa"/>`,
    `<path d="M392 606C330 612 284 640 252 694M302 652L244 648M608 606C670 612 716 640 748 694M698 652L756 648" fill="none" stroke="#5b3420" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`,
    put(500, 0, 1, ball(800, 158) + ball(592, 124) + ball(402, 104)), `<path d="M392 890C384 920 402 930 410 906M566 896C566 930 584 932 590 902M620 690C618 716 632 720 636 698" fill="#fff"/>`,
    paper("M404 474C460 512 540 512 596 474L614 520C546 562 454 562 386 520Z", "#d9353f", 0.5), paper("M548 530L596 520 618 660 566 668Z", "#d9353f", 0.4), `<path d="M430 488L418 538M476 502L470 552M526 502L532 552M572 488L584 538M558 584L606 576M564 624L612 616" stroke="#fffaf0" stroke-width="10" stroke-opacity=".9"/>`,
    `<path d="M612 356C626 378 634 388 634 400A20 20 0 0 1 594 400C594 388 602 378 612 356Z" fill="#7fcfe6"/>`,
  ].join(""),
  hint: says(286, 150, "I was told", "middle", DARK) + says(286, 204, "there would be snow", "middle", DARK) + arrow([312, 230], [330, 300], [392, 334], DARK),
};

/* Hawaii: the same reindeer. Its wreath came with flowers. */
const wreath = Array.from({ length: 15 }, (_, i) => {
  const a = ((200 - i * (220 / 14)) * Math.PI) / 180, x = (500 + 214 * Math.cos(a)).toFixed(0), y = (856 + 122 * Math.sin(a)).toFixed(0), turn = i * 37;
  if (i % 2) return `<g transform="translate(${x} ${y}) rotate(${turn})">${[0, 72, 144, 216, 288].map((t) => `<ellipse rx="18" ry="27" cy="-21" transform="rotate(${t})" fill="${i % 4 === 1 ? "#e5343f" : "#fffaf0"}"/>`).join("")}<circle r="9" fill="#ffc93c"/></g>`;
  return `<g transform="translate(${x} ${y}) rotate(${turn})">${[0, 60, 120, 180, 240, 300].map((t) => `<path d="M0 0C-16 -16 -14 -36 0 -48C14 -36 16 -16 0 0Z" transform="rotate(${t})" fill="${t % 120 ? "#2f9a68" : "#237c53"}"/>`).join("")}</g>`;
}).sort((a, b) => Number(a.includes("ellipse")) - Number(b.includes("ellipse"))).join("");
const lei: Picture = {
  scene: [
    sky(["#3a1536", "#5a1f49", "#87305a", "#b84a62", "#e27466"], 500, 560), stars([[90, 90, 0.8], [880, 90, 0.7], [240, 60, 0.6], [700, 150, 0.5], [500, 40, 0.5], [400, 130, 0.5]], "#ffe3f1"),
    `<rect y="740" width="1000" height="400" fill="#5d2a5e"/>`, wave(760, "#6f3368"), wave(830, "#834073"), put(70, 860, 1.7, litPalm("#3a1c33", "#1d5c55")), `<g transform="translate(944 880) scale(-1.4 1.4)">${litPalm("#3a1c33", "#1d5c55")}</g>`,
    reindeer, wreath,
  ].join(""),
  hint: dashes(antlers) + says(500, 92, "No antlers here either"),
};

/* Texas: the same fire. Nobody there has a sock of that size. */
const boot = (color: string, dark: string) =>
  `${paper("M0 0H132V210C132 246 152 262 192 280C242 302 248 336 242 366H146L128 350 92 346V366H4V326C10 296 6 246 0 210Z", color)}<path d="M4 338H92V366H4ZM146 366L128 350 242 346V366Z" fill="${dark}"/><path d="M4 366V386H84V366ZM146 366H242V378H154Z" fill="#2c130d"/><path d="M30 134L66 98 102 134 66 172ZM26 218C56 198 80 198 108 218" fill="none" stroke="#fffaf0" stroke-opacity=".75" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>${paper(sheet(-13, -18, 158, 70, 16), "#fff8ea", 0.5)}`;
/** Longhorns over the mantel, as they hang there: leather in the middle, and for these days a bow and lights. */
const horn = `${paper("M10 -28C110 -44 214 10 298 -28C350 -52 374 -96 378 -146C404 -82 390 -18 330 20C250 68 128 36 10 26Z", "#f3e3c4", 0.7)}<path d="M378 -146C404 -82 390 -18 330 20C322 25 314 29 305 32C352 -6 376 -62 368 -104C374 -118 377 -132 378 -146Z" fill="#dcc298"/><path d="M378 -146C390 -116 394 -88 390 -62C384 -72 376 -80 366 -84C373 -103 377 -124 378 -146Z" fill="#4a2c22"/>`;
const horns = put(500, 154, 1, `<g transform="scale(-1 1)">${horn}</g>${horn}${paper(sheet(-64, -46, 128, 92, 26), "#7a3f26", 0.6)}<path d="${sheet(-52, -34, 104, 68, 18)}" fill="none" stroke="#e0a26a" stroke-width="4" stroke-dasharray="11 10"/>${[-330, -262, -196, -128, 128, 196, 262, 330].map((x, i) => bulb(x, [30, 58, 62, 52][i < 4 ? i : 7 - i] ?? 50, i)).join("")}<path d="M-352 -4C-300 60 -190 62 -64 32M352 -4C300 60 190 62 64 32" fill="none" stroke="#1d2340" stroke-width="4"/>${put(0, -4, 0.86, bow("#ee4450", "#b8232f"))}`);
const boots: Picture = {
  scene: fireside(horns + put(92, 352, 1.3, boot("#d9353f", "#9c1f2a"), 1.5) + put(370, 352, 1.3, boot("#e0a23a", "#a86c14")) + put(648, 352, 1.3, boot("#2f9a68", "#1c6b46"), -1.5)),
  hint: says(500, 66, "Everything is bigger here"),
};

/* California: the same quiet field, of sand, with a light in the one small house. Somebody has hung his suit there to dry, and is in the water. His hat has been found. */
const suit = `<path d="M-34 0H34L58 10 88 62 64 76 42 46 46 112H-46L-42 46-64 76-88 62-58 10Z" fill="#d9353f"/><g fill="#fffaf0"><path d="${sheet(-50, 104, 100, 20, 10)}"/><path d="${sheet(-8, 0, 16, 108)}"/><path d="M86 56L96 68 66 86 58 72ZM-86 56L-96 68-66 86-58 72Z"/></g><path d="M-44 64H44V80H-44Z" fill="#23264d"/><path d="M-12 62H12V82H-12Z" fill="none" stroke="#ffc93c" stroke-width="6"/>`;
const trousers = `<path d="M-34 0H34L42 100H8L0 38-8 100H-42Z" fill="#d9353f"/><g fill="#fffaf0"><path d="${sheet(-46, 92, 42, 18, 9)}"/><path d="${sheet(4, 92, 42, 18, 9)}"/></g><path d="M-34 0H34L35 12H-35Z" fill="#23264d"/>`;
const peg = (x: number) => `<path d="M${x - 4} -12H${x + 4}V10H${x - 4}Z" fill="#c98a56"/>`;
const washing = `<path d="M322 404Q600 470 900 392" fill="none" stroke="#fffaf0" stroke-width="5"/>${put(486, 432, 0.98, suit + peg(-24) + peg(24), 4)}${put(654, 436, 0.98, trousers + peg(-24) + peg(24), -2)}`;
const hut = `<path d="M-60 0L-46 -60M60 0L46 -60M-60 -8L48 -56M60 -8L-48 -56" stroke="#7a4526" stroke-width="7"/>${paper(sheet(-66, -146, 132, 90, 4), "#fff3dc", 0.4)}<path d="M-82 -142L0 -196 82 -142Z" fill="#d9353f"/><path d="M-78 -62H78V-52H-78Z" fill="#7a4526"/><path d="M-44 -124H-4V-84H-44Z" fill="#ffd23f"/><path d="M14 -128H46V-60H14Z" fill="#2f9a68"/><circle cx="30" cy="-104" r="11" fill="none" stroke="#d9353f" stroke-width="6"/>${[-66, -40, -14, 14, 40, 66].map((x, i) => bulb(x, -136, i, 5)).join("")}`;
const sand: Picture = {
  scene: [
    sky(["#2b2160", "#443078", "#6d418a", "#a65a8c", "#e08684"], 700, 340, "#ffe9b8"), stars([[90, 90, 0.9], [220, 200, 0.6], [340, 70, 0.7], [470, 150, 0.5], [120, 300, 0.6], [560, 60, 0.6], [930, 90, 0.6]]),
    `<rect y="420" width="1000" height="200" fill="#3b3a78"/>`, wave(448, "#4a4a8c"), `<path d="M640 440H760M652 462H742M664 484H728" stroke="#ffe9b8" stroke-width="7" stroke-linecap="round" stroke-opacity=".7"/>`, `<path d="M-40 500C160 470 380 514 620 484S900 474 1040 500V560H-40Z" fill="#f4e6ee"/>`,
    paper("M-40 516C160 486 380 530 620 500S900 490 1040 516V1400H-40Z", "#fae3c0", 0.4), put(252, 540, 1, hut), put(880, 560, 1, litPalm("#6b3c2a", "#1f7a63")), put(970, 580, 0.72, litPalm("#6b3c2a", "#1f7a63")), washing,
    `<path d="M-20 700C200 664 380 750 620 706S900 680 1020 708M-20 880C240 846 420 920 660 880S920 862 1020 880" fill="none" stroke="#efcf9f" stroke-width="10" stroke-linecap="round"/>`,
    `<g transform="translate(88 556) rotate(7)">${paper("M0 -200C46 -150 46 40 0 110C-46 40 -46 -150 0 -200Z", "#2ba9ae", 0.7)}<path d="M0 -194V104" stroke="#fffaf0" stroke-width="7"/><path d="M-36 -56H36V-32H-36Z" fill="#d9353f"/>${put(0, -44, 0.62, bow("#ee4450", "#b8232f"))}</g>`,
    `<g transform="translate(880 912)"><path d="M-40 -4L-60 -22M40 -4L60 -22M-30 18L-46 30M30 18L46 30M-18 23L-26 38M18 23L26 38" stroke="#c9452f" stroke-width="8" stroke-linecap="round"/><path d="M-44 4C-44 -26 44 -26 44 4C44 30 -44 30 -44 4Z" fill="#e2573f"/><circle cx="-61" cy="-29" r="11" fill="#e2573f"/><circle cx="61" cy="-29" r="11" fill="#e2573f"/><g fill="#23264d"><circle cx="-12" cy="-4" r="4.500"/><circle cx="12" cy="-4" r="4.500"/></g><path d="M-26 -22C-20 -54 8 -66 34 -50C24 -46 26 -34 26 -22Z" fill="#d9353f"/><rect x="-31" y="-28" width="62" height="13" rx="6.500" fill="#fffaf0"/><circle cx="36" cy="-49" r="8" fill="#fffaf0"/></g>`,
  ].join(""),
  hint: says(500, 768, "Fresh sand will have to do", "middle", "#a8663a") + `<path d="M218 800C350 788 440 814 580 800S730 792 786 804" stroke="#a8663a"/>`,
};

export const warmChristmas: Readonly<Record<string, Picture>> = { cactus, melted, lei, boots, sand };
