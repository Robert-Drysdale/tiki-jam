// Simple bot brain. Decides every `botReaction` seconds, steers every physics step.
import * as THREE from 'three';
import { config as C } from './config.js';
import { solvePower, shotRange } from './physics.js';

// Where bots like to shoot from, adapted to the current hoop height / throw tuning:
// botThrowDistance if it's makeable with a decent drop angle; otherwise the steepest-dropping
// distance inside the real shooting range (e.g. very high nets need a longer, loopier shot).
const GOOD_ANGLE = 30;
let _bandKey = null, _band = null;
function shootingBand() {
  const r = shotRange(C.hoopHeight);
  if (r === _bandKey && _band && _band.td === C.botThrowDistance) return _band;
  _bandKey = r;
  if (!isFinite(r.min)) return (_band = { lo: Infinity, hi: -Infinity, pref: C.botThrowDistance, td: C.botThrowDistance, okAngle: 90 });
  const lo = r.min + 0.4, hi = r.max - 0.8;
  let pref = THREE.MathUtils.clamp(C.botThrowDistance, Math.min(lo + 0.6, hi), Math.max(hi - 0.8, lo));
  if (r.angleAt(pref) < GOOD_ANGLE) {
    let best = null;
    for (const s of r.samples) {
      if (s.dist < lo || s.dist > hi) continue;
      if (!best || s.angle > best.angle + 0.5) best = s;
    }
    if (best) pref = best.dist;
  }
  // Pressured snap shots are only taken where the drop is close to the best available
  const okAngle = Math.min(GOOD_ANGLE, r.angleAt(pref) - 4);
  return (_band = { lo, hi, pref, okAngle, td: C.botThrowDistance, angleAt: r.angleAt });
}

const SPRINT_MODES = new Set(['chase', 'fetch', 'steal', 'evade']);
const gauss =() => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

export class Bot {
  constructor() {
    this.kind = 'bot';
    this.think = Math.random() * 0.2;
    this.target = new THREE.Vector3();
    this.mode = 'idle';
    this.hoop = null;
    this.throwPlan = null;   // { power, aim:{x,z} }
    this.wantInteract = false;
    this.aim = null;
    this.out = { move: { x: 0, z: 0 }, aim: null, throwHeld: false, interactPressed: false, dodgePressed: false };
  }

  update(dt, me, game) {
    this.think -= dt;
    if (this.think <= 0) {
      this.think = C.botReaction * (0.7 + Math.random() * 0.6);
      this.decide(me, game);
    }
    const o = this.out;
    o.interactPressed = false;
    o.dodgePressed = false;
    o.sprintHeld = false;
    if (this.wantDodge) { o.dodgePressed = true; this.wantDodge = false; } // dribble-trick dodge

    // Throw execution: stop, wait to settle, charge to planned power, release.
    if (this.mode === 'pass' && me.ball && this.throwPlan) {
      // Flick pass: press, then release next step (inside the tap window), no need to stop
      o.aim = this.throwPlan.aim;
      o.throwHeld = !me.charging;
      if (me.charging) this.throwPlan = null;
      return o;
    }
    if (this.mode === 'shoot' && me.ball && this.throwPlan) {
      const plan = this.throwPlan;
      o.move.x = o.move.z = 0;
      const settled = Math.hypot(me.vel.x, me.vel.z) < 0.3;
      if (plan.power === null) {
        // Solve only once stopped, from where we actually stand
        o.throwHeld = false;
        o.aim = { x: plan.hoop.base.x - me.pos.x, z: plan.hoop.base.z - me.pos.z };
        if (!settled) return o;
        const dir = new THREE.Vector3(o.aim.x, 0, o.aim.z).normalize();
        const rel = new THREE.Vector3(me.pos.x + dir.x * 0.5, 1.6, me.pos.z + dir.z * 0.5);
        const pw = solvePower(rel, plan.hoop.pos, me.vel);
        if (pw === null) { this.throwPlan = null; this.mode = 'carry'; return o; }
        const ang = THREE.MathUtils.degToRad(gauss() * C.botAimNoise);
        const c = Math.cos(ang), s = Math.sin(ang);
        plan.power = THREE.MathUtils.clamp(pw + gauss() * C.botPowerNoise, 0, 1);
        plan.aim = { x: dir.x * c - dir.z * s, z: dir.x * s + dir.z * c };
      }
      o.aim = plan.aim;
      // Never release inside the tap window, or a planned shot would turn into a flick
      if (me.charging) o.throwHeld = me.chargeT < Math.max(plan.power * C.chargeTime, C.tapTime + 0.02);
      else o.throwHeld = true;
      if (!o.throwHeld && me.charging) this.throwPlan = null;
      return o;
    }
    o.throwHeld = false;

    // Steering toward target with arrival slowdown
    const dx = this.target.x - me.pos.x, dz = this.target.z - me.pos.z;
    const d = Math.hypot(dx, dz);
    const s = Math.min(1, d / 1.2);
    o.move.x = d > 0.15 ? (dx / d) * s : 0;
    o.move.z = d > 0.15 ? (dz / d) * s : 0;
    o.aim = this.aim;
    // Sprint for races (chase, fetch, steal, escape) when far enough to matter; keep a bit of tank in reserve
    if (C.botSprint && SPRINT_MODES.has(this.mode) && d > 2.5 &&
        (me.sprinting ? true : me.sprintTank > 0.4)) o.sprintHeld = true;
    if (this.wantInteract) { o.interactPressed = true; this.wantInteract = false; }
    // Intercept: an enemy throw passing within reach (decided once per throw, so bots don't always get it)
    o.interceptPressed = false;
    const b = game.ball;
    if (!me.ball && b.state === 'free' && b.lastTeam !== null && b.lastTeam !== me.team && b.pos.y > C.catchHeight * 0.5 &&
        b.pos.y < C.interceptHeight && Math.hypot(b.pos.x - me.pos.x, b.pos.z - me.pos.z) < C.interceptRadius * 0.9) {
      if (this.interceptRoll !== b.throwTime) {
        this.interceptRoll = b.throwTime;
        this.interceptGo = Math.random() < C.botInterceptChance;
      }
      if (this.interceptGo) { o.interceptPressed = true; this.interceptGo = false; }
    }
    return o;
  }

  decide(me, game) {
    // Carrying and a tackler with a ready tackle closing in: try to time a dodge (not always, so it can be beaten)
    if (me.ball && me.dodgeCD <= 0 && me.dodgeT <= 0 &&
        game.players.some((e) => e.team !== me.team && e.stun <= 0 && e.shoveCD <= 0 && e.pos.distanceTo(me.pos) < C.shoveRange + 0.6) &&
        Math.random() < C.botDodgeChance) {
      this.wantDodge = true;
    }
    if ((this.mode === 'shoot' || this.mode === 'pass') && me.ball && this.throwPlan) return; // committed
    const ball = game.ball;
    const enemies = game.players.filter((p) => p.team !== me.team);
    const mates = game.players.filter((p) => p.team === me.team);
    const closestMate = (pt) => mates.reduce((a, b) => (a.pos.distanceTo(pt) <= b.pos.distanceTo(pt) ? a : b));
    this.aim = null;

    // Shove only with purpose: enemy carrier, or an enemy about to steal from our hoop. Close range only
    // (a whiff stumbles us), and never into someone who can't be shoved right now.
    const shoveTarget = enemies.find((e) => e.pos.distanceTo(me.pos) < C.shoveRange * 0.8 && e.stun <= 0 && (e.immune || 0) <= 0 &&
      (e.ball || (ball.state === 'hoop' && ball.hoop.holding === me.team && e.pos.distanceTo(ball.hoop.base) < C.stealRadius + 0.5)));
    // Bots can't predict a dodge, so they sometimes tackle straight into one (that's the player's reward)
    const tackleChance = shoveTarget ? 0.6 : 0;
    if (C.shoveEnabled && !me.ball && shoveTarget && me.shoveCD <= 0 && Math.random() < tackleChance) {
      this.aim = { x: shoveTarget.pos.x - me.pos.x, z: shoveTarget.pos.z - me.pos.z };
      this.target.copy(shoveTarget.pos);
      this.wantInteract = true;
      this.mode = 'shove';
      return;
    }

    if (ball.state === 'hoop') {
      const hoop = ball.hoop;
      if (hoop.holding !== me.team) {
        // Go steal it back
        if (closestMate(hoop.base) === me || mates.length === 1) {
          this.mode = 'steal';
          this.target.copy(hoop.base).addScaledVector(hoop.normal, 1.0);
          if (me.pos.distanceTo(hoop.base) < C.stealRadius * 0.9) this.wantInteract = true;
        } else {
          this.mode = 'support';
          this.target.copy(hoop.base).addScaledVector(hoop.normal, 6).multiplyScalar(0.8);
        }
      } else {
        // Defend our hoop: body-block the nearest enemy
        const threat = enemies.reduce((a, b) => (a.pos.distanceTo(hoop.base) <= b.pos.distanceTo(hoop.base) ? a : b));
        this.mode = 'defend';
        if (closestMate(hoop.base) === me) this.target.lerpVectors(hoop.base, threat.pos, 0.35).addScaledVector(hoop.normal, 0.6);
        else this.target.lerpVectors(threat.pos, hoop.base, 0.3);
      }
      return;
    }

    if (ball.owner === me) { this.planShot(me, game, enemies); return; }

    if (ball.owner && ball.owner.team !== me.team) {
      const c = ball.owner;
      if (closestMate(c.pos) === me) {
        this.mode = 'chase';
        this.target.copy(c.pos).addScaledVector(c.vel, 0.25);
      } else {
        // Zone role: don't join the scrum. Sit in the shooting lane of the hoop the carrier is most
        // likely to use, ~5 m out: contests the shot, but doesn't camp the rim for instant steals.
        const h = game.nearestHoop(c.pos);
        this.mode = 'zone';
        const lane = new THREE.Vector3(c.pos.x - h.base.x, 0, c.pos.z - h.base.z);
        if (lane.lengthSq() < 0.01) lane.copy(h.normal);
        lane.normalize().lerp(h.normal, 0.4).normalize();
        this.target.copy(h.base).addScaledVector(lane, 5);
      }
      return;
    }

    if (ball.owner && ball.owner.team === me.team) {
      // Get open, away from the carrier
      this.mode = 'open';
      const c = ball.owner;
      const away = new THREE.Vector3(-c.pos.x, 0, -c.pos.z).multiplyScalar(0.4);
      this.target.copy(away);
      return;
    }

    // Free ball: closest goes for it (if it can pick up yet), the other holds space ~6 m off
    const land = ball.pos.clone().addScaledVector(ball.vel, 0.3); land.y = 0;
    const eligible = mates.filter((m) => m.pickupCD <= 0 && m.stun <= 0);
    const fetcher = eligible.length ? eligible.reduce((a, b) => (a.pos.distanceTo(land) <= b.pos.distanceTo(land) ? a : b)) : null;
    if (fetcher === me) { this.mode = 'fetch'; this.target.copy(land); }
    else { this.mode = 'space'; this.target.copy(this.spaceSpot(land, me)); }
  }

  // A spot ~6 m from `from`, on my team's flank (teams mirror each other so the two support players
  // don't stack on the same spot), kept inside the arena: a passing / second-ball option
  spaceSpot(from, me) {
    const dir = new THREE.Vector3(-from.x, 0, -from.z); // toward the open middle
    if (dir.lengthSq() < 1) dir.set(0, 0, me.team === 0 ? 1 : -1);
    dir.normalize();
    const a = THREE.MathUtils.degToRad(me.team === 0 ? 60 : -60);
    const ca = Math.cos(a), sa = Math.sin(a);
    dir.set(dir.x * ca - dir.z * sa, 0, dir.x * sa + dir.z * ca);
    const lim = C.arenaSize / 2 - 2;
    const s = from.clone().addScaledVector(dir, 6);
    s.x = THREE.MathUtils.clamp(s.x, -lim, lim); s.z = THREE.MathUtils.clamp(s.z, -lim, lim);
    return s;
  }

  planShot(me, game, enemies) {
    // Score each hoop: far from enemies, near me
    let best = null, bestVal = -Infinity;
    for (const h of game.hoops) {
      const spot = this.spotFor(h, me);
      const threat = Math.min(...enemies.map((e) => e.pos.distanceTo(spot)), 20);
      let val = threat * 1.0 - me.pos.distanceTo(spot) * 0.7;
      if (h === this.hoop) val += 1.5; // stickiness
      if (val > bestVal) { bestVal = val; best = h; }
    }
    this.hoop = best;
    const spot = this.spotFor(best, me);
    const distSpot = me.pos.distanceTo(spot);
    const distHoop = me.pos.distanceTo(best.base);
    const pressured = enemies.some((e) => e.pos.distanceTo(me.pos) < 2.6);
    const band = shootingBand();
    const inRange = distHoop > band.lo && distHoop < band.hi && (!band.angleAt || band.angleAt(distHoop) >= band.okAngle);
    if (distSpot < 0.9 || (pressured && inRange)) {
      this.throwPlan = { hoop: best, power: null, aim: null };
      this.mode = 'shoot';
      return;
    }
    if (pressured && (me.immune || 0) <= 0) {
      // Under pressure out of range: flick to an open teammate down a clear lane, else run away
      const laneClear = (to) => enemies.every((e) => {
        const ax = to.x - me.pos.x, az = to.z - me.pos.z, L2 = ax * ax + az * az;
        const t = THREE.MathUtils.clamp(((e.pos.x - me.pos.x) * ax + (e.pos.z - me.pos.z) * az) / L2, 0, 1);
        return Math.hypot(me.pos.x + ax * t - e.pos.x, me.pos.z + az * t - e.pos.z) > 1.6;
      });
      const open = game.players.find((m) => m !== me && m.team === me.team && m.stun <= 0 &&
        m.pos.distanceTo(me.pos) > 3 && m.pos.distanceTo(me.pos) < 10 &&
        Math.min(...enemies.map((e) => e.pos.distanceTo(m.pos))) > 3 && laneClear(m.pos));
      if (open) {
        const lead = open.pos.clone().addScaledVector(open.vel, 0.4);
        this.throwPlan = { flick: true, aim: { x: lead.x - me.pos.x, z: lead.z - me.pos.z } };
        this.mode = 'pass';
        return;
      }
      const near = enemies.reduce((a, b) => (a.pos.distanceTo(me.pos) <= b.pos.distanceTo(me.pos) ? a : b));
      const away = new THREE.Vector3(me.pos.x - near.pos.x, 0, me.pos.z - near.pos.z).normalize();
      const toSpot = spot.clone().sub(me.pos).setY(0).normalize();
      this.mode = 'evade';
      this.target.copy(me.pos).addScaledVector(away.add(toSpot).normalize(), 3);
      return;
    }
    this.mode = 'carry';
    this.target.copy(spot);
  }

  spotFor(h, me) {
    const dir = new THREE.Vector3(me.pos.x - h.base.x, 0, me.pos.z - h.base.z);
    if (dir.lengthSq() < 1e-4) dir.copy(h.normal);
    dir.normalize();
    if (dir.dot(h.normal) < 0.55) dir.lerp(h.normal, 0.6).normalize();
    const s = h.base.clone().addScaledVector(dir, shootingBand().pref);
    const lim = C.arenaSize / 2 - 1; // long shots near a wall: keep the spot reachable
    s.x = THREE.MathUtils.clamp(s.x, -lim, lim); s.z = THREE.MathUtils.clamp(s.z, -lim, lim);
    return s;
  }
}
