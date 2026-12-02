'use strict';

/**
 * Gerador offline de QR Code (ISO/IEC 18004, Modo Byte, Nivel M, Versoes 1 a 6).
 * Zero dependencias externas — funciona 100% offline no Termux.
 */

// Especificacao por versao para Nivel de Correcao M (ISO/IEC 18004 Tabela 9)
const VERSION_SPECS = [
  null,
  { version: 1, size: 21, totalCodewords: 26, dataCodewords: 16, ecPerBlock: 10, blocks: 1, align: [] },
  { version: 2, size: 25, totalCodewords: 44, dataCodewords: 28, ecPerBlock: 16, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, totalCodewords: 70, dataCodewords: 44, ecPerBlock: 26, blocks: 1, align: [6, 22] },
  { version: 4, size: 33, totalCodewords: 100, dataCodewords: 64, ecPerBlock: 18, blocks: 2, align: [6, 26] },
  { version: 5, size: 37, totalCodewords: 134, dataCodewords: 86, ecPerBlock: 24, blocks: 2, align: [6, 30] },
  { version: 6, size: 41, totalCodewords: 172, dataCodewords: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] },
];

// Tabelas GF(256) com polinomio primitivo x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGaloisTables() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function selectVersion(byteLength) {
  for (let v = 1; v < VERSION_SPECS.length; v++) {
    // 4 bits modo + 8 bits tamanho = 12 bits = 1.5 bytes -> max bytes = dataCodewords - 2
    if (byteLength <= VERSION_SPECS[v].dataCodewords - 2) {
      return VERSION_SPECS[v];
    }
  }
  throw new Error(`Texto muito longo para QR Code (max 106 bytes, recebido ${byteLength})`);
}

function encodeDataCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Modo Byte (0100) + comprimento em 8 bits (versoes 1..9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const maxBits = spec.dataCodewords * 8;
  // Terminador ate 4 zeros
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  // Alinha ao limite de byte
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bits[i + b];
    }
    codewords.push(byte);
  }

  // Bytes de preenchimento padrao 0xEC e 0x11
  let padToggle = true;
  while (codewords.length < spec.dataCodewords) {
    codewords.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }
  return codewords;
}

function buildInterleavedCodewords(dataCodewords, spec) {
  const blockDataLen = Math.floor(spec.dataCodewords / spec.blocks);
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let b = 0; b < spec.blocks; b++) {
    const block = dataCodewords.slice(offset, offset + blockDataLen);
    offset += blockDataLen;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, spec.ecPerBlock));
  }

  const out = [];
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      out.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      out.push(ecBlocks[b][i]);
    }
  }
  return out;
}

function computeFormatBits(maskPattern) {
  // ECC Level M = 00 (0), seguido por 3 bits da mascara
  const data = (0b00 << 3) | (maskPattern & 0b111);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function createBaseMatrix(spec) {
  const n = spec.size;
  const modules = Array.from({ length: n }, () => new Uint8Array(n));
  const isFunction = Array.from({ length: n }, () => new Uint8Array(n));

  const setFunc = (r, c, dark) => {
    if (r >= 0 && r < n && c >= 0 && c < n) {
      modules[r][c] = dark ? 1 : 0;
      isFunction[r][c] = 1;
    }
  };

  // Padroes de localizacao (finders) + separadores
  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onBorder || inCore));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Padroes de sincronismo (timing)
  for (let i = 8; i < n - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Padroes de alinhamento (versoes 2..6)
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (isFunction[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist === 0 || dist === 2);
        }
      }
    }
  }

  // Reserva areas de informacao de formato + modulo escuro fixo
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = n - 8; i < n; i++) {
    setFunc(8, i, false);
  }
  for (let i = n - 7; i < n; i++) {
    setFunc(i, 8, false);
  }
  // Modulo escuro obrigatorio em (4*version + 9, 8) = (n - 8, 8)
  setFunc(n - 8, 8, true);

  return { modules, isFunction };
}

function writeFormatInfo(modules, maskPattern) {
  const n = modules.length;
  const bits = computeFormatBits(maskPattern);
  const bitAt = (idx) => (bits >>> idx) & 1;

  // Copia 1: ao redor do finder superior-esquerdo (bit 14 -> bit 0)
  const copy1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = copy1[i];
    modules[r][c] = bitAt(14 - i);
  }

  // Copia 2: parte inferior-esquerda (bits 14..8) + superior-direita (bits 7..0)
  for (let i = 0; i < 7; i++) {
    modules[n - 1 - i][8] = bitAt(14 - i);
  }
  for (let i = 0; i < 8; i++) {
    modules[8][n - 8 + i] = bitAt(7 - i);
  }
}

function placeDataBits(modules, isFunction, codewords) {
  const n = modules.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let rightCol = n - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5; // pula coluna de timing
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        if (isFunction[r][c]) continue;
        let bit = 0;
        if (bitIndex < totalBits) {
          bit = (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1;
          bitIndex++;
        }
        modules[r][c] = bit;
      }
    }
    upward = !upward;
  }
}

function maskCondition(pattern, r, c) {
  switch (pattern) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function evaluatePenalty(modules) {
  const n = modules.length;
  let penalty = 0;

  // Regra 1: sequencias de 5+ modulos iguais na linha ou coluna
  const scoreRuns = (getter) => {
    for (let i = 0; i < n; i++) {
      let runColor = getter(i, 0);
      let runLen = 1;
      for (let j = 1; j < n; j++) {
        const color = getter(i, j);
        if (color === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = color;
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
  };
  scoreRuns((r, c) => modules[r][c]);
  scoreRuns((c, r) => modules[r][c]);

  // Regra 2: blocos 2x2 da mesma cor
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const color = modules[r][c];
      if (
        color === modules[r][c + 1] &&
        color === modules[r + 1][c] &&
        color === modules[r + 1][c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Regra 3: padrao parecido com finder (1011101 + 4 brancos)
  const checkFinderLike = (line) => {
    for (let i = 0; i <= n - 11; i++) {
      const a =
        line[i] === 1 && line[i + 1] === 0 && line[i + 2] === 1 &&
        line[i + 3] === 1 && line[i + 4] === 1 && line[i + 5] === 0 &&
        line[i + 6] === 1 && line[i + 7] === 0 && line[i + 8] === 0 &&
        line[i + 9] === 0 && line[i + 10] === 0;
      const b =
        line[i] === 0 && line[i + 1] === 0 && line[i + 2] === 0 &&
        line[i + 3] === 0 && line[i + 4] === 1 && line[i + 5] === 0 &&
        line[i + 6] === 1 && line[i + 7] === 1 && line[i + 8] === 1 &&
        line[i + 9] === 0 && line[i + 10] === 1;
      if (a || b) penalty += 40;
    }
  };
  for (let r = 0; r < n; r++) checkFinderLike(modules[r]);
  const colBuf = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    for (let r = 0; r < n; r++) colBuf[r] = modules[r][c];
    checkFinderLike(colBuf);
  }

  // Regra 4: proporcao de modulos escuros
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r][c]) dark++;
    }
  }
  const percent = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(percent - 50) / 5);
  penalty += k * 10;

  return penalty;
}

function generateQRMatrix(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  const spec = selectVersion(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, spec);
  const allCodewords = buildInterleavedCodewords(dataCodewords, spec);
  const { modules: baseModules, isFunction } = createBaseMatrix(spec);
  placeDataBits(baseModules, isFunction, allCodewords);

  const n = spec.size;
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestMatrix = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row) => Uint8Array.from(row));
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!isFunction[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatInfo(candidate, mask);
    const penalty = evaluatePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  return {
    version: spec.version,
    size: n,
    mask: bestMask,
    matrix: bestMatrix,
  };
}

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
