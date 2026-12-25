# How doodl-notes behaves, in detail

For people who work on `@n-uf/doodl-notes`, or who need to know exactly what it does in a corner case. The
[README](../README.md) is the guide for using it. The tests and comments in the source refer to the sections here.
(This file is not in the npm package.)

## Add it to a page

One script tag, before the page's own scripts (see "Known limits"):

```html
<script src="doodl-notes.js" data-key="Alt+Shift+D" data-theme="auto"></script>
```

It mounts at once and leaves the handle on `window.doodlNotes`. Every attribute is optional:

- `data-key`: the key that starts and ends adding notes (default `Alt+Shift+D`). `off` turns off the toggle only: the
  buttons stay, and the overlay listens for no key while idle.
- `data-keys`: `off` turns off **every** keyboard shortcut for everyone on the site: the toggle, the tool and colour
  keys and the window-level Escape. The overlay then attaches no `keydown` listener to the window or the document
  (adding starts with the Add note button, and the tooltips name no key). The keys inside the overlay's own parts, which
  act only where the person already is (Escape and Ctrl/⌘+Enter in a comment, the arrows in a menu), stay on. In code:
  `keys: false` in `mount()` and `keys={false}` on `<DoodlNotes />`. A draw session is asked for no keyboard either
  (`keyboard: false` for the core), so not even the core's undo and delete keys listen on the window while a stroke can
  be drawn. A person can turn the shortcuts off for themselves too, with the "Keyboard shortcuts" switch in the dock's
  menu (remembered per site; with `data-keys="off"` it shows as off and disabled, "Turned off by this site"). The switch
  is in the menu, which is not shown while notes are added, so a change applies from the next session.
- `data-theme`: `light`, `dark` or `auto` (default: follow the page's colour scheme preference). A person can switch
  doodl's own interface between dark and light for themselves, with the "Dark mode" switch in the dock's menu (it shows
  what is in effect; remembered per site; a press that lands on what the system, or `data-theme`, says at that moment
  clears the choice, so the notes follow it again; a system that changes by the time of day never changes a choice).
  It changes only doodl's bar, boxes, list, menu and tips: never the page, the marks'
  colours or the outline of a note's text, which follow the page.
- `data-position`: where the dock starts (`position` in `mount()` and on `<DoodlNotes />`): a corner, `bottom-right`
  (default), `bottom-left`, `top-right` or `top-left`, or `left` or `right`, where it stands upright at that side edge in
  the middle of the window's height (see "A side start" below). Any other value is `bottom-right`. It is only the
  default: where a person drops the dock is remembered per site and wins over it.

`doodl-notes.js` ships in the package as `dist/doodl-notes.js` (and as `@n-uf/doodl-notes/doodl-notes.js`). One overlay at most is
mounted on a page: including the script twice, or the script and the library, leaves the first one (and the first
`window.doodlNotes`) in place.

With a bundler, the same thing in code:

```ts
import { mount } from "@n-uf/doodl-notes";

const notes = mount({ toggleKey: "Alt+Shift+D", theme: "auto" }); // notes.unmount() takes it off again
```

In a React app (development), the component does the mounting:

```tsx
import { DoodlNotes } from "@n-uf/doodl-notes/react";

<DoodlNotes />; // once, anywhere in the tree (a Next layout is fine); renders nothing
```

### The React entry

`@n-uf/doodl-notes/react` exports `<DoodlNotes />`, which takes `mount()`'s options (`toggleKey`, `keys`, `launcher`, `position`, `theme`,
`document`, `onChange`) and `enabled` (default `true`). It loads the overlay with a dynamic `import()` and wraps
`mount()` and `unmount()` in an effect: nothing runs on the server or at build time, StrictMode's double effect and a
quick unmount mount nothing twice, and 100 mount and unmount cycles leave no listener, timer, observer or node behind
(a test checks it). Changing an option mounts the overlay again; a new `onChange` function every render does not.
`react` (18 or 19) is an optional peer dependency: the other entries need nothing of it. The entry carries
`"use client"`, so a server component (a Next layout) can render it.

**Production builds do not include the overlay.** The `import()` sits behind `process.env.NODE_ENV !== "production"`,
which every bundler replaces with a constant, so a production build keeps only the wrapper (about 0.2 kB gzip) and no
overlay code or chunk. `enabled={false}` switches it off in development; nothing switches it on in production. For
a staging build, use the script tag (`doodl-notes.js`) or call `mount()` from the main entry behind your own flag.

`lazy` (default `false`) makes it `mountLazy()` instead of `mount()`: see the next section.

### The loader

```html
<script src="/doodl-notes.loader.js" data-key="Alt+Shift+D" data-theme="auto"></script>
```

`doodl-notes.loader.js` (and `mountLazy()` from `@n-uf/doodl-notes/lazy`, the same with a dynamic `import()`) puts one button,
"Notes", where the dock will be: at the place, in the look and with the shortcuts that the site or the person chose. It takes
the attributes of `doodl-notes.js`. Nothing is asked of the network until one of these:

- The address has `#doodl=` at the start, or gets it later (`hashchange`). The fragment is taken off the address before the
  loader's script ends, so a router after it does not see it, and the overlay gets it when it is there. As with the overlay, a
  shared set is for the route it opened: when the app has gone to another one meanwhile, it is dropped.
- The address has an add-on's link (`#doodl-<name>=`). It stays there for the add-on, which gets it even when a router took it
  off meanwhile.
- The path has something in storage that the overlay would show: at the start, and after a route change (the overlay's own
  path check). Not a page whose notes were all deleted.
- The button or the toggle key is pressed. The button brings the dock; the key also starts adding, as it does when the dock is
  there. The key follows the overlay's rule for fields.
- The page calls `load()` or `importNotes()`.

A mouse over the button, or the focus on it, asks for the file ahead of the press (`<link rel="preload">`, or the `import()`),
and runs nothing. Loads are one at a time.

**The handle** (`window.doodlNotes`, or what `mountLazy()` returns) is one object from the start. Before the notes are there it
has `host`, `ready`, `isLoaded()`, `load()`, `use()`, `unmount()`, `getDocument()` (a document without notes), `getBrief()`
(empty) and `importNotes()` (which loads them, and answers with a promise). Then it gets all of the overlay's, in place, and
`importNotes()` answers at once. Add-ons given to `use()` before are put on in the order they came; one taken off before is not
put on. So `doodl-notes-anywhere.js` goes after the loader as it goes after `doodl-notes.js`. `unmount()` in the middle of a load
takes the button away, and the load puts nothing on the page.

**Which script it runs.** `doodl-notes.js` next to the loader, or the one that `data-runtime` names (relative to the loader).
Only an `http:` or `https:` address, and only one of the loader's own origin (the page's, when the loader has no address of its
own), unless the tag has `data-allow-cross-origin` (empty, or `true`). Anything else is not loaded.

**Integrity.** The build puts the SHA-384 of its `doodl-notes.js` in the loader, and the browser checks the file next to it
against that: the two files go together, from one release and unchanged. From a CDN, name the version in the address, or a
new release can reach a page as one new file and one old. `data-integrity` gives another hash (needed for a file you minified
again), and for a `data-runtime` elsewhere there is none unless you give one. `data-crossorigin` sets the script's `crossorigin`;
without it that is `anonymous` when a file of another origin than the page's has a hash to check.

**Content-Security-Policy.** `script-src` has to allow both files. A `nonce` on the loader's tag is passed on to the script it
adds and to the style element that a browser without constructed style sheets gets (for `mountLazy()`: the option `nonce`). No
`eval`, no `blob:`.

**When it fails** (no network, a policy, a wrong hash, a file that is not this `doodl-notes.js`) the button stays, a message in
an alert region says "The notes could not be loaded.", with "Try again", and the console says why. `load()` rejects, and the next
call tries again. `ready` never rejects.

## Use it

The overlay is one small bar, the **dock**, at the bottom right of the page (it can be moved, see below). It is icons
only, each one a square button with its name as its tooltip and its accessible name. From the left: the grip (six
dots) that moves it; **+** (Add note, the one filled button; its tooltip names its key); **↶** and **↷** (Undo and Redo,
see "Undo and redo"); the notes list, a list icon
with the count as a small number on it (none at 0, with an amber dot when a note is not found); **Show note text** (a
letter T, a switch with `aria-pressed`: see "A note's text on the page"); **share** (the link icon, as on the menu item of the same name: Copy share link); and
**▾** (More) for the rest. An add-on's buttons come next, and **Copy for agent** (the copy icon and the word "AI" on a tint, so it stands out as the hand-off without competing with the filled +) is always the last control of the bar, flat or standing, so the last stop of the Tab order too.

All of them are there from the start, so the bar keeps one width and one order and nothing moves when the first note
comes or the last one goes. What needs a note is greyed until there is one: it can still be reached with Tab, its name and
tooltip say why ("Show note text: no notes yet"), and a press only shows those words above the bar. In a window up to 500 px
wide the bar has the grip, +, the list, Show note text, ▾ and Copy for agent, and the ▾ menu begins with the others: Undo,
Redo, share and the add-ons' buttons (one that is on, such as a live session, stays in the bar).

**Shortcut keys are in the tooltips only.** Nothing is written under the icons. While the shortcuts are on, every button whose action has a key names it in its tooltip: "Add note (⌥⇧D)" (the toggle key as `data-key` sets it: ⌥⇧D on a Mac), "Select (V, hold ⌘)", "Box (B)", "Yellow (3)", "Done (Esc)", "Undo (⌘Z)" and "Redo (⇧⌘Z)" (Ctrl+Z, Ctrl+Shift+Z elsewhere; the same in the idle bar, where the keys work only with the focus inside the overlay). The line above the adding bar says "Esc to finish" and "hold ⌘ to select" (on a touch-only device, neither); the note box's own "esc to close" stays. `aria-keyshortcuts` carries the keys for a screen reader. With the shortcuts off (the person's "Keyboard shortcuts" switch, or the site's `data-keys="off"`) the tooltips name no key. The bar is one height, 44 px, whatever the device and the switch, and wraps under 600 px wide so Done is always reachable.

1. Press Alt+Shift+D (or "Add note"). This starts an **adding session**: the dock turns into
   the drawing bar, with the tools **Select** (an arrow; V), **Highlight** (H), **Box** (B), **Oval** (O) and **Pen** (P), in
   that order, six colour dots (1 to 6: red, orange, yellow, green, blue, purple), Undo and Redo, and **Done**, and the
   focus moves to it. Draw one mark: a pen stroke, an oval or a box. A colour you pick carries across Pen, Oval and Box;
   Highlight keeps its own (yellow to begin with), and switching to it and back restores both. The next session starts
   with the tool and colours you left (the last tool that adds a note, when the last one was Select).
2. The mark is the note: **the note is added as soon as the stroke ends** (one step of Undo, "add note N"), and its comment
   box opens beside it. The mark is **selected at once**, with its handles, so it can be moved (drag it) or resized (drag
   a handle) while the box is open; the comment box follows it, and so does the pin. Keys typed right after the mouse-up
   go into the comment, with no tool switching. **The box has no buttons**: what you type is saved as you type (a moment
   after the last key, and at once when the box closes or the page is left), and the field's own Ctrl/Cmd+Z undoes the
   text, which is saved too. Typing is not a step of the history: one Undo takes the note back, with its mark and what
   was typed in it, and Redo brings both back. Under the field is **the same row of six colour dots as an open note's
   box** (Tab reaches them after the field): a press on a dot recolours this note at once (its mark, pin, the box's frame
   and header dot, and its text when shown) and saves it like the text, without moving the caret or changing what was
   typed, and without changing the colour the dock draws the next notes with. It is part of the note's add, not a step of
   its own: one Undo takes the note back and Redo brings it with its last colour (it also works for a highlight and for
   an empty note); on a closed note a colour change is a step of its own. The box closes, and the note stays (an empty comment too: it shows as
   "(no comment)" in the list, the note's box and the agent brief), with **Escape**, **Ctrl/Cmd+Enter**, or **a click
   outside it** (a click in the dock, in the box, on the mark or on its handles is not outside). Closing puts you back to
   drawing the next one, with the same tool and colour: no need to touch the dock between notes. With a drawing tool, a
   press on the page outside the mark and its handles that is let go without a drag (about 4 px) only closes the box and
   draws nothing; a press that drags starts the next mark with that very gesture (and, with Highlight, selecting more
   text starts the next note). A tool picked meanwhile (in the dock, or with V, H, B, O or P when the focus is not in the
   comment field) is the tool of that next mark, and the box stays open: with Select a press on empty page closes the box
   and starts nothing, and with Highlight the page gets the click, and the next selection of text is the next note.
   **Done**, the toggle key, or Escape while no comment box is open, ends the session (the notes stay, with what was typed
   in them); Escape steps back one level at a time (the comment box, then the session). In
   Highlight, the mouse-up that makes a note also takes the click that follows it, so a link or a card under the
   selection does not fire. One note is one mark; a notes file with several marks in a note still loads and is drawn.
   **Select** is for the notes already there: with it on, click a note's mark to select it (a click on empty page does
   nothing to the page). Drag it to move it, drag a handle to resize it (the handles stay one size on screen, at any
   zoom of the mark); the pin follows as you drag. **Selecting a mark never opens the note's box**: click its pin (the
   numbered circle) to open it, beside the mark, with its comment and colours (the pins sit a little way out from the
   mark's corner while Select is on, clear of the top-left handle); picking another mark, or Escape, closes it. The note
   is anchored where its mark is when you let go, so it is found there again, and a change survives a reload. Escape
   deselects (a second Escape ends the session). While nothing is being added the marks never take a click: the page
   gets it. While notes are being added (also with a comment box open) a press on the page is the overlay's: with a
   drawing tool it draws (and closes the open note's box), with Select it does nothing (but close the box); the page is
   usable between sessions. With Highlight the page gets the presses, as text is selected on it (a press there closes
   the open note's box too).
   **The cursor** says which tool is on, and what a press would do. Each tool has its own, the drawing engine's
   (`getToolCursor` of `@n-uf/doodl`), in the colour chosen in the bar. Select: a blue arrow over empty page (the canvas
   covers it), `move` over a mark, the resize cursor of a handle of the selected mark (`nwse`, `nesw`, `ns`, `ew`),
   `grabbing` while a mark is moved (a resize keeps its handle's) and the pointer over a pin. Pen: a ring with a pen (the
   ink starts in the ring). Box and Oval: a cross with the shape. Highlight: a thin text beam with a marker, over the page
   itself, as nothing of the overlay covers it; the page's links, buttons and fields keep their own cursor, because a click
   there does what the page says. (Inside a web component of the page, its shadow root, only what the browser or the component
   gives a cursor keeps it: a link, a button, a field, but not a `summary` or an element with `role="button"`.) It is there only while Highlight is on (not with ⌘ held, nor after Done), from one
   constructed style sheet that is taken off again, so the page's markup is not touched and a Content-Security-Policy has
   nothing against it. The cursors are `data:` images: where the page's policy allows none (`img-src`), the browser shows its own
   crosshair or text cursor and names the blocked image in the console.
   **Hold ⌘ (Ctrl off the Mac) to act as Select** with Highlight, Box, Oval or Pen on, and let go to have the tool back (its
   colour too; the tool is not changed or stored, so the next session starts with it, not with Select). The bar shows Select
   while the key is held, and the cursor, handles and pins are Select's; the presses work as they do with the tool picked
   (a mark moves the whole note, a number moves alone, a slip under 4 px is a click, a click on a number opens its note;
   a press on a mark that is not in hand moves it anywhere on its line, and its handles work from the next press on), and a
   mark's frame and handles and its number's step out come with the press on the mark, not with the key: **nothing on the
   page moves because the key is down**. The keys of Select are not part of it: Esc does not cancel a drag while ⌘ is held,
   and Delete deletes nothing (a key with ⌘ on it is a shortcut, which the overlay leaves alone). The focus is not moved
   either: a field of the page keeps its caret (⌘A, ⌘C and ⌘V work in it), and an edit on the page goes on. The line above
   the bar and the tooltip say it ("hold ⌘ to select", "Select (V, hold ⌘)"). The key alone for about 120 ms makes the switch, so
   ⌘Z, ⌘C and other shortcuts do not flicker the bar (nor is it made while a text is being selected on the page with
   Highlight); a **press with the key on it acts at once**, also when the key went down where the page did not see it,
   and when the focus is in the comment field (the comment's text is kept). A gesture begun that way stays a Select gesture
   to its end, also if the key is let go first (and, pressed again in the middle of it, the hold goes on after it), and a
   drawing under way is never switched. With a note's box open, a press with the key on another mark
   closes the box (the note kept, as with any press outside it) and selects that mark. **After the release** the drawing
   tool is back and the mark is not in hand any more (its frame and handles are gone, and a press on it draws, as it does
   after drawing a mark); a note's box opened during the hold (a click on its number) closes with the text kept. The key's own events are
   never stopped or prevented, so the site's and the browser's ⌘ shortcuts keep working; the tool also comes back when the
   window loses the focus or the page is hidden (a key up that never arrives, as with ⌘Tab), or when a key, a pointer move
   or a press comes with no ⌘ on it. Ctrl is the key off the Mac only (on a Mac Ctrl+press is a right click, and does nothing here). It is part of the
   keyboard shortcuts: off with them (the person's switch, or `data-keys="off"`). At rest the page's own cursors are
   untouched; a pin you can drag is `grab`, the dock's grips are `grab` (then `grabbing` while dragged) and its buttons
   the pointer. While a note is being written the drawing tool's cursor is over empty page (a press there starts the next mark), `move` over the mark.
3. Click a note's numbered badge to open it: its header (grip, colour dot, "Note N", the status, and **Delete** at the
   right end, in red: at once, with an "Undo" in the status line for a few seconds), its comment and its colours. A long
   status shortens with an ellipsis (its full text is the tooltip), so it never pushes Delete out; a press on Delete is
   a click and never moves the box, and the rest of the header drags it. The focus opens on the comment, not on Delete.
   The box has no Done button: **Escape** or **a click outside it** closes it. **An open note has its mark in hand**: the
   mark shows its frame and handles, and the box sits beside it (never on it) and follows it. Drag the mark to move the
   note, a handle to resize it; that anchors the note to what it encloses or touches now, so a note that was not found
   (or whose page had changed there) is found again once its mark is moved or resized, and its status clears. A press
   on the open mark that does not drag does nothing; a press anywhere else closes the note. A closed note's mark never
   takes a press: the page keeps its clicks and links. A text highlight belongs to its words: no frame, no handles.
   **What you grab is what moves, and what belongs to it comes along**, the same in every mode:

   | You drag | What moves | Where |
   |---|---|---|
   | the **mark** | the whole note: mark, pin, text and box; it is anchored again where it lands | an open note, a mark just drawn, any mark with Select |
   | the **pin** (the number) | the number alone, to uncover what is under it; the mark and its anchor stay | at rest and while adding, with any tool |

   A mark in hand is grabbed **anywhere inside its frame**, not only on its line (a box or an oval has no fill, a pen
   mark has no inside): at rest, with Select, and with Box or Oval. With **Pen** (or Highlight) a press inside the frame, off
   the line and the handles, draws; to draw inside a mark that is in hand, press outside it first, or press Esc. A closed mark takes no press at rest.
   The Delete key does not delete an open note (its Delete button does). A press that moves under 4 px is a click, not a
   move: nothing changes and no step is added. On **touch**, a finger on a mark scrolls the page as it does anywhere
   (the mark is not dragged); the number can be dragged by touch. A mark that reaches past the window's edge is kept whole
   when it is moved (a resize cuts it at the edge); a note is anchored on the page it was opened on, so a route change
   that comes while its comment is edited puts a moved mark back.

   A click on a pin (under 4 px) still opens the note (with Select, its box). Dropped within 8 px of its default corner
   the pin snaps back there (no offset is stored). Esc during a drag puts it back. Each drag is one step of the history
   ("move mark of note N", "move pin of note N"). Hovering or focusing a pin strengthens its mark's outline (a highlight gets a little darker, so its words stay readable). Click the comment (or press Enter on it) to edit it in place: it
   becomes a field that grows with the text and, as in a new note's box, saves as you type, with no buttons. Escape,
   Ctrl/⌘+Enter or a click outside the field leaves the edit and keeps the text (while it is edited, the first Escape
   leaves the edit and the next closes the box); a click outside the box does both. Typing is not a step of Undo (the
   field has its own). Colour changes save at once. At the right end of the colour row a quiet tip (11 px, aria-hidden,
   as the field's description says it for a screen reader) names the key: "esc to close" in a new note's box, "esc to
   finish" while an opened note's text is edited. It hides when the box is too narrow for it, on touch-only devices, and
   stays with the shortcuts switched off. A note from a share link can be
   opened and read (it has Close in the place of Delete), not changed. The notes button (the list icon with the count) lists every
   note with its number, colour, the start of its comment and what is wrong with it (not found on the page, the page
   changed there). Notes the page cannot find are in that list too. **The list stays open until you close it**: with
   its × button ("Close notes list"), the notes button again, or Esc while the focus is in it. A pick, a click on the
   page, an open note, adding notes and scrolling leave it open, and it follows the notes as they change (added, deleted,
   recoloured, a new status). Picking a note scrolls to it **smoothly** (at once with reduced motion, and not at
   all when it is already fully on screen, also on a page with `scroll-behavior: smooth` of its own); its box opens
   beside the pin only when the scroll has ended (`scrollend`, or a pause in `scroll` events where a browser has none),
   so no box waits at a stale place on the way, and its mark pulses once (about 400 ms, not with reduced motion). The
   box is put clear of the list: on the other side of the pin, or beside the list, which keeps its place.
   **Deleting from the list:** each of your own notes has a trash button on its row ("Delete note N", shown on hover and
   focus, always there for Tab; a click on it does not open the note) and the header has **Delete all** ("Delete all
   notes", greyed with none of your own). Each is one step of the history with the usual message and Undo, and the list
   updates as notes go: the focus goes to the next row (the one before when the last went), or to the × when none is
   left. Notes from a share link are read-only and have no trash button.
   **Messages** (the status line above the dock) go away on their own: a plain one after about 5 s (4 s and 50 ms a word,
   at most 10 s), an error after 10 s, "Note N deleted. Undo" after 6 s, "All notes deleted. Undo" after 8 s and the
   share-link limit's "Download notes" after 10 s. The time stops while the pointer is over a message or the focus is in
   it, and runs on when both have left; a small × closes it now (so does a click on its text). A screen reader is told the
   text once. The history keeps a step after its message is gone, so Undo stays in the dock (↶) and on Ctrl/⌘+Z. The
   message slides in only when you have not asked for reduced motion.
4. Once there are notes, "Copy for agent" copies the brief to the clipboard (its icon is a check, beside "AI", for a moment, and a
   screen reader is told), and the share button copies the share link at once (see "Share by a link"; the same
   messages as the menu item, which stays). The arrow opens the rest: "Download brief (.md)", "Copy share link",
   "Download notes file (.json)", "Import notes…", "Minimize to a strip" (see below), "Delete all notes…" (at once, with an "Undo" for eight seconds) and the
   "Keyboard shortcuts" and "Dark mode" switches (the latter says "Dark mode on" or "Dark mode off" to a screen reader).
5. "Import notes…" takes such a file back (choose it, or paste the JSON), on this page or another copy of it.

**Minimize to a strip.** The menu's "Minimize to a strip" folds the idle dock to a thin strip (12 px wide, as high as the
bar) flush against the side edge of the window that the dock's corner is on (a top or bottom corner too: its left or
right edge), at the dock's height there, inside the page's own scrollbar. Its one button is named "Show notes": a click, or
Enter or Space on it, shows the dock again where it was (a standing dock stands again). It is remembered per site as `min`.
Every shortcut works as with the whole dock, with the same focus rules, and the toggle key starts adding with the whole
adding bar; Done folds it again. The marks, texts and boxes on the page do not change. Folding from the menu and showing
the dock with the strip's button are instant; Done into the strip and the toggle key out of it fold and unfold with the bar's
usual width change (200 ms, none with reduced motion). A first-contact hint waits until the dock is shown.

The first time on a site, with no notes on the page, a hint above the dock says what the overlay is for; "Got it" (or
starting a note) hides it for good on that origin.

**Undo and redo.** One history serves the whole overlay: **↶** and **↷** in the idle dock (right after +) and in the
adding bar (before Done). Each is greyed (`aria-disabled`) when there is nothing to undo or redo, and named for the step
it acts on, as its tooltip and accessible name: "Undo: delete note 3", "Redo: add note 4". A screen reader is told what
was done ("Undid: delete note 3", "Redid: add note 4"). One step each for: add a note, delete a note, delete all notes
(the "Undo" in the message after a deletion is this same step), edit a note's text on the page, change a colour, move a
pin, move or resize a mark (which also anchors a note that was not found again), move text, resize text, and import
notes. **Typing in a comment is not a step**: the field has its own undo (Ctrl/⌘+Z, saved as you type), the add of a note
takes what was typed in it with it, and undoing or redoing another step (a colour, a move) never brings an old text
back to a note that is still there; redoing an add or undoing a delete brings the note back with its latest text. Each
step updates what is saved and what is open (the box, the list, the pins, the marks). The history is **per visit**: it
is in memory, and starts empty on a reload and when a single-page app changes the path. Undo and redo work while the
notes are at rest (not while a comment box is open or a text is edited, or the import panel is open).

Keys: **Ctrl/⌘+Z** undoes, **Shift+Ctrl/⌘+Z** redoes, and **Ctrl+Y** redoes where that is not a Mac. They follow the
same rule as every other key of the overlay: while an adding session is on they act when the focus is the overlay's or
nobody's (the body); **while idle they act only when the focus is inside the overlay** (the dock, the list, a box), so a
site with a Ctrl+Z of its own on the document keeps it whenever doodl is not in use. Never when the focus is in any
field or editable element of the page or in the overlay's own comment field (there Ctrl+Z stays the text's own undo),
not on auto-repeat, and only when there is a step to undo or redo (otherwise the key goes to the page untouched).
With the shortcuts off no key is read; the buttons work. A draw session's core is given no keyboard of its own, so
there is one Ctrl+Z and it means this undo.

Two more keys with Select: **Esc** during a move or a resize cancels it (the mark goes back, nothing is saved, no step
is added, the mark stays selected); **Delete** or **Backspace** deletes the note whose mark is selected, as one step
(Undo brings it back), under the same rule: never in a field, not on auto-repeat, only with the shortcuts on.

**Moving things.** Whatever is in your way can be moved, by one model for all of it:

- **What starts a drag:** a grip (the six dots at the dock's left, and at the left of every box's header), a box's
  header, or the empty frame of a box or of the dock. **What never does:** buttons, fields, the comment text, a scroll
  area or its scrollbar, or a mark while idle (the page keeps its clicks). A press has to move about 4 px before it is a
  drag, so a click is still a click. Esc during a drag puts the piece back. Every piece stays on screen (8 px margin)
  and is put back in view when the window is resized. Only the main mouse button drags, and while a drag is on the page
  neither scrolls nor selects text. A press on a grab area does not move the focus: the caret stays in a comment field
  that is being typed in, and a drag that starts from the page moves the focus to the piece's grip, inside the overlay.
- **The dock** moves by its grip or any empty part of the bar. Dropped near a corner (within 48 px of that corner's
  16 px margin on **both** sides) it snaps to the corner; dropped anywhere else it stays where it was dropped, kept as
  the nearest corner plus an offset, so a resize keeps its place. It is remembered per site, in the overlay's settings
  key (`doodl-notes:settings`), and double-clicking the grip (or Home or Enter on it) puts it back to the default
  (`data-position`, the bottom right corner unless set). The overlay reads left to right on a right-to-left page too; the menu, the list,
  the import panel, the hint and the messages are anchored to the dock in whatever corner it is in, and open away from
  the screen's edge. With reduced motion the snap has no animation.
- **The dock stands up at a side edge.** Dragged to the left or right edge of the window (the pointer within 70 px of
  it, after 40 px of travel), the dock turns into one column and stands there, and it lies flat again when it is
  dragged more than 200 px from the edge (between the two it stays as it is, so it does not flicker). It turns while
  it is dragged, picked up by its grip (when the window's edge keeps the new form from reaching the pointer, a column
  taller than the room below it or a flat bar wider than the room beside it, it stands where the window allows and
  follows the pointer from there), and Esc puts it back as it was. In a window under 460 px wide a drag to the edge
  does not stand it up (and stores nothing that says so). Both bars do it, the idle one and
  the adding one, each by its own fit, so starting or ending a note never moves the edge it stands at or the end it is
  anchored by (the column grows towards the middle). Upright, the buttons keep their size and order, the dividers
  run across, the column is as narrow as an icon (the keys are in the tooltips), the count
  badge stays on the list button and the AI button ends the column, below the arrow and the add-ons' buttons; the arrow points
  to the middle of the page. The tip, the hint, the menu, the list, the import panel and the messages open **beside**
  the bar, towards the middle of the page, inside the window; a window under 460 px wide has no room for them, so the
  bar lies flat there. A bar that does not fit the window's height (the adding bar is about 570 px tall, the idle one
  about 380) lies flat, and stands again when there is room (the person's choice is kept, so each bar checks its own
  fit: at 500 px high the idle bar can stand while the adding one lies flat). The turn is remembered per site with the
  place, as `up: true` in the `dock` setting; a place stored without it (before the bar could stand) reads flat.
  A bar the person stood up keeps `up` when it is moved while it lies for want of room; a side start's bar, which nobody
  stood up, is then stored flat, as it is dropped. A drop that leaves it where and as it was (a small drag that snaps
  back) changes nothing that is stored.
  Double-clicking the grip, or Home or Enter on it, puts the bar back at its start: flat in the default corner, or
  standing at the default side. The arrow keys on the
  grip follow the same rule (a step that takes the bar to a side edge stands it up; one that ends beyond 200 px from it
  lays it flat); dropped near a margin a standing bar is pulled to 16 px from the edge and from its end, per axis,
  and the arrow keys never snap. The toolbar's `aria-orientation` is `vertical` while it stands. With reduced motion
  nothing animates, and the turn is instant otherwise too. On a right-to-left page left and right are the window's own.
  The flat bar is 44 px high, with the shortcuts on or off, and the minimized strip is as high.
  A note's box (a new note's field, an open note) stays clear of the standing bar, as it does of the list: it opens on
  the side of the bar with room, and follows when the bar moves.
  The column of panels is never taller than the room the bar leaves (flat: the window less the bar and the margins;
  standing: the window less the margins): in a low window (320 px and up) the menu scrolls, its first row stays
  reachable, and a row focused with the arrow keys, Home or End scrolls into view.
- **A side start.** With `data-position` (or `position`) `left` or `right` the dock stands at that edge from the first
  frame, 16 px from it, in the middle of the window's height, and every rule of a standing bar above applies, with one
  difference: **its top stays where it is.** It is centred by the idle bar's length at the first frame, and from then on
  it grows and shrinks at its lower end only (the adding bar, Done, an add-on's button that comes later, a live
  session's initials), so the grip and the buttons above a change do not move. When the longer bar does not fit below,
  it moves up by what is missing, and comes back afterwards. It is centred again, by the idle bar, only when the
  window's size changes and when it is sent back to its start. (After a start minimized the idle bar has not been seen
  yet: an adding bar opened then is centred by its own length.) Its minimized strip is in the middle of the height. In a
  window with no room for it to stand (under 460 px wide, or lower than the bar) it lies flat in the bottom corner of
  that side, its strip goes there too, and it stands again when there is room. Nothing of this is stored. Once the
  person moves the dock, their place wins; double-clicking the grip, or Home or Enter on it, brings it back to the
  middle of the side.
  In any standing bar Done and an add-on's button are as wide as an icon, so nothing moves sideways; an add-on's text
  that is longer is cut off there (its tooltip has the whole name).
- **The comment box, an open note's card, the list and the import panel** move by their header (the card and the
  comment box by their frame too). Nothing of it is stored: a box that opens beside its mark or pin keeps the move
  for as long as it is open, and the list and the import panel are placed again from the dock when they open.
- **A note's pin** (the numbered badge) can be dragged within the zone around its mark: the mark's box grown by 48 px
  on every side, and on screen, at rest and while notes are added. A click that moves under 4 px still opens the note. The offset is stored with the note
  as the optional `pin: { dx, dy }` (px from where the pin sits by default, the mark's top-left corner, in the same
  units as the marks, so it scales with them), and kept by export, import and share links. Files and links without it
  load as before, and a value that is not two sane numbers is dropped. In the shared read-only view pins do not move.
- **A note's text on the page** (the dock's **Show note text** switch, off until you turn it on, remembered per site in
  the overlay's settings, no key): each saved note's comment is shown as frameless text in the note's colour beside its
  mark (to the right of it, or below it when the page has no room), in the look of doodl's Text tool: 16 px sans-serif,
  wrapped at 220 px, with a thin (2 px) outline in the colour of the page behind it so it reads over the page's own
  text (the background colour under the text's middle: the elements there, top first, each see-through colour blended
  over the first solid one, then the body's and the root's, then the page's own canvas, white or near-black by its
  `color-scheme` or `<meta name="color-scheme">` and the system's dark mode; open shadow roots are looked into. Limits:
  a background image or gradient is not read as a colour (the next solid colour beneath counts), and an element with
  `pointer-events: none` is not seen by the hit test, so its background does not count. The colour is read again when
  the notes are laid out, and, at most every 100 ms, when `<html>` or `<body>` change an attribute (a `data-theme`, a
  class) or the system's dark mode flips; a change of `style` alone counts only if the root's or the body's
  background, the colour scheme, the meta tag or the preference changed (so a CSS variable written every frame costs
  nothing). A background in a transition is waited for, so the colour is the one it ends on. It takes no room, and the edit has it too). It is page text of the overlay, not a shape of the core. The numbered pin stays and still opens the
  card. A note with no comment (or blanks only) shows none, and neither does the note whose comment box or card is open
  (its comment is in the box). The text is above the page and the notes' marks, and below the pins at rest and with
  Select (with another tool adding, it is above the drawing layer, so a press on it is its own). A text below its mark
  that would run past the end of the page, the window or its scroller is lined up with that edge. A **click** selects the
  text (dashed bounds and four square corner handles), and a press on it is its own: while notes are added it does not
  start the next mark, and nothing outside its box takes a press. **Drag** moves it within the same zone as the pin
  (the mark's box grown by 48 px, and on screen); **drag a corner handle** to scale the font (the opposite corner stays,
  from half size to 8 times). **Double click** (or Enter on the focused text) edits the comment in place: Esc drops
  the edit, a click away (any press outside the text) or Ctrl/⌘+Enter saves it, and keys typed there are text (no tool or
  colour key acts, and, while doodl's shortcuts are on, no key reaches the page: with the person's shortcuts off the
  page's capture listeners still see the keys, as with the comment box). A route change of a single-page app does not
  end the edit: it stays open, and when it ends it is saved under the old path before the new path's notes are shown.
  The focus goes back to
  the text when the edit ends with Esc or Ctrl/⌘+Enter. The focused text is named "Note N text: <comment>" and offers
  Enter (`aria-keyshortcuts`). A move, a resize and an edit are each one step of the history. The place and size are stored with
  the note as the optional `label: { dx, dy, scale }` (the offset from the default place in the units of the marks, and
  the size factor of the font), kept by export, import and share links; files and links without it load as before, and
  a field that is not a sane number is dropped. In the shared read-only view the text is shown, and cannot be selected,
  moved or edited.
- **Keys:** with a grip focused (tab to it; `role="button"`, named "Move the notes bar" or "Move this box"), the arrow
  keys move its piece by 16 px, 64 with Shift; on the dock's grip Home and Enter put it back, and on the others Home,
  Enter and Space do nothing (and do not scroll the page). The keys, and Esc during a drag, are read only on the
  overlay's own elements, so they never reach a field of the site, and a drag adds no listener on the window or the
  document, with the shortcuts off too. Pins have no key to move them: the list is the way to them. Taking the overlay
  off (`unmount()`) in the middle of a drag cancels it: nothing is stored and no listener is left.

A note has one of six colours (red, orange, yellow, green, blue, purple), chosen in the dock before drawing or changed
in the open note. It is the optional `color` field of the note in the notes
JSON, as `#rrggbb`. A note without one (an older file, an older share link) has the default of its kind, shown the same
everywhere (the marks, the badge, the colour dots, the swatches): red for a drawing, yellow for a highlight. An explicit
colour is kept as it is, red on a highlight included, and a value that is not `#rrggbb` reads as no colour. The
colour is kept by export, import and share links. (The agent brief does not mention it.) The comment box and the open
note have their frame and focus ring in the note's colour.

To note a piece of text instead of drawing, pick the Highlight tool in the bar (or press H), select the words on the
page as you always do, and let go of the mouse: the selection becomes a **highlight note**, and the session goes on
(Done, or Escape, ends it). Nothing on the page changes while you do it but the cursor, which is the
marker's: no inline style, no cover over the text. A selection that starts or ends in a field or an editable region, or is made while
one has the focus, is never read, and the text of one in the middle of a selection is left out of it.

### Notes in scrolling panels and on fixed bars

Each note gets a placement mode when it is saved, from the ancestors of the element it is on:

- `document` (the default): the note scrolls with the page, and scrolling costs nothing.
- `scroller`: the element is inside a panel with `overflow: auto` or `scroll`. The note follows the panel's own
  scrolling and is cut off at the panel's visible edge (the innermost panel's).
- `fixed`: the element is, or is inside, a fixed or sticky element (a header). The note is `position: fixed` and is
  placed again when a scroller around the element scrolls, and when the page does if the element is sticky (a note on
  a fixed element needs nothing from the page's scroll). Its box is recorded in viewport px, and moved by the page's
  scroll when its anchor is resolved, which compares document px.

A scroll listener is added to a panel (or to the window, for a sticky element) only while a note lives there, and
removed with the last one. A highlight whose anchor is the panel itself, such as a selection across its paragraphs,
counts as in it.

In draw mode the drawing canvas covers the page, so the wheel is handed on: over a panel that can still scroll that
way, the panel scrolls, otherwise the page does. The wheel does nothing during a stroke. While a mark is moved or
resized the page may scroll: the mark stays under the pointer, and lands on what is there when it is let go.

Nothing is ever sent anywhere. The brief and the file are copied or saved when you press the button, and then it is up
to you what you paste them into.

### Notes are saved in your browser

- Notes are saved in `localStorage` as the notes JSON, under one key per path (`doodl-notes:notes:<path>`), 500 ms
  after a change (and when the page is closed or reloaded). They are restored when the overlay mounts and found again
  on the page. The saved copy never holds a `status`: that is worked out when you export.
- If storage is full or blocked, the overlay says so once, and the notes stay in memory: use "Copy for agent" or
  "Download notes" to keep them.
- Single-page apps: the path is watched with `popstate`, `hashchange` and a check of `location.pathname` every 500 ms
  while the overlay is mounted (`history` is never patched). When the path changes, the notes are saved, the notes of
  the new path are shown, and their anchors are found again. A hash route (`#/pricing`) counts as part of the path; a
  plain anchor (`#pricing`) does not.

### When the page has changed

Each note is found on the page again when it loads and after every reflow. What the overlay shows depends on how:

- `exact`: the element is where it was and says the same. The note is drawn on it.
- `text`: found again by its words (the element moved or was re-rendered). Drawn on the nearest element of the
  recorded kind and size.
- `moved`: the element is where it was, but what it says has changed. Drawn on it, with a "page changed here" tag.
- `lost`: not found. The note is **never dropped**: it is drawn dashed where it was recorded (its place in the
  document, scaled by the window width over the width it was drawn at), marked "not found" in the "Notes" list (the
  button says how many) with its comment, and still exported (with `status: "lost"`). Notes made by a newer doodl that
  this version cannot show (an unknown `kind` or `mode`) are listed there too, and written back unchanged on export.
- A note with a late anchor (an element that only exists after the page's script ran) is looked for again every
  250 ms for about 2 s before it counts as lost. After that, any change to the page that brings the element back finds
  it again by itself.
- When the window is on the other side of 640 px from the one the note was drawn in (1440 px, viewed at 390 px), the
  note carries a "drawn at 1440 px" tag, because its marks are scaled by the anchor's width, clamped to 0.5 to 2.

### Notes in something closed

A note on something that cannot be seen in the state the page is in is not drawn: its marks would lie over what is shown
in that place now. That is so (`src/visibility.ts`) when what it is on

- is in a closed `<details>` (and not in its summary);
- is not rendered, has `visibility: hidden` or no opacity, itself or by an element around it;
- is cut away by an element around it (`overflow` that is `hidden` or `clip`, `clip-path`, a wrapper or a panel with no
  height), so that less than a tenth is left. Of a drawing the part of the element it was drawn on counts.

What can be reached by scrolling is not hidden: out of the window, scrolled away in a panel, or skipped by
`content-visibility: auto` until it is near.

The nearest thing around it that can be seen (the summary; the accordion's item; the carousel) has a small button at its
top right corner: "1 note inside", "3 notes inside". Pressing it opens the section and the first of the notes, as a pick in
the list does. While you draw, or write a note, it opens the section only. Something as large as the window has no such
button (a page behind a dialog that is not there): those notes are in the list alone.

To show a note, the overlay opens what HTML itself can open: each `<details>` around it, and `hidden="until-found"` (with
the `beforematch` event, as a browser's own search does). It presses no button of the page. When the note is still hidden
then, in a widget the page opens by a script of its own, the list opens, and the note's row says "Hidden in current page
state" (its box, "Hidden now"). Open the widget, and the note is drawn.

A change is seen at once when it changes a class, `open`, `hidden` or the page's size, and when a transition or an
animation ends (within 250 ms).

### Drawings over several blocks

A drawing over several blocks (a box from one answer of an FAQ to the third), none of which holds 80 % of it, is tied to
two: the block under its top left corner (`target`) and the one under its bottom right corner (`endTarget`). Each corner
keeps to its own block, so the drawing grows and shrinks with what opens and closes between them; its line stays as wide
as it is. Across, a corner keeps its place in proportion to the block's width; down, it keeps its distance from the nearer
edge of the block. When the last block is itself in a section that is closed, the drawing ends at what is left of that
section. When it is not found, or the blocks have changed their order, the drawing is placed by the first one alone, as it
is in an older doodl-notes, which does not know `endTarget`. The field is optional; one that does not read is left out.
In the brief it is the line "Reaches to".

### Files

"Download notes file (.json)" in the dock's menu writes the notes (with each note's status at that moment); "Import notes…" reads one back, from a file
or pasted JSON, through `parseNotes`, and merges it into the notes of the current path **by note id**:

- an id that is not on the page yet is added;
- the same note (same id, comment and time) is left alone, so importing a file twice changes nothing;
- the same id with another comment or time is not imported: **your note is kept**, and the message says which;
- a file that is not a notes file (not JSON, another format, a newer version, a broken note) changes nothing, and the
  message says why. The same goes for `overlay.importNotes(text)`, which returns `{ ok, added, message }`.

Imported notes are autosaved like any other.

### Several tabs on one page

Tabs on one page share one saved copy, and they keep each other's notes: a note drawn in one tab is not lost when another
tab saves, and the other tab shows it by itself (no reload). Every save is merged with what is stored, note by note
(by the note's id), against the notes as this tab last took them in:

- a note this tab did not touch takes what is stored (a change, a deletion, or a note that is new);
- a note the stored copy did not change keeps what is here;
- when both changed the same note, each part comes from the tab that changed it: the comment, the pin, the text's place,
  and the mark with its colour and its place (these go together). A part changed in both goes to the tab that saves;
- a note changed in one tab and deleted in the other is kept as changed, so nothing you wrote is lost (a note you are
  typing in stays, with your text, even if another tab deleted it);
- the notes are in the order of the saved copy, a new note at its place in the tab's list.

What another tab saved is shown when nothing is going on here: not while you press, draw or drag, or have a note's box
open (what is typed there is never replaced). Your own saves merge at once all the same, so the other tab's work is never
overwritten meanwhile; it shows when the box closes. Undo and redo in a tab take back only what was done in that tab: the
notes another tab added or changed since stay. A tab shown again (brought to the front, or restored from the back/forward
cache) takes in what it missed, and a tab does not save again just because it took something in.

To tell a note another tab deleted from one a stale read lost, the saved copy has a list of deleted note ids (the newest
1,000, the page's note limit, with the time) next to the notes. It is kept when no notes are left, and it is never in a
downloaded file, a share link or the text for agents. A note the saved copy lacks and the list does not name as deleted is
kept and written back. A file written by an older version has no such list, so it names no deletions: a tab of an older
`@n-uf/doodl-notes` never wipes the notes of a newer one (the newer tab keeps them and writes them back with the list),
but a note deleted in the older tab comes back. Notes of a kind this version cannot show are merged and saved with the
others. If the storage is full, blocked or cleared, the tab keeps its notes and says so when it cannot save (use "Copy for
agent" or "Download notes" to keep them), and its next successful save writes them all.

What a person may notice with tabs open together: Undo of an edit on a note the other tab deleted brings the note back;
Undo of "add note" does nothing when the other tab has coloured or changed that note since (it is then not only yours);
and when two tabs save in the very same moment, one tab's edit to a note can be lost to the other's older copy (the
note itself is kept), and a note deleted in one of them can come back.

A tab looks at the saved copy only when the key of this page changes (a site that writes to other keys costs nothing) and
the text is not the one it already took in. In the open list of notes the focus stays with its note when another tab
deletes one.

What an add-on puts in from elsewhere (a live session) is saved and merged in the same way, and the add-ons of a tab
hear of what it takes in from another tab as they hear of the person's own changes. So an add-on answers a change only
when the note is not already as it wants it: one that answers every change with something new (say, the time) writes
for ever with the page open in two tabs, as each tab's copy of it hears the other's write.

### Share by a link

"Copy share link" in the dock's menu copies the page's own address plus `#doodl=` and the notes: the notes JSON (the same v1 format, no field
added or changed), with coordinates in whole px and freehand paths simplified at 1 px, deflated with the browser's
`CompressionStream("deflate-raw")` and written as base64url. A page of 20 notes (pens, ovals, boxes and highlights drawn
with the mouse) comes to about 4,000 characters.

> Anyone who opens this link sees your notes, on a page where doodl-notes is installed. Nothing is uploaded. The link
> can end up in chat logs and browser history, and scripts on the page may record the address.

A note with no comment shows as "(no comment)" in a link too. (The button's tooltip says this, and so does the message after the copy. The tooltip also names the size limit.) A link
over 8,000 characters is refused: the message names both numbers and carries a "Download notes" button (the file
export), and it goes after 10 s like the others (the file is always in the menu). A link over 6,000 characters is still copied, and the message says how
close it is to the 8,000. It carries the page's full address, query string included, so read it before you send it.

Opening a link:

- The overlay reads a `#doodl=` fragment when it mounts and removes **only that fragment** from the address, with one
  `history.replaceState` (the current state kept): the path, the query and anything before it in the fragment (`#/pricing`,
  `#pricing`) stay. `pushState` and `replaceState` are not patched. The fragment never reaches a server (browsers do
  not send it in a request or a Referer).
- **It is taken off at mount, not before.** A script that ran before the overlay (a router, analytics, session replay,
  an error reporter) has already read the full address, and so has any script of an app whose overlay mounts later:
  with the React entry the overlay loads after the app's own code, so the app has seen the link. To keep the fragment
  from scripts you control, put `doodl-notes.js` first in `<head>`, before every other script. Scripts of third parties that
  record the address are the reason the warning above says "may record".
- The notes are shown **read-only** over the page, with a bar that says so and two buttons: "Import to edit" merges
  them through the same path as "Import notes" (by note id: yours are kept), and "Close" drops them. Until then they are
  not saved and not exported, and notes you already have (the same id) are not shown twice.
- **On a phone** (touch only: drawing needs a mouse) the dock has only what reading needs while these notes are shown: the
  list, "Show note text" and ▾ (More), and the keys that draw, undo and redo do nothing; a tablet that gets a mouse has the
  whole dock at once. A number takes a tap 40 px wide. In a narrow window (up to 600 px) the bar is one
  line, and every number, with its label, is kept whole on the page; an open note keeps clear of the bar and the dock.
- A bad or oversized fragment (not base64url, not deflate data, not notes, over 8,000 characters) changes nothing, says
  so in one status line, and never throws.
- The link is read once, when the page loads. Pasting a link into a tab that is already on that page changes only
  the fragment, so the page does not reload: reload it.
- A link made on another path of the site still opens here (its notes are looked for by their anchors, and listed as not
  found when they are not on this page).

**Hash-routed apps.** A router that reads `location.hash` before the overlay's script has run sees `#/pricing#doodl=…`
and can mis-route. Put the `doodl-notes.js` tag first in `<head>`, before the router's script (or mount before the router starts): the overlay
then takes its fragment off first, and the router sees `#/pricing`. A test covers both orders.

### What the agent gets

The brief is Markdown from `buildAgentBrief`, with each note's comment, element, selector, element path, selected
text, nearby text, what was drawn, and its status as worked out at export time (`exact`, `text`, `moved` or `lost`).
The notes JSON is attached under it.

## The overlay's API

`mount(options?)` puts a shadow-DOM host on the page and returns a handle; `unmount()` removes everything it added.

- Options: `toggleKey` (a key such as `"Ctrl+."`, or `false` for none), `keys` (`false` turns every shortcut off:
  no key listener on the window or the document), `launcher` (`false` hides the dock when no notes are being added),
  `position` (where the dock starts: a corner, or `"left"` or `"right"`; see `data-position` above), `theme`, `onChange` (called after each change of the notes, and at each pause in
  the typing of a comment: a moment after the last key).
- Handle: `toggle()` (starts an adding session, or ends it), `startDrawing()`, `startHighlighting()` (the Highlight tool;
  the session goes on after each note until `stopDrawing()`, Done or Escape), `stopDrawing()`, `adding` (true while a
  session is on), `getDocument()` (the notes of the current path), `getBrief()`, `copyForAgent()`,
  `downloadBrief()`, `downloadNotes()`, `getLink()` (the share link, or `undefined` with no notes or over 8,000
  characters), `copyLink()`, `importNotes(text)`, `save()`, `unmount()`.
  `state` is `idle` (no session), `drawing`, `highlighting` (waiting for a selection) and `commenting` (inside a
  session), `importing` (the import panel is open) or `viewing` (the list of notes, or one open note, is shown).
- While idle it costs the page nothing: the host is a zero-size, click-through element, no page style is changed, no
  `history` is patched (a share link's fragment is removed with one `replaceState` at mount), the only key listener on the window is the toggle key's `keydown` (which also reads the undo and redo keys; with
  `toggleKey: false` it exists only while a session is on or there is a step to undo), and nothing runs per frame. The path check is one timer every 500 ms.
- Marks can't leave the window: they are clamped to the viewport on save. The wheel doesn't scroll during a stroke, and a
  stroke the page scrolled under is cancelled. Marks shown for Select, or beside an open box,
  follow the page as it scrolls or reflows (they are read from where the notes are placed).
- Input is a mouse or trackpad.

## Add-ons

What only some people need is not in this package: it is an add-on, with its own package and its own size.
`overlay.use(addon)` adds one (or `mount({ addons: [...] })`, or the `addons` prop of the React component) and returns
what takes it off again.

- `@n-uf/doodl-notes-live`: several people work on one page's notes at the same time.
- `doodl-notes-anywhere.js` (in this package, a file of its own: `<script src="/doodl-notes-anywhere.js"></script>` after `doodl-notes.js`): a button,
  "Use on another site", that says how to run the notes on a page that does not have them. The person copies the script
  and runs it as a snippet in the browser's developer tools; nothing is installed on the other site.

An add-on is `{ name, setup(host) }`. `host` lets it read the notes, hear what changed, put in notes from elsewhere, add
items to the dock's menu, one button to the dock (in the idle dock only, before Copy for agent: the adding bar never shows it, and in a window up to 500 px wide it is in the dock's menu unless it is `on`) and one panel above it, show an element over the page
(`host.showOverPage(content, styles)`: presses go through it, and screen readers and the focus pass it by), and say
something in the message line; nothing else of the overlay is reachable. Notes it puts in are checked like an imported file, and are not steps of the person's
undo. `host.applyNotes((notes) => ({ put, remove }))` puts them in. While the person is pressing something (they may be
dragging a mark) it waits for the release; then the function is called with the notes as they are, so make a changed note
from the one it is given. A note that is put in replaces the whole note with its `id`, not only what differs. Calls go in
one after the other, and one that still waits when the page goes to another path or is closed is dropped. Without an add-on none of
this runs. The types are `NotesAddon` and `AddonHost`. This part of the API is new and may still change.

When a comment someone wrote is changed elsewhere, the last one to write wins: the new comment is shown, the message line
offers to put their own back, and so does Undo. What they are typing at that moment stays.

For an add-on through which people work together at the same time, `host` also has:

- `onEphemeral(listener)`: the person's gesture as it goes on, a mark that is drawn (`draw`) or marks that are moved or
  resized (`transform`), from `start` over each `move` to `commit` or `cancel`. It has the tool, the colour, the marks as they
  are at that moment and the pointer, in px from the top left corner of an element of the page (`anchor`), so that it is in
  the same place in a window of another size. Without a listener none of it is worked out.
- `setPeerEphemeral(peerId, entry)`: shows such a gesture of someone else, and their pointer with the tool in hand and
  `label`. It is drawn over the page; no note is made or changed, and nothing of it can be undone. The mark they have in hand
  is faint where it was. `null` takes it away. An entry from another browser can be given as it is: it is checked, and one
  that does not read, or is on something that cannot be seen here, is not drawn.
- `getCursorDescriptor(toolId)`: the pointer of a tool as a drawing, `{ viewBox, hotspot, svg(color) }`.
- `onDraftComment(listener)`: what the person types in a comment, ten times a second at most, and `null` when they stop (two
  seconds without a key, or the field closes, after the text is saved).
- `setPeerDraftComment(peerId, draft)`: shows what someone else is typing in a note, at its pin, or in its box when that is
  open.
- `getViewportState()`: the window's size and scroll, the element in the middle of it, the sections, tabs and panels that can
  be opened with how each is, and the notes that are inside something closed.
- `applySafeDisclosure(selector, open)`: puts one of those as asked. It opens and closes a `<details>`, and presses a button
  with `aria-expanded` or a tab, and nothing that could do more: no link, no field, no button that sends a form or opens a
  menu or a dialog.

What an add-on showed goes with it when it is taken off, and when the page goes to another path.

## Reading notes without the overlay

`@n-uf/doodl-notes/format` holds the notes format and the agent brief only: `parseNotes`, `serializeNotes`,
`createNotesDocument`, `buildAgentBrief`, `isKnownSelector`, `knownSelectors` and the types. It uses no DOM and nothing of the drawing
engine at runtime, so a script, a test helper or a CLI can read notes in plain Node:

```ts
import { readFile } from "node:fs/promises";
import { buildAgentBrief, parseNotes } from "@n-uf/doodl-notes/format";

console.log(buildAgentBrief(parseNotes(await readFile("pricing.doodl-notes.json", "utf8"))));
```

`pnpm --filter @n-uf/doodl-notes brief [notes.json]` prints a brief for a file.

## Size

Gzip, minified (`pnpm --filter @n-uf/doodl-notes size`, also run by the tests):

| What | Size | Budget |
|---|---|---|
| The package code, without the drawing engine | 72.0 kB | 100 kB (the owner's decision, 2026-12-05: the tight budgets are for the core, which production apps carry, and doodl-notes is a development tool) |
| `doodl-notes.js`, with the drawing engine | 87.2 kB | 92 kB (the doodl council's follow-up ruling, 2026-12-24; the hard cap is 100 kB) |
| `doodl-notes.loader.js` | 7.1 kB | 7.5 kB (the doodl council's Wave 2 ruling, 2026-12-25), and nothing of the drawing engine in it |
| `@n-uf/doodl-notes/format` | 4.8 kB | |
| `@n-uf/doodl-notes/react` in a production build | 0.2 kB | 0.3 kB |

The sizes are computed with pako (a JavaScript port of zlib, level 9) rather than `node:zlib`, so every machine gets
the same number; Node builds that link different zlibs differ by about 130 bytes on these bundles.

The engine (`@n-uf/doodl`) is imported by name only, so what the overlay does not use is left out of `doodl-notes.js`. The
check reads that from the bundler's own list of what is in the file, and fails when a byte of the engine's polygons, text,
text markup, history, keyboard, effects, search, export or saved state is in it (`size --files` prints the list).

`doodl-notes.js` is minified twice: by esbuild, and then by terser (`scripts/minify-again.mjs`), which gives the names inside
the file out in a way that gzip packs better (95.0 kB without it). No property is renamed by either.

## Try the overlay

```sh
pnpm --filter @n-uf/doodl-notes try        # builds the fixture bundles, serves them on a free port in 5320-5329
```

It prints the URL (for example `http://127.0.0.1:5320/`): a pricing page with the script tag at the end and a global
"/" shortcut. `/spa/pricing` is a single-page app routed with `history.pushState`, `/animated.html` animates inline
styles every 16 ms, and `/?late=800` adds the Pro plan's button by script 800 ms after the page loads (a late anchor), and `/panel.html` has
a scrolling panel, a sticky header and sub-navigation, a field and an editable region, and a paragraph that reflows
(for panels, fixed bars and highlights). `/hash.html#/pricing` is a hash-routed app (`?routerfirst` loads its router before
the overlay: the share-link limit). The React fixture apps (Vite and Next, under `src/__react-fixtures__`) run with
`node scripts/react-apps.mjs vite` and `node scripts/react-apps.mjs next` (ports 5340 and 5341). The checks that drive them with real mouse, wheel and keyboard input run with
`pnpm --filter @n-uf/doodl-notes test:e2e` (they use Playwright's own Chromium; set `DOODL_CHROMIUM` to use another).

The **perf tests** (e2e tests titled `perf: ...`: the idle cost of the animated page at DPR 1 and 2) time a page that
repaints by itself, so they are skipped by `test:e2e` and do not gate pull requests. A scheduled GitHub workflow
(`.github/workflows/perf.yml`, daily and on demand) runs them. Run them locally with
`pnpm --filter @n-uf/doodl-notes test:perf` (the same setup as `test:e2e`), or run them with the rest of the e2e
tests by setting `DOODL_PERF=1` for `test:e2e`.

## Anchoring

The functions named here are the package's own (`src/anchor.ts`), not exported: a user has the overlay, which calls them.

- `createTarget` ties a note to the smallest element that holds 80 % of its box, with a CSS selector, a text quote,
  a fingerprint and facts for the brief;
- a note that is one **closed** mark (an oval, a box, or a pen loop whose ends meet) is tied to what it **encloses**
  instead, when that is one element (a loose oval around a button anchors to the button, not to its card): pass the
  marks as `shapes` (viewport px). An underline, a note of several marks, a circle around empty space and a circle
  around two buttons keep the 80 % rule;
- `spanEnds` gives the two blocks of a drawing that is over several of them (see "Drawings over several blocks");
- for a **highlight**, pass the selection's `range` instead: the anchor is the range's nearest element and the quote
  is the range's own text, read from the page's text (which holds nothing of a field or an editable region, so a
  selection that runs across one never takes its text). `resolveTargets` with `ranges: [true, …]` returns the quote's
  range too, also when the element matched;
- `resolveTargets` (and `resolveTarget` for one note) finds those anchors again after the page changes, as `exact`,
  `text`, `moved` or `lost`. Resolve every note of a page in one call: the page's text is read once and shared.

### What a target never holds

A target never holds what a person typed or chose: input values, textarea text, select options, or anything inside an
editable region. Those are skipped when reading the page's text, and attributes on form controls and editable
regions are only used when they are an id, a test attribute or an `aria-label` (an id or a test attribute inside an
editable region).

### Known limits of anchoring

Finding a note's anchor again is a best effort, and some cases give a confident wrong answer. They are known, and the first
four are covered by tests:

- **Identical blocks with identical surroundings.** When a note's selector is positional (`:nth-of-type`) and the
  page has several blocks with the same text and the same text around them (four identical cards in a row), a block
  inserted above shifts the positions, and the note resolves as `exact` on the neighbouring card. The fingerprint and
  the quote's prefix and suffix cannot tell the cards apart. A hook on the element (an id, a test attribute) avoids it.
- **Images and other blocks with no text.** A gallery of images with no text around them and no hook
  (`img:nth-of-type`) has the same problem: there is no text to check, so after an insert above the note resolves as
  `exact` on the wrong image.
- **A removed element whose text lives on.** When a quote has several occurrences, the one nearest the recorded box is
  taken rather than giving up. If the element a note was drawn on is removed but the same words appear elsewhere (a
  second "Read more" link), the note resolves as `text` on that neighbour instead of `lost`. A note is `lost` only
  when its quote occurs nowhere.
- **Quotes under three characters** are not made: the selector and fingerprint carry such a note alone.
- **The first block of a drawing over several is gone.** The drawing is listed as not found, although its last block is
  there: the first one is what its marks are measured from.

## Known limits

- **Page key listeners.** While the comment field is open, its key events are kept from the page's listeners, but a
  `keyup` or `keypress` listener the page registered on the window, in the capture phase, before the field opened still
  sees its keys. (`keydown` is covered for any listener added after the overlay mounted.)
- **A stale width.** The container the notes sit in is clipped to the page's scroll width, measured at each placement.
  When the page narrows through CSS alone (no window resize, no size change of any anchor or of the page), that width
  can be stale until the next placement.
- **A page that animates while notes are shown.** The overlay's own code costs next to nothing (no animation frame
  while idle, and a few rectangle reads four times a second on a page that changes inline styles all the time; a
  lost note, or one whose anchor has no size, adds nothing to that). The notes are canvases, though, and a page that repaints every frame makes the browser paint and composite them too:
  with 20 notes under a page that animates a marquee, headless Chromium spent tens of milliseconds more main-thread
  time over 3 seconds (it varies, and a GPU-backed browser should do better). A note on an element that the page
  itself moves by an inline style follows it within about 250 ms.
- **Panels and fixed bars.** A scroller is an element whose `overflow` is `auto` or `scroll`: one that is `hidden`
  (a carousel) is not, and `html` and `body` never are. A note is cut off at the innermost panel's edge only (a panel
  inside a panel clips to the inner one). A mark in draw mode follows the panel it was drawn in and the page, but not
  a fixed element. In draw mode the wheel
  goes to a panel along the axes that are `auto` or `scroll` only: a carousel with `overflow-y: hidden` does not take a
  vertical wheel, the page does. Ctrl and pinch wheels are left to the browser.
- **Highlights.** A highlight is found again by its words, the way a text note is, with its element as the anchor (the
  nearest element of the selection). It is up to 2000 characters, and it needs at least three that are not spaces.
  The rectangles are drawn again at every placement, so they follow a reflow; a highlight whose text is gone is listed
  as not found. A selection inside a web component's shadow tree, or in an iframe, is not seen.
- **Desktop browsers only.** Drawing needs a mouse or trackpad.
- **One document.** The overlay reads the light DOM of the page it is on. It does not look inside shadow roots, and it
  never enters iframes. A note on something inside a web component anchors to the component's host; a note on framed
  content cannot be made.
- **Your own pages only.** The overlay is added by the developer of a page. Nothing is uploaded, and the agent brief is
  only ever copied or saved by the person using it.
- **Hash routers.** The first path is read when the overlay mounts, and later route changes are caught by
  `hashchange` or the 500 ms check (so a change made with `history.pushState` shows up to half a second late). Place
  the `doodl-notes.js` tag before the app's router script, so the overlay is already watching when the router sets the
  first route. The same order matters for a share link: a router that reads the fragment before the overlay has taken
  `#doodl=…` off it can mis-route (see "Share by a link").
