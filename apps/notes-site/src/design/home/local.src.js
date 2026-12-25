// Live without a network, on the add-on's own source. First: the second person of the demonstration. Nothing leaves the page: the "other browser" is this
// file, no relay is asked, no address is shown, and what the add-on wants to remember goes into a store that is thrown away
// (see local.store.js). Built by build.sh from packages/doodl-notes-live/src; nothing in the repository is changed.
import { setupLive } from "@live/session";
import { DIRECT } from "@live/panels";

/** `pressed`: the visitor pressed Live during the demonstration. */
export function secondPerson({ me, name, color, pressed }) {
  const PEER = "second", person = { id: "p-second", name, color, host: false, since: 1, away: false };
  let host, events, run, clock = 1000;
  const say = (message) => events?.message({ v: 1, ...message }, PEER);
  const connect = (_key, e) => { events = e; return { send() {}, leave() {}, self: async () => "first" }; };
  return {
    addon: { name: "live", setup(real) {
      host = {
        // (All that the tool gives an add-on, so that what a later version adds is there too; what follows is answered here.)
        ...Object.fromEntries(Object.entries(real).map(([k, v]) => [k, typeof v === "function" ? v.bind(real) : v])),
        linkPayload: undefined,
        copy: async () => true, // (the visitor's clipboard is left alone)
        notify: (text, kind) => / (joined|left)\.$/.test(text) && real.notify(text, kind),
        setButton: (b) => { run = b?.run; real.setButton(b && { ...b, run: pressed }); },
        // The start card is answered here and never shown.
        openPanel: ({ content, onClose }) => { const field = content.querySelector("input"), form = content.matches("form") && content; if (form) queueMicrotask(() => { field.value = me; form.dispatchEvent(new Event("submit", { cancelable: true })); }); return { close: () => onClose?.() }; },
      };
      return setupLive(host, connect, "");
    } },
    async join() { const random = Math.random; Math.random = () => 0.55; run?.(); setTimeout(() => (Math.random = random), 0); // (the first person's colour in the add-on is picked by chance: here it is always Mesa's)
      for (let i = 0; i < 40 && !events; i++) await new Promise((ok) => setTimeout(ok, 25)); events?.joined(PEER); say({ me: person, entries: [], with: [] }); },
    point: (at, down) => say({ at: at ?? null, ...(down ? { pressed: true } : {}) }),
    write: (note) => say({ entries: [{ id: note.id, clock: [++clock, "second"], note }] }),
    leave() { say({ bye: true }); events?.left(PEER); },
  };
}

// ── For the simulation in two browsers: the whole add-on, its cards too, over a wire inside this page. ──
/** `connect`: the wire (see sim.js). The cards say what they say in a real session. */
export const liveOver = (connect) => ({ name: "live", setup: (host) => setupLive(host, connect, DIRECT) });
