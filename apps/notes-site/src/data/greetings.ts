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
  /** a plain card: its own colour by its name in PAPERS (link.js), of which the visitor chooses */
  paper?: string;
}
export interface Greeting {
  path: string;
  title: string;
  description: string;
  h1: string;
  /** the wishes to pick from, beside the visitor's own; the first one stands on the card. At most 60 characters. */
  wishes: readonly [string, ...string[]];
  cards: readonly [GreetingCard, ...GreetingCard[]];
  /** what this page offers of STICKERS (src/design/greetings/stickers.js), by their ids: ten, in two rows */
  stickers: readonly string[];
  /**
   * What the desk becomes when it goes south for the winter: a card in a warm state of the USA for each of `cards`, in the
   * same order (the plain one, the last, stays), and as many wishes and stickers.
   */
  south: { cards: readonly GreetingCard[]; wishes: readonly [string, ...string[]]; stickers: readonly string[] };
  /** the way to the other page */
  other: { path: string; label: string };
  /** When this holiday is over, the way to the other page says so. Days are month * 100 + day, both included; `from` may lie before the turn of the year. */
  over?: { from: number; to: number; says: string; label: string };
  /** the share card, public/og-*.png (scripts/render-assets.mjs greetings). Raise `?v=` when it changes. */
  image: ShareCard;
  /**
   * How a card that was sent looks in a chat. Its address is `sentPath(path)`: a chat asks for the page without the
   * fragment, so it never sees the card, and would show the friend an invitation to draw one.
   */
  sent: { title: string; description: string; image: ShareCard };
}
export interface ShareCard { url: string; width: number; height: number; alt: string }
/** Where a card that was sent is opened. (Up to 29 December 2026 that was the desk's own address, which opens it for good.) */
export const sentPath = (path: string) => `${path}card/`;

export const CHRISTMAS: Greeting = {
  path: "/christmas/",
  title: "A Christmas card, drawn by hand",
  description: "Pick a card, finish it with your own drawing and send it as a link. Whoever opens it sees you draw.",
  h1: "Draw a Christmas card",
  wishes: [
    "Merry Christmas! I drew this myself, as you can tell.",
    "Merry Christmas, and a quiet, happy New Year.",
    "Wish you were here. There is cake.",
    "May the tree stand straight on the first try.",
    "May you get a second dessert, and nobody count.",
    "May there be one chocolate left when you get there.",
  ],
  cards: [
    { id: "tree", name: "Bare tree", picture: "A big paper spruce in the snow at night, with nothing on it yet.", pen: "Yellow" },
    { id: "snowman", name: "No face", picture: "A paper snowman with two stick arms, without a face and without a hat.", pen: "Coal" },
    { id: "deer", name: "No antlers", picture: "A reindeer with a red nose and a green scarf looks at you. It has no antlers.", pen: "Yellow" },
    { id: "socks", name: "Empty socks", picture: "Three empty stockings, red, yellow and green, hang over a fire.", pen: "White" },
    { id: "snow", name: "Fresh snow", picture: "A wide field of fresh snow under the moon, with one small house far away.", pen: "Red" },
    { id: "green", name: "Just paper", picture: "A plain sheet of paper with a stitched edge.", pen: "White", paper: "Pine" },
  ],
  stickers: ["eyes", "santa", "moustache", "carrot", "star", "heart", "gift", "cane", "holly", "flake"],
  south: {
    cards: [
      { id: "cactus", name: "Arizona", picture: "A desert at night under the stars. Where the Christmas tree would stand there is a tall cactus in a pot with a red bow, with nothing on it yet.", pen: "Yellow" },
      { id: "melted", name: "Florida", picture: "A paper snowman in a red scarf stands on a beach in the sun, in a small puddle. It has no face. The palms wear Christmas lights.", pen: "Coal" },
      { id: "lei", name: "Hawaii", picture: "A reindeer with a red nose and a wreath of flowers looks at you from between two palms with Christmas lights. It has no antlers.", pen: "Yellow" },
      { id: "boots", name: "Texas", picture: "Three empty cowboy boots with white fur, red, yellow and green, hang over a fire.", pen: "White" },
      { id: "sand", name: "California", picture: "A wide beach of fresh sand in the evening. Santa’s suit hangs on a line to dry, a surfboard has a red bow, and a small crab wears the hat.", pen: "Red" },
    ],
    wishes: [
      "Merry Christmas! I drew the snow from memory.",
      "Dreaming of a white Christmas. The sand will do.",
      "All is calm, all is bright. Factor 50.",
      "Merry Christmas. The tree has thorns this year.",
      "May your ice cubes outlive my snowman.",
      "Wish you were here. Bring ice.",
    ],
    stickers: ["eyes", "santa", "shades", "cowboy", "sun", "drink", "crab", "moustache", "star", "heart"],
  },
  other: { path: "/new-year/", label: "New Year cards" },
  over: { from: 1226, to: 110, says: "Christmas is over.", label: "Draw a New Year card" },
  image: { url: `${SITE_URL}/og-christmas.png?v=3`, width: 1200, height: 630, alt: "Three paper Christmas cards that somebody has drawn on: a tree with a star, a snowman with a face and a hat, a reindeer with antlers" },
  sent: {
    title: "A Christmas card for you",
    description: "Somebody drew on it by hand. Open it and watch it being drawn.",
    image: { url: `${SITE_URL}/og-christmas-card.png`, width: 1200, height: 630, alt: "A paper card on a red desk. Its picture lies under snow, and a hand is about to wipe it off." },
  },
};

export const NEW_YEAR: Greeting = {
  path: "/new-year/",
  title: "A New Year card, drawn by hand",
  description: "Pick a card, finish it with your own drawing and send it as a link. Whoever opens it sees you draw.",
  h1: "Draw a New Year card",
  wishes: [
    "Happy New Year! I drew this myself, as you can tell.",
    "Happy New Year! May it be kind to you.",
    "Wish you were here. There is cake.",
    "May the good days outnumber the Mondays.",
    "May your plans survive until February.",
    "May you write the right year by the third of January.",
  ],
  cards: [
    { id: "year", name: "202 what?", picture: "The figures 2, 0 and 2 stand on a hill at night, cut from thick paper. The last figure is missing.", pen: "Yellow" },
    { id: "sky", name: "Quiet sky", picture: "A dark, empty sky over a paper town with lights in its windows.", pen: "Yellow" },
    { id: "clock", name: "No hands", picture: "A big paper clock without hands.", pen: "Red" },
    { id: "list", name: "No plans", picture: "A clipboard with a list. It says: Next year I will. Its four lines are empty.", pen: "Coal" },
    { id: "cat", name: "No hat", picture: "A dark cat with a red collar and half-closed eyes. It is not impressed. It has no party hat.", pen: "Yellow" },
    { id: "violet", name: "Just paper", picture: "A plain sheet of paper with confetti in its corners.", pen: "White", paper: "Violet" },
  ],
  stickers: ["eyes", "party", "moustache", "bow", "shades", "balloon", "cheers", "spark", "star", "heart"],
  south: {
    cards: [
      { id: "neon", name: "Nevada", picture: "A big neon sign in the desert at night says 2, 0 and 2. The last figure is missing.", pen: "Yellow" },
      { id: "miami", name: "Florida", picture: "A pink and violet evening over a town of pastel towers and dark palms. The sky is empty.", pen: "Yellow" },
      { id: "never", name: "Arizona", picture: "A big clock without hands stands in the desert between two cactuses.", pen: "Red" },
      { id: "towel", name: "California", picture: "A clipboard on a beach towel. It says: Next year I will. Its four lines are empty.", pen: "Coal" },
      { id: "rodeo", name: "Texas", picture: "A dark cat with a red neckerchief and half-closed eyes sits in front of a fence. It is not impressed. It has no cowboy hat.", pen: "Coal" },
    ],
    wishes: [
      "Happy New Year! Even the champagne is warm.",
      "New year, same flip-flops.",
      "May your ice cubes last until midnight.",
      "This year I will wear shoes. Twice.",
      "May nothing freeze this year but the margaritas.",
      "Wish you were here. Bring ice.",
    ],
    stickers: ["eyes", "party", "shades", "cowboy", "sun", "drink", "cheers", "spark", "crab", "heart"],
  },
  other: { path: "/christmas/", label: "Christmas cards" },
  image: { url: `${SITE_URL}/og-new-year.png?v=3`, width: 1200, height: 630, alt: "Three paper New Year cards that somebody has drawn on: a town with fireworks, the year with a 7 drawn at its end, a cat with a party hat" },
  sent: {
    title: "A New Year card for you",
    description: "Somebody drew on it by hand. Open it and watch it being drawn.",
    image: { url: `${SITE_URL}/og-new-year-card.png`, width: 1200, height: 630, alt: "A paper card on a yellow desk. Its picture lies under gold, and a hand is about to scratch it off." },
  },
};

export const GREETINGS: readonly Greeting[] = [CHRISTMAS, NEW_YEAR];
