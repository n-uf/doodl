import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { toPhoneStyleVars } from "@n-uf/phone-sim";
import { CASE, GAP, PAD, PHONES, TEASER, TURNS, flightFrom, islandBox, phoneGeometry, phoneSize, restTransform, stageLayout, type Box, type PhoneModel, type TeaserParts, type Turn } from "./geometry";

const settings = { w: 240, h: 167 };
/** A headline of two lines, about 290 px wide at 38 px, and a line of 400 px under it. */
const teaser: TeaserParts = { ratio: 7.6, lines: 2, least: 208, textHeight: (w) => Math.ceil(400 / w) * 23, install: true };
/** The small phone's place in a window of that height. */
const keepAt = (windowHeight: number): Box => {
  const h = Math.min(114, Math.max(72, windowHeight / 2 - 246));
  return { x: 41 - (h * 54) / 228, y: 12, w: (h * 54) / 114, h };
};
/** The document area of a 1280, 1440 or 1920 px window with the sidebar at its widest, open and closed. */
const widths = [790, 950, 982, 1142, 1260, 1420, 1622, 1900];
const heights = [640, 720, 760, 900, 1080];

function lay(model: PhoneModel, turn: Turn, w: number, windowHeight: number, words: TeaserParts | undefined = teaser) {
  const room = { w, h: windowHeight - 20 };
  const size = phoneSize(model, turn);
  const keep = keepAt(windowHeight);
  const at = stageLayout({ room, phone: size, turn, settings, teaser: words, keep });
  const rim = CASE * at.scale;
  const phone: Box = { x: at.phone.x - rim, y: at.phone.y - rim, w: size.w * at.scale + 2 * rim, h: size.h * at.scale + 2 * rim };
  return { at, room, keep, phone, settings: { ...at.settings, ...settings } as Box, teaser: at.teaser };
}
const gap = (a: Box, b: Box) => Math.max(b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h);

const shapes = PHONES.flatMap((m) => TURNS.map((t) => [m, t] as const));

describe("the phones", () => {
  // The framed pages and the island are laid out for these: a new version of the library must not change them unnoticed.
  it.each([
    ["iphone", "portrait", [390, 844, 40], { top: 62, right: 2, bottom: 2, left: 2 }, { left: 133, top: 11, width: 122, height: 36, radius: 18 }, null, { height: 60, trackWidth: 119, paddingBottom: 2 }],
    ["iphone", "landscape", [844, 390, 40], { top: 34, right: 2, bottom: 2, left: 49 }, { left: 11, top: 133, width: 36, height: 122, radius: 18 }, null, { height: 32, trackWidth: 119, paddingBottom: 0, start: 49 }],
    ["android", "portrait", [412, 915, 36], { top: 46, right: 2, bottom: 20, left: 2 }, { left: 195, top: 12, width: 20, height: 20, radius: 10 }, { width: 108, height: 4, offset: 8 }, { height: 44, trackWidth: 150, paddingBottom: 0 }],
    ["android", "landscape", [915, 412, 36], { top: 34, right: 2, bottom: 20, left: 34 }, { left: 12, top: 195, width: 20, height: 20, radius: 10 }, { width: 108, height: 4, offset: 8 }, { height: 32, trackWidth: 150, paddingBottom: 0, start: 34 }],
  ] as const)("%s, %s: its size and corners, the page's margins, the cutout, the home bar and the status bar", (model, turn, size, margins, cutout, homeBar, statusBar) => {
    const g = phoneGeometry(model, turn);
    expect([g.width, g.height, g.cornerRadius]).toEqual(size);
    expect(g.safeArea).toEqual(margins);
    expect(g.cutout).toMatchObject(cutout);
    expect(g.homeIndicator).toEqual(homeBar);
    expect(g.statusBar).toMatchObject(statusBar);
  });

  it("the status bar of a lying one ends where stage.css says, under a name the library still has", () => {
    const css = readFileSync(join(__dirname, "stage.css"), "utf8");
    expect(css).toContain('.pp-phone[data-phone-sim-orientation="landscape"]{--phone-sim-status-end:10px!important}');
    for (const model of PHONES) expect(toPhoneStyleVars(phoneGeometry(model, "landscape"))).toHaveProperty("--phone-sim-status-end");
  });
});

describe("the phone, the settings and the teaser fit the room", () => {
  it.each(shapes.flatMap(([m, t]) => [[m, t, "with a teaser", teaser] as const, [m, t, "without", undefined] as const]))("%s, %s, %s: whole, apart, and off the small phone's place", (model, turn, _name, words) => {
    for (const w of widths)
      for (const h of heights) {
        const l = lay(model, turn, w, h, words ?? (null as unknown as undefined));
        const boxes = [l.phone, l.settings, ...(l.teaser ? [l.teaser] : [])];
        const where = `${w}x${h} ${l.at.way}`;
        for (const b of boxes) {
          expect(b.x, where).toBeGreaterThanOrEqual(PAD - 0.01);
          expect(b.y, where).toBeGreaterThanOrEqual(PAD - 0.01);
          expect(b.x + b.w, where).toBeLessThanOrEqual(l.room.w - PAD + 0.01);
          expect(b.y + b.h, where).toBeLessThanOrEqual(l.room.h - PAD + 0.01);
          expect(gap(b, l.keep), where).toBeGreaterThanOrEqual(8 - 0.01);
        }
        for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(gap(a, b), where).toBeGreaterThanOrEqual(GAP - 0.01);
        expect(l.at.scale, where).toBeLessThanOrEqual(1);
        expect(l.at.scale, where).toBeGreaterThan(0.6);
        if (l.teaser) {
          expect(l.teaser.headline).toBeGreaterThanOrEqual(TEASER.fewest);
          expect(l.teaser.headline).toBeLessThanOrEqual(TEASER.most);
          expect(l.teaser.w).toBeGreaterThanOrEqual(teaser.ratio * l.teaser.headline);
        }
      }
  });

  it("is life-size, with the largest headline, where there is room", () => {
    for (const turn of TURNS) expect(lay("iphone", turn, 1622, 1080)).toMatchObject({ at: { scale: 1 }, teaser: { headline: TEASER.most, shown: { text: true, install: true } } });
  });
});

describe("an upright phone", () => {
  it("stands in the middle, the teaser at its left and the settings at its right, at equal gaps and centred on it", () => {
    for (const [w, h] of [[1142, 900], [982, 640], [1260, 640], [982, 900]] as const) {
      const l = lay("iphone", "portrait", w, h);
      expect(l.at.way).toBe("sides");
      const middle = (b: Box) => b.y + b.h / 2;
      expect(l.phone.x + l.phone.w / 2).toBeCloseTo(w / 2);
      expect(l.phone.x - (l.teaser!.x + l.teaser!.w)).toBeCloseTo(GAP);
      expect(l.settings.x - (l.phone.x + l.phone.w)).toBeCloseTo(GAP);
      for (const b of [l.phone, l.settings, l.teaser!]) expect(middle(b)).toBeCloseTo((h - 20) / 2);
    }
  });

  it("gets a little smaller first, then the headline does", () => {
    const at = (w: number) => lay("iphone", "portrait", w, 900);
    const full = (900 - 20 - 2 * PAD) / (844 + 2 * CASE);
    expect(at(1142)).toMatchObject({ teaser: { headline: 38 } });
    expect(at(1142).at.scale).toBeCloseTo(full);
    const tight = at(1050);
    expect(tight.at.scale).toBeLessThan(full);
    expect(tight.teaser!.headline).toBe(38);
    const tighter = at(982);
    expect(tighter.at.scale).toBeCloseTo(0.9 * full);
    expect(tighter.teaser!.headline).toBeLessThan(38);
  });

  it("has the teaser over the settings in one column where the sides are too narrow", () => {
    for (const h of [640, 900]) {
      const l = lay("iphone", "portrait", 790, h);
      expect(l.at.way).toBe("column");
      expect(l.teaser!.x).toBe(l.settings.x);
      expect(l.settings.y - (l.teaser!.y + l.teaser!.h)).toBeCloseTo(GAP);
      expect(l.teaser!.shown).toEqual({ text: true, install: true });
    }
  });
});

describe("a lying phone", () => {
  it("has the two under it, along its edges", () => {
    const l = lay("iphone", "landscape", 1142, 900);
    expect(l.at.way).toBe("under");
    expect(l.teaser!.x).toBeCloseTo(l.phone.x);
    expect(l.settings.x + l.settings.w).toBeCloseTo(l.phone.x + l.phone.w);
    expect(l.teaser!.y).toBeCloseTo(l.settings.y);
    expect(l.teaser!.shown).toEqual({ text: true, install: true });
  });

  it("costs the teaser its install command first, then the quiet line, and never much of the phone", () => {
    const shown = (h: number) => lay("iphone", "landscape", 982, h);
    expect(shown(760).teaser!.shown).toEqual({ text: true, install: true });
    expect(shown(640).teaser!.shown).toEqual({ text: true, install: false });
    expect(shown(580).teaser!.shown).toEqual({ text: false, install: false });
    for (const h of [640, 760]) expect(shown(h).at.scale).toBeGreaterThan(0.85);
  });
});

describe("a teaser that is hard to place", () => {
  it("still fits in height after its headline got smaller, and its text took more lines", () => {
    const wordy: TeaserParts = { ...teaser, textHeight: (w) => Math.ceil(5200 / w) * 23 };
    const sizes = new Set<number>();
    for (let w = 940; w <= 1142; w += 2)
      for (let h = 560; h <= 900; h += 10) {
        const l = lay("iphone", "portrait", w, h, wordy);
        if (l.at.way !== "sides") continue;
        sizes.add(l.teaser!.headline);
        expect(l.teaser!.h, `${w}x${h}`).toBeLessThanOrEqual(l.room.h - 2 * PAD + 0.01);
      }
    expect(sizes.size).toBeGreaterThan(5);
  });

  it("never lies on the settings or outside under a lying phone, however narrow or low the room", () => {
    const ways = new Set<string>();
    for (const words of [teaser, { ...teaser, textHeight: (w: number) => Math.ceil(1500 / w) * 23 }])
      for (const model of PHONES)
        for (let w = 420; w <= 1000; w += 20)
          for (const h of [560, 600, 640, 760, 900]) {
            const l = lay(model, "landscape", w, h, words);
            const where = `${model} ${w}x${h} ${l.at.way} ${JSON.stringify(l.teaser)}`;
            ways.add(l.at.way);
            expect(gap(l.teaser!, l.settings), where).toBeGreaterThanOrEqual(GAP - 0.01);
            for (const b of [l.teaser!, l.settings]) {
              expect(gap(b, l.phone), where).toBeGreaterThanOrEqual(GAP - 0.01);
              expect(gap(b, l.keep), where).toBeGreaterThanOrEqual(8 - 0.01);
              expect(b.x, where).toBeGreaterThanOrEqual(PAD - 0.01);
              expect(b.x + b.w, where).toBeLessThanOrEqual(l.room.w - PAD + 0.01);
              expect(b.y + b.h, where).toBeLessThanOrEqual(l.room.h - PAD + 0.01);
            }
          }
    expect([...ways].sort()).toEqual(["stacked", "under"]);
  });

  it("has a place without a headline too", () => {
    for (const turn of TURNS) {
      const l = lay("iphone", turn, 982, 760, { ...teaser, ratio: 0, lines: 0 });
      for (const v of [l.teaser!.x, l.teaser!.y, l.teaser!.w, l.teaser!.h, l.teaser!.headline, l.at.scale]) expect(Number.isFinite(v)).toBe(true);
    }
  });
});

it("stage.css draws the teaser with the numbers it is laid out by", () => {
  const css = readFileSync(join(__dirname, "stage.css"), "utf8");
  const { line, overText, overGet, overInstall, button } = TEASER;
  for (const rule of [`line-height:${line}`, `.pp-quiet{padding-top:${overText}px`, `.pp-get{margin-top:${overGet}px`, `.pp-copy{padding-top:${overInstall}px`, `:is(.pp-get,.pp-install){height:${button}px`]) expect(css).toContain(rule);
});

describe("the flight", () => {
  const small = { x: 14, y: 12, w: 54, h: 114 };
  /** Where a transform `translate() rotate() scale()` puts a point of the phone. */
  const map = (transform: string, x: number, y: number) => {
    const [tx, ty, deg, sx, sy] = transform.match(/-?[\d.]+/g)!.map(Number) as [number, number, number, number, number];
    const [px, py] = [x * sx, y * sy];
    return deg === 90 ? [tx - py, ty + px] : [tx + px, ty + py];
  };
  it.each(TURNS)("starts exactly over the small phone, %s", (turn) => {
    const size = phoneSize("iphone", turn);
    const t = flightFrom(small, size, turn);
    const corners = [map(t, 0, 0), map(t, size.w, size.h)];
    const xs = corners.map((c) => c[0]!).sort((a, b) => a - b);
    const ys = corners.map((c) => c[1]!).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(14, 0);
    expect(xs[1]).toBeCloseTo(68, 0);
    expect(ys[0]).toBeCloseTo(12, 0);
    expect(ys[1]).toBeCloseTo(126, 0);
  });
  it("stands a lying phone up with its island at the top", () => {
    const size = phoneSize("iphone", "landscape");
    const [x, y] = map(flightFrom(small, size, "landscape"), 0, size.h / 2); // the island's edge
    expect(x).toBeCloseTo(14 + 27, 0);
    expect(y).toBeCloseTo(12, 0);
  });
  it("uses the same functions at both ends", () => {
    const shape = (t: string) => t.replace(/-?[\d.]+/g, "0");
    const rest = restTransform({ scale: 0.8, phone: { x: 12.5, y: 40 } });
    for (const turn of TURNS) expect(shape(flightFrom(small, phoneSize("iphone", turn), turn))).toBe(shape(rest));
  });
});

describe("the island", () => {
  it("lies on the cutout", () => {
    expect(islandBox("iphone", "portrait", null)).toEqual({ x: 134, y: 12, w: 122, h: 36, radius: 18 });
    expect(islandBox("iphone", "landscape", null)).toMatchObject({ x: 12, w: 36, h: 122 });
  });

  it("grows at the top of an upright phone, the same for every line", () => {
    for (const m of PHONES) {
      const b = islandBox(m, "portrait", 240);
      const size = phoneSize(m, "portrait");
      expect(b.x * 2 + b.w).toBeCloseTo(size.w);
      expect(b.x).toBeGreaterThan(0);
      expect(b.y + b.h).toBeLessThan(size.h);
      expect(islandBox(m, "portrait", 40)).toEqual(b);
    }
  });

  it.each(PHONES)("grows along the short edge of a lying %s, over its cutout, and never over the page", (model) => {
    const g = phoneGeometry(model, "landscape");
    const rest = islandBox(model, "landscape", null);
    const middle = (b: Box) => b.y + b.h / 2;
    for (const words of [0, 50, 160, 240, 900]) {
      const b = islandBox(model, "landscape", words);
      expect(middle(b)).toBeCloseTo(middle(rest));
      expect(b.h).toBeGreaterThan(rest.h);
      expect(b.h).toBeLessThanOrEqual(g.height - 2 * g.cornerRadius);
      if (words < 280) expect(b.h).toBeGreaterThanOrEqual(words + 30);
      expect(b.w - rest.w).toBeLessThanOrEqual(6);
      // the cutout stays covered; the page starts at the safe area
      expect(b.x).toBeGreaterThan(g.bezelWidth);
      expect(b.x).toBeLessThanOrEqual(rest.x);
      expect(b.x + b.w).toBeGreaterThanOrEqual(rest.x + rest.w);
      expect(b.x + b.w).toBeLessThan(g.bezelWidth + g.safeArea.left);
      expect(b.radius).toBe(b.w / 2);
    }
    expect(islandBox(model, "landscape", 50).h).toBeLessThan(islandBox(model, "landscape", 240).h);
  });
});
