/** The styles of the cards and the list, on the overlay's own colours (so light and dark come with them). Every class begins with `live-`. */
export const LIVE_CSS = `
.live{display:flex;flex-direction:column;gap:12px;margin:0}
.live p{margin:0}
.live-lead{font-size:14px;line-height:1.45}
.live-fine{font-size:12px;line-height:1.45;color:var(--doodl-notes-quiet)}
.live-field{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:var(--doodl-notes-quiet)}
.live input{font:inherit;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:8px;outline:0;pointer-events:auto;user-select:text}
.live-field input{height:36px;padding:0 10px;font-size:14px;font-weight:400}
.live input:focus-visible{border-color:var(--doodl-notes-accent);box-shadow:0 0 0 1px var(--doodl-notes-accent)}
.live-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}
.live-actions button{height:36px;padding:0 14px}
.live-actions .quiet{margin-left:-6px;padding:0 10px}
.live-people{display:flex;flex-direction:column;gap:2px;margin:0 -6px;padding:0;list-style:none;max-height:40vh;overflow:auto}
.live-people li{display:flex;align-items:center}
.live-people .live-remove{flex:none;height:28px;padding:0 8px;font-size:12px;color:var(--doodl-notes-quiet)}
.live-people .live-remove:hover{color:var(--doodl-notes-fg)}
.live-person{display:flex;align-items:center;gap:10px;flex:1;min-width:0;min-height:36px;padding:4px 6px;border:0;border-radius:8px;background:transparent;text-align:left;cursor:default}
button.live-person{cursor:pointer}
button.live-person:hover{background:rgba(128,128,128,.14)}
.live-person .disc{width:26px;height:26px;font-size:11px}
.live-person.live-off{opacity:.55}
.live-name{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:500}
.live-person input.live-name{height:28px;margin:0 0 0 -7px;padding:0 6px;border-color:transparent;background:transparent}
.live-person input.live-name:hover{border-color:var(--doodl-notes-line)}
.live-note{flex:none;font-size:12px;color:var(--doodl-notes-quiet)}
`;

/** The others' pointers. `--c` is the person's colour; `rest`: they have not moved for a while; `glide`: from the last place to the next. */
export const POINTER_CSS = `
.live-pointer{position:absolute;left:0;top:0;will-change:transform}
.live-pointer svg{display:block;width:24px;height:24px;margin:-2.5px 0 0 -2.5px;fill:var(--c);stroke:#fff;stroke-width:1.5;stroke-linejoin:round;filter:drop-shadow(0 1px 2px rgba(0,0,0,.3));overflow:visible}
.live-pointer span{position:absolute;left:16px;top:18px;max-width:160px;padding:3px 8px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;border-radius:4px 10px 10px 10px;background:var(--c);color:#fff;font:600 12px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.2)}
.live-pointer i{position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:50%;border:2px solid var(--c);opacity:0}
.live-pointer.rest span{opacity:0}
.live-pointer.rest svg{opacity:.6}
@media (prefers-reduced-motion:no-preference){.live-pointer.glide{transition:transform .08s linear}.live-pointer span,.live-pointer svg{transition:opacity .3s}.live-pointer i{animation:live-press .5s ease-out}}
@keyframes live-press{from{opacity:.9;transform:scale(.3)}to{opacity:0;transform:scale(1.3)}}
`;
