import { getLocalDateString } from '../lib/time.js';
import {
  SCHEMA_VERSION,
  MAX_UNDO_STACK,
  PRIMARY_HIFZ_WINDOW_KEY,
  PRIMARY_HIFZ_WINDOW_SECS,
  ROUTINE_PROFILE_IDS,
  DEFAULT_CUSTOM_ROUTINES,
  DEFAULT_MANUAL_PRAYER_TIMES,
  PRAYER_METHODS
} from './constants.js';
import {
  getSurahByNumber,
  getCumulativeAyahIndex,
  MUSHAF_PAGE_START_CUM,
  getSurahAyahFromCumIndex,
  estimatePageForSurahAyah,
  getPageEdgeAyah
} from '../data/mushaf.js';
import {
  getStaticPageLineBounds,
  getStaticLineBoundaryAyah,
  findStaticAyahLine,
  toGlobalLineIndex,
  fromGlobalLineIndex
} from '../data/mushaf-line-map.js';

const SCHEMA_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SCHEMA_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SABAQ_MODES = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
const LINE_UNIT_MODES = ['quarter_page', 'half_page', 'one_page', 'multi_page'];
const PRAYER_NAMES = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];
const CONFLICT_POLICIES = ['shift', 'skip_if_busy', 'strict'];

export function hasFiniteNumber(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return false;
  if (typeof v === 'string' && !v.trim()) return false;
  return Number.isFinite(Number(v));
}

export function isPlainSchemaObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

export function isCanonicalSchemaObject(obj) {
  if (!isPlainSchemaObject(obj)) return false;
  if (obj.schemaVersion !== undefined && obj.schemaVersion !== null && Number(obj.schemaVersion) !== SCHEMA_VERSION) {
    return false;
  }
  return true;
}

export function parsePriorJuzTokens(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30))).sort((a, b) => a - b);
  }
  if (typeof raw !== 'string') return [];
  const out = new Set();
  raw.split(/[,\s;]+/).forEach((tok) => {
    const t = tok.trim();
    if (!t) return;
    const rangeMatch = t.match(/^(\d{1,2})[–-](\d{1,2})$/);
    if (rangeMatch) {
      const a = Math.max(1, Math.min(30, Number(rangeMatch[1])));
      const b = Math.max(1, Math.min(30, Number(rangeMatch[2])));
      for (let j = Math.min(a, b); j <= Math.max(a, b); j += 1) out.add(j);
    } else {
      const n = Number(t);
      if (Number.isInteger(n) && n >= 1 && n <= 30) out.add(n);
    }
  });
  return Array.from(out).sort((a, b) => a - b);
}

export function mergeSchemaCumRanges(ranges) {
  if (!Array.isArray(ranges) || !ranges.length) return [];
  const sorted = ranges
    .filter((r) => r && Number.isFinite(r.startCum) && Number.isFinite(r.endCum) && r.startCum <= r.endCum)
    .map((r) => ({ startCum: Math.max(0, Math.floor(r.startCum)), endCum: Math.min(6235, Math.floor(r.endCum)) }))
    .sort((a, b) => a.startCum - b.startCum || a.endCum - b.endCum);
  if (!sorted.length) return [];
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const last = merged[merged.length - 1];
    if (sorted[i].startCum <= last.endCum + 1) {
      last.endCum = Math.max(last.endCum, sorted[i].endCum);
    } else {
      merged.push(sorted[i]);
    }
  }
  return merged;
}

export function areSchemaLinesContiguous(endIdxA, startIdxB) {
  if (startIdxB <= endIdxA + 1) return true;
  const pEnd = fromGlobalLineIndex(endIdxA);
  const pStart = fromGlobalLineIndex(startIdxB);
  if (pStart.page !== pEnd.page + 1) return false;
  const bEnd = getStaticPageLineBounds(pEnd.page);
  const bStart = getStaticPageLineBounds(pStart.page);
  return pEnd.line >= bEnd.totalLines && pStart.line <= bStart.firstAyahLine;
}

export function getSchemaUnitLineRanges(unit, minPage = 1, maxPage = 604) {
  if (!unit || typeof unit !== 'object') return [];
  const pMin = Math.max(1, Math.min(604, Math.round(Number(minPage) || 1)));
  const pMax = Math.max(pMin, Math.min(604, Math.round(Number(maxPage) || 604)));
  const minG = toGlobalLineIndex(pMin, getStaticPageLineBounds(pMin).firstAyahLine);
  const maxG = toGlobalLineIndex(pMax, getStaticPageLineBounds(pMax).totalLines);
  if (unit.kind === 'line') {
    const s = Math.max(minG, unit.startLineIdx);
    const e = Math.min(maxG, unit.endLineIdx);
    return s <= e ? [[s, e]] : [];
  }
  if (unit.kind === 'ayah') {
    const fRef = getSurahAyahFromCumIndex(unit.startCum);
    const lRef = getSurahAyahFromCumIndex(unit.endCum);
    const pFirst = Math.max(pMin, estimatePageForSurahAyah(fRef.s, fRef.a));
    const pLast = Math.min(pMax, estimatePageForSurahAyah(lRef.s, lRef.a));
    if (pFirst > pLast) return [];
    const out = [];
    for (let pg = pFirst; pg <= pLast; pg += 1) {
      const bounds = getStaticPageLineBounds(pg);
      const pgStartCum = MUSHAF_PAGE_START_CUM[pg];
      const pgEndCum = MUSHAF_PAGE_START_CUM[pg + 1] - 1;
      const cStart = Math.max(unit.startCum, pgStartCum);
      const cEnd = Math.min(unit.endCum, pgEndCum);
      if (cStart > cEnd) continue;
      let sLn;
      if (cStart <= pgStartCum) {
        sLn = bounds.firstAyahLine;
      } else {
        const prevRef = getSurahAyahFromCumIndex(cStart - 1);
        const startRef = getSurahAyahFromCumIndex(cStart);
        const prevEndLn = findStaticAyahLine(pg, prevRef.s, prevRef.a, false);
        const curStartLn = findStaticAyahLine(pg, startRef.s, startRef.a, true);
        sLn = (prevEndLn !== null && curStartLn !== null && prevEndLn === curStartLn)
          ? curStartLn + 1
          : (curStartLn !== null ? curStartLn : bounds.firstAyahLine);
      }
      let eLn;
      if (cEnd >= pgEndCum) {
        eLn = bounds.totalLines;
      } else {
        const endRef = getSurahAyahFromCumIndex(cEnd);
        const nextRef = getSurahAyahFromCumIndex(cEnd + 1);
        const curEndLn = findStaticAyahLine(pg, endRef.s, endRef.a, false);
        const nextStartLn = findStaticAyahLine(pg, nextRef.s, nextRef.a, true);
        eLn = (curEndLn !== null && nextStartLn !== null && curEndLn === nextStartLn)
          ? curEndLn - 1
          : (curEndLn !== null ? curEndLn : bounds.totalLines);
      }
      if (sLn <= eLn) {
        const gS = toGlobalLineIndex(pg, sLn);
        const gE = toGlobalLineIndex(pg, eLn);
        if (out.length && areSchemaLinesContiguous(out[out.length - 1][1], gS)) {
          out[out.length - 1][1] = Math.max(out[out.length - 1][1], gE);
        } else {
          out.push([gS, gE]);
        }
      }
    }
    return out;
  }
  return [];
}

export function getSchemaUnitAyahRanges(unit, minCum = 0, maxCum = 6235) {
  if (!unit || typeof unit !== 'object') return [];
  const lo = Math.max(0, Math.min(6235, Math.floor(Number(minCum) || 0)));
  const hi = Math.max(lo, Math.min(6235, Math.floor(Number(maxCum) || 6235)));
  if (unit.kind === 'ayah') {
    const s = Math.max(lo, unit.startCum);
    const e = Math.min(hi, unit.endCum);
    return s <= e ? [[s, e]] : [];
  }
  if (unit.kind === 'line') {
    const p1L1 = fromGlobalLineIndex(unit.startLineIdx);
    const p2L2 = fromGlobalLineIndex(unit.endLineIdx);
    const b1 = getStaticLineBoundaryAyah(p1L1.page, p1L1.line, true);
    const b2 = getStaticLineBoundaryAyah(p2L2.page, p2L2.line, false);
    if (!b1 || !b2) return [];
    let c1 = getCumulativeAyahIndex(b1.s, b1.a);
    const b1Start = findStaticAyahLine(p1L1.page, b1.s, b1.a, true);
    if (p1L1.line > getStaticPageLineBounds(p1L1.page).firstAyahLine && b1Start !== null && b1Start < p1L1.line) {
      c1 += 1;
    }
    let c2 = getCumulativeAyahIndex(b2.s, b2.a);
    const b2End = findStaticAyahLine(p2L2.page, b2.s, b2.a, false);
    if (b2End !== null && b2End > p2L2.line) {
      c2 -= 1;
    }
    const s = Math.max(lo, c1);
    const e = Math.min(hi, c2);
    return s <= e ? [[s, e]] : [];
  }
  return [];
}

export function getSchemaUnitSortKey(unit) {
  if (!unit) return { lineIdx: 0, kindRank: 0, cum: 0 };
  if (unit.kind === 'line') return { lineIdx: unit.startLineIdx, kindRank: 0, cum: 0 };
  const fRef = getSurahAyahFromCumIndex(unit.startCum);
  const pg = estimatePageForSurahAyah(fRef.s, fRef.a);
  const ln = findStaticAyahLine(pg, fRef.s, fRef.a, true) || getStaticPageLineBounds(pg).firstAyahLine;
  return { lineIdx: toGlobalLineIndex(pg, ln), kindRank: 1, cum: unit.startCum };
}

function getMaxGlobalLine() {
  return toGlobalLineIndex(604, getStaticPageLineBounds(604).totalLines);
}

function resolveSchemaProp(specVal, ctx) {
  return typeof specVal === 'function' ? specVal(ctx.parent || {}, ctx.rawParent || {}, ctx) : specVal;
}

function resolveSchemaDefault(schema, ctx) {
  if (typeof schema.default === 'function') {
    return schema.default(ctx.parent || {}, ctx.rawParent || {}, ctx);
  }
  if (schema.default !== undefined) {
    return Array.isArray(schema.default)
      ? schema.default.slice()
      : (isPlainSchemaObject(schema.default) ? { ...schema.default } : schema.default);
  }
  return undefined;
}

export function createDefaultFromSchema(schema, ctx = {}) {
  if (!schema || typeof schema !== 'object') return undefined;
  if (typeof schema.default === 'function') return schema.default(ctx.parent || {}, ctx.rawParent || {}, ctx);
  if (schema.default !== undefined && schema.type !== 'object') {
    return Array.isArray(schema.default)
      ? schema.default.slice()
      : (isPlainSchemaObject(schema.default) ? { ...schema.default } : schema.default);
  }
  switch (schema.type) {
    case 'literal':
      return schema.value;
    case 'nullable':
      return null;
    case 'array':
      return [];
    case 'record': {
      const out = {};
      if (Array.isArray(schema.keys)) {
        schema.keys.forEach((k) => {
          out[k] = createDefaultFromSchema(schema.valueSchema, { ...ctx, key: k, parent: out, rawParent: {} });
        });
      }
      return out;
    }
    case 'union': {
      const defVar = schema.defaultVariant ? schema.variants[schema.defaultVariant] : null;
      return defVar ? createDefaultFromSchema(defVar, ctx) : null;
    }
    case 'object': {
      const obj = {};
      Object.entries(schema.fields).forEach(([k, fSchema]) => {
        const nextCtx = { ...ctx, parent: obj, rawParent: {} };
        obj[k] = fSchema.derive
          ? fSchema.derive(obj, {}, nextCtx)
          : createDefaultFromSchema(fSchema, nextCtx);
      });
      if (typeof schema.postNormalize === 'function') {
        const res = schema.postNormalize(obj, {}, ctx);
        if (res !== undefined) return res;
      }
      return obj;
    }
    default:
      return resolveSchemaDefault(schema, ctx);
  }
}

export function normalizeFromSchema(schema, raw, ctx = {}) {
  if (!schema || typeof schema !== 'object') return raw;
  if (typeof schema.customNormalize === 'function') {
    return schema.customNormalize(raw, ctx);
  }
  switch (schema.type) {
    case 'literal':
      return schema.value;
    case 'boolean':
      if (typeof schema.coerce === 'function') return schema.coerce(raw, ctx);
      if (schema.strictBooleanFallback) return typeof raw === 'boolean' ? raw : resolveSchemaDefault(schema, ctx);
      return raw === undefined ? resolveSchemaDefault(schema, ctx) : Boolean(raw);
    case 'string': {
      if (typeof raw !== 'string') return resolveSchemaDefault(schema, ctx);
      const s = schema.trim ? raw.trim() : raw;
      if (schema.nonEmpty && !s.trim()) return resolveSchemaDefault(schema, ctx);
      if (schema.pattern && !schema.pattern.test(s)) return resolveSchemaDefault(schema, ctx);
      return s;
    }
    case 'int':
    case 'float': {
      if (!hasFiniteNumber(raw)) return resolveSchemaDefault(schema, ctx);
      let n = Number(raw);
      if (schema.fallbackIfNonPositive && n <= 0) return resolveSchemaDefault(schema, ctx);
      if (schema.type === 'int') n = Math.round(n);
      if (schema.fallbackIfZero && n === 0) return resolveSchemaDefault(schema, ctx);
      const lo = resolveSchemaProp(schema.min, ctx);
      const hi = resolveSchemaProp(schema.max, ctx);
      if (lo !== undefined && n < lo) n = lo;
      if (hi !== undefined && n > hi) n = hi;
      if (Array.isArray(schema.enum) && !schema.enum.includes(n)) return resolveSchemaDefault(schema, ctx);
      return n;
    }
    case 'enum': {
      let v = raw;
      if (schema.legacyMap && Object.prototype.hasOwnProperty.call(schema.legacyMap, v)) {
        v = schema.legacyMap[v];
      }
      return schema.values.includes(v) ? v : resolveSchemaDefault(schema, ctx);
    }
    case 'nullable': {
      if (raw === null || raw === undefined) return null;
      return normalizeFromSchema(schema.inner, raw, ctx);
    }
    case 'array': {
      if (!Array.isArray(raw)) return resolveSchemaDefault(schema, ctx);
      let arr = raw
        .map((item) => normalizeFromSchema(schema.itemSchema, item, ctx))
        .filter((item) => (!schema.filterInvalidInNormalize || (item !== null && item !== undefined)));
      if (typeof schema.postNormalize === 'function') {
        const res = schema.postNormalize(arr, raw, ctx);
        if (res !== undefined) arr = res;
      }
      if (schema.maxSlice && arr.length > schema.maxSlice) {
        arr = arr.slice(-schema.maxSlice);
      }
      return arr;
    }
    case 'record': {
      const src = isPlainSchemaObject(raw) ? raw : {};
      const out = {};
      const keys = Array.isArray(schema.keys) ? schema.keys : Object.keys(src);
      keys.forEach((k) => {
        const normVal = normalizeFromSchema(schema.valueSchema, src[k], { ...ctx, key: k, parent: out, rawParent: src });
        if (normVal !== undefined) out[k] = normVal;
      });
      if (typeof schema.postNormalize === 'function') {
        const res = schema.postNormalize(out, src, ctx);
        if (res !== undefined) return res;
      }
      return out;
    }
    case 'union': {
      if (!isPlainSchemaObject(raw) && schema.nullOnInvalid) return null;
      const src = isPlainSchemaObject(raw) ? raw : {};
      const tag = src[schema.discriminator];
      const variant = (typeof tag === 'string' && schema.variants[tag])
        ? schema.variants[tag]
        : (schema.defaultVariant ? schema.variants[schema.defaultVariant] : null);
      if (!variant) return null;
      return normalizeFromSchema(variant, src, ctx);
    }
    case 'object': {
      const src = isPlainSchemaObject(raw) ? raw : {};
      const obj = {};
      Object.entries(schema.fields).forEach(([k, fSchema]) => {
        const nextCtx = { ...ctx, parent: obj, rawParent: src };
        obj[k] = fSchema.derive
          ? fSchema.derive(obj, src, nextCtx)
          : normalizeFromSchema(fSchema, src[k], nextCtx);
      });
      if (typeof schema.postNormalize === 'function') {
        const res = schema.postNormalize(obj, src, ctx);
        if (res !== undefined) return res;
      }
      return obj;
    }
    default:
      return raw;
  }
}

export function validateFromSchema(schema, val, path, errors, ctx = {}) {
  if (!schema || typeof schema !== 'object') return;
  const label = path || 'root';
  switch (schema.type) {
    case 'literal':
      if (val !== schema.value) errors.push(`${label}: harus bernilai ${JSON.stringify(schema.value)}.`);
      return;
    case 'boolean':
      if (typeof val !== 'boolean') errors.push(`${label}: harus bertipe boolean.`);
      return;
    case 'string':
      if (typeof val !== 'string') {
        errors.push(`${label}: harus bertipe string.`);
      } else if (schema.nonEmpty && !val.trim()) {
        errors.push(`${label}: string tidak boleh kosong.`);
      } else if (schema.pattern && !schema.pattern.test(val)) {
        errors.push(`${label}: ${schema.patternMsg || 'format string tidak valid.'}`);
      }
      return;
    case 'int':
    case 'float': {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        errors.push(`${label}: harus berupa angka yang valid.`);
        return;
      }
      if (schema.type === 'int' && !Number.isInteger(val)) {
        errors.push(`${label}: harus berupa bilangan bulat.`);
        return;
      }
      const lo = resolveSchemaProp(schema.min, ctx);
      const hi = resolveSchemaProp(schema.max, ctx);
      if ((lo !== undefined && val < lo) || (hi !== undefined && val > hi)) {
        errors.push(`${label}: harus berada pada rentang ${lo}..${hi}.`);
        return;
      }
      if (Array.isArray(schema.enum) && !schema.enum.includes(val)) {
        errors.push(`${label}: harus bernilai ${schema.enum.join(' atau ')}.`);
      }
      return;
    }
    case 'enum': {
      const allowed = Array.isArray(schema.acceptedAliases)
        ? [...schema.values, ...schema.acceptedAliases]
        : schema.values;
      if (!allowed.includes(val)) {
        errors.push(`${label}: nilai tidak valid.`);
      }
      return;
    }
    case 'nullable':
      if (val === null) return;
      validateFromSchema(schema.inner, val, path, errors, ctx);
      return;
    case 'array': {
      if (!Array.isArray(val)) {
        errors.push(`${label}: harus berupa array.`);
        return;
      }
      if (schema.minLength !== undefined && val.length < schema.minLength) {
        errors.push(`${label}: minimal harus memiliki ${schema.minLength} elemen.`);
      }
      if (schema.maxLength !== undefined && val.length > schema.maxLength) {
        errors.push(`${label}: maksimal boleh memiliki ${schema.maxLength} elemen.`);
      }
      val.forEach((item, idx) => {
        validateFromSchema(schema.itemSchema, item, `${label}[${idx}]`, errors, ctx);
      });
      if (schema.unique && new Set(val).size !== val.length) {
        errors.push(`${label}: elemen tidak boleh duplikat.`);
      }
      if (typeof schema.uniqueBy === 'function') {
        const seen = new Set();
        val.forEach((item) => {
          const key = schema.uniqueBy(item);
          if (key === undefined || key === null) return;
          if (seen.has(key)) errors.push(`${label} (${key}): duplikasi ${schema.uniqueByLabel || 'id'}.`);
          else seen.add(key);
        });
      }
      if (typeof schema.validate === 'function') {
        schema.validate(val, label, errors, ctx);
      }
      return;
    }
    case 'record': {
      if (!isPlainSchemaObject(val)) {
        errors.push(`${label}: harus berupa objek.`);
        return;
      }
      const keys = Object.keys(val);
      if (schema.nonEmpty && keys.length === 0) {
        errors.push(`${label}: harus berupa objek tidak kosong.`);
        return;
      }
      const allowed = Array.isArray(schema.allowedKeys) ? schema.allowedKeys : schema.keys;
      if (Array.isArray(allowed)) {
        keys.forEach((k) => {
          if (!allowed.includes(k)) errors.push(`${label}.${k}: kunci tidak dikenal.`);
        });
      }
      keys.forEach((k) => {
        if (!Array.isArray(allowed) || allowed.includes(k)) {
          validateFromSchema(schema.valueSchema, val[k], `${label}.${k}`, errors, { ...ctx, key: k, parent: val, rawParent: val });
        }
      });
      if (typeof schema.validate === 'function') {
        schema.validate(val, label, errors, ctx);
      }
      return;
    }
    case 'union': {
      if (!isPlainSchemaObject(val)) {
        errors.push(`${label}: harus berupa objek.`);
        return;
      }
      const tag = val[schema.discriminator];
      const variant = (typeof tag === 'string' && schema.variants[tag]) ? schema.variants[tag] : null;
      if (!variant) {
        errors.push(`${label}.${schema.discriminator}: nilai tidak valid.`);
        return;
      }
      validateFromSchema(variant, val, path, errors, ctx);
      return;
    }
    case 'object': {
      if (!isPlainSchemaObject(val)) {
        errors.push(`${label}: harus berupa objek.`);
        return;
      }
      const keys = Object.keys(val);
      if (schema.nonEmpty && keys.length === 0) {
        errors.push(`${label}: harus berupa objek tidak kosong.`);
        return;
      }
      if (schema.unknownKeys === 'reject') {
        keys.forEach((k) => {
          if (!Object.prototype.hasOwnProperty.call(schema.fields, k)) {
            errors.push(`${label}: kunci tidak dikenal (${k}).`);
          }
        });
      }
      const reqList = Array.isArray(schema.required) ? schema.required : [];
      Object.entries(schema.fields).forEach(([k, fSchema]) => {
        const fPath = path ? `${path}.${k}` : k;
        const isReq = fSchema.required === true || reqList.includes(k);
        if (val[k] === undefined) {
          if (isReq) errors.push(`${fPath}: wajib diisi.`);
        } else {
          validateFromSchema(fSchema, val[k], fPath, errors, { ...ctx, parent: val, rawParent: val });
        }
      });
      if (typeof schema.validate === 'function') {
        schema.validate(val, label, errors, ctx);
      }
      return;
    }
    default:
      return;
  }
}

export const ANCHOR_SCHEMA = {
  type: 'union',
  discriminator: 'type',
  defaultVariant: 'fixed',
  variants: {
    fixed: {
      type: 'object',
      unknownKeys: 'reject',
      required: ['type', 'time'],
      fields: {
        type: { type: 'literal', value: 'fixed', default: 'fixed' },
        time: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'harus berformat HH:MM.', default: '09:00' }
      }
    },
    prayer: {
      type: 'object',
      unknownKeys: 'reject',
      required: ['type', 'prayer'],
      fields: {
        type: { type: 'literal', value: 'prayer', default: 'prayer' },
        prayer: { type: 'enum', values: PRAYER_NAMES, default: 'dzuhur' },
        offsetMins: { type: 'int', min: -120, max: 240, default: 0 }
      }
    },
    after_block: {
      type: 'object',
      unknownKeys: 'reject',
      required: ['type', 'blockId'],
      fields: {
        type: { type: 'literal', value: 'after_block', default: 'after_block' },
        blockId: { type: 'string', nonEmpty: true, trim: true, default: 'primary_hifz' },
        offsetMins: { type: 'int', min: 0, max: 240, default: 10 }
      }
    }
  }
};

export const SCHEDULE_BLOCK_SCHEMA = {
  type: 'object',
  unknownKeys: 'reject',
  required: ['id', 'title', 'anchor'],
  fields: {
    id: { type: 'string', nonEmpty: true, trim: true, default: () => `blk_${Math.random().toString(36).slice(2, 8)}` },
    title: { type: 'string', nonEmpty: true, trim: true, default: 'Aktivitas Tanpa Judul' },
    protocol: { type: 'string', default: '' },
    anchor: ANCHOR_SCHEMA,
    windowMins: { type: 'int', min: 5, max: 480, fallbackIfNonPositive: true, default: 30 },
    durationMins: {
      type: 'int',
      min: 1,
      max: (obj) => (hasFiniteNumber(obj.windowMins) ? Number(obj.windowMins) : 480),
      fallbackIfNonPositive: true,
      default: (obj) => obj.windowMins
    },
    isCommute: { type: 'boolean', default: false },
    isFlexible: {
      type: 'boolean',
      default: false,
      derive: (obj, raw) => (obj.isCommute ? false : (typeof raw.isFlexible === 'boolean' ? raw.isFlexible : false))
    },
    conflictPolicy: {
      type: 'enum',
      values: CONFLICT_POLICIES,
      default: 'strict',
      derive: (obj, raw) => (
        obj.isCommute
          ? 'strict'
          : (CONFLICT_POLICIES.includes(raw.conflictPolicy) ? raw.conflictPolicy : (obj.isFlexible ? 'shift' : 'strict'))
      )
    },
    startGated: {
      type: 'boolean',
      default: false,
      derive: (obj, raw) => (
        obj.isCommute
          ? false
          : (typeof raw.startGated === 'boolean' ? raw.startGated : obj.isFlexible)
      )
    },
    includeHifzTarget: {
      type: 'boolean',
      default: false,
      derive: (obj, raw) => (obj.isCommute ? false : Boolean(raw.includeHifzTarget))
    },
    layer: {
      type: 'string',
      default: (_obj, raw, ctx) => (raw && raw.layer) || (ctx && ctx.fallbackLayer) || 'custom'
    }
  }
};

export const CUSTOM_ROUTINE_SCHEMA = {
  type: 'object',
  unknownKeys: 'reject',
  required: ['id', 'title', 'anchor'],
  fields: {
    ...SCHEDULE_BLOCK_SCHEMA.fields,
    layer: { type: 'literal', value: 'custom', default: 'custom' },
    daysOfWeek: {
      type: 'array',
      minLength: 1,
      unique: true,
      itemSchema: { type: 'int', min: 0, max: 6 },
      default: () => [0, 1, 2, 3, 4, 5, 6],
      customNormalize: (raw) => {
        if (!Array.isArray(raw)) return [0, 1, 2, 3, 4, 5, 6];
        const days = raw.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
        return days.length ? Array.from(new Set(days)).sort() : [0, 1, 2, 3, 4, 5, 6];
      }
    },
    enabled: { type: 'boolean', strictBooleanFallback: true, default: true }
  }
};

export const ROUTINE_PROFILE_ENTRY_SCHEMA = {
  type: 'object',
  unknownKeys: 'reject',
  required: ['customRoutines'],
  fields: {
    name: {
      type: 'string',
      nonEmpty: true,
      trim: true,
      default: (_obj, _raw, ctx) => `Profil ${(ctx && ctx.profileIndex !== undefined ? ctx.profileIndex : 0) + 1}`
    },
    customRoutines: {
      type: 'array',
      itemSchema: CUSTOM_ROUTINE_SCHEMA,
      uniqueBy: (r) => (r && typeof r.id === 'string' && r.id.trim() ? r.id.trim() : undefined),
      uniqueByLabel: 'id aktivitas',
      default: () => []
    }
  }
};

export const ROUTINE_PROFILES_SCHEMA = {
  type: 'record',
  allowedKeys: ROUTINE_PROFILE_IDS,
  nonEmpty: true,
  valueSchema: ROUTINE_PROFILE_ENTRY_SCHEMA,
  customNormalize: (rawProfiles, ctx) => {
    const activeId = (ctx && ROUTINE_PROFILE_IDS.includes(ctx.activeId)) ? ctx.activeId : 'profile_1';
    const fallbackActiveRoutines = (ctx && Array.isArray(ctx.fallbackActiveRoutines))
      ? ctx.fallbackActiveRoutines
      : DEFAULT_CUSTOM_ROUTINES;
    const normList = (arr) => (arr || []).map((r) => normalizeFromSchema(CUSTOM_ROUTINE_SCHEMA, r));
    const defaults = {
      profile_1: { name: 'Profil 1', customRoutines: normList(ctx && ctx.initialProfile1Routines !== undefined ? ctx.initialProfile1Routines : fallbackActiveRoutines) },
      profile_2: { name: 'Profil 2', customRoutines: [] },
      profile_3: { name: 'Profil 3', customRoutines: [] }
    };
    if (!isPlainSchemaObject(rawProfiles)) return defaults;
    const out = {};
    ROUTINE_PROFILE_IDS.forEach((pid, idx) => {
      const rawP = rawProfiles[pid];
      if (isPlainSchemaObject(rawP) && Array.isArray(rawP.customRoutines)) {
        out[pid] = normalizeFromSchema(ROUTINE_PROFILE_ENTRY_SCHEMA, rawP, { profileIndex: idx });
      } else if (pid === activeId && Array.isArray(fallbackActiveRoutines)) {
        out[pid] = { name: `Profil ${idx + 1}`, customRoutines: normList(fallbackActiveRoutines) };
      } else {
        out[pid] = defaults[pid];
      }
    });
    return out;
  }
};

export const TARGET_RANGE_SCHEMA = {
  type: 'object',
  unknownKeys: 'reject',
  required: ['startPage', 'endPage'],
  fields: {
    targetJuz: { type: 'int', min: 0, max: 30, default: 0 },
    startPage: { type: 'int', min: 1, max: 604, default: 1 },
    endPage: {
      type: 'int',
      min: (obj) => (hasFiniteNumber(obj.startPage) ? Math.max(1, Math.min(604, Math.round(Number(obj.startPage)))) : 1),
      max: 604,
      default: 604
    },
    startSurah: { type: 'int', min: 1, max: 114, default: 1 },
    startAyah: {
      type: 'int',
      min: 1,
      max: (obj) => {
        const s = hasFiniteNumber(obj.startSurah) ? Math.max(1, Math.min(114, Math.round(Number(obj.startSurah)))) : 1;
        return getSurahByNumber(s).ayahs;
      },
      default: 1
    },
    endSurah: { type: 'int', min: 1, max: 114, default: 114 },
    endAyah: {
      type: 'int',
      min: 1,
      max: (obj) => {
        const s = hasFiniteNumber(obj.endSurah) ? Math.max(1, Math.min(114, Math.round(Number(obj.endSurah)))) : 114;
        return getSurahByNumber(s).ayahs;
      },
      default: 6
    }
  },
  customNormalize: (raw) => {
    const src = isPlainSchemaObject(raw) ? raw : {};
    const toFiniteNum = (v) => (hasFiniteNumber(v) ? Number(v) : null);
    const isPosNum = (v) => {
      const n = toFiniteNum(v);
      return n !== null && n >= 1;
    };
    const cmpAyah = (s1, a1, s2, a2) => (s1 < s2 || (s1 === s2 && a1 < a2) ? -1 : (s1 > s2 || (s1 === s2 && a1 > a2) ? 1 : 0));

    const hasExplicitRS = isPosNum(src.startPage);
    const hasExplicitRE = isPosNum(src.endPage);
    const hasExplicitTS = isPosNum(src.startSurah);
    const hasExplicitTE = isPosNum(src.endSurah);

    let startSurah = hasExplicitTS ? Math.max(1, Math.min(114, Math.round(toFiniteNum(src.startSurah)))) : 1;
    let startAyah = 1;
    if (hasExplicitTS) {
      const rawSA = toFiniteNum(src.startAyah);
      const maxSA = getSurahByNumber(startSurah).ayahs;
      startAyah = Math.max(1, Math.min(maxSA, (rawSA !== null && rawSA >= 1) ? Math.round(rawSA) : 1));
    }

    let endSurah = hasExplicitTE ? Math.max(1, Math.min(114, Math.round(toFiniteNum(src.endSurah)))) : 114;
    let endAyah = 6;
    if (hasExplicitTE) {
      const rawEA = toFiniteNum(src.endAyah);
      const maxEA = getSurahByNumber(endSurah).ayahs;
      endAyah = Math.max(1, Math.min(maxEA, (rawEA !== null && rawEA >= 1) ? Math.round(rawEA) : maxEA));
    }

    const inferredRS = (!hasExplicitRS && hasExplicitTS)
      ? estimatePageForSurahAyah(startSurah, startAyah)
      : (hasExplicitRS ? toFiniteNum(src.startPage) : 1);
    const startPage = Math.max(1, Math.min(604, Math.round(inferredRS)));
    const inferredRE = (!hasExplicitRE && hasExplicitTE)
      ? estimatePageForSurahAyah(endSurah, endAyah)
      : (hasExplicitRE ? toFiniteNum(src.endPage) : 604);
    const endPage = Math.max(startPage, Math.min(604, Math.round(inferredRE)));

    if (!hasExplicitTS) {
      const edgeS = getPageEdgeAyah(startPage, 'start');
      startSurah = edgeS.s;
      startAyah = edgeS.a;
    }
    if (!hasExplicitTE) {
      const edgeE = getPageEdgeAyah(endPage, 'end');
      endSurah = edgeE.s;
      endAyah = edgeE.a;
    }
    if (cmpAyah(startSurah, startAyah, endSurah, endAyah) > 0) {
      startSurah = endSurah;
      startAyah = endAyah;
    }

    const targetJuz = Math.max(0, Math.min(30, Math.round(toFiniteNum(src.targetJuz) || 0)));
    return { targetJuz, startPage, endPage, startSurah, startAyah, endSurah, endAyah };
  },
  validate: (val, path, errors) => {
    const validSurah = (s) => typeof s === 'number' && Number.isInteger(s) && s >= 1 && s <= 114;
    if (validSurah(val.startSurah) && validSurah(val.endSurah)) {
      const sA = typeof val.startAyah === 'number' && Number.isInteger(val.startAyah) ? val.startAyah : 1;
      const eA = typeof val.endAyah === 'number' && Number.isInteger(val.endAyah) ? val.endAyah : getSurahByNumber(val.endSurah).ayahs;
      if (sA >= 1 && sA <= getSurahByNumber(val.startSurah).ayahs
          && eA >= 1 && eA <= getSurahByNumber(val.endSurah).ayahs
          && getCumulativeAyahIndex(val.startSurah, sA) > getCumulativeAyahIndex(val.endSurah, eA)) {
        errors.push(`${path}: batas awal ayat melebihi batas akhir ayat.`);
      }
    }
  }
};

export const TARGET_CONFIG_SCHEMA = {
  type: 'object',
  fields: {
    sabaqMode: {
      type: 'enum',
      values: SABAQ_MODES,
      default: 'half_page',
      customNormalize: (raw, ctx) => {
        const src = (ctx && ctx.rawParent) || {};
        const modeVal = raw !== undefined ? raw : src.mode;
        return SABAQ_MODES.includes(modeVal) ? modeVal : 'half_page';
      }
    },
    targetRange: {
      ...TARGET_RANGE_SCHEMA,
      customNormalize: (raw, ctx) => {
        const src = (ctx && ctx.rawParent) || {};
        return TARGET_RANGE_SCHEMA.customNormalize(raw ? raw : src);
      }
    },
    pagesPerDay: { type: 'int', min: 1, max: 20, fallbackIfZero: true, default: 2 },
    ayahsPerDay: { type: 'int', min: 1, max: 150, fallbackIfZero: true, default: 10 },
    sundayNewSabaq: { type: 'boolean', default: false }
  }
};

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
      validate: (val, path, errors) => {
        if (!normalizeFromSchema(MEMORIZED_UNIT_SCHEMA, val)) {
          errors.push(`${path}: unit baris kanonik tidak valid.`);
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
  customNormalize: (raw) => {
    if (!isPlainSchemaObject(raw)) return null;
    const maxGlobalLine = getMaxGlobalLine();
    const isManzil = raw.status === 'manzil' || (hasFiniteNumber(raw.sabqiPasses) && Number(raw.sabqiPasses) >= 7);
    const status = isManzil ? 'manzil' : 'sabqi';
    const sabqiPasses = isManzil
      ? 7
      : (hasFiniteNumber(raw.sabqiPasses) ? Math.max(0, Math.min(6, Math.round(Number(raw.sabqiPasses)))) : 0);

    if (raw.kind === 'line') {
      if (!hasFiniteNumber(raw.startLineIdx) || !hasFiniteNumber(raw.endLineIdx)) return null;
      let sIdx = Math.max(0, Math.min(maxGlobalLine, Math.round(Number(raw.startLineIdx))));
      let eIdx = Math.max(0, Math.min(maxGlobalLine, Math.round(Number(raw.endLineIdx))));
      if (sIdx > eIdx) return null;

      const p1L1 = fromGlobalLineIndex(sIdx);
      const b1 = getStaticPageLineBounds(p1L1.page);
      if (p1L1.line < b1.firstAyahLine) {
        sIdx = toGlobalLineIndex(p1L1.page, b1.firstAyahLine);
      }
      const p2L2 = fromGlobalLineIndex(eIdx);
      const b2 = getStaticPageLineBounds(p2L2.page);
      if (p2L2.line < b2.firstAyahLine) {
        if (p2L2.page <= 1) return null;
        const prevB = getStaticPageLineBounds(p2L2.page - 1);
        eIdx = toGlobalLineIndex(p2L2.page - 1, prevB.totalLines);
      }
      if (sIdx > eIdx) return null;

      const normStart = fromGlobalLineIndex(sIdx);
      const normEnd = fromGlobalLineIndex(eIdx);
      let unitMode = LINE_UNIT_MODES.includes(raw.unitMode) ? raw.unitMode : null;
      if (!unitMode) {
        if (normEnd.page > normStart.page) {
          unitMode = 'multi_page';
        } else {
          const sb = getStaticPageLineBounds(normStart.page);
          if (normStart.line <= sb.firstAyahLine && normEnd.line >= sb.totalLines) unitMode = 'one_page';
          else if ((normEnd.line - normStart.line + 1) >= 6) unitMode = 'half_page';
          else unitMode = 'quarter_page';
        }
      }
      return { kind: 'line', startLineIdx: sIdx, endLineIdx: eIdx, status, sabqiPasses, unitMode };
    }

    if (raw.kind === 'ayah') {
      if (!hasFiniteNumber(raw.startCum) || !hasFiniteNumber(raw.endCum)) return null;
      const sCum = Math.max(0, Math.min(6235, Math.round(Number(raw.startCum))));
      const eCum = Math.max(0, Math.min(6235, Math.round(Number(raw.endCum))));
      if (sCum > eCum) return null;
      return { kind: 'ayah', startCum: sCum, endCum: eCum, status, sabqiPasses };
    }

    return null;
  }
};

export function subtractSchemaUnitCoverage(existingUnits, candidate) {
  if (!candidate) return [];
  const lineRangesClaimed = [];
  const ayahRangesClaimed = [];
  (existingUnits || []).forEach((u) => {
    getSchemaUnitLineRanges(u, 1, 604).forEach((r) => lineRangesClaimed.push(r));
    getSchemaUnitAyahRanges(u, 0, 6235).forEach((r) => ayahRangesClaimed.push(r));
  });

  if (candidate.kind === 'line') {
    let rem = [[candidate.startLineIdx, candidate.endLineIdx]];
    lineRangesClaimed.forEach(([s, e]) => {
      rem = rem.flatMap((pair) => {
        if (e < pair[0] || s > pair[1]) return [pair];
        const parts = [];
        if (pair[0] < s) parts.push([pair[0], s - 1]);
        if (e < pair[1]) parts.push([e + 1, pair[1]]);
        return parts;
      });
    });
    return rem
      .map(([s, e]) => {
        const sP = fromGlobalLineIndex(s);
        const eP = fromGlobalLineIndex(e);
        const partialClip = (s !== candidate.startLineIdx || e !== candidate.endLineIdx) && sP.page === eP.page;
        const unitMode = partialClip && (candidate.unitMode === 'one_page' || candidate.unitMode === 'multi_page')
          ? 'quarter_page'
          : candidate.unitMode;
        return normalizeFromSchema(MEMORIZED_UNIT_SCHEMA, {
          kind: 'line',
          startLineIdx: s,
          endLineIdx: e,
          status: candidate.status,
          sabqiPasses: candidate.sabqiPasses,
          unitMode
        });
      })
      .filter(Boolean);
  }

  if (candidate.kind === 'ayah') {
    let rem = [[candidate.startCum, candidate.endCum]];
    ayahRangesClaimed.forEach(([s, e]) => {
      rem = rem.flatMap((pair) => {
        if (e < pair[0] || s > pair[1]) return [pair];
        const parts = [];
        if (pair[0] < s) parts.push([pair[0], s - 1]);
        if (e < pair[1]) parts.push([e + 1, pair[1]]);
        return parts;
      });
    });
    return rem
      .map(([s, e]) => normalizeFromSchema(MEMORIZED_UNIT_SCHEMA, {
        kind: 'ayah',
        startCum: s,
        endCum: e,
        status: candidate.status,
        sabqiPasses: candidate.sabqiPasses
      }))
      .filter(Boolean);
  }
  return [];
}

export function canonicalizeMemorizedUnitList(list) {
  const rawList = Array.isArray(list) ? list : [];
  const parsed = rawList.map((item) => normalizeFromSchema(MEMORIZED_UNIT_SCHEMA, item)).filter(Boolean);
  if (!parsed.length) return [];

  const indexed = parsed.map((u, idx) => ({ u, idx }));
  indexed.sort((a, b) => (b.u.sabqiPasses - a.u.sabqiPasses) || (a.idx - b.idx));

  const nonOverlapping = [];
  indexed.forEach(({ u }) => {
    const pieces = subtractSchemaUnitCoverage(nonOverlapping, u);
    pieces.forEach((pc) => nonOverlapping.push(pc));
  });

  const mergeManzilList = (arr) => {
    const manzilLines = arr.filter((u) => u.status === 'manzil' && u.kind === 'line').sort((a, b) => a.startLineIdx - b.startLineIdx);
    const mergedLines = [];
    manzilLines.forEach((cur) => {
      const prev = mergedLines[mergedLines.length - 1];
      if (prev && areSchemaLinesContiguous(prev.endLineIdx, cur.startLineIdx)) {
        prev.endLineIdx = Math.max(prev.endLineIdx, cur.endLineIdx);
        const sP = fromGlobalLineIndex(prev.startLineIdx);
        const eP = fromGlobalLineIndex(prev.endLineIdx);
        prev.unitMode = eP.page > sP.page ? 'multi_page' : (prev.startLineIdx === cur.startLineIdx ? prev.unitMode : 'one_page');
      } else {
        mergedLines.push({ ...cur });
      }
    });

    const manzilAyahs = arr.filter((u) => u.status === 'manzil' && u.kind === 'ayah').sort((a, b) => a.startCum - b.startCum);
    const mergedAyahs = [];
    manzilAyahs.forEach((cur) => {
      const prev = mergedAyahs[mergedAyahs.length - 1];
      if (prev && cur.startCum <= prev.endCum + 1) {
        prev.endCum = Math.max(prev.endCum, cur.endCum);
      } else {
        mergedAyahs.push({ ...cur });
      }
    });

    const sabqis = arr.filter((u) => u.status === 'sabqi').map((u) => ({ ...u }));
    return [...mergedLines, ...mergedAyahs, ...sabqis];
  };

  let combined = mergeManzilList(nonOverlapping);
  const sabqis = combined.filter((u) => u.status === 'sabqi');
  if (sabqis.length > 7) {
    sabqis.sort((a, b) => {
      if (b.sabqiPasses !== a.sabqiPasses) return b.sabqiPasses - a.sabqiPasses;
      const ka = getSchemaUnitSortKey(a);
      const kb = getSchemaUnitSortKey(b);
      return ka.lineIdx - kb.lineIdx || ka.cum - kb.cum;
    });
    const excessCount = sabqis.length - 7;
    const promoteSet = new Set(sabqis.slice(0, excessCount));
    combined = mergeManzilList(combined.map((u) => (promoteSet.has(u) ? { ...u, status: 'manzil', sabqiPasses: 7 } : u)));
  }

  combined.sort((a, b) => {
    const ka = getSchemaUnitSortKey(a);
    const kb = getSchemaUnitSortKey(b);
    return ka.lineIdx - kb.lineIdx || ka.kindRank - kb.kindRank || ka.cum - kb.cum;
  });
  return combined;
}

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
      if (!isPlainSchemaObject(raw) || (raw.kind !== 'line' && raw.kind !== 'ayah') || !hasFiniteNumber(raw.pos)) {
        return null;
      }
      const maxPos = raw.kind === 'ayah' ? 6235 : 9045;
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
      if (!isPlainSchemaObject(raw) || (raw.kind !== 'page' && raw.kind !== 'juz') || !hasFiniteNumber(raw.value)) {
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
    subuh: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', default: DEFAULT_MANUAL_PRAYER_TIMES.subuh },
    dzuhur: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', default: DEFAULT_MANUAL_PRAYER_TIMES.dzuhur },
    ashar: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', default: DEFAULT_MANUAL_PRAYER_TIMES.ashar },
    maghrib: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', default: DEFAULT_MANUAL_PRAYER_TIMES.maghrib },
    isya: { type: 'string', pattern: SCHEMA_HHMM_RE, patternMsg: 'format jam harus HH:MM.', default: DEFAULT_MANUAL_PRAYER_TIMES.isya }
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
    const src = isPlainSchemaObject(raw) ? raw : {};
    const lat = Number(src.lat);
    const lon = Number(src.lon);
    const safeLat = (hasFiniteNumber(src.lat) && Math.abs(lat) <= 90) ? lat : -6.9175;
    const safeLon = (hasFiniteNumber(src.lon) && Math.abs(lon) <= 180) ? lon : 107.6191;
    const rawTz = src.tzOffsetHours;
    const tzOffsetHours = (typeof rawTz === 'number' && Number.isFinite(rawTz) && Math.abs(rawTz) <= 14)
      ? rawTz
      : Math.round(safeLon / 15);
    return {
      ...src,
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
    alarmFired: { type: 'boolean', default: false }
  }
};

export const UNDO_ITEM_SCHEMA = {
  type: 'object',
  fields: {
    type: { type: 'string', nonEmpty: true }
  }
};

export const STATE_FIELDS = {
  schemaVersion: { type: 'literal', value: SCHEMA_VERSION, default: SCHEMA_VERSION },
  hifzEnabled: { type: 'boolean', default: false },
  hifzPhase: { type: 'enum', values: [3, 4], default: 3 },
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
    customNormalize: (raw) => canonicalizeMemorizedUnitList(raw),
    validate: (val, path, errors, ctx) => {
      let sabqiCount = 0;
      const parsedUnits = [];
      val.forEach((item) => {
        if (item && item.status === 'sabqi') sabqiCount += 1;
        const normU = normalizeFromSchema(MEMORIZED_UNIT_SCHEMA, item);
        if (normU) parsedUnits.push(normU);
      });
      if (sabqiCount > 7) {
        errors.push(`${path} maksimal memuat 7 entri status sabqi.`);
      }
      if (errors.length === 0 && parsedUnits.length > 0) {
        let outOfOrder = false;
        for (let i = 1; i < parsedUnits.length; i += 1) {
          const ka = getSchemaUnitSortKey(parsedUnits[i - 1]);
          const kb = getSchemaUnitSortKey(parsedUnits[i]);
          if (kb.lineIdx < ka.lineIdx || (kb.lineIdx === ka.lineIdx && kb.kindRank < ka.kindRank)) {
            errors.push(`${path} harus berurutan menaik.`);
            outOfOrder = true;
            break;
          }
        }
        if (!outOfOrder) {
          const normalized = canonicalizeMemorizedUnitList(parsedUnits);
          const unitsModified = normalized.length !== parsedUnits.length
            || normalized.some((nu, i) => {
              const pu = parsedUnits[i];
              return !pu || nu.kind !== pu.kind || nu.status !== pu.status || nu.sabqiPasses !== pu.sabqiPasses
                || nu.startLineIdx !== pu.startLineIdx || nu.endLineIdx !== pu.endLineIdx
                || nu.startCum !== pu.startCum || nu.endCum !== pu.endCum;
            });
          if (unitsModified) {
            errors.push(`${path} tidak boleh tumpang tindih atau belum tergabung.`);
          }
        }
        const rawTr = ctx && ctx.parent && ctx.parent.targetRange;
        if (errors.length === 0 && isPlainSchemaObject(rawTr)) {
          const normTr = normalizeFromSchema(TARGET_RANGE_SCHEMA, rawTr);
          let inRangeSabqiCount;
          if (ctx && typeof ctx.getSabqiUnits === 'function') {
            inRangeSabqiCount = ctx.getSabqiUnits(parsedUnits, normTr).length;
          } else {
            const rStartC = getCumulativeAyahIndex(normTr.startSurah, normTr.startAyah);
            const rEndC = getCumulativeAyahIndex(normTr.endSurah, normTr.endAyah);
            inRangeSabqiCount = parsedUnits.filter((u) => {
              if (u.status !== 'sabqi') return false;
              if (u.kind === 'line') return getSchemaUnitLineRanges(u, normTr.startPage, normTr.endPage).length > 0;
              return getSchemaUnitAyahRanges(u, rStartC, rEndC).length > 0;
            }).length;
          }
          if (inRangeSabqiCount !== sabqiCount) {
            errors.push(`${path} (sabqi) berada di luar targetRange.`);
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
    customNormalize: (raw) => parsePriorJuzTokens(raw)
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
    default: () => DEFAULT_CUSTOM_ROUTINES.map((r) => normalizeFromSchema(CUSTOM_ROUTINE_SCHEMA, JSON.parse(JSON.stringify(r))))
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
      if (!isPlainSchemaObject(raw)) return {};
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
      .filter((item) => isPlainSchemaObject(item) && typeof item.type === 'string')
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
  'gateResultToday',
  'gateAdvancedDate',
  'blockTimers',
  'undoStack',
  'timerAlarmEnabled',
  'themePreference',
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
    const src = isPlainSchemaObject(raw) ? raw : {};
    const next = { ...obj };

    if (!src.sabaqMode && src.mode && SABAQ_MODES.includes(src.mode)) {
      next.sabaqMode = src.mode;
    }

    const activeStepTimer = next.blockTimers[`primary_hifz_step_${next.primarySubStep}`];
    if (activeStepTimer && !next.blockTimers[PRIMARY_HIFZ_WINDOW_KEY]) {
      next.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] = {
        startedAtMs: Number(activeStepTimer.startedAtMs),
        durSecs: PRIMARY_HIFZ_WINDOW_SECS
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
        themePreference: STATE_FIELDS.themePreference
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
    }
  },
  validate: (val, _path, errors) => {
    if (val.customRoutines === undefined && val.routineProfiles === undefined
        && val.hifzProgress === undefined && val.prayerSettings === undefined) {
      errors.push('File JSON tidak memuat data profil aktivitas, rutinitas, atau progres Hifz.');
    }
    if (val.activeRoutineProfileId !== undefined && isPlainSchemaObject(val.routineProfiles)
        && ROUTINE_PROFILE_IDS.includes(val.activeRoutineProfileId)
        && !Object.prototype.hasOwnProperty.call(val.routineProfiles, val.activeRoutineProfileId)) {
      errors.push(`routineProfiles harus memuat profil aktif ${val.activeRoutineProfileId}.`);
    }
  }
};

export function createDefaultState() {
  return createDefaultFromSchema(STATE_SCHEMA);
}

export function normalizeState(raw) {
  const src = isPlainSchemaObject(raw) ? raw : {};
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
    prayerSettings: {}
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
  return bundle;
}

export function validateAndParseBundle(bundle, opts = {}) {
  if (!isPlainSchemaObject(bundle)) {
    return { ok: false, errors: ['Bundel JSON tidak valid: diharapkan objek JSON.'], statePatch: null };
  }
  if (typeof bundle.schemaVersion !== 'number' || bundle.schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, errors: [`Versi skema JSON tidak didukung (wajib v${SCHEMA_VERSION}).`], statePatch: null };
  }

  const errors = [];
  validateFromSchema(BUNDLE_SCHEMA, bundle, '', errors, opts);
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

  return { ok: true, errors: [], statePatch };
}