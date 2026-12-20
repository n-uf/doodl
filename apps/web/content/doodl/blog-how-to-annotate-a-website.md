# Page copy: blog/how-to-annotate-a-website

- url: `/blog/how-to-annotate-a-website`
- main keyword: how to annotate a website (supporting, in headings and body: annotate a website without an extension, annotate a website on an iPad; stay off "website annotation tool" (the doodl-notes home's, research section 5), "annotate a web page", "javascript", "react", "pdf", "canvas")
- plan: `products/doodl-notes/research-2026-12-19.md`, section 5 (topic article; written before any doodl-notes site exists)
- jsonld: BreadcrumbList, Article (`dateModified` 2026-12-19), FAQPage
- title: How to annotate a website: 4 ways, and what each keeps [54]
- description: How to annotate a website with an extension, a paste-a-URL viewer, a screenshot or a script on your own site, and what each way keeps. [134]
- h1: How to annotate a website

> Builder notes (never rendered). (1) doodl-notes is named once, in the fourth route, as in development, with the public repo as its only link. At launch of the doodl-notes site, swap that one link for the site and add one link back from the site's home; before that, nothing else changes. (2) The article must read true with no release date and no hosted demo: it states neither, nor npm installs, nor the embed size. (3) The single internal link to the developer article sits in "What happens to the notes when the page changes?". The existing article gets one line pointing back here, anchor in the title's words, not the keyword. (4) Re-fetch every source in the table on the day of publishing and fix drift. (5) Search Console check at 4 weeks: if this page and `/blog/annotate-a-web-page-with-javascript` rank for the same query, merge by redirect.

## Intro

How to annotate a website comes down to two questions: who has to see the notes, and do they have to stay on the live page? For notes only you need, a built-in screenshot tool is enough. For a group working on the live page, use a browser extension or a paste-a-URL viewer. If you run the site, a script on your own pages lets people annotate the real thing.

Below, the four ways are compared from each tool's own pages, read on 19 December 2026: what each keeps and who sees it.

## Key takeaways

- A screenshot is the simplest way and never changes afterwards, but nothing in it is clickable.
- A browser extension such as Hypothesis marks up the live page for reading, research and classes. It needs an install and has accounts.
- A paste-a-URL viewer needs no install or signup, but free sessions expire: after 2 minutes of inactivity on AnnotateWeb, 30 days on Simple Commenter.
- On a site you own, a script lets people annotate the real pages: feedback services such as Marker.io make tickets, lighter tools keep notes in the browser.

## What is the best way to annotate a website?

The best way is the one that keeps what you need: a fixed picture, notes on the live page, or tickets. Each row is what the tool states on its own pages (checked: 2026-12-19). "Not stated" means those pages don't say, not that the answer is no.

| Way | Example | Works on | What you need | What it keeps |
|---|---|---|---|---|
| Browser extension | Hypothesis | Web pages and PDFs, per its Chrome Web Store listing | The extension; the site has Login and Create Account links | Highlights, tags and comments on the page; storage and visibility not stated |
| Paste-a-URL viewer | AnnotateWeb | Pages it can open; strict security policies or complex JavaScript may limit it | No signup, no install | A share link; annotations deleted after 2 minutes of inactivity; PNG export |
| Paste-a-URL viewer | Simple Commenter | Publicly reachable URLs; staging, localhost and password-protected sites need its Chrome extension | No signup, no extension | Pinned annotations and a share link; free sessions stored for 30 days |
| Screenshot markup | Snipping Tool (Windows), screenshot markup (macOS) | Anything on your screen | Nothing to install | An image file: a fixed copy of the page at that moment |
| Script on your own site | Marker.io | Your own site, through a widget, an extension or a script snippet | An account; a free 15-day trial, no credit card | A screenshot with browser, OS, page and screen size, sent to an issue tracker |

## Can I annotate a website with a browser extension?

Yes, and it is the usual choice for reading and research. Hypothesis calls itself a social annotation platform built for higher education, where students and instructors highlight and comment "directly on online articles, websites, videos, and more". Its Chrome Web Store listing offers to annotate, highlight and tag web pages and PDF documents, collaboratively.

It is built for groups: its site names Canvas, Blackboard, Moodle and D2L, the learning platforms a class works in. It has Login and Create Account links, but the pages read don't say whether an account is needed to annotate, who sees a note by default or how long notes are kept.

## How to annotate a website without an extension

Paste the page's address into an online viewer and annotate it there. Two free ones rank on the first page for this search:

- **AnnotateWeb** has a highlighter, lines, circles, squares, colours and text, needs no signup or install, and exports the visible area or the whole page as a PNG. Its FAQ says annotations are deleted after 2 minutes of inactivity, while another passage mentions permanent URLs, so export what you need before you leave.
- **Simple Commenter** lets you click elements on a live page to pin annotations, then share the link. It needs no signup or extension, and free sessions are kept for 30 days. A free account keeps them while it is active.

Both reach only pages they can open, so a page behind a login, on staging or on localhost needs an extension (Simple Commenter has one) or a screenshot.

## How do I annotate a screenshot of a website?

Take the screenshot, then mark it up with built-in tools.

- **Windows.** Snipping Tool (Windows logo key + Shift + S) captures a rectangle, a window, the full screen or a freeform shape. Pen, Highlighter, shapes and an eraser mark the image, and snips save to the Screenshots folder automatically.
- **Mac.** Shift-Command-4 captures a selected area; Shift-Command-5 opens the Screenshot tools. With the floating thumbnail on, click it to open a window where you can mark up the screenshot.
- **iPad.** Apple's iPad User Guide covers taking a screenshot and drawing with Markup: capture the page, then draw on the capture.

A screenshot is a copy of one moment: quick, private until you send it, and exactly what you saw. Its links don't work, and it is out of date the day the page changes.

## How do I annotate my own website with a script?

If you run the site, a script on your pages lets visitors annotate the real thing with nothing to install.

Feedback services work this way. Marker.io collects feedback through a widget (a script tag or JavaScript SDK), a Chrome extension or a JavaScript snippet. A click captures a screenshot, the reporter adds arrows, shapes and text, and the browser, OS, page and screen size are added automatically. It connects to trackers such as Jira, Linear, ClickUp, Asana and GitHub. It is built for web teams, agencies and developers, with a free 15-day trial and no credit card.

The other kind keeps notes in the visitor's browser. doodl-notes, in development at [n-uf/doodl](https://github.com/n-uf/doodl), works this way. Add one script tag, press Alt+Shift+D or the + button, and draw a highlight, box, oval or pen stroke over the live page. The mark is the note: a comment box opens beside it and saves as you type. Notes stay in the browser, per page path, and nothing is uploaded; a share link carries them in the URL. It works in desktop browsers only, since drawing needs a mouse or trackpad, and it is neither an extension nor a hosted service with accounts. Its API and notes format are marked "Not yet stable", and it is source-available under PolyForm Perimeter 1.0.1. To build the drawing layer yourself instead, the doodl library draws shapes and text highlights on a canvas over your page and [saves them as JSON](/docs/drawing-json-format).

## What happens to the notes when the page changes?

- A screenshot never changes, so it never breaks and never updates.
- Extensions and viewers attach notes to the live page, but the pages read don't say how they find a note again after an edit. Test it: change a sentence, reload, and see where the note goes.
- On a site you own, the script decides how a note is anchored: a pixel position, an element or the quoted text. A pixel position drifts as soon as the text reflows. To build this part yourself, the [developer guide to anchoring marks in JavaScript](/blog/annotate-a-web-page-with-javascript) compares the options.

A note whose text is gone should be flagged, not drawn somewhere wrong.

## Which way should I use to annotate a website?

- **Reading someone else's page, alone or with a class:** a browser extension.
- **A one-off review of a public page:** a paste-a-URL viewer, exporting a PNG if the note matters.
- **A quick note to a colleague:** a screenshot and the built-in markup.
- **Client or tester feedback on your site, as tickets:** a feedback service.
- **Notes on your own pages, kept in the browser, no accounts:** a small embed script, or the [doodl library](/docs) if you build the drawing yourself.

## Sources

| Fact | Source | Checked |
|---|---|---|
| Hypothesis: "social annotation platform", "Built for higher education", highlight and comment "directly on online articles, websites, videos, and more", LMS names, Login and Create Account links, a Pricing Page link and no prices | Hypothesis home, `https://web.hypothes.is` | 2026-12-19 |
| Hypothesis extension: "Collaboratively annotate, highlight, and tag web pages and PDF documents" | Chrome Web Store listing for Hypothesis, `https://chromewebstore.google.com/detail/hypothesis-web-pdf-annota/bjfhmglciegochdpefhhlphglcehbmek` | 2026-12-19 |
| AnnotateWeb: tools, no sign-up or install, "100% free", 2-minute deletion (FAQ), permanent URLs, share link, PNG export of the visible area or whole page, limits with strict security policies or complex JavaScript | `https://annotateweb.com` | 2026-12-19 |
| Simple Commenter: paste a URL and pin annotations, no signup or extension, free sessions kept 30 days, free account keeps them while active, public URLs only, Chrome extension for staging, localhost and password-protected sites, every tool in the hub free | `https://www.simplecommenter.com/Tools` | 2026-12-19 |
| Marker.io: widget (script tag or JavaScript SDK), Chrome extension and JavaScript snippet, screenshot with arrows, shapes and text, browser, OS, page and screen size added, trackers, audience, 15-day trial with no credit card, account | `https://marker.io/website-annotation-tool` | 2026-12-19 |
| Snipping Tool: Windows logo key + Shift + S, capture modes, Pen, Highlighter, shapes, Eraser, auto-save to the Screenshots folder | Microsoft Support, "Use Snipping Tool to capture screenshots", `https://support.microsoft.com/en-us/windows/use-snipping-tool-to-capture-screenshots-00246869-1843-655f-f220-97299b865f6b` | 2026-12-19 |
| macOS Shift-Command-4 and Shift-Command-5, floating thumbnail opens a window to mark up the screenshot | Apple Support, "Take a screenshot on Mac", `https://support.apple.com/guide/mac-help/take-a-screenshot-mh26782/mac` | 2026-12-19 |
| iPad User Guide topics "Take a screenshot" and "Draw and handwrite with Markup" (read from the guide's contents; the topic text did not load) | Apple Support, iPad User Guide, `https://support.apple.com/guide/ipad/take-a-screenshot-ipad5aa0d4d5/ipados` | 2026-12-19 |
| doodl-notes: script tag, Alt+Shift+D or +, Highlight, Box, Oval, Pen, comment box and numbered pins, notes in the browser per page path, nothing uploaded, share link, desktop only, not an extension or hosted service, "Not yet stable", PolyForm Perimeter 1.0.1 | `n-uf/doodl` on GitHub, `packages/doodl-notes/README.md` at develop 108e75d (in development, not released) | 2026-12-19 |

Not affiliated with Hypothesis, AnnotateWeb, Simple Commenter, Marker.io, Microsoft or Apple. Other tools' claims are theirs, as their own pages state them on the checked date.

## FAQ

**Q: Can I annotate a website without installing anything?**
A (52 words): Yes. Paste the address into an online viewer such as AnnotateWeb or Simple Commenter; neither needs a signup or an extension. Or take a screenshot and mark it up with Snipping Tool on Windows or the screenshot thumbnail on a Mac. Viewers reach only pages they can open, such as public URLs.

**Q: Can you annotate a website on an iPad?**
A (52 words): Yes, as a picture. Take a screenshot, then draw on it with Markup; Apple's iPad User Guide covers both. The copy is fixed at that moment and its links don't work. For notes that stay on the live page, check that the tool you pick supports the iPad's browser before you start.

**Q: Is it free to annotate a website?**
A (48 words): Often, yes. Simple Commenter says every tool in its hub is free, AnnotateWeb calls itself 100% free, and Snipping Tool and the Mac's screenshot markup come with the system. Hypothesis links a pricing page from its home page, and Marker.io, a feedback service, offers a 15-day free trial.

**Q: Who can see my website annotations?**
A (55 words): Whoever you give them to. A screenshot is seen by the people you send it to. With a share link, as on AnnotateWeb or Simple Commenter, anyone who has the link sees the annotations. Hypothesis has accounts, but the pages read don't say who sees a note by default, so check its help pages first.

**Q: How long do website annotations last?**
A (53 words): A screenshot lasts as long as you keep the file. Simple Commenter keeps free sessions for 30 days, or while a free account stays active. AnnotateWeb's FAQ says annotations are deleted after 2 minutes of inactivity, so export a PNG. Hypothesis's pages read don't say, and on your own site the script decides.

## CTA

Before you choose how to annotate a website, write down who needs to see the notes and for how long. That rules out most of the table. Start with a screenshot and the built-in markup, and move to a live-page tool only when a picture isn't enough.

## Related

- [doodl blog: drawing and annotation on the web](/blog)

updated: 2026-12-19
