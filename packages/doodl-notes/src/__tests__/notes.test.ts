import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NOTES_FORMAT,
  NOTES_VERSION,
  NotesFormatError,
  cleanPageUrl,
  createNotesDocument,
  isKnownSelector,
  knownSelectors,
  migrate,
  parseNotes,
  serializeNotes,
  statusFromSelectors,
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

  it("rejects an unknown note kind and mode", () => {
    const kind = fixture();
    kind.notes[0].kind = "sticker";
    expect(() => parseNotes(kind)).toThrow(/notes\[0\]\.kind must be one of "drawing", "highlight"/);

    const mode = fixture();
    mode.notes[0].mode = "sticky";
    expect(() => parseNotes(mode)).toThrow(/notes\[0\]\.mode must be one of/);
  });

  it("rejects a selector with no string type, and a known selector with a bad field", () => {
    const noType = fixture();
    delete noType.notes[0].target.selectors[0].type;
    expect(() => parseNotes(noType)).toThrow("notes[0].target.selectors[0].type must be a string");

    const badValue = fixture();
    badValue.notes[0].target.selectors[0].value = 7;
    expect(() => parseNotes(badValue)).toThrow("notes[0].target.selectors[0].value must be a string");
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

  it("rejects a status that is not a string", () => {
    const doc = fixture();
    doc.notes[0].status = 3;
    expect(() => parseNotes(doc)).toThrow("notes[0].status must be a string");
  });
});

describe("status: an export-time snapshot", () => {
  it("is kept by parseNotes and round-trips (the overlay's import path ignores it and resolves again)", () => {
    const doc = parseNotes(fixtureText);
    expect(doc.notes.map((n) => n.status)).toEqual(["exact", "text", "lost"]);
    expect(parseNotes(serializeNotes(doc)).notes.map((n) => n.status)).toEqual(["exact", "text", "lost"]);
  });

  it("is absent when the file has none, and stays absent when written", () => {
    const raw = fixture();
    delete raw.notes[0].status;
    const doc = parseNotes(raw);
    expect("status" in doc.notes[0]!).toBe(false);
    expect(JSON.parse(serializeNotes(doc)).notes[0]).not.toHaveProperty("status");
  });

  it("reads a status it does not know as absent instead of rejecting the file", () => {
    const raw = fixture();
    raw.notes[0].status = "relocated";
    const doc = parseNotes(raw);
    expect(doc.notes).toHaveLength(3);
    expect("status" in doc.notes[0]!).toBe(false);
  });
});

describe("unknown fields", () => {
  /** A copy of the fixture with an unknown field at every level the reader builds. */
  function withExtras(): Record<string, any> {
    const doc = fixture();
    doc.generator = { name: "other-tool", version: "3" };
    doc.page.referrerPolicy = "origin";
    const note = doc.notes[0];
    note.priority = "high";
    note.viewport.orientation = "landscape";
    note.target.confidence = 0.9;
    note.target.box.unit = "css-px";
    note.target.element.landmark = "main";
    note.target.selectors[0].scope = "document";
    note.target.selectors[1].lang = "en";
    return doc;
  }

  it("accepts unknown fields at every level and writes them back", () => {
    const doc = withExtras();
    const parsed = parseNotes(doc);
    expect(JSON.parse(serializeNotes(parsed))).toEqual(doc);
    expect(parseNotes(serializeNotes(parsed))).toEqual(parsed);
  });

  it("keeps the envelope first, then the known fields, then the unknown ones", () => {
    const keys = Object.keys(JSON.parse(serializeNotes(parseNotes(withExtras()))));
    expect(keys).toEqual(["format", "version", "shapeVersion", "page", "notes", "generator"]);
  });

  it("does not let an unknown field replace a known one or the envelope", () => {
    const doc = fixture();
    const parsed = parseNotes(doc);
    expect(parsed.format).toBe(NOTES_FORMAT);
    expect(parsed.version).toBe(NOTES_VERSION);
    expect(parsed.shapeVersion).toBe(1);
  });

  it("keeps a __proto__ key as plain data without changing the prototype", () => {
    const text = serializeNotes(parseNotes(fixtureText)).replace("{", '{\n  "__proto__": { "polluted": true },');
    const parsed = parseNotes(text);
    expect(({} as any).polluted).toBeUndefined();
    expect((parsed as any).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.keys(parsed)).toContain("__proto__");
  });
});

describe("tolerant selectors", () => {
  const xpath = { type: "XPathSelector", value: "//main/section[2]/a", refinedBy: { type: "TextPositionSelector", start: 4, end: 9 } };

  it("keeps an unknown selector type and round-trips it, in file order", () => {
    const doc = fixture();
    doc.notes[0].target.selectors.splice(1, 0, xpath);
    const parsed = parseNotes(doc);
    expect(parsed.notes[0]?.target.selectors).toHaveLength(3);
    expect(parsed.notes[0]?.target.selectors[1]).toEqual(xpath);
    expect(JSON.parse(serializeNotes(parsed))).toEqual(doc);
    expect(parseNotes(serializeNotes(parsed))).toEqual(parsed);
  });

  it("tells known from unknown selectors, and resolution sees only the known ones", () => {
    const doc = fixture();
    doc.notes[0].target.selectors.splice(1, 0, xpath);
    const target = parseNotes(doc).notes[0]!.target;
    expect(target.selectors.map(isKnownSelector)).toEqual([true, false, true]);
    expect(knownSelectors(target).map((s) => s.type)).toEqual(["CssSelector", "TextQuoteSelector"]);
    expect(statusFromSelectors(target)).toBeUndefined();
  });

  it("treats a note whose only selectors are unknown as lost", () => {
    const doc = fixture();
    doc.notes[0].target.selectors = [xpath, { type: "RangeSelector" }];
    const target = parseNotes(doc).notes[0]!.target;
    expect(target.selectors).toHaveLength(2);
    expect(knownSelectors(target)).toEqual([]);
    expect(statusFromSelectors(target)).toBe("lost");
  });

  it("treats a note with no selectors as lost", () => {
    expect(statusFromSelectors({ selectors: [] })).toBe("lost");
  });

  it("still checks the fields of a known selector type", () => {
    const doc = fixture();
    doc.notes[0].target.selectors[1] = { type: "TextQuoteSelector" };
    expect(() => parseNotes(doc)).toThrow("selectors[1].exact must be a string");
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
