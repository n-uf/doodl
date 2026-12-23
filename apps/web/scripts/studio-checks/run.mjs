#!/usr/bin/env node
// The studio's layout checks, against a running build of apps/web.
//
//   node apps/web/scripts/studio-checks/run.mjs [--failed-only] <base url> <output folder> [mark-text|split|nav|phone|landscape|saved ...]
//
// Prints a PASS or FAIL line per assertion and a summary to stdout, exits 1 on any FAIL and 2 on a wrong command line.
// Every picture goes to the output folder; with --failed-only a few of the failed checks do, and none when all passed
// (pictures.mjs). It uses Playwright's own headless Chromium (PLAYWRIGHT_BROWSERS_PATH where set); DOODL_CHROMIUM names
// another browser to use. scripts/nuf-studio.sh starts the server and runs it.

import { chromium } from "playwright-core";
import landscape from "./landscape.mjs";
import { reporter } from "./lib.mjs";
import markText from "./mark-text.mjs";
import nav from "./nav.mjs";
import phone from "./phone.mjs";
import { album } from "./pictures.mjs";
import saved from "./saved.mjs";
import split from "./split.mjs";

const CHECKS = { "mark-text": markText, split, nav, phone, landscape, saved };

const args = process.argv.slice(2);
const failedOnly = args[0] === "--failed-only";
if (failedOnly) args.shift();
const [url, out, ...names] = args;
const chosen = names.length ? names : Object.keys(CHECKS);
if (!url || !out || chosen.some((name) => !Object.hasOwn(CHECKS, name))) {
  console.error(`usage: run.mjs [--failed-only] <base url> <output folder> [${Object.keys(CHECKS).join("|")} ...]`);
  process.exit(2);
}

const browser = await chromium.launch(
  process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {},
);
const { ok, failed, summary } = reporter();
const pictures = album(out, { failedOnly, failed });
/** What a check gets: `picture(target, name)` takes one, and `scene(run)` holds the pictures and results of one part. */
const run = { browser, url, ok, picture: pictures.take, scene: pictures.scene };
try {
  // Every check runs, so one red run names all of them.
  for (const name of chosen) {
    console.log(`== ${name}`);
    try {
      await CHECKS[name](run);
    } catch (error) {
      ok(`${name} ran to the end`, false, String(error?.message ?? error).slice(0, 500));
    }
  }
} finally {
  await browser.close();
}
console.log(`== summary\n${summary()}\n${pictures.finish()}\n${failed() ? `${failed()} FAILED` : "ALL PASS"}`);
process.exit(failed() ? 1 : 0);
