'use strict';
// Import PDF: a PDF dropped on the canvas, or pasted, comes in as vectors, a frame a page.
//
// Figma takes no PDF on the canvas and says PDF import is not supported. The host has each
// one read by the proxy, which draws its pages by the machine that reads EPS and gives back
// each page as SVG, and hands Figma those in the PDF's place (figmod.importPDF): the rest
// is Figma importing SVG. Nothing leaves the Mac.
//
// A page of a PDF has no ground of its own, and is shown on white paper by whatever shows
// it: with the option on, each page comes in on a white rectangle. Text comes in as text
// that can be edited, a layer a line, in the PDF's font where the Mac has it, or, by the
// other option, as the outlines of its letters, which is how it looks whatever fonts the
// Mac has.
figmod.plugin({
  start: function () { figmod.importPDF({ paper: figmod.options.paper, text: figmod.options.text }); }
});
