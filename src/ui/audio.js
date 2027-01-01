/**
 * Agent B - procedural WebAudio sound effects. No audio files.
 * Call unlock() on the first user gesture (click); every method is safe to
 * call before unlock (it does nothing) and after unlock.
 */
export class AudioFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.windGain = null;
    this.windFilter = null;
    this.glideOn = false;
    this.sprintOn = false;
    this.lastClimb = 0;
    this.lastImpact = 0;
    this.volume = 0.7;
    // user volumes (0..1), applied live by setVolumes() from the settings menu
    this.volumes = { master: 0.7, music: 0.5, sfx: 0.8 };
    this.outGain = null;
    this.musicGain = null;
    this.musicNodes = null;
  }

  /** Live volume control (0..1 each). Safe before unlock. */
  setVolumes(v) {
    if (!v) return;
    if (v.master !== undefined) this.volumes.master = Math.max(0, Math.min(1, +v.master || 0));
    if (v.music !== undefined) this.volumes.music = Math.max(0, Math.min(1, +v.music || 0));
    if (v.sfx !== undefined) this.volumes.sfx = Math.max(0, Math.min(1, +v.sfx || 0));
    this.volume = this.volumes.master;
    this._applyVolumes();
  }

  _applyVolumes() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const set = (g, value) => {
      if (!g) return;
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(value, t, 0.04);
    };
    set(this.outGain, this.volumes.master);
    set(this.master, this.volumes.sfx);
    set(this.musicGain, this.volumes.music * 0.55);
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        try { this.ctx.resume(); } catch (e) { /* ignore */ }
      }
      return;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    try {
      const ctx = new AC();
      this.ctx = ctx;
      // master -> compressor -> speakers; sfx and music are separate buses
      const outGain = ctx.createGain();
      outGain.gain.value = this.volumes.master;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 22;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.18;
      outGain.connect(comp);
      comp.connect(ctx.destination);
      this.outGain = outGain;
      const master = ctx.createGain();
      master.gain.value = this.volumes.sfx;
      master.connect(outGain);
      this.master = master;
      const musicGain = ctx.createGain();
      musicGain.gain.value = this.volumes.music * 0.55;
      musicGain.connect(outGain);
      this.musicGain = musicGain;
      this._startMusic();

      // shared white noise buffer
      const len = Math.floor(ctx.sampleRate * 1.2);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;

      // continuous wind bed (glide / sprint)
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 500;
      filter.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      src.start();
      this.windFilter = filter;
      this.windGain = g;
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) {
      this.ctx = null;
    }
  }

  // ------------------------------------------------------------------ soft forest pad (music bus)
  _startMusic() {
    const ctx = this.ctx;
    if (!ctx || this.musicNodes) return;
    try {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 620;
      filter.Q.value = 0.4;
      const pad = ctx.createGain();
      pad.gain.value = 0.16;
      filter.connect(pad);
      pad.connect(this.musicGain);
      // A minor-ish drone: A2, E3, A3, C4 with slow detune drift
      const notes = [[110.0, 'sine', 0.5], [164.81, 'sine', 0.34], [220.0, 'triangle', 0.18], [261.63, 'sine', 0.12]];
      const oscs = [];
      for (const [f, type, g] of notes) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        o.detune.value = (Math.random() - 0.5) * 8;
        const og = ctx.createGain();
        og.gain.value = g;
        o.connect(og);
        og.connect(filter);
        o.start();
        oscs.push(o);
      }
      // slow swell so the pad breathes
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.07;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.05;
      lfo.connect(lfoGain);
      lfoGain.connect(pad.gain);
      lfo.start();
      this.musicNodes = { filter, pad, oscs, lfo };
    } catch (e) {
      this.musicNodes = null;
    }
  }

  // ------------------------------------------------------------------ low level
  _noise(t, dur, { type = 'highpass', freq = 1200, freqEnd = 0, q = 0.8, gain = 0.4, attack = 0.002 } = {}) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.9 + Math.random() * 0.25;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    const off = Math.random() * 0.8;
    src.start(t, off, dur + 0.06);
  }

  _tone(t, dur, { type = 'sine', f0 = 440, f1 = 0, gain = 0.3, attack = 0.003 } = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  _updateWind() {
    if (!this.ctx || !this.windGain) return;
    const t = this.ctx.currentTime;
    const target = (this.glideOn ? 0.34 : 0) + (this.sprintOn ? 0.24 : 0);
    this.windGain.gain.cancelScheduledValues(t);
    this.windGain.gain.setTargetAtTime(target, t, 0.18);
    const freq = (this.glideOn ? 420 : 0) + (this.sprintOn ? 900 : 0) + 260;
    this.windFilter.frequency.cancelScheduledValues(t);
    this.windFilter.frequency.setTargetAtTime(freq, t, 0.2);
  }

  // ------------------------------------------------------------------ game sounds
  shoot(kind = 'pistol') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (kind === 'smg') {
      const p = 0.94 + Math.random() * 0.14;
      this._noise(t, 0.085, { type: 'bandpass', freq: 1500 * p, freqEnd: 700 * p, q: 0.6, gain: 0.55 });
      this._noise(t, 0.03, { type: 'highpass', freq: 3800, gain: 0.35 });
      this._tone(t, 0.075, { type: 'triangle', f0: 210 * p, f1: 70, gain: 0.5 });
    } else {
      const p = 0.95 + Math.random() * 0.1;
      this._noise(t, 0.16, { type: 'highpass', freq: 1000 * p, freqEnd: 420, q: 0.5, gain: 0.8 });
      this._noise(t, 0.035, { type: 'bandpass', freq: 4200, q: 1.2, gain: 0.45 });
      this._tone(t, 0.13, { type: 'sine', f0: 170 * p, f1: 48, gain: 0.75 });
      this._tone(t, 0.04, { type: 'square', f0: 1900 * p, f1: 1200, gain: 0.1 });
    }
  }

  dryFire() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.03, { type: 'square', f0: 2100, f1: 1400, gain: 0.09 });
    this._noise(t, 0.02, { type: 'highpass', freq: 3000, gain: 0.14 });
  }

  reload() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // mag release
    this._noise(t + 0.05, 0.035, { type: 'bandpass', freq: 2400, q: 2.0, gain: 0.28 });
    this._tone(t + 0.05, 0.04, { type: 'square', f0: 900, f1: 600, gain: 0.1 });
    // mag slide home
    this._noise(t + 0.62, 0.07, { type: 'bandpass', freq: 1300, freqEnd: 700, q: 1.2, gain: 0.38 });
    this._tone(t + 0.62, 0.07, { type: 'triangle', f0: 320, f1: 170, gain: 0.22 });
    // slide rack
    this._noise(t + 0.98, 0.09, { type: 'highpass', freq: 1700, freqEnd: 3200, q: 0.9, gain: 0.34 });
    this._tone(t + 1.08, 0.05, { type: 'square', f0: 1400, f1: 800, gain: 0.12 });
  }

  hit() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.055, { type: 'triangle', f0: 1650, f1: 1150, gain: 0.22 });
    this._tone(t, 0.03, { type: 'sine', f0: 2500, f1: 1900, gain: 0.12 });
    this._noise(t, 0.025, { type: 'highpass', freq: 4200, gain: 0.2 });
  }

  impact() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - this.lastImpact < 0.035) return;
    this.lastImpact = t;
    this._noise(t, 0.06, { type: 'bandpass', freq: 620, freqEnd: 260, q: 0.9, gain: 0.24 });
    this._tone(t, 0.05, { type: 'sine', f0: 190, f1: 90, gain: 0.2 });
  }

  breakTarget() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._noise(t, 0.42, { type: 'lowpass', freq: 3600, freqEnd: 260, q: 0.7, gain: 0.7 });
    this._noise(t, 0.12, { type: 'bandpass', freq: 1900, q: 1.0, gain: 0.45 });
    this._tone(t, 0.4, { type: 'sawtooth', f0: 240, f1: 48, gain: 0.38 });
    this._tone(t + 0.03, 0.3, { type: 'sine', f0: 2200, f1: 700, gain: 0.14 });
    this._tone(t + 0.12, 0.34, { type: 'sine', f0: 2900, f1: 1100, gain: 0.1 });
    this._tone(t + 0.2, 0.4, { type: 'triangle', f0: 380, f1: 120, gain: 0.2 });
  }

  jump() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._noise(t, 0.2, { type: 'bandpass', freq: 520, freqEnd: 1900, q: 1.4, gain: 0.28 });
    this._tone(t, 0.12, { type: 'sine', f0: 280, f1: 520, gain: 0.12 });
  }

  land() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._tone(t, 0.2, { type: 'sine', f0: 105, f1: 42, gain: 0.55 });
    this._noise(t, 0.12, { type: 'lowpass', freq: 520, freqEnd: 160, gain: 0.36 });
  }

  climb() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t - this.lastClimb < 0.24) return;
    this.lastClimb = t;
    const p = 0.85 + Math.random() * 0.35;
    this._noise(t, 0.075, { type: 'bandpass', freq: 1500 * p, freqEnd: 900 * p, q: 2.4, gain: 0.2 });
    this._tone(t, 0.04, { type: 'triangle', f0: 130 * p, f1: 80, gain: 0.12 });
  }

  glide(on) {
    this.glideOn = !!on;
    this._updateWind();
  }

  sprintWind(active) {
    this.sprintOn = !!active;
    this._updateWind();
  }

  switchWeapon() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._noise(t, 0.035, { type: 'bandpass', freq: 2300, q: 1.6, gain: 0.26 });
    this._noise(t + 0.09, 0.045, { type: 'bandpass', freq: 1500, q: 1.4, gain: 0.3 });
    this._tone(t + 0.09, 0.05, { type: 'square', f0: 820, f1: 520, gain: 0.08 });
  }

  win() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this._tone(t + i * 0.13, 0.85, { type: 'triangle', f0: f, gain: 0.26 });
      this._tone(t + i * 0.13, 0.6, { type: 'sine', f0: f * 2, gain: 0.09 });
    });
    this._tone(t + 0.62, 1.4, { type: 'sine', f0: 261.63, gain: 0.18, attack: 0.2 });
    this._tone(t + 0.62, 1.4, { type: 'sine', f0: 392.0, gain: 0.12, attack: 0.2 });
    this._noise(t, 0.5, { type: 'highpass', freq: 5200, gain: 0.12, attack: 0.15 });
  }
}
