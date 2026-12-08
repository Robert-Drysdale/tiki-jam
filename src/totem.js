// The hoop: a single faceted stone cylinder with a scowling face carved into its top half,
// big rounded shoulders, and two big paddle hands that ARE the net: open and waiting to catch,
// then they slide in and wrap their fingers round the ball.
// Built in the hoop-local frame: origin = ball catch point, +z = into the pitch, y up.
// Visual only; scoring/bounces still use rimRadius in physics.js.
import * as THREE from 'three';
import { stone, mesh, jitter } from './tiki.js';

export const TOTEM_STONE = 0x6b7280; // the old hoop-post grey
export const TOTEM_DARK = 0x3a3f4a;  // deeper grey for the mouth recess and carved grooves

const R = 0.78;                          // body radius (before BODY_S)
const TOP = 1.7;                         // flat top above the catch point (before BODY_S)
const BODY_S = 1.75;                     // whole stone body scaled up so it reads squat and chunky
const HAND_S = 1.75;                   // hands: big, but still sized to wrap the ball
const BALL_DY = -0.28;                   // held ball sits this far below the catch point
const HAND_DY = BALL_DY - 0.3;           // hands cradle the ball from below/sides so its top stays visible
const HAND_DZ = -0.1;
const HX_OPEN = 1.45;                   // open hands spread out in front of the shoulders
const HX_CLOSED = 0.25 + 0.065 * HAND_S; // palms touching the ball
const _Y = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();

// Put a feature on the cylinder's surface: `ang` radians round from the front, `out` proud of it.
function onFace(m, ang, y, out = 0) {
  const pivot = new THREE.Group();
  pivot.rotation.y = ang;
  m.position.set(m.position.x, y, R + out);
  pivot.add(m);
  return pivot;
}

// A carved band that hugs the cylinder (lips, brow ridge), centred on the face.
function arcBand(radius, tube, arc, material, seed) {
  const geo = new THREE.TorusGeometry(radius, tube, 3, 10, arc);
  geo.rotateX(Math.PI / 2);
  geo.rotateY(arc / 2 - Math.PI / 2);
  return mesh(jitter(geo, tube * 0.15, seed), material);
}

// A blocky jointed digit. along 'z' (fingers) curls about y; along 'y' (thumb) curls about z.
function makeDigit(lens, w, h, bend, along, axis, material, seed) {
  const pivot = new THREE.Group();
  let parent = pivot;
  lens.forEach((len, i) => {
    const geo = along === 'z' ? new THREE.BoxGeometry(w, h, len + 0.03) : new THREE.BoxGeometry(w, len + 0.03, h);
    const m = mesh(jitter(geo, 0.012, seed + i), material);
    if (along === 'z') m.position.z = len / 2; else m.position.y = len / 2;
    parent.add(m);
    if (i < lens.length - 1) {
      const k = new THREE.Group();
      if (along === 'z') k.position.z = len; else k.position.y = len;
      k.rotation[axis] = bend;
      parent.add(k);
      parent = k;
    }
    w *= 0.92; h *= 0.92;
  });
  return pivot;
}

// Big carved face on the front of the cylinder (local to the body centre).
function buildFace(body, dark, eyeMat, seed) {
  const g = new THREE.Group();

  // Groove under the flat top
  const groove = mesh(new THREE.TorusGeometry(R + 0.005, 0.025, 3, 14), dark, 0, TOP - 0.17, 0);
  groove.rotation.x = Math.PI / 2;
  g.add(groove);

  // Forehead diamond
  const dia = mesh(new THREE.OctahedronGeometry(0.25, 0), body);
  dia.scale.set(1, 1.1, 0.5);
  g.add(onFace(dia, 0, 1.3, 0));

  for (const sx of [-1, 1]) {
    // Heavy angular brow slab, outer end higher (scowl)
    const brow = mesh(jitter(new THREE.BoxGeometry(0.52, 0.24, 0.3, 2, 1, 1), 0.025, seed + sx), body);
    brow.rotation.z = -sx * 0.26;
    g.add(onFace(brow, sx * 0.33, 1.02, 0.03));

    // Big round eye: raised ring, dark socket, stone dome (glows team colour while charging)
    const ring = mesh(new THREE.TorusGeometry(0.2, 0.07, 4, 9), body);
    const socket = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.04, 9), dark);
    socket.rotation.x = Math.PI / 2;
    socket.position.z = -0.02;
    const dome = mesh(new THREE.IcosahedronGeometry(0.14, 0), eyeMat);
    dome.scale.z = 0.6;
    g.add(onFace(ring, sx * 0.36, 0.76, 0.02), onFace(socket, sx * 0.36, 0.76, 0), onFace(dome, sx * 0.36, 0.76, 0.03));

    // Cheek lumps
    const cheek = mesh(new THREE.IcosahedronGeometry(0.17, 0), body);
    cheek.scale.set(1.1, 0.9, 0.8);
    g.add(onFace(cheek, sx * 0.5, 0.46, 0));
  }

  // Long wedge nose + wide nostril bulb
  const nose = mesh(new THREE.CylinderGeometry(0.09, 0.22, 0.6, 4), body);
  nose.rotation.x = -0.16;
  g.add(onFace(nose, 0, 0.7, 0.08));
  const bulb = mesh(new THREE.IcosahedronGeometry(0.17, 0), body);
  bulb.scale.set(1.7, 0.85, 1);
  g.add(onFace(bulb, 0, 0.42, 0.1));

  // Mouth: thick upper lip, dark recess with fangs, lower lip, V chevron chin
  const upper = arcBand(R + 0.05, 0.14, 1.45, body, seed + 7);
  upper.position.y = 0.18;
  upper.scale.y = 0.85;
  const recess = arcBand(R - 0.02, 0.12, 1.15, dark, seed + 8);
  recess.position.y = 0.0;
  const lower = arcBand(R + 0.03, 0.11, 1.25, body, seed + 9);
  lower.position.y = -0.17;
  g.add(upper, recess, lower);
  for (const [a, down] of [[-0.36, true], [-0.12, true], [0.12, true], [0.36, true], [-0.24, false], [0.24, false]]) {
    const t = mesh(new THREE.ConeGeometry(0.065, 0.16, 4), body);
    if (down) t.rotation.x = Math.PI;
    g.add(onFace(t, a, down ? 0.04 : -0.06, 0.0));
  }
  for (const [ang, y, sc] of [[0, -0.42, 1], [0, -0.6, 0.7]]) {
    for (const sx of [-1, 1]) {
      const v = mesh(jitter(new THREE.BoxGeometry(0.36 * sc, 0.12, 0.14), 0.01, seed + 11), body);
      v.rotation.z = sx * 0.55;
      v.position.x = sx * 0.12 * sc;
      g.add(onFace(v, ang, y, 0.01));
    }
  }
  return g;
}

export function buildTotemStatue(hoopHeight, seed = 1, ghost = false) {
  const root = new THREE.Group();
  const body = stone(TOTEM_STONE, true);
  const handMat = stone(TOTEM_STONE, true);                          // own instance per hoop
  const dark = stone(TOTEM_DARK, true);
  const glowMat = stone(TOTEM_STONE, true, { emissive: 0x000000 });  // eye domes glow when charging
  if (ghost) {
    // Seen from behind and in front of the pitch: see-through stone, hands stay solid (they hold the ball)
    for (const m of [body, dark, glowMat]) Object.assign(m, { transparent: true, opacity: 0.22, depthWrite: false });
  }
  const zc = -(R * BODY_S + 0.62);                                   // body centre: front sits just behind the wall

  // ---------------- One continuous stone cylinder, floor to flat top ----------------
  const fig = new THREE.Group();
  fig.position.set(0, 0, zc);
  fig.scale.setScalar(BODY_S);
  root.add(fig);
  const H = TOP + hoopHeight / BODY_S;                               // reaches the floor after scaling
  fig.add(mesh(jitter(new THREE.CylinderGeometry(R, R * 1.03, H, 12, 10), 0.04, seed), body, 0, TOP - H / 2, 0));
  fig.add(mesh(jitter(new THREE.CylinderGeometry(R * 1.01, R * 1.01, 0.1, 12, 1), 0.01, seed + 1), body, 0, TOP - 0.05, 0));
  fig.add(buildFace(body, dark, glowMat, seed));

  // ---------------- Shoulders, arms and the big paddle hands ----------------
  const hands = [], digits = [], arms = [];
  for (const sx of [-1, 1]) {
    const S = new THREE.Vector3(sx * (R + 0.02) * BODY_S, -0.12 * BODY_S, zc + 0.2 * BODY_S);
    const shoulder = mesh(jitter(new THREE.IcosahedronGeometry(0.42 * BODY_S, 1), 0.05, seed + sx), body, S.x, S.y, S.z);
    shoulder.scale.set(0.85, 1.0, 1);
    root.add(shoulder);
    const arm = mesh(new THREE.CylinderGeometry(0.24, 0.3, 1, 7), handMat);    // short, chunky forearm
    root.add(arm);
    arms.push({ mesh: arm, S, sx });

    const hand = new THREE.Group();
    hand.position.set(sx * HX_OPEN, HAND_DY, HAND_DZ);
    hand.scale.set(-sx * HAND_S, HAND_S, HAND_S); // local +x always points toward the ball

    // Thick faceted palm plate (palm faces +x, the ball) and a wrist heel
    const palm = mesh(jitter(new THREE.BoxGeometry(0.22, 0.5, 0.44, 2, 2, 2), 0.035, seed + 20 + sx), handMat, -0.05, 0, -0.03);
    const heel = mesh(jitter(new THREE.IcosahedronGeometry(0.2, 1), 0.02, seed + 22), handMat, -0.08, -0.1, -0.22);
    hand.add(palm, heel);

    // Four fat, blocky fingers packed up the front edge, curling in round the ball
    [0.18, 0.06, -0.06, -0.18].forEach((y, i) => {
      const k = [0.9, 1.05, 1, 0.85][i];
      const f = makeDigit([0.18 * k, 0.15 * k], 0.19, 0.135, 0.55, 'z', 'y', handMat, seed + 30 + i);
      f.position.set(-0.03, y, 0.17);
      f.userData = { axis: 'y', open: 0.1, closed: 0.6, wig: 1 };
      hand.add(f);
      digits.push(f);
    });
    // Stubby thumb on top with a knuckle knob, folding over the ball
    const thumb = makeDigit([0.15, 0.12], 0.19, 0.19, -0.4, 'y', 'z', handMat, seed + 40);
    thumb.position.set(-0.03, 0.23, -0.04);
    thumb.userData = { axis: 'z', open: 0.25, closed: -0.3, wig: -1 };
    hand.add(thumb);
    digits.push(thumb);

    root.add(hand);
    hands.push({ g: hand, sx });
  }

  // curl 0 = open and waiting, 1 = gripping the ball
  const W = new THREE.Vector3();
  function setCurl(c, wiggle = 0) {
    const hx = THREE.MathUtils.lerp(HX_OPEN, HX_CLOSED, c);
    for (const hd of hands) {
      hd.g.position.x = hd.sx * hx;
      hd.g.rotation.y = hd.sx * 0.65 * (1 - c);   // open: palms turned out toward the pitch; closed: facing the ball
    }
    for (const f of digits) {
      const u = f.userData;
      f.rotation[u.axis] = u.open + (u.closed - u.open) * c + wiggle * u.wig;
    }
    for (const a of arms) {
      W.set(a.sx * (hx + 0.1 * HAND_S), HAND_DY - 0.08, HAND_DZ - 0.3 * HAND_S);
      _d.copy(W).sub(a.S);
      const len = _d.length();
      a.mesh.position.copy(a.S).add(W).multiplyScalar(0.5);
      a.mesh.scale.set(1, len, 1);
      a.mesh.quaternion.setFromUnitVectors(_Y, _d.normalize());
    }
  }
  setCurl(0);

  return { root, glowMat, handMat, setCurl };
}
