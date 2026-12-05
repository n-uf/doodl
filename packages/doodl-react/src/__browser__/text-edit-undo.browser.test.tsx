/**
 * Editing a placed text is ONE undo step, on `<Doodl>` and on
 * `PageAnnotationLayer` (real Chromium): a commit with new words changes the
 * shape in place (its id kept) and one undo puts the old words back; a cancel
 * and a commit of the same words make no step; the selection stays; a
 * lengthened text is still held to the page.
 */

import { userEvent } from "@vitest/browser/context";
import {
  createTextShape,
  DEFAULT_TEXT_STYLE,
  registerBuiltinShapes,
  type DrawShape,
  type TextShape,
} from "@n-uf/doodl";
import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import type { PageAnnotationController } from "../page-annotation-controller";
import { PageAnnotationLayer } from "../page-annotation-layer";

registerBuiltinShapes();

const W = 400;
const H = 200;

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;width:600px;height:400px`;
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

const canvas = (): HTMLCanvasElement => host.querySelector("canvas")!;
const editor = (): HTMLElement | null =>
  host.querySelector<HTMLElement>("[contenteditable]");

/** Only the double-click event (see text-lifecycle.browser.test.tsx for why) */
function dblclickEvent(x: number, y: number): void {
  const c = canvas();
  const r = c.getBoundingClientRect();
  c.dispatchEvent(
    new MouseEvent("dblclick", { bubbles: true, clientX: r.left + x, clientY: r.top + y })
  );
}

const placed = (text = "old words", x = 60): TextShape => ({
  ...createTextShape(text, x, 80, {
    fontSize: 22,
    fontFamily: "monospace",
    style: { ...DEFAULT_TEXT_STYLE, fill: "#cc0000" },
  }),
  id: "keep",
});

// ---------------------------------------------------------------------------
// The two hosts, behind one small surface
// ---------------------------------------------------------------------------

interface Surface {
  texts: () => TextShape[];
  canUndo: () => boolean;
  canRedo: () => boolean;
  undo: () => void;
  redo: () => void;
  select: (ids: string[]) => void;
  selected: () => string[];
  /** The host replaces the whole drawing (another page, a load) */
  replace: (shapes: DrawShape[]) => void;
}

interface HostKind {
  name: string;
  mount: (shapes: DrawShape[]) => Promise<Surface>;
}

const textsOf = (shapes: DrawShape[]): TextShape[] =>
  shapes.filter((s): s is TextShape => s.type === "text");

const layerSeen = { controller: null as PageAnnotationController | null };

function LayerHarness(props: { initial: DrawShape[] }): React.ReactElement {
  const [shapes, setShapes] = useState<DrawShape[]>(props.initial);
  return (
    <div style={{ position: "relative", width: 600, height: 400 }}>
      <PageAnnotationLayer
        pageWidth={W}
        pageHeight={H}
        scale={1}
        tool="select"
        shapes={shapes}
        onShapesChange={setShapes}
        controllerRef={{
          get current() {
            return layerSeen.controller;
          },
          set current(c) {
            layerSeen.controller = c;
          },
        }}
      />
    </div>
  );
}

const doodlRef = React.createRef<DoodlRef>();

const hosts: HostKind[] = [
  {
    name: "<Doodl>",
    mount: async (shapes) => {
      flushSync(() =>
        root.render(
          <Doodl
            ref={doodlRef}
            width={W}
            height={H}
            initialTool="select"
            initialShapes={shapes}
          />
        )
      );
      await nextFrames(4);
      const d = (): NonNullable<DoodlRef["doodl"]> => doodlRef.current!.doodl!;
      return {
        texts: () => textsOf(d().getShapes()),
        canUndo: () => d().canUndo(),
        canRedo: () => d().canRedo(),
        undo: () => void d().undo(),
        redo: () => void d().redo(),
        select: (ids) => d().select(ids),
        selected: () => d().getSelectedIds(),
        replace: (shapes) => d().setShapes(shapes),
      };
    },
  },
  {
    name: "PageAnnotationLayer",
    mount: async (shapes) => {
      layerSeen.controller = null;
      flushSync(() => root.render(<LayerHarness initial={shapes} />));
      await nextFrames(4);
      const c = (): PageAnnotationController => layerSeen.controller!;
      return {
        texts: () => textsOf(c().getShapes()),
        canUndo: () => c().canUndo(),
        canRedo: () => c().canRedo(),
        undo: () => void c().undo(),
        redo: () => void c().redo(),
        select: (ids) => c().select(ids),
        selected: () => c().getSelectedIds(),
        replace: (shapes) => c().setShapes(shapes),
      };
    },
  },
];

/** Open the editor on the placed text (a double-click on it), type, and press Enter */
async function editTo(words: string): Promise<void> {
  dblclickEvent(72, 90);
  await nextFrames(2);
  expect(editor()).not.toBeNull();
  await userEvent.keyboard(words);
  await userEvent.keyboard("{Enter}");
  await nextFrames(3);
}

describe.each(hosts)("a text edit is one undo step: $name", (h) => {
  it("new words: the same shape (id kept) changes in place, and one undo puts the old words back", async () => {
    const original = placed();
    const s = await h.mount([original]);
    expect(s.canUndo()).toBe(false);
    await editTo("new words");

    expect(s.texts()).toHaveLength(1);
    expect(s.texts()[0]).toStrictEqual({ ...original, text: "new words" });
    expect(s.canUndo()).toBe(true);

    s.undo();
    expect(s.texts()).toStrictEqual([original]);
    // the first undo did not delete the text, and it was the only step
    expect(s.canUndo()).toBe(false);

    s.redo();
    expect(s.texts()).toStrictEqual([{ ...original, text: "new words" }]);
    expect(s.canRedo()).toBe(false);
  });

  it("Ctrl+Z from the keyboard puts the old words back", async () => {
    const original = placed();
    const s = await h.mount([original]);
    await editTo("typed");
    await userEvent.keyboard("{Control>}z{/Control}");
    await nextFrames(2);
    expect(s.texts()).toStrictEqual([original]);
  });

  it("the selection stays through the edit", async () => {
    const s = await h.mount([placed(), { ...placed("other", 200), id: "other" }]);
    s.select(["keep", "other"]);
    await editTo("new words");
    expect(s.selected().sort()).toStrictEqual(["keep", "other"]);
    expect(s.texts().map((t) => t.text)).toStrictEqual(["new words", "other"]);
  });

  it("the text keeps its place in the stacking order", async () => {
    const s = await h.mount([placed(), { ...placed("other", 200), id: "other" }]);
    await editTo("new words");
    expect(s.texts().map((t) => t.id)).toStrictEqual(["keep", "other"]);
  });

  it("while the editor is open the canvas does not draw the text, and it is no history", async () => {
    const s = await h.mount([placed()]);
    dblclickEvent(72, 90);
    await nextFrames(2);
    expect(editor()).not.toBeNull();
    expect(s.texts()).toHaveLength(0);
    expect(s.canUndo()).toBe(false);
    await userEvent.keyboard("{Escape}");
    await nextFrames(2);
    expect(s.texts()).toHaveLength(1);
  });

  it("Escape makes no step and puts the text back exactly, selection included", async () => {
    const original = placed();
    const s = await h.mount([original]);
    s.select(["keep"]);
    dblclickEvent(72, 90);
    await nextFrames(2);
    await userEvent.keyboard("typed and abandoned");
    await userEvent.keyboard("{Escape}");
    await nextFrames(3);
    expect(s.texts()).toStrictEqual([original]);
    expect(s.canUndo()).toBe(false);
    expect(s.selected()).toStrictEqual(["keep"]);
  });

  it("Enter with the same words makes no step", async () => {
    const original = placed();
    const s = await h.mount([original]);
    dblclickEvent(72, 90);
    await nextFrames(2);
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    expect(s.texts()).toStrictEqual([original]);
    expect(s.canUndo()).toBe(false);
  });

  it("two edits are two steps, undone one at a time", async () => {
    const original = placed();
    const s = await h.mount([original]);
    await editTo("second");
    await editTo("third");
    expect(s.texts()[0]!.text).toBe("third");
    s.undo();
    expect(s.texts()[0]!.text).toBe("second");
    s.undo();
    expect(s.texts()).toStrictEqual([original]);
    expect(s.canUndo()).toBe(false);
  });

  it("a lengthened text is still held to the page, in the same one step", async () => {
    // "abcd" at x = 330 fits a 400 wide page; 12 letters (about 158 wide at 22 px) do not
    const short = placed("abcd", 330);
    const s = await h.mount([short]);
    dblclickEvent(342, 90);
    await nextFrames(2);
    await userEvent.keyboard("abcdefghijkl");
    await userEvent.keyboard("{Enter}");
    await nextFrames(3);
    const [edited] = s.texts();
    expect(edited!.text).toBe("abcdefghijkl");
    expect(edited!.id).toBe("keep");
    expect(edited!.x).toBeLessThan(330);

    s.undo();
    expect(s.texts()).toStrictEqual([short]);
    expect(s.canUndo()).toBe(false);
  });

  it("the text goes back above the shape that was below it, also when the drawing has others", async () => {
    const below = { ...placed("below", 200), id: "below" };
    const above = { ...placed("above", 300), id: "above" };
    const s = await h.mount([below, placed(), above]);
    await editTo("new words");
    expect(s.texts().map((t) => t.id)).toStrictEqual(["below", "keep", "above"]);
  });

  describe("the host replaces the drawing while the editor is open (another page, a load)", () => {
    const other = (): TextShape => ({ ...placed("other page", 200), id: "other" });

    it("Enter: the edited text is dropped, not carried into the new drawing", async () => {
      const s = await h.mount([placed()]);
      dblclickEvent(72, 90);
      await nextFrames(2);
      await userEvent.keyboard("typed for the old page");
      s.replace([other()]);
      await nextFrames(2);
      await userEvent.keyboard("{Enter}");
      await nextFrames(3);
      expect(s.texts().map((t) => t.id)).toStrictEqual(["other"]);
      expect(s.texts()[0]!.text).toBe("other page");
      expect(editor()).toBeNull();
    });

    it("Escape: the hidden text is dropped too", async () => {
      const s = await h.mount([placed()]);
      dblclickEvent(72, 90);
      await nextFrames(2);
      s.replace([other()]);
      await nextFrames(2);
      await userEvent.keyboard("{Escape}");
      await nextFrames(3);
      expect(s.texts().map((t) => t.id)).toStrictEqual(["other"]);
    });

    it("an empty drawing replaces it: nothing comes back", async () => {
      const s = await h.mount([placed(), other()]);
      dblclickEvent(72, 90);
      await nextFrames(2);
      s.replace([]);
      await nextFrames(2);
      await userEvent.keyboard("{Escape}");
      await nextFrames(3);
      expect(s.texts()).toHaveLength(0);
    });
  });
});

describe("<Doodl readOnly>: the Text tool opens no editor", () => {
  const mountReadOnly = async (): Promise<void> => {
    flushSync(() =>
      root.render(
        <Doodl
          ref={doodlRef}
          width={W}
          height={H}
          initialTool="text"
          readOnly
          initialShapes={[placed()]}
        />
      )
    );
    await nextFrames(4);
  };

  it("there is no text tool overlay, and a click on a text opens nothing", async () => {
    await mountReadOnly();
    expect(host.querySelector("div[style*='z-index: 15']")).toBeNull();
    await userEvent.click(canvas(), { position: { x: 72, y: 90 } });
    await nextFrames(2);
    expect(editor()).toBeNull();
    expect(textsOf(doodlRef.current!.doodl!.getShapes())).toStrictEqual([placed()]);
  });

  it("a double-click on a text opens nothing", async () => {
    await mountReadOnly();
    await userEvent.dblClick(canvas(), { position: { x: 72, y: 90 } });
    await nextFrames(2);
    dblclickEvent(72, 90);
    await nextFrames(2);
    expect(editor()).toBeNull();
    expect(textsOf(doodlRef.current!.doodl!.getShapes())).toStrictEqual([placed()]);
    expect(doodlRef.current!.doodl!.canUndo()).toBe(false);
  });
});
