'use strict';
// Favorite fonts: stars in Figma's font picker, and a list of the fonts that have one.
//
// A row of the picker shows a star at its end while the pointer is over it, and keeps it
// once clicked: the font is a favorite. A button beside the picker's filter menu, a star
// too, lists the favorites alone, in place of Figma's list. In that list a font is shown as
// Figma shows it, its name set in itself; the one marked, by the pointer or the arrows,
// shows the selected text in it, as a row of Figma's does (figmod.previewFont), and a click
// or Return gives the text that font, by Figma's own picker (figmod.chooseFont).
//
// While the favorites are listed the search is of them, in a field of the plugin's own in
// the place of Figma's, which is not displayed meanwhile. Figma's own field cannot be used:
// what is typed in it filters Figma's list, which is still there under ours, shows the text
// in the first font it finds and has Return choose that one. With the option to search all
// fonts (searchall) there is no field of ours, and typing in Figma's goes back to its list.
//
// Figma's list has only the rows in view in the page, and uses each again for another font
// as it scrolls, so nothing is put on a row: the stars are drawn by the stylesheet, on the
// row's own pseudo-elements, and a favorite's is kept by a rule this writes for its name,
// which Figma has on every row (data-family-name). A click at a row's end is the star's: it
// is taken before the page hears of it, so that it does not also choose the font.
//
// The favorites are kept in the browser's storage for figma.com, so they are the same in
// every file and tab: a name each, and the picture Figma's row has of the name in its font,
// as the numbers and paths it is made of, taken from the row when it is seen. It is drawn
// again from those as elements, never as markup. What is ours in the picker is looked for
// as the page changes.
var KEY = 'figmod.favoriteFonts';
var GATE = 'html[data-figmod-plugins~="favorite-fonts"]:not([data-figmod-off])';
var PICKER = '[data-testid="font-picker-wrapper-div"]';
var ROW = '[data-testid="font-list-div"] button[data-family-name]';
var FILTERS = '[class*="font_picker--fontPickerFontSetRow"]';
var SEARCH = '[data-testid="font-picker-search-input"]';
var TOGGLE = 'data-figmod-favorite-fonts';
var LIST = 'data-figmod-favorite-fonts-list';
var FIELD = 'data-figmod-favorite-fonts-search';
var MARKED = 'data-marked';
var SVG = 'http://www.w3.org/2000/svg';
// Figma's own mark for emptying a search, from its field.
var CLEAR = 'M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14m0 1a6 6 0 1 0 0 12 6 6 0 0 0 0-12m2.147 3.146a.5.5 0 1 1 .707.708L12.707 12l2.147 2.146.064.079a.5.5 0 0 1-.693.693l-.078-.064L12 12.707l-2.146 2.146a.5.5 0 1 1-.707-.707L11.293 12 9.147 9.854a.5.5 0 1 1 .707-.708L12 11.293z';
// How much of a row's end is its star's, and the most a picture's paths may come to.
var STAR = 34;
var PATHS = 30000;
// How long a favorite is marked before the text is shown in it: Figma's own wait.
var REST = 50;
var favorites = [], showing = false, rules = null, resting = 0;
// What is typed in our field, the favorites it finds, and which of them is marked.
var query = '', found = [], marked = -1;

// Whether a picture is what one of Figma's is: two sizes, a box, and paths.
function sound(picture) {
  return !!picture && isFinite(picture.width) && picture.width > 0 && isFinite(picture.height) && picture.height > 0 &&
    typeof picture.box === 'string' && /^[-\d. ]+$/.test(picture.box) && Array.isArray(picture.paths) && picture.paths.length > 0 &&
    picture.paths.every(function (path) { return typeof path === 'string'; }) && picture.paths.join('').length <= PATHS;
}

// The picture a row of Figma's has of its font's name, or null where it has none yet.
function pictureOf(row) {
  var drawn = row.querySelector('svg[viewBox]');
  if (!drawn) return null;
  var picture = {
    width: parseFloat(drawn.getAttribute('width')),
    height: parseFloat(drawn.getAttribute('height')),
    box: drawn.getAttribute('viewBox'),
    paths: [].map.call(drawn.querySelectorAll('path'), function (path) { return path.getAttribute('d'); }).filter(Boolean)
  };
  return sound(picture) ? picture : null;
}

function icon(paths, attributes) {
  var drawn = document.createElementNS(SVG, 'svg');
  Object.keys(attributes).forEach(function (name) { drawn.setAttribute(name, attributes[name]); });
  drawn.setAttribute('aria-hidden', 'true');
  paths.forEach(function (path) { drawn.appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', path); });
  return drawn;
}

function read() {
  try {
    var kept = JSON.parse(localStorage.getItem(KEY));
    favorites = (Array.isArray(kept) ? kept : []).filter(function (font) {
      return font && typeof font.family === 'string';
    }).map(function (font) {
      return { family: font.family, picture: sound(font.picture) ? font.picture : null };
    });
  } catch (e) { favorites = []; }
}

function write() {
  try { localStorage.setItem(KEY, JSON.stringify(favorites)); } catch (e) {}
}

function find(family) {
  return favorites.filter(function (font) { return font.family === family; })[0] || null;
}

// The rules that keep the star of each favorite, and the fade behind it, in a stylesheet of
// the plugin's own. A name goes into them as a string, with what would end one escaped.
function mark() {
  if (!rules) {
    rules = document.createElement('style');
    document.head.appendChild(rules);
  }
  var rows = favorites.map(function (font) {
    return GATE + ' ' + PICKER + ' ' + ROW.replace('[data-family-name]', '[data-family-name="' + font.family.replace(/["\\]/g, '\\$&').replace(/[\n\r\f]/g, ' ') + '"]');
  });
  rules.textContent = rows.length ?
    rows.map(function (row) { return row + '::before'; }).join(',\n') + ' { opacity: 1; }\n' +
    rows.map(function (row) { return row + '::after'; }).join(',\n') + ' { opacity: 1; background-color: var(--color-icon); mask-image: var(--figmod-favorite-fonts-starred); }' : '';
}

// Ends the text being shown in a favorite, and the wait for it.
function quiet() {
  clearTimeout(resting);
  figmod.previewFont(null);
}

// Marks one of the favorites found, or none, and shows the text in it once it has rested.
function point(at) {
  var list = document.querySelector('[' + LIST + ']');
  marked = at >= 0 && at < found.length ? at : -1;
  [].forEach.call(list ? list.querySelectorAll('button') : [], function (row, n) {
    if (n === marked) row.setAttribute(MARKED, ''); else row.removeAttribute(MARKED);
  });
  if (marked < 0) return quiet();
  clearTimeout(resting);
  var family = found[marked].family;
  resting = setTimeout(function () { figmod.previewFont(family); }, REST);
}

// Makes a font a favorite, with the picture its row has, or no longer one.
function flip(family, row) {
  var font = find(family);
  if (font) favorites.splice(favorites.indexOf(font), 1);
  else favorites.push({ family: family, picture: row ? pictureOf(row) : null });
  favorites.sort(function (a, b) { return a.family.localeCompare(b.family); });
  write();
  mark();
  show();
}

function atStar(event, row) {
  return event.clientX >= row.getBoundingClientRect().right - STAR;
}

// A click at the end of one of Figma's rows is its star's, and goes no further.
function clicked(event) {
  var row = event.target && event.target.closest ? event.target.closest(PICKER + ' ' + ROW) : null;
  if (!row || !atStar(event, row)) return;
  event.preventDefault();
  event.stopPropagation();
  flip(row.getAttribute('data-family-name'), row);
}

// With the option to search all fonts, typing in Figma's search goes back to Figma's list.
function typed(event) {
  if (!showing || !figmod.options.searchall || !event.target.matches || !event.target.matches(SEARCH) || !event.target.value) return;
  showing = false;
  show();
}

// A press on what is ours leaves the focus where it was, in the search.
function held(event) {
  event.preventDefault();
}

// The arrows move the mark and Return chooses what is marked. They go no further: Figma's
// own picker would move its mark in the list under ours, and choose from it. Esc is left to
// Figma, which closes the picker.
function keyed(event) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    point(Math.max(0, Math.min(found.length - 1, marked + (event.key === 'ArrowDown' ? 1 : -1))));
    var row = document.querySelector('[' + LIST + '] > [' + MARKED + ']');
    if (row) row.scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter') {
    if (marked >= 0) figmod.chooseFont(found[marked].family);
  } else return;
  event.preventDefault();
  event.stopPropagation();
}

function favorite(font, at) {
  var row = document.createElement('button');
  row.type = 'button';
  row.setAttribute('aria-label', font.family);
  if (font.picture) row.appendChild(icon(font.picture.paths, { width: font.picture.width, height: font.picture.height, viewBox: font.picture.box }));
  else row.appendChild(document.createElement('span')).textContent = font.family;
  row.addEventListener('mousedown', held);
  row.addEventListener('mouseenter', function () { point(at); });
  row.addEventListener('click', function (event) {
    if (!atStar(event, row)) return void figmod.chooseFont(font.family);
    quiet();
    flip(font.family);
  });
  return row;
}

// A favorite that has no picture yet takes the one of its row in Figma's list, once seen.
function pictures(picker) {
  var taken = false;
  [].forEach.call(picker.querySelectorAll(ROW), function (row) {
    var font = find(row.getAttribute('data-family-name'));
    if (!font || font.picture) return;
    font.picture = pictureOf(row);
    taken = taken || !!font.picture;
  });
  if (taken) write();
}

// Our field for a search of the favorites, in Figma's own, after its input: the input and,
// while there is something in it, a button that empties it, as Figma's field has.
function field(picker) {
  var theirs = picker.querySelector(SEARCH), box = theirs && theirs.parentElement;
  if (!box || box.querySelector('[' + FIELD + ']')) return;
  var input = document.createElement('input'), clear = document.createElement('button');
  input.type = 'text';
  input.setAttribute(FIELD, '');
  input.setAttribute('placeholder', 'Search favorites');
  input.setAttribute('aria-label', 'Search favorites');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');
  input.value = query;
  input.addEventListener('keydown', keyed);
  input.addEventListener('input', function () {
    query = input.value;
    show();
    // What is typed marks the first favorite it finds, as Figma's search does its own.
    point(query ? 0 : -1);
  });
  clear.type = 'button';
  clear.setAttribute(FIELD, '');
  clear.setAttribute('aria-label', 'Clear search');
  clear.tabIndex = -1;
  clear.appendChild(icon([CLEAR], { viewBox: '0 0 24 24' }));
  clear.addEventListener('mousedown', held);
  clear.addEventListener('click', function () {
    input.value = query = '';
    show();
    point(-1);
  });
  box.appendChild(input);
  box.appendChild(clear);
  input.focus();
}

// Takes our field away and has the focus back in Figma's.
function unfield(picker) {
  var ours = picker.querySelectorAll('[' + FIELD + ']');
  if (!ours.length) return;
  [].forEach.call(ours, function (part) { part.remove(); });
  query = '';
  // As Figma does when the picker opens: the focus, and all that is in the field selected,
  // which is the text's font and not a search, so that typing takes its place.
  var theirs = picker.querySelector(SEARCH);
  if (!theirs) return;
  theirs.focus();
  theirs.select();
}

// The favorites that have every word typed in their name.
function search() {
  var words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return favorites.filter(function (font) {
    var name = font.family.toLowerCase();
    return words.every(function (word) { return name.indexOf(word) >= 0; });
  });
}

// What is ours in the picker that is open, as it is to be now. Figma has no row for its
// filter menu while its own search has something typed in it: the button goes with the row,
// and the favorites are not listed then.
function show() {
  var picker = document.querySelector(PICKER);
  if (!picker) {
    showing = false;
    query = '';
    return;
  }
  var filters = picker.querySelector(FILTERS), toggle = filters && filters.querySelector('[' + TOGGLE + ']');
  if (!filters) showing = false;
  else if (!toggle) {
    read();
    mark();
    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.setAttribute(TOGGLE, '');
    toggle.setAttribute('aria-label', 'Favorite fonts');
    toggle.setAttribute('data-tooltip-type', 'text');
    toggle.setAttribute('data-tooltip', 'Favorite fonts');
    toggle.addEventListener('mousedown', held);
    toggle.addEventListener('click', function () {
      showing = !showing;
      show();
    });
    filters.appendChild(toggle);
  }
  if (toggle && toggle.getAttribute('aria-pressed') !== String(showing)) toggle.setAttribute('aria-pressed', String(showing));
  pictures(picker);
  var list = picker.querySelector('[' + LIST + ']');
  if (!showing) {
    if (list) {
      list.remove();
      quiet();
    }
    found = [];
    marked = -1;
    return unfield(picker);
  }
  if (!list) {
    list = document.createElement('div');
    list.setAttribute(LIST, '');
    // The pointer gone from the list, the mark is the search's again: its first, or none.
    list.addEventListener('mouseleave', function () { point(query ? 0 : -1); });
    picker.appendChild(list);
  }
  if (figmod.options.searchall) unfield(picker); else field(picker);
  var clear = picker.querySelector('button[' + FIELD + ']');
  if (clear) clear.hidden = !query;
  // From under the filters to the picker's foot, over Figma's list, which stays as it is.
  var top = filters.offsetTop + filters.offsetHeight + 'px';
  if (list.style.top !== top) list.style.top = top;
  // Only what differs is written.
  found = search();
  var listed = JSON.stringify([query, found.map(function (font) { return [font.family, !!font.picture]; })]);
  if (list.getAttribute('data-listed') === listed) return;
  list.setAttribute('data-listed', listed);
  marked = -1;
  if (found.length) list.replaceChildren.apply(list, found.map(favorite));
  else {
    var none = document.createElement('p');
    none.textContent = favorites.length ? 'No favorites match.' : 'No favorites yet. Point at a font and click its star.';
    list.replaceChildren(none);
  }
}

figmod.plugin({
  start: function () {
    read();
    mark();
    window.addEventListener('click', clicked, true);
    window.addEventListener('input', typed, true);
    var due = false;
    figmod.observe(function () {
      if (due) return;
      due = true;
      requestAnimationFrame(function () { due = false; show(); });
    });
    show();
  },
  stop: function () {
    window.removeEventListener('click', clicked, true);
    window.removeEventListener('input', typed, true);
    var picker = document.querySelector(PICKER);
    if (picker && picker.querySelector('[' + LIST + ']')) quiet();
    if (picker) unfield(picker);
    [].forEach.call(document.querySelectorAll('[' + TOGGLE + '], [' + LIST + ']'), function (ours) { ours.remove(); });
    if (rules) rules.remove();
    rules = null;
    showing = false;
    query = '';
    found = [];
    marked = -1;
  }
});
