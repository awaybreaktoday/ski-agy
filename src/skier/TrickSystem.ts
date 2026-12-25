import type { GrabType, RailSegment, SkierSnapshot, TrickEvent } from '../types';

const GRAB_NAMES: Record<GrabType, string> = {
  none: '',
  mute: 'Mute Grab',
  indy: 'Indy Grab',
  tail: 'Tail Grab',
  nose: 'Nose Grab',
  japan: 'Japan Air',
};

export class TrickSystem {
  public totalScore = 0;
  public sessionBestCombo = 0;
  public currentComboPoints = 0;
  public currentComboCount = 0;
  public comboTimer = 0;
  public recentEvents: TrickEvent[] = [];

  // Live tracking during a single jump or grind
  private airStartHeight = 0;
  private airStartPos = { x: 0, z: 0 };
  private airPeakHeight = 0;
  private heldGrabs = new Set<GrabType>();
  private grabHoldSeconds = 0;
  private wasAirborne = false;

  public liveAirCallout = '';

  public onTrickScored?: (event: TrickEvent) => void;

  public update(dt: number, s: SkierSnapshot): void {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.bankCombo();
      }
    }

    if (s.onLiftId || s.crashed) {
      this.liveAirCallout = '';
      if (s.crashed) {
        this.currentComboPoints = 0;
        this.currentComboCount = 0;
        this.comboTimer = 0;
      }
      this.wasAirborne = false;
      return;
    }

    if (!s.grounded && !s.grinding) {
      if (!this.wasAirborne) {
        this.wasAirborne = true;
        this.airStartHeight = s.y;
        this.airPeakHeight = s.y;
        this.airStartPos.x = s.x;
        this.airStartPos.z = s.z;
        this.heldGrabs.clear();
        this.grabHoldSeconds = 0;
      }
      if (s.y > this.airPeakHeight) this.airPeakHeight = s.y;
      if (s.grab !== 'none') {
        this.heldGrabs.add(s.grab);
        this.grabHoldSeconds += dt;
      }

      // Build subtle real-time air preview string
      this.liveAirCallout = this.describeAirTrick(s);
    } else {
      this.wasAirborne = false;
      this.liveAirCallout = s.grinding ? 'Rail Slide' : '';
    }
  }

  private describeAirTrick(s: SkierSnapshot): string {
    const parts: string[] = [];
    const flips = Math.round(Math.abs(s.airFlipTotal) / (Math.PI * 1.75));
    const spinDeg = Math.round((Math.abs(s.airSpinTotal) * 180) / Math.PI / 180) * 180;

    if (flips >= 1) {
      const dir = s.airFlipTotal > 0 ? 'Frontflip' : 'Backflip';
      parts.push(flips > 1 ? `Double ${dir}` : dir);
    }
    if (spinDeg >= 180) {
      if (flips >= 1) {
        parts[0] = `Cork ${spinDeg}`;
      } else {
        parts.push(`${spinDeg}`);
      }
    }
    for (const g of this.heldGrabs) {
      if (g !== 'none') parts.push(GRAB_NAMES[g]);
    }
    return parts.join(' + ');
  }

  public handleLanding(s: SkierSnapshot, quality: 'stomped' | 'clean' | 'sketchy' | 'crash'): void {
    if (quality === 'crash') {
      this.currentComboPoints = 0;
      this.currentComboCount = 0;
      this.comboTimer = 0;
      this.liveAirCallout = '';
      return;
    }

    const airDist = Math.hypot(s.x - this.airStartPos.x, s.z - this.airStartPos.z);
    const airHeight = Math.max(0, this.airPeakHeight - this.airStartHeight);
    const flips = Math.round(Math.abs(s.airFlipTotal) / (Math.PI * 1.65));
    const spinDeg = Math.round(((Math.abs(s.airSpinTotal) * 180) / Math.PI) / 180) * 180;
    const hasGrab = this.heldGrabs.size > 0 && this.grabHoldSeconds > 0.14;

    // Ignore tiny terrain micro-hops
    if (s.airTime < 0.36 && spinDeg < 180 && flips < 1 && !hasGrab) {
      return;
    }

    const parts: string[] = [];
    let pts = 0;

    if (flips >= 1 && spinDeg >= 180) {
      parts.push(`Cork ${spinDeg}`);
      pts += 700 + spinDeg * 1.6 + flips * 450;
    } else {
      if (flips >= 1) {
        const fname = s.airFlipTotal > 0 ? 'Frontflip' : 'Backflip';
        parts.push(flips > 1 ? `Double ${fname}` : fname);
        pts += flips * 650;
      }
      if (spinDeg >= 180) {
        parts.push(`${spinDeg}`);
        pts += spinDeg * 1.4;
      }
    }

    if (hasGrab) {
      for (const g of this.heldGrabs) {
        if (g !== 'none') parts.push(GRAB_NAMES[g]);
      }
      pts += Math.round(220 + this.grabHoldSeconds * 280);
    }

    if (parts.length === 0 && (airDist > 9 || airHeight > 1.8)) {
      parts.push(`Big Air ${Math.round(airDist)}m`);
      pts += Math.round(airDist * 18 + airHeight * 40);
    }

    if (pts <= 0) return;

    const qualityMult = quality === 'stomped' ? 1.25 : quality === 'sketchy' ? 0.65 : 1.0;
    pts = Math.round((pts * qualityMult) / 10) * 10;

    this.awardTrick(parts.join(' · '), pts, quality);
  }

  public handleRailDismount(rail: RailSegment, duration: number): void {
    if (duration < 0.22) return;
    const style =
      rail.kind === 'rainbow'
        ? 'Rainbow Rail'
        : rail.kind === 'box'
          ? '50-50 Box Press'
          : 'Rail Slide';
    const pts = Math.round((280 + duration * 320) / 10) * 10;
    this.awardTrick(style, pts, 'clean');
  }

  private awardTrick(label: string, points: number, quality: 'clean' | 'sketchy' | 'stomped'): void {
    this.currentComboCount += 1;
    this.currentComboPoints += points;
    this.comboTimer = 4.2;

    const multiplied = points * Math.min(4, this.currentComboCount);
    this.totalScore += multiplied;
    if (this.currentComboPoints * Math.min(4, this.currentComboCount) > this.sessionBestCombo) {
      this.sessionBestCombo = this.currentComboPoints * Math.min(4, this.currentComboCount);
    }

    const ev: TrickEvent = {
      label: this.currentComboCount > 1 ? `${label} ×${Math.min(4, this.currentComboCount)}` : label,
      points: multiplied,
      quality,
      timestamp: performance.now(),
    };
    this.recentEvents.unshift(ev);
    if (this.recentEvents.length > 5) this.recentEvents.pop();
    this.onTrickScored?.(ev);
  }

  private bankCombo(): void {
    this.currentComboPoints = 0;
    this.currentComboCount = 0;
  }
}
