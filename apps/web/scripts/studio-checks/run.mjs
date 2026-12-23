#!/usr/bin/env node
// The studio's layout checks, against a running build of apps/web.
//
//   node apps/web/scripts/studio-checks/run.mjs <base url> <output folder> [mark-text|split|nav|phone ...]
//
// Prints a PASS or FAIL line per assertion, writes screenshots to the output folder, exits 1 on any FAIL and 2 on a
// wrong command line. It uses Playwright's own headless Chromium (PLAYWRIGHT_BROWSERS_PATH where set); DOODL_CHROMIUM
// names another browser to use. scripts/nuf-studio.sh starts the server and runs it.

import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { reporter } from "./lib.mjs";
import markText from "./mark-text.mjs";
import nav from "./nav.mjs";
import phone from "./phone.mjs";
import split from "./split.mjs";

const CHECKS = { "mark-text": markText, split, nav, phone };

const [url, out, ...names] = process.argv.slice(2);
const chosen = names.length ? names : Object.keys(CHECKS);
if (!url || !out || chosen.some((name) => !Object.hasOwn(CHECKS, name))) {
  console.error(`usage: run.mjs <base url> <output folder> [${Object.keys(CHECKS).join("|")} ...]`);
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const browser = await chromium.launch(
  process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {},
);
const { ok, failed } = reporter();
try {
  // Every check runs, so one red run names all of them.
  for (const name of chosen) {
    console.log(`== ${name}`);
    try {
      await CHECKS[name]({ browser, url, out, ok });
    } catch (error) {
      ok(`${name} ran to the end`, false, String(error?.message ?? error).slice(0, 500));
    }
  }
} finally {
  await browser.close();
}
console.log(failed() ? `${failed()} FAILED` : "ALL PASS");
process.exit(failed() ? 1 : 0);
