// Rolls weather events for each live round on the host. Seeded per match and round, so a test
// (or a replayed match) sees the same weather; the guests just copy the host's state.
import { DT } from '../shared/constants';
import type { MapId } from '../shared/types';
import { calmWeather, MAP_WEATHER, WEATHER, WEATHER_TIMING as T, type WeatherKind, type WeatherView } from '../shared/weather';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Active {
  kind: WeatherKind;
  start: number;
  end: number;
  /** Direction the wind blows toward (radians, 0 = +x), its speed, and gust phases. */
  dir: number;
  speed: number;
  phase: number;
}

export interface WeatherOptions {
  enabled: boolean;
  /** Events may overlap (wind with fog, say). */
  overlap: boolean;
}

export class WeatherSim {
  view: WeatherView = calmWeather();
  private active: Active[] = [];
  private nextAt = Infinity;
  private random = rng(1);
  private kinds: WeatherKind[] = [];
  private time = 0;

  constructor(private opts: WeatherOptions) {}

  /** A new round: clear skies, and a plan for when the first event comes (if any). */
  reset(seed: number, round: number, map: MapId) {
    this.random = rng(seed ^ Math.imul(round + 1, 0x9e3779b1));
    this.active = [];
    this.view = calmWeather();
    this.time = 0;
    this.kinds = MAP_WEATHER[map] ?? MAP_WEATHER.range;
    this.nextAt = this.opts.enabled && this.random() < T.chance ? this.between(T.firstAt) : Infinity;
  }

  private between([a, b]: readonly [number, number]) {
    return a + this.random() * (b - a);
  }

  /** Starts an event now (tests and the dev tools use it directly). `dir`: where the wind blows (radians, 0 = +x). */
  start(kind: WeatherKind, length = this.between(T.length), dir = this.random() * Math.PI * 2) {
    const info = WEATHER[kind];
    this.active.push({
      kind, start: this.time, end: this.time + length,
      dir, speed: this.between(info.wind), phase: this.random() * 100,
    });
  }

  /** One tick of a live round. */
  step() {
    this.time += DT;
    const t = this.time;
    this.active = this.active.filter(a => t < a.end);
    if (t >= this.nextAt) {
      const busy = new Set(this.active.map(a => a.kind));
      const room = this.opts.overlap ? this.active.length < T.maxAtOnce : this.active.length === 0;
      const choices = this.kinds.filter(k => !busy.has(k));
      if (room && choices.length) {
        this.start(choices[Math.floor(this.random() * choices.length)]);
        const latest = Math.max(...this.active.map(a => a.end));
        // Overlapping: the next can start while this one runs. Otherwise after it ends.
        this.nextAt = (this.opts.overlap ? t + T.fade * 2 : latest) + this.between(T.gap);
      } else {
        this.nextAt = t + 2;
      }
    }
    let wx = 0, wz = 0;
    this.view = {
      events: this.active.map(a => {
        const strength = Math.max(0, Math.min(1, (t - a.start) / T.fade, (a.end - t) / T.fade));
        if (a.speed > 0) {
          // Gusts: the speed swells and drops, the direction wanders a little.
          const gust = 0.78 + 0.22 * Math.sin(t * 0.55 + a.phase) + 0.1 * Math.sin(t * 1.9 + a.phase * 2.1);
          const dir = a.dir + 0.18 * Math.sin(t * 0.21 + a.phase * 0.7);
          wx += Math.cos(dir) * a.speed * gust * strength;
          wz += Math.sin(dir) * a.speed * gust * strength;
        }
        return { kind: a.kind, strength };
      }),
      wind: { x: wx, z: wz },
    };
  }
}
