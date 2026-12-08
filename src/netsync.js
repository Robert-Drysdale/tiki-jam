// Online state sync. The host simulates; clients render interpolated snapshots.
//  - captureEvents: host wraps fx/hud calls so the one-shot effects and toasts can be replayed on clients
//  - makeSnapshot:  compact state of everything a client needs to draw (about 1 KB)
//  - SnapshotBuffer: client side, interpolates ~100 ms behind the newest snapshot and replays events on time
import * as THREE from 'three';
import { arenaClipPlanes } from './arena.js';

export const SNAP_HZ = 30;
export const INTERP_MS = 100;
const r = (v, d = 2) => { const k = 10 ** d; return Math.round(v * k) / k; };

// ---------- host: effect capture ----------
const FX_CAPTURED = ['burst', 'dust', 'bubble', 'shockwave', 'kick', 'ember'];
const ser = (a) => (a && a.isVector3 ? { v: [r(a.x), r(a.y), r(a.z)] } : a);

export function captureFx(game) {
  const fx = game.fx;
  for (const fn of FX_CAPTURED) {
    const orig = fx[fn].bind(fx);
    fx[fn] = (...args) => {
      // Embers are also spawned every frame by render-time code (hoop beams, tackle beams): clients make those
      // themselves, so only the embers the simulation itself spawns (tackle puffs) are sent.
      if (fn !== 'ember' || game.inStep) {
        if (game.outbox.length < 200) {
          const a = fn === 'shockwave' ? args.slice(0, 3) : args; // the clip planes are rebuilt on the client
          game.outbox.push([fn, ...a.map(ser)]);
        }
      }
      return orig(...args);
    };
  }
}

export function captureHud(game) {
  const hud = game.hud;
  if (hud._captured) { hud._game = game; return; }
  hud._captured = true; hud._game = game;
  for (const fn of ['toast', 'win', 'hideWin']) {
    const orig = hud[fn].bind(hud);
    hud[fn] = (...args) => {
      const g = hud._game;
      if (g && g.mode === 'host' && g.outbox.length < 200) g.outbox.push(['hud_' + fn, ...args]);
      return orig(...args);
    };
  }
}

export function replayEvents(game, events) {
  for (const [fn, ...args] of events) {
    try {
      if (fn.startsWith('hud_')) { game.hud[fn.slice(4)](...args); continue; }
      const a = args.map((x) => (x && x.v ? new THREE.Vector3(...x.v) : x));
      if (fn === 'shockwave') a.push(arenaClipPlanes());
      game.fx[fn](...a);
    } catch (e) { /* a bad event must never break rendering */ }
  }
}

// ---------- host: snapshot ----------
const BALL_STATES = ['free', 'carried', 'hoop'];

export function makeSnapshot(g) {
  const b = g.ball;
  return {
    t: r(g.time, 3), m: r(g.meter, 2), s: g.state, w: g.wins, wi: g.winner ?? -1,
    p: g.players.map((p) => [
      r(p.pos.x), r(p.pos.z), r(p.vel.x), r(p.vel.z), r(p.facing.x, 3), r(p.facing.z, 3),            // 0-5
      r(p.stun), r(p.immune || 0), r(p.graceT || 0), r(p.dodgeT), r(p.dodgeCD), r(p.shoveCD),        // 6-11
      r(p.escapeT), r(p.sprintTank), p.sprinting ? 1 : 0, p.sprintEmpty ? 1 : 0, p.charging ? 1 : 0, // 12-16
      r(p.chargeT), r(p.squash), r(p.hop), r(p.spin), r(p.dodged), r(p.shoveAnim),                   // 17-22
      r(p.impactT), r(p.impactPop), r(p.reachT || 0), p.ball ? 1 : 0, p.throwsMade || 0,             // 23-27
    ]),
    b: [r(b.pos.x), r(b.pos.y), r(b.pos.z), BALL_STATES.indexOf(b.state),
      b.owner ? b.owner.slot : -1, b.hoop ? b.hoop.index : -1, r(b.squash), b.lastTeam ?? -1,
      b.lastThrower ? b.lastThrower.slot : -1, r(b.throwTime)],
    h: g.hoops.map((h) => [h.holding === null ? -1 : h.holding, r(h.holdTime)]),
  };
}

// ---------- client: interpolation ----------
export class SnapshotBuffer {
  constructor() { this.list = []; this.applied = null; this.lastReplayed = -1; }

  push(snap, events) {
    this.list.push({ rt: performance.now(), s: snap, ev: events || [], id: (this.seq = (this.seq || 0) + 1) });
    if (this.list.length > 40) this.list.shift();
  }

  // Poses the game at "now - INTERP_MS". Continuous things (position, velocity, facing, ball) are interpolated every
  // frame; everything else is copied when the current snapshot changes.
  apply(g) {
    const L = this.list;
    if (!L.length) return;
    const target = performance.now() - INTERP_MS;
    let i = 0;
    while (i + 1 < L.length && L[i + 1].rt <= target) i++;
    const A = L[i], B = L[i + 1];
    let f = B ? (target - A.rt) / Math.max(1, B.rt - A.rt) : 0;
    f = Math.min(1, Math.max(0, f));
    const fresh = this.applied !== A.id;
    this.applied = A.id;
    // events whose time has come
    for (let k = 0; k <= i; k++) {
      if (L[k].id > this.lastReplayed) { this.lastReplayed = L[k].id; if (L[k].ev.length) replayEvents(g, L[k].ev); }
    }
    if (i > 0) L.splice(0, i); // keep A as the lower bracket

    const sa = A.s, sb = (B || A).s;
    const lerp = (x, y) => x + (y - x) * f;
    const near = (x1, z1, x2, z2) => Math.hypot(x2 - x1, z2 - z1) < 5; // bigger jumps are teleports (new round): no sliding

    g.players.forEach((p, idx) => {
      const a = sa.p[idx], b = sb.p[idx];
      if (!a) return;
      const ok = near(a[0], a[1], b[0], b[1]);
      const ff = ok ? f : 0;
      const mix = (x, y) => x + (y - x) * ff;
      p.pos.set(mix(a[0], b[0]), 0, mix(a[1], b[1]));
      p.vel.set(mix(a[2], b[2]), 0, mix(a[3], b[3]));
      p.facing.set(mix(a[4], b[4]), 0, mix(a[5], b[5]));
      if (p.facing.lengthSq() < 1e-6) p.facing.set(0, 0, 1); else p.facing.normalize();
      if (!fresh) return;
      p.stun = a[6]; p.immune = a[7]; p.graceT = a[8]; p.dodgeT = a[9]; p.dodgeCD = a[10]; p.shoveCD = a[11];
      p.escapeT = a[12]; p.sprintTank = a[13]; p.sprinting = !!a[14]; p.sprintEmpty = !!a[15]; p.charging = !!a[16];
      p.chargeT = a[17];
      // one-shot animations decay locally; a snapshot only ever raises them (a new trigger)
      if (Math.abs(a[18]) > Math.abs(p.squash) + 0.05) p.squash = a[18];
      p.hop = Math.max(p.hop, a[19]); p.spin = Math.max(p.spin, a[20]); p.dodged = Math.max(p.dodged, a[21]);
      p.shoveAnim = Math.max(p.shoveAnim, a[22]);
      p.impactT = Math.max(p.impactT, a[23]); p.impactPop = Math.max(p.impactPop, a[24]);
      p.reachT = Math.max(p.reachT || 0, a[25]);
      p.ball = a[26] ? g.ball : null;
      p.throwsMade = a[27];
    });

    const ba = sa.b, bb = sb.b, bk = near(ba[0], ba[2], bb[0], bb[2]) ? f : 0;
    const bl = g.ball;
    bl.pos.set(ba[0] + (bb[0] - ba[0]) * bk, ba[1] + (bb[1] - ba[1]) * bk, ba[2] + (bb[2] - ba[2]) * bk);
    if (fresh) {
      bl.state = BALL_STATES[ba[3]] || 'free';
      bl.owner = ba[4] >= 0 ? g.players[ba[4]] : null;
      bl.hoop = ba[5] >= 0 ? g.hoops[ba[5]] : null;
      if (Math.abs(ba[6]) > bl.squash) bl.squash = ba[6];
      bl.lastTeam = ba[7] < 0 ? null : ba[7];
      bl.lastThrower = ba[8] >= 0 ? g.players[ba[8]] : null;
      bl.throwTime = ba[9];
      g.hoops.forEach((h, k) => { const hh = sa.h[k]; if (hh) { h.holding = hh[0] < 0 ? null : hh[0]; h.holdTime = hh[1]; } });
      g.meter = sa.m; g.state = sa.s; g.wins = sa.w; g.winner = sa.wi; g.time = sa.t;
    }
  }
}
