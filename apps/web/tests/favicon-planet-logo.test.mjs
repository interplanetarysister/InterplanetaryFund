// Favicon / manifest icons must be just the IFund planet logo.
//
// Canonical source: public/icon-512.png — the bright cyan-blue ringed
// planet with the thick purple ring on dark navy. No text, no wordmark,
// no extra framing. Every browser favicon is pinned to that artwork:
//
//   - favicon-16/32/48.png match an area-average downscale of icon-512.png
//     (the old files were a different tight crop of the planet with the
//     ring cut off at the frame edges, and the 16px file carried stray
//     red/green artifact pixels).
//   - favicon.ico holds exactly the 16/32/48 entries, PNG-compressed,
//     byte-identical to the three disk PNGs (the old .ico disagreed with
//     the disk PNGs: its 16px entry differed by mean 42.2, its 32px entry
//     by mean 17.2, so browsers could show a different icon than the PNG
//     links depending on which asset they picked).
//   - icon-192.png, apple-touch-icon.png and icon-maskable-512.png are
//     pinned loosely to the same artwork (the maskable icon is
//     intentionally zoomed for its safe zone, so it is pinned by its
//     centre/corner colours, not by pixels).
//
// Regenerate with: python3 apps/web/scripts/regenerate-favicons.py
// Pure Node built-ins only: a minimal PNG decoder (8-bit, non-interlaced,
// colour types 2/6) plus an area-average downsampler, so no image
// dependency is needed to run this test.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { inflateSync } from "node:zlib";

const webRoot = new URL("../", import.meta.url);
const publicDir = new URL("public/", webRoot);
const readPublic = (name) => readFile(new URL(name, publicDir));

// --- Minimal PNG decode (8-bit, non-interlaced, RGB/RGBA) -----------------
function decodePng(buffer) {
  assert.equal(buffer.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "not a PNG");
  let offset = 8;
  let width;
  let height;
  let bitDepth;
  let colorType;
  let interlace;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  assert.equal(bitDepth, 8, "expected 8-bit PNG");
  assert.ok(colorType === 2 || colorType === 6, `unsupported PNG colour type ${colorType}`);
  assert.equal(interlace, 0, "interlaced PNG not supported by this test");
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  assert.equal(raw.length, height * (stride + 1), "unexpected PNG pixel data length");
  const pixels = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? row[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let value = row[x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += Math.floor((a + b) / 2);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) {
        throw new Error(`unsupported PNG filter ${filter}`);
      }
      row[x] = value & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      const src = x * channels;
      const dst = (y * width + x) * 4;
      pixels[dst] = row[src];
      pixels[dst + 1] = row[src + 1];
      pixels[dst + 2] = row[src + 2];
      pixels[dst + 3] = channels === 4 ? row[src + 3] : 255;
    }
    prev = row;
  }
  return { width, height, pixels };
}

// Area-average downscale of a decoded image to n x n (source is square).
function downscale(image, n) {
  const out = Buffer.alloc(n * n * 4);
  const scale = image.width / n;
  for (let ty = 0; ty < n; ty += 1) {
    for (let tx = 0; tx < n; tx += 1) {
      const sums = [0, 0, 0, 0];
      let weight = 0;
      const x0 = tx * scale;
      const x1 = (tx + 1) * scale;
      const y0 = ty * scale;
      const y1 = (ty + 1) * scale;
      for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy += 1) {
        for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx += 1) {
          const overlap =
            (Math.min(x1, sx + 1) - Math.max(x0, sx)) *
            (Math.min(y1, sy + 1) - Math.max(y0, sy));
          if (overlap <= 0) continue;
          const src = (sy * image.width + sx) * 4;
          for (let c = 0; c < 4; c += 1) sums[c] += image.pixels[src + c] * overlap;
          weight += overlap;
        }
      }
      const dst = (ty * n + tx) * 4;
      for (let c = 0; c < 4; c += 1) out[dst + c] = Math.round(sums[c] / weight);
    }
  }
  return { width: n, height: n, pixels: out };
}

// Mean absolute per-channel difference plus the share of pixels whose
// worst channel differs by more than 25. A wordmark, a different crop or
// a different logo blows both numbers out; resampling noise does not.
function compare(actual, expected, meanLimit, worstShareLimit, label) {
  assert.equal(actual.width, expected.width, `${label}: width`);
  assert.equal(actual.height, expected.height, `${label}: height`);
  let total = 0;
  let worst = 0;
  const count = actual.width * actual.height;
  for (let i = 0; i < count * 4; i += 4) {
    let pixelWorst = 0;
    for (let c = 0; c < 4; c += 1) {
      const diff = Math.abs(actual.pixels[i + c] - expected.pixels[i + c]);
      total += diff;
      pixelWorst = Math.max(pixelWorst, diff);
    }
    if (pixelWorst > 25) worst += 1;
  }
  const mean = total / (count * 4);
  const worstShare = (worst / count) * 100;
  assert.ok(
    mean <= meanLimit,
    `${label}: mean pixel difference ${mean.toFixed(2)} exceeds ${meanLimit} — not the planet logo`,
  );
  assert.ok(
    worstShare <= worstShareLimit,
    `${label}: ${worstShare.toFixed(1)}% of pixels differ by >25 (limit ${worstShareLimit}%) — not the planet logo`,
  );
}

function pixel(image, x, y) {
  const i = (y * image.width + x) * 4;
  return [image.pixels[i], image.pixels[i + 1], image.pixels[i + 2]];
}

test("favicon PNGs are downscales of the planet logo (icon-512.png)", async () => {
  const source = decodePng(await readPublic("icon-512.png"));
  assert.deepEqual([source.width, source.height], [512, 512]);
  // The source itself: bright cyan planet centre on dark navy corners.
  const centre = pixel(source, 256, 256);
  assert.ok(centre[2] > 150 && centre[1] > 100 && centre[0] < 80, `icon-512.png centre is not the cyan planet: ${centre}`);
  for (const [x, y] of [[0, 0], [511, 0], [0, 511], [511, 511]]) {
    const corner = pixel(source, x, y);
    assert.ok(corner.every((v) => v < 110), `icon-512.png corner (${x},${y}) is not dark navy: ${corner}`);
  }
  for (const size of [16, 32, 48]) {
    const favicon = decodePng(await readPublic(`favicon-${size}.png`));
    assert.deepEqual([favicon.width, favicon.height], [size, size]);
    compare(favicon, downscale(source, size), 8, 2, `favicon-${size}.png`);
  }
});

test("favicon.ico holds the same planet PNGs as the disk favicons", async () => {
  const ico = await readPublic("favicon.ico");
  const [reserved, type, count] = [ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)];
  assert.equal(reserved, 0);
  assert.equal(type, 1, "favicon.ico is not an ICO file");
  assert.equal(count, 3, "favicon.ico must hold exactly the 16/32/48 entries");
  const sizes = [];
  for (let i = 0; i < count; i += 1) {
    const entry = ico.subarray(6 + i * 16, 6 + (i + 1) * 16);
    const width = entry[0] || 256;
    const height = entry[1] || 256;
    const bitCount = entry.readUInt16LE(6);
    const byteSize = entry.readUInt32LE(8);
    const offset = entry.readUInt32LE(12);
    sizes.push(width);
    assert.equal(width, height, `favicon.ico entry ${i} is not square`);
    assert.equal(bitCount, 32, `favicon.ico entry ${i} is not 32bpp`);
    const blob = ico.subarray(offset, offset + byteSize);
    assert.equal(blob.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `favicon.ico entry ${i} is not PNG-compressed`);
    const disk = await readPublic(`favicon-${width}.png`);
    assert.ok(blob.equals(disk), `favicon.ico ${width}px entry differs from favicon-${width}.png — the .ico and .png favicons have drifted`);
  }
  assert.deepEqual(sizes, [16, 32, 48]);
});

test("manifest and touch icons are the same planet artwork", async () => {
  const source = decodePng(await readPublic("icon-512.png"));
  const icon192 = decodePng(await readPublic("icon-192.png"));
  compare(icon192, downscale(source, 192), 8, 10, "icon-192.png");
  const touch = decodePng(await readPublic("apple-touch-icon.png"));
  compare(touch, downscale(source, 180), 10, 12, "apple-touch-icon.png");
  // Maskable is intentionally zoomed for its safe zone: pin it by colour —
  // cyan planet centre on dark navy corners, same as the source.
  const maskable = decodePng(await readPublic("icon-maskable-512.png"));
  assert.deepEqual([maskable.width, maskable.height], [512, 512]);
  const centre = pixel(maskable, 256, 256);
  assert.ok(centre[2] > 150 && centre[1] > 100 && centre[0] < 80, `icon-maskable-512.png centre is not the cyan planet: ${centre}`);
  const corner = pixel(maskable, 0, 0);
  assert.ok(corner.every((v) => v < 110), `icon-maskable-512.png corner is not dark navy: ${corner}`);

  const html = await readFile(new URL("index.html", webRoot), "utf8");
  assert.match(html, /rel="icon" type="image\/x-icon" href="\/favicon\.ico"/);
  assert.match(html, /rel="icon" type="image\/png" sizes="48x48" href="\/favicon-48\.png"/);
  assert.match(html, /rel="icon" type="image\/png" sizes="32x32" href="\/favicon-32\.png"/);
  assert.match(html, /rel="icon" type="image\/png" sizes="16x16" href="\/favicon-16\.png"/);
  assert.match(html, /rel="apple-touch-icon" sizes="180x180" href="\/apple-touch-icon\.png"/);
  assert.match(html, /rel="manifest" href="\/manifest\.json"/);
  const manifest = JSON.parse(await readPublic("manifest.json"));
  for (const sizes of ["192x192", "512x512"]) {
    assert.ok(
      manifest.icons.some((icon) => icon.sizes === sizes),
      `manifest.json is missing a ${sizes} icon`,
    );
  }
  assert.ok(
    manifest.icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "maskable"),
    "manifest.json is missing the maskable 512x512 icon",
  );
});
