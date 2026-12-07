import { defaultSpaceTheme } from './theme';

const CRATE_PIXELS = [
  '#2ee6ff', '#38bdf8', '#a855f7',
  '#38bdf8', '#ffd93d', '#c084fc',
  '#a855f7', '#c084fc', '#2ee6ff',
];

export class SpaceWelcomeRenderer {
  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    nowMs: number,
    reduceMotion: boolean,
    warpProgress: number,
  ): void {
    defaultSpaceTheme.drawBackground(ctx, width, height, nowMs, reduceMotion);

    // Smooth 0.8s warp star-stretch overlay on Start
    if (warpProgress > 0 && !reduceMotion) {
      const cx = width * 0.5;
      const cy = height * 0.5;
      ctx.save();
      ctx.strokeStyle = `rgba(224, 242, 254, ${0.45 * warpProgress})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        const r1 = 55 + warpProgress * 40;
        const r2 = r1 + warpProgress * 170;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        ctx.stroke();
      }
      ctx.restore();
    }

    const tSec = reduceMotion ? 0 : nowMs / 1000;
    const home = { x: width * 0.13, y: height * 0.8 };
    const ctrl = { x: width * 0.45, y: height * 0.25 };
    const mothership = { x: width * 0.86, y: height * 0.2 };
    const station = this.sampleQuadBezier(home, ctrl, mothership, 0.5);

    // Glowing curved lane
    ctx.save();
    ctx.strokeStyle = 'rgba(46, 230, 255, 0.28)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(home.x, home.y);
    ctx.quadraticCurveTo(ctrl.x, ctrl.y, mothership.x, mothership.y);
    ctx.stroke();

    ctx.strokeStyle = '#2ee6ff';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 10]);
    ctx.lineDashOffset = reduceMotion ? 0 : -tSec * 28;
    ctx.beginPath();
    ctx.moveTo(home.x, home.y);
    ctx.quadraticCurveTo(ctrl.x, ctrl.y, mothership.x, mothership.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    this.drawHomePlanet(ctx, home.x, home.y);
    this.drawStation(ctx, station.x, station.y);

    // 8s intro loop: ship flies home -> station -> mothership, then pixels fill screen
    const cycle = reduceMotion ? 0.5 : (tSec / 8.0) % 1;
    const flyT = Math.min(1, cycle / 0.72);
    const fillCount =
      cycle <= 0.72 ? Math.floor(flyT * 3) : Math.min(9, 3 + Math.floor(((cycle - 0.72) / 0.28) * 7));

    this.drawMothership(ctx, mothership.x, mothership.y, fillCount);

    if (cycle < 0.78) {
      const shipPos = this.sampleQuadBezier(home, ctrl, mothership, flyT);
      const nextPos = this.sampleQuadBezier(home, ctrl, mothership, Math.min(1, flyT + 0.02));
      const angle = Math.atan2(nextPos.y - shipPos.y, nextPos.x - shipPos.x);
      this.drawTinyShip(ctx, shipPos.x, shipPos.y, angle);
    }
  }

  private sampleQuadBezier(
    p0: { x: number; y: number },
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    t: number,
  ): { x: number; y: number } {
    const inv = 1 - t;
    return {
      x: inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
      y: inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
    };
  }

  private drawHomePlanet(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    const r = 44;
    const grad = ctx.createRadialGradient(x - 14, y - 14, 6, x, y, r);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(0.6, '#1d4ed8');
    grad.addColorStop(1, '#0f172a');
    ctx.shadowColor = 'rgba(46, 230, 255, 0.4)';
    ctx.shadowBlur = 20;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(46, 230, 255, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, r + 16, 15, -0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawStation(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#0f2042';
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#2ee6ff';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawMothership(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    filledPixels: number,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = 'rgba(168, 85, 247, 0.45)';
    ctx.shadowBlur = 18;

    ctx.fillStyle = '#132247';
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-42, -26, 84, 52, 16);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#071126';
    ctx.strokeStyle = '#2ee6ff';
    ctx.lineWidth = 1.5;
    ctx.fillRect(-18, -18, 36, 36);
    ctx.strokeRect(-18, -18, 36, 36);

    const cell = 10;
    for (let i = 0; i < 9; i++) {
      const px = -15 + (i % 3) * cell;
      const py = -15 + Math.floor(i / 3) * cell;
      ctx.fillStyle = i < filledPixels ? CRATE_PIXELS[i] : 'rgba(148, 163, 184, 0.22)';
      ctx.fillRect(px, py, cell - 1, cell - 1);
    }
    ctx.restore();
  }

  private drawTinyShip(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    ctx.fillStyle = 'rgba(46, 230, 255, 0.65)';
    ctx.beginPath();
    ctx.arc(-14, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-10, -8);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffd93d';
    ctx.strokeStyle = '#071126';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-5, -5, 10, 10);
    ctx.strokeRect(-5, -5, 10, 10);
    ctx.restore();
  }
}
