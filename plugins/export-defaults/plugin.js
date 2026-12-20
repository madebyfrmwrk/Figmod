'use strict';
// Export defaults: the format the Export section's "+" adds, by what is selected.
//
// Figma adds PNG whatever the layer is. Here each kind of layer has a format of its own,
// which the options name: vectors and shapes, what holds layers (frames, groups, components),
// images, and text, and for PNG and JPG a size too, typed as in Figma's own row. The plugin
// only says which format and size go with which kind. Figmod has
// Figma's own "+" add it, by the code Figma adds a format with, on the click that would have
// added PNG: nothing is added that the user did not ask for, and a row can be changed or
// taken out as any other.
//
// Left as Figma has it: the page's own export, with nothing selected; layers selected
// together whose formats differ; and Motion's timeline, where "+" adds a video.
figmod.plugin({
  start: function () {
    var options = figmod.options, wanted = {};
    ['vector', 'frame', 'image', 'text'].forEach(function (kind) {
      wanted[kind] = { format: options[kind], size: options[kind + 'size'] };
    });
    figmod.exportDefaults(wanted);
  }
});
