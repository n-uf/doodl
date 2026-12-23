// The phone panel's previous / next / list: stepping through four marks moves no button.

import { collectErrors, themedContext, touchInput } from "./lib.mjs";

/** The panel's buttons whose boxes must stay put. */
const BUTTONS = ["#mprev", "#mnext", "#mlistall", ".mtgl", ".mcp", "#mtoggle", "#mdel"];
const SPOTS = ["#memo h1", "#memo p >> nth=1", "#memo li >> nth=1", "#memo li >> nth=4"];

async function atPhone({ browser, url, picture, ok }, width, height, theme) {
  const context = await themedContext(browser, theme, {
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  const touch = await touchInput(context, page);
  const name = `phone-${width}`;
  const shot = (suffix) => picture(page, `nav-${width}-${suffix}`);
  const counter = () => page.locator(".mcnt").innerText();
  const tap = async (selector, ms) => {
    await page.locator(selector).tap();
    await page.waitForTimeout(ms);
  };

  for (const spot of SPOTS) {
    await page.locator("#tray").getByRole("button", { name: /^rectangle/i }).first().tap();
    const element = page.locator(spot).first();
    await element.evaluate((x) => x.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(150);
    const r = await element.boundingBox();
    const top = Math.max(70, r.y);
    const bottom = Math.min(height - 145, r.y + r.height);
    await touch("touchStart", r.x + 1, top);
    for (let i = 1; i < 8; i++) await touch("touchMove", r.x + 1 + ((r.width - 4) * i) / 7, top + ((bottom - top) * i) / 7);
    await touch("touchEnd");
    await page.waitForTimeout(350);
  }
  if ((await page.locator("#mrow.on").count()) === 0) {
    ok(`${name} line shown`, false);
    await context.close();
    return;
  }

  await tap(".mtgl", 500);
  const positions = () =>
    page.evaluate(
      (selectors) =>
        selectors
          .map((selector) => {
            const r = document.querySelector(selector).getBoundingClientRect();
            return [r.x, r.y, r.width, r.height].map((v) => v.toFixed(1)).join();
          })
          .join("|"),
      BUTTONS,
    );
  const start = await positions();
  const seen = [];
  let moved = false;
  for (let i = 0; i < 5; i++) {
    seen.push((await counter()).split("\n")[0].trim());
    await tap("#mnext", 700);
    if ((await positions()) !== start) moved = true;
  }
  ok(`${name} next steps and wraps`, new Set(seen).size === 4 && seen[0] === seen[4], seen.join(" > "));
  ok(`${name} no button moves`, !moved);
  await shot("text");

  await tap("#mlistall", 500);
  ok(`${name} list has every mark`, (await page.locator(".mall li").count()) === 4);
  ok(`${name} no button moves with the list`, (await positions()) === start);
  await shot("list");
  await page.locator(".mall .mrw").nth(3).tap();
  await page.waitForTimeout(800);
  ok(`${name} a tap on row 4 goes there`, (await counter()).trim().startsWith("4"));
  await shot("picked");

  await tap("#mlistall", 400);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  ok(
    `${name} Escape closes the list first`,
    (await page.locator("#mfull.up").count()) === 1 &&
      (await page.locator("#mlistall[aria-pressed=false], #mlistall[aria-expanded=false]").count()) === 1,
  );
  await tap("#mdel", 700);
  ok(
    `${name} delete goes on to the next mark`,
    /\/\s*3/.test(await counter()) && (await page.locator("#mfull.up").count()) === 1,
    (await counter()).split("\n")[0],
  );
  ok(
    `${name} counter fits`,
    await page.evaluate(() => {
      const e = document.querySelector(".mcnt");
      return e.scrollWidth <= e.clientWidth + 1;
    }),
  );
  ok(`${name} no page errors`, errors.length === 0, errors[0]);
  await context.close();
}

export default async function nav(run) {
  await run.scene(() => atPhone(run, 390, 844, "light"));
  await run.scene(() => atPhone(run, 320, 640, "dark"));
}
