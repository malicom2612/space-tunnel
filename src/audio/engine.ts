import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { mulberry32 } from '../core/rng';
import type { WeaponKind } from '../sim/config';
import type { GameEvent } from '../sim/events';
import { Music } from './music';

/** Sounds at once; more would only be noise, and cost phones dearly. */
const MAX_VOICES = 22;
/** Beyond this nothing is played. */
const HEARING = 85;

interface Listener {
  position: Vector3;
  forward: Vector3;
  up: Vector3;
}

interface ToneOptions {
  type?: OscillatorType;
  from: number;
  to: number;
  time: number;
  gain: number;
  delay?: number;
}

interface NoiseOptions {
  filter: BiquadFilterType;
  from: number;
  to: number;
  q?: number;
  time: number;
  gain: number;
  delay?: number;
}

/** All sound is synthesised; there are no audio files. */
export class AudioEngine {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private music!: Music;
  private voices = 0;
  private readonly lastPlayed = new Map<string, number>();
  private listener: Listener | null = null;
  private volumes = { effects: 0.8, music: 0.6 };
  private alarmIn = 0;

  /** Must be called from a user gesture; browsers block sound until then. */
  unlock(): void {
    try {
      if (!this.ctx) this.connect(new AudioContext());
      const { ctx } = this;
      if (ctx instanceof AudioContext && ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch {
      // No audio device or no support: the game stays silent.
      this.ctx = null;
    }
  }

  /** Build the graph on any context; tests use an offline one. */
  connect(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    // The compressor keeps ten explosions at once from clipping.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    this.master = ctx.createGain();
    const output = ctx.createGain();
    output.gain.value = 0.55;
    this.master.connect(limiter).connect(output).connect(ctx.destination);
    this.effects = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.effects.connect(this.master);
    this.musicBus.connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    const rng = mulberry32(12);
    for (let i = 0; i < data.length; i++) data[i] = rng() * 2 - 1;
    this.music = new Music(ctx, this.musicBus, this.noise);
    this.setVolumes(this.volumes.effects, this.volumes.music);
  }

  setVolumes(effects: number, music: number): void {
    this.volumes = { effects, music };
    if (!this.ctx) return;
    // Squared, because loudness is not linear.
    this.effects.gain.setTargetAtTime(effects * effects, this.ctx.currentTime, 0.03);
    this.musicBus.gain.setTargetAtTime(music * music * 2.6, this.ctx.currentTime, 0.03);
  }

  /** Pausing the game stops the clock of every sound. */
  setPaused(paused: boolean): void {
    const { ctx } = this;
    if (!ctx || !(ctx instanceof AudioContext)) return;
    void (paused ? ctx.suspend() : ctx.resume()).catch(() => {});
  }

  /** Once per frame. `danger` 0..1 fades the music layers in. */
  update(
    dt: number,
    listener: Listener,
    mood: { danger: number; boss: boolean; escape: boolean },
  ): void {
    const { ctx } = this;
    this.listener = listener;
    if (!ctx || ctx.state === 'suspended') return;
    const l = ctx.listener;
    const { position: p, forward: f, up: u } = listener;
    // Babylon is left-handed and WebAudio right-handed, so z is mirrored.
    if (l.positionX) {
      l.positionX.value = p.x;
      l.positionY.value = p.y;
      l.positionZ.value = -p.z;
      l.forwardX.value = f.x;
      l.forwardY.value = f.y;
      l.forwardZ.value = -f.z;
      l.upX.value = u.x;
      l.upY.value = u.y;
      l.upZ.value = -u.z;
    } else {
      // Firefox and older Safari.
      l.setPosition(p.x, p.y, -p.z);
      l.setOrientation(f.x, f.y, -f.z, u.x, u.y, -u.z);
    }
    this.music.update(mood);
    if (mood.escape) {
      this.alarmIn -= dt;
      if (this.alarmIn <= 0) {
        this.alarmIn = 1.6;
        this.tone(null, { type: 'square', from: 620, to: 620, time: 0.35, gain: 0.05 });
        this.tone(null, { type: 'square', from: 460, to: 460, time: 0.35, gain: 0.05, delay: 0.4 });
      }
    } else this.alarmIn = 0;
  }

  handle(e: GameEvent): void {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    switch (e.type) {
      case 'fire':
        this.fire(e.weapon, e.player ? null : e.position);
        break;
      case 'wallHit':
        if (this.limited('wall', 0.05)) break;
        this.burst(e.position, { filter: 'bandpass', from: 2600, to: 900, time: 0.09, gain: 0.25 });
        break;
      case 'hit':
        if (e.player) {
          if (this.limited('hit', 0.04)) break;
          // A clear difference between damage and a useless hit on armour.
          if (e.armored)
            this.tone(null, { type: 'triangle', from: 1900, to: 1500, time: 0.12, gain: 0.1 });
          else this.tone(null, { type: 'square', from: 520, to: 260, time: 0.06, gain: 0.07 });
        }
        break;
      case 'hurt':
        this.burst(null, { filter: 'lowpass', from: 900, to: 120, time: 0.28, gain: 0.7 });
        this.tone(null, { type: 'sawtooth', from: 170, to: 60, time: 0.25, gain: 0.22 });
        break;
      case 'explosion':
        this.explosion(e.position, e.size);
        break;
      case 'pickup':
        if (e.kind === 'keyRed' || e.kind === 'keyBlue') this.chime([523, 659, 784, 1047], 0.11);
        else this.chime([660, 990], 0.07);
        break;
      case 'cue':
        if (e.big) this.chime([523, 659, 784], 0.1);
        else this.chime([660, 990], 0.07);
        break;
      case 'door':
        this.burst(e.position, { filter: 'lowpass', from: 300, to: 1400, time: 0.7, gain: 0.8 });
        this.tone(e.position, { type: 'sawtooth', from: 70, to: 110, time: 0.7, gain: 0.3 });
        break;
      case 'locked':
        this.chime([220, 175], 0.13);
        break;
      case 'empty':
        this.tone(null, { type: 'square', from: 150, to: 120, time: 0.07, gain: 0.1 });
        break;
      case 'alert':
        this.alert(e);
        break;
      case 'windup':
        this.tone(e.position, { type: 'sawtooth', from: 240, to: 1300, time: 0.5, gain: 0.45 });
        break;
      case 'bossPhase':
        this.tone(null, { type: 'sawtooth', from: 52, to: 40, time: 1.5, gain: 0.35 });
        this.tone(null, { type: 'square', from: 78, to: 60, time: 1.2, gain: 0.12, delay: 0.1 });
        break;
      case 'died':
        this.tone(null, { type: 'sawtooth', from: 300, to: 40, time: 1.2, gain: 0.3 });
        break;
      case 'respawn':
        this.chime([392, 523, 659], 0.1);
        break;
      case 'complete':
        this.chime([523, 659, 784, 1047, 1319], 0.16);
        break;
      default:
        break;
    }
  }

  private fire(weapon: WeaponKind, at: Vector3 | null): void {
    if (this.limited(`fire-${weapon}-${at ? 1 : 0}`, 0.045)) return;
    const pitch = 0.96 + Math.random() * 0.08;
    switch (weapon) {
      case 'laser':
        this.tone(at, { type: 'sawtooth', from: 1500 * pitch, to: 260, time: 0.11, gain: 0.1 });
        this.tone(at, { type: 'square', from: 420 * pitch, to: 110, time: 0.09, gain: 0.07 });
        break;
      case 'scatter':
        this.burst(at, { filter: 'lowpass', from: 3800, to: 260, time: 0.26, gain: 0.7 });
        this.tone(at, { from: 190, to: 50, time: 0.18, gain: 0.45 });
        break;
      case 'rocket':
      case 'homing':
      case 'bossMissile':
        this.burst(at, { filter: 'bandpass', from: 500, to: 2200, q: 1.2, time: 0.55, gain: 0.6 });
        this.tone(at, { from: 130, to: 60, time: 0.3, gain: 0.35 });
        break;
      case 'gunnerShot':
        this.tone(at, { type: 'square', from: 340 * pitch, to: 90, time: 0.22, gain: 0.5 });
        break;
      case 'turretShot':
        this.tone(at, { type: 'sawtooth', from: 900 * pitch, to: 380, time: 0.07, gain: 0.38 });
        break;
      case 'bossShot':
        this.tone(at, { type: 'square', from: 240 * pitch, to: 70, time: 0.2, gain: 0.45 });
        break;
      case 'bossNova':
        this.tone(at, { type: 'sawtooth', from: 700, to: 60, time: 0.8, gain: 0.8 });
        this.burst(at, { filter: 'lowpass', from: 2500, to: 150, time: 0.7, gain: 0.8 });
        break;
    }
  }

  private explosion(at: Vector3, size: number): void {
    if (this.limited('explosion', 0.06)) return;
    const time = 0.45 + size * 0.09;
    const gain = Math.min(2.4, 0.7 + size * 0.16);
    this.burst(at, { filter: 'lowpass', from: 2400, to: 70, time, gain });
    this.tone(at, { from: 120, to: 28, time: time * 0.8, gain });
    this.burst(at, { filter: 'highpass', from: 1800, to: 3500, time: 0.12, gain: gain * 0.35 });
  }

  /** Each kind announces itself differently, so they can be told apart unseen. */
  private alert({ kind, position }: Extract<GameEvent, { type: 'alert' }>): void {
    if (kind === 'gunner') {
      this.tone(position, { type: 'square', from: 180, to: 180, time: 0.12, gain: 0.4 });
      this.tone(position, {
        type: 'square',
        from: 130,
        to: 130,
        time: 0.2,
        gain: 0.4,
        delay: 0.16,
      });
    } else if (kind === 'chaser') {
      this.tone(position, { type: 'sawtooth', from: 700, to: 1700, time: 0.22, gain: 0.35 });
      this.tone(position, {
        type: 'sawtooth',
        from: 1700,
        to: 900,
        time: 0.2,
        gain: 0.3,
        delay: 0.2,
      });
    } else {
      for (let i = 0; i < 3; i++) {
        const delay = i * 0.09;
        this.tone(position, {
          type: 'triangle',
          from: 1100,
          to: 1100,
          time: 0.05,
          gain: 0.5,
          delay,
        });
      }
    }
  }

  private chime(notes: number[], step: number): void {
    notes.forEach((from, i) => {
      this.tone(null, {
        type: 'triangle',
        from,
        to: from,
        time: 0.28,
        gain: 0.16,
        delay: i * step,
      });
    });
  }

  /** True when the same sound was played less than `gap` seconds ago. */
  private limited(name: string, gap: number): boolean {
    const now = this.ctx!.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -1) < gap) return true;
    this.lastPlayed.set(name, now);
    return false;
  }

  private tone(at: Vector3 | null, o: ToneOptions): void {
    this.voice(at, o, (ctx, t) => {
      const osc = ctx.createOscillator();
      osc.type = o.type ?? 'sine';
      osc.frequency.setValueAtTime(o.from, t);
      if (o.to !== o.from) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.time);
      return { source: osc, output: osc };
    });
  }

  private burst(at: Vector3 | null, o: NoiseOptions): void {
    this.voice(at, o, (ctx, t) => {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      source.loopStart = Math.random() * 0.5;
      const filter = ctx.createBiquadFilter();
      filter.type = o.filter;
      filter.Q.value = o.q ?? 0.7;
      filter.frequency.setValueAtTime(o.from, t);
      filter.frequency.exponentialRampToValueAtTime(o.to, t + o.time);
      source.connect(filter);
      return { source, output: filter };
    });
  }

  private voice(
    at: Vector3 | null,
    { gain, time, delay = 0 }: { gain: number; time: number; delay?: number },
    make: (
      ctx: BaseAudioContext,
      t: number,
    ) => { source: AudioScheduledSourceNode; output: AudioNode },
  ): void {
    const { ctx, listener } = this;
    if (!ctx || this.voices >= MAX_VOICES) return;
    if (at && listener) {
      const { x, y, z } = listener.position;
      if (Math.hypot(at.x - x, at.y - y, at.z - z) > HEARING) return;
    }
    const t = ctx.currentTime + delay;
    const { source, output } = make(ctx, t);
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.0001, t);
    level.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    level.gain.exponentialRampToValueAtTime(0.0001, t + time);
    output.connect(level);
    let last: AudioNode = level;
    if (at) {
      const panner = ctx.createPanner();
      // Plain stereo panning: far cheaper than HRTF, and clear on phone speakers.
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = 7;
      panner.rolloffFactor = 1.3;
      if (panner.positionX) {
        panner.positionX.value = at.x;
        panner.positionY.value = at.y;
        panner.positionZ.value = -at.z;
      } else panner.setPosition(at.x, at.y, -at.z);
      level.connect(panner);
      last = panner;
    }
    last.connect(this.effects);
    this.voices++;
    source.onended = () => {
      this.voices--;
      last.disconnect();
    };
    source.start(t);
    source.stop(t + time + 0.02);
  }
}
