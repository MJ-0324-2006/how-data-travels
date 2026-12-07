import type { LinkState, NetworkLink, NetworkNode, RouteResult, SequencedItem } from './types';

export const LINK_COST_MULTIPLIER: Record<Exclude<LinkState, 'off'>, number> = {
  fast: 0.5,
  normal: 1,
  slow: 3,
};

const LINK_CYCLE_ORDER: LinkState[] = ['fast', 'normal', 'slow', 'off'];

export function cycleLinkState(current: LinkState): LinkState {
  const idx = LINK_CYCLE_ORDER.indexOf(current);
  return LINK_CYCLE_ORDER[(idx + 1) % LINK_CYCLE_ORDER.length];
}

export function getLinkCost(link: NetworkLink): number {
  if (link.state === 'off') {
    return Infinity;
  }
  return link.baseCost * LINK_COST_MULTIPLIER[link.state];
}

/**
 * Computes the lowest-cost path between `fromId` and `toId` using Dijkstra's algorithm.
 * Only considers links whose state is not 'off'.
 * Returns null if no route exists.
 */
export function findShortestPath(
  nodes: readonly NetworkNode[],
  links: readonly NetworkLink[],
  fromId: string,
  toId: string,
): RouteResult | null {
  const nodeIds = new Set(nodes.map((n) => n.id));
  if (!nodeIds.has(fromId) || !nodeIds.has(toId)) {
    return null;
  }
  if (fromId === toId) {
    return { nodePath: [fromId], linkPath: [], totalCost: 0 };
  }

  // Build adjacency list from enabled links
  const adj = new Map<string, Array<{ neighbor: string; linkId: string; cost: number }>>();
  for (const id of nodeIds) {
    adj.set(id, []);
  }
  for (const link of links) {
    const cost = getLinkCost(link);
    if (!Number.isFinite(cost)) continue;
    adj.get(link.a)?.push({ neighbor: link.b, linkId: link.id, cost });
    adj.get(link.b)?.push({ neighbor: link.a, linkId: link.id, cost });
  }

  // Sort neighbors deterministically by neighbor id then linkId
  for (const edges of adj.values()) {
    edges.sort((x, y) => x.neighbor.localeCompare(y.neighbor) || x.linkId.localeCompare(y.linkId));
  }

  const dist = new Map<string, number>();
  const prevNode = new Map<string, string>();
  const prevLink = new Map<string, string>();
  const visited = new Set<string>();

  for (const id of nodeIds) {
    dist.set(id, id === fromId ? 0 : Infinity);
  }

  while (visited.size < nodeIds.size) {
    let u: string | null = null;
    let bestDist = Infinity;
    for (const id of nodeIds) {
      if (visited.has(id)) continue;
      const d = dist.get(id) ?? Infinity;
      if (d < bestDist || (d === bestDist && u !== null && id < u)) {
        bestDist = d;
        u = id;
      }
    }

    if (u === null || !Number.isFinite(bestDist)) {
      break;
    }
    if (u === toId) {
      break;
    }

    visited.add(u);
    const neighbors = adj.get(u) ?? [];
    for (const edge of neighbors) {
      if (visited.has(edge.neighbor)) continue;
      const alt = bestDist + edge.cost;
      const current = dist.get(edge.neighbor) ?? Infinity;
      if (alt < current) {
        dist.set(edge.neighbor, alt);
        prevNode.set(edge.neighbor, u);
        prevLink.set(edge.neighbor, edge.linkId);
      }
    }
  }

  const finalCost = dist.get(toId) ?? Infinity;
  if (!Number.isFinite(finalCost)) {
    return null;
  }

  const nodePath: string[] = [];
  const linkPath: string[] = [];
  let curr: string | undefined = toId;
  while (curr !== undefined) {
    nodePath.push(curr);
    if (curr === fromId) break;
    const pLink = prevLink.get(curr);
    if (pLink) linkPath.push(pLink);
    curr = prevNode.get(curr);
  }

  nodePath.reverse();
  linkPath.reverse();

  if (nodePath[0] !== fromId) {
    return null;
  }

  return {
    nodePath,
    linkPath,
    totalCost: finalCost,
  };
}

/**
 * Finds the furthest reachable node along a desired path when the destination is unreachable,
 * or returns the last reachable node from `fromId` via BFS over enabled links (preferring nodes closer to destination).
 */
export function findLastReachableNode(
  nodes: readonly NetworkNode[],
  links: readonly NetworkLink[],
  fromId: string,
  toId: string,
): string {
  const target = nodes.find((n) => n.id === toId);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const link of links) {
    if (link.state === 'off') continue;
    adj.get(link.a)?.push(link.b);
    adj.get(link.b)?.push(link.a);
  }

  const visited = new Set<string>([fromId]);
  const queue: string[] = [fromId];
  let bestNode = fromId;
  let bestScore = Infinity;

  if (target) {
    const startNode = nodeMap.get(fromId);
    if (startNode) {
      bestScore = Math.hypot(startNode.x - target.x, startNode.y - target.y);
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currNode = nodeMap.get(curr);
    if (currNode && target && curr !== fromId) {
      const d = Math.hypot(currNode.x - target.x, currNode.y - target.y);
      if (d < bestScore) {
        bestScore = d;
        bestNode = curr;
      }
    }
    for (const next of adj.get(curr) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return bestNode;
}

/**
 * Reassembles out-of-order packets into their indexed slots.
 * Missing sequence numbers remain null.
 */
export function reassemblePackets<T>(
  packets: readonly SequencedItem<T>[],
  totalCount: number,
): Array<T | null> {
  const slots: Array<T | null> = Array.from({ length: totalCount }, () => null);
  for (const pkt of packets) {
    if (pkt.seq >= 0 && pkt.seq < totalCount) {
      slots[pkt.seq] = pkt.data;
    }
  }
  return slots;
}

/** Returns the missing sequence numbers in `[0, totalCount)` given arrived sequences. */
export function findMissingSequences(
  arrivedSeqs: ReadonlySet<number>,
  totalCount: number,
): number[] {
  const missing: number[] = [];
  for (let seq = 0; seq < totalCount; seq++) {
    if (!arrivedSeqs.has(seq)) {
      missing.push(seq);
    }
  }
  return missing;
}

/**
 * Finds the shortest path plus distinct near-optimal alternative paths
 * within `maxCostDelta` of the best route, for multi-path packet spreading.
 */
export function findNearOptimalPaths(
  nodes: readonly NetworkNode[],
  links: readonly NetworkLink[],
  fromId: string,
  toId: string,
  maxCostDelta = 3,
): RouteResult[] {
  const best = findShortestPath(nodes, links, fromId, toId);
  if (!best) return [];

  const results: RouteResult[] = [best];
  const seenKeys = new Set<string>([best.linkPath.join(',')]);

  // Probe distinct first-hop corridors from `fromId`
  const outgoingIds = links
    .filter((l) => l.state !== 'off' && (l.a === fromId || l.b === fromId))
    .map((l) => l.id);

  for (const keepLinkId of outgoingIds) {
    const filtered = links.map((l) =>
      (l.a === fromId || l.b === fromId) && l.id !== keepLinkId
        ? { ...l, state: 'off' as const }
        : l,
    );
    const alt = findShortestPath(nodes, filtered, fromId, toId);
    if (!alt) continue;
    if (alt.totalCost <= best.totalCost + maxCostDelta) {
      const key = alt.linkPath.join(',');
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        results.push(alt);
      }
    }
  }

  results.sort((a, b) => a.totalCost - b.totalCost);
  return results;
}

