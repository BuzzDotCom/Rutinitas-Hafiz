import { getLocalDateString } from '../lib/time.js';
import { createDefaultState, normalizeState, isCanonicalSchemaObject } from '../state/schema.js';
import { normalizeMemorizedUnits } from './interval-math.js';
import { normalizeTargetConfig } from './sabaq-engine.js';
import { getSabqiUnits, finalizeTargetJuzGraduationIfDrained, graduateAgedSabqiUnits } from './sabqi-engine.js';
import { resolveAutoHifzPhase, getActiveLVPace, getLVManzilContext, getManzilPageCursor, alignLVManzilCursor, advanceLowVolumeManzilCursor, getHighVolumeMemorizedJuzList, getHVContext, advanceHighVolumeManzilCursor, normalizeManzilCursor } from './manzil-engine.js';
import { getDailyManzilStatus } from './schedule-engine.js';
import { IBADAH_MAX_LOG_DAYS, pruneIbadahLogs } from './ibadah.js';

function pruneStateIbadahLogsIfNeeded(state, todayStr) {
  if (!state || !state.ibadahLogs || typeof state.ibadahLogs !== 'object') return state;
  const keys = Object.keys(state.ibadahLogs);
  if (keys.length === 0) return state;
  const pruned = pruneIbadahLogs(state.ibadahLogs, todayStr, IBADAH_MAX_LOG_DAYS);
  const prunedKeys = Object.keys(pruned);
  if (prunedKeys.length === keys.length) {
    let same = true;
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (!Object.prototype.hasOwnProperty.call(pruned, k)) { same = false; break; }
      const a = state.ibadahLogs[k];
      const b = pruned[k];
      if (!a || !b) { same = false; break; }
      const ap = a.p || null;
      const bp = b.p || null;
      if (Boolean(ap) !== Boolean(bp)) { same = false; break; }
      if (ap && bp) {
        const apk = Object.keys(ap);
        const bpk = Object.keys(bp);
        if (apk.length !== bpk.length || apk.some((pk) => ap[pk] !== bp[pk])) { same = false; break; }
      }
      const an = a.n || null;
      const bn = b.n || null;
      if (Boolean(an) !== Boolean(bn)) { same = false; break; }
      if (an && bn && (an.length !== bn.length || an.some((v, idx) => v !== bn[idx]))) { same = false; break; }
    }
    if (same) return state;
  }
  return { ...state, ibadahLogs: pruned };
}

export function reconcileGateLogged(state, now) {
  // Hanya rekonsiliasi gerbang evaluasi saat Mode Hafalan aktif agar peralihan ke Mode Bacaan
  // setelah Evaluasi 21:15 tidak menyuntikkan kembali 'presleep_gate' ke BOOT_ROLLOVER.
  if (!state || !state.hifzEnabled) return state;
  if (state.gateAdvancedDate === getLocalDateString(now)) {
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

export function applyStoppedDayProgression(state, dateObj) {
  if (!state) return state;
  let next = {
    ...state,
    memorizedUnits: Array.isArray(state.memorizedUnits) ? state.memorizedUnits.map((u) => ({ ...u })) : [],
    priorJuzList: Array.isArray(state.priorJuzList) ? [...state.priorJuzList] : []
  };
  const prevPhase = resolveAutoHifzPhase(next);
  const hadLVPoolBefore = prevPhase === 'low' && getLVManzilContext(next).pool.length > 0;
  const prevHV = prevPhase === 'high' ? getHVContext(next) : null;
  const hadHVRosterBefore = prevPhase === 'high'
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
    if (next.hifzPhase === 'high') {
      if (prevPhase === 'low' || !hadHVRosterBefore) {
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
  } else if (next.hifzPhase === 'high' && (prevPhase === 'low' || !hadHVRosterBefore)) {
    next.manzilCursor = normalizeManzilCursor({ ...next, manzilCursor: null });
  } else if (next.hifzPhase === 'low' && !hadLVPoolBefore) {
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
    next.ibadahLogs = pruneIbadahLogs(next.ibadahLogs, todayStr, IBADAH_MAX_LOG_DAYS);
    next.undoStack = [];
    return reconcileGateLogged(next, now);
  }
  return reconcileGateLogged(pruneStateIbadahLogsIfNeeded(state, todayStr), now);
}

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
    targetRange: parsed.targetRange ? { ...defaults.targetRange, ...parsed.targetRange } : defaults.targetRange,
    memorizedUnits: Array.isArray(parsed.memorizedUnits) ? parsed.memorizedUnits : defaults.memorizedUnits,
    manualPrayerTimes: { ...defaults.manualPrayerTimes, ...(parsed.manualPrayerTimes || {}) },
    gpsLocation: { ...defaults.gpsLocation, ...(parsed.gpsLocation || {}) }
  };
  return sanitizeLoadedState(merged);
}
