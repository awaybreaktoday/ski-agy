import * as THREE from 'three';
import type {
  KickerFeature,
  LiftDefinition,
  RunDefinition,
  SnowSurface,
  Vec2,
} from '../types';

export const WORLD_HALF_SIZE = 1100; // 2200m x 2200m continuous open mountain
export const WORLD_SIZE = WORLD_HALF_SIZE * 2;
export const CACHE_RES = 385;

// Deterministic fast 2D value / gradient noise
function hash2(ix: number, iz: number): number {
  let n = ix * 374761393 + iz * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

export function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x: number, z: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * (noise2D(x * freq, z * freq) * 2 - 1);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return val / norm;
}

export function ridgedFbm(x: number, z: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2D(x * freq, z * freq) * 2 - 1);
    val += amp * n * n;
    norm += amp;
    freq *= 2.1;
    amp *= 0.48;
  }
  return val / norm;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// 10 interconnected alpine runs spanning Summit -> Mid-Mountain -> Base Village & East Park
export const RUNS: RunDefinition[] = [
  {
    id: 'alpine-avenue',
    name: 'Alpine Avenue',
    difficulty: 'blue',
    surface: 'groomed',
    width: 54,
    floodlit: true,
    description: 'Signature wide corduroy carving highway beneath the Alpine Express.',
    elevationDrop: 305,
    lengthMeters: 920,
    points: [
      { x: -18, z: -85 },
      { x: -45, z: 90 },
      { x: -30, z: 270 },
      { x: -12, z: 450 },
      { x: -24, z: 640 },
      { x: -10, z: 815 },
    ],
  },
  {
    id: 'meadow-cruiser',
    name: 'Meadow Cruiser',
    difficulty: 'green',
    surface: 'groomed',
    width: 46,
    floodlit: true,
    description: 'Gentle sunlit groomer winding gracefully through evergreen meadows.',
    elevationDrop: 300,
    lengthMeters: 1080,
    points: [
      { x: -38, z: -70 },
      { x: -190, z: 60 },
      { x: -310, z: 250 },
      { x: -295, z: 450 },
      { x: -180, z: 650 },
      { x: -45, z: 815 },
    ],
  },
  {
    id: 'sunbelt-boulevard',
    name: 'Sunbelt Boulevard',
    difficulty: 'green',
    surface: 'groomed',
    width: 40,
    description: 'Panoramic outer-flank cruiser with sweeping valley views.',
    elevationDrop: 305,
    lengthMeters: 1320,
    points: [
      { x: -60, z: -85 },
      { x: -320, z: -15 },
      { x: -505, z: 180 },
      { x: -520, z: 420 },
      { x: -385, z: 650 },
      { x: -165, z: 775 },
      { x: -55, z: 825 },
    ],
  },
  {
    id: 'ridgeway-run',
    name: 'Ridgeway Run',
    difficulty: 'blue',
    surface: 'groomed',
    width: 48,
    description: 'High-alpine sunlit ridge descent from Summit Peak to Mid-Mountain.',
    elevationDrop: 325,
    lengthMeters: 960,
    points: [
      { x: -12, z: -840 },
      { x: -190, z: -705 },
      { x: -325, z: -510 },
      { x: -280, z: -310 },
      { x: -150, z: -175 },
      { x: -35, z: -90 },
    ],
  },
  {
    id: 'glacier-bowl',
    name: 'Glacier Bowl',
    difficulty: 'blue',
    surface: 'packed',
    width: 72,
    description: 'Expansive open alpine bowl below Summit Peak with natural rolling lips.',
    elevationDrop: 330,
    lengthMeters: 860,
    points: [
      { x: 25, z: -835 },
      { x: 130, z: -660 },
      { x: 185, z: -450 },
      { x: 135, z: -260 },
      { x: 25, z: -95 },
    ],
  },
  {
    id: 'timberline-park',
    name: 'Timberline Park',
    difficulty: 'park',
    surface: 'park',
    width: 58,
    floodlit: true,
    description: 'Full slopestyle terrain park with progressive kickers, rails, boxes, and superpipe.',
    elevationDrop: 270,
    lengthMeters: 780,
    points: [
      { x: 335, z: -145 },
      { x: 355, z: 50 },
      { x: 380, z: 245 },
      { x: 400, z: 430 },
      { x: 405, z: 560 },
      { x: 245, z: 710 },
      { x: 35, z: 820 },
    ],
  },
  {
    id: 'whispering-glades',
    name: 'Whispering Glades',
    difficulty: 'black',
    surface: 'powder',
    width: 62,
    description: 'Deep snow-filled spruce glades with playful terrain pillows and powder pockets.',
    elevationDrop: 315,
    lengthMeters: 1020,
    points: [
      { x: 250, z: -150 },
      { x: 225, z: 60 },
      { x: 245, z: 280 },
      { x: 225, z: 500 },
      { x: 130, z: 705 },
      { x: 25, z: 820 },
    ],
  },
  {
    id: 'couloir-noir',
    name: 'Couloir Noir',
    difficulty: 'double-black',
    surface: 'ice',
    width: 34,
    description: 'Steep technical rock-walled alpine chute dropping straight off Summit Peak.',
    elevationDrop: 335,
    lengthMeters: 790,
    points: [
      { x: -18, z: -840 },
      { x: -68, z: -660 },
      { x: -102, z: -475 },
      { x: -88, z: -280 },
      { x: -28, z: -100 },
    ],
  },
  {
    id: 'avalanche-face',
    name: 'Avalanche Face',
    difficulty: 'black',
    surface: 'powder',
    width: 72,
    description: 'Steep ungroomed freeride powder face linking Summit Ridge to East Park.',
    elevationDrop: 300,
    lengthMeters: 840,
    points: [
      { x: 55, z: -825 },
      { x: 270, z: -665 },
      { x: 410, z: -455 },
      { x: 395, z: -265 },
      { x: 335, z: -140 },
    ],
  },
  {
    id: 'granite-downhill',
    name: 'Granite Downhill',
    difficulty: 'race',
    surface: 'groomed',
    width: 48,
    floodlit: true,
    description: 'Sustained fall-line race corridor home to the Giant Slalom and Downhill gates.',
    elevationDrop: 305,
    lengthMeters: 930,
    points: [
      { x: 45, z: -75 },
      { x: 105, z: 120 },
      { x: 128, z: 340 },
      { x: 112, z: 565 },
      { x: 30, z: 815 },
    ],
  },
];

// 3 working animated chairlifts covering the entire mountain
export const LIFTS: LiftDefinition[] = [
  {
    id: 'alpine-express',
    name: 'Alpine Express Quad',
    type: 'quad',
    bottom: { x: -4, z: 845 },
    top: { x: -14, z: -102 },
    speed: 6.2,
    chairCount: 24,
    towerCount: 10,
    capacity: 4,
  },
  {
    id: 'summit-sixpack',
    name: 'Summit Peak Six-Pack',
    type: 'sixpack',
    bottom: { x: -28, z: -122 },
    top: { x: -2, z: -858 },
    speed: 6.5,
    chairCount: 20,
    towerCount: 9,
    capacity: 6,
  },
  {
    id: 'timberline-triple',
    name: 'Timberline Park Triple',
    type: 'triple',
    bottom: { x: 474, z: 572 },
    top: { x: 462, z: -162 },
    speed: 5.5,
    chairCount: 18,
    towerCount: 8,
    capacity: 3,
  },
];

// Sculpted terrain park kickers along Timberline Park (baked cleanly into heightfield!)
export const PARK_KICKERS: KickerFeature[] = [
  {
    id: 'kicker-small',
    name: 'Warmup Table',
    x: 356,
    z: 35,
    dirX: 0.12,
    dirZ: 0.992,
    width: 11,
    runupLen: 14,
    lipHeight: 2.3,
    gapLen: 10,
    landingLen: 22,
  },
  {
    id: 'kicker-medium',
    name: 'Timberline Step-Down',
    x: 374,
    z: 185,
    dirX: 0.13,
    dirZ: 0.991,
    width: 13,
    runupLen: 17,
    lipHeight: 3.6,
    gapLen: 16,
    landingLen: 28,
  },
  {
    id: 'kicker-bigair',
    name: 'Summit Pro Booters',
    x: 394,
    z: 355,
    dirX: 0.10,
    dirZ: 0.995,
    width: 15,
    runupLen: 21,
    lipHeight: 4.9,
    gapLen: 22,
    landingLen: 34,
  },
];

// Superpipe location (parallel to lower Timberline Park)
export const SUPERPIPE = {
  centerX: 432,
  startZ: 105,
  endZ: 285,
  halfWidth: 11.5,
  wallHeight: 4.2,
};

interface SegmentQuery {
  dist: number;
  dirX: number;
  dirZ: number;
  t: number; // 0..1 along entire run
}

function queryPolyline(x: number, z: number, pts: Vec2[]): SegmentQuery {
  let bestDistSq = Infinity;
  let bestDirX = 0;
  let bestDirZ = 1;
  let bestT = 0;
  const segCount = pts.length - 1;

  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-6) continue;
    const u = clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1);
    const px = a.x + abx * u;
    const pz = a.z + abz * u;
    const dx = x - px;
    const dz = z - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      const len = Math.sqrt(lenSq);
      bestDirX = abx / len;
      bestDirZ = abz / len;
      bestT = (i + u) / segCount;
    }
  }

  return {
    dist: Math.sqrt(bestDistSq),
    dirX: bestDirX,
    dirZ: bestDirZ,
    t: bestT,
  };
}

export interface TerrainSample {
  height: number;
  normal: THREE.Vector3;
  slopeAngle: number;
  surface: SnowSurface;
  groomedFactor: number; // 0..1
  rockFactor: number;    // 0..1
  powderDepth: number;   // 0..1
  corduroyAngle: number; // radians
  run: RunDefinition | null;
  runDist: number;
  nearLiftCorridor: boolean;
}

export class MountainData {
  // Pre-baked height and attribute grids for O(1) runtime lookup & GPU data texture
  public readonly heightGrid: Float32Array;
  public readonly attrGrid: Uint8Array; // RGBA: R=groomed, G=rock, B=corduroyAngle, A=powder
  public readonly runIndexGrid: Int8Array;

  constructor() {
    this.heightGrid = new Float32Array(CACHE_RES * CACHE_RES);
    this.attrGrid = new Uint8Array(CACHE_RES * CACHE_RES * 4);
    this.runIndexGrid = new Int8Array(CACHE_RES * CACHE_RES);
    this.bakeGrids();
  }

  // Analytical elevation before grid baking
  private computeRawHeight(x: number, z: number): number {
    // Primary north-south alpine slope from Z=-920 (summit ~665m) to Z=+860 (base ~32m)
    const nz = clamp((z + 920) / 1780, -0.15, 1.15);

    // S-profile mountain elevation: steep upper alpine face, mid-mountain bench, fun lower pitches, flat village basin
    const baseLinear = 665 * (1 - clamp(nz, 0, 1)) + 32;
    // Slight concave bowl steepness up high
    const concavity = Math.pow(1 - clamp(nz, 0, 1), 1.85) * 95 - (1 - clamp(nz, 0, 1)) * 55;

    // Mid-mountain plateau bench around Z = -95 (smooth shelf for lift interchange & chalet)
    const midBench = -22 * Math.exp(-Math.pow((z + 95) / 110, 2)) * Math.exp(-Math.pow((x + 15) / 260, 2));

    // Base Village flat apron around Z >= 770 so landing/lift loading is effortlessly smooth
    const baseFlatMask = smoothstep(730, 865, z);

    // Dramatic alpine cirque / bowl walls on West (x < -460), East (x > 460), and North behind Summit (z < -850)
    const westWall = smoothstep(-340, -980, x) * 265 * (0.45 + 0.55 * (1 - clamp(nz, 0, 1)));
    const eastWall = smoothstep(370, 990, x) * 245 * (0.45 + 0.55 * (1 - clamp(nz, 0, 1)));
    const northPeak = smoothstep(-835, -1080, z) * 195;

    // Central upper ridge spine separating Ridgeway/Couloir from Glacier Bowl
    const upperSpine =
      Math.exp(-Math.pow((x + 5) / 170, 2)) *
      smoothstep(-160, -820, z) *
      38;

    // Couloir Noir carved gully notch (steep dramatic rock-walled chute)
    const couloirMask =
      Math.exp(-Math.pow((x + 88 + (z + 480) * 0.06) / 28, 2)) *
      smoothstep(-120, -260, z) *
      smoothstep(-860, -720, z);
    const couloirCarve = -24 * couloirMask;

    // Glacier Bowl natural concave amphitheater
    const bowlCarve =
      -26 *
      Math.exp(-Math.pow((x - 165) / 165, 2)) *
      Math.exp(-Math.pow((z + 470) / 240, 2));

    // East Park ridge shelf (so Timberline Park has an ideal progressive pitch!)
    const parkBench =
      26 *
      Math.exp(-Math.pow((x - 385) / 150, 2)) *
      Math.exp(-Math.pow((z - 160) / 360, 2));

    // Multi-scale alpine topography noise (ridges, rollers, gullies)
    const macroUndulation = fbm(x * 0.0022 + 3.1, z * 0.0022 - 1.7, 4) * 34;
    const craggyRidges =
      (ridgedFbm(x * 0.0038 + 11.4, z * 0.0038 + 5.2, 4) - 0.35) *
      (18 + 95 * (smoothstep(380, 920, Math.abs(x)) + smoothstep(-790, -1040, z)));

    // Fun skiable medium terrain rollers & side-hits
    const rollers = fbm(x * 0.0085 - 4.2, z * 0.0085 + 2.8, 3) * 6.5;

    // Fine natural snow micro-bumps (softened on groomed pistes below)
    const microBumps = fbm(x * 0.028 + 1.9, z * 0.028 - 6.3, 2) * 1.45;

    // Determine grooming smooth factor so groomed runs have clean skiable cross-slopes
    let groomSmooth = 0;
    let parkMask = 0;
    for (let i = 0; i < RUNS.length; i++) {
      const r = RUNS[i];
      const q = queryPolyline(x, z, r.points);
      const inside = 1 - smoothstep(r.width * 0.55, r.width * 1.15, q.dist);
      if (r.surface === 'groomed' || r.surface === 'park') {
        if (inside > groomSmooth) groomSmooth = inside;
      }
      if (r.id === 'timberline-park' && inside > parkMask) {
        parkMask = inside;
      }
    }

    // Dampen harsh micro-bumps and crags inside groomed corridors & village apron
    const smoothFactor = Math.max(groomSmooth, baseFlatMask);
    let h =
      baseLinear +
      concavity +
      midBench +
      westWall +
      eastWall +
      northPeak +
      upperSpine +
      couloirCarve +
      bowlCarve +
      parkBench +
      macroUndulation * (1 - 0.52 * smoothFactor) +
      craggyRidges * (1 - 0.85 * smoothFactor) +
      rollers * (1 - 0.65 * smoothFactor) +
      microBumps * (1 - 0.92 * smoothFactor);

    // Flatten Base Village basin cleanly around elevation 32m
    h = h * (1 - baseFlatMask) + 32 * baseFlatMask;

    // Gently flatten Lift Base & Top loading/unloading pads so terminals sit level
    for (const lift of LIFTS) {
      const dBot = Math.hypot(x - lift.bottom.x, z - lift.bottom.z);
      if (dBot < 26) {
        const padT = 1 - smoothstep(10, 26, dBot);
        const targetH = lift.id === 'alpine-express' ? 32 : lift.id === 'summit-sixpack' ? 335 : 138;
        h = h * (1 - padT * 0.72) + targetH * (padT * 0.72);
      }
      const dTop = Math.hypot(x - lift.top.x, z - lift.top.z);
      if (dTop < 26) {
        const padT = 1 - smoothstep(10, 26, dTop);
        const targetH = lift.id === 'alpine-express' ? 338 : lift.id === 'summit-sixpack' ? 658 : 418;
        h = h * (1 - padT * 0.68) + targetH * (padT * 0.68);
      }
    }

    // Sculpt Terrain Park Kickers cleanly into heightfield
    for (const k of PARK_KICKERS) {
      const dx = x - k.x;
      const dz = z - k.z;
      const along = dx * k.dirX + dz * k.dirZ;
      const across = Math.abs(-dx * k.dirZ + dz * k.dirX);
      if (along > -k.runupLen - 6 && along < k.gapLen + k.landingLen + 8 && across < k.width + 6) {
        const sideMask = 1 - smoothstep(k.width * 0.48, k.width * 0.5 + 4.5, across);
        let bump = 0;
        if (along < 0) {
          // Concave progressive launch lip!
          const u = clamp((along + k.runupLen) / k.runupLen, 0, 1);
          bump = k.lipHeight * Math.pow(u, 1.85);
        } else if (along < k.gapLen) {
          // Tabletop deck (slightly lower than lip so clearing gap feels awesome, safe if you case!)
          const u = along / k.gapLen;
          bump = k.lipHeight * (0.92 - 0.12 * u);
        } else {
          // Smooth downhill landing ramp
          const u = clamp((along - k.gapLen) / k.landingLen, 0, 1);
          bump = k.lipHeight * 0.8 * (1 - smoothstep(0, 1, u));
        }
        h += bump * sideMask;
      }
    }

    // Sculpt Superpipe (U-shaped concave snow halfpipe along lower East Park)
    if (
      z > SUPERPIPE.startZ - 14 &&
      z < SUPERPIPE.endZ + 14 &&
      Math.abs(x - SUPERPIPE.centerX) < SUPERPIPE.halfWidth + 10
    ) {
      const zMask =
        smoothstep(SUPERPIPE.startZ - 14, SUPERPIPE.startZ + 8, z) *
        (1 - smoothstep(SUPERPIPE.endZ - 8, SUPERPIPE.endZ + 14, z));
      const d = Math.abs(x - SUPERPIPE.centerX);
      const flatHalf = 4.2;
      const wallSpan = SUPERPIPE.halfWidth - flatHalf;
      let offset = 0;
      if (d <= flatHalf) {
        offset = -1.6;
      } else if (d <= SUPERPIPE.halfWidth) {
        const u = (d - flatHalf) / wallSpan;
        // Quarter-circle smooth vertical transition wall
        offset = -1.6 + SUPERPIPE.wallHeight * (1 - Math.sqrt(Math.max(0, 1 - u * u)));
      } else {
        const u = clamp((d - SUPERPIPE.halfWidth) / 8.5, 0, 1);
        offset = (-1.6 + SUPERPIPE.wallHeight) * (1 - smoothstep(0, 1, u));
      }
      h += offset * zMask;
    }

    // Natural mogul field on lower Avalanche Face
    if (x > 260 && x < 450 && z > -540 && z < -220) {
      const mogulMask =
        smoothstep(260, 320, x) *
        (1 - smoothstep(410, 455, x)) *
        smoothstep(-540, -470, z) *
        (1 - smoothstep(-280, -210, z));
      const mogul = (Math.sin(x * 0.62) * Math.cos(z * 0.58) * 0.5 + 0.5) * 0.95;
      h += mogul * mogulMask;
    }

    return h;
  }

  private bakeGrids(): void {
    const step = WORLD_SIZE / (CACHE_RES - 1);

    // 1. Bake height grid
    for (let iz = 0; iz < CACHE_RES; iz++) {
      const z = -WORLD_HALF_SIZE + iz * step;
      for (let ix = 0; ix < CACHE_RES; ix++) {
        const x = -WORLD_HALF_SIZE + ix * step;
        this.heightGrid[iz * CACHE_RES + ix] = this.computeRawHeight(x, z);
      }
    }

    // 2. Bake slope/surface/corduroy attribute texture
    for (let iz = 0; iz < CACHE_RES; iz++) {
      const z = -WORLD_HALF_SIZE + iz * step;
      const iz0 = Math.max(0, iz - 1);
      const iz1 = Math.min(CACHE_RES - 1, iz + 1);

      for (let ix = 0; ix < CACHE_RES; ix++) {
        const x = -WORLD_HALF_SIZE + ix * step;
        const ix0 = Math.max(0, ix - 1);
        const ix1 = Math.min(CACHE_RES - 1, ix + 1);

        const hL = this.heightGrid[iz * CACHE_RES + ix0];
        const hR = this.heightGrid[iz * CACHE_RES + ix1];
        const hU = this.heightGrid[iz0 * CACHE_RES + ix];
        const hD = this.heightGrid[iz1 * CACHE_RES + ix];
        const dhdx = (hR - hL) / ((ix1 - ix0) * step);
        const dhdz = (hD - hU) / ((iz1 - iz0) * step);
        const grad = Math.hypot(dhdx, dhdz);
        const slopeDeg = (Math.atan(grad) * 180) / Math.PI;

        let bestRunIdx = -1;
        let bestDistNorm = Infinity;
        let groomed = 0;
        let powder = 0.55;
        let corduroyAngle = 0;

        for (let r = 0; r < RUNS.length; r++) {
          const run = RUNS[r];
          const q = queryPolyline(x, z, run.points);
          const dn = q.dist / (run.width * 0.5);
          if (dn < bestDistNorm) {
            bestDistNorm = dn;
            bestRunIdx = r;
          }
          if (dn < 1.35) {
            const inside = 1 - smoothstep(0.75, 1.25, dn);
            if (run.surface === 'groomed' || run.surface === 'park') {
              if (inside > groomed) {
                groomed = inside;
                corduroyAngle = Math.atan2(q.dirX, q.dirZ);
              }
              powder = Math.min(powder, 1 - inside * 0.92);
            } else if (run.surface === 'packed') {
              powder = Math.max(powder, inside * 0.45);
              groomed = Math.max(groomed, inside * 0.25);
              if (inside > 0.3) corduroyAngle = Math.atan2(q.dirX, q.dirZ);
            } else if (run.surface === 'powder') {
              powder = Math.max(powder, 0.72 + inside * 0.28);
            } else if (run.surface === 'ice') {
              powder = Math.min(powder, 1 - inside * 0.85);
            }
          }
        }

        // Base village apron is groomed flat snow
        const baseApron = smoothstep(740, 825, z) * (1 - smoothstep(140, 290, Math.abs(x)));
        groomed = Math.max(groomed, baseApron * 0.9);
        if (baseApron > 0.3) powder *= 1 - baseApron * 0.85;

        // Exposed alpine granite rock on very steep faces (> 37 deg) & Couloir walls
        const rockNoise = fbm(x * 0.015, z * 0.015, 3) * 5.5;
        let rock = smoothstep(35.5, 45.0, slopeDeg + rockNoise);
        // Never put rock right in the middle of a groomed run
        rock *= 1 - groomed * 0.88;

        // Extra dramatic rock walls flanking Couloir Noir
        if (z < -180 && z > -830 && x > -180 && x < -10) {
          const wallDist = Math.abs(x + 88 + (z + 480) * 0.06);
          if (wallDist > 16 && wallDist < 42) {
            const wallMask =
              smoothstep(16, 24, wallDist) * (1 - smoothstep(34, 43, wallDist));
            rock = Math.max(rock, wallMask * 0.82);
          }
        }

        const idx = iz * CACHE_RES + ix;
        this.runIndexGrid[idx] = bestDistNorm < 1.25 ? bestRunIdx : -1;

        const p = idx * 4;
        this.attrGrid[p] = Math.round(clamp(groomed, 0, 1) * 255);
        this.attrGrid[p + 1] = Math.round(clamp(rock, 0, 1) * 255);
        const normAngle = ((corduroyAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        this.attrGrid[p + 2] = Math.round((normAngle / (Math.PI * 2)) * 255);
        this.attrGrid[p + 3] = Math.round(clamp(powder, 0, 1) * 255);
      }
    }
  }

  public getHeight(x: number, z: number): number {
    const fx = ((x + WORLD_HALF_SIZE) / WORLD_SIZE) * (CACHE_RES - 1);
    const fz = ((z + WORLD_HALF_SIZE) / WORLD_SIZE) * (CACHE_RES - 1);
    const ix = clamp(Math.floor(fx), 0, CACHE_RES - 2);
    const iz = clamp(Math.floor(fz), 0, CACHE_RES - 2);
    const tx = clamp(fx - ix, 0, 1);
    const tz = clamp(fz - iz, 0, 1);

    const i00 = iz * CACHE_RES + ix;
    const h00 = this.heightGrid[i00];
    const h10 = this.heightGrid[i00 + 1];
    const h01 = this.heightGrid[i00 + CACHE_RES];
    const h11 = this.heightGrid[i00 + CACHE_RES + 1];

    return (
      h00 * (1 - tx) * (1 - tz) +
      h10 * tx * (1 - tz) +
      h01 * (1 - tx) * tz +
      h11 * tx * tz
    );
  }

  public getNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const eps = 1.6;
    const hL = this.getHeight(x - eps, z);
    const hR = this.getHeight(x + eps, z);
    const hU = this.getHeight(x, z - eps);
    const hD = this.getHeight(x, z + eps);
    return out.set(hL - hR, 2 * eps, hU - hD).normalize();
  }

  public isNearLiftCorridor(x: number, z: number, clearance = 16): boolean {
    for (const lift of LIFTS) {
      const abx = lift.top.x - lift.bottom.x;
      const abz = lift.top.z - lift.bottom.z;
      const lenSq = abx * abx + abz * abz;
      const u = clamp(((x - lift.bottom.x) * abx + (z - lift.bottom.z) * abz) / lenSq, -0.04, 1.04);
      const px = lift.bottom.x + abx * u;
      const pz = lift.bottom.z + abz * u;
      if (Math.hypot(x - px, z - pz) < clearance) return true;
    }
    return false;
  }

  public sample(x: number, z: number): TerrainSample {
    const height = this.getHeight(x, z);
    const normal = this.getNormal(x, z);
    const slopeAngle = Math.acos(clamp(normal.y, -1, 1));

    const fx = ((x + WORLD_HALF_SIZE) / WORLD_SIZE) * (CACHE_RES - 1);
    const fz = ((z + WORLD_HALF_SIZE) / WORLD_SIZE) * (CACHE_RES - 1);
    const ix = clamp(Math.round(fx), 0, CACHE_RES - 1);
    const iz = clamp(Math.round(fz), 0, CACHE_RES - 1);
    const idx = iz * CACHE_RES + ix;
    const p = idx * 4;

    const groomedFactor = this.attrGrid[p] / 255;
    const rockFactor = this.attrGrid[p + 1] / 255;
    const corduroyAngle = (this.attrGrid[p + 2] / 255) * Math.PI * 2;
    const powderDepth = this.attrGrid[p + 3] / 255;

    const rIdx = this.runIndexGrid[idx];
    const run = rIdx >= 0 ? RUNS[rIdx] : null;
    let runDist = 999;
    if (run) {
      runDist = queryPolyline(x, z, run.points).dist;
    }

    let surface: SnowSurface = 'powder';
    if (rockFactor > 0.65) {
      surface = 'rock';
    } else if (run?.surface === 'park') {
      surface = 'park';
    } else if (run?.surface === 'ice' && groomedFactor < 0.3) {
      surface = 'ice';
    } else if (groomedFactor > 0.45) {
      surface = 'groomed';
    } else if (powderDepth < 0.55) {
      surface = 'packed';
    } else {
      surface = 'powder';
    }

    return {
      height,
      normal,
      slopeAngle,
      surface,
      groomedFactor,
      rockFactor,
      powderDepth,
      corduroyAngle,
      run,
      runDist,
      nearLiftCorridor: this.isNearLiftCorridor(x, z, 18),
    };
  }

  // Helper to get a smooth world point along a run polyline (t in 0..1)
  public getRunPoint(run: RunDefinition, t: number): { x: number; y: number; z: number; dirX: number; dirZ: number } {
    const segs = run.points.length - 1;
    const scaled = clamp(t, 0, 1) * segs;
    const idx = Math.min(segs - 1, Math.floor(scaled));
    const u = scaled - idx;
    const a = run.points[idx];
    const b = run.points[idx + 1];
    const x = a.x + (b.x - a.x) * u;
    const z = a.z + (b.z - a.z) * u;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    return { x, y: this.getHeight(x, z), z, dirX: dx / len, dirZ: dz / len };
  }
}
