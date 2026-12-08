# Tiki Jam prototype

Browser whitebox of a 2-team isometric hoop tug-of-war game (Three.js, no build step). Run with `serve.ps1` on port 8080.

## Always keep GAME_DESIGN.md up to date

`GAME_DESIGN.md` is the user's single source of truth for every feature, input and rule in the game.

- Any change that adds, changes or removes a feature, input, rule, bot behaviour, HUD element or default value must update `GAME_DESIGN.md` **in the same turn**:
  - Edit the relevant section with the current values.
  - Add a dated line to the Changelog.
- When something is removed, move it to "Removed / tried and rejected" with a one-line reason. Don't just delete it.
- Open problems and playtest questions go in "Known issues and open questions". Remove them once resolved.
- Values in the doc must match `src/config.js` defaults.
- When the user asks to recall features, inputs or rules, answer from `GAME_DESIGN.md` (and check it against the code if in doubt).
