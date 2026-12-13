// Five people in real browsers, over the public relays. The host removes two of them, the second one while the others are
// still on their way to the next room. Again and again, with another pause between the two each time: what can go wrong
// here does not go wrong every time (a message under way to someone when the room changes is lost). With
// LIVE_RELAYS=local, over three relays on this machine instead.
//
//   pnpm --filter @n-uf/doodl-notes-live build
//   pnpm --filter @n-uf/doodl-notes-live exec node scripts/quick-removals.mjs [rounds, default 10]
import { chromium } from "playwright";
import { startLiveTry } from "./try.mjs";

const ROUNDS = Number(process.argv[2] ?? 10);
const PAUSES = [0, 30, 150, 400, 700, 1000, 1300];
const site = await startLiveTry({ port: 5333 });
const launch = () => chromium.launch(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {});
const browsers = [await launch(), await launch(), await launch()];

const inside = (page, selector) => page.locator(`doodl-notes ${selector}`);
async function open(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(site.url).origin });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.doodlNotes?.host.shadowRoot.querySelector(".dock .addon"));
  return page;
}
/** Everyone in the list, as "name (note)". */
const people = (page) =>
  page.evaluate(() =>
    [...window.doodlNotes.host.shadowRoot.querySelectorAll(".live-people > li")]
      .map((row) => `${row.querySelector("input")?.value ?? row.querySelector(".live-name").textContent} (${row.querySelector(".live-note").textContent})`)
      .join(", "),
  );
const notes = (page) => page.evaluate(() => window.doodlNotes.getDocument().notes.length);
async function until(check, ms) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await check()) return true;
    await new Promise((done) => setTimeout(done, 25));
  }
  return false;
}

let failed = 0;
try {
  for (let round = 0; round < ROUNDS; round++) {
    const ann = await open(browsers[0], site.url);
    await inside(ann, '.addon[data-addon="live"]').click();
    await inside(ann, ".live input").fill("Ann");
    await inside(ann, ".live-yes").click();
    await inside(ann, ".live-people").waitFor();
    await ann.waitForTimeout(300);
    const link = await ann.evaluate(() => navigator.clipboard.readText());
    const others = {};
    for (const [at, name] of [[1, "Ben"], [2, "Cy"], [0, "Eve"], [1, "Fay"]]) {
      const page = (others[name] = await open(browsers[at], link));
      await inside(page, ".live input").fill(name);
      await inside(page, ".live-yes").click();
      if (!(await until(async () => (await people(ann)).includes(name), 60000))) throw new Error(`${name} did not come in`);
    }
    await ann.waitForTimeout(1500);
    const pause = PAUSES[round % PAUSES.length];
    const from = Date.now();
    await inside(ann, '[aria-label="Remove Eve"]').click();
    await ann.waitForTimeout(pause);
    await inside(ann, '[aria-label="Remove Fay"]').click();
    const wanted = [[ann, "Ann (You, host), Ben (), Cy ()"], [others.Ben, "Ben (You), Ann (Host), Cy ()"], [others.Cy, "Cy (You), Ann (Host), Ben ()"], [others.Eve, ""], [others.Fay, ""]];
    const good = await until(async () => (await Promise.all(wanted.map(async ([page, list]) => (await people(page)) === list))).every(Boolean), 60000);
    const took = Date.now() - from;
    // And they are in the same room: a note of one is on the other two, and not on those who were removed.
    const had = await Promise.all(wanted.map(([page]) => notes(page)));
    await inside(others.Cy, ".launcher").click();
    await inside(others.Cy, '.dock [data-tool="rect"]').click();
    await others.Cy.mouse.move(80, 420);
    await others.Cy.mouse.down();
    await others.Cy.mouse.move(200, 480);
    await others.Cy.mouse.move(260, 500);
    await others.Cy.mouse.up();
    const more = async () => (await Promise.all(wanted.map(([page]) => notes(page)))).map((count, at) => count - had[at]).join();
    const shared = await until(async () => (await more()) === "1,1,1,0,0", 5000);
    const ok = good && shared;
    if (!ok) failed++;
    console.log(`${ok ? "ok   " : "FAIL "} round ${round + 1}, ${pause} ms between the two (${took} ms)`);
    if (!ok) console.log([...(await Promise.all(wanted.map(([page]) => people(page)))), `new notes: ${await more()}`].map((line) => `        ${line}`).join("\n"));
    for (const [page] of wanted) await page.context().close();
  }
} catch (error) {
  failed++;
  console.log("FAIL ", error.message);
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
  await site.close();
  process.exit(failed ? 1 : 0);
}
