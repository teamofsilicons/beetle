#!/bin/bash
# Sets an Ubuntu server up to run Beetle. Run on the server, as a user who can sudo (push.sh does).
#
#   setup-server.sh https://beetle.example.com [c:owner ...]
#
# Installs Node, Python, Caddy and the Silicon tools; runs Beetle as a service behind Caddy, which
# gets the TLS certificate. Safe to run again.
#
# Each carbon's Home is walled off: a Linux user of its own (bh-…), and everything it runs is
# sandboxed by deploy/beetle-home, the one program Beetle may run as root. BEETLE_ISOLATE=0 in the
# environment of this script leaves the walls out, for a host only one person uses.
#
# BEETLE_ADMIN_URL=https://admin.beetle.example.com in its environment also sets up the admin panel, for the team of this
# Beetle (docs/admin.md). Once given, it is kept. Its hostname needs a DNS record to this server first.
set -euo pipefail
PUBLIC_URL=${1:?Give the public address, like https://beetle.example.com}
shift || true
OWNERS=$(IFS=,; echo "$*")
HOST=${PUBLIC_URL#https://}; HOST=${HOST%%/*}
ME=$(id -un)
APP=/opt/beetle
DATA=/var/lib/beetle
ISOLATE=${BEETLE_ISOLATE:-1}
# The admin panel's address: as given now, or as it was: by hand in /etc/beetle.env, or by the last setup in the unit.
ADMIN_URL=${BEETLE_ADMIN_URL:-}
[ -n "$ADMIN_URL" ] || ADMIN_URL=$(sudo sed -n 's/^BEETLE_ADMIN_URL=//p' /etc/beetle.env 2>/dev/null | tail -1)
[ -n "$ADMIN_URL" ] || ADMIN_URL=$(sed -n 's/^Environment=BEETLE_ADMIN_URL=//p' /etc/systemd/system/beetle.service 2>/dev/null | tail -1)
ADMIN_HOST=${ADMIN_URL#https://}; ADMIN_HOST=${ADMIN_HOST%%/*}
if [ -n "$ADMIN_URL" ] && { [ "$ADMIN_URL" = "$ADMIN_HOST" ] || [ "$ADMIN_HOST" = "$HOST" ] || ! [[ "$ADMIN_HOST" =~ ^[a-z0-9.-]+$ ]]; }; then
  echo "The admin panel needs an https address of its own, like https://admin.beetle.example.com, not $ADMIN_URL" >&2
  exit 1
fi
HELPER=/usr/local/libexec/beetle/beetle-home
export DEBIAN_FRONTEND=noninteractive

echo "== packages"
sudo apt-get update -qq
sudo apt-get install -y -qq curl ca-certificates gnupg git python3 python3-venv unzip rsync nftables iproute2 debian-keyring debian-archive-keyring apt-transport-https >/dev/null

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo "== node 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - >/dev/null
  sudo apt-get install -y -qq nodejs >/dev/null
fi

if ! command -v caddy >/dev/null; then
  echo "== caddy"
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -qq
  sudo apt-get install -y -qq caddy >/dev/null
fi

# Chrome draws the pictures silicons take of the interfaces they make (beetle-interface screenshot):
# started for each picture, never left running. From Google's own repository, which keeps it updated.
# Without it only those pictures are missing. BEETLE_PICTURES=0 leaves it out (it takes about 400 MB).
if [ "${BEETLE_PICTURES:-1}" = 1 ] && ! command -v google-chrome-stable >/dev/null; then
  if [ "$(dpkg --print-architecture)" = amd64 ]; then
    echo "== chrome, for pictures of interfaces"
    { curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | sudo gpg --dearmor --yes -o /usr/share/keyrings/google-chrome.gpg \
      && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" | sudo tee /etc/apt/sources.list.d/google-chrome.list >/dev/null \
      && sudo apt-get update -qq && sudo apt-get install -y -qq --no-install-recommends google-chrome-stable >/dev/null; } \
      || echo "   could not install Chrome: silicons can't take pictures of their interfaces until it is"
  else
    echo "   Google has no Chrome for this kind of machine: silicons can't take pictures of their interfaces"
  fi
fi

echo "== silicon tools"
export PATH="$HOME/.apps/bin:$PATH"
if ! command -v silicon-apps >/dev/null; then
  curl -fsSL https://apps.teamofsilicons.com/install.sh -o /tmp/install-apps.sh
  bash /tmp/install-apps.sh --server https://apps.teamofsilicons.com
fi
for app in silicon-accounts silicon omni dm ring briefcase ting silicon-stream starter write present; do
  command -v "$app" >/dev/null || silicon-apps install "$app" --yes || echo "   could not install $app; Beetle will try again when a silicon needs it"
done
# Those that were here already are brought to their newest release too (their own updater does it as well, within
# a minute of each). The apps a Home installed itself are Beetle's to update (server/updates.js).
silicon-apps update >/dev/null || echo "   some Silicon Apps could not be updated now; their updater goes on trying"
# The model providers omni drives, the newest of each at every setup. Each carbon connects their own accounts to
# them, in their Home. One that can't be had now stays as it is.
for package in @anthropic-ai/claude-code @openai/codex opencode-ai @earendil-works/pi-coding-agent; do
  sudo npm install -g --silent "$package@latest" || echo "   $package could not be updated"
done
for program in claude codex opencode pi; do printf '   %s %s\n' "$program" "$("$program" --version 2>/dev/null | head -1)"; done
# What lets omni use them, for every Home. Without it no Home has a provider.
bash "$APP/deploy/omni-plugins.sh" || echo "   omni's plugins could not be brought up to date"
# Antigravity's command, agy, from Google's own installer (it checks the download's SHA-512), in
# ~/.local/bin. Omni runs it with each account's own home folder, so each silicon has its own
# Google sign-in.
# Servers set up before omni 2.1.1 kept agy off the path, behind a stand-in of Beetle's. Put it back.
if [ -x "$HOME/.local/share/agy/agy" ] && [ ! -e "$HOME/.local/bin/agy" ]; then
  mkdir -p "$HOME/.local/bin" && mv "$HOME/.local/share/agy/agy" "$HOME/.local/bin/agy" && rmdir "$HOME/.local/share/agy" 2>/dev/null || true
fi
[ "$(readlink /usr/local/bin/agy 2>/dev/null)" = "$APP/bin/agy" ] && sudo rm -f /usr/local/bin/agy
agy_installer="$(mktemp)"
curl -fsSL https://antigravity.google/cli/install.sh -o "$agy_installer" && bash "$agy_installer" --dir "$HOME/.local/bin" || echo "   could not get the newest agy; without one Antigravity shows as not installed"
rm -f "$agy_installer"
bash -lc 'command -v agy' >/dev/null 2>&1 || echo "   agy is not on the path of a login shell: Antigravity will show as not installed"

echo "== beetle"
sudo mkdir -p "$APP" "$DATA"
sudo chown "$ME":"$ME" "$APP" "$DATA"
chmod 700 "$DATA"
# A silicon's own shell must find the interface app whatever its PATH is.
sudo ln -sf "$APP/bin/beetle-interface" /usr/local/bin/beetle-interface

# Each Home runs its own omni daemon, in its Home. The one the whole host shared, from before Homes,
# is turned off; its unit file and its folder are kept.
if [ -e /etc/systemd/system/omni.service ]; then
  sudo systemctl disable --now -q omni.service 2>/dev/null || true
fi

if [ "$ISOLATE" = 1 ]; then
  echo "== walls between Homes"
  sudo install -d -m 0755 -o root -g root /usr/local/libexec/beetle /etc/beetle
  sudo install -m 0755 -o root -g root "$APP/deploy/beetle-home" "$HELPER"
  # The helper's settings are root's: Beetle can't loosen its own walls. Written once, from this
  # machine's size; edit it by hand after that, and restart beetle-homes and beetle.
  if [ ! -e /etc/beetle/home.conf ]; then
    mem=$(awk '/^MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)
    cpus=$(nproc)
    homes_mem=$(( mem > 2048 ? mem - 1024 : mem / 2 ))
    home_max=$(( homes_mem < 1280 ? homes_mem : 1280 ))
    homes_cpu=$(( cpus > 1 ? cpus * 100 - 30 : 80 ))
    sudo tee /etc/beetle/home.conf.new >/dev/null <<CONF
# Settings of $HELPER, the root helper that walls Beetle's Homes in.
# Root's only: Beetle (and every Home) can read this, never change it.
BEETLE_USER=$ME
DATA=$DATA
APP=$APP
# Mounted read-only into every Home: the Silicon apps, agy, and omni's plugins.
TOOLS=$HOME/.apps/bin:$HOME/.apps/installed:$HOME/.local/bin:$HOME/.local/omni-plugins
# All Homes together.
HOMES_MEMORY_MAX=${homes_mem}M
HOMES_CPU=${homes_cpu}%
HOMES_TASKS=3072
# Each Home. Over its memory, a Home's largest process is killed.
HOME_MEMORY_MAX=${home_max}M
HOME_CPU=100%
HOME_TASKS=768
# Connections each Home may have open through the host at once (the host's table is shared).
HOME_CONNECTIONS=2048
CONF
    sudo chown root:root /etc/beetle/home.conf.new
    sudo chmod 0644 /etc/beetle/home.conf.new
    sudo mv /etc/beetle/home.conf.new /etc/beetle/home.conf
  fi
  # Set up before omni's plugins had a folder of their own.
  grep -q '^TOOLS=.*/omni-plugins' /etc/beetle/home.conf || sudo sed -i "s|^TOOLS=.*|&:$HOME/.local/omni-plugins|" /etc/beetle/home.conf
  # Beetle may run the helper as root, and nothing else through this line. (A name with a dot in
  # it is one sudo skips, so the line is only read once visudo has passed it.)
  echo "$ME ALL=(root) NOPASSWD: $HELPER" | sudo tee /etc/sudoers.d/beetle-home.new >/dev/null
  sudo chmod 0440 /etc/sudoers.d/beetle-home.new
  if sudo visudo -cqf /etc/sudoers.d/beetle-home.new; then
    sudo mv /etc/sudoers.d/beetle-home.new /etc/sudoers.d/beetle-home
  else
    sudo rm -f /etc/sudoers.d/beetle-home.new
    echo "   sudo would not take the line for $HELPER" >&2
    exit 1
  fi
  # The Homes' network table, their DNS and their parent slice, made again at every boot, before
  # Beetle starts, and whenever nftables is restarted or reloaded (its ruleset starts with "flush
  # ruleset"). The host forwards nothing until the table is loaded.
  sudo tee /etc/systemd/system/beetle-homes.service >/dev/null <<UNIT
[Unit]
Description=Beetle's Homes: their network table and their slice
After=network-online.target systemd-resolved.service nftables.service
Wants=network-online.target
PartOf=nftables.service
ReloadPropagatedFrom=nftables.service
Before=beetle.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=$HELPER setup
ExecReload=$HELPER setup

[Install]
WantedBy=multi-user.target
UNIT
  HOMES_UNIT=beetle-homes.service
else
  HOMES_UNIT=
  [ -e /etc/systemd/system/beetle-homes.service ] && sudo systemctl disable --now -q beetle-homes.service 2>/dev/null || true
fi

# Beetle itself is not sandboxed this way: it runs the helper through sudo, which a unit with
# NoNewPrivileges= could not.
sudo tee /etc/systemd/system/beetle.service >/dev/null <<UNIT
[Unit]
Description=Beetle, a Silicon Interface
After=network-online.target $HOMES_UNIT
Wants=network-online.target $HOMES_UNIT

[Service]
User=$ME
WorkingDirectory=$APP
Environment=NODE_ENV=production
Environment=BEETLE_PORT=4747
Environment=BEETLE_BIND=127.0.0.1
Environment=BEETLE_DATA=$DATA
Environment=BEETLE_PUBLIC_URL=$PUBLIC_URL
Environment=BEETLE_OWNERS=$OWNERS
Environment=BEETLE_ADMIN_URL=$ADMIN_URL
Environment=BEETLE_ISOLATE=$ISOLATE
Environment=BEETLE_HOME_HELPER=$HELPER
Environment=HOME=$HOME
Environment=PATH=$HOME/.apps/bin:/usr/local/bin:/usr/bin:/bin
EnvironmentFile=-/etc/beetle.env
ExecStart=/usr/bin/node $APP/server/index.js
Restart=always
RestartSec=3
KillMode=mixed
TimeoutStopSec=20

[Install]
WantedBy=multi-user.target
UNIT

# Ubuntu's unattended upgrades restart every service whose libraries changed (needrestart). Not
# Beetle's: a restart of Beetle cuts every silicon off mid-turn, and a Home's unit that systemd
# starts again by itself comes up on the pipes of the run before, with no key. They take up new
# libraries at the next push or reboot instead.
if [ -d /etc/needrestart/conf.d ]; then
  sudo tee /etc/needrestart/conf.d/50-beetle.conf >/dev/null <<'CONF'
# Written by Beetle's deploy/setup-server.sh: never restart Beetle or its Homes' units by yourself.
$nrconf{override_rc}->{qr(^beetle)} = 0;
CONF
  sudo chmod 0644 /etc/needrestart/conf.d/50-beetle.conf
fi

# The server’s own log: a year, as India’s privacy rules ask for from May 2027 (CERT-In: 180 days), and then it goes. A file a day, as
# only whole files are let go of.
sudo mkdir -p /etc/systemd/journald.conf.d
sudo tee /etc/systemd/journald.conf.d/50-beetle.conf >/dev/null <<'CONF'
# Written by Beetle's deploy/setup-server.sh (docs/trust.md, "The clocks").
[Journal]
Storage=persistent
MaxRetentionSec=365day
MaxFileSec=1day
CONF
sudo systemctl restart systemd-journald

# Beetle's secrets: systemd reads them as root and hands them to Beetle alone.
if [ -e /etc/beetle.env ]; then
  sudo chown root:root /etc/beetle.env
  sudo chmod 0600 /etc/beetle.env
fi

sudo tee /etc/caddy/Caddyfile >/dev/null <<CADDY
$HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:4747 {
		flush_interval -1
	}
}
CADDY

# The admin panel: the same Beetle under a hostname of its own. Beetle tells them apart by the hostname, which Caddy passes
# on as it was asked for, and answers the panel on no other.
if [ -n "$ADMIN_HOST" ]; then
  sudo tee -a /etc/caddy/Caddyfile >/dev/null <<CADDY
$ADMIN_HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:4747
}
CADDY
fi

# Keep old Beetle links working after the public host moved from plural to singular.
OLD_HOST=${HOST/#beetle./beetles.}
if [ "$OLD_HOST" != "$HOST" ]; then
  sudo tee -a /etc/caddy/Caddyfile >/dev/null <<CADDY
$OLD_HOST {
	redir https://$HOST{uri} permanent
}
CADDY
fi

sudo systemctl daemon-reload
sudo systemctl enable -q beetle caddy $HOMES_UNIT
[ ! -e "$APP/runner/beetle_runner.new" ] || mv -f "$APP/runner/beetle_runner.new" "$APP/runner/beetle_runner.py"   # see push.sh
[ -n "$HOMES_UNIT" ] && sudo systemctl restart "$HOMES_UNIT"
sudo systemctl restart beetle
sudo systemctl reload caddy || sudo systemctl restart caddy
sleep 2
systemctl is-active beetle caddy $HOMES_UNIT
echo "Beetle is at $PUBLIC_URL"
[ -z "$ADMIN_URL" ] || echo "Its admin panel is at $ADMIN_URL"
