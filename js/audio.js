// Synthesized sound effects using the Web Audio API (no audio files).
export class Sfx {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.6;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 1.0;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.02);
  }
  noise(dur, gain, freq, type = 'lowpass', q = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t); src.stop(t + dur + 0.02);
  }
  tone(freq, dur, gain, type = 'sine', slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  shot(kind, vol = 1) {
    if (!this.ctx) return;
    if (kind === 'shotgun') {
      this.noise(0.38, 0.9 * vol, 900);
      this.tone(90, 0.3, 0.7 * vol, 'sine', 40);
    } else if (kind === 'pistol') {
      this.noise(0.16, 0.6 * vol, 2200);
      this.tone(180, 0.12, 0.4 * vol, 'triangle', 60);
    } else {
      this.noise(0.18, 0.65 * vol, 1600);
      this.tone(140, 0.12, 0.45 * vol, 'square', 55);
    }
  }
  enemyShot(dist) {
    const vol = Math.max(0.05, 1 - dist / 120) * 0.45;
    this.noise(0.14, vol, 1200);
    this.tone(160, 0.1, vol * 0.6, 'sawtooth', 70);
  }
  reload() { this.tone(900, 0.05, 0.25, 'square'); this.tone(600, 0.06, 0.25, 'square', null, 0.18); this.tone(1200, 0.05, 0.2, 'square', null, 0.55); }
  hit(head) { this.tone(head ? 2200 : 1600, 0.06, 0.3, 'square'); }
  hurt() { this.tone(220, 0.18, 0.35, 'sawtooth', 110); }
  pickup() { this.tone(660, 0.1, 0.3, 'sine'); this.tone(990, 0.14, 0.3, 'sine', null, 0.09); }
  horn() { this.tone(392, 0.45, 0.3, 'sawtooth'); this.tone(494, 0.45, 0.25, 'sawtooth'); }
  step(run) { this.noise(0.07, run ? 0.16 : 0.1, 500); }
  door() { this.noise(0.12, 0.3, 700); this.tone(120, 0.1, 0.2, 'sine', 70); }
  crash(v) { this.noise(0.25, Math.min(0.8, 0.2 + v * 0.03), 400); }
  startEngine() {
    if (!this.ctx || this.engine) return;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    const o2 = this.ctx.createOscillator();
    o2.type = 'square';
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 420;
    const g = this.ctx.createGain();
    g.gain.value = 0.0;
    o.connect(f); o2.connect(f); f.connect(g).connect(this.master);
    o.start(); o2.start();
    this.engine = { o, o2, g, f };
  }
  updateEngine(on, speed, throttle) {
    if (!this.engine) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + Math.abs(speed) * 3.2 + (throttle ? 18 : 0);
    this.engine.o.frequency.setTargetAtTime(rpm, t, 0.05);
    this.engine.o2.frequency.setTargetAtTime(rpm * 0.5, t, 0.05);
    this.engine.g.gain.setTargetAtTime(on ? 0.07 : 0.0, t, 0.08);
  }
  stopEngine() { if (this.engine) this.engine.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); }
}

// Siren (two-tone wail)
Sfx.prototype.siren = function (on) {
  if (!this.ctx) return;
  if (!this.sirenNodes) {
    if (!on) return;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    const g = this.ctx.createGain();
    g.gain.value = 0;
    o.connect(g).connect(this.master);
    o.start();
    this.sirenNodes = { o, g };
  }
  const t = this.ctx.currentTime;
  const { o, g } = this.sirenNodes;
  if (on) {
    const ph = (t % 1.6) / 1.6;
    o.frequency.setTargetAtTime(650 + 350 * Math.sin(ph * Math.PI * 2), t, 0.05);
  }
  g.gain.setTargetAtTime(on ? 0.06 : 0, t, 0.1);
};
