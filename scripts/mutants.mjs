/**
 * A property's red controls, committed so they run: each mutant breaks one part of a rule, and a named assertion has
 * to fail on it. Nothing on disk is written: a mutant is made as Vite loads the module, so a run can't leave one behind,
 * and a patch whose text isn't in its file exactly once is an error, not a pass.
 *
 * A package keeps its list in a script of its own (`packages/<pkg>/scripts/<rule>-mutants.mjs`) and hands it here with
 * its own vitest, which it imports (`startVitest` from "vitest/node"), so this file needs nothing installed:
 *
 *   node scripts/<rule>-mutants.mjs            every mutant
 *   node scripts/<rule>-mutants.mjs 8 22       these
 *   node scripts/<rule>-mutants.mjs --only "<what>"   the one with this exact name (repeatable)
 *   node scripts/<rule>-mutants.mjs control    none: the named test files as they are, all green
 *
 * From any folder: vitest runs with the package's folder as its root, so it loads the package's own config.
 *
 * A mutant: `{ n, what, patches: [[file, from, to], …], by: [testFile, /what its failure says/, /its test/?], equivalent?,
 * bail? }`. Files are relative to the package's folder, and may name another package's module the tests load
 * (`../../packages/<pkg>/src/…`). `by` names the test file that has to fail, what the failure's
 * message says (an assertion's label: `expect(x, "label")`), and, when given, the test's name; a failure kills only when
 * both match, so a mutant that fails the named test for another reason isn't killed. An `equivalent` mutant (no test can
 * tell it apart, with the reason beside it) runs only when asked by number. Exits 1 when one survives, isn't applied, or
 * falls to something other than what it names (shown with the failing line of the test file).
 */

import { posix, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** The repository's root: this file sits in `<root>/scripts` */
const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "../..");

/**
 * What a run asks of vitest, whatever the package's config. Its root is the package's folder, not the folder the
 * command was typed in, so vitest loads the package's own config (its `testTimeout`, its `include`) from anywhere
 */
const runOf = (packagePath) => ({ root: resolve(REPO_ROOT, packagePath), watch: false, run: true, reporters: [{}], silent: true });

/**
 * The package's projects, when its config is a set of them (`test.projects`), each as a project config the patch
 * plugin can be put in; null for a config of one. A plugin handed to the root config doesn't reach a project, so a
 * mutant run gives each project the plugin as its own, rebuilt as it was found: one with a config file of its own
 * extends that file, one written inline in the root config extends the root (`extends: true`), each under its name.
 * An inline project's other options than its name aren't carried over: such a package's list gets them in a project
 * file. Asked once, with a filter no test matches
 */
async function projectsOf(startVitest, packagePath) {
  const vitest = await startVitest("test", ["\0committed-mutant-probe"], { ...runOf(packagePath), passWithNoTests: true });
  try {
    const root = vitest.getRootProject();
    if (vitest.projects.every((p) => p === root)) return null;
    // The root's file from its resolved config (its server isn't up yet); a project's from its own Vite config, which
    // names the file it was loaded from (a project's resolved `config` is left unset)
    const rootFile = vitest.config.config;
    const fileOf = (p) => {
      try {
        return p.vite.config.configFile ?? p.config.config;
      } catch {
        return p.config.config;
      }
    };
    return vitest.projects.map((p) => {
      const file = fileOf(p);
      return { extends: file && file !== rootFile ? file : true, test: { name: p.config.name } };
    });
  } finally {
    await vitest.close();
  }
}

/** Runs `files` with `patches` made as they load; each failed test's name and first message, and the patches not applied */
async function run(startVitest, packagePath, files, patches, bail, projects) {
  const applied = new Set();
  const plugin = {
    name: "committed-mutant",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0];
      let out = code;
      patches.forEach(([path, from, to], i) => {
        // (a path may leave the package: `../../packages/motion/src/x.ts` from apps/lab, a module its test loads)
        if (!file.endsWith(`/${posix.normalize(`${packagePath}/${path}`)}`)) return;
        if (out.split(from).length !== 2) throw new Error(`mutant patch ${i + 1} isn't in ${path} exactly once: ${from}`);
        out = out.replace(from, () => to);
        applied.add(i);
      });
      return out === code ? null : { code: out, map: null };
    },
  };
  // A config of projects: the plugin in each project; else in the root's config
  const vitest = projects
    ? await startVitest("test", files, { ...runOf(packagePath), bail, projects: projects.map((p) => ({ ...p, plugins: [plugin] })) }, {})
    : await startVitest("test", files, { ...runOf(packagePath), bail }, { plugins: [plugin] });
  /** Each failure as where (the test's name, or the module's), what its message says, and the test file's line it failed on */
  const failed = [];
  const lineIn = (errors, moduleId) => {
    const name = moduleId.split("/").pop();
    for (const e of errors) for (const l of (e.stack ?? "").split("\n")) if (l.includes(name)) return l.trim().replace(/^at\s+/, "").replace(/.*\//, "");
    return "";
  };
  for (const m of vitest.state.getTestModules()) {
    for (const e of m.errors()) failed.push({ where: m.moduleId, message: e.message, line: lineIn([e], m.moduleId) });
    for (const t of m.children.allTests()) {
      const r = t.result();
      const errors = r.errors ?? [];
      if (r.state === "failed") failed.push({ where: t.fullName, message: errors.map((e) => e.message).join(" | "), line: lineIn(errors, m.moduleId) });
    }
  }
  await vitest.close();
  return { failed, missing: patches.flatMap((p, i) => (applied.has(i) ? [] : [p[0]])) };
}

/**
 * Runs the mutants the command line asks for (all but the equivalent ones, some by number, or `control`) and exits.
 * `packagePath`: the package's folder from the repository's root ("packages/placement"); `property`: a test file that
 * stops at its first failure (a seeded property), the others run whole
 */
export async function runMutants({ startVitest, packagePath, mutants, property, argv = process.argv.slice(2) }) {
  let bad = 0;
  const projects = await projectsOf(startVitest, packagePath);
  if (argv[0] === "control") {
    const files = [...new Set(mutants.map((m) => m.by[0]))];
    const { failed } = await run(startVitest, packagePath, files, [], 0, projects);
    bad = failed.length;
    console.log(bad ? `control: ${bad} failed\n${failed.map((f) => `${f.where}: ${f.message}`.slice(0, 200)).join("\n")}` : "control: all green");
  } else {
    // `--only <what>` (repeatable) picks mutants by their exact `what`; a name that matches none is an error, and so
    // is `--only` with no name after it.
    if (argv[argv.length - 1] === "--only") {
      console.log("--only needs a mutant name after it");
      process.exit(1);
    }
    const only = argv.flatMap((a, i) => (a === "--only" && i + 1 < argv.length ? [argv[i + 1]] : []));
    const numbers = argv.filter((a, i) => a !== "--only" && argv[i - 1] !== "--only");
    const unknown = only.filter((w) => !mutants.some((x) => x.what === w));
    if (unknown.length) {
      console.log(`no mutant named: ${unknown.join(" | ")}`);
      process.exit(1);
    }
    const picked = (x) => (argv.length === 0 && !x.equivalent) || numbers.includes(String(x.n)) || only.includes(x.what);
    for (const m of mutants.filter(picked)) {
      const [file, says, test] = m.by;
      const { failed, missing } = await run(startVitest, packagePath, [file], m.patches, m.bail ?? (file === property ? 1 : 0), projects);
      const hit = failed.find((f) => says.test(f.message) && (!test || test.test(f.where)));
      const verdict = missing.length ? `NOT APPLIED (${missing.join(", ")})` : hit ? "killed" : failed.length ? "FELL TO SOMETHING ELSE" : "SURVIVED";
      if (verdict !== "killed") bad++;
      const shown = hit ?? failed[0];
      const at = !hit && shown?.line ? ` (at ${shown.line})` : "";
      console.log(`${m.n}\t${verdict}\t${m.what}\t${(shown ? `${shown.where}: ${shown.message}` : "").replace(/\s+/g, " ").slice(0, hit ? 160 : 400)}${at}`);
    }
    console.log(bad ? `${bad} not killed as named` : "all killed as named");
  }
  process.exit(bad ? 1 : 0);
}
