'use strict';
// Selection fonts: the fonts of the selected text, as a section of the Design panel.
//
// Twice a second it asks which fonts the selection has (figmod.selectedFonts: those of the
// visible text layers selected and of those in what is selected, each family with its
// styles and how many layers have them, or of the part highlighted in a layer being edited)
// and lists them in a section of its own, which is there only while there is a font to
// list. A row is set out as a row of Figma's Selection colors is: a field with the font's
// name, and after it, while the pointer is over the row, a button that selects the layers
// that have the font (figmod.selectFont, which has Figma do it, on a click).
//
// A row is a family, with its styles after its name. Where the selection is all of one
// family a row is a style of it, lightest first, so that the layers of one weight can be
// selected: a click on a family's button leaves that family alone, and its weights are
// then the rows.
//
// The Design panel is a column of sections, each in a wrapper of Figma's own. Ours is put
// before the first of Layout guide and Export, which is where Selection colors ends when it
// is there, and is looked for again as the page changes: a section can come and go before
// it. It is an element of ours among Figma's, which React leaves where it is.
var MARK = 'data-figmod-selection-fonts';
var STYLES = 'data-styles';
var PANEL = '[class*="properties_panel--propertiesPanel"]';
var AFTER = '[data-testid="grids-panel"], [data-testid="fullscreen-export-panel"]';
var SVG = 'http://www.w3.org/2000/svg';
// Figma's own mark for selecting what has something, from the button of its Selection
// colors that selects the layers with a colour.
var TARGET = 'M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14m0 1a6 6 0 1 0 0 12 6 6 0 0 0 0-12m0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8m0 1a3 3 0 1 0 0 6 3 3 0 0 0 0-6m0 2a1 1 0 1 1 0 2 1 1 0 0 1 0-2';
var section = null, list = null, listed = null, timer = 0;

function build() {
  section = document.createElement('div');
  section.setAttribute(MARK, '');
  section.appendChild(document.createElement('h2')).textContent = 'Selection fonts';
  list = section.appendChild(document.createElement('ul'));
}

// The wrapper of Figma's that ours goes before, or null where the panel has neither section.
function next() {
  var panel = document.querySelector(PANEL), at = panel && panel.querySelector(AFTER);
  while (at && at.parentElement !== panel) at = at.parentElement;
  return at;
}

// The button of a row, with the words Figma's own has for a colour: they are its tooltip,
// which Figma shows for what asks for one this way. It selects the layers with the family,
// or with the style of it where the row is a style.
function target(layers, family, style) {
  var button = document.createElement('button'), icon = button.appendChild(document.createElementNS(SVG, 'svg'));
  var says = 'Select ' + layers + ' using this font';
  button.type = 'button';
  button.setAttribute('aria-label', says);
  button.setAttribute('data-tooltip-type', 'text');
  button.setAttribute('data-tooltip', says);
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', TARGET);
  button.addEventListener('click', function () {
    if (figmod.selectFont(family, style)) show();
  });
  return button;
}

// A row: a family and what is said after it, the styles of it or the one the row is.
function row(family, after, layers, style) {
  var item = document.createElement('li'), field = item.appendChild(document.createElement('div'));
  var name = field.appendChild(document.createElement('p'));
  name.appendChild(document.createElement('span')).textContent = family;
  name.appendChild(document.createElement('span')).textContent = after;
  item.appendChild(target(layers, family, style));
  return item;
}

// The rows for the fonts: a style each where there is one family, a family each otherwise.
function rows(fonts) {
  if (fonts.length === 1) {
    return fonts[0].styles.map(function (style) { return row(fonts[0].family, style.style, style.layers, style.style); });
  }
  return fonts.map(function (font) {
    return row(font.family, font.styles.map(function (style) { return style.style; }).join(', '), font.layers);
  });
}

function show() {
  var selected = figmod.selectedFonts(), before = selected && selected.fonts.length ? next() : null;
  if (!before) {
    if (section && section.isConnected) section.remove();
    return;
  }
  if (!section) build();
  // Only what differs is written.
  var fonts = JSON.stringify(selected);
  if (fonts !== listed) {
    listed = fonts;
    list.replaceChildren.apply(list, rows(selected.fonts));
    // Marked while the rows are styles: the stylesheet has the style as the row's name then.
    section.toggleAttribute(STYLES, selected.fonts.length === 1);
    // A selection too large to go through whole: the fonts are those of the part read.
    if (selected.more) list.appendChild(document.createElement('li')).textContent = 'More layers than could be read';
  }
  if (section.nextElementSibling !== before) before.parentElement.insertBefore(section, before);
}

figmod.plugin({
  start: function () {
    timer = setInterval(show, 500);
    var due = false;
    figmod.observe(function () {
      if (due) return;
      due = true;
      requestAnimationFrame(function () { due = false; show(); });
    });
    show();
  },
  stop: function () {
    clearInterval(timer);
    if (section) section.remove();
    section = list = listed = null;
  }
});
