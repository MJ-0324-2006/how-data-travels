import { describe, expect, it } from 'vitest';
import { cycleLinkState, findLastReachableNode, findShortestPath, getLinkCost, reassemblePackets } from './routing';
import { createInitialLinks, createInitialNodes, DEST_NODE_ID, SOURCE_NODE_ID } from './topology';

describe('Network routing & reassembly', () => {
  it('finds the lowest-cost route for normal delivery', () => {
    const nodes = createInitialNodes();
    const links = createInitialLinks();

    const route = findShortestPath(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID);
    expect(route).not.toBeNull();
    expect(route!.nodePath).toEqual(['src', 'r2', 't1', 'r4', 'dst']);
    expect(route!.totalCost).toBe(8);
  });

  it('reroutes around a cut link', () => {
    const nodes = createInitialNodes();
    const links = createInitialLinks();

    // Cut the middle corridor link t1 <-> r4
    const target = links.find((l) => l.id === 'l-t1-r4')!;
    target.state = 'off';
    expect(getLinkCost(target)).toBe(Infinity);

    const route = findShortestPath(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID);
    expect(route).not.toBeNull();
    expect(route!.linkPath).not.toContain('l-t1-r4');
    expect(route!.nodePath).toEqual(['src', 'r1', 's1', 'dst']);
    expect(route!.totalCost).toBe(10);
  });

  it('reroutes when a link becomes slow (3x cost)', () => {
    const nodes = createInitialNodes();
    const links = createInitialLinks();

    // Slow l-r2-t1: baseCost 2 * 3 = 6, making middle route cost 12 (> top route 10)
    const slowLink = links.find((l) => l.id === 'l-r2-t1')!;
    slowLink.state = 'slow';
    expect(getLinkCost(slowLink)).toBe(6);

    const route = findShortestPath(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID);
    expect(route).not.toBeNull();
    expect(route!.nodePath).toEqual(['src', 'r1', 's1', 'dst']);
    expect(route!.totalCost).toBe(10);
  });

  it('returns null when no route exists and identifies last reachable node', () => {
    const nodes = createInitialNodes();
    const links = createInitialLinks();

    // Cut all 3 links entering dst
    for (const id of ['l-s1-dst', 'l-r4-dst', 'l-s2-dst']) {
      links.find((l) => l.id === id)!.state = 'off';
    }

    const route = findShortestPath(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID);
    expect(route).toBeNull();

    const lastNode = findLastReachableNode(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID);
    expect(lastNode).toBe('r4');
  });

  it('reorders out-of-order packets and leaves missing packets as null', () => {
    const arrived = [
      { seq: 2, data: 'LL' },
      { seq: 0, data: 'HE' },
      { seq: 4, data: 'O!' },
    ];
    const reassembled = reassemblePackets(arrived, 5);
    expect(reassembled).toEqual(['HE', null, 'LL', null, 'O!']);
  });

  it('cycles link states in Fast -> Normal -> Slow -> Off -> Fast order', () => {
    expect(cycleLinkState('fast')).toBe('normal');
    expect(cycleLinkState('normal')).toBe('slow');
    expect(cycleLinkState('slow')).toBe('off');
    expect(cycleLinkState('off')).toBe('fast');
  });
});
