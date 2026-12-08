import * as THREE from 'three';
import { config as C, DEFAULTS, loadPreset, savePreset, resetPreset } from './config.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { initLobby } from './lobby.js';
import { TEAM_NAMES } from './arena.js';

// Release build: no tuning panel, no dev keys, no saved presets. Add ?dev to the address to get them back.
const DEV = new URLSearchParams(location.search).has('dev');
if (DEV) loadPreset();

// ---- Renderer / camera (orthographic iso) ----
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.localClippingEnabled = true; // hoop steal zones and shockwaves are clipped to the arena walls
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2f38);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const camBase = new THREE.Vector3(30, 27, 30);
camera.position.copy(camBase);
camera.lookAt(0, 0.5, 0);

function resize() {
  const w = innerWidth, h = innerHeight, aspect = w / h;
  renderer.setSize(w, h, false);
  const S = C.arenaSize;
  const V = Math.max(S * 1.05, (S * 1.5) / aspect);
  camera.left = (-V * aspect) / 2; camera.right = (V * aspect) / 2;
  camera.top = V / 2 + 1; camera.bottom = -V / 2 + 1;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---- HUD ----
const $ = (id) => document.getElementById(id);
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const hud = {
  update(g) {
    const blue = 50 + g.meter / 2;
    $('fill-blue').style.width = blue + '%';
    $('pct-blue').textContent = Math.max(0, g.meter).toFixed(0) + '%';
    $('pct-orange').textContent = Math.max(0, -g.meter).toFixed(0) + '%';
    const held = g.hoops.find((h) => h.holding !== null);
    const st = $('status');
    if (held) {
      st.textContent = `${TEAM_NAMES[held.holding]} CHARGING`;
      st.className = 'status t' + held.holding;
    } else {
      const o = g.ball.owner;
      st.textContent = o ? `${o.isHuman ? o.controller.name : TEAM_NAMES[o.team] + ' bot'} has the ball` : 'Loose ball';
      st.className = 'status';
    }
    $('wins').textContent = `${g.wins[0]} - ${g.wins[1]}`;
    $('goal').textContent = g.roundsToWin < 99 ? `FIRST TO ${g.roundsToWin}` : '';
    $('paused').style.display = g.paused ? 'block' : 'none';
    $('joinhint').style.display = g.mode === 'local' && g.dropIn && !g.humans.length ? 'inline-block' : 'none';
  },
  toast(msg, color) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    if (color !== undefined) el.style.borderColor = hex(color);
    $('toasts').prepend(el);
    setTimeout(() => el.remove(), 1800);
  },
  win(team, wins, match) {
    if (match) return; // the results box (lobby.js) covers the end of a match
    const w = $('win');
    w.textContent = `${TEAM_NAMES[team]} WINS`;
    w.className = 'win show t' + team;
  },
  hideWin() { $('win').className = 'win'; },
};

// ---- Game ----
const input = new Input(canvas);
input.setCamera(camera);
const game = new Game(renderer, scene, camera, camBase, input, hud);
const lobby = initLobby(game, hud);
if (DEV) { window.game = game; window.config = C; window.lobby = lobby; }

// ---- Tuning panel (dev only: ?dev) ----
let gui = null;
if (DEV) {
const GUI = (await import('lil-gui')).default;
gui = new GUI({ title: 'Tuning (F1)' });
const rebuild = () => { game.setup(); resize(); };
const groups = {
  Hoops: [['hoopLayout', ['corners', 'edges'], null, null, rebuild], ['rimRadius', 0.3, 2.0, 0.01, rebuild],
    ['hoopHeight', 0.6, 5, 0.1, rebuild], ['stealRadius', 0.8, 5, 0.1, rebuild], ['stealAssist', 0, 4, 0.1], ['scoreBlastRadius', 0, 8, 0.1], ['scoreBlastPush', 0, 5, 0.1], ['scoreBlastStun', 0, 2, 0.05], ['scoreBlastTeammates'],['stealBufferTime', 0, 1.5, 0.05],['hoopInset', 0, 3, 0.05, rebuild], ['beamMax', 0.05, 1, 0.01], ['beamDim', 0, 1, 0.01], ['beamFlickerSpeed', 0, 3, 0.05],    ['cornerSetback', 0, 3, 0.05, rebuild], ['hoopGuard', 0, 2, 0.05], ['hoopAO', 0, 1, 0.01, rebuild], ['hoopAORadius', 1, 10, 0.1, rebuild]],
  Match: [['teamSize', 1, 3, 1, rebuild], ['botsEnabled'], ['humansSameTeam', null, null, null, () => game.assignControllers()],
    ['scoreChunk', 0, 50, 1], ['bonusMinDistance', 0, 10, 0.25], ['rescoreWindow', 0, 15, 0.5], ['chargeRate', 1, 40, 0.5], ['chargeRamp', 0, 0.5, 0.01], ['chargeRampMax', 1, 5, 0.1], ['meterDecay', 0, 20, 0.5], ['maxHoldTime', 0, 20, 0.5], ['resetDelay', 0.5, 8, 0.5]],
  Arena: [['arenaSize', 14, 40, 1, rebuild]],
  Ball: [['gravity', 5, 50, 0.5], ['ballRadius', 0.12, 0.5, 0.01, rebuild], ['airDrag', 0, 1, 0.01], ['restitution', 0, 0.95, 0.01],
    ['wallRestitution', 0, 1, 0.01], ['rimRestitution', 0, 1, 0.01], ['groundFriction', 0, 10, 0.1], ['catchHeight', 1, 3.5, 0.05],
    ['pickupCooldown', 0, 1.5, 0.05], ['catchArmTime', 0, 0.5, 0.01]],
  Throw: [['chargeTime', 0.1, 2, 0.05], ['throwMinSpeed', 2, 20, 0.5], ['throwMaxSpeed', 8, 40, 0.5], ['throwAngle', 10, 70, 1],
    ['throwAngleBonus', -20, 30, 1], ['inheritVelocity', 0, 1.5, 0.05], ['showArc'],
    ['tapTime', 0, 0.4, 0.01], ['flickSpeed', 4, 20, 0.5], ['flickAngle', 0, 60, 1]],
  Player: [['moveSpeed', 2, 16, 0.1], ['accel', 5, 200, 1], ['decel', 5, 200, 1], ['carrySpeedMul', 0.3, 1.2, 0.01],
    ['chargeSpeedMul', 0, 1, 0.01]],
  Sprint: [['sprintMul', 1, 2, 0.05], ['sprintTime', 0, 6, 0.1], ['sprintRecharge', 0.2, 10, 0.1],
    ['sprintRestart', 0, 1, 0.05], ['botSprint']],
  Shove: [['shoveEnabled'], ['shoveRange', 0.5, 4, 0.05], ['shoveAngle', 10, 180, 1], ['shoveForce', 0, 30, 0.5],
    ['shoveStun', 0, 1.5, 0.05], ['shoveCooldown', 0, 3, 0.05], ['shoveImmunity', 0, 3, 0.05],
    ['shoveLunge', 0, 15, 0.5], ['shoveWhiffStun', 0, 1.5, 0.05], ['pickupGrace', 0, 2, 0.05]],
  Dodge: [['dodgeWindow', 0.05, 1, 0.01], ['dodgeCooldown', 0, 3, 0.05], ['dodgeSpeed', 0, 15, 0.5],
    ['dodgedStun', 0, 3, 0.05], ['dodgedTackleLock', 0, 5, 0.1], ['dodgeEscapeImmune', 0, 2, 0.05],
    ['dodgeEscapeTime', 0, 3, 0.05], ['dodgeEscapeMul', 1, 2, 0.05], ['botDodgeChance', 0, 1, 0.05]],
  Intercept: [['interceptRadius', 0, 4, 0.05], ['interceptHeight', 1, 6, 0.1], ['interceptBuffer', 0, 1, 0.05],
    ['interceptCooldown', 0, 3, 0.05], ['botInterceptChance', 0, 1, 0.05]],
  Bots: [['botReaction', 0.02, 1, 0.01], ['botAimNoise', 0, 20, 0.5], ['botPowerNoise', 0, 0.2, 0.005], ['botThrowDistance', 3, 11, 0.25]],
  Juice: [['hitStopCatch', 0, 0.2, 0.005], ['hitStopScore', 0, 0.3, 0.005], ['hitStopSteal', 0, 0.3, 0.005], ['hitStopShove', 0, 0.3, 0.005],
    ['shakeScore', 0, 1, 0.05], ['shakeSteal', 0, 1, 0.05], ['shakeShove', 0, 1, 0.05],
    ['promptFont', ['Knewave', 'Sedgwick Ave Display', 'Permanent Marker', 'Impact']], ['promptColor', ['fire', 'white']]],
};
for (const [name, items] of Object.entries(groups)) {
  const f = gui.addFolder(name);
  if (name !== 'Hoops') f.close();
  for (const [key, min, max, step, onFinish] of items) {
    const c = typeof DEFAULTS[key] === 'boolean' ? f.add(C, key)
      : Array.isArray(min) ? f.add(C, key, min) // dropdown
      : f.add(C, key, min, max, step);
    if (onFinish) c.onFinishChange(onFinish);
  }
}
const actions = {
  'Save preset': () => hud.toast(savePreset() ? 'Preset saved to this browser' : 'Could not save (storage blocked)'),
  'Copy JSON': () => {
    const s = JSON.stringify(C, null, 2);
    navigator.clipboard?.writeText(s).then(() => hud.toast('Config JSON copied'), () => console.log(s));
  },
  'Reset defaults': () => { resetPreset(); gui.controllersRecursive().forEach((c) => c.updateDisplay()); rebuild(); hud.toast('Defaults restored'); },
  'Restart round (R)': () => game.newRound(),
};
const fa = gui.addFolder('Preset');
for (const k of Object.keys(actions)) fa.add(actions, k);
gui.close();
gui.hide(); // hidden until F1, so it never sits over the meter at the top
}

// ---- Global keys ----
addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return; // typing in the menu
  if (e.code === 'Escape') lobby.onEscape();
  if (e.code === 'KeyH') $('help').classList.toggle('min');
  if (!DEV) return;
  if (e.code === 'F1' || e.code === 'Backquote') { gui.show(gui._hidden); }
  if (e.code === 'KeyR') game.newRound();
  if (e.code === 'KeyP') game.paused = !game.paused;
});
// Corner chip brings the controls boxes back after H hides them
$('help-btn').addEventListener('click', (e) => { $('help').classList.toggle('min'); e.currentTarget.blur(); });

// ---- Controls: rigid boxes in the bottom-left corner, one per joined player, in their own device's buttons ----
// Icons are Kenney "Input Prompts" (CC0) in assets/prompts.
const ic = (n, sm) => `<img${sm ? ' class="sm"' : ''} src="assets/prompts/${n}.png" alt="">`;
const cell = (icons, word) => `<div class="ico">${icons}</div><div class="w">${word}</div>`;
const CONTROLS = {
  kbm: { title: 'Mouse + keys', rows: [
    [ic('keyboard_w', 1) + ic('keyboard_a', 1) + ic('keyboard_s', 1) + ic('keyboard_d', 1), 'Move'],
    [ic('mouse_move'), 'Aim'],
    [ic('mouse_left'), 'Throw'],
    [ic('keyboard_space'), 'Tackle'],
    [ic('keyboard_q'), 'Dodge'],
    [ic('keyboard_shift'), 'Sprint'],
    [ic('keyboard_f'), 'Grab'],
  ] },
  pad: { title: 'Gamepad', rows: [
    [ic('xbox_stick_l'), 'Move'],
    [ic('xbox_stick_r'), 'Aim'],
    [ic('xbox_rb'), 'Throw'],
    [ic('xbox_button_color_x'), 'Tackle / Dodge'],
    [ic('xbox_rt'), 'Sprint'],
    [ic('xbox_button_color_a'), 'Grab'],
    [ic('xbox_button_menu'), 'Pause'],
  ] },
  kb2: { title: 'Keyboard 2', rows: [
    [ic('keyboard_arrows_all'), 'Move'],
    [ic('keyboard_enter'), 'Throw'],
    [ic('keyboard_shift'), 'Tackle'],
    [ic('keyboard_ctrl'), 'Dodge'],
    [ic('keyboard_apostrophe'), 'Sprint'],
    [ic('keyboard_semicolon'), 'Grab'],
  ] },
};
const SYS = () => `<div class="box sys"><div class="grid">${cell(ic('keyboard_escape'), 'Menu')}${cell(ic('keyboard_h'), 'Hide')}`
  + (DEV ? `${cell(ic('keyboard_r'), 'Restart')}${cell(ic('keyboard_p'), 'Pause')}${cell(ic('keyboard_f1'), 'Tuning')}` : '') + '</div></div>';
const deviceBox = (c, who, team, online) => `<div class="box ${team !== undefined ? 't' + team : ''}"><div class="head"><span class="who">${who}</span><span class="dev">${c.title}</span></div>`
  + `<div class="grid">${c.rows.filter(([, w]) => !(online && w === 'Pause')).map(([g, w]) => cell(g, w)).join('')}</div></div>`;
let helpSig = '';
function renderHelp() {
  let sig, html = '';
  if (game.mode !== 'local') {
    // Online: one player per computer. Show the buttons of whichever device they touched last.
    const mine = game.players.find((p) => p.controller && p.controller.key === game.localKey);
    const dev = input.lastDevice;
    sig = 'online|' + dev + '|' + (mine ? mine.team + mine.controller.name : '');
    if (sig === helpSig) return;
    helpSig = sig;
    if (mine) html = deviceBox(CONTROLS[dev] || CONTROLS.kbm, mine.controller.name, mine.team, true);
  } else {
    const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
    const joinedKeys = new Set(game.humans.map((h) => h.key));
    const unjoined = pads.filter((p) => !joinedKeys.has('pad' + p.index)).length;
    sig = 'local|' + game.humans.map((h) => h.key + h.name).join() + '|' + unjoined + '|' + game.players.map((p) => p.team).join();
    if (sig === helpSig) return;
    helpSig = sig;
    for (const h of game.humans) {
      const p = game.players.find((pl) => pl.controller === h);
      html += deviceBox(CONTROLS[h.kind] || CONTROLS.pad, h.name, p ? p.team : undefined, false);
    }
    // Room for another player: show how to join
    if (game.dropIn && game.humans.length && game.humans.length < game.players.length) {
      html += `<div class="box join"><div class="head"><span class="dev">Add a player</span></div><div class="grid">`
        + cell(ic('xbox_button_color_a'), 'Gamepad') + (unjoined ? '' : cell(ic('keyboard_enter'), 'Keyboard 2')) + '</div></div>';
    }
  }
  $('cards').innerHTML = html + SYS();}// ---- Loop ----
let last = performance.now();
let helpTick = 0;
function loop(now) {
  const dt = (now - last) / 1000;
  last = now;
  game.frame(dt);
  if (++helpTick % 20 === 0) renderHelp();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
