/**
 * Times `createDoodl` in headless Chromium, for one copy of the core or for two side by side.
 *
 *   node scripts/perf-engines.mjs [--shapes 1000] [--slow 4] [--rounds 7] [--frames] [<label>=<packages/doodl dir> ...]
 *
 * With no directory it times this one. To compare with another commit, unpack it next to a `node_modules` link:
 *
 *   git archive <commit> packages/doodl | tar -x -C <dir> && ln -sfn <repo>/node_modules <dir>/node_modules
 *   node scripts/perf-engines.mjs old=<dir>/packages/doodl new=.
 *
 * Each number is the median, over the rounds, of a phase's median: "handler" is the script time of one mouse move (or
 * call), "paint" the script time of the frames it asked for. `--slow` slows the CPU down, as Chrome's dev tools do;
 * `--frames` leaves out the calls that change everything at once (minutes, for 5,000 shapes on the engine of 26.11.1).
 * The browser is Playwright's; set DOODL_CHROMIUM to use another executable.
 */

/* global document, window, MouseEvent -- `measure` runs in the page */

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireFrom = (file) => createRequire(file);
// Not dependencies of the core: esbuild comes with tsup, Playwright with doodl-react
const esbuild = requireFrom(requireFrom(path.join(HERE, "package.json")).resolve("tsup/package.json"))("esbuild");
const { chromium } = requireFrom(path.join(HERE, "../doodl-react/package.json"))("playwright");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    shapes: { type: "string", default: "1000" },
    slow: { type: "string", default: "1" },
    rounds: { type: "string", default: "7" },
    frames: { type: "boolean", default: false },
  },
});
const engines = (positionals.length > 0 ? positionals : [`this=${HERE}`]).map((arg) => {
  const [label, dir] = arg.split("=");
  return { label, dir: path.resolve(dir), global: `engine_${label.replace(/\W/g, "_")}` };
});

const browser = await chromium.launch(
  process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}
);
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
await page.setContent(`<!doctype html><style>body{margin:0}</style><div id="box"></div>`);
for (const { dir, global } of engines) {
  const { outputFiles } = await esbuild.build({
    stdin: { contents: `export * from "./index.ts";`, resolveDir: dir, loader: "ts" },
    bundle: true,
    minify: true,
    format: "iife",
    globalName: global,
    target: "es2022",
    write: false,
  });
  await page.addScriptTag({ content: outputFiles[0].text });
}
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(values.slow) });

/** Runs in the page: one instance with `count` shapes of six kinds, each phase timed frame by frame. */
async function measure({ global, count, framesOnly }) {
  const box = document.getElementById("box");
  box.innerHTML = `<canvas width="800" height="600"></canvas>`;
  const canvas = box.firstElementChild;
  const { createDoodl, registerBuiltinShapes } = window[global];
  registerBuiltinShapes();
  const doodl = createDoodl(canvas);
  const style = { stroke: "#c00", strokeWidth: 2, fill: "#fc0", fillOpacity: 0.3 };
  const make = [
    (x, y) => ({ type: "rect", x, y, width: 14, height: 14 }),
    (x, y) => ({ type: "ellipse", cx: x + 7, cy: y + 7, rx: 7, ry: 7 }),
    (x, y) => ({
      type: "freehand",
      closed: false,
      points: Array.from({ length: 12 }, (_, k) => ({ x: x + k, y: y + (k % 3) * 5 })),
    }),
    (x, y) => ({ type: "polygon", points: [{ x, y }, { x: x + 14, y }, { x: x + 7, y: y + 14 }] }),
    (x, y) => ({ type: "text", x, y, text: "t", fontSize: 10, fontFamily: "sans-serif" }),
    (x, y) => ({ type: "text-highlight", rects: [{ x, y, width: 14, height: 10 }], text: "w" }),
  ];
  doodl.setShapes(
    Array.from({ length: count }, (_, i) => ({
      id: `s${i}`,
      style,
      ...make[i % 6]((i % 40) * 19 + 5, (Math.floor(i / 40) * 23 + 5) % 580),
    }))
  );

  const realFrame = window.requestAnimationFrame;
  const frames = () => new Promise((done) => realFrame(() => realFrame(done)));
  let paint = 0;
  window.requestAnimationFrame = (run) =>
    realFrame((time) => {
      const start = performance.now();
      run(time);
      paint += performance.now() - start;
    });
  const fire = (target, type, x, y) =>
    target.dispatchEvent(
      new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, buttons: type === "mouseup" ? 0 : 1 })
    );
  const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];
  const phase = async (times, act, before = () => {}) => {
    const handler = [];
    const painted = [];
    for (let i = 0; i < times; i++) {
      before();
      paint = 0;
      const start = performance.now();
      act(i);
      handler.push(performance.now() - start);
      await frames();
      painted.push(paint);
    }
    return { handler: median(handler), paint: median(painted) };
  };

  await frames();
  const out = {};
  out.hover = await phase(60, (i) => fire(canvas, "mousemove", 5 + i * 12, 12 + (i % 20) * 25));
  doodl.select(["s0"]);
  fire(canvas, "mousedown", 12, 12);
  out["drag one shape"] = await phase(60, (i) => fire(window, "mousemove", 13 + i * 5, 13 + i * 4));
  fire(window, "mouseup", 320, 260);
  doodl.selectAll();
  fire(canvas, "mousedown", 31, 12);
  out["drag all shapes"] = await phase(40, (i) => fire(window, "mousemove", 32 + i, 13 + i));
  fire(window, "mouseup", 80, 60);
  doodl.select([]);
  out["full redraw"] = await phase(40, (i) => doodl.setBackgroundColor(i % 2 ? "#fff" : "#fefefe"));
  out["update one shape"] = await phase(40, (i) => doodl.updateShape("s6", { x: 100 + i }));
  out.undo = await phase(20, () => doodl.undo());
  for (const tool of ["rect", "freehand"]) {
    doodl.setTool(tool);
    fire(canvas, "mousedown", 300, 200);
    out[`draw a ${tool}`] = await phase(60, (i) => fire(window, "mousemove", 301 + i * 2, 201 + i + (i % 5) * 3));
    fire(window, "mouseup", 420, 270);
    doodl.undo();
  }
  doodl.setTool("select");
  doodl.select([]);

  const done = () => {
    window.requestAnimationFrame = realFrame;
    doodl.destroy();
    return out;
  };
  if (framesOnly) return done();

  // Everything at once: a load, a host's sync, a delete of all
  const list = doodl.getShapes();
  const moved = list.map((s) => ({ ...s, style: { ...s.style, strokeWidth: 3 } }));
  const file = doodl.exportJSON();
  const clear = () => doodl.setShapes([]);
  const reset = () => doodl.setShapes(list);
  out["setShapes, first"] = await phase(5, () => doodl.setShapes(list), clear);
  out["setShapes, same"] = await phase(5, () => doodl.setShapes(list.map((s) => ({ ...s }))), reset);
  out["setShapes, changed"] = await phase(5, () => doodl.setShapes(moved), reset);
  out.importJSON = await phase(5, () => doodl.importJSON(file), clear);
  out["select all"] = await phase(5, () => doodl.selectAll(), () => doodl.select([]));
  out["delete all"] = await phase(5, () => doodl.deleteSelected(), () => (reset(), doodl.selectAll()));
  out["undo of it"] = await phase(5, () => doodl.undo(), () => (reset(), doodl.selectAll(), doodl.deleteSelected()));
  return done();
}

const runs = new Map(engines.map((e) => [e.label, []]));
for (let round = 0; round < Number(values.rounds); round++) {
  // Turns, so that a machine that warms up or gets busy favours neither
  for (const e of round % 2 ? engines : [...engines].reverse()) {
    const run = { global: e.global, count: Number(values.shapes), framesOnly: values.frames };
    runs.get(e.label).push(await page.evaluate(measure, run));
  }
}
await browser.close();

const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];
process.stdout.write(`${values.shapes} shapes, CPU ${values.slow}x slower, ms, handler + paint\n`);
for (const name of Object.keys(runs.get(engines[0].label)[0])) {
  const cells = engines.map(({ label }) => {
    const of = (part) => median(runs.get(label).map((run) => run[name][part])).toFixed(1);
    return `${label} ${of("handler")} + ${of("paint")}`;
  });
  process.stdout.write(`  ${name.padEnd(20)}${cells.join("   ")}\n`);
}
