// What every built script says of itself, for the files a site copies out of a package (a file for a <script> tag, and
// the chunks beside it). A copied file is on its own: no package.json and no LICENSE beside it. So each one begins with
//
//   /*! @n-uf/doodl-notes 26.12.1 | PolyForm Perimeter 1.0.1 | https://doodl-notes.n-uf.com/
//   Required Notice: Copyright (c) 2026 n-uf */
//
// (the licence asks for that notice, as a line of its own, with every copy)
// and, when code of other packages was bundled into it, with their licences, which ask for that. What is in a file is
// read from the bundler, not from a list, so a new dependency brings its licence by itself.
//
// Usage: `esbuildPlugins: [signScripts(manifest)]` in a tsup build (it is an esbuild plugin; nothing is written here).

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const LICENCES = { "LicenseRef-PolyForm-Perimeter-1.0.1": "PolyForm Perimeter 1.0.1" };
/** The line of the root LICENSE that has to go with every copy (a test compares them). */
export const REQUIRED_NOTICE = "Required Notice: Copyright (c) 2026 n-uf";
const LICENCE_FILES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENCE", "license"];

/** What a package's script files begin with. */
export function bannerOf({ name, version, license, homepage }) {
  return `/*! ${name} ${version} | ${LICENCES[license] ?? license} | ${homepage}\n${REQUIRED_NOTICE} */`;
}

/** The folder of the package a bundled file is from, or undefined for one of this workspace. */
export function packageFolderOf(file) {
  const found = /^(.*\/)?node_modules\/(@[^/]+\/[^/]+|[^/]+)\//.exec(file);
  return found ? found[0].slice(0, -1) : undefined;
}

function licenceOf(folder) {
  const { name, version } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const file = LICENCE_FILES.map((each) => join(folder, each)).find((each) => existsSync(each));
  if (!file) throw new Error(`${name}@${version} is bundled into a script file and has no licence file to go with it.`);
  return { name: `${name} ${version}`, text: readFileSync(file, "utf8").trim() };
}

/** The licences of the packages in these folders as one comment (packages with the same text share it); "" for none. */
export function licenceComment(folders) {
  const byText = new Map();
  for (const folder of [...folders].sort()) {
    const { name, text } = licenceOf(folder);
    byText.set(text, [...(byText.get(text) ?? []), name]);
  }
  if (byText.size === 0) return "";
  const parts = [...byText].map(([text, names]) => `${names.join(", ")}:\n\n${text.replaceAll("*/", "* /")}`);
  return `/*!\nThis file contains code of other packages, under their own licences.\n\n${parts.join("\n\n")}\n*/`;
}

export function signScripts(manifest) {
  return {
    name: "sign-scripts",
    setup(build) {
      build.initialOptions.metafile = true;
      const cwd = build.initialOptions.absWorkingDir ?? process.cwd();
      build.onEnd((result) => {
        for (const file of result.outputFiles ?? []) {
          if (!file.path.endsWith(".js")) continue;
          const [, output] = Object.entries(result.metafile.outputs).find(([path]) => resolve(cwd, path) === file.path) ?? [];
          if (!output) throw new Error(`${file.path} is not in the bundler's list of files.`);
          const folders = new Set(
            Object.entries(output.inputs).flatMap(([path, { bytesInOutput }]) => {
              const folder = bytesInOutput > 0 ? packageFolderOf(path) : undefined;
              return folder ? [resolve(cwd, folder)] : [];
            }),
          );
          const head = [bannerOf(manifest), licenceComment(folders)].filter(Boolean).join("\n");
          file.contents = new TextEncoder().encode(`${head}\n${new TextDecoder().decode(file.contents)}`);
        }
      });
    },
  };
}
