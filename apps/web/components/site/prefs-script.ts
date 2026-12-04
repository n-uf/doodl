/**
 * Applies the saved theme and colour space to the `.dl.ds` root that contains this script, before the first paint
 * (same key and shape as use-studio.ts `PREFS_KEY`, same trick as `PREFS_SCRIPT` in components/studio.tsx), so a
 * dark-theme visitor never sees a light frame. Render it as the FIRST child of the root.
 */
export const SITE_PREFS_SCRIPT = `(function(){try{var s=document.currentScript.parentElement,p=JSON.parse(localStorage.getItem("doodl-studio-prefs")||"{}");if(p.theme==="dark"||p.theme==="light")s.setAttribute("data-theme",p.theme);if(p.space==="dusk"||p.space==="ocean"||p.space==="sage")s.setAttribute("data-space",p.space)}catch(e){}})()`;
