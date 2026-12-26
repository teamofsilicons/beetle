# Putting Beetle on a server

Last updated: 2026-12-26

## What this is

The scripts that set up one Ubuntu server on AWS and put Beetle's backend on it. The pages are not on it: they are on Vercel ([../pages](../pages)). A person runs the first three from their own computer.

| File | What it does |
| --- | --- |
| `launch-ec2.sh` | Starts the server: machine, address, firewall and SSH key. Run again, it shows the same one |
| `allow-ssh.sh` | Opens SSH to the address you are on now, and closes it for the one before. `push.sh` runs it |
| `push.sh` | Copies the code to `/opt/beetle` and restarts Beetle |
| `setup-server.sh` | Runs on the server: installs Node, Python, Caddy and the Silicon tools, and writes the services |
| `omni-plugins.sh` | Runs on the server: gets the programs omni needs to use Claude, ChatGPT and others |
| `beetle-home` | The only program Beetle may run as root. It makes each Home's Linux user and starts everything of that Home in a sandbox |
| `import-logs.js` | By hand, once: brings a silicon's older log lines in from the system's journal |

## How it works

Caddy takes the traffic for the backend's address and gets the certificate. It passes everything to Beetle, which listens on the server itself only. Two services run: `beetle-homes` makes the walls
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

**Both restart Beetle, which ends every silicon's turn.** The setup can be run again safely. [The main README](../README.md#deploy-on-aws) has the whole story, and the commands to
look at a running server.

Only `import-logs.js` has a test: `node --test test/import-logs.test.js`, from the top folder. The scripts and the walls can only be tried on a Linux server.

## Settings

| Name | What it does |
| --- | --- |
| `SILICON_BEETLE_BACKEND_URL` | The backend's address, when it is not the one people open with `backend.` before it |
| `BEETLE_NAME`, `BEETLE_KEY` | The name of the server and its key, and the SSH key's file when it is somewhere else |
| `BEETLE_INSTANCE_TYPE`, `AWS_REGION` | The size and place of a new server |
| `BEETLE_ISOLATE=0` | Leaves out the walls between Homes, for a server only one person uses |
| `BEETLE_PICTURES=0` | Leaves out Google Chrome, which draws silicons' screenshots of their chats |

On the server, Beetle's own settings are in its service. Secret ones are in `/etc/beetle.env`, which only root can read. The Homes' limits are in `/etc/beetle/home.conf`.

## Where data is kept

`/var/lib/beetle` on the server. `push.sh` never touches it.

## Things that surprise people

- `push.sh` deletes files in `/opt/beetle` that are gone from your copy. It sends your folder as it is, committed or not.
- The downloads for Mac and Windows (`web/macos/*.dmg`, `web/windows/*.exe`) are not in Git. Deploy from a copy that has them, or they are gone from the website.
- The source of the phone and computer apps is not copied to the server. Only the finished downloads in `web/` are.
- `/etc/beetle/home.conf` is written once. Setup does not change your limits later.
- SSH works from one address at a time.
