#!/bin/sh
# Builds the beetle-interface app as Silicon Apps packages: for each target a self-contained binary
# and an apps.yaml, then `silicon-apps validate` and `pack`. Needs bun and silicon-apps.
#
#   apps/beetle-interface/build.sh            -> dist/beetle-interface-VERSION-TARGET.tar.gz, one per target
#
# Publishing it to the app store is a separate, deliberate step (see README.md).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
version=$(sed -n "s/^const VERSION = '\(.*\)';$/\1/p" "$here/src/beetle-interface.js")
[ -n "$version" ] || { echo "Could not read VERSION from src/beetle-interface.js" >&2; exit 1; }
pkg="$here/package"
rm -rf "$pkg"
mkdir -p "$root/dist"

# One package per target, so nobody downloads the other platforms' binaries.
build() { # silicon target, bun target, file name
  dir="$pkg/$1"
  mkdir -p "$dir/bin/$1"
  bun build "$here/src/beetle-interface.js" --compile --minify --target="$2" --outfile "$dir/bin/$1/$3" >/dev/null
  cat > "$dir/apps.yaml" <<YAML
schema_version: 1
app_id: beetle-interface
version: $version
command: beetle-interface
targets:
  $1:
    binary: bin/$1/$3
YAML
  silicon-apps validate "$dir" >/dev/null
  out="$root/dist/beetle-interface-$version-$1.tar.gz"
  rm -f "$out"
  silicon-apps pack "$dir" --output "$out" >/dev/null
  echo "  packed $out"
}
build linux-x86_64   bun-linux-x64     beetle-interface
build linux-aarch64  bun-linux-arm64   beetle-interface
build macos-aarch64  bun-darwin-arm64  beetle-interface
build windows-x86_64 bun-windows-x64   beetle-interface.exe
