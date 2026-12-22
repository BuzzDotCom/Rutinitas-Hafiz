import { createDefaultState, normalizeState, isCanonicalSchemaObject } from './schema.js';
import { syncManzilAndCursorState } from '../domain/rollover.js';

export function getDefaultState() {
  return createDefaultState();
}

export function sanitizeLoadedState(rawState) {
  return syncManzilAndCursorState(normalizeState(rawState));
}

export function hydrateCanonicalState(parsed) {
  if (!isCanonicalSchemaObject(parsed)) return createDefaultState();
  const defaults = createDefaultState();
  const hasSeedKeys = Boolean(parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0);
  const merged = {
    ...defaults,
    ...parsed,
    languageSelected: parsed.languageSelected !== undefined
      ? Boolean(parsed.languageSelected)
      : (hasSeedKeys ? true : defaults.languageSelected),
    targetRange: parsed.targetRange ? { ...parsed.targetRange, ...parsed.targetRange } : defaults.targetRange,
    memorizedUnits: Array.isArray(parsed.memorizedUnits) ? parsed.memorizedUnits : defaults.memorizedUnits,
    manualPrayerTimes: { ...defaults.manualPrayerTimes, ...(parsed.manualPrayerTimes || {}) },
    gpsLocation: { ...defaults.gpsLocation, ...(parsed.gpsLocation || {}) }
  };
  return sanitizeLoadedState(merged);
}
