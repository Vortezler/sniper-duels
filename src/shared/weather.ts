// Weather events. The host rolls them during live rounds and every client sees the same
// state from the snapshots. Wind pushes bullets sideways (in the simulation, so it decides
// hits); fog, rain, snow and dust only cut how far anyone (bots included) can see.
// The kind order is part of the wire format, so only append.
import type { MapId } from './types';

export type WeatherKind = 'wind' | 'fog' | 'rain' | 'blizzard' | 'sandstorm';
export const WEATHER_KINDS: WeatherKind[] = ['wind', 'fog', 'rain', 'blizzard', 'sandstorm'];

export interface WeatherInfo {
  name: string;
  /** Shown when it starts. */
  arrives: string;
  /** Wind speed range (m/s) at full strength; 0 for none. */
  wind: readonly [number, number];
  /** How far you can see (m) at full strength; Infinity for no change. */
  visibility: number;
  /** Fog colour at full strength. */
  fog: number;
  /** Light left at full strength (1: unchanged). */
  light: number;
}

export const WEATHER: Record<WeatherKind, WeatherInfo> = {
  wind: { name: 'Heavy wind', arrives: 'The wind picks up. Aim into it.', wind: [9, 15], visibility: Infinity, fog: 0xc9c2b0, light: 1 },
  fog: { name: 'Fog', arrives: 'Fog rolls in.', wind: [0, 0], visibility: 55, fog: 0xbfc4c6, light: 0.8 },
  rain: { name: 'Rainstorm', arrives: 'A rainstorm breaks.', wind: [3, 6], visibility: 105, fog: 0x6f7a84, light: 0.55 },
  blizzard: { name: 'Blizzard', arrives: 'A blizzard sweeps in.', wind: [7, 11], visibility: 48, fog: 0xe4eaf0, light: 0.85 },
  sandstorm: { name: 'Sandstorm', arrives: 'A sandstorm blows through.', wind: [8, 12], visibility: 62, fog: 0xc79a62, light: 0.7 },
};

/** Which events each map can have (no blizzards in the desert, no sandstorms on the docks). */
export const MAP_WEATHER: Record<MapId, WeatherKind[]> = {
  skyscrapers: ['wind', 'fog', 'rain', 'blizzard'],
  jungle: ['wind', 'fog', 'rain'],
  desert: ['wind', 'sandstorm', 'fog'],
  harbour: ['wind', 'fog', 'blizzard'],
  canyon: ['wind', 'sandstorm', 'rain'],
  temple: ['wind', 'fog', 'rain'],
  railyard: ['wind', 'fog', 'rain', 'sandstorm'],
  range: ['wind', 'fog', 'rain', 'blizzard', 'sandstorm'],
};

export const WEATHER_TIMING = {
  /** Chance a round gets any weather at all. */
  chance: 0.75,
  /** Seconds into the live round before the first event can start. */
  firstAt: [8, 35] as const,
  /** Seconds between one event ending and the next starting (or between starts, when they overlap). */
  gap: [12, 30] as const,
  /** How long an event lasts, including fading in and out. */
  length: [30, 55] as const,
  fade: 5,
  /** Most events at once when overlapping is allowed. */
  maxAtOnce: 2,
  /**
   * Bullet push per m/s of wind (m/s²). At 12 m/s a bullet drifts about 0.85 m at 150 m:
   * roughly a body-width, so hits need you to aim into the wind.
   */
  drift: 4,
} as const;

/** One event as everyone sees it. */
export interface WeatherEvent {
  kind: WeatherKind;
  /** 0..1, fading in and out. */
  strength: number;
}

export interface WeatherView {
  events: WeatherEvent[];
  /** Wind (m/s) on the ground, blowing toward +x / +z. */
  wind: { x: number; z: number };
}

export const calmWeather = (): WeatherView => ({ events: [], wind: { x: 0, z: 0 } });

/** How far you can see through the weather (Infinity when it is clear). */
export function visibility(w: WeatherView) {
  let v = Infinity;
  for (const e of w.events) {
    const full = WEATHER[e.kind].visibility;
    if (!Number.isFinite(full) || e.strength <= 0) continue;
    // Fades from about 600 m toward the event's full visibility.
    const here = 1 / (e.strength / full + (1 - e.strength) / 600);
    v = Math.min(v, here);
  }
  return v;
}

/** Bullet acceleration from the wind (m/s², horizontal). */
export const windPush = (w: WeatherView) => ({ x: w.wind.x * WEATHER_TIMING.drift, y: 0, z: w.wind.z * WEATHER_TIMING.drift });
