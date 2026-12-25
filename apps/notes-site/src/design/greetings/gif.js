// A GIF, written here and now: no server, no library. Pictures of flat paper need few colours, and from one picture to the
// next little changes, so each holds only the part that did. No DOM: scripts/site.test.mjs reads what it writes.

/**
 * The colours of some pictures, at most `most` of them, as red, green, blue one after the other. (Median cut over the
 * colours at 5 bits each, weighed by how often they are there.)
 * @param {readonly Uint8ClampedArray[]} pictures each as red, green, blue, opacity
 */
export function paletteOf(pictures, most = 255) {
  const seen = new Map();
  for (const data of pictures) for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3), one = seen.get(key);
    if (one) { one[0] += data[i]; one[1] += data[i + 1]; one[2] += data[i + 2]; one[3]++; } else seen.set(key, [data[i], data[i + 1], data[i + 2], 1]);
  }
  const wide = (colors) => { let axis = 0, reach = -1; for (let a = 0; a < 3; a++) { let low = 255, high = 0; for (const c of colors) { low = Math.min(low, c[a]); high = Math.max(high, c[a]); } if (high - low > reach) { reach = high - low; axis = a; } } return { axis, reach }; };
  const boxOf = (colors) => ({ colors, ...wide(colors), weight: colors.reduce((sum, c) => sum + c[3], 0) });
  const boxes = [boxOf([...seen.values()].map(([r, g, b, n]) => [r / n, g / n, b / n, n]))];
  while (boxes.length < most) {
    // The box that has the most to gain: far apart, and often there (a rare colour is a small thing, but not nothing).
    let at = -1, best = 0; boxes.forEach((box, i) => { const gain = box.colors.length > 1 ? box.reach * Math.sqrt(box.weight) : 0; if (gain > best) { best = gain; at = i; } });
    if (at < 0) break;
    const { colors, axis, weight } = boxes[at]; colors.sort((a, b) => a[axis] - b[axis]); let half = 0, cut = 0; while (cut < colors.length - 1 && half + colors[cut][3] <= weight / 2) half += colors[cut++][3];
    cut = Math.max(cut, 1); boxes.splice(at, 1, boxOf(colors.slice(0, cut)), boxOf(colors.slice(cut)));
  }
  const palette = new Uint8Array(most * 3);
  boxes.forEach(({ colors, weight }, i) => { for (let a = 0; a < 3; a++) palette[i * 3 + a] = Math.round(colors.reduce((sum, c) => sum + c[a] * c[3], 0) / weight); });
  return palette.subarray(0, boxes.length * 3);
}

/** The way from a picture to its colours' places in the palette. */
export function indexer(palette) {
  const known = new Int16Array(32768).fill(-1);
  return (data) => {
    const out = new Uint8Array(data.length / 4);
    for (let i = 0, n = 0; i < data.length; i += 4, n++) {
      const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3); let at = known[key];
      if (at < 0) { let least = Infinity; for (let p = 0; p < palette.length; p += 3) { const r = data[i] - palette[p], g = data[i + 1] - palette[p + 1], b = data[i + 2] - palette[p + 2], off = 3 * r * r + 6 * g * g + b * b; if (off < least) { least = off; at = p / 3; } } known[key] = at; }
      out[n] = at;
    }
    return out;
  };
}

/** The place in the palette that means: as it was. */
const SAME = 255;

/** Bytes that grow. */
function writer() {
  let bytes = new Uint8Array(1 << 16), length = 0;
  const room = (more) => { if (length + more <= bytes.length) return; const larger = new Uint8Array(Math.max(bytes.length * 2, length + more)); larger.set(bytes); bytes = larger; };
  return { put(...values) { room(values.length); for (const value of values) bytes[length++] = value; }, short(value) { this.put(value & 255, value >> 8); }, get length() { return length; }, patch(at, value) { bytes[at] = value & 255; bytes[at + 1] = value >> 8; }, done: () => bytes.slice(0, length) };
}

/** What LZW has seen, by the code before and the byte after. */
const table = new Uint16Array(4096 * 256);
function pack(pixels, out) {
  const CLEAR = 256, END = 257; let size = 9, next = 258, held = 0, count = 0; const block = [];
  const flush = () => { if (block.length) out.put(block.length, ...block.splice(0)); };
  const emit = (code) => { held |= code << count; count += size; while (count >= 8) { block.push(held & 255); held >>>= 8; count -= 8; if (block.length === 255) flush(); } };
  table.fill(0); out.put(8); emit(CLEAR); let before = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const key = before * 256 + pixels[i], found = table[key]; if (found) { before = found; continue; }
    emit(before); if (next === 1 << size && size < 12) size++;
    if (next < 4096) table[key] = next++; else { emit(CLEAR); table.fill(0); size = 9; next = 258; }
    before = pixels[i];
  }
  emit(before); if (next === 1 << size && size < 12) size++;
  emit(END); if (count > 0) { block.push(held & 255); } flush(); out.put(0);
}

/**
 * A film of `width` x `height` that begins again when it is over. `frame` takes a picture as places in the palette (255
 * at most, one is kept for "as it was") and how long it stands; the same picture again makes the one before stand longer.
 */
export function createGif(width, height, palette) {
  const out = writer(); let last, clock = 0, delay = 0;
  out.put(...[..."GIF89a"].map((c) => c.charCodeAt(0))); out.short(width); out.short(height); out.put(0xf7, 0, 0);
  for (let i = 0; i < 768; i++) out.put(palette[i] ?? 0);
  out.put(0x21, 0xff, 11, ...[..."NETSCAPE2.0"].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0);
  return {
    frame(pixels, milliseconds) {
      let left = 0, top = 0, right = width - 1, bottom = height - 1;
      if (last) {
        left = width; top = height; right = -1; bottom = -1;
        for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) if (pixels[i] !== last[i]) { if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; bottom = y; }
        if (right < 0) { delay += milliseconds; out.patch(clock, Math.round(delay / 10)); return; }
      }
      const w = right - left + 1, h = bottom - top + 1, part = new Uint8Array(w * h);
      for (let y = 0, n = 0; y < h; y++) for (let x = 0; x < w; x++, n++) { const i = (top + y) * width + left + x; part[n] = last && pixels[i] === last[i] ? SAME : pixels[i]; }
      delay = milliseconds; out.put(0x21, 0xf9, 4, last ? 0b101 : 0b100); clock = out.length; out.short(Math.round(delay / 10)); out.put(last ? SAME : 0, 0);
      out.put(0x2c); out.short(left); out.short(top); out.short(w); out.short(h); out.put(0); pack(part, out); last = pixels;
    },
    done() { out.put(0x3b); return out.done(); },
  };
}
