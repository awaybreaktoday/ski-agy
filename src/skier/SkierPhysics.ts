import * as THREE from 'three';
import type {
  InputState,
  RailSegment,
  SkierSnapshot,
  SnowSurface,
} from '../types';
import { MountainData, WORLD_HALF_SIZE } from '../world/MountainData';

export interface ObstacleCollider {
  x: number;
  z: number;
  radius: number;
  kind: 'tree' | 'rock' | 'tower' | 'building';
}

interface SurfaceParams {
  glideDrag: number;     // longitudinal snow friction
  edgeGrip: number;      // lateral carving bite
  skidDrag: number;      // braking power when skidding
  topSpeedBias: number;  // multiplier on terminal feel
  bounceChatter: number; // micro-chatter intensity
}

const SURFACE_PHYSICS: Record<SnowSurface, SurfaceParams> = {
  groomed: { glideDrag: 0.011, edgeGrip: 8.8, skidDrag: 4.8, topSpeedBias: 1.05, bounceChatter: 0.15 },
  park: { glideDrag: 0.010, edgeGrip: 8.5, skidDrag: 4.5, topSpeedBias: 1.08, bounceChatter: 0.12 },
  packed: { glideDrag: 0.016, edgeGrip: 7.4, skidDrag: 5.2, topSpeedBias: 0.98, bounceChatter: 0.25 },
  powder: { glideDrag: 0.032, edgeGrip: 5.6, skidDrag: 6.4, topSpeedBias: 0.86, bounceChatter: 0.08 },
  ice: { glideDrag: 0.006, edgeGrip: 5.2, skidDrag: 2.9, topSpeedBias: 1.15, bounceChatter: 0.65 },
  rock: { glideDrag: 0.06, edgeGrip: 2.8, skidDrag: 7.5, topSpeedBias: 0.72, bounceChatter: 0.95 },
};

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class SkierPhysics {
  public readonly state: SkierSnapshot;

  // Internal kinematic smoothing values
  private smoothSteer = 0;
  private prevSteerSign = 0;
  private landingImpactTimer = 0;
  private landingImpactDepth = 0;
  private railCooldown = 0;
  private activeRail: RailSegment | null = null;
  private railT = 0;
  private railDirSign = 1;
  private railEntrySpeed = 0;

  // Events fired for VFX / Audio / Tricks
  public onLand?: (impactSpeed: number, quality: 'stomped' | 'clean' | 'sketchy' | 'crash') => void;
  public onJump?: (popForce: number) => void;
  public onRailMount?: (rail: RailSegment) => void;
  public onRailDismount?: (rail: RailSegment, grindDuration: number) => void;
  public onCrash?: (severity: number) => void;

  private grindDuration = 0;
  private tmpNormal = new THREE.Vector3();

  constructor(private mountain: MountainData, startX = -18, startZ = -80) {
    const sample = mountain.sample(startX, startZ);
    this.state = {
      x: startX,
      y: sample.height,
      z: startZ,
      vx: 0,
      vy: 0,
      vz: 4.5,
      speed: 4.5,
      heading: 0,
      velHeading: 0,
      slipAngle: 0,
      edgeAngle: 0,
      leanAngle: 0,
      angulation: 0,
      kneeCompression: 0.25,
      crouchCharge: 0,
      tuckAmount: 0,
      grounded: true,
      airTime: 0,
      grinding: false,
      grindRailId: null,
      grindBalance: 0,
      crashed: false,
      crashTimer: 0,
      onLiftId: null,
      liftProgress: 0,
      surface: sample.surface,
      slopeAngle: sample.slopeAngle,
      pitchAngle: 0,
      rollAngle: 0,
      airSpinTotal: 0,
      airFlipTotal: 0,
      grab: 'none',
      polePlantSide: 0,
      polePlantTimer: 0,
      carveForce: 0,
      skidIntensity: 0,
      currentRun: sample.run,
      turnPhase: 0,
    };
  }

  public teleport(x: number, z: number, heading = 0, initialSpeed = 5.5): void {
    const sample = this.mountain.sample(x, z);
    const s = this.state;
    s.x = x;
    s.y = sample.height;
    s.z = z;
    s.heading = heading;
    s.velHeading = heading;
    s.vx = Math.sin(heading) * initialSpeed;
    s.vz = Math.cos(heading) * initialSpeed;
    // Match exact terrain slope-tangent vertical velocity so frame-1 never triggers a false crest launch!
    s.vy = -(s.vx * sample.normal.x + s.vz * sample.normal.z) / Math.max(0.25, sample.normal.y);
    s.speed = initialSpeed;
    s.grounded = true;
    s.airTime = 0;
    s.grinding = false;
    s.grindRailId = null;
    s.crashed = false;
    s.crashTimer = 0;
    s.onLiftId = null;
    s.pitchAngle = 0;
    s.rollAngle = 0;
    s.airSpinTotal = 0;
    s.airFlipTotal = 0;
    s.edgeAngle = 0;
    s.leanAngle = 0;
    s.angulation = 0;
    s.currentRun = sample.run;
    s.surface = sample.surface;
    this.activeRail = null;
  }

  public step(
    dt: number,
    input: InputState,
    rails: RailSegment[],
    obstacles: ObstacleCollider[]
  ): void {
    const s = this.state;
    // Clamp dt for stability
    const hdt = Math.min(dt, 0.04);

    // If riding a chairlift, LiftSystem drives position/heading directly
    if (s.onLiftId) {
      s.grounded = false;
      s.grinding = false;
      s.crashed = false;
      s.carveForce = 0;
      s.skidIntensity = 0;
      s.grab = 'none';
      s.edgeAngle *= 0.85;
      s.leanAngle *= 0.85;
      s.angulation *= 0.85;
      s.kneeCompression = 0.65;
      return;
    }

    if (this.railCooldown > 0) this.railCooldown -= hdt;
    if (this.landingImpactTimer > 0) this.landingImpactTimer = Math.max(0, this.landingImpactTimer - hdt);
    if (s.polePlantTimer > 0) s.polePlantTimer = Math.max(0, s.polePlantTimer - hdt);

    // Handle crash recovery tumble
    if (s.crashed) {
      s.crashTimer -= hdt;
      const sample = this.mountain.sample(s.x, s.z);
      s.vx *= Math.exp(-3.5 * hdt);
      s.vz *= Math.exp(-3.5 * hdt);
      s.x += s.vx * hdt;
      s.z += s.vz * hdt;
      s.y = this.mountain.getHeight(s.x, s.z);
      s.speed = Math.hypot(s.vx, s.vz);
      s.skidIntensity = clamp(s.speed / 10, 0, 1);
      s.carveForce = 0;
      s.surface = sample.surface;
      s.currentRun = sample.run;
      if (s.crashTimer <= 0) {
        s.crashed = false;
        s.pitchAngle = 0;
        s.rollAngle = 0;
        // Point skier smoothly down the fall line
        const fallAngle = Math.atan2(sample.normal.x, sample.normal.z);
        s.heading = Number.isFinite(fallAngle) ? fallAngle : 0;
        s.velHeading = s.heading;
        s.vx = Math.sin(s.heading) * 3.5;
        s.vz = Math.cos(s.heading) * 3.5;
      }
      return;
    }

    // Handle Rail Grinding state!
    if (s.grinding && this.activeRail) {
      this.stepRailGrind(hdt, input);
      return;
    }

    // Smooth steering input so transitions feel organic and athletic (not twitchy)
    const steerRate = s.grounded ? 9.5 : 6.0;
    this.smoothSteer += (input.steer - this.smoothSteer) * Math.min(1, steerRate * hdt);

    const sample = this.mountain.sample(s.x, s.z);
    s.surface = sample.surface;
    s.slopeAngle = sample.slopeAngle;
    s.currentRun = sample.run;
    const surf = SURFACE_PHYSICS[sample.surface];

    // Pre-load crouch / jump charge while grounded
    if (s.grounded) {
      if (input.jumpHeld) {
        s.crouchCharge = Math.min(1, s.crouchCharge + hdt * 2.6);
      } else {
        s.crouchCharge = Math.max(0, s.crouchCharge - hdt * 5.0);
      }
    }

    if (s.grounded) {
      this.stepGrounded(hdt, input, sample.normal, surf);
    } else {
      this.stepAirborne(hdt, input, rails);
    }

    // Check obstacle collisions (trees, rocks, lift towers)
    this.resolveObstacles(obstacles);

    // Keep skier within mountain boundaries smoothly
    const bound = WORLD_HALF_SIZE - 45;
    if (Math.abs(s.x) > bound) {
      s.x = Math.sign(s.x) * bound;
      s.vx *= -0.3;
    }
    if (s.z < -bound + 140) {
      s.z = -bound + 140;
      s.vz = Math.abs(s.vz) * 0.4;
    }
    if (s.z > bound - 120) {
      s.z = bound - 120;
      s.vz = -Math.abs(s.vz) * 0.3;
    }
  }

  private stepGrounded(
    dt: number,
    input: InputState,
    normal: THREE.Vector3,
    surf: SurfaceParams
  ): void {
    const s = this.state;
    const g = 18.5; // tuned alpine gravity for realistic scale & hangtime

    // Ski forward & right vectors in XZ
    const fwdX = Math.sin(s.heading);
    const fwdZ = Math.cos(s.heading);
    const rightX = Math.cos(s.heading);
    const rightZ = -Math.sin(s.heading);

    // Smooth tuck amount
    const targetTuck = input.brake > 0.15 ? 0 : input.tuck;
    s.tuckAmount += (targetTuck - s.tuckAmount) * Math.min(1, 7.5 * dt);

    // Steering turns the skis! Carving tighter at medium speed, progressive radius at high speed
    const horizSpeed = Math.hypot(s.vx, s.vz);
    const brakeSlashBoost = 1 + input.brake * 1.15;
    // Turning left = steer < 0 -> heading increases (+Y rotation in Three.js turns +Z toward +X, wait: sin(h), cos(h) means +h turns toward +X (camera left when facing +Z!))
    // Wait: let's verify screen left/right!
    // Camera is BEHIND skier looking toward +Z (downhill).
    // Up is +Y, Forward is +Z. Cross(Forward, Up) = (+Z) x (+Y) = -X!
    // So in right-handed Three.js when looking toward +Z:
    //   RIGHT on screen is -X!
    //   LEFT on screen is +X!
    // Let's double check:
    // Forward = (0, 0, 1), Up = (0, 1, 0).
    // Camera right = normalize(forward x up) = (0,0,1) x (0,1,0) = (-1, 0, 0)!
    // YES! When facing +Z, turning RIGHT means moving toward -X (decreasing heading if fwd = (sin h, cos h))!
    // Let's make sure:
    // If steer > 0 (user presses D / Right): skier turns RIGHT -> heading DECREASES (`heading -= turnRate * dt`).
    // Verify: heading = 0 -> fwd = (0, 0, 1). Decrease heading to -0.2 -> fwd = (-0.198, 0, 0.98) -> moves toward -X (screen right!).
    // If steer < 0 (user presses A / Left): skier turns LEFT -> heading INCREASES (`heading += turnRate * dt`).
    // Verify: heading = +0.2 -> fwd = (+0.198, 0, 0.98) -> moves toward +X (screen left!).
    // That's SO important to get 100% right!
    const baseTurnRate = (2.15 - 0.55 * clamp(horizSpeed / 36, 0, 1)) * brakeSlashBoost;
    const turnDelta = -this.smoothSteer * baseTurnRate * (0.45 + 0.55 * Math.min(1, horizSpeed / 5 + 0.35)) * dt;
    s.heading = wrapAngle(s.heading + turnDelta);

    // Detect turn initiation crossover for rhythmic pole plant!
    const steerSign = Math.abs(this.smoothSteer) > 0.28 ? Math.sign(this.smoothSteer) : 0;
    if (steerSign !== 0 && steerSign !== this.prevSteerSign && horizSpeed > 5.5 && s.tuckAmount < 0.4) {
      s.polePlantSide = steerSign as -1 | 1;
      s.polePlantTimer = 0.34;
    }
    if (steerSign !== 0) this.prevSteerSign = steerSign;

    // Recompute ski basis after turn
    const fX = Math.sin(s.heading);
    const fZ = Math.cos(s.heading);
    const rX = Math.cos(s.heading); // Points to ski LEFT (screen-left when facing +Z)
    const rZ = -Math.sin(s.heading);

    // Gravity projected onto terrain slope (downhill acceleration!)
    // Slope tangent gravity vector: g_vec - (g_vec . n) * n, where g_vec = (0, -g, 0)
    const gDotN = -g * normal.y;
    const gravX = -gDotN * normal.x; // = g * normal.y * normal.x
    const gravZ = -gDotN * normal.z;

    s.vx += gravX * dt;
    s.vz += gravZ * dt;

    // Gentle skating/poling push on flats when user presses tuck/forward at low speed
    if (input.tuck > 0.1 && horizSpeed < 11.5) {
      const push = (11.5 - horizSpeed) * 0.65 * input.tuck;
      s.vx += fX * push * dt;
      s.vz += fZ * push * dt;
    }

    // Decompose horizontal velocity into ski-aligned (forward) and ski-lateral (carve/skid) components!
    let vForward = s.vx * fX + s.vz * fZ;
    let vLateral = s.vx * rX + s.vz * rZ;

    // Compute slip angle between ski pointing direction and velocity vector
    const curSpeed = Math.hypot(s.vx, s.vz);
    if (curSpeed > 0.8) {
      s.velHeading = Math.atan2(s.vx, s.vz);
      s.slipAngle = wrapAngle(s.heading - s.velHeading);
    } else {
      s.velHeading = s.heading;
      s.slipAngle = 0;
    }

    // TRUE CARVING vs SKIDDING PHYSICS (with clean twin-tip switch skiing when vForward < 0!):
    const effectiveSlip =
      vForward >= 0 ? s.slipAngle : wrapAngle(s.heading + Math.PI - s.velHeading);
    const absSlip = Math.abs(effectiveSlip);
    const isSkidding = input.brake > 0.12 || absSlip > 0.58;
    const edgeBite = surf.edgeGrip * (1 - input.brake * 0.55);

    // Energy-conserving carving deflection: a portion of eliminated lateral velocity converts into along-ski speed!
    const latKill = 1 - Math.exp(-edgeBite * dt);
    const removedLat = vLateral * latKill;
    vLateral -= removedLat;

    if (!isSkidding && Math.abs(vForward) > 1.5) {
      // Pure carving preserves ~72% of kinetic energy through the turn arc (forward or switch)!
      const speedBefore = Math.hypot(vForward, vLateral + removedLat);
      const speedAfter = Math.hypot(vForward, vLateral);
      const recovered = (speedBefore - speedAfter) * 0.72;
      vForward += Math.sign(vForward) * recovered;
    }

    // Braking / hockey-stop friction
    if (input.brake > 0.05) {
      const brakeForce = surf.skidDrag * input.brake * (1 + absSlip * 0.9);
      const brakeMult = Math.exp(-brakeForce * dt);
      vForward *= brakeMult;
      vLateral *= Math.exp(-2.2 * input.brake * dt);
      if (Math.abs(vForward) < 0.25 && input.brake > 0.6) {
        vForward *= 0.82;
      }
    }

    // Longitudinal snow glide friction + aerodynamic drag (dramatically lower in aero tuck!)
    const aeroCd = (0.0029 - 0.00145 * s.tuckAmount) / surf.topSpeedBias;
    const dragDecel = surf.glideDrag * g + aeroCd * curSpeed * curSpeed;
    if (vForward > 0) {
      vForward = Math.max(0, vForward - dragDecel * dt);
    } else if (vForward < 0) {
      vForward = Math.min(0, vForward + dragDecel * dt * 2.5);
    }

    // Reconstruct world XZ velocity
    s.vx = fX * vForward + rX * vLateral;
    s.vz = fZ * vForward + rZ * vLateral;
    s.speed = Math.hypot(s.vx, s.vz);

    // Biomechanical carve forces & edge/lean/angulation calculation!
    const targetEdge = clamp(
      this.smoothSteer * (0.28 + 0.68 * clamp(s.speed / 24, 0, 1.15)) +
        clamp(effectiveSlip * 0.65, -0.5, 0.5) * input.brake,
      -1.08,
      1.08
    );
    s.edgeAngle += (targetEdge - s.edgeAngle) * Math.min(1, 11 * dt);
    // Body lean follows edge angle; upper body counter-angulates slightly toward the downhill ski!
    s.leanAngle += (targetEdge * 0.86 - s.leanAngle) * Math.min(1, 10 * dt);
    s.angulation += (-targetEdge * 0.38 - s.angulation) * Math.min(1, 9 * dt);

    s.carveForce = clamp(Math.abs(s.edgeAngle) * clamp(s.speed / 16, 0, 1.35), 0, 1.4);
    s.skidIntensity = clamp(
      (input.brake * 0.85 + Math.max(0, absSlip - 0.22) * 1.4) * clamp(s.speed / 10, 0, 1.2),
      0,
      1.3
    );

    // Knee suspension: athletic base bend + edge compression + tuck + jump crouch + landing absorption + micro-bumps
    const bumpShock = Math.sin(s.x * 0.9 + s.z * 0.7) * surf.bounceChatter * clamp(s.speed / 25, 0, 1) * 0.08;
    const landingComp = this.landingImpactTimer > 0 ? this.landingImpactDepth * (this.landingImpactTimer / 0.35) : 0;
    const targetKnee = clamp(
      0.22 +
        Math.abs(s.edgeAngle) * 0.28 +
        s.tuckAmount * 0.42 +
        s.crouchCharge * 0.38 +
        landingComp +
        bumpShock,
      0.08,
      1.0
    );
    s.kneeCompression += (targetKnee - s.kneeCompression) * Math.min(1, 15 * dt);

    // Move along slope
    const prevY = s.y;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    const nextH = this.mountain.getHeight(s.x, s.z);
    const nextNorm = this.mountain.getNormal(s.x, s.z, this.tmpNormal);

    // Expected slope-following vertical velocity
    const slopeVy = (nextH - prevY) / Math.max(dt, 1e-4);

    // Jump pop! Release Space/A or launch naturally off a steep kicker lip / terrain crest!
    const launchedByCrest = s.vy - slopeVy > 4.6 && s.speed > 11.5;
    if (input.jumpJustReleased || input.jumpJustPressed && s.crouchCharge > 0.15) {
      const pop = 5.4 + s.crouchCharge * 4.4 + clamp(s.speed * 0.08, 0, 2.2);
      s.vy = Math.max(slopeVy, 0) + pop;
      s.y = nextH + 0.08;
      s.grounded = false;
      s.airTime = 0;
      s.airSpinTotal = 0;
      s.airFlipTotal = 0;
      s.pitchAngle = 0;
      s.rollAngle = 0;
      s.crouchCharge = 0;
      s.kneeCompression = 0.05; // explosive leg extension on takeoff!
      this.onJump?.(pop);
    } else if (launchedByCrest) {
      // Natural lip launch (kickers, rollers, cliff drops!)
      s.y = prevY + s.vy * dt;
      if (s.y > nextH + 0.12) {
        s.grounded = false;
        s.airTime = 0;
        s.airSpinTotal = 0;
        s.airFlipTotal = 0;
        s.pitchAngle = clamp(-Math.atan2(s.vy, Math.max(s.speed, 1)) * 0.4, -0.35, 0.35);
        s.rollAngle = 0;
      } else {
        s.y = nextH;
        s.vy = slopeVy;
      }
    } else {
      // Hug the snow smoothly
      s.y = nextH;
      s.vy = slopeVy;
      // Gently relax airborne rotations back to slope-aligned
      s.pitchAngle *= Math.exp(-12 * dt);
      s.rollAngle *= Math.exp(-12 * dt);
      s.grab = 'none';
    }

    // Update subtle turn oscillation phase for micro-body rhythm
    s.turnPhase += dt * (1.8 + s.speed * 0.12);
    void normal;
    void nextNorm;
    void rightX;
    void rightZ;
    void fwdX;
    void fwdZ;
  }

  private stepAirborne(dt: number, input: InputState, rails: RailSegment[]): void {
    const s = this.state;
    const g = 18.5;

    s.airTime += dt;
    s.vy -= g * dt;

    // Slight aerodynamic air drag
    s.vx *= Math.exp(-0.045 * dt);
    s.vz *= Math.exp(-0.045 * dt);

    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;
    s.speed = Math.hypot(s.vx, s.vz);

    // Mid-air Spins (Left/Right) & Flips (Forward/Back)
    const spinRate = 5.6; // ~320 deg/sec -> snappy 360s & 720s off kickers!
    const flipRate = 4.9;
    if (Math.abs(input.steer) > 0.12) {
      const dSpin = -input.steer * spinRate * dt;
      s.heading = wrapAngle(s.heading + dSpin);
      s.airSpinTotal += dSpin;
    }
    if (Math.abs(input.pitch) > 0.22 && s.airTime > 0.12) {
      const dFlip = input.pitch * flipRate * dt;
      s.pitchAngle += dFlip;
      s.airFlipTotal += dFlip;
    } else {
      // Subtle auto-level when player releases flip stick near landing
      const nearestTurn = Math.round(s.pitchAngle / (Math.PI * 2)) * (Math.PI * 2);
      s.pitchAngle += (nearestTurn - s.pitchAngle) * Math.min(1, 2.2 * dt);
    }

    // Grabs!
    s.grab = s.airTime > 0.14 ? input.grab : 'none';
    const targetKnee = s.grab !== 'none' ? 0.78 : 0.42;
    s.kneeCompression += (targetKnee - s.kneeCompression) * Math.min(1, 10 * dt);
    s.edgeAngle *= Math.exp(-5 * dt);
    s.leanAngle *= Math.exp(-5 * dt);
    s.carveForce = 0;
    s.skidIntensity = 0;

    // Check if we dropped onto a Terrain Park Rail or Box!
    if (this.railCooldown <= 0 && s.vy <= 2.5) {
      for (const rail of rails) {
        const hit = this.checkRailCapture(rail, s.x, s.y, s.z);
        if (hit) {
          this.activeRail = rail;
          this.railT = hit.t;
          this.railDirSign = hit.dirSign;
          this.railEntrySpeed = Math.max(9.5, Math.hypot(s.vx, s.vz));
          this.grindDuration = 0;
          s.grinding = true;
          s.grindRailId = rail.id;
          s.grindBalance = 0;
          s.grab = 'none';
          s.pitchAngle = 0;
          s.rollAngle = 0;
          this.onRailMount?.(rail);
          return;
        }
      }
    }

    // Check snow landing!
    const groundH = this.mountain.getHeight(s.x, s.z);
    if (s.y <= groundH) {
      const normal = this.mountain.getNormal(s.x, s.z, this.tmpNormal);
      s.y = groundH;
      s.grounded = true;

      // Evaluate landing quality (pitch alignment, ski-to-velocity alignment, vertical impact)
      const normPitch = Math.abs(wrapAngle(s.pitchAngle));
      const velH = Math.atan2(s.vx, s.vz);
      const landSlip = Math.abs(wrapAngle(s.heading - velH));
      // Allow switch (backwards) landings if near 180 deg!
      const effectiveMisalign = Math.min(landSlip, Math.abs(Math.PI - landSlip));
      const impactV = Math.abs(s.vy);

      let quality: 'stomped' | 'clean' | 'sketchy' | 'crash' = 'clean';
      if (normPitch > 1.15 && s.airTime > 0.45) {
        quality = 'crash';
      } else if (impactV > 18.5 && normal.y > 0.94 && effectiveMisalign > 0.75) {
        quality = 'crash';
      } else if (normPitch > 0.52 || effectiveMisalign > 0.58) {
        quality = 'sketchy';
      } else if (s.airTime > 0.55 && normPitch < 0.28 && effectiveMisalign < 0.34) {
        quality = 'stomped';
      }

      if (quality === 'crash') {
        s.crashed = true;
        s.crashTimer = 1.65;
        s.vx *= 0.45;
        s.vz *= 0.45;
        s.vy = 0;
        this.onCrash?.(1.0);
        this.onLand?.(impactV, 'crash');
      } else {
        // Shock-absorbing athletic landing compression!
        this.landingImpactTimer = 0.35;
        this.landingImpactDepth = clamp(impactV / 15, 0.25, 0.85);
        s.kneeCompression = Math.min(1, 0.4 + this.landingImpactDepth * 0.6);
        if (quality === 'sketchy') {
          s.vx *= 0.82;
          s.vz *= 0.82;
        }
        s.vy = 0;
        s.pitchAngle = 0;
        s.rollAngle = 0;
        s.grab = 'none';
        this.onLand?.(impactV, quality);
      }
    }
  }

  private sampleRailPoint(rail: RailSegment, t: number): { x: number; y: number; z: number; dx: number; dz: number; len: number } {
    const dx = rail.end.x - rail.start.x;
    const dy = rail.end.y - rail.start.y;
    const dz = rail.end.z - rail.start.z;
    const len = Math.hypot(dx, dz) || 1;
    const lift = rail.midLift ? Math.sin(t * Math.PI) * rail.midLift : 0;
    return {
      x: rail.start.x + dx * t,
      y: rail.start.y + dy * t + lift,
      z: rail.start.z + dz * t,
      dx: dx / len,
      dz: dz / len,
      len,
    };
  }

  private checkRailCapture(
    rail: RailSegment,
    x: number,
    y: number,
    z: number
  ): { t: number; dirSign: number } | null {
    const abx = rail.end.x - rail.start.x;
    const abz = rail.end.z - rail.start.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-4) return null;
    const t = ((x - rail.start.x) * abx + (z - rail.start.z) * abz) / lenSq;
    if (t < -0.02 || t > 0.96) return null;
    const pt = this.sampleRailPoint(rail, clamp(t, 0, 1));
    const horizDist = Math.hypot(x - pt.x, z - pt.z);
    const vertDist = y - pt.y;
    const captureRadius = Math.max(1.35, rail.width * 0.75 + 0.65);
    if (horizDist <= captureRadius && vertDist >= -0.45 && vertDist <= 1.25) {
      const dot = this.state.vx * pt.dx + this.state.vz * pt.dz;
      return { t: clamp(t, 0, 1), dirSign: dot >= -1 ? 1 : -1 };
    }
    return null;
  }

  private stepRailGrind(dt: number, input: InputState): void {
    const s = this.state;
    const rail = this.activeRail!;
    this.grindDuration += dt;

    // Move smoothly along the rail spline
    const pt = this.sampleRailPoint(rail, this.railT);
    const stepT = ((this.railEntrySpeed * this.railDirSign) / pt.len) * dt;
    this.railT += stepT;

    // Balance physics on the rail!
    s.grindBalance += (input.steer * 1.85 + Math.sin(this.grindDuration * 4.2) * 0.32) * dt;
    s.grindBalance *= Math.exp(-1.1 * dt);
    s.leanAngle = s.grindBalance * 0.45;
    s.edgeAngle = 0;
    s.kneeCompression = 0.48;
    s.carveForce = 0;
    s.skidIntensity = 0;

    // Update position on rail
    const nextPt = this.sampleRailPoint(rail, clamp(this.railT, 0, 1));
    s.x = nextPt.x;
    s.y = nextPt.y + 0.06;
    s.z = nextPt.z;
    s.vx = nextPt.dx * this.railEntrySpeed * this.railDirSign;
    s.vz = nextPt.dz * this.railEntrySpeed * this.railDirSign;
    s.vy = 0;
    s.speed = this.railEntrySpeed;

    // Pop off rail with jump, exit end of rail, or lose balance!
    const exited = this.railT >= 1.0 || this.railT <= 0.0;
    const lostBalance = Math.abs(s.grindBalance) > 1.15;
    if (input.jumpJustPressed || input.jumpJustReleased || exited || lostBalance) {
      const popVy = input.jumpJustPressed || input.jumpJustReleased ? 6.8 : 2.6;
      s.grinding = false;
      s.grindRailId = null;
      s.grounded = false;
      s.airTime = 0;
      s.airSpinTotal = 0;
      s.airFlipTotal = 0;
      s.vy = popVy;
      if (lostBalance) {
        // Kick off sideways slightly
        s.vx += -nextPt.dz * Math.sign(s.grindBalance) * 3.0;
        s.vz += nextPt.dx * Math.sign(s.grindBalance) * 3.0;
      }
      this.railCooldown = 0.45;
      this.onRailDismount?.(rail, this.grindDuration);
      this.activeRail = null;
    }
  }

  private resolveObstacles(obstacles: ObstacleCollider[]): void {
    const s = this.state;
    if (s.crashed || s.onLiftId) return;

    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const dx = s.x - o.x;
      const dz = s.z - o.z;
      const minDist = o.radius + 0.55;
      if (Math.abs(dx) > minDist || Math.abs(dz) > minDist) continue;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        // Push outside collider
        s.x = o.x + nx * (minDist + 0.08);
        s.z = o.z + nz * (minDist + 0.08);

        const impactSpeed = -(s.vx * nx + s.vz * nz);
        if (impactSpeed > 11.5) {
          // Hard direct hit -> wipeout!
          s.crashed = true;
          s.crashTimer = 1.5;
          s.vx = nx * 3.5;
          s.vz = nz * 3.5;
          s.vy = 1.5;
          this.onCrash?.(clamp(impactSpeed / 18, 0.5, 1));
          return;
        } else if (impactSpeed > 0) {
          // Glancing brush-off (realistic tree-shoulder deflect!)
          s.vx += nx * impactSpeed * 1.35;
          s.vz += nz * impactSpeed * 1.35;
          s.vx *= 0.78;
          s.vz *= 0.78;
        }
      }
    }
  }
}
