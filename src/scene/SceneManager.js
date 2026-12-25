import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildEarthAssembly } from './EarthBuilder.js';
import { AttackVFXManager } from './AttackVFX.js';
import { CameraDirector } from './CameraDirector.js';

function detectMobileDevice() {
  const ua = navigator.userAgent || '';
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS/i.test(ua);
  const coarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return uaMobile || coarsePointer || window.innerWidth <= 768;
}

/**
 * Owns the WebGL renderer, adaptive post-processing (desktop Bloom vs lean mobile direct path),
 * lighting, 3D Earth, Attack VFX, Camera Director, raycasting, and 3D->2D callout projection.
 */
export class SceneManager {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.isMobile = detectMobileDevice();

    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#04070d');

    this.camera = new THREE.PerspectiveCamera(this.isMobile ? 46 : 40, this.width / this.height, 0.04, 120);

    // WebGL Renderer: mobile caps DPR at 1.5 and skips heavy HalfFloat bloom targets to prevent iOS/Android OOM
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: this.isMobile ? 'default' : 'high-performance',
    });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.isMobile ? 1.2 : 1.14;
    container.appendChild(this.renderer.domElement);

    // Lighting setup
    this.sunDirection = new THREE.Vector3(4.5, 2.2, 3.8).normalize();
    const sunLight = new THREE.DirectionalLight(0xfff4e4, 2.45);
    sunLight.position.copy(this.sunDirection).multiplyScalar(12);
    this.scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x6ea8e5, 0.95);
    rimLight.position.set(-8, -2, -7);
    this.scene.add(rimLight);

    const hemiLight = new THREE.HemisphereLight(0x9fc2e8, 0x0d1524, 0.72);
    this.scene.add(hemiLight);

    // Desktop gets ACES Filmic + UnrealBloomPass; Mobile renders directly via hardware MSAA (~150MB VRAM saved)
    this.useBloom = !this.isMobile;
    this.composer = null;
    this.bloomPass = null;
    if (this.useBloom) {
      this.composer = new EffectComposer(this.renderer);
      this.renderPass = new RenderPass(this.scene, this.camera);
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.width, this.height),
        0.34,
        0.30,
        0.82
      );
      this.outputPass = new OutputPass();
      this.composer.addPass(this.renderPass);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(this.outputPass);
    }

    this.earth = null;

    // 3D Attack VFX Manager with adaptive mobile budget
    this.vfx = new AttackVFXManager(
      this.scene,
      (attack, target) => {
        if (this.callbacks.onImpact) this.callbacks.onImpact(attack, target);
      },
      { isMobile: this.isMobile }
    );

    // Camera Director
    this.cameraDirector = new CameraDirector(
      this.camera,
      this.renderer.domElement,
      (mode) => {
        if (this.callbacks.onCameraModeChange) this.callbacks.onCameraModeChange(mode);
      }
    );

    // Raycasting
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this._bindPointerEvents();
    this._bindContextEvents();

    this._onResize = this._handleResize.bind(this);
    window.addEventListener('resize', this._onResize);

    this.clock = new THREE.Clock();
    this._rafId = null;
    this._frameHook = null;
    this._contextLost = false;
  }

  async init() {
    const maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.earth = await buildEarthAssembly(this.sunDirection, {
      isMobile: this.isMobile,
      maxAnisotropy,
    });
    this.scene.add(this.earth.root);
    // Pre-compile core globe & atmosphere shaders upfront
    this.renderer.compile(this.scene, this.camera);
  }

  _bindContextEvents() {
    const dom = this.renderer.domElement;
    dom.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        this._contextLost = true;
      },
      false
    );
    dom.addEventListener(
      'webglcontextrestored',
      () => {
        this._contextLost = false;
        this.clock.getDelta();
      },
      false
    );
  }

  _bindPointerEvents() {
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos.x = e.clientX;
      this.pointerDownPos.y = e.clientY;
    });

    if (!this.isMobile) {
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
    }

    dom.addEventListener('pointerup', (e) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 8) return;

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

  getProjectedCallouts() {
    const out = [];
    const camPos = this.camera.position;
    const camDir = camPos.clone().normalize();
    const proj = new THREE.Vector3();

    for (const c of this.vfx.activeCallouts) {
      const surfaceNormal = c.worldPos.clone().normalize();
      const facing = surfaceNormal.dot(camDir);
      if (facing < 0.14) continue;

      proj.copy(c.worldPos).project(this.camera);
      if (proj.z > 1) continue;

      const x = (proj.x * 0.5 + 0.5) * this.width;
      const y = (-proj.y * 0.5 + 0.5) * this.height;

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
    if (this.composer && this.bloomPass) {
      this.composer.setSize(this.width, this.height);
      this.bloomPass.setSize(this.width, this.height);
    }
  }

  start(frameHook) {
    this._frameHook = frameHook;
    this.clock.start();

    const tick = () => {
      this._rafId = requestAnimationFrame(tick);
      if (this._contextLost || document.hidden) return;
      const dt = Math.min(this.clock.getDelta(), 0.05);

      if (this._frameHook) {
        this._frameHook(dt);
      }

      if (this.earth) this.earth.update(dt);
      this.cameraDirector.update(dt, this.vfx);
      this.vfx.update(dt, this.camera);

      if (this.useBloom && this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    };
    tick();
  }

  destroy() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}
