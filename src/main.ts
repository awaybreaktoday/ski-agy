import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import './style.css';
import type { WeatherId } from './types';
import { MountainData, RUNS, LIFTS } from './world/MountainData';
import { SnowTracks } from './world/SnowTracks';
import { TerrainMesh } from './world/TerrainMesh';
import { Atmosphere, WEATHER_PRESETS } from './world/Atmosphere';
import { Environment } from './world/Environment';
import { LiftSystem } from './world/LiftSystem';
import { TerrainPark } from './world/TerrainPark';
import { RaceSystem } from './world/RaceSystem';
import { SkierPhysics } from './skier/SkierPhysics';
import { PLAYER_OUTFIT, SkierRig } from './skier/SkierRig';
import { TrickSystem } from './skier/TrickSystem';
import { AISkiers } from './skier/AISkiers';
import { FollowCamera } from './camera/FollowCamera';
import { SnowSpray } from './vfx/SnowSpray';
import { SkiAudio } from './audio/SkiAudio';
import { InputManager } from './input/InputManager';
import { HUD } from './ui/HUD';
import { TrailMap } from './ui/TrailMap';

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;

  // Renderer with physically-based ACES Filmic tone mapping & crisp soft shadows!
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    66,
    window.innerWidth / window.innerHeight,
    0.18,
    5400
  );

  // Subtle camera-sensor highlight bloom (bright sunlit snow glints & night stadium floodlights!)
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.18, // delicate optical bloom strength
    0.42, // soft radius
    0.94  // high threshold so only bright highlights & floodlamps bloom!
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  // 1. Build One Single Continuous Open Mountain (Zero Loading Screens!)
  const mountain = new MountainData();

  // Start player gliding smoothly out from top of Alpine Avenue / Mid-Mountain overlooking the valley, lift, trees, and distant peaks!
  const startX = -22;
  const startZ = -65;

  const snowTracks = new SnowTracks(startX, startZ);
  const environment = new Environment(mountain);
  const terrain = new TerrainMesh(mountain, snowTracks, environment.floodLightPositions);
  const atmosphere = new Atmosphere(scene);
  const lifts = new LiftSystem(mountain);
  const park = new TerrainPark(mountain);
  const races = new RaceSystem(mountain);
  const spray = new SnowSpray();

  scene.add(terrain.mesh);
  scene.add(environment.group);
  scene.add(lifts.group);
  scene.add(park.group);
  scene.add(races.group);
  scene.add(spray.points);

  // Combine all physical obstacle colliders (trees, boulders, lift towers, lodges)
  const allColliders = [...environment.colliders, ...lifts.colliders];

  // 2. Player Skier Physics, Articulated Rig, Trick System & Follow-Cam
  const physics = new SkierPhysics(mountain, startX, startZ);
  const playerRig = new SkierRig(PLAYER_OUTFIT, true);
  scene.add(playerRig.root);

  const aiSkiers = new AISkiers(mountain, 30);
  scene.add(aiSkiers.group);

  const tricks = new TrickSystem();
  const followCam = new FollowCamera(camera, mountain);
  const audio = new SkiAudio();

  // Unlock procedural Web Audio on first user interaction
  const unlockAudioOnce = () => {
    audio.unlock();
    window.removeEventListener('keydown', unlockAudioOnce);
    window.removeEventListener('pointerdown', unlockAudioOnce);
  };
  window.addEventListener('keydown', unlockAudioOnce);
  window.addEventListener('pointerdown', unlockAudioOnce);

  // 3. Minimal Filmic HUD & Interactive Alpine Trail Map
  const hud = new HUD(hudRoot);
  const trailMap = new TrailMap(hudRoot, mountain, {
    onSelectWeather: (wid) => {
      atmosphere.setWeather(wid, false);
    },
    onDropAtRun: (run) => {
      races.cancelRace();
      lifts.cancelRide();
      const pt = mountain.getRunPoint(run, 0.02);
      const heading = Math.atan2(pt.dirX, pt.dirZ);
      physics.teleport(pt.x, pt.z, heading, 6.0);
      snowTracks.resetAround(pt.x, pt.z);
      followCam.snapTo(physics.state);
    },
    onBoardLift: (liftId) => {
      lifts.boardLiftById(liftId, physics.state);
    },
    onToggleAudio: () => audio.toggleMute(),
  });

  // 4. Unified Keyboard + Gamepad Input
  const input = new InputManager(canvas, {
    onToggleCamera: () => {
      followCam.cycleMode();
    },
    onCycleWeather: () => {
      const preset = atmosphere.cycleWeather();
      trailMap.highlightWeather(preset.id);
    },
    onToggleMap: () => {
      trailMap.toggle();
    },
    onToggleHud: () => {
      hud.toggleCleanMode();
    },
    onTogglePause: () => {
      trailMap.toggle();
    },
    onLiftFastForward: () => {
      if (physics.state.onLiftId) {
        lifts.fastForward = !lifts.fastForward;
      }
    },
  });

  // 5. Wire tactile feedback callbacks (Audio + VFX + Camera Dip + Controller Haptics + Tricks)
  physics.onJump = () => {
    spray.emitBurst(physics.state.x, physics.state.y, physics.state.z, 12, 0.65);
    input.vibrate(65, 0.18, 0.1);
  };

  physics.onLand = (impactV, quality) => {
    tricks.handleLanding(physics.state, quality);
    const power = Math.min(1.4, impactV / 11);
    spray.emitBurst(physics.state.x, physics.state.y, physics.state.z, quality === 'crash' ? 42 : 22, power);
    audio.playLandingThump(power);
    followCam.triggerLandingDip(power);
    input.vibrate(quality === 'crash' ? 240 : 95, 0.35 * power, 0.4 * power);
  };

  physics.onCrash = () => {
    spray.emitBurst(physics.state.x, physics.state.y, physics.state.z, 46, 1.35);
    audio.playLandingThump(1.3);
    input.vibrate(260, 0.65, 0.75);
  };

  physics.onRailMount = () => {
    input.vibrate(70, 0.25, 0.15);
  };

  physics.onRailDismount = (rail, duration) => {
    tricks.handleRailDismount(rail, duration);
  };

  tricks.onTrickScored = (ev) => {
    hud.showTrick(ev);
  };

  lifts.onTowerPass = () => {
    audio.playTowerClack();
    input.vibrate(45, 0.12, 0.08);
  };

  lifts.onBoard = (lift) => {
    hud.showRaceBanner(`Riding ${lift.name} · Drag mouse to look around`, 3500);
    snowTracks.breakTrack('player');
  };

  lifts.onUnload = (lift) => {
    hud.showRaceBanner(`Unloaded from ${lift.name} · Pick your next line`, 3200);
    followCam.snapTo(physics.state);
  };

  races.onRaceStart = (course) => {
    audio.playRaceBeep(980, 0.14);
    hud.showRaceBanner(`${course.name} Started!`, 2000);
  };

  races.onGatePass = (_idx, _total, clean) => {
    audio.playRaceBeep(clean ? 1120 : 320, clean ? 0.06 : 0.18);
  };

  races.onRaceFinish = (course, time, medal) => {
    audio.playRaceBeep(1320, 0.22);
    hud.showRaceBanner(`${course.name} · ${time.toFixed(2)}s (${medal})`, 5000);
  };

  // Snap camera immediately on first frame
  followCam.snapTo(physics.state);

  // Handle viewport resize cleanly
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  });

  // Expose structured inspection/demo API for verification & testing
  (window as unknown as Record<string, unknown>).__ALPENLINE__ = {
    runs: RUNS,
    lifts: LIFTS,
    courses: races.courses,
    rails: park.rails,
    getState: () => ({
      player: { ...physics.state, currentRunName: physics.state.currentRun?.name ?? null },
      weather: atmosphere.currentId,
      cameraMode: followCam.mode,
      hudHidden: hud.hidden,
      mapOpen: trailMap.isOpen,
      totalScore: tricks.totalScore,
      aiCount: aiSkiers.agents.length,
      race: { ...races.state },
      nearbyLift: lifts.nearbyLift?.id ?? null,
    }),
    setWeather: (id: WeatherId) => {
      atmosphere.setWeather(id, true);
      trailMap.highlightWeather(id);
    },
    setCameraMode: (mode: 'follow' | 'close' | 'pov' | 'orbit') => {
      followCam.mode = mode;
    },
    setCleanHud: (clean: boolean) => {
      if (hud.hidden !== clean) hud.toggleCleanMode();
    },
    toggleMap: (open: boolean) => {
      trailMap.setOpen(open);
    },
    teleportWorld: (x: number, z: number, heading = 0, speed = 16) => {
      races.cancelRace();
      lifts.cancelRide();
      physics.teleport(x, z, heading, speed);
      snowTracks.resetAround(x, z);
      followCam.snapTo(physics.state);
      return true;
    },
    teleportToRun: (runId: string, progress = 0.08, speed = 16) => {
      const run = RUNS.find((r) => r.id === runId);
      if (!run) return false;
      races.cancelRace();
      lifts.cancelRide();
      const pt = mountain.getRunPoint(run, progress);
      const heading = Math.atan2(pt.dirX, pt.dirZ);
      physics.teleport(pt.x, pt.z, heading, speed);
      snowTracks.resetAround(pt.x, pt.z);
      followCam.snapTo(physics.state);
      return true;
    },
    teleportToLiftBottom: (liftId: string) => {
      const lift = LIFTS.find((l) => l.id === liftId);
      if (!lift) return false;
      races.cancelRace();
      lifts.cancelRide();
      const dx = lift.top.x - lift.bottom.x;
      const dz = lift.top.z - lift.bottom.z;
      const len = Math.hypot(dx, dz) || 1;
      const perpX = -dz / len;
      const perpZ = dx / len;
      const bx = lift.bottom.x + perpX * 2.45 + (dx / len) * 14;
      const bz = lift.bottom.z + perpZ * 2.45 + (dz / len) * 14;
      const heading = Math.atan2(lift.bottom.x - bx, lift.bottom.z - bz);
      physics.teleport(bx, bz, heading, 4.0);
      snowTracks.resetAround(bx, bz);
      followCam.snapTo(physics.state);
      return true;
    },
    boardLift: (liftId: string) => {
      return lifts.boardLiftById(liftId, physics.state);
    },
    skipLiftToTop: () => {
      lifts.skipToTop(physics.state);
      followCam.snapTo(physics.state);
    },
    setScriptedInput: (override: Record<string, unknown> | null) => {
      input.scriptedOverride = override;
    },
  };

  // 6. Main 60fps Fixed-Smooth Game Loop
  const clock = new THREE.Clock();
  const tmpPlayerPos = new THREE.Vector3();
  const tmpNormal = new THREE.Vector3();
  let elapsed = 0;

  function stepSimulation(dt: number, inState = input.poll()): void {
    // Quick reset on current run if stuck (R key)
    if (inState.resetPressed && !trailMap.isOpen) {
      if (physics.state.onLiftId) {
        lifts.skipToTop(physics.state);
      } else {
        races.cancelRace();
        const curRun = physics.state.currentRun ?? RUNS[0];
        const pt = mountain.getRunPoint(curRun, 0.04);
        physics.teleport(pt.x, pt.z, Math.atan2(pt.dirX, pt.dirZ), 6.0);
        snowTracks.resetAround(pt.x, pt.z);
        followCam.snapTo(physics.state);
      }
    }

    if (!trailMap.isOpen) {
      elapsed += dt;

      lifts.update(dt, elapsed, physics.state, inState.interactPressed);
      physics.step(dt, inState, park.rails, allColliders);
      tricks.update(dt, physics.state);
      races.update(dt, physics.state);

      mountain.getNormal(physics.state.x, physics.state.z, tmpNormal);
      playerRig.update(dt, physics.state, tmpNormal, elapsed);
      playerRig.root.visible = followCam.mode !== 'pov' || Boolean(physics.state.onLiftId);

      snowTracks.updateOrigin(physics.state.x, physics.state.z);
      const powderDepth = physics.state.surface === 'powder' ? 0.95 : physics.state.surface === 'packed' ? 0.55 : 0.25;
      snowTracks.stampSkier(
        'player',
        physics.state.x,
        physics.state.z,
        physics.state.heading,
        physics.state.grounded && !physics.state.onLiftId,
        physics.state.carveForce,
        physics.state.skidIntensity,
        powderDepth
      );

      if (physics.state.grounded && !physics.state.onLiftId && !physics.state.crashed) {
        spray.emitCarveSpray(
          physics.state.x,
          physics.state.y,
          physics.state.z,
          physics.state.vx,
          physics.state.vz,
          physics.state.heading,
          physics.state.edgeAngle,
          physics.state.carveForce,
          physics.state.skidIntensity,
          physics.state.surface
        );
      }

      aiSkiers.update(dt, elapsed, physics.state.x, physics.state.z, snowTracks, spray);
      followCam.update(dt, physics.state, inState, environment.colliders);

      tmpPlayerPos.set(physics.state.x, physics.state.y, physics.state.z);
      atmosphere.update(dt, elapsed, camera.position, tmpPlayerPos, terrain, environment, renderer);

      const activeWeather = WEATHER_PRESETS[atmosphere.currentId];
      spray.update(dt, activeWeather.sunColor, activeWeather.nightAmount);
      audio.update(physics.state, activeWeather.snowfallIntensity);
    }

    hud.update(
      physics.state,
      atmosphere.getCurrentPreset(),
      followCam.mode,
      lifts.nearbyLift,
      lifts.fastForward,
      tricks.liveAirCallout,
      tricks.totalScore,
      races.state,
      inState.gamepadConnected
    );

    if (trailMap.isOpen) {
      trailMap.update(
        physics.state,
        aiSkiers.agents.map((a) => ({ x: a.snapshot.x, z: a.snapshot.z })),
        races.state
      );
    }
  }

  ((window as unknown as Record<string, Record<string, unknown>>).__ALPENLINE__).stepSim = (
    steps = 30,
    dt = 1 / 60
  ) => {
    for (let i = 0; i < steps; i++) {
      stepSimulation(dt);
    }
    composer.render();
  };

  function animate(): void {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    stepSimulation(dt);
    composer.render();
  }

  animate();
}

bootstrap();
