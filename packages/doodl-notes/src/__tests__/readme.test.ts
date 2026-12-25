/**
 * What the README says of doodl-notes, held against the code: its example of the brief, the keys, colours and limits,
 * the options and the handle, and the words it must not use. (Its code blocks are type-checked by
 * `scripts/readme-check.mjs`; the html ones run in a browser in `packages/doodl-notes-demo`.)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_TOGGLE_KEY } from "../overlay";
import { ADD_TOOLS } from "../dock";
import { MAX_NOTES } from "../import";
import { COLORS } from "../palette";
import { SETTINGS_KEY } from "../settings";
import { MAX_LINK_CHARS } from "../share";
import { AUTOSAVE_DELAY_MS, STORAGE_PREFIX } from "../storage";

const read = (path: string) => readFileSync(join(__dirname, path), "utf8");
const readme = read("../../README.md");
const section = (heading: string) => {
  const from = readme.indexOf(`\n${heading}\n`);
  expect(from, heading).toBeGreaterThan(-1);
  const level = heading.indexOf(" ");
  const rest = readme.slice(from + heading.length + 2);
  const end = rest.search(new RegExp(`^#{1,${level}} `, "m"));
  return end < 0 ? rest : rest.slice(0, end);
};
/** The members of an interface in the source, by name. */
const members = (file: string, name: string) => {
  const body = new RegExp(`export interface ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(read(file))![1]!;
  return [...body.matchAll(/^ {2}(?:readonly )?(\w+)\??[(:]/gm)].map((match) => match[1]!);
};

describe("the README", () => {
  it("shows the beginning of a real brief, word for word", () => {
    const example = /```md\n([\s\S]*?)\n```/.exec(readme)![1]!;
    const golden = read("fixtures/example-brief.md");
    expect(golden.startsWith(`${example}\n`)).toBe(true);
    // (Whole notes: what follows is the next one.)
    expect(golden.slice(example.length).trimStart().startsWith("## Note 2 of 3")).toBe(true);
  });

  it("names every tool with its key, in the order of the bar, and every colour", () => {
    const rows = [...section("### Adding notes").matchAll(/^\| (\w+) \| (\w) \|/gm)].map(([, label, key]) => [label, key]);
    expect(rows).toEqual(ADD_TOOLS.map(({ label, key }) => [label, key.toUpperCase()]));
    expect(section("### Adding notes")).toContain(`${COLORS.slice(0, -1).map(({ name }) => name.toLowerCase()).join(", ")} and ${COLORS.at(-1)!.name.toLowerCase()}`);
    expect(section("### The keyboard")).toContain(DEFAULT_TOGGLE_KEY);
    expect(section("### The keyboard")).toContain(`| 1 to ${COLORS.length} |`);
  });

  it("has every option and every member of the handle", () => {
    const options = section("## Options");
    for (const option of members("../overlay-state.ts", "MountOptions")) expect(options, option).toContain(`| \`${option}\` |`);
    const handle = section("### The handle");
    const all = members("../overlay-state.ts", "NotesOverlay");
    expect(all).toContain("unmount");
    for (const member of all) expect(handle, member).toMatch(new RegExp(`\`${member}(\\(\\w*\\))?\``));
  });

  it("gives the limits and the storage keys the code has", () => {
    expect(readme).toContain(`at most ${MAX_LINK_CHARS.toLocaleString("en-US")} characters`);
    expect(readme).toContain(`A page can have ${MAX_NOTES.toLocaleString("en-US")} notes`);
    expect(AUTOSAVE_DELAY_MS).toBe(500); // "half a second after a change"
    for (const key of [STORAGE_PREFIX, SETTINGS_KEY]) expect(readme).toContain(`\`${key}\``);
  });
});

it.each(["doodl-notes", "doodl-notes-live"])("%s: neither its texts nor the manifest say what must not be said", (name) => {
  const { description, keywords } = JSON.parse(read(`../../../${name}/package.json`)) as { description: string; keywords: string[] };
  const text = [read(`../../../${name}/README.md`), read(`../../../${name}/docs/behaviour.md`), description, ...keywords].join("\n");
  // (The licence is no open-source one; nobody can promise the others.)
  for (const word of [/open[- ]source/i, /\bprivate\b/i, /\bsecure/i, /\bserverless\b/i, /leaves? the browser/i, /not (yet )?published/i]) expect(text, String(word)).not.toMatch(word);
});
