// redrawsoftware: draws a picture again as a fresh JPEG.
//
//   POST /redraw   body { contentType, image }   image is base64
//   200 { contentType: "image/jpeg", image }
//   422 { error: "not a picture" }      the picture's own process said so
//   503 { error: "busy" }               as many pictures are inside as may be
//   500 { error: "failed" }             the picture's process took too long, did not start, or ended in a way of its own
//   400 { error: "bad request" }    404 { error: "not found" }    413 { error: "too large" }
//   GET /health    200 { status: "ok" }
//
// It keeps nothing, calls nothing and knows nothing of who sent a picture.
// Every picture is drawn in a process of its own (src/redraw-one.js).
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { settings } from './settings.js';

const ONE = fileURLToPath(new URL('./redraw-one.js', import.meta.url));
const CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// Base64 of the largest picture, the JSON around it and some room.
const MAX_BODY_BYTES = Math.ceil(settings.maxImageBytes / 3) * 4 + 1024;
// The most a fresh JPEG can weigh that we hand back: raw pixels, three bytes
// each, and the tables that every JPEG carries.
const MAX_OUT_BYTES = settings.maxSide * settings.maxSide * 3 + 2048;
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

/** Reads a request's body as bytes; null when it is longer than the limit. */
async function readBody(req) {
  const pieces = [];
  let size = 0;
  for await (const piece of req) {
    size += piece.length;
    if (size > MAX_BODY_BYTES) return null;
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
 * Runs one picture in a process of its own. Resolves { jpeg, size }, or
 * { why } when the process itself said that the bytes are no picture it
 * takes (exit code 3), or { gone } when the caller went away and the
 * process was ended for that, or { failed } for everything else: a process
 * that ran too long, wrote too much, did not start or ended in a way of its
 * own. Only { why } is the picture's fault for certain, so only that one is
 * answered 422.
 *
 * job, when given, gets a function kill() that ends the process.
 */
function redrawOne(contentType, bytes, job) {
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
      child = spawn(process.execPath, [ONE, contentType, String(settings.maxSide), String(settings.jpegQuality)], {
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
    }, settings.redrawMs);
    if (!child.stdin || !child.stdout || !child.stderr) return;
    if (job) {
      job.kill = () => {
        child.kill('SIGKILL');
        finish({ gone: true });
      };
    }
    child.stdout.on('data', (piece) => {
      outBytes += piece.length;
      if (outBytes > MAX_OUT_BYTES) {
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
      const line = err.split('\n')[0].replace(/[^\x20-\x7e]/g, '?').slice(0, 60);
      if (code === 0 && outBytes > 0 && line.startsWith('ok ')) finish({ jpeg: Buffer.concat(out), size: line.slice(3) });
      else if (code === 3) finish({ why: line || 'not a picture' });
      else finish({ failed: `ended with ${signal ?? code}` });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(bytes);
  });
}

/** Takes the next waiting picture when a place is free. */
function pump() {
  while (running < settings.workers && queue.length > 0) {
    const job = queue.shift();
    running += 1;
    redrawOne(job.contentType, job.bytes, job).then((result) => {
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
    if (req.method !== 'POST' || req.url !== '/redraw') return send(res, 404, { error: 'not found' });

    // A place is taken before the body is read, so that the program never
    // holds more bodies than pictures may be inside.
    if (inside >= settings.workers + settings.waiting) {
      console.log(`redraw busy: ${running} at work, ${queue.length} waiting`);
      return sendAndClose(req, res, 503, { error: 'busy' });
    }
    inside += 1;
    const job = { contentType: null, bytes: null, resolve: null, kill: null, gone: false };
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

    const raw = await readBody(req);
    if (raw === null) return sendAndClose(req, res, 413, { error: 'too large' });
    let body;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      body = null;
    }
    const contentType = body !== null && typeof body === 'object' ? body.contentType : undefined;
    const bytes = CONTENT_TYPES.includes(contentType) ? decodeBase64(body.image, settings.maxImageBytes) : null;
    if (bytes === null) return send(res, 400, { error: 'bad request' });

    const result = await new Promise((resolve) => {
      if (job.gone) {
        resolve({ gone: true });
        return;
      }
      job.contentType = contentType;
      job.bytes = bytes;
      job.resolve = resolve;
      queue.push(job);
      pump();
    });
    const ms = Date.now() - started;
    if (result.gone) {
      console.log(`redraw dropped: ${contentType} ${bytes.length} bytes, the caller went away, after ${ms} ms`);
      return undefined;
    }
    if (result.jpeg) {
      console.log(`redraw ok: ${contentType} ${bytes.length} bytes to image/jpeg ${result.jpeg.length} bytes ${result.size} in ${ms} ms`);
      return send(res, 200, { contentType: 'image/jpeg', image: result.jpeg.toString('base64') });
    }
    if (result.why) {
      console.log(`redraw refused: ${contentType} ${bytes.length} bytes, ${result.why}, in ${ms} ms`);
      return send(res, 422, { error: 'not a picture' });
    }
    console.log(`redraw failed: ${contentType} ${bytes.length} bytes, the picture's process ${result.failed}, in ${ms} ms`);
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

// Before it listens the program draws the white dot. When no JPEG comes
// back, a picture's process cannot draw at all (its library is not there,
// for instance), and the program ends here instead of failing every picture.
const first = await redrawOne('image/png', DOT, null);
if (!first.jpeg) {
  console.log(`redrawsoftware cannot draw: the picture's process ${first.failed ?? `said "${first.why}"`}`);
  process.exit(1);
}

server.listen(settings.port, settings.host, () => {
  console.log(`redrawsoftware listening on ${settings.host}:${settings.port}; JPEG quality ${settings.jpegQuality}; at most ${settings.maxSide} pixels a side and ${settings.maxImageBytes} bytes; ${settings.workers} at work, ${settings.waiting} waiting, ${settings.redrawMs} ms each`);
});
