# space-tunnel

6DoF tunnel flight prototype (Stage 1: movement and controls), built with Vite, TypeScript and Babylon.js.

## Run

```bash
npm install
npm run dev
```

`dev` listens on the network (`--host`). Open the printed `Network:` URL on a phone on the same Wi-Fi.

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
