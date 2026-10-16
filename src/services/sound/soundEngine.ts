/**
 * Zero-dependency Web Audio Synthesizer for Console-grade Handheld UI Chimes
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private isEnabled: boolean = true;
  private masterVolume: number = 75; // 0 - 100

  constructor() {
    // AudioContext will initialize on first user gesture
  }

  public setEnabled(enabled: boolean): void {
    this.isEnabled = enabled;
  }

  public setVolume(volume: number): void {
    this.masterVolume = Math.min(100, Math.max(0, volume));
  }

  private getVolumeMultiplier(): number {
    if (!this.isEnabled || this.masterVolume <= 0) return 0;
    return this.masterVolume / 100;
  }

  private initCtx(): AudioContext | null {
    if (!this.isEnabled || this.masterVolume <= 0) return null;
    if (!this.ctx) {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtxClass) {
        this.ctx = new AudioCtxClass();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * Snappy click/tick on D-Pad or stick navigation
   */
  public playNavMove(): void {
    const mult = this.getVolumeMultiplier();
    if (mult <= 0) return;

    const ctx = this.initCtx();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.04);

    gain.gain.setValueAtTime(0.08 * mult, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001 * mult, ctx.currentTime + 0.04);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.045);
  }

  /**
   * Harmonious confirmation chime on pressing 'A' / Confirm
   */
  public playSelect(): void {
    const mult = this.getVolumeMultiplier();
    if (mult <= 0) return;

    const ctx = this.initCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    [523.25, 659.25].forEach((freq, i) => { // C5 to E5
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.03);

      gain.gain.setValueAtTime(0.12 * mult, now + i * 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001 * mult, now + i * 0.03 + 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + i * 0.03);
      osc.stop(now + i * 0.03 + 0.13);
    });
  }

  /**
   * Harmonious ascending chime on success / game added
   */
  public playSuccess(): void {
    const mult = this.getVolumeMultiplier();
    if (mult <= 0) return;

    const ctx = this.initCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => { // C5 -> E5 -> G5
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.05);

      gain.gain.setValueAtTime(0.12 * mult, now + i * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001 * mult, now + i * 0.05 + 0.15);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.16);
    });
  }

  /**
   * Soft descending tone on pressing 'B' / Back / Cancel
   */
  public playBack(): void {
    const mult = this.getVolumeMultiplier();
    if (mult <= 0) return;

    const ctx = this.initCtx();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(392, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(261.63, ctx.currentTime + 0.08);

    gain.gain.setValueAtTime(0.1 * mult, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001 * mult, ctx.currentTime + 0.08);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.085);
  }

  /**
   * Deep energetic whoosh on launching a game
   */
  public playLaunch(): void {
    const mult = this.getVolumeMultiplier();
    if (mult <= 0) return;

    const ctx = this.initCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + 0.25);

    gain.gain.setValueAtTime(0.01 * mult, now);
    gain.gain.linearRampToValueAtTime(0.15 * mult, now + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.001 * mult, now + 0.3);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.32);
  }

  public playDrawer(): void {
    this.playDrawerOpen();
  }

  /**
   * High-tech slide open sound for Quick Access OSD Menu
   */
  public playDrawerOpen(): void {
    const mult = this.getVolumeMultiplier();
    if (mult <= 0) return;

    const ctx = this.initCtx();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(600, now + 0.08);

    gain.gain.setValueAtTime(0.08 * mult, now);
    gain.gain.exponentialRampToValueAtTime(0.001 * mult, now + 0.08);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.085);
  }
}

export const soundEngine = new SoundEngine();
