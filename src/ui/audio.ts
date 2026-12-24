/** Just enough sound to prove audio is unlocked: a blip per shot. */
export class Audio {
  private ctx: AudioContext | null = null;

  /** Must be called from a user gesture. */
  unlock(): void {
    try {
      this.ctx ??= new AudioContext();
      this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  shot(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.12);
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }
}
