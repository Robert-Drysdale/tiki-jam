// Input sources: keyboard+mouse (P1), second keyboard (arrows), up to 4 gamepads.
// Movement is camera-relative so "up" on the stick is "up" on screen in the iso view.
import * as THREE from 'three';

const DEAD = 0.2;
const dz = (v) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.prevKeys = new Set();
    this.mouseNdc = new THREE.Vector2();
    this.mouseButtons = 0;
    this.prevMouse = 0;
    this.mouseGround = new THREE.Vector3();
    this.mouseActive = false;
    this.padPrev = {};
    this.screenUp = new THREE.Vector3(-1, 0, -1).normalize();
    this.screenRight = new THREE.Vector3(1, 0, -1).normalize();
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this.lastDevice = 'kbm';   // 'kbm' | 'pad': what the player touched most recently (drives prompt glyphs online)
    this.kbmT = 0; this.padT = 0;
    addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return; // typing a name / room code in the menu
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F1', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.kbmT = performance.now();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouseButtons = 0; });
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouseNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.mouseActive = true;
      this.kbmT = performance.now();
    });
    canvas.addEventListener('mousedown', (e) => { this.mouseButtons = e.buttons; e.preventDefault(); });
    addEventListener('mouseup', (e) => { this.mouseButtons = e.buttons; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  pressed(code) { return this.keys.has(code) && !this.prevKeys.has(code); }
  down(code) { return this.keys.has(code); }

  setCamera(camera) {
    const f = new THREE.Vector3();
    camera.getWorldDirection(f);
    f.y = 0; f.normalize();
    this.screenUp.copy(f);
    this.screenRight.set(-f.z, 0, f.x);
    this.camera = camera;
  }

  // Convert screen-space stick (x right, y up) into world XZ
  toWorld(sx, sy) {
    return {
      x: this.screenRight.x * sx + this.screenUp.x * sy,
      z: this.screenRight.z * sx + this.screenUp.z * sy,
    };
  }

  // Called once per rendered frame. Returns per-source input snapshots.
  poll() {
    if (this.camera) {
      this.ray.setFromCamera(this.mouseNdc, this.camera);
      this.ray.ray.intersectPlane(this.plane, this.mouseGround);
    }
    const out = {};
    const k = (c) => this.keys.has(c);

    // P1: WASD + mouse
    {
      const sx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
      const sy = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
      const lmb = (this.mouseButtons & 1) !== 0;
      const rmb = (this.mouseButtons & 2) !== 0;
      const prevR = (this.prevMouse & 2) !== 0;
      out.kbm = {
        move: this.toWorld(sx, sy),
        aimPoint: this.mouseActive ? this.mouseGround.clone() : null,
        throwHeld: lmb || k('KeyJ'),
        interactPressed: (rmb && !prevR) || this.pressed('KeyE') || this.pressed('Space') || this.pressed('KeyK'),
        dodgePressed: this.pressed('KeyQ') || this.pressed('KeyL'),
        interceptPressed: this.pressed('KeyF') || this.pressed('KeyU'),
        sprintHeld: k('ShiftLeft') || k('KeyI'),
        // Joins only on gameplay keys: not H/R/P/F1, and not mouse clicks (clicking to focus the window
        // shouldn't add an idle keyboard player)
        anyPressed: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyJ', 'KeyE', 'KeyK', 'Space'].some((c) => this.pressed(c)),
      };
    }
    // P2 keyboard: arrows, Enter/Numpad0 = throw, RightShift/Numpad. = interact
    {
      const sx = (k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0);
      const sy = (k('ArrowUp') ? 1 : 0) - (k('ArrowDown') ? 1 : 0);
      out.kb2 = {
        move: this.toWorld(sx, sy),
        aim: null,
        throwHeld: k('Enter') || k('NumpadEnter') || k('Numpad0'),
        interactPressed: this.pressed('ShiftRight') || this.pressed('NumpadDecimal') || this.pressed('Slash'),
        dodgePressed: this.pressed('ControlRight') || this.pressed('Numpad1') || this.pressed('Period'),
        interceptPressed: this.pressed('Numpad3') || this.pressed('Semicolon'),
        sprintHeld: k('Numpad2') || k('Quote'),
        anyPressed: this.pressed('Enter') || this.pressed('NumpadEnter') || this.pressed('Numpad0'),
      };
    }
    // Gamepads: L stick move, R stick aim, RB (or LT) throw, RT sprint, X = tackle/steal (dodge when carrying). Any button joins.
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const btn = (i) => !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.4));
      const prev = this.padPrev[p.index] || [];
      const edge = (i) => btn(i) && !prev[i];
      const ax = (i) => dz(p.axes[i] || 0);
      const rsx = ax(2), rsy = -ax(3);
      out['pad' + p.index] = {
        move: this.toWorld(ax(0), -ax(1)),
        aim: Math.hypot(rsx, rsy) > 0.3 ? this.toWorld(rsx, rsy) : null,
        throwHeld: btn(5) || btn(6), // RB (LT also works)
        sprintHeld: btn(7),          // RT
        // X does it all: tackle / steal without the ball, dodge with it (carriers can't tackle, so no clash)
        interactPressed: edge(2), // X (standard mapping)
        dodgePressed: edge(2),
        interceptPressed: edge(0), // A: grab a ball out of the air
        pausePressed: edge(9),     // Start / Menu
        anyPressed: p.buttons.some((_, i) => edge(i) && i !== 9), // any button joins (not Start)
      };
      this.padPrev[p.index] = p.buttons.map((_, i) => btn(i));
    }
    return out;
  }

  // Online play: ONE player per computer, so keyboard+mouse and the gamepads are merged into a single input.
  // Same shape as one poll() source. The most recently touched device decides the prompt glyphs and whether
  // the mouse aims (a pad player must not keep facing a stale mouse point).
  pollMerged() {
    const o = this.poll();
    const padKeys = Object.keys(o).filter((k) => k.startsWith('pad'));
    const m = { move: { x: 0, z: 0 }, aimPoint: null, aim: null, throwHeld: false, sprintHeld: false,
      interactPressed: false, dodgePressed: false, interceptPressed: false, pausePressed: false };
    let padActive = false;
    for (const key of ['kbm', ...padKeys]) {
      const s = o[key];
      m.move.x += s.move.x; m.move.z += s.move.z;
      m.throwHeld ||= !!s.throwHeld; m.sprintHeld ||= !!s.sprintHeld;
      m.interactPressed ||= !!s.interactPressed; m.dodgePressed ||= !!s.dodgePressed; m.interceptPressed ||= !!s.interceptPressed;
      m.pausePressed ||= !!s.pausePressed;
      if (key === 'kbm') { if (s.aimPoint) m.aimPoint = s.aimPoint; }
      else {
        if (s.aim) m.aim = s.aim;
        if (s.anyPressed || s.aim || s.throwHeld || s.sprintHeld || Math.hypot(s.move.x, s.move.z) > 0.2) padActive = true;
      }
    }
    const ml = Math.hypot(m.move.x, m.move.z);
    if (ml > 1) { m.move.x /= ml; m.move.z /= ml; }
    if (padActive) this.padT = performance.now();
    this.lastDevice = this.padT > this.kbmT ? 'pad' : 'kbm';
    if (this.lastDevice === 'pad') m.aimPoint = null; // pad player: stick aim only, ignore the stale mouse
    return m;
  }

  endFrame() {
    this.prevKeys = new Set(this.keys);
    this.prevMouse = this.mouseButtons;
  }
}
