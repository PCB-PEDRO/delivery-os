/**
 * Pure TypeScript ISO/IEC 18004 QR Code generator (Byte mode, ECC Level M, Versions 1-10).
 * Produces an exact boolean square matrix without any external runtime/network dependency.
 */

interface VersionSpec {
  version: number;
  size: number;
  totalCodewords: number;
  alignmentCenters: number[];
  blocks: Array<{ count: number; dataCodewords: number; ecCodewords: number }>;
}

// Level M specifications (Versions 1..10 support up to 213 UTF-8 bytes)
const VERSION_SPECS_M: VersionSpec[] = [
  {
    version: 1,
    size: 21,
    totalCodewords: 26,
    alignmentCenters: [],
    blocks: [{ count: 1, dataCodewords: 16, ecCodewords: 10 }],
  },
  {
    version: 2,
    size: 25,
    totalCodewords: 44,
    alignmentCenters: [6, 18],
    blocks: [{ count: 1, dataCodewords: 28, ecCodewords: 16 }],
  },
  {
    version: 3,
    size: 29,
    totalCodewords: 70,
    alignmentCenters: [6, 22],
    blocks: [{ count: 1, dataCodewords: 44, ecCodewords: 26 }],
  },
  {
    version: 4,
    size: 33,
    totalCodewords: 100,
    alignmentCenters: [6, 26],
    blocks: [{ count: 2, dataCodewords: 32, ecCodewords: 18 }],
  },
  {
    version: 5,
    size: 37,
    totalCodewords: 134,
    alignmentCenters: [6, 30],
    blocks: [{ count: 2, dataCodewords: 43, ecCodewords: 24 }],
  },
  {
    version: 6,
    size: 41,
    totalCodewords: 172,
    alignmentCenters: [6, 34],
    blocks: [{ count: 4, dataCodewords: 27, ecCodewords: 16 }],
  },
  {
    version: 7,
    size: 45,
    totalCodewords: 196,
    alignmentCenters: [6, 22, 38],
    blocks: [{ count: 4, dataCodewords: 31, ecCodewords: 18 }],
  },
  {
    version: 8,
    size: 49,
    totalCodewords: 242,
    alignmentCenters: [6, 24, 42],
    blocks: [
      { count: 2, dataCodewords: 38, ecCodewords: 22 },
      { count: 2, dataCodewords: 39, ecCodewords: 22 },
    ],
  },
  {
    version: 9,
    size: 53,
    totalCodewords: 292,
    alignmentCenters: [6, 26, 46],
    blocks: [
      { count: 3, dataCodewords: 36, ecCodewords: 22 },
      { count: 2, dataCodewords: 37, ecCodewords: 22 },
    ],
  },
  {
    version: 10,
    size: 57,
    totalCodewords: 346,
    alignmentCenters: [6, 28, 50],
    blocks: [
      { count: 4, dataCodewords: 43, ecCodewords: 26 },
      { count: 1, dataCodewords: 44, ecCodewords: 26 },
    ],
  },
];

// GF(256) log/exp tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_EXP[i + 255] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const factor = [1, GF_EXP[i]];
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      for (let k = 0; k < factor.length; k += 1) {
        next[j + k] ^= gfMul(poly[j], factor[k]);
      }
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const work = [...data, ...new Array<number>(ecCount).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const coef = work[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        work[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return work.slice(data.length);
}

function chooseVersion(byteLength: number): VersionSpec {
  for (const spec of VERSION_SPECS_M) {
    const totalDataCodewords = spec.blocks.reduce(
      (sum, b) => sum + b.count * b.dataCodewords,
      0
    );
    const charCountBits = spec.version <= 9 ? 8 : 16;
    const neededBits = 4 + charCountBits + byteLength * 8;
    if (neededBits <= totalDataCodewords * 8) {
      return spec;
    }
  }
  throw new Error("Texto muito longo para o gerador de QR Code (máx. ~213 bytes).");
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): number[] {
  const totalDataCodewords = spec.blocks.reduce(
    (sum, b) => sum + b.count * b.dataCodewords,
    0
  );
  const bits: number[] = [];
  const pushBits = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };

  // Byte mode indicator (0100) + character count + UTF-8 bytes
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (const byte of bytes) {
    pushBits(byte, 8);
  }

  // Terminator (up to 4 zero bits)
  const capacityBits = totalDataCodewords * 8;
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < terminatorLen; i += 1) {
    bits.push(0);
  }

  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) {
      val = (val << 1) | bits[i + b];
    }
    codewords.push(val);
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < totalDataCodewords) {
    codewords.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }

  return codewords;
}

function interleaveCodewords(
  dataCodewords: number[],
  spec: VersionSpec
): number[] {
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;

  for (const group of spec.blocks) {
    for (let i = 0; i < group.count; i += 1) {
      const slice = dataCodewords.slice(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, group.ecCodewords));
    }
  }

  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  const maxEcLen = Math.max(...ecBlocks.map((b) => b.length));
  const result: number[] = [];

  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) result.push(block[i]);
    }
  }
  for (let i = 0; i < maxEcLen; i += 1) {
    for (const block of ecBlocks) {
      if (i < block.length) result.push(block[i]);
    }
  }

  return result;
}

function computeFormatBits(maskPattern: number): number {
  // ECC Level M = 0b00
  const data = (0b00 << 3) | maskPattern;
  let rem = data << 10;
  const gen = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= gen << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  const gen = 0b1111100100101;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= gen << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function createBaseMatrix(spec: VersionSpec): {
  modules: boolean[][];
  isFunction: boolean[][];
} {
  const n = spec.size;
  const modules = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const isFunction = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r][c] = dark;
    isFunction[r][c] = true;
  };

  const drawFinder = (top: number, left: number) => {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const dist = Math.max(Math.abs(dy - 3), Math.abs(dx - 3));
        const dark = dist !== 2 && dist !== 4;
        setFn(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0)
      ) {
        continue;
      }
      const cr = centers[i];
      const cc = centers[j];
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFn(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info modules
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFn(8, i, false);
      setFn(i, 8, false);
    }
  }
  for (let i = n - 8; i < n; i += 1) {
    setFn(8, i, false);
    setFn(i, 8, false);
  }
  // Dark module
  setFn(n - 8, 8, true);

  // Version info for >= 7
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = n - 11 + (i % 3);
      setFn(a, b, bit);
      setFn(b, a, bit);
    }
  }

  return { modules, isFunction };
}

function drawFormatBits(modules: boolean[][], maskPattern: number): void {
  const n = modules.length;
  const bits = computeFormatBits(maskPattern);

  for (let i = 0; i < 15; i += 1) {
    const bit = ((bits >>> i) & 1) === 1;
    // Vertical copy (left)
    if (i < 6) {
      modules[i][8] = bit;
    } else if (i < 8) {
      modules[i + 1][8] = bit;
    } else {
      modules[n - 15 + i][8] = bit;
    }
    // Horizontal copy
    if (i < 8) {
      modules[8][n - 1 - i] = bit;
    } else if (i < 9) {
      modules[8][15 - i] = bit;
    } else {
      modules[8][14 - i] = bit;
    }
  }
}

function placeCodewords(
  modules: boolean[][],
  isFunction: boolean[][],
  allCodewords: number[]
): void {
  const n = modules.length;
  const totalBits = allCodewords.length * 8;
  let bitIdx = 0;

  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Skip timing column
    for (let step = 0; step < n; step += 1) {
      const r = upward ? n - 1 - step : step;
      for (let colOffset = 0; colOffset < 2; colOffset += 1) {
        const c = right - colOffset;
        if (isFunction[r][c]) continue;
        let bit = false;
        if (bitIdx < totalBits) {
          const cw = allCodewords[bitIdx >>> 3];
          bit = ((cw >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
        modules[r][c] = bit;
      }
    }
    upward = !upward;
  }
}

function shouldMask(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function computePenalty(modules: boolean[][]): number {
  const n = modules.length;
  let penalty = 0;

  // Rule 1: adjacent modules in row/col in same color
  for (let r = 0; r < n; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const color = modules[r][c];
      if (
        modules[r][c + 1] === color &&
        modules[r + 1][c] === color &&
        modules[r + 1][c + 1] === color
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: 1:1:3:1:1 finder-like pattern
  const matchPattern = (arr: boolean[]): number => {
    let count = 0;
    for (let i = 0; i <= arr.length - 11; i += 1) {
      const a =
        arr[i] &&
        !arr[i + 1] &&
        arr[i + 2] &&
        arr[i + 3] &&
        arr[i + 4] &&
        !arr[i + 5] &&
        arr[i + 6] &&
        !arr[i + 7] &&
        !arr[i + 8] &&
        !arr[i + 9] &&
        !arr[i + 10];
      const b =
        !arr[i] &&
        !arr[i + 1] &&
        !arr[i + 2] &&
        !arr[i + 3] &&
        arr[i + 4] &&
        !arr[i + 5] &&
        arr[i + 6] &&
        arr[i + 7] &&
        arr[i + 8] &&
        !arr[i + 9] &&
        arr[i + 10];
      if (a || b) count += 40;
    }
    return count;
  };

  for (let r = 0; r < n; r += 1) {
    penalty += matchPattern(modules[r]);
  }
  for (let c = 0; c < n; c += 1) {
    const col = modules.map((row) => row[c]);
    penalty += matchPattern(col);
  }

  // Rule 4: dark module balance
  let darkCount = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const pct = (darkCount * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = chooseVersion(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, spec);
  const finalCodewords = interleaveCodewords(dataCodewords, spec);

  const { modules: base, isFunction } = createBaseMatrix(spec);
  placeCodewords(base, isFunction, finalCodewords);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestMatrix: boolean[][] = base;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.map((row, r) =>
      row.map((val, c) =>
        isFunction[r][c] ? val : val !== shouldMask(mask, r, c)
      )
    );
    drawFormatBits(candidate, mask);
    const penalty = computePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  void bestMask;
  return bestMatrix;
}

export function renderQrSvgString(
  text: string,
  options?: { size?: number; margin?: number; fg?: string; bg?: string }
): string {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const margin = options?.margin ?? 2;
  const size = options?.size ?? 256;
  const fg = options?.fg ?? "#111827";
  const bg = options?.bg ?? "#ffffff";
  const viewBoxSize = n + margin * 2;

  const rects: string[] = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (matrix[r][c]) {
        rects.push(`<rect x="${c + margin}" y="${r + margin}" width="1" height="1"/>`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="${viewBoxSize}" height="${viewBoxSize}" fill="${bg}"/><g fill="${fg}">${rects.join("")}</g></svg>`;
}
