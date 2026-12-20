'use strict';
// Frame size search: a search over the sizes Figma offers for a new frame.
//
// With the Frame tool in hand the right panel lists sizes in groups, Phone, Tablet and the
// rest, of which one is open at a time: a size is found by opening the group it might be in.
// Here a field under the panel's heading finds them in every group at once, by what is
// typed: each word is looked for in a size's name, and one that is figures, three or more,
// in its width and height too ("1920", "402x874"); a size is found when all of them are.
// Fewer figures are part of a name ("iphone 16"), and would be in nearly every size. What is found is listed under the
// field, group by group, in place of Figma's list, with what matched in the accent colour.
//
// The sizes come from Figmod as words and numbers (figmod.framePresets), and choosing one,
// by a click or by Return on the one marked, has Figma make the frame as a click on its own
// row does (figmod.chooseFramePreset). The arrows move the mark, Esc empties the field and
// then leaves it.
//
// The field and the list are elements of the plugin's own, put after the panel's heading.
// Figma takes the panel away with the tool and brings it back, so its heading is looked for
// as the page changes. Nothing typed here reaches Figma: its shortcuts are read from a field
// of its own, which does not have the focus while this one has.
var MARK = 'data-figmod-frame-search';
var HEAD = '[class*="frame_presets--panelTitleRowOuter--"]';
// Figma's own magnifier, as its Find field has it: read from the live page.
var ICON = 'M11.5 6a5.5 5.5 0 0 1 4.226 9.019l2.127 2.127a.5.5 0 1 1-.707.707l-2.127-2.127A5.5 5.5 0 1 1 11.5 6m0 1a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9';
var SVG = 'http://www.w3.org/2000/svg';
var box = null, input = null, list = null;
// What is found, each the place of its size in Figmod's list and its row, and which is marked.
var found = [], marked = 0;

function element(tag, attributes) {
  var el = document.createElement(tag);
  Object.keys(attributes || {}).forEach(function (name) { el.setAttribute(name, attributes[name]); });
  return el;
}

// Text with every place a word is in it marked, as elements: never as markup.
function marking(text, words) {
  var lower = text.toLowerCase(), spans = [], out = document.createDocumentFragment(), at = 0;
  words.forEach(function (word) {
    for (var i = lower.indexOf(word); i >= 0; i = lower.indexOf(word, i + word.length)) spans.push([i, i + word.length]);
  });
  spans.sort(function (a, b) { return a[0] - b[0]; });
  spans.forEach(function (span) {
    if (span[1] <= at) return;
    var from = Math.max(span[0], at);
    if (from > at) out.appendChild(document.createTextNode(text.slice(at, from)));
    out.appendChild(element('mark')).textContent = text.slice(from, span[1]);
    at = span[1];
  });
  if (at < text.length) out.appendChild(document.createTextNode(text.slice(at)));
  return out;
}

// Whether a word is looked for in a width and height: figures alone, and enough of them.
function sized(word) {
  return /^[\d.x\u00D7]{3,}$/.test(word);
}

function mark(n) {
  if (found[marked]) found[marked].row.removeAttribute('data-marked');
  marked = found.length ? (n + found.length) % found.length : 0;
  if (found[marked]) {
    found[marked].row.setAttribute('data-marked', '');
    found[marked].row.scrollIntoView({ block: 'nearest' });
  }
}

function choose(n) {
  if (!figmod.chooseFramePreset(n)) return;
  input.value = '';
  search();
  input.blur();
}

function search() {
  var words = input.value.toLowerCase().split(/\s+/).filter(Boolean), group = null;
  // What is marked in a width and height: the figures of the words looked for there.
  var figures = [].concat.apply([], words.filter(sized).map(function (word) { return word.split(/[x\u00D7]/).filter(Boolean); }));
  found = [];
  marked = 0;
  while (list.firstChild) list.removeChild(list.firstChild);
  if (words.length) box.setAttribute('data-searching', '');
  else box.removeAttribute('data-searching');
  if (!words.length) return;
  (figmod.framePresets() || []).forEach(function (size, n) {
    // As Figma writes a size, and as it is typed: "402x874".
    var name = size.name, shown = size.width + ' × ' + size.height, typed = size.width + 'x' + size.height;
    var lower = name.toLowerCase();
    if (!words.every(function (word) { return lower.indexOf(word) >= 0 || (sized(word) && typed.indexOf(word.replace('\u00D7', 'x')) >= 0); })) return;
    if (size.group !== group) {
      group = size.group;
      list.appendChild(element('li', { 'data-group': '' })).textContent = group;
    }
    var row = list.appendChild(element('li')).appendChild(element('button', { type: 'button' }));
    row.appendChild(element('span', { 'data-name': '' })).appendChild(marking(name, words));
    row.appendChild(element('span', { 'data-size': '' })).appendChild(marking(shown, figures));
    row.addEventListener('click', function () { choose(n); });
    found.push({ n: n, row: row });
  });
  if (!found.length) list.appendChild(element('li', { 'data-none': '' })).textContent = 'No sizes found';
  mark(0);
}

function keyed(event) {
  // What is typed here is for this field alone.
  event.stopPropagation();
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    mark(marked + (event.key === 'ArrowDown' ? 1 : -1));
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (found[marked]) choose(found[marked].n);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    if (input.value) { input.value = ''; search(); } else input.blur();
  }
}

function build() {
  box = element('div');
  box.setAttribute(MARK, '');
  var field = box.appendChild(element('label'));
  var icon = field.appendChild(document.createElementNS(SVG, 'svg'));
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', ICON);
  input = field.appendChild(element('input', { type: 'text', placeholder: 'Find…', 'aria-label': 'Search frame sizes', spellcheck: 'false', autocomplete: 'off' }));
  list = box.appendChild(element('ol'));
  input.addEventListener('input', search);
  input.addEventListener('keydown', keyed);
}

// After the panel's heading, wherever that is now. A panel that has come back starts with
// an empty field.
function place() {
  var head = document.querySelector(HEAD);
  if (!head || head.nextElementSibling === box) return;
  if (!box) build();
  input.value = '';
  search();
  head.after(box);
}

figmod.plugin({
  start: function () {
    figmod.observe(place);
    place();
  },
  stop: function () {
    if (box) box.remove();
    box = input = list = null;
    found = [];
  }
});
