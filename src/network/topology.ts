import type { NetworkLink, NetworkNode } from './types';

export const SOURCE_NODE_ID = 'src';
export const DEST_NODE_ID = 'dst';

export function createInitialNodes(): NetworkNode[] {
  return [
    { id: 'src', label: 'Your Device', kind: 'device', x: 0.08, y: 0.5 },
    { id: 'r1', label: 'N1', kind: 'router', x: 0.28, y: 0.2 },
    { id: 'r2', label: 'C1', kind: 'router', x: 0.28, y: 0.5 },
    { id: 'r3', label: 'S1', kind: 'router', x: 0.28, y: 0.8 },
    { id: 's1', label: 'N2', kind: 'server', x: 0.52, y: 0.2 },
    { id: 't1', label: 'C2', kind: 'tower', x: 0.52, y: 0.5 },
    { id: 's2', label: 'S2', kind: 'server', x: 0.52, y: 0.8 },
    { id: 'r4', label: 'E1', kind: 'router', x: 0.74, y: 0.5 },
    { id: 'dst', label: 'Destination', kind: 'destination', x: 0.92, y: 0.5 },
  ];
}

export function createInitialLinks(): NetworkLink[] {
  return [
    // From Your Device
    { id: 'l-src-r1', a: 'src', b: 'r1', baseCost: 3, state: 'normal' },
    { id: 'l-src-r2', a: 'src', b: 'r2', baseCost: 2, state: 'normal' },
    { id: 'l-src-r3', a: 'src', b: 'r3', baseCost: 4, state: 'normal' },

    // West vertical cross-links
    { id: 'l-r1-r2', a: 'r1', b: 'r2', baseCost: 3, state: 'normal' },
    { id: 'l-r2-r3', a: 'r2', b: 'r3', baseCost: 3, state: 'normal' },

    // Main horizontal corridors
    { id: 'l-r1-s1', a: 'r1', b: 's1', baseCost: 3, state: 'normal' },
    { id: 'l-r2-t1', a: 'r2', b: 't1', baseCost: 2, state: 'normal' },
    { id: 'l-r3-s2', a: 'r3', b: 's2', baseCost: 3, state: 'normal' },

    // Center vertical cross-links
    { id: 'l-s1-t1', a: 's1', b: 't1', baseCost: 3, state: 'normal' },
    { id: 'l-t1-s2', a: 't1', b: 's2', baseCost: 3, state: 'normal' },

    // East connections
    { id: 'l-s1-r4', a: 's1', b: 'r4', baseCost: 4, state: 'normal' },
    { id: 'l-t1-r4', a: 't1', b: 'r4', baseCost: 2, state: 'normal' },
    { id: 'l-s2-r4', a: 's2', b: 'r4', baseCost: 4, state: 'normal' },

    // Into Destination (3 distinct entry routes)
    { id: 'l-s1-dst', a: 's1', b: 'dst', baseCost: 4, state: 'normal' },
    { id: 'l-r4-dst', a: 'r4', b: 'dst', baseCost: 2, state: 'normal' },
    { id: 'l-s2-dst', a: 's2', b: 'dst', baseCost: 4, state: 'normal' },
  ];
}

export function resetLinks(links: NetworkLink[]): void {
  for (const link of links) {
    link.state = 'normal';
  }
}

function pickRandomIndices(count: number, max: number, rng: () => number): number[] {
  const pool = Array.from({ length: max }, (_, i) => i);
  const picked: number[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(rng() * pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}

/** Storm: resets links, then cuts 2 random links */
export function applyStormScenario(links: NetworkLink[], rng: () => number = Math.random): void {
  resetLinks(links);
  for (const idx of pickRandomIndices(2, links.length, rng)) {
    links[idx].state = 'off';
  }
}

/** Rush Hour: resets links, then slows 3 random links */
export function applyRushHourScenario(links: NetworkLink[], rng: () => number = Math.random): void {
  resetLinks(links);
  for (const idx of pickRandomIndices(3, links.length, rng)) {
    links[idx].state = 'slow';
  }
}
