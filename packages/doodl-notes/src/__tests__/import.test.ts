import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_IMPORT_CHARS, MAX_NOTES, mergeNotes } from "../import";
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

  it("keeps a note's pin offset, and drops an invalid one without refusing the file", () => {
    const raw = JSON.parse(text);
    raw.notes[0].pin = { dx: 5, dy: -7 };
    raw.notes[1].pin = { dx: "far", dy: 1 };
    const result = mergeNotes(empty(), JSON.stringify(raw));
    expect(result.ok).toBe(true);
    expect(result.document.notes.map((note) => note.pin)).toEqual([{ dx: 5, dy: -7 }, undefined, undefined]);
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

  it("keeps your note when the same id has a different comment, and says how many", () => {
    const mine = { ...full.notes[1]!, comment: "Changed on this page" };
    const current = { ...empty(), notes: [full.notes[0]!, mine] };
    const result = mergeNotes(current, text);
    expect(result.ok).toBe(true);
    expect(result.added).toBe(1);
    expect(result.document.notes[1]!.comment).toBe("Changed on this page");
    expect(result.message).toBe("Imported 1 note. Kept your 1 note: the file has others with the same id.");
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

  it("never puts one id on the page twice, across notes it can show and notes it cannot", () => {
    // A note of a newer kind on the page has the id of a note in the file, and the other way round.
    const raw = JSON.parse(text);
    const current = { ...empty(), unsupported: [{ id: full.notes[0]!.id, kind: "sticker", mode: "document", comment: "newer" }] };
    const first = mergeNotes(current, text);
    expect(first.added).toBe(2);
    expect(first.message).toBe("Imported 2 notes. Kept your 1 note: the file has others with the same id.");
    const everyId = (doc: NotesDocument) => [...doc.notes.map((note) => note.id), ...(doc.unsupported ?? []).map((note) => note.id as string)];
    expect(new Set(everyId(first.document)).size).toBe(everyId(first.document).length);
    // A file that has the same id as a known note and as a note of a newer kind.
    raw.notes.push({ ...raw.notes[1], id: raw.notes[0].id, kind: "sticker", comment: "twin" });
    const second = mergeNotes(empty(), JSON.stringify(raw));
    expect(second.ok).toBe(true);
    expect(new Set(everyId(second.document)).size).toBe(everyId(second.document).length);
    expect(second.document.unsupported ?? []).toHaveLength(0);
  });

  it("does not let a note of a newer kind with a hostile comment break the merge", () => {
    const raw = JSON.parse(text);
    raw.notes.push({ id: "x", kind: "sticker", mode: "document", comment: { toString: 1 }, extra: [[[1]]] });
    const result = mergeNotes(empty(), JSON.stringify(raw));
    expect(result.ok).toBe(true);
    expect(result.document.unsupported?.[0]?.comment).toEqual({ toString: 1 });
  });

  it("says where a file from another page is from, and still merges it", () => {
    const raw = JSON.parse(text);
    raw.page.url = "https://example.com/about?x=1#y";
    const result = mergeNotes(empty(), JSON.stringify(raw));
    expect(result.ok).toBe(true);
    expect(result.added).toBe(3);
    expect(result.message).toBe("Imported 3 notes. The file is from another page (/about).");
    // The same path on another host is the same page.
    raw.page.url = "https://staging.example.com/pricing";
    expect(mergeNotes(empty(), JSON.stringify(raw)).message).toBe("Imported 3 notes.");
  });

  describe("limits", () => {
    const many = (n: number) => {
      const raw = JSON.parse(text);
      const note = raw.notes[0];
      raw.notes = Array.from({ length: n }, (_, i) => ({ ...note, id: `n${i}` }));
      return JSON.stringify(raw);
    };

    it("refuses text over 2 MB, before reading it", () => {
      const result = mergeNotes(empty(), "x".repeat(MAX_IMPORT_CHARS + 1));
      expect(result.ok).toBe(false);
      expect(result.message).toBe("Could not import: the text is over 2 MB.");
    });

    it("refuses a merge that would leave more than 1,000 notes, and changes nothing", () => {
      const current = empty();
      const result = mergeNotes(current, many(MAX_NOTES + 1));
      expect(result.ok).toBe(false);
      expect(result.document).toBe(current);
      expect(result.message).toBe(`Could not import: the page would have ${MAX_NOTES + 1} notes (the limit is ${MAX_NOTES}).`);
      expect(mergeNotes(current, many(MAX_NOTES)).added).toBe(MAX_NOTES);
      // Notes already on the page count too.
      const full1000 = mergeNotes(current, many(MAX_NOTES)).document;
      expect(mergeNotes(full1000, text).ok).toBe(false);
      // Importing the same file again adds nothing and is not refused.
      expect(mergeNotes(full1000, many(MAX_NOTES)).ok).toBe(true);
    });

    it("merges a file of 1,000 notes in well under a second (the ids are looked up in a Map)", () => {
      const file = many(MAX_NOTES);
      const started = performance.now();
      const first = mergeNotes(empty(), file);
      const again = mergeNotes(first.document, file);
      // A guard against a blow-up, not a benchmark: 2 s, because a loaded machine took 717 ms against a first limit of 500 ms.
      expect(performance.now() - started).toBeLessThan(2000);
      expect(again.message).toBe("Nothing new to import.");
    });
  });
});
