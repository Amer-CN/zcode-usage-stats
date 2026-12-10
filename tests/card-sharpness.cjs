const zlib = require('node:zlib');

function decodePng(buffer) {
  let pos = 8, width = 0, height = 0, colorType = 0, bitDepth = 0;
  const idat = [];
  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString('ascii', pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + length;
  }
  if (bitDepth !== 8) throw Error('unsupported PNG bit depth ' + bitDepth);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  if (!channels) throw Error('unsupported PNG color type ' + colorType);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const data = Buffer.alloc(height * stride);
  let rawPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rawPos++];
    const row = raw.subarray(rawPos, rawPos + stride);
    rawPos += stride;
    const offset = y * stride, previous = y ? offset - stride : 0;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[offset + x - channels] : 0;
      const b = y ? data[previous + x] : 0;
      const c = y && x >= channels ? data[previous + x - channels] : 0;
      let value = row[x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += Math.floor((a + b) / 2);
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw Error('unsupported PNG filter ' + filter);
      data[offset + x] = value & 255;
    }
  }
  return { width, height, channels, data };
}

function laplacianStd(png) {
  const { width, height, channels, data } = png;
  const gray = new Float64Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += channels) {
    const red = data[p], green = channels === 1 ? red : data[p + 1], blue = channels === 1 ? red : data[p + 2];
    gray[i] = red * .299 + green * .587 + blue * .114;
  }
  let sum = 0, sum2 = 0, count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const value = 8 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width]
        - gray[i - width - 1] - gray[i - width + 1] - gray[i + width - 1] - gray[i + width + 1];
      sum += value;
      sum2 += value * value;
      count++;
    }
  }
  const mean = sum / count;
  return Math.sqrt(Math.max(0, sum2 / count - mean * mean));
}

module.exports = { decodePng, laplacianStd };
