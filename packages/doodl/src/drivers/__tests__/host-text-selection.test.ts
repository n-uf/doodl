// @vitest-environment jsdom
/**
 * Text selection mode "host" (i1245): doodl hands a finished text selection to
 * the host and makes the mark only when the host commits it. One property test
 * per rule the Dossier redaction council ruled (§12.7 of its ruling, the doodl
 * half); the red controls are in scripts/host-selection-mutants.mjs.
 *
 * Words: a pending selection is a finished text selection doodl holds and has
 * not applied; a continuing press is one the browser treats as changing it (a
 * third click, a press with Shift held on it).
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AnnotationDocument } from "../../document/annotation-document";
import { bindDocumentInput } from "../../document/input-binder";
import type { PendingTextSelection, TextSelectionPress } from "../../document/types";
import type { PageViewOptions } from "../../page-view";
import { getDocumentTextSelection } from "../document-text-selection";
import {
  allHighlights,
  flushFrames,
  highlights,
  installTextSelectionStubs,
  removeTextSelectionStubs,
  seeded,
  setupTextPages,
  type TextFixture,
} from "./text-selection-fixture";

beforeEach(installTextSelectionStubs);
afterEach(removeTextSelectionStubs);

interface Heard {
  ends: PendingTextSelection[];
  presses: TextSelectionPress[];
  /** shapesChange and change events */
  changes: number;
}

function listen(doc: AnnotationDocument): Heard {
  const heard: Heard = { ends: [], presses: [], changes: 0 };
  doc.on("textSelectionEnd", (s) => heard.ends.push(s));
  doc.on("textSelectionPress", (p) => heard.presses.push(p));
  doc.on("shapesChange", () => heard.changes++);
  doc.on("change", () => heard.changes++);
  return heard;
}

/**
 * The host the bar ruling describes: a press that does not continue commits
 * the pending id at once (in the press's own call); a continuing one commits
 * nothing; the last reported id is what it commits later.
 */
function rulingHost(doc: AnnotationDocument): { last: () => string | null; heard: Heard } {
  const heard = listen(doc);
  let last: string | null = null;
  doc.on("textSelectionEnd", (s) => {
    last = s.id;
  });
  doc.on("textSelectionPress", (p) => {
    if (!p.continues) doc.commitTextSelection(p.pending);
  });
  return { last: () => last, heard };
}

const host = (view?: Partial<PageViewOptions>): TextFixture =>
  setupTextPages({ document: { textSelection: "host" }, view });

/** The gestures a random run picks from. */
type Act = (f: TextFixture, rnd: () => number) => void;
const pick = <T,>(rnd: () => number, list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;

const GESTURES: Record<string, Act> = {
  drag: (f, rnd) => {
    const page = Math.floor(rnd() * 3);
    const line = Math.floor(rnd() * 2);
    f.gesture(page, f.words(page, [0, 0], [line, 1]));
  },
  word: (f, rnd) => {
    const page = Math.floor(rnd() * 3);
    f.gesture(page, f.words(page, [0, 1], [0, 1]), { detail: 2 });
  },
  triple: (f, rnd) => {
    const page = Math.floor(rnd() * 3);
    f.gesture(page, f.words(page, [0, 0], [0, 0]), { detail: 2 });
    f.gesture(page, f.words(page, [0, 0], [0, 1]), { detail: 3 });
  },
  across: (f, rnd) => {
    const page = Math.floor(rnd() * 2);
    f.gesture(page, f.across(page));
  },
  click: (f, rnd) => f.gesture(Math.floor(rnd() * 3), null),
  shiftSame: (f, rnd) => {
    const page = Math.floor(rnd() * 3);
    f.press(page, { shift: true });
    f.release();
  },
  shiftExtend: (f, rnd) => {
    const page = Math.floor(rnd() * 3);
    f.gesture(page, f.words(page, [0, 0], [1, Math.floor(rnd() * 2)]), { shift: true });
  },
  toolFlip: (f) => {
    f.doc.setTool("select");
    f.doc.setTool("text-highlight");
  },
  readOnlyFlip: (f) => {
    f.doc.setReadOnly(true);
    f.doc.setReadOnly(false);
  },
  remount: (f, rnd) => f.remount(Math.floor(rnd() * 3)),
  unfinished: (f, rnd) => {
    const page = Math.floor(rnd() * 3);
    f.press(page);
    f.select(f.words(page, [1, 0], [1, 1]));
    f.release(false); // its frame waits; the next press replaces the gesture
  },
};
const GESTURE_NAMES = Object.keys(GESTURES);

// =============================================================================
// Host mode makes nothing by itself
// =============================================================================

describe("host mode makes nothing by itself", () => {
  it("for any gestures: no mark, no history entry and no change report until a commit", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = seeded(seed);
      const f = host();
      const heard = listen(f.doc);
      const steps: string[] = [];
      for (let i = 0; i < 25; i++) {
        const name = pick(rnd, GESTURE_NAMES);
        steps.push(name);
        GESTURES[name]!(f, rnd);
        const run = `seed ${seed}: ${steps.join(", ")}`;
        expect(allHighlights(f.doc), `made nothing by itself (${run})`).toEqual([]);
        expect(f.doc.undoCount, `no history entry by itself (${run})`).toBe(0);
        expect(heard.changes, `no change report by itself (${run})`).toBe(0);
      }
      expect(heard.ends.length, `seed ${seed} reported selections`).toBeGreaterThan(0);
      removeTextSelectionStubs();
      installTextSelectionStubs();
    }
  });

  it("a cancel leaves the marks and the history as they were", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    f.doc.commitTextSelection(heard.ends[0]!.id);
    const before = { marks: allHighlights(f.doc), undo: f.doc.undoCount, changes: heard.changes };
    f.gesture(1, f.words(1, [1, 0], [1, 1]));
    expect(f.doc.cancelTextSelection(heard.ends[1]!.id), "cancel ends the pending id").toBe(true);
    expect(allHighlights(f.doc), "a cancel leaves the marks").toEqual(before.marks);
    expect(f.doc.undoCount, "a cancel leaves the history").toBe(before.undo);
    expect(heard.changes, "a cancel reports no change").toBe(before.changes);
  });
});

// =============================================================================
// One pending selection; each id ends once
// =============================================================================

describe("one pending selection, each id ends once", () => {
  it("for any order of gestures and calls: at most one pending id; ending an id that is not pending makes nothing", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = seeded(1000 + seed);
      const f = host();
      const heard = listen(f.doc);
      let live: string | null = null;
      const ended = new Set<string>();
      f.doc.on("textSelectionEnd", (s) => {
        if (s.id !== live) {
          if (live) ended.add(live); // replaced, or left open by the host: ended
          live = s.id;
        }
      });
      const steps: string[] = [];
      for (let i = 0; i < 30; i++) {
        const run = () => `seed ${1000 + seed}: ${steps.join(", ")}`;
        const r = rnd();
        if (r < 0.55) {
          const name = pick(rnd, GESTURE_NAMES);
          steps.push(name);
          GESTURES[name]!(f, rnd);
        } else {
          const known = [...ended, ...(live ? [live] : []), "text-selection-unknown"];
          const id = pick(rnd, known);
          const marks = allHighlights(f.doc).length;
          const pending = id === live;
          if (r < 0.85) {
            steps.push(`commit(${pending ? "pending" : "ended"})`);
            const made = f.doc.commitTextSelection(id);
            if (pending) {
              expect(made.length, `a commit of the pending id makes its marks (${run()})`).toBeGreaterThan(0);
              ended.add(id);
              live = null;
            } else {
              expect(made, `a commit of an id that is not pending says so (${run()})`).toEqual([]);
              expect(allHighlights(f.doc).length, `a second commit makes nothing (${run()})`).toBe(marks);
            }
          } else {
            steps.push(`cancel(${pending ? "pending" : "ended"})`);
            expect(f.doc.cancelTextSelection(id), `a cancel says whether it ended one (${run()})`).toBe(pending);
            if (pending) {
              ended.add(id);
              live = null;
            }
          }
        }
        expect(f.doc.pendingTextSelection?.id ?? null, `the one pending id (${run()})`).toBe(live);
      }
      expect(heard.ends.length).toBeGreaterThan(0);
      removeTextSelectionStubs();
      installTextSelectionStubs();
    }
  });

  it("a second commit of one id makes no second mark", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    const id = heard.ends[0]!.id;
    expect(f.doc.commitTextSelection(id)).toHaveLength(1);
    expect(f.doc.commitTextSelection(id), "a second commit makes nothing").toEqual([]);
    expect(allHighlights(f.doc), "a second commit makes nothing").toHaveLength(1);
    expect(f.doc.undoCount).toBe(1);
  });

  it("a commit of a replaced id makes nothing; the replacing id makes the final selection's mark", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 1], [0, 1]), { detail: 2 }); // the word
    f.gesture(0, f.words(0, [0, 0], [0, 1]), { detail: 3 }); // the line
    const [word, line] = heard.ends;
    expect(line!.replaces).toBe(word!.id);
    expect(f.doc.commitTextSelection(word!.id), "a commit after a replace makes nothing").toEqual([]);
    expect(allHighlights(f.doc), "a commit after a replace makes nothing").toEqual([]);
    expect(f.doc.commitTextSelection(line!.id)).toHaveLength(1);
    expect(allHighlights(f.doc).map((h) => h.text)).toEqual(["software platform"]);
  });

  it("a pending id the host left open ends, making nothing, when the next selection ends", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 0]));
    f.gesture(1, f.words(1, [1, 0], [1, 1])); // the host ignored the press
    expect(heard.ends.map((e) => e.replaces)).toEqual([undefined, undefined]);
    expect(f.doc.commitTextSelection(heard.ends[0]!.id), "the left-open id ended").toEqual([]);
    expect(f.doc.pendingTextSelection?.id).toBe(heard.ends[1]!.id);
    expect(allHighlights(f.doc)).toEqual([]);
  });
});

// =============================================================================
// The press is read once, by doodl
// =============================================================================

describe("the press is read once, by doodl", () => {
  it("a press on a page's text while pending gives exactly one press report, inside the press's dispatch", () => {
    for (const continues of [false, true]) {
      const f = host();
      const heard = listen(f.doc);
      f.gesture(0, f.words(0, [0, 0], [0, 0]), { detail: 2 });
      let seenInDispatch = -1;
      // a listener of the press itself, on the target in the bubble phase: after doodl's capture listener
      const target = f.pages[0]!.words[0]![0]!.parentElement!;
      target.addEventListener("mousedown", () => {
        seenInDispatch = heard.presses.length;
      });
      const event = f.press(0, { detail: continues ? 3 : 1 });
      expect(seenInDispatch, "the press report comes inside the press's dispatch").toBe(1);
      expect(heard.presses, "exactly one press report").toEqual([
        { pending: heard.ends[0]!.id, continues },
      ]);
      expect(event.defaultPrevented, "doodl leaves the press to the browser").toBe(false);
      removeTextSelectionStubs();
      installTextSelectionStubs();
    }
  });

  it("no press report without a pending selection, nor for a press outside every text layer", () => {
    const f = host();
    const heard = listen(f.doc);
    f.press(0);
    f.release();
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(heard.presses, "only presses on a page's text while pending").toEqual([]);
  });

  it("a press that does not continue is reported before anything it makes: the host's commit comes first", () => {
    const f = host();
    const { heard } = rulingHost(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    const first = heard.ends[0]!.id;
    let marksAtPress = -1;
    f.doc.on("textSelectionPress", () => {
      marksAtPress = allHighlights(f.doc).length;
    });
    f.gesture(1, f.words(1, [1, 0], [1, 1]));
    expect(heard.presses, "one press report").toEqual([{ pending: first, continues: false }]);
    expect(marksAtPress, "the host's commit ran in the press's own call").toBe(1);
    expect(heard.ends, "the next selection is reported as a new one").toHaveLength(2);
    expect(heard.ends[1]!.replaces).toBeUndefined();
  });

  it("continues: true for a third click and for Shift held while the browser's selection is the pending one", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 0]), { detail: 2 });
    f.press(0, { detail: 3 });
    expect(heard.presses.at(-1)?.continues, "continues on a third click").toBe(true);
    f.select(f.words(0, [0, 0], [0, 1]));
    f.release();
    f.press(0, { shift: true });
    expect(heard.presses.at(-1)?.continues, "continues with Shift on the pending selection").toBe(true);
    f.release();
    // the browser's selection moved away: Shift no longer continues it
    f.select(f.words(2, [1, 0], [1, 0]));
    f.press(0, { shift: true });
    expect(heard.presses.at(-1)?.continues, "Shift continues only the pending selection").toBe(false);
  });

  it("a click count above 1 continues only the selection the previous press made", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    f.gesture(1, null); // another press in between (a plain click elsewhere)
    f.press(1, { detail: 2 });
    expect(heard.presses.map((p) => p.continues), "a double-click elsewhere does not continue").toEqual([false, false]);
  });

  it("a continuing gesture always ends with exactly one end report", () => {
    const cases: [string, (f: TextFixture) => void][] = [
      ["a third click that changed the selection", (f) => f.gesture(0, f.words(0, [0, 0], [0, 1]), { detail: 3 })],
      ["a third click that changed nothing", (f) => f.gesture(0, f.words(0, [0, 0], [0, 0]), { detail: 3 })],
      ["a Shift-press on the same spot", (f) => {
        f.press(0, { shift: true });
        f.release();
      }],
      ["a Shift-press that ends on a caret", (f) => f.gesture(0, null, { shift: true })],
      ["a Shift-press that extends", (f) => f.gesture(0, f.words(0, [0, 0], [1, 1]), { shift: true })],
      ["a gesture cut short by a tool change", (f) => {
        f.press(0, { shift: true });
        f.doc.setTool("select");
      }],
      ["a gesture cut short by its page going away", (f) => {
        f.press(0, { detail: 3 });
        f.remount(0);
      }],
      ["a gesture whose frame never came, replaced by a plain press", (f) => {
        f.press(0, { detail: 3 });
        f.release(false);
        f.press(1);
      }],
    ];
    for (const [what, act] of cases) {
      const f = host();
      const heard = listen(f.doc);
      f.gesture(0, f.words(0, [0, 0], [0, 0]), { detail: 2 });
      const word = heard.ends[0]!;
      act(f);
      const after = heard.ends.slice(1);
      expect(after, `exactly one end report: ${what}`).toHaveLength(1);
      const end = after[0]!;
      if (end.id === word.id) {
        expect(end.replaces, `the same id again has no replaces: ${what}`).toBeUndefined();
      } else {
        expect(end.replaces, `a new id names the one it replaces: ${what}`).toBe(word.id);
      }
      removeTextSelectionStubs();
      installTextSelectionStubs();
    }
  });
});

// =============================================================================
// A changed selection is one mark
// =============================================================================

describe("a changed selection is one mark", () => {
  it("a triple-click with the ruling's host ends with one annotation of the final selection", () => {
    const f = host();
    const { last, heard } = rulingHost(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 0]), { detail: 2 });
    f.gesture(0, f.words(0, [0, 0], [0, 1]), { detail: 3 });
    expect(allHighlights(f.doc), "nothing committed at the third press").toEqual([]);
    expect(heard.ends.at(-1)?.replaces, "the line replaces the word").toBe(heard.ends[0]!.id);
    f.doc.commitTextSelection(last()!);
    expect(allHighlights(f.doc).map((h) => h.text), "one annotation, of the line").toEqual(["software platform"]);
  });

  it("a Shift-extend with the ruling's host ends with one annotation of the extended selection", () => {
    const f = host();
    const { last, heard } = rulingHost(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 0]));
    f.gesture(0, f.words(0, [0, 0], [1, 1]), { shift: true });
    expect(heard.ends.at(-1)?.replaces, "the extended selection replaces the first").toBe(heard.ends[0]!.id);
    f.doc.commitTextSelection(last()!);
    const texts = allHighlights(f.doc).map((h) => h.text);
    expect(texts, "one annotation, of the extended selection").toEqual([heard.ends.at(-1)!.text]);
    expect(texts[0]).toMatch(/^software platform.*custom build$/);
  });
});

// =============================================================================
// The record, not the browser
// =============================================================================

describe("the record, not the browser", () => {
  it("a commit after the browser's selection was cleared or changed makes the reported parts and text", () => {
    for (const change of ["cleared", "changed", "collapsed"] as const) {
      const f = host();
      const heard = listen(f.doc);
      f.gesture(0, f.words(0, [0, 0], [1, 0]));
      const reported = heard.ends[0]!;
      const selection = window.getSelection()!;
      if (change === "cleared") selection.removeAllRanges();
      if (change === "changed") f.select(f.words(2, [1, 1], [1, 1]));
      if (change === "collapsed") selection.collapse(f.pages[1]!.words[0]![0]!, 1);
      f.doc.commitTextSelection(reported.id);
      const [mark] = highlights(f.doc, "p1");
      expect(mark?.text, `the reported text (browser's selection ${change})`).toBe(reported.text);
      expect(mark?.rects, `the reported rects (browser's selection ${change})`).toEqual(reported.parts[0]!.rects);
      expect(allHighlights(f.doc)).toHaveLength(1);
      removeTextSelectionStubs();
      installTextSelectionStubs();
    }
  });

  it("the record is a copy: changing what the host was handed changes nothing", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    const reported = heard.ends[0]!;
    const rects = reported.parts[0]!.rects.map((r) => ({ ...r }));
    reported.parts[0]!.rects[0]!.x = 999;
    reported.parts[0]!.text = "changed";
    f.doc.commitTextSelection(reported.id);
    expect(highlights(f.doc, "p1")[0]?.rects).toEqual(rects);
    expect(highlights(f.doc, "p1")[0]?.text).toBe("software platform");
  });

  it("a part reports its page, its rects in page units and the text its mark stores", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.across(0));
    const s = heard.ends[0]!;
    expect(s.parts.map((p) => [p.pageId, p.text])).toEqual([
      ["p1", "build"],
      ["p2", "software"],
    ]);
    expect(s.text).toBe("build\nsoftware");
    f.doc.commitTextSelection(s.id);
    expect(highlights(f.doc, "p1")[0]?.text).toBe("build");
    expect(highlights(f.doc, "p2")[0]?.rects).toEqual(s.parts[1]!.rects);
  });

  it("the pending selection stays drawn: a preview on its page until the id ends, also on a remounted page", () => {
    const f = host();
    const heard = listen(f.doc);
    const preview = (page: number) =>
      (f.pages[page]!.view as unknown as { _preview: { rects: unknown[] } | null })._preview?.rects ?? null;
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    expect(preview(0), "drawn after the report").toEqual(heard.ends[0]!.parts[0]!.rects);
    f.remount(0);
    expect(preview(0), "drawn on the page's new view").toEqual(heard.ends[0]!.parts[0]!.rects);
    f.doc.cancelTextSelection(heard.ends[0]!.id);
    expect(preview(0), "gone when the id ends").toBeNull();
  });
});

// =============================================================================
// Commit equals commit mode
// =============================================================================

describe("commit equals commit mode", () => {
  const strip = (doc: AnnotationDocument) =>
    allHighlights(doc).map(({ rects, text, style, groupId, pageId }) => ({
      rects,
      text,
      style,
      pageId,
      grouped: groupId !== undefined,
    }));

  const GESTURES_COMPARED: [string, (f: TextFixture) => void][] = [
    ["a drag on one line", (f) => f.gesture(0, f.words(0, [0, 0], [0, 1]))],
    ["a drag over two lines", (f) => f.gesture(1, f.words(1, [0, 1], [1, 1]))],
    ["a selection across a page break", (f) => f.gesture(0, f.across(0))],
    ["a word next to another annotation's mark", (f) => {
      f.doc.transact("seed", (tx) =>
        tx.add("p1", {
          id: "other",
          type: "text-highlight",
          rects: [{ x: 10 + 9 * 8 + 2, y: 10, width: 64, height: 20 }],
          text: "platform",
          style: { fill: "#00f" },
        } as never)
      );
      f.gesture(0, f.words(0, [0, 0], [0, 0]));
    }],
  ];
  const SETTINGS: [string, Partial<PageViewOptions>][] = [
    ["the defaults", {}],
    ["section 11's pair: marks kept apart, a selection's own spans joined", { mergeHighlights: false, selectionOptions: { mergeHighlights: true } }],
  ];

  it("the same gesture gives the same marks, boxes, text and history in both modes", () => {
    for (const [settings, view] of SETTINGS) {
      for (const [what, act] of GESTURES_COMPARED) {
        const commit = setupTextPages({ view });
        act(commit);
        const expected = { marks: strip(commit.doc), undo: commit.doc.undoCount, label: commit.doc.historyState().undoLabel };
        removeTextSelectionStubs();
        installTextSelectionStubs();

        const f = setupTextPages({ view, document: { textSelection: "host" } });
        const heard = listen(f.doc);
        act(f);
        const made = f.doc.commitTextSelection(heard.ends.at(-1)!.id);
        expect(strip(f.doc), `same marks as commit mode: ${what}, ${settings}`).toEqual(expected.marks);
        expect(f.doc.undoCount, `same history as commit mode: ${what}, ${settings}`).toBe(expected.undo);
        expect(f.doc.historyState().undoLabel, `same history entry: ${what}, ${settings}`).toBe(expected.label);
        const fresh = allHighlights(f.doc).filter((h) => h.id !== "other").map((h) => h.id).sort();
        expect([...made].sort(), `the commit returns the marks it made: ${what}, ${settings}`).toEqual(fresh);
        removeTextSelectionStubs();
        installTextSelectionStubs();
      }
    }
  });

  it("text-unhighlight: a commit erases with the tool the selection was made with", () => {
    const f = setupTextPages({ document: { textSelection: "host" } });
    f.doc.setTextSelectionMode("commit");
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    expect(highlights(f.doc, "p1")).toHaveLength(1);
    flushFrames(); // commit mode's frame that clears the browser's selection
    f.doc.setTextSelectionMode("host");
    f.doc.setTool("text-unhighlight");
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    expect(highlights(f.doc, "p1"), "nothing erased before the commit").toHaveLength(1);
    f.doc.setTool("text-highlight"); // a tool change in between does not change what the selection does
    f.doc.commitTextSelection(heard.ends[0]!.id);
    expect(highlights(f.doc, "p1"), "erased by the commit").toHaveLength(0);
  });
});

// =============================================================================
// Default unchanged
// =============================================================================

describe("default unchanged", () => {
  it("with no option and with 'commit': marks at once, no text-selection event, the two calls make nothing", () => {
    for (const options of [undefined, { textSelection: "commit" as const }]) {
      const f = setupTextPages({ document: options });
      const heard = listen(f.doc);
      expect(f.doc.textSelectionMode, "the default mode is commit").toBe("commit");
      f.gesture(0, f.words(0, [0, 0], [0, 0]), { detail: 2 });
      f.gesture(0, f.words(0, [0, 0], [0, 1]), { detail: 3 });
      f.gesture(1, f.words(1, [0, 0], [0, 1]), { shift: true });
      expect(heard.ends, "no end report in commit mode").toEqual([]);
      expect(heard.presses, "no press report in commit mode").toEqual([]);
      expect(f.doc.pendingTextSelection).toBeNull();
      expect(allHighlights(f.doc).length, "commit mode marks at once").toBeGreaterThan(0);
      const marks = allHighlights(f.doc).length;
      expect(f.doc.commitTextSelection("text-selection-1")).toEqual([]);
      expect(f.doc.cancelTextSelection("text-selection-1")).toBe(false);
      expect(allHighlights(f.doc)).toHaveLength(marks);
      removeTextSelectionStubs();
      installTextSelectionStubs();
    }
  });
});

// =============================================================================
// Set once per document
// =============================================================================

describe("set once per document", () => {
  it("the document's mode holds on every page and across a page break", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    f.gesture(1, f.words(1, [0, 0], [0, 1]));
    f.gesture(2, f.words(2, [1, 0], [1, 1]));
    f.gesture(1, f.across(1));
    expect(heard.ends.map((e) => e.parts.map((p) => p.pageId).join("+")), "a report from every page").toEqual([
      "p1",
      "p2",
      "p3",
      "p2+p3",
    ]);
    expect(allHighlights(f.doc), "no page makes a mark by itself").toEqual([]);
  });

  it("a page view takes no mode of its own", () => {
    const options: PageViewOptions = {
      // @ts-expect-error the mode is the document's, never a page's
      textSelection: "host",
    };
    expect(options).toBeTruthy();
  });
});

// =============================================================================
// Never dropped by doodl while the document lives
// =============================================================================

describe("doodl never drops a pending selection by itself", () => {
  it("a tool change, read-only, a mode change, an option change and remounted pages leave it pending", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.across(0));
    const id = heard.ends[0]!.id;
    f.doc.setTool("rect");
    f.doc.setTool("text-highlight");
    f.doc.setReadOnly(true);
    f.doc.setReadOnly(false);
    f.doc.setTextSelectionMode("commit");
    f.doc.setTextSelectionMode("host");
    f.remount(0);
    f.remount(1);
    f.pages[1]!.view.setTextLayer(null);
    f.pages[1]!.view.setTextLayer(f.pages[1]!.layer);
    expect(f.doc.pendingTextSelection?.id, "still pending").toBe(id);
    expect(f.doc.commitTextSelection(id), "the commit still makes both parts").toHaveLength(2);
    expect(highlights(f.doc, "p1")).toHaveLength(1);
    expect(highlights(f.doc, "p2")).toHaveLength(1);
  });

  it("with every page gone it stays pending, and a commit still makes its marks", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(2, f.words(2, [0, 0], [0, 1]));
    for (const p of f.pages) p.view.destroy();
    expect(f.doc.pendingTextSelection?.id, "still pending with no page mounted").toBe(heard.ends[0]!.id);
    expect(f.doc.commitTextSelection(heard.ends[0]!.id)).toHaveLength(1);
    expect(highlights(f.doc, "p3")[0]?.text).toBe("software platform");
  });

  it("when the document goes, the pending selection goes with it: nothing made, nothing reported", () => {
    const f = host();
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    const id = heard.ends[0]!.id;
    getDocumentTextSelection(f.doc).destroy();
    expect(f.doc.pendingTextSelection).toBeNull();
    expect(f.doc.commitTextSelection(id)).toEqual([]);
    expect(allHighlights(f.doc)).toEqual([]);
    expect(heard.ends).toHaveLength(1);
  });
});

// =============================================================================
// No doodl key acts on a pending selection
// =============================================================================

describe("no doodl key acts on a pending selection", () => {
  it("Escape, Delete, Backspace, undo, redo, select-all and the arrows leave it as it was", () => {
    const f = host();
    const root = document.body.firstElementChild as HTMLElement;
    const unbind = bindDocumentInput(f.doc, root);
    const heard = listen(f.doc);
    f.gesture(0, f.words(0, [0, 0], [0, 1]));
    const pending = f.doc.pendingTextSelection;
    // a press inside the root first: the binder hears keys after one (jsdom has no PointerEvent)
    root.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    root.focus();
    const keys: KeyboardEventInit[] = [
      { key: "Escape" },
      { key: "Delete" },
      { key: "Backspace" },
      { key: "z", ctrlKey: true },
      { key: "z", ctrlKey: true, shiftKey: true },
      { key: "y", ctrlKey: true },
      { key: "a", ctrlKey: true },
      { key: "ArrowLeft" },
      { key: "ArrowDown", shiftKey: true },
      { key: "Enter" },
    ];
    for (const init of keys) {
      root.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
      expect(f.doc.pendingTextSelection, `${init.key} leaves the pending selection`).toEqual(pending);
    }
    expect(heard.ends, "no key reports a selection").toHaveLength(1);
    expect(allHighlights(f.doc), "no key makes a mark").toEqual([]);
    expect(f.doc.commitTextSelection(pending!.id), "the host still commits it").toHaveLength(1);
    unbind();
  });
});
