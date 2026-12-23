#!/usr/bin/env node
// The studio's layout checks, against a running build of apps/web.
//
//   node apps/web/scripts/studio-checks/run.mjs [--failed-only] <base url> <output folder> [<check> ...]
//   node apps/web/scripts/studio-checks/run.mjs --names [<check> ...]
//
// CHECKS below has the names; without one all of them run. A new check also goes into one of the two studio sets of
// nuf.yaml. `--names` runs nothing: it only says whether there are such checks.
//
// Prints a PASS or FAIL line per assertion, how long each check took and a summary to stdout, exits 1 on any FAIL and 2
// on a wrong command line. Every picture goes to the output folder; with --failed-only a few of the failed checks do, and none when all passed
// (pictures.mjs). It uses Playwright's own headless Chromium (PLAYWRIGHT_BROWSERS_PATH where set); DOODL_CHROMIUM names
// another browser to use. DOODL_ENGINE=webkit or firefox runs in that engine of Playwright's instead: `tools` is written for
// all three, the others count on Chromium. With DOODL_FINGER=off `tools` has to fail (see there). scripts/nuf-studio.sh
// starts the server and runs it.

import * as playwright from "playwright-core";
import landscape from "./landscape.mjs";
import { reporter } from "./lib.mjs";
import markText from "./mark-text.mjs";
import nav from "./nav.mjs";
import phone from "./phone.mjs";
import { album } from "./pictures.mjs";
import saved from "./saved.mjs";
import split from "./split.mjs";
import tools from "./tools.mjs";

const CHECKS = { "mark-text": markText, split, nav, phone, tools, landscape, saved };
const ENGINES = ["chromium", "webkit", "firefox"];

const refuse = (why) => {
  console.error(why);
  process.exit(2);
};
const args = process.argv.slice(2);
const flag = args[0]?.startsWith("--") ? args.shift() : "";
const failedOnly = flag === "--failed-only";
const [url, out, ...names] = flag === "--names" ? ["-", "-", ...args] : args;
const chosen = names.length ? names : Object.keys(CHECKS);
const unknown = chosen.filter((name) => !Object.hasOwn(CHECKS, name));
if (unknown.length) refuse(`no such studio check: ${unknown.join(", ")} (there are: ${Object.keys(CHECKS).join(", ")})`);
if (flag === "--names") process.exit(0);
if (!url || !out || (flag && !failedOnly)) refuse("usage: run.mjs [--failed-only] <base url> <output folder> [<check> ...]");

/** "3 min 12 s" */
const lasted = (ms) => `${Math.floor(ms / 60_000)} min ${Math.floor((ms % 60_000) / 1000)} s`;

const engine = process.env.DOODL_ENGINE || "chromium";
if (!ENGINES.includes(engine)) refuse(`DOODL_ENGINE is one of ${ENGINES.join(", ")}, not ${engine}`);
const browser = await playwright[engine].launch(
  engine === "chromium" && process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {},
);
const { ok, failed, summary } = reporter();
const pictures = album(out, { failedOnly, failed });
/** What a check gets: `picture(target, name)` takes one, and `scene(run)` holds the pictures and results of one part. */
const run = { browser, url, ok, picture: pictures.take, scene: pictures.scene };
try {
  // Every check runs, so one red run names all of them.
  for (const name of chosen) {
    console.log(`== ${name}`);
    const began = Date.now();
    try {
      await CHECKS[name](run);
    } catch (error) {
      ok(`${name} ran to the end`, false, String(error?.message ?? error).slice(0, 500));
    }
    console.log(`== ${name}, ${lasted(Date.now() - began)}`);
  }
} finally {
  await browser.close();
}
console.log(`== summary\n${summary()}\n${pictures.finish()}\n${failed() ? `${failed()} FAILED` : "ALL PASS"}`);
process.exit(failed() ? 1 : 0);
