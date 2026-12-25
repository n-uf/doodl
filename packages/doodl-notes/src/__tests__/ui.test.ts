/** The panels' frame, and where a floating box goes, in jsdom with a layout by hand (see `page.ts`): a `.card` is where its inline style puts it. The window is 1000 x 800. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openAddonPanel } from "../addon-ui";
import { openCommentField } from "../comment";
import { openImportPanel } from "../import";
import { openNoteList } from "../note-list";
import { openNoteView } from "../note-view";
import type { Note } from "../notes";
import { avoidRect, placeNear, putBox } from "../ui";
import type { AvoidOptions } from "../ui";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
let root: ShadowRoot;
beforeEach(() => {
  page = openPage("");
  const host = page.doc.createElement("doodl-notes");
  page.doc.documentElement.append(host);
  root = host.attachShadow({ mode: "open" });
});
afterEach(() => page.close());

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height }) as DOMRect;
/** A box of 100 x 50. */
function box(left = 0, top = 0): HTMLElement {
  const made = page.doc.createElement("div");
  made.className = "card";
  made.style.cssText = `left:${left}px;top:${top}px;width:100px;height:50px`;
  root.append(made);
  return made;
}
const at = ({ style }: HTMLElement): number[] => [parseFloat(style.left), parseFloat(style.top)];

describe("a floating box", () => {
  it("goes below what it is beside, above it when there is no room, and is kept in the window and in its span", () => {
    const made = box();
    placeNear(made, rect(200, 100, 40, 20), 100);
    expect(at(made)).toEqual([200, 128]);
    placeNear(made, rect(200, 740, 40, 20), 100);
    expect(at(made)).toEqual([200, 682]);
    placeNear(made, rect(980, 100, 40, 20), 100, [0, 160]);
    expect(at(made)).toEqual([892, 42]);
    placeNear(made, undefined, 100);
    expect(at(made).map(Math.round)).toEqual([450, 250]);
    putBox(made, -50, 5000, 100, [100, 400]);
    expect(at(made)).toEqual([8, 342]);
  });

  const moved = (from: [number, number], off: DOMRect | undefined, options: Omit<AvoidOptions, "to"> = {}): number[] => {
    const made = box(...from);
    avoidRect(made, off, { ...options, to: (left, top) => putBox(made, left, top, 100) });
    return at(made);
  };

  it("stays where it is when it covers nothing, or has nowhere to go", () => {
    expect(moved([300, 300], undefined)).toEqual([300, 300]);
    expect(moved([300, 300], rect(400, 300, 50, 50))).toEqual([300, 300]);
    expect(moved([300, 300], rect(50, 0, 900, 800))).toEqual([300, 300]);
  });

  it("goes to the nearest side that has room", () => {
    expect(moved([300, 300], rect(280, 200, 200, 300))).toEqual([172, 300]);
    expect(moved([300, 300], rect(220, 200, 200, 300))).toEqual([428, 300]);
    // (No room on the left.)
    expect(moved([40, 300], rect(30, 200, 200, 300))).toEqual([238, 300]);
    // Above or below only when that is asked for.
    expect(moved([300, 300], rect(100, 290, 500, 100))).toEqual([608, 300]);
    expect(moved([300, 300], rect(100, 290, 500, 100), { upDown: true })).toEqual([300, 232]);
    expect(moved([300, 300], rect(100, 200, 500, 110), { upDown: true })).toEqual([300, 318]);
  });

  it("tries the places it is given first, then the sides in their order, and below when there is none with room", () => {
    const list = rect(280, 200, 200, 300);
    const options = { upDown: true, inOrder: true };
    expect(moved([300, 300], list, { ...options, first: [[300, 400], [300, 520], [0, 0]] })).toEqual([300, 520]);
    expect(moved([300, 300], list, { ...options, first: [[300, 400]] })).toEqual([488, 300]);
    expect(moved([800, 300], rect(700, 200, 290, 300), options)).toEqual([592, 300]);
    expect(moved([300, 300], rect(50, 100, 900, 300), options)).toEqual([300, 42]);
    expect(moved([300, 300], rect(50, 0, 900, 790), options)).toEqual([300, 742]);
  });
});

describe("the frame of a panel", () => {
  const note = { id: "a", kind: "drawing", comment: "Words", shapes: [] } as unknown as Note;
  const none = (): void => undefined;
  const view = { root, note, number: 3, near: () => undefined, onSave: none, onColor: none, onDelete: none, onClose: none };
  const panels: [name: string, open: () => { destroy(): void }, selector: string, role: string | null, label: string, grip: string, head: string][] = [
    ["an open note", () => openNoteView({ ...view, root, readOnly: false, status: "not found" }), ".card", "dialog", "Note 3", "Move this box", "Note 3|not found|Delete"],
    ["a shared note", () => openNoteView({ ...view, root, readOnly: true }), ".card", "dialog", "Note 3", "Move this box", "Note 3|Close"],
    ["the comment of a new note", () => openCommentField({ root, box: rect(10, 10, 10, 10), color: "#e5484d", title: "Note 4", onChange: none, onColor: none }), "form.comment", null, "Comment on this note", "Move this box", "Note 4"],
    [
      "the list",
      () => openNoteList({ root, notes: [note], stateOf: none as () => undefined, deletable: () => true, unsupported: [], onPick: none, onDelete: none, onDeleteAll: none, onClose: none }),
      ".list",
      "dialog",
      "Notes",
      "Move the list of notes",
      "Notes on this page|1|Delete all",
    ],
    ["the import panel", () => openImportPanel({ root, onText: () => ({ ok: true, message: "" }), onClose: none }), "form.import", null, "Import notes", "Move the import panel", "Import notes"],
    ["an add-on's panel", () => openAddonPanel(root, { title: "Live", content: page.doc.createElement("p") }, none), ".panel", "dialog", "Live", "Move: Live", "Live"],
  ];

  it.each(panels)("of %s has a name, and a header with the grip that moves it", (_name, open, selector, role, label, grip, head) => {
    const panel = open();
    const made = root.querySelector<HTMLElement>(selector)!;
    expect([made.getAttribute("role"), made.getAttribute("aria-label")]).toEqual([role, label]);
    const header = made.firstElementChild!;
    expect(header.className).toBe("head");
    expect([header.firstElementChild!.className, header.firstElementChild!.getAttribute("aria-label")]).toEqual(["grip", grip]);
    expect([...header.childNodes].map((node) => node.textContent).filter(Boolean).join("|")).toBe(head);
    // (By the header: a press on a button in it is the button's.)
    const drag = (target: Element): boolean => {
      page.pointer(target, "down", 300, 300);
      page.pointer(target, "move", 340, 340);
      const isOn = made.classList.contains("dragging");
      page.pointer(target, "up", 340, 340);
      return isOn;
    };
    expect(drag(header.firstElementChild!)).toBe(true);
    expect(drag(header)).toBe(true);
    for (const button of header.querySelectorAll("button")) expect(drag(button)).toBe(false);
    panel.destroy();
    expect(root.childElementCount).toBe(0);
  });

  it("an open note's status comes and goes beside its name", () => {
    const panel = openNoteView({ ...view, root, readOnly: false });
    const head = (): string => [...root.querySelector(".head")!.children].map((child) => child.className).join("|");
    expect(head()).toBe("grip|dot|name|quiet danger head-action");
    panel.setStatus("page changed here");
    expect(head()).toBe("grip|dot|name|muted|quiet danger head-action");
    expect(root.querySelector<HTMLElement>(".head .muted")!.title).toBe("page changed here");
    panel.setStatus(undefined);
    expect(head()).toBe("grip|dot|name|quiet danger head-action");
    panel.destroy();
  });
});
