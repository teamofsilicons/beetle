#!/bin/bash
# Copies Beetle to a server and (re)starts it. Run from your own machine.
#
#   deploy/push.sh 203.0.113.7 https://beetle.example.com [c:owner ...]
#
# The second is the address people open; the server answers at backend. before it, or at SILICON_BEETLE_BACKEND_URL
# (deploy/setup-server.sh). With only the first, it copies the code and restarts Beetle, leaving the setup as it is.
# Give the owners again with the address: the setup writes them into Beetle's unit afresh.
set -euo pipefail
IP=${1:?Give the server address}
PAGE_URL=${2:-}
shift; shift || true
KEY=${BEETLE_KEY:-$HOME/.ssh/${BEETLE_NAME:-beetle}-ec2.pem}
SSH="ssh -i $KEY -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15"
here=$(cd "$(dirname "$0")/.." && pwd)

# Your address may have changed since the last push; SSH is open to one address only.
command -v aws >/dev/null && "$here/deploy/allow-ssh.sh" "$IP" || true
for i in $(seq 1 30); do $SSH "ubuntu@$IP" true 2>/dev/null && break; echo "Waiting for the server to take SSH…"; sleep 5; done
$SSH "ubuntu@$IP" 'sudo mkdir -p /opt/beetle && sudo chown ubuntu:ubuntu /opt/beetle'
# The apps people install are built elsewhere: their source, builds and signing keys have no place on the
# server. A file git leaves out of the folder's top (a log, a test's leftovers) stays here too.
rsync -az --delete -e "$SSH" \
  --exclude data --exclude dist --exclude node_modules --exclude .git --exclude .claude --exclude .DS_Store --exclude 'apps/beetle-interface/package' \
  --exclude /apps/android --exclude /apps/ios --exclude /apps/ios-parts --exclude /apps/macos --exclude /apps/windows \
  --exclude secrets --exclude '*.jks' --exclude '*.keystore' --exclude '*.p8' --exclude '*.p12' --exclude '*.pem' \
  --exclude '/*-msg-log.*' --exclude '/run.*' \
  --exclude /runner/beetle_runner.py --exclude /runner/beetle_runner.new \
  "$here/" "ubuntu@$IP:/opt/beetle/"
# What runs the silicons goes in place last, just before they are started again on it: an older one that is still
# running starts itself again when this file changes, and comes up without its key.
$SSH "ubuntu@$IP" 'mkdir -p /opt/beetle/runner'
rsync -az -e "$SSH" "$here/runner/beetle_runner.py" "ubuntu@$IP:/opt/beetle/runner/beetle_runner.new"

if [ -n "$PAGE_URL" ]; then
  $SSH "ubuntu@$IP" "SILICON_BEETLE_BACKEND_URL='${SILICON_BEETLE_BACKEND_URL:-}' bash /opt/beetle/deploy/setup-server.sh '$PAGE_URL' $*"
else
  # The root helper that walls the Homes in runs from root's own copy, made again from the new code.
  $SSH "ubuntu@$IP" 'if [ -d /usr/local/libexec/beetle ]; then sudo install -m 0755 -o root -g root /opt/beetle/deploy/beetle-home /usr/local/libexec/beetle/beetle-home; fi; mv -f /opt/beetle/runner/beetle_runner.new /opt/beetle/runner/beetle_runner.py; sudo systemctl restart beetle && sleep 1 && systemctl is-active beetle'
fi
