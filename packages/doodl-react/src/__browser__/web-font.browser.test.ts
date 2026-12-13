/**
 * A web font that arrives after the text that uses it was painted. The canvas repaints only what changed, so
 * no later frame would cure the text by chance: the page view does it when the font has loaded.
 */
import { createDoodl, registerBuiltinShapes, type Doodl, type DrawShape } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

registerBuiltinShapes();

/** A TrueType font made for this test: each ASCII character is a filled box, 2 em wide and 0.8 em high */
const BOXES = [
  "AAEAAAAKAIAAAwAgT1MvMoD+T08AAACsAAAAYGNtYXAAXwGeAAABDAAAAOpnbHlmCEQhSAAAAfgAAABIaGVhZGbmRAUAAAJAAAAA",
  "NmhoZWEK8gcLAAACeAAAACRobXR4D6AAAAAAApwAAAAIbG9jYQAkABIAAAKkAAAABm1heHAABAAFAAACrAAAACBuYW1lAIMEzQAA",
  "AswAAAAYcG9zdAADAAAAAALkAAAAIAAEB9ABkAAFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "AAAAAABCb3ggAEAAIAB+AyD/OAAAAyAAyAAAAAEAAAAAAfQDIAAAACAAAQAAAAEAAwABAAAADAAEAN4AAAAEAAQAAQAAAH7//wAA",
  "ACD//wAAAAEABAAAAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEA",
  "AQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQAB",
  "AAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQABAAEAAQAAAAEAAAAAB9ADIAADAAABAQEBAAAA",
  "AAfQAAAAAAMgAAD84AAAAAEAAAAAB9ADIAADAAABAQEBAAAAAAfQAAAAAAMgAAD84AAAAAEAAAABAAAAAAAAXw889QADA+gAAAAA",
  "AAAAAAAAAAAAAAAAAAAAAAfQAyAAAAAIAAIAAAAAAAAAAQAAAyD/OAAAB9AAAAAAB9AAAQAAAAAAAAAAAAAAAAAAAAIH0AAAB9AA",
  "AAAAABIAJAAAAAEAAAACAAQAAQAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAABABIAAwABBAkAAQAGAAAAQgBvAHgAAwAAAAAAAAAA",
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==",
].join("");
const bytes = (): ArrayBuffer => Uint8Array.from(atob(BOXES), (c) => c.charCodeAt(0)).buffer;

const SIZE = 20;
const TEXT = "iiii";
/** Where the text's last box is, and no fallback font reaches (4 characters of 2 em) */
const END = { x: 30 + SIZE * 7, y: 60 };

let canvas: HTMLCanvasElement;
let doodl: Doodl;
let faces: FontFace[];
let urls: string[];
let paints: number;
let family = 0;

beforeEach(() => {
  faces = [];
  urls = [];
  paints = 0;
  canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 200;
  canvas.style.cssText = "position:fixed;left:0;top:0";
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect = (...args) => {
    paints++;
    CanvasRenderingContext2D.prototype.clearRect.apply(ctx, args);
  };
  doodl = createDoodl(canvas);
});

afterEach(() => {
  doodl.destroy();
  canvas.remove();
  for (const face of faces) document.fonts.delete(face);
  for (const url of urls) URL.revokeObjectURL(url);
});

const frames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

/** A font of its own name, read from a file: nothing has loaded it yet */
function fontFile(data: BlobPart): FontFace {
  const url = URL.createObjectURL(new Blob([data]));
  urls.push(url);
  const face = new FontFace(`Boxes ${++family}`, `url(${url})`);
  faces.push(face);
  return face;
}

const text = (face: FontFace): DrawShape =>
  ({
    id: "t",
    type: "text",
    x: 30,
    y: 60,
    text: TEXT,
    fontSize: SIZE,
    fontFamily: `"${face.family.replace(/"/g, "")}", sans-serif`,
    style: { fill: "#000", stroke: "none", strokeWidth: 0 },
  }) as DrawShape;
const rect = { id: "r", type: "rect", x: 300, y: 150, width: 40, height: 30, style: { fill: "#c00" } } as DrawShape;

const inkAt = (x: number, y: number): number => canvas.getContext("2d")!.getImageData(x, y, 1, 1).data[3]!;
/** Painted pixels in the upper part of the canvas, where the text was */
const ink = (): number =>
  canvas
    .getContext("2d")!
    .getImageData(0, 0, 400, 120)
    .data.filter((value, i) => i % 4 === 3 && value > 0).length;

function press(x: number, y: number): void {
  const init = { clientX: x, clientY: y, buttons: 1, bubbles: true };
  canvas.dispatchEvent(new MouseEvent("mousedown", init));
  window.dispatchEvent(new MouseEvent("mouseup", init));
}

/** The first row with paint where the font's last box is, if any */
const boxRow = (): number | undefined =>
  [...Array(80).keys()].map((i) => 30 + i).find((at) => inkAt(END.x, at) > 250);

/** The box of the font that the press and the pixels are checked in */
function expectBoxes(): void {
  const y = boxRow();
  expect(y, "the last character is a box").toBeDefined();
  END.y = y! + 4;
}

describe("a web font that arrives after the text was painted", () => {
  it("the text is painted, hit and removed as the font has it, with no call and no other change", async () => {
    const face = fontFile(bytes());
    doodl.setShapes([text(face), rect]);
    await frames();
    expect(ink(), "painted in the fallback font").toBeGreaterThan(0);
    expect(boxRow()).toBeUndefined();

    document.fonts.add(face);
    await face.load();
    await frames();
    expectBoxes();
    press(END.x, END.y);
    expect(doodl.getSelectedIds()).toEqual(["t"]);
    doodl.deselectAll();
    await frames();

    doodl.removeShape("t");
    await frames();
    expect(ink(), "nothing of it stays behind").toBe(0);
  });

  it("a load that the text's own measuring or painting starts ends in the font, and in no endless repainting", async () => {
    const face = fontFile(bytes());
    document.fonts.add(face);
    expect(face.status).toBe("unloaded");
    doodl.setShapes([text(face), rect]);
    await frames();
    await face.loaded;
    await frames();
    expectBoxes();
    const before = paints;
    await frames(10);
    expect(paints).toBe(before);
  });

  it("a font added when it was loaded already shows at the next frame, whatever asks for it", async () => {
    const face = new FontFace(`Boxes ${++family}`, bytes());
    faces.push(face);
    doodl.setShapes([text(face), rect]);
    await frames();
    const move = async (updates: object): Promise<void> => {
      doodl.updateShape("r", updates as Partial<DrawShape>);
      await frames();
    };
    await move({ x: 310 });
    await face.load();
    document.fonts.add(face); // fires nothing
    await move({ x: 320 });
    expectBoxes();
    // A region at the text's end, past where the fallback font ended, still has the text in it
    await move({ x: END.x - 5, y: 40, width: 4, height: 4 });
    await move({ x: 320, y: 150 });
    expectBoxes();
    doodl.removeShape("t");
    await frames();
    expect(ink(), "nothing of it stays behind").toBe(0);
  });

  it("text that was deleted comes back by undo as the font has it", async () => {
    const face = fontFile(bytes());
    document.fonts.add(face);
    doodl.setShapes([text(face), rect]);
    doodl.getAllShapes();
    doodl.select(["t"]);
    doodl.deleteSelected();
    await frames();
    await face.load();
    await frames();
    doodl.undo();
    doodl.deselectAll();
    await frames();
    expectBoxes();
    doodl.removeShape("t");
    await frames();
    expect(ink()).toBe(0);
  });

  it("a font that fails leads to no endless repainting", async () => {
    const face = fontFile("not a font");
    document.fonts.add(face);
    doodl.setShapes([text(face), rect]);
    await frames();
    await face.loaded.catch(() => undefined);
    await frames();
    expect(face.status).toBe("error");
    expect(ink(), "the fallback font").toBeGreaterThan(0);
    const before = paints;
    await frames(10);
    expect(paints).toBe(before);
  });

  it("a page without text, and a destroyed one, paint nothing for it", async () => {
    const listening = new Set<unknown>();
    const { addEventListener, removeEventListener } = document.fonts;
    document.fonts.addEventListener = (type: string, listener: EventListener) => {
      listening.add(listener);
      addEventListener.call(document.fonts, type, listener);
    };
    document.fonts.removeEventListener = (type: string, listener: EventListener) => {
      listening.delete(listener);
      removeEventListener.call(document.fonts, type, listener);
    };
    const other = createDoodl(document.createElement("canvas"));
    expect(listening.size).toBe(1);
    other.destroy();
    expect(listening.size, "the listener goes with the view").toBe(0);
    document.fonts.addEventListener = addEventListener;
    document.fonts.removeEventListener = removeEventListener;

    doodl.setShapes([rect]);
    await frames();
    const before = paints;
    const first = fontFile(bytes());
    document.fonts.add(first);
    await first.load();
    await frames();
    expect(paints).toBe(before);

    const second = fontFile(bytes());
    document.fonts.add(second);
    doodl.setShapes([text(second)]);
    doodl.destroy();
    await second.load();
    await frames();
    expect(paints).toBe(before);
  });
});
