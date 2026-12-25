import * as THREE from 'three';
import type { WeatherId } from '../types';
import { TerrainMesh } from './TerrainMesh';
import { Environment } from './Environment';
import { ridgedFbm, noise2D } from './MountainData';

export interface WeatherPreset {
  id: WeatherId;
  name: string;
  subtitle: string;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  skySunGlow: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  shadowTint: THREE.Color;
  sparkleIntensity: number;
  snowfallIntensity: number;
  cloudCover: number;
  nightAmount: number;
  duskAmount: number;
  exposure: number;
}

export const WEATHER_PRESETS: Record<WeatherId, WeatherPreset> = {
  bluebird: {
    id: 'bluebird',
    name: 'Bluebird Morning',
    subtitle: 'Crisp sun · Deep alpine sky · Sparkling snow',
    sunDir: new THREE.Vector3(0.62, 0.44, -0.65).normalize(),
    sunColor: new THREE.Color(0xfff8ee),
    sunIntensity: 2.65,
    hemiSky: new THREE.Color(0x94c4ee),
    hemiGround: new THREE.Color(0xcadcf0),
    hemiIntensity: 1.12,
    skyZenith: new THREE.Color(0x184c94),
    skyHorizon: new THREE.Color(0xc5dff6),
    skySunGlow: new THREE.Color(0xfff6dc),
    fogColor: new THREE.Color(0xcce0f4),
    fogDensity: 0.00033,
    shadowTint: new THREE.Color(0x709bd0),
    sparkleIntensity: 1.25,
    snowfallIntensity: 0.03,
    cloudCover: 0.24,
    nightAmount: 0.0,
    duskAmount: 0.0,
    exposure: 1.05,
  },
  alpenglow: {
    id: 'alpenglow',
    name: 'Alpine Alpenglow',
    subtitle: 'Low golden-hour sun · Rosy sunlit peaks · Cool valley shadows',
    sunDir: new THREE.Vector3(-0.80, 0.24, -0.55).normalize(),
    sunColor: new THREE.Color(0xffcca0),
    sunIntensity: 2.5,
    hemiSky: new THREE.Color(0x8fa0cc),
    hemiGround: new THREE.Color(0xc9b0b2),
    hemiIntensity: 0.96,
    skyZenith: new THREE.Color(0x2b467a),
    skyHorizon: new THREE.Color(0xf0c7a8),
    skySunGlow: new THREE.Color(0xffe2b2),
    fogColor: new THREE.Color(0xd9c2c6),
    fogDensity: 0.00040,
    shadowTint: new THREE.Color(0x7288bc),
    sparkleIntensity: 1.3,
    snowfallIntensity: 0.02,
    cloudCover: 0.34,
    nightAmount: 0.0,
    duskAmount: 1.0,
    exposure: 1.08,
  },
  snowstorm: {
    id: 'snowstorm',
    name: 'Powder Storm',
    subtitle: 'Driving alpine snowfall · Overcast flat light · Deep powder',
    sunDir: new THREE.Vector3(0.25, 0.72, -0.64).normalize(),
    sunColor: new THREE.Color(0xe2ebf4),
    sunIntensity: 0.92,
    hemiSky: new THREE.Color(0xc0cedb),
    hemiGround: new THREE.Color(0xaebdcc),
    hemiIntensity: 1.32,
    skyZenith: new THREE.Color(0x8291a1),
    skyHorizon: new THREE.Color(0xd2dce6),
    skySunGlow: new THREE.Color(0xe4ecf4),
    fogColor: new THREE.Color(0xcfd9e3),
    fogDensity: 0.0021,
    shadowTint: new THREE.Color(0x92a6bc),
    sparkleIntensity: 0.05,
    snowfallIntensity: 1.0,
    cloudCover: 0.98,
    nightAmount: 0.0,
    duskAmount: 0.1,
    exposure: 0.99,
  },
  night: {
    id: 'night',
    name: 'Night Skiing',
    subtitle: 'Starlit alpine twilight · Stadium floodlit pistes & park',
    sunDir: new THREE.Vector3(-0.42, 0.56, -0.71).normalize(),
    sunColor: new THREE.Color(0x92b5e6),
    sunIntensity: 0.72,
    hemiSky: new THREE.Color(0x233b61),
    hemiGround: new THREE.Color(0x324663),
    hemiIntensity: 0.68,
    skyZenith: new THREE.Color(0x080f20),
    skyHorizon: new THREE.Color(0x1e3354),
    skySunGlow: new THREE.Color(0xc8e0ff),
    fogColor: new THREE.Color(0x182942),
    fogDensity: 0.00062,
    shadowTint: new THREE.Color(0x2d466e),
    sparkleIntensity: 0.38,
    snowfallIntensity: 0.18,
    cloudCover: 0.16,
    nightAmount: 1.0,
    duskAmount: 0.3,
    exposure: 1.18,
  },
};

export const WEATHER_ORDER: WeatherId[] = ['bluebird', 'alpenglow', 'snowstorm', 'night'];

export class Atmosphere {
  public readonly group = new THREE.Group();
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fog: THREE.FogExp2;
  // Two dynamic real Three.js PointLights that snap to the nearest floodlights at night to illuminate the skier!
  private readonly nightPointLights: THREE.PointLight[] = [];

  public currentId: WeatherId = 'bluebird';
  private targetPreset: WeatherPreset = WEATHER_PRESETS.bluebird;
  private activePreset: WeatherPreset;

  private skyUniforms: {
    uZenith: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunGlow: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uCloudCover: { value: number };
    uNightAmount: { value: number };
    uTime: { value: number };
  };

  private rangeUniforms: {
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uShadowTint: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
    uNightAmount: { value: number };
  };

  private skyMesh: THREE.Mesh;
  private snowPoints: THREE.Points;
  private snowPositions: Float32Array;
  private snowVelocities: Float32Array;
  private snowMat: THREE.PointsMaterial;
  private readonly snowCount = 4600;
  private readonly snowBox = 36;

  constructor(private scene: THREE.Scene) {
    this.activePreset = this.clonePreset(WEATHER_PRESETS.bluebird);

    this.fog = new THREE.FogExp2(this.activePreset.fogColor.getHex(), this.activePreset.fogDensity);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight(
      this.activePreset.hemiSky,
      this.activePreset.hemiGround,
      this.activePreset.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      this.activePreset.sunColor,
      this.activePreset.sunIntensity
    );
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 380;
    const shadowSpan = 62;
    this.sunLight.shadow.camera.left = -shadowSpan;
    this.sunLight.shadow.camera.right = shadowSpan;
    this.sunLight.shadow.camera.top = shadowSpan;
    this.sunLight.shadow.camera.bottom = -shadowSpan;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Real dynamic point lights so night floodlights realistically illuminate the skier, skis & nearby trees!
    for (let i = 0; i < 2; i++) {
      const pl = new THREE.PointLight(0xffe0b2, 0, 120, 1.35);
      this.scene.add(pl);
      this.nightPointLights.push(pl);
    }

    this.skyUniforms = {
      uZenith: { value: this.activePreset.skyZenith.clone() },
      uHorizon: { value: this.activePreset.skyHorizon.clone() },
      uSunGlow: { value: this.activePreset.skySunGlow.clone() },
      uSunDir: { value: this.activePreset.sunDir.clone() },
      uCloudCover: { value: this.activePreset.cloudCover },
      uNightAmount: { value: this.activePreset.nightAmount },
      uTime: { value: 0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunGlow;
        uniform vec3 uSunDir;
        uniform float uCloudCover;
        uniform float uNightAmount;
        uniform float uTime;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * vnoise(p);
            p = rot * p * 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          float grad = pow(1.0 - h, 2.35);
          vec3 col = mix(uZenith, uHorizon, grad);

          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          float halo = pow(sunDot, 6.0) * 0.34 * (1.0 - uCloudCover * 0.78);
          float glare = pow(sunDot, 85.0) * 0.85 * (1.0 - uCloudCover * 0.9);
          float disc = smoothstep(0.9989, 0.9997, sunDot) * 2.1 * (1.0 - uCloudCover * 0.95);
          col += uSunGlow * (halo + glare + disc);

          if (d.y > 0.01) {
            vec2 cloudUV = d.xz / (d.y + 0.19) * 1.35 + vec2(uTime * 0.006, uTime * 0.003);
            float c1 = fbm(cloudUV);
            float c2 = fbm(cloudUV * 2.3 + vec2(4.2, -1.7));
            float c = c1 * 0.7 + c2 * 0.3;
            float thresh = mix(0.64, 0.20, uCloudCover);
            float cloudMask = smoothstep(thresh, thresh + 0.32, c) * smoothstep(0.01, 0.18, d.y);
            vec3 cloudCol = mix(uHorizon * 1.06, uSunGlow * 1.12, pow(sunDot, 3.0) * 0.5);
            cloudCol = mix(cloudCol, vec3(0.81, 0.85, 0.90), uCloudCover * 0.52);
            cloudCol *= (1.0 - uNightAmount * 0.82);
            col = mix(col, cloudCol, cloudMask * (0.45 + uCloudCover * 0.52));
          }

          if (uNightAmount > 0.05 && d.y > 0.06) {
            vec2 starUV = d.xz / (d.y + 0.42) * 205.0;
            vec2 cell = floor(starUV);
            vec2 f = fract(starUV) - 0.5;
            float starSeed = hash(cell);
            float isStar = step(0.994, starSeed);
            float dist = length(f - (vec2(hash(cell + 13.1), hash(cell + 29.7)) - 0.5) * 0.55);
            float pinpoint = smoothstep(0.14, 0.02, dist) * isStar * smoothstep(0.06, 0.28, d.y);
            col += vec3(0.90, 0.95, 1.0) * pinpoint * uNightAmount * (1.0 - uCloudCover * 0.85) * 1.25;
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(4800, 32, 20), skyMat);
    this.group.add(this.skyMesh);

    this.rangeUniforms = {
      uSunDir: { value: this.activePreset.sunDir.clone() },
      uSunColor: { value: this.activePreset.sunColor.clone() },
      uShadowTint: { value: this.activePreset.shadowTint.clone() },
      uFogColor: { value: this.activePreset.fogColor.clone() },
      uFogDensity: { value: this.activePreset.fogDensity },
      uNightAmount: { value: this.activePreset.nightAmount },
    };

    this.buildDistantAlpineRange();

    // Crisp wind-driven snowfall / spindrift field
    this.snowPositions = new Float32Array(this.snowCount * 3);
    this.snowVelocities = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * this.snowBox;
      this.snowPositions[i * 3 + 1] = (Math.random() - 0.5) * this.snowBox;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * this.snowBox;
      this.snowVelocities[i * 3] = -2.4 - Math.random() * 2.8;
      this.snowVelocities[i * 3 + 1] = -2.8 - Math.random() * 2.6;
      this.snowVelocities[i * 3 + 2] = (Math.random() - 0.5) * 2.0;
    }

    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    this.snowMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.24,
      map: this.createFlakeTexture(),
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      fog: false,
      blending: THREE.NormalBlending,
    });
    this.snowPoints = new THREE.Points(snowGeo, this.snowMat);
    this.snowPoints.frustumCulled = false;
    this.group.add(this.snowPoints);

    this.scene.add(this.group);
  }

  /**
   * High-resolution, sharp, erosion-carved Chamonix / Swiss Alps massif ring!
   * Uses sharp ridged multifractal arêtes + true 3D isotropic couloir rock shading
   * (ZERO horizontal streaks, ZERO muddy smudge blotches, ZERO flat white horizon shelf!).
   */
  private buildDistantAlpineRange(): void {
    const ringGeo = new THREE.PlaneGeometry(1, 1, 280, 34);
    const pos = ringGeo.attributes.position as THREE.BufferAttribute;

    const innerR = 960;
    const outerR = 3700;

    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5;
      const v = pos.getY(i) + 0.5;
      const angle = u * Math.PI * 2;
      const r = innerR + Math.pow(v, 1.18) * (outerR - innerR);
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;

      // Multi-layer distant alpine massif: rolling timbered foothills -> jagged glacier horns!
      const valleyFactor = 1 - 0.28 * Math.max(0, Math.sin(angle));
      const rampIn = THREE.MathUtils.smoothstep(v, 0.0, 0.24);
      const farRise = THREE.MathUtils.smoothstep(v, 0.12, 0.72);
      const rampOut = 1 - THREE.MathUtils.smoothstep(v, 0.88, 1.0) * 0.2;

      // Sharp pyramidal alpine peaks + carved couloir gullies
      const ridge1 = ridgedFbm(x * 0.00105 + 4.2, z * 0.00105 - 2.1, 5);
      const ridge2 = ridgedFbm(x * 0.0028 - 8.1, z * 0.0028 + 3.7, 4);
      const gully = ridgedFbm(x * 0.0065 + 1.5, z * 0.0065 - 6.3, 3);

      // Keep inner skirt seamlessly tucked just below outer terrain valley rim
      const baseElev = 20 + noise2D(x * 0.002, z * 0.002) * 35;
      const foothills = rampIn * (140 + ridge2 * 160);
      const alpinePeaks =
        farRise *
        (240 + Math.pow(ridge1, 1.45) * 1050 + ridge2 * 240 - (1 - gully) * 75) *
        valleyFactor;

      const y = baseElev + (foothills + alpinePeaks) * rampOut;
      pos.setXYZ(i, x, y, z);
    }

    ringGeo.computeVertexNormals();

    // Photorealistic isotropic alpine rock-and-snow massif shader (zero UV/Y banding!)
    const rangeMat = new THREE.ShaderMaterial({
      uniforms: this.rangeUniforms,
      vertexShader: `
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uShadowTint;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uNightAmount;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(
              mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
              mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x),
              f.y
            ),
            mix(
              mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
              mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x),
              f.y
            ),
            f.z
          );
        }

        float fbm3(vec3 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise3(p);
            p *= 2.08;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          // Pure smooth interpolated vertex normal (zero flat low-poly triangle facets!)
          vec3 N = normalize(vNormal);

          // Smooth geological mountain variation + crisp 3D granite crag detail
          float rMacro = fbm3(vWorldPos * 0.0022);
          float rDetail = fbm3(vWorldPos * 0.011);
          float nFine = noise3(vWorldPos * 0.042);

          vec3 cragN = normalize(N + vec3(rDetail - 0.5, (nFine - 0.5) * 0.22, rMacro - 0.5) * 0.36);

          // Steep alpine rock walls (> ~36 deg) expose cool dark slate granite; slopes & glaciers hold crisp snow!
          float slopeY = cragN.y;
          float snowMask = smoothstep(0.54, 0.76, slopeY + (rMacro - 0.5) * 0.28 + (rDetail - 0.5) * 0.14);

          // Lower forested valley flanks get continuous dark evergreen alpine treeline!
          float treeline = smoothstep(355.0, 145.0, vWorldPos.y + (rMacro - 0.5) * 80.0);
          float forestMask = treeline * smoothstep(0.45, 0.75, slopeY) * smoothstep(0.28, 0.62, rMacro * 0.6 + rDetail * 0.4);

          vec3 graniteShadow = vec3(0.22, 0.27, 0.35);
          vec3 graniteLit = vec3(0.42, 0.46, 0.52);
          vec3 rockCol = mix(graniteShadow, graniteLit, rDetail * 0.65 + nFine * 0.35);
          vec3 pineCol = vec3(0.13, 0.21, 0.17);
          vec3 snowCol = vec3(0.95, 0.97, 0.995);

          vec3 albedo = mix(rockCol, snowCol, snowMask);
          albedo = mix(albedo, mix(pineCol, snowCol, 0.28), forestMask * 0.78);

          float ndotl = dot(cragN, normalize(uSunDir));
          float direct = smoothstep(-0.10, 0.85, ndotl);
          vec3 directLight = uSunColor * direct * (1.28 - uNightAmount * 0.92);
          vec3 skyAmbient = mix(uShadowTint * 0.58, uShadowTint * 0.80, clamp(cragN.y * 0.5 + 0.5, 0.0, 1.0));
          vec3 lit = albedo * (directLight + skyAmbient * (1.0 - uNightAmount * 0.58));

          float dist = length(cameraPosition - vWorldPos);
          float aerialFog = 1.0 - exp(-pow(dist * max(uFogDensity * 0.88, 0.00030), 1.38));
          float valleyHaze = smoothstep(260.0, 20.0, vWorldPos.y) * smoothstep(650.0, 1650.0, dist) * 0.44;
          vec3 finalCol = mix(lit, uFogColor, clamp(aerialFog + valleyHaze, 0.0, 0.88));

          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });

    const rangeMesh = new THREE.Mesh(ringGeo, rangeMat);
    rangeMesh.receiveShadow = false;
    rangeMesh.castShadow = false;
    this.group.add(rangeMesh);

    // Forested valley floor disc tucked below Base Village so no sharp edge ever shows
    const valleyFloor = new THREE.Mesh(
      new THREE.CircleGeometry(3800, 48),
      new THREE.MeshStandardMaterial({ color: 0xb8cade, roughness: 0.92 })
    );
    valleyFloor.rotation.x = -Math.PI / 2;
    valleyFloor.position.y = 18;
    this.group.add(valleyFloor);
  }

  private createFlakeTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(16, 16, 0.5, 16, 16, 11);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.45, 'rgba(242,248,255,0.52)');
    grad.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  }

  private clonePreset(p: WeatherPreset): WeatherPreset {
    return {
      ...p,
      sunDir: p.sunDir.clone(),
      sunColor: p.sunColor.clone(),
      hemiSky: p.hemiSky.clone(),
      hemiGround: p.hemiGround.clone(),
      skyZenith: p.skyZenith.clone(),
      skyHorizon: p.skyHorizon.clone(),
      skySunGlow: p.skySunGlow.clone(),
      fogColor: p.fogColor.clone(),
      shadowTint: p.shadowTint.clone(),
    };
  }

  public setWeather(id: WeatherId, instant = false): WeatherPreset {
    this.currentId = id;
    this.targetPreset = WEATHER_PRESETS[id];
    if (instant) {
      this.activePreset = this.clonePreset(this.targetPreset);
    }
    return this.targetPreset;
  }

  public cycleWeather(): WeatherPreset {
    const idx = (WEATHER_ORDER.indexOf(this.currentId) + 1) % WEATHER_ORDER.length;
    return this.setWeather(WEATHER_ORDER[idx], false);
  }

  public getCurrentPreset(): WeatherPreset {
    return this.targetPreset;
  }

  public update(
    dt: number,
    time: number,
    camPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    terrain: TerrainMesh,
    env: Environment,
    renderer: THREE.WebGLRenderer
  ): void {
    const lerp = Math.min(1, dt * 2.2);
    const a = this.activePreset;
    const t = this.targetPreset;

    a.sunDir.lerp(t.sunDir, lerp).normalize();
    a.sunColor.lerp(t.sunColor, lerp);
    a.sunIntensity += (t.sunIntensity - a.sunIntensity) * lerp;
    a.hemiSky.lerp(t.hemiSky, lerp);
    a.hemiGround.lerp(t.hemiGround, lerp);
    a.hemiIntensity += (t.hemiIntensity - a.hemiIntensity) * lerp;
    a.skyZenith.lerp(t.skyZenith, lerp);
    a.skyHorizon.lerp(t.skyHorizon, lerp);
    a.skySunGlow.lerp(t.skySunGlow, lerp);
    a.fogColor.lerp(t.fogColor, lerp);
    a.fogDensity += (t.fogDensity - a.fogDensity) * lerp;
    a.shadowTint.lerp(t.shadowTint, lerp);
    a.sparkleIntensity += (t.sparkleIntensity - a.sparkleIntensity) * lerp;
    a.snowfallIntensity += (t.snowfallIntensity - a.snowfallIntensity) * lerp;
    a.cloudCover += (t.cloudCover - a.cloudCover) * lerp;
    a.nightAmount += (t.nightAmount - a.nightAmount) * lerp;
    a.duskAmount += (t.duskAmount - a.duskAmount) * lerp;
    a.exposure += (t.exposure - a.exposure) * lerp;

    this.sunLight.color.copy(a.sunColor);
    this.sunLight.intensity = a.sunIntensity;
    this.hemiLight.color.copy(a.hemiSky);
    this.hemiLight.groundColor.copy(a.hemiGround);
    this.hemiLight.intensity = a.hemiIntensity;
    this.fog.color.copy(a.fogColor);
    this.fog.density = a.fogDensity;
    renderer.toneMappingExposure = a.exposure;

    // Position dynamic real night floodlights on the 2 nearest overhead floodlight towers so the skier is brightly lit!
    if (a.nightAmount > 0.05 && env.floodLightPositions.length > 0) {
      const sorted = env.floodLightPositions
        .map((pos) => ({ pos, dSq: pos.distanceToSquared(playerPos) }))
        .sort((x, y) => x.dSq - y.dSq);
      for (let i = 0; i < this.nightPointLights.length; i++) {
        const light = this.nightPointLights[i];
        const near = sorted[i];
        if (near) {
          light.position.copy(near.pos);
          light.intensity = 160 * a.nightAmount;
        }
      }
    } else {
      for (const pl of this.nightPointLights) pl.intensity = 0;
    }

    const snap = 2.0;
    const tx = Math.round(playerPos.x / snap) * snap;
    const ty = Math.round(playerPos.y / snap) * snap;
    const tz = Math.round(playerPos.z / snap) * snap;
    this.sunLight.target.position.set(tx, ty, tz);
    this.sunLight.position.set(
      tx + a.sunDir.x * 165,
      ty + a.sunDir.y * 165,
      tz + a.sunDir.z * 165
    );

    this.skyMesh.position.copy(camPos);
    this.skyUniforms.uZenith.value.copy(a.skyZenith);
    this.skyUniforms.uHorizon.value.copy(a.skyHorizon);
    this.skyUniforms.uSunGlow.value.copy(a.skySunGlow);
    this.skyUniforms.uSunDir.value.copy(a.sunDir);
    this.skyUniforms.uCloudCover.value = a.cloudCover;
    this.skyUniforms.uNightAmount.value = a.nightAmount;
    this.skyUniforms.uTime.value = time;

    this.rangeUniforms.uSunDir.value.copy(a.sunDir);
    this.rangeUniforms.uSunColor.value.copy(a.sunColor);
    this.rangeUniforms.uShadowTint.value.copy(a.shadowTint);
    this.rangeUniforms.uFogColor.value.copy(a.fogColor);
    this.rangeUniforms.uFogDensity.value = a.fogDensity;
    this.rangeUniforms.uNightAmount.value = a.nightAmount;

    terrain.uniforms.uSunDir.value.copy(a.sunDir);
    terrain.uniforms.uSunColor.value.copy(a.sunColor);
    terrain.uniforms.uSkyShadowColor.value.copy(a.shadowTint);
    terrain.uniforms.uSparkleIntensity.value = a.sparkleIntensity;
    terrain.uniforms.uNightAmount.value = a.nightAmount;
    terrain.uniforms.uTime.value = time;
    env.setNightIntensity(a.nightAmount, a.duskAmount);

    this.snowMat.opacity = Math.min(0.95, a.snowfallIntensity * 0.94);
    this.snowMat.size = 0.12 + a.snowfallIntensity * 0.24;
    this.snowPoints.visible = a.snowfallIntensity > 0.02;

    if (this.snowPoints.visible) {
      const half = this.snowBox * 0.5;
      const windMult = 0.7 + a.snowfallIntensity * 2.4;
      const posArr = this.snowPositions;
      const velArr = this.snowVelocities;
      for (let i = 0; i < this.snowCount; i++) {
        const i3 = i * 3;
        posArr[i3] += (velArr[i3] * windMult + Math.sin(time * 1.4 + i) * 0.5) * dt;
        posArr[i3 + 1] += velArr[i3 + 1] * (0.75 + a.snowfallIntensity * 0.95) * dt;
        posArr[i3 + 2] += velArr[i3 + 2] * windMult * dt;

        const dx = posArr[i3] - camPos.x;
        const dy = posArr[i3 + 1] - camPos.y;
        const dz = posArr[i3 + 2] - camPos.z;
        if (dx > half) posArr[i3] -= this.snowBox;
        else if (dx < -half) posArr[i3] += this.snowBox;
        if (dy > half) posArr[i3 + 1] -= this.snowBox;
        else if (dy < -half) posArr[i3 + 1] += this.snowBox;
        if (dz > half) posArr[i3 + 2] -= this.snowBox;
        else if (dz < -half) posArr[i3 + 2] += this.snowBox;
      }
      (this.snowPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
