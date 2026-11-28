# redrawsoftware

The redraw program: it draws an uploaded picture again as a fresh JPEG,
each picture in a process of its own.

It is the first half of the picture check for a public chat room's
picture. With the check switched on, when the creator of a public room
sets its picture, the masterpod does not store the bytes that came. It
sends them to this program, which runs on a small server of its own,
`redraw1`. The program
opens the picture, draws it again and hands back a fresh JPEG. The
masterpod then has that JPEG judged by a model on a second server, `ai1`
(the repository `aiserversoftware`), and stores the redrawn JPEG only
when the model passes it.

Why it stands alone. Opening a picture that a stranger sent is the one
risky step of that check: a decoder is a large program, and here it reads
bytes that a stranger chose. So that step has a machine of its own, with
one job. `redraw1` holds no key, no database and nothing of anybody. The
program keeps nothing, calls nothing and knows nothing of who sent a
picture. On the server it may talk to the masterpod's three servers and
to nothing else, whatever a picture does to it. What leaves it is a JPEG
that its own encoder wrote, so the AI server only ever opens a picture
that this program wrote. The verdict never passes through here, and the
two new servers never talk to each other.

What it does with a picture:

- Every picture is drawn in a process of its own, which ends with its
  answer. Nothing a picture does to the decoder outlives that picture.
- Only the decoder of the named type may run: JPEG, PNG or WebP. Every
  other decoder of the library is blocked.
- A file that is damaged in any way is refused. So is a picture of more
  than 4,096 pixels a side.
- The picture is turned upright by its own note, a see-through picture is
  laid on white, a moving picture gives its first frame, and the colours
  are written as sRGB. No note of the old file is carried over: not where
  it was taken, by what, or when.
- The fresh JPEG has the picture's own width and height, after the turn
  upright. It is written at quality 85, with colour at half the sharpness
  of light (4:2:0), not progressive.
- A picture's process is ended after three seconds.
- Two pictures are drawn at the same moment and eight more may be inside.
  A further one is told `busy` before its body is read, so the program
  never holds more than ten pictures.
- Before it listens, the program draws one picture of its own, a white
  dot. When that fails it ends, so a server whose library is missing
  never answers a picture.

What the sandbox does not do. It keeps a decoder that a picture has
broken away from the masterpod and from the AI server. It does not make
this program's answer true: a redraw server that a picture has broken
can hand back a picture of its own choosing, or the uploaded bytes
themselves. The masterpod therefore believes nothing of an answer beyond
what it can read for itself. What is stored is still exactly what the
model judged.

It is written with Node's own `http` and has one package, `sharp`
0.35.5. It has one route, and the fewer packages a sandbox has, the less
there is to keep up to date.

The plan it is built from is `forclaude/image-scanner-plan-1.md`, beside
the repositories (FINAL, 2026-11-28); this repository is that plan's
step 1. The record is `docs/schemas.md`: the route, the settings, the
rules, the server's files, and the notes of the build.

The program ran on the build's Mac, on 127.0.0.1, with 26 made files:
good ones, odd ones and broken ones (`docs/schemas.md`, Notes). Nothing
in this repository has run on `redraw1`, with systemd, with WireGuard or
behind a firewall: the walk under "The server" is the first run of all
of that. When this repository was first committed, the masterpod's part
and the wallet's part of the plan were not built, and `redraw1` did not
exist.

## What is in it

| File | What it is |
| --- | --- |
| `src/server.js` | the HTTP server, the queue, one child process a picture |
| `src/redraw-one.js` | the child: one picture in, one JPEG out, then it ends |
| `src/settings.js` | the settings, each with a default |
| `network/redraw.env` | the settings on `redraw1`, committed, nothing secret |
| `deploy/redraw.service` | the unit |
| `scripts/install-system-files.sh` | puts the unit in place and restarts the program |
| `scripts/private-network.sh` | this machine's side of the private network |
| `scripts/add-peer-on-a-database-server.sh` | prod1, prod2 and prod3's side of it |
| `docs/schemas.md` | the record |

## The route

```text
POST /redraw      body { "contentType": "<image/jpeg, image/png or image/webp>", "image": "<the picture, base64>" }

200 { "contentType": "image/jpeg", "image": "<the fresh JPEG, base64>" }
422 { "error": "not a picture" }
503 { "error": "busy" }
500 { "error": "failed" }
400 { "error": "bad request" }
413 { "error": "too large" }
404 { "error": "not found" }

GET /health       200 { "status": "ok" }
```

| Answer | When |
| --- | --- |
| `200` | the picture was drawn again |
| `422 not a picture` | the picture's own process said that the bytes are no picture it takes: not a file of the named type, damaged in any way, or more than `MAX_SIDE` pixels a side |
| `503 busy` | as many pictures are inside as may be, `WORKERS` and `WAITING` together. Answered before the body is read; the connection is then closed |
| `500 failed` | the picture's process ran longer than `REDRAW_MS`, did not start, wrote too much, or ended in a way of its own |
| `400 bad request` | the body is no JSON, `contentType` is none of the three, or `image` is not base64 of 1 to `MAX_IMAGE_BYTES` bytes |
| `413 too large` | the body is longer than the largest picture's base64 can be. Answered without reading the rest; the connection is then closed |
| `404 not found` | any other method or path |

Only a `422` says for certain that the picture itself is at fault.

The program has no login and no TLS. On the server it listens on the
private network's address alone, and the machine's firewall lets the
port in from the masterpod's three servers only. By the plan the
masterpod waits five seconds for an answer.

## The settings

Each is read once at the start, from the environment. Every one has a
default, so this machine needs no env file. A wrong value stops the
start with a line that names the variable. On `redraw1` they come from
the committed file `network/redraw.env`, which the unit hands to node
with `--env-file`. Nothing in it is secret.

| Variable | Default | On `redraw1` | What it is |
| --- | --- | --- | --- |
| `LISTEN_HOST` | `127.0.0.1` | `10.11.0.50` | the one IPv4 address the program listens on; never `0.0.0.0`, which is every address of the machine |
| `PORT` | `8443` | `8443` | the port, 1 to 65535 |
| `MAX_IMAGE_BYTES` | `10485760` | `10485760` | the largest picture it takes, in bytes, 1 to 104857600 |
| `MAX_SIDE` | `4096` | `4096` | the most pixels a side, 1 to 16383 |
| `JPEG_QUALITY` | `85` | `85` | the quality of the JPEG it writes, 1 to 100 |
| `WORKERS` | `2` | `2` | how many pictures are drawn at the same moment, 1 to 64 |
| `WAITING` | `8` | `8` | how many more may be inside: their body is being read, or they wait; 1 to 1000 |
| `REDRAW_MS` | `3000` | `3000` | how long one picture's process may run, in milliseconds, 100 to 60000 |

A whole number is written in digits alone: no sign, no space, no zero in
front.

## Running it on this machine

Node.js 24. From this folder:

```bash
npm install
```

It fetches the one package, `sharp` 0.35.5, with the three small
packages it needs and the part of its library for this kind of machine,
from the npm registry: six packages, about 19 MB on a Mac.

```bash
npm start
```

After two lines of npm's own, the window prints the program's line, and
the program then listens on this machine alone:

```text
redrawsoftware listening on 127.0.0.1:8443; JPEG quality 85; at most 4096 pixels a side and 10485760 bytes; 2 at work, 8 waiting, 3000 ms each
```

`npm run dev` starts it the same way and starts it again at every change
of a file. Ctrl-C ends it.

In a second window, in a folder that holds a picture `picture.jpg`: this
line sends the picture and writes what comes back as `redrawn.jpg`.

```bash
{ printf '{"contentType":"image/jpeg","image":"'; base64 < picture.jpg | tr -d '\n'; printf '"}'; } | curl -s -H 'content-type: application/json' --data-binary @- http://127.0.0.1:8443/redraw | node -e "let text = ''; process.stdin.on('data', (piece) => { text += piece; }).on('end', () => { const answer = JSON.parse(text); if (answer.image) require('node:fs').writeFileSync('redrawn.jpg', Buffer.from(answer.image, 'base64')); else console.log(text); });"
```

The first window then prints a line such as
`redraw ok: image/jpeg 18487 bytes to image/jpeg 19677 bytes 320x320 in 45 ms`.
For a PNG or a WebP, write its type in the place of `image/jpeg`. When
the answer holds no picture, the line prints the answer, such as
`{"error":"not a picture"}`.

```bash
curl -s http://127.0.0.1:8443/health; echo
```

answers `{"status":"ok"}`.

## The server

The program is made for a server of its own at Hetzner, `redraw1`: a
cloud server of the type CPX22 with Ubuntu 26.04, in Falkenstein, or in
Nuremberg if the console does not offer the type in Falkenstein. It gets
the base that `monitor1` got: logins by key alone, and a firewall. It
joins the private WireGuard network `wg0` of the masterpod's three
servers, prod1, prod2 and prod3, with the address 10.11.0.50. On the
server:

- The code is the clone of this repository at
  `/opt/redraw/redrawsoftware`, owned by the system user `redraw`, whose
  home is `/opt/redraw` and who cannot log in.
- The settings are the committed file `network/redraw.env`. Nothing in
  it is secret, and no `.env` exists on the server.
- One unit, `deploy/redraw.service`. It runs
  `node --env-file=network/redraw.env src/server.js` as the user
  `redraw` and starts it again five seconds after it ends. The program
  may take two gigabytes of memory, none of the swap and 256 tasks. It
  sees the system's folders as read-only. It may talk to 10.11.0.11,
  10.11.0.12 and 10.11.0.13 and to nothing else.
- The program listens on 10.11.0.50, port 8443, plain HTTP. The firewall
  lets that port in on `wg0` from those three addresses only. From
  outside, the machine answers SSH, by key, and the private network's
  own port, 51820.
- `redraw1` is a peer of prod1, prod2 and prod3 and of nobody else.
  `scripts/private-network.sh` is this machine's side of that.
  `scripts/add-peer-on-a-database-server.sh` runs on each of the three:
  it adds this machine to the running network and restarts nothing.
- `scripts/install-system-files.sh`, run as root, puts the unit in place
  and restarts the program. It runs at the set-up and again after every
  pull.
- The machine keeps nothing. No picture is written to a disk, and the
  log holds one line a picture, with no picture and nothing of who sent
  it.

The set-up is twelve steps, from a new server to the look from prod1. It
is the plan's appendix E.1, line for line. The user runs every line,
from a Terminal window on the Mac that holds the SSH key, and reads what
it prints before the next one. Nothing runs against a server from a
chat. No line holds a dollar sign.

Three kinds of mark stand in the lines, in capitals: `ADDRESS` is the
new machine's public address and `KEY` its public key on the private
network; `PROD1ADDRESS` and `PROD1KEY` (and the same for prod2 and
prod3) are that server's public address and public key; `SHA256` is the
check number of `scripts/add-peer-on-a-database-server.sh` as GitHub's
`main` holds it. In a clone of this repository on a Mac,
`shasum -a 256 scripts/add-peer-on-a-database-server.sh` prints it. A
public key is no secret.

A line that is typed on prod1, prod2 or prod3 asks for that server's
admin password. Paste back only when a step prints something else than
its "Right".

Not tried on a real machine: every line of this walk. The scripts that
the lines call ran on a made-up machine on the build's Mac, with
stand-ins for WireGuard and the firewall; every line passes `bash -n`
and `dash -n`.

Before the first line: this repository is on GitHub's `main`, at
`https://github.com/Anosphere/redrawsoftware.git`, and the server is
made in Hetzner's cloud console: the type CPX22, the location
Falkenstein, the image Ubuntu 26.04, the SSH key ticked, the name
`redraw1`. The form picks three of these wrongly by itself: the image,
the key and the name.

1. Log in. It asks whether to trust the server: type yes.

```text
ssh -o ServerAliveInterval=20 -i ~/.ssh/estate-bootstrap root@ADDRESS
```

2. A look. Right: `redraw1`; a line with `Ubuntu 26.04`; `2`; a line `Mem:` with
   about 3,800; `Status: inactive`; `1`.

```text
hostname; grep PRETTY_NAME /etc/os-release; nproc; free -m | sed -n 2p; ufw status | sed -n 1p; grep -c . /root/.ssh/authorized_keys
```

3. The name, the updates, the restart. Right: `UPDATED` as the last line, then the
   window says the connection was closed. Wait a minute and log in again.

```text
hostnamectl set-hostname redraw1 && echo 'preserve_hostname: true' > /etc/cloud/cloud.cfg.d/99-hostname.cfg && export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a && apt-get update && apt-get -y -o Dpkg::Options::=--force-confold full-upgrade && apt-get -y autoremove && echo UPDATED && reboot
```

4. Logins by key alone, and the firewall. Right: `passwordauthentication no`,
   `kbdinteractiveauthentication no`, a line `permitrootlogin` that ends in
   `without-password` or `prohibit-password` (the same thing); then `Status:
   active` and four rules, port 22 and port 51820, each for IPv4 and IPv6. Keep
   this window open and log in from a second window before you close it.

```text
{ echo 'PasswordAuthentication no'; echo 'KbdInteractiveAuthentication no'; echo 'PermitRootLogin prohibit-password'; } > /etc/ssh/sshd_config.d/10-key-only.conf && sshd -t && systemctl reload ssh && sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) ' && ufw default deny incoming && ufw default allow outgoing && ufw allow 22/tcp && ufw allow 51820/udp && ufw --force enable && ufw status
```

5. Node.js 24 and git. Right: `nodejs set on hold.` and a version that begins
   `v24.`.

```text
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource-setup.sh && bash /tmp/nodesource-setup.sh && apt-get install -y nodejs git && apt-mark hold nodejs && node -v
```

6. The program's user, the code, its one package. Right: `Cloning into`, a line
   `added` with a number of packages, and the commit of `main`.

```text
useradd --system --create-home --home-dir /opt/redraw --shell /usr/sbin/nologin redraw && chmod 755 /opt/redraw && runuser -l redraw -s /bin/bash -c 'git clone https://github.com/Anosphere/redrawsoftware.git /opt/redraw/redrawsoftware && cd /opt/redraw/redrawsoftware && npm ci --ignore-scripts --no-audit --no-fund && git log --oneline -1'
```

7. This machine's key for the private network. Right: `redraw1 public key:` and 44
   characters that end in `=`. That is `KEY` for step 9.

```text
cd /opt/redraw/redrawsoftware && sh scripts/private-network.sh key
```

8. The Mac's own window. A look at the set of the three database servers. Right:
   one `Leader`, and the two others running.

```text
ssh -t prod2 'sudo patronictl -c /etc/patroni/patroni.yml list'
```

9. The Mac's own window, three times: this line as it stands for prod1, then with
   `prod2` in the place of `prod1`, then with `prod3`. The first printed line is
   that server's public address, the second its public key: keep both for step 10.
   Right after them: `/tmp/add-peer.sh: OK`, `peers before: 7, now: 8`, a line with
   `KEY` and `10.11.0.50/32`, and `added: redraw1 as 10.11.0.50`. Seven is what
   prod3 had on 2026-11-21; right is a second number that is one higher than the
   first. A line that begins `STOP:` means nothing was changed: paste it.

```text
ssh -G prod1 | grep -i '^hostname '; ssh -t prod1 'sudo wg show wg0 public-key; curl -fsSL -o /tmp/add-peer.sh https://raw.githubusercontent.com/Anosphere/redrawsoftware/main/scripts/add-peer-on-a-database-server.sh && echo "SHA256  /tmp/add-peer.sh" | sha256sum -c && sudo sh /tmp/add-peer.sh redraw1 10.11.0.50 ADDRESS KEY'
```

10. The window of `redraw1`. It joins the network. Right: its settings, with no
    private key among them; then `prod1: reached`, `prod2: reached`, `prod3:
    reached` and `reached 3 of 3`.

```text
cd /opt/redraw/redrawsoftware && sh scripts/private-network.sh join 10.11.0.50 PROD1ADDRESS PROD1KEY PROD2ADDRESS PROD2KEY PROD3ADDRESS PROD3KEY
```

11. The program. Right: `active`, and a line that begins `redrawsoftware listening
    on 10.11.0.50:8443`.

```text
cd /opt/redraw/redrawsoftware && sh scripts/install-system-files.sh
```

12. The Mac's own window. The look from prod1, and the look from outside. Right:
    `{"status":"ok"}`, then `closed`.

```text
ssh prod1 'curl -s -m 5 http://10.11.0.50:8443/health; echo'; nc -z -G 3 ADDRESS 8443 && echo OPEN || echo closed
```

## After a pull

On `redraw1`, as root. The line pulls as the user `redraw`, installs the
one package as the lock file names it, and runs the install script
again, which restarts the program. Right at its end: `active`, and a
line that begins `redrawsoftware listening on 10.11.0.50:8443`.

```text
runuser -l redraw -s /bin/bash -c 'cd /opt/redraw/redrawsoftware && git pull --ff-only && npm ci --ignore-scripts --no-audit --no-fund' && cd /opt/redraw/redrawsoftware && sh scripts/install-system-files.sh
```
