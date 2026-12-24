# Add-ons for doodl-notes: design

Owner's ask (2026-12-11): "build as an add-on; design add-ons architecture maintain small lib paradigm".
Then, same day: a graceful start and join (a name, what is going on, Join or Cancel), a button for it, a list of the
people, the others' mouse activity, and a button that says how to use the notes on another site.
Status: built on `fl/notes-live` (the seam, the first live add-on) and `fl/notes-live-flow` (the flow, the pointers,
`doodl-notes-anywhere.js`); not merged.

## The idea

`doodl-notes` stays the small thing everyone loads: draw, write, save, hand over. Whatever only some people need, or what
brings a dependency, a network connection or a service, is an add-on in a package of its own. The base offers one narrow
way in and knows nothing of what comes through it.

```mermaid
flowchart LR
  page[Host page] --> notes["doodl-notes<br/>(doodl-notes.js)"]
  notes --> core["@n-uf/doodl"]
  live["doodl-notes-live<br/>7.6 kB shell"] -- "use(addon)" --> notes
  live -. "loads when a session starts" .-> room["room: WebRTC<br/>57 kB"]
  anywhere["doodl-notes-anywhere.js<br/>1.9 kB"] -- "use(addon)" --> notes
  next["later add-ons"] -- "use(addon)" --> notes
```

Dependencies point one way: an add-on knows the base's types, and the base never imports an add-on.

## What an add-on gets

`overlay.use({ name, setup(host) })`, and `host` is all of it (`packages/doodl-notes/src/addons.ts`):

| | |
| --- | --- |
| Notes | `getNotes`, `onNotes` (what changed), `applyNotes((notes) => ({ put, remove }))` (put in, take out: see below), `path`, `onPath` |
| Place in the dock | `setButton` (one button: an icon, a text or both, or small discs for people; it stands in the idle dock only, between the arrow and Copy for agent, which ends the bar, and the adding bar never shows it), `setMenu` (items in the menu) |
| A panel | `openPanel({ title, content, styles })` (one at a time, above the dock; the base draws the frame, moves it, and handles Esc and the focus) |
| Over the page | `showOverPage(content, styles)`: a layer as large as the window, below the overlay's own boxes and bars. Presses go through it, and neither the focus nor a screen reader gets in, so it is for what helps and is not needed: a pointer, a guide line, a "look here" ring |
| Talking | `notify` (the message line), `copy` |
| Links | `linkPayload`: the payload of `#doodl-<name>=…`. The base reads it when it mounts and takes it off the address when that add-on is put on. With no such add-on the fragment stays: it may be the site's own |

Data goes in and the base draws: an add-on gets no element of the overlay. It does not get the shadow root, the draw
session, the key listener or the settings. (The content of a panel or of a layer over the page is the add-on's own element,
and while it is shown its `getRootNode()` is the shadow root. This is a matter of a narrow way in, not a wall. One use of it
is meant to be relied on: `content.getRootNode().host` is the overlay's element on the page, for an add-on that looks at
what is under a point or counts elements and has to leave the overlay out.)

**An add-on is trusted code,** like any script on the site that installs it: it can read the page and the notes, and its
styles reach the whole overlay while its panel or its layer over the page is there. Only what its peers send is not trusted.

**Comes with the live add-on, not here yet:** small discs for people on the button, and the "people" icon. Only that add-on
uses them, so until it lands the public types do not name them. (Other people's pointers are that add-on's own, all of them:
the base only has the layer they are drawn in.)

A need that this does not cover is a reason to widen the host by one named thing, not to hand over the insides.

**A change is made when it goes in.** `applyNotes` takes a function. The base calls it once, after the release if the person
is pressing something, with the notes as they are then, and puts in what it returns. So an add-on cannot replace a mark
under the pointer, nor undo what the person just did by putting in a copy it made before. (There were two calls, the change
and "when the button is up", and an add-on that forgot the second, or copied a note before it, did just that.) A note that
is put in **replaces the whole note**: when two people change one note at the same time, one its text and the other its
place, the last one put in wins with both. The same note again is left out, so that it takes nothing out of the person's
Undo. Add-ons get copies of the notes: one changed in place would be saved without anyone hearing of it.

**One queue.** Changes go in one after the other, whoever asks: also one asked for while another goes in, or while the
add-ons are being told. So everyone hears of changes in the order they were made, and a second call sees what the first put
in: that is how an add-on learns that a note did not fit or cannot be drawn. A change that still waits when the page goes
to another path is dropped, because it was for other notes; the add-on takes it up in `onPath` if it matters.

**Two texts for one comment.** A box saves as it is typed in, and stays open. So the last one to write wins: a comment
from elsewhere is shown in an open box, also over what was typed and saved there before. Only what is typed and not saved
yet stays, and is saved over it. Either way the person is told, with one press to take the other text ("Put mine back",
"Use theirs"), and a text of theirs that was replaced is a step of undo, so it is not lost when the message goes. The same
holds when no box is open: the base remembers the last text the person wrote in each note during the visit (typed, edited on
the page, undone or put back to). What they wrote before a reload is not told apart from other people's. One exception: in an open box, a text typed over here that comes back together with another change of the note (someone picked a colour before
they had the new text) is an old one that came along, and is written over. Coming back alone, it was meant: someone took
their words back.

**People's pointers are the live add-on's own** (`packages/doodl-notes-live/src/pointers.ts`): it listens to the pointer
during a session only, and draws the others' in its layer over the page, at most 50, once a frame. They were three functions
of the base first, which every page would have loaded for one add-on.

A place on the page goes to the others as text such as `0.25/0.5/1.2.0.1`: how far into an element, and which child of
which child it is, counted from `body`. It holds no text and no id of the page, because pointers go to other people many times a second, and
an id can say whose record is open. What does show is how the page is built. It comes back from other people, so it is read
by one strict pattern and never becomes a selector. It counts elements, so two people who see different things on one page
see each other's pointers somewhat off. (Counting from the nearest element with an id was steadier, and told its id.)

## Rules the base keeps

1. **Nothing without an add-on:** no listener, no comparing of notes, nothing kept.
2. **What comes in is checked.** It may be another person's. Every note goes through `parseNotes`, and the limit of 1,000
   notes holds.
3. **A change from outside is not a step of undo.** The steps there are take it in (`history.rebase`), so undoing one's own
   step leaves what others did. (Undo put back the whole list of notes before this; without it, one undo would have
   removed everybody else's work.)
4. **An add-on that throws is reported and left behind;** the notes go on.

## Base or add-on?

It belongs in the base only if every answer is no:

- Does it bring a dependency, a network connection or a service?
- Do most people never use it?
- Would the notes be complete without it?

By that test these are add-ons: live sessions, sending notes to an issue tracker, an agent connection (MCP), screenshots,
replies in threads. Undo, colours, share link and the agent brief stay in the base.

An add-on loads in two steps: a shell of a few kB that adds its menu item, and the rest by `import()` on first use. It has
a size of its own to keep, outside the 100 kB of `doodl-notes.js`.

## Removing someone from a live session

The link is the key, so someone can only be kept out by a new one. The host's browser makes a new room and tells its key
to everyone but the one who is removed.

- **Who may do it.** A room's id is a hash of the host's public key (P-256), so everyone with the link can check what the
  host signed. The "Host" in the list is such a signature too, over the host's own connection, so another browser that
  sends it on is not believed.
- **No counter against replays.** What is signed names the room, and each removal ends a room for good: `move`, `removed`
  and `ended` can be said again only in a room that is over. Any new signed message that does not end the room needs one.
- **A connection, not a person.** Anyone can say that they have someone's id, so what is removed is the connection. Its
  name is made from a key and is the same in every room of a page load, so the host knows who may follow. Who joins after
  the press may not: it could be the same one in another window.
- **One move at a time.** The next removal waits until everyone is over from the one before, at most 30 seconds: who is
  still on the way to a room would not hear that it was left.
- **Who was not there.** The host's page stays in the rooms it moved the others out of. A connection that may follow gets
  the new room. Whoever else comes hears that the session has a new link, not which: it could be the one who was removed.
  It does this until the page is reloaded or closed.
- **The host's key is in `localStorage`,** so that a host who closed the tab is still the host by the link. The room's key
  is not there, only in `sessionStorage`. The host's key goes with Leave, with the next removal, or after a week without a
  change. A key that cannot be exported, in IndexedDB, was considered: any script of the site could still sign with it, and
  while the session is open could read the notes anyway. So it would add a second store for little.

## Everyone connects to everyone

The library's `scale()` plugin, which passes messages on through a third browser, is not used (review r13, 2026-12-12).
With it, two people whose own connection failed could still hear each other through someone connected to both, and a
group could grow past what every browser connecting to every other carries. But it remembers a connection that left as
gone: in a group of three or more, the person whose connection name sorted highest could not get back in after a mail
link, a download or a long loss until they reloaded, about one return in four. Without it, 8 of 8 such returns were
back within 2 seconds, and the connection's file is 16 kB smaller (gzip).

What is lost with it: two people who cannot connect directly do not see each other's changes, also when a third person
sees both (a hosted relay or TURN is the way, see below), and a group stays at about ten. Two who could connect but
missed each other (after the host moved everyone, 1 of 14 rounds over local relays) would wait for the library's next
announcement, once a minute: so live comes into the room again at 10, 20 and 35 seconds while anyone in the session is
not connected to it. That drops its other connections for a second or two. The test that the one with the
highest name comes back is `packages/doodl-notes-live/src/__browser__/rejoin.browser.test.ts`, over relays on the machine.

## Open

- **Before `doodl-notes-live.js` is published:** it needs the MIT notices of what is bundled in it (Trystero and what that brings).
- **Who wrote a note.** The format has no author. It needs a field in format v1's optional ones, and a name to ask for.
- **An agent in a session.** The link alone gives an agent nothing to read: the room is in the fragment, which no server
  sees. A small Node command that joins with the link and prints each change would do it (Trystero documents peers in
  Node). It is a person in the list like any other, so its name should say that it is an agent.
- **Live sessions on a site that has no doodl-notes.** `doodl-notes-anywhere.js` copies `doodl-notes.js` only.
- **A link for an add-on the page does not have** stays in the address and nothing is said.
- **A live link pasted into a tab that already shows the page** only changes the fragment, so nothing reads it until a
  reload. The share link has the same gap.
- **What a guest who means harm can still do** (review 2026-12-12, A3 and B10): fill the session with notes up to its
  limit (2.2 million characters), count so far ahead that a newcomer drops the others' notes until they are sent again, or fill the message line with
  "joined" and "left".
- **A hosted relay,** for people whose networks block direct connections. `live({ connect })` is where it goes.
