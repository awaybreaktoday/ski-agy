import type {
  CameraMode,
  LiftDefinition,
  RaceLiveState,
  SkierSnapshot,
  TrickEvent,
} from '../types';
import { LIFTS } from '../world/MountainData';
import type { WeatherPreset } from '../world/Atmosphere';

const CAM_LABELS: Record<CameraMode, string> = {
  follow: 'Follow Cam',
  close: 'Action Cam',
  pov: 'Helmet POV',
  orbit: 'Scenic Orbit',
};

export class HUD {
  private layer: HTMLDivElement;
  private diffDot: HTMLSpanElement;
  private runNameEl: HTMLSpanElement;
  private elevEl: HTMLDivElement;
  private centerBanner: HTMLDivElement;
  private weatherBadge: HTMLDivElement;
  private scoreLine: HTMLDivElement;
  private trickFeed: HTMLDivElement;
  private speedVal: HTMLSpanElement;
  private hintsEl: HTMLDivElement;
  private gamepadTag: HTMLDivElement;
  private welcomeEl: HTMLDivElement;

  public hidden = false;
  private lastTrick: TrickEvent | null = null;
  private lastTrickAt = 0;
  private raceToast = '';
  private raceToastUntil = 0;

  constructor(root: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'hud-layer';
    this.layer.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-run-info">
          <div class="hud-run-line">
            <span class="diff-dot blue" id="hud-diff-dot"></span>
            <span class="hud-run-name" id="hud-run-name">Alpine Avenue</span>
          </div>
          <div class="hud-elevation" id="hud-elev">2,140 m · Groomed</div>
        </div>
        <div class="hud-top-right">
          <div class="hud-weather-badge" id="hud-weather">Bluebird Morning</div>
          <div class="hud-score-line" id="hud-score"></div>
        </div>
      </div>

      <div class="hud-center-banner" id="hud-center"></div>

      <div class="hud-bottom-row">
        <div class="hud-trick-feed" id="hud-tricks"></div>
        <div class="hud-telemetry-right">
          <div class="hud-gamepad-tag" id="hud-gamepad"></div>
          <div class="hud-speed-block">
            <span class="hud-speed-val" id="hud-speed">0</span>
            <span class="hud-speed-unit">KM/H</span>
          </div>
          <div class="hud-hints" id="hud-hints">A/D Carve · W Tuck · S Brake · Space Jump · M Map · V Weather · C Cam · H Clean</div>
        </div>
      </div>
    `;
    root.appendChild(this.layer);

    this.welcomeEl = document.createElement('div');
    this.welcomeEl.className = 'welcome-whisper';
    this.welcomeEl.textContent = 'Carve down to any chairlift to ride back up · Press M for Trail Map & Controls';
    root.appendChild(this.welcomeEl);
    window.setTimeout(() => this.welcomeEl.classList.add('fade-out'), 5500);

    this.diffDot = this.layer.querySelector('#hud-diff-dot')!;
    this.runNameEl = this.layer.querySelector('#hud-run-name')!;
    this.elevEl = this.layer.querySelector('#hud-elev')!;
    this.centerBanner = this.layer.querySelector('#hud-center')!;
    this.weatherBadge = this.layer.querySelector('#hud-weather')!;
    this.scoreLine = this.layer.querySelector('#hud-score')!;
    this.trickFeed = this.layer.querySelector('#hud-tricks')!;
    this.speedVal = this.layer.querySelector('#hud-speed')!;
    this.hintsEl = this.layer.querySelector('#hud-hints')!;
    this.gamepadTag = this.layer.querySelector('#hud-gamepad')!;
  }

  public toggleCleanMode(): boolean {
    this.hidden = !this.hidden;
    this.layer.classList.toggle('hud-hidden', this.hidden);
    if (this.hidden) this.welcomeEl.classList.add('fade-out');
    return this.hidden;
  }

  public showTrick(ev: TrickEvent): void {
    this.lastTrick = ev;
    this.lastTrickAt = performance.now();
  }

  public showRaceBanner(text: string, durationMs = 4200): void {
    this.raceToast = text;
    this.raceToastUntil = performance.now() + durationMs;
  }

  public update(
    s: SkierSnapshot,
    weather: WeatherPreset,
    camMode: CameraMode,
    nearbyLift: LiftDefinition | null,
    liftFastForward: boolean,
    liveAirTrick: string,
    totalScore: number,
    race: RaceLiveState,
    gamepadConnected: boolean
  ): void {
    if (this.hidden) return;

    // 1. Run name, difficulty badge & alpine elevation (base at 1,820m -> summit ~2,480m!)
    const altitudeM = Math.round(1820 + s.y);
    const effectiveCamLabel = s.onLiftId ? CAM_LABELS.orbit : CAM_LABELS[camMode];
    if (s.onLiftId) {
      const liftDef = LIFTS.find((l) => l.id === s.onLiftId);
      this.diffDot.className = 'diff-dot offpiste';
      this.runNameEl.textContent = liftDef ? liftDef.name : 'Riding Chairlift';
      this.elevEl.textContent = `${altitudeM.toLocaleString()} m · Chairlift Ascent`;
    } else if (s.currentRun) {
      this.diffDot.className = `diff-dot ${s.currentRun.difficulty}`;
      this.runNameEl.textContent = s.currentRun.name;
      this.elevEl.textContent = `${altitudeM.toLocaleString()} m · ${s.surface.charAt(0).toUpperCase() + s.surface.slice(1)}`;
    } else {
      this.diffDot.className = 'diff-dot offpiste';
      this.runNameEl.textContent = 'Off-Piste Backcountry';
      this.elevEl.textContent = `${altitudeM.toLocaleString()} m · ${s.surface.charAt(0).toUpperCase() + s.surface.slice(1)}`;
    }

    // 2. Weather & subtle trick score
    this.weatherBadge.textContent = `${weather.name} · ${effectiveCamLabel}`;
    this.scoreLine.textContent = totalScore > 0 ? `${totalScore.toLocaleString()} PTS` : '';

    // 3. Speed readout (m/s -> km/h)
    const kmh = Math.round(s.speed * 3.6);
    this.speedVal.textContent = String(kmh);

    // Gamepad hint adaptation
    if (gamepadConnected) {
      this.gamepadTag.textContent = 'Controller Active';
      this.hintsEl.textContent = 'L-Stick Carve · RT Tuck · LT Brake · A Jump · LB/RB Grabs · X Lift · Back Map';
    } else {
      this.gamepadTag.textContent = '';
      this.hintsEl.textContent = 'A/D Carve · W Tuck · S Brake · Space Jump · Q/E Grabs · M Map · V Weather · C Cam · H Clean';
    }

    // 4. Center contextual banner: Race timer OR Lift status OR Lift boarding prompt
    const now = performance.now();
    if (race.active) {
      this.centerBanner.innerHTML = `
        <div class="race-timer-box">
          <span class="race-timer-time">${race.elapsed.toFixed(2)}s</span>
          <span class="race-timer-meta">${race.courseName} · Gate ${race.nextGateIndex}/${race.totalGates}${race.missedGates > 0 ? ` (+${race.missedGates * 2}s)` : ''}</span>
        </div>
      `;
    } else if (now < this.raceToastUntil && this.raceToast) {
      this.centerBanner.innerHTML = `<div class="lift-prompt">${this.raceToast}</div>`;
    } else if (s.onLiftId) {
      const pct = Math.round(s.liftProgress * 100);
      this.centerBanner.innerHTML = `
        <div class="lift-prompt">
          <span>Ascent ${pct}%</span>
          <div class="lift-progress-track"><div class="lift-progress-fill" style="width:${pct}%"></div></div>
          <span>[T] ${liftFastForward ? '4.5× Speed' : '1× Real-Time'} · [F] Unload at Top</span>
        </div>
      `;
    } else if (nearbyLift) {
      this.centerBanner.innerHTML = `
        <div class="lift-prompt">
          <span>${nearbyLift.name} · Ski into gate or press <strong>F</strong> to board</span>
        </div>
      `;
    } else if (s.crashed) {
      this.centerBanner.innerHTML = `<div class="lift-prompt">Brushing off snow…</div>`;
    } else {
      this.centerBanner.innerHTML = '';
    }

    // 5. Minimal trick feed
    let trickHtml = '';
    if (liveAirTrick) {
      trickHtml += `<div class="trick-live">${liveAirTrick}</div>`;
    }
    if (this.lastTrick && now - this.lastTrickAt < 2800) {
      const opacity = now - this.lastTrickAt > 2000 ? Math.max(0, 1 - (now - this.lastTrickAt - 2000) / 800) : 1;
      trickHtml += `<div class="trick-landed" style="opacity:${opacity.toFixed(2)}">${this.lastTrick.label}<span class="trick-pts">+${this.lastTrick.points}</span></div>`;
    }
    this.trickFeed.innerHTML = trickHtml;
  }
}
