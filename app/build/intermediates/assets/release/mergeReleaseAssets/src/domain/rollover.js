import { getLocalDateString } from '../lib/time.js';
import { SCHEMA_VERSION, MAX_UNDO_STACK, PRIMARY_HIFZ_WINDOW_KEY, PRIMARY_HIFZ_WINDOW_SECS, ROUTINE_PROFILE_IDS, PRAYER_METHODS } from '../state/constants.js';
import { appState, withAppState } from '../state/store.js';
import { normalizeCustomRoutine, getDefaultRoutineProfiles, normalizeRoutineProfilesMap, cloneDefaultCustomRoutines } from './routine-model.js';
import { parsePriorJuzList, getDefaultTargetConfig, normalizeTargetConfig, normalizeMemorizedUnits, hasFiniteNumber } from './sabaq-engine.js';
import { getSabqiUnits, finalizeTargetJuzGraduationIfDrained, graduateAgedSabqiUnits } from './sabqi-engine.js';
import { resolveAutoHifzPhase, getLVManzilContext, getManzilPageCursor, alignLVManzilCursor, advanceLowVolumeManzilCursor, getHighVolumeMemorizedJuzList, getHVContext, advanceHighVolumeManzilCursor, normalizeManzilCursor } from './manzil-engine.js';
import { getDailyManzilStatus } from './schedule-engine.js';

export function reconcileGateLogged(state, now = new Date()) {
  if (state && state.gateAdvancedDate === getLocalDateString(now)) {
    if (!Array.isArray(state.completedBlocksToday)) state.completedBlocksToday = [];
    if (!state.completedBlocksToday.includes('presleep_gate')) state.completedBlocksToday.push('presleep_gate');
    if (!state.gateResultToday) state.gateResultToday = 'passed';
  }
  return state;
}

export function syncManzilAndCursorState(targetState = appState) {
  if (!targetState) return;
  const cfg = normalizeTargetConfig(targetState);
  targetState.sabaqMode = cfg.sabaqMode;
  targetState.targetRange = cfg.targetRange;
  targetState.pagesPerDay = cfg.pagesPerDay;
  targetState.ayahsPerDay = cfg.ayahsPerDay;
  targetState.sundayNewSabaq = cfg.sundayNewSabaq;
  targetState.memorizedUnits = normalizeMemorizedUnits(targetState.memorizedUnits);
  targetState.hifzPhase = resolveAutoHifzPhase(targetState);
  normalizeManzilCursor(targetState);
}

export function applyStoppedDayProgression(targetState, dateObj = new Date()) {
  if (!targetState) return;
  withAppState(targetState, () => {
    const prevPhase = resolveAutoHifzPhase(targetState);
    const hadLVPoolBefore = prevPhase === 3 && getLVManzilContext(targetState).pool.length > 0;
    const prevHV = prevPhase === 4 ? getHVContext(targetState) : null;
    const hadHVRosterBefore = prevPhase === 4
      && getHighVolumeMemorizedJuzList(prevHV.fullPages, prevHV.partial, prevHV.priorList, prevHV.targetRange).length > 0;
    const prevSabqiCount = getSabqiUnits(targetState, targetState.targetRange).length;
    const mStatus = getDailyManzilStatus(targetState, dateObj);
    const dawnCompleted = Array.isArray(targetState.completedBlocksToday) && targetState.completedBlocksToday.includes('primary_hifz');
    const sabqiCanAge = !targetState.sabqiFailedToday && Boolean(targetState.sabqiDawnPassedToday || dawnCompleted);
    let autoGraduatedJuz = null;
    if (sabqiCanAge && prevSabqiCount > 0) {
      graduateAgedSabqiUnits(targetState);
      autoGraduatedJuz = finalizeTargetJuzGraduationIfDrained(prevSabqiCount, targetState);
    }
    targetState.hifzPhase = resolveAutoHifzPhase(targetState);
    if (!mStatus.manzilNotPassed) {
      targetState.phaseDay += 1;
      if (targetState.hifzPhase === 4) {
        if (prevPhase === 3 || !hadHVRosterBefore) {
          targetState.manzilCursor = null;
          normalizeManzilCursor(targetState);
        } else {
          advanceHighVolumeManzilCursor();
        }
      } else if (!hadLVPoolBefore) {
        const lvCtx = getLVManzilContext(targetState);
        const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(targetState));
        targetState.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
      } else {
        if (autoGraduatedJuz !== null) {
          const lvCtx = getLVManzilContext(targetState);
          const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(targetState));
          targetState.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
        }
        advanceLowVolumeManzilCursor();
      }
    } else if (targetState.hifzPhase === 4 && (prevPhase === 3 || !hadHVRosterBefore)) {
      targetState.manzilCursor = null;
      normalizeManzilCursor(targetState);
    } else if (targetState.hifzPhase === 3 && !hadLVPoolBefore) {
      const lvCtx = getLVManzilContext(targetState);
      const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(targetState));
      targetState.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
    }
  });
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
    if (autoFinalizeStoppedDay) {
      const yestDate = new Date(now.getTime() - 86400000);
      applyStoppedDayProgression(state, yestDate);
    }
    const wasFailedYesterday = prevGate === 'failed';
    const missedGateYesterday = !autoFinalizeStoppedDay && hadStartedYesterday && gateWasUnlogged;
    const carriedWarning = !hadStartedYesterday && (prevGate === 'unlogged_prev' || prevGate === 'failed_prev') ? prevGate : null;
    state.completedDate = todayStr;
    state.completedBlocksToday = [];
    state.blockTimers = {};
    state.primarySubStep = 0;
    if (state.sabaqManualFrozen) {
      state.sabaqFrozen = true;
      state.sabaqFrozenExternal = true;
      state.sabaqFrozenForNextDay = true;
    } else if (state.sabaqFrozen && !state.sabaqFrozenForNextDay) {
      state.sabaqFrozen = false;
      state.sabaqFrozenExternal = false;
      state.sabaqFrozenForNextDay = false;
    } else if (state.sabaqFrozen) {
      state.sabaqFrozenExternal = true;
      state.sabaqFrozenForNextDay = false;
    } else {
      state.sabaqFrozenExternal = false;
      state.sabaqFrozenForNextDay = false;
    }
    state.manzilFailedToday = false;
    state.sabqiFailedToday = false;
    state.manzilDawnPassedToday = false;
    state.manzilMaghribPassedToday = false;
    state.sabqiDawnPassedToday = false;
    state.gateResultToday = state.hifzEnabled
      ? (wasFailedYesterday ? 'failed_prev' : (missedGateYesterday ? 'unlogged_prev' : carriedWarning))
      : null;
    state.undoStack = [];
    reconcileGateLogged(state, now);
    return true;
  }
  reconcileGateLogged(state, now);
  return false;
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

export function sanitizeLoadedState(state) {
  const defaults = getDefaultState();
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
  syncManzilAndCursorState(state);

  state.primarySubStep = int(state.primarySubStep, 0, 2, 0);
  if (!state.blockTimers || typeof state.blockTimers !== 'object' || Array.isArray(state.blockTimers)) state.blockTimers = {};
  Object.keys(state.blockTimers).forEach((k) => {
    const t = state.blockTimers[k];
    if (!t || !Number.isFinite(Number(t.startedAtMs)) || !(Number(t.durSecs) > 0)) delete state.blockTimers[k];
  });
  const activeStepTimer = state.blockTimers[`primary_hifz_step_${state.primarySubStep}`];
  if (activeStepTimer && !state.blockTimers[PRIMARY_HIFZ_WINDOW_KEY]) {
    state.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] = { startedAtMs: Number(activeStepTimer.startedAtMs), durSecs: PRIMARY_HIFZ_WINDOW_SECS };
  }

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

  if (!Array.isArray(state.completedBlocksToday)) state.completedBlocksToday = [];
  state.completedBlocksToday = state.completedBlocksToday.filter((x) => typeof x === 'string');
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