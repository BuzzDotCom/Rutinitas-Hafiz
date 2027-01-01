import {
  getLocalDateString,
  toMinutes,
  minutesToHHMM,
  formatHMS,
  formatDisplayTime,
  shiftDateByDays
} from '../lib/time.js';
import {
  SHOW_SPAN_NAV_BEFORE_START,
  DEFAULT_MANUAL_PRAYER_TIMES
} from '../state/constants.js';
import {
  t,
  normalizeLang,
  getPrayerLabel,
  getDayName,
  getMonthName,
  formatDurationMins,
  formatProfileDisplayName,
  formatGpsLabelDisplay
} from '../i18n/core.js';
import {
  SURAHS_114,
  getSurahByNumber,
  getCumulativeAyahIndex,
  getJuzNumberForPage,
  getJuzNumberForSurahAyah,
  getSurahAyahFromCumIndex,
  estimatePageForSurahAyah,
  getPageEdgeAyah
} from '../data/mushaf.js';
import { getStaticPageLineBounds, getStaticLineBoundaryAyah } from '../data/mushaf-line-map.js';
import { parsePriorJuzList, mergeCumRanges } from '../domain/interval-math.js';
import { getActivePrayerTimes } from '../domain/prayer-calc.js';
import {
  normalizeCustomRoutine,
  syncActiveRoutineProfileStore,
  resolveAnchorStartMins,
  getEffectiveRoutineDisplay,
  formatAnchorHuman
} from '../domain/routine-model.js';
import {
  deriveActiveFrontier,
  describeCurrentSabaqUnit,
  getSabaqHighlight,
  getSabaqCumRanges,
  getPageDivisionLineRange,
  formatBarisSpanText,
  formatMemorizedUnitShort,
  buildLineGroupSpans
} from '../domain/sabaq-engine.js';
import { getSabqiUnits, getSabqiUnitPageSpan } from '../domain/sabqi-engine.js';
import {
  resolveAutoHifzPhase,
  getActiveLVPace,
  getLVManzilContext,
  getManzilJuzCursor,
  getMemorizedPageSet,
  groupPageRuns,
  getHighVolumeMemorizedJuzList,
  getHVContext,
  getHighVolumeDailyRange,
  hvPace,
  hvHasMaghribManzil,
  getDawnHifzWindow,
  getHifzPrescription,
  getPrimaryHifzWindowMins,
  getDawnHifzStepDurations,
  getReadingDurationMins,
  formatReadingTargetForDisplay,
  getCustomHifzBlockView
} from '../domain/manzil-engine.js';
import {
  getDayBounds,
  getWakeAnchorMins,
  getDailyManzilStatus,
  getDailySabqiStatus,
  buildDailySchedule,
  getPrimaryHifzMilestoneInfo,
  getPrimaryHifzWindowStatus,
  getBlockDurationSecs,
  getBlockTimerKey,
  getCurrentOrNextBlock
} from '../domain/schedule-engine.js';
import {
  IBADAH_PRAYER_KEYS,
  IBADAH_QUALITY_CODES,
  IBADAH_SUNNAH_IDS,
  IBADAH_RAWATIB_MAX,
  hasAnyIbadahPresetEnabled,
  getIbadahPresetsForDay,
  getActivePrayerWindowKey,
  getElapsedPrayerKeysForDate,
  computeIbadahStats,
  normalizeIbadahPresets,
  normalizeIbadahLogs
} from '../domain/ibadah.js';

export function normalizeUiCtx(rawUi) {
  const src = (rawUi && typeof rawUi === 'object' && !Array.isArray(rawUi)) ? rawUi : {};
  return {
    lockScreenSurfaceEnabled: Boolean(src.lockScreenSurfaceEnabled),
    notificationSurfaceEnabled: src.notificationSurfaceEnabled !== false,
    storageWarning: Boolean(src.storageWarning),
    lastBackupMeta: (src.lastBackupMeta && typeof src.lastBackupMeta === 'object') ? src.lastBackupMeta : null,
    isContentUri: Boolean(src.isContentUri),
    hasAndroidBridge: Boolean(src.hasAndroidBridge),
    previewSubStep: Number.isInteger(src.previewSubStep) && src.previewSubStep >= 0 ? src.previewSubStep : 0,
    activeSpanIndex: Number.isInteger(src.activeSpanIndex) && src.activeSpanIndex >= 0 ? src.activeSpanIndex : 0,
    lastSpanContextKey: typeof src.lastSpanContextKey === 'string' ? src.lastSpanContextKey : '',
    customHifzPartIndex: Number.isInteger(src.customHifzPartIndex) && src.customHifzPartIndex >= 0 ? src.customHifzPartIndex : 0,
    lastCustomHifzContextKey: typeof src.lastCustomHifzContextKey === 'string' ? src.lastCustomHifzContextKey : '',
    pendingNavToLastSpan: Boolean(src.pendingNavToLastSpan),
    lastRenderedBlockId: typeof src.lastRenderedBlockId === 'string' ? src.lastRenderedBlockId : null,
    stateMutationEpoch: Number.isFinite(Number(src.stateMutationEpoch)) ? Number(src.stateMutationEpoch) : 0,
    activeHifzListTab: src.activeHifzListTab === 'manzil' ? 'manzil' : 'sabqi',
    selectedScheduleDay: Number.isInteger(src.selectedScheduleDay) ? (((src.selectedScheduleDay % 7) + 7) % 7) : null,
    selectedDayStr: typeof src.selectedDayStr === 'string' ? src.selectedDayStr : null,
    selectedMonthKey: typeof src.selectedMonthKey === 'string' ? src.selectedMonthKey : null
  };
}

function getDateForDowFromNow(dow, now) {
  const safeDow = ((Math.round(Number(dow) || 0) % 7) + 7) % 7;
  const diff = safeDow - now.getDay();
  return diff === 0 ? now : shiftDateByDays(now, diff);
}

function resolveUndoActionLabel(act, lang) {
  if (!act || lang !== 'en') return act && act.label ? act.label : '';
  const map = {
    'MANZIL SELESAI': 'MANZIL PASSED',
    'SABQI SELESAI': 'SABQI PASSED',
    'MANZIL MAGHRIB LANCAR': 'MAGHRIB MANZIL PASSED',
    'ULANGI MANZIL BESOK': 'REPEAT MANZIL TOMORROW',
    'ULANGI SABQI BESOK': 'REPEAT SABQI TOMORROW',
    'SABAQ SELESAI': 'SABAQ PASSED',
    'ULANGI SABAQ BESOK': 'REPEAT SABAQ TOMORROW',
    'TUTUP HARI (SABAQ STOP)': 'CLOSE DAY (SABAQ PAUSED)',
    'EVALUASI': 'EVALUATION',
    'STOP SABAQ': 'PAUSE SABAQ',
    'BUKA SABAQ': 'RESUME SABAQ',
    'MULAI TIMER': 'START TIMER',
    'ATUR ULANG': 'RESET TIMER',
    'HAFALAN SELESAI': 'HIFZ DONE',
    'BACAAN SELESAI': 'READING DONE',
    'SELESAI': 'DONE'
  };
  return map[act.label] || act.label || '';
}

function computeStepNoteText(stepData, hasStepBounds, isEn) {
  const cueStr = String((stepData && stepData.cue) || '').trim();
  const shouldShowNote = !hasStepBounds || cueStr.includes('⚠') || cueStr.startsWith('Target ·') || cueStr.startsWith('Maghrib ·') || cueStr.includes('selesai') || cueStr.includes('completed');
  const rawNoteText = !hasStepBounds
    ? (cueStr || (stepData && stepData.target) || (isEn ? 'No active items yet' : 'Belum ada antrean baru'))
    : cueStr;
  const noteText = !hasStepBounds
    ? rawNoteText.replace(/^(?:Belum ada (?:Juz di )?Manzil|No (?:Juz in )?Manzil yet)\s*·\s*/u, '')
    : rawNoteText;
  return { shouldShowNote, noteText };
}

function formatSpanLockScreenText(curSpan, isEn) {
  if (!curSpan || !curSpan.startText || !curSpan.finishText) return '';
  const startWord = isEn ? 'Start' : 'Mulai';
  const finishWord = isEn ? 'Finish' : 'Selesai';
  const startSub = curSpan.startSub ? ` (${curSpan.startSub})` : '';
  const finishSub = curSpan.finishSub ? ` (${curSpan.finishSub})` : '';
  return `${startWord} ${curSpan.startText}${startSub} → ${finishWord} ${curSpan.finishText}${finishSub}`;
}

function buildLockScreenPayload(plan, block, activeHifz, curSpan, isActive, isSleepLock, isHifzActive, isMaghribManzilBlock, selection, nextPrayer, tf, isEn) {
  const isLockScreenActive = isActive && (!isSleepLock || Boolean(activeHifz));
  const nextPrayerLabel = `${nextPrayer.name} ${formatDisplayTime(nextPrayer.time, tf)}`;
  let hifzTargetText = '';
  if (isHifzActive && (block.isPrimaryHifz || (isSleepLock && activeHifz))) {
    hifzTargetText = formatSpanLockScreenText(curSpan, isEn);
    if (!hifzTargetText) {
      const { noteText } = computeStepNoteText(plan.stepData, false, isEn);
      hifzTargetText = String(noteText || '').replace(/\s*\n\s*/gu, ' · ').trim();
    }
  } else if ((!isHifzActive && (block.id === 'primary_hifz' || (isSleepLock && activeHifz))) || (isHifzActive && isMaghribManzilBlock)) {
    const canShowRxBounds = plan.branch === 'custom_hifz'
      ? Boolean(curSpan && curSpan.startText && curSpan.finishText)
      : (plan.branch === 'standard_rx' && Boolean(plan.effTarget && curSpan && curSpan.startText && curSpan.finishText));
    if (canShowRxBounds) {
      hifzTargetText = formatSpanLockScreenText(curSpan, isEn);
    }
  }
  const lockScreenText = hifzTargetText
    ? hifzTargetText
    : selection.timerRunning
      ? (selection.targetSecs > 0
          ? `${isEn ? 'Timer running' : 'Timer berjalan'} · ${nextPrayerLabel}`
          : `${isEn ? 'Timer finished' : 'Timer selesai'} · ${nextPrayerLabel}`)
      : `${isEn ? 'Until' : 'Sampai'} ${formatDisplayTime(block.end, tf)} · ${nextPrayerLabel}`;
  const lockScreenTitle = isSleepLock && activeHifz
    ? (isHifzActive
        ? (isEn ? 'Fajr Memorization' : 'Hafalan Subuh')
        : (isEn ? 'Fajr Reading' : 'Bacaan Subuh'))
    : String(block.title || (isEn ? 'Routine' : 'Rutinitas')).trim();
  const lockScreenSeconds = selection.timerRunning ? Math.max(0, Math.floor(selection.targetSecs)) : 0;
  const lockScreenTimerRunning = Boolean(selection.timerRunning && selection.targetSecs > 0);
  return { lockScreenTitle, lockScreenText, lockScreenSeconds, isLockScreenActive, lockScreenTimerRunning };
}

function formatHifzOverrunLabel(stepIdx, isAuditStep, overrunSecs, lang) {
  const isEn = lang === 'en';
  const plusStr = `+${formatHMS(overrunSecs)}`;
  if (stepIdx === 0) return isEn ? `MANZIL TIME UP · ${plusStr}` : `BATAS MANZIL HABIS · ${plusStr}`;
  if (stepIdx === 1) return isEn ? `SABQI TIME UP · ${plusStr}` : `BATAS SABQI HABIS · ${plusStr}`;
  if (isAuditStep) return isEn ? `AUDIT TIME UP · ${plusStr}` : `BATAS AUDIT HABIS · ${plusStr}`;
  return isEn ? `SABAQ TIME UP · ${plusStr}` : `BATAS SABAQ HABIS · ${plusStr}`;
}

export function computeHomeViewData(state, rawUi, now) {
  const ui = normalizeUiCtx(rawUi);
  const schedule = buildDailySchedule(state, now);
  const selection = getCurrentOrNextBlock(state, now, schedule);
  const block = selection.block;
  const activeHifz = selection.tomorrowSchedule
    ? selection.tomorrowSchedule.hifz
    : (selection.previewSchedule ? selection.previewSchedule.hifz : schedule.hifz);

  const isActive = selection.status === 'ACTIVE';
  const isTomorrow = selection.status === 'TOMORROW';
  const isSleepLock = block.id === 'sleep_block';
  const isHifzActive = Boolean(state && state.hifzEnabled);
  const showStepperPreview = isHifzActive && (block.isPrimaryHifz || (isSleepLock && Boolean(activeHifz)));

  const blockChanged = ui.lastRenderedBlockId !== block.id;
  const effPreviewSubStep = blockChanged ? 0 : ui.previewSubStep;
  const effCustomHifzPartIndex = blockChanged ? 0 : ui.customHifzPartIndex;
  const effPendingNav = blockChanged ? false : ui.pendingNavToLastSpan;
  const effLastCustomCtxKey = blockChanged ? '' : ui.lastCustomHifzContextKey;

  if (showStepperPreview) {
    const isPreviewingNext = !isActive || isSleepLock;
    const shownStepIdx = isPreviewingNext
      ? (effPreviewSubStep % activeHifz.totalSteps)
      : Math.min(state.primarySubStep, activeHifz.totalSteps - 1);
    const stepData = activeHifz.steps[shownStepIdx];
    const isAuditStep3Displayed = Boolean(shownStepIdx === 2 && stepData && stepData.isSundayAudit);
    const stepSpans = Array.isArray(stepData.spans) && stepData.spans.length
      ? stepData.spans
      : (stepData.startText && stepData.finishText
          ? [{ startText: stepData.startText, startSub: stepData.startSub, finishText: stepData.finishText, finishSub: stepData.finishSub, startPage: null, startRef: null }]
          : []);
    const spanCtxKey = `step:${block.id}:${selection.status}:${shownStepIdx}:${stepSpans.map((sp) => `${sp.startText}->${sp.finishText}`).join('|')}`;
    const ctxChanged = spanCtxKey !== ui.lastSpanContextKey;
    const nextSpanIndex = ctxChanged
      ? (effPendingNav ? Math.max(0, stepSpans.length - 1) : 0)
      : (ui.activeSpanIndex >= stepSpans.length ? Math.max(0, stepSpans.length - 1) : ui.activeSpanIndex);
    const nextPendingNav = ctxChanged ? false : effPendingNav;
    const curSpan = stepSpans[nextSpanIndex] || null;
    const previewStepNavMeta = isPreviewingNext
      ? { totalSteps: activeHifz.totalSteps, curStepIdx: shownStepIdx, steps: activeHifz.steps }
      : null;
    let leftBtnAction = 'none';
    if (!isPreviewingNext) {
      const hasMultiSpan = stepSpans.length > 1;
      if (shownStepIdx === 0) {
        leftBtnAction = (selection.timerRunning && hasMultiSpan) ? 'span_prev' : 'none';
      } else if (shownStepIdx === 1) {
        leftBtnAction = (selection.timerRunning && hasMultiSpan && nextSpanIndex > 0) ? 'span_prev' : 'step_back';
      } else {
        const isAuditSpanPrev = Boolean(selection.timerRunning && isAuditStep3Displayed && hasMultiSpan && nextSpanIndex > 0);
        leftBtnAction = isAuditSpanPrev ? 'span_prev' : 'step_back';
      }
    } else if (stepSpans.length > 1 || (previewStepNavMeta && previewStepNavMeta.totalSteps > 1)) {
      leftBtnAction = 'span_prev';
    }
    const spanMeta = {
      spans: stepSpans,
      spanIndex: nextSpanIndex,
      activeSpan: curSpan,
      stepOrBlock: 'step',
      partKey: `step:${shownStepIdx}`,
      leftBtnAction,
      previewStepNav: previewStepNavMeta,
      customHifzNav: null,
      renderedAtMutationEpoch: ui.stateMutationEpoch,
      renderedBlockId: block.id,
      renderedStatus: selection.status
    };
    return {
      schedule,
      selection,
      block,
      activeHifz,
      isActive,
      isTomorrow,
      isSleepLock,
      isHifzActive,
      showStepperPreview,
      branch: 'stepper',
      isPreviewingNext,
      shownStepIdx,
      stepData,
      isAuditStep3Displayed,
      currentDisplaySpans: stepSpans,
      curSpan,
      activeSpanIdx: nextSpanIndex,
      previewStepNavMeta,
      customHifzNavMeta: null,
      uiPatch: {
        lastRenderedBlockId: block.id,
        previewSubStep: effPreviewSubStep,
        customHifzPartIndex: 0,
        lastCustomHifzContextKey: '',
        activeSpanIndex: nextSpanIndex,
        lastSpanContextKey: spanCtxKey,
        pendingNavToLastSpan: nextPendingNav,
        lastRenderedSpanMeta: spanMeta
      }
    };
  }

  if (block.id === 'presleep_gate' && isActive) {
    const curGateSabaq = deriveActiveFrontier(state);
    const curGateDesc = describeCurrentSabaqUnit(curGateSabaq);
    const sunAuditOnly = now.getDay() === 0 && !curGateSabaq.sundayNewSabaq;
    const mGateStatus = getDailyManzilStatus(state, now);
    const sGateStatus = getDailySabqiStatus(state);
    const validSabqiCount = sGateStatus.validSabqiCount;
    const manualFrozen = Boolean(state.sabaqManualFrozen);
    const frozenNow = Boolean(state.sabaqFrozen);
    const sabaqStopped = mGateStatus.manzilNotPassed || sGateStatus.sabqiNotPassed || frozenNow;
    const hasAnyManzilToday = mGateStatus.hasDawnManzil || mGateStatus.hasMaghribManzil;
    const effManzilNotPassed = hasAnyManzilToday && mGateStatus.manzilNotPassed;
    const effSabqiNotPassed = validSabqiCount > 0 && sGateStatus.sabqiNotPassed;

    let gateMode = 'sabaq';
    let spanCtxKey = `gate:sabaq:${curGateDesc.startText}:${curGateDesc.finishText}`;
    let gateSpans = [];
    if (sabaqStopped) {
      gateMode = 'stopped';
      spanCtxKey = `gate:stopped:${block.id}`;
    } else if (curGateDesc.isCompleted) {
      gateMode = 'completed';
      spanCtxKey = `gate:done:${block.id}`;
    } else if (sunAuditOnly) {
      gateMode = 'audit';
      spanCtxKey = `gate:audit:${block.id}`;
    } else if (curGateDesc.startText && curGateDesc.finishText) {
      gateSpans = [{
        startText: curGateDesc.startText,
        startSub: curGateDesc.startSub,
        finishText: curGateDesc.finishText,
        finishSub: curGateDesc.finishSub,
        startPage: curGateDesc.startPage || curGateDesc.approxPage || 1,
        startRef: curGateDesc.startRef || null
      }];
    }
    const spanMeta = {
      spans: gateSpans,
      spanIndex: 0,
      activeSpan: gateSpans[0] || null,
      stepOrBlock: 'rx',
      partKey: gateMode === 'sabaq' ? 'gate:sabaq' : '',
      leftBtnAction: 'none',
      previewStepNav: null,
      customHifzNav: null,
      renderedAtMutationEpoch: ui.stateMutationEpoch,
      renderedBlockId: block.id,
      renderedStatus: selection.status
    };
    return {
      schedule,
      selection,
      block,
      activeHifz,
      isActive,
      isTomorrow,
      isSleepLock,
      isHifzActive,
      showStepperPreview,
      branch: 'gate',
      gateMode,
      curGateSabaq,
      curGateDesc,
      sGateStatus,
      validSabqiCount,
      manualFrozen,
      hasAnyManzilToday,
      effManzilNotPassed,
      effSabqiNotPassed,
      isAuditStep3Displayed: false,
      currentDisplaySpans: gateSpans,
      curSpan: gateSpans[0] || null,
      activeSpanIdx: 0,
      previewStepNavMeta: null,
      customHifzNavMeta: null,
      uiPatch: {
        lastRenderedBlockId: block.id,
        previewSubStep: effPreviewSubStep,
        customHifzPartIndex: 0,
        lastCustomHifzContextKey: '',
        activeSpanIndex: 0,
        lastSpanContextKey: spanCtxKey,
        pendingNavToLastSpan: false,
        lastRenderedSpanMeta: spanMeta
      }
    };
  }

  const isTomPreview = Boolean(selection.tomorrowSchedule || selection.previewSchedule);
  const customView = getCustomHifzBlockView(state, activeHifz, block, isTomPreview);
  if (customView && customView.parts.length >= 1) {
    const customCtxKey = `chv:${block.id}:${selection.status}:${customView.mode}:${customView.parts.map((pt) => `${pt.kind}:${pt.spans.map((sp) => `${sp.startText}->${sp.finishText}`).join('|')}`).join('||')}`;
    const customChanged = customCtxKey !== effLastCustomCtxKey;
    const rawPartIdx = customChanged ? 0 : effCustomHifzPartIndex;
    const nextCustomPartIdx = Math.max(0, Math.min(customView.parts.length - 1, rawPartIdx));
    const curSpanBase = customChanged ? 0 : ui.activeSpanIndex;
    const curPendingBase = customChanged ? false : effPendingNav;
    const activeCustomPart = customView.parts[nextCustomPartIdx];
    const rxSpans = Array.isArray(activeCustomPart.spans) ? activeCustomPart.spans : [];
    const rxCtxKey = `rx:${block.id}:${selection.status}:${customView.mode}:part${nextCustomPartIdx}:${rxSpans.map((sp) => `${sp.startText}->${sp.finishText}`).join('|')}`;
    const rxCtxChanged = rxCtxKey !== ui.lastSpanContextKey;
    const nextSpanIndex = rxCtxChanged
      ? (curPendingBase ? Math.max(0, rxSpans.length - 1) : 0)
      : (curSpanBase >= rxSpans.length ? Math.max(0, rxSpans.length - 1) : curSpanBase);
    const nextPendingNav = rxCtxChanged ? false : curPendingBase;
    const curRxSpan = rxSpans[nextSpanIndex] || null;
    const customHifzNavMeta = { mode: customView.mode, parts: customView.parts, curPartIdx: nextCustomPartIdx };
    const spanMeta = {
      spans: rxSpans,
      spanIndex: nextSpanIndex,
      activeSpan: curRxSpan,
      stepOrBlock: 'rx',
      partKey: `custom:${customView.mode}:${nextCustomPartIdx}`,
      leftBtnAction: (rxSpans.length > 1 || customHifzNavMeta.parts.length > 1) ? 'span_prev' : 'none',
      previewStepNav: null,
      customHifzNav: customHifzNavMeta,
      renderedAtMutationEpoch: ui.stateMutationEpoch,
      renderedBlockId: block.id,
      renderedStatus: selection.status
    };
    return {
      schedule,
      selection,
      block,
      activeHifz,
      isActive,
      isTomorrow,
      isSleepLock,
      isHifzActive,
      showStepperPreview,
      branch: 'custom_hifz',
      activeCustomPart,
      isAuditStep3Displayed: false,
      currentDisplaySpans: rxSpans,
      curSpan: curRxSpan,
      activeSpanIdx: nextSpanIndex,
      previewStepNavMeta: null,
      customHifzNavMeta,
      uiPatch: {
        lastRenderedBlockId: block.id,
        previewSubStep: effPreviewSubStep,
        customHifzPartIndex: nextCustomPartIdx,
        lastCustomHifzContextKey: customCtxKey,
        activeSpanIndex: nextSpanIndex,
        lastSpanContextKey: rxCtxKey,
        pendingNavToLastSpan: nextPendingNav,
        lastRenderedSpanMeta: spanMeta
      }
    };
  }

  const sleepReadPreview = isSleepLock && !isHifzActive && Boolean(activeHifz);
  const effTarget = sleepReadPreview ? activeHifz.targetShort : block.hifzTarget;
  const effTargetStart = sleepReadPreview ? activeHifz.targetStart : block.hifzTargetStart;
  const effTargetStartSub = sleepReadPreview ? activeHifz.targetStartSub : block.hifzTargetStartSub;
  const effTargetFinish = sleepReadPreview ? activeHifz.targetFinish : block.hifzTargetFinish;
  const effTargetFinishSub = sleepReadPreview ? activeHifz.targetFinishSub : block.hifzTargetFinishSub;
  const rawRxSpans = sleepReadPreview
    ? (Array.isArray(activeHifz.targetSpans) ? activeHifz.targetSpans : [])
    : (Array.isArray(block.hifzTargetSpans) ? block.hifzTargetSpans : []);
  const rxSpans = rawRxSpans.length
    ? rawRxSpans
    : (effTargetStart && effTargetFinish
        ? [{ startText: effTargetStart, startSub: effTargetStartSub, finishText: effTargetFinish, finishSub: effTargetFinishSub, startPage: null, startRef: null }]
        : []);
  const rxCtxKey = `rx:${block.id}:${selection.status}:${isHifzActive ? 1 : 0}:${sleepReadPreview ? 1 : 0}:${rxSpans.map((sp) => `${sp.startText}->${sp.finishText}`).join('|')}`;
  const rxCtxChanged = rxCtxKey !== ui.lastSpanContextKey;
  const nextSpanIndex = rxCtxChanged
    ? 0
    : (ui.activeSpanIndex >= rxSpans.length ? Math.max(0, rxSpans.length - 1) : ui.activeSpanIndex);
  const nextPendingNav = rxCtxChanged ? false : effPendingNav;
  const curRxSpan = rxSpans[nextSpanIndex] || null;
  const spanMeta = {
    spans: rxSpans,
    spanIndex: nextSpanIndex,
    activeSpan: curRxSpan,
    stepOrBlock: 'rx',
    partKey: 'rx',
    leftBtnAction: rxSpans.length > 1 ? 'span_prev' : 'none',
    previewStepNav: null,
    customHifzNav: null,
    renderedAtMutationEpoch: ui.stateMutationEpoch,
    renderedBlockId: block.id,
    renderedStatus: selection.status
  };
  return {
    schedule,
    selection,
    block,
    activeHifz,
    isActive,
    isTomorrow,
    isSleepLock,
    isHifzActive,
    showStepperPreview,
    branch: 'standard_rx',
    sleepReadPreview,
    effTarget,
    isAuditStep3Displayed: false,
    currentDisplaySpans: rxSpans,
    curSpan: curRxSpan,
    activeSpanIdx: nextSpanIndex,
    previewStepNavMeta: null,
    customHifzNavMeta: null,
    uiPatch: {
      lastRenderedBlockId: block.id,
      previewSubStep: effPreviewSubStep,
      customHifzPartIndex: 0,
      lastCustomHifzContextKey: '',
      activeSpanIndex: nextSpanIndex,
      lastSpanContextKey: rxCtxKey,
      pendingNavToLastSpan: nextPendingNav,
      lastRenderedSpanMeta: spanMeta
    }
  };
}

export function selectHomeViewModel(state, rawUi, now) {
  const ui = normalizeUiCtx(rawUi);
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  const nowMs = now.getTime();
  const plan = computeHomeViewData(state, ui, now);
  const {
    schedule,
    selection,
    block,
    activeHifz,
    isActive,
    isTomorrow,
    isSleepLock,
    isHifzActive,
    showStepperPreview,
    isAuditStep3Displayed,
    currentDisplaySpans,
    curSpan,
    activeSpanIdx,
    previewStepNavMeta,
    customHifzNavMeta
  } = plan;

  const pt = schedule.prayerTimes;
  const prayerOrder = [
    { key: 'subuh',   name: getPrayerLabel('subuh', lang, true),   time: pt.subuh,   mins: toMinutes(pt.subuh) },
    { key: 'dzuhur',  name: getPrayerLabel('dzuhur', lang, true),  time: pt.dzuhur,  mins: toMinutes(pt.dzuhur) },
    { key: 'ashar',   name: getPrayerLabel('ashar', lang, true),   time: pt.ashar,   mins: toMinutes(pt.ashar) },
    { key: 'maghrib', name: getPrayerLabel('maghrib', lang, true), time: pt.maghrib, mins: toMinutes(pt.maghrib) },
    { key: 'isya',    name: getPrayerLabel('isya', lang, true),    time: pt.isya,    mins: toMinutes(pt.isya) }
  ];
  const curMins = (now.getHours() * 60) + now.getMinutes();
  let prevPrayer = prayerOrder[prayerOrder.length - 1];
  let nextPrayer = prayerOrder[0];
  for (let i = 0; i < prayerOrder.length; i += 1) {
    if (curMins < prayerOrder[i].mins) {
      nextPrayer = prayerOrder[i];
      prevPrayer = i === 0 ? prayerOrder[prayerOrder.length - 1] : prayerOrder[i - 1];
      break;
    }
  }

  const hasPrayer5 = Boolean(state && state.ibadahPresets && state.ibadahPresets.prayer_5);
  const activePrayerKey = hasPrayer5 ? getActivePrayerWindowKey(pt, now) : null;
  const todayLog = (state && state.ibadahLogs && state.ibadahLogs[getLocalDateString(now)]) || null;
  const isActivePrayerLogged = Boolean(activePrayerKey && todayLog && todayLog.p && todayLog.p[activePrayerKey]);

  const isStartGatedBlock = Boolean(block.isPrimaryHifz || block.startGated);
  const timeSpanText = `${formatDisplayTime(block.start, tf)} → ${formatDisplayTime(block.end, tf)}`;
  let badgeLabel;
  let badgeIsNext = false;
  let badgeShowDot = false;
  if (isSleepLock) {
    badgeIsNext = true;
    badgeShowDot = false;
    badgeLabel = `${isEn ? 'LOCKED' : 'TERKUNCI'} · ${timeSpanText}`;
  } else if (isActive) {
    badgeIsNext = false;
    badgeShowDot = true;
    badgeLabel = block.shiftMins > 0
      ? `${isEn ? 'SHIFTED' : 'BERGESER'} · ${timeSpanText}`
      : `${isEn ? 'ACTIVE' : 'AKTIF'} · ${timeSpanText}`;
  } else if (isTomorrow) {
    badgeIsNext = true;
    badgeShowDot = false;
    badgeLabel = `${isEn ? 'TOMORROW' : 'BESOK'} · ${timeSpanText}`;
  } else {
    badgeIsNext = true;
    badgeShowDot = false;
    badgeLabel = `${isEn ? 'NEXT' : 'BERIKUTNYA'} · ${timeSpanText}`;
  }

  // Freeze / status banner
  const gateState = isHifzActive ? state.gateResultToday : null;
  const isSabaqFrozenNow = isHifzActive && Boolean(state.sabaqFrozen);
  let freezeBanner = { visible: false, isSabaqOnly: false, reasonText: '', dayText: '' };
  if (gateState === 'failed') {
    freezeBanner = {
      visible: true,
      isSabaqOnly: false,
      reasonText: isEn ? 'REPEAT SABAQ TOMORROW' : 'SABAQ DIULANG BESOK',
      dayText: isEn ? 'REPEAT TOMORROW' : 'ULANGI BESOK'
    };
  } else if (isSabaqFrozenNow) {
    const hasBannerManzil = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[0] && schedule.hifz.steps[0].hasManzilTarget);
    const hasBannerSabqi = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[1] && schedule.hifz.steps[1].hasSabqiTarget);
    const effBannerManzilFail = Boolean(state.manzilFailedToday) && hasBannerManzil;
    const effBannerSabqiFail = Boolean(state.sabqiFailedToday) && hasBannerSabqi;
    let reasonText;
    let dayText;
    if (effBannerManzilFail && effBannerSabqiFail) {
      reasonText = isEn ? 'REPEAT MANZIL & SABQI TOMORROW' : 'MANZIL & SABQI DIULANG BESOK';
      dayText = isEn ? 'SABAQ PAUSED' : 'SABAQ DIHENTIKAN';
    } else if (effBannerManzilFail) {
      reasonText = isEn ? 'REPEAT MANZIL TOMORROW' : 'MANZIL DIULANG BESOK';
      dayText = isEn ? 'SABAQ PAUSED' : 'SABAQ DIHENTIKAN';
    } else if (effBannerSabqiFail) {
      reasonText = isEn ? 'REPEAT SABQI TOMORROW' : 'SABQI DIULANG BESOK';
      dayText = isEn ? 'SABAQ PAUSED' : 'SABAQ DIHENTIKAN';
    } else {
      reasonText = isEn ? 'SABAQ PAUSED' : 'SABAQ DIHENTIKAN';
      dayText = isEn ? 'CHANGE IN SETTINGS' : 'UBAH DI PENGATURAN';
    }
    freezeBanner = { visible: true, isSabaqOnly: true, reasonText, dayText };
  } else if (gateState === 'failed_prev') {
    freezeBanner = {
      visible: true,
      isSabaqOnly: false,
      reasonText: isEn ? "YESTERDAY'S SABAQ NOT FLUENT" : 'SABAQ KEMARIN BELUM LANCAR',
      dayText: isEn ? 'REPEAT SABAQ' : 'ULANGI SABAQ'
    };
  } else if (gateState === 'unlogged_prev') {
    freezeBanner = {
      visible: true,
      isSabaqOnly: false,
      reasonText: isEn ? 'YESTERDAY UNLOGGED · DAY HELD' : 'KEMARIN BELUM DICATAT · TAHAN HARI',
      dayText: isEn ? 'LOG EVALUATION!' : 'ISI EVALUASI!'
    };
  } else if (ui.storageWarning) {
    freezeBanner = {
      visible: true,
      isSabaqOnly: false,
      reasonText: isEn ? 'STORAGE FULL · BACKUP SCHEDULE' : 'PENYIMPANAN PENUH · BACKUP JADWAL',
      dayText: isEn ? 'BACKUP' : 'CADANGKAN'
    };
  } else if (ui.isContentUri) {
    freezeBanner = {
      visible: true,
      isSabaqOnly: true,
      reasonText: isEn ? 'LIMITED VIEWER · OPEN IN BROWSER' : 'PENAMPIL TERBATAS · BUKA DI BROWSER',
      dayText: isEn ? 'DOWNLOAD BACKUP' : 'UNDUH CADANGAN'
    };
  }

  // Schedule warning banner
  const schedWarnParts = [];
  if (schedule.deferredBlocks && schedule.deferredBlocks.length > 0) {
    const defCnt = schedule.deferredBlocks.length;
    schedWarnParts.push(isEn
      ? `${defCnt} ${defCnt === 1 ? 'ACTIVITY EXCEEDS' : 'ACTIVITIES EXCEED'} BEDTIME`
      : `${defCnt} AKTIVITAS MELEBIHI WAKTU TIDUR`);
  }
  if (schedule.trimmedPct > 0 || schedule.compressionRatio < 1) {
    const cutPct = schedule.trimmedPct > 0 ? schedule.trimmedPct : Math.max(1, Math.round((1 - schedule.compressionRatio) * 100));
    schedWarnParts.push(isEn ? `TRIMMED ${cutPct}%` : `DIPANGKAS ${cutPct}%`);
  }
  const nonDeferredConflictCnt = Array.isArray(schedule.nonDeferredConflicts)
    ? schedule.nonDeferredConflicts.length
    : ((schedule.conflicts && schedule.conflicts.length) || 0);
  if (schedWarnParts.length === 0 && schedule.conflicts && schedule.conflicts.length > 0) {
    const cCnt = schedule.conflicts.length;
    schedWarnParts.push(isEn ? `CONFLICT: ${cCnt} ${cCnt === 1 ? 'ITEM' : 'ITEMS'}` : `BENTROK: ${cCnt} JADWAL`);
  } else if (schedWarnParts.length > 0 && nonDeferredConflictCnt > 0) {
    schedWarnParts.push(isEn ? `CONFLICTS ${nonDeferredConflictCnt}` : `BENTROK ${nonDeferredConflictCnt}`);
  }
  const scheduleWarnBanner = {
    visible: schedWarnParts.length > 0,
    text: schedWarnParts.join(' · '),
    actionText: schedWarnParts.length > 0 ? (isEn ? 'CHECK SCHEDULE' : 'CEK JADWAL') : ''
  };

  // Block card / stepper / prescription content
  let stepperCard = null;
  let prescriptionCard = null;
  let noteText = '';
  let showNote = false;
  let protocolText = '';
  let protocolIsPreviewBox = false;

  if (showStepperPreview) {
    const { isPreviewingNext, shownStepIdx, stepData } = plan;
    const hasStepBounds = Boolean(curSpan && curSpan.startText && curSpan.finishText);
    const noteRes = computeStepNoteText(stepData, hasStepBounds, isEn);
    showNote = Boolean(noteRes.shouldShowNote && noteRes.noteText);
    noteText = noteRes.noteText || '';
    stepperCard = {
      visible: true,
      label: isPreviewingNext
        ? `${stepData.label} · ${isEn ? 'PREVIEW' : 'PRATINJAU'} ${shownStepIdx + 1}/${activeHifz.totalSteps}`
        : stepData.label,
      isPreviewTap: Boolean(isPreviewingNext && activeHifz.totalSteps > 1),
      hasBounds: hasStepBounds,
      startText: hasStepBounds ? curSpan.startText : '',
      startSub: hasStepBounds ? (curSpan.startSub || '') : '',
      finishText: hasStepBounds ? curSpan.finishText : '',
      finishSub: hasStepBounds ? (curSpan.finishSub || '') : '',
      startPage: hasStepBounds ? (curSpan.startPage || null) : null,
      startRef: hasStepBounds ? (curSpan.startRef || null) : null,
      spans: currentDisplaySpans,
      activeSpanIdx
    };
  } else {
    const isStdPreview = !isActive || isTomorrow || isSleepLock;
    if (plan.branch === 'gate') {
      const {
        gateMode,
        curGateSabaq,
        curGateDesc,
        sGateStatus,
        validSabqiCount,
        manualFrozen,
        hasAnyManzilToday,
        effManzilNotPassed,
        effSabqiNotPassed
      } = plan;
      let kicker = '';
      let text = '';
      let hasBounds = false;
      let showText = true;
      if (gateMode === 'stopped') {
        kicker = isEn ? 'NEW MEMORIZATION PAUSED' : 'HAFALAN BARU DIHENTIKAN';
        const manualSuffix = manualFrozen
          ? (isEn ? ' Re-enable new memorization in Settings when ready to continue.' : ' Aktifkan kembali hafalan baru di Pengaturan saat siap lanjut.')
          : '';
        if (!effManzilNotPassed && !effSabqiNotPassed) {
          const coreMsg = (sGateStatus.sabqiDone && validSabqiCount > 0)
            ? (hasAnyManzilToday ? (isEn ? 'Manzil and Sabqi advance.' : 'Manzil dan Sabqi maju.') : (isEn ? 'Sabqi advances.' : 'Sabqi maju.'))
            : (hasAnyManzilToday ? (isEn ? 'Manzil advances.' : 'Manzil maju.') : '');
          const tailMsg = manualFrozen
            ? (isEn ? 'Re-enable new memorization in Settings when ready to continue.' : 'Aktifkan kembali hafalan baru di Pengaturan saat siap lanjut.')
            : (isEn ? 'New memorization is paused today.' : 'Hafalan baru dihentikan hari ini.');
          text = coreMsg ? `${coreMsg} ${manualFrozen ? tailMsg : ''}`.trim() : tailMsg;
        } else if (effManzilNotPassed && !effSabqiNotPassed) {
          const coreMsg = (sGateStatus.sabqiDone && validSabqiCount > 0)
            ? (isEn ? 'Manzil repeats tomorrow, while Sabqi advances.' : 'Manzil diulang besok, sedangkan Sabqi maju.')
            : (isEn ? 'Manzil repeats tomorrow.' : 'Manzil diulang besok.');
          text = `${coreMsg}${manualSuffix}`;
        } else if (!effManzilNotPassed && effSabqiNotPassed) {
          const coreMsg = hasAnyManzilToday
            ? (isEn ? 'Manzil advances, while Sabqi repeats tomorrow.' : 'Manzil maju, sedangkan Sabqi diulang besok.')
            : (isEn ? 'Sabqi repeats tomorrow.' : 'Sabqi diulang besok.');
          text = `${coreMsg}${manualSuffix}`;
        } else {
          const coreMsg = hasAnyManzilToday
            ? (isEn ? 'Manzil and Sabqi repeat tomorrow.' : 'Manzil dan Sabqi diulang besok.')
            : (isEn ? 'Sabqi repeats tomorrow.' : 'Sabqi diulang besok.');
          text = `${coreMsg}${manualSuffix}`;
        }
      } else if (gateMode === 'completed') {
        kicker = curGateSabaq.sabaqCompleted
          ? (isEn ? 'KHATAM 30 JUZ COMPLETED' : 'KHATAM 30 JUZ SELESAI')
          : (isEn ? 'MEMORIZATION TARGET COMPLETED' : 'TARGET HAFALAN SELESAI');
        text = validSabqiCount > 0
          ? (hasAnyManzilToday
              ? (isEn ? 'No new memorization. Closing today, advancing Manzil and Sabqi.' : 'Tidak ada hafalan baru. Menutup hari ini, memajukan Manzil dan Sabqi.')
              : (isEn ? 'No new memorization. Closing today, advancing Sabqi.' : 'Tidak ada hafalan baru. Menutup hari ini, memajukan Sabqi.'))
          : (curGateSabaq.sabaqCompleted
              ? (isEn ? 'All memorization targets and Sabqi have graduated to Manzil.' : 'Semua target hafalan dan Sabqi sudah lulus ke Manzil.')
              : (isEn ? 'Memorization target and Sabqi have graduated to Manzil.' : 'Target hafalan dan Sabqi sudah lulus ke Manzil.'));
        protocolText = isEn
          ? 'Select a new target in Hifz Settings anytime to continue memorizing.'
          : 'Pilih target baru di Pengaturan Hafalan kapan saja jika ingin menambah hafalan baru.';
      } else if (gateMode === 'audit') {
        kicker = isEn ? 'SUNDAY WEEKLY AUDIT' : 'EVALUASI PEKANAN MINGGU';
        text = isEn
          ? 'Sunday: Weekly Sabqi audit (no new memorization).'
          : 'Hari Minggu: Evaluasi pekanan Sabqi (tanpa hafalan baru).';
        if (hasAnyManzilToday && validSabqiCount > 0) protocolText = isEn ? 'Manzil and Sabqi advance.' : 'Manzil dan Sabqi maju.';
        else if (hasAnyManzilToday) protocolText = isEn ? 'Manzil advances.' : 'Manzil maju.';
        else if (validSabqiCount > 0) protocolText = isEn ? 'Sabqi advances.' : 'Sabqi maju.';
        else protocolText = isEn ? 'No Sabqi or Manzil items yet.' : 'Belum ada antrean Sabqi atau Manzil.';
      } else {
        kicker = isEn ? 'NEW MEMORIZATION EVALUATION (SABAQ)' : 'EVALUASI HAFALAN BARU (SABAQ)';
        text = formatReadingTargetForDisplay(curGateDesc.unitFull || curGateDesc.unitShort, lang);
        hasBounds = Boolean(curGateDesc.startText && curGateDesc.finishText);
        showText = !hasBounds;
      }
      prescriptionCard = {
        visible: true,
        isPreviewBox: isStdPreview,
        kicker,
        text,
        showText,
        hasBounds,
        startText: hasBounds ? curGateDesc.startText : '',
        startSub: hasBounds ? (curGateDesc.startSub || '') : '',
        finishText: hasBounds ? curGateDesc.finishText : '',
        finishSub: hasBounds ? (curGateDesc.finishSub || '') : '',
        startPage: hasBounds ? (curGateDesc.startPage || curGateDesc.approxPage || 1) : null,
        startRef: hasBounds ? (curGateDesc.startRef || null) : null,
        spans: currentDisplaySpans,
        activeSpanIdx
      };
    } else if (plan.branch === 'custom_hifz') {
      const { activeCustomPart } = plan;
      const hasBounds = Boolean(curSpan && curSpan.startText && curSpan.finishText);
      protocolText = block.protocol || '';
      prescriptionCard = {
        visible: true,
        isPreviewBox: isStdPreview,
        kicker: activeCustomPart.kicker || '',
        text: '',
        showText: false,
        hasBounds,
        startText: hasBounds ? curSpan.startText : '',
        startSub: hasBounds ? (curSpan.startSub || '') : '',
        finishText: hasBounds ? curSpan.finishText : '',
        finishSub: hasBounds ? (curSpan.finishSub || '') : '',
        startPage: hasBounds ? (curSpan.startPage || null) : null,
        startRef: hasBounds ? (curSpan.startRef || null) : null,
        spans: currentDisplaySpans,
        activeSpanIdx
      };
    } else {
      const { sleepReadPreview, effTarget } = plan;
      const needReadSabaqCheck = !isHifzActive && (block.id === 'primary_hifz' || sleepReadPreview);
      const readSabaqNorm = needReadSabaqCheck ? deriveActiveFrontier(state) : null;
      const readSabaqDesc = readSabaqNorm ? describeCurrentSabaqUnit(readSabaqNorm, lang) : null;
      const isReadBlockDone = Boolean(readSabaqDesc && readSabaqDesc.isCompleted);
      protocolIsPreviewBox = isStdPreview && !effTarget;
      protocolText = isReadBlockDone ? (readSabaqDesc.cue || block.protocol || '') : (block.protocol || '');
      if (effTarget) {
        const hasRxBounds = Boolean(curSpan && curSpan.startText && curSpan.finishText);
        const kicker = sleepReadPreview
          ? (isReadBlockDone
              ? (readSabaqNorm.sabaqCompleted
                  ? (isEn ? 'PREVIEW · KHATAM 30 JUZ COMPLETED' : 'PRATINJAU · KHATAM 30 JUZ SELESAI')
                  : (isEn ? 'PREVIEW · READING TARGET COMPLETED' : 'PRATINJAU · TARGET BACAAN SELESAI'))
              : (isEn ? "TOMORROW'S READING TARGET PREVIEW" : 'PRATINJAU TARGET BACAAN BESOK'))
          : (!isHifzActive
              ? (isReadBlockDone
                  ? (readSabaqNorm.sabaqCompleted
                      ? (isEn ? 'KHATAM 30 JUZ COMPLETED' : 'KHATAM 30 JUZ SELESAI')
                      : (isEn ? 'READING TARGET COMPLETED' : 'TARGET BACAAN SELESAI'))
                  : (isEn ? 'READING TARGET' : 'TARGET BACAAN'))
              : ((block.id === 'hv_maghrib_manzil' || block.id === 'lv_maghrib_manzil')
                  ? (isEn ? 'MAGHRIB MANZIL TARGET' : 'TARGET MANZIL MAGHRIB')
                  : (isEn ? 'MEMORIZATION TARGET' : 'TARGET HAFALAN')));
        prescriptionCard = {
          visible: true,
          isPreviewBox: isStdPreview,
          kicker,
          text: formatReadingTargetForDisplay(effTarget, lang),
          showText: !hasRxBounds,
          hasBounds: hasRxBounds,
          startText: hasRxBounds ? curSpan.startText : '',
          startSub: hasRxBounds ? (curSpan.startSub || '') : '',
          finishText: hasRxBounds ? curSpan.finishText : '',
          finishSub: hasRxBounds ? (curSpan.finishSub || '') : '',
          startPage: hasRxBounds ? (curSpan.startPage || null) : null,
          startRef: hasRxBounds ? (curSpan.startRef || null) : null,
          spans: currentDisplaySpans,
          activeSpanIdx
        };
      }
    }
  }

  const isReadyFlex = isActive && !isSleepLock && isStartGatedBlock && !selection.timerRunning;
  const isRunningFlex = isActive && !isSleepLock && isStartGatedBlock && selection.timerRunning;
  const tKey = getBlockTimerKey(state, block);
  const timerRec = state.blockTimers && state.blockTimers[tKey];
  const hasResettableTimer = Boolean(isActive && !isSleepLock && isStartGatedBlock && timerRec && timerRec.startedAtMs);

  // Stepper bars & progress metadata
  const isDiscreteDawnStepper = Boolean(isHifzActive && block.isPrimaryHifz && isActive && !isSleepLock);
  const isDiscreteCustomHifzStepper = Boolean(!isDiscreteDawnStepper && customHifzNavMeta && customHifzNavMeta.parts.length === 2);
  let stepperBars;
  let stepTotalSecs = 60;
  let continuousProgress = { active: false, mode: 'discrete', totalSecs: 0 };

  if (isDiscreteDawnStepper) {
    const activeStepIdx = Math.min(state.primarySubStep, activeHifz.totalSteps - 1);
    const total = activeHifz.totalSteps;
    stepperBars = {
      mode: 'discrete',
      totalSteps: total,
      activeStepIdx,
      progressPct: 0
    };
  } else if (isDiscreteCustomHifzStepper) {
    stepperBars = {
      mode: 'discrete',
      totalSteps: 2,
      activeStepIdx: customHifzNavMeta.curPartIdx,
      progressPct: 0
    };
  } else if (isSleepLock || !isActive) {
    const bounds = getDayBounds(state);
    let totalWaitSecs = 60;
    if (isSleepLock) {
      const wakeM = typeof block.endMins === 'number' ? block.endMins : toMinutes(block.end);
      totalWaitSecs = Math.max(60, ((1440 - bounds.sleepStartMins) + wakeM) * 60);
    } else if (isTomorrow) {
      const dayCeil = bounds.dayCeilingMins;
      const nextStart = typeof block.startMins === 'number' ? block.startMins : toMinutes(block.start);
      totalWaitSecs = Math.max(60, ((1440 - dayCeil) + nextStart) * 60);
    } else {
      const blockStartM = typeof block.startMins === 'number' ? block.startMins : toMinutes(block.start);
      const nonSleepToday = schedule.blocks.filter((b) => b.id !== 'presleep_gate' && b.id !== 'sleep_block');
      const fajrWakeMins = getWakeAnchorMins(schedule.prayerTimes);
      const wakeBoundary = nonSleepToday.length
        ? Math.min(fajrWakeMins, ...nonSleepToday.map((b) => (typeof b.origStartMins === 'number' ? b.origStartMins : toMinutes(b.start))))
        : fajrWakeMins;
      const prevEndList = schedule.blocks
        .filter((b) => b.id !== 'sleep_block' && typeof b.endMins === 'number' && b.endMins <= blockStartM)
        .map((b) => b.endMins);
      const waitStartM = prevEndList.length ? Math.max(...prevEndList) : Math.min(wakeBoundary, blockStartM);
      totalWaitSecs = Math.max(1, (blockStartM - waitStartM) * 60);
    }
    const waitPct = totalWaitSecs <= 1 ? 1 : Math.max(0, Math.min(1, 1 - (selection.targetSecs / totalWaitSecs)));
    stepTotalSecs = totalWaitSecs;
    continuousProgress = { active: true, mode: 'wait', totalSecs: totalWaitSecs };
    stepperBars = { mode: 'wait', totalSteps: 1, activeStepIdx: 0, progressPct: waitPct };
  } else {
    let totalTimerSecs = 60;
    if (isStartGatedBlock) {
      totalTimerSecs = Math.max(1, (timerRec && Number(timerRec.durSecs) > 0) ? Number(timerRec.durSecs) : getBlockDurationSecs(state, block, activeHifz));
    } else {
      const bStartM = typeof block.startMins === 'number' ? block.startMins : toMinutes(block.start);
      const bEndM = typeof block.endMins === 'number' ? block.endMins : toMinutes(block.end);
      totalTimerSecs = Math.max(60, (bEndM - bStartM) * 60);
    }
    const timerPct = isReadyFlex ? 1 : Math.max(0, Math.min(1, selection.targetSecs / totalTimerSecs));
    stepTotalSecs = totalTimerSecs;
    continuousProgress = { active: true, mode: 'timer', totalSecs: totalTimerSecs };
    stepperBars = { mode: 'timer', totalSteps: 1, activeStepIdx: 0, progressPct: timerPct };
  }

  // Timer text & raw timestamps for local 1s ticking without calling JS
  const safeDawnStepIdx = activeHifz ? Math.min(state.primarySubStep, activeHifz.totalSteps - 1) : 0;
  const isMaghribManzilBlock = Boolean(block && (block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil'));
  const isDawnChoiceStep = Boolean(
    block.isPrimaryHifz
    && isActive
    && !isSleepLock
    && selection.timerRunning
    && safeDawnStepIdx < 2
    && activeHifz
    && activeHifz.steps[safeDawnStepIdx]
  );
  const isMaghribChoiceBlock = Boolean(
    isMaghribManzilBlock
    && isActive
    && !isSleepLock
    && selection.timerRunning
  );
  const isPrimaryHifzActiveBlock = Boolean(isHifzActive && block.isPrimaryHifz && isActive && !isSleepLock);
  const primaryMilestoneInfo = isPrimaryHifzActiveBlock
    ? getPrimaryHifzMilestoneInfo(state, now, activeHifz)
    : null;
  let primaryMilestoneEndSecs = 0;
  let primaryWindowMins = 0;
  let primaryWindowRunning = false;
  let timerLabel = '';
  let timerLabelVisible = false;
  let timerDisplayText = '';
  let timerIsExpired = false;
  let timerEndsAtMs = null;
  let windowEndsAtMs = null;
  let timerStartedAtMs = null;
  let timerDurSecs = 0;

  if (isPrimaryHifzActiveBlock && primaryMilestoneInfo) {
    const winStatus = getPrimaryHifzWindowStatus(state, now);
    primaryWindowMins = winStatus.windowMins || Math.round(primaryMilestoneInfo.totalSecs / 60);
    primaryWindowRunning = Boolean(winStatus.running || primaryMilestoneInfo.stepIdx > 0 || !isReadyFlex);
    if (isReadyFlex) {
      stepTotalSecs = primaryMilestoneInfo.durSecs;
      timerLabelVisible = true;
      timerLabel = primaryWindowRunning
        ? (isEn ? `${primaryWindowMins}-MIN WINDOW LEFT` : `SISA RENTANG ${primaryWindowMins} MENIT`)
        : (isEn ? `${primaryWindowMins}-MIN WINDOW` : `RENTANG ${primaryWindowMins} MENIT`);
      timerDisplayText = formatHMS(primaryMilestoneInfo.startRemainingSecs);
      timerIsExpired = false;
      if (winStatus.running && Number.isFinite(Number(winStatus.remainingSecs))) {
        windowEndsAtMs = nowMs + Math.max(0, Math.floor(winStatus.remainingSecs)) * 1000;
      }
    } else {
      const startRem = (selection.startRemainingSecs !== null && selection.startRemainingSecs !== undefined)
        ? selection.startRemainingSecs
        : primaryMilestoneInfo.startRemainingSecs;
      primaryMilestoneEndSecs = Math.max(0, startRem - primaryMilestoneInfo.durSecs);
      stepTotalSecs = primaryMilestoneInfo.durSecs;
      timerIsExpired = selection.targetSecs === 0;
      timerLabelVisible = true;
      timerStartedAtMs = (timerRec && Number.isFinite(Number(timerRec.startedAtMs))) ? Number(timerRec.startedAtMs) : null;
      timerDurSecs = (timerRec && Number.isFinite(Number(timerRec.durSecs))) ? Number(timerRec.durSecs) : primaryMilestoneInfo.durSecs;
      timerEndsAtMs = timerStartedAtMs !== null
        ? (timerStartedAtMs + timerDurSecs * 1000)
        : (nowMs + Math.max(0, Math.floor(selection.targetSecs)) * 1000);
      windowEndsAtMs = nowMs + Math.max(0, Math.floor(primaryMilestoneEndSecs + selection.targetSecs)) * 1000;
      if (timerIsExpired) {
        const stepOverrun = selection.overrunSecs || 0;
        timerLabel = formatHifzOverrunLabel(primaryMilestoneInfo.stepIdx, isAuditStep3Displayed, stepOverrun, lang);
        timerDisplayText = formatHMS(primaryMilestoneEndSecs);
      } else {
        timerLabel = isEn ? `${primaryWindowMins}-MIN WINDOW LEFT` : `SISA RENTANG ${primaryWindowMins} MENIT`;
        timerDisplayText = formatHMS(primaryMilestoneEndSecs + selection.targetSecs);
      }
    }
  } else {
    timerIsExpired = isRunningFlex && selection.targetSecs === 0;
    if (isReadyFlex) {
      const durSecs = getBlockDurationSecs(state, block, activeHifz);
      stepTotalSecs = durSecs;
      timerLabelVisible = false;
      timerLabel = '';
      timerDisplayText = formatHMS(durSecs);
    } else if (isRunningFlex) {
      timerStartedAtMs = (timerRec && Number.isFinite(Number(timerRec.startedAtMs))) ? Number(timerRec.startedAtMs) : null;
      timerDurSecs = (timerRec && Number.isFinite(Number(timerRec.durSecs))) ? Number(timerRec.durSecs) : stepTotalSecs;
      timerEndsAtMs = timerStartedAtMs !== null
        ? (timerStartedAtMs + timerDurSecs * 1000)
        : (nowMs + Math.max(0, Math.floor(selection.targetSecs)) * 1000);
      timerLabelVisible = false;
      timerLabel = '';
      timerDisplayText = timerIsExpired ? '00:00' : formatHMS(selection.targetSecs);
    } else if (isActive && !isSleepLock) {
      timerEndsAtMs = nowMs + Math.max(0, Math.floor(selection.targetSecs)) * 1000;
      windowEndsAtMs = timerEndsAtMs;
      timerLabelVisible = false;
      timerLabel = '';
      timerDisplayText = formatHMS(selection.targetSecs);
    } else {
      timerEndsAtMs = nowMs + Math.max(0, Math.floor(selection.targetSecs)) * 1000;
      timerLabelVisible = true;
      timerLabel = isSleepLock
        ? (isEn ? 'NEXT WAKE IN' : 'BANGUN BERIKUTNYA DALAM')
        : (isEn ? 'STARTS IN' : 'MULAI DALAM');
      timerDisplayText = formatHMS(selection.targetSecs);
    }
  }

  // Next scheduled transition timestamp (for low-power local alarm/refresh scheduling)
  const curSecsOfDay = (now.getHours() * 3600) + (now.getMinutes() * 60) + now.getSeconds();
  const nextMidnightMs = nowMs + ((86400 - curSecsOfDay) * 1000) - now.getMilliseconds();
  const candidateTransitions = [nextMidnightMs];
  if (Number.isFinite(timerEndsAtMs) && timerEndsAtMs > nowMs) candidateTransitions.push(timerEndsAtMs);
  if (!isActive || isSleepLock) {
    candidateTransitions.push(nowMs + Math.max(1, Math.floor(selection.targetSecs)) * 1000);
  } else if (typeof block.endMins === 'number') {
    const blockEndMs = nowMs + Math.max(1, (block.endMins * 60) - curSecsOfDay) * 1000;
    if (blockEndMs > nowMs) candidateTransitions.push(blockEndMs);
  }
  const nextPrayerDeltaMins = nextPrayer.mins > curMins ? (nextPrayer.mins - curMins) : ((1440 - curMins) + nextPrayer.mins);
  const nextPrayerMs = nowMs + Math.max(1, (nextPrayerDeltaMins * 60) - now.getSeconds()) * 1000;
  candidateTransitions.push(nextPrayerMs);
  const nextTransitionMs = Math.min(...candidateTransitions);

  // Footer buttons
  const hasMultiSpan = currentDisplaySpans.length > 1;
  const isLastSpan = !hasMultiSpan || activeSpanIdx >= currentDisplaySpans.length - 1;
  const isPreviewFooterState = isSleepLock || !isActive;

  let footerMode = 'primary';
  let primaryButton = { visible: false, disabled: false, label: '', action: 'none' };
  let primaryPrevButton = { visible: false, disabled: false, isSpacer: false, isStepLabel: false, label: '<', ariaLabel: t(lang, 'home.prevSpanAria'), action: 'none' };
  let primaryNextButton = { visible: false, disabled: false, isStepLabel: false, label: '>', action: 'none' };
  let previewNav = { visible: false, prevDisabled: true, prevLabel: '<', prevAriaLabel: t(lang, 'home.prevSpanAria'), prevIsStepLabel: false, nextDisabled: true, nextLabel: '>', nextIsStepLabel: false };
  let dawnChoiceGroup = { visible: false, repeatVisible: false, repeatLabel: '', passVisible: false, passDisabled: false, passLabel: '', prevVisible: false, prevDisabled: false, prevIsSpacer: false, prevIsStepLabel: false, prevLabel: '<', prevAriaLabel: t(lang, 'home.prevSpanAria'), prevAction: 'none', nextVisible: false, nextDisabled: false };
  let gateActionGroup = { visible: false, passLabel: '', failVisible: false, failLabel: '' };

  if (block.id === 'presleep_gate' && isActive) {
    const curSabaqGate = deriveActiveFrontier(state);
    const curSabaqDescGate = describeCurrentSabaqUnit(curSabaqGate);
    const sunAuditGate = now.getDay() === 0 && !curSabaqGate.sundayNewSabaq;
    const mGateFooterStatus = getDailyManzilStatus(state, now);
    const sGateFooterStatus = getDailySabqiStatus(state);
    const sabaqStoppedAtGate = Boolean(mGateFooterStatus.manzilNotPassed || sGateFooterStatus.sabqiNotPassed || state.sabaqFrozen);
    if (sabaqStoppedAtGate) {
      footerMode = 'gate_stopped';
      primaryButton = { visible: true, disabled: false, label: isEn ? 'MARK DONE' : 'TANDAI SELESAI', action: 'GATE_STOPPED_DONE' };
    } else {
      footerMode = 'gate';
      if (curSabaqDescGate.isCompleted) {
        gateActionGroup = { visible: true, passLabel: isEn ? 'MARK DONE' : 'TANDAI SELESAI', failVisible: false, failLabel: '' };
      } else if (sunAuditGate) {
        gateActionGroup = { visible: true, passLabel: isEn ? 'COMPLETE SUNDAY AUDIT' : 'SELESAIKAN AUDIT MINGGU', failVisible: false, failLabel: '' };
      } else {
        gateActionGroup = {
          visible: true,
          passLabel: isEn ? 'SABAQ PASSED' : 'SABAQ SELESAI',
          failVisible: true,
          failLabel: isEn ? 'REPEAT SABAQ TOMORROW' : 'ULANGI SABAQ BESOK'
        };
      }
    }
  } else if (isDawnChoiceStep || isMaghribChoiceBlock) {
    footerMode = 'dawn_choice';
    const showBackManzil = !isMaghribChoiceBlock && safeDawnStepIdx === 1;
    let prevCfg;
    if (hasMultiSpan && activeSpanIdx > 0) {
      prevCfg = { prevVisible: true, prevDisabled: false, prevIsSpacer: false, prevIsStepLabel: false, prevLabel: '<', prevAriaLabel: t(lang, 'home.prevSpanAria'), prevAction: 'span_prev' };
    } else if (showBackManzil) {
      prevCfg = { prevVisible: true, prevDisabled: false, prevIsSpacer: false, prevIsStepLabel: true, prevLabel: '< MANZIL', prevAriaLabel: isEn ? 'Back to Manzil' : 'Kembali ke Manzil', prevAction: 'step_back' };
    } else if (hasMultiSpan) {
      prevCfg = { prevVisible: true, prevDisabled: true, prevIsSpacer: false, prevIsStepLabel: false, prevLabel: '<', prevAriaLabel: t(lang, 'home.prevSpanAria'), prevAction: 'none' };
    } else {
      prevCfg = { prevVisible: false, prevDisabled: true, prevIsSpacer: true, prevIsStepLabel: false, prevLabel: '', prevAriaLabel: '', prevAction: 'none' };
    }
    const isManzilChoice = isMaghribChoiceBlock || safeDawnStepIdx === 0;
    const hasRepeatTarget = isManzilChoice
      ? (isMaghribChoiceBlock || Boolean(activeHifz && activeHifz.steps[0] && activeHifz.steps[0].hasManzilTarget))
      : Boolean(activeHifz.steps[1].hasSabqiTarget);
    dawnChoiceGroup = {
      visible: true,
      repeatVisible: hasRepeatTarget,
      repeatLabel: isManzilChoice
        ? (isEn ? 'REPEAT MANZIL TOMORROW' : 'ULANGI MANZIL BESOK')
        : (isEn ? 'REPEAT SABQI TOMORROW' : 'ULANGI SABQI BESOK'),
      passVisible: !(hasMultiSpan && !isLastSpan),
      passDisabled: hasMultiSpan && !isLastSpan,
      passLabel: isManzilChoice
        ? (isEn ? 'DONE MANZIL >' : 'SELESAI MANZIL >')
        : (isEn ? 'DONE SABQI >' : 'SELESAI SABQI >'),
      ...prevCfg,
      nextVisible: hasMultiSpan && !isLastSpan,
      nextDisabled: false
    };
  } else {
    const canShowPreviewNavSlot = isPreviewFooterState || (SHOW_SPAN_NAV_BEFORE_START && isReadyFlex);
    const showPreviewSpanNav = Boolean(canShowPreviewNavSlot && (
      (previewStepNavMeta && (previewStepNavMeta.totalSteps > 1 || currentDisplaySpans.length > 1))
      || (customHifzNavMeta && (customHifzNavMeta.parts.length > 1 || currentDisplaySpans.length > 1))
      || hasMultiSpan
    ));
    if (showPreviewSpanNav) {
      if (previewStepNavMeta) {
        const curStep = previewStepNavMeta.curStepIdx;
        const totalSteps = previewStepNavMeta.totalSteps;
        const hasNextInStep = activeSpanIdx < currentDisplaySpans.length - 1;
        const hasNextStep = curStep < totalSteps - 1;
        const nextStepObj = previewStepNavMeta.steps && previewStepNavMeta.steps[curStep + 1];
        const nextLabel = hasNextInStep
          ? '>'
          : (hasNextStep
              ? (curStep === 0 ? 'SABQI >' : (nextStepObj && nextStepObj.isSundayAudit ? (isEn ? 'SUNDAY AUDIT >' : 'AUDIT MINGGU >') : 'SABAQ >'))
              : '>');
        previewNav = {
          visible: true,
          prevDisabled: curStep === 0 && activeSpanIdx <= 0,
          prevLabel: (curStep > 0 && activeSpanIdx <= 0) ? (curStep === 1 ? '< MANZIL' : '< SABQI') : '<',
          prevAriaLabel: (curStep > 0 && activeSpanIdx <= 0)
            ? (curStep === 1 ? (isEn ? 'Back to Manzil' : 'Kembali ke Manzil') : (isEn ? 'Back to Sabqi' : 'Kembali ke Sabqi'))
            : t(lang, 'home.prevSpanAria'),
          prevIsStepLabel: curStep > 0 && activeSpanIdx <= 0,
          nextDisabled: !hasNextInStep && !hasNextStep,
          nextLabel,
          nextIsStepLabel: !hasNextInStep && hasNextStep
        };
      } else if (customHifzNavMeta) {
        const curPart = customHifzNavMeta.curPartIdx;
        const totalParts = customHifzNavMeta.parts.length;
        const hasNextInPart = activeSpanIdx < currentDisplaySpans.length - 1;
        const hasNextPart = curPart < totalParts - 1;
        previewNav = {
          visible: true,
          prevDisabled: curPart === 0 && activeSpanIdx <= 0,
          prevLabel: (curPart > 0 && activeSpanIdx <= 0) ? '< MANZIL' : '<',
          prevAriaLabel: (curPart > 0 && activeSpanIdx <= 0) ? (isEn ? 'Back to Manzil' : 'Kembali ke Manzil') : t(lang, 'home.prevSpanAria'),
          prevIsStepLabel: curPart > 0 && activeSpanIdx <= 0,
          nextDisabled: !hasNextInPart && !hasNextPart,
          nextLabel: (!hasNextInPart && hasNextPart) ? 'SABQI >' : '>',
          nextIsStepLabel: !hasNextInPart && hasNextPart
        };
      } else {
        previewNav = {
          visible: true,
          prevDisabled: activeSpanIdx <= 0,
          prevLabel: '<',
          prevAriaLabel: t(lang, 'home.prevSpanAria'),
          prevIsStepLabel: false,
          nextDisabled: activeSpanIdx >= currentDisplaySpans.length - 1,
          nextLabel: '>',
          nextIsStepLabel: false
        };
      }
    }

    if (isSleepLock || !isActive) {
      footerMode = 'locked';
      primaryButton = { visible: true, disabled: true, label: isEn ? 'LOCKED' : 'TERKUNCI', action: 'none' };
    } else if (block.isPrimaryHifz) {
      const curSubStep = Math.min(state.primarySubStep, activeHifz.totalSteps - 1);
      if (isReadyFlex) {
        if (curSubStep > 0) {
          primaryPrevButton = {
            visible: true,
            disabled: false,
            isSpacer: false,
            isStepLabel: true,
            label: curSubStep === 1 ? '< MANZIL' : '< SABQI',
            ariaLabel: curSubStep === 1 ? (isEn ? 'Back to Manzil' : 'Kembali ke Manzil') : (isEn ? 'Back to Sabqi' : 'Kembali ke Sabqi'),
            action: 'STEP_BACK'
          };
        } else {
          primaryPrevButton = { visible: false, disabled: true, isSpacer: true, isStepLabel: false, label: '', ariaLabel: '', action: 'none' };
        }
        primaryButton = {
          visible: true,
          disabled: false,
          label: curSubStep === 0
            ? (isEn ? 'START MANZIL >' : 'MULAI MANZIL >')
            : (curSubStep === 1
                ? (isEn ? 'START SABQI >' : 'MULAI SABQI >')
                : (isAuditStep3Displayed ? (isEn ? 'START AUDIT >' : 'MULAI AUDIT >') : (isEn ? 'START SABAQ >' : 'MULAI SABAQ >'))),
          action: 'START_TIMER'
        };
      } else {
        const isAuditPrevSpan = isAuditStep3Displayed && hasMultiSpan && activeSpanIdx > 0;
        primaryPrevButton = isAuditPrevSpan
          ? { visible: true, disabled: false, isSpacer: false, isStepLabel: false, label: '<', ariaLabel: t(lang, 'home.prevSpanAria'), action: 'SPAN_PREV' }
          : {
              visible: true,
              disabled: false,
              isSpacer: false,
              isStepLabel: true,
              label: curSubStep >= 2 ? '< SABQI' : '< MANZIL',
              ariaLabel: curSubStep >= 2 ? (isEn ? 'Back to Sabqi' : 'Kembali ke Sabqi') : (isEn ? 'Back to Manzil' : 'Kembali ke Manzil'),
              action: 'STEP_BACK'
            };
        if (isAuditStep3Displayed && hasMultiSpan && !isLastSpan) {
          primaryButton = { visible: false, disabled: true, label: isEn ? 'DONE AUDIT >' : 'SELESAI AUDIT >', action: 'none' };
          primaryNextButton = { visible: true, disabled: false, isStepLabel: false, label: '>', action: 'SPAN_NEXT' };
        } else {
          primaryButton = {
            visible: true,
            disabled: false,
            label: isAuditStep3Displayed ? (isEn ? 'DONE AUDIT >' : 'SELESAI AUDIT >') : (isEn ? 'DONE SABAQ >' : 'SELESAI SABAQ >'),
            action: 'COMPLETE_BLOCK'
          };
        }
      }
    } else if (isMaghribManzilBlock && isReadyFlex) {
      primaryPrevButton = { visible: false, disabled: true, isSpacer: true, isStepLabel: false, label: '', ariaLabel: '', action: 'none' };
      primaryButton = { visible: true, disabled: false, label: isEn ? 'START MANZIL >' : 'MULAI MANZIL >', action: 'START_TIMER' };
    } else if (isReadyFlex) {
      primaryButton = { visible: true, disabled: false, label: isEn ? 'START TIMER' : 'MULAI TIMER', action: 'START_TIMER' };
    } else {
      const customPartsCount = customHifzNavMeta ? customHifzNavMeta.parts.length : 1;
      const customCurPart = customHifzNavMeta ? customHifzNavMeta.curPartIdx : 0;
      const showCustomInlineNav = customPartsCount > 1 || hasMultiSpan;
      if (showCustomInlineNav) {
        const isFirstSpanAll = customCurPart === 0 && activeSpanIdx <= 0;
        const isLastSpanAll = customCurPart >= customPartsCount - 1 && activeSpanIdx >= currentDisplaySpans.length - 1;
        primaryPrevButton = {
          visible: true,
          disabled: isFirstSpanAll,
          isSpacer: false,
          isStepLabel: customCurPart > 0 && activeSpanIdx <= 0,
          label: (customCurPart > 0 && activeSpanIdx <= 0) ? '< MANZIL' : '<',
          ariaLabel: (customCurPart > 0 && activeSpanIdx <= 0) ? (isEn ? 'Back to Manzil' : 'Kembali ke Manzil') : t(lang, 'home.prevSpanAria'),
          action: 'SPAN_PREV'
        };
        if (isLastSpanAll) {
          primaryButton = { visible: true, disabled: false, label: isEn ? 'DONE >' : 'SELESAI >', action: 'COMPLETE_BLOCK' };
        } else {
          const isSwitchingToSabqi = activeSpanIdx >= currentDisplaySpans.length - 1 && customCurPart < customPartsCount - 1;
          primaryButton = { visible: false, disabled: true, label: '', action: 'none' };
          primaryNextButton = { visible: true, disabled: false, isStepLabel: isSwitchingToSabqi, label: isSwitchingToSabqi ? 'SABQI >' : '>', action: 'SPAN_NEXT' };
        }
      } else {
        primaryButton = { visible: true, disabled: false, label: isEn ? 'MARK DONE' : 'TANDAI SELESAI', action: 'COMPLETE_BLOCK' };
      }
    }
  }

  // Undo label
  const undoCount = Array.isArray(state.undoStack) ? state.undoStack.length : 0;
  let undoLabel = '';
  if (undoCount > 0) {
    const resolvedUndoLbl = resolveUndoActionLabel(state.undoStack[undoCount - 1], lang);
    const shortLabel = resolvedUndoLbl ? ` · ${resolvedUndoLbl}` : '';
    undoLabel = undoCount > 1
      ? (isEn ? `UNDO ACTION (${undoCount})${shortLabel}` : `BATALKAN AKSI (${undoCount})${shortLabel}`)
      : (isEn ? `UNDO LAST ACTION${shortLabel}` : `BATALKAN AKSI TERAKHIR${shortLabel}`);
  }

  // Lockscreen summary
  const lockScreen = buildLockScreenPayload(
    plan, block, activeHifz, curSpan, isActive, isSleepLock, isHifzActive,
    isMaghribManzilBlock, selection, nextPrayer, tf, isEn
  );

  const logVisible = Boolean(showNote || String(protocolText || '').trim() || freezeBanner.visible || scheduleWarnBanner.visible);

  return {
    lang,
    timeFormat: tf,
    dateStr: getLocalDateString(now),
    nowMs,
    clockText: formatDisplayTime(now, tf, true),
    prayerChip: {
      prevKey: prevPrayer.key,
      prevText: `${prevPrayer.name} ${formatDisplayTime(prevPrayer.time, tf)}`,
      nextKey: nextPrayer.key,
      nextText: `${nextPrayer.name} ${formatDisplayTime(nextPrayer.time, tf)}`,
      isTracking: hasPrayer5,
      activePrayerKey,
      isActivePrayerLogged
    },
    prayerTimes: { ...pt },
    blockId: block.id,
    status: selection.status,
    isActive,
    isTomorrow,
    isSleepLock,
    isHifzActive,
    isReadyFlex,
    isRunningFlex,
    branch: plan.branch,
    badge: {
      label: badgeLabel,
      isNext: badgeIsNext,
      showDot: badgeShowDot
    },
    title: block.title,
    stepperBars,
    stepperCard,
    prescriptionCard,
    logBox: {
      visible: logVisible,
      showNote,
      noteText,
      protocolText,
      protocolIsPreviewBox,
      freezeBanner,
      scheduleWarnBanner
    },
    timer: {
      label: timerLabel,
      labelVisible: timerLabelVisible,
      displayText: timerDisplayText,
      isExpired: timerIsExpired,
      targetSecs: Math.max(0, Math.floor(selection.targetSecs || 0)),
      overrunSecs: Math.max(0, Math.floor(selection.overrunSecs || 0)),
      hasResettableTimer,
      resetLabel: t(lang, 'home.resetTimer'),
      isPrimaryHifzActive: isPrimaryHifzActiveBlock,
      isSundayAuditStep: isAuditStep3Displayed,
      milestoneStartRemSecs: primaryMilestoneInfo ? primaryMilestoneInfo.startRemainingSecs : 0,
      milestoneEndSecs: primaryMilestoneEndSecs,
      milestoneStepIdx: primaryMilestoneInfo ? primaryMilestoneInfo.stepIdx : 0,
      windowMins: primaryWindowMins,
      isWindowRunning: primaryWindowRunning
    },
    timerEndsAtMs,
    windowEndsAtMs,
    nextTransitionMs,
    stepTotalSecs,
    timerStartedAtMs,
    timerDurSecs,
    continuousProgress,
    navMeta: {
      previewStepNav: previewStepNavMeta
        ? { totalSteps: previewStepNavMeta.totalSteps, curStepIdx: previewStepNavMeta.curStepIdx }
        : null,
      customHifzNav: customHifzNavMeta
        ? { totalParts: customHifzNavMeta.parts.length, curPartIdx: customHifzNavMeta.curPartIdx }
        : null
    },
    footer: {
      mode: footerMode,
      previewNav,
      primaryPrevButton,
      primaryButton,
      primaryNextButton,
      dawnChoiceGroup,
      gateActionGroup
    },
    undo: {
      visible: undoCount > 0,
      count: undoCount,
      label: undoLabel
    },
    lockScreen,
    onboardingRequired: !Boolean(state && state.languageSelected),
    uiPatch: plan.uiPatch
  };
}

function getRawatibTrackSlotsPure(prayerTimes) {
  const pt = prayerTimes || DEFAULT_MANUAL_PRAYER_TIMES;
  const subuhMins = toMinutes(pt.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh);
  const dzuhurMins = toMinutes(pt.dzuhur || DEFAULT_MANUAL_PRAYER_TIMES.dzuhur);
  const asharMins = toMinutes(pt.ashar || DEFAULT_MANUAL_PRAYER_TIMES.ashar);
  const maghribMins = toMinutes(pt.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib);
  const isyaMins = toMinutes(pt.isya || DEFAULT_MANUAL_PRAYER_TIMES.isya);

  const clampSlot = (rawStart, rawEnd) => {
    const s = Math.max(0, Math.min(1436, Math.round(rawStart)));
    const e = Math.max(s + 4, Math.min(1440, Math.round(rawEnd)));
    return { startMins: s, endMins: e };
  };

  const magEnd = maghribMins + 20;
  const magIshaGap = isyaMins - magEnd;
  let postMaghribSlot;
  let preIshaSlot;
  if (magIshaGap >= 68) {
    postMaghribSlot = clampSlot(maghribMins + 36, maghribMins + 46);
    preIshaSlot = clampSlot(isyaMins - 30, isyaMins - 20);
  } else if (magIshaGap >= 34) {
    const edgeGap = Math.max(4, Math.floor(magIshaGap * 0.21));
    const postMagStart = magEnd + edgeGap;
    const preIshaEnd = isyaMins - edgeGap;
    const preIshaStart = Math.max(postMagStart + 16, preIshaEnd - 13);
    postMaghribSlot = clampSlot(postMagStart, postMagStart + 10);
    preIshaSlot = clampSlot(preIshaStart, Math.min(preIshaEnd, preIshaStart + 10));
  } else {
    const safeGap = Math.max(8, magIshaGap);
    const mid = magEnd + Math.floor(safeGap / 2);
    postMaghribSlot = clampSlot(magEnd + 2, Math.max(magEnd + 6, mid - 2));
    preIshaSlot = clampSlot(Math.min(isyaMins - 6, mid + 2), Math.max(mid + 6, isyaMins - 2));
  }

  return [
    clampSlot(subuhMins - 30, subuhMins - 20),
    clampSlot(dzuhurMins - 30, dzuhurMins - 20),
    clampSlot(dzuhurMins + 36, dzuhurMins + 46),
    clampSlot(asharMins - 30, asharMins - 20),
    clampSlot(maghribMins - 30, maghribMins - 20),
    postMaghribSlot,
    preIshaSlot,
    clampSlot(isyaMins + 36, isyaMins + 46)
  ];
}

function getRoutineClassificationPure(state, b, rawRoutine, prayerTimes) {
  const isEn = normalizeLang(state && state.language) === 'en';
  const srcObj = rawRoutine || b;
  const layer = b.layer || 'custom';
  const isGate = b.id === 'presleep_gate';

  let scheduleType = isEn ? 'Clock Time' : 'Jadwal Jam';
  let scheduleTypeKey = 'fixed';
  if (!isGate) {
    if (layer === 'hifz') {
      scheduleType = isEn ? 'At Prayer Time' : 'Pada Waktu Shalat';
      scheduleTypeKey = 'prayer';
    } else {
      const anchor = b.anchor || (srcObj && srcObj.anchor) || { type: 'fixed', time: '09:00' };
      if (anchor.type === 'after_block') {
        scheduleType = isEn ? 'After Activity' : 'Setelah Aktivitas';
        scheduleTypeKey = 'after_block';
      } else if (anchor.type === 'prayer') {
        scheduleType = isEn ? 'At Prayer Time' : 'Pada Waktu Shalat';
        scheduleTypeKey = 'prayer';
      }
    }
  }

  const policyKey = isGate ? 'strict' : (b.conflictPolicy || (srcObj && srcObj.conflictPolicy) || 'shift');
  const policyMap = isEn
    ? { shift: 'Shift on Conflict', skip_if_busy: 'Skip on Conflict', strict: 'Keep on Conflict' }
    : { shift: 'Geser Jika Bentrok', skip_if_busy: 'Lewati Jika Bentrok', strict: 'Tetap Meski Bentrok' };
  const conflictPolicyLabel = b.id === 'primary_hifz'
    ? (isEn ? 'Priority' : 'Prioritas')
    : (policyMap[policyKey] || (isEn ? 'Keep on Conflict' : 'Tetap Meski Bentrok'));

  let isTrimmable = false;
  if (b.id !== 'primary_hifz' && !b.isPrimaryHifz && !isGate) {
    isTrimmable = typeof b.isFlexible === 'boolean' ? b.isFlexible : Boolean(srcObj && srcObj.isFlexible);
  }
  const isStartGated = !isGate && Boolean(b.startGated || (srcObj && srcObj.startGated));
  const flexibilityLabel = isTrimmable
    ? (isEn ? 'Flexible Duration (Trimmable)' : 'Durasi Fleksibel (Bisa Dipangkas)')
    : (isEn ? 'Fixed Duration' : 'Durasi Tetap');

  const effAnchor = b.anchor || (srcObj && srcObj.anchor) || null;
  let leftSubNote = '';
  if (layer === 'hifz' && !isGate) {
    leftSubNote = isEn
      ? ((state && state.hifzEnabled) ? 'Hifz Schedule' : 'Reading Schedule')
      : ((state && state.hifzEnabled) ? 'Jadwal Hafalan' : 'Jadwal Bacaan');
  } else if (scheduleTypeKey === 'after_block' && effAnchor) {
    leftSubNote = formatAnchorHuman(state, effAnchor, prayerTimes);
  }

  return {
    scheduleType,
    scheduleTypeKey,
    policyKey,
    conflictPolicyLabel,
    flexibilityLabel,
    timerModeLabel: !isGate
      ? (isEn ? (isStartGated ? 'Manual Timer' : 'Automatic Timer') : (isStartGated ? 'Timer Manual' : 'Timer Otomatis'))
      : null,
    leftSubNote,
    isCommute: Boolean(b.isCommute || (srcObj && srcObj.isCommute))
  };
}

function layoutLaneSegmentsPure(items, schedCat, laneId) {
  const spanStart = 0;
  const spanEnd = 1440;
  const prepared = items.map((b) => {
    const rawS = Math.max(spanStart, Math.min(spanEnd - 4, Number(b.startMins) || 0));
    const rawE = Math.max(rawS + 4, Math.min(spanEnd, Number(b.endMins) || (rawS + 4)));
    return { block: b, rawS, rawE, laneIdx: 0 };
  }).sort((a, b) => a.rawS - b.rawS || a.rawE - b.rawE);

  const clusters = [];
  prepared.forEach((item) => {
    const lastCluster = clusters[clusters.length - 1];
    if (!lastCluster || item.rawS >= lastCluster.maxEnd) {
      clusters.push({ items: [item], maxEnd: item.rawE });
    } else {
      lastCluster.items.push(item);
      lastCluster.maxEnd = Math.max(lastCluster.maxEnd, item.rawE);
    }
  });

  const out = [];
  clusters.forEach((cluster) => {
    const laneEnds = [];
    cluster.items.forEach((item) => {
      let assigned = laneEnds.findIndex((endVal) => endVal <= item.rawS);
      if (assigned < 0) {
        assigned = laneEnds.length;
        laneEnds.push(item.rawE);
      } else {
        laneEnds[assigned] = item.rawE;
      }
      item.laneIdx = assigned;
    });
    const totalLanes = laneEnds.length;
    cluster.items.forEach((item) => {
      const b = item.block;
      out.push({
        id: b.id,
        title: b.title || '',
        lane: laneId,
        category: schedCat,
        startMins: item.rawS,
        endMins: item.rawE,
        leftPct: Number(((item.rawS / 1440) * 100).toFixed(2)),
        widthPct: Number((((item.rawE - item.rawS) / 1440) * 100).toFixed(2)),
        sublane: item.laneIdx,
        sublanes: totalLanes,
        isGate: Boolean(b.isGate),
        layer: b.layer || 'custom',
        isMutedDisabled: Boolean(b.isMutedDisabled),
        isDeferred: Boolean(b.isDeferred),
        isCompleted: Boolean(b.isCompleted)
      });
    });
  });
  return out;
}

export function selectScheduleViewModel(state, dayOfWeek, filter, now) {
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  const dow = Number.isInteger(dayOfWeek) ? (((dayOfWeek % 7) + 7) % 7) : now.getDay();
  const isToday = dow === now.getDay();
  const todayStr = getLocalDateString(now);
  const isHifzActive = Boolean(state && state.hifzEnabled);
  const hasIbadah = hasAnyIbadahPresetEnabled(state);
  const validFilters = ['all', 'hifz', 'ibadah', 'custom'];
  let activeFilter = validFilters.includes(filter) ? filter : 'all';
  if (!hasIbadah && activeFilter === 'ibadah') activeFilter = 'all';

  const targetDate = isToday ? now : getDateForDowFromNow(dow, now);
  const schedule = buildDailySchedule(state, targetDate, 0, !isToday);

  const resolvedMap = {};
  schedule.blocks.forEach((b) => { resolvedMap[b.id] = b; });
  const previewMap = { ...resolvedMap };
  const mutedPending = (state.customRoutines || [])
    .map(normalizeCustomRoutine)
    .filter((r) => !r.enabled && r.daysOfWeek.includes(dow));
  const mutedOrdered = [];
  const remMuted = [...mutedPending];
  const mutedKnown = new Set(Object.keys(previewMap));
  while (remMuted.length > 0) {
    const idx = remMuted.findIndex((r) => !r.anchor || r.anchor.type !== 'after_block' || mutedKnown.has(r.anchor.blockId) || (r.anchor.blockId === 'hv_maghrib_manzil' && mutedKnown.has('lv_maghrib_manzil')));
    const picked = idx >= 0 ? remMuted.splice(idx, 1)[0] : remMuted.shift();
    mutedOrdered.push(picked);
    mutedKnown.add(picked.id);
  }
  const mutedDisabledCustom = mutedOrdered.map((r) => {
    const disp = getEffectiveRoutineDisplay(state, r);
    const startMins = resolveAnchorStartMins(r, schedule.prayerTimes, previewMap, 390);
    const endMins = startMins + r.windowMins;
    const mObj = { ...r, title: disp.title, protocol: disp.protocol, startMins, endMins, start: minutesToHHMM(startMins), end: minutesToHHMM(endMins), origStart: minutesToHHMM(startMins), origEnd: minutesToHHMM(endMins), origWindowMins: r.windowMins, isMutedDisabled: true };
    previewMap[r.id] = mObj;
    return mObj;
  });

  const ibadahItems = hasIbadah ? getIbadahPresetsForDay(state, targetDate, schedule.prayerTimes) : [];
  const bounds = getDayBounds(state);
  const ceilingMins = bounds.dayCeilingMins;
  const dayActiveBlocks = schedule.blocks.filter((b) => b.id !== 'presleep_gate' && b.id !== 'sleep_block');
  const gateBlock = isHifzActive ? schedule.blocks.find((b) => b.id === 'presleep_gate') : null;
  const sleepBlk = schedule.blocks.find((b) => b.id === 'sleep_block');
  const wakeMins = sleepBlk ? toMinutes(sleepBlk.end) : getWakeAnchorMins(schedule.prayerTimes);
  const isHifzLoadBlock = (b) => b.layer === 'hifz' || Boolean(b.includeHifzTarget);
  const getRoutineCategory = (b) => (isHifzLoadBlock(b) ? 'hifz' : 'custom');

  const combinedItems = [
    ...dayActiveBlocks.map((b) => ({ kind: 'active', category: getRoutineCategory(b), start: b.startMins, sortOrder: 0, data: b })),
    ...schedule.deferredBlocks.map((d) => ({ kind: 'deferred', category: getRoutineCategory(d), start: typeof d.startMins === 'number' ? d.startMins : toMinutes(d.origStart), sortOrder: 0, data: { ...d, isDeferred: true } })),
    ...mutedDisabledCustom.map((m) => ({ kind: 'muted', category: getRoutineCategory(m), start: m.startMins, sortOrder: 0, data: m })),
    ...schedule.skippedBlocks.map((s) => {
      const rawSkipped = (state.customRoutines || []).find((r) => r.id === s.id);
      const isHifzSkipped = Boolean(rawSkipped && rawSkipped.includeHifzTarget);
      return { kind: 'skipped', category: isHifzSkipped ? 'hifz' : 'custom', start: toMinutes(s.origStart), sortOrder: 0, data: s };
    }),
    ...ibadahItems.map((ib) => ({ kind: 'ibadah', category: 'ibadah', start: ib.startMins, sortOrder: ib.isSpanning ? -1 : 0, data: ib }))
  ];

  if (isHifzActive) {
    combinedItems.push({
      kind: 'gate',
      category: 'hifz',
      start: bounds.evalStartMins,
      sortOrder: 0,
      data: {
        ...(gateBlock || {}),
        id: 'presleep_gate',
        layer: 'hifz',
        title: isEn ? 'Pre-Sleep Evaluation & Sleep Lock' : 'Evaluasi Sebelum Tidur & Kunci Tidur',
        origStart: bounds.evalStartTime,
        origEnd: bounds.sleepStartTime,
        start: bounds.evalStartTime,
        end: bounds.sleepStartTime,
        windowMins: bounds.gateWindowMins,
        origWindowMins: bounds.gateWindowMins,
        effectiveDurationMins: bounds.gateWindowMins,
        shiftMins: 0,
        compressedFromMins: null,
        isDeferred: false,
        isCompleted: Boolean(isToday && gateBlock && gateBlock.isCompleted),
        conflictPolicy: 'strict',
        isFlexible: false
      }
    });
  }
  combinedItems.sort((a, b) => (a.start - b.start) || ((a.sortOrder || 0) - (b.sortOrder || 0)));

  const logs = hasIbadah && isToday ? normalizeIbadahLogs(state && state.ibadahLogs) : {};
  const todayEntry = isToday ? (logs[todayStr] || null) : null;
  const todayPrayers = (todayEntry && todayEntry.p) ? todayEntry.p : {};
  const todaySunnah = (todayEntry && Array.isArray(todayEntry.n)) ? todayEntry.n : [];
  const todayRawatib = (todayEntry && Number.isInteger(todayEntry.r)) ? todayEntry.r : 0;
  const activePrayerKey = (hasIbadah && isToday) ? getActivePrayerWindowKey(schedule.prayerTimes, now) : null;
  const elapsedKeys = (hasIbadah && isToday) ? getElapsedPrayerKeysForDate(todayStr, todayStr, schedule.prayerTimes, now) : [];
  const elapsedSet = new Set(elapsedKeys);

  // Timeline lanes (2 or 3 lanes)
  const allDayAndDeferred = [...dayActiveBlocks, ...schedule.deferredBlocks];
  const topLaneRaw = [
    ...allDayAndDeferred.filter((b) => isHifzLoadBlock(b)),
    ...mutedDisabledCustom.filter((m) => Boolean(m.includeHifzTarget))
  ];
  if (isHifzActive) {
    topLaneRaw.push({
      id: 'presleep_gate',
      title: isEn ? 'Pre-Sleep Evaluation' : 'Evaluasi Sebelum Tidur',
      startMins: bounds.evalStartMins,
      endMins: bounds.sleepStartMins,
      isGate: true,
      isCompleted: Boolean(gateBlock && gateBlock.isCompleted)
    });
  }
  const bottomLaneRaw = [
    ...allDayAndDeferred.filter((b) => b.layer === 'custom' && !b.includeHifzTarget),
    ...mutedDisabledCustom.filter((m) => !m.includeHifzTarget)
  ];

  const topLane = layoutLaneSegmentsPure(topLaneRaw, 'hifz', 'top').map((seg) => ({
    ...seg,
    isOverflow: Boolean(seg.isDeferred || (!seg.isGate && !seg.isMutedDisabled && !seg.isCompleted && seg.endMins > ceilingMins)),
    dimmed: activeFilter !== 'all' && activeFilter !== 'hifz'
  }));
  const bottomLane = layoutLaneSegmentsPure(bottomLaneRaw, 'custom', 'bottom').map((seg) => ({
    ...seg,
    isOverflow: Boolean(seg.isDeferred || (!seg.isMutedDisabled && !seg.isCompleted && seg.endMins > ceilingMins)),
    dimmed: activeFilter !== 'all' && activeFilter !== 'custom'
  }));

  const rawatibSlots = hasIbadah ? getRawatibTrackSlotsPure(schedule.prayerTimes) : [];
  const rawatibDoneCount = isToday ? Math.min(todayRawatib, rawatibSlots.length) : 0;
  const rawatibPips = hasIbadah && ibadahItems.some((i) => i.id === 'rawatib')
    ? rawatibSlots.map((slot, idx) => ({
        slotIdx: idx,
        startMins: slot.startMins,
        endMins: slot.endMins,
        leftPct: Number(((slot.startMins / 1440) * 100).toFixed(2)),
        widthPct: Number((((slot.endMins - slot.startMins) / 1440) * 100).toFixed(2)),
        done: isToday && idx < rawatibDoneCount,
        dimmed: activeFilter !== 'all' && activeFilter !== 'ibadah'
      }))
    : [];

  let fastingBand = null;
  const midLane = [];
  if (hasIbadah) {
    ibadahItems.forEach((item) => {
      if (item.id === 'puasa_senin_kamis') {
        fastingBand = {
          id: 'ibadah_puasa_senin_kamis',
          title: item.title,
          startMins: item.startMins,
          endMins: item.endMins,
          leftPct: Number(((item.startMins / 1440) * 100).toFixed(2)),
          widthPct: Number((((item.endMins - item.startMins) / 1440) * 100).toFixed(2)),
          done: isToday && todaySunnah.includes('puasa_senin_kamis'),
          dimmed: activeFilter !== 'all' && activeFilter !== 'ibadah'
        };
        return;
      }
      if (item.id === 'rawatib') return;
      const done = item.kind === 'prayer'
        ? (isToday && Boolean(todayPrayers[item.prayerKey]))
        : (isToday && todaySunnah.includes(item.id));
      midLane.push({
        id: `ibadah_${item.id}`,
        title: item.title,
        kind: item.kind,
        startMins: item.startMins,
        endMins: item.endMins,
        leftPct: Number(((item.startMins / 1440) * 100).toFixed(2)),
        widthPct: Number((((item.endMins - item.startMins) / 1440) * 100).toFixed(2)),
        done,
        dimmed: activeFilter !== 'all' && activeFilter !== 'ibadah'
      });
    });
  }

  const sleepZones = [
    {
      edge: 'morning',
      startMins: 0,
      endMins: Math.max(0, Math.min(1440, wakeMins)),
      leftPct: 0,
      widthPct: Number(((Math.max(0, Math.min(1440, wakeMins)) / 1440) * 100).toFixed(2)),
      label: isEn ? 'Bedtime' : 'Waktu Tidur'
    },
    {
      edge: 'night',
      startMins: Math.max(0, Math.min(1440, bounds.sleepStartMins)),
      endMins: 1440,
      leftPct: Number(((Math.max(0, Math.min(1440, bounds.sleepStartMins)) / 1440) * 100).toFixed(2)),
      widthPct: Number((((1440 - Math.max(0, Math.min(1440, bounds.sleepStartMins))) / 1440) * 100).toFixed(2)),
      label: isEn ? 'Bedtime' : 'Waktu Tidur'
    }
  ].filter((z) => z.endMins > z.startMins);

  // Cards list
  const visibleItems = activeFilter === 'all'
    ? combinedItems
    : combinedItems.filter((item) => item.category === activeFilter);

  const qualLabel = (q) => (q === 'j' ? t(lang, 'ibadahModal.qualJ') : q === 'a' ? t(lang, 'ibadahModal.qualA') : q === 'l' ? t(lang, 'ibadahModal.qualL') : t(lang, 'ibadahModal.qualNone'));
  const cards = visibleItems.map((item) => {
    if (item.kind === 'ibadah') {
      const ib = item.data;
      if (ib.kind === 'prayer') {
        const pk = ib.prayerKey;
        const isElapsed = !isToday || elapsedSet.has(pk);
        const isCurrent = isToday && pk === activePrayerKey;
        const curQ = isToday ? (todayPrayers[pk] || null) : null;
        return {
          kind: 'ibadah_prayer',
          category: 'ibadah',
          blockId: `ibadah_${ib.id}`,
          prayerKey: pk,
          title: ib.title,
          badgeText: t(lang, 'sched.ibadahBadgePrayer'),
          statusTag: isToday && isCurrent ? t(lang, 'ibadahModal.activeBadge') : (isToday && !isElapsed ? t(lang, 'ibadahModal.upcomingBadge') : ''),
          timeText: formatDisplayTime(ib.start, tf),
          isToday,
          isElapsed,
          isCurrent,
          currentQuality: curQ,
          qualityOptions: IBADAH_QUALITY_CODES.map((code) => ({
            code,
            label: qualLabel(code),
            selected: isElapsed && curQ === code,
            disabled: !isElapsed
          }))
        };
      }
      const isFast = ib.id === 'puasa_senin_kamis';
      const isRawatib = ib.id === 'rawatib';
      const checked = isToday && todaySunnah.includes(ib.id);
      return {
        kind: isRawatib ? 'ibadah_rawatib' : 'ibadah_sunnah',
        category: 'ibadah',
        blockId: `ibadah_${ib.id}`,
        sunnahId: ib.id,
        title: ib.title,
        badgeText: t(lang, isFast ? 'sched.ibadahBadgeFast' : 'sched.ibadahBadgeSunnah'),
        isFasting: isFast,
        timeText: isRawatib ? t(lang, 'sched.rawatibSummary') : `${formatDisplayTime(ib.start, tf)}–${formatDisplayTime(ib.end, tf)}`,
        isToday,
        checked,
        toggleLabel: t(lang, checked ? 'sched.sunnahDone' : 'sched.sunnahMark'),
        rawatibCount: isRawatib ? todayRawatib : 0,
        rawatibMax: IBADAH_RAWATIB_MAX
      };
    }

    const b = item.data;
    const isMuted = item.kind === 'muted';
    const isSkip = item.kind === 'skipped';
    const isGate = item.kind === 'gate';
    const isDef = Boolean(b.isDeferred);
    const rawRoutine = b.layer === 'custom' ? (state.customRoutines || []).find((r) => r.id === b.id) : null;
    const normRaw = rawRoutine ? normalizeCustomRoutine(rawRoutine) : null;
    const clsInfo = getRoutineClassificationPure(state, b, normRaw, schedule.prayerTimes);

    const origStart = b.origStart || b.start || '00:00';
    const origEnd = b.origEnd || b.end || '00:00';
    const actualStart = isSkip ? origStart : (b.start || origStart);
    const actualEnd = isSkip ? origEnd : (b.end || origEnd);
    const origWin = Number(b.origWindowMins || b.windowMins || (normRaw && normRaw.windowMins) || Math.max(0, toMinutes(origEnd) - toMinutes(origStart)));
    const actualWin = Number(b.windowMins || origWin);
    const effDur = Number(b.effectiveDurationMins || b.durationMins || (normRaw && normRaw.durationMins) || actualWin);
    const shiftMins = Math.max(0, Number(b.shiftMins) || 0);
    const compFrom = b.compressedFromMins ? Number(b.compressedFromMins) : null;
    const isTimeChanged = !isSkip && !isMuted && (isDef || shiftMins > 0 || Boolean(compFrom) || actualStart !== origStart || actualEnd !== origEnd);
    const exceedsBedtime = Boolean(isDef || (!isSkip && !isMuted && !isGate && !b.isCompleted && typeof b.endMins === 'number' && b.endMins > ceilingMins));

    let durationText;
    if (isSkip || isMuted) durationText = formatDurationMins(origWin, lang, 'upper');
    else if (compFrom) durationText = `${compFrom} → ${formatDurationMins(actualWin, lang, 'upper')}`;
    else if (b.isPrimaryHifz && actualWin !== origWin) durationText = `TARGET ${effDur}M · ${isEn ? 'WINDOW' : 'RENTANG'} ${actualWin}M`;
    else if (effDur !== actualWin) durationText = `${formatDurationMins(actualWin, lang, 'upper')} · TIMER ${effDur}M`;
    else durationText = formatDurationMins(actualWin, lang, 'upper');

    const showRightCompare = isTimeChanged || isSkip || isMuted;
    let rightCompare = null;
    if (showRightCompare) {
      let kicker;
      let valText;
      let subText = '';
      if (isSkip) {
        kicker = isToday ? (isEn ? "TODAY'S STATUS" : 'STATUS HARI INI') : (isEn ? 'SCHEDULE STATUS' : 'STATUS JADWAL');
        valText = isEn ? 'Skipped' : 'Dilewati';
        subText = b.reason || (isEn ? 'Conflicts with fixed schedule' : 'Bentrok dengan jadwal tetap');
      } else if (isMuted) {
        kicker = isEn ? 'ACTIVITY STATUS' : 'STATUS AKTIVITAS';
        valText = isEn ? 'Disabled' : 'Nonaktif';
        subText = isEn ? 'Inactive in schedule' : 'Tidak aktif pada jadwal';
      } else {
        if (shiftMins > 0 && compFrom) kicker = isEn ? 'TIME SHIFTED & TRIMMED' : 'WAKTU BERGESER & DIPANGKAS';
        else if (shiftMins > 0) kicker = isEn ? 'TIME SHIFTED' : 'WAKTU BERGESER';
        else if (compFrom) kicker = isEn ? 'DURATION TRIMMED' : 'DURASI DIPANGKAS';
        else kicker = isDef ? (isEn ? 'RUNNING TIME' : 'WAKTU BERJALAN') : (isEn ? 'ACTUAL TIME' : 'WAKTU AKTUAL');
        valText = `${formatDisplayTime(actualStart, tf)}–${formatDisplayTime(actualEnd, tf)}`;
        if (shiftMins > 0) subText = isEn ? `Shifted ${formatDurationMins(shiftMins, lang, 'lower')}` : `Geser ${shiftMins} menit`;
      }
      rightCompare = { kicker, valText, subText, isSkipped: isSkip, isMuted, isDeferred: isDef };
    }

    return {
      kind: item.kind,
      category: item.category,
      blockId: b.id || '',
      layer: b.layer || 'custom',
      title: b.title || '',
      isCompleted: Boolean(b.isCompleted),
      isMuted,
      isSkipped: isSkip,
      isGate,
      isDeferred: isDef,
      exceedsBedtime,
      durationText,
      statusTag: isGate
        ? (isEn ? 'EVALUATION' : 'EVALUASI')
        : (isMuted ? (isEn ? 'DISABLED' : 'NONAKTIF') : (exceedsBedtime ? (isEn ? 'Exceeds Bedtime' : 'Melebihi Waktu Tidur') : (isSkip ? (isEn ? (b.isParentSkipped ? 'SKIPPED (PARENT)' : 'SKIPPED (BUSY)') : (b.isParentSkipped ? 'DILEWATI (INDUK)' : 'DILEWATI (SIBUK)')) : ''))),
      classification: clsInfo,
      planned: {
        kicker: showRightCompare
          ? (isEn ? 'PLANNED SCHEDULE' : 'JADWAL RENCANA')
          : (b.isCompleted ? (isEn ? 'SCHEDULE · DONE' : 'JADWAL · SELESAI') : (isEn ? 'SCHEDULE' : 'JADWAL')),
        startText: formatDisplayTime(origStart, tf),
        endText: formatDisplayTime(origEnd, tf),
        subNote: clsInfo.leftSubNote
      },
      rightCompare,
      canEditHifz: !isGate && b.layer === 'hifz',
      canToggleCustom: !isGate && b.layer === 'custom' && Boolean(rawRoutine),
      customEnabled: Boolean(rawRoutine && rawRoutine.enabled)
    };
  });

  // Load metrics & conflicts
  const activePreGateBlocks = dayActiveBlocks.filter((b) => b.startMins < ceilingMins);
  const totalHifz = activePreGateBlocks.filter(isHifzLoadBlock).reduce((s, b) => s + (b.effectiveDurationMins || 0), 0);
  const totalCustom = activePreGateBlocks.filter((b) => !isHifzLoadBlock(b)).reduce((s, b) => s + (b.effectiveDurationMins || 0), 0);
  const cutPct = schedule.trimmedPct > 0
    ? schedule.trimmedPct
    : (schedule.compressionRatio < 1 ? Math.max(1, Math.round((1 - schedule.compressionRatio) * 100)) : 0);
  const warnFlags = [];
  if (schedule.conflicts.length > 0) warnFlags.push(`${isEn ? 'CONFLICTS' : 'BENTROK'} ${schedule.conflicts.length}`);
  if (cutPct > 0) warnFlags.push(`${isEn ? 'TRIMMED' : 'DIPANGKAS'} ${cutPct}%`);
  if (schedule.deferredBlocks.length > 0) warnFlags.push(`${isEn ? 'EXCEEDS BEDTIME' : 'MELEBIHI WAKTU TIDUR'} ${schedule.deferredBlocks.length}`);
  const hasBoxWarning = schedule.conflicts.length > 0 || schedule.deferredBlocks.length > 0;
  const nonDeferredConflicts = Array.isArray(schedule.nonDeferredConflicts) ? schedule.nonDeferredConflicts : [];

  const synced = syncActiveRoutineProfileStore(state);
  const activeProfileId = synced.activeRoutineProfileId;
  const profileCount = (synced.customRoutines || []).length;
  const profileRawName = (synced.routineProfiles[activeProfileId] && synced.routineProfiles[activeProfileId].name) || 'Profil 1';
  const profileDisplayName = formatProfileDisplayName(profileRawName, lang);

  return {
    lang,
    timeFormat: tf,
    dayOfWeek: dow,
    isToday,
    todayStr,
    dayLabel: `${getDayName(dow, lang, 'full')}${isToday ? (isEn ? ' (TODAY)' : ' (HARI INI)') : ''} · ${formatDisplayTime('00:00', tf)}–${formatDisplayTime('23:59', tf)}`,
    activeFilter,
    hasThreeLanes: hasIbadah,
    filters: [
      { id: 'all', label: t(lang, 'sched.filterAll'), visible: true, selected: activeFilter === 'all' },
      { id: 'hifz', label: t(lang, isHifzActive ? 'sched.filterHifz' : 'sched.filterReading'), visible: true, selected: activeFilter === 'hifz' },
      { id: 'ibadah', label: t(lang, 'sched.filterIbadah'), visible: hasIbadah, selected: hasIbadah && activeFilter === 'ibadah' },
      { id: 'custom', label: t(lang, 'sched.filterCustom'), visible: true, selected: activeFilter === 'custom' }
    ],
    axisLabels: ['00:00', '06:00', '12:00', '18:00', '00:00'].map((tm) => formatDisplayTime(tm, tf)),
    nowPinLeftPct: isToday ? Number((((now.getHours() * 60 + now.getMinutes()) / 1440) * 100).toFixed(2)) : null,
    loadBadge: hasBoxWarning ? '' : (cutPct > 0 ? `${isEn ? 'TRIMMED' : 'DIPANGKAS'} ${cutPct}%` : (isEn ? 'SAFE' : 'AMAN')),
    loadBreakdownParts: [
      `${isHifzActive ? (isEn ? 'HIFZ' : 'HAFALAN') : (isEn ? 'READING' : 'BACAAN')} ${formatDurationMins(totalHifz, lang, 'upper')}`,
      `${isEn ? 'ACTIVITIES' : 'AKTIVITAS'} ${formatDurationMins(totalCustom, lang, 'upper')}`,
      `${isHifzActive
        ? `${isEn ? 'BUFFER' : 'JEDA'} ${formatDisplayTime(bounds.evalStartTime, tf)}`
        : `${isEn ? 'BEDTIME BUFFER' : 'JEDA TIDUR'} ${formatDisplayTime(bounds.sleepStartTime, tf)}`}: ${formatDurationMins(schedule.slackBeforeGateMins, lang, 'upper')}`
    ],
    totalHifzMins: totalHifz,
    totalCustomMins: totalCustom,
    slackBeforeGateMins: schedule.slackBeforeGateMins,
    trimmedPct: cutPct,
    sleepZones,
    topLane,
    midLane,
    rawatibPips,
    fastingBand,
    bottomLane,
    cards,
    conflicts: {
      visible: hasBoxWarning,
      flags: warnFlags,
      summaryLine: hasBoxWarning ? `⚠ ${warnFlags.join(' · ')}` : '',
      reasons: nonDeferredConflicts,
      deferredCount: schedule.deferredBlocks.length,
      conflictCount: schedule.conflicts.length
    },
    profile: {
      activeId: activeProfileId,
      displayName: profileDisplayName,
      activityCount: profileCount,
      hint: isEn
        ? `${profileDisplayName} active (${profileCount} ${profileCount === 1 ? 'activity' : 'activities'}). Switching profiles only changes the activity list; memorization and prayer times stay the same.`
        : `${profileDisplayName} aktif (${profileCount} aktivitas). Pergantian profil hanya mengubah daftar aktivitas; hafalan dan shalat tetap sama.`,
      options: ['profile_1', 'profile_2', 'profile_3'].map((pid) => ({
        id: pid,
        name: formatProfileDisplayName((synced.routineProfiles[pid] && synced.routineProfiles[pid].name) || pid, lang),
        selected: pid === activeProfileId
      }))
    }
  };
}

function parseManzilSpanBoundarySubPure(subText) {
  const raw = String(subText || '').trim();
  const match = raw.match(/^Juz\s+(\d+)\s*·\s*(.+)$/i);
  if (match) return { juz: Number(match[1]), label: match[2].trim() };
  return { juz: null, label: raw };
}

function collectDistinctJuzFromSpansPure(spans) {
  const juzSet = new Set();
  (spans || []).forEach((sp) => {
    const sInfo = parseManzilSpanBoundarySubPure(sp && sp.startSub);
    const fInfo = parseManzilSpanBoundarySubPure(sp && sp.finishSub);
    if (sInfo.juz) juzSet.add(sInfo.juz);
    if (fInfo.juz) juzSet.add(fInfo.juz);
    const sPg = Math.max(1, Math.min(604, Math.round(Number(sp && sp.startPage) || 1)));
    const ePg = Math.max(sPg, Math.min(604, Math.round(Number(sp && sp.endPage) || sPg)));
    for (let pg = sPg + 1; pg < ePg; pg += 1) {
      const startEdge = getPageEdgeAyah(pg, 'start');
      const endEdge = getPageEdgeAyah(pg, 'end');
      juzSet.add(getJuzNumberForSurahAyah(startEdge.s, startEdge.a));
      juzSet.add(getJuzNumberForSurahAyah(endEdge.s, endEdge.a));
    }
  });
  return Array.from(juzSet).sort((a, b) => a - b);
}

function formatManzilCardJuzHeaderPure(juzNums) {
  const list = Array.from(new Set((juzNums || []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30))).sort((a, b) => a - b);
  if (!list.length) return 'JUZ —';
  if (list.length === 1) return `JUZ ${list[0]}`;
  if (list.length === 2) return `JUZ ${list[0]} & ${list[1]}`;
  return `JUZ ${list.slice(0, -1).join(', ')} & ${list[list.length - 1]}`;
}

function formatManzilCardPagesHeaderPure(fullPages, partialSpans, lang = 'id') {
  const isEn = lang === 'en';
  const full = Array.from(new Set((fullPages || []).map(Number).filter((pg) => Number.isFinite(pg) && pg >= 1))).sort((a, b) => a - b);
  const partialPages = Array.from(new Set((partialSpans || []).map((ps) => Number(ps && ps.page)).filter((pg) => Number.isFinite(pg) && pg >= 1))).sort((a, b) => a - b);
  if (isEn) {
    if (full.length && partialPages.length) return `PAGES ${groupPageRuns(full)} + PARTIAL ${groupPageRuns(partialPages)} (${full.length} ${full.length === 1 ? 'PG.' : 'PGS.'} + ${partialPages.length} PARTIAL)`;
    if (full.length) return `${full.length === 1 ? 'PAGE' : 'PAGES'} ${groupPageRuns(full)} (${full.length} ${full.length === 1 ? 'PAGE' : 'PAGES'})`;
    if (partialPages.length) return `PARTIAL ${partialPages.length === 1 ? 'PAGE' : 'PAGES'} ${groupPageRuns(partialPages)} (${partialPages.length} PARTIAL)`;
    return '—';
  }
  if (full.length && partialPages.length) return `HALAMAN ${groupPageRuns(full)} + PARSIAL ${groupPageRuns(partialPages)} (${full.length} HAL. + ${partialPages.length} PARSIAL)`;
  if (full.length) return `HALAMAN ${groupPageRuns(full)} (${full.length} HALAMAN)`;
  if (partialPages.length) return `HALAMAN PARSIAL ${groupPageRuns(partialPages)} (${partialPages.length} PARSIAL)`;
  return '—';
}

function formatManzilSpanAyahTextPure(sp, showJuzPrefix) {
  const s = parseManzilSpanBoundarySubPure(sp && sp.startSub);
  const f = parseManzilSpanBoundarySubPure(sp && sp.finishSub);
  if (!s.label && !f.label) return '';
  if (!f.label || (s.juz === f.juz && s.label === f.label)) {
    return (showJuzPrefix && s.juz) ? `Juz ${s.juz} · ${s.label}` : s.label;
  }
  if (s.juz !== null && f.juz !== null && s.juz !== f.juz) {
    return `Juz ${s.juz} · ${s.label} → Juz ${f.juz} · ${f.label}`;
  }
  const core = `${s.label} → ${f.label}`;
  return (showJuzPrefix && s.juz) ? `Juz ${s.juz} · ${core}` : core;
}

export function formatPriorJuzSummaryPure(rawList, lang = 'id') {
  const isEn = lang === 'en';
  const list = parsePriorJuzList(rawList);
  if (!list.length) return isEn ? 'None selected' : 'Belum dipilih';
  if (list.length === 30) return isEn ? 'All 30 Juz' : 'Semua 30 Juz';
  const runs = [];
  list.forEach((j) => {
    if (runs.length && runs[runs.length - 1][1] + 1 === j) runs[runs.length - 1][1] = j;
    else runs.push([j, j]);
  });
  const parts = runs.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`));
  const joined = parts.join(', ');
  if (list.length === 1) return `Juz ${joined}`;
  if (parts.length <= 2 && joined.length <= 10) return `Juz ${joined}`;
  return `${joined} (${list.length} Juz)`;
}

export function selectHifzViewModel(state, activeListTab, now) {
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const isHifzActive = Boolean(state && state.hifzEnabled);
  const tab = activeListTab === 'manzil' ? 'manzil' : 'sabqi';
  const hifz = getHifzPrescription(state, now, 0, false);
  const p = hifz.phase || resolveAutoHifzPhase(state);
  const catShort = p === 'high' ? '> 7 JUZ' : '< 7 JUZ';
  const s = deriveActiveFrontier(state);
  const tr = s.targetRange;
  const lvCtx = getLVManzilContext(state, lang);
  const memorizedPageCount = getMemorizedPageSet(tr, lvCtx.gradFullPages, lvCtx.priorList).size;
  const progPages = Math.min(141, memorizedPageCount);

  const modeLabels = isEn
    ? { quarter_page: '1/4 Pg.', half_page: '1/2 Pg.', one_page: '1 Pg.', multi_page: `${s.pagesPerDay} ${s.pagesPerDay === 1 ? 'Pg.' : 'Pgs.'}`, ayah: `${s.ayahsPerDay} ${s.ayahsPerDay === 1 ? 'Ayah' : 'Ayahs'}` }
    : { quarter_page: '1/4 Hal.', half_page: '1/2 Hal.', one_page: '1 Hal.', multi_page: `${s.pagesPerDay} Hal.`, ayah: `${s.ayahsPerDay} Ayat` };
  const posLabel = s.sabaqCompleted
    ? 'Khatam'
    : (s.targetCompleted
        ? (isEn ? 'Target done' : 'Target selesai')
        : (s.mode === 'ayah' ? `${getSurahByNumber(s.surahNum).name} ${s.surahNum}:${s.startAyah}` : `${isEn ? 'Pg.' : 'Hal.'} ${s.currentPage}`));
  const scopeLabel = tr.targetJuz > 0 ? `Juz ${tr.targetJuz} · ` : '';
  const frozenTag = (isHifzActive && state.sabaqFrozen) ? (isEn ? ' · Paused' : ' · Ditahan') : '';
  const sabaqSummary = `${scopeLabel}${modeLabels[s.mode] || 'Sabaq'} · ${posLabel}${frozenTag}`;

  const activeLvPace = getActiveLVPace(state);
  const activeHvPace = hvPace(state);
  const paceLabel = p === 'high'
    ? `${activeHvPace} ${isEn ? 'Juz/Day' : 'Juz/Hari'}`
    : `${activeLvPace} ${isEn ? 'Pgs/Day' : 'Hal/Hari'}`;
  const manzilSummary = isHifzActive
    ? `${catShort} · ${isEn ? 'Day' : 'Hari'} ${hifz.displayDay}/${hifz.maxDays} · ${paceLabel}`
    : (isEn ? 'Disabled · Reading Mode' : 'Nonaktif · Mode Bacaan');

  // Sabqi list
  const sabqiUnits = isHifzActive ? getSabqiUnits(state) : [];
  const sabqiList = sabqiUnits.map((item, idx) => {
    const pg = getSabqiUnitPageSpan(item).startPage;
    const juzNo = getJuzNumberForPage(pg);
    const ageDays = Math.max(0, Math.min(6, Math.round(Number(item.sabqiPasses) || 0)));
    const dayLbl = isEn ? 'DAY' : 'HARI';
    const latestTag = idx === sabqiUnits.length - 1 ? (isEn ? ' · LATEST' : ' · TERBARU') : '';
    const pgLbl = isEn ? 'PAGE' : 'HALAMAN';
    return {
      index: idx + 1,
      isLatest: idx === sabqiUnits.length - 1,
      juz: juzNo,
      page: pg,
      ageDay: ageDays + 1,
      headerLeft: `SABQI #${idx + 1} · ${dayLbl} ${ageDays + 1}/7${latestTag}`,
      headerRight: `JUZ ${juzNo} · ${pgLbl} ${pg}`,
      text: formatMemorizedUnitShort(item, true, lang)
    };
  });

  // Manzil list
  let manzilList = [];
  let manzilHint = '';
  let cycleDay = hifz.displayDay || 1;
  let cycleMax = hifz.maxDays || 1;
  let cycleMaxText = `/ ${cycleMax}`;

  if (isHifzActive) {
    if (p === 'low') {
      manzilHint = lvCtx.pool.length === 0
        ? (isEn
            ? 'Manzil List (< 7 Juz): no pages yet. Pages enter Manzil after passing 7 days of Sabqi or after selecting Previously Memorized Juz.'
            : 'Daftar Manzil (< 7 Juz): belum ada halaman. Halaman masuk Manzil setelah lulus Sabqi 7 hari atau setelah mengisi Juz Hafalan Lama.')
        : (isEn
            ? `Manzil List < 7 Juz (${activeLvPace} pages/day): cycling ${lvCtx.pool.length} ${lvCtx.pool.length === 1 ? 'page' : 'pages'} graduated from 7-day Sabqi & Previously Memorized Juz.`
            : `Daftar Manzil < 7 Juz (${activeLvPace} halaman/hari): memutar ${lvCtx.pool.length} halaman lulus Sabqi 7 hari & Juz Hafalan Lama.`);
      const todayPages = new Set((hifz.manzilSlice && hifz.manzilSlice.pages) || []);
      if (lvCtx.pool.length === 0) {
        const emptyPartials = (lvCtx.partials && lvCtx.partials.length) ? lvCtx.partials : (lvCtx.partial ? [lvCtx.partial] : []);
        if (emptyPartials.length) {
          const spans = buildLineGroupSpans([], emptyPartials, lang);
          const juzList = collectDistinctJuzFromSpansPure(spans);
          manzilList = [{
            isToday: true,
            headerLeft: `${isEn ? 'DAY' : 'HARI'} 1/1 · ${formatManzilCardJuzHeaderPure(juzList)} · ${isEn ? 'PARTIAL' : 'PARSIAL'}`,
            headerRight: formatManzilCardPagesHeaderPure([], emptyPartials, lang),
            spans: spans.map((sp) => ({
              pagesText: sp.startText === sp.finishText ? sp.startText : `${sp.startText} → ${sp.finishText}`,
              ayahText: formatManzilSpanAyahTextPure(sp, juzList.length > 1)
            }))
          }];
        }
      } else {
        const totalDays = Math.max(1, Math.ceil(lvCtx.pool.length / activeLvPace));
        const unlistedPs = (lvCtx.partials || (lvCtx.partial ? [lvCtx.partial] : [])).filter((ps) => ps && !lvCtx.pool.includes(ps.page));
        const attachOf = (psPage) => {
          let anchor = null;
          for (let i = 0; i < lvCtx.pool.length; i += 1) {
            if (lvCtx.pool[i] <= psPage) anchor = lvCtx.pool[i];
            else break;
          }
          return anchor !== null ? anchor : lvCtx.pool[0];
        };
        for (let dIdx = 0; dIdx < totalDays; dIdx += 1) {
          const chunk = lvCtx.pool.slice(dIdx * activeLvPace, (dIdx + 1) * activeLvPace);
          if (!chunk.length) continue;
          const isTodayChunk = chunk.some((pg) => todayPages.has(pg)) && (dIdx + 1 === hifz.displayDay);
          const chunkPartials = unlistedPs.filter((ps) => chunk.includes(attachOf(ps.page)));
          const spans = buildLineGroupSpans(chunk, chunkPartials, lang);
          const juzList = collectDistinctJuzFromSpansPure(spans);
          manzilList.push({
            isToday: isTodayChunk,
            headerLeft: `${isEn ? 'DAY' : 'HARI'} ${dIdx + 1}/${totalDays} · ${formatManzilCardJuzHeaderPure(juzList)}${isTodayChunk ? (isEn ? ' · TODAY' : ' · HARI INI') : ''}`,
            headerRight: formatManzilCardPagesHeaderPure(chunk, chunkPartials, lang),
            spans: spans.map((sp) => ({
              pagesText: sp.startText === sp.finishText ? sp.startText : `${sp.startText} → ${sp.finishText}`,
              ayahText: formatManzilSpanAyahTextPure(sp, juzList.length > 1)
            }))
          });
        }
      }
    } else {
      const hvc = getHVContext(state, lang);
      const hvFirstJuz = (hifz.hvRange && hifz.hvRange.firstJuz) || '';
      const r = getHighVolumeDailyRange(state.phaseDay, state.HighVolumeJuzPerDay, hvc.fullPages, getManzilJuzCursor(state), hvc.partial, 0, hvc.priorList, hvc.targetRange, lang);
      cycleDay = r.cycleDay;
      cycleMax = r.cycleTotal;
      cycleMaxText = isEn ? `/ ${r.cycleTotal} (cycle)` : `/ ${r.cycleTotal} (putaran)`;
      manzilHint = isEn ? 'Manzil List (> 7 Juz): cycling through memorized juz.' : 'Daftar Manzil (> 7 Juz): mengulang juz yang sudah hafal.';
      const roster = getHighVolumeMemorizedJuzList(hvc.fullPages, hvc.partial, hvc.priorList, hvc.targetRange, lang);
      const curIdx = Math.max(0, roster.findIndex((j) => j.juz === hvFirstJuz));
      const activeSet = new Set();
      if (hvFirstJuz && roster.length) {
        activeSet.add(roster[curIdx].juz);
        if (activeHvPace === 2 && roster.length >= 2) activeSet.add(roster[(curIdx + 1) % roster.length].juz);
      }
      manzilList = roster.map((item) => {
        const isTodayItem = activeSet.has(item.juz);
        const ps = (Array.isArray(item.partialSpans) && item.partialSpans.length) ? item.partialSpans : (item.partialSpan ? [item.partialSpan] : []);
        const fullPages = Array.isArray(item.fullPagesList) ? item.fullPagesList : [];
        const spans = buildLineGroupSpans(fullPages, ps, lang);
        const overrideAyahText = (!item.isPartial && spans.length === 1) ? `${item.start} → ${item.end}` : null;
        return {
          juz: item.juz,
          isPartial: Boolean(item.isPartial),
          isToday: isTodayItem,
          headerLeft: `JUZ ${item.juz}${item.isPartial ? (isEn ? ' · PARTIAL' : ' · PARSIAL') : ''}${isTodayItem ? (isEn ? ' · TODAY' : ' · HARI INI') : ''}`,
          headerRight: formatManzilCardPagesHeaderPure(fullPages, ps, lang),
          spans: spans.map((sp, idx) => ({
            pagesText: sp.startText === sp.finishText ? sp.startText : `${sp.startText} → ${sp.finishText}`,
            ayahText: (overrideAyahText && idx === 0 && spans.length === 1) ? overrideAyahText : formatManzilSpanAyahTextPure(sp, false)
          }))
        };
      });
    }
  }

  const isSabaqFrozen = Boolean(state.sabaqFrozen);
  const hasSetManzil = Boolean(hifz && hifz.steps && hifz.steps[0] && hifz.steps[0].hasManzilTarget);
  const hasSetSabqi = Boolean(hifz && hifz.steps && hifz.steps[1] && hifz.steps[1].hasSabqiTarget);
  const effSetManzilFail = Boolean(state.manzilFailedToday) && hasSetManzil;
  const effSetSabqiFail = Boolean(state.sabqiFailedToday) && hasSetSabqi;
  const lockedByDawnFail = isHifzActive && (effSetManzilFail || effSetSabqiFail);
  const failSubject = (effSetManzilFail && effSetSabqiFail)
    ? (isEn ? 'Manzil and Sabqi' : 'Manzil dan Sabqi')
    : (effSetManzilFail ? 'Manzil' : 'Sabqi');

  const quarterSlotOptions = [0, 1, 2, 3].map((idx) => {
    const div = getPageDivisionLineRange(s.currentPage, 'quarter_page', idx);
    return { value: idx, label: formatBarisSpanText(div.startLine, div.endLine, lang) };
  });

  const lvMagOn = Boolean(state.lvMaghribEnabled);
  const hvMagOn = hvHasMaghribManzil(state);
  const priorJuzList = parsePriorJuzList(state && state.priorJuzList);

  return {
    lang,
    hifzEnabled: isHifzActive,
    modeToggleLabel: isEn
      ? (isHifzActive ? 'HIFZ MODE' : 'READING MODE')
      : (isHifzActive ? 'MODE HAFALAN' : 'MODE BACAAN'),
    activeListTab: tab,
    phase: p,
    phaseBadge: isEn
      ? (p === 'high' ? 'AUTO · MEMORIZATION > 7 JUZ' : 'AUTO · MEMORIZATION < 7 JUZ')
      : (p === 'high' ? 'OTOMATIS · HAFALAN > 7 JUZ' : 'OTOMATIS · HAFALAN < 7 JUZ'),
    phaseProgressText: isEn
      ? (p === 'high' ? `${memorizedPageCount} PAGES MEMORIZED` : `${progPages} / 141 PAGES GRADUATED`)
      : (p === 'high' ? `${memorizedPageCount} HALAMAN HAFALAN` : `${progPages} / 141 HALAMAN LULUS`),
    phaseDescHint: isEn
      ? (p === 'high'
          ? 'Memorization > 7 Juz: review old memorization (Manzil) 1 or 2 Juz/day + last 1–7 days (Sabqi) + new memorization (Sabaq).'
          : `Memorization < 7 Juz: review old memorization (Manzil) ${activeLvPace} pages/day + last 1–7 days (Sabqi) + new memorization (Sabaq).`)
      : (p === 'high'
          ? "Hafalan > 7 Juz: muraja'ah hafalan lama (Manzil) 1 atau 2 Juz/hari + hafalan 1–7 hari terakhir (Sabqi) + hafalan baru (Sabaq)."
          : `Hafalan < 7 Juz: muraja'ah hafalan lama (Manzil) ${activeLvPace} halaman/hari + hafalan 1–7 hari terakhir (Sabqi) + hafalan baru (Sabaq).`),
    memorizedPageCount,
    sabaqTitle: isEn
      ? (isHifzActive ? 'New Memorization (Sabaq)' : 'Reading Target')
      : (isHifzActive ? 'Hafalan Baru (Sabaq)' : 'Target Bacaan'),
    sabaqScopeLabel: isEn
      ? (isHifzActive ? 'Memorization scope' : 'Reading scope')
      : (isHifzActive ? 'Cakupan hafalan' : 'Cakupan bacaan'),
    sabaqSummary,
    manzilSummary,
    frontier: { ...s, targetRange: { ...tr } },
    controls: {
      mode: s.mode,
      targetJuz: tr.targetJuz,
      startPage: tr.startPage,
      endPage: tr.endPage,
      currentPage: s.currentPage,
      subSlot: s.subSlot,
      pagesPerDay: s.pagesPerDay,
      surahNum: s.surahNum,
      startAyah: s.startAyah,
      startSurahMaxAyah: getSurahByNumber(s.surahNum).ayahs,
      endSurah: tr.endSurah,
      endAyah: tr.endAyah,
      endSurahMaxAyah: getSurahByNumber(tr.endSurah).ayahs,
      ayahsPerDay: s.ayahsPerDay,
      quarterSlotOptions,
      sundayNewSabaq: Boolean(s.sundayNewSabaq),
      sundayLabel: isEn
        ? (!isHifzActive ? 'SUNDAY: DAILY READING ON' : (s.sundayNewSabaq ? 'SUNDAY: NEW SABAQ ON' : 'SUNDAY: AUDIT ONLY'))
        : (!isHifzActive ? 'MINGGU: BACAAN HARIAN AKTIF' : (s.sundayNewSabaq ? 'MINGGU: SABAQ BARU AKTIF' : 'MINGGU: EVALUASI SAJA')),
      sabaqFrozen: isSabaqFrozen,
      sabaqFreezeLocked: lockedByDawnFail,
      sabaqFreezeLabel: isEn
        ? (!isHifzActive ? 'PAUSE MEMORIZATION (DISABLED)' : (isSabaqFrozen ? 'NEW MEMORIZATION PAUSED' : 'ADD NEW MEMORIZATION'))
        : (!isHifzActive ? 'STOP HAFALAN (NONAKTIF)' : (isSabaqFrozen ? 'TAHAN HAFALAN BARU' : 'TAMBAH HAFALAN BARU')),
      sabaqFreezeHint: !isHifzActive
        ? (isEn ? 'Not available in Reading Mode.' : 'Tidak tersedia pada Mode Bacaan.')
        : (lockedByDawnFail
            ? (isEn
                ? `PAUSED TODAY: ${failSubject} not fluent (repeats tomorrow). Use Undo Last Action on Home if tapped by mistake.`
                : `DIHENTIKAN HARI INI: ${failSubject} belum lancar (diulang besok). Gunakan Batalkan Aksi Terakhir di Beranda jika salah ketuk.`)
            : ''),
      surahs: SURAHS_114.map((su) => ({ number: su.number, name: su.name, ayahs: su.ayahs }))
    },
    corpus: {
      enabled: isHifzActive,
      hint: !isHifzActive
        ? (isEn ? 'Enable Hifz Mode above to view Sabqi & Manzil lists.' : 'Aktifkan Mode Hafalan di atas untuk membuka daftar Sabqi & Manzil.')
        : (tab === 'sabqi'
            ? (isEn ? "Today's Sabqi: items 1–7." : 'Sabqi hari ini: nomor 1-7.')
            : manzilHint),
      emptyText: !isHifzActive
        ? (isEn ? 'Sabqi & Manzil lists are disabled in Reading Mode.' : 'Daftar Sabqi & Manzil nonaktif pada Mode Bacaan.')
        : (tab === 'sabqi'
            ? (isEn ? 'No 7-day Sabqi yet. Complete Sabaq today to start filling items 1–7.' : 'Belum ada Sabqi 7 hari. Selesaikan Sabaq hari ini untuk mulai mengisi daftar 1–7.')
            : (p === 'high'
                ? (isEn ? 'No Juz graduated to Manzil yet. Complete Sabaq & 7-day Sabqi or select Previously Memorized Juz.' : 'Belum ada Juz yang lulus ke Manzil. Selesaikan Sabaq & Sabqi 7 hari atau isi Juz Hafalan Lama.')
                : (isEn ? 'No pages in Manzil (< 7 Juz) yet. Select Previously Memorized Juz above or complete 7 days of Sabqi.' : 'Belum ada halaman di daftar Manzil (< 7 Juz). Isi Juz Hafalan Lama di atas atau selesaikan 7 hari Sabqi.'))),
      sabqiList,
      manzilList
    },
    manzil: {
      priorJuzList,
      priorJuzSummary: formatPriorJuzSummaryPure(priorJuzList, lang),
      cycleDay,
      cycleMax,
      cycleMaxText,
      lvMaghribEnabled: lvMagOn,
      lvPace: activeLvPace,
      lvSlotHint: isEn
        ? (lvMagOn ? `Splits ${activeLvPace} pages across Fajr & Maghrib.` : 'Fajr: 10-page Manzil.')
        : (lvMagOn ? `Membagi ${activeLvPace} halaman pada Subuh & Maghrib.` : 'Subuh: Manzil 10 halaman.'),
      hvMaghribEnabled: hvMagOn,
      hvPace: activeHvPace,
      hvSlotHint: isEn
        ? (activeHvPace === 2 ? '2 Juz split across Fajr and Maghrib.' : (hvMagOn ? 'Splits 1 Juz across Fajr & Maghrib.' : 'Fajr: 1 Juz.'))
        : (activeHvPace === 2 ? '2 Juz dibagi pada Subuh dan Maghrib.' : (hvMagOn ? 'Membagi 1 Juz pada Subuh & Maghrib.' : 'Subuh: 1 Juz.'))
    }
  };
}

function getIbadahQualityLabel(code, lang) {
  if (code === 'j') return t(lang, 'ibadahModal.qualJ');
  if (code === 'a') return t(lang, 'ibadahModal.qualA');
  if (code === 'l') return t(lang, 'ibadahModal.qualL');
  return t(lang, 'ibadahModal.qualNone');
}

function getSunnahTimeDetailPure(item, lang, tf) {
  const s = formatDisplayTime(item.start, tf);
  const e = formatDisplayTime(item.end, tf);
  if (item.id === 'tahajjud') return t(lang, 'ibadahModal.sunnahTimeTahajjud', { start: s, end: e });
  if (item.id === 'dzikir_pagi') return t(lang, 'ibadahModal.sunnahTimeDzikirPagi', { start: s, end: e });
  if (item.id === 'dhuha') return t(lang, 'ibadahModal.sunnahTimeDhuha', { start: s, end: e });
  if (item.id === 'rawatib') return t(lang, 'ibadahModal.sunnahTimeRawatib', { start: s });
  if (item.id === 'dzikir_petang') return t(lang, 'ibadahModal.sunnahTimeDzikirPetang', { start: s, end: e });
  if (item.id === 'puasa_senin_kamis') return t(lang, 'ibadahModal.sunnahTimePuasa', { start: s, end: e });
  return `${s}–${e}`;
}

function formatDateBadgeTextPure(dateStr, dow, lang) {
  const parts = String(dateStr || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return String(dateStr || '');
  const [year, monthNum, dayNum] = parts;
  return `${getDayName(dow, lang, 'short')}, ${dayNum} ${getMonthName(monthNum - 1, lang).slice(0, 3)} ${year}`;
}

export function selectIbadahTodayViewModel(state, now) {
  const lang = normalizeLang(state && state.language);
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  const presets = normalizeIbadahPresets(state && state.ibadahPresets);
  const anyEnabled = hasAnyIbadahPresetEnabled(state);
  const todayStr = getLocalDateString(now);
  const dow = now.getDay();
  const prayerTimes = getActivePrayerTimes(state, now);

  if (!anyEnabled) {
    return {
      lang,
      timeFormat: tf,
      todayStr,
      anyEnabled: false,
      defaultTab: 'stats',
      title: t(lang, 'ibadahModal.title'),
      emptyNote: t(lang, 'ibadahModal.emptyTodayNote'),
      openWorshipSettingsLabel: t(lang, 'ibadahModal.openWorshipSettings'),
      presets,
      activePrayer: null,
      prayers: [],
      sunnah: []
    };
  }

  const activePrayerKey = getActivePrayerWindowKey(prayerTimes, now);
  const elapsedList = getElapsedPrayerKeysForDate(todayStr, todayStr, prayerTimes, now);
  const elapsedSet = new Set(elapsedList);
  const logs = (state && state.ibadahLogs && typeof state.ibadahLogs === 'object') ? state.ibadahLogs : {};
  const todayEntry = logs[todayStr] || null;
  const todayPrayers = (todayEntry && todayEntry.p) ? todayEntry.p : {};
  const todaySunnah = (todayEntry && Array.isArray(todayEntry.n)) ? todayEntry.n : [];
  const todayRawatib = (todayEntry && Number.isInteger(todayEntry.r)) ? todayEntry.r : 0;

  let activePrayer = null;
  let prayers = [];
  if (presets.prayer_5) {
    if (activePrayerKey) {
      const q = todayPrayers[activePrayerKey] || null;
      activePrayer = {
        key: activePrayerKey,
        name: getPrayerLabel(activePrayerKey, lang, false),
        timeText: formatDisplayTime(prayerTimes[activePrayerKey], tf),
        kicker: t(lang, 'ibadahModal.activePrayerKicker'),
        badgeText: q ? getIbadahQualityLabel(q, lang) : t(lang, 'ibadahModal.activeBadge'),
        currentQuality: q,
        options: IBADAH_QUALITY_CODES.map((code) => ({
          code,
          label: getIbadahQualityLabel(code, lang),
          selected: q === code,
          disabled: false
        }))
      };
    } else {
      activePrayer = {
        key: null,
        kicker: t(lang, 'ibadahModal.beforeSubuhKicker'),
        note: t(lang, 'ibadahModal.beforeSubuhNote', { time: formatDisplayTime(prayerTimes.subuh, tf) })
      };
    }
    prayers = IBADAH_PRAYER_KEYS.map((pk) => {
      const isElapsed = elapsedSet.has(pk);
      const isCurrent = pk === activePrayerKey;
      const curQ = isElapsed ? (todayPrayers[pk] || null) : null;
      return {
        key: pk,
        name: getPrayerLabel(pk, lang, false),
        timeText: formatDisplayTime(prayerTimes[pk], tf),
        isElapsed,
        isCurrent,
        currentQuality: curQ,
        statusText: !isElapsed ? t(lang, 'ibadahModal.upcomingBadge') : getIbadahQualityLabel(curQ, lang),
        options: IBADAH_QUALITY_CODES.map((code) => ({
          code,
          label: getIbadahQualityLabel(code, lang),
          selected: isElapsed && curQ === code,
          disabled: !isElapsed
        }))
      };
    });
  }

  const anySunnahOn = IBADAH_SUNNAH_IDS.some((sid) => Boolean(presets[sid]));
  const sunnahItems = anySunnahOn
    ? getIbadahPresetsForDay(state, now, prayerTimes).filter((it) => it.kind === 'sunnah')
    : [];
  const sunnah = sunnahItems.map((it) => {
    if (it.id === 'rawatib') {
      return {
        id: 'rawatib',
        kind: 'counter',
        title: it.title,
        subtitle: getSunnahTimeDetailPure(it, lang, tf),
        count: todayRawatib,
        max: IBADAH_RAWATIB_MAX,
        valueText: `${todayRawatib} / ${IBADAH_RAWATIB_MAX}`,
        canDecrement: todayRawatib > 0,
        canIncrement: todayRawatib < IBADAH_RAWATIB_MAX
      };
    }
    return {
      id: it.id,
      kind: 'toggle',
      title: it.title,
      subtitle: getSunnahTimeDetailPure(it, lang, tf),
      checked: todaySunnah.includes(it.id),
      disabled: false
    };
  });
  if (presets.puasa_senin_kamis && dow !== 1 && dow !== 4) {
    sunnah.push({
      id: 'puasa_senin_kamis',
      kind: 'toggle',
      title: t(lang, 'ibadahModal.sunnahName.puasa_senin_kamis'),
      subtitle: t(lang, 'ibadahModal.monThuOnly'),
      checked: false,
      disabled: true
    });
  }

  return {
    lang,
    timeFormat: tf,
    todayStr,
    dow,
    anyEnabled: true,
    defaultTab: 'today',
    title: t(lang, 'ibadahModal.title'),
    presets,
    prayerTimes: { ...prayerTimes },
    activePrayer,
    prayers,
    sunnah
  };
}

function getHeatmapTierPure(day) {
  if (day.elapsedCount === 0) {
    return (day.sunnahChecked && day.sunnahChecked.length > 0) || day.rawatibCount > 0 ? 'sunnah-only' : 'empty-history';
  }
  if (day.loggedCount === 0) return 'unrecorded';
  const score = ((day.counts.j * 3) + (day.counts.a * 2) + (day.counts.l * 1)) / day.loggedCount;
  if (score >= 2.5) return 'tier-j';
  if (score >= 1.75) return 'tier-a';
  return 'tier-l';
}

export function selectIbadahStatsViewModel(state, range, now) {
  const lang = normalizeLang(state && state.language);
  const rangeMode = range === '12m' ? '12m' : '30d';
  const stats = computeIbadahStats(state, now, rangeMode);
  const sum = stats.summary;
  const pctLogged = (n) => (sum.loggedTotal > 0 ? Math.round((n / sum.loggedTotal) * 100) : 0);
  const pctElapsed = (n) => (sum.elapsedTotal > 0 ? Math.round((n / sum.elapsedTotal) * 100) : 0);
  const todayStr = getLocalDateString(now);
  const prayerTimes = getActivePrayerTimes(state, now);
  const elapsedTodaySet = new Set(getElapsedPrayerKeysForDate(todayStr, todayStr, prayerTimes, now));

  const legend = [
    { code: 'j', label: getIbadahQualityLabel('j', lang), count: sum.congregation, pct: pctLogged(sum.congregation), valueText: `${sum.congregation} (${pctLogged(sum.congregation)}%)` },
    { code: 'a', label: getIbadahQualityLabel('a', lang), count: sum.onTime, pct: pctLogged(sum.onTime), valueText: `${sum.onTime} (${pctLogged(sum.onTime)}%)` },
    { code: 'l', label: getIbadahQualityLabel('l', lang), count: sum.endTime, pct: pctLogged(sum.endTime), valueText: `${sum.endTime} (${pctLogged(sum.endTime)}%)` },
    { code: 'u', label: getIbadahQualityLabel(null, lang), count: sum.unrecorded, pct: pctElapsed(sum.unrecorded), valueText: sum.elapsedTotal > 0 ? `${sum.unrecorded}/${sum.elapsedTotal} (${pctElapsed(sum.unrecorded)}%)` : '0' }
  ];

  const days30 = (stats.days30 || []).map((day) => {
    const sunnahNames = (day.sunnahChecked || []).map((sid) => t(lang, `ibadahModal.sunnahName.${sid}`));
    if (day.rawatibCount > 0) {
      sunnahNames.push(t(lang, 'ibadahModal.rawatibDetailChip', { count: day.rawatibCount, max: IBADAH_RAWATIB_MAX }));
    }
    return {
      dateStr: day.dateStr,
      dayNumber: Number(day.dateStr.slice(8, 10)),
      dow: day.dow,
      dateBadgeText: formatDateBadgeTextPure(day.dateStr, day.dow, lang),
      isToday: Boolean(day.isToday),
      tier: getHeatmapTierPure(day),
      hasUnrecorded: day.elapsedCount > 0 && day.loggedCount > 0 && day.counts.unrecorded > 0,
      elapsedCount: day.elapsedCount,
      loggedCount: day.loggedCount,
      counts: { ...day.counts },
      prayers: IBADAH_PRAYER_KEYS.map((pk) => {
        const q = (day.prayers && day.prayers[pk]) || null;
        const isUpcoming = Boolean(day.isToday && !elapsedTodaySet.has(pk));
        return {
          key: pk,
          name: getPrayerLabel(pk, lang, false),
          quality: q,
          isUpcoming,
          statusText: isUpcoming ? t(lang, 'ibadahModal.upcomingBadge') : (day.elapsedCount === 0 && !q ? '—' : getIbadahQualityLabel(q, lang))
        };
      }),
      sunnahChecked: [...(day.sunnahChecked || [])],
      rawatibCount: day.rawatibCount || 0,
      sunnahSummaryText: sunnahNames.length > 0 ? sunnahNames.join(' · ') : t(lang, 'ibadahModal.noSunnahThatDay')
    };
  });

  const months12 = (stats.months12 || []).map((m) => {
    const logged = m.counts.j + m.counts.a + m.counts.l;
    const pctLog = (n) => (logged > 0 ? Math.round((n / logged) * 100) : 0);
    const pctEl = (n) => (m.elapsedTotal > 0 ? Math.round((n / m.elapsedTotal) * 100) : 0);
    return {
      monthKey: m.monthKey,
      year: m.year,
      monthIdx: m.monthIdx,
      shortMonth: getMonthName(m.monthIdx, lang).slice(0, 3),
      fullLabel: `${getMonthName(m.monthIdx, lang)} ${m.year}`,
      elapsedTotal: m.elapsedTotal,
      loggedTotal: logged,
      counts: { ...m.counts },
      metaText: m.elapsedTotal > 0 ? `${logged}/${m.elapsedTotal}` : t(lang, 'ibadahModal.noElapsedMonth'),
      metrics: [
        { code: 'j', label: getIbadahQualityLabel('j', lang), valueText: `${m.counts.j} (${pctLog(m.counts.j)}%)` },
        { code: 'a', label: getIbadahQualityLabel('a', lang), valueText: `${m.counts.a} (${pctLog(m.counts.a)}%)` },
        { code: 'l', label: getIbadahQualityLabel('l', lang), valueText: `${m.counts.l} (${pctLog(m.counts.l)}%)` },
        { code: 'u', label: getIbadahQualityLabel(null, lang), valueText: m.elapsedTotal > 0 ? `${m.counts.unrecorded} (${pctEl(m.counts.unrecorded)}%)` : '0 (0%)' }
      ]
    };
  });

  const byPrayer = IBADAH_PRAYER_KEYS.map((pk) => {
    const item = (stats.byPrayer && stats.byPrayer[pk]) || { j: 0, a: 0, l: 0, unrecorded: 0, elapsedTotal: 0 };
    const total = item.elapsedTotal;
    const logged = item.j + item.a + item.l;
    return {
      key: pk,
      name: getPrayerLabel(pk, lang, false),
      ...item,
      loggedTotal: logged,
      numsText: total > 0 ? `${item.j}/${item.a}/${item.l} · ${item.unrecorded} (${logged}/${total})` : '0/0'
    };
  });

  const sunnahStats = (stats.sunnahStats || []).map((item) => {
    const targetDenom = Number.isFinite(Number(item.targetTotal))
      ? Number(item.targetTotal)
      : (item.id === 'rawatib' ? item.applicableDays * IBADAH_RAWATIB_MAX : item.applicableDays);
    const pct = targetDenom > 0 ? Math.round((item.doneCount / targetDenom) * 100) : 0;
    const ratioText = item.id === 'rawatib'
      ? t(lang, 'ibadahModal.rawatibRatio', { done: item.doneCount, target: targetDenom, pct })
      : (() => {
          const base = t(lang, 'ibadahModal.sunnahRatio', { done: item.doneCount, applicable: item.applicableDays, pct });
          return item.id === 'puasa_senin_kamis' ? `${base} · ${t(lang, 'ibadahModal.monThuTag')}` : base;
        })();
    return {
      id: item.id,
      title: t(lang, `ibadahModal.sunnahName.${item.id}`),
      doneCount: item.doneCount,
      applicableDays: item.applicableDays,
      targetTotal: targetDenom,
      pct,
      ratioText,
      monthlySeries: Array.isArray(item.monthlySeries) ? item.monthlySeries.map((mp) => ({
        year: mp.year,
        monthIdx: mp.monthIdx,
        shortMonth: getMonthName(mp.monthIdx, lang).slice(0, 3),
        doneCount: mp.doneCount,
        applicableDays: mp.applicableDays,
        targetTotal: Number.isFinite(Number(mp.targetTotal)) ? Number(mp.targetTotal) : (item.id === 'rawatib' ? mp.applicableDays * IBADAH_RAWATIB_MAX : mp.applicableDays)
      })) : null
    };
  });

  return {
    lang,
    rangeMode,
    summary: { ...sum },
    summaryMetaText: sum.elapsedTotal > 0
      ? t(lang, 'ibadahModal.summaryCounts', { logged: sum.loggedTotal, elapsed: sum.elapsedTotal, unrecorded: sum.unrecorded })
      : t(lang, 'ibadahModal.noPrayerRecords'),
    legend,
    weekdays: [1, 2, 3, 4, 5, 6, 0].map((d) => getDayName(d, lang, 'short')),
    days30,
    months12,
    byPrayer,
    sunnahStats
  };
}

export function selectSystemViewModel(state, rawUi, now) {
  const ui = normalizeUiCtx(rawUi);
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  const isHifzActive = Boolean(state && state.hifzEnabled);
  const bounds = getDayBounds(state);
  const hifzPreviewState = { ...state, hifzEnabled: true };
  const phaseNow = resolveAutoHifzPhase(hifzPreviewState);
  const hvcNow = phaseNow === 'high' ? getHVContext(hifzPreviewState, lang) : null;
  const hasMagNow = Boolean(
    phaseNow === 'high' && hvHasMaghribManzil(hifzPreviewState) && hvcNow
    && getHighVolumeMemorizedJuzList(hvcNow.fullPages, hvcNow.partial, hvcNow.priorList, hvcNow.targetRange, lang).length > 0
  );
  const stepDursNow = getDawnHifzStepDurations(hifzPreviewState, phaseNow, hasMagNow, false);
  const autoSubstepsOn = state.autoSubstepDurations !== false;
  const hifzWinAutoOn = state.hifzWindowAuto !== false;
  const effHifzWinMins = getPrimaryHifzWindowMins(hifzPreviewState);
  const effReadMins = getReadingDurationMins(state);
  const evalDisp = formatDisplayTime(bounds.evalStartTime, tf);
  const sleepDisp = formatDisplayTime(bounds.sleepStartTime, tf);
  const alarmOn = state.timerAlarmEnabled !== false;

  const activePT = getActivePrayerTimes(state, now);
  const pSrc = state.prayerSource === 'gps' ? 'gps' : 'manual';
  const loc = state.gpsLocation || { lat: -6.9175, lon: 107.6191, label: 'Default Bandung', tzOffsetHours: 7, hasFix: false };
  const tzVal = loc.hasFix ? (-now.getTimezoneOffset() / 60) : (loc.tzOffsetHours ?? 7);
  const gpsStatusText = `Status: ${formatGpsLabelDisplay(loc.label || 'Tersimpan', lang)} · UTC${tzVal >= 0 ? '+' : ''}${tzVal} · Offline`;

  const subuhMins = toMinutes(activePT.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh);
  const asharMins = toMinutes(activePT.ashar || DEFAULT_MANUAL_PRAYER_TIMES.ashar);
  const rawOff = Number(state.subuhOffsetMins);
  const curOff = Number.isFinite(rawOff) ? rawOff : 15;
  const dawnWin = getDawnHifzWindow(state, activePT);
  const dispDawnStart = formatDisplayTime(dawnWin.windowStart, tf);
  const dawnModeLabel = isEn
    ? (isHifzActive ? 'Fajr Memorization' : 'Fajr Reading')
    : (isHifzActive ? 'Hafalan Subuh' : 'Bacaan Subuh');
  const prayerTimingHint = isEn
    ? `${dawnModeLabel} starts at ${dispDawnStart} (Fajr +${curOff} ${curOff === 1 ? 'min' : 'mins'}). Prayer-anchored activities adjust automatically.`
    : `${dawnModeLabel} mulai pukul ${dispDawnStart} (Subuh +${curOff} menit). Aktivitas yang mengikuti waktu shalat menyesuaikan otomatis.`;

  return {
    lang,
    timeFormat: tf,
    themePreference: state.themePreference || 'system',
    tapFeedbackMode: state.tapFeedbackMode || 'haptic',
    languageSelected: Boolean(state.languageSelected),
    timerAlarmEnabled: alarmOn,
    timerAlarmLabel: isEn ? (alarmOn ? 'ALARM: ON' : 'ALARM: OFF') : (alarmOn ? 'ALARM: AKTIF' : 'ALARM: NONAKTIF'),
    timerAlarmDesc: t(lang, ui.hasAndroidBridge ? 'sys.alarmDesc' : 'sys.alarmDescWeb'),
    storageStatusText: (ui.isContentUri || ui.storageWarning)
      ? (isEn ? 'Storage limited or full · Download a backup regularly.' : 'Penyimpanan terbatas atau penuh · Unduh cadangan secara berkala.')
      : (isEn ? 'Saved on this device' : 'Tersimpan di perangkat'),
    advanced: {
      summary: isEn
        ? (isHifzActive ? `${evalDisp}–${sleepDisp} · ${effHifzWinMins}m Fajr` : `Sleep ${sleepDisp} · Read ${effReadMins}m`)
        : (isHifzActive ? `${evalDisp}–${sleepDisp} · ${effHifzWinMins}m Subuh` : `Tidur ${sleepDisp} · Bacaan ${effReadMins}m`),
      evalStartTime: bounds.evalStartTime,
      sleepStartTime: bounds.sleepStartTime,
      autoSubstepDurations: autoSubstepsOn,
      autoSubstepsLabel: isEn
        ? (autoSubstepsOn ? 'FAJR STEP DURATIONS: AUTO' : 'FAJR STEP DURATIONS: MANUAL')
        : (autoSubstepsOn ? 'DURASI LANGKAH FAJAR: OTOMATIS' : 'DURASI LANGKAH FAJAR: MANUAL'),
      manzilMins: autoSubstepsOn ? stepDursNow.manzilMins : state.manzilMins,
      sabqiMins: autoSubstepsOn ? stepDursNow.sabqiMins : state.sabqiMins,
      sabaqMins: autoSubstepsOn ? stepDursNow.sabaqMins : state.sabaqMins,
      hifzWindowAuto: hifzWinAutoOn,
      hifzWindowAutoLabel: isEn
        ? (hifzWinAutoOn ? 'TOTAL HIFZ WINDOW: AUTO' : 'TOTAL HIFZ WINDOW: MANUAL')
        : (hifzWinAutoOn ? 'RENTANG TOTAL HAFALAN: OTOMATIS' : 'RENTANG TOTAL HAFALAN: MANUAL'),
      hifzWindowMins: hifzWinAutoOn ? effHifzWinMins : state.hifzWindowMins,
      readingDurationMins: effReadMins
    },
    prayer: {
      source: pSrc,
      prayerTimes: { ...activePT },
      manualPrayerTimes: { ...(state.manualPrayerTimes || DEFAULT_MANUAL_PRAYER_TIMES) },
      gpsLocation: { ...loc },
      gpsMethod: state.gpsMethod || 'kemenag',
      gpsStatusText,
      subuhOffsetMins: curOff,
      timingHint: prayerTimingHint,
      ibadahPresets: normalizeIbadahPresets(state.ibadahPresets),
      ibadahSubtitles: {
        tahajjud: isEn
          ? `Before Fajr −45 mins (${formatDisplayTime(minutesToHHMM(Math.max(0, subuhMins - 45)), tf)}) · 30 mins`
          : `Sebelum Subuh −45 menit (${formatDisplayTime(minutesToHHMM(Math.max(0, subuhMins - 45)), tf)}) · 30 menit`,
        dzikir_pagi: isEn
          ? `After Fajr +25 mins (${formatDisplayTime(minutesToHHMM(Math.min(1425, subuhMins + 25)), tf)}) · 15 mins`
          : `Setelah Subuh +25 menit (${formatDisplayTime(minutesToHHMM(Math.min(1425, subuhMins + 25)), tf)}) · 15 menit`,
        dhuha: isEn
          ? `Morning ${formatDisplayTime('08:30', tf)} · 15 mins`
          : `Pagi ${formatDisplayTime('08:30', tf)} · 15 menit`,
        rawatib: isEn ? 'Daily counter (0–8)' : 'Hitung harian (0–8)',
        dzikir_petang: isEn
          ? `After Asr +15 mins (${formatDisplayTime(minutesToHHMM(Math.min(1425, asharMins + 15)), tf)}) · 15 mins`
          : `Setelah Ashar +15 menit (${formatDisplayTime(minutesToHHMM(Math.min(1425, asharMins + 15)), tf)}) · 15 menit`,
        puasa_senin_kamis: isEn
          ? `Mon & Thu only · ${formatDisplayTime(activePT.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh, tf)}–${formatDisplayTime(activePT.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib, tf)}`
          : `Khusus Senin & Kamis · ${formatDisplayTime(activePT.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh, tf)}–${formatDisplayTime(activePT.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib, tf)}`
      }
    },
    headings: {
      data: isEn ? 'DATA & BACKUP' : 'DATA & CADANGAN',
      display: isEn ? 'DISPLAY & DEVICE' : 'TAMPILAN & PERANGKAT',
      alerts: ui.hasAndroidBridge
        ? (isEn ? 'LOCK SCREEN, NOTIFICATIONS & ALARM' : 'LAYAR KUNCI, NOTIFIKASI & ALARM')
        : 'ALARM',
      advanced: isEn ? 'ADVANCED' : 'LANJUTAN'
    }
  };
}

export function selectQuranTargetHighlight(state, rawUi, now) {
  const result = computeQuranTargetHighlightCore(state, rawUi, now);
  if (!result || typeof result !== 'object') return result;
  const homePlan = computeHomeViewData(state, rawUi, now);
  const meta = homePlan && homePlan.uiPatch && homePlan.uiPatch.lastRenderedSpanMeta
    ? homePlan.uiPatch.lastRenderedSpanMeta
    : null;
  if (meta) {
    result.homeSpanMeta = {
      activeSpan: meta.activeSpan || null,
      spanIndex: Number.isInteger(meta.spanIndex) ? meta.spanIndex : 0,
      partKey: meta.partKey || '',
      renderedBlockId: meta.renderedBlockId || '',
      renderedStatus: meta.renderedStatus || '',
      isFresh: true
    };
  }
  return result;
}

function computeQuranTargetHighlightCore(state, rawUi, now) {
  const ui = normalizeUiCtx(rawUi);
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const pgShort = isEn ? 'Pg.' : 'Hal.';
  const schedule = buildDailySchedule(state, now);
  const selection = getCurrentOrNextBlock(state, now, schedule);
  const block = selection.block;
  const activeHifz = selection.tomorrowSchedule
    ? selection.tomorrowSchedule.hifz
    : (selection.previewSchedule ? selection.previewSchedule.hifz : schedule.hifz);
  const isSleepLock = block && block.id === 'sleep_block';
  const isActiveNow = selection.status === 'ACTIVE' && !isSleepLock;

  const buildTargetSpans = (lineRanges, ayahCumRanges, ranges) => {
    const mergedLineSpans = [];
    for (let i = 0; i < lineRanges.length; i += 1) {
      const r = lineRanges[i];
      if (!r) continue;
      const pg = Math.max(1, Math.min(604, Math.round(Number(r.page) || 1)));
      const sLn = Math.max(1, Math.min(15, Math.round(Number(r.startLine) || 1)));
      const eLn = Math.max(sLn, Math.min(15, Math.round(Number(r.endLine) || 15)));
      const prev = mergedLineSpans[mergedLineSpans.length - 1];
      const prevTotal = prev ? getStaticPageLineBounds(prev.endPage).totalLines : 15;
      const curBounds = getStaticPageLineBounds(pg);
      if (prev && ((pg === prev.endPage && sLn <= prev.endLine + 1) || (pg === prev.endPage + 1 && prev.endLine >= prevTotal && sLn <= curBounds.firstAyahLine))) {
        if (pg === prev.endPage) prev.endLine = Math.max(prev.endLine, eLn);
        else { prev.endPage = pg; prev.endLine = eLn; }
      } else {
        mergedLineSpans.push({ startPage: pg, startLine: sLn, endPage: pg, endLine: eLn });
      }
    }

    const spans = [];
    mergedLineSpans.forEach((sp) => {
      const sRef = getStaticLineBoundaryAyah(sp.startPage, sp.startLine, true) || getPageEdgeAyah(sp.startPage, 'start');
      const sName = getSurahByNumber(sRef.s).name;
      const startCum = getCumulativeAyahIndex(sRef.s, sRef.a);
      const startPgBounds = getStaticPageLineBounds(sp.startPage);
      const endPgTotal = getStaticPageLineBounds(sp.endPage).totalLines;
      let pagePart;
      if (sp.startPage === sp.endPage) {
        const lineWord = isEn ? (sp.startLine === sp.endLine ? 'Line' : 'Lines') : 'Baris';
        pagePart = (sp.startLine <= startPgBounds.firstAyahLine && sp.endLine >= endPgTotal)
          ? `${pgShort} ${sp.startPage}`
          : `${pgShort} ${sp.startPage} (${lineWord} ${sp.startLine}–${sp.endLine})`;
      } else {
        const lnAbr = isEn ? 'L.' : 'B.';
        const p1Tail = sp.startLine > startPgBounds.firstAyahLine ? ` ${lnAbr}${sp.startLine}` : '';
        const p2Tail = sp.endLine < endPgTotal ? ` ${lnAbr}${sp.endLine}` : '';
        pagePart = `${pgShort} ${sp.startPage}${p1Tail}–${sp.endPage}${p2Tail}`;
      }
      spans.push({ page: sp.startPage, ref: { surah: sRef.s, ayah: sRef.a }, startCum, label: `${pagePart} · ${sName} ${sRef.s}:${sRef.a}` });
    });

    ayahCumRanges.forEach((r) => {
      const sRef = getSurahAyahFromCumIndex(r.startCum);
      const eRef = getSurahAyahFromCumIndex(r.endCum);
      const sPage = estimatePageForSurahAyah(sRef.s, sRef.a);
      const ePage = estimatePageForSurahAyah(eRef.s, eRef.a);
      const sName = getSurahByNumber(sRef.s).name;
      const eName = getSurahByNumber(eRef.s).name;
      const ayText = sRef.s === eRef.s
        ? (sRef.a === eRef.a ? `${sName} ${sRef.s}:${sRef.a}` : `${sName} ${sRef.s}:${sRef.a}–${eRef.a}`)
        : `${sName} ${sRef.s}:${sRef.a} → ${eName} ${eRef.s}:${eRef.a}`;
      const pgText = sPage === ePage ? `${pgShort} ${sPage}` : `${pgShort} ${sPage}–${ePage}`;
      spans.push({ page: sPage, ref: { surah: sRef.s, ayah: sRef.a }, startCum: r.startCum, label: `${pgText} · ${ayText}` });
    });

    if (spans.length === 0 && Array.isArray(ranges) && ranges.length > 0) {
      ranges.forEach((r) => {
        const sRef = getSurahAyahFromCumIndex(r.startCum);
        const sPage = estimatePageForSurahAyah(sRef.s, sRef.a);
        const sName = getSurahByNumber(sRef.s).name;
        spans.push({ page: sPage, ref: { surah: sRef.s, ayah: sRef.a }, startCum: r.startCum, label: `${pgShort} ${sPage} · ${sName} ${sRef.s}:${sRef.a}` });
      });
    }

    spans.sort((a, b) => a.page - b.page || a.startCum - b.startCum);
    return spans.map((sp, idx) => ({ ...sp, label: spans.length > 1 ? `${idx + 1}. ${sp.label}` : sp.label }));
  };

  const buildTarget = (obj, badge, sourceKey = '') => {
    if (!obj) return null;
    const ranges = Array.isArray(obj.cumRanges) ? obj.cumRanges : [];
    const rawLineRanges = Array.isArray(obj.lineRanges) ? obj.lineRanges : [];
    const lineRanges = rawLineRanges.slice().sort((a, b) => a.page - b.page || a.startLine - b.startLine || a.endLine - b.endLine);
    const ayahCumRanges = Array.isArray(obj.ayahCumRanges) ? obj.ayahCumRanges : [];
    if (!ranges.length && !lineRanges.length && !ayahCumRanges.length) return null;

    let lineCandidate = null;
    if (lineRanges.length) {
      const lp = Math.max(1, Math.min(604, Number(lineRanges[0].page) || 1));
      const lRef = getStaticLineBoundaryAyah(lp, lineRanges[0].startLine || 1, true) || getPageEdgeAyah(lp, 'start');
      lineCandidate = { page: lp, cum: getCumulativeAyahIndex(lRef.s, lRef.a), ref: lRef };
    }
    let ayahCandidate = null;
    if (ayahCumRanges.length) {
      const aRef = getSurahAyahFromCumIndex(ayahCumRanges[0].startCum);
      const ap = estimatePageForSurahAyah(aRef.s, aRef.a);
      ayahCandidate = { page: ap, cum: ayahCumRanges[0].startCum, ref: aRef };
    }
    let picked = lineCandidate || ayahCandidate;
    if (lineCandidate && ayahCandidate && (ayahCandidate.page < lineCandidate.page || (ayahCandidate.page === lineCandidate.page && ayahCandidate.cum < lineCandidate.cum))) {
      picked = ayahCandidate;
    }
    let targetPage = picked ? picked.page : 1;
    let firstRef = picked ? picked.ref : null;
    if (!picked && ranges.length) {
      firstRef = getSurahAyahFromCumIndex(ranges[0].startCum);
      targetPage = estimatePageForSurahAyah(firstRef.s, firstRef.a);
    }
    if (!firstRef) firstRef = getPageEdgeAyah(targetPage, 'start');
    return { ranges, lineRanges, ayahCumRanges, spans: buildTargetSpans(lineRanges, ayahCumRanges, ranges), otherSpans: [], targetPage, firstRef, badge, sourceKey };
  };

  const attachOtherTodayTargets = (result, hifzCtx) => {
    if (!result) return result;
    if (!state || !state.hifzEnabled || !hifzCtx || hifzCtx.isReadingOnly) {
      result.otherSpans = [];
      result.blockId = block ? block.id : '';
      result.status = selection.status;
      return result;
    }
    const activeKey = result.sourceKey || '';
    const hasMaghrib = Boolean(hifzCtx.maghribPart);
    const candidates = [];
    if (hifzCtx.steps && hifzCtx.steps[0]) {
      candidates.push({ key: 'manzil', badge: hasMaghrib ? (isEn ? 'Fajr Manzil' : 'Manzil Subuh') : 'Manzil', obj: hifzCtx.steps[0] });
    }
    if (hifzCtx.maghribPart) {
      candidates.push({ key: 'manzil_maghrib', badge: isEn ? 'Maghrib Manzil' : 'Manzil Maghrib', obj: hifzCtx.maghribPart });
    }
    if (hifzCtx.steps && hifzCtx.steps[1]) {
      candidates.push({ key: 'sabqi', badge: 'Sabqi', obj: hifzCtx.steps[1] });
    }
    if (hifzCtx.steps && hifzCtx.steps.length >= 3 && hifzCtx.steps[2] && !hifzCtx.steps[2].isSundayAudit) {
      candidates.push({ key: 'sabaq', badge: 'Sabaq', obj: hifzCtx.steps[2] });
    }
    const otherSpans = [];
    candidates.forEach((cand) => {
      if (cand.key === activeKey) return;
      if (activeKey === 'manzil_all' && (cand.key === 'manzil' || cand.key === 'manzil_maghrib')) return;
      if (activeKey === 'audit_sabqi' && cand.key === 'sabqi') return;
      const built = buildTarget(cand.obj, cand.badge, cand.key);
      if (!built || !Array.isArray(built.spans) || !built.spans.length) return;
      built.spans.forEach((sp) => {
        otherSpans.push({ page: sp.page, ref: sp.ref, startCum: sp.startCum, label: sp.label, badge: cand.badge, sourceKey: cand.key });
      });
    });
    result.otherSpans = otherSpans;
    result.blockId = block ? block.id : '';
    result.status = selection.status;
    return result;
  };

  const readBadge = isEn ? 'Reading Target' : 'Target Bacaan';
  const magManzilBadge = isEn ? 'Maghrib Manzil' : 'Manzil Maghrib';
  const auditSabqiBadge = isEn ? 'Sabqi Audit' : 'Audit Sabqi';

  if (!state || !state.hifzEnabled) {
    const sabaqNorm = deriveActiveFrontier(state);
    const sabaqHl = getSabaqHighlight(sabaqNorm);
    const sabaqCum = getSabaqCumRanges(sabaqNorm);
    const resRead = buildTarget({ cumRanges: sabaqCum, lineRanges: sabaqHl.lineRanges, ayahCumRanges: sabaqHl.ayahCumRanges }, readBadge, 'reading');
    if (resRead) {
      resRead.blockId = block ? block.id : '';
      resRead.status = selection.status;
      return resRead;
    }
    const approxPg = Math.max(1, Math.min(604, Number(describeCurrentSabaqUnit(sabaqNorm, lang).approxPage) || 1));
    return { ranges: [], lineRanges: [], ayahCumRanges: [], spans: [], otherSpans: [], targetPage: approxPg, firstRef: getPageEdgeAyah(approxPg, 'start'), badge: readBadge, sourceKey: 'reading', blockId: block ? block.id : '', status: selection.status };
  }

  if (block && (block.isPrimaryHifz || (isSleepLock && activeHifz))) {
    const idx = isActiveNow ? Math.min(state.primarySubStep, activeHifz.totalSteps - 1) : (ui.previewSubStep % activeHifz.totalSteps);
    const stepObj = activeHifz.steps[idx];
    const isAuditStep = Boolean(idx === 2 && stepObj && stepObj.isSundayAudit);
    const names = ['Manzil', 'Sabqi', isAuditStep ? auditSabqiBadge : 'Sabaq'];
    const keys = ['manzil', 'sabqi', isAuditStep ? 'audit_sabqi' : 'sabaq'];
    const fallbackName = isEn ? 'Hifz' : 'Hafalan';
    const res = buildTarget(stepObj, names[idx] || fallbackName, keys[idx] || 'manzil');
    if (res) return attachOtherTodayTargets(res, activeHifz);
    const sabaqNorm = deriveActiveFrontier(state);
    const fbPage = idx === 2 ? describeCurrentSabaqUnit(sabaqNorm, lang).approxPage : sabaqNorm.currentPage;
    const clampedFb = Math.max(1, Math.min(604, Number(fbPage) || 1));
    return attachOtherTodayTargets({
      ranges: [], lineRanges: [], ayahCumRanges: [], spans: [], otherSpans: [],
      targetPage: clampedFb, firstRef: getPageEdgeAyah(clampedFb, 'start'),
      badge: (idx === 2 && !isAuditStep && (sabaqNorm.sabaqCompleted || sabaqNorm.targetCompleted))
        ? `${names[idx]} (${isEn ? 'completed' : 'selesai'})`
        : `${names[idx] || fallbackName} (${isEn ? 'empty' : 'kosong'})`,
      sourceKey: keys[idx] || 'manzil'
    }, activeHifz);
  }

  if (block && (block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil') && activeHifz.maghribPart) {
    const res = buildTarget(activeHifz.maghribPart, magManzilBadge, 'manzil_maghrib');
    if (res) return attachOtherTodayTargets(res, activeHifz);
  }

  const buildCombinedManzilTarget = (hifzCtx) => {
    if (!hifzCtx || !hifzCtx.steps || !hifzCtx.steps[0]) return null;
    const dawnObj = hifzCtx.steps[0];
    const magObj = hifzCtx.maghribPart || null;
    if (!magObj) return buildTarget(dawnObj, 'Manzil', 'manzil');
    const combinedObj = {
      cumRanges: mergeCumRanges([...(dawnObj.cumRanges || []), ...(magObj.cumRanges || [])]),
      lineRanges: [...(dawnObj.lineRanges || []), ...(magObj.lineRanges || [])],
      ayahCumRanges: mergeCumRanges([...(dawnObj.ayahCumRanges || []), ...(magObj.ayahCumRanges || [])])
    };
    const res = buildTarget(combinedObj, 'Manzil', 'manzil_all');
    if (!res) return null;
    const explicitSpans = [...(dawnObj.spans || []), ...(magObj.spans || [])].map((sp, idx, arr) => ({
      page: sp.startPage || 1,
      ref: sp.startRef || getPageEdgeAyah(sp.startPage || 1, 'start'),
      startCum: sp.startRef ? getCumulativeAyahIndex(sp.startRef.surah, sp.startRef.ayah) : 0,
      label: `${arr.length > 1 ? `${idx + 1}. ` : ''}${sp.startText} → ${sp.finishText}`
    }));
    if (explicitSpans.length) res.spans = explicitSpans;
    return res;
  };

  if (block && block.includeHifzTarget) {
    const isTomPreview = Boolean(selection.tomorrowSchedule || selection.previewSchedule);
    const customView = getCustomHifzBlockView(state, activeHifz, block, isTomPreview);
    if (customView && customView.parts.length > 0) {
      const safeIdx = Math.max(0, Math.min(customView.parts.length - 1, ui.customHifzPartIndex));
      const activePart = customView.parts[safeIdx];
      if (activePart && activePart.kind === 'manzil') {
        const resMan = buildCombinedManzilTarget(activeHifz);
        if (resMan) return attachOtherTodayTargets(resMan, activeHifz);
      } else if (activePart && activePart.kind === 'sabqi') {
        const resSab = buildTarget(activeHifz.steps[1], 'Sabqi', 'sabqi');
        if (resSab) return attachOtherTodayTargets(resSab, activeHifz);
      }
    }
    if (!state.sabaqFrozen && activeHifz.steps.length >= 3) {
      const isAudit = Boolean(activeHifz.steps[2].isSundayAudit);
      const resSabaq = buildTarget(activeHifz.steps[2], isAudit ? auditSabqiBadge : 'Sabaq', isAudit ? 'audit_sabqi' : 'sabaq');
      if (resSabaq) return attachOtherTodayTargets(resSabaq, activeHifz);
    }
    const resSabqi = buildTarget(activeHifz.steps[1], 'Sabqi', 'sabqi');
    if (resSabqi) return attachOtherTodayTargets(resSabqi, activeHifz);
    const resManzil = buildTarget(activeHifz.steps[0], 'Manzil', 'manzil');
    if (resManzil) return attachOtherTodayTargets(resManzil, activeHifz);
  }

  if (block && block.id === 'presleep_gate' && isActiveNow) {
    const curGateSabaq = deriveActiveFrontier(state);
    const curGateDesc = describeCurrentSabaqUnit(curGateSabaq, lang);
    const sunAuditGate = now.getDay() === 0 && !curGateSabaq.sundayNewSabaq;
    const mGateStatus = getDailyManzilStatus(state, now);
    const sGateStatus = getDailySabqiStatus(state);
    const sabaqStoppedAtGate = Boolean(mGateStatus.manzilNotPassed || sGateStatus.sabqiNotPassed || state.sabaqFrozen);
    if (!sabaqStoppedAtGate && !curGateDesc.isCompleted && schedule.hifz.steps.length >= 3) {
      const resGate = buildTarget(schedule.hifz.steps[2], sunAuditGate ? auditSabqiBadge : 'Sabaq', sunAuditGate ? 'audit_sabqi' : 'sabaq');
      if (resGate) return attachOtherTodayTargets(resGate, schedule.hifz);
    }
  }

  const sabaqNormDay = deriveActiveFrontier(state);
  const sunAuditDay = now.getDay() === 0 && !sabaqNormDay.sundayNewSabaq;
  if (!state.sabaqFrozen && !sunAuditDay && schedule.hifz.steps.length >= 3) {
    const resSabaqDefault = buildTarget(schedule.hifz.steps[2], 'Sabaq', 'sabaq');
    if (resSabaqDefault) return attachOtherTodayTargets(resSabaqDefault, schedule.hifz);
  }

  const completed = new Set(state.completedBlocksToday || []);
  if (!completed.has('primary_hifz')) {
    const idx = Math.min(state.primarySubStep, schedule.hifz.totalSteps - 1);
    const isAuditStep = Boolean(idx === 2 && schedule.hifz.steps[idx] && schedule.hifz.steps[idx].isSundayAudit);
    const names = ['Manzil', 'Sabqi', isAuditStep ? auditSabqiBadge : 'Sabaq'];
    const keys = ['manzil', 'sabqi', isAuditStep ? 'audit_sabqi' : 'sabaq'];
    const res = buildTarget(schedule.hifz.steps[idx], names[idx] || (isEn ? 'Hifz' : 'Hafalan'), keys[idx] || 'manzil');
    if (res) return attachOtherTodayTargets(res, schedule.hifz);
  }
  if (schedule.hifz.maghribPart && !completed.has('lv_maghrib_manzil') && !completed.has('hv_maghrib_manzil')) {
    const resMag = buildTarget(schedule.hifz.maghribPart, magManzilBadge, 'manzil_maghrib');
    if (resMag) return attachOtherTodayTargets(resMag, schedule.hifz);
  }
  const resSabqi = buildTarget(schedule.hifz.steps[1], 'Sabqi', 'sabqi');
  if (resSabqi) return attachOtherTodayTargets(resSabqi, schedule.hifz);
  const resManzil = buildTarget(schedule.hifz.steps[0], 'Manzil', 'manzil');
  if (resManzil) return attachOtherTodayTargets(resManzil, schedule.hifz);

  const fallbackPg = Math.max(1, Math.min(604, Number(sabaqNormDay.currentPage) || 1));
  return attachOtherTodayTargets({
    ranges: [], lineRanges: [], ayahCumRanges: [], spans: [], otherSpans: [],
    targetPage: fallbackPg, firstRef: getPageEdgeAyah(fallbackPg, 'start'),
    badge: isEn ? 'Hifz' : 'Hafalan', sourceKey: 'sabaq'
  }, schedule.hifz);
}
