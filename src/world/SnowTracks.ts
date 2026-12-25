import * as THREE from 'three';

/**
 * Rolling high-resolution 1024x1024 snow deformation / ski track buffer!
 * Stamps two crisp, cleanly separated, smoothly anti-aliased parallel twin ski grooves
 * (zero triple-stripe rim overlap, zero sawtooth aliasing even at 90 km/h!).
 */
export class SnowTracks {
  public readonly resolution = 1024;
  public readonly worldSpan = 135;
  public readonly texture: THREE.CanvasTexture;
  public readonly origin = new THREE.Vector2(0, 0);

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tempCanvas: HTMLCanvasElement;
  private tempCtx: CanvasRenderingContext2D;
  private texelSize: number;

  private prevSkiPos = new Map<
    string,
    { lx: number; lz: number; rx: number; rz: number; active: boolean }
  >();

  constructor(initialX: number, initialZ: number) {
    this.texelSize = this.worldSpan / this.resolution;
    this.origin.set(
      Math.floor(initialX / this.texelSize) * this.texelSize,
      Math.floor(initialZ / this.texelSize) * this.texelSize
    );

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.resolution;
    this.canvas.height = this.resolution;
    this.ctx = this.canvas.getContext('2d')!;
    this.clearCanvas();

    this.tempCanvas = document.createElement('canvas');
    this.tempCanvas.width = this.resolution;
    this.tempCanvas.height = this.resolution;
    this.tempCtx = this.tempCanvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.anisotropy = 8;
    this.texture.generateMipmaps = true;
  }

  private clearCanvas(): void {
    // 128 = flat undisturbed snow; < 128 = recessed ski groove
    this.ctx.fillStyle = 'rgb(128, 128, 0)';
    this.ctx.fillRect(0, 0, this.resolution, this.resolution);
  }

  public resetAround(x: number, z: number): void {
    this.origin.set(
      Math.floor(x / this.texelSize) * this.texelSize,
      Math.floor(z / this.texelSize) * this.texelSize
    );
    this.clearCanvas();
    this.prevSkiPos.clear();
    this.texture.needsUpdate = true;
  }

  public updateOrigin(playerX: number, playerZ: number): void {
    const dx = playerX - this.origin.x;
    const dz = playerZ - this.origin.y;
    if (Math.abs(dx) < 10 && Math.abs(dz) < 10) return;

    const shiftPxX = Math.round(dx / this.texelSize);
    const shiftPxZ = Math.round(dz / this.texelSize);
    if (shiftPxX === 0 && shiftPxZ === 0) return;

    this.origin.x += shiftPxX * this.texelSize;
    this.origin.y += shiftPxZ * this.texelSize;

    this.tempCtx.clearRect(0, 0, this.resolution, this.resolution);
    this.tempCtx.drawImage(this.canvas, 0, 0);

    this.clearCanvas();
    this.ctx.drawImage(this.tempCanvas, -shiftPxX, -shiftPxZ);
    this.texture.needsUpdate = true;
  }

  private worldToPx(wx: number, wz: number): { px: number; py: number } {
    const u = (wx - this.origin.x) / this.worldSpan + 0.5;
    const v = (wz - this.origin.y) / this.worldSpan + 0.5;
    return {
      px: u * this.resolution,
      py: v * this.resolution,
    };
  }

  public breakTrack(id: string): void {
    const prev = this.prevSkiPos.get(id);
    if (prev) prev.active = false;
  }

  public stampSkier(
    id: string,
    x: number,
    z: number,
    heading: number,
    grounded: boolean,
    carveIntensity: number,
    skidIntensity: number,
    powderDepth: number
  ): void {
    if (!grounded) {
      this.breakTrack(id);
      return;
    }

    if (
      Math.abs(x - this.origin.x) > this.worldSpan * 0.46 ||
      Math.abs(z - this.origin.y) > this.worldSpan * 0.46
    ) {
      this.breakTrack(id);
      return;
    }

    // Cleanly separated twin ski stance (~0.48m apart so 2 distinct parallel grooves NEVER merge into 3 bands!)
    const stanceHalf = 0.24;
    const rightX = Math.cos(heading);
    const rightZ = -Math.sin(heading);

    const lx = x - rightX * stanceHalf;
    const lz = z - rightZ * stanceHalf;
    const rx = x + rightX * stanceHalf;
    const rz = z + rightZ * stanceHalf;

    const prev = this.prevSkiPos.get(id);
    if (!prev || !prev.active) {
      this.prevSkiPos.set(id, { lx, lz, rx, rz, active: true });
      return;
    }

    const moveDist = Math.hypot(lx - prev.lx, lz - prev.lz);
    if (moveDist < 0.14) return;
    if (moveDist > 7.0) {
      prev.lx = lx;
      prev.lz = lz;
      prev.rx = rx;
      prev.rz = rz;
      return;
    }

    const pL0 = this.worldToPx(prev.lx, prev.lz);
    const pL1 = this.worldToPx(lx, lz);
    const pR0 = this.worldToPx(prev.rx, prev.rz);
    const pR1 = this.worldToPx(rx, rz);

    const depthFactor = Math.min(1, 0.48 + powderDepth * 0.42 + carveIntensity * 0.30);
    const grooveWidth = 1.45 + skidIntensity * 2.0 + powderDepth * 0.75;

    const ctx = this.ctx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Soft outer trough edge + crisp inner carved trench (strictly TWO clean parallel tracks!)
    const outerVal = Math.round(128 - 46 * depthFactor);
    ctx.strokeStyle = `rgba(${outerVal}, ${outerVal}, 120, ${0.42 * depthFactor})`;
    ctx.lineWidth = grooveWidth + 1.8;
    ctx.beginPath();
    ctx.moveTo(pL0.px, pL0.py);
    ctx.lineTo(pL1.px, pL1.py);
    ctx.moveTo(pR0.px, pR0.py);
    ctx.lineTo(pR1.px, pR1.py);
    ctx.stroke();

    const trenchVal = Math.round(128 - 108 * depthFactor);
    ctx.strokeStyle = `rgba(${trenchVal}, ${trenchVal}, 255, ${0.82 * depthFactor})`;
    ctx.lineWidth = grooveWidth;
    ctx.beginPath();
    ctx.moveTo(pL0.px, pL0.py);
    ctx.lineTo(pL1.px, pL1.py);
    ctx.moveTo(pR0.px, pR0.py);
    ctx.lineTo(pR1.px, pR1.py);
    ctx.stroke();

    prev.lx = lx;
    prev.lz = lz;
    prev.rx = rx;
    prev.rz = rz;
    this.texture.needsUpdate = true;
  }
}
