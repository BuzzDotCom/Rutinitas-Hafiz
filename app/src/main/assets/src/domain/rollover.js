import { getLocalDateString } from '../lib/time.js';
import { SCHEMA_VERSION, MAX_UNDO_STACK, PRIMARY_HIFZ_WINDOW_KEY, PRIMARY_HIFZ_WINDOW_SECS, ROUTINE_PROFILE_IDS, PRAYER_METHODS } from '../state/constants.js';
import { normalizeCustomRoutine, getDefaultRoutineProfiles, normalizeRoutineProfilesMap, cloneDefaultCustomRoutines } from './routine-model.js';
import { parsePriorJuzList, getDefaultTargetConfig, normalizeTargetConfig, normalizeMemorizedUnits, hasFiniteNumber } from './sabaq-engine.js';
import { getSabqiUnits, finalizeTargetJuzGraduationIfDrained, graduateAgedSabqiUnits } from './sabqi-engine.js';
import { resolveAutoHifzPhase, getActiveLVPace, getLVManzilContext, getManzilPageCursor, alignLVManzilCursor, advanceLowVolumeManzilCursor, getHighVolumeMemorizedJuzList, getHVContext, advanceHighVolumeManzilCursor, normalizeManzilCursor } from './manzil-engine.js';
import { getDailyManzilStatus } from './schedule-engine.js';

export function reconcileGateLogged(state, now = new Date()) {
  if (state && state.gateAdvancedDate === getLocalDateString(now)) {
    const existing = Array.isArray(state.completedBlocksToday) ? state.completedBlocksToday : [];
    const hasGate = existing.includes('presleep_gate');
    const nextGateResult = state.gateResultToday || 'passed';
    if (hasGate && state.gateResultToday === nextGateResult && Array.isArray(state.completedBlocksToday)) {
      return state;
    }
    return {
      ...state,
      completedBlocksToday: hasGate ? existing : [...existing, 'presleep_gate'],
      gateResultToday: nextGateResult
    };
  }
  return state;
}

export function syncManzilAndCursorState(state) {
  if (!state) return state;
  const cfg = normalizeTargetConfig(state);
  const memorizedUnits = normalizeMemorizedUnits(state.memorizedUnits);
  const next = {
    ...state,
    sabaqMode: cfg.sabaqMode,
    targetRange: cfg.targetRange,
    pagesPerDay: cfg.pagesPerDay,
    ayahsPerDay: cfg.ayahsPerDay,
    sundayNewSabaq: cfg.sundayNewSabaq,
    memorizedUnits
  };
  const hifzPhase = resolveAutoHifzPhase(next);
  const manzilCursor = normalizeManzilCursor({ ...next, hifzPhase });
  return { ...next, hifzPhase, manzilCursor };
}

export function applyStoppedDayProgression(state, dateObj = new Date()) {
  if (!state) return state;
  let next = {
    ...state,
    memorizedUnits: Array.isArray(state.memorizedUnits) ? state.memorizedUnits.map((u) => ({ ...u })) : [],
    priorJuzList: Array.isArray(state.priorJuzList) ? [...state.priorJuzList] : []
  };
  const prevPhase = resolveAutoHifzPhase(next);
  const hadLVPoolBefore = prevPhase === 3 && getLVManzilContext(next).pool.length > 0;
  const prevHV = prevPhase === 4 ? getHVContext(next) : null;
  const hadHVRosterBefore = prevPhase === 4
    && getHighVolumeMemorizedJuzList(prevHV.fullPages, prevHV.partial, prevHV.priorList, prevHV.targetRange).length > 0;
  const prevSabqiCount = getSabqiUnits(next, next.targetRange).length;
  const mStatus = getDailyManzilStatus(next, dateObj);
  const dawnCompleted = Array.isArray(next.completedBlocksToday) && next.completedBlocksToday.includes('primary_hifz');
  const sabqiCanAge = !next.sabqiFailedToday && Boolean(next.sabqiDawnPassedToday || dawnCompleted);
  let autoGraduatedJuz = null;
  if (sabqiCanAge && prevSabqiCount > 0) {
    next.memorizedUnits = graduateAgedSabqiUnits(next);
    const gradRes = finalizeTargetJuzGraduationIfDrained(prevSabqiCount, next);
    next.priorJuzList = gradRes.priorJuzList;
    autoGraduatedJuz = gradRes.graduatedJuz;
  }
  next.hifzPhase = resolveAutoHifzPhase(next);
  if (!mStatus.manzilNotPassed) {
    next.phaseDay += 1;
    if (next.hifzPhase === 4) {
      if (prevPhase === 3 || !hadHVRosterBefore) {
        next.manzilCursor = normalizeManzilCursor({ ...next, manzilCursor: null });
      } else {
        next.manzilCursor = advanceHighVolumeManzilCursor(next);
      }
    } else if (!hadLVPoolBefore) {
      const lvCtx = getLVManzilContext(next);
      const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(next), getActiveLVPace(next));
      next.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
    } else {
      if (autoGraduatedJuz !== null) {
        const lvCtx = getLVManzilContext(next);
        const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(next), getActiveLVPace(next));
        next.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
      }
      next.manzilCursor = advanceLowVolumeManzilCursor(next);
    }
  } else if (next.hifzPhase === 4 && (prevPhase === 3 || !hadHVRosterBefore)) {
    next.manzilCursor = normalizeManzilCursor({ ...next, manzilCursor: null });
  } else if (next.hifzPhase === 3 && !hadLVPoolBefore) {
    const lvCtx = getLVManzilContext(next);
    const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(next), getActiveLVPace(next));
    next.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
  }
  return next;
}

export function rolloverIfNewDay(state, now = new Date()) {
  const todayStr = getLocalDateString(now);
  if (state.completedDate !== todayStr) {
    const hadStartedYesterday = (Array.isArray(state.completedBlocksToday) && state.completedBlocksToday.length > 0)
      || (Number(state.primarySubStep) > 0)
      || (state.blockTimers && Object.keys(state.blockTimers).length > 0);
    const prevGate = state.gateResultToday;
    const wasGateCompleted = Array.isArray(state.completedBlocksToday) && state.completedBlocksToday.includes('presleep_gate');
    const finishedDawn = Array.isArray(state.completedBlocksToday) && state.completedBlocksToday.includes('primary_hifz');
    const wasExplicitlyStopped = Boolean(state.manzilFailedToday || state.sabqiFailedToday || state.sabaqManualFrozen);
    const gateWasUnlogged = prevGate === null || prevGate === 'unlogged_prev' || prevGate === 'failed_prev';
    const autoFinalizeStoppedDay = Boolean(
      state.hifzEnabled && gateWasUnlogged && finishedDawn && !wasGateCompleted && wasExplicitlyStopped
    );
    let next = { ...state };
    if (autoFinalizeStoppedDay) {
      const yestDate = new Date(now.getTime() - 86400000);
      next = applyStoppedDayProgression(next, yestDate);
    }
    const wasFailedYesterday = prevGate === 'failed';
    const missedGateYesterday = !autoFinalizeStoppedDay && hadStartedYesterday && gateWasUnlogged;
    const carriedWarning = !hadStartedYesterday && (prevGate === 'unlogged_prev' || prevGate === 'failed_prev') ? prevGate : null;
    next.completedDate = todayStr;
    next.completedBlocksToday = [];
    next.blockTimers = {};
    next.primarySubStep = 0;
    if (next.sabaqManualFrozen) {
      next.sabaqFrozen = true;
      next.sabaqFrozenExternal = true;
      next.sabaqFrozenForNextDay = true;
    } else if (next.sabaqFrozen && !next.sabaqFrozenForNextDay) {
      next.sabaqFrozen = false;
      next.sabaqFrozenExternal = false;
      next.sabaqFrozenForNextDay = false;
    } else if (next.sabaqFrozen) {
      next.sabaqFrozenExternal = true;
      next.sabaqFrozenForNextDay = false;
    } else {
      next.sabaqFrozenExternal = false;
      next.sabaqFrozenForNextDay = false;
    }
    next.manzilFailedToday = false;
    next.sabqiFailedToday = false;
    next.manzilDawnPassedToday = false;
    next.manzilMaghribPassedToday = false;
    next.sabqiDawnPassedToday = false;
    next.gateResultToday = next.hifzEnabled
      ? (wasFailedYesterday ? 'failed_prev' : (missedGateYesterday ? 'unlogged_prev' : carriedWarning))
      : null;
    next.undoStack = [];
    return reconcileGateLogged(next, now);
  }
  return reconcileGateLogged(state, now);
}

export function getDefaultState() {
  const defCfg = getDefaultTargetConfig();
  const defRoutines = cloneDefaultCustomRoutines();
  return {
    schemaVersion: SCHEMA_VERSION,
    hifzEnabled: false,
    hifzPhase: 3,
    phaseDay: 1,
    sabaqMode: defCfg.sabaqMode,
    targetRange: defCfg.targetRange,
    pagesPerDay: defCfg.pagesPerDay,
    ayahsPerDay: defCfg.ayahsPerDay,
    sundayNewSabaq: defCfg.sundayNewSabaq,
    memorizedUnits: [],
    readingCursor: null,
    priorJuzList: [],
    manzilCursor: null,
    sabaqFrozen: false,
    sabaqFrozenForNextDay: false,
    sabaqFrozenExternal: false,
    sabaqManualFrozen: false,
    manzilFailedToday: false,
    sabqiFailedToday: false,
    manzilDawnPassedToday: false,
    manzilMaghribPassedToday: false,
    sabqiDawnPassedToday: false,
    lvPace: 10,
    lvMaghribEnabled: false,
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    activeRoutineProfileId: 'profile_1',
    routineProfiles: getDefaultRoutineProfiles(defRoutines),
    customRoutines: defRoutines,
    prayerSource: 'manual',
    subuhOffsetMins: 15,
    manualPrayerTimes: { ...DEFAULT_MANUAL_PRAYER_TIMES },
    gpsLocation: { lat: -6.9175, lon: 107.6191, label: 'Default Bandung', tzOffsetHours: 7, hasFix: false },
    gpsMethod: 'kemenag',
    completedDate: getLocalDateString(),
    completedBlocksToday: [],
    primarySubStep: 0,
    gateResultToday: null,
    gateAdvancedDate: null,
    blockTimers: {},
    undoStack: [],
    timerAlarmEnabled: true,
    themePreference: 'system',
    updatedAt: 0
  };
}

export function sanitizeLoadedState(rawState) {
  const defaults = getDefaultState();
  let state = { ...rawState };
  const int = (v, lo, hi, fallback) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
  };
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

  state.schemaVersion = SCHEMA_VERSION;
  state.hifzEnabled = Boolean(state.hifzEnabled);

  const cfg = normalizeTargetConfig(state);
  state.sabaqMode = cfg.sabaqMode;
  state.targetRange = cfg.targetRange;
  state.pagesPerDay = cfg.pagesPerDay;
  state.ayahsPerDay = cfg.ayahsPerDay;
  state.sundayNewSabaq = cfg.sundayNewSabaq;
  state.memorizedUnits = normalizeMemorizedUnits(state.memorizedUnits);

  if (state.readingCursor && typeof state.readingCursor === 'object'
      && (state.readingCursor.kind === 'line' || state.readingCursor.kind === 'ayah')
      && hasFiniteNumber(state.readingCursor.pos)) {
    const maxPos = state.readingCursor.kind === 'ayah' ? 6235 : 9045;
    state.readingCursor = {
      kind: state.readingCursor.kind,
      pos: Math.max(0, Math.min(maxPos, Math.round(Number(state.readingCursor.pos)))),
      completed: Boolean(state.readingCursor.completed)
    };
  } else {
    state.readingCursor = null;
  }

  state.priorJuzList = parsePriorJuzList(state.priorJuzList);
  state.phaseDay = int(state.phaseDay, 1, 9999, 1);
  state.lvMaghribEnabled = Boolean(state.lvMaghribEnabled);
  state.lvPace = (state.lvMaghribEnabled && Number(state.lvPace) === 20) ? 20 : 10;
  state.HighVolumeJuzPerDay = Number(state.HighVolumeJuzPerDay) === 2 ? 2 : 1;
  state.HighVolumeMaghribOn = state.HighVolumeJuzPerDay === 2 ? true : Boolean(state.HighVolumeMaghribOn);

  const mc = state.manzilCursor;
  if (mc && typeof mc === 'object' && (mc.kind === 'page' || mc.kind === 'juz') && hasFiniteNumber(mc.value)) {
    const v = Math.round(Number(mc.value));
    const maxV = mc.kind === 'juz' ? 31 : 604;
    state.manzilCursor = (v >= 1 && v <= maxV) ? { kind: mc.kind, value: v } : null;
  } else {
    state.manzilCursor = null;
  }
  state = syncManzilAndCursorState(state);

  state.primarySubStep = int(state.primarySubStep, 0, 2, 0);
  const nextTimers = (state.blockTimers && typeof state.blockTimers === 'object' && !Array.isArray(state.blockTimers))
    ? { ...state.blockTimers }
    : {};
  Object.keys(nextTimers).forEach((k) => {
    const t = nextTimers[k];
    if (!t || !Number.isFinite(Number(t.startedAtMs)) || !(Number(t.durSecs) > 0)) delete nextTimers[k];
  });
  const activeStepTimer = nextTimers[`primary_hifz_step_${state.primarySubStep}`];
  if (activeStepTimer && !nextTimers[PRIMARY_HIFZ_WINDOW_KEY]) {
    nextTimers[PRIMARY_HIFZ_WINDOW_KEY] = { startedAtMs: Number(activeStepTimer.startedAtMs), durSecs: PRIMARY_HIFZ_WINDOW_SECS };
  }
  state.blockTimers = nextTimers;

  if (!['manual', 'gps'].includes(state.prayerSource)) state.prayerSource = 'manual';
  if (!PRAYER_METHODS[state.gpsMethod]) state.gpsMethod = 'kemenag';
  state.subuhOffsetMins = int(state.subuhOffsetMins, 0, 120, 15);

  const gl = state.gpsLocation || {};
  const lat = Number(gl.lat), lon = Number(gl.lon);
  state.gpsLocation = {
    ...defaults.gpsLocation,
    ...gl,
    lat: Number.isFinite(lat) && gl.lat !== null && Math.abs(lat) <= 90 ? lat : defaults.gpsLocation.lat,
    lon: Number.isFinite(lon) && gl.lon !== null && Math.abs(lon) <= 180 ? lon : defaults.gpsLocation.lon,
    hasFix: Boolean(gl.hasFix)
  };
  if (typeof state.gpsLocation.tzOffsetHours !== 'number' || Math.abs(state.gpsLocation.tzOffsetHours) > 14) {
    state.gpsLocation.tzOffsetHours = Math.round(state.gpsLocation.lon / 15);
  }

  const mp = {};
  ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'].forEach((k) => {
    const v = state.manualPrayerTimes && state.manualPrayerTimes[k];
    mp[k] = (typeof v === 'string' && timeRe.test(v)) ? v : defaults.manualPrayerTimes[k];
  });
  state.manualPrayerTimes = mp;

  const activeId = ROUTINE_PROFILE_IDS.includes(state.activeRoutineProfileId) ? state.activeRoutineProfileId : 'profile_1';
  state.activeRoutineProfileId = activeId;
  const explicitCustom = Array.isArray(state.customRoutines)
    ? state.customRoutines.map(normalizeCustomRoutine)
    : cloneDefaultCustomRoutines();
  state.routineProfiles = normalizeRoutineProfilesMap(state.routineProfiles, explicitCustom, activeId);
  if (Array.isArray(state.customRoutines)) state.routineProfiles[activeId].customRoutines = explicitCustom.map(normalizeCustomRoutine);
  state.customRoutines = state.routineProfiles[activeId].customRoutines.map(normalizeCustomRoutine);

  state.completedBlocksToday = Array.isArray(state.completedBlocksToday)
    ? state.completedBlocksToday.filter((x) => typeof x === 'string')
    : [];
  if (![null, 'passed', 'failed', 'sabaq_frozen', 'unlogged_prev', 'failed_prev'].includes(state.gateResultToday)) {
    state.gateResultToday = null;
  }
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  state.manzilFailedToday = Boolean(state.manzilFailedToday);
  state.sabqiFailedToday = Boolean(state.sabqiFailedToday);
  state.manzilDawnPassedToday = Boolean(state.manzilDawnPassedToday);
  state.manzilMaghribPassedToday = Boolean(state.manzilMaghribPassedToday);
  state.sabqiDawnPassedToday = Boolean(state.sabqiDawnPassedToday);
  state.sabaqManualFrozen = Boolean(state.sabaqManualFrozen);
  state.sabaqFrozen = Boolean(state.sabaqFrozen);
  state.sabaqFrozenForNextDay = Boolean(state.sabaqFrozenForNextDay);
  if (state.sabaqManualFrozen) {
    state.sabaqFrozen = true;
    state.sabaqFrozenExternal = true;
    state.sabaqFrozenForNextDay = true;
  } else if (state.manzilFailedToday || state.sabqiFailedToday) {
    state.sabaqFrozen = true;
    state.sabaqFrozenExternal = typeof state.sabaqFrozenExternal === 'boolean' ? state.sabaqFrozenExternal : false;
  } else {
    state.sabaqFrozenExternal = typeof state.sabaqFrozenExternal === 'boolean'
      ? state.sabaqFrozenExternal
      : Boolean(state.sabaqFrozen);
  }
  if (typeof state.completedDate !== 'string' || !dateRe.test(state.completedDate)) state.completedDate = getLocalDateString();
  if (typeof state.gateAdvancedDate !== 'string' || !dateRe.test(state.gateAdvancedDate)) state.gateAdvancedDate = null;
  state.timerAlarmEnabled = state.timerAlarmEnabled !== false;
  if (!['system', 'light', 'dark'].includes(state.themePreference)) state.themePreference = 'system';
  state.updatedAt = Number(state.updatedAt) || 0;
  state.undoStack = (Array.isArray(state.undoStack) ? state.undoStack : [])
    .filter((item) => item && typeof item === 'object' && typeof item.type === 'string')
    .slice(-MAX_UNDO_STACK);
  return state;
}

export function hydrateCanonicalState(parsed) {
  const defaults = getDefaultState();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
  if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== null && Number(parsed.schemaVersion) !== SCHEMA_VERSION) {
    return defaults;
  }
  const merged = {
    ...defaults,
    ...parsed,
    schemaVersion: SCHEMA_VERSION,
    targetRange: parsed.targetRange ? { ...defaults.targetRange, ...parsed.targetRange } : defaults.targetRange,
    memorizedUnits: Array.isArray(parsed.memorizedUnits) ? parsed.memorizedUnits : defaults.memorizedUnits,
    manualPrayerTimes: { ...defaults.manualPrayerTimes, ...(parsed.manualPrayerTimes || {}) },
    gpsLocation: { ...defaults.gpsLocation, ...(parsed.gpsLocation || {}) }
  };
  return sanitizeLoadedState(merged);
}