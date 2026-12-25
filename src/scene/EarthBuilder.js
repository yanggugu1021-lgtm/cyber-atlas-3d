import * as THREE from 'three';
import { feature, mesh as topoMesh } from 'topojson-client';
import countries50m from 'world-atlas/countries-50m.json';
import { EARTH_RADIUS, latLngToVector3 } from './geo.js';

// Curated global metropolitan corridors for NASA Black Marble–style night city lights
const MAJOR_CITY_LIGHTS = [
  // East Asia
  [37.57, 126.98, 1.35], [35.18, 129.08, 0.85], [35.87, 128.60, 0.6], [36.35, 127.38, 0.55],
  [35.68, 139.69, 1.55], [34.69, 135.50, 1.15], [35.18, 136.91, 0.85], [33.59, 130.40, 0.65],
  [39.90, 116.41, 1.45], [39.13, 117.20, 0.9], [31.23, 121.47, 1.55], [32.06, 118.80, 0.9],
  [30.27, 120.15, 0.85], [23.13, 113.26, 1.35], [22.54, 114.06, 1.25], [22.32, 114.17, 1.15],
  [30.57, 104.07, 0.95], [29.56, 106.55, 0.85], [30.59, 114.31, 0.9], [34.26, 108.94, 0.8],
  [34.75, 113.62, 0.8], [41.80, 123.43, 0.75], [38.91, 121.61, 0.65], [25.03, 121.57, 1.05],
  [22.63, 120.30, 0.7], [39.04, 125.76, 0.28],
  // Southeast & South Asia
  [1.35, 103.82, 1.05], [3.14, 101.69, 0.85], [13.76, 100.50, 1.05], [10.82, 106.63, 0.85],
  [21.03, 105.85, 0.75], [14.60, 120.98, 1.05], [-6.21, 106.85, 1.15], [-7.25, 112.75, 0.7],
  [28.61, 77.21, 1.4], [19.08, 72.88, 1.35], [12.97, 77.59, 1.0], [13.08, 80.27, 0.9],
  [22.57, 88.36, 1.0], [17.39, 78.49, 0.85], [23.02, 72.57, 0.85], [24.86, 67.01, 0.95],
  [31.52, 74.36, 0.95], [23.81, 90.41, 0.9],
  // Middle East & Russia
  [25.20, 55.27, 1.15], [24.45, 54.38, 0.8], [24.71, 46.68, 0.95], [21.49, 39.19, 0.85],
  [26.24, 50.04, 0.85], [25.29, 51.53, 0.8], [29.38, 47.98, 0.85], [35.69, 51.39, 1.1],
  [32.09, 34.78, 1.0], [30.04, 31.24, 1.3], [31.20, 29.92, 0.85], [41.01, 28.98, 1.25],
  [39.93, 32.86, 0.8], [55.76, 37.62, 1.45], [59.93, 30.36, 1.05], [56.84, 60.61, 0.65],
  [55.01, 82.93, 0.6], [56.33, 44.00, 0.65], [55.79, 49.12, 0.65], [47.24, 39.70, 0.65],
  // Europe
  [51.51, -0.13, 1.45], [53.48, -2.24, 1.05], [52.49, -1.89, 0.95], [55.86, -4.25, 0.7],
  [53.35, -6.26, 0.7], [48.86, 2.35, 1.4], [45.76, 4.84, 0.8], [43.30, 5.37, 0.8],
  [50.85, 4.35, 1.15], [52.37, 4.90, 1.15], [51.92, 4.48, 0.95], [51.45, 7.01, 1.15],
  [50.94, 6.96, 1.0], [50.11, 8.68, 1.05], [52.52, 13.40, 1.1], [53.55, 9.99, 0.85],
  [48.14, 11.58, 0.9], [47.37, 8.54, 0.85], [45.46, 9.19, 1.25], [41.90, 12.50, 1.0],
  [40.85, 14.27, 0.85], [40.42, -3.70, 1.15], [41.39, 2.17, 1.0], [38.72, -9.14, 0.8],
  [48.21, 16.37, 0.9], [50.08, 14.44, 0.85], [52.23, 21.01, 0.95], [47.50, 19.04, 0.8],
  [50.45, 30.52, 0.85], [59.33, 18.07, 0.85], [55.68, 12.57, 0.8], [59.91, 10.75, 0.7],
  [60.17, 24.94, 0.7], [37.98, 23.73, 0.8], [44.43, 26.10, 0.7],
  // North America
  [40.71, -74.01, 1.65], [39.95, -75.17, 1.15], [38.90, -77.04, 1.25], [42.36, -71.06, 1.15],
  [41.88, -87.63, 1.35], [42.33, -83.05, 1.0], [43.65, -79.38, 1.15], [45.50, -73.57, 0.95],
  [33.75, -84.39, 1.1], [25.76, -80.19, 1.1], [28.54, -81.38, 0.85], [27.95, -82.46, 0.85],
  [32.78, -96.80, 1.25], [29.76, -95.37, 1.25], [30.27, -97.74, 0.9], [39.74, -104.99, 0.9],
  [33.45, -112.07, 1.05], [36.17, -115.14, 0.95], [34.05, -118.24, 1.5], [32.72, -117.16, 1.0],
  [37.77, -122.42, 1.3], [47.61, -122.33, 1.05], [49.28, -123.12, 0.85], [44.98, -93.27, 0.85],
  [38.63, -90.20, 0.8], [36.16, -86.78, 0.75], [35.23, -80.84, 0.8], [19.43, -99.13, 1.3],
  [25.69, -100.32, 0.85], [20.66, -103.35, 0.8],
  // South America, Africa, Oceania
  [-23.55, -46.63, 1.35], [-22.91, -43.17, 1.1], [-34.60, -58.38, 1.2], [-33.45, -70.67, 0.95],
  [4.71, -74.07, 0.85], [-12.05, -77.04, 0.85], [-15.80, -47.88, 0.7], [-26.20, 28.05, 1.0],
  [-33.92, 18.42, 0.75], [6.52, 3.38, 0.95], [-1.29, 36.82, 0.65], [33.57, -7.59, 0.75],
  [-33.87, 151.21, 1.1], [-37.81, 144.96, 1.0], [-27.47, 153.03, 0.75], [-31.95, 115.86, 0.65],
  [-36.85, 174.76, 0.65],
];

// Deterministic PRNG for natural-looking procedural urban sprawl & terrain detail
function mulberry32(seed) {
  let a = seed;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawPolygonRings(ctx, rings, width, height) {
  for (const ring of rings) {
    if (!ring || ring.length < 2) continue;
    let prevX = null;
    for (let i = 0; i < ring.length; i++) {
      const [lng, lat] = ring[i];
      const x = ((lng + 180) / 360) * width;
      const y = ((90 - lat) / 180) * height;
      if (i === 0 || (prevX !== null && Math.abs(x - prevX) > width * 0.45)) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
      prevX = x;
    }
    ctx.closePath();
  }
}

function traceGeoFeature(ctx, geoFeature, width, height) {
  const geom = geoFeature.geometry;
  if (!geom) return;
  if (geom.type === 'Polygon') {
    drawPolygonRings(ctx, geom.coordinates, width, height);
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      drawPolygonRings(ctx, poly, width, height);
    }
  }
}

/**
 * Generates a cohesive 4K cartographic PBR texture suite (albedo, roughness, bump, city lights)
 * directly from bundled Natural Earth 1:50m TopoJSON geometry.
 */
function generateEarthTextures(countriesGeo) {
  const W = 2048;
  const H = 1024;

  // 1. Albedo Canvas
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = W;
  albedoCanvas.height = H;
  const ctx = albedoCanvas.getContext('2d');

  // Deep satin oceanic gradient (rich obsidian navy, subtle polar shift)
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, H);
  oceanGrad.addColorStop(0.0, '#070c16');
  oceanGrad.addColorStop(0.18, '#091221');
  oceanGrad.addColorStop(0.5, '#0d1a2e');
  oceanGrad.addColorStop(0.82, '#091221');
  oceanGrad.addColorStop(1.0, '#070c16');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle bathymetric ocean micro-texture
  const rand = mulberry32(20260401);
  for (let i = 0; i < 380; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 24 + rand() * 96;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rand() > 0.5 ? 'rgba(34, 68, 110, 0.07)' : 'rgba(2, 6, 14, 0.08)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ultra-subtle cartographic graticule in ocean (every 15 deg)
  ctx.strokeStyle = 'rgba(148, 178, 212, 0.05)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let lng = -165; lng <= 180; lng += 15) {
    const x = ((lng + 180) / 360) * W;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const y = ((90 - lat) / 180) * H;
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // Equator hairline
  ctx.strokeStyle = 'rgba(168, 198, 232, 0.09)';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.5);
  ctx.lineTo(W, H * 0.5);
  ctx.stroke();

  // Layered continental shelf bathymetry glow around landmasses (fast & crisp)
  ctx.save();
  ctx.beginPath();
  for (const f of countriesGeo.features) {
    traceGeoFeature(ctx, f, W, H);
  }
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(38, 86, 138, 0.16)';
  ctx.lineWidth = 14;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(56, 114, 172, 0.22)';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();

  // Landmass fills with refined subtle per-nation luminance modulation
  ctx.save();
  for (let idx = 0; idx < countriesGeo.features.length; idx++) {
    const f = countriesGeo.features[idx];
    const hash = ((Number(f.id) || idx * 17) * 2654435761) >>> 0;
    const toneShift = (hash % 100) / 100;
    const r = Math.round(25 + toneShift * 10);
    const g = Math.round(35 + toneShift * 12);
    const b = Math.round(49 + toneShift * 15);
    ctx.beginPath();
    traceGeoFeature(ctx, f, W, H);
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fill();
  }
  ctx.restore();

  // Soft interior topographic shading clipped to landmasses
  ctx.save();
  ctx.beginPath();
  for (const f of countriesGeo.features) {
    traceGeoFeature(ctx, f, W, H);
  }
  ctx.clip();
  for (let i = 0; i < 480; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 10 + rand() * 52;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rand() > 0.45;
    g.addColorStop(0, light ? 'rgba(104, 132, 166, 0.1)' : 'rgba(6, 10, 16, 0.13)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Delicate baked coastlines & borders (complemented by 3D vector lines)
  ctx.beginPath();
  for (const f of countriesGeo.features) {
    traceGeoFeature(ctx, f, W, H);
  }
  ctx.strokeStyle = 'rgba(156, 186, 218, 0.32)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // 2. Roughness + Bump Canvas (1024x512)
  const BW = 1024;
  const BH = 512;
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = BW;
  roughCanvas.height = BH;
  const rCtx = roughCanvas.getContext('2d');
  // Ocean = glossy satin (~0.36 -> 92), Land = crisp architectural matte (~0.88 -> 225)
  rCtx.fillStyle = 'rgb(96, 96, 96)';
  rCtx.fillRect(0, 0, BW, BH);
  rCtx.beginPath();
  for (const f of countriesGeo.features) {
    traceGeoFeature(rCtx, f, BW, BH);
  }
  rCtx.fillStyle = 'rgb(228, 228, 228)';
  rCtx.fill();

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = BW;
  bumpCanvas.height = BH;
  const bCtx = bumpCanvas.getContext('2d');
  bCtx.fillStyle = '#080808';
  bCtx.fillRect(0, 0, BW, BH);
  bCtx.save();
  bCtx.beginPath();
  for (const f of countriesGeo.features) {
    traceGeoFeature(bCtx, f, BW, BH);
  }
  bCtx.fillStyle = '#909090';
  bCtx.fill();
  bCtx.clip();
  // Subtle continental topographic ridges
  for (let i = 0; i < 320; i++) {
    const x = rand() * BW;
    const y = rand() * BH;
    const rad = 5 + rand() * 24;
    const g = bCtx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    g.addColorStop(1, 'rgba(144, 144, 144, 0)');
    bCtx.fillStyle = g;
    bCtx.beginPath();
    bCtx.arc(x, y, rad, 0, Math.PI * 2);
    bCtx.fill();
  }
  bCtx.restore();

  // 3. Emissive Night City Lights Canvas (2048x1024 clipped strictly to land!)
  const cityCanvas = document.createElement('canvas');
  cityCanvas.width = W;
  cityCanvas.height = H;
  const cCtx = cityCanvas.getContext('2d');
  cCtx.fillStyle = '#000000';
  cCtx.fillRect(0, 0, W, H);

  cCtx.save();
  cCtx.beginPath();
  for (const f of countriesGeo.features) {
    traceGeoFeature(cCtx, f, W, H);
  }
  cCtx.clip();
  cCtx.globalCompositeOperation = 'lighter';

  for (const [lat, lng, intensity] of MAJOR_CITY_LIGHTS) {
    const cx = ((lng + 180) / 360) * W;
    const cy = ((90 - lat) / 180) * H;

    // Warm urban glow halo
    const haloR = 7 + intensity * 10;
    const halo = cCtx.createRadialGradient(cx, cy, 0, cx, cy, haloR);
    halo.addColorStop(0, `rgba(255, 214, 153, ${0.46 * intensity})`);
    halo.addColorStop(0.38, `rgba(245, 168, 76, ${0.24 * intensity})`);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    cCtx.fillStyle = halo;
    cCtx.beginPath();
    cCtx.arc(cx, cy, haloR, 0, Math.PI * 2);
    cCtx.fill();

    // Fine urban cluster satellites for photorealistic Black Marble texture
    const dots = Math.floor(12 + intensity * 18);
    for (let d = 0; d < dots; d++) {
      const ang = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 1.65) * haloR * 1.15;
      const dx = cx + Math.cos(ang) * dist;
      const dy = cy + Math.sin(ang) * dist * 0.85;
      const dotR = 0.55 + rand() * 1.15;
      const alpha = (0.18 + rand() * 0.44) * intensity;
      cCtx.fillStyle = `rgba(255, 224, 174, ${alpha})`;
      cCtx.beginPath();
      cCtx.arc(dx, dy, dotR, 0, Math.PI * 2);
      cCtx.fill();
    }
  }
  cCtx.restore();

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = 16;

  const roughTex = new THREE.CanvasTexture(roughCanvas);
  roughTex.anisotropy = 8;

  const bumpTex = new THREE.CanvasTexture(bumpCanvas);
  bumpTex.anisotropy = 8;

  const cityTex = new THREE.CanvasTexture(cityCanvas);
  cityTex.colorSpace = THREE.SRGBColorSpace;
  cityTex.anisotropy = 16;

  return { albedoTex, roughTex, bumpTex, cityTex };
}

/**
 * Generates crisp 3D vector LineSegments directly on the globe surface from TopoJSON arcs.
 */
function buildVectorBorders(topology, radiusOffset, filterFn, color, opacity) {
  const multiLine = topoMesh(topology, topology.objects.countries, filterFn);
  const positions = [];
  const r = EARTH_RADIUS + radiusOffset;
  const v = new THREE.Vector3();

  for (const line of multiLine.coordinates) {
    for (let i = 0; i < line.length - 1; i++) {
      const [lng1, lat1] = line[i];
      const [lng2, lat2] = line[i + 1];
      // Skip antimeridian jump artifacts
      if (Math.abs(lng2 - lng1) > 90) continue;

      latLngToVector3(lat1, lng1, r, v);
      positions.push(v.x, v.y, v.z);
      latLngToVector3(lat2, lng2, r, v);
      positions.push(v.x, v.y, v.z);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return new THREE.LineSegments(geometry, material);
}

/**
 * Creates a soft procedural atmospheric cloud veil texture.
 */
function createCloudTexture() {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  const rand = mulberry32(99123);
  for (let i = 0; i < 420; i++) {
    const x = rand() * W;
    const y = (0.08 + rand() * 0.84) * H;
    const rx = 22 + rand() * 95;
    const ry = 8 + rand() * 26;
    const rot = (rand() - 0.5) * 0.4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(215, 232, 255, ${0.035 + rand() * 0.055})`);
    g.addColorStop(0.6, 'rgba(195, 218, 248, 0.02)');
    g.addColorStop(1, 'rgba(180, 210, 245, 0)');
    ctx.fillStyle = g;
    ctx.scale(1, ry / rx);
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates custom GLSL Rayleigh Fresnel atmospheric scattering shell.
 */
function createAtmosphereMesh(sunDirection) {
  const outerGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.078, 96, 64);
  const outerMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
      uDayColor: { value: new THREE.Color('#6db4ff') },
      uTwilightColor: { value: new THREE.Color('#3b73b9') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uDayColor;
      uniform vec3 uTwilightColor;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        // BackSide normal points outward; view dot is negative near center, approaches 0 at rim
        float rim = clamp(0.66 - dot(-vWorldNormal, viewDir), 0.0, 1.0);
        float glow = pow(rim, 3.6);
        float sunWrap = smoothstep(-0.35, 0.85, dot(vWorldNormal, uSunDir));
        vec3 col = mix(uTwilightColor, uDayColor, sunWrap);
        float alpha = glow * mix(0.24, 0.72, sunWrap);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
  });
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);

  // Delicate front-facing inner Fresnel limb haze
  const innerGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.005, 96, 64);
  const innerMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
      uColor: { value: new THREE.Color('#7ec2ff') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uColor;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(vWorldNormal, viewDir), 0.0), 4.2);
        float sunWrap = smoothstep(-0.25, 0.85, dot(vWorldNormal, uSunDir));
        float alpha = fresnel * mix(0.11, 0.34, sunWrap);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    transparent: true,
    depthWrite: false,
  });
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);

  const group = new THREE.Group();
  group.add(innerMesh, outerMesh);
  return { group, outerMat, innerMat };
}

/**
 * Builds an antialiased deep-space starfield with natural stellar color temperatures.
 */
function createStarfield() {
  const count = 3200;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const rand = mulberry32(42026);

  const palette = [
    new THREE.Color('#dbeafe'), // cool O/B star
    new THREE.Color('#f8fafc'), // pure white A/F
    new THREE.Color('#fef3c7'), // warm G/K
    new THREE.Color('#bfdbfe'), // pale blue
  ];

  for (let i = 0; i < count; i++) {
    const u = rand();
    const v = rand();
    const theta = u * 2 * Math.PI;
    const phi = Math.acos(2 * v - 1);
    const radius = 26 + rand() * 34;

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

    const col = palette[Math.floor(rand() * palette.length)];
    const brightness = 0.25 + Math.pow(rand(), 2.2) * 0.75;
    colors[i * 3] = col.r * brightness;
    colors[i * 3 + 1] = col.g * brightness;
    colors[i * 3 + 2] = col.b * brightness;

    sizes[i] = 0.8 + Math.pow(rand(), 3.0) * 2.6;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const material = new THREE.ShaderMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      varying vec3 vColor;
      uniform float uPixelRatio;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uPixelRatio * (46.0 / -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c);
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.08, d);
        gl_FragColor = vec4(vColor, alpha * 0.9);
      }
    `,
  });

  return new THREE.Points(geometry, material);
}

/**
 * Builds the complete high-craft 3D Earth globe assembly.
 */
export function buildEarthAssembly(sunDirection) {
  const countriesGeo = feature(countries50m, countries50m.objects.countries);
  const { albedoTex, roughTex, bumpTex, cityTex } = generateEarthTextures(countriesGeo);

  const root = new THREE.Group();
  root.name = 'EarthAssembly';

  // Core Earth sphere with PBR specular oceans, matte landmasses, subtle relief, and night city lights
  const sphereGeo = new THREE.SphereGeometry(EARTH_RADIUS, 128, 96);
  const sphereMat = new THREE.MeshStandardMaterial({
    map: albedoTex,
    roughnessMap: roughTex,
    roughness: 0.95,
    metalness: 0.14,
    bumpMap: bumpTex,
    bumpScale: 0.0085,
    emissiveMap: cityTex,
    emissive: new THREE.Color('#ffcf86'),
    emissiveIntensity: 0.88,
  });
  const earthMesh = new THREE.Mesh(sphereGeo, sphereMat);
  earthMesh.name = 'EarthSurface';
  root.add(earthMesh);

  // Crisp 3D vector coastlines (outer edges where a === b)
  const coastlines = buildVectorBorders(
    countries50m,
    0.0018,
    (a, b) => a === b,
    0x9fc5e8,
    0.34
  );
  root.add(coastlines);

  // Delicate 3D interior national borders (a !== b)
  const borders = buildVectorBorders(
    countries50m,
    0.0016,
    (a, b) => a !== b,
    0x7c93ad,
    0.15
  );
  root.add(borders);

  // Subtle drifting orbital cloud veil
  const cloudTex = createCloudTexture();
  const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.008, 64, 48);
  const cloudMat = new THREE.MeshStandardMaterial({
    map: cloudTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    roughness: 1.0,
    metalness: 0.0,
  });
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  root.add(cloudMesh);

  // Atmospheric Rayleigh Fresnel shell
  const atmosphere = createAtmosphereMesh(sunDirection);
  root.add(atmosphere.group);

  // Deep-space starfield
  const stars = createStarfield();
  root.add(stars);

  return {
    root,
    earthMesh,
    cloudMesh,
    atmosphere,
    update(dt) {
      cloudMesh.rotation.y += dt * 0.0045;
      stars.rotation.y += dt * 0.0005;
    },
  };
}
