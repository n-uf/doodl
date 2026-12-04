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
 *      section puts in backticks is exported.
 *   3. A name exported by two packages is the same declaration re-exported, or it is
 *      on COLLISION_ALLOWLIST below with a reason.
 *   4. The core's size budgets (gzip of a minified esbuild bundle of named imports).
 *
 * A published package is one under packages/ whose package.json is not private.
 * Private packages (today @n-uf/doodl-notes) are left out of the report.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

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
const COLLISION_ALLOWLIST = [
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
    maxGzipBytes: 30_000,
  },
];

// ---------------------------------------------------------------------------
// Packages

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function publishedPackages() {
  const found = [];
  for (const dir of fs.readdirSync(PACKAGES_DIR).sort()) {
    const file = path.join(PACKAGES_DIR, dir, "package.json");
    if (!fs.existsSync(file)) continue;
    const json = readJson(file);
    if (json.private === true) continue;
    found.push({ dir, root: path.join(PACKAGES_DIR, dir), name: json.name, json });
  }
  return found;
}

/** Subpath entries (source files) of a package: exports that carry the source condition. */
function entriesOf(pkg) {
  const entries = [];
  for (const [subpath, target] of Object.entries(pkg.json.exports ?? {})) {
    const source = target && typeof target === "object" ? target[SOURCE_CONDITION] : undefined;
    if (typeof source !== "string" || !/\.(ts|tsx)$/.test(source)) continue;
    entries.push({ subpath, file: path.resolve(pkg.root, source) });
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

function publicNames(pkg, published) {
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

  const isTypeOnlyHop = (decl) =>
    (ts.isExportSpecifier(decl) && (decl.isTypeOnly || decl.parent.parent.isTypeOnly)) ||
    (ts.isImportSpecifier(decl) && (decl.isTypeOnly || decl.parent.parent.isTypeOnly)) ||
    (ts.isNamespaceExport(decl) && decl.parent.isTypeOnly);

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
      const m = /[\\/]packages[\\/]([^\\/]+)[\\/]/.exec(decl.getSourceFile().fileName);
      const origin = m && m[1] !== pkg.dir && byDir.has(m[1]) ? byDir.get(m[1]).name : null;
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

function renderReport(pkg, sections) {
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
function parseReport(text) {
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

/** Names a CHANGELOG announcement ("New: `a`, `b`" / "New type `X`") puts in backticks. */
function announcedNames(changelogText) {
  const lines = changelogText.split("\n");
  const start = lines.findIndex((l) => l.startsWith("## "));
  if (start === -1) return { heading: null, names: [] };
  let end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  if (end === -1) end = lines.length;
  const names = [];
  const announce = /\bNew(?::| (?:types?|functions?|hooks?|exports?|constants?|classes|class|components?|options?|methods?)\b:?)/g;
  for (let i = start + 1; i < end; i++) {
    const line = lines[i];
    announce.lastIndex = 0;
    let m;
    while ((m = announce.exec(line))) {
      // The run of backticked spans right after the announcement, joined by commas, "and", "or".
      const run = /\s*(?:,|\band\b|\bor\b|&)?\s*(?:,|\band\b|\bor\b|&)?\s*`([^`]+)`/y;
      run.lastIndex = m.index + m[0].length;
      let r;
      while ((r = run.exec(line))) {
        const id = /^([A-Za-z_$][\w$]*)(?:\.[A-Za-z_$][\w$]*)*(?:\(.*\))?$/.exec(r[1].trim());
        if (id) names.push({ name: id[1], line: i + 1 });
        run.lastIndex = r.index + r[0].length;
      }
    }
  }
  return { heading: lines[start], names };
}

function checkChangelog(pkg, exported) {
  const file = path.join(pkg.root, "CHANGELOG.md");
  if (!fs.existsSync(file)) return [];
  const { heading, names } = announcedNames(fs.readFileSync(file, "utf8"));
  const problems = [];
  for (const { name, line } of names) {
    if (!exported.has(name)) {
      problems.push(`CHANGELOG.md:${line} (${heading}) announces \`${name}\`, which ${pkg.name} does not export.`);
    }
  }
  return problems;
}

function checkCollisions(pkg, published, ownOrigins) {
  const problems = [];
  const info = [];
  const others = new Map();
  for (const other of published) {
    if (other.name === pkg.name) continue;
    const names = namesInReportFile(other);
    if (!names) {
      problems.push(`${other.name} has no api.txt to compare names with. Run \`pnpm api:update\` at the repo root.`);
      continue;
    }
    others.set(other.name, names);
  }
  for (const [name, ownOrigin] of ownOrigins) {
    const owners = [{ pkg: pkg.name, origin: ownOrigin }];
    for (const [otherName, names] of others) {
      if (names.has(name)) owners.push({ pkg: otherName, origin: names.get(name) });
    }
    if (owners.length === 1) continue;
    // The same declaration re-exported: every owner's declaration lives in one package.
    const identities = new Set(owners.map((o) => o.origin ?? o.pkg));
    if (identities.size === 1) continue;
    const entry = COLLISION_ALLOWLIST.find((e) => e.name === name);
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
    const gzip = zlib.gzipSync(result.outputFiles[0].contents, { level: 9 }).length;
    const line = `size "${budget.label}" (${budget.names.join(", ")}): ${(gzip / 1000).toFixed(1)} kB gzip, budget ${(budget.maxGzipBytes / 1000).toFixed(1)} kB`;
    if (gzip > budget.maxGzipBytes) problems.push(`${line}: over budget.`);
    else info.push(line);
  }
  return { problems, info };
}

// ---------------------------------------------------------------------------

function staleAllowlist(published) {
  const reports = new Map(published.map((p) => [p.name, namesInReportFile(p)]));
  const warnings = [];
  for (const entry of COLLISION_ALLOWLIST) {
    const owners = entry.packages.filter((p) => reports.get(p)?.has(entry.name));
    if (owners.length < 2) warnings.push(`allowlist entry \`${entry.name}\` no longer collides; remove it.`);
  }
  return warnings;
}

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

  const failures = [];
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

  for (const { pkg, sections, text } of reports) {
    const problems = [];
    const info = [];
    problems.push(...checkDrift(pkg, text));
    // Names come from the generated report, so a drifted api.txt cannot hide a problem.
    const ownOrigins = new Map();
    for (const { names } of sections) for (const n of names) if (!ownOrigins.has(n.name)) ownOrigins.set(n.name, n.origin);
    problems.push(...checkChangelog(pkg, ownOrigins));
    const collisions = checkCollisions(pkg, published, ownOrigins);
    problems.push(...collisions.problems);
    info.push(...collisions.info.map((l) => `allowed collision: ${l}`));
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
  if (all) for (const w of staleAllowlist(published)) console.warn(`api-report warning: ${w}`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error(`api-report: ${err.stack ?? err}`);
  process.exit(2);
});
