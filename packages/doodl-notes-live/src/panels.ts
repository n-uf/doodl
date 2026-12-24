/**
 * What the person sees of a session, as the contents of the overlay's panel: the card that starts one, the card that
 * invites into one, and the list of who is there. Nothing here knows how a session works.
 */

import { make } from "./dom";
import { MAX_NAME_CHARS, PEOPLE_COLORS, cleanName, initials } from "./people";

const button = (text: string, className: string, onclick?: () => void): HTMLButtonElement => make("button", { type: onclick ? "button" : "submit", className, textContent: text, ...(onclick ? { onclick } : {}) });

function nameField(value: string): HTMLInputElement {
  const input = make("input", { type: "text", value, maxLength: MAX_NAME_CHARS, autocomplete: "off", spellcheck: false });
  input.dataset.focus = "";
  // (The name is a suggestion: typing replaces it.)
  input.addEventListener("focus", () => input.select(), { once: true });
  return input;
}

interface CardOptions {
  lead: string;
  fine: string;
  /** The suggested name; also the one used when the field is left empty. */
  name: string;
  yes: string;
  no: string;
  onYes(name: string): void;
  onNo(): void;
}

function card({ lead, fine, name, yes, no, onYes, onNo }: CardOptions): HTMLElement {
  const input = nameField(name);
  const form = make(
    "form",
    { className: "live" },
    // (In a low window this scrolls, and the buttons stay.)
    make(
      "div",
      { className: "live-says" },
      make("p", { className: "live-lead", textContent: lead }),
      make("label", { className: "live-field" }, "Your name", input),
      make("p", { className: "live-fine", textContent: SHARED }),
      make("p", { className: "live-fine", textContent: fine }),
    ),
    make("div", { className: "live-actions" }, button(no, "quiet", onNo), button(yes, "primary live-yes")),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    onYes(cleanName(input.value) || name);
  });
  return form;
}

/** What of the page goes to the others, on both cards, whatever the site says of the connection. (The README says the same: "Who can see and change what".) */
const SHARED =
  "The others also get which sections and tabs you have open, the CSS selectors of those and of the place you look at or draw on (they can have IDs of the page in them), and up to 80 characters of the page's text where you draw or type.";

/** For the connection of `room.ts`, with the public relays or a site's own. */
export const DIRECT = "No account, and the notes are on no server. The people in the session, and the servers that connect you to them, see your IP address.";
/** For another one, of which this package knows nothing. */
export const OTHER_WAY = "This site connects you to the others in its own way, so it may see the notes and your IP address.";

export const startCard = (name: string, fine: string, onYes: (name: string) => void, onNo: () => void): HTMLElement =>
  card({
    lead: "Send a link, and whoever opens it joins you here. You can all add and change the notes on this page, and see each other's pointers and clicks, and who has the page in front of them. What you draw and type shows as you do it, and so does which part of the page you look at.",
    fine,
    name,
    yes: "Start and copy link",
    no: "Cancel",
    onYes,
    onNo,
  });

export const joinCard = (from: string | undefined, name: string, fine: string, onYes: (name: string) => void, onNo: () => void): HTMLElement =>
  card({
    lead: `${from ? `${from} invites you` : "You are invited"} to work on this page together. You can all add and change notes, and will see each other's pointers and clicks, and who has the page in front of them. What you draw and type shows as you do it, and so does which part of the page you look at. Notes you already have here stay with you.`,
    fine,
    name,
    yes: "Join",
    no: "Not now",
    onYes,
    onNo,
  });

/** One line of the list. */
export interface PersonRow {
  key: string;
  name: string;
  color: number;
  /** "Host", "Away". */
  notes: readonly string[];
  /** Not there right now. */
  off: boolean;
  /** Follow them over the page, or stop that. */
  follow?: () => void;
  following?: boolean;
  /** How what they see differs from what is seen here. */
  differs?: string | undefined;
  /** Take them out of the session (the host can). */
  remove?: () => void;
}

export interface SessionView {
  me: { name: string; color: number; host: boolean };
  others: readonly PersonRow[];
  /** A line under the list, when there is something to say. */
  status: string;
}

/** While the person follows someone: how what they see differs, or how to stop, and Stop. (Its room is the same whatever it says.) */
export function followCard(onStop: () => void): { body: HTMLElement; say(differs: string | undefined): void } {
  const line = make("p", { className: "live-fine" });
  line.setAttribute("role", "status");
  const say = (differs: string | undefined): void => {
    const text = differs ?? "You see the same part of the page. Scroll, click or press a key to stop.";
    if (line.textContent !== text) line.textContent = line.title = text;
  };
  say(undefined);
  return { body: make("div", { className: "live live-follow" }, line, button("Stop", "primary", onStop)), say };
}

export interface SessionPanel {
  body: HTMLElement;
  update(view: SessionView): void;
  copied(): void;
}

function disc(name: string, color: number): HTMLElement {
  const made = make("i", { className: "disc", textContent: initials(name) });
  made.style.background = PEOPLE_COLORS[color]!;
  made.setAttribute("aria-hidden", "true");
  return made;
}

export function sessionPanel(view: SessionView, on: { rename(name: string): void; copy(): void; leave(): void }): SessionPanel {
  // The person's own row stays the same element, so a name being typed is not lost when someone joins.
  const own = make("input", { type: "text", className: "live-name", maxLength: MAX_NAME_CHARS, autocomplete: "off", spellcheck: false, title: "Change your name" });
  own.setAttribute("aria-label", "Your name");
  own.addEventListener("input", () => {
    const name = cleanName(own.value);
    if (name) on.rename(name);
  });
  own.addEventListener("blur", () => (own.value = cleanName(own.value) || last.me.name));
  let last = view;
  const ownDisc = make("span");
  const ownNote = make("span", { className: "live-note" });
  const ownRow = make("li", {}, make("div", { className: "live-person" }, ownDisc, own, ownNote));

  const list = make("ul", { className: "live-people" });
  list.setAttribute("aria-label", "People in this session");
  const status = make("p", { className: "live-fine" });
  status.setAttribute("role", "status");
  const copy = button("Copy link", "primary", on.copy);
  copy.dataset.focus = "";
  const leave = button("Leave", "quiet danger", on.leave);
  const body = make("div", { className: "live" }, list, status, make("div", { className: "live-actions" }, leave, copy));

  const others = new Map<string, HTMLLIElement>();
  let flash: number | undefined;

  function update(next: SessionView): void {
    last = next;
    const active = own.getRootNode() as Document | ShadowRoot;
    if (active.activeElement !== own) own.value = next.me.name;
    ownDisc.replaceChildren(disc(next.me.name, next.me.color));
    ownNote.textContent = next.me.host ? "You, host" : "You";
    for (const [key, row] of others) {
      if (next.others.some((other) => other.key === key)) continue;
      row.remove();
      others.delete(key);
    }
    if (!ownRow.isConnected || list.firstElementChild !== ownRow) list.prepend(ownRow);
    // (Only a row out of its place is moved: moving one takes the focus from it.)
    let above: Element = ownRow;
    for (const { key, name, color, notes, off, follow, following = false, differs = "", remove } of next.others) {
      let row = others.get(key);
      const tag = follow ? "button" : "div";
      if (!row || row.firstElementChild?.localName !== tag) {
        const made = make("li", {}, make(tag));
        if (row) row.replaceWith(made);
        others.set(key, (row = made));
      }
      if (above.nextElementSibling !== row) above.after(row);
      above = row;
      const line = row.firstElementChild as HTMLElement;
      line.className = `live-person${off ? " live-off" : ""}`;
      line.title = [follow ? `${following ? "Stop following" : "Follow"} ${name}` : "", differs].filter(Boolean).join("\n");
      line.onclick = follow ?? null;
      if (follow) line.setAttribute("aria-pressed", String(following));
      // (A press is not lost when what others do comes in between its two halves: the row changes only when it says something else.)
      const says = JSON.stringify([name, color, notes]);
      if (line.dataset.says !== says) {
        line.dataset.says = says;
        line.replaceChildren(disc(name, color), make("span", { className: "live-name", textContent: name }), make("span", { className: "live-note", textContent: notes.join(", ") }));
      }
      let out = row.querySelector<HTMLButtonElement>(".live-remove");
      if (!remove) out?.remove();
      else {
        if (!out) row.append((out = button("Remove", "quiet live-remove", remove)));
        out.onclick = remove;
        out.title = `Take ${name} out of the session. Their notes stay, and the link changes.`;
        out.setAttribute("aria-label", `Remove ${name}`);
      }
    }
    status.textContent = next.status;
    status.hidden = next.status === "";
    leave.title = next.others.length ? "The others go on without you. Your notes stay on this page." : "Your notes stay on this page.";
  }
  update(view);
  return {
    body,
    update,
    copied() {
      window.clearTimeout(flash);
      copy.textContent = "Link copied";
      flash = window.setTimeout(() => (copy.textContent = "Copy link"), 2000);
    },
  };
}
