// One picture, one process. The parent starts this file anew for every
// picture, hands it the bytes on standard input and gets a fresh JPEG on
// standard output. It ends with its answer, so nothing a picture does to
// the decoder outlives that picture.
//
//   node src/redraw-one.js <contentType> <most pixels a side> <JPEG quality>
//
// Exit codes: 0 a JPEG is on standard output; 3 not a picture (one line on
// standard error says why, in our own words); anything else is a crash.
import sharp from 'sharp';

/** The one decoder each content type may use. Every other decoder of the library stays blocked. */
const LOADERS = {
  'image/jpeg': 'VipsForeignLoadJpegBuffer',
  'image/png': 'VipsForeignLoadPngBuffer',
  'image/webp': 'VipsForeignLoadWebpBuffer',
};

const [contentType, maxSideText, qualityText] = process.argv.slice(2);
const maxSide = Number(maxSideText);
const quality = Number(qualityText);

function refuse(why) {
  process.stderr.write(`${why}\n`);
  process.exit(3);
}

if (!Object.hasOwn(LOADERS, contentType) || !Number.isInteger(maxSide) || !Number.isInteger(quality)) refuse('bad arguments');

sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: [LOADERS[contentType]] });
sharp.cache(false);
sharp.concurrency(1);

const pieces = [];
for await (const piece of process.stdin) pieces.push(piece);
const input = Buffer.concat(pieces);

let out;
try {
  // failOn 'warning' is the library's own word for untrusted input: a file
  // that is damaged in any way is refused. pages 1 takes the first frame of
  // a moving picture. limitInputPixels stops a file whose header names a
  // huge picture before a pixel is decoded.
  const picture = sharp(input, { failOn: 'warning', limitInputPixels: maxSide * maxSide, pages: 1, animated: false, sequentialRead: true });
  const meta = await picture.metadata();
  if (!(meta.width >= 1 && meta.width <= maxSide && meta.height >= 1 && meta.height <= maxSide)) refuse('too large');
  // A picture of 16 bits a colour that carries a colour profile: the library
  // would work on it in the wider colours of Display P3 and write those
  // numbers into a JPEG that names no profile, so every colour would be a
  // little wrong. Told to work in sRGB, it writes sRGB.
  if (meta.space === 'rgb16') picture.pipelineColourspace('srgb');
  out = await picture
    .autoOrient()                          // turned upright by its own note, which is then gone
    .flatten({ background: '#ffffff' })    // a see-through picture on white
    .toColourspace('srgb')
    .jpeg({ quality, chromaSubsampling: '4:2:0', progressive: false, mozjpeg: false })
    .toBuffer({ resolveWithObject: true });
} catch {
  // The decoder's own words are not handed on: they can hold text from the file.
  refuse('could not be read');
}

// The size goes to the parent as the first line of standard error, the JPEG to standard output.
process.stderr.write(`${meta_line(out.info)}\n`);
process.stdout.write(out.data, () => process.exit(0));

function meta_line(info) {
  return `ok ${info.width}x${info.height}`;
}
