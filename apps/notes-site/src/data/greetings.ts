// The greeting pages: cards to send, not pages to find. They stay out of search (robots says noindex), out of the sitemap
// and out of llms.txt, so they are not in pages.ts. Their share cards are what people see, so each has its own.
import { SITE_URL } from "./site.mjs";

export interface Greeting {
  path: string;
  title: string;
  description: string;
  h1: string;
  /** what the picture shows, for who does not see it */
  picture: string;
  /** the first one stands in the page; "Another wish" goes through the rest */
  wishes: readonly [string, ...string[]];
  /** the share card, public/og-*.png (scripts/render-assets.mjs greetings). Raise `?v=` when it changes. */
  image: { url: string; width: number; height: number; alt: string };
}

export const CHRISTMAS: Greeting = {
  path: "/christmas/",
  title: "Merry Christmas from doodl-notes",
  description: "A Christmas card you can draw on. Add your own wish to the picture and send it as a link.",
  h1: "Merry Christmas",
  picture:
    "A snowy night cut from paper, with a tree, a house, a snowman and a balloon full of presents. Somebody has drawn on it: a star on the tree, a red hat and a scarf on the snowman, and a reindeer that pulls the balloon. The notes say: Star goes here. He looked cold. One deer will do.",
  wishes: [
    "May the only red marks you get today be a hat and a scarf.",
    "May the tree stand straight on the first try.",
    "May nobody ask you to look at their printer.",
    "May the batteries be included.",
    "May your laptop stay shut and the oven stay warm.",
    "May every note you get say “looks good”.",
  ],
  image: { url: `${SITE_URL}/og-christmas.png?v=1`, width: 1200, height: 630, alt: "Merry Christmas: a snowy paper night with a star, a hat and a reindeer drawn on it" },
};

export const NEW_YEAR: Greeting = {
  path: "/new-year/",
  title: "Happy New Year 2027 from doodl-notes",
  description: "A New Year card you can draw on. Light a few fireworks, add your own wish and send it as a link.",
  h1: "Happy New Year",
  picture:
    "The number 2026 in big paper figures on a hill at night. Somebody has crossed out the 6 in red ink and written a 7 next to it, and has drawn fireworks, two glasses that clink, and a party hat and a smile on a balloon. The notes say: Change 6 to 7. More of these. Dress code.",
  wishes: [
    "May 2027 need fewer corrections than 2026.",
    "May the final version be final.",
    "May you write the right year by the third of January.",
    "May “just a quick fix” be quick.",
    "May your plans last longer than the balloons.",
    "May your best idea arrive on a Monday.",
  ],
  image: { url: `${SITE_URL}/og-new-year.png?v=1`, width: 1200, height: 630, alt: "Happy New Year: the paper number 2026 with the 6 crossed out in red and a 7 drawn next to it" },
};

export const GREETINGS: readonly Greeting[] = [CHRISTMAS, NEW_YEAR];
