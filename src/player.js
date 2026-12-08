// Tic-tac (capsule) player: accel/decel movement, facing, carry, charge-throw, shove, stun.
import * as THREE from 'three';
import { config as C } from './config.js';
import { TEAM_COLORS } from './arena.js';

function moveToward(v, tx, tz, maxDelta) {
  const dx = tx - v.x, dz = tz - v.z;
  const d = Math.hypot(dx, dz);
  if (d <= maxDelta || d < 1e-6) { v.x = tx; v.z = tz; return; }
  v.x += (dx / d) * maxDelta; v.z += (dz / d) * maxDelta;
}

// Shared soft-glow textures for the ball-carrier aura (white, tinted by material colour)
let AURA_TEX = null;
function auraTextures() {
  if (AURA_TEX) return AURA_TEX;
  const col = document.createElement('canvas'); col.width = 4; col.height = 128;
  let g = col.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 0, 128); // canvas top = column top
  lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.55, 'rgba(255,255,255,0.35)'); lg.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = lg; g.fillRect(0, 0, 4, 128);
  const pool = document.createElement('canvas'); pool.width = pool.height = 128;
  g = pool.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.45, 'rgba(255,255,255,0.7)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  AURA_TEX = { column: new THREE.CanvasTexture(col), pool: new THREE.CanvasTexture(pool) };
  return AURA_TEX;
}

function makeLabel(text, color, size = 1) {
  const cv = document.createElement('canvas');
  const font = 'bold 40px system-ui, sans-serif';
  let g = cv.getContext('2d');
  g.font = font;
  const w = Math.max(128, Math.ceil(g.measureText(text).width + 28));
  cv.width = w; cv.height = 64;
  g = cv.getContext('2d');
  g.font = font;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,0.65)';
  g.strokeText(text, w / 2, 34);
  g.fillStyle = color; g.fillText(text, w / 2, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }));
  s.scale.set(1.3 * (w / 128) * size, 0.65 * size, 1);
  s.renderOrder = 10;
  return s;
}

// Button glyphs shown in on-screen prompts, per controller type.
// img = Kenney Input Prompts icon (CC0, assets/prompts). kind/t/c draw a fallback until the icon has loaded:
// kind: 'key' = keycap, 'btn' = round face button, 'trig' = trigger
export const KEYS = {
  kbm: { throw: { kind: 'key', t: 'CLICK', img: 'mouse_left' }, action: { kind: 'key', t: 'SPACE', img: 'keyboard_space' }, dodge: { kind: 'key', t: 'Q', img: 'keyboard_q' }, intercept: { kind: 'key', t: 'F', img: 'keyboard_f' } },
  kb2: { throw: { kind: 'key', t: 'ENTER', img: 'keyboard_enter' }, action: { kind: 'key', t: 'R-SHIFT', img: 'keyboard_shift' }, dodge: { kind: 'key', t: 'R-CTRL', img: 'keyboard_ctrl' }, intercept: { kind: 'key', t: 'NUM 3', img: 'keyboard_semicolon' } },
  pad: { throw: { kind: 'trig', t: 'RB', img: 'xbox_rb' }, action: { kind: 'btn', t: 'X', c: '#2563eb', img: 'xbox_button_color_x' }, dodge: { kind: 'btn', t: 'X', c: '#2563eb', img: 'xbox_button_color_x' }, intercept: { kind: 'btn', t: 'A', c: '#16a34a', img: 'xbox_button_color_a' } },
};

// Floor indicator layout (radians, floor group's local frame). In the iso view: 45 deg = screen-right,
// 135 = screen-up, 225 = screen-left, 315 = screen-down (front).
// Two layers, never mixed:
//   TEAM layer (inner, team colour only): who you are, who has the ball.
//   STATUS layer (outer, neutral colours): sprint, tackle/dodge readiness, stun, can't-be-tackled.
// The status gauges only use the FRONT half of the circle (from the front round to just past the
// sides), so the tic-tac's body can never hide them in the iso view.
const ARC_LEN = THREE.MathUtils.degToRad(100);
const GAP = THREE.MathUtils.degToRad(8);
const FRONT = Math.PI * 1.75;
const SPRINT_START = FRONT - GAP - ARC_LEN; // full-length track positions
const ACTION_START = FRONT + GAP;
const IMPACT_COLOR = 0xff2a2a; // saturated red, like the hoop team colours
const STATUS_R =[0.88, 1.06];
function setArc(mesh, r0, r1, side, frac) {
  mesh.geometry.dispose();
  const len = ARC_LEN * frac;
  // left / right grow away from the front; 'front' grows out symmetrically from the front point
  const start = side === 'left' ? FRONT - GAP - len : side === 'right' ? FRONT + GAP : FRONT - (len + GAP);
  const span = side === 'front' ? 2 * (len + GAP) : len;
  mesh.geometry = frac > 0.005
    ? new THREE.RingGeometry(r0, r1, Math.max(2, Math.ceil(24 * frac)), 1, start, span)
    : new THREE.BufferGeometry();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// Brush fonts come from Google Fonts (index.html). Canvas text only uses a web font once it has loaded, so load
// them up front and bump fontGen when they arrive, which makes any already-drawn prompt redraw.
const PROMPT_FONTS = ['Knewave', 'Sedgwick Ave Display', 'Permanent Marker'];
let fontGen = 0;
if (typeof document !== 'undefined' && document.fonts) {
  Promise.all(PROMPT_FONTS.map((f) => document.fonts.load(`42px "${f}"`, 'STEAL!'))).then(() => { fontGen++; }, () => {});
}
// Button icons for the prompts, preloaded; fontGen bumps when they're ready so prompts redraw with them.
const ICONS = {};
if (typeof Image !== 'undefined') {
  const names = new Set(Object.values(KEYS).flatMap((d) => Object.values(d).map((k) => k.img)));
  Promise.all([...names].map((n) => new Promise((res) => {
    const im = new Image(); im.onload = () => { ICONS[n] = im; res(); }; im.onerror = res; im.src = `assets/prompts/${n}.png`;
  }))).then(() => { fontGen++; });
}

// Prompt sprite: [button glyph] TEXT, e.g. (X) STEAL!
function makePrompt({ glyph, text }) {
  const H = 72, pad = 10, gap = 12;
  const tf = `${C.promptFont === 'Impact' ? 48 : 42}px "${C.promptFont}", Impact, Haettenschweiler, "Arial Black", sans-serif`, gf = 'bold 32px system-ui, sans-serif';
  const cv = document.createElement('canvas');
  let g = cv.getContext('2d');
  g.font = gf;
  const icon = glyph && ICONS[glyph.img];
  const gw = !glyph ? 0 : icon ? 64 : glyph.kind === 'btn' ? 56 : Math.ceil(g.measureText(glyph.t).width) + 28;
  g.font = tf; g.letterSpacing = '2px';
  const tw = Math.ceil(g.measureText(text).width) + 28; // + slant, extrusion and outline room
  const w = pad * 2 + gw + (glyph ? gap : 0) + tw;
  cv.width = w; cv.height = H;
  g = cv.getContext('2d');
  g.textBaseline = 'middle'; g.textAlign = 'center';
  let x = pad;
  if (glyph) {
    g.font = gf;
    if (icon) { // white Kenney icon over a hard dark drop shadow
      g.save(); g.shadowColor = '#05070d'; g.shadowOffsetX = 3; g.shadowOffsetY = 4; g.shadowBlur = 2;
      g.drawImage(icon, x - 2, H / 2 - 34, 68, 68); g.restore();
    } else if (glyph.kind === 'btn') {
      g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(x + 28, H / 2 + 2, 28, 0, Math.PI * 2); g.fill();
      g.fillStyle = glyph.c; g.beginPath(); g.arc(x + 28, H / 2, 26, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.fillText(glyph.t, x + 28, H / 2 + 1);
    } else {
      const top = glyph.kind === 'trig' ? 18 : 8;
      g.fillStyle = 'rgba(0,0,0,.55)'; roundRect(g, x, 10, gw, H - 18, 8); g.fill();
      g.fillStyle = '#f3f4f6';
      g.beginPath();
      const y0 = 8, y1 = H - 12;
      g.moveTo(x + top, y0); g.arcTo(x + gw, y0, x + gw, y1, top); g.arcTo(x + gw, y1, x, y1, 6);
      g.arcTo(x, y1, x, y0, 6); g.arcTo(x, y0, x + gw, y0, top); g.closePath(); g.fill();
      g.fillStyle = '#111827'; g.fillText(glyph.t, x + gw / 2, (y0 + y1) / 2 + 1);
    }
    x += gw + gap;
  }
  // Fighting-game title style: brush font, slanted, a deep dark extrusion down-right, a thick black outline,
  // a thin white sticker edge around everything, and a fire (or white) top-to-bottom gradient fill.
  g.font = tf; g.letterSpacing = '2px'; g.textAlign = 'left'; g.lineJoin = 'round'; g.miterLimit = 2;
  g.save();
  g.translate(x + 4, H / 2 + 1);
  g.transform(1, 0, -0.12, 1, 0, 0); // slant (brush fonts already lean)
  const D = 6; // extrusion depth (px)
  g.strokeStyle = '#ffffff'; g.lineWidth = 15; // sticker edge
  for (let i = 0; i <= D; i++) g.strokeText(text, i, i);
  g.strokeStyle = '#05070d'; g.fillStyle = '#05070d'; g.lineWidth = 9; // dark extrusion + outline
  for (let i = 0; i <= D; i++) { g.strokeText(text, i, i); g.fillText(text, i, i); }
  const grad = g.createLinearGradient(0, -20, 0, 20);
  if (C.promptColor === 'white') { grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.55, '#ffffff'); grad.addColorStop(1, '#cfd6e4'); }
  else { grad.addColorStop(0, '#fff7a8'); grad.addColorStop(0.3, '#ffd21f'); grad.addColorStop(0.65, '#ff7a12'); grad.addColorStop(1, '#e0140f'); }
  g.fillStyle = grad; g.fillText(text, 0, 0);
  g.restore();
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }));
  const k = 1.25 / H; // world height of the prompt (m)
  s.scale.set(w * k, H * k, 1);
  s.renderOrder = 10;
  return s;
}

export class Player {
  constructor(scene, team, slot) {
    this.team = team;
    this.slot = slot;
    this.controller = null;   // input source: { kind: 'kbm'|'kb2'|'pad'|'bot', ... }
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.facing = new THREE.Vector3(0, 0, 1);
    this.charging = false;
    this.chargeT = 0;
    this.stun = 0;
    this.shoveCD = 0;
    this.dodgeT = 0;          // dodge window remaining (tackles pass through)
    this.dodgeCD = 0;
    this.dodged = 0;          // successful-dodge flash
    this.spin = 0;            // dodge spin animation
    this.escapeT = 0;         // breakaway speed burst after a successful dodge
    this.sprintTank = 1;      // 0..1
    this.sprintEmpty = false; // ran dry: must refill to sprintRestart before sprinting again
    this.sprinting = false;
    this.pickupCD = 0;
    this.squash = 0;
    this.hop = 0;
    this.shoveAnim = 0;
    this.ball = null;         // Ball when carrying

    const col = TEAM_COLORS[team];
    this.root = new THREE.Group();
    const bodyLen = C.playerHeight - C.playerRadius * 2;
    this.body = new THREE.Mesh(new THREE.CapsuleGeometry(C.playerRadius, bodyLen, 6, 16),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.55 }));
    this.body.position.y = C.playerHeight / 2;
    this.body.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3 }));
    visor.position.set(0, C.playerHeight * 0.72, C.playerRadius * 0.85);
    this.bodyPivot = new THREE.Group();
    this.bodyPivot.add(this.body, visor);
    this.root.add(this.bodyPivot);

    this.ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.5, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.02;
    this.root.add(this.ring);
    // Facing arrow: a small team-colour triangle stuck to the outside of the ring, turning with facing
    this.facingPivot = new THREE.Group();
    this.facingPivot.position.y = 0.021;
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(-0.24, -0.58); arrowShape.lineTo(0, -0.86); arrowShape.lineTo(0.24, -0.58); arrowShape.closePath();
    this.arrow = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape), this.ringMat);
    this.arrow.rotation.x = -Math.PI / 2; // lies flat facing up; shape -y -> world +z (forward)
    this.facingPivot.add(this.arrow);
    this.root.add(this.facingPivot);

    // ---- Floor status display around the ring (lies flat; local +x = world +x, local +y = world -z) ----
    this.floor = new THREE.Group();
    this.floor.rotation.x = -Math.PI / 2; this.floor.position.y = 0.025;
    this.root.add(this.floor);
    const flat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    // Ball carrier: a glowing team-colour aura: soft light column around the body + a glow pool on the floor
    const tex = auraTextures();
    const glow = (map, opacity) => new THREE.MeshBasicMaterial({ color: col, map, transparent: true, opacity,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.auraPool = new THREE.Mesh(new THREE.CircleGeometry(1.05, 40), glow(tex.pool, 0.85));
    this.floor.add(this.auraPool);
    const auraH = C.playerHeight * 1.25;
    this.auraColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, auraH, 32, 1, true), glow(tex.column, 0.75));
    this.auraColumn.position.y = auraH / 2;
    this.auraColumn.renderOrder = 2;
    this.root.add(this.auraColumn);
    this.auraPool.visible = this.auraColumn.visible = false;
    // STATUS layer, front half only: left = sprint tank (cyan), right = X readiness (yellow: tackle
    // without the ball, dodge with it). Both hide while stunned.
    const track = (start) => new THREE.Mesh(new THREE.RingGeometry(STATUS_R[0], STATUS_R[1], 16, 1, start, ARC_LEN), flat(0x0b1220, 0.5));
    this.sprintTrack = track(SPRINT_START); this.actionTrack = track(ACTION_START);
    this.sprintArc = new THREE.Mesh(new THREE.BufferGeometry(), flat(0x22d3ee, 1));
    this.actionArc = new THREE.Mesh(new THREE.BufferGeometry(), flat(0xfacc15, 1));
    this.floor.add(this.sprintTrack, this.actionTrack, this.sprintArc, this.actionArc);
    this._sprintFrac = -1; this._actionFrac = -1;
    // Pickup grace (can't be tackled): a small soft white glow patch under you that slams in and fades out
    this.graceMat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: tex.pool, transparent: true, opacity: 0, depthWrite: false });
    this.grace = new THREE.Mesh(new THREE.CircleGeometry(1.75, 40), this.graceMat); // spreads well past the carrier aura
    this.grace.visible = false; this.grace.renderOrder = 3; // drawn over the aura glow
    this.floor.add(this.grace);
    this.gracePop = 0; this.graceMax = 0; this._graceOn = false;

    // Tackled: a saturated red light beam rising around the body (same look as a scoring hoop's beam, fading
    // upward) plus rising red embers. No floor graphics.
    const addGlow = (map, o) => new THREE.MeshBasicMaterial({ color: IMPACT_COLOR, map, transparent: true, opacity: o,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });    const beamH = C.playerHeight * 1.05; // kept shorter than the ball-holder aura column (1.25x) so they don't clash
    this.impactBeamMat = addGlow(tex.column, 0);
    this.impactBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, beamH, 32, 1, true), this.impactBeamMat);
    this.impactBeam.position.y = beamH / 2; this.impactBeam.renderOrder = 2; this.impactBeam.visible = false;
    this.root.add(this.impactBeam);
    this.impactT = 0; this.impactPop = 0; this.impactEmberT = 0;

    this.label = null;
    scene.add(this.root);
  }

  setLabel(text) {
    if (this.label) { this.root.remove(this.label); this.label.material.map.dispose(); }
    const human = text !== 'BOT';
    this.label = makeLabel(text, human ? '#ffffff' : '#cbd5e1');
    this.label.position.y = C.playerHeight + 0.75;
    this.root.add(this.label);
    this.ringMat.opacity = human ? 0.9 : 0.35;
  }

  // Floating hint above the head: { glyph, text } e.g. (X) STEAL!; null hides it
  setPrompt(prompt) {
    const id = prompt ? (prompt.glyph ? prompt.glyph.t : '') + '|' + prompt.text + '|' + C.promptFont + C.promptColor + fontGen : null;
    if (id === this.promptText) return;
    this.promptText = id;
    if (this.prompt) { this.root.remove(this.prompt); this.prompt.material.map.dispose(); this.prompt = null; }
    if (!prompt) return;
    this.prompt = makePrompt(prompt);
    this.prompt.position.y = C.playerHeight + 1.6;
    this.root.add(this.prompt);
  }

  get isHuman() { return this.controller && this.controller.kind !== 'bot'; }
  get power() { return Math.min(1, this.chargeT / C.chargeTime); }

  // One fixed physics step. `input`: { move:{x,z}, aim:{x,z}|null, throwHeld, interactPressed }
  step(dt, input, game) {
    this.shoveCD = Math.max(0, this.shoveCD - dt);
    this.interceptCD = Math.max(0, (this.interceptCD || 0) - dt);
    this.reachT = Math.max(0, (this.reachT || 0) - dt);
    this.pickupCD = Math.max(0, this.pickupCD - dt);
    this.immune = Math.max(0, (this.immune || 0) - dt);
    this.graceT = Math.max(0, (this.graceT || 0) - dt); // pickup grace only (drives the white patch)
    this.fxRef = game.fx;
    this.dodgeCD = Math.max(0, this.dodgeCD - dt);
    this.dodgeT = Math.max(0, this.dodgeT - dt);
    if (!this.ball) this.dodgeT = 0; // the trick is a dribble move: only while carrying
    this.escapeT = Math.max(0, this.escapeT - dt);

    // Sprint: hold to run faster while moving; drains a tank that refills when you're not sprinting
    const moving = Math.hypot(input.move.x, input.move.z) > 0.3;
    const charged = this.charging && this.chargeT > C.tapTime;
    this.sprinting = !!input.sprintHeld && moving && this.stun <= 0 && !charged && !this.sprintEmpty;
    if (C.sprintTime <= 0) this.sprintTank = 1;
    else if (this.sprinting) {
      this.sprintTank -= dt / C.sprintTime;
      if (this.sprintTank <= 0) { this.sprintTank = 0; this.sprintEmpty = true; this.sprinting = false; }
    } else {
      this.sprintTank = Math.min(1, this.sprintTank + dt / Math.max(0.1, C.sprintRecharge));
      if (this.sprintEmpty && this.sprintTank >= C.sprintRestart) this.sprintEmpty = false;
    }
    // Dodge bubbles: round yellow bubbles pop out around you during the dodge and breakaway
    if ((this.dodgeT > 0 || this.escapeT > 0) && game.fx) {
      this.bubbleT = (this.bubbleT || 0) - dt;
      if (this.bubbleT <= 0) { this.bubbleT = this.dodgeT > 0 ? 0.06 : 0.25; game.fx.bubble(this.pos, this.vel.x, this.vel.z); }
    }
    // Dust puffs behind sprinting feet
    if (this.sprinting && game.fx) {
      this.dustT = (this.dustT || 0) - dt;
      if (this.dustT <= 0) { this.dustT = 0.06; game.fx.dust(this.pos, this.vel.x, this.vel.z); }
    }

    if (this.stun > 0) {
      this.stun -= dt;
      moveToward(this.vel, 0, 0, C.decel * 0.6 * dt);
      // A press while stumbling is remembered as a steal attempt (never a tackle) for when you recover
      if (input.interactPressed && !this.ball) this.stealQueued = C.stealBufferTime;
      this.charging = false; this.chargeT = 0;
    } else {
      let mx = input.move.x, mz = input.move.z;
      const ml = Math.hypot(mx, mz);
      if (ml > 1) { mx /= ml; mz /= ml; }
      let speed = C.moveSpeed;
      if (this.ball) speed *= C.carrySpeedMul;
      if (this.charging && this.chargeT > C.tapTime) speed *= C.chargeSpeedMul; // taps don't slow you
      if (this.sprinting) speed *= C.sprintMul;
      if (this.escapeT > 0) speed *= C.dodgeEscapeMul;
      if (ml > 0.08) moveToward(this.vel, mx * speed, mz * speed, C.accel * dt);
      else moveToward(this.vel, 0, 0, C.decel * dt);

      // Facing: explicit aim wins, else movement direction (smoothed)
      const a = input.aim;
      if (a && Math.hypot(a.x, a.z) > 0.2) {
        this.facing.set(a.x, 0, a.z).normalize();
      } else if (ml > 0.15) {
        const t = Math.min(1, 18 * dt);
        this.facing.x += (mx / Math.max(ml, 1e-6) - this.facing.x) * t;
        this.facing.z += (mz / Math.max(ml, 1e-6) - this.facing.z) * t;
        this.facing.normalize();
      }

      // Charge / release
      if (this.ball) {
        if (input.throwHeld) { this.charging = true; this.chargeT += dt; }
        else if (this.charging) {
          game.throwBall(this, this.power, this.chargeT < C.tapTime);
          this.charging = false; this.chargeT = 0;
        }
      } else { this.charging = false; this.chargeT = 0; }

      // X is both tackle/steal and dodge. A press that just won you the ball is the steal, not a dodge.
      const hadBall = !!this.ball;
      if (input.interactPressed) game.interact(this);
      else if (this.stealQueued > 0) { this.stealQueued -= dt; game.interact(this, true); }
      if (input.dodgePressed && hadBall) game.dodge(this, input.move);
      if (input.interceptPressed) game.intercept(this);
      else if (this.interceptQueued > 0) { this.interceptQueued -= dt; game.intercept(this, true); }
    }

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const h = C.arenaSize / 2 - C.playerRadius;
    if (this.pos.x > h) { this.pos.x = h; this.vel.x = Math.min(0, this.vel.x); }
    if (this.pos.x < -h) { this.pos.x = -h; this.vel.x = Math.max(0, this.vel.x); }
    if (this.pos.z > h) { this.pos.z = h; this.vel.z = Math.min(0, this.vel.z); }
    if (this.pos.z < -h) { this.pos.z = -h; this.vel.z = Math.max(0, this.vel.z); }
  }

  // Where the ball sits while carried
  carryPoint(out) {
    const back = this.charging ? -0.15 - 0.2 * this.power : 0.45;
    const up = this.charging ? 1.35 + 0.35 * this.power : 1.0;
    return out.set(this.pos.x + this.facing.x * back, up, this.pos.z + this.facing.z * back);
  }

  render(dtReal, t) {
    this.root.position.copy(this.pos);
    this.hop = Math.max(0, this.hop - dtReal * 4);
    this.root.position.y = Math.sin(this.hop * Math.PI) * 0.5;
    this.bodyPivot.rotation.y = Math.atan2(this.facing.x, this.facing.z);
    this.facingPivot.rotation.y = this.bodyPivot.rotation.y;
    // Lean into movement, wobble when stunned
    const sp = Math.hypot(this.vel.x, this.vel.z);
    const lean = Math.min(0.25, sp * 0.03);
    this.bodyPivot.rotation.x = lean * (this.vel.x * this.facing.x + this.vel.z * this.facing.z) / Math.max(sp, 1e-3);
    // Stagger: a slow, dizzy circular sway that settles as the stun runs out (was a fast jitter)
    const sway = this.stun > 0 ? Math.min(1, this.stun / 0.3) * 0.2 : 0;
    this.bodyPivot.rotation.z = Math.sin(t * 9) * sway;
    this.bodyPivot.rotation.x += Math.cos(t * 9) * sway * 0.6;
    // Squash & stretch
    this.squash *= Math.pow(0.0005, dtReal);
    const chargeSquash = this.charging ? this.power * 0.12 : 0;
    const reach = (this.reachT || 0) > 0 ? -0.35 : 0; // intercept: stretch up to grab
    const s = this.squash + chargeSquash + reach;
    this.bodyPivot.scale.set(1 + s * 0.5, 1 - s * 0.6, 1 + s * 0.5);
    // Shove punch-forward
    this.shoveAnim = Math.max(0, this.shoveAnim - dtReal * 6);
    this.bodyPivot.position.set(this.facing.x * this.shoveAnim * 0.35, 0, this.facing.z * this.shoveAnim * 0.35);

    // Dodge: body spins, ring turns yellow while tackles pass through, and flashes bigger on a successful dodge
    this.spin = Math.max(0, this.spin - dtReal / Math.max(0.05, C.dodgeWindow));
    this.bodyPivot.rotation.y += (1 - this.spin) * (this.spin > 0 ? Math.PI * 2 : 0);
    this.dodged = Math.max(0, this.dodged - dtReal * 3);

    // TEAM layer: the inner ring is always plain team colour (never used for status)
    this.ringMat.color.setHex(TEAM_COLORS[this.team]);
    this.ringMat.opacity = this.ball || this.isHuman ? 1 : 0.75;

    // Can't-be-tackled visuals: dodge bubbles (spawned in update), tackle beam (red), pickup-grace patch (white)
    const dodging = this.dodgeT > 0 || this.escapeT > 0;
    // Tackled: red beam + embers, gone within 0.5 s (fades over its last 0.3 s). impactT counts down on its
    // own, capped by the remaining immunity.
    this.impactT = Math.max(0, Math.min(this.impactT - dtReal, this.immune));
    const impacted = this.impactT > 0 && !dodging;
    this.impactBeam.visible = impacted;
    this.impactPop = Math.max(0, this.impactPop - dtReal * 5);
    if (impacted) {
      const pop = this.impactPop;
      const fade = Math.min(1, this.impactT / 0.3);
      const pulse = 0.5 + Math.sin(t * 10) * 0.5; // same fast pulse as a held hoop
      this.impactBeamMat.opacity = (0.45 + pulse * 0.25 + pop * 0.3) * fade;
      // Embers drift up off the body, like the hoop's
      this.impactEmberT -= dtReal;
      if (this.fxRef && this.impactEmberT <= 0) {
        this.impactEmberT = 0.04;
        const a = Math.random() * Math.PI * 2, r = 0.15 + Math.random() * 0.8;
        this.fxRef.ember(this.pos.x + Math.cos(a) * r, 0.1, this.pos.z + Math.sin(a) * r, IMPACT_COLOR);
      }
    }
    // Pickup grace: soft white patch that slams in (starts big and bright) and fades out over the grace time
    const graceOn = this.graceT > 0 && !impacted && !dodging;
    if (graceOn && !this._graceOn) { this.gracePop = 1; this.graceMax = this.graceT; }
    this._graceOn = graceOn;
    this.grace.visible = graceOn;
    if (graceOn) {
      this.gracePop = Math.max(0, this.gracePop - dtReal * 7);
      const p = this.gracePop;
      this.grace.scale.setScalar(1 + p * p * 0.7);
      this.graceMat.opacity = 0.45 * Math.min(1, this.graceT / Math.max(0.05, this.graceMax)) + p * 0.4;
    }

    // Ball carrier aura: slow, gentle breathing so it reads as alive without being busy
    this.auraPool.visible = this.auraColumn.visible = !!this.ball;
    if (this.ball) {
      const breathe = 0.85 + Math.sin(t * 2.2) * 0.15;
      this.auraColumn.material.opacity = 0.75 * breathe;
      this.auraPool.material.opacity = 0.85 * breathe;
    }

    // STATUS layer. Stunned is shown only by the dizzy sway; the gauges step aside meanwhile
    // (you can't sprint, tackle or dodge while stunned).
    const stunned = this.stun > 0;

    // Sprint tank (left): shown whenever it isn't full, or while sprinting. Grey when run dry.
    const sFrac = C.sprintTime > 0 ? Math.round(this.sprintTank * 50) / 50 : 1;
    const showSprint = !stunned && C.sprintTime > 0 && (this.sprintTank < 0.999 || this.sprinting);
    this.sprintTrack.visible = this.sprintArc.visible = showSprint;
    if (showSprint && sFrac !== this._sprintFrac) { setArc(this.sprintArc, STATUS_R[0], STATUS_R[1], 'left', sFrac); this._sprintFrac = sFrac; }
    this.sprintArc.material.color.setHex(this.sprintEmpty ? 0x64748b : 0x22d3ee);

    // X readiness (right): dodge cooldown with the ball, tackle cooldown without. Fills as it recharges;
    // bright and pulsing = ready. Carriers always see it (dodge timing matters); others only while recharging.
    const cd = this.ball ? this.dodgeCD : this.shoveCD;
    const cdMax = this.ball ? C.dodgeCooldown : Math.max(C.shoveCooldown, this.shoveCDMax || 0);
    if (!this.ball && this.shoveCD > (this.shoveCDMax || 0)) this.shoveCDMax = this.shoveCD; // e.g. the longer lock after being dodged
    if (!this.ball && this.shoveCD <= 0) this.shoveCDMax = 0;
    const aReady = cdMax > 0 ? 1 - Math.min(1, cd / cdMax) : 1;
    const aFrac = Math.round(aReady * 50) / 50;
    const showAction = !stunned && !this.ball && cd > 0 && C.shoveEnabled; // tackle cooldown only (dodge gauge removed)
    this.actionTrack.visible = this.actionArc.visible = showAction;
    if (showAction && aFrac !== this._actionFrac) { setArc(this.actionArc, STATUS_R[0], STATUS_R[1], 'right', aFrac); this._actionFrac = aFrac; }
    this.actionArc.material.color.setHex(cd > 0 ? 0xd4a72c : 0xfacc15);
    this.actionArc.material.opacity = cd > 0 ? 0.6 : 0.8 + Math.sin(t * 8) * 0.2;

    // Sprint lean: tilt further forward
    if (this.sprinting) this.bodyPivot.rotation.x += 0.12;
  }
}
