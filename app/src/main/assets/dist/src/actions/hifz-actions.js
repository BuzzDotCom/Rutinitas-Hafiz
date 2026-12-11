import { getLocalDateString } from '../lib/time.js';
import { PRIMARY_HIFZ_WINDOW_KEY } from '../state/constants.js';
import { appState, pushUndoAction, clearPrimaryHifzTimers, activeSpanIndex, lastRenderedSpanMeta, setPreviewSubStep, setActiveSpanIndex, setCustomHifzPartIndex, setPendingNavToLastSpan } from '../state/store.js';
import { normalizeTargetRange, insertMemorizedUnit, deriveActiveFrontier, describeCurrentSabaqUnit } from '../domain/sabaq-engine.js';
import { getSabqiUnits, finalizeTargetJuzGraduationIfDrained, graduateAgedSabqiUnits } from '../domain/sabqi-engine.js';
import { resolveAutoHifzPhase, getLVManzilContext, getManzilPageCursor, alignLVManzilCursor, advanceLowVolumeManzilCursor, getHighVolumeMemorizedJuzList, getHVContext, advanceHighVolumeManzilCursor, normalizeManzilCursor } from '../domain/manzil-engine.js';
import { getDailyManzilStatus, getDailySabqiStatus, buildDailySchedule, getCurrentOrNextBlock } from '../domain/schedule-engine.js';
import { applyStoppedDayProgression } from '../domain/rollover.js';
import { saveState } from '../state/persistence.js';
import { unlockAudioContext } from '../platform/alarm-wakelock.js';
import { render } from '../ui/home-renderer.js';
import { syncSettingsDrawerUI } from '../ui/settings-drawer.js';
import { openQuranReader } from '../ui/quran-reader.js';

// [FIX-DAWN-CHOICE-HANDLERS] Tombol pilihan langsung Langkah 1 (MANZIL SELESAI / ULANGI MANZIL BESOK),
// Langkah 2 (SABQI SELESAI / ULANGI SABQI BESOK), serta blok Manzil Maghrib (jika dibagi 2 sesi).
export function handleDawnStepPass() {
  unlockAudioContext();
  const now = new Date();
  const schedule = buildDailySchedule(now);
  const selection = getCurrentOrNextBlock(now, schedule);
  const block = selection.block;
  if (!block || selection.status !== 'ACTIVE' || !selection.timerRunning) return;

  const isMaghribManzilBlock = block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil';
  if (isMaghribManzilBlock) {
    const prevTimer = appState.blockTimers[block.id] ? { ...appState.blockTimers[block.id] } : null;
    const prevManzilMaghribPassed = Boolean(appState.manzilMaghribPassedToday);
    delete appState.blockTimers[block.id];
    if (!appState.completedBlocksToday.includes(block.id)) appState.completedBlocksToday.push(block.id);
    appState.manzilMaghribPassedToday = true;
    // Jika Manzil Subuh sudah gagal (manzilFailedToday === true), biarkan tetap true agar Manzil
    // hanya maju bila MANZIL SELESAI dipilih pada kedua sesi (Subuh dan Maghrib).
    pushUndoAction({
      type: 'block',
      label: 'MANZIL MAGHRIB LANCAR',
      blockId: block.id,
      timerRec: prevTimer,
      prevManzilMaghribPassed
    });
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    return;
  }

  if (!block.isPrimaryHifz) return;
  const prevSubStep = appState.primarySubStep;
  if (prevSubStep >= 2) return;
  const stepKey = `primary_hifz_step_${prevSubStep}`;
  const prevStepTimer = appState.blockTimers[stepKey] ? { ...appState.blockTimers[stepKey] } : null;
  delete appState.blockTimers[stepKey];

  if (prevSubStep === 0) {
    const prevManzilFailed = Boolean(appState.manzilFailedToday);
    const prevManzilDawnPassed = Boolean(appState.manzilDawnPassedToday);
    appState.manzilDawnPassedToday = true;
    appState.manzilFailedToday = false;
    appState.primarySubStep = 1;
    pushUndoAction({
      type: 'substep',
      label: 'MANZIL SELESAI',
      prevSubStep, prevManzilFailed, prevManzilDawnPassed, timerKey: stepKey, timerRec: prevStepTimer
    });
  } else {
    const prevSabqiFailed = Boolean(appState.sabqiFailedToday);
    const prevSabqiDawnPassed = Boolean(appState.sabqiDawnPassedToday);
    appState.sabqiDawnPassedToday = true;
    appState.sabqiFailedToday = false;
    if (schedule.hifz.totalSteps > 2) {
      appState.primarySubStep = 2;
      pushUndoAction({
        type: 'substep',
        label: 'SABQI SELESAI',
        prevSubStep, prevSabqiFailed, prevSabqiDawnPassed, timerKey: stepKey, timerRec: prevStepTimer
      });
    } else {
      const prevWinTimer = appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] ? { ...appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] } : null;
      clearPrimaryHifzTimers();
      if (!appState.completedBlocksToday.includes('primary_hifz')) appState.completedBlocksToday.push('primary_hifz');
      pushUndoAction({
        type: 'substep_complete',
        label: 'SABQI SELESAI',
        prevSubStep, prevSabqiFailed, prevSabqiDawnPassed, blockId: 'primary_hifz',
        timerKey: stepKey, timerRec: prevStepTimer, windowRec: prevWinTimer
      });
    }
  }

  saveState(appState);
  syncSettingsDrawerUI();
  render();
}

export function handleDawnStepRepeat() {
  unlockAudioContext();
  const now = new Date();
  const schedule = buildDailySchedule(now);
  const selection = getCurrentOrNextBlock(now, schedule);
  const block = selection.block;
  if (!block || selection.status !== 'ACTIVE' || !selection.timerRunning) return;

  const prevFrozen = Boolean(appState.sabaqFrozen);
  const prevFrozenForNextDay = Boolean(appState.sabaqFrozenForNextDay);
  const prevFrozenExternal = Boolean(appState.sabaqFrozenExternal);
  const prevManualFrozen = Boolean(appState.sabaqManualFrozen);
  const prevManzilFailed = Boolean(appState.manzilFailedToday);
  const prevSabqiFailed = Boolean(appState.sabqiFailedToday);
  const prevManzilDawnPassed = Boolean(appState.manzilDawnPassedToday);
  const prevManzilMaghribPassed = Boolean(appState.manzilMaghribPassedToday);
  const prevSabqiDawnPassed = Boolean(appState.sabqiDawnPassedToday);

  const isMaghribManzilBlock = block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil';
  if (isMaghribManzilBlock) {
    const prevTimer = appState.blockTimers[block.id] ? { ...appState.blockTimers[block.id] } : null;
    delete appState.blockTimers[block.id];
    if (!appState.completedBlocksToday.includes(block.id)) appState.completedBlocksToday.push(block.id);
    appState.manzilMaghribPassedToday = false;
    appState.manzilFailedToday = true;
    appState.sabaqFrozen = true;
    if (!appState.sabaqManualFrozen && !appState.sabaqFrozenExternal) appState.sabaqFrozenForNextDay = false;
    pushUndoAction({
      type: 'manzil_maghrib_repeat',
      label: 'ULANGI MANZIL BESOK',
      blockId: block.id, timerRec: prevTimer,
      prevFrozen, prevFrozenForNextDay, prevFrozenExternal, prevManualFrozen,
      prevManzilFailed, prevSabqiFailed, prevManzilMaghribPassed
    });
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    return;
  }

  if (!block.isPrimaryHifz) return;
  const prevSubStep = appState.primarySubStep;
  if (prevSubStep >= 2) return;

  const stepKey = `primary_hifz_step_${prevSubStep}`;
  const prevStepTimer = appState.blockTimers[stepKey] ? { ...appState.blockTimers[stepKey] } : null;
  const prevStep2Timer = (appState.blockTimers && appState.blockTimers.primary_hifz_step_2)
    ? { ...appState.blockTimers.primary_hifz_step_2 }
    : null;

  delete appState.blockTimers[stepKey];
  delete appState.blockTimers.primary_hifz_step_2;

  if (prevSubStep === 0) {
    appState.manzilDawnPassedToday = false;
    appState.manzilFailedToday = true;
    appState.sabaqFrozen = true;
    if (!appState.sabaqManualFrozen && !appState.sabaqFrozenExternal) appState.sabaqFrozenForNextDay = false;
    appState.primarySubStep = 1;
    pushUndoAction({
      type: 'manzil_freeze',
      label: 'ULANGI MANZIL BESOK',
      prevFrozen, prevFrozenForNextDay, prevFrozenExternal, prevManualFrozen,
      prevManzilFailed, prevSabqiFailed, prevManzilDawnPassed, prevSubStep,
      timerKey: stepKey, timerRec: prevStepTimer, prevStep2Timer
    });
  } else {
    const prevWinTimer = appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] ? { ...appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] } : null;
    appState.sabqiDawnPassedToday = false;
    appState.sabqiFailedToday = true;
    appState.sabaqFrozen = true;
    if (!appState.sabaqManualFrozen && !appState.sabaqFrozenExternal) appState.sabaqFrozenForNextDay = false;
    clearPrimaryHifzTimers();
    if (!appState.completedBlocksToday.includes('primary_hifz')) appState.completedBlocksToday.push('primary_hifz');
    pushUndoAction({
      type: 'sabqi_repeat_complete',
      label: 'ULANGI SABQI BESOK',
      prevFrozen, prevFrozenForNextDay, prevFrozenExternal, prevManualFrozen,
      prevManzilFailed, prevSabqiFailed, prevSabqiDawnPassed, prevSubStep,
      blockId: 'primary_hifz', timerKey: stepKey, timerRec: prevStepTimer, prevStep2Timer, windowRec: prevWinTimer
    });
  }

  saveState(appState);
  syncSettingsDrawerUI();
  render();
}

export function shiftActiveSpanIndex(delta) {
  const spans = lastRenderedSpanMeta && Array.isArray(lastRenderedSpanMeta.spans)
    ? lastRenderedSpanMeta.spans
    : [];
  if (spans.length <= 1) return;
  const next = Math.max(0, Math.min(spans.length - 1, activeSpanIndex + delta));
  if (next !== activeSpanIndex) {
    setActiveSpanIndex(next);
    render();
  }
}

export function openQuranForActiveSpan() {
  const span = lastRenderedSpanMeta && lastRenderedSpanMeta.activeSpan;
  if (span && span.startPage) {
    openQuranReader({ jumpOverride: { page: span.startPage, ref: span.startRef || null } });
  } else {
    openQuranReader();
  }
}

// [MULTI-SPAN-STEP-NAV] Navigasi terpadu untuk Pratinjau Fajar/Tidur (Manzil <-> Sabqi <-> Sabaq)
// maupun blok kustom Hifz 2-bagian (1. ULANGI MANZIL <-> 2. ULANGI SABQI); murni navigasi tanpa mengubah status evaluasi.
export function handleNavSpanStep(delta) {
  const meta = lastRenderedSpanMeta;
  if (!meta) return;
  if (meta.previewStepNav) {
    const { totalSteps, curStepIdx } = meta.previewStepNav;
    const spans = Array.isArray(meta.spans) ? meta.spans : [];
    if (delta > 0) {
      if (activeSpanIndex < spans.length - 1) {
        setActiveSpanIndex(activeSpanIndex + 1);
        render();
      } else if (curStepIdx < totalSteps - 1) {
        setPreviewSubStep(curStepIdx + 1);
        setActiveSpanIndex(0);
        render();
      }
    } else if (delta < 0) {
      if (activeSpanIndex > 0) {
        setActiveSpanIndex(activeSpanIndex - 1);
        render();
      } else if (curStepIdx > 0) {
        setPreviewSubStep(curStepIdx - 1);
        setPendingNavToLastSpan(true);
        render();
      }
    }
    return;
  }
  if (meta.customHifzNav) {
    const { parts, curPartIdx } = meta.customHifzNav;
    const spans = Array.isArray(meta.spans) ? meta.spans : [];
    if (delta > 0) {
      if (activeSpanIndex < spans.length - 1) {
        setActiveSpanIndex(activeSpanIndex + 1);
        render();
      } else if (curPartIdx < parts.length - 1) {
        setCustomHifzPartIndex(curPartIdx + 1);
        setActiveSpanIndex(0);
        render();
      }
    } else if (delta < 0) {
      if (activeSpanIndex > 0) {
        setActiveSpanIndex(activeSpanIndex - 1);
        render();
      } else if (curPartIdx > 0) {
        setCustomHifzPartIndex(curPartIdx - 1);
        setPendingNavToLastSpan(true);
        render();
      }
    }
    return;
  }
  shiftActiveSpanIndex(delta);
}

export function handleGateDecision(decisionType) {
  const now = new Date();
  const prevPhase = resolveAutoHifzPhase(appState);
  const isSunday = now.getDay() === 0;
  const prevSubStep = appState.primarySubStep;
  const prevDay = appState.phaseDay;
  const prevTargetRange = normalizeTargetRange(appState.targetRange);
  const prevMemorizedUnits = JSON.parse(JSON.stringify(appState.memorizedUnits || []));
  const prevPriorJuzList = [...(appState.priorJuzList || [])];
  const prevFrozen = Boolean(appState.sabaqFrozen);
  const prevFrozenForNextDay = Boolean(appState.sabaqFrozenForNextDay);
  const prevFrozenExternal = Boolean(appState.sabaqFrozenExternal);
  const prevManualFrozen = Boolean(appState.sabaqManualFrozen);
  const prevManzilFailed = Boolean(appState.manzilFailedToday);
  const prevSabqiFailed = Boolean(appState.sabqiFailedToday);
  const prevManzilDawnPassed = Boolean(appState.manzilDawnPassedToday);
  const prevManzilMaghribPassed = Boolean(appState.manzilMaghribPassedToday);
  const prevSabqiDawnPassed = Boolean(appState.sabqiDawnPassedToday);
  const prevGateResult = appState.gateResultToday;
  const prevGateAdvancedDate = appState.gateAdvancedDate;
  const prevManzilCursor = appState.manzilCursor ? { ...appState.manzilCursor } : null;
  const alreadyCompletedGate = appState.completedBlocksToday.includes('presleep_gate');

  if (!alreadyCompletedGate) appState.completedBlocksToday.push('presleep_gate');

  const mGateStatus = getDailyManzilStatus(appState, now);
  const sGateStatus = getDailySabqiStatus(appState);
  let effectiveDecision = decisionType;
  if ((effectiveDecision === 'passed' || effectiveDecision === 'sabaq_repeat')
      && (mGateStatus.manzilNotPassed || sGateStatus.sabqiNotPassed || appState.sabaqFrozen)) {
    effectiveDecision = 'stopped_done';
  }

  const hadLVPoolBefore = prevPhase === 3 && getLVManzilContext().pool.length > 0;
  const prevHV = prevPhase === 4 ? getHVContext() : null;
  const hadHVRosterBefore = prevPhase === 4
    && getHighVolumeMemorizedJuzList(prevHV.fullPages, prevHV.partial, prevHV.priorList, prevHV.targetRange).length > 0;

  const advanceManzilCursorForNextDay = (autoGraduatedJuz) => {
    if (appState.hifzPhase === 4) {
      if (prevPhase === 3 || !hadHVRosterBefore) {
        appState.manzilCursor = null;
        normalizeManzilCursor();
      } else {
        advanceHighVolumeManzilCursor();
      }
    } else if (!hadLVPoolBefore) {
      const lvCtx = getLVManzilContext();
      const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor());
      appState.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
    } else {
      if (autoGraduatedJuz !== null) {
        const lvCtx = getLVManzilContext();
        const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor());
        appState.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
      }
      advanceLowVolumeManzilCursor();
    }
  };

  const prevSabqiCount = getSabqiUnits(appState, appState.targetRange).length;

  if (effectiveDecision === 'passed') {
    appState.gateResultToday = 'passed';
    appState.gateAdvancedDate = getLocalDateString(now);
    appState.phaseDay += 1;

    if (!appState.sabqiFailedToday && prevSabqiCount > 0) {
      graduateAgedSabqiUnits(appState);
    }

    if (!appState.sabaqFrozen) {
      const curFrontier = deriveActiveFrontier(appState);
      const sunAuditOnly = isSunday && !curFrontier.sundayNewSabaq;
      const curDesc = describeCurrentSabaqUnit(curFrontier);
      if (!sunAuditOnly && !curDesc.isCompleted) {
        const newUnit = curDesc.createMemorizedUnit();
        if (newUnit) {
          appState.memorizedUnits = insertMemorizedUnit(appState.memorizedUnits, newUnit);
        }
      }
    }

    const autoGraduatedJuz = finalizeTargetJuzGraduationIfDrained(prevSabqiCount, appState);
    appState.hifzPhase = resolveAutoHifzPhase(appState);
    advanceManzilCursorForNextDay(autoGraduatedJuz);
    appState.sabaqFrozen = Boolean(appState.sabaqManualFrozen);
    appState.sabaqFrozenForNextDay = Boolean(appState.sabaqManualFrozen);
    appState.sabaqFrozenExternal = Boolean(appState.sabaqManualFrozen);
    appState.manzilFailedToday = false;
    appState.sabqiFailedToday = false;
    appState.manzilDawnPassedToday = false;
    appState.manzilMaghribPassedToday = false;
    appState.sabqiDawnPassedToday = false;
  } else if (effectiveDecision === 'sabaq_repeat') {
    appState.gateResultToday = 'failed';
    appState.gateAdvancedDate = getLocalDateString(now);
    appState.phaseDay += 1;
    if (!appState.sabqiFailedToday && prevSabqiCount > 0) {
      graduateAgedSabqiUnits(appState);
    }
    const autoGraduatedJuz = finalizeTargetJuzGraduationIfDrained(prevSabqiCount, appState);
    appState.hifzPhase = resolveAutoHifzPhase(appState);
    advanceManzilCursorForNextDay(autoGraduatedJuz);
    appState.manzilFailedToday = false;
    appState.sabqiFailedToday = false;
    appState.manzilDawnPassedToday = false;
    appState.manzilMaghribPassedToday = false;
    appState.sabqiDawnPassedToday = false;
  } else if (effectiveDecision === 'stopped_done') {
    applyStoppedDayProgression(appState, now);
    appState.gateAdvancedDate = getLocalDateString(now);
    appState.gateResultToday = appState.sabaqManualFrozen ? 'sabaq_frozen' : 'passed';
    appState.manzilFailedToday = false;
    appState.sabqiFailedToday = false;
    appState.manzilDawnPassedToday = false;
    appState.manzilMaghribPassedToday = false;
    appState.sabqiDawnPassedToday = false;
    appState.sabaqFrozen = Boolean(appState.sabaqManualFrozen);
    appState.sabaqFrozenExternal = Boolean(appState.sabaqManualFrozen);
    appState.sabaqFrozenForNextDay = Boolean(appState.sabaqManualFrozen);
  } else {
    appState.gateResultToday = 'failed';
  }

  const gateLabels = {
    passed: 'SABAQ SELESAI',
    sabaq_repeat: 'ULANGI SABAQ BESOK',
    stopped_done: 'TUTUP HARI (SABAQ STOP)',
    failed: 'ULANGI SABAQ BESOK'
  };
  pushUndoAction({
    type: 'gate', label: gateLabels[effectiveDecision] || 'EVALUASI',
    prevPhase, prevSubStep, prevDay, prevTargetRange, prevMemorizedUnits, prevPriorJuzList,
    prevFrozen, prevFrozenForNextDay, prevFrozenExternal, prevManualFrozen,
    prevManzilFailed, prevSabqiFailed, prevManzilDawnPassed, prevManzilMaghribPassed, prevSabqiDawnPassed,
    prevGateResult, prevGateAdvancedDate, prevManzilCursor,
    addedBlock: !alreadyCompletedGate
  });

  saveState(appState);
  syncSettingsDrawerUI();
  render();
}
