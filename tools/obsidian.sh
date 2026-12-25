#!/bin/bash
# Starts or stops a separate Obsidian with a throwaway vault, away from your own settings.
#   tools/obsidian.sh start | stop      the copy to try the plugin in
#   tools/obsidian.sh freeze            makes the current build the one that `start` uses
#   OB_SLOT=4 tools/obsidian.sh start | install | stop      a copy for the test scripts (4 to 9)
# The copy to try keeps its own frozen build, so development never changes it while it is in use.
# HOME is redirected as well as the user-data folder, because Obsidian keeps a command-line socket
# in the home folder and deletes it on quit, which would break a copy that is already running.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"; S="${OB_SLOT:-}"; T="$ROOT/.context/tmp"; FROZEN="$ROOT/.context/try-build"; VERSION=1.16.2
case "$S" in ""|[4-9]) ;; *) echo "OB_SLOT must be 4 to 9"; exit 2 ;; esac
# The copy to try goes by its own frozen build, whose ID may be older.
MANIFEST=./manifest.json; [ -n "$S" ] || [ ! -f "$FROZEN/manifest.json" ] || MANIFEST="$FROZEN/manifest.json"
PLUGIN=$(node -p 'require(process.argv[1]).id' "$MANIFEST")
PLUGINS="$T/vault$S/.obsidian/plugins"
# Compares folders, not text, because the copy may have been started through a symlinked path.
pids() {
  ps -axo pid=,command= | sed -nE 's/^ *([0-9]+) .*MacOS\/Obsidian --user-data-dir=(.*) --use-mock-keychain.*/\1 \2/p' |
    while read -r pid dir; do if [ "$dir" -ef "$T/ud$S" ]; then echo "$pid"; fi; done
}
running() { [ -n "$(pids)" ]; }
freeze() { mkdir -p "$FROZEN"; cp main.js manifest.json styles.css tools/try-me.md "$FROZEN/"; }
install() {
  mkdir -p "$PLUGINS/$PLUGIN"
  if [ -n "$S" ]; then
    cp main.js manifest.json styles.css "$PLUGINS/$PLUGIN/"; mkdir -p "$PLUGINS/test-helper"
    cp tools/test-helper/manifest.json "$PLUGINS/test-helper/"; cp tools/test-helper/main.cjs "$PLUGINS/test-helper/main.js"
  else
    [ -f "$FROZEN/main.js" ] || freeze
    cp "$FROZEN/main.js" "$FROZEN/manifest.json" "$FROZEN/styles.css" "$PLUGINS/$PLUGIN/"
    cp "$FROZEN/try-me.md" "$T/vault/Try me.md.new"
    [ -f "$T/vault/Try me.md" ] && rm "$T/vault/Try me.md.new" || mv "$T/vault/Try me.md.new" "$T/vault/Try me.md"
    echo "[\"$PLUGIN\"]" > "$T/vault/.obsidian/community-plugins.json"
  fi
}
case "${1:-}" in
  freeze) freeze ;;
  install) if [ -z "$S" ] && running; then echo "It is open; stop it first."; exit 1; fi; install ;;
  start)
    if running; then echo "Already running."; exit 0; fi
    mkdir -p "$T/h$S" "$T/ud$S" "$T/vault$S/.obsidian"; install
    [ -f "$T/ud$S/obsidian-$VERSION.asar" ] || cp "$HOME/Library/Application Support/obsidian/obsidian-$VERSION.asar" "$T/ud$S/" 2>/dev/null || true
    echo "{\"vaults\":{\"testvault00000001\":{\"path\":\"$T/vault$S\",\"ts\":1766600000000,\"open\":true}},\"updateDisabled\":true}" > "$T/ud$S/obsidian.json"
    DEBUG=(); [ -z "$S" ] || DEBUG=(--remote-debugging-port="933$S" --disable-backgrounding-occluded-windows --disable-renderer-backgrounding)
    # The user-data folder must stay first and the mock keychain second: `pids` looks for them.
    BACKGROUND=(); [ -z "$S" ] || BACKGROUND=(-g)
    open -n ${BACKGROUND[@]+"${BACKGROUND[@]}"} --env HOME="$T/h$S" --env CFFIXED_USER_HOME="$T/h$S" -a /Applications/Obsidian.app --args \
      --user-data-dir="$T/ud$S" --use-mock-keychain ${DEBUG[@]+"${DEBUG[@]}"} ;;
  stop) if running; then pids | xargs kill; else echo "Not running."; fi ;;
  *) echo "usage: [OB_SLOT=4] $0 start|stop|freeze|install"; exit 2 ;;
esac
