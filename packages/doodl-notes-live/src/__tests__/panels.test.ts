// @vitest-environment jsdom
/** What the two cards say before anything connects. */

import { describe, expect, it } from "vitest";
import { DIRECT, OTHER_WAY, joinCard, startCard } from "../panels";
import { MAX_WORDS_CHARS } from "../wire";

const none = (): void => undefined;
const cards = {
  start: (fine: string) => startCard("Host", fine, none, none),
  join: (fine: string) => joinCard("Ann", "Guest", fine, none, none),
  "join, from nobody known": (fine: string) => joinCard(undefined, "Guest", fine, none, none),
};

describe.each(Object.entries(cards))("the card to %s", (_which, card) => {
  it.each([DIRECT, OTHER_WAY, "A sentence of the site's own."])("says all that goes to the others, whatever the site says of the connection (%s)", (fine) => {
    const said = card(fine).textContent!;
    expect(said).toContain(fine);
    expect(said).toContain("which part of the page you look at");
    expect(said).toContain("which sections and tabs you have open");
    expect(said).toMatch(/CSS selectors .*IDs of the page/);
    expect(said).toContain(`up to ${MAX_WORDS_CHARS} characters of the page's text where you draw or type`);
  });

  it("stays short, with the small print in paragraphs of its own", () => {
    const body = card(DIRECT);
    const [lead, ...fine] = [...body.querySelectorAll("p")].map((each) => ({ is: each.className, chars: each.textContent!.length }));
    expect(lead!.is).toBe("live-lead");
    expect(lead!.chars).toBeLessThan(400);
    expect(fine.map(({ is }) => is)).toEqual(["live-fine", "live-fine"]);
    // (A line of the small print has about 50 characters at the 340 px of the panel: five lines each at most.)
    for (const { chars } of fine) expect(chars).toBeLessThan(250);
  });
});
