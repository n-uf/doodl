#!/usr/bin/env node
/**
 * API report for the published packages.
 *
 * Run from a package directory (its `test` script does) to check that package, or
 * from anywhere with `--all` to check every published package.
 *
 *   node ../../scripts/api-report.mjs            check this package
 *   node scripts/api-report.mjs --all            check every published package
 *   node scripts/api-report.mjs --write --all    rewrite every api.txt (`pnpm api:update`)
 *
 * What it checks, per package:
 *   1. api.txt matches the public names of each subpath entry. Any API change shows
 *      up in a PR as an api.txt change. (Names come from the TypeScript compiler API,
 *      read from the sources through the "@n-uf/source" export condition, so no build
 *      is needed.)
 *   2. Every name a `New:` (or `New type:` ...) announcement of the newest CHANGELOG
 *      section puts in backticks is exported (see announcedNames for the forms).
 *   3. A name exported by two packages is the same declaration re-exported, or it is
 *      on COLLISION_ALLOWLIST below with a reason; an allowlist entry that lists this
 *      package but no longer collides is a failure (remove it).
 *   4. The core's size budgets (pako level-9 gzip of a minified esbuild bundle of named imports).
 *
 * A published package is one under packages/ whose package.json is not private.
 * Private packages (today @n-uf/doodl-notes-demo) are left out of the report.
 *
 * The pure parts are exported and tested by scripts/api-report.test.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { gzip as pakoGzip } from "pako";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGES_DIR = path.join(ROOT, "packages");
const CORE = "@n-uf/doodl";
const SOURCE_CONDITION = "@n-uf/source";

/**
 * Names that two published packages may both export although they are not the same
 * declaration (a re-export of one declaration needs no entry: api.txt marks it
 * `<- @n-uf/other`). Every entry needs a reason; `packages` must list every package
 * that exports the name. Source: round-1 council design Q1b.
 */
export const COLLISION_ALLOWLIST = [
  {
    name: "Doodl",
    packages: ["@n-uf/doodl", "@n-uf/doodl-react"],
    reason:
      "The React component mirrors the engine class under the engine's name. doodl-react must never re-export the core class.",
  },
  {
    name: "HistoryState",
    packages: ["@n-uf/doodl", "@n-uf/doodl-react"],
    reason:
      "Two different types (core history driver, doodl-react document annotations). The design renames doodl-react's to DocumentAnnotationHistoryState; remove this entry then.",
  },
  {
    name: "Point",
    packages: ["@n-uf/doodl", "@n-uf/doodl-notes", "@n-uf/doodl-react"],
    reason:
      "The same two fields, x and y: doodl-notes keeps its own, so that its placement math needs nothing of the core. Remove this entry when doodl-notes stops exporting it.",
  },
  {
    name: "PageAnnotations",
    packages: ["@n-uf/doodl-go", "@n-uf/doodl-react", "@n-uf/doodl-react-pdf"],
    reason:
      "doodl-react-pdf keeps a type alias of the doodl-react type for now (the canonical type moves to doodl-react-pdf with the PDF format stage); doodl-go re-exports that alias.",
  },
  {
    name: "SerializedPageAnnotations",
    packages: ["@n-uf/doodl-react", "@n-uf/doodl-react-pdf"],
    reason: "Same alias as PageAnnotations.",
  },
  {
    name: "PdfViewMode",
    packages: ["@n-uf/doodl-go", "@n-uf/doodl-react-pdf"],
    reason:
      "Different members; only doodl-go is out of step. Renamed in doodl-go stage G4; remove this entry then.",
  },
  {
    name: "ZoomControls",
    packages: ["@n-uf/doodl-go", "@n-uf/doodl-react-pdf"],
    reason:
      "Different components with different props. Renamed in doodl-go stage G4; remove this entry then.",
  },
  {
    name: "ZoomControlsProps",
    packages: ["@n-uf/doodl-go", "@n-uf/doodl-react-pdf"],
    reason:
      "Props of the two ZoomControls. Renamed in doodl-go stage G4; remove this entry then.",
  },
  {
    name: "usePdfAnnotations",
    packages: ["@n-uf/doodl-go", "@n-uf/doodl-react-pdf"],
    reason:
      "doodl-go exports a const alias of the doodl-react-pdf hook: same function, a separate declaration.",
  },
];

/**
 * Size budgets of the core, in bytes of gzip. Each set is bundled the way a
 * consumer's bundler sees it: named imports from the entry, minified, tree-shaken.
 * Source: round-1 council design Q1c (render-only 11 kB, createDoodl set 30 kB).
 * The owner raised the createDoodl budget to 32 kB on 2026-12-04, for the erase
 * fix (a partly erased text highlight keeps whole words), the edit API and the
 * planned core stages. The owner raised it again, to 32.5 kB, for touch and pen
 * input (2026-12-05), again, to 33 kB, for touch on the text marker and
 * eraser (2026-12-06), and again, to 33.5 kB, for the engine port's stage 3
 * key driver: one undo/redo matcher, the key arbiter, history: false
 * (2026-12-07). For the engine swap (stage 6b: createDoodl runs on the document)
 * the owner set it to 44.5 kB (2026-12-07, "Clean up, then 44.5 kB"), and to
 * 45.5 kB on 2026-12-12, for the faster redraw, pickable parts, the touch marker
 * and the frame grab. On 2026-12-23 the owner set it to 46.5 kB, and the one of
 * createCoreDoodl to 38.2 kB, for the tools' own cursors: a ceiling, not a target.
 */
const CORE_SIZE_BUDGETS = [
  {
    label: "render-only",
    names: ["renderShapes", "clearCanvas", "extractShapeText", "getShapeBounds"],
    maxGzipBytes: 11_000,
  },
  {
    label: "createDoodl",
    names: ["createDoodl", "registerBuiltinShapes"],
    maxGzipBytes: 46_500,
  },
  // Without parts: what the parts and the reader of saved drawings weigh is left out (2 % of room)
  {
    label: "createCoreDoodl",
    names: ["createCoreDoodl", "registerBuiltinShapes"],
    maxGzipBytes: 38_200,
  },
];

// ---------------------------------------------------------------------------
// Packages

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function publishedPackages(packagesDir = PACKAGES_DIR) {
  const found = [];
  for (const dir of fs.readdirSync(packagesDir).sort()) {
    const file = path.join(packagesDir, dir, "package.json");
    if (!fs.existsSync(file)) continue;
    const json = readJson(file);
    if (json.private === true) continue;
    found.push({ dir, root: path.join(packagesDir, dir), name: json.name, json });
  }
  return found;
}

/**
 * Subpath entries (source files) of a package: the exports that carry the source
 * condition. An export without it is a failure, not a skip: the report would
 * silently leave that entry out. CSS files are not API; "./package.json" is data; a
 * file for a <script> tag, exported under its own name ("./x.js": "./dist/x.js"), has
 * no names to report.
 */
export function entriesOf(pkg) {
  const entries = [];
  for (const [subpath, target] of Object.entries(pkg.json.exports ?? {})) {
    const source = target && typeof target === "object" ? target[SOURCE_CONDITION] : undefined;
    if (typeof source === "string" && /\.(ts|tsx)$/.test(source)) {
      entries.push({ subpath, file: path.resolve(pkg.root, source) });
      continue;
    }
    const files = [source, ...(target && typeof target === "object" ? Object.values(target) : [target])];
    const isCss = files.some((f) => typeof f === "string" && f.endsWith(".css"));
    const isScriptFile = subpath.endsWith(".js") && target === `./dist/${subpath.slice(2)}`;
    if (isCss || isScriptFile || subpath === "./package.json") continue;
    throw new Error(
      `${pkg.name}: the export "${subpath}" has no "${SOURCE_CONDITION}" condition pointing at a .ts/.tsx source, so the API report cannot read it. Add the condition (the other exports show how).`
    );
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Public names of a package (TypeScript compiler API)

function loadTypeScript(pkg) {
  for (const base of [pkg.root, path.join(PACKAGES_DIR, "doodl")]) {
    try {
      return createRequire(path.join(base, "package.json"))("typescript");
    } catch {
      /* try the next one */
    }
  }
  throw new Error(`typescript is not installed for ${pkg.name} (run pnpm install)`);
}

/** The workspace package directory a file belongs to, or null (outside packages/ or in node_modules). */
export function packageDirOf(fileName, packagesDir = PACKAGES_DIR) {
  const rel = path.relative(packagesDir, fileName);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const parts = rel.split(path.sep);
  if (parts.includes("node_modules")) return null;
  return parts[0];
}

/**
 * Public names per subpath: [{ subpath, names: [{ name, kind, origin }] }].
 * `origin` is the workspace package that declares the name, when it is another one and
 * the declaration has the same name as the export. A renamed re-export
 * (`export { A as B } from "@n-uf/other"`) has no origin, so it counts as its own
 * declaration; the worst that can do is ask for an allowlist entry.
 */
export function publicNames(pkg, published, packagesDir = PACKAGES_DIR) {
  const ts = loadTypeScript(pkg);
  const entries = entriesOf(pkg);
  if (entries.length === 0) throw new Error(`${pkg.name}: no export carries "${SOURCE_CONDITION}"`);

  const configPath = path.join(pkg.root, "tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) throw new Error(`${configPath}: ${ts.flattenDiagnosticMessageText(config.error.messageText, "\n")}`);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, pkg.root);
  // Resolve workspace packages to their sources, so no build is needed.
  const options = {
    ...parsed.options,
    customConditions: [...(parsed.options.customConditions ?? []), SOURCE_CONDITION],
    noEmit: true,
    skipLibCheck: true,
  };
  const program = ts.createProgram(
    entries.map((e) => e.file),
    options
  );
  const checker = program.getTypeChecker();
  const byDir = new Map(published.map((p) => [p.dir, p]));

  // `export type *` and `export * as ns` hide what an entry exports (the first one
  // loses the type-only mark, the second turns a module into one name): reject them.
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile || packageDirOf(sf.fileName, packagesDir) === null) continue;
    for (const st of sf.statements) {
      if (!ts.isExportDeclaration(st) || !st.moduleSpecifier) continue;
      const where = `${path.relative(ROOT, sf.fileName)}:${sf.getLineAndCharacterOfPosition(st.getStart()).line + 1}`;
      if (!st.exportClause && st.isTypeOnly) {
        throw new Error(`${where}: \`export type * from\` is not supported by the API report. List the names (\`export type { A, B } from ...\`).`);
      }
      if (st.exportClause && ts.isNamespaceExport(st.exportClause)) {
        throw new Error(`${where}: \`export * as ${st.exportClause.name.text} from\` is not supported by the API report. Export the names, or a plain object.`);
      }
    }
  }

  // Does this alias hop mark the export as type-only?
  const isTypeOnlyHop = (decl) =>
    (ts.isExportSpecifier(decl) && (decl.isTypeOnly || decl.parent.parent.isTypeOnly)) ||
    (ts.isImportSpecifier(decl) && (decl.isTypeOnly || decl.parent.parent.isTypeOnly)) ||
    (ts.isImportClause(decl) && decl.isTypeOnly) ||
    (ts.isNamespaceImport(decl) && decl.parent.isTypeOnly) ||
    (ts.isImportEqualsDeclaration(decl) && decl.isTypeOnly);

  const sections = [];
  for (const entry of entries) {
    const sourceFile = program.getSourceFile(entry.file);
    const moduleSymbol = sourceFile && checker.getSymbolAtLocation(sourceFile);
    if (!moduleSymbol) throw new Error(`${pkg.name}: ${entry.file} has no exports`);
    const names = [];
    for (const sym of checker.getExportsOfModule(moduleSymbol)) {
      let typeOnly = false;
      let cur = sym;
      while (cur.flags & ts.SymbolFlags.Alias) {
        if ((cur.declarations ?? []).some(isTypeOnlyHop)) typeOnly = true;
        const next = checker.getImmediateAliasedSymbol(cur);
        if (!next || next === cur) break;
        cur = next;
      }
      const decl = cur.declarations?.[0];
      if (!decl || cur.flags & ts.SymbolFlags.Alias || cur.name === "unknown") {
        throw new Error(`${pkg.name} ${entry.subpath}: cannot resolve the export "${sym.getName()}"`);
      }
      const kind = !typeOnly && cur.flags & ts.SymbolFlags.Value ? "value" : "type";
      // Which workspace package declares it (a re-export of another package's own name)?
      const dir = packageDirOf(decl.getSourceFile().fileName, packagesDir);
      const origin = dir && dir !== pkg.dir && byDir.has(dir) && cur.getName() === sym.getName() ? byDir.get(dir).name : null;
      names.push({ name: sym.getName(), kind, origin });
    }
    sections.push({ subpath: entry.subpath, names });
  }
  return sections;
}

// ---------------------------------------------------------------------------
// api.txt

const HEADER = [
  "# Public API report. Generated by scripts/api-report.mjs: do not edit by hand.",
  "# After an intended API change run `pnpm api:update` at the repo root and commit this file.",
  "# value = a runtime export (class, function, const, enum); type = a type-only export.",
  "# `<- @n-uf/x` marks a re-export of another workspace package's own declaration.",
];

export function renderReport(pkg, sections) {
  const out = [`# ${pkg.name}`, ...HEADER];
  for (const { subpath, names } of sections) {
    out.push("", `## ${subpath}`);
    const sorted = [...names].sort(
      (a, b) => (a.kind === b.kind ? 0 : a.kind === "value" ? -1 : 1) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    );
    for (const n of sorted) out.push(`${n.kind} ${n.name}${n.origin ? ` <- ${n.origin}` : ""}`);
  }
  return out.join("\n") + "\n";
}

/** Parse an api.txt into [{ subpath, kind, name, origin }]. */
export function parseReport(text) {
  const rows = [];
  let subpath = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) subpath = line.slice(3).trim();
    else if (line.trim() === "" || line.startsWith("#")) continue;
    else {
      const m = /^(value|type) (\S+)(?: <- (\S+))?$/.exec(line);
      if (m && subpath !== null) rows.push({ subpath, kind: m[1], name: m[2], origin: m[3] ?? null });
    }
  }
  return rows;
}

function reportFile(pkg) {
  return path.join(pkg.root, "api.txt");
}

/** name -> origin of a package, from its api.txt (null if there is none). */
function namesInReportFile(pkg) {
  const file = reportFile(pkg);
  if (!fs.existsSync(file)) return null;
  const byName = new Map();
  for (const row of parseReport(fs.readFileSync(file, "utf8"))) {
    if (!byName.has(row.name)) byName.set(row.name, row.origin);
  }
  return byName;
}

// ---------------------------------------------------------------------------
// Checks

function checkDrift(pkg, expected) {
  const file = reportFile(pkg);
  if (!fs.existsSync(file)) return [`api.txt is missing. Run \`pnpm api:update\` at the repo root and commit it.`];
  const actual = fs.readFileSync(file, "utf8");
  if (actual === expected) return [];
  const key = (r) => `${r.subpath} ${r.kind} ${r.name}${r.origin ? ` <- ${r.origin}` : ""}`;
  const have = new Set(parseReport(actual).map(key));
  const want = new Set(parseReport(expected).map(key));
  const problems = [];
  for (const k of want) if (!have.has(k)) problems.push(`added to the API, not in api.txt:   ${k}`);
  for (const k of have) if (!want.has(k)) problems.push(`in api.txt, no longer exported:    ${k}`);
  if (problems.length === 0) problems.push("api.txt differs from the generated report (header or order).");
  problems.push("If the change is intended, run `pnpm api:update` at the repo root and commit api.txt.");
  return problems;
}

const KIND_WORDS = "types?|functions?|hooks?|exports?|constants?|classes|class|components?";
// "New" that announces an export: `New:`, `**New:**`, `_New_:`, `New type(s)[:]` followed by
// a backticked name, or `New` directly followed by a backtick. Not "New option `x`" or
// "New method `m()`": those name members of something else, not exports.
const ANNOUNCE = new RegExp(
  "(?<![\\w`])[*_]*New(?:[*_]*:[*_]*|\\s+(?:" + KIND_WORDS + ")\\b[*_]*(?::[*_]*|(?=\\s+`))|(?=\\s+`))",
  "g"
);
const SPAN = /`([^`]+)`/g;
const LIST_GAP = /^\s*(?:,|\band\b|\bor\b|&)?\s*(?:,|\band\b|\bor\b|&)?\s*$/;
const IDENT = /^([A-Za-z_$][\w$]*)((?:\.[A-Za-z_$][\w$]*)*)(?:<.*>)?(?:\(.*\))?$/;

/**
 * Names the newest CHANGELOG section announces: [{ name, line }].
 *
 * An announcement runs from the `New` phrase to the next one (or the end of the line).
 * Its first backticked span is the announced name and is always checked, and so is
 * every span joined to the previous one by commas, "and" or "or" (a list of names).
 * Later spans in prose are checked only when they look like exports (start with an
 * uppercase letter), not when they are members and parameters ("returns
 * `{ matches, truncated }`, where `truncated` says whether `maxMatches` ...").
 * A dotted name `Owner.member` is checked by its `Owner`.
 */
export function announcedNames(changelogText) {
  const lines = changelogText.split("\n");
  const start = lines.findIndex((l) => l.startsWith("## "));
  if (start === -1) return { heading: null, names: [] };
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end === -1) end = lines.length;
  const names = [];
  for (let i = start + 1; i < end; i++) {
    const line = lines[i];
    const starts = [...line.matchAll(ANNOUNCE)];
    starts.forEach((m, k) => {
      const from = m.index + m[0].length;
      const to = k + 1 < starts.length ? starts[k + 1].index : line.length;
      const rest = line.slice(from, to);
      let first = true;
      let inList = true;
      let prevEnd = 0;
      for (const span of rest.matchAll(SPAN)) {
        const gap = rest.slice(prevEnd, span.index);
        // The first span, and spans joined to the previous one by commas / "and" / "or".
        if (!first && !LIST_GAP.test(gap)) inList = false;
        const id = IDENT.exec(span[1].trim());
        const head = id?.[1];
        if (head && (first || inList || /^[A-Z]/.test(head))) names.push({ name: head, line: i + 1 });
        first = false;
        prevEnd = span.index + span[0].length;
      }
    });
  }
  return { heading: lines[start], names };
}

export function checkChangelogText(text, exported, pkgName) {
  const { heading, names } = announcedNames(text);
  const problems = [];
  for (const { name, line } of names) {
    if (!exported.has(name)) {
      problems.push(`CHANGELOG.md:${line} (${heading}) announces \`${name}\`, which ${pkgName} does not export.`);
    }
  }
  return problems;
}

function checkChangelog(pkg, exported) {
  const file = path.join(pkg.root, "CHANGELOG.md");
  if (!fs.existsSync(file)) return [];
  return checkChangelogText(fs.readFileSync(file, "utf8"), exported, pkg.name);
}

/**
 * Names `pkgName` exports that another package exports as a different declaration and
 * that are not allowlisted. `ownOrigins` and each value of `others` map name -> origin.
 */
export function findCollisions(pkgName, ownOrigins, others, allowlist = COLLISION_ALLOWLIST) {
  const problems = [];
  const info = [];
  for (const [name, ownOrigin] of ownOrigins) {
    const owners = [{ pkg: pkgName, origin: ownOrigin }];
    for (const [otherName, names] of others) {
      if (names.has(name)) owners.push({ pkg: otherName, origin: names.get(name) });
    }
    if (owners.length === 1) continue;
    // The same declaration re-exported: every owner's declaration lives in one package.
    const identities = new Set(owners.map((o) => o.origin ?? o.pkg));
    if (identities.size === 1) continue;
    const entry = allowlist.find((e) => e.name === name);
    const listed = entry && owners.every((o) => entry.packages.includes(o.pkg));
    const where = owners.map((o) => o.pkg).join(", ");
    if (listed) info.push(`${name} (${where}): ${entry.reason}`);
    else {
      problems.push(
        `\`${name}\` is exported by ${where} as different declarations. Rename one, re-export the other's, or add it to COLLISION_ALLOWLIST in scripts/api-report.mjs with a reason.`
      );
    }
  }
  return { problems, info };
}

/**
 * Allowlist entries that list `pkgName` but are not exported by two of their packages
 * any more. `namesByPackage` maps package name -> Map or Set of its exported names.
 */
export function staleAllowlistEntries(pkgName, namesByPackage, allowlist = COLLISION_ALLOWLIST) {
  return allowlist
    .filter((e) => e.packages.includes(pkgName))
    .filter((e) => e.packages.filter((p) => namesByPackage.get(p)?.has(e.name)).length < 2)
    .map((e) => `COLLISION_ALLOWLIST entry \`${e.name}\` no longer collides between ${e.packages.join(", ")}. Remove it from scripts/api-report.mjs.`);
}

/**
 * The gzip size of a bundle, in bytes, computed with pako (a JavaScript port of
 * zlib) at level 9, not with `node:zlib`: Node builds link different zlibs
 * (Homebrew's on a Mac, Chromium's in the official binaries) that differ by
 * 60 to 130 bytes on these bundles, so the same code measured differently on a
 * laptop and in CI. pako gives every machine the same number.
 */
export function gzipBytes(bytes) {
  return pakoGzip(bytes, { level: 9 }).length;
}

async function checkBudgets(pkg, exported) {
  if (pkg.name !== CORE) return { problems: [], info: [] };
  const problems = [];
  const info = [];
  let esbuild;
  try {
    const tsupRequire = createRequire(createRequire(path.join(pkg.root, "package.json")).resolve("tsup/package.json"));
    esbuild = tsupRequire("esbuild");
  } catch {
    return { problems: ["esbuild (a dependency of tsup) is not installed; cannot check the size budgets."], info };
  }
  for (const budget of CORE_SIZE_BUDGETS) {
    const missing = budget.names.filter((n) => !exported.has(n));
    if (missing.length) {
      problems.push(`size budget "${budget.label}" names ${missing.join(", ")}, which the entry does not export.`);
      continue;
    }
    const result = await esbuild.build({
      stdin: {
        contents: `export { ${budget.names.join(", ")} } from "./index.ts";`,
        resolveDir: pkg.root,
        sourcefile: "budget-entry.ts",
        loader: "ts",
      },
      bundle: true,
      minify: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      write: false,
      logLevel: "silent",
    });
    const gzip = gzipBytes(result.outputFiles[0].contents);
    const line = `size "${budget.label}" (${budget.names.join(", ")}): ${(gzip / 1000).toFixed(1)} kB gzip, budget ${(budget.maxGzipBytes / 1000).toFixed(1)} kB`;
    if (gzip > budget.maxGzipBytes) problems.push(`${line}: over budget.`);
    else info.push(line);
  }
  return { problems, info };
}

// ---------------------------------------------------------------------------

async function main() {
  const args = new Set(process.argv.slice(2));
  const write = args.has("--write");
  const all = args.has("--all");
  const published = publishedPackages();

  let targets;
  if (all) targets = published;
  else {
    const here = fs.realpathSync(process.cwd());
    const own = published.find((p) => here === fs.realpathSync(p.root) || here.startsWith(fs.realpathSync(p.root) + path.sep));
    if (!own) {
      console.error("api-report: run it from a published package directory, or pass --all.");
      process.exit(2);
    }
    targets = [own];
  }

  const reports = [];
  for (const pkg of targets) {
    const sections = publicNames(pkg, published);
    const text = renderReport(pkg, sections);
    if (write) {
      const file = reportFile(pkg);
      const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
      if (before !== text) fs.writeFileSync(file, text);
      console.log(`api-report ${pkg.name}: ${before === text ? "api.txt unchanged" : "api.txt written"}`);
    }
    reports.push({ pkg, sections, text });
  }

  // Each package's exported names: the generated ones for the packages checked now,
  // the committed api.txt for the others.
  const namesByPackage = new Map();
  for (const p of published) namesByPackage.set(p.name, namesInReportFile(p));
  for (const { pkg, sections } of reports) {
    const names = new Map();
    for (const { names: list } of sections) for (const n of list) if (!names.has(n.name)) names.set(n.name, n.origin);
    namesByPackage.set(pkg.name, names);
  }

  const failures = [];
  for (const { pkg, sections, text } of reports) {
    const problems = [];
    const info = [];
    problems.push(...checkDrift(pkg, text));
    // Names come from the generated report, so a drifted api.txt cannot hide a problem.
    const ownOrigins = namesByPackage.get(pkg.name);
    problems.push(...checkChangelog(pkg, ownOrigins));
    const others = new Map();
    for (const other of published) {
      if (other.name === pkg.name) continue;
      const names = namesByPackage.get(other.name);
      if (names) others.set(other.name, names);
      else problems.push(`${other.name} has no api.txt to compare names with. Run \`pnpm api:update\` at the repo root.`);
    }
    const collisions = findCollisions(pkg.name, ownOrigins, others);
    problems.push(...collisions.problems);
    info.push(...collisions.info.map((l) => `allowed collision: ${l}`));
    problems.push(...staleAllowlistEntries(pkg.name, namesByPackage));
    const budgets = await checkBudgets(pkg, ownOrigins);
    problems.push(...budgets.problems);
    info.push(...budgets.info);

    const total = sections.reduce((n, s) => n + s.names.length, 0);
    if (problems.length === 0) {
      console.log(`api-report ${pkg.name}: ok, ${total} names in ${sections.length} ${sections.length === 1 ? "entry" : "entries"}`);
      for (const line of info) console.log(`  ${line}`);
    } else {
      failures.push(pkg.name);
      console.error(`api-report ${pkg.name}: FAILED`);
      for (const p of problems) console.error(`  - ${p}`);
    }
  }
  if (failures.length) process.exit(1);
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((err) => {
    console.error(`api-report: ${err.message ?? err}`);
    process.exit(2);
  });
}
