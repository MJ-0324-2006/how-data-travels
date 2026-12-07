export type PayloadKind = 'text' | 'photo' | 'video' | 'live-photo';
export type TextPreset = 'short' | 'medium' | 'long';
export type PhotoPreset = 'smiley' | 'heart' | 'rocket' | 'cat';
export type VideoPreset = 'ball' | 'star';
export type LivePhotoSize = 16 | 32 | 48;

export interface PixelGrid {
  width: number;
  height: number;
  /** Row-major array of CSS hex colors or '' for dark background */
  pixels: string[];
}

export const TEXT_PRESETS: Record<TextPreset, string> = {
  short: 'HI TECH FAIR!',
  medium: 'PACKETS TRAVEL FAST ON THIS WIRE!',
  long: 'HELLO FROM SPACE NETWORK! DATA SPLITS INTO TINY CRATES!',
};

const PALETTE: Record<string, string> = {
  '.': '#0c162d',
  ' ': '#0c162d',
  Y: '#ffd93d', // yellow
  O: '#ff8c24', // orange
  R: '#ff4d6d', // coral red
  P: '#ff85a1', // pink
  C: '#2ee6ff', // cyan
  B: '#3b82f6', // blue
  W: '#f8fafc', // white
  G: '#34d399', // green
  K: '#1e293b', // dark slate
  M: '#c084fc', // purple
};

function parseArt(rows: string[], width: number, height: number): PixelGrid {
  const pixels: string[] = [];
  for (let y = 0; y < height; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? '.';
      pixels.push(PALETTE[ch] ?? '#0c162d');
    }
  }
  return { width, height, pixels };
}

const PHOTO_ARTS: Record<PhotoPreset, string[]> = {
  smiley: [
    '........................',
    '........YYYYYYYY........',
    '......YYYYYYYYYYYY......',
    '....YYYYYYYYYYYYYYYY....',
    '...YYYYYYYYYYYYYYYYYY...',
    '..YYYYYYYYYYYYYYYYYYYY..',
    '..YYYYYYKKYYYYKKYYYYYY..',
    '.YYYYYYYKKYYYYKKYYYYYYY.',
    '.YYYYYYYKKYYYYKKYYYYYYY.',
    '.YYYYYYYYYYYYYYYYYYYYYY.',
    '.YYYYYYYYYYYYYYYYYYYYYY.',
    '.YYYYYYYYYYYYYYYYYYYYYY.',
    '.YYYYYPPYYYYYYYYPPYYYYY.',
    '.YYYYYYYYYYYYYYYYYYYYYY.',
    '..YYYYKKYYYYYYYYKKYYYY..',
    '..YYYYYKKYYYYYYKKYYYYY..',
    '...YYYYYKKKKKKKKYYYYY...',
    '....YYYYYYYYYYYYYYYY....',
    '.....YYYYYYYYYYYYYY.....',
    '.......YYYYYYYYYY.......',
    '.........YYYYYY.........',
    '........................',
    '........................',
    '........................',
  ],
  heart: [
    '........................',
    '........................',
    '....RRRRR......RRRRR....',
    '..RRRRRRRRR..RRRRRRRRR..',
    '.RRRRPPPRRRRRRRRRRRRRRR.',
    '.RRRPPPRRRRRRRRRRRRRRRR.',
    '.RRRPPRRRRRRRRRRRRRRRRR.',
    '.RRRRRRRRRRRRRRRRRRRRRR.',
    '.RRRRRRRRRRRRRRRRRRRRRR.',
    '..RRRRRRRRRRRRRRRRRRRR..',
    '..RRRRRRRRRRRRRRRRRRRR..',
    '...RRRRRRRRRRRRRRRRRR...',
    '....RRRRRRRRRRRRRRRR....',
    '.....RRRRRRRRRRRRRR.....',
    '......RRRRRRRRRRRR......',
    '.......RRRRRRRRRR.......',
    '........RRRRRRRR........',
    '.........RRRRRR.........',
    '..........RRRR..........',
    '...........RR...........',
    '........................',
    '........................',
    '........................',
    '........................',
  ],
  rocket: [
    '...........WW...........',
    '..........WWWW..........',
    '.........WWWWWW.........',
    '.........WWRRWW.........',
    '........WWWWWWWW........',
    '........WWWWWWWW........',
    '........WWCCCCWW........',
    '.......WWCCCCCCWW.......',
    '.......WWCCCCCCWW.......',
    '.......WWCCCCCCWW.......',
    '.......WWWWWWWWWW.......',
    '......WWWWWWWWWWWW......',
    '.....RRWWWWWWWWWWWRR....',
    '....RRRWWWWWWWWWWWRRR...',
    '...RRRRWWWWWWWWWWWRRRR..',
    '...RRRRWWWRRRRWWWWRRRR..',
    '..RRRRRWWWRRRRWWWWRRRRR.',
    '..RRRR....RRRR....RRRR..',
    '..........OOOO..........',
    '.........OOYYOO.........',
    '.........OYYYYO.........',
    '..........YYYY..........',
    '...........YY...........',
    '........................',
  ],
  cat: [
    '........................',
    '..OO................OO..',
    '..OOO..............OOO..',
    '..OOOO............OOOO..',
    '..OOPOO..........OOPOO..',
    '..OOOOOO..OOOO..OOOOOO..',
    '..OOOOOOOOOOOOOOOOOOOO..',
    '.OOOOOOOOOOOOOOOOOOOOOO.',
    '.OOOOOGGGOOOOOOGGGOOOOO.',
    '.OOOOOGKGOOOOOOGKGOOOOO.',
    '.OOOOOGGGOOOOOOGGGOOOOO.',
    '.OOOOOOOOOOOOOOOOOOOOOO.',
    '.OOOOOOOOOOPPOOOOOOOOOO.',
    '..OOOOOOOOOOOOOOOOWWOO..',
    '..WWOOOOOOWWWOOOOOWWOO..',
    '...OOOOOOOOOOOOOOOOOO...',
    '....OOOOOOOOOOOOOOOO....',
    '.....OOOOOOOOOOOOOO.....',
    '.....OOOOOOOOOOOOOO.....',
    '....OOOOOOOOOOOOOOOO....',
    '....OOOOOOOOOOOOOOOO....',
    '.....OOOOOOOOOOOOOO.....',
    '........................',
    '........................',
  ],
};

export function getPhotoGrid(preset: PhotoPreset): PixelGrid {
  return parseArt(PHOTO_ARTS[preset], 24, 24);
}

/** Extracts a 6x6 block from a 24x24 grid (blockIndex 0..15) */
export function extractPhotoBlock(grid: PixelGrid, blockIndex: number, blockSize = 6): string[] {
  const cols = grid.width / blockSize;
  const bx = (blockIndex % cols) * blockSize;
  const by = Math.floor(blockIndex / cols) * blockSize;
  const block: string[] = [];
  for (let y = 0; y < blockSize; y++) {
    for (let x = 0; x < blockSize; x++) {
      block.push(grid.pixels[(by + y) * grid.width + (bx + x)]);
    }
  }
  return block;
}

function makeBallFrame(cy: number): PixelGrid {
  const pixels: string[] = Array.from({ length: 256 }, () => '#0c162d');
  // Floor line
  for (let x = 1; x < 15; x++) {
    pixels[14 * 16 + x] = '#2ee6ff';
  }
  // Bouncing ball (radius ~2.6)
  const cx = 7.5;
  for (let y = 0; y < 14; y++) {
    for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= 2.9) {
        pixels[y * 16 + x] = d < 1.3 ? '#ffd93d' : '#ff4d6d';
      }
    }
  }
  return { width: 16, height: 16, pixels };
}

function makeStarFrame(phase: number): PixelGrid {
  const pixels: string[] = Array.from({ length: 256 }, () => '#0c162d');
  const cx = 7.5;
  const cy = 7.5 + Math.sin((phase / 6) * Math.PI * 2) * 1.4;
  const rot = (phase / 6) * Math.PI * 0.4;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx) + rot;
      const starRadius = 3.2 + 2.3 * Math.cos(5 * a);
      if (r <= starRadius) {
        pixels[y * 16 + x] = r < 2.1 ? '#f8fafc' : '#ffd93d';
      }
    }
  }
  return { width: 16, height: 16, pixels };
}

export function getVideoFrames(preset: VideoPreset): PixelGrid[] {
  if (preset === 'ball') {
    const heights = [4, 7, 10.5, 11.2, 8, 4.5];
    return heights.map((cy) => makeBallFrame(cy));
  }
  return Array.from({ length: 6 }, (_, i) => makeStarFrame(i));
}

export function extractVideoBlock(grid: PixelGrid, blockIndex: number, blockSize = 8): string[] {
  const cols = grid.width / blockSize;
  const bx = (blockIndex % cols) * blockSize;
  const by = Math.floor(blockIndex / cols) * blockSize;
  const block: string[] = [];
  for (let y = 0; y < blockSize; y++) {
    for (let x = 0; x < blockSize; x++) {
      block.push(grid.pixels[(by + y) * grid.width + (bx + x)]);
    }
  }
  return block;
}

export function splitTextIntoPackets(text: string): string[] {
  const clamped = text.slice(0, 60);
  if (clamped.length === 0) return [''];
  const chunks: string[] = [];
  for (let i = 0; i < clamped.length; i += 4) {
    chunks.push(clamped.slice(i, i + 4));
  }
  return chunks;
}

export function getLivePhotoBlockSize(size: LivePhotoSize): number {
  return size === 16 ? 4 : 8;
}

/** Splits a PixelGrid into row-major square blocks of `blockSize x blockSize`. */
export function splitGridIntoBlocks(grid: PixelGrid, blockSize: number): string[][] {
  const cols = Math.floor(grid.width / blockSize);
  const rows = Math.floor(grid.height / blockSize);
  const blocks: string[][] = [];
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      const block: string[] = [];
      for (let y = 0; y < blockSize; y++) {
        for (let x = 0; x < blockSize; x++) {
          block.push(grid.pixels[(by * blockSize + y) * grid.width + (bx * blockSize + x)] ?? '#0c162d');
        }
      }
      blocks.push(block);
    }
  }
  return blocks;
}

/** Reassembles square blocks back into a PixelGrid; missing blocks remain null. */
export function reassembleGridFromBlocks(
  blocks: ReadonlyArray<string[] | null>,
  width: number,
  height: number,
  blockSize: number,
): Array<string | null> {
  const out: Array<string | null> = Array.from({ length: width * height }, () => null);
  const cols = Math.floor(width / blockSize);
  for (let idx = 0; idx < blocks.length; idx++) {
    const block = blocks[idx];
    if (!block) continue;
    const bx = (idx % cols) * blockSize;
    const by = Math.floor(idx / cols) * blockSize;
    for (let y = 0; y < blockSize; y++) {
      for (let x = 0; x < blockSize; x++) {
        const dstIdx = (by + y) * width + (bx + x);
        if (dstIdx < out.length) {
          out[dstIdx] = block[y * blockSize + x] ?? '#0c162d';
        }
      }
    }
  }
  return out;
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

/** Converts an ImageData-like RGBA buffer of `width x height` into a PixelGrid. */
export function rgbaToPixelGrid(data: Uint8ClampedArray, width: number, height: number): PixelGrid {
  const pixels: string[] = [];
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4] ?? 12;
    const g = data[i * 4 + 1] ?? 22;
    const b = data[i * 4 + 2] ?? 45;
    pixels.push(`#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`);
  }
  return { width, height, pixels };
}

