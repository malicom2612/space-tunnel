export type Quality = 'low' | 'medium' | 'high';

export interface QualityProfile {
  /** Upper limit for device pixel ratio. */
  maxRatio: number;
  /** Full-screen bloom. Without it the frames get stronger painted-on glow. */
  post: boolean;
  halo: number;
  dust: number;
  anisotropy: number;
}

export const PROFILES: Record<Quality, QualityProfile> = {
  low: { maxRatio: 1, post: false, halo: 0.15, dust: 120, anisotropy: 1 },
  medium: { maxRatio: 1.5, post: false, halo: 0.15, dust: 260, anisotropy: 4 },
  high: { maxRatio: 2, post: true, halo: 0.12, dust: 500, anisotropy: 8 },
};

const ORDER: Quality[] = ['low', 'medium', 'high'];
const WINDOW = 2.5;
const TARGET_FPS = 50;

/**
 * Automatic quality. Starts from a guess and only steps down: first the
 * resolution, then the profile. Never steps up, so it cannot oscillate.
 */
export class QualityGovernor {
  scale = 1;
  private time = 0;
  private frames = 0;

  constructor(public quality: Quality) {}

  /** Feed every rendered frame; returns true when something changed. */
  frame(seconds: number): boolean {
    // Stalls (tab switch, shader compile) say nothing about steady speed.
    if (seconds > 0.25) return false;
    this.time += seconds;
    this.frames++;
    if (this.time < WINDOW) return false;
    const fps = this.frames / this.time;
    this.time = this.frames = 0;
    if (fps >= TARGET_FPS) return false;
    if (this.scale > 0.75) {
      this.scale = 0.75;
      return true;
    }
    const next = ORDER[ORDER.indexOf(this.quality) - 1];
    if (next) {
      this.quality = next;
      this.scale = 1;
      return true;
    }
    if (this.scale > 0.55) {
      this.scale = 0.55;
      return true;
    }
    return false;
  }
}
