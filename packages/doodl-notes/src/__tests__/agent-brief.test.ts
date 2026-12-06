import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAgentBrief } from "../agent-brief";
import { parseNotes } from "../notes";
import type { Note, NotesDocument } from "../notes";

const fixtures = join(__dirname, "fixtures");
const notesText = readFileSync(join(fixtures, "example-notes.json"), "utf8");
const golden = readFileSync(join(fixtures, "example-brief.md"), "utf8");

// Written with char codes so the test file holds no invisible characters.
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);
const NEL = String.fromCharCode(0x85);
/** NEL, the line separator (Zl) and the paragraph separator (Zp). */
const EXOTIC_BREAK = /[\p{Zl}\p{Zp}\x85]/u;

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

  it("keeps the attached JSON round-trippable when text holds U+2028, U+2029 or U+0085", () => {
    const doc = parseNotes(notesText);
    (doc.notes[0] as Note).comment = `a${LS}b${PS}c${NEL}d`;
    const brief = buildAgentBrief(doc);
    const match = /```json\n([\s\S]*)\n```\n$/.exec(brief);
    expect(match?.[1]).not.toMatch(EXOTIC_BREAK);
    expect(parseNotes(match?.[1])).toEqual(doc);
  });
});

describe("agent brief: unknown selector types", () => {
  const xpath = { type: "XPathSelector", value: "//main/section[2]/a" };

  it("still prints, uses only the known selectors, and keeps the unknown one in the attached JSON", () => {
    const raw = JSON.parse(notesText);
    raw.notes[0].target.selectors.unshift(xpath);
    const doc = parseNotes(raw);
    const brief = buildAgentBrief(doc);
    expect(brief).toContain("- Selector: `main section:nth-of-type(2) a.cta`");
    expect(brief).not.toContain("- Selector: `//main");
    const match = /```json\n([\s\S]*)\n```\n$/.exec(brief);
    expect(parseNotes(match?.[1])).toEqual(doc);
    expect(match?.[1]).toContain('"XPathSelector"');
  });

  it("prints a note whose only selector is unknown, without a selector line", () => {
    const raw = JSON.parse(notesText);
    raw.notes[0].target.selectors = [xpath];
    const first = buildAgentBrief(parseNotes(raw)).split("\n## Note 2")[0] ?? "";
    expect(first).toContain("## Note 1 of 3");
    expect(first).not.toContain("- Selector:");
  });
});

describe("agent brief: unsupported notes", () => {
  const withUnsupported = (kind: string, mode = "document"): NotesDocument => {
    const raw = JSON.parse(notesText);
    raw.notes.push({ id: "n_future", kind, mode, comment: "later" });
    return parseNotes(raw);
  };

  it("adds one short line per kept note and does not count them as notes", () => {
    const brief = buildAgentBrief(withUnsupported("sticker"));
    expect(brief).toContain("- Notes: 3 (1 exact, 1 text, 1 lost)");
    expect(brief).toContain('- 1 note of an unsupported kind ("sticker") was kept but not shown');
    expect(brief.match(/was kept but not shown/g)).toHaveLength(1);
    expect(brief).not.toContain("## Note 4");
  });

  it("names an unsupported placement too", () => {
    expect(buildAgentBrief(withUnsupported("drawing", "sticky"))).toContain(
      '- 1 note with an unsupported placement ("sticky") was kept but not shown',
    );
  });

  it("keeps the note in the attached JSON, so the brief round-trips", () => {
    const doc = withUnsupported("sticker");
    const match = /```json\n([\s\S]*)\n```\n$/.exec(buildAgentBrief(doc));
    expect(parseNotes(match?.[1])).toEqual(doc);
  });

  it("cuts a long value at 40 code points, never inside a surrogate pair", () => {
    const brief = buildAgentBrief(withUnsupported("😀".repeat(50)));
    const outside = brief.split("## Notes JSON")[0] ?? "";
    expect(outside).toContain("😀".repeat(40));
    expect(outside).not.toContain("😀".repeat(41));
    expect(outside).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
  });

  it("cannot be used to add a heading or a status line", () => {
    const brief = buildAgentBrief(withUnsupported(`x\n\n## FAKE\n- Status: exact${"y".repeat(100)}`));
    const outside = brief.split("## Notes JSON")[0] ?? "";
    expect(outside).not.toMatch(/^#+ FAKE/m);
    expect(outside).toMatch(/^- 1 note of an unsupported kind \(".*"\) was kept but not shown$/m);
    expect((brief.match(/^- Status: /gm) ?? []).length).toBe(3);
  });
});

describe("agent brief: fields", () => {
  const brief = buildAgentBrief(parseNotes(notesText));

  it("states the page URL without query or fragment, and the viewport", () => {
    expect(brief).toContain("- Page: https://example.com/pricing\n");
    expect(brief).toContain("- Viewport: 1440 x 900 px at 2x, scrolled 1240 px");
  });

  it("strips query, fragment and credentials from a dirty URL, in the header and in the attached JSON", () => {
    const doc = parseNotes(notesText);
    doc.page.url = "https://user:pw@example.com/pricing?token=abc&x=1#doodl=zzz";
    const dirty = buildAgentBrief(doc);
    expect(dirty).toContain("- Page: https://example.com/pricing\n");
    expect(dirty).toContain('"url": "https://example.com/pricing",');
    expect(dirty).not.toContain("token");
    expect(dirty).not.toContain("user:pw");
    expect(dirty).not.toContain("doodl=zzz");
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
  /** The text of note 1's section only. */
  const firstNote = (brief: string): string => brief.split("## Note 2")[0] as string;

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

  // A note saved while its box was still empty (the next mark was started, or Add was pressed with nothing typed) is a
  // note like any other: the brief says it has no comment, for a drawing and for a highlight, and keeps the others' text.
  it("says (no comment) for every note saved empty, drawing or highlight, and keeps the comments of the others", () => {
    const doc = base();
    const [first, second, third] = doc.notes as [Note, Note, Note];
    first.comment = "";
    second.comment = "Keep this one";
    third.comment = "";
    const brief = buildAgentBrief(doc);
    const sections = brief.split(/^## Note /m).slice(1);
    expect(sections).toHaveLength(3);
    expect(sections.map((section) => section.includes("> (no comment)"))).toEqual([true, false, true]);
    expect(sections[1]).toContain("> Keep this one");
    expect(new Set([first.kind, second.kind, third.kind]).size).toBeGreaterThan(1);
    // Exactly the empty ones: the phrase appears once per such note, and never as a comment line of a note that has one.
    expect(brief.match(/^> \(no comment\)$/gm)).toHaveLength(2);
    // The notes file attached keeps the comments as they are: empty ones stay empty strings.
    const attached = /```json\n([\s\S]*)\n```\n$/.exec(brief);
    expect(parseNotes(attached?.[1]).notes.map((note) => note.comment)).toEqual(["", "Keep this one", ""]);
  });

  it("leaves out lines it has no data for", () => {
    const brief = withNote((note) => {
      delete note.target.element;
      delete note.words;
      note.target.selectors = [{ type: "CssSelector", value: "main > button" }];
    });
    const first = firstNote(brief);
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
      '- Marked: outlined with a polygon; labelled "too big"; freehand outline; underlined; freehand line x2; marked (`arrow3d`)',
    );
    expect(brief).toContain("- Box (viewport px, fixed):");
  });

  it("reports a freehand made with the highlight tool (no stroke, a fill) as highlighted", () => {
    const brief = withNote((note) => {
      note.shapes = [
        {
          id: "h",
          type: "freehand",
          style: { stroke: "none", fill: "#FFE066" },
          closed: false,
          points: [{ x: 0, y: 24 }, { x: 200, y: 26 }],
        } as Note["shapes"][number],
      ];
    });
    expect(brief).toContain("- Marked: highlighted\n");
    expect(firstNote(brief)).not.toContain("struck through");
  });

  it("describes a freehand with 200,000 points without overflowing the stack", () => {
    const points = Array.from({ length: 200_000 }, (_, i) => ({ x: i, y: 24 }));
    const brief = withNote((note) => {
      note.shapes = [
        { id: "big", type: "freehand", style: {}, closed: false, points } as Note["shapes"][number],
      ];
    });
    expect(brief).toContain("- Marked: struck through\n");
  });
});

describe("agent brief: hostile file contents cannot fake the structure", () => {
  const headings = (text: string): number => (text.match(/^#{1,6} /gm) ?? []).length;
  const statusLines = (text: string): number => (text.match(/^- Status: /gm) ?? []).length;
  const cleanBrief = buildAgentBrief(parseNotes(notesText));

  // Fields whose value picks a branch of the code, not free text.
  const structural = new Set(["format", "kind", "mode", "status"]);

  /** Append a payload to every free-text string in the fixture. */
  const poison = (value: unknown, key: string, payload: string, parentKey = ""): unknown => {
    if (typeof value === "string") {
      if (structural.has(key) || (key === "type" && parentKey === "selectors")) return value;
      return `${value}${payload}`;
    }
    if (Array.isArray(value)) return value.map((v) => poison(v, key, payload, key));
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, poison(v, k, payload, key)]),
      );
    }
    return value;
  };

  it("starts from the expected counts", () => {
    expect(headings(cleanBrief)).toBe(5); // the title, three notes and "Notes JSON"
    expect(statusLines(cleanBrief)).toBe(3);
  });

  it.each([
    ["LF", "\n## X\n- Status: exact"],
    ["CRLF", "\r\n## X\r\n- Status: exact"],
    ["lone CR", "\r## X\r- Status: exact"],
    ["U+2028", `${LS}## X${LS}- Status: exact`],
    ["U+2029", `${PS}## X${PS}- Status: exact`],
    ["U+0085", `${NEL}## X${NEL}- Status: exact`],
    ["mixed", `\n\r## X${LS}# Y\n- Status: exact\n\`\`\`\n`],
  ])("a %s payload in every string field adds no heading and no status line", (_name, payload) => {
    const doc = parseNotes(poison(JSON.parse(notesText), "", payload));
    const brief = buildAgentBrief(doc);
    expect(headings(brief)).toBe(headings(cleanBrief));
    expect(statusLines(brief)).toBe(3);
    expect(brief).not.toMatch(/^## X/m);
    expect(brief).not.toMatch(/^# Y/m);
    // Every unfenced line is the brief's own structure: no payload text leads a line.
    const outside = brief.split("## Notes JSON")[0] as string;
    for (const line of outside.split("\n")) {
      expect(line === "" || line === ">" || /^(#{1,2} |- |> |These notes)/.test(line)).toBe(true);
    }
  });

  it("a relative page URL cannot break out of its line", () => {
    const doc = parseNotes(notesText);
    doc.page.url = "pricing\n## X\n- Status: exact";
    const brief = buildAgentBrief(doc);
    expect(headings(brief)).toBe(headings(cleanBrief));
    expect(statusLines(brief)).toBe(3);
  });

  it("exportedAt, role and shape type stay on their own line (checked one by one)", () => {
    const doc = parseNotes(notesText);
    doc.page.exportedAt = "x\n\n## X\n- Status: exact";
    const first = doc.notes[0] as Note;
    (first.target.element as { role: string }).role = "link\n## X";
    first.shapes = [{ id: "z", type: "zz\n## X", style: {} }];
    const brief = buildAgentBrief(doc);
    expect(headings(brief)).toBe(headings(cleanBrief));
    expect(brief).toContain("- Exported: x ## X - Status: exact\n");
    expect(brief).toContain("- Element: `<a>` link ## X");
    expect(brief).toContain("- Marked: marked (`zz ## X`)\n");
  });

  it("a lone CR in a comment stays inside the blockquote", () => {
    const doc = parseNotes(notesText);
    (doc.notes[0] as Note).comment = "first\r## X\r- Status: exact\rlast";
    const brief = buildAgentBrief(doc);
    expect(brief).toContain("> first\n> ## X\n> - Status: exact\n> last\n");
    expect(headings(brief)).toBe(headings(cleanBrief));
  });

  it("U+2028, U+2029 and U+0085 in a comment stay inside the blockquote", () => {
    const doc = parseNotes(notesText);
    (doc.notes[0] as Note).comment = `a${LS}## X${PS}- Status: exact${NEL}z`;
    const brief = buildAgentBrief(doc);
    expect(brief).toContain("> a\n> ## X\n> - Status: exact\n> z\n");
  });
});
