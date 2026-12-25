import * as THREE from 'three';
import { CACHE_RES, MountainData, WORLD_HALF_SIZE, WORLD_SIZE } from './MountainData';
import { SnowTracks } from './SnowTracks';

export interface TerrainUniforms {
  uAttrMap: { value: THREE.DataTexture };
  uTrackMap: { value: THREE.CanvasTexture };
  uTrackOrigin: { value: THREE.Vector2 };
  uTrackSpan: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSkyShadowColor: { value: THREE.Color };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uSparkleIntensity: { value: number };
  uNightAmount: { value: number };
  uTime: { value: number };
  uFloodLights: { value: THREE.Vector3[] };
}

/**
 * Photorealistic Skied-In Alpine Resort & Backcountry Snow Shader:
 * - Breaks up mathematically uniform corduroy with realistic resort ski-traffic tracks,
 *   groomer tiller seam bands, pushed-snow trailside crud, and subtle icy scraped patches!
 * - Rich multi-scale wind-carved sastrugi & soft powder ripples on ungroomed bowls & glades!
 * - Deep, crisp, sunlit-rimmed real-time twin ski tracks directly behind skis!
 * - Cool sky-blue subsurface snow shadow bounce + delicate sub-pixel sunlit snow crystal glints!
 */
export class TerrainMesh {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.MeshStandardMaterial;
  public uniforms!: TerrainUniforms;

  constructor(mountain: MountainData, tracks: SnowTracks, floodLightPositions: THREE.Vector3[]) {
    const segs = 384;
    const geom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, mountain.getHeight(x, z));
    }
    geom.computeVertexNormals();

    const attrTex = new THREE.DataTexture(
      mountain.attrGrid,
      CACHE_RES,
      CACHE_RES,
      THREE.RGBAFormat
    );
    attrTex.magFilter = THREE.LinearFilter;
    attrTex.minFilter = THREE.LinearFilter;
    attrTex.wrapS = THREE.ClampToEdgeWrapping;
    attrTex.wrapT = THREE.ClampToEdgeWrapping;
    attrTex.needsUpdate = true;

    const lights: THREE.Vector3[] = [];
    for (let i = 0; i < 16; i++) {
      lights.push(
        floodLightPositions[i] ? floodLightPositions[i].clone() : new THREE.Vector3(0, -9999, 0)
      );
    }

    this.uniforms = {
      uAttrMap: { value: attrTex },
      uTrackMap: { value: tracks.texture },
      uTrackOrigin: { value: tracks.origin },
      uTrackSpan: { value: tracks.worldSpan },
      uSunDir: { value: new THREE.Vector3(0.55, 0.52, -0.65).normalize() },
      uSunColor: { value: new THREE.Color(0xfff6e5) },
      uSkyShadowColor: { value: new THREE.Color(0x6e95c7) },
      uFogColor: { value: new THREE.Color(0xc8dcf0) },
      uFogDensity: { value: 0.0004 },
      uSparkleIntensity: { value: 1.0 },
      uNightAmount: { value: 0.0 },
      uTime: { value: 0 },
      uFloodLights: { value: lights },
    };

    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.02,
    });

    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 wp = modelMatrix * vec4(transformed, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          uniform sampler2D uAttrMap;
          uniform sampler2D uTrackMap;
          uniform vec2 uTrackOrigin;
          uniform float uTrackSpan;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uSkyShadowColor;
          uniform float uSparkleIntensity;
          uniform float uNightAmount;
          uniform vec3 uFloodLights[16];

          float hash21(vec2 p) {
            p = fract(p * vec2(234.34, 435.345));
            p += dot(p, p + 34.23);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
          }

          float fbmSnow(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
            for (int i = 0; i < 4; i++) {
              v += a * vnoise(p);
              p = rot * p * 2.07;
              a *= 0.5;
            }
            return v;
          }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec2 worldUV = (vWorldPos.xz + ${WORLD_HALF_SIZE.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)};
          vec4 attr = texture2D(uAttrMap, clamp(worldUV, 0.001, 0.999));
          float groomed = attr.r;
          float rockMask = attr.g;
          float corduroyAngle = attr.b * 6.2831853;
          float powder = attr.a;

          float macroSnow = fbmSnow(vWorldPos.xz * 0.016);
          float medSnow = fbmSnow(vWorldPos.xz * 0.11);
          float skiedChop = fbmSnow(vWorldPos.xz * 0.42);
          float fineGrain = vnoise(vWorldPos.xz * 4.8);

          // Groomed run basis + realistic skied-in resort traffic wear (NEVER pristine uniform sine waves!)
          vec2 cDir = vec2(sin(corduroyAngle), cos(corduroyAngle));
          vec2 cPerp = vec2(-cDir.y, cDir.x);
          float acrossRun = dot(vWorldPos.xz, cPerp);
          float alongRun = dot(vWorldPos.xz, cDir);

          float camDist = length(cameraPosition - vWorldPos);
          // Resort wear mask: center of pistes is heavily skied-in; outer edges preserve cleaner corduroy!
          float skiedWear = smoothstep(0.28, 0.72, medSnow) * groomed;
          float corduroyFade = (1.0 - smoothstep(8.0, 34.0, camDist)) * groomed * (1.0 - skiedWear * 0.65);
          float fineCorduroy = sin(acrossRun * 58.0 + (medSnow - 0.5) * 2.2) * 0.5 + 0.5;

          // Subtle snowcat tiller lanes + authentic overlapping carved tracks from morning skiers!
          float groomerSeam = smoothstep(0.955, 1.0, abs(sin(acrossRun * 0.68 + macroSnow * 0.6))) * groomed * (1.0 - smoothstep(25.0, 140.0, camDist));
          float trackArc1 = sin(acrossRun * 1.45 + sin(alongRun * 0.045 + 0.5) * 5.2);
          float trackArc2 = sin(acrossRun * 1.95 - cos(alongRun * 0.052 - 1.2) * 4.6);
          float resortTracks = (smoothstep(0.91, 0.99, abs(trackArc1)) + smoothstep(0.92, 0.995, abs(trackArc2)) * 0.85) * groomed * (1.0 - smoothstep(16.0, 95.0, camDist));

          // Wind-sculpted sastrugi & snow drift ripples on ungroomed bowls & glades!
          float sastrugi = fbmSnow(vec2(vWorldPos.x * 0.18 + vWorldPos.z * 0.06, vWorldPos.z * 0.045 - vWorldPos.x * 0.02));
          float driftWave = sin(vWorldPos.x * 0.55 + vWorldPos.z * 0.18 + medSnow * 4.0) * 0.5 + 0.5;

          // Rolling high-res real-time carved ski tracks!
          vec2 trackUV = (vWorldPos.xz - uTrackOrigin) / uTrackSpan + 0.5;
          vec2 edgeDist = min(trackUV, 1.0 - trackUV);
          float trackMask = smoothstep(0.02, 0.09, min(edgeDist.x, edgeDist.y));

          float trackDisp = 0.0;
          vec2 trackGrad = vec2(0.0);
          if (trackMask > 0.001) {
            float texel = 2.0 / 1024.0;
            float tC = texture2D(uTrackMap, trackUV).r;
            float tL = texture2D(uTrackMap, trackUV - vec2(texel, 0.0)).r;
            float tR = texture2D(uTrackMap, trackUV + vec2(texel, 0.0)).r;
            float tU = texture2D(uTrackMap, trackUV - vec2(0.0, texel)).r;
            float tD = texture2D(uTrackMap, trackUV + vec2(0.0, texel)).r;
            // Smooth 5-tap average for anti-aliased trench shading
            float tSmooth = (tC * 2.0 + tL + tR + tU + tD) / 6.0;
            trackDisp = (tSmooth - 0.5) * 2.0 * trackMask;
            trackGrad = vec2(tR - tL, tD - tU) * 4.2 * trackMask;
          }

          vec3 freshSnow = vec3(0.955, 0.972, 0.995);
          vec3 packedSnow = vec3(0.885, 0.918, 0.962);
          vec3 shadowTint = mix(vec3(0.74, 0.83, 0.95), uSkyShadowColor * 1.12, 0.48);
          vec3 snowColor = mix(freshSnow, packedSnow, groomed * 0.45 + skiedWear * 0.22);

          // Organic skied-in snow shading, chopped powder crud & wind sastrugi relief!
          snowColor *= 1.0 - corduroyFade * 0.02 * (1.0 - fineCorduroy);
          snowColor *= 1.0 - groomerSeam * 0.026;
          snowColor *= 1.0 - resortTracks * 0.042;
          snowColor *= 0.955 + 0.05 * macroSnow + 0.032 * (skiedChop - 0.5) + 0.038 * (1.0 - groomed) * (sastrugi - 0.5);
          snowColor *= 1.0 - (1.0 - groomed) * 0.025 * (1.0 - driftWave);

          // Crisp real-time carved twin trenches right behind the skis!
          float trenchDepth = clamp(-trackDisp, 0.0, 1.0);
          float rimLift = clamp(trackDisp, 0.0, 1.0);
          snowColor = mix(snowColor, shadowTint * 0.88, trenchDepth * 0.62);
          snowColor += vec3(0.05, 0.052, 0.06) * rimLift;

          // Striated alpine granite cliff faces (isotropic 3D rock texture!)
          float rockSlope = 1.0 - clamp(vWorldNormal.y, 0.0, 1.0);
          float rockPattern = fbmSnow(vWorldPos.xz * 0.08 + vec2(vWorldPos.y * 0.06, -vWorldPos.y * 0.05));
          float rockDetail = fbmSnow(vWorldPos.xz * 0.42 + vWorldPos.y * 0.28);
          vec3 graniteDark = vec3(0.18, 0.20, 0.24);
          vec3 graniteMid = vec3(0.35, 0.38, 0.43);
          vec3 graniteLight = vec3(0.50, 0.52, 0.56);
          vec3 rockCol = mix(graniteDark, graniteMid, rockPattern);
          rockCol = mix(rockCol, graniteLight, smoothstep(0.52, 0.84, rockDetail) * 0.45);
          float ledgeSnow = smoothstep(0.60, 0.85, vWorldNormal.y + (macroSnow - 0.5) * 0.28);
          float finalRock = clamp(rockMask * (1.0 - ledgeSnow * 0.62) + smoothstep(0.35, 0.50, rockSlope) * (1.0 - groomed) * 0.82, 0.0, 1.0);

          diffuseColor.rgb = mix(snowColor, rockCol, finalRock);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          // Scraped hardpack patches gleam slightly glossier than powdery edges!
          float snowRough = mix(0.84, 0.50, groomed);
          snowRough = mix(snowRough, 0.36, skiedWear * 0.45);
          snowRough = mix(snowRough, 0.92, powder * (1.0 - groomed) * 0.65);
          snowRough = mix(snowRough, 0.32, clamp(-trackDisp, 0.0, 1.0) * 0.6);
          snowRough += (fineGrain - 0.5) * 0.09;
          roughnessFactor = mix(clamp(snowRough, 0.24, 0.96), 0.94, finalRock);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          vec3 worldPerturb = vec3(0.0);
          // 1. Subtle broken-up micro-corduroy (fades smoothly into skied-in resort texture!)
          float cordDeriv = cos(acrossRun * 58.0 + (medSnow - 0.5) * 2.2) * 0.018 * corduroyFade;
          worldPerturb.xz += cPerp * cordDeriv;
          // 2. Resort morning ski-carve ruts & chopped snow relief!
          float rutDeriv = (cos(acrossRun * 1.45 + sin(alongRun * 0.045 + 0.5) * 5.2) * 0.045 + cos(acrossRun * 1.95 - cos(alongRun * 0.052 - 1.2) * 4.6) * 0.035) * groomed * (1.0 - smoothstep(14.0, 75.0, camDist));
          worldPerturb.xz += cPerp * rutDeriv;
          // 3. Pronounced wind-carved sastrugi & soft powder bumps on off-piste/bowls/glades!
          float s1 = fbmSnow(vWorldPos.xz * 0.24 + vec2(0.22, 0.0)) - fbmSnow(vWorldPos.xz * 0.24 - vec2(0.22, 0.0));
          float s2 = fbmSnow(vWorldPos.xz * 0.24 + vec2(0.0, 0.22)) - fbmSnow(vWorldPos.xz * 0.24 - vec2(0.0, 0.22));
          float microFade = 1.0 - smoothstep(38.0, 195.0, camDist);
          worldPerturb.xz += vec2(s1, s2) * mix(0.68, 0.16, groomed) * microFade;
          // 4. Fine granular snow crystals close to camera
          float g1 = vnoise(vWorldPos.xz * 3.6 + vec2(0.09, 0.0)) - vnoise(vWorldPos.xz * 3.6 - vec2(0.09, 0.0));
          float g2 = vnoise(vWorldPos.xz * 3.6 + vec2(0.0, 0.09)) - vnoise(vWorldPos.xz * 3.6 - vec2(0.0, 0.09));
          worldPerturb.xz += vec2(g1, g2) * 0.08 * (1.0 - smoothstep(8.0, 32.0, camDist));
          // 5. Rock crag normal
          worldPerturb.xz += vec2(s1, s2) * finalRock * 0.9;
          // 6. Crisp smooth real-time carved twin ski tracks!
          worldPerturb.xz -= trackGrad * 0.14;

          vec3 viewPerturb = (viewMatrix * vec4(worldPerturb, 0.0)).xyz;
          normal = normalize(normal + viewPerturb);`
        )
        .replace(
          '#include <dithering_fragment>',
          `vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 N = normalize(vWorldNormal);
          float ndotl = dot(N, uSunDir);

          // Cool alpine sky subsurface bounce inside snow shadows
          float shadowWrap = smoothstep(0.25, -0.35, ndotl);
          gl_FragColor.rgb += (1.0 - finalRock) * uSkyShadowColor * shadowWrap * (0.14 * (1.0 - uNightAmount * 0.82));

          // Delicate pinpoint sunlit micro-crystal snow glints
          if (uSparkleIntensity > 0.01 && camDist < 58.0 && finalRock < 0.45) {
            vec2 spUV = vWorldPos.xz * 28.0;
            vec2 cell = floor(spUV);
            vec2 f = fract(spUV) - 0.5;
            float radial = smoothstep(0.30, 0.03, length(f));
            vec3 randNormal = normalize(vec3(
              hash21(cell) - 0.5,
              1.85 + hash21(cell + 17.3) * 0.8,
              hash21(cell + 43.1) - 0.5
            ));
            vec3 H = normalize(uSunDir + V);
            float spec = pow(max(dot(randNormal, H), 0.0), 110.0);
            float gate = step(0.86, hash21(cell + 91.7));
            float fade = (1.0 - smoothstep(10.0, 54.0, camDist)) * smoothstep(0.06, 0.28, ndotl);
            gl_FragColor.rgb += uSunColor * spec * gate * radial * fade * uSparkleIntensity * 1.35;
          }

          // Night-skiing warm stadium floodlight pools
          if (uNightAmount > 0.02) {
            vec3 floodAccum = vec3(0.0);
            for (int i = 0; i < 16; i++) {
              vec3 lp = uFloodLights[i];
              vec3 d = lp - vWorldPos;
              float distSq = dot(d, d);
              if (distSq < 13500.0) {
                float atten = 1.0 / (1.0 + distSq * 0.00044);
                float falloff = smoothstep(118.0, 10.0, sqrt(distSq));
                float lambert = max(dot(N, normalize(d)), 0.18);
                floodAccum += vec3(1.0, 0.88, 0.70) * atten * falloff * lambert * 1.5;
              }
            }
            gl_FragColor.rgb += diffuseColor.rgb * floodAccum * uNightAmount;
          }

          #include <dithering_fragment>`
        );
    };

    this.mesh = new THREE.Mesh(geom, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
  }
}
