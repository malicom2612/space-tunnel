# space-tunnel

6DoF tunnel shooter built with Vite, TypeScript and Babylon.js. Stage 2: one full level with enemies,
weapons, keys, a boss and an escape.

Fly from the maintenance corridor to the storage hall, find the red key in the foundry, go down the
reactor shaft to the hangar, find the blue key on the control deck, destroy the Core Warden and follow
the green arrows out before the countdown ends. Two side rooms hold extra ammo. Keys and doors are
checkpoints.

## Run

```bash
npm install
npm run dev
```

`dev` listens on the network (`--host`). Open the printed `Network:` URL on a phone on the same Wi-Fi.

Add `?debug` to the URL (or press the backquote key, or enable **Show FPS** in settings) for FPS and draw calls.

## Preview by link

Every push to `main` or the development branch is checked, built and published to GitHub Pages by
`.github/workflows/pages.yml`: <https://malicom2612.github.io/space-tunnel/>

One-time setup in the repository settings:

1. **Pages** → Build and deployment → Source: **GitHub Actions**.
2. **Environments** → `github-pages` → Deployment branches: add `claude/blissful-volta-w4ncuc`.

## Controls

| Action      | Desktop            | Touch                  | Gamepad (standard layout) |
| ----------- | ------------------ | ---------------------- | ------------------------- |
| Move        | W A S D            | left joystick          | left stick                |
| Up / down   | Space / C          | UP / DOWN buttons      | RT / LT                   |
| Look        | mouse (arrow keys) | drag on the right side | right stick               |
| Roll        | Q / E              | ROLL buttons           | LB / RB                   |
| Laser       | left click         | FIRE (drag also aims)  | A                         |
| Secondary   | right click / F    | AMMO (drag also aims)  | B                         |
| Next weapon | wheel / R          | tap the weapon name    | X                         |
| View        | V                  | View button            | Y                         |
| Pause       | P / Esc            | Menu button            | Start                     |

The touch column is the full layout. **Simple touch controls** (the default on phones) leave one stick and
one AMMO button:

- The left thumb moves. Pull it past the arrow above the stick and let go to keep flying forward.
- The right thumb aims, and a quick swipe turns further. Up and down is looking there and flying.
- The laser fires by itself on target, the sight is drawn in near enemies and the ship levels itself.
- **Tilt steering** (on by default, button on the start screen): lower one side of the phone to turn there,
  and hold it to keep turning; about 13 degrees is full speed. Up and down is an angle, not a speed: tip
  the top towards you to look up that much, level is the horizon. The grip at launch is the centre; the
  third button at the top sets it again. Dragging still works. iOS and recent Chrome ask for permission
  first. The setting `aim` uses small movements for fine aim only.
- Difficulty `auto` is easy with these controls; the numbers are under `easy` in `src/config/player.json`.

Each part has its own switch in the settings. Code: `src/input/touchFeel.ts`, `src/input/tilt.ts`,
`src/input/tiltSteer.ts`, `src/sim/assist.ts`.

## Training

**Training** on the start screen teaches the controls in the empty core chamber: seven lessons from flying
straight to missiles, with nothing shooting back. Lessons can be skipped, and with tilt steering the
sensitivity can be changed while flying. Code: `src/sim/training.ts`, texts in `src/ui/trainingText.ts`.

## InputState

Every scheme writes this shape (`src/input/inputState.ts`); the simulation reads nothing else.

```ts
{
  (moveX,
    moveY,
    moveZ, // -1..1: strafe right, up, forward
    yaw,
    pitch,
    roll, // -1..1 turn rates: right, nose up, roll right
    climb, // angle to look at above the horizon, or null
    lookYaw,
    lookPitch, // radians from mouse / touch drag since last step
    fire,
    fire2, // booleans
    cycle); // pending weapon changes
}
```

## Balance

| File                      | What                                                                   |
| ------------------------- | ---------------------------------------------------------------------- |
| `src/config/enemies.json` | health, speed, sight, range, fire rate, ram and retreat per enemy type |
| `src/config/weapons.json` | damage, speed, splash, homing and spread of every shot, both sides     |
| `src/config/player.json`  | health, energy, ammo, pickup sizes, escape time                        |
| `src/config/boss.json`    | phases, weak points and attack order                                   |
| `src/world/station.ts`    | the level: tunnels, rooms, doors, enemies and pickups                  |
| `src/sim/tuning.ts`       | flight feel                                                            |

`tests/bot.ts` plays the whole level through `InputState`; `npm test` fails when it cannot finish in
5 to 13 minutes of game time.

## Sound

`src/audio` synthesises everything with WebAudio: positioned effects, and music whose layers follow how
many enemies are hunting the player, the boss and the escape. Volumes are in the settings.

## Graphics

Everything is generated in code at start-up; there are no image or model files.

- `src/render/surfaces.ts` paints the metal textures, `src/world/levelVisual.ts` builds the scenery and
  bakes the lighting, `src/render/shaders.ts` holds the materials, `src/render/fx.ts` the short-lived effects.
- Zone colours, fog and lamps: `ZONES` in `src/world/path.ts`.
- Collision uses its own simple geometry (`src/world/plan.ts`), so scenery never changes how it flies.

**Settings → Graphics quality**: `high` adds bloom and full resolution, `medium` (phones) and `low` skip
post-processing. `auto` picks one and steps down when the frame rate stays under 50 FPS.
**Camera motion** turns off banking, cockpit sway and the speed zoom.

## Check

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run preview
```

## Layout

```
src/core    loop, seeded RNG, settings (no DOM rendering, no Babylon scene)
src/input   InputState and the desktop / touch / gamepad schemes
src/sim     ship, enemies, boss, weapons, doors, objectives (deterministic, testable)
src/config  balance numbers (JSON)
src/audio   sound effects and music
src/world   procedural level geometry (plain data)
src/render  Babylon scene, meshes, camera
src/ui      HTML/CSS overlay: HUD, start screen, settings
tests       Vitest
```
