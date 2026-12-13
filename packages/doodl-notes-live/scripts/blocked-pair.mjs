// Four people in real browsers, over relays on this machine. Dan's and Eve's pages throw away each other's network
// addresses, so their direct connection fails after the library introduced them, as a network that blocks it makes it
// fail. Each must be told who it is, see the other as "Not connected", and lose that row when the other is gone.
//
//   pnpm --filter @n-uf/doodl-notes-live build
//   pnpm --filter @n-uf/doodl-notes-live exec node scripts/blocked-pair.mjs
import { chromium } from "playwright";
import { startRelay } from "./relay.mjs";
import { startLiveTry } from "./try.mjs";

const relays = await Promise.all([20, 60, 100].map((delay) => startRelay({ delay })));
const site = await startLiveTry({ port: 5339, relays: relays.map(({ url }) => url) });
const launch = () => chromium.launch(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {});
const browsers = [await launch(), await launch()];
const errors = [];
let failed = 0;

const block = ([me, avoid]) => {
  const P = RTCPeerConnection.prototype;
  const local = Object.getOwnPropertyDescriptor(P, "localDescription");
  Object.defineProperty(P, "localDescription", {
    get() {
      const d = local.get.call(this);
      return d && { type: d.type, sdp: `${d.sdp}a=x-who:${me}\r\n` };
    },
  });
  const setRemote = P.setRemoteDescription;
  P.setRemoteDescription = function (d) {
    if (new RegExp(`a=x-who:${avoid}\\r\\n`).test(d?.sdp ?? "")) this.__blocked = true;
    const sdp = (d?.sdp ?? "").replace(/a=x-who:\w+\r\n/g, "");
    return setRemote.call(this, { type: d.type, sdp: this.__blocked ? sdp.replace(/a=candidate:[^\r\n]*\r\n/g, "") : sdp });
  };
  const add = P.addIceCandidate;
  P.addIceCandidate = function (c) {
    return this.__blocked ? Promise.resolve() : add.call(this, c);
  };
};
async function open(browser, url, me, avoid) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(site.url).origin });
  await context.addInitScript(block, [me, avoid ?? "-"]);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto(url);
  await page.waitForFunction(() => window.doodlNotes?.host.shadowRoot.querySelector(".dock .addon"));
  await page.evaluate(() => {
    window.__said = [];
    new MutationObserver(() => {
      const text = window.doodlNotes.host.shadowRoot.querySelector(".toast:not([hidden]) .msg")?.textContent;
      if (text && window.__said.at(-1) !== text) window.__said.push(text);
    }).observe(window.doodlNotes.host.shadowRoot, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  return page;
}
const inside = (page, selector) => page.locator(`doodl-notes ${selector}`);
const people = (page) =>
  page.evaluate(() =>
    [...window.doodlNotes.host.shadowRoot.querySelectorAll(".live-people > li")]
      .map((row) => `${row.querySelector("input")?.value ?? row.querySelector(".live-name").textContent} (${row.querySelector(".live-note").textContent})`)
      .join(", "),
  );
const said = (page) => page.evaluate(() => window.__said);
async function step(name, check, ms) {
  const from = Date.now();
  let last;
  while (Date.now() - from < ms) {
    last = await check().catch((error) => String(error));
    if (last === true) return console.log(`ok    ${name} (${Date.now() - from} ms)`);
    await new Promise((done) => setTimeout(done, 100));
  }
  failed++;
  console.log(`FAIL  ${name}: ${JSON.stringify(last)}`);
}
const list = async (page) => {
  if (!(await inside(page, ".live-people").isVisible())) await inside(page, '.addon[data-addon="live"]').click();
};

try {
  const ann = await open(browsers[0], site.url, "ann");
  await inside(ann, '.addon[data-addon="live"]').click();
  await inside(ann, ".live input").fill("Ann");
  await inside(ann, ".live-yes").click();
  await inside(ann, ".live-people").waitFor();
  await ann.waitForTimeout(300);
  const link = await ann.evaluate(() => navigator.clipboard.readText());
  const P = { ann };
  for (const [at, name, avoid] of [[1, "Ben"], [0, "Dan", "eve"], [1, "Eve", "dan"]]) {
    const page = (P[name] = await open(browsers[at], link, name.toLowerCase(), avoid));
    await inside(page, ".live input").fill(name);
    await inside(page, ".live-yes").click();
    await inside(page, ".live-people").waitFor();
  }
  const from = Date.now();
  await step("Ann and Ben see everyone", async () => (await people(ann)) === "Ann (You, host), Ben (), Dan (), Eve ()" && (await people(P.Ben)) === "Ben (You), Ann (Host), Dan (), Eve ()" || `${await people(ann)} / ${await people(P.Ben)}`, 30000);
  await step("Dan is told he can't connect to Eve, by name", async () => (await said(P.Dan)).some((text) => text.startsWith("A network is blocking the direct connection between you and Eve:")) || said(P.Dan), 60000);
  console.log(`      (${Date.now() - from} ms after the last one joined)`);
  await step("Eve is told likewise", async () => (await said(P.Eve)).some((text) => text.startsWith("A network is blocking the direct connection between you and Dan:")) || said(P.Eve), 20000);
  for (const page of [P.Dan, P.Eve]) await list(page);
  await step("Dan's list shows Eve as not connected", async () => (await people(P.Dan)) === "Dan (You), Ann (Host), Ben (), Eve (Not connected)" || people(P.Dan), 5000);
  await step("Eve's list shows Dan as not connected", async () => (await people(P.Eve)) === "Eve (You), Ann (Host), Ben (), Dan (Not connected)" || people(P.Eve), 5000);
  // (The host removes Ben: everyone else moves to a new room, where Dan and Eve fail again. Review r15.)
  await list(ann);
  await inside(ann, '[aria-label="Remove Ben"]').click();
  await step("after the host removed Ben, Dan still sees Eve as not connected", async () => (await people(P.Dan)) === "Dan (You), Ann (Host), Eve (Not connected)" || people(P.Dan), 60000);
  await step("and Eve Dan", async () => (await people(P.Eve)) === "Eve (You), Ann (Host), Dan (Not connected)" || people(P.Eve), 20000);
  await step("and neither is told of someone without a name", async () => ![...(await said(P.Dan)), ...(await said(P.Eve))].some((text) => text.includes("someone in this session")) || [...(await said(P.Dan)), ...(await said(P.Eve))], 1000);
  await P.Eve.context().close();
  await step("when Eve is gone, Dan's list no longer has her", async () => (await people(P.Dan)) === "Dan (You), Ann (Host)" || people(P.Dan), 20000);
  console.log("Dan was told:", JSON.stringify(await said(P.Dan)));
} catch (error) {
  failed++;
  console.log("FAIL ", error.message);
} finally {
  const ours = [...new Set(errors)].filter((text) => !text.includes("WebSocket connection to"));
  console.log(ours.length ? `console errors:\n  ${ours.join("\n  ")}` : "no console errors of ours");
  await Promise.all(browsers.map((browser) => browser.close()));
  await site.close();
  await Promise.all(relays.map((relay) => relay.close()));
  process.exit(failed ? 1 : 0);
}
