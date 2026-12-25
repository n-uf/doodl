import { describe, expect, it } from "vitest";
import type { CursorName } from "../contracts";
import { CURSORS, cursorToCss } from "../kernel/cursors";

const NAMES = Object.keys(CURSORS) as CursorName[];

/** What is in a cursor of ours: the picture, its hotspot and the browser's own cursor. */
function read(css: string) {
  const [, data, x, y, system] = /^url\("data:image\/svg\+xml,([^"]*)"\) (\d+) (\d+), (\w+)$/.exec(css)!;
  return { svg: decodeURIComponent(data!), x: Number(x), y: Number(y), system };
}

describe("the drawings", () => {
  it("are there for the twelve tools", () => {
    expect(NAMES).toEqual(["select", "rect", "ellipse", "line", "arrow", "freehand", "highlighter", "polygon", "text", "eraser", "text-markup", "text-erase"]);
  });

  it.each(NAMES)("%s: 24 by 24, a whole-pixel hotspot on the point it draws, the browser's own cursor after it", (name) => {
    const cursor = CURSORS[name];
    const [x, y] = cursor.hotspot;
    expect(cursor.viewBox).toBe(24);
    for (const at of [x, y]) {
      expect(Number.isInteger(at)).toBe(true);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(24);
    }
    const svg = cursor.svg("red");
    const { system } = read(cursorToCss(cursor));
    // a line runs through the middle of the hotspot's pixel, so it is half a pixel further
    if (name === "select") expect(svg).toContain(`M${x + 0.5} ${y + 0.5}L`);
    else if (name === "freehand" || name === "eraser") expect(svg).toContain(`M${x - 3} ${y}a3 3 0 1 0 6 0a3 3 0 1 0-6 0`);
    else if (system === "text" || name === "highlighter") expect(svg).toContain(`M${x + 0.5} ${y + 0.5 - 6}v12`);
    else expect(svg).toContain(`M${x + 0.5} ${y + 0.5 - 6}v12M${x + 0.5 - 6} ${y + 0.5}h12`);
    const texts: CursorName[] = ["text", "text-markup", "text-erase"];
    expect(system).toBe(name === "select" ? "default" : texts.includes(name) ? "text" : "crosshair");
  });

  it("look different, but for the two markers, which are one", () => {
    expect(new Set(NAMES.map((name) => CURSORS[name].svg())).size).toBe(NAMES.length - 1);
    expect(CURSORS.highlighter.svg()).toBe(CURSORS["text-markup"].svg());
  });

  it("have a light line under a dark one, for any page", () => {
    for (const name of NAMES) {
      const svg = CURSORS[name].svg();
      expect(svg.indexOf('stroke="#fff"')).toBeGreaterThan(0);
      expect(svg).toContain('stroke="#111"');
    }
  });
});

describe("the colour", () => {
  it("fills the shape, whatever a colour is written like", () => {
    for (const color of ["#e5484d", "rebeccapurple", "rgb(229 72 77 / 80%)", "hsl(0, 100%, 50%)", "none"]) {
      expect(CURSORS.rect.svg(color)).toContain(`fill="${color}"/></g>`);
      const css = cursorToCss(CURSORS.rect, color);
      expect(read(css).svg).toContain(`fill="${color}"/></g>`);
      expect(css).not.toMatch(/[<>#]/); // as Safari and Firefox want it in a url()
      expect(css).not.toMatch(/%(?![0-9A-F]{2})/);
    }
  });

  it("is blue when none is given", () => {
    for (const color of [undefined, ""]) expect(CURSORS.rect.svg(color)).toContain('fill="#3b82f6"/></g>');
  });

  it("is not taken when it could end the attribute, add an element or fetch something", () => {
    const blue = cursorToCss(CURSORS.rect);
    for (const bad of ['red"/><script>alert(1)</script>', "red' onload='x", "red<", "&quot;", "red;x", "red\\22", "url(//evil.example/x)", "URL(#a)", "red\n\"", "url\n(x)", "data:x"]) {
      expect(CURSORS.rect.svg(bad)).toBe(CURSORS.rect.svg());
      expect(cursorToCss(CURSORS.rect, bad)).toBe(blue);
    }
  });

  it("is checked for a drawing of a host's own as well", () => {
    const own = { viewBox: 24, hotspot: [1, 2], svg: (color = "black") => `<circle r="4" fill="${color}"/>` } as const;
    expect(read(cursorToCss(own, "teal"))).toMatchObject({ x: 1, y: 2, system: "default" });
    expect(read(cursorToCss(own, "teal")).svg).toContain('fill="teal"');
    expect(read(cursorToCss(own, '"/><image href="x')).svg).toContain('<circle r="4" fill="black"/>');
  });
});
