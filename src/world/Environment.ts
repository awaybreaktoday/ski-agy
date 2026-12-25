import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ObstacleCollider } from '../skier/SkierPhysics';
import { MountainData, noise2D, RUNS, WORLD_HALF_SIZE } from './MountainData';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Dense photorealistic alpine resort environment:
 * - ~4,200 instanced lush snow-laden Norway spruce trees (soft feathered needle clusters,
 *   natural tree-well snow mounds at trunks, dense forest run borders & real tight Whispering Glades!)
 * - Fractured multi-shard angular granite cliff outcrops with wind-drifted snow skirts (no round gumdrops!)
 * - Timber & stone alpine chalets at Base Village, Mid-Mountain Refuge, and Summit Patrol Hut
 * - Authentic trailhead signboards & numbered alpine piste poles for all 10 runs
 * - Natural sagging weathered-orange woven B-netting with snow-buried bottom skirt
 * - Detailed stadium floodlight towers with soft atmospheric glare halos at night
 */
export class Environment {
  public readonly group = new THREE.Group();
  public readonly colliders: ObstacleCollider[] = [];
  public readonly floodLightPositions: THREE.Vector3[] = [];

  private chaletWindowMats: THREE.MeshStandardMaterial[] = [];
  private floodLampMats: THREE.MeshStandardMaterial[] = [];
  private floodGlowSprites: THREE.Sprite[] = [];

  constructor(private mountain: MountainData) {
    this.buildFloodlights();
    this.buildSpruceForest();
    this.buildBoulders();
    this.buildAlpineVillageAndLodges();
    this.buildPisteMarkersAndSigns();
    this.buildSafetyNetting();
  }

  private createSpruceBoughTexture(): THREE.CanvasTexture {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const rand = seededRand(88317);

    // Rich fuller evergreen foliage base so boughs read with lush organic volume (not thin sticks!)
    for (let b = 0; b < 55; b++) {
      const f = rand();
      const cy = size * (0.12 + f * 0.78);
      const halfW = size * (0.06 + f * 0.36);
      const cx = size * 0.5 + (rand() * 2 - 1) * halfW;
      const r = 24 + rand() * 34;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
      const tone = rand();
      const col = tone < 0.4 ? '28, 52, 38' : tone < 0.75 ? '38, 66, 48' : '48, 76, 56';
      g.addColorStop(0, `rgba(${col}, 0.94)`);
      g.addColorStop(0.65, `rgba(${col}, 0.72)`);
      g.addColorStop(1, `rgba(${col}, 0.0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hundreds of soft natural pine-needle tufts for feathered organic edges!
    const twigCount = 30;
    for (let t = 0; t < twigCount; t++) {
      const f = t / (twigCount - 1);
      const cy = size * (0.90 - f * 0.80);
      const maxSpan = size * (0.46 * (1 - f * 0.72));

      for (const side of [-1, 1]) {
        const len = maxSpan * (0.65 + rand() * 0.38);
        const angle = side * (0.55 + (1 - f) * 0.36 + (rand() - 0.5) * 0.24) - Math.PI / 2;
        const ex = size * 0.5 + Math.cos(angle) * len;
        const ey = cy + Math.sin(angle) * len * 0.65;

        for (let n = 0; n < 24; n++) {
          const u = n / 24;
          const nx = size * 0.5 + (ex - size * 0.5) * u;
          const ny = cy + (ey - cy) * u;
          const needleLen = (18 + rand() * 22) * (1 - f * 0.36);

          for (let k = 0; k < 3; k++) {
            const na = angle + (rand() - 0.5) * 1.5;
            const shade = rand();
            ctx.strokeStyle =
              shade < 0.33 ? '#203b2b' : shade < 0.68 ? '#2d4e39' : '#3a5d45';
            ctx.lineWidth = 3.2 + rand() * 2.0;
            ctx.beginPath();
            ctx.moveTo(nx, ny);
            ctx.lineTo(nx + Math.cos(na) * needleLen, ny + Math.sin(na) * needleLen);
            ctx.stroke();
          }
        }
      }
    }

    // Soft powdery alpine snow blankets resting naturally across upper boughs (blended softly, never stark white cutouts!)
    for (let s = 0; s < 130; s++) {
      const f = rand();
      const y = size * (0.12 + f * 0.72);
      const halfW = size * (0.06 + f * 0.31);
      const x = size * 0.5 + (rand() * 2 - 1) * halfW;
      const rx = 12 + rand() * 24;
      const ry = 7 + rand() * 14;

      const g = ctx.createRadialGradient(x, y, 2, x, y, rx);
      g.addColorStop(0, 'rgba(232, 240, 249, 0.86)');
      g.addColorStop(0.55, 'rgba(216, 228, 242, 0.55)');
      g.addColorStop(1, 'rgba(200, 218, 236, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, (rand() - 0.5) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private buildSpruceForest(): void {
    const rand = seededRand(42077);
    const treeTransforms: Array<{
      x: number;
      y: number;
      z: number;
      scale: number;
      rotY: number;
      leanX: number;
      leanZ: number;
    }> = [];

    // 1. Dedicated dense skiable glade stands inside Whispering Glades (leaving organic winding lanes between trees!)
    const gladesRun = RUNS.find((r) => r.id === 'whispering-glades')!;
    for (let i = 0; i < 420; i++) {
      const t = 0.04 + rand() * 0.88;
      const pt = this.mountain.getRunPoint(gladesRun, t);
      const perpX = -pt.dirZ;
      const perpZ = pt.dirX;
      // Leave a natural winding ~9m skiable powder corridor while framing dense glade islands on both sides!
      const rawLat = (rand() * 2 - 1) * 58;
      const windingCenter = Math.sin(t * Math.PI * 5.0) * 10;
      if (Math.abs(rawLat - windingCenter) < 6.8) continue;
      const gx = pt.x + perpX * rawLat + (rand() - 0.5) * 10;
      const gz = pt.z + perpZ * rawLat + (rand() - 0.5) * 10;
      const sample = this.mountain.sample(gx, gz);
      if (sample.height > 430 || sample.nearLiftCorridor) continue;
      if (sample.run && sample.run.id !== 'whispering-glades' && sample.runDist < sample.run.width * 0.56 + 4) continue;

      const scale = 0.72 + rand() * 0.82;
      treeTransforms.push({
        x: gx,
        y: sample.height - 0.35,
        z: gz,
        scale,
        rotY: rand() * Math.PI * 2,
        leanX: (rand() - 0.5) * 0.05,
        leanZ: (rand() - 0.5) * 0.05,
      });
      this.colliders.push({ x: gx, z: gz, radius: 0.78 * scale, kind: 'tree' });
    }

    // 2. Dense mountain-wide alpine spruce forest lining all lower & mid runs (~3,800 more trees!)
    const maxAttempts = 18000;
    for (let i = 0; i < maxAttempts && treeTransforms.length < 4200; i++) {
      const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 80);
      const z = -540 + rand() * 1480;
      const sample = this.mountain.sample(x, z);

      const treelineElev = 425 + (noise2D(x * 0.008, z * 0.008) - 0.5) * 85;
      if (sample.height > treelineElev) continue;
      if (sample.rockFactor > 0.38) continue;
      if (sample.slopeAngle > 0.74) continue;
      if (sample.nearLiftCorridor) continue;

      if (z > 760 && Math.abs(x) < 145) continue;
      if (Math.hypot(x + 15, z + 90) < 58) continue;

      if (sample.run) {
        if (sample.run.id === 'whispering-glades') {
          continue; // Handled above with tailored skiable glade spacing
        } else {
          if (sample.runDist < sample.run.width * 0.55 + 4.5) continue;
        }
      }

      const cluster = noise2D(x * 0.015 + 7.1, z * 0.015 - 3.4);
      if (cluster < 0.22 && rand() > 0.28) continue;

      const elevFactor = 1 - Math.max(0, (sample.height - 210) / 250);
      const scale = (0.70 + rand() * 0.85) * (0.72 + elevFactor * 0.58);

      treeTransforms.push({
        x,
        y: sample.height - 0.35,
        z,
        scale,
        rotY: rand() * Math.PI * 2,
        leanX: (rand() - 0.5) * 0.06,
        leanZ: (rand() - 0.5) * 0.06,
      });

      if (Math.abs(x) < 680 && z > -550 && z < 870) {
        this.colliders.push({ x, z, radius: 0.44 * scale, kind: 'tree' });
      }
    }

    // Trunk + snow-drifted base mound so every tree sits naturally embedded in snow (zero bare stick bottoms!)
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.32, 9.6, 7);
    trunkGeo.translate(0, 4.8, 0);

    const snowMoundGeo = new THREE.SphereGeometry(1.55, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
    snowMoundGeo.scale(1.0, 0.42, 1.0);
    snowMoundGeo.translate(0, 0.05, 0);

    // Richer, fuller layered pine-bough crown starting low near the snowdrift!
    const boughCards: THREE.BufferGeometry[] = [];
    const bRand = seededRand(13579);
    const layers = 10;
    for (let layer = 0; layer < layers; layer++) {
      const f = layer / (layers - 1);
      const yBase = 1.0 + f * 10.2;
      const cardsInLayer = layer < 7 ? 5 : 4;
      const cardLen = (3.85 - f * 2.65) * (0.9 + bRand() * 0.22);
      const cardWid = cardLen * 0.94;

      for (let c = 0; c < cardsInLayer; c++) {
        const yaw = (c / cardsInLayer) * Math.PI * 2 + layer * 0.83 + (bRand() - 0.5) * 0.28;
        const card = new THREE.PlaneGeometry(cardWid, cardLen, 2, 2);
        const p = card.attributes.position as THREE.BufferAttribute;
        for (let vi = 0; vi < p.count; vi++) {
          const vx = p.getX(vi);
          const vy = p.getY(vi);
          const u = (vy + cardLen * 0.5) / cardLen;
          const archZ = -u * u * 0.62 - Math.abs(vx) * 0.14;
          p.setXYZ(vi, vx, vy + cardLen * 0.44, archZ);
        }
        const pitch = 0.94 + (1 - f) * 0.38 + (bRand() - 0.5) * 0.14;
        card.rotateX(pitch);
        card.rotateY(yaw);
        card.translate(0, yBase + (bRand() - 0.5) * 0.4, 0);
        card.computeVertexNormals();
        boughCards.push(card.toNonIndexed());
      }
    }

    for (let s = 0; s < 2; s++) {
      const topCard = new THREE.PlaneGeometry(1.55, 2.6);
      topCard.rotateY((s * Math.PI) / 2);
      topCard.translate(0, 11.9, 0);
      boughCards.push(topCard.toNonIndexed());
    }

    const mergedBoughs = mergeGeometries(boughCards, false)!;
    const boughTex = this.createSpruceBoughTexture();

    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x423228,
      roughness: 0.94,
      metalness: 0.02,
    });
    const moundMat = new THREE.MeshStandardMaterial({
      color: 0xe6eff8,
      roughness: 0.85,
      metalness: 0.01,
    });
    const boughMat = new THREE.MeshStandardMaterial({
      map: boughTex,
      alphaTest: 0.26,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0.02,
    });

    const count = treeTransforms.length;
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const moundInst = new THREE.InstancedMesh(snowMoundGeo, moundMat, count);
    const boughInst = new THREE.InstancedMesh(mergedBoughs, boughMat, count);

    boughInst.castShadow = true;
    boughInst.receiveShadow = true;
    moundInst.receiveShadow = true;
    trunkInst.castShadow = true;

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const tr = treeTransforms[i];
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(tr.leanX, tr.rotY, tr.leanZ);
      dummy.scale.set(tr.scale, tr.scale * (0.92 + (i % 6) * 0.032), tr.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      moundInst.setMatrixAt(i, dummy.matrix);
      boughInst.setMatrixAt(i, dummy.matrix);

      const v = 0.88 + (i % 7) * 0.03;
      tint.setRGB(v * 0.96, v, v * 0.98);
      boughInst.setColorAt(i, tint);
    }

    trunkInst.instanceMatrix.needsUpdate = true;
    moundInst.instanceMatrix.needsUpdate = true;
    boughInst.instanceMatrix.needsUpdate = true;
    if (boughInst.instanceColor) boughInst.instanceColor.needsUpdate = true;

    this.group.add(trunkInst, moundInst, boughInst);
  }

  /**
   * Build craggy, fractured multi-shard alpine granite rock outcrops with snow-dusted ledges
   * (replacing smooth round half-sphere boulders!).
   */
  private buildBoulders(): void {
    const rand = seededRand(99103);
    const rocks: Array<{
      x: number;
      y: number;
      z: number;
      sx: number;
      sy: number;
      sz: number;
      rx: number;
      ry: number;
      rz: number;
    }> = [];

    for (let i = 0; i < 1600 && rocks.length < 240; i++) {
      const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 120);
      const z = -940 + rand() * 1720;
      const sample = this.mountain.sample(x, z);

      const highAlpine = sample.height > 390 || sample.rockFactor > 0.30;
      if (!highAlpine) continue;
      if (sample.nearLiftCorridor) continue;
      if (sample.run && (sample.run.surface === 'groomed' || sample.run.surface === 'packed') && sample.runDist < sample.run.width * 0.62) continue;
      if (sample.run && sample.run.id === 'timberline-park') continue;

      const s = 1.6 + rand() * 4.8;
      rocks.push({
        x,
        y: sample.height - s * 0.35,
        z,
        sx: s * (0.95 + rand() * 0.75),
        sy: s * (0.55 + rand() * 0.55),
        sz: s * (0.80 + rand() * 0.70),
        rx: (rand() - 0.5) * 0.35,
        ry: rand() * Math.PI * 2,
        rz: (rand() - 0.5) * 0.35,
      });

      if (Math.abs(x) < 650 && z > -860 && z < 840) {
        this.colliders.push({ x, z, radius: s * 0.72, kind: 'rock' });
      }
    }

    // Build an angular fractured multi-slab alpine granite outcrop (3 sharp faceted shards merged!)
    const shards: THREE.BufferGeometry[] = [];
    const shardSpecs = [
      { ox: 0, oy: 0.25, oz: 0, sx: 1.2, sy: 0.9, sz: 0.85, ry: 0.2, rz: 0.12 },
      { ox: 0.65, oy: 0.05, oz: 0.25, sx: 0.85, sy: 0.65, sz: 0.72, ry: 1.1, rz: -0.18 },
      { ox: -0.58, oy: 0.0, oz: -0.22, sx: 0.78, sy: 0.52, sz: 0.68, ry: 2.3, rz: 0.24 },
    ];
    for (const sp of shardSpecs) {
      const g = new THREE.OctahedronGeometry(1.0, 1);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let vi = 0; vi < p.count; vi++) {
        const vx = p.getX(vi);
        const vy = p.getY(vi);
        const vz = p.getZ(vi);
        // Sharp angular fracture distortion!
        const n = 0.68 + 0.52 * Math.abs(Math.sin(vx * 3.1 + vy * 2.4) * Math.cos(vz * 2.9 - vx * 1.7));
        p.setXYZ(vi, vx * sp.sx * n, vy * sp.sy * n, vz * sp.sz * n);
      }
      g.rotateZ(sp.rz);
      g.rotateY(sp.ry);
      g.translate(sp.ox, sp.oy, sp.oz);
      const nonIdx = g.toNonIndexed();
      nonIdx.computeVertexNormals();
      shards.push(nonIdx);
    }

    const outcropGeo = mergeGeometries(shards, false)!;
    // Paint vertex colors so upper faces carry frost/snow dusting while vertical fractures expose cool slate granite!
    const op = outcropGeo.attributes.position as THREE.BufferAttribute;
    const on = outcropGeo.attributes.normal as THREE.BufferAttribute;
    const cols = new Float32Array(op.count * 3);
    const cTmp = new THREE.Color();
    for (let i = 0; i < op.count; i++) {
      const ny = on.getY(i);
      const snowTop = THREE.MathUtils.smoothstep(ny, 0.52, 0.82);
      cTmp.setRGB(0.32, 0.35, 0.40).lerp(new THREE.Color(0xdce6f2), snowTop * 0.82);
      cols[i * 3] = cTmp.r;
      cols[i * 3 + 1] = cTmp.g;
      cols[i * 3 + 2] = cTmp.b;
    }
    outcropGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));

    const rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });

    const rockInst = new THREE.InstancedMesh(outcropGeo, rockMat, rocks.length);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.rx, r.ry, r.rz);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    this.group.add(rockInst);
  }

  private buildAlpineVillageAndLodges(): void {
    const chalets = [
      { x: -58, z: 855, w: 18, d: 13, h: 7.5, rot: 0.18 },
      { x: 52, z: 852, w: 15, d: 11, h: 6.5, rot: -0.22 },
      { x: -94, z: 840, w: 12, d: 10, h: 5.8, rot: 0.34 },
      { x: 88, z: 836, w: 13, d: 10, h: 6.0, rot: -0.35 },
      { x: -58, z: -115, w: 14, d: 10, h: 5.8, rot: 0.25 },
      { x: 38, z: -855, w: 9.5, d: 7.5, h: 4.4, rot: -0.3 },
    ];

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6c7178, roughness: 0.92 });
    const larchMat = new THREE.MeshStandardMaterial({ color: 0x5c3e28, roughness: 0.85 });
    const roofSnowMat = new THREE.MeshStandardMaterial({ color: 0xecf2f8, roughness: 0.72 });
    const darkRoofMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.75 });

    for (const ch of chalets) {
      const g = new THREE.Group();
      const y = this.mountain.getHeight(ch.x, ch.z);
      g.position.set(ch.x, y - 0.5, ch.z);
      g.rotation.y = ch.rot;

      const groundFloor = new THREE.Mesh(new THREE.BoxGeometry(ch.w, ch.h * 0.45, ch.d), stoneMat);
      groundFloor.position.y = ch.h * 0.225;
      groundFloor.castShadow = true;
      groundFloor.receiveShadow = true;
      g.add(groundFloor);

      const upperFloor = new THREE.Mesh(new THREE.BoxGeometry(ch.w * 0.96, ch.h * 0.55, ch.d * 0.96), larchMat);
      upperFloor.position.y = ch.h * 0.72;
      upperFloor.castShadow = true;
      g.add(upperFloor);

      const roofH = ch.d * 0.36;
      const roofGeo = new THREE.ConeGeometry(Math.hypot(ch.w, ch.d) * 0.56, roofH, 4);
      roofGeo.rotateY(Math.PI / 4);
      const roof = new THREE.Mesh(roofGeo, darkRoofMat);
      roof.position.y = ch.h + roofH * 0.44;
      roof.scale.set((ch.w / Math.hypot(ch.w, ch.d)) * 1.48, 1, (ch.d / Math.hypot(ch.w, ch.d)) * 1.48);
      roof.castShadow = true;
      g.add(roof);

      const snowRoof = new THREE.Mesh(roofGeo, roofSnowMat);
      snowRoof.position.y = ch.h + roofH * 0.52;
      snowRoof.scale.set(roof.scale.x * 1.02, 0.95, roof.scale.z * 1.02);
      g.add(snowRoof);

      const winMat = new THREE.MeshStandardMaterial({
        color: 0xffd9a0,
        emissive: 0xffa642,
        emissiveIntensity: 0.45,
        roughness: 0.2,
      });
      this.chaletWindowMats.push(winMat);

      for (const wz of [-ch.d * 0.49, ch.d * 0.49]) {
        for (let wx = -ch.w * 0.32; wx <= ch.w * 0.33; wx += ch.w * 0.32) {
          const win = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.5, 0.14), winMat);
          win.position.set(wx, ch.h * 0.68, wz);
          g.add(win);
        }
      }

      const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.2, 1.1), stoneMat);
      chimney.position.set(ch.w * 0.25, ch.h + roofH * 0.65, 0);
      g.add(chimney);

      this.group.add(g);
      this.colliders.push({ x: ch.x, z: ch.z, radius: Math.max(ch.w, ch.d) * 0.55, kind: 'building' });
    }
  }

  private buildPisteMarkersAndSigns(): void {
    const diffColors: Record<string, number> = {
      green: 0x248c46,
      blue: 0x1b63b8,
      black: 0x181c22,
      'double-black': 0x111317,
      park: 0xd9661f,
      race: 0xc42d27,
    };

    const woodMat = new THREE.MeshStandardMaterial({ color: 0x4d3523, roughness: 0.88 });

    for (const run of RUNS) {
      const col = diffColors[run.difficulty] ?? 0x1b63b8;
      const poleMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.48 });

      const startPt = this.mountain.getRunPoint(run, 0.035);
      const perpX = -startPt.dirZ;
      const perpZ = startPt.dirX;
      const sx = startPt.x + perpX * (run.width * 0.44);
      const sz = startPt.z + perpZ * (run.width * 0.44);
      const sy = this.mountain.getHeight(sx, sz);

      const signGroup = new THREE.Group();
      signGroup.position.set(sx, sy, sz);
      signGroup.rotation.y = Math.atan2(startPt.dirX, startPt.dirZ) + Math.PI;

      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.8, 6), woodMat);
      postL.position.set(-0.9, 1.4, 0);
      signGroup.add(postL);
      const postR = postL.clone();
      postR.position.set(0.9, 1.4, 0);
      signGroup.add(postR);

      const tex = this.makeTrailSignTexture(run.name, run.difficulty, col);
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 0.95, 0.12),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 })
      );
      board.position.set(0, 2.3, 0);
      board.castShadow = true;
      signGroup.add(board);
      this.group.add(signGroup);

      const markerCount = 9;
      for (let i = 1; i < markerCount; i++) {
        const t = i / markerCount;
        const pt = this.mountain.getRunPoint(run, t);
        const pxDir = -pt.dirZ;
        const pzDir = pt.dirX;
        let side = i % 2 === 0 ? 1 : -1;
        let mx = pt.x + pxDir * (run.width * 0.52) * side;
        let mz = pt.z + pzDir * (run.width * 0.52) * side;
        if (this.mountain.isNearLiftCorridor(mx, mz, 14)) {
          side = -side;
          mx = pt.x + pxDir * (run.width * 0.52) * side;
          mz = pt.z + pzDir * (run.width * 0.52) * side;
          if (this.mountain.isNearLiftCorridor(mx, mz, 14)) continue;
        }
        const my = this.mountain.getHeight(mx, mz);

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.15, 6), poleMat);
        pole.position.set(mx, my + 1.05, mz);
        this.group.add(pole);

        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 12), poleMat);
        disc.rotation.x = Math.PI / 2;
        disc.position.set(mx, my + 2.02, mz);
        this.group.add(disc);
      }
    }
  }

  private makeTrailSignTexture(name: string, difficulty: string, hexColor: number): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 192;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f2f5f8';
    ctx.fillRect(0, 0, 512, 192);
    const cssCol = '#' + hexColor.toString(16).padStart(6, '0');
    ctx.fillStyle = cssCol;
    ctx.fillRect(0, 0, 512, 34);
    ctx.fillRect(0, 174, 512, 18);

    ctx.fillStyle = cssCol;
    if (difficulty === 'green') {
      ctx.beginPath();
      ctx.arc(62, 105, 28, 0, Math.PI * 2);
      ctx.fill();
    } else if (difficulty === 'blue') {
      ctx.fillRect(36, 79, 52, 52);
    } else {
      ctx.save();
      ctx.translate(62, 105);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-24, -24, 48, 48);
      ctx.restore();
    }

    ctx.fillStyle = '#141920';
    ctx.font = 'bold 38px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 112, 92);

    ctx.fillStyle = '#505b68';
    ctx.font = '600 22px Inter, sans-serif';
    ctx.fillText(difficulty.toUpperCase().replace('-', ' '), 112, 134);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createNettingTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 64, 64);
    // Natural weather-worn alpine B-net orange-rust (never neon glow!)
    ctx.strokeStyle = 'rgba(188, 72, 26, 0.85)';
    ctx.lineWidth = 3;
    for (let i = -64; i <= 128; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 64, 64);
      ctx.moveTo(i + 64, 0);
      ctx.lineTo(i, 64);
      ctx.stroke();
    }
    // Snow-buried faded bottom skirt & dark top tension cord
    ctx.fillStyle = 'rgba(176, 68, 24, 0.92)';
    ctx.fillRect(0, 0, 64, 4);
    ctx.fillStyle = 'rgba(225, 234, 244, 0.72)';
    ctx.fillRect(0, 56, 64, 8);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Build terrain-hugging woven safety B-netting with authentic catenary sag between poles
   * and slightly angled fiberglass support poles!
   */
  private buildSafetyNetting(): void {
    const granite = RUNS.find((r) => r.id === 'granite-downhill')!;
    const netTex = this.createNettingTexture();
    const netMat = new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      alphaTest: 0.25,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.65 });

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vCount = 0;

    for (const side of [-1, 1]) {
      const spans = 36;
      const subPerSpan = 3;
      const totalPts = spans * subPerSpan;
      const runPts: Array<{ v: THREE.Vector3; sag: number }> = [];

      for (let i = 0; i <= totalPts; i++) {
        const t = 0.08 + (i / totalPts) * 0.78;
        const p = this.mountain.getRunPoint(granite, t);
        const fx = p.x + -p.dirZ * (granite.width * 0.54) * side;
        const fz = p.z + p.dirX * (granite.width * 0.54) * side;
        const fy = this.mountain.getHeight(fx, fz);
        const inSpan = (i % subPerSpan) / subPerSpan;
        // Subtle organic top-edge sag between fiberglass poles!
        const sag = Math.sin(inSpan * Math.PI) * 0.14;
        runPts.push({ v: new THREE.Vector3(fx, fy, fz), sag });

        if (i % subPerSpan === 0) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 1.72, 6), postMat);
          post.position.set(fx, fy + 0.76, fz);
          post.rotation.z = side * 0.08; // slight outward lean under tension
          this.group.add(post);
        }
      }

      let uAccum = 0;
      for (let i = 0; i < runPts.length - 1; i++) {
        const a = runPts[i];
        const b = runPts[i + 1];
        const segLen = a.v.distanceTo(b.v);
        const u0 = uAccum * 0.55;
        const u1 = (uAccum + segLen) * 0.55;
        uAccum += segLen;

        positions.push(
          a.v.x, a.v.y - 0.06, a.v.z,
          b.v.x, b.v.y - 0.06, b.v.z,
          b.v.x, b.v.y + 1.44 - b.sag, b.v.z,
          a.v.x, a.v.y + 1.44 - a.sag, a.v.z
        );
        uvs.push(u0, 1, u1, 1, u1, 0, u0, 0);
        indices.push(vCount, vCount + 1, vCount + 2, vCount, vCount + 2, vCount + 3);
        vCount += 4;
      }
    }

    const netGeo = new THREE.BufferGeometry();
    netGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    netGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    netGeo.setIndex(indices);
    netGeo.computeVertexNormals();
    this.group.add(new THREE.Mesh(netGeo, netMat));
  }

  private createFloodHaloTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255, 242, 212, 0.92)');
    g.addColorStop(0.25, 'rgba(255, 218, 158, 0.45)');
    g.addColorStop(0.65, 'rgba(255, 192, 115, 0.12)');
    g.addColorStop(1, 'rgba(255, 180, 100, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  private buildFloodlights(): void {
    const floodRuns = RUNS.filter((r) => r.floodlit);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x4b535e, roughness: 0.45, metalness: 0.68 });
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x22272e, roughness: 0.5, metalness: 0.7 });
    const haloTex = this.createFloodHaloTexture();

    for (const run of floodRuns) {
      const towersPerRun = 4;
      for (let i = 0; i < towersPerRun; i++) {
        const t = 0.14 + (i / (towersPerRun - 1)) * 0.74;
        const pt = this.mountain.getRunPoint(run, t);
        const side = i % 2 === 0 ? 1 : -1;
        const fx = pt.x + -pt.dirZ * (run.width * 0.58) * side;
        const fz = pt.z + pt.dirX * (run.width * 0.58) * side;
        const fy = this.mountain.getHeight(fx, fz);

        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 15.5, 8), poleMat);
        pole.position.set(fx, fy + 7.75, fz);
        this.group.add(pole);

        // Realistic stadium light crossbar & angled metallic lamp hood!
        const headGroup = new THREE.Group();
        headGroup.position.set(fx, fy + 15.5, fz);
        headGroup.lookAt(pt.x, fy, pt.z);

        const crossbar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.18, 0.18), poleMat);
        headGroup.add(crossbar);

        const lampMat = new THREE.MeshStandardMaterial({
          color: 0xffefd2,
          emissive: 0xffcb82,
          emissiveIntensity: 0.05,
          roughness: 0.2,
        });
        this.floodLampMats.push(lampMat);

        for (const lx of [-0.75, 0.75]) {
          const hood = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.42, 0.55), hoodMat);
          hood.position.set(lx, 0.14, 0.12);
          headGroup.add(hood);
          const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.32), lampMat);
          lens.position.set(lx, 0.14, 0.40);
          headGroup.add(lens);
        }
        this.group.add(headGroup);

        // Soft atmospheric light halo sprite (visible at Night!)
        const haloMat = new THREE.SpriteMaterial({
          map: haloTex,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const halo = new THREE.Sprite(haloMat);
        halo.position.set(fx, fy + 15.4, fz);
        halo.scale.set(14, 14, 1);
        this.floodGlowSprites.push(halo);
        this.group.add(halo);

        this.floodLightPositions.push(new THREE.Vector3(fx, fy + 15.0, fz));
      }
    }
  }

  public setNightIntensity(nightAmount: number, duskAmount: number): void {
    const winGlow = 0.25 + duskAmount * 0.9 + nightAmount * 1.4;
    for (const m of this.chaletWindowMats) {
      m.emissiveIntensity = winGlow;
    }
    const lampGlow = nightAmount > 0.1 ? 3.2 * nightAmount : 0.04;
    for (const m of this.floodLampMats) {
      m.emissiveIntensity = lampGlow;
    }
    for (const sp of this.floodGlowSprites) {
      (sp.material as THREE.SpriteMaterial).opacity = nightAmount * 0.78;
    }
  }
}
