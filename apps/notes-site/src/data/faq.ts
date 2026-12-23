// The home's questions, in the SEO hub's final words (2026-12-20; "Is doodl-notes free to use?" 2026-12-22). One list feeds the visible section and the FAQPage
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
    a: "No, it is source-available. The code is in a public GitHub repository, n-uf/doodl, under the PolyForm Perimeter License 1.0.1, so you can read all of it before you add it to a page. The licence sets what you may do with it, and its exact terms are in the repository's LICENSE file.",
  },
  {
    q: "Is doodl-notes free to use?",
    a: "Yes, doodl-notes is free to use in your own sites and apps. There is no account to make and no hosted service: you add one script tag, and the notes are saved in the browser. The code is public and source-available under the PolyForm Perimeter License 1.0.1.",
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
