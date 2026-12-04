import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAgentBrief } from "../agent-brief";
import { parseNotes } from "../notes";
import type { Note, NotesDocument } from "../notes";

const fixtures = join(__dirname, "fixtures");
const notesText = readFileSync(join(fixtures, "example-notes.json"), "utf8");
const golden = readFileSync(join(fixtures, "example-brief.md"), "utf8");

describe("agent brief: golden test", () => {
  it("matches the golden brief for the three-note fixture (a drawing, a highlight, a lost note)", () => {
    expect(buildAgentBrief(parseNotes(notesText))).toBe(golden);
  });

  it("is the same every time", () => {
    const doc = parseNotes(notesText);
    expect(buildAgentBrief(doc)).toBe(buildAgentBrief(doc));
  });

  it("attaches the notes JSON, which parses back to the same notes", () => {
    const doc = parseNotes(notesText);
    const match = /```json\n([\s\S]*)\n```\n$/.exec(buildAgentBrief(doc));
    expect(match).not.toBeNull();
    expect(parseNotes(match?.[1])).toEqual(doc);
  });
});

describe("agent brief: fields", () => {
  const brief = buildAgentBrief(parseNotes(notesText));

  it("states the page URL without query or fragment, and the viewport", () => {
    expect(brief).toContain("- Page: https://example.com/pricing\n");
    expect(brief).toContain("- Viewport: 1440 x 900 px at 2x, scrolled 1240 px");
  });

  it("quotes the comment, keeping line breaks", () => {
    expect(brief).toContain("> Make this button stand out");
    expect(brief).toContain("> This claim needs a source.\n> Link the study or cut the sentence.");
  });

  it("gives selector, element path, element, test attributes, classes, selected and nearby text", () => {
    expect(brief).toContain("- Selector: `main section:nth-of-type(2) a.cta`");
    expect(brief).toContain("- Element path: `main > section:nth-of-type(2) > a.cta`");
    expect(brief).toContain('- Element: `<a>` link "Start free trial"');
    expect(brief).toContain('- Test attributes: `data-testid="pricing-cta"`');
    expect(brief).toContain("- Classes: `cta`");
    expect(brief).toContain('- Selected text: "Start free trial"');
    expect(brief).toContain('- Nearby text: "Pro plan · $12 a month"');
  });

  it("says in plain words what was drawn", () => {
    expect(brief).toContain("- Marked: circled");
    expect(brief).toContain("- Marked: highlighted the selected text");
    expect(brief).toContain("- Marked: boxed; struck through");
  });

  it("shows the status and the box, and marks the lost note", () => {
    expect(brief).toContain("- Notes: 3 (1 exact, 1 text, 1 lost)");
    expect(brief).toContain("- Status: lost (not found on the page");
    expect(brief).toContain("- Box (document px): x 612, y 1480, 216 x 48");
  });

  it("never prints the words 'open source' or names another tool", () => {
    expect(brief.toLowerCase()).not.toContain("open source");
  });
});

describe("agent brief: edge cases", () => {
  const base = (): NotesDocument => parseNotes(notesText);
  const withNote = (patch: (note: Note) => void): string => {
    const doc = base();
    const note = doc.notes[0] as Note;
    patch(note);
    return buildAgentBrief(doc);
  };

  it("handles a document with no notes", () => {
    const doc = base();
    doc.notes = [];
    const brief = buildAgentBrief(doc);
    expect(brief).toContain("- Notes: 0\n");
    expect(brief).not.toContain("## Note 1");
  });

  it("handles a page without a title", () => {
    const doc = base();
    delete doc.page.title;
    expect(buildAgentBrief(doc).startsWith("# Review notes\n")).toBe(true);
  });

  it("shows an empty comment and a missing status honestly", () => {
    const brief = withNote((note) => {
      note.comment = "  ";
      delete note.status;
    });
    expect(brief).toContain("> (no comment)");
    expect(brief).toContain("- Status: unchecked");
  });

  it("leaves out lines it has no data for", () => {
    const brief = withNote((note) => {
      delete note.target.element;
      delete note.words;
      note.target.selectors = [{ type: "CssSelector", value: "main > button" }];
    });
    const first = brief.split("## Note 2")[0] as string;
    expect(first).not.toContain("- Element:");
    expect(first).not.toContain("- Element path:");
    expect(first).not.toContain("- Selected text:");
    expect(first).not.toContain("- Nearby text:");
    expect(first).toContain("- Selector: `main > button`");
  });

  it("falls back to the quoted text when there are no words", () => {
    const brief = withNote((note) => {
      delete note.words;
    });
    expect(brief).toContain('- Selected text: "Start free trial"');
  });

  it("keeps backticks in a selector and in the JSON from breaking the Markdown", () => {
    const brief = withNote((note) => {
      note.target.selectors = [{ type: "CssSelector", value: 'a[title="`x`"]' }];
      note.comment = "Use ``` carefully";
    });
    expect(brief).toContain("- Selector: ``a[title=\"`x`\"]``");
    expect(brief).toContain("````json");
  });

  it("describes other marks and a fixed placement", () => {
    const brief = withNote((note) => {
      note.mode = "fixed";
      note.shapes = [
        { id: "a", type: "polygon", style: {} },
        { id: "b", type: "text", style: {}, text: "too big" } as Note["shapes"][number],
        { id: "c", type: "freehand", style: {}, closed: true, points: [] } as Note["shapes"][number],
        { id: "d", type: "freehand", style: {}, closed: false, points: [{ x: 0, y: 40 }, { x: 200, y: 44 }] } as Note["shapes"][number],
        { id: "e", type: "freehand", style: {}, closed: false, points: [{ x: 0, y: 0 }, { x: 10, y: 40 }] } as Note["shapes"][number],
        { id: "f", type: "freehand", style: {}, closed: false, points: [{ x: 0, y: 5 }, { x: 200, y: 8 }] } as Note["shapes"][number],
        { id: "g", type: "arrow3d", style: {} },
      ];
    });
    expect(brief).toContain(
      '- Marked: outlined with a polygon; labelled "too big"; freehand outline; underlined; freehand line x2; marked (arrow3d)',
    );
    expect(brief).toContain("- Box (viewport px, fixed):");
  });
});
