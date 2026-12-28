/**
 * Pure offline ISO/IEC 18004 QR Code generator (Byte mode, EC Level L, Versions 1-14).
 * Supports both short LAN URLs (V1-V4) and compact serverless WebRTC P2P invite codes (V5-V14)
 * with zero external requests or dependencies.
 */

interface QrBlockGroup {
  count: number;
  dataCodewords: number;
}

interface QrVersionSpec {
  version: number;
  size: number;
  ecPerBlock: number;
  groups: QrBlockGroup[];
  alignCenters: number[];
}

// ISO/IEC 18004 Table 9 — EC Level L for Versions 1..14 (holds up to 458 bytes)
const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, size: 21, ecPerBlock: 7, groups: [{ count: 1, dataCodewords: 19 }], alignCenters: [] },
  { version: 2, size: 25, ecPerBlock: 10, groups: [{ count: 1, dataCodewords: 34 }], alignCenters: [6, 18] },
  { version: 3, size: 29, ecPerBlock: 15, groups: [{ count: 1, dataCodewords: 55 }], alignCenters: [6, 22] },
  { version: 4, size: 33, ecPerBlock: 20, groups: [{ count: 1, dataCodewords: 80 }], alignCenters: [6, 26] },
  { version: 5, size: 37, ecPerBlock: 26, groups: [{ count: 1, dataCodewords: 108 }], alignCenters: [6, 30] },
  { version: 6, size: 41, ecPerBlock: 18, groups: [{ count: 2, dataCodewords: 68 }], alignCenters: [6, 34] },
  { version: 7, size: 45, ecPerBlock: 20, groups: [{ count: 2, dataCodewords: 78 }], alignCenters: [6, 22, 38] },
  { version: 8, size: 49, ecPerBlock: 24, groups: [{ count: 2, dataCodewords: 97 }], alignCenters: [6, 24, 42] },
  { version: 9, size: 53, ecPerBlock: 30, groups: [{ count: 2, dataCodewords: 116 }], alignCenters: [6, 26, 46] },
  {
    version: 10,
    size: 57,
    ecPerBlock: 18,
    groups: [
      { count: 2, dataCodewords: 68 },
      { count: 2, dataCodewords: 69 },
    ],
    alignCenters: [6, 28, 50],
  },
  { version: 11, size: 61, ecPerBlock: 20, groups: [{ count: 4, dataCodewords: 81 }], alignCenters: [6, 30, 54] },
  {
    version: 12,
    size: 65,
    ecPerBlock: 24,
    groups: [
      { count: 2, dataCodewords: 92 },
      { count: 2, dataCodewords: 93 },
    ],
    alignCenters: [6, 32, 58],
  },
  { version: 13, size: 69, ecPerBlock: 26, groups: [{ count: 4, dataCodewords: 107 }], alignCenters: [6, 34, 62] },
  {
    version: 14,
    size: 73,
    ecPerBlock: 30,
    groups: [
      { count: 3, dataCodewords: 115 },
      { count: 1, dataCodewords: 116 },
    ],
    alignCenters: [6, 26, 46, 66],
  },
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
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
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Array<number>(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < ecCount; i++) {
      rem[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return rem;
}

function computeFormatBits(ecBits: number, mask: number): number {
  const data = (ecBits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

function totalDataCodewords(spec: QrVersionSpec): number {
  return spec.groups.reduce((sum, g) => sum + g.count * g.dataCodewords, 0);
}

function byteCapacity(spec: QrVersionSpec): number {
  return totalDataCodewords(spec) - (spec.version >= 10 ? 3 : 2);
}

export const MAX_QR_BYTES = byteCapacity(VERSION_SPECS[VERSION_SPECS.length - 1]);

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  const spec = VERSION_SPECS.find(v => bytes.length <= byteCapacity(v));
  if (!spec) {
    throw new Error(`QR payload too long (${bytes.length} bytes)`);
  }

  const totalData = totalDataCodewords(spec);
  const countBits = spec.version >= 10 ? 16 : 8;

  // Encode Byte mode stream: 0100 + count + bytes + terminator + padding
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(bytes.length, countBits);
  for (const b of bytes) pushBits(b, 8);

  const totalDataBits = totalData * 8;
  const termLen = Math.min(4, totalDataBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i + b];
    dataCodewords.push(val);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < totalData) {
    dataCodewords.push(padBytes[padIdx++ % 2]);
  }

  // Split into RS blocks and interleave data + EC codewords per ISO/IEC 18004
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (const g of spec.groups) {
    for (let b = 0; b < g.count; b++) {
      const slice = dataCodewords.slice(offset, offset + g.dataCodewords);
      offset += g.dataCodewords;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }
  }

  const allCodewords: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) allCodewords.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      allCodewords.push(ec[i]);
    }
  }

  const size = spec.size;
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark;
    isFunction[r][c] = true;
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
        const dark = dist !== 2 && dist !== 4;
        setFn(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Alignment patterns (Version 2+)
  if (spec.alignCenters.length > 0) {
    for (const rCenter of spec.alignCenters) {
      for (const cCenter of spec.alignCenters) {
        // Large invites need alignment marks over the timing lines too.
        // Only the three finder corners are excluded.
        if ((rCenter === 6 && (cCenter === 6 || cCenter === size - 7)) ||
            (cCenter === 6 && rCenter === size - 7)) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const dist = Math.max(Math.abs(dx), Math.abs(dy));
            setFn(rCenter + dy, cCenter + dx, dist !== 1);
          }
        }
      }
    }
  }

  // Version info strips (Version 7+)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  }

  // Format info strips + dark module (EC Level L = 0b01, Mask 0)
  const format = computeFormatBits(0b01, 0);
  for (let i = 0; i <= 5; i++) setFn(8, i, ((format >>> (14 - i)) & 1) === 1);
  setFn(8, 7, ((format >>> 8) & 1) === 1);
  setFn(8, 8, ((format >>> 7) & 1) === 1);
  setFn(7, 8, ((format >>> 6) & 1) === 1);
  for (let i = 9; i < 15; i++) setFn(14 - i, 8, ((format >>> (14 - i)) & 1) === 1);

  for (let i = 0; i < 8; i++) setFn(8, size - 1 - i, ((format >>> i) & 1) === 1);
  for (let i = 8; i < 15; i++) setFn(size - 15 + i, 8, ((format >>> i) & 1) === 1);
  setFn(size - 8, 8, true);

  // Place interleaved data + EC bits in standard zigzag with Mask 0
  let bitIndex = 0;
  const totalBits = allCodewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (isFunction[y][x]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const byte = allCodewords[bitIndex >>> 3];
          dark = ((byte >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        if ((y + x) % 2 === 0) dark = !dark;
        modules[y][x] = dark;
      }
    }
  }

  return modules;
}

export function renderQrSvg(text: string, quietZone = 4): string {
  const matrix = generateQrMatrix(text);
  const size = matrix.length;
  const viewSize = size + quietZone * 2;
  const rects: string[] = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) {
        rects.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${viewSize}" height="${viewSize}" fill="#ffffff"/><path d="${rects.join('')}" fill="#0d1117"/></svg>`;
}
