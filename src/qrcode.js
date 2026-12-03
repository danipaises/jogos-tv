'use strict';

const { generateQRMatrix, computeFormatBits, rsComputeRemainder } = require('./qrcode-matrix.js');

function renderQRSVG(text, options = {}) {
  const quietZone = options.quietZone ?? 4;
  const darkColor = options.darkColor || '#161B2E';
  const lightColor = options.lightColor || '#FFFFFF';
  const { size, matrix } = generateQRMatrix(text);
  const total = size + quietZone * 2;

  const paths = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) {
        paths.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR Code">`,
    `<rect width="${total}" height="${total}" fill="${lightColor}"/>`,
    `<path d="${paths.join('')}" fill="${darkColor}"/>`,
    `</svg>`,
  ].join('');
}

function renderQRTerminal(text) {
  const { size, matrix } = generateQRMatrix(text);
  const border = 2;
  const total = size + border * 2;
  const isDark = (r, c) => {
    const mr = r - border;
    const mc = c - border;
    if (mr < 0 || mr >= size || mc < 0 || mc >= size) return false;
    return matrix[mr][mc] === 1;
  };

  // Usa blocos Unicode de meia altura para ficar compacto e legivel no Termux
  const lines = [];
  for (let r = 0; r < total; r += 2) {
    let line = '';
    for (let c = 0; c < total; c++) {
      const top = isDark(r, c);
      const bottom = r + 1 < total ? isDark(r + 1, c) : false;
      // Em terminais escuros, modulos "claros" ficam com bloco preenchido para contraste
      if (!top && !bottom) line += '█';
      else if (!top && bottom) line += '▀';
      else if (top && !bottom) line += '▄';
      else line += ' ';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

const zlib = require('zlib');

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  let crc = 0xffffffff;
  for (const buf of [typeBuf, data]) {
    for (let i = 0; i < buf.length; i++) {
      crc = PNG_CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
  }
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function parseHexRgb(hex, fallback) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return fallback;
  const val = parseInt(m[1], 16);
  return [(val >> 16) & 255, (val >> 8) & 255, val & 255];
}

/** Renderiza QR Code diretamente em PNG RGB sem dependencias externas (ideal para Roku TV). */
function renderQRPNG(text, options = {}) {
  const quietZone = options.quietZone ?? 4;
  const scale = Math.max(2, Math.min(20, Number(options.scale) || 8));
  const darkRgb = parseHexRgb(options.darkColor, [22, 27, 46]);
  const lightRgb = parseHexRgb(options.lightColor, [255, 255, 255]);
  const { size, matrix } = generateQRMatrix(text);
  const totalModules = size + quietZone * 2;
  const imgSize = totalModules * scale;

  const stride = 1 + imgSize * 3;
  const raw = Buffer.alloc(stride * imgSize);

  for (let py = 0; py < imgSize; py++) {
    const mr = Math.floor(py / scale) - quietZone;
    const rowOff = py * stride;
    raw[rowOff] = 0; // filter None
    for (let px = 0; px < imgSize; px++) {
      const mc = Math.floor(px / scale) - quietZone;
      const isDark = mr >= 0 && mr < size && mc >= 0 && mc < size && matrix[mr][mc] === 1;
      const rgb = isDark ? darkRgb : lightRgb;
      const idx = rowOff + 1 + px * 3;
      raw[idx] = rgb[0];
      raw[idx + 1] = rgb[1];
      raw[idx + 2] = rgb[2];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(imgSize, 0);
  ihdr.writeUInt32BE(imgSize, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

module.exports = {
  generateQRMatrix,
  renderQRSVG,
  renderQRPNG,
  renderQRTerminal,
  computeFormatBits,
  rsComputeRemainder,
};
