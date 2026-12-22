import { getLocalDateString, toMinutes, minutesToHHMM } from '../lib/time.js';
import {
  hasFiniteNumber,
  isPlainObject,
  createDefaultFromSchema,
  normalizeFromSchema,
  validateFromSchema
} from '../lib/schema-core.js';
import {
  SCHEMA_VERSION,
  MAX_UNDO_STACK,
  PRIMARY_HIFZ_WINDOW_KEY,
  PRIMARY_HIFZ_WINDOW_SECS,
  ROUTINE_PROFILE_IDS,
  DEFAULT_MANUAL_PRAYER_TIMES,
  PRAYER_METHODS,
  DEFAULT_EVAL_START_TIME,
  DEFAULT_SLEEP_START_TIME,
  MIN_EVAL_START_MINS,
  MAX_EVAL_START_MINS,
  MIN_SLEEP_START_MINS,
  MAX_SLEEP_START_MINS,
  MIN_EVAL_SLEEP_GAP_MINS,
  DEFAULT_MANZIL_MINS,
  DEFAULT_SABQI_MINS,
  DEFAULT_SABAQ_MINS,
  DEFAULT_HIFZ_WINDOW_MINS,
  DEFAULT_READING_DURATION_MINS
} from './constants.js';
import { getCumulativeAyahIndex } from '../data/mushaf.js';
import {
  LINE_UNIT_MODES,
  getMaxGlobalLine,
  parsePriorJuzList,
  getUnitCoveredLineRanges,
  getUnitCoveredAyahRanges,
  getUnitSortKey,
  normalizeMemorizedUnit,
  normalizeMemorizedUnits
} from '../domain/interval-math.js';
import {
  ANCHOR_SCHEMA,
  SCHEDULE_BLOCK_SCHEMA,
  CUSTOM_ROUTINE_SCHEMA,
  ROUTINE_PROFILE_ENTRY_SCHEMA,
  ROUTINE_PROFILES_SCHEMA,
  cloneDefaultCustomRoutines
} from '../domain/routine-model.js';
import {
  SABAQ_MODES,
  TARGET_RANGE_SCHEMA,
  TARGET_CONFIG_SCHEMA
} from '../domain/sabaq-engine.js';
import {
  IBADAH_PRAYER_KEYS,
  IBADAH_QUALITY_CODES,
  IBADAH_BOOLEAN_SUNNAH_IDS,
  IBADAH_RAWATIB_MAX,
  IBADAH_PRESET_IDS,
  IBADAH_MAX_LOG_DAYS,
  isValidDateStr,
  normalizeIbadahPresets,
  normalizeIbadahLogs,
  pruneIbadahLogs
} from '../domain/ibadah.js';

export {
  createDefaultFromSchema,
  normalizeFromSchema,
  validateFromSchema,
  ANCHOR_SCHEMA,
  SCHEDULE_BLOCK_SCHEMA,
  CUSTOM_ROUTINE_SCHEMA,
  ROUTINE_PROFILE_ENTRY_SCHEMA,
  ROUTINE_PROFILES_SCHEMA,
  TARGET_RANGE_SCHEMA,
  TARGET_CONFIG_SCHEMA
};

const SCHEMA_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SCHEMA_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isCanonicalSchemaObject(obj) {
  if (!isPlainObject(obj)) return false;
  if (obj.schemaVersion !== undefined && obj.schemaVersion !== null && Number(obj.schemaVersion) !== SCHEMA_VERSION) {
    return false;
  }
  return true;
}

// [ADVANCED-SETTINGS] Clamping waktu HH:MM ke rentang aman agar tidak membalik urutan evaluasi/tidur.
function normalizeClockClamped(raw, fallbackTime, minMins, maxMins) {
  if (typeof raw !== 'string') return fallbackTime;
  const trimmed = raw.trim();
  if (!SCHEMA_HHMM_RE.test(trimmed)) return fallbackTime;
  const mins = Math.max(minMins, Math.min(maxMins, toMinutes(trimmed)));
  return minutesToHHMM(mins);
}

export const MEMORIZED_UNIT_SCHEMA = {
  type: 'union',
  discriminator: 'kind',
  nullOnInvalid: true,
  variants: {
    line: {
      type: 'object',
      unknownKeys: 'reject',
      required: ['kind', 'startLineIdx', 'endLineIdx', 'status', 'sabqiPasses'],
      fields: {
        kind: { type: 'literal', value: 'line', default: 'line' },
        startLineIdx: { type: 'int', min: 0, max: () => getMaxGlobalLine() },
        endLineIdx: {
          type: 'int',
          min: (obj) => (hasFiniteNumber(obj.startLineIdx) ? Number(obj.startLineIdx) : 0),
          max: () => getMaxGlobalLine()
        },
        status: { type: 'enum', values: ['sabqi', 'manzil'], default: 'sabqi' },
        sabqiPasses: {
          type: 'int',
          min: (obj) => (obj.status === 'manzil' ? 7 : 0),
          max: (obj) => (obj.status === 'manzil' ? 7 : 6)
        },
        unitMode: { type: 'enum', values: LINE_UNIT_MODES }
      },
      validate: (val, path, errors, ctx) => {
        const isEn = Boolean(ctx && ctx.lang === 'en');
        if (!normalizeMemorizedUnit(val)) {
          errors.push(isEn
            ? `${path}: invalid canonical line unit.`
            : `${path}: unit baris kanonik tidak valid.`);
        }
      }
    },
    ayah: {
      type: 'object',
      unknownKeys: 'reject',
      required: ['kind', 'startCum', 'endCum', 'status', 'sabqiPasses'],
      fields: {
        kind: { type: 'literal', value: 'ayah', default: 'ayah' },
        startCum: { type: 'int', min: 0, max: 6235 },
        endCum: {
          type: 'int',
          min: (obj) => (hasFiniteNumber(obj.startCum) ? Number(obj.startCum) : 0),
          max: 6235
        },
        status: { type: 'enum', values: ['sabqi', 'manzil'], default: 'sabqi' },
        sabqiPasses: {
          type: 'int',
          min: (obj) => (obj.status === 'manzil' ? 7 : 0),
          max: (obj) => (obj.status === 'manzil' ? 7 : 6)
        }
      }
    }
  },
  customNormalize: (raw) => normalizeMemorizedUnit(raw)
};

export const READING_CURSOR_SCHEMA = {
  type: 'nullable',
  default: null,
  inner: {
    type: 'union',
    discriminator: 'kind',
    nullOnInvalid: true,
    variants: {
      line: {
        type: 'object',
        unknownKeys: 'reject',
        required: ['kind', 'pos'],
        fields: {
          kind: { type: 'literal', value: 'line', default: 'line' },
          pos: { type: 'int', min: 0, max: () => getMaxGlobalLine() },
          completed: { type: 'boolean', default: false }
        }
      },
      ayah: {
        type: 'object',
        unknownKeys: 'reject',
        required: ['kind', 'pos'],
        fields: {
          kind: { type: 'literal', value: 'ayah', default: 'ayah' },
          pos: { type: 'int', min: 0, max: 6235 },
          completed: { type: 'boolean', default: false }
        }
      }
    },
    customNormalize: (raw) => {
      if (!isPlainObject(raw) || (raw.kind !== 'line' && raw.kind !== 'ayah') || !hasFiniteNumber(raw.pos)) {
        return null;
      }
      const maxPos = raw.kind === 'ayah' ? 6235 : getMaxGlobalLine();
      return {
        kind: raw.kind,
        pos: Math.max(0, Math.min(maxPos, Math.round(Number(raw.pos)))),
        completed: Boolean(raw.completed)
      };
    }
  }
};

export const MANZIL_CURSOR_SCHEMA = {
  type: 'nullable',
  default: null,
  inner: {
    type: 'union',
    discriminator: 'kind',
    nullOnInvalid: true,
    variants: {
      page: {
        type: 'object',
        unknownKeys: 'reject',
        required: ['kind', 'value'],
        fields: {
          kind: { type: 'literal', value: 'page', default: 'page' },
          value: { type: 'int', min: 1, max: 604 }
        }
      },
      juz: {
        type: 'object',
        unknownKeys: 'reject',
        required: ['kind', 'value'],
        fields: {
          kind: { type: 'literal', value: 'juz', default: 'juz' },
          value: { type: 'int', min: 1, max: 31 }
        }
      }
    },
    customNormalize: (raw) => {
      if (!isPlainObject(raw) || (raw.kind !== 'page' && raw.kind !== 'juz') || !hasFiniteNumber(raw.value)) {
        return null;
      }
      const v = Math.round(Number(raw.value));
      const maxV = raw.kind === 'juz' ? 31 : 604;
      return (v >= 1 && v <= maxV) ? { kind: raw.kind, value: v } : null;
    }
  }
};

export const MANUAL_PRAYER_TIMES_SCHEMA = {
  type: 'object',
  nonEmpty: true,
  unknownKeys: 'reject',
  fields: {
    subuh: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', patternMsgEn: 'time must use HH:MM format.', default: DEFAULT_MANUAL_PRAYER_TIMES.subuh },
    dzuhur: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', patternMsgEn: 'time must use HH:MM format.', default: DEFAULT_MANUAL_PRAYER_TIMES.dzuhur },
    ashar: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', patternMsgEn: 'time must use HH:MM format.', default: DEFAULT_MANUAL_PRAYER_TIMES.ashar },
    maghrib: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', patternMsgEn: 'time must use HH:MM format.', default: DEFAULT_MANUAL_PRAYER_TIMES.maghrib },
    isya: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', patternMsgEn: 'time must use HH:MM format.', default: DEFAULT_MANUAL_PRAYER_TIMES.isya }
  }
};

export const GPS_LOCATION_SCHEMA = {
  type: 'object',
  nonEmpty: true,
  unknownKeys: 'reject',
  required: ['lat', 'lon'],
  fields: {
    lat: { type: 'float', min: -90, max: 90, default: -6.9175 },
    lon: { type: 'float', min: -180, max: 180, default: 107.6191 },
    label: { type: 'string', default: 'Default Bandung' },
    tzOffsetHours: {
      type: 'float',
      min: -12,
      max: 14,
      default: (obj) => Math.round((hasFiniteNumber(obj.lon) ? Number(obj.lon) : 107.6191) / 15)
    },
    hasFix: { type: 'boolean', default: false }
  },
  customNormalize: (raw) => {
    const src = isPlainObject(raw) ? raw : {};
    const lat = Number(src.lat);
    const lon = Number(src.lon);
    const safeLat = (hasFiniteNumber(src.lat) && Math.abs(lat) <= 90) ? lat : -6.9175;
    const safeLon = (hasFiniteNumber(src.lon) && Math.abs(lon) <= 180) ? lon : 107.6191;
    const rawTz = src.tzOffsetHours;
    const tzOffsetHours = (typeof rawTz === 'number' && Number.isFinite(rawTz) && Math.abs(rawTz) <= 14)
      ? rawTz
      : Math.round(safeLon / 15);
    return {
      lat: safeLat,
      lon: safeLon,
      label: typeof src.label === 'string' ? src.label : 'Default Bandung',
      tzOffsetHours,
      hasFix: Boolean(src.hasFix)
    };
  }
};

export const TIMER_RECORD_SCHEMA = {
  type: 'object',
  fields: {
    startedAtMs: { type: 'float', min: 0 },
    durSecs: { type: 'float', min: 1 },
    startRemainingSecs: { type: 'nullable', default: null, inner: { type: 'int', min: 0, max: 28800 } },
    alarmFired: { type: 'boolean', default: false }
  }
};

export const UNDO_ITEM_SCHEMA = {
  type: 'object',
  fields: {
    type: { type: 'string', nonEmpty: true }
  }
};

const ibadahPresetFields = {};
IBADAH_PRESET_IDS.forEach((id) => {
  ibadahPresetFields[id] = { type: 'boolean', strictBooleanFallback: true, default: false };
});

export const IBADAH_PRESETS_SCHEMA = {
  type: 'object',
  nonEmpty: true,
  unknownKeys: 'reject',
  fields: ibadahPresetFields,
  customNormalize: (raw) => normalizeIbadahPresets(raw)
};

const ibadahPrayerQualFields = {};
IBADAH_PRAYER_KEYS.forEach((pk) => {
  ibadahPrayerQualFields[pk] = { type: 'enum', values: IBADAH_QUALITY_CODES };
});

export const IBADAH_LOG_ENTRY_SCHEMA = {
  type: 'object',
  nonEmpty: true,
  unknownKeys: 'reject',
  fields: {
    p: {
      type: 'object',
      nonEmpty: true,
      unknownKeys: 'reject',
      fields: ibadahPrayerQualFields
    },
    n: {
      type: 'array',
      minLength: 1,
      unique: true,
      itemSchema: { type: 'enum', values: IBADAH_BOOLEAN_SUNNAH_IDS }
    },
    r: {
      type: 'int',
      min: 1,
      max: IBADAH_RAWATIB_MAX
    }
  }
};

export const IBADAH_LOGS_SCHEMA = {
  type: 'record',
  valueSchema: IBADAH_LOG_ENTRY_SCHEMA,
  default: () => ({}),
  customNormalize: (raw, ctx) => {
    const refDate = (ctx && ctx.parent && typeof ctx.parent.completedDate === 'string' && SCHEMA_DATE_RE.test(ctx.parent.completedDate))
      ? ctx.parent.completedDate
      : getLocalDateString();
    return pruneIbadahLogs(normalizeIbadahLogs(raw), refDate, IBADAH_MAX_LOG_DAYS);
  },
  validate: (val, path, errors, ctx) => {
    const isEn = Boolean(ctx && ctx.lang === 'en');
    Object.keys(val).forEach((dateKey) => {
      if (!SCHEMA_DATE_RE.test(dateKey) || !isValidDateStr(dateKey)) {
        errors.push(isEn
          ? `${path}.${dateKey}: invalid YYYY-MM-DD date key.`
          : `${path}.${dateKey}: kunci tanggal YYYY-MM-DD tidak valid.`);
      }
    });
  }
};

export const STATE_FIELDS = {
  schemaVersion: { type: 'literal', value: SCHEMA_VERSION, default: SCHEMA_VERSION },
  hifzEnabled: { type: 'boolean', default: false },
  hifzPhase: { type: 'enum', values: ['low', 'high'], default: 'low' },
  phaseDay: { type: 'int', min: 1, max: 9999, default: 1 },
  sabaqMode: TARGET_CONFIG_SCHEMA.fields.sabaqMode,
  targetRange: TARGET_RANGE_SCHEMA,
  pagesPerDay: TARGET_CONFIG_SCHEMA.fields.pagesPerDay,
  ayahsPerDay: TARGET_CONFIG_SCHEMA.fields.ayahsPerDay,
  sundayNewSabaq: TARGET_CONFIG_SCHEMA.fields.sundayNewSabaq,
  memorizedUnits: {
    type: 'array',
    itemSchema: MEMORIZED_UNIT_SCHEMA,
    default: () => [],
    customNormalize: (raw) => normalizeMemorizedUnits(raw),
    validate: (val, path, errors, ctx) => {
      const isEn = Boolean(ctx && ctx.lang === 'en');
      let sabqiCount = 0;
      const parsedUnits = [];
      val.forEach((item) => {
        if (item && item.status === 'sabqi') sabqiCount += 1;
        const normU = normalizeMemorizedUnit(item);
        if (normU) parsedUnits.push(normU);
      });
      if (sabqiCount > 7) {
        errors.push(isEn
          ? `${path} may contain at most 7 sabqi entries.`
          : `${path} maksimal memuat 7 entri status sabqi.`);
      }
      if (errors.length === 0 && parsedUnits.length > 0) {
        let outOfOrder = false;
        for (let i = 1; i < parsedUnits.length; i += 1) {
          const ka = getUnitSortKey(parsedUnits[i - 1]);
          const kb = getUnitSortKey(parsedUnits[i]);
          if (kb.lineIdx < ka.lineIdx
              || (kb.lineIdx === ka.lineIdx && (kb.kindRank < ka.kindRank || (kb.kindRank === ka.kindRank && kb.cum < ka.cum)))) {
            errors.push(isEn
              ? `${path} must be in ascending order.`
              : `${path} harus berurutan menaik.`);
            outOfOrder = true;
            break;
          }
        }
        if (!outOfOrder) {
          const normalized = normalizeMemorizedUnits(parsedUnits);
          const unitsModified = normalized.length !== parsedUnits.length
            || normalized.some((nu, i) => {
              const pu = parsedUnits[i];
              return !pu || nu.kind !== pu.kind || nu.status !== pu.status || nu.sabqiPasses !== pu.sabqiPasses
                || nu.startLineIdx !== pu.startLineIdx || nu.endLineIdx !== pu.endLineIdx
                || nu.startCum !== pu.startCum || nu.endCum !== pu.endCum;
            });
          if (unitsModified) {
            errors.push(isEn
              ? `${path} must not overlap or remain unmerged.`
              : `${path} tidak boleh tumpang tindih atau belum tergabung.`);
          }
        }
        const rawTr = ctx && ctx.parent && ctx.parent.targetRange;
        if (errors.length === 0 && isPlainObject(rawTr)) {
          const normTr = normalizeFromSchema(TARGET_RANGE_SCHEMA, rawTr);
          const rStartC = getCumulativeAyahIndex(normTr.startSurah, normTr.startAyah);
          const rEndC = getCumulativeAyahIndex(normTr.endSurah, normTr.endAyah);
          const inRangeSabqiCount = parsedUnits.filter((u) => {
            if (u.status !== 'sabqi') return false;
            if (u.kind === 'line') return getUnitCoveredLineRanges(u, normTr.startPage, normTr.endPage).length > 0;
            return getUnitCoveredAyahRanges(u, rStartC, rEndC).length > 0;
          }).length;
          if (inRangeSabqiCount !== sabqiCount) {
            errors.push(isEn
              ? `${path} (sabqi) is outside targetRange.`
              : `${path} (sabqi) berada di luar targetRange.`);
          }
        }
      }
    }
  },
  readingCursor: READING_CURSOR_SCHEMA,
  priorJuzList: {
    type: 'array',
    unique: true,
    itemSchema: { type: 'int', min: 1, max: 30 },
    default: () => [],
    customNormalize: (raw) => parsePriorJuzList(raw)
  },
  manzilCursor: MANZIL_CURSOR_SCHEMA,
  sabaqFrozen: { type: 'boolean', default: false },
  sabaqFrozenForNextDay: { type: 'boolean', default: false },
  sabaqFrozenExternal: { type: 'boolean', default: false },
  sabaqManualFrozen: { type: 'boolean', default: false },
  manzilFailedToday: { type: 'boolean', default: false },
  sabqiFailedToday: { type: 'boolean', default: false },
  manzilDawnPassedToday: { type: 'boolean', default: false },
  manzilMaghribPassedToday: { type: 'boolean', default: false },
  sabqiDawnPassedToday: { type: 'boolean', default: false },
  lvPace: {
    type: 'int',
    enum: [10, 20],
    default: 10,
    derive: (obj, raw) => ((obj.lvMaghribEnabled && Number(raw.lvPace) === 20) ? 20 : 10)
  },
  lvMaghribEnabled: { type: 'boolean', default: false },
  HighVolumeJuzPerDay: {
    type: 'int',
    enum: [1, 2],
    default: 1,
    customNormalize: (raw) => (Number(raw) === 2 ? 2 : 1)
  },
  HighVolumeMaghribOn: {
    type: 'boolean',
    default: false,
    derive: (obj, raw) => (obj.HighVolumeJuzPerDay === 2 ? true : Boolean(raw.HighVolumeMaghribOn))
  },
  activeRoutineProfileId: {
    type: 'enum',
    values: ROUTINE_PROFILE_IDS,
    default: 'profile_1'
  },
  routineProfiles: ROUTINE_PROFILES_SCHEMA,
  customRoutines: {
    type: 'array',
    itemSchema: CUSTOM_ROUTINE_SCHEMA,
    uniqueBy: (r) => (r && typeof r.id === 'string' && r.id.trim() ? r.id.trim() : undefined),
    uniqueByLabel: 'id aktivitas',
    uniqueByLabelEn: 'activity id',
    default: () => cloneDefaultCustomRoutines()
  },

  prayerSource: {
    type: 'enum',
    values: ['manual', 'gps'],
    acceptedAliases: ['fixed'],
    legacyMap: { fixed: 'manual' },
    default: 'manual'
  },
  subuhOffsetMins: { type: 'int', min: 0, max: 120, default: 15 },
  manualPrayerTimes: MANUAL_PRAYER_TIMES_SCHEMA,
  gpsLocation: GPS_LOCATION_SCHEMA,
  gpsMethod: { type: 'enum', values: Object.keys(PRAYER_METHODS), default: 'kemenag' },
  completedDate: { type: 'string', pattern: SCHEMA_DATE_RE, default: () => getLocalDateString() },
  completedBlocksToday: {
    type: 'array',
    itemSchema: { type: 'string' },
    default: () => [],
    customNormalize: (raw) => (Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [])
  },
  primarySubStep: { type: 'int', min: 0, max: 2, default: 0 },
  hifzCarriedRemainingSecs: {
    type: 'nullable',
    default: null,
    inner: { type: 'int', min: 0, max: 28800 },
    customNormalize: (raw) => {
      if (raw === null || raw === undefined) return null;
      if (!hasFiniteNumber(raw)) return null;
      return Math.max(0, Math.min(28800, Math.round(Number(raw))));
    }
  },
  gateResultToday: {
    type: 'enum',
    values: [null, 'passed', 'failed', 'sabaq_frozen', 'unlogged_prev', 'failed_prev'],
    default: null
  },
  gateAdvancedDate: {
    type: 'nullable',
    default: null,
    inner: { type: 'string', pattern: SCHEMA_DATE_RE },
    customNormalize: (raw) => (typeof raw === 'string' && SCHEMA_DATE_RE.test(raw) ? raw : null)
  },
  blockTimers: {
    type: 'record',
    valueSchema: TIMER_RECORD_SCHEMA,
    default: () => ({}),
    customNormalize: (raw) => {
      if (!isPlainObject(raw)) return {};
      const out = {};
      Object.keys(raw).forEach((k) => {
        const t = raw[k];
        if (t && Number.isFinite(Number(t.startedAtMs)) && Number(t.durSecs) > 0) {
          out[k] = { ...t };
        }
      });
      return out;
    }
  },
  undoStack: {
    type: 'array',
    itemSchema: UNDO_ITEM_SCHEMA,
    maxSlice: MAX_UNDO_STACK,
    default: () => [],
    customNormalize: (raw) => (Array.isArray(raw) ? raw : [])
      .filter((item) => isPlainObject(item) && typeof item.type === 'string')
      .slice(-MAX_UNDO_STACK)
  },
  timerAlarmEnabled: {
    type: 'boolean',
    default: true,
    coerce: (raw) => raw !== false
  },
  themePreference: {
    type: 'enum',
    values: ['system', 'light', 'dark'],
    default: 'system'
  },
  language: {
    type: 'enum',
    values: ['id', 'en'],
    default: 'id'
  },
  languageSelected: {
    type: 'boolean',
    default: false
  },
  timeFormat: {
    type: 'enum',
    values: ['24h', '12h'],
    default: '12h'
  },
  tapFeedbackMode: {
    type: 'enum',
    values: ['off', 'haptic', 'sound', 'both'],
    default: 'haptic'
  },
  evalStartTime: {
    type: 'string',
    pattern: SCHEMA_HHMM_RE,
    patternMsg: 'format jam harus HH:MM.',
    patternMsgEn: 'time must use HH:MM format.',
    default: DEFAULT_EVAL_START_TIME,
    customNormalize: (raw) => normalizeClockClamped(raw, DEFAULT_EVAL_START_TIME, MIN_EVAL_START_MINS, MAX_EVAL_START_MINS)
  },
  sleepStartTime: {
    type: 'string',
    pattern: SCHEMA_HHMM_RE,
    patternMsg: 'format jam harus HH:MM.',
    patternMsgEn: 'time must use HH:MM format.',
    default: DEFAULT_SLEEP_START_TIME,
    customNormalize: (raw) => normalizeClockClamped(raw, DEFAULT_SLEEP_START_TIME, MIN_SLEEP_START_MINS, MAX_SLEEP_START_MINS)
  },
  autoSubstepDurations: {
    type: 'boolean',
    strictBooleanFallback: true,
    default: true
  },
  manzilMins: { type: 'int', min: 1, max: 240, default: DEFAULT_MANZIL_MINS },
  sabqiMins: { type: 'int', min: 1, max: 240, default: DEFAULT_SABQI_MINS },
  sabaqMins: { type: 'int', min: 1, max: 240, default: DEFAULT_SABAQ_MINS },
  hifzWindowAuto: {
    type: 'boolean',
    strictBooleanFallback: true,
    default: true
  },
  hifzWindowMins: { type: 'int', min: 5, max: 480, default: DEFAULT_HIFZ_WINDOW_MINS },
  readingDurationMins: { type: 'int', min: 5, max: 480, default: DEFAULT_READING_DURATION_MINS },
  ibadahPresets: IBADAH_PRESETS_SCHEMA,
  ibadahLogs: IBADAH_LOGS_SCHEMA,
  updatedAt: {
    type: 'float',
    min: 0,
    default: 0,
    customNormalize: (raw) => (Number(raw) || 0)
  }
};

// Urutan field memengaruhi derivasi dependen: lvMaghribEnabled sebelum lvPace, HighVolumeJuzPerDay sebelum HighVolumeMaghribOn, activeRoutineProfileId sebelum routineProfiles/customRoutines.
const ORDERED_STATE_KEYS = [
  'schemaVersion',
  'hifzEnabled',
  'hifzPhase',
  'phaseDay',
  'sabaqMode',
  'targetRange',
  'pagesPerDay',
  'ayahsPerDay',
  'sundayNewSabaq',
  'memorizedUnits',
  'readingCursor',
  'priorJuzList',
  'manzilCursor',
  'sabaqFrozen',
  'sabaqFrozenForNextDay',
  'sabaqFrozenExternal',
  'sabaqManualFrozen',
  'manzilFailedToday',
  'sabqiFailedToday',
  'manzilDawnPassedToday',
  'manzilMaghribPassedToday',
  'sabqiDawnPassedToday',
  'lvMaghribEnabled',
  'lvPace',
  'HighVolumeJuzPerDay',
  'HighVolumeMaghribOn',
  'activeRoutineProfileId',
  'customRoutines',
  'routineProfiles',
  'prayerSource',
  'subuhOffsetMins',
  'manualPrayerTimes',
  'gpsLocation',
  'gpsMethod',
  'completedDate',
  'completedBlocksToday',
  'primarySubStep',
  'hifzCarriedRemainingSecs',
  'gateResultToday',
  'gateAdvancedDate',
  'blockTimers',
  'undoStack',
  'timerAlarmEnabled',
  'themePreference',
  'language',
  'languageSelected',
  'timeFormat',
  'tapFeedbackMode',
  'evalStartTime',
  'sleepStartTime',
  'autoSubstepDurations',
  'manzilMins',
  'sabqiMins',
  'sabaqMins',
  'hifzWindowAuto',
  'hifzWindowMins',
  'readingDurationMins',
  'ibadahPresets',
  'ibadahLogs',
  'updatedAt'
];

const ORDERED_STATE_FIELDS = {};
ORDERED_STATE_KEYS.forEach((k) => {
  ORDERED_STATE_FIELDS[k] = STATE_FIELDS[k];
});

export const STATE_SCHEMA = {
  type: 'object',
  fields: ORDERED_STATE_FIELDS,
  postNormalize: (obj, raw) => {
    const src = isPlainObject(raw) ? raw : {};
    const next = { ...obj };

    if (!src.sabaqMode && src.mode && SABAQ_MODES.includes(src.mode)) {
      next.sabaqMode = src.mode;
    }

    // [ADVANCED-SETTINGS] Jaga invarian lintas-kolom: evalStartTime selalu <= sleepStartTime - 15 menit,
    // dan total manzil + sabqi + sabaq <= total rentang Hafalan (maks 480 menit).
    const sleepMins = Math.max(MIN_SLEEP_START_MINS, Math.min(MAX_SLEEP_START_MINS, toMinutes(next.sleepStartTime)));
    let evalMins = Math.max(MIN_EVAL_START_MINS, Math.min(MAX_EVAL_START_MINS, toMinutes(next.evalStartTime)));
    if (evalMins > sleepMins - MIN_EVAL_SLEEP_GAP_MINS) {
      evalMins = sleepMins - MIN_EVAL_SLEEP_GAP_MINS;
    }
    next.sleepStartTime = minutesToHHMM(sleepMins);
    next.evalStartTime = minutesToHHMM(evalMins);

    if (next.autoSubstepDurations === false) {
      const cap = next.hifzWindowAuto === false ? next.hifzWindowMins : 480;
      let subSum = next.manzilMins + next.sabqiMins + next.sabaqMins;
      if (subSum > cap) {
        if (next.hifzWindowAuto === false && cap < 480) {
          next.hifzWindowMins = Math.min(480, subSum);
        }
        const hardCap = next.hifzWindowAuto === false ? next.hifzWindowMins : 480;
        subSum = next.manzilMins + next.sabqiMins + next.sabaqMins;
        if (subSum > hardCap) {
          const ratio = hardCap / subSum;
          next.manzilMins = Math.max(1, Math.floor(next.manzilMins * ratio));
          next.sabqiMins = Math.max(1, Math.floor(next.sabqiMins * ratio));
          next.sabaqMins = Math.max(1, hardCap - next.manzilMins - next.sabqiMins);
        }
      }
    } else if (next.hifzWindowAuto === false && next.hifzWindowMins < DEFAULT_HIFZ_WINDOW_MINS) {
      next.hifzWindowMins = DEFAULT_HIFZ_WINDOW_MINS;
    }

    if (!next.hifzEnabled || next.primarySubStep === 0
        || (Array.isArray(next.completedBlocksToday) && next.completedBlocksToday.includes('primary_hifz'))) {
      next.hifzCarriedRemainingSecs = null;
    }

    const activeStepTimer = next.blockTimers[`primary_hifz_step_${next.primarySubStep}`];
    if (activeStepTimer && !next.blockTimers[PRIMARY_HIFZ_WINDOW_KEY]) {
      const winMins = next.hifzWindowAuto === false
        ? next.hifzWindowMins
        : (next.autoSubstepDurations === false ? (next.manzilMins + next.sabqiMins + next.sabaqMins) : DEFAULT_HIFZ_WINDOW_MINS);
      next.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] = {
        startedAtMs: Number(activeStepTimer.startedAtMs),
        durSecs: (Number.isFinite(winMins) ? winMins * 60 : PRIMARY_HIFZ_WINDOW_SECS)
      };
    }

    const activeId = next.activeRoutineProfileId;
    const explicitCustom = Array.isArray(src.customRoutines)
      ? src.customRoutines.map((r) => normalizeFromSchema(CUSTOM_ROUTINE_SCHEMA, r))
      : next.customRoutines;
    next.routineProfiles = normalizeFromSchema(ROUTINE_PROFILES_SCHEMA, src.routineProfiles, {
      activeId,
      fallbackActiveRoutines: explicitCustom
    });
    if (Array.isArray(src.customRoutines)) {
      next.routineProfiles[activeId] = {
        ...next.routineProfiles[activeId],
        customRoutines: explicitCustom
      };
    }
    next.customRoutines = next.routineProfiles[activeId].customRoutines.map((r) => normalizeFromSchema(CUSTOM_ROUTINE_SCHEMA, r));

    if (next.sabaqManualFrozen) {
      next.sabaqFrozen = true;
      next.sabaqFrozenExternal = true;
      next.sabaqFrozenForNextDay = true;
    } else if (next.manzilFailedToday || next.sabqiFailedToday) {
      next.sabaqFrozen = true;
      next.sabaqFrozenExternal = typeof src.sabaqFrozenExternal === 'boolean' ? src.sabaqFrozenExternal : false;
    } else {
      next.sabaqFrozenExternal = typeof src.sabaqFrozenExternal === 'boolean'
        ? src.sabaqFrozenExternal
        : Boolean(next.sabaqFrozen);
    }

    return next;
  }
};

export const BUNDLE_SCHEMA = {
  type: 'object',
  unknownKeys: 'reject',
  fields: {
    schemaVersion: { type: 'literal', value: SCHEMA_VERSION, required: true },
    exportedAt: { type: 'string', nonEmpty: true },
    appearanceSettings: {
      type: 'object',
      nonEmpty: true,
      unknownKeys: 'reject',
      fields: {
        themePreference: STATE_FIELDS.themePreference,
        language: STATE_FIELDS.language,
        timeFormat: STATE_FIELDS.timeFormat,
        tapFeedbackMode: STATE_FIELDS.tapFeedbackMode
      }
    },
    activeRoutineProfileId: STATE_FIELDS.activeRoutineProfileId,
    routineProfiles: ROUTINE_PROFILES_SCHEMA,
    customRoutines: STATE_FIELDS.customRoutines,
    hifzProgress: {
      type: 'object',
      nonEmpty: true,
      unknownKeys: 'reject',
      required: ['sabaqMode', 'targetRange'],
      fields: {
        hifzEnabled: STATE_FIELDS.hifzEnabled,
        phaseDay: STATE_FIELDS.phaseDay,
        sabaqMode: STATE_FIELDS.sabaqMode,
        targetRange: TARGET_RANGE_SCHEMA,
        pagesPerDay: STATE_FIELDS.pagesPerDay,
        ayahsPerDay: STATE_FIELDS.ayahsPerDay,
        sundayNewSabaq: STATE_FIELDS.sundayNewSabaq,
        memorizedUnits: STATE_FIELDS.memorizedUnits,
        readingCursor: STATE_FIELDS.readingCursor,
        priorJuzList: {
          type: 'array',
          unique: true,
          itemSchema: { type: 'int', min: 1, max: 30 }
        },
        sabaqFrozen: STATE_FIELDS.sabaqFrozen,
        sabaqManualFrozen: STATE_FIELDS.sabaqManualFrozen,
        lvPace: { type: 'int', enum: [10, 20] },
        lvMaghribEnabled: STATE_FIELDS.lvMaghribEnabled,
        HighVolumeJuzPerDay: { type: 'int', enum: [1, 2] },
        HighVolumeMaghribOn: { type: 'boolean' },
        manzilCursor: STATE_FIELDS.manzilCursor
      }
    },
    prayerSettings: {
      type: 'object',
      nonEmpty: true,
      unknownKeys: 'reject',
      fields: {
        prayerSource: STATE_FIELDS.prayerSource,
        manualPrayerTimes: MANUAL_PRAYER_TIMES_SCHEMA,
        gpsLocation: GPS_LOCATION_SCHEMA,
        gpsMethod: STATE_FIELDS.gpsMethod,
        subuhOffsetMins: STATE_FIELDS.subuhOffsetMins
      }
    },
    advancedSettings: {
      type: 'object',
      nonEmpty: true,
      unknownKeys: 'reject',
      fields: {
        evalStartTime: STATE_FIELDS.evalStartTime,
        sleepStartTime: STATE_FIELDS.sleepStartTime,
        autoSubstepDurations: STATE_FIELDS.autoSubstepDurations,
        manzilMins: STATE_FIELDS.manzilMins,
        sabqiMins: STATE_FIELDS.sabqiMins,
        sabaqMins: STATE_FIELDS.sabaqMins,
        hifzWindowAuto: STATE_FIELDS.hifzWindowAuto,
        hifzWindowMins: STATE_FIELDS.hifzWindowMins,
        readingDurationMins: STATE_FIELDS.readingDurationMins
      },
      validate: (val, path, errors, ctx) => {
        const isEn = Boolean(ctx && ctx.lang === 'en');
        if (typeof val.evalStartTime === 'string' && SCHEMA_HHMM_RE.test(val.evalStartTime)) {
          const eM = toMinutes(val.evalStartTime);
          if (eM < MIN_EVAL_START_MINS || eM > MAX_EVAL_START_MINS) {
            errors.push(isEn
              ? `${path}.evalStartTime: must be within 18:00..23:40.`
              : `${path}.evalStartTime: harus berada pada rentang 18:00..23:40.`);
          }
        }
        if (typeof val.sleepStartTime === 'string' && SCHEMA_HHMM_RE.test(val.sleepStartTime)) {
          const sM = toMinutes(val.sleepStartTime);
          if (sM < MIN_SLEEP_START_MINS || sM > MAX_SLEEP_START_MINS) {
            errors.push(isEn
              ? `${path}.sleepStartTime: must be within 19:00..23:59.`
              : `${path}.sleepStartTime: harus berada pada rentang 19:00..23:59.`);
          }
        }
        const effEval = val.evalStartTime !== undefined ? val.evalStartTime : DEFAULT_EVAL_START_TIME;
        const effSleep = val.sleepStartTime !== undefined ? val.sleepStartTime : DEFAULT_SLEEP_START_TIME;
        if (typeof effEval === 'string' && SCHEMA_HHMM_RE.test(effEval)
            && typeof effSleep === 'string' && SCHEMA_HHMM_RE.test(effSleep)) {
          const eM = toMinutes(effEval);
          const sM = toMinutes(effSleep);
          if (eM > sM - MIN_EVAL_SLEEP_GAP_MINS) {
            errors.push(isEn
              ? `${path}: evalStartTime must be at least 15 minutes before sleepStartTime.`
              : `${path}: evalStartTime harus minimal 15 menit sebelum sleepStartTime.`);
          }
        }

        const effAutoSub = typeof val.autoSubstepDurations === 'boolean' ? val.autoSubstepDurations : true;
        const effWinAuto = typeof val.hifzWindowAuto === 'boolean' ? val.hifzWindowAuto : true;
        const effM = Number.isInteger(val.manzilMins) ? val.manzilMins : DEFAULT_MANZIL_MINS;
        const effS = Number.isInteger(val.sabqiMins) ? val.sabqiMins : DEFAULT_SABQI_MINS;
        const effB = Number.isInteger(val.sabaqMins) ? val.sabaqMins : DEFAULT_SABAQ_MINS;
        const effWin = Number.isInteger(val.hifzWindowMins) ? val.hifzWindowMins : DEFAULT_HIFZ_WINDOW_MINS;
        const subSum = effAutoSub ? DEFAULT_HIFZ_WINDOW_MINS : (effM + effS + effB);
        if (!effWinAuto && subSum > effWin) {
          errors.push(isEn
            ? `${path}: Manzil + Sabqi + Sabaq total (${subSum}m) exceeds total Hifz window (${effWin}m).`
            : `${path}: total Manzil + Sabqi + Sabaq (${subSum}m) melebihi rentang total Hafalan (${effWin}m).`);
        } else if (effWinAuto && subSum > 480) {
          errors.push(isEn
            ? `${path}: Manzil + Sabqi + Sabaq total (${subSum}m) exceeds the 480-minute limit.`
            : `${path}: total Manzil + Sabqi + Sabaq (${subSum}m) melebihi batas maksimum 480 menit.`);
        }
      }
    },
    ibadahData: {
      type: 'object',
      nonEmpty: true,
      unknownKeys: 'reject',
      fields: {
        ibadahPresets: STATE_FIELDS.ibadahPresets,
        ibadahLogs: STATE_FIELDS.ibadahLogs
      }
    }
  },
  validate: (val, _path, errors, ctx) => {
    const isEn = Boolean(ctx && ctx.lang === 'en');
    if (val.customRoutines === undefined && val.routineProfiles === undefined
        && val.hifzProgress === undefined && val.prayerSettings === undefined
        && val.advancedSettings === undefined && val.appearanceSettings === undefined
        && val.ibadahData === undefined) {
      errors.push(isEn
        ? 'JSON file contains no activity profile, routine, or Hifz progress data.'
        : 'File JSON tidak memuat data profil aktivitas, rutinitas, atau progres Hifz.');
    }
    if (val.activeRoutineProfileId !== undefined && isPlainObject(val.routineProfiles)
        && ROUTINE_PROFILE_IDS.includes(val.activeRoutineProfileId)
        && !Object.prototype.hasOwnProperty.call(val.routineProfiles, val.activeRoutineProfileId)) {
      errors.push(isEn
        ? `routineProfiles must include active profile ${val.activeRoutineProfileId}.`
        : `routineProfiles harus memuat profil aktif ${val.activeRoutineProfileId}.`);
    }
  }
};

export function createDefaultState() {
  return createDefaultFromSchema(STATE_SCHEMA);
}

export function normalizeState(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return normalizeFromSchema(STATE_SCHEMA, src);
}

export function buildExportBundle(state, activeLvPace) {
  const s = normalizeState(state);
  const bundle = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appearanceSettings: {},
    activeRoutineProfileId: s.activeRoutineProfileId,
    routineProfiles: s.routineProfiles,
    customRoutines: s.customRoutines,
    hifzProgress: {},
    prayerSettings: {},
    advancedSettings: {},
    ibadahData: {
      ibadahPresets: { ...s.ibadahPresets },
      ibadahLogs: JSON.parse(JSON.stringify(s.ibadahLogs || {}))
    }
  };
  Object.keys(BUNDLE_SCHEMA.fields.appearanceSettings.fields).forEach((k) => {
    bundle.appearanceSettings[k] = s[k];
  });
  Object.keys(BUNDLE_SCHEMA.fields.hifzProgress.fields).forEach((k) => {
    if (k === 'lvPace' && activeLvPace !== undefined) {
      bundle.hifzProgress[k] = activeLvPace;
    } else if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k])) {
      bundle.hifzProgress[k] = { ...s[k] };
    } else {
      bundle.hifzProgress[k] = s[k];
    }
  });
  Object.keys(BUNDLE_SCHEMA.fields.prayerSettings.fields).forEach((k) => {
    bundle.prayerSettings[k] = s[k];
  });
  Object.keys(BUNDLE_SCHEMA.fields.advancedSettings.fields).forEach((k) => {
    bundle.advancedSettings[k] = s[k];
  });
  return bundle;
}

export function validateAndParseBundle(bundle, lang = 'id') {
  const isEn = lang === 'en';
  if (!isPlainObject(bundle)) {
    return {
      ok: false,
      errors: [isEn ? 'Invalid JSON bundle: expected a JSON object.' : 'Bundel JSON tidak valid: diharapkan objek JSON.'],
      statePatch: null
    };
  }
  if (typeof bundle.schemaVersion !== 'number' || bundle.schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [isEn
        ? `Unsupported JSON schema version (requires v${SCHEMA_VERSION}).`
        : `Versi skema JSON tidak didukung (wajib v${SCHEMA_VERSION}).`],
      statePatch: null
    };
  }

  const errors = [];
  validateFromSchema(BUNDLE_SCHEMA, bundle, '', errors, { lang: isEn ? 'en' : 'id' });
  if (errors.length > 0) {
    return { ok: false, errors, statePatch: null };
  }

  const statePatch = {};
  if (bundle.activeRoutineProfileId !== undefined) {
    statePatch.activeRoutineProfileId = bundle.activeRoutineProfileId;
  }
  if (bundle.routineProfiles !== undefined) {
    statePatch.routineProfiles = bundle.routineProfiles;
  }
  if (bundle.customRoutines !== undefined) {
    statePatch.customRoutines = bundle.customRoutines;
  }
  if (bundle.appearanceSettings !== undefined) {
    Object.keys(BUNDLE_SCHEMA.fields.appearanceSettings.fields).forEach((k) => {
      statePatch[k] = bundle.appearanceSettings[k] !== undefined
        ? normalizeFromSchema(STATE_FIELDS[k], bundle.appearanceSettings[k])
        : createDefaultFromSchema(STATE_FIELDS[k]);
    });
  }
  if (bundle.hifzProgress !== undefined) {
    const hp = bundle.hifzProgress;
    Object.keys(BUNDLE_SCHEMA.fields.hifzProgress.fields).forEach((k) => {
      if (k === 'hifzEnabled') {
        if (typeof hp.hifzEnabled === 'boolean') statePatch.hifzEnabled = hp.hifzEnabled;
        return;
      }
      statePatch[k] = hp[k] !== undefined
        ? hp[k]
        : createDefaultFromSchema(STATE_FIELDS[k]);
    });
    statePatch.sabaqManualFrozen = typeof hp.sabaqManualFrozen === 'boolean'
      ? hp.sabaqManualFrozen
      : (typeof hp.sabaqFrozen === 'boolean' ? hp.sabaqFrozen : false);
    statePatch.sabaqFrozen = typeof hp.sabaqFrozen === 'boolean' ? hp.sabaqFrozen : statePatch.sabaqManualFrozen;
    statePatch.lvMaghribEnabled = typeof hp.lvMaghribEnabled === 'boolean' ? hp.lvMaghribEnabled : false;
    statePatch.lvPace = (statePatch.lvMaghribEnabled && hp.lvPace === 20) ? 20 : 10;
    statePatch.HighVolumeJuzPerDay = hp.HighVolumeJuzPerDay === 2 ? 2 : 1;
    statePatch.HighVolumeMaghribOn = statePatch.HighVolumeJuzPerDay === 2 ? true : Boolean(hp.HighVolumeMaghribOn);
  }
  if (bundle.prayerSettings !== undefined) {
    const ps = bundle.prayerSettings;
    Object.keys(BUNDLE_SCHEMA.fields.prayerSettings.fields).forEach((k) => {
      if (ps[k] !== undefined) {
        statePatch[k] = k === 'prayerSource'
          ? normalizeFromSchema(STATE_FIELDS.prayerSource, ps[k])
          : ps[k];
      }
    });
  }
  if (bundle.advancedSettings !== undefined) {
    const adv = bundle.advancedSettings;
    Object.keys(BUNDLE_SCHEMA.fields.advancedSettings.fields).forEach((k) => {
      statePatch[k] = adv[k] !== undefined
        ? normalizeFromSchema(STATE_FIELDS[k], adv[k])
        : createDefaultFromSchema(STATE_FIELDS[k]);
    });
  }
  if (bundle.ibadahData !== undefined) {
    const ibd = bundle.ibadahData;
    if (ibd.ibadahPresets !== undefined) {
      statePatch.ibadahPresets = normalizeFromSchema(STATE_FIELDS.ibadahPresets, ibd.ibadahPresets);
    }
    if (ibd.ibadahLogs !== undefined) {
      statePatch.ibadahLogs = normalizeIbadahLogs(ibd.ibadahLogs);
    }
  }

  return { ok: true, errors: [], statePatch };
}