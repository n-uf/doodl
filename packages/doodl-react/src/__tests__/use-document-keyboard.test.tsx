/** Which keys are a document's: where the last press was (`outside`), and a click on the empty space around the pages (`gapArea`). */
import type { DoodlDocument } from "@n-uf/doodl";
import { createRect } from "@n-uf/doodl/shapes";
import React, { act, useRef } from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnnotationDocument, type AnnotationShape } from "../annotation-document";
import { PageAnnotationLayer } from "../page-annotation-layer";
import { useDocumentKeyboard, type DocumentKeyboardOptions } from "../use-document-keyboard";
import { press, send, setUpPage } from "./harness";

const { host, render } = setUpPage();
const rect = (id: string): AnnotationShape => createRect({ id, x: 10, y: 10, width: 40, height: 40 });

type Doc = DoodlDocument<AnnotationShape>;
let doc: Doc;
let told: string[];
beforeEach(() => {
  doc = createAnnotationDocument({ pages: [{ id: "main", shapes: [rect("a"), rect("b")] }] });
  doc.select(["a"]);
  told = [];
  doc.on("selectionChange", ({ origin, ids }) => told.push(`${origin}: ${ids.join()}`));
});
/** What is outside of the tested tree. */
const strays: Element[] = [];
afterEach(() => strays.splice(0).forEach((stray) => stray.remove()));

/** A viewer: pages in a scroller with a gutter around them, and a panel in the same root. */
function Viewer({ options, hasPanel = true, pages = ["one", "two"], children }: { options?: boolean | DocumentKeyboardOptions; hasPanel?: boolean; pages?: readonly string[]; children?: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useDocumentKeyboard(doc, () => root.current, options);
  return (
    <main tabIndex={-1}>
      <div ref={root} id="root">
        <div id="gutter">
          {pages.map((id) => (
            <div key={id} id={id} className="page">
              <canvas id={`${id}-canvas`} />
            </div>
          ))}
          <button id="zoom">Zoom</button>
          <a id="link" href="#x">
            <b id="in-link">Link</b>
          </a>
          <div contentEditable suppressContentEditableWarning id="editable" />
          <div contentEditable={false} id="island" />
        </div>
        {hasPanel && (
          <aside className="panel">
            <p id="in-panel">Notes</p>
            <button id="panel-button">Close</button>
          </aside>
        )}
        {children}
      </div>
      <p id="beside">Beside</p>
    </main>
  );
}
const at = (id: string): Element => document.getElementById(id)!;
const pointAt = (target: Element, init?: PointerEventInit): void => send(target, "pointerdown", 5, 5, init);
/** Whether the document hears a key that is aimed there. (It moves the shape, and the same key back is not needed.) */
const hears = (target: EventTarget = document.body): boolean => press("ArrowRight", {}, target).defaultPrevented;

describe("a key that is aimed at nothing", () => {
  it("is the document's before any press, and after one in the root", () => {
    render(<Viewer />);
    expect(hears()).toBe(true);
    expect(hears(host().querySelector("main")!)).toBe(true);
    pointAt(at("one-canvas"));
    expect([hears(), hears(host().querySelector("main")!), hears(document)]).toEqual([true, true, true]);
  });

  it("is not after a press outside of the root, until it is pressed again", () => {
    render(<Viewer />);
    pointAt(at("one"));
    pointAt(at("beside"));
    expect([hears(), hears(host().querySelector("main")!)]).toEqual([false, false]);
    pointAt(at("two"));
    expect(hears()).toBe(true);
  });

  it.each([
    ["a selector", ".panel"],
    ["a test", (target: EventTarget) => (target as Element).closest(".panel") !== null],
  ])("is not after a press on what is `outside` by %s, also when that is gone by then", (_, outside) => {
    render(<Viewer options={{ outside }} />);
    pointAt(at("one"));
    pointAt(at("in-panel"));
    expect(hears()).toBe(false);
    // the drawer closes, and its element is off the page
    render(<Viewer options={{ outside }} hasPanel={false} />);
    expect([hears(), hears(host().querySelector("main")!)]).toEqual([false, false]);
    expect(doc.getSelection().ids).toEqual(["a"]);
    pointAt(at("two"));
    expect(hears()).toBe(true);
  });

  it("is after a press in the panel where nothing says that it is outside", () => {
    render(<Viewer />);
    pointAt(at("in-panel"));
    expect(hears()).toBe(true);
  });

  it("stays the document's when the page that was pressed scrolled away", () => {
    render(<Viewer options={{ outside: ".panel" }} />);
    pointAt(at("one-canvas"));
    render(<Viewer options={{ outside: ".panel" }} pages={["two"]} />);
    expect(hears()).toBe(true);
  });

  it("knows a panel by its element also from a shadow root in it", () => {
    render(<Viewer options={{ outside: ".panel" }} />);
    const inner = at("in-panel").attachShadow({ mode: "open" }).appendChild(document.createElement("i"));
    pointAt(at("one"));
    // (the target that the page sees is the element that holds the shadow root)
    send(inner, "pointerdown", 5, 5, { composed: true });
    expect(hears()).toBe(false);
  });

  it("knows the root also from a shadow root in it", () => {
    render(<Viewer options={{ outside: ".panel" }} />);
    pointAt(at("beside"));
    const inner = at("two").attachShadow({ mode: "open" }).appendChild(document.createElement("i"));
    send(inner, "pointerdown", 5, 5, { composed: true });
    expect([hears(), press("ArrowRight", {}, inner).defaultPrevented]).toEqual([true, true]);
  });

  it("may be aimed at an element around the shadow root the drawing is in, however deep", () => {
    const main = document.createElement("main");
    main.tabIndex = -1;
    const beside = document.createElement("div");
    beside.tabIndex = -1;
    const outer = document.createElement("div");
    const inner = document.createElement("div");
    main.append(outer);
    document.body.append(main, beside);
    strays.push(main, beside);
    outer.attachShadow({ mode: "open" }).append(inner);
    const shadow = inner.attachShadow({ mode: "open" });
    render(createPortal(<Viewer />, shadow));
    send(shadow.querySelector("#one-canvas")!, "pointerdown", 5, 5, { composed: true });
    // the page around it, what holds each shadow root, and the element around it in its own
    for (const target of [main, outer, inner, shadow.querySelector("main")!]) expect(hears(target)).toBe(true);
    // one that is not around it is none
    expect([hears(beside), hears(shadow.querySelector("#beside")!)]).toEqual([false, false]);
    pointAt(beside);
    expect(hears(main)).toBe(false);
  });

  it("keeps where the last press was when its options change", () => {
    render(<Viewer options={{ outside: ".panel" }} />);
    pointAt(at("in-panel"));
    render(<Viewer options={{ outside: ".panel", nudgeStep: 5 }} />);
    expect(hears()).toBe(false);
  });

  it("is not for a drawing that comes after another one was pressed", () => {
    const other = createAnnotationDocument({ pages: [{ id: "main", shapes: [rect("c")] }] });
    other.select(["c"]);
    const Page = ({ hasTwo = false }) => (
      <>
        <PageAnnotationLayer doc={doc} keyboard pageWidth={100} pageHeight={100} scale={1} />
        {hasTwo && <PageAnnotationLayer doc={other} keyboard pageWidth={100} pageHeight={100} scale={1} />}
      </>
    );
    render(<Page />);
    send(host().querySelector("canvas")!, "pointerdown", 20, 20);
    send(host().querySelector("canvas")!, "pointerup", 20, 20);
    render(<Page hasTwo />);
    press("Delete");
    expect([doc.getPageSnapshot("main").length, other.getPageSnapshot("main").length]).toEqual([1, 1]);
  });
});

describe("a key that is aimed at an element", () => {
  it("in the root is the document's wherever the last press was, but not in what is outside", () => {
    render(<Viewer options={{ outside: ".panel" }} />);
    pointAt(at("beside"));
    expect([hears(at("zoom")), hears(at("panel-button")), hears(at("beside"))]).toEqual([true, false, false]);
    pointAt(at("one"));
    expect([hears(at("panel-button")), hears(at("editable"))]).toEqual([false, false]);
  });

  it("is still asked of `accept`", () => {
    const accept = vi.fn(() => false);
    render(<Viewer options={{ accept }} />);
    expect(hears(at("zoom"))).toBe(false);
    expect(accept).toHaveBeenCalledTimes(1);
  });

  it("ends what is being drawn with Escape from anywhere but a field", () => {
    render(<Viewer options={{ outside: ".panel" }} />);
    const cancel = vi.fn();
    doc.beginGesture({ pageId: "main", cancel });
    pointAt(at("in-panel"));
    expect(press("Escape", {}, at("editable")).defaultPrevented).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    // the selection is not taken away from there
    expect(press("Escape").defaultPrevented).toBe(false);
    expect(told).toEqual([]);
  });
});

describe("a click in the gap", () => {
  const options = { outside: ".panel", gapArea: "#gutter" };
  const clickOn = (target: Element, to: readonly [number, number] = [5, 5], init: PointerEventInit = {}): void => {
    send(target, "pointerdown", 5, 5, init);
    send(target, "pointermove", ...to, init);
    send(target, "pointerup", ...to, init);
  };
  /** Whether it cleared the selection, which is there again after it. */
  const clears = (...how: Parameters<typeof clickOn>): boolean => {
    told.length = 0;
    clickOn(...how);
    const isCleared = doc.getSelection().ids.length === 0;
    expect(told).toEqual(isCleared ? ["user: "] : []);
    act(() => void doc.select(["a"]));
    return isCleared;
  };

  it("clears the selection, as the user", () => {
    render(<Viewer options={options} />);
    expect(clears(at("gutter"))).toBe(true);
    expect(clears(at("gutter"), [8, 5])).toBe(true);
    // (what is not pressed itself is a part of it)
    expect(clears(at("one"))).toBe(true);
    render(<Viewer options={{ gapArea: (target) => (target as Element).id === "gutter" }} />);
    expect([clears(at("gutter")), clears(at("one"))]).toEqual([true, false]);
  });

  it("is no click when it is dragged, also back again, or is taken away", () => {
    render(<Viewer options={options} />);
    expect(clears(at("gutter"), [9, 5])).toBe(false);
    send(at("gutter"), "pointerdown", 5, 5);
    send(at("gutter"), "pointermove", 50, 5);
    send(at("gutter"), "pointerup", 5, 5);
    send(at("gutter"), "pointerdown", 5, 5);
    send(at("gutter"), "pointercancel", 5, 5);
    send(at("gutter"), "pointerup", 5, 5);
    expect(told).toEqual([]);
  });

  it("is one also after a press whose release the page did not see", () => {
    render(<Viewer options={options} />);
    // let go outside of the window, and never moved: by the same pointer, and by one that does not come back
    send(at("gutter"), "pointerdown", 5, 5);
    expect(clears(at("gutter"))).toBe(true);
    send(at("gutter"), "pointerdown", 5, 5, { pointerType: "touch", pointerId: 7 });
    expect(clears(at("gutter"), [5, 5], { pointerType: "touch", pointerId: 8 })).toBe(true);
    // what counts is the last press: the release of the one before is no click
    send(at("gutter"), "pointerdown", 5, 5, { pointerId: 7 });
    send(at("gutter"), "pointerdown", 5, 5, { pointerId: 8 });
    told.length = 0;
    send(at("gutter"), "pointerup", 5, 5, { pointerId: 7 });
    expect(told).toEqual([]);
  });

  it("is none when a second finger comes to the first", () => {
    render(<Viewer options={options} />);
    const [first, second] = [{ pointerType: "touch", pointerId: 7 }, { pointerType: "touch", pointerId: 8, isPrimary: false }];
    send(at("gutter"), "pointerdown", 5, 5, first);
    send(at("gutter"), "pointerdown", 50, 50, second);
    send(at("gutter"), "pointerup", 50, 50, second);
    send(at("gutter"), "pointerup", 5, 5, first);
    expect(told).toEqual([]);
  });

  it("is none with Shift, with another button or by a second finger", () => {
    render(<Viewer options={options} />);
    expect(clears(at("gutter"), [5, 5], { shiftKey: true })).toBe(false);
    expect(clears(at("gutter"), [5, 5], { button: 2 })).toBe(false);
    expect(clears(at("gutter"), [5, 5], { isPrimary: false, pointerType: "touch" })).toBe(false);
  });

  it("is none on a canvas, on what takes clicks itself, in a panel or out of the root", () => {
    render(<Viewer options={{ outside: ".panel", gapArea: "main" }} />);
    for (const id of ["one-canvas", "zoom", "link", "in-link", "editable", "in-panel", "beside"]) expect([id, clears(at(id))]).toEqual([id, false]);
    expect(clears(at("island"))).toBe(true);
    // pressed in the gap, and let go on a button
    told.length = 0;
    send(at("gutter"), "pointerdown", 5, 5);
    send(at("zoom"), "pointerup", 5, 5);
    expect(told).toEqual([]);
  });

  it("is none in a read-only document, or while something is drawn", () => {
    render(<Viewer options={options} />);
    act(() => doc.setReadOnly(true));
    expect(clears(at("gutter"))).toBe(false);
    act(() => doc.setReadOnly(false));
    const end = doc.beginGesture({ pageId: "main", cancel: () => undefined });
    expect(clears(at("gutter"))).toBe(false);
    end();
    act(() => doc.ephemeral.set({ actorId: "local", pageId: "main", kind: "draw" }));
    expect(clears(at("gutter"))).toBe(false);
    act(() => doc.ephemeral.clear("local"));
    expect(clears(at("gutter"))).toBe(true);
  });

  it("does nothing unless it is asked for, and nothing where the keys are off or the viewer is gone", () => {
    render(<Viewer options={{ outside: ".panel" }} />);
    expect(clears(at("gutter"))).toBe(false);
    render(<Viewer options={false} />);
    expect(clears(at("gutter"))).toBe(false);
    render(<Viewer options={options} />);
    const gutter = at("gutter");
    strays.push(gutter);
    render(null);
    document.body.append(gutter);
    expect(clears(gutter)).toBe(false);
  });

  it("is heard in a shadow root", () => {
    const holder = document.createElement("div");
    // (React empties the host when it renders there)
    document.body.append(holder);
    strays.push(holder);
    const shadow = holder.attachShadow({ mode: "open" });
    render(createPortal(<Viewer options={options} />, shadow));
    const gutter = shadow.querySelector("#gutter")!;
    expect(clears(gutter, [5, 5], { composed: true })).toBe(true);
    expect(clears(shadow.querySelector("#in-panel")!, [5, 5], { composed: true })).toBe(false);
  });
});
