import type { SkierSnapshot } from '../types';

/**
 * Procedural Web Audio Alpine Sound Engine!
 * Zero external audio asset downloads — synthesizes lifelike wind rush,
 * steel-edge carving hiss, crunchy hockey-stop snow skid, soft deep-powder swoosh,
 * jump landing crunch, rail metallic ring, lift tower-sheave clack, and race timing tones.
 */
export class SkiAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private carveFilter: BiquadFilterNode | null = null;
  private carveGain: GainNode | null = null;

  private skidFilter: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;

  private railOsc: OscillatorNode | null = null;
  private railGain: GainNode | null = null;

  public muted = false;
  private initialized = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Create 3-second seamless pink/white noise buffer
      const bufSize = ctx.sampleRate * 3;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufSize; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        data[i] = (b0 + b1 + b2 + w * 0.18) * 0.7;
      }

      // 1. Alpine Wind Channel
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 0.9;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.02;
      windSrc.connect(windFilter).connect(windGain).connect(master);
      windSrc.start();
      this.windFilter = windFilter;
      this.windGain = windGain;

      // 2. Steel-Edge Snow Carve Channel
      const carveSrc = ctx.createBufferSource();
      carveSrc.buffer = noiseBuf;
      carveSrc.loop = true;
      const carveFilter = ctx.createBiquadFilter();
      carveFilter.type = 'bandpass';
      carveFilter.frequency.value = 1850;
      carveFilter.Q.value = 1.4;
      const carveGain = ctx.createGain();
      carveGain.gain.value = 0;
      carveSrc.connect(carveFilter).connect(carveGain).connect(master);
      carveSrc.start();
      this.carveFilter = carveFilter;
      this.carveGain = carveGain;

      // 3. Heavy Skid / Hockey-Stop Crunch Channel
      const skidSrc = ctx.createBufferSource();
      skidSrc.buffer = noiseBuf;
      skidSrc.loop = true;
      const skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'lowpass';
      skidFilter.frequency.value = 950;
      const skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSrc.connect(skidFilter).connect(skidGain).connect(master);
      skidSrc.start();
      this.skidFilter = skidFilter;
      this.skidGain = skidGain;

      // 4. Metallic Rail Grind Scrape Oscillator
      const railOsc = ctx.createOscillator();
      railOsc.type = 'sawtooth';
      railOsc.frequency.value = 215;
      const railFilter = ctx.createBiquadFilter();
      railFilter.type = 'bandpass';
      railFilter.frequency.value = 1400;
      railFilter.Q.value = 4.5;
      const railGain = ctx.createGain();
      railGain.gain.value = 0;
      railOsc.connect(railFilter).connect(railGain).connect(master);
      railOsc.start();
      this.railOsc = railOsc;
      this.railGain = railGain;

      this.initialized = true;
    } catch {
      // Headless or restricted audio context
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  public update(s: SkierSnapshot, stormAmount: number): void {
    if (!this.initialized || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const speedNorm = Math.min(1.4, s.speed / 28);

    // Wind swells naturally with speed + alpine storm gusts
    const windVol = 0.025 + speedNorm * speedNorm * 0.24 + stormAmount * 0.12;
    const windFreq = 260 + speedNorm * 680 + (s.onLiftId ? 80 : 0);
    this.windGain?.gain.setTargetAtTime(windVol, now, 0.08);
    this.windFilter?.frequency.setTargetAtTime(windFreq, now, 0.08);

    // Snow edge carve sound depends on surface!
    if (s.grounded && !s.onLiftId && !s.crashed) {
      const isPowder = s.surface === 'powder';
      const isIce = s.surface === 'ice';
      const carveFreq = isPowder ? 680 : isIce ? 2750 : 1750;
      const carveVol = (0.04 + s.carveForce * 0.22) * Math.min(1, s.speed / 8) * (isPowder ? 0.65 : 1.0);
      this.carveFilter?.frequency.setTargetAtTime(carveFreq + speedNorm * 450, now, 0.06);
      this.carveGain?.gain.setTargetAtTime(carveVol, now, 0.05);

      const skidVol = s.skidIntensity * 0.34 * Math.min(1, s.speed / 6);
      this.skidFilter?.frequency.setTargetAtTime(isPowder ? 520 : 1150, now, 0.06);
      this.skidGain?.gain.setTargetAtTime(skidVol, now, 0.04);
    } else {
      this.carveGain?.gain.setTargetAtTime(0, now, 0.06);
      this.skidGain?.gain.setTargetAtTime(0, now, 0.06);
    }

    // Rail grind metallic hum
    if (s.grinding) {
      this.railOsc?.frequency.setTargetAtTime(195 + s.speed * 5, now, 0.05);
      this.railGain?.gain.setTargetAtTime(0.14, now, 0.03);
    } else {
      this.railGain?.gain.setTargetAtTime(0, now, 0.04);
    }
  }

  public playLandingThump(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    gain.gain.setValueAtTime(Math.min(0.45, 0.15 + intensity * 0.28), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playTowerClack(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.095;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(185 + i * 18, t);
      gain.gain.setValueAtTime(0.045, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.connect(gain).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.05);
    }
  }

  public playRaceBeep(freq = 880, dur = 0.09): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}
