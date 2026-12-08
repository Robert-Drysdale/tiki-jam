# Tiki Jam

A 2v2 isometric hoop brawl for the browser. Throw the ball into a corner hoop to charge the shared meter, steal it back to stop the other team, first to fill the meter wins the round. Three.js, no build step.

## Playing with friends (4 players, each on their own computer)

Live game: https://robert-drysdale.github.io/tiki-jam/

1. **Host:** open the game, type your name, press **Create lobby**. Share the 4-letter code or press **Copy invite link** and send it.
2. **Everyone else:** open the link (or open the game, type the code, press **Join**), then press **Ready**.
3. **Host:** click names to move people between Blue and Orange, or press **Shuffle teams**. Pick rounds to win, game length and team size, then **Start match**.

Tips
- The host keeps the game tab open and visible (a hidden tab pauses the match for everyone).
- Use Chrome or Edge. If someone can't join, they may be on a network that blocks peer-to-peer connections; try another network or a phone hotspot.
- Everyone must be on the same version: refresh the page if you see "Different game version".

## Controls

Keyboard + mouse and gamepad both work at once. Press **Esc** for the menu and **H** to hide the controls box.

| | Keyboard + mouse | Gamepad |
|---|---|---|
| Move | WASD | Left stick |
| Aim | Mouse | Right stick |
| Throw (hold to charge, tap = quick pass) | Left click | RB |
| Tackle / steal | Space | X |
| Dodge (with the ball) | Q | X |
| Sprint | Left Shift | RT |
| Grab a ball in the air | F | A |

## Running locally

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1 8090
```

Then open http://localhost:8090/. Add `?dev` to the address for the tuning panel (F1) and dev keys (R restart, P pause).

## Docs

- [GAME_DESIGN.md](GAME_DESIGN.md) is the single source of truth for every rule, input and feature.
- Button icons: Kenney Input Prompts (CC0), see `assets/prompts/LICENSE-Kenney-CC0.txt`.
