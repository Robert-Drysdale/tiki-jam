// Whitebox pitch: square floor, quadrant lines, low walls, hoops (4 in the corners, or 8 on the edges).
import * as THREE from 'three';
import { config as C } from './config.js';

export const TEAM_COLORS = [0x3b82f6, 0xf97316];
export const TEAM_NAMES = ['BLUE', 'ORANGE'];

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...opts });

export function buildArena(scene) {
  const group = new THREE.Group();
  scene.add(group);
  const S = C.arenaSize, H = S / 2;

  // Floor (4 slightly different greys so quadrants read). Mid-dark so the floor UI pops.
  const quadCols = [0x8f96a0, 0x878e98, 0x8f96a0, 0x878e98];
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz], i) => {
    const q = new THREE.Mesh(new THREE.BoxGeometry(H, 0.2, H), mat(quadCols[i]));
    q.position.set(sx * H / 2, -0.1, sz * H / 2);
    q.receiveShadow = true;
    group.add(q);
  });

  // Quadrant lines + centre circle
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const l1 = new THREE.Mesh(new THREE.BoxGeometry(S, 0.02, 0.08), lineMat);
  const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, S), lineMat);
  l1.position.y = l2.position.y = 0.01;
  group.add(l1, l2);
  const circle = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.0, 48), lineMat);
  circle.rotation.x = -Math.PI / 2; circle.position.y = 0.012;
  group.add(circle);

  // Low walls
  const wallMat = mat(0x5f6670);
  const wallH = 0.6, wallT = 0.3;
  const walls = [
    [S + wallT * 2, wallT, 0, -H - wallT / 2],
    [S + wallT * 2, wallT, 0, H + wallT / 2],
    [wallT, S, -H - wallT / 2, 0],
    [wallT, S, H + wallT / 2, 0],
  ];
  for (const [w, d, x, z] of walls) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), wallMat);
    m.position.set(x, wallH / 2, z);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }

  const hoops = [];
  if (C.hoopLayout === 'corners') {
    // Hoops: one in each corner, set in along the diagonal toward the centre.
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const n = new THREE.Vector3(-sx, 0, -sz).normalize();
      const wallPt = new THREE.Vector3(sx * H, 0, sz * H).addScaledVector(n, C.cornerSetback);
      hoops.push(buildHoop(group, wallPt, n, hoops.length, new THREE.Vector3(sx * H, 0, sz * H)));
    }
    return { group, hoops };
  }
  // Hoops: two per edge, centred on each quadrant's side
  const edges = [
    { n: new THREE.Vector3(0, 0, 1), at: (a) => new THREE.Vector3(a, 0, -H) },  // north wall, faces +z
    { n: new THREE.Vector3(-1, 0, 0), at: (a) => new THREE.Vector3(H, 0, a) },  // east wall
    { n: new THREE.Vector3(0, 0, -1), at: (a) => new THREE.Vector3(-a, 0, H) }, // south wall
    { n: new THREE.Vector3(1, 0, 0), at: (a) => new THREE.Vector3(-H, 0, -a) }, // west wall
  ];
  for (const e of edges) {
    for (const a of [-H / 2, H / 2]) {
      const wallPt = e.at(a);
      hoops.push(buildHoop(group, wallPt, e.n, hoops.length));
    }
  }
  return { group, hoops };
}

function buildHoop(group, wallPt, normal, index, aoAt = wallPt) {
  const g = new THREE.Group();
  const rimPos = wallPt.clone().addScaledVector(normal, C.hoopInset);
  rimPos.y = C.hoopHeight;

  // Just a floating rim + net: no post or backboard (they never had collision anyway)

  // Rim (torus lying flat)
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.4, emissive: 0x000000 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(C.rimRadius, C.rimTube, 10, 32), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.copy(rimPos);
  rim.castShadow = false; // a slanted sun shadow of a floating rim reads as clutter from the iso camera

  // Net (open wire cone)
  const net = new THREE.Mesh(
    new THREE.CylinderGeometry(C.rimRadius, C.rimRadius * 0.6, 0.55, 12, 2, true),
    new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.6 }));
  net.position.copy(rimPos); net.position.y -= 0.3;

  // Steal zone on the floor: always a faint outline; when held, a solid edge + filled disc in the scoring team's colour.
  // Clipped at the arena walls so it never spills outside the pitch.
  const clip = arenaClipPlanes();
  const ring = new THREE.Mesh(new THREE.RingGeometry(C.stealRadius - 0.14, C.stealRadius, 64),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false, clippingPlanes: clip }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(rimPos.x, 0.02, rimPos.z);
  const zone = new THREE.Mesh(new THREE.CircleGeometry(C.stealRadius - 0.14, 64),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, clippingPlanes: clip }));
  zone.rotation.x = -Math.PI / 2;
  zone.position.set(rimPos.x, 0.015, rimPos.z);

  // Fake ambient occlusion: a soft dark radial patch spreading out from the arena corner (edge layout: the wall
  // point behind the hoop), clipped at the walls, so the corners read as slightly shaded. Purely visual.
  const aoR = C.hoopAORadius;
  const ao = new THREE.Mesh(new THREE.PlaneGeometry(aoR * 2, aoR * 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: C.hoopAO, alphaMap: aoTexture(),
      depthWrite: false, clippingPlanes: clip }));
  ao.rotation.x = -Math.PI / 2;
  ao.position.set(aoAt.x, 0.006, aoAt.z);
  ao.visible = C.hoopAO > 0;

  // Light beam from the floor up through the rim (only while held), fading out upward
  const beamH = C.hoopHeight + 1.2;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(C.rimRadius * 0.95, C.rimRadius * 0.95, beamH, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, alphaMap: beamTexture(),
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.position.set(rimPos.x, beamH / 2, rimPos.z);
  beam.visible = false;

  g.add(ao, rim, net, ring, zone, beam);
  group.add(g);

  return {
    index,
    pos: rimPos,
    base: new THREE.Vector3(rimPos.x, 0, rimPos.z),
    normal,
    holding: null,      // team index currently scoring, or null
    holdTime: 0,
    emberT: 0,
    rim, rimMat, net, ring, zone, beam,
  };
}

// World-space planes at the inside faces of the 4 walls (for clipping floor decals to the pitch)
export function arenaClipPlanes() {
  const H = C.arenaSize / 2;
  return [
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), H), new THREE.Plane(new THREE.Vector3(1, 0, 0), H),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), H), new THREE.Plane(new THREE.Vector3(0, 0, 1), H),
  ];
}

// Radial falloff for the fake AO patch (alphaMap reads the green channel): dark centre, smooth fade to 0 at the edge.
let _aoTex = null;
function aoTexture() {
  if (_aoTex) return _aoTex;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  for (let i = 0; i <= 10; i++) { const t = i / 10, v = Math.round(255 * (1 - t) * (1 - t)); grad.addColorStop(t, `rgb(${v},${v},${v})`); }
  g.fillStyle = grad; g.fillRect(0, 0, N, N);
  _aoTex = new THREE.CanvasTexture(c);
  return _aoTex;
}

let _beamTex = null;
function beamTexture() {
  if (_beamTex) return _beamTex;
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 64, 0, 0); // canvas bottom = cylinder bottom
  grad.addColorStop(0, '#fff'); grad.addColorStop(0.55, '#888'); grad.addColorStop(1, '#000');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 64);
  _beamTex = new THREE.CanvasTexture(c);
  return _beamTex;
}

// Per-frame look of a hoop. While a team holds it, everything goes that team's colour:
// glowing rim, coloured spinning net, filled steal zone, a light beam and rising embers.
export function updateHoopVisual(h, t, dt, fx) {
  const holding = h.holding !== null;
  const col = holding ? TEAM_COLORS[h.holding] : 0x000000;
  h.rimMat.emissive.setHex(col);
  // Pulse speeds up as the charge rate ramps: a long-held hoop looks urgent
  const ramp = holding ? Math.min(C.chargeRampMax, 1 + C.chargeRamp * h.holdTime) : 1;
  // The pulse phase is accumulated each frame, so changing the speed only changes how fast it advances.
  // (It used to be sin(t * 10 * ramp): any change in ramp jumped the phase by t * 10 * dRamp, so the pulse
  // jittered at a rate depending on how long the page had been open.)
  h.pulsePhase = holding ? ((h.pulsePhase || 0) + dt * 10 * ramp) % (Math.PI * 2) : 0;
  const pulse = holding ? 0.5 + Math.sin(h.pulsePhase) * 0.5 : 0;
  // Deliberate beam flicker: three incommensurate fast sines read as erratic electric flicker and cost nothing.
  // Its own accumulated phase (seconds × beamFlickerSpeed), so changing the speed never jumps the flicker.
  h.flickPhase = (h.flickPhase || 0) + dt * C.beamFlickerSpeed;
  const fp = h.flickPhase;
  const flick = holding ? 0.5 + 0.5 * (Math.sin(fp * 47) * 0.45 + Math.sin(fp * 31 + 1.7) * 0.35 + Math.sin(fp * 83 + 0.4) * 0.2) : 0;
  const urgency = Math.min(1, (ramp - 1) / Math.max(0.01, C.chargeRampMax - 1));
  h.rimMat.emissiveIntensity = holding ? 0.6 + pulse * 0.8 : 0;
  h.net.material.color.setHex(holding ? col : 0xffffff);
  h.net.material.opacity = holding ? 0.95 : 0.6;
  h.net.rotation.y += holding ? dt * 2 : 0;
  h.ring.material.color.setHex(holding ? col : 0xffffff);
  h.ring.material.opacity = holding ? 0.9 : 0.12;
  h.zone.material.color.setHex(holding ? col : 0xffffff);
  h.zone.material.opacity = holding ? 0.22 + pulse * 0.12 : 0;
  h.beam.visible = holding;
  if (holding) {
    h.beam.material.color.setHex(col);
    // Brightness level 0..1: mostly the fast flicker, plus the slow pulse breathing.
    // The beam sits at beamMax and dims down from it by up to beamDim, so it can never exceed beamMax.
    // Dips get a little deeper the longer the hoop is held (80% of beamDim at first, full beamDim at max ramp).
    const level = 0.25 * pulse + 0.75 * flick;
    const depth = Math.min(1, C.beamDim) * (0.8 + 0.2 * urgency);
    h.beam.material.opacity = Math.min(C.beamMax, C.beamMax * (1 - depth * (1 - level)));
    // Embers drift up from the zone edge
    h.emberT -= dt;
    if (fx && h.emberT <= 0) {
      h.emberT = 0.05 / Math.min(2, ramp);
      const a = Math.random() * Math.PI * 2, r = C.rimRadius * (0.3 + Math.random() * 0.7);
      fx.ember(h.pos.x + Math.cos(a) * r, 0.1, h.pos.z + Math.sin(a) * r, col);
    }
  }
}
