import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EARTH_RADIUS, latLngToVector3 } from './geo.js';

/**
 * Orchestrates three seamless 3D camera modes:
 * - 'auto'  : Cinematic orbital director framing launches, ballistic arcs, and detonations
 * - 'free'  : Full damped 360-degree user OrbitControls (instant handoff on drag/zoom)
 * - 'chase' : Dynamic low-orbit tracking behind the active warhead as it dives onto target
 */
export class CameraDirector {
  constructor(camera, domElement, onModeChange = null) {
    this.camera = camera;
    this.domElement = domElement;
    this.onModeChange = onModeChange;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.34;
    this.controls.maxDistance = 4.9;
    this.controls.rotateSpeed = 0.56;
    this.controls.zoomSpeed = 0.78;

    this.mode = 'auto'; // 'auto' | 'free' | 'chase'
    this.isUserInteracting = false;

    // Smooth camera flight goal (for Auto-Cinema framing & regional presets)
    this.goalActive = false;
    this.goalPos = new THREE.Vector3();
    this.goalTarget = new THREE.Vector3(0, 0, 0);
    this.goalLerpRate = 2.6;

    // Post-impact linger state when chasing a missile that just detonated
    this.chaseLingerTimer = 0;
    this.chaseImpactNormal = null;

    // Pull camera back slightly on vertical mobile portrait viewports so the full 3D Earth fits cleanly
    const portraitBoost = this._getPortraitDistanceFactor();
    const initPos = latLngToVector3(31, 118, 3.05 * portraitBoost);
    this.camera.position.copy(initPos);
    this.controls.target.set(0, 0, 0);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.isUserInteracting = true;
      this.goalActive = false;
      if (this.mode !== 'free') {
        this.setMode('free', { silent: false });
      }
    });

    this.controls.addEventListener('end', () => {
      this.isUserInteracting = false;
    });
  }

  _getPortraitDistanceFactor() {
    const aspect = this.camera.aspect || 1;
    if (aspect < 0.75) {
      return THREE.MathUtils.clamp(0.92 / Math.max(aspect, 0.42), 1.25, 1.65);
    }
    return 1.0;
  }

  setMode(mode, options = {}) {
    if (this.mode === mode && !options.force) return;
    this.mode = mode;

    if (mode !== 'chase') {
      // Smoothly restore orbit pivot back to globe center
      this.goalTarget.set(0, 0, 0);
      this.chaseLingerTimer = 0;
      this.chaseImpactNormal = null;
    }

    if (!options.silent && this.onModeChange) {
      this.onModeChange(mode);
    }
  }

  /**
   * Smoothly glides camera to inspect a given lat/lng region.
   */
  flyToLatLng(lat, lng, distance = 2.45, keepCurrentMode = false) {
    if (!keepCurrentMode && this.mode === 'chase') {
      this.setMode('auto');
    }
    const d = Math.min(4.75, distance * this._getPortraitDistanceFactor());
    latLngToVector3(lat, lng, d, this.goalPos);
    this.goalTarget.set(0, 0, 0);
    this.goalLerpRate = 3.2;
    this.goalActive = true;
  }

  /**
   * Computes a cinematic 3D orbital vantage framing both origin and primary target
   * from an oblique horizon angle so the ballistic arc silhouette stands out dramatically.
   */
  frameAttack(attack, options = {}) {
    if (!attack || !attack.targets?.length) return;
    if (this.mode === 'free' && !options.force) return;

    const originVec = latLngToVector3(attack.origin.lat, attack.origin.lng, 1);
    const targetVec = latLngToVector3(attack.targets[0].lat, attack.targets[0].lng, 1);

    // Weighted midpoint slightly biased toward target impact site
    const mid = originVec.clone().multiplyScalar(0.38).addScaledVector(targetVec, 0.62);
    if (mid.lengthSq() < 1e-4) {
      mid.copy(targetVec);
    }
    mid.normalize();

    // Tilt camera slightly south/sideways off the arc plane to give dramatic 3D arc parallax
    const side = new THREE.Vector3().crossVectors(originVec, targetVec);
    if (side.lengthSq() < 1e-4) {
      side.set(0, 1, 0).cross(mid);
    }
    side.normalize();

    const separation = Math.acos(THREE.MathUtils.clamp(originVec.dot(targetVec), -1, 1));
    const baseDist = THREE.MathUtils.clamp(1.88 + separation * 0.62, 1.92, 3.15);
    const desiredDist = Math.min(4.65, baseDist * this._getPortraitDistanceFactor());

    const vantageDir = mid
      .clone()
      .addScaledVector(side, 0.24)
      .add(new THREE.Vector3(0, -0.1, 0))
      .normalize();

    this.goalPos.copy(vantageDir.multiplyScalar(desiredDist));
    this.goalTarget.set(0, 0, 0);
    this.goalLerpRate = options.fast ? 3.8 : 2.1;
    this.goalActive = true;
  }

  update(dt, vfxManager) {
    const smoothFactor = 1 - Math.exp(-this.goalLerpRate * dt);

    if (this.mode === 'chase' && !this.isUserInteracting) {
      const missile = vfxManager ? vfxManager.getChaseTarget() : null;

      if (missile && !missile.detonated) {
        this.chaseLingerTimer = 1.65;
        this.chaseImpactNormal = missile.arc.endNormal.clone();

        const pos = missile.worldPos;
        const radialUp = pos.clone().normalize();
        const tangent = missile.worldTangent.clone().normalize();
        const right = new THREE.Vector3().crossVectors(tangent, radialUp).normalize();

        // Dramatic over-the-shoulder orbital chase position looking down the ballistic dive
        const chaseOffset = tangent
          .clone()
          .multiplyScalar(-0.34)
          .addScaledVector(radialUp, 0.24)
          .addScaledVector(right, 0.16);

        const desiredCamPos = pos.clone().add(chaseOffset);
        // Ensure camera stays safely above atmosphere
        if (desiredCamPos.length() < EARTH_RADIUS + 0.22) {
          desiredCamPos.normalize().multiplyScalar(EARTH_RADIUS + 0.22);
        }

        // Look slightly ahead along the dive toward target
        const lookAhead = pos.clone().addScaledVector(tangent, 0.16);
        const chaseSmooth = 1 - Math.exp(-5.4 * dt);
        this.camera.position.lerp(desiredCamPos, chaseSmooth);
        this.controls.target.lerp(lookAhead, chaseSmooth * 1.15);
        this.controls.update();
        return;
      } else if (this.chaseLingerTimer > 0 && this.chaseImpactNormal) {
        // Hold dramatic low-orbit view on the impact explosion briefly after detonation
        this.chaseLingerTimer -= dt;
        const impactPoint = this.chaseImpactNormal.clone().multiplyScalar(EARTH_RADIUS);
        const orbitSide = new THREE.Vector3(0, 1, 0).cross(this.chaseImpactNormal).normalize();
        const holdPos = this.chaseImpactNormal
          .clone()
          .multiplyScalar(1.62)
          .addScaledVector(orbitSide, 0.28);

        const holdSmooth = 1 - Math.exp(-2.8 * dt);
        this.camera.position.lerp(holdPos, holdSmooth);
        this.controls.target.lerp(impactPoint.multiplyScalar(0.55), holdSmooth);
        this.controls.update();
        return;
      } else {
        // Gracefully pull target back to center when no missile is flying
        const resetSmooth = 1 - Math.exp(-2.5 * dt);
        this.controls.target.lerp(new THREE.Vector3(0, 0, 0), resetSmooth);
      }
    }

    if (this.goalActive && !this.isUserInteracting) {
      // Spherical interpolation of direction + linear interpolation of radius
      // prevents camera from ever clipping through the Earth during long cross-globe flights!
      const curLen = this.camera.position.length();
      const goalLen = this.goalPos.length();
      const curDir = this.camera.position.clone().normalize();
      const goalDir = this.goalPos.clone().normalize();

      const dot = THREE.MathUtils.clamp(curDir.dot(goalDir), -1, 1);
      const angle = Math.acos(dot);

      if (angle > 0.002) {
        let axis = new THREE.Vector3().crossVectors(curDir, goalDir);
        if (axis.lengthSq() < 1e-8) {
          axis.set(0, 1, 0);
        } else {
          axis.normalize();
        }
        const stepAngle = angle * smoothFactor;
        curDir.applyAxisAngle(axis, stepAngle);
      } else {
        curDir.copy(goalDir);
      }

      const nextLen = THREE.MathUtils.lerp(curLen, goalLen, smoothFactor);
      this.camera.position.copy(curDir.multiplyScalar(nextLen));
      this.controls.target.lerp(this.goalTarget, smoothFactor);

      if (angle < 0.008 && Math.abs(curLen - goalLen) < 0.015) {
        this.goalActive = false;
      }
    } else if (this.mode === 'auto' && !this.isUserInteracting) {
      // Ultra-subtle breathing orbital drift when no active camera transition is running
      const driftAngle = dt * 0.032;
      this.camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), driftAngle);
      this.controls.target.lerp(new THREE.Vector3(0, 0, 0), 1 - Math.exp(-3.0 * dt));
    } else if (this.mode === 'free' && !this.isUserInteracting) {
      // Gently return pivot to globe center if coming out of missile chase
      if (this.controls.target.lengthSq() > 0.0001) {
        this.controls.target.lerp(new THREE.Vector3(0, 0, 0), 1 - Math.exp(-3.5 * dt));
      }
    }

    this.controls.update();
  }
}
