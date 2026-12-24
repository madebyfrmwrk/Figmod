'use strict';
// Extended export options: WebP, AVIF, TIFF, BMP, HEIC and HEIF among the formats of the
// Export section's rows, beside Figma's PNG, JPG, SVG and PDF.
//
// The plugin only asks for them: those its options have on, at the quality its option
// names. A format that is off is no longer offered, and a row that has it keeps it.
// Figmod does the rest, since a plugin's script reaches nothing outside the page: it adds
// the formats to a row's menu, has Figma write the row on the user's own choice, turns
// what Figma exports into the format, and has the Mac app ask where to save it.
//
// In the file such a row is a PNG row whose suffix ends in the format, ".webp": Figma's
// files hold no other format. So it stays what it is on another Mac with Figmod, and
// without Figmod it exports "name.webp.png". HEIF is the HEIC picture under its other
// name, which is all a Mac writes.
figmod.plugin({
  start: function () {
    var options = figmod.options;
    figmod.exportFormats({
      formats: ['webp', 'avif', 'tiff', 'bmp', 'heic', 'heif'].filter(function (format) { return options[format]; }),
      quality: parseInt(options.quality, 10)
    });
  }
});
