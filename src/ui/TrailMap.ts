import type { RaceLiveState, RunDefinition, SkierSnapshot, WeatherId } from '../types';
import { LIFTS, MountainData, RUNS, WORLD_HALF_SIZE, WORLD_SIZE } from '../world/MountainData';
import { WEATHER_ORDER, WEATHER_PRESETS } from '../world/Atmosphere';

export interface TrailMapCallbacks {
  onSelectWeather: (id: WeatherId) => void;
  onDropAtRun: (run: RunDefinition) => void;
  onBoardLift: (liftId: string) => void;
  onToggleAudio: () => boolean;
}

/**
 * Interactive Swiss-style Alpine Piste Map + Weather & Controls Panel (M or Esc).
 * Displays contour-shaded mountain topography, all 10 color-coded runs, all 3 chairlifts,
 * live player & AI skier dots, personal best race records, weather switcher, and full keyboard + controller guide.
 */
export class TrailMap {
  public isOpen = false;
  private modal: HTMLDivElement;
  private mapCanvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private baseMapCanvas: HTMLCanvasElement;
  private weatherContainer: HTMLDivElement;
  private raceSummaryEl: HTMLDivElement;
  private muteBtn: HTMLButtonElement;

  constructor(
    root: HTMLElement,
    private mountain: MountainData,
    private callbacks: TrailMapCallbacks
  ) {
    this.modal = document.createElement('div');
    this.modal.className = 'overlay-modal';
    this.modal.id = 'trail-map-modal';

    this.modal.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <div>
            <div class="modal-title">ALPENLINE · MOUNTAIN GUIDE</div>
            <div class="modal-sub">One continuous open peak · 10 runs · 3 working chairlifts · Terrain Park · 2 Race Courses</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="btn-ghost" id="btn-toggle-audio" type="button">Sound: On</button>
            <button class="btn-ghost" id="btn-close-map" type="button">Resume [M / Esc]</button>
          </div>
        </div>

        <div class="map-grid">
          <div class="map-canvas-wrap">
            <canvas id="trail-map-canvas" width="520" height="520"></canvas>
          </div>

          <div class="map-sidebar">
            <div>
              <div class="section-label">Lighting & Weather [V]</div>
              <div class="weather-pills" id="map-weather-pills"></div>
            </div>

            <div>
              <div class="section-label">10 Named Runs (click to start at trailhead)</div>
              <div class="run-list" id="map-run-list"></div>
            </div>

            <div>
              <div class="section-label">3 Chairlifts & Race Records</div>
              <div id="map-lifts-races" style="font-size:12px;color:var(--text-muted);line-height:1.6;"></div>
            </div>
          </div>
        </div>

        <div style="border-top:1px solid rgba(255,255,255,0.1);padding-top:14px;">
          <div class="section-label">Controls — Keyboard & Gamepad Controller</div>
          <div class="controls-grid">
            <div>
              <strong>Keyboard:</strong><br/>
              <span class="kbd">A</span><span class="kbd">D</span> / Arrows: Carve & Mid-Air Spin<br/>
              <span class="kbd">W</span> Tuck / Frontflip · <span class="kbd">S</span> Brake-Slash / Backflip<br/>
              <span class="kbd">Space</span> Hold Crouch & Release to Jump / Pop<br/>
              <span class="kbd">Q</span><span class="kbd">E</span><span class="kbd">Shift</span><span class="kbd">Z</span><span class="kbd">X</span> Grabs · <span class="kbd">F</span> Board/Unload Lift · <span class="kbd">T</span> Lift 4.5×<br/>
              <span class="kbd">C</span> Camera · <span class="kbd">V</span> Weather · <span class="kbd">H</span> Clean Footage · <span class="kbd">R</span> Reset
            </div>
            <div>
              <strong>Controller (Gamepad API):</strong><br/>
              <strong>Left Stick</strong>: Analog Carve, Spin & Flips<br/>
              <strong>RT</strong> Aero Tuck · <strong>LT</strong> Brake / Hockey Stop<br/>
              <strong>A</strong> Crouch / Jump · <strong>LB / RB / B / Y</strong> Grabs<br/>
              <strong>X</strong> Board / Unload Lift · <strong>Right Stick</strong> Orbit View<br/>
              <strong>D-Pad</strong> Up Cam · Down Weather · Right Lift 4.5× · Left Reset
            </div>
          </div>
        </div>
      </div>
    `;

    root.appendChild(this.modal);

    this.mapCanvas = this.modal.querySelector('#trail-map-canvas')!;
    this.ctx = this.mapCanvas.getContext('2d')!;
    this.weatherContainer = this.modal.querySelector('#map-weather-pills')!;
    this.raceSummaryEl = this.modal.querySelector('#map-lifts-races')!;
    this.muteBtn = this.modal.querySelector('#btn-toggle-audio')!;

    this.modal.querySelector('#btn-close-map')!.addEventListener('click', () => this.setOpen(false));
    this.muteBtn.addEventListener('click', () => {
      const muted = this.callbacks.onToggleAudio();
      this.muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
    });

    // Populate Weather buttons
    for (const wid of WEATHER_ORDER) {
      const preset = WEATHER_PRESETS[wid];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-ghost';
      btn.dataset.weather = wid;
      btn.textContent = preset.name;
      btn.addEventListener('click', () => {
        this.callbacks.onSelectWeather(wid);
        this.highlightWeather(wid);
      });
      this.weatherContainer.appendChild(btn);
    }
    this.highlightWeather('bluebird');

    // Populate all 10 runs!
    const runList = this.modal.querySelector('#map-run-list')!;
    for (const run of RUNS) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'run-item';
      item.innerHTML = `
        <span class="run-item-left">
          <span class="diff-dot ${run.difficulty}"></span>
          <span>${run.name}</span>
        </span>
        <span class="run-item-meta">${run.elevationDrop}m ↓</span>
      `;
      item.addEventListener('click', () => {
        this.callbacks.onDropAtRun(run);
        this.setOpen(false);
      });
      runList.appendChild(item);
    }

    // Pre-render static topographic alpine map background once!
    this.baseMapCanvas = document.createElement('canvas');
    this.baseMapCanvas.width = 520;
    this.baseMapCanvas.height = 520;
    this.bakeStaticBaseMap();
  }

  private worldToMap(x: number, z: number): { mx: number; my: number } {
    const mx = ((x + WORLD_HALF_SIZE) / WORLD_SIZE) * 520;
    const my = ((z + WORLD_HALF_SIZE) / WORLD_SIZE) * 520;
    return { mx, my };
  }

  private bakeStaticBaseMap(): void {
    const ctx = this.baseMapCanvas.getContext('2d')!;
    const img = ctx.createImageData(520, 520);

    for (let py = 0; py < 520; py++) {
      const z = (py / 519) * WORLD_SIZE - WORLD_HALF_SIZE;
      for (let px = 0; px < 520; px++) {
        const x = (px / 519) * WORLD_SIZE - WORLD_HALF_SIZE;
        const h = this.mountain.getHeight(x, z);
        const hR = this.mountain.getHeight(x + 8, z);
        const hD = this.mountain.getHeight(x, z + 8);
        // Subtle alpine relief hillshading
        const shade = Math.max(0.55, Math.min(1.25, 0.92 + ((h - hR) * 0.08 + (h - hD) * 0.06)));
        // Crisp topographic contour lines every 45m
        const contour = Math.abs((h % 45) - 22.5) < 1.2 ? 0.87 : 1.0;

        const elevNorm = Math.max(0, Math.min(1, h / 720));
        const r = Math.round((34 + elevNorm * 145) * shade * contour);
        const g = Math.round((50 + elevNorm * 148) * shade * contour);
        const b = Math.round((70 + elevNorm * 145) * shade * contour);

        const idx = (py * 520 + px) * 4;
        img.data[idx] = Math.min(255, r);
        img.data[idx + 1] = Math.min(255, g);
        img.data[idx + 2] = Math.min(255, b);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Draw all 10 named runs color-coded by alpine difficulty!
    const diffHex: Record<string, string> = {
      green: '#2cc95e',
      blue: '#3890f5',
      black: '#11161e',
      'double-black': '#11161e',
      park: '#f27d2c',
      race: '#e63c32',
    };

    for (const run of RUNS) {
      ctx.save();
      ctx.beginPath();
      run.points.forEach((pt, i) => {
        const m = this.worldToMap(pt.x, pt.z);
        if (i === 0) ctx.moveTo(m.mx, m.my);
        else ctx.lineTo(m.mx, m.my);
      });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 5;
      ctx.stroke();

      ctx.strokeStyle = diffHex[run.difficulty] ?? '#3890f5';
      ctx.lineWidth = 3;
      if (run.difficulty === 'double-black') ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // Draw all 3 chairlifts as crisp dashed crimson lift lines with station markers!
    for (const lift of LIFTS) {
      const a = this.worldToMap(lift.bottom.x, lift.bottom.z);
      const b = this.worldToMap(lift.top.x, lift.top.z);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.mx, a.my);
      ctx.lineTo(b.mx, b.my);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([7, 4]);
      ctx.stroke();
      ctx.restore();

      for (const p of [a, b]) {
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(p.mx, p.my, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Landmark labels
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = 'bold 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    const labels = [
      { text: 'SUMMIT PEAK (2,480m)', x: 0, z: -910 },
      { text: 'MID-MOUNTAIN LODGE', x: -15, z: -100 },
      { text: 'TIMBERLINE PARK', x: 390, z: 195 },
      { text: 'BASE VILLAGE (1,852m)', x: 0, z: 880 },
    ];
    for (const l of labels) {
      const m = this.worldToMap(l.x, l.z);
      ctx.fillStyle = 'rgba(10, 16, 24, 0.72)';
      ctx.fillRect(m.mx - 68, m.my - 9, 136, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(l.text, m.mx, m.my + 3);
    }
  }

  public highlightWeather(id: WeatherId): void {
    this.weatherContainer.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('active', b.dataset.weather === id);
    });
  }

  public setOpen(open: boolean): void {
    this.isOpen = open;
    this.modal.classList.toggle('open', open);
  }

  public toggle(): boolean {
    this.setOpen(!this.isOpen);
    return this.isOpen;
  }

  public update(
    player: SkierSnapshot,
    aiPositions: Array<{ x: number; z: number }>,
    raceState: RaceLiveState
  ): void {
    if (!this.isOpen) return;

    this.ctx.drawImage(this.baseMapCanvas, 0, 0);

    // Draw live AI skier dots
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    for (const ai of aiPositions) {
      const m = this.worldToMap(ai.x, ai.z);
      this.ctx.beginPath();
      this.ctx.arc(m.mx, m.my, 2.3, 0, Math.PI * 2);
      this.ctx.fill();
    }

    // Draw live player marker + heading arrow
    const pm = this.worldToMap(player.x, player.z);
    this.ctx.save();
    this.ctx.translate(pm.mx, pm.my);
    this.ctx.fillStyle = '#ff5e36';
    this.ctx.strokeStyle = '#ffffff';
    this.ctx.lineWidth = 2;
    this.ctx.beginPath();
    this.ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.stroke();
    this.ctx.restore();

    // Update lifts & race personal best summary
    const gsBest = raceState.bestTimes['granite-gs']
      ? `${raceState.bestTimes['granite-gs'].toFixed(2)}s`
      : '—';
    const dhBest = raceState.bestTimes['alpine-dh']
      ? `${raceState.bestTimes['alpine-dh'].toFixed(2)}s`
      : '—';

    this.raceSummaryEl.innerHTML = `
      <div><strong>Lifts:</strong> Alpine Express Quad · Summit Peak Six-Pack · Timberline Park Triple</div>
      <div style="margin-top:4px;"><strong>Granite Giant Slalom Best:</strong> ${gsBest} &nbsp;|&nbsp; <strong>Alpine Super-G Best:</strong> ${dhBest}</div>
    `;
  }
}
