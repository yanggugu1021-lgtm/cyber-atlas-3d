import * as THREE from 'three';

export const EARTH_RADIUS = 1.0;
const DEG2RAD = Math.PI / 180;

/**
 * Converts geographic latitude/longitude (degrees) into a 3D point on a sphere
 * aligned identically with Three.js SphereGeometry equirectangular UV mapping.
 */
export function latLngToVector3(lat, lng, radius = EARTH_RADIUS, target = new THREE.Vector3()) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lng + 180) * DEG2RAD;
  const sinPhi = Math.sin(phi);
  target.set(
    -radius * sinPhi * Math.cos(theta),
    radius * Math.cos(phi),
    radius * sinPhi * Math.sin(theta)
  );
  return target;
}

/**
 * Converts a 3D point on/around the globe back into geographic latitude/longitude.
 */
export function vector3ToLatLng(vec) {
  const n = vec.clone().normalize();
  const lat = 90 - Math.acos(THREE.MathUtils.clamp(n.y, -1, 1)) / DEG2RAD;
  let theta = Math.atan2(n.z, -n.x);
  if (theta < 0) theta += Math.PI * 2;
  let lng = theta / DEG2RAD - 180;
  if (lng > 180) lng -= 360;
  return { lat, lng };
}

/**
 * Computes great-circle central angle (radians) between two lat/lng coordinates.
 */
export function greatCircleAngle(a, b) {
  const v1 = latLngToVector3(a.lat, a.lng, 1);
  const v2 = latLngToVector3(b.lat, b.lng, 1);
  return Math.acos(THREE.MathUtils.clamp(v1.dot(v2), -1, 1));
}

/**
 * Builds an elevated smooth 3D ballistic great-circle curve between two lat/lng points.
 * Uses spherical linear interpolation (SLERP) with a physically inspired asymmetric
 * ballistic loft curve so launches rise steeply and dive crisply onto target.
 */
export function createBallisticArc(origin, target, options = {}) {
  const startVec = latLngToVector3(origin.lat, origin.lng, 1);
  const endVec = latLngToVector3(target.lat, target.lng, 1);

  let dot = THREE.MathUtils.clamp(startVec.dot(endVec), -1, 1);
  let angle = Math.acos(dot);

  // Guard against near-identical start/target (e.g. domestic UK attack London->London)
  const isLocal = angle < 0.035;
  let axis = new THREE.Vector3().crossVectors(startVec, endVec);
  if (axis.lengthSq() < 1e-8) {
    axis.set(0, 1, 0).cross(startVec);
    if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0);
  }
  axis.normalize();

  const surfaceRadius = options.surfaceRadius ?? EARTH_RADIUS + 0.004;
  const maxAltitude =
    options.altitude ??
    (isLocal
      ? 0.085
      : THREE.MathUtils.clamp(0.09 + Math.pow(angle / Math.PI, 0.82) * 0.44, 0.1, 0.54));

  const segments = options.segments ?? 72;
  const points = [];
  const q = new THREE.Quaternion();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = startVec.clone();
    if (!isLocal) {
      q.setFromAxisAngle(axis, angle * t);
      p.applyQuaternion(q);
    } else {
      // Tiny graceful loop for domestic/intra-city strikes
      const offsetAngle = Math.sin(t * Math.PI) * 0.025;
      q.setFromAxisAngle(axis, offsetAngle);
      p.applyQuaternion(q);
    }

    // Smooth parabolic-sinusoidal ballistic altitude profile
    const elev = Math.sin(Math.pow(t, 0.92) * Math.PI) * maxAltitude;
    p.multiplyScalar(surfaceRadius + elev);
    points.push(p);
  }

  const curve = new THREE.CatmullRomCurve3(points);
  return {
    curve,
    points,
    angle,
    maxAltitude,
    startNormal: startVec,
    endNormal: endVec,
    midpointNormal: points[Math.floor(segments / 2)].clone().normalize(),
  };
}

/**
 * Computes a quaternion aligning local +Z (or +Y) of an object tangent to the globe surface normal.
 */
export function surfaceOrientation(normal, upAxis = new THREE.Vector3(0, 0, 1)) {
  const q = new THREE.Quaternion();
  q.setFromUnitVectors(upAxis, normal.clone().normalize());
  return q;
}
