import './style.css';
import { hitTestLink, hitTestPacket, renderMap } from './canvas/renderer';
import { renderDestScreen, renderSourceScreen } from './canvas/screens';
import { SpaceWelcomeRenderer } from './canvas/welcome';
import { cycleLinkState } from './network/routing';
import {
  applyRushHourScenario,
  applyStormScenario,
  createInitialLinks,
  createInitialNodes,
  resetLinks,
} from './network/topology';
import { LiveCameraManager } from './payloads/camera';
import {
  TEXT_PRESETS,
  type LivePhotoSize,
  type PayloadKind,
  type PhotoPreset,
  type PixelGrid,
  type TextPreset,
  type VideoPreset,
} from './payloads/payloads';
import {
  SimulationController,
  type GlobalSpeed,
  type PayloadConfig,
  type SimPacket,
} from './sim/controller';

const FAIR_IDLE_MS = 60_000;

class NetworkLabApp {
  private root: HTMLElement;
  private screen: 'welcome' | 'lab' = 'welcome';
  private nodes = createInitialNodes();
  private links = createInitialLinks();
  private raceLinks = createInitialLinks();
  private sim = new SimulationController();
  private raceSim = new SimulationController();
  private camera = new LiveCameraManager();
  private welcomeRenderer = new SpaceWelcomeRenderer();
  private welcomeCanvas: HTMLCanvasElement | null = null;
  private warpElapsedMs = -1;

  private payload: PayloadConfig = {
    kind: 'photo',
    text: TEXT_PRESETS.short,
    photoPreset: 'smiley',
    videoPreset: 'ball',
    livePhotoSize: 32,
    livePhotoGrid: null,
  };
  private textPreset: TextPreset = 'short';

  private raceMode = false;
  private followMode = false;
  private followPacketId: number | null = null;
  private selectedPacketId: number | null = null;
  private hoveredPacketId: number | null = null;
  private countdownMs = 0;

  private hoveredLinkId: string | null = null;
  private focusedLinkIndex = -1;
  private lastInteractionMs = performance.now();
  private lastFrameMs = performance.now();

  private mapCanvas: HTMLCanvasElement | null = null;
  private srcCanvas: HTMLCanvasElement | null = null;
  private dstCanvas: HTMLCanvasElement | null = null;
  private raceCanvas: HTMLCanvasElement | null = null;
  private statusEl: HTMLElement | null = null;
  private endBadgeEl: HTMLElement | null = null;
  private sendBtnEl: HTMLButtonElement | null = null;
  private pauseBtnEl: HTMLButtonElement | null = null;
  private idleCircleEl: SVGCircleElement | null = null;
  private anatomyEl: HTMLElement | null = null;
  private countdownEl: HTMLElement | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.sim.reduceMotion = Boolean(prefersReduced);
    this.raceSim.reduceMotion = Boolean(prefersReduced);
    this.sim.refreshPreviewRoute(this.nodes, this.links);
    this.raceSim.refreshPreviewRoute(this.nodes, this.raceLinks);

    this.bindGlobalEvents();
    this.renderUI();
    requestAnimationFrame(this.loop);
  }

  private markInteraction = (): void => {
    this.lastInteractionMs = performance.now();
  };

  private bindGlobalEvents(): void {
    window.addEventListener('pointerdown', this.markInteraction);
    window.addEventListener('keydown', (e) => {
      this.markInteraction();
      if (this.screen === 'welcome') {
        if ((e.key === 'Enter' || e.key === ' ') && document.activeElement?.id !== 'welcome-motion-btn') {
          e.preventDefault();
          this.handleStart();
        }
        return;
      }
      if (this.screen !== 'lab') return;

      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT') return;

      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        this.handleSend();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        this.handleReset();
      } else if (e.key === 'c' || e.key === 'C') {
        if (this.payload.kind === 'live-photo') {
          e.preventDefault();
          this.handleCaptureClick();
        }
      }
    });
  }

  private clearLivePhotoMemory(): void {
    this.camera.clearPhoto();
    this.payload.livePhotoGrid = null;
    this.countdownMs = 0;
  }

  private handleStart = (): void => {
    this.markInteraction();
    if (this.warpElapsedMs >= 0) return;

    if (this.sim.reduceMotion) {
      // Quick fade when Reduce Motion is enabled
      const el = this.root.querySelector('.welcome-screen');
      el?.classList.add('fading');
      window.setTimeout(() => this.enterLab(), 220);
      return;
    }

    // 0.8s smooth warp transition
    this.warpElapsedMs = 0;
  };

  private enterLab(): void {
    this.warpElapsedMs = -1;
    this.screen = 'lab';
    this.sim.cancelAll();
    this.raceSim.cancelAll();
    resetLinks(this.links);
    this.sim.refreshPreviewRoute(this.nodes, this.links);
    this.renderUI();
  }

  private handleSend = (): void => {
    this.markInteraction();
    const isFinished =
      this.sim.status === 'delivered' ||
      this.sim.status === 'partial' ||
      this.sim.status === 'blocked';

    // Try Again clears captured live photo for privacy
    if (isFinished && this.payload.kind === 'live-photo') {
      this.sim.cancelAll();
      this.raceSim.cancelAll();
      this.clearLivePhotoMemory();
      void this.camera.startCamera().then(() => this.renderUI());
      this.renderUI();
      return;
    }

    if (this.payload.kind === 'live-photo' && !this.payload.livePhotoGrid) {
      return;
    }

    this.followPacketId = null;
    this.selectedPacketId = null;
    this.sim.startSend(this.nodes, this.links, { ...this.payload });
    if (this.raceMode) {
      resetLinks(this.raceLinks);
      this.raceSim.startSend(this.nodes, this.raceLinks, { ...this.payload });
    } else {
      this.raceSim.cancelAll();
    }
    this.syncButtons();
  };

  private handleReset = (): void => {
    this.markInteraction();
    this.sim.cancelAll();
    this.raceSim.cancelAll();
    this.followPacketId = null;
    this.selectedPacketId = null;
    this.hoveredPacketId = null;
    this.clearLivePhotoMemory();
    resetLinks(this.links);
    this.sim.refreshPreviewRoute(this.nodes, this.links);
    this.renderUI();
  };

  private handleTogglePause = (): void => {
    this.markInteraction();
    if (this.sim.status !== 'sending') return;
    this.sim.paused = !this.sim.paused;
    this.raceSim.paused = this.sim.paused;
    this.syncButtons();
  };

  private handleCycleGlobalSpeed = (): void => {
    this.markInteraction();
    const order: GlobalSpeed[] = ['normal', 'slow', 'fast'];
    const idx = order.indexOf(this.sim.globalSpeed);
    const next = order[(idx + 1) % order.length];
    this.sim.globalSpeed = next;
    this.raceSim.globalSpeed = next;
    this.renderUI();
  };

  private handleScenario = (kind: 'storm' | 'rush' | 'normal'): void => {
    this.markInteraction();
    this.sim.cancelAll();
    this.raceSim.cancelAll();
    if (kind === 'storm') applyStormScenario(this.links);
    else if (kind === 'rush') applyRushHourScenario(this.links);
    else resetLinks(this.links);
    this.sim.refreshPreviewRoute(this.nodes, this.links);
    this.syncButtons();
  };

  private handleToggleReduceMotion = (): void => {
    this.markInteraction();
    const next = !this.sim.reduceMotion;
    this.sim.reduceMotion = next;
    this.raceSim.reduceMotion = next;
    this.renderUI();
  };

  private handleToggleFollow = (): void => {
    this.markInteraction();
    this.followMode = !this.followMode;
    if (!this.followMode) {
      this.followPacketId = null;
    }
    this.renderUI();
  };

  private handleToggleRace = (): void => {
    this.markInteraction();
    this.raceMode = !this.raceMode;
    this.sim.cancelAll();
    this.raceSim.cancelAll();
    this.renderUI();
  };

  private handleSelectPayloadKind = (kind: PayloadKind): void => {
    this.markInteraction();
    this.sim.cancelAll();
    this.raceSim.cancelAll();
    if (this.payload.kind === 'live-photo' && kind !== 'live-photo') {
      this.clearLivePhotoMemory();
    }
    this.payload.kind = kind;
    this.sim.refreshPreviewRoute(this.nodes, this.links);
    if (kind === 'live-photo' && !this.payload.livePhotoGrid) {
      void this.camera.startCamera().then(() => this.renderUI());
    }
    this.renderUI();
  };

  private handleCaptureClick = (): void => {
    this.markInteraction();
    if (this.countdownMs > 0) return;
    if (!this.camera.isLive) {
      void this.camera.startCamera().then(() => this.renderUI());
      return;
    }
    if (this.sim.reduceMotion) {
      this.finishCapture();
    } else {
      this.countdownMs = 3000;
    }
  };

  private finishCapture(): void {
    this.countdownMs = 0;
    const grid = this.camera.captureFrame(this.payload.livePhotoSize);
    if (grid) {
      this.payload.livePhotoGrid = grid;
    }
    this.renderUI();
  }

  private cycleLinkById(linkId: string): void {
    const link = this.links.find((l) => l.id === linkId);
    if (!link) return;
    link.state = cycleLinkState(link.state);
    this.sim.onTopologyChanged(this.nodes, this.links);
    this.syncButtons();
  }

  private renderUI(): void {
    if (this.screen === 'welcome') {
      this.mapCanvas = null;
      this.srcCanvas = null;
      this.dstCanvas = null;
      this.raceCanvas = null;
      this.root.innerHTML = `
        <main class="welcome-screen ${this.sim.reduceMotion ? 'reduce-motion' : ''}">
          <canvas id="welcome-canvas" class="welcome-canvas" aria-hidden="true"></canvas>
          <div class="welcome-content">
            <h1 class="welcome-title">How Data Travels</h1>
            <p class="welcome-kicker">A Live Network Simulator</p>
            <button id="start-btn" class="portal-start-btn" type="button">Start</button>
            <div class="welcome-payloads" aria-label="Payloads">
              <div class="welcome-payload-item">
                <span class="welcome-payload-icon">💬</span>
                <span>TEXT</span>
              </div>
              <div class="welcome-payload-item">
                <span class="welcome-payload-icon">🖼️</span>
                <span>PHOTO</span>
              </div>
              <div class="welcome-payload-item">
                <span class="welcome-payload-icon">🎬</span>
                <span>VIDEO</span>
              </div>
              <div class="welcome-payload-item">
                <span class="welcome-payload-icon">📷</span>
                <span>CAMERA</span>
              </div>
            </div>
          </div>
          <div class="welcome-corner-left">
            <span class="sim-tag">Simulation only</span>
          </div>
          <div class="welcome-corner-right">
            <button id="welcome-motion-btn" type="button" class="action-btn ${this.sim.reduceMotion ? 'active' : ''}">
              ${this.sim.reduceMotion ? '✓ Reduce Motion' : 'Reduce Motion'}
            </button>
          </div>
        </main>
      `;
      this.welcomeCanvas = this.root.querySelector('#welcome-canvas');
      this.root.querySelector('#start-btn')?.addEventListener('click', this.handleStart);
      this.root.querySelector('#welcome-motion-btn')?.addEventListener('click', this.handleToggleReduceMotion);
      return;
    }
    this.welcomeCanvas = null;

    this.root.innerHTML = `
      <main class="lab-screen">
        <header class="top-bar">
          <div class="payload-tabs" role="tablist" aria-label="Payload">
            <button type="button" class="payload-btn ${this.payload.kind === 'text' ? 'active' : ''}" data-kind="text">💬 TEXT</button>
            <button type="button" class="payload-btn ${this.payload.kind === 'photo' ? 'active' : ''}" data-kind="photo">🖼️ PHOTO</button>
            <button type="button" class="payload-btn ${this.payload.kind === 'video' ? 'active' : ''}" data-kind="video">🎬 VIDEO</button>
            <button type="button" class="payload-btn ${this.payload.kind === 'live-photo' ? 'active' : ''}" data-kind="live-photo">📷 LIVE PHOTO</button>
          </div>
          <div class="sub-options" id="sub-options"></div>
          <div class="top-right">
            <div class="status-line" id="status-line" aria-live="polite"></div>
            <span class="sim-tag">Simulation only</span>
            <svg class="idle-ring" viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="14" fill="none" stroke="#1e3a6d" stroke-width="4"></circle>
              <circle id="idle-circle" cx="18" cy="18" r="14" fill="none" stroke="#2ee6ff" stroke-width="4"
                stroke-dasharray="87.96" stroke-dashoffset="0" transform="rotate(-90 18 18)"></circle>
            </svg>
          </div>
        </header>

        <section class="lab-stage">
          <aside class="device-panel source-module">
            <div class="module-dish" aria-hidden="true">📡</div>
            <div class="device-label">Source</div>
            <div style="position:relative; width:100%; display:flex; justify-content:center;">
              <canvas id="src-canvas" class="screen-canvas" width="220" height="220" aria-label="Source screen"></canvas>
              <div id="countdown-overlay" class="countdown-overlay" hidden></div>
            </div>
            ${this.camera.isLive ? '<span class="cam-dot">● CAM</span>' : ''}
            <div class="launch-pad-base" aria-hidden="true"></div>
          </aside>

          <div class="map-wrap">
            <canvas id="map-canvas" class="map-canvas" tabindex="0" aria-label="Network map. Press arrow keys to select a link and Enter to change it."></canvas>
            <div id="packet-anatomy" class="packet-anatomy" hidden></div>
          </div>

          <aside class="device-panel dest-module">
            <div class="module-dish" aria-hidden="true">📡</div>
            <div class="device-label">Destination</div>
            ${
              this.raceMode
                ? `
              <div class="race-screens">
                <div class="race-col">
                  <span class="race-label">Edited</span>
                  <canvas id="dst-canvas" class="screen-canvas" width="160" height="160" aria-label="Edited network rebuild"></canvas>
                </div>
                <div class="race-col">
                  <span class="race-label">Normal</span>
                  <canvas id="race-canvas" class="screen-canvas" width="160" height="160" aria-label="Normal network rebuild"></canvas>
                </div>
              </div>
            `
                : `<canvas id="dst-canvas" class="screen-canvas" width="220" height="220" aria-label="Destination rebuild screen"></canvas>`
            }
            <div class="seq-slots" id="seq-slots" aria-hidden="true"></div>
            <div class="end-badge" id="end-badge"></div>
            <div class="docking-bay-base" aria-hidden="true"></div>
          </aside>
        </section>

        <footer class="bottom-bar">
          <div class="bar-group">
            <button id="send-btn" type="button" class="action-btn primary">▶ Send</button>
            <button id="pause-btn" type="button" class="action-btn">⏸ Pause</button>
            <button id="reset-btn" type="button" class="action-btn">↺ Reset</button>
            <button id="speed-btn" type="button" class="action-btn"></button>
          </div>

          <div class="bar-group">
            <button id="sc-storm" type="button" class="action-btn" aria-label="Storm">⛈️ Storm</button>
            <button id="sc-rush" type="button" class="action-btn" aria-label="Rush Hour">🐢 Rush Hour</button>
            <button id="sc-normal" type="button" class="action-btn" aria-label="Normal Day">☀️ Normal Day</button>
          </div>

          <div class="bar-group">
            <button id="follow-btn" type="button" class="action-btn ${this.followMode ? 'active' : ''}">🔍 Follow Packet</button>
            <button id="race-btn" type="button" class="action-btn ${this.raceMode ? 'active' : ''}">🏁 Race Mode</button>
            <button id="motion-btn" type="button" class="action-btn ${this.sim.reduceMotion ? 'active' : ''}">
              ${this.sim.reduceMotion ? '✓ Reduce Motion' : 'Reduce Motion'}
            </button>
          </div>
        </footer>
      </main>
    `;

    this.mapCanvas = this.root.querySelector('#map-canvas');
    this.srcCanvas = this.root.querySelector('#src-canvas');
    this.dstCanvas = this.root.querySelector('#dst-canvas');
    this.raceCanvas = this.root.querySelector('#race-canvas');
    this.statusEl = this.root.querySelector('#status-line');
    this.endBadgeEl = this.root.querySelector('#end-badge');
    this.sendBtnEl = this.root.querySelector('#send-btn');
    this.pauseBtnEl = this.root.querySelector('#pause-btn');
    this.idleCircleEl = this.root.querySelector('#idle-circle');
    this.anatomyEl = this.root.querySelector('#packet-anatomy');
    this.countdownEl = this.root.querySelector('#countdown-overlay');

    this.renderSubOptions();
    this.bindLabEvents();
    this.syncButtons();
  }

  private renderSubOptions(): void {
    const container = this.root.querySelector('#sub-options');
    if (!container) return;

    if (this.payload.kind === 'text') {
      container.innerHTML = `
        <button type="button" class="chip-btn ${this.textPreset === 'short' ? 'active' : ''}" data-text="short">Short</button>
        <button type="button" class="chip-btn ${this.textPreset === 'medium' ? 'active' : ''}" data-text="medium">Medium</button>
        <button type="button" class="chip-btn ${this.textPreset === 'long' ? 'active' : ''}" data-text="long">Long</button>
        <input id="demo-text" class="text-input" type="text" maxlength="60" value="${this.escapeHtml(this.payload.text)}" aria-label="Demo text" />
      `;
      container.querySelectorAll<HTMLButtonElement>('[data-text]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.markInteraction();
          const preset = btn.dataset.text as TextPreset;
          this.textPreset = preset;
          this.payload.text = TEXT_PRESETS[preset];
          this.sim.cancelAll();
          this.raceSim.cancelAll();
          this.sim.refreshPreviewRoute(this.nodes, this.links);
          this.renderUI();
        });
      });
      const input = container.querySelector<HTMLInputElement>('#demo-text');
      input?.addEventListener('input', () => {
        this.markInteraction();
        this.payload.text = input.value.slice(0, 60);
        this.sim.cancelAll();
        this.raceSim.cancelAll();
        this.sim.refreshPreviewRoute(this.nodes, this.links);
        this.syncButtons();
      });
    } else if (this.payload.kind === 'photo') {
      const photos: Array<{ id: PhotoPreset; label: string }> = [
        { id: 'smiley', label: '😊' },
        { id: 'heart', label: '❤️' },
        { id: 'rocket', label: '🚀' },
        { id: 'cat', label: '🐱' },
      ];
      container.innerHTML = photos
        .map(
          (p) =>
            `<button type="button" class="chip-btn ${this.payload.photoPreset === p.id ? 'active' : ''}" data-photo="${p.id}" aria-label="${p.id}">${p.label}</button>`,
        )
        .join('');
      container.querySelectorAll<HTMLButtonElement>('[data-photo]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.markInteraction();
          this.payload.photoPreset = btn.dataset.photo as PhotoPreset;
          this.sim.cancelAll();
          this.raceSim.cancelAll();
          this.sim.refreshPreviewRoute(this.nodes, this.links);
          this.renderUI();
        });
      });
    } else if (this.payload.kind === 'live-photo') {
      const sizes: LivePhotoSize[] = [16, 32, 48];
      container.innerHTML = `
        ${sizes
          .map(
            (s) =>
              `<button type="button" class="chip-btn ${this.payload.livePhotoSize === s ? 'active' : ''}" data-size="${s}">${s}×${s}</button>`,
          )
          .join('')}
        ${
          this.payload.livePhotoGrid
            ? `<button id="retake-btn" type="button" class="chip-btn">↺ Retake</button>`
            : `<button id="capture-btn" type="button" class="chip-btn active">📸 Capture</button>`
        }
        <button id="upload-btn" type="button" class="chip-btn">📁 Upload Image</button>
        <input id="upload-input" type="file" accept="image/*" hidden />
      `;
      container.querySelectorAll<HTMLButtonElement>('[data-size]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.markInteraction();
          this.payload.livePhotoSize = Number(btn.dataset.size) as LivePhotoSize;
          this.sim.cancelAll();
          this.raceSim.cancelAll();
          this.renderUI();
        });
      });
      container.querySelector('#capture-btn')?.addEventListener('click', this.handleCaptureClick);
      container.querySelector('#retake-btn')?.addEventListener('click', () => {
        this.markInteraction();
        this.sim.cancelAll();
        this.raceSim.cancelAll();
        this.clearLivePhotoMemory();
        void this.camera.startCamera().then(() => this.renderUI());
        this.renderUI();
      });
      const fileInput = container.querySelector<HTMLInputElement>('#upload-input');
      container.querySelector('#upload-btn')?.addEventListener('click', () => {
        this.markInteraction();
        fileInput?.click();
      });
      fileInput?.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        const grid = await this.camera.loadUploadedFile(file, this.payload.livePhotoSize);
        if (grid) {
          this.payload.livePhotoGrid = grid;
          this.renderUI();
        }
      });
    } else {
      const videos: Array<{ id: VideoPreset; label: string }> = [
        { id: 'ball', label: '🔴 Ball' },
        { id: 'star', label: '⭐ Star' },
      ];
      container.innerHTML = videos
        .map(
          (v) =>
            `<button type="button" class="chip-btn ${this.payload.videoPreset === v.id ? 'active' : ''}" data-video="${v.id}">${v.label}</button>`,
        )
        .join('');
      container.querySelectorAll<HTMLButtonElement>('[data-video]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.markInteraction();
          this.payload.videoPreset = btn.dataset.video as VideoPreset;
          this.sim.cancelAll();
          this.raceSim.cancelAll();
          this.sim.refreshPreviewRoute(this.nodes, this.links);
          this.renderUI();
        });
      });
    }
  }

  private bindLabEvents(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handleSelectPayloadKind(btn.dataset.kind as PayloadKind);
      });
    });

    this.sendBtnEl?.addEventListener('click', this.handleSend);
    this.pauseBtnEl?.addEventListener('click', this.handleTogglePause);
    this.root.querySelector('#reset-btn')?.addEventListener('click', this.handleReset);
    this.root.querySelector('#speed-btn')?.addEventListener('click', this.handleCycleGlobalSpeed);
    this.root.querySelector('#sc-storm')?.addEventListener('click', () => this.handleScenario('storm'));
    this.root.querySelector('#sc-rush')?.addEventListener('click', () => this.handleScenario('rush'));
    this.root.querySelector('#sc-normal')?.addEventListener('click', () => this.handleScenario('normal'));
    this.root.querySelector('#follow-btn')?.addEventListener('click', this.handleToggleFollow);
    this.root.querySelector('#race-btn')?.addEventListener('click', this.handleToggleRace);
    this.root.querySelector('#motion-btn')?.addEventListener('click', this.handleToggleReduceMotion);

    const canvas = this.mapCanvas;
    if (canvas) {
      canvas.addEventListener('pointermove', (e) => {
        const rect = canvas.getBoundingClientRect();
        const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const pkt = hitTestPacket(pt, this.nodes, this.links, this.sim, rect.width, rect.height);
        this.hoveredPacketId = pkt?.id ?? null;

        if (!pkt) {
          const hit = hitTestLink(pt, this.nodes, this.links, rect.width, rect.height);
          this.hoveredLinkId = hit?.id ?? null;
        } else {
          this.hoveredLinkId = null;
        }
      });
      canvas.addEventListener('pointerleave', () => {
        this.hoveredLinkId = null;
        this.hoveredPacketId = null;
      });
      canvas.addEventListener('click', (e) => {
        this.markInteraction();
        const rect = canvas.getBoundingClientRect();
        const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const pkt = hitTestPacket(pt, this.nodes, this.links, this.sim, rect.width, rect.height);
        if (pkt) {
          this.selectedPacketId = this.selectedPacketId === pkt.id ? null : pkt.id;
          if (this.followMode) {
            this.followPacketId = pkt.id;
          }
          return;
        }
        this.selectedPacketId = null;
        const hit = hitTestLink(pt, this.nodes, this.links, rect.width, rect.height);
        if (hit) {
          this.cycleLinkById(hit.id);
        }
      });
      canvas.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          this.focusedLinkIndex = (this.focusedLinkIndex + 1) % this.links.length;
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          this.focusedLinkIndex =
            (this.focusedLinkIndex - 1 + this.links.length) % this.links.length;
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (this.focusedLinkIndex < 0) this.focusedLinkIndex = 0;
          this.cycleLinkById(this.links[this.focusedLinkIndex].id);
        }
      });
      canvas.addEventListener('blur', () => {
        this.focusedLinkIndex = -1;
      });
    }
  }

  private syncButtons(): void {
    const speedBtn = this.root.querySelector<HTMLButtonElement>('#speed-btn');
    if (speedBtn) {
      speedBtn.textContent =
        this.sim.globalSpeed === 'slow'
          ? '🐢 0.25x'
          : this.sim.globalSpeed === 'fast'
            ? '⚡ 2x'
            : '▶ 1x';
    }

    if (this.sendBtnEl) {
      const finished =
        this.sim.status === 'delivered' ||
        this.sim.status === 'partial' ||
        this.sim.status === 'blocked';
      this.sendBtnEl.textContent = finished ? '↻ Try Again' : '▶ Send';
      this.sendBtnEl.disabled =
        !finished && this.payload.kind === 'live-photo' && !this.payload.livePhotoGrid;
    }

    if (this.pauseBtnEl) {
      this.pauseBtnEl.textContent = this.sim.paused ? '▶ Resume' : '⏸ Pause';
      this.pauseBtnEl.disabled = this.sim.status !== 'sending';
    }

    if (this.statusEl) {
      this.statusEl.textContent = this.sim.getStatusLine();
    }

    const slotsEl = this.root.querySelector('#seq-slots');
    if (slotsEl) {
      if (this.sim.totalPackets > 0) {
        const count = Math.min(24, this.sim.totalPackets);
        slotsEl.innerHTML = Array.from({ length: count }, (_, i) => {
          const filled = this.sim.arrivedBySeq.has(i);
          return `<span class="seq-slot ${filled ? 'filled' : ''}">${i + 1}</span>`;
        }).join('');
      } else {
        slotsEl.innerHTML = '';
      }
    }

    if (this.endBadgeEl) {
      const pct = this.sim.getDeliveredPercent();
      const circ = 2 * Math.PI * 15;
      const offset = circ * (1 - pct / 100);
      const ringColor =
        pct === 100 ? '#34d399' : pct > 0 ? '#f59e0b' : '#475569';

      if (this.sim.status === 'idle') {
        this.endBadgeEl.innerHTML = '';
      } else {
        const secs = (this.sim.simElapsedMs / 1000).toFixed(1);
        const raceSecs = (this.raceSim.simElapsedMs / 1000).toFixed(1);
        const isDone = this.sim.status !== 'sending';

        this.endBadgeEl.innerHTML = `
          <svg width="46" height="46" viewBox="0 0 40 40" aria-label="${pct}%">
            <circle cx="20" cy="20" r="15" fill="none" stroke="#1e293b" stroke-width="4"></circle>
            <circle cx="20" cy="20" r="15" fill="none" stroke="${ringColor}" stroke-width="4"
              stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"
              transform="rotate(-90 20 20)"></circle>
            <text x="20" y="21" text-anchor="middle" dominant-baseline="middle"
              fill="#f8fafc" font-size="10" font-weight="800">${pct}%</text>
          </svg>
          ${
            isDone
              ? `<div class="end-stats">
                  <span>${secs}s sim</span>
                  <span>${this.sim.rerouteCount} reroutes</span>
                  ${this.raceMode ? `<span>Normal: ${raceSecs}s</span>` : ''}
                </div>`
              : ''
          }
        `;
      }
    }
  }

  private renderPacketAnatomy(): void {
    if (!this.anatomyEl) return;
    const targetId = this.hoveredPacketId ?? this.selectedPacketId;
    const pkt: SimPacket | undefined =
      targetId !== null
        ? this.sim.packets.find((p) => p.id === targetId && p.runId === this.sim.runId)
        : undefined;

    if (!pkt || pkt.state === 'waiting' || pkt.state === 'arrived') {
      this.anatomyEl.hidden = true;
      return;
    }

    const fromNode = this.nodes.find((n) => n.id === pkt.currentNodeId)?.label ?? pkt.currentNodeId;
    const toNode =
      pkt.targetNodeId
        ? (this.nodes.find((n) => n.id === pkt.targetNodeId)?.label ?? pkt.targetNodeId)
        : '—';

    this.anatomyEl.hidden = false;
    this.anatomyEl.innerHTML = `
      <canvas class="anatomy-canvas" width="36" height="36"></canvas>
      <div class="anatomy-meta">
        <span>Packet #${pkt.seq + 1}/${pkt.total}</span>
        <span>From: ${fromNode}</span>
        <span>To: ${toNode}</span>
      </div>
    `;
    const c = this.anatomyEl.querySelector<HTMLCanvasElement>('.anatomy-canvas');
    const ctx = c?.getContext('2d');
    if (ctx && c) {
      if (pkt.kind === 'text') {
        ctx.fillStyle = '#09142b';
        ctx.fillRect(0, 0, 36, 36);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pkt.textChunk ?? '', 18, 18);
      } else if (pkt.pixels) {
        const dim = pkt.blockSize ?? 6;
        const cell = 36 / dim;
        for (let py = 0; py < dim; py++) {
          for (let px = 0; px < dim; px++) {
            ctx.fillStyle = pkt.pixels[py * dim + px] ?? '#0c162d';
            ctx.fillRect(px * cell, py * cell, Math.ceil(cell), Math.ceil(cell));
          }
        }
      }
    }
  }

  private loop = (nowMs: number): void => {
    const dtMs = nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;

    if (this.screen === 'welcome') {
      if (this.warpElapsedMs >= 0) {
        this.warpElapsedMs += dtMs;
        if (this.warpElapsedMs >= 800) {
          this.enterLab();
          requestAnimationFrame(this.loop);
          return;
        }
      }
      if (this.welcomeCanvas) {
        const rect = this.welcomeCanvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.max(1, Math.floor(rect.width * dpr));
        const targetH = Math.max(1, Math.floor(rect.height * dpr));
        if (this.welcomeCanvas.width !== targetW || this.welcomeCanvas.height !== targetH) {
          this.welcomeCanvas.width = targetW;
          this.welcomeCanvas.height = targetH;
        }
        const ctx = this.welcomeCanvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          const warpFrac = this.warpElapsedMs >= 0 ? Math.min(1, this.warpElapsedMs / 800) : 0;
          this.welcomeRenderer.render(
            ctx,
            rect.width,
            rect.height,
            nowMs,
            this.sim.reduceMotion,
            warpFrac,
          );
          ctx.restore();
        }
      }
      requestAnimationFrame(this.loop);
      return;
    }

    if (this.screen === 'lab') {
      // Fair mode: 60s idle auto-reset to Welcome + privacy cleanup
      const idleElapsed = nowMs - this.lastInteractionMs;
      if (idleElapsed >= FAIR_IDLE_MS) {
        this.sim.cancelAll();
        this.raceSim.cancelAll();
        this.clearLivePhotoMemory();
        resetLinks(this.links);
        this.screen = 'welcome';
        this.renderUI();
        requestAnimationFrame(this.loop);
        return;
      }

      if (this.idleCircleEl) {
        const frac = Math.max(0, 1 - idleElapsed / FAIR_IDLE_MS);
        const circ = 87.96;
        this.idleCircleEl.setAttribute('stroke-dashoffset', String(circ * (1 - frac)));
      }

      // Countdown ring for camera capture
      if (this.countdownMs > 0) {
        this.countdownMs = Math.max(0, this.countdownMs - dtMs);
        if (this.countdownEl) {
          const sec = Math.ceil(this.countdownMs / 1000);
          const frac = (this.countdownMs % 1000) / 1000;
          const circ = 2 * Math.PI * 24;
          this.countdownEl.hidden = false;
          this.countdownEl.innerHTML = `
            <svg width="70" height="70" viewBox="0 0 60 60">
              <circle cx="30" cy="30" r="24" fill="rgba(7,17,38,0.75)" stroke="#1e3a6d" stroke-width="5"></circle>
              <circle cx="30" cy="30" r="24" fill="none" stroke="#ffd93d" stroke-width="5"
                stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${(circ * (1 - frac)).toFixed(2)}"
                transform="rotate(-90 30 30)"></circle>
              <text x="30" y="32" text-anchor="middle" dominant-baseline="middle"
                fill="#f8fafc" font-size="22" font-weight="900">${sec}</text>
            </svg>
          `;
        }
        if (this.countdownMs === 0) {
          if (this.countdownEl) this.countdownEl.hidden = true;
          this.finishCapture();
        }
      } else if (this.countdownEl) {
        this.countdownEl.hidden = true;
      }

      const prevStatus = this.sim.status;
      const prevArrived = this.sim.arrivedBySeq.size;
      this.sim.step(dtMs, this.nodes, this.links);
      if (this.raceMode) {
        this.raceSim.step(dtMs, this.nodes, this.raceLinks);
      }

      // Pick a packet to follow if Follow Mode is active
      if (this.followMode && this.sim.status === 'sending') {
        const currentFollow = this.sim.packets.find(
          (p) =>
            p.id === this.followPacketId &&
            (p.state === 'traveling' || p.state === 'queued' || p.state === 'peeling'),
        );
        if (!currentFollow) {
          const candidate = this.sim.packets.find(
            (p) => p.state === 'traveling' || p.state === 'queued' || p.state === 'peeling',
          );
          this.followPacketId = candidate?.id ?? null;
        }
      } else if (!this.followMode) {
        this.followPacketId = null;
      }

      if (this.sim.status !== prevStatus || this.sim.arrivedBySeq.size !== prevArrived) {
        this.syncButtons();
      } else if (this.statusEl && this.sim.status === 'sending') {
        this.statusEl.textContent = this.sim.getStatusLine();
      }

      this.drawCanvases(nowMs);
      this.renderPacketAnatomy();
    }

    requestAnimationFrame(this.loop);
  };

  private drawCanvases(nowMs: number): void {
    if (this.mapCanvas) {
      const rect = this.mapCanvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));
      if (this.mapCanvas.width !== targetW || this.mapCanvas.height !== targetH) {
        this.mapCanvas.width = targetW;
        this.mapCanvas.height = targetH;
      }
      const ctx = this.mapCanvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.scale(dpr, dpr);
        const focusedLinkId =
          this.focusedLinkIndex >= 0 ? (this.links[this.focusedLinkIndex]?.id ?? null) : null;
        renderMap(ctx, rect.width, rect.height, this.nodes, this.links, this.sim, {
          hoveredLinkId: this.hoveredLinkId,
          focusedLinkId,
          followPacketId: this.followPacketId,
          selectedPacketId: this.selectedPacketId,
          nowMs,
        });
        ctx.restore();
      }
    }

    if (this.srcCanvas) {
      const ctx = this.srcCanvas.getContext('2d');
      if (ctx) {
        let livePreview: PixelGrid | null = null;
        if (this.payload.kind === 'live-photo' && !this.payload.livePhotoGrid && this.camera.isLive) {
          livePreview = this.camera.sampleLiveFrame(this.payload.livePhotoSize);
        }
        renderSourceScreen(
          ctx,
          this.srcCanvas.width,
          this.srcCanvas.height,
          this.payload,
          this.sim,
          nowMs,
          livePreview,
        );
      }
    }

    if (this.dstCanvas) {
      const ctx = this.dstCanvas.getContext('2d');
      if (ctx) {
        renderDestScreen(ctx, this.dstCanvas.width, this.dstCanvas.height, this.payload, this.sim);
      }
    }

    if (this.raceMode && this.raceCanvas) {
      const ctx = this.raceCanvas.getContext('2d');
      if (ctx) {
        renderDestScreen(
          ctx,
          this.raceCanvas.width,
          this.raceCanvas.height,
          this.payload,
          this.raceSim,
        );
      }
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

const appRoot = document.querySelector<HTMLElement>('#app');
if (appRoot) {
  new NetworkLabApp(appRoot);
}
