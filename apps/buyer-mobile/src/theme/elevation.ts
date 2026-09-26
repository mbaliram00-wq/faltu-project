/**
 * Elevation presets — one shadow recipe per layer so cards, sticky bars and
 * sheets read as a consistent depth system instead of ad-hoc shadowOpacity.
 */

type Level = 'card' | 'raised' | 'sticky';

export function elevation(shadowColor: string, level: Level) {
  const base = { shadowColor, shadowOffset: { width: 0, height: 1 } };
  switch (level) {
    case 'card':
      return { ...base, shadowOpacity: 0.06, shadowRadius: 4, elevation: 1 };
    case 'raised':
      return { ...base, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.1, shadowRadius: 10, elevation: 3 };
    case 'sticky':
      return { ...base, shadowOffset: { width: 0, height: -3 }, shadowOpacity: 0.14, shadowRadius: 12, elevation: 8 };
  }
}
