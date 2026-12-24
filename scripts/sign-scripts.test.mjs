// Tests of scripts/sign-scripts.mjs. Run: node --test scripts/sign-scripts.test.mjs
// (doodl-notes' `test` script runs it; what the real builds say of themselves is tested in the two packages).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { REQUIRED_NOTICE, bannerOf, licenceComment, packageFolderOf, signScripts } from "./sign-scripts.mjs";

const dir = mkdtempSync(join(tmpdir(), "sign-scripts-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const manifest = { name: "@n-uf/x", version: "26.12.1", license: "LicenseRef-PolyForm-Perimeter-1.0.1", homepage: "https://x.example/" };
const BANNER = "/*! @n-uf/x 26.12.1 | PolyForm Perimeter 1.0.1 | https://x.example/\nRequired Notice: Copyright (c) 2026 n-uf */";

function installed(name, licence) {
  const folder = join(dir, "node_modules", name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  if (licence) writeFileSync(join(folder, "LICENSE"), licence);
  return folder;
}

/** What the plugin makes of one built file with these inputs (`{ path: bytesInOutput }`). */
function signed(name, inputs) {
  let end;
  const build = { initialOptions: { absWorkingDir: dir }, onEnd: (callback) => (end = callback) };
  signScripts(manifest).setup(build);
  assert.equal(build.initialOptions.metafile, true);
  const file = { path: join(dir, "dist", name), contents: new TextEncoder().encode("code();") };
  const list = Object.fromEntries(Object.entries(inputs).map(([path, bytesInOutput]) => [path, { bytesInOutput }]));
  end({ outputFiles: [file], metafile: { outputs: { [`dist/${name}`]: { inputs: list } } } });
  return new TextDecoder().decode(file.contents);
}

test("the banner: name, version, licence, address, and the licence's own notice on a line of its own", () => {
  assert.equal(bannerOf(manifest), BANNER);
  const notices = readFileSync(new URL("../LICENSE", import.meta.url), "utf8").match(/^Required Notice:.*$/gm);
  assert.deepEqual(notices, [REQUIRED_NOTICE], "every notice of the LICENSE, word for word");
  assert.equal(bannerOf({ ...manifest, license: "MIT" }), BANNER.replace("PolyForm Perimeter 1.0.1", "MIT"));
});

test("the package of a bundled file is the innermost one, scoped or not", () => {
  assert.equal(packageFolderOf("../../node_modules/.pnpm/@a+b@1/node_modules/@a/b/dist/x.mjs"), "../../node_modules/.pnpm/@a+b@1/node_modules/@a/b");
  assert.equal(packageFolderOf("node_modules/c/index.js"), "node_modules/c");
  assert.equal(packageFolderOf("../doodl/dist/index.mjs"), undefined);
});

test("a file with nothing of others begins with the banner alone; one with their code has their licences too", () => {
  installed("@a/one", "MIT, by A");
  installed("@a/two", "MIT, by A\n");
  installed("three", "BSD */ by C");
  assert.equal(signed("x.js", { "src/x.ts": 10 }), `${BANNER}\ncode();`);

  const code = signed("room.js", { "src/room.ts": 10, "node_modules/@a/two/i.js": 5, "node_modules/@a/one/i.js": 5, "node_modules/three/i.js": 1 });
  assert.ok(code.startsWith(`${BANNER}\n/*!\n`));
  assert.ok(code.includes("@a/one 1.0.0, @a/two 1.0.0:\n\nMIT, by A\n"), "one text for the two that share it");
  // (A licence cannot end the comment it is in.)
  assert.ok(code.includes("three 1.0.0:\n\nBSD * / by C\n*/\ncode();"));
});

test("what was left out of the file brings no licence, and a map is not touched", () => {
  installed("three", "BSD");
  assert.equal(signed("x.js", { "node_modules/three/i.js": 0 }), `${BANNER}\ncode();`);
  assert.equal(signed("x.js.map", {}), "code();");
});

test("a bundled package without a licence file stops the build", () => {
  assert.throws(() => licenceComment([installed("bare")]), /bare@1\.0\.0 is bundled into a script file and has no licence file/);
});
