// Match flow, hoop logic, tug-of-war meter, steal/shove, drop-in joins, fixed-step loop.
import * as THREE from 'three';
import { config as C, DEFAULTS } from './config.js';
import { captureFx, captureHud, makeSnapshot, SnapshotBuffer, SNAP_HZ } from './netsync.js';
import { FIXED_DT, stepBall, throwVelocity, simulateArc } from './physics.js';
import { buildArena, updateHoopVisual, arenaClipPlanes, TEAM_COLORS, TEAM_NAMES } from './arena.js';
import { Ball } from './ball.js';
import { Player, KEYS } from './player.js';
import { Bot } from './bot.js';
import { FX } from './fx.js';

const IDLE = { move: { x: 0, z: 0 }, aim: null, throwHeld: false, interactPressed: false, dodgePressed: false, sprintHeld: false };
const idleController = () => ({ kind: 'bot', name: 'BOT', update: () => IDLE }); // empty slot when bots are off
const LENGTH_MUL = { short: 1.4, normal: 1, long: 0.7 };

export class Game {
  constructor(renderer, scene, camera, camBase, input, hud) {
    Object.assign(this, { renderer, scene, camera, camBase, input, hud });
    // Nobody is "in" until they press something: the first controller to press becomes P1.
    // Every slot without a human is a bot (no idle keyboard player).
    this.humans = [];
    this.wins = [0, 0];
    this.paused = false;
    this.acc = 0;
    // mode: 'local' = everything runs here (menu backdrop, practice); 'host' = runs the sim and streams snapshots;
    // 'client' = only draws what the host sends.
    this.mode = 'local';
    this.dropIn = false;          // local mode: any controller that presses a button joins (practice only)
    this.roundsToWin = 999;
    this.botsFill = true;
    this.localKey = null;         // online: the roster key of the player on this computer
    this.remote = {};             // host: latest input of every remote player
    this.outbox = [];             // host: effect/toast events to send with the next snapshot
    this.snapT = 0;
    this.inStep = false;
    this.snaps = new SnapshotBuffer();
    this.onMatchEnd = null;
    this.sendInput = null;        // client: (msg) => send to host
    this.broadcast = null;        // host: (msg) => send to everyone
    this.setup();
  }

  // ---- Match setup ----
  // settings: { teamSize, roundsToWin, gameLength, botsFill }. Rebuilds the arena and resets the score.
  startMatch(settings) {
    const s = { ...DEFAULTS, ...settings };
    const m = LENGTH_MUL[s.gameLength] || 1;
    C.teamSize = s.teamSize;
    C.chargeRate = DEFAULTS.chargeRate * m;
    C.scoreChunk = Math.round(DEFAULTS.scoreChunk * m);
    this.roundsToWin = s.roundsToWin;
    this.botsFill = s.botsFill !== false;
    this.wins = [0, 0];
    this.paused = false;
    this.winner = -1;
    this.outbox.length = 0;
    this.setup();
  }

  // Menu backdrop: four bots playing forever behind the menus.
  startAttract() {
    this.mode = 'local'; this.dropIn = false; this.humans = []; this.localKey = null;
    this.hud.hideWin();
    this.startMatch({ teamSize: 2, roundsToWin: 999, gameLength: 'normal', botsFill: true });
  }

  // Offline practice: keyboard + mouse is P1 straight away, gamepads join by pressing a button.
  startPractice(settings) {
    this.mode = 'local'; this.humans = []; this.localKey = null; this.dropIn = true;
    this.hud.hideWin();
    this.startMatch({ ...settings, botsFill: true });
    this.join({ kind: 'kbm', key: 'kbm' });
  }

  // Online. roster: [{ key, name, team }]; the player on this computer has key `myKey`.
  startOnline(mode, roster, myKey, settings) {
    this.mode = mode; this.dropIn = false; this.humans = []; this.localKey = myKey;
    this.hud.hideWin();
    this.remote = {}; this.snaps = new SnapshotBuffer(); this.snapT = 0;
    this.startMatch(settings);
    this.setRoster(roster, myKey);
    if (mode === 'host') captureHud(this);
  }

  // Put each human in a free slot of their team; every other slot is a bot (or an idle dummy).
  setRoster(roster, myKey) {
    const free = [[], []];
    this.players.forEach((p, i) => free[i % 2].push(p));
    this.players.forEach((p) => { p.controller = this.botsFill ? new Bot() : idleController(); });
    for (const r of roster) {
      const p = free[r.team] && free[r.team].shift();
      if (p) p.controller = { kind: r.key === myKey ? 'me' : 'net', key: r.key, name: r.name };
    }
    this.players.forEach((p) => p.setLabel(p.isHuman ? p.controller.name : 'BOT'));
  }

  // A remote player left mid-match: their slot becomes a bot.
  dropHuman(key) {
    const p = this.players.find((pl) => pl.controller && pl.controller.key === key);
    if (!p) return null;
    const name = p.controller.name;
    p.controller = this.botsFill ? new Bot() : idleController();
    p.setLabel('BOT');
    delete this.remote[key];
    return name;
  }

  // Host: store the newest input from a remote player. Button presses are latched until the sim consumes them.
  setRemoteInput(key, m) {
    const r = this.remote[key] || (this.remote[key] = { latest: null, pq: { interact: false, dodge: false, intercept: false }, at: 0 });
    r.latest = m; r.at = performance.now();
    r.pq.interact ||= !!m.interactPressed; r.pq.dodge ||= !!m.dodgePressed; r.pq.intercept ||= !!m.interceptPressed;
  }

  remoteInputs() {
    const out = {};
    const now = performance.now();
    for (const [key, r] of Object.entries(this.remote)) {
      const m = r.latest;
      if (!m || now - r.at > 1000) { out[key] = IDLE; continue; }  // went quiet: stand still
      out[key] = { move: m.move, aimPoint: m.aimPoint, aim: m.aim, throwHeld: m.throwHeld, sprintHeld: m.sprintHeld,
        interactPressed: r.pq.interact, dodgePressed: r.pq.dodge, interceptPressed: r.pq.intercept };
      r.pq.interact = r.pq.dodge = r.pq.intercept = false;
    }
    return out;
  }

  isMine(p) { return this.mode === 'local' || (p.controller && p.controller.key === this.localKey); }

  // Full rebuild (arena size / team size changes need this). Keeps joined humans.
  setup() {
    this.scene.clear();
    this.fx = new FX(this.scene);
    if (this.mode === 'host') captureFx(this); // effects are also queued for the clients
    this.addLights();
    const { hoops } = buildArena(this.scene);
    this.hoops = hoops;
    this.ball = new Ball(this.scene);
    this.players = [];
    const n = Math.max(1, Math.min(3, Math.round(C.teamSize)));
    for (let i = 0; i < n * 2; i++) this.players.push(new Player(this.scene, i % 2, i));
    if (this.mode === 'client') this.players.forEach((p) => { p.fxRef = this.fx; }); // sim never runs here, but tackle embers still draw
    this.assignControllers();
    this.newRound();
  }

  addLights() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(8, 20, 6);
    sun.castShadow = true;
    const S = C.arenaSize / 2 + 2;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 50 });
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
  }

  slotOrder() {
    const idx = this.players.map((_, i) => i);
    if (C.humansSameTeam) return [...idx.filter((i) => i % 2 === 0), ...idx.filter((i) => i % 2 === 1)];
    return idx;
  }

  assignControllers() {
    const order = this.slotOrder();
    this.players.forEach((p) => { p.controller = new Bot(); });
    this.humans.slice(0, this.players.length).forEach((h, i) => { this.players[order[i]].controller = h; });
    this.players.forEach((p) => p.setLabel(p.isHuman ? p.controller.name : 'BOT'));
  }

  join(desc) {
    if (this.humans.some((h) => h.key === desc.key)) return;
    if (this.humans.length >= this.players.length) return;
    desc.name = 'P' + (this.humans.length + 1);
    this.humans.push(desc);
    this.assignControllers();
    const dev = { pad: 'gamepad', kbm: 'mouse + keys', kb2: 'keyboard arrows' }[desc.kind];
    this.hud.toast(`${desc.name} joined (${dev})`);
  }

  newRound() {
    this.meter = 0;
    this.state = 'play';
    this.winTimer = 0;
    this.time = 0;
    for (const h of this.hoops) { h.holding = null; h.holdTime = 0; h.stolenBy = null; }
    this.players.forEach((p, i) => {
      const team = p.team, k = Math.floor(i / 2), n = this.players.length / 2;
      const spread = (k - (n - 1) / 2) * 3.5;
      p.pos.set(spread, 0, team === 0 ? 6 : -6);
      p.vel.set(0, 0, 0);
      p.facing.set(0, 0, team === 0 ? -1 : 1);
      p.ball = null; p.stun = 0; p.charging = false; p.chargeT = 0;
    });
    this.ball.tipOff();
  }

  nearestHoop(pt) {
    return this.hoops.reduce((a, b) => (a.base.distanceTo(pt) <= b.base.distanceTo(pt) ? a : b));
  }

  give(p) {
    this.ball.giveTo(p);
    p.ball = this.ball;
    p.squash = 0.35;
    p.immune = Math.max(p.immune || 0, C.pickupGrace);
    p.graceT = C.pickupGrace; // drives the white pickup-grace patch (only picking up the ball shows it) // first-move grace for the new carrier
  }

  throwBall(p, power, flick = false) {
    let vel;
    if (flick) {
      // Quick flick: fast, flat, no charge needed. The escape / pass option.
      const a = THREE.MathUtils.degToRad(C.flickAngle);
      vel = new THREE.Vector3(p.facing.x * Math.cos(a) * C.flickSpeed, Math.sin(a) * C.flickSpeed, p.facing.z * Math.cos(a) * C.flickSpeed);
      vel.x += p.vel.x * C.inheritVelocity; vel.z += p.vel.z * C.inheritVelocity;
    } else vel = throwVelocity(p.facing, power, p.vel);
    this.ball.pos.set(p.pos.x + p.facing.x * 0.5, 1.6, p.pos.z + p.facing.z * 0.5);
    this.ball.release(vel, p, this.time);
    p.ball = null;
    p.squash = -0.25;
    p.throwsMade = (p.throwsMade || 0) + 1;
    this.lastThrow = { power, speed: vel.length(), from: this.ball.pos.clone(), vel: vel.clone() };
  }

  // `queuedOnly`: a buffered steal retrying each step; never falls through to a tackle.
  interact(p, queuedOnly = false) {
    const b = this.ball;
    // Steal from an enemy-held hoop
    if (b.state === 'hoop' && b.hoop.holding !== p.team) {
      const h = b.hoop;
      const d = Math.hypot(p.pos.x - h.base.x, p.pos.z - h.base.z);
      if (d < C.stealRadius) {
        p.stealQueued = 0;
        h.stolenBy = { team: p.team, t: this.time }; // for the quick re-score rule
        this.fx.burst(h.pos, TEAM_COLORS[p.team], 18, 7);
        this.give(p);
        p.hop = 1;
        this.fx.stop(C.hitStopSteal); this.fx.kick(C.shakeSteal);
        this.hud.toast(`${TEAM_NAMES[p.team]} stole it back!`, TEAM_COLORS[p.team]);
        return;
      }
      // Near an enemy-held hoop, X means STEAL, never tackle: buffer it and steal the moment you step in.
      if (!queuedOnly && d < C.stealRadius + C.stealAssist) { p.stealQueued = C.stealBufferTime; return; }
    }
    if (queuedOnly) return;
    // Tackle: a committed lunge that hits any enemy in front of you. Carriers can't tackle.
    if (!C.shoveEnabled || p.shoveCD > 0 || p.ball) return;
    p.shoveCD = C.shoveCooldown;
    p.shoveAnim = 1;
    p.vel.x += p.facing.x * C.shoveLunge; p.vel.z += p.facing.z * C.shoveLunge;
    const cosMax = Math.cos(THREE.MathUtils.degToRad(C.shoveAngle));
    let hit = false, dodged = false;
    for (const e of this.players) {
      if (e.team === p.team || e.immune > 0) continue;
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > C.shoveRange || d < 1e-4) continue;
      if ((dx * p.facing.x + dz * p.facing.z) / d < cosMax) continue;
      if (e.dodgeT > 0) {
        // DODGED: the tackle passes straight through. Doesn't count as a hit, so the tackler whiffs.
        // Outplay reward: dodger gets a short tackle-proof breakaway burst.
        e.dodged = 1;
        e.immune = Math.max(e.immune || 0, C.dodgeEscapeImmune);
        e.escapeT = C.dodgeEscapeTime;
        dodged = true;
        this.fx.burst(new THREE.Vector3(e.pos.x, 1.2, e.pos.z), 0xfacc15, 14, 5);
        for (let i = 0; i < 6; i++) this.fx.bubble(e.pos, 0, 0); // bubble pop on a successful dodge
        this.fx.stop(C.hitStopShove);
        this.hud.toast('DODGED!', TEAM_COLORS[e.team]);
        continue;
      }
      hit = true;
      e.vel.set((dx / d) * C.shoveForce, 0, (dz / d) * C.shoveForce);
      e.stun = C.shoveStun;
      e.immune = C.shoveStun + C.shoveImmunity;
      e.impactT = Math.min(e.immune, 0.5); e.impactPop = 1; // spiky impact burst on the floor ring
      for (let i = 0; i < 10; i++) { // a puff of red embers on impact
        const a = Math.random() * Math.PI * 2, r = 0.2 + Math.random() * 0.7;
        this.fx.ember(e.pos.x + Math.cos(a) * r, 0.1 + Math.random() * 0.5, e.pos.z + Math.sin(a) * r, 0xff3b3b);
      }
      e.squash = 0.4;
      if (e.ball) {
        // DRIBBLE STEAL: the ball goes straight into the tackler's hands
        e.ball = null; e.charging = false; e.chargeT = 0;
        this.give(p);
        p.hop = 1;
        this.fx.burst(new THREE.Vector3(p.pos.x, 1.2, p.pos.z), TEAM_COLORS[p.team], 14, 6);
        this.hud.toast(`${p.isHuman ? p.controller.name : TEAM_NAMES[p.team]} stole the ball!`, TEAM_COLORS[p.team]);
      }
    }
    if (hit) { this.fx.stop(C.hitStopShove); this.fx.kick(C.shakeShove); }
    else if (dodged) {
      // Got dodged: long stumble, sliding past on the lunge, and the tackle stays locked for a while
      p.stun = C.dodgedStun;
      p.shoveCD = Math.max(p.shoveCD, C.dodgedTackleLock);
      p.vel.x += p.facing.x * C.shoveLunge * 0.5; p.vel.z += p.facing.z * C.shoveLunge * 0.5;
      p.squash = 0.3;
    } else p.stun = C.shoveWhiffStun; // plain miss: short stumble
  }

  // Intercept (A): snatch a ball out of the air if it passes close enough, and keep running with it.
  // `queued`: an early press retrying each step for interceptBuffer seconds.
  intercept(p, queued = false) {
    if (p.ball) { p.interceptQueued = 0; return; }
    if (!queued) {
      if (p.interceptCD > 0) return;
      p.interceptCD = C.interceptCooldown;
      p.interceptQueued = C.interceptBuffer;
      p.reachT = 0.25; // arms-up pose
    }
    const b = this.ball;
    if (b.state !== 'free' || b.pos.y < C.catchHeight * 0.5) return; // must be a ball in the air
    if (b.pos.y > C.interceptHeight) return;
    if (b.lastThrower === p && this.time - b.throwTime < C.pickupCooldown) return;
    if (Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) > C.interceptRadius) return;
    // Same no-goaltending rule as normal catches: not out of the space just above a rim
    for (const h of this.hoops) {
      if (b.pos.y > h.pos.y - 0.05 && Math.hypot(b.pos.x - h.pos.x, b.pos.z - h.pos.z) < C.rimRadius + C.hoopGuard) return;
    }
    const enemyBall = b.lastTeam !== null && b.lastTeam !== p.team;
    p.interceptQueued = 0;
    this.give(p);
    p.hop = 1;
    this.fx.burst(b.pos.clone(), TEAM_COLORS[p.team], 12, 5);
    this.fx.stop(C.hitStopCatch);
    if (enemyBall) this.hud.toast('INTERCEPTED!', TEAM_COLORS[p.team]);
  }

  // Dribble trick: carrier sidesteps (stick direction, or sideways if not pushing). Tackles pass through
  // for dodgeWindow. Works anytime with the ball: running or still.
  dodge(p, move) {
    if (!p.ball || p.dodgeCD > 0) return;
    p.dodgeT = C.dodgeWindow;
    p.dodgeCD = C.dodgeCooldown;
    let dx = move.x, dz = move.z;
    const ml = Math.hypot(dx, dz);
    if (ml > 0.2) { dx /= ml; dz /= ml; }
    else { dx = -p.facing.z; dz = p.facing.x; if (Math.random() < 0.5) { dx = -dx; dz = -dz; } } // sideways
    p.vel.x += dx * C.dodgeSpeed; p.vel.z += dz * C.dodgeSpeed;
    p.spin = 1;
  }

  // ---- Fixed step ----
  step(dt, inputs, firstSub) {
    this.inStep = true;
    this.time += dt;
    for (const p of this.players) {
      let inp;
      if (p.controller.kind === 'bot') inp = C.botsEnabled ? p.controller.update(dt, p, this) : IDLE;
      else {
        const raw = inputs[p.controller.key];
        if (!raw) inp = IDLE;
        else {
          inp = { ...raw, interactPressed: firstSub && raw.interactPressed, dodgePressed: firstSub && raw.dodgePressed,
            interceptPressed: firstSub && raw.interceptPressed };
          if (raw.aimPoint) inp.aim = { x: raw.aimPoint.x - p.pos.x, z: raw.aimPoint.z - p.pos.z };
        }
      }
      p.step(dt, inp, this);
    }
    this.separatePlayers();
    this.stepBall(dt);
    this.stepMeter(dt);
    this.inStep = false;
  }

  // Score explosion: everyone near the hoop is blown back out past the steal zone and stumbles,
  // buying the scorers a moment of charge before the defenders can walk back in.
  scoreBlast(h, team) {
    if (C.scoreBlastRadius <= 0) return;
    this.fx.shockwave(h.base, TEAM_COLORS[team], C.scoreBlastRadius, arenaClipPlanes());
    this.fx.burst(new THREE.Vector3(h.base.x, 0.3, h.base.z), TEAM_COLORS[team], 24, 9);
    const decel = C.decel * 0.6; // stunned players slide with this decel (see Player.step)
    for (const p of this.players) {
      if (p.team === team && !C.scoreBlastTeammates) continue;
      let dx = p.pos.x - h.base.x, dz = p.pos.z - h.base.z;
      let d = Math.hypot(dx, dz);
      if (d >= C.scoreBlastRadius) continue;
      if (d < 1e-3) { dx = h.normal.x; dz = h.normal.z; d = 1; } else { dx /= d; dz /= d; }
      // Someone behind the hoop would be blown into the wall and stay in the zone: bend them out toward the pitch
      if (dx * h.normal.x + dz * h.normal.z < 0.3) {
        dx += h.normal.x * 1.2; dz += h.normal.z * 1.2;
        const l = Math.hypot(dx, dz); dx /= l; dz /= l;
      }
      // Launch speed that slides them to scoreBlastRadius + scoreBlastPush from the hoop
      const travel = C.scoreBlastRadius + C.scoreBlastPush - d;
      const v = Math.sqrt(2 * decel * travel);
      p.vel.x = dx * v; p.vel.z = dz * v;
      p.stun = Math.max(p.stun, C.scoreBlastStun);
      p.stealQueued = 0;
      p.charging = false; p.chargeT = 0;
      p.squash = 0.4; p.hop = 1;
    }
  }

  separatePlayers() {
    const min = C.playerRadius * 2;
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i], b = this.players[j];
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-5) continue;
        const push = (min - d) / 2;
        a.pos.x -= (dx / d) * push; a.pos.z -= (dz / d) * push;
        b.pos.x += (dx / d) * push; b.pos.z += (dz / d) * push;
      }
    }
  }

  stepBall(dt) {
    const b = this.ball;
    if (b.state === 'carried') { b.owner.carryPoint(b.pos); return; }
    if (b.state === 'hoop') {
      b.hoop.holdTime += dt;
      if (C.maxHoldTime > 0 && b.hoop.holdTime >= C.maxHoldTime) {
        const h = b.hoop;
        h.holding = null; h.holdTime = 0;
        b.hoop = null; b.state = 'free';
        b.pos.copy(h.pos).addScaledVector(h.normal, 0.3); b.pos.y -= 0.4;
        b.vel.copy(h.normal).multiplyScalar(3); b.vel.y = 3;
        this.hud.toast('Hoop spat it out!');
      }
      return;
    }
    const { scored, impact } = stepBall(b, dt, this.hoops);
    if (impact > 2) b.squash = Math.min(0.6, impact * 0.04);
    if (scored) {
      if (b.lastTeam === null) return; // tip-off ball nobody touched: no score
      b.sinkInto(scored);
      this.fx.burst(scored.pos, TEAM_COLORS[b.lastTeam], 22, 8);
      this.fx.stop(C.hitStopScore); this.fx.kick(C.shakeScore);
      // Cheap goals get no bonus: a dunk from point-blank range, or putting a just-stolen ball straight
      // back into the same hoop. They still score and charge, but no instant chunk and no blast, so the
      // defenders who are right there can steal it straight back.
      const team = b.lastTeam;
      const from = this.lastThrow?.from;
      const close = from && Math.hypot(from.x - scored.pos.x, from.z - scored.pos.z) < C.bonusMinDistance;
      const quick = scored.stolenBy && scored.stolenBy.team === team && this.time - scored.stolenBy.t < C.rescoreWindow;
      scored.stolenBy = null;
      if (close || quick) {
        this.hud.toast(`${TEAM_NAMES[team]} scored (${quick ? 'quick re-score' : 'too close'}: no bonus)`, TEAM_COLORS[team]);
      } else {
        this.scoreBlast(scored, team);
        // Instant chunk of charge for getting it in (the hold then charges on top)
        if (this.state === 'play') this.meter += (team === 0 ? 1 : -1) * C.scoreChunk;
        this.hud.toast(`${TEAM_NAMES[team]} scored, charging!`, TEAM_COLORS[team]);
      }
      return;
    }
    // Pickup / catch (closest eligible player wins)
    if (b.pos.y > C.catchHeight) return;
    if (b.lastThrower && this.time - b.throwTime < C.catchArmTime) return;
    // No-catch zone: a ball above a rim (and just around it) can't be caught, so low nets can't be
    // goaltended by someone standing next to them. Once it drops below the rim it's a live rebound.
    for (const h of this.hoops) {
      if (b.pos.y > h.pos.y - 0.05 && Math.hypot(b.pos.x - h.pos.x, b.pos.z - h.pos.z) < C.rimRadius + C.hoopGuard) return;
    }
    let best = null, bestD = C.playerRadius + C.ballRadius + 0.12;
    for (const p of this.players) {
      if (p.stun > 0 || p.pickupCD > 0) continue;
      if (p === b.lastThrower && this.time - b.throwTime < C.pickupCooldown) continue;
      const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best) {
      const fast = b.vel.length() > 6;
      this.give(best);
      if (fast) { this.fx.stop(C.hitStopCatch); this.fx.burst(b.pos, 0xffffff, 8, 4); }
    }
  }

  stepMeter(dt) {
    if (this.state !== 'play') return;
    const held = this.hoops.find((h) => h.holding !== null);
    if (held) {
      const ramp = Math.min(C.chargeRampMax, 1 + C.chargeRamp * held.holdTime);
      this.meter += (held.holding === 0 ? 1 : -1) * C.chargeRate * ramp * dt;
    }
    else if (C.meterDecay > 0) this.meter -= Math.sign(this.meter) * Math.min(Math.abs(this.meter), C.meterDecay * dt);
    this.meter = THREE.MathUtils.clamp(this.meter, -100, 100);
    if (Math.abs(this.meter) >= 100) {
      const w = this.meter > 0 ? 0 : 1;
      this.wins[w]++;
      this.winner = w;
      this.fx.kick(0.6);
      if (this.wins[w] >= this.roundsToWin) {
        // Match over: no automatic next round; the menu shows the results.
        this.state = 'matchOver';
        this.hud.win(w, this.wins, true);
        if (this.onMatchEnd) this.onMatchEnd(w, this.wins.slice());
      } else {
        this.state = 'win';
        this.winTimer = C.resetDelay;
        this.hud.win(w, this.wins);
      }
    }
  }

  // ---- Per rendered frame ----
  frame(dtReal) {
    if (this.mode === 'client') return this.clientFrame(dtReal);
    const online = this.mode === 'host';
    let inputs;
    if (online) inputs = { local: this.input.pollMerged(), ...this.remoteInputs() };
    else {
      inputs = this.input.poll();
      // Practice drop-in joins: any controller that presses a button takes the next free slot
      if (this.dropIn) {
        for (const [key, s] of Object.entries(inputs)) {
          if (!s.anyPressed) continue;
          const kind = key === 'kbm' ? 'kbm' : key === 'kb2' ? 'kb2' : 'pad';
          if (!this.humans.some((h) => h.key === key)) this.join({ kind, key });
        }
      }
    }

    // Latch button presses until a sim step actually consumes them. Frames with no sim step
    // (screens faster than the 120 Hz sim, hit-stop freezes) used to drop presses, mostly on gamepads.
    this.pendingPress ??= {};
    for (const [key, s] of Object.entries(inputs)) {
      if (!online && s.pausePressed && this.humans.some((h) => h.key === key)) this.paused = !this.paused; // Start on a joined pad
      const pend = this.pendingPress[key] || (this.pendingPress[key] = { interact: false, dodge: false, intercept: false });
      pend.interact ||= !!s.interactPressed; pend.dodge ||= !!s.dodgePressed; pend.intercept ||= !!s.interceptPressed;
      s.interactPressed = pend.interact; s.dodgePressed = pend.dodge; s.interceptPressed = pend.intercept;
    }

    const dt = Math.min(dtReal, 0.1);
    let stepped = false;
    if (!this.paused) {
      if (this.fx.hitStop > 0) this.fx.hitStop -= dt;
      else {
        this.acc += dt;
        let first = true, n = 0;
        while (this.acc >= FIXED_DT && n < 12) {
          this.step(FIXED_DT, inputs, first);
          first = false; this.acc -= FIXED_DT; n++;
        }
        stepped = !first;
      }
      if (this.state === 'win') {
        this.winTimer -= dt;
        if (this.winTimer <= 0) { this.hud.hideWin(); this.newRound(); }
      }
    }
    if (stepped || this.paused) this.pendingPress = {}; // consumed (presses while paused are dropped)
    this.input.endFrame();
    this.render(dt);
    if (online) this.sendSnapshots(dt);
  }

  // Host: stream the world to the clients at SNAP_HZ, together with the effects queued since the last one.
  sendSnapshots(dt) {
    this.snapT += dt;
    if (this.snapT < 1 / SNAP_HZ) return;
    this.snapT = 0;
    if (!this.broadcast) return;
    const snap = makeSnapshot(this);
    snap.e = this.outbox.splice(0);
    this.broadcast({ t: 'snap', s: snap });
  }

  // Client: no simulation. Send my input to the host, draw the interpolated snapshots it sends back.
  clientFrame(dtReal) {
    const dt = Math.min(dtReal, 0.1);
    const m = this.input.pollMerged();
    const rr = (v) => Math.round(v * 1000) / 1000;
    if (this.sendInput) {
      this.sendInput({ t: 'input', move: { x: rr(m.move.x), z: rr(m.move.z) },
        aimPoint: m.aimPoint ? { x: rr(m.aimPoint.x), z: rr(m.aimPoint.z) } : null,
        aim: m.aim ? { x: rr(m.aim.x), z: rr(m.aim.z) } : null,
        throwHeld: m.throwHeld, sprintHeld: m.sprintHeld,
        interactPressed: m.interactPressed, dodgePressed: m.dodgePressed, interceptPressed: m.interceptPressed });
    }
    this.input.endFrame();
    this.snaps.apply(this);
    this.render(dt);
  }
  // Context hint: only shown when there's something useful to do right now
  promptFor(p) {
    // Local practice: the glyphs of whatever device joined. Online: whatever this player touched last.
    const k = KEYS[this.mode === 'local' ? p.controller.kind : this.input.lastDevice] || KEYS.pad;
    const b = this.ball;
    if (b.state === 'hoop' && b.hoop.holding !== p.team &&
        Math.hypot(p.pos.x - b.hoop.base.x, p.pos.z - b.hoop.base.z) < C.stealRadius) return { glyph: k.action, text: 'STEAL!' }; // only when a press will work right now
    // A ball in the air within reach: teach the intercept
    if (!p.ball && b.state === 'free' && b.pos.y > C.catchHeight * 0.5 && b.pos.y < C.interceptHeight &&
        !(b.lastThrower === p && this.time - b.throwTime < C.pickupCooldown) &&
        Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) < C.interceptRadius + 1) return { glyph: k.intercept, text: 'GRAB!' };
    // Carrier under threat: teach the dodge
    if (p.ball && this.players.some((e) => e.team !== p.team && e.pos.distanceTo(p.pos) < 3)) {
      return { glyph: k.dodge, text: 'DODGE' };
    }
    if ((p.throwsMade || 0) >= 3) return null; // tutorial hints fade out after 3 throws
    if (p.ball && !p.charging) return { glyph: k.throw, text: 'HOLD TO THROW' };
    if (p.charging) return { glyph: null, text: 'RELEASE!' };
    return null;
  }

  render(dt) {
    const t = performance.now() / 1000;
    for (const p of this.players) {
      p.render(dt, t);
      p.setPrompt(p.isHuman && this.isMine(p) ? this.promptFor(p) : null); // online: only my own hints
      const show = C.showArc && p.isHuman && p.charging && p.ball;
      if (show) {
        const from = new THREE.Vector3(p.pos.x + p.facing.x * 0.5, 1.6, p.pos.z + p.facing.z * 0.5);
        this.fx.arc(p.slot, simulateArc(from, throwVelocity(p.facing, p.power, p.vel)), TEAM_COLORS[p.team]);
      } else this.fx.arc(p.slot, null);
    }
    this.ball.render(t);
    for (const h of this.hoops) updateHoopVisual(h, t, dt, this.fx);
    this.fx.update(dt, this.camera, this.camBase);
    this.hud.update(this);
    this.renderer.render(this.scene, this.camera);
  }
}
