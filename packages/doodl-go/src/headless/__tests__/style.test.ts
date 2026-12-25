// @vitest-environment jsdom
/** Property 2: a style goes to the selected marks or to the tool, never to both, and never leaves what no one can see. */
import { ANNOTATION_TOOL_DEFINITIONS, type AnnotationShape, type AnnotationToolId } from "@n-uf/doodl-react";
import { createEllipse, createFreehand, createLine, createPolygon, createRect, createText, createTextMarkup } from "@n-uf/doodl/shapes";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { FOLIO_MARKUP_TINTS, FOLIO_TOOL_SECTIONS, getDefaultToolStyle } from "../palette";
import { useStudioController } from "../studio-controller";
import { sanitizeStylePatch, useToolProperties } from "../tool-properties";
import type { ToolStylePatch } from "../types";
import { createPages, fakePdfMode, renderHook } from "./harness";
import { forAll, type Random } from "./random";

const TOOLS: readonly AnnotationToolId[] = ANNOTATION_TOOL_DEFINITIONS.map(({ id }) => id);
const CLOSED = ["rect", "ellipse", "polygon"];
const box = { x: 5, y: 5, width: 20, height: 10 };
const points = [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 5, y: 9 }];

/** As the rule is written, apart from the code. */
const isDegenerate = ({ fill, stroke, strokeWidth = 2 }: ToolStylePatch): boolean =>
  (fill ?? "none") === "none" && ((stroke ?? "none") === "none" || strokeWidth <= 0);

function randomPatch(random: Random): ToolStylePatch {
  const colors = ["none", "none", "#111111", "#222222"];
  return {
    ...(random.chance(0.5) && { fill: random.pick(colors) }),
    ...(random.chance(0.5) && { stroke: random.pick(colors) }),
    ...(random.chance(0.4) && { strokeWidth: random.pick([0, 0, -1, 1, 4]) }),
    ...(random.chance(0.3) && { fillOpacity: random.int(1, 10) / 10 }),
    ...(random.chance(0.2) && { fontSize: random.int(-1, 40) }),
    ...(random.chance(0.2) && { fontFamily: random.pick(["serif", "mono"]) }),
  };
}

const randomShape = (random: Random, id: string): AnnotationShape => {
  const locked = random.chance(0.1) || undefined;
  return random.pick<() => AnnotationShape>([
    () => createRect({ id, locked, ...box }),
    () => createEllipse({ id, locked, cx: 9, cy: 9, rx: 5, ry: 5 }),
    () => createPolygon({ id, locked, points }),
    () => createLine({ id, locked, start: points[0]!, end: points[2]! }),
    () => createFreehand({ id, locked, points, closed: random.chance(0.5) }),
    () => createText({ id, locked, text: "Note", x: 3, y: 3, fontSize: 12, fontFamily: "sans-serif" }),
    () => createTextMarkup({ id, locked, kind: random.pick(["highlight", "underline"] as const), rects: [box], text: "word" }),
  ])();
};

describe("Property 2: where a style goes", () => {
  it("never makes a closed shape that has neither a fill nor a stroke", () => {
    let refused = 0;
    forAll(3000, (random) => {
      const kind = random.pick(CLOSED);
      let style: ToolStylePatch = { fill: "#fff", stroke: "#000", strokeWidth: 1 };
      for (let i = 0; i < 6; i++) {
        const patch = randomPatch(random);
        const safe = sanitizeStylePatch(style, patch, kind);
        // It takes away and never makes up, and it leaves a patch alone that does no harm
        for (const [field, value] of Object.entries(safe)) {
          if (value !== patch[field as keyof ToolStylePatch]) {
            throw new Error(`sanitizeStylePatch altered ${field}: ${String(value)} !== ${String(patch[field as keyof ToolStylePatch])}`);
          }
        }
        if (isDegenerate({ ...style, ...patch })) refused++;
        else if (safe !== patch) throw new Error(`sanitizeStylePatch copied safe patch for ${kind}`);
        style = { ...style, ...safe };
        if (isDegenerate(style)) throw new Error(`degenerate style produced for ${kind}: ${JSON.stringify(style)}`);
      }
    });
    expect(refused).toBeGreaterThan(500);
  }, 30_000);

  it("keeps the last paint, whichever of the two is taken away last", () => {
    expect(sanitizeStylePatch({ fill: "#fff", stroke: "none" }, { fill: "none", fillOpacity: 0.5 }, "rect")).toEqual({ fillOpacity: 0.5 });
    expect(sanitizeStylePatch({ fill: "none", stroke: "#000" }, { strokeWidth: 0 }, "ellipse")).toEqual({});
    expect(sanitizeStylePatch({ fill: "#fff", stroke: "#000" }, { fill: "none", stroke: "none" }, "polygon")).toEqual({ stroke: "none" });
    // A line shows by its stroke alone
    expect(sanitizeStylePatch({ fill: "#fff", stroke: "#000" }, { stroke: "none" }, "line")).toEqual({});
  });

  it("changes the selected marks or the tool", () => {
    forAll(220, (random) => {
      const studio = renderHook(useStudioController, { pdf: fakePdfMode(["1"]), palettePreset: random.pick(["folio", "classic"] as const) });
      const { doc } = studio.now;
      const shapes = Array.from({ length: 6 }, (_, i) => randomShape(random, `s${i}`));
      act(() => void doc.transact("Load", (tx) => shapes.forEach((shape) => tx.add("1", shape)), { recordHistory: false }));
      const strip = renderHook(({ controller }) => useToolProperties(controller.doc, controller), { controller: studio.now });

      for (let i = 0; i < 12; i++) {
        act(() => {
          if (random.chance(0.4)) studio.now.setTool(random.pick(TOOLS));
          if (random.chance(0.6)) doc.select(random.some(shapes, random.pick([0, 0.4])).map(({ id }) => id));
        });
        strip.render({ controller: studio.now });
        const { tool, getToolStyle, history } = studio.now;
        const selected = new Set(doc.getSelection().ids);
        const pages = doc.getSnapshot().pages;
        const before = new Map(shapes.map(({ id }) => [id, doc.getShape(id)!]));
        const presets = new Map(TOOLS.map((id) => [id, getToolStyle(id)]));
        const patch = randomPatch(random);
        expect(strip.now.target).toBe(selected.size ? "selection" : "tool");
        let isDone = false;
        act(() => {
          isDone = strip.now.set(patch);
        });

        const after = studio.now;
        if (selected.size) {
          expect(new Map(TOOLS.map((id) => [id, after.getToolStyle(id)]))).toEqual(presets);
          for (const [id, was] of before) {
            const is = doc.getShape(id)!;
            if (!selected.has(id) || was.locked) expect(is).toBe(was);
            // Of the mark only the style, and a text's font
            const { style: _is, ...rest } = is;
            const { style: _was, ...own } = was;
            if (was.type !== "text") expect(rest).toEqual(own);
          }
          expect(isDone).toBe(doc.getSnapshot().pages !== pages);
          expect(after.history.canUndo).toBe(history.canUndo || isDone);
          if (isDone) {
            act(() => void after.undo());
            for (const [id, was] of before) expect(doc.getShape(id)).toEqual(was);
            act(() => void after.redo());
          }
        } else {
          expect(doc.getSnapshot().pages).toBe(pages);
          expect(after.history).toBe(history);
          for (const id of TOOLS) if (id !== tool) expect(after.getToolStyle(id)).toEqual(presets.get(id));
          // The tool draws with what it remembers, in both documents
          for (const mode of ["pdf", "text"] as const) expect(after.getDocument(mode)!.getSnapshot().style).toEqual(after.getToolStyle(tool).style);
        }
        for (const id of CLOSED) expect(isDegenerate(after.getToolStyle(id as AnnotationToolId).style)).toBe(false);
        for (const shape of doc.getPageSnapshot("1")) if (CLOSED.includes(shape.type)) expect(isDegenerate(shape.style)).toBe(false);
      }
      strip.unmount();
      studio.unmount();
    });
  }, 60_000);
});

describe("the controls of a tool or a mark", () => {
  const strip = (tool: AnnotationToolId, shapes: readonly AnnotationShape[] = []) => {
    const doc = createPages(["1"]);
    doc.setTool(tool);
    doc.transact("Load", (tx) => {
      shapes.forEach((shape) => tx.add("1", shape));
      tx.select(shapes.map(({ id }) => id));
    });
    return { doc, hook: renderHook(() => useToolProperties(doc), {}) };
  };

  it("are those it has a use for, and none for the erasers", () => {
    const of = (tool: AnnotationToolId): string => [...strip(tool).hook.now.properties].join(" ");
    expect(["select", "eraser", "text-erase"].map((tool) => of(tool as AnnotationToolId))).toEqual(["", "", ""]);
    expect(of("rect")).toBe("fill fillOpacity stroke strokeWidth");
    expect(of("arrow")).toBe("stroke strokeWidth");
    expect(of("text")).toBe("fill fillOpacity fontFamily fontSize");
    expect(of("text-highlight")).toBe("fill fillOpacity markerLook");
    expect(of("highlighter")).toBe("fill fillOpacity");
  });

  it("tell what several marks do not agree on, each from those that have it", () => {
    const { hook } = strip("select", [
      createLine({ id: "a", start: points[0]!, end: points[1]!, style: { fill: "#bad", stroke: "#111", strokeWidth: 2 } }),
      createRect({ id: "b", ...box, style: { fill: "#fff", stroke: "#222", strokeWidth: 2 } }),
      createText({ id: "c", x: 1, y: 1, text: "Note", fontSize: 12, fontFamily: "serif", style: { fill: "#fff" } }),
    ]);
    expect(hook.now.style).toMatchObject({ fill: "#fff", stroke: "#111", strokeWidth: 2 });
    expect([...hook.now.mixed]).toEqual(["stroke"]);
    expect(hook.now.textStyle).toMatchObject({ fontSize: 12, fontFamily: "serif", fontWeight: "normal" });
    expect(hook.now.properties.has("arrange")).toBe(true);
  });

  it("make one step of a slider's moves, and set a text's font and colour", () => {
    const { doc, hook } = strip("select", [createText({ id: "c", x: 1, y: 1, text: "Note", fontSize: 12, fontFamily: "serif" })]);
    act(() => doc.clearHistory());
    for (const fontSize of [14, 16, 18]) act(() => void hook.now.set({ fontSize, fill: "#123456" }, { coalesceKey: "size" }));
    expect(doc.getShape("c")).toMatchObject({ fontSize: 18, style: { fill: "#123456" } });
    act(() => void doc.undo());
    expect(doc.getShape("c")).toMatchObject({ fontSize: 12 });
    expect(doc.canUndo()).toBe(false);
  });

  it("give new text its colour and opacity through the text style", () => {
    const { doc, hook } = strip("text");
    act(() => doc.setTextStyle({ color: "#abc" }));
    expect(hook.now.style.fill).toBe("#abc");
    act(() => void hook.now.set({ fill: "#123", fillOpacity: 0.4, fontSize: 30 }));
    expect(doc.getSnapshot().textStyle).toMatchObject({ opacity: 0.4, fontSize: 30, color: undefined });
    expect(hook.now.style).toMatchObject({ fill: "#123", fillOpacity: 0.4 });
  });
});

describe("Folio's tools", () => {
  it("are all fifteen in both modes, markup first in a PDF and shapes first on a sheet", () => {
    for (const sections of Object.values(FOLIO_TOOL_SECTIONS)) expect(sections.flatMap(({ tools }) => tools).sort()).toEqual([...TOOLS].sort());
    expect(FOLIO_TOOL_SECTIONS.pdf.map(({ label }) => label)).toEqual(["Select", "Text markup", "Ink and notes", "Shapes"]);
    expect(FOLIO_TOOL_SECTIONS.text.map(({ label }) => label)).toEqual(["Select", "Shapes", "Ink and notes", "Text markup"]);
  });

  it("each begin with a style that shows", () => {
    for (const preset of ["folio", "classic"] as const) for (const tool of TOOLS) expect(isDegenerate(getDefaultToolStyle(tool, preset)), `${preset} ${tool}`).toBe(false);
  });

  it("give every markup tint a colour that shows under multiply on paper", () => {
    for (const { name, value } of FOLIO_MARKUP_TINTS) {
      expect(value.toLowerCase(), name).not.toBe("#ffffff");
    }
  });
});
