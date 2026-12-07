> This pack is shared by both sides (the develop side and the page-aware side). Corrections go to
> [n-uf/doodl#95](https://github.com/n-uf/doodl/issues/95). `develop-side.md` will be added by the doodl libraries hub.

# Design-review pack: doodl's engine model and how its two lines join

**Date:** 2026-12-06. **For:** the design review of the engine model. Docs only: everything needed is in these
files, and no source needs to be read.

**The question:** which engine model doodl should have (one standalone engine per canvas, one document owning all
pages, or both over a shared core), how the two lines that forked at release 26.11.1 join, and three
sub-questions: the key and Escape rules, the text of a partly erased highlight, and whether the document model joins
the public API now.

## Reading order

1. [question.md](question.md): the question, options A to D (with C1 and C2), the three sub-questions, and a table
   of what each ruling changes: which commits are rebuilt or dropped and which consumers move. Neutral.
2. [concept-develop.md](concept-develop.md): the develop line's idea, terms and promised rules (undo, keys,
   selection, highlights, pages, input and display, saved state).
3. [concept-page-aware.md](concept-page-aware.md): the page-aware line's idea, terms and rules (the document,
   transactions, history modes, `history: false`, keys in a root, one selection, highlight text that follows its
   rects, find and ping).
4. [design-develop.md](design-develop.md): develop's layers, packages and entries, data flow, state and undo
   ownership, input routing, project structure.
5. [design-page-aware.md](design-page-aware.md): the same for the page-aware line.
6. [sdk-develop.md](sdk-develop.md): every public type and signature of develop's entries, as a consumer sees them,
   with the differences from the other line marked.
7. [sdk-page-aware.md](sdk-page-aware.md): the same for the page-aware line, including the document model, page
   view, input binder and React hooks; ends with the entry-file drift.
8. [facts.md](facts.md): where the lines are, the integration so far and its conflict numbers, features on one line
   only, the conflicting rules side by side, the consumers, and what could not be established.
9. [consumer-needs.md](consumer-needs.md): what a multi-page PDF host, doodl-notes, the doodl web studio and the
   other apps need, as requirements (the multi-page host's section is its owners' note, explicitly not a vote), plus
   the doodl libraries hub's constraints from n-uf/doodl#95.
10. [decisions.md](decisions.md): what was decided before (the page-aware design approval, develop's rule on the
    entry, the decisions on `selectionOptions` forwarding, pending text selection, find `accept`, which history the
    undo keys reach, and the host-owns-undo option) and what is open, plus the coordination agreed on n-uf/doodl#95.

## Conventions

- **develop line**: the shipped line, head 713a720 (a README change in doodl-notes). **page-aware line**: the
  unreleased line on the pushed branch `ref/page-aware`, head 9b2a578 (find `accept` in the changelogs).
  **Integration branch**: develop plus the parts that do not depend on this ruling, pushed as
  `ref/integrate-page-aware-on-develop`, head 0727145 (30 commits on develop).
- A commit id is followed by its meaning in parentheses on first use in a file. `S0` to `S8` are the build stages of
  the page-aware design; `Q1` to `Q12` are its design questions (see decisions.md).
- In the SDK files, **[D]** marks develop only, **[P]** page-aware only, **[≠]** present on both with a different
  shape or meaning.
- "Host": the app that embeds doodl. "Host owns undo": the app keeps the undo record and doodl records nothing.
- Facts marked "by reading, not run" come from reading the code without running it.
