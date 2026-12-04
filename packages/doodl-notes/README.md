# @n-uf/doodl-notes

Draw notes on live web pages and hand them to AI coding agents.

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-notes is young and still changing. Its API and the notes JSON (the `"doodl.notes"` format and its
> `version` field) are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved notes that need converting. Pin an exact version and read the CHANGELOG before you upgrade.

This package is **not published yet** (`"private": true`). It holds the foundation only, in plain Node with no DOM:

- the versioned notes JSON format (`parseNotes`, `migrate`, `cleanPageUrl`);
- the projection between viewport pixels and anchor pixels (`project.ts`);
- the agent brief, a Markdown summary of the notes for a coding agent (`buildAgentBrief`).

The overlay that draws on a page comes in a later stage.

## Desktop browsers first

The first release draws with a mouse or trackpad on desktop browsers. On touch-only devices notes are shown
read-only.

## Your own pages only

The overlay is added by the developer of a page. Nothing is uploaded, and the agent brief is only ever copied or
saved by the person using it.

## Licence

Source-available under the PolyForm Perimeter License 1.0.1 (see `LICENSE`): free to use in your own sites and apps.
