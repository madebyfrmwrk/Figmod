'use strict';
// Figmod's reader of EPS files: a PostScript interpreter that draws to SVG.
//
// An EPS file is a program in PostScript, and what it draws is known only by running it: its
// shapes are made by procedures the file defines for itself (a file from Illustrator carries
// 180 KB of them) out of PostScript's own operators. macOS has had nothing that runs
// PostScript since macOS 14 and Figma reads no EPS, so this runs the program and writes what
// it painted as SVG, which Figma does read. proxy/figmod-proxy.js has it do so for a page
// that was handed an EPS (payload/figmod.js, "import").
//
// It can only compute. No operator here opens, writes, deletes or names a file, runs a
// program or reaches a network: `file`, `run`, `deletefile` and their like are refused. A
// file is somebody else's program all the same, and can loop for ever or ask for all the
// memory there is. So what it may use is counted here (the limits below), and the proxy runs
// this as a process of its own, which it ends at a limit of time: whatever goes wrong in
// here, the proxy and Figma go on.
//
// What is not PostScript's own is said where it is: the device a file is told it is on, how
// CMYK is shown, and what the SVG is made of.

const zlib = require('zlib');
const { Worker } = require('worker_threads');

// ---- memory ----
// The bytes one file may have made for it in all: its strings, what its filters decode, the
// pixels of its images. They are kept outside the memory Node.js can put a limit on, so they
// are counted as they are asked for, and never given back to the count.
const BYTES = 1 << 30;
let spent = 0;
function spend(bytes) {
  if (!(bytes >= 0) || (spent += bytes) > BYTES) throw new PSError('VMerror');
  return bytes;
}
// Bytes gathered one at a time, as a filter decodes them: room is made as they come, twice
// as much each time, and counted as it is made.
class Gathering {
  constructor() { this.bytes = EMPTY; this.length = 0; }
  push(byte) {
    if (this.length === this.bytes.length) { const more = Buffer.alloc(this.length + spend(Math.max(64, this.length))); this.bytes.copy(more); this.bytes = more; }
    this.bytes[this.length++] = byte;
  }
  done() { return this.bytes.subarray(0, this.length); }
}
// And a watch kept on what the process holds in all, looked at as a program runs: whatever
// a program has made for it that the count above does not know of ends there, well before
// the Mac feels it, and what would run Node.js itself out of room ends as a file that asks
// for too much and not as a process that fell over.
const HELD = 3 * 2 ** 30;
const HEAP = require('v8').getHeapStatistics().heap_size_limit * 0.6;
function watch() {
  const held = process.memoryUsage();
  if (held.rss > HELD || held.heapUsed > HEAP) throw new PSError('VMerror');
}

// ---- objects ----
// Numbers, booleans and null are JavaScript's own, an integer being a number that is whole.
// A name, a string, an array, a dictionary, an operator and a file have a class each. A
// string and an array are a stretch of bytes or of items that another can share, as
// `getinterval` has it: what is put into one shows in the other. Whether one is executable
// is the object's and not the stretch's, so `cvx` and `cvlit` make another object of the same
// stretch.

class PSError extends Error {
  constructor(kind, about) {
    super(about === undefined ? kind : kind + ': ' + about);
    this.kind = kind;
  }
}
// What `exit` and `stop` throw, for the loop or the `stopped` they end to catch.
const EXIT = { signal: 'exit' };
const STOP = { signal: 'stop' };

class Name {
  constructor(text, exec) { this.text = text; this.exec = exec; }
}
// One object a name, of each kind, so that two of them are told alike by being the same.
const named = (table, exec) => (text) => {
  let name = table.get(text);
  if (!name) table.set(text, name = new Name(text, exec));
  return name;
};
const lit = named(new Map(), false);
const exe = named(new Map(), true);

class Str {
  constructor(bytes, start, length, exec) { this.bytes = bytes; this.start = start; this.length = length; this.exec = exec === true; }
  static of(text) { const bytes = Buffer.from(text, 'latin1'); return new Str(bytes, 0, bytes.length); }
  toString() { return this.bytes.latin1Slice(this.start, this.start + this.length); }
  slice() { return this.bytes.subarray(this.start, this.start + this.length); }
}

class Arr {
  constructor(items, exec, start, length) {
    this.items = items;
    this.start = start === undefined ? 0 : start;
    this.length = length === undefined ? items.length : length;
    this.exec = exec === true;
  }
  list() { return this.items.slice(this.start, this.start + this.length); }
}

class Dict {
  constructor() { this.map = new Map(); }
}

class Op {
  constructor(text, run) { this.text = text; this.run = run; }
}

class Mark {}
const MARK = new Mark();

class Save {
  constructor(depth) { this.depth = depth; }
}

// A graphics state kept in an object of the program's (`gstate`).
class Kept {
  constructor(state) { this.state = state; }
}

// How a dictionary keys what it is given: a name and a string by their characters, which
// PostScript holds to be one key, and anything else by itself.
// A name has only so many characters, and a string that long cannot be a key: a string of
// megabytes made a name for good, a million times over, is memory nothing here counts.
const keyOf = (key) => {
  if (key instanceof Name) return key.text;
  if (!(key instanceof Str)) return key;
  if (key.length > NAME) throw new PSError('limitcheck', 'a name too long');
  return key.toString();
};

// ---- files ----
// What a program reads from: the file itself, a string, or what a filter made of either.
// Every one is bytes in memory.

const EMPTY = Buffer.alloc(0);

class Source {
  constructor(buffer, start, end) {
    this.buffer = buffer;
    this.at = start === undefined ? 0 : start;
    this.end = end === undefined ? buffer.length : end;
    this.exec = false;
  }
  read() { return this.at < this.end ? this.buffer[this.at++] : -1; }
  peek() { return this.at < this.end ? this.buffer[this.at] : -1; }
  rest() { const rest = this.buffer.subarray(this.at, this.end); this.at = this.end; return rest; }
}

// What a filter gives: the data another source holds, decoded. Nothing is decoded until it is
// first read, since a program makes a filter where it likes and reads from it later, with
// more of the program between the two; then all of it is, and the source it read from is
// left just past the data, where the program expects to go on.
class Decoded extends Source {
  constructor(decode) {
    super(EMPTY);
    const open = () => {
      for (const name of ['buffer', 'at', 'end']) delete this[name];
      this.buffer = EMPTY; this.at = this.end = 0;
      const data = decode();
      this.buffer = data; this.end = data.length; this.channels = data.channels;
    };
    for (const name of ['buffer', 'at', 'end']) Object.defineProperty(this, name, { configurable: true, enumerable: true, get() { open(); return this[name]; }, set(v) { open(); this[name] = v; } });
  }
}

// Data that a procedure of the program's hands out a piece at a time, until it hands out an
// empty one. A filter that reads it byte by byte has the procedure asked only as each piece
// runs out, and so not once more than the data needs: asked again after the data's end, the
// procedure would take what follows it in the file. Whatever reads it whole has it all asked for.
class Pulled extends Source {
  constructor(pull) {
    super(EMPTY);
    let piece = EMPTY, at = 0, over = false;
    const more = () => { if (over) return false; piece = pull(); at = 0; over = !piece.length; return !over; };
    this.read = () => (at < piece.length || more() ? piece[at++] : -1);
    this.peek = () => (at < piece.length || more() ? piece[at] : -1);
    const whole = () => {
      for (const name of ['buffer', 'at', 'end']) delete this[name];
      const parts = [piece.subarray(at)];
      while (more()) { spend(piece.length); parts.push(piece); }
      this.buffer = Buffer.concat(parts); this.at = 0; this.end = this.buffer.length;
      delete this.read; delete this.peek;
    };
    for (const name of ['buffer', 'at', 'end']) Object.defineProperty(this, name, { configurable: true, enumerable: true, get() { whole(); return this[name]; }, set(v) { whole(); this[name] = v; } });
  }
}

// Somewhere to write that keeps nothing: a program's messages.
class Sink {
  constructor() { this.exec = false; }
}

const HEX = new Int8Array(256).fill(-1);
for (let i = 0; i < 16; i++) HEX['0123456789abcdef'.charCodeAt(i)] = HEX['0123456789ABCDEF'.charCodeAt(i)] = i;

const FILTERS = Object.assign(Object.create(null), {
  ASCIIHexDecode(source) {
    const out = new Gathering();
    let high = -1;
    for (let c; (c = source.read()) >= 0 && c !== 62;) {
      const digit = HEX[c];
      if (digit < 0) continue;
      if (high < 0) high = digit; else { out.push(high << 4 | digit); high = -1; }
    }
    if (high >= 0) out.push(high << 4);
    return out.done();
  },
  ASCII85Decode(source) {
    const out = new Gathering();
    let group = 0, count = 0;
    for (let c; (c = source.read()) >= 0;) {
      if (c === 126) { if (source.peek() === 62) source.read(); break; }
      if (c === 122 && count === 0) { for (let i = 0; i < 4; i++) out.push(0); continue; }
      if (c < 33 || c > 117) continue;
      group = group * 85 + (c - 33);
      if (++count === 5) {
        for (let i = 24; i >= 0; i -= 8) out.push(group >>> i & 255);
        group = count = 0;
      }
    }
    if (count > 1) {
      for (let i = count; i < 5; i++) group = group * 85 + 84;
      for (let i = 0; i < count - 1; i++) out.push(group >>> 24 - 8 * i & 255);
    }
    return out.done();
  },
  RunLengthDecode(source) {
    const out = new Gathering();
    for (let n; (n = source.read()) >= 0 && n !== 128;) {
      if (n < 128) for (let i = 0; i <= n; i++) out.push(source.read());
      else { const c = source.read(); for (let i = 257 - n; i > 0; i--) out.push(c); }
    }
    return out.done();
  },
  // The data ends where its own stream does, which the inflating finds: the file is left there.
  FlateDecode(source) {
    let inflated;
    try {
      inflated = zlib.inflateSync(source.buffer.subarray(source.at, source.end), { info: true, maxOutputLength: Math.max(1, BYTES - spent) });
    } catch (e) {
      // What would not fit is as good as taken: nothing more is to be had after it, and so
      // it is not tried again and again.
      if (e && e.code === 'ERR_BUFFER_TOO_LARGE') spend(BYTES);
      throw new PSError('ioerror', 'data that does not inflate');
    }
    spend(inflated.buffer.length);
    source.at += inflated.engine.bytesWritten;
    return inflated.buffer;
  },
  // A JPEG is handed on as it is, to be the picture it already is: only where it ends is
  // found, by its own markers.
  DCTDecode(source) {
    const b = source.buffer, from = source.at;
    let at = from, channels = 3;
    if (b[at] !== 0xff || b[at + 1] !== 0xd8) throw new PSError('ioerror', 'not a JPEG');
    at += 2;
    while (at + 2 <= source.end) {
      if (b[at] !== 0xff) { at++; continue; }
      const marker = b[at + 1];
      if (marker === 0xd9) { at += 2; break; }
      if (marker === 0xff || marker === 0 || (marker >= 0xd0 && marker <= 0xd7) || marker === 1) { at += marker === 0xff ? 1 : 2; continue; }
      if (at + 4 > source.end) { at = source.end; break; }
      const length = b.readUInt16BE(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) channels = b[at + 9];
      at += 2 + length;
      if (marker === 0xda) { while (at + 1 < source.end && !(b[at] === 0xff && b[at + 1] !== 0 && !(b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7))) at++; }
    }
    source.at = Math.min(at, source.end);
    const jpeg = Buffer.from(b.subarray(from, source.at));
    spend(jpeg.length);
    jpeg.jpeg = true;
    jpeg.channels = channels;
    return jpeg;
  },
  LZWDecode(source) {
    const out = new Gathering();
    let table = [], width = 9, bits = 0, held = 0, last = null;
    const reset = () => { table = []; for (let i = 0; i < 256; i++) table.push([i]); table.push(null, null); width = 9; last = null; };
    reset();
    for (;;) {
      while (held < width) { const c = source.read(); if (c < 0) return out.done(); bits = (bits << 8 | c) >>> 0; held += 8; }
      const code = bits >>> held - width & (1 << width) - 1;
      held -= width;
      bits &= (1 << held) - 1;
      if (code === 257) break;
      if (code === 256) { reset(); continue; }
      let entry;
      if (code < table.length) entry = table[code];
      else if (last) entry = last.concat(last[0]);
      else break;
      for (let i = 0; i < entry.length; i++) out.push(entry[i]);
      if (last && table.length < 4096) table.push(last.concat(entry[0]));
      last = entry;
      if (table.length + 1 >= 1 << width && width < 12) width++;
    }
    return out.done();
  },
});

// The bytes of a source up to a marker (SubFileDecode): a count of nothing ends before the
// marker's first showing, a count of some after that many of it, and with no marker the
// count is of bytes.
function upTo(source, count, marker) {
  const from = source.at;
  let end = source.end, next = source.end;
  if (!marker.length) end = next = Math.min(source.end, from + count);
  else {
    let found = from - 1;
    for (let n = Math.max(count, 1); n > 0 && found !== -1; n--) found = source.buffer.indexOf(marker, found + 1);
    if (found !== -1 && found + marker.length <= source.end) {
      next = found + marker.length;
      end = count ? next : found;
    }
  }
  source.at = next;
  return new Source(source.buffer, from, end);
}

// ---- the scanner ----
// Takes one object's worth of characters from a source: a number, a name, a string, or a
// whole procedure. After a name or a number it takes the one white-space character that ends
// it, as PostScript has it, so that data a program reads from its own file begins where the
// program expects.

const WHITE = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WHITE[c] = 1;
const SPECIAL = new Uint8Array(256);
for (const c of '()<>[]{}/%') SPECIAL[c.charCodeAt(0)] = 1;
const END = { end: true };
const CLOSE = { close: true };

function numeric(text) {
  const c = text.charCodeAt(0);
  if (!(c >= 48 && c <= 57) && c !== 43 && c !== 45 && c !== 46) return null;
  if (/^[+-]?\d+$/.test(text)) return parseInt(text, 10);
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text)) return parseFloat(text);
  const radix = /^(\d\d?)#([0-9a-zA-Z]+)$/.exec(text);
  if (radix && +radix[1] >= 2 && +radix[1] <= 36) {
    const n = parseInt(radix[2], +radix[1]);
    if (!Number.isNaN(n)) return n > 0x7fffffff ? n - 0x100000000 : n;
  }
  return null;
}

function word(source, first) {
  let text = first < 0 ? '' : String.fromCharCode(first);
  for (;;) {
    const c = source.peek();
    if (c < 0 || SPECIAL[c]) break;
    source.read();
    if (WHITE[c]) {
      if (c === 13 && source.peek() === 10) source.read();
      break;
    }
    if (text.length >= NAME) throw new PSError('limitcheck', 'a name too long');
    text += String.fromCharCode(c);
  }
  return text;
}

function quoted(source) {
  const out = new Gathering();
  let depth = 1;
  for (;;) {
    let c = source.read();
    if (c < 0) throw new PSError('syntaxerror', 'a string with no end');
    if (c === 40) depth++;
    else if (c === 41) { if (--depth === 0) break; }
    else if (c === 13) { if (source.peek() === 10) source.read(); c = 10; }
    else if (c === 92) {
      c = source.read();
      if (c >= 48 && c <= 55) {
        let value = c - 48;
        for (let i = 0; i < 2; i++) {
          const d = source.peek();
          if (d < 48 || d > 55) break;
          source.read();
          value = value * 8 + d - 48;
        }
        c = value & 255;
      } else if (c === 110) c = 10;
      else if (c === 114) c = 13;
      else if (c === 116) c = 9;
      else if (c === 98) c = 8;
      else if (c === 102) c = 12;
      else if (c === 13) { if (source.peek() === 10) source.read(); continue; }
      else if (c === 10) continue;
      else if (c < 0) throw new PSError('syntaxerror', 'a string with no end');
    }
    out.push(c);
  }
  const bytes = out.done();
  return new Str(bytes, 0, bytes.length);
}

// `find` is how a name written with two slashes is looked up as it is read.
function scan(source, find) {
  let c = source.read();
  for (;;) {
    if (c < 0) return END;
    if (WHITE[c]) { c = source.read(); continue; }
    if (c !== 37) break;
    do c = source.read(); while (c >= 0 && c !== 10 && c !== 13);
  }
  switch (c) {
    case 40: return quoted(source);
    case 41: throw new PSError('syntaxerror', 'a ) with no string');
    case 60: {
      const next = source.peek();
      if (next === 60) { source.read(); return exe('<<'); }
      if (next === 126) { source.read(); const bytes = FILTERS.ASCII85Decode(source); return new Str(bytes, 0, bytes.length); }
      const bytes = FILTERS.ASCIIHexDecode(source);
      return new Str(bytes, 0, bytes.length);
    }
    case 62:
      if (source.peek() !== 62) throw new PSError('syntaxerror', 'a > by itself');
      source.read();
      return exe('>>');
    case 91: return exe('[');
    case 93: return exe(']');
    case 123: {
      const items = [];
      for (;;) {
        const item = scan(source, find);
        if (item === CLOSE) break;
        if (item === END) throw new PSError('syntaxerror', 'a procedure with no end');
        items.push(item);
      }
      return new Arr(items, true);
    }
    case 125: return CLOSE;
    case 47: {
      if (source.peek() !== 47) return lit(word(source, -1));
      source.read();
      const text = word(source, -1), value = find(text);
      if (value === undefined) throw new PSError('undefined', text);
      return value;
    }
    default: {
      const text = word(source, c), number = numeric(text);
      return number === null ? exe(text) : number;
    }
  }
}

// ---- matrices ----
// A matrix is six numbers, [a b c d e f], and takes a point (x, y) to (ax + cy + e,
// bx + dy + f). `times(m, n)` is m and then n.

const IDENTITY = [1, 0, 0, 1, 0, 0];
const times = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
function inverse(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) throw new PSError('undefinedresult');
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

// ---- colour ----
// CMYK as Illustrator shows it on a screen, which is how whoever made a file saw it: by the
// press profile Adobe's applications assume in North America, US Web Coated (SWOP) v2, and
// not by taking each ink from white, which gives colours brighter than any ink is. A profile
// is megabytes of a press's measurements. This is a table of what it gives on a grid of seven
// steps of each ink, 2,401 colours, with what lies between them worked out from the corners
// round it. The table was made on a Mac that has Adobe's profile, by macOS's own colour
// management: to sRGB, relative colorimetric with black point compensation, the paper taken
// for white, and what a screen cannot show cut off. Against Adobe's own figures for the pure
// inks and their pairs it is within a few levels of 255, but for red's green and yellow's
// blue, which Adobe's applications lift a little and this leaves at the gamut's edge.
const CMYK_SIDE = 7;
const CMYK_TABLE = Buffer.from(
  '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' +
  'AAAA',
  'base64',
);
function cmyk(c, m, y, k) {
  const at = [c, m, y, k].map((v) => v * (CMYK_SIDE - 1)), low = at.map((v) => Math.min(CMYK_SIDE - 2, Math.floor(v))), part = at.map((v, i) => v - low[i]), rgb = [0, 0, 0];
  for (let corner = 0; corner < 16; corner++) {
    let weight = 1, index = 0;
    for (let ink = 0; ink < 4; ink++) { const up = corner >> ink & 1; weight *= up ? part[ink] : 1 - part[ink]; index = index * CMYK_SIDE + low[ink] + up; }
    if (weight) for (let i = 0; i < 3; i++) rgb[i] += weight * CMYK_TABLE[index * 3 + i];
  }
  return [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
}

const unit = (v) => (v > 0 ? (v > 1 ? 1 : v) : 0);
const hex = (rgb) => '#' + rgb.map((v) => Math.round(unit(v) * 255).toString(16).padStart(2, '0')).join('');

// ---- encodings ----
// The two character sets every interpreter has, as the names of their 256 glyphs.

const ASCII = 'space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash ' +
  'zero one two three four five six seven eight nine colon semicolon less equal greater question at ' +
  'A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft ' +
  'a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde';
function encoding(upper) {
  const names = new Array(256).fill('.notdef');
  ASCII.split(' ').forEach((name, i) => { names[32 + i] = name; });
  for (const code in upper) upper[code].split(' ').forEach((name, i) => { names[+code + i] = name; });
  return names;
}
const STANDARD_ENCODING = encoding({
  161: 'exclamdown cent sterling fraction yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft guilsinglright fi fl',
  177: 'endash dagger daggerdbl periodcentered', 182: 'paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis perthousand',
  191: 'questiondown', 193: 'grave acute circumflex tilde macron breve dotaccent dieresis', 202: 'ring cedilla', 205: 'hungarumlaut ogonek caron emdash',
  225: 'AE', 227: 'ordfeminine', 232: 'Lslash Oslash OE ordmasculine', 241: 'ae', 245: 'dotlessi', 248: 'lslash oslash oe germandbls',
});
const LATIN1_ENCODING = encoding({
  45: 'minus', 144: 'dotlessi grave acute circumflex tilde macron breve dotaccent dieresis', 154: 'ring cedilla', 157: 'hungarumlaut ogonek caron',
  160: 'space exclamdown cent sterling currency yen brokenbar section dieresis copyright ordfeminine guillemotleft logicalnot hyphen registered macron ' +
    'degree plusminus twosuperior threesuperior acute mu paragraph periodcentered cedilla onesuperior ordmasculine guillemotright onequarter onehalf threequarters questiondown ' +
    'Agrave Aacute Acircumflex Atilde Adieresis Aring AE Ccedilla Egrave Eacute Ecircumflex Edieresis Igrave Iacute Icircumflex Idieresis ' +
    'Eth Ntilde Ograve Oacute Ocircumflex Otilde Odieresis multiply Oslash Ugrave Uacute Ucircumflex Udieresis Yacute Thorn germandbls ' +
    'agrave aacute acircumflex atilde adieresis aring ae ccedilla egrave eacute ecircumflex edieresis igrave iacute icircumflex idieresis ' +
    'eth ntilde ograve oacute ocircumflex otilde odieresis divide oslash ugrave uacute ucircumflex udieresis yacute thorn ydieresis',
});

// ---- the interpreter ----
// `page` is what paints (the writer below), and `notes` what is told of a file's parts that
// were left out.

// What one file may use: the operators it may run, by which a program that never ends is
// ended here too, short of the time the proxy allows; how deep its stacks may go and how long
// a string, an array and a path may be, which are the limits PostScript's own interpreters
// have, with room; and how many shapes it may paint.
const TICKS = 5e8;
const DEPTH = 500000;
const NESTED = 10000;
const LENGTH = 1 << 24;
const PATH = 1000000;
const SHAPES = 300000;
const PIXELS = 1 << 26;
const TILES = 400;
// How long a name may be, and how many clips may lie one inside another.
const NAME = 1024;
const CLIPS = 1000;
// The characters of SVG a file may come to.
const WRITTEN = 1e8;
// The steps one letter's outline may take to read.
const GLYPH = 200000;

function machine(page, notes) {
  // The operand stack. What is popped stays where it was until something is pushed over it,
  // so that an operator which fails gives back what it took: a program that catches an error
  // counts on finding its operands there.
  const stack = [];
  let sp = 0;
  const push = (v) => { if (sp >= DEPTH) throw new PSError('stackoverflow'); stack[sp++] = v; };
  const pop = () => { if (sp === 0) throw new PSError('stackunderflow'); return stack[--sp]; };
  const typed = (test) => () => { const v = pop(); if (!test(v)) throw new PSError('typecheck'); return v; };
  const number = typed((v) => typeof v === 'number');
  const boolean = typed((v) => typeof v === 'boolean');
  const array = typed((v) => v instanceof Arr);
  const dictionary = typed((v) => v instanceof Dict);
  const string = typed((v) => v instanceof Str);
  const source = typed((v) => v instanceof Source);
  // A name or a string, as its characters.
  const characters = () => { const v = pop(); if (v instanceof Name || v instanceof Str) return keyOf(v); throw new PSError('typecheck'); };
  const numbers = (n) => { const out = new Array(n); for (let i = n - 1; i >= 0; i--) out[i] = number(); return out; };

  const systemdict = new Dict(), globaldict = new Dict(), userdict = new Dict();
  const dicts = [systemdict, globaldict, userdict];
  const set = (name, value) => { systemdict.map.set(name, value); };
  const op = (name, run) => set(name, new Op(name, run));
  const listed = (items) => new Arr(items);
  const table = (entries) => { const dict = new Dict(); for (const name in entries) dict.map.set(name, entries[name]); return dict; };

  function find(text) {
    for (let i = dicts.length - 1; i >= 0; i--) {
      const value = dicts[i].map.get(text);
      if (value !== undefined) return value;
    }
    return undefined;
  }

  // ---- execution ----
  // An object that is met is executed: a name is looked up and its value executed, an
  // operator run, anything else pushed. A procedure that is met is pushed too, and run only
  // as a name's value or by `exec` and the operators that take one (invoke).

  let ticks = 0, looked = 0;
  const files = [];
  // What running costs a program: one for each thing it runs, and more for what makes much
  // at a stroke, so that neither a loop of little things nor a few great ones goes on and
  // on. And what the process holds is looked at every so often along the way.
  const charge = (cost) => { if ((ticks += cost) > TICKS) throw new PSError('timeout'); if (ticks >= looked) { looked = ticks + 65536; watch(); } };
  const tick = () => charge(1);

  function call(operator) {
    tick();
    if (sp > DEPTH) throw new PSError('stackoverflow');
    const base = sp;
    try {
      operator.run();
    } catch (e) {
      // What an operator was given that it could not take, and did not foresee, is the
      // program's error as much as what it did foresee: a program that tries a thing and
      // goes another way where it fails is to find that it failed.
      const error = e instanceof TypeError || (e instanceof RangeError && !/call stack/i.test(e.message)) ? new PSError(e instanceof TypeError ? 'typecheck' : 'rangecheck') : e;
      if (error instanceof PSError && error.command === undefined) { error.command = operator.text; sp = base; }
      throw error;
    }
  }

  function exec(o) {
    if (o instanceof Op) return call(o);
    if (o instanceof Name) {
      if (!o.exec) return push(o);
      const value = find(o.text);
      if (value === undefined) { const e = new PSError('undefined', o.text); e.command = o.text; throw e; }
      return invoke(value);
    }
    if (o instanceof Str && o.exec) return run(new Source(o.bytes, o.start, o.start + o.length));
    if (o instanceof Source && o.exec) return run(o);
    return push(o);
  }

  // Counted, as an operator is: a loop whose body is nothing still runs it each time round.
  function invoke(o) {
    tick();
    if (!(o instanceof Arr) || !o.exec) return exec(o);
    const items = o.items;
    for (let i = o.start, end = o.start + o.length; i < end; i++) {
      const item = items[i];
      if (typeof item === 'number' || item instanceof Arr) stack[sp++] = item; else exec(item);
    }
    if (sp > DEPTH) throw new PSError('stackoverflow');
    return undefined;
  }

  function run(from) {
    files.push(from);
    try {
      for (;;) {
        const token = scan(from, find);
        if (token === END) break;
        if (token === CLOSE) throw new PSError('syntaxerror', 'a } with no procedure');
        tick();
        exec(token);
      }
    } catch (e) {
      if (e instanceof PSError && e.at === undefined) e.at = from.at;
      throw e;
    } finally {
      files.pop();
    }
  }

  // Runs a procedure and ends quietly at an `exit` in it, as a loop does.
  function looping(body) {
    try { body(); } catch (e) { if (e !== EXIT) throw e; }
  }

  // ---- the stack ----
  op('pop', () => { pop(); });
  op('exch', () => { if (sp < 2) throw new PSError('stackunderflow'); const top = stack[sp - 1]; stack[sp - 1] = stack[sp - 2]; stack[sp - 2] = top; });
  op('dup', () => { if (sp < 1) throw new PSError('stackunderflow'); stack[sp] = stack[sp - 1]; sp++; });
  op('index', () => { const n = number(); if (!Number.isInteger(n) || n < 0 || n >= sp) throw new PSError('rangecheck'); push(stack[sp - 1 - n]); });
  op('roll', () => {
    let by = number();
    const n = number();
    if (!Number.isInteger(n) || !Number.isFinite(by) || n < 0 || n > sp) throw new PSError('rangecheck');
    if (!n) return;
    by = (Math.trunc(by) % n + n) % n;
    if (!by) return;
    const top = stack.slice(sp - n, sp);
    for (let i = 0; i < n; i++) stack[sp - n + (i + by) % n] = top[i];
  });
  op('clear', () => { sp = 0; });
  op('count', () => push(sp));
  op('mark', () => push(MARK));
  op('[', () => push(MARK));
  op('<<', () => push(MARK));
  const toMark = () => { for (let i = sp - 1; i >= 0; i--) if (stack[i] === MARK) return sp - 1 - i; throw new PSError('unmatchedmark'); };
  op('counttomark', () => push(toMark()));
  op('cleartomark', () => { sp -= toMark() + 1; });
  op(']', () => { const n = toMark(), items = stack.slice(sp - n, sp); sp -= n + 1; push(new Arr(items)); });
  op('>>', () => {
    const n = toMark();
    if (n % 2) throw new PSError('rangecheck');
    const dict = new Dict();
    for (let i = sp - n; i < sp; i += 2) dict.map.set(keyOf(stack[i]), stack[i + 1]);
    sp -= n + 1;
    push(dict);
  });
  op('copy', () => {
    const top = pop();
    if (typeof top === 'number') {
      if (!Number.isInteger(top) || top < 0 || top > sp) throw new PSError('rangecheck');
      if (sp + top > DEPTH) throw new PSError('stackoverflow');
      for (let i = 0; i < top; i++) stack[sp + i] = stack[sp - top + i];
      sp += top;
      return;
    }
    const from = pop();
    if (from instanceof Arr && top instanceof Arr) {
      if (top.length < from.length) throw new PSError('rangecheck');
      for (let i = 0; i < from.length; i++) top.items[top.start + i] = from.items[from.start + i];
      push(new Arr(top.items, top.exec, top.start, from.length));
    } else if (from instanceof Str && top instanceof Str) {
      if (top.length < from.length) throw new PSError('rangecheck');
      from.bytes.copy(top.bytes, top.start, from.start, from.start + from.length);
      push(new Str(top.bytes, top.start, from.length, top.exec));
    } else if (from instanceof Dict && top instanceof Dict) {
      for (const [key, value] of from.map) top.map.set(key, value);
      push(top);
    } else if (from instanceof Kept && top instanceof Kept) {
      top.state = copyState(from.state);
      push(top);
    } else throw new PSError('typecheck');
  });

  // ---- numbers ----
  const whole = (v) => Number.isInteger(v) && Math.abs(v) < 2147483648;
  const two = (fn) => () => { const b = number(), a = number(); push(fn(a, b)); };
  const one = (fn) => () => push(fn(number()));
  const degrees = (v) => v * Math.PI / 180;
  // The sine and cosine of a whole quarter turn are exact, as a program that turns by them expects.
  const exactly = (fn) => (v) => { const r = fn(degrees(v)); return Math.abs(r) < 1e-12 ? 0 : Math.abs(Math.abs(r) - 1) < 1e-12 ? Math.sign(r) : r; };
  op('add', two((a, b) => a + b));
  op('sub', two((a, b) => a - b));
  op('mul', two((a, b) => a * b));
  op('div', two((a, b) => { if (!b) throw new PSError('undefinedresult'); return a / b; }));
  op('idiv', two((a, b) => { if (!b) throw new PSError('undefinedresult'); return Math.trunc(a / b); }));
  op('mod', two((a, b) => { if (!b) throw new PSError('undefinedresult'); return a % b; }));
  op('abs', one(Math.abs));
  op('neg', one((v) => -v));
  op('ceiling', one(Math.ceil));
  op('floor', one(Math.floor));
  op('round', one((v) => Math.floor(v + 0.5)));
  op('truncate', one(Math.trunc));
  op('sqrt', one((v) => { if (v < 0) throw new PSError('rangecheck'); return Math.sqrt(v); }));
  op('atan', two((a, b) => { if (!a && !b) throw new PSError('undefinedresult'); const d = Math.atan2(a, b) * 180 / Math.PI; return d < 0 ? d + 360 : d; }));
  op('cos', one(exactly(Math.cos)));
  op('sin', one(exactly(Math.sin)));
  op('exp', two((a, b) => { const v = Math.pow(a, b); if (Number.isNaN(v)) throw new PSError('undefinedresult'); return v; }));
  op('ln', one((v) => { if (v <= 0) throw new PSError('rangecheck'); return Math.log(v); }));
  op('log', one((v) => { if (v <= 0) throw new PSError('rangecheck'); return Math.log10(v); }));
  let seed = 1;
  op('rand', () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; push(seed); });
  op('srand', () => { seed = number(); });
  op('rrand', () => push(seed));
  op('bitshift', two((a, b) => (Math.abs(b) > 31 ? 0 : b >= 0 ? a << b : a >> -b)));
  const logic = (onBooleans, onNumbers) => () => {
    const b = pop(), a = pop();
    if (typeof a === 'boolean' && typeof b === 'boolean') push(onBooleans(a, b));
    else if (typeof a === 'number' && typeof b === 'number') push(onNumbers(a, b));
    else throw new PSError('typecheck');
  };
  op('and', logic((a, b) => a && b, (a, b) => a & b));
  op('or', logic((a, b) => a || b, (a, b) => a | b));
  op('xor', logic((a, b) => a !== b, (a, b) => a ^ b));
  op('not', () => { const v = pop(); if (typeof v === 'boolean') push(!v); else if (typeof v === 'number') push(~v); else throw new PSError('typecheck'); });
  op('true', () => push(true));
  op('false', () => push(false));
  op('null', () => push(null));

  function same(a, b) {
    if (a === b) return true;
    if (a instanceof Str && b instanceof Str) return a.length === b.length && a.slice().equals(b.slice());
    // A name and a string are alike by their characters, of which a name has only so many.
    if ((a instanceof Name || a instanceof Str) && (b instanceof Name || b instanceof Str)) return !(a.length > NAME || b.length > NAME) && keyOf(a) === keyOf(b);
    if (a instanceof Arr && b instanceof Arr) return a.items === b.items && a.start === b.start && a.length === b.length;
    return false;
  }
  op('eq', () => { const b = pop(), a = pop(); push(same(a, b)); });
  op('ne', () => { const b = pop(), a = pop(); push(!same(a, b)); });
  const ordered = (fn) => () => {
    const b = pop(), a = pop();
    if (typeof a === 'number' && typeof b === 'number') push(fn(a, b));
    else if (a instanceof Str && b instanceof Str) push(fn(Buffer.compare(a.slice(), b.slice()), 0));
    else throw new PSError('typecheck');
  };
  op('gt', ordered((a, b) => a > b));
  op('ge', ordered((a, b) => a >= b));
  op('lt', ordered((a, b) => a < b));
  op('le', ordered((a, b) => a <= b));

  // ---- control ----
  op('exec', () => invoke(pop()));
  op('if', () => { const body = pop(); if (boolean()) invoke(body); });
  op('ifelse', () => { const no = pop(), yes = pop(); invoke(boolean() ? yes : no); });
  op('for', () => {
    const body = pop(), limit = number(), step = number(), first = number();
    looping(() => {
      if (step >= 0) for (let v = first; v <= limit; v += step) { push(v); invoke(body); }
      else for (let v = first; v >= limit; v += step) { push(v); invoke(body); }
    });
  });
  op('repeat', () => { const body = pop(); let n = number(); if (n < 0 || !Number.isInteger(n)) throw new PSError('rangecheck'); looping(() => { for (; n > 0; n--) invoke(body); }); });
  op('loop', () => { const body = pop(); looping(() => { for (;;) invoke(body); }); });
  op('exit', () => { throw EXIT; });
  op('stop', () => { throw STOP; });
  // What went wrong is kept where a program looks for it, and the program told only that
  // something did.
  const failed = table({ newerror: false, errorname: null, command: null });
  op('stopped', () => {
    const body = pop();
    try {
      invoke(body);
      push(false);
    } catch (e) {
      if (e instanceof PSError && e.kind !== 'timeout') {
        failed.map.set('newerror', true);
        failed.map.set('errorname', lit(e.kind));
        failed.map.set('command', e.command === undefined ? null : exe(e.command));
      } else if (e !== STOP) throw e;
      push(true);
    }
  });
  op('countexecstack', () => push(1));
  op('execstack', () => { const into = array(); push(new Arr(into.items, into.exec, into.start, 0)); });
  op('quit', () => { throw STOP; });
  op('start', () => {});

  // ---- kinds and attributes ----
  function kind(v) {
    if (typeof v === 'number') return whole(v) ? 'integertype' : 'realtype';
    if (typeof v === 'boolean') return 'booleantype';
    if (v === null) return 'nulltype';
    if (v instanceof Name) return 'nametype';
    if (v instanceof Str) return 'stringtype';
    if (v instanceof Arr) return 'arraytype';
    if (v instanceof Dict) return v.font ? 'fonttype' : 'dicttype';
    if (v instanceof Op) return 'operatortype';
    if (v instanceof Mark) return 'marktype';
    if (v instanceof Source || v instanceof Sink) return 'filetype';
    if (v instanceof Save) return 'savetype';
    if (v instanceof Kept) return 'gstatetype';
    return 'nulltype';
  }
  op('type', () => push(exe(kind(pop()))));
  const attributed = (exec) => () => {
    const v = pop();
    if (v instanceof Name) push(exec ? exe(v.text) : lit(v.text));
    else if (v instanceof Str) push(new Str(v.bytes, v.start, v.length, exec));
    else if (v instanceof Arr) push(new Arr(v.items, exec, v.start, v.length));
    else { if (v instanceof Source) v.exec = exec; push(v); }
  };
  op('cvx', attributed(true));
  op('cvlit', attributed(false));
  op('xcheck', () => { const v = pop(); push(v instanceof Op || ((v instanceof Name || v instanceof Str || v instanceof Arr || v instanceof Source) && v.exec)); });
  for (const name of ['executeonly', 'noaccess', 'readonly']) op(name, () => {});
  for (const name of ['rcheck', 'wcheck']) op(name, () => { pop(); push(true); });

  function written(v) {
    if (typeof v === 'number') return whole(v) ? String(v) : String(Number(v.toPrecision(6)));
    if (typeof v === 'boolean') return String(v);
    if (v instanceof Name) return v.text;
    if (v instanceof Str) return v.toString();
    if (v instanceof Op) return v.text;
    return '--nostringval--';
  }
  const into = (target, text) => {
    if (text.length > target.length) throw new PSError('rangecheck');
    target.bytes.write(text, target.start, 'latin1');
    return new Str(target.bytes, target.start, text.length);
  };
  op('cvs', () => { const target = string(); push(into(target, written(pop()))); });
  op('cvrs', () => { const target = string(), radix = number(), v = number(); if (!Number.isInteger(radix) || radix < 2 || radix > 36) throw new PSError('rangecheck'); push(into(target, radix === 10 ? written(v) : (Math.trunc(v) >>> 0).toString(radix).toUpperCase())); });
  op('cvn', () => { const v = string(), text = keyOf(v); push(v.exec ? exe(text) : lit(text)); });
  const parsed = (text) => { const n = numeric(text.trim()); if (n === null) throw new PSError('typecheck'); return n; };
  op('cvi', () => { const v = pop(); push(Math.trunc(typeof v === 'number' ? v : v instanceof Str ? parsed(v.toString()) : (() => { throw new PSError('typecheck'); })())); });
  op('cvr', () => { const v = pop(); push(typeof v === 'number' ? v : v instanceof Str ? parsed(v.toString()) : (() => { throw new PSError('typecheck'); })()); });

  // ---- arrays, strings and dictionaries ----
  const count = () => { const n = number(); if (n < 0 || !Number.isInteger(n)) throw new PSError('rangecheck'); if (n > LENGTH) throw new PSError('limitcheck'); return n; };
  op('array', () => { const n = count(); charge(n >> 4); push(new Arr(new Array(n).fill(null))); });
  op('string', () => { const n = count(); push(new Str(Buffer.alloc(spend(n)), 0, n)); });
  op('dict', () => { count(); push(new Dict()); });
  op('packedarray', () => { const n = count(); if (n > sp) throw new PSError('stackunderflow'); const items = stack.slice(sp - n, sp); sp -= n; push(new Arr(items)); });
  let packing = false;
  op('setpacking', () => { packing = boolean(); });
  op('currentpacking', () => push(packing));
  op('length', () => {
    const v = pop();
    if (v instanceof Arr || v instanceof Str) push(v.length);
    else if (v instanceof Dict) push(v.map.size);
    else if (v instanceof Name) push(v.text.length);
    else throw new PSError('typecheck');
  });
  op('maxlength', () => push(dictionary().map.size + 64));
  const within = (holder, i) => { if (!Number.isInteger(i) || i < 0 || i >= holder.length) throw new PSError('rangecheck'); return holder.start + i; };
  op('get', () => {
    const key = pop(), holder = pop();
    if (holder instanceof Arr) push(holder.items[within(holder, key)]);
    else if (holder instanceof Str) push(holder.bytes[within(holder, key)]);
    else if (holder instanceof Dict) {
      const value = holder.map.get(keyOf(key));
      if (value === undefined) throw new PSError('undefined', written(key));
      push(value);
    } else throw new PSError('typecheck');
  });
  op('put', () => {
    const value = pop(), key = pop(), holder = pop();
    if (holder instanceof Arr) holder.items[within(holder, key)] = value;
    else if (holder instanceof Str) holder.bytes[within(holder, key)] = value;
    else if (holder instanceof Dict) holder.map.set(keyOf(key), value);
    else throw new PSError('typecheck');
  });
  const stretch = (holder, from, n) => { if (!Number.isInteger(from) || !Number.isInteger(n) || from < 0 || n < 0 || from + n > holder.length) throw new PSError('rangecheck'); };
  op('getinterval', () => {
    const n = number(), from = number(), holder = pop();
    if (!(holder instanceof Arr) && !(holder instanceof Str)) throw new PSError('typecheck');
    stretch(holder, from, n);
    push(holder instanceof Arr ? new Arr(holder.items, holder.exec, holder.start + from, n) : new Str(holder.bytes, holder.start + from, n, holder.exec));
  });
  op('putinterval', () => {
    const part = pop(), from = number(), holder = pop();
    if (holder instanceof Arr && part instanceof Arr) {
      stretch(holder, from, part.length);
      const items = part.list();
      for (let i = 0; i < items.length; i++) holder.items[holder.start + from + i] = items[i];
    } else if (holder instanceof Str && part instanceof Str) {
      stretch(holder, from, part.length);
      Buffer.from(part.slice()).copy(holder.bytes, holder.start + from);
    } else throw new PSError('typecheck');
  });
  op('aload', () => { const from = array(); for (let i = 0; i < from.length; i++) push(from.items[from.start + i]); push(from); });
  op('astore', () => { const to = array(); if (to.length > sp) throw new PSError('stackunderflow'); for (let i = to.length - 1; i >= 0; i--) to.items[to.start + i] = pop(); push(to); });
  op('forall', () => {
    const body = pop(), over = pop();
    looping(() => {
      if (over instanceof Arr) for (let i = 0; i < over.length; i++) { push(over.items[over.start + i]); invoke(body); }
      else if (over instanceof Str) for (let i = 0; i < over.length; i++) { push(over.bytes[over.start + i]); invoke(body); }
      else if (over instanceof Dict) for (const [key, value] of Array.from(over.map)) { push(typeof key === 'string' ? lit(key) : key); push(value); invoke(body); }
      else throw new PSError('typecheck');
    });
  });
  op('begin', () => { if (dicts.length >= NESTED) throw new PSError('dictstackoverflow'); dicts.push(dictionary()); });
  op('end', () => { if (dicts.length <= 3) throw new PSError('dictstackunderflow'); dicts.pop(); });
  op('def', () => { const value = pop(), key = pop(); dicts[dicts.length - 1].map.set(keyOf(key), value); });
  const holding = (key) => { for (let i = dicts.length - 1; i >= 0; i--) if (dicts[i].map.has(key)) return dicts[i]; return null; };
  op('store', () => { const value = pop(), key = keyOf(pop()); (holding(key) || dicts[dicts.length - 1]).map.set(key, value); });
  op('load', () => { const key = pop(), value = find(keyOf(key)); if (value === undefined) throw new PSError('undefined', written(key)); push(value); });
  op('where', () => { const dict = holding(keyOf(pop())); if (dict) push(dict); push(dict !== null); });
  op('known', () => { const key = pop(); push(dictionary().map.has(keyOf(key))); });
  op('undef', () => { const key = pop(); dictionary().map.delete(keyOf(key)); });
  op('currentdict', () => push(dicts[dicts.length - 1]));
  op('countdictstack', () => push(dicts.length));
  op('dictstack', () => { const to = array(); if (to.length < dicts.length) throw new PSError('rangecheck'); for (let i = 0; i < dicts.length; i++) to.items[to.start + i] = dicts[i]; push(new Arr(to.items, false, to.start, dicts.length)); });
  op('cleardictstack', () => { dicts.length = 3; });
  op('search', () => {
    const seek = string(), text = string(), at = text.slice().indexOf(seek.slice());
    if (at < 0) { push(text); push(false); return; }
    push(new Str(text.bytes, text.start + at + seek.length, text.length - at - seek.length));
    push(new Str(text.bytes, text.start + at, seek.length));
    push(new Str(text.bytes, text.start, at));
    push(true);
  });
  op('anchorsearch', () => {
    const seek = string(), text = string();
    if (seek.length > text.length || Buffer.compare(text.bytes.subarray(text.start, text.start + seek.length), seek.slice())) { push(text); push(false); return; }
    push(new Str(text.bytes, text.start + seek.length, text.length - seek.length));
    push(new Str(text.bytes, text.start, seek.length));
    push(true);
  });
  op('token', () => {
    const from = pop();
    if (from instanceof Source) {
      const found = scan(from, find);
      if (found !== END && found !== CLOSE) push(found);
      push(found !== END && found !== CLOSE);
      return;
    }
    if (!(from instanceof Str)) throw new PSError('typecheck');
    const text = new Source(from.bytes, from.start, from.start + from.length), found = scan(text, find);
    if (found === END || found === CLOSE) { push(false); return; }
    push(new Str(from.bytes, text.at, from.start + from.length - text.at));
    push(found);
    push(true);
  });
  // Replaces the names in a procedure that are operators with the operators, as the program
  // asks, so that what the procedure does is settled where it was written.
  function bind(body) {
    if (body.bound) return;
    body.bound = true;
    for (let i = body.start; i < body.start + body.length; i++) {
      const item = body.items[i];
      if (item instanceof Arr) { if (item.exec) bind(item); } else if (item instanceof Name && item.exec) {
        const value = find(item.text);
        if (value instanceof Op) body.items[i] = value;
      }
    }
  }
  op('bind', () => { const body = pop(); if (body instanceof Arr) bind(body); push(body); });

  // ---- files ----
  // The file a program is read from is the one file there is. Reading it, and the filters
  // over it and over strings, is all that is here: nothing is opened by a name.
  const nowhere = new Source(Buffer.alloc(0));
  const sink = new Sink();
  op('currentfile', () => push(files.length ? files[files.length - 1] : nowhere));
  op('file', () => {
    const access = characters(), name = characters();
    if (access === 'w' && /^%std(out|err)$/.test(name)) return push(sink);
    throw new PSError('invalidfileaccess', name);
  });
  for (const name of ['run', 'deletefile', 'renamefile']) op(name, () => { throw new PSError('invalidfileaccess'); });
  op('filenameforall', () => { sp -= 3; if (sp < 0) { sp = 0; throw new PSError('stackunderflow'); } });
  op('status', () => { const v = pop(); push(v instanceof Source || v instanceof Sink); });
  op('read', () => { const c = source().read(); if (c >= 0) push(c); push(c >= 0); });
  op('readstring', () => {
    const to = string(), from = source(), n = Math.min(to.length, from.end - from.at);
    from.buffer.copy(to.bytes, to.start, from.at, from.at + n);
    from.at += n;
    push(new Str(to.bytes, to.start, n));
    push(n === to.length);
  });
  op('readline', () => {
    const to = string(), from = source();
    let n = 0, whole = false;
    for (let c; (c = from.read()) >= 0;) {
      if (c === 10 || c === 13) { if (c === 13 && from.peek() === 10) from.read(); whole = true; break; }
      if (n === to.length) throw new PSError('rangecheck');
      to.bytes[to.start + n++] = c;
    }
    push(new Str(to.bytes, to.start, n));
    push(whole);
  });
  op('readhexstring', () => {
    const to = string(), from = source();
    let n = 0, high = -1;
    while (n < to.length) {
      const c = from.read();
      if (c < 0) break;
      const digit = HEX[c];
      if (digit < 0) continue;
      if (high < 0) high = digit; else { to.bytes[to.start + n++] = high << 4 | digit; high = -1; }
    }
    push(new Str(to.bytes, to.start, n));
    push(n === to.length);
  });
  op('flushfile', () => { const v = pop(); if (v instanceof Source) v.at = v.end; });
  op('closefile', () => { const v = pop(); if (v instanceof Source) v.at = v.end; });
  op('bytesavailable', () => { const from = source(); push(from.end - from.at); });
  op('fileposition', () => push(source().at));
  op('setfileposition', () => { const at = number(), from = source(); if (at < 0 || at > from.end) throw new PSError('rangecheck'); from.at = at; });
  op('resetfile', () => { pop(); });
  op('flush', () => {});
  for (const name of ['print', '=', '==']) op(name, () => { pop(); });
  for (const name of ['write', 'writestring', 'writehexstring']) op(name, () => { pop(); pop(); });
  for (const name of ['stack', 'pstack']) op(name, () => {});
  op('echo', () => { pop(); });
  op('prompt', () => {});

  // What data is read from: a file, a string, or a procedure that hands out a string at a
  // time until it hands out an empty one.
  function dataFrom(v) {
    if (v instanceof Source) return v;
    if (v instanceof Str) return new Source(v.bytes, v.start, v.start + v.length);
    if (v instanceof Arr) return new Pulled(() => { invoke(v); const part = string(); spend(part.length); return Buffer.from(part.slice()); });
    throw new PSError('typecheck');
  }
  op('filter', () => {
    const name = characters();
    let marker = null, counted = 0;
    if (name === 'SubFileDecode' && stack[sp - 1] instanceof Str) { marker = string(); counted = number(); }
    const settings = sp && stack[sp - 1] instanceof Dict ? pop() : null;
    if (name === 'NullEncode' || /Encode$/.test(name)) { if (!(stack[sp - 1] instanceof Sink) && !(stack[sp - 1] instanceof Source)) throw new PSError('undefined', name); return; }
    const from = dataFrom(pop());
    if (name === 'SubFileDecode') {
      if (!marker) {
        const text = settings && settings.map.get('EODString');
        marker = text instanceof Str ? text : Str.of('');
        counted = (settings && settings.map.get('EODCount')) || 0;
      }
      const ends = Buffer.from(marker.slice());
      return push(new Decoded(() => { const part = upTo(from, counted, ends); return part.buffer.subarray(part.at, part.end); }));
    }
    // The one filter that takes all of its data as it is made, to be read again and again.
    if (name === 'ReusableStreamDecode') { const all = from.rest(); spend(all.length); return push(new Source(Buffer.from(all))); }
    if (typeof FILTERS[name] !== 'function') throw new PSError('undefined', name + ' filter');
    const made = new Decoded(() => { const data = FILTERS[name](from); return data.jpeg ? data : predicted(data, settings); });
    made.jpeg = name === 'DCTDecode';
    return push(made);
  });
  // Undoes the predictor a filter's data was written with: each row told as its difference
  // from the row above or the sample before, which packs better.
  function predicted(data, settings) {
    const predictor = (settings && settings.map.get('Predictor')) || 1;
    if (predictor < 2) return data;
    const colors = settings.map.get('Colors') || 1, bits = settings.map.get('BitsPerComponent') || 8, columns = settings.map.get('Columns') || 1;
    if (![colors, bits, columns].every((v) => Number.isInteger(v) && v > 0) || bits > 16 || colors > 32 || columns > LENGTH) throw new PSError('rangecheck');
    const sample = Math.max(1, colors * bits >> 3), row = Math.ceil(colors * bits * columns / 8);
    if (predictor === 2) {
      for (let at = 0; at + row <= data.length; at += row) for (let i = sample; i < row; i++) data[at + i] = data[at + i] + data[at + i - sample] & 255;
      return data;
    }
    const out = Buffer.alloc(spend(Math.floor(data.length / (row + 1)) * row));
    for (let at = 0, to = 0; at + row < data.length; at += row + 1, to += row) {
      const how = data[at];
      for (let i = 0; i < row; i++) {
        const left = i >= sample ? out[to + i - sample] : 0, up = to ? out[to + i - row] : 0, corner = to && i >= sample ? out[to + i - row - sample] : 0;
        let guess = 0;
        if (how === 1) guess = left;
        else if (how === 2) guess = up;
        else if (how === 3) guess = left + up >> 1;
        else if (how === 4) { const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner); guess = a <= b && a <= c ? left : b <= c ? up : corner; }
        out[to + i] = data[at + 1 + i] + guess & 255;
      }
    }
    return out;
  }

  // ---- memory ----
  // `save` and `restore` are kept as far as the graphics state: what a program defined in
  // between stays defined, which one file run once does not notice.
  let global = false;
  op('setglobal', () => { global = boolean(); });
  op('currentglobal', () => push(global));
  op('setshared', () => { global = boolean(); });
  op('currentshared', () => push(global));
  op('gcheck', () => { pop(); push(false); });
  op('scheck', () => { pop(); push(false); });
  op('vmstatus', () => { push(0); push(1e6); push(2e9); });
  op('vmreclaim', () => { pop(); });
  op('setvmthreshold', () => { pop(); });
  op('save', () => { keep(true); push(new Save(gstack.length)); });
  op('restore', () => {
    const saved = pop();
    if (!(saved instanceof Save)) throw new PSError('typecheck');
    if (saved.depth > gstack.length) throw new PSError('invalidrestore');
    gstack.length = saved.depth;
    g = gstack.pop().state;
  });

  // ---- resources ----
  const resources = new Map();
  const category = (name) => { let dict = resources.get(name); if (!dict) resources.set(name, dict = new Dict()); return dict; };
  op('defineresource', () => { const name = characters(), instance = pop(), key = pop(); category(name).map.set(keyOf(key), instance); push(instance); });
  op('findresource', () => {
    const name = characters(), key = pop(), found = category(name).map.get(keyOf(key));
    if (found === undefined) { if (name === 'Font') return push(fontNamed(keyOf(key))); throw new PSError('undefinedresource', written(key) + ' ' + name); }
    return push(found);
  });
  op('resourcestatus', () => { const name = characters(), has = category(name).map.has(keyOf(pop())); if (has) { push(0); push(0); } push(has); });
  op('undefineresource', () => { const name = characters(); category(name).map.delete(keyOf(pop())); });
  // Whether a name fits a template, in which * stands for any run of characters and ? for
  // any one. Worked through once, with one place to go back to, so that no template takes long.
  function matches(template, text) {
    let t = 0, x = 0, star = -1, held = 0;
    while (x < text.length) {
      if (t < template.length && (template[t] === '?' || template[t] === text[x])) { t++; x++; }
      else if (t < template.length && template[t] === '*') { star = t++; held = x; }
      else if (star >= 0) { t = star + 1; x = ++held; }
      else return false;
    }
    while (template[t] === '*') t++;
    return t === template.length;
  }
  op('resourceforall', () => {
    const name = characters(), scratch = pop(), body = pop(), template = pop();
    const pattern = written(template);
    looping(() => {
      for (const key of Array.from(category(name).map.keys())) {
        if (typeof key !== 'string') { push(key); invoke(body); continue; }
        if (!matches(pattern, key)) continue;
        const fits = scratch instanceof Str && key.length <= scratch.length;
        if (!fits) spend(key.length);
        push(fits ? into(scratch, key) : Str.of(key));
        invoke(body);
      }
    });
  });
  const kinds = (name, list) => { for (const item of list) category(name).map.set(item, typeof item === 'string' ? lit(item) : item); };
  kinds('Filter', Object.keys(FILTERS).concat('SubFileDecode', 'ReusableStreamDecode', 'NullEncode'));
  kinds('ColorSpaceFamily', ['DeviceGray', 'DeviceRGB', 'DeviceCMYK', 'CIEBasedA', 'CIEBasedABC', 'CIEBasedDEF', 'CIEBasedDEFG', 'ICCBased', 'Indexed', 'Pattern', 'Separation', 'DeviceN']);
  kinds('FontType', [0, 1, 3, 42]);
  kinds('FMapType', [2, 3, 4, 5, 6, 7, 8, 9]);
  kinds('ImageType', [1, 3, 4]);
  kinds('ShadingType', [1, 2, 3]);
  kinds('PatternType', [1, 2]);
  kinds('FormType', [1]);
  kinds('HalftoneType', [1, 2, 3, 5]);
  kinds('ColorRenderingType', [1]);
  kinds('CIDFontType', [0, 1, 2]);
  const generic = table({ Category: lit('Generic'), InstanceType: lit('dicttype') });
  for (const name of ['Font', 'Encoding', 'Form', 'Pattern', 'ProcSet', 'ColorSpace', 'Halftone', 'ColorRendering', 'IdiomSet', 'InkParams', 'TrapParams', 'OutputDevice', 'ControlLanguage',
    'Localization', 'PDL', 'HWOptions', 'Filter', 'ColorSpaceFamily', 'Emulator', 'IODevice', 'ColorRenderingType', 'FMapType', 'FontType', 'FormType', 'HalftoneType', 'ImageType', 'PatternType',
    'ShadingType', 'TrappingType', 'Category', 'Generic', 'CMap', 'CIDFont', 'FontSet', 'CIDFontType']) category('Category').map.set(name, generic);
  const encodings = { StandardEncoding: listed(STANDARD_ENCODING.map(lit)), ISOLatin1Encoding: listed(LATIN1_ENCODING.map(lit)) };
  for (const name in encodings) { set(name, encodings[name]); category('Encoding').map.set(name, encodings[name]); }
  // The procedure set a program writes a character map with (CIDInit): each run of a map's
  // entries is kept in the map being written, under the name of its kind.
  const mapping = new Dict();
  for (const name of ['begincmap', 'endcmap', 'usefont', 'beginusematrix', 'endusematrix', 'beginrearrangedfont', 'endrearrangedfont']) mapping.map.set(name, new Op(name, () => { if (name === 'usefont' || name === 'beginusematrix') pop(); }));
  for (const name of ['codespacerange', 'cidrange', 'cidchar', 'notdefrange', 'notdefchar', 'bfrange', 'bfchar']) {
    mapping.map.set('begin' + name, new Op('begin' + name, () => { number(); push(MARK); }));
    mapping.map.set('end' + name, new Op('end' + name, () => {
      const n = toMark(), entries = stack.slice(sp - n, sp), into = dicts[dicts.length - 1].map;
      sp -= n + 1;
      into.set('.' + name, new Arr((into.get('.' + name) || new Arr([])).list().concat(entries)));
    }));
  }
  mapping.map.set('usecmap', new Op('usecmap', () => { const other = category('CMap').map.get(keyOf(pop())); if (other) for (const [key, value] of other.map) if (typeof key === 'string' && key[0] === '.') dicts[dicts.length - 1].map.set(key, value); }));
  category('ProcSet').map.set('CIDInit', mapping);
  op('findencoding', () => { const name = characters(), found = category('Encoding').map.get(name); if (found === undefined) throw new PSError('undefinedresource', name); push(found); });

  // ---- what the program is told of where it runs ----
  // A printer of the third language level that prints in the four process inks at once, with
  // nothing a program could find wanting: so a program takes the plain way through itself,
  // and hands over CMYK as CMYK, where a device that took only RGB would have it converted
  // by the program's own arithmetic first.
  set('languagelevel', 3);
  set('version', Str.of('3017'));
  set('revision', 0);
  set('product', Str.of('PostScript'));
  set('serialnumber', 0);
  set('=string', new Str(Buffer.alloc(128), 0, 128));
  set('systemdict', systemdict);
  set('globaldict', globaldict);
  set('shareddict', globaldict);
  set('userdict', userdict);
  set('errordict', table({ handleerror: new Arr([], true) }));
  set('$error', failed);
  // How many inks the device prints with, which is where a file from Photoshop looks to
  // learn whether its picture can be shown in colour.
  set('statusdict', table({ product: Str.of('PostScript'), processcolors: new Op('processcolors', () => push(4)) }));
  const internal = new Dict();
  op('internaldict', () => { pop(); push(internal); });
  op('handleerror', () => {});
  for (const name of ['usertime', 'realtime']) op(name, () => push(0));
  const device = table({ PageSize: listed(SHEET.slice(2)), HWResolution: listed([72, 72]), ImagingBBox: null, ProcessColorModel: lit('DeviceCMYK'), Separations: false,
    SeparationColorNames: listed([]), Duplex: false, NumCopies: null, OutputDeviceType: 1, Install: new Arr([], true), BeginPage: new Arr([], true), EndPage: new Arr([], true),
    Policies: table({ PolicyNotFound: 1, PageSize: 0 }), Margins: listed([0, 0]), Orientation: null, TrappingDetails: table({}) });
  op('currentpagedevice', () => push(device));
  op('setpagedevice', () => { for (const [key, value] of dictionary().map) device.map.set(key, value); });
  op('nulldevice', () => {});
  const params = { system: table({ LanguageLevel: 3, ByteOrder: false, RealFormat: Str.of('IEEE'), MaxFontCache: 1e7, CurFontCache: 0, MaxOutlineCache: 1e6, CurOutlineCache: 0,
    MaxUPathCache: 1e6, CurUPathCache: 0, MaxFormCache: 1e7, CurFormCache: 0, MaxPatternCache: 1e7, CurPatternCache: 0, MaxScreenStorage: 1e7, CurScreenStorage: 0,
    MaxDisplayList: 1e8, CurDisplayList: 0, MaxImageBuffer: 1e8, MaxSourceList: 1e6, CurSourceList: 0, FontResourceDir: Str.of(''), GenericResourceDir: Str.of(''), GenericResourcePathSep: Str.of('/') }), user: table({ MaxFontItem: 12500, MinFontCompress: 1250, MaxUPathItem: 5000, MaxFormItem: 100000, MaxPatternItem: 20000, MaxScreenItem: 48000,
    MaxOpStack: 100000, MaxDictStack: 530, MaxExecStack: 10000, MaxLocalVM: 2147483647, VMReclaim: 0, VMThreshold: 1000000, AccurateScreens: false, IdiomRecognition: false }) };
  op('currentsystemparams', () => push(params.system));
  op('currentuserparams', () => push(params.user));
  op('setsystemparams', () => { pop(); });
  op('setuserparams', () => { for (const [key, value] of dictionary().map) params.user.map.set(key, value); });
  op('currentdevparams', () => { pop(); push(new Dict()); });
  op('setdevparams', () => { pop(); pop(); });
  for (const name of ['setcachelimit', 'setcacheparams', 'setucacheparams']) op(name, () => { if (name === 'setcachelimit') pop(); else sp -= toMark() + 1; });
  op('cachestatus', () => { for (let i = 0; i < 7; i++) push(0); });
  op('currentcacheparams', () => { push(MARK); push(0); push(0); push(0); });
  op('ucachestatus', () => { push(MARK); for (let i = 0; i < 5; i++) push(0); });
  for (const name of ['showpage', 'copypage', 'erasepage']) op(name, () => {});

  // What a device does with ink once it has a colour: kept as the program set it and handed
  // back when asked for, and nothing more, since none of it changes a shape or its colour.
  const empty = () => new Arr([], true);
  const kept = { transfer: [empty(), empty(), empty(), empty()], blackgeneration: empty(), undercolorremoval: empty(), screen: [60, 45, new Arr([], true)],
    halftone: table({ HalftoneType: 1, Frequency: 60, Angle: 45, SpotFunction: new Arr([], true) }), rendering: table({ ColorRenderingType: 1 }),
    overprint: false, smoothness: 0.02, adjust: false, flat: 1, objectformat: 0 };
  op('settransfer', () => { const body = pop(); kept.transfer = [body, body, body, body]; });
  op('currenttransfer', () => push(kept.transfer[3]));
  op('setcolortransfer', () => { const gray = pop(), blue = pop(), green = pop(), red = pop(); kept.transfer = [red, green, blue, gray]; });
  op('currentcolortransfer', () => kept.transfer.forEach(push));
  const keeps = (name, field, take) => { op('set' + name, () => { kept[field] = take(); }); op('current' + name, () => push(kept[field])); };
  keeps('blackgeneration', 'blackgeneration', pop);
  keeps('undercolorremoval', 'undercolorremoval', pop);
  keeps('halftone', 'halftone', dictionary);
  keeps('colorrendering', 'rendering', dictionary);
  keeps('overprint', 'overprint', boolean);
  keeps('smoothness', 'smoothness', number);
  keeps('strokeadjust', 'adjust', boolean);
  keeps('flat', 'flat', number);
  keeps('objectformat', 'objectformat', number);
  op('setscreen', () => { const body = pop(), angle = number(), frequency = number(); kept.screen = [frequency, angle, body]; });
  op('currentscreen', () => kept.screen.forEach(push));
  op('setcolorscreen', () => { const body = pop(), angle = number(), frequency = number(); if (sp < 9) throw new PSError('stackunderflow'); sp -= 9; kept.screen = [frequency, angle, body]; });
  op('currentcolorscreen', () => { for (let i = 0; i < 4; i++) kept.screen.forEach(push); });
  op('findcolorrendering', () => { pop(); push(lit('DefaultColorRendering')); push(false); });
  op('sethalftonephase', () => { numbers(2); });
  op('currenthalftonephase', () => { push(0); push(0); });
  op('settrapparams', () => { dictionary(); });
  op('currenttrapparams', () => push(new Dict()));
  op('settrapzone', () => {});

  // ---- the graphics state ----
  // A path is kept in the page's own coordinates, each point taken there by the matrix in
  // force as it was added, as PostScript has it.
  const space = (name) => new Arr([lit(name)]);
  const GRAY = space('DeviceGray'), RGB = space('DeviceRGB'), CMYK = space('DeviceCMYK');
  const fresh = () => ({ ctm: IDENTITY.slice(), path: [], start: null, point: null, clip: [], space: GRAY, color: [0], pattern: null,
    width: 1, cap: 0, join: 0, miter: 10, dash: [], phase: 0, font: null });
  function copyState(state) { charge(state.path.length >> 4); return Object.assign({}, state, { ctm: state.ctm.slice(), path: state.path.slice() }); }
  let g = fresh();
  const gstack = [];
  const keep = (saved) => { if (gstack.length >= NESTED) throw new PSError('limitcheck'); gstack.push({ state: copyState(g), saved }); };
  op('gsave', () => keep(false));
  op('grestore', () => {
    if (!gstack.length) return;
    const top = gstack[gstack.length - 1];
    if (top.saved) g = copyState(top.state); else g = gstack.pop().state;
  });
  op('grestoreall', () => {
    while (gstack.length && !gstack[gstack.length - 1].saved) gstack.pop();
    if (gstack.length) g = copyState(gstack[gstack.length - 1].state);
  });
  op('initgraphics', () => { const font = g.font; g = fresh(); g.font = font; });
  op('gstate', () => push(new Kept(copyState(g))));
  op('currentgstate', () => { const to = pop(); if (!(to instanceof Kept)) throw new PSError('typecheck'); to.state = copyState(g); push(to); });
  op('setgstate', () => { const from = pop(); if (!(from instanceof Kept)) throw new PSError('typecheck'); g = copyState(from.state); });
  const nonNegative = () => { const v = number(); if (v < 0) throw new PSError('rangecheck'); return v; };
  op('setlinewidth', () => { g.width = Math.abs(number()); });
  op('currentlinewidth', () => push(g.width));
  op('setlinecap', () => { g.cap = number(); });
  op('currentlinecap', () => push(g.cap));
  op('setlinejoin', () => { g.join = number(); });
  op('currentlinejoin', () => push(g.join));
  op('setmiterlimit', () => { g.miter = nonNegative(); });
  op('currentmiterlimit', () => push(g.miter));
  op('setdash', () => { const phase = number(), dash = array().list(); if (dash.some((v) => typeof v !== 'number' || v < 0)) throw new PSError('typecheck'); g.dash = dash.every((v) => !v) ? [] : dash; g.phase = phase; });
  op('currentdash', () => { push(listed(g.dash.slice())); push(g.phase); });

  // ---- matrices ----
  const matrixOf = (v) => { if (!(v instanceof Arr) || v.length !== 6) throw new PSError('typecheck'); const m = v.list(); if (m.some((n) => typeof n !== 'number')) throw new PSError('typecheck'); return m; };
  const fill = (to, m) => { if (!(to instanceof Arr) || to.length !== 6) throw new PSError('typecheck'); for (let i = 0; i < 6; i++) to.items[to.start + i] = m[i]; return to; };
  const given = () => (stack[sp - 1] instanceof Arr ? pop() : null);
  op('matrix', () => push(listed(IDENTITY.slice())));
  op('identmatrix', () => push(fill(pop(), IDENTITY)));
  op('defaultmatrix', () => push(fill(pop(), IDENTITY)));
  op('initmatrix', () => { g.ctm = IDENTITY.slice(); });
  op('currentmatrix', () => push(fill(pop(), g.ctm)));
  op('setmatrix', () => { g.ctm = matrixOf(pop()); });
  const turned = (made) => () => {
    const to = given(), m = made();
    if (to) push(fill(to, m)); else g.ctm = times(m, g.ctm);
  };
  op('translate', turned(() => { const [x, y] = numbers(2); return [1, 0, 0, 1, x, y]; }));
  op('scale', turned(() => { const [x, y] = numbers(2); return [x, 0, 0, y, 0, 0]; }));
  op('rotate', turned(() => { const a = number(), c = exactly(Math.cos)(a), s = exactly(Math.sin)(a); return [c, s, -s, c, 0, 0]; }));
  op('concat', () => { g.ctm = times(matrixOf(pop()), g.ctm); });
  op('concatmatrix', () => { const to = pop(), second = matrixOf(pop()), first = matrixOf(pop()); push(fill(to, times(first, second))); });
  op('invertmatrix', () => { const to = pop(); push(fill(to, inverse(matrixOf(pop())))); });
  const moved = (how) => () => {
    const by = given(), [x, y] = numbers(2), m = how.back ? inverse(by ? matrixOf(by) : g.ctm) : by ? matrixOf(by) : g.ctm;
    push(m[0] * x + m[2] * y + (how.point ? m[4] : 0));
    push(m[1] * x + m[3] * y + (how.point ? m[5] : 0));
  };
  op('transform', moved({ point: true }));
  op('dtransform', moved({}));
  op('itransform', moved({ point: true, back: true }));
  op('idtransform', moved({ back: true }));

  // ---- paths ----
  const placed = (x, y) => { const m = g.ctm; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; };
  const here = () => { if (!g.point) throw new PSError('nocurrentpoint'); const m = inverse(g.ctm), p = g.point; return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]; };
  function moveTo(p) {
    const last = g.path.length - 1;
    if (last >= 0 && g.path[last][0] === 'M') g.path[last] = ['M', p[0], p[1]]; else g.path.push(['M', p[0], p[1]]);
    g.point = g.start = p;
  }
  const room = () => { if (!g.point) throw new PSError('nocurrentpoint'); if (g.path.length >= PATH) throw new PSError('limitcheck'); };
  function lineTo(p) { room(); g.path.push(['L', p[0], p[1]]); g.point = p; }
  function curveTo(a, b, p) { room(); g.path.push(['C', a[0], a[1], b[0], b[1], p[0], p[1]]); g.point = p; }
  function newPath() { g.path = []; g.point = g.start = null; }
  op('newpath', newPath);
  op('currentpoint', () => here().forEach(push));
  op('moveto', () => { const [x, y] = numbers(2); moveTo(placed(x, y)); });
  op('lineto', () => { const [x, y] = numbers(2); lineTo(placed(x, y)); });
  op('curveto', () => { const [a, b, c, d, x, y] = numbers(6); curveTo(placed(a, b), placed(c, d), placed(x, y)); });
  op('rmoveto', () => { const [x, y] = numbers(2), at = here(); moveTo(placed(at[0] + x, at[1] + y)); });
  op('rlineto', () => { const [x, y] = numbers(2), at = here(); lineTo(placed(at[0] + x, at[1] + y)); });
  op('rcurveto', () => { const [a, b, c, d, x, y] = numbers(6), at = here(); curveTo(placed(at[0] + a, at[1] + b), placed(at[0] + c, at[1] + d), placed(at[0] + x, at[1] + y)); });
  op('closepath', () => { if (!g.point) return; if (g.path[g.path.length - 1][0] !== 'Z') g.path.push(['Z']); g.point = g.start; });
  // An arc as the curves that best follow it, a quarter turn at most to a curve.
  function arc(x, y, r, from, to, clockwise) {
    if (!(Math.abs(from) <= 1e9 && Math.abs(to) <= 1e9) || Math.abs(to - from) > 1e7) throw new PSError('rangecheck');
    if (clockwise) while (to > from) to -= 360; else while (to < from) to += 360;
    const at = (a) => [x + r * Math.cos(a), y + r * Math.sin(a)], first = at(degrees(from));
    if (g.point) lineTo(placed(first[0], first[1])); else moveTo(placed(first[0], first[1]));
    const turn = degrees(to - from), parts = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9)), step = turn / parts, reach = 4 / 3 * Math.tan(step / 4);
    for (let i = 0, a = degrees(from); i < parts; i++, a += step) {
      const p = at(a), q = at(a + step);
      curveTo(placed(p[0] - reach * r * Math.sin(a), p[1] + reach * r * Math.cos(a)), placed(q[0] + reach * r * Math.sin(a + step), q[1] - reach * r * Math.cos(a + step)), placed(q[0], q[1]));
    }
  }
  op('arc', () => { const [x, y, r, from, to] = numbers(5); arc(x, y, r, from, to, false); });
  op('arcn', () => { const [x, y, r, from, to] = numbers(5); arc(x, y, r, from, to, true); });
  // A corner rounded: the arc of that radius that touches both lines of the corner.
  function corner(x1, y1, x2, y2, r) {
    const [x0, y0] = here(), ax = x0 - x1, ay = y0 - y1, bx = x2 - x1, by = y2 - y1, al = Math.hypot(ax, ay), bl = Math.hypot(bx, by);
    const cross = ax * by - ay * bx;
    if (!al || !bl || Math.abs(cross) < 1e-9 * al * bl) { lineTo(placed(x1, y1)); return [x1, y1, x1, y1]; }
    const half = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (al * bl)))) / 2, back = r / Math.tan(half);
    const t1 = [x1 + ax / al * back, y1 + ay / al * back], t2 = [x1 + bx / bl * back, y1 + by / bl * back];
    const mx = ax / al + bx / bl, my = ay / al + by / bl, ml = Math.hypot(mx, my), far = r / Math.sin(half);
    const cx = x1 + mx / ml * far, cy = y1 + my / ml * far;
    const a1 = Math.atan2(t1[1] - cy, t1[0] - cx) * 180 / Math.PI, a2 = Math.atan2(t2[1] - cy, t2[0] - cx) * 180 / Math.PI;
    arc(cx, cy, r, a1, a2, cross > 0);
    return [t1[0], t1[1], t2[0], t2[1]];
  }
  op('arct', () => { const [x1, y1, x2, y2, r] = numbers(5); corner(x1, y1, x2, y2, r); });
  op('arcto', () => { const [x1, y1, x2, y2, r] = numbers(5); corner(x1, y1, x2, y2, r).forEach(push); });
  // A curve as lines, near enough for what a program asks of a flattened path.
  function flattened(path) {
    const out = [];
    let at = null;
    for (const part of path) {
      if (part[0] !== 'C') { out.push(part); if (part[0] !== 'Z') at = [part[1], part[2]]; continue; }
      if (out.length > PATH * 4) throw new PSError('limitcheck');
      for (let i = 1; i <= 16; i++) {
        const t = i / 16, u = 1 - t;
        out.push(['L', u * u * u * at[0] + 3 * u * u * t * part[1] + 3 * u * t * t * part[3] + t * t * t * part[5], u * u * u * at[1] + 3 * u * u * t * part[2] + 3 * u * t * t * part[4] + t * t * t * part[6]]);
      }
      at = [part[5], part[6]];
    }
    return out;
  }
  op('flattenpath', () => { g.path = flattened(g.path); });
  op('reversepath', () => {
    const out = [];
    let piece = [];
    const turn = () => {
      if (!piece.length) return;
      const closed = piece[piece.length - 1][0] === 'Z', parts = closed ? piece.slice(0, -1) : piece, ends = parts.map((part) => part.slice(-2));
      out.push(['M', ...ends[ends.length - 1]]);
      for (let i = parts.length - 1; i > 0; i--) out.push(parts[i][0] === 'C' ? ['C', parts[i][3], parts[i][4], parts[i][1], parts[i][2], ...ends[i - 1]] : ['L', ...ends[i - 1]]);
      if (closed) out.push(['Z']);
      piece = [];
    };
    for (const part of g.path) { if (part[0] === 'M') turn(); piece.push(part); }
    turn();
    g.path = out;
  });
  op('strokepath', () => {});
  op('pathbbox', () => {
    if (!g.path.length) throw new PSError('nocurrentpoint');
    const m = inverse(g.ctm);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const part of g.path) for (let i = 1; i < part.length; i += 2) {
      const x = m[0] * part[i] + m[2] * part[i + 1] + m[4], y = m[1] * part[i] + m[3] * part[i + 1] + m[5];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    push(x0); push(y0); push(x1); push(y1);
  });
  op('pathforall', () => {
    const close = pop(), curve = pop(), line = pop(), move = pop(), m = inverse(g.ctm), path = g.path.slice();
    looping(() => {
      for (const part of path) {
        for (let i = 1; i < part.length; i += 2) { push(m[0] * part[i] + m[2] * part[i + 1] + m[4]); push(m[1] * part[i] + m[3] * part[i + 1] + m[5]); }
        invoke(part[0] === 'M' ? move : part[0] === 'L' ? line : part[0] === 'C' ? curve : close);
      }
    });
  });
  // A rectangle, or several, as the operators that take them are given them: four numbers,
  // or an array of fours.
  function rectangles() {
    const top = pop();
    let list;
    if (top instanceof Arr) list = top.list();
    else if (top instanceof Str) throw new PSError('typecheck');
    else { push(top); list = numbers(4); }
    if (list.length % 4 || list.some((v) => typeof v !== 'number')) throw new PSError('typecheck');
    for (let i = 0; i < list.length; i += 4) {
      const [x, y, w, h] = list.slice(i, i + 4);
      moveTo(placed(x, y)); lineTo(placed(x + w, y)); lineTo(placed(x + w, y + h)); lineTo(placed(x, y + h)); g.path.push(['Z']);
    }
  }
  op('setbbox', () => { numbers(4); });
  op('ucache', () => {});

  // ---- clipping ----
  const clips = [];
  const clipTo = (rule) => { if (g.clip.length >= CLIPS) throw new PSError('limitcheck', 'clips nested too deep'); charge(g.path.length >> 4); g.clip = g.clip.concat({ path: g.path.slice(), rule }); };
  op('clip', () => clipTo('nonzero'));
  op('eoclip', () => clipTo('evenodd'));
  op('initclip', () => { g.clip = []; });
  op('clippath', () => { newPath(); g.path = g.clip.length ? g.clip[g.clip.length - 1].path.slice() : page.frame(); g.point = g.start = g.path.length ? [g.path[0][1], g.path[0][2]] : null; });
  op('rectclip', () => { newPath(); rectangles(); clipTo('nonzero'); newPath(); });
  op('clipsave', () => clips.push(g.clip));
  op('cliprestore', () => { if (clips.length) g.clip = clips.pop(); });

  // ---- colour ----
  // A colour is kept as the program gave it, in the colour space it gave it in, and made RGB
  // as it is painted with.
  const kindOf = (colors) => keyOf(colors.items[colors.start]);
  const partOf = (colors, i) => colors.items[colors.start + i];
  function parts(colors) {
    switch (kindOf(colors)) {
      case 'DeviceGray': case 'CIEBasedA': case 'Indexed': case 'Separation': return 1;
      case 'DeviceRGB': case 'CIEBasedABC': case 'CIEBasedDEF': return 3;
      case 'DeviceCMYK': case 'CIEBasedDEFG': return 4;
      case 'ICCBased': { const stream = partOf(colors, 1), n = stream instanceof Dict ? stream.map.get('N') : 3; return n === 1 || n === 4 ? n : 3; }
      case 'DeviceN': { const inks = partOf(colors, 1); if (!(inks instanceof Arr)) throw new PSError('typecheck'); return inks.length; }
      case 'Pattern': return colors.length > 1 ? parts(spaceOf(partOf(colors, 1))) : 0;
      default: throw new PSError('undefined', kindOf(colors) + ' colour space');
    }
  }
  const spaceOf = (v) => { if (v instanceof Name) return space(v.text); if (v instanceof Arr && v.length) return v; throw new PSError('typecheck'); };
  // The colour a tint of a named ink stands for, by the procedure the file gives for it.
  function tinted(colors, values) {
    values.forEach(push);
    invoke(partOf(colors, 3));
    const other = spaceOf(partOf(colors, 2));
    return rgbOf(other, numbers(parts(other)));
  }
  // The red, green and blue of a colour, or null for one that paints nothing.
  function rgbOf(colors, values) {
    switch (kindOf(colors)) {
      case 'DeviceGray': case 'CIEBasedA': return [values[0], values[0], values[0]];
      case 'DeviceRGB': case 'CIEBasedABC': case 'CIEBasedDEF': return values.slice(0, 3);
      case 'DeviceCMYK': case 'CIEBasedDEFG': return cmyk(unit(values[0]), unit(values[1]), unit(values[2]), unit(values[3]));
      case 'ICCBased': return values.length === 1 ? [values[0], values[0], values[0]] : values.length === 4 ? cmyk(unit(values[0]), unit(values[1]), unit(values[2]), unit(values[3])) : values.slice(0, 3);
      case 'Separation': {
        const ink = keyOf(partOf(colors, 1));
        if (ink === 'None') return null;
        if (ink === 'All') return [1 - values[0], 1 - values[0], 1 - values[0]];
        return tinted(colors, values);
      }
      case 'DeviceN': {
        const inks = partOf(colors, 1).list().map(keyOf);
        return inks.length && inks.every((ink) => ink === 'None') ? null : tinted(colors, values);
      }
      case 'Indexed': {
        const base = spaceOf(partOf(colors, 1)), n = parts(base), lookup = partOf(colors, 3), index = Math.max(0, Math.min(partOf(colors, 2), Math.round(values[0])));
        if (lookup instanceof Str) return rgbOf(base, Array.from(lookup.bytes.subarray(lookup.start + index * n, lookup.start + index * n + n), (v) => v / 255));
        push(index);
        invoke(lookup);
        return rgbOf(base, numbers(n));
      }
      default: return [0, 0, 0];
    }
  }
  function setSpace(colors) {
    const n = parts(colors), name = kindOf(colors);
    g.space = colors;
    g.pattern = null;
    g.color = name === 'DeviceCMYK' || name === 'CIEBasedDEFG' ? [0, 0, 0, 1] : name === 'Separation' || name === 'DeviceN' ? new Array(n).fill(1) : new Array(n).fill(0);
  }
  op('setcolorspace', () => setSpace(spaceOf(pop())));
  op('currentcolorspace', () => push(g.space));
  op('setcolor', () => {
    if (kindOf(g.space) === 'Pattern') { const pattern = pop(); g.color = numbers(parts(g.space)); g.pattern = pattern; return; }
    g.color = numbers(parts(g.space));
  });
  op('currentcolor', () => { g.color.forEach(push); if (kindOf(g.space) === 'Pattern') push(g.pattern); });
  const plain = (colors, n) => () => { g.space = colors; g.pattern = null; g.color = numbers(n); };
  op('setgray', plain(GRAY, 1));
  op('setrgbcolor', plain(RGB, 3));
  op('setcmykcolor', plain(CMYK, 4));
  op('sethsbcolor', () => {
    const [h, s, v] = numbers(3).map(unit), i = Math.floor(h * 6) % 6, f = h * 6 - Math.floor(h * 6), p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    g.space = RGB; g.pattern = null; g.color = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i];
  });
  // What the colour now set would be in another of the device's own spaces, by the
  // arithmetic PostScript gives for going between them.
  const now = () => (kindOf(g.space) === 'Pattern' ? [0, 0, 0] : rgbOf(g.space, g.color) || [1, 1, 1]);
  op('currentgray', () => { const name = kindOf(g.space); if (name === 'DeviceGray') return push(g.color[0]); const [r, gr, b] = name === 'DeviceCMYK' ? g.color.slice(0, 3).map((v) => 1 - Math.min(1, v + g.color[3])) : now(); return push(0.3 * r + 0.59 * gr + 0.11 * b); });
  op('currentrgbcolor', () => { const name = kindOf(g.space); (name === 'DeviceCMYK' ? g.color.slice(0, 3).map((v) => 1 - Math.min(1, v + g.color[3])) : now()).forEach(push); });
  op('currentcmykcolor', () => { if (kindOf(g.space) === 'DeviceCMYK') return g.color.forEach(push); if (kindOf(g.space) === 'DeviceGray') return [0, 0, 0, 1 - g.color[0]].forEach(push); const rgb = now(), k = 1 - Math.max(rgb[0], rgb[1], rgb[2]); return [1 - rgb[0] - k, 1 - rgb[1] - k, 1 - rgb[2] - k, k].forEach(push); });
  op('currenthsbcolor', () => {
    const [r, gr, b] = now(), max = Math.max(r, gr, b), min = Math.min(r, gr, b), d = max - min;
    let h = 0;
    if (d) h = max === r ? ((gr - b) / d + 6) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4;
    push(h / 6); push(max ? d / max : 0); push(max);
  });

  // ---- painting ----
  // What is painted with: a colour as SVG writes one, or null for what leaves no mark.
  function paint() {
    if (kindOf(g.space) === 'Pattern') {
      const shading = g.pattern instanceof Dict && g.pattern.map.get('PatternType') === 2 ? g.pattern.map.get('Shading') : null, blend = shading ? gradient(shading, g.pattern.matrix) : null;
      if (!blend) notes.add(shading ? 'gradients' : 'patterns');
      return blend;
    }
    const rgb = rgbOf(g.space, g.color);
    return rgb && hex(rgb);
  }
  // A pattern of tiles: the drawing a file gives for one tile, done again for each tile the
  // shape reaches, under the shape as a clip. So what comes of it is shapes, as the rest is.
  let tiling = 0;
  function tiled(rule) {
    const pattern = g.pattern, by = pattern.matrix, draw = pattern.map.get('PaintProc'), box = field(pattern, 'BBox', null), across = Math.abs(pattern.map.get('XStep')), down = Math.abs(pattern.map.get('YStep'));
    if (!by || !draw || !box || !across || !down || !g.path.length || tiling > 2) return false;
    const back = inverse(by);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const part of g.path) for (let i = 1; i < part.length; i += 2) {
      const x = back[0] * part[i] + back[2] * part[i + 1] + back[4], y = back[1] * part[i] + back[3] * part[i + 1] + back[5];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const first = [Math.floor((x0 - box[2]) / across) + 1, Math.floor((y0 - box[3]) / down) + 1], last = [Math.ceil((x1 - box[0]) / across) - 1, Math.ceil((y1 - box[1]) / down) - 1];
    // So many tiles each way, as numbers that can be counted through.
    const columns = last[0] - first[0] + 1, rows = last[1] - first[1] + 1;
    if (![first[0], first[1], last[0], last[1]].every(Number.isSafeInteger) || columns > TILES || rows > TILES || columns * rows > TILES) return false;
    const state = g, clip = g.clip.concat({ path: g.path.slice(), rule }), plain = pattern.map.get('PaintType') === 2 && g.space.length > 1;
    tiling++;
    try {
      for (let j = first[1]; j <= last[1]; j++) for (let i = first[0]; i <= last[0]; i++) {
        g = copyState(state);
        g.ctm = times([1, 0, 0, 1, i * across, j * down], by);
        g.clip = clip; g.path = []; g.point = g.start = null; g.pattern = null;
        if (plain) { g.space = spaceOf(partOf(state.space, 1)); g.color = state.color.slice(); } else { g.space = GRAY; g.color = [0]; }
        const depth = gstack.length;
        push(pattern);
        invoke(draw);
        gstack.length = Math.min(gstack.length, depth);
      }
    } finally {
      g = state;
      tiling--;
    }
    return true;
  }
  function fillPath(rule) {
    charge(g.path.length >> 4);
    if (kindOf(g.space) === 'Pattern' && g.pattern instanceof Dict && g.pattern.map.get('PatternType') === 1) { if (!tiled(rule)) notes.add('patterns'); newPath(); return; }
    const color = paint();
    if (color && g.path.length) page.fill(g.path, color, rule, g.clip);
    newPath();
  }
  // A line's width on the page: the program's, by how much the matrix in force enlarges. One
  // that the matrix stretches more one way than the other is drawn as if it did not.
  const enlarged = () => Math.sqrt(Math.abs(g.ctm[0] * g.ctm[3] - g.ctm[1] * g.ctm[2]));
  function strokePath() {
    charge(g.path.length >> 4);
    const color = paint(), by = enlarged();
    if (color && g.path.length) page.stroke(g.path, color, { width: g.width * by, cap: g.cap, join: g.join, miter: g.miter, dash: g.dash.map((v) => v * by), phase: g.phase * by }, g.clip);
    newPath();
  }
  op('fill', () => fillPath('nonzero'));
  op('eofill', () => fillPath('evenodd'));
  op('stroke', strokePath);
  const keeping = (body) => () => { const path = g.path, point = g.point, start = g.start; newPath(); try { body(); } finally { g.path = path; g.point = point; g.start = start; } };
  op('rectfill', keeping(() => { rectangles(); fillPath('nonzero'); }));
  op('rectstroke', keeping(() => { const by = given(), saved = g.ctm; rectangles(); if (by) g.ctm = times(matrixOf(by), g.ctm); strokePath(); g.ctm = saved; }));
  // A path a program keeps as a procedure of its own, to be painted when asked.
  const userPath = () => { const body = pop(); if (!(body instanceof Arr)) throw new PSError('typecheck'); invoke(new Arr(body.items, true, body.start, body.length)); };
  op('uappend', userPath);
  op('ufill', keeping(() => { userPath(); fillPath('nonzero'); }));
  op('ueofill', keeping(() => { userPath(); fillPath('evenodd'); }));
  op('ustroke', keeping(() => { const by = given(); userPath(); const saved = g.ctm; if (by) g.ctm = times(matrixOf(by), g.ctm); strokePath(); g.ctm = saved; }));
  op('upath', () => { pop(); push(new Arr([], true)); });

  // ---- what is still to come: gradients, images and text ----
  // Each takes what it is given, so that the program goes on from the right place, and says
  // that a part of the picture was left out.
  // ---- gradients ----
  // A shading says where a blend runs, along a line or between two circles, and gives its
  // colours by a function of how far along. SVG has the same two kinds of gradient and takes
  // its colours as stops, so the function is asked at its own joins, and between them too
  // where it is not a straight blend. Other kinds of shading are left out and said.
  const field = (dict, name, otherwise) => { const v = dict.map.get(name); return v === undefined ? otherwise : v instanceof Arr ? v.list() : v; };
  function valueAt(fn, t, piece) {
    tick();
    if (fn instanceof Arr) { const all = []; for (const one of fn.list()) for (const v of valueAt(one, t)) all.push(v); return all; }
    if (!(fn instanceof Dict)) throw new PSError('typecheck');
    const domain = field(fn, 'Domain', [0, 1]), x = Math.max(domain[0], Math.min(domain[1], t));
    switch (fn.map.get('FunctionType')) {
      case 2: { const from = field(fn, 'C0', [0]), to = field(fn, 'C1', [1]), by = Math.pow(x, field(fn, 'N', 1)); return from.map((v, i) => v + by * (to[i] - v)); }
      case 3: {
        const bounds = field(fn, 'Bounds', []), encode = field(fn, 'Encode', []), parts = field(fn, 'Functions', []);
        let k = piece;
        if (k === undefined) { k = 0; while (k < bounds.length && x >= bounds[k]) k++; }
        const low = k ? bounds[k - 1] : domain[0], high = k < bounds.length ? bounds[k] : domain[1];
        return valueAt(parts[k], high === low ? encode[2 * k] : encode[2 * k] + (x - low) * (encode[2 * k + 1] - encode[2 * k]) / (high - low));
      }
      case 0: {
        const size = field(fn, 'Size', [2])[0], bits = field(fn, 'BitsPerSample', 8), range = field(fn, 'Range', [0, 1]), decode = field(fn, 'Decode', range), from = fn.map.get('DataSource');
        if (![1, 2, 4, 8, 12, 16, 24, 32].includes(bits) || !Number.isInteger(size) || size < 1 || !Array.isArray(range) || !Array.isArray(decode) || range.length > 64) throw new PSError('rangecheck');
        const data = from instanceof Str ? from.slice() : from instanceof Source ? from.buffer.subarray(from.at, from.end) : EMPTY, outs = range.length / 2, top = 2 ** bits - 1;
        const at = (domain[1] === domain[0] ? 0 : (x - domain[0]) / (domain[1] - domain[0])) * (size - 1), i = Math.min(size - 2, Math.floor(at)), part = at - i;
        const sample = (n, c) => { let v = 0; for (let b = (n * outs + c) * bits, end = b + bits; b < end; b++) v = v * 2 + ((data[b >> 3] || 0) >> 7 - (b & 7) & 1); return v; };
        const out = [];
        for (let c = 0; c < outs; c++) { const v = size < 2 ? sample(0, c) : sample(i, c) + part * (sample(i + 1, c) - sample(i, c)); out.push(decode[2 * c] + v * (decode[2 * c + 1] - decode[2 * c]) / top); }
        return out;
      }
      default: throw new PSError('undefined', 'function type');
    }
  }
  function gradient(shading, by) {
    const type = shading.map.get('ShadingType'), coords = field(shading, 'Coords', null), fn = shading.map.get('Function');
    if ((type !== 2 && type !== 3) || !coords || !fn) return null;
    const colors = spaceOf(shading.map.get('ColorSpace')), domain = field(shading, 'Domain', [0, 1]);
    const stitched = fn instanceof Dict && fn.map.get('FunctionType') === 3, joins = stitched ? field(fn, 'Bounds', []) : [];
    const straight = (one) => one instanceof Dict && one.map.get('FunctionType') === 2 && field(one, 'N', 1) === 1;
    const plain = stitched ? field(fn, 'Functions', []).every(straight) : straight(fn);
    // A blend in more pieces than any is drawn in is left out, and said, as a kind not drawn is.
    if (joins.length > 1024) return null;
    const edges = [domain[0]].concat(joins.filter((t) => t > domain[0] && t < domain[1]), domain[1]), stops = [];
    const stop = (t, piece) => { const rgb = rgbOf(colors, valueAt(fn, t, piece)); stops.push({ at: domain[1] === domain[0] ? 0 : (t - domain[0]) / (domain[1] - domain[0]), color: hex(rgb || [1, 1, 1]) }); };
    for (let k = 0; k + 1 < edges.length; k++) {
      const steps = plain ? 1 : 12;
      for (let i = 0; i <= steps; i++) stop(edges[k] + (edges[k + 1] - edges[k]) * i / steps, stitched ? k : undefined);
    }
    return { type, coords, stops: stops.filter((one, i) => !i || one.at !== stops[i - 1].at || one.color !== stops[i - 1].color), matrix: by };
  }
  // A shading fills all that the clip lets through, which is commonly one shape, clipped to
  // for the purpose: that shape is painted, with the gradient, under the clips before it.
  // A shading given as triangles, each corner with a colour of its own, which is how a blend
  // that follows no line or circle is written (Illustrator's freeform gradient). SVG has
  // nothing of the kind, so it is drawn here, as a picture, at twice the page's own fineness.
  function mesh(shading) {
    const type = shading.map.get('ShadingType'), from = shading.map.get('DataSource'), colors = spaceOf(shading.map.get('ColorSpace'));
    const fn = shading.map.get('Function'), each = fn ? 1 : parts(colors), decode = field(shading, 'Decode', []), points = [];
    const tint = (values) => { const rgb = rgbOf(colors, fn ? valueAt(fn, values[0]) : values) || [1, 1, 1]; return rgb.map((v) => unit(v) * 255); };
    const corner = (x, y, values) => { const p = placed(x, y); return { x: p[0], y: p[1], c: tint(values) }; };
    if (from instanceof Arr) {
      const list = from.list(), step = (type === 4 ? 3 : 2) + each;
      for (let i = 0; i + step <= list.length; i += step) { const at = type === 4 ? i + 1 : i; points.push(Object.assign(corner(list[at], list[at + 1], list.slice(at + 2, at + 2 + each)), { flag: type === 4 ? list[i] : 0 })); }
    } else {
      const data = from instanceof Str ? from.slice() : from instanceof Source ? from.rest() : EMPTY, flagBits = type === 4 ? shading.map.get('BitsPerFlag') : 0, xy = shading.map.get('BitsPerCoordinate'), ink = shading.map.get('BitsPerComponent');
      if (![xy, ink].every((bits) => Number.isInteger(bits) && bits >= 1 && bits <= 32) || (type === 4 && ![2, 4, 8].includes(flagBits)) || decode.length < 4 + 2 * each) throw new PSError('rangecheck');
      let bit = 0;
      const take = (bits) => { let v = 0; for (let i = 0; i < bits; i++, bit++) v = v * 2 + (data[bit >> 3] >> 7 - (bit & 7) & 1); return v; };
      const scaled = (bits, i) => decode[i] + take(bits) * (decode[i + 1] - decode[i]) / (Math.pow(2, bits) - 1);
      while ((bit >> 3) + ((flagBits + 2 * xy + each * ink + 7) >> 3) <= data.length) {
        const flag = flagBits ? take(flagBits) : 0, x = scaled(xy, 0), y = scaled(xy, 2), values = [];
        for (let c = 0; c < each; c++) values.push(scaled(ink, 4 + 2 * c));
        if (points.length >= PATH) throw new PSError('limitcheck');
        points.push(Object.assign(corner(x, y, values), { flag }));
        bit = bit + 7 & ~7;
      }
    }
    const triangles = [];
    if (type === 4) {
      for (let i = 0, a = null, b = null, c = null; i < points.length; i++) {
        if (points[i].flag === 0) { if (i + 2 >= points.length) break; a = points[i]; b = points[i + 1]; c = points[i + 2]; i += 2; }
        else if (!c) continue;
        else if (points[i].flag === 1) { a = b; b = c; c = points[i]; }
        else { b = c; c = points[i]; }
        triangles.push([a, b, c]);
      }
    } else {
      const wide = shading.map.get('VerticesPerRow');
      if (!Number.isInteger(wide) || wide < 2) throw new PSError('rangecheck');
      for (let i = 0; i + wide + 1 < points.length; i++) if ((i + 1) % wide) triangles.push([points[i], points[i + 1], points[i + wide]], [points[i + 1], points[i + wide], points[i + wide + 1]]);
    }
    if (!triangles.length) return false;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    if (![x0, y0, x1, y1].every(Number.isFinite)) throw new PSError('rangecheck');
    const fine = Math.min(2, 1024 / Math.max(1, x1 - x0, y1 - y0)), wide = Math.max(1, Math.ceil((x1 - x0) * fine)), high = Math.max(1, Math.ceil((y1 - y0) * fine)), pixels = Buffer.alloc(spend(wide * high * 4));
    let covered = 0;
    for (const [a, b, c] of triangles) {
      if (covered > PIXELS) throw new PSError('limitcheck', 'a blend too large');
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (!area) continue;
      const left = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - x0) * fine)), right = Math.min(wide - 1, Math.ceil((Math.max(a.x, b.x, c.x) - x0) * fine));
      const top = Math.max(0, Math.floor((y1 - Math.max(a.y, b.y, c.y)) * fine)), foot = Math.min(high - 1, Math.ceil((y1 - Math.min(a.y, b.y, c.y)) * fine));
      covered += Math.max(0, foot - top + 1) * Math.max(0, right - left + 1);
      for (let py = top; py <= foot; py++) for (let px = left; px <= right; px++) {
        const x = x0 + (px + 0.5) / fine, y = y1 - (py + 0.5) / fine;
        const wa = ((b.x - x) * (c.y - y) - (c.x - x) * (b.y - y)) / area, wb = ((c.x - x) * (a.y - y) - (a.x - x) * (c.y - y)) / area, wc = 1 - wa - wb;
        if (wa < -0.01 || wb < -0.01 || wc < -0.01) continue;
        const to = (py * wide + px) * 4;
        for (let i = 0; i < 3; i++) pixels[to + i] = Math.round(wa * a.c[i] + wb * b.c[i] + wc * c.c[i]);
        pixels[to + 3] = 255;
      }
    }
    page.image({ type: 'png', pixels, alpha: true, wide, high, matrix: [1 / fine, 0, 0, -1 / fine, x0, y1] }, g.clip);
    return true;
  }
  op('shfill', () => {
    const shading = dictionary(), kindOfShading = shading.map.get('ShadingType');
    if (kindOfShading === 4 || kindOfShading === 5) { if (!mesh(shading)) notes.add('gradients'); return; }
    const blend = gradient(shading, g.ctm.slice());
    if (!blend) { notes.add('gradients'); return; }
    const last = g.clip[g.clip.length - 1];
    if (last) page.fill(last.path, blend, last.rule, g.clip.slice(0, -1));
    else page.fill(page.frame(), blend, 'nonzero', []);
  });
  op('makepattern', () => { const by = matrixOf(pop()), from = dictionary(), made = new Dict(); for (const [key, value] of from.map) made.map.set(key, value); made.matrix = times(by, g.ctm); push(made); });
  op('setpattern', () => { const pattern = pop(); if (kindOf(g.space) !== 'Pattern') g.space = space('Pattern'); g.color = numbers(parts(g.space)); g.pattern = pattern; });
  op('execform', () => { const form = dictionary(), draw = form.map.get('PaintProc'); if (!draw) throw new PSError('undefined', 'PaintProc'); const state = copyState(g); try { const by = form.map.get('Matrix'); if (by) g.ctm = times(matrixOf(by), g.ctm); push(form); invoke(draw); } finally { g = state; } });
  // ---- images ----
  // An image is so many rows of samples, read from a file, a string, or procedures that hand
  // out a piece at a time; where each colour has a source of its own the sources are asked
  // in turn, since they commonly read on through one file. The samples are made red, green
  // and blue by the colour space they are in and kept as a PNG, placed by the image's own
  // matrix and the one in force.
  function gathered(sources, need) {
    if (!Number.isInteger(need) || need < 0) throw new PSError('rangecheck');
    // Counted before any of it is gathered, and each source's samples put straight into
    // the room made for them, however small the pieces they come in. A string is all of
    // its source's data, over and over for as long as more is needed.
    const planes = sources.map(() => Buffer.alloc(spend(need))), had = sources.map(() => 0);
    while (had.some((n) => n < need)) {
      tick();
      let any = false;
      sources.forEach((one, i) => {
        if (had[i] >= need) return;
        const left = need - had[i];
        let part;
        if (one instanceof Source) { part = one.buffer.subarray(one.at, Math.min(one.end, one.at + left)); one.at += part.length; }
        else if (one instanceof Str) { if (one.length) { planes[i].fill(one.slice(), had[i]); had[i] = need; any = true; } return; }
        else if (one instanceof Arr) { invoke(one); part = string().slice().subarray(0, left); }
        else throw new PSError('typecheck');
        part.copy(planes[i], had[i]);
        if (part.length) { had[i] += part.length; any = true; }
      });
      if (!any) break;
    }
    return planes;
  }
  // The samples of one row, as numbers: `each` to a pixel, of `bits` bits.
  function row(plane, at, wide, each, bits, out, step, offset) {
    if (bits === 8) { for (let i = 0; i < wide * each; i++) out[i * step + offset] = plane[at + i]; return; }
    if (bits === 16 || bits === 12) {
      let held = 0, have = 0, from = at;
      for (let i = 0; i < wide * each; i++) { while (have < bits) { held = held << 8 | plane[from++]; have += 8; } out[i * step + offset] = held >>> have - bits & (1 << bits) - 1; have -= bits; held &= (1 << have) - 1; }
      return;
    }
    for (let i = 0; i < wide * each; i++) { const bit = i * bits; out[i * step + offset] = plane[at + (bit >> 3)] >> 8 - bits - (bit & 7) & (1 << bits) - 1; }
  }
  function drawImage(info) {
    const { wide, high, bits, each, sources, decode, colors, mask, by, shown, without } = info;
    if (![wide, high, bits, each].every(Number.isInteger) || ![1, 2, 4, 8, 12, 16].includes(bits) || each < 1 || each > 32) throw new PSError('rangecheck');
    if (!(wide > 0 && high > 0) || wide * high > PIXELS) { if (wide * high > PIXELS) throw new PSError('limitcheck', 'an image too large'); return; }
    const single = sources.length === 1;
    // A source for the whole image, or one for each of its colours, and nothing between.
    if (!single && sources.length !== each) throw new PSError('rangecheck');
    if (single && sources[0] instanceof Source && sources[0].jpeg) {
      const jpeg = sources[0].rest();
      if (sources[0].channels === 4 || mask || shown) { notes.add('images'); return; }
      page.image({ type: 'jpeg', data: jpeg, wide, high, matrix: times(inverse(by), g.ctm) }, g.clip);
      return;
    }
    // A mask that an image has of its own (ImageType 3) says where the image shows, a bit to
    // each sample of the mask, which may be more samples or fewer than the image has. It
    // comes one of three ways: in the image's data as a sample before each pixel's colours,
    // as many bits as theirs (1); in the image's data as rows of its own, a block of the
    // mask's rows before the image's rows for the same stretch (2); or in data of its own (3).
    if (shown) {
      if (![1, 2, 3].includes(shown.interleave) || (shown.interleave !== 3 && !single)) throw new PSError('typecheck');
      if (![shown.wide, shown.high].every((v) => Number.isInteger(v) && v > 0) || shown.wide * shown.high > PIXELS) throw new PSError('rangecheck');
      if (shown.interleave === 1 && (shown.wide !== wide || shown.high !== high)) throw new PSError('typecheck');
    }
    const lead = shown && shown.interleave === 1 ? 1 : 0, rowBytes = Math.ceil(wide * (single ? each + lead : 1) * bits / 8), maskBytes = shown ? Math.ceil(shown.wide / 8) : 0;
    let planes, maskPlane = null, rowAt = (y) => y * rowBytes, maskAt = (y) => y * maskBytes;
    if (shown && shown.interleave === 2) {
      // One of the two heights is so many times the other, and a block is the rows of each
      // for one row of the shorter: the mask's first.
      const blocks = Math.min(high, shown.high), ours = high / blocks, its = shown.high / blocks, block = its * maskBytes + ours * rowBytes;
      if (!Number.isInteger(ours) || !Number.isInteger(its)) throw new PSError('typecheck');
      planes = gathered(sources, block * blocks);
      maskPlane = planes[0];
      rowAt = (y) => Math.floor(y / ours) * block + its * maskBytes + (y % ours) * rowBytes;
      maskAt = (y) => Math.floor(y / its) * block + (y % its) * maskBytes;
    } else {
      planes = gathered(sources, rowBytes * high);
      if (shown && shown.interleave === 3) maskPlane = gathered([shown.from], maskBytes * shown.high)[0];
    }
    // Where the image shows, a byte to a sample: by its mask, or, for an image that leaves
    // a colour out of itself (ImageType 4), by whether a pixel's samples are that colour.
    const veil = shown || (without ? { wide, high } : null), cover = veil ? Buffer.alloc(spend(veil.wide * veil.high)) : null, shows = shown && shown.flip ? 1 : 0;
    if (maskPlane) for (let y = 0; y < veil.high; y++) for (let x = 0, at = maskAt(y); x < veil.wide; x++) cover[y * veil.wide + x] = (maskPlane[at + (x >> 3)] >> 7 - (x & 7) & 1) === shows ? 1 : 0;
    const top = (1 << bits) - 1, values = new Array(wide * (each + lead)), pixels = Buffer.alloc(spend(wide * high * (mask ? 4 : 3)));
    const kindOfSpace = mask ? null : kindOf(colors), seen = new Map();
    const inkNow = mask ? paint() : null, ink = typeof inkNow === 'string' ? inkNow.slice(1) : null;
    if (mask && !ink) { if (inkNow) notes.add('images'); return; }
    const inked = mask ? [parseInt(ink.slice(0, 2), 16), parseInt(ink.slice(2, 4), 16), parseInt(ink.slice(4, 6), 16)] : null;
    const spans = decode.length === each * 2 ? decode : null;
    // A colour once worked out is kept by its samples: as one number while that many bits
    // make an exact one, and otherwise as their text.
    const exact = each * bits <= 52;
    for (let y = 0; y < high; y++) {
      if (single) row(planes[0], rowAt(y), wide, each + lead, bits, values, 1, 0);
      else for (let c = 0; c < each; c++) row(planes[c], rowAt(y), wide, 1, bits, values, each, c);
      for (let x = 0; x < wide; x++) {
        const at = x * (each + lead) + lead;
        if (mask) {
          const to = (y * wide + x) * 4, on = values[at] === (info.polarity ? 1 : 0);
          pixels[to] = inked[0]; pixels[to + 1] = inked[1]; pixels[to + 2] = inked[2]; pixels[to + 3] = on ? 255 : 0;
          continue;
        }
        // A mask's sample among the image's own is nothing or all ones, and anything else is
        // taken for all ones. A colour is left out where every sample of a pixel is within
        // what is given for it, as the samples came, before they are made a colour.
        if (lead) cover[y * wide + x] = (values[at - 1] ? 1 : 0) === shows ? 1 : 0;
        else if (without) { let within = true; for (let c = 0; c < each && within; c++) within = values[at + c] >= without[2 * c] && values[at + c] <= without[2 * c + 1]; cover[y * wide + x] = within ? 0 : 1; }
        const to = (y * wide + x) * 3;
        if (bits === 8 && !spans.flip && kindOfSpace === 'DeviceRGB') { pixels[to] = values[at]; pixels[to + 1] = values[at + 1]; pixels[to + 2] = values[at + 2]; continue; }
        if (bits === 8 && !spans.flip && kindOfSpace === 'DeviceGray') { pixels[to] = pixels[to + 1] = pixels[to + 2] = values[at]; continue; }
        let key = values[at];
        if (exact) for (let c = 1; c < each; c++) key = key * (top + 1) + values[at + c];
        else key = values.slice(at, at + each).join();
        let rgb = seen.get(key);
        if (rgb === undefined) {
          const color = [];
          for (let c = 0; c < each; c++) color.push(spans[c * 2] + values[at + c] * (spans[c * 2 + 1] - spans[c * 2]) / top);
          rgb = (rgbOf(colors, color) || [1, 1, 1]).map((v) => Math.round(unit(v) * 255));
          if (seen.size < 1 << 20) seen.set(key, rgb);
        }
        pixels[to] = rgb[0]; pixels[to + 1] = rgb[1]; pixels[to + 2] = rgb[2];
      }
    }
    if (!veil) { page.image({ type: 'png', pixels, alpha: !!mask, wide, high, matrix: times(inverse(by), g.ctm) }, g.clip); return; }
    // The image and what says where it shows, as one picture, as fine each way as the finer
    // of the two: each of its pixels has its colour from the image and whether it shows
    // from the mask, by where its middle falls in each. A mask covers the place its image
    // does, as it is required to, so its own matrix, which can only say so, is not gone by.
    const across = Math.max(wide, veil.wide), down = Math.max(high, veil.high);
    if (across * down > PIXELS) throw new PSError('limitcheck', 'an image too large');
    const whole = Buffer.alloc(spend(across * down * 4));
    for (let y = 0; y < down; y++) {
      const imageRow = Math.floor((y + 0.5) * high / down) * wide, maskRow = Math.floor((y + 0.5) * veil.high / down) * veil.wide;
      for (let x = 0; x < across; x++) {
        const from = (imageRow + Math.floor((x + 0.5) * wide / across)) * 3, to = (y * across + x) * 4;
        whole[to] = pixels[from]; whole[to + 1] = pixels[from + 1]; whole[to + 2] = pixels[from + 2];
        whole[to + 3] = cover[maskRow + Math.floor((x + 0.5) * veil.wide / across)] ? 255 : 0;
      }
    }
    page.image({ type: 'png', pixels: whole, alpha: true, wide: across, high: down, matrix: times(inverse(times(by, [across / wide, 0, 0, down / high, 0, 0])), g.ctm) }, g.clip);
  }
  // The spans a sample's range is laid over, with whether they are the plain ones, which
  // most are and which need no arithmetic.
  function spansOf(list, each, colors, bits) {
    const spans = Array.isArray(list) && list.length === each * 2 && list.every((v) => typeof v === 'number') ? list : [];
    if (!spans.length) for (let c = 0; c < each; c++) spans.push(0, colors && kindOf(colors) === 'Indexed' ? (1 << bits) - 1 : 1);
    spans.flip = spans.some((v, i) => v !== (i % 2));
    return spans;
  }
  function image(how) {
    if (stack[sp - 1] instanceof Dict) {
      const d = pop(), type = d.map.get('ImageType') || 1;
      if (type !== 1) {
        // An image with a mask of its own (type 3), whose own samples are told of in a
        // dictionary beside the mask's, or one that leaves a colour out of itself (type 4).
        const data = type === 3 ? d.map.get('DataDict') : d;
        if ((type !== 3 && type !== 4) || !(data instanceof Dict)) throw new PSError('typecheck');
        const from = data.map.get('DataSource'), many = data.map.get('MultipleDataSources') === true, bits = data.map.get('BitsPerComponent'), list = data.map.get('Decode');
        if (!(list instanceof Arr)) throw new PSError('typecheck');
        const each = list.length / 2;
        if (many && (!(from instanceof Arr) || from.length !== each)) throw new PSError('rangecheck');
        const drawn = { wide: data.map.get('Width'), high: data.map.get('Height'), bits, each, sources: many ? from.list() : [from], decode: spansOf(list.list(), each, g.space, bits), colors: g.space, mask: false, by: matrixOf(data.map.get('ImageMatrix')) };
        if (type === 4) {
          // The colour left out: a value for each of a pixel's samples, or a least and a most.
          const color = d.map.get('MaskColor'), given = color instanceof Arr ? color.list() : [];
          if ((given.length !== each && given.length !== each * 2) || given.some((v) => typeof v !== 'number')) throw new PSError('typecheck');
          drawn.without = given.length === each ? given.flatMap((v) => [v, v]) : given;
        } else {
          // A sample of the mask that its Decode makes 0 is where the image shows.
          const m = d.map.get('MaskDict'), spans = m instanceof Dict ? m.map.get('Decode') : null;
          if (!(spans instanceof Arr)) throw new PSError('typecheck');
          drawn.shown = { wide: m.map.get('Width'), high: m.map.get('Height'), interleave: d.map.get('InterleaveType'), from: m.map.get('DataSource'), flip: spans.items[spans.start] === 1 };
        }
        return drawImage(drawn);
      }
      const from = d.map.get('DataSource'), many = d.map.get('MultipleDataSources') === true, bits = d.map.get('BitsPerComponent') || 1, list = d.map.get('Decode');
      if (list !== undefined && !(list instanceof Arr)) throw new PSError('typecheck');
      const each = how === 'mask' ? 1 : list ? list.length / 2 : parts(g.space);
      return drawImage({ wide: d.map.get('Width'), high: d.map.get('Height'), bits, each, sources: many ? from.list() : [from], decode: spansOf(list && list.list(), each, how === 'mask' ? null : g.space, bits),
        colors: g.space, mask: how === 'mask', polarity: !!list && list.items[list.start] === 1, by: matrixOf(d.map.get('ImageMatrix')) });
    }
    let each = 1, many = false;
    if (how === 'color') { each = number(); many = boolean(); }
    const sources = [];
    for (let i = many ? each : 1; i > 0; i--) sources.push(pop());
    sources.reverse();
    const by = matrixOf(pop()), polarity = how === 'mask' ? boolean() : false, bits = how === 'mask' ? 1 : number(), high = number(), wide = number();
    const colors = each === 1 ? GRAY : each === 3 ? RGB : CMYK;
    return drawImage({ wide, high, bits, each, sources, decode: spansOf(null, each, colors, bits), colors, mask: how === 'mask', polarity, by });
  }
  op('image', () => image('gray'));
  op('colorimage', () => image('color'));
  op('imagemask', () => image('mask'));

  // Fonts: a font is a dictionary and is kept and handed about as one, and what is shown in
  // it is not yet drawn.
  const fonts = category('Font');
  set('FontDirectory', fonts);
  set('GlobalFontDirectory', fonts);
  set('SharedFontDirectory', fonts);
  function fontNamed(name) {
    const found = fonts.map.get(name);
    if (found) return found;
    const font = table({ FontName: lit(name), FontType: 1, FontMatrix: listed([0.001, 0, 0, 0.001, 0, 0]), FontBBox: listed([0, 0, 1000, 1000]), Encoding: encodings.StandardEncoding,
      CharStrings: new Dict(), Private: new Dict(), PaintType: 0 });
    font.font = true;
    return font;
  }
  op('findfont', () => push(fontNamed(keyOf(pop()))));
  op('definefont', () => { const font = dictionary(), key = pop(); font.font = true; fonts.map.set(keyOf(key), font); push(font); });
  op('undefinefont', () => { fonts.map.delete(keyOf(pop())); });
  const sized = (by) => { const font = dictionary(), made = new Dict(); for (const [key, value] of font.map) made.map.set(key, value); made.font = true; const was = font.map.get('FontMatrix'); made.map.set('FontMatrix', listed(times(was instanceof Arr ? matrixOf(was) : IDENTITY, by))); return made; };
  op('scalefont', () => { const size = number(); push(sized([size, 0, 0, size, 0, 0])); });
  op('makefont', () => { const by = matrixOf(pop()); push(sized(by)); });
  op('setfont', () => { g.font = dictionary(); });
  op('currentfont', () => push(g.font || fontNamed('Courier')));
  op('rootfont', () => push(g.font || fontNamed('Courier')));
  op('selectfont', () => { const size = pop(); push(fontNamed(keyOf(pop()))); g.font = sized(size instanceof Arr ? matrixOf(size) : [size, 0, 0, size, 0, 0]); });
  op('composefont', () => { const descendants = array(), map = pop(), key = pop(), font = table({ FontName: key, FontType: 0, FMapType: 9, FontMatrix: listed(IDENTITY.slice()), CMap: map, FDepVector: descendants, Encoding: listed([0]) }); font.font = true; fonts.map.set(keyOf(key), font); push(font); });
  // ---- text ----
  // Text is drawn as the outlines of its letters, which is how it looks whatever fonts the
  // Mac it lands on has. A font in an EPS carries those outlines, in one of several forms:
  // as procedures of the file's own (Type 3), which are run as any other; as Type 1
  // charstrings; or as a TrueType font's tables (Type 42). Text in a font of another form is
  // left out, and said.
  const glyphs = new WeakMap();
  // What stands in for the page while a letter that is a procedure of the file's own is run
  // only to be measured, or for an outline it has none of: it would otherwise be painted.
  const painted = page, unpainted = { frame: () => painted.frame(), fill() {}, stroke() {}, image() {} };
  let charWidth = null;
  op('setcharwidth', () => { charWidth = numbers(2); });
  op('setcachedevice', () => { charWidth = numbers(6).slice(0, 2); });
  op('setcachedevice2', () => { charWidth = numbers(10).slice(0, 2); });
  const shifted = (path, m) => path.map((part) => { const out = [part[0]]; for (let i = 1; i < part.length; i += 2) out.push(m[0] * part[i] + m[2] * part[i + 1] + m[4], m[1] * part[i] + m[3] * part[i + 1] + m[5]); return out; });

  // A Type 1 charstring, read into a path: the letter's outline in the font's own units.
  function type1(font, code, depth) {
    const priv = font.map.get('Private'), subrs = priv instanceof Dict && priv.map.get('Subrs'), skip = priv instanceof Dict && typeof priv.map.get('lenIV') === 'number' ? priv.map.get('lenIV') : 4;
    const plain = (cipher) => { const out = Buffer.alloc(spend(cipher.length)); let key = 4330; for (let i = 0; i < cipher.length; i++) { const c = cipher.bytes[cipher.start + i]; out[i] = c ^ key >> 8; key = (c + key) * 52845 + 22719 & 65535; } return out.subarray(skip); };
    const path = [], args = [], extra = [], flex = [];
    let x = 0, y = 0, width = [0, 0], side = 0, flexing = false, open = false, done = false;
    const move = (dx, dy) => { x += dx; y += dy; if (flexing) { flex.push([x, y]); return; } path.push(['M', x, y]); open = true; };
    const line = (dx, dy) => { x += dx; y += dy; path.push(['L', x, y]); };
    const curve = (a, b, c, d, e, f) => { const x1 = x + a, y1 = y + b, x2 = x1 + c, y2 = y1 + d; x = x2 + e; y = y2 + f; path.push(['C', x1, y1, x2, y2, x, y]); };
    let steps = 0;
    function runCode(bytes, level) {
      if (level > 10) return;
      for (let i = 0; i < bytes.length && !done;) {
        if (++steps > GLYPH) throw new PSError('limitcheck', 'a letter without end');
        const v = bytes[i++];
        if (v >= 32) {
          if (v <= 246) args.push(v - 139);
          else if (v <= 250) args.push((v - 247) * 256 + bytes[i++] + 108);
          else if (v <= 254) args.push(-(v - 251) * 256 - bytes[i++] - 108);
          else { args.push(bytes.readInt32BE(i)); i += 4; }
          continue;
        }
        switch (v === 12 ? 100 + bytes[i++] : v) {
          case 13: side = args[0]; width = [args[1], 0]; x = side; y = 0; break;
          case 107: side = args[0]; width = [args[2], args[3]]; x = args[0]; y = args[1]; break;
          case 21: move(args[0], args[1]); break;
          case 22: move(args[0], 0); break;
          case 4: move(0, args[0]); break;
          case 5: line(args[0], args[1]); break;
          case 6: line(args[0], 0); break;
          case 7: line(0, args[0]); break;
          case 8: curve(args[0], args[1], args[2], args[3], args[4], args[5]); break;
          case 30: curve(0, args[0], args[1], args[2], args[3], 0); break;
          case 31: curve(args[0], 0, args[1], args[2], 0, args[3]); break;
          case 9: if (open) { path.push(['Z']); open = false; } break;
          case 14: done = true; break;
          case 10: { const n = args.pop(), sub = subrs instanceof Arr && subrs.items[subrs.start + n]; if (sub instanceof Str) runCode(plain(sub), level + 1); continue; }
          case 11: return;
          case 112: { const d = args.pop(), n = args.pop(); args.push(n / d); continue; }
          case 116: {
            const which = args.pop(), n = args.pop(), given = args.splice(args.length - n, n);
            if (which === 1) { flexing = true; flex.length = 0; }
            else if (which === 0 && flex.length >= 7) {
              flexing = false;
              const p = flex;
              path.push(['C', p[1][0], p[1][1], p[2][0], p[2][1], p[3][0], p[3][1]], ['C', p[4][0], p[4][1], p[5][0], p[5][1], p[6][0], p[6][1]]);
              x = p[6][0]; y = p[6][1];
              extra.push(given[2], given[1]);
            } else if (which !== 2) for (let k = given.length - 1; k >= 0; k--) extra.push(given[k]);
            continue;
          }
          case 117: args.push(extra.length ? extra.pop() : 0); continue;
          case 133: x = args[0]; y = args[1]; break;
          case 106: {
            // A letter with an accent: two other letters of the font, the accent set over the first.
            const [asb, adx, ady, base, accent] = args, name = (n) => STANDARD_ENCODING[n];
            const one = depth < 3 && outline(font, name(base), depth + 1), two = depth < 3 && outline(font, name(accent), depth + 1);
            if (one) path.push(...one.path);
            if (two) path.push(...shifted(two.path, [1, 0, 0, 1, side + adx - asb, ady]));
            done = true;
            break;
          }
          default: break;
        }
        args.length = 0;
      }
    }
    runCode(plain(code), 0);
    return { path, width, side };
  }

  // A TrueType letter: its contours, of points on the curve and points that only pull it.
  // A font's tables are kept by the array that holds them, which the font at every size it
  // is set in shares: they are put together and counted once, however many sizes there are.
  const tables = new WeakMap();
  let glyphParts = 0;
  function type42(font, index, depth) {
    if (!depth) glyphParts = 0;
    if (++glyphParts > 512) throw new PSError('limitcheck', 'a letter without end');
    const parts = font.map.get('sfnts');
    if (!(parts instanceof Arr)) return null;
    let made = tables.get(parts);
    if (!made) {
      // Each string of the font ends in a byte that is no part of it where its length is odd.
      const pieces = parts.list().filter((part) => part instanceof Str);
      spend(pieces.reduce((sum, part) => sum + part.length, 0));
      const all = Buffer.concat(pieces.map((part) => part.slice().subarray(0, part.length - (part.length & 1))));
      if (all.length < 12 || 12 + all.readUInt16BE(4) * 16 > all.length) throw new PSError('invalidfont');
      tables.set(parts, made = { all });
      for (let i = 0, n = all.readUInt16BE(4); i < n; i++) made[all.latin1Slice(12 + i * 16, 16 + i * 16)] = { at: all.readUInt32BE(20 + i * 16), length: all.readUInt32BE(24 + i * 16) };
    }
    const { all, head, loca, glyf, hmtx, hhea } = made;
    // A font may keep each letter's outline by itself (GlyphDirectory), out of the tables,
    // which is how Illustrator writes one for an interpreter of the third level.
    const apart = font.map.get('GlyphDirectory'), kept = apart instanceof Dict ? apart.map.get(index) : apart instanceof Arr ? apart.items[apart.start + index] : undefined;
    if (!head || (!(apart instanceof Dict || apart instanceof Arr) && (!loca || !glyf)) || depth > 4) return null;
    const em = all.readUInt16BE(head.at + 18), long = all.readInt16BE(head.at + 50) === 1;
    const where = (n) => (long ? all.readUInt32BE(loca.at + n * 4) : all.readUInt16BE(loca.at + n * 2) * 2);
    const metrics = hhea && hmtx ? all.readUInt16BE(hhea.at + 34) : 0, width = metrics ? all.readUInt16BE(hmtx.at + Math.min(index, metrics - 1) * 4) / em : 0;
    const path = [], lone = apart instanceof Dict || apart instanceof Arr, data = lone ? (kept instanceof Str ? kept.slice() : EMPTY) : all;
    let at = lone ? 0 : glyf.at + where(index);
    if (lone ? data.length > 10 : where(index + 1) > where(index)) {
      const count = data.readInt16BE(at);
      at += 10;
      if (count >= 0) {
        const ends = [];
        for (let i = 0; i < count; i++, at += 2) ends.push(data.readUInt16BE(at));
        at += 2 + data.readUInt16BE(at);
        const total = count ? ends[count - 1] + 1 : 0, flags = [];
        while (flags.length < total) { const f = data[at++]; flags.push(f); if (f & 8) for (let r = data[at++]; r > 0; r--) flags.push(f); }
        const read = (short, same) => { const out = []; let v = 0; for (const f of flags) { if (f & short) { const d = data[at++]; v += f & same ? d : -d; } else if (!(f & same)) { v += data.readInt16BE(at); at += 2; } out.push(v / em); } return out; };
        const xs = read(2, 16), ys = read(4, 32);
        for (let c = 0, first = 0; c < count; first = ends[c] + 1, c++) {
          const points = [];
          for (let i = first; i <= ends[c]; i++) points.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) });
          if (!points.length) continue;
          // Between two points that only pull, the curve passes through the middle of them.
          const full = [];
          points.forEach((point, i) => { const before = points[(i + points.length - 1) % points.length]; if (!point.on && !before.on) full.push({ x: (point.x + before.x) / 2, y: (point.y + before.y) / 2, on: true }); full.push(point); });
          const start = full.findIndex((point) => point.on), turned = full.slice(start).concat(full.slice(0, start));
          path.push(['M', turned[0].x, turned[0].y]);
          for (let i = 1, from = turned[0]; i <= turned.length; i++) {
            const point = turned[i % turned.length];
            if (point.on) { path.push(['L', point.x, point.y]); from = point; continue; }
            const to = turned[(i + 1) % turned.length];
            path.push(['C', from.x + 2 / 3 * (point.x - from.x), from.y + 2 / 3 * (point.y - from.y), to.x + 2 / 3 * (point.x - to.x), to.y + 2 / 3 * (point.y - to.y), to.x, to.y]);
            from = to; i++;
          }
          path.push(['Z']);
        }
      } else {
        // A letter made of other letters, each moved and sized.
        for (let more = true; more;) {
          const f = data.readUInt16BE(at), part = data.readUInt16BE(at + 2);
          at += 4;
          let dx = 0, dy = 0, m = [1, 0, 0, 1];
          if (f & 1) { dx = data.readInt16BE(at); dy = data.readInt16BE(at + 2); at += 4; } else { dx = data.readInt8(at); dy = data.readInt8(at + 1); at += 2; }
          const fixed = () => { const v = data.readInt16BE(at) / 16384; at += 2; return v; };
          if (f & 8) { const v = fixed(); m = [v, 0, 0, v]; } else if (f & 64) { m = [fixed(), 0, 0, fixed()]; } else if (f & 128) { m = [fixed(), fixed(), fixed(), fixed()]; }
          const inner = type42(font, part, depth + 1);
          if (inner) path.push(...shifted(inner.path, [m[0], m[1], m[2], m[3], f & 2 ? dx / em : 0, f & 2 ? dy / em : 0]));
          more = !!(f & 32);
        }
      }
    }
    return { path, width: [width, 0] };
  }

  // The outline of a font's letter, by its name, kept once made.
  function outline(font, name, depth) {
    let known = glyphs.get(font);
    if (!known) glyphs.set(font, known = new Map());
    if (known.has(name)) return known.get(name);
    const strings = font.map.get('CharStrings'), type = font.map.get('FontType');
    let code = strings instanceof Dict ? strings.map.get(name) : undefined, made = null;
    if (code === undefined && strings instanceof Dict) code = strings.map.get('.notdef');
    // A font whose own data is not sound has its letters left out, as one of a form not
    // read has: what is wrong with it is found as a letter is read, past the data's end.
    try {
      if (type === 1 && code instanceof Str) made = type1(font, code, depth || 0);
      else if (type === 42 && typeof code === 'number') made = type42(font, code, depth || 0);
    } catch (e) {
      if (e instanceof PSError) throw e;
    }
    known.set(name, made);
    return made;
  }

  // Shows a string in the font now set. `spaced` gives, for each character, what is added to
  // its own advance, or takes its place; `kept` is where the outlines go where they are not
  // to be painted (charpath).
  function showing(text, spaced, kept) {
    const font = g.font;
    if (!font || !g.point) { if (!g.point) throw new PSError('nocurrentpoint'); notes.add('text'); return; }
    const type = font.map.get('FontType'), fm = matrixOf(font.map.get('FontMatrix')), encodingOf = font.map.get('Encoding'), all = [];
    if (type !== 1 && type !== 3 && type !== 42) { notes.add('text'); return; }
    const color = kept || type === 3 ? null : paint();
    for (let i = 0; i < text.length; i++) {
      tick();
      const code = text.bytes[text.start + i], at = here(), to = times(fm, times([1, 0, 0, 1, at[0], at[1]], g.ctm));
      const name = encodingOf instanceof Arr && code < encodingOf.length ? keyOf(encodingOf.items[encodingOf.start + code]) : '.notdef';
      let width = [0, 0];
      if (type === 3) {
        const state = copyState(g), build = font.map.get('BuildGlyph'), old = font.map.get('BuildChar');
        charWidth = null;
        if (gstack.length < NESTED) {
          gstack.push({ state, saved: false });
          const shown = page;
          if (kept) page = unpainted;
          try {
            g.ctm = to; newPath();
            push(font);
            if (build) { push(lit(name)); invoke(build); } else if (old) { push(code); invoke(old); } else pop();
          } finally {
            page = shown;
            gstack.pop();
            g = state;
          }
        }
        if (charWidth) width = charWidth;
      } else {
        const glyph = outline(font, name);
        if (!glyph) notes.add('text');
        else { all.push(...shifted(glyph.path, to)); width = glyph.width; }
      }
      const step = spaced(i, code, [fm[0] * width[0] + fm[2] * width[1], fm[1] * width[0] + fm[3] * width[1]]);
      moveTo(placed(at[0] + step[0], at[1] + step[1]));
    }
    if (!all.length) return;
    if (kept) { const point = g.point, start = g.start; for (const part of all) g.path.push(part); g.point = point; g.start = start; g.path.push(['M', point[0], point[1]]); } else if (color) page.fill(all, color, 'nonzero', g.clip);
  }
  const plainly = (i, code, own) => own;
  op('show', () => showing(string(), plainly));
  op('ashow', () => { const text = string(), [ax, ay] = numbers(2); showing(text, (i, code, own) => [own[0] + ax, own[1] + ay]); });
  op('widthshow', () => { const text = string(), [cx, cy, char] = numbers(3); showing(text, (i, code, own) => (code === char ? [own[0] + cx, own[1] + cy] : own)); });
  op('awidthshow', () => { const text = string(), [cx, cy, char, ax, ay] = numbers(5); showing(text, (i, code, own) => [own[0] + ax + (code === char ? cx : 0), own[1] + ay + (code === char ? cy : 0)]); });
  // The advances a program gives outright, as numbers in an array or packed in a string.
  const advances = (v) => { if (v instanceof Arr) return v.list(); throw new PSError('typecheck'); };
  op('xshow', () => { const by = advances(pop()), text = string(); showing(text, (i) => [by[i] || 0, 0]); });
  op('yshow', () => { const by = advances(pop()), text = string(); showing(text, (i) => [0, by[i] || 0]); });
  op('xyshow', () => { const by = advances(pop()), text = string(); showing(text, (i) => [by[2 * i] || 0, by[2 * i + 1] || 0]); });
  op('kshow', () => { const text = string(); pop(); showing(text, plainly); });
  op('cshow', () => { string(); pop(); notes.add('text'); });
  op('glyphshow', () => { pop(); notes.add('text'); });
  op('stringwidth', () => {
    const text = string(), state = copyState(g);
    let total = [0, 0];
    try {
      if (!g.point) moveTo(placed(0, 0));
      const from = here();
      showing(text, plainly, []);
      const to = here();
      total = [to[0] - from[0], to[1] - from[1]];
    } finally {
      g = state;
    }
    push(total[0]); push(total[1]);
  });
  op('charpath', () => { boolean(); showing(string(), plainly, true); });
  // The part of a font that is written in a cipher: taken out of it and run as the rest is.
  op('eexec', () => {
    const from = dataFrom(pop());
    while (WHITE[from.peek()]) from.read();
    // The cipher's part ends in 512 zeros and a `cleartomark`, which the file goes on from.
    // So that is as far as is taken out of the cipher, and not the rest of a file that may
    // be long and have many fonts.
    const mark = from.buffer.indexOf('cleartomark', from.at, 'latin1'), end = mark < 0 || mark + 11 > from.end ? from.end : mark;
    const start = from.buffer.subarray(from.at, Math.min(end, from.at + 4)), inHex = start.length === 4 && start.every((c) => HEX[c] >= 0 || WHITE[c]);
    const text = inHex ? FILTERS.ASCIIHexDecode(new Source(from.buffer, from.at, end)) : Buffer.from(from.buffer.subarray(from.at, from.at + spend(end - from.at)));
    let key = 55665;
    for (let i = 0; i < text.length; i++) { const c = text[i]; text[i] = c ^ key >> 8; key = (c + key) * 52845 + 22719 & 65535; }
    const plain = new Source(text, 4);
    dicts.push(systemdict);
    try {
      run(plain);
    } finally {
      if (dicts[dicts.length - 1] === systemdict) dicts.pop();
    }
    if (end < from.end) from.at = end;
  });

  return {
    // A program that stops itself, or quits, has ended: what it painted stands.
    run(bytes, start, end) { try { run(new Source(bytes, start, end)); } catch (e) { if (e !== STOP) throw e; } },
  };
}

// ---- the page ----
// What was painted, and the SVG of it. A shape is kept as it was painted, in the file's own
// coordinates, and written out at the end, when the size of the page is known: the file's
// bounding box where it names one, and otherwise the room its shapes take.

// A number as SVG has it. One that is no number, which a program can come to, is written as
// nothing, so that what is written is always SVG.
const figure = (v, fine) => (Number.isFinite(v) ? String(Math.round(v * (fine || 1000)) / (fine || 1000)) : '0');
const alike = (a, b) => a.length === b.length && a.every((part, i) => part.length === b[i].length && part.every((v, j) => v === b[i][j] || Math.abs(v - b[i][j]) < 1e-6));
const SHEET = [0, 0, 612, 792];
const CAPS = ['butt', 'round', 'square'];
const JOINS = ['miter', 'round', 'bevel'];

// A PNG of pixels, three bytes each or four with how much of each shows.
function png(pixels, wide, high, alpha) {
  const each = alpha ? 4 : 3, rows = Buffer.alloc((wide * each + 1) * high);
  for (let y = 0; y < high; y++) pixels.copy(rows, y * (wide * each + 1) + 1, y * wide * each, (y + 1) * wide * each);
  const chunk = (name, data) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    out.write(name, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, data.length + 8)), data.length + 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(wide, 0); head.writeUInt32BE(high, 4); head[8] = 8; head[9] = alpha ? 6 : 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// The corners of a picture on the page, as a path, for the room it takes.
function pictured(picture) {
  const m = picture.matrix, at = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  return [[0, 0], [picture.wide, 0], [picture.wide, picture.high], [0, picture.high]].map(([x, y]) => ['L', ...at(x, y)]);
}

// A picture as it is kept: made a PNG as it is painted, so that its pixels can go. One that
// lies square on the page but turned over is turned over in its own pixels first, so that it
// can be given a place and a size and no matrix; which way up it lies does not hang on where
// the page begins, so this can be settled before that is known.
function madePicture(picture) {
  if (picture.type !== 'png') return picture;
  let { pixels, matrix } = picture;
  const { wide, high } = picture, each = picture.alpha ? 4 : 3, square = Math.abs(matrix[1]) < 1e-9 && Math.abs(matrix[2]) < 1e-9;
  if (square && matrix[3] > 0) {
    const turned = Buffer.alloc(pixels.length);
    for (let y = 0; y < high; y++) pixels.copy(turned, (high - 1 - y) * wide * each, y * wide * each, (y + 1) * wide * each);
    pixels = turned;
    matrix = times([1, 0, 0, -1, 0, high], matrix);
  }
  if (square && matrix[0] < 0) {
    const turned = Buffer.alloc(pixels.length);
    for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) pixels.copy(turned, (y * wide + wide - 1 - x) * each, (y * wide + x) * each, (y * wide + x + 1) * each);
    pixels = turned;
    matrix = times([-1, 0, 0, 1, wide, 0], matrix);
  }
  const data = png(pixels, wide, high, picture.alpha);
  spend(data.length);
  return { type: 'png', data, wide, high, matrix };
}

// A picture as SVG has it: given its place and size where it lies square on the page, and
// placed by a matrix where it is turned or sheared.
function placed(picture, frame) {
  const m = times(picture.matrix, [1, 0, 0, -1, -frame[0], frame[3]]), { wide, high } = picture;
  const link = ' xlink:href="data:image/' + picture.type + ';base64,' + picture.data.toString('base64') + '"';
  if (Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && m[0] > 0 && m[3] > 0) return '<image x="' + figure(m[4]) + '" y="' + figure(m[5]) + '" width="' + figure(m[0] * wide) + '" height="' + figure(m[3] * high) + '" preserveAspectRatio="none"' + link + '/>';
  return '<image width="' + wide + '" height="' + high + '" preserveAspectRatio="none" transform="matrix(' + m.map((v) => figure(v, 1e6)).join(' ') + ')"' + link + '/>';
}

function writer(box) {
  const shapes = [];

  // Whether a clip is no clip: a rectangle that the whole page is inside, which a file from
  // Illustrator begins with, and which would only wrap everything in one more group.
  function idle(clip) {
    if (clip.idle !== undefined) return clip.idle;
    const path = clip.path, corners = path.filter((part) => part[0] !== 'Z');
    clip.idle = false;
    if (!box || corners.length < 4 || corners.length > 5 || corners.some((part) => part[0] === 'C')) return false;
    const xs = corners.map((part) => part[1]), ys = corners.map((part) => part[2]);
    const square = corners.every((part, i) => { const next = corners[(i + 1) % corners.length]; return Math.abs(part[1] - next[1]) < 1e-6 || Math.abs(part[2] - next[2]) < 1e-6; });
    clip.idle = square && Math.min(...xs) <= box[0] + 0.01 && Math.min(...ys) <= box[1] + 0.01 && Math.max(...xs) >= box[2] - 0.01 && Math.max(...ys) >= box[3] - 0.01;
    return clip.idle;
  }

  return {
    // The page as a path, for a program that asks what it is clipped to before it has clipped.
    // A file that names no size is told the sheet a printer would have had in it.
    frame() { const [x0, y0, x1, y1] = box || SHEET; return [['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['Z']]; },
    fill(path, color, rule, clip) { if (shapes.length >= SHAPES) throw new PSError('limitcheck', 'too many shapes'); shapes.push({ path: path.slice(), fill: color, rule, clip }); },
    image(picture, clip) { if (shapes.length >= SHAPES) throw new PSError('limitcheck', 'too many shapes'); shapes.push({ picture: madePicture(picture), clip }); },
    // A shape that is filled and then outlined is painted twice by a program and is one
    // shape in SVG, so an outline of the path just filled, under the same clip, joins it.
    stroke(path, color, style, clip) {
      const last = shapes[shapes.length - 1];
      if (last && last.fill && !last.stroke && last.clip.length === clip.length && last.clip.every((one, i) => one === clip[i]) && alike(last.path, path)) { last.stroke = color; last.style = style; return; }
      if (shapes.length >= SHAPES) throw new PSError('limitcheck', 'too many shapes');
      shapes.push({ path: path.slice(), stroke: color, style, clip });
    },
    finish() {
      let frame = box;
      if (!frame) {
        frame = [Infinity, Infinity, -Infinity, -Infinity];
        for (const shape of shapes) for (const part of shape.path || pictured(shape.picture)) for (let i = 1; i < part.length; i += 2) {
          frame[0] = Math.min(frame[0], part[i]); frame[1] = Math.min(frame[1], part[i + 1]); frame[2] = Math.max(frame[2], part[i]); frame[3] = Math.max(frame[3], part[i + 1]);
        }
        if (frame[0] > frame[2]) frame = [0, 0, 0, 0];
      }
      // The file's y goes up the page and SVG's down it.
      const data = (path) => path.map((part) => {
        let text = part[0];
        for (let i = 1; i < part.length; i += 2) text += (i > 1 ? ' ' : '') + figure(part[i] - frame[0]) + ' ' + figure(frame[3] - part[i + 1]);
        return text;
      }).join('');
      const defs = [], body = [], open = [];
      let linked = false, size = 0;
      // What is written is counted as it is, so that a file of a few lines, which can paint
      // a long path over and over, comes to no more SVG than is fit to hand on.
      const large = () => new PSError('limitcheck', 'a picture too large');
      const put = (list, text) => { if ((size += text.length) > WRITTEN) throw large(); list.push(text); };
      const named = (clip) => {
        if (!clip.id) {
          clip.id = 'clip' + (defs.length + 1);
          put(defs, '<clipPath id="' + clip.id + '"><path d="' + data(clip.path) + '"' + (clip.rule === 'evenodd' ? ' clip-rule="evenodd"' : '') + '/></clipPath>');
        }
        return clip.id;
      };
      // A colour as it is written, or a gradient as the name it is defined under. A gradient
      // keeps the coordinates the file gave it and is carried to the page by its matrix.
      const inked = (ink) => {
        if (!ink) return 'none';
        if (typeof ink === 'string') return ink;
        if (!ink.id) {
          ink.id = 'blend' + (defs.length + 1);
          const c = ink.coords, by = times(ink.matrix, [1, 0, 0, -1, -frame[0], frame[3]]).map((v) => figure(v, 1e6)).join(' ');
          let stops = ink.stops, where;
          if (ink.type === 2) where = 'linearGradient id="' + ink.id + '" x1="' + figure(c[0]) + '" y1="' + figure(c[1]) + '" x2="' + figure(c[2]) + '" y2="' + figure(c[3]) + '"';
          else {
            // Between two circles: from the first one's middle to the second's rim, the first's
            // own size being room the colours begin after.
            const inside = c[5] ? Math.min(1, c[2] / c[5]) : 0;
            if (inside) stops = stops.map((one) => ({ at: inside + one.at * (1 - inside), color: one.color }));
            where = 'radialGradient id="' + ink.id + '" cx="' + figure(c[3]) + '" cy="' + figure(c[4]) + '" r="' + figure(c[5]) + '" fx="' + figure(c[0]) + '" fy="' + figure(c[1]) + '"';
          }
          put(defs, '<' + where + ' gradientUnits="userSpaceOnUse" gradientTransform="matrix(' + by + ')">' + stops.map((one) => '<stop offset="' + figure(one.at) + '" stop-color="' + one.color + '"/>').join('') + '</' + where.split(' ')[0] + '>');
        }
        return 'url(#' + ink.id + ')';
      };
      const indent = () => '  '.repeat(Math.min(open.length, 16) + 1);
      for (const shape of shapes) {
        const clip = shape.clip.filter((one) => !idle(one));
        let kept = 0;
        while (kept < open.length && kept < clip.length && open[kept] === clip[kept]) kept++;
        while (open.length > kept) { open.pop(); put(body, indent() + '</g>'); }
        for (let i = kept; i < clip.length; i++) { put(body, indent() + '<g clip-path="url(#' + named(clip[i]) + ')">'); open.push(clip[i]); }
        if (shape.picture) {
          if (size + shape.picture.data.length * 4 / 3 > WRITTEN) throw large();
          put(body, indent() + placed(shape.picture, frame)); linked = true; continue;
        }
        let text = '<path d="' + data(shape.path) + '" fill="' + inked(shape.fill) + '"';
        if (shape.fill && shape.rule === 'evenodd') text += ' fill-rule="evenodd"';
        if (shape.stroke) {
          const style = shape.style;
          text += ' stroke="' + inked(shape.stroke) + '" stroke-width="' + figure(style.width || 0.25) + '"';
          if (CAPS[style.cap] && style.cap) text += ' stroke-linecap="' + CAPS[style.cap] + '"';
          if (JOINS[style.join] && style.join) text += ' stroke-linejoin="' + JOINS[style.join] + '"';
          else if (style.miter !== 4) text += ' stroke-miterlimit="' + figure(style.miter) + '"';
          if (style.dash.length) text += ' stroke-dasharray="' + style.dash.map((v) => figure(v)).join(' ') + '"' + (style.phase ? ' stroke-dashoffset="' + figure(style.phase) + '"' : '');
        }
        put(body, indent() + text + '/>');
      }
      while (open.length) { open.pop(); put(body, indent() + '</g>'); }
      const wide = figure(frame[2] - frame[0]), high = figure(frame[3] - frame[1]);
      return '<svg xmlns="http://www.w3.org/2000/svg"' + (linked ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : '') + ' width="' + wide + '" height="' + high + '" viewBox="0 0 ' + wide + ' ' + high + '">\n' +
        (defs.length ? '  <defs>\n' + defs.map((def) => '    ' + def + '\n').join('') + '  </defs>\n' : '') +
        body.map((line) => line + '\n').join('') + '</svg>\n';
    },
  };
}

// ---- the file ----
// An EPS is the program alone, or the program between a binary header and a preview picture,
// as files for Windows have it: the header says where the program is. The size of its page
// is in a comment, at its head or, where the head says so, at its foot.

const HEADER = 0xc5d0d3c6;
const COMMENTS = 65536;

function boundingBox(head, foot) {
  for (const name of ['%%HiResBoundingBox:', '%%BoundingBox:']) {
    for (const text of [head, foot]) {
      const found = new RegExp(name + '\\s*([-+]?[\\d.]+)\\s+([-+]?[\\d.]+)\\s+([-+]?[\\d.]+)\\s+([-+]?[\\d.]+)').exec(text);
      if (found) { const box = found.slice(1).map(Number); if (box[2] > box[0] && box[3] > box[1]) return box; }
    }
  }
  return null;
}

// Takes an EPS file's bytes and gives its picture as SVG, with the names of what it had and
// could not be drawn. Throws a PSError, which says what the program did wrong and where, for
// a file that is not EPS or whose program fails.
function convert(bytes) {
  let start = 0, end = bytes.length;
  if (bytes.length >= 30 && bytes.readUInt32BE(0) === HEADER) {
    start = bytes.readUInt32LE(4);
    end = Math.min(bytes.length, start + bytes.readUInt32LE(8));
  }
  // A file made by printing to one may begin and end with the byte that tells a printer its
  // job is over, and one saved as text may begin with a mark of how: neither is the program's.
  while (start < end && (WHITE[bytes[start]] || bytes[start] === 4 || (bytes[start] === 0xef && bytes[start + 1] === 0xbb && bytes[start + 2] === 0xbf))) start += bytes[start] === 0xef ? 3 : 1;
  while (end > start && (WHITE[bytes[end - 1]] || bytes[end - 1] === 4 || bytes[end - 1] === 26)) end--;
  if (bytes.latin1Slice(start, start + 2) !== '%!') throw new PSError('syntaxerror', 'not an EPS file');
  const notes = new Set();
  const page = writer(boundingBox(bytes.latin1Slice(start, Math.min(end, start + COMMENTS)), bytes.latin1Slice(Math.max(start, end - COMMENTS), end)));
  spent = 0;
  try {
    machine(page, notes).run(bytes, start, end);
    return { svg: page.finish(), notes: Array.from(notes) };
  } catch (e) {
    if (e instanceof PSError) throw e;
    if (e === EXIT) throw new PSError('invalidexit');
    // A program that calls itself without end runs this interpreter out of room first. And
    // whatever else a file brings about that was not foreseen is a file that cannot be read.
    throw new PSError(e instanceof RangeError && /call stack/i.test(e.message) ? 'limitcheck' : 'unregistered', e instanceof RangeError && /call stack/i.test(e.message) ? 'nested too deep' : 'could not be read');
  }
}

// Run by itself, which is how the proxy runs it: one file's bytes in on standard input, and
// on standard output its SVG with what was left out, or what was wrong with it, as JSON.
//
// The proxy ends this process at its limit of time. But the proxy goes when Figma does, and
// a file still being read then would be read for good, with nothing left to end it: so the
// process also ends itself, a little after the proxy would have. By a thread of its own,
// since a timer here never comes due while a program runs.
const LIFE = 25000;
if (require.main === module) {
  new Worker('setTimeout(() => process.kill(process.pid, "SIGKILL"), ' + LIFE + ')', { eval: true }).unref();
  const parts = [];
  process.stdin.on('data', (part) => parts.push(part));
  process.stdin.on('end', () => {
    let answer;
    try {
      answer = convert(Buffer.concat(parts));
    } catch (e) {
      answer = { error: e instanceof PSError ? e.message : 'could not be read' };
    }
    process.stdout.write(JSON.stringify(answer));
  });
}

module.exports = { convert, PSError };
