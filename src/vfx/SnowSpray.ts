import * as THREE from 'three';
import type { SnowSurface } from '../types';

interface SprayParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  grow: number;
  alpha: number;
}

/**
 * Continuous high-density directional ski snow spray & cold-smoke powder rooster tails!
 * Spawns dense overlapping micro-plumes + fine ice crystals continuously along the carving ski edge
 * (NEVER separated round cotton-balls, NEVER electric cyan at night — warm floodlit tint under lamps!).
 */
export class SnowSpray {
  public readonly points: THREE.Points;
  private readonly maxParticles = 3200;
  private particles: SprayParticle[] = [];
  private cursor = 0;

  private positions: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private material: THREE.ShaderMaterial;

  public tintColor = new THREE.Color(0xf4f8fc);

  constructor() {
    this.positions = new Float32Array(this.maxParticles * 3);
    this.sizes = new Float32Array(this.maxParticles);
    this.alphas = new Float32Array(this.maxParticles);

    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        x: 0,
        y: -9999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 99,
        life: 1,
        size: 1,
        grow: 1,
        alpha: 0,
      });
      this.positions[i * 3 + 1] = -9999;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    const tex = this.makeFineSnowSprayTexture();

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: tex },
        uColor: { value: this.tintColor },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (220.0 / max(1.0, -mv.z)), 1.5, 64.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.004) discard;
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float a = tex.a * vAlpha;
          if (a <= 0.004) discard;
          gl_FragColor = vec4(uColor * tex.rgb, a);
        }
      `,
    });

    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  private makeFineSnowSprayTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 64, 64);

    let s = 19477;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    // Irregular shredded wispy snow cloud base (low alpha so overlapping particles blend seamlessly!)
    for (let i = 0; i < 22; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = rand() * 16;
      const cx = 32 + Math.cos(ang) * dist;
      const cy = 32 + Math.sin(ang) * dist;
      const r = 4 + rand() * 9;
      const g = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, r);
      g.addColorStop(0, 'rgba(255,255,255,0.34)');
      g.addColorStop(0.55, 'rgba(244,248,254,0.14)');
      g.addColorStop(1, 'rgba(240,246,252,0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // High-frequency crisp snow crystal spray flecks
    for (let i = 0; i < 65; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 0.7) * 26;
      const cx = 32 + Math.cos(ang) * dist;
      const cy = 32 + Math.sin(ang) * dist;
      ctx.fillStyle = `rgba(255,255,255,${(0.28 + rand() * 0.62).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, 0.75 + rand() * 1.15, 0, Math.PI * 2);
      ctx.fill();
    }

    return new THREE.CanvasTexture(c);
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    grow: number,
    life: number,
    alpha: number
  ): void {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxParticles;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.grow = grow;
    p.alpha = alpha;
  }

  public emitCarveSpray(
    x: number,
    y: number,
    z: number,
    vx: number,
    vz: number,
    heading: number,
    edgeAngle: number,
    carveForce: number,
    skidIntensity: number,
    surface: SnowSurface
  ): void {
    const speed = Math.hypot(vx, vz);
    if (speed < 4.0) return;

    const powderBoost = surface === 'powder' ? 1.85 : surface === 'packed' ? 1.25 : 0.82;
    const intensity = Math.max(carveForce * 0.9, skidIntensity * 1.25) * powderBoost;
    if (intensity < 0.22) return;

    // Dense continuous stream of 12-22 overlapping fine plumes along the outside ski edge & tail!
    const count = Math.min(22, Math.floor(6 + intensity * 12));
    const fwdX = Math.sin(heading);
    const fwdZ = Math.cos(heading);
    const leftX = Math.cos(heading);
    const leftZ = -Math.sin(heading);

    const sprayDirSign = Math.abs(edgeAngle) > 0.08 ? Math.sign(edgeAngle) : Math.random() > 0.5 ? 1 : -1;

    for (let i = 0; i < count; i++) {
      // Sample evenly along the entire ski edge from front binding to rear tail -> zero gaps!
      const along = 0.25 - (i / count) * 1.15 + (Math.random() - 0.5) * 0.14;
      const sx = x + fwdX * along + leftX * (sprayDirSign * (0.18 + Math.random() * 0.16));
      const sz = z + fwdZ * along + leftZ * (sprayDirSign * (0.18 + Math.random() * 0.16));
      const sy = y + 0.04 + Math.random() * 0.12;

      const isCoreCrystal = i % 3 === 0;
      const outVel = (1.6 + intensity * 3.1 + Math.random() * 1.4) * sprayDirSign;
      const upVel = (isCoreCrystal ? 1.4 : 0.85) + intensity * 1.65 + Math.random() * 1.1;

      this.spawn(
        sx,
        sy,
        sz,
        vx * (0.38 + Math.random() * 0.18) + leftX * outVel,
        upVel,
        vz * (0.38 + Math.random() * 0.18) + leftZ * outVel,
        isCoreCrystal ? 0.18 + intensity * 0.14 : 0.28 + intensity * 0.26 * (surface === 'powder' ? 1.3 : 0.95),
        isCoreCrystal ? 0.35 : 0.95 + intensity * 0.85,
        isCoreCrystal ? 0.28 + Math.random() * 0.22 : 0.38 + Math.random() * 0.34,
        isCoreCrystal ? Math.min(0.45, 0.22 + intensity * 0.18) : Math.min(0.28, 0.10 + intensity * 0.14)
      );
    }
  }

  public emitBurst(x: number, y: number, z: number, count: number, power = 1.0): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.2 + Math.random() * 3.6) * power;
      this.spawn(
        x + Math.cos(ang) * 0.28,
        y + 0.1,
        z + Math.sin(ang) * 0.28,
        Math.cos(ang) * spd,
        (1.2 + Math.random() * 2.5) * power,
        Math.sin(ang) * spd,
        0.32 + Math.random() * 0.28,
        1.25,
        0.42 + Math.random() * 0.38,
        0.32
      );
    }
  }

  public update(dt: number, sunTint: THREE.Color, nightAmount: number): void {
    // At night under stadium floodlights, snow spray catches warm-neutral floodlight illumination (NEVER neon cyan!)
    if (nightAmount > 0.1) {
      const warmNight = new THREE.Color(0xc8bfb2).lerp(new THREE.Color(0xd8cfc2), nightAmount);
      this.tintColor.copy(sunTint).lerp(warmNight, nightAmount);
    } else {
      this.tintColor.copy(sunTint).lerp(new THREE.Color(0xf7fafe), 0.55);
    }
    this.material.uniforms.uColor.value.copy(this.tintColor);

    const hdt = Math.min(dt, 0.05);
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (p.age >= p.life) {
        this.alphas[i] = 0;
        continue;
      }
      p.age += hdt;
      const t = p.age / p.life;
      if (t >= 1) {
        this.alphas[i] = 0;
        continue;
      }

      const drag = Math.exp(-3.1 * hdt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * Math.exp(-1.7 * hdt) - 5.4 * hdt;

      p.x += p.vx * hdt;
      p.y += p.vy * hdt;
      p.z += p.vz * hdt;

      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.sizes[i] = p.size + p.grow * t;
      const env = Math.sin(Math.min(1, t * 5.5) * Math.PI * 0.5) * (1 - t * t);
      this.alphas[i] = p.alpha * env;
    }

    const geo = this.points.geometry;
    (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }
}
