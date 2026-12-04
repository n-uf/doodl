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

This package is **not published yet** (`"private": true`). It holds the foundation, in plain Node with no DOM:

- the versioned notes JSON format (`parseNotes`, `migrate`, `cleanPageUrl`);
- the projection between viewport pixels and anchor pixels (`project.ts`);
- the agent brief, a Markdown summary of the notes for a coding agent (`buildAgentBrief`);

and the anchoring, which needs a browser DOM (`anchor.ts`):

- `createTarget` ties a note to the smallest element that holds 80 % of its box, with a CSS selector, a text quote,
  a fingerprint and facts for the brief;
- `resolveTargets` (and `resolveTarget` for one note) finds those anchors again after the page changes, as `exact`,
  `text` or `lost`. Resolve every note of a page in one call: the page's text is read once and shared.

The overlay that draws on a page comes in a later stage.

## One document at a time

Anchoring works inside one document. It reads the light DOM of the page it is given: it does not look inside shadow
roots, and it never enters iframes. A note on something inside a web component anchors to the component's host; a
note on framed content cannot be made.

## What a target never holds

A target never holds what a person typed or chose: input values, textarea text, select options, or anything inside an
editable region. Those are skipped when reading the page's text, and attributes on form controls and editable
regions are only used when they are an id, a test attribute or an `aria-label` (an id or a test attribute inside an
editable region).

## Desktop browsers first

The first release draws with a mouse or trackpad on desktop browsers. On touch-only devices notes are shown
read-only.

## Your own pages only

The overlay is added by the developer of a page. Nothing is uploaded, and the agent brief is only ever copied or
saved by the person using it.

## Licence

Source-available under the PolyForm Perimeter License 1.0.1 (see `LICENSE`): free to use in your own sites and apps.
