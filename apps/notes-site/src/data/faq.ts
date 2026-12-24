// The home's questions, in the SEO hub's final words (2026-12-24, texts-final.md). One list feeds the visible section
// and the FAQPage JSON-LD, so the two can't differ. Plain text only; each answer starts with the answer.
export interface Question {
  q: string;
  a: string;
}

export const HOME_FAQ: readonly Question[] = [
  {
    q: "Can I annotate a website without a browser extension?",
    a: "Yes. On a site you run, doodl-notes loads from a script tag, so visitors install nothing. For a site you don’t run, the optional file doodl-notes-anywhere.js adds a “Use on another site” button. Copy the script there, and run it as a snippet in your browser’s developer tools on the other page.",
  },
  {
    q: "Does doodl-notes need a backend?",
    a: "No, there is nothing for you to run. The notes are saved in the browser, and a share link carries them in the link itself. Live sharing takes a second script tag, and public relays and STUN servers help the browsers find each other. Then the browsers connect directly, and those servers never get the notes.",
  },
  {
    q: "Is doodl-notes free to use?",
    a: "Yes, in your own sites and apps, at work and on commercial sites too. There is no account to make and no paid service. What you can’t do is offer a product that competes with doodl-notes. The licence is the PolyForm Perimeter License 1.0.1, and its text is what counts.",
  },
  {
    q: "Is doodl-notes open source?",
    a: "No, it is source-available. The code is in a public GitHub repository, n-uf/doodl, so you can read all of it before you add it to a page. You can also change the code and pass it on, but not as a competing product, and the licence and copyright notice have to go with it.",
  },
  {
    q: "How do I give page notes to an AI coding agent?",
    a: "Press Copy for agent and paste the result into the chat with your agent, such as Claude Code, Codex or Cursor. It is a Markdown brief with each note’s comment, its element and selector, the selected and nearby text, what was drawn, and whether the note was found again on the page. The notes are attached as JSON.",
  },
  {
    q: "What happens to my notes when the page changes?",
    a: "doodl-notes looks for each note by its text, element and position, so notes survive reloads and small edits. When several parts of a page look and read the same, a note can land on the wrong one. A note that can’t be found stays in the list and in the brief.",
  },
];
