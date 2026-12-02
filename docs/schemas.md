> FROZEN on 2026-12-02. Nothing is added to this file and nobody keeps it up. It tells what was planned and built until that day. Where it and the code differ, the code is right: read the code, its comments and README.md.

# redrawsoftware: the record

The route, the settings and the rules of the redraw program, the files
that put it on its server, and at the end the notes: what the build
checked, and every choice it made where the plan is silent.

Built from `~/Desktop/Z-TestNet/forclaude/image-scanner-plan-1.md`
(FINAL, 2026-11-28), in that plan's step 1, on 2026-11-28. Where this
file says "the plan", "reading 24" or "decision 15", it means that file.
`package.json`, `.gitignore` and every file under `src/`, `network/`,
`deploy/` and `scripts/` are the text of the plan's appendix A, letter
for letter. The lines the operator runs are in `README.md`: "The server"
is the plan's appendix E.1, line for line.

What the build ran and what it did not run is in the Notes. In short:
the program ran on the build's Mac, on 127.0.0.1. Nothing in this
repository has run on `redraw1`, with systemd, with WireGuard or behind
a firewall.

## 1. The program

One job: a picture comes in, a fresh JPEG goes out.

Where it stands, by the plan's "How it works". When this file was
written, the masterpod's part was the plan's step 3 and not built.

```text
the wallet ──▶ the masterpod ──▶ redraw1   POST /redraw          a fresh JPEG comes back
                           └───▶ ai1       POST /check-picture   pass or stop comes back
```

- The masterpod makes both calls itself: first here, then, with the JPEG
  that came back, to the AI server. This program calls nothing. The
  verdict never passes through it, and `redraw1` and `ai1` never talk to
  each other.
- The first picture that takes this road is a public chat room's
  picture, and only that one (decision 5).
- The program picks no size. A route of the masterpod names its own
  limits; this program takes a picture of up to `MAX_SIDE` pixels a side
  and `MAX_IMAGE_BYTES` bytes and writes it back with its own width and
  height (decision 17).

The files:

```text
redrawsoftware/
  README.md  LICENSE  .gitignore
  package.json  package-lock.json
  src/server.js            the HTTP server, the queue, one child process a picture
  src/redraw-one.js        the child: one picture in, one JPEG out, then it ends
  src/settings.js          the settings, each with a default (section 3)
  network/redraw.env       the settings on redraw1, committed, nothing secret (section 5.1)
  deploy/redraw.service    the unit (section 5.2)
  scripts/install-system-files.sh              puts the unit in place and restarts (section 5.3)
  scripts/private-network.sh                   this machine's side of the private network (section 5.4)
  scripts/add-peer-on-a-database-server.sh     prod1, prod2 and prod3's side of it (section 5.5)
  docs/schemas.md          this file
```

`package.json`: name `redrawsoftware`, version `0.1.0`, private,
`"type": "module"`, `"main": "src/server.js"`, the scripts `start`
(`node src/server.js`) and `dev` (`node --watch src/server.js`),
`"engines": { "node": ">=24" }`, license Apache-2.0, and one dependency,
`"sharp": "0.35.5"`, with no caret. `.gitignore`: `/node_modules`,
`.env`, `.DS_Store`. `LICENSE`: the Apache 2.0 text, the same file as in
the other repositories.

`package-lock.json` names 32 packages, every one from
`registry.npmjs.org` and with its check sum: `sharp` 0.35.5, the three
small packages it needs (`@img/colour` 1.1.0, `detect-libc` 2.1.2,
`semver` 7.8.6), and 28 optional ones, which are the library's parts for
every kind of machine. A machine installs its own part alone: six
packages in all. `redraw1`'s part is `@img/sharp-linux-x64` 0.35.5 with
`@img/sharp-libvips-linux-x64` 1.3.4. No package has an install script,
so the server installs with `npm ci --ignore-scripts`.

The program is written with Node's own modules: `http`,
`child_process`, `url` and `net`. It has no Express and no other package
than `sharp`, which only the child loads (reading 28).

The start (`src/server.js`), in order:

1. The settings are read (section 3). A wrong one ends the start.
2. The white dot is drawn (section 4.6). When no JPEG comes back, the
   program prints one line and ends with code 1.
3. The program listens on `LISTEN_HOST`, port `PORT`, and prints one
   line:

```text
redrawsoftware listening on 127.0.0.1:8443; JPEG quality 85; at most 4096 pixels a side and 10485760 bytes; 2 at work, 8 waiting, 3000 ms each
```

## 2. The route

### 2.1 The request

```text
POST /redraw
content: JSON   { "contentType": "<image/jpeg, image/png or image/webp>", "image": "<the picture's bytes, base64>" }
```

`image` is base64 in the standard alphabet (`A` to `Z`, `a` to `z`, `0`
to `9`, `+` and `/`), with or without the `=` at its end, with no space
and no line break. It must decode to 1 to `MAX_IMAGE_BYTES` bytes.
The request's `content-type` header is not looked at. The path is held
against `/redraw` exactly: with a question mark and more behind it, it
is another path.

### 2.2 The answers

Every answer is JSON, with `content-type: application/json` and a
`content-length`.

| Status and body | When | The picture's line in the log |
| --- | --- | --- |
| `200 { "contentType": "image/jpeg", "image": "<base64>" }` | the picture was drawn again | `redraw ok: ...` |
| `422 { "error": "not a picture" }` | the picture's own process ended with code 3: the bytes are no picture it takes (section 4.2) | `redraw refused: ...` |
| `503 { "error": "busy" }` | `WORKERS` + `WAITING` pictures are inside already (section 4.3) | `redraw busy: ...` |
| `500 { "error": "failed" }` | the picture's process ran too long, did not start, wrote too much or ended in a way of its own (section 4.4); or something else failed inside the request | `redraw failed: ...` |
| `400 { "error": "bad request" }` | the body is no JSON or no object, `contentType` is none of the three, or `image` is not base64 of 1 to `MAX_IMAGE_BYTES` bytes | none |
| `413 { "error": "too large" }` | the body is longer than the largest picture's base64 and 1,024 bytes of JSON around it: 13,982,040 bytes as the program is set | none |
| `404 { "error": "not found" }` | any other method or path | none |

Only the `422` says for certain that the picture is at fault: it is the
one answer that the picture's own process decided. A picture over the
byte limit gets `400` or `413`, never `422`.

`busy` and `too large` are answered before the body is read to its end.
Such an answer carries `connection: close`, and the request is ended
once the answer is written, so that what is still on its way cannot be
taken for a next request. A caller whose body is still on its way may
then see a closed connection in the place of the answer. By the plan,
both are no answer to the masterpod.

### 2.3 The order of the checks

1. `GET /health` is answered.
2. Anything but `POST /redraw` is answered `404`.
3. When `WORKERS` + `WAITING` pictures are inside: `503 busy`, and the
   body is not read.
4. The request takes a place. The body is read, up to the limit of
   2.2; past it: `413`.
5. The body is read as JSON; `contentType` and `image` are checked:
   `400`.
6. The picture waits for a free place at work, is drawn in a process of
   its own, and is answered `200`, `422` or `500`.

### 2.4 `GET /health`

`200 { "status": "ok" }`. It says that the program runs and listens.
Since the program draws the white dot before it listens, an answer also
says that a picture's process could draw when the program started. It
draws nothing itself and prints no line.

### 2.5 A slow caller

A caller that sends its request too slowly is cut off: the headers must
be there within 5 seconds and the whole request within 10. Node looks at
the two limits once a second (`connectionsCheckingInterval`). Node
itself then answers `408 Request Timeout` and closes the connection. In
the build, headers that were never finished were cut off after 5.7
seconds, with no line in the log, and half a body after 10.6 seconds,
with the line `redraw failed: aborted`.

### 2.6 Who may ask

The program has no login and no TLS, and it does not know its callers
apart. On `redraw1` it listens on the private network's address alone;
the machine's firewall lets the port in from the masterpod's three
servers only, and the unit lets the program talk to those three only
(section 5).

## 3. The settings

`src/settings.js` reads them once at the start, from the environment.
Every one has a default, so a developer's machine needs no env file. On
`redraw1` they come from the committed file `network/redraw.env`, which
the unit hands to node with `--env-file` (section 5.1).

| Variable | Default | On `redraw1` | Allowed | What it is |
| --- | --- | --- | --- | --- |
| `LISTEN_HOST` | `127.0.0.1` | `10.11.0.50` | one IPv4 address, not `0.0.0.0` | where the program listens: on the server its address on the private network |
| `PORT` | `8443` | `8443` | 1 to 65535 | the port |
| `MAX_IMAGE_BYTES` | `10485760` | `10485760` | 1 to 104857600 | the largest picture it takes, in bytes: the masterpod's own largest number |
| `MAX_SIDE` | `4096` | `4096` | 1 to 16383 | the most pixels a side: the masterpod's largest, for a selfie |
| `JPEG_QUALITY` | `85` | `85` | 1 to 100 | the quality of the JPEG it writes |
| `WORKERS` | `2` | `2` | 1 to 64 | how many pictures are drawn at the same moment; `redraw1` has two processors |
| `WAITING` | `8` | `8` | 1 to 1000 | how many more may be inside: their body is being read, or they wait |
| `REDRAW_MS` | `3000` | `3000` | 100 to 60000 | how long one picture's process may run, in milliseconds |

A variable that is not set, or set to nothing, takes its default. A
whole number is digits alone, with no sign, no space and no zero in
front, and inside its range. `LISTEN_HOST` is one IPv4 address;
`0.0.0.0`, which is every address of the machine, is refused. Anything
else ends the start with Node's own lines for an error that nobody
caught, one of which names the variable, and with code 1:

```text
Error: JPEG_QUALITY must be a whole number from 1 to 100, got "0"
Error: LISTEN_HOST must be one IPv4 address of this machine, got "0.0.0.0"
```

Why 85: by the plan's trial the heaviest picture of 320 by 320 pixels
that could be made has 95,005 bytes at quality 85 and 107,185 at quality
90, and the masterpod allows a room's picture 100,000 (reading 25).

Values that are worked out or fixed in `src/server.js`, not variables:

| Value | What it is |
| --- | --- |
| the longest body, `ceil(MAX_IMAGE_BYTES / 3) * 4 + 1024` bytes | the base64 of the largest picture, the JSON around it and some room: 13,982,040 |
| the most a picture's process may write, `MAX_SIDE * MAX_SIDE * 3 + 2048` bytes | raw pixels, three bytes each, and the tables that every JPEG carries: 50,333,696 |
| the three content types | `image/jpeg`, `image/png`, `image/webp` |
| 5 seconds, 10 seconds, 1 second | the limits for a slow caller (section 2.5) |
| the white dot | a PNG of one pixel, written by hand into the file as base64 (section 4.6) |

## 4. The rules

### 4.1 One picture, one process

Every picture is drawn in a process of its own, which the program
starts anew and which ends with its answer (reading 24):

```text
node src/redraw-one.js <contentType> <MAX_SIDE> <JPEG_QUALITY>
```

- The picture's bytes go in on standard input. The fresh JPEG comes out
  on standard output.
- The first line of standard error is `ok <width>x<height>`, or one of
  the process's own words for a refusal.
- Exit code 0: a JPEG is on standard output. Exit code 3: not a picture.
  Anything else is a crash.
- The process gets `PATH` from the program's environment and nothing
  else of it.

The program takes a picture for drawn only when the process ended with
code 0, wrote at least one byte, and its first line begins with `ok `.

### 4.2 What the process does with a picture

In this order (`src/redraw-one.js`):

1. Every decoder of the library is blocked, and the one decoder of the
   named type is let in again: `VipsForeignLoadJpegBuffer` for
   `image/jpeg`, `VipsForeignLoadPngBuffer` for `image/png`,
   `VipsForeignLoadWebpBuffer` for `image/webp`. So a PNG that is named
   a JPEG is refused: the JPEG decoder cannot read it, and the PNG
   decoder may not run. The library's cache is off, and it works with
   one thread.
2. The picture is opened with `failOn: 'warning'`, the library's own
   word for input that is not trusted: a file that is damaged in any way
   is refused. A file whose header names more than `MAX_SIDE` times
   `MAX_SIDE` pixels is stopped before a pixel is decoded. Of a moving
   picture the first frame is taken.
3. The width and the height must each be 1 to `MAX_SIDE` pixels.
4. A picture of 16 bits a colour is worked on in sRGB. Left alone, the
   library would work on it in the wider colours of Display P3 and write
   those numbers into a JPEG that names no profile, so every colour
   would be a little wrong.
5. The picture is turned upright by its own note, which is then gone. A
   see-through picture is laid on white. The colours are written as
   sRGB.
6. It is written as a JPEG at quality `JPEG_QUALITY`, with colour at
   half the sharpness of light (4:2:0), not progressive, with the
   library's plain encoder (`mozjpeg: false`) (reading 25).

No note of the old file is carried over: no EXIF, no colour profile, no
XMP (reading 26). The picture is not made smaller or larger.

The process's own words for a refusal, each with exit code 3:

| Word | When |
| --- | --- |
| `could not be read` | the library refused the bytes at any point: not a file of the named type, damaged, or a header that names too many pixels |
| `too large` | the width or the height is not 1 to `MAX_SIDE` pixels |
| `bad arguments` | the process was started with a content type or a number that it does not take |

The decoder's own words are never handed on: they can hold text from
the file (reading 36).

### 4.3 How many at once

Three numbers in `src/server.js`: how many pictures are inside (their
body is being read, they wait, or they are being drawn), how many of
those are being drawn, and the list of those that wait.

- `WORKERS` pictures are drawn at the same moment. The next ones wait,
  in the order they came.
- A request takes its place before its body is read. When `WORKERS` +
  `WAITING` are inside, a further one is told `503 busy` and its body is
  not read. So the program never holds more than `WORKERS` + `WAITING`
  bodies: ten as it is set (reading 27).
- A place is given back when the answer's connection closes: when the
  answer is written, and also when the caller went away before that.

### 4.4 How a picture's process can fail

| What happened | The program's word | The answer |
| --- | --- | --- |
| the process ran longer than `REDRAW_MS` and was ended | `took too long` | `500 failed` |
| the system gave no process, for want of memory for instance | `did not start` | `500 failed` |
| the process wrote more than the most it may write (section 3) and was ended | `wrote too much` | `500 failed` |
| the process ended with another code than 0 or 3, or by a signal | `ended with <the code or the signal>` | `500 failed` |
| the process ended with code 3 | the process's own word (section 4.2) | `422 not a picture` |

A process that is ended by the program is ended with `SIGKILL`. Of what
the process writes on standard error the program takes the first line,
puts a `?` for every character that is not plain printable ASCII, and
cuts the line at 60 characters. It stops keeping standard error once it
holds 200 characters.

### 4.5 A caller that goes away

When the answer's connection closes before the answer is written, the
caller went away. A picture that waits then leaves the list undrawn, and
one that is being drawn has its process ended. Nothing is answered, and
the log gets `redraw dropped: ...`.

### 4.6 The white dot

Before it listens, the program draws one picture of its own through the
same process as every picture: a white dot, a PNG of one pixel. When no
JPEG comes back, a picture's process cannot draw at all, because its
library is not there, for instance. The program then prints one line and
ends with code 1 instead of failing every picture:

```text
redrawsoftware cannot draw: the picture's process ended with 1
```

On the server the unit starts the program again five seconds later, so
such a server never answers a picture and never answers `/health`.

### 4.7 What is logged

One line for each picture, on standard output, which on the server is
the unit's journal (reading 36). Each is one of these:

```text
redraw ok: image/png 68120 bytes to image/jpeg 22284 bytes 320x320 in 43 ms
redraw refused: image/jpeg 880 bytes, could not be read, in 41 ms
redraw refused: image/png 796 bytes, too large, in 65 ms
redraw failed: image/jpeg 1272007 bytes, the picture's process took too long, in 109 ms
redraw dropped: image/jpeg 1272007 bytes, the caller went away, after 47 ms
redraw busy: 2 at work, 8 waiting
redraw failed: aborted
```

Each of these seven is a line that the program printed in the build; the
fourth with `REDRAW_MS` set to 100.

- `redraw ok`: the type and the bytes that came, the bytes and the size
  of the JPEG that went back, and the milliseconds from the request's
  first moment to the answer.
- `redraw refused`: with the process's own word (section 4.2).
- `redraw failed`: with the program's word (section 4.4). When something
  else fails inside a request, the line is `redraw failed:` and the
  error's own words, as in the last line above: a caller cut the
  connection in the middle of its body, and `aborted` is Node's word for
  it.
- `redraw busy`: how many pictures were at work and how many waited when
  a further one was turned away.
- `400`, `404`, `413` and `/health` print no line.

Besides these, the line of the start (section 1) and the line of a start
that cannot draw (section 4.6).

No line holds a picture, a name, an address or anything of who sent a
picture: the program is told none of it.

### 4.8 What is kept

Nothing. The program writes no file. A picture is in memory while it is
drawn and gone with its answer.

## 5. The server's files

### 5.1 `network/redraw.env`

The settings on `redraw1`, committed, nothing secret: the eight
variables of section 3 with the values of its column "On `redraw1`".
The unit hands the file to node with `--env-file`. No `.env` exists on
the server.

### 5.2 `deploy/redraw.service`

The unit, installed as `/etc/systemd/system/redraw.service` by
`scripts/install-system-files.sh`. It holds no secret.

| Lines | What they do |
| --- | --- |
| `Wants=network-online.target`, `After=network-online.target wg-quick@wg0.service` | the program listens on the private network's address, so it starts after that network is up |
| `User=redraw`, `WorkingDirectory=/opt/redraw/redrawsoftware` | the program runs as the user `redraw`, who owns the code and nothing else |
| `ExecStart=/usr/bin/node --env-file=network/redraw.env src/server.js` | the start |
| `Restart=always`, `RestartSec=5` | a program that ends is started again five seconds later |
| `MemoryMax=2G`, `MemorySwapMax=0`, `TasksMax=256` | the most it may take of the machine: two gigabytes of memory, none of the swap, 256 tasks. Each picture is a process of its own |
| `OOMPolicy=continue` | when the system ends one picture's process for taking too much memory, the program goes on running and only that picture fails. Without the line the system would stop the whole program for it |
| `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `PrivateDevices=yes` | the program sees the system's folders as read-only, sees no home folder and no device, has a `/tmp` of its own, and can gain no right that the user `redraw` has not |
| `IPAddressDeny=any`, `IPAddressAllow=10.11.0.11 10.11.0.12 10.11.0.13` | it may talk to the masterpod's three servers and to nothing else, whatever a picture does to it |
| `WantedBy=multi-user.target` | it starts with the machine |

These are the rules that the masterpod's unit has, and one more: the two
`IPAddress` lines (reading 39).

### 5.3 `scripts/install-system-files.sh`

Run as root, from the repository's folder, at the set-up and again after
every pull. Every step is safe to repeat. It puts the unit in place
(mode 644, owned by root), has systemd read it, sets the program to
start with the machine, restarts the program, waits three seconds, and
prints whether the program is active and the last five lines of its
journal. Right: `active`, and among the lines the line of the start.
When the program is not active after the three seconds, the script ends
at that word, such as `activating` or `failed`, and does not print the
journal's lines: it runs with `set -e`. That is read from the script;
the build's Mac has no systemd.

It stops with `STOP: this script must run as root.` or
`STOP: run it from the repository's folder.` and has then changed
nothing.

### 5.4 `scripts/private-network.sh`

This machine's side of the private network of the masterpod's three
servers (WireGuard, `wg0`). Run as root, from the repository's folder.
Safe to repeat. Two words:

`sh scripts/private-network.sh key` installs WireGuard when the machine
has none (what `apt-get` prints goes to `/root/private-network-apt.txt`),
makes this machine's key when it has none, and prints the public half:

```text
redraw1 public key: <44 characters that end in =>
```

The private half is `/etc/wireguard/wg0.privkey`, readable by root
alone. It never leaves the machine and is never printed.

`sh scripts/private-network.sh join <this machine's private address>
<prod1's public address> <prod1's public key> <prod2's public address>
<prod2's public key> <prod3's public address> <prod3's public key>`:

1. It checks, and stops when one does not hold: seven values; the
   private address is `10.11.0.<number>` and none of the three servers'
   own; the three public addresses have the form of an address; the
   three keys have the form of a WireGuard key, 43 characters and `=`,
   and no two are the same; the machine has its key; the firewall is on.
2. It writes `/etc/wireguard/wg0.conf`, readable by root alone: this
   machine's address in 10.11.0.0/24, port 51820, MTU 1420, its private
   key, and one peer for each of prod1, prod2 and prod3, with that
   server's key, its private address alone as what may come from it
   (10.11.0.11, 10.11.0.12, 10.11.0.13), its public address and port
   51820, and a keepalive of 25 seconds. Settings that were there before
   are kept as `/etc/wireguard/wg0.conf.before`.
3. It starts the network now and at every start of the machine.
4. It adds three firewall rules: port 8443, TCP, in on `wg0`, from
   10.11.0.11, from 10.11.0.12 and from 10.11.0.13.
5. It prints the settings without the line of the private key, and then
   which of the three servers a ping reaches:

```text
prod1: reached
prod2: reached
prod3: reached
reached 3 of 3
```

A server that has not got this machine as a peer yet prints
`prodN: NOT reached (has prodN got this machine as a peer yet?)`.

A stop is one line, `STOP: <why>. Nothing was changed.` Every check
comes before the first write. A command that fails after the checks,
such as the start of the network, ends the script there with that
command's own words: the script runs with `set -e`. The new settings are
then written already, and the settings of before are in
`/etc/wireguard/wg0.conf.before`. That is read from the script, not
tried.

### 5.5 `scripts/add-peer-on-a-database-server.sh`

Prod1, prod2 and prod3's side: run on each of the three, one at a time,
as root. It makes one new machine a peer of that server's private
network. The running network is not restarted and no other peer is
touched: the new peer is added to the running network with
`wg addconf`, and the same lines are then written to the end of
`/etc/wireguard/wg0.conf`, so that the peer is still there after a
restart (reading 40).

```text
sudo sh add-peer-on-a-database-server.sh <name> <its private address> <its public address> <its public key>
```

It stops and changes nothing when it does not run as root, when a value
has the wrong form, when the settings file is not there or the network
does not run, when the name, the private address or the key is in the
settings or in the running network already, or when WireGuard refuses
the new lines. A stop is one line, `STOP: <why>. Nothing was changed.`

The lines it adds:

```text
# <name>
[Peer]
PublicKey = <its public key>
AllowedIPs = <its private address>/32
Endpoint = <its public address>:51820
PersistentKeepalive = 25
```

What it prints when it has added the peer, for `redraw1`:

```text
peers before: 7, now: 8
<the running network's own line for the new peer: its public key and 10.11.0.50/32>
added: redraw1 as 10.11.0.50; the settings of before: /etc/wireguard/wg0.conf.before-redraw1
```

The first number is what the server had; right is a second number that
is one higher. The settings as they were before are kept beside the
file, under the name the last line gives.

The script is fetched onto a database server from GitHub by the walk's
step 9, which holds it against its check number first. It adds a peer
and no firewall rule: no machine's firewall lets 10.11.0.50 open a
connection of its own to anything on the private network (the plan's
"Who can reach what").

## 6. What it does not do

From the plan's "What it does not do", and from the planning chat's
trials and its second reader, whose every finding is mended or named
here as left.

- It judges nothing. Every picture that one of the three decoders opens
  comes back as a JPEG. The judgement is the model's, on `ai1`.
- It does not make its answer true. A redraw server that a picture has
  broken can hand back a picture of its own choosing, or the uploaded
  bytes themselves. The program hands on what a picture's process wrote
  without reading it; the masterpod reads the header itself and believes
  nothing more (reading 20).
- It does not make a picture smaller, and a fresh JPEG can be heavier
  than the picture that came. In the plan's trial a JPEG of the wallet's
  quality 80 came back 6 to 7 % heavier, and 4,096 by 4,096 pixels of
  noise came back as 11.9 MB, more than `MAX_IMAGE_BYTES`. That cannot
  happen with a room's picture of 320 pixels; a route with larger
  pictures has to look at it.
- A file with a small fault that every viewer still shows is refused,
  such as a JPEG whose scan header an old camera wrote a little wrong.
  That is the stated choice: a file damaged in any way is refused. The
  wallet draws every picture on a canvas before it sends it, so it
  matters only if a camera's own file ever comes straight to this
  program.
- A picture's process has no time limit of its own: the program ends it.
  When the program itself is ended, systemd ends every process of the
  unit.
- It has no login and no limit for one caller. The private network, the
  firewall and the unit's two `IPAddress` lines keep strangers out.
- It has the picture unencrypted while it handles it, as the masterpod
  and `ai1` have. It keeps none.
- It is no virus scanner: such a scanner knows files that are already
  known to be bad, and the redraw throws the uploader's bytes away.
- Nobody watches `redraw1`: the watchers of production do not watch the
  two new servers. Once the picture check is switched on and `redraw1`
  is down, the masterpod's log says so and nobody can set a room's
  picture; nobody is told otherwise.
- Not tried by anybody: an Ultra HDR JPEG of a phone. Not explained: in
  the second reader's very first burst of 60 large pictures, 16 callers
  got a reset connection with no line in the log; nine later bursts
  never did.

## Notes

The build of 2026-11-28: what it checked, and every choice it made where
the plan is silent. `<tools>` stands for the plan's tools folder,
`forclaude/image-scanner-plan-1-tools/`, beside the plan. Every picture
of the checks is one of the harmless made files of that folder:
landscapes and patterns.

### The checks of the build

On the build's Mac, with Node v24.22.0 and npm 11.19.1. These are the
checks of the plan's section 1.1:

- `node --check` on the three files of `src/`: each passed.
- `sh -n` and `dash -n` on the three scripts: each passed.
- `package.json`, `.gitignore` and the eight files of `src/`,
  `network/`, `deploy/` and `scripts/` were written by the plan's own
  tool from the plan's appendix A, and each was compared with `cmp` with
  the copy in which the plan was tried, in `<tools>/redrawsoftware/`:
  the same bytes, all ten.
- The lock file names the server's part of the library:
  `grep -c '"node_modules/@img/sharp-linux-x64"' package-lock.json`
  printed `1`.
- The plan's kept trial, run from this folder:
  `node <tools>/trials/redraw/server-trial.mjs <tools>/trials/pictures/inputs 59632 <an empty scratch folder>`.
  It starts the program on 127.0.0.1 and sends it 26 made files. 41
  checks, each "as expected", and the last line "everything as
  expected". Its output is the planning chat's kept output line for
  line, but for the milliseconds.
- Nothing listened when the build ended, and no process of the program
  was left.

What the kept trial showed in this run:

- Every good JPEG, PNG and WebP came back as a JPEG of the same width
  and height: at 320, 720, 1,568 and 4,096 pixels.
- A JPEG of 320 by 200 that its note turns came back upright, as 200 by
  320. A see-through PNG came back on white: its corner pixel was 255,
  255, 255, where the file's own colour under the see-through part was
  red. A CMYK JPEG, a grey one, a progressive one and a PNG of 16 bits a
  colour came back as sRGB with three channels. A moving WebP gave its
  first frame. No answer held EXIF, a colour profile, XMP or a note of
  its turn.
- The orange of 16 bits a colour: tagged sRGB it came back as rgb(200,
  100, 50), which is right; tagged Display P3 as rgb(216, 93, 33), where
  215, 93, 31 is right.
- Refused with `422`, each in 42 to 61 ms: a JPEG cut in half, a garbled
  one, text, a GIF and a PNG named JPEG, an SVG and a TIFF named PNG, a
  PNG whose header names 30,000 by 30,000 pixels, and a true PNG of
  5,000 by 10.
- The heaviest picture of 320 by 320 among the made files came back with
  94,930 bytes.
- `404`, `400` and `413` for requests that are no picture request, and a
  good picture right after the `413`.
- A picture took 43 to 60 ms up to 1,568 pixels and 117 to 121 ms at
  4,096 by 4,096, 15 runs each, a new process each time. `redraw1` has a
  slower processor, and its times are not known.
- Thirty at the same moment: 10 drawn, 20 told `busy`, all back after
  242 ms.
- Six callers that went away after 50 ms, each with the picture of 4,096
  pixels: 6 dropped, none drawn, and a small picture sent right after
  came back in 44 ms.
- A copy of `src/` with no library beside it printed
  `redrawsoftware cannot draw: the picture's process ended with 1`,
  ended with code 1 and never listened.

Tried beyond the plan's list, on the same Mac:

- The README's own lines of "Running it on this machine", as they stand,
  in zsh and in bash. `npm start` listened on 127.0.0.1:8443. The `curl`
  line sent a landscape of 320 by 320 pixels, 33,882 bytes with a
  camera's notes in it, and wrote a JPEG of 22,577 bytes, 320 by 320,
  with no note. With a PNG it wrote a JPEG. With a text file it printed
  `{"error":"not a picture"}`. The health line printed
  `{"status":"ok"}`.
- A copy of the fourteen files of the first commit, with
  `npm ci --ignore-scripts --no-audit --no-fund` run in it as the walk's
  step 6 has it, and `--offline` added so that nothing was fetched:
  `added 6 packages`. The kept trial from that copy: 41 checks, each "as
  expected".
- The plan's kept trial of a picture past its time limit
  (`<tools>/trials/redraw/slow-trial.mjs`, with `REDRAW_MS` at 100):
  `500 failed`, the line `redraw failed: ... took too long`, and a small
  picture right after it `200`.
- More requests, for the sentences of sections 2 and 4.7: base64 without
  the `=` at its end (`200`) and with a line break in it (`400`); a
  request with no `content-type` header and one named `text/plain` (both
  `200`); `POST /redraw?x=1` (`404`); a body that is JSON text, a JSON
  list and JSON null (each `400`); an image of no bytes (`400`); a
  caller that cut the connection in the middle of its body; a caller
  that sent half its body and waited; a caller that never finished its
  headers.
- Four wrong settings, each of which ended the start with code 1 and
  named the variable: `JPEG_QUALITY=0`, `LISTEN_HOST=0.0.0.0`,
  `PORT=08443`, `WORKERS=65`.
- `node --env-file=network/redraw.env` read the eight values of the file
  as they stand. The program was not started with them: the Mac has no
  address 10.11.0.50.
- The README's walk against the plan's appendix E.1: 13 lines to paste,
  the same lines in the same order, letter for letter, and the words of
  the twelve steps the same. No line holds a dollar sign, and each
  passes `bash -n` and `dash -n`.

Not tried by the build:

- Anything on `redraw1`, which did not exist: the unit with systemd, the
  two network scripts with real WireGuard and a real firewall, and every
  line of the walk. In the planning chat, copies of the two network
  scripts ran on a made-up machine, with stand-ins for WireGuard and the
  firewall. The scripts here are those copies byte for byte, and the
  build did not run that again.
- The program on Linux. The lock file names the server's part of the
  library; nobody has loaded that part.
- Many large pictures at once (the plan's `burst-trial.mjs`; its picture
  of 9.8 MB was not kept).
- The masterpod as the caller: the plan's step 3 was not built.

### Where the plan is silent

- `LICENSE` is a copy of `monitorsoftware/LICENSE`, byte for byte. The
  eight other repositories that carry a `LICENSE` all hold this same
  file.
- The README's `curl` line. The plan asks for one `curl` line with a
  picture and gives none. The build's line holds no dollar sign: it puts
  the JSON together with `printf` and `base64`, sends it with `curl`,
  and has one line of Node write the JPEG that comes back as
  `redrawn.jpg`, or print the answer when it holds no picture.
- The README's part "What is in it", a table of the files. The plan's
  list of the README's parts does not name it.
- The README says how the mark `SHA256` of the walk's step 9 is found:
  `shasum -a 256 scripts/add-peer-on-a-database-server.sh`, in a clone.
  At this build the number was
  `13a8cfdee1a6e657196e8b45efe2c967e824862c9317bed45486134b54b380ba`. It
  changes with every change of that script.
- The README's "After a pull" says what is right at the line's end:
  `active` and the line of the start. The plan gives the line without
  it. It is what the install script prints by the walk's step 11.
- `package-lock.json` was made by one `npm install`, with no
  `node_modules` in the folder before. Every one of its 32 entries has
  the version and the check sum that the lock file of
  `masterpodsoftware/scripts/small-selfies` has, and that folder's
  library is the one the plan's trials ran with.
- The three scripts are not executable (mode 644), as the plan's tool
  wrote them. Every line of the walk starts them with `sh`.
- Section 6 names limits that the plan's own text does not list: the
  findings of the planning chat's second reader that were left as they
  are, taken from that chat's work note
  (`forclaude/notes/project-image-scanner-plan.md`).
