/** Sixteenth notes are scheduled this far ahead, so slow frames do not cause gaps. */
const LOOKAHEAD = 0.25;
const CALM_BPM = 96;

type Layer = 'pad' | 'bass' | 'drums' | 'lead';

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

/** Four bars, one chord each: Dm, B flat, Gm, A. */
const CHORDS = [
  [50, 57, 62, 65],
  [46, 53, 62, 65],
  [43, 50, 58, 62],
  [45, 52, 61, 64],
];
const BASS_STEPS = [0, 3, 6, 8, 11, 14];
const LEAD = [12, 0, 7, 3, 12, 7, 15, 12, 10, 7, 3, 7, 12, 15, 19, 15];

/** Loops one harmony and fades layers in and out with the danger. */
export class Music {
  private readonly layers: Record<Layer, GainNode>;
  private step = 0;
  private nextTime = 0;
  private bpm = CALM_BPM;

  constructor(
    private readonly ctx: BaseAudioContext,
    output: AudioNode,
    private readonly noise: AudioBuffer,
  ) {
    const layer = () => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(output);
      return g;
    };
    this.layers = { pad: layer(), bass: layer(), drums: layer(), lead: layer() };
  }

  update({ danger, boss, escape }: { danger: number; boss: boolean; escape: boolean }): void {
    const { ctx } = this;
    const now = ctx.currentTime;
    const ramp = (from: number, to: number) =>
      Math.min(1, Math.max(0, (danger - from) / (to - from)));
    const top = boss || escape;
    const levels: Record<Layer, number> = {
      pad: 0.9 - 0.35 * danger,
      bass: top ? 1 : 0.25 + 0.75 * ramp(0.05, 0.3),
      drums: top ? 1 : ramp(0.2, 0.55),
      lead: top ? 1 : 0.6 * ramp(0.65, 0.95),
    };
    for (const [name, value] of Object.entries(levels) as [Layer, number][]) {
      this.layers[name].gain.setTargetAtTime(value, now, 0.6);
    }
    this.bpm = escape ? 148 : boss ? 126 : CALM_BPM + 14 * danger;
    // After a pause or a long stall, carry on from now instead of catching up.
    if (this.nextTime < now) this.nextTime = now + 0.05;
    while (this.nextTime < now + LOOKAHEAD) {
      this.play(this.step, this.nextTime, levels);
      this.step = (this.step + 1) % 64;
      this.nextTime += 60 / this.bpm / 4;
    }
  }

  private play(step: number, t: number, levels: Record<Layer, number>): void {
    const chord = CHORDS[Math.floor(step / 16)]!;
    const beat = step % 16;
    const sixteenth = 60 / this.bpm / 4;
    if (beat === 0) {
      for (const note of chord) this.pad(midi(note), t, sixteenth * 17);
    }
    if (levels.bass > 0.02 && BASS_STEPS.includes(beat)) {
      const octave = beat === 14 ? 12 : 0;
      this.note('bass', 'sawtooth', midi(chord[0]! - 12 + octave), t, sixteenth * 1.8, 0.3, 420);
    }
    if (levels.drums > 0.02) {
      if (beat === 0 || beat === 8 || beat === 10) this.kick(t);
      if (beat === 4 || beat === 12) this.hiss(t, 1500, 0.16, 0.3);
      if (beat % 2 === 0) this.hiss(t, 7500, 0.04, beat % 4 === 2 ? 0.14 : 0.07);
    }
    if (levels.lead > 0.02) {
      const note = chord[0]! + 12 + LEAD[beat]!;
      // Stay inside the last bar's A major instead of its minor third.
      const fixed =
        step >= 48 && (LEAD[beat]! % 12 === 3 || LEAD[beat]! % 12 === 10) ? note + 1 : note;
      this.note('lead', 'square', midi(fixed), t, sixteenth * 0.9, 0.055, 2600);
    }
  }

  private pad(freq: number, t: number, time: number): void {
    const { ctx } = this;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(260, t);
    filter.frequency.linearRampToValueAtTime(720, t + time * 0.5);
    filter.frequency.linearRampToValueAtTime(260, t + time);
    const level = ctx.createGain();
    level.gain.setValueAtTime(0, t);
    level.gain.linearRampToValueAtTime(0.055, t + 0.5);
    level.gain.setValueAtTime(0.055, t + time * 0.8);
    level.gain.linearRampToValueAtTime(0, t + time);
    filter.connect(level).connect(this.layers.pad);
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + time);
    }
  }

  private note(
    layer: Layer,
    type: OscillatorType,
    freq: number,
    t: number,
    time: number,
    gain: number,
    cutoff: number,
  ): void {
    const { ctx } = this;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff * 2.2, t);
    filter.frequency.exponentialRampToValueAtTime(cutoff, t + time);
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.0001, t);
    level.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    level.gain.exponentialRampToValueAtTime(0.0001, t + time);
    osc.connect(filter).connect(level).connect(this.layers[layer]);
    osc.start(t);
    osc.stop(t + time + 0.02);
  }

  private kick(t: number): void {
    const { ctx } = this;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(130, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.55, t);
    level.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(level).connect(this.layers.drums);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  private hiss(t: number, cutoff: number, time: number, gain: number): void {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = cutoff;
    const level = ctx.createGain();
    level.gain.setValueAtTime(gain, t);
    level.gain.exponentialRampToValueAtTime(0.0001, t + time);
    source.connect(filter).connect(level).connect(this.layers.drums);
    source.start(t, (t * 7) % 0.5, time + 0.02);
  }
}
