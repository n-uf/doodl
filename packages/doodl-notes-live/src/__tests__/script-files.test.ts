/**
 * The files for a script tag, built as the package builds them (`tsup.config.ts`): a site copies them, so each says in its
 * first line whose it is, and the one with other people's code in it (Trystero) has their licences.
 */
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "tsup";
import type { Options } from "tsup";
import { expect, it } from "vitest";
import manifest from "../../package.json";
import config from "../../tsup.config";

it("names no script for jsDelivr's short address, which would not find the room file", () => {
  // jsDelivr answers `/npm/@n-uf/doodl-notes-live` with the file itself. unpkg sends the browser on to the file's own address.
  const room = (script: string): string => new URL("./doodl-notes-room-X.js", script).pathname;
  expect(room("https://cdn.jsdelivr.net/npm/@n-uf/doodl-notes-live")).toBe("/npm/@n-uf/doodl-notes-room-X.js");
  expect(room("https://unpkg.com/@n-uf/doodl-notes-live@1.0.0/dist/doodl-notes-live.js")).toBe("/@n-uf/doodl-notes-live@1.0.0/dist/doodl-notes-room-X.js");
  expect(manifest).not.toHaveProperty("jsdelivr");
  expect(manifest.unpkg).toBe("./dist/doodl-notes-live.js");
});

it("each file begins with the banner, and the room file with the licences of what is in it", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "doodl-notes-live-"));
  try {
    const script = (config as Options[]).find(({ entry }) => entry && "doodl-notes-live" in (entry as object))!;
    await build({
      ...script,
      outDir,
      config: false,
      silent: true,
      esbuildOptions(options, context) {
        script.esbuildOptions?.(options, context);
        options.conditions = ["@n-uf/source", "module", "browser", "import"];
      },
    });
    const names = (await readdir(outDir)).sort();
    expect(names).toEqual(["doodl-notes-live.js", expect.stringMatching(/^doodl-notes-room-\w+\.js$/)]);
    const [live, room] = await Promise.all(names.map((name) => readFile(join(outDir, name), "utf8")));
    for (const text of [live!, room!]) {
      expect(text.split("\n").slice(0, 2)).toEqual([`/*! @n-uf/doodl-notes-live ${manifest.version} | PolyForm Perimeter 1.0.1 | https://doodl-notes.n-uf.com/`, "Required Notice: Copyright (c) 2026 n-uf */"]);
    }
    // (The room file is asked for beside the script, wherever that is.)
    expect(live).toContain(`import("./${names[1]}")`);
    expect(live).not.toContain("licences");
    for (const owner of ["Dan Motzenbecker", "Paul Miller"]) expect(room).toContain(owner);
    expect(room).toMatch(/@trystero-p2p\/core [\d.]+, @trystero-p2p\/nostr [\d.]+:/);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}, 60_000);
