// Whitebox juice: hit-stop, camera shake, trajectory preview, particle bursts.
import * as THREE from 'three';

const MAX_DASH = 120;
const EMBER_MAX = 400; // pooled ember cubes (one instanced draw call)

// Vertical fade for light beams (opaque at the bottom, clear at the top), used as an alpha map
function makeBeamTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 64, 0, 0);
  grad.addColorStop(0, '#fff'); grad.addColorStop(0.55, '#888'); grad.addColorStop(1, '#000');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.hitStop = 0;
    this.shake = 0;
    this.arcs = new Map();
    this.parts = [];
    this.partGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
  }

  stop(t) { this.hitStop = Math.max(this.hitStop, t); }
  kick(a) { this.shake = Math.max(this.shake, a); }

  // Throw aim preview: a slick flat-colour dashed ribbon with an arrowhead along the flight path, plus a
  // landing marker (filled disc, thin ring, soft light beam) that pulses like a held hoop.
  arc(id, pts, color) {
    let a = this.arcs.get(id);
    if (!a) {
      const g = new THREE.Group();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_DASH * 4 * 3), 3));
      const idx = [];
      for (let i = 0; i < MAX_DASH; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
      geo.setIndex(idx);
      const dashMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, side: THREE.DoubleSide, depthWrite: false });
      const dashes = new THREE.Mesh(geo, dashMat);
      dashes.frustumCulled = false; dashes.renderOrder = 20;
      const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
      const discMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
      const beamMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, alphaMap: this.beamTex ??= makeBeamTexture(),
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.67, 40), ringMat);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40), discMat);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 2.6, 24, 1, true), beamMat);
      ring.rotation.x = disc.rotation.x = -Math.PI / 2;
      ring.position.y = 0.045; disc.position.y = 0.04; beam.position.y = 1.3;
      const marker = new THREE.Group();
      marker.add(disc, ring, beam);
      g.add(dashes, marker);
      g.visible = false;
      this.scene.add(g);
      a = { g, dashes, marker, dashMat, ringMat, discMat, beamMat };
      this.arcs.set(id, a);
    }
    if (!pts || pts.length < 2) { a.g.visible = false; return; }
    const t = performance.now() / 1000;
    // A slick flat-colour ribbon lying face-up along the flight path: dashes that widen slightly toward the
    // landing, ending in a solid arrowhead. The ribbon's width runs sideways (horizontal, perpendicular to the
    // throw direction) so its flat face always points up, like a ramp in the air.
    const dash = 0.42, gap = 0.22, headLen = 0.62;
    const pos = a.dashes.geometry.attributes.position;
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), tip = new THREE.Vector3(), base = new THREE.Vector3();
    const first = pts[0], last = pts[pts.length - 1];
    let hx = last.x - first.x, hz = last.z - first.z;
    const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
    const sx = -hz, sz = hx; // horizontal sideways direction
    const pointAt = (dist, out) => { // distance along the polyline to a position
      let acc = 0;
      for (let i = 1; i < pts.length; i++) {
        const l = pts[i].distanceTo(pts[i - 1]);
        if (acc + l >= dist) { const f = l > 1e-6 ? (dist - acc) / l : 0; return out.lerpVectors(pts[i - 1], pts[i], f); }
        acc += l;
      }
      return out.copy(pts[pts.length - 1]);
    };
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += pts[i].distanceTo(pts[i - 1]);
    const quad = (n, a0, a1, w0, w1) => { // a ribbon segment from a0 to a1 with half-widths w0, w1
      pos.setXYZ(n * 4, a0.x - sx * w0, a0.y, a0.z - sz * w0);
      pos.setXYZ(n * 4 + 1, a0.x + sx * w0, a0.y, a0.z + sz * w0);
      pos.setXYZ(n * 4 + 2, a1.x - sx * w1, a1.y, a1.z - sz * w1);
      pos.setXYZ(n * 4 + 3, a1.x + sx * w1, a1.y, a1.z + sz * w1);
    };
    const bodyEnd = Math.max(0, total - headLen - 0.05);
    let n = 0;
    for (let d = 0; d < bodyEnd && n < MAX_DASH - 1; d += dash + gap) {
      const d1 = Math.min(bodyEnd, d + dash);
      pointAt(d, p0); pointAt(d1, p1);
      quad(n, p0, p1, 0.05 + 0.04 * (d / Math.max(total, 0.01)), 0.05 + 0.04 * (d1 / Math.max(total, 0.01)));
      n++;
    }
    // Arrowhead: a triangle (two of the quad's corners collapse to the tip) pointing along the flight path
    pointAt(total, tip); pointAt(Math.max(0, total - headLen), base);
    const hw = 0.19;
    pos.setXYZ(n * 4, base.x - sx * hw, base.y, base.z - sz * hw);
    pos.setXYZ(n * 4 + 1, base.x + sx * hw, base.y, base.z + sz * hw);
    pos.setXYZ(n * 4 + 2, tip.x, tip.y, tip.z);
    pos.setXYZ(n * 4 + 3, tip.x, tip.y, tip.z);
    n++;
    pos.needsUpdate = true;
    a.dashes.geometry.setDrawRange(0, n * 6);
    a.dashMat.color.setHex(color);    // Landing marker pulses like a held hoop
    const land = pts[pts.length - 1], pulse = 0.5 + Math.sin(t * 10) * 0.5;
    a.marker.position.set(land.x, 0, land.z);
    a.marker.scale.set(1 + pulse * 0.08, 1, 1 + pulse * 0.08);
    for (const m of [a.ringMat, a.discMat, a.beamMat]) m.color.setHex(color);
    a.discMat.opacity = 0.25 + pulse * 0.12;
    a.beamMat.opacity = 0.14 + pulse * 0.08;
    a.g.visible = true;
  }
  burst(pos, color, n = 14, speed = 6) {
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.partGeo, mat);
      m.position.copy(pos);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.4, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.5));
      this.scene.add(m);
      this.parts.push({ m, v, life: 0.5 + Math.random() * 0.3 });
    }
  }

  // One small dust puff kicked up behind a sprinting player
  dust(pos, vx, vz) {
    if (!this.dustMat) this.dustMat = new THREE.MeshBasicMaterial({ color: 0xe5e7eb });
    const m = new THREE.Mesh(this.partGeo, this.dustMat);
    m.position.set(pos.x + (Math.random() - 0.5) * 0.3, 0.1, pos.z + (Math.random() - 0.5) * 0.3);
    const v = new THREE.Vector3(-vx * 0.15 + (Math.random() - 0.5), 1.5 + Math.random(), -vz * 0.15 + (Math.random() - 0.5));
    this.scene.add(m);
    this.parts.push({ m, v, life: 0.3 + Math.random() * 0.1 });
  }

  // One round yellow bubble for the dodge: bigger and rounder than sprint dust, spawned around the body,
  // drifts out sideways and floats up slowly (no gravity), swelling then popping.
  bubble(pos, vx, vz) {
    if (!this.bubbleMat) {
      this.bubbleGeo = new THREE.SphereGeometry(1, 12, 8);
      this.bubbleMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.85, depthWrite: false });
    }
    const m = new THREE.Mesh(this.bubbleGeo, this.bubbleMat);
    const a = Math.random() * Math.PI * 2, r = 0.4 + Math.random() * 0.6;
    m.position.set(pos.x + Math.cos(a) * r, 0.15 + Math.random() * 0.6, pos.z + Math.sin(a) * r);
    const size = 0.06 + Math.random() * 0.08;
    const v = new THREE.Vector3(Math.cos(a) * 0.8 - vx * 0.1, 0.6 + Math.random() * 0.6, Math.sin(a) * 0.8 - vz * 0.1);
    this.scene.add(m);
    this.parts.push({ m, v, life: 0.55 + Math.random() * 0.25, life0: 0.8, bubble: true, size });
  }

  // One glowing ember that floats upward (no gravity), used by scoring hoops and the tackle beam.
  // Same look as before (small additive 3D cubes in the given colour), but all embers are instances of one
  // InstancedMesh, so any number of them is a single draw call. Dead embers are scaled to zero (no pixels).
  ember(x, y, z, color) {
    const E = this.embers ??= this.makeEmberPool();
    const i = E.head; E.head = (E.head + 1) % EMBER_MAX;
    E.p[i * 3] = x; E.p[i * 3 + 1] = y; E.p[i * 3 + 2] = z;
    E.vel[i * 3] = (Math.random() - 0.5) * 0.4; E.vel[i * 3 + 1] = 2.2 + Math.random() * 1.5; E.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
    E.life[i] = 0.7 + Math.random() * 0.4;
    E.mesh.setColorAt(i, E.c.setHex(color));
    E.mesh.instanceColor.needsUpdate = true;
  }

  makeEmberPool() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.InstancedMesh(this.partGeo, mat, EMBER_MAX);
    mesh.frustumCulled = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const c = new THREE.Color(0xffffff);
    for (let i = 0; i < EMBER_MAX; i++) { mesh.setMatrixAt(i, zero); mesh.setColorAt(i, c); }
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    this.scene.add(mesh);
    return { mesh, c, m: new THREE.Matrix4(), zero, p: new Float32Array(EMBER_MAX * 3), vel: new Float32Array(EMBER_MAX * 3), life: new Float32Array(EMBER_MAX), head: 0 };
  }

  stepEmbers(dt) {
    const E = this.embers; if (!E) return;
    let any = false;
    for (let i = 0; i < EMBER_MAX; i++) {
      if (E.life[i] <= 0) continue;
      any = true;
      E.life[i] -= dt;
      if (E.life[i] <= 0) { E.mesh.setMatrixAt(i, E.zero); continue; }
      const j = i * 3;
      E.p[j] += E.vel[j] * dt; E.p[j + 1] += E.vel[j + 1] * dt; E.p[j + 2] += E.vel[j + 2] * dt;
      const s = Math.max(0.01, Math.min(1, E.life[i] * 1.5)); // shrink away, as the old per-mesh embers did
      E.mesh.setMatrixAt(i, E.m.makeScale(s, s, s).setPosition(E.p[j], E.p[j + 1], E.p[j + 2]));
    }
    if (any) E.mesh.instanceMatrix.needsUpdate = true;
  }
  // Expanding floor ring + flash disc for the score explosion
  shockwave(pos, color, radius, clippingPlanes = null) {
    this.waves ??= [];
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, clippingPlanes }));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 64),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, clippingPlanes }));
    for (const m of [ring, disc]) { m.rotation.x = -Math.PI / 2; m.position.set(pos.x, 0.04, pos.z); this.scene.add(m); }
    this.waves.push({ ring, disc, radius, t: 0, dur: 0.35 });
  }

  update(dt, camera, camBase) {
    (this.camDir ??= new THREE.Vector3()); camera.getWorldDirection(this.camDir);
    if (this.waves) for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.t += dt;
      const k = Math.min(1, w.t / w.dur), ease = 1 - (1 - k) * (1 - k);
      const r = 0.3 + (w.radius - 0.3) * ease;
      w.ring.scale.setScalar(r); w.disc.scale.setScalar(r);
      w.ring.material.opacity = 1 - k * k;
      w.disc.material.opacity = 0.5 * (1 - k);
      if (k >= 1) {
        for (const m of [w.ring, w.disc]) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
        this.waves.splice(i, 1);
      }
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.bubble) {
        p.m.position.addScaledVector(p.v, dt);
        p.v.multiplyScalar(Math.pow(0.35, dt)); // drifts to a stop
        const k = Math.max(0, p.life) / 0.8;     // 1 → 0
        // swell in quickly, then shrink away as it pops
        p.m.scale.setScalar(Math.max(0.001, p.size * Math.min(1, (1 - k) * 8) * Math.min(1, k * 3.5)));
        if (p.life <= 0) { this.scene.remove(p.m); this.parts.splice(i, 1); }
        continue;
      }
      p.v.y -= 20 * dt;
      p.m.position.addScaledVector(p.v, dt);
      if (p.m.position.y < 0.06) { p.m.position.y = 0.06; p.v.y *= -0.4; p.v.x *= 0.7; p.v.z *= 0.7; }
      p.m.scale.setScalar(Math.max(0.01, p.life * 2));
      if (p.life <= 0) { this.scene.remove(p.m); this.parts.splice(i, 1); }
    }
    this.stepEmbers(dt);
    this.shake = Math.max(0, this.shake - dt * 1.8);
    const s = this.shake * this.shake;
    camera.position.set(camBase.x + (Math.random() - 0.5) * s, camBase.y + (Math.random() - 0.5) * s, camBase.z + (Math.random() - 0.5) * s);
  }

  clear() {
    for (const p of this.parts) this.scene.remove(p.m);
    this.parts.length = 0;
    if (this.embers) { const E = this.embers; E.life.fill(0); for (let i = 0; i < EMBER_MAX; i++) E.mesh.setMatrixAt(i, E.zero); E.mesh.instanceMatrix.needsUpdate = true; }
    if (this.waves) { for (const w of this.waves) this.scene.remove(w.ring, w.disc); this.waves.length = 0; }
    for (const a of this.arcs.values()) this.scene.remove(a.g);
    this.arcs.clear();
  }
}
