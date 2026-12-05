/**
 * The overlay's own CSS, inside its shadow root: page styles cannot reach it
 * and it cannot reach the page. Deliberately plain and neutral: the look is a
 * later stage. Light and dark follow `prefers-color-scheme`.
 *
 * Written compactly on purpose (the string is shipped as it is, comments and
 * spaces included), so the notes live here:
 * - `:host`: the host is an element the page's own CSS can match
 *   (doodl-notes:not(:defined), a universal selector, a reset), so it is reset with
 *   `all: initial !important` and what it needs is set !important: for !important
 *   declarations the shadow tree wins over the page, even over a page's own
 *   !important one. (`all` leaves custom properties alone; the colours and the
 *   font are set !important too, or the reset would win over them.);
 * - the `@media print` rule comes after the display rule, so it wins at equal weight;
 * - `.notes`: the layer sets the width to the page's own scroll width, so notes
 *   never add a horizontal scrollbar. The height stays 0 and is never clipped:
 *   notes add no scroll height of their own, and nothing can go stale when the
 *   page gets shorter;
 * - `.fix` is a note of the `fixed` placement mode (viewport px, outside the page's flow);
 * - `.badge` numbers a note, `.tag` says "page changed here" or "drawn at 1440 px",
 *   `.note.lost` is a note whose anchor was not found (drawn dashed);
 * - `.comment`, `.import`, `.card` and `.list` are the comment field, the import panel, an open note and the list
 *   of notes;
 * - `--c` is a note's colour (set on every `.note`, on a swatch, a dot, an open note and a comment box), and `--c-fg`
 *   the ink for the badge's digits on it (black or white, at least 4.5:1). The frame of a box is `--c`; the focus
 *   ring is `--c` toned halfway toward the text colour (at least 3:1 on the box in every colour and both themes),
 *   and a badge's ring has a halo of the box colour around it, since it sits on the page;
 * - `.primary` and `.quiet` are the two kinds of button in a box: the main action (filled, right) and the dismiss
 *   (no outline, left); `kbd` is the shortcut written on it.
 */
export const OVERLAY_CSS = `
:host{all:initial!important;display:block!important;position:absolute!important;inset:0 auto auto 0!important;width:0!important;height:0!important;pointer-events:none!important;z-index:2147483000!important;color-scheme:light dark!important;--doodl-notes-bg:#ffffff;--doodl-notes-fg:#1b1b1f;--doodl-notes-line:#c9c9d1;--doodl-notes-accent:#e5484d;--doodl-notes-accent-fg:#ffffff;font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif!important}
@media (prefers-color-scheme:dark){:host(:not([data-doodl-theme="light"])){--doodl-notes-bg:#26262b;--doodl-notes-fg:#f1f1f4;--doodl-notes-line:#4a4a53}}
:host([data-doodl-theme="dark"]){--doodl-notes-bg:#26262b;--doodl-notes-fg:#f1f1f4;--doodl-notes-line:#4a4a53;color-scheme:dark!important}
:host([data-doodl-theme="light"]){color-scheme:light!important}
@media print{:host{display:none!important}}
[hidden]{display:none!important}
*{box-sizing:border-box}
button,textarea{font:inherit;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:6px}
button{padding:4px 10px;cursor:pointer;pointer-events:auto}
textarea{padding:6px;resize:vertical;width:100%}
button[aria-pressed="true"]:not(.swatch){background:var(--doodl-notes-fg);color:var(--doodl-notes-bg)}
button:focus-visible,textarea:focus-visible{outline:2px solid color-mix(in srgb,var(--c,var(--doodl-notes-accent)) 50%,var(--doodl-notes-fg));outline-offset:2px}
.badge:focus-visible{box-shadow:0 0 0 6px var(--doodl-notes-bg)}
.dock{position:fixed;right:16px;bottom:16px;z-index:3;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;max-width:calc(100vw - 32px);pointer-events:none}
.primary{background:var(--doodl-notes-fg);color:var(--doodl-notes-bg);border-color:var(--doodl-notes-fg)}
.quiet{background:transparent;border-color:transparent}
.quiet:hover{background:rgba(128,128,128,.2)}
.danger{color:var(--doodl-notes-accent)}
kbd{margin-left:6px;font:11px/1 system-ui,sans-serif;opacity:.7}
.toast,.bar,.comment,.import,.card,.list{position:fixed;z-index:3;padding:8px;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.25);pointer-events:auto}
.comment,.card{border-color:var(--c)}
.toast,.import,.list{max-width:min(340px,calc(100vw - 32px))}
.toast{right:16px;bottom:56px;padding:8px 12px;cursor:pointer;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.draw{position:fixed;left:0;top:0;z-index:1;cursor:crosshair;pointer-events:auto}
.bar{top:12px;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:calc(100vw - 24px);padding:6px}
.status{padding:0 6px;color:var(--doodl-notes-accent)}
.notes{position:absolute;left:0;top:0;width:0;height:0;overflow-x:clip;overflow-y:visible;pointer-events:none}
.note{position:absolute;pointer-events:none}
.fix{position:fixed}
.note canvas{display:block}
.badge,.tag{position:absolute;left:-9px;top:-9px;height:18px;border-radius:9px;font:600 11px/16px system-ui,sans-serif;text-align:center;border:1px solid var(--c)}
.badge{width:18px;padding:0;background:var(--c);color:var(--c-fg);pointer-events:auto}
.tag{left:14px;padding:0 7px;border-color:var(--doodl-notes-line);background:var(--doodl-notes-bg);color:var(--doodl-notes-fg);white-space:nowrap}
.lost .badge{background:var(--doodl-notes-bg);color:var(--doodl-notes-fg);border-style:dashed}
.comment,.import,.card,.card form{display:flex;flex-direction:column;gap:8px}
.card{max-width:calc(100vw - 16px)}
.text{display:block;width:100%;margin:0;padding:6px;border:1px solid transparent;border-radius:6px;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;max-height:40vh;overflow:auto;background:transparent}
button.text{cursor:text}
button.text:hover{background:rgba(128,128,128,.15)}
.inline{position:relative}
.inline textarea{padding-bottom:30px;resize:none;overflow:hidden}
.inline button{position:absolute;right:6px;bottom:6px;padding:2px 8px;font-size:12px}
.head{display:flex;gap:6px;align-items:center;font-weight:600}
.muted{opacity:.75}
.head .muted{margin-left:auto;font-weight:400}
.dot{flex:none;width:10px;height:10px;border-radius:50%;background:var(--c)}
.actions{display:flex;gap:6px;justify-content:flex-end}
.actions .danger{margin-right:auto}
.swatches{display:flex;gap:6px;align-items:center}
.swatch{width:18px;height:18px;padding:0;border-radius:50%;border:2px solid var(--doodl-notes-bg);background:var(--c)}
.swatch[aria-pressed="true"]{box-shadow:0 0 0 2px var(--doodl-notes-fg)}
.import{right:16px;bottom:56px;width:100%}
.list{right:16px;bottom:56px;width:340px;max-height:50vh;overflow:auto;padding:4px;display:flex;flex-direction:column;gap:2px}
.list button{display:flex;gap:8px;align-items:center;width:100%;text-align:left}
.list .snip{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.list p{margin:0;padding:4px 10px}
`;
