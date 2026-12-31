'use strict';
// Figmod injecting proxy.
//
// Figma Desktop is a thin Electron shell that loads its real UI as remote web content from
// figma.com. Figmod sits between that shell and figma.com, MITMs only the figma.com host(s),
// and injects the payload (payload/figmod.css and the scripts beside it) and the plugins
// (plugins/, read by proxy/figmod-plugins.js) into the HTML document, under the nonce
// the page's own Content-Security-Policy names. Everything else is blind-tunnelled untouched. Nothing in the Figma app
// bundle is modified, so there is no re-sign, no re-login, and it survives Figma updates.
//
// The tab strip above those pages is a page of Figma's own that no proxy sees. To theme it as
// well, the proxy launches Figma itself (FIGMOD_FIGMA) and reaches that page over Figma's
// debugging pipe.
//
// Env:
//   FIGMOD_PORT   listen port (default 8899; 0 for any free one)
//   FIGMOD_CERT   TLS cert PEM for the MITM (default proxy/cert/figmod-cert.pem)
//   FIGMOD_KEY    TLS key PEM                (default proxy/cert/figmod-key.pem)
//   FIGMOD_SETTINGS   settings JSON written by the Mac app: {"theme","themeColor","accent","cornerRadius",
//                  "menuTheme","menuColor","toolbar",
//                  "toolbarWithoutMenus","toolbarWithoutModes","toolbarPosition","toolbarDocked","toolbarSpansEdge",
//                  "toolbarRespectsRulers","showToolbarMessage","toolbarMessage","toolbarMessagePosition",
//                  "hideToolbar","shortcuts","keyboardLayout","textSize","boldText","cursorSize","cursorFill",
//                  "cursorOutline","systemCursors","overrideSelectionColor","selectionColor","hideSelection",
//                  "overrideGuideColor","guideColor","hideAI","withoutAI","plugins","reloads"} (default: none)
//   FIGMOD_PAYLOAD   directory of the payload files (default payload/)
//   FIGMOD_PLUGINS   directory of the plugins, a folder each (default plugins/)
//   FIGMOD_FIGMA  Figma's executable: launched through the proxy once it listens, with this
//                  script's arguments, and the proxy exits when it does (default: not launched)
//   FIGMOD_APP    "1" where the Mac app runs this: it is asked where exports are saved, a
//                 line of JSON on standard output each time, and answers on standard input
//   FIGMOD_LAUNCHER   a program to start Figma through, given Figma's executable and its
//                  arguments as its own, which becomes Figma: the same process, with the pipe.
//                  The Mac app's makes Figma answer to macOS for itself (default: none)
//
// The payload and the plugins are read fresh on every request, so editing either and reloading
// Figma applies changes without restarting the proxy. So are the settings, which the page also
// polls, and is told of as they change.

const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const plugins = require('./figmod-plugins');

const ROOT = path.resolve(__dirname, '..');
const PAYLOAD_DIR = process.env.FIGMOD_PAYLOAD || path.join(ROOT, 'payload');
const PLUGINS_DIR = process.env.FIGMOD_PLUGINS || path.join(ROOT, 'plugins');
const PORT = parseInt(process.env.FIGMOD_PORT || '8899', 10);
const CERT = process.env.FIGMOD_CERT || path.join(__dirname, 'cert', 'figmod-cert.pem');
const KEY = process.env.FIGMOD_KEY || path.join(__dirname, 'cert', 'figmod-key.pem');
const SETTINGS = process.env.FIGMOD_SETTINGS;
const FIGMA = process.env.FIGMOD_FIGMA;
const LAUNCHER = process.env.FIGMOD_LAUNCHER;
const APP = process.env.FIGMOD_APP === '1';
const THEMES = new Set(['default', 'darker', 'oled', 'custom']);
const CORNER_RADII = new Set(['sharp', 'default', 'rounded']);
// The colours the menus can be given by name. Any other is "custom", the user's own, and
// "match" is none: the theme's.
const MENU_COLORS = new Map([['oled', '#000000'], ['white', '#ffffff']]);
// The name of something the editor's toolbar can show. The payload knows which there are
// (Figma's own items, payload/figmod-tools.js and its dividers and spaces) and passes over a
// name it does not, so only its form is asked of it here.
const TOOLBAR_ITEM = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TOOLBAR_LENGTH = 64;
// The items that are groups: a tool, with a menu of others beside it.
const TOOLBAR_GROUPS = ['move', 'frame', 'shape', 'pen', 'text', 'code', 'comment'];
// The modes of the mode switcher.
const TOOLBAR_MODES = ['draw', 'design', 'motion', 'dev'];
// Where the toolbar is: at the foot, as Figma has it, at the top, or down a side of the canvas.
const TOOLBAR_POSITIONS = new Set(['bottom', 'top', 'left', 'right']);
// Figma's own arrangement.
const TOOLBAR_STOCK = [...TOOLBAR_GROUPS, 'actions', 'modes'];
const TOOLBAR_MESSAGE_LENGTH = 80;
// A shortcut as Figma writes one: its modifiers and a key, "Alt+Shift+9". The key is a character
// or one of Figma's names for a key ("Enter", "Page Up", "Num 4").
const SHORTCUT = /^(?:(?:Meta|Control|Alt|Shift)\+){0,4}(?:[^\s+]{1,12}|\+|Num [0-9+-]|Page (?:Up|Down))$/;
const SHORTCUTS_LENGTH = 256;
// Figma's keyboard layouts, by its own names for them.
const KEYBOARD_LAYOUTS = new Set(['US_QWERTY', 'DVORAK', 'GERMAN', 'FRENCH_AZERTY', 'HIRAGANA_KANA', 'UK_MAC', 'UK_PC', 'SWEDISH',
  'FINNISH', 'DANISH', 'NORWEGIAN', 'ITALIAN', 'SPANISH', 'SPANISH_LATAM', 'CHINESE', 'PORTUGUESE', 'KOREAN']);
// The sizes Figma's text can be given, in px. Its own is 11, and past 16 its rows cut text short.
const TEXT_SIZES = new Set([12, 13, 14, 15, 16]);
// The sizes the canvas's cursors can be given, as so many times their own. At 4 a pixel of
// their pictures is a pixel of a 2x display, and Chromium shows no cursor larger.
const CURSOR_SIZES = new Set([1.5, 2, 2.5, 3, 3.5, 4]);

// The AI features that can be hidden, each wherever Figma offers it.
const AI_FEATURES = ['agents', 'canvas-agents', 'suggestions', 'image-tools', 'text-tools', 'rename-layers', 'add-interactions',
  'visual-search', 'make', 'mcp', 'balance', 'home-prompt'];

// Which hosts to intercept. Everything else is tunnelled blind.
const TARGETS = new Set(['www.figma.com', 'figma.com']);

const cert = fs.readFileSync(CERT);
const key = fs.readFileSync(KEY);
const log = (...a) => console.log('[figmod]', ...a);

// Figma goes when this process does, so nothing a single connection throws may end it.
process.on('uncaughtException', (e) => log('error:', e && e.message));

// A missing, unreadable or invalid file or field is the default: stock Figma. The custom theme
// is its colour, and without one is the default too. Its menus are the theme's unless they are
// asked to be black, white or a colour of their own. The toolbar is the items it shows, in
// order, with the groups among them that are to do without their menus and the modes its
// switcher is to do without, and its message is one line of text, there only while it is asked
// for. Hidden, it is a toolbar with no item. The shortcuts are the changed ones alone, each an
// action of Figma's with the shortcut it is to have or null for none, and the keyboard layout
// is Figma's own when it is not named. So is
// the size of its text, and its weight unless it is asked to be bold. The cursors over the canvas
// are Figma's unless they are given a size, a fill or an outline, or the system's own are asked
// for in place of those it has. A selection on the canvas is the accent's colour unless it is asked
// to have one of its own, and is drawn unless it is asked not to be. So are the rulers' guides
// Figma's red unless they are asked to have a colour. Figma's AI features are
// shown but for those named, or all of them where all are asked to be hidden, and the names are
// kept while they are. A plugin is off unless it is turned on, and each of its options is as
// its manifest has it unless it is given one of the values the manifest allows; a plugin the
// plugins folder does not have is not there. The reloads are a count of the times Figma's pages were asked to load
// again, which each page with an engine does when it sees the count move.
function readStored() {
  let s = null;
  try { s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch (e) {}
  return s || {};
}

function readSettings() {
  const s = readStored();
  const color = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
  const themeColor = color(s.themeColor);
  const withoutMenus = Array.isArray(s.toolbarWithoutMenus) ? TOOLBAR_GROUPS.filter((id) => s.toolbarWithoutMenus.includes(id)) : [];
  const withoutModes = Array.isArray(s.toolbarWithoutModes) ? TOOLBAR_MODES.filter((id) => s.toolbarWithoutModes.includes(id)) : [];
  // A group without its menu has a place in the arrangement, so there is one to have it in.
  const toolbar = Array.isArray(s.toolbar) && s.toolbar.length <= TOOLBAR_LENGTH &&
    s.toolbar.every((id, i) => typeof id === 'string' && TOOLBAR_ITEM.test(id) && s.toolbar.indexOf(id) === i)
    ? s.toolbar : withoutMenus.length ? TOOLBAR_STOCK : null;
  const shortcuts = {};
  if (s.shortcuts && typeof s.shortcuts === 'object' && !Array.isArray(s.shortcuts)) {
    for (const action of Object.keys(s.shortcuts).slice(0, SHORTCUTS_LENGTH)) {
      const shortcut = s.shortcuts[action];
      if (TOOLBAR_ITEM.test(action) && (shortcut === null || (typeof shortcut === 'string' && SHORTCUT.test(shortcut)))) shortcuts[action] = shortcut;
    }
  }
  const message = s.showToolbarMessage === true && typeof s.toolbarMessage === 'string'
    ? s.toolbarMessage.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, TOOLBAR_MESSAGE_LENGTH) : '';
  return {
    theme: THEMES.has(s.theme) && (s.theme !== 'custom' || themeColor) ? s.theme : 'default',
    themeColor,
    accent: color(s.accent),
    cornerRadius: CORNER_RADII.has(s.cornerRadius) ? s.cornerRadius : 'default',
    menuColor: s.menuTheme === 'custom' ? color(s.menuColor) : MENU_COLORS.get(s.menuTheme) || null,
    // Hidden, the toolbar shows none of its items, which is no toolbar to the page. What it
    // would show is kept in the file.
    toolbar: s.hideToolbar === true ? [] : toolbar,
    toolbarWithoutMenus: withoutMenus,
    toolbarWithoutModes: withoutModes,
    toolbarPosition: TOOLBAR_POSITIONS.has(s.toolbarPosition) ? s.toolbarPosition : 'bottom',
    toolbarDocked: s.toolbarDocked === true,
    // Docked, the toolbar spans its edge, and anywhere it keeps clear of the rulers, unless
    // told not to.
    toolbarSpansEdge: s.toolbarSpansEdge !== false,
    toolbarRespectsRulers: s.toolbarRespectsRulers !== false,
    toolbarMessagePosition: TOOLBAR_POSITIONS.has(s.toolbarMessagePosition) ? s.toolbarMessagePosition : null,
    toolbarMessage: message || null,
    shortcuts,
    keyboardLayout: KEYBOARD_LAYOUTS.has(s.keyboardLayout) ? s.keyboardLayout : null,
    textSize: TEXT_SIZES.has(s.textSize) ? s.textSize : null,
    boldText: s.boldText === true,
    cursorSize: CURSOR_SIZES.has(s.cursorSize) ? s.cursorSize : null,
    cursorFill: color(s.cursorFill),
    cursorOutline: color(s.cursorOutline),
    systemCursors: s.systemCursors === true,
    // The colour is kept while it is not asked for, as the toolbar's message is.
    selectionColor: s.overrideSelectionColor === true ? color(s.selectionColor) : null,
    hideSelection: s.hideSelection === true,
    guideColor: s.overrideGuideColor === true ? color(s.guideColor) : null,
    withoutAI: s.hideAI === true ? AI_FEATURES : Array.isArray(s.withoutAI) ? AI_FEATURES.filter((id) => s.withoutAI.includes(id)) : [],
    plugins: plugins.settings(PLUGINS_DIR, s.plugins, APP),
    reloads: Number.isSafeInteger(s.reloads) && s.reloads > 0 ? s.reloads : 0,
  };
}

function readPayload(name) {
  try { return fs.readFileSync(path.join(PAYLOAD_DIR, name), 'utf8'); } catch (e) { return ''; }
}

// The page's policy lets a script run only under the nonce it names, so ours carry that one.
// Every plugin's stylesheet goes in, on or off: its rules hang on an attribute the settings
// put on <html>. So does every plugin's script. Each is in an element of its own, where what
// is wrong with one stops that one alone, and a script is there as a function handed to
// payload/figmod.js, which calls it only once the plugin is turned on. In a frame there is nothing to hand it to.
function buildInjection(csp) {
  const nonce = /'nonce-([^']+)'/.exec(csp || '');
  const nonced = nonce ? ' nonce="' + nonce[1] + '"' : '';
  const found = plugins.usable(PLUGINS_DIR, APP);
  const styles = found.map((plugin) => [plugin.id, plugins.read(PLUGINS_DIR, plugin, 'css')]).filter((style) => style[1])
    .map((style) => '<style id="figmod-plugin-' + style[0] + '">\n' + style[1] + '\n</style>\n').join('');
  const scripts = found.map((plugin) => [plugin.id, plugins.read(PLUGINS_DIR, plugin, 'js')]).filter((script) => script[1])
    .map((script) => '<script' + nonced + '>\nwindow.__figmodPlugin && window.__figmodPlugin(' + JSON.stringify(script[0]) +
      ', function (figmod) {\n' + script[1] + '\n});\n</script>\n').join('');
  // The message is the user's own text, and "</script>" in it must not end the script it is in.
  const cfg = 'window.__FIGMOD__=' +
    JSON.stringify({ port: proxy.address().port, exports: exportFormats, settings: readSettings() }).replace(/</g, '\\u003c') + ';';
  return (
    '\n<style id="figmod-style">\n' + readPayload('figmod.css') + '\n</style>\n' +
    styles +
    '<script id="figmod-js"' + nonced + '>\n' +
    cfg + '\n' + readPayload('figmod-apply.js') + '\n' + readPayload('figmod-tools.js') + '\n' + readPayload('figmod-cursors.js') + '\n' + readPayload('figmod.js') + '\n</script>\n' +
    scripts
  );
}

// ---- what the pages say of their tabs ----
// A plugin's script can say something of its page's tab (plugins.note), which the tab strip
// is to show. A page says it with the settings it asks for each second, under an id of its
// own, so that a page that has gone is one not heard from. Kept by page: what file it has
// open, by the key in its address, and what each plugin said.
const PAGE = /^[a-z0-9]{6,24}$/;
const PAGES_LENGTH = 64;
const NOTES_LENGTH = 4096;
// A file's key, as Figma's addresses have it after the kind of file.
const FILE_KEY = /^\/[a-z]+\/([0-9A-Za-z]{22,128})(?:\/|$)/;
// How long a page is believed after it was last heard from, in ms. A page whose tab is not
// the one showing is hidden, and Chromium slows a hidden page's timers: within a few minutes
// it asks once a minute, not once a second (measured: gaps of 60 s). So it is believed for
// two and a half of those. At 5 s, which this was, what a plugin showed on a tab went from
// every tab but the open one. A page that stops saying anything says so once and is
// forgotten then; one that has gone is kept this long, with no tab left to be marked by it.
const PAGE_LIFE = 150000;
// How long an answer from Figma's pipe is waited for, in ms.
const ANSWER_WAIT = 1000;
const pages = new Map();

// Takes what a page said with its request. Only a plugin that is on is heard, and a page
// that says nothing any more is forgotten.
function hearPage(query, enabled) {
  const page = query.get('page'), key = FILE_KEY.exec(query.get('path') || ''), said = query.get('tabs');
  if (!page || !PAGE.test(page)) return;
  let notes = null;
  if (key && said && said.length <= NOTES_LENGTH) {
    try { notes = JSON.parse(said); } catch (e) {}
  }
  const checked = {};
  if (notes && typeof notes === 'object' && !Array.isArray(notes)) {
    enabled.filter((id) => Object.prototype.hasOwnProperty.call(notes, id)).forEach((id) => {
      const note = plugins.note(notes[id]);
      if (note) checked[id] = note;
    });
  }
  if (!Object.keys(checked).length) { pages.delete(page); return; }
  const now = Date.now();
  pages.forEach((other, id) => { if (now - other.heard > PAGE_LIFE) pages.delete(id); });
  if (!pages.has(page) && pages.size >= PAGES_LENGTH) return;
  pages.set(page, { key: key[1], notes: checked, heard: now });
}

// What the tab strip is to show: for each open file that a page spoke for, what each plugin
// that is still on said of it.
function tabNotes() {
  const settings = plugins.settings(PLUGINS_DIR, readStored().plugins, APP), now = Date.now(), notes = {};
  pages.forEach((page, id) => {
    if (now - page.heard > PAGE_LIFE) { pages.delete(id); return; }
    Object.keys(page.notes).filter((plugin) => settings[plugin] && settings[plugin].enabled).forEach((plugin) => {
      notes[page.key] = Object.assign(notes[page.key] || {}, { [plugin]: page.notes[plugin] });
    });
  });
  return notes;
}

// ---- exports in formats Figma has none of ----
// Figma exports PNG, JPG, SVG and PDF, and its app saves a file of no other kind. A page can
// hand over what Figma exported, each file with the format it is wanted in, and they are
// saved by the Mac app's own panel: WebP as the page made it, which nothing on a Mac
// writes, and the rest turned from Figma's PNG by the system's sips. Only where the app
// runs this, since it is the app that asks where to save.
//
// A format is offered where sips says it writes it. HEIF is the HEIC picture by its other
// name: the system writes no other. A file in one of Figma's own formats is taken too, as
// it is, so that an export of both kinds is saved in one place, asked for once. So is a
// text a plugin made of what the page shows, Markdown or CSV, which goes the same way.
const SIPS = '/usr/bin/sips';
const EXPORT_AS = { webp: null, avif: 'avif', tiff: 'tiff', bmp: 'bmp', heic: 'heic', heif: 'heic' };
const EXPORT_KEPT = ['png', 'jpg', 'svg', 'pdf', 'md', 'csv'];
// The most a batch holds, and how long one waits to be saved.
const EXPORT_BYTES = 1 << 30;
const EXPORT_WAIT = 5 * 60 * 1000;
const EXPORT_BATCH = /^[a-z0-9]{8,32}$/;
let exportFormats = [];
const exportBatches = new Map();
const exportAsked = new Map();
let exportAsks = 0;
// What the app says, a line of JSON each time: where an export goes, and which tab to show.
const appLines = APP || FIGMA ? readline.createInterface({ input: process.stdin }) : null;

if (APP) {
  appLines.on('line', exportAnswered);
  execFile(SIPS, ['--formats'], (error, out) => {
    const writes = new Set();
    String(error ? '' : out).split('\n').forEach((line) => {
      const read = /^\S+\s+(\S+)\s+Writable\s*$/.exec(line.trim());
      if (read) writes.add(read[1]);
    });
    exportFormats = Object.keys(EXPORT_AS).filter((format) => !EXPORT_AS[format] || writes.has(EXPORT_AS[format]));
  });
}

// A file's name as the page gave it, where it is one to save under: parts with "/" between
// them, which are folders, none of them a way out of the folder chosen, ending in the
// format's own extension.
function exportName(name, format) {
  if (typeof name !== 'string' || name.length > 1024 || /[\u0000-\u001f\u007f:\\]/.test(name)) return null;
  const parts = name.split('/');
  if (!parts.every((part) => part && part.length <= 255 && part !== '.' && part !== '..' && part.trim() === part)) return null;
  return name.toLowerCase().endsWith('.' + format) ? parts : null;
}

// A file of a batch in the format wanted: as it came, or turned by sips in the folder given.
function exportConverted(file, folder, index) {
  const kind = EXPORT_AS[file.format];
  if (!kind) return Promise.resolve(file.bytes);
  const from = path.join(folder, index + '.png'), to = path.join(folder, index + '.' + kind);
  // sips fails at an AVIF of the best quality, and writes one of 99.
  const options = kind === 'tiff' ? ['-s', 'formatOptions', 'lzw']
    : kind === 'bmp' ? [] : ['-s', 'formatOptions', String(Math.min(file.quality, kind === 'avif' ? 99 : 100))];
  fs.writeFileSync(from, file.bytes);
  return new Promise((resolve, reject) => {
    execFile(SIPS, ['-s', 'format', kind].concat(options, [from, '--out', to]), (error) => {
      if (error) return reject(error);
      fs.readFile(to, (failed, bytes) => (failed ? reject(failed) : resolve(bytes)));
    });
  });
}

// Asks the app where to save files of these names, and answers with the place: a file's
// path for one file in no folder, a folder's for anything else, or null where the user
// turned it down.
function exportPlace(names) {
  return new Promise((resolve) => {
    const id = ++exportAsks;
    exportAsked.set(id, resolve);
    process.stdout.write(JSON.stringify({ save: { id, names } }) + '\n');
  });
}

// What a line from the app says of a place asked for, taken up where it is one.
function exportAnswered(line) {
  let said = null;
  try { said = JSON.parse(line); } catch (e) {}
  const resolve = said && typeof said === 'object' ? exportAsked.get(said.saved) : null;
  if (!resolve) return;
  exportAsked.delete(said.saved);
  resolve(typeof said.path === 'string' && path.isAbsolute(said.path) ? said.path : null);
}

// Converts a batch, asks where it goes and writes it there. How many files were saved.
async function exportSave(files) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'figmod-export-'));
  try {
    const made = [];
    for (let i = 0; i < files.length; i++) made.push(await exportConverted(files[i], folder, i));
    const alone = files.length === 1 && files[0].parts.length === 1;
    const place = await exportPlace(files.map((file) => file.parts.join('/')));
    if (!place) return 0;
    files.forEach((file, i) => {
      const to = alone ? place : path.join(place, ...file.parts);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, made[i]);
    });
    return files.length;
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

// A file for a batch, or the word to save one. True where the request was one of these.
function handleExport(req, res, cors, pathname, searchParams) {
  const id = searchParams.get('batch');
  if (req.method !== 'POST' || !EXPORT_BATCH.test(id || '')) return false;
  const answer = (status, body) => { res.writeHead(status, Object.assign({ 'content-type': 'application/json' }, cors)); res.end(JSON.stringify(body)); };
  if (pathname === '/__figmod/export') {
    const format = searchParams.get('format'), quality = parseInt(searchParams.get('quality'), 10);
    const parts = exportFormats.includes(format) || EXPORT_KEPT.includes(format) ? exportName(searchParams.get('name'), format) : null;
    const batch = exportBatches.get(id) || { files: [], bytes: 0 };
    if (!parts || !(quality >= 1 && quality <= 100)) { req.resume(); answer(400, { error: 'not an export' }); return true; }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => { size += chunk.length; if (batch.bytes + size <= EXPORT_BYTES) chunks.push(chunk); });
    req.on('end', () => {
      if (batch.bytes + size > EXPORT_BYTES || !size) return answer(413, { error: 'too large' });
      if (!exportBatches.has(id)) {
        exportBatches.set(id, batch);
        setTimeout(() => exportBatches.delete(id), EXPORT_WAIT).unref();
      }
      batch.bytes += size;
      batch.files.push({ parts, format, quality, bytes: Buffer.concat(chunks) });
      answer(200, { held: batch.files.length });
    });
    return true;
  }
  if (pathname === '/__figmod/export/save') {
    const batch = exportBatches.get(id);
    exportBatches.delete(id);
    req.resume();
    if (!batch) { answer(404, { error: 'no such batch' }); return true; }
    exportSave(batch.files).then((saved) => answer(200, { saved }), (e) => { log('export failed:', e && e.message); answer(500, { error: 'could not be saved' }); });
    return true;
  }
  return false;
}

// ---- EPS and PDF files, read for a page ----
// Figma reads no EPS and no PDF, and a plugin has a page hand one here to be given back as
// SVG, which Figma does read (payload/figmod.js, "import"). An EPS is a program, and reading
// it is running it: proxy/figmod-eps.js does that, as a process of its own, so that whatever
// a file's program does in there, to its time or its memory or the process itself, this
// process and Figma go on as they were. It is ended at a limit of time, and its answer held
// to a length. A PDF's pages are drawn by the same machine (proxy/figmod-pdf.js), and it is
// read the same way.
//
// The answer is the reader's own JSON, an SVG, or one a page, with what was left out or
// what was wrong, and it goes to the page as the bytes it came in. It is not taken apart
// here: an SVG can be long, and this process is not to hold one several times over, or stand
// still over it, for a file somebody dropped on a canvas.
const READERS = { '/__figmod/eps': 'figmod-eps.js', '/__figmod/pdf': 'figmod-pdf.js' };
// What a page may ask of a reading, each a word the reader is handed: nothing else of a
// request's address reaches the reader's command line.
const ASKED = { paper: { 0: 'bare' }, text: { editable: 'editable' } };
const EPS_BYTES = 1 << 28;
const EPS_ANSWER = 1 << 27;
const EPS_WAIT = 20000;
const EPS_MEMORY = 1024;
// The pieces of what the reader said, or null where it said nothing whole.
function readFile(script, bytes, asked) {
  return new Promise((resolve) => {
    const parts = [];
    let size = 0, over = false, reader = null;
    const done = (said) => {
      if (over) return;
      over = true;
      clearTimeout(limit);
      if (reader) reader.kill('SIGKILL');
      resolve(said);
    };
    const limit = setTimeout(() => done(null), EPS_WAIT);
    try {
      reader = spawn(process.execPath, ['--max-old-space-size=' + EPS_MEMORY, path.join(__dirname, script)].concat(asked), { stdio: ['pipe', 'pipe', 'ignore'] });
    } catch (e) {
      done(null);
      return;
    }
    reader.on('error', () => done(null));
    reader.stdout.on('data', (part) => { size += part.length; if (size > EPS_ANSWER) done(null); else parts.push(part); });
    // It writes its answer once, as it ends: so one that ended by itself, and well, is whole.
    reader.on('close', (code) => done(code === 0 && size ? parts : null));
    reader.stdin.on('error', () => {});
    reader.stdin.end(bytes);
  });
}

// An EPS or a PDF to read. True where the request was one. Whatever happens, the page is
// answered: it waits on this, and on nothing else, for as long as the answer takes.
function handleRead(req, res, cors, pathname, searchParams) {
  const script = Object.prototype.hasOwnProperty.call(READERS, pathname) ? READERS[pathname] : null;
  if (req.method !== 'POST' || !script) return false;
  const asked = [];
  for (const name of Object.keys(ASKED)) { const word = ASKED[name][searchParams.get(name)]; if (typeof word === 'string') asked.push(word); }
  const headers = Object.assign({ 'content-type': 'application/json' }, cors);
  const refuse = (status, error) => { if (res.headersSent) return res.destroy(); res.writeHead(status, headers); return res.end(JSON.stringify({ error })); };
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => { size += chunk.length; if (size <= EPS_BYTES) chunks.push(chunk); });
  req.on('end', () => {
    if (size > EPS_BYTES || !size) return refuse(413, 'too large');
    return Promise.resolve().then(() => readFile(script, Buffer.concat(chunks), asked)).then((parts) => {
      if (!parts) return refuse(422, 'could not be read');
      // An SVG begins {"svg" and a file's pages {"pages", and what was wrong with a file {"error".
      res.writeHead(/^\{"(svg|pages)"/.test(Buffer.concat(parts, 8).toString('latin1')) ? 200 : 422, headers);
      for (const part of parts) res.write(part);
      return res.end();
    }).catch(() => refuse(422, 'could not be read'));
  });
  return true;
}

// ---- local endpoints (hit directly by the injected script; localhost bypasses the proxy) ----
// Only the intercepted pages may read them.
function handleLocal(req, res) {
  const origin = req.headers.origin || '';
  const fromPage = TARGETS.has(origin.replace(/^https:\/\//, ''));
  const cors = fromPage ? { 'access-control-allow-origin': origin, vary: 'origin' } : {};
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1');

  if (req.method === 'GET' && pathname === '/__figmod/alive') {
    log('payload alive in page');
    res.writeHead(200, cors); res.end('ok');
    return;
  }
  if (req.method === 'GET' && pathname === '/__figmod/settings') {
    const settings = readSettings();
    // A page's word on its tab is taken only from a page: its origin says it is one.
    if (fromPage) hearPage(searchParams, Object.keys(settings.plugins).filter((id) => settings.plugins[id].enabled));
    res.writeHead(200, Object.assign({ 'content-type': 'application/json', 'cache-control': 'no-store' }, cors));
    res.end(JSON.stringify(settings));
    return;
  }
  if (APP && fromPage && handleExport(req, res, cors, pathname, searchParams)) return;
  if (fromPage && handleRead(req, res, cors, pathname, searchParams)) return;
  res.writeHead(404, cors); res.end('figmod');
}

const proxy = http.createServer(handleLocal);
proxy.on('clientError', () => {});

// ---- a change to the settings, told as it is made ----
// A page asks for the settings each second, so a change made in the app showed up to a second
// late. The settings file is watched, and whoever listens is told as it changes. The asking
// each second stays: it is what is left where a watch cannot be had.
//
// The app writes the file by putting a new one in its place, and a watch stays with the old
// one. So a watch is for one change, and the next is begun before that one is told. A file
// that is not there yet is looked for again.
function watchSettings(changed) {
  const later = () => setTimeout(watch, 1000);
  function watch() {
    try {
      const watcher = fs.watch(SETTINGS, () => { watcher.close(); watch(); changed(); });
      watcher.on('error', later);
    } catch (e) {
      later();
    }
  }
  watch();
}

// A page listens by a WebSocket it opens (/__figmod/changes): the one connection it can keep
// open without using up one of the six it may have to a host, which its asking each second
// and its exports need. Only an intercepted page may have one, as with the endpoints above.
// All that is ever said is a frame of text with nothing in it, and nothing a page says is read.
const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CHANGED = Buffer.from([0x81, 0x00]);
const listeners = new Set();
proxy.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  const fromPage = TARGETS.has((req.headers.origin || '').replace(/^https:\/\//, ''));
  if (req.url !== '/__figmod/changes' || !key || !fromPage) return socket.destroy();
  socket.on('error', () => {});
  socket.on('end', () => socket.destroy());
  socket.on('close', () => listeners.delete(socket));
  socket.resume();
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' +
    crypto.createHash('sha1').update(key + WEBSOCKET_GUID).digest('base64') + '\r\n\r\n');
  listeners.add(socket);
});
if (SETTINGS) watchSettings(() => listeners.forEach((socket) => socket.write(CHANGED)));

// ---- HTTPS interception via CONNECT ----
proxy.on('connect', (req, clientSocket, head) => {
  const [host, portStr] = req.url.split(':');
  const port = parseInt(portStr || '443', 10);
  clientSocket.on('error', () => {});
  clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');

  if (TARGETS.has(host)) {
    const tlsSocket = new tls.TLSSocket(clientSocket, { isServer: true, cert, key });
    tlsSocket.on('error', () => {});
    const server = http.createServer(makeInterceptor(host));
    server.on('upgrade', makeUpgrade(host)); // forward WebSockets (Figma's live-sync) untouched
    server.on('clientError', () => {});
    server.emit('connection', tlsSocket);
  } else {
    const upstream = net.connect(port, host, () => {
      if (head && head.length) upstream.write(head);
      clientSocket.pipe(upstream);
      upstream.pipe(clientSocket);
    });
    upstream.on('error', () => clientSocket.destroy());
  }
});

// WebSocket upgrades can't be buffered/injected — re-encrypt to upstream and pipe raw both ways.
function makeUpgrade(host) {
  return function (req, clientSocket, head) {
    clientSocket.on('error', () => {});
    const upstream = tls.connect({ host, port: 443, servername: host }, () => {
      let msg = req.method + ' ' + req.url + ' HTTP/1.1\r\n';
      for (let i = 0; i < req.rawHeaders.length; i += 2) msg += req.rawHeaders[i] + ': ' + req.rawHeaders[i + 1] + '\r\n';
      msg += '\r\n';
      upstream.write(msg);
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
      log('ws-upgrade', host, (req.url || '').slice(0, 48));
    });
    upstream.on('error', () => clientSocket.destroy());
  };
}

function makeInterceptor(host) {
  return function (creq, cres) {
    const headers = Object.assign({}, creq.headers);
    headers['accept-encoding'] = 'identity'; // skip compression so we can inject into HTML cheaply
    const opts = { host, port: 443, method: creq.method, path: creq.url, headers, servername: host };
    const ureq = https.request(opts, (ures) => {
      const h = Object.assign({}, ures.headers);
      const ct = (ures.headers['content-type'] || '');

      if (ct.indexOf('text/html') >= 0) {
        delete h['content-length'];
        const chunks = [];
        ures.on('data', d => chunks.push(d));
        ures.on('end', () => {
          let body = Buffer.concat(chunks).toString('utf8');
          const inj = buildInjection([].concat(ures.headers['content-security-policy'] || []).join(','));
          // replacer functions: a replacement string would expand the payload's own "$&"
          if (body.indexOf('</head>') >= 0) body = body.replace('</head>', () => inj + '</head>');
          else if (body.indexOf('<head>') >= 0) body = body.replace('<head>', () => '<head>' + inj);
          else body = inj + body;
          try { cres.writeHead(ures.statusCode, h); cres.end(body); } catch (e) {}
        });
      } else {
        try { cres.writeHead(ures.statusCode, h); ures.pipe(cres); } catch (e) {}
      }
    });
    ureq.on('error', () => { try { cres.writeHead(502); cres.end(); } catch (e) {} });
    creq.pipe(ureq);
  };
}

// ---- Figma and its tab strip ----
// Figma is pointed at the proxy, wherever it came to listen. The strip is
// file://…/app.asar/shell.html, one page per window. Figma is started with a DevTools pipe (it
// reads fd 3 and writes fd 4, JSON messages ending in NUL), and over it those pages are given
// the stylesheet and the settings, and then the plugins' stylesheets for the strip and what
// the pages said of their tabs (payload/figmod-shell.js). No plugin's script goes there: that
// page can close tabs and windows. No other page is attached to: the figma.com ones have the
// injected payload.
function launchFigma() {
  const args = ['--remote-debugging-pipe', '--proxy-server=127.0.0.1:' + proxy.address().port, ...process.argv.slice(2)];
  const figma = spawn(LAUNCHER || FIGMA, LAUNCHER ? [FIGMA, ...args] : args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  // Figma goes when this process does (its pipe closes), and the proxy has no use without it.
  figma.on('error', (e) => { log('Figma did not start:', e.message); process.exit(1); });
  figma.on('exit', () => process.exit());

  const shells = new Map(); // target id -> session id, null until attached
  let id = 0;
  const send = (method, params, sessionId) => figma.stdio[3].write(JSON.stringify({ id: ++id, method, params, sessionId }) + '\0');
  // Most of what is sent wants no answer. What does is kept by the id it went under until
  // its answer comes, and no longer than ANSWER_WAIT.
  const answers = new Map();
  const ask = (method, params, sessionId) => new Promise((resolve) => {
    send(method, params, sessionId);
    const asked = id;
    answers.set(asked, resolve);
    setTimeout(() => { if (answers.delete(asked)) resolve(null); }, ANSWER_WAIT);
  });
  // What an expression comes to in a shell page, or null.
  const evaluate = (sessionId, expression) => ask('Runtime.evaluate', { expression, returnByValue: true }, sessionId)
    .then((answer) => (answer && answer.result && 'value' in answer.result ? answer.result.value : null));

  const theme = (sessionId) => {
    if (!sessionId) return;
    const expression = readPayload('figmod-apply.js') + '\n(' + themeShell + ')(' + JSON.stringify(readPayload('figmod.css')) + ',' + JSON.stringify(readSettings()) + ')';
    send('Runtime.evaluate', { expression }, sessionId);
  };

  // What was last told of the tabs, to tell it again only when it differs.
  let told = '';
  const mark = (sessionId) => {
    if (!sessionId) return;
    const styles = {};
    plugins.usable(PLUGINS_DIR, APP).forEach((plugin) => {
      const style = plugins.read(PLUGINS_DIR, plugin, 'shell');
      if (style) styles[plugin.id] = style;
    });
    const expression = readPayload('figmod-shell.js') + '\nwindow.__figmodShell(' + JSON.stringify(styles) + ',' + told + ')';
    send('Runtime.evaluate', { expression }, sessionId);
  };
  const show = (sessionId) => { theme(sessionId); mark(sessionId); };

  function receive(msg) {
    if (answers.has(msg.id)) {
      const answered = answers.get(msg.id);
      answers.delete(msg.id);
      answered(msg.result || null);
      return;
    }
    const p = msg.params;
    switch (msg.method) {
      case 'Target.targetCreated':
      case 'Target.targetInfoChanged': {
        const t = p.targetInfo;
        if (t.type !== 'page' || !t.url.endsWith('/app.asar/shell.html') || shells.has(t.targetId)) return;
        shells.set(t.targetId, null);
        send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
        return;
      }
      case 'Target.attachedToTarget':
        shells.set(p.targetInfo.targetId, p.sessionId);
        send('Page.enable', {}, p.sessionId); // for domContentEventFired: a shell page can reload
        show(p.sessionId);
        return;
      case 'Page.domContentEventFired':
        show(msg.sessionId);
        return;
      case 'Target.targetDestroyed':
        shells.delete(p.targetId);
        return;
    }
  }

  let buffered = Buffer.alloc(0);
  figma.stdio[4].on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    for (let end; (end = buffered.indexOf(0)) >= 0; buffered = buffered.subarray(end + 1)) {
      try { receive(JSON.parse(buffered.subarray(0, end).toString('utf8'))); } catch (e) {}
    }
  });

  // ---- a tab by its number ----
  // Figma's main process takes Command with a digit before any page has it, and has the
  // first of them be Home. The Mac app can have the digits count from the first tab after
  // Home: it takes the key before Figma does and says here which tab is wanted, with the
  // frame of Figma's window in front. Told down this process's own input, a line of JSON a
  // press, which nobody but the app that started it can write to.
  //
  // Each window has a strip, and the one to act is the strip of the window in front. Figma
  // marks that strip, so where one is marked it is the one. A window that fills the screen
  // keeps the mark while another is in front, so of several the strip whose own window has
  // the frame the app gave is taken, and where none has, nothing is done: better a press
  // lost than a tab changed in a window nobody is looking at.
  async function showTab(number, frame) {
    const strips = await Promise.all([...shells.values()].filter(Boolean).map((sessionId) =>
      evaluate(sessionId, '(' + stripFrame + ')()').then((own) => ({ sessionId, frame: own }))));
    const inFront = strips.filter((strip) => Array.isArray(strip.frame));
    const strip = inFront.length === 1 ? inFront[0]
      : inFront.find((one) => one.frame.every((edge, i) => Math.abs(edge - frame[i]) <= 1));
    if (strip) send('Runtime.evaluate', { expression: '(' + stripShowTab + ')(' + number + ')' }, strip.sessionId);
  }
  appLines.on('line', (line) => {
    const wanted = tabWanted(line);
    if (wanted) showTab(wanted.tab, wanted.window);
  });

  send('Target.setDiscoverTargets', { discover: true });
  // As the settings change, and each second besides, as the pages have it.
  if (SETTINGS) {
    watchSettings(() => shells.forEach(show));
    fs.watchFile(SETTINGS, { interval: 1000 }, () => shells.forEach(show));
  }
  // The pages speak each second, and one that has gone says nothing: so what the tabs are to
  // show is looked at as often, and told when it has changed.
  told = JSON.stringify(tabNotes());
  setInterval(() => {
    const notes = JSON.stringify(tabNotes());
    if (notes === told) return;
    told = notes;
    shells.forEach(mark);
  }, 1000);
}

// Runs in a shell page. With stock settings it takes out everything it ever put in.
function themeShell(css, settings) {
  window.__figmodApply(settings);
  var style = document.getElementById('figmod-style');
  if (settings.theme === 'default' && !settings.accent && settings.cornerRadius === 'default' && !settings.textSize && !settings.boldText) {
    var vars = document.getElementById('figmod-vars');
    if (style) style.remove();
    if (vars) vars.remove();
    delete window.__figmodApply;
    return;
  }
  if (!style) { style = document.createElement('style'); style.id = 'figmod-style'; (document.head || document.documentElement).appendChild(style); }
  style.textContent = css;
}

// What a line from the app asks for, { tab, window }, or null where it asks for nothing this
// knows: a tab is a number from 1 to 8, as the keys are, and a window four numbers.
function tabWanted(line) {
  let said = null;
  try { said = JSON.parse(line); } catch (e) {}
  if (!said || typeof said !== 'object' || !Number.isInteger(said.tab) || said.tab < 1 || said.tab > 8) return null;
  if (!Array.isArray(said.window) || said.window.length !== 4 || !said.window.every(Number.isFinite)) return null;
  return { tab: said.tab, window: said.window };
}

// Runs in a shell page. The frame of the window the strip is in, [x, y, width, height] as the
// system has it (seen equal to it, 20 December 2026), where Figma has the strip marked as
// that of the window in front; null otherwise.
function stripFrame() {
  return document.querySelector('[class*="shell--foreground"]') ? [window.screenX, window.screenY, window.outerWidth, window.outerHeight] : null;
}

// Runs in a shell page. Shows the tab of that number, counted from the first after Home, by
// the call a click on a tab makes, with the tab's id, which is its element's. The tabs are
// those of the strip as it stands, in its order: not Home's, not the page a new tab is
// chosen in, and not one folded away in a group, which Figma has disabled and passes over
// itself. Figma keeps a second, unseen copy of the tabs while it holds their widths, so they
// are taken from the strip that shows and each id once. A number past the last does nothing.
function stripShowTab(number) {
  var shell = window.__figmaShell, seen = {};
  if (!shell || typeof shell.showTab !== 'function') return;
  var tabs = [].filter.call(document.querySelectorAll('[data-testid="sortable-container"] [role="tab"]'), function (tab) {
    if (!tab.id || tab.id === '__FILE_BROWSER_TAB__' || tab.id === 'new-tab-menu' || tab.disabled || seen[tab.id]) return false;
    seen[tab.id] = true;
    return true;
  });
  if (tabs[number - 1]) shell.showTab(tabs[number - 1].id, null, 'tab');
}

// Without its port the proxy is of no use, and Figma is not to be launched.
const unbound = (e) => { log('cannot listen:', e.message); process.exit(1); };
proxy.once('error', unbound);
proxy.listen(PORT, '127.0.0.1', () => {
  proxy.off('error', unbound);
  log('listening on 127.0.0.1:' + proxy.address().port + ' — intercepting ' + [...TARGETS].join(', '));
  if (FIGMA) launchFigma();
});
