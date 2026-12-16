<p align="center">
  <img alt="Figwasp: Figma app UI/UX client mod" src="assets/figwasp-banner.png" srcset="assets/figwasp-banner@2x.png 2x" width="100%">
</p>

<p align="center">
  A UI and UX client mod for the Figma desktop app.
</p>

<p align="center">
  <a href="#about">About</a> &middot;
  <a href="#what-it-does">What it does</a> &middot;
  <a href="#run-it">Run it</a> &middot;
  <a href="#how-it-works">How it works</a> &middot;
  <a href="#limits">Limits</a> &middot;
  <a href="#license">License</a>
</p>

## About

Figma’s desktop app is an Electron shell that loads its interface from figma.com. Figwasp sits between the two as a local proxy and adds its own stylesheet and script to the pages Figma loads. Nothing in `Figma.app` is modified, so there is no re-signing and no re-login, and it keeps working across Figma updates.

This repository holds the proxy and the payload it injects. The Mac app that runs them and provides the settings window is not part of it.

## What it does

- **Themes.** Darker and OLED, for Figma’s dark mode. Default is stock Figma, untouched.
- **Accent colour.** Replaces Figma’s blue in the design editor: buttons, selected rows and tools, and on the canvas the selection outline, handles, size badge and ruler highlight.
- **Tab strip.** The strip above the editor follows the theme too.
- **Live changes.** A change to the settings file reaches an open Figma in about a second, without a reload.
- **Off switch.** A button beside Figma’s help button turns the mod off and on in that page.

## Run it

Requires macOS, Node.js, OpenSSL and the Figma desktop app.

```bash
scripts/dev.sh start   # start the proxy and relaunch Figma through it
scripts/dev.sh stop    # stop the proxy and relaunch Figma as shipped
```

The first start generates a self-signed certificate in `proxy/cert/`. Figma is launched with that one certificate pinned, so it still validates every other site.

Settings are read from a JSON file named by `FIGWASP_SETTINGS`:

```bash
echo '{"theme":"oled","accent":"#ff24bd"}' > ~/figwasp.json
FIGWASP_SETTINGS=~/figwasp.json scripts/dev.sh start
```

`theme` is `default`, `darker` or `oled`; `accent` is `#rrggbb` or `null` for Figma’s own blue. A missing or invalid file means stock Figma.

`scripts/dev.sh` launches Figma itself, which leaves the tab strip out of reach. To theme it as well, let the proxy launch Figma (see `FIGWASP_FIGMA` below).

### Proxy environment

| Variable | Meaning | Default |
|---|---|---|
| `FIGWASP_PORT` | Listen port; `0` takes any free one | `8899` |
| `FIGWASP_CERT`, `FIGWASP_KEY` | Certificate and key for figma.com | `proxy/cert/` |
| `FIGWASP_PAYLOAD` | Directory of the payload files | `payload/` |
| `FIGWASP_SETTINGS` | Settings JSON | none |
| `FIGWASP_FIGMA` | Figma’s executable. The proxy launches it through itself, with the script’s own arguments, and exits when it does | not launched |

## How it works

```
Figma.app ──CONNECT──▶ figwasp-proxy ──TLS──▶ figma.com
   ▲                        │
   │                        ├─ HTML documents: payload added before </head>
   │                        └─ everything else: passed through
   └── DevTools pipe ◀──────┘   (tab strip only, when the proxy launched Figma)
```

- **Proxy** (`proxy/figwasp-proxy.js`). Intercepts `www.figma.com` and `figma.com` only; every other host is tunnelled blind. WebSockets are forwarded untouched, and so are figma.com’s security headers: the injected script runs under the nonce the page’s own policy names. It serves the current settings at `/__figwasp/settings` on loopback, readable by figma.com pages only.
- **Payload** (`payload/`). `figwasp.css` holds the themes and the accent mapping, written against Figma’s own colour tokens. `figwasp-apply.js` turns the settings into attributes on `<html>` and computes the accent’s colour ramp. `figwasp.js` applies them at load, polls for changes, and adds the off switch.
- **Canvas.** Figma copies its colour tokens from the page into its renderer when a file opens. Colours present at load reach the canvas by themselves; for a change made later, the payload hands the renderer the new tokens and asks for a repaint, through the same two functions Figma uses.
- **Tab strip.** It is a page inside `Figma.app`, not figma.com, so no proxy sees it. When the proxy launches Figma it opens a DevTools pipe (`--remote-debugging-pipe`) and gives that one page the same stylesheet and settings. No other page is touched over the pipe.

## Limits

- Themes apply to dark mode only.
- The accent applies to the design editor. FigJam and Dev Mode keep their own colours.
- The canvas page colour and the default fills for new frames and shapes stay Figma’s own under every theme, so a theme never changes what is written into a document.
- Modifying a client may be against Figma’s terms. Use Figwasp at your own risk.

## License

[MIT](LICENSE).

Figma is a trademark of Figma, Inc. Figwasp is not affiliated with or endorsed by Figma, Inc.
