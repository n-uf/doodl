// @vitest-environment jsdom
/** Property 5: the list of marks has one tab stop as long as it has a row, and what is switched off does nothing. */
import { describe, expect, it, vi } from "vitest";
import { guardAriaDisabled, resolveRovingFocus, rovingFocusStep, type RovingItem } from "../shortcuts";
import { forAll, type Random } from "./random";

interface Mark {
  readonly id: string;
  readonly group: string;
  readonly isDisabled?: boolean;
}

/** The list as it is shown: its marks alone, or below the headings of their groups. */
class List {
  marks: Mark[];
  isTree: boolean;
  readonly folded = new Set<string>();
  query = "";
  constructor(random: Random) {
    this.isTree = random.chance(0.6);
    this.marks = Array.from({ length: random.int(0, 9) }, (_, i) => ({ id: `m${i}`, group: random.pick(["A", "B", "C"]), isDisabled: random.chance(0.2) }));
  }
  get rows(): RovingItem[] {
    const shown = this.marks.filter(({ id }) => id.includes(this.query));
    if (!this.isTree) return shown.map(({ id, isDisabled }) => ({ id, isDisabled }));
    return ["A", "B", "C"].flatMap((group) => {
      const own = shown.filter((mark) => mark.group === group);
      const isExpanded = !this.folded.has(group);
      return own.length ? [{ id: group, isGroup: true, isExpanded }, ...(isExpanded ? own.map(({ id, isDisabled }) => ({ id, isDisabled, parentId: group })) : [])] : [];
    });
  }
}

const KEYS = ["ArrowDown", "ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End", "Enter", " ", "c", "Delete", "Delete", "Backspace"];

describe("Property 5: the one tab stop", () => {
  it("is on one row while there is one, through keys, folding, filtering and deleting", () => {
    let deleted = 0;
    let refused = 0;
    forAll(500, (random) => {
      const list = new List(random);
      let active = resolveRovingFocus(list.rows, null);
      const stops = (): number => list.rows.filter(({ id }) => id === active).length;
      for (let i = 0; i < 30; i++) {
        const before = list.rows;
        if (random.chance(0.2)) {
          // The list changes without a key of its own: a search, an undo, the other view
          const change = random.int(0, 2);
          if (change === 0) list.query = random.pick(["", "", "1", "m", "nothing"]);
          else if (change === 1) list.marks = random.some(list.marks, 0.8);
          else list.isTree = !list.isTree;
          active = resolveRovingFocus(list.rows, active, before);
        } else {
          const key = random.pick(KEYS);
          const row = before.find(({ id }) => id === active);
          const marks = list.marks;
          const step = rovingFocusStep(before, active, key);
          if (!row) {
            expect(step).toBeNull();
            continue;
          }
          const { action } = step!;
          // What is asked for is asked of the row that had the focus, and never of one that is off
          if (action) expect(action.id).toBe(row.id);
          if (row.isDisabled) {
            if (/Enter| |c|Delete|Backspace/.test(key) && !key.startsWith("Arrow")) refused++;
            expect(action).toBeUndefined();
          }
          if (action?.type === "expand") list.folded.delete(row.id);
          if (action?.type === "collapse") list.folded.add(row.id);
          if (action?.type === "delete") {
            deleted++;
            expect(row.isGroup).toBeFalsy();
            // The focus goes first, to a row that will still be there
            expect(step!.activeId).not.toBe(row.id);
            list.marks = marks.filter(({ id }) => id !== row.id);
            const at = before.indexOf(row);
            const left = new Set(list.rows.map(({ id }) => id));
            const next = before.slice(at + 1).find(({ id }) => left.has(id)) ?? before.slice(0, at).filter(({ id }) => left.has(id)).at(-1);
            expect(step!.activeId).toBe(next?.id ?? null);
          } else expect(list.marks).toBe(marks);
          active = step!.activeId;
        }
        expect(stops(), `turn ${i}`).toBe(list.rows.length ? 1 : 0);
        if (!list.rows.length) expect(active).toBeNull();
      }
    });
    expect(deleted).toBeGreaterThan(500);
    expect(refused).toBeGreaterThan(200);
  }, 30_000);

  it("goes into a group and back to its heading", () => {
    const rows: RovingItem[] = [{ id: "A", isGroup: true, isExpanded: true }, { id: "m0", parentId: "A" }, { id: "B", isGroup: true, isExpanded: false }];
    expect(rovingFocusStep(rows, "A", "ArrowRight")).toEqual({ activeId: "m0" });
    expect(rovingFocusStep(rows, "m0", "ArrowRight")).toEqual({ activeId: "m0" });
    expect(rovingFocusStep(rows, "m0", "ArrowLeft")).toEqual({ activeId: "A" });
    expect(rovingFocusStep(rows, "A", "ArrowLeft")).toEqual({ activeId: "A", action: { type: "collapse", id: "A" } });
    expect(rovingFocusStep(rows, "B", "ArrowRight")).toEqual({ activeId: "B", action: { type: "expand", id: "B" } });
    expect(rovingFocusStep(rows, "B", "Delete")).toEqual({ activeId: "B" });
    // The heading goes with its last mark
    expect(rovingFocusStep(rows, "m0", "Delete")).toEqual({ activeId: "B", action: { type: "delete", id: "m0" } });
    expect(rovingFocusStep(rows.slice(0, 2), "m0", "Delete")!.activeId).toBeNull();
    expect(rovingFocusStep(rows, "m0", "x")).toBeNull();
  });
});

describe("a control that is off and keeps the focus", () => {
  it("gets clicks and keys, and does nothing with them", () => {
    forAll(200, (random) => {
      const button = document.createElement("button");
      const act = vi.fn<(event: Event) => void>();
      const guarded = guardAriaDisabled<Event & { readonly currentTarget: EventTarget }>(act) as EventListener;
      button.addEventListener("click", guarded);
      button.addEventListener("keydown", guarded);
      let expected = 0;
      for (let i = 0; i < 8; i++) {
        const isOff = random.chance(0.5);
        if (isOff) button.setAttribute("aria-disabled", "true");
        else if (random.chance(0.5)) button.setAttribute("aria-disabled", "false");
        else button.removeAttribute("aria-disabled");
        const event = random.chance(0.5) ? new MouseEvent("click", { cancelable: true }) : new KeyboardEvent("keydown", { key: random.pick(["Enter", " "]), cancelable: true });
        button.dispatchEvent(event);
        if (!isOff) expected++;
        expect(act).toHaveBeenCalledTimes(expected);
        expect(event.defaultPrevented).toBe(isOff);
      }
    });
  });
});
