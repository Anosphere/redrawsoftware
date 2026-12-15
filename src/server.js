// redrawsoftware: draws a picture again as a fresh JPEG, and draws the
// kept pictures of a photo from the photo's file.
//
//   POST /redraw   body { contentType, image }   image is base64
//   200 { contentType: "image/jpeg", image }
//
//   POST /redraw-sizes?sides=320,720,4096   body: a photo's file as it is, as bytes; Content-Type names its kind
//   200 one fresh JPEG for each asked side, as bytes, in the format of a
//       form upload (multipart/form-data): a part for each picture, named
//       by its side, the smallest first
//
//   both:
//   422 { error: "not a picture" }      the picture's own process said so
//   503 { error: "busy" }               as many pictures are inside as may be
//   500 { error: "failed" }             the picture's process took too long, did not start, or ended in a way of its own;
//                                       or, for a photo's file, answered in a form of its own
//   400 { error: "bad request" }    404 { error: "not found" }    413 { error: "too large" }
//   GET /health    200 { status: "ok" }
//
// It keeps nothing, calls nothing and knows nothing of who sent a picture.
// Every picture, and every photo's file, is drawn in a process of its own
// (src/redraw-one.js, src/redraw-sizes-one.js).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { settings } from './settings.js';

const ONE = fileURLToPath(new URL('./redraw-one.js', import.meta.url));
const SIZES_ONE = fileURLToPath(new URL('./redraw-sizes-one.js', import.meta.url));
const CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// Base64 of the largest picture, the JSON around it and some room.
const MAX_BODY_BYTES = Math.ceil(settings.maxImageBytes / 3) * 4 + 1024;
// The most a fresh JPEG can weigh that we hand back: raw pixels, three bytes
// each, and the tables that every JPEG carries.
const MAX_OUT_BYTES = settings.maxSide * settings.maxSide * 3 + 2048;
// How many kept pictures one photo's file is drawn as at the most.
const SIDES_MAX = 3;
// The asked sides in the address of /redraw-sizes: whole numbers with commas between them.
const SIDES = /^[1-9][0-9]{0,4}(,[1-9][0-9]{0,4})*$/;
// A white dot, a PNG of one pixel, written here by hand. The program draws it
// before it listens.
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4//8/AAX+Av4zEpUUAAAAAElFTkSuQmCC', 'base64');

// The pictures that are inside: their body is being read, they wait, or they
// are being drawn. Of those, how many are being drawn, and which wait.
let inside = 0;
let running = 0;
const queue = [];

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

/**
 * An answer to a request whose body is not read to its end. The answer
 * closes the connection, so that what is still on its way cannot be taken
 * for a next request.
 */
function sendAndClose(req, res, status, body) {
  res.setHeader('connection', 'close');
  res.once('finish', () => req.destroy());
  send(res, status, body);
}

/** Reads a request's body as bytes; null when it is longer than `max` bytes. */
async function readBody(req, max) {
  const pieces = [];
  let size = 0;
  for await (const piece of req) {
    size += piece.length;
    if (size > max) return null;
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

/** Base64 (standard alphabet, padding optional) to 1..max bytes, else null. */
function decodeBase64(text, max) {
  if (typeof text !== 'string' || text.length === 0 || text.length > Math.ceil(max / 3) * 4) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const bytes = Buffer.from(text, 'base64');
  return bytes.length >= 1 && bytes.length <= max ? bytes : null;
}

/**
 * Runs one picture, or one photo's file, in a process of its own: the
 * file `file` of this folder with the arguments `args`, the bytes on its
 * standard input. The process may run for `ms` milliseconds and write
 * `maxOutBytes` bytes. Resolves { out, line }, what the process wrote to
 * standard output and the first line that it wrote to standard error,
 * which begins "ok "; or { why } when the process itself said that the
 * bytes are no picture it takes (exit code 3), or { gone } when the caller
 * went away and the process was ended for that, or { failed } for
 * everything else: a process that ran too long, wrote too much, did not
 * start or ended in a way of its own. Only { why } is the picture's fault
 * for certain, so only that one is answered 422.
 *
 * job, when given, gets a function kill() that ends the process.
 */
function runOne(file, args, bytes, job, ms, maxOutBytes) {
  return new Promise((resolve) => {
    const out = [];
    let outBytes = 0;
    let err = '';
    let done = false;
    let timer;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child;
    try {
      child = spawn(process.execPath, [file, ...args], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { PATH: process.env.PATH ?? '' },
      });
    } catch {
      // The system gave no process, for want of memory for instance.
      finish({ failed: 'did not start' });
      return;
    }
    // A process that the system refuses in another way says so here, and
    // then has none of its three pipes.
    child.on('error', () => finish({ failed: 'did not start' }));
    timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish({ failed: 'took too long' });
    }, ms);
    if (!child.stdin || !child.stdout || !child.stderr) return;
    if (job) {
      job.kill = () => {
        child.kill('SIGKILL');
        finish({ gone: true });
      };
    }
    child.stdout.on('data', (piece) => {
      outBytes += piece.length;
      if (outBytes > maxOutBytes) {
        child.kill('SIGKILL');
        finish({ failed: 'wrote too much' });
        return;
      }
      out.push(piece);
    });
    child.stderr.on('data', (piece) => {
      if (err.length < 200) err += piece.toString('latin1');
    });
    child.on('close', (code, signal) => {
      const line = err.split('\n')[0].replace(/[^\x20-\x7e]/g, '?');
      if (code === 0 && outBytes > 0 && line.startsWith('ok ')) finish({ out: Buffer.concat(out), line });
      else if (code === 3) finish({ why: line.slice(0, 60) || 'not a picture' });
      else finish({ failed: `ended with ${signal ?? code}` });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(bytes);
  });
}

/**
 * Draws one picture again (src/redraw-one.js). Resolves { jpeg, size },
 * the fresh JPEG and its width and height as "WxH", or what runOne
 * resolves for a picture that was not drawn.
 */
async function redrawOne(contentType, bytes, job) {
  const result = await runOne(ONE, [contentType, String(settings.maxSide), String(settings.jpegQuality)], bytes, job, settings.redrawMs, MAX_OUT_BYTES);
  return result.out ? { jpeg: result.out, size: result.line.slice(3, 60) } : result;
}

/**
 * Draws the kept pictures of one photo's file (src/redraw-sizes-one.js):
 * one fresh JPEG for each of `sides`. Resolves { jpegs, sizes }, the JPEGs
 * in the order of the sides and their widths and heights as "WxH", or what
 * runOne resolves for a file that was not drawn. The process names each
 * picture's size and length in its first line and writes the JPEGs one
 * after the other: a line that does not name one picture for each side,
 * or whose lengths are not what was written, is a failed run.
 */
async function redrawSizes(contentType, sides, bytes, job) {
  const mostOut = sides.reduce((sum, side) => sum + side * side * 3 + 2048, 0);
  const args = [contentType, sides.join(','), String(settings.maxPhotoSide), String(settings.maxPhotoPixels), String(settings.jpegQuality)];
  const result = await runOne(SIZES_ONE, args, bytes, job, settings.photoMs, mostOut);
  if (!result.out) return result;
  const named = result.line.slice(3).split(' ').map((one) => /^([1-9][0-9]*x[1-9][0-9]*):([1-9][0-9]*)$/.exec(one));
  if (named.length !== sides.length || named.includes(null)) return { failed: 'answered in a form of its own' };
  const lengths = named.map((one) => Number(one[2]));
  if (lengths.reduce((sum, length) => sum + length, 0) !== result.out.length) return { failed: 'answered in a form of its own' };
  const jpegs = [];
  let at = 0;
  for (const length of lengths) {
    jpegs.push(result.out.subarray(at, at + length));
    at += length;
  }
  return { jpegs, sizes: named.map((one) => one[1]) };
}

/**
 * Answers the kept pictures of one photo in the format of a form upload
 * (multipart/form-data): a part for each picture, named by its asked
 * side, in the order of the sides, each a JPEG as bytes.
 */
function sendPictures(res, sides, jpegs) {
  const boundary = `redraw-${randomBytes(16).toString('hex')}`;
  const pieces = [];
  sides.forEach((side, index) => {
    pieces.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${side}"; filename="${side}.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`, 'latin1'));
    pieces.push(jpegs[index]);
    pieces.push(Buffer.from('\r\n', 'latin1'));
  });
  pieces.push(Buffer.from(`--${boundary}--\r\n`, 'latin1'));
  const body = Buffer.concat(pieces);
  res.writeHead(200, { 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': body.length });
  res.end(body);
}

/**
 * The asked sides out of the address of /redraw-sizes: 1 to SIDES_MAX
 * whole numbers of 1 to MAX_SIDE, each larger than the one before; null
 * for anything else.
 */
function sidesOf(text) {
  if (typeof text !== 'string' || !SIDES.test(text)) return null;
  const sides = text.split(',').map(Number);
  if (sides.length > SIDES_MAX || sides[sides.length - 1] > settings.maxSide) return null;
  return sides.every((side, index) => index === 0 || side > sides[index - 1]) ? sides : null;
}

/** Takes the next waiting picture when a place is free. */
function pump() {
  while (running < settings.workers && queue.length > 0) {
    const job = queue.shift();
    running += 1;
    (job.sides === null ? redrawOne(job.contentType, job.bytes, job) : redrawSizes(job.contentType, job.sides, job.bytes, job)).then((result) => {
      running -= 1;
      job.resolve(result);
      pump();
    });
  }
}

const server = http.createServer({ connectionsCheckingInterval: 1_000 }, async (req, res) => {
  const started = Date.now();
  try {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { status: 'ok' });
    // The kept pictures of a photo's file are asked for with the sides in the address.
    const forSizes = req.url === '/redraw-sizes' || req.url.startsWith('/redraw-sizes?');
    if (req.method !== 'POST' || (req.url !== '/redraw' && !forSizes)) return send(res, 404, { error: 'not found' });

    // A place is taken before the body is read, so that the program never
    // holds more bodies than pictures may be inside.
    if (inside >= settings.workers + settings.waiting) {
      // `inside` counts every picture and file that has a place, also one whose body is still arriving and that is neither at work nor waiting yet.
      console.log(`redraw busy: ${running} at work, ${queue.length} waiting, ${inside} inside`);
      return sendAndClose(req, res, 503, { error: 'busy' });
    }
    inside += 1;
    const job = { contentType: null, bytes: null, sides: null, resolve: null, kill: null, gone: false };
    // 'close' comes when the answer is written, and also when the caller
    // went away before that. Then a waiting picture leaves the queue
    // undrawn, and one at work is ended.
    res.once('close', () => {
      inside -= 1;
      if (res.writableEnded) return;
      job.gone = true;
      const place = queue.indexOf(job);
      if (place !== -1) {
        queue.splice(place, 1);
        job.resolve({ gone: true });
      } else if (job.kill) {
        job.kill();
      }
    });

    let contentType;
    let bytes;
    let sides = null;
    if (forSizes) {
      // The body is the file's own bytes. The asked sides stand in the
      // address, and the Content-Type header names the file's kind.
      bytes = await readBody(req, settings.maxPhotoBytes);
      if (bytes === null) return sendAndClose(req, res, 413, { error: 'too large' });
      sides = sidesOf(new URLSearchParams(req.url.slice('/redraw-sizes?'.length)).get('sides'));
      contentType = req.headers['content-type'];
      if (sides === null || !CONTENT_TYPES.includes(contentType) || bytes.length === 0) return send(res, 400, { error: 'bad request' });
    } else {
      const raw = await readBody(req, MAX_BODY_BYTES);
      if (raw === null) return sendAndClose(req, res, 413, { error: 'too large' });
      let body;
      try {
        body = JSON.parse(raw.toString('utf8'));
      } catch {
        body = null;
      }
      contentType = body !== null && typeof body === 'object' ? body.contentType : undefined;
      bytes = CONTENT_TYPES.includes(contentType) ? decodeBase64(body.image, settings.maxImageBytes) : null;
      if (bytes === null) return send(res, 400, { error: 'bad request' });
    }

    const result = await new Promise((resolve) => {
      if (job.gone) {
        resolve({ gone: true });
        return;
      }
      job.contentType = contentType;
      job.bytes = bytes;
      job.sides = sides;
      job.resolve = resolve;
      queue.push(job);
      pump();
    });
    const ms = Date.now() - started;
    // The log's line for a photo's file that waited for a process or had one begins "redraw sizes". A request that is told busy, or that is answered 400 or 413, is no such file yet: the first leaves the line "redraw busy", the two others leave none.
    const what = sides === null ? 'redraw' : 'redraw sizes';
    if (result.gone) {
      console.log(`${what} dropped: ${contentType} ${bytes.length} bytes, the caller went away, after ${ms} ms`);
      return undefined;
    }
    if (result.jpeg) {
      console.log(`redraw ok: ${contentType} ${bytes.length} bytes to image/jpeg ${result.jpeg.length} bytes ${result.size} in ${ms} ms`);
      return send(res, 200, { contentType: 'image/jpeg', image: result.jpeg.toString('base64') });
    }
    if (result.jpegs) {
      console.log(`redraw sizes ok: ${contentType} ${bytes.length} bytes to ${result.jpegs.map((jpeg, index) => `${result.sizes[index]} ${jpeg.length} bytes`).join(', ')} in ${ms} ms`);
      return sendPictures(res, sides, result.jpegs);
    }
    if (result.why) {
      console.log(`${what} refused: ${contentType} ${bytes.length} bytes, ${result.why}, in ${ms} ms`);
      return send(res, 422, { error: 'not a picture' });
    }
    console.log(`${what} failed: ${contentType} ${bytes.length} bytes, the picture's process ${result.failed}, in ${ms} ms`);
    return send(res, 500, { error: 'failed' });
  } catch (err) {
    console.log(`redraw failed: ${err.message}`);
    if (!res.headersSent) send(res, 500, { error: 'failed' });
    return undefined;
  }
});

// A caller that sends its request too slowly is cut off. Node looks at these
// two limits only as often as connectionsCheckingInterval says, which is set
// to a second above.
server.requestTimeout = 10_000;
server.headersTimeout = 5_000;

// Before it listens the program draws the white dot, once as a picture and
// once as a photo's file. When no JPEG comes back, a picture's process
// cannot draw at all (its library is not there, for instance), and the
// program ends here instead of failing every picture.
const first = await redrawOne('image/png', DOT, null);
if (!first.jpeg) {
  console.log(`redrawsoftware cannot draw: the picture's process ${first.failed ?? `said "${first.why}"`}`);
  process.exit(1);
}
const second = await redrawSizes('image/png', [1], DOT, null);
if (!second.jpegs) {
  console.log(`redrawsoftware cannot draw a photo's file: the picture's process ${second.failed ?? `said "${second.why}"`}`);
  process.exit(1);
}

server.listen(settings.port, settings.host, () => {
  console.log(`redrawsoftware listening on ${settings.host}:${settings.port}; JPEG quality ${settings.jpegQuality}; at most ${settings.maxSide} pixels a side and ${settings.maxImageBytes} bytes; ${settings.workers} at work, ${settings.waiting} waiting, ${settings.redrawMs} ms each; a photo's file at most ${settings.maxPhotoBytes} bytes, ${settings.maxPhotoSide} pixels a side and ${settings.maxPhotoPixels} pixels, ${settings.photoMs} ms each`);
});
