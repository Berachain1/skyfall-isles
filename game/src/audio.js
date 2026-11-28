// Every sound is synthesised here: no audio files. Short filtered noise makes
// stone, chalk, cloudstone and crystal read differently; the amber countdown is
// a ticking clock that speeds up as the block's time runs out; an ambient drone
// carries the run and swells with danger.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ambience = null;
    this.tensionGain = null;
    this.masterLevel = 0.5;
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterLevel;
      this.master.connect(this.ctx.destination);
      const length = Math.floor(this.ctx.sampleRate * 2);
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.setTargetAtTime(muted ? 0 : this.masterLevel, this.ctx.currentTime, 0.02);
  }

  tone({ freq = 440, to = freq, type = 'sine', duration = 0.15, volume = 0.2, delay = 0, curve = 'exp' }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    else osc.frequency.linearRampToValueAtTime(Math.max(20, to), t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.03);
  }

  hiss({ duration = 0.15, volume = 0.2, from = 2400, to = 500, q = 0.8, delay = 0, type = 'lowpass' }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    source.playbackRate.value = 1;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, to), t + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, volume), t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t, Math.random() * 1.2);
    source.stop(t + duration + 0.02);
  }

  play(name, detail = 0) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'ui':
        this.tone({ freq: 540, to: 760, type: 'square', duration: 0.06, volume: 0.06 });
        break;
      case 'mine':
        this.hiss({ duration: 0.1, volume: 0.1, from: 1500 + detail * 900, to: 420 });
        this.tone({ freq: 150 + detail * 60, to: 90, type: 'triangle', duration: 0.07, volume: 0.06 });
        break;
      case 'break':
        this.hiss({ duration: 0.24, volume: 0.22, from: 2600, to: 220 });
        this.tone({ freq: 190, to: 70, type: 'triangle', duration: 0.18, volume: 0.1 });
        break;
      case 'place':
        this.tone({ freq: 210, to: 150, type: 'square', duration: 0.07, volume: 0.1 });
        this.hiss({ duration: 0.05, volume: 0.08, from: 3200, to: 1400 });
        break;
      case 'jump':
        this.tone({ freq: 320, to: 540, type: 'sine', duration: 0.13, volume: 0.09 });
        break;
      case 'land':
        this.tone({ freq: 130, to: 54, type: 'sine', duration: 0.16, volume: 0.14 });
        this.hiss({ duration: 0.1, volume: 0.06, from: 900, to: 200 });
        break;
      case 'step':
        this.hiss({ duration: 0.05, volume: 0.035, from: 1200, to: 500, q: 1.2 });
        break;
      case 'tick':
        this.tone({ freq: 900 + detail * 1100, to: 800 + detail * 1000, type: 'square', duration: 0.035, volume: 0.055 });
        break;
      case 'collapse':
        this.hiss({ duration: 0.5, volume: 0.2, from: 1400, to: 90 });
        this.tone({ freq: 260, to: 60, type: 'triangle', duration: 0.45, volume: 0.12 });
        break;
      case 'crystal':
        [660, 880, 1320, 1760].forEach((freq, i) => {
          this.tone({ freq, to: freq, type: 'triangle', duration: 0.4, volume: 0.11, delay: i * 0.07 });
          this.tone({ freq: freq * 2, to: freq * 2, type: 'sine', duration: 0.25, volume: 0.03, delay: i * 0.07 });
        });
        this.hiss({ duration: 0.5, volume: 0.06, from: 6000, to: 2400, type: 'highpass' });
        break;
      case 'win':
        [329, 392, 493, 587, 659, 784].forEach((freq, i) => {
          this.tone({ freq, to: freq, type: 'triangle', duration: 0.5, volume: 0.13, delay: i * 0.16 });
        });
        break;
      case 'fall':
        this.tone({ freq: 420, to: 60, type: 'sine', duration: 1.4, volume: 0.16 });
        this.hiss({ duration: 1.5, volume: 0.18, from: 1200, to: 180 });
        break;
      case 'fail':
        [392, 330, 262, 196].forEach((freq, i) => {
          this.tone({ freq, to: freq * 0.98, type: 'triangle', duration: 0.55, volume: 0.12, delay: i * 0.18 });
        });
        this.hiss({ duration: 1.2, volume: 0.12, from: 900, to: 90 });
        break;
      case 'deny':
        this.tone({ freq: 180, to: 120, type: 'square', duration: 0.09, volume: 0.07 });
        break;
      default:
        break;
    }
  }

  startAmbience() {
    if (!this.ctx || this.ambience) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(1, ctx.currentTime, 1.2);
    out.connect(this.master);

    const drone = ctx.createGain();
    drone.gain.value = 0.5;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    drone.connect(filter).connect(out);

    for (const [freq, level, type] of [
      [98, 0.05, 'sine'],
      [147, 0.03, 'triangle'],
      [196, 0.016, 'sine'],
    ]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.value = level;
      osc.connect(gain).connect(drone);
      osc.start();
    }

    // A slow breath in the drone.
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.06;
    lfoGain.gain.value = 90;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    // Wind under everything.
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 620;
    windFilter.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.035;
    wind.connect(windFilter).connect(windGain).connect(out);
    wind.start();

    // Danger hum, silent until the twist says otherwise.
    const tension = ctx.createOscillator();
    tension.type = 'sine';
    tension.frequency.value = 58;
    this.tensionGain = ctx.createGain();
    this.tensionGain.gain.value = 0;
    tension.connect(this.tensionGain).connect(this.master);
    tension.start();

    this.ambience = { out, wind, drone };
  }

  setTension(level) {
    if (!this.ctx || !this.tensionGain) return;
    const target = Math.max(0, Math.min(1, level)) * 0.07;
    this.tensionGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.2);
  }

  stopAmbience() {
    if (!this.ctx || !this.ambience) return;
    const { out, wind } = this.ambience;
    out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
    wind.stop(this.ctx.currentTime + 1.5);
    if (this.tensionGain) this.tensionGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    this.ambience = null;
  }
}
