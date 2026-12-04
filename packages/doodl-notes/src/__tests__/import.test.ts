import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mergeNotes } from "../import";
import { createNotesDocument, parseNotes, serializeNotes } from "../notes";
import type { NotesDocument } from "../notes";

const text = readFileSync(join(__dirname, "fixtures", "example-notes.json"), "utf8");
const full = parseNotes(text);
const empty = (): NotesDocument => createNotesDocument({ url: "https://example.com/pricing" });
const ids = (doc: NotesDocument) => doc.notes.map((note) => note.id);

describe("mergeNotes", () => {
  it("adds every note of a file to an empty page, and drops the export-time status", () => {
    const withStatus = serializeNotes({ ...full, notes: full.notes.map((note) => ({ ...note, status: "lost" as const })) });
    const result = mergeNotes(empty(), withStatus);
    expect(result.ok).toBe(true);
    expect(result.added).toBe(3);
    expect(result.message).toBe("Imported 3 notes.");
    expect(ids(result.document)).toEqual(ids(full));
    expect(result.document.notes.every((note) => note.status === undefined)).toBe(true);
  });

  it("adds new ids after the notes already there, and leaves the same note alone", () => {
    const first = full.notes[0]!;
    const current = { ...empty(), notes: [first] };
    const result = mergeNotes(current, text);
    expect(result.ok).toBe(true);
    expect(result.added).toBe(2);
    expect(ids(result.document)).toEqual(ids(full));
    expect(result.document.notes[0]).toBe(first);
    // Importing the same file again changes nothing.
    const again = mergeNotes(result.document, text);
    expect(again.added).toBe(0);
    expect(again.message).toBe("Nothing new to import.");
    expect(ids(again.document)).toEqual(ids(full));
  });

  it("keeps your note when the same id has a different comment, and says which one", () => {
    const mine = { ...full.notes[1]!, comment: "Changed on this page" };
    const current = { ...empty(), notes: [full.notes[0]!, mine] };
    const result = mergeNotes(current, text);
    expect(result.ok).toBe(true);
    expect(result.added).toBe(1);
    expect(result.document.notes[1]!.comment).toBe("Changed on this page");
    expect(result.message).toBe("Imported 1 note. Kept your note 2: the file has another note with that id.");
  });

  it("changes nothing and says why when the text is not a notes file", () => {
    const current = { ...empty(), notes: [full.notes[0]!] };
    for (const [input, reason] of [
      ["not json at all", /not valid JSON/],
      ["[1, 2]", /expected a JSON object/],
      [JSON.stringify({ format: "something.else", version: 1 }), /expected format "doodl.notes"/],
      [JSON.stringify({ ...JSON.parse(text), version: 99 }), /version 99/],
      [JSON.stringify({ ...JSON.parse(text), notes: [{ id: "x" }] }), /notes\[0\]/],
    ] as const) {
      const result = mergeNotes(current, input);
      expect(result.ok, input).toBe(false);
      expect(result.added).toBe(0);
      expect(result.document).toBe(current);
      expect(result.message).toMatch(/^Could not import: /);
      expect(result.message).toMatch(reason);
    }
  });

  it("keeps notes this version cannot show, once per id", () => {
    const raw = JSON.parse(text);
    raw.notes.push({ ...raw.notes[0], id: "later-1", kind: "sticker", comment: "From a newer doodl" });
    const file = JSON.stringify(raw);
    const result = mergeNotes(empty(), file);
    expect(result.ok).toBe(true);
    expect(result.added).toBe(4);
    expect(result.message).toBe("Imported 4 notes. 1 note made by a newer doodl can't be shown.");
    expect(result.document.unsupported?.map((note) => note.id)).toEqual(["later-1"]);
    expect(mergeNotes(result.document, file).document.unsupported).toHaveLength(1);
  });
});
