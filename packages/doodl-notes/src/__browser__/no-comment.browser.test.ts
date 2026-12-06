/**
 * A note with no comment (saved while its box was still empty: Add with nothing typed, or the next mark started) reads
 * "(no comment)" wherever comments show: the list of notes and the open note. A comment of blanks only is none too, as in
 * the agent brief (it can come from an imported file). The brief's own tests are in `__tests__/agent-brief.test.ts`.
 */

import { afterEach, describe, expect, it } from "vitest";
import example from "../__tests__/fixtures/example-notes.json";
import { openNoteList } from "../note-list";
import { openNoteView } from "../note-view";
import { parseNotes } from "../notes";
import type { Note } from "../notes";

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

function shadow(): ShadowRoot {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  return host.attachShadow({ mode: "open" });
}

/** The fixture's first note, with this comment. */
function noteWith(comment: string): Note {
  const note = { ...(parseNotes(example).notes[0] as Note), comment };
  return note;
}

const none = "(no comment)";

describe("a note with no comment", () => {
  for (const [label, comment] of [
    ["empty", ""],
    ["blanks only", "  \n\t "],
  ] as const) {
    it(`reads "(no comment)" in the list of notes (${label}), and keeps the text of a note that has one`, () => {
      const root = shadow();
      const list = openNoteList({
        doc: document,
        root,
        notes: [noteWith(comment), noteWith("  Make it stand out  ")],
        stateOf: () => undefined,
        deletable: () => true,
        unsupported: [],
        onPick() {},
        onDelete() {},
        onDeleteAll() {},
        onClose() {},
      });
      const snippets = [...root.querySelectorAll(".pick .snip")].map((snip) => snip.textContent);
      // (A comment that is there is shown as it is, not trimmed.)
      expect(snippets).toEqual([none, "  Make it stand out  "]);
      list.destroy();
    });

    it(`reads "(no comment)", muted, in the open note's box (${label})`, () => {
      const root = shadow();
      const view = openNoteView({
        doc: document,
        root,
        note: noteWith(comment),
        number: 1,
        readOnly: false,
        near: () => ({ x: 100, y: 100, width: 20, height: 20 }),
        onSave() {},
        onColor() {},
        onDelete() {},
        onClose() {},
        focus: false,
      });
      const text = root.querySelector(".card .text") as HTMLElement;
      expect(text.textContent).toBe(none);
      expect(text.classList.contains("muted")).toBe(true);
      view.update(noteWith("A comment"));
      expect(text.textContent).toBe("A comment");
      expect(text.classList.contains("muted")).toBe(false);
      view.destroy();
    });
  }
});
