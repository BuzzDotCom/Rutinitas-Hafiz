import { getLocalDateString } from '../lib/time.js';
import {
  MAX_UNDO_STACK,
  PRIMARY_HIFZ_WINDOW_KEY,
  ROUTINE_PROFILE_IDS,
  PRAYER_METHODS,
  DEFAULT_EVAL_START_TIME,
  DEFAULT_SLEEP_START_TIME,
  DEFAULT_MANZIL_MINS,
  DEFAULT_SABQI_MINS,
  DEFAULT_SABAQ_MINS,
  DEFAULT_HIFZ_WINDOW_MINS,
  DEFAULT_READING_DURATION_MINS
} from './constants.js';
import { STATE_FIELDS, createDefaultState, normalizeState, normalizeFromSchema, validateAndParseBundle } from './schema.js';
import { fromGlobalLineIndex } from '../data/mushaf-line-map.js';
import { normalizeCustomRoutine, normalizeRoutineProfilesMap, syncActiveRoutineProfileStore, cascadeSyncAfterBlockChildren } from '../domain/routine-model.js';
import { parsePriorJuzList, normalizeMemorizedUnits, insertMemorizedUnit } from '../domain/interval-math.js';
import { normalizeTargetRange, normalizeTargetConfig, deriveActiveFrontier, describeCurrentSabaqUnit, rebuildMemorizedUnitsUpToFrontier, clipMemorizedUnitsSabqiToRange, buildReadingCursorFromFrontier } from '../domain/sabaq-engine.js';
import { getSabqiUnits, graduateAgedSabqiUnits, finalizeTargetJuzGraduationIfDrained } from '../domain/sabqi-engine.js';
import {
  resolveAutoHifzPhase,
  getActiveLVPace,
  getLVManzilContext,
  getManzilPageCursor,
  getManzilJuzCursor,
  resolveLVManzilIndex,
  getLVManzilSlice,
  alignLVManzilCursor,
  advanceLowVolumeManzilCursor,
  shiftLowVolumeManzilCursor,
  getHighVolumeMemorizedJuzList,
  getHVContext,
  getHighVolumeDailyRange,
  getHighVolumePrevCursor,
  advanceHighVolumeManzilCursor,
  normalizeManzilCursor,
  hvPace,
  getHifzPrescription,
  getPrimaryHifzWindowMins,
  getReadingDurationMins
} from '../domain/manzil-engine.js';
import { getDailyManzilStatus, getDailySabqiStatus, buildDailySchedule, getPrimaryHifzMilestoneInfo, getBlockDurationSecs, getBlockTimerKey, getCurrentOrNextBlock } from '../domain/schedule-engine.js';
import { reconcileGateLogged, syncManzilAndCursorState, applyStoppedDayProgression, rolloverIfNewDay } from '../domain/rollover.js';
import { getDefaultState, sanitizeLoadedState, hydrateCanonicalState } from './hydration.js';
import {
  IBADAH_PRAYER_KEYS,
  IBADAH_QUALITY_CODES,
  IBADAH_BOOLEAN_SUNNAH_IDS,
  IBADAH_RAWATIB_MAX,
  IBADAH_PRESET_IDS,
  IBADAH_MAX_LOG_DAYS,
  isValidDateStr,
  getDowForDateStr,
  normalizeIbadahPresets,
  normalizeIbadahLogEntry,
  pruneIbadahLogs
} from '../domain/ibadah.js';

export function pushUndo(undoStack, action) {
  if (!action || typeof action !== 'object') return Array.isArray(undoStack) ? undoStack : [];
  const base = Array.isArray(undoStack) ? undoStack : [];
  const next = [...base, action];
  return next.length > MAX_UNDO_STACK ? next.slice(-MAX_UNDO_STACK) : next;
}

function clearPrimaryHifzTimersFrom(blockTimers) {
  const nextTimers = { ...(blockTimers || {}) };
  Object.keys(nextTimers).forEach((k) => {
    if (k === PRIMARY_HIFZ_WINDOW_KEY || k.startsWith('primary_hifz_step_')) {
      delete nextTimers[k];
    }
  });
  return nextTimers;
}

function computeNextDayManzilCursor(next, prevPhase, hadLVPoolBefore, hadHVRosterBefore, autoGraduatedJuz) {
  if (next.hifzPhase === 'high') {
    if (prevPhase === 'low' || !hadHVRosterBefore) {
      return normalizeManzilCursor({ ...next, manzilCursor: null });
    }
    return advanceHighVolumeManzilCursor(next);
  }
  if (!hadLVPoolBefore) {
    const lvCtx = getLVManzilContext(next);
    const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(next), getActiveLVPace(next));
    return aligned ? { kind: 'page', value: aligned } : null;
  }
  let baseState = next;
  if (autoGraduatedJuz !== null) {
    const lvCtx = getLVManzilContext(next);
    const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(next), getActiveLVPace(next));
    baseState = { ...next, manzilCursor: aligned ? { kind: 'page', value: aligned } : null };
  }
  return advanceLowVolumeManzilCursor(baseState);
}

function reduceDawnStepPass(state, now) {
  const schedule = buildDailySchedule(state, now);
  const selection = getCurrentOrNextBlock(state, now, schedule);
  const block = selection.block;
  if (!block || selection.status !== 'ACTIVE' || !selection.timerRunning) return state;

  const nextTimers = { ...(state.blockTimers || {}) };
  const completedBase = Array.isArray(state.completedBlocksToday) ? state.completedBlocksToday : [];
  const isMaghribManzilBlock = block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil';

  if (isMaghribManzilBlock) {
    const prevTimer = nextTimers[block.id] ? { ...nextTimers[block.id] } : null;
    const prevManzilMaghribPassed = Boolean(state.manzilMaghribPassedToday);
    delete nextTimers[block.id];
    const nextCompleted = completedBase.includes(block.id) ? completedBase : [...completedBase, block.id];
    return {
      ...state,
      blockTimers: nextTimers,
      completedBlocksToday: nextCompleted,
      manzilMaghribPassedToday: true,
      undoStack: pushUndo(state.undoStack, {
        type: 'block',
        label: 'MANZIL MAGHRIB LANCAR',
        blockId: block.id,
        timerRec: prevTimer,
        prevManzilMaghribPassed
      })
    };
  }

  if (!block.isPrimaryHifz) return state;
  const prevSubStep = state.primarySubStep;
  if (prevSubStep >= 2) return state;
  const stepKey = `primary_hifz_step_${prevSubStep}`;
  const prevStepTimer = nextTimers[stepKey] ? { ...nextTimers[stepKey] } : null;
  const prevCarriedRemainingSecs = (state.hifzCarriedRemainingSecs !== null && state.hifzCarriedRemainingSecs !== undefined)
    ? state.hifzCarriedRemainingSecs
    : null;
  const milestoneInfo = getPrimaryHifzMilestoneInfo(state, now, schedule.hifz, prevSubStep);
  const startRem = prevStepTimer && Number.isFinite(Number(prevStepTimer.startRemainingSecs))
    ? Number(prevStepTimer.startRemainingSecs)
    : milestoneInfo.startRemainingSecs;
  const elapsedSecs = prevStepTimer && Number.isFinite(Number(prevStepTimer.startedAtMs))
    ? Math.max(0, Math.floor((now.getTime() - Number(prevStepTimer.startedAtMs)) / 1000))
    : 0;
  const nextCarriedRemainingSecs = Math.max(0, startRem - elapsedSecs);
  const pausedAtMs = now.getTime();
  delete nextTimers[stepKey];

  if (prevSubStep === 0) {
    const prevManzilFailed = Boolean(state.manzilFailedToday);
    const prevManzilDawnPassed = Boolean(state.manzilDawnPassedToday);
    return {
      ...state,
      blockTimers: nextTimers,
      manzilDawnPassedToday: true,
      manzilFailedToday: false,
      primarySubStep: 1,
      hifzCarriedRemainingSecs: nextCarriedRemainingSecs,
      undoStack: pushUndo(state.undoStack, {
        type: 'substep',
        label: 'MANZIL SELESAI',
        prevSubStep,
        prevManzilFailed,
        prevManzilDawnPassed,
        prevCarriedRemainingSecs,
        pausedAtMs,
        timerKey: stepKey,
        timerRec: prevStepTimer
      })
    };
  }

  const prevSabqiFailed = Boolean(state.sabqiFailedToday);
  const prevSabqiDawnPassed = Boolean(state.sabqiDawnPassedToday);
  if (schedule.hifz.totalSteps > 2) {
    return {
      ...state,
      blockTimers: nextTimers,
      sabqiDawnPassedToday: true,
      sabqiFailedToday: false,
      primarySubStep: 2,
      hifzCarriedRemainingSecs: nextCarriedRemainingSecs,
      undoStack: pushUndo(state.undoStack, {
        type: 'substep',
        label: 'SABQI SELESAI',
        prevSubStep,
        prevSabqiFailed,
        prevSabqiDawnPassed,
        prevCarriedRemainingSecs,
        pausedAtMs,
        timerKey: stepKey,
        timerRec: prevStepTimer
      })
    };
  }

  const prevWinTimer = nextTimers[PRIMARY_HIFZ_WINDOW_KEY] ? { ...nextTimers[PRIMARY_HIFZ_WINDOW_KEY] } : null;
  const clearedTimers = clearPrimaryHifzTimersFrom(nextTimers);
  const nextCompleted = completedBase.includes('primary_hifz') ? completedBase : [...completedBase, 'primary_hifz'];
  return {
    ...state,
    blockTimers: clearedTimers,
    completedBlocksToday: nextCompleted,
    sabqiDawnPassedToday: true,
    sabqiFailedToday: false,
    hifzCarriedRemainingSecs: null,
    undoStack: pushUndo(state.undoStack, {
      type: 'substep_complete',
      label: 'SABQI SELESAI',
      prevSubStep,
      prevSabqiFailed,
      prevSabqiDawnPassed,
      prevCarriedRemainingSecs,
      blockId: 'primary_hifz',
      timerKey: stepKey,
      timerRec: prevStepTimer,
      windowRec: prevWinTimer
    })
  };
}

function reduceDawnStepRepeat(state, now) {
  const schedule = buildDailySchedule(state, now);
  const selection = getCurrentOrNextBlock(state, now, schedule);
  const block = selection.block;
  if (!block || selection.status !== 'ACTIVE' || !selection.timerRunning) return state;

  const prevFrozen = Boolean(state.sabaqFrozen);
  const prevFrozenForNextDay = Boolean(state.sabaqFrozenForNextDay);
  const prevFrozenExternal = Boolean(state.sabaqFrozenExternal);
  const prevManualFrozen = Boolean(state.sabaqManualFrozen);
  const prevManzilFailed = Boolean(state.manzilFailedToday);
  const prevSabqiFailed = Boolean(state.sabqiFailedToday);
  const prevManzilDawnPassed = Boolean(state.manzilDawnPassedToday);
  const prevManzilMaghribPassed = Boolean(state.manzilMaghribPassedToday);
  const prevSabqiDawnPassed = Boolean(state.sabqiDawnPassedToday);

  const nextTimers = { ...(state.blockTimers || {}) };
  const completedBase = Array.isArray(state.completedBlocksToday) ? state.completedBlocksToday : [];
  const nextFrozenForNextDay = (!state.sabaqManualFrozen && !state.sabaqFrozenExternal)
    ? false
    : state.sabaqFrozenForNextDay;

  const isMaghribManzilBlock = block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil';
  if (isMaghribManzilBlock) {
    const prevTimer = nextTimers[block.id] ? { ...nextTimers[block.id] } : null;
    delete nextTimers[block.id];
    const nextCompleted = completedBase.includes(block.id) ? completedBase : [...completedBase, block.id];
    return {
      ...state,
      blockTimers: nextTimers,
      completedBlocksToday: nextCompleted,
      manzilMaghribPassedToday: false,
      manzilFailedToday: true,
      sabaqFrozen: true,
      sabaqFrozenForNextDay: nextFrozenForNextDay,
      undoStack: pushUndo(state.undoStack, {
        type: 'manzil_maghrib_repeat',
        label: 'ULANGI MANZIL BESOK',
        blockId: block.id,
        timerRec: prevTimer,
        prevFrozen,
        prevFrozenForNextDay,
        prevFrozenExternal,
        prevManualFrozen,
        prevManzilFailed,
        prevSabqiFailed,
        prevManzilMaghribPassed
      })
    };
  }

  if (!block.isPrimaryHifz) return state;
  const prevSubStep = state.primarySubStep;
  if (prevSubStep >= 2) return state;

  const stepKey = `primary_hifz_step_${prevSubStep}`;
  const prevStepTimer = nextTimers[stepKey] ? { ...nextTimers[stepKey] } : null;
  const prevStep2Timer = nextTimers.primary_hifz_step_2 ? { ...nextTimers.primary_hifz_step_2 } : null;
  const prevCarriedRemainingSecs = (state.hifzCarriedRemainingSecs !== null && state.hifzCarriedRemainingSecs !== undefined)
    ? state.hifzCarriedRemainingSecs
    : null;
  const milestoneInfo = getPrimaryHifzMilestoneInfo(state, now, schedule.hifz, prevSubStep);
  const startRem = prevStepTimer && Number.isFinite(Number(prevStepTimer.startRemainingSecs))
    ? Number(prevStepTimer.startRemainingSecs)
    : milestoneInfo.startRemainingSecs;
  const elapsedSecs = prevStepTimer && Number.isFinite(Number(prevStepTimer.startedAtMs))
    ? Math.max(0, Math.floor((now.getTime() - Number(prevStepTimer.startedAtMs)) / 1000))
    : 0;
  const nextCarriedRemainingSecs = Math.max(0, startRem - elapsedSecs);
  const pausedAtMs = now.getTime();

  delete nextTimers[stepKey];
  delete nextTimers.primary_hifz_step_2;

  if (prevSubStep === 0) {
    return {
      ...state,
      blockTimers: nextTimers,
      manzilDawnPassedToday: false,
      manzilFailedToday: true,
      sabaqFrozen: true,
      sabaqFrozenForNextDay: nextFrozenForNextDay,
      primarySubStep: 1,
      hifzCarriedRemainingSecs: nextCarriedRemainingSecs,
      undoStack: pushUndo(state.undoStack, {
        type: 'manzil_freeze',
        label: 'ULANGI MANZIL BESOK',
        prevFrozen,
        prevFrozenForNextDay,
        prevFrozenExternal,
        prevManualFrozen,
        prevManzilFailed,
        prevSabqiFailed,
        prevManzilDawnPassed,
        prevSubStep,
        prevCarriedRemainingSecs,
        pausedAtMs,
        timerKey: stepKey,
        timerRec: prevStepTimer,
        prevStep2Timer
      })
    };
  }

  const prevWinTimer = nextTimers[PRIMARY_HIFZ_WINDOW_KEY] ? { ...nextTimers[PRIMARY_HIFZ_WINDOW_KEY] } : null;
  const clearedTimers = clearPrimaryHifzTimersFrom(nextTimers);
  const nextCompleted = completedBase.includes('primary_hifz') ? completedBase : [...completedBase, 'primary_hifz'];
  return {
    ...state,
    blockTimers: clearedTimers,
    completedBlocksToday: nextCompleted,
    sabqiDawnPassedToday: false,
    sabqiFailedToday: true,
    sabaqFrozen: true,
    sabaqFrozenForNextDay: nextFrozenForNextDay,
    hifzCarriedRemainingSecs: null,
    undoStack: pushUndo(state.undoStack, {
      type: 'sabqi_repeat_complete',
      label: 'ULANGI SABQI BESOK',
      prevFrozen,
      prevFrozenForNextDay,
      prevFrozenExternal,
      prevManualFrozen,
      prevManzilFailed,
      prevSabqiFailed,
      prevSabqiDawnPassed,
      prevSubStep,
      prevCarriedRemainingSecs,
      blockId: 'primary_hifz',
      timerKey: stepKey,
      timerRec: prevStepTimer,
      prevStep2Timer,
      windowRec: prevWinTimer
    })
  };
}

function reduceStepBack(state, now = new Date()) {
  if (!state || !state.hifzEnabled) return state;
  const curStep = Number(state.primarySubStep) || 0;
  if (curStep < 1) return state;
  const schedule = buildDailySchedule(state, now);
  const selection = getCurrentOrNextBlock(state, now, schedule);
  if (!selection || selection.status !== 'ACTIVE' || !selection.block || !selection.block.isPrimaryHifz) {
    return state;
  }

  const targetSubStep = curStep - 1;
  const curStepKey = `primary_hifz_step_${curStep}`;
  const targetStepKey = `primary_hifz_step_${targetSubStep}`;
  const nextTimers = { ...(state.blockTimers || {}) };
  delete nextTimers[curStepKey];
  if (targetSubStep === 0) delete nextTimers.primary_hifz_step_2;

  const stack = Array.isArray(state.undoStack) ? state.undoStack : [];
  let matchIdx = -1;
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const item = stack[i];
    if (item && (item.type === 'substep' || item.type === 'manzil_freeze') && item.prevSubStep === targetSubStep) {
      matchIdx = i;
      break;
    }
  }

  const isSupersededStepEntry = (item) => {
    if (!item || typeof item !== 'object') return false;
    if ((item.type === 'start_timer' || item.type === 'reset_timer') && typeof item.timerKey === 'string'
        && item.timerKey.startsWith('primary_hifz_step_')) {
      const kIdx = Number(item.timerKey.slice('primary_hifz_step_'.length));
      if (Number.isInteger(kIdx) && kIdx >= curStep) return true;
    }
    if ((item.type === 'substep' || item.type === 'manzil_freeze' || item.type === 'sabqi_freeze')
        && Number(item.prevSubStep) >= curStep) {
      return true;
    }
    return false;
  };

  const next = {
    ...state,
    primarySubStep: targetSubStep,
    blockTimers: nextTimers
  };

  if (matchIdx >= 0) {
    const act = stack[matchIdx];
    if (targetSubStep === 0) {
      next.manzilDawnPassedToday = act.prevManzilDawnPassed !== undefined ? act.prevManzilDawnPassed : false;
      next.manzilFailedToday = act.prevManzilFailed !== undefined ? act.prevManzilFailed : false;
      if (act.type === 'manzil_freeze') {
        next.sabaqFrozen = act.prevFrozen !== undefined ? act.prevFrozen : false;
        next.sabaqFrozenForNextDay = act.prevFrozenForNextDay !== undefined ? act.prevFrozenForNextDay : false;
        next.sabaqFrozenExternal = act.prevFrozenExternal !== undefined ? act.prevFrozenExternal : false;
        next.sabaqManualFrozen = act.prevManualFrozen !== undefined ? act.prevManualFrozen : false;
        next.sabqiFailedToday = act.prevSabqiFailed !== undefined ? act.prevSabqiFailed : false;
      }
      next.hifzCarriedRemainingSecs = act.prevCarriedRemainingSecs !== undefined ? act.prevCarriedRemainingSecs : null;
    } else {
      next.sabqiDawnPassedToday = act.prevSabqiDawnPassed !== undefined ? act.prevSabqiDawnPassed : false;
      next.sabqiFailedToday = act.prevSabqiFailed !== undefined ? act.prevSabqiFailed : false;
      if (act.prevCarriedRemainingSecs !== undefined) {
        next.hifzCarriedRemainingSecs = act.prevCarriedRemainingSecs;
      }
    }

    if (act.timerRec && act.timerKey) {
      const nowMs = now.getTime();
      const pausedAtMs = Number.isFinite(Number(act.pausedAtMs)) ? Number(act.pausedAtMs) : nowMs;
      const elapsedAtPauseMs = Math.max(0, pausedAtMs - Number(act.timerRec.startedAtMs));
      const restoredStartedAtMs = nowMs - elapsedAtPauseMs;
      const updatedInfo = getPrimaryHifzMilestoneInfo({ ...next, blockTimers: {} }, now, null, targetSubStep);
      const startRem = Number.isFinite(Number(act.timerRec.startRemainingSecs))
        ? Number(act.timerRec.startRemainingSecs)
        : updatedInfo.startRemainingSecs;
      const durSecs = Math.max(60, startRem - updatedInfo.checkpointSecs);
      const durMs = durSecs * 1000;
      const wasExpired = (Boolean(act.timerRec.alarmFired) && durSecs === act.timerRec.durSecs)
        || (durMs > 0 && elapsedAtPauseMs >= durMs);
      nextTimers[act.timerKey] = {
        ...act.timerRec,
        startedAtMs: restoredStartedAtMs,
        durSecs,
        startRemainingSecs: startRem,
        alarmFired: wasExpired
      };
    }

    next.undoStack = stack.filter((_, idx) => idx !== matchIdx && (idx < matchIdx || !isSupersededStepEntry(stack[idx])));
    return next;
  }

  delete nextTimers[targetStepKey];
  if (targetSubStep === 0) {
    next.manzilDawnPassedToday = false;
    next.manzilFailedToday = false;
    next.hifzCarriedRemainingSecs = null;
    if (!next.sabqiFailedToday) {
      next.sabaqFrozen = Boolean(next.sabaqManualFrozen || next.sabaqFrozenExternal);
      if (!next.sabaqFrozen) next.sabaqFrozenForNextDay = false;
    }
  } else {
    next.sabqiDawnPassedToday = false;
    next.sabqiFailedToday = false;
    if (!next.manzilFailedToday) {
      next.sabaqFrozen = Boolean(next.sabaqManualFrozen || next.sabaqFrozenExternal);
      if (!next.sabaqFrozen) next.sabaqFrozenForNextDay = false;
    }
  }
  next.undoStack = stack.filter((item) => !isSupersededStepEntry(item));
  return next;
}

function reduceGateDecision(state, action) {
  const now = action.now || new Date();
  const prevPhase = resolveAutoHifzPhase(state);
  const isSunday = now.getDay() === 0;
  const prevSubStep = state.primarySubStep;
  const prevDay = state.phaseDay;
  const prevTargetRange = normalizeTargetRange(state.targetRange);
  // [PERF-SHALLOW-UNIT-CLONE] Avoid JSON.parse(JSON.stringify(...)) for flat memorizedUnit records (minSdk 24 safe).
  const cloneUnits = (units) => (Array.isArray(units) ? units.map((u) => ({ ...u })) : []);
  const prevMemorizedUnits = cloneUnits(state.memorizedUnits);
  const prevPriorJuzList = [...(state.priorJuzList || [])];
  const prevFrozen = Boolean(state.sabaqFrozen);
  const prevFrozenForNextDay = Boolean(state.sabaqFrozenForNextDay);
  const prevFrozenExternal = Boolean(state.sabaqFrozenExternal);
  const prevManualFrozen = Boolean(state.sabaqManualFrozen);
  const prevManzilFailed = Boolean(state.manzilFailedToday);
  const prevSabqiFailed = Boolean(state.sabqiFailedToday);
  const prevManzilDawnPassed = Boolean(state.manzilDawnPassedToday);
  const prevManzilMaghribPassed = Boolean(state.manzilMaghribPassedToday);
  const prevSabqiDawnPassed = Boolean(state.sabqiDawnPassedToday);
  const prevGateResult = state.gateResultToday;
  const prevGateAdvancedDate = state.gateAdvancedDate;
  const prevManzilCursor = state.manzilCursor ? { ...state.manzilCursor } : null;

  const completedBase = Array.isArray(state.completedBlocksToday) ? state.completedBlocksToday : [];
  const alreadyCompletedGate = completedBase.includes('presleep_gate');
  let next = {
    ...state,
    memorizedUnits: cloneUnits(state.memorizedUnits),
    priorJuzList: [...(state.priorJuzList || [])],
    completedBlocksToday: alreadyCompletedGate ? [...completedBase] : [...completedBase, 'presleep_gate']
  };

  const mGateStatus = getDailyManzilStatus(next, now);
  const sGateStatus = getDailySabqiStatus(next);
  let effectiveDecision = action.decisionType;
  if ((effectiveDecision === 'passed' || effectiveDecision === 'sabaq_repeat')
      && (mGateStatus.manzilNotPassed || sGateStatus.sabqiNotPassed || next.sabaqFrozen)) {
    effectiveDecision = 'stopped_done';
  }

  const hadLVPoolBefore = prevPhase === 'low' && getLVManzilContext(next).pool.length > 0;
  const prevHV = prevPhase === 'high' ? getHVContext(next) : null;
  const hadHVRosterBefore = prevPhase === 'high'
    && getHighVolumeMemorizedJuzList(prevHV.fullPages, prevHV.partial, prevHV.priorList, prevHV.targetRange).length > 0;
  const prevSabqiCount = getSabqiUnits(next, next.targetRange).length;

  if (effectiveDecision === 'passed') {
    next.gateResultToday = 'passed';
    next.gateAdvancedDate = getLocalDateString(now);
    next.phaseDay += 1;

    if (!next.sabqiFailedToday && prevSabqiCount > 0) {
      next.memorizedUnits = graduateAgedSabqiUnits(next);
    }

    if (!next.sabaqFrozen) {
      const curFrontier = deriveActiveFrontier(next);
      const sunAuditOnly = isSunday && !curFrontier.sundayNewSabaq;
      const curDesc = describeCurrentSabaqUnit(curFrontier);
      if (!sunAuditOnly && !curDesc.isCompleted) {
        const newUnit = curDesc.createMemorizedUnit();
        if (newUnit) {
          next.memorizedUnits = insertMemorizedUnit(next.memorizedUnits, newUnit);
        }
      }
    }

    const gradRes = finalizeTargetJuzGraduationIfDrained(prevSabqiCount, next);
    next.priorJuzList = gradRes.priorJuzList;
    next.hifzPhase = resolveAutoHifzPhase(next);
    next.manzilCursor = computeNextDayManzilCursor(next, prevPhase, hadLVPoolBefore, hadHVRosterBefore, gradRes.graduatedJuz);
    next.sabaqFrozen = Boolean(next.sabaqManualFrozen);
    next.sabaqFrozenForNextDay = Boolean(next.sabaqManualFrozen);
    next.sabaqFrozenExternal = Boolean(next.sabaqManualFrozen);
    next.manzilFailedToday = false;
    next.sabqiFailedToday = false;
    next.manzilDawnPassedToday = false;
    next.manzilMaghribPassedToday = false;
    next.sabqiDawnPassedToday = false;
  } else if (effectiveDecision === 'sabaq_repeat') {
    next.gateResultToday = 'failed';
    next.gateAdvancedDate = getLocalDateString(now);
    next.phaseDay += 1;
    if (!next.sabqiFailedToday && prevSabqiCount > 0) {
      next.memorizedUnits = graduateAgedSabqiUnits(next);
    }
    const gradRes = finalizeTargetJuzGraduationIfDrained(prevSabqiCount, next);
    next.priorJuzList = gradRes.priorJuzList;
    next.hifzPhase = resolveAutoHifzPhase(next);
    next.manzilCursor = computeNextDayManzilCursor(next, prevPhase, hadLVPoolBefore, hadHVRosterBefore, gradRes.graduatedJuz);
    next.manzilFailedToday = false;
    next.sabqiFailedToday = false;
    next.manzilDawnPassedToday = false;
    next.manzilMaghribPassedToday = false;
    next.sabqiDawnPassedToday = false;
  } else if (effectiveDecision === 'stopped_done') {
    next = applyStoppedDayProgression(next, now);
    next.gateAdvancedDate = getLocalDateString(now);
    next.gateResultToday = next.sabaqManualFrozen ? 'sabaq_frozen' : 'passed';
    next.manzilFailedToday = false;
    next.sabqiFailedToday = false;
    next.manzilDawnPassedToday = false;
    next.manzilMaghribPassedToday = false;
    next.sabqiDawnPassedToday = false;
    next.sabaqFrozen = Boolean(next.sabaqManualFrozen);
    next.sabaqFrozenExternal = Boolean(next.sabaqManualFrozen);
    next.sabaqFrozenForNextDay = Boolean(next.sabaqManualFrozen);
  } else {
    next.gateResultToday = 'failed';
  }

  const gateLabels = {
    passed: 'SABAQ SELESAI',
    sabaq_repeat: 'ULANGI SABAQ BESOK',
    stopped_done: 'TUTUP HARI (SABAQ STOP)',
    failed: 'ULANGI SABAQ BESOK'
  };
  next.undoStack = pushUndo(next.undoStack, {
    type: 'gate',
    label: gateLabels[effectiveDecision] || 'EVALUASI',
    prevPhase,
    prevSubStep,
    prevDay,
    prevTargetRange,
    prevMemorizedUnits,
    prevPriorJuzList,
    prevFrozen,
    prevFrozenForNextDay,
    prevFrozenExternal,
    prevManualFrozen,
    prevManzilFailed,
    prevSabqiFailed,
    prevManzilDawnPassed,
    prevManzilMaghribPassed,
    prevSabqiDawnPassed,
    prevGateResult,
    prevGateAdvancedDate,
    prevManzilCursor,
    addedBlock: !alreadyCompletedGate
  });

  return next;
}

// [ADVANCED-SETTINGS] Sinkronkan durSecs & alarmFired pada timer utama jika berubah saat timer berjalan.
function syncRunningPrimaryTimers(nextState, now) {
  const timers = nextState.blockTimers;
  if (!timers || typeof timers !== 'object') return nextState;
  const nextTimers = { ...timers };
  let changed = false;
  const elapsedOf = (rec) => Math.max(0, Math.floor((now.getTime() - Number(rec.startedAtMs)) / 1000));

  if (nextTimers[PRIMARY_HIFZ_WINDOW_KEY] && Number.isFinite(Number(nextTimers[PRIMARY_HIFZ_WINDOW_KEY].startedAtMs))) {
    const newWinSecs = getPrimaryHifzWindowMins(nextState) * 60;
    const prevRec = nextTimers[PRIMARY_HIFZ_WINDOW_KEY];
    if (prevRec.durSecs !== newWinSecs) {
      const rec = { ...prevRec, durSecs: newWinSecs };
      if (elapsedOf(rec) < newWinSecs) rec.alarmFired = false;
      nextTimers[PRIMARY_HIFZ_WINDOW_KEY] = rec;
      changed = true;
    }
  }

  if (nextState.hifzEnabled) {
    const updatedHifz = getHifzPrescription(nextState, now);
    [0, 1, 2].forEach((idx) => {
      const key = `primary_hifz_step_${idx}`;
      const prevRec = nextTimers[key];
      const stepObj = updatedHifz.steps && updatedHifz.steps[idx];
      if (prevRec && Number.isFinite(Number(prevRec.startedAtMs)) && stepObj) {
        const info = getPrimaryHifzMilestoneInfo({ ...nextState, blockTimers: {} }, now, updatedHifz, idx);
        let startRem = Number.isFinite(Number(prevRec.startRemainingSecs))
          ? Number(prevRec.startRemainingSecs)
          : info.defaultStartRemainingSecs;
        if (idx === 0 && (nextState.hifzCarriedRemainingSecs === null || nextState.hifzCarriedRemainingSecs === undefined)) {
          startRem = info.totalSecs;
        }
        const newStepSecs = Math.max(60, startRem - info.checkpointSecs);
        if (prevRec.durSecs !== newStepSecs || prevRec.startRemainingSecs !== startRem) {
          const rec = { ...prevRec, durSecs: newStepSecs, startRemainingSecs: startRem };
          if (elapsedOf(rec) < newStepSecs) rec.alarmFired = false;
          nextTimers[key] = rec;
          changed = true;
        }
      }
    });
  } else if (nextTimers.primary_hifz && Number.isFinite(Number(nextTimers.primary_hifz.startedAtMs))) {
    const newReadSecs = getReadingDurationMins(nextState) * 60;
    const prevRec = nextTimers.primary_hifz;
    if (prevRec.durSecs !== newReadSecs) {
      const rec = { ...prevRec, durSecs: newReadSecs };
      if (elapsedOf(rec) < newReadSecs) rec.alarmFired = false;
      nextTimers.primary_hifz = rec;
      changed = true;
    }
  }

  return changed ? { ...nextState, blockTimers: nextTimers } : nextState;
}

function reduceToggleFreeze(state, action) {
  if (!state || !state.hifzEnabled) return state;
  const now = action.now || new Date();
  const curFreezeSched = buildDailySchedule(state, now);
  const hasManzilNow = Boolean(curFreezeSched.hifz && curFreezeSched.hifz.steps && curFreezeSched.hifz.steps[0] && curFreezeSched.hifz.steps[0].hasManzilTarget);
  const hasSabqiNow = Boolean(curFreezeSched.hifz && curFreezeSched.hifz.steps && curFreezeSched.hifz.steps[1] && curFreezeSched.hifz.steps[1].hasSabqiTarget);
  const effManzilFail = Boolean(state.manzilFailedToday) && hasManzilNow;
  const effSabqiFail = Boolean(state.sabqiFailedToday) && hasSabqiNow;
  if (effManzilFail || effSabqiFail) return state;

  const prevFrozen = Boolean(state.sabaqFrozen);
  const prevFrozenForNextDay = Boolean(state.sabaqFrozenForNextDay);
  const prevFrozenExternal = Boolean(state.sabaqFrozenExternal);
  const prevManualFrozen = Boolean(state.sabaqManualFrozen);
  const prevManzilFailed = Boolean(state.manzilFailedToday);
  const prevSabqiFailed = Boolean(state.sabqiFailedToday);
  const prevSubStep = state.primarySubStep;
  const nextVal = typeof action.targetState === 'boolean' ? action.targetState : !prevFrozen;
  if (nextVal === prevFrozen && nextVal === prevManualFrozen) return state;

  let nextTimers = { ...(state.blockTimers || {}) };
  let prevStep2Timer = null;
  const prevCarriedRemainingSecs = (state.hifzCarriedRemainingSecs !== null && state.hifzCarriedRemainingSecs !== undefined)
    ? state.hifzCarriedRemainingSecs
    : null;
  const hadStep0Timer = Boolean(nextTimers.primary_hifz_step_0);
  const prevStep0Timer = hadStep0Timer ? { ...nextTimers.primary_hifz_step_0 } : null;
  const hadStep1Timer = Boolean(nextTimers.primary_hifz_step_1);
  const prevStep1Timer = hadStep1Timer ? { ...nextTimers.primary_hifz_step_1 } : null;

  let nextSubStep = state.primarySubStep;
  if (nextSubStep >= 2 && nextVal) {
    nextSubStep = 1;
    if (nextTimers.primary_hifz_step_2) prevStep2Timer = { ...nextTimers.primary_hifz_step_2 };
    delete nextTimers.primary_hifz_step_2;
  }

  let next = {
    ...state,
    sabaqManualFrozen: nextVal,
    sabaqFrozenExternal: nextVal,
    sabaqFrozen: nextVal,
    sabaqFrozenForNextDay: nextVal,
    manzilFailedToday: nextVal ? state.manzilFailedToday : false,
    sabqiFailedToday: nextVal ? state.sabqiFailedToday : false,
    primarySubStep: nextSubStep,
    blockTimers: nextTimers
  };

  if ((hadStep0Timer && nextTimers.primary_hifz_step_0) || (hadStep1Timer && nextTimers.primary_hifz_step_1)) {
    const updatedHifz = getHifzPrescription(next, now);
    if (nextTimers.primary_hifz_step_0) {
      const info0 = getPrimaryHifzMilestoneInfo({ ...next, blockTimers: {} }, now, updatedHifz, 0);
      const recPrev0 = nextTimers.primary_hifz_step_0;
      const startRem0 = Number.isFinite(Number(recPrev0.startRemainingSecs)) ? Number(recPrev0.startRemainingSecs) : info0.startRemainingSecs;
      const newStep0Secs = Math.max(60, startRem0 - info0.checkpointSecs);
      const rec0 = { ...recPrev0, durSecs: newStep0Secs, startRemainingSecs: startRem0 };
      if (Math.floor((now.getTime() - rec0.startedAtMs) / 1000) < newStep0Secs) {
        rec0.alarmFired = false;
      }
      nextTimers.primary_hifz_step_0 = rec0;
    }
    if (nextTimers.primary_hifz_step_1) {
      const info1 = getPrimaryHifzMilestoneInfo({ ...next, blockTimers: {} }, now, updatedHifz, 1);
      const recPrev1 = nextTimers.primary_hifz_step_1;
      const startRem1 = Number.isFinite(Number(recPrev1.startRemainingSecs)) ? Number(recPrev1.startRemainingSecs) : info1.startRemainingSecs;
      const newStep1Secs = Math.max(60, startRem1 - info1.checkpointSecs);
      const rec1 = { ...recPrev1, durSecs: newStep1Secs, startRemainingSecs: startRem1 };
      if (Math.floor((now.getTime() - rec1.startedAtMs) / 1000) < newStep1Secs) {
        rec1.alarmFired = false;
      }
      nextTimers.primary_hifz_step_1 = rec1;
    }
    next = { ...next, blockTimers: nextTimers };
  }

  next.undoStack = pushUndo(state.undoStack, {
    type: 'sabqi_freeze',
    label: nextVal ? 'STOP SABAQ' : 'BUKA SABAQ',
    prevFrozen,
    prevFrozenForNextDay,
    prevFrozenExternal,
    prevManualFrozen,
    prevManzilFailed,
    prevSabqiFailed,
    prevSubStep,
    prevCarriedRemainingSecs,
    hadStep0Timer,
    prevStep0Timer,
    hadStep1Timer,
    prevStep1Timer,
    prevStep2Timer
  });
  return next;
}

function reduceUpdateSabaq(state, action) {
  const patch = action.patch || {};
  const rebuildSabqi = action.rebuildSabqi !== false;
  const clearReview = Boolean(action.clearReview);

  let baseUnits = state.memorizedUnits;
  if (Number.isFinite(patch.filterSabqiFromStartPage) && Number.isFinite(patch.filterSabqiStartCum)) {
    const startPg = patch.filterSabqiFromStartPage;
    const startCum = patch.filterSabqiStartCum;
    baseUnits = normalizeMemorizedUnits((baseUnits || []).filter((u) => {
      if (u.status !== 'sabqi') return true;
      if (u.kind === 'ayah') return u.endCum >= startCum;
      return fromGlobalLineIndex(u.endLineIdx).page >= startPg;
    }));
  }

  const cfg = normalizeTargetConfig({
    sabaqMode: (patch.sabaqMode || patch.mode) || state.sabaqMode,
    targetRange: patch.targetRange ? patch.targetRange : state.targetRange,
    pagesPerDay: patch.pagesPerDay !== undefined ? patch.pagesPerDay : state.pagesPerDay,
    ayahsPerDay: patch.ayahsPerDay !== undefined ? patch.ayahsPerDay : state.ayahsPerDay,
    sundayNewSabaq: patch.sundayNewSabaq !== undefined ? patch.sundayNewSabaq : state.sundayNewSabaq
  });

  const jumpFrontier = patch.jumpFrontier ? patch.jumpFrontier : null;
  let nextReadingCursor = state.readingCursor;
  let nextMemorizedUnits = baseUnits;

  if (!state.hifzEnabled) {
    if (Object.prototype.hasOwnProperty.call(patch, 'readingCursor')) {
      nextReadingCursor = patch.readingCursor;
    } else if (jumpFrontier) {
      nextReadingCursor = buildReadingCursorFromFrontier({
        mode: cfg.sabaqMode,
        targetRange: cfg.targetRange,
        currentPage: jumpFrontier.currentPage ?? cfg.targetRange.startPage,
        subSlot: jumpFrontier.subSlot ?? 0,
        surahNum: jumpFrontier.surahNum ?? cfg.targetRange.startSurah,
        startAyah: jumpFrontier.startAyah ?? cfg.targetRange.startAyah,
        sabaqCompleted: Boolean(jumpFrontier.sabaqCompleted),
        targetCompleted: Boolean(jumpFrontier.targetCompleted)
      });
    } else if (clearReview) {
      nextReadingCursor = null;
    }
    if (patch.targetRange) {
      nextMemorizedUnits = clipMemorizedUnitsSabqiToRange(nextMemorizedUnits, cfg.targetRange);
    }
  } else if (clearReview || rebuildSabqi || jumpFrontier) {
    const targetF = jumpFrontier || {
      mode: cfg.sabaqMode,
      currentPage: cfg.targetRange.startPage,
      subSlot: 0,
      surahNum: cfg.targetRange.startSurah,
      startAyah: cfg.targetRange.startAyah
    };
    nextMemorizedUnits = rebuildMemorizedUnitsUpToFrontier(baseUnits, cfg, targetF, clearReview);
    if (patch.targetRange) {
      nextMemorizedUnits = clipMemorizedUnitsSabqiToRange(nextMemorizedUnits, cfg.targetRange);
    }
  } else if (patch.targetRange) {
    nextMemorizedUnits = clipMemorizedUnitsSabqiToRange(nextMemorizedUnits, cfg.targetRange);
  }

  let next = syncManzilAndCursorState({
    ...state,
    sabaqMode: cfg.sabaqMode,
    targetRange: cfg.targetRange,
    pagesPerDay: cfg.pagesPerDay,
    ayahsPerDay: cfg.ayahsPerDay,
    sundayNewSabaq: cfg.sundayNewSabaq,
    readingCursor: nextReadingCursor,
    memorizedUnits: nextMemorizedUnits
  });

  if (next.hifzPhase === 'low') {
    const lvCtx = getLVManzilContext(next);
    const pace = getActiveLVPace(next);
    const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(next), pace);
    next.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
    const slice = getLVManzilSlice(lvCtx, aligned, 0, pace);
    next.phaseDay = slice.passNo;
  }
  return next;
}

function reduceSetManzilCursor(state, action) {
  const p = resolveAutoHifzPhase(state);
  if (action.mode === 'shift') {
    const delta = Number(action.delta) || 0;
    if (p === 'low') {
      const nextCursor = shiftLowVolumeManzilCursor(state, delta);
      const nextWithCursor = { ...state, manzilCursor: nextCursor };
      const lvCtx = getLVManzilContext(nextWithCursor);
      const slice = getLVManzilSlice(lvCtx, getManzilPageCursor(nextWithCursor), 0, getActiveLVPace(nextWithCursor));
      return { ...nextWithCursor, phaseDay: slice.passNo };
    }
    const pace = hvPace(state);
    const hvc = getHVContext(state);
    if (delta < 0) {
      const cur = getManzilJuzCursor(state) || getHighVolumeDailyRange(state.phaseDay, pace, hvc.fullPages, null, hvc.partial, 0, hvc.priorList, hvc.targetRange).firstJuz;
      const prevJ = getHighVolumePrevCursor(pace, hvc.fullPages, cur, hvc.partial, hvc.priorList, hvc.targetRange);
      return {
        ...state,
        manzilCursor: prevJ ? { kind: 'juz', value: prevJ } : null,
        phaseDay: Math.max(1, state.phaseDay - 1)
      };
    }
    const roster = getHighVolumeMemorizedJuzList(hvc.fullPages, hvc.partial, hvc.priorList, hvc.targetRange);
    if (roster.length === 0) {
      return { ...state, phaseDay: 1, manzilCursor: null };
    }
    return {
      ...state,
      manzilCursor: advanceHighVolumeManzilCursor(state),
      phaseDay: state.phaseDay + 1
    };
  }

  if (action.mode === 'direct_day') {
    let val = Math.round(Number(action.day));
    if (!Number.isFinite(val) || val < 1) val = 1;
    if (p === 'low') {
      const lvCtx = getLVManzilContext(state);
      if (lvCtx.pool.length === 0) {
        return { ...state, phaseDay: 1, manzilCursor: null };
      }
      const step = Math.min(getActiveLVPace(state), lvCtx.pool.length);
      const cycleDays = Math.max(1, Math.ceil(lvCtx.pool.length / step));
      const clampedPass = Math.max(1, Math.min(cycleDays, val));
      const poolIdx = Math.min(lvCtx.pool.length - 1, (clampedPass - 1) * step);
      const nextPg = lvCtx.pool[poolIdx];
      return {
        ...state,
        manzilCursor: { kind: 'page', value: nextPg },
        phaseDay: clampedPass
      };
    }
    const pace = hvPace(state);
    const hvc = getHVContext(state);
    const roster = getHighVolumeMemorizedJuzList(hvc.fullPages, hvc.partial, hvc.priorList, hvc.targetRange);
    if (roster.length === 0) {
      return { ...state, phaseDay: 1, manzilCursor: null };
    }
    const curJuz = getManzilJuzCursor(state);
    const curIdx = Math.max(0, roster.findIndex((jObj) => jObj.juz >= Number(curJuz)));
    const parity = (pace === 2 && roster.length % 2 === 1 && curIdx % 2 === 1) ? 1 : 0;
    const total = parity === 1 ? Math.floor(roster.length / 2) : Math.ceil(roster.length / pace);
    const clamped = Math.max(1, Math.min(total, val));
    const targetIdx = Math.min(roster.length - 1, (clamped - 1) * pace + parity);
    return {
      ...state,
      manzilCursor: { kind: 'juz', value: roster[targetIdx].juz },
      phaseDay: clamped
    };
  }

  const nextCursor = action.manzilCursor ? { ...action.manzilCursor } : null;
  const candidate = { ...state, manzilCursor: nextCursor };
  return { ...candidate, manzilCursor: normalizeManzilCursor(candidate) };
}

function reduceUpdateManzilSettings(state, action) {
  if (action.op === 'toggle_lv_maghrib') {
    const nextMag = !state.lvMaghribEnabled;
    const nextPace = !nextMag ? 10 : state.lvPace;
    let next = { ...state, lvMaghribEnabled: nextMag, lvPace: nextPace };
    const lvCtx = getLVManzilContext(next);
    const effPace = getActiveLVPace(next);
    const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(next), effPace);
    next.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
    const slice = getLVManzilSlice(lvCtx, aligned, 0, effPace);
    next.phaseDay = slice.passNo;
    return next;
  }
  if (action.op === 'set_lv_pace') {
    const nextPace = Number(action.pace) === 20 ? 20 : 10;
    if (nextPace === 20 && !state.lvMaghribEnabled) return state;
    let next = { ...state, lvPace: nextPace };
    const lvCtx = getLVManzilContext(next);
    let aligned = getManzilPageCursor(next);
    if (lvCtx.pool.length > 0) {
      const curIdx = resolveLVManzilIndex(lvCtx, aligned);
      aligned = lvCtx.pool[Math.floor(curIdx / nextPace) * nextPace];
      next.manzilCursor = { kind: 'page', value: aligned };
    }
    const slice = getLVManzilSlice(lvCtx, aligned, 0, nextPace);
    next.phaseDay = slice.passNo;
    return next;
  }
  if (action.op === 'toggle_hv_maghrib') {
    if (hvPace(state) === 2) return state;
    return { ...state, HighVolumeMaghribOn: !state.HighVolumeMaghribOn };
  }
  if (action.op === 'set_hv_pace') {
    const pace = Number(action.pace) === 2 ? 2 : 1;
    return {
      ...state,
      HighVolumeJuzPerDay: pace,
      HighVolumeMaghribOn: pace === 2 ? true : state.HighVolumeMaghribOn
    };
  }
  return state;
}

function reduceUndo(state) {
  if (!Array.isArray(state.undoStack) || state.undoStack.length === 0) return state;
  const nextUndo = state.undoStack.slice(0, -1);
  const act = state.undoStack[state.undoStack.length - 1];
  if (!act) return state;

  const nextTimers = { ...(state.blockTimers || {}) };
  let nextCompleted = Array.isArray(state.completedBlocksToday) ? [...state.completedBlocksToday] : [];
  const next = {
    ...state,
    blockTimers: nextTimers,
    completedBlocksToday: nextCompleted,
    undoStack: nextUndo
  };

  if (act.type === 'start_timer') {
    delete nextTimers[act.timerKey];
    if (act.startedWindow) delete nextTimers[PRIMARY_HIFZ_WINDOW_KEY];
  } else if (act.type === 'reset_timer') {
    if (act.timerRec) nextTimers[act.timerKey] = { ...act.timerRec };
    if (act.windowRec) nextTimers[PRIMARY_HIFZ_WINDOW_KEY] = { ...act.windowRec };
    if (act.prevCarriedRemainingSecs !== undefined) next.hifzCarriedRemainingSecs = act.prevCarriedRemainingSecs;
  } else if (act.type === 'substep') {
    next.primarySubStep = act.prevSubStep;
    if (act.prevManzilFailed !== undefined) next.manzilFailedToday = act.prevManzilFailed;
    if (act.prevSabqiFailed !== undefined) next.sabqiFailedToday = act.prevSabqiFailed;
    if (act.prevManzilDawnPassed !== undefined) next.manzilDawnPassedToday = act.prevManzilDawnPassed;
    if (act.prevSabqiDawnPassed !== undefined) next.sabqiDawnPassedToday = act.prevSabqiDawnPassed;
    if (act.prevCarriedRemainingSecs !== undefined) next.hifzCarriedRemainingSecs = act.prevCarriedRemainingSecs;
    if (act.timerRec && act.timerKey) nextTimers[act.timerKey] = { ...act.timerRec };
    const hasStartTimerInStack = nextUndo.some((item) => item.type === 'start_timer' && item.startedWindow);
    if (act.prevSubStep === 0 && !hasStartTimerInStack) delete nextTimers[PRIMARY_HIFZ_WINDOW_KEY];
  } else if (act.type === 'substep_complete') {
    next.primarySubStep = act.prevSubStep;
    if (act.prevSabqiFailed !== undefined) next.sabqiFailedToday = act.prevSabqiFailed;
    if (act.prevSabqiDawnPassed !== undefined) next.sabqiDawnPassedToday = act.prevSabqiDawnPassed;
    if (act.prevCarriedRemainingSecs !== undefined) next.hifzCarriedRemainingSecs = act.prevCarriedRemainingSecs;
    next.completedBlocksToday = nextCompleted.filter((id) => id !== act.blockId);
    if (act.timerRec && act.timerKey) nextTimers[act.timerKey] = { ...act.timerRec };
    if (act.windowRec) nextTimers[PRIMARY_HIFZ_WINDOW_KEY] = { ...act.windowRec };
  } else if (act.type === 'block') {
    next.completedBlocksToday = nextCompleted.filter((id) => id !== act.blockId);
    if (act.timerRec) nextTimers[act.blockId] = { ...act.timerRec };
    if (act.hadPrevReadingCursor) next.readingCursor = act.prevReadingCursor ? { ...act.prevReadingCursor } : null;
    if (act.prevCarriedRemainingSecs !== undefined) next.hifzCarriedRemainingSecs = act.prevCarriedRemainingSecs;
    if (act.prevManzilMaghribPassed !== undefined) next.manzilMaghribPassedToday = act.prevManzilMaghribPassed;
  } else if (act.type === 'gate') {
    if (act.prevPhase !== undefined) next.hifzPhase = act.prevPhase;
    if (act.prevSubStep !== undefined) next.primarySubStep = act.prevSubStep;
    next.phaseDay = act.prevDay;
    if (act.prevTargetRange) next.targetRange = normalizeTargetRange(act.prevTargetRange);
    if (act.prevMemorizedUnits) next.memorizedUnits = normalizeMemorizedUnits(act.prevMemorizedUnits);
    if (act.prevPriorJuzList !== undefined) next.priorJuzList = [...act.prevPriorJuzList];
    if (act.prevFrozen !== undefined) next.sabaqFrozen = act.prevFrozen;
    if (act.prevFrozenForNextDay !== undefined) next.sabaqFrozenForNextDay = act.prevFrozenForNextDay;
    if (act.prevFrozenExternal !== undefined) next.sabaqFrozenExternal = act.prevFrozenExternal;
    if (act.prevManualFrozen !== undefined) next.sabaqManualFrozen = act.prevManualFrozen;
    if (act.prevManzilFailed !== undefined) next.manzilFailedToday = act.prevManzilFailed;
    if (act.prevSabqiFailed !== undefined) next.sabqiFailedToday = act.prevSabqiFailed;
    if (act.prevManzilDawnPassed !== undefined) next.manzilDawnPassedToday = act.prevManzilDawnPassed;
    if (act.prevManzilMaghribPassed !== undefined) next.manzilMaghribPassedToday = act.prevManzilMaghribPassed;
    if (act.prevSabqiDawnPassed !== undefined) next.sabqiDawnPassedToday = act.prevSabqiDawnPassed;
    next.gateResultToday = act.prevGateResult !== undefined ? act.prevGateResult : null;
    next.gateAdvancedDate = act.prevGateAdvancedDate !== undefined ? act.prevGateAdvancedDate : null;
    if (act.prevManzilCursor !== undefined) next.manzilCursor = act.prevManzilCursor ? { ...act.prevManzilCursor } : null;
    if (act.addedBlock) next.completedBlocksToday = nextCompleted.filter((id) => id !== 'presleep_gate');
  } else if (act.type === 'sabqi_freeze' || act.type === 'manzil_freeze' || act.type === 'sabqi_repeat_complete' || act.type === 'manzil_maghrib_repeat') {
    if (act.blockId) next.completedBlocksToday = nextCompleted.filter((id) => id !== act.blockId);
    if (act.prevFrozen !== undefined) next.sabaqFrozen = act.prevFrozen;
    if (act.prevFrozenForNextDay !== undefined) next.sabaqFrozenForNextDay = act.prevFrozenForNextDay;
    if (act.prevFrozenExternal !== undefined) next.sabaqFrozenExternal = act.prevFrozenExternal;
    if (act.prevManualFrozen !== undefined) next.sabaqManualFrozen = act.prevManualFrozen;
    if (act.prevManzilFailed !== undefined) next.manzilFailedToday = act.prevManzilFailed;
    if (act.prevSabqiFailed !== undefined) next.sabqiFailedToday = act.prevSabqiFailed;
    if (act.prevManzilDawnPassed !== undefined) next.manzilDawnPassedToday = act.prevManzilDawnPassed;
    if (act.prevManzilMaghribPassed !== undefined) next.manzilMaghribPassedToday = act.prevManzilMaghribPassed;
    if (act.prevSabqiDawnPassed !== undefined) next.sabqiDawnPassedToday = act.prevSabqiDawnPassed;
    if (act.prevSubStep !== undefined) next.primarySubStep = act.prevSubStep;
    if (act.prevCarriedRemainingSecs !== undefined) next.hifzCarriedRemainingSecs = act.prevCarriedRemainingSecs;
    if (act.timerKey && act.timerRec) nextTimers[act.timerKey] = { ...act.timerRec };
    if (act.windowRec) nextTimers[PRIMARY_HIFZ_WINDOW_KEY] = { ...act.windowRec };
    if (act.prevStep0Timer) nextTimers.primary_hifz_step_0 = { ...act.prevStep0Timer };
    else if (act.hadStep0Timer === false) delete nextTimers.primary_hifz_step_0;
    if (act.prevStep1Timer) nextTimers.primary_hifz_step_1 = { ...act.prevStep1Timer };
    else if (act.hadStep1Timer === false) delete nextTimers.primary_hifz_step_1;
    if (act.prevStep2Timer) nextTimers.primary_hifz_step_2 = { ...act.prevStep2Timer };
    else if (act.type === 'manzil_freeze') delete nextTimers.primary_hifz_step_2;
  }

  return next;
}

function reduceResetToday(state) {
  let next = { ...state };
  if (Array.isArray(state.undoStack)) {
    for (let i = state.undoStack.length - 1; i >= 0; i -= 1) {
      const act = state.undoStack[i];
      if (act && act.type === 'gate') {
        if (act.prevPhase !== undefined) next.hifzPhase = act.prevPhase;
        if (act.prevSubStep !== undefined) next.primarySubStep = act.prevSubStep;
        next.phaseDay = act.prevDay;
        if (act.prevTargetRange) next.targetRange = normalizeTargetRange(act.prevTargetRange);
        if (act.prevMemorizedUnits) next.memorizedUnits = normalizeMemorizedUnits(act.prevMemorizedUnits);
        if (act.prevPriorJuzList !== undefined) next.priorJuzList = [...act.prevPriorJuzList];
        if (act.prevFrozen !== undefined) next.sabaqFrozen = act.prevFrozen;
        if (act.prevFrozenForNextDay !== undefined) next.sabaqFrozenForNextDay = act.prevFrozenForNextDay;
        if (act.prevFrozenExternal !== undefined) next.sabaqFrozenExternal = act.prevFrozenExternal;
        if (act.prevManualFrozen !== undefined) next.sabaqManualFrozen = act.prevManualFrozen;
        if (act.prevManzilCursor !== undefined) next.manzilCursor = act.prevManzilCursor ? { ...act.prevManzilCursor } : null;
      } else if (act && (act.type === 'sabqi_freeze' || act.type === 'manzil_freeze' || act.type === 'sabqi_repeat_complete' || act.type === 'manzil_maghrib_repeat')) {
        if (act.prevFrozen !== undefined) next.sabaqFrozen = act.prevFrozen;
        if (act.prevFrozenForNextDay !== undefined) next.sabaqFrozenForNextDay = act.prevFrozenForNextDay;
        if (act.prevFrozenExternal !== undefined) next.sabaqFrozenExternal = act.prevFrozenExternal;
        if (act.prevManualFrozen !== undefined) next.sabaqManualFrozen = act.prevManualFrozen;
      } else if (act && act.type === 'block' && act.hadPrevReadingCursor) {
        next.readingCursor = act.prevReadingCursor ? { ...act.prevReadingCursor } : null;
      }
    }
  }
  next.completedBlocksToday = [];
  next.blockTimers = {};
  next.primarySubStep = 0;
  next.hifzCarriedRemainingSecs = null;
  next.gateResultToday = null;
  next.gateAdvancedDate = null;
  next.manzilFailedToday = false;
  next.sabqiFailedToday = false;
  next.manzilDawnPassedToday = false;
  next.manzilMaghribPassedToday = false;
  next.sabqiDawnPassedToday = false;
  next.sabaqFrozen = Boolean(next.sabaqManualFrozen || next.sabaqFrozenExternal);
  if (!next.sabaqFrozen) next.sabaqFrozenForNextDay = false;
  next.undoStack = [];
  return next;
}

function reduceImportState(state, action) {
  const parsed = action.bundle;
  if (!parsed || typeof parsed !== 'object') return state;
  const now = action.now || new Date();
  const patch = action.parsedPatch
    ? action.parsedPatch
    : validateAndParseBundle(parsed).statePatch;
  if (!patch) return state;

  let next = {
    ...state,
    ...patch,
    manualPrayerTimes: patch.manualPrayerTimes
      ? { ...(state.manualPrayerTimes || {}), ...patch.manualPrayerTimes }
      : state.manualPrayerTimes,
    gpsLocation: patch.gpsLocation
      ? { ...(state.gpsLocation || {}), ...patch.gpsLocation }
      : state.gpsLocation
  };
  const targetProfId = ROUTINE_PROFILE_IDS.includes(patch.activeRoutineProfileId)
    ? patch.activeRoutineProfileId
    : (state.activeRoutineProfileId || 'profile_1');
  if (patch.routineProfiles) {
    next.activeRoutineProfileId = targetProfId;
    next.routineProfiles = normalizeRoutineProfilesMap(
      patch.routineProfiles,
      Array.isArray(patch.customRoutines) ? patch.customRoutines : next.customRoutines,
      targetProfId
    );
    next.customRoutines = next.routineProfiles[targetProfId].customRoutines.map(normalizeCustomRoutine);
  } else if (patch.customRoutines) {
    next.activeRoutineProfileId = targetProfId;
    next.customRoutines = patch.customRoutines.map(normalizeCustomRoutine);
    next = syncActiveRoutineProfileStore(next);
  }

  next.completedDate = getLocalDateString(now);
  next.languageSelected = true;
  next.completedBlocksToday = [];
  next.blockTimers = {};
  next.primarySubStep = 0;
  next.hifzCarriedRemainingSecs = null;
  next.gateResultToday = null;
  next.gateAdvancedDate = null;
  next.sabaqFrozenForNextDay = false;
  next.manzilFailedToday = false;
  next.sabqiFailedToday = false;
  next.manzilDawnPassedToday = false;
  next.manzilMaghribPassedToday = false;
  next.sabqiDawnPassedToday = false;
  next.undoStack = [];
  next = syncManzilAndCursorState(normalizeState(next));
  return { ...next, manzilCursor: normalizeManzilCursor(next) };
}

export function reduce(state, action) {
  const baseState = state || getDefaultState();
  if (!action || typeof action !== 'object') return baseState;

  switch (action.type) {
    case 'BOOT_ROLLOVER': {
      const rolled = rolloverIfNewDay(baseState, action.now || new Date());
      if (rolled.hifzCarriedRemainingSecs != null && (
        rolled.completedDate !== baseState.completedDate
        || !rolled.hifzEnabled
        || (rolled.primarySubStep === 0 && !(rolled.blockTimers && rolled.blockTimers.primary_hifz_step_0))
      )) {
        return { ...rolled, hifzCarriedRemainingSecs: null };
      }
      return rolled;
    }

    case 'START_TIMER': {
      const now = action.now || new Date();
      const schedule = buildDailySchedule(baseState, now);
      const selection = getCurrentOrNextBlock(baseState, now, schedule);
      const block = selection.block;
      if (!block || selection.status !== 'ACTIVE' || block.id === 'sleep_block' || block.id === 'presleep_gate') {
        return baseState;
      }
      if ((!block.isPrimaryHifz && !block.startGated) || selection.timerRunning) return baseState;
      const tKey = getBlockTimerKey(baseState, block);
      const startedAtMs = Number.isFinite(Number(action.startedAtMs)) ? Number(action.startedAtMs) : now.getTime();
      let durSecs;
      let timerEntry;
      if (block.isPrimaryHifz) {
        const info = getPrimaryHifzMilestoneInfo(baseState, now, schedule.hifz);
        durSecs = info.durSecs;
        timerEntry = { startedAtMs, durSecs, startRemainingSecs: info.startRemainingSecs };
      } else {
        durSecs = getBlockDurationSecs(baseState, block, schedule.hifz);
        timerEntry = { startedAtMs, durSecs };
      }
      const nextTimers = {
        ...(baseState.blockTimers || {}),
        [tKey]: timerEntry
      };
      let startedWindow = false;
      if (block.isPrimaryHifz && !nextTimers[PRIMARY_HIFZ_WINDOW_KEY]) {
        nextTimers[PRIMARY_HIFZ_WINDOW_KEY] = { startedAtMs, durSecs: getPrimaryHifzWindowMins(baseState) * 60 };
        startedWindow = true;
      }
      return {
        ...baseState,
        blockTimers: nextTimers,
        undoStack: pushUndo(baseState.undoStack, { type: 'start_timer', label: 'MULAI TIMER', timerKey: tKey, startedWindow })
      };
    }

    case 'RESET_TIMER': {
      const now = action.now || new Date();
      const selection = getCurrentOrNextBlock(baseState, now);
      const block = selection.block;
      if (!block || (!block.isPrimaryHifz && !block.startGated)) return baseState;
      const tKey = getBlockTimerKey(baseState, block);
      const prevRec = baseState.blockTimers && baseState.blockTimers[tKey];
      if (!prevRec || !prevRec.startedAtMs) return baseState;

      const prevWindowRec = block.isPrimaryHifz && baseState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY]
        ? { ...baseState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] }
        : null;
      const wasOnlyStep = block.isPrimaryHifz && baseState.primarySubStep === 0
        && !Object.keys(baseState.blockTimers).some((k) => k.startsWith('primary_hifz_step_') && k !== tKey);
      const nextTimers = { ...(baseState.blockTimers || {}) };
      if (wasOnlyStep) delete nextTimers[PRIMARY_HIFZ_WINDOW_KEY];
      delete nextTimers[tKey];
      const prevCarriedRemainingSecs = (baseState.hifzCarriedRemainingSecs !== null && baseState.hifzCarriedRemainingSecs !== undefined)
        ? baseState.hifzCarriedRemainingSecs
        : null;
      const nextCarried = (block.isPrimaryHifz && baseState.primarySubStep === 0)
        ? null
        : baseState.hifzCarriedRemainingSecs;
      return {
        ...baseState,
        blockTimers: nextTimers,
        hifzCarriedRemainingSecs: nextCarried,
        undoStack: pushUndo(baseState.undoStack, {
          type: 'reset_timer',
          label: 'ATUR ULANG',
          timerKey: tKey,
          timerRec: { ...prevRec },
          windowRec: wasOnlyStep ? prevWindowRec : null,
          prevCarriedRemainingSecs
        })
      };
    }

    case 'COMPLETE_BLOCK': {
      const now = action.now || new Date();
      const schedule = buildDailySchedule(baseState, now);
      const selection = getCurrentOrNextBlock(baseState, now, schedule);
      const block = selection.block;
      if (!block || selection.status !== 'ACTIVE' || block.id === 'sleep_block') return baseState;
      if (block.id === 'presleep_gate') {
        return reduceGateDecision(baseState, { type: 'GATE_DECISION', decisionType: 'stopped_done', now });
      }
      if (block.isPrimaryHifz) {
        if (baseState.primarySubStep < 2 && baseState.primarySubStep < schedule.hifz.totalSteps - 1) {
          return reduceDawnStepPass(baseState, now);
        }
        const prevSubStep = baseState.primarySubStep;
        const stepKey = `primary_hifz_step_${prevSubStep}`;
        const prevStepTimer = (baseState.blockTimers && baseState.blockTimers[stepKey])
          ? { ...baseState.blockTimers[stepKey] }
          : null;
        const prevWinTimer = (baseState.blockTimers && baseState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY])
          ? { ...baseState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] }
          : null;
        const prevCarriedRemainingSecs = (baseState.hifzCarriedRemainingSecs !== null && baseState.hifzCarriedRemainingSecs !== undefined)
          ? baseState.hifzCarriedRemainingSecs
          : null;
        const nextTimers = clearPrimaryHifzTimersFrom(baseState.blockTimers);
        delete nextTimers[stepKey];
        const completedBase = Array.isArray(baseState.completedBlocksToday) ? baseState.completedBlocksToday : [];
        const nextCompleted = completedBase.includes('primary_hifz') ? completedBase : [...completedBase, 'primary_hifz'];
        return {
          ...baseState,
          blockTimers: nextTimers,
          completedBlocksToday: nextCompleted,
          hifzCarriedRemainingSecs: null,
          undoStack: pushUndo(baseState.undoStack, {
            type: 'substep_complete',
            label: 'HAFALAN SELESAI',
            prevSubStep,
            prevCarriedRemainingSecs,
            blockId: 'primary_hifz',
            timerKey: stepKey,
            timerRec: prevStepTimer,
            windowRec: prevWinTimer
          })
        };
      }

      const nextTimers = { ...(baseState.blockTimers || {}) };
      const prevTimer = nextTimers[block.id] ? { ...nextTimers[block.id] } : null;
      delete nextTimers[block.id];
      const completedBase = Array.isArray(baseState.completedBlocksToday) ? baseState.completedBlocksToday : [];
      const nextCompleted = completedBase.includes(block.id) ? completedBase : [...completedBase, block.id];
      const prevCarriedRemainingSecs = (baseState.hifzCarriedRemainingSecs !== null && baseState.hifzCarriedRemainingSecs !== undefined)
        ? baseState.hifzCarriedRemainingSecs
        : null;
      let hadPrevReadingCursor = false;
      let prevReadingCursorSnap = null;
      let nextReadingCursor = baseState.readingCursor;
      if (block.id === 'primary_hifz' && !baseState.hifzEnabled) {
        const curDesc = describeCurrentSabaqUnit(deriveActiveFrontier(baseState));
        if (!curDesc.isCompleted) {
          hadPrevReadingCursor = true;
          prevReadingCursorSnap = baseState.readingCursor ? { ...baseState.readingCursor } : null;
          nextReadingCursor = curDesc.nextReadingCursor();
        }
      }
      return {
        ...baseState,
        blockTimers: nextTimers,
        completedBlocksToday: nextCompleted,
        readingCursor: nextReadingCursor,
        hifzCarriedRemainingSecs: block.id === 'primary_hifz' ? null : baseState.hifzCarriedRemainingSecs,
        undoStack: pushUndo(baseState.undoStack, {
          type: 'block',
          label: (block.id === 'primary_hifz' && !baseState.hifzEnabled) ? 'BACAAN SELESAI' : 'SELESAI',
          blockId: block.id,
          timerRec: prevTimer,
          prevCarriedRemainingSecs,
          hadPrevReadingCursor,
          prevReadingCursor: prevReadingCursorSnap
        })
      };
    }

    case 'DAWN_STEP_PASS':
      return reduceDawnStepPass(baseState, action.now || new Date());

    case 'DAWN_STEP_REPEAT':
      return reduceDawnStepRepeat(baseState, action.now || new Date());

    case 'STEP_BACK':
      return reduceStepBack(baseState, action.now || new Date());

    case 'GATE_DECISION':
      return reduceGateDecision(baseState, action);

    case 'TOGGLE_FREEZE':
      return reduceToggleFreeze(baseState, action);

    case 'UPDATE_SABAQ':
      return reduceUpdateSabaq(baseState, action);

    case 'UPDATE_PRIOR_JUZ': {
      const nextPrior = parsePriorJuzList(action.priorJuzList);
      const curPrior = parsePriorJuzList(baseState.priorJuzList);
      if (nextPrior.length === curPrior.length && nextPrior.every((v, i) => v === curPrior[i])) {
        return baseState;
      }
      let next = syncManzilAndCursorState({ ...baseState, priorJuzList: nextPrior });
      if (next.hifzPhase === 'low') {
        const lvCtx = getLVManzilContext(next);
        const effPace = getActiveLVPace(next);
        const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(next), effPace);
        next.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
        const slice = getLVManzilSlice(lvCtx, aligned, 0, effPace);
        next.phaseDay = slice.passNo;
      }
      return next;
    }

    case 'SET_MANZIL_CURSOR':
      return reduceSetManzilCursor(baseState, action);

    case 'UPDATE_MANZIL_SETTINGS':
      return reduceUpdateManzilSettings(baseState, action);

    case 'SAVE_ROUTINE': {
      const builtCustom = normalizeCustomRoutine(action.routine);
      const curList = Array.isArray(baseState.customRoutines) ? [...baseState.customRoutines] : [];
      const idx = curList.findIndex((r) => r.id === builtCustom.id);
      if (idx >= 0) curList[idx] = builtCustom;
      else curList.push(builtCustom);
      const cascadeRes = cascadeSyncAfterBlockChildren(curList, builtCustom.id);
      return syncActiveRoutineProfileStore({ ...baseState, customRoutines: cascadeRes.customRoutines });
    }

    case 'DELETE_ROUTINE': {
      if (!action.id) return baseState;
      const nextRoutines = (baseState.customRoutines || []).filter((x) => String(x.id) !== String(action.id));
      return syncActiveRoutineProfileStore({ ...baseState, customRoutines: nextRoutines });
    }

    case 'TOGGLE_ROUTINE': {
      if (!action.id) return baseState;
      const nextRoutines = (baseState.customRoutines || []).map((r) =>
        String(r.id) === String(action.id) ? { ...r, enabled: !r.enabled } : r
      );
      return syncActiveRoutineProfileStore({ ...baseState, customRoutines: nextRoutines });
    }

    case 'SWITCH_PROFILE': {
      const nextId = ROUTINE_PROFILE_IDS.includes(action.profileId) ? action.profileId : 'profile_1';
      if (nextId === baseState.activeRoutineProfileId) return baseState;
      const synced = syncActiveRoutineProfileStore(baseState);
      const rawProfRoutines = (synced.routineProfiles[nextId] && synced.routineProfiles[nextId].customRoutines) || [];
      const nextCustom = rawProfRoutines.map((r) => normalizeCustomRoutine({
        ...r,
        anchor: r && r.anchor ? { ...r.anchor } : undefined,
        daysOfWeek: r && Array.isArray(r.daysOfWeek) ? [...r.daysOfWeek] : undefined
      }));
      return {
        ...synced,
        activeRoutineProfileId: nextId,
        customRoutines: nextCustom
      };
    }

    case 'UPDATE_PRAYER': {
      let next = { ...baseState };
      if (action.manualTimeKey && action.manualTimeVal) {
        next.manualPrayerTimes = { ...(next.manualPrayerTimes || {}), [action.manualTimeKey]: action.manualTimeVal };
      }
      if (action.prayerSource !== undefined) {
        next.prayerSource = action.prayerSource === 'gps' ? 'gps' : 'manual';
      }
      if (action.gpsMethod !== undefined && PRAYER_METHODS[action.gpsMethod]) {
        next.gpsMethod = action.gpsMethod;
      }
      if (action.subuhOffsetMins !== undefined) {
        const off = Number(action.subuhOffsetMins);
        next.subuhOffsetMins = Number.isFinite(off) ? Math.max(0, Math.min(120, Math.round(off))) : 15;
      }
      if (action.gpsLocation && typeof action.gpsLocation === 'object') {
        next.gpsLocation = { ...(next.gpsLocation || {}), ...action.gpsLocation };
      }
      return next;
    }

    case 'SET_THEME': {
      const pref = ['system', 'light', 'dark'].includes(action.themePreference) ? action.themePreference : 'system';
      return { ...baseState, themePreference: pref };
    }

    case 'SET_LANGUAGE': {
      const lang = action.language === 'en' ? 'en' : 'id';
      if (baseState.language === lang) return baseState;
      return { ...baseState, language: lang };
    }

    case 'COMPLETE_ONBOARDING': {
      if (baseState.languageSelected === true) return baseState;
      return { ...baseState, languageSelected: true };
    }

    case 'SET_TIME_FORMAT': {
      const timeFormat = action.timeFormat === '24h' ? '24h' : '12h';
      if (baseState.timeFormat === timeFormat) return baseState;
      return { ...baseState, timeFormat };
    }

    case 'SET_TAP_FEEDBACK': {
      const tapFeedbackMode = ['off', 'haptic', 'sound', 'both'].includes(action.tapFeedbackMode)
        ? action.tapFeedbackMode
        : 'haptic';
      if (baseState.tapFeedbackMode === tapFeedbackMode) return baseState;
      return { ...baseState, tapFeedbackMode };
    }

    case 'TOGGLE_TIMER_ALARM': {
      return { ...baseState, timerAlarmEnabled: baseState.timerAlarmEnabled === false ? true : false };
    }

    case 'TOGGLE_IBADAH_PRESET': {
      const pid = action.presetId;
      if (!IBADAH_PRESET_IDS.includes(pid)) return baseState;
      const curPresets = normalizeIbadahPresets(baseState.ibadahPresets);
      return {
        ...baseState,
        ibadahPresets: {
          ...curPresets,
          [pid]: !curPresets[pid]
        }
      };
    }

    case 'SET_PRAYER_QUALITY': {
      const pk = action.prayerKey;
      if (!IBADAH_PRAYER_KEYS.includes(pk)) return baseState;
      const rawQ = action.quality;
      if (rawQ !== null && rawQ !== undefined && !IBADAH_QUALITY_CODES.includes(rawQ)) return baseState;
      const todayRef = action.now ? getLocalDateString(action.now) : (baseState.completedDate || getLocalDateString());
      const dStr = (typeof action.dateStr === 'string' && isValidDateStr(action.dateStr)) ? action.dateStr : todayRef;
      const curLogs = (baseState.ibadahLogs && typeof baseState.ibadahLogs === 'object' && !Array.isArray(baseState.ibadahLogs))
        ? baseState.ibadahLogs
        : {};
      const existing = normalizeIbadahLogEntry(curLogs[dStr]);
      const curQuality = (existing && existing.p && existing.p[pk]) || null;
      const nextQuality = (rawQ === null || rawQ === undefined || rawQ === curQuality) ? null : rawQ;
      const nextP = existing && existing.p ? { ...existing.p } : {};
      if (nextQuality === null) delete nextP[pk];
      else nextP[pk] = nextQuality;

      const nextEntry = {};
      if (Object.keys(nextP).length > 0) nextEntry.p = nextP;
      if (existing && Array.isArray(existing.n) && existing.n.length > 0) nextEntry.n = [...existing.n];
      if (existing && Number.isInteger(existing.r) && existing.r > 0) nextEntry.r = existing.r;

      const draftLogs = { ...curLogs };
      if (Object.keys(nextEntry).length === 0) delete draftLogs[dStr];
      else draftLogs[dStr] = nextEntry;

      return {
        ...baseState,
        ibadahLogs: pruneIbadahLogs(draftLogs, todayRef, IBADAH_MAX_LOG_DAYS)
      };
    }

    case 'TOGGLE_SUNNAH_LOG': {
      const sid = action.sunnahId;
      if (!IBADAH_BOOLEAN_SUNNAH_IDS.includes(sid)) return baseState;
      const todayRef = action.now ? getLocalDateString(action.now) : (baseState.completedDate || getLocalDateString());
      const dStr = (typeof action.dateStr === 'string' && isValidDateStr(action.dateStr)) ? action.dateStr : todayRef;
      const dow = getDowForDateStr(dStr);
      const curLogs = (baseState.ibadahLogs && typeof baseState.ibadahLogs === 'object' && !Array.isArray(baseState.ibadahLogs))
        ? baseState.ibadahLogs
        : {};
      const existing = normalizeIbadahLogEntry(curLogs[dStr]);
      const curN = (existing && Array.isArray(existing.n)) ? [...existing.n] : [];
      const idx = curN.indexOf(sid);
      if (idx < 0 && sid === 'puasa_senin_kamis' && dow !== 1 && dow !== 4) {
        return baseState;
      }
      const nextN = idx >= 0 ? curN.filter((x) => x !== sid) : [...curN, sid];

      const nextEntry = {};
      if (existing && existing.p && Object.keys(existing.p).length > 0) nextEntry.p = { ...existing.p };
      if (nextN.length > 0) nextEntry.n = nextN;
      if (existing && Number.isInteger(existing.r) && existing.r > 0) nextEntry.r = existing.r;

      const draftLogs = { ...curLogs };
      if (Object.keys(nextEntry).length === 0) delete draftLogs[dStr];
      else draftLogs[dStr] = nextEntry;

      return {
        ...baseState,
        ibadahLogs: pruneIbadahLogs(draftLogs, todayRef, IBADAH_MAX_LOG_DAYS)
      };
    }

    case 'STEP_RAWATIB_LOG': {
      const todayRef = action.now ? getLocalDateString(action.now) : (baseState.completedDate || getLocalDateString());
      const dStr = (typeof action.dateStr === 'string' && isValidDateStr(action.dateStr)) ? action.dateStr : todayRef;
      const curLogs = (baseState.ibadahLogs && typeof baseState.ibadahLogs === 'object' && !Array.isArray(baseState.ibadahLogs))
        ? baseState.ibadahLogs
        : {};
      const existing = normalizeIbadahLogEntry(curLogs[dStr]);
      const curR = (existing && Number.isInteger(existing.r)) ? existing.r : 0;
      let rawNext;
      if (typeof action.count === 'number' && Number.isFinite(action.count)) {
        rawNext = Math.round(action.count);
      } else if (typeof action.delta === 'number' && Number.isFinite(action.delta)) {
        rawNext = curR + Math.round(action.delta);
      } else {
        return baseState;
      }
      const nextR = Math.max(0, Math.min(IBADAH_RAWATIB_MAX, rawNext));
      if (nextR === curR) return baseState;

      const nextEntry = {};
      if (existing && existing.p && Object.keys(existing.p).length > 0) nextEntry.p = { ...existing.p };
      if (existing && Array.isArray(existing.n) && existing.n.length > 0) nextEntry.n = [...existing.n];
      if (nextR > 0) nextEntry.r = nextR;

      const draftLogs = { ...curLogs };
      if (Object.keys(nextEntry).length === 0) delete draftLogs[dStr];
      else draftLogs[dStr] = nextEntry;

      return {
        ...baseState,
        ibadahLogs: pruneIbadahLogs(draftLogs, todayRef, IBADAH_MAX_LOG_DAYS)
      };
    }

    case 'UPDATE_ADVANCED_SETTINGS': {
      const now = action.now || new Date();
      const patch = action.patch || {};
      const advKeys = [
        'evalStartTime', 'sleepStartTime', 'autoSubstepDurations',
        'manzilMins', 'sabqiMins', 'sabaqMins',
        'hifzWindowAuto', 'hifzWindowMins', 'readingDurationMins'
      ];
      const candidate = { ...baseState };
      advKeys.forEach((k) => {
        if (patch[k] !== undefined) {
          candidate[k] = normalizeFromSchema(STATE_FIELDS[k], patch[k]);
        }
      });

      const subSum = candidate.autoSubstepDurations !== false
        ? DEFAULT_HIFZ_WINDOW_MINS
        : (candidate.manzilMins + candidate.sabqiMins + candidate.sabaqMins);

      // Saat sakelar otomatis/manual berpindah tanpa menyertakan angka batas bertentangan, sesuaikan batas pasangannya;
      // jika input angka manzil/sabqi/sabaq atau hifzWindowMins melanggar manzil+sabqi+sabaq <= totalHifz, tolak mutasi.
      if (candidate.hifzWindowAuto === false && subSum > candidate.hifzWindowMins) {
        if (patch.hifzWindowAuto === false && patch.hifzWindowMins === undefined && subSum <= 480) {
          candidate.hifzWindowMins = subSum;
        } else if (patch.autoSubstepDurations === true && patch.hifzWindowMins === undefined) {
          candidate.hifzWindowMins = DEFAULT_HIFZ_WINDOW_MINS;
        } else if (patch.autoSubstepDurations === false
            && patch.manzilMins === undefined && patch.sabqiMins === undefined && patch.sabaqMins === undefined) {
          const cap = Math.max(3, candidate.hifzWindowMins);
          const ratio = cap / subSum;
          candidate.manzilMins = Math.max(1, Math.floor(candidate.manzilMins * ratio));
          candidate.sabqiMins = Math.max(1, Math.floor(candidate.sabqiMins * ratio));
          candidate.sabaqMins = Math.max(1, cap - candidate.manzilMins - candidate.sabqiMins);
        } else {
          return baseState;
        }
      } else if (candidate.hifzWindowAuto !== false && subSum > 480) {
        return baseState;
      }

      const norm = normalizeState(candidate);
      const next = { ...baseState };
      advKeys.forEach((k) => { next[k] = norm[k]; });
      return syncRunningPrimaryTimers(next, now);
    }

    case 'RESET_ADVANCED_SETTINGS': {
      const now = action.now || new Date();
      const next = {
        ...baseState,
        evalStartTime: DEFAULT_EVAL_START_TIME,
        sleepStartTime: DEFAULT_SLEEP_START_TIME,
        autoSubstepDurations: true,
        manzilMins: DEFAULT_MANZIL_MINS,
        sabqiMins: DEFAULT_SABQI_MINS,
        sabaqMins: DEFAULT_SABAQ_MINS,
        hifzWindowAuto: true,
        hifzWindowMins: DEFAULT_HIFZ_WINDOW_MINS,
        readingDurationMins: DEFAULT_READING_DURATION_MINS
      };
      return syncRunningPrimaryTimers(next, now);
    }

    case 'TOGGLE_HIFZ_MODE': {
      const now = action.now || new Date();
      const nextEnabled = !baseState.hifzEnabled;
      let nextTimers = clearPrimaryHifzTimersFrom(baseState.blockTimers);
      delete nextTimers.primary_hifz;
      let nextCompleted = Array.isArray(baseState.completedBlocksToday) ? [...baseState.completedBlocksToday] : [];
      let next = {
        ...baseState,
        hifzEnabled: nextEnabled,
        primarySubStep: 0,
        hifzCarriedRemainingSecs: null,
        undoStack: [],
        blockTimers: nextTimers,
        completedBlocksToday: nextCompleted
      };
      if (!nextEnabled) {
        next.completedBlocksToday = nextCompleted.filter((id) => id !== 'presleep_gate');
        next.gateResultToday = null;
        next.sabaqFrozen = false;
        next.sabaqFrozenForNextDay = false;
        next.sabaqFrozenExternal = false;
        next.sabaqManualFrozen = false;
        next.manzilFailedToday = false;
        next.sabqiFailedToday = false;
        next.manzilDawnPassedToday = false;
        next.manzilMaghribPassedToday = false;
        next.sabqiDawnPassedToday = false;
      } else if (!baseState.manzilDawnPassedToday && !baseState.sabqiDawnPassedToday
          && !baseState.manzilFailedToday && !baseState.sabqiFailedToday) {
        next.completedBlocksToday = nextCompleted.filter(
          (id) => id !== 'primary_hifz' && id !== 'lv_maghrib_manzil' && id !== 'hv_maghrib_manzil'
        );
        delete nextTimers.lv_maghrib_manzil;
        delete nextTimers.hv_maghrib_manzil;
      }
      return reconcileGateLogged(syncManzilAndCursorState(next), now);
    }

    case 'UNDO':
      return reduceUndo(baseState);

    case 'RESET_TODAY':
      return reduceResetToday(baseState);

    case 'IMPORT_STATE':
      return reduceImportState(baseState, action);

    case 'RESTORE_IDB_STATE': {
      const hydrated = action.hydratedState ? { ...action.hydratedState } : getDefaultState();
      if (Number(hydrated.updatedAt) > 0) hydrated.languageSelected = true;
      const rolled = rolloverIfNewDay(hydrated, action.now || new Date());
      if (rolled.hifzCarriedRemainingSecs != null && (
        rolled.completedDate !== hydrated.completedDate
        || !rolled.hifzEnabled
        || (rolled.primarySubStep === 0 && !(rolled.blockTimers && rolled.blockTimers.primary_hifz_step_0))
      )) {
        return { ...rolled, hifzCarriedRemainingSecs: null };
      }
      return rolled;
    }

    case 'MARK_ALARMS_FIRED': {
      const keys = Array.isArray(action.keys) ? action.keys : [];
      if (!keys.length || !baseState.blockTimers) return baseState;
      const nextTimers = { ...baseState.blockTimers };
      let changed = false;
      keys.forEach((k) => {
        if (nextTimers[k] && !nextTimers[k].alarmFired) {
          nextTimers[k] = { ...nextTimers[k], alarmFired: true };
          changed = true;
        }
      });
      return changed ? { ...baseState, blockTimers: nextTimers } : baseState;
    }

    case 'PATCH_ENGINE_STATE': {
      const patch = action.patch || {};
      let next = { ...baseState, ...patch };
      if (Object.prototype.hasOwnProperty.call(patch, 'sabaqFrozen')
          && !Object.prototype.hasOwnProperty.call(patch, 'sabaqFrozenExternal')
          && !patch.manzilFailedToday && !patch.sabqiFailedToday) {
        next.sabaqFrozenExternal = Boolean(patch.sabaqFrozen);
        if (!Object.prototype.hasOwnProperty.call(patch, 'sabaqManualFrozen') && patch.sabaqFrozenForNextDay !== false) {
          next.sabaqManualFrozen = Boolean(patch.sabaqFrozen);
        }
        if (!patch.sabaqFrozen) {
          next.sabaqManualFrozen = false;
          next.manzilFailedToday = false;
          next.sabqiFailedToday = false;
        }
      }
      if (patch.targetRange !== undefined || patch.sabaqMode !== undefined || patch.pagesPerDay !== undefined
          || patch.ayahsPerDay !== undefined || patch.sundayNewSabaq !== undefined || patch.memorizedUnits !== undefined) {
        const cfg = normalizeTargetConfig(next);
        next.sabaqMode = cfg.sabaqMode;
        next.targetRange = cfg.targetRange;
        next.pagesPerDay = cfg.pagesPerDay;
        next.ayahsPerDay = cfg.ayahsPerDay;
        next.sundayNewSabaq = cfg.sundayNewSabaq;
        if (Array.isArray(next.memorizedUnits)) {
          next.memorizedUnits = normalizeMemorizedUnits(next.memorizedUnits);
        } else {
          next.memorizedUnits = [];
        }
      }
      next = syncManzilAndCursorState(next);
      if (patch.customRoutines && !patch.routineProfiles) {
        next = syncActiveRoutineProfileStore(next);
      }
      return next;
    }

    case 'RESET_ENGINE_STATE': {
      return action.fresh
        ? hydrateCanonicalState(JSON.parse(JSON.stringify(action.fresh)))
        : createDefaultState();
    }

    default:
      return baseState;
  }
}