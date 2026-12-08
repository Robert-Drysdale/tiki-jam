// Tiki models built from primitives (visual only; collision shapes live in config/physics).
//  - buildPlayerStatue: scowling stone tiki head (smooth carved stone, tinted by team)
//  - buildTotemHead / buildTotemFeet: faceted low-poly sandstone totem segments
import * as THREE from 'three';

// ---------- helpers ----------
export const stone = (color, flat = false, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.92, flatShading: flat, ...extra });

export function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// Deterministic per-position jitter so seam vertices move together (no cracks) -> hand-hewn facets.
export function jitter(geo, amt, seed = 1) {
  const p = geo.attributes.position;
  const fr = (v) => v - Math.floor(v);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = Math.round(x * 997) * 0.0131 + Math.round(y * 991) * 0.0173 + Math.round(z * 983) * 0.0157 + seed;
    p.setXYZ(i,
      x + (fr(Math.sin(k * 12.99) * 43758.5) - 0.5) * amt,
      y + (fr(Math.sin(k * 78.23) * 43758.5) - 0.5) * amt,
      z + (fr(Math.sin(k * 37.72) * 43758.5) - 0.5) * amt);
  }
  geo.computeVertexNormals();
  return geo;
}

const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

// ---------- Player: stone tiki head (reference 2, no plant) ----------
export function buildPlayerStatue(r, H, teamColor) {
  const g = new THREE.Group();
  const base = new THREE.Color(teamColor).lerp(new THREE.Color(0x8d939c), 0.3);
  const body = stone(base);
  const raised = stone(base.clone().multiplyScalar(1.15));
  const recess = stone(shade(base, 0.32));
  const zAt = (x) => Math.sqrt(Math.max(0, r * r - x * x));

  // Body: rounded chin bottom, straight sides, raised headband rim, shallow-lidded top
  const prof = [[0, 0], [r * 0.7, 0.03], [r * 0.9, 0.16], [r * 0.97, 0.38], [r, 0.9], [r * 1.01, H - 0.17],
    [r * 1.08, H - 0.15], [r * 1.08, H], [r * 0.84, H], [r * 0.84, H - 0.04], [0, H - 0.04]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(prof, 20), body));
  const lid = mesh(new THREE.CircleGeometry(r * 0.83, 20), stone(shade(base, 0.75)), 0, H - 0.035, 0);
  lid.rotation.x = -Math.PI / 2;
  g.add(lid);

  // Headband notches (triangles hanging under the rim)
  for (const x of [-0.27, -0.135, 0, 0.135, 0.27]) {
    const n = mesh(new THREE.ConeGeometry(0.06, 0.12, 3), raised, x, H - 0.23, zAt(x) + 0.01);
    n.rotation.x = Math.PI;
    g.add(n);
  }

  // Heavy angry brows meeting in a V
  for (const sx of [-1, 1]) {
    const b = mesh(new THREE.BoxGeometry(0.3, 0.1, 0.12), raised, sx * 0.15, 1.2, zAt(0.15) + 0.01);
    b.rotation.z = sx * 0.35;
    g.add(b);
  }

  // Big almond eyes in dark carved sockets
  for (const sx of [-1, 1]) {
    const x = sx * 0.16;
    const socket = mesh(new THREE.SphereGeometry(0.1, 12, 8), recess, x, 1.05, zAt(x) - 0.03);
    socket.scale.set(1.7, 0.8, 0.5);
    socket.rotation.z = sx * 0.25;
    const eye = mesh(new THREE.SphereGeometry(0.095, 12, 8), raised, x, 1.05, zAt(x) - 0.01);
    eye.scale.set(1.45, 0.55, 0.55);
    eye.rotation.z = sx * 0.25;
    g.add(socket, eye);
  }

  // Broad nose with flared nostrils
  const bridge = mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.24, 4), raised, 0, 0.98, zAt(0) + 0.0);
  bridge.rotation.set(-0.12, Math.PI / 4, 0);
  bridge.scale.z = 0.7;
  const nose = mesh(new THREE.SphereGeometry(0.12, 12, 8), raised, 0, 0.84, zAt(0) + 0.0);
  nose.scale.set(1.3, 0.95, 0.75);
  g.add(bridge, nose);
  for (const sx of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(0.065, 8, 6), raised, sx * 0.12, 0.79, zAt(0.12) + 0.01));

  // Scowling mouth: wide dark slot framed by frowning lips (arcs = downturned corners)
  g.add(mesh(new THREE.BoxGeometry(0.34, 0.09, 0.05), recess, 0, 0.62, zAt(0) - 0.005));
  g.add(mesh(new THREE.TorusGeometry(0.17, 0.045, 6, 16, Math.PI), raised, 0, 0.55, zAt(0) - 0.02));
  g.add(mesh(new THREE.TorusGeometry(0.11, 0.04, 6, 12, Math.PI), raised, 0, 0.49, zAt(0) - 0.02));
  // Deep folds from the nose wings round the mouth
  const fold = mesh(new THREE.TorusGeometry(0.3, 0.03, 5, 20, Math.PI * 0.7), recess, 0, 0.8, zAt(0) - 0.06);
  fold.rotation.z = Math.PI + Math.PI * 0.15;
  g.add(fold);

  // Curly spiral ornaments on the chin
  for (const sx of [-1, 1]) {
    const c = mesh(new THREE.TorusGeometry(0.06, 0.024, 5, 12, Math.PI * 1.6), raised, sx * 0.14, 0.33, zAt(0.14) - 0.02);
    c.rotation.z = sx > 0 ? 0.6 : Math.PI * 1.4 - 0.6;
    g.add(c);
  }
  return g;
}

