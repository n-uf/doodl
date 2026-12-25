/**
 * The style sheet of the idle loader's button, inside its shadow root. It is where the overlay's bar will be and looks like a
 * part of it: `:host` and the tokens are those of `overlay.css` (a test compares them), as a page may set the tokens on the
 * element.
 *
 * - `.corner` is at the bar's corner, `--dx` and `--dy` from its edges, and never outside the window; `.mid` is a side start.
 *   It has the size of the button and no more: the message (`.problem`) hangs from it, so nothing moves when one comes.
 * - While the notes load the button keeps its size and place, and its icon pulses (not with reduced motion).
 */
export const LAZY_CSS = `
:host{all:initial!important;display:block!important;position:absolute!important;inset:0 auto auto 0!important;width:0!important;height:0!important;pointer-events:none!important;z-index:2147483000!important;direction:ltr!important;color-scheme:light!important;font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif!important;
--doodl-notes-bg:#fff;--doodl-notes-fg:#1b1d21;--doodl-notes-line:#e3e5e8;--doodl-notes-accent:#2f5bea;--doodl-notes-accent-fg:#fff;--doodl-notes-sh:0 6px 24px rgba(0,0,0,.14)}
:host([data-doodl-theme="dark"]){--doodl-notes-bg:#1e2024;--doodl-notes-fg:#ecedef;--doodl-notes-line:#34373d;--doodl-notes-accent:#5b7fff;--doodl-notes-accent-fg:#000;color-scheme:dark!important}
@media print{:host{display:none!important}}
[hidden],.problem:empty{display:none!important}
*{box-sizing:border-box}
.corner{position:fixed;--x:min(var(--dx),calc(100vw - 112px));--y:min(var(--dy),calc(100vh - 52px))}
.left{left:var(--x)}
.right{right:var(--x)}
.top{top:max(var(--y),calc(env(safe-area-inset-top,0px) + 8px))}
.bottom{bottom:max(var(--y),calc(env(safe-area-inset-bottom,0px) + 8px))}
.mid{top:calc(50% - 22px);bottom:auto}
.pill,.problem{display:flex;align-items:center;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:12px;box-shadow:var(--doodl-notes-sh);pointer-events:auto}
button{font:inherit;font-weight:600;white-space:nowrap;cursor:pointer}
.pill{gap:6px;height:44px;margin:0;padding:0 14px 0 10px}
.pill:hover{background:color-mix(in srgb,var(--doodl-notes-bg) 92%,var(--doodl-notes-fg))}
.pill[aria-busy]{cursor:progress}
button:focus-visible{outline:2px solid color-mix(in srgb,var(--doodl-notes-accent) 50%,var(--doodl-notes-fg));outline-offset:2px}
.problem{position:absolute;gap:12px;width:max-content;max-width:min(340px,calc(100vw - 32px));padding:8px 8px 8px 12px}
.bottom .problem{bottom:calc(100% + 8px)}
.top .problem{top:calc(100% + 8px)}
.left .problem{left:0}
.right .problem{right:0}
.problem button{height:32px;padding:0 10px;border:0;border-radius:8px;color:var(--doodl-notes-accent-fg);background:var(--doodl-notes-accent)}
@media (prefers-reduced-motion:no-preference){
.pill,.problem{animation:in .16s ease-out}
.pill{transition:background .15s}
.pill[aria-busy] svg{animation:wait .9s ease-in-out infinite alternate}
}
@keyframes in{from{opacity:0;transform:translateY(6px)}}
@keyframes wait{to{opacity:.3}}
`;
