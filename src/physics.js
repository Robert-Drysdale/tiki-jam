// Deterministic, hand-tuned physics. No engine: everything here is plain maths
// so it ports straight to Unreal C++/Blueprint with identical feel.
import * as THREE from 'three';
import { config as C } from './config.js';

export const FIXED_DT = 1 / 120;

const _prev = new THREE.Vector3();

// Launch velocity for a throw. dir is a unit XZ vector.
export function throwVelocity(dir, power, inheritVel, out = new THREE.Vector3()) {
  const speed = THREE.MathUtils.lerp(C.throwMinSpeed, C.throwMaxSpeed, power);
  const ang = THREE.MathUtils.degToRad(C.throwAngle + C.throwAngleBonus * power);
  const h = Math.cos(ang) * speed;
  out.set(dir.x * h, Math.sin(ang) * speed, dir.z * h);
  if (inheritVel) { out.x += inheritVel.x * C.inheritVelocity; out.z += inheritVel.z * C.inheritVelocity; }
  return out;
}

// One fixed step of free-ball physics. Returns { scored: hoop|null, impact: number }.
export function stepBall(ball, dt, hoops) {
  const r = C.ballRadius;
  const p = ball.pos, v = ball.vel;
  _prev.copy(p);
  let impact = 0;

  v.y -= C.gravity * dt;
  const k = Math.max(0, 1 - C.airDrag * dt);
  v.multiplyScalar(k);
  p.addScaledVector(v, dt);

  // Ground
  if (p.y < r) {
    p.y = r;
    if (v.y < 0) {
      impact = -v.y;
      v.y = impact > 1.0 ? impact * C.restitution : 0;
    }
  }
  if (p.y <= r + 1e-4 && v.y === 0) {
    const f = Math.max(0, 1 - C.groundFriction * dt);
    v.x *= f; v.z *= f;
  }

  // Walls (infinitely tall, invisible above the low visible wall)
  const h = C.arenaSize / 2 - r;
  if (p.x > h) { p.x = h; if (v.x > 0) { impact = Math.max(impact, v.x); v.x = -v.x * C.wallRestitution; } }
  if (p.x < -h) { p.x = -h; if (v.x < 0) { impact = Math.max(impact, -v.x); v.x = -v.x * C.wallRestitution; } }
  if (p.z > h) { p.z = h; if (v.z > 0) { impact = Math.max(impact, v.z); v.z = -v.z * C.wallRestitution; } }
  if (p.z < -h) { p.z = -h; if (v.z < 0) { impact = Math.max(impact, -v.z); v.z = -v.z * C.wallRestitution; } }

  // Rims + score check
  let scored = null;
  for (const hoop of hoops) {
    impact = Math.max(impact, collideRim(ball, hoop));
    if (!scored && _prev.y >= hoop.pos.y && p.y < hoop.pos.y && v.y < 0) {
      const t = (_prev.y - hoop.pos.y) / (_prev.y - p.y);
      const x = _prev.x + (p.x - _prev.x) * t;
      const z = _prev.z + (p.z - _prev.z) * t;
      if (Math.hypot(x - hoop.pos.x, z - hoop.pos.z) < C.rimRadius - r * 0.4) scored = hoop;
    }
  }
  return { scored, impact };
}

// Ball vs torus rim: closest point on the rim circle, push out, reflect.
function collideRim(ball, hoop) {
  const p = ball.pos, v = ball.vel, c = hoop.pos;
  const dx = p.x - c.x, dz = p.z - c.z;
  const dh = Math.hypot(dx, dz);
  if (dh < 1e-5) return 0;
  const qx = c.x + (dx / dh) * C.rimRadius, qz = c.z + (dz / dh) * C.rimRadius, qy = c.y;
  let nx = p.x - qx, ny = p.y - qy, nz = p.z - qz;
  const d = Math.hypot(nx, ny, nz);
  const minD = C.ballRadius + C.rimTube;
  if (d >= minD || d < 1e-6) return 0;
  nx /= d; ny /= d; nz /= d;
  p.set(qx + nx * minD, qy + ny * minD, qz + nz * minD);
  const vn = v.x * nx + v.y * ny + v.z * nz;
  if (vn < 0) {
    const j = (1 + C.rimRestitution) * vn;
    v.x -= j * nx; v.y -= j * ny; v.z -= j * nz;
    return -vn;
  }
  return 0;
}

// Trajectory preview points (free flight, ground/walls stop it).
export function simulateArc(p0, v0, maxT = 2.0, dt = 1 / 60) {
  const pts = [];
  const p = p0.clone(), v = v0.clone();
  const h = C.arenaSize / 2 - C.ballRadius;
  for (let t = 0; t < maxT; t += dt) {
    pts.push(p.clone());
    v.y -= C.gravity * dt;
    v.multiplyScalar(Math.max(0, 1 - C.airDrag * dt));
    p.addScaledVector(v, dt);
    if (p.y < C.ballRadius || Math.abs(p.x) > h || Math.abs(p.z) > h) { pts.push(p.clone()); break; }
  }
  return pts;
}

// Horizontal distance travelled when the ball comes DOWN through height targetY (-1 if it never gets there).
function descentDistance(p0, v0, targetY, dt = 1 / 240) {
  const p = p0.clone(), v = v0.clone();
  let prevY = p.y;
  for (let t = 0; t < 4; t += dt) {
    v.y -= C.gravity * dt;
    v.multiplyScalar(Math.max(0, 1 - C.airDrag * dt));
    p.addScaledVector(v, dt);
    if (v.y < 0 && prevY >= targetY && p.y < targetY) return Math.hypot(p.x - p0.x, p.z - p0.z);
    if (v.y < 0 && p.y < targetY) return -1;
    prevY = p.y;
  }
  return -1;
}

// Shooting range for a standing throw from release height 1.6 into a rim at height targetY:
// { min, max } horizontal distances that some power in 0..1 can drop the ball through. Recomputed
// only when the relevant settings change, so bots adapt to any hoop height / throw tuning.
let _rangeKey = '', _range = null;
export function shotRange(targetY) {
  const key = [targetY, C.gravity, C.airDrag, C.throwMinSpeed, C.throwMaxSpeed, C.throwAngle, C.throwAngleBonus].join('|');
  if (key === _rangeKey) return _range;
  const p0 = new THREE.Vector3(0, 1.6, 0), dir = new THREE.Vector3(1, 0, 0), v = new THREE.Vector3();
  const reach = (pw) => descentDistance(p0, throwVelocity(dir, pw, null, v), targetY);
  const max = reach(1);
  let min = reach(0);
  if (min < 0 && max >= 0) {
    // Low power can't get up to the rim: find the weakest throw that does
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (reach(m) < 0) lo = m; else hi = m; }
    min = reach(hi);
  }
  // Descent angle (degrees below horizontal) through the rim at each makeable distance.
  // Flat arcs (high hoop, ball crossing near its apex) clip the rim; steep ones drop in.
  const samples = [];
  for (let pw = 0; pw <= 1.0001; pw += 0.05) {
    const r = descentInfo(p0, throwVelocity(dir, pw, null, v), targetY);
    if (r) samples.push(r);
  }
  const angleAt = (d) => {
    if (!samples.length) return 0;
    let best = samples[0];
    for (const s of samples) if (Math.abs(s.dist - d) < Math.abs(best.dist - d)) best = s;
    return best.angle;
  };
  _range = max < 0 ? { min: Infinity, max: -Infinity, samples, angleAt }
    : { min: Math.max(0, min), max, samples, angleAt, maxAngle: Math.max(...samples.map((s) => s.angle)) };
  _rangeKey = key;
  return _range;
}

function descentInfo(p0, v0, targetY, dt = 1 / 240) {
  const p = p0.clone(), v = v0.clone();
  let prevY = p.y;
  for (let t = 0; t < 4; t += dt) {
    v.y -= C.gravity * dt;
    v.multiplyScalar(Math.max(0, 1 - C.airDrag * dt));
    p.addScaledVector(v, dt);
    if (v.y < 0 && prevY >= targetY && p.y < targetY) {
      return { dist: Math.hypot(p.x - p0.x, p.z - p0.z), angle: Math.atan2(-v.y, Math.hypot(v.x, v.z)) * 180 / Math.PI };
    }
    if (v.y < 0 && p.y < targetY) return null;
    prevY = p.y;
  }
  return null;
}

// Binary-search the power (0..1) that drops the ball through `target`. null if out of range.
export function solvePower(releasePos, target, inheritVel) {
  const dir = new THREE.Vector3(target.x - releasePos.x, 0, target.z - releasePos.z);
  const D = dir.length();
  dir.normalize();
  const v = new THREE.Vector3();
  const reach = (pw) => descentDistance(releasePos, throwVelocity(dir, pw, inheritVel, v), target.y);
  if (reach(1) < D) return null;
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    const d = reach(mid);
    if (d < 0 || d < D) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
