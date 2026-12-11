import { validateAndParseBundle } from './schema.js';
import { getSabqiUnits } from '../domain/sabqi-engine.js';

export function validateScheduleBundle(bundle) {
  return validateAndParseBundle(bundle, { getSabqiUnits }).errors;
}