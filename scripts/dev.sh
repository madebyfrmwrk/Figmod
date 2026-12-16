#!/usr/bin/env bash
# Figwasp dev harness — run the injecting proxy and (re)launch Figma through it.
#
#   scripts/dev.sh start   # start proxy + relaunch Figma modded
#   scripts/dev.sh stop    # stop proxy + relaunch Figma normally
#
# Figma is launched with the proxy's certificate pinned (--ignore-certificate-errors-spki-list),
# so it accepts that one self-signed cert and validates every other site as usual.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROXY="$ROOT/proxy/figwasp-proxy.js"
CERTDIR="$ROOT/proxy/cert"; CERT="$CERTDIR/figwasp-cert.pem"; KEY="$CERTDIR/figwasp-key.pem"
PIDFILE="$ROOT/proxy/.figwasp-proxy.pid"; LOG="$ROOT/proxy/.figwasp-proxy.log"
DEVPROFILE="$ROOT/proxy/figma-dev-profile"
PORT="${FIGWASP_PORT:-8899}"

figma_quit() {
  osascript -e 'tell application "Figma" to quit' 2>/dev/null || true
  for _ in $(seq 1 24); do ps axo command 2>/dev/null | grep -q '[F]igma.app/Contents/MacOS/Figma' || break; sleep 0.5; done
  for p in $(ps axo pid,command 2>/dev/null | grep '[F]igma.app/Contents/MacOS/Figma' | awk '{print $1}'); do kill "$p" 2>/dev/null; done
  sleep 1
}

case "${1:-start}" in
  start)
    mkdir -p "$CERTDIR"
    if [ ! -f "$CERT" ]; then
      openssl req -x509 -newkey rsa:2048 -nodes -keyout "$KEY" -out "$CERT" -days 825 \
        -subj "/CN=Figwasp Local" -addext "subjectAltName=DNS:www.figma.com,DNS:figma.com" 2>/dev/null
      echo "generated dev cert -> $CERT"
    fi
    [ -f "$PIDFILE" ] && kill "$(cat "$PIDFILE")" 2>/dev/null; rm -f "$PIDFILE"
    nohup env FIGWASP_PORT="$PORT" FIGWASP_CERT="$CERT" FIGWASP_KEY="$KEY" node "$PROXY" >"$LOG" 2>&1 &
    echo $! > "$PIDFILE"; disown 2>/dev/null || true; sleep 1
    echo "proxy pid $(cat "$PIDFILE")  (log: proxy/.figwasp-proxy.log)"
    # Pin ONLY the figwasp cert's public key: Figma accepts the proxy's cert but still validates
    # every other site normally — far safer than --ignore-certificate-errors (which turns off all
    # cert checks). The shipped app will instead add a trusted local CA.
    SPKI="$(openssl x509 -in "$CERT" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64)"
    # A dedicated profile keeps the cache cold so the UI loads over the network (through us) rather
    # than from Figma's service-worker cache. The login is shared via the keychain, so it stays
    # signed in.
    # Wipe the dev profile each start so the cache is cold and the UI reloads over the network
    # (through us) — otherwise Figma's service worker serves the shell and our injection is skipped.
    # The login is in the keychain, so it stays signed in.
    figma_quit
    rm -rf "$DEVPROFILE"
    open -a Figma --args --proxy-server=127.0.0.1:"$PORT" \
      --ignore-certificate-errors-spki-list="$SPKI" \
      --user-data-dir="$DEVPROFILE" --disable-quic
    echo "Figma relaunched through Figwasp (fresh dev profile). Re-run 'scripts/dev.sh start' after editing payload/*."
    ;;
  stop)
    [ -f "$PIDFILE" ] && { kill "$(cat "$PIDFILE")" 2>/dev/null; rm -f "$PIDFILE"; echo "proxy stopped"; }
    figma_quit
    open -a Figma
    echo "Figma relaunched normally (unmodded)."
    ;;
  *) echo "usage: $0 start|stop"; exit 1 ;;
esac
