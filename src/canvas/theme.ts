import { getLinkCost } from '../network/routing';
import type { NetworkLink, NetworkNode } from '../network/types';
import type { SimPacket } from '../sim/controller';

export interface Point {
  x: number;
  y: number;
}

export interface LinkDrawContext {
  link: NetworkLink;
  a: Point;
  b: Point;
  ctrl: Point;
  isActive: boolean;
  isHighlighted: boolean;
  heat: number;
  nowMs: number;
  reduceMotion: boolean;
}

export interface NodeDrawContext {
  node: NetworkNode;
  pos: Point;
  isActive: boolean;
  pulse: number;
  queueCount: number;
  nowMs: number;
  reduceMotion: boolean;
}

export interface PacketDrawContext {
  packet: SimPacket;
  pos: Point;
  angle: number;
  isSelected: boolean;
  isWarping: boolean;
}

export interface MapTheme {
  id: string;
  colors: {
    bg: string;
    activeLane: string;
    retransmit: string;
    stuck: string;
    label: string;
  };
  drawBackground(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    nowMs: number,
    reduceMotion: boolean,
  ): void;
  drawLink(ctx: CanvasRenderingContext2D, info: LinkDrawContext): void;
  drawNode(ctx: CanvasRenderingContext2D, info: NodeDrawContext): void;
  drawPacket(ctx: CanvasRenderingContext2D, info: PacketDrawContext): void;
  drawLostPacket(ctx: CanvasRenderingContext2D, pos: Point, pkt: SimPacket): void;
  drawDeliverySparkle(
    ctx: CanvasRenderingContext2D,
    pos: Point,
    nowMs: number,
    reduceMotion: boolean,
  ): void;
}

export function getBezierControlPoint(a: Point, b: Point, linkId: string): Point {
  const mx = (a.x + b.x) * 0.5;
  const my = (a.y + b.y) * 0.5;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  // Deterministic curve direction from linkId hash
  let hash = 0;
  for (let i = 0; i < linkId.length; i++) {
    hash = (hash * 31 + linkId.charCodeAt(i)) | 0;
  }
  const sign = hash % 2 === 0 ? 1 : -1;
  const bow = Math.min(34, len * 0.16) * sign;
  return {
    x: mx + (-dy / len) * bow,
    y: my + (dx / len) * bow,
  };
}

export function sampleQuadBezier(a: Point, ctrl: Point, b: Point, t: number): Point {
  const u = Math.max(0, Math.min(1, t));
  const inv = 1 - u;
  return {
    x: inv * inv * a.x + 2 * inv * u * ctrl.x + u * u * b.x,
    y: inv * inv * a.y + 2 * inv * u * ctrl.y + u * u * b.y,
  };
}

export function bezierTangentAngle(a: Point, ctrl: Point, b: Point, t: number): number {
  const u = Math.max(0, Math.min(1, t));
  const dx = 2 * (1 - u) * (ctrl.x - a.x) + 2 * u * (b.x - ctrl.x);
  const dy = 2 * (1 - u) * (ctrl.y - a.y) + 2 * u * (b.y - ctrl.y);
  return Math.atan2(dy, dx);
}

interface StarSpec {
  x: number;
  y: number;
  r: number;
  layer: 0 | 1 | 2;
  alpha: number;
}

export class SpaceNetworkTheme implements MapTheme {
  public readonly id = 'space-network';
  public readonly colors = {
    bg: '#04091a',
    activeLane: '#2ee6ff',
    retransmit: '#ffd93d',
    stuck: '#ff4d6d',
    label: '#e2e8f0',
  };

  private bgCache: HTMLCanvasElement | null = null;
  private cachedW = 0;
  private cachedH = 0;
  private stars: StarSpec[] = [];

  constructor() {
    let seed = 1337;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let i = 0; i < 160; i++) {
      const layer = (i % 3) as 0 | 1 | 2;
      this.stars.push({
        x: rand(),
        y: rand(),
        r: layer === 0 ? 0.9 + rand() * 0.8 : layer === 1 ? 1.1 + rand() * 1.1 : 1.4 + rand() * 1.4,
        layer,
        alpha: 0.35 + rand() * 0.65,
      });
    }
  }

  private ensureBgCache(width: number, height: number): HTMLCanvasElement {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (this.bgCache && this.cachedW === w && this.cachedH === h) {
      return this.bgCache;
    }

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (ctx) {
      // Deep-space gradient sky
      const sky = ctx.createLinearGradient(0, 0, w, h);
      sky.addColorStop(0, '#030714');
      sky.addColorStop(0.55, '#08122b');
      sky.addColorStop(1, '#120a28');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Soft nebula clouds
      const neb1 = ctx.createRadialGradient(w * 0.22, h * 0.25, 10, w * 0.22, h * 0.25, w * 0.36);
      neb1.addColorStop(0, 'rgba(46, 230, 255, 0.11)');
      neb1.addColorStop(1, 'rgba(46, 230, 255, 0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, w, h);

      const neb2 = ctx.createRadialGradient(w * 0.78, h * 0.75, 10, w * 0.78, h * 0.75, w * 0.38);
      neb2.addColorStop(0, 'rgba(168, 85, 247, 0.13)');
      neb2.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, w, h);

      // Far depth-of-field star layer (cached)
      ctx.save();
      ctx.filter = 'blur(0.7px)';
      for (const s of this.stars) {
        if (s.layer !== 0) continue;
        ctx.fillStyle = `rgba(186, 230, 253, ${s.alpha * 0.65})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Faint orbit rings
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.5, w * 0.44, h * 0.38, -0.08, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.5, w * 0.28, h * 0.24, 0.12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Subtle vignette
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.72);
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(2, 4, 12, 0.52)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    this.bgCache = c;
    this.cachedW = w;
    this.cachedH = h;
    return c;
  }

  public drawBackground(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    nowMs: number,
    reduceMotion: boolean,
  ): void {
    const bg = this.ensureBgCache(width, height);
    ctx.drawImage(bg, 0, 0, width, height);

    const tSec = reduceMotion ? 0 : nowMs / 1000;

    // 2 live parallax star layers with gentle pan
    for (const s of this.stars) {
      if (s.layer === 0) continue;
      const speed = s.layer === 1 ? 3.5 : 7.5;
      const sx = (((s.x * width - tSec * speed) % width) + width) % width;
      const sy = s.y * height + Math.sin(tSec * 0.2 + s.x * 6) * (reduceMotion ? 0 : 1.5);
      ctx.fillStyle = `rgba(224, 242, 254, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Slow-drifting distant planets with rim light
    const d1 = Math.sin(tSec * 0.12) * 12;
    const d2 = Math.cos(tSec * 0.1) * 10;
    this.drawRimPlanet(ctx, width * 0.16 + d1, height * 0.16, 20, '#38bdf8', '#172554');
    this.drawRimPlanet(ctx, width * 0.84 - d2, height * 0.84, 26, '#c084fc', '#3b0764');

    // Occasional shooting star (every ~7s, disabled when Reduce Motion is on)
    if (!reduceMotion) {
      const cycle = tSec % 7.5;
      if (cycle < 0.75) {
        const p = cycle / 0.75;
        const sx = width * (0.2 + p * 0.45);
        const sy = height * (0.08 + p * 0.22);
        ctx.save();
        const grad = ctx.createLinearGradient(sx - 48, sy - 22, sx, sy);
        grad.addColorStop(0, 'rgba(46, 230, 255, 0)');
        grad.addColorStop(1, 'rgba(224, 242, 254, 0.85)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx - 48, sy - 22);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawRimPlanet(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    rim: string,
    core: string,
  ): void {
    ctx.save();
    ctx.globalAlpha = 0.6;
    const grad = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
    grad.addColorStop(0, rim);
    grad.addColorStop(0.55, core);
    grad.addColorStop(1, '#030714');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  public drawLink(ctx: CanvasRenderingContext2D, info: LinkDrawContext): void {
    const { link, a, b, ctrl, isActive, isHighlighted, heat, nowMs, reduceMotion } = info;
    const mid = sampleQuadBezier(a, ctrl, b, 0.5);

    ctx.save();
    ctx.lineCap = 'round';

    if (link.state === 'off') {
      // Cut lane: faint broken arc + asteroid field blocking the gap + X sign
      ctx.strokeStyle = isHighlighted ? 'rgba(255, 107, 129, 0.6)' : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 10]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(ctrl.x, ctrl.y, b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Asteroid rocks around midpoint
      this.drawAsteroidCluster(ctx, mid);

      // X sign
      ctx.fillStyle = '#070f24';
      ctx.strokeStyle = '#ff4d6d';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(mid.x, mid.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(mid.x - 4.5, mid.y - 4.5);
      ctx.lineTo(mid.x + 4.5, mid.y + 4.5);
      ctx.moveTo(mid.x + 4.5, mid.y - 4.5);
      ctx.lineTo(mid.x - 4.5, mid.y + 4.5);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const heatExtra = heat * 5;
    const baseWidth = (link.state === 'slow' ? 9 : link.state === 'fast' ? 5 : 6) + heatExtra;

    // Slow link: gravity well / dense nebula aura around midpoint
    if (link.state === 'slow') {
      const well = ctx.createRadialGradient(mid.x, mid.y, 4, mid.x, mid.y, 34);
      well.addColorStop(0, 'rgba(245, 158, 11, 0.34)');
      well.addColorStop(0.6, 'rgba(168, 85, 247, 0.16)');
      well.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = well;
      ctx.beginPath();
      ctx.arc(mid.x, mid.y, 34, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isHighlighted) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = baseWidth + 6;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(ctrl.x, ctrl.y, b.x, b.y);
      ctx.stroke();
    }

    if (isActive || heat > 0.15) {
      ctx.shadowColor =
        link.state === 'slow' ? '#f59e0b' : link.state === 'fast' ? '#38bdf8' : '#2ee6ff';
      ctx.shadowBlur = 12 + heat * 14;
    }

    ctx.strokeStyle =
      link.state === 'slow'
        ? isActive
          ? '#f59e0b'
          : '#92400e'
        : link.state === 'fast'
          ? isActive
            ? '#38bdf8'
            : '#0284c7'
          : isActive
            ? '#2ee6ff'
            : '#233f73';

    ctx.lineWidth = baseWidth;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(ctrl.x, ctrl.y, b.x, b.y);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Busy lane: thicker striped pattern (never color-only)
    if (heat > 0.25 && !reduceMotion) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 9]);
      ctx.lineDashOffset = -(nowMs / 35);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(ctrl.x, ctrl.y, b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Fast lane speed streaks or active route flowing light particles
    if ((isActive || link.state === 'fast') && !reduceMotion) {
      const count = link.state === 'fast' ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const t = ((nowMs / (link.state === 'fast' ? 950 : 1450)) + i * 0.5) % 1;
        const pt = sampleQuadBezier(a, ctrl, b, t);
        ctx.fillStyle = link.state === 'fast' ? '#bae6fd' : '#e0faff';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, link.state === 'fast' ? 3.5 : 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Cost marker
    const cost = getLinkCost(link);
    const costLabel = Number.isInteger(cost) ? String(cost) : cost.toFixed(1);
    const hasIcon = link.state === 'slow' || link.state === 'fast';
    const bw = hasIcon ? 36 : 22;
    const bh = 20;

    ctx.fillStyle = 'rgba(7, 15, 36, 0.9)';
    ctx.strokeStyle =
      link.state === 'slow'
        ? '#f59e0b'
        : link.state === 'fast'
          ? '#38bdf8'
          : isActive
            ? '#2ee6ff'
            : '#3b5998';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(mid.x - bw / 2, mid.y - bh / 2, bw, bh, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text =
      link.state === 'slow' ? `🐢${costLabel}` : link.state === 'fast' ? `⚡${costLabel}` : costLabel;
    ctx.fillText(text, mid.x, mid.y + 0.5);

    ctx.restore();
  }

  private drawAsteroidCluster(ctx: CanvasRenderingContext2D, mid: Point): void {
    const offsets = [
      { dx: -16, dy: -8, r: 6 },
      { dx: 15, dy: -6, r: 5 },
      { dx: -12, dy: 10, r: 5 },
      { dx: 14, dy: 9, r: 6 },
    ];
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    for (const o of offsets) {
      ctx.beginPath();
      ctx.moveTo(mid.x + o.dx - o.r, mid.y + o.dy);
      ctx.lineTo(mid.x + o.dx - o.r * 0.3, mid.y + o.dy - o.r * 0.9);
      ctx.lineTo(mid.x + o.dx + o.r * 0.8, mid.y + o.dy - o.r * 0.4);
      ctx.lineTo(mid.x + o.dx + o.r * 0.6, mid.y + o.dy + o.r * 0.8);
      ctx.lineTo(mid.x + o.dx - o.r * 0.5, mid.y + o.dy + o.r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  public drawNode(ctx: CanvasRenderingContext2D, info: NodeDrawContext): void {
    const { node, pos, isActive, pulse, queueCount, nowMs, reduceMotion } = info;
    ctx.save();
    const scale = 1 + (reduceMotion ? 0 : pulse * 0.08);
    ctx.translate(pos.x, pos.y);
    ctx.scale(scale, scale);

    if (node.kind === 'device') {
      // Home planet with atmosphere glow and lit launch pad
      const r = 27;
      ctx.shadowColor = '#2ee6ff';
      ctx.shadowBlur = isActive ? 22 : 12;
      const grad = ctx.createRadialGradient(-8, -8, 4, 0, 0, r);
      grad.addColorStop(0, '#38bdf8');
      grad.addColorStop(0.65, '#1d4ed8');
      grad.addColorStop(1, '#0f172a');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Lit launch pad on right rim
      ctx.fillStyle = '#0f2042';
      ctx.strokeStyle = '#ffd93d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(r - 8, -9, 13, 18, 4);
      ctx.fill();
      ctx.stroke();
    } else if (node.kind === 'destination') {
      // Giant ringed mothership / destination planet
      const r = 28;
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = isActive ? 24 : 14;
      const grad = ctx.createRadialGradient(-8, -8, 4, 0, 0, r);
      grad.addColorStop(0, '#c084fc');
      grad.addColorStop(0.6, '#4338ca');
      grad.addColorStop(1, '#0f172a');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Planet / mothership ring
      ctx.strokeStyle = isActive ? '#2ee6ff' : 'rgba(192, 132, 252, 0.7)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, r + 12, 10, -0.32, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Space station with rotating ring, docking bays, smooth beacon
      const r = 18;
      const rot = reduceMotion ? 0 : (nowMs / 3200) % (Math.PI * 2);

      // Rotating outer docking ring
      ctx.save();
      ctx.rotate(rot);
      ctx.strokeStyle = pulse > 0.2 ? '#ffd93d' : isActive ? '#2ee6ff' : '#4769a8';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([12, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Station core
      ctx.fillStyle = '#0f2042';
      ctx.strokeStyle = isActive ? '#2ee6ff' : '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r - 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Smooth beacon
      const beaconAlpha = reduceMotion ? 0.8 : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(nowMs / 500));
      ctx.fillStyle = `rgba(46, 230, 255, ${beaconAlpha})`;
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Visible docking queue bar above node
    if (queueCount > 0) {
      const maxDots = Math.min(6, queueCount);
      const barW = maxDots * 6 + 6;
      ctx.fillStyle = 'rgba(7, 15, 36, 0.9)';
      ctx.strokeStyle = '#ffd93d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-barW / 2, -42, barW, 10, 4);
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < maxDots; i++) {
        ctx.fillStyle = '#ffd93d';
        ctx.fillRect(-barW / 2 + 4 + i * 6, -39, 4, 4);
      }
    }

    // Large readable node label
    ctx.fillStyle = this.colors.label;
    ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(node.label, 0, 34);
    ctx.restore();
  }

  public drawPacket(ctx: CanvasRenderingContext2D, info: PacketDrawContext): void {
    const { packet: pkt, pos, angle, isSelected, isWarping } = info;
    ctx.save();
    ctx.translate(pos.x, pos.y);

    // Tiny ship silhouette rotated along lane direction
    ctx.save();
    ctx.rotate(angle);
    if (isWarping) {
      ctx.scale(1.35, 0.82);
    }

    // Engine glow
    ctx.fillStyle = pkt.isRetransmit ? 'rgba(255, 217, 61, 0.8)' : 'rgba(46, 230, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(-13, 0, isWarping ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();

    // Ship hull
    ctx.fillStyle = '#e2e8f0';
    ctx.strokeStyle = isSelected ? '#ffffff' : pkt.state === 'stuck' ? '#ff4d6d' : '#2ee6ff';
    ctx.lineWidth = isSelected ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-10, -8);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Carried pixel/text crate
    const crateSize = 16;
    const cx = -crateSize / 2;
    const cy = -crateSize / 2;
    ctx.fillStyle = '#0b1730';
    ctx.strokeStyle = isSelected ? '#ffffff' : pkt.isRetransmit ? '#ffd93d' : '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.fillRect(cx, cy, crateSize, crateSize);
    ctx.strokeRect(cx, cy, crateSize, crateSize);

    if (pkt.kind === 'text') {
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((pkt.textChunk ?? '').slice(0, 3), 0, 0.5);
    } else if (pkt.pixels) {
      const dim = pkt.blockSize ?? (pkt.kind === 'photo' ? 6 : 8);
      const inner = crateSize - 2;
      const cell = inner / dim;
      for (let py = 0; py < dim; py++) {
        for (let px = 0; px < dim; px++) {
          ctx.fillStyle = pkt.pixels[py * dim + px] ?? '#0c162d';
          ctx.fillRect(cx + 1 + px * cell, cy + 1 + py * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }

    // Tiny sequence number badge
    ctx.fillStyle = pkt.isRetransmit ? '#ff8c24' : '#ffd93d';
    ctx.fillRect(cx - 2, cy - 8, 13, 8);
    ctx.fillStyle = '#071126';
    ctx.font = 'bold 7.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(pkt.seq + 1), cx + 4.5, cy - 4);

    ctx.restore();
  }

  public drawLostPacket(ctx: CanvasRenderingContext2D, pos: Point, pkt: SimPacket): void {
    const alpha = Math.max(0, Math.min(1, pkt.lostTimer / 0.75));
    ctx.save();
    ctx.globalAlpha = alpha;
    this.drawPacket(ctx, { packet: pkt, pos, angle: 0, isSelected: false, isWarping: false });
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

  public drawDeliverySparkle(
    ctx: CanvasRenderingContext2D,
    pos: Point,
    nowMs: number,
    reduceMotion: boolean,
  ): void {
    if (reduceMotion) return;
    ctx.save();
    const t = (nowMs / 1600) % 1;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + t * 0.6;
      const r = 34 + Math.sin(t * Math.PI) * 14;
      const sx = pos.x + Math.cos(a) * r;
      const sy = pos.y + Math.sin(a) * r;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(46, 230, 255, 0.7)' : 'rgba(255, 217, 61, 0.7)';
      ctx.beginPath();
      ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export const defaultSpaceTheme: MapTheme = new SpaceNetworkTheme();
