# How doodl-notes-live behaves, in detail

For people who work on `@n-uf/doodl-notes-live`, or who need to know exactly what it does in a corner case. The
[README](../README.md) is the guide for using it. (This file is not in the npm package.)

```html
<script src="/doodl-notes.js"></script>
<script type="module" src="/doodl-notes-live.js"></script>
```

```ts
import { live } from "@n-uf/doodl-notes-live";
overlay.use(live()); // or mount({ addons: [live()] }), or <DoodlNotes addons={[live()]} />
```

1. **Live** in the dock (in its ▾ menu when the window is up to 500 px wide), with notes on the page or none yet, asks for a name ("Host" is suggested). **Start and copy link** shares the notes of the page.
2. Whoever opens the link sees who invites them and what happens, gives a name, and presses **Join** or **Not now**.
   Nothing connects before Join.
3. What one person adds, types, moves or deletes shows on the others' pages, and so do their pointer, their clicks and
   whether they have the page in front of them. Someone who gives no name is "Guest 1", "Guest 2" and so on.
4. The dock shows who is there: everyone who gets the notes, also a browser that does not say whose it is ("Someone"). A click on it opens the list: change your name, follow someone, copy the link
   again, or **Leave**. The notes stay on the page.

**At this moment.** Gestures, typing and views are messages of their own (`gesture`, `draft`, `view` in `session.ts`), beside the
notes and never saved. An older version leaves them out, and one that does not send them is shown as before.

- A gesture goes out whole, 16 times a second at most, the last one always. Numbers have a tenth of a pixel and a stroke at most
  300 points; the note itself has all of them. It is taken away when it ends (a mark that is done 120 ms later, when its note
  is there), when the connection goes, and after 5 seconds without a word. A pointer held still says so every 2 seconds.
- While someone's tool is at work it is their pointer, and their arrow is not drawn.
- On a part of the page that is not to be seen here (not on the page, in a closed section or tab), no mark is drawn. A line at the
  top of the window says who works on something else, with the first words of the place (80 characters at most) as plain text.
- A view is the size of the window, the element in its middle, and which sections and tabs are open. It goes out when it changed, four
  times a second at most, and less often on a page where looking it up takes long. "Different view" is a window 1.25 times as wide
  or more, or another section open on either page.
- Following scrolls to that element, and opens and closes what the other did since, only through `applySafeDisclosure`. A page may
  take a moment to fill in what was opened, so it is looked at once more 200 ms later, before the card says that the place is not
  shown here. The wheel, a finger, a press or a key ends it, and so does closing its card. Someone with an older version is
  followed by their pointer.
- Both cards say what of the page goes to the others: which sections and tabs are open, CSS selectors, and up to 80 characters of
  the text at a mark or a comment.

**Removing someone.** Whoever started the session sees **Remove** next to each of the others. The rest move to a new
session with a new link, which takes a second or two, and the one who was removed is not told that link. Send the new one
to people who had not come yet, or who were just reloading the page: whoever opens the old link is told that there is a
new one. They are told by the host's page, so after the host reloads or closes it the old link leads to an empty session
instead, where people who still use it can meet each other: someone who comes back there by the old link, with notes they
changed meanwhile, gives those to whoever is there, also to the one who was removed. What that one has already seen stays
with them, and their notes stay in the session.

It is a connection that is removed, whatever name it gives, and nobody who joins after the press comes along. Remove two
people one after the other and the second says "Removing" until everyone has arrived from the first move, at most half a
minute. Nobody else can do it in the host's name: the host's browser signs it, and the
others check that against the link.

A host who presses **Leave** gives this up for good: opening the link again makes them one of the others. Closing the tab
does not.

**What stays in the browser.** The tab remembers the session with the link's key, so that a reload goes back in. The site's
storage remembers who the person was and which notes they shared, without the link's key, so nobody gets in with it; the
link brings the key back. The host's own key is there too. **Leave** deletes both keys. A week after the last change all of
it is deleted, the next time the add-on looks for a session.

**When someone goes.** A reload goes back in by itself, and the others see "Reconnecting" meanwhile, for up to 8 seconds.
A press on a download or a mail link shows the same for about a second: the browser says that the page may go, so the
connection closes, and it is made again when the page stays. What someone types in the last third of a second before they
close the page stays with them, and reaches the others when they are back. After 8 seconds the others are told that the
connection to them is lost (only Leave says "left"), and that they are back if they come again.
The session does not need its host. Everyone has all the notes, so when the host closes the tab the rest
go on, and the link still lets people in for as long as anyone is there. Someone who opens the link again on the same
browser is the same person, with what they shared.

## What to know before using it

- **The link is the key.** Anyone who has it can see and change the notes, and delete all of them; the others have no undo
  for that. There are no accounts and no read-only guests, and a name is only what someone typed. "Host" next to a name is
  more than that: the host's browser proves it. The link carries the name of who copied it.
- **An add-on is trusted code,** like any script on your site: it can read the page and the notes. Only what the other
  people's browsers send is not trusted, and is checked.
- **Pointers say where, not what.** A place goes as numbers that count elements from the top of the page, with no text and
  no id from it. They still show how the page is built, and a click on an on-screen keypad shows which key. On a page that
  is not the same for everyone (a banner only one of them has), a pointer can be off. Notes find their place another way.
- **Gestures and views name elements.** Unlike pointers, they carry CSS selectors, as notes do: an id of the page can be in
  them. What is drawn or typed is seen before it is saved, also when it is then taken back.
- **Notes carry some of the page.** A note holds the words it is on and some text near it, also on a page
  behind a sign-in. Everyone in the session gets that.
- **The people in a session see each other's IP addresses.** That is how a direct connection works.
- **No server holds the notes, but public servers are asked to connect you.** Twelve public Nostr relays introduce the
  browsers to each other; the introduction is encrypted with the key in the link. Each relay sees the IP address of
  everyone who joins and the origin of the site (`https://intranet.example`, not the page), which matters for an internal
  site. Name your own with `relays`. Public STUN servers (Google's and Cloudflare's, by default) tell a browser its own
  address, and so see it; `relays` does not change those. Every browser connects to every other one directly: notes do not
  pass through a third person's browser.
- **Somebody has to be there.** Two people who are never on the page at the same time never get each other's changes.
- **Some networks block direct connections** (strict firewalls, some VPNs; the library's documentation says 10 to 15 %).
  Two people whose browsers cannot connect don't see each other, and changes made while both are there don't reach each
  other, also when someone else in the session is connected to both: nothing passes on through a third browser. (What was
  there before one of them came does: everyone gives it to whoever joins.) Each is told who it is, and the list shows the
  other as "Not connected" (when someone else there names them; the host's word goes before a guest's, but a guest can
  name or hide that row when the host is not connected to them). `live({ turn: [...] })` adds a TURN server, which cures it.
- **About ten people.** Tried with eight on one machine (2026-12-11): all connected within 5 seconds.
- **The public relays are other people's.** A session uses twelve of them, because some are always down. Someone who comes
  in and finds nobody asks for the others again after 10 seconds, and four more times in the first minute and a half. For
  a product of your own, name relays you can count on (`relays`).
- **The page's own rules hold.** A Content-Security-Policy whose `connect-src` leaves out the relays stops a session. Name
  the relays with `relays` (or `data-relays` on the script tag) and allow those.
- **The whole note is last-write-wins.** When two people change the same note at the same moment, one of the two versions
  stays, the same one for everyone. What you are typing is not lost to that: it stays in the box and is saved over the
  other version, and a note you type in is not deleted under you.
- Someone who joins shares only what they add or change from then on; notes they already had stay theirs. A note of the
  session that they changed after they left it goes in when nobody else has it, and they are told. If others have it, theirs
  is kept as a copy, theirs alone until they change it. For the host, notes added meanwhile go in too. A session is for one
  path.

## Options

| Option | Script tag | What it does |
| --- | --- | --- |
| `relays` | `data-relays="wss://a,wss://b"` | Nostr relays to use instead of the public ones |
| `turn` | | TURN servers, for networks that block direct connections |
| `connect` | | another way to connect the browsers, such as a relay server of your own (see `src/room.ts`). It has to make sure that no browser can send as another: who the host is and who was removed hangs on that |
| `privacy` | | what the cards tell people, before anything connects, of who sees the notes and their IP address. With `connect` they say by default that the site may see both |

## How it is made

| File | What it is | Loads |
| --- | --- | --- |
| `src/session.ts` | the session: what is sent and when, who is there, coming and going | with the page (19.8 kB gzip as `doodl-notes-live.js`, all but the connection) |
| `src/panels.ts`, `src/styles.ts` | the start and join cards and the list of people | with it |
| `src/pointers.ts` | where each one points, and the others' arrows | with it |
| `src/activity.ts` | gestures and typing, out and in, and the line for what is not shown here | with it |
| `src/views.ts`, `src/elements.ts` | what each has on the screen, compared and followed | with it |
| `src/wire.ts` | what of a gesture, a draft or a view comes in, field by field: pure data | with it |
| `src/people.ts` | names, colours, letters: pure data | with it |
| `src/memory.ts` | the link, and what a browser keeps of a session | with it |
| `src/sync.ts` | which version of a note wins: pure data | with it |
| `src/room.ts` | the connection; the only file that knows Trystero | when a session is started or joined (58.6 kB gzip) |

```bash
pnpm --filter @n-uf/doodl-notes-live test                                  # the rules, and sessions over a made-up network
pnpm --filter @n-uf/doodl-notes-live test:browser                          # the pointers, and the real connection over local relays
pnpm --filter @n-uf/doodl-notes-live build
pnpm --filter @n-uf/doodl-notes-live try                                   # try it by hand
pnpm --filter @n-uf/doodl-notes-live exec node scripts/three-browsers.mjs  # three real browsers, over the public relays
pnpm --filter @n-uf/doodl-notes-live exec node scripts/quick-removals.mjs  # the same, two people removed quickly, ten times
pnpm --filter @n-uf/doodl-notes-live exec node scripts/blocked-pair.mjs    # four, two of whom cannot connect (local relays)
pnpm --filter @n-uf/doodl-notes-live exec node scripts/two-tabs.mjs        # two tabs of one page, one in a session (local relays)
```
`LIVE_RELAYS=local` runs the first two over relays on this machine instead of the public ones.
