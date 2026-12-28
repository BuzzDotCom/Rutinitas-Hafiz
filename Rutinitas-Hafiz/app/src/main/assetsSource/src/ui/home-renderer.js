import { getLocalDateString, toMinutes, formatHMS, formatDisplayTime } from '../lib/time.js';
import { SHOW_SPAN_NAV_BEFORE_START } from '../state/constants.js';
import { store, uiState, uiStore } from '../state/store.js';
import { t, applyStaticDomTranslations, normalizeLang, getPrayerLabel } from '../i18n/index.js';
import { getActivePrayerWindowKey } from '../domain/ibadah.js';
import { deriveActiveFrontier, describeCurrentSabaqUnit } from '../domain/sabaq-engine.js';
import { formatReadingTargetForDisplay, getCustomHifzBlockView } from '../domain/manzil-engine.js';
import { getDayBounds, getWakeAnchorMins, getDailyManzilStatus, getDailySabqiStatus, buildDailySchedule, getPrimaryHifzMilestoneInfo, getPrimaryHifzWindowStatus, getBlockDurationSecs, getBlockTimerKey, getCurrentOrNextBlock } from '../domain/schedule-engine.js';
import { dom, quranReaderDom } from './dom-refs.js';
import { syncCustomSelectTriggers } from './custom-select.js';
import { getAndroidBridge } from '../platform/android-native.js';

let lastRenderedDomBlockId = null;

export let lastRenderContext = null;

export let lastRenderedMinuteKey = '';

let lastAndroidLockFingerprint = '';

let homeRenderDirtyWhileOverlay = false;

export function isHomeCovered() {
  const settingsCovered = Boolean(dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden'));
  const quranCovered = Boolean(quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden'));
  return settingsCovered || quranCovered;
}

export function flushHomeRenderIfDirty(now = new Date()) {
  if (!homeRenderDirtyWhileOverlay) return;
  homeRenderDirtyWhileOverlay = false;
  renderHome(now);
}

const setStepBarFillScale = (pct) => {
  if (!dom.stepBarFill) return;
  const clamped = Math.max(0, Math.min(1, Number(pct) || 0));
  const nextTransform = `scaleX(${clamped.toFixed(4)})`;
  if (dom.stepBarFill.style.transform !== nextTransform) {
    dom.stepBarFill.style.transform = nextTransform;
  }
};

const setDomTextIfChanged = (el, txt) => {
  if (el && el.textContent !== txt) el.textContent = txt;
};

const setDomClassIfChanged = (el, cls, on) => {
  if (!el || !el.classList) return;
  const want = Boolean(on);
  if (el.classList.contains(cls) !== want) el.classList.toggle(cls, want);
};

const setDomDisabledIfChanged = (el, val) => {
  if (!el) return;
  const want = Boolean(val);
  if (el.disabled !== want) el.disabled = want;
};

const setDomAttrIfChanged = (el, name, val) => {
  if (!el || typeof el.getAttribute !== 'function' || typeof el.setAttribute !== 'function') return;
  const nextVal = String(val);
  if (el.getAttribute(name) !== nextVal) el.setAttribute(name, nextVal);
};

/**
 * Pure selector deriving the active span/step/prescription view data from (state, ui, now).
 * Performs zero store or uiState mutations.
 */
function computeHomeViewData(state, ui, now) {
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

export function reconcileUiState(state = store.getState(), now = new Date()) {
  const plan = computeHomeViewData(state, uiState, now);
  uiStore.patch(plan.uiPatch);
  return plan;
}

/**
 * Pure DOM + bridge projection of (state, uiState, now).
 * Performs zero store dispatches, alarm evaluations, or uiState mutations.
 */
//! [PERF-SINGLE-HOME-PLAN] Reuse precomputed plan from reconcileUiState so computeHomeViewData runs once per render.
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

// [PURE-LOCKSCREEN-PAYLOAD] Shared note & lock-screen builders avoid scraping rendered DOM nodes.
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

export function render(state = store.getState(), now = new Date(), precomputedPlan = null) {
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  if (applyStaticDomTranslations(lang)) {
    syncCustomSelectTriggers(document);
  }

  const plan = precomputedPlan || computeHomeViewData(state, uiState, now);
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

  setDomTextIfChanged(dom.topLiveClock, formatDisplayTime(now, tf, true));
  const pt = schedule.prayerTimes;
  const prayerOrder = [
    { name: getPrayerLabel('subuh', lang, true),   time: pt.subuh,   mins: toMinutes(pt.subuh) },
    { name: getPrayerLabel('dzuhur', lang, true),  time: pt.dzuhur,  mins: toMinutes(pt.dzuhur) },
    { name: getPrayerLabel('ashar', lang, true),   time: pt.ashar,   mins: toMinutes(pt.ashar) },
    { name: getPrayerLabel('maghrib', lang, true), time: pt.maghrib, mins: toMinutes(pt.maghrib) },
    { name: getPrayerLabel('isya', lang, true),    time: pt.isya,    mins: toMinutes(pt.isya) }
  ];
  const curMins = (now.getHours() * 60) + now.getMinutes();
  let prevPrayer = prayerOrder[prayerOrder.length - 1];
  let nextPrayer = prayerOrder[0];
  for (let i = 0; i < prayerOrder.length; i++) {
    if (curMins < prayerOrder[i].mins) {
      nextPrayer = prayerOrder[i];
      prevPrayer = i === 0 ? prayerOrder[prayerOrder.length - 1] : prayerOrder[i - 1];
      break;
    }
  }
  setDomTextIfChanged(dom.topPrevPrayer, `${prevPrayer.name} ${formatDisplayTime(prevPrayer.time, tf)}`);
  setDomTextIfChanged(dom.topNextPrayer, `${nextPrayer.name} ${formatDisplayTime(nextPrayer.time, tf)}`);
  if (dom.openIbadahStatsBtn) {
    const hasPrayer5 = Boolean(state && state.ibadahPresets && state.ibadahPresets.prayer_5);
    const activePrayerKey = hasPrayer5 ? getActivePrayerWindowKey(pt, now) : null;
    const todayLog = (state && state.ibadahLogs && state.ibadahLogs[getLocalDateString(now)]) || null;
    const isActivePrayerLogged = Boolean(activePrayerKey && todayLog && todayLog.p && todayLog.p[activePrayerKey]);
    setDomDisabledIfChanged(dom.openIbadahStatsBtn, false);
    setDomClassIfChanged(dom.openIbadahStatsBtn, 'is-tracking', hasPrayer5);
    setDomClassIfChanged(dom.openIbadahStatsBtn, 'is-logged-now', isActivePrayerLogged);
  }

  const isStartGatedBlock = Boolean(block.isPrimaryHifz || block.startGated);

  const timeSpanText = `${formatDisplayTime(block.start, tf)} → ${formatDisplayTime(block.end, tf)}`;
  if (isSleepLock) {
    setDomClassIfChanged(dom.stateBadge, 'is-next', true);
    setDomClassIfChanged(dom.stateDot, 'hidden', true);
    setDomTextIfChanged(dom.stateLabel, `${isEn ? 'LOCKED' : 'TERKUNCI'} · ${timeSpanText}`);
  } else if (isActive) {
    setDomClassIfChanged(dom.stateBadge, 'is-next', false);
    setDomClassIfChanged(dom.stateDot, 'hidden', false);
    setDomTextIfChanged(
      dom.stateLabel,
      block.shiftMins > 0
        ? `${isEn ? 'SHIFTED' : 'BERGESER'} · ${timeSpanText}`
        : `${isEn ? 'ACTIVE' : 'AKTIF'} · ${timeSpanText}`
    );
  } else if (isTomorrow) {
    setDomClassIfChanged(dom.stateBadge, 'is-next', true);
    setDomClassIfChanged(dom.stateDot, 'hidden', true);
    setDomTextIfChanged(dom.stateLabel, `${isEn ? 'TOMORROW' : 'BESOK'} · ${timeSpanText}`);
  } else {
    setDomClassIfChanged(dom.stateBadge, 'is-next', true);
    setDomClassIfChanged(dom.stateDot, 'hidden', true);
    setDomTextIfChanged(dom.stateLabel, `${isEn ? 'NEXT' : 'BERIKUTNYA'} · ${timeSpanText}`);
  }

  const gateState = isHifzActive ? state.gateResultToday : null;
  const isSabaqFrozenNow = isHifzActive && Boolean(state.sabaqFrozen);
  const isContentUri = typeof window !== 'undefined' && window.location && window.location.protocol === 'content:';

  if (gateState === 'failed') {
    dom.freezeBanner.classList.remove('hidden', 'is-sabaq-only');
    dom.freezeReasonText.textContent = isEn ? 'REPEAT SABAQ TOMORROW' : 'SABAQ DIULANG BESOK';
    dom.freezeDayText.textContent = isEn ? 'REPEAT TOMORROW' : 'ULANGI BESOK';
  } else if (isSabaqFrozenNow) {
    dom.freezeBanner.classList.remove('hidden');
    dom.freezeBanner.classList.add('is-sabaq-only');
    const hasBannerManzil = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[0] && schedule.hifz.steps[0].hasManzilTarget);
    const hasBannerSabqi = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[1] && schedule.hifz.steps[1].hasSabqiTarget);
    const effBannerManzilFail = Boolean(state.manzilFailedToday) && hasBannerManzil;
    const effBannerSabqiFail = Boolean(state.sabqiFailedToday) && hasBannerSabqi;
    if (effBannerManzilFail && effBannerSabqiFail) {
      dom.freezeReasonText.textContent = isEn ? 'REPEAT MANZIL & SABQI TOMORROW' : 'MANZIL & SABQI DIULANG BESOK';
      dom.freezeDayText.textContent = isEn ? 'SABAQ PAUSED' : 'SABAQ DIHENTIKAN';
    } else if (effBannerManzilFail) {
      dom.freezeReasonText.textContent = isEn ? 'REPEAT MANZIL TOMORROW' : 'MANZIL DIULANG BESOK';
      dom.freezeDayText.textContent = isEn ? 'SABAQ PAUSED' : 'SABAQ DIHENTIKAN';
    } else if (effBannerSabqiFail) {
      dom.freezeReasonText.textContent = isEn ? 'REPEAT SABQI TOMORROW' : 'SABQI DIULANG BESOK';
      dom.freezeDayText.textContent = isEn ? 'SABAQ PAUSED' : 'SABAQ DIHENTIKAN';
    } else {
      dom.freezeReasonText.textContent = isEn ? 'SABAQ PAUSED' : 'SABAQ DIHENTIKAN';
      dom.freezeDayText.textContent = isEn ? 'CHANGE IN SETTINGS' : 'UBAH DI PENGATURAN';
    }
  } else if (gateState === 'failed_prev') {
    dom.freezeBanner.classList.remove('hidden', 'is-sabaq-only');
    dom.freezeReasonText.textContent = isEn ? "YESTERDAY'S SABAQ NOT FLUENT" : 'SABAQ KEMARIN BELUM LANCAR';
    dom.freezeDayText.textContent = isEn ? 'REPEAT SABAQ' : 'ULANGI SABAQ';
  } else if (gateState === 'unlogged_prev') {
    dom.freezeBanner.classList.remove('hidden', 'is-sabaq-only');
    dom.freezeReasonText.textContent = isEn ? 'YESTERDAY UNLOGGED · DAY HELD' : 'KEMARIN BELUM DICATAT · TAHAN HARI';
    dom.freezeDayText.textContent = isEn ? 'LOG EVALUATION!' : 'ISI EVALUASI!';
  } else if (uiState.storageWarning) {
    dom.freezeBanner.classList.remove('hidden', 'is-sabaq-only');
    dom.freezeReasonText.textContent = isEn ? 'STORAGE FULL · BACKUP SCHEDULE' : 'PENYIMPANAN PENUH · BACKUP JADWAL';
    dom.freezeDayText.textContent = isEn ? 'BACKUP' : 'CADANGKAN';
  } else if (isContentUri) {
    dom.freezeBanner.classList.remove('hidden');
    dom.freezeBanner.classList.add('is-sabaq-only');
    dom.freezeReasonText.textContent = isEn ? 'LIMITED VIEWER · OPEN IN BROWSER' : 'PENAMPIL TERBATAS · BUKA DI BROWSER';
    dom.freezeDayText.textContent = isEn ? 'DOWNLOAD BACKUP' : 'UNDUH CADANGAN';
  } else {
    dom.freezeBanner.classList.add('hidden');
  }

  if (dom.scheduleWarnBanner && dom.scheduleWarnText && dom.scheduleWarnActionText) {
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
    if (schedWarnParts.length > 0) {
      dom.scheduleWarnBanner.classList.remove('hidden');
      dom.scheduleWarnText.textContent = schedWarnParts.join(' · ');
      dom.scheduleWarnActionText.textContent = isEn ? 'CHECK SCHEDULE' : 'CEK JADWAL';
    } else {
      dom.scheduleWarnBanner.classList.add('hidden');
    }
  }

  setDomTextIfChanged(dom.blockTitle, block.title);

  if (showStepperPreview) {
    const { isPreviewingNext, shownStepIdx, stepData } = plan;
    dom.hifzStepperContainer.classList.remove('hidden');
    dom.standardDetailContainer.classList.add('hidden');
    dom.blockProtocol.classList.add('hidden');
    if (dom.hifzPrescriptionText) dom.hifzPrescriptionText.textContent = '';

    dom.subStepLabel.textContent = isPreviewingNext
      ? `${stepData.label} · ${isEn ? 'PREVIEW' : 'PRATINJAU'} ${shownStepIdx + 1}/${activeHifz.totalSteps}`
      : stepData.label;

    dom.substepCard.classList.toggle('is-preview-tap', isPreviewingNext && activeHifz.totalSteps > 1);

    const hasStepBounds = Boolean(curSpan && curSpan.startText && curSpan.finishText);
    if (hasStepBounds) {
      dom.subStepStartVal.textContent = curSpan.startText;
      if (dom.subStepStartSub) dom.subStepStartSub.textContent = curSpan.startSub || '';
      dom.subStepFinishVal.textContent = curSpan.finishText;
      if (dom.subStepFinishSub) dom.subStepFinishSub.textContent = curSpan.finishSub || '';
      dom.subStepStartFinish.classList.remove('hidden');
    } else {
      dom.subStepStartFinish.classList.add('hidden');
    }
    if (dom.subStepNote) {
      const { shouldShowNote, noteText } = computeStepNoteText(stepData, hasStepBounds, isEn);
      dom.subStepNote.textContent = noteText;
      dom.subStepNote.classList.toggle('hidden', !shouldShowNote || !noteText);
    }
  } else {
    dom.hifzStepperContainer.classList.add('hidden');
    if (dom.subStepStartFinish) dom.subStepStartFinish.classList.add('hidden');
    if (dom.subStepNote) dom.subStepNote.classList.add('hidden');
    dom.standardDetailContainer.classList.remove('hidden');
    const isStdPreview = !isActive || isTomorrow || isSleepLock;
    dom.hifzPrescriptionBox.classList.toggle('is-preview-box', isStdPreview);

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
      dom.hifzPrescriptionBox.classList.remove('hidden');
      dom.blockProtocol.classList.toggle('is-preview-box', false);

      if (gateMode === 'stopped') {
        dom.rxStartFinish.classList.add('hidden');
        dom.hifzPrescriptionText.classList.remove('hidden');
        dom.prescriptionKicker.textContent = isEn ? 'NEW MEMORIZATION PAUSED' : 'HAFALAN BARU DIHENTIKAN';
        dom.blockProtocol.textContent = '';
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
          dom.hifzPrescriptionText.textContent = coreMsg
            ? `${coreMsg} ${manualFrozen ? tailMsg : ''}`.trim()
            : tailMsg;
        } else if (effManzilNotPassed && !effSabqiNotPassed) {
          const coreMsg = (sGateStatus.sabqiDone && validSabqiCount > 0)
            ? (isEn ? 'Manzil repeats tomorrow, while Sabqi advances.' : 'Manzil diulang besok, sedangkan Sabqi maju.')
            : (isEn ? 'Manzil repeats tomorrow.' : 'Manzil diulang besok.');
          dom.hifzPrescriptionText.textContent = `${coreMsg}${manualSuffix}`;
        } else if (!effManzilNotPassed && effSabqiNotPassed) {
          const coreMsg = hasAnyManzilToday
            ? (isEn ? 'Manzil advances, while Sabqi repeats tomorrow.' : 'Manzil maju, sedangkan Sabqi diulang besok.')
            : (isEn ? 'Sabqi repeats tomorrow.' : 'Sabqi diulang besok.');
          dom.hifzPrescriptionText.textContent = `${coreMsg}${manualSuffix}`;
        } else {
          const coreMsg = hasAnyManzilToday
            ? (isEn ? 'Manzil and Sabqi repeat tomorrow.' : 'Manzil dan Sabqi diulang besok.')
            : (isEn ? 'Sabqi repeats tomorrow.' : 'Sabqi diulang besok.');
          dom.hifzPrescriptionText.textContent = `${coreMsg}${manualSuffix}`;
        }
      } else if (gateMode === 'completed') {
        dom.rxStartFinish.classList.add('hidden');
        dom.hifzPrescriptionText.classList.remove('hidden');
        dom.prescriptionKicker.textContent = curGateSabaq.sabaqCompleted
          ? (isEn ? 'KHATAM 30 JUZ COMPLETED' : 'KHATAM 30 JUZ SELESAI')
          : (isEn ? 'MEMORIZATION TARGET COMPLETED' : 'TARGET HAFALAN SELESAI');
        dom.hifzPrescriptionText.textContent = validSabqiCount > 0
          ? (hasAnyManzilToday
              ? (isEn ? 'No new memorization. Closing today, advancing Manzil and Sabqi.' : 'Tidak ada hafalan baru. Menutup hari ini, memajukan Manzil dan Sabqi.')
              : (isEn ? 'No new memorization. Closing today, advancing Sabqi.' : 'Tidak ada hafalan baru. Menutup hari ini, memajukan Sabqi.'))
          : (curGateSabaq.sabaqCompleted
              ? (isEn ? 'All memorization targets and Sabqi have graduated to Manzil.' : 'Semua target hafalan dan Sabqi sudah lulus ke Manzil.')
              : (isEn ? 'Memorization target and Sabqi have graduated to Manzil.' : 'Target hafalan dan Sabqi sudah lulus ke Manzil.'));
        dom.blockProtocol.textContent = isEn
          ? 'Select a new target in Hifz Settings anytime to continue memorizing.'
          : 'Pilih target baru di Pengaturan Hafalan kapan saja jika ingin menambah hafalan baru.';
      } else if (gateMode === 'audit') {
        dom.rxStartFinish.classList.add('hidden');
        dom.hifzPrescriptionText.classList.remove('hidden');
        dom.prescriptionKicker.textContent = isEn ? 'SUNDAY WEEKLY AUDIT' : 'EVALUASI PEKANAN MINGGU';
        dom.hifzPrescriptionText.textContent = isEn
          ? 'Sunday: Weekly Sabqi audit (no new memorization).'
          : 'Hari Minggu: Evaluasi pekanan Sabqi (tanpa hafalan baru).';
        if (hasAnyManzilToday && validSabqiCount > 0) dom.blockProtocol.textContent = isEn ? 'Manzil and Sabqi advance.' : 'Manzil dan Sabqi maju.';
        else if (hasAnyManzilToday) dom.blockProtocol.textContent = isEn ? 'Manzil advances.' : 'Manzil maju.';
        else if (validSabqiCount > 0) dom.blockProtocol.textContent = isEn ? 'Sabqi advances.' : 'Sabqi maju.';
        else dom.blockProtocol.textContent = isEn ? 'No Sabqi or Manzil items yet.' : 'Belum ada antrean Sabqi atau Manzil.';
      } else {
        const hasGateRxBounds = Boolean(curGateDesc.startText && curGateDesc.finishText);
        dom.prescriptionKicker.textContent = isEn ? 'NEW MEMORIZATION EVALUATION (SABAQ)' : 'EVALUASI HAFALAN BARU (SABAQ)';
        dom.hifzPrescriptionText.textContent = formatReadingTargetForDisplay(curGateDesc.unitFull || curGateDesc.unitShort, lang);
        dom.hifzPrescriptionText.classList.toggle('hidden', hasGateRxBounds);
        if (hasGateRxBounds) {
          dom.rxStartVal.textContent = curGateDesc.startText;
          if (dom.rxStartSub) dom.rxStartSub.textContent = curGateDesc.startSub || '';
          dom.rxFinishVal.textContent = curGateDesc.finishText;
          if (dom.rxFinishSub) dom.rxFinishSub.textContent = curGateDesc.finishSub || '';
          dom.rxStartFinish.classList.remove('hidden');
        } else {
          dom.rxStartFinish.classList.add('hidden');
        }
        dom.blockProtocol.textContent = '';
      }
    } else if (plan.branch === 'custom_hifz') {
      const { activeCustomPart } = plan;
      dom.blockProtocol.classList.toggle('is-preview-box', false);
      dom.blockProtocol.textContent = block.protocol;
      dom.hifzPrescriptionBox.classList.remove('hidden');
      dom.prescriptionKicker.textContent = activeCustomPart.kicker;
      dom.hifzPrescriptionText.textContent = '';
      dom.hifzPrescriptionText.classList.add('hidden');
      if (curSpan && curSpan.startText && curSpan.finishText) {
        dom.rxStartVal.textContent = curSpan.startText;
        if (dom.rxStartSub) dom.rxStartSub.textContent = curSpan.startSub || '';
        dom.rxFinishVal.textContent = curSpan.finishText;
        if (dom.rxFinishSub) dom.rxFinishSub.textContent = curSpan.finishSub || '';
        dom.rxStartFinish.classList.remove('hidden');
      } else {
        dom.rxStartFinish.classList.add('hidden');
      }
    } else {
      const { sleepReadPreview, effTarget } = plan;
      // [PERF-SKIP-READ-CHECK] Only derive reading frontier when rendering Bacaan Subuh or sleep preview.
      const needReadSabaqCheck = !isHifzActive && (block.id === 'primary_hifz' || sleepReadPreview);
      const readSabaqNorm = needReadSabaqCheck ? deriveActiveFrontier(state) : null;
      const readSabaqDesc = readSabaqNorm ? describeCurrentSabaqUnit(readSabaqNorm, lang) : null;
      const isReadBlockDone = Boolean(readSabaqDesc && readSabaqDesc.isCompleted);

      dom.blockProtocol.classList.toggle('is-preview-box', isStdPreview && !effTarget);
      dom.blockProtocol.textContent = isReadBlockDone ? (readSabaqDesc.cue || block.protocol) : block.protocol;

      if (effTarget) {
        const hasRxBounds = Boolean(curSpan && curSpan.startText && curSpan.finishText);
        dom.hifzPrescriptionBox.classList.remove('hidden');
        dom.prescriptionKicker.textContent = sleepReadPreview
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
        dom.hifzPrescriptionText.textContent = formatReadingTargetForDisplay(effTarget, lang);
        dom.hifzPrescriptionText.classList.toggle('hidden', hasRxBounds);
        if (hasRxBounds) {
          dom.rxStartVal.textContent = curSpan.startText;
          if (dom.rxStartSub) dom.rxStartSub.textContent = curSpan.startSub || '';
          dom.rxFinishVal.textContent = curSpan.finishText;
          if (dom.rxFinishSub) dom.rxFinishSub.textContent = curSpan.finishSub || '';
          dom.rxStartFinish.classList.remove('hidden');
        } else {
          dom.rxStartFinish.classList.add('hidden');
        }
      } else {
        dom.hifzPrescriptionBox.classList.add('hidden');
        dom.hifzPrescriptionText.textContent = '';
        dom.hifzPrescriptionText.classList.remove('hidden');
        dom.rxStartFinish.classList.add('hidden');
      }
    }
    dom.standardDetailContainer.classList.toggle('hidden', dom.hifzPrescriptionBox.classList.contains('hidden'));
    dom.blockProtocol.classList.toggle('hidden', !String(dom.blockProtocol.textContent || '').trim());
  }

  if (dom.shellBlockFixed) {
    const hasVisibleBlock = !dom.hifzStepperContainer.classList.contains('hidden')
      || !dom.standardDetailContainer.classList.contains('hidden');
    dom.shellBlockFixed.classList.toggle('hidden', !hasVisibleBlock);
  }

  if (dom.shellLogBox) {
    const hasVisibleLog = Boolean(
      (dom.subStepNote && !dom.subStepNote.classList.contains('hidden'))
      || (dom.blockProtocol && !dom.blockProtocol.classList.contains('hidden'))
      || (dom.freezeBanner && !dom.freezeBanner.classList.contains('hidden'))
      || (dom.scheduleWarnBanner && !dom.scheduleWarnBanner.classList.contains('hidden'))
    );
    dom.shellLogBox.classList.toggle('hidden', !hasVisibleLog);
  }

  const isReadyFlex = isActive && !isSleepLock && isStartGatedBlock && !selection.timerRunning;
  const isRunningFlex = isActive && !isSleepLock && isStartGatedBlock && selection.timerRunning;
  const tKey = getBlockTimerKey(state, block);
  const timerRec = state.blockTimers && state.blockTimers[tKey];
  const hasResettableTimer = Boolean(isActive && !isSleepLock && isStartGatedBlock && timerRec && timerRec.startedAtMs);

  const isDiscreteDawnStepper = Boolean(isHifzActive && block.isPrimaryHifz && isActive && !isSleepLock);
  const isDiscreteCustomHifzStepper = Boolean(!isDiscreteDawnStepper && customHifzNavMeta && customHifzNavMeta.parts.length === 2);
  let continuousBarMeta = { active: false, mode: 'discrete', totalSecs: 0 };
  dom.stepperBars.classList.remove('hidden');
  if (isDiscreteDawnStepper) {
    dom.stepperBars.classList.remove('is-continuous');
    if (activeHifz.totalSteps === 2) {
      dom.stepperBars.classList.add('two-steps');
      dom.stepBars[2].classList.add('hidden');
    } else {
      dom.stepperBars.classList.remove('two-steps');
      dom.stepBars[2].classList.remove('hidden');
    }
    const activeStepIdx = Math.min(state.primarySubStep, activeHifz.totalSteps - 1);
    dom.stepBars.forEach((bar, idx) => {
      if (idx < activeHifz.totalSteps) bar.classList.toggle('active', idx <= activeStepIdx);
    });
  } else if (isDiscreteCustomHifzStepper) {
    dom.stepperBars.classList.remove('is-continuous');
    dom.stepperBars.classList.add('two-steps');
    dom.stepBars[2].classList.add('hidden');
    dom.stepBars.forEach((bar, idx) => {
      if (idx < 2) bar.classList.toggle('active', idx <= customHifzNavMeta.curPartIdx);
    });
  } else {
    dom.stepperBars.classList.remove('two-steps');
    dom.stepperBars.classList.add('is-continuous');
    dom.stepBars.forEach((bar) => bar.classList.remove('active'));
    if (isSleepLock || !isActive) {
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
      setStepBarFillScale(waitPct);
      continuousBarMeta = { active: true, mode: 'wait', totalSecs: totalWaitSecs };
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
      setStepBarFillScale(timerPct);
      continuousBarMeta = { active: true, mode: 'timer', totalSecs: totalTimerSecs };
    }
  }

  dom.resetTimerBtn.classList.toggle('hidden', !hasResettableTimer);
  if (dom.timersGrid) dom.timersGrid.classList.toggle('is-single', !hasResettableTimer);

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
  const isChoicePromptActive = isDawnChoiceStep || isMaghribChoiceBlock;

  const isPrimaryHifzActiveBlock = Boolean(isHifzActive && block.isPrimaryHifz && isActive && !isSleepLock);
  const primaryMilestoneInfo = isPrimaryHifzActiveBlock
    ? getPrimaryHifzMilestoneInfo(state, now, activeHifz)
    : null;
  let primaryMilestoneEndSecs = 0;
  let primaryWindowMins = 0;
  let primaryWindowRunning = false;

  if (isPrimaryHifzActiveBlock && primaryMilestoneInfo) {
    const winStatus = getPrimaryHifzWindowStatus(state, now);
    primaryWindowMins = winStatus.windowMins || Math.round(primaryMilestoneInfo.totalSecs / 60);
    primaryWindowRunning = Boolean(winStatus.running || primaryMilestoneInfo.stepIdx > 0 || !isReadyFlex);
    if (isReadyFlex) {
      setDomClassIfChanged(dom.liveTimer, 'is-expired', false);
      setDomClassIfChanged(dom.timerModeLabel, 'is-expired', false);
      setDomClassIfChanged(dom.timerModeLabel, 'hidden', false);
      setDomTextIfChanged(
        dom.timerModeLabel,
        primaryWindowRunning
          ? (isEn ? `${primaryWindowMins}-MIN WINDOW LEFT` : `SISA RENTANG ${primaryWindowMins} MENIT`)
          : (isEn ? `${primaryWindowMins}-MIN WINDOW` : `RENTANG ${primaryWindowMins} MENIT`)
      );
      setDomTextIfChanged(dom.liveTimer, formatHMS(primaryMilestoneInfo.startRemainingSecs));
    } else {
      const startRem = (selection.startRemainingSecs !== null && selection.startRemainingSecs !== undefined)
        ? selection.startRemainingSecs
        : primaryMilestoneInfo.startRemainingSecs;
      primaryMilestoneEndSecs = Math.max(0, startRem - primaryMilestoneInfo.durSecs);
      const isMilestoneExpired = selection.targetSecs === 0;
      setDomClassIfChanged(dom.liveTimer, 'is-expired', isMilestoneExpired);
      setDomClassIfChanged(dom.timerModeLabel, 'is-expired', isMilestoneExpired);
      setDomClassIfChanged(dom.timerModeLabel, 'hidden', false);
      if (isMilestoneExpired) {
        const stepOverrun = selection.overrunSecs || 0;
        setDomTextIfChanged(dom.timerModeLabel, formatHifzOverrunLabel(primaryMilestoneInfo.stepIdx, isAuditStep3Displayed, stepOverrun, lang));
        setDomTextIfChanged(dom.liveTimer, formatHMS(primaryMilestoneEndSecs));
      } else {
        setDomTextIfChanged(
          dom.timerModeLabel,
          isEn ? `${primaryWindowMins}-MIN WINDOW LEFT` : `SISA RENTANG ${primaryWindowMins} MENIT`
        );
        setDomTextIfChanged(dom.liveTimer, formatHMS(primaryMilestoneEndSecs + selection.targetSecs));
      }
    }
  } else {
    const isTimerExpired = isRunningFlex && selection.targetSecs === 0;
    setDomClassIfChanged(dom.liveTimer, 'is-expired', isTimerExpired);
    setDomClassIfChanged(dom.timerModeLabel, 'is-expired', isTimerExpired);

    if (isReadyFlex) {
      const durSecs = getBlockDurationSecs(state, block, activeHifz);
      setDomClassIfChanged(dom.timerModeLabel, 'hidden', true);
      setDomTextIfChanged(dom.timerModeLabel, '');
      setDomTextIfChanged(dom.liveTimer, formatHMS(durSecs));
    } else if (isRunningFlex) {
      setDomClassIfChanged(dom.timerModeLabel, 'hidden', true);
      setDomTextIfChanged(dom.timerModeLabel, '');
      setDomTextIfChanged(dom.liveTimer, isTimerExpired ? '00:00' : formatHMS(selection.targetSecs));
    } else if (isActive && !isSleepLock) {
      setDomClassIfChanged(dom.timerModeLabel, 'hidden', true);
      setDomTextIfChanged(dom.timerModeLabel, '');
      setDomTextIfChanged(dom.liveTimer, formatHMS(selection.targetSecs));
    } else {
      setDomClassIfChanged(dom.timerModeLabel, 'hidden', false);
      setDomTextIfChanged(
        dom.timerModeLabel,
        isSleepLock
          ? (isEn ? 'NEXT WAKE IN' : 'BANGUN BERIKUTNYA DALAM')
          : (isEn ? 'STARTS IN' : 'MULAI DALAM')
      );
      setDomTextIfChanged(dom.liveTimer, formatHMS(selection.targetSecs));
    }
  }

  const hasMultiSpan = currentDisplaySpans.length > 1;
  const isLastSpan = !hasMultiSpan || activeSpanIdx >= currentDisplaySpans.length - 1;
  const isPreviewFooterState = isSleepLock || !isActive;

  const clearSpacerBtn = (btn) => {
    if (!btn) return;
    btn.classList.remove('is-spacer');
    btn.setAttribute('aria-hidden', 'false');
    btn.tabIndex = 0;
  };
  const setAsSpacerBtn = (btn) => {
    if (!btn) return;
    btn.classList.remove('hidden', 'is-step-label');
    btn.classList.add('is-spacer');
    btn.disabled = true;
    btn.textContent = '';
    btn.setAttribute('aria-hidden', 'true');
    btn.tabIndex = -1;
  };

  if (dom.previewSpanPrevBtn) {
    dom.previewSpanPrevBtn.textContent = '<';
    dom.previewSpanPrevBtn.classList.remove('is-step-label');
    dom.previewSpanPrevBtn.setAttribute('aria-label', t(lang, 'home.prevSpanAria'));
  }
  if (dom.previewSpanNextBtn) {
    dom.previewSpanNextBtn.textContent = '>';
    dom.previewSpanNextBtn.classList.remove('is-step-label');
  }
  if (dom.primaryInlinePrevBtn) {
    clearSpacerBtn(dom.primaryInlinePrevBtn);
    dom.primaryInlinePrevBtn.textContent = '<';
    dom.primaryInlinePrevBtn.classList.remove('is-step-label');
    dom.primaryInlinePrevBtn.setAttribute('aria-label', t(lang, 'home.prevSpanAria'));
  }
  if (dom.primaryInlineNextBtn) {
    dom.primaryInlineNextBtn.textContent = '>';
    dom.primaryInlineNextBtn.classList.remove('is-step-label');
  }
  if (dom.dawnSpanPrevBtn) {
    clearSpacerBtn(dom.dawnSpanPrevBtn);
    dom.dawnSpanPrevBtn.textContent = '<';
    dom.dawnSpanPrevBtn.classList.remove('is-step-label');
    dom.dawnSpanPrevBtn.setAttribute('aria-label', t(lang, 'home.prevSpanAria'));
  }
  if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.textContent = '>';

  if (dom.previewSpanNavRow) dom.previewSpanNavRow.classList.add('hidden');
  if (dom.primaryActionRow) dom.primaryActionRow.classList.remove('has-pass-btn');
  if (dom.primaryInlinePrevBtn) dom.primaryInlinePrevBtn.classList.add('hidden');
  if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.classList.add('hidden');
  if (dom.dawnChoicePrimaryRow) dom.dawnChoicePrimaryRow.classList.remove('has-pass-btn');
  if (dom.dawnSpanPrevBtn) dom.dawnSpanPrevBtn.classList.add('hidden');
  if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.classList.add('hidden');
  if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.disabled = false;

  if (block.id === 'presleep_gate' && isActive) {
    // [PERF-SCOPE-GATE-CHECKS] Gate flags are only needed while rendering the active presleep_gate block.
    const curSabaqGate = deriveActiveFrontier(state);
    const curSabaqDescGate = describeCurrentSabaqUnit(curSabaqGate);
    const sunAuditGate = now.getDay() === 0 && !curSabaqGate.sundayNewSabaq;
    const mGateFooterStatus = getDailyManzilStatus(state, now);
    const sGateFooterStatus = getDailySabqiStatus(state);
    const sabaqStoppedAtGate = Boolean(mGateFooterStatus.manzilNotPassed || sGateFooterStatus.sabqiNotPassed || state.sabaqFrozen);
    if (dom.dawnStepChoiceGroup) dom.dawnStepChoiceGroup.classList.add('hidden');
    if (sabaqStoppedAtGate) {
      dom.gateActionGroup.classList.add('hidden');
      dom.primaryActionBtn.classList.remove('hidden', 'is-preview-inspect');
      dom.primaryActionBtn.disabled = false;
      dom.primaryActionBtn.textContent = isEn ? 'MARK DONE' : 'TANDAI SELESAI';
    } else {
      dom.primaryActionBtn.classList.add('hidden');
      dom.gateActionGroup.classList.remove('hidden');
      if (curSabaqDescGate.isCompleted) {
        dom.gatePassBtn.textContent = isEn ? 'MARK DONE' : 'TANDAI SELESAI';
        dom.gateFailBtn.classList.add('hidden');
      } else if (sunAuditGate) {
        dom.gatePassBtn.textContent = isEn ? 'COMPLETE SUNDAY AUDIT' : 'SELESAIKAN AUDIT MINGGU';
        dom.gateFailBtn.classList.add('hidden');
      } else {
        dom.gatePassBtn.textContent = isEn ? 'SABAQ PASSED' : 'SABAQ SELESAI';
        dom.gateFailBtn.classList.remove('hidden');
        dom.gateFailBtn.textContent = isEn ? 'REPEAT SABAQ TOMORROW' : 'ULANGI SABAQ BESOK';
      }
    }
  } else if (isDawnChoiceStep || isMaghribChoiceBlock) {
    dom.gateActionGroup.classList.add('hidden');
    dom.primaryActionBtn.classList.add('hidden');
    if (dom.dawnStepChoiceGroup) dom.dawnStepChoiceGroup.classList.remove('hidden');

    if (dom.dawnSpanPrevBtn) {
      if (hasMultiSpan && activeSpanIdx > 0) {
        dom.dawnSpanPrevBtn.classList.remove('hidden', 'is-step-label');
        dom.dawnSpanPrevBtn.disabled = false;
        dom.dawnSpanPrevBtn.textContent = '<';
      } else if (!isMaghribChoiceBlock && safeDawnStepIdx === 1) {
        dom.dawnSpanPrevBtn.classList.remove('hidden');
        dom.dawnSpanPrevBtn.classList.add('is-step-label');
        dom.dawnSpanPrevBtn.disabled = false;
        dom.dawnSpanPrevBtn.textContent = '< MANZIL';
        dom.dawnSpanPrevBtn.setAttribute('aria-label', isEn ? 'Back to Manzil' : 'Kembali ke Manzil');
      } else if (hasMultiSpan) {
        dom.dawnSpanPrevBtn.classList.remove('hidden', 'is-step-label');
        dom.dawnSpanPrevBtn.disabled = true;
        dom.dawnSpanPrevBtn.textContent = '<';
      } else {
        setAsSpacerBtn(dom.dawnSpanPrevBtn);
      }
    }

    if (hasMultiSpan && !isLastSpan) {
      if (dom.dawnStepPassBtn) {
        dom.dawnStepPassBtn.classList.add('hidden');
        dom.dawnStepPassBtn.disabled = true;
      }
      if (dom.dawnSpanNextBtn) {
        dom.dawnSpanNextBtn.classList.remove('hidden');
        dom.dawnSpanNextBtn.disabled = false;
      }
    } else {
      if (dom.dawnChoicePrimaryRow) dom.dawnChoicePrimaryRow.classList.add('has-pass-btn');
      if (dom.dawnStepPassBtn) {
        dom.dawnStepPassBtn.classList.remove('hidden');
        dom.dawnStepPassBtn.disabled = false;
      }
      if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.classList.add('hidden');
    }

    if (isMaghribChoiceBlock || safeDawnStepIdx === 0) {
      const hasManzilOpt = isMaghribChoiceBlock || Boolean(activeHifz && activeHifz.steps[0] && activeHifz.steps[0].hasManzilTarget);
      if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.textContent = isEn ? 'DONE MANZIL >' : 'SELESAI MANZIL >';
      if (dom.dawnStepRepeatBtn) {
        dom.dawnStepRepeatBtn.textContent = isEn ? 'REPEAT MANZIL TOMORROW' : 'ULANGI MANZIL BESOK';
        dom.dawnStepRepeatBtn.classList.toggle('hidden', !hasManzilOpt);
      }
    } else {
      if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.textContent = isEn ? 'DONE SABQI >' : 'SELESAI SABQI >';
      if (dom.dawnStepRepeatBtn) {
        dom.dawnStepRepeatBtn.textContent = isEn ? 'REPEAT SABQI TOMORROW' : 'ULANGI SABQI BESOK';
        dom.dawnStepRepeatBtn.classList.toggle('hidden', !Boolean(activeHifz.steps[1].hasSabqiTarget));
      }
    }
  } else {
    if (dom.dawnStepChoiceGroup) dom.dawnStepChoiceGroup.classList.add('hidden');
    dom.gateActionGroup.classList.add('hidden');
    dom.primaryActionBtn.classList.remove('hidden');
    dom.primaryActionBtn.classList.remove('is-preview-inspect');

    const canShowPreviewNavSlot = isPreviewFooterState || (SHOW_SPAN_NAV_BEFORE_START && isReadyFlex);
    const showPreviewSpanNav = Boolean(canShowPreviewNavSlot && (
      (previewStepNavMeta && (previewStepNavMeta.totalSteps > 1 || currentDisplaySpans.length > 1))
      || (customHifzNavMeta && (customHifzNavMeta.parts.length > 1 || currentDisplaySpans.length > 1))
      || hasMultiSpan
    ));
    if (showPreviewSpanNav && dom.previewSpanNavRow && dom.previewSpanPrevBtn && dom.previewSpanNextBtn) {
      dom.previewSpanNavRow.classList.remove('hidden');
      if (previewStepNavMeta) {
        const curStep = previewStepNavMeta.curStepIdx;
        const totalSteps = previewStepNavMeta.totalSteps;
        const hasNextInStep = activeSpanIdx < currentDisplaySpans.length - 1;
        const hasNextStep = curStep < totalSteps - 1;
        dom.previewSpanPrevBtn.disabled = curStep === 0 && activeSpanIdx <= 0;
        if (curStep > 0 && activeSpanIdx <= 0) {
          dom.previewSpanPrevBtn.textContent = curStep === 1 ? '< MANZIL' : '< SABQI';
          dom.previewSpanPrevBtn.classList.add('is-step-label');
          dom.previewSpanPrevBtn.setAttribute('aria-label', curStep === 1
            ? (isEn ? 'Back to Manzil' : 'Kembali ke Manzil')
            : (isEn ? 'Back to Sabqi' : 'Kembali ke Sabqi'));
        }
        if (hasNextInStep) {
          dom.previewSpanNextBtn.disabled = false;
          dom.previewSpanNextBtn.textContent = '>';
        } else if (hasNextStep) {
          const nextStepObj = previewStepNavMeta.steps && previewStepNavMeta.steps[curStep + 1];
          const nextLabel = curStep === 0
            ? 'SABQI >'
            : (nextStepObj && nextStepObj.isSundayAudit ? (isEn ? 'SUNDAY AUDIT >' : 'AUDIT MINGGU >') : 'SABAQ >');
          dom.previewSpanNextBtn.disabled = false;
          dom.previewSpanNextBtn.textContent = nextLabel;
          dom.previewSpanNextBtn.classList.add('is-step-label');
        } else {
          dom.previewSpanNextBtn.disabled = true;
          dom.previewSpanNextBtn.textContent = '>';
        }
      } else if (customHifzNavMeta) {
        const curPart = customHifzNavMeta.curPartIdx;
        const totalParts = customHifzNavMeta.parts.length;
        const hasNextInPart = activeSpanIdx < currentDisplaySpans.length - 1;
        const hasNextPart = curPart < totalParts - 1;
        dom.previewSpanPrevBtn.disabled = curPart === 0 && activeSpanIdx <= 0;
        if (curPart > 0 && activeSpanIdx <= 0) {
          dom.previewSpanPrevBtn.textContent = '< MANZIL';
          dom.previewSpanPrevBtn.classList.add('is-step-label');
          dom.previewSpanPrevBtn.setAttribute('aria-label', isEn ? 'Back to Manzil' : 'Kembali ke Manzil');
        }
        if (hasNextInPart) {
          dom.previewSpanNextBtn.disabled = false;
          dom.previewSpanNextBtn.textContent = '>';
        } else if (hasNextPart) {
          dom.previewSpanNextBtn.disabled = false;
          dom.previewSpanNextBtn.textContent = 'SABQI >';
          dom.previewSpanNextBtn.classList.add('is-step-label');
        } else {
          dom.previewSpanNextBtn.disabled = true;
          dom.previewSpanNextBtn.textContent = '>';
        }
      } else {
        dom.previewSpanPrevBtn.disabled = activeSpanIdx <= 0;
        dom.previewSpanNextBtn.disabled = activeSpanIdx >= currentDisplaySpans.length - 1;
      }
    }

    if (isSleepLock || !isActive) {
      dom.primaryActionBtn.disabled = true;
      dom.primaryActionBtn.textContent = isEn ? 'LOCKED' : 'TERKUNCI';
    } else if (block.isPrimaryHifz) {
      const curSubStep = Math.min(state.primarySubStep, activeHifz.totalSteps - 1);
      if (isReadyFlex) {
        if (dom.primaryInlinePrevBtn) {
          if (curSubStep === 0) {
            setAsSpacerBtn(dom.primaryInlinePrevBtn);
          } else {
            dom.primaryInlinePrevBtn.classList.remove('hidden');
            dom.primaryInlinePrevBtn.classList.add('is-step-label');
            dom.primaryInlinePrevBtn.disabled = false;
            dom.primaryInlinePrevBtn.textContent = curSubStep === 1 ? '< MANZIL' : '< SABQI';
            dom.primaryInlinePrevBtn.setAttribute('aria-label', curSubStep === 1
              ? (isEn ? 'Back to Manzil' : 'Kembali ke Manzil')
              : (isEn ? 'Back to Sabqi' : 'Kembali ke Sabqi'));
          }
        }
        dom.primaryActionBtn.disabled = false;
        if (curSubStep === 0) {
          dom.primaryActionBtn.textContent = isEn ? 'START MANZIL >' : 'MULAI MANZIL >';
        } else if (curSubStep === 1) {
          dom.primaryActionBtn.textContent = isEn ? 'START SABQI >' : 'MULAI SABQI >';
        } else {
          dom.primaryActionBtn.textContent = isAuditStep3Displayed
            ? (isEn ? 'START AUDIT >' : 'MULAI AUDIT >')
            : (isEn ? 'START SABAQ >' : 'MULAI SABAQ >');
        }
      } else {
        if (dom.primaryInlinePrevBtn) {
          if (isAuditStep3Displayed && hasMultiSpan && activeSpanIdx > 0) {
            dom.primaryInlinePrevBtn.classList.remove('hidden', 'is-step-label');
            dom.primaryInlinePrevBtn.disabled = false;
            dom.primaryInlinePrevBtn.textContent = '<';
          } else {
            dom.primaryInlinePrevBtn.classList.remove('hidden');
            dom.primaryInlinePrevBtn.classList.add('is-step-label');
            dom.primaryInlinePrevBtn.disabled = false;
            dom.primaryInlinePrevBtn.textContent = curSubStep >= 2 ? '< SABQI' : '< MANZIL';
            dom.primaryInlinePrevBtn.setAttribute('aria-label', curSubStep >= 2
              ? (isEn ? 'Back to Sabqi' : 'Kembali ke Sabqi')
              : (isEn ? 'Back to Manzil' : 'Kembali ke Manzil'));
          }
        }
        dom.primaryActionBtn.textContent = isAuditStep3Displayed
          ? (isEn ? 'DONE AUDIT >' : 'SELESAI AUDIT >')
          : (isEn ? 'DONE SABAQ >' : 'SELESAI SABAQ >');

        if (isAuditStep3Displayed && hasMultiSpan && !isLastSpan) {
          dom.primaryActionBtn.classList.add('hidden');
          dom.primaryActionBtn.disabled = true;
          if (dom.primaryInlineNextBtn) {
            dom.primaryInlineNextBtn.classList.remove('hidden');
            dom.primaryInlineNextBtn.disabled = false;
          }
        } else {
          if (dom.primaryActionRow) dom.primaryActionRow.classList.add('has-pass-btn');
          dom.primaryActionBtn.classList.remove('hidden');
          dom.primaryActionBtn.disabled = false;
          if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.classList.add('hidden');
        }
      }
    } else if (isMaghribManzilBlock && isReadyFlex) {
      if (dom.primaryInlinePrevBtn) setAsSpacerBtn(dom.primaryInlinePrevBtn);
      dom.primaryActionBtn.disabled = false;
      dom.primaryActionBtn.textContent = isEn ? 'START MANZIL >' : 'MULAI MANZIL >';
    } else if (isReadyFlex) {
      dom.primaryActionBtn.disabled = false;
      dom.primaryActionBtn.textContent = isEn ? 'START TIMER' : 'MULAI TIMER';
    } else {
      const customPartsCount = customHifzNavMeta ? customHifzNavMeta.parts.length : 1;
      const customCurPart = customHifzNavMeta ? customHifzNavMeta.curPartIdx : 0;
      const showCustomInlineNav = customPartsCount > 1 || hasMultiSpan;
      if (showCustomInlineNav) {
        const isFirstSpanAll = customCurPart === 0 && activeSpanIdx <= 0;
        const isLastSpanAll = customCurPart >= customPartsCount - 1 && activeSpanIdx >= currentDisplaySpans.length - 1;
        if (dom.primaryInlinePrevBtn) {
          dom.primaryInlinePrevBtn.classList.remove('hidden');
          dom.primaryInlinePrevBtn.disabled = isFirstSpanAll;
          if (customCurPart > 0 && activeSpanIdx <= 0) {
            dom.primaryInlinePrevBtn.textContent = '< MANZIL';
            dom.primaryInlinePrevBtn.classList.add('is-step-label');
            dom.primaryInlinePrevBtn.setAttribute('aria-label', isEn ? 'Back to Manzil' : 'Kembali ke Manzil');
          }
        }
        if (isLastSpanAll) {
          if (dom.primaryActionRow) dom.primaryActionRow.classList.add('has-pass-btn');
          dom.primaryActionBtn.classList.remove('hidden');
          dom.primaryActionBtn.disabled = false;
          dom.primaryActionBtn.textContent = isEn ? 'DONE >' : 'SELESAI >';
          if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.classList.add('hidden');
        } else {
          dom.primaryActionBtn.classList.add('hidden');
          dom.primaryActionBtn.disabled = true;
          if (dom.primaryInlineNextBtn) {
            const isSwitchingToSabqi = activeSpanIdx >= currentDisplaySpans.length - 1 && customCurPart < customPartsCount - 1;
            dom.primaryInlineNextBtn.classList.remove('hidden');
            dom.primaryInlineNextBtn.disabled = false;
            dom.primaryInlineNextBtn.textContent = isSwitchingToSabqi ? 'SABQI >' : '>';
            dom.primaryInlineNextBtn.classList.toggle('is-step-label', isSwitchingToSabqi);
          }
        }
      }
 else {
        dom.primaryActionBtn.disabled = false;
        dom.primaryActionBtn.textContent = isEn ? 'MARK DONE' : 'TANDAI SELESAI';
      }
    }
  }

  const undoCount = Array.isArray(state.undoStack) ? state.undoStack.length : 0;
  if (undoCount > 0) {
    const topAct = state.undoStack[undoCount - 1];
    const resolvedUndoLbl = resolveUndoActionLabel(topAct, lang);
    const shortLabel = resolvedUndoLbl ? ` · ${resolvedUndoLbl}` : '';
    dom.undoBtn.textContent = undoCount > 1
      ? (isEn ? `UNDO ACTION (${undoCount})${shortLabel}` : `BATALKAN AKSI (${undoCount})${shortLabel}`)
      : (isEn ? `UNDO LAST ACTION${shortLabel}` : `BATALKAN AKSI TERAKHIR${shortLabel}`);
    dom.undoBtn.classList.remove('hidden');
  } else {
    dom.undoBtn.classList.add('hidden');
  }

  if (lastRenderedDomBlockId !== block.id) {
    lastRenderedDomBlockId = block.id;
    if (dom.shellMainInner) dom.shellMainInner.scrollTop = 0;
  }

  const androidBridge = getAndroidBridge();
  if (androidBridge && typeof androidBridge.updateLockScreen === 'function') {
    const {
      lockScreenTitle,
      lockScreenText,
      lockScreenSeconds,
      isLockScreenActive,
      lockScreenTimerRunning
    } = buildLockScreenPayload(
      plan, block, activeHifz, curSpan, isActive, isSleepLock, isHifzActive,
      isMaghribManzilBlock, selection, nextPrayer, tf, isEn
    );
    const lockScreenFingerprint = JSON.stringify([
      lockScreenTitle,
      lockScreenText,
      isLockScreenActive,
      lockScreenTimerRunning,
      lockScreenTimerRunning ? Math.floor(lockScreenSeconds / 60) : 0
    ]);
    if (lastAndroidLockFingerprint !== lockScreenFingerprint) {
      lastAndroidLockFingerprint = lockScreenFingerprint;
      androidBridge.updateLockScreen(
        lockScreenTitle,
        lockScreenText,
        lockScreenSeconds,
        isLockScreenActive,
        lockScreenTimerRunning
      );
    }
  }

  const timerStartRec = (isPrimaryHifzActiveBlock && timerRec && timerRec.startedAtMs) ? timerRec : null;
  lastRenderContext = {
    renderedAtMs: now.getTime(),
    selection,
    activeHifz,
    block,
    isActive,
    isTomorrow,
    isSleepLock,
    isReadyFlex,
    isRunningFlex,
    isChoicePrompt: isChoicePromptActive,
    continuousProgress: continuousBarMeta,
    isPrimaryHifzActive: isPrimaryHifzActiveBlock,
    isSundayAuditStep: isAuditStep3Displayed,
    milestoneStartRemSecs: primaryMilestoneInfo ? primaryMilestoneInfo.startRemainingSecs : 0,
    milestoneEndSecs: primaryMilestoneEndSecs,
    milestoneStepIdx: primaryMilestoneInfo ? primaryMilestoneInfo.stepIdx : 0,
    windowMins: primaryWindowMins,
    isWindowRunning: primaryWindowRunning,
    timerStartedAtMs: timerStartRec ? Number(timerStartRec.startedAtMs) : null,
    timerDurSecs: timerStartRec ? Number(timerStartRec.durSecs) : 0
  };
  lastRenderedMinuteKey = getRenderMinuteKey(now);
  homeRenderDirtyWhileOverlay = false;
}

export function renderHome(now = new Date()) {
  // [PERF-SKIP-COVERED-HOME] Defer Home schedule compute & DOM writes while #settingsOverlay or #quranReader covers Home.
  if (isHomeCovered()) {
    homeRenderDirtyWhileOverlay = true;
    return;
  }
  const state = store.getState();
  const plan = reconcileUiState(state, now);
  render(state, now, plan);
}

export function getRenderMinuteKey(now) {
  return `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
}

export function renderHeartbeat(now = new Date(), onNeedFullRender = null) {
  if (document.visibilityState !== 'visible') return;

  const context = lastRenderContext;
  if (!context || getRenderMinuteKey(now) !== lastRenderedMinuteKey || now.getTime() < context.renderedAtMs || now.getTime() - context.renderedAtMs >= 60000) {
    if (typeof onNeedFullRender === 'function') onNeedFullRender(now);
    else renderHome(now);
    return;
  }

  const elapsedSecs = Math.max(0, Math.floor((now.getTime() - context.renderedAtMs) / 1000));
  const targetSecs = Math.max(0, Math.floor(context.selection.targetSecs - elapsedSecs));
  if (context.isRunningFlex && context.selection.targetSecs > 0 && targetSecs === 0) {
    if (typeof onNeedFullRender === 'function') onNeedFullRender(now);
    else renderHome(now);
    return;
  }
  if (context.continuousProgress && context.continuousProgress.active && context.continuousProgress.mode === 'wait'
      && context.selection.targetSecs > 0 && targetSecs === 0) {
    if (typeof onNeedFullRender === 'function') onNeedFullRender(now);
    else renderHome(now);
    return;
  }

  // [PERF-SKIP-COVERED-HEARTBEAT] Skip 1s Home DOM writes while #settingsOverlay or #quranReader covers Home; flushed on return.
  if (isHomeCovered()) {
    homeRenderDirtyWhileOverlay = true;
    return;
  }

  const setTextIfChanged = (el, txt) => { if (el && el.textContent !== txt) el.textContent = txt; };
  const setClassIfChanged = (el, cls, on) => {
    if (!el || !el.classList) return;
    if (el.classList.contains(cls) !== Boolean(on)) el.classList.toggle(cls, Boolean(on));
  };

  const stNow = store.getState();
  if (dom.topLiveClock) {
    const tfNow = (stNow && stNow.timeFormat === '24h') ? '24h' : '12h';
    setTextIfChanged(dom.topLiveClock, formatDisplayTime(now, tfNow, true));
  }

  if (context.continuousProgress && context.continuousProgress.active && dom.stepBarFill) {
    let pct;
    if (context.isReadyFlex) pct = 1;
    else if (context.continuousProgress.mode === 'wait') {
      pct = context.continuousProgress.totalSecs <= 1
        ? 1
        : Math.max(0, Math.min(1, 1 - (targetSecs / context.continuousProgress.totalSecs)));
    } else {
      pct = Math.max(0, Math.min(1, targetSecs / Math.max(1, context.continuousProgress.totalSecs)));
    }
    setStepBarFillScale(pct);
  }

      if (context.isPrimaryHifzActive) {
          const hbLang = normalizeLang(stNow && stNow.language);
          const hbIsEn = hbLang === 'en';
          const hbWinMins = context.windowMins || 90;
          if (context.isReadyFlex) {
            setTextIfChanged(dom.liveTimer, formatHMS(context.milestoneStartRemSecs));
            setClassIfChanged(dom.liveTimer, 'is-expired', false);
            setClassIfChanged(dom.timerModeLabel, 'is-expired', false);
            setClassIfChanged(dom.timerModeLabel, 'hidden', false);
            setTextIfChanged(
              dom.timerModeLabel,
              context.isWindowRunning
                ? (hbIsEn ? `${hbWinMins}-MIN WINDOW LEFT` : `SISA RENTANG ${hbWinMins} MENIT`)
                : (hbIsEn ? `${hbWinMins}-MIN WINDOW` : `RENTANG ${hbWinMins} MENIT`)
            );
          } else if (context.isRunningFlex) {
            setClassIfChanged(dom.timerModeLabel, 'hidden', false);
            if (targetSecs > 0) {
              setTextIfChanged(dom.liveTimer, formatHMS(context.milestoneEndSecs + targetSecs));
              setClassIfChanged(dom.liveTimer, 'is-expired', false);
              setClassIfChanged(dom.timerModeLabel, 'is-expired', false);
              setTextIfChanged(
                dom.timerModeLabel,
                hbIsEn ? `${hbWinMins}-MIN WINDOW LEFT` : `SISA RENTANG ${hbWinMins} MENIT`
              );
            } else {
              const curOverrun = context.timerStartedAtMs !== null
                ? Math.max(0, Math.floor((now.getTime() - context.timerStartedAtMs) / 1000) - context.timerDurSecs)
                : Math.max(0, elapsedSecs);
              setTextIfChanged(dom.liveTimer, formatHMS(context.milestoneEndSecs));
              setClassIfChanged(dom.liveTimer, 'is-expired', true);
              setClassIfChanged(dom.timerModeLabel, 'is-expired', true);
              setTextIfChanged(
                dom.timerModeLabel,
                formatHifzOverrunLabel(
                  context.milestoneStepIdx,
                  context.isSundayAuditStep,
                  curOverrun,
                  hbLang
                )
              );
            }
          }
     }
     else {
        if (!context.isReadyFlex) {
          setTextIfChanged(dom.liveTimer, formatHMS(targetSecs));
        }
        const isTimerExpired = context.isRunningFlex && targetSecs === 0;
        setClassIfChanged(dom.liveTimer, 'is-expired', isTimerExpired);
        setClassIfChanged(dom.timerModeLabel, 'is-expired', isTimerExpired);
        if (context.isRunningFlex) {
          setClassIfChanged(dom.timerModeLabel, 'hidden', true);
          setTextIfChanged(dom.timerModeLabel, '');
        }
      }
}
