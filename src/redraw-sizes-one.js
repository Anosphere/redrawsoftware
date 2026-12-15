// One photo's file, one process. The parent starts this file anew for every
// photo, hands it the file's bytes on standard input and gets the kept
// pictures on standard output: one fresh JPEG for each asked side, one
// after the other, the smallest first. It ends with its answer, so nothing
// a file does to the decoder outlives that file.
//
//   node src/redraw-sizes-one.js <contentType> <sides> <most pixels a side> <most pixels> <JPEG quality>
//
// <sides> is the asked sides with commas between them, each larger than the
// one before, such as 320,720,4096. Each picture has its longer side at its
// number or less and is never made larger than the file's picture.
//
// Exit codes: 0 the JPEGs are on standard output; 3 not a picture (one line
// on standard error says why, in our own words); anything else is a crash.
import sharp from 'sharp';

/** The one decoder each content type may use. Every other decoder of the library stays blocked. */
const LOADERS = {
  'image/jpeg': 'VipsForeignLoadJpegBuffer',
  'image/png': 'VipsForeignLoadPngBuffer',
  'image/webp': 'VipsForeignLoadWebpBuffer',
};

const [contentType, sidesText, maxSideText, maxPixelsText, qualityText] = process.argv.slice(2);
const sides = /^[1-9][0-9]*(,[1-9][0-9]*)*$/.test(sidesText ?? '') ? sidesText.split(',').map(Number) : [];
const maxSide = Number(maxSideText);
const maxPixels = Number(maxPixelsText);
const quality = Number(qualityText);

function refuse(why) {
  process.stderr.write(`${why}\n`);
  process.exit(3);
}

if (
  !Object.hasOwn(LOADERS, contentType) ||
  sides.length === 0 ||
  !sides.every((side, index) => Number.isSafeInteger(side) && (index === 0 || side > sides[index - 1])) ||
  !Number.isInteger(maxSide) ||
  !Number.isInteger(maxPixels) ||
  !Number.isInteger(quality)
) {
  refuse('bad arguments');
}

sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: [LOADERS[contentType]] });
sharp.cache(false);
sharp.concurrency(1);

const pieces = [];
for await (const piece of process.stdin) pieces.push(piece);
const input = Buffer.concat(pieces);

const largest = sides[sides.length - 1];
const fits = (side) => ({ width: side, height: side, fit: 'inside', withoutEnlargement: true });
const pictures = [];
try {
  // failOn 'error': a file that is cut off, or that cannot be turned into a
  // picture, is refused. A file at which the decoder only warns is drawn:
  // some cameras write files with a small mistake in them, and a camera's
  // own file comes here as it is. The decoder also only warns at picture
  // data that is damaged in the middle of a JPEG or of a WebP: such a file
  // is drawn too, with the damage in its pictures. (src/redraw-one.js,
  // for every other picture, refuses at any warning.) pages 1 takes the
  // first frame of a moving picture. limitInputPixels stops a file whose
  // header names a huge picture before a pixel is decoded: the library
  // then fails when it reads the header, so a file with more pixels than
  // may be ends as "could not be read" below, and the comparison with the
  // most pixels in the next lines is a second guard. A file with more
  // pixels on a side than may be ends as "too large".
  const photo = sharp(input, { failOn: 'error', limitInputPixels: maxPixels, pages: 1, animated: false, sequentialRead: true });
  const meta = await photo.metadata();
  if (!(meta.width >= 1 && meta.width <= maxSide && meta.height >= 1 && meta.height <= maxSide && meta.width * meta.height <= maxPixels)) refuse('too large');
  // As in src/redraw-one.js: a picture of 16 bits a colour that carries a
  // colour profile is worked on in sRGB, so that sRGB is what is written.
  if (meta.space === 'rgb16') photo.pipelineColourspace('srgb');
  // The file is decoded once, into the pixels of the largest asked picture:
  // turned upright by its own note, a see-through picture on white, in
  // sRGB. Nothing else of the file is in those pixels.
  const whole = await photo
    .autoOrient()
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .resize(fits(largest))
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = whole.info;
  // Each asked picture is written from those pixels: the largest as they
  // are, a smaller one made smaller first.
  for (const side of sides) {
    const one = sharp(whole.data, { raw: { width, height, channels } });
    if (side < largest) one.resize(fits(side));
    pictures.push(await one.jpeg({ quality, chromaSubsampling: '4:2:0', progressive: false, mozjpeg: false }).toBuffer({ resolveWithObject: true }));
  }
} catch {
  // The decoder's own words are not handed on: they can hold text from the file.
  refuse('could not be read');
}

// The sizes and the lengths go to the parent as the first line of standard
// error, one picture after the other with a space between them, such as
// "ok 320x240:30951 720x540:140329 4032x3024:842174". The JPEGs go to
// standard output in that order, with nothing between them.
process.stderr.write(`ok ${pictures.map((one) => `${one.info.width}x${one.info.height}:${one.data.length}`).join(' ')}\n`);
process.stdout.write(Buffer.concat(pictures.map((one) => one.data)), () => process.exit(0));
