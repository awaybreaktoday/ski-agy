import * as THREE from 'three';
import type { RunDefinition, SkierSnapshot } from '../types';
import { MountainData, RUNS } from '../world/MountainData';
import { SnowTracks } from '../world/SnowTracks';
import { SnowSpray } from '../vfx/SnowSpray';
import { AI_OUTFITS, SkierRig } from './SkierRig';

interface AISkierAgent {
  id: string;
  rig: SkierRig;
  run: RunDefinition;
  progress: number;       // 0..1 along run
  speed: number;          // m/s
  carveFreq: number;
  carveAmp: number;       // meters lateral weave
  carvePhase: number;
  laneOffset: number;
  snapshot: SkierSnapshot;
  prevX: number;
  prevZ: number;
}

/**
 * 30 autonomous alpine skiers carving realistic S-turns down all 10 runs!
 * Uses the exact same articulated SkierRig (edge lean, hip angulation, knee flex, poles),
 * carves persistent twin ski tracks when near the player, and throws sunlit snow spray!
 */
export class AISkiers {
  public readonly group = new THREE.Group();
  public readonly agents: AISkierAgent[] = [];

  private tmpNormal = new THREE.Vector3();

  constructor(private mountain: MountainData, count = 30) {
    for (let i = 0; i < count; i++) {
      const run = RUNS[i % RUNS.length];
      const outfit = AI_OUTFITS[i % AI_OUTFITS.length];
      // Disable shadow casting on distant AI rigs for silky-smooth FPS while keeping full lighting
      const rig = new SkierRig(outfit, i < 12);
      this.group.add(rig.root);

      const progress = (i * 0.37 + 0.08) % 0.92;
      const isExpert = run.difficulty === 'black' || run.difficulty === 'double-black' || run.difficulty === 'race';
      const isBeginner = run.difficulty === 'green';
      const speed = isExpert ? 15 + (i % 5) * 1.8 : isBeginner ? 8.5 + (i % 4) * 1.1 : 12 + (i % 5) * 1.4;
      const carveAmp = Math.min(run.width * 0.28, isBeginner ? 9.5 : 6.8 + (i % 4) * 1.5);
      const laneOffset = ((i % 5) - 2) * (run.width * 0.12);

      const pt = this.mountain.getRunPoint(run, progress);
      const snap: SkierSnapshot = {
        x: pt.x,
        y: pt.y,
        z: pt.z,
        vx: 0,
        vy: 0,
        vz: speed,
        speed,
        heading: Math.atan2(pt.dirX, pt.dirZ),
        velHeading: Math.atan2(pt.dirX, pt.dirZ),
        slipAngle: 0,
        edgeAngle: 0,
        leanAngle: 0,
        angulation: 0,
        kneeCompression: 0.3,
        crouchCharge: 0,
        tuckAmount: isExpert ? 0.35 : 0.05,
        grounded: true,
        airTime: 0,
        grinding: false,
        grindRailId: null,
        grindBalance: 0,
        crashed: false,
        crashTimer: 0,
        onLiftId: null,
        liftProgress: 0,
        surface: run.surface,
        slopeAngle: 0.2,
        pitchAngle: 0,
        rollAngle: 0,
        airSpinTotal: 0,
        airFlipTotal: 0,
        grab: 'none',
        polePlantSide: 0,
        polePlantTimer: 0,
        carveForce: 0.4,
        skidIntensity: 0,
        currentRun: run,
        turnPhase: i * 1.1,
      };

      this.agents.push({
        id: `ai-${i}`,
        rig,
        run,
        progress,
        speed,
        carveFreq: isBeginner ? 1.15 : 1.55 + (i % 3) * 0.25,
        carveAmp,
        carvePhase: i * 2.1,
        laneOffset,
        snapshot: snap,
        prevX: pt.x,
        prevZ: pt.z,
      });
    }
  }

  public update(
    dt: number,
    time: number,
    playerX: number,
    playerZ: number,
    tracks: SnowTracks,
    spray: SnowSpray
  ): void {
    const hdt = Math.min(dt, 0.05);

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const s = a.snapshot;

      // Advance along run spline
      const dProgress = (a.speed / Math.max(250, a.run.lengthMeters)) * hdt;
      a.progress += dProgress;
      if (a.progress >= 0.985) {
        // Loop smoothly to a fresh run top so runs stay constantly lively!
        a.progress = 0.02;
        tracks.breakTrack(a.id);
      }

      const pt = this.mountain.getRunPoint(a.run, a.progress);
      const perpX = -pt.dirZ;
      const perpZ = pt.dirX;

      // Authentic rhythmic carving S-turn weave!
      a.carvePhase += a.carveFreq * hdt;
      const lat = a.laneOffset + Math.sin(a.carvePhase) * a.carveAmp;
      const latVel = Math.cos(a.carvePhase) * a.carveAmp * a.carveFreq;

      let targetX = pt.x + perpX * lat;
      let targetZ = pt.z + perpZ * lat;

      // Gentle personal-space collision avoidance around the player!
      const dxP = targetX - playerX;
      const dzP = targetZ - playerZ;
      const distPlayer = Math.hypot(dxP, dzP);
      if (distPlayer < 4.5 && distPlayer > 0.01) {
        const push = (4.5 - distPlayer) * 0.55;
        targetX += (dxP / distPlayer) * push;
        targetZ += (dzP / distPlayer) * push;
      }

      const vx = (targetX - a.prevX) / Math.max(hdt, 1e-4);
      const vz = (targetZ - a.prevZ) / Math.max(hdt, 1e-4);
      a.prevX = targetX;
      a.prevZ = targetZ;

      const y = this.mountain.getHeight(targetX, targetZ);
      const heading = Math.atan2(vx, vz);

      // Compute realistic athletic carving lean, hip angulation & active knee bend!
      const carveAccel = -Math.sin(a.carvePhase);
      const edge = THREE.MathUtils.clamp(carveAccel * 0.85, -0.92, 0.92);

      s.x = targetX;
      s.y = y;
      s.z = targetZ;
      s.vx = vx;
      s.vz = vz;
      s.speed = Math.hypot(vx, vz);
      s.heading = heading;
      s.velHeading = heading;
      s.edgeAngle = edge;
      s.leanAngle = edge * 0.88;
      s.angulation = -edge * 0.42;
      s.kneeCompression = 0.34 + Math.abs(edge) * 0.34;
      s.carveForce = Math.abs(edge) * 0.9;

      // Only run full IK + tracks + spray when reasonably visible to player (< 240m) for blazing FPS!
      if (distPlayer < 240) {
        a.rig.root.visible = true;
        this.mountain.getNormal(targetX, targetZ, this.tmpNormal);
        a.rig.update(hdt, s, this.tmpNormal, time + i);

        if (distPlayer < 75) {
          tracks.stampSkier(a.id, targetX, targetZ, heading, true, s.carveForce, 0.05, a.run.surface === 'powder' ? 0.8 : 0.25);
          if (Math.abs(edge) > 0.38 && Math.random() < 0.45) {
            spray.emitCarveSpray(
              targetX,
              y,
              targetZ,
              vx,
              vz,
              heading,
              edge,
              s.carveForce * 0.75,
              0,
              a.run.surface
            );
          }
        }
      } else {
        a.rig.root.visible = false;
      }

      void latVel;
    }
  }
}
