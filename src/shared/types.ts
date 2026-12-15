export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type MapId = 'skyscrapers' | 'jungle' | 'desert' | 'harbour' | 'canyon' | 'temple' | 'railyard' | 'range';
export type MapChoice = 'skyscrapers' | 'jungle' | 'desert' | 'harbour' | 'canyon' | 'temple' | 'railyard' | 'rotate' | 'range';
export const MAP_ROTATION: MapId[] = ['skyscrapers', 'jungle', 'desert', 'harbour', 'canyon', 'temple', 'railyard'];

export type Phase = 'setup' | 'countdown' | 'live' | 'result' | 'finished';
export type HitGroup = 'head' | 'body';
export type DeathCause = 'head' | 'body' | 'fall';

export interface Settings {
  map: MapChoice;
  target: number;
  /** Computer players added to the match (on top of the people). */
  bots: number;
  /** Random weather events during rounds (off when left out). */
  weather?: boolean;
  /** Weather events may happen at the same time. */
  overlap?: boolean;
}

/** One tick of player input. `zoom` is the requested scope level (0 off, 1 = 4x, 2 = 8x). */
export interface Command {
  seq: number;
  moveX: number;
  moveZ: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  crouch: boolean;
  zoom: number;
  fire?: FireRequest;
  reload?: boolean;
  /** Slide key tapped this tick. */
  slide?: boolean;
}

export interface FireRequest {
  id: number;
  yaw: number;
  pitch: number;
}

/** The state of one player that every client sees. */
export interface PlayerView {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  ground: boolean;
  zoom: number;
  hp: number;
  alive: boolean;
  ammo: number;
  /** Seconds left on the reload / bolt, 0 when ready. */
  reloadLeft: number;
  boltLeft: number;
  lastShot: number;
  /** Seconds left in the current slide (0: not sliding) and until the next slide is allowed. */
  slide: number;
  slideCool: number;
}

export interface RoundView {
  phase: Phase;
  number: number;
  /** Seconds left in the current phase (live: until the draw). */
  left: number;
  map: MapId;
  score: number[];
  target: number;
  choice: MapChoice;
  /** Length of the live phase this round, in seconds. */
  limit: number;
  winner: number;
  /** Short text for the result banner. */
  result: string;
}

export type GameEvent =
  | { id: number; kind: 'shot'; by: number; shot: number; o: Vec3; v: Vec3; t: number }
  | { id: number; kind: 'hit'; by: number; victim: number; head: boolean; pos: Vec3; hp: number }
  | { id: number; kind: 'death'; by: number; victim: number; cause: DeathCause; path: Vec3[]; round: number; text: string }
  | { id: number; kind: 'impact'; pos: Vec3; normal: Vec3; mat: string };

/** Distributes Omit over the event union. */
export type NewEvent = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, 'id'> : never) : never;
