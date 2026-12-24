/**
 * What others are doing with marks at this moment, drawn over the page: a stroke as it grows, a mark that is moved, and the
 * pointer with the tool in hand. An add-on brings it (`AddonHost.setPeerEphemeral`); none of it is a note.
 *
 * Each person has one element with a canvas as large as their marks and a pointer, in a layer as large as the window where
 * nothing takes a press. A gesture is said relative to an element of the page (`PeerEphemeral.anchor`), so it is placed
 * like a note is: at that element, scaled by its width. It is placed again when the page scrolls or the window changes, and
 * with each new thing that comes. The pointer glides from one place to the next, as those come a few times a second only.
 * With nobody at work there is no layer and no listener.
 */

import type { CursorDescriptor } from "@n-uf/doodl";
import type { PeerEphemeral } from "./addons";
import { elementOf } from "./anchor";
import { fitCanvas } from "./canvas";
import { el } from "./dom";
import { schema, toMarks } from "./marks";
import { inkOn } from "./palette";
import { anchorScale } from "./project";
import { marksExtent } from "./shape-geometry";
import { isHidden } from "./visibility";

export interface Peers {
  /** This is what the person `key` does now; undefined: nothing. */
  set(key: string, entry: PeerEphemeral | undefined): void;
  clear(): void;
}

interface Peer {
  entry: PeerEphemeral;
  element: HTMLElement;
  canvas: HTMLCanvasElement;
  pointer: HTMLElement;
  /** The tool and the colour the pointer is drawn for. */
  look: string;
  anchor?: Element | null;
}

/** How long what someone did fades out. */
const FADE_MS = 160;
const NS = "http://www.w3.org/2000/svg";

/**
 * A cursor of the core as an element. Its markup is read tag by tag and not given to the browser as HTML, so a page that
 * requires Trusted Types does not block it.
 */
function drawingOf(doc: Document, cursor: CursorDescriptor, color: string): SVGElement {
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  let at: Element = svg;
  for (const [, closes, tag, attributes, empty] of cursor.svg(color).matchAll(/<(\/?)([a-z]+)([^>]*?)(\/?)>/gi)) {
    if (closes) {
      at = at.parentElement ?? svg;
      continue;
    }
    const part = doc.createElementNS(NS, tag!);
    for (const [, name, value] of attributes!.matchAll(/([\w-]+)="([^"]*)"/g)) part.setAttribute(name!, value!);
    at.append(part);
    if (!empty) at = part;
  }
  return svg;
}

export function createPeers(
  doc: Document,
  root: ShadowRoot,
  host: HTMLElement,
  cursorOf: (toolId: string) => CursorDescriptor,
  /** These notes are in someone's hand now. */
  onHeld: (ids: ReadonlySet<string>) => void,
): Peers {
  const win = doc.defaultView as Window;
  const peers = new Map<string, Peer>();
  let layer: HTMLElement | undefined;
  let frame = 0;
  let held = "";

  const later = (): void => {
    frame ||= win.requestAnimationFrame(() => {
      frame = 0;
      // (The page moved under them: they go with it, and do not glide after it.)
      for (const peer of peers.values()) place(peer, false);
    });
  };
  /** Listen to the page only while there is something to keep in its place. */
  const watch = (on: boolean): void => {
    const set = on ? "addEventListener" : "removeEventListener";
    win[set]("scroll", later, { capture: true, passive: true });
    win[set]("resize", later);
  };

  function make(entry: PeerEphemeral): Peer {
    if (!layer) {
      layer = el<HTMLDivElement>(doc, "div", { className: "peers", inert: true });
      root.append(layer);
      watch(true);
    }
    const canvas = el<HTMLCanvasElement>(doc, "canvas");
    const pointer = el<HTMLDivElement>(doc, "div", { className: "pointer", hidden: true });
    const element = el<HTMLDivElement>(doc, "div", { className: "peer" }, canvas, pointer);
    layer.append(element);
    return { entry, element, canvas, pointer, look: "" };
  }

  function place(peer: Peer, glide = true): void {
    const { entry, element, canvas, pointer } = peer;
    pointer.classList.toggle("glide", glide);
    const { anchor, cursor } = entry;
    if (!peer.anchor?.isConnected) peer.anchor = elementOf(doc, anchor.selector, host);
    const rect = peer.anchor?.getBoundingClientRect();
    // (Their page is in another state than this one: nothing is drawn over what is shown here.)
    element.hidden = !rect || !rect.width || !rect.height || isHidden(peer.anchor!, [rect]);
    if (element.hidden || !rect) return;
    const scale = anchorScale(rect.width, anchor.width);
    const marks = toMarks(entry.shapes);
    const bounds = marksExtent(marks);
    canvas.hidden = !bounds;
    if (bounds) {
      const dpr = win.devicePixelRatio || 1;
      canvas.style.transform = `translate(${rect.left + bounds.x * scale}px,${rect.top + bounds.y * scale}px)`;
      const ctx = fitCanvas(canvas, bounds, scale, dpr);
      if (ctx) schema.render(ctx, marks, { scale, dpr });
    }
    if (!cursor) return void (pointer.hidden = true);
    const [x, y] = cursorOf(entry.tool).hotspot;
    pointer.style.transform = `translate(${rect.left + cursor.x * scale - x}px,${rect.top + cursor.y * scale - y}px)`;
    // (It is where it is first, and glides from there.)
    pointer.hidden = false;
  }

  function dress(peer: Peer): void {
    const { tool, color, label = "" } = peer.entry;
    const look = JSON.stringify([tool, color, label]);
    if (look === peer.look) return;
    peer.look = look;
    const name = el<HTMLSpanElement>(doc, "span", { textContent: label, hidden: !label });
    name.dir = "auto";
    peer.pointer.style.setProperty("--c", color);
    peer.pointer.style.setProperty("--c-fg", inkOn(color));
    peer.pointer.replaceChildren(drawingOf(doc, cursorOf(tool), color), name);
  }

  function drop(peer: Peer, now = false): void {
    if (now) return peer.element.remove();
    peer.element.classList.add("gone");
    win.setTimeout(() => {
      peer.element.remove();
      if (peers.size === 0) close();
    }, FADE_MS);
  }
  function close(): void {
    if (!layer) return;
    layer.remove();
    layer = undefined;
    watch(false);
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
  }
  function syncHeld(): void {
    const ids = [...peers.values()].flatMap(({ entry }) => (entry.kind === "transform" ? entry.noteIds : []));
    if (ids.join() === held) return;
    held = ids.join();
    onHeld(new Set(ids));
  }

  return {
    set(key, entry) {
      let peer = peers.get(key);
      if (!entry) {
        if (!peer) return;
        peers.delete(key);
        drop(peer);
      } else {
        if (!peer) peers.set(key, (peer = make(entry)));
        if (peer.entry.anchor.selector !== entry.anchor.selector) peer.anchor = undefined;
        peer.entry = entry;
        dress(peer);
        place(peer);
      }
      syncHeld();
    },
    clear() {
      for (const peer of peers.values()) drop(peer, true);
      peers.clear();
      close();
      syncHeld();
    },
  };
}
