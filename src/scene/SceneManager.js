import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildEarthAssembly } from './EarthBuilder.js';
import { AttackVFXManager } from './AttackVFX.js';
import { CameraDirector } from './CameraDirector.js';

/**
 * Owns the WebGL2 renderer, ACES Filmic Bloom post-processing pipeline, lighting,
 * 3D Earth, Attack VFX, Camera Director, raycasting, and 3D->2D callout projection.
 */
export class SceneManager {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#04070d');

    // Camera
    this.camera = new THREE.PerspectiveCamera(40, this.width / this.height, 0.04, 120);

    // WebGL2 Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    container.appendChild(this.renderer.domElement);

    // Lighting setup: cinematic key sun + cool rim bounce + subtle hemisphere fill
    this.sunDirection = new THREE.Vector3(4.5, 2.2, 3.8).normalize();
    const sunLight = new THREE.DirectionalLight(0xfff4e4, 2.45);
    sunLight.position.copy(this.sunDirection).multiplyScalar(12);
    this.scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x6ea8e5, 0.95);
    rimLight.position.set(-8, -2, -7);
    this.scene.add(rimLight);

    const hemiLight = new THREE.HemisphereLight(0x9fc2e8, 0x0d1524, 0.72);
    this.scene.add(hemiLight);

    // Post-processing: crisp high-threshold bloom so only missile tips & blast cores glow softly
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.34, // strength: crisp cinema bloom, zero washout
      0.30, // radius: tight halo
      0.82  // threshold: keeps continents, coastlines, and mid-tones razor sharp
    );
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    // Build 4K Earth globe assembly
    this.earth = buildEarthAssembly(this.sunDirection);
    this.scene.add(this.earth.root);

    // Build 3D Attack VFX Manager
    this.vfx = new AttackVFXManager(this.scene, (attack, target) => {
      if (this.callbacks.onImpact) this.callbacks.onImpact(attack, target);
    });

    // Camera Director
    this.cameraDirector = new CameraDirector(
      this.camera,
      this.renderer.domElement,
      (mode) => {
        if (this.callbacks.onCameraModeChange) this.callbacks.onCameraModeChange(mode);
      }
    );

    // Raycasting for clicking/hovering historical strike pins
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this._bindPointerEvents();

    // Resize handling
    this._onResize = this._handleResize.bind(this);
    window.addEventListener('resize', this._onResize);

    this.clock = new THREE.Clock();
    this._rafId = null;
    this._frameHook = null;
  }

  _bindPointerEvents() {
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos.x = e.clientX;
      this.pointerDownPos.y = e.clientY;
    });

    dom.addEventListener('pointermove', (e) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const hit = this._pickBeacon();
      dom.style.cursor = hit ? 'pointer' : 'grab';
      if (this.callbacks.onBeaconHover) {
        this.callbacks.onBeaconHover(hit ? hit.attack : null, e.clientX, e.clientY);
      }
    });

    dom.addEventListener('pointerup', (e) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return; // Was a drag orbit, not a click

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      const hit = this._pickBeacon();
      if (hit && this.callbacks.onBeaconClick) {
        this.callbacks.onBeaconClick(hit.attack);
      }
    });
  }

  _pickBeacon() {
    if (!this.vfx.hitMeshes.length) return null;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const visibleMeshes = this.vfx.hitMeshes.filter((m) => m.parent?.visible);
    if (!visibleMeshes.length) return null;

    const hits = this.raycaster.intersectObjects(visibleMeshes, false);
    if (!hits.length) return null;

    // Ensure beacon is on the camera-facing hemisphere (not behind Earth)
    const camDir = this.camera.position.clone().normalize();
    for (const h of hits) {
      const worldPos = new THREE.Vector3();
      h.object.getWorldPosition(worldPos);
      if (worldPos.normalize().dot(camDir) > 0.05) {
        return h.object.userData;
      }
    }
    return null;
  }

  /**
   * Projects active 3D city callouts to 2D viewport pixel coordinates with horizon occlusion culling.
   */
  getProjectedCallouts() {
    const out = [];
    const camPos = this.camera.position;
    const camDir = camPos.clone().normalize();
    const proj = new THREE.Vector3();

    for (const c of this.vfx.activeCallouts) {
      const surfaceNormal = c.worldPos.clone().normalize();
      const facing = surfaceNormal.dot(camDir);
      if (facing < 0.14) continue; // Occluded behind Earth limb

      proj.copy(c.worldPos).project(this.camera);
      if (proj.z > 1) continue;

      const x = (proj.x * 0.5 + 0.5) * this.width;
      const y = (-proj.y * 0.5 + 0.5) * this.height;

      // Smooth fade in & fade out + horizon feathering
      const ageRatio = 1 - c.ttl / c.maxTtl;
      const fadeIn = THREE.MathUtils.smoothstep(ageRatio, 0, 0.08);
      const fadeOut = THREE.MathUtils.smoothstep(c.ttl, 0, 0.85);
      const horizonFade = THREE.MathUtils.smoothstep(facing, 0.14, 0.34);

      out.push({
        id: c.id,
        label: c.label,
        sublabel: c.sublabel,
        color: c.color,
        kind: c.kind,
        x,
        y,
        opacity: fadeIn * fadeOut * horizonFade,
      });
    }
    return out;
  }

  _handleResize() {
    this.width = this.container.clientWidth || window.innerWidth;
    this.height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
    this.composer.setSize(this.width, this.height);
    this.bloomPass.setSize(this.width, this.height);
  }

  start(frameHook) {
    this._frameHook = frameHook;
    this.clock.start();

    const tick = () => {
      this._rafId = requestAnimationFrame(tick);
      const dt = Math.min(this.clock.getDelta(), 0.05);

      if (this._frameHook) {
        this._frameHook(dt);
      }

      this.earth.update(dt);
      this.cameraDirector.update(dt, this.vfx);
      this.vfx.update(dt, this.camera);
      this.composer.render();
    };
    tick();
  }

  destroy() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}
