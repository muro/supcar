import type { ActiveWeather, WeatherSetting } from './types.js';
import type { TrackDefinition } from './tracks.js';

// Multipliers relative to dry asphalt. Drag is extra rolling resistance per
// second, independent of the brakes. Ice slides freely, loose snow ploughs.
export const SURFACES = {
  asphalt: { label: 'Asphalt', grip: 1, brake: 1, steer: 1, drive: 1, drag: 0 },
  concrete: { label: 'Concrete', grip: 0.98, brake: 0.97, steer: 1, drive: 1, drag: 0 },
  gravel: { label: 'Gravel', grip: 0.72, brake: 0.79, steer: 0.91, drive: 0.91, drag: 0.12 },
  cobbles: { label: 'Cobbles', grip: 0.83, brake: 0.84, steer: 0.94, drive: 0.96, drag: 0.05 },
  timber: { label: 'Timber', grip: 0.82, brake: 0.88, steer: 0.94, drive: 0.96, drag: 0.04 },
  steel: { label: 'Steel', grip: 0.74, brake: 0.79, steer: 0.92, drive: 0.94, drag: 0 },
  ford: { label: 'Shallow ford', grip: 0.54, brake: 0.64, steer: 0.78, drive: 0.76, drag: 1.42 },
  snow: { label: 'Packed snow', grip: 0.61, brake: 0.66, steer: 0.86, drive: 0.85, drag: 0.09 },
  powder: { label: 'Deep snow', grip: 0.47, brake: 0.56, steer: 0.64, drive: 0.61, drag: 1.48 },
  ice: { label: 'Ice', grip: 0.27, brake: 0.32, steer: 0.58, drive: 0.58, drag: 0 },
} as const;
export type Material = keyof typeof SURFACES;

export function isWeather(value: unknown): value is WeatherSetting {
  return value === 'dynamic' || value === 'clear' || value === 'rain' || value === 'snow' || value === 'night';
}

export function initialWeather(track: TrackDefinition, setting: WeatherSetting): ActiveWeather {
  return setting === 'dynamic' ? track.conditions[0] : setting;
}

export function snowCover(material: Material, snowing: boolean, shoulder: boolean): Material {
  if (!snowing) return material;
  if (shoulder) return 'powder';
  if (material === 'asphalt' || material === 'concrete' || material === 'gravel' || material === 'cobbles') return 'snow';
  return material;
}
