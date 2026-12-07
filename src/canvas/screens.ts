import {
  getLivePhotoBlockSize,
  getPhotoGrid,
  getVideoFrames,
  splitTextIntoPackets,
  type PixelGrid,
} from '../payloads/payloads';
import type { PayloadConfig, SimulationController } from '../sim/controller';

function drawPixelGrid(
  ctx: CanvasRenderingContext2D,
  grid: PixelGrid,
  size: number,
  x0: number,
  y0: number,
): void {
  const cell = size / grid.width;
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      ctx.fillStyle = grid.pixels[y * grid.width + x] ?? '#0c162d';
      ctx.fillRect(x0 + x * cell, y0 + y * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
}

export function renderSourceScreen(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  payload: PayloadConfig,
  sim: SimulationController,
  nowMs: number,
  livePreviewGrid: PixelGrid | null = null,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#09142b';
  ctx.fillRect(0, 0, width, height);

  if (payload.kind === 'text') {
    const chunks = splitTextIntoPackets(payload.text);
    const pad = 10;
    const cols = 4;
    const rows = Math.max(1, Math.ceil(chunks.length / cols));
    const cellW = (width - pad * 2) / cols;
    const cellH = Math.min(34, (height - pad * 2) / rows);
    const startY = (height - rows * cellH) / 2;

    chunks.forEach((chunk, seq) => {
      const col = seq % cols;
      const row = Math.floor(seq / cols);
      const x = pad + col * cellW;
      const y = startY + row * cellH;
      const pkt = sim.packets.find((p) => p.runId === sim.runId && p.seq === seq);
      const peeled = pkt && pkt.state !== 'waiting';

      ctx.fillStyle = peeled ? 'rgba(46, 230, 255, 0.08)' : 'rgba(46, 230, 255, 0.16)';
      ctx.strokeStyle = peeled ? 'rgba(46, 230, 255, 0.22)' : 'rgba(46, 230, 255, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
      ctx.strokeRect(x + 2, y + 2, cellW - 4, cellH - 4);

      ctx.fillStyle = peeled ? 'rgba(248, 250, 252, 0.25)' : '#f8fafc';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(chunk, x + cellW / 2, y + cellH / 2);
    });
    return;
  }

  const size = Math.min(width, height) - 16;
  const x0 = (width - size) / 2;
  const y0 = (height - size) / 2;

  if (payload.kind === 'photo' || payload.kind === 'live-photo') {
    const grid =
      payload.kind === 'photo'
        ? getPhotoGrid(payload.photoPreset)
        : livePreviewGrid ?? payload.livePhotoGrid;

    if (!grid) {
      // Empty camera frame placeholder
      ctx.strokeStyle = 'rgba(46, 230, 255, 0.35)';
      ctx.setLineDash([6, 6]);
      ctx.strokeRect(x0, y0, size, size);
      ctx.setLineDash([]);
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('📷', width / 2, height / 2);
      return;
    }

    drawPixelGrid(ctx, grid, size, x0, y0);

    const blockSize =
      payload.kind === 'photo' ? 6 : getLivePhotoBlockSize(payload.livePhotoSize);
    const cols = Math.floor(grid.width / blockSize);
    const blockPx = size / cols;
    const total = cols * cols;
    for (let seq = 0; seq < total; seq++) {
      const bx = (seq % cols) * blockPx;
      const by = Math.floor(seq / cols) * blockPx;
      const pkt = sim.packets.find((p) => p.runId === sim.runId && p.seq === seq);
      if (pkt && pkt.state !== 'waiting') {
        ctx.fillStyle = 'rgba(7, 17, 38, 0.72)';
        ctx.fillRect(x0 + bx, y0 + by, blockPx, blockPx);
      }
      ctx.strokeStyle = 'rgba(46, 230, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + bx, y0 + by, blockPx, blockPx);
    }
    return;
  }

  // Video source preview (loops 6 frames)
  const frames = getVideoFrames(payload.videoPreset);
  const frameIdx = sim.reduceMotion ? 0 : Math.floor(nowMs / 260) % frames.length;
  drawPixelGrid(ctx, frames[frameIdx], size, x0, y0);
  ctx.strokeStyle = 'rgba(46, 230, 255, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x0, y0, size, size);
}

export function renderDestScreen(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  payload: PayloadConfig,
  sim: SimulationController,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#09142b';
  ctx.fillRect(0, 0, width, height);

  if (sim.status === 'idle') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(10, 10, width - 20, height - 20);
    ctx.setLineDash([]);
    return;
  }

  if (payload.kind === 'text') {
    const chunks = splitTextIntoPackets(payload.text);
    const pad = 10;
    const cols = 4;
    const rows = Math.max(1, Math.ceil(chunks.length / cols));
    const cellW = (width - pad * 2) / cols;
    const cellH = Math.min(34, (height - pad * 2) / rows);
    const startY = (height - rows * cellH) / 2;

    chunks.forEach((origChunk, seq) => {
      const col = seq % cols;
      const row = Math.floor(seq / cols);
      const x = pad + col * cellW;
      const y = startY + row * cellH;
      const arrived = sim.arrivedBySeq.get(seq);

      if (arrived) {
        const flashAlpha = Math.min(0.55, arrived.flashTimer);
        ctx.fillStyle = `rgba(255, 217, 61, ${0.14 + flashAlpha})`;
        ctx.strokeStyle = arrived.flashTimer > 0 ? '#ffd93d' : '#2ee6ff';
      } else {
        ctx.fillStyle = 'rgba(100, 116, 139, 0.14)';
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      }

      ctx.lineWidth = 1.5;
      ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
      ctx.strokeRect(x + 2, y + 2, cellW - 4, cellH - 4);

      const display = arrived ? (arrived.textChunk ?? '') : '_'.repeat(origChunk.length);
      ctx.fillStyle = arrived ? '#f8fafc' : '#64748b';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(display, x + cellW / 2, y + cellH / 2);
    });
    return;
  }

  const size = Math.min(width, height) - 16;
  const x0 = (width - size) / 2;
  const y0 = (height - size) / 2;

  if (payload.kind === 'photo' || payload.kind === 'live-photo') {
    const dim = payload.kind === 'photo' ? 24 : sim.livePhotoDim;
    const blockSize =
      payload.kind === 'photo'
        ? 6
        : getLivePhotoBlockSize(dim === 16 ? 16 : dim === 48 ? 48 : 32);
    const cols = Math.floor(dim / blockSize);
    const total = cols * cols;
    const blockPx = size / cols;
    const cell = blockPx / blockSize;
    const pct = sim.getDeliveredPercent() / 100;

    // Progressive reveal: while incomplete, apply slight blur proportional to missing fraction
    const blurPx = sim.reduceMotion || pct >= 1 ? 0 : Math.max(0, (1 - pct) * 2.5);
    ctx.save();
    if (blurPx > 0.2) {
      ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
    }

    for (let seq = 0; seq < total; seq++) {
      const bx = x0 + (seq % cols) * blockPx;
      const by = y0 + Math.floor(seq / cols) * blockPx;
      const arrived = sim.arrivedBySeq.get(seq);

      if (arrived && arrived.pixels) {
        for (let py = 0; py < blockSize; py++) {
          for (let px = 0; px < blockSize; px++) {
            ctx.fillStyle = arrived.pixels[py * blockSize + px] ?? '#0c162d';
            ctx.fillRect(bx + px * cell, by + py * cell, Math.ceil(cell), Math.ceil(cell));
          }
        }
        if (arrived.flashTimer > 0) {
          ctx.fillStyle = `rgba(255, 217, 61, ${Math.min(0.45, arrived.flashTimer)})`;
          ctx.fillRect(bx, by, blockPx, blockPx);
        }
      } else {
        // Missing packet: empty gray hole
        const subStep = Math.max(2, Math.floor(blockSize / 2));
        const subCell = blockPx / subStep;
        for (let py = 0; py < subStep; py++) {
          for (let px = 0; px < subStep; px++) {
            ctx.fillStyle = (px + py) % 2 === 0 ? '#334155' : '#475569';
            ctx.fillRect(bx + px * subCell, by + py * subCell, Math.ceil(subCell), Math.ceil(subCell));
          }
        }
      }
      ctx.strokeStyle = 'rgba(46, 230, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, blockPx, blockPx);
    }
    ctx.restore();
    return;
  }

  // Video rebuild
  const completedFrames = sim.getCompletedVideoFrames();
  let frameToShow = 0;
  if (completedFrames.length > 0) {
    frameToShow = completedFrames.includes(sim.activeVideoPlaybackFrame)
      ? sim.activeVideoPlaybackFrame
      : completedFrames[0];
  } else {
    for (let f = 5; f >= 0; f--) {
      let any = false;
      for (let b = 0; b < 4; b++) {
        if (sim.arrivedBySeq.has(f * 4 + b)) any = true;
      }
      if (any) {
        frameToShow = f;
        break;
      }
    }
  }

  const blockPx = size / 2;
  const cell = blockPx / 8;
  for (let b = 0; b < 4; b++) {
    const seq = frameToShow * 4 + b;
    const bx = x0 + (b % 2) * blockPx;
    const by = y0 + Math.floor(b / 2) * blockPx;
    const arrived = sim.arrivedBySeq.get(seq);

    if (arrived && arrived.pixels) {
      for (let py = 0; py < 8; py++) {
        for (let px = 0; px < 8; px++) {
          ctx.fillStyle = arrived.pixels[py * 8 + px] ?? '#0c162d';
          ctx.fillRect(bx + px * cell, by + py * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
      if (arrived.flashTimer > 0) {
        ctx.fillStyle = `rgba(255, 217, 61, ${Math.min(0.45, arrived.flashTimer)})`;
        ctx.fillRect(bx, by, blockPx, blockPx);
      }
    } else {
      for (let py = 0; py < 8; py++) {
        for (let px = 0; px < 8; px++) {
          ctx.fillStyle = (px + py) % 2 === 0 ? '#334155' : '#475569';
          ctx.fillRect(bx + px * cell, by + py * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
    ctx.strokeStyle = 'rgba(46, 230, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, blockPx, blockPx);
  }
}
