// Tests of scripts/readme-check.mjs. Run: node --test scripts/readme-check.test.mjs
// (doodl-notes' `test` script runs it: the check needs an installed workspace.)
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { codeBlocks, languageProblems, nameProblems, typeProblems } from "./readme-check.mjs";

const notes = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../packages/doodl-notes");
const block = (lang, ...lines) => ["Text.", "", `\`\`\`${lang}`, ...lines, "```", ""].join("\n");

test("finds the blocks, with their language and line; a longer fence holds a shorter one", () => {
  assert.deepEqual(codeBlocks(block("ts", "a();", "b();")), [{ lang: "ts", code: "a();\nb();", line: 3 }]);
  assert.deepEqual(codeBlocks("````md\n```ts\nx\n```\n````"), [{ lang: "md", code: "```ts\nx\n```", line: 1 }]);
});

test("a block that does not say its language, or one the check does not know, is a problem", () => {
  assert.deepEqual(languageProblems(codeBlocks(block("sh", "ls"))), []);
  assert.match(languageProblems(codeBlocks(block("", "ls")))[0], /README\.md:3: a code block that does not say its language/);
  assert.match(languageProblems(codeBlocks(block("ruby", "ls")))[0], /in "ruby"/);
});

test("type-checks each block by itself, against the packages' sources", () => {
  const good = block("ts", 'import { mount } from "@n-uf/doodl-notes";', "const notes = mount({ keys: false });", "notes.unmount();");
  const jsx = block("tsx", 'import { DoodlNotes } from "@n-uf/doodl-notes/react";', "export const Notes = () => <DoodlNotes enabled={false} />;");
  assert.deepEqual(typeProblems(codeBlocks(good + jsx), notes), []);

  const option = typeProblems(codeBlocks(block("ts", 'import { mount } from "@n-uf/doodl-notes";', "mount({ colour: 1 });")), notes);
  assert.equal(option.length, 1);
  assert.match(option[0], /^README\.md:5: .*'colour' does not exist/);
  // (What one block imports, another does not have.)
  assert.match(typeProblems(codeBlocks(good + block("ts", "mount();")), notes)[0], /Cannot find name 'mount'/);
  assert.match(typeProblems(codeBlocks(block("js", 'import { nothing } from "@n-uf/doodl-notes/format";', "nothing();")), notes)[0], /no exported member 'nothing'/);
});

test("a script file has to be exported by its package, and a linked file has to be there", () => {
  const exportsOf = (dir) => (dir === "x" ? { "./x.js": "./dist/x.js" } : undefined);
  const exists = (file) => file === "LICENSE";
  const fine = "https://unpkg.com/@n-uf/x/dist/x.js @n-uf/x@YY.M.R/dist/x.js https://github.com/n-uf/doodl/blob/main/LICENSE)";
  assert.deepEqual(nameProblems(fine, exportsOf, exists), []);
  assert.match(nameProblems("@n-uf/x/dist/y.js", exportsOf, exists)[0], /does not export as "\.\/y\.js"/);
  assert.match(nameProblems("https://github.com/n-uf/doodl/blob/main/docs/gone.md", exportsOf, exists)[0], /there is no docs\/gone\.md/);
});
