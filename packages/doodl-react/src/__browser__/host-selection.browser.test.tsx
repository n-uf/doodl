/**
 * Text selection mode "host" in a real browser (i1245): doodl hands a finished
 * text selection to the host, reports a press on the page's text while one is
 * pending (inside that press's dispatch, `continues` for a third click or a
 * Shift-press on it), and makes the mark only when the host commits it.
 *
 * The host here is the one the bar ruling describes: a press that does not
 * continue commits the pending id in the press's own call, a continuing one
 * commits nothing, and the last reported id is committed when the person is
 * done. Two pages share one document (the two-page fixture, the text-highlight
 * tool), the real mouse of Playwright drives the gestures (click counts and
 * Shift as Chromium hears them).
 */

import type { DrawShape, PendingTextSelection, TextSelectionPress } from "@n-uf/doodl";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { holdKey, moveTo, press, release } from "./mouse";
import {
  mountTwoPageFixture,
  TEXT_LINE_HEIGHT,
  TEXT_TOP,
  type MountedFixture,
  type PageNumber,
} from "./two-page-fixture";

interface HighlightLike extends DrawShape {
  rects: { x: number; y: number; width: number; height: number }[];
  text: string;
}

const fixture: { current: MountedFixture | null } = { current: null };

function fx(): MountedFixture {
  if (!fixture.current) throw new Error("fixture is not mounted");
  return fixture.current;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const settle = (): Promise<void> => wait(80);

/** Client point of a page point (page units, scale 1) in a page's text layer. */
function clientPoint(page: PageNumber, x: number, line: number): { x: number; y: number } {
  const box = fx().textLayer(page).getBoundingClientRect();
  return { x: box.left + x, y: box.top + TEXT_TOP + (line - 0.5) * TEXT_LINE_HEIGHT };
}

/** One click (press and release) with the click count Chromium gives that press. */
async function click(page: PageNumber, x: number, line: number, count = 1): Promise<void> {
  const p = clientPoint(page, x, line);
  await moveTo(p.x, p.y);
  await press(count);
  await release(count);
}

/** Line k of page n reads "Page n line k text" in 14 px monospace: x of the word "line" on it. */
const WORD_X = 10 + 9 * 8.4;

const highlights = (): HighlightLike[] =>
  ([1, 2] as const).flatMap((page) =>
    fx()
      .controller(page)
      .getShapes()
      .filter((s) => s.type === "text-highlight") as HighlightLike[],
  );

interface Host {
  ends: PendingTextSelection[];
  presses: TextSelectionPress[];
  last(): string | null;
}

/** The ruling's host on the fixture's document. */
function rulingHost(): Host {
  const doc = fx().doc;
  const host: Host = { ends: [], presses: [], last: () => host.ends.at(-1)?.id ?? null };
  doc.on("textSelectionEnd", (s) => host.ends.push(s));
  doc.on("textSelectionPress", (p) => {
    host.presses.push(p);
    if (!p.continues) doc.commitTextSelection(p.pending);
  });
  return host;
}

beforeEach(async () => {
  fixture.current = await mountTwoPageFixture({ scale: 1, tool: "text-highlight", text: true });
  fx().doc.setTextSelectionMode("host");
});

afterEach(async () => {
  await holdKey("Shift", "up");
  window.getSelection()?.removeAllRanges();
  fixture.current?.unmount();
  fixture.current = null;
});

describe("host mode in Chromium: a changed selection is one mark", () => {
  for (const gap of [30, 150, 300]) {
    it(`a double then a triple click, ${gap} ms between presses, ends with one annotation of the line`, async () => {
      const host = rulingHost();
      await click(1, WORD_X, 3, 1);
      await wait(gap);
      await click(1, WORD_X, 3, 2);
      await wait(gap);
      const word = host.ends.at(-1);
      await click(1, WORD_X, 3, 3);
      await settle();

      expect(word?.text, "the double click reported the word").toBe("line");
      expect(host.presses.at(-1), "the third press continues the word").toEqual({ pending: word!.id, continues: true });
      expect(highlights(), "nothing committed at the third press").toEqual([]);
      const line = host.ends.at(-1)!;
      expect(line.replaces, "the line replaces the word").toBe(word!.id);
      expect(line.text).toBe("Page 1 line 3 text");

      fx().doc.commitTextSelection(host.last()!);
      await settle();
      expect(highlights().map((h) => h.text), "one annotation, of the final selection").toEqual(["Page 1 line 3 text"]);
    });
  }

  it("a Shift-press on the pending selection extends it: one annotation of the extended selection", async () => {
    const host = rulingHost();
    await click(1, WORD_X, 3, 1);
    await wait(30);
    await click(1, WORD_X, 3, 2);
    await settle();
    const word = host.ends.at(-1)!;
    await holdKey("Shift", "down");
    await click(1, 10 + 13.5 * 8.4, 4); // inside "text" of line 4
    await holdKey("Shift", "up");
    await settle();

    expect(host.presses.at(-1), "Shift on the pending selection continues it").toEqual({ pending: word.id, continues: true });
    const extended = host.ends.at(-1)!;
    expect(extended.replaces, "the extended selection replaces the word").toBe(word.id);
    expect(extended.text).toMatch(/^line 3 text\s+Page 1 line 4/);
    expect(highlights(), "nothing committed by the Shift-press").toEqual([]);

    fx().doc.commitTextSelection(host.last()!);
    await settle();
    expect(highlights().map((h) => h.text)).toEqual([extended.text]);
  });

  it("a drag makes nothing until the commit; the next selection's press commits it, once", async () => {
    const host = rulingHost();
    const a = clientPoint(2, 12, 2);
    const b = clientPoint(2, 120, 3);
    await moveTo(a.x, a.y);
    await press();
    await moveTo(b.x, b.y, 6);
    await release();
    await settle();
    expect(host.ends, "one report for the drag").toHaveLength(1);
    expect(highlights(), "no mark before the commit").toEqual([]);
    const dragged = host.ends[0]!;
    expect(dragged.parts.map((p) => p.pageId)).toEqual(["2"]);

    // the next selection: its press commits the dragged one (the ruling's host)
    await click(1, WORD_X, 5, 1);
    await wait(30);
    await click(1, WORD_X, 5, 2);
    await settle();
    expect(host.presses[0], "a plain press does not continue").toEqual({ pending: dragged.id, continues: false });
    const marks = highlights();
    expect(marks, "the dragged selection's one mark").toHaveLength(1);
    expect(marks[0]!.text).toBe(dragged.text);
    expect(marks[0]!.rects).toEqual(dragged.parts[0]!.rects);
    expect(fx().doc.commitTextSelection(dragged.id), "a second commit makes nothing").toEqual([]);
  });
});

describe("host mode in Chromium: the record, not the browser", () => {
  it("a press on a button outside the document, then a cleared selection: the commit makes the reported mark", async () => {
    const host = rulingHost();
    const button = document.createElement("button");
    button.textContent = "Here only";
    document.body.appendChild(button);
    await click(2, WORD_X, 6, 1);
    await wait(30);
    await click(2, WORD_X, 6, 2);
    await settle();
    const reported = host.ends.at(-1)!;

    const box = button.getBoundingClientRect();
    await moveTo(box.left + 5, box.top + 5);
    await press();
    await release();
    window.getSelection()?.removeAllRanges();
    await settle();

    expect(host.presses, "a press outside the page text is the host's to read").toEqual([]);
    expect(fx().doc.pendingTextSelection?.id, "still pending").toBe(reported.id);
    fx().doc.commitTextSelection(reported.id);
    await settle();
    expect(highlights().map((h) => h.text)).toEqual([reported.text]);
    button.remove();
  });
});

describe("host mode in Chromium: what moves the focus on a press (for the host's hold)", () => {
  it("the document root takes focus at pointerdown, so a control outside loses it before doodl's press report", async () => {
    const doc = fx().doc;
    const order: string[] = [];
    await click(1, WORD_X, 7, 1);
    await wait(30);
    await click(1, WORD_X, 7, 2);
    await settle();
    expect(doc.pendingTextSelection, "a pending selection").not.toBeNull();

    const button = document.createElement("button");
    button.textContent = "Everywhere";
    document.body.appendChild(button);
    button.focus();
    const log = (name: string) => () => order.push(name);
    // on the window, in the capture phase: before every listener of the document (doodl's included)
    const offs = ["pointerdown", "mousedown"].map((type) => {
      const fn = log(type);
      window.addEventListener(type, fn, true);
      return () => window.removeEventListener(type, fn, true);
    });
    button.addEventListener("focusout", log("focusout"));
    const offPress = doc.on("textSelectionPress", log("press report"));

    await click(1, WORD_X, 8, 1);
    await settle();
    for (const off of offs) off();
    offPress();
    button.remove();

    // pointerdown (the root takes focus in its capture listener) → focusout of the control → mousedown → the report
    expect(order.slice(0, 4), "the order of one press").toEqual(["pointerdown", "focusout", "mousedown", "press report"]);
  });
});
