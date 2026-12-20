# Security

Figmod runs a proxy on your Mac that opens Figma’s connection to figma.com, so a flaw in it matters. If you find one, please tell us in private before telling anyone else.

## Reporting a problem

- On GitHub: **Security ▸ Report a vulnerability** on this repository.
- Or by email: mail@frmwrk.so.

Say what you found, how to see it happen, and which version of Figmod and of macOS you were on. We will answer within a few days, and will tell you when a fix is out.

## What is in scope

- The proxy (`proxy/`): what it intercepts, what it lets through, and who can reach it.
- The payload (`payload/`) and the plugins (`plugins/`): what they add to Figma’s pages.
- The Mac app (`app/`): how it starts the proxy and Figma, and where it keeps its certificate and settings.

Figma’s own app and service are Figma’s to fix: report those to Figma.

## How Figmod limits itself

- The proxy listens on loopback only, and intercepts `www.figma.com` and `figma.com` alone. Every other host is passed through unread.
- Its certificate is made on your Mac and is trusted by nothing but the copy of Figma that Figmod starts, which is told its public key. It is never added to the keychain.
- Nothing in `Figma.app` is modified.
- A plugin is code in this repository, read before it is merged and shipped inside the signed app. None is fetched at run time, and one that is turned off runs nothing.
