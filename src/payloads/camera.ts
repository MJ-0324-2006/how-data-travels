import { rgbaToPixelGrid, type LivePhotoSize, type PixelGrid } from './payloads';

export class LiveCameraManager {
  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private scratchCanvas: HTMLCanvasElement | null = null;
  public isLive = false;
  public cameraError = false;
  public capturedGrid: PixelGrid | null = null;

  public async startCamera(): Promise<boolean> {
    this.stopCamera();
    this.cameraError = false;

    if (!navigator.mediaDevices?.getUserMedia) {
      this.cameraError = true;
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 320 } },
        audio: false,
      });
      this.stream = stream;
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      this.videoEl = video;
      this.isLive = true;
      return true;
    } catch {
      this.cameraError = true;
      this.stopCamera();
      return false;
    }
  }

  public stopCamera(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl = null;
    }
    this.isLive = false;
  }

  public clearPhoto(): void {
    this.stopCamera();
    this.capturedGrid = null;
    this.cameraError = false;
  }

  /** Samples the current live video frame into a `size x size` PixelGrid in memory only. */
  public sampleLiveFrame(size: LivePhotoSize): PixelGrid | null {
    if (!this.isLive || !this.videoEl || this.videoEl.readyState < 2) {
      return null;
    }
    return this.drawSourceToGrid(this.videoEl, this.videoEl.videoWidth, this.videoEl.videoHeight, size, true);
  }

  /** Captures the current live video frame into `capturedGrid` and immediately stops the camera. */
  public captureFrame(size: LivePhotoSize): PixelGrid | null {
    const grid = this.sampleLiveFrame(size);
    if (grid) {
      this.capturedGrid = grid;
    }
    this.stopCamera();
    return grid;
  }

  /** Loads an uploaded File in memory only (no storage, no network), pixelates it, and revokes the object URL. */
  public loadUploadedFile(file: File, size: LivePhotoSize): Promise<PixelGrid | null> {
    this.stopCamera();
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const grid = this.drawSourceToGrid(img, img.naturalWidth, img.naturalHeight, size, false);
        URL.revokeObjectURL(url);
        this.capturedGrid = grid;
        this.cameraError = false;
        resolve(grid);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  }

  private drawSourceToGrid(
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    size: LivePhotoSize,
    mirror: boolean,
  ): PixelGrid | null {
    if (srcW <= 0 || srcH <= 0) return null;
    if (!this.scratchCanvas) {
      this.scratchCanvas = document.createElement('canvas');
    }
    this.scratchCanvas.width = size;
    this.scratchCanvas.height = size;
    const ctx = this.scratchCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    // Center-crop square from source
    const side = Math.min(srcW, srcH);
    const sx = (srcW - side) / 2;
    const sy = (srcH - side) / 2;

    ctx.save();
    if (mirror) {
      ctx.translate(size, 0);
      ctx.scale(-1, 1);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);
    ctx.restore();

    const imgData = ctx.getImageData(0, 0, size, size);
    return rgbaToPixelGrid(imgData.data, size, size);
  }
}
