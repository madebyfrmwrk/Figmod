'use strict';
// Version history frame: while a file is in version history, where nothing can be edited
// and Figma says little of it, a frame round the canvas and a lip on it that says so.
//
// Whether the file is there the host says (figmod.viewingHistory). The frame is an element
// of the plugin's own, put in the box Figma holds the canvas in, which is the window's size
// and at its corner: in there it is over the canvas and under the toolbar and the panels,
// with no depth to be given. It is placed here, from boxes of Figma's:
//
//   - The canvas inside its rulers is the box Figma lays over it for comments, which begins
//     where the rulers end, or where the canvas does when they are not shown. A ruler ends
//     in a line, drawn in the first pixel past it, and the frame begins after the line.
//   - A toolbar docked along an edge of the canvas takes that edge, and the frame ends where
//     the toolbar begins. Figmod says so on <html>, and the toolbar's strip is measured:
//     across the foot and down the right the canvas's box is ended short already, and at the
//     top and down the left it is not. A toolbar that is afloat, or docked without spanning
//     its edge, is over the frame and changes nothing.
//
// The lip is on the frame's top, and on its foot where the toolbar is at the top.
//
// The canvas's box changes its size with no change to what is in the page, as a panel is
// dragged wider or the rulers are hidden, so its size is watched for itself: the frame is
// with the canvas's edge in the same frame, and not half a second behind it.
var MARK = 'data-figmod-history-frame';
var SHOWN = 'data-shown';
var PAGE = '[class*="fullscreen_view--page"]';
var frame = null, timer = 0, asked = false;
// What watches the canvas's box, and the box it watches: Figma makes that box again.
var sizes = null, watched = null;

// Where the frame is to be in the window, or null where there is no canvas.
function place(page) {
  var canvas = page.querySelector(':scope > [data-comment-interaction]');
  if (!canvas) return null;
  // Its size is watched from here on, in the place of the one Figma had before it.
  if (canvas !== watched && sizes) {
    if (watched) sizes.unobserve(watched);
    sizes.observe(watched = canvas);
  }
  var at = canvas.getBoundingClientRect(), box = { top: at.top, right: at.right, bottom: at.bottom, left: at.left };
  var ruled = page.querySelector(':scope > [data-forward-events-to-fullscreen]');
  var whole = ruled ? ruled.getBoundingClientRect() : at;
  if (box.top > whole.top) box.top += 1;
  if (box.left > whole.left) box.left += 1;
  var html = document.documentElement, side = html.getAttribute('data-figmod-toolbar-position') || 'bottom';
  var strip = html.hasAttribute('data-figmod-toolbar-spans') ? document.querySelector('[data-testid="positioned-design-toolbelt"]') : null;
  var bar = strip ? strip.getBoundingClientRect() : null;
  // Only a toolbar that is over the canvas's box: one Figma has put away is out of the window.
  if (bar && bar.width && bar.height && bar.left < box.right && bar.right > box.left && bar.top < box.bottom && bar.bottom > box.top) {
    if (side === 'top') box.top = bar.bottom;
    else if (side === 'left') box.left = bar.right;
    else if (side === 'right') box.right = bar.left;
    else box.bottom = bar.top;
  }
  box.lip = side === 'top' ? 'bottom' : 'top';
  return box;
}

function show() {
  var page = figmod.viewingHistory() ? document.querySelector(PAGE) : null, at = page ? place(page) : null;
  if (!at || at.right - at.left < 1 || at.bottom - at.top < 1) {
    if (frame) frame.removeAttribute(SHOWN);
    return;
  }
  if (!frame) {
    frame = document.createElement('div');
    frame.setAttribute(MARK, '');
    frame.appendChild(document.createElement('span')).textContent = 'Version history';
  }
  // Figma can make the box again, and what was in it is gone with it.
  if (frame.parentNode !== page) page.appendChild(frame);
  // Placed in the box, which is at the window's corner as far as has been seen.
  // Its edges are put on whole pixels, each for itself, so that the far ones are where the
  // canvas's are and not a width's rounding off.
  var origin = page.getBoundingClientRect();
  var left = Math.round(at.left - origin.left), top = Math.round(at.top - origin.top);
  var style = { left: left, top: top, width: Math.round(at.right - origin.left) - left, height: Math.round(at.bottom - origin.top) - top };
  // Only what differs is written.
  Object.keys(style).forEach(function (key) {
    var value = style[key] + 'px';
    if (frame.style[key] !== value) frame.style[key] = value;
  });
  if (frame.getAttribute('data-lip') !== at.lip) frame.setAttribute('data-lip', at.lip);
  if (!frame.hasAttribute(SHOWN)) {
    // Read once, so that where it is has been taken in before it starts to show.
    void frame.offsetWidth;
    frame.setAttribute(SHOWN, '');
  }
}

figmod.plugin({
  start: function () {
    sizes = new ResizeObserver(show);
    // What changes with nothing to watch, as where the toolbar is does: twice a second.
    timer = setInterval(show, 500);
    // Going into version history and leaving it change the page: asked again as the page
    // changes, once a frame at most.
    figmod.observe(function () {
      if (asked) return;
      asked = true;
      requestAnimationFrame(function () { asked = false; show(); });
    });
    show();
  },
  stop: function () {
    clearInterval(timer);
    sizes.disconnect();
    if (frame) frame.remove();
    frame = sizes = watched = null;
    asked = false;
  }
});
