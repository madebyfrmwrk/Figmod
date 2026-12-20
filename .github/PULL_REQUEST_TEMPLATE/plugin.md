<!-- For a pull request that adds or changes a plugin. Open it with ?template=plugin.md on the
     compare page’s address. The guide is plugins/README.md. -->

## What the plugin does

<!-- One or two sentences, and a picture of it in Figma. The picture must show nothing private. -->

## Checklist

- [ ] `node scripts/check-plugins.js` passes.
- [ ] I ran it in Figma through the proxy, turned it on and off, and changed each option.
- [ ] It fetches and sends nothing.
- [ ] It writes nothing into the document, and sends no input into Figma.
- [ ] It calls nothing of Figma’s own to see what it gives back.
- [ ] It finds what it changes by test ids, roles and attributes, not by words on the screen or hashed class names.
- [ ] Turned off, it leaves nothing behind.
- [ ] Where Figma has changed and what it looks for is not there, it does nothing.
- [ ] Its source is as I wrote it: not minified, not generated.
