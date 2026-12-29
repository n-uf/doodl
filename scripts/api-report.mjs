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
 *   4. The core's size budgets (pako level-9 gzip of a minified esbuild bundle of named imports;
 *      the Brotli size is printed beside it and checked against nothing), and which source files each of those bundles holds (esbuild's metafile): a part
 *      that a budget excludes must not be in it, and it must import nothing that is left outside.
 *
 * A published package is one under packages/ whose package.json is not private, or that
 * waits for its first release (`isWaiting` in release-packages.mjs). Other private
 * packages (today @n-uf/doodl-notes-demo) are left out of the report.
 *
 * The pure parts are exported and tested by scripts/api-report.test.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants as zlib } from "node:zlib";
import { gzip as pakoGzip } from "pako";
import { isWaiting } from "./release-packages.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGES_DIR = path.join(ROOT, "packages");
const CORE = "@n-uf/doodl";
const SOURCE_CONDITION = "@n-uf/source";

/**
 * Names that two published packages may both export although they are not the same
 * declaration (a re-export of one declaration needs no entry: api.txt marks it
 * `<- @n-uf/other`). Every entry needs a reason; `packages` must list every package
 * that exports the name. Source: round-1 council design Q1b.
 *
 * Empty since 27.1.0, and meant to stay so: rename one of the two instead.
 */
export const COLLISION_ALLOWLIST = [];

/** What shows shapes and nothing else must not hold: how a shape is hit, changed and checked, and all that is around it. */
const NOT_FOR_RENDER = [
  "shapes/*/model",
  "shapes/common/box-geometry",
  "shapes/common/path-geometry",
  "shapes/common/transform-box-constrained",
  "shapes/common/snap-angle",
  "shapes/common/fields",
  "shapes/common/built-in",
  "shapes/tools/",
  "kernel/document",
  "kernel/schema",
  "kernel/model-schema",
  "view/",
  "text-layer/",
  "history/",
  "keyboard/",
  "effects/",
  "export/",
  "state/",
];

/**
 * What the core may weigh in a consumer's bundle, in bytes of gzip: ceilings, not targets.
 * `imports` are the names a consumer takes from each subpath; they are bundled the way its
 * bundler sees them, minified and tree-shaken. The profiles are the v2 architecture council's (Q6). Its first
 * ceilings were estimates from before the code. `doodl · Council` approved the ones below on 2026-12-24, about
 * 5 % above what the code weighed then (the table), with no feature cut and every `excludes` as strict as before:
 *
 *   profile            v2        Q6        the nearest of v1 (df7d583c, same esbuild and pako)      saved
 *   single-shape        3,286 B   2,500 B  renderRect + createRectShape                  10,488 B   69 %
 *   render-only         9,037 B   6,000 B  renderShapes and three helpers                10,499 B   14 %
 *   headless-doc       10,938 B   6,800 B  none: v1 had no document without its view
 *   lean-interactive   21,020 B 15,000 B  createCoreDoodl + registerBuiltinShapes       38,094 B   45 %
 *   full-interactive   34,466 B 26,500 B  createDoodl + registerBuiltinShapes           46,354 B   26 %
 *
 * `full-interactive` has `selectTool`, which v1's createDoodl always had. Its ceiling went from 36,200 B to 37,200 B the
 * same day, for the features of the council's Follow-up Ruling #2: `halo`, `spotlight`, `renderLayer`, pings of several
 * targets with `stagger`, `clickable` and `shapeClick`, the `origin` of `selectionChange`, and `measureGaps`. The other
 * four stayed as they were.
 * The council's follow-up ruling of 2026-12-29 raised it to 37,250 B, for `selectOnCommit` (its Option A) and
 * `ShapeStyle.paintOrder` in `textPainter`. `dotOnTap` is in `create-freehand-tool.ts`: 0 B in `draw-ink.ts`, so none in
 * `lean-interactive` or `doodl-notes.js`, and nothing of the opt-in modules leaks in.
 *
 * `excludes` are the parts, below src/, that must not reach that bundle: a folder ends with
 * a slash, and a module goes without its extension, so "shapes/line" is shapes/line.ts and
 * also everything in shapes/line/. A `*` is one name, of any shape for instance. A size alone would not show a small
 * leak.
 *
 * The profiles after `full-interactive` are Wave 2's (the council's ruling of 2026-12-25): what `/render`, `/models`,
 * `createEffects` and `parseV2State` are for. `effects-ping-only` and `state-v2-only` have no ceiling: the ruling asks
 * only that they leave the rest out, and their size is printed.
 */
export const CORE_SIZE_BUDGETS = [
  {
    label: "single-shape",
    imports: { ".": ["createSchema"], "./shapes": ["rectShape"] },
    maxGzipBytes: 3_450,
    excludes: [
      "shapes/ellipse",
      "shapes/line",
      "shapes/freehand",
      "shapes/polygon",
      "shapes/text",
      "shapes/text-markup",
      "shapes/organic-marker",
      "shapes/common/transform-box-constrained",
      "shapes/tools/",
      "view/",
      "text-layer/",
      "history/",
      "keyboard/",
      "effects/",
      "export/",
      "state/",
    ],
  },
  {
    label: "render-only",
    imports: { ".": ["createSchema", "paintShapes"], "./shapes": ["standardShapes"] },
    maxGzipBytes: 9_500,
    excludes: ["shapes/common/transform-box-constrained", "export/"],
  },
  {
    label: "headless-doc",
    imports: { ".": ["createSchema", "createDocument"], "./shapes": ["drawingShapes"] },
    maxGzipBytes: 11_500,
    excludes: ["shapes/common/transform-box-constrained", "export/", "view/", "kernel/cursors"],
  },
  {
    label: "lean-interactive",
    imports: { ".": ["createSchema", "createDocument", "mountView", "selectTool"], "./shapes": ["drawingShapes", "drawingTools"] },
    maxGzipBytes: 22_100,
    excludes: [
      "shapes/polygon",
      "shapes/text",
      "shapes/text-markup",
      "shapes/organic-marker",
      "shapes/common/transform-box-constrained",
      "shapes/tools/create-freehand-tool",
      "shapes/tools/polygon-tool",
      "shapes/tools/text-tool",
      "history/",
      "keyboard/",
      "effects/",
      "text-layer/",
      "export/",
      "state/",
    ],
  },
  {
    label: "full-interactive",
    imports: {
      ".": ["createDoodl", "selectTool"],
      "./shapes": ["standardShapes", "standardTools", "organicMarker"],
      "./history": ["createHistory"],
      "./keyboard": ["bindKeyboard"],
      "./text-layer": ["bindTextLayer", "findTextInLayer", "textMarkupTool", "textEraseTool"],
      "./effects": ["effectsPlugin"],
      "./state": ["serializeState", "parseState", "migrateV1State"],
    },
    maxGzipBytes: 37_250,
    excludes: ["shapes/common/transform-box-constrained", "shapes/tools/create-freehand-tool", "export/"],
  },
  {
    label: "render-single",
    imports: { "./render": ["createRenderer", "rectPainter"] },
    maxGzipBytes: 2_500,
    excludes: [
      "shapes/ellipse",
      "shapes/line",
      "shapes/freehand",
      "shapes/polygon",
      "shapes/text",
      "shapes/text-markup",
      "shapes/organic-marker",
      "shapes/common/path-points",
      ...NOT_FOR_RENDER,
    ],
  },
  {
    label: "render-all",
    imports: { "./render": ["createRenderer", "standardPainters"] },
    maxGzipBytes: 6_500,
    excludes: ["shapes/organic-marker", ...NOT_FOR_RENDER],
  },
  {
    label: "models-headless",
    imports: { ".": ["createDocument"], "./models": ["createModelSchema", "drawingModels"] },
    maxGzipBytes: 9_800,
    excludes: [
      "shapes/*/paint",
      "shapes/common/paint",
      "shapes/common/box-paint",
      "shapes/common/built-in",
      "shapes/common/transform-box-constrained",
      "shapes/organic-marker",
      "shapes/tools/",
      "kernel/cursors",
      "kernel/paint-loop",
      "kernel/schema",
      "render/",
      "view/",
      "export/",
    ],
  },
  {
    label: "effects-ping-only",
    imports: { "./effects": ["createEffects", "ping"] },
    excludes: ["effects/effects-plugin", "effects/halo", "effects/spotlight", "effects/pulse", "effects/locate-flash", "export/", "view/"],
  },
  {
    label: "state-v2-only",
    imports: { "./state": ["parseV2State"] },
    excludes: ["state/migrate-v1", "state/parse", "export/", "view/"],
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
    if (json.private === true && !isWaiting(json)) continue;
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

/**
 * The Brotli size of a bundle, in bytes, at quality 11, as a web server or a CDN sends a file it compressed
 * beforehand. For information: it comes from Node's own Brotli, so it is no budget. What helps gzip can cost here.
 */
export function brotliBytes(bytes) {
  return brotliCompressSync(bytes, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11, [zlib.BROTLI_PARAM_SIZE_HINT]: bytes.length } }).length;
}

/** What the report says of a budget's bundle. */
export const sizeLine = ({ label, imports, maxGzipBytes }, { gzip, brotli }) =>
  `size "${label}" (${Object.values(imports).flat().join(", ")}): ${gzip} B gzip, ${brotli} B br, ${maxGzipBytes === undefined ? "no budget" : `budget ${maxGzipBytes} B`}`;

const BUDGET_ENTRY = "budget-entry.ts";

/** The esbuild tsup brings, or null. */
export function loadEsbuild(pkgRoot = path.join(PACKAGES_DIR, "doodl")) {
  try {
    return createRequire(createRequire(path.join(pkgRoot, "package.json")).resolve("tsup/package.json"))("esbuild");
  } catch {
    return null;
  }
}

/**
 * Bundles named imports of a package as a consumer would: through its `exports` (with the
 * source condition, so no build is needed) and its `sideEffects`.
 * Returns { gzip, brotli, inputs, externals, code }; `inputs` are the files whose code is in the bundle, relative to the
 * package, and `externals` what the bundle still imports itself (a URL, or what a bundler was told to leave outside).
 * With `minify: false` the code keeps its names, for a look at what of a file is in it.
 *
 * They are the inputs of the output, not the metafile's own `inputs`: that list has every file
 * esbuild read, and to see that `ellipseShape` is not used it has to read the shapes entry.
 */
export async function bundleImports(esbuild, pkg, imports, { minify = true, external = [] } = {}) {
  const contents = Object.entries(imports)
    .map(([subpath, names]) => `export { ${names.join(", ")} } from ${JSON.stringify(pkg.name + subpath.slice(1))};`)
    .join("\n");
  const result = await esbuild.build({
    stdin: { contents, resolveDir: pkg.root, sourcefile: BUDGET_ENTRY, loader: "ts" },
    absWorkingDir: pkg.root,
    conditions: [SOURCE_CONDITION],
    bundle: true,
    external,
    minify,
    treeShaking: true,
    metafile: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    write: false,
    logLevel: "silent",
  });
  const [output] = Object.values(result.metafile.outputs);
  return {
    gzip: gzipBytes(result.outputFiles[0].contents),
    brotli: brotliBytes(result.outputFiles[0].contents),
    inputs: Object.keys(output.inputs).filter((file) => file !== BUDGET_ENTRY),
    externals: output.imports.map((one) => one.path),
    code: result.outputFiles[0].text,
  };
}

/** Does `file` (relative to the package) belong to an `excludes` entry of a budget? A `*` in it is one name of the path. */
const isPartOf = (file, part) => {
  const pattern = part.split("*").map((text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+");
  return new RegExp(`^src/${pattern}${part.endsWith("/") ? "" : "[./]"}`).test(file);
};

/**
 * Files of a bundle that should not be there. A file outside src/ is one too: the core has no
 * dependencies, and a bundle of dist/ would pass every exclusion without being checked. So
 * would an exclusion that no file (`sources`: all files of the package) matches any more.
 */
export function treeShakeProblems(label, inputs, excludes, sources) {
  const problems = [];
  const foreign = inputs.filter((file) => !file.startsWith("src/"));
  if (foreign.length) problems.push(`bundle "${label}" holds ${foreign.join(", ")}, not from the package's src/.`);
  for (const part of excludes) {
    if (!sources.some((file) => isPartOf(file, part))) {
      problems.push(`bundle "${label}" excludes src/${part}, which does not exist. Correct CORE_SIZE_BUDGETS in scripts/api-report.mjs.`);
    }
    const leaked = inputs.filter((file) => isPartOf(file, part));
    if (leaked.length) problems.push(`bundle "${label}" holds ${leaked.join(", ")}: it must have nothing of src/${part}.`);
  }
  return problems;
}

/** A bundle of the core is all there is to load: whatever it imports itself (`externals`) is weight that no budget counts. */
export function externalProblems(label, externals) {
  return externals.length ? [`bundle "${label}" imports ${[...new Set(externals)].join(", ")}: it must import nothing from outside.`] : [];
}

async function checkBudgets(pkg, sections) {
  if (pkg.name !== CORE) return { problems: [], info: [] };
  const problems = [];
  const info = [];
  const esbuild = loadEsbuild(pkg.root);
  if (!esbuild) return { problems: ["esbuild (a dependency of tsup) is not installed; cannot check the size budgets."], info };
  const values = new Set(sections.flatMap(({ subpath, names }) => names.filter((n) => n.kind === "value").map((n) => `${subpath} ${n.name}`)));
  const sources = fs.readdirSync(path.join(pkg.root, "src"), { recursive: true }).map((file) => `src/${file.split(path.sep).join("/")}`);
  for (const budget of CORE_SIZE_BUDGETS) {
    const { label, imports, maxGzipBytes, excludes = [] } = budget;
    const wanted = Object.entries(imports).flatMap(([subpath, names]) => names.map((name) => `${subpath} ${name}`));
    const missing = wanted.filter((name) => !values.has(name));
    if (missing.length) {
      problems.push(`size budget "${label}" names ${missing.join(", ")}, which the package does not export.`);
      continue;
    }
    const { inputs, externals, ...bytes } = await bundleImports(esbuild, pkg, imports);
    const line = sizeLine(budget, bytes);
    if (bytes.gzip > (maxGzipBytes ?? Infinity)) problems.push(`${line}: over budget.`);
    else info.push(line);
    const leaks = [...treeShakeProblems(label, inputs, excludes, sources), ...externalProblems(label, externals)];
    problems.push(...leaks);
    if (excludes.length && !leaks.length) info.push(`tree-shaking "${label}": ${inputs.length} source files, none of the ${excludes.length} excluded parts, no import from outside`);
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
    const budgets = await checkBudgets(pkg, sections);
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
