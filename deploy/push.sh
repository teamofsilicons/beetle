#!/bin/bash
# Copies Beetle to a server and (re)starts it. Run from your own machine.
#
#   deploy/push.sh 203.0.113.7 https://203-0-113-7.sslip.io [c:owner ...]
#
# With only the address, it copies the code and restarts Beetle, leaving the setup as it is.
# Give the owners again with the address: the setup writes them into Beetle's unit afresh.
set -euo pipefail
IP=${1:?Give the server address}
PUBLIC_URL=${2:-}
shift; shift || true
KEY=${BEETLE_KEY:-$HOME/.ssh/${BEETLE_NAME:-beetle}-ec2.pem}
SSH="ssh -i $KEY -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15"
here=$(cd "$(dirname "$0")/.." && pwd)

# Your address may have changed since the last push; SSH is open to one address only.
command -v aws >/dev/null && "$here/deploy/allow-ssh.sh" "$IP" || true
for i in $(seq 1 30); do $SSH "ubuntu@$IP" true 2>/dev/null && break; echo "Waiting for the server to take SSH…"; sleep 5; done
$SSH "ubuntu@$IP" 'sudo mkdir -p /opt/beetle && sudo chown ubuntu:ubuntu /opt/beetle'
rsync -az --delete -e "$SSH" \
  --exclude data --exclude dist --exclude node_modules --exclude .git --exclude .claude --exclude 'apps/beetle-interface/package' \
  "$here/" "ubuntu@$IP:/opt/beetle/"

if [ -n "$PUBLIC_URL" ]; then
  $SSH "ubuntu@$IP" "bash /opt/beetle/deploy/setup-server.sh '$PUBLIC_URL' $*"
else
  # The root helper that walls the Homes in runs from root's own copy, made again from the new code.
  $SSH "ubuntu@$IP" 'if [ -d /usr/local/libexec/beetle ]; then sudo install -m 0755 -o root -g root /opt/beetle/deploy/beetle-home /usr/local/libexec/beetle/beetle-home; fi; sudo systemctl restart beetle && sleep 1 && systemctl is-active beetle'
fi
