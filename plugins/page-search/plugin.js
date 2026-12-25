'use strict';
// Page search: a search over a file's pages, by name.
//
// The left panel lists a file's pages and has no search of them: the magnifier in its
// heading opens Find, which looks through the whole file. Here a field under the heading
// finds pages by what is typed: a page is found when its name has every word of it. What is
// found is listed in place of Figma's list and in that list's own box, so that nothing
// under it moves, with what matched in heavier type and the page that is open as Figma's
// list has it.
//
// The names come from Figmod (figmod.pages), and going to a page, by a click or by Return
// on the one marked, has Figma go to it as a click on its own row does (figmod.showPage).
// The arrows move the mark, Esc empties the field and then leaves it. Once a page is gone
// to the field is emptied, and so it is when a page is added, which Figma goes to with its
// name to be typed: or left as it is, either time, where the option says so.
// Option-Command-F puts the focus in the field from anywhere in the page.
//
// The field and the list are elements of the plugin's own: the field after the panel's
// heading, where it stays while the list scrolls, with a line under it then as the Assets
// panel's field has, and the list in the box Figma's is in.
// Figma takes that box away when Pages is closed or another panel is shown, and brings it
// back, so it is looked for as the page changes. Nothing typed here reaches Figma: its
// shortcuts are read from a field of its own, which does not have the focus while this one
// has.
var MARK = 'data-figmod-page-search';
var PAGES = '[data-testid="pagesList"]';
// The field of a page being renamed, in its row of Figma's list.
var RENAMING = '[data-testid="PagesRowWrapper"] :is(input, textarea)';
// Figma's own magnifier and its mark for emptying a search, as its fields have them: read
// from the live page.
var ICON = 'M11.5 6a5.5 5.5 0 0 1 4.226 9.019l2.127 2.127a.5.5 0 1 1-.707.707l-2.127-2.127A5.5 5.5 0 1 1 11.5 6m0 1a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9';
var CLEAR = 'M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14m0 1a6 6 0 1 0 0 12 6 6 0 0 0 0-12m2.147 3.146a.5.5 0 1 1 .707.708L12.707 12l2.147 2.146.064.079a.5.5 0 0 1-.693.693l-.078-.064L12 12.707l-2.146 2.146a.5.5 0 1 1-.707-.707L11.293 12 9.147 9.854a.5.5 0 1 1 .707-.708L12 11.293z';
var SVG = 'http://www.w3.org/2000/svg';
var box = null, input = null, list = null, running = false, timer = 0, due = false;
// Figma's box for its list, where the scrolling in it is listened for, and what scrolls there.
var pages = null, theirs = null;
// What is found, each its page's place in Figmod's list, its name and its row, and which
// is marked.
var found = [], marked = 0;
// What was last looked for and what the list was made of: it is made again only when
// either differs.
var asked = '', listed = '';
// Whether a page of Figma's list was being renamed when it was last looked at.
var naming = false;

function element(tag, attributes) {
  var el = document.createElement(tag);
  Object.keys(attributes || {}).forEach(function (name) { el.setAttribute(name, attributes[name]); });
  return el;
}

function icon(path) {
  var svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', path);
  return svg;
}

// Text with every place a word is in it marked, as elements: never as markup. A letter in
// lower case can be longer than the letter was (İ), so a word is looked for in the text
// lowered a letter at a time, with the place in the text that each part of that came from.
function marking(text, words) {
  var lower = '', from = [], spans = [], out = document.createDocumentFragment(), at = 0;
  for (var n = 0; n < text.length; n++) {
    var letter = text[n].toLowerCase();
    lower += letter;
    for (var part = 0; part < letter.length; part++) from.push(n);
  }
  words.forEach(function (word) {
    for (var i = lower.indexOf(word); i >= 0; i = lower.indexOf(word, i + word.length)) spans.push([from[i], from[i + word.length - 1] + 1]);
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

function mark(n) {
  if (found[marked]) found[marked].row.removeAttribute('data-marked');
  marked = found.length ? (n + found.length) % found.length : 0;
  if (found[marked]) {
    found[marked].row.setAttribute('data-marked', '');
    found[marked].row.scrollIntoView({ block: 'nearest' });
  }
}

// A page is named to Figmod by its place, and a place can have another page by now: one
// added or deleted by somebody else in the file since the list was made.
function choose(hit) {
  var page = (figmod.pages() || [])[hit.n];
  if (!page || page.name !== hit.name) return search();
  if (!figmod.showPage(hit.n) || figmod.options.keep) return;
  input.value = '';
  search();
  input.blur();
}

// Lists the pages found for what is typed. The pages change under a search, as one is gone
// to, renamed or added, so this is asked again as the page changes, and the list is made
// again only when what it would hold differs: the mark stays on its page then, which is
// told by its name, a page's place being what changes as pages are added and deleted.
function search() {
  var words = input.value.toLowerCase().split(/\s+/).filter(Boolean), hits = [];
  (words.length && figmod.pages() || []).forEach(function (page, n) {
    var lower = page.name.toLowerCase();
    if (words.every(function (word) { return lower.indexOf(word) >= 0; })) hits.push({ n: n, name: page.name, current: page.current });
  });
  var looked = words.join(' '), holds = JSON.stringify(hits);
  if (looked !== asked || holds !== listed) {
    var page = looked === asked && found[marked] ? found[marked].name : null;
    asked = looked;
    listed = holds;
    show(words, hits);
    mark(Math.max(0, found.map(function (hit) { return hit.name; }).indexOf(page)));
  }
  line();
}

function show(words, hits) {
  found = [];
  marked = 0;
  while (list.firstChild) list.removeChild(list.firstChild);
  list.toggleAttribute('data-searching', words.length > 0);
  if (!words.length) return;
  hits.forEach(function (hit) {
    hit.row = list.appendChild(element('li')).appendChild(element('button', { type: 'button' }));
    if (hit.current) hit.row.setAttribute('aria-current', 'page');
    hit.row.appendChild(element('span')).appendChild(marking(hit.name, words));
    hit.row.addEventListener('click', function () { choose(hit); });
    found.push(hit);
  });
  if (!found.length) list.appendChild(element('li', { 'data-none': '' })).textContent = 'No pages found';
}

// The line under the field: there while what is under it is scrolled, Figma's list or ours.
function line() {
  var scroller = list.hasAttribute('data-searching') ? list : theirs;
  box.toggleAttribute('data-scrolled', !!scroller && scroller.scrollTop > 0);
}

function keyed(event) {
  // What is typed here is for this field alone.
  event.stopPropagation();
  // A key pressed while an input method is putting a character together is that method's:
  // its Return takes the character, and is not ours to go to a page with.
  if (event.isComposing) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    mark(marked + (event.key === 'ArrowDown' ? 1 : -1));
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (found[marked]) choose(found[marked]);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    if (input.value) { input.value = ''; search(); } else input.blur();
  }
}

// Option-Command-F, while the field is in the page: the focus goes to it, with what is in
// it selected, as Command-F has it in Figma's Find. Figma has nothing on that key. The key
// is told by its keyCode, 70 for F: with Option held what a key types is a sign, and where
// a key is on the keyboard is not the same letter in every layout.
function shortcut(event) {
  if (event.keyCode !== 70 || !event.altKey || !event.metaKey || event.shiftKey || event.ctrlKey) return;
  if (!box || !box.isConnected) return;
  event.preventDefault();
  input.focus();
  input.select();
}

// A press on a page found, or on the button that empties the field, takes the focus from
// nowhere, so it stays in the field if that is where it was. The button's click then puts
// it there.
function held(event) {
  event.preventDefault();
}

function build() {
  box = element('div');
  box.setAttribute(MARK, '');
  var field = box.appendChild(element('label'));
  field.appendChild(icon(ICON));
  input = field.appendChild(element('input', { type: 'text', placeholder: 'Search pages', 'aria-label': 'Search pages', spellcheck: 'false', autocomplete: 'off' }));
  var clear = field.appendChild(element('button', { type: 'button', 'aria-label': 'Clear search', tabindex: '-1' }));
  clear.appendChild(icon(CLEAR));
  list = element('ol');
  list.setAttribute(MARK, '');
  input.addEventListener('input', search);
  input.addEventListener('keydown', keyed);
  clear.addEventListener('mousedown', held);
  clear.addEventListener('click', function () {
    input.value = '';
    search();
    input.focus();
  });
  list.addEventListener('mousedown', held);
}

// The heading of the panel the list is in: the <h2> before what holds the list, with our
// field between the two once it is there.
function heading(el) {
  for (var up = 0; el && up < 4; el = el.parentElement, up++) {
    var before = el.previousElementSibling;
    if (before && before === box) before = before.previousElementSibling;
    if (before && before.tagName === 'H2') return before;
  }
  return null;
}

// Scrolling is not told up the page, so it is heard on its way down to what scrolls, at
// Figma's box, which holds its list and ours.
function listen(to) {
  if (pages) pages.removeEventListener('scroll', line, true);
  pages = to;
  theirs = pages && pages.querySelector(':scope > div > div');
  if (pages) pages.addEventListener('scroll', line, true);
}

// The field after the heading and the list in Figma's box, wherever those are now, and
// whether they are there. A list that has come back starts with an empty field. Not where
// the pages cannot be read: a field that could find nothing is not shown.
function place() {
  if (!running) return false;
  var holder = document.querySelector(PAGES), head = holder && heading(holder);
  if (!head) {
    if (box) { box.remove(); list.remove(); }
    listen(null);
    naming = false;
    return false;
  }
  var back = head.nextElementSibling !== box;
  if (back) {
    if (!figmod.pages()) return false;
    if (!box) build();
    head.after(box);
  }
  if (list.parentNode !== holder) {
    holder.appendChild(list);
    listen(holder);
  }
  // A page that begins to be renamed is one just added, or one the user asked to rename:
  // Figma is on it, and the search is over as it is once a page is gone to. Once, as the
  // renaming begins: what is typed here after that is a new search. The stylesheet has
  // Figma's list shown for as long as the renaming lasts, so its field has the focus by now.
  var renamed = !!holder.querySelector(RENAMING), begun = renamed && !naming;
  naming = renamed;
  if (back || (begun && input.value && !figmod.options.keep)) {
    input.value = '';
    search();
  }
  return true;
}

function look() {
  if (place()) search();
}

figmod.plugin({
  start: function () {
    running = true;
    // The field is put in and taken away as the page changes, in the same turn, so that no
    // frame is drawn with Figma's list and no field over it. The pages are looked through
    // again once a frame, and at the half second: Figma marks the page that is open without
    // adding or taking away an element.
    figmod.observe(function () {
      if (!place() || due) return;
      due = true;
      requestAnimationFrame(function () { due = false; look(); });
    });
    timer = setInterval(look, 500);
    window.addEventListener('keydown', shortcut, true);
    look();
  },
  stop: function () {
    running = false;
    clearInterval(timer);
    window.removeEventListener('keydown', shortcut, true);
    listen(null);
    if (box) { box.remove(); list.remove(); }
    box = input = list = null;
    found = [];
    asked = listed = '';
    naming = false;
  }
});
