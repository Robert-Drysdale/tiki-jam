// Every tunable number lives here. The tuning panel (F1) edits this object live.
// Units: metres, seconds, m/s. Maps 1:1 onto a future Unreal UDataAsset (x100 for cm).

export const DEFAULTS = {
  // --- Match ---
  teamSize: 1,           // players per team (1-3); humans take slots first, bots fill the rest
  botsEnabled: true,
  humansSameTeam: false,  // false = P1 blue, P2 orange...; true = humans co-op vs bots
  bonusMinDistance: 3.5,  // shots from closer than this (horizontal, to the rim) get no chunk and no blast
  rescoreWindow: 4,       // re-scoring a ball you stole into the SAME hoop within this many seconds: no chunk, no blast
  scoreChunk: 8,       // instant meter jump toward the scoring team when the ball goes in
  chargeRate: 8,         // meter units per second while a hoop holds the ball (meter is -100..+100)
  chargeRamp: 0.08,       // rate grows by this fraction per second the hoop keeps holding (urgency)
  chargeRampMax: 2.5,     // cap on the ramp multiplier
  meterDecay: 0,          // meter drift back toward 0 per second when no hoop holds the ball
  maxHoldTime: 0,         // seconds a hoop holds before popping the ball out (0 = holds forever)
  resetDelay: 3,          // seconds on the win screen before the next round
  roundsToWin: 3,         // match: first team to win this many rounds (a round = the tug meter hitting 100%)
  gameLength: 'normal',   // match: 'short' / 'normal' / 'long' = meter fills 1.4x / 1x / 0.7x as fast (chargeRate + scoreChunk)
  botsFill: true,         // match: empty slots are bots (false = idle dummies)

  // --- Arena ---
  arenaSize: 24,          // square edge length
  hoopLayout: 'corners',  // 'corners' = 4 hoops, one per corner; 'edges' = 8 hoops, 2 per wall
  cornerSetback: 0.6,     // corner layout: hoop anchor distance in from the corner along the diagonal
  hoopAO: 0.35,           // fake ambient-occlusion shadow in each hoop's corner: darkness at the corner (0 = off)
  hoopAORadius: 3,        // m, how far the corner shadow spreads from the corner (clipped at the walls)
  hoopHeight: 1.5,        // rim height (low, chest-high nets)
  hoopInset: 0.85,        // rim centre distance out from the anchor point
  rimRadius: 1.2,         // goal size
  hoopGuard: 0.6,         // no-catch zone: ball above a rim and within rimRadius + this can't be caught
  beamMax: 0.8,           // held-hoop light beam: brightest it ever gets (opacity cap)
  beamDim: 0.85,          // how far the flicker dims the beam below beamMax (0 = steady, 1 = can go fully dark)
  beamFlickerSpeed: 1,    // flicker frequency multiplier (1 = the current fast electric flicker)
  rimTube: 0.05,
  scoreBlastRadius: 3.4,  // score explosion: players closer than this to the hoop get blown back (0 = off)
  scoreBlastPush: 1.5,    // ...and slide out to this far beyond the blast radius
  scoreBlastStun: 0.6,    // stumble time after being blown back
  scoreBlastTeammates: true, // the scoring team gets blown back too (it's an explosion)
  stealAssist: 1.5,      // within stealRadius + this of an enemy-held hoop, X steals instead of tackling
  stealBufferTime: 0.5,   // an early steal press is remembered this long and fires as you enter the zone
  stealRadius: 2.6,     // horizontal distance from hoop to tap it out

  // --- Ball ---
  gravity: 22,            // ~2.2x earth: short hang time, decisive landings
  ballRadius: 0.24,
  airDrag: 0.12,          // fraction of velocity lost per second in the air
  restitution: 0.55,      // ground bounce
  wallRestitution: 0.6,
  rimRestitution: 0.45,
  groundFriction: 3.0,    // rolling slowdown per second on the ground
  catchHeight: 2.1,       // max ball height a player can grab it at
  pickupCooldown: 0.35,   // thrower can't re-grab their own throw for this long
  catchArmTime: 0.15,     // nobody can catch a fresh throw for this long (stops point-blank blocks)

  // --- Throw ---
  chargeTime: 1.2,      // seconds to full power
  throwMinSpeed: 9.5,
  throwMaxSpeed: 18.5,
  throwAngle: 58,         // launch elevation in degrees at zero charge (short = high lob)
  throwAngleBonus: -14,   // elevation change at full charge (long = flatter, 44 deg)
  inheritVelocity: 0.5,   // fraction of thrower's velocity added to the ball
  showArc: true,          // dotted trajectory preview while charging
  promptFont: 'Knewave',  // over-head prompt font: free brush fonts (Google Fonts) or 'Impact'
  promptColor: 'fire',    // over-head prompt fill: 'fire' (yellow to red) or 'white'
  tapTime: 0.14,          // release faster than this = quick flick instead of a charged throw
  flickSpeed: 11,         // flick: fast, flat pass / escape throw
  flickAngle: 26,

  // --- Player ---
  moveSpeed: 7.0,
  accel: 65,
  decel: 32,              // lower = more slide when you let go
  carrySpeedMul: 0.88,
  chargeSpeedMul: 0.45,   // move speed multiplier while charging a throw
  // Sprint (hold RT): faster, but runs off a small tank that refills when you let go
  sprintMul: 1.35,        // move speed multiplier while sprinting
  sprintTime: 2.0,        // seconds of sprint in a full tank (0 = unlimited)
  sprintRecharge: 3.0,    // seconds to refill an empty tank
  sprintRestart: 0.25,    // once empty, tank must refill to this fraction before you can sprint again
  botSprint: true,        // bots sprint to chase, fetch, steal and escape
  playerRadius: 0.4,
  playerHeight: 1.6,

  // --- Shove ---
  shoveEnabled: true,
  shoveRange: 1.7,
  shoveAngle: 55,         // cone half-angle in degrees
  shoveForce: 17,         // knockback: big enough to actually separate people
  shoveStun: 0.35,
  shoveCooldown: 1.4,
  shoveImmunity: 0.9,     // after recovering from a shove, can't be shoved again for this long
  shoveLunge: 6,          // shover lunges forward this fast (commitment)
  shoveWhiffStun: 0.45,   // miss = stumble for this long
  // --- Intercept (A) ---
  interceptRadius: 2.2,   // horizontal reach to snatch a ball out of the air
  interceptHeight: 3.6,   // highest ball you can reach (normal catches stop at catchHeight)
  interceptBuffer: 0.4,   // an early press keeps trying for this long
  interceptCooldown: 0.6, // can't spam it
  botInterceptChance: 0.4, // chance a bot in range goes for an enemy throw
  pickupGrace: 0.5,      // can't be tackled for this long after getting the ball

  // --- Dribble steal / dodge trick ---
  // Tackling the ball carrier steals the ball straight into the tackler's hands.
  // The carrier's answer is the DODGE trick (A): usable anytime with the ball, running or still.
  // Time it right and the tackle passes through you; the tackler whiffs and stumbles.
  dodgeWindow: 0.3,       // tackles pass through you for this long after pressing
  dodgeCooldown: 0.9,     // can't dodge again straight away (no spamming)
  dodgeSpeed: 7,          // sidestep burst (in your stick direction, or sideways if you're not pushing one)
  // Outplay reward when a dodge beats a tackle:
  dodgedStun: 1.1,        // tackler stumbles this long (a plain miss is shoveWhiffStun)
  dodgedTackleLock: 2.5,  // tackler can't tackle again for this long
  dodgeEscapeImmune: 0.7, // dodger can't be tackled by anyone for this long
  dodgeEscapeTime: 1.0,   // dodger gets a speed burst for this long...
  dodgeEscapeMul: 1.3,    // ...at this speed multiplier (stacks with sprint)
  botDodgeChance: 0.5,    // chance a bot carrier tries a dodge when a tackler is close (per decision)

  // --- Bots ---
  botReaction: 0.18,      // seconds between decisions
  botAimNoise: 3.5,       // degrees of aim error
  botPowerNoise: 0.035,   // power error (0..1 scale)
  botThrowDistance: 6.5,  // preferred distance from target hoop

  // --- Juice ---
  hitStopCatch: 0.05,
  hitStopScore: 0.1,
  hitStopSteal: 0.08,
  hitStopShove: 0.07,
  shakeScore: 0.35,
  shakeSteal: 0.25,
  shakeShove: 0.15,
};

const KEY = 'tikiJam.config.v2'; // v2: anti-scrum defaults (old v1 presets are ignored)

export const config = { ...DEFAULTS };

export function loadPreset() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) Object.assign(config, JSON.parse(raw));
  } catch (e) { /* storage unavailable: run with defaults */ }
}

export function savePreset() {
  try { localStorage.setItem(KEY, JSON.stringify(config)); return true; } catch (e) { return false; }
}

export function resetPreset() {
  Object.assign(config, DEFAULTS);
  try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
}
