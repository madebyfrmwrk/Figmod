#!/usr/bin/env node
'use strict';
// Checks the plugins in plugins/, or in the folder given: scripts/check-plugins.js [folder].
// Says what is wrong with each and exits 1, or says how many it checked.
//
// It asks what the proxy asks before it lets a plugin into the page (proxy/figmod-plugins.js),
// and then what the rules in plugins/README.md ask that can be told from the text: a
// stylesheet, for the pages or for the tab strip, whose every rule hangs on the plugin being on
// and that fetches nothing, a script
// that names nothing it could send or fetch with. It catches a slip, not intent: a name can
// be spelled around. What keeps a plugin honest is its source being read before it is merged.

const fs = require('fs');
const path = require('path');
const plugins = require('../proxy/figmod-plugins');

const DIR = path.resolve(process.argv[2] || path.join(__dirname, '..', 'plugins'));
// The picture the app shows on a plugin's card (scripts/plugin-preview.sh), and its size.
const PREVIEW = 'preview.png';
const PREVIEW_SIZE = [960, 540];
// What a plugin's folder holds, and what plugins/ holds beside the plugins.
const OWN = ['plugin.json', plugins.FILES.css, plugins.FILES.shell, plugins.FILES.js, PREVIEW];
const BESIDE = ['README.md'];
// The at-rules a stylesheet may have: the two that hold rules, and animations of its own.
const HOLDERS = ['@media', '@supports'];
// What a script could send or fetch with, or make code of.
const REACHES = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'Worker', 'eval', 'Function', 'import'];

// The stylesheet with its comments blanked, and with what is in its strings blanked too:
// nothing in either is a brace that opens or ends a rule. Each is as long as it was. Comments
// and strings are found in one pass: what looks like the one inside the other is not.
const TEXT = /\/\*[\s\S]*?\*\/|"[^"\n]*"|'[^'\n]*'/g;
const blank = (found, from) => found.slice(0, from) + ' '.repeat(found.length - 2 * from) + found.slice(found.length - from);
const uncommented = (css) => css.replace(TEXT, (found) => (found[0] === '/' ? blank(found, 0) : found));
const unquoted = (css) => css.replace(TEXT, (found) => (found[0] === '/' ? found : blank(found, 1)));

// The rules of a stylesheet, or of the inside of an at-rule: each with what is before its
// braces and what is in them.
function rules(css) {
  const found = [], marks = unquoted(css);
  let depth = 0, start = 0, open = 0;
  for (let i = 0; i < marks.length; i++) {
    if (marks[i] === '{') { if (depth++ === 0) open = i; }
    if (marks[i] === '}' && --depth === 0) {
      found.push({ prelude: css.slice(start, open).trim(), body: css.slice(open + 1, i) });
      start = i + 1;
    }
    if (marks[i] === ';' && depth === 0) {
      found.push({ prelude: css.slice(start, i).trim(), body: null });
      start = i + 1;
    }
  }
  if (depth !== 0 || css.slice(start).trim()) found.push({ prelude: css.slice(start).trim(), body: null, broken: true });
  return found;
}

// A selector list's selectors: parted at the commas that are in no bracket.
function selectors(prelude) {
  const found = [], marks = unquoted(prelude);
  let depth = 0, start = 0;
  for (let i = 0; i < marks.length; i++) {
    if (marks[i] === '(' || marks[i] === '[') depth++;
    if (marks[i] === ')' || marks[i] === ']') depth--;
    if (marks[i] === ',' && depth === 0) { found.push(prelude.slice(start, i).trim()); start = i + 1; }
  }
  found.push(prelude.slice(start).trim());
  return found;
}

const short = (selector) => (selector.length > 60 ? selector.slice(0, 60) + '…' : selector);

function ruleProblems(id, css, gate) {
  const problems = [];
  rules(css).forEach((rule) => {
    const name = rule.prelude.split(/[\s(]/)[0];
    if (rule.broken) {
      problems.push('its braces do not pair');
    } else if (name === '@keyframes') {
      if (!rule.prelude.slice(name.length).trim().startsWith('figmod-' + id + '-')) problems.push('"' + rule.prelude + '": an animation’s name begins figmod-' + id + '-');
    } else if (HOLDERS.includes(name)) {
      if (rule.body === null) problems.push(name + ' has no rules in it');
      else problems.push(...ruleProblems(id, rule.body, gate));
    } else if (name.startsWith('@')) {
      problems.push(name + ' is not for a plugin’s stylesheet');
    } else {
      // A rule inside a rule can be written to match whatever the outer one is gated on.
      if (unquoted(rule.body || '').includes('{')) problems.push('"' + short(rule.prelude) + '" has a rule inside it: a plugin’s rules are not nested');
      selectors(rule.prelude).filter((selector) => !gate.test(selector)).forEach((selector) => {
        problems.push('"' + short(selector) + '" does not begin html[data-figmod-plugins~="' + id + '"], with :not([data-figmod-off]) on it');
      });
    }
  });
  return problems;
}

function cssProblems(id, css, file) {
  const problems = [], stripped = uncommented(css);
  if (css.includes('\\')) problems.push('has a backslash, which can spell what is not allowed');
  if (/@import/i.test(unquoted(stripped))) problems.push('has @import: a plugin fetches nothing');
  if (/image-set\s*\(/i.test(unquoted(stripped))) problems.push('has image-set(): a plugin fetches nothing');
  // Brackets and quotes that do not pair would take in the rules that follow.
  const marks = unquoted(stripped), count = (mark) => marks.split(mark).length - 1;
  if (count('(') !== count(')') || count('[') !== count(']')) problems.push('its brackets do not pair');
  if (/["']/.test(marks.replace(/"\s*"|'\s*'/g, ''))) problems.push('its quotes do not pair');
  const urls = stripped.match(/url\s*\(\s*["']?[^"')]*/gi) || [];
  if (urls.some((url) => !/^url\s*\(\s*["']?data:/i.test(url))) problems.push('has a url() that is not a data: one: a plugin fetches nothing');
  const gate = new RegExp('^html\\[data-figmod-plugins~="' + id + '"\\](\\[[^\\]]*\\])*:not\\(\\[data-figmod-off\\]\\s*[,)]');
  problems.push(...ruleProblems(id, stripped, gate));
  return problems.map((problem) => file + ': ' + problem);
}

function jsProblems(source) {
  // Comments out, strings kept: what looks like a comment inside a string is not one.
  const stripped = source.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\[\s\S])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (found) => (found[0] === '/' ? ' ' : found));
  return REACHES.filter((name) => new RegExp('(^|[^\\w$])' + name + '\\s*' + (name === 'import' ? '\\(' : '($|[^\\w$])')).test(stripped))
    .map((name) => plugins.FILES.js + ': names ' + name + ', which a plugin does not use');
}

// A picture is a PNG of the one size: its first bytes say so, and its width and height follow.
function previewProblems(file) {
  const head = fs.readFileSync(file).subarray(0, 24);
  if (head.length < 24 || head.toString('latin1', 0, 8) !== '\x89PNG\r\n\x1a\n') return [PREVIEW + ' is not a PNG'];
  const size = [head.readUInt32BE(16), head.readUInt32BE(20)];
  return size[0] === PREVIEW_SIZE[0] && size[1] === PREVIEW_SIZE[1] ? [] : [PREVIEW + ' is ' + size.join(' × ') + ', not ' + PREVIEW_SIZE.join(' × ')];
}

const problems = [];
const report = (id, found) => found.forEach((problem) => problems.push('plugins/' + id + ': ' + problem));

let entries = [];
try { entries = fs.readdirSync(DIR).filter((name) => name !== '.DS_Store'); } catch (e) { problems.push(DIR + ' cannot be read'); }
const found = plugins.list(DIR);
entries.filter((name) => !BESIDE.includes(name) && !found.some((plugin) => plugin.id === name))
  .forEach((name) => problems.push('plugins/' + name + ': is not a plugin’s folder (lower-case letters, digits and hyphens)'));

found.forEach((plugin) => {
  const folder = path.join(DIR, plugin.id);
  report(plugin.id, plugin.problems);
  report(plugin.id, fs.readdirSync(folder).filter((name) => name !== '.DS_Store' && !OWN.includes(name)).map((name) => name + ' does not belong in a plugin’s folder'));
  if (fs.existsSync(path.join(folder, PREVIEW))) report(plugin.id, previewProblems(path.join(folder, PREVIEW)));
  if (!plugin.css && !plugin.shell && !plugin.js) report(plugin.id, ['has no stylesheet and no script']);
  ['css', 'shell', 'js'].filter((which) => plugin[which]).forEach((which) => {
    const source = fs.readFileSync(path.join(folder, plugins.FILES[which]), 'utf8');
    report(plugin.id, plugins.fileProblems(which, source));
    report(plugin.id, which === 'js' ? jsProblems(source) : cssProblems(plugin.id, source, plugins.FILES[which]));
  });
});

if (problems.length) {
  problems.forEach((problem) => console.error(problem));
  process.exit(1);
}
console.log(found.length + ' plugin' + (found.length === 1 ? '' : 's') + ' checked.');
