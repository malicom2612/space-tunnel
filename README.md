# space-tunnel

6DoF tunnel flight prototype (Stage 1: movement and controls), built with Vite, TypeScript and Babylon.js.

## Run

```bash
npm install
npm run dev
```

`dev` listens on the network (`--host`). Open the printed `Network:` URL on a phone on the same Wi-Fi.

Add `?debug` to the URL (or press the backquote key, or enable **Show FPS** in settings) for FPS and draw calls.

## Preview by link

Every push to `main` or the Stage 1 branch is checked, built and published to GitHub Pages by
`.github/workflows/pages.yml`: <https://malicom2612.github.io/space-tunnel/>

One-time setup in the repository settings:

1. **Pages** → Build and deployment → Source: **GitHub Actions**.
2. **Environments** → `github-pages` → Deployment branches: add `claude/blissful-volta-w4ncuc`.

## Controls

| Action    | Desktop            | Touch                  | Gamepad (standard layout) |
| --------- | ------------------ | ---------------------- | ------------------------- |
| Move      | W A S D            | left joystick          | left stick                |
| Up / down | Space / C          | UP / DOWN buttons      | RT / LT                   |
| Look      | mouse (arrow keys) | drag on the right side | right stick               |
| Roll      | Q / E              | ROLL buttons           | LB / RB                   |
| Fire      | left click         | FIRE (drag also aims)  | A                         |
| View      | V                  | View button            | Y                         |
| Pause     | P / Esc            | Menu button            | Start                     |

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
    lookYaw,
    lookPitch, // radians from mouse / touch drag since last step
    fire);
} // boolean
```

Flight feel constants are in `src/sim/tuning.ts`.

## Graphics

Everything is generated in code at start-up; there are no image or model files.

- `src/render/surfaces.ts` paints the metal textures, `src/world/levelVisual.ts` builds the scenery and
  bakes the lighting, `src/render/shaders.ts` holds the materials, `src/render/fx.ts` the short-lived effects.
- Zone colours, fog and lamps: `ZONES` in `src/world/path.ts`.
- Collision uses its own simple geometry (`src/world/testLevel.ts`), so scenery never changes how it flies.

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
src/sim     ship physics, collision, projectiles (deterministic, testable)
src/world   procedural level geometry (plain data)
src/render  Babylon scene, meshes, camera
src/ui      HTML/CSS overlay: HUD, start screen, settings
tests       Vitest
```
