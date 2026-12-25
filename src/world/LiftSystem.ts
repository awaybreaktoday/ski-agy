import * as THREE from 'three';
import type { LiftDefinition, SkierSnapshot } from '../types';
import type { ObstacleCollider } from '../skier/SkierPhysics';
import { LIFTS, MountainData } from './MountainData';

interface LiftChairInstance {
  group: THREE.Group;
  phase: number;
  swingPhase: number;
  hasRider: boolean;
}

interface LiftRuntime {
  def: LiftDefinition;
  towers: THREE.Vector3[];
  dirX: number;
  dirZ: number;
  perpX: number;
  perpZ: number;
  length: number;
  chairs: LiftChairInstance[];
  bottomWheel: THREE.Object3D;
  topWheel: THREE.Object3D;
  corralPos: THREE.Vector3;
  unloadPos: THREE.Vector3;
}

/**
 * 3 fully operational high-speed alpine chairlifts:
 * - Physical 3D cylindrical steel haul ropes sampled from the exact same catenary spline as the chairs
 *   so every grip clamps 100% flush onto the moving steel cable!
 * - Detailed tubular-steel chairlift carriers (curved hanger arm, clamp grip, cushioned bench,
 *   slatted backrest, armrests, safety bar, footrest, and seated AI skiers!)
 * - Galvanized lift towers with multi-wheel sheave trains and bright yellow padded crash mats!
 */
export class LiftSystem {
  public readonly group = new THREE.Group();
  public readonly colliders: ObstacleCollider[] = [];
  private lifts: LiftRuntime[] = [];

  private activeLift: LiftRuntime | null = null;
  private rideT = 0;
  private lastTowerIndex = -1;
  public fastForward = false;
  private playerChair!: THREE.Group;

  public nearbyLift: LiftDefinition | null = null;
  public onTowerPass?: () => void;
  public onBoard?: (lift: LiftDefinition) => void;
  public onUnload?: (lift: LiftDefinition) => void;

  constructor(private mountain: MountainData) {
    this.buildAllLifts();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x6b747e, roughness: 0.35, metalness: 0.78 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x242a33, roughness: 0.68, metalness: 0.12 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x1d4d73, roughness: 0.45, metalness: 0.25 });
    this.playerChair = this.buildChair(4, steelMat, seatMat, accentMat, false, 0);
    this.playerChair.visible = false;
    this.group.add(this.playerChair);
  }

  private sampleCatenaryPoint(
    towers: THREE.Vector3[],
    perpX: number,
    perpZ: number,
    u: number,
    side: -1 | 1
  ): { pos: THREE.Vector3; towerIdx: number } {
    const segCount = towers.length - 1;
    const clampedU = Math.max(0, Math.min(0.99999, u));
    const scaled = clampedU * segCount;
    const idx = Math.min(segCount - 1, Math.floor(scaled));
    const f = scaled - idx;

    const a = towers[idx];
    const b = towers[idx + 1];
    const gaugeHalf = 2.45;
    const sag = Math.sin(f * Math.PI) * 1.45;

    return {
      pos: new THREE.Vector3(
        a.x + (b.x - a.x) * f + perpX * gaugeHalf * side,
        a.y + (b.y - a.y) * f - sag,
        a.z + (b.z - a.z) * f + perpZ * gaugeHalf * side
      ),
      towerIdx: idx,
    };
  }

  private buildAllLifts(): void {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x737d87,
      roughness: 0.40,
      metalness: 0.76,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x2d343d,
      roughness: 0.42,
      metalness: 0.72,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x8e959e,
      roughness: 0.9,
      metalness: 0.05,
    });
    const padYellowMat = new THREE.MeshStandardMaterial({
      color: 0xd9a826,
      roughness: 0.62,
      metalness: 0.05,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x1d4d73,
      roughness: 0.48,
      metalness: 0.25,
    });
    const redMat = new THREE.MeshStandardMaterial({
      color: 0xb53428,
      roughness: 0.52,
      metalness: 0.18,
    });
    const seatMat = new THREE.MeshStandardMaterial({
      color: 0x222831,
      roughness: 0.70,
      metalness: 0.12,
    });
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0x2c323a,
      roughness: 0.35,
      metalness: 0.85,
    });

    for (const def of LIFTS) {
      const dx = def.top.x - def.bottom.x;
      const dz = def.top.z - def.bottom.z;
      const length = Math.hypot(dx, dz);
      const dirX = dx / length;
      const dirZ = dz / length;
      const perpX = -dirZ;
      const perpZ = dirX;
      const yaw = Math.atan2(dirX, dirZ);

      const towers: THREE.Vector3[] = [];
      const totalStations = def.towerCount + 2;

      for (let i = 0; i < totalStations; i++) {
        const u = i / (totalStations - 1);
        const x = def.bottom.x + dx * u;
        const z = def.bottom.z + dz * u;
        const groundY = this.mountain.getHeight(x, z);
        const towerClearance =
          i === 0 || i === totalStations - 1 ? 4.6 : 11.2 + Math.sin(u * Math.PI) * 2.4;
        towers.push(new THREE.Vector3(x, groundY + towerClearance, z));

        if (i > 0 && i < totalStations - 1) {
          this.buildTower(
            x,
            groundY,
            z,
            towerClearance,
            yaw,
            steelMat,
            darkSteelMat,
            concreteMat,
            padYellowMat
          );
          this.colliders.push({ x, z, radius: 1.25, kind: 'tower' });
        }
      }

      const botY = this.mountain.getHeight(def.bottom.x, def.bottom.z);
      const topY = this.mountain.getHeight(def.top.x, def.top.z);
      const bottomWheel = this.buildTerminal(
        def.bottom.x,
        botY,
        def.bottom.z,
        yaw,
        def.name,
        true,
        steelMat,
        darkSteelMat,
        concreteMat,
        accentMat,
        redMat
      );
      const topWheel = this.buildTerminal(
        def.top.x,
        topY,
        def.top.z,
        yaw + Math.PI,
        def.name,
        false,
        steelMat,
        darkSteelMat,
        concreteMat,
        accentMat,
        redMat
      );

      this.colliders.push({
        x: def.bottom.x - dirX * 5.2,
        z: def.bottom.z - dirZ * 5.2,
        radius: 3.1,
        kind: 'building',
      });
      this.colliders.push({
        x: def.top.x + dirX * 5.2,
        z: def.top.z + dirZ * 5.2,
        radius: 3.1,
        kind: 'building',
      });

      // Build REAL 3D cylindrical steel haul ropes sampled cleanly along exact catenary spline!
      for (const side of [-1, 1] as const) {
        const totalSamples = (towers.length - 1) * 14;
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= totalSamples; k++) {
          const u = k / totalSamples;
          pts.push(this.sampleCatenaryPoint(towers, perpX, perpZ, u, side).pos);
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, totalSamples, 0.042, 5, false);
        const cableMesh = new THREE.Mesh(tubeGeo, cableMat);
        this.group.add(cableMesh);
      }

      // Build detailed tubular-frame chairlift carriers!
      const chairs: LiftChairInstance[] = [];
      for (let c = 0; c < def.chairCount; c++) {
        const hasRider = c % 2 === 0;
        const chairGroup = this.buildChair(def.capacity, steelMat, seatMat, accentMat, hasRider, c);
        this.group.add(chairGroup);
        chairs.push({
          group: chairGroup,
          phase: c / def.chairCount,
          swingPhase: c * 1.7,
          hasRider,
        });
      }

      const corralPos = new THREE.Vector3(
        def.bottom.x + perpX * 2.45 + dirX * 5.5,
        this.mountain.getHeight(
          def.bottom.x + perpX * 2.45 + dirX * 5.5,
          def.bottom.z + perpZ * 2.45 + dirZ * 5.5
        ),
        def.bottom.z + perpZ * 2.45 + dirZ * 5.5
      );
      const unloadPos = new THREE.Vector3(
        def.top.x + perpX * 2.45 - dirX * 7.5,
        this.mountain.getHeight(
          def.top.x + perpX * 2.45 - dirX * 7.5,
          def.top.z + perpZ * 2.45 - dirZ * 7.5
        ),
        def.top.z + perpZ * 2.45 - dirZ * 7.5
      );

      this.lifts.push({
        def,
        towers,
        dirX,
        dirZ,
        perpX,
        perpZ,
        length,
        chairs,
        bottomWheel,
        topWheel,
        corralPos,
        unloadPos,
      });
    }
  }

  private buildTower(
    x: number,
    groundY: number,
    z: number,
    height: number,
    yaw: number,
    steelMat: THREE.Material,
    darkSteelMat: THREE.Material,
    concreteMat: THREE.Material,
    padYellowMat: THREE.Material
  ): void {
    const g = new THREE.Group();
    g.position.set(x, groundY, z);
    g.rotation.y = yaw;

    // Snow-banked foundation plinth + authentic yellow padded ski-resort tower crash mat!
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.45, 0.9, 10), concreteMat);
    base.position.y = 0.25;
    g.add(base);

    const crashPad = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.72, 2.3, 12), padYellowMat);
    crashPad.position.y = 1.45;
    crashPad.castShadow = true;
    g.add(crashPad);

    // Tapered galvanized steel tubular mast + maintenance ladder
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.56, height + 0.6, 10), steelMat);
    mast.position.y = height * 0.5 + 0.2;
    mast.castShadow = true;
    g.add(mast);

    // Horizontal crossarm T-bar + catwalk service rail
    const crossarm = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.40, 0.44), steelMat);
    crossarm.position.y = height + 0.22;
    crossarm.castShadow = true;
    g.add(crossarm);

    const railTop = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.06, 0.06), darkSteelMat);
    railTop.position.set(0, height + 0.95, -0.35);
    g.add(railTop);

    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 0.18), steelMat);
      strut.position.set(side * 1.15, height - 0.52, 0);
      strut.rotation.z = side * 0.58;
      g.add(strut);

      // Detailed 6-wheel sheave train rocker beam right at cable height!
      const sheaveBeam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 2.65), darkSteelMat);
      sheaveBeam.position.set(side * 2.45, height + 0.06, 0);
      g.add(sheaveBeam);

      for (let w = -2; w <= 2; w++) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.11, 10), steelMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side * 2.45, height - 0.12, w * 0.48);
        g.add(wheel);
      }
    }

    this.group.add(g);
  }

  private buildTerminal(
    x: number,
    groundY: number,
    z: number,
    yaw: number,
    name: string,
    isBottom: boolean,
    steelMat: THREE.Material,
    darkSteelMat: THREE.Material,
    concreteMat: THREE.Material,
    accentMat: THREE.Material,
    redMat: THREE.Material
  ): THREE.Object3D {
    const g = new THREE.Group();
    g.position.set(x, groundY, z);
    g.rotation.y = yaw;

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.2, 11.0), concreteMat);
    plinth.position.set(0, 0.3, -2.5);
    plinth.receiveShadow = true;
    g.add(plinth);

    for (const sx of [-2.4, 2.4]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 5.2, 10), steelMat);
      col.position.set(sx, 2.7, -3.5);
      col.castShadow = true;
      g.add(col);
    }

    const housing = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.1, 10.4), accentMat);
    housing.position.set(0, 5.7, -1.8);
    housing.castShadow = true;
    g.add(housing);

    const snowRoof = new THREE.Mesh(
      new THREE.BoxGeometry(7.0, 0.45, 10.6),
      new THREE.MeshStandardMaterial({ color: 0xeaf0f7, roughness: 0.72 })
    );
    snowRoof.position.set(0, 6.9, -1.8);
    g.add(snowRoof);

    // Operator booth positioned cleanly outside the downhill return side (+X local) clearing 6-pack chair sweep!
    const booth = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.8, 3.0), darkSteelMat);
    booth.position.set(5.2, 1.8, -1.5);
    booth.castShadow = true;
    g.add(booth);

    const winMat = new THREE.MeshStandardMaterial({
      color: 0xffd599,
      emissive: 0xffaa44,
      emissiveIntensity: 0.55,
      roughness: 0.2,
    });
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.36, 1.15, 2.2), winMat);
    win.position.set(5.2, 2.25, -1.5);
    g.add(win);

    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, 4.55, 0.2);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.16, 8, 24), redMat);
    rim.rotation.x = Math.PI / 2;
    wheelGroup.add(rim);
    for (let s = 0; s < 6; s++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.14, 0.14), darkSteelMat);
      spoke.rotation.y = (s * Math.PI) / 6;
      wheelGroup.add(spoke);
    }
    g.add(wheelGroup);

    // Loading corral gates & overhead sign centered on the UPHILL side (-X local = +perp world = corralPos!)
    if (isBottom) {
      const fenceMat = new THREE.MeshStandardMaterial({ color: 0xc95224, roughness: 0.68 });
      for (const sx of [-0.8, -4.2]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.05, 8.5), fenceMat);
        rail.position.set(sx, 0.65, 5.8);
        g.add(rail);
      }
      const archL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.4, 8), steelMat);
      archL.position.set(-0.8, 1.7, 9.8);
      g.add(archL);
      const archR = archL.clone();
      archR.position.set(-4.2, 1.7, 9.8);
      g.add(archR);

      const signTex = this.makeLiftSignTexture(name);
      const signMesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, 0.85, 0.14),
        new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 })
      );
      signMesh.position.set(-2.5, 3.3, 9.8);
      g.add(signMesh);
    }

    this.group.add(g);
    return wheelGroup;
  }

  private makeLiftSignTexture(name: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#18344d';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#e8eef5';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 116);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.toUpperCase(), 256, 48);
    ctx.fillStyle = '#f0a642';
    ctx.font = '600 22px Inter, sans-serif';
    ctx.fillText('LOADING ZONE · SKI IN OR PRESS F', 256, 92);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Realistic tubular-steel detachable alpine chairlift carrier!
   * Origin (0,0,0) sits EXACTLY on the steel haul rope center so the spring-clamp grip
   * locks seamlessly onto the cable at every point along the catenary!
   */
  private buildChair(
    capacity: number,
    steelMat: THREE.Material,
    seatMat: THREE.Material,
    accentMat: THREE.Material,
    hasRider: boolean,
    seed: number
  ): THREE.Group {
    const g = new THREE.Group();
    const width = capacity >= 6 ? 2.75 : capacity >= 4 ? 2.15 : 1.7;

    // 1. Detachable spring-clamp cable grip centered right on (0,0,0)!
    const gripBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.20, 0.42), steelMat);
    g.add(gripBody);
    const gripJaw = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.36, 8), steelMat);
    gripJaw.rotation.x = Math.PI / 2;
    g.add(gripJaw);

    // 2. Curved galvanized tubular hanger arm sweeping cleanly behind the riders' heads!
    const hangerPts = [
      new THREE.Vector3(0, -0.05, 0),
      new THREE.Vector3(0, -0.75, -0.18),
      new THREE.Vector3(0, -1.65, -0.30),
      new THREE.Vector3(0, -2.35, -0.22),
    ];
    const hangerGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hangerPts), 10, 0.042, 7, false);
    const hanger = new THREE.Mesh(hangerGeo, steelMat);
    hanger.castShadow = true;
    g.add(hanger);

    // 3. Tubular steel bail frame holding seat & armrests
    const topBail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, width, 8), steelMat);
    topBail.rotation.z = Math.PI / 2;
    topBail.position.set(0, -1.72, -0.24);
    g.add(topBail);

    const botBail = topBail.clone();
    botBail.position.set(0, -2.40, -0.18);
    g.add(botBail);

    // Side tubular uprights & padded armrests!
    for (const side of [-1, 1]) {
      const sx = side * (width * 0.49);
      const upright = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.72, 8), steelMat);
      upright.position.set(sx, -2.06, -0.21);
      g.add(upright);

      const armrest = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.56, 8), steelMat);
      armrest.rotation.x = Math.PI / 2;
      armrest.position.set(sx, -2.04, 0.06);
      g.add(armrest);

      const frontPost = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.38, 8), steelMat);
      frontPost.position.set(sx, -2.23, 0.32);
      g.add(frontPost);
    }

    // 4. Cushioned padded seat bench & slatted alpine backrest (with visible open gaps like real chairs!)
    const bench = new THREE.Mesh(new THREE.BoxGeometry(width - 0.08, 0.11, 0.52), seatMat);
    bench.position.set(0, -2.35, 0.06);
    bench.castShadow = true;
    g.add(bench);

    for (const by of [-2.12, -1.94, -1.78]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(width - 0.10, 0.11, 0.055), accentMat);
      slat.position.set(0, by, -0.21);
      g.add(slat);
    }

    // 5. Lowered tubular safety restraint bar + ski footrest stems!
    const safetyBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, width - 0.14, 8), steelMat);
    safetyBar.rotation.z = Math.PI / 2;
    safetyBar.position.set(0, -1.96, 0.34);
    g.add(safetyBar);

    for (const sx of [-width * 0.25, width * 0.25]) {
      const footStem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.78, 6), steelMat);
      footStem.position.set(sx, -2.35, 0.36);
      g.add(footStem);
      const footPeg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 6), steelMat);
      footPeg.rotation.z = Math.PI / 2;
      footPeg.position.set(sx, -2.74, 0.38);
      g.add(footPeg);
    }

    // Optional seated AI rider silhouette
    if (hasRider) {
      const jacketColors = [0x2a6285, 0xc74d2c, 0x2f6848, 0xd49c2f, 0x87303e, 0xd4dce6];
      const rider = new THREE.Group();
      rider.name = 'chair-rider';
      rider.position.set(((seed % 3) - 1) * 0.42, -2.25, 0.06);

      const torso = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.16, 0.32, 6, 8),
        new THREE.MeshStandardMaterial({ color: jacketColors[seed % jacketColors.length], roughness: 0.72 })
      );
      torso.position.y = 0.32;
      rider.add(torso);

      const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.115, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0x282f38, roughness: 0.35 })
      );
      helmet.position.y = 0.68;
      rider.add(helmet);

      const legMat = new THREE.MeshStandardMaterial({ color: 0x2c333d, roughness: 0.78 });
      for (const sx of [-0.11, 0.11]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.14), legMat);
        leg.position.set(sx, -0.22, 0.22);
        rider.add(leg);
        const ski = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 1.55), legMat);
        ski.position.set(sx, -0.5, 0.32);
        ski.rotation.x = -0.18;
        rider.add(ski);
      }
      g.add(rider);
    }

    return g;
  }

  private sampleCablePose(
    lift: LiftRuntime,
    loopPhase: number
  ): { pos: THREE.Vector3; yaw: number; towerIdx: number; goingUp: boolean } {
    const goingUp = loopPhase < 0.5;
    const u = goingUp ? loopPhase * 2 : 1 - (loopPhase - 0.5) * 2;
    const side: -1 | 1 = goingUp ? 1 : -1;
    const sample = this.sampleCatenaryPoint(lift.towers, lift.perpX, lift.perpZ, u, side);
    const baseYaw = Math.atan2(lift.dirX, lift.dirZ);
    return {
      pos: sample.pos,
      yaw: goingUp ? baseYaw : baseYaw + Math.PI,
      towerIdx: sample.towerIdx,
      goingUp,
    };
  }

  public tryBoardNearby(s: SkierSnapshot): boolean {
    if (s.onLiftId) return false;
    for (const lift of this.lifts) {
      const dist = Math.hypot(s.x - lift.corralPos.x, s.z - lift.corralPos.z);
      if (dist < 22) {
        this.boardLift(lift, s);
        return true;
      }
    }
    return false;
  }

  public boardLiftById(id: string, s: SkierSnapshot): boolean {
    const lift = this.lifts.find((l) => l.def.id === id);
    if (!lift) return false;
    this.boardLift(lift, s);
    return true;
  }

  private boardLift(lift: LiftRuntime, s: SkierSnapshot): void {
    this.activeLift = lift;
    this.rideT = 0.015;
    this.lastTowerIndex = 0;
    this.fastForward = false;
    s.onLiftId = lift.def.id;
    s.liftProgress = 0;
    s.grounded = false;
    s.grinding = false;
    s.crashed = false;
    s.vx = 0;
    s.vy = 0;
    s.vz = 0;
    this.onBoard?.(lift.def);
  }

  public cancelRide(): void {
    this.activeLift = null;
    this.fastForward = false;
    this.playerChair.visible = false;
  }

  public skipToTop(s: SkierSnapshot): void {
    if (!this.activeLift) return;
    this.rideT = 0.995;
    this.unloadPlayer(s);
  }

  private unloadPlayer(s: SkierSnapshot): void {
    const lift = this.activeLift;
    if (!lift) return;
    this.activeLift = null;
    this.fastForward = false;
    this.playerChair.visible = false;

    const unloadDirX = -lift.dirX;
    const unloadDirZ = -lift.dirZ;
    const ux = lift.unloadPos.x;
    const uz = lift.unloadPos.z;
    const uy = this.mountain.getHeight(ux, uz);
    const unorm = this.mountain.getNormal(ux, uz);
    const outHeading = Math.atan2(unloadDirX, unloadDirZ);

    s.onLiftId = null;
    s.liftProgress = 0;
    s.x = ux;
    s.y = uy;
    s.z = uz;
    s.heading = outHeading;
    s.velHeading = outHeading;
    s.vx = Math.sin(outHeading) * 6.5;
    s.vz = Math.cos(outHeading) * 6.5;
    s.vy = -(s.vx * unorm.x + s.vz * unorm.z) / Math.max(0.25, unorm.y);
    s.speed = 6.5;
    s.grounded = true;
    s.airTime = 0;
    this.onUnload?.(lift.def);
  }

  public update(dt: number, time: number, s: SkierSnapshot, interactPressed: boolean): void {
    if (this.activeLift && !s.onLiftId) {
      this.cancelRide();
    }

    for (const lift of this.lifts) {
      const loopLen = lift.length * 2;
      const dPhase = (lift.def.speed / loopLen) * dt;
      lift.bottomWheel.rotation.y += dt * 1.45;
      lift.topWheel.rotation.y += dt * 1.45;

      for (const ch of lift.chairs) {
        ch.phase = (ch.phase + dPhase) % 1;
        const pose = this.sampleCablePose(lift, ch.phase);
        ch.group.position.copy(pose.pos);
        ch.group.rotation.y = pose.yaw;
        ch.group.rotation.z = Math.sin(time * 1.5 + ch.swingPhase) * 0.038;
        ch.group.rotation.x = Math.cos(time * 1.1 + ch.swingPhase) * 0.025;

        const rider = ch.group.getObjectByName('chair-rider');
        if (rider) rider.visible = pose.goingUp;
      }
    }

    if (this.activeLift && s.onLiftId) {
      const lift = this.activeLift;
      if (interactPressed) {
        this.skipToTop(s);
        return;
      }

      const speedMult = this.fastForward ? 4.5 : 1.35;
      this.rideT += ((lift.def.speed * speedMult) / lift.length) * dt;
      s.liftProgress = Math.min(1, this.rideT);

      const pose = this.sampleCablePose(lift, this.rideT * 0.5);
      this.playerChair.visible = true;
      this.playerChair.position.copy(pose.pos);
      this.playerChair.rotation.set(
        Math.cos(time * 1.1) * 0.022,
        pose.yaw,
        Math.sin(time * 1.5) * 0.028
      );

      s.x = pose.pos.x;
      s.y = pose.pos.y - 2.28;
      s.z = pose.pos.z;
      s.heading = pose.yaw;
      s.velHeading = pose.yaw;
      s.speed = lift.def.speed * speedMult;

      if (pose.towerIdx !== this.lastTowerIndex) {
        this.lastTowerIndex = pose.towerIdx;
        if (pose.towerIdx > 0) this.onTowerPass?.();
      }

      if (this.rideT >= 0.992) {
        this.unloadPlayer(s);
      }
      return;
    }

    this.nearbyLift = null;
    for (const lift of this.lifts) {
      const dist = Math.hypot(s.x - lift.corralPos.x, s.z - lift.corralPos.z);
      if (dist < 22) {
        this.nearbyLift = lift.def;
        if (interactPressed || (dist < 6.2 && s.speed < 6.8 && s.grounded)) {
          this.boardLift(lift, s);
          return;
        }
      }
    }
  }
}
