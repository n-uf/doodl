# doodl-notes-live

Several people work on the notes of one web page at the same time.

An add-on for [@n-uf/doodl-notes](https://www.npmjs.com/package/@n-uf/doodl-notes), the website annotation tool you embed
with one script tag. Real-time collaboration. No backend.

![The same page in two browser windows, Mira's and Mesa's, during a Live session: both show the same two notes, a red ring around a balloon and a green line under a word, and each shows the other person's named pointer.](https://doodl-notes.n-uf.com/img/readme-live.png)

You press Live and send a link. Whoever opens it and joins sees your notes and your pointer, and you see theirs. The
browsers connect to each other directly. There is no server for you to run and no account to make.

[Website](https://doodl-notes.n-uf.com/#live-sharing) · [Try the demo](https://doodl-notes.n-uf.com/) ·
[Changelog](https://github.com/n-uf/doodl/blob/main/packages/doodl-notes-live/CHANGELOG.md)

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-notes-live is young and still changing. Its API is not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things. Pin an exact version, the
> same one for this package and `@n-uf/doodl-notes`, and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl-notes-live/CHANGELOG.md) before you upgrade.

## Quick start

The page has to be on `https://`, or on `localhost`. Browsers allow what Live needs only there.

### With script tags

Put these in the `<head>` of your page, in this order:

```html
<script src="https://unpkg.com/@n-uf/doodl-notes/dist/doodl-notes.js"></script>
<script type="module" src="https://unpkg.com/@n-uf/doodl-notes-live/dist/doodl-notes-live.js"></script>
```

Reload the page. The notes bar has a **Live** button now.

Use the whole address of the file, as here, also with another CDN. Live loads a second file from beside it. On jsDelivr the
short address, `https://cdn.jsdelivr.net/npm/@n-uf/doodl-notes-live`, does not lead to this script, and no button appears.

These addresses always give the newest release. To stay on one, put the same version after both names, as in
`@n-uf/doodl-notes@YY.M.R/dist/doodl-notes.js`.

You can also serve the files yourself. Live is two files that have to stay side by side: `doodl-notes-live.js`, and
`doodl-notes-room-….js`, which is loaded when a session starts.

```sh
npm install @n-uf/doodl-notes @n-uf/doodl-notes-live
cp node_modules/@n-uf/doodl-notes/dist/doodl-notes.js public/
cp node_modules/@n-uf/doodl-notes-live/dist/doodl-notes-*.js public/
```

```html
<script src="/doodl-notes.js"></script>
<script type="module" src="/doodl-notes-live.js"></script>
```

### With a bundler

```sh
npm install @n-uf/doodl-notes @n-uf/doodl-notes-live
```

```ts
import { mount } from "@n-uf/doodl-notes";
import { live } from "@n-uf/doodl-notes-live";

mount({ addons: [live()] });
```

### With React

```tsx
import { DoodlNotes } from "@n-uf/doodl-notes/react";
import { live } from "@n-uf/doodl-notes-live";

const addons = process.env.NODE_ENV === "production" ? [] : [live()];

export function Notes() {
  return <DoodlNotes addons={addons} />;
}
```

`<DoodlNotes />` is for development: a production build leaves the notes out. The condition leaves Live out of it too.

## A session, step by step

1. Press **Live** in the notes bar. In a narrow window it is in the ▾ menu.
2. Give your name and press **Start and copy link**. The notes of the page are shared, and the link is on your clipboard.
   You are the host.
3. Send the link.
4. Whoever opens it reads who invites them and what happens. They give a name and press **Join**, or **Not now**. Nothing
   connects before Join.
5. Work together. What one person adds, types, moves or deletes shows for everyone. So do pointers and clicks, and who has
   the page in front of them. A mark shows as it is drawn, moved or resized, and a comment as it is typed.
6. The bar shows who is there. Click it to see everyone, change your name, or copy the link again.
7. Click someone in that list to follow them: your page scrolls to where they are, and opens the sections and tabs they open.
   Scroll, click or press a key to stop. "Different view" next to a name says that their window is much wider or narrower than
   yours, or has other sections open.
8. Press **Leave** when you are done. The notes stay on your page.

A reload brings you back into the session by itself. The session does not need its host: everyone has all the notes, so the
others go on, and the link works for as long as someone is there.

If you had notes on the page before you joined, they stay yours. Only what you add or change from then on is shared.

## Who can see and change what

- **The link is the key.** Whoever has it can join, and can then see, change and delete all shared notes. The others cannot
  undo that. There are no accounts, no passwords and no guests who can only read. Send the link as you would send the notes.
- **A name is what someone typed.** Only "Host" is more than that: the host's browser proves it to the others.
- **The host can remove someone.** The others move to a new session with a new link, within a second or two. The one who was
  removed is not told the new link, and keeps what they have seen. Send the new link to people who have not come yet.
- **Notes carry some of the page**: the words they are on, and some text around them. On a page behind a sign-in, everyone in
  the session gets that text.
- **Pointers say where, not what.** They carry a place on the page, and no text from it. They do show which button is clicked,
  also on a keypad on the screen.
- **What you draw and type shows before it is saved**, also what you then take back. With a mark or a comment go the first words
  of the place it is on, 80 characters at most.
- **The others know which part of the page you look at**: the size of your window, how far you scrolled, and which sections and
  tabs are open. These are named by their CSS selectors, which can have an id of the page in them.
- **People in a session can see each other's IP addresses.** A direct connection works that way.

## What the public servers see

No server gets the notes. But browsers cannot find each other without help, so two kinds of public servers take part:

| Server | What it does | What it sees |
|---|---|---|
| Nostr relays, twelve public ones | Introduce the browsers to each other | The IP address of everyone who joins, and the address of your site (`https://intranet.example`, not which page). The introduction itself is encrypted with the key in the link. |
| STUN servers, Google's and Cloudflare's | Tell a browser its own address on the internet | The browser's IP address |

When the browsers are connected, notes and pointers go directly from one to the other. They are encrypted on the way, as all
WebRTC connections are. If you set a TURN server, they pass through it, still encrypted.

These servers belong to other people. As a rule a few relays are down, which is why Live asks twelve. For a product of your own,
name relays you can count on.

## Options

| Option | Script tag | What it sets |
|---|---|---|
| `relays` | `data-relays` | The Nostr relays to use in place of the public ones. On the tag, with commas between them. |
| `turn` | | TURN servers, for networks that block direct connections. A list of `{ urls, username, credential }`. |
| `privacy` | | The sentence in the start and join boxes about who sees the notes and the IP address |
| `connect` | | Another way to connect the browsers, in place of WebRTC and Nostr. For experts: see the type `Connect`. |

Everyone in a session has to have the same relays. That is so when they all open the same site.

### Your own relays

Any Nostr relay will do that takes events from everyone, without a sign-in or a fee. Live only sends short-lived events, which
a relay passes on and does not have to store.

```html
<script src="/doodl-notes.js"></script>
<script type="module" src="/doodl-notes-live.js" data-relays="wss://relay-1.example.com,wss://relay-2.example.com"></script>
```

```ts
import { mount } from "@n-uf/doodl-notes";
import { live } from "@n-uf/doodl-notes-live";

mount({ addons: [live({ relays: ["wss://relay-1.example.com", "wss://relay-2.example.com"] })] });
```

The STUN servers stay as they are.

### Strict networks

Some firewalls and VPNs block direct connections. Two people whose browsers can't connect don't see each other's changes, even
if a third person is connected to both. Each of them is told, and the list shows the other as "Not connected".

A TURN server solves that: it passes the connection on. Rent one, or run your own, and name it in code:

```ts
import { mount } from "@n-uf/doodl-notes";
import { live } from "@n-uf/doodl-notes-live";

mount({
  addons: [
    live({
      turn: [
        {
          urls: ["turn:turn.example.com:3478", "turns:turn.example.com:5349"],
          username: "notes",
          credential: "the password for this user",
        },
      ],
    }),
  ],
});
```

`urls` is one address or a list. `username` and `credential` are what your TURN server asks for. Everyone who can open your
page can read them in your code, so use credentials that expire, if your server can make them.

### Content-Security-Policy

`script-src` has to allow the scripts. `connect-src` has to allow the relays. Which public ones are used can change with
a release, so name your own and allow those:

```txt
Content-Security-Policy: script-src 'self'; connect-src 'self' wss://relay-1.example.com wss://relay-2.example.com
```

## Limits

- **About ten people.** Every browser connects to every other one, so each person more is a connection more for everyone.
- **One page.** A session is for the path it was started on. On another path of your site it waits.
- **At the same time.** Two people who are never there together don't get each other's changes. For that, send a share link or
  a file.
- **The last change wins.** When two people change the same note at the same moment, one version stays, the same one for
  everyone. What you are typing is not lost to that.
- **Tested in Chromium only**, the engine of Chrome and Edge. We have not tried a session in Firefox or Safari yet.
- **Drawing needs a mouse or a trackpad**, as in doodl-notes.
- **It works on pages that have doodl-notes and Live.** The link opens your page, nothing else.

## How it works, in short

The link has a room name and a key after the `#`. That part of an address is not sent to your web server. Each browser
that joins announces itself on the relays, under a name made from the room, in a message that only someone with the key can
read. Two browsers that find each other open a WebRTC connection and swap what they have. From then on every change goes to
everyone, with a count that tells which version of a note is the newer one, so all browsers come to the same result.

The part of Live that loads with the page is about 20 kB (gzip). The part that connects is about 59 kB, and is loaded when
a session is started or joined. It uses [Trystero](https://github.com/dmotz/trystero).

**What stays in the browser.** The tab remembers the session and its key, for a reload. The site's `localStorage` remembers
who you were in it and what you shared, without the key. The host's own key is there too. Leave deletes both keys. The rest
goes a week after the last change, the next time a page with Live is opened. Your name is kept, to suggest it again.

Every corner case is in
[how doodl-notes-live behaves, in detail](https://github.com/n-uf/doodl/blob/main/packages/doodl-notes-live/docs/behaviour.md).

## Licence

Source-available, under the [PolyForm Perimeter License 1.0.1](https://github.com/n-uf/doodl/blob/main/LICENSE). In plain
words: you can use it, change it and pass it on, for free, also at work and on commercial sites. You can't use it to offer a
product that competes with it. If you pass it on, pass on the licence and its copyright notice too. The licence text is what
counts.

`doodl-notes-room-….js` contains Trystero and noble-secp256k1, which are under the MIT licence. Their licences are at the top
of that file.

Questions and bugs: [GitHub issues](https://github.com/n-uf/doodl/issues).
