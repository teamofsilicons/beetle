#!/bin/bash
# Copies Beetle to a server and (re)starts it. Run from your own machine.
#
#   deploy/push.sh 203.0.113.7 https://203-0-113-7.sslip.io [c:owner ...]
#
# With only the address, it copies the code and restarts Beetle, leaving the setup as it is.
# Give the owners again with the address: the setup writes them into Beetle's unit afresh.
# BEETLE_ADMIN_URL=https://admin.beetle.example.com with the address sets the admin panel up too (docs/admin.md).
set -euo pipefail
IP=${1:?Give the server address}
PUBLIC_URL=${2:-}
shift; shift || true
ADMIN_URL=${BEETLE_ADMIN_URL:-}
[[ "$ADMIN_URL" =~ ^(https://[a-z0-9.-]+)?$ ]] || { echo "BEETLE_ADMIN_URL is an address like https://admin.beetle.example.com" >&2; exit 1; }
KEY=${BEETLE_KEY:-$HOME/.ssh/${BEETLE_NAME:-beetle}-ec2.pem}
SSH="ssh -i $KEY -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15"
here=$(cd "$(dirname "$0")/.." && pwd)

# The legal pages name who is behind Beetle (site/company.json). Nothing goes out while a detail they need is missing.
node "$here/server/trust-company.js" --check || exit 1

# Your address may have changed since the last push; SSH is open to one address only.
command -v aws >/dev/null && "$here/deploy/allow-ssh.sh" "$IP" || true
for i in $(seq 1 30); do $SSH "ubuntu@$IP" true 2>/dev/null && break; echo "Waiting for the server to take SSH…"; sleep 5; done
$SSH "ubuntu@$IP" 'sudo mkdir -p /opt/beetle && sudo chown ubuntu:ubuntu /opt/beetle'
# The apps people install are built elsewhere: their source, builds and signing keys have no place on the
# server. A file git leaves out of the folder's top (a log, a test's leftovers) stays here too.
rsync -az --delete -e "$SSH" \
  --exclude data --exclude dist --exclude node_modules --exclude .git --exclude .claude --exclude .DS_Store --exclude 'apps/beetle-interface/package' \
  --exclude /apps/android --exclude /apps/apple --exclude /apps/ios --exclude /apps/ios-parts --exclude /apps/macos --exclude /apps/windows \
  --exclude secrets --exclude '*.jks' --exclude '*.keystore' --exclude '*.p8' --exclude '*.p12' --exclude '*.pem' \
  --exclude '/*-msg-log.*' --exclude '/run.*' \
  --exclude /runner/beetle_runner.py --exclude /runner/beetle_runner.new \
  "$here/" "ubuntu@$IP:/opt/beetle/"
# What runs the silicons goes in place last, just before they are started again on it: an older one that is still
# running starts itself again when this file changes, and comes up without its key.
$SSH "ubuntu@$IP" 'mkdir -p /opt/beetle/runner'
rsync -az -e "$SSH" "$here/runner/beetle_runner.py" "ubuntu@$IP:/opt/beetle/runner/beetle_runner.new"

# What was pushed and when, for the admin panel's page of the machine. Files that are not committed have no commit to
# name; the panel then shows only the build.
commit=$(git -C "$here" rev-parse --verify -q HEAD || true)
[ -z "$(git -C "$here" status --porcelain 2>/dev/null)" ] || commit=
$SSH "ubuntu@$IP" "echo '{\"commit\":\"$commit\",\"at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}' > /opt/beetle/pushed.json" || echo "   the admin panel will not know which commit this is"

if [ -n "$PUBLIC_URL" ]; then
  $SSH "ubuntu@$IP" "BEETLE_ADMIN_URL='$ADMIN_URL' bash /opt/beetle/deploy/setup-server.sh '$PUBLIC_URL' $*"
else
  # The root helper that walls the Homes in runs from root's own copy, made again from the new code.
  $SSH "ubuntu@$IP" 'if [ -d /usr/local/libexec/beetle ]; then sudo install -m 0755 -o root -g root /opt/beetle/deploy/beetle-home /usr/local/libexec/beetle/beetle-home; fi; mv -f /opt/beetle/runner/beetle_runner.new /opt/beetle/runner/beetle_runner.py; sudo systemctl restart beetle && sleep 1 && systemctl is-active beetle'
fi
