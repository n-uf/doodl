/**
 * The entry of `doodl-notes-anywhere.js`, an add-on for a script tag next to the one of `doodl-notes.js`:
 *
 *   <script src="/doodl-notes.js"></script>
 *   <script src="/doodl-notes-anywhere.js"></script>
 *
 * It puts a button in the dock, "Use on another site", which says how to run the notes on a page that does not have
 * them: the person copies the script and runs it from the browser's developer tools, as a snippet. That needs no
 * extension and nothing on the other site, and it works on pages whose policy blocks scripts from outside (what is run
 * from the developer tools is not under it).
 *
 * The script is the `doodl-notes.js` this page runs, read from its own address: on another origin it has to allow that
 * (CORS). `data-script` on this tag names another address.
 */

import type { AddonHost, NotesAddon } from "./addons";
import { attrs, el } from "./dom";
import { MANUAL } from "./handoff";
import { action, isApple } from "./ui";

const CSS = `
.anywhere{display:flex;flex-direction:column;gap:12px}
.anywhere p,.anywhere ol{margin:0}
.anywhere ol{display:flex;flex-direction:column;gap:12px;padding:0;list-style:none;counter-reset:step}
.anywhere li{position:relative;min-height:22px;padding:1px 0 0 32px;counter-increment:step}
.anywhere li::before{content:counter(step);position:absolute;left:0;top:0;width:22px;height:22px;border-radius:50%;background:var(--doodl-notes-tint);color:var(--doodl-notes-accent);font:600 12px/22px system-ui,sans-serif;text-align:center}
.anywhere li button{display:block;height:34px;margin-top:8px;padding:0 12px}
.anywhere kbd{margin:0;padding:1px 5px;border:1px solid var(--doodl-notes-line);border-radius:5px;font:500 12px/1.3 system-ui,sans-serif;opacity:1;white-space:nowrap}
.anywhere .fine{font-size:12px;line-height:1.45;color:var(--doodl-notes-quiet)}
`;

/** Text with the keys in it as keys: "Press [F12] there". */
function line(text: string): Node[] {
  return text.split(/(\[[^\]]+\]|\*[^*]+\*)/).filter(Boolean).map((part) => {
    if (part.startsWith("[")) return el("kbd", { textContent: part.slice(1, -1) });
    if (part.startsWith("*")) return el("b", { textContent: part.slice(1, -1) });
    return document.createTextNode(part);
  });
}
const step = (text: string, ...more: Node[]): HTMLElement => el("li", {}, ...line(text), ...more);

function setup(host: AddonHost, script: string | undefined): void {
  let text: string | undefined;
  let panel: { close(): void } | undefined;
  const mac = isApple();

  function open(): void {
    const copy = action("", { kind: "primary", name: "copy-script" });
    copy.dataset.focus = "";
    const idle = (): void => {
      copy.textContent = text === undefined ? "Getting the script…" : "Copy script";
    };
    copy.onclick = async () => {
      if (text === undefined) return;
      if (await host.copy(text)) {
        copy.textContent = "Copied";
        window.setTimeout(idle, 2000);
      } else host.notify("Could not copy the script. Press Copy script to try again.", "error");
    };
    idle();
    const problem = attrs(el<HTMLParagraphElement>("p", { className: "fine", hidden: true }), { role: "status" });

    const content = el<HTMLDivElement>(
      "div",
      { className: "anywhere" },
      el("p", { textContent: "Take notes on any page, with nothing installed there. In Chrome or Edge:" }),
      el(
        "ol",
        {},
        step("Copy the notes script.", copy, problem),
        step(mac ? "Open the other page and press [⌥ ⌘ I]" : "Open the other page and press [F12]"),
        step("Go to *Sources*, then *Snippets* (it may be behind »), and choose *New snippet*"),
        step(mac ? "Paste, then press [⌘ ↵] to run it. The notes bar appears" : "Paste, then press [Ctrl Enter] to run it. The notes bar appears"),
      ),
      el("p", {
        className: "fine",
        textContent: "The browser keeps the snippet, so next time only run it: after a reload, or on another site. Notes stay in this browser, for each site, and that site can read them. Only run scripts from a site you trust.",
      }),
    );
    const opened = host.openPanel({ title: "Use on another site", content, styles: CSS, onClose: () => void (panel === opened && (panel = undefined)) });
    panel = opened;
    if (text !== undefined) return;
    void (async () => {
      try {
        if (!script) throw new Error("doodl-notes.js was not found on this page");
        const answer = await fetch(script);
        if (!answer.ok) throw new Error(`${answer.status}`);
        // (A sign-in page comes with 200 too.)
        if (!/javascript|ecmascript/i.test(answer.headers.get("content-type") ?? "")) throw new Error("the answer is not a script");
        text = await answer.text();
        idle();
      } catch (error) {
        console.error("doodl-notes: could not read the script to copy.", error);
        copy.hidden = true;
        problem.hidden = false;
        problem.textContent = "This site does not let the script be read, so it can't be copied from here.";
      }
    })();
  }

  host.setButton({ icon: "globe", label: "Use on another site", run: () => (panel ? panel.close() : open()) });
}

const own = document.currentScript as HTMLScriptElement | null;
const named = own?.dataset.script ? new URL(own.dataset.script, document.baseURI).href : undefined;
/**
 * The script of the notes on this page. Looked for when the add-on is put on: with `doodl-notes.loader.js` that is when the
 * notes have loaded, and not before is their script here (under any name: it has the loader's mark).
 * (By the path alone: a query or a fragment may follow it, and one of another script may name it.)
 */
const notes = (): string | undefined => [...document.scripts].find((script) => script.hasAttribute(MANUAL) || /^[^?#]*\/doodl-notes(\.min)?\.js([?#]|$)/.test(script.src))?.src;
const anywhere: NotesAddon = { name: "anywhere", setup: (host) => setup(host, named ?? notes()) };
const overlay = window.doodlNotes;
if (overlay) overlay.use(anywhere);
else console.warn("doodl-notes: doodl-notes.js has to be on the page, before doodl-notes-anywhere.js.");
