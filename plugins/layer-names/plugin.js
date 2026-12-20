'use strict';
// Full layer names: a layer's name that runs out of the Layers panel is given a tooltip with
// all of it.
//
// Figma does not shorten a long name: the panel scrolls sideways, and the name runs on under
// its edge. A name is the element whose test id ends "-layers-panel-row", which has no box of
// its own, so its text's box is asked whether it reaches past the panel's. That is asked when
// the pointer comes over a name, not as the rows come and go: the panel makes and unmakes
// rows as it scrolls, and measuring each would be work for names nobody points at. The
// tooltip is the browser's own, from a title, and a name given one is marked so that stopping
// can take every one away again.
var NAME = '[data-testid$="-layers-panel-row"]';
var PANEL = '[data-fpl-scroll-x]';
var MARK = 'data-figmod-layer-names';

// Whether the name's text reaches past either side of the panel it scrolls in.
function cut(name) {
  var text = name.firstElementChild, panel = name.closest(PANEL);
  if (!text || !panel) return false;
  var box = text.getBoundingClientRect(), room = panel.getBoundingClientRect();
  return box.left < room.left || box.right > room.right;
}

function over(event) {
  var name = event.target && event.target.closest ? event.target.closest(NAME) : null;
  if (!name) return;
  // A title that is not ours is Figma's, and stays.
  if (name.hasAttribute('title') && !name.hasAttribute(MARK)) return;
  var text = cut(name) ? name.textContent : null;
  // Only what differs is written.
  if (text === null) {
    if (name.hasAttribute(MARK)) { name.removeAttribute('title'); name.removeAttribute(MARK); }
  } else if (name.getAttribute('title') !== text) {
    name.setAttribute('title', text);
    name.setAttribute(MARK, '');
  }
}

figmod.plugin({
  start: function () {
    document.addEventListener('mouseover', over, true);
  },
  stop: function () {
    document.removeEventListener('mouseover', over, true);
    var marked = document.querySelectorAll('[' + MARK + ']');
    for (var i = 0; i < marked.length; i++) {
      marked[i].removeAttribute('title');
      marked[i].removeAttribute(MARK);
    }
  }
});
