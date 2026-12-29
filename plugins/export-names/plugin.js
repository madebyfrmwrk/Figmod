'use strict';
// Clean export names: what Figma exports is saved under a clean name.
//
// Figma names a file after its layer, as the layer's name was typed: "Hero Section@2x.png".
// Here a name is lowered and whatever in it is not a letter or a digit becomes a hyphen, or
// an underscore where the option says so: "hero-section@2x.png". The plugin only says what
// a name becomes. Figmod asks it for each file as Figma hands the file over to be saved,
// keeps the file's extension, numbers two files that come out alike, and has the Export
// section's button and the rows of the Export dialog say the name the same way.
//
// A slash in a layer's name is a folder to Figma, and stays one: each name on the way is
// cleaned by itself. The scale at the end of a file's name is kept as it is, "@2x", since
// that is what reads it: so is the number Figma gives a second file of a name after it.
// Accents come off the Latin letters and no others: in most scripts a mark is part of the
// word, so a letter keeps its marks, and a mark left with no letter before it, as an
// emoji's is, goes with the emoji. A run of hyphens alone in a name stays a hyphen and one
// of underscores an underscore, so a name that is clean is not changed. A name with
// nothing left of it, one of symbols alone, is not answered for, and Figmod leaves it as
// Figma has it.
var SCALE = /@\d+(?:\.\d+)?x(?:-\d+)?$/;

function clean(name, separator) {
  var said = name.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').replace(/(^|[^\p{L}\p{N}\p{M}])\p{M}+/gu, '$1');
  said = said.replace(/['\u2019]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, function (run) {
    return /^-+$/.test(run) ? '-' : /^_+$/.test(run) ? '_' : separator;
  });
  return said.replace(/^[-_]+|[-_]+$/g, '').normalize('NFC');
}

figmod.plugin({
  start: function () {
    var separator = figmod.options.separator === 'underscore' ? '_' : '-';
    figmod.exportNames(function (name) {
      var parts = name.split('/'), last = parts.length - 1;
      var scale = SCALE.exec(parts[last]);
      if (scale) parts[last] = parts[last].slice(0, scale.index);
      parts = parts.map(function (part) { return clean(part, separator); });
      return parts.every(Boolean) ? parts.join('/') + (scale ? scale[0] : '') : null;
    });
  }
});
