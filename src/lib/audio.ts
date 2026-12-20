export const BG_MUSIC_URL = '/assets/aistudio/Summit_of_Giants_70fa5873.mp3';

class ArenaAudioEngine {
  private ctx: AudioContext | null = null;
  private bgAudio: HTMLAudioElement | null = null;
  private soundEnabled = true;
  private musicEnabled = true;
  private unlockAttached = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private ensureBgAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.bgAudio) {
      const audio = new Audio(BG_MUSIC_URL);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0.25;
      this.bgAudio = audio;
    }
    return this.bgAudio;
  }

  private handleUnlockGesture = () => {
    this.detachUnlockListeners();
    if (this.musicEnabled) {
      void this.tryPlayBgAudio();
    }
  };

  private attachUnlockListeners() {
    if (typeof window === 'undefined' || this.unlockAttached) return;
    this.unlockAttached = true;
    window.addEventListener('pointerdown', this.handleUnlockGesture, { once: true, passive: true });
    window.addEventListener('keydown', this.handleUnlockGesture, { once: true, passive: true });
  }

  private detachUnlockListeners() {
    if (typeof window === 'undefined' || !this.unlockAttached) return;
    this.unlockAttached = false;
    window.removeEventListener('pointerdown', this.handleUnlockGesture);
    window.removeEventListener('keydown', this.handleUnlockGesture);
  }

  private async tryPlayBgAudio() {
    if (!this.musicEnabled) return;
    const audio = this.ensureBgAudio();
    if (!audio) return;
    if (!audio.paused) return;

    try {
      await audio.play();
      this.detachUnlockListeners();
    } catch {
      // Browser blocked autoplay before user gesture; retry automatically on next tap/key
      this.attachUnlockListeners();
    }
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

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.08,
    delay = 0
  ) {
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

  playStreak(streak: number) {
    const step = Math.min(streak - 2, 5);
    const base = 523.25 * Math.pow(1.06, Math.max(0, step));
    this.playTone(base, 0.11, 'triangle', 0.075, 0);
    this.playTone(base * 1.25, 0.11, 'triangle', 0.08, 0.065);
    this.playTone(base * 1.5, 0.2, 'sine', 0.085, 0.13);
    if (streak >= 4) {
      this.playTone(base * 2, 0.24, 'sine', 0.06, 0.19);
    }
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

  playLevelUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((n, i) => {
      this.playTone(n, i === notes.length - 1 ? 0.42 : 0.16, 'triangle', 0.075, i * 0.075);
    });
    this.playTone(1046.5, 0.45, 'sine', 0.055, 0.3);
  }

  startAmbientMusic() {
    if (!this.musicEnabled) return;
    void this.tryPlayBgAudio();
  }

  stopAmbientMusic() {
    this.detachUnlockListeners();
    if (this.bgAudio) {
      try {
        this.bgAudio.pause();
      } catch {
        // ignore
      }
    }
  }
}

export const arenaAudio = new ArenaAudioEngine();
