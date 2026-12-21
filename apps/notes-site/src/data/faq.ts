// The home's questions, in the SEO hub's final words (2026-12-20). One list feeds the visible section and the FAQPage
// JSON-LD, so the two can't differ. Plain text only; each answer is 40 to 60 words and starts with the answer.
export interface Question {
  q: string;
  a: string;
}

export const HOME_FAQ: readonly Question[] = [
  {
    q: "Can I annotate a website without a browser extension?",
    a: "Yes. On a site you run, doodl-notes loads from a script tag, so nobody installs anything. On a site you don't run, use the “Use on another site” add-on: it copies the script, and you run it as a snippet in your browser's developer tools. Drawing needs a desktop browser with a mouse or trackpad.",
  },
  {
    q: "Is doodl-notes open source?",
    a: "No, it is source-available. The code is in a public GitHub repository, n-uf/doodl, under the PolyForm Perimeter License 1.0.1. It is free to use in your own sites and apps, and you can read all of it before you add it to a page. The exact terms are in the repository's LICENSE file.",
  },
  {
    q: "Does a website annotation tool need accounts or a server?",
    a: "Not this one. There are no accounts, and doodl-notes saves the notes in the browser, one set for each page path. A share link carries a copy of the notes inside the link itself. In a Live session the browsers connect directly: public servers help them find each other, but none of them stores the notes.",
  },
  {
    q: "How do I give page notes to an AI coding agent?",
    a: "Press Copy for agent and paste the result into your agent. It is a Markdown brief with each note's comment, its element and selector, the selected and nearby text, what was drawn, and whether the note was found again on the page. The notes are attached as JSON.",
  },
  {
    q: "What happens to my notes when the page changes?",
    a: "Each note is looked for again by its text, its element and its position, so notes survive reloads and small page changes. A note that can't be found is kept: the notes list marks it “not found”, and it still goes into the agent brief. Move its mark, and it is tied to the page again.",
  },
];
