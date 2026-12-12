# @n-uf/doodl-notes-live

An add-on for `@n-uf/doodl-notes`: several people work on the notes of one page at the same time, browser to browser.
Not published yet.

```html
<script src="/embed.js"></script>
<script type="module" src="/live.js"></script>
```

```ts
import { live } from "@n-uf/doodl-notes-live";
overlay.use(live()); // or mount({ addons: [live()] }), or <DoodlNotes addons={[live()]} />
```

1. **Start live session** in the dock's menu starts one with the notes of the page, and copies its link.
2. Whoever opens the link is in. What one person adds, types, moves or deletes shows on the others' pages.
3. The dock says **Live 2** while it is on; a click copies the link again. **Leave live session** ends it for that
   person, and the notes stay on their page. A reload goes back in.

## What to know before using it

- **The link is the key.** Anyone who has it can see and change the notes, and delete all of them; the others have no undo
  for that. There are no accounts and no read-only guests.
- **Notes carry some of the page.** A note holds the words it is on and some text near it, which can be private on a page
  behind a sign-in. Everyone in the session gets that.
- **The people in a session see each other's IP addresses.** That is how a direct connection works.
- **No server holds the notes, but public servers are asked to connect you.** Twelve public Nostr relays introduce the
  browsers to each other; the introduction is encrypted with the key in the link. Each relay sees the IP address of
  everyone who joins and the origin of the site (`https://intranet.example`, not the page), which matters for an internal
  site. Public STUN servers (Google's and Cloudflare's, by default) tell a browser its own address, and so see it. Name
  your own with `relays`.
- **Somebody has to be there.** Two people who are never on the page at the same time never get each other's changes.
- **Some networks block direct connections** (strict firewalls, some VPNs; the library's documentation says 10 to 15 %).
  `live({ turn: [...] })` adds a TURN server for those.
- **About ten people.** Tried with eight on one machine (2026-12-11): all connected within 5 seconds.
- **The page's own rules hold.** A Content-Security-Policy whose `connect-src` leaves out the relays stops a session. Name
  the relays with `relays` (or `data-relays` on the script tag) and allow those.
- **The whole note is last-write-wins.** When two people change the same note at the same moment, one of the two versions
  stays, the same one for everyone. What you are typing is not lost to that: it stays in the box and is saved over the
  other version, and a note you type in is not deleted under you.
- Someone who joins shares only what they add or change from then on; notes they already had stay theirs. A note of the
  session that they changed after they left it is kept as a copy, theirs alone. A session is for one path.

## Options

| Option | Script tag | What it does |
| --- | --- | --- |
| `relays` | `data-relays="wss://a,wss://b"` | Nostr relays to use instead of the public ones |
| `turn` | | TURN servers, for networks that block direct connections |
| `connect` | | another way to connect the browsers, such as a relay server of your own (see `src/room.ts`) |

## How it is made

| File | What it is | Loads |
| --- | --- | --- |
| `src/index.ts` | the session: the menu, the chip, what is sent and when | with the page (2.6 kB gzip as `live.js`) |
| `src/sync.ts` | which version of a note wins: pure data | with it |
| `src/room.ts` | the connection; the only file that knows Trystero | when a session starts (73 kB gzip) |

```bash
pnpm --filter @n-uf/doodl-notes-live test                                  # the sync rules, in Node
pnpm --filter @n-uf/doodl-notes-live build
pnpm --filter @n-uf/doodl-notes-live try                                   # try it by hand
pnpm --filter @n-uf/doodl-notes-live exec node scripts/two-browsers.mjs    # two real browsers, over the public relays
```
