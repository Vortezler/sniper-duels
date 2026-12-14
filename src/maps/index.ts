import type { MapId } from '../shared/types';
import type { MapDef } from './types';
import { range } from './range';
import { skyscrapers } from './skyscrapers';
import { jungle } from './jungle';
import { desert } from './desert';

const registry: Partial<Record<MapId, () => MapDef>> = {
  range: () => range,
  skyscrapers: () => skyscrapers,
  jungle: () => jungle,
  desert: () => desert,
};

export function registerMap(id: MapId, make: () => MapDef) {
  registry[id] = make;
}

const cache = new Map<MapId, MapDef>();
export function getMap(id: MapId): MapDef {
  let map = cache.get(id);
  if (!map) {
    const make = registry[id] ?? registry.range!;
    map = make();
    cache.set(id, map);
  }
  return map;
}

export const MAP_NAMES: Record<MapId, string> = {
  skyscrapers: 'Skyscrapers',
  jungle: 'Jungle',
  desert: 'Desert Town',
  range: 'Test Range',
};
