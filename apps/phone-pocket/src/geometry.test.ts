import { describe, expect, it } from "vitest";
import { CARD, CASE, GAP, PAD, PHONES, TURNS, cardShape, flightFrom, islandBox, phoneSize, restTransform, stageLayout, type CardParts } from "./geometry";

// the parts as stage.css draws them: the code, and the link with the words over it or alone
const parts: CardParts = { code: { w: 210, h: 141 }, more: { w: 210, h: 109 }, mayWiden: true };
const plain: CardParts = { code: { w: 210, h: 141 }, more: { w: 210, h: 34 }, mayWiden: false };

describe("the phone and the card fit the room", () => {
  // the widest and the narrowest room of a 1280 to 1920 px window, sidebar open, at its widest, and closed
  const rooms = [640, 720, 900, 1080].flatMap((h) => [706, 898, 1176, 1538, 1816].map((w) => ({ w, h: h - 20 })));
  const shapes = [parts, plain].flatMap((p) => PHONES.flatMap((m) => TURNS.map((t) => [m, t, p.mayWiden ? "with words" : "without words", p] as const)));
  it.each(shapes)("%s, %s, %s: whole, apart, and centred together", (model, turn, _words, p0) => {
    const size = phoneSize(model, turn);
    for (const room of rooms) {
      const at = stageLayout(room, size, p0, turn);
      const { card } = at;
      const rim = CASE * at.scale;
      const p = { x0: at.phone.x - rim, y0: at.phone.y - rim, x1: at.phone.x + size.w * at.scale + rim, y1: at.phone.y + size.h * at.scale + rim };
      const c = { x0: at.card.x, y0: at.card.y, x1: at.card.x + card.w, y1: at.card.y + card.h };
      for (const b of [p, c]) {
        expect(b.x0).toBeGreaterThanOrEqual(PAD - 0.01);
        expect(b.y0).toBeGreaterThanOrEqual(PAD - 0.01);
        expect(b.x1).toBeLessThanOrEqual(room.w - PAD + 0.01);
        expect(b.y1).toBeLessThanOrEqual(room.h - PAD + 0.01);
      }
      expect(turn === "portrait" ? c.x0 - p.x1 : c.y0 - p.y1).toBeCloseTo(GAP);
      expect(at.scale).toBeLessThanOrEqual(1);
      expect(at.scale).toBeGreaterThan(0.6);
      const [from, to, full] = turn === "portrait" ? [p.x0, c.x1, room.w] : [p.y0, c.y1, room.h];
      expect(from + to).toBeCloseTo(full);
    }
  });

  it("is life-size where there is room", () => {
    expect(stageLayout({ w: 1500, h: 1000 }, phoneSize("iphone", "portrait"), parts, "portrait").scale).toBe(1);
  });
});

describe("the card", () => {
  const lying = (h: number, p = parts) => stageLayout({ w: 898, h: h - 20 }, phoneSize("iphone", "landscape"), p, "landscape");

  it("goes wide under a lying phone in a low window, so the phone stays nearly life-size", () => {
    const { scale, card } = lying(640);
    expect(card.wide).toBe(true);
    expect(scale).toBeGreaterThan(0.95);
    // the code left, the words right of it, neither on the other nor out of the card
    expect(card.more.x).toBe(CARD.padX + parts.code.w + CARD.beside);
    expect(card.more.x + parts.more.w).toBe(card.w - CARD.padX);
    expect(card.more.y + parts.more.h).toBeLessThanOrEqual(card.h - CARD.padY);
  });

  it("stays narrow where its height costs the phone nothing, beside an upright phone, and without words", () => {
    expect(lying(1080).card).toMatchObject({ wide: false, w: 240 });
    expect(stageLayout({ w: 898, h: 620 }, phoneSize("iphone", "portrait"), parts, "portrait").card).toMatchObject({ wide: false, w: 240 });
    expect(lying(640, plain).card).toMatchObject({ wide: false, w: 240 });
  });

  it("keeps the code at one place in both shapes, the second part under it or at its right", () => {
    expect(cardShape(parts, false).more).toEqual({ x: CARD.padX, y: CARD.padY + parts.code.h + CARD.under });
    expect(cardShape(parts, true).h).toBe(2 * CARD.padY + parts.code.h);
  });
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
    const rest = restTransform(stageLayout({ w: 900, h: 700 }, phoneSize("iphone", "portrait"), parts, "portrait"));
    for (const turn of TURNS) expect(shape(flightFrom(small, phoneSize("iphone", turn), turn))).toBe(shape(rest));
  });
});

describe("the island", () => {
  it("lies on the cutout, and grows inside the frame", () => {
    expect(islandBox("iphone", "portrait", false)).toEqual({ x: 134, y: 12, w: 122, h: 36, radius: 18 });
    expect(islandBox("iphone", "landscape", false)).toMatchObject({ x: 12, w: 36, h: 122 });
    for (const m of PHONES)
      for (const t of TURNS) {
        const b = islandBox(m, t, true);
        const size = phoneSize(m, t);
        expect(b.x * 2 + b.w).toBeCloseTo(size.w);
        expect(b.x).toBeGreaterThan(0);
        expect(b.y + b.h).toBeLessThan(size.h);
      }
  });
});
