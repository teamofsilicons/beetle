# Putting Beetle on a server

Last updated: 2027-01-02

## What this is

The scripts that set up one Ubuntu server on AWS and put Beetle on it. A person runs the first three from their own computer.

`beetle.teamofsilicons.com` was not made with `launch-ec2.sh`: Terraform describes that server and its firewall, in the infrastructure repository (`10-beetle`).
Only `push.sh` is used for it, by Beetle's owner. Nothing deploys by itself.

| File | What it does |
| --- | --- |
| `launch-ec2.sh` | For a Beetle of your own. Starts the server: machine, address, firewall and SSH key. Run again, it shows the same one |
| `allow-ssh.sh` | Opens SSH to the address you are on now, and closes it for the one before. `push.sh` runs it |
| `push.sh` | Copies the code to `/opt/beetle` and restarts Beetle |
| `setup-server.sh` | Runs on the server: installs Node, Python, Caddy and the Silicon tools, and writes the services |
| `omni-plugins.sh` | Runs on the server: gets the programs omni needs to use Claude, ChatGPT and others |
| `beetle-home` | The only program Beetle may run as root. It makes each Home's Linux user and starts everything of that Home in a sandbox |
| `import-logs.js` | By hand, once: brings a silicon's older log lines in from the system's journal |
| `links-aside.js` | By hand, before going back to a Beetle from before organizations: puts links with an end or a limit aside, and in again |

## How it works

Caddy takes the web traffic and gets the certificate. It passes everything to Beetle, which listens on the server itself only. Two services run: `beetle-homes` makes the walls
between Homes at every start, then `beetle` runs the server. [Walls between Homes](../README.md#walls-between-homes) explains the walls.

## Run it

New code only:

```bash
deploy/push.sh SERVER_IP
```

The first time, or to change the address or the owners. Name every owner each time:

```bash
deploy/push.sh SERVER_IP https://beetle.example.com c:you
```

With the [admin panel](../docs/admin.md), on a hostname that already points to the server. Once given, its address is kept:

```bash
BEETLE_ADMIN_URL=https://admin.beetle.example.com deploy/push.sh SERVER_IP https://beetle.example.com c:you
```

To add the panel to a server without running the setup again, put `BEETLE_ADMIN_URL=https://admin.beetle.example.com` in `/etc/beetle.env`, add this to
`/etc/caddy/Caddyfile`, then `sudo systemctl reload caddy` and `sudo systemctl restart beetle`:

```
admin.beetle.example.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:4747
}
```

**Both restart Beetle, which ends every silicon's turn.** The setup can be run again safely. [The main README](../README.md#deploy-on-aws) has the whole story, and the commands to
look at a running server.

`import-logs.js` and `links-aside.js` have tests: `node --test test/import-logs.test.js test/org-way-back.test.js`, from the top folder. The scripts and the walls can only be tried on a Linux server.

## Settings

| Name | What it does |
| --- | --- |
| `BEETLE_NAME`, `BEETLE_KEY` | The name of the server and its key, and the SSH key's file when it is somewhere else |
| `BEETLE_INSTANCE_TYPE`, `AWS_REGION` | The size and place of a new server |
| `BEETLE_ADMIN_URL` | The address of the admin panel, with https and a hostname of its own |
| `BEETLE_ISOLATE=0` | Leaves out the walls between Homes, for a server only one person uses |
| `BEETLE_PICTURES=0` | Leaves out Google Chrome, which draws silicons' screenshots of their chats |

On the server, Beetle's own settings are in its service. Secret ones are in `/etc/beetle.env`, which only root can read. The Homes' limits are in `/etc/beetle/home.conf`.
There, `HOME_MEMORY_CEILING` and `HOME_CPU_CEILING` are the most the admin panel can give one Home (`3G`, `200%`). Left out, they are what every Home gets,
so a Home can only be given less.

## Where data is kept

`/var/lib/beetle` on the server. `push.sh` never touches it.

## Things that surprise people

- Going back to a Beetle from before organizations: stop Beetle, run `sudo node deploy/links-aside.js /var/lib/beetle`, then push the older one. An older Beetle
  would take links that ended, are used up or ask first as open to all. With `--back` they come in again under the newer one.
- `push.sh` writes `/opt/beetle/pushed.json`: which commit was pushed and when, for the admin panel's page about the machine. A copy with changes that are not
  committed has no commit there.
- `push.sh` deletes files in `/opt/beetle` that are gone from your copy. It sends your folder as it is, committed or not.
- The downloads for Mac and Windows (`web/macos/*.dmg`, `web/windows/*.exe`) are not in Git. Deploy from a copy that has them, or they are gone from the website.
- The source of the phone and computer apps is not copied to the server. Only the finished downloads in `web/` are.
- `/etc/beetle/home.conf` is written once. Setup does not change your limits later.
- SSH works from one address at a time. Terraform keeps it closed on the live server, so `allow-ssh.sh` and Terraform undo each other's rule.
