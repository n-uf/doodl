import { describe, expect, it } from "vitest";
import {
  ABOVE_CENTRE,
  ABOVE_CHIP,
  FLOAT_IDS,
  FLOAT_PRIORITY,
  LEFT_CENTRE,
  fromAnchor,
  homesBeside,
  isCovered,
  parseStore,
  placeLine,
  popupRect,
  resolveFloats,
  serializeStore,
  toAnchor,
  type Anchor,
  type FloatId,
  type FloatInput,
  type Rect,
} from "./float-layout";

const MARGIN = 8;
const card = (w: number, h = 900): Rect => ({ x: 240, y: 60, w, h });
const inside = (r: Rect, c: Rect, m = MARGIN) =>
  r.x >= c.x + m - 1e-6 && r.y >= c.y + m - 1e-6 && r.x + r.w <= c.x + c.w - m + 1e-6 && r.y + r.h <= c.y + c.h - m + 1e-6;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const moved = (f: FloatInput, o: { dx: number; dy: number }): Rect => ({ ...f.home, x: f.home.x + o.dx, y: f.home.y + o.dy });
const input = (id: FloatId, home: Rect, anchor?: Anchor): FloatInput => ({ id, home, anchor, priority: FLOAT_PRIORITY[id] });

describe("anchors", () => {
  const c = card(1440);
  const size = { w: 120, h: 40 };

  it("round-trips in every corner", () => {
    const spots: Rect[] = [
      { x: c.x + 20, y: c.y + 30, ...size },
      { x: c.x + c.w - 20 - size.w, y: c.y + 30, ...size },
      { x: c.x + 20, y: c.y + c.h - 30 - size.h, ...size },
      { x: c.x + c.w - 20 - size.w, y: c.y + c.h - 30 - size.h, ...size },
    ];
    const corners = spots.map((r) => toAnchor(r, c).corner);
    expect(corners).toEqual(["tl", "tr", "bl", "br"]);
    for (const r of spots) expect(fromAnchor(toAnchor(r, c), size, c)).toEqual(r);
    expect(toAnchor(spots[3]!, c)).toEqual({ corner: "br", x: 20, y: 30 });
  });

  it("holds the corner when the card narrows from 1440 to 1000", () => {
    const home: Rect = { x: 0, y: 0, ...size };
    const dropped: Rect = { x: c.x + c.w - 24 - size.w, y: c.y + c.h - 16 - size.h, ...size };
    const anchor = toAnchor(dropped, c);
    expect(anchor.corner).toBe("br");
    const narrow = card(1000);
    const out = resolveFloats({ card: narrow, margin: MARGIN, floats: [input("tools", home, anchor)] });
    const r = moved(input("tools", home), out.get("tools")!);
    expect(r).toEqual({ x: narrow.x + narrow.w - 24 - size.w, y: narrow.y + narrow.h - 16 - size.h, ...size });
  });
});

describe("resolveFloats", () => {
  it("keeps every float inside the card, 8 px from its edges, after the card shrinks", () => {
    const wide = card(1440);
    const homes: [FloatId, Rect][] = [
      ["addr", { x: wide.x + 12, y: wide.y + 12, w: 260, h: 40 }],
      ["actions", { x: wide.x + wide.w - 300, y: wide.y + 12, w: 280, h: 40 }],
      ["tools", { x: wide.x + 520, y: wide.y + wide.h - 90, w: 400, h: 70 }],
      ["status", { x: wide.x + wide.w - 180, y: wide.y + wide.h - 60, w: 160, h: 32 }],
    ];
    const small = card(700, 500);
    const floats = homes.map(([id, h]) => input(id, h));
    const out = resolveFloats({ card: small, margin: MARGIN, floats });
    expect(out.size).toBe(4);
    for (const f of floats) expect(inside(moved(f, out.get(f.id)!), small)).toBe(true);
  });

  it("is a no-op for a float already inside and clear", () => {
    const c = card(1440);
    const f = input("addr", { x: c.x + 20, y: c.y + 20, w: 200, h: 40 });
    expect(resolveFloats({ card: c, margin: MARGIN, floats: [f] }).get("addr")).toEqual({ dx: 0, dy: 0 });
  });

  it("moves the status chip off a tools panel that grew, and the panel stays put", () => {
    const c = card(1440);
    const chip = input("status", { x: c.x + 560, y: c.y + c.h - 120, w: 180, h: 32 });
    const tallPanel = input("tools", { x: c.x + 520, y: c.y + c.h - 190, w: 400, h: 170 });
    const out = resolveFloats({ card: c, margin: MARGIN, floats: [chip, tallPanel] });
    expect(out.get("tools")).toEqual({ dx: 0, dy: 0 });
    const panel = moved(tallPanel, out.get("tools")!);
    const chipNow = moved(chip, out.get("status")!);
    expect(out.get("status")).not.toEqual({ dx: 0, dy: 0 });
    expect(overlaps(chipNow, panel)).toBe(false);
    expect(inside(chipNow, c)).toBe(true);
    // the margin is kept between them, not just touching
    const gap = Math.max(chipNow.x - (panel.x + panel.w), panel.x - (chipNow.x + chipNow.w), chipNow.y - (panel.y + panel.h), panel.y - (chipNow.y + chipNow.h));
    expect(gap).toBeGreaterThanOrEqual(MARGIN - 1e-6);
  });

  it("gives the higher priority the place regardless of input order", () => {
    const c = card(1440);
    const a = input("status", { x: c.x + 500, y: c.y + 500, w: 100, h: 40 });
    const b = input("tools", { x: c.x + 500, y: c.y + 500, w: 100, h: 40 });
    const out = resolveFloats({ card: c, margin: MARGIN, floats: [a, b] });
    expect(out.get("tools")).toEqual({ dx: 0, dy: 0 });
    expect(out.get("status")).not.toEqual({ dx: 0, dy: 0 });
  });

  it("returns the least-covering place, without throwing, when no clear place exists", () => {
    const c = card(300, 200);
    const wall = input("tools", { x: c.x + 10, y: c.y + 10, w: 280, h: 180 });
    const chip = input("status", { x: c.x + 100, y: c.y + 80, w: 100, h: 30 });
    let out: ReturnType<typeof resolveFloats> | undefined;
    expect(() => (out = resolveFloats({ card: c, margin: MARGIN, floats: [wall, chip] }))).not.toThrow();
    const chipNow = moved(chip, out!.get("status")!);
    expect(inside(chipNow, c)).toBe(true);
    expect(out!.get("tools")).toEqual({ dx: 0, dy: 0 });
  });

  it("keeps the top-left of a float larger than the card on the card's (inset by the margin)", () => {
    const c = card(300, 200);
    const big = input("panel", { x: c.x + 50, y: c.y + 50, w: 500, h: 400 });
    const out = resolveFloats({ card: c, margin: MARGIN, floats: [big] });
    const r = moved(big, out.get("panel")!);
    expect(r.x).toBe(c.x + MARGIN);
    expect(r.y).toBe(c.y + MARGIN);
    expect(r.w).toBe(500);
  });

  it("does not push a user-anchored float clear of another one, only clamps it", () => {
    const c = card(1440);
    const panel = input("tools", { x: c.x + 520, y: c.y + c.h - 90, w: 400, h: 70 });
    const home = { x: c.x + 10, y: c.y + 10, w: 160, h: 32 };
    // dropped right on top of the panel
    const dropped = toAnchor({ x: c.x + 600, y: c.y + c.h - 80, w: 160, h: 32 }, c);
    const chip = input("status", home, dropped);
    const out = resolveFloats({ card: c, margin: MARGIN, floats: [panel, chip] });
    const chipNow = moved(chip, out.get("status")!);
    expect(chipNow).toEqual(fromAnchor(dropped, { w: 160, h: 32 }, c));
    expect(overlaps(chipNow, moved(panel, out.get("tools")!))).toBe(true);
    // an anchor outside the card is clamped in
    const out2 = resolveFloats({ card: c, margin: MARGIN, floats: [input("status", home, { corner: "br", x: -50, y: -50 })] });
    expect(inside(moved(input("status", home), out2.get("status")!), c)).toBe(true);
  });
});

describe("the small phone's place", () => {
  // the card of a 1440 x 900 window with the sidebar open, and the homes of studio.css
  const c: Rect = { x: 288, y: 10, w: 1142, h: 880 };
  const kept: Rect = { x: c.x + 14, y: c.y + 12, w: 54, h: 114 };
  const beside = kept.x + kept.w + MARGIN;
  const dock = input("tools", { x: c.x + 14, y: c.y + 226, w: 54, h: 428 });
  const pdfbar = input("pdfbar", { x: c.x + 14, y: c.y + 12, w: 420, h: 30 });
  const find = input("find", { x: c.x + 14, y: c.y + 50, w: 300, h: 30 });
  const addr = input("addr", { x: c.x + c.w - 44, y: c.y + 12, w: 30, h: 170 });
  const actions = input("actions", { x: c.x + c.w - 44, y: c.y + 190, w: 30, h: 150 });
  const all = [addr, actions, pdfbar, find, dock];
  const place = (floats: FloatInput[], at = kept, on = c) => {
    const out = resolveFloats({ card: on, margin: MARGIN, floats, kept: at });
    return { rect: (f: FloatInput) => moved(f, out.get(f.id)!), covered: isCovered(at, floats, out) };
  };

  it("moves the PDF bar and the find bar to its right, at their own heights, and nothing else", () => {
    const { rect, covered } = place(all);
    expect(rect(pdfbar)).toEqual({ ...pdfbar.home, x: beside });
    expect(rect(find)).toEqual({ ...find.home, x: beside });
    for (const f of [addr, actions, dock]) expect(rect(f)).toEqual(f.home);
    expect(covered).toBe(false);
  });

  it("pushes a whole row on in a low window, in its order and without a gap lost", () => {
    const low: Rect = { x: 288, y: 10, w: 982, h: 590 };
    const a = input("addr", { x: low.x + 14, y: low.y + 12, w: 200, h: 30 });
    const b = input("actions", { x: low.x + 222, y: low.y + 12, w: 260, h: 30 });
    const flat = input("tools", { x: low.x + 280, y: low.y + 524, w: 420, h: 50 });
    const { rect } = place([a, b, flat], { ...kept, x: low.x + 14, y: low.y + 12 }, low);
    expect(rect(a)).toEqual({ ...a.home, x: low.x + 76 });
    expect(rect(b)).toEqual({ ...b.home, x: low.x + 76 + 200 + MARGIN });
    expect(rect(flat)).toEqual(flat.home);
  });

  it("leaves a float the visitor dropped on it, and says that it is covered", () => {
    const dropped = input("status", { x: c.x + 1000, y: c.y + 800, w: 54, h: 150 }, { corner: "tl", x: 20, y: 40 });
    const { rect, covered } = place([...all, dropped]);
    expect(rect(dropped)).toMatchObject({ x: c.x + 20, y: c.y + 40 });
    expect(covered).toBe(true);
    // dropped elsewhere, the place is free again
    expect(place([...all, { ...dropped, anchor: { corner: "tl", x: 300, y: 300 } }]).covered).toBe(false);
  });

  it("does not move the dock, however close the phone comes, nor a float the visitor placed", () => {
    const close = { ...kept, h: 210 };
    expect(place(all, close).rect(dock)).toEqual(dock.home);
    const own = { ...pdfbar, anchor: { corner: "tl", x: 14, y: 12 } as Anchor };
    expect(homesBeside([own], kept, MARGIN).size).toBe(0);
  });

  it("changes nothing when there is no phone", () => {
    const out = resolveFloats({ card: c, margin: MARGIN, floats: all });
    for (const f of all) expect(out.get(f.id)).toEqual({ dx: 0, dy: 0 });
  });
});

describe("the floating line and the status chip in a low window", () => {
  // the homes of studio.css in a window under 621 px high; the sizes as measured in a 1280 x 600 one
  const scene = (w: number, h: number, chipW = 338, anchor?: Anchor) => {
    const c: Rect = { x: 288, y: 10, w, h };
    const dock = input("tools", { x: c.x + (w - 475) / 2, y: c.y + h - 70, w: 475, h: 54 });
    const chip = input("status", { x: c.x + 14, y: c.y + h - 44, w: chipW, h: 30 }, anchor);
    const lineW = Math.min(400, w - 24);
    const home: Rect = { x: c.x + (w - lineW) / 2, y: c.y + h - 118, w: lineW, h: 38 };
    const floats = [dock, chip];
    const offsets = resolveFloats({ card: c, margin: MARGIN, floats, line: home });
    return { c, dock, home, chip: moved(chip, offsets.get("status")!), line: placeLine({ line: home, card: c, margin: MARGIN, floats, offsets }) };
  };
  const apart = (a: Rect, b: Rect) => !overlaps({ x: a.x - 7.9, y: a.y - 7.9, w: a.w + 15.8, h: a.h + 15.8 }, b);

  // cards: a 641 px window, a lying iphone and android, 1280 px with the sidebar at its widest, open and closed
  it.each([625, 776, 847, 790, 982, 1260])("have their own places in a card %i px wide, chip narrow or wide", (w) => {
    for (const chipW of [300, 338, 420]) {
      const s = scene(w, 336, chipW);
      expect(apart(s.chip, s.line)).toBe(true);
      expect(apart(s.chip, s.dock.home)).toBe(true);
      expect(inside(s.chip, s.c) && inside(s.line, s.c)).toBe(true);
      expect(s.line.w).toBeGreaterThanOrEqual(180);
    }
  });

  it("overlapped before: the dock pushes the chip up into the line's row, in a real window as in the phone", () => {
    for (const w of [776, 982]) expect(overlaps(scene(w, 336).chip, scene(w, 336).home)).toBe(true);
  });

  it("the line moves aside at its full width where the card has it, else it is shorter", () => {
    expect(scene(982, 580).line).toMatchObject({ x: scene(982, 580).home.x + 80, w: 400 });
    const small = scene(625, 336);
    expect(small.line.w).toBeLessThan(400);
    expect(small.line.x + small.line.w).toBe(small.c.x + small.c.w - MARGIN);
  });

  it("its buttons stay where they are when the chip gets a few px wider", () => {
    expect(scene(982, 580, 341).line).toEqual(scene(982, 580, 338).line);
  });

  it("stays at home where the chip is out of its row, and under a chip the visitor dropped on it", () => {
    const wide = scene(1500, 580);
    expect(wide.line).toEqual(wide.home);
    const own = scene(982, 580, 338, { corner: "bl", x: 300, y: 84 });
    expect(own.line).toEqual(own.home);
    expect(overlaps(own.chip, own.line)).toBe(true);
  });
});

describe("popupRect (ABOVE_CENTRE)", () => {
  const viewport: Rect = { x: 0, y: 0, w: 1440, h: 900 };
  const size = { w: 200, h: 120 };

  it("sits centred above the swatch, 6 px clear of it", () => {
    expect(ABOVE_CENTRE.flip && ABOVE_CENTRE.slide && ABOVE_CENTRE.resize).toBe(true);
    const sw: Rect = { x: 700, y: 600, w: 30, h: 30 };
    expect(popupRect(sw, size, viewport)).toEqual({ x: 715 - 100, y: 600 - 6 - 120, ...size });
  });

  it("flips below when there is no room above", () => {
    const sw: Rect = { x: 700, y: 40, w: 30, h: 30 };
    expect(popupRect(sw, size, viewport)).toEqual({ x: 615, y: 70 + 6, ...size });
  });

  it("slides to stay on screen at the left and right edges", () => {
    const left = popupRect({ x: 4, y: 600, w: 30, h: 30 }, size, viewport);
    expect(left.x).toBe(0);
    expect(left.y).toBe(474);
    const right = popupRect({ x: 1410, y: 600, w: 30, h: 30 }, size, viewport);
    expect(right.x + right.w).toBe(1440);
    expect(right.y).toBe(474);
  });

  it("shrinks to the viewport when bigger than it", () => {
    const r = popupRect({ x: 100, y: 300, w: 30, h: 30 }, { w: 2000, h: 1500 }, { x: 0, y: 0, w: 390, h: 800 });
    expect(r.w).toBeLessThanOrEqual(390);
    expect(r.h).toBeLessThanOrEqual(800);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
  });
});

describe("popupRect (LEFT_CENTRE, the popover of a vertical dock)", () => {
  const viewport: Rect = { x: 0, y: 0, w: 1440, h: 900 };
  const size = { w: 250, h: 200 };

  it("sits centred beside the chip on its left, 10 px clear of it", () => {
    const chip: Rect = { x: 1300, y: 400, w: 42, h: 60 };
    expect(popupRect(chip, size, viewport, LEFT_CENTRE)).toEqual({ x: 1300 - 10 - 250, y: 430 - 100, ...size });
  });

  it("flips to the right of a dock that stands at the left edge", () => {
    const chip: Rect = { x: 20, y: 400, w: 42, h: 60 };
    expect(popupRect(chip, size, viewport, LEFT_CENTRE)).toEqual({ x: 62 + 10, y: 430 - 100, ...size });
  });

  it("slides down into the viewport near the top and bottom", () => {
    const top = popupRect({ x: 1300, y: 20, w: 42, h: 60 }, size, viewport, LEFT_CENTRE);
    expect(top.y).toBe(0);
    const bottom = popupRect({ x: 1300, y: 840, w: 42, h: 60 }, size, viewport, LEFT_CENTRE);
    expect(bottom.y + bottom.h).toBe(900);
  });

  it("ABOVE_CHIP keeps 10 px above a horizontal bar's chip", () => {
    const chip: Rect = { x: 900, y: 800, w: 100, h: 40 };
    expect(popupRect(chip, { w: 300, h: 56 }, viewport, ABOVE_CHIP)).toEqual({ x: 950 - 150, y: 800 - 10 - 56, w: 300, h: 56 });
  });
});

describe("store", () => {
  const good: Anchor = { corner: "br", x: 24, y: 16 };

  it("keeps well-formed anchors", () => {
    expect(parseStore({ v: 1, anchors: { tools: good, status: { corner: "tl", x: 0, y: 8 } } })).toEqual({
      v: 1,
      anchors: { tools: good, status: { corner: "tl", x: 0, y: 8 } },
    });
  });

  it("drops bad data: unknown ids, bad shapes, non-finite numbers, other versions", () => {
    const parsed = parseStore({
      v: 1,
      anchors: {
        tools: good,
        nope: good,
        addr: { corner: "middle", x: 1, y: 2 },
        actions: { corner: "tl", x: Number.NaN, y: 2 },
        pdfbar: { corner: "tl", x: 1, y: Infinity },
        find: { corner: "tl", x: "1", y: 2 },
        status: null,
        panel: [1, 2],
      },
    });
    expect(parsed).toEqual({ v: 1, anchors: { tools: good } });
    for (const junk of [null, undefined, 7, "x", [], { v: 2, anchors: { tools: good } }, { v: 1 }, { v: 1, anchors: [good] }]) {
      expect(parseStore(junk)).toEqual({ v: 1, anchors: {} });
    }
  });

  it("drops the old { key: [dx, dy] } shape, so those floats fall back to home", () => {
    expect(parseStore({ addr: [10, 20], tools: [-4, 0], status: [1, 1] })).toEqual({ v: 1, anchors: {} });
  });

  it("serialises and parses back", () => {
    const anchors = { tools: good };
    expect(parseStore(JSON.parse(JSON.stringify(serializeStore(anchors))))).toEqual({ v: 1, anchors });
    expect(FLOAT_IDS.every((id) => typeof FLOAT_PRIORITY[id] === "number")).toBe(true);
  });
});
