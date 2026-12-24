// @vitest-environment jsdom
// The words under an area mark are stored with it. The measuring of the text layer is left out: jsdom has no layout.
import { createAnnotationDocument, type AnnotationShape } from "@n-uf/doodl-react";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shapeTextReader, useCaptureText } from "./shape-text";

/** What lies under a mark: by where it is. */
let under = (x: number) => `words at ${x}`;
vi.mock("@n-uf/doodl/text-layer", async (original) => ({
  ...(await original<typeof import("@n-uf/doodl/text-layer")>()),
  createTextLayerIndex: (layer: HTMLElement) => ({ layer }),
  extractTextInShape: (_index: unknown, shape: { x: number }) => under(shape.x),
}));

const rect = (id: string, rest: object = {}) => ({ id, type: "rect", x: 10, y: 10, width: 20, height: 20, style: {}, ...rest }) as unknown as AnnotationShape;

let doc: ReturnType<typeof createAnnotationDocument>;
let layer: HTMLElement | null;
let root: Root;

function Capture() {
  useCaptureText(doc, () => (layer ? { layer, scale: 1 } : null));
  return null;
}

const add = (shape: AnnotationShape, origin = "user") => doc.transact("Add", (tx) => tx.add("main", shape), { origin });
const words = () => doc.getPageSnapshot("main").map((s) => s.text);

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  doc = createAnnotationDocument();
  under = (x) => `words at ${x}`;
  layer = document.createElement("div");
  layer.textContent = "some text";
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(h(Capture)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("the words under an area mark", () => {
  it("are stored with it as it is drawn, in the same step of undo", () => {
    add(rect("a"));
    expect(words()).toEqual(["words at 10"]);
    doc.undo();
    expect(words()).toEqual([]);
    doc.redo();
    expect(words()).toEqual(["words at 10"]);
  });

  it("are read again where it is moved to, also over a blank part, and not for a change of colour", () => {
    add(rect("a"));
    doc.transact("Move", (tx) => tx.update("a", (s) => ({ ...s, x: 50 })), { origin: "user" });
    expect(words()).toEqual(["words at 50"]);
    under = () => "other words";
    doc.transact("Restyle", (tx) => tx.update("a", (s) => ({ ...s, style: { fill: "red" } })), { origin: "user" });
    expect(words()).toEqual(["words at 50"]);
    under = () => "";
    doc.transact("Move", (tx) => tx.update("a", (s) => ({ ...s, x: 90 })), { origin: "user" });
    expect(words()).toEqual([""]);
  });

  it("are left as they are where the host puts a mark, where it brings its own, and where no text is drawn", () => {
    add(rect("host"), "host");
    add(rect("own", { text: "kept" }));
    layer = null;
    add(rect("none"));
    expect(words()).toEqual([undefined, "kept", undefined]);
  });

  it("say where they come from: the layer, the mark where there is no layer, and nowhere over a blank part", () => {
    const read = shapeTextReader(1);
    expect(read(rect("a"), layer)).toEqual({ content: "words at 10", source: "dom-intersection" });
    expect(read(rect("a", { text: "own" }), null)).toEqual({ content: "own", source: "shape-property" });
    under = () => "";
    expect(read(rect("a"), layer)).toEqual({ content: "", source: "none" });
    expect(read(rect("a", { text: "old" }), layer)).toEqual({ content: "", source: "none" });
  });

  it("stay with the mark where the layer cannot be measured", () => {
    add(rect("a"));
    under = () => {
      throw new Error("no layout");
    };
    doc.transact("Move", (tx) => tx.update("a", (s) => ({ ...s, x: 50 })), { origin: "user" });
    expect(words()).toEqual(["words at 10"]);
  });
});
