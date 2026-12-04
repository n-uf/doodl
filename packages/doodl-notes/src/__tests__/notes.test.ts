import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NOTES_FORMAT,
  NOTES_VERSION,
  NotesFormatError,
  cleanPageUrl,
  createNotesDocument,
  migrate,
  parseNotes,
  serializeNotes,
} from "../notes";

const fixtureText = readFileSync(join(__dirname, "fixtures", "example-notes.json"), "utf8");
const fixture = (): Record<string, any> => JSON.parse(fixtureText);

describe("format constants", () => {
  it("defines the format id and version once", () => {
    expect(NOTES_FORMAT).toBe("doodl.notes");
    expect(NOTES_VERSION).toBe(1);
  });
});

describe("parseNotes: round trip", () => {
  it("reads the fixture and returns the same data", () => {
    expect(parseNotes(fixtureText)).toEqual(fixture());
  });

  it("round-trips through serializeNotes", () => {
    const doc = parseNotes(fixtureText);
    const again = parseNotes(serializeNotes(doc));
    expect(again).toEqual(doc);
    expect(JSON.parse(serializeNotes(doc))).toEqual(fixture());
  });

  it("accepts an already parsed object", () => {
    expect(parseNotes(fixture()).notes).toHaveLength(3);
  });

  it("keeps the core's shapes untouched, extra fields included", () => {
    const doc = parseNotes(fixtureText);
    expect(doc.notes[0]?.shapes[0]).toEqual(fixture().notes[0].shapes[0]);
  });

  it("accepts a notes document with no notes", () => {
    const doc = createNotesDocument({ url: "https://example.com/", exportedAt: "2026-12-04T10:00:00Z" });
    expect(parseNotes(serializeNotes(doc))).toEqual(doc);
  });
});

describe("parseNotes: rejects what it cannot read", () => {
  it("rejects text that is not JSON", () => {
    expect(() => parseNotes("{nope")).toThrow(NotesFormatError);
    expect(() => parseNotes("{nope")).toThrow(/not valid JSON/);
  });

  it("rejects a value that is not an object", () => {
    expect(() => parseNotes("[]")).toThrow(/expected a JSON object/);
    expect(() => parseNotes(null)).toThrow(/expected a JSON object/);
  });

  it("rejects an unknown format with a clear message", () => {
    const doc = fixture();
    doc.format = "doodl.web-notes";
    expect(() => parseNotes(doc)).toThrow(NotesFormatError);
    expect(() => parseNotes(doc)).toThrow('expected format "doodl.notes", found "doodl.web-notes"');
  });

  it("rejects a missing format", () => {
    const doc = fixture();
    delete doc.format;
    expect(() => parseNotes(doc)).toThrow(/found none/);
  });

  it("rejects a version above 1 and says what to do", () => {
    const doc = fixture();
    doc.version = 2;
    expect(() => parseNotes(doc)).toThrow(NotesFormatError);
    expect(() => parseNotes(doc)).toThrow(/version 2.*up to 1.*Update the library/);
  });

  it.each([0, -1, 1.5, "1", null])("rejects the version %j", (version) => {
    const doc = fixture();
    doc.version = version;
    expect(() => parseNotes(doc)).toThrow(/version must be a whole number/);
  });

  it("names the path of a bad field", () => {
    const doc = fixture();
    doc.notes[1].target.box.width = "wide";
    expect(() => parseNotes(doc)).toThrow("notes[1].target.box.width must be a finite number");
  });

  it("rejects an unknown note kind, mode and selector type", () => {
    const kind = fixture();
    kind.notes[0].kind = "sticker";
    expect(() => parseNotes(kind)).toThrow(/notes\[0\]\.kind must be one of "drawing", "highlight"/);

    const mode = fixture();
    mode.notes[0].mode = "sticky";
    expect(() => parseNotes(mode)).toThrow(/notes\[0\]\.mode must be one of/);

    const selector = fixture();
    selector.notes[0].target.selectors[0].type = "XPathSelector";
    expect(() => parseNotes(selector)).toThrow(/selectors\[0\]\.type must be/);
  });

  it("rejects a shape without id, type or style", () => {
    const doc = fixture();
    delete doc.notes[0].shapes[0].style;
    expect(() => parseNotes(doc)).toThrow("notes[0].shapes[0].style must be an object");
  });

  it("rejects two notes with the same id", () => {
    const doc = fixture();
    doc.notes[1].id = doc.notes[0].id;
    expect(() => parseNotes(doc)).toThrow(/more than one note/);
  });

  it("cuts long file strings in error messages and quotes them", () => {
    const long = `x${"y".repeat(5000)}\n## injected`;
    const format = fixture();
    format.format = long;
    const message = (): string => {
      try {
        parseNotes(format);
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    };
    expect(message().length).toBeLessThan(200);
    expect(message()).not.toContain("\n");

    const ids = fixture();
    ids.notes[0].id = long;
    ids.notes[1].id = long;
    let idMessage = "";
    try {
      parseNotes(ids);
    } catch (error) {
      idMessage = (error as Error).message;
    }
    expect(idMessage).toMatch(/more than one note/);
    expect(idMessage.length).toBeLessThan(200);
    expect(idMessage).not.toContain("\n");

    const attrs = fixture();
    attrs.notes[0].target.element.attributes = { [long]: 5 };
    let attrMessage = "";
    try {
      parseNotes(attrs);
    } catch (error) {
      attrMessage = (error as Error).message;
    }
    expect(attrMessage).toMatch(/must be a string/);
    expect(attrMessage.length).toBeLessThan(200);
  });

  it("rejects an unknown status", () => {
    const doc = fixture();
    doc.notes[0].status = "missing";
    expect(() => parseNotes(doc)).toThrow(/status must be one of/);
  });
});

describe("shapeVersion", () => {
  it("is written by createNotesDocument and serializeNotes, right after format and version", () => {
    const doc = createNotesDocument({ url: "https://example.com/", exportedAt: "2026-12-04T10:00:00Z" });
    expect(doc.shapeVersion).toBe(1);
    expect(Object.keys(JSON.parse(serializeNotes(doc))).slice(0, 3)).toEqual(["format", "version", "shapeVersion"]);
  });

  it("is written by serializeNotes even when the document object lacks it", () => {
    const doc = parseNotes(fixtureText) as Record<string, any>;
    delete doc.shapeVersion;
    const written = JSON.parse(serializeNotes(doc as any));
    expect(written.shapeVersion).toBe(1);
    expect(Object.keys(written).slice(0, 3)).toEqual(["format", "version", "shapeVersion"]);
  });

  it("is read from the file", () => {
    expect(parseNotes(fixtureText).shapeVersion).toBe(1);
  });

  it("reads a file without it as shape version 1, and writes it back", () => {
    const doc = fixture();
    delete doc.shapeVersion;
    const parsed = parseNotes(doc);
    expect(parsed.shapeVersion).toBe(1);
    expect(JSON.parse(serializeNotes(parsed)).shapeVersion).toBe(1);
  });

  it("rejects a shapeVersion above what the library knows, and says to update", () => {
    const doc = fixture();
    doc.shapeVersion = 2;
    expect(() => parseNotes(doc)).toThrow(NotesFormatError);
    expect(() => parseNotes(doc)).toThrow(/newer doodl.*shape version 2.*up to 1.*Update the library/);
  });

  it.each([0, -1, 1.5, "1", null])("rejects the shapeVersion %j", (shapeVersion) => {
    const doc = fixture();
    doc.shapeVersion = shapeVersion;
    expect(() => parseNotes(doc)).toThrow(/shapeVersion must be a whole number/);
  });
});

describe("page URL clean-up", () => {
  it.each([
    ["https://example.com/pricing?token=abc#top", "https://example.com/pricing"],
    ["https://example.com/pricing#doodl=eJxLz", "https://example.com/pricing"],
    ["https://example.com/pricing?x=1", "https://example.com/pricing"],
    ["https://user:secret@example.com/a/b?q=1#h", "https://example.com/a/b"],
    ["http://localhost:3000/app?session=1", "http://localhost:3000/app"],
    ["https://example.com/pricing", "https://example.com/pricing"],
    ["/pricing?x=1#y", "/pricing"],
    ["pricing#top", "pricing"],
    ["//user:pw@host.example/p?q#h", "//host.example/p"],
    ["//host.example:8080/p/q?x=1", "//host.example:8080/p/q"],
    ["file:///Users/someone/site/index.html?x=1#top", "file:///…/index.html"],
    ["file:///C:/Users/someone/site/a.html", "file:///…/a.html"],
    ["file://nas.local/share/someone/b.html", "file:///…/b.html"],
    ["file:///…/index.html", "file:///…/index.html"],
  ])("cleanPageUrl(%s) = %s", (input, expected) => {
    expect(cleanPageUrl(input)).toBe(expected);
  });

  it("leaves no local path or user name from a file: URL in a notes file", () => {
    const doc = fixture();
    doc.page.url = "file:///Users/someone/secret-project/index.html?x=1";
    const text = serializeNotes(parseNotes(doc));
    expect(text).not.toContain("someone");
    expect(text).not.toContain("secret-project");
    expect(JSON.parse(text).page.url).toBe("file:///…/index.html");
  });

  it("strips query and fragment when a file is read", () => {
    const doc = fixture();
    doc.page.url = "https://example.com/pricing?token=abc&utm=x#doodl=zzz";
    expect(parseNotes(doc).page.url).toBe("https://example.com/pricing");
  });

  it("strips query and fragment when a file is written", () => {
    const doc = parseNotes(fixtureText);
    doc.page.url = "https://example.com/pricing?token=abc#top";
    expect(JSON.parse(serializeNotes(doc)).page.url).toBe("https://example.com/pricing");
  });

  it("strips query and fragment in createNotesDocument", () => {
    expect(createNotesDocument({ url: "https://example.com/a?b=1#c" }).page.url).toBe("https://example.com/a");
  });
});

describe("migrate", () => {
  it("passes a version 1 document through unchanged", () => {
    const doc = fixture();
    expect(migrate(doc)).toEqual(fixture());
  });
});
