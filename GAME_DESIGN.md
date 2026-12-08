# Tiki Jam: Game Design Reference

The living record of every feature, input and rule in the game. **Kept in sync with the code.** Anything added, changed or removed is updated here and logged in the [Changelog](#changelog) at the bottom, so nothing gets lost.

Default values are shown in `code` (key name in `src/config.js` / F1 tuning panel). Units: metres, seconds, m/s.

---

## 1. Concept

- Isometric, 2-team "hoop tug-of-war". Capsule ("tic-tac") players throw a ball into any of 4 corner basketball hoops.
- A hoop holding a team's ball drags a shared meter toward that team. Fill it to your side to win.
- Opponents take it back by stealing the ball out of the hoop.
- Feel target: *Stick Fight*: weighty, deterministic, maths-driven physics (custom, no physics engine) so it ports 1:1 to Unreal later.
- Platform now: browser prototype (Three.js), hosted on GitHub Pages (https://robert-drysdale.github.io/tiki-jam/). **Online 2v2 for friends** through a lobby code (section 14), plus offline practice vs bots. Bots fill empty slots.

## 2. Match and win rules

| Rule | Detail |
|---|---|
| Teams | BLUE vs ORANGE. `teamSize` = 1 (1–3) per team: the default game is a 1v1 (2v2 and 3v3 are still in F1 > Match). Humans take slots first, bots fill the rest. |
| Joining (practice) | **Practice mode only** (online uses the lobby, section 14). Nobody is in at load: all slots are bots** and a pulsing "[A] Press any button on your controller to play" pill (Kenney Xbox A icon) shows under the meter. The first device to press becomes P1 (blue), the next P2, and so on. Each joiner replaces a bot. |
| Human team assignment | `humansSameTeam` off: P1 blue, P2 orange, alternating. On: all humans co-op vs bots. |
| Tug meter | One shared value from −100 (orange) to +100 (blue), starts at 0. |
| Score chunk | Getting the ball in instantly moves the meter `scoreChunk` = 8 toward the scorer, and sets off the score blast. All-bot match median went from 1.9 min to 0.85 min (12 gave 0.54 min, felt too short). |
| No bonus for cheap goals | A goal still scores and charges, but gets **no chunk and no blast** if it's (a) shot from closer than `bonusMinDistance` 3.5 m to the rim, or (b) a ball your team stole out of that same hoop less than `rescoreWindow` 4 s ago. Stops "steal it, dunk it straight back" from snowballing a win, because the defenders right there aren't blown away and can steal it straight back. Toast says "(quick re-score / too close: no bonus)". In all-bot matches this hit 1 of 72 goals and match length was unchanged (median ~0.8 min); it's mainly aimed at human players. |
| Charging | While a hoop holds the ball, the meter moves toward the scoring team at `chargeRate` = 8 /s. |
| Charge ramp | The rate grows the longer that hoop holds: × (1 + `chargeRamp` 0.08 × seconds held), capped at `chargeRampMax` 2.5×. |
| Meter decay | `meterDecay` = 0 (off). If set, the meter drifts back to 0 while no hoop holds the ball. |
| Win (round) | Meter reaches ±100. Win banner, team win count +1, new round after `resetDelay` = 3 s. |
| Win (match) | First team to `roundsToWin` = 3 round wins (lobby choice: 1 / 3 / 5). The match then ends: online everyone sees a results box and the host sends everyone back to the lobby; practice offers Play again / Back to title. HUD shows "FIRST TO N" under the status line. |
| Game length | Lobby choice **Short / Normal / Long** (`gameLength`): the meter fills 1.4× / 1× / 0.7× as fast (scales `chargeRate` 8 and `scoreChunk` 8, applied when the match starts). |
| Bot fill | `botsFill` = on: slots without a human are bots; off: they are idle dummies. |
| Max hold | `maxHoldTime` = 0 (off). If set, a hoop spits the ball out after that many seconds. |
| Round start | Players line up on their own half, ball tips off from centre with a small random drift. |
| Tip-off rule | A tip-off ball that nobody has touched cannot score. |

## 3. Arena

- Square pitch, `arenaSize` = 24 m, with low walls (ball walls are infinitely tall and invisible above the low wall).
- 4 quadrants: **visual only** (slightly different floor greys, quadrant lines, centre circle). No gameplay effect.
- Floor is a **mid-dark grey** (walls darker still) so the floor status rings and hoop zones stand out.
- **4 hoops, one in each corner** (`hoopLayout` = `corners`), set in along the diagonal toward the centre. Every hoop is open to both teams.
  - Anchor point `cornerSetback` = 0.6 m in from the corner; the rim centre sits a further `hoopInset` = 0.85 m in.
- Alternative layout `edges`: 8 hoops, 2 per wall, centred on each quadrant's side. Switch it in F1 > Hoops.
- **Hoop look: just a floating rim and a white wire net.** No post, no backboard. They were only visual; nothing ever collided with them.
- **Default nets are big and low:** rim height `hoopHeight` = 1.5 (about chest height), **goal size** rim radius `rimRadius` = 1.2. The net and the scoring check scale with it.
- **No-catch zone:** a ball above a rim, within `rimRadius` + `hoopGuard` 0.6 m of its centre, can't be caught. Without this, low nets were nearly impossible to score in: anyone standing nearby caught the ball as it came down. Once the ball drops below the rim it's a live rebound again.
- All hoop settings are in the **F1 > Hoops** folder (open by default): layout, rim radius (0.3–2.0), height (0.6–5), steal radius, inset, corner setback, no-catch zone. Changing a size rebuilds the arena and restarts the round.
- Bots adapt to any height and size (see Bots). Measured bot shot accuracy:

| Height | Rim radius | Accuracy |
|---|---|---|
| 1.5 (default) | 1.2 (default) | 92% |
| 1.0 | 1.2 | 90% |
| 0.8 | 0.6 | 63% |
| 3.0 | 0.48 | 39% |
| 3.0 | 1.2 | 88% |
| 4.5 | 0.8 | 53% |
| 4.5 | 1.2 | 78% |

- With corners, the ball is picked up ~7 m from the nearest hoop (vs ~4 m with edges), so fewer possessions reach a shot.

## 4. Ball

**States:** `free` (loose or in flight) → `carried` → `free` → `hoop` → `carried` (stolen) …

- Gravity `gravity` = 22 (~2.2× earth: short hang time, decisive landings). Air drag `airDrag` = 0.12.
- Bounces: ground `restitution` 0.55, walls `wallRestitution` 0.6, rim `rimRestitution` 0.45. Rolling slowdown `groundFriction` 3.0.
- Rim is a real torus: balls can clip it and bounce off.
- **Scoring:** the ball must pass *downward* through the rim disc (inside rim radius). Up-through doesn't count.
- The team that last threw or held the ball is the scoring team.
- A ground shadow blob straight under the ball shows its height in the iso view. It is the ball's only shadow (the ball casts no sun shadow).
- Hoops (rim and net) cast no shadows. Players and walls still do.

### Picking up and catching
- Walk into a loose ball to grab it (closest eligible player wins), as long as it's below `catchHeight` = 2.1.
- Nobody can catch a fresh throw for `catchArmTime` = 0.15 s (stops point-blank blocks).
- The thrower can't re-grab their own throw for `pickupCooldown` = 0.35 s.
- Stunned players can't pick up.
- Nobody can catch a ball in a hoop's no-catch zone (above the rim and within `rimRadius` + `hoopGuard`; see Arena).

## 5. Players and movement

- Capsule body in team colour with a dark visor showing facing. Ring on the floor in team colour (solid for humans, 75% for bots), name label above (P1, P2…, BOT).

### Floor indicators (under every tic-tac)
Everything is drawn flat on the floor, in **two layers that never mix**, so you can read everyone's state at a glance. All of it shows for bots too.

**Team layer (inner, team colour only): who you are and who has the ball.** These never change colour for status.

| State | What you see |
|---|---|
| **Team** | Thin team-colour ring under the tic-tac, with a small team-colour **arrow** stuck to its outer edge pointing where the tic-tac faces. |
| **Has the ball** | Glowing team-colour **aura**: a soft column of light around the body (bright at the feet, fading upward) plus a glow pool on the floor. Breathes slowly and gently. |

**Status layer (outer, neutral colours): what you can do right now.** The gauges only use the **front half** of the circle (from the front round to just past each side), so the tic-tac's body can never hide them in the iso view.

| State | What you see |
|---|---|
| **Sprint tank** | Cyan gauge on the **left**, filling from the front. Shown while sprinting or while the tank isn't full; grey when run dry. A dark track shows the full length. Dust puffs while sprinting. |
| **Tackle cooldown** | Yellow gauge on the **right**, only while your tackle recharges (never while carrying). Pale gold while recharging. |
| **Stunned** (whiffed / dodged / tackled / blown back) | No floor bar: the body sways slowly in a dizzy circle. Sprint and X gauges step aside, since you can't use them. |
| **Just got tackled** (stun + post-tackle recovery, can't be tackled) | A saturated red **light beam** rises around the body (about head height, deliberately shorter than the ball-holder aura column so the two don't clash), fading upward, in the same look as a scoring hoop's beam. It pulses at the hoop's fast pulse and flares brighter for the first instant of the hit. Red **embers** puff out on impact and keep drifting up while it lasts. No floor graphics. Gone within 0.5 s (fades over its last 0.3 s), even if you're still stunned or protected. |
| **Can't be tackled** (pickup grace) | A wide, soft **white glow patch** under you (radius about 1.75 m, well past the carrier aura so it shows over it). It slams in big and bright, then shrinks and fades out over the grace time. **Only shows when you pick up the ball** (not after a tackle, a dodge or any other protection). |
| **Dodge window and breakaway** (tackles pass through) | Round, translucent **yellow bubbles** pop out around your body and float up and outward, swelling then popping. A few small bubbles during the dodge window (about 5), a trickle through the breakaway, plus a burst of 6 on a successful dodge. **Never on a pickup or steal.** Different from sprint dust: round, yellow, spawned around the whole body and floating (sprint dust is small white cubes kicked up behind your feet). |

- Throw charge: no bar. Shown by the body squashing as it charges, the glowing arc preview, and the RELEASE! prompt.
- `moveSpeed` 7.0, fast acceleration `accel` 65, slight slide on release `decel` 32.
- Carrying slows you to `carrySpeedMul` 0.88. Charging a throw slows you to `chargeSpeedMul` 0.45 (taps don't slow you).
- Facing: aim input wins; otherwise you face your movement direction.

### Sprint (hold RT on gamepad)
- Hold while moving to run at `sprintMul` 1.35× speed (7.0 → ~9.45 m/s; stacks with the carry slowdown, so carriers can sprint too). The body leans further forward.
- Runs off a small **sprint tank**: `sprintTime` 2.0 s of sprint when full, refilling over `sprintRecharge` 3.0 s whenever you're not sprinting.
- Run it dry and you must wait until it refills to `sprintRestart` 25% before sprinting again (stops flicker at empty).
- Sprint stops while stunned and while charging a throw (past the tap window).
- The tank shows as a cyan gauge on the left of your floor ring (see Floor status ring), with dust puffs while sprinting.
- `sprintTime` 0 = unlimited sprint.
- This is a sprint-only tank. It doesn't limit tackles or anything else (the rejected "stamina bar" was a limit on contact).
- Movement is screen-relative: "up" on the stick/keys is up on screen.
- Players physically push apart (no overlapping).

## 6. Actions

### Throw (hold to charge)
- Hold throw to charge (0 → full in `chargeTime` = 1.2 s, a slower ramp being tested; was 0.75 s), release to throw where you're facing.
- Speed goes from `throwMinSpeed` 9.5 → `throwMaxSpeed` 18.5 with charge.
- Angle: `throwAngle` 58° at zero charge (high lob), flattening by `throwAngleBonus` −14° at full (44°).
- Thrower's movement adds `inheritVelocity` = 50% to the ball.
- Aim preview shows while charging (humans only; `showArc` toggle), a slick, flat-colour **dashed ribbon** in team colour lying face-up along the predicted flight (it widens a little toward the landing), ending in a solid **arrowhead**, and a **landing marker** (filled disc, thin ring and a soft, dim light beam) that pulses like a held hoop.
- No charge bar: the body squashes as it charges and the arc preview grows.

### Quick pass / flick (tap throw)
- Release within `tapTime` = 0.14 s → a fast, flat flick instead of a charged throw: `flickSpeed` 11 at `flickAngle` 26°.
- The escape / pass option when pressured. No slowdown.

### Score blast (when the ball drops into a hoop)
- Scoring sets off an explosion at the hoop. Everyone within `scoreBlastRadius` 3.4 m of it is blown back so they slide out to about 4.9 m (`scoreBlastPush` 1.5 m past the blast edge, well outside the 2.6 m steal zone). They stumble for `scoreBlastStun` 0.6 s.
- Purpose: the scoring team gets a moment of charge, and defenders camped at the hoop can't instantly steal it back.
- Hits both teams by default (`scoreBlastTeammates` = on). Players behind the hoop are bent out toward the pitch instead of into the wall.
- Visual: a team-colour shockwave ring and flash spreading across the floor, plus a burst of sparks.
- Measured in bot matches: median time a ball stays in a hoop went from 0.15 s to 1.4 s, and a 3-minute all-bot match reached a win (before: the meter barely moved).
- Tune in F1 > Hoops (radius 0 = off).

### Steal (interact near an enemy-held hoop)
- If the ball sits in a hoop scored by the other team and you're within `stealRadius` = 2.6 m (horizontal) of that hoop, interact takes the ball straight into your hands. The steal zone is drawn on the floor around every hoop.
- **Near an enemy-held hoop, X always means steal, never tackle.** Within `stealRadius` + `stealAssist` 1.5 m, pressing interact can't start a tackle. If you're still outside the zone, the press is remembered for `stealBufferTime` 0.5 s and the steal fires the moment you step in. This stops you lunging into a defender and bouncing back out of the ring.
- So defenders standing in the zone can't be tackled by someone going for the steal; just walk past them.
- A team can't steal its own ball back out.
- A press while you're stumbling (e.g. just after a score blast) is also remembered as a steal attempt and fires within 0.5 s of recovering, if you're in the zone.
- Prompt "[button] STEAL!" appears only when you're inside the steal zone, i.e. when a press will work right now (e.g. blue (X) on gamepad, SPACE keycap on keyboard).

### Input reliability
- Button presses (interact, dodge) are held until the game simulation actually uses them. The sim runs at a fixed 120 Hz; on faster screens, or during hit-stop freezes, some rendered frames have no sim step, and presses in those frames used to be lost.

### Tackle (interact anywhere else, without the ball)
Full contact: you can tackle **any** enemy, with or without the ball, on a recharging cooldown. (Config keys still use the old name `shove…`.)
- A committed lunge forward (`shoveLunge` 6) that hits enemies in a cone (`shoveAngle` 55° either side) within `shoveRange` 1.7 m.
- **Hit:** victim is knocked back (`shoveForce` 17) and stunned `shoveStun` 0.35 s, then can't be tackled again for `shoveImmunity` 0.9 s.
- **Miss:** the tackler stumbles for `shoveWhiffStun` 0.45 s.
- Cooldown `shoveCooldown` 1.4 s. Carriers can't tackle.
- **Dribble steal:** tackling the ball carrier takes the ball **straight into the tackler's hands**, unless they dodge (below).
- **Pickup grace:** a player who just got the ball can't be tackled for `pickupGrace` 0.5 s. They get the soft white glow patch for exactly that time (it's tied to picking up the ball, not to other immunity).
- `shoveEnabled` toggles tackling entirely.

### Intercept (A on gamepad, without the ball)
- Snatch a ball out of the air and keep running with it. Works on any free ball in flight (enemy shot, pass, rebound) that is within `interceptRadius` 2.2 m horizontally and between half catch height and `interceptHeight` 3.6 m.
- Press a little early and it keeps trying for `interceptBuffer` 0.4 s. Then `interceptCooldown` 0.6 s before you can try again, so it can't be spammed.
- Can't grab out of the no-catch zone just above a rim (no goaltending), and can't re-grab your own throw for the pickup cooldown.
- The body stretches up as you reach. On success: hop, team-colour sparks, "INTERCEPTED!" toast for enemy balls. A green "(A) GRAB!" prompt shows when a ball is nearly in reach.
- Bots go for about `botInterceptChance` 40% of enemy throws that pass within reach (about 1.3 per minute in all-bot matches).
- Tuning: F1 > **Intercept** folder.

### Dodge: dribble trick (X on gamepad, while carrying)
On gamepad, X is one context button: **without the ball it tackles / steals, with the ball it dodges.** Carriers can't tackle, so the two never clash.
The carrier's answer to the tackle. It's an extra move: the tackle itself is unchanged.
- Usable **anytime you have the ball: running, standing, or charging a throw.**
- Pressing gives a quick sidestep burst (`dodgeSpeed` 7) in the direction you're pushing the stick, or sideways if you're not pushing one. The body does a spin.
- Tackles **pass straight through you** for `dodgeWindow` 0.3 s, then there's `dodgeCooldown` 0.9 s before you can dodge again (no spamming).
- **Dodged tackle = you outplayed them.** You keep the ball, with a yellow burst, a short hit-stop and a "DODGED!" toast. Then:
  - The tackler **whiffs badly**: slides on past and stumbles for `dodgedStun` 1.1 s (a plain miss is only 0.45 s), and **can't tackle again** for `dodgedTackleLock` 2.5 s.
  - You get a **breakaway**: nobody can tackle you for `dodgeEscapeImmune` 0.7 s, and you get a `dodgeEscapeMul` 1.3× speed burst for `dodgeEscapeTime` 1.0 s (stacks with sprint). Yellow dodge bubbles keep coming, thinner, through the breakaway.
- **Too early or too late:** the tackle lands, and the ball is stolen.
- Visual: the body spins, and round yellow bubbles pop out around you during the window (plus a burst on a successful dodge). No cooldown gauge (removed).
- Prompt for human carriers when an enemy is within 3 m: blue "(X) DODGE" on gamepad (Q / R-CTRL keycap on keyboard).
- Tuning: F1 > **Dodge** folder.

## 7. Controls

| | Move | Aim | Sprint (hold) | Throw (hold · tap = quick pass) | Tackle / Steal | Dodge (with ball) | Intercept | Pause | Join |
|---|---|---|---|---|---|---|---|---|---|
| **Gamepad** (up to 4, the default test device) | Left stick | Right stick | **RT** | **RB** (LT also works) | **X** | **X** (same button: dodges when you have the ball) | **A** | **Start** (practice only, joined pads) | Press **any button** except Start |
| **Mouse + keys** | WASD | Mouse | Left Shift or I | Left click or J | Space, E, K or right click | Q or L | F or U | Esc = menu (P = dev only) | Press WASD, Space, J, E or K (practice) |
| **Keyboard 2** | Arrows | (faces movement) | Numpad 2 or ' | Enter, Numpad Enter or Numpad 0 | Right Shift, Numpad . or / | Right Ctrl, Numpad 1 or . | Numpad 3 or ; | Esc = menu (P = dev only) | Press Enter (practice) |

- Drop-in (practice only): any device joins by pressing its join input and takes over a bot slot. Player numbers follow join order.
- **Online:** one player per computer. Keyboard + mouse and a gamepad are merged into one input and can be used interchangeably (the controls box and button prompts follow whichever you touched last). Keyboard 2 is practice-only.
- Global keys (H, R, P, F1) and mouse clicks never join a player, so clicking to focus the window doesn't add an idle keyboard player.
- Stick dead zone 0.2.

### Global keys
| Key | Action |
|---|---|
| H | Minimise / expand the controls panel (also the corner button) |
| Esc | Menu box (Resume / Leave). Online the match keeps running for everyone; practice pauses. |
| R, P, F1 or ` | **Dev only** (open the game with `?dev`): restart round, pause, tuning panel |

## 8. Bots

Think every `botReaction` = 0.18 s (±30%), steer every physics step. Roles each tick, in priority:

0. **Dodge:** if I'm carrying (running or still) and an enemy with a ready tackle is within tackle range + 0.6 m, try a dodge (`botDodgeChance` 50% per decision, so they can be beaten). Bots dodge ~25% of tackles on them.
- **Sprint** (`botSprint` on): bots hold sprint when chasing a carrier, fetching a loose ball, going to steal, or evading, if the target is over 2.5 m away. They only start a sprint with over 40% tank left, keeping some in reserve. They never sprint while lining up a shot or holding a zone.
1. **Tackle:** only an enemy carrier, or an enemy about to steal from our hoop, inside 80% of tackle range, and only if that enemy isn't immune/stunned.
   - 60% chance per decision. Bots can't predict a dodge, so they sometimes tackle straight into one.
2. **Ball in enemy hoop:** closest bot goes to **steal**; teammate **supports** further out.
3. **Ball in our hoop:** **defend**. Closest body-blocks between hoop and nearest threat; other marks the threat.
4. **I carry the ball:**
   - Pick the best hoop (far from enemies, near me) and go to a throw spot.
   - **The spot adapts to the current hoop height and throw tuning.** Bots work out their real shooting range from the physics: the closest and farthest distance any throw power can drop the ball through a rim at that height.
     - They prefer `botThrowDistance` = 6.5 m, pulled inside that range if it isn't makeable.
     - If the ball would come in flatter than 30° from there (e.g. very high nets, where it crosses the rim near the top of its arc and clips the rim), they move to the distance with the steepest drop instead.
     - The spot is kept inside the walls.
   - Shoot by solving the exact power for the arc, plus aim noise `botAimNoise` 3.5° and power noise `botPowerNoise` 0.035.
   - Under pressure: shoot early if inside that range with a near-best drop angle.
   - Under pressure out of range (and past pickup grace): **flick-pass** to an open teammate with a clear lane, else **evade** away from the presser.
5. **Enemy carries:** closest bot **chases** (presses); the other plays **zone**, sitting in the shooting lane ~5 m out from the hoop the carrier is nearest (contests the shot without camping the rim).
6. **Teammate carries:** get **open** away from the carrier.
7. **Loose ball:** closest bot that's allowed to pick up **fetches**; the other holds **space** ~6 m off on its team's flank (teams mirror flanks so support players don't stack).

## 9. HUD and feedback

- **Top, all centred on the screen:** tug meter bar (blue fill vs orange), then a row with blue % on the left, round wins "0 - 0" exactly in the middle, orange % on the right, then the status line, the join pill, then toasts.
- Status line: "BLUE CHARGING" / "P1 has the ball" / "ORANGE bot has the ball" / "Loose ball".
- Toasts (stacked under the status line / join pill, centred): scored, stolen back, hoop spat it out, player joined, preset saved.
- Win banner "BLUE WINS".
- Floor indicators under every player: team ring and ball carrier (inner team layer); sprint, tackle/dodge readiness, stun and can't-be-tackled shield (outer status layer). See Players > Floor indicators.
- Context prompts above human players, drawn with that player's device button icon (Kenney Input Prompts: blue X, RB bumper, or key / mouse icons like SPACE / left click / ENTER):
  - "[throw] HOLD TO THROW" while carrying, then "RELEASE!" while charging. Both fade out after 3 throws.
  - "[action] STEAL!" when in steal range. Always shown.
  - Also "[A] GRAB!" (ball in reach) and "[X] DODGE" (enemy close while you carry).
  - **Look:** fighting-game title style. Free brush font `promptFont` (default **Knewave**; also Sedgwick Ave Display, Permanent Marker from Google Fonts, or the old Impact), slightly slanted, with a deep dark extrusion down-right, a thick black outline and a thin white sticker edge. Fill is `promptColor`: **fire** (yellow to orange to red, default) or white. Both are dropdowns in F1 > Juice. The button glyph keeps its own colour.
- **Controls boxes** (bottom-left corner, stacked, 200 px wide). Plain modern UI: solid dark boxes with square-ish corners (4 px), a thin border, a coloured left edge and the same heavy, blocky system font as the top bar (uppercase, soft drop shadow). The fighting-game look is kept for the over-head prompts only.
  - One box per joined player, showing *only that player's device*: an upright team-colour tag with their name (P1, P2...) and the device name, then one row per control (icon column + word): Move, Aim, Throw, Tackle, Dodge, Sprint, Grab (gamepad: Move, Aim, Throw, Tackle / Dodge, Sprint, Grab, Pause). Left edge in team colour.
  - While a slot is free: an "Add a player" box (yellow edge) with [A] Gamepad and [Enter] Keyboard 2 (the Keyboard 2 row hides when an unjoined pad is connected).
  - Last box, in two columns: [R] Restart · [P] Pause · [F1] Tuning · [H] Hide.
  - **Shown by default.** H hides them, leaving a small "[H] Controls" chip in the bottom-left corner; click it or press H to bring them back.
  - Updates live as players join and pads connect.
- **Button icons** everywhere (controls boxes, over-head prompts, join pill) are from **Kenney Input Prompts** (CC0, kenney.nl, v1.5a): Xbox Series and Keyboard & Mouse, 128 px PNGs copied into `assets/prompts` (licence file alongside). The over-head prompts draw the icon with a hard dark drop shadow and fall back to the old drawn glyph only until the icons load.
- Every hoop has a faint white steal-zone outline on the floor.
- Every hoop's corner has a soft fake ambient-occlusion shadow on the floor: darkest right in the arena corner, fading out (clipped at the walls). In the edge layout it starts from the wall point behind the hoop. `hoopAO` 0.35 (darkness at the corner, 0 = off) and `hoopAORadius` 3 m, both in F1 > Hoops.
- **Hoop held: the whole hoop goes the scoring team's colour**, so it's obvious who is gaining:
  - rim glows and pulses (pulse speeds up smoothly as the charge ramps);
  - net turns team colour and spins;
  - steal zone becomes a solid team-colour edge with a pulsing filled disc;
  - a team-colour light beam rises from the floor through the rim, fading upward, with a **big, fast electric flicker** on top of the slower pulse. The beam sits at `beamMax` (0.8) and never goes above it; the flicker dims it below that by up to `beamDim` (0.85, so as low as ~0.12), and `beamFlickerSpeed` (1) sets how fast it flickers. Dips are 80% of `beamDim` at first and reach the full `beamDim` at max ramp. All three are in F1 > Hoops and on the `compare.html` tuning panel. The flicker is deliberate and gets stronger the longer the hoop is held (urgency). It is made from three fast sine waves, so it costs nothing.
  - team-colour embers float up from under the rim (faster as the charge ramps). Embers are small glowing 3D cubes that shrink away as they rise. All embers (hoops and the tackle beam) are instances of one pooled instanced mesh, so they are a single draw call however many there are.
- Juice: hit-stop on catch (fast balls) / score / steal / shove; camera shake on score / steal / shove / win; particle bursts; squash and stretch; stun wobble; shove punch animation; steal hop.

## 10. Tuning panel (F1, dev only)

- **Only exists with `?dev` in the address** (e.g. `http://localhost:8090/?dev`). The release build has no panel, no R / P / F1 keys, no `window.game`, and ignores saved presets, so friends always play the shipped defaults. Hidden until F1 (F1 or ` toggles it), so it never covers the meter. Every number above is live-editable, grouped: Hoops (open by default), Match, Arena, Ball, Throw, Player, Sprint, Shove (tackle), Dodge (incl. the outplay reward), Bots, Juice (incl. prompt font and colour).
- Preset actions: **Save preset** (this browser), **Copy JSON**, **Reset defaults**, **Restart round**.
- Saved presets use key `tikiJam.config.v2`. Bumping the version ignores old presets so new defaults apply.

## 11. Tech notes

- Three.js r0.160 + lil-gui (dev only) + PeerJS 1.5.4 (online only, loaded on demand) via CDN import map. No build step. Served locally by `serve.ps1` (port 8080 by default, `serve.ps1 8090` for another port).
- Fixed 120 Hz physics step, deterministic. Orthographic iso camera.
- Files: `config.js` (all values), `physics.js`, `ball.js`, `arena.js`, `player.js`, `input.js`, `bot.js`, `game.js` (rules/flow), `fx.js`, `main.js` (HUD, panel, keys), `lobby.js` (all menus + lobby logic), `net.js` (PeerJS wrapper), `netsync.js` (snapshots, effect capture, interpolation).
- Unreal path (later): config → `UDataAsset`, ball as a custom actor running the same integration (not Chaos), players as `ACharacter` with matched accel/friction.

## 12. Known issues and open questions

- **Online control lag (untested with friends yet).** Other players' moves go to the host and back: about one round trip plus ~100 ms of smoothing. If it feels bad, add client-side prediction for your own player only. *Waiting on a real session.*
- **The host must keep their tab visible.** Browsers pause hidden / minimised tabs, which would freeze the match for everyone. Clients can alt-tab (they just stop sending input).
- **Strict home or work networks may block the peer-to-peer connection.** PeerJS uses a public STUN server only. If a friend can't join, a TURN relay would be needed (free tiers exist).
- **A VPN on either side can also block the connection** (confirmed 2026-12-08: a phone with a VPN on could not join until it was turned off, same Wi-Fi as the host). Tell friends to turn VPNs off.
- **No touch controls.** A phone can join a lobby and watch the match, but cannot play (keyboard / mouse / gamepad only).
- The public PeerJS broker is free and best-effort; fine for friends.

- **Steals are near-instant vs bots.** Median hoop hold ~0.6 s; all-bot matches rarely reach a win in 10 min. Candidate fixes: hold-to-steal, steal delay after a score, or smaller `stealRadius`. The 2.6 m radius and steal assist (2026-12-08) make steals easier, but the score blast (2026-12-08) pushes the median hold up from 0.15 s to 1.4 s. *Waiting on playtest.*
- Anti-scrum values (shove commitment, pickup grace, flick) are untested by hand. *Waiting on playtest.*
- **Scoring is hard for humans** (user feedback): bots stop and solve the exact power; humans must aim with a stick while moving, and running alters the throw (`inheritVelocity`). *Testing:* corner layout + big low nets (radius 1.2, height 1.5, now the default).
  - Ideas not yet tried: hoop lock-on while charging, a shot-meter sweet spot, less charge slowdown, bot difficulty levels.
- **Possession flips fast:** dribbling is risky by design. Dribbling is very risky by design. Watch whether that feels too swingy for humans.
  - With sprint and the dodge reward, bot matches show ~21 dribble steals/min (up from ~15 before sprint: sprinting chasers catch carriers more often) against ~6.8 dodges/min (up from ~3.6).
  - Tune with `shoveCooldown`, `pickupGrace`, `dodgeWindow`, `dodgeCooldown`, `sprintMul`, `sprintTime`.
- **Sprint and the gamepad layout are untested by hand.** Throw moved from RT to RB to free RT for sprint. Check that charging a throw on a bumper feels OK, and whether sprint makes chasing too strong.
- **Bots score 92% of shots on the default big, low nets.** This may make them too strong for a human. Raise `botAimNoise` / `botPowerNoise` if so.
- At `rimRadius` 1.2 with the default corner placement, the rim edge pokes slightly past the walls (rim centre is ~1.0 m from each wall). The ball can't go there, so it's only visual.
- Players are taller (1.6 m) than the default rim (1.5 m), so they can stand inside a net. No gameplay effect beyond looks.

## 13. Removed / tried and rejected

- **"Press any button to join" for online play**: replaced by the lobby (code + ready). It still exists in practice mode only.
- **Tuning panel and R / P / F1 keys for players**: dev-only now (`?dev`). Friends get no debug tools.
- **Esc = pause** in the global keys: Esc now opens the Resume / Leave menu (pauses only in practice).

Kept so ideas aren't re-tried by accident.

- **Tiki / totem reskins** (tiki-pill players, totem-pole hoops with catching hands, stone guardians): rejected, reverted to basketball hoops + tic-tacs. Leftover unused files `src/tiki.js`, `src/totem.js`.
- **Camera-side fill light** (added for carved faces): removed with the reskin.
- **Old free-for-all shove** (0.7 s cooldown, 75° cone, no miss penalty, ball dropped at the shover's feet, carriers could shove): replaced because it made staying close and shoving the dominant strategy.
- **Knock-loose shove** (tackled carrier drops the ball, which flies away from the shover; shover and victim get pickup locks via `shoverPickupLock` / `dropPopSpeed`): replaced by the **dribble steal** (ball goes straight to the tackler).
- **Block (X while carrying and stood still; tackler bounced off)**: replaced the same day by the **dodge trick**. The user wanted it on its own button, usable while running too, and with the tackle passing through (tackler whiffs) rather than bouncing off. It was briefly on Y, then moved to A.
- **Design directions considered and rejected by the user** (keep full contact, everyone attacks and defends, ball always close):
  - Basketball-style no-contact rules / poke-only steals
  - Carry time limit
  - Stamina bar
  - Brace/dodge rock-paper-scissors (the full three-way system; a single dodge trick was later adopted)
  - Double-knockdown rugby tackles
  - After-score sealed hoop
  - Hoop lock-on and shot meter (not built; may revisit)
- **Gamepad A / B as steal-shove**: replaced by X only (user preference).
- **Dodge on its own button (briefly Y, then A)**: moved onto X, which now dodges when you have the ball. (A is now Intercept; B does nothing but join.)
- **Above-head sprint tank bar** and **flashing white ring for immunity**: replaced by the floor status ring (sprint gauge, white bubble), which is easier to read.
- **STEAL! prompt from the edge of the assist range**: showed 1.5 m before a press would steal, so pressing and stopping there did nothing. Now only inside the zone.
- **White see-through bubble for can't-be-tackled** (blinking at the end), **team ring turning white / yellow for status**, and the **fast stun jitter**: felt out of theme and mixed status into the team colours. Replaced by the outer white/yellow shield ring, red stun bar and slow dizzy sway.
- **Status gauges reaching round to the back of the ring**: the body hid their ends in the iso view. Now front half only.
- **Throw-charge bar above the head** (yellow, then white / red at full): removed at user request; charge is read from the body squash and arc preview.
- **Red stun bar** on the floor ring: removed at user request; the dizzy sway alone shows a stun.
- **Spinning, pulsing dashed halo** for the ball carrier: too noisy. Replaced by a still solid ring.
- **Filled disc + still solid ring** for the ball carrier: not obvious enough at a glance. Replaced by a glowing aura.
- **Plain white shield ring after being tackled**: replaced by a spiky impact starburst so tackles look and feel punchier.
- **White spiky ring with a gap under the tic-tac** (tackle impact): now jagged and filled from the centre.
- **Purple tackle starburst**: not visible enough on the grey floor. Now fades quicker (0.5 s).
- **Thin dashed-line throw preview** (1 px, hard to see on the floor): replaced by a flat dashed ribbon with an arrowhead plus a landing marker.
- **Thick, screen-facing dashed line for the throw preview**: looked too arcade and old fashioned. Now a slimmer, flat-colour, face-up ribbon with an arrowhead. Landing marker ring made thinner and its beam dimmer.
- **Glowing flowing beads for the throw preview** (tried briefly): not the style wanted. Back to the dashed arc, thicker; the landing marker stayed.
- **Dark red, then flat light-red tackle starburst**: too dark / flat to read on the floor. Restyled to match the hoop glow (saturated red, additive glow, light beam, embers).
- **Embers as flat screen-space points** (one Points draw call): looked square and left 1-pixel specks behind. Back to 3D cubes, batched as one instanced mesh.
- **Red jagged floor spikes, floor glow pool and shockwave ring for the tackle**: removed at user request. Only the red light beam (plus embers) is kept.
- **Yellow shield ring for dodges**, then the **directional whoosh** (crescent + streaks): the ring didn't say "dodge" and the whoosh wasn't the right style. Replaced by yellow dodge bubbles.
- **White shield ring for pickup grace** (far out from the body): came and went too quickly to read. Replaced by a soft glow patch under the player, now wider so it shows over the carrier aura.
- **Dodge cooldown gauge** (yellow, right of the floor ring while carrying): removed at user request. The right gauge now only shows tackle cooldown.
- **Light floor (light greys) and pale walls**: darkened so floor UI reads better.
- **Steal ring in the *stealing* team's colour, hidden until a hoop is held**: now the zone is always faintly outlined and goes the *scoring* team's colour, so a held hoop clearly says who's gaining.
- **Steal zone as a darker grey floor patch (no outline)**: tried, user didn't like it; back to the faint white outline, with a soft AO shadow in each corner instead.
- **Corner AO centred under the hoop, 4.5 m**: too big; now spreads from the arena corner, 3 m.
- **`stealRadius` 2.2 m**: raised to 2.6 m to make defending a held hoop easier.
- **X near a held hoop could tackle**: pressing a little early lunged into defenders and bounced you out of the zone; replaced by the steal assist and buffer.
- **Hoop post and backboard models**: removed (user preference: just the floating rim and net). They had no collision. Old default nets were rim height 3.0, radius 0.48.
- **Bots' fixed shooting range** (3.5–11 m, spot always 6.5 m out): replaced by a range worked out from the physics. The fixed range broke on non-default net heights.
- **Throw on RT**: moved to RB (LT also works) so RT could be sprint (user request).
- **Dodged tackler only got the normal 0.45 s miss stumble**: replaced by the outplay reward (1.1 s stumble, 2.5 s tackle lock, dodger breakaway), because the tackler could re-tackle almost straight away.
- **All-devices controls table** in the help panel (every device in one grid, plus a text footnote about shoves): replaced by per-player device cards because it was hard to read, especially for gamepad players.
- **Mouse + keys always joined as P1**: removed. When testing on a gamepad it left an idle (AFK) blue player in P1's slot. Now every device joins on input and empty slots are bots.
- **Help panel open by default, H hides it completely**: replaced by minimise. It starts collapsed to a corner button, so there's always a way back.
- **Help panel with per-player cards, emoji 🎮 Controls button and hand-drawn CSS keycaps / button glyphs** (bottom-left, started minimised, had a goal line and footer): replaced by the bottom controls strip with Kenney Input Prompts icons, because the emoji and plain glyphs didn't feel in theme (user request).
- **Bottom-centre controls strip** (faded-edge bands, slanted P1 tag): replaced by solid boxes in the bottom-left with an upright tag, for a more modern, rigid look; the fighting-game style is kept for the over-head prompts only (user request).
- **Old bot positioning** (both teammates converge on the ball / carrier): replaced with presser + zone/space roles.

---

- **Old-TV static on the hoop beam** (`hoopStatic`: rolling scanlines + bursts of random brightness jumps): not needed. Replaced by a much bigger swing on the stable flicker.

## 14. Online play and lobby

**Who plays how.** Up to 4 people, one per computer, 2v2. Each player's keyboard + mouse and gamepad are merged into one input (whichever was touched last decides the button icons). Practice mode is the only offline mode; it keeps the old drop-in joining.

**Screens** (all in the same rigid dark-box style, `src/lobby.js`):
- **Title:** TIKI JAM, a name box (saved in the browser, max 12 characters), **Create lobby**, **Join** with a 4-letter code, **Practice vs bots**. An invite link `...?join=CODE` pre-fills the code.
- **Lobby:** big code + **Copy invite link**, a Blue box and an Orange box with each player's name chip (YOU / HOST tags, READY / WAITING), grey BOT chips for empty slots, the match settings, and the buttons.
  - **Host:** click a name to move that player to the other team (if the other team is full they swap places), **Shuffle teams**, change settings, **Start match** (enabled when everyone has pressed Ready and the teams fit the team size; otherwise the reason is shown under the buttons).
  - **Everyone else:** Ready / Not ready, Leave. Settings are shown read-only.
- **Match settings (host):** Rounds to win 1 / 3 / 5, Game length Short / Normal / Long, Team size 1v1 / 2v2, Fill with bots On / Off. Defaults: 3, Normal, 2v2, On.
- **Results:** "BLUE WINS THE MATCH" with the round score. Host: **Back to lobby** (or automatic after 20 s). Others wait for the host. Same code and teams, everyone un-readies.
- **Esc during a match:** small menu with Resume and Leave match.

**How it works.** The host's browser runs the real game (120 Hz sim, bots). The others send their controls every frame and draw what the host streams back (30 snapshots/s, about 0.4 KB each, drawn ~100 ms behind so movement is smooth). Effects and toasts from the sim (hit bursts, shockwaves, "stole it back!") are queued on the host and replayed on each client at the right moment.
- Connections are peer to peer (WebRTC) through the free public PeerJS broker. The room id is `tikijam-CODE`; codes are 4 letters without I, L, O.
- A heartbeat runs every 2 s each way; 8 s of silence counts as gone.
- Version check: a joiner on a different `GAME_VERSION` (set in `lobby.js`, bump on each deploy) is refused with "refresh the page".
- Joining a full lobby (4) or one that is mid-match is refused with a message.

**Leaving.** A player who leaves or drops mid-match is replaced by a bot (toast "<name> left, a bot took over"). If the host leaves, everyone returns to the title with "The host left the game."
## Changelog

| Date | Change |
|---|---|
| 2026-12-08 | First playable: arena, 8 hoops, capsule players, charge-throw, tug meter, steals, shove, gamepads + drop-in, bots, tuning panel, juice. |
| 2026-12-08 | Controls simplified and made readable: help panel, context prompts. |
| 2026-12-08 | Tiki/totem reskins tried, then reverted to original hoops + tic-tacs. |
| 2026-12-08 | **Anti-scrum pass:** shove is a lunge with miss stumble, 1.4 s cooldown, 55° cone, more knockback; carriers can't shove; knocked ball flies away + shover/victim pickup locks; 0.5 s pickup grace (white ring flash); tap-throw flick pass; charge rate ramps up to 2.5× the longer a hoop holds; bots use presser + zone/space roles, purposeful shoves, flick passes and evasion. Preset key bumped to v2. |
| 2026-12-08 | This design reference created. |
| 2026-12-08 | **Simpler controls UI:** help panel is now one card per joined player showing only their device (gamepad glyphs: L/R sticks, RT, blue X), plus an "Add a player" card; in-world prompts draw real button glyphs ("(X) STEAL!", "[RT] HOLD TO THROW", "RELEASE!"). **Gamepad steal/shove moved to X only** (A/B no longer act; A still joins). |
| 2026-12-08 | Controls panel **starts minimised** to a corner "🎮 Controls H" button; click or H expands, "— H" in the panel corner minimises again (replaces fully hiding). |
| 2026-12-08 | **Hoops moved to the 4 corners** (was 8 on the edges, still selectable as `hoopLayout: edges`). New F1 **Hoops** folder, open by default: layout, goal size (`rimRadius`, slider now up to 1.2), height, steal radius, inset, corner setback. |
| 2026-12-08 | **Gamepad is P1 by default:** no player is pre-joined; all slots start as bots with a "Press any button on your controller to play" pill. Any pad button joins. Keyboard joins only on gameplay keys (not clicks or global keys). |
| 2026-12-08 | **Dribble steal + block:**<br>• Tackling a carrier now steals the ball straight into the tackler's hands (replaces knock-loose).<br>• A carrier stood still can press X to **block** (0.3 s window, 0.8 s cooldown); a blocked tackler bounces off and staggers.<br>• Yellow shield ring, "(X) BLOCK" / "STOP TO BLOCK" prompts, "BLOCKED!" toast.<br>• Bots block when still and prefer tackling dribblers.<br>• New F1 Block folder; removed `shoverPickupLock`, `dropPopSpeed`. |
| 2026-12-08 | **Block replaced by the dodge trick (A on gamepad):**<br>• Usable anytime with the ball, running or still.<br>• Sidestep and spin; tackles pass through for 0.3 s, 0.9 s cooldown.<br>• A dodged tackler whiffs and stumbles.<br>• Keyboard: Left Shift / L, Keyboard 2: Right Ctrl / Numpad 1 / ".".<br>• Green "(A) DODGE" prompt and controls-card row, "DODGED!" toast.<br>• Bots dodge (~19% of tackles on them) and no longer treat still carriers differently.<br>• F1 Block folder → Dodge. |
| 2026-12-08 | **Dodge outplay reward + sprint:**<br>• A dodged tackler slides past, stumbles 1.1 s and can't tackle for 2.5 s.<br>• The dodger gets 0.7 s tackle immunity and a 1.3× speed burst for 1 s (ring stays yellow).<br>• **Sprint on RT** (hold): 1.35× speed from a 2 s tank that refills in 3 s; cyan tank bar; bots sprint to chase, fetch, steal and evade.<br>• **Gamepad throw moved to RB** (LT also works). Keyboard sprint: Q / I; Keyboard 2: Numpad 2 / '.<br>• New F1 Sprint folder; Dodge folder gains the reward values. |
| 2026-12-08 | **Big low nets by default, no post/backboard, bots adapt to net size:**<br>• New defaults: rim height 1.5, rim radius 1.2, corner setback 0.6, inset 0.85 (the user's tuned values).<br>• Hoop post and backboard models removed.<br>• New no-catch zone above each rim (`hoopGuard` 0.6) so low nets can't be goaltended.<br>• Bots work out their shooting range and steepest-drop spot from the physics for any net height. At the new defaults accuracy goes from 21% to 92%; at 4.5 m nets, from 13% to 53%.<br>• Hoops sliders widened: radius to 2.0, height down to 0.6, inset and setback down to 0. |
| 2026-12-08 | **Floor status ring:** ball carrier gets a filled disc + spinning dashed halo; sprint tank moved from an above-head bar to a cyan gauge on the left of the ring, plus dust puffs while sprinting; dodge cooldown gauge (yellow, right side, carrier only); can't-be-tackled shown by a white bubble + solid white ring (was a flashing ring). |
| 2026-12-08 | **Gamepad dodge moved back to X:** X tackles / steals without the ball and dodges with it. Blue "(X) DODGE" prompt; A no longer dodges. Keyboard dodge keys unchanged. |
| 2026-12-08 | **Goal defending pass:**<br>• Darker floor and walls so floor UI pops.<br>• `stealRadius` 2.2 → 2.6 m, with an always-visible faint zone outline.<br>• Held hoop goes fully team colour: rim, net, filled zone, light beam, rising embers.<br>• **Steal assist:** within 1.5 m of the zone edge of an enemy-held hoop, X never tackles; an early press is buffered 0.5 s and steals as you step in. STEAL! prompt shows from that range.<br>• New F1 Hoops sliders: `stealAssist`, `stealBufferTime`. |
| 2026-12-08 | **Score blast:** scoring blows everyone within 3.4 m of the hoop out to ~4.9 m with a 0.6 s stumble, plus a team-colour floor shockwave. Median hoop hold in bot matches 0.15 s → 1.4 s. New F1 Hoops settings: `scoreBlastRadius`, `scoreBlastPush`, `scoreBlastStun`, `scoreBlastTeammates`. |
| 2026-12-08 | **Steal presses no longer get lost:**<br>• Bug fix: gamepad presses in frames with no sim step were dropped (≈21% at 144 Hz, ≈43% at 240 Hz), and every press during a hit-stop freeze was dropped (all devices). Presses are now held until a sim step uses them; 100% in tests.<br>• X while stumbling is remembered as a steal attempt.<br>• STEAL! prompt only shows inside the actual steal zone (was shown 1.5 m early). |
| 2026-12-08 | **Shorter games:** new `scoreChunk` = 8 instant meter jump per score (F1 > Match). Steal zones and the score shockwave are now clipped at the arena walls instead of full circles. |
| 2026-12-08 | **Intercept, controller pause, fairer charge bonus:**<br>• **Intercept** on A (keyboard F / U, keyboard 2 Numpad 3 / ;): grab a ball out of the air within 1.6 m and up to 3.2 m high, with a 0.25 s early-press buffer and 0.6 s cooldown. "(A) GRAB!" prompt, "INTERCEPTED!" toast. Bots try for 40% of enemy throws in reach. New F1 Intercept folder.<br>• **Start pauses** on a joined gamepad (Start no longer joins).<br>• **No bonus for cheap goals:** dunks from under 3.5 m, and re-scoring a just-stolen ball into the same hoop within 4 s, still score but get no +8 chunk and no blast. New F1 Match sliders `bonusMinDistance`, `rescoreWindow`. |
| 2026-12-08 | **Floor indicators reworked into two layers:** inner team layer (team ring, ball disc + halo; team colour only) and outer status layer (cyan sprint left, yellow X readiness right, now also showing the **tackle cooldown**; red stun bar; white/yellow shield ring for can't-be-tackled / dodging). Gauges moved to the front half so the body never hides them. Removed the bubble, the status colours on the team ring, and the fast stun jitter (now a slow dizzy sway). Charge bar white instead of yellow. |
| 2026-12-08 | **Bigger intercept window:** reach `interceptRadius` 1.6 → 2.2 m, `interceptHeight` 3.2 → 3.6 m, early-press buffer `interceptBuffer` 0.25 → 0.4 s. |
| 2026-12-08 | **Quieter indicators:** removed the throw-charge bar and the red stun bar; ball carrier's spinning dashed halo replaced by a still solid team-colour ring. Dodge spin unchanged. |
| 2026-12-08 | **Facing arrow + no dodge gauge:** small team-colour arrow on the team ring shows facing; dodge cooldown gauge removed (right gauge is tackle cooldown only). |
| 2026-12-08 | **Tackle impact ring:** a tackled player gets a white spiky starburst (pop-in, shockwave, slow turn) instead of the plain white shield ring. The plain ring stays for pickup grace. Facing arrow made wider. Ball carrier now shown by a glowing team-colour aura (light column + floor glow) instead of disc + ring. |
| 2026-12-08 | **Shield rings gone:** dodge = yellow directional whoosh (crescent in front + trailing streaks, turns with facing); pickup grace = soft white glow patch that slams in and fades; tackle starburst now purple, more jagged, filled from the centre under the tic-tac. |
| 2026-12-08 | **Effect tweaks:** tackle starburst now dark red and gone within 0.5 s; pickup-grace glow patch widened to ~1.75 m so it shows over the carrier aura; dodge whoosh replaced by round yellow dodge bubbles (sprint dust unchanged). |
| 2026-12-08 | **Tackle starburst lightened:** dark red to a light red (starburst and shockwave), fully opaque, so it shows on the darker floor. |
| 2026-12-08 | **Bug fix: dodge firing on a steal.** X is both tackle/steal and dodge, so the press that won you the ball also dodged you on the same step (bubbles, spin and a wasted cooldown on every steal). A press that gains the ball is now only the steal. **White pickup patch** now only shows on actual pickups (was showing after tackles, dodges and any other immunity). **Dodge bubbles** much smaller and fewer (about 5 per dodge, 6 on success, was ~25). |
| 2026-12-08 | **Tackle impact matched to the hoop look:** saturated red jagged starburst with an additive glow pool, a pulsing red light beam up the body, and rising red embers (plus a 10-ember puff on impact). Same timing: gone within 0.5 s. |
| 2026-12-08 | **Throw aim preview:** the thin 1 px dashed line is now a slick flat-colour dashed ribbon (face-up, widening toward the landing) with an arrowhead on the end, plus a pulsing landing marker (disc, thin ring, dim light beam). Glowing-beads and thick-line versions tried and dropped. |
| 2026-12-08 | **Default game is now 1v1:** `teamSize` 2 → 1 (still adjustable to 2v2 / 3v3 in F1 > Match). |
| 2026-12-08 | **Tackle indicator is just the red beam:** removed the red spiky starburst, floor glow pool and shockwave ring; the red light beam (and rising embers) stay, same 0.5 s timing. |
| 2026-12-08 | **Shorter tackle beam:** height 1.9x to 1.05x player height, so it stays below the ball-holder aura (1.25x) and doesn't clash with it. |
| 2026-12-08 | **Slower throw charge (test):** `chargeTime` 0.75 → 1.2 s to reach full power. Taps (quick pass) are unaffected; bots scale to the same value. |
| 2026-12-08 | **Prompt text restyled:** all over-head prompts (STEAL!, GRAB!, DODGE, HOLD TO THROW, RELEASE!) are now white, in a slanted fighting-game style condensed font with a dark outline and drop shadow (were yellow, plain bold). |
| 2026-12-08 | **Hoop beam flicker made intentional, and embers batched:**<br>• The flicker on a held hoop's beam was an accident (pulse phase was `sin(t * 10 * ramp)`, so every ramp change jumped the phase and the flicker rate depended on page uptime). The pulse now uses an accumulated phase (smooth), and the flicker is a deliberate three-sine effect on the beam opacity that strengthens the longer a hoop is held.<br>• Embers were one mesh and one draw call each (about 22 extra calls per held hoop). All embers are now one pooled Points system: 1 draw call total. |
| 2026-12-08 | **Embers back to their original look:** the pooled flat screen-space points looked square and left lingering 1-pixel specks (dead points at size 0 still draw a pixel on some GPUs). Embers are glowing 3D cubes again, now as one instanced mesh (still 1 draw call); dead embers are scaled to zero, so nothing lingers. |
| 2026-12-08 | **Old-TV static on hoop beams:** new `hoopStatic` (default 1). Rolling scanlines plus bursts of big random brightness jumps, bringing back the macro flicker of the old pulse bug on purpose, framerate-independent and free (no draw calls). `compare.html` shows the old vs current hoop side by side with a static on/off toggle. |
| 2026-12-08 | **TV static removed, beam flicker boosted:** `hoopStatic` and the scanline layer removed. Held-hoop beam opacity is now `0.08 + pulse*0.22 + flicker*(0.45 + urgency*0.25)` (was `0.3 + pulse*0.15 + flicker*(0.15 + urgency*0.15)`), so it swings from ~0.1 to ~0.7-0.95. |
| 2026-12-08 | **Beam flicker controls:** new `beamMax` 0.8 (brightness cap, never exceeded), `beamDim` 0.85 (how far it dims), `beamFlickerSpeed` 1 (flicker frequency) in F1 > Hoops. Flicker now uses its own accumulated phase, so speed changes never jump. `compare.html` has a live tuning panel for the three. |
| 2026-12-08 | **Beam values locked in:** `beamMax` 0.8, `beamDim` 0.85, `beamFlickerSpeed` 1 kept as the defaults after tuning. |
| 2026-12-08 | **Prompt text in a brush title style:** over-head prompts now use the free brush font Knewave with a fire gradient (yellow to red), deep dark extruded shadow, black outline and white sticker edge (was white Impact with a small drop shadow). New `promptFont` and `promptColor` dropdowns in F1 > Juice to compare Knewave, Sedgwick Ave Display, Permanent Marker and Impact, fire or white. |
| 2026-12-08 | **Keyboard sprint and dodge swapped:** Left Shift = sprint (was dodge), Q = dodge (was sprint). Alternates I (sprint) and L (dodge) unchanged; Keyboard 2 unchanged. Controls card and the DODGE prompt keycap updated. |
| 2026-12-08 | **Controls UI overhaul:** the bottom-left help panel (cards, emoji "🎮 Controls" button, CSS keycaps) is replaced by a minimal **controls strip** along the bottom edge: team-colour player tag + icon/word pairs in the brush font, an "Add a player" line and an R / P / F1 / H line; shown by default, H hides it to a "[H] Controls" chip. All button icons (strip, over-head prompts, join pill) are now **Kenney Input Prompts** (CC0) in `assets/prompts`. Top meter, score and win banners unchanged. |
| 2026-12-08 | **Controls strip text back to the UI font:** strip words and the player tag now use the heavy system font with a soft drop shadow, matching the top bar (were the Knewave brush font with a hard outline). The brush font stays on the over-head prompts only. |
| 2026-12-08 | **Rigid controls boxes + alignment pass:** controls moved to the bottom-left as solid dark boxes (4 px corners, coloured left edge, upright P1 tag, icon + word rows); no faded edges or slants. Top HUD: "0 - 0" now exactly centred (was 12 px left), toasts now stack under the status line inside the centred HUD (were a separate fixed layer that could overlap the join pill), and the F1 tuning panel is hidden until F1 so it no longer covers the right end of the meter. |
| 2026-12-08 | **Fewer shadows:** the ball no longer casts a slanted sun shadow (it showed two shadows with the blob); the straight-down blob is its only shadow now. Hoop rims no longer cast shadows. |
| 2026-12-08 | **Steal zone shown as a darker grey area:** the idle steal zone is now a slightly darker grey patch covering the whole steal radius (was a faint white outline). Held hoops unchanged: team-colour edge and pulsing fill. Steal radius itself unchanged (2.6 m). |
| 2026-12-08 | **First-release flow:** title screen (name, Create lobby, Join by 4-letter code or invite link, Practice vs bots); online **2v2 lobby** with team shuffle / click-to-move, Ready, host-only match settings (rounds to win 1/3/5, game length short/normal/long, team size, bot fill); host-authoritative online play over PeerJS (30 Hz snapshots, effects replayed on clients, bots fill empty slots, leavers replaced by bots, heartbeat); match ends at first to N rounds with a results box and back to lobby; HUD "FIRST TO N". Release build hides all debug (tuning panel, R/P/F1, `window.game`, saved presets); `?dev` brings them back. Esc opens a Resume / Leave menu. Controls box shows the last-used device online. See section 14. |
| 2026-12-08 | **Published:** repo https://github.com/Robert-Drysdale/tiki-jam, live at https://robert-drysdale.github.io/tiki-jam/ (GitHub Pages from `main`, root). Redeploy = `git push`; bump `GAME_VERSION` in `src/lobby.js` first. Join over the live site tested between two tabs. |
| 2026-12-08 | **Join error made accurate:** a join that reaches the matchmaking service but cannot link up with the host (typical for a phone on mobile data, where only a STUN server is configured) used to say "No lobby with that code". It now says it found the lobby but could not connect, and suggests the same Wi-Fi. Real missing codes still say no lobby. A free public TURN relay was tried (Open Relay): it no longer hands out relay addresses, so a proper TURN (free Cloudflare TURN planned with the Cloudflare move) is the real fix. |
| 2026-12-08 | **Game renamed Hoop Tug → Tiki Jam** (page title, docs; saved-preset key now `tikiJam.config.v2`, so old dev presets reset). Title screen, room ids (`tikijam-CODE`) and the GitHub repo (`tiki-jam`) will use the new name. |
| 2026-12-08 | **Darker steal zone reverted, corner AO added:** steal zone back to the faint white outline. New fake ambient-occlusion shadow under each hoop (soft radial dark patch clipped at the walls) darkens the arena corners. New `hoopAO` 0.35 and `hoopAORadius` 4.5 m in F1 > Hoops. |
| 2026-12-08 | **Corner AO moved into the corner and made smaller:** the shadow now spreads from the arena corner itself (was centred under the hoop); `hoopAORadius` 4.5 → 3 m. |
