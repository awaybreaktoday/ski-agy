import * as THREE from 'three';
import type { RaceCourse, RaceGate, RaceLiveState, SkierSnapshot } from '../types';
import { MountainData, RUNS } from './MountainData';

const STORAGE_KEY = 'alpenline_race_bests_v1';

export class RaceSystem {
  public readonly group = new THREE.Group();
  public readonly courses: RaceCourse[] = [];
  public readonly state: RaceLiveState = {
    active: false,
    courseId: null,
    courseName: '',
    elapsed: 0,
    nextGateIndex: 0,
    totalGates: 0,
    missedGates: 0,
    lastFinishTime: null,
    lastMedal: null,
    bestTimes: {},
  };

  private activeCourse: RaceCourse | null = null;
  private prevPos = new THREE.Vector2();
  private hasPrev = false;

  // Translucent ghost racer showing your pace!
  private ghostGroup = new THREE.Group();
  private ghostProgress = 0;

  public onRaceStart?: (course: RaceCourse) => void;
  public onGatePass?: (gateIdx: number, total: number, clean: boolean) => void;
  public onRaceFinish?: (course: RaceCourse, time: number, medal: 'Gold' | 'Silver' | 'Bronze' | 'Finish') => void;

  constructor(private mountain: MountainData) {
    this.loadBestTimes();
    this.buildCourses();
    this.buildGhost();
  }

  private loadBestTimes(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) this.state.bestTimes = JSON.parse(raw);
    } catch {
      // ignore storage failure
    }
  }

  private saveBestTimes(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state.bestTimes));
    } catch {
      // ignore
    }
  }

  private buildCourses(): void {
    // 1. Granite Giant Slalom (18 alternating red & blue GS gates down Granite Downhill!)
    const graniteRun = RUNS.find((r) => r.id === 'granite-downhill')!;
    const gsGates: RaceGate[] = [];
    const gsCount = 16;
    for (let i = 0; i < gsCount; i++) {
      const t = 0.06 + (i / (gsCount - 1)) * 0.86;
      const pt = this.mountain.getRunPoint(graniteRun, t);
      const perpX = -pt.dirZ;
      const perpZ = pt.dirX;
      const side = i === 0 || i === gsCount - 1 ? 0 : i % 2 === 0 ? 1 : -1;
      const lateralOffset = side * 8.2;
      gsGates.push({
        x: pt.x + perpX * lateralOffset,
        z: pt.z + perpZ * lateralOffset,
        dirX: pt.dirX,
        dirZ: pt.dirZ,
        width: i === 0 || i === gsCount - 1 ? 11 : 9.2,
        color: i % 2 === 0 ? 'red' : 'blue',
        index: i,
      });
    }
    this.courses.push({
      id: 'granite-gs',
      name: 'Granite Giant Slalom',
      discipline: 'Giant Slalom',
      gates: gsGates,
      goldTime: 36.0,
      silverTime: 43.0,
      bronzeTime: 52.0,
    });

    // 2. Alpine Express Super-G (12 wide fast gates cleanly WEST of the Alpine Express chairlift line!)
    const alpineRun = RUNS.find((r) => r.id === 'alpine-avenue')!;
    const dhGates: RaceGate[] = [];
    const dhCount = 12;
    for (let i = 0; i < dhCount; i++) {
      const t = 0.08 + (i / (dhCount - 1)) * 0.74;
      const pt = this.mountain.getRunPoint(alpineRun, t);
      const perpX = -pt.dirZ; // points WEST (-X) since dirZ > 0
      const perpZ = pt.dirX;
      const side = i === 0 || i === dhCount - 1 ? 0 : i % 2 === 0 ? -1 : 1;
      // Positive offset along perpX (-1) shifts cleanly WEST (-X), well clear of Alpine Express towers & cables!
      const offsetWest = i === dhCount - 1 ? 20 : i === 0 ? 15 : 16 + side * 6.0;
      dhGates.push({
        x: pt.x + perpX * offsetWest,
        z: pt.z + perpZ * offsetWest,
        dirX: pt.dirX,
        dirZ: pt.dirZ,
        width: 13.5,
        color: i % 2 === 0 ? 'blue' : 'red',
        index: i,
      });
    }
    this.courses.push({
      id: 'alpine-dh',
      name: 'Alpine Super-G',
      discipline: 'Downhill',
      gates: dhGates,
      goldTime: 27.0,
      silverTime: 33.5,
      bronzeTime: 42.0,
    });

    // Render all articulated slalom gates with flex-joint collars & authentic blue course-dye snow markings!
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc22a24, roughness: 0.42 });
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x1d59a8, roughness: 0.42 });
    const collarMat = new THREE.MeshStandardMaterial({ color: 0x1e2329, roughness: 0.65 });
    const dyeMat = new THREE.MeshStandardMaterial({
      color: 0x2c6eb8,
      transparent: true,
      opacity: 0.34,
      roughness: 0.9,
      depthWrite: false,
    });
    const redPanelMat = new THREE.MeshStandardMaterial({
      color: 0xc9322a,
      roughness: 0.74,
      side: THREE.DoubleSide,
    });
    const bluePanelMat = new THREE.MeshStandardMaterial({
      color: 0x2262b8,
      roughness: 0.74,
      side: THREE.DoubleSide,
    });

    for (const course of this.courses) {
      for (let i = 0; i < course.gates.length; i++) {
        const g = course.gates[i];
        const isStart = i === 0;
        const isFinish = i === course.gates.length - 1;
        const perpX = -g.dirZ;
        const perpZ = g.dirX;
        const yaw = Math.atan2(g.dirX, g.dirZ);

        if (isStart || isFinish) {
          this.buildBannerArch(g, isStart ? `${course.name.toUpperCase()} · START` : 'FINISH', isStart ? '#1b4f78' : '#b82924');
        } else {
          const poleMat = g.color === 'red' ? redMat : blueMat;
          const panelMat = g.color === 'red' ? redPanelMat : bluePanelMat;
          for (const side of [-1, 1]) {
            const gx = g.x + perpX * (g.width * 0.5) * side;
            const gz = g.z + perpZ * (g.width * 0.5) * side;
            const gy = this.mountain.getHeight(gx, gz);

            const gatePair = new THREE.Group();
            gatePair.position.set(gx, gy, gz);
            gatePair.rotation.y = yaw;

            // Articulated flex-hinge base collar
            const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.18, 6), collarMat);
            collar.position.set(0, 0.09, 0);
            gatePair.add(collar);

            const innerPole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.05, 6), poleMat);
            innerPole.position.set(0, 1.02, 0);
            innerPole.castShadow = true;
            gatePair.add(innerPole);

            // In gatePair local space (rotY = atan2(dirX, dirZ)), +X points in -perp, so -side extends cleanly outward!
            const outerPole = innerPole.clone();
            outerPole.position.set(-side * 0.72, 1.02, 0);
            gatePair.add(outerPole);

            const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.55), panelMat);
            panel.position.set(-side * 0.36, 1.55, 0);
            gatePair.add(panel);

            // Subtle blue snow-dye course line around gate base (authentic World Cup FIS look!)
            const dye = new THREE.Mesh(new THREE.CircleGeometry(1.15, 12), dyeMat);
            dye.rotation.x = -Math.PI / 2;
            dye.position.set(-side * 0.36, 0.06, 0);
            gatePair.add(dye);

            this.group.add(gatePair);
          }
        }
      }
    }
  }

  private buildBannerArch(gate: RaceGate, label: string, bgColor: string): void {
    const g = new THREE.Group();
    const y = this.mountain.getHeight(gate.x, gate.z);
    g.position.set(gate.x, y, gate.z);
    g.rotation.y = Math.atan2(gate.dirX, gate.dirZ);

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.45, metalness: 0.5 });
    const halfW = gate.width * 0.54;
    for (const sx of [-halfW, halfW]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.6, 8), poleMat);
      p.position.set(sx, 2.3, 0);
      p.castShadow = true;
      g.add(p);
    }

    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 80;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, 512, 80);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 42);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;

    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(gate.width * 1.12, 1.1, 0.18),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 })
    );
    banner.position.set(0, 4.15, 0);
    g.add(banner);

    this.group.add(g);
  }

  private buildGhost(): void {
    const ghostMat = new THREE.MeshBasicMaterial({
      color: 0x3b8ce8,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    for (const sx of [-0.18, 0.18]) {
      const ski = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 2.2), ghostMat);
      ski.position.set(sx, 0.06, 0);
      this.ghostGroup.add(ski);
    }
    this.ghostGroup.visible = false;
    this.group.add(this.ghostGroup);
  }

  public cancelRace(): void {
    this.activeCourse = null;
    this.state.active = false;
    this.state.courseId = null;
    this.ghostGroup.visible = false;
    this.hasPrev = false;
  }

  public update(dt: number, s: SkierSnapshot): void {
    if (s.onLiftId) {
      if (this.state.active) this.cancelRace();
      this.hasPrev = false;
      return;
    }

    const curX = s.x;
    const curZ = s.z;

    if (!this.hasPrev) {
      this.prevPos.set(curX, curZ);
      this.hasPrev = true;
      return;
    }

    // 1. Check if player skied through any course's Start Gate!
    if (!this.activeCourse) {
      for (const course of this.courses) {
        const startGate = course.gates[0];
        if (this.crossedGatePlane(startGate, this.prevPos.x, this.prevPos.y, curX, curZ, startGate.width * 0.65)) {
          this.activeCourse = course;
          this.state.active = true;
          this.state.courseId = course.id;
          this.state.courseName = course.name;
          this.state.elapsed = 0;
          this.state.nextGateIndex = 1;
          this.state.totalGates = course.gates.length;
          this.state.missedGates = 0;
          this.state.lastFinishTime = null;
          this.state.lastMedal = null;
          this.ghostProgress = 0;
          this.ghostGroup.visible = Boolean(this.state.bestTimes[course.id]);
          this.onRaceStart?.(course);
          break;
        }
      }
    } else {
      // 2. Active race update!
      const course = this.activeCourse;
      this.state.elapsed += dt;

      // Update Gold-pace Ghost Racer gliding along gate spline!
      const targetTime = this.state.bestTimes[course.id] ?? course.goldTime;
      this.ghostProgress = Math.min(1, this.state.elapsed / targetTime);
      const segs = course.gates.length - 1;
      const gIdx = Math.min(segs - 1, Math.floor(this.ghostProgress * segs));
      const gU = this.ghostProgress * segs - gIdx;
      const gA = course.gates[gIdx];
      const gB = course.gates[gIdx + 1];
      const gx = gA.x + (gB.x - gA.x) * gU;
      const gz = gA.z + (gB.z - gA.z) * gU;
      this.ghostGroup.position.set(gx, this.mountain.getHeight(gx, gz), gz);

      // Check crossing next gate plane (either cleanly inside gate or missed outside -> +2s penalty)
      const gate = course.gates[this.state.nextGateIndex];
      if (gate) {
        const prevDot = (this.prevPos.x - gate.x) * gate.dirX + (this.prevPos.y - gate.z) * gate.dirZ;
        const curDot = (curX - gate.x) * gate.dirX + (curZ - gate.z) * gate.dirZ;

        if (prevDot <= 0 && curDot >= 0) {
          const perpX = -gate.dirZ;
          const perpZ = gate.dirX;
          const lateral = Math.abs((curX - gate.x) * perpX + (curZ - gate.z) * perpZ);
          const clean = lateral <= gate.width * 0.62;
          if (!clean) {
            this.state.missedGates += 1;
            this.state.elapsed += 2.0; // Realistic missed-gate time penalty
          }
          this.onGatePass?.(this.state.nextGateIndex, course.gates.length, clean);
          this.state.nextGateIndex += 1;

          if (this.state.nextGateIndex >= course.gates.length) {
            this.finishRace(course);
          }
        } else if (curDot > 42) {
          // Skied far off-course -> cancel race cleanly
          this.cancelRace();
        }
      }
    }

    this.prevPos.set(curX, curZ);
  }

  private crossedGatePlane(
    gate: RaceGate,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    halfWidth: number
  ): boolean {
    const d0 = (x0 - gate.x) * gate.dirX + (z0 - gate.z) * gate.dirZ;
    const d1 = (x1 - gate.x) * gate.dirX + (z1 - gate.z) * gate.dirZ;
    if (d0 <= 0 && d1 >= 0 && Math.abs(d1 - d0) < 20) {
      const perpX = -gate.dirZ;
      const perpZ = gate.dirX;
      const lat = Math.abs((x1 - gate.x) * perpX + (z1 - gate.z) * perpZ);
      return lat <= halfWidth;
    }
    return false;
  }

  private finishRace(course: RaceCourse): void {
    const finalTime = this.state.elapsed;
    let medal: 'Gold' | 'Silver' | 'Bronze' | 'Finish' = 'Finish';
    if (finalTime <= course.goldTime) medal = 'Gold';
    else if (finalTime <= course.silverTime) medal = 'Silver';
    else if (finalTime <= course.bronzeTime) medal = 'Bronze';

    const prevBest = this.state.bestTimes[course.id];
    if (!prevBest || finalTime < prevBest) {
      this.state.bestTimes[course.id] = finalTime;
      this.saveBestTimes();
    }

    this.state.active = false;
    this.state.lastFinishTime = finalTime;
    this.state.lastMedal = medal;
    this.activeCourse = null;
    this.ghostGroup.visible = false;
    this.onRaceFinish?.(course, finalTime, medal);
  }
}
