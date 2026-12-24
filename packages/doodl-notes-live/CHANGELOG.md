# @n-uf/doodl-notes-live

## Unreleased

The first release. An add-on for `@n-uf/doodl-notes`, the website annotation tool: with it several people work on the notes of one page at the same time.

- One person presses Live, gives a name and sends a link. Whoever opens it is asked first, and nothing connects before they press Join.
- What one person adds, types, moves or deletes shows on the others' pages, and so do their pointers and clicks.
- A mark shows on the others' pages as it is drawn, moved or resized, with the tool for a pointer, and a comment as it is typed.
- Click someone in the list to follow them over the page. The first scroll, click or key of your own ends it.
- "Different view" says when someone has a much wider or narrower window or other sections open, or works on a part of the page that is not shown on yours.
- The browsers connect to each other directly. There is no server of ours, and none to run: public Nostr relays and STUN servers help the browsers find each other. You can name relays and TURN servers of your own.
- The host can remove someone: the others move to a new link. The session goes on when the host leaves.
- A reload goes back into the session.
- Two ways to add it: a script tag after the one of `doodl-notes.js`, and `live()` as an add-on in code.

The API is not final: see "Not yet stable" in the README.
