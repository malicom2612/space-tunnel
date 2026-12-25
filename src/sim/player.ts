import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Rng } from '../core/rng';
import type { InputState } from '../input/inputState';
import {
  PLAYER,
  SECONDARIES,
  WEAPONS,
  type PickupKind,
  type SecondaryKind,
  type WeaponKind,
} from './config';
import type { Assist } from './assist';
import type { GameEvent } from './events';
import { heal, type Target } from './health';
import { scatter, type Projectiles } from './projectiles';
import { localAxis, type Ship } from './ship';
import { TUNING } from './tuning';

export type KeyColor = 'red' | 'blue';

/** The player's ship as a fighter: health, energy, ammo, keys and guns. */
export class Player implements Target {
  readonly team = 'player';
  readonly radius = TUNING.shipRadius * 0.85;
  readonly maxHealth = PLAYER.health;
  readonly lockable = true;
  health = PLAYER.health;
  armored = false;
  sinceHit = Infinity;
  energy = PLAYER.energy;
  readonly ammo: Record<SecondaryKind, number> = { ...PLAYER.ammo };
  readonly keys = new Set<KeyColor>();
  secondary: SecondaryKind = 'homing';
  shots = 0;
  private laserWait = 0;
  private secondaryWait = 0;
  private sinceLaser = Infinity;
  private side = 1;
  private triggerHeld = false;

  constructor(
    private readonly ship: Ship,
    private readonly projectiles: Projectiles,
    private readonly events: GameEvent[],
    private readonly rng: Rng,
  ) {}

  get position(): Vector3 {
    return this.ship.position;
  }

  get velocity(): Vector3 {
    return this.ship.velocity;
  }

  onDamage(amount: number, from: Vector3): void {
    this.events.push({ type: 'hurt', amount, from: from.clone() });
  }

  /** Returns true when a gun fired, which enemies can hear. */
  step(input: InputState, lock: Target | null, dt: number, assist?: Assist): boolean {
    this.sinceHit += dt;
    this.laserWait = Math.max(0, this.laserWait - dt);
    this.secondaryWait = Math.max(0, this.secondaryWait - dt);
    this.sinceLaser += dt;
    if (this.sinceLaser > PLAYER.energyDelay) {
      this.energy = Math.min(PLAYER.energy, this.energy + PLAYER.energyRegen * dt);
    }
    if (input.cycle !== 0) {
      this.cycle(input.cycle);
      input.cycle = 0;
    }
    let fired = false;
    if (
      (input.fire || assist?.fire) &&
      this.laserWait === 0 &&
      this.energy >= WEAPONS.laser.energy!
    ) {
      this.energy -= WEAPONS.laser.energy!;
      this.laserWait = WEAPONS.laser.interval!;
      this.sinceLaser = 0;
      this.side = -this.side;
      this.shoot('laser', this.side * 0.45, null, assist?.aim);
      fired = true;
    }
    const pressed = input.fire2 && !this.triggerHeld;
    this.triggerHeld = input.fire2;
    if (input.fire2 && this.secondaryWait === 0) {
      if (this.ammo[this.secondary] > 0) {
        const kind = this.secondary;
        this.ammo[kind]--;
        this.secondaryWait = WEAPONS[kind].interval!;
        this.shoot(kind, 0, kind === 'homing' ? lock : null);
        fired = true;
      } else if (pressed) this.events.push({ type: 'empty' });
    }
    return fired;
  }

  private shoot(
    weapon: WeaponKind,
    x: number,
    target: Target | null,
    aimAt?: Vector3 | null,
  ): void {
    const { orientation, position } = this.ship;
    const { pellets = 1, spread = 0 } = WEAPONS[weapon];
    const from = position.add(localAxis(orientation, x, -0.3, 0.2));
    // Aim at the sight, not parallel to it, so shots land where the player looks.
    const aim = aimAt ?? position.add(localAxis(orientation, 0, 0, 1).scaleInPlace(30));
    const dir = aim.subtract(from).normalize();
    for (let i = 0; i < pellets; i++) {
      const d = scatter(dir, (spread * Math.PI) / 180, this.rng);
      this.projectiles.spawn(weapon, 'player', from, d, target);
      this.shots++;
    }
    this.events.push({ type: 'fire', weapon, position: from, player: true });
  }

  /** Next weapon that has ammo; with none left, simply the next one. */
  private cycle(step: number): void {
    const n = SECONDARIES.length;
    const from = SECONDARIES.indexOf(this.secondary);
    const next = (i: number) => SECONDARIES[(((from + step * i) % n) + n) % n]!;
    this.secondary = [1, 2].map(next).find((k) => this.ammo[k] > 0) ?? next(1);
  }

  /** False when there is no room for it, so it stays where it is. */
  collect(kind: PickupKind): boolean {
    const { pickups, ammoMax } = PLAYER;
    if (kind === 'keyRed' || kind === 'keyBlue') {
      this.keys.add(kind === 'keyRed' ? 'red' : 'blue');
      return true;
    }
    if (kind === 'health') return heal(this, pickups.health);
    if (kind === 'energy') {
      if (this.energy >= PLAYER.energy * 0.95) return false;
      this.energy = Math.min(PLAYER.energy, this.energy + pickups.energy);
      return true;
    }
    const ammo: SecondaryKind = kind === 'rockets' ? 'rocket' : kind;
    if (this.ammo[ammo] >= ammoMax[ammo]) return false;
    this.ammo[ammo] = Math.min(ammoMax[ammo], this.ammo[ammo] + pickups[kind]);
    if (this.ammo[this.secondary] === 0) this.secondary = ammo;
    return true;
  }

  /** Full strength again, with at least the starting ammo. */
  revive(): void {
    this.health = this.maxHealth;
    this.energy = PLAYER.energy;
    this.sinceHit = Infinity;
    for (const k of SECONDARIES) this.ammo[k] = Math.max(this.ammo[k], PLAYER.ammo[k]);
  }
}
