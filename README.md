# redrawsoftware

The redraw program: it draws an uploaded picture again as a fresh JPEG,
each picture in a process of its own. It also draws the kept pictures
of a photo from the photo's own file: a keeper's three, and the two or
three of a photo in an anoTool.

It is the first half of the masterpod's picture check. With the check
switched on, the masterpod does not store the bytes of a picture that
came for a public chat room or for a post on a site. It sends them to
this program, which runs on a small server of its own, `redraw1`. The
program opens the picture, draws it again and hands back a fresh JPEG.
The masterpod then has that JPEG judged by a model on a second server,
`ai1` (the repository `aiserversoftware`), and keeps the redrawn JPEG
only when the model passes it.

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
- A photo's file, on the second route, is drawn in a process of its own
  too, once: the file's pixels are decoded one time, and each asked
  picture is written from the same pixels, the longer side at the asked
  number or less, never larger than the photo. Such a file may have 20 MB,
  16,383 pixels a side and 67 megapixels. It is refused when it is broken:
  cut off, or not to be turned into a picture. A file with a small mistake
  in it, as some phone cameras write, is drawn, where the first route
  refuses every file in which the decoder notices anything wrong. A JPEG
  or a WebP whose picture data is damaged in the middle is drawn too, with
  the damage in its pictures: the decoder only warns at it. Its
  process is ended after fifteen seconds.
- Two pictures are drawn at the same moment and eight more may be inside.
  A further one is told `busy` before its body is read, so the program
  never holds more than ten pictures.
- Before it listens, the program draws one picture of its own, a white
  dot, once through each of its two kinds of process. When either fails
  it ends, so a server whose library is missing never answers a picture.

What the sandbox does not do. It keeps a decoder that a picture has
broken away from the masterpod and from the AI server. It does not make
this program's answer true: a redraw server that a picture has broken
can hand back a picture of its own choosing, or the uploaded bytes
themselves. The masterpod therefore believes nothing of an answer beyond
what it can read for itself. What is stored is still exactly what the
model judged.

It is written with Node's own `http` and has one package, `sharp`
0.35.5. It has two routes for pictures and one that says the program
runs, and the fewer packages a sandbox has, the less there is to keep up
to date.

## What is in it

| File | What it is |
| --- | --- |
| `src/server.js` | the HTTP server, the queue, one child process a picture |
| `src/redraw-one.js` | the child: one picture in, one JPEG out, then it ends |
| `src/redraw-sizes-one.js` | the child of the second route: one photo's file in, one JPEG for each asked side out, then it ends |
| `src/settings.js` | the settings, each with a default |
| `network/redraw.env` | the settings on `redraw1`, committed, nothing secret |
| `deploy/redraw.service` | the unit |
| `scripts/install-system-files.sh` | puts the unit in place and restarts the program |
| `scripts/private-network.sh` | this machine's side of the private network |
| `scripts/add-peer-on-a-database-server.sh` | prod1, prod2 and prod3's side of it |
| `docs/schemas.md` | an old paper, frozen: see the last part |

## The routes

| Route | Who may call it | What it does |
| --- | --- | --- |
| `POST /redraw` | whoever reaches the port: on `redraw1` the masterpod's three servers alone | Draws one picture again, in a process of its own, and answers the fresh JPEG. |
| `POST /redraw-sizes` | the same | Draws the kept pictures of one photo from the photo's file, in a process of its own, and answers one fresh JPEG for each asked side. |
| `GET /health` | the same | Says that the program runs. |

The bodies and the answers:

```text
POST /redraw      body { "contentType": "<image/jpeg, image/png or image/webp>", "image": "<the picture, base64>" }

200 { "contentType": "image/jpeg", "image": "<the fresh JPEG, base64>" }
422 { "error": "not a picture" }
503 { "error": "busy" }
500 { "error": "failed" }
400 { "error": "bad request" }
413 { "error": "too large" }
404 { "error": "not found" }

POST /redraw-sizes?sides=320,720,4096
                  body: the photo's file as it is, as bytes
                  Content-Type: image/jpeg, image/png or image/webp

200 Content-Type: multipart/form-data; boundary=redraw-<32 hex characters>
    one part for each asked side, the smallest first:
      Content-Disposition: form-data; name="<the side>"; filename="<the side>.jpg"
      Content-Type: image/jpeg
      <the fresh JPEG, as bytes>
422, 503, 500, 400, 413 and 404 as above

GET /health       200 { "status": "ok" }
```

`sides` names one to three whole numbers, each from 1 to `MAX_SIDE`, the
smallest first, with commas between them. Each picture has its longer
side at that number or less and is never made larger than the photo, so
a photo of 720 pixels asked at 320 and 720 comes back at 320 and at its
own 720. The answer has the format of a form upload, so that the
pictures travel as bytes in this direction too; the masterpod reads it
with Node's own `Response`.

| Answer | When |
| --- | --- |
| `200` | the picture was drawn again |
| `422 not a picture` | the picture's own process said that the bytes are no picture it takes: not a file of the named type, damaged in any way, or more than `MAX_SIDE` pixels a side. On `/redraw-sizes`: not a file of the named type, broken, more than `MAX_PHOTO_SIDE` pixels a side, or more than `MAX_PHOTO_PIXELS` pixels in all |
| `503 busy` | as many pictures are inside as may be, `WORKERS` and `WAITING` together. Answered before the body is read; the connection is then closed |
| `500 failed` | the picture's process ran longer than `REDRAW_MS`, or than `PHOTO_MS` on `/redraw-sizes`, did not start, wrote too much, or ended in a way of its own; on `/redraw-sizes` also when it answered in a form of its own: its first line did not name one picture for each side, or the lengths did not add up to the bytes |
| `400 bad request` | the body is no JSON, `contentType` is none of the three, or `image` is not base64 of 1 to `MAX_IMAGE_BYTES` bytes. On `/redraw-sizes`: `sides` is not as told above, `Content-Type` is none of the three, or the body is empty |
| `413 too large` | the body is longer than the largest picture's base64 can be, or on `/redraw-sizes` longer than `MAX_PHOTO_BYTES`. Answered without reading the rest; the connection is then closed |
| `404 not found` | any other method or path |

Only a `422` says for certain that the picture itself is at fault.

The program has no login and no TLS. On the server it listens on the
private network's address alone, and the machine's firewall lets the
port in from the masterpod's three servers only. The masterpod waits
five seconds for an answer of `/redraw` and twenty for one of
`/redraw-sizes`.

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
| `MAX_PHOTO_BYTES` | `20971520` | `20971520` | the largest photo's file that `/redraw-sizes` takes, in bytes, 1 to 104857600 |
| `MAX_PHOTO_SIDE` | `16383` | `16383` | the most pixels a side of such a photo, 1 to 16383 |
| `MAX_PHOTO_PIXELS` | `67108864` | `67108864` | the most pixels of such a photo in all, width times height, 1 to 268402689 |
| `PHOTO_MS` | `15000` | `15000` | how long the process of one photo's file may run, in milliseconds, 100 to 60000 |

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
redrawsoftware listening on 127.0.0.1:8443; JPEG quality 85; at most 4096 pixels a side and 10485760 bytes; 2 at work, 8 waiting, 3000 ms each; a photo's file at most 20971520 bytes, 16383 pixels a side and 67108864 pixels, 15000 ms each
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

The program runs on a server of its own at Hetzner, `redraw1`: a cloud
server of the type CPX22 with Ubuntu 26.04, in Falkenstein. It has the
base that `monitor1` has: logins by key alone, and a firewall. It is on
the private WireGuard network `wg0` of the masterpod's three servers,
prod1, prod2 and prod3, with the address 10.11.0.50. On the server:

- The code is the clone of this repository at
  `/opt/redraw/redrawsoftware`, owned by the system user `redraw`, whose
  home is `/opt/redraw` and who cannot log in.
- The settings are the committed file `network/redraw.env`. Nothing in
  it is secret, and no `.env` exists on the server.
- One unit, `deploy/redraw.service`. It runs
  `node --env-file=network/redraw.env src/server.js` as the user
  `redraw` and starts it again five seconds after it ends. The program
  may take three gigabytes of the machine's 3.8 GB of memory, none of
  the swap and 256 tasks; the unit's own comment says where the three
  come from. It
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

The set-up is twelve steps, from a new server to the look from prod1.
The user runs every line, from a Terminal window on the Mac that holds
the SSH key, and reads what it prints before the next one. Nothing runs
against a server from a chat. No line holds a dollar sign.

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

Every line of this walk has run on the real machines once: it is how
`redraw1` was set up.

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
   Right after them: `/tmp/add-peer.sh: OK`, a line `peers before:` with two
   numbers, the second one higher than the first, a line with `KEY` and
   `10.11.0.50/32`, and `added: redraw1 as 10.11.0.50`. A line that begins
   `STOP:` means nothing was changed: paste it.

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

## Old papers

`docs/schemas.md` was the record until December 2026: the route, the
settings, the rules, the server's files, and the notes of the build. It
is frozen: nothing is added to it, and where it and the code differ, the
code is right. The plan that this repository was built from is
`forclaude/image-scanner-plan-1.md`, beside the repositories: it tells
why the picture check is built the way it is.
