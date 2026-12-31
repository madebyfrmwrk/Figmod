'use strict';
// figmod-pdf.js: reads a PDF file, and gives each of its pages as SVG.
//
// Figma takes no PDF on the canvas: its engine says PDF import is not supported, and what
// its file browser imports becomes a FigJam file of pictures. A page of a PDF is painted as
// a page of PostScript is, by the same operators under shorter names and with the same
// colour spaces, functions, shadings and images: PDF was made from PostScript by taking the
// programming out. So a page is drawn here by the machine that reads EPS (figmod-eps.js),
// each operator of the page handed to the machine's own, and what the machine paints is
// written as SVG by the same writer.
//
// What is this file's own is what PostScript has not: the file. A PDF is numbered objects
// and a table of where each is, to be gone to in any order, with later tables laid over
// earlier ones, objects packed into streams, and the whole perhaps in a cipher. Then the
// pages, as a tree, each with the names its drawing may use.
//
// A PDF is somebody else's file as an EPS is somebody else's program, and is read the same
// way: in a process of its own that can only compute, which counts what it uses and is
// ended at a limit of time. What a page has that is not drawn is left out and named.

const crypto = require('crypto');
const zlib = require('zlib');
const { PSError, served, machine, writer, Name, Str, Arr, Dict, Op, Source, lit, exe, FILTERS, predicted, quoted, WHITE, SPECIAL, IDENTITY, times, spend, watch, begin, until, mark: spentSoFar, settle: spentBack, compactFont, STANDARD_ENCODING, jpegSamples } = require('./figmod-eps.js');

// ---- what a file may use ----
// The time a file may take in all, short of what the proxy allows it: pages are read until
// then, and the rest said to have been left out. What the machine counts, it counts a page
// at a time. And here: how many objects a file may name, how deep one may lie in another
// or a form be drawn inside a form, how many pages are looked for, and how much is handed
// back in all: the pages as they are written out to the proxy, in bytes, which takes an
// answer of 128 MB at the most and refuses a longer one whole. Pages are given until the
// next would not fit, so that a long file comes short of its last pages and not of all of
// them. And how long a string a page shows may be, which is as long as PDF lets one be.
const TIME = 14000;
const OBJECTS = 1 << 22;
const DEEP = 100;
const FORMS = 24;
const LISTED = 100000;
const SIDE = 1e6;
const STRING = 65535;
// How many parts of outline one shape of text is given: more are painted as another shape.
const OUTLINED = 200000;
const ANSWER = 1.3e8;

let began = 0, tolled = 0, looked = 0;
// What reading costs, counted as the machine counts what running costs: every so often the
// time is looked at, and what the process holds.
function toll(cost) {
  if ((tolled += cost) < looked) return;
  looked = tolled + 4096;
  watch();
  if (Date.now() - began > TIME) throw new PSError('timeout');
}

// ---- the objects of a file ----
// A PDF's objects are PostScript's, written the same way, and are read into the machine's
// own: numbers, names, strings, arrays and dictionaries. Two things are a PDF's alone. An
// object can stand elsewhere in the file and be named by its number (`12 0 R`), which is
// a Ref until it is gone to. And a dictionary can have bytes after it, a stream: that is
// the dictionary, with where its bytes are kept on it.

class Ref {
  constructor(num, gen) { this.num = num; this.gen = gen; }
}

const END = { end: true };
const OPEN = exe('['), SHUT = exe(']'), BEGIN = exe('<<'), FINISH = exe('>>');
const WORDS = new Map([['true', true], ['false', false], ['null', null]]);

// Some bytes being read, an object's worth at a time.
class Text {
  // `refs`: whether two whole numbers and an R are a reference, as they are everywhere but
  // in what a page is drawn by.
  constructor(buffer, at, end, refs) { this.buffer = buffer; this.at = at; this.end = end; this.refs = refs; }

  // The next thing written: a number, a name, a string, or a word, which is a name to be
  // run and is how a bracket, an operator and a keyword all come.
  token() {
    const b = this.buffer;
    let c;
    for (;;) {
      if (this.at >= this.end) return END;
      c = b[this.at];
      if (WHITE[c]) { this.at++; continue; }
      if (c !== 37) break;
      while (this.at < this.end && b[this.at] !== 10 && b[this.at] !== 13) this.at++;
    }
    toll(1);
    this.at++;
    switch (c) {
      case 47: return lit(this.word(true));
      case 40: { const from = new Source(b, this.at, this.end), string = quoted(from); this.at = from.at; return string; }
      case 60: {
        if (b[this.at] === 60) { this.at++; return BEGIN; }
        const from = new Source(b, this.at, this.end), bytes = FILTERS.ASCIIHexDecode(from);
        this.at = from.at;
        return new Str(bytes, 0, bytes.length);
      }
      case 62: if (b[this.at] === 62) this.at++; return FINISH;
      case 91: return OPEN;
      case 93: return SHUT;
      // A bracket of a kind a PDF has no use for outside a function's procedure, and a
      // string's end with no string: each a word by itself, to be passed over.
      case 41: case 123: case 125: return exe(String.fromCharCode(c));
      default: {
        this.at--;
        const text = this.word(false), first = text.charCodeAt(0);
        if ((first >= 48 && first <= 57) || first === 43 || first === 45 || first === 46) {
          // A number, and one written a little wrong is still the number it begins as.
          const exact = Number(text), n = Number.isFinite(exact) ? exact : parseFloat(text);
          if (Number.isFinite(n)) return n;
        }
        return exe(text);
      }
    }
  }

  // The characters up to the next white space or bracket; in a name, #41 is the character
  // of that code.
  word(named) {
    const b = this.buffer, from = this.at;
    while (this.at < this.end && !WHITE[b[this.at]] && !SPECIAL[b[this.at]]) this.at++;
    if (this.at - from > 1024) throw new PSError('limitcheck', 'a name too long');
    const text = b.latin1Slice(from, this.at);
    return named && text.includes('#') ? text.replace(/#([0-9a-fA-F]{2})/g, (all, code) => String.fromCharCode(parseInt(code, 16))) : text;
  }

  // The next object, whole. A word that is no object is given back as the word it is.
  object(token, depth) {
    if (token === undefined) token = this.token();
    if (typeof token === 'number') {
      if (!this.refs || !Number.isInteger(token) || token < 0) return token;
      const back = this.at, gen = this.token();
      if (Number.isInteger(gen) && gen >= 0 && this.token() === R) return new Ref(token, gen);
      this.at = back;
      return token;
    }
    if (token !== OPEN && token !== BEGIN) return token instanceof Name && token.exec && WORDS.has(token.text) ? WORDS.get(token.text) : token;
    if ((depth || 0) > DEEP) throw new PSError('limitcheck', 'objects nested too deep');
    if (token === OPEN) {
      const items = [];
      for (let next; (next = this.token()) !== SHUT && next !== END;) items.push(this.object(next, (depth || 0) + 1));
      return new Arr(items);
    }
    const dict = new Dict();
    for (let key; (key = this.token()) !== FINISH && key !== END;) {
      if (!(key instanceof Name) || key.exec) continue;
      const value = this.object(undefined, (depth || 0) + 1);
      if (value === FINISH || value === END) break;
      // An entry that is null is an entry that is not there.
      if (value !== null) dict.map.set(key.text, value);
    }
    return dict;
  }
}

const R = exe('R');
const isStream = (v) => v instanceof Dict && v.stream !== undefined;

// ---- the cipher ----
// A file can be kept in a cipher whose key comes of a password, and most that are open with
// the password of nothing at all: the cipher is there for what a reader is asked not to let
// its user do, which is nothing to do with this. So the empty password is tried, by the
// standard handler's own arithmetic (ISO 32000, 7.6), and a file that wants another is said
// to. RC4 is written out here, Node.js's own being one its OpenSSL no longer offers.

const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
const md5 = (...parts) => { const hash = crypto.createHash('md5'); for (const part of parts) hash.update(part); return hash.digest(); };

function rc4(key, data) {
  const s = new Uint8Array(256), out = Buffer.alloc(spend(data.length));
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = j + s[i] + key[i % key.length] & 255; const t = s[i]; s[i] = s[j]; s[j] = t; }
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = i + 1 & 255; j = j + s[i] & 255;
    const t = s[i]; s[i] = s[j]; s[j] = t;
    out[n] = data[n] ^ s[s[i] + s[j] & 255];
  }
  return out;
}

// Out of AES, whose first block is what the rest was begun with and whose last says how
// much of itself is padding.
function aes(key, data) {
  if (data.length < 32 || data.length % 16) return Buffer.alloc(0);
  const cipher = crypto.createDecipheriv(key.length === 32 ? 'aes-256-cbc' : 'aes-128-cbc', key, data.subarray(0, 16));
  cipher.setAutoPadding(false);
  spend(data.length);
  const plain = Buffer.concat([cipher.update(data.subarray(16)), cipher.final()]), pad = plain[plain.length - 1];
  return pad >= 1 && pad <= 16 && pad <= plain.length ? plain.subarray(0, plain.length - pad) : plain;
}

// The hash the newest revision checks a password by and makes its key with: round upon
// round of AES and one of three hashes, the choice of hash coming out of each round.
function hardened(password, salt, extra) {
  let k = crypto.createHash('sha256').update(password).update(salt).update(extra).digest();
  for (let round = 0, last = 0; round < 64 || last > round - 32; round++) {
    if (round > 4096) throw new PSError('invalidaccess');
    const one = Buffer.concat([password, k, extra]), all = Buffer.alloc(one.length * 64);
    for (let i = 0; i < 64; i++) one.copy(all, i * one.length);
    const cipher = crypto.createCipheriv('aes-128-cbc', k.subarray(0, 16), k.subarray(16, 32));
    cipher.setAutoPadding(false);
    const e = Buffer.concat([cipher.update(all), cipher.final()]);
    let sum = 0;
    for (let i = 0; i < 16; i++) sum += e[i];
    k = crypto.createHash(['sha256', 'sha384', 'sha512'][sum % 3]).update(e).digest();
    last = e[e.length - 1];
  }
  return k.subarray(0, 32);
}

// What takes a file's strings and streams out of its cipher, or null for a file in none.
// `about` is the file's Encrypt dictionary, with nothing in it still to be gone to.
function cipherOf(about, id) {
  const text = (name) => { const v = about.map.get(name); return v instanceof Str ? Buffer.from(v.slice()) : Buffer.alloc(0); };
  const whole = (name, otherwise) => { const v = about.map.get(name); return Number.isInteger(v) ? v : otherwise; };
  const filter = about.map.get('Filter'), v = whole('V', 0), r = whole('R', 2);
  if (!(filter instanceof Name) || filter.text !== 'Standard' || ![1, 2, 4, 5].includes(v)) throw new PSError('invalidaccess', 'a cipher that is not read');
  const password = Buffer.alloc(0), o = text('O'), u = text('U');
  let key;
  if (v === 5) {
    if (u.length < 48 || text('UE').length < 32) throw new PSError('invalidaccess');
    const hash = r >= 6 ? hardened : (word, salt) => crypto.createHash('sha256').update(word).update(salt).digest();
    if (!hash(password, u.subarray(32, 40), Buffer.alloc(0)).equals(u.subarray(0, 32))) throw new PSError('invalidaccess', 'needs a password');
    const open = crypto.createDecipheriv('aes-256-cbc', hash(password, u.subarray(40, 48), Buffer.alloc(0)), Buffer.alloc(16));
    open.setAutoPadding(false);
    key = Buffer.concat([open.update(text('UE').subarray(0, 32)), open.final()]);
  } else {
    const bytes = v === 1 ? 5 : Math.max(5, Math.min(16, whole('Length', 40) >> 3)), rights = Buffer.alloc(4);
    rights.writeInt32LE(whole('P', 0) | 0);
    key = md5(PAD, o, rights, id, r >= 4 && about.map.get('EncryptMetadata') === false ? Buffer.from('ffffffff', 'hex') : Buffer.alloc(0));
    if (r >= 3) for (let i = 0; i < 50; i++) key = md5(key.subarray(0, bytes));
    key = key.subarray(0, bytes);
    // The key is right if it makes the file's own check of it.
    let check;
    if (r >= 3) {
      check = rc4(key, md5(PAD, id));
      for (let i = 1; i <= 19; i++) check = rc4(key.map((b) => b ^ i), check);
    } else check = rc4(key, PAD);
    if (!check.subarray(0, r >= 3 ? 16 : 32).equals(u.subarray(0, r >= 3 ? 16 : 32))) throw new PSError('invalidaccess', 'needs a password');
  }
  // Which cipher strings are in and which streams, by name, where the file says.
  const named = (name) => {
    if (v < 4) return 'V2';
    const which = about.map.get(name), filters = about.map.get('CF'), one = which instanceof Name && filters instanceof Dict ? filters.map.get(which.text) : null;
    const method = one instanceof Dict ? one.map.get('CFM') : null;
    return method instanceof Name ? method.text : 'None';
  };
  const out = (method, data, num, gen) => {
    if (method === 'None' || method === 'Identity') return data;
    if (method === 'AESV3') return aes(key, data);
    const salted = [key, Buffer.from([num & 255, num >> 8 & 255, num >> 16 & 255, gen & 255, gen >> 8 & 255])];
    if (method === 'AESV2') salted.push(Buffer.from('sAlT'));
    const own = md5(...salted).subarray(0, Math.min(16, key.length + 5));
    return method === 'AESV2' ? aes(own, data) : rc4(own, data);
  };
  const strings = named('StrF'), streams = named('StmF');
  return {
    string: (data, num, gen) => out(strings, data, num, gen),
    stream: (data, num, gen) => out(streams, data, num, gen),
    metadata: about.map.get('EncryptMetadata') !== false,
  };
}

// ---- the file ----
// Where each object is: at a place in the file, or the so-manyth of those packed in a
// stream. The table that says so is at the file's end, and each table names the one before
// it, whose objects stand unless a later one has them. A table that is wrong, or is not
// there, is made again by going through the file for its objects.

// Looked up by names a file gives, so it has in it only what is put there.
const FULL = Object.assign(Object.create(null), { AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', Fl: 'FlateDecode', RL: 'RunLengthDecode', CCF: 'CCITTFaxDecode', DCT: 'DCTDecode' });

function opened(bytes) {
  const where = new Map(), kept = new Map(), going = new Set(), decoded = [];
  let trailer = null, cipher = null, sealed = -1, mended = false;

  const head = bytes.indexOf('%PDF-');
  if (head < 0 || head > 1024) throw new PSError('syntaxerror', 'not a PDF file');

  const whole = (v) => Number.isInteger(v) && v >= 0;

  // An object's own text, at a place: its number and the word obj, the object, and after a
  // dictionary perhaps a stream, whose bytes are as long as the dictionary says or, where
  // that is wrong, run to the word that ends them.
  function written(at, num) {
    const text = new Text(bytes, at, bytes.length, true);
    if (text.token() !== num || !whole(text.token()) || text.token() !== OBJ) throw new PSError('syntaxerror', 'an object that is not where it is said to be');
    const value = text.object();
    if (!(value instanceof Dict)) return value;
    const back = text.at;
    if (text.token() !== STREAM) { text.at = back; return value; }
    // The bytes begin on the line after the word, and there are writers that leave blanks
    // between the word and the line's end.
    let start = text.at, blank = start;
    while (bytes[blank] === 32 || bytes[blank] === 9) blank++;
    if (bytes[blank] === 13 || bytes[blank] === 10) start = blank;
    if (bytes[start] === 13) start++;
    if (bytes[start] === 10) start++;
    const length = gone(value.map.get('Length'));
    let end = whole(length) ? start + length : -1;
    const ends = (from) => { let i = from; while (i < bytes.length && WHITE[bytes[i]]) i++; return bytes.latin1Slice(i, Math.min(bytes.length, i + 9)) === 'endstream'; };
    if (end < 0 || end > bytes.length || !ends(end)) {
      end = bytes.indexOf('endstream', start);
      if (end < 0) end = bytes.length;
      else if (bytes[end - 1] === 10) end -= bytes[end - 2] === 13 ? 2 : 1;
      else if (bytes[end - 1] === 13) end--;
    }
    value.stream = { start, end: Math.max(start, end), num, data: null };
    return value;
  }

  // The strings of an object taken out of the cipher, where the file is in one.
  function plain(value, num, gen, depth) {
    if (depth > DEEP) return;
    const one = (v) => { if (v instanceof Str) { const out = cipher.string(Buffer.from(v.slice()), num, gen); v.bytes = out; v.start = 0; v.length = out.length; } else plain(v, num, gen, depth + 1); };
    if (value instanceof Arr) value.items.forEach(one);
    else if (value instanceof Dict) for (const v of value.map.values()) one(v);
  }

  // The objects packed in a stream: their numbers and where each begins, at its head.
  function packed(pack) {
    if (pack.members) return pack.members;
    const data = bytesOf(pack), count = pack.map.get('N'), first = pack.map.get('First');
    // Each is listed at the head by two numbers, which take four bytes at the least.
    if (!whole(count) || !whole(first) || count > OBJECTS || count * 4 > Math.min(first, data.length) + 3) throw new PSError('syntaxerror', 'objects packed wrongly');
    const text = new Text(data, 0, Math.min(first, data.length), false), places = [];
    for (let i = 0; i < count; i++) { text.token(); const at = text.token(); places.push(whole(at) ? first + at : data.length); }
    return (pack.members = { data, places });
  }

  // The object of a number, gone to once and kept. One that names itself on the way to
  // itself is nothing.
  function fetched(num) {
    if (kept.has(num)) return kept.get(num);
    const place = where.get(num);
    if (!place || going.has(num)) return null;
    if (going.size > DEEP) throw new PSError('limitcheck', 'objects nested too deep');
    going.add(num);
    try {
      let value;
      if (place.pack !== undefined) {
        const pack = fetched(place.pack), members = isStream(pack) ? packed(pack) : null, at = members ? members.places[place.index] : undefined;
        value = at === undefined ? null : new Text(members.data, at, members.data.length, true).object();
      } else {
        try {
          value = written(place.at, num);
        } catch (e) {
          // A table that sends to the wrong place is no table: the file is gone through
          // for its objects, once, and this one looked for again.
          if (mended || !(e instanceof PSError) || e.kind !== 'syntaxerror') throw e;
          mend();
          going.delete(num);
          return fetched(num);
        }
        if (cipher && num !== sealed && !(isStream(value) && nameOf(value.map.get('Type')) === 'XRef')) plain(value, num, place.gen || 0, 0);
      }
      if (value instanceof Name && value.exec) value = null;
      kept.set(num, value);
      return value;
    } finally {
      going.delete(num);
    }
  }

  // What a value is once every reference on the way to it is gone to.
  function gone(v) {
    for (let i = 0; v instanceof Ref; i++) { if (i > 32) return null; v = fetched(v.num); }
    return v === undefined ? null : v;
  }
  const nameOf = (v) => (v instanceof Name ? v.text : null);

  // A stream's bytes as they were before they were packed: out of the cipher, and then
  // through each of the stream's filters in turn. Kept for as long as a page is drawn.
  function bytesOf(dict) {
    const kind = dict.stream;
    if (kind.data) return kind.data;
    let data = bytes.subarray(kind.start, kind.end);
    const type = nameOf(dict.map.get('Type'));
    if (dict.map.has('F')) throw new PSError('invalidfileaccess', 'data kept in another file');
    const list = (v) => { v = gone(v); return v instanceof Arr ? v.list().map(gone) : v === null ? [] : [v]; };
    const filters = list(dict.map.get('Filter')).map(nameOf), settings = list(dict.map.get('DecodeParms'));
    if (cipher && kind.num >= 0 && type !== 'XRef' && !(type === 'Metadata' && !cipher.metadata) && !filters.includes('Crypt')) data = cipher.stream(data, kind.num, (where.get(kind.num) || {}).gen || 0);
    filters.forEach((name, i) => { data = unpacked(FULL[name] || name, data, settings[i]); });
    kind.data = data;
    decoded.push(kind);
    return data;
  }

  // One filter undone. What does not inflate to its end is taken as far as it does, which
  // is how a file cut short or damaged a little is still read by everything that reads PDF.
  function unpacked(name, data, about) {
    if (name === 'Crypt') return data;
    if (typeof FILTERS[name] !== 'function') throw new PSError('undefined', name + ' filter');
    let out;
    try {
      out = FILTERS[name](new Source(data));
    } catch (e) {
      if (name !== 'FlateDecode' || !(e instanceof PSError) || e.kind !== 'ioerror') throw e;
      try { out = zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH, windowBits: 15, maxOutputLength: 1 << 28 }); } catch (failed) { throw e; }
      spend(out.length);
    }
    if (out.jpeg) return out;
    about = gone(about);
    if (!(about instanceof Dict)) return out;
    const direct = new Dict();
    for (const [key, value] of about.map) direct.map.set(key, gone(value));
    return predicted(out, direct);
  }

  // A table's part of the answer: an object has the place the latest table gave it.
  const place = (num, at) => { if (!where.has(num)) where.set(num, at); };

  // One table, as lines of text or as a stream, and the dictionary that comes with it.
  function table(at) {
    const text = new Text(bytes, at, bytes.length, true), first = text.token();
    if (first === XREF) {
      for (;;) {
        const from = text.token();
        if (from === TRAILER) break;
        const count = text.token();
        if (!whole(from) || !whole(count) || from + count > OBJECTS) throw new PSError('syntaxerror', 'a table that is not one');
        for (let i = 0; i < count; i++) {
          const offset = text.token(), gen = text.token(), use = text.token();
          if (!whole(offset) || !whole(gen) || (use !== IN_USE && use !== FREE)) throw new PSError('syntaxerror', 'a table that is not one');
          if (use === IN_USE) place(from + i, { at: offset + head, gen });
        }
      }
      const about = text.object();
      if (!(about instanceof Dict)) throw new PSError('syntaxerror', 'a table with no trailer');
      return about;
    }
    if (!whole(first)) throw new PSError('syntaxerror', 'no table where one is said to be');
    const about = written(at, first);
    if (!isStream(about) || nameOf(about.map.get('Type')) !== 'XRef') throw new PSError('syntaxerror', 'no table where one is said to be');
    about.stream.num = -1;
    const data = bytesOf(about), widths = gone(about.map.get('W')), size = about.map.get('Size'), index = gone(about.map.get('Index'));
    const w = widths instanceof Arr ? widths.list() : [];
    if (w.length < 3 || !w.every((n) => whole(n) && n <= 8)) throw new PSError('syntaxerror', 'a table that is not one');
    const runs = index instanceof Arr ? index.list() : [0, size], each = w[0] + w[1] + w[2];
    let from = 0;
    const field = (n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + data[from++]; return v; };
    for (let i = 0; i + 1 < runs.length && each; i += 2) {
      if (!whole(runs[i]) || !whole(runs[i + 1]) || runs[i] + runs[i + 1] > OBJECTS) throw new PSError('syntaxerror', 'a table that is not one');
      for (let n = 0; n < runs[i + 1] && from + each <= data.length; n++) {
        toll(1);
        const kind = w[0] ? field(w[0]) : 1, a = field(w[1]), b = field(w[2]);
        if (kind === 1) place(runs[i] + n, { at: a + head, gen: b });
        else if (kind === 2) place(runs[i] + n, { pack: a, index: b });
      }
    }
    return about;
  }

  // The file gone through for its objects, where its table does not serve: each is where
  // its number and the word obj are written, and a later one of a number is the one meant.
  function mend() {
    mended = true;
    where.clear(); kept.clear();
    const digits = (at) => { let i = at; while (i > 0 && bytes[i - 1] >= 48 && bytes[i - 1] <= 57) i--; return i; };
    const blank = (at) => { let i = at; while (i > 0 && WHITE[bytes[i - 1]]) i--; return i; };
    for (let at = bytes.indexOf('obj'); at >= 0; at = bytes.indexOf('obj', at + 3)) {
      toll(4);
      const gap = blank(at), gen = digits(gap), gap2 = blank(gen), num = digits(gap2);
      if (gap === at || gen === gap || gap2 === gen || num === gap2 || (num > 0 && !WHITE[bytes[num - 1]])) continue;
      const n = parseInt(bytes.latin1Slice(num, gap2), 10);
      if (n < OBJECTS) where.set(n, { at: num, gen: parseInt(bytes.latin1Slice(gen, gap), 10) });
    }
    // What the file is, by the last trailer written in it, or else by the objects that
    // say they are a table or the catalog; and the objects packed in streams.
    trailer = null;
    const last = bytes.lastIndexOf('trailer');
    if (last >= 0) { try { const about = new Text(bytes, last + 7, bytes.length, true).object(); if (about instanceof Dict && about.map.get('Root') instanceof Ref) trailer = about; } catch (e) { if (!(e instanceof PSError) || e.kind === 'timeout') throw e; } }
    for (const num of Array.from(where.keys())) {
      let value;
      try { value = fetched(num); } catch (e) { if (!(e instanceof PSError) || e.kind === 'timeout' || e.kind === 'VMerror') throw e; continue; }
      if (!(value instanceof Dict)) continue;
      const type = nameOf(value.map.get('Type'));
      if (type === 'XRef' && !trailer && value.map.has('Root')) trailer = value;
      else if (type === 'Catalog' && !trailer) { trailer = new Dict(); trailer.map.set('Root', new Ref(num, 0)); }
      else if (type === 'ObjStm' && isStream(value) && !cipher) {
        try { const members = packed(value), text = new Text(members.data, 0, members.data.length, false); members.places.forEach((at, index) => { const n = text.token(); text.token(); if (whole(n) && !where.has(n)) where.set(n, { pack: num, index }); }); } catch (e) { if (!(e instanceof PSError) || e.kind === 'timeout' || e.kind === 'VMerror') throw e; }
      }
    }
    if (!trailer) throw new PSError('syntaxerror', 'a file with no catalog');
  }

  // The tables, from the one the file's end names back through each before it.
  try {
    const foot = bytes.lastIndexOf('startxref');
    if (foot < 0) throw new PSError('syntaxerror', 'no table');
    let at = new Text(bytes, foot + 9, bytes.length, false).token();
    const seen = new Set();
    while (whole(at) && !seen.has(at) && seen.size < 1024) {
      seen.add(at);
      const about = table(at + head);
      if (!trailer) trailer = about;
      const beside = about.map.get('XRefStm');
      if (whole(beside) && !seen.has(beside)) { seen.add(beside); table(beside + head); }
      at = about.map.get('Prev');
    }
    if (!trailer || !trailer.map.has('Root')) throw new PSError('syntaxerror', 'no catalog');
  } catch (e) {
    if (!(e instanceof PSError) || e.kind !== 'syntaxerror') throw e;
    mend();
  }

  const sealing = trailer.map.get('Encrypt');
  if (sealing !== undefined) {
    if (sealing instanceof Ref) sealed = sealing.num;
    const about = gone(sealing), ids = gone(trailer.map.get('ID')), first = ids instanceof Arr ? gone(ids.items[ids.start]) : null;
    if (!(about instanceof Dict)) throw new PSError('invalidaccess');
    const direct = new Dict();
    for (const [key, value] of about.map) direct.map.set(key, gone(value));
    for (const name of ['CF']) { const filters = direct.map.get(name); if (filters instanceof Dict) for (const [key, value] of filters.map) filters.map.set(key, gone(value)); }
    cipher = cipherOf(direct, first instanceof Str ? Buffer.from(first.slice()) : Buffer.alloc(0));
    // What was gone to before the cipher was known was read as it lay.
    kept.clear();
    if (sealing instanceof Ref) kept.set(sealed, about);
  }

  return {
    gone, bytesOf, nameOf,
    get root() { return gone(trailer.map.get('Root')); },
    // The streams undone for a page are let go when the page is done.
    forget() { for (const kind of decoded) kind.data = null; decoded.length = 0; },
  };
}

const OBJ = exe('obj'), STREAM = exe('stream'), XREF = exe('xref'), TRAILER = exe('trailer'), IN_USE = exe('n'), FREE = exe('f');

// ---- colour profiles ----
// A profile (ICC) says what a file's colours are. Most are tables, and are not read: such
// a profile is taken by how many inks it has. But one for a screen, a camera or a working
// space is commonly three lights and a curve for each, or for a grey one curve, and that
// is read: it is PDF's own CalRGB, or CalGray, given another way. Its lights are given
// as they are under the white profiles are written by (D50).

const D50 = [0.9642, 1, 0.8249];
// Colours a space is tried with, to tell whether it is a screen's own.
const SAMPLES = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0.5], [0.2, 0.5, 0.8], [0.9, 0.6, 0.3], [0.1, 0.3, 0.05]];

function profileOf(bytes, n) {
  if (bytes.length < 132 || bytes.latin1Slice(36, 40) !== 'acsp' || bytes.latin1Slice(16, 20) !== (n === 1 ? 'GRAY' : 'RGB ')) return null;
  const count = bytes.readUInt32BE(128), tags = new Map();
  if (count > 256 || 132 + count * 12 > bytes.length) return null;
  for (let i = 0; i < count; i++) {
    const at = 132 + i * 12, from = bytes.readUInt32BE(at + 4), size = bytes.readUInt32BE(at + 8);
    if (size >= 12 && from + size <= bytes.length) tags.set(bytes.latin1Slice(at, at + 4), bytes.subarray(from, from + size));
  }
  // A light: its three stimuli, as 16 bits and 16 more after the point.
  const light = (name) => { const tag = tags.get(name); return tag && tag.length >= 20 && tag.latin1Slice(0, 4) === 'XYZ ' ? [tag.readInt32BE(8) / 65536, tag.readInt32BE(12) / 65536, tag.readInt32BE(16) / 65536] : null; };
  // A curve: a power, or a table gone between, or one of five formulas of a power with
  // a straight piece at its foot.
  const curve = (name) => {
    const tag = tags.get(name), type = tag ? tag.latin1Slice(0, 4) : '';
    if (type === 'curv') {
      const steps = tag.readUInt32BE(8);
      if (steps === 0) return { power: 1 };
      if (steps === 1) return tag.length >= 14 && tag.readUInt16BE(12) ? { power: tag.readUInt16BE(12) / 256 } : null;
      if (steps > 65536 || 12 + steps * 2 > tag.length) return null;
      const table = new Float64Array(steps);
      for (let i = 0; i < steps; i++) table[i] = tag.readUInt16BE(12 + i * 2) / 65535;
      return { by: (v) => { const at = v * (steps - 1), low = Math.floor(at), high = Math.min(steps - 1, low + 1); return table[low] + (table[high] - table[low]) * (at - low); } };
    }
    if (type === 'para') {
      const form = tag.readUInt16BE(8), need = [1, 3, 4, 5, 7][form];
      if (need === undefined || 12 + need * 4 > tag.length) return null;
      const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from({ length: need }, (_, i) => tag.readInt32BE(12 + i * 4) / 65536);
      if (!(g > 0)) return null;
      if (form === 0) return { power: g };
      if (!a) return null;
      const raised = (x) => Math.pow(Math.max(0, a * x + b), g);
      return { by: form === 1 ? (x) => (x >= -b / a ? raised(x) : 0) : form === 2 ? (x) => (x >= -b / a ? raised(x) + c : c) : form === 3 ? (x) => (x >= d ? raised(x) : c * x) : (x) => (x >= d ? raised(x) + e : c * x + f) };
    }
    return null;
  };
  const about = new Dict(), curves = (n === 1 ? ['kTRC'] : ['rTRC', 'gTRC', 'bTRC']).map(curve);
  if (curves.some((one) => !one)) return null;
  about.map.set('WhitePoint', new Arr(D50));
  if (curves.every((one) => one.power)) about.map.set('Gamma', n === 1 ? curves[0].power : new Arr(curves.map((one) => one.power)));
  else about.curves = curves.map((one) => one.by || ((v) => Math.pow(v, one.power)));
  if (n === 1) return new Arr([lit('CalGray'), about]);
  const lights = ['rXYZ', 'gXYZ', 'bXYZ'].map(light);
  if (lights.some((one) => !one)) return null;
  about.map.set('Matrix', new Arr(lights.flat()));
  return new Arr([lit('CalRGB'), about]);
}

// ---- the pages ----
// The pages are the leaves of a tree, in order, and a page has from the branches over it
// what it does not say for itself: the names its drawing may use, its size, which way up.

function pagesOf(file) {
  const pages = [], seen = new Set();
  const { gone, nameOf } = file;
  function walk(node, over, depth) {
    node = gone(node);
    if (!(node instanceof Dict) || seen.has(node) || depth > DEEP || pages.length >= LISTED) return;
    seen.add(node);
    toll(1);
    const had = Object.assign({}, over);
    for (const name of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (node.map.has(name)) had[name] = node.map.get(name);
    const kids = gone(node.map.get('Kids'));
    if (kids instanceof Arr && nameOf(node.map.get('Type')) !== 'Page') { for (const kid of kids.list()) walk(kid, had, depth + 1); return; }
    pages.push({ about: node, had });
  }
  const root = file.root;
  if (!(root instanceof Dict)) throw new PSError('syntaxerror', 'a file with no catalog');
  walk(root.map.get('Pages'), {}, 0);
  return pages;
}

// The layers of a file that are not shown as it opens: what is drawn for one is left out.
function hiddenOf(file) {
  const { gone, nameOf } = file, hidden = new Set(), root = file.root;
  const all = gone(root.map.get('OCProperties')), how = all instanceof Dict ? gone(all.map.get('D')) : null;
  if (!(how instanceof Dict)) return hidden;
  const list = (v) => { v = gone(v); return v instanceof Arr ? v.list().map(gone).filter((one) => one instanceof Dict) : []; };
  if (nameOf(how.map.get('BaseState')) === 'OFF') { for (const one of list(all.map.get('OCGs'))) hidden.add(one); for (const one of list(how.map.get('ON'))) hidden.delete(one); }
  for (const one of list(how.map.get('OFF'))) hidden.add(one);
  return hidden;
}

// ---- fonts ----
// Text is shown as so many codes in a font, and which letter a code is the font says in
// one of several ways, by kind. A font of up to 256 letters names each code's letter, by a
// standard list of names with its own changes to it, or leaves it to the font's own
// program. A font of many thousands takes codes of one to four bytes, turned into numbers
// by a map, which are the letters' own numbers or are looked up for them. The outlines are
// in the font's program, which is one of PostScript's kinds and is read by the machine:
// Type 1, TrueType, the compact format, or drawings of the file's own.

// The characters the standard names stand for, for a font whose own table goes by those.
const NAMED = (() => {
  const out = new Map(), set = (list) => { const parts = list.split(' '); for (let i = 0; i < parts.length; i += 2) out.set(parts[i], parseInt(parts[i + 1], 16)); };
  STANDARD_ENCODING.forEach((name, code) => { if (code >= 32 && code < 127 && name !== '.notdef') out.set(name, code); });
  set('quoteright 2019 quoteleft 2018 quotesingle 27 grave 60 exclamdown a1 cent a2 sterling a3 fraction 2044 yen a5 florin 192 section a7 currency a4 quotedblleft 201c guillemotleft ab guilsinglleft 2039 guilsinglright 203a fi fb01 fl fb02 endash 2013 dagger 2020 daggerdbl 2021 ' +
    'periodcentered b7 paragraph b6 bullet 2022 quotesinglbase 201a quotedblbase 201e quotedblright 201d guillemotright bb ellipsis 2026 perthousand 2030 questiondown bf acute b4 circumflex 2c6 tilde 2dc macron af breve 2d8 dotaccent 2d9 dieresis a8 ring 2da cedilla b8 hungarumlaut 2dd ogonek 2db caron 2c7 emdash 2014 ' +
    'AE c6 ordfeminine aa Lslash 141 Oslash d8 OE 152 ordmasculine ba ae e6 dotlessi 131 lslash 142 oslash f8 oe 153 germandbls df onesuperior b9 logicalnot ac mu b5 trademark 2122 Eth d0 onehalf bd plusminus b1 Thorn de onequarter bc divide f7 brokenbar a6 degree b0 thorn fe threequarters be twosuperior b2 registered ae minus 2212 eth f0 multiply d7 threesuperior b3 copyright a9 ' +
    'Aacute c1 Acircumflex c2 Adieresis c4 Agrave c0 Aring c5 Atilde c3 Ccedilla c7 Eacute c9 Ecircumflex ca Edieresis cb Egrave c8 Iacute cd Icircumflex ce Idieresis cf Igrave cc Ntilde d1 Oacute d3 Ocircumflex d4 Odieresis d6 Ograve d2 Otilde d5 Scaron 160 Uacute da Ucircumflex db Udieresis dc Ugrave d9 Yacute dd Ydieresis 178 Zcaron 17d ' +
    'aacute e1 acircumflex e2 adieresis e4 agrave e0 aring e5 atilde e3 ccedilla e7 eacute e9 ecircumflex ea edieresis eb egrave e8 iacute ed icircumflex ee idieresis ef igrave ec ntilde f1 oacute f3 ocircumflex f4 odieresis f6 ograve f2 otilde f5 scaron 161 uacute fa ucircumflex fb udieresis fc ugrave f9 yacute fd ydieresis ff zcaron 17e ' +
    'Euro 20ac notequal 2260 infinity 221e lessequal 2264 greaterequal 2265 partialdiff 2202 summation 2211 product 220f pi 3c0 integral 222b Omega 3a9 radical 221a approxequal 2248 Delta 2206 lozenge 25ca apple f8ff nbspace a0 sfthyphen ad');
  return out;
})();
// The character a letter's name stands for, where the name is one of those or says so itself.
function characterOf(name) {
  if (NAMED.has(name)) return NAMED.get(name);
  const said = /^(?:uni([0-9A-Fa-f]{4})|u([0-9A-Fa-f]{4,6}))(?:\.|$)/.exec(name), character = said ? parseInt(said[1] || said[2], 16) : -1;
  // Not past the last character there is, nor one of the halves that make a pair.
  return character >= 0 && character <= 0x10ffff && !(character >= 0xd800 && character <= 0xdfff) ? character : undefined;
}
// A standard list of names, from the characters its codes stand for.
const NAME_OF = new Map();
for (const [name, character] of NAMED) if (!NAME_OF.has(character)) NAME_OF.set(character, name);
const listOf = (characters) => characters.map((character) => NAME_OF.get(character) || '.notdef');
const LATIN = Array.from({ length: 256 }, (v, code) => (code >= 32 && code < 127) || code >= 161 ? code : 0);
const WIN = LATIN.slice();
[0x20ac, 0, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0, 0x17d, 0, 0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0, 0x17e, 0x178].forEach((character, i) => { WIN[128 + i] = character || 0x2022; });
WIN[127] = 0x2022; WIN[160] = 32; WIN[173] = 45;
const MAC = LATIN.slice(0, 128).concat(Array.from('ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ', (c) => c.codePointAt(0)));
MAC[202] = 32;
const ENCODINGS = Object.assign(Object.create(null), { WinAnsiEncoding: listOf(WIN), MacRomanEncoding: listOf(MAC), StandardEncoding: STANDARD_ENCODING });
const MAC_CODE = new Map(MAC.map((character, code) => [character, code]));

// The tables of a TrueType or OpenType font, and the letter each character has in it by
// the font's own maps of characters to letters, by the kind of map.
function fontTables(bytes) {
  if (bytes.length < 12) throw new PSError('invalidfont');
  const tables = Object.create(null), count = bytes.readUInt16BE(4);
  for (let i = 0; i < count && 28 + i * 16 <= bytes.length; i++) tables[bytes.latin1Slice(12 + i * 16, 16 + i * 16)] = { at: bytes.readUInt32BE(20 + i * 16), length: bytes.readUInt32BE(24 + i * 16) };
  return tables;
}
function characterMaps(bytes, tables) {
  const maps = new Map(), cmap = tables.cmap;
  if (!cmap || cmap.at + 4 > bytes.length) return maps;
  const read16 = (at) => (at + 2 <= bytes.length ? bytes.readUInt16BE(at) : 0), read32 = (at) => (at + 4 <= bytes.length ? bytes.readUInt32BE(at) : 0);
  for (let i = 0, n = read16(cmap.at + 2); i < n && i < 64; i++) {
    const platform = read16(cmap.at + 4 + i * 8), kind = read16(cmap.at + 6 + i * 8), at = cmap.at + read32(cmap.at + 8 + i * 8), format = read16(at), map = new Map();
    toll(1);
    if (format === 0) for (let code = 0; code < 256; code++) map.set(code, bytes[at + 6 + code] || 0);
    else if (format === 6) for (let k = 0, first = read16(at + 6), many = read16(at + 8); k < many; k++) map.set(first + k, read16(at + 10 + k * 2));
    else if (format === 4) {
      const segments = read16(at + 6) >> 1, ends = at + 14, starts = ends + segments * 2 + 2, deltas = starts + segments * 2, offsets = deltas + segments * 2;
      for (let k = 0; k < segments; k++) {
        const end = read16(ends + k * 2), start = read16(starts + k * 2), delta = read16(deltas + k * 2), offset = read16(offsets + k * 2);
        for (let code = start; code <= end && code < 0xffff; code++) {
          toll(1);
          const gid = offset ? read16(offsets + k * 2 + offset + (code - start) * 2) : code;
          if (gid || !offset) map.set(code, (gid + (offset && !gid ? 0 : delta)) & 0xffff);
        }
      }
    } else if (format === 12) for (let k = 0, groups = Math.min(read32(at + 12), 100000); k < groups; k++) { const start = read32(at + 16 + k * 12), end = read32(at + 20 + k * 12), gid = read32(at + 24 + k * 12); for (let code = start; code <= end && code - start < 70000 && map.size < 300000; code++) { toll(1); map.set(code, gid + code - start); } }
    else continue;
    const key = platform + ',' + kind;
    if (!maps.has(key)) maps.set(key, map);
  }
  return maps;
}

// A map of codes to numbers that a font of many thousands is read by: how many bytes a
// code is, by its first, and the number each code or run of codes has. And the same
// form, read for the characters a code stands for.
function codeMap(bytes) {
  const text = new Text(bytes, 0, bytes.length, false), spaces = [], runs = [], singles = new Map(), held = [];
  const value = (string) => { let v = 0; for (let i = 0; i < string.length; i++) v = v * 256 + string.bytes[string.start + i]; return v; };
  for (let token; (token = text.token()) !== END;) {
    if (!(token instanceof Name) || !token.exec || token === OPEN || token === SHUT) { held.push(token === OPEN ? text.object(token) : token); if (held.length > 4096) held.shift(); continue; }
    const strings = held.filter((one) => one instanceof Str || typeof one === 'number' || one instanceof Arr);
    if (token.text === 'endcodespacerange') for (let i = 0; i + 1 < strings.length; i += 2) { if (strings[i] instanceof Str && strings[i + 1] instanceof Str) spaces.push({ bytes: strings[i].length, low: value(strings[i]), high: value(strings[i + 1]) }); }
    else if (token.text === 'endcidrange' || token.text === 'endbfrange') for (let i = 0; i + 2 < strings.length; i += 3) { if (strings[i] instanceof Str && strings[i + 1] instanceof Str) runs.push({ bytes: strings[i].length, low: value(strings[i]), high: value(strings[i + 1]), to: strings[i + 2] }); }
    else if (token.text === 'endcidchar' || token.text === 'endbfchar') for (let i = 0; i + 1 < strings.length; i += 2) { if (strings[i] instanceof Str) singles.set(strings[i].length + ':' + value(strings[i]), strings[i + 1]); }
    held.length = 0;
  }
  return { spaces, runs, singles };
}

// ---- a page's drawing ----
// What draws a page is operands and then the operator that takes them, over and over. Each
// operator is the machine's own under another name, and is handed to it; what the machine
// has one of and a PDF two, a colour for filling and a colour for outlines, is kept here
// and set in the machine as each is painted with. An operator that fails is passed over
// and the page goes on, as every reader of PDF has it: only running out of time or room
// ends a page.

const spaceNamed = (name) => new Arr([lit(name)]);
const GRAY = spaceNamed('DeviceGray'), RGB = spaceNamed('DeviceRGB'), CMYK = spaceNamed('DeviceCMYK');
const SHORT = Object.assign(Object.create(null), { G: GRAY, RGB, CMYK, DeviceGray: GRAY, DeviceRGB: RGB, DeviceCMYK: CMYK });
const FATAL = new Set(['timeout', 'VMerror']);
const RECKONING = new Set('abs add atan ceiling cos cvi cvr div exp floor idiv ln log mod mul neg round sin sqrt sub truncate and bitshift eq false ge gt le lt ne not or true xor if ifelse copy dup exch index pop roll'.split(' '));
// What an operator may fail by and the page go on. Not by the page being full: nothing
// more can be painted on it, and the page is left out for it.
// And by what it did not foresee, which the machine takes for its program's error too.
const passable = (e) => (e instanceof PSError ? !FATAL.has(e.kind) && !(e.kind === 'limitcheck' && /too many shapes/.test(e.message)) : e instanceof TypeError || e instanceof RangeError);

function painter(file, hidden, missed, sheet, base, editable) {
  const { gone, bytesOf, nameOf } = file;
  // What could not be drawn is named, and counted, so that it can be told whether some
  // part of the page, a mask, was drawn whole.
  let told = 0;
  const notes = { add(note) { told++; missed.add(note); } };
  const M = machine(sheet, notes);
  M.state.ctm = base.slice();

  const black = () => ({ space: GRAY, color: [0], pattern: null });
  // How text is set: its font and size, what is added after each letter and each space,
  // how wide it is drawn, the line's height, how far it is raised, and whether it is
  // filled, outlined, neither, or clipped to.
  const plainText = () => ({ font: null, size: 0, letter: 0, word: 0, wide: 1, leading: 0, rise: 0, mode: 0 });
  // How what is painted lies on what is under it (`look`): how much of a fill and of an
  // outline shows, how they blend, and the groups they are in, as the page takes them.
  // `set` is what the drawing has set of that itself, and `group` the look of the group
  // it is part of, which everything in the group then has too. What is under a mask is
  // a group, and blends as one: so its way of blending is said with its mask.
  let s = { fill: black(), stroke: black(), text: plainText(), look: null, set: null, group: null };
  const PLAIN = { fill: 1, stroke: 1, blend: null, mask: null };
  const blending = (mask, blend) => { const all = mask.blending || (mask.blending = new Map()); if (!all.has(blend)) all.set(blend, { of: mask, blend }); return all.get(blend); };
  const lookOf = (set, group) => {
    if (!set) return group;
    const groups = group ? group.groups : [];
    if (!set.mask) return { fill: set.fill, stroke: set.stroke, blend: set.blend, groups };
    return { fill: set.fill, stroke: set.stroke, blend: null, groups: groups.concat(set.blend ? blending(set.mask, set.blend) : set.mask) };
  };
  // What is in force is never changed where it is, only replaced, so it is kept as it is.
  const states = [];
  const save = () => { M.operate('gsave'); states.push(s); };
  const restore = () => { if (!states.length) return; M.operate('grestore'); s = states.pop(); };
  const ink = (which) => { const g = M.state; g.space = which.space; g.color = which.color; g.pattern = which.pattern; g.look = s.look; };

  const numbers = (operands, n) => {
    if (operands.length < n) throw new PSError('stackunderflow');
    const out = operands.slice(operands.length - n);
    if (out.some((v) => typeof v !== 'number')) throw new PSError('typecheck');
    return out;
  };
  // An array of the file's as so many numbers, or null where it is not that.
  const listed = (v, n) => { v = gone(v); if (!(v instanceof Arr)) return null; const out = v.list().map(gone); return out.length >= n && out.every((one) => typeof one === 'number') ? out : null; };
  const named = (resources, kind, name) => { const all = resources instanceof Dict ? gone(resources.map.get(kind)) : null; return all instanceof Dict && name instanceof Name ? gone(all.map.get(name.text)) : null; };

  // ---- what the machine is handed ----
  // A colour space, a function and a shading are PostScript's own structures, and the
  // machine takes them as they are once nothing in them is still to be gone to: each is
  // made so, once, with its stream's bytes where PostScript has a file to read.
  const made = new Map();
  const once = (from, make) => { if (made.has(from)) return made.get(from); made.set(from, null); const value = make(); made.set(from, value); return value; };

  // A value with nothing in it left to go to: numbers, names, strings, and arrays and
  // dictionaries of those.
  function direct(v, depth) {
    v = gone(v);
    if (depth > 16) return null;
    toll(1);
    if (v instanceof Arr) return new Arr(v.list().map((one) => direct(one, depth + 1)));
    if (v instanceof Dict && !isStream(v)) { const out = new Dict(); for (const [key, value] of v.map) { const one = direct(value, depth + 1); if (one !== null) out.map.set(key, one); } return out; }
    return isStream(v) ? null : v;
  }

  // A function written as a procedure is arithmetic and nothing else: numbers, and the
  // operators PDF allows it, which only reckon. Any other word is no function, so that
  // one can neither paint nor go round without end.
  const reckons = (body, depth) => depth < 64 && body.list().every((one) => typeof one === 'number' || (one instanceof Arr ? one.exec && reckons(one, depth + 1) : one instanceof Name && one.exec && RECKONING.has(one.text)));
  function functionOf(v, depth) {
    v = gone(v);
    if (depth > 16) throw new PSError('limitcheck');
    if (v instanceof Arr) return once(v, () => { toll(v.length); return new Arr(v.list().map((one) => functionOf(one, depth + 1))); });
    if (!(v instanceof Dict)) throw new PSError('typecheck');
    return once(v, () => {
      const out = new Dict(), type = v.map.get('FunctionType');
      for (const [key, value] of v.map) if (key !== 'Functions' && key !== 'Filter' && key !== 'DecodeParms' && key !== 'Length') { const one = direct(value, 0); if (one !== null) out.map.set(key, one); }
      if (type === 3) out.map.set('Functions', functionOf(v.map.get('Functions'), depth + 1));
      if (type === 0 && isStream(v)) out.map.set('DataSource', new Source(bytesOf(v)));
      if (type === 4 && isStream(v)) { const body = M.scanned(bytesOf(v)); if (body instanceof Arr && body.exec && reckons(body, 0)) out.procedure = body; }
      return out;
    });
  }

  function spaceOf(v, resources, depth) {
    v = gone(v);
    if (depth > 8) throw new PSError('limitcheck');
    if (v instanceof Name) {
      if (SHORT[v.text]) return SHORT[v.text];
      if (v.text === 'Pattern') return spaceNamed('Pattern');
      const found = named(resources, 'ColorSpace', v);
      if (found === null) throw new PSError('undefined', v.text + ' colour space');
      return spaceOf(found, resources, depth + 1);
    }
    if (!(v instanceof Arr) || !v.length) throw new PSError('typecheck');
    const from = v;
    return once(from, () => {
      const part = (i) => gone(from.items[from.start + i]), kind = nameOf(part(0));
      switch (kind) {
        case 'ICCBased': {
          const profile = part(1), n = profile instanceof Dict ? gone(profile.map.get('N')) : 3, about = new Dict();
          // A profile of lights and their curves is the space it says, unless that is a
          // screen's own, near enough, which three inks, or one, are taken for as they are.
          // Any other is taken by how many inks it has, as the space it would most likely be.
          let told = null;
          if (isStream(profile) && (n === 1 || n === 3)) { try { told = profileOf(bytesOf(profile), n); } catch (e) { if (!passable(e)) throw e; } }
          if (told && !SAMPLES.every((c) => { const of = n === 1 ? [c[1]] : c; return M.shade(told, of).every((v, i) => Math.abs(v - of[n === 1 ? 0 : i]) < 0.012); })) return told;
          about.map.set('N', n);
          return new Arr([lit(kind), about]);
        }
        case 'Indexed': case 'I': {
          const lookup = part(3), bytes = isStream(lookup) ? bytesOf(lookup) : lookup instanceof Str ? lookup.slice() : Buffer.alloc(0);
          return new Arr([lit('Indexed'), spaceOf(part(1), resources, depth + 1), part(2), new Str(bytes, 0, bytes.length)]);
        }
        case 'Separation': case 'DeviceN': return new Arr([lit(kind), direct(part(1), 0), spaceOf(part(2), resources, depth + 1), functionOf(part(3), 0)]);
        case 'Pattern': return from.length > 1 ? new Arr([lit(kind), spaceOf(part(1), resources, depth + 1)]) : spaceNamed(kind);
        case 'CalGray': case 'CalRGB': case 'Lab': return new Arr([lit(kind), direct(part(1), 0) || new Dict()]);
        default:
          if (SHORT[kind]) return SHORT[kind];
          throw new PSError('undefined', kind + ' colour space');
      }
    });
  }

  // A shading as the machine takes one. Where its points are in a stream, the stream is
  // read anew for each painting, as a file is read once.
  function shadingOf(v, resources) {
    v = gone(v);
    if (!(v instanceof Dict)) throw new PSError('typecheck');
    const plan = once(v, () => {
      const out = new Dict();
      for (const [key, value] of v.map) {
        if (key === 'ColorSpace') out.map.set(key, spaceOf(value, resources, 0));
        else if (key === 'Function') out.map.set(key, functionOf(value, 0));
        else if (key !== 'Filter' && key !== 'DecodeParms' && key !== 'Length') { const one = direct(value, 0); if (one !== null) out.map.set(key, one); }
      }
      return out;
    });
    if (!isStream(v)) return plan;
    const out = new Dict();
    for (const [key, value] of plan.map) out.map.set(key, value);
    out.map.set('DataSource', new Source(bytesOf(v)));
    return out;
  }

  // A pattern as the machine takes one: a shading to fill with, or a tile, whose drawing
  // is a stream of this file's and is given the machine as an operator that draws it. A
  // pattern lies on the page, or the form, it is used in, whatever has been turned since.
  function patternOf(v, resources, ground, depth) {
    v = gone(v);
    if (!(v instanceof Dict)) throw new PSError('typecheck');
    const out = new Dict(), by = listed(v.map.get('Matrix'), 6) || IDENTITY;
    out.matrix = times(by, ground);
    if (v.map.get('PatternType') === 2) {
      out.map.set('PatternType', 2);
      out.map.set('Shading', shadingOf(v.map.get('Shading'), resources));
      return out;
    }
    if (!isStream(v)) throw new PSError('typecheck');
    for (const name of ['PatternType', 'PaintType', 'TilingType', 'BBox', 'XStep', 'YStep']) { const one = direct(v.map.get(name), 0); if (one !== null) out.map.set(name, one); }
    const own = gone(v.map.get('Resources')), plainly = v.map.get('PaintType') === 2;
    out.map.set('PaintProc', new Op('tile', () => {
      M.take();
      if (depth >= FORMS) return;
      // A tile that brings no colour of its own is painted in the colour it was set with,
      // which the machine has set; one that brings its own begins as a page does.
      const kept = s, g = M.state, now = { space: g.space, color: g.color, pattern: null };
      const lies = { look: kept.look, set: kept.set, group: kept.group };
      s = Object.assign(plainly ? { fill: now, stroke: now, text: plainText() } : { fill: black(), stroke: black(), text: plainText() }, lies);
      try { play(bytesOf(v), own instanceof Dict ? own : resources, M.state.ctm.slice(), depth + 1, plainly); } finally { s = kept; }
    }));
    return out;
  }

  // ---- text ----
  // A font of the file's, as what showing text asks of one: the letters a string's bytes
  // stand for, each with how far it moves on, and the machine's font their outlines are
  // read from. Made once for a page. One that carries no outlines, or carries them in a
  // way not read, is none, and its text is left out and said.
  const fontsMade = new Map();
  function fontOf(about) {
    if (fontsMade.has(about)) return fontsMade.get(about);
    let font = null;
    try {
      const kind = nameOf(about.map.get('Subtype'));
      font = kind === 'Type0' ? fontOfMany(about) : kind === 'Type3' ? fontOfDrawings(about) : fontOfFew(about);
    } catch (e) {
      if (!passable(e)) throw e;
    }
    fontsMade.set(about, font);
    return font;
  }

  // The font's own program, and which kind it is: a TrueType font, a compact one, which
  // an OpenType file may wrap, or a Type 1.
  function programOf(about) {
    const more = gone(about.map.get('FontDescriptor'));
    if (!(more instanceof Dict)) return null;
    const within = (bytes) => { const tables = fontTables(bytes), compact = tables['CFF ']; return compact ? { kind: 'compact', bytes: bytes.subarray(compact.at, compact.at + compact.length) } : { kind: 'truetype', bytes, tables }; };
    const one = gone(more.map.get('FontFile')), two = gone(more.map.get('FontFile2')), three = gone(more.map.get('FontFile3'));
    if (isStream(two)) return within(bytesOf(two));
    if (isStream(three)) return nameOf(three.map.get('Subtype')) === 'OpenType' ? within(bytesOf(three)) : { kind: 'compact', bytes: bytesOf(three) };
    return isStream(one) ? { kind: 'type1', bytes: bytesOf(one) } : null;
  }
  // The machine's font for a program: a Type 1's own program run, which defines it, or a
  // dictionary of the kind the machine reads the other two by.
  function machineFont(program) {
    if (program.kind === 'type1') return M.fontFrom(program.bytes);
    const font = new Dict();
    if (program.kind === 'truetype') {
      const even = program.bytes.length & 1 ? Buffer.concat([program.bytes, Buffer.alloc(1)]) : program.bytes;
      font.map.set('FontType', 42); font.map.set('FontMatrix', new Arr(IDENTITY.slice())); font.map.set('sfnts', new Arr([new Str(even, 0, even.length)]));
    } else {
      font.compact = compactFont(program.bytes);
      font.map.set('FontType', 2); font.map.set('FontMatrix', new Arr(font.compact.matrix.slice()));
    }
    return font;
  }
  const matrixOfFont = (font) => { const by = font.map.get('FontMatrix'), m = by instanceof Arr ? by.list() : []; return m.length === 6 && m.every((v) => typeof v === 'number') ? m : [0.001, 0, 0, 0.001, 0, 0]; };

  // The names a font of few letters gives its codes: a standard list, with the font's own
  // changes to it, or none, where the codes are left to the font's program.
  function namesOf(about, own) {
    const how = gone(about.map.get('Encoding'));
    if (how instanceof Name) return ENCODINGS[how.text] ? ENCODINGS[how.text].slice() : own;
    if (!(how instanceof Dict)) return own;
    const base = nameOf(gone(how.map.get('BaseEncoding'))), names = base && ENCODINGS[base] ? ENCODINGS[base].slice() : own ? own.slice() : null, changes = gone(how.map.get('Differences'));
    if (!(changes instanceof Arr)) return names;
    const out = names || new Array(256).fill(null);
    let code = 0;
    for (const one of changes.list().map(gone)) { if (typeof one === 'number') code = one; else if (one instanceof Name) { if (code >= 0 && code < 256) out[code] = one.text; code++; } }
    return out;
  }
  // How wide each code of a font of few letters is, in thousandths of its size.
  function widthsOf(about) {
    const first = gone(about.map.get('FirstChar')), list = listed(about.map.get('Widths'), 0), more = gone(about.map.get('FontDescriptor')), missing = more instanceof Dict ? gone(more.map.get('MissingWidth')) : null;
    return (code) => { const w = list && typeof first === 'number' ? list[code - first] : undefined; return typeof w === 'number' ? w : typeof missing === 'number' && list ? missing : null; };
  }

  // The characters a font's codes stand for, by the map a file gives for that
  // (ToUnicode): a function of a code's length and value that gives its characters, or
  // null where the file gives no map or the map has nothing for the code.
  function spokenBy(about) {
    const given = gone(about.map.get('ToUnicode'));
    if (!isStream(given)) return () => null;
    const map = codeMap(bytesOf(given)), found = new Map();
    const said = (v, add) => {
      if (!(v instanceof Str) || !v.length) return null;
      const units = [];
      // A code stands for a character or a few, as for letters joined in one: no more is taken.
      if (v.length === 1) units.push(v.bytes[v.start]); else for (let i = 0; i + 1 < v.length && i < 64; i += 2) units.push(v.bytes[v.start + i] << 8 | v.bytes[v.start + i + 1]);
      units[units.length - 1] += add;
      return String.fromCharCode(...units);
    };
    const look = (bytes, value) => {
      const single = map.singles.get(bytes + ':' + value);
      if (single !== undefined) return said(single, 0);
      toll(1 + (map.runs.length >> 4));
      for (const run of map.runs) if (run.bytes === bytes && value >= run.low && value <= run.high) return run.to instanceof Arr ? said(run.to.items[run.to.start + value - run.low], 0) : said(run.to, value - run.low);
      return null;
    };
    return (bytes, value) => {
      const id = bytes * 0x100000000 + value;
      if (!found.has(id) && found.size < 100000) found.set(id, look(bytes, value) || (bytes === 1 ? look(2, value) : null));
      return found.has(id) ? found.get(id) : look(bytes, value);
    };
  }
  // A font's name as the Mac has it, for text that is kept as text: the name the file
  // gives without the letters put before a font that was cut down, and what the name and
  // the file say of its weight and slant.
  function namedFont(about, more) {
    const given = more instanceof Dict && more.map.get('FontName') instanceof Name ? more.map.get('FontName') : about.map.get('BaseFont');
    const name = (given instanceof Name ? given.text : 'Helvetica').replace(/^[A-Z]{6}\+/, '').replace(/,/g, '-').replace(/[^\w .+-]/g, '').slice(0, 80) || 'Helvetica';
    const flags = more instanceof Dict ? gone(more.map.get('Flags')) : 0, weight = more instanceof Dict ? gone(more.map.get('FontWeight')) : null;
    const family = more instanceof Dict ? gone(more.map.get('FontFamily')) : null, stem = more instanceof Dict ? gone(more.map.get('StemV')) : null;
    return {
      family: name,
      weight: typeof weight === 'number' && weight >= 100 && weight <= 900 && weight !== 400 ? Math.round(weight / 100) * 100 : /Black|Heavy/i.test(name) ? 900 : /Semi|Demi/i.test(name) ? 600 : /Bold/i.test(name) ? 700 : /Medium/i.test(name) ? 500 : /Light|Thin/i.test(name) ? 300 : 0,
      slanted: /Italic|Oblique/i.test(name) || (typeof flags === 'number' && !!(flags & 64)),
      // The family by itself, and how thick the file says an upright stroke of it is, in
      // thousandths of its size: what its weight is told by where its name is wrong.
      plain: (family instanceof Str ? family.toString() : name.replace(/-[A-Za-z]+$/, '')).replace(/[^\w .+-]/g, '').slice(0, 80),
      stem: typeof stem === 'number' && stem > 20 && stem < 400 ? stem : 0,
    };
  }

  // How thick the upright strokes of some letters are, in thousandths of the font's size,
  // from their outlines: each outline is crossed by level lines at several heights, and the
  // commonest length of ink along them is the stroke, as it is for any face of upright
  // strokes. Nothing where the letters are too few to say.
  function strokeOf(outlines, unit) {
    const found = new Map();
    for (const path of outlines) {
      const edges = [];
      let from = null, first = null, low = Infinity, high = -Infinity;
      const edge = (to) => { if (from) { edges.push([from[0], from[1], to[0], to[1]]); low = Math.min(low, from[1], to[1]); high = Math.max(high, from[1], to[1]); } from = to; };
      for (const part of path) {
        toll(1);
        if (part[0] === 'M') { if (from && first) edge(first); from = first = [part[1], part[2]]; }
        else if (part[0] === 'L') edge([part[1], part[2]]);
        else if (part[0] === 'C' && from) { const [x0, y0] = from; for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; edge([u * u * u * x0 + 3 * u * u * t * part[1] + 3 * u * t * t * part[3] + t * t * t * part[5], u * u * u * y0 + 3 * u * u * t * part[2] + 3 * u * t * t * part[4] + t * t * t * part[6]]); } }
        else if (first) edge(first);
      }
      if (!(high > low)) continue;
      for (const share of [0.22, 0.36, 0.5, 0.64, 0.78]) {
        const y = low + (high - low) * share, crossed = [];
        for (const [x0, y0, x1, y1] of edges) if ((y0 <= y) !== (y1 <= y)) crossed.push([x0 + (y - y0) * (x1 - x0) / (y1 - y0), y1 > y0 ? 1 : -1]);
        crossed.sort((a, b) => a[0] - b[0]);
        for (let i = 0, winding = 0, began = 0; i < crossed.length; i++) {
          if (!winding) began = crossed[i][0];
          winding += crossed[i][1];
          const ink = Math.round((crossed[i][0] - began) * unit / 4) * 4;
          if (!winding && ink >= 16 && ink <= 360) found.set(ink, (found.get(ink) || 0) + 1);
        }
      }
    }
    let best = 0, most = 0, all = 0;
    for (const [ink, count] of found) { all += count; const near = count + (found.get(ink - 4) || 0) + (found.get(ink + 4) || 0); if (near > most) { most = near; best = ink; } }
    return all >= 12 && most * 3 >= all ? best : 0;
  }
  // A font whose letters are of another weight than its name says: one cut from a font
  // of many weights is named for the font and not for the weight it was set in. So the
  // weight is also told by the letters themselves, whose strokes are much of a thickness
  // from face to face at each weight, and where that is far from what the name says the
  // font is named by its family and the weight its letters have, which is how the Mac's
  // own copy of it is asked for. Only where the file gives a figure of its own for the
  // font's stroke and the letters are far from that too: the figure is then the font's
  // and not the letters', as the name is. Where the two agree, the name and the letters
  // are of one font, however thick; and with no figure to go by the name stands, since
  // a face of thick and thin strokes measures as its thin ones.
  // The strokes of the faces measured are much of these thicknesses at each weight, in
  // thousandths of the size; above bold they run into one another, and are taken for the
  // weight between the two heaviest.
  const WEIGHTS = [[46, 100], [60, 200], [73, 300], [98, 400], [107, 500], [119, 600], [147, 700], [Infinity, 800]];
  // Text is shown a few letters at a time, so the letters are gathered as they come until
  // there are enough to tell by, and what was written of the font before then is given
  // the name it comes to.
  function weighed(font, letters) {
    const called = font.called;
    if (font.weighed || !called || !font.font) return;
    const outlines = font.sample || (font.sample = []), had = font.sampled || (font.sampled = new Set()), before = outlines.length;
    for (const letter of letters) { if (outlines.length >= 48) break; if (typeof letter.text !== 'string' || !/[A-Za-z0-9]/.test(letter.text) || had.has(letter.key)) continue; had.add(letter.key); try { const outline = M.outline(font.font, letter.key); if (outline && outline.path.length) outlines.push(outline.path); } catch (e) { if (!passable(e)) throw e; } }
    // Measured again only where there is more to measure, and no more once there is enough.
    if (outlines.length === before) return;
    const stroke = strokeOf(outlines, font.by[0] * 1000);
    if (!stroke) { font.weighed = outlines.length >= 48; return; }
    font.weighed = true;
    // A figure a writer worked out from the weight, and not from the font, is no witness.
    const told = Number.isInteger(called.stem) && called.stem > 0, named = called.weight || 400, shown = WEIGHTS.find(([most]) => stroke < most)[1];
    if (!told || (stroke / called.stem > 0.75 && stroke / called.stem < 1.3) || Math.abs(shown - named) < 300) return;
    font.called = { family: called.plain || called.family, weight: shown, slanted: called.slanted, plain: called.plain, stem: called.stem };
    for (const shape of font.shapes || []) { shape.family = font.called.family; shape.weight = font.called.weight; }
    if (run && run.font === font) run.called = font.called;
  }

  // The characters of each letter's own, turned round: for a TrueType font with no map of
  // codes to characters, the character its own tables have each letter for.
  function charactersOf(map) {
    const out = new Map();
    if (map) for (const [character, letter] of map) { toll(1); if (letter && character >= 32 && character < 0xf000 && !out.has(letter)) out.set(letter, String.fromCodePoint(character)); }
    return out;
  }

  function fontOfFew(about) {
    const program = programOf(about), font = program && machineFont(program), more = gone(about.map.get('FontDescriptor'));
    const flags = more instanceof Dict ? gone(more.map.get('Flags')) : 0, symbolic = typeof flags === 'number' && !!(flags & 4) && !(flags & 32);
    const widths = widthsOf(about), spoken = spokenBy(about), called = namedFont(about, more);
    let key = () => 0, names = null, own = null;
    if (!(font instanceof Dict)) {
      // A font the file does not carry: no outlines, but its codes' names are known, and
      // so its characters, where it is not one of the two that are all signs.
      if (/^(Symbol|ZapfDingbats)$/.test(called.family)) return null;
      names = namesOf(about, STANDARD_ENCODING);
    } else if (program.kind === 'type1') {
      const given = font.map.get('Encoding');
      names = namesOf(about, given instanceof Arr ? given.list().map((v) => (v instanceof Name ? v.text : '.notdef')) : STANDARD_ENCODING);
      key = (code) => (names && names[code]) || '.notdef';
    } else if (program.kind === 'compact') {
      const compact = font.compact;
      names = namesOf(about, null);
      // By the name the code is given, where the font has a letter of that name, and
      // otherwise by the font's own account of its codes.
      key = (code) => { const name = names && names[code]; return name && compact.byName.has(name) ? compact.byName.get(name) : compact.coded.has(code) ? compact.coded.get(code) : compact.keyed ? code : -1; };
    } else {
      const maps = characterMaps(program.bytes, program.tables);
      names = namesOf(about, null);
      const byCharacter = maps.get('3,1') || maps.get('0,3') || maps.get('0,4') || maps.get('0,1') || maps.get('0,0') || maps.get('3,10'), bySymbol = maps.get('3,0'), byMac = maps.get('1,0');
      own = charactersOf(byCharacter);
      // A TrueType font has the letter of a code by its own maps: of characters, for a
      // code whose name says which character it is, or of the codes themselves.
      key = (code) => {
        const character = names && !symbolic && names[code] ? characterOf(names[code]) : undefined;
        if (character !== undefined) {
          if (byCharacter && byCharacter.get(character)) return byCharacter.get(character);
          if (byMac && MAC_CODE.has(character) && byMac.get(MAC_CODE.get(character))) return byMac.get(MAC_CODE.get(character));
        }
        if (bySymbol) for (const base of [0, 0xf000, 0xf100, 0xf200]) if (bySymbol.get(base + code)) return bySymbol.get(base + code);
        if (byMac && byMac.get(code)) return byMac.get(code);
        return (byCharacter && byCharacter.get(code)) || 0;
      };
    }
    // A code's characters: by the file's map, by its name, or by the font's own tables.
    const textOf = (code, letter) => {
      const said = spoken(1, code);
      if (said !== null) return said;
      const character = names && names[code] ? characterOf(names[code]) : undefined;
      return character !== undefined ? String.fromCodePoint(character) : own && own.has(letter) ? own.get(letter) : null;
    };
    // Where a font that is not carried says no widths, a letter is taken for half its
    // height wide, and for six tenths in a font whose letters are all one width.
    const guess = /Courier|Mono/i.test(called.family) ? 0.6 : 0.5;
    return {
      font: font instanceof Dict ? font : null, by: font instanceof Dict ? matrixOfFont(font) : [0.001, 0, 0, 0.001, 0, 0], called,
      letters(bytes) { const out = []; toll(bytes.length >> 2); for (const code of bytes) { const w = widths(code), letter = key(code); out.push({ key: letter, width: w === null ? (font instanceof Dict ? null : guess) : w / 1000, space: code === 32, text: textOf(code, letter) }); } return out; },
    };
  }

  function fontOfMany(about) {
    const kids = gone(about.map.get('DescendantFonts')), kid = kids instanceof Arr ? gone(kids.items[kids.start]) : null;
    if (!(kid instanceof Dict)) return null;
    const program = programOf(kid);
    if (!program || program.kind === 'type1') return null;
    const font = machineFont(program), how = gone(about.map.get('Encoding'));
    // Codes to numbers: two bytes that are the number itself, or a map the file carries.
    // One of the maps that are known only by name is not to be had here.
    let map = null;
    if (isStream(how)) map = codeMap(bytesOf(how));
    else if (!(how instanceof Name) || !/^Identity-[HV]$/.test(how.text)) return null;
    const found = new Map();
    const numberOf = (bytes, value) => {
      const id = bytes * 0x100000000 + value;
      if (found.has(id)) return found.get(id);
      let number = map.singles.get(bytes + ':' + value);
      if (typeof number !== 'number') { number = 0; toll(1 + (map.runs.length >> 4)); for (const run of map.runs) if (run.bytes === bytes && value >= run.low && value <= run.high && typeof run.to === 'number') { number = run.to + value - run.low; break; } }
      if (found.size < 100000) found.set(id, number);
      return number;
    };
    // Numbers to letters: the font's own, for a compact font, and for a TrueType one the
    // number itself or what a table of the file's gives for it.
    const table = gone(kid.map.get('CIDToGIDMap')), letters = isStream(table) ? bytesOf(table) : null, compact = font.compact;
    const key = compact ? (number) => (compact.keyed ? (compact.byNumber.has(number) ? compact.byNumber.get(number) : -1) : number) : (number) => (letters ? (Number.isInteger(number) && number >= 0 && number * 2 + 1 < letters.length ? letters.readUInt16BE(number * 2) : 0) : number);
    // Widths: one for all, and runs of numbers that have their own.
    const usual = gone(kid.map.get('DW')), each = new Map(), list = gone(kid.map.get('W'));
    if (list instanceof Arr) {
      const items = list.list().map(gone);
      for (let i = 0; i + 1 < items.length;) {
        toll(1);
        const first = items[i], next = items[i + 1];
        if (next instanceof Arr) { next.list().map(gone).forEach((w, k) => { if (typeof w === 'number') each.set(first + k, w); }); i += 2; }
        else { const w = items[i + 2]; if (typeof w === 'number' && next - first < 70000) { toll(1 + (next - first >> 4)); for (let number = first; number <= next; number++) each.set(number, w); } i += 3; }
      }
    }
    const widthOf = (number) => (each.has(number) ? each.get(number) : typeof usual === 'number' ? usual : 1000) / 1000;
    const spoken = spokenBy(about), maps = program.kind === 'truetype' ? characterMaps(program.bytes, program.tables) : null;
    const own = maps ? charactersOf(maps.get('3,1') || maps.get('0,3') || maps.get('0,4') || maps.get('3,10')) : null;
    return {
      font, by: matrixOfFont(font), called: namedFont(kid, gone(kid.map.get('FontDescriptor'))),
      letters(bytes) {
        const out = [];
        for (let i = 0; i < bytes.length;) {
          toll(1 + (map ? map.spaces.length >> 4 : 0));
          let length = map ? 0 : 2, value = 0;
          // As many bytes as make a code the map has room for, and two where it has none.
          if (map) for (let n = 1, v = 0; n <= 4 && i + n <= bytes.length && !length; n++) { v = v * 256 + bytes[i + n - 1]; if (map.spaces.some((space) => space.bytes === n && v >= space.low && v <= space.high)) { length = n; value = v; } }
          if (!length) { length = Math.min(2, bytes.length - i); value = 0; }
          if (!map || !value) { value = 0; for (let n = 0; n < length; n++) value = value * 256 + bytes[i + n]; }
          const number = map ? numberOf(length, value) : value, letter = key(number), said = spoken(length, value);
          out.push({ key: letter, width: widthOf(number), space: length === 1 && value === 32, text: said !== null ? said : own && own.has(letter) ? own.get(letter) : null });
          i += length;
        }
        return out;
      },
    };
  }

  // A font whose letters are drawings of the file's own, each run as a form is.
  function fontOfDrawings(about) {
    const drawings = gone(about.map.get('CharProcs')), by = listed(about.map.get('FontMatrix'), 6) || [0.001, 0, 0, 0.001, 0, 0], names = namesOf(about, null), widths = widthsOf(about), own = gone(about.map.get('Resources'));
    if (!(drawings instanceof Dict)) return null;
    const spoken = spokenBy(about), more = gone(about.map.get('FontDescriptor'));
    return {
      // Its letters have no font on any Mac unless the file says which font they were cut from.
      by, own: own instanceof Dict ? own : null, drawn: true, called: more instanceof Dict && more.map.get('FontName') instanceof Name ? namedFont(about, more) : null,
      letters(bytes) { const out = []; toll(bytes.length >> 2); for (const code of bytes) { const name = names && names[code], drawing = name ? gone(drawings.map.get(name)) : null, w = widths(code); out.push({ drawing: isStream(drawing) ? drawing : null, width: (w === null ? 0 : w) * by[0], space: code === 32, text: spoken(1, code) }); } return out; },
    };
  }

  const carried = (part, m) => { const out = [part[0]]; for (let i = 1; i < part.length; i += 2) out.push(m[0] * part[i] + m[2] * part[i + 1] + m[4], m[1] * part[i] + m[3] * part[i + 1] + m[5]); return out; };

  // Text kept as text: a run of it, waiting to be written. What is shown next on the same
  // line, in the same font and colour, and beginning where the run has come to, is more
  // of the run, with a space where it begins a little way on: a file shows a line a word
  // or a few letters at a time, and a line is what is wanted. Anything else painted writes
  // the run out first, so that what lies over what is as the file has it.
  let run = null;
  function written() {
    if (!run) return;
    const { string, called, size, matrix, color, clip, look, font } = run;
    run = null;
    if (!string.trim()) return;
    const shape = { string, family: called.family, weight: called.weight, slanted: called.slanted, size, matrix, color };
    (font.shapes || (font.shapes = [])).push(shape);
    sheet.text(shape, clip, look);
  }
  // Whether a string can be kept as text, and its characters: every letter's are known,
  // it is filled with a plain colour, and it is in a font the Mac may have.
  function charactersFor(font, letters, t) {
    if (!font.called || (t.mode !== 0 && t.mode !== 2 && t.mode !== 4 && t.mode !== 6) || (font.font && t.mode !== 0)) return null;
    let string = '';
    for (const letter of letters) { if (typeof letter.text !== 'string') return null; string += letter.text; }
    return string;
  }

  // Shows a string: each letter's outline, laid where the text has come to, and the
  // text moved on by the letter's width and what is set to be added to it. All the
  // string's letters are one shape, painted as the text is set to be. Where text is asked
  // for as text, or its font carries no outlines, its characters are kept instead, by
  // the font's name. Gives where the text has come to after it.
  function show(string, at, resources, depth, veil) {
    const t = s.text, font = t.font instanceof Dict ? fontOf(t.font) : null;
    if (!font) { if (!hiding && t.mode !== 3) notes.add('text'); return at; }
    const seen = t.mode !== 3 && !hiding, letters = font.letters(string.slice().subarray(0, STRING));
    let all = [];
    // The letters' outlines so far, painted: all of a string's at its end, and before that
    // wherever they have come to more than one shape may hold.
    const inked = () => {
      if (!all.length) return;
      written();
      M.charge(all.length >> 2);
      const g = M.state, how = t.mode & 3;
      if (t.mode >= 4 && veil.length + all.length <= OUTLINED) for (const part of all) veil.push(part);
      g.path = all; g.point = g.start = [all[0][1], all[0][2]];
      all = [];
      paint(how === 0 || how === 2 ? 'nonzero' : null, how === 1 || how === 2);
    };
    const begun = times([t.size * t.wide, 0, 0, t.size, 0, t.rise], times(at, M.state.ctm));
    let kept = seen && (editable || !(font.font || font.drawn)) ? charactersFor(font, letters, t) : null, color = null;
    if (kept !== null) weighed(font, letters);
    if (kept !== null) { ink(s.fill); color = M.inked(); if (typeof color !== 'string') kept = null; }
    const drawn = seen && kept === null;
    if (drawn && !font.font && !font.drawn) notes.add('text');
    for (const letter of letters) {
      toll(1);
      const to = times(font.by, times([t.size * t.wide, 0, 0, t.size, 0, t.rise], times(at, M.state.ctm)));
      let width = letter.width;
      if (font.font) {
        let outline = null;
        if (drawn || width === null) { try { outline = M.outline(font.font, letter.key); } catch (e) { if (!passable(e)) throw e; } }
        if (width === null) width = outline ? outline.width[0] * font.by[0] : 0;
        if (drawn && !outline) notes.add('text');
        if (drawn && outline) {
          toll(outline.path.length >> 3);
          if (all.length + outline.path.length > OUTLINED) inked();
          // An outline begins with a move: one that draws first begins where that ends.
          let started = false;
          for (const part of outline.path) {
            if (part[0] === 'M') started = true;
            else if (!started) { if (part.length > 2) { all.push(carried(['M', part[part.length - 2], part[part.length - 1]], to)); started = true; } continue; }
            all.push(carried(part, to));
          }
        }
      } else if (drawn && letter.drawing && depth < FORMS) {
        written();
        save();
        const level = states.length;
        try { M.state.ctm = to; M.operate('newpath'); play(bytesOf(letter.drawing), font.own || resources, to, depth + 1, false); } finally { while (states.length > level) restore(); restore(); }
      }
      at = times([1, 0, 0, 1, (width * t.size + t.letter + (letter.space ? t.word : 0)) * t.wide, 0], at);
    }
    if (kept !== null && kept.length) {
      // The line's own size on the page, and the matrix it lies by with that taken out.
      const size = Math.hypot(begun[2], begun[3]), ended = times(at, M.state.ctm);
      if (size > 0) {
        const matrix = [begun[0] / size, begun[1] / size, begun[2] / size, begun[3] / size, begun[4], begun[5]], clip = M.state.clip;
        // Where this begins, measured along the run before it and across it, in the run's own size.
        let joins = false, gap = 0;
        if (run && run.about === t.font && run.color === color && run.clip === clip && run.look === s.look && Math.abs(run.size - size) < 0.01 * size && run.matrix.every((v, i) => i > 3 || Math.abs(v - matrix[i]) < 1e-3)) {
          const dx = begun[4] - run.end[0], dy = begun[5] - run.end[1], along = (dx * matrix[0] + dy * matrix[1]) / Math.hypot(matrix[0], matrix[1]), across = (dx * matrix[2] + dy * matrix[3]);
          gap = along / size;
          joins = Math.abs(across) < 0.1 * size && gap > -0.2 && gap < 2.5;
        }
        if (joins) run.string += (gap > 0.2 && !/\s$/.test(run.string) && !/^\s/.test(kept) ? ' ' : '') + kept;
        else { written(); run = { about: t.font, font, called: font.called, size, matrix, color, clip, look: s.look, string: kept }; }
        run.end = [ended[4], ended[5]];
      }
    }
    inked();
    return at;
  }

  // ---- images ----
  // An image is PostScript's too: so many rows of samples in a colour space, laid on the
  // square from (0,0) to (1,1), first row at the top.
  function image(about, resources, data, inline) {
    written();
    const key = (long, short) => { const v = about.map.get(long); return gone(v === undefined && inline ? about.map.get(short) : v); };
    const wide = key('Width', 'W'), high = key('Height', 'H'), stencil = key('ImageMask', 'IM') === true, decode = listed(key('Decode', 'D'), 2);
    if (hiding) return;
    const d = new Dict();
    d.map.set('ImageType', 1); d.map.set('Width', wide); d.map.set('Height', high);
    d.map.set('ImageMatrix', new Arr([wide, 0, 0, -high, 0, high]));
    d.map.set('BitsPerComponent', stencil ? 1 : key('BitsPerComponent', 'BPC'));
    if (decode) d.map.set('Decode', new Arr(decode));
    if (stencil) { d.map.set('DataSource', new Source(data.jpeg ? jpegSamples(data, toll).samples : data)); ink(s.fill); M.operate('imagemask', d); return; }
    // A mask of shades of the image's own: an image of one ink beside it, which says how
    // much of the image shows at each place. The machine makes one picture of the two.
    // Where an image has a mask of shades, any other mask it names is not gone by.
    const shades = gone(about.map.get('SMask')), mask = isStream(shades) ? null : gone(about.map.get('Mask'));
    if (isStream(shades)) {
      const spans = listed(shades.map.get('Decode'), 2);
      let own = bytesOf(shades), bits = gone(shades.map.get('BitsPerComponent'));
      // A mask kept as a JPEG is read to its samples.
      if (own.jpeg) { const read = jpegSamples(own, toll); if (read.each !== 1) throw new PSError('rangecheck'); own = read.samples; bits = 8; }
      // A mask that hides nothing is no mask: there are writers that give every picture
      // one, and without it a JPEG can be handed on as it is.
      const flip = !!spans && spans[0] > spans[1], clear = bits === 8 && !flip && own.every((v) => v === 255);
      if (!clear) d.soft = { wide: gone(shades.map.get('Width')), high: gone(shades.map.get('Height')), bits, from: new Source(own), flip };
    }
    const colors = spaceOf(key('ColorSpace', 'CS'), resources, 0), g = M.state;
    // A JPEG is handed on as the picture it is where it is one a screen shows as it lies:
    // of one ink or three, its inks' ranges the plain ones, with no mask but one of shades,
    // which the machine lays over it. Otherwise it is read to its samples, and is an image
    // as any other is.
    const kind = nameOf(colors.items[colors.start]), plainly = !decode || decode.every((v, i) => v === (i & 1));
    if (data.jpeg && (mask instanceof Arr || isStream(mask) || !plainly || data.channels === 4 || data.channels !== M.parts(colors) || !['DeviceGray', 'DeviceRGB', 'ICCBased', 'CalGray', 'CalRGB'].includes(kind))) {
      const read = jpegSamples(data, toll);
      if (read.each !== M.parts(colors)) throw new PSError('rangecheck');
      data = read.samples;
      d.map.set('BitsPerComponent', 8);
    }
    const from = new Source(data);
    if (data.jpeg) { from.jpeg = true; from.channels = data.channels; }
    d.map.set('DataSource', from);
    g.space = colors; g.color = M.begun(colors); g.pattern = null; g.look = s.look;
    if (!decode) d.map.set('Decode', new Arr(spans(colors, d.map.get('BitsPerComponent'))));
    // A colour left out of the image, or a mask of its own that says where it shows.
    if (mask instanceof Arr) {
      d.map.set('ImageType', 4);
      d.map.set('MaskColor', new Arr(mask.list().map(gone)));
    } else if (isStream(mask)) {
      const whole = new Dict(), m = new Dict(), spansOfMask = listed(mask.map.get('Decode'), 2) || [0, 1];
      m.map.set('ImageType', 1); m.map.set('Width', gone(mask.map.get('Width'))); m.map.set('Height', gone(mask.map.get('Height')));
      m.map.set('BitsPerComponent', 1); m.map.set('Decode', new Arr(spansOfMask)); m.map.set('DataSource', new Source(bytesOf(mask)));
      m.map.set('ImageMatrix', new Arr([m.map.get('Width'), 0, 0, -m.map.get('Height'), 0, m.map.get('Height')]));
      whole.map.set('ImageType', 3); whole.map.set('InterleaveType', 3); whole.map.set('DataDict', d); whole.map.set('MaskDict', m);
      M.operate('image', whole);
      return;
    }
    M.operate('image', d);
  }
  // What an image's samples stand for where it does not say: the whole of each ink.
  // An image drawn, whatever becomes of it: one that cannot be is left out and said, and
  // what it was made from is let go.
  function picture(about, resources, data, inline) {
    const was = spentSoFar();
    try { image(about, resources, data, inline); } catch (e) { if (!passable(e)) throw e; notes.add('images'); } finally { spentBack(was); }
  }
  function spans(colors, bits) {
    const kind = nameOf(colors.items[colors.start]), n = M.parts(colors), out = [];
    for (let i = 0; i < n; i++) {
      if (kind === 'Indexed') out.push(0, (1 << bits) - 1);
      else if (kind === 'Lab') out.push(...(i ? [-100, 100] : [0, 100]));
      else out.push(0, 1);
    }
    return out;
  }

  // An image written in the page's own drawing, between BI and EI: its dictionary, with
  // short names, and then its bytes, which end where they are all there or where their
  // filter finds their end.
  function inlineImage(text, resources) {
    const about = new Dict();
    for (let key; (key = text.token()) !== ID && key !== END;) {
      if (!(key instanceof Name) || key.exec) continue;
      const value = text.object();
      if (value !== null) about.map.set(key.text, value);
    }
    if (WHITE[text.buffer[text.at]]) text.at++;
    const list = (v) => (v instanceof Arr ? v.list() : v === undefined || v === null ? [] : [v]);
    const filters = list(about.map.has('Filter') ? about.map.get('Filter') : about.map.get('F')).map((one) => FULL[nameOf(one)] || nameOf(one));
    const settings = list(about.map.has('DecodeParms') ? about.map.get('DecodeParms') : about.map.get('DP'));
    const from = new Source(text.buffer, text.at, text.end);
    let data, failed = null;
    try {
      if (!filters.length) {
        const wide = about.map.get('Width') || about.map.get('W'), high = about.map.get('Height') || about.map.get('H'), stencil = (about.map.has('ImageMask') ? about.map.get('ImageMask') : about.map.get('IM')) === true;
        const bits = stencil ? 1 : about.map.get('BitsPerComponent') || about.map.get('BPC'), each = stencil ? 1 : M.parts(spaceOf(about.map.has('ColorSpace') ? about.map.get('ColorSpace') : about.map.get('CS'), resources, 0));
        const need = Math.ceil(wide * each * bits / 8) * high;
        if (!(need >= 0) || from.at + need > from.end) throw new PSError('rangecheck');
        data = from.buffer.subarray(from.at, from.at + need);
        from.at += need;
      } else {
        filters.forEach((name, i) => {
          if (typeof FILTERS[name] !== 'function') throw new PSError('undefined', name + ' filter');
          data = FILTERS[name](i ? new Source(data) : from);
          if (!data.jpeg && settings[i] instanceof Dict) data = predicted(data, settings[i]);
        });
      }
    } catch (e) {
      if (!passable(e)) throw e;
      failed = e;
    }
    // On to the EI that ends it, which stands by itself.
    for (let at = from.at; ; at++) {
      at = text.buffer.indexOf('EI', at);
      if (at < 0 || at >= text.end) { text.at = text.end; break; }
      if ((at === 0 || WHITE[text.buffer[at - 1]]) && (at + 2 >= text.end || WHITE[text.buffer[at + 2]])) { text.at = at + 2; break; }
    }
    if (failed) { notes.add('images'); return; }
    picture(about, resources, data, true);
  }

  // ---- what is hidden ----
  let hiding = 0;
  function shown(v) {
    v = gone(v);
    if (!(v instanceof Dict)) return true;
    if (nameOf(v.map.get('Type')) !== 'OCMD') return !hidden.has(v);
    const of = gone(v.map.get('OCGs')), groups = (of instanceof Arr ? of.list().map(gone) : [of]).filter((one) => one instanceof Dict);
    if (!groups.length) return true;
    const on = groups.filter((one) => !hidden.has(one)).length, rule = nameOf(v.map.get('P'));
    return rule === 'AllOn' ? on === groups.length : rule === 'AnyOff' ? on < groups.length : rule === 'AllOff' ? on === 0 : on > 0;
  }

  // ---- painting ----
  // A path is painted and then, where the page asked, clipped to: so it is kept while it
  // is painted, which uses it up, and clipped to after.
  let clipping = null;
  function paint(fill, stroke) {
    if (fill || stroke) written();
    const g = M.state, path = g.path.slice(), point = g.point, start = g.start;
    const again = () => { const now = M.state; now.path = path.slice(); now.point = point; now.start = start; };
    M.charge(path.length >> 4);
    try {
      if (fill && !hiding) { ink(s.fill); M.operate(fill === 'evenodd' ? 'eofill' : 'fill'); }
      if (stroke && !hiding) { if (fill) again(); ink(s.stroke); M.operate('stroke'); }
    } finally {
      // Whatever became of the painting and the clip, the path is done with.
      try { if (clipping) { again(); M.operate(clipping === 'evenodd' ? 'eoclip' : 'clip'); } } finally { clipping = null; M.operate('newpath'); }
    }
  }

  // A form: a drawing of its own, kept apart to be drawn where it is asked for.
  function form(about, resources, depth) {
    if (depth >= FORMS) return;
    const by = listed(about.map.get('Matrix'), 6), box = listed(about.map.get('BBox'), 4), own = gone(about.map.get('Resources')), group = gone(about.map.get('Group'));
    save();
    const level = states.length;
    try {
      // A form that is a group is painted as a whole with what is set where it is drawn:
      // under that mask, and showing and blending so, all of it together. It begins
      // with nothing of the kind set for itself.
      if (s.look && group instanceof Dict && nameOf(group.map.get('S')) === 'Transparency') {
        const whole = s.look, groups = whole.fill < 1 || whole.blend ? whole.groups.concat({ opacity: whole.fill, blend: whole.blend }) : whole.groups;
        const within = groups.length ? { fill: 1, stroke: 1, blend: null, groups } : null;
        s = Object.assign({}, s, { group: within, set: null, look: within });
      }
      if (by) M.operate('concat', new Arr(by));
      if (box) { M.operate('newpath'); M.operate('moveto', box[0], box[1]); M.operate('lineto', box[2], box[1]); M.operate('lineto', box[2], box[3]); M.operate('lineto', box[0], box[3]); M.operate('closepath'); M.operate('clip'); M.operate('newpath'); }
      play(bytesOf(about), own instanceof Dict ? own : resources, M.state.ctm.slice(), depth + 1, false);
    } finally {
      while (states.length > level) restore();
      restore();
    }
  }

  // ---- masks ----
  // A mask of shades is a drawing of its own, a form, that says how much of what is
  // painted under it shows at each place: by how much of the drawing is there (Alpha), or
  // by how light it is (Luminosity), on a ground of a colour it may name. It lies where
  // the page lay when it was set, and nothing of the page's clips it. Set again in the
  // same place it is the same mask, so that what is painted under it is masked together.
  const masks = new Map();
  function maskOf(about, resources, depth) {
    const group = gone(about.map.get('G')), at = M.state.ctm.slice(), known = masks.get(about) || [];
    if (!isStream(group) || depth >= FORMS) return null;
    for (const one of known) if (one.at.every((v, i) => v === at[i])) return one.mask;
    const mask = maskDrawn(about, group, resources, depth);
    if (known.length < 64) { known.push({ at, mask }); masks.set(about, known); }
    return mask;
  }
  function maskDrawn(about, group, resources, depth) {
    const alpha = nameOf(about.map.get('S')) === 'Alpha', within = gone(group.map.get('Group')), back = listed(about.map.get('BC'), 1), how = gone(about.map.get('TR'));
    // Its shades may be turned by a function before they are used: commonly not at all.
    // A writer that masks by a shape may turn them over, so that everything but the shape
    // shows, and may have it all or nothing: whatever of the shape is there at all taken
    // for the whole of it. Both are drawn for a mask of what is there: over, as its
    // shapes in black on white, where how light that is is how much is not there; all or
    // nothing, as its shapes whole. Any other turning is not read.
    let turned = false, solid = false;
    if (how instanceof Dict) {
      let fn, low, mid, top;
      try { fn = functionOf(how, 0); [low, mid, top] = [0, 0.5, 1].map((x) => M.valued(fn, [x])[0]); } catch (e) { if (!passable(e)) throw e; notes.add('masks'); return null; }
      turned = low > 0.9 && top < 0.1;
      solid = turned ? mid < 0.1 : mid > 0.9;
      if (!(turned || (low < 0.1 && top > 0.9)) || (!solid && Math.abs(mid - 0.5) > 0.1) || ((turned || solid) && !alpha)) { notes.add('masks'); return null; }
    }
    written();
    const before = told, hid = hiding;
    let shapes = null, ground = null;
    save();
    const level = states.length;
    try {
      hiding = 0;
      s = Object.assign({}, s, { look: null, set: null, group: null });
      M.state.clip = [];
      // The ground of a mask of lightness, where it is not black, which leaves no mark.
      if (!alpha && back && back.some((v) => v > 0)) {
        const colors = within instanceof Dict && within.map.get('CS') !== undefined ? spaceOf(within.map.get('CS'), resources, 0) : back.length === 4 ? CMYK : back.length === 3 ? RGB : GRAY, g = M.state;
        if (back.length >= M.parts(colors)) { g.space = colors; g.color = back.slice(0, M.parts(colors)); g.pattern = null; const ink = M.inked(); if (typeof ink === 'string' && ink !== '#000000') ground = ink; }
      }
      shapes = sheet.apart(() => { form(group, resources, depth); written(); });
    } finally {
      while (states.length > level) restore();
      restore();
      hiding = hid;
    }
    // A mask with something in it that could not be drawn is no mask: what is under it
    // then shows whole, which is nearer the page than its not showing at all.
    if (told > before) return null;
    return turned ? { shapes, alpha: false, ground: '#ffffff', black: true, solid } : { shapes, alpha, ground, black: false, solid };
  }

  // How a PDF names the ways a colour is laid on what is under it, as SVG names them.
  const BLENDS = Object.assign(Object.create(null), { Multiply: 'multiply', Screen: 'screen', Overlay: 'overlay', Darken: 'darken', Lighten: 'lighten', ColorDodge: 'color-dodge', ColorBurn: 'color-burn', HardLight: 'hard-light', SoftLight: 'soft-light', Difference: 'difference', Exclusion: 'exclusion', Hue: 'hue', Saturation: 'saturation', Color: 'color', Luminosity: 'luminosity' });
  // What is set from a dictionary of the page's, all at once.
  function setFrom(about, resources, depth) {
    const was = s.set || PLAIN, now = { fill: was.fill, stroke: was.stroke, blend: was.blend, mask: was.mask };
    for (const [key, value] of about.map) {
      const v = gone(value);
      if (key === 'ca' && typeof v === 'number') now.fill = Math.max(0, Math.min(1, v));
      else if (key === 'CA' && typeof v === 'number') now.stroke = Math.max(0, Math.min(1, v));
      else if (key === 'BM') { const name = nameOf(v instanceof Arr ? gone(v.items[v.start]) : v); now.blend = BLENDS[name] || null; }
      else if (key === 'SMask') now.mask = v instanceof Dict ? maskOf(v, resources, depth) : null;
    }
    if (now.fill !== was.fill || now.stroke !== was.stroke || now.blend !== was.blend || now.mask !== was.mask) { const set = now.fill === 1 && now.stroke === 1 && !now.blend && !now.mask ? null : now; s = Object.assign({}, s, { set, look: lookOf(set, s.group) }); }
    for (const [key, value] of about.map) {
      const v = gone(value);
      if (key === 'LW' && typeof v === 'number') M.operate('setlinewidth', v);
      else if (key === 'LC' && typeof v === 'number') M.operate('setlinecap', v);
      else if (key === 'LJ' && typeof v === 'number') M.operate('setlinejoin', v);
      else if (key === 'ML' && typeof v === 'number') M.operate('setmiterlimit', v);
      else if (key === 'D' && v instanceof Arr) { const dash = listed(v.items[v.start], 0), phase = gone(v.items[v.start + 1]); if (dash && typeof phase === 'number') M.operate('setdash', new Arr(dash), phase); }
      else if (key === 'Font' && v instanceof Arr) { const found = gone(v.items[v.start]), size = gone(v.items[v.start + 1]); if (found instanceof Dict && typeof size === 'number') s = Object.assign({}, s, { text: Object.assign({}, s.text, { font: found, size }) }); }
    }
  }

  // Sets a colour: its numbers, and for a pattern the pattern's name after them.
  function colored(which, operands, resources, ground, depth, fixed) {
    if (fixed) return;
    const now = s[which], kind = nameOf(now.space.items[now.space.start]);
    if (kind === 'Pattern') {
      const name = operands[operands.length - 1], tint = operands.slice(0, -1);
      if (!(name instanceof Name) || tint.some((v) => typeof v !== 'number')) throw new PSError('typecheck');
      const found = named(resources, 'Pattern', name);
      if (found === null) throw new PSError('undefined', name.text + ' pattern');
      s = Object.assign({}, s, { [which]: { space: now.space, color: tint.length === M.parts(now.space) ? tint : M.begun(now.space), pattern: patternOf(found, resources, ground, depth) } });
      return;
    }
    s = Object.assign({}, s, { [which]: { space: now.space, color: numbers(operands, M.parts(now.space)), pattern: null } });
  }

  // Runs a drawing. `ground` is where the page, or the form, it is of lies; `fixed` is
  // whether its colours are another's to say, as an uncoloured tile's are.
  function play(bytes, resources, ground, depth, fixed) {
    const text = new Text(bytes, 0, bytes.length, false), operands = [], marks = [], level = states.length;
    const flat = (which, colors, n) => { if (!fixed) s = Object.assign({}, s, { [which]: { space: colors, color: numbers(operands, n), pattern: null } }); };
    const spaced = (which) => { if (fixed) return; const colors = spaceOf(operands[operands.length - 1], resources, 0); s = Object.assign({}, s, { [which]: { space: colors, color: M.begun(colors), pattern: null } }); };
    // Text: where the next letter goes, and where the line it is on began, each as a matrix.
    let at = IDENTITY.slice(), line = IDENTITY.slice();
    const veil = [];
    const set = (how) => { s = Object.assign({}, s, { text: Object.assign({}, s.text, how) }); };
    const moved = (x, y) => { line = times([1, 0, 0, 1, x, y], line); at = line.slice(); };
    const typed = (string) => { if (string instanceof Str) at = show(string, at, resources, depth, veil); };
    const mark = (hides) => { marks.push(hides); if (hides) hiding++; };
    const operators = {
      q: save,
      Q: () => { if (states.length > level) restore(); },
      cm: () => M.operate('concat', new Arr(numbers(operands, 6))),
      w: () => M.operate('setlinewidth', ...numbers(operands, 1)),
      J: () => M.operate('setlinecap', ...numbers(operands, 1)),
      j: () => M.operate('setlinejoin', ...numbers(operands, 1)),
      M: () => M.operate('setmiterlimit', ...numbers(operands, 1)),
      d: () => { const [dash, phase] = operands.slice(-2); if (!(dash instanceof Arr) || typeof phase !== 'number') throw new PSError('typecheck'); M.operate('setdash', dash, phase); },
      gs: () => { const about = named(resources, 'ExtGState', operands[operands.length - 1]); if (about instanceof Dict) setFrom(about, resources, depth); },
      m: () => M.operate('moveto', ...numbers(operands, 2)),
      l: () => M.operate('lineto', ...numbers(operands, 2)),
      c: () => M.operate('curveto', ...numbers(operands, 6)),
      v: () => { const [b, c, x, y] = numbers(operands, 4); M.operate('currentpoint'); const y0 = M.take(), x0 = M.take(); M.operate('curveto', x0, y0, b, c, x, y); },
      y: () => { const [a, b, x, y] = numbers(operands, 4); M.operate('curveto', a, b, x, y, x, y); },
      h: () => M.operate('closepath'),
      re: () => { const [x, y, w, h] = numbers(operands, 4); M.operate('moveto', x, y); M.operate('lineto', x + w, y); M.operate('lineto', x + w, y + h); M.operate('lineto', x, y + h); M.operate('closepath'); },
      S: () => paint(null, true),
      s: () => { M.operate('closepath'); paint(null, true); },
      f: () => paint('nonzero', false),
      F: () => paint('nonzero', false),
      'f*': () => paint('evenodd', false),
      B: () => paint('nonzero', true),
      'B*': () => paint('evenodd', true),
      b: () => { M.operate('closepath'); paint('nonzero', true); },
      'b*': () => { M.operate('closepath'); paint('evenodd', true); },
      n: () => paint(null, false),
      W: () => { clipping = 'nonzero'; },
      'W*': () => { clipping = 'evenodd'; },
      g: () => flat('fill', GRAY, 1),
      G: () => flat('stroke', GRAY, 1),
      rg: () => flat('fill', RGB, 3),
      RG: () => flat('stroke', RGB, 3),
      k: () => flat('fill', CMYK, 4),
      K: () => flat('stroke', CMYK, 4),
      cs: () => spaced('fill'),
      CS: () => spaced('stroke'),
      sc: () => colored('fill', operands, resources, ground, depth, fixed),
      scn: () => colored('fill', operands, resources, ground, depth, fixed),
      SC: () => colored('stroke', operands, resources, ground, depth, fixed),
      SCN: () => colored('stroke', operands, resources, ground, depth, fixed),
      // A shading that cannot be drawn is left out and said, as one of a kind not drawn is.
      sh: () => { const found = named(resources, 'Shading', operands[operands.length - 1]); if (found !== null && !hiding) { written(); M.state.look = s.look; try { M.operate('shfill', shadingOf(found, resources)); } catch (e) { if (!passable(e)) throw e; notes.add('gradients'); } } },
      Do: () => {
        const found = named(resources, 'XObject', operands[operands.length - 1]);
        if (!isStream(found) || !shown(found.map.get('OC'))) return;
        const kind = nameOf(found.map.get('Subtype'));
        if (kind === 'Form') form(found, resources, depth);
        else if (kind === 'Image' && !hiding) { let data; try { data = bytesOf(found); } catch (e) { if (!passable(e)) throw e; notes.add('images'); return; } picture(found, resources, data, false); }
      },
      BMC: () => mark(false),
      BDC: () => { const [tag, about] = operands.slice(-2); mark(nameOf(tag) === 'OC' && !shown(about instanceof Name ? named(resources, 'Properties', about) : about)); },
      EMC: () => { if (marks.length && marks.pop()) hiding--; },
      BT: () => { at = IDENTITY.slice(); line = IDENTITY.slice(); },
      // Text that was to be clipped to is, all of it together, as its object ends.
      ET: () => { if (!veil.length) return; const g = M.state; g.path = veil.splice(0); g.point = g.start = [g.path[0][1], g.path[0][2]]; try { M.operate('clip'); } finally { M.operate('newpath'); } },
      Tc: () => set({ letter: numbers(operands, 1)[0] }),
      Tw: () => set({ word: numbers(operands, 1)[0] }),
      Tz: () => set({ wide: numbers(operands, 1)[0] / 100 }),
      TL: () => set({ leading: numbers(operands, 1)[0] }),
      Ts: () => set({ rise: numbers(operands, 1)[0] }),
      Tr: () => set({ mode: numbers(operands, 1)[0] }),
      Tf: () => { const [name, size] = operands.slice(-2), found = named(resources, 'Font', name); if (typeof size !== 'number') throw new PSError('typecheck'); set({ font: found instanceof Dict ? found : null, size }); },
      Td: () => moved(...numbers(operands, 2)),
      TD: () => { const [x, y] = numbers(operands, 2); set({ leading: -y }); moved(x, y); },
      Tm: () => { line = numbers(operands, 6); at = line.slice(); },
      'T*': () => moved(0, -s.text.leading),
      Tj: () => typed(operands[operands.length - 1]),
      TJ: () => { const list = operands[operands.length - 1]; if (!(list instanceof Arr)) throw new PSError('typecheck'); for (const one of list.list()) { if (typeof one === 'number') at = times([1, 0, 0, 1, -one / 1000 * s.text.size * s.text.wide, 0], at); else typed(one); } },
      "'": () => { moved(0, -s.text.leading); typed(operands[operands.length - 1]); },
      '"': () => { const [word, letter] = numbers(operands.slice(0, -1), 2); set({ word, letter }); moved(0, -s.text.leading); typed(operands[operands.length - 1]); },
      // A letter that is a drawing of the file's own says how wide it is, and whether its
      // colour is its own or the text's.
      d0: () => {},
      d1: () => { fixed = true; s = Object.assign({}, s, { stroke: s.fill }); },
    };
    try {
      for (;;) {
        // A drawing cut short, or written past reading, ends where it can be read to.
        let token;
        try { token = text.token(); } catch (e) { if (!passable(e)) throw e; break; }
        if (token === END) break;
        if (!(token instanceof Name) || !token.exec || token === OPEN || token === BEGIN || WORDS.has(token.text)) {
          // An operand, kept up to as many as any operator takes. One that is written
          // wrongly is passed over, as an operator that fails is.
          try { const operand = text.object(token); if (operands.length < 64) operands.push(operand); } catch (e) { if (!passable(e)) throw e; }
          continue;
        }
        if (token === BI) { operands.length = 0; try { inlineImage(text, resources); } catch (e) { if (!passable(e)) throw e; } continue; }
        const run = Object.prototype.hasOwnProperty.call(operators, token.text) ? operators[token.text] : null;
        if (run) { try { run(); } catch (e) { if (!passable(e)) throw e; } }
        operands.length = 0;
      }
    } finally {
      // What the drawing saved and did not restore, and marked and did not end, ends with it.
      while (states.length > level) restore();
      while (marks.length) if (marks.pop()) hiding--;
      clipping = null;
    }
  }

  return { play, written };
}

const BI = exe('BI'), ID = exe('ID');

// One page as SVG. The part of it that shows is its crop box, turned as the page says it
// is to be looked at, and that is the picture's own frame.
function pageDrawn(file, hidden, page, notes, paper, editable) {
  const { gone } = file;
  const boxOf = (name) => { const v = gone(page.had[name]), list = v instanceof Arr ? v.list().map(gone) : null; return list && list.length === 4 && list.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [Math.min(list[0], list[2]), Math.min(list[1], list[3]), Math.max(list[0], list[2]), Math.max(list[1], list[3])] : null; };
  // A page is from one unit to a million a side, whatever a file says, and one that says
  // no size, or none that can be, is the sheet a printer would have had in it.
  const sound = (box) => (box && box[2] - box[0] >= 1 && box[3] - box[1] >= 1 && box[2] - box[0] <= SIDE && box[3] - box[1] <= SIDE ? box : null);
  const media = sound(boxOf('MediaBox')) || [0, 0, 612, 792], crop = boxOf('CropBox');
  const [x0, y0, x1, y1] = (crop && sound([Math.max(crop[0], media[0]), Math.max(crop[1], media[1]), Math.min(crop[2], media[2]), Math.min(crop[3], media[3])])) || media;
  const wide = x1 - x0, high = y1 - y0;
  const unit = gone(page.about.map.get('UserUnit')), scale = typeof unit === 'number' && unit > 0 && Math.max(wide, high) * unit <= SIDE ? unit : 1;
  const turn = gone(page.had.Rotate), quarter = typeof turn === 'number' && Number.isFinite(turn) ? (Math.round(turn / 90) % 4 + 4) % 4 : 0;
  const laid = [[1, 0, 0, 1, -x0, -y0], [0, -1, 1, 0, -y0, x1], [-1, 0, 0, -1, x1, y1], [0, 1, -1, 0, y1, -x0]][quarter];
  const base = times(laid, [scale, 0, 0, scale, 0, 0]);
  const sheet = writer(quarter % 2 ? [0, 0, high * scale, wide * scale] : [0, 0, wide * scale, high * scale]);
  // A page has no ground of its own: what shows it shows it on white paper, and where that
  // is asked for, white paper is the first thing on it.
  if (paper) sheet.fill(sheet.frame(), '#ffffff', 'nonzero', []);
  const drawing = painter(file, hidden, notes, sheet, base, editable);
  const contents = gone(page.about.map.get('Contents')), parts = (contents instanceof Arr ? contents.list().map(gone) : [contents]).filter(isStream);
  // A page drawn by several streams is drawn by them end to end, as one.
  const pieces = [];
  for (const part of parts) { try { const piece = file.bytesOf(part); spend(piece.length); pieces.push(piece, Buffer.from('\n')); } catch (e) { if (!passable(e)) throw e; } }
  const resources = gone(page.had.Resources);
  drawing.play(pieces.length === 2 ? pieces[0] : Buffer.concat(pieces), resources instanceof Dict ? resources : new Dict(), base, 0, false);
  drawing.written();
  // What is laid over a page and is no part of its drawing (a form's fields, notes, stamps)
  // is not drawn: said, where a page has any that shows. A link shows nothing.
  const over = gone(page.about.map.get('Annots'));
  if (over instanceof Arr && over.list().slice(0, 4096).some((one) => { one = gone(one); return one instanceof Dict && gone(one.map.get('AP')) instanceof Dict && !['Link', 'Popup'].includes(file.nameOf(one.map.get('Subtype'))) && !(gone(one.map.get('F')) & 34); })) notes.add('annotations');
  return sheet.finish();
}

// Takes a PDF file's bytes and gives its pages as SVG, each with the page's number, with
// the names of what the pages had and could not be drawn, and how many of the file's pages
// are not among them: those after time or room ran out, and any that could not be drawn at
// all. Throws a PSError for what is not a PDF, or cannot be opened. `asked` is words for
// how it is to be read: `bare` for pages with no white paper put behind them, `editable`
// for text kept as text where it can be, and not drawn as the outlines of its letters.
function convert(bytes, asked) {
  const paper = !(Array.isArray(asked) && asked.includes('bare')), editable = Array.isArray(asked) && asked.includes('editable');
  began = Date.now(); tolled = looked = 0;
  begin();
  until(began + TIME);
  const file = opened(bytes), pages = pagesOf(file), hidden = hiddenOf(file), notes = new Set(), out = [];
  let size = 0;
  for (let i = 0; i < pages.length && Date.now() - began <= TIME; i++) {
    begin();
    try {
      const svg = pageDrawn(file, hidden, pages[i], notes, paper, editable);
      // A page's length as it will be written: its SVG as JSON has it, in bytes, and its number.
      const written = Buffer.byteLength(JSON.stringify(svg)) + 24;
      if (size + written > ANSWER) break;
      size += written;
      out.push({ page: i + 1, svg });
    } catch (e) {
      // Out of time: the pages so far stand, and the rest are left. A page that fails any
      // other way, foreseen or not, or wants more room than a page may have, is left out
      // by itself.
      if (e instanceof PSError && e.kind === 'timeout') break;
    } finally {
      file.forget();
    }
  }
  if (!out.length) throw new PSError('syntaxerror', pages.length ? 'no page could be read' : 'a file with no pages');
  return { pages: out, notes: Array.from(notes), left: pages.length - out.length, of: pages.length };
}

if (require.main === module) served(convert);

module.exports = { convert };
