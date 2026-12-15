// The settings, read once at the start. A wrong one stops the start.
import net from 'node:net';

function integer(name, fallback, min, max) {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  if (!/^[1-9][0-9]*$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, got "${value}"`);
  }
  return Number(value);
}

/** An IPv4 address to listen on. Never 0.0.0.0, which is every address of the machine. */
function address(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  if (!net.isIPv4(value) || value === '0.0.0.0') throw new Error(`${name} must be one IPv4 address of this machine, got "${value}"`);
  return value;
}

export const settings = Object.freeze({
  // Where the program listens: on the server its private address.
  host: address('LISTEN_HOST', '127.0.0.1'),
  port: integer('PORT', 8443, 1, 65535),
  // The largest picture it takes, in bytes and in pixels a side.
  maxImageBytes: integer('MAX_IMAGE_BYTES', 10_485_760, 1, 104_857_600),
  maxSide: integer('MAX_SIDE', 4096, 1, 16_383),
  // The quality of the JPEG it writes.
  jpegQuality: integer('JPEG_QUALITY', 85, 1, 100),
  // How many pictures are drawn at the same moment, how many more may wait,
  // and how long one picture's process may run, in milliseconds.
  workers: integer('WORKERS', 2, 1, 64),
  waiting: integer('WAITING', 8, 1, 1000),
  redrawMs: integer('REDRAW_MS', 3000, 100, 60_000),
  // A photo's file, from which the kept pictures of the photo are drawn
  // (POST /redraw-sizes): the largest file it takes, in bytes, in pixels a
  // side and in pixels in all, and how long the process of one file may
  // run, in milliseconds.
  maxPhotoBytes: integer('MAX_PHOTO_BYTES', 20_971_520, 1, 104_857_600),
  maxPhotoSide: integer('MAX_PHOTO_SIDE', 16_383, 1, 16_383),
  maxPhotoPixels: integer('MAX_PHOTO_PIXELS', 67_108_864, 1, 268_402_689),
  photoMs: integer('PHOTO_MS', 15_000, 100, 60_000),
});
