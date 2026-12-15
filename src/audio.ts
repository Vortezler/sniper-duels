// Synthesized sound: no audio files. Positional sounds use a PannerNode; distant shots are
// delayed by distance at 343 m/s and lose their high end.
import { SOUND_SPEED } from './shared/constants';
import type { Vec3 } from './shared/types';

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  volume = 0.8;

  /** Must be called from a user gesture. */
  resume() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  /** Moves the listener with the camera. `f` is the forward vector. */
  listen(at: Vec3, f: Vec3) {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = at.x; l.positionY.value = at.y; l.positionZ.value = at.z;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(at.x, at.y, at.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  private out(at?: Vec3, ref = 6) {
    const ctx = this.ctx!;
    if (!at) return this.master as AudioNode;
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = 0.9;
    p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z;
    p.connect(this.master);
    return p as AudioNode;
  }

  private burst(dest: AudioNode, when: number, dur: number, gain: number, type: BiquadFilterType, freq: number, q = 0.7, attack = 0.002) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(gain, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(when, Math.random());
    src.stop(when + dur + 0.05);
  }

  private tone(dest: AudioNode, when: number, dur: number, gain: number, from: number, to: number, type: OscillatorType = 'sine') {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(dest);
    o.start(when);
    o.stop(when + dur + 0.05);
  }

  /** A rifle shot heard from `listener`. Own shots play at once. */
  shot(at: Vec3, listener: Vec3 | null) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!listener) {
      const now = ctx.currentTime;
      this.burst(this.master, now, 0.09, 1.0, 'highpass', 900);
      this.burst(this.master, now, 0.5, 0.9, 'lowpass', 500);
      this.tone(this.master, now, 0.35, 0.8, 120, 40, 'triangle');
      this.burst(this.master, now + 0.05, 1.4, 0.18, 'lowpass', 300); // echo tail
      return;
    }
    const d = Math.hypot(at.x - listener.x, at.y - listener.y, at.z - listener.z);
    const when = ctx.currentTime + d / SOUND_SPEED;
    const dest = this.out(at, 25);
    const cut = Math.max(350, 6000 - d * 30);
    this.burst(dest, when, 0.12, 1.2, 'lowpass', cut);
    this.burst(dest, when, 0.7, 0.8, 'lowpass', Math.min(cut, 600));
    this.tone(dest, when, 0.4, 0.5, 90, 35, 'triangle');
    this.burst(dest, when + 0.08, 1.6, 0.25, 'lowpass', 280);
  }

  /** The supersonic crack of a bullet passing close by. */
  crack(at: Vec3) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = this.out(at, 2);
    this.burst(dest, now, 0.035, 1.4, 'highpass', 2500, 0.8, 0.001);
    this.burst(dest, now + 0.005, 0.18, 0.35, 'bandpass', 1800, 2);
  }

  bolt() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const [t, f] of [[0.15, 2600], [0.35, 1900], [0.75, 2200], [0.95, 3000]] as const) {
      this.burst(this.master, now + t, 0.04, 0.35, 'bandpass', f, 4, 0.001);
    }
  }

  /**
   * The spent case: a dry scrape as the bolt pulls it out, a flick as it leaves the rifle, then
   * the brass pinging on the ground two or three times. `delay` in seconds from now.
   */
  shell(at: Vec3 | null, delay: number, soft = false) {
    const ctx = this.ctx;
    if (!ctx) return;
    const dest = at ? this.out(at, 3) : this.master;
    const t0 = ctx.currentTime + delay;
    const v = soft ? 0.45 : 1;
    this.burst(dest, t0, 0.05, 0.22 * v, 'bandpass', 3400, 3, 0.002);
    this.burst(dest, t0 + 0.03, 0.03, 0.16 * v, 'highpass', 5200, 1, 0.001);
    // Brass on the ground: inharmonic pings, each bounce quicker and quieter.
    const land = t0 + 0.32 + Math.random() * 0.06;
    const bounces = [0, 0.13, 0.22, 0.27];
    bounces.forEach((b, i) => {
      const g = (0.16 - i * 0.035) * v;
      const f = 3900 + Math.random() * 500;
      this.tone(dest, land + b, 0.09 - i * 0.012, g, f, f * 0.995);
      this.tone(dest, land + b, 0.06, g * 0.6, f * 1.73, f * 1.72);
      this.burst(dest, land + b, 0.025, g * 0.7, 'bandpass', 6000, 2, 0.001);
    });
  }

  private loops: { wind: GainNode; windFilter: BiquadFilterNode; rain: GainNode; hiss: GainNode } | null = null;

  /** Weather beds: wind (gusting), rain and blowing snow or sand. Each level 0..1. */
  ambience(wind: number, rain: number, hiss: number, time: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.loops) {
      const loop = (type: BiquadFilterType, freq: number, q: number) => {
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(f).connect(g).connect(this.master);
        src.start(0, Math.random());
        return { f, g };
      };
      const w = loop('bandpass', 380, 0.8), r = loop('highpass', 1400, 0.5), h = loop('bandpass', 2600, 0.6);
      this.loops = { wind: w.g, windFilter: w.f, rain: r.g, hiss: h.g };
    }
    const now = ctx.currentTime, l = this.loops;
    l.wind.gain.setTargetAtTime(wind * 0.32, now, 0.3);
    // The howl rises and falls with the gusts.
    l.windFilter.frequency.setTargetAtTime(260 + wind * 380 + 120 * Math.sin(time * 0.9), now, 0.4);
    l.rain.gain.setTargetAtTime(rain * 0.2, now, 0.3);
    l.hiss.gain.setTargetAtTime(hiss * 0.1, now, 0.3);
  }

  /** Thunder after a lightning flash `delay` seconds ago (sound is slower than light). */
  thunder(delay: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const when = ctx.currentTime + delay;
    this.burst(this.master, when, 0.25, 0.5, 'lowpass', 900, 0.7, 0.01);
    this.burst(this.master, when + 0.05, 3.2, 0.7, 'lowpass', 160, 0.7, 0.25);
    this.tone(this.master, when, 2.4, 0.35, 70, 32, 'sine');
  }

  reload() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const [t, f] of [[0.2, 1500], [0.9, 2400], [1.3, 2400], [1.7, 2400], [2.0, 2200], [2.3, 2900]] as const) {
      this.burst(this.master, now + t, 0.05, 0.3, 'bandpass', f, 5, 0.001);
    }
  }

  step(at: Vec3 | null, soft = false) {
    const ctx = this.ctx;
    if (!ctx) return;
    const dest = at ? this.out(at, 3) : this.master;
    this.burst(dest, ctx.currentTime, 0.09, soft ? 0.12 : 0.3, 'lowpass', 700 + Math.random() * 400);
  }

  hit(head: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(this.master, now, 0.15, 0.25, head ? 1800 : 1100, head ? 1700 : 1000, 'square');
    if (head) this.tone(this.master, now + 0.07, 0.25, 0.25, 2400, 2300, 'sine');
  }

  hurt() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.burst(this.master, ctx.currentTime, 0.25, 0.8, 'lowpass', 300);
    this.tone(this.master, ctx.currentTime, 0.3, 0.5, 80, 40);
  }

  beep(high = false) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.tone(this.master, ctx.currentTime, high ? 0.35 : 0.15, 0.2, high ? 1320 : 880, high ? 1320 : 880, 'sine');
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
