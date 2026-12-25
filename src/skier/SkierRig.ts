import * as THREE from 'three';
import type { SkierSnapshot } from '../types';

export interface SkierOutfit {
  jacket: number;
  jacketAccent: number;
  pants: number;
  helmet: number;
  goggles: number;
  skiTop: number;
  skiAccent: number;
  pack: number;
}

export const PLAYER_OUTFIT: SkierOutfit = {
  jacket: 0xd4522a,       // Sunlit alpine terracotta Gore-Tex shell
  jacketAccent: 0x353f4c, // Readable slate-charcoal reinforced shoulder/hood panels
  pants: 0x323b47,        // Technical charcoal-slate insulated ski pants (never crushed black!)
  helmet: 0x2a313b,       // Satin charcoal helmet
  goggles: 0xe69435,      // Reflective iridium amber panoramic lens
  skiTop: 0x2b3440,       // Carbon dark twin-tip all-mountain skis
  skiAccent: 0xe0702b,    // Alpine orange tip accent
  pack: 0x3a4350,         // Compact backcountry pack with readable volume
};

export const AI_OUTFITS: SkierOutfit[] = [
  { jacket: 0x1f5a78, jacketAccent: 0x152530, pants: 0x1f242c, helmet: 0xe6eaee, goggles: 0x2fa8cc, skiTop: 0x2a3441, skiAccent: 0x4fb3d4, pack: 0x1b2229 },
  { jacket: 0xd19a2e, jacketAccent: 0x2b261e, pants: 0x22262e, helmet: 0x1b1f26, goggles: 0xd96b27, skiTop: 0x1d2228, skiAccent: 0xe5b843, pack: 0x2a2c31 },
  { jacket: 0x2c5e42, jacketAccent: 0x1a2c22, pants: 0x2a2520, helmet: 0x1c2226, goggles: 0x52c49b, skiTop: 0x232d28, skiAccent: 0x72b07d, pack: 0x1f2622 },
  { jacket: 0x8f2936, jacketAccent: 0x24191c, pants: 0x1e2128, helmet: 0x20242c, goggles: 0xe07e3c, skiTop: 0x262930, skiAccent: 0xc44b57, pack: 0x1a1e24 },
  { jacket: 0xd8dde4, jacketAccent: 0x2b333f, pants: 0x252d3a, helmet: 0x1e242c, goggles: 0x3b7fd4, skiTop: 0x1d232b, skiAccent: 0x5a94e0, pack: 0x2c3440 },
  { jacket: 0x3b4d6b, jacketAccent: 0x1f2838, pants: 0x38322c, helmet: 0x252930, goggles: 0xd49635, skiTop: 0x242a33, skiAccent: 0xd87b32, pack: 0x1c2129 },
  { jacket: 0x6b3a2e, jacketAccent: 0x2b1d1a, pants: 0x1f242a, helmet: 0xdadfe6, goggles: 0xd46a2c, skiTop: 0x212429, skiAccent: 0xc86432, pack: 0x242930 },
  { jacket: 0x25485c, jacketAccent: 0x8e3824, pants: 0x1c2026, helmet: 0x1b2028, goggles: 0x4bc2b4, skiTop: 0x1e242b, skiAccent: 0x9e422c, pack: 0x202730 },
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * High-detail articulated human skier with realistic alpine gear & biomechanical IK solver:
 * - Sculpted Gore-Tex shell jacket, hood, backpack, ski pants, hinged boots, bindings, twin-tip skis, poles
 * - Real 2-bone analytical leg IK so boots stay locked in ski bindings while hips drop & angulate!
 * - Upper/lower body separation, downhill ski extension, uphill ski lead-change, pole planting,
 *   aero speed tuck, mid-air grabs (hand reaches to ski!), lift-chair seated pose, and crash tumble.
 */
export class SkierRig {
  public readonly root = new THREE.Group();
  private readonly slopeFrame = new THREE.Group();
  private readonly airFrame = new THREE.Group();

  // Skis (independently positioned & edged on snow)
  private readonly leftSkiGroup = new THREE.Group();
  private readonly rightSkiGroup = new THREE.Group();
  private readonly leftSkiMesh: THREE.Group;
  private readonly rightSkiMesh: THREE.Group;

  // Articulated Skeleton Hierarchy
  private readonly pelvis = new THREE.Group();
  private readonly pelvisBody = new THREE.Group();
  private readonly spine = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly headGroup = new THREE.Group();

  private readonly leftHip = new THREE.Group();
  private readonly leftKnee = new THREE.Group();
  private readonly leftAnkle = new THREE.Group();
  private readonly rightHip = new THREE.Group();
  private readonly rightKnee = new THREE.Group();
  private readonly rightAnkle = new THREE.Group();

  private readonly leftShoulder = new THREE.Group();
  private readonly leftElbow = new THREE.Group();
  private readonly leftPole = new THREE.Group();
  private readonly rightShoulder = new THREE.Group();
  private readonly rightElbow = new THREE.Group();
  private readonly rightPole = new THREE.Group();

  // Leg bone lengths for exact 2-bone IK (hip -> knee -> ankle)
  private readonly thighLen = 0.44;
  private readonly shinLen = 0.44;
  private readonly bootHeight = 0.14;

  private smoothNormal = new THREE.Vector3(0, 1, 0);
  private tmpQuat = new THREE.Quaternion();
  private tmpUp = new THREE.Vector3(0, 1, 0);
  private tmpFwd = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpMat = new THREE.Matrix4();

  constructor(outfit: SkierOutfit = PLAYER_OUTFIT, castShadow = true) {
    this.root.add(this.slopeFrame);
    this.slopeFrame.add(this.airFrame);

    // Materials with realistic fabric/shell roughness
    const jacketMat = new THREE.MeshStandardMaterial({
      color: outfit.jacket,
      roughness: 0.72,
      metalness: 0.04,
    });
    const jacketAccentMat = new THREE.MeshStandardMaterial({
      color: outfit.jacketAccent,
      roughness: 0.78,
      metalness: 0.06,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: outfit.pants,
      roughness: 0.80,
      metalness: 0.03,
    });
    const bootMat = new THREE.MeshStandardMaterial({
      color: 0x22272f,
      roughness: 0.38,
      metalness: 0.18,
    });
    const buckleMat = new THREE.MeshStandardMaterial({
      color: 0xb9c2cc,
      roughness: 0.25,
      metalness: 0.82,
    });
    const helmetMat = new THREE.MeshStandardMaterial({
      color: outfit.helmet,
      roughness: 0.32,
      metalness: 0.12,
    });
    const goggleMat = new THREE.MeshStandardMaterial({
      color: outfit.goggles,
      roughness: 0.12,
      metalness: 0.78,
      emissive: outfit.goggles,
      emissiveIntensity: 0.08,
    });
    const gloveMat = new THREE.MeshStandardMaterial({
      color: 0x16191f,
      roughness: 0.7,
      metalness: 0.05,
    });
    const packMat = new THREE.MeshStandardMaterial({
      color: outfit.pack,
      roughness: 0.82,
      metalness: 0.05,
    });
    const poleShaftMat = new THREE.MeshStandardMaterial({
      color: 0x2c323b,
      roughness: 0.28,
      metalness: 0.75,
    });

    // Build Left & Right Skis (1.84m rockered all-mountain twin-tips with bindings!)
    this.leftSkiMesh = this.buildSki(outfit.skiTop, outfit.skiAccent, buckleMat, castShadow);
    this.rightSkiMesh = this.buildSki(outfit.skiTop, outfit.skiAccent, buckleMat, castShadow);
    this.leftSkiGroup.add(this.leftSkiMesh);
    this.rightSkiGroup.add(this.rightSkiMesh);
    this.airFrame.add(this.leftSkiGroup);
    this.airFrame.add(this.rightSkiGroup);

    // Pelvis / Hips (pelvis stays unrotated in airFrame so leg IK locks boots dead-center in bindings; pelvisBody carries visual/torso tilt!)
    this.airFrame.add(this.pelvis);
    this.pelvis.add(this.pelvisBody);
    const pelvisGeo = new THREE.CapsuleGeometry(0.155, 0.10, 8, 14);
    pelvisGeo.rotateZ(Math.PI / 2);
    const pelvisMesh = new THREE.Mesh(pelvisGeo, pantsMat);
    pelvisMesh.scale.set(1.05, 0.85, 0.78);
    pelvisMesh.castShadow = castShadow;
    this.pelvisBody.add(pelvisMesh);

    // Jacket lower snow-skirt overlapping the pelvis cleanly
    const skirtGeo = new THREE.CylinderGeometry(0.165, 0.195, 0.16, 14);
    const skirtMesh = new THREE.Mesh(skirtGeo, jacketMat);
    skirtMesh.position.set(0, 0.08, 0);
    skirtMesh.scale.set(1.06, 1, 0.76);
    skirtMesh.castShadow = castShadow;
    this.pelvisBody.add(skirtMesh);

    // Spine & Torso (sculpted athletic winter jacket)
    this.spine.position.set(0, 0.08, 0);
    this.pelvisBody.add(this.spine);

    this.chest.position.set(0, 0.24, 0);
    this.spine.add(this.chest);

    const torsoGeo = new THREE.CapsuleGeometry(0.175, 0.26, 10, 16);
    const torsoMesh = new THREE.Mesh(torsoGeo, jacketMat);
    torsoMesh.position.set(0, 0.04, 0);
    torsoMesh.scale.set(1.16, 1.0, 0.72);
    torsoMesh.castShadow = castShadow;
    this.chest.add(torsoMesh);

    // Reinforced shoulder yoke (dark contrast panel on upper back/shoulders)
    const yokeGeo = new THREE.CapsuleGeometry(0.145, 0.24, 8, 14);
    yokeGeo.rotateZ(Math.PI / 2);
    const yokeMesh = new THREE.Mesh(yokeGeo, jacketAccentMat);
    yokeMesh.position.set(0, 0.17, -0.01);
    yokeMesh.scale.set(1.05, 0.65, 0.82);
    yokeMesh.castShadow = castShadow;
    this.chest.add(yokeMesh);

    // Folded Gore-Tex jacket hood at back of collar (iconic realistic detail from behind!)
    const hoodGeo = new THREE.SphereGeometry(0.115, 12, 10);
    const hoodMesh = new THREE.Mesh(hoodGeo, jacketAccentMat);
    hoodMesh.position.set(0, 0.23, -0.105);
    hoodMesh.scale.set(1.15, 0.62, 0.72);
    hoodMesh.castShadow = castShadow;
    this.chest.add(hoodMesh);

    // Compact backcountry ski backpack (adds realistic depth & pro freeride look from behind!)
    const packBodyGeo = new THREE.BoxGeometry(0.25, 0.36, 0.11);
    const packMesh = new THREE.Mesh(packBodyGeo, packMat);
    packMesh.position.set(0, 0.02, -0.155);
    packMesh.castShadow = castShadow;
    this.chest.add(packMesh);

    const packCapGeo = new THREE.CapsuleGeometry(0.085, 0.14, 6, 10);
    packCapGeo.rotateZ(Math.PI / 2);
    const packCap = new THREE.Mesh(packCapGeo, packMat);
    packCap.position.set(0, 0.17, -0.15);
    packCap.scale.set(1.0, 0.65, 0.62);
    this.chest.add(packCap);

    // Diagonal ski-carry strap detail on back of pack
    const strapGeo = new THREE.BoxGeometry(0.025, 0.34, 0.015);
    const strapMesh = new THREE.Mesh(strapGeo, jacketMat);
    strapMesh.position.set(0, 0.02, -0.212);
    strapMesh.rotation.z = 0.28;
    this.chest.add(strapMesh);

    // Head / Neck / Helmet / Goggles
    this.headGroup.position.set(0, 0.26, 0.02);
    this.chest.add(this.headGroup);

    // Dark neck gaiter / balaclava
    const neckMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.082, 0.11, 10),
      gloveMat
    );
    neckMesh.position.set(0, 0.04, 0);
    this.headGroup.add(neckMesh);

    // Head base (covered by balaclava)
    const headBase = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 12), gloveMat);
    headBase.position.set(0, 0.13, 0.01);
    headBase.scale.set(0.95, 1.06, 1.02);
    this.headGroup.add(headBase);

    // Sculpted Alpine Ski Helmet
    const helmetShell = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.68),
      helmetMat
    );
    helmetShell.position.set(0, 0.145, 0.0);
    helmetShell.scale.set(1.02, 1.05, 1.12);
    helmetShell.castShadow = castShadow;
    this.headGroup.add(helmetShell);

    // Helmet ear pads
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.07, 0.075), helmetMat);
      ear.position.set(side * 0.118, 0.105, -0.01);
      this.headGroup.add(ear);
    }

    // Goggle strap wrapping around back of helmet (super authentic detail seen in follow-cam!)
    const goggleStrap = new THREE.Mesh(
      new THREE.TorusGeometry(0.125, 0.016, 6, 20),
      jacketMat
    );
    goggleStrap.rotation.x = Math.PI / 2;
    goggleStrap.position.set(0, 0.135, -0.005);
    goggleStrap.scale.set(1.02, 1.12, 1.0);
    this.headGroup.add(goggleStrap);

    // Curved reflective panoramic ski goggles on front
    const goggleFrame = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.112, 0.068, 14, 1, false, -0.9, 1.8),
      gloveMat
    );
    goggleFrame.position.set(0, 0.138, 0.025);
    this.headGroup.add(goggleFrame);

    const goggleLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.119, 0.116, 0.056, 14, 1, false, -0.82, 1.64),
      goggleMat
    );
    goggleLens.position.set(0, 0.138, 0.028);
    this.headGroup.add(goggleLens);

    // Build Left & Right Legs (Hip -> Thigh -> Knee -> Shin -> Boot) matching local basis (+X = left, -X = right)
    this.buildLeg(this.leftHip, this.leftKnee, this.leftAnkle, 0.125, pantsMat, bootMat, buckleMat, castShadow);
    this.buildLeg(this.rightHip, this.rightKnee, this.rightAnkle, -0.125, pantsMat, bootMat, buckleMat, castShadow);

    // Build Left & Right Arms + Ski Poles matching local basis (+X = left, -X = right)
    this.buildArm(
      this.leftShoulder,
      this.leftElbow,
      this.leftPole,
      0.23,
      jacketMat,
      jacketAccentMat,
      gloveMat,
      poleShaftMat,
      castShadow
    );
    this.buildArm(
      this.rightShoulder,
      this.rightElbow,
      this.rightPole,
      -0.23,
      jacketMat,
      jacketAccentMat,
      gloveMat,
      poleShaftMat,
      castShadow
    );
  }

  private buildSki(
    topColor: number,
    accentColor: number,
    metalMat: THREE.Material,
    castShadow: boolean
  ): THREE.Group {
    const g = new THREE.Group();
    const topMat = new THREE.MeshStandardMaterial({
      color: topColor,
      roughness: 0.34,
      metalness: 0.25,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.35,
      metalness: 0.2,
    });
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x111317,
      roughness: 0.25,
      metalness: 0.3,
    });

    // Main ski deck (1.54m center + curved upturned tip + twin tail = ~1.84m realistic length)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.102, 0.018, 1.48), topMat);
    deck.position.set(0, 0.012, 0.04);
    deck.castShadow = castShadow;
    g.add(deck);

    // Subtle metallic steel edge trim
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.106, 0.008, 1.46), metalMat);
    edge.position.set(0, 0.006, 0.04);
    g.add(edge);

    // Accent racing stripe on ski topsheet
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.004, 0.55), accentMat);
    stripe.position.set(0, 0.022, 0.42);
    g.add(stripe);

    // Rockered upturned ski tip (front, +Z)
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.015, 0.26), accentMat);
    tip.position.set(0, 0.055, 0.88);
    tip.rotation.x = -0.34;
    tip.castShadow = castShadow;
    g.add(tip);

    // Subtle twin-tip upturned tail (rear, -Z)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.104, 0.015, 0.16), topMat);
    tail.position.set(0, 0.032, -0.75);
    tail.rotation.x = 0.22;
    tail.castShadow = castShadow;
    g.add(tail);

    // Ski binding (toe piece + heel tower)
    const toeBind = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.034, 0.12), baseMat);
    toeBind.position.set(0, 0.035, 0.14);
    g.add(toeBind);
    const heelBind = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.046, 0.14), baseMat);
    heelBind.position.set(0, 0.042, -0.18);
    g.add(heelBind);

    return g;
  }

  private buildLeg(
    hip: THREE.Group,
    knee: THREE.Group,
    ankle: THREE.Group,
    xOffset: number,
    pantsMat: THREE.Material,
    bootMat: THREE.Material,
    buckleMat: THREE.Material,
    castShadow: boolean
  ): void {
    hip.position.set(xOffset, -0.02, 0);
    this.pelvis.add(hip);

    // Thigh (natural loose insulated ski pant silhouette)
    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.088, this.thighLen - 0.12, 8, 12),
      pantsMat
    );
    thigh.position.set(0, -this.thighLen * 0.5, 0);
    thigh.scale.set(1.02, 1.0, 1.08);
    thigh.castShadow = castShadow;
    hip.add(thigh);

    knee.position.set(0, -this.thighLen, 0);
    hip.add(knee);

    // Shin (slightly flared pant cuff over boot)
    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.095, this.shinLen * 0.86, 12),
      pantsMat
    );
    shin.position.set(0, -this.shinLen * 0.44, 0);
    shin.castShadow = castShadow;
    knee.add(shin);

    // Boot cuff + foot shell
    ankle.position.set(0, -this.shinLen, 0);
    knee.add(ankle);

    const bootCuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.072, 0.16, 10),
      bootMat
    );
    bootCuff.position.set(0, 0.04, 0.01);
    bootCuff.castShadow = castShadow;
    ankle.add(bootCuff);

    const bootFoot = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.105, 0.30), bootMat);
    bootFoot.position.set(0, -0.065, 0.06);
    bootFoot.castShadow = castShadow;
    ankle.add(bootFoot);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.018, 0.05), buckleMat);
    buckle.position.set(0, 0.04, 0.03);
    ankle.add(buckle);
  }

  private buildArm(
    shoulder: THREE.Group,
    elbow: THREE.Group,
    pole: THREE.Group,
    xOffset: number,
    jacketMat: THREE.Material,
    accentMat: THREE.Material,
    gloveMat: THREE.Material,
    poleShaftMat: THREE.Material,
    castShadow: boolean
  ): void {
    shoulder.position.set(xOffset, 0.15, 0);
    this.chest.add(shoulder);

    // Upper arm sleeve
    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.22, 8, 10), accentMat);
    upperArm.position.set(0, -0.14, 0);
    upperArm.castShadow = castShadow;
    shoulder.add(upperArm);

    elbow.position.set(0, -0.28, 0);
    shoulder.add(elbow);

    // Forearm sleeve
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.20, 8, 10), jacketMat);
    forearm.position.set(0, -0.13, 0);
    forearm.castShadow = castShadow;
    elbow.add(forearm);

    // Insulated ski glove
    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.095, 0.095), gloveMat);
    glove.position.set(0, -0.26, 0.015);
    glove.castShadow = castShadow;
    elbow.add(glove);

    // Ski Pole attached cleanly inside the glove
    pole.position.set(0, -0.26, 0.03);
    elbow.add(pole);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.13, 8), gloveMat);
    grip.position.set(0, 0.02, 0);
    pole.add(grip);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0065, 1.18, 8), poleShaftMat);
    shaft.position.set(0, -0.58, 0);
    shaft.castShadow = castShadow;
    pole.add(shaft);

    // Snow basket near pole tip
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.01, 10), gloveMat);
    basket.position.set(0, -1.08, 0);
    pole.add(basket);
  }

  /**
   * 2-bone analytical leg IK in the sagittal (Y-Z) plane + lateral hip roll so
   * ski boots ALWAYS stay planted solidly in their bindings regardless of knee crouch or carving lean!
   */
  private solveLegIK(
    hip: THREE.Group,
    knee: THREE.Group,
    ankle: THREE.Group,
    hipPos: THREE.Vector3,
    ankleTarget: THREE.Vector3,
    edgeTilt: number,
    railYaw = 0
  ): void {
    const dx = ankleTarget.x - hipPos.x;
    const dy = ankleTarget.y - hipPos.y;
    const dz = ankleTarget.z - hipPos.z;

    const L1 = this.thighLen;
    const L2 = this.shinLen;
    // Lateral lean angle of the whole leg
    const roll = Math.atan2(dx, Math.max(0.18, -dy));
    const planarY = -Math.hypot(dx, dy);
    const dist = clamp(Math.hypot(planarY, dz), 0.28, L1 + L2 - 0.015);

    const cosKnee = clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1);
    const kneeInterior = Math.acos(cosKnee);
    const kneeFlex = Math.PI - kneeInterior;

    const baseAngle = Math.atan2(dz, -planarY);
    const cosHipOff = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
    const hipOff = Math.acos(cosHipOff);

    const thighPitch = -(baseAngle + hipOff);
    const shinPitch = kneeFlex;

    hip.rotation.order = 'ZXY';
    hip.rotation.set(thighPitch, 0, roll);
    knee.rotation.set(shinPitch, 0, 0);
    // Exact inverse of ZXY hip+knee rotation followed by ski yaw & edge roll keeps boot soles 100% flush on bindings!
    ankle.rotation.order = 'XZY';
    ankle.rotation.set(-(thighPitch + shinPitch), railYaw, -roll + edgeTilt);
  }

  public update(
    dt: number,
    s: SkierSnapshot,
    terrainNormal: THREE.Vector3,
    time: number
  ): void {
    // 1. Place root at skier world position
    this.root.position.set(s.x, s.y, s.z);

    // Smooth terrain normal when grounded; level to world-up when airborne or on lift
    const targetNormal = s.grounded ? terrainNormal : this.tmpUp;
    this.smoothNormal.lerp(targetNormal, Math.min(1, 12 * dt)).normalize();

    // Build slope-aligned coordinate frame pointing along ski heading!
    const fwdX = Math.sin(s.heading);
    const fwdZ = Math.cos(s.heading);
    this.tmpFwd.set(fwdX, 0, fwdZ);
    // Project forward onto slope plane
    this.tmpFwd.addScaledVector(this.smoothNormal, -this.tmpFwd.dot(this.smoothNormal)).normalize();
    this.tmpRight.crossVectors(this.smoothNormal, this.tmpFwd).normalize();

    this.tmpMat.makeBasis(this.tmpRight, this.smoothNormal, this.tmpFwd);
    this.tmpQuat.setFromRotationMatrix(this.tmpMat);
    this.slopeFrame.quaternion.copy(this.tmpQuat);

    // 2. Airborne flips/rolls or Crash tumble
    if (s.crashed) {
      const tumble = (1.65 - s.crashTimer) * 5.2;
      this.airFrame.position.set(0, 0.32, 0);
      this.airFrame.rotation.set(Math.PI * 0.48 + Math.sin(tumble) * 0.45, tumble * 0.6, Math.cos(tumble) * 0.5);
    } else if (s.onLiftId) {
      this.airFrame.position.set(0, 0, 0);
      this.airFrame.rotation.set(0, 0, 0);
    } else if (!s.grounded && !s.grinding) {
      this.airFrame.position.set(0, 0, 0);
      this.airFrame.rotation.set(s.pitchAngle, 0, s.rollAngle);
    } else {
      this.airFrame.position.set(0, 0, 0);
      this.airFrame.rotation.set(0, 0, 0);
    }

    // 3. Chairlift Seated Pose!
    if (s.onLiftId) {
      this.applyLiftSeatedPose(time);
      return;
    }

    // 4. Compute realistic ski positions (stance width, lead-change during carving, rail sideways stance, mid-air spread!)
    // Note: in our local frame, +X is skier's LEFT (since cross(Up, +Z) = +X!), -X is skier's RIGHT.
    // Wait: let's check our basis!
    // tmpRight = cross(Up, Fwd) = (0,1,0) x (0,0,1) = (+1, 0, 0) = skier's LEFT!
    // So in local frame:
    //   +X = skier's LEFT side (screen-left when looking from behind toward +Z)
    //   -X = skier's RIGHT side (screen-right when looking from behind toward +Z)
    // And in SkierPhysics:
    //   edgeAngle < 0 = turning LEFT (toward +X)
    //   edgeAngle > 0 = turning RIGHT (toward -X)
    // So leaning INTO a RIGHT turn (edgeAngle > 0) means hips move toward -X!
    // Leaning INTO a LEFT turn (edgeAngle < 0) means hips move toward +X!
    const stanceHalf = s.grinding ? 0.22 : 0.165 + s.tuckAmount * 0.045;
    const edge = s.edgeAngle; // positive = turning right (-X), negative = turning left (+X)

    // Inside ski advances forward slightly (~16cm lead-change — hallmark of expert skiing!)
    const leadShift = clamp(edge * 0.17, -0.18, 0.18);
    // In local coords: leftSki is at +X, rightSki is at -X
    const leftSkiX = stanceHalf;
    const rightSkiX = -stanceHalf;
    const leftSkiZ = -leadShift;  // when edge < 0 (left turn), left ski is inside -> advances (+Z)!
    const rightSkiZ = leadShift;  // when edge > 0 (right turn), right ski is inside -> advances (+Z)!

    // Ski edge roll: rotating around +Z by POSITIVE angle tilts top toward -X (RIGHT)!
    // Wait: right-hand rule around +Z: thumb along +Z -> fingers curl from +X toward +Y!
    // So +rotZ moves +Y toward -X (RIGHT)!
    // Let's verify: (0, 1, 0) rotated by +theta around Z -> (-sin(theta), cos(theta), 0) -> leans toward -X (RIGHT)!
    // YES! So positive edgeAngle (turning RIGHT) -> POSITIVE rotation.z on skis & hips!
    const skiEdgeRoll = edge * 0.88;
    const speedChatter =
      s.grounded && s.speed > 12
        ? Math.sin(time * 38 + s.x) * 0.015 * clamp((s.speed - 12) / 25, 0, 1)
        : 0;

    // Slight tip raise in deep powder or mid-air grab
    const airSkiPitch = !s.grounded && !s.grinding ? -0.18 - (s.grab !== 'none' ? 0.25 : 0) : 0;
    const railYaw = s.grinding ? Math.PI * 0.42 : 0; // Stylish sideways boardslide/rail-slide stance!

    // Position left & right skis
    const airTuckLift = !s.grounded && !s.grinding ? 0.22 + (s.grab !== 'none' ? 0.22 : 0) : 0;
    this.leftSkiGroup.position.set(leftSkiX, airTuckLift, leftSkiZ);
    this.rightSkiGroup.position.set(rightSkiX, airTuckLift, rightSkiZ);
    this.leftSkiGroup.rotation.set(airSkiPitch + speedChatter, railYaw, skiEdgeRoll);
    this.rightSkiGroup.rotation.set(airSkiPitch - speedChatter, railYaw, skiEdgeRoll);

    // 5. Pelvis position: drops with kneeCompression, drives strongly INTO the turn (true alpine angulation!)
    const baseHipY = 0.94;
    const crouchDrop = s.kneeCompression * 0.34;
    const hipY = baseHipY - crouchDrop + (s.grounded ? 0 : airTuckLift * 0.35);
    const hipShiftX = -s.leanAngle * 0.44;
    const hipShiftZ = -0.05 - s.tuckAmount * 0.10 + s.kneeCompression * 0.05;

    this.pelvis.position.set(hipShiftX, hipY, hipShiftZ);
    this.pelvis.rotation.set(0, 0, 0);
    this.pelvisBody.rotation.set(
      0.18 + s.tuckAmount * 0.30 + s.kneeCompression * 0.16,
      railYaw * 0.65,
      s.leanAngle * 0.42
    );

    // 6. Upper/Lower Body Separation & Counter-Angulation (stacked athletic torso over outside ski!)
    const torsoForwardLean =
      0.28 +
      s.tuckAmount * 0.86 +
      s.crouchCharge * 0.28 +
      (s.grab !== 'none' ? 0.46 : 0);
    const counterAngulation = s.angulation * 0.85;
    const counterRotationY = -edge * 0.34 - railYaw * 0.35;

    this.spine.rotation.set(torsoForwardLean * 0.55, counterRotationY * 0.55, counterAngulation * 0.65);
    this.chest.rotation.set(torsoForwardLean * 0.45, counterRotationY * 0.45, counterAngulation * 0.35);

    // Head stays level with horizon & looks ahead into the turn!
    const headLookYaw = -edge * 0.26;
    const headPitch = -torsoForwardLean * 0.74;
    this.headGroup.rotation.set(headPitch, headLookYaw, -s.leanAngle * 0.32);

    // 7. Solve exact 2-bone Leg IK from unrotated hip joints to left/right ski boots!
    const lHipLocal = new THREE.Vector3(hipShiftX + 0.125, hipY - 0.02, hipShiftZ);
    const rHipLocal = new THREE.Vector3(hipShiftX - 0.125, hipY - 0.02, hipShiftZ);
    const lAnkleTarget = new THREE.Vector3(leftSkiX, this.bootHeight + airTuckLift, leftSkiZ);
    const rAnkleTarget = new THREE.Vector3(rightSkiX, this.bootHeight + airTuckLift, rightSkiZ);

    this.solveLegIK(this.leftHip, this.leftKnee, this.leftAnkle, lHipLocal, lAnkleTarget, skiEdgeRoll, railYaw);
    this.solveLegIK(this.rightHip, this.rightKnee, this.rightAnkle, rHipLocal, rAnkleTarget, skiEdgeRoll, railYaw);

    // 8. Athletic Arm Framing, Rhythmic Pole Plants, Tuck Poles, Rail Balance & Mid-Air Grabs!
    this.poseArmsAndPoles(s, time);
  }

  private poseArmsAndPoles(s: SkierSnapshot, time: number): void {
    const tuck = s.tuckAmount;
    const breathe = Math.sin(time * 3.1) * 0.03;

    // Default athletic carving arm frame: hands forward & wide, poles sweeping cleanly back!
    // In World Cup tuck (tuck->1): elbows hug ribs, hands near helmet chin, poles tucked horizontally straight back!
    let lShX = -0.54 - tuck * 0.68;
    let lShZ = 0.44 - tuck * 0.32 + breathe;
    let lElbX = -0.88 - tuck * 0.85;
    let lPoleX = 1.25 + tuck * 1.15;

    let rShX = -0.54 - tuck * 0.68;
    let rShZ = -0.44 + tuck * 0.32 - breathe;
    let rElbX = -0.88 - tuck * 0.85;
    let rPoleX = 1.25 + tuck * 1.15;

    // Subtle downhill-hand drop & uphill-hand balance during deep carving
    lShZ += s.edgeAngle * 0.18;
    rShZ += s.edgeAngle * 0.18;

    // Rhythmic Pole Plant flick on turn initiation!
    if (s.polePlantTimer > 0 && s.grounded) {
      const p = Math.sin((s.polePlantTimer / 0.34) * Math.PI);
      if (s.polePlantSide < 0) {
        lShX -= p * 0.45;
        lElbX += p * 0.32;
        lPoleX -= p * 0.72;
      } else if (s.polePlantSide > 0) {
        rShX -= p * 0.45;
        rElbX += p * 0.32;
        rPoleX -= p * 0.72;
      }
    }

    // Rail balance: arms spread wide dynamically countering grindBalance!
    if (s.grinding) {
      lShX = -0.22;
      rShX = -0.22;
      lShZ = 1.05 + s.grindBalance * 0.45;
      rShZ = -1.05 + s.grindBalance * 0.45;
      lElbX = -0.32;
      rElbX = -0.32;
      lPoleX = 0.7;
      rPoleX = 0.7;
    }

    // Mid-air Grabs! Hand physically reaches to ski while poles sweep cleanly back/sideways (NEVER hanging straight down!)
    if (!s.grounded && !s.grinding) {
      if (s.grab === 'mute' || s.grab === 'nose') {
        lShX = -1.05;
        lShZ = -0.18;
        lElbX = -0.38;
        lPoleX = 2.35; // Swept cleanly backward along forearm/body!
        rShX = -0.45;
        rShZ = -0.95;
        rElbX = -0.42;
        rPoleX = 1.75;
      } else if (s.grab === 'indy' || s.grab === 'tail') {
        rShX = -1.05;
        rShZ = 0.18;
        rElbX = -0.38;
        rPoleX = 2.35;
        lShX = -0.45;
        lShZ = 0.95;
        lElbX = -0.42;
        lPoleX = 1.75;
      } else if (s.grab === 'japan') {
        lShX = -1.15;
        lShZ = 0.25;
        lPoleX = 2.4;
        rShX = -0.85;
        rShZ = -1.05;
        rPoleX = 1.85;
      } else {
        lShZ = 0.82;
        rShZ = -0.82;
        lShX = -0.58;
        rShX = -0.58;
        lPoleX = 1.65;
        rPoleX = 1.65;
      }
    }

    this.leftShoulder.rotation.set(lShX, 0, lShZ);
    this.leftElbow.rotation.set(lElbX, 0, 0);
    this.leftPole.rotation.set(lPoleX, 0, 0.16);

    this.rightShoulder.rotation.set(rShX, 0, rShZ);
    this.rightElbow.rotation.set(rElbX, 0, 0);
    this.rightPole.rotation.set(rPoleX, 0, -0.16);
  }

  private applyLiftSeatedPose(time: number): void {
    // Sitting relaxed on chairlift bench with skis dangling beneath!
    this.pelvis.position.set(0, 0.08, 0);
    this.pelvis.rotation.set(0, 0, 0);
    this.pelvisBody.rotation.set(-0.08, 0, 0);
    this.spine.rotation.set(0.05, 0, 0);
    this.chest.rotation.set(0.04, Math.sin(time * 0.45) * 0.12, 0);
    this.headGroup.rotation.set(-0.05, Math.sin(time * 0.55) * 0.25, 0);

    // Legs bent ~90 deg hanging down
    this.leftHip.rotation.set(-1.42, 0, 0.04);
    this.leftKnee.rotation.set(1.48, 0, 0);
    this.leftAnkle.rotation.set(-0.22, 0, 0);

    this.rightHip.rotation.set(-1.42, 0, -0.04);
    this.rightKnee.rotation.set(1.48, 0, 0);
    this.rightAnkle.rotation.set(-0.22, 0, 0);

    // Skis dangling parallel beneath dangling boots!
    const sway = Math.sin(time * 1.4) * 0.04;
    this.leftSkiGroup.position.set(0.16, -0.46, 0.42);
    this.rightSkiGroup.position.set(-0.16, -0.46, 0.42);
    this.leftSkiGroup.rotation.set(-0.18 + sway, 0, 0);
    this.rightSkiGroup.rotation.set(-0.18 - sway, 0, 0);

    // Arms resting casually on lap / safety bar
    this.leftShoulder.rotation.set(-0.55, 0, 0.14);
    this.leftElbow.rotation.set(-1.05, 0, 0);
    this.leftPole.rotation.set(1.55, 0, 0.4);

    this.rightShoulder.rotation.set(-0.55, 0, -0.14);
    this.rightElbow.rotation.set(-1.05, 0, 0);
    this.rightPole.rotation.set(1.55, 0, -0.4);
  }
}
