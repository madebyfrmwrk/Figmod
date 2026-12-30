'use strict';
// Import EPS: an EPS dropped on the canvas, or pasted, comes in as vectors.
//
// Figma reads no EPS and says the file failed to import. The host has each one read by the
// proxy, which runs the PostScript an EPS is and gives back what it drew as SVG, and hands
// Figma the SVG in its place (figmod.importEPS): the rest is Figma importing an SVG. Nothing
// leaves the Mac.
figmod.plugin({
  start: function () { figmod.importEPS(); }
});
