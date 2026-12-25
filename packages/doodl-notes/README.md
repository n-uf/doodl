# doodl-notes

A website annotation tool you embed with one script tag.

Real-time collaboration. No backend. Notes your AI coding agent can act on.

![A web page for balloon rides with three doodl-notes on it: a red arrow, a green box around the balloon with its comment “Bigger.” open, and the highlighted word “Sunrise”; the notes panel stands at the right.](https://doodl-notes.n-uf.com/img/readme-notes.png)

You draw on a page, write what should change, and hand the notes to an AI coding agent or to a colleague. The
agent gets text it can act on: your comment, the element it is about, a selector for it, and the words on it.

[Website](https://doodl-notes.n-uf.com/) · [Try the demo](https://doodl-notes.n-uf.com/) ·
[Install page](https://doodl-notes.n-uf.com/install/) ·
[Changelog](https://github.com/n-uf/doodl/blob/main/packages/doodl-notes/CHANGELOG.md)

> [!CAUTION]
> ## Not yet stable
>
> **@n-uf/doodl-notes is young and still changing. Its API and the notes JSON are not final.**
>
> Version numbers are dates (YY.M.R), not semantic versions, so any release may break things, including
> saved notes that need converting. Pin an exact version and read the
> [CHANGELOG](https://github.com/n-uf/doodl/blob/main/packages/doodl-notes/CHANGELOG.md) before you upgrade.

## Quick start

There are three ways to add it. Pick one: a page has one notes bar, and a second one is ignored.

### With a script tag

Put this in the `<head>` of your page, before your other scripts:

```html
<script src="https://unpkg.com/@n-uf/doodl-notes/dist/doodl-notes.js"></script>
```

Reload the page. A small bar appears at the bottom right. Press **+** and draw. (In the picture above the bar stands at the
right side, and has the button of the Live add-on. Both are [options](#options).)

This address always gives the newest release. To stay on one, put its version after the name, as in
`@n-uf/doodl-notes@YY.M.R/dist/doodl-notes.js`.

You can also serve the file yourself. It is one file with everything in it. Take it from the npm package:

```sh
npm install @n-uf/doodl-notes
cp node_modules/@n-uf/doodl-notes/dist/doodl-notes.js public/
```

or download it:

```sh
curl -L -o public/doodl-notes.js https://unpkg.com/@n-uf/doodl-notes/dist/doodl-notes.js
```

and point the tag at it:

```html
<script src="/doodl-notes.js"></script>
```

### With a bundler

```sh
npm install @n-uf/doodl-notes
```

```ts
import { mount } from "@n-uf/doodl-notes";

const notes = mount();

// Later, to take it off the page again:
// notes.unmount();
```

`mount()` needs a page, so call it in the browser. To leave it out of your production site, call it only in development.

### With React

React 18 and 19, with Vite, Next.js or another bundler:

```sh
npm install @n-uf/doodl-notes
```

```tsx
import type { ReactNode } from "react";
import { DoodlNotes } from "@n-uf/doodl-notes/react";

// For example the root layout of a Next.js app. Any place in the tree will do, once.
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <DoodlNotes />
      </body>
    </html>
  );
}
```

The component is **for development**. A production build leaves the notes out and keeps about 0.2 kB. To have notes on a
staging site, use the script tag, or call `mount()` in an effect of your own.

### Loading it when it is wanted

`doodl-notes.js` is about 90 kB. Most visits to a page do not need it. The loader puts a small **Notes** button there (under
7.5 kB), and gets the rest when someone presses the button or Alt+Shift+D, opens a share link, or comes to a page with saved
notes.

- **Script tag:** put `doodl-notes.loader.js` in the same folder as `doodl-notes.js`, from the same release, and point the tag
  at it: `<script src="/doodl-notes.loader.js"></script>`. It takes the same [options](#options). From a CDN, name a version in
  the address: the loader only runs the `doodl-notes.js` it was built with.
- **Bundler:** call `mountLazy()` from `@n-uf/doodl-notes/lazy` instead of `mount()`.
- **React:** `<DoodlNotes lazy />`.

The handle is there at once, with `use`, `importNotes`, `getDocument`, `getBrief` and `unmount`. The other methods come with the
notes: wait for them with `await notes.load()`, which loads them now, or `await notes.ready`, which waits until something
does.

```ts
import { mountLazy } from "@n-uf/doodl-notes/lazy";

const notes = mountLazy({ position: "bottom-left" });

document.querySelector("#feedback")?.addEventListener("click", async () => (await notes.load()).toggle());
```

[More on the loader](https://github.com/n-uf/doodl/blob/main/packages/doodl-notes/docs/behaviour.md#the-loader): another address
for the script, a Content-Security-Policy, and what happens when it can't be loaded.

## Using it

### The bar

From left to right:

| Button | What it does |
|---|---|
| ⠿ (six dots) | Moves the bar. Drag it, or drag any empty part of the bar. |
| **+** Add note | Starts adding notes. The bar changes into the drawing bar. |
| Undo, Redo | Take back or repeat the last step: a note added, deleted, moved, resized, recoloured or imported. |
| Notes list | Lists the notes of this page, with their number. Click one to go to it. |
| **T** Show note text | Shows the comments on the page, beside the marks. |
| Share | Copies a link with the notes in it. |
| **▾** More | The menu, below. |
| **AI** Copy for agent | Copies the notes as text for a coding agent. |

In a narrow window (up to 500 px) Undo, Redo and Share move into the menu.

The menu has:

- **Download brief (.md)**: the text for the agent, as a file
- **Copy share link**: the same as the Share button
- **Download notes file (.json)** and **Import notes…**
- **Minimize to a strip**: folds the bar to a thin strip at the side of the window. Click the strip to have it back.
- **Delete all notes…**, with an Undo
- **Keyboard shortcuts** and **Dark mode**: switches for you alone, remembered for this site

### Adding notes

1. Press **+**, or Alt+Shift+D (⌥⇧D on a Mac).
2. Choose a tool and a colour, and draw. Each mark is one note.
3. Type your comment in the box that opens. It is saved as you type.
4. Draw the next mark, or press **Done** or Esc.

The tools:

| Tool | Key | Use it to |
|---|---|---|
| Select | V | Pick a mark that is there: move it, resize it, delete it |
| Highlight | H | Mark words. Select the text as you always do. |
| Box | B | Draw a rectangle |
| Oval | O | Draw an ellipse |
| Pen | P | Draw freely |

There are six colours: red, orange, yellow, green, blue and purple. Highlight keeps a colour of its own, yellow at first.
You can change a note's colour later, in its box.

### Changing notes

- **Open a note** with a click on its number. Its box has the comment, the colours and Delete. Click the comment to edit it.
- **Move or resize a note**: open it, or pick its mark with Select. Then drag the mark or one of its handles. A text
  highlight stays with its words.
- **Move only the number** when it covers something: drag it. The mark stays where it is.
- **Move the comment text** (when Show note text is on): drag it. Drag a corner to make it larger or smaller, and
  double-click to edit it.
- **While you draw**, hold ⌘ (Ctrl on Windows and Linux) to act as Select. Let go, and your tool is back.
- **The list** stays open until you close it. Each row has a delete button, and there is Delete all.

### Moving the bar

Drop the bar near a corner and it snaps there. Drop it elsewhere and it stays there. Drag it to the left or right edge
and it stands up. Double-click its six dots to put it back where it started. The place is remembered for this site.

You can drag the note boxes, the list and the panels too, by their header.

### The keyboard

| Key | What it does |
|---|---|
| Alt+Shift+D (⌥⇧D) | Start or end adding notes |
| V, H, B, O, P | Choose a tool, while adding |
| 1 to 6 | Choose a colour, while adding |
| ⌘ held (Ctrl on Windows and Linux) | Act as Select, while adding |
| Esc | One step back: close the comment, deselect, end adding |
| Ctrl+Enter or ⌘Enter | Close the comment. The text is kept. |
| Ctrl+Z or ⌘Z | Undo |
| Ctrl+Shift+Z or ⇧⌘Z, also Ctrl+Y on Windows and Linux | Redo |
| Delete or Backspace | Delete the note picked with Select |
| Arrow keys, with Shift for larger steps | Move the bar or a box, when its six dots have the focus |
| Home or Enter | Put the bar back where it started, when its six dots have the focus |

The keys do not get in the way of your page. What you type into a field of the page is never taken. While you are not
adding notes, only Alt+Shift+D works from the page, and Undo and Redo only when the focus is in the notes. Turn all of them
off with the switch in the menu, or for everyone with `data-keys="off"`.

## What the agent gets

**Copy for agent** puts Markdown on your clipboard. It begins like this:

```md
# Review notes: Pricing

- Page: https://example.com/pricing
- Exported: 2026-12-04T10:00:00Z
- Notes: 3 (1 exact, 1 text, 1 lost)

These notes were drawn on the page in the browser by a person reviewing it. Each one is a change to make. Find the element by its selector first, then by the selected text or nearby text. Where the status is lost or moved, the page has changed since the note was made, so check the match before editing.

## Note 1 of 3: drawing

> Make this button stand out

- Status: exact (found by its selector)
- Viewport: 1440 x 900 px at 2x, scrolled 1240 px
- Element: `<a>` link "Start free trial"
- Selector: `main section:nth-of-type(2) a.cta`
- Element path: `main > section:nth-of-type(2) > a.cta`
- Test attributes: `data-testid="pricing-cta"`
- Classes: `cta`
- Selected text: "Start free trial"
- Nearby text: "Pro plan · $12 a month"
- Marked: circled
- Placement: document
- Box (document px): x 612, y 1480, 216 x 48
```

The other notes follow, and then the same notes as JSON.

To hand it over, paste it into the chat with your coding agent, for example Claude Code, Codex or Cursor, in the project the
page is built from. Any agent will do: the brief is Markdown text. For many notes, choose **Download brief (.md)** in the
menu, put the file in the project, and ask the agent to work through it. Test attributes such as `data-testid` and meaningful class names in your HTML help it to find the right place in the code.

## Keeping and sharing notes

**Notes are saved in your browser**, in its `localStorage`, by themselves. Each path of a site has its own notes. They are
there after a reload. They are not in your other browsers, and clearing the site's data deletes them.

**A share link** is the page's address with the notes in it. Whoever opens it sees them, on a page that has doodl-notes.
They can read them, or press **Import to edit** to add them to their own.

- Nothing is uploaded. The notes are in the link itself, so anyone who gets the link can read them.
- Links can end up in chat logs and in the browser's history, and scripts on the page may record the address.
- The link has the page's full address, with what follows the `?`. Look at it before you send it.
- A link has at most 8,000 characters, because chat and mail programs cut longer ones. 20 notes come to about 4,000. Over
  the limit you are offered the file instead.

**A notes file** has no such limit. Choose **Download notes file (.json)**, and **Import notes…** on the other side. Notes
that are there already are kept as they are. A page can have 1,000 notes, and a file up to 2 MB can be imported.

**Live** lets several people work on the same notes at the same time, with a pointer for each. It is an add-on:
[@n-uf/doodl-notes-live](https://www.npmjs.com/package/@n-uf/doodl-notes-live).

**Several tabs** with the same page keep each other's notes. What you add in one shows in the other.

## When the page changes

A note is tied to what you drew it on: an element of the page, and the words there. When the page loads or changes, each
note is found again:

| Status | What happened | What you see |
|---|---|---|
| `exact` | The element is there and says the same | The note, on it |
| `text` | It was found by its words: the element moved or was made again | The note, on it |
| `moved` | The element is there, but says something else | The note, with "page changed here" |
| `lost` | It was not found | The note, dashed, where it was. The list says "not found". |

A lost note is never dropped. Move its mark to the right place, and it is tied to what is there.

**Closed sections.** A note in a section that is closed is not drawn over what is there now. The section has a small button
instead, such as "2 notes inside": press it to open the section and the first note. If your page opens the section with a script
of its own, open it yourself; until then the list says "Hidden in current page state".

**Drawings over several blocks** keep to the first and the last of them. A box around three questions of an FAQ grows when one
of them opens.

This is a best effort. When a page has several blocks that look and read the same, a note can end up on the wrong one. An
`id` or a `data-testid` on the element avoids that.

## Options

On the script tag, in `mount({ … })`, and as props of `<DoodlNotes />`:

| Attribute | Option | What it sets | Default |
|---|---|---|---|
| `data-key` | `toggleKey` | The key that starts and ends adding, such as `Ctrl+.`. `off` on the tag, or `false` in code, for none. | `Alt+Shift+D` |
| `data-keys` | `keys` | `off`, or `false`, turns every keyboard shortcut off, for everyone | on |
| `data-theme` | `theme` | `light`, `dark`, or `auto` to follow the system | `auto` |
| `data-position` | `position` | Where the bar starts: `bottom-right`, `bottom-left`, `top-right`, `top-left`, or `left` or `right` to stand at that side | `bottom-right` |
| | `launcher` | `false` hides the bar while no notes are being added | `true` |
| | `onChange` | A function that is called with the notes after each change | |
| | `addons` | A list of add-ons to start with | none |
| | `document` | The page's `document`, if it is not the global one | `document` |
| | `enabled` | Only for `<DoodlNotes />`: `false` turns it off in development too | `true` |
| | `lazy` | Only for `<DoodlNotes />`: `true` starts with a small button and [loads the rest when it is wanted](#loading-it-when-it-is-wanted) | `false` |

```html
<script src="/doodl-notes.js" data-key="Ctrl+." data-theme="dark" data-position="bottom-left"></script>
```

What a person chooses for themselves wins: the place of the bar, dark or light, and the shortcuts switched off.

### The handle

`mount()` returns a handle. With the script tag it is `window.doodlNotes`.

```ts
import { mount } from "@n-uf/doodl-notes";

const notes = mount({
  position: "bottom-left",
  onChange: (doc) => console.log(`${doc.notes.length} notes on ${doc.page.url}`),
});

document.querySelector("#feedback")?.addEventListener("click", () => notes.toggle());
```

| Method or field | What it does |
|---|---|
| `toggle()` | Starts adding notes, or ends it |
| `startDrawing()`, `startHighlighting()` | Start adding, with the last drawing tool or with Highlight |
| `stopDrawing()` | Ends adding, or closes what is open. The notes stay. |
| `getDocument()` | The notes of this page, as a notes document |
| `getBrief()` | The text for the agent |
| `copyForAgent()`, `copyLink()` | Copy the text, or the share link. They resolve to `true` when it was copied. |
| `getLink()` | Resolves to the share link, or to `undefined` with no notes or over the limit |
| `downloadBrief()`, `downloadNotes()` | Download the text, or the notes file |
| `importNotes(text)` | Adds the notes of a notes file. Returns `{ ok, added, message }` (the type `ImportResult`). |
| `save()` | Saves now. It happens by itself half a second after a change. |
| `use(addon)` | Puts an add-on on. Returns a function that takes it off. |
| `unmount()` | Takes everything off the page. The saved notes stay. |
| `state`, `adding` | What is going on, such as `"idle"` or `"drawing"`, and whether notes are being added |
| `host` | The element the notes live in |

There is one event, `onChange`. It comes after a note was added, changed, deleted or imported, and at each pause while a
comment is typed.

### Add-ons

**Live** is a package of its own: [@n-uf/doodl-notes-live](https://www.npmjs.com/package/@n-uf/doodl-notes-live).

**Use on another site** is a second file in this package. It adds a button that hands out the notes script, so that you can
run it on a page that does not have doodl-notes, from the browser's developer tools:

```html
<script src="https://unpkg.com/@n-uf/doodl-notes/dist/doodl-notes.js"></script>
<script src="https://unpkg.com/@n-uf/doodl-notes/dist/doodl-notes-anywhere.js"></script>
```

**Your own.** An add-on can read the notes, hear of changes, put notes in, and add a button, menu items and a panel. This one
sends the notes to a server of yours:

```ts
import { mount } from "@n-uf/doodl-notes";
import type { NotesAddon } from "@n-uf/doodl-notes";

const tracker: NotesAddon = {
  name: "tracker",
  setup(host) {
    host.setMenu([
      {
        label: "Send to our tracker",
        async run() {
          const body = JSON.stringify({ path: host.path(), notes: host.getNotes() });
          const sent = await fetch("/api/notes", { method: "POST", body }).then((answer) => answer.ok, () => false);
          host.notify(sent ? "Sent to the tracker." : "Could not send the notes.", sent ? "info" : "error");
        },
      },
    ]);
  },
};

mount({ addons: [tracker] });
```

For people who work on the notes at the same time, an add-on can also pass on, and show, what someone is drawing or typing at
the moment (`onEphemeral`, `onDraftComment` and what goes with them).

An add-on is code you trust, like any script on your page. All that it can do is in the type `AddonHost`.

## Reading notes in Node

`@n-uf/doodl-notes/format` reads notes files and makes the text for the agent. It needs no browser:

```js
import { readFile } from "node:fs/promises";
import { buildAgentBrief, parseNotes } from "@n-uf/doodl-notes/format";

const file = parseNotes(await readFile("example.com-pricing.doodl-notes.json", "utf8"));

for (const note of file.notes) console.log(note.status, note.comment);
console.log(buildAgentBrief(file));
```

`parseNotes` throws a `NotesFormatError` that says what is wrong when the text is not a notes file.

## Good to know

**Content-Security-Policy.** `script-src` has to allow the address of the script. Nothing else is needed. The tools' own
cursors are `data:` images: without `data:` in `img-src` you see the browser's own cursors, and a message in the console.
The add-on "Use on another site" reads the script again, which needs its address in `connect-src`.

**Server rendering.** Every entry can be imported on a server. `<DoodlNotes />` renders nothing there. Call `mount()` in
the browser only.

**Routers.** Notes follow the path of a single-page app, also with `#/` routes. If your router reads the address when it
starts, put the script tag before it, so that a share link's part is off the address by then.

**Shadow DOM and iframes.** The notes live in a shadow root, so your styles do not reach them, and theirs do not reach your
page. A note inside a web component is tied to the component as a whole. The contents of an iframe can't be noted.

**Scrolling panels and fixed bars.** A note in a panel that scrolls goes along with it. One on a fixed header stays there.

**Touch.** Drawing needs a mouse or a trackpad. On a phone or a tablet, the notes of a share link can be read.

**Right to left.** The notes work on right-to-left pages. Their own bar and boxes read left to right.

**Accessibility.** Every button has a name and can be reached and pressed with the keyboard, and what happens is announced
to screen readers. The bar and the boxes can be moved with the arrow keys. Drawing a mark needs a pointer. With reduced
motion set in the system, nothing slides or pulses.

**Browsers.** Every change is tested in Chromium, the engine of Chrome and Edge. In Firefox 146, and in WebKit 26.0, the
engine of Safari, we checked these by script on a Mac, in December 2026: drawing with all four tools, writing a comment, the
list, notes after a reload, and copying and opening a share link. Not checked there: downloads, moving and resizing, and
Safari itself.

**Size.** `doodl-notes.js` is about 90 kB (gzip), with the drawing engine in it. While no notes are being added it costs the
page next to nothing: no work per frame, and one look at the address every half second.

**What it reads and keeps.**

- A note holds your comment, the words it is on, some of the text around it, and facts about the element: its tag, name,
  classes, test attributes and place. It also holds the size of your window.
- It never holds what someone typed into a field, chose in a list or wrote in an editable part of the page.
- The page's address goes into the notes without its query and fragment. A share link is the full address.
- In `localStorage` it keeps the notes, under `doodl-notes:notes:` and the path, and your settings, under
  `doodl-notes:settings`. It sets no cookies. Scripts of the same site can read what is stored there.
- doodl-notes itself sends nothing: no analytics, no requests. What you copy, download or share goes where you put it.

Every corner case is in
[how doodl-notes behaves, in detail](https://github.com/n-uf/doodl/blob/main/packages/doodl-notes/docs/behaviour.md).

## What it doesn't do

- It keeps no copy of your notes for you. There is no account to find them in again.
- It does not tell anyone that you left notes. You send the link, the file or the text.
- It has no replies, assignments or "resolved", and no roles.
- It takes no screenshots.
- It does not change your code. That is up to you or your agent.
- Its interface is in English only.

## Licence

Source-available, under the [PolyForm Perimeter License 1.0.1](https://github.com/n-uf/doodl/blob/main/LICENSE). In plain
words: you can use it, change it and pass it on, for free, also at work and on commercial sites. You can't use it to offer a
product that competes with it. If you pass it on, pass on the licence and its copyright notice too. The licence text is what
counts.

doodl-notes is built on [@n-uf/doodl](https://www.npmjs.com/package/@n-uf/doodl), a drawing engine for the web.
Questions and bugs: [GitHub issues](https://github.com/n-uf/doodl/issues).
