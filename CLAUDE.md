# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Figmod is a UI and UX client mod for the **Figma desktop app**. Figma’s app is an Electron
shell that loads its interface from figma.com; Figmod runs a local proxy that injects a
stylesheet and a script into those pages. Nothing in `Figma.app` is modified: no bundle
patching, no re-signing. That is a hard rule of the project, not a preference.

Remote: `https://github.com/madebyfrmwrk/Figmod`. It is open source, under the MIT License.

```
proxy/figmod-proxy.js    the injecting proxy (plain Node, no dependencies)
proxy/figmod-plugins.js  how a plugin is read and what is asked of its manifest
proxy/figmod-eps.js      reads an EPS file: a PostScript interpreter that draws to SVG
proxy/figmod-pdf.js      reads a PDF file: its pages, drawn by the EPS reader’s interpreter
payload/figmod.css       themes, accent mapping, tab-strip rules
payload/figmod-apply.js  settings -> attributes on <html> + the accent's colour ramp
payload/figmod.js        canvas bridge, apply at load, 1 s settings poll, toolbar buttons
payload/figmod-tools.js  the toolbar's tools and actions: where Figma keeps each, and its icon
payload/figmod-cursors.js  Figma’s cursors as its engine holds them: shapes, not pictures
payload/figmod-shell.js  marks the tab strip’s tabs with what plugins’ scripts said of them
plugins/                 the plugins, a folder each; plugins/README.md is the guide to writing one
scripts/dev.sh           start/stop the proxy and relaunch Figma through it
scripts/check-plugins.js what CI asks of every plugin
scripts/plugin-preview.sh  renders a plugin's picture for the app
assets/                  README banner and logo artwork; assets/plugins/ has the pages the
                         plugins' pictures are rendered from
app/                     the Mac app (Swift 6, SwiftUI, XcodeGen)
```

There is no build step and no test suite for the proxy and payload. Check changes with
`node --check <file>` and by running them against Figma, and the plugins with
`node scripts/check-plugins.js`. `.github/workflows/check.yml` runs both.

The reasons behind each part are in the comments of the file that does it: the stylesheet’s
sections, the script’s, each plugin’s `plugin.js` and `plugin.css`. Read those before
changing a part, and match them.

## How it fits together

- **Proxy.** MITMs `www.figma.com` and `figma.com` only, with a self-signed certificate that
  Figma is told to accept by its public-key pin. Everything else is tunnelled blind;
  WebSockets are forwarded untouched. HTML documents get the payload before `</head>`. The
  payload files and the settings file are read fresh on every use, so editing them needs a
  page reload at most, never a proxy restart.
- **Settings.** One JSON file, named by `FIGMOD_SETTINGS`, whose keys are listed at the head
  of `proxy/figmod-proxy.js`. The proxy validates it (anything invalid is stock Figma),
  inlines it into the page as `window.__FIGMOD__.settings` and serves it at
  `/__figmod/settings`, which the page polls each second, and at once when the proxy, which
  watches the file, tells it of a change. The Mac app writes
  `~/Library/Application Support/Figmod/settings.json`.
- **Colours.** Figma declares its tokens on `<body>`, not on `<html>`: about 800 `--color-*`
  tokens that resolve through `--ramp-*` stops. The themes move the grey ramp and the accent
  replaces the blue ramps. Rules that target `<html>` alone do nothing.
- **Canvas.** The canvas is WASM and does not read CSS; Figma’s own script copies the colour
  tokens from `<body>` into the renderer. Every value that can reach those tokens must be
  plain hex, which is why the accent ramp is computed in JS.
- **Pinned tokens.** The fills given to new pages, frames and shapes stay at Figma’s values
  under every theme. A theme must never change what is written into a document.
- **Settings in the page** are attributes on `<html>` (`figmod-apply.js`), and every rule of
  the stylesheet is gated on them and on `:not([data-figmod-off])`.
- **What Figma does, Figmod asks Figma to do.** Tools, actions and shortcuts go through
  Figma’s own functions and its action dispatcher, never through synthetic clicks or keys.
  A change to a file or to the selection is made as an edit of the user’s and committed, so
  that it is one step to undo.
- **What the page is made of is read in the page.** Figma’s class names are hashed or
  atomic and change with every build; test ids, roles and React’s own records are what
  parts are told by. A saved copy of Figma’s code is not Figma.
- **Plugins.** A folder of `plugins/` named by its id, with `plugin.json` and any of
  `plugin.css`, `plugin.js` and `shell.css`. `plugins/README.md` is the guide, and
  `proxy/figmod-plugins.js` says what a sound manifest is. A plugin’s id is for good once it
  is released: settings and setups keep a plugin by it.
- **Tab strip.** A page of Figma’s own that the proxy never sees. With `FIGMOD_FIGMA` set,
  the proxy launches Figma itself with a debugging pipe and gives that page the stylesheet
  and settings. No plugin’s script runs there.
- **Lifetime.** Figma is the proxy’s child and exits when the proxy does; the proxy exits
  when Figma does. The Mac app waits for any Figma launch and relaunches it through a new
  proxy.

## Working against a live Figma

- The open document is somebody’s real work. Never mutate it: no `figma.*` writes, no
  synthetic input into Figma, no WASM memory writes. Reloading a tab is fine.
- Never call a function of Figma’s bindings to see what it gives back. Read their names and
  their source, and call only one known to be a reader: the same objects have functions
  that delete pages and flatten layers, and every one of them reports no arguments.
- Figma allows one instance. Testing a launch change means quitting the running Figma, so
  say so before doing it.
- **A mock of Figma has in it only what was read from Figma**, and a fix is not called done
  from a mock. Before a fix, the mock shows the bug with the code as it was. After, the fix
  is read back in the live page. Where it cannot be read back, say that it has not been
  seen.
- Temporary diagnostics go in a built copy of the app, never in the repository.
- Stop only processes you started, by PID. Never `pkill` by name.

## The Mac app

Build it with
`cd app && xcodegen generate && xcodebuild -project Figmod.xcodeproj -scheme Figmod -derivedDataPath build build`.
The Xcode project is written by XcodeGen from `project.yml` and is not in the repository, and
neither are `app/build/` and `app/Vendor/`. Run `app/scripts/fetch-node.sh` once before
building: Node.js ships inside the app. The app bundles the proxy’s two scripts, `payload/`
and `plugins/`, so rebuild after changing any.

- `FigmodController` holds the status the UI shows; `ProxyEngine` does the blocking work on
  its own queue. Figma is started through `figmod-launch` (`app/Launcher`), so that macOS
  holds Figma, and not Figmod, responsible for what Figma does.
- The UI keeps to the system’s look: `NavigationSplitView`, system controls, fills and
  colours. No custom palettes or control styles.
- Pages are built with `PageLayout`, `PageSection` and the row views in
  `Sources/UI/PageLayout.swift`, not a `Form`.
- A plugin needs no Swift: the Plugins page is built from the manifests in the bundle.
- A new key of the settings file must be put in a section of a setup
  (`SetupSection.keys`), or among those a setup leaves out; a debug build stops at launch
  when one is in neither.
- Updates are Sparkle’s, from the feed at `https://figmod.dev/appcast.xml`. A release is
  made by `app/scripts/release.sh`, whose header says what it needs. A debug build has the
  app’s bundle id and feed, so one that is behind the feed is replaced by the release:
  build again after the version is raised.

## General

- **User-facing text uses the typographic apostrophe ’ (U+2019), not the straight one.** That
  is app strings, command-line output, README and docs prose. The straight ' stays where it
  is syntax or typed literally.
- Never commit `proxy/cert/`, `app/build/`, `app/Vendor/`, `app/Local.xcconfig` or
  `app/releases/`. `Local.xcconfig` holds the signing team of whoever is building; without
  it the app is signed to run on that Mac alone.
