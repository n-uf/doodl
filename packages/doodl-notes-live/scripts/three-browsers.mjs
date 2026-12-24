// Three separate browsers in one live session, over the public relays, with real input: the whole way from "Live" to
// the host closing the tab. Prints ok/FAIL per step and how long each took. Needs the network, so it is run by hand and
// not in CI. With LIVE_RELAYS=local, over three relays on this machine instead.
//
//   pnpm --filter @n-uf/doodl-notes-live exec node scripts/three-browsers.mjs [shots-folder]
import { chromium } from "playwright";
import { startLiveTry } from "./try.mjs";

const shots = process.argv[2];
const site = await startLiveTry({ port: 5332 });
// (As in the e2e tests of doodl-notes: DOODL_CHROMIUM is an executable to use instead of Playwright's own.)
const launch = () => chromium.launch(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {});
const browsers = [await launch(), await launch(), await launch()];
let failed = 0;
const errors = [];

async function open(browser, url, size = { width: 1200, height: 800 }) {
  const context = await browser.newContext({ viewport: size });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(site.url).origin });
  await context.addInitScript(() => {
    if (location.protocol === "http:") localStorage.setItem("doodl-notes:settings", localStorage.getItem("doodl-notes:settings") ?? '{"hint":true}');
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto(url);
  await ready(page);
  return page;
}
const ready = (page) => page.waitForFunction(() => window.doodlNotes?.host.shadowRoot.querySelector(".dock .addon"));
const notes = (page) => page.evaluate(() => window.doodlNotes.getDocument().notes.map(({ comment }) => comment));
const comments = async (page) => (await notes(page)).join("|");
const toast = (page) => page.evaluate(() => window.doodlNotes.host.shadowRoot.querySelector(".toast:not([hidden]) .msg")?.textContent ?? "");
const inside = (page, selector) => page.locator(`doodl-notes ${selector}`);
const live = (page) => inside(page, '.addon[data-addon="live"]');
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : undefined);
/** Everyone in the list, as "name (note)". */
const people = (page) =>
  page.evaluate(() =>
    [...window.doodlNotes.host.shadowRoot.querySelectorAll(".live-people > li")]
      .map((row) => `${row.querySelector("input")?.value ?? row.querySelector(".live-name").textContent} (${row.querySelector(".live-note").textContent})`)
      .join(", "),
  );
async function step(name, check, ms = 5000) {
  const from = Date.now();
  let last;
  while (Date.now() - from < ms) {
    last = await check().catch((error) => String(error));
    if (last === true) return console.log(`ok    ${name} (${Date.now() - from} ms)`);
    await new Promise((done) => setTimeout(done, 25));
  }
  failed++;
  console.log(`FAIL  ${name}: ${JSON.stringify(last)}`);
}
const is = (read, wanted) => async () => {
  const got = await read();
  return got === wanted || got;
};
async function box(page, [x1, y1, x2, y2], text) {
  if (await inside(page, ".launcher").isVisible()) await inside(page, ".launcher").click();
  await inside(page, '.dock [data-tool="rect"]').click();
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2);
  await page.mouse.move(x2, y2);
  await page.mouse.up();
  await inside(page, ".comment textarea").waitFor();
  await page.keyboard.type(text, { delay: 15 });
}
const rest = async (page) => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
};
const requests = (page) => page.evaluate(() => performance.getEntriesByType("resource").filter((entry) => /doodl-notes-room-/.test(entry.name)).length);

try {
  // ── Start ──
  const ann = await open(browsers[0], site.url);
  await box(ann, [80, 250, 300, 330], "Ann before");
  await rest(ann);
  await live(ann).click();
  await step("pressing Live asks for a name, with Host suggested", is(() => inside(ann, ".live input").inputValue(), "Host"));
  await shot(ann, "1-start");
  await step("nothing is loaded to connect yet", is(() => requests(ann), 0));
  await ann.keyboard.type("Ann");
  await ann.keyboard.press("Enter");
  await step("the list shows Ann, waiting", is(() => people(ann), "Ann (You, host)"));
  await shot(ann, "2-waiting");
  let link = await ann.evaluate(() => navigator.clipboard.readText());
  await step("the link was copied", async () => /#doodl-live=[\w-]{22}\.[\w-]{43}\.[\w-]+$/.test(link) || link);

  // ── Join ──
  const ben = await open(browsers[1], site.url, { width: 1000, height: 700 });
  await box(ben, [350, 400, 500, 460], "private to Ben");
  await rest(ben);
  await ben.waitForTimeout(700);
  await ben.goto("about:blank");
  await ben.goto(link);
  await ready(ben);
  await step("Ben is asked to join, by Ann", async () => (await inside(ben, ".live-lead").textContent()).startsWith("Ann invites you") || "no invitation");
  await shot(ben, "3-join");
  await step("and nothing has connected", is(() => requests(ben), 0));
  await inside(ben, ".live .quiet").click();
  await step("after Not now the button still offers it", is(() => live(ben).textContent(), "Join live"));
  await live(ben).click();
  await inside(ben, ".live input").fill("Ben");
  await inside(ben, ".live-yes").click();
  await step("Ben is in and has Ann's note", is(() => comments(ben), "Ann before|private to Ben"), 60000);
  await step("Ben's own note is not sent", is(() => comments(ann), "Ann before"));

  // ── A third ──
  const cy = await open(browsers[2], link, { width: 800, height: 900 });
  await inside(cy, ".live-yes").click();
  for (const [page, own, others] of [
    [ann, "Ann (You, host)", "Ben (), Guest 1 ()"],
    [ben, "Ben (You)", "Ann (Host), Guest 1 ()"],
    [cy, "Guest 1 (You)", "Ann (Host), Ben ()"],
  ]) await step(`${own} sees all three`, is(() => people(page), `${own}, ${others}`), 60000);
  await inside(cy, ".live input").fill("Cy");
  await step("a new name shows for the others", async () => (await people(ann)).endsWith("Cy ()") || people(ann));
  await step("three colours, the same for everyone", async () => {
    const read = (page) => page.evaluate(() => Object.fromEntries([...window.doodlNotes.host.shadowRoot.querySelectorAll(".live-people > li")].map((row) => [row.querySelector("input")?.value ?? row.querySelector(".live-name").textContent, row.querySelector(".disc").style.background])));
    const all = await Promise.all([ann, ben, cy].map(read));
    const same = all.every((each) => ["Ann", "Ben", "Cy"].every((name) => each[name] === all[0][name]));
    return (same && new Set(Object.values(all[0])).size === 3) || all;
  });

  // ── Pointers ──
  const target = async (page, selector) => page.evaluate((found) => { const { x, y, width, height } = document.querySelector(found).getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; }, selector);
  const there = await target(ben, "h1");
  await ben.mouse.move(there.x - 30, there.y - 5);
  await ben.mouse.move(there.x, there.y, { steps: 5 });
  await step("Ben's pointer is on the same words in Ann's wider window", async () => {
    const want = await target(ann, "h1");
    const got = await ann.evaluate(() => { const each = [...window.doodlNotes.host.shadowRoot.querySelectorAll(".live-pointer")].find((one) => one.textContent === "Ben"); const { x, y } = each.getBoundingClientRect(); return { x, y }; });
    return (Math.abs(got.x - want.x) < 3 && Math.abs(got.y - want.y) < 3) || { got, want };
  });
  const second = await target(cy, "p");
  await cy.mouse.move(second.x, second.y, { steps: 5 });
  await cy.mouse.down();
  await cy.mouse.up();
  await step("and the press of the third is a ring", async () => (await ann.evaluate(() => window.doodlNotes.host.shadowRoot.querySelector(".live-pointer i") !== null)) || "no ring", 600);
  await step("both can be gone to from the list", is(() => inside(ann, "button.live-person").count(), 2));
  await shot(ann, "4-three");
  await shot(cy, "5-three-narrow");

  // ── The host removes someone ──
  const eve = await open(browsers[0], link, { width: 900, height: 700 });
  await inside(eve, ".live input").fill("Eve");
  await inside(eve, ".live-yes").click();
  await step("a fourth is in", async () => (await people(ann)).includes("Eve") && (await people(cy)).includes("Eve") && (await people(ben)).includes("Eve"), 60000);
  const fay = await open(browsers[1], link, { width: 900, height: 700 });
  await inside(fay, ".live input").fill("Fay");
  await inside(fay, ".live-yes").click();
  await step("and a fifth", async () => (await people(ann)).includes("Fay") && (await people(cy)).includes("Fay") && (await people(ben)).includes("Fay"), 60000);
  await step("only the host can remove", async () => ((await inside(ann, ".live-remove").count()) === 4 && (await inside(ben, ".live-remove").count()) === 0) || "wrong buttons");
  // (The second one while the others are still on their way to the next room.)
  await inside(ann, '[aria-label="Remove Eve"]').click();
  await step("Eve is told", async () => (await toast(eve)).startsWith("The host removed you") || toast(eve));
  await inside(ann, '[aria-label="Remove Fay"]').click();
  await step("Fay is told", async () => (await toast(fay)).startsWith("The host removed you") || toast(fay), 40000);
  for (const [page, all] of [[ann, "Ann (You, host), Ben (), Cy ()"], [ben, "Ben (You), Ann (Host), Cy ()"], [cy, "Cy (You), Ann (Host), Ben ()"]]) await step("the others go on together", is(() => people(page), all), 40000);
  await fay.close();
  await inside(ann, ".live .primary").click();
  const old = link;
  link = await ann.evaluate(() => navigator.clipboard.readText());
  await step("the link is a new one", async () => link !== old || link);
  await eve.goto("about:blank");
  await eve.goto(old);
  await ready(eve);
  await inside(eve, ".live-yes").click();
  await step("the old link only says that there is a new one", async () => (await toast(eve)).includes("Ask the host for it") || toast(eve), 20000);
  await step("and Eve is not back", async () => !(await people(ann)).includes("Eve") || people(ann));
  await eve.close();

  // ── Notes ──
  await box(cy, [80, 420, 260, 500], "typed by Cy");
  await step("both see what Cy types", async () => ((await comments(ann)).includes("typed by Cy") && (await comments(ben)).includes("typed by Cy")) || comments(ann));
  await rest(cy);
  await inside(ann, ".dock .undo:visible").click();
  await step("Ann undoes their own note, and only that", async () => ((await comments(ann)) === "typed by Cy" && (await comments(cy)) === "typed by Cy") || `${await comments(ann)} / ${await comments(cy)}`);
  await inside(ann, ".dock .redo:visible").click();
  await step("and redoes it", is(() => comments(cy), "Ann before|typed by Cy"));
  const edit = async (page, text) => {
    await page.evaluate(() => {
      const { host, getDocument } = window.doodlNotes;
      host.shadowRoot.querySelector(`.badge[aria-label="Open note ${getDocument().notes.length}"]`).click();
    });
    await inside(page, ".card .text").click();
    await inside(page, ".card textarea").fill(text);
  };
  await Promise.all([edit(ann, "Ann says"), edit(ben, "Ben says")]);
  await step("one note changed by two at once ends the same for all three", async () => {
    const last = await Promise.all([ann, ben, cy].map(async (page) => (await notes(page)).at(-1)));
    return (new Set(last).size === 1 && /says$/.test(last[0])) || last;
  });
  await rest(ann);
  await rest(ben);

  // ── A reload, and the host closing the tab ──
  await ben.goto("about:blank");
  await step("Ben's place is kept while they reload", async () => /Ben \((Away, )?Reconnecting\)/.test(await people(cy)) || people(cy));
  await ben.goto(site.url);
  await ready(ben);
  if (!(await inside(ben, ".live-people").isVisible())) await live(ben).click();
  await step("Ben is back without being asked", is(() => people(ben), "Ben (You), Ann (Host), Cy ()"), 60000);
  await step("and nobody was told that Ben left", async () => !/Ben (left|joined)/.test(await toast(cy)) || toast(cy));

  // (The browser tells a page that it may go, and it stays. The library has left the room then.)
  await ben.evaluate(() => Object.assign(document.createElement("a"), { href: "mailto:someone@example.com" }).click());
  await step("a press on a mail link: Ben is gone for a moment", async () => /Ben \((Away, )?Reconnecting\)/.test(await people(cy)) || people(cy));
  await step("and back, the page was not left", async () => (await people(cy)) === "Cy (You), Ann (Host), Ben ()" && (await people(ben)) === "Ben (You), Ann (Host), Cy ()" || `${await people(cy)} / ${await people(ben)}`, 60000);

  await ann.close({ runBeforeUnload: true });
  await step("the host closes the tab: the others are told it goes on", async () => /^The connection to Ann, who started the session, is lost/.test(await toast(cy)) || toast(cy), 30000);
  await shot(cy, "6-host-left");
  await box(ben, [350, 250, 480, 320], "after the host");
  await rest(ben);
  await step("Ben and Cy go on", async () => (await comments(cy)).includes("after the host") || comments(cy));
  const dan = await open(browsers[0], link, { width: 1200, height: 800 });
  await inside(dan, ".live-yes").click();
  await step("the link still lets someone in, who gets all the notes", async () => {
    const got = await comments(dan);
    return ["Ann before", "says", "after the host"].every((text) => got.includes(text)) || got;
  }, 60000);
  // (Someone who leaves before the others met them is not said to have left: Dan may have the notes from Ben first.)
  await step("and the others see them", async () => (await people(cy)).includes("Guest 1") && (await people(ben)).includes("Guest 1") || `${await people(cy)} / ${await people(ben)}`, 15000);

  // ── Leaving ──
  await inside(dan, ".live .danger").click();
  await step("someone who leaves is gone at once", async () => (/Guest 1 left/.test(await toast(cy)) && !(await people(cy)).includes("Guest")) || `${await toast(cy)} / ${await people(cy)}`, 2000);
  const was = await comments(cy);
  await box(dan, [520, 250, 650, 320], "after leaving");
  await dan.waitForTimeout(1500);
  await step("what they do then stays with them", async () => (await comments(cy)) === was || comments(cy));
  await step("and their notes are still there", async () => (await comments(dan)).includes("Ann before") || comments(dan));
} catch (error) {
  failed++;
  console.log("FAIL ", error.message);
} finally {
  const ours = [...new Set(errors)].filter((text) => !text.includes("WebSocket connection to"));
  console.log(ours.length ? `console errors:\n  ${ours.join("\n  ")}` : "no console errors of ours");
  await Promise.all(browsers.map((browser) => browser.close()));
  await site.close();
  process.exit(failed ? 1 : 0);
}
