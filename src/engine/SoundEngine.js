/**
 * Pure Web Audio API procedural tactical sound synthesizer.
 * Zero external audio assets; starts muted by default and unlocks cleanly on user toggle.
 */
export class SoundEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.lastLaunchTime = 0;
    this.lastImpactTime = 0;
  }

  _ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return true;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.28;
    this.masterGain.connect(this.ctx.destination);

    // Pre-generate 1.5s filtered noise buffer for rocket ignition & blast transients
    const sampleRate = this.ctx.sampleRate;
    const len = Math.floor(sampleRate * 1.5);
    this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink-ish tilt for cinema-grade warmth
      data[i] = (lastOut + 0.08 * white) / 1.08;
      lastOut = data[i];
      data[i] *= 2.4;
    }
    return true;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this._ensureContext();
      this.playClick();
    }
    return this.enabled;
  }

  playClick() {
    if (!this.enabled || !this._ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.045);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playLaunch(severity = 3) {
    if (!this.enabled || !this._ensureContext()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLaunchTime < 0.14) return;
    this.lastLaunchTime = now;

    // Subtle filtered whoosh + rising telemetry ping
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.2;
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.exponentialRampToValueAtTime(1150, now + 0.38);

    const gain = this.ctx.createGain();
    const vol = 0.09 + severity * 0.015;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.5);
  }

  playImpact(severity = 3) {
    if (!this.enabled || !this._ensureContext()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpactTime < 0.12) return;
    this.lastImpactTime = now;

    // Deep sub-bass kinetic thump
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98 + severity * 6, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.42);

    const peak = 0.22 + severity * 0.045;
    oscGain.gain.setValueAtTime(peak, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.52);

    // Damped low-pass blast tail
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(780, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + 0.55);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.14 + severity * 0.025, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.65);
  }
}
