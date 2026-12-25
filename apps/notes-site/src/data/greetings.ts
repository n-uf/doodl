// The greeting pages: a shelf of cards to finish and to send, not pages to find. They stay out of search (robots says
// noindex), out of the sitemap and out of llms.txt, so they are not in pages.ts. Their share cards are what people see,
// so each has its own. Nothing here names a year.
import { SITE_URL } from "./site.mjs";

export interface GreetingCard {
  /** stands in the links that were sent: never rename one, and never take one away */
  id: string;
  /** under the card on the shelf */
  name: string;
  /** what the picture shows, for who does not see it */
  picture: string;
  /** the pen that lies ready, by its name (src/design/greetings/link.js) */
  pen: string;
}
export interface Greeting {
  path: string;
  title: string;
  description: string;
  h1: string;
  /** the wishes a card can carry; the first one stands on it, "Another wish" goes through the rest. At most 60 characters. */
  wishes: readonly [string, ...string[]];
  cards: readonly [GreetingCard, ...GreetingCard[]];
  /** the way to the other page */
  other: { path: string; label: string };
  /** the share card, public/og-*.png (scripts/render-assets.mjs greetings). Raise `?v=` when it changes. */
  image: { url: string; width: number; height: number; alt: string };
}

export const CHRISTMAS: Greeting = {
  path: "/christmas/",
  title: "A Christmas card, drawn by hand",
  description: "Pick a card, finish it with your own drawing and send it as a link. Whoever opens it sees you draw.",
  h1: "Draw a Christmas card",
  wishes: [
    "Merry Christmas! I drew this myself, as you can tell.",
    "May the tree stand straight on the first try.",
    "May the batteries be included.",
    "May nobody ask you to look at their printer.",
    "May your laptop stay shut and the oven stay warm.",
    "May there be one chocolate left when you get there.",
  ],
  cards: [
    { id: "tree", name: "Bare tree", picture: "A big paper spruce in the snow at night, with nothing on it yet.", pen: "Yellow" },
    { id: "snowman", name: "No face", picture: "A paper snowman with two stick arms, without a face and without a hat.", pen: "Coal" },
    { id: "deer", name: "No antlers", picture: "A reindeer with a red nose and a green scarf looks at you. It has no antlers.", pen: "Yellow" },
    { id: "socks", name: "Empty socks", picture: "Three empty stockings, red, yellow and green, hang over a fire.", pen: "White" },
    { id: "snow", name: "Fresh snow", picture: "A wide field of fresh snow under the moon, with one small house far away.", pen: "Red" },
    { id: "green", name: "Just paper", picture: "A plain sheet of green paper with a stitched edge.", pen: "White" },
  ],
  other: { path: "/new-year/", label: "New Year cards" },
  image: { url: `${SITE_URL}/og-christmas.png?v=2`, width: 1200, height: 630, alt: "Three paper Christmas cards that somebody has drawn on: a tree with a star, a snowman with a face and a hat, a reindeer with antlers" },
};

export const NEW_YEAR: Greeting = {
  path: "/new-year/",
  title: "A New Year card, drawn by hand",
  description: "Pick a card, finish it with your own drawing and send it as a link. Whoever opens it sees you draw.",
  h1: "Draw a New Year card",
  wishes: [
    "Happy New Year! I drew this myself, as you can tell.",
    "May next year need fewer corrections than this one.",
    "May the final version be final.",
    "May you write the right year by the third of January.",
    "May “just a quick fix” be quick.",
    "May your best idea arrive on a Monday.",
  ],
  cards: [
    { id: "year", name: "202 what?", picture: "The figures 2, 0 and 2 stand on a hill at night, cut from thick paper. The last figure is missing.", pen: "Yellow" },
    { id: "sky", name: "Quiet sky", picture: "A dark, empty sky over a paper town with lights in its windows.", pen: "Yellow" },
    { id: "clock", name: "No hands", picture: "A big paper clock without hands.", pen: "Red" },
    { id: "list", name: "No plans", picture: "A clipboard with a list. It says: Next year I will. Its four lines are empty.", pen: "Coal" },
    { id: "cat", name: "No hat", picture: "A dark cat with a red collar and half-closed eyes. It is not impressed. It has no party hat.", pen: "Yellow" },
    { id: "violet", name: "Just paper", picture: "A plain sheet of violet paper with confetti in its corners.", pen: "White" },
  ],
  other: { path: "/christmas/", label: "Christmas cards" },
  image: { url: `${SITE_URL}/og-new-year.png?v=2`, width: 1200, height: 630, alt: "Three paper New Year cards that somebody has drawn on: a town with fireworks, the year with a 7 drawn at its end, a cat with a party hat" },
};

export const GREETINGS: readonly Greeting[] = [CHRISTMAS, NEW_YEAR];
