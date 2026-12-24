/** The styles of the cards and the list, on the overlay's own colours (so light and dark come with them). Every class begins with `live-`. (`live-says`: 300 px are the card's title and buttons, and the dock with its first hint.) */
export const LIVE_CSS = `
.live{display:flex;flex-direction:column;gap:12px;margin:0}
.live p{margin:0}
.live-says{display:flex;flex-direction:column;gap:12px;max-height:max(120px,calc(100vh - 300px));margin:0 -12px;padding:0 12px 1px;overflow:auto;overscroll-behavior:contain}
.live-says>*{flex:none}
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
.live-follow{flex-direction:row;align-items:center;justify-content:space-between}
.live-follow .live-fine{flex:1;min-width:0;height:52px;display:flex;align-items:center;overflow:hidden}
.live-follow button{flex:none;height:36px;padding:0 14px}
@media (prefers-reduced-motion:no-preference){.live-follow{animation:live-in .16s ease-out}.live-person{transition:opacity .16s,background-color .12s}}
@keyframes live-in{from{opacity:0}}
`;

/** Someone works on what is not to be seen here: a line at the top of the window, with their colour (`--c`). It fades in and out (`gone`). */
export const CUE_CSS = `
.live-cues{position:absolute;left:0;right:0;top:12px;display:flex;flex-direction:column;align-items:center;gap:6px;padding:0 12px}
.live-cue{box-sizing:border-box;max-width:min(520px,100%);margin:0;padding:7px 12px;border:1px solid var(--doodl-notes-line);border-left:4px solid var(--c);border-radius:8px;background:var(--doodl-notes-bg);color:var(--doodl-notes-fg);box-shadow:var(--doodl-notes-sh);font:12px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
.live-cue b{margin-right:8px;font-weight:600}
.live-cue span{overflow-wrap:anywhere;color:var(--doodl-notes-quiet)}
.live-cue.gone{opacity:0}
@media (prefers-reduced-motion:no-preference){.live-cue{animation:live-cue .16s ease-out;transition:opacity .16s}}
@keyframes live-cue{from{opacity:0;transform:translateY(-6px)}}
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
