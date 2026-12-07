import {
  findLastReachableNode,
  findMissingSequences,
  findNearOptimalPaths,
  findShortestPath,
  getLinkCost,
} from '../network/routing';
import type { NetworkLink, NetworkNode, RouteResult } from '../network/types';
import {
  extractPhotoBlock,
  extractVideoBlock,
  getLivePhotoBlockSize,
  getPhotoGrid,
  getVideoFrames,
  splitGridIntoBlocks,
  splitTextIntoPackets,
  type LivePhotoSize,
  type PayloadKind,
  type PhotoPreset,
  type PixelGrid,
  type VideoPreset,
} from '../payloads/payloads';
import { DEST_NODE_ID, SOURCE_NODE_ID } from '../network/topology';

export type GlobalSpeed = 'slow' | 'normal' | 'fast';
export type SimStatus = 'idle' | 'sending' | 'delivered' | 'partial' | 'blocked';

export interface SimPacket {
  id: number;
  runId: number;
  seq: number;
  total: number;
  kind: PayloadKind;
  textChunk?: string;
  pixels?: string[];
  blockSize?: number;
  frameIndex?: number;
  state: 'waiting' | 'peeling' | 'queued' | 'traveling' | 'arrived' | 'stuck' | 'lost';
  launchDelayMs: number;
  peelProgress: number;
  currentNodeId: string;
  targetNodeId: string | null;
  activeLinkId: string | null;
  edgeProgress: number;
  routeNodePath: string[];
  routeLinkPath: string[];
  routeHopIndex: number;
  flashTimer: number;
  lostTimer: number;
  lostLinkId: string | null;
  lostFromId: string | null;
  lostToId: string | null;
  lostProgress: number;
  isRetransmit: boolean;
  retransmitScheduled: boolean;
  visitedNodes: string[];
  visitedLinks: string[];
}

export interface PayloadConfig {
  kind: PayloadKind;
  text: string;
  photoPreset: PhotoPreset;
  videoPreset: VideoPreset;
  livePhotoSize: LivePhotoSize;
  livePhotoGrid: PixelGrid | null;
}

const GLOBAL_SPEED_MULTIPLIER: Record<GlobalSpeed, number> = {
  slow: 0.25,
  normal: 1.0,
  fast: 2.0,
};

const LINK_CAPACITY: Record<'fast' | 'normal' | 'slow', number> = {
  fast: 3,
  normal: 2,
  slow: 1,
};

export class SimulationController {
  public runId = 0;
  public status: SimStatus = 'idle';
  public paused = false;
  public reduceMotion = false;
  public globalSpeed: GlobalSpeed = 'normal';
  public simElapsedMs = 0;
  public packets: SimPacket[] = [];
  public activeRoute: RouteResult | null = null;
  public activeRoutes: RouteResult[] = [];
  public arrivedBySeq: Map<number, SimPacket> = new Map();
  public totalPackets = 0;
  public videoFrames: PixelGrid[] = [];
  public activeVideoPlaybackFrame = 0;
  public rerouteCount = 0;
  public linkHeat: Map<string, number> = new Map();
  public nodePulse: Map<string, number> = new Map();
  public livePhotoDim = 32;
  private videoPlaybackTimerMs = 0;
  private nextPacketId = 1;

  public cancelAll(): void {
    this.runId += 1;
    this.status = 'idle';
    this.paused = false;
    this.simElapsedMs = 0;
    this.packets = [];
    this.arrivedBySeq.clear();
    this.totalPackets = 0;
    this.videoFrames = [];
    this.activeVideoPlaybackFrame = 0;
    this.videoPlaybackTimerMs = 0;
    this.rerouteCount = 0;
    this.linkHeat.clear();
    this.nodePulse.clear();
  }

  public refreshPreviewRoute(nodes: readonly NetworkNode[], links: readonly NetworkLink[]): void {
    this.activeRoutes = findNearOptimalPaths(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID, 3);
    this.activeRoute = this.activeRoutes[0] ?? null;
  }

  public startSend(
    nodes: readonly NetworkNode[],
    links: readonly NetworkLink[],
    payload: PayloadConfig,
  ): void {
    this.cancelAll();
    const currentRun = this.runId;
    this.status = 'sending';
    this.refreshPreviewRoute(nodes, links);

    const newPackets: SimPacket[] = [];

    if (payload.kind === 'text') {
      const chunks = splitTextIntoPackets(payload.text);
      this.totalPackets = chunks.length;
      chunks.forEach((chunk, seq) => {
        newPackets.push(this.createPacket(currentRun, seq, chunks.length, 'text', { textChunk: chunk }));
      });
    } else if (payload.kind === 'photo') {
      const grid = getPhotoGrid(payload.photoPreset);
      const total = 16;
      this.totalPackets = total;
      for (let seq = 0; seq < total; seq++) {
        newPackets.push(
          this.createPacket(currentRun, seq, total, 'photo', {
            pixels: extractPhotoBlock(grid, seq, 6),
            blockSize: 6,
          }),
        );
      }
    } else if (payload.kind === 'live-photo') {
      const grid = payload.livePhotoGrid;
      if (!grid) {
        this.status = 'idle';
        return;
      }
      this.livePhotoDim = grid.width;
      const blockSize = getLivePhotoBlockSize(payload.livePhotoSize);
      const blocks = splitGridIntoBlocks(grid, blockSize);
      this.totalPackets = blocks.length;
      blocks.forEach((pixels, seq) => {
        newPackets.push(
          this.createPacket(currentRun, seq, blocks.length, 'live-photo', {
            pixels,
            blockSize,
          }),
        );
      });
    } else {
      const frames = getVideoFrames(payload.videoPreset);
      this.videoFrames = frames;
      const blocksPerFrame = 4;
      const total = frames.length * blocksPerFrame;
      this.totalPackets = total;
      let seq = 0;
      for (let f = 0; f < frames.length; f++) {
        for (let b = 0; b < blocksPerFrame; b++) {
          newPackets.push(
            this.createPacket(currentRun, seq, total, 'video', {
              pixels: extractVideoBlock(frames[f], b, 8),
              blockSize: 8,
              frameIndex: f,
            }),
          );
          seq++;
        }
      }
    }

    // Spread initial packets across near-optimal routes (multi-path split)
    for (const pkt of newPackets) {
      this.assignRouteFromCurrentNode(pkt, nodes, links, true);
    }

    this.packets = newPackets;
  }

  private createPacket(
    runId: number,
    seq: number,
    total: number,
    kind: PayloadKind,
    extra: {
      textChunk?: string;
      pixels?: string[];
      blockSize?: number;
      frameIndex?: number;
      isRetransmit?: boolean;
      launchDelayMs?: number;
    },
  ): SimPacket {
    const defaultStagger = this.reduceMotion
      ? seq * 60
      : seq * (kind === 'video' || total > 20 ? 110 : 170);
    return {
      id: this.nextPacketId++,
      runId,
      seq,
      total,
      kind,
      textChunk: extra.textChunk,
      pixels: extra.pixels,
      blockSize: extra.blockSize,
      frameIndex: extra.frameIndex,
      state: 'waiting',
      launchDelayMs: extra.launchDelayMs ?? defaultStagger,
      peelProgress: 0,
      currentNodeId: SOURCE_NODE_ID,
      targetNodeId: null,
      activeLinkId: null,
      edgeProgress: 0,
      routeNodePath: [],
      routeLinkPath: [],
      routeHopIndex: 0,
      flashTimer: 0,
      lostTimer: 0,
      lostLinkId: null,
      lostFromId: null,
      lostToId: null,
      lostProgress: 0,
      isRetransmit: extra.isRetransmit ?? false,
      retransmitScheduled: false,
      visitedNodes: [SOURCE_NODE_ID],
      visitedLinks: [],
    };
  }

  public onTopologyChanged(nodes: readonly NetworkNode[], links: readonly NetworkLink[]): void {
    this.refreshPreviewRoute(nodes, links);
    if (this.status !== 'sending') return;

    let anyRerouted = false;
    for (const pkt of this.packets) {
      if (pkt.runId !== this.runId) continue;

      if (pkt.state === 'traveling' && pkt.activeLinkId) {
        const link = links.find((l) => l.id === pkt.activeLinkId);
        if (!link || link.state === 'off') {
          // Link cut mid-flight: packet visibly drops and triggers retransmit!
          pkt.state = 'lost';
          pkt.lostTimer = this.reduceMotion ? 0.2 : 0.75;
          pkt.lostLinkId = pkt.activeLinkId;
          pkt.lostFromId = pkt.currentNodeId;
          pkt.lostToId = pkt.targetNodeId;
          pkt.lostProgress = pkt.edgeProgress;
          pkt.activeLinkId = null;
        }
      } else if (pkt.state === 'waiting' || pkt.state === 'peeling' || pkt.state === 'queued') {
        const prevKey = pkt.routeLinkPath.join(',');
        this.assignRouteFromCurrentNode(pkt, nodes, links, pkt.currentNodeId === SOURCE_NODE_ID);
        if (pkt.routeLinkPath.join(',') !== prevKey && pkt.routeLinkPath.length > 0) {
          anyRerouted = true;
        }
      }
    }
    if (anyRerouted) {
      this.rerouteCount += 1;
    }
  }

  private assignRouteFromCurrentNode(
    pkt: SimPacket,
    nodes: readonly NetworkNode[],
    links: readonly NetworkLink[],
    allowMultiPath = false,
  ): void {
    if (allowMultiPath && pkt.currentNodeId === SOURCE_NODE_ID) {
      const routes = findNearOptimalPaths(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID, 3);
      if (routes.length > 0) {
        const chosen = routes[pkt.seq % routes.length];
        pkt.routeNodePath = chosen.nodePath;
        pkt.routeLinkPath = chosen.linkPath;
        pkt.routeHopIndex = 0;
        return;
      }
    }

    const route = findShortestPath(nodes, links, pkt.currentNodeId, DEST_NODE_ID);
    if (route) {
      pkt.routeNodePath = route.nodePath;
      pkt.routeLinkPath = route.linkPath;
      pkt.routeHopIndex = 0;
      return;
    }

    const lastNode = findLastReachableNode(nodes, links, pkt.currentNodeId, DEST_NODE_ID);
    if (lastNode !== pkt.currentNodeId) {
      const partial = findShortestPath(nodes, links, pkt.currentNodeId, lastNode);
      if (partial) {
        pkt.routeNodePath = partial.nodePath;
        pkt.routeLinkPath = partial.linkPath;
        pkt.routeHopIndex = 0;
        return;
      }
    }

    pkt.routeNodePath = [pkt.currentNodeId];
    pkt.routeLinkPath = [];
    pkt.routeHopIndex = 0;
  }

  public step(dtMs: number, nodes: readonly NetworkNode[], links: readonly NetworkLink[]): void {
    const activeRun = this.runId;
    const speedMult = GLOBAL_SPEED_MULTIPLIER[this.globalSpeed];
    const scaledDt = this.paused ? 0 : Math.min(dtMs, 50) * speedMult;

    // Decay timers, link heat, and node pulses
    const decay = Math.min(1, dtMs / 1000);
    for (const pkt of this.packets) {
      if (pkt.flashTimer > 0) pkt.flashTimer = Math.max(0, pkt.flashTimer - decay);
      if (pkt.lostTimer > 0) pkt.lostTimer = Math.max(0, pkt.lostTimer - decay);
    }
    for (const [id, heat] of this.linkHeat.entries()) {
      const next = Math.max(0, heat - decay * 0.65);
      if (next === 0) this.linkHeat.delete(id);
      else this.linkHeat.set(id, next);
    }
    for (const [id, pulse] of this.nodePulse.entries()) {
      const next = Math.max(0, pulse - decay * 2.2);
      if (next === 0) this.nodePulse.delete(id);
      else this.nodePulse.set(id, next);
    }

    // Video playback loop
    if (this.status === 'delivered' || this.status === 'partial' || this.status === 'sending') {
      const completedFrames = this.getCompletedVideoFrames();
      if (completedFrames.length > 0) {
        this.videoPlaybackTimerMs += dtMs;
        if (this.videoPlaybackTimerMs >= 260) {
          this.videoPlaybackTimerMs = 0;
          const nextIdx =
            (completedFrames.indexOf(this.activeVideoPlaybackFrame) + 1) % completedFrames.length;
          this.activeVideoPlaybackFrame = completedFrames[nextIdx];
        }
      }
    }

    if (this.status !== 'sending' || this.paused) {
      return;
    }

    this.simElapsedMs += scaledDt;
    const linkMap = new Map(links.map((l) => [l.id, l]));

    const linkLoad = new Map<string, number>();
    for (const pkt of this.packets) {
      if (pkt.runId === activeRun && pkt.state === 'traveling' && pkt.activeLinkId) {
        linkLoad.set(pkt.activeLinkId, (linkLoad.get(pkt.activeLinkId) ?? 0) + 1);
      }
    }

    // Handle retransmission of lost packets if a route exists
    const routeAvailable = findShortestPath(nodes, links, SOURCE_NODE_ID, DEST_NODE_ID);
    if (routeAvailable) {
      const toRetransmit: SimPacket[] = [];
      for (const pkt of this.packets) {
        if (
          pkt.runId === activeRun &&
          pkt.state === 'lost' &&
          !pkt.retransmitScheduled &&
          !this.arrivedBySeq.has(pkt.seq) &&
          pkt.lostTimer <= 0.35
        ) {
          pkt.retransmitScheduled = true;
          const clone = this.createPacket(activeRun, pkt.seq, pkt.total, pkt.kind, {
            textChunk: pkt.textChunk,
            pixels: pkt.pixels,
            blockSize: pkt.blockSize,
            frameIndex: pkt.frameIndex,
            isRetransmit: true,
            launchDelayMs: this.simElapsedMs + 120,
          });
          this.assignRouteFromCurrentNode(clone, nodes, links, false);
          toRetransmit.push(clone);
        }
      }
      if (toRetransmit.length > 0) {
        this.packets.push(...toRetransmit);
        this.rerouteCount += 1;
      }
    }

    for (const pkt of this.packets) {
      if (pkt.runId !== activeRun) continue;

      if (pkt.state === 'waiting') {
        if (this.simElapsedMs >= pkt.launchDelayMs) {
          pkt.state = 'peeling';
          pkt.peelProgress = this.reduceMotion ? 1 : 0;
        }
        continue;
      }

      if (pkt.state === 'peeling') {
        pkt.peelProgress = this.reduceMotion ? 1 : pkt.peelProgress + scaledDt / 260;
        if (pkt.peelProgress >= 1) {
          pkt.peelProgress = 1;
          pkt.state = 'queued';
          this.assignRouteFromCurrentNode(pkt, nodes, links, true);
        }
        continue;
      }

      if (pkt.state === 'queued') {
        if (pkt.currentNodeId === DEST_NODE_ID) {
          this.markArrived(pkt);
          continue;
        }

        const nextLinkId = pkt.routeLinkPath[pkt.routeHopIndex];
        const nextNodeId = pkt.routeNodePath[pkt.routeHopIndex + 1];
        if (!nextLinkId || !nextNodeId) {
          this.assignRouteFromCurrentNode(pkt, nodes, links, false);
          if (pkt.routeLinkPath.length === 0) {
            pkt.state = 'stuck';
          }
          continue;
        }

        const link = linkMap.get(nextLinkId);
        if (!link || link.state === 'off') {
          this.assignRouteFromCurrentNode(pkt, nodes, links, false);
          continue;
        }

        const cap = LINK_CAPACITY[link.state];
        const load = linkLoad.get(nextLinkId) ?? 0;
        if (load < cap) {
          pkt.state = 'traveling';
          pkt.activeLinkId = nextLinkId;
          pkt.targetNodeId = nextNodeId;
          pkt.edgeProgress = 0;
          linkLoad.set(nextLinkId, load + 1);
          this.linkHeat.set(nextLinkId, Math.min(1, (this.linkHeat.get(nextLinkId) ?? 0) + 0.35));
          this.nodePulse.set(pkt.currentNodeId, 1);
        }
        continue;
      }

      if (pkt.state === 'traveling') {
        const link = pkt.activeLinkId ? linkMap.get(pkt.activeLinkId) : undefined;
        if (!link || link.state === 'off') {
          pkt.state = 'lost';
          pkt.lostTimer = this.reduceMotion ? 0.2 : 0.75;
          pkt.lostLinkId = pkt.activeLinkId;
          pkt.lostFromId = pkt.currentNodeId;
          pkt.lostToId = pkt.targetNodeId;
          pkt.lostProgress = pkt.edgeProgress;
          pkt.activeLinkId = null;
          continue;
        }

        // Keep link warm while packet traverses
        this.linkHeat.set(link.id, Math.min(1, (this.linkHeat.get(link.id) ?? 0) + decay * 0.9));

        const cost = getLinkCost(link);
        const hopDurationMs = (this.reduceMotion ? 130 : 200) * cost;
        pkt.edgeProgress += scaledDt / Math.max(110, hopDurationMs);

        if (pkt.edgeProgress >= 1) {
          pkt.edgeProgress = 0;
          pkt.visitedLinks.push(link.id);
          pkt.currentNodeId = pkt.targetNodeId ?? pkt.currentNodeId;
          pkt.visitedNodes.push(pkt.currentNodeId);
          pkt.targetNodeId = null;
          pkt.activeLinkId = null;
          pkt.routeHopIndex += 1;
          this.nodePulse.set(pkt.currentNodeId, 1);

          if (pkt.currentNodeId === DEST_NODE_ID) {
            this.markArrived(pkt);
          } else {
            pkt.state = 'queued';
            const prevKey = pkt.routeLinkPath.join(',');
            this.assignRouteFromCurrentNode(pkt, nodes, links, false);
            if (pkt.routeLinkPath.join(',') !== prevKey && pkt.routeLinkPath.length > 0) {
              this.rerouteCount += 1;
            }
          }
        }
      }
    }

    // Check completion (wait for any scheduled retransmit or active packet)
    const missing = findMissingSequences(new Set(this.arrivedBySeq.keys()), this.totalPackets);
    const anyActive = this.packets.some(
      (p) =>
        p.state === 'waiting' ||
        p.state === 'peeling' ||
        p.state === 'queued' ||
        p.state === 'traveling' ||
        (p.state === 'lost' && !p.retransmitScheduled && routeAvailable !== null),
    );
    if (!anyActive && this.packets.length > 0) {
      const arrivedCount = this.arrivedBySeq.size;
      if (missing.length === 0 && arrivedCount === this.totalPackets) {
        this.status = 'delivered';
      } else if (arrivedCount > 0) {
        this.status = 'partial';
      } else {
        this.status = 'blocked';
      }
    }
  }

  private markArrived(pkt: SimPacket): void {
    pkt.state = 'arrived';
    pkt.flashTimer = this.reduceMotion ? 0 : 0.45;
    this.arrivedBySeq.set(pkt.seq, pkt);
  }

  public getCompletedVideoFrames(): number[] {
    const completed: number[] = [];
    for (let f = 0; f < 6; f++) {
      let ok = true;
      for (let b = 0; b < 4; b++) {
        if (!this.arrivedBySeq.has(f * 4 + b)) {
          ok = false;
          break;
        }
      }
      if (ok) completed.push(f);
    }
    return completed;
  }

  public getDeliveredPercent(): number {
    if (this.totalPackets === 0) return 0;
    return Math.round((this.arrivedBySeq.size / this.totalPackets) * 100);
  }

  /** Short status line, strictly max 6 words */
  public getStatusLine(): string {
    const secs = (this.simElapsedMs / 1000).toFixed(1);
    switch (this.status) {
      case 'idle':
        return this.activeRoute ? 'Ready to send' : 'No route';
      case 'sending':
        return this.paused ? 'Paused' : 'Sending...';
      case 'delivered':
        return `Delivered in ${secs}s (sim)`;
      case 'partial':
        return `Partial ${this.arrivedBySeq.size}/${this.totalPackets} (${secs}s sim)`;
      case 'blocked':
        return 'No route';
    }
  }
}
