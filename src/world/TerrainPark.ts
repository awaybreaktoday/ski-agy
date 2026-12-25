import * as THREE from 'three';
import type { RailSegment } from '../types';
import { MountainData, PARK_KICKERS, SUPERPIPE } from './MountainData';

/**
 * Timberline Terrain Park visual props & exact rail/box grind splines!
 * Kickers & the Superpipe snow transitions are sculpted cleanly directly into MountainData's heightfield;
 * this class builds the steel rails, wide butter boxes, rainbow rail, snowpark entry arch,
 * jump lip markers, and halfpipe blue edge-dye markers.
 */
export class TerrainPark {
  public readonly group = new THREE.Group();
  public readonly rails: RailSegment[] = [];

  constructor(private mountain: MountainData) {
    this.buildParkFeatures();
  }

  private buildParkFeatures(): void {
    const railMetal = new THREE.MeshStandardMaterial({
      color: 0xd96b27,
      roughness: 0.32,
      metalness: 0.72,
    });
    const boxTopMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf5,
      roughness: 0.22,
      metalness: 0.15,
    });
    const boxSideMat = new THREE.MeshStandardMaterial({
      color: 0x1d4b6e,
      roughness: 0.55,
      metalness: 0.25,
    });
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.5,
      metalness: 0.65,
    });

    // 1. Snowpark Overhead Entry Arch at top of Timberline Park (335, -120)
    this.buildParkArch(338, -112, 0.12);

    // 2. Define progressive jib line (Rails & Boxes parallel to the kicker line along Timberline Park!)
    const railSpecs: Array<{
      id: string;
      name: string;
      kind: 'rail' | 'box' | 'rainbow';
      x0: number;
      z0: number;
      x1: number;
      z1: number;
      height: number;
      width: number;
      midLift?: number;
    }> = [
      {
        id: 'park-box-1',
        name: 'Warmup Butter Box',
        kind: 'box',
        x0: 338,
        z0: -48,
        x1: 340,
        z1: -24,
        height: 0.55,
        width: 1.55,
      },
      {
        id: 'park-rail-flatdown',
        name: 'Timberline Down Rail',
        kind: 'rail',
        x0: 340,
        z0: 95,
        x1: 344,
        z1: 122,
        height: 0.92,
        width: 0.35,
      },
      {
        id: 'park-rainbow-1',
        name: 'Rainbow Arch Rail',
        kind: 'rainbow',
        x0: 356,
        z0: 245,
        x1: 360,
        z1: 274,
        height: 0.78,
        width: 0.42,
        midLift: 1.55,
      },
      {
        id: 'park-box-2',
        name: 'Pro Wide Dancefloor',
        kind: 'box',
        x0: 374,
        z0: 425,
        x1: 378,
        z1: 454,
        height: 0.68,
        width: 1.9,
      },
      {
        id: 'park-rail-pro',
        name: 'Base Plaza Battleship Rail',
        kind: 'rail',
        x0: 396,
        z0: 472,
        x1: 400,
        z1: 500,
        height: 1.0,
        width: 0.38,
      },
    ];

    for (const spec of railSpecs) {
      const y0 = this.mountain.getHeight(spec.x0, spec.z0) + spec.height;
      const y1 = this.mountain.getHeight(spec.x1, spec.z1) + spec.height;
      const seg: RailSegment = {
        id: spec.id,
        name: spec.name,
        kind: spec.kind,
        start: { x: spec.x0, y: y0, z: spec.z0 },
        end: { x: spec.x1, y: y1, z: spec.z1 },
        midLift: spec.midLift,
        width: spec.width,
      };
      this.rails.push(seg);
      this.buildRailMesh(seg, railMetal, boxTopMat, boxSideMat, postMat);
    }

    // 3. Kicker lip visual markers (authentic orange/black bamboo poles + soft airbrushed blue snow-dye lines!)
    const markerMat = new THREE.MeshStandardMaterial({ color: 0xd95f1e, roughness: 0.55 });
    const blackStripeMat = new THREE.MeshStandardMaterial({ color: 0x1e232a, roughness: 0.65 });

    // Soft feathered spray-painted snow dye texture (zero hard rectangular plane edges!)
    const dyeCanvas = document.createElement('canvas');
    dyeCanvas.width = 256;
    dyeCanvas.height = 64;
    const dctx = dyeCanvas.getContext('2d')!;
    dctx.clearRect(0, 0, 256, 64);
    const dg = dctx.createRadialGradient(128, 32, 6, 128, 32, 120);
    dg.addColorStop(0, 'rgba(34, 108, 192, 0.42)');
    dg.addColorStop(0.55, 'rgba(34, 108, 192, 0.22)');
    dg.addColorStop(1, 'rgba(34, 108, 192, 0.0)');
    dctx.fillStyle = dg;
    dctx.fillRect(0, 0, 256, 64);
    const dyeTex = new THREE.CanvasTexture(dyeCanvas);

    const blueDyeMat = new THREE.MeshStandardMaterial({
      map: dyeTex,
      transparent: true,
      roughness: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const upVec = new THREE.Vector3(0, 1, 0);
    for (const k of PARK_KICKERS) {
      const perpX = -k.dirZ;
      const perpZ = k.dirX;

      // Soft airbrushed snow-dye line hugging the exact kicker lip normal!
      const lipY = this.mountain.getHeight(k.x, k.z);
      const lipNorm = this.mountain.getNormal(k.x, k.z);
      const lipDye = new THREE.Mesh(new THREE.PlaneGeometry(k.width * 0.95, 1.35), blueDyeMat);
      lipDye.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), lipNorm);
      lipDye.position.set(k.x, lipY + 0.05, k.z);
      this.group.add(lipDye);
      void upVec;

      for (const side of [-1, 1]) {
        const lx = k.x + perpX * (k.width * 0.52) * side;
        const lz = k.z + perpZ * (k.width * 0.52) * side;
        const ly = this.mountain.getHeight(lx, lz);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.0, 6), markerMat);
        pole.position.set(lx, ly + 1.0, lz);
        this.group.add(pole);

        const landX = k.x + k.dirX * (k.gapLen + 3) + perpX * (k.width * 0.58) * side;
        const landZ = k.z + k.dirZ * (k.gapLen + 3) + perpZ * (k.width * 0.58) * side;
        const landY = this.mountain.getHeight(landX, landZ);
        const lPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6), blackStripeMat);
        lPole.position.set(landX, landY + 0.9, landZ);
        this.group.add(lPole);
      }
    }

    // 4. Superpipe rim dye markers (authentic blue alpine snow-dye poles along both halfpipe coping edges!)
    const pipeFlagMat = new THREE.MeshStandardMaterial({ color: 0x1e6fb8, roughness: 0.5 });
    for (let z = SUPERPIPE.startZ + 8; z <= SUPERPIPE.endZ - 8; z += 18) {
      for (const side of [-1, 1]) {
        const px = SUPERPIPE.centerX + side * (SUPERPIPE.halfWidth + 0.3);
        const py = this.mountain.getHeight(px, z);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 1.45, 6), pipeFlagMat);
        pole.position.set(px, py + 0.7, z);
        this.group.add(pole);
      }
    }
  }

  private buildRailMesh(
    seg: RailSegment,
    railMetal: THREE.Material,
    boxTopMat: THREE.Material,
    boxSideMat: THREE.Material,
    postMat: THREE.Material
  ): void {
    const steps = seg.midLift ? 14 : 6;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const lift = seg.midLift ? Math.sin(t * Math.PI) * seg.midLift : 0;
      pts.push(
        new THREE.Vector3(
          seg.start.x + (seg.end.x - seg.start.x) * t,
          seg.start.y + (seg.end.y - seg.start.y) * t + lift,
          seg.start.z + (seg.end.z - seg.start.z) * t
        )
      );
    }

    if (seg.kind === 'box') {
      const a = pts[0];
      const b = pts[pts.length - 1];
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const dir = b.clone().sub(a);
      const len = dir.length();

      const boxGroup = new THREE.Group();
      boxGroup.position.copy(mid);
      boxGroup.lookAt(b);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(seg.width, 0.52, len), boxSideMat);
      frame.position.y = -0.26;
      frame.castShadow = true;
      frame.receiveShadow = true;
      boxGroup.add(frame);

      const topSheet = new THREE.Mesh(new THREE.BoxGeometry(seg.width + 0.04, 0.06, len + 0.04), boxTopMat);
      topSheet.receiveShadow = true;
      boxGroup.add(topSheet);

      this.group.add(boxGroup);
    } else {
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, steps * 2, 0.075, 8, false);
      const railMesh = new THREE.Mesh(tubeGeo, railMetal);
      railMesh.castShadow = true;
      this.group.add(railMesh);

      // Vertical support stanchions down into the snow
      const postCount = 4;
      for (let i = 0; i < postCount; i++) {
        const t = 0.08 + (i / (postCount - 1)) * 0.84;
        const p = curve.getPoint(t);
        const groundY = this.mountain.getHeight(p.x, p.z);
        const h = Math.max(0.3, p.y - groundY + 0.35);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, h, 8), postMat);
        post.position.set(p.x, groundY + h * 0.5 - 0.18, p.z);
        post.castShadow = true;
        this.group.add(post);
      }
    }
  }

  private buildParkArch(x: number, z: number, yaw: number): void {
    const g = new THREE.Group();
    const y = this.mountain.getHeight(x, z);
    g.position.set(x, y, z);
    g.rotation.y = yaw;

    const timberMat = new THREE.MeshStandardMaterial({ color: 0x4b3626, roughness: 0.85 });
    for (const sx of [-7.5, 7.5]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 6.2, 8), timberMat);
      post.position.set(sx, 3.0, 0);
      post.castShadow = true;
      g.add(post);
    }

    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#c85a1c';
    ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 0, 512, 10);
    ctx.fillRect(0, 86, 512, 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 40px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TIMBERLINE TERRAIN PARK', 256, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;

    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(15.6, 1.5, 0.25),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 })
    );
    banner.position.set(0, 5.5, 0);
    banner.castShadow = true;
    g.add(banner);

    this.group.add(g);
  }
}
