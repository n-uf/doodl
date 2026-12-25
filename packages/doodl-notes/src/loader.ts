/** What `doodl-notes.loader.js` does with its own script tag (the entry is `doodl-notes-loader.ts`). */

import { attrs, el } from "./dom";
import { HANDOFF, MANUAL } from "./handoff";
import { createLazy } from "./lazy-core";
import type { LazyRuntime, Mount } from "./lazy-core";
import type { NotesOverlay } from "./overlay-state";
import { runtimeScript } from "./runtime-url";
import type { RuntimeRequest } from "./runtime-url";
import { optionsOfTag } from "./tag-options";

/** Gets `doodl-notes.js` with a script tag, or with a `<link rel="preload">` ahead of it: no `eval`, no `blob:`, and the page's nonce on it. */
function scriptRuntime(request: RuntimeRequest, nonce: string | undefined): LazyRuntime {
  let tag: HTMLScriptElement | undefined;
  let link: HTMLLinkElement | undefined;
  /** Put an element for the script on the page, with all that the browser checks. */
  const put = <T extends HTMLElement>(element: T, integrity: string | undefined, crossOrigin: string | undefined): T => {
    attrs(element, { ...(integrity ? { integrity } : {}), ...(crossOrigin !== undefined ? { crossorigin: crossOrigin } : {}), ...(nonce ? { nonce } : {}) });
    (document.head ?? document.documentElement).append(element);
    return element;
  };
  return {
    load: () =>
      new Promise<Mount>((resolve, reject) => {
        const { src, integrity, crossOrigin } = runtimeScript(request);
        const script = el<HTMLScriptElement>("script", { src, async: true });
        const fail = (why: string): void => {
          script.remove();
          reject(new Error(`doodl-notes: ${src} ${why}`));
        };
        script.onload = () => {
          const mount = (script as { [HANDOFF]?: Mount })[HANDOFF];
          if (mount) resolve(mount);
          else fail("is not the doodl-notes.js this loader needs.");
        };
        script.onerror = () => fail("could not be loaded (the network, the page's Content-Security-Policy, or its integrity hash).");
        tag = put(attrs(script, { [MANUAL]: "" }), integrity, crossOrigin);
      }),
    warm() {
      if (tag?.isConnected || link) return;
      try {
        const { src, integrity, crossOrigin } = runtimeScript(request);
        link = put(attrs(el<HTMLLinkElement>("link", { href: src }), { rel: "preload", as: "script" }), integrity, crossOrigin);
      } catch {
        // (The press says what is wrong.)
      }
    },
    destroy() {
      tag?.remove();
      link?.remove();
    },
  };
}

/** Put the "Notes" button on the page, with the options of this tag, and leave the handle on `window.doodlNotes`. */
export function startLoader(self: HTMLScriptElement | null, baked: string): void {
  // (The notes, or another loader, are on the page: they stay.)
  if (window.doodlNotes?.host?.isConnected) return;
  const data = { ...self?.dataset };
  const nonce = self?.nonce || self?.getAttribute("nonce") || undefined;
  const runtime = scriptRuntime({ selfSrc: self?.src ?? "", baseURI: document.baseURI, origin: window.location.origin, data, baked }, nonce);
  // (Typed as what it is once the notes have loaded. The type of the time before is `LazyNotesOverlay`.)
  window.doodlNotes = createLazy({ ...optionsOfTag(data), ...(nonce ? { nonce } : {}) }, runtime) as unknown as NotesOverlay;
}
