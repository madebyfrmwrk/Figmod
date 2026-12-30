'use strict';
// Always show min and max: a layer's min and max width and height stay in view in the
// Design panel's Layout section.
//
// Figma shows a limit's field only once it is asked for from the W or H field, and puts it
// away again, so a limit that is set cannot be seen at a glance. The fields are Figma's
// own, and the host keeps them in view (figmod.sizeLimits) as the option says: a field for
// each of the four, by holding open the panel's own state of which show, or only the limits
// that have a value, which Figma has built and left off. Nothing is drawn here and nothing
// is set in a file.
figmod.plugin({
  start: function () {
    figmod.sizeLimits(figmod.options.show);
  }
});
