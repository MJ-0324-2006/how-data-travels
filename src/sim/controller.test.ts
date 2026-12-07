import { describe, expect, it } from 'vitest';
import { findMissingSequences, findNearOptimalPaths } from '../network/routing';
import { createInitialLinks, createInitialNodes, DEST_NODE_ID, SOURCE_NODE_ID } from '../network/topology';
import {
  getLivePhotoBlockSize,
  reassembleGridFromBlocks,
  splitGridIntoBlocks,
  type PixelGrid,
} from '../payloads/payloads';
import { SimulationController } from './controller';

describe('Live Photo, Multi-path, Retransmit & Reset', () => {
  it('splits a pixel array into blocks and reassembles it identically', () => {
    const size = 16;
    const pixels = Array.from({ length: size * size }, (_, i) => `#${i.toString(16).padStart(6, '0')}`);
    const grid: PixelGrid = { width: size, height: size, pixels };

    const blockSize = getLivePhotoBlockSize(16);
    expect(blockSize).toBe(4);

    const blocks = splitGridIntoBlocks(grid, blockSize);
    expect(blocks.length).toBe(16);
    expect(blocks[0].length).toBe(16);

    // Reassemble out-of-order (reverse)
    const reversedCopy: Array<string[] | null> = Array.from({ length: 16 }, () => null);
    for (let i = 15; i >= 0; i--) {
      reversedCopy[i] = blocks[i];
    }

    const rebuilt = reassembleGridFromBlocks(reversedCopy, size, size, blockSize);
    expect(rebuilt).toEqual(pixels);
  });

  it('identifies and retransmits only missing packets after a mid-send link cut', () => {
    const nodes = createInitialNodes();
    const links = createInitialLinks();
    const sim = new SimulationController();

    const grid: PixelGrid = {
      width: 16,
      height: 16,
      pixels: Array.from({ length: 256 }, () => '#2ee6ff'),
    };

    sim.startSend(nodes, links, {
      kind: 'live-photo',
      text: '',
      photoPreset: 'smiley',
      videoPreset: 'ball',
      livePhotoSize: 16,
      livePhotoGrid: grid,
    });

    // Advance until some packets are traveling on l-src-r2
    for (let i = 0; i < 20; i++) {
      sim.step(30, nodes, links);
    }

    // Cut l-src-r2 mid-send
    links.find((l) => l.id === 'l-src-r2')!.state = 'off';
    sim.onTopologyChanged(nodes, links);

    const lostPackets = sim.packets.filter((p) => p.state === 'lost');
    expect(lostPackets.length).toBeGreaterThan(0);

    const arrivedBefore = new Set(sim.arrivedBySeq.keys());
    const expectedMissing = findMissingSequences(arrivedBefore, sim.totalPackets);
    expect(expectedMissing.length).toBeGreaterThan(0);

    // Step forward so retransmits spawn and complete via alternate route
    for (let i = 0; i < 400; i++) {
      sim.step(35, nodes, links);
    }

    expect(sim.status).toBe('delivered');
    expect(sim.arrivedBySeq.size).toBe(16);
    const retransmitted = sim.packets.filter((p) => p.isRetransmit);
    expect(retransmitted.length).toBe(lostPackets.length);
  });

  it('spreads packets across multiple near-optimal routes in multi-path split', () => {
    const nodes = createInitialNodes();
    const links = createInitialLinks();
    const routes = findNearOptimalPaths(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID, 3);

    expect(routes.length).toBeGreaterThanOrEqual(3);

    const sim = new SimulationController();
    sim.startSend(nodes, links, {
      kind: 'photo',
      text: '',
      photoPreset: 'smiley',
      videoPreset: 'ball',
      livePhotoSize: 32,
      livePhotoGrid: null,
    });

    const firstHops = new Set(sim.packets.map((p) => p.routeNodePath[1]));
    expect(firstHops.size).toBeGreaterThanOrEqual(3);
  });

  it('clears packets, heat, and state on reset (cancelAll)', () => {
    const nodes = createInitialNodes();
    const links = createInitialLinks();
    const sim = new SimulationController();

    sim.startSend(nodes, links, {
      kind: 'photo',
      text: '',
      photoPreset: 'rocket',
      videoPreset: 'ball',
      livePhotoSize: 32,
      livePhotoGrid: null,
    });
    for (let i = 0; i < 15; i++) sim.step(30, nodes, links);
    expect(sim.packets.length).toBeGreaterThan(0);

    sim.cancelAll();
    expect(sim.status).toBe('idle');
    expect(sim.packets).toEqual([]);
    expect(sim.arrivedBySeq.size).toBe(0);
    expect(sim.linkHeat.size).toBe(0);
    expect(sim.nodePulse.size).toBe(0);
  });
});
