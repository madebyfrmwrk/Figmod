'use strict';
// Layer colors: a layer is given a color from its right-click menu, and its row in the
// Layers panel is tinted in it, with the rows of everything inside it.
//
// The color is a word kept on the layer, in the file (figmod.keepLayerWord), so it goes
// where the layer goes and whoever opens the file with this plugin on sees it. Giving one
// is an edit of the user's own, and one step to undo.
//
// The menu's items are Figma's own, in a submenu of the menu a right click on a layer
// brings up, in the Layers panel or on the canvas (figmod.layerMenu): this names them and
// is told which was chosen, for the layers the menu is of.
//
// A row of the Layers panel says whose it is: its name's element has the layer's id in its
// test id. So each row in the page is marked with its layer's color, or with the color of
// the nearest layer it is in that has one (figmod.layerWords), and the stylesheet tints
// what is marked. The panel has only the rows in view in the page, and makes a row anew as
// it is scrolled to: they are marked as they come, in the same turn, so none is seen bare.
// And every so often besides, for what changes with nothing new in the page: a color undone,
// or given by somebody else in the file.
//
// A layer that has a color and the rows of what is inside it are tinted as one block, so
// the first and the last row of each are marked as its ends, which the stylesheet rounds:
// the rows are in the page in the order they are shown. A block is one layer's, not one
// color's: two layers side by side that were each given the same color are two blocks, as
// two of different colors are. A layer given the color of the layer it is in is of that
// layer's block, as one given none is: which of the two it was is not to be seen.
var COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'];
var PANEL = '[data-testid="objects-panel"]';
var ROW = PANEL + ' [role="row"]';
var NAME = '[data-testid$="-layers-panel-row"]';
var ENDS = '-layers-panel-row'.length;
var MARK = 'data-figmod-layer-colors';
var ENDS_MARK = 'data-figmod-layer-colors-ends';
var timer = 0;

// The id of the layer a row is of, or null for a row that names none.
function layerOf(row) {
  var name = row.querySelector(NAME);
  return name ? name.getAttribute('data-testid').slice(0, -ENDS) : null;
}

// Has an element say something by an attribute, or nothing by not having it. Only what
// differs is written.
function say(el, name, value) {
  if (value === null) { if (el.hasAttribute(name)) el.removeAttribute(name); }
  else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

// Marks every row in the page with the color it is to have and with whether it is the
// first or the last row of its block, and takes the marks off one that is to have none.
// Rows are of one block where their color comes down from one layer (figmod.layerWords
// says from which): that layer's own row and the rows of what has its color inside it.
function mark() {
  var rows = document.querySelectorAll(ROW), ids = [];
  for (var i = 0; i < rows.length; i++) ids.push(layerOf(rows[i]) || '');
  var words = ids.length ? figmod.layerWords(ids, COLORS) : [];
  if (!words) return;
  var shown = words.map(function (said) {
    return said && COLORS.indexOf(said.word) >= 0 && (said.own || figmod.options.inside) ? said : null;
  });
  var block = function (n) { return shown[n] ? shown[n].from : null; };
  for (var n = 0; n < rows.length; n++) {
    var ends = shown[n] ? [block(n - 1) !== block(n) ? 'first' : '', block(n + 1) !== block(n) ? 'last' : ''].filter(Boolean) : [];
    say(rows[n], MARK, shown[n] ? shown[n].word : null);
    say(rows[n], ENDS_MARK, ends.length ? ends.join(' ') : null);
  }
}

// Whether a change to the page was to the Layers panel, or brought it.
function ofPanel(change) {
  var where = change.target;
  if (where.nodeType === 1 && where.closest(PANEL)) return true;
  for (var i = 0; i < change.addedNodes.length; i++) {
    var added = change.addedNodes[i];
    if (added.nodeType === 1 && (added.matches(PANEL) || added.querySelector(PANEL))) return true;
  }
  return false;
}

// The item to tick for the layers a menu is of: the color they all have for their own,
// None where none of them has one, and nothing where they differ.
function ticked(ids) {
  var words = figmod.layerWords(ids, COLORS) || [], own = words.map(function (said) { return said && said.own && COLORS.indexOf(said.word) >= 0 ? said.word : 'none'; });
  return own.length && own.every(function (word) { return word === own[0]; }) ? own[0] : null;
}

figmod.plugin({
  start: function () {
    figmod.layerMenu({
      title: 'Layer color',
      items: [
        { id: 'red', title: 'Red' }, { id: 'orange', title: 'Orange' }, { id: 'yellow', title: 'Yellow' }, { id: 'green', title: 'Green' },
        { id: 'blue', title: 'Blue' }, { id: 'purple', title: 'Purple' }, { id: 'gray', title: 'Gray' }, { id: 'none', title: 'None' }
      ],
      checked: ticked,
      choose: function (id, ids) {
        if (figmod.keepLayerWord(ids, id === 'none' ? '' : id)) mark();
      }
    });
    figmod.observe(function (changes) {
      if (changes.some(ofPanel)) mark();
    });
    timer = setInterval(function () { if (!document.hidden) mark(); }, 100);
    mark();
  },
  stop: function () {
    clearInterval(timer);
    var marked = document.querySelectorAll('[' + MARK + ']');
    for (var i = 0; i < marked.length; i++) {
      marked[i].removeAttribute(MARK);
      marked[i].removeAttribute(ENDS_MARK);
    }
  }
});
