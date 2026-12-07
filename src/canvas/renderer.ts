import { getLinkCost } from '../network/routing';
import type { NetworkLink, NetworkNode, NodeKind } from '../network/types';
import { DEST_NODE_ID } from '../network/topology';
import type { SimPacket, SimulationController } from '../sim/controller';
import { defaultSpaceTheme, type Point } from './theme';

export interface PacketScreenItem {
  packet: SimPacket;
  pos: Point;
}

const TRAIL_COLORS = [
  'rgba(46, 230, 255, 0.24)',
  'rgba(255, 217, 61, 0.22)',
  'rgba(52, 211, 153, 0.22)',
  'rgba(192, 132, 252, 0.22)',
];

export function nodeToCanvas(node: NetworkNode, width: number, height: number): Point {
  const padX = Math.max(62, width * 0.085);
  const padY = Math.max(52, height * 0.13);
  return {
    x: padX + node.x * (width - padX * 2),
    y: padY + node.y * (height - padY * 2),
  };
}

export function buildOrthogonalPoints(a: Point, b: Point): Point[] {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  if (dx < 4 || dy < 4) {
    return [a, b];
  }
  const midX = (a.x + b.x) * 0.5;
  return [a, { x: midX, y: a.y }, { x: midX, y: b.y }, b];
}

function drawRoundedPolyline(ctx: CanvasRenderingContext2D, pts: Point[], radius: number): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const d1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const d2 = Math.hypot(next.x - curr.x, next.y - curr.y);
    const r = Math.min(radius, d1 * 0.45, d2 * 0.45);
    ctx.arcTo(curr.x, curr.y, next.x, next.y, r);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

export function samplePolyline(pts: Point[], t: number): Point {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1) return pts[0];
  const clamped = Math.max(0, Math.min(1, t));

  const segLengths: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLengths.push(len);
    total += len;
  }
  if (total === 0) return pts[0];

  let targetDist = clamped * total;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (targetDist <= len || i === segLengths.length - 1) {
      const localT = len === 0 ? 0 : targetDist / len;
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * localT,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * localT,
      };
    }
    targetDist -= len;
  }
  return pts[pts.length - 1];
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function hitTestLink(
  p: Point,
  nodes: readonly NetworkNode[],
  links: readonly NetworkLink[],
  width: number,
  height: number,
): NetworkLink | null {
  const nodeMap = new Map(nodes.map((n) => [n.id, nodeToCanvas(n, width, height)]));
  let best: NetworkLink | null = null;
  let bestDist = 22;

  for (const link of links) {
    const pa = nodeMap.get(link.a);
    const pb = nodeMap.get(link.b);
    if (!pa || !pb) continue;
    const pts = buildOrthogonalPoints(pa, pb);
    for (let i = 0; i < pts.length - 1; i++) {
      const d = distToSegment(p, pts[i], pts[i + 1]);
      if (d < bestDist) {
        bestDist = d;
        best = link;
      }
    }
  }
  return best;
}

export function computePacketScreenPositions(
  nodes: readonly NetworkNode[],
  _links: readonly NetworkLink[],
  sim: SimulationController,
  width: number,
  height: number,
): PacketScreenItem[] {
  const nodePos = new Map(nodes.map((n) => [n.id, nodeToCanvas(n, width, height)]));
  const queuedByNode = new Map<string, number>();
  const items: PacketScreenItem[] = [];

  for (const pkt of sim.packets) {
    if (pkt.runId !== sim.runId || pkt.state === 'waiting' || pkt.state === 'arrived') {
      continue;
    }

    if (pkt.state === 'lost') {
      if (pkt.lostTimer > 0 && pkt.lostFromId && pkt.lostToId) {
        const pa = nodePos.get(pkt.lostFromId);
        const pb = nodePos.get(pkt.lostToId);
        if (pa && pb) {
          const pts = buildOrthogonalPoints(pa, pb);
          const pos = samplePolyline(pts, pkt.lostProgress);
          items.push({ packet: pkt, pos: { x: pos.x, y: pos.y + (0.75 - pkt.lostTimer) * 26 } });
        }
      }
      continue;
    }

    let pos: Point | null = null;
    if (pkt.state === 'peeling') {
      const srcPos = nodePos.get(pkt.currentNodeId);
      if (srcPos) {
        pos = {
          x: srcPos.x - 26 * (1 - pkt.peelProgress),
          y: srcPos.y - 18 * Math.sin(pkt.peelProgress * Math.PI),
        };
      }
    } else if (pkt.state === 'traveling' && pkt.activeLinkId && pkt.targetNodeId) {
      const pa = nodePos.get(pkt.currentNodeId);
      const pb = nodePos.get(pkt.targetNodeId);
      if (pa && pb) {
        const pts = buildOrthogonalPoints(pa, pb);
        pos = samplePolyline(pts, pkt.edgeProgress);
      }
    } else if (pkt.state === 'queued' || pkt.state === 'stuck') {
      const nPos = nodePos.get(pkt.currentNodeId);
      if (nPos) {
        const idx = queuedByNode.get(pkt.currentNodeId) ?? 0;
        queuedByNode.set(pkt.currentNodeId, idx + 1);
        const col = idx % 4;
        const row = Math.floor(idx / 4);
        pos = {
          x: nPos.x - 24 + col * 16,
          y: nPos.y + 36 + row * 16,
        };
      }
    }

    if (pos) {
      items.push({ packet: pkt, pos });
    }
  }
  return items;
}

export function hitTestPacket(
  p: Point,
  nodes: readonly NetworkNode[],
  links: readonly NetworkLink[],
  sim: SimulationController,
  width: number,
  height: number,
): SimPacket | null {
  const items = computePacketScreenPositions(nodes, links, sim, width, height);
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (Math.hypot(p.x - item.pos.x, p.y - item.pos.y) <= 18) {
      return item.packet;
    }
  }
  return null;
}

export interface RenderMapOptions {
  hoveredLinkId: string | null;
  focusedLinkId: string | null;
  followPacketId: number | null;
  selectedPacketId: number | null;
  nowMs: number;
}

export function renderMap(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  nodes: readonly NetworkNode[],
  links: readonly NetworkLink[],
  sim: SimulationController,
  opts: RenderMapOptions,
): void {
  ctx.clearRect(0, 0, width, height);

  // Offscreen-cached Space background
  defaultSpaceTheme.drawBackground(ctx, width, height, opts.nowMs, sim.reduceMotion);

  const nodePos = new Map(nodes.map((n) => [n.id, nodeToCanvas(n, width, height)]));
  const packetItems = computePacketScreenPositions(nodes, links, sim, width, height);

  // Optional Follow-Packet camera zoom
  ctx.save();
  if (opts.followPacketId !== null && !sim.reduceMotion) {
    const target = packetItems.find((item) => item.packet.id === opts.followPacketId);
    if (target) {
      const zoom = 1.85;
      ctx.translate(width / 2, height / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-target.pos.x, -target.pos.y);
    }
  }

  // Subtle dark translucent panel behind the circuit board tracks for readability
  ctx.save();
  ctx.fillStyle = 'rgba(6, 13, 31, 0.72)';
  ctx.strokeStyle = 'rgba(46, 230, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(18, 16, width - 36, height - 32, 16);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  const activeLinks = new Set<string>();
  for (const r of sim.activeRoutes) {
    for (const lid of r.linkPath) activeLinks.add(lid);
  }

  // Draw right-angle PCB-style tracks with rounded corners
  for (const link of links) {
    const pa = nodePos.get(link.a);
    const pb = nodePos.get(link.b);
    if (!pa || !pb) continue;

    const pts = buildOrthogonalPoints(pa, pb);
    const mid = samplePolyline(pts, 0.5);
    const isActive = activeLinks.has(link.id) && link.state !== 'off';
    const isHighlighted = link.id === opts.hoveredLinkId || link.id === opts.focusedLinkId;
    const heat = sim.linkHeat.get(link.id) ?? 0;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (link.state === 'off') {
      ctx.strokeStyle = isHighlighted ? 'rgba(255, 107, 129, 0.7)' : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 8]);
      drawRoundedPolyline(ctx, pts, 14);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#071126';
      ctx.beginPath();
      ctx.arc(mid.x, mid.y, 15, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#ff4d6d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(mid.x, mid.y, 13, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(mid.x - 5, mid.y - 5);
      ctx.lineTo(mid.x + 5, mid.y + 5);
      ctx.moveTo(mid.x + 5, mid.y - 5);
      ctx.lineTo(mid.x - 5, mid.y + 5);
      ctx.stroke();
    } else {
      const heatExtra = heat * 6;
      const baseWidth = (link.state === 'slow' ? 11 : link.state === 'fast' ? 6 : 7) + heatExtra;
      if (isActive || heat > 0.15) {
        ctx.shadowColor = heat > 0.4 ? '#ffd93d' : '#2ee6ff';
        ctx.shadowBlur = 10 + heat * 14;
      }

      if (isHighlighted) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = baseWidth + 6;
        drawRoundedPolyline(ctx, pts, 14);
        ctx.stroke();
      }

      if (link.state === 'slow') {
        ctx.strokeStyle = isActive ? '#f59e0b' : '#b45309';
      } else if (link.state === 'fast') {
        ctx.strokeStyle = isActive ? '#34d399' : '#059669';
      } else {
        ctx.strokeStyle = isActive ? '#2ee6ff' : '#264373';
      }

      ctx.lineWidth = baseWidth;
      drawRoundedPolyline(ctx, pts, 14);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Striped busy indicator (never color-only)
      if (heat > 0.25 && !sim.reduceMotion) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 10]);
        ctx.lineDashOffset = -(opts.nowMs / 35);
        drawRoundedPolyline(ctx, pts, 14);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (isActive && !sim.reduceMotion) {
        const pulseT = (opts.nowMs / 1400) % 1;
        const pulsePt = samplePolyline(pts, pulseT);
        ctx.fillStyle = '#e0faff';
        ctx.beginPath();
        ctx.arc(pulsePt.x, pulsePt.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      drawLinkBadge(ctx, mid, link, isActive);
    }
    ctx.restore();
  }

  // Journey trails after delivery
  if (sim.status === 'delivered' || sim.status === 'partial') {
    const seenPaths = new Set<string>();
    let colorIdx = 0;
    for (const pkt of sim.packets) {
      if (pkt.runId !== sim.runId || pkt.state !== 'arrived' || pkt.visitedNodes.length < 2) {
        continue;
      }
      const key = pkt.visitedNodes.join('->');
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);

      ctx.save();
      ctx.strokeStyle = TRAIL_COLORS[colorIdx % TRAIL_COLORS.length];
      ctx.lineWidth = 5;
      ctx.setLineDash([10, 6]);
      for (let i = 0; i < pkt.visitedNodes.length - 1; i++) {
        const pa = nodePos.get(pkt.visitedNodes[i]);
        const pb = nodePos.get(pkt.visitedNodes[i + 1]);
        if (!pa || !pb) continue;
        drawRoundedPolyline(ctx, buildOrthogonalPoints(pa, pb), 14);
        ctx.stroke();
      }
      ctx.restore();
      colorIdx++;
    }
  }

  // Queue counts for router chips
  const queueCounts = new Map<string, number>();
  for (const pkt of sim.packets) {
    if (pkt.runId === sim.runId && (pkt.state === 'queued' || pkt.state === 'stuck')) {
      queueCounts.set(pkt.currentNodeId, (queueCounts.get(pkt.currentNodeId) ?? 0) + 1);
    }
  }

  // Draw square train-car packet tiles
  for (const item of packetItems) {
    const pkt = item.packet;
    if (pkt.state === 'lost') {
      drawLostPacket(ctx, item.pos, pkt);
      continue;
    }

    if (pkt.state === 'traveling' && pkt.targetNodeId && !sim.reduceMotion) {
      const pa = nodePos.get(pkt.currentNodeId);
      const pb = nodePos.get(pkt.targetNodeId);
      if (pa && pb) {
        const pts = buildOrthogonalPoints(pa, pb);
        const tailT = Math.max(0, pkt.edgeProgress - 0.14);
        const tailPos = samplePolyline(pts, tailT);
        ctx.save();
        ctx.strokeStyle = pkt.isRetransmit ? 'rgba(255, 217, 61, 0.5)' : 'rgba(46, 230, 255, 0.45)';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailPos.x, tailPos.y);
        ctx.lineTo(item.pos.x, item.pos.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    const isSelected = pkt.id === opts.selectedPacketId || pkt.id === opts.followPacketId;
    drawPacketTile(ctx, item.pos, pkt, isSelected);
  }

  // Stop markers for stuck packets
  for (const [nodeId, count] of queueCounts.entries()) {
    const hasStuck = sim.packets.some(
      (p) => p.runId === sim.runId && p.currentNodeId === nodeId && p.state === 'stuck',
    );
    if (hasStuck && count > 0) {
      const nPos = nodePos.get(nodeId);
      if (nPos) {
        drawStopMarker(ctx, { x: nPos.x + 28, y: nPos.y - 26 });
      }
    }
  }

  // Draw nodes: larger Source & Destination modules + box-type router chips
  const activeNodes = new Set<string>();
  for (const r of sim.activeRoutes) {
    for (const nid of r.nodePath) activeNodes.add(nid);
  }
  for (const node of nodes) {
    const pos = nodePos.get(node.id);
    if (!pos) continue;
    const isOnActiveRoute = activeNodes.has(node.id);
    const pulse = sim.reduceMotion ? 0 : (sim.nodePulse.get(node.id) ?? 0);
    const qCount = queueCounts.get(node.id) ?? 0;
    if (node.kind === 'device') {
      drawSourceModule(ctx, pos, isOnActiveRoute, sim.status === 'sending', opts.nowMs, sim.reduceMotion);
    } else if (node.kind === 'destination') {
      const anyArrived = sim.arrivedBySeq.size > 0;
      drawDestinationModule(ctx, pos, isOnActiveRoute, anyArrived, opts.nowMs, sim.reduceMotion);
    } else {
      drawNodeChip(ctx, pos, node, isOnActiveRoute, pulse, qCount);
    }
  }

  // Soft sparkle burst on delivery
  if (sim.status === 'delivered') {
    const dstPos = nodePos.get(DEST_NODE_ID);
    if (dstPos) {
      defaultSpaceTheme.drawDeliverySparkle(ctx, dstPos, opts.nowMs, sim.reduceMotion);
    }
  }

  ctx.restore();
}

function drawSourceModule(
  ctx: CanvasRenderingContext2D,
  pos: Point,
  isActive: boolean,
  isSending: boolean,
  nowMs: number,
  reduceMotion: boolean,
): void {
  const w = 70;
  const h = 62;
  ctx.save();

  // Glowing launch-pad base
  ctx.fillStyle = '#0f254d';
  ctx.strokeStyle = isSending ? '#ffd93d' : '#2ee6ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pos.x - w / 2 - 6, pos.y + h / 2 - 4, w + 12, 10, 4);
  ctx.fill();
  ctx.stroke();

  // Antenna + satellite dish on top
  const dishAlpha = reduceMotion ? 0.8 : isSending ? 0.5 + 0.5 * Math.sin(nowMs / 240) : 0.4;
  ctx.strokeStyle = `rgba(46, 230, 255, ${dishAlpha})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pos.x, pos.y - h / 2);
  ctx.lineTo(pos.x, pos.y - h / 2 - 12);
  ctx.arc(pos.x, pos.y - h / 2 - 12, 7, Math.PI * 0.9, Math.PI * 2.1);
  ctx.stroke();

  // Box body
  ctx.fillStyle = '#0f2042';
  ctx.strokeStyle = isActive ? '#2ee6ff' : '#4769a8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(pos.x - w / 2, pos.y - h / 2, w, h, 10);
  ctx.fill();
  ctx.stroke();

  // Output port on right edge
  ctx.fillStyle = isSending ? '#ffd93d' : '#2ee6ff';
  ctx.fillRect(pos.x + w / 2 - 2, pos.y - 6, 7, 12);

  drawNodeIcon(ctx, pos.x, pos.y - 2, 'device', '#e0faff');

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('Source', pos.x, pos.y + h / 2 + 10);
  ctx.restore();
}

function drawDestinationModule(
  ctx: CanvasRenderingContext2D,
  pos: Point,
  isActive: boolean,
  hasArrivals: boolean,
  nowMs: number,
  reduceMotion: boolean,
): void {
  const w = 70;
  const h = 62;
  ctx.save();

  // Docking-bay base
  ctx.fillStyle = '#1e1b4b';
  ctx.strokeStyle = hasArrivals ? '#34d399' : '#c084fc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pos.x - w / 2 - 6, pos.y + h / 2 - 4, w + 12, 10, 4);
  ctx.fill();
  ctx.stroke();

  // Receiver dish on top
  const dishAlpha = reduceMotion ? 0.8 : hasArrivals ? 0.5 + 0.5 * Math.sin(nowMs / 260) : 0.4;
  ctx.strokeStyle = `rgba(192, 132, 252, ${dishAlpha})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pos.x, pos.y - h / 2);
  ctx.lineTo(pos.x, pos.y - h / 2 - 12);
  ctx.arc(pos.x, pos.y - h / 2 - 12, 7, Math.PI * 0.9, Math.PI * 2.1);
  ctx.stroke();

  // Box body
  ctx.fillStyle = '#0f2042';
  ctx.strokeStyle = isActive ? '#c084fc' : '#4769a8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(pos.x - w / 2, pos.y - h / 2, w, h, 10);
  ctx.fill();
  ctx.stroke();

  drawNodeIcon(ctx, pos.x, pos.y - 2, 'destination', '#e9d5ff');

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('Destination', pos.x, pos.y + h / 2 + 10);
  ctx.restore();
}

function drawLinkBadge(
  ctx: CanvasRenderingContext2D,
  mid: Point,
  link: NetworkLink,
  isActive: boolean,
): void {
  const cost = getLinkCost(link);
  const costLabel = Number.isInteger(cost) ? String(cost) : cost.toFixed(1);
  const hasIcon = link.state === 'slow' || link.state === 'fast';
  const badgeW = hasIcon ? 36 : 22;
  const badgeH = 20;

  ctx.fillStyle = '#0b1936';
  ctx.strokeStyle =
    link.state === 'slow'
      ? '#f59e0b'
      : link.state === 'fast'
        ? '#34d399'
        : isActive
          ? '#2ee6ff'
          : '#3b5998';
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.roundRect(mid.x - badgeW / 2, mid.y - badgeH / 2, badgeW, badgeH, 7);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (link.state === 'slow') {
    ctx.fillText(`🐢${costLabel}`, mid.x, mid.y + 0.5);
  } else if (link.state === 'fast') {
    ctx.fillText(`⚡${costLabel}`, mid.x, mid.y + 0.5);
  } else {
    ctx.fillText(costLabel, mid.x, mid.y + 0.5);
  }
}

function drawNodeChip(
  ctx: CanvasRenderingContext2D,
  pos: Point,
  node: NetworkNode,
  isActive: boolean,
  pulse: number,
  queueCount: number,
): void {
  const w = 50;
  const h = 46;

  ctx.save();
  const scale = 1 + pulse * 0.07;
  ctx.translate(pos.x, pos.y);
  ctx.scale(scale, scale);
  ctx.translate(-pos.x, -pos.y);

  // Chip pins
  ctx.fillStyle = isActive ? '#2ee6ff' : '#334e7d';
  for (let i = -1; i <= 1; i++) {
    ctx.fillRect(pos.x + i * 12 - 2, pos.y - h / 2 - 5, 4, 5);
    ctx.fillRect(pos.x + i * 12 - 2, pos.y + h / 2, 4, 5);
  }

  // Chip body
  ctx.fillStyle = '#0f2042';
  ctx.strokeStyle = pulse > 0.2 ? '#ffd93d' : isActive ? '#2ee6ff' : '#4769a8';
  ctx.lineWidth = isActive || pulse > 0.2 ? 3 : 2;
  if (isActive || pulse > 0.2) {
    ctx.shadowColor = pulse > 0.2 ? '#ffd93d' : '#2ee6ff';
    ctx.shadowBlur = 12;
  }
  ctx.beginPath();
  ctx.roundRect(pos.x - w / 2, pos.y - h / 2, w, h, 10);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  drawNodeIcon(ctx, pos.x, pos.y - 4, node.kind, isActive ? '#e0faff' : '#cbd5e1');

  if (queueCount > 0) {
    const maxDots = Math.min(6, queueCount);
    const barW = maxDots * 6 + 4;
    ctx.fillStyle = '#071126';
    ctx.strokeStyle = '#ffd93d';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(pos.x - barW / 2, pos.y - h / 2 - 17, barW, 10, 4);
    ctx.fill();
    ctx.stroke();
    for (let i = 0; i < maxDots; i++) {
      ctx.fillStyle = '#ffd93d';
      ctx.fillRect(pos.x - barW / 2 + 3 + i * 6, pos.y - h / 2 - 14, 4, 4);
    }
  }

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(node.label, pos.x, pos.y + h / 2 + 8);
  ctx.restore();
}

function drawNodeIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  kind: NodeKind,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;

  if (kind === 'device') {
    ctx.strokeRect(cx - 10, cy - 8, 20, 13);
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy + 8);
    ctx.lineTo(cx + 14, cy + 8);
    ctx.stroke();
  } else if (kind === 'destination') {
    ctx.strokeRect(cx - 11, cy - 9, 22, 15);
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 9);
    ctx.lineTo(cx + 5, cy + 9);
    ctx.moveTo(cx, cy + 6);
    ctx.lineTo(cx, cy + 9);
    ctx.stroke();
  } else if (kind === 'router') {
    ctx.strokeRect(cx - 10, cy - 2, 20, 9);
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy - 2);
    ctx.lineTo(cx - 6, cy - 10);
    ctx.moveTo(cx + 6, cy - 2);
    ctx.lineTo(cx + 6, cy - 10);
    ctx.stroke();
  } else if (kind === 'server') {
    ctx.strokeRect(cx - 9, cy - 10, 18, 8);
    ctx.strokeRect(cx - 9, cy + 1, 18, 8);
    ctx.fillRect(cx - 6, cy - 7, 3, 2);
    ctx.fillRect(cx - 6, cy + 4, 3, 2);
  } else {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx - 7, cy + 9);
    ctx.lineTo(cx + 7, cy + 9);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - 10, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPacketTile(
  ctx: CanvasRenderingContext2D,
  pos: Point,
  pkt: SimPacket,
  isSelected: boolean,
): void {
  const size = 24;
  const x = pos.x - size / 2;
  const y = pos.y - size / 2;

  ctx.save();
  ctx.fillStyle = '#0b1730';
  ctx.strokeStyle = isSelected
    ? '#ffffff'
    : pkt.state === 'stuck'
      ? '#ff4d6d'
      : pkt.isRetransmit
        ? '#ffd93d'
        : '#2ee6ff';
  ctx.lineWidth = isSelected ? 3 : 2;
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 4);
  ctx.fill();
  ctx.stroke();

  if (pkt.kind === 'text') {
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((pkt.textChunk ?? '').slice(0, 4), pos.x, pos.y + 1);
  } else if (pkt.pixels) {
    const dim = pkt.blockSize ?? (pkt.kind === 'photo' ? 6 : 8);
    const inner = size - 4;
    const cell = inner / dim;
    for (let py = 0; py < dim; py++) {
      for (let px = 0; px < dim; px++) {
        ctx.fillStyle = pkt.pixels[py * dim + px] ?? '#0c162d';
        ctx.fillRect(x + 2 + px * cell, y + 2 + py * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  ctx.fillStyle = pkt.isRetransmit ? '#ff8c24' : '#ffd93d';
  ctx.fillRect(x - 2, y - 6, 14, 9);
  ctx.fillStyle = '#071126';
  ctx.font = 'bold 8px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(pkt.seq + 1), x + 5, y - 1.5);
  ctx.restore();
}

function drawLostPacket(ctx: CanvasRenderingContext2D, pos: Point, pkt: SimPacket): void {
  const alpha = Math.max(0, Math.min(1, pkt.lostTimer / 0.75));
  ctx.save();
  ctx.globalAlpha = alpha;
  drawPacketTile(ctx, pos, pkt, false);
  ctx.strokeStyle = '#ff4d6d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(pos.x - 10, pos.y - 10);
  ctx.lineTo(pos.x + 10, pos.y + 10);
  ctx.moveTo(pos.x + 10, pos.y - 10);
  ctx.lineTo(pos.x - 10, pos.y + 10);
  ctx.stroke();
  ctx.restore();
}

function drawStopMarker(ctx: CanvasRenderingContext2D, pos: Point): void {
  ctx.save();
  ctx.fillStyle = '#ff4d6d';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', pos.x, pos.y + 0.5);
  ctx.restore();
}
