export type SnowSurface = 'groomed' | 'packed' | 'powder' | 'ice' | 'park' | 'rock';

export type RunDifficulty = 'green' | 'blue' | 'black' | 'double-black' | 'park' | 'race';

export type WeatherId = 'bluebird' | 'alpenglow' | 'snowstorm' | 'night';

export type CameraMode = 'follow' | 'close' | 'pov' | 'orbit';

export type GrabType = 'none' | 'mute' | 'indy' | 'tail' | 'nose' | 'japan';

export interface Vec2 {
  x: number;
  z: number;
}

export interface RunDefinition {
  id: string;
  name: string;
  difficulty: RunDifficulty;
  surface: SnowSurface;
  width: number;
  points: Vec2[];
  description: string;
  elevationDrop: number;
  lengthMeters: number;
  floodlit?: boolean;
}

export interface LiftDefinition {
  id: string;
  name: string;
  type: 'quad' | 'sixpack' | 'triple';
  bottom: Vec2;
  top: Vec2;
  speed: number; // m/s
  chairCount: number;
  towerCount: number;
  capacity: number;
}

export interface RailSegment {
  id: string;
  name: string;
  kind: 'rail' | 'box' | 'rainbow';
  start: { x: number; y: number; z: number };
  end: { x: number; y: number; z: number };
  midLift?: number; // arc height for rainbow rail
  width: number;
}

export interface KickerFeature {
  id: string;
  name: string;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  width: number;
  runupLen: number;
  lipHeight: number;
  gapLen: number;
  landingLen: number;
}

export interface RaceGate {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  width: number;
  color: 'red' | 'blue';
  index: number;
}

export interface RaceCourse {
  id: string;
  name: string;
  discipline: 'Giant Slalom' | 'Downhill';
  gates: RaceGate[];
  goldTime: number;
  silverTime: number;
  bronzeTime: number;
}

export interface InputState {
  steer: number;        // -1 (left) to +1 (right)
  tuck: number;         // 0 to 1
  brake: number;        // 0 to 1
  pitch: number;        // -1 (backflip) to +1 (frontflip)
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  jumpJustReleased: boolean;
  grab: GrabType;
  interactPressed: boolean;
  resetPressed: boolean;
  cameraOrbitX: number;
  cameraOrbitY: number;
  gamepadConnected: boolean;
  gamepadName: string;
}

export interface SkierSnapshot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;           // m/s
  heading: number;         // radians, 0 = +Z (down mountain)
  velHeading: number;      // velocity direction
  slipAngle: number;       // difference between ski heading & velocity
  edgeAngle: number;       // radians, negative = carving left, positive = carving right
  leanAngle: number;       // body lean into turn
  angulation: number;      // upper-body counter-lean
  kneeCompression: number; // 0 (extended) to 1 (deep crouch/landing)
  crouchCharge: number;    // 0 to 1 jump pre-load
  tuckAmount: number;      // 0 to 1 aero tuck
  grounded: boolean;
  airTime: number;
  grinding: boolean;
  grindRailId: string | null;
  grindBalance: number;    // -1 to 1
  crashed: boolean;
  crashTimer: number;
  onLiftId: string | null;
  liftProgress: number;    // 0..1 along lift
  surface: SnowSurface;
  slopeAngle: number;      // radians
  pitchAngle: number;      // airborne pitch (flips)
  rollAngle: number;       // airborne roll
  airSpinTotal: number;    // accumulated radians in air
  airFlipTotal: number;    // accumulated flip radians
  grab: GrabType;
  polePlantSide: -1 | 0 | 1;
  polePlantTimer: number;
  carveForce: number;      // 0..1+ lateral G intensity
  skidIntensity: number;   // 0..1 snow spray from skidding/braking
  currentRun: RunDefinition | null;
  turnPhase: number;       // rhythmic turn oscillation
}

export interface TrickEvent {
  label: string;
  points: number;
  quality: 'clean' | 'sketchy' | 'stomped';
  timestamp: number;
}

export interface RaceLiveState {
  active: boolean;
  courseId: string | null;
  courseName: string;
  elapsed: number;
  nextGateIndex: number;
  totalGates: number;
  missedGates: number;
  lastFinishTime: number | null;
  lastMedal: 'Gold' | 'Silver' | 'Bronze' | 'Finish' | null;
  bestTimes: Record<string, number>;
}
