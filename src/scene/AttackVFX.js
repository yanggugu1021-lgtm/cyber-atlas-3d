import * as THREE from 'three';
import { CATEGORIES } from '../data/cyberAttacks.js';
import { EARTH_RADIUS, createBallisticArc, latLngToVector3, surfaceOrientation } from './geo.js';

/**
 * Generates a soft radial glow texture for sprites, thruster plumes, and spark particles.
 */
function createGlowSpriteTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.22, 'rgba(255, 245, 225, 0.85)');
  g.addColorStop(0.55, 'rgba(255, 190, 130, 0.28)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Shared sculpted aerospace ballistic missile geometry (aligned along +Z nose forward).
 */
function createSharedMissileGeometries() {
  // LatheGeometry revolves around Y axis -> rotateX(+PI/2) maps +Y to +Z (nose forward)
  const profile = [
    new THREE.Vector2(0.0, 1.35),   // sharp ogive tip
    new THREE.Vector2(0.11, 1.02),
    new THREE.Vector2(0.17, 0.65),
    new THREE.Vector2(0.19, 0.25),
    new THREE.Vector2(0.19, -0.78), // main fuselage
    new THREE.Vector2(0.23, -0.92), // engine skirt
    new THREE.Vector2(0.13, -1.05), // nozzle inner
    new THREE.Vector2(0.0, -1.05),
  ];
  const bodyGeo = new THREE.LatheGeometry(profile, 14);
  bodyGeo.rotateX(Math.PI / 2);

  // Glowing collar ring near warhead
  const collarGeo = new THREE.CylinderGeometry(0.198, 0.198, 0.22, 14, 1, true);
  collarGeo.rotateX(Math.PI / 2);
  collarGeo.translate(0, 0, 0.36);

  // Swept delta fin geometry
  const finShape = new THREE.Shape();
  finShape.moveTo(0.16, -0.32);
  finShape.lineTo(0.52, -0.88);
  finShape.lineTo(0.46, -1.02);
  finShape.lineTo(0.17, -0.94);
  finShape.closePath();

  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.032,
    bevelEnabled: false,
  });
  finGeo.translate(0, 0, -0.016);
  // Rotate so shape's Y maps to Z (fuselage axis) and X stays radial
  finGeo.rotateX(Math.PI / 2);

  // Volumetric exhaust flame cone behind nozzle (-Z)
  const plumeGeo = new THREE.ConeGeometry(0.16, 1.25, 10, 1, true);
  plumeGeo.rotateX(-Math.PI / 2); // tip at -Z
  plumeGeo.translate(0, 0, -1.62);

  // Sleek stealth dart variant (slimmer, needle nose)
  const dartProfile = [
    new THREE.Vector2(0.0, 1.55),
    new THREE.Vector2(0.08, 0.9),
    new THREE.Vector2(0.13, 0.1),
    new THREE.Vector2(0.14, -0.85),
    new THREE.Vector2(0.08, -1.02),
    new THREE.Vector2(0.0, -1.02),
  ];
  const dartGeo = new THREE.LatheGeometry(dartProfile, 12);
  dartGeo.rotateX(Math.PI / 2);

  return { bodyGeo, collarGeo, finGeo, plumeGeo, dartGeo };
}

/**
 * Custom GLSL shader for silky tapered ballistic arc ribbons with incandescent leading edge.
 */
function createTrajectoryMaterial(colorHex, accentHex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHead: { value: 0.0 },
      uTail: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uHotColor: { value: new THREE.Color(accentHex) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uHead;
      uniform float uTail;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uHotColor;
      varying vec2 vUv;

      void main() {
        float t = vUv.x;
        // Faint leading guide trajectory ahead of warhead while airborne
        float guide = smoothstep(uHead, uHead + 0.02, t) * (1.0 - smoothstep(0.95, 1.0, t)) * 0.075 * step(uHead, 0.995);

        // Luminous main wake between uTail and uHead
        float inWake = smoothstep(uTail, uTail + 0.04, t) * (1.0 - smoothstep(uHead - 0.008, uHead + 0.004, t));
        float span = max(uHead - uTail, 0.001);
        float localPos = clamp((t - uTail) / span, 0.0, 1.0);
        float wakeProfile = pow(localPos, 1.65);

        // Hot incandescent core right behind the missile nozzle
        float tipHot = pow(localPos, 9.0) * step(uHead, 0.998);
        vec3 col = mix(uColor, uHotColor, wakeProfile * 0.55);
        col = mix(col, vec3(1.0, 0.98, 0.94), tipHot * 0.85);

        float alpha = (inWake * (0.14 + wakeProfile * 0.86) + guide) * uOpacity;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col * (1.0 + tipHot * 0.9), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Custom GLSL shader for surface-hugging concentric shockwave rings.
 */
function createShockwaveMaterial(colorHex, accentHex, style) {
  const isHex = style === 'mirv';
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uAccent: { value: new THREE.Color(accentHex) },
      uHexMode: { value: isHex ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      uniform float uHexMode;
      varying vec2 vUv;

      float hexDist(vec2 p) {
        p = abs(p);
        return max(dot(p, normalize(vec2(1.0, 1.73205))), p.x);
      }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float rCircle = length(p);
        float rHex = hexDist(p) * 1.12;
        float dist = mix(rCircle, rHex, uHexMode * 0.55);

        if (dist > 1.0) discard;

        // Sharp expanding wavefront ring
        float radius = mix(0.05, 0.96, 1.0 - pow(1.0 - uProgress, 2.2));
        float thickness = mix(0.11, 0.035, uProgress);
        float ring = exp(-pow((dist - radius) / thickness, 2.0));

        // Inner subtle harmonic wave
        float innerR = radius * 0.62;
        float innerRing = exp(-pow((dist - innerR) / (thickness * 0.8), 2.0)) * 0.45;

        // Soft center afterglow early in blast
        float core = exp(-dist * dist * 14.0) * (1.0 - smoothstep(0.0, 0.45, uProgress));

        float fade = pow(1.0 - uProgress, 1.45);
        vec3 col = mix(uColor, uAccent, ring * 0.45 + core * 0.8);
        col = mix(col, vec3(1.0, 0.98, 0.95), core * 0.7);

        float alpha = (ring + innerRing + core * 0.65) * fade;
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(col * 1.08, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Custom GLSL volumetric plasma/EMP detonation dome.
 */
function createBlastDomeMaterial(colorHex, accentHex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uAccent: { value: new THREE.Color(accentHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        float ndv = abs(dot(vNormal, vViewDir));
        float rim = pow(1.0 - ndv, 2.4);
        float coreFlash = pow(ndv, 2.6) * (1.0 - smoothstep(0.0, 0.28, uProgress));
        float fade = pow(1.0 - uProgress, 1.85);

        vec3 col = mix(uColor, uAccent, rim * 0.5 + coreFlash * 0.55);
        col = mix(col, vec3(1.0, 0.97, 0.90), coreFlash * 0.65);

        float alpha = (rim * 0.72 + coreFlash * 0.62 + 0.08) * fade;
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(col * 1.05, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

/**
 * Manages all 3D missiles, trajectories, cascading supply-chain hops, detonations,
 * exhaust particles, and clickable persistent historical incident beacons.
 */
export class AttackVFXManager {
  constructor(scene, onImpactCallback = null, options = {}) {
    this.scene = scene;
    this.onImpactCallback = onImpactCallback;
    this.isMobile = Boolean(options.isMobile);

    this.root = new THREE.Group();
    this.root.name = 'AttackVFXRoot';
    this.scene.add(this.root);

    this.missileGroup = new THREE.Group();
    this.detonationGroup = new THREE.Group();
    this.beaconGroup = new THREE.Group();
    this.root.add(this.missileGroup, this.detonationGroup, this.beaconGroup);

    this.glowTex = createGlowSpriteTexture();
    this.geoms = createSharedMissileGeometries();

    // Shared detonation geometries
    this.planeGeo = new THREE.PlaneGeometry(1, 1);
    this.domeGeo = new THREE.SphereGeometry(
      1,
      this.isMobile ? 16 : 24,
      this.isMobile ? 12 : 18,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.55
    );
    this.domeGeo.rotateX(Math.PI / 2);

    // Delicate Swiss-instrument persistent micro-beacon geometries
    this.beaconPinGeo = new THREE.SphereGeometry(0.0052, 8, 8);
    this.beaconRingGeo = new THREE.RingGeometry(0.0086, 0.0102, 20);
    this.beaconHitGeo = new THREE.SphereGeometry(0.028, 8, 8);

    // Cache shared missile materials by style/category so zero new GPU materials compile per launch
    this.missileMaterialCache = new Map();

    this.activeMissiles = [];
    this.activeDetonations = [];
    this.activeCallouts = [];
    this.beacons = new Map();
    this.hitMeshes = [];

    this.maxActiveMissiles = this.isMobile ? 10 : 26;
    this.maxParticles = this.isMobile ? 550 : 2000;
    this._initParticlePool();

    this.focusedMissile = null;
    this.time = 0;
  }

  _initParticlePool() {
    const N = this.maxParticles;
    this.pPos = new Float32Array(N * 3);
    this.pVel = new Float32Array(N * 3);
    this.pCol = new Float32Array(N * 3);
    this.pLife = new Float32Array(N);
    this.pMaxLife = new Float32Array(N);
    this.pSize = new Float32Array(N);
    this.pGravity = new Float32Array(N);
    this.pCursor = 0;

    for (let i = 0; i < N; i++) {
      this.pLife[i] = 0;
      this.pMaxLife[i] = 1;
      this.pPos[i * 3] = 9999;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.pCol, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.pSize, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1));
    this.pAlphaAttr = geo.getAttribute('aAlpha');

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uPixelRatio;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uPixelRatio * (4.6 / max(-mv.z, 0.35)), 1.2, 10.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.005) discard;
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c);
          if (d > 0.5) discard;
          float core = pow(clamp(1.0 - d * 2.0, 0.0, 1.0), 2.1);
          gl_FragColor = vec4(vColor * 1.15, core * vAlpha * 0.92);
        }
      `,
    });

    this.particleGeo = geo;
    this.particlePoints = new THREE.Points(geo, mat);
    this.particlePoints.frustumCulled = false;
    this.root.add(this.particlePoints);
  }

  _spawnParticle(pos, vel, color, life, size, gravity = 0) {
    const idx = this.pCursor;
    this.pCursor = (this.pCursor + 1) % this.maxParticles;

    const i3 = idx * 3;
    this.pPos[i3] = pos.x;
    this.pPos[i3 + 1] = pos.y;
    this.pPos[i3 + 2] = pos.z;

    this.pVel[i3] = vel.x;
    this.pVel[i3 + 1] = vel.y;
    this.pVel[i3 + 2] = vel.z;

    this.pCol[i3] = color.r;
    this.pCol[i3 + 1] = color.g;
    this.pCol[i3 + 2] = color.b;

    this.pLife[idx] = life;
    this.pMaxLife[idx] = life;
    this.pSize[idx] = size;
    this.pGravity[idx] = gravity;
  }

  _getSharedMissileMaterials(colorHex, accentHex, isStealth) {
    const key = `${colorHex}-${accentHex}-${isStealth ? 1 : 0}`;
    if (this.missileMaterialCache.has(key)) {
      return this.missileMaterialCache.get(key);
    }

    const hullMat = new THREE.MeshStandardMaterial({
      color: isStealth ? 0x94a3b8 : 0xdbe6f2,
      metalness: 0.78,
      roughness: 0.24,
      emissive: new THREE.Color(colorHex),
      emissiveIntensity: this.isMobile ? 0.42 : 0.28,
    });
    const collarMat = new THREE.MeshBasicMaterial({ color: accentHex });
    const finMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.72,
      roughness: 0.32,
      emissive: new THREE.Color(colorHex),
      emissiveIntensity: this.isMobile ? 0.34 : 0.22,
    });
    const plumeMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glowMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: colorHex,
      transparent: true,
      opacity: this.isMobile ? 0.85 : 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const bundle = { hullMat, collarMat, finMat, plumeMat, glowMat };
    this.missileMaterialCache.set(key, bundle);
    return bundle;
  }

  _buildMissileMesh(colorHex, accentHex, style) {
    const group = new THREE.Group();
    const isStealth = style === 'stealth' || style === 'barrage';
    const mats = this._getSharedMissileMaterials(colorHex, accentHex, isStealth);

    const body = new THREE.Mesh(isStealth ? this.geoms.dartGeo : this.geoms.bodyGeo, mats.hullMat);
    group.add(body);

    const collar = new THREE.Mesh(this.geoms.collarGeo, mats.collarMat);
    if (isStealth) collar.scale.set(0.72, 0.72, 0.8);
    group.add(collar);

    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(this.geoms.finGeo, mats.finMat);
      fin.rotation.z = (i * Math.PI) / 2;
      if (isStealth) fin.scale.set(0.7, 0.7, 0.85);
      group.add(fin);
    }

    const plume = new THREE.Mesh(this.geoms.plumeGeo, mats.plumeMat);
    group.add(plume);

    const glowSprite = new THREE.Sprite(mats.glowMat);
    glowSprite.position.set(0, 0, -1.25);
    glowSprite.scale.set(this.isMobile ? 1.25 : 0.95, this.isMobile ? 1.25 : 0.95, 1.0);
    group.add(glowSprite);

    return {
      group,
      plume,
      glowSprite,
      dispose() {
        // Shared materials & geometries remain cached for zero-allocation reuse
      },
    };
  }

  /**
   * Launches the full 3D attack choreography for a given cyberattack event.
   * Returns the lead missile object (for Missile Chase Cam / Auto-Cinema tracking).
   */
  launchAttack(attack, options = {}) {
    const cat = CATEGORIES[attack.category] || CATEGORIES.cyberwar;
    const style = attack.weaponStyle || 'ballistic';
    const isReplay = Boolean(options.isReplay);
    const speedFactor = options.speedFactor ?? 1.0;

    // Register persistent beacon immediately (or ensure it exists)
    this.ensureBeacon(attack);

    // Register brief origin callout
    const originPos = latLngToVector3(attack.origin.lat, attack.origin.lng, EARTH_RADIUS + 0.015);
    this._pushCallout({
      id: `orig-${attack.id}-${Date.now()}`,
      attackId: attack.id,
      label: attack.origin.name,
      sublabel: '발신',
      worldPos: originPos,
      color: cat.color,
      ttl: 5.5,
      kind: 'origin',
    });

    // Spawn launch silo ignition pulse at origin
    this._spawnLaunchPulse(attack.origin, cat.hex, cat.secondaryHex);

    let leadMissile = null;

    if (style === 'cascade' && attack.targets.length > 1) {
      // Supply-chain attack: Phase 1 hits the compromised vendor (targets[0]),
      // which triggers Phase 2 cascading arcs fanning out to downstream victims!
      const primaryTarget = attack.targets[0];
      const downstreamTargets = attack.targets.slice(1);
      leadMissile = this._spawnSingleMissile({
        attack,
        origin: attack.origin,
        target: primaryTarget,
        colorHex: cat.hex,
        accentHex: cat.secondaryHex,
        style,
        delay: 0,
        duration: (isReplay ? 2.5 : 2.1) / speedFactor,
        isLead: true,
        onDetonate: () => {
          downstreamTargets.forEach((dt, idx) => {
            this._spawnSingleMissile({
              attack,
              origin: primaryTarget,
              target: dt,
              colorHex: cat.hex,
              accentHex: cat.secondaryHex,
              style: 'stealth',
              delay: idx * 0.14,
              duration: (isReplay ? 1.85 : 1.55) / speedFactor,
              isLead: false,
              altitudeScale: 0.72,
            });
          });
        },
      });
    } else if (style === 'barrage') {
      // DDoS / Botnet swarm: clean multi-origin converging salvos capped safely for GPU budgets
      const origins = [attack.origin, ...(attack.extraOrigins || [])];
      const maxBarrage = this.isMobile ? 4 : isReplay ? 9 : 7;
      const waves = this.isMobile ? 1 : 2;
      let spawned = 0;
      outer: for (let w = 0; w < waves; w++) {
        for (let oi = 0; oi < origins.length; oi++) {
          for (let ti = 0; ti < attack.targets.length; ti++) {
            if (spawned >= maxBarrage) break outer;
            const m = this._spawnSingleMissile({
              attack,
              origin: origins[oi],
              target: attack.targets[ti],
              colorHex: cat.hex,
              accentHex: cat.secondaryHex,
              style: 'barrage',
              delay: w * 0.34 + (oi * 0.1 + ti * 0.08),
              duration: (1.55 + (spawned % 3) * 0.15) / speedFactor,
              isLead: !leadMissile,
              altitudeScale: 0.85 + w * 0.12,
            });
            if (!leadMissile) leadMissile = m;
            spawned++;
          }
        }
      }
    } else {
      // Standard Ballistic, MIRV multi-target salvo, or Stealth precision dart
      const targets = this.isMobile ? attack.targets.slice(0, 4) : attack.targets;
      targets.forEach((target, idx) => {
        const m = this._spawnSingleMissile({
          attack,
          origin: attack.origin,
          target,
          colorHex: cat.hex,
          accentHex: cat.secondaryHex,
          style,
          delay: idx * (style === 'mirv' ? 0.16 : 0.2),
          duration: ((isReplay ? 2.65 : 2.2) + idx * 0.12) / speedFactor,
          isLead: idx === 0,
        });
        if (idx === 0) leadMissile = m;
      });
    }

    if (leadMissile) {
      this.focusedMissile = leadMissile;
    }
    return leadMissile;
  }

  _spawnSingleMissile({
    attack,
    origin,
    target,
    colorHex,
    accentHex,
    style,
    delay = 0,
    duration = 2.2,
    isLead = false,
    altitudeScale = 1.0,
    onDetonate = null,
  }) {
    // Recycle oldest missile gracefully if at GPU budget limit (prevents 16x speed memory spike)
    while (this.activeMissiles.length >= this.maxActiveMissiles) {
      const oldest = this.activeMissiles.shift();
      if (oldest) {
        if (this.focusedMissile === oldest) this.focusedMissile = null;
        this._disposeMissile(oldest);
      }
    }

    const arcSegs = this.isMobile ? 42 : 68;
    const arc = createBallisticArc(origin, target, {
      segments: arcSegs,
    });
    if (altitudeScale !== 1.0) {
      const customArc = createBallisticArc(origin, target, {
        segments: arcSegs,
        altitude: arc.maxAltitude * altitudeScale,
      });
      Object.assign(arc, customArc);
    }

    const tubeRadius =
      (style === 'ballistic'
        ? 0.0044
        : style === 'barrage'
          ? 0.0026
          : style === 'stealth'
            ? 0.0028
            : 0.0036) * (this.isMobile ? 1.2 : 1.0);

    const tubeGeo = new THREE.TubeGeometry(arc.curve, arcSegs, tubeRadius, this.isMobile ? 4 : 6, false);
    const tubeMat = createTrajectoryMaterial(colorHex, accentHex);
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    tubeMesh.visible = false;
    this.missileGroup.add(tubeMesh);

    const model = this._buildMissileMesh(colorHex, accentHex, style);
    model.group.visible = false;
    this.missileGroup.add(model.group);

    const missileObj = {
      attack,
      origin,
      target,
      arc,
      style,
      colorHex,
      accentHex,
      colorObj: new THREE.Color(colorHex),
      accentObj: new THREE.Color(accentHex),
      tubeGeo,
      tubeMat,
      tubeMesh,
      model,
      delay,
      elapsed: -delay,
      duration: Math.max(0.85, duration),
      lingerDuration: this.isMobile ? 1.8 : 2.5,
      detonated: false,
      done: false,
      isLead,
      progress: 0,
      worldPos: arc.points[0].clone(),
      worldTangent: new THREE.Vector3(0, 1, 0),
      emitAccum: 0,
      onDetonate,
    };

    this.activeMissiles.push(missileObj);
    return missileObj;
  }

  _spawnLaunchPulse(origin, colorHex, accentHex) {
    const normal = latLngToVector3(origin.lat, origin.lng, 1);
    const pos = normal.clone().multiplyScalar(EARTH_RADIUS + 0.005);
    const quat = surfaceOrientation(normal);

    const ringMat = createShockwaveMaterial(colorHex, accentHex, 'launch');
    const ringMesh = new THREE.Mesh(this.planeGeo, ringMat);
    ringMesh.position.copy(pos);
    ringMesh.quaternion.copy(quat);
    ringMesh.scale.setScalar(0.09);
    this.detonationGroup.add(ringMesh);

    this.activeDetonations.push({
      type: 'ring',
      mesh: ringMesh,
      material: ringMat,
      elapsed: 0,
      duration: 1.15,
      baseScale: 0.095,
    });
  }

  _spawnImpactDetonation(missile) {
    const { attack, target, colorHex, accentHex, style, isLead } = missile;
    const severity = attack.severity || 3;
    const scaleBoost = 0.78 + severity * 0.16;

    const normal = latLngToVector3(target.lat, target.lng, 1);
    const surfacePos = normal.clone().multiplyScalar(EARTH_RADIUS + 0.005);
    const quat = surfaceOrientation(normal);

    // Target city callout
    this._pushCallout({
      id: `tgt-${attack.id}-${target.name}-${Date.now()}`,
      attackId: attack.id,
      label: target.name,
      sublabel: CATEGORIES[attack.category]?.shortLabel || '피격',
      worldPos: normal.clone().multiplyScalar(EARTH_RADIUS + 0.02),
      color: CATEGORIES[attack.category]?.color || '#ff453a',
      ttl: 5.5,
      kind: 'target',
    });

    // 1. Primary surface shockwave ring
    const ringMat = createShockwaveMaterial(colorHex, accentHex, style);
    const ringMesh = new THREE.Mesh(this.planeGeo, ringMat);
    ringMesh.position.copy(surfacePos);
    ringMesh.quaternion.copy(quat);
    const ringScale = (style === 'barrage' ? 0.12 : 0.21) * scaleBoost;
    ringMesh.scale.setScalar(ringScale);
    this.detonationGroup.add(ringMesh);

    this.activeDetonations.push({
      type: 'ring',
      mesh: ringMesh,
      material: ringMat,
      elapsed: 0,
      duration: style === 'barrage' ? 1.05 : 1.75,
      baseScale: ringScale,
    });

    // 2. Volumetric plasma / EMP blast dome
    const domeMat = createBlastDomeMaterial(colorHex, accentHex);
    const domeMesh = new THREE.Mesh(this.domeGeo, domeMat);
    domeMesh.position.copy(normal.clone().multiplyScalar(EARTH_RADIUS + 0.002));
    domeMesh.quaternion.copy(quat);
    const maxDomeRadius = (style === 'ballistic' ? 0.072 : style === 'barrage' ? 0.032 : 0.052) * scaleBoost;
    domeMesh.scale.setScalar(0.005);
    this.detonationGroup.add(domeMesh);

    this.activeDetonations.push({
      type: 'dome',
      mesh: domeMesh,
      material: domeMat,
      elapsed: 0,
      duration: style === 'barrage' ? 0.75 : 1.25,
      maxRadius: maxDomeRadius,
    });

    // 3. Incandescent touchdown core flash sprite
    const flashMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: accentHex,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashSprite = new THREE.Sprite(flashMat);
    flashSprite.position.copy(normal.clone().multiplyScalar(EARTH_RADIUS + 0.012));
    const flashScale = (style === 'ballistic' ? 0.125 : 0.082) * scaleBoost;
    flashSprite.scale.set(flashScale, flashScale, 1);
    this.detonationGroup.add(flashSprite);

    this.activeDetonations.push({
      type: 'flash',
      mesh: flashSprite,
      material: flashMat,
      elapsed: 0,
      duration: 0.34,
      baseScale: flashScale,
    });

    // 4. Ballistic ejecta spark burst along hemisphere normal
    const tangentA = new THREE.Vector3(0, 1, 0).cross(normal);
    if (tangentA.lengthSq() < 1e-4) tangentA.set(1, 0, 0).cross(normal);
    tangentA.normalize();
    const tangentB = new THREE.Vector3().crossVectors(normal, tangentA).normalize();

    const sparkCount = this.isMobile
      ? style === 'barrage'
        ? 8
        : Math.round(14 + severity * 3)
      : style === 'barrage'
        ? 16
        : Math.round(30 + severity * 8);
    const cMain = new THREE.Color(colorHex);
    const cHot = new THREE.Color(accentHex);
    const cWhite = new THREE.Color(0xfff6e5);

    for (let i = 0; i < sparkCount; i++) {
      const az = Math.random() * Math.PI * 2;
      const spread = 0.25 + Math.random() * 0.95;
      const lift = 0.45 + Math.random() * 0.95;
      const speed = (0.09 + Math.random() * 0.18) * scaleBoost;

      const dir = new THREE.Vector3()
        .addScaledVector(normal, lift)
        .addScaledVector(tangentA, Math.cos(az) * spread)
        .addScaledVector(tangentB, Math.sin(az) * spread)
        .normalize();

      const col = Math.random() > 0.72 ? cWhite : Math.random() > 0.4 ? cHot : cMain;
      this._spawnParticle(
        surfacePos,
        dir.multiplyScalar(speed),
        col,
        0.55 + Math.random() * 0.85,
        2.0 + Math.random() * 2.8,
        0.22 // radial gravity pull back toward globe
      );
    }

    // 5. Stealth/Breach signature: vertical data-exfiltration upward plume
    if (style === 'stealth') {
      for (let i = 0; i < 24; i++) {
        const az = Math.random() * Math.PI * 2;
        const rOff = Math.random() * 0.018;
        const p = surfacePos
          .clone()
          .addScaledVector(tangentA, Math.cos(az) * rOff)
          .addScaledVector(tangentB, Math.sin(az) * rOff);
        const v = normal.clone().multiplyScalar(0.11 + Math.random() * 0.15);
        this._spawnParticle(p, v, cHot, 0.9 + Math.random() * 0.7, 1.8 + Math.random() * 1.6, -0.02);
      }
    }

    // Pulse the persistent beacon
    const beacon = this.beacons.get(attack.id);
    if (beacon) {
      beacon.pulseEnergy = 1.0;
    }

    if (isLead && this.onImpactCallback) {
      this.onImpactCallback(attack, target);
    }
  }

  _pushCallout(entry) {
    // Keep at most 6 simultaneous clean floating labels
    const existingIdx = this.activeCallouts.findIndex(
      (c) => c.label === entry.label && c.kind === entry.kind
    );
    if (existingIdx !== -1) {
      this.activeCallouts[existingIdx].ttl = entry.ttl;
      this.activeCallouts[existingIdx].maxTtl = entry.ttl;
      this.activeCallouts[existingIdx].color = entry.color;
      return;
    }
    this.activeCallouts.push({ ...entry, maxTtl: entry.ttl });
    if (this.activeCallouts.length > 6) {
      this.activeCallouts.shift();
    }
  }

  ensureBeacon(attack) {
    if (this.beacons.has(attack.id)) return this.beacons.get(attack.id);
    const primary = attack.targets[0];
    if (!primary) return null;

    const cat = CATEGORIES[attack.category] || CATEGORIES.cyberwar;
    const normal = latLngToVector3(primary.lat, primary.lng, 1);
    const pos = normal.clone().multiplyScalar(EARTH_RADIUS + 0.0045);
    const quat = surfaceOrientation(normal);

    const group = new THREE.Group();
    group.position.copy(pos);
    group.quaternion.copy(quat);

    const scale = 0.72 + (attack.severity || 3) * 0.14;

    const coreMat = new THREE.MeshBasicMaterial({
      color: cat.hex,
      transparent: true,
      opacity: 0.9,
    });
    const coreMesh = new THREE.Mesh(this.beaconPinGeo, coreMat);
    coreMesh.scale.setScalar(scale * 0.72);
    group.add(coreMesh);

    const ringMat = new THREE.MeshBasicMaterial({
      color: cat.secondaryHex,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ringMesh = new THREE.Mesh(this.beaconRingGeo, ringMat);
    ringMesh.scale.setScalar(scale);
    group.add(ringMesh);

    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitMesh = new THREE.Mesh(this.beaconHitGeo, hitMat);
    hitMesh.userData = { attack };
    group.add(hitMesh);

    this.beaconGroup.add(group);
    this.hitMeshes.push(hitMesh);

    const rec = {
      attack,
      group,
      coreMesh,
      ringMesh,
      hitMesh,
      coreMat,
      ringMat,
      hitMat,
      baseScale: scale,
      pulseEnergy: 0.6,
      selected: false,
    };
    this.beacons.set(attack.id, rec);
    return rec;
  }

  /**
   * Synchronizes persistent globe beacons to match current month index and active category filters.
   */
  syncHistoryBeacons(allAttacks, currentMonthIdx, activeCategories, selectedAttackId) {
    const visibleIds = new Set();
    for (const attack of allAttacks) {
      const mIdx = (attack.year - 2000) * 12 + (attack.month - 1);
      if (mIdx <= currentMonthIdx && activeCategories.has(attack.category)) {
        visibleIds.add(attack.id);
        const b = this.ensureBeacon(attack);
        if (b) {
          b.group.visible = true;
          b.selected = attack.id === selectedAttackId;
        }
      }
    }

    for (const [id, rec] of this.beacons.entries()) {
      if (!visibleIds.has(id)) {
        rec.group.visible = false;
      } else {
        rec.selected = id === selectedAttackId;
      }
    }
  }

  /**
   * Clears in-flight missiles & detonations (used on hard timeline jump / reset).
   */
  clearActiveEffects() {
    for (const m of this.activeMissiles) {
      this._disposeMissile(m);
    }
    this.activeMissiles = [];

    for (const d of this.activeDetonations) {
      this.detonationGroup.remove(d.mesh);
      d.material.dispose();
    }
    this.activeDetonations = [];
    this.activeCallouts = [];
    this.focusedMissile = null;
  }

  _disposeMissile(m) {
    this.missileGroup.remove(m.tubeMesh);
    this.missileGroup.remove(m.model.group);
    m.tubeGeo.dispose();
    m.tubeMat.dispose();
    m.model.dispose();
  }

  getActiveMissileCount() {
    return this.activeMissiles.filter((m) => m.elapsed >= 0 && !m.detonated).length;
  }

  getChaseTarget() {
    if (this.focusedMissile && !this.focusedMissile.done && this.focusedMissile.elapsed >= 0) {
      return this.focusedMissile;
    }
    const airborne = this.activeMissiles.find((m) => m.elapsed >= 0 && !m.detonated);
    return airborne || null;
  }

  update(dt, camera) {
    this.time += dt;
    const camPos = camera.position;
    const camDist = camPos.length();
    const tmpNext = new THREE.Vector3();
    const tmpRand = new THREE.Vector3();

    // 1. Update in-flight missiles & fading trails
    for (let i = this.activeMissiles.length - 1; i >= 0; i--) {
      const m = this.activeMissiles[i];
      m.elapsed += dt;
      if (m.elapsed < 0) continue;

      if (!m.tubeMesh.visible) {
        m.tubeMesh.visible = true;
        m.model.group.visible = true;
      }

      if (m.elapsed < m.duration) {
        const rawT = m.elapsed / m.duration;
        // Subtle ballistic speed curve: brisk boost, slight apex hang, crisp terminal dive
        const t = THREE.MathUtils.clamp(
          rawT - 0.055 * Math.sin(rawT * Math.PI * 2),
          0.001,
          0.999
        );
        m.progress = t;

        m.arc.curve.getPoint(t, m.worldPos);
        m.arc.curve.getPoint(Math.min(0.9999, t + 0.012), tmpNext);
        m.worldTangent.subVectors(tmpNext, m.worldPos).normalize();

        m.model.group.position.copy(m.worldPos);
        m.model.group.lookAt(tmpNext);

        // Adaptive scale relative to camera distance to missile so it looks crisp at all zoom levels
        const distToCam = camPos.distanceTo(m.worldPos);
        const sizeBoost = m.style === 'ballistic' ? 1.18 : m.style === 'barrage' ? 0.72 : 0.96;
        const s = THREE.MathUtils.clamp(distToCam * 0.0145, 0.012, 0.042) * sizeBoost;
        m.model.group.scale.setScalar(s);

        // Animate rocket thruster flicker
        const flicker = 0.85 + Math.sin(this.time * 48 + i * 7) * 0.22;
        m.model.plume.scale.set(1, 1, flicker);
        const gScale = (this.isMobile ? 1.18 : 0.92) * (0.9 + flicker * 0.14);
        m.model.glowSprite.scale.set(gScale, gScale, 1.0);

        // Update luminous wake shader
        const tailLen = m.style === 'barrage' ? 0.34 : 0.56;
        m.tubeMat.uniforms.uHead.value = t;
        m.tubeMat.uniforms.uTail.value = Math.max(0, t - tailLen);
        m.tubeMat.uniforms.uOpacity.value = 1.0;

        // Emit exhaust sparks along wake
        const emitRate = this.isMobile ? 16 : m.style === 'barrage' ? 24 : 46;
        m.emitAccum += dt * emitRate;
        while (m.emitAccum >= 1.0) {
          m.emitAccum -= 1.0;
          tmpRand.set(
            (Math.random() - 0.5) * 0.025,
            (Math.random() - 0.5) * 0.025,
            (Math.random() - 0.5) * 0.025
          );
          const vel = m.worldTangent.clone().multiplyScalar(-0.045).add(tmpRand);
          this._spawnParticle(
            m.worldPos,
            vel,
            Math.random() > 0.4 ? m.accentObj : m.colorObj,
            0.28 + Math.random() * 0.32,
            1.4 + Math.random() * 1.6,
            0
          );
        }
      } else {
        // Detonate once upon arrival
        if (!m.detonated) {
          m.detonated = true;
          m.progress = 1.0;
          m.model.group.visible = false;
          m.arc.curve.getPoint(1, m.worldPos);
          this._spawnImpactDetonation(m);
          if (m.onDetonate) m.onDetonate();
        }

        // Smoothly retract and dissolve the luminous arc trail after touchdown
        const postT = (m.elapsed - m.duration) / m.lingerDuration;
        if (postT >= 1.0) {
          m.done = true;
          if (this.focusedMissile === m) this.focusedMissile = null;
          this._disposeMissile(m);
          this.activeMissiles.splice(i, 1);
          continue;
        }
        m.tubeMat.uniforms.uHead.value = 1.0;
        m.tubeMat.uniforms.uTail.value = Math.min(0.99, 0.44 + postT * 0.56);
        m.tubeMat.uniforms.uOpacity.value = Math.pow(1.0 - postT, 1.5);
      }
    }

    // 2. Update impact detonations (shockwaves, domes, core flashes)
    for (let i = this.activeDetonations.length - 1; i >= 0; i--) {
      const d = this.activeDetonations[i];
      d.elapsed += dt;
      const t = d.elapsed / d.duration;
      if (t >= 1.0) {
        this.detonationGroup.remove(d.mesh);
        d.material.dispose();
        this.activeDetonations.splice(i, 1);
        continue;
      }

      if (d.type === 'ring') {
        d.material.uniforms.uProgress.value = t;
      } else if (d.type === 'dome') {
        d.material.uniforms.uProgress.value = t;
        const easeOut = 1.0 - Math.pow(1.0 - t, 2.6);
        const r = Math.max(0.005, d.maxRadius * easeOut);
        d.mesh.scale.set(r, r, r * 0.85);
      } else if (d.type === 'flash') {
        const s = d.baseScale * (0.5 + Math.sin(t * Math.PI) * 0.85);
        d.mesh.scale.set(s, s, 1);
        d.material.opacity = Math.pow(1.0 - t, 1.8);
      }
    }

    // 3. Update GPU particle pool (exhaust embers + ballistic impact debris)
    let dirtyParticles = false;
    const radialDir = new THREE.Vector3();
    for (let i = 0; i < this.maxParticles; i++) {
      if (this.pLife[i] <= 0) {
        if (this.pAlphaAttr.array[i] !== 0) {
          this.pAlphaAttr.array[i] = 0;
          dirtyParticles = true;
        }
        continue;
      }
      dirtyParticles = true;
      this.pLife[i] -= dt;
      const ratio = Math.max(0, this.pLife[i] / this.pMaxLife[i]);
      this.pAlphaAttr.array[i] = Math.pow(ratio, 1.25);

      const i3 = i * 3;
      const g = this.pGravity[i];
      if (g !== 0) {
        radialDir.set(this.pPos[i3], this.pPos[i3 + 1], this.pPos[i3 + 2]).normalize();
        this.pVel[i3] -= radialDir.x * g * dt;
        this.pVel[i3 + 1] -= radialDir.y * g * dt;
        this.pVel[i3 + 2] -= radialDir.z * g * dt;
      }

      this.pPos[i3] += this.pVel[i3] * dt;
      this.pPos[i3 + 1] += this.pVel[i3 + 1] * dt;
      this.pPos[i3 + 2] += this.pVel[i3 + 2] * dt;

      // Clamp debris slightly above globe surface
      const lenSq =
        this.pPos[i3] * this.pPos[i3] +
        this.pPos[i3 + 1] * this.pPos[i3 + 1] +
        this.pPos[i3 + 2] * this.pPos[i3 + 2];
      if (lenSq < (EARTH_RADIUS + 0.003) * (EARTH_RADIUS + 0.003)) {
        this.pLife[i] = 0;
        this.pAlphaAttr.array[i] = 0;
      }
    }
    if (dirtyParticles) {
      this.particleGeo.attributes.position.needsUpdate = true;
      this.particleGeo.attributes.aColor.needsUpdate = true;
      this.particleGeo.attributes.aSize.needsUpdate = true;
      this.pAlphaAttr.needsUpdate = true;
    }

    // 4. Animate persistent beacons gently
    const beaconZoomScale = THREE.MathUtils.clamp(camDist * 0.42, 0.55, 1.25);
    for (const rec of this.beacons.values()) {
      if (!rec.group.visible) continue;
      if (rec.pulseEnergy > 0) {
        rec.pulseEnergy = Math.max(0, rec.pulseEnergy - dt * 0.55);
      }
      const selectedBoost = rec.selected ? 1.55 : 1.0;
      const breathe = 1.0 + Math.sin(this.time * 2.4 + rec.baseScale * 12) * 0.12;
      const ringScale = rec.baseScale * beaconZoomScale * selectedBoost * (breathe + rec.pulseEnergy * 0.85);
      rec.ringMesh.scale.setScalar(ringScale);
      rec.ringMat.opacity = rec.selected ? 0.92 : 0.3 + rec.pulseEnergy * 0.55;
      rec.coreMesh.scale.setScalar(rec.baseScale * 0.65 * beaconZoomScale * (rec.selected ? 1.35 : 1.0));
    }

    // 5. Age floating callouts
    for (let i = this.activeCallouts.length - 1; i >= 0; i--) {
      this.activeCallouts[i].ttl -= dt;
      if (this.activeCallouts[i].ttl <= 0) {
        this.activeCallouts.splice(i, 1);
      }
    }
  }
}
