/**
 * Property test 10 of the v2 architecture council, and 6 of its Wave 2. The ten built subpaths load and work where there
 * is nothing but the language, and leave its globals as they were; and a bundle has only what it asks for.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { build, type Options } from "tsup";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import manifest from "../../package.json";
import tsupConfig from "../../tsup.config";

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, "../..");
/** The names of the built files, by the subpath. */
const FILES = Object.entries(manifest.exports).map(([subpath, { import: target }]) => [subpath, path.basename(target.default)] as const);

/** Names of a page or a worker. None of them is in the context, and none may come. */
const HOST_NAMES = ["window", "self", "document", "navigator", "HTMLElement", "HTMLCanvasElement", "OffscreenCanvas", "CanvasRenderingContext2D", "Path2D", "EventTarget", "performance", "process", "console"];

/** What is done with the modules inside the context. It throws where something is wrong, and gives what it made. */
const SCENARIO = /* js */ `
  ({ index, history, keyboard, effects, exporting, state, shapes, render, models, textLayer }) => {
    const box = index.defineShape({
      type: "box",
      getOBB: (s) => ({ cx: s.x + 5, cy: s.y + 5, width: 10, height: 10, rotation: 0 }),
      getAABB: (s) => index.getBoxBounds({ cx: s.x + 5, cy: s.y + 5, width: 10, height: 10, rotation: 0 }),
      hitTest: (s, p) => ({ hit: index.isPointInBox(p, box.getOBB(s)) }),
      applyTransform: (s, op) => (op.kind === "translate" ? { ...s, x: s.x + op.dx, y: s.y + op.dy } : s),
      render() {},
      toSVG: (s) => '<rect x="' + s.x + '"/>',
      validate: (raw) => typeof raw.x === "number",
    });
    const schema = index.createSchema([box]);
    const doc = index.createDocument({ schema, history: history.createHistory(), plugins: [effects.effectsPlugin()] });
    const listeners = new Set();
    const target = { addEventListener: (_, call) => listeners.add(call), removeEventListener: (_, call) => listeners.delete(call) };
    const unbind = keyboard.bindKeyboard(doc, target);
    const press = (key, init) => {
      const event = { key, ...init, target: null, currentTarget: target, composedPath: () => [], preventDefault() {} };
      for (const call of listeners) call(event);
    };
    const id = index.generateShapeId();
    doc.transact("Add", (tx) => tx.add("main", { id, type: "box", style: {}, x: 1, y: 2 }));
    doc.select([id]);
    press("ArrowRight", {});
    press("z", { ctrlKey: true });
    press("y", { ctrlKey: true });
    unbind();
    const x = doc.getShape(id).x;
    const saved = JSON.stringify(state.serializeState(doc));
    const read = state.parseState(saved, schema);
    const old = state.migrateV1State({ version: 1, shapes: [{ id: "h", type: "text-highlight", rects: [] }] });
    const svg = exporting.toSVG({ doc }, schema);
    const names = [shapes.standardShapes.length, textLayer.textMarkupTool().id];
    doc.destroy();

    // Every built-in shape, by its own definition and in a file.
    const style = { fill: "#fdd835", stroke: "#1e88e5", strokeWidth: 2 };
    const all = [
      shapes.createRect({ id: "r", x: 10, y: 20, width: 60, height: 40, style }),
      shapes.createEllipse({ id: "e", cx: 40, cy: 40, rx: 30, ry: 20, style }),
      shapes.createLine({ id: "l", start: { x: 10, y: 20 }, end: { x: 70, y: 60 }, endHead: "arrow", style }),
      shapes.createFreehand({ id: "f", points: [{ x: 10, y: 20 }, { x: 40, y: 60 }, { x: 70, y: 20 }], pressures: [0.2, 0.9, 0.4], closed: true, style }),
      shapes.createPolygon({ id: "p", points: [{ x: 10, y: 20 }, { x: 70, y: 30 }, { x: 40, y: 60 }], style }),
      shapes.createText({ id: "t", text: "two words", x: 10, y: 20, fontSize: 16, fontFamily: "Arial", style }),
      shapes.createTextMarkup({ id: "m", kind: "highlight", text: "marked", rects: [{ x: 10, y: 20, width: 60, height: 14 }], style }),
    ];
    const standard = index.createSchema(shapes.standardShapes);
    const isBox = (box) => Object.values(box).every(Number.isFinite) && box.width > 0 && box.height > 0;
    const builtIn = all.map((shape) => {
      const def = standard.getDef(shape.type);
      const box = def.getOBB(shape);
      const bounds = def.getAABB(shape);
      const moved = def.applyTransform(shape, { kind: "translate", dx: 100, dy: 0 });
      const isMoved = Math.abs(def.getOBB(moved).cx - box.cx - 100) < 1e-6;
      const isHit = def.hitTest(shape, { x: 40, y: 27 }, 40).hit && !def.hitTest(moved, { x: -900, y: 27 }, 0).hit;
      const file = exporting.toSVG([shape], standard);
      return [shape.type, isBox(box) && isBox(bounds), isHit, isMoved, def.validate(moved), /<(path|text) /.test(file) && !/NaN|undefined/.test(file)];
    });
    const marker = { markupRenderer: shapes.organicMarker() };
    const [crisp, wavy] = [{}, marker].map((options) => exporting.toSVG(all, standard, options).match(/<path /g).length);

    // The same shapes by their halves: painted on a canvas that writes down its calls, and in a document of models.
    const callsOf = (paint) => {
      const calls = [];
      paint(new Proxy({}, { get: (_, name) => (...values) => void calls.push([name, ...values]), set: (_, name, value) => calls.push([name, value]) > 0 }));
      return JSON.stringify(calls);
    };
    const options = { scale: 2, dpr: 2, offset: { x: 3, y: 4 } };
    const drawn = callsOf((ctx) => render.createRenderer(render.standardPainters).paint(ctx, all, options));
    const isDrawnAlike = drawn === callsOf((ctx) => index.paintShapes(ctx, standard, all, options));
    const headless = index.createDocument({
      schema: models.createModelSchema(models.standardModels),
      history: history.createHistory(),
      plugins: [effects.createEffects({ animations: { ping: effects.ping } })],
      pages: [{ id: "main", shapes: all }],
    });
    headless.selectAll();
    headless.nudgeSelection(5, 0);
    const isMovedAlike = all.every((shape) => JSON.stringify(headless.getShape(shape.id)) === JSON.stringify(standard.transform(shape, { kind: "translate", dx: 5, dy: 0 })));
    headless.undo();
    const again = state.parseV2State(JSON.stringify(state.serializeState(headless)), headless.schema);
    const halves = [drawn.split('"fill"').length > 5, isDrawnAlike, isMovedAlike, again.state.pages[0].shapes.length, again.dropped.length];
    return JSON.stringify({ x, isSame: JSON.stringify(read.state) === saved, kind: old.pages[0].shapes[0].kind, svg, names, listeners: listeners.size, builtIn, marked: wavy - crisp, halves });
  }
`;

/** Runs in a Node of its own: modules in a context need a flag, which a test's process does not have. */
const RUNNER = /* js */ `
  import { readFileSync } from "node:fs";
  import path from "node:path";
  import vm from "node:vm";
  const { dir, files, hostNames, scenario } = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const context = vm.createContext(Object.create(null));
  const inContext = (code) => vm.runInContext(code, context);
  // (V8 gives every context a console, for its inspector)
  inContext("delete globalThis.console");

  /** Every global, and every property of it and of its prototype: whose it is, and that it is the same. */
  const look = inContext(\`() => {
    const seen = new Map();
    const note = (name, object) => {
      for (const key of Reflect.ownKeys(object)) {
        const { value, get, set, writable, configurable, enumerable } = Reflect.getOwnPropertyDescriptor(object, key);
        seen.set(name + "." + String(key), [value, get, set, writable, configurable, enumerable]);
      }
    };
    note("globalThis", globalThis);
    for (const key of Reflect.ownKeys(globalThis)) {
      const value = globalThis[key];
      if ((typeof value !== "object" && typeof value !== "function") || value === null || value === globalThis) continue;
      note(String(key), value);
      if (value.prototype) note(String(key) + ".prototype", value.prototype);
    }
    return seen;
  }\`);
  const differences = (before, after) => {
    const names = new Set([...before.keys(), ...after.keys()]);
    return [...names].filter((name) => {
      const [a, b] = [before.get(name), after.get(name)];
      return !a || !b || a.some((part, i) => !Object.is(part, b[i]));
    });
  };

  const modules = new Map();
  const load = (file) => {
    if (!modules.has(file)) modules.set(file, new vm.SourceTextModule(readFileSync(file, "utf8"), { context, identifier: file }));
    return modules.get(file);
  };
  const link = (specifier, from) => {
    if (!specifier.startsWith(".")) throw new Error("not a file of the package: " + specifier);
    return load(path.resolve(path.dirname(from.identifier), specifier));
  };

  const present = hostNames.filter((name) => inContext("typeof " + name) !== "undefined");
  const before = look();
  const exported = {};
  const namespaces = {};
  for (const [subpath, file] of files) {
    const module = load(path.join(dir, file));
    if (module.status === "unlinked") await module.link(link);
    await module.evaluate();
    exported[subpath] = Object.keys(module.namespace);
    namespaces[subpath] = module.namespace;
  }
  const afterLoad = differences(before, look());
  const result = JSON.parse(inContext(scenario)({
    index: namespaces["."], history: namespaces["./history"], keyboard: namespaces["./keyboard"], effects: namespaces["./effects"],
    exporting: namespaces["./export"], state: namespaces["./state"], shapes: namespaces["./shapes"], textLayer: namespaces["./text-layer"],
    render: namespaces["./render"], models: namespaces["./models"],
  }));
  const afterUse = differences(before, look());

  // The check itself: it has to see a global that is added, and a built-in that is changed.
  inContext("globalThis.leak = 1; Array.prototype.last = function () {}; Math.random = () => 0;");
  const control = differences(before, look()).sort();
  console.log(JSON.stringify({ present, exported, afterLoad, result, afterUse, control }));
`;

describe("property 10: the ten built subpaths", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "doodl-purity-"));
    // The package's own build, made here, so that an old dist/ is not what is tested.
    await build({ ...(tsupConfig as Options), config: false, format: ["esm"], dts: false, sourcemap: false, silent: true, outDir: path.join(dir, "dist") });
  }, 60_000);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("load and work without a page, a worker or Node, and change no global", { timeout: 60_000 }, async () => {
    expect(FILES).toHaveLength(10);
    await writeFile(path.join(dir, "input.json"), JSON.stringify({ dir: path.join(dir, "dist"), files: FILES, hostNames: HOST_NAMES, scenario: `(${SCENARIO.trim()})` }));
    await writeFile(path.join(dir, "runner.mjs"), RUNNER);
    const { stdout } = await run(process.execPath, ["--experimental-vm-modules", "--no-warnings", path.join(dir, "runner.mjs"), path.join(dir, "input.json")]);
    const { present, exported, afterLoad, result, afterUse, control } = JSON.parse(stdout) as Record<string, unknown> & { exported: Record<string, string[]> };
    expect(present).toEqual([]);
    expect(afterLoad).toEqual([]);
    expect(afterUse).toEqual([]);
    expect(control).toEqual(["Array.prototype.last", "Math.random", "globalThis.leak"]);

    // each has the values of its part of api.txt
    const report = await readFile(path.join(root, "api.txt"), "utf8");
    for (const [subpath] of FILES) {
      const section = report.split(/^## /m).find((part) => part.startsWith(`${subpath}\n`))!;
      expect([...exported[subpath]!].sort(), subpath).toEqual([...section.matchAll(/^value (\S+)$/gm)].map(([, name]) => name).sort());
    }

    expect(result).toEqual({
      x: 2,
      isSame: true,
      kind: "highlight",
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="2 2 10 10"><rect x="2"/></svg>`,
      names: [7, "text-highlight"],
      listeners: 0,
      builtIn: ["rect", "ellipse", "line", "freehand", "polygon", "text", "text-markup"].map((type) => [type, true, true, true, true, true]),
      // three layers in the place of one box
      marked: 2,
      halves: [true, true, true, 7, 0],
    });
  });

  it("pass the size and tree-shaking gate", { timeout: 120_000 }, async () => {
    const { stdout } = await run(process.execPath, [path.join(root, "../../scripts/api-report.mjs")], { cwd: root });
    expect(stdout).toContain("api-report @n-uf/doodl: ok");
    for (const label of ["single-shape", "lean-interactive", "render-single", "render-all", "models-headless", "effects-ping-only", "state-v2-only"]) {
      expect(stdout).toMatch(new RegExp(`tree-shaking "${label}": \\d+ source files, none of the \\d+ excluded parts, no import from outside`));
    }
  });
});
