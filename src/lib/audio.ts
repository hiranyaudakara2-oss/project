class ArenaAudioEngine {
  private ctx: AudioContext | null = null;
  private musicOsc: OscillatorNode | null = null;
  private musicGain: GainNode | null = null;
  private soundEnabled = true;
  private musicEnabled = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setPreferences(sound: boolean, music: boolean) {
    this.soundEnabled = sound;
    this.musicEnabled = music;
    if (music) {
      this.startAmbientMusic();
    } else {
      this.stopAmbientMusic();
    }
  }

  private playTone(freq: number, duration: number, type: OscillatorType = 'sine', volume = 0.08, delay = 0) {
    if (!this.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Ignore autoplay lock before user gesture
    }
  }

  playBootReveal() {
    this.playTone(220, 0.25, 'triangle', 0.05, 0);
    this.playTone(330, 0.25, 'triangle', 0.06, 0.12);
    this.playTone(440, 0.35, 'sine', 0.07, 0.24);
    this.playTone(660, 0.5, 'sine', 0.08, 0.38);
  }

  playClick() {
    this.playTone(540, 0.06, 'sine', 0.04);
  }

  playCorrect() {
    this.playTone(523.25, 0.12, 'triangle', 0.07, 0);
    this.playTone(659.25, 0.12, 'triangle', 0.07, 0.08);
    this.playTone(783.99, 0.22, 'sine', 0.08, 0.16);
  }

  playWrong() {
    this.playTone(220, 0.15, 'sawtooth', 0.04, 0);
    this.playTone(165, 0.25, 'sawtooth', 0.04, 0.1);
  }

  playTick() {
    this.playTone(880, 0.04, 'square', 0.02);
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.playTone(n, 0.28, 'triangle', 0.08, i * 0.1));
  }

  startAmbientMusic() {
    if (!this.musicEnabled || this.musicOsc) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(110, ctx.currentTime);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(320, ctx.currentTime);
      gain.gain.setValueAtTime(0.018, ctx.currentTime);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this.musicOsc = osc;
      this.musicGain = gain;
    } catch {
      // Ignore if blocked before gesture
    }
  }

  stopAmbientMusic() {
    if (this.musicOsc) {
      try {
        this.musicOsc.stop();
        this.musicOsc.disconnect();
      } catch {
        // ignore
      }
      this.musicOsc = null;
    }
    if (this.musicGain) {
      try {
        this.musicGain.disconnect();
      } catch {
        // ignore
      }
      this.musicGain = null;
    }
  }
}

export const arenaAudio = new ArenaAudioEngine();
