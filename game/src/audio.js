// All sound is synthesised here, live, from oscillators and noise. No files, no
// borrowed samples: wind, chipped stone, creaking rock and shard-song.
export class AudioKit {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.55;
    this.muted = false;
    this.wind = null;
    this.tension = null;
    this.tensionLevel = -1;
    this.lastWarn = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.noiseBuffer = this.makeNoise(2);
    this.startWind();
    this.startTension();
    return this.ctx;
  }

  makeNoise(seconds) {
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  startWind() {
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0.16;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.07;
    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    const filterLfo = ctx.createOscillator();
    filterLfo.frequency.value = 0.05;
    const filterDepth = ctx.createGain();
    filterDepth.gain.value = 150;
    filterLfo.connect(filterDepth);
    filterDepth.connect(filter.frequency);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
    lfo.start();
    filterLfo.start();
    this.wind = { gain, filter };
  }

  // A low two-note drone that sits silent under a calm bridge and swells when
  // rock above or beside you is about to go. One voice, no per-block sound.
  startTension() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 3.5;
    for (const freq of [55, 82.5, 110.3]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.connect(filter);
      osc.start();
    }
    filter.connect(gain);
    gain.connect(this.master);
    this.tension = { gain, filter };
  }

  // level 0..1, with a little hysteresis so a single block being placed does
  // not make the drone flicker.
  setTension(level) {
    if (!this.tension || !this.ctx) return;
    const target = Math.max(0, Math.min(1, level));
    if (Math.abs(target - this.tensionLevel) < 0.06) return;
    this.tensionLevel = target;
    const now = this.ctx.currentTime;
    this.tension.gain.gain.cancelScheduledValues(now);
    this.tension.gain.gain.setTargetAtTime(target * 0.05, now, 0.18);
    this.tension.filter.frequency.setTargetAtTime(240 + target * 620, now, 0.2);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : this.volume;
  }

  tone(freq, duration, type = 'sine', volume = 0.2, glide = 0, delay = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (glide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq * glide), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  noise(duration, filterType, freq, volume = 0.2, delay = 0, q = 1) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.35), now + duration);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(now);
    source.stop(now + duration + 0.05);
  }

  breakBlock(pitch = 1) {
    this.noise(0.17, 'bandpass', 900 * pitch, 0.3, 0, 1.1);
    this.tone(150 * pitch, 0.09, 'triangle', 0.11, 0.7);
  }

  place() {
    this.tone(330, 0.07, 'triangle', 0.1, 1.35);
    this.noise(0.06, 'highpass', 1800, 0.06);
  }

  jump() {
    this.tone(220, 0.12, 'sine', 0.07, 1.5);
  }

  land() {
    this.noise(0.1, 'lowpass', 500, 0.14);
  }

  warn() {
    this.tone(96, 0.16, 'sawtooth', 0.09, 0.78);
    this.noise(0.2, 'lowpass', 340, 0.12, 0, 2);
  }

  crack() {
    const now = this.ctx ? this.ctx.currentTime : 0;
    if (now - this.lastWarn < 0.12) return;
    this.lastWarn = now;
    this.tone(72, 0.14, 'square', 0.05, 0.72);
  }

  crumble() {
    this.noise(0.6, 'lowpass', 380, 0.26, 0, 0.9);
    this.tone(58, 0.5, 'sine', 0.12, 0.6);
  }

  collect() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.tone(freq, 0.9, 'sine', 0.16, 1, i * 0.085);
      this.tone(freq * 2, 0.5, 'triangle', 0.05, 1, i * 0.085);
    });
    this.noise(0.5, 'highpass', 2600, 0.08);
  }

  won() {
    const chord = [392, 493.88, 587.33, 783.99];
    chord.forEach((freq, i) => this.tone(freq, 2.2, 'sine', 0.13, 1, i * 0.14));
    this.tone(1046.5, 2.4, 'triangle', 0.06, 1, 0.5);
  }

  lose() {
    this.tone(330, 1.5, 'sine', 0.16, 0.32);
    this.tone(196, 2.0, 'triangle', 0.1, 0.3, 0.12);
    this.noise(1.4, 'lowpass', 700, 0.1);
  }

  start() {
    this.tone(196, 0.7, 'sine', 0.1, 1.5);
    this.tone(293.66, 0.9, 'sine', 0.07, 1.5, 0.1);
  }
}
