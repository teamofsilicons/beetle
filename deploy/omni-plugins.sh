#!/bin/bash
# The programs that let omni use Claude, ChatGPT, Antigravity, OpenCode and Pi (its plugins), in one folder that every
# Home reads (OMNI_PLUGINS_DIR, beetle-home). Since omni 2.2 they come from omni's plugin store, not with omni itself:
# without this folder a Home has no provider at all. Run as the server's own user by setup-server.sh, at every setup.
#   omni-plugins.sh [FOLDER]     gets the newest of each, and changes the folder only once it has them all
set -euo pipefail
folder="${1:-$HOME/.local/omni-plugins}"
omni="${OMNI_BIN:-$HOME/.apps/bin/omni}"
plugins="claude-code codex antigravity opencode pi"
work="$(mktemp -d "$(dirname "$folder")/.omni-plugins.XXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/new"
for p in $plugins; do
  ( timeout 120 "$omni" --home "$work/$p" add "$p" >"$work/$p.log" 2>&1 </dev/null || { tail -2 "$work/$p.log" >&2; exit 1; }
    mv "$work/$p/plugins/$p" "$work/new/$p" ) &
done
for job in $(jobs -p); do wait "$job" || { echo "   omni's store didn't give every plugin; $folder is as it was" >&2; exit 1; }; done
for p in $plugins; do
  [ -f "$work/new/$p/plugin.toml" ] && [ -x "$work/new/$p/omni-plugin-$p" ] || { echo "   the plugin $p is not whole; $folder is as it was" >&2; exit 1; }
done
chmod -R go+rX "$work/new"
# Each plugin is put in place on its own, inside the folder: a running Home has the folder itself mounted.
mkdir -p "$folder"; chmod 755 "$folder"
for p in $plugins; do
  diff -rq "$work/new/$p" "$folder/$p" >/dev/null 2>&1 && continue
  rm -rf "$folder/.$p.old"; [ ! -e "$folder/$p" ] || mv "$folder/$p" "$folder/.$p.old"
  mv "$work/new/$p" "$folder/$p"; rm -rf "$folder/.$p.old"
done
for p in $plugins; do printf '   %s %s\n' "$p" "$(sed -n 's/^version = "\(.*\)"/\1/p' "$folder/$p/plugin.toml")"; done
