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
 * - `.badge` numbers a note, `.tag` says "page changed here" or "drawn at 1440 px",
 *   `.note.lost` is a note whose anchor was not found (drawn dashed);
 * - `.comment`, `.import` and `.missing` are the comment field, the import panel
 *   and the list of notes that are not shown.
 */
export const OVERLAY_CSS = `
:host{all:initial!important;display:block!important;position:absolute!important;inset:0 auto auto 0!important;width:0!important;height:0!important;pointer-events:none!important;z-index:2147483000!important;color-scheme:light dark!important;--doodl-notes-bg:#ffffff;--doodl-notes-fg:#1b1b1f;--doodl-notes-line:#c9c9d1;--doodl-notes-accent:#e5484d;--doodl-notes-accent-fg:#ffffff;font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif!important}
@media (prefers-color-scheme:dark){:host(:not([data-doodl-theme="light"])){--doodl-notes-bg:#26262b;--doodl-notes-fg:#f1f1f4;--doodl-notes-line:#4a4a53}}
:host([data-doodl-theme="dark"]){--doodl-notes-bg:#26262b;--doodl-notes-fg:#f1f1f4;--doodl-notes-line:#4a4a53;color-scheme:dark!important}
:host([data-doodl-theme="light"]){color-scheme:light!important}
@media print{:host{display:none!important}}
[hidden]{display:none!important}
*{box-sizing:border-box}
button{font:inherit;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:6px;padding:4px 10px;cursor:pointer;pointer-events:auto}
button:hover{border-color:var(--doodl-notes-fg)}
button[aria-pressed="true"]{background:var(--doodl-notes-fg);color:var(--doodl-notes-bg)}
button:focus-visible,textarea:focus-visible{outline:2px solid var(--doodl-notes-accent);outline-offset:2px}
.dock{position:fixed;right:16px;bottom:16px;z-index:3;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;max-width:calc(100vw - 32px);pointer-events:none}
.dock button{box-shadow:0 1px 4px rgba(0,0,0,.25)}
.toast,.bar,.comment,.import,.missing{position:fixed;z-index:3;padding:8px;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,.25);pointer-events:auto}
.toast{right:16px;bottom:56px;max-width:min(360px,calc(100vw - 32px));padding:8px 12px;cursor:pointer}
.draw{position:fixed;left:0;top:0;z-index:1;cursor:crosshair;touch-action:none;pointer-events:auto}
.bar{top:12px;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:calc(100vw - 24px);padding:6px}
.status{min-height:1.4em;padding:0 6px;color:var(--doodl-notes-accent)}
.notes{position:absolute;left:0;top:0;width:0;height:0;overflow-x:clip;overflow-y:visible;pointer-events:none}
.note{position:absolute;pointer-events:none}
.note canvas{display:block}
.badge,.tag{position:absolute;left:-9px;top:-9px;height:18px;border-radius:9px;font:600 11px/16px system-ui,sans-serif;text-align:center;border:1px solid var(--doodl-notes-accent)}
.badge{width:18px;background:var(--doodl-notes-accent);color:var(--doodl-notes-accent-fg);cursor:help;pointer-events:auto}
.tag{left:14px;padding:0 7px;border-color:var(--doodl-notes-line);background:var(--doodl-notes-bg);color:var(--doodl-notes-fg);white-space:nowrap}
.lost .badge{background:var(--doodl-notes-bg);color:var(--doodl-notes-accent);border-style:dashed}
.comment,.import{display:flex;flex-direction:column;gap:8px}
.comment textarea,.import textarea{font:inherit;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:6px;padding:6px;resize:vertical;width:100%}
.actions{display:flex;gap:6px;justify-content:flex-end}
.import{right:16px;bottom:56px;width:min(320px,calc(100vw - 32px))}
.missing{left:16px;bottom:16px;max-width:min(320px,calc(100vw - 32px));max-height:40vh;overflow:auto}
.missing ul{margin:6px 0 0;padding:0;list-style:none}
.missing li{max-height:2.8em;overflow:hidden;overflow-wrap:anywhere}
@media (prefers-reduced-motion:no-preference){button{transition:border-color 120ms}}
`;
