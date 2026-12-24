#!/usr/bin/env node
/**
 * Checks a package's README, the page people copy from.
 *
 *   node ../../scripts/readme-check.mjs         from a package directory (its `test` script does)
 *
 *   1. Every ts, tsx, js and jsx block type-checks as a file of its own, with the imports it shows. (Workspace packages are
 *      read from their sources through the "@n-uf/source" export condition, so no build is needed.)
 *   2. Every script file it names, `@n-uf/<package>/dist/<file>.js`, is one that package exports.
 *   3. Every link to a file of this repository on GitHub leads to a file that is there.
 *   4. Every block says what language it is, and it is one of LANGUAGES: a new kind needs a decision how to check it.
 *
 * What it cannot check is what a block does. The html blocks of doodl-notes and doodl-notes-live are loaded in a browser
 * by packages/doodl-notes-demo/src/__e2e__/readme.e2e.test.ts.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPED = ["ts", "tsx", "js", "jsx"];
const LANGUAGES = [...TYPED, "html", "sh", "md", "txt"];
const REPO_FILE = /https:\/\/github\.com\/n-uf\/doodl\/blob\/main\/([^\s)#]+)/g;
const SCRIPT_FILE = /@n-uf\/([a-z-]+)(?:@[\w.]+)?\/dist\/([\w-]+\.js)/g;

/** The fenced code blocks of a Markdown text: [{ lang, code, line }], `line` being the one of the opening fence. */
export function codeBlocks(text) {
  const blocks = [];
  let open;
  text.split("\n").forEach((line, at) => {
    const fence = /^(\s*)(`{3,})(.*)$/.exec(line);
    if (open) {
      if (fence && fence[2].length >= open.ticks && fence[3].trim() === "") {
        blocks.push({ lang: open.lang, code: open.lines.join("\n"), line: open.line });
        open = undefined;
      } else open.lines.push(line);
    } else if (fence) open = { ticks: fence[2].length, lang: fence[3].trim(), line: at + 1, lines: [] };
  });
  return blocks;
}

/** Type-checks each block as a module in the folder `root`: a list of problems, with the README's line. */
export function typeProblems(blocks, root) {
  const typed = blocks.filter(({ lang }) => TYPED.includes(lang));
  if (typed.length === 0) return [];
  const ts = createRequire(path.join(root, "package.json"))("typescript");
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    jsx: ts.JsxEmit.ReactJSX,
    customConditions: ["@n-uf/source"],
    types: ["node"],
    strict: true,
    allowJs: true,
    checkJs: true,
    noEmit: true,
    skipLibCheck: true,
    esModuleInterop: true,
  };
  // (The files are not on the disk: only the compiler sees them.)
  const files = new Map(typed.map((block, at) => [path.join(root, `readme-block-${at + 1}.${block.lang}`), block]));
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.getCurrentDirectory = () => root;
  host.fileExists = (name) => files.has(name) || fileExists.call(host, name);
  host.readFile = (name) => files.get(name)?.code ?? readFile.call(host, name);
  host.getSourceFile = (name, version, ...rest) => (files.has(name) ? ts.createSourceFile(name, files.get(name).code, version, true) : getSourceFile.call(host, name, version, ...rest));
  const program = ts.createProgram([...files.keys()], options, host);
  return [...files].flatMap(([name, block]) => {
    const source = program.getSourceFile(name);
    return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)].map(({ start = 0, messageText }) => {
      const line = block.line + 1 + source.getLineAndCharacterOfPosition(start).line;
      return `README.md:${line}: ${ts.flattenDiagnosticMessageText(messageText, " ")}`;
    });
  });
}

/** What the README names and is not there. `exportsOf(package)` gives a workspace package's `exports`, or undefined. */
export function nameProblems(text, exportsOf, exists) {
  const problems = [];
  for (const [named, dir, file] of text.matchAll(SCRIPT_FILE)) {
    if (exportsOf(dir)?.[`./${file}`] !== `./dist/${file}`) problems.push(`README.md names ${named}, which @n-uf/${dir} does not export as "./${file}".`);
  }
  for (const [link, file] of text.matchAll(REPO_FILE)) if (!exists(file)) problems.push(`README.md links to ${link}: there is no ${file} in the repository.`);
  return [...new Set(problems)];
}

export function languageProblems(blocks) {
  return blocks.filter(({ lang }) => !LANGUAGES.includes(lang)).map(({ lang, line }) => `README.md:${line}: a code block ${lang ? `in "${lang}", which this check does not know` : "that does not say its language"} (known: ${LANGUAGES.join(", ")}).`);
}

function main() {
  const root = process.cwd();
  const text = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const blocks = codeBlocks(text);
  const exportsOf = (dir) => {
    const file = path.join(ROOT, "packages", dir, "package.json");
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).exports : undefined;
  };
  const problems = [...languageProblems(blocks), ...nameProblems(text, exportsOf, (file) => fs.existsSync(path.join(ROOT, file))), ...typeProblems(blocks, root)];
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`readme-check: ok, ${blocks.length} code blocks, ${blocks.filter(({ lang }) => TYPED.includes(lang)).length} type-checked`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
