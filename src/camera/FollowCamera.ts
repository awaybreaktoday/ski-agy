import * as THREE from 'three';
import type { CameraMode, InputState, SkierSnapshot } from '../types';
import { MountainData } from '../world/MountainData';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * "Friend Skiing Behind You Filming" Gimbal Follow-Cam!
 *
 * Key visual hallmarks that make gameplay look like real ski follow-cam footage:
 * 1. Low-angle skier eye/chest height (~1.55m above snow), NOT a high arcade drone angle!
 * 2. Filmer carves slightly on the OUTSIDE of your turn so you see your friend's 3/4 silhouette,
 *    carving edge angle, ski flex, and sunlit powder spray ripping across the frame!
 * 3. Smooth inertial chase-line following velocity direction rather than snapping rigidly to ski yaw.
 * 4. Subtle gimbal-stabilized horizon banking (~3-5 deg) + organic snow-chatter micro-vibration.
 * 5. Dynamic action-cam FOV (64 deg cruising -> 74 deg fast tuck).
 * 6. Also supports Close Action Cam, First-Person Helmet POV, and Scenic Orbit Cam (for chairlifts).
 */
export class FollowCamera {
  public mode: CameraMode = 'follow';
  public readonly position = new THREE.Vector3();
  public readonly lookAtTarget = new THREE.Vector3();

  private smoothHeading = 0;
  private smoothOutsideOffset = 0;
  private smoothRoll = 0;
  private smoothFov = 66;
  private orbitYaw = 0.45;
  private orbitPitch = 0.24;
  private shakeTime = 0;
  private landingDip = 0;
  private initialized = false;

  private tmpDesiredPos = new THREE.Vector3();
  private tmpDesiredLook = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera, private mountain: MountainData) {}

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['follow', 'close', 'pov', 'orbit'];
    const idx = (order.indexOf(this.mode) + 1) % order.length;
    this.mode = order[idx];
    return this.mode;
  }

  public triggerLandingDip(intensity: number): void {
    this.landingDip = Math.min(0.45, intensity * 0.28);
  }

  public snapTo(s: SkierSnapshot): void {
    this.smoothHeading = s.heading;
    this.smoothOutsideOffset = 0;
    this.smoothRoll = 0;
    this.initialized = false;
    this.update(0.016, s, {
      steer: 0,
      tuck: 0,
      brake: 0,
      pitch: 0,
      jumpHeld: false,
      jumpJustPressed: false,
      jumpJustReleased: false,
      grab: 'none',
      interactPressed: false,
      resetPressed: false,
      cameraOrbitX: 0,
      cameraOrbitY: 0,
      gamepadConnected: false,
      gamepadName: '',
    });
  }

  public update(
    dt: number,
    s: SkierSnapshot,
    input: InputState,
    treeColliders?: Array<{ x: number; z: number; radius: number; kind: string }>
  ): void {
    const hdt = Math.min(dt, 0.05);
    this.shakeTime += hdt;
    this.landingDip *= Math.exp(-7.5 * hdt);

    // Allow manual orbit adjustment in orbit mode or while riding a chairlift
    if (Math.abs(input.cameraOrbitX) > 0.0001 || Math.abs(input.cameraOrbitY) > 0.0001) {
      this.orbitYaw -= input.cameraOrbitX * 1.4;
      this.orbitPitch = clamp(this.orbitPitch + input.cameraOrbitY * 1.1, -0.18, 0.85);
    }

    // Track velocity direction smoothly (so camera doesn't whip wildly during 360 spins or hockey stops!)
    const targetTrackAngle =
      s.speed > 2.2 && !s.onLiftId ? s.velHeading : s.heading;
    let diff = targetTrackAngle - this.smoothHeading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const headingFollowRate = s.grounded ? 3.2 : 1.4;
    this.smoothHeading += diff * Math.min(1, headingFollowRate * hdt);

    const fwdX = Math.sin(this.smoothHeading);
    const fwdZ = Math.cos(this.smoothHeading);
    const leftX = Math.cos(this.smoothHeading);
    const leftZ = -Math.sin(this.smoothHeading);

    // Determine effective camera mode (chairlifts look amazing in scenic follow/orbit!)
    const activeMode: CameraMode = s.onLiftId ? 'orbit' : this.mode;

    if (activeMode === 'pov') {
      // First-person helmet goggle cam!
      const headH = 1.56 - s.kneeCompression * 0.34;
      this.tmpDesiredPos.set(
        s.x + Math.sin(s.heading) * 0.14,
        s.y + headH,
        s.z + Math.cos(s.heading) * 0.14
      );
      this.tmpDesiredLook.set(
        s.x + Math.sin(s.heading) * 18,
        s.y + headH - 3.2,
        s.z + Math.cos(s.heading) * 18
      );
      this.position.copy(this.tmpDesiredPos);
      this.lookAtTarget.lerp(this.tmpDesiredLook, Math.min(1, 14 * hdt));
      this.camera.position.copy(this.position);
      this.camera.lookAt(this.lookAtTarget);
      this.camera.rotateZ(-s.edgeAngle * 0.18);
      const targetFov = 78 + clamp(s.speed / 35, 0, 1) * 10;
      this.smoothFov += (targetFov - this.smoothFov) * Math.min(1, 5 * hdt);
      this.camera.fov = this.smoothFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (activeMode === 'orbit') {
      // Scenic chairlift or free orbit camera (slightly below chair looking out over peaks & lift line!)
      const dist = s.onLiftId ? 6.8 : 8.5;
      const yaw = s.heading + Math.PI + this.orbitYaw;
      const liftPitch = s.onLiftId ? Math.min(0.06, this.orbitPitch - 0.18) : this.orbitPitch;
      const camX = s.x + Math.sin(yaw) * Math.cos(liftPitch) * dist;
      const camZ = s.z + Math.cos(yaw) * Math.cos(liftPitch) * dist;
      const camY = Math.max(
        this.mountain.getHeight(camX, camZ) + 1.4,
        s.y + 0.65 + Math.sin(liftPitch) * dist
      );
      this.tmpDesiredPos.set(camX, camY, camZ);
      this.tmpDesiredLook.set(
        s.x + Math.sin(s.heading) * (s.onLiftId ? 14 : 0),
        s.y + (s.onLiftId ? 1.8 : 0.9),
        s.z + Math.cos(s.heading) * (s.onLiftId ? 14 : 0)
      );

      const lerpRate = this.initialized ? Math.min(1, 5.5 * hdt) : 1;
      this.position.lerp(this.tmpDesiredPos, lerpRate);
      this.lookAtTarget.lerp(this.tmpDesiredLook, lerpRate);
      this.initialized = true;

      this.camera.position.copy(this.position);
      this.camera.lookAt(this.lookAtTarget);
      const targetFov = s.onLiftId ? 62 : 66;
      this.smoothFov += (targetFov - this.smoothFov) * Math.min(1, 4 * hdt);
      this.camera.fov = this.smoothFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    // --- FOLLOW-CAM ("Friend Skiing Behind You") & CLOSE ACTION CAM ---
    const isClose = activeMode === 'close';
    const speedFactor = clamp(s.speed / 30, 0, 1.2);

    // Classic real GoPro follow-cam spacing: ~4.3-5.3m behind friend so posture, angulation & spray fill frame!
    const followDist = isClose
      ? 3.5 + speedFactor * 0.65 + (s.grounded ? 0 : 0.8)
      : 4.35 + speedFactor * 0.95 + (s.grounded ? 0 : 1.15);

    // Filmer skis slightly to the OUTSIDE of the friend's carve so you see the full 3/4 carving silhouette & spray!
    const targetOutside = clamp(s.edgeAngle * (isClose ? 1.25 : 1.75), -1.85, 1.85);
    this.smoothOutsideOffset += (targetOutside - this.smoothOutsideOffset) * Math.min(1, 3.8 * hdt);

    const camX = s.x - fwdX * followDist + leftX * this.smoothOutsideOffset;
    const camZ = s.z - fwdZ * followDist + leftZ * this.smoothOutsideOffset;

    // Terrain-hugging filmer chest/gimbal height (~1.34m above snow)
    const camGroundH = this.mountain.getHeight(camX, camZ);
    const filmerEyeAboveSnow = isClose ? 1.22 : 1.34;
    // Blend between filmer's snow height and friend's height so big jumps frame friend silhouetted against sky/peaks!
    const airBlend = s.grounded ? 0 : clamp(s.airTime * 1.1, 0, 0.55);
    const desiredY =
      Math.max(camGroundH + filmerEyeAboveSnow, s.y + 1.05) * (1 - airBlend) +
      (camGroundH + 1.55) * airBlend -
      this.landingDip;

    // Subtle organic handheld gimbal breathing + snow-surface vibration (only noticeable as lifelike motion)
    const microSpeed = clamp(s.speed / 24, 0, 1);
    const bobY =
      Math.sin(this.shakeTime * 7.8) * 0.022 * microSpeed +
      Math.sin(this.shakeTime * 19.3) * 0.009 * microSpeed;
    const bobX = Math.cos(this.shakeTime * 6.2) * 0.028 * microSpeed;

    this.tmpDesiredPos.set(camX + leftX * bobX, desiredY + bobY, camZ + leftZ * bobX);

    // Look slightly ahead of friend down the slope so horizon & upcoming terrain fill upper 60% of frame!
    const lookAhead = isClose ? 3.8 : 6.2 + speedFactor * 3.5;
    const lookX = s.x + fwdX * lookAhead;
    const lookZ = s.z + fwdZ * lookAhead;
    const lookGround = this.mountain.getHeight(lookX, lookZ);
    const lookY = s.grounded
      ? s.y * 0.65 + lookGround * 0.35 + 1.15
      : s.y + 0.85;
    this.tmpDesiredLook.set(lookX, lookY, lookZ);

    const posRate = this.initialized ? Math.min(1, (isClose ? 9.5 : 7.2) * hdt) : 1;
    const lookRate = this.initialized ? Math.min(1, 10.5 * hdt) : 1;
    this.position.lerp(this.tmpDesiredPos, posRate);
    this.lookAtTarget.lerp(this.tmpDesiredLook, lookRate);
    this.initialized = true;

    // Camera-to-tree canopy obstruction avoidance (keeps glade footage clean without boughs blocking the lens!)
    if (treeColliders) {
      for (let i = 0; i < treeColliders.length; i++) {
        const c = treeColliders[i];
        if (c.kind !== 'tree') continue;
        const canopyR = c.radius * 4.2 + 2.4;
        const dx = this.position.x - c.x;
        const dz = this.position.z - c.z;
        if (Math.abs(dx) < canopyR && Math.abs(dz) < canopyR) {
          const dSq = dx * dx + dz * dz;
          if (dSq < canopyR * canopyR && dSq > 0.001) {
            const d = Math.sqrt(dSq);
            const push = canopyR - d;
            this.position.x += (dx / d) * push;
            this.position.z += (dz / d) * push;
          }
        }
        // Check line-of-sight segment between camera and skier
        const segX = s.x - this.position.x;
        const segZ = s.z - this.position.z;
        const segLenSq = segX * segX + segZ * segZ;
        if (segLenSq > 0.5) {
          const t = clamp(((c.x - this.position.x) * segX + (c.z - this.position.z) * segZ) / segLenSq, 0.1, 0.85);
          const px = this.position.x + segX * t;
          const pz = this.position.z + segZ * t;
          const odx = px - c.x;
          const odz = pz - c.z;
          const blockR = c.radius * 3.2 + 1.6;
          const odSq = odx * odx + odz * odz;
          if (odSq < blockR * blockR && odSq > 0.001) {
            const od = Math.sqrt(odSq);
            this.position.x += (odx / od) * (blockR - od) * 1.25;
            this.position.z += (odz / od) * (blockR - od) * 1.25;
          }
        }
      }
    }

    // Final safety floor clamp so camera never enters terrain on convex crests
    const finalGround = this.mountain.getHeight(this.position.x, this.position.z);
    if (this.position.y < finalGround + 0.95) {
      this.position.y = finalGround + 0.95;
    }

    this.camera.position.copy(this.position);
    this.camera.lookAt(this.lookAtTarget);

    // Subtle filmer carving horizon bank (GoPro HyperSmooth feel: ~2.5-5 degrees banking into turn!)
    const targetRoll = -s.edgeAngle * 0.068 * clamp(s.speed / 16, 0.15, 1.0);
    this.smoothRoll += (targetRoll - this.smoothRoll) * Math.min(1, 4.5 * hdt);
    this.camera.rotateZ(this.smoothRoll);

    // Dynamic wide action-cam FOV (64-74 deg)
    const targetFov = (isClose ? 70 : 65) + speedFactor * 8.5 + s.tuckAmount * 3.5;
    this.smoothFov += (targetFov - this.smoothFov) * Math.min(1, 4.2 * hdt);
    this.camera.fov = this.smoothFov;
    this.camera.updateProjectionMatrix();
  }
}
