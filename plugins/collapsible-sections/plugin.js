'use strict';
// Collapsible sections: a click on a section's title in the right panel collapses it, and
// another expands it.
//
// A section of the panel is a block with a line at its foot, and its heading is the row
// across its head, which holds its title and its buttons. Figma builds that row six ways
// (seen live, 22 December 2026) and names only some of them. What they share is the title:
// an <h2>, or Figma's older title element, which has the <h2> in it or the words alone. So
// a heading is found from its title, as the first element from the title up that is as wide
// as the section. Both are marked, the section with whether it is open, and the stylesheet
// does the rest: nothing is put into the page but those two attributes.
//
// What is collapsed is kept in Figma's storage by the section's title, so it holds in every
// file and through a restart, and another tab hears of a change as it is made. The title's
// words are only the key: nothing is looked for by them.
//
// A section with nothing in it has nothing to collapse. Figma draws its title as a button
// there, one that adds an item when pressed, and by that button it is told. That is left
// as it is: a title adds the first item, as the section's "+" does, and from then on
// collapses and expands. Either expands the section if it was kept as collapsed, so that
// what was added shows. Figma adds on the press, so by the click that ends the same press
// the section has something in it: that click is not taken for one on its title.
//
// Styles is told another way, its title's button there having no name of its own: with no
// style in it, its heading is all the section has.
//
// Where Figma collapses a panel itself, as in Dev Mode, its own chevron shows in the
// heading, and that section is left to Figma.
var PANEL = '[data-testid="properties-panel"]';
var SECTION = 'data-figmod-collapsible-sections';
var HEADING = SECTION + '-heading';
var KEY = 'figmod.collapsedSections';
var TITLE = 'h2, [class*="panel_title--panelTitle--"]';
var EMPTY_TITLE = 'button[class*="panel_title--panelTitle--"]';
var FIGMA_CHEVRON = '[class*="collapsible_panel--icon--"]:not([class*="collapsible_panel--hiddenIcon--"])';
var ADD = '[class*="--addButton"], [data-testid$="addButton"]';
var CONTROL = 'button, input, label, select, textarea, a, [role="button"], [contenteditable="true"]';
var closed = Object.create(null), adding = false;

function read() {
  closed = Object.create(null);
  try {
    var kept = JSON.parse(localStorage.getItem(KEY));
    (Array.isArray(kept) ? kept : []).forEach(function (name) {
      if (typeof name === 'string') closed[name] = true;
    });
  } catch (e) {}
}

function write() {
  try { localStorage.setItem(KEY, JSON.stringify(Object.keys(closed))); } catch (e) {}
}

// The section a title is in: the nearest block round it with a line at its foot. None for a
// title that is not displayed.
function sectionOf(title, panel) {
  for (var at = title.parentElement; at && at !== panel; at = at.parentElement) {
    if (getComputedStyle(at).borderBottomWidth !== '0px') return at.clientWidth ? at : null;
  }
  return null;
}

// The heading a title is in: the row across its section, or the title where it is that row.
function headingOf(title, section) {
  for (var at = title; at !== section; at = at.parentElement) {
    if (at.offsetWidth >= section.clientWidth) return at;
  }
  return null;
}

// Whether a heading is all its section has: nothing is beside it, nor beside what holds it.
function alone(heading, section) {
  for (var at = heading; at !== section; at = at.parentElement) {
    if (at.parentElement.childElementCount > 1) return false;
  }
  return true;
}

function titleOf(heading) {
  return (heading.matches(TITLE) ? heading : heading.querySelector(TITLE)).textContent;
}

function put(element, name, value) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function unmark(marked) {
  marked.removeAttribute(HEADING);
  marked.removeAttribute(SECTION);
}

// Marks every section of the panel and its heading, and takes the marks off what is one no
// longer. A section has one heading: the first title in it.
function mark() {
  var panel = document.querySelector(PANEL), headings = [], sections = [];
  [].forEach.call(panel ? panel.querySelectorAll(TITLE) : [], function (title) {
    var section = sectionOf(title, panel);
    var heading = section && sections.indexOf(section) < 0 ? headingOf(title, section) : null;
    if (!heading || heading.querySelector(FIGMA_CHEVRON)) return;
    headings.push(heading);
    sections.push(section);
    put(heading, HEADING, '');
    var empty = heading.querySelector(EMPTY_TITLE) || alone(heading, section);
    put(section, SECTION, empty ? 'empty' : closed[title.textContent] ? 'closed' : 'open');
  });
  [].forEach.call(document.querySelectorAll('[' + HEADING + '], [' + SECTION + ']'), function (marked) {
    if (headings.indexOf(marked) < 0) marked.removeAttribute(HEADING);
    if (sections.indexOf(marked) < 0) marked.removeAttribute(SECTION);
  });
}

// Collapses or expands the section of a title, everywhere: the list is read again first,
// since another tab may have changed it. With the option for one at a time, expanding a
// section collapses the others the panel has.
function set(name, collapsed) {
  read();
  if (collapsed) {
    closed[name] = true;
  } else {
    delete closed[name];
    if (figmod.options.single) {
      [].forEach.call(document.querySelectorAll('[' + SECTION + '="open"] [' + HEADING + ']'), function (heading) {
        if (titleOf(heading) !== name) closed[titleOf(heading)] = true;
      });
    }
  }
  write();
  mark();
}

// The heading a press or a click of the main button is in, if it is in one.
function headingAt(event) {
  var at = event.target;
  return event.button === 0 && at.nodeType === 1 ? at.closest('[' + HEADING + ']') : null;
}

// A press that adds, on a section's "+" or on the title of one with nothing in it: the
// section is expanded before Figma adds to it, which it does on the press and not on the
// click. The click that follows a press in a section with nothing in it is noted as not
// one to collapse by.
function pressed(event) {
  var heading = headingAt(event), section = heading && heading.closest('[' + SECTION + ']');
  var adds = heading && event.target.closest(ADD + ', ' + EMPTY_TITLE);
  adding = !!section && section.getAttribute(SECTION) === 'empty';
  if (adds && heading.contains(adds) && closed[titleOf(heading)]) set(titleOf(heading), false);
}

// A click on a heading, and not on a control in it: its section is collapsed or expanded.
function clicked(event) {
  var heading = headingAt(event), section = heading && heading.closest('[' + SECTION + ']');
  if (!section || adding || section.getAttribute(SECTION) === 'empty') return;
  var control = event.target.closest(CONTROL);
  if (control && heading.contains(control)) return;
  set(titleOf(heading), !closed[titleOf(heading)]);
}

// Whether a change to the page is one to the panel: something in it, or the panel itself
// coming into the page.
function touches(panel, change) {
  return panel.contains(change.target) || [].some.call(change.addedNodes, function (node) { return node.contains(panel); });
}

function told(event) {
  if (event.key !== KEY) return;
  read();
  mark();
}

figmod.plugin({
  start: function () {
    read();
    window.addEventListener('pointerdown', pressed, true);
    window.addEventListener('click', clicked, true);
    window.addEventListener('storage', told);
    // Marked as a change is made, before the page is drawn again: a frame later, a section
    // Figma had made anew, as it does for another layer, was seen open before it collapsed.
    figmod.observe(function (changes) {
      var panel = document.querySelector(PANEL);
      if (panel && changes.some(function (change) { return touches(panel, change); })) mark();
    });
    mark();
  },
  stop: function () {
    window.removeEventListener('pointerdown', pressed, true);
    window.removeEventListener('click', clicked, true);
    window.removeEventListener('storage', told);
    [].forEach.call(document.querySelectorAll('[' + HEADING + '], [' + SECTION + ']'), unmark);
  }
});
