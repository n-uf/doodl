/**
 * The document input binder with its root inside an open shadow tree (engine s5 follow-ups, item 3),
 * in a real browser: a focus move between two nodes of one shadow tree is retargeted to the same host on
 * both sides, so it never reaches the document's `focusin` listener. The binder listens on the root's own
 * shadow tree too; without it, pressing a button beside the root and then pressing Tab into the root left
 * the binder believing the last place was outside, and Delete did nothing (it works in light DOM).
 *
 * jsdom cannot show this: its focus events are not retargeted the way a browser's are.
 */

import { userEvent } from "@vitest/browser/context";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAnnotationDocument } from "../../../doodl/src/document/annotation-document";
import { bindDocumentInput } from "../../../doodl/src/document/input-binder";
import { createPageView } from "../../../doodl/src/page-view";
import { registerBuiltinShapes } from "../../../doodl/src/shapes/register-builtins";

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const clean of cleanups.splice(0).reverse()) clean();
});

const STYLE = { stroke: "#000", strokeWidth: 1, fill: "#ff0", fillOpacity: 0.3 };

function mount(inShadow: boolean) {
  registerBuiltinShapes();
  const host = document.createElement("div");
  document.body.append(host);
  const tree: ParentNode = inShadow ? host.attachShadow({ mode: "open" }) : host;
  const before = document.createElement("button");
  before.textContent = "before";
  const root = document.createElement("div");
  root.tabIndex = 0; // reachable with Tab
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 100;
  root.append(canvas);
  tree.append(before, root);
  const doc = createAnnotationDocument({ pages: [{ id: 1, width: 200, height: 100 }] });
  doc.setPageShapes(1, [{ id: "a", type: "rect", x: 10, y: 10, width: 30, height: 30, style: STYLE } as never]);
  const view = createPageView(doc, 1, canvas);
  const unbind = bindDocumentInput(doc, root);
  cleanups.push(() => {
    unbind();
    view.destroy();
    host.remove();
  });
  return { doc, before, root, host };
}

describe.each([
  ["light DOM", false],
  ["an open shadow tree", true],
])("Tab into the root from a button beside it, in %s", (_name, inShadow) => {
  it("Delete removes the selected mark", async () => {
    const { doc, before, root } = mount(inShadow);
    doc.select(["a"], { origin: "host" });
    before.focus();
    await userEvent.tab();
    expect((root.getRootNode() as Document | ShadowRoot).activeElement).toBe(root);
    await userEvent.keyboard("{Delete}");
    expect(doc.getPageShapes(1)).toHaveLength(0);
  });
});

describe("the binder's listeners", () => {
  it("a root in a shadow tree adds a focusin listener on that tree and removes it on unbind", () => {
    registerBuiltinShapes();
    const host = document.createElement("div");
    document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const root = document.createElement("div");
    shadow.append(root);
    const doc = createAnnotationDocument({ pages: [{ id: 1, width: 200, height: 100 }] });
    const add = vi.spyOn(shadow, "addEventListener");
    const remove = vi.spyOn(shadow, "removeEventListener");
    const unbind = bindDocumentInput(doc, root);
    cleanups.push(() => host.remove());
    expect(add.mock.calls.filter((c) => c[0] === "focusin")).toHaveLength(1);
    unbind();
    const added = add.mock.calls.filter((c) => c[0] === "focusin");
    const removed = remove.mock.calls.filter((c) => c[0] === "focusin");
    expect(removed).toHaveLength(1);
    expect(removed[0]?.[1]).toBe(added[0]?.[1]);
  });
});
