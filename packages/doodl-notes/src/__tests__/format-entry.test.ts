/**
 * `@n-uf/doodl-notes/format`: parse, serialize, migrate, the agent brief and the
 * types, with no DOM and no core runtime. This runs in plain Node (the default
 * `test` environment has no `document` or `window`), and also bundles the entry
 * and runs it in a separate Node process.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import * as format from "../format";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");
const notesText = readFileSync(join(fixtures, "example-notes.json"), "utf8");
const golden = readFileSync(join(fixtures, "example-brief.md"), "utf8");

describe("the /format entry in plain Node", () => {
  it("runs with no DOM globals", () => {
    expect(typeof document).toBe("undefined");
    expect(typeof window).toBe("undefined");
    expect(typeof HTMLElement).toBe("undefined");
  });

  it("parses, migrates, serializes and builds the brief", () => {
    const doc = format.parseNotes(notesText);
    expect(doc.format).toBe(format.NOTES_FORMAT);
    expect(format.migrate({ a: 1 })).toEqual({ a: 1 });
    expect(format.parseNotes(format.serializeNotes(doc)).notes).toHaveLength(doc.notes.length);
    expect(format.buildAgentBrief(doc)).toBe(golden);
    expect(format.cleanPageUrl("https://example.com/p?token=1#x")).toBe("https://example.com/p");
    expect(format.createNotesDocument({ url: "https://example.com/a?b=1" }).page.url).toBe("https://example.com/a");
  });

  it("exports the format and the brief, and nothing of the overlay or the anchoring", () => {
    expect(Object.keys(format).sort()).toEqual(
      [
        "NOTES_FORMAT",
        "NOTES_VERSION",
        "NotesFormatError",
        "buildAgentBrief",
        "cleanPageUrl",
        "createNotesDocument",
        "isKnownSelector",
        "knownSelectors",
        "migrate",
        "parseNotes",
        "serializeNotes",
      ].sort(),
    );
  });
});

describe("what the /format entry imports", () => {
  /** Local imports of a source file (`./x`), and every other import. */
  function imports(file: string): { local: string[]; other: string[] } {
    const text = readFileSync(file, "utf8");
    const local: string[] = [];
    const other: string[] = [];
    for (const match of text.matchAll(/^\s*(?:import|export)\s+(type\s+)?[^;]*?from\s+["']([^"']+)["']/gm)) {
      const typeOnly = Boolean(match[1]);
      const spec = match[2] as string;
      if (spec.startsWith(".")) local.push(spec);
      else if (!typeOnly) other.push(spec);
    }
    return { local, other };
  }

  it("reaches only notes.ts and agent-brief.ts, and no runtime import from another package", () => {
    const seen = new Set<string>();
    const queue = [join(here, "..", "format.ts")];
    const other: string[] = [];
    while (queue.length > 0) {
      const file = queue.pop() as string;
      if (seen.has(file)) continue;
      seen.add(file);
      const found = imports(file);
      other.push(...found.other);
      for (const spec of found.local) queue.push(resolve(dirname(file), `${spec}.ts`));
    }
    expect([...seen].map((file) => file.slice(file.lastIndexOf("/") + 1)).sort()).toEqual([
      "agent-brief.ts",
      "format.ts",
      "notes.ts",
    ]);
    // Type-only imports of the core (`DrawShape`) are erased; there is no runtime import at all.
    expect(other).toEqual([]);
  });
});

describe("the bundled /format entry", () => {
  it("has no import of the core, and runs in a Node process with no DOM", async () => {
    const mod = await import(pathToFileURL(join(here, "..", "..", "scripts", "size-check.mjs")).href);
    const { format: bundle } = await mod.measure();
    expect(bundle.code).not.toMatch(/@n-uf\/doodl/);

    const dir = mkdtempSync(join(tmpdir(), "doodl-format-"));
    try {
      const file = join(dir, "format.mjs");
      writeFileSync(file, bundle.code);
      const script = `
        const f = await import(${JSON.stringify(pathToFileURL(file).href)});
        const doc = f.parseNotes(${JSON.stringify(notesText)});
        if (typeof document !== "undefined" || typeof window !== "undefined") throw new Error("DOM globals exist");
        process.stdout.write(f.buildAgentBrief(doc));
      `;
      const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
      expect(run.stderr).toBe("");
      expect(run.status).toBe(0);
      expect(run.stdout).toBe(golden);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
