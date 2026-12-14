/**
 * The overlay's own CSS, inside its shadow root: page styles cannot reach it
 * and it cannot reach the page. Light is the base; the host's `data-doodl-theme="dark"` (set by overlay.ts to what is in
 * effect: the person's choice, else the site's `theme`, else the system's `prefers-color-scheme`, which it also watches)
 * puts the dark tokens, written once, and the dark `color-scheme` (scrollbars, the textarea) over them.
 *
 * Written compactly on purpose (the string is shipped as it is, comments and
 * spaces included), so the notes live here:
 * - the tokens (the council's design, section 2): surfaces `--doodl-notes-bg`, `-fg`, `-line`, the quiet text `-quiet`,
 *   the accent of the primary button `-accent` with its ink `-accent-fg` (white on the light blue; black on the dark
 *   one, which is too light for white at 4.5:1) and the tint of a pressed tool `-tint`, `-danger` for text that
 *   deletes, `-warn` for the amber "not found" dot, and the shadow `-sh`;
 * - `:host`: the host is an element the page's own CSS can match
 *   (doodl-notes:not(:defined), a universal selector, a reset), so it is reset with
 *   `all: initial !important` and what it needs is set !important: for !important
 *   declarations the shadow tree wins over the page, even over a page's own
 *   !important one. (`all` leaves custom properties alone; the colours and the
 *   font are set !important too, or the reset would win over them.);
 * - the `@media print` rule comes after the display rule, so it wins at equal weight;
 * - `.dock` is the bar, by default at the bottom right (a `.grip`, then `.group`s of square icon buttons: `.launcher`,
 *   `.notes-list` with its `.count` and `.warn` dot, `.share`, `.handoff`, `.more`, and in the `.addons` group at the end the add-ons' buttons and `.copy`; while
 *   adding the `.tool`s, the `.swatch`es and `.done`); `.grip` is the handle of the dock and of each box, `.head` a box's header,
 *   `.tip` the line above it and `.hint` the first-contact bubble; `.menu` is its menu. Those, the list, the import panel and the toast are in `.stack`, one column 8 px above the dock (the toast on top), so none covers another; `--doodl-notes-ring` is the 1 px ring of a colour dot (it brings the yellow to 3:1 on the light dock);
 * - `.notes`: the layer sets the width to the page's own scroll width, so notes
 *   never add a horizontal scrollbar. The height stays 0 and is never clipped:
 *   notes add no scroll height of their own, and nothing can go stale when the
 *   page gets shorter;
 * - `.fix` is a note of the `fixed` placement mode (viewport px, outside the page's flow);
 * - `.badge` numbers a note, `.tag` says "page changed here" or "drawn at 1440 px",
 *   `.note.lost` is a note whose anchor was not found (drawn dashed); `.notes.adding` is the layer while notes are added
 *   (the pins are above the draw canvas, so a press on a pin is the pin's, with any tool: it is dragged, or a click opens
 *   the note's box with Select), and `.notes.select` while Select is on: the layer is above the draw canvas, and the pins
 *   sit a little way out from the mark's corner, clear of its top-left handle (unless the pin has an offset of its own:
 *   `.placed`). `.notes.hand` / `.note.hand` is an opened note at rest, whose mark is in hand (frame and handles on the
 *   draw canvas): its pin is above the canvas and sits out the same way. A shared note's pin (no `data-movable`) takes no
 *   press while notes are added with a drawing tool (or Select): the drawing goes on under it; with Highlight (`.highlight`)
 *   it still opens its note. Hovering or focusing a pin strengthens its mark's outline;
 * - `.label` is a note's text (the dock's `.show-text` switch): frameless, in the note's colour, 16 px sans-serif like doodl's
 *   text, wrapped at 220 px (the layer sets the font size and the width for the person's size). It sits above the
 *   draw canvas and takes presses on its own box only (the person's own, `data-own`; a shared one takes none). `.selected`
 *   adds `.frame` (dashed bounds) and four `.handle`s (9 px white squares with a blue border, at the corners), and
 *   `.label-edit` is the borderless field of the edit in place (it inherits the text's halo: `text-shadow` of
 *   `--halo`, the page's background behind the mark, set per text; until it is set, the overlay's own background);
 * - `.toast` is the status line: its text (`.msg`, the live region), a button when there is one (`.act`) and a small `.x`
 *   to close it; it slides in only when the person has not asked for reduced motion (see toast.ts for how long it stays);
 * - in the `.list`, a `.row` is the note's button (`.pick`) and its `.trash` button, which shows on hover and focus (always
 *   where there is no hover); the header has "Delete all" (`.delete-all`, greyed with no note of the person's own);
 * - `.comment`, `.import`, `.card` and `.list` are the comment field, the import panel, an open note and the list
 *   of notes;
 * - `--c` is a note's colour (set on every `.note`, on a swatch, a dot, an open note and a comment box), and `--c-fg`
 *   the ink for the badge's digits on it (black or white, at least 4.5:1). The frame of a box is `--c`; the focus
 *   ring is `--c` toned halfway toward the text colour (at least 3:1 on the box in every colour and both themes),
 *   and a badge's ring has a halo of the box colour around it, since it sits on the page;
 * - `.primary` and `.quiet` are the two kinds of button in a box: the main action (filled, right) and the dismiss
 *   (no outline, left); `kbd` is the shortcut written on it.
 */
const DARK =
  "--doodl-notes-bg:#1e2024;--doodl-notes-fg:#ecedef;--doodl-notes-line:#34373d;--doodl-notes-quiet:#a0a6af;--doodl-notes-accent:#5b7fff;--doodl-notes-accent-fg:#000;--doodl-notes-tint:#26304f;--doodl-notes-ai-bg:#2a3566;--doodl-notes-ai-fg:#b8c6ff;--doodl-notes-danger:#ff6b70;--doodl-notes-warn:#f5a524;--doodl-notes-ring:rgba(255,255,255,.35)";

/**
 * A note's text halo: a `text-shadow` of `--halo` (the page's background behind the mark, set by `label-halo.ts`) at
 * twelve points on a 2 px circle, 30 degrees apart. A shadow takes no room (no width or line-height change: the box,
 * its frame and handles stay put), works the same in Chromium, Firefox and Safari, and has no spikes at a glyph's
 * sharp corners, which `-webkit-text-stroke` with `paint-order` (a miter join, and an older engine that ignores
 * `paint-order` strokes over the fill and thins the text) can have.
 */
const HALO = ["2px 0", "1.73px 1px", "1px 1.73px", "0 2px", "-1px 1.73px", "-1.73px 1px", "-2px 0", "-1.73px -1px", "-1px -1.73px", "0 -2px", "1px -1.73px", "1.73px -1px"]
  .map((offset) => `${offset} var(--halo)`)
  .join(",");

/**
 * The key tips: the key of a control, 11 px in the quiet colour, under its icon (`.key`, a caption of the button, in
 * the button's hit area; the active tool's and colour's in the accent; a colour's digit a lighter 400). The dock is
 * 56 px high on a device with a pointer (44 px, as before, on a touch-only one, which has no keys), whether the
 * shortcuts are on or not, so flipping the switch moves nothing:
 * - off (the shortcuts are off, or the person's "Show shortcut keys" is): the buttons are 36 px and centred in the bar,
 *   as always;
 * - on (`.keys`): the buttons shrink to a 30 px row at the top of the bar and the captions run below it, 4 px under
 *   each button (a colour dot's 11 px under, clear of the ring of the chosen one), with the focus ring of a button
 *   drawn tight (offset 0) so it stays clear of its caption. The captions are never inside a filled or tinted
 *   button, so nothing has to be legible on those. A long toggle key (`.long`) starts at the button's left edge
 *   and runs on under the next ones, which have no caption in the idle bar.
 * - a site with `keys: false` has no tips to make room for: its bar is 44 px high (`.no-keys`), and its upright column
 *   has nothing beside the icons; the person's own switch keeps the 56 px, so flipping it moves nothing;
 * - standing at a side edge (`.up`, see `UPRIGHT`) the captions of the adding column are beside the icons, those of the
 *   idle column under their buttons (so the column stays narrow), and the column is as wide as its letters
 *   are (dock.ts `fit` sets the group's `min-width` from the measured letters: the font and the platform's key labels
 *   differ), with no room kept for them on a touch-only device;
 * - under 600 px wide the bar is as wide as its rows need (`max-content`, and never more than the window less 32 px,
 *   even when it was moved) and wraps (an add-on's button is its icon alone, in a group that does not shrink, so the
 *   bar's own buttons keep the room); with a pointer its rows are the same with the tips on or off (30 px buttons,
 *   room for a caption under each row), so flipping the switch moves nothing;
 * - wider than that the tail of the idle bar (the add-ons' buttons and Copy for agent, `.with-addons`) goes to a second
 *   row, under the captions, only when the window has no room for it beside the rest. The adding bar has no add-ons'
 *   buttons, and no tail, so it never wraps for them.
 */
const KEY_TIPS = `.dock .key{display:none}
@media not all and (hover:none) and (pointer:coarse){
.dock{height:56px}
.dock .key{display:block;position:absolute;left:50%;top:calc(100% + 4px);transform:translateX(-50%);font:500 11px/12px system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--doodl-notes-quiet);white-space:nowrap}
.dock .key.long{left:0;transform:none}
.dock .swatch .key{top:calc(100% + 11px);font-weight:400}
.dock [aria-pressed="true"] .key{color:var(--doodl-notes-accent)}
.dock.keys{align-items:flex-start}
.dock.keys .group,.dock.keys .grip{height:30px}
.dock.keys .group button:not(.swatch){height:30px}
.dock.keys .group button:not(.swatch):focus-visible{outline-offset:0}
}
@media (max-width:600px){
.dock,.dock.keys{width:max-content;height:auto;align-items:flex-start}
.dock .group,.dock.keys .group{flex:1 1 0;min-width:0;flex-wrap:wrap;height:auto;row-gap:4px}
.dock .addons,.dock.keys .addons{flex:none}
.dock .addon svg+span,.dock .rule{display:none}
@media not all and (hover:none) and (pointer:coarse){.dock .group,.dock.keys .group{row-gap:18px;padding-bottom:16px}.dock .group button:not(.swatch){height:30px}}
}
@media (min-width:601px){
.dock.with-addons:not(.up){flex-wrap:wrap;height:auto;min-height:44px}
.dock.with-addons:not(.up) .addons{margin-left:auto}
@media not all and (hover:none) and (pointer:coarse){.dock.with-addons:not(.up,.no-keys){min-height:56px;row-gap:18px}}
}`;

/**
 * The bar standing up (`.dock.up`, set by dock.ts while the person wants it so, at a side edge, and the column fits the
 * window): one column in the same order, the buttons the same size, the dividers across, the grip across the top with
 * its dots turned.
 * - the key tips (`.key`) of the adding bar go beside the icon (to its right: the bar is as wide as an icon and a few
 *   glyphs) and not under it, which would make the column much taller; with the shortcuts off the space for them is not
 *   kept (`.keys` is on the bar only while they are on). The idle bar has one tip, the toggle key under "+", on every
 *   platform, so its column is as narrow as an icon (a key wider than that, "Alt+Shift+D", widens it); "esc"
 *   is under Done;
 * - the arrow (▾) is a button of its own and points to the middle of the page, where the menu opens (`data-side`), the
 *   count badge and the amber dot stay on the list button, and Copy for agent (the AI button) ends the column, below the
 *   add-ons' buttons;
 * - the colour dots are one column, a dot lined up with the centre of an icon above it;
 * - an add-on's button with an icon is the icon alone (its name is in the tooltip); one with only a text keeps it, and
 *   people's discs are a column, with the text under them.
 * Written after the rules of the flat bar, at the same or a higher weight, so they win over the narrow-window rules too.
 */
const UPRIGHT = `.dock.up,.dock.up.keys{flex-direction:column;align-items:stretch;width:max-content;height:auto;max-width:none}
.dock.up .group,.dock.up.keys .group{flex:none;flex-direction:column;flex-wrap:nowrap;align-items:center;gap:4px;min-width:0;height:auto;padding:0}
.dock.up .grip,.dock.up.keys .grip{width:auto;height:16px;align-self:stretch}
.dock.up .grip svg{transform:rotate(90deg)}
.dock.up .group button:not(.swatch),.dock.up.keys .group button:not(.swatch){height:36px}
.dock.up .rule{display:block;width:20px;height:1px;margin:4px 8px}
.dock.up .swatches{flex-direction:column;gap:6px;padding:4px 0}
.dock.up .done{align-self:stretch;width:auto}
.dock.up .key{left:calc(100% + 4px);top:50%;transform:translateY(-50%)}
.dock.up .swatch .key{left:calc(100% + 14px);top:50%}
.dock.up .done .key,.dock.up .launcher .key{top:calc(100% + 4px);left:50%;transform:translateX(-50%)}
@media not all and (hover:none) and (pointer:coarse){
.dock.up.keys .adding{align-items:flex-start}
.dock.up.keys .swatch{margin-left:10px}
.dock.up.keys .done,.dock.up.keys .launcher{margin-bottom:16px}
}
.dock.up .copy{flex-direction:column;gap:2px;width:36px;height:36px;padding:0}
.dock.up[data-side="left"] .handoff svg{transform:rotate(-90deg)}
.dock.up[data-side="right"] .handoff svg{transform:rotate(90deg)}
.dock.up .more svg{transform:rotate(90deg)}
.dock.up .addon{min-width:36px;padding:0 8px}
.dock.up .addon svg+span{display:none}
.dock.up .addons button.addon.people{flex-direction:column;height:auto;padding:7px 4px}
.dock.up .discs{flex-direction:column}
.dock.up .discs .disc+.disc{margin:-4px 0 0}
@media (min-width:601px){.dock.no-keys{height:44px}}
.dock.no-keys .group,.dock.no-keys.keys .group{row-gap:4px;padding-bottom:0}
.dock.no-keys .group button:not(.swatch){height:36px}
.dock.up.no-keys{height:auto}`;

/**
 * The dock minimized (`.dock.min`, set by dock.ts while the person folded it and it is idle): the bar is a strip, 12 px
 * wide and as high as the idle bar, flush against the window's side edge (dock.ts puts it there, by the corner the bar is
 * in; the viewport's edge is inside the page's own scrollbar, so that stays reachable), rounded on its inner side, in the
 * bar's colours and shadow. Every part of the bar is hidden but one button (`.strip`), which fills it and draws a short
 * quiet line, darker on hover. It has no animation of its own. Written after the rules above, at the same weight, so it
 * wins over the narrow-window and key-tip rules.
 */
const MINI = `.dock.min{width:12px;height:44px;min-height:0;padding:0;gap:0;overflow:hidden;cursor:default;border-right-width:0;border-radius:12px 0 0 12px}
.dock.min[data-side="left"]{border-left-width:0;border-right-width:1px;border-radius:0 12px 12px 0}
.dock.min>:not(.strip){display:none}
@media not all and (hover:none) and (pointer:coarse){.dock.min{height:56px}}
.dock .strip{display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:0;border-radius:inherit;background:transparent}
.dock .strip::after{content:"";width:3px;height:22px;border-radius:2px;background:var(--doodl-notes-quiet)}
.dock .strip:hover{background:rgba(128,128,128,.2)}
.dock .strip:hover::after{background:var(--doodl-notes-fg)}
.dock .strip:focus-visible{outline-offset:-3px}`;

export const OVERLAY_CSS = `
:host{all:initial!important;display:block!important;position:absolute!important;inset:0 auto auto 0!important;width:0!important;height:0!important;pointer-events:none!important;z-index:2147483000!important;direction:ltr!important;color-scheme:light!important;--doodl-notes-bg:#fff;--doodl-notes-fg:#1b1d21;--doodl-notes-line:#e3e5e8;--doodl-notes-quiet:#5f6670;--doodl-notes-accent:#2f5bea;--doodl-notes-accent-fg:#fff;--doodl-notes-tint:#e8edfd;--doodl-notes-ai-bg:#e8edfd;--doodl-notes-ai-fg:#2f5bea;--doodl-notes-danger:#c5282d;--doodl-notes-warn:#d97706;--doodl-notes-ring:rgba(0,0,0,.35);--doodl-notes-sh:0 6px 24px rgba(0,0,0,.14);font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif!important}
:host([data-doodl-theme="dark"]){${DARK};color-scheme:dark!important}
@media print{:host{display:none!important}}
[hidden]{display:none!important}
*{box-sizing:border-box}
button,textarea{font:inherit;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:8px}
button{padding:4px 10px;cursor:pointer;pointer-events:auto}
textarea{padding:6px;resize:vertical;width:100%}
textarea::placeholder{color:var(--doodl-notes-quiet);opacity:1}button:focus-visible,textarea:focus-visible{outline:2px solid color-mix(in srgb,var(--c,var(--doodl-notes-accent)) 50%,var(--doodl-notes-fg));outline-offset:2px}
.badge:focus-visible{box-shadow:0 0 0 6px var(--doodl-notes-bg)}
.primary{background:var(--doodl-notes-accent);color:var(--doodl-notes-accent-fg);border-color:var(--doodl-notes-accent);font-weight:600}
.quiet{background:transparent;border-color:transparent}
.quiet:hover{background:rgba(128,128,128,.2)}
.danger{color:var(--doodl-notes-danger)}
kbd{margin-left:6px;font:11px/1 system-ui,sans-serif;opacity:.7}
.toast,.bar,.comment,.import,.card,.list,.menu,.hint,.tip,.dock{position:fixed;z-index:3;padding:8px;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:12px;box-shadow:var(--doodl-notes-sh);pointer-events:auto}
.comment,.card{border-color:var(--c)}
.toast,.import,.list,.menu,.hint{max-width:min(340px,calc(100vw - 32px))}
.stack{position:fixed;right:16px;bottom:68px;z-index:3;display:flex;flex-direction:column-reverse;align-items:flex-end;gap:8px;pointer-events:none}
.stack>*{position:static}
.dock,.stack{direction:ltr}
.stack>.import{width:340px}
.stack>.toast{order:1}
.toast{padding:8px 8px 8px 12px;cursor:pointer;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.toast .x{display:inline-flex;align-items:center;justify-content:center;flex:none;width:22px;height:22px;margin-left:auto;padding:0;border:0;background:transparent}
.toast .x:hover{background:rgba(128,128,128,.2)}
@media (prefers-reduced-motion:no-preference){.toast{animation:toast-in .16s ease-out}}
@keyframes toast-in{from{opacity:0;transform:translateY(6px)}}
.draw{position:fixed;left:0;top:0;z-index:1;cursor:crosshair;pointer-events:auto}
.bar{top:12px;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:calc(100vw - 24px);padding:6px}
.status{padding:0 6px;color:var(--doodl-notes-danger)}
.dock{right:16px;bottom:16px;display:flex;align-items:center;gap:4px;height:44px;padding:4px;max-width:calc(100vw - 32px)}
.group{display:flex;align-items:center;gap:4px}
.dock{cursor:grab;touch-action:none;user-select:none}
.grip{flex:none;display:inline-flex;align-items:center;justify-content:center;width:14px;height:28px;border-radius:6px;color:var(--doodl-notes-quiet);cursor:grab;touch-action:none;user-select:none}
.grip:hover{color:var(--doodl-notes-fg)}
.grip:focus-visible{outline:2px solid var(--doodl-notes-accent);outline-offset:0}
.dock .grip{height:36px;width:16px}
.dragging,.dragging *{cursor:grabbing!important}
.dock button,.menu button,.hint button{border:0;border-radius:8px;font-weight:600}
.dock button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 10px;white-space:nowrap}
.dock .quiet{color:var(--doodl-notes-fg)}
.dock .launcher,.dock .notes-list,.dock .show-text,.dock .share,.dock .handoff,.dock .more{width:36px;padding:0}
.dock .show-text[aria-pressed="true"]{background:var(--doodl-notes-tint);color:var(--doodl-notes-accent)}
.dock .copy{height:34px;gap:4px;padding:0 8px;background:var(--doodl-notes-ai-bg);color:var(--doodl-notes-ai-fg);font:500 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif}
.dock .copy:hover{background:color-mix(in srgb,var(--doodl-notes-ai-bg) 85%,var(--doodl-notes-ai-fg))}
.count{position:absolute;right:1px;bottom:1px;min-width:15px;height:15px;padding:0 3px;border-radius:8px;background:var(--doodl-notes-fg);color:var(--doodl-notes-bg);font:700 10px/15px system-ui,sans-serif;text-align:center}
.warn{position:absolute;top:5px;right:5px;width:6px;height:6px;border-radius:50%;background:var(--doodl-notes-warn);box-shadow:0 0 0 2px var(--doodl-notes-bg)}
.dock .tool{width:36px;padding:0;background:transparent;color:var(--doodl-notes-fg)}
.dock .tool:hover{background:rgba(128,128,128,.16)}
.dock .tool[aria-pressed="true"]{background:var(--doodl-notes-tint);color:var(--doodl-notes-accent)}
.dock :disabled,.dock [aria-disabled="true"]{opacity:.5;cursor:default}
.dock .undo,.dock .redo{width:36px;padding:0}
.dock [aria-disabled="true"]:hover{background:transparent}
.dock .addon{padding:0 10px 0 8px;font:600 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif}
.dock .addon.bare{width:36px;padding:0}
.dock .addon.on{background:var(--doodl-notes-tint);color:var(--doodl-notes-accent)}
.discs{display:flex}
.disc{flex:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;color:#fff;box-shadow:0 0 0 2px var(--doodl-notes-bg);font:600 10px/1 system-ui,-apple-system,"Segoe UI",sans-serif;font-style:normal}
.discs .disc+.disc{margin-left:-2px}
.panel{width:min(320px,calc(100vw - 32px));padding:12px;display:flex;flex-direction:column;gap:10px;pointer-events:auto;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:12px;box-shadow:var(--doodl-notes-sh)}
.panel .close-panel{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;margin:-4px -4px -4px auto;padding:0}
.over{position:fixed;inset:0;z-index:2;overflow:hidden;pointer-events:none}
.rule{flex:none;width:1px;height:20px;margin:0 4px;background:var(--doodl-notes-line)}
.dock .swatches{gap:10px;padding:0 4px}
.dock .swatch{width:16px;height:16px;padding:0;border:0;border-radius:50%;box-shadow:inset 0 0 0 1px var(--doodl-notes-ring)}
.dock .swatch[aria-pressed="true"]{box-shadow:inset 0 0 0 1px var(--doodl-notes-ring),0 0 0 2px var(--doodl-notes-bg),0 0 0 4px var(--doodl-notes-fg)}
${KEY_TIPS}
${UPRIGHT}
${MINI}
.tip{max-width:min(520px,calc(100vw - 32px));padding:4px 10px;font-size:12px;color:var(--doodl-notes-quiet);border-radius:8px;pointer-events:none}
.hint{width:300px;display:flex;flex-direction:column;align-items:flex-start;gap:10px;padding:12px}
.hint button{padding:6px 12px}
.menu{width:240px;padding:4px;display:flex;flex-direction:column;max-height:calc(100vh - 16px);overflow:auto;overscroll-behavior:contain}
.menu>*{flex:none}
.menu .item{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;width:100%;min-height:36px;padding:6px 10px;text-align:left;font-weight:400}
.menu .item .muted{flex-basis:100%;padding-left:28px;font-size:12px}
.menu .sep{margin-top:5px;border-top:1px solid var(--doodl-notes-line);border-radius:0 0 8px 8px}
.menu [aria-disabled="true"]{opacity:.6;cursor:default}
.menu [aria-checked]::after{content:"Off";margin-left:auto;font-size:12px;color:var(--doodl-notes-quiet)}
.menu [aria-checked="true"]::after{content:"On";font-weight:600;color:var(--doodl-notes-accent)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.notes{position:absolute;left:0;top:0;width:0;height:0;overflow-x:clip;overflow-y:visible;pointer-events:none}
.note{position:absolute;pointer-events:none}
.fix{position:fixed;z-index:1}
.notes.adding .fix,.notes.hand .fix{z-index:2}
.note canvas{display:block}
.note.bare canvas{visibility:hidden}
.label{--halo:var(--doodl-notes-bg);position:absolute;z-index:2;width:max-content;max-width:220px;margin:0;color:var(--c);text-shadow:${HALO};font:16px/1.25 sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;text-align:start;user-select:none;pointer-events:none}
.notes:not(.adding) .label{z-index:0}
.notes.select .label{z-index:1}
.label[data-own]{pointer-events:auto;cursor:grab}
.label[data-own]:focus-visible{outline:2px solid color-mix(in srgb,var(--c) 50%,var(--doodl-notes-fg));outline-offset:2px}
.label .frame{position:absolute;inset:-1px;border:1px dashed #3b82f6;pointer-events:none}
.label .handle{position:absolute;box-sizing:border-box;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;background:#fff;border:1px solid #3b82f6}
.label .handle::before{content:"";position:absolute;inset:-5px}
.handle[data-corner="nw"]{left:0;top:0;cursor:nwse-resize}
.handle[data-corner="ne"]{left:100%;top:0;cursor:nesw-resize}
.handle[data-corner="se"]{left:100%;top:100%;cursor:nwse-resize}
.handle[data-corner="sw"]{left:0;top:100%;cursor:nesw-resize}
.label.editing .handle{display:none}
.label .label-edit{display:block;width:100%;height:auto;margin:0;padding:0;border:0;border-radius:0;outline:0;background:transparent;color:inherit;font:inherit;text-shadow:inherit;resize:none;overflow:hidden;user-select:text;cursor:text;pointer-events:auto}
.badge,.tag{position:absolute;z-index:1;left:-9px;top:-9px;height:18px;border-radius:9px;font:600 11px/16px system-ui,sans-serif;text-align:center;border:1px solid var(--c)}
.badge{width:18px;padding:0;background:var(--c);color:var(--c-fg);pointer-events:auto;touch-action:none}
.badge[data-movable]{cursor:grab}
.notes.select{z-index:2}
.notes.adding .badge,.notes.adding .tag,.notes.hand .badge,.notes.hand .tag{z-index:2}
.notes.select .badge:not(.placed),.note.hand .badge:not(.placed){margin:-12px 0 0 -12px}
.notes.adding:not(.highlight) .badge:not([data-movable]){pointer-events:none}
.note:has(.badge:hover) canvas,.note:has(.badge:focus-visible) canvas{filter:drop-shadow(0 0 1px var(--c)) drop-shadow(0 0 1px var(--c))}
.tag{left:14px;padding:0 7px;border-color:var(--doodl-notes-line);background:var(--doodl-notes-bg);color:var(--doodl-notes-fg);white-space:nowrap}
.lost .badge{background:var(--doodl-notes-bg);color:var(--doodl-notes-fg);border-style:dashed}
.comment,.import,.card,.card form{display:flex;flex-direction:column;gap:8px}
.card{max-width:calc(100vw - 16px)}
.text{display:block;width:100%;margin:0;padding:6px;border:1px solid transparent;border-radius:6px;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;max-height:40vh;overflow:auto;background:transparent}
button.text{cursor:text}
button.text:hover{background:rgba(128,128,128,.15)}
.card textarea{resize:none;overflow:hidden}
.head{display:flex;gap:6px;align-items:center;font-weight:600;cursor:grab;touch-action:none;user-select:none}
.head .grip{width:10px;height:20px}
.list .head{position:sticky;top:0;z-index:1;flex:none;padding:6px 10px;background:var(--doodl-notes-bg)}
.list .head .close-list{flex:none;justify-content:center;width:26px;height:26px;padding:0;margin-right:-6px;cursor:pointer}
.muted{opacity:.75}
.head .name{flex:none;white-space:nowrap}
.head .muted{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;font-weight:400}
.head .head-action{flex:none;margin-left:auto;min-height:28px;padding:4px 10px;font-weight:400;cursor:pointer}
.dot{flex:none;width:10px;height:10px;border-radius:50%;background:var(--c)}
.actions{display:flex;gap:6px;justify-content:flex-end}
.swatches{display:flex;gap:6px;align-items:center}
.swatch{width:18px;height:18px;padding:0;border-radius:50%;border:2px solid var(--doodl-notes-bg);background:var(--c)}
.swatch[aria-pressed="true"]{box-shadow:0 0 0 2px var(--doodl-notes-fg)}
.comment .swatches,.card .swatches{container-type:inline-size}
.comment .swatch,.card .swatch{flex:none}
.esc-tip{margin-left:auto;padding-left:8px;flex:0 1 auto;min-width:0;overflow:hidden;white-space:nowrap;font-size:11px;line-height:1.2;color:var(--doodl-notes-quiet);user-select:none;pointer-events:none}
.esc-tip[hidden]{display:none}
@container (max-width:230px){.esc-tip{display:none}}
@media (hover:none) and (pointer:coarse){.esc-tip{display:none}}
.import{width:100%}
.list{width:340px;max-height:50vh;overflow:auto;padding:4px;display:flex;flex-direction:column;gap:2px}
.list button{display:flex;gap:8px;align-items:center;width:100%;text-align:left}
.list .row{display:flex;align-items:center;gap:2px}
.list .pick{flex:1;min-width:0;width:auto}
.list .trash{flex:none;justify-content:center;width:28px;height:28px;padding:0;color:var(--doodl-notes-quiet);opacity:0}
.list .row:hover .trash,.list .row:focus-within .trash,.list .trash:focus-visible{opacity:1}
.list .trash:hover{color:var(--doodl-notes-danger)}
@media (hover:none){.list .trash{opacity:1}}
.list .head .delete-all{flex:none;width:auto;padding:2px 8px;font-size:12px;font-weight:400}
.list :disabled{opacity:.5;cursor:default}
.list .snip{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.list p{margin:0;padding:4px 10px}
`;
