import { _initHostProtos, _captureHostProtos, _alignProtos } from './lib/vm-compat.js';
import { getLocalDateString } from './lib/time.js';
import { SCHEMA_VERSION, PRIMARY_HIFZ_WINDOW_KEY, PRIMARY_HIFZ_WINDOW_SECS, ROUTINE_PROFILE_IDS, PRAYER_METHODS } from './state/constants.js';
import { uiHooks } from './state/ui-hooks.js';
import { SURAHS_114, QURAN_30_JUZ, getSurahByNumber, getSabaqJuzPresetPatch, MUSHAF_PAGE_AYAH_COUNTS, MUSHAF_PAGE_START_CUM, estimatePageForSurahAyah, getAyahsOnPage, getPageEdgeAyah } from './data/mushaf.js';
import { quranMushafData, quranLoadPromise, ensureQuranAssetsLoaded } from './data/mushaf-loader.js';
import { appState, lockScreenSurfaceEnabled, notificationSurfaceEnabled, markSettingsPanelsDirty, pushUndoAction, clearPrimaryHifzTimers, previewSubStep, activeSettingsCategory, setAppState, setLockScreenSurfaceEnabledState, setNotificationSurfaceEnabledState, setPreviewSubStep, setActiveSpanIndex, setLastSpanContextKey, setCustomHifzPartIndex, setLastCustomHifzContextKey, setPendingNavToLastSpan, bumpStateMutationEpoch, setActiveHifzListTabState, setSelectedScheduleDay } from './state/store.js';
import { normalizeCustomRoutine, normalizeRoutineProfilesMap, syncActiveRoutineProfileStore } from './domain/routine-model.js';
import { getActivePrayerTimes } from './domain/prayer-calc.js';
import { parsePriorJuzList, normalizeSabaqState, normalizeConservedPartialSpan, describeCurrentSabaqUnit, getCustomPageRangePatch, computeModeSwitchPatch } from './domain/sabaq-engine.js';
import { normalizeSabqiRecord, getValidSabqiHistory } from './domain/sabqi-engine.js';
import { resolveAutoHifzPhase, getActiveLVPace, getLVManzilContext, resolveLVManzilIndex, getLVManzilSlice, alignLVManzilCursor, advanceLowVolumeManzilCursor, shiftLowVolumeManzilCursor, getHighVolumeMemorizedJuzList, getHVContext, getHighVolumeDailyRange, getHighVolumePrevCursor, advanceHighVolumeManzilCursor, normalizeHighVolumeCursor, hvPace, getHifzPrescription, formatReadingTargetForDisplay } from './domain/manzil-engine.js';
import { buildDailySchedule, getBlockDurationSecs, getBlockTimerKey, getCurrentOrNextBlock } from './domain/schedule-engine.js';
import { syncManzilAndConservedState, getDefaultState, sanitizeLoadedState, hydrateCanonicalState } from './domain/rollover.js';
import { saveState, loadState, restoreFromIndexedDBIfNeeded } from './state/persistence.js';
import { validateScheduleBundle } from './state/bundle-io.js';
import { dom, quranReaderDom } from './ui/dom-refs.js';
import { applyThemePreference } from './platform/android-bridge.js';
import { firedAlarmKeys, unlockAudioContext, playTimerClockChime, syncWakeLock, evaluateStartGatedAlarms } from './platform/alarm-wakelock.js';
import { startupGpsScheduled, cancelPendingGpsRequest, applyGpsCoordinates, requestGpsLocation } from './platform/gps.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers, enhanceAllCustomSelects } from './ui/custom-select.js';
import { render, renderHeartbeat } from './ui/home-renderer.js';
import { unifiedEditorAnchorType, unifiedEditorFlexible, unifiedEditorStartGated, unifiedEditorHifz, unifiedEditorCommute, unifiedEditorDays, pendingDeleteRoutineId, closeUnifiedBlockEditor, syncUnifiedEditorSubUI, openUnifiedBlockEditor, saveUnifiedBlockFromEditor, closeDeleteConfirmModal, deleteCustomRoutineById, renderUnifiedScheduleTab } from './ui/schedule-editor.js';
import { sabaqAccordionOpen, manzilAccordionOpen, priorJuzCheckboxEls, pendingJuzSwitch, showDrawerToast, setSettingsCategory, syncSettingsDrawerUI, applySabqiFreezeToggle, commitPendingSettingsInputs, openSettingsDrawer, closeJuzSwitchConfirmModal, openJuzSwitchConfirmModal, closeSettingsDrawer, setHifzAccordion, syncPriorJuzCheckboxesUI, applyPriorJuzList, closePriorJuzPopover, openPriorJuzPopover, setManzilDayDirect, updateDetachedSabaq, syncCompactSelects } from './ui/settings-drawer.js';
import { quranCurrentPage, quranActiveHighlight, quranScrollTimer, quranSuppressScrollSyncUntilMs, setQuranCurrentRef, fitQuranMushafLines, openQuranSearchOverlay, closeQuranSearchOverlay, renderQuranPage, openQuranReader, closeQuranReader, jumpToQuranReference, syncBottomNavPill } from './ui/quran-reader.js';
import { handleDawnStepPass, handleDawnStepRepeat, shiftActiveSpanIndex, openQuranForActiveSpan, handleNavSpanStep, handleGateDecision } from './actions/hifz-actions.js';

Object.assign(uiHooks, {
  applyThemePreference,
  render,
  syncSettingsDrawerUI,
  showDrawerToast,
  maybeRefreshGpsOnBoot,
  syncBottomNavPill,
  setSettingsCategory,
  closePriorJuzPopover
});

setAppState(loadState());

_initHostProtos();

_alignProtos(appState);

if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.addEventListener('click', handleDawnStepPass);

if (dom.dawnStepRepeatBtn) dom.dawnStepRepeatBtn.addEventListener('click', handleDawnStepRepeat);

if (dom.dawnSpanPrevBtn) dom.dawnSpanPrevBtn.addEventListener('click', () => shiftActiveSpanIndex(-1));

if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.addEventListener('click', () => shiftActiveSpanIndex(1));

if (dom.primaryInlinePrevBtn) dom.primaryInlinePrevBtn.addEventListener('click', () => handleNavSpanStep(-1));

if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.addEventListener('click', () => handleNavSpanStep(1));

if (dom.previewSpanPrevBtn) dom.previewSpanPrevBtn.addEventListener('click', () => handleNavSpanStep(-1));

if (dom.previewSpanNextBtn) dom.previewSpanNextBtn.addEventListener('click', () => handleNavSpanStep(1));

// [MULTI-SPAN-START-BTN] Menekan kotak MULAI membuka Al-Qur'an tepat di awal rentang yang sedang tampil (baik aktif maupun pratinjau).
if (dom.subStepStartPill) {
  dom.subStepStartPill.addEventListener('click', (e) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    openQuranForActiveSpan();
  });
}

if (dom.rxStartPill) {
  dom.rxStartPill.addEventListener('click', (e) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    openQuranForActiveSpan();
  });
}

dom.substepCard.addEventListener('click', (e) => {
  const now = new Date();
  const selection = getCurrentOrNextBlock(now);
  const isPreviewable = selection.status !== 'ACTIVE' || (selection.block && selection.block.id === 'sleep_block');
  if (isPreviewable) {
    const hifz = selection.tomorrowSchedule
      ? selection.tomorrowSchedule.hifz
      : (selection.previewSchedule ? selection.previewSchedule.hifz : buildDailySchedule(now).hifz);
    if (hifz && hifz.totalSteps > 1) {
      setPreviewSubStep((previewSubStep + 1) % hifz.totalSteps);
      render();
    }
  }
});

dom.resetTimerBtn.addEventListener('click', () => {
  const now = new Date();
  const selection = getCurrentOrNextBlock(now);
  const block = selection.block;
  if (!block || (!block.isPrimaryHifz && !block.startGated)) return;

  const tKey = getBlockTimerKey(block);
  const prevRec = appState.blockTimers && appState.blockTimers[tKey];
  if (!prevRec || !prevRec.startedAtMs) return;

  const prevWindowRec = block.isPrimaryHifz && appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY]
    ? { ...appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] }
    : null;
  const wasOnlyStep = block.isPrimaryHifz && appState.primarySubStep === 0
    && !Object.keys(appState.blockTimers).some((k) => k.startsWith('primary_hifz_step_') && k !== tKey);
  if (wasOnlyStep) delete appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY];

  pushUndoAction({ type: 'reset_timer', label: 'ATUR ULANG', timerKey: tKey, timerRec: { ...prevRec }, windowRec: wasOnlyStep ? prevWindowRec : null });

  firedAlarmKeys.delete(`${tKey}_${prevRec.startedAtMs}`);
  delete appState.blockTimers[tKey];
  saveState(appState);
  render();
});

dom.primaryActionBtn.addEventListener('click', () => {
  unlockAudioContext();
  const now = new Date();
  const schedule = buildDailySchedule(now);
  const selection = getCurrentOrNextBlock(now);
  const block = selection.block;

  if (block.id === 'sleep_block') return;

  if (selection.status !== 'ACTIVE') {
    if (block.isPrimaryHifz) {
      const hifz = selection.tomorrowSchedule ? selection.tomorrowSchedule.hifz : schedule.hifz;
      if (hifz.totalSteps > 1) { setPreviewSubStep((previewSubStep + 1) % hifz.totalSteps); render(); }
    }
    return;
  }

  if (block.id === 'presleep_gate') {
    handleGateDecision('stopped_done');
    return;
  }

  if ((block.isPrimaryHifz || block.startGated) && !selection.timerRunning) {
    const tKey = getBlockTimerKey(block);
    const durSecs = getBlockDurationSecs(block, schedule.hifz);
    const startedAtMs = Date.now();
    appState.blockTimers[tKey] = { startedAtMs, durSecs };
    let startedWindow = false;
    if (block.isPrimaryHifz && !appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY]) {
      appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] = { startedAtMs, durSecs: PRIMARY_HIFZ_WINDOW_SECS };
      startedWindow = true;
    }
    pushUndoAction({ type: 'start_timer', label: 'MULAI TIMER', timerKey: tKey, startedWindow });
    saveState(appState);
    render();
    return;
  }

  if (block.isPrimaryHifz) {
    if (appState.primarySubStep < 2 && appState.primarySubStep < schedule.hifz.totalSteps - 1) {
      handleDawnStepPass();
      return;
    }
    const prevSubStep = appState.primarySubStep;
    const stepKey = `primary_hifz_step_${prevSubStep}`;
    const prevStepTimer = appState.blockTimers[stepKey] ? { ...appState.blockTimers[stepKey] } : null;
    delete appState.blockTimers[stepKey];

    const prevWinTimer = appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] ? { ...appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] } : null;
    clearPrimaryHifzTimers();
    if (!appState.completedBlocksToday.includes('primary_hifz')) appState.completedBlocksToday.push('primary_hifz');
    pushUndoAction({ type: 'substep_complete', label: 'HAFALAN SELESAI', prevSubStep, blockId: 'primary_hifz', timerKey: stepKey, timerRec: prevStepTimer, windowRec: prevWinTimer });
  } else {
    const prevTimer = appState.blockTimers[block.id] ? { ...appState.blockTimers[block.id] } : null;
    delete appState.blockTimers[block.id];
    if (!appState.completedBlocksToday.includes(block.id)) appState.completedBlocksToday.push(block.id);
    // [NON-HIFZ-MODE] Saat Mode Bacaan aktif, menyelesaikan blok Subuh memajukan Target Bacaan dan menyimpan prevSabaq untuk undo.
    let prevSabaqSnap = null;
    if (block.id === 'primary_hifz' && !appState.hifzEnabled) {
      const curSabaq = normalizeSabaqState(appState.sabaq);
      const curDesc = describeCurrentSabaqUnit(curSabaq);
      if (!curDesc.isCompleted) {
        prevSabaqSnap = curSabaq;
        appState.sabaq = normalizeSabaqState(curDesc.nextState());
      }
    }
    pushUndoAction({
      type: 'block',
      label: (block.id === 'primary_hifz' && !appState.hifzEnabled) ? 'BACAAN SELESAI' : 'SELESAI',
      blockId: block.id,
      timerRec: prevTimer,
      prevSabaq: prevSabaqSnap
    });
  }

  saveState(appState);
  render();
});

dom.gatePassBtn.addEventListener('click', () => handleGateDecision('passed'));

dom.gateFailBtn.addEventListener('click', () => handleGateDecision('sabaq_repeat'));

dom.undoBtn.addEventListener('click', () => {
  if (!Array.isArray(appState.undoStack) || appState.undoStack.length === 0) return;
  const act = appState.undoStack.pop();
  if (!act) return;

  if (act.type === 'start_timer') {
    delete appState.blockTimers[act.timerKey];
    if (act.startedWindow) delete appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY];
  } else if (act.type === 'reset_timer') {
    if (act.timerRec) appState.blockTimers[act.timerKey] = act.timerRec;
    if (act.windowRec) appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] = act.windowRec;
  } else if (act.type === 'substep') {
    appState.primarySubStep = act.prevSubStep;
    if (act.prevManzilFailed !== undefined) appState.manzilFailedToday = act.prevManzilFailed;
    if (act.prevSabqiFailed !== undefined) appState.sabqiFailedToday = act.prevSabqiFailed;
    if (act.prevManzilDawnPassed !== undefined) appState.manzilDawnPassedToday = act.prevManzilDawnPassed;
    if (act.prevSabqiDawnPassed !== undefined) appState.sabqiDawnPassedToday = act.prevSabqiDawnPassed;
    if (act.timerRec && act.timerKey) appState.blockTimers[act.timerKey] = act.timerRec;
    const hasStartTimerInStack = appState.undoStack.some((item) => item.type === 'start_timer' && item.startedWindow);
    if (act.prevSubStep === 0 && !hasStartTimerInStack) delete appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY];
  } else if (act.type === 'substep_complete') {
    appState.primarySubStep = act.prevSubStep;
    if (act.prevSabqiFailed !== undefined) appState.sabqiFailedToday = act.prevSabqiFailed;
    if (act.prevSabqiDawnPassed !== undefined) appState.sabqiDawnPassedToday = act.prevSabqiDawnPassed;
    appState.completedBlocksToday = appState.completedBlocksToday.filter((id) => id !== act.blockId);
    if (act.timerRec && act.timerKey) appState.blockTimers[act.timerKey] = act.timerRec;
    if (act.windowRec) appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] = act.windowRec;
  } else if (act.type === 'block') {
    appState.completedBlocksToday = appState.completedBlocksToday.filter((id) => id !== act.blockId);
    if (act.timerRec) appState.blockTimers[act.blockId] = act.timerRec;
    if (act.prevSabaq) appState.sabaq = normalizeSabaqState(act.prevSabaq);
    if (act.prevManzilMaghribPassed !== undefined) appState.manzilMaghribPassedToday = act.prevManzilMaghribPassed;
  } else if (act.type === 'gate') {
    if (act.prevPhase !== undefined) appState.hifzPhase = act.prevPhase;
    if (act.prevSubStep !== undefined) appState.primarySubStep = act.prevSubStep;
    appState.phaseDay = act.prevDay;
    if (act.prevSabaq) appState.sabaq = normalizeSabaqState(act.prevSabaq);
    if (act.prevHistory) appState.sabqiHistory = act.prevHistory;
    if (act.prevConservedSpans) appState.conservedPartialSpans = act.prevConservedSpans;
    if (act.prevPriorJuzList !== undefined) appState.priorJuzList = [...act.prevPriorJuzList];
    if (act.prevFrozen !== undefined) appState.sabaqFrozen = act.prevFrozen;
    if (act.prevFrozenForNextDay !== undefined) appState.sabaqFrozenForNextDay = act.prevFrozenForNextDay;
    if (act.prevFrozenExternal !== undefined) appState.sabaqFrozenExternal = act.prevFrozenExternal;
    if (act.prevManualFrozen !== undefined) appState.sabaqManualFrozen = act.prevManualFrozen;
    if (act.prevManzilFailed !== undefined) appState.manzilFailedToday = act.prevManzilFailed;
    if (act.prevSabqiFailed !== undefined) appState.sabqiFailedToday = act.prevSabqiFailed;
    if (act.prevManzilDawnPassed !== undefined) appState.manzilDawnPassedToday = act.prevManzilDawnPassed;
    if (act.prevManzilMaghribPassed !== undefined) appState.manzilMaghribPassedToday = act.prevManzilMaghribPassed;
    if (act.prevSabqiDawnPassed !== undefined) appState.sabqiDawnPassedToday = act.prevSabqiDawnPassed;
    appState.gateResultToday = act.prevGateResult !== undefined ? act.prevGateResult : null;
    appState.gateAdvancedDate = act.prevGateAdvancedDate !== undefined ? act.prevGateAdvancedDate : null;
    if (act.prevHVNextJuz !== undefined) appState.hvNextJuz = act.prevHVNextJuz;
    if (act.prevLVManzilPage !== undefined) appState.lvManzilPage = act.prevLVManzilPage;
    if (act.addedBlock) appState.completedBlocksToday = appState.completedBlocksToday.filter((id) => id !== 'presleep_gate');
  } else if (act.type === 'sabqi_freeze'|| act.type === 'manzil_freeze'|| act.type === 'sabqi_repeat_complete'|| act.type === 'manzil_maghrib_repeat') {
    if (act.blockId) appState.completedBlocksToday = appState.completedBlocksToday.filter((id) => id !== act.blockId);
    if (act.prevFrozen !== undefined) appState.sabaqFrozen = act.prevFrozen;
    if (act.prevFrozenForNextDay !== undefined) appState.sabaqFrozenForNextDay = act.prevFrozenForNextDay;
    if (act.prevFrozenExternal !== undefined) appState.sabaqFrozenExternal = act.prevFrozenExternal;
    if (act.prevManualFrozen !== undefined) appState.sabaqManualFrozen = act.prevManualFrozen;
    if (act.prevManzilFailed !== undefined) appState.manzilFailedToday = act.prevManzilFailed;
    if (act.prevSabqiFailed !== undefined) appState.sabqiFailedToday = act.prevSabqiFailed;
    if (act.prevManzilDawnPassed !== undefined) appState.manzilDawnPassedToday = act.prevManzilDawnPassed;
    if (act.prevManzilMaghribPassed !== undefined) appState.manzilMaghribPassedToday = act.prevManzilMaghribPassed;
    if (act.prevSabqiDawnPassed !== undefined) appState.sabqiDawnPassedToday = act.prevSabqiDawnPassed;
    if (act.prevSubStep !== undefined) appState.primarySubStep = act.prevSubStep;
    if (act.timerKey && act.timerRec) appState.blockTimers[act.timerKey] = act.timerRec;
    if (act.windowRec) appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] = act.windowRec;
    if (act.prevStep0Timer) appState.blockTimers.primary_hifz_step_0 = act.prevStep0Timer;
    else if (act.hadStep0Timer === false) delete appState.blockTimers.primary_hifz_step_0;
    if (act.prevStep1Timer) appState.blockTimers.primary_hifz_step_1 = act.prevStep1Timer;
    else if (act.hadStep1Timer === false) delete appState.blockTimers.primary_hifz_step_1;
    if (act.prevStep2Timer) appState.blockTimers.primary_hifz_step_2 = act.prevStep2Timer;
    else if (act.type === 'manzil_freeze') delete appState.blockTimers.primary_hifz_step_2;
  }

  saveState(appState);
  syncSettingsDrawerUI();
  render();
});

// [UI-SCHED-BANNER-CLICK] Mengetuk #scheduleWarnBanner langsung membuka tab Jadwal untuk pemeriksaan cepat.
if (dom.scheduleWarnBanner) {
  dom.scheduleWarnBanner.addEventListener('click', () => openSettingsDrawer('schedule'));
}

if (dom.openScheduleSheetBtn) {
  let handleStartY = null;
  dom.openScheduleSheetBtn.addEventListener('click', () => openSettingsDrawer('schedule'));
  dom.openScheduleSheetBtn.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches[0]) handleStartY = e.touches[0].clientY;
  }, { passive: true });
  dom.openScheduleSheetBtn.addEventListener('touchend', (e) => {
    if (handleStartY === null || !e.changedTouches || !e.changedTouches[0]) return;
    const deltaY = handleStartY - e.changedTouches[0].clientY;
    handleStartY = null;
    if (deltaY > 28) openSettingsDrawer('schedule');
  }, { passive: true });
}

if (dom.sheetDragZone && dom.settingsSheetModal) {
  let dragStartY = null;
  let dragCurrentY = 0;
  dom.sheetDragZone.addEventListener('touchstart', (e) => {
    if (!e.touches || !e.touches[0]) return;
    dragStartY = e.touches[0].clientY;
    dragCurrentY = 0;
    dom.settingsSheetModal.style.transition = 'none';
  }, { passive: true });
  dom.sheetDragZone.addEventListener('touchmove', (e) => {
    if (dragStartY === null || !e.touches || !e.touches[0]) return;
    dragCurrentY = Math.max(0, e.touches[0].clientY - dragStartY);
    dom.settingsSheetModal.style.transform = `translateY(${dragCurrentY}px)`;
  }, { passive: true });
  dom.sheetDragZone.addEventListener('touchend', () => {
    if (dragStartY === null) return;
    dom.settingsSheetModal.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
    if (dragCurrentY > 95) closeSettingsDrawer();
    else dom.settingsSheetModal.style.transform = 'translateY(0px)';
    dragStartY = null;
    dragCurrentY = 0;
  }, { passive: true });
}

dom.closeSettingsBtn.addEventListener('click', (e) => { e.stopPropagation(); closeSettingsDrawer(); });

dom.settingsOverlay.addEventListener('click', (e) => { if (e.target === dom.settingsOverlay) closeSettingsDrawer(); });

dom.confirmDeleteCancelBtn.addEventListener('click', closeDeleteConfirmModal);

dom.confirmDeleteOverlay.addEventListener('click', (e) => { if (e.target === dom.confirmDeleteOverlay) closeDeleteConfirmModal(); });

dom.confirmDeleteOkBtn.addEventListener('click', () => {
  const targetId = pendingDeleteRoutineId;
  closeDeleteConfirmModal();
  if (!targetId) return;
  deleteCustomRoutineById(targetId);
});

if (dom.confirmJuzSwitchCancelBtn) dom.confirmJuzSwitchCancelBtn.addEventListener('click', () => closeJuzSwitchConfirmModal(true));

if (dom.confirmJuzSwitchOverlay) {
  dom.confirmJuzSwitchOverlay.addEventListener('click', (e) => {
    if (e.target === dom.confirmJuzSwitchOverlay) closeJuzSwitchConfirmModal(true);
  });
}

if (dom.confirmJuzSwitchOkBtn) {
  dom.confirmJuzSwitchOkBtn.addEventListener('click', () => {
    const pending = pendingJuzSwitch;
    closeJuzSwitchConfirmModal(false);
    if (!pending) return;
    const preset = getSabaqJuzPresetPatch(pending.nextJuz);
    updateDetachedSabaq(preset, true, pending.nextJuz ? `TARGET JUZ ${pending.nextJuz} DIPILIH` : 'TARGET SELURUH MUSHAF DIPILIH', true);
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const customSelectPop = document.getElementById('customSelectPopover');
    if (customSelectPop && !customSelectPop.classList.contains('hidden')) { closeCustomSelectPopover(); return; }
    if (dom.priorJuzPopover && !dom.priorJuzPopover.classList.contains('hidden')) { closePriorJuzPopover(); return; }
    if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')) { closeQuranSearchOverlay(); return; }
    if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) { closeQuranReader(); return; }
    if (dom.confirmJuzSwitchOverlay && !dom.confirmJuzSwitchOverlay.classList.contains('hidden')) { closeJuzSwitchConfirmModal(true); return; }
    if (dom.confirmDeleteOverlay && !dom.confirmDeleteOverlay.classList.contains('hidden')) { closeDeleteConfirmModal(); return; }
    const unifiedEditorOverlay = document.getElementById('unifiedBlockEditorOverlay');
    if (unifiedEditorOverlay && !unifiedEditorOverlay.classList.contains('hidden')) { closeUnifiedBlockEditor(); return; }
    if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) closeSettingsDrawer();
  }
});

document.querySelectorAll('.cat-tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setSettingsCategory(btn.dataset.scat));
});

dom.btnShowSabqiList.addEventListener('click', () => { setActiveHifzListTabState('sabqi'); syncSettingsDrawerUI(); });

dom.btnShowManzilList.addEventListener('click', () => { setActiveHifzListTabState('manzil'); syncSettingsDrawerUI(); });

if (dom.sabaqDropdownToggleBtn) {
  dom.sabaqDropdownToggleBtn.addEventListener('click', () => setHifzAccordion('sabaq', !sabaqAccordionOpen));
}

if (dom.manzilDropdownToggleBtn) {
  dom.manzilDropdownToggleBtn.addEventListener('click', () => setHifzAccordion('manzil', !manzilAccordionOpen));
}

(function populatePriorJuzCheckboxes() {
  if (!dom.priorJuzCheckboxList) return;
  for (let j = 1; j <= 30; j += 1) {
    const lbl = document.createElement('label');
    lbl.className = 'prior-juz-check-item';
    lbl.setAttribute('for', `priorJuzCheckbox_${j}`);

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.setAttribute('type', 'checkbox');
    cb.id = `priorJuzCheckbox_${j}`;
    cb.setAttribute('id', `priorJuzCheckbox_${j}`);
    cb.className = 'prior-juz-cb';
    cb.value = String(j);
    cb.addEventListener('change', () => {
      const picked = priorJuzCheckboxEls.filter((el) => el.checked).map((el) => Number(el.value));
      applyPriorJuzList(picked, false);
    });

    const txt = document.createElement('span');
    txt.className = 'prior-juz-cb-text';
    txt.textContent = `Juz ${j}`;

    lbl.appendChild(cb);
    lbl.appendChild(txt);
    dom.priorJuzCheckboxList.appendChild(lbl);
    priorJuzCheckboxEls.push(cb);
  }
  if (dom.priorJuzDropdownBtn) {
    dom.priorJuzDropdownBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openPriorJuzPopover();
    });
  }
  if (dom.priorJuzSelectAllBtn) {
    dom.priorJuzSelectAllBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      applyPriorJuzList(Array.from({ length: 30 }, (_, idx) => idx + 1), false);
    });
  }
  if (dom.priorJuzClearAllBtn) {
    dom.priorJuzClearAllBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      applyPriorJuzList([], false);
    });
  }
  syncPriorJuzCheckboxesUI();
})();

dom.decDayBtn.addEventListener('click', () => {
  const p = resolveAutoHifzPhase(appState.sabaq, appState.sabqiHistory);
  if (p === 3) {
    shiftLowVolumeManzilCursor(-1);
    const lvCtx = getLVManzilContext();
    const slice = getLVManzilSlice(lvCtx, appState.lvManzilPage);
    appState.phaseDay = slice.passNo;
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    showDrawerToast(slice.startPage ? `MANZIL PUTARAN ${slice.passNo}/${slice.cycleDays} · HALAMAN ${appState.lvManzilPage}` : 'MANZIL HARI 1/1');
    return;
  }
  const hvc = getHVContext();
  const cur = appState.hvNextJuz || getHighVolumeDailyRange(appState.phaseDay, hvPace(), hvc.grad, null, hvc.partial, 0, hvc.priorList, hvc.targetRange, hvc.conservedMap, hvc.sabqiPages).firstJuz;
  appState.hvNextJuz = getHighVolumePrevCursor(hvPace(), hvc.grad, cur, hvc.partial, hvc.priorList, hvc.targetRange, hvc.conservedMap, hvc.sabqiPages);
  appState.phaseDay = Math.max(1, appState.phaseDay - 1);
  saveState(appState);
  syncSettingsDrawerUI();
  render();
  showDrawerToast(appState.hvNextJuz ? `MANZIL · JUZ ${appState.hvNextJuz}` : 'MANZIL HARI 1/1');
});

dom.incDayBtn.addEventListener('click', () => {
  const p = resolveAutoHifzPhase(appState.sabaq, appState.sabqiHistory);
  if (p === 3) {
    advanceLowVolumeManzilCursor();
    const lvCtx = getLVManzilContext();
    const slice = getLVManzilSlice(lvCtx, appState.lvManzilPage);
    appState.phaseDay = slice.passNo;
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    showDrawerToast(slice.startPage ? `MANZIL PUTARAN ${slice.passNo}/${slice.cycleDays} · HALAMAN ${appState.lvManzilPage}` : 'MANZIL HARI 1/1');
    return;
  }
  const hvc = getHVContext();
  const roster = getHighVolumeMemorizedJuzList(hvc.grad, hvc.partial, hvc.priorList, hvc.targetRange, hvc.conservedMap, hvc.sabqiPages);
  if (roster.length === 0) {
    appState.phaseDay = 1;
    appState.hvNextJuz = null;
  } else {
    advanceHighVolumeManzilCursor();
    appState.phaseDay += 1;
  }
  saveState(appState);
  syncSettingsDrawerUI();
  render();
  showDrawerToast(appState.hvNextJuz ? `MANZIL · JUZ ${appState.hvNextJuz}` : 'MANZIL HARI 1/1');
});

dom.settingsPhaseDayInput.addEventListener('change', () => setManzilDayDirect(dom.settingsPhaseDayInput.value));

document.querySelectorAll('.smode-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const newMode = btn.getAttribute('data-smode');
    const cur = normalizeSabaqState(appState.sabaq);
    const modePrefix = appState.hifzEnabled ? 'MODE SABAQ' : 'MODE BACAAN';
    updateDetachedSabaq(computeModeSwitchPatch(cur, newMode), false, `${modePrefix}: ${newMode.replace('_', ' ').toUpperCase()}`);
  });
});

dom.selSabaqTargetJuz.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  const juz = Number(dom.selSabaqTargetJuz.value) || 0;
  const validSabqi = getValidSabqiHistory(appState.sabqiHistory, cur);
  // [FIX-BACAAN-JUZ-MODAL] Modal peringatan antrean Sabqi hanya relevan pada Mode Hafalan.
  if (appState.hifzEnabled && cur.targetJuz > 0 && juz !== cur.targetJuz && validSabqi.length > 0) {
    openJuzSwitchConfirmModal(cur, juz, validSabqi.length);
    return;
  }
  const preset = getSabaqJuzPresetPatch(juz);
  updateDetachedSabaq(preset, true, juz ? `TARGET JUZ ${juz} DIPILIH` : 'TARGET SELURUH MUSHAF DIPILIH', true);
});

dom.inpSabaqRangeStart.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  let start = Math.round(Number(dom.inpSabaqRangeStart.value));
  if (!Number.isFinite(start)) start = cur.rangeStartPage;
  start = Math.max(1, Math.min(cur.rangeEndPage, start));
  if (start === cur.rangeStartPage) { syncSettingsDrawerUI(); return; }
  const patch = getCustomPageRangePatch(start, cur.rangeEndPage);
  patch.rangeEndPage = cur.rangeEndPage;
  patch.targetEndSurahNum = cur.targetEndSurahNum;
  patch.targetEndAyah = cur.targetEndAyah;
  const keepProgress = cur.currentPage >= start && !cur.sabaqCompleted && !(cur.targetCompleted && start < cur.rangeStartPage);
  if (keepProgress) {
    patch.currentPage = cur.currentPage;
    patch.surahNum = cur.surahNum;
    patch.startAyah = cur.startAyah;
    patch.subSlot = cur.subSlot;
    patch.targetCompleted = cur.targetCompleted;
  }
  updateDetachedSabaq(patch, !keepProgress, `TARGET MULAI HALAMAN ${start}`, !keepProgress);
});

dom.inpSabaqRangeEnd.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  let end = Math.round(Number(dom.inpSabaqRangeEnd.value));
  if (!Number.isFinite(end)) end = cur.rangeEndPage;
  end = Math.max(cur.rangeStartPage, Math.min(604, end));
  if (end === cur.rangeEndPage) { syncSettingsDrawerUI(); return; }
  const patch = getCustomPageRangePatch(cur.rangeStartPage, end);
  patch.targetStartSurahNum = cur.targetStartSurahNum;
  patch.targetStartAyah = cur.targetStartAyah;
  const clamped = cur.currentPage > end;
  if (clamped) {
    const edgeRef = getPageEdgeAyah(end, 'start');
    patch.currentPage = end;
    patch.surahNum = edgeRef.s;
    patch.startAyah = edgeRef.a;
    patch.subSlot = 0;
  } else {
    patch.currentPage = cur.currentPage;
    patch.surahNum = cur.surahNum;
    patch.startAyah = cur.startAyah;
    patch.subSlot = cur.subSlot;
  }
  const expandedCompleted = cur.targetCompleted && !cur.sabaqCompleted && end > cur.rangeEndPage;
  if (expandedCompleted) {
    // [FIX-RANGE-EXPAND-AYAH] Pada mode ayat, lanjutkan tepat 1 ayat sesudah batas akhir sebelumnya
    // agar tidak melewatkan sisa ayat di halaman tengah maupun mengulang ayat awal halaman bersama (mis. 3:92).
    if (cur.mode === 'ayah') {
      const endSurahObj = getSurahByNumber(cur.targetEndSurahNum);
      const nextAy = cur.targetEndAyah < endSurahObj.ayahs
        ? { s: cur.targetEndSurahNum, a: cur.targetEndAyah + 1 }
        : (cur.targetEndSurahNum < 114 ? { s: cur.targetEndSurahNum + 1, a: 1 } : { s: 114, a: 6 });
      patch.surahNum = nextAy.s;
      patch.startAyah = nextAy.a;
      patch.currentPage = Math.max(cur.rangeStartPage, Math.min(end, estimatePageForSurahAyah(nextAy.s, nextAy.a)));
    } else {
      const resumePg = Math.min(end, cur.currentPage + 1);
      const resumeRef = getPageEdgeAyah(resumePg, 'start');
      patch.currentPage = resumePg;
      patch.surahNum = resumeRef.s;
      patch.startAyah = resumeRef.a;
    }
    patch.subSlot = 0;
  }
  const unchangedEnd = end === cur.rangeEndPage;
  patch.sabaqCompleted = Boolean(cur.sabaqCompleted && unchangedEnd);
  patch.targetCompleted = Boolean(cur.targetCompleted && !cur.sabaqCompleted && unchangedEnd);
  updateDetachedSabaq(patch, clamped, `TARGET SAMPAI HALAMAN ${end}`, false);
});

dom.inpSabaqPage.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  let pg = Math.round(Number(dom.inpSabaqPage.value));
  if (!Number.isFinite(pg)) pg = cur.currentPage;
  pg = Math.max(cur.rangeStartPage, Math.min(cur.rangeEndPage, pg));
  const changedPage = pg !== cur.currentPage;
  const edgeRef = changedPage ? getPageEdgeAyah(pg, 'start') : { s: cur.surahNum, a: cur.startAyah };
  const pagePrefix = appState.hifzEnabled ? 'HALAMAN SABAQ' : 'HALAMAN BACAAN';
  updateDetachedSabaq({
    currentPage: pg,
    subSlot: changedPage ? 0 : cur.subSlot,
    surahNum: edgeRef.s,
    startAyah: edgeRef.a,
    sabaqCompleted: false,
    targetCompleted: false
  }, true, `${pagePrefix} ${pg} DIATUR`);
});

document.querySelectorAll('.sslot-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const slot = Number(btn.getAttribute('data-sslot')) || 0;
    const posLabel = appState.hifzEnabled ? 'POSISI SABAQ DIPERBARUI' : 'POSISI BACAAN DIPERBARUI';
    updateDetachedSabaq({ subSlot: slot, sabaqCompleted: false, targetCompleted: false }, true, posLabel);
  });
});

dom.inpSabaqPagesPerDay.addEventListener('change', () => {
  let n = Math.round(Number(dom.inpSabaqPagesPerDay.value));
  if (!Number.isFinite(n) || n < 1) n = 1;
  if (n > 20) n = 20;
  updateDetachedSabaq({ pagesPerDay: n }, false, `TARGET: ${n} HALAMAN/HARI`);
});

dom.selSabaqSurah.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  const sNum = Number(dom.selSabaqSurah.value) || 1;
  if (sNum > cur.targetEndSurahNum || (sNum === cur.targetEndSurahNum && 1 > cur.targetEndAyah)) {
    showDrawerToast('SURAH MULAI HARUS SEBELUM SURAH AKHIR TARGET');
    syncSettingsDrawerUI();
    return;
  }
  const estPg = estimatePageForSurahAyah(sNum, 1);
  const inTarget = sNum > cur.targetStartSurahNum || (sNum === cur.targetStartSurahNum && 1 >= cur.targetStartAyah);
  const patch = {
    surahNum: sNum,
    startAyah: 1,
    targetStartSurahNum: inTarget ? cur.targetStartSurahNum : sNum,
    targetStartAyah: inTarget ? cur.targetStartAyah : 1,
    targetJuz: inTarget ? cur.targetJuz : 0,
    rangeStartPage: inTarget ? cur.rangeStartPage : Math.max(1, Math.min(cur.rangeEndPage, estPg)),
    currentPage: Math.max(inTarget ? cur.rangeStartPage : 1, Math.min(cur.rangeEndPage, estPg)),
    sabaqCompleted: false,
    targetCompleted: false
  };
  updateDetachedSabaq(patch, true, `${getSurahByNumber(sNum).name.toUpperCase()} DIPILIH`, !inTarget);
});

dom.inpSabaqStartAyah.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  const maxA = getSurahByNumber(cur.surahNum).ayahs;
  let a = Math.round(Number(dom.inpSabaqStartAyah.value));
  if (!Number.isFinite(a) || a < 1) a = 1;
  if (a > maxA) a = maxA;
  if (cur.surahNum > cur.targetEndSurahNum || (cur.surahNum === cur.targetEndSurahNum && a > cur.targetEndAyah)) {
    showDrawerToast('AYAT MULAI HARUS SEBELUM AYAT AKHIR TARGET');
    syncSettingsDrawerUI();
    return;
  }
  const estPg = estimatePageForSurahAyah(cur.surahNum, a);
  const inTarget = cur.surahNum > cur.targetStartSurahNum || (cur.surahNum === cur.targetStartSurahNum && a >= cur.targetStartAyah);
  const patch = {
    startAyah: a,
    targetStartSurahNum: inTarget ? cur.targetStartSurahNum : cur.surahNum,
    targetStartAyah: inTarget ? cur.targetStartAyah : a,
    targetJuz: inTarget ? cur.targetJuz : 0,
    rangeStartPage: inTarget ? cur.rangeStartPage : Math.max(1, Math.min(cur.rangeEndPage, estPg)),
    currentPage: Math.max(inTarget ? cur.rangeStartPage : 1, Math.min(cur.rangeEndPage, estPg)),
    sabaqCompleted: false,
    targetCompleted: false
  };
  updateDetachedSabaq(patch, true, `AYAT MULAI ${a} DIATUR`, !inTarget);
});

dom.selSabaqEndSurah.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  const endSurah = Number(dom.selSabaqEndSurah.value) || 114;
  const maxAyah = getSurahByNumber(endSurah).ayahs;
  const endAyah = endSurah === cur.targetEndSurahNum ? Math.min(cur.targetEndAyah, maxAyah) : maxAyah;
  const beforeStart = endSurah < cur.targetStartSurahNum || (endSurah === cur.targetStartSurahNum && endAyah < cur.targetStartAyah);
  const beforeCur = cur.mode === 'ayah' && (endSurah < cur.surahNum || (endSurah === cur.surahNum && endAyah < cur.startAyah));
  if (beforeStart || beforeCur) {
    showDrawerToast('SURAH AKHIR HARUS SETELAH POSISI SAAT INI');
    syncSettingsDrawerUI();
    return;
  }
  const endPage = estimatePageForSurahAyah(endSurah, endAyah);
  const unchangedEnd = endSurah === cur.targetEndSurahNum && endAyah === cur.targetEndAyah;
  const patch = {
    targetEndSurahNum: endSurah,
    targetEndAyah: endAyah,
    targetJuz: unchangedEnd ? cur.targetJuz : 0,
    rangeEndPage: unchangedEnd ? cur.rangeEndPage : Math.max(cur.rangeStartPage, endPage),
    sabaqCompleted: Boolean(cur.sabaqCompleted && unchangedEnd),
    targetCompleted: Boolean(cur.targetCompleted && !cur.sabaqCompleted && unchangedEnd)
  };
  const expandedDone = cur.targetCompleted && !cur.sabaqCompleted
    && (endSurah > cur.targetEndSurahNum || (endSurah === cur.targetEndSurahNum && endAyah > cur.targetEndAyah));
  if (expandedDone) {
    const sPrev = getSurahByNumber(cur.targetEndSurahNum);
    const nxt = cur.targetEndAyah < sPrev.ayahs
      ? { s: cur.targetEndSurahNum, a: cur.targetEndAyah + 1 }
      : (cur.targetEndSurahNum < 114 ? { s: cur.targetEndSurahNum + 1, a: 1 } : null);
    if (nxt) {
      patch.surahNum = nxt.s;
      patch.startAyah = nxt.a;
      patch.currentPage = estimatePageForSurahAyah(nxt.s, nxt.a);
    }
  }
  updateDetachedSabaq(patch, false, `TARGET AKHIR ${getSurahByNumber(endSurah).name.toUpperCase()} DIATUR`, false);
});

dom.inpSabaqEndAyah.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  const maxAyah = getSurahByNumber(cur.targetEndSurahNum).ayahs;
  let endAyah = Math.round(Number(dom.inpSabaqEndAyah.value));
  if (!Number.isFinite(endAyah) || endAyah < 1) endAyah = 1;
  endAyah = Math.min(maxAyah, endAyah);
  const beforeStart = cur.targetEndSurahNum < cur.targetStartSurahNum|| (cur.targetEndSurahNum === cur.targetStartSurahNum && endAyah < cur.targetStartAyah);
  const beforeCur = cur.mode === 'ayah' && (cur.targetEndSurahNum < cur.surahNum|| (cur.targetEndSurahNum === cur.surahNum && endAyah < cur.startAyah));
  if (beforeStart || beforeCur) {
    showDrawerToast('AYAT AKHIR HARUS SETELAH POSISI SAAT INI');
    syncSettingsDrawerUI();
    return;
  }
  const endPage = estimatePageForSurahAyah(cur.targetEndSurahNum, endAyah);
  const unchangedEnd = endAyah === cur.targetEndAyah;
  const patch = {
    targetEndAyah: endAyah,
    targetJuz: unchangedEnd ? cur.targetJuz : 0,
    rangeEndPage: unchangedEnd ? cur.rangeEndPage : Math.max(cur.rangeStartPage, endPage),
    sabaqCompleted: Boolean(cur.sabaqCompleted && unchangedEnd),
    targetCompleted: Boolean(cur.targetCompleted && !cur.sabaqCompleted && unchangedEnd)
  };
  if (cur.targetCompleted && !cur.sabaqCompleted && endAyah > cur.targetEndAyah) {
    const sPrev = getSurahByNumber(cur.targetEndSurahNum);
    const nxt = cur.targetEndAyah < sPrev.ayahs
      ? { s: cur.targetEndSurahNum, a: cur.targetEndAyah + 1 }
      : (cur.targetEndSurahNum < 114 ? { s: cur.targetEndSurahNum + 1, a: 1 } : null);
    if (nxt) {
      patch.surahNum = nxt.s;
      patch.startAyah = nxt.a;
      patch.currentPage = estimatePageForSurahAyah(nxt.s, nxt.a);
    }
  }
  updateDetachedSabaq(patch, false, `AYAT AKHIR ${endAyah} DIATUR`, false);
});

dom.inpSabaqAyahsPerDay.addEventListener('change', () => {
  let n = Math.round(Number(dom.inpSabaqAyahsPerDay.value));
  if (!Number.isFinite(n) || n < 1) n = 1;
  if (n > 150) n = 150;
  updateDetachedSabaq({ ayahsPerDay: n }, false, `TARGET: ${n} AYAT/HARI`);
});

dom.inpSabaqApproxPage.addEventListener('change', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  let pg = Math.round(Number(dom.inpSabaqApproxPage.value));
  if (!Number.isFinite(pg)) pg = cur.currentPage;
  pg = Math.max(cur.rangeStartPage, Math.min(cur.rangeEndPage, pg));
  if (cur.mode === 'ayah') {
    const onPage = getAyahsOnPage(pg);
    if (onPage.length > 0) {
      const clamped = onPage.filter((x) =>
        (x.s > cur.targetStartSurahNum || (x.s === cur.targetStartSurahNum && x.a >= cur.targetStartAyah))
        && (x.s < cur.targetEndSurahNum || (x.s === cur.targetEndSurahNum && x.a <= cur.targetEndAyah))
      );
      const pick = clamped.length
        ? clamped[0]
        : (pg <= estimatePageForSurahAyah(cur.targetStartSurahNum, cur.targetStartAyah)
            ? { s: cur.targetStartSurahNum, a: cur.targetStartAyah }
            : { s: cur.targetEndSurahNum, a: cur.targetEndAyah });
      updateDetachedSabaq({ surahNum: pick.s, startAyah: pick.a, currentPage: pg, sabaqCompleted: false, targetCompleted: false }, true, `HALAMAN PERKIRAAN ${pg} DIATUR`);
      return;
    }
  }
  updateDetachedSabaq({ currentPage: pg, sabaqCompleted: false, targetCompleted: false }, true, `HALAMAN PERKIRAAN ${pg} DIATUR`);
});

dom.toggleSundaySabaqBtn.addEventListener('click', () => {
  const cur = normalizeSabaqState(appState.sabaq);
  const nextSun = !cur.sundayNewSabaq;
  updateDetachedSabaq({ sundayNewSabaq: nextSun }, false, nextSun ? 'MINGGU: SABAQ BARU AKTIF' : 'MINGGU: EVALUASI SAJA');
});

const hifzModeToggleBtnEl = document.getElementById('hifzModeToggleBtn');

if (hifzModeToggleBtnEl) {
  hifzModeToggleBtnEl.addEventListener('click', () => {
    const nextEnabled = !appState.hifzEnabled;
    appState.hifzEnabled = nextEnabled;
    appState.primarySubStep = 0;
    // [FIX-MODE-SWITCH-UNDO] Kosongkan undoStack saat berganti Mode Bacaan <-> Mode Hafalan agar aksi mode lama tidak dapat di-undo di mode baru.
    appState.undoStack = [];
    clearPrimaryHifzTimers();
    if (appState.blockTimers && appState.blockTimers.primary_hifz) delete appState.blockTimers.primary_hifz;
    if (!nextEnabled) {
      appState.gateResultToday = null;
      appState.sabaqFrozen = false;
      appState.sabaqFrozenForNextDay = false;
      appState.sabaqFrozenExternal = false;
      appState.sabaqManualFrozen = false;
      appState.manzilFailedToday = false;
      appState.sabqiFailedToday = false;
      appState.manzilDawnPassedToday = false;
      appState.manzilMaghribPassedToday = false;
      appState.sabqiDawnPassedToday = false;
    } else if (!appState.manzilDawnPassedToday && !appState.sabqiDawnPassedToday
        && !appState.manzilFailedToday && !appState.sabqiFailedToday) {
      // [FIX-BACAAN-TO-HIFZ-UNLOCK] Jika Bacaan Subuh sudah ditandai selesai sebelum pengguna beralih ke Mode Hafalan
      // pada hari yang sama, buka kembali sesi Subuh agar Manzil, Sabqi & Sabaq hari itu tetap dapat dijalankan.
      if (Array.isArray(appState.completedBlocksToday)) {
        appState.completedBlocksToday = appState.completedBlocksToday.filter(
          (id) => id !== 'primary_hifz' && id !== 'lv_maghrib_manzil' && id !== 'hv_maghrib_manzil'
        );
      }
      if (appState.blockTimers) {
        delete appState.blockTimers.primary_hifz;
        delete appState.blockTimers.lv_maghrib_manzil;
        delete appState.blockTimers.hv_maghrib_manzil;
      }
    }
    syncManzilAndConservedState(appState, { syncConserved: false });
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    showDrawerToast(nextEnabled ? 'MODE HAFALAN': 'MODE BACAAN');
  });
}

if (dom.sabaqFreezeToggleBtn) {
  dom.sabaqFreezeToggleBtn.addEventListener('click', () => applySabqiFreezeToggle(!appState.sabaqFrozen));
}

dom.lvMaghribToggle.addEventListener('click', () => {
  const nextMag = !appState.lvMaghribEnabled;
  appState.lvMaghribEnabled = nextMag;
  if (!nextMag) appState.lvPace = 10;
  const lvCtx = getLVManzilContext();
  appState.lvManzilPage = alignLVManzilCursor(lvCtx, appState.lvManzilPage);
  const slice = getLVManzilSlice(lvCtx, appState.lvManzilPage);
  appState.phaseDay = slice.passNo;
  saveState(appState);
  syncSettingsDrawerUI();
  render();
  showDrawerToast(nextMag ? 'MANZIL MAGHRIB AKTIF' : 'MANZIL MAGHRIB NONAKTIF');
});

document.querySelectorAll('.lvpace-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextPace = Number(btn.getAttribute('data-lvpace')) === 20 ? 20 : 10;
    if (nextPace === 20 && !appState.lvMaghribEnabled) { showDrawerToast('AKTIFKAN MANZIL MAGHRIB UNTUK 20 HALAMAN/HARI'); return; }
    appState.lvPace = nextPace;
    const lvCtx = getLVManzilContext();
    if (lvCtx.pool.length > 0) {
      const curIdx = resolveLVManzilIndex(lvCtx, appState.lvManzilPage);
      appState.lvManzilPage = lvCtx.pool[Math.floor(curIdx / nextPace) * nextPace];
    }
    const slice = getLVManzilSlice(lvCtx, appState.lvManzilPage);
    appState.phaseDay = slice.passNo;
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    showDrawerToast(`TARGET MANZIL < 7 JUZ: ${nextPace} HALAMAN/HARI`);
  });
});

dom.hvMaghribToggle.addEventListener('click', () => {
  if (hvPace() === 2) { showDrawerToast('2 JUZ/HARI MEWAJIBKAN MANZIL MAGHRIB'); return; }
  appState.HighVolumeMaghribOn = !appState.HighVolumeMaghribOn;
  saveState(appState);
  syncSettingsDrawerUI();
  render();
  showDrawerToast(appState.HighVolumeMaghribOn ? 'MANZIL MAGHRIB (> 7 JUZ) AKTIF' : 'MANZIL MAGHRIB NONAKTIF');
});

document.querySelectorAll('.hvpace-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const pace = Number(btn.getAttribute('data-hvpace')) === 2 ? 2 : 1;
    appState.HighVolumeJuzPerDay = pace;
    if (pace === 2) appState.HighVolumeMaghribOn = true;
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    showDrawerToast(`TARGET > 7 JUZ: ${pace} JUZ/HARI`);
  });
});

document.querySelectorAll('.psrc-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const prevSource = appState.prayerSource;
    appState.prayerSource = btn.getAttribute('data-psrc');
    if (appState.prayerSource !== 'gps') cancelPendingGpsRequest();
    saveState(appState);
    syncSettingsDrawerUI({ activeOnly: true });
    render();
    showDrawerToast(`SUMBER SHALAT: ${appState.prayerSource.toUpperCase()}`);
    if (appState.prayerSource === 'gps' && prevSource !== 'gps' && window.RutinitasAndroid) {
      requestGpsLocation({ silent: false });
    }
  });
});

function bindPrayerTimeInput(el, key) {
  el.addEventListener('change', () => {
    if (!el.value) return;
    appState.manualPrayerTimes[key] = el.value;
    saveState(appState);
    syncSettingsDrawerUI({ activeOnly: true });
    render();
    showDrawerToast(`${key.toUpperCase()} DIATUR KE ${el.value}`);
  });
}

bindPrayerTimeInput(dom.inpSubuh, 'subuh');

bindPrayerTimeInput(dom.inpDzuhur, 'dzuhur');

bindPrayerTimeInput(dom.inpAshar, 'ashar');

bindPrayerTimeInput(dom.inpMaghrib, 'maghrib');

bindPrayerTimeInput(dom.inpIsya, 'isya');

dom.gpsMethodSelect.addEventListener('change', () => {
  appState.gpsMethod = dom.gpsMethodSelect.value;
  saveState(appState);
  syncSettingsDrawerUI({ activeOnly: true });
  render();
  showDrawerToast('METODE HISAB DIPERBARUI');
});

dom.applyManualCoordsBtn.addEventListener('click', () => {
  const lat = parseFloat(dom.inpGpsLat.value);
  const lon = parseFloat(dom.inpGpsLon.value);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
    showDrawerToast('KOORDINAT TIDAK VALID (-90..90 / -180..180)');
    return;
  }
  cancelPendingGpsRequest();
  applyGpsCoordinates(lat, lon, 'Koordinat Manual', false);
  showDrawerToast('KOORDINAT MANUAL DITERAPKAN');
});

dom.detectGpsBtn.addEventListener('click', () => requestGpsLocation({ silent: false }));

document.querySelectorAll('.soff-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const off = Number(btn.getAttribute('data-soff'));
    appState.subuhOffsetMins = off;
    saveState(appState);
    syncSettingsDrawerUI({ activeOnly: true });
    render();
    showDrawerToast(`JEDA SUBUH: +${off} MENIT`);
  });
});

const selRoutineProfileEl = document.getElementById('selRoutineProfile');

if (selRoutineProfileEl) {
  selRoutineProfileEl.addEventListener('change', () => {
    const nextId = ROUTINE_PROFILE_IDS.includes(selRoutineProfileEl.value) ? selRoutineProfileEl.value : 'profile_1';
    if (nextId === appState.activeRoutineProfileId) return;
    syncActiveRoutineProfileStore(appState);
    appState.activeRoutineProfileId = nextId;
    appState.customRoutines = JSON.parse(JSON.stringify(
      (appState.routineProfiles[nextId] && appState.routineProfiles[nextId].customRoutines) || []
    )).map(normalizeCustomRoutine);
    closeUnifiedBlockEditor();
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    const profName = (appState.routineProfiles[nextId] && appState.routineProfiles[nextId].name) || nextId;
    showDrawerToast(`PROFIL AKTIVITAS: ${profName.toUpperCase()}`);
  });
}

document.querySelectorAll('.uday-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    setSelectedScheduleDay(Number(btn.dataset.uday) || 0);
    closeUnifiedBlockEditor();
    renderUnifiedScheduleTab();
  });
});

document.getElementById('openUnifiedBlockEditorBtn').addEventListener('click', () => {
  openUnifiedBlockEditor(null);
});

document.getElementById('closeUnifiedBlockEditorBtn').addEventListener('click', closeUnifiedBlockEditor);

document.getElementById('cancelUnifiedBlockBtn').addEventListener('click', closeUnifiedBlockEditor);

document.getElementById('unifiedBlockEditorOverlay').addEventListener('click', (e) => {
  if (e.target && e.target.id === 'unifiedBlockEditorOverlay') closeUnifiedBlockEditor();
});

document.getElementById('unifiedBlockEditorCard').addEventListener('scroll', () => {
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
}, { passive: true });

document.getElementById('saveUnifiedBlockBtn').addEventListener('click', saveUnifiedBlockFromEditor);

document.querySelectorAll('.ucday-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.disabled) return;
    const d = Number(btn.dataset.ucday);
    if (unifiedEditorDays.includes(d)) {
      if (unifiedEditorDays.length > 1) unifiedEditorDays = unifiedEditorDays.filter((x) => x !== d);
    } else {
      unifiedEditorDays.push(d);
      unifiedEditorDays.sort();
    }
    syncUnifiedEditorSubUI();
  });
});

document.querySelectorAll('.uanchor-opt').forEach((btn) => {
  btn.addEventListener('click', () => { unifiedEditorAnchorType = btn.dataset.uanchor || 'fixed'; syncUnifiedEditorSubUI(); });
});

document.getElementById('selUnifiedAfterBlock').addEventListener('change', syncUnifiedEditorSubUI);

document.getElementById('inpUnifiedWindowMins').addEventListener('change', syncUnifiedEditorSubUI);

document.getElementById('selUnifiedConflictPolicy').addEventListener('change', syncUnifiedEditorSubUI);

document.getElementById('toggleUnifiedFlexBtn').addEventListener('click', () => {
  if (unifiedEditorCommute) return;
  unifiedEditorFlexible = !unifiedEditorFlexible;
  syncUnifiedEditorSubUI();
});

document.getElementById('toggleUnifiedStartGatedBtn').addEventListener('click', () => {
  if (unifiedEditorCommute) return;
  unifiedEditorStartGated = !unifiedEditorStartGated;
  syncUnifiedEditorSubUI();
});

document.getElementById('toggleUnifiedHifzBtn').addEventListener('click', () => { if (!unifiedEditorCommute) { unifiedEditorHifz = !unifiedEditorHifz; syncUnifiedEditorSubUI(); } });

document.getElementById('toggleUnifiedCommuteBtn').addEventListener('click', () => { unifiedEditorCommute = !unifiedEditorCommute; syncUnifiedEditorSubUI(); });

dom.exportScheduleBtn.addEventListener('click', () => {
  syncActiveRoutineProfileStore(appState);
  const exportPayload = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appearanceSettings: { themePreference: appState.themePreference || 'system' },
    activeRoutineProfileId: appState.activeRoutineProfileId,
    routineProfiles: appState.routineProfiles,
    customRoutines: appState.customRoutines,
    hifzProgress: {
      hifzEnabled: Boolean(appState.hifzEnabled),
      phaseDay: appState.phaseDay,
      sabaq: appState.sabaq,
      sabqiHistory: appState.sabqiHistory,
      conservedPartialSpans: appState.conservedPartialSpans || {},
      priorJuzList: parsePriorJuzList(appState.priorJuzList),
      sabaqFrozen: appState.sabaqFrozen,
      sabaqManualFrozen: Boolean(appState.sabaqManualFrozen),
      lvPace: getActiveLVPace(),
      lvMaghribEnabled: Boolean(appState.lvMaghribEnabled),
      HighVolumeJuzPerDay: appState.HighVolumeJuzPerDay,
      HighVolumeMaghribOn: appState.HighVolumeMaghribOn,
      lvManzilPage: appState.lvManzilPage ?? null,
      hvNextJuz: appState.hvNextJuz ?? null
    },
    prayerSettings: {
      prayerSource: appState.prayerSource,
      manualPrayerTimes: appState.manualPrayerTimes,
      gpsLocation: appState.gpsLocation,
      gpsMethod: appState.gpsMethod,
      subuhOffsetMins: appState.subuhOffsetMins
    }
  };
  const filename = `rutin-schedule-${getLocalDateString()}.json`;
  if (window.RutinitasAndroid && typeof window.RutinitasAndroid.saveJson === 'function') {
    window.RutinitasAndroid.saveJson(filename, JSON.stringify(exportPayload, null, 2));
  } else {
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  showDrawerToast('JADWAL SUDAH DIDOWNLOAD');
});

dom.importScheduleBtn.addEventListener('click', () => { dom.importScheduleFileInput.value = ''; dom.importScheduleFileInput.click(); });

dom.importScheduleFileInput.addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      const errors = validateScheduleBundle(parsed);
      if (errors.length > 0) { showDrawerToast(`UPLOAD GAGAL: ${errors[0]}`); return; }

      const targetProfId = ROUTINE_PROFILE_IDS.includes(parsed.activeRoutineProfileId)
        ? parsed.activeRoutineProfileId
        : (appState.activeRoutineProfileId || 'profile_1');
      if (parsed.routineProfiles && typeof parsed.routineProfiles === 'object') {
        appState.activeRoutineProfileId = targetProfId;
        appState.routineProfiles = normalizeRoutineProfilesMap(
          parsed.routineProfiles,
          Array.isArray(parsed.customRoutines) ? parsed.customRoutines : appState.customRoutines,
          targetProfId
        );
        appState.customRoutines = appState.routineProfiles[targetProfId].customRoutines.map(normalizeCustomRoutine);
      } else if (Array.isArray(parsed.customRoutines)) {
        if (ROUTINE_PROFILE_IDS.includes(parsed.activeRoutineProfileId)) {
          appState.activeRoutineProfileId = targetProfId;
        }
        appState.customRoutines = parsed.customRoutines.map(normalizeCustomRoutine);
        syncActiveRoutineProfileStore(appState);
      }

      if (parsed.hifzProgress && typeof parsed.hifzProgress === 'object') {
        const hp = parsed.hifzProgress;
        if (typeof hp.hifzEnabled === 'boolean') appState.hifzEnabled = hp.hifzEnabled;
        appState.phaseDay = (typeof hp.phaseDay === 'number' && Number.isInteger(hp.phaseDay)) ? Math.max(1, hp.phaseDay) : 1;
        if (hp.sabaq) appState.sabaq = normalizeSabaqState(hp.sabaq);
        appState.sabqiHistory = Array.isArray(hp.sabqiHistory) ? hp.sabqiHistory.slice(-7) : [];
        appState.conservedPartialSpans = (hp.conservedPartialSpans && typeof hp.conservedPartialSpans === 'object' && !Array.isArray(hp.conservedPartialSpans))
          ? hp.conservedPartialSpans
          : {};
        appState.priorJuzList = hp.priorJuzList !== undefined ? parsePriorJuzList(hp.priorJuzList) : [];
        // [FIX-IMPORT-NO-FLAG-LEAK] Reset flag opsional ke default bila tidak disertakan dalam JSON parsial.
        if (typeof hp.sabaqManualFrozen === 'boolean') {
          appState.sabaqManualFrozen = hp.sabaqManualFrozen;
        } else if (typeof hp.sabaqFrozen === 'boolean') {
          appState.sabaqManualFrozen = hp.sabaqFrozen;
        } else {
          appState.sabaqManualFrozen = false;
        }
        appState.sabaqFrozen = typeof hp.sabaqFrozen === 'boolean' ? hp.sabaqFrozen : appState.sabaqManualFrozen;
        appState.lvMaghribEnabled = typeof hp.lvMaghribEnabled === 'boolean' ? hp.lvMaghribEnabled : false;
        appState.lvPace = (appState.lvMaghribEnabled && hp.lvPace === 20) ? 20 : 10;
        appState.HighVolumeJuzPerDay = hp.HighVolumeJuzPerDay === 2 ? 2 : 1;
        appState.HighVolumeMaghribOn = appState.HighVolumeJuzPerDay === 2 ? true : Boolean(hp.HighVolumeMaghribOn);
        appState.lvManzilPage = (typeof hp.lvManzilPage === 'number' && Number.isInteger(hp.lvManzilPage)) ? hp.lvManzilPage : null;
        appState.hvNextJuz = (typeof hp.hvNextJuz === 'number' && Number.isInteger(hp.hvNextJuz)) ? hp.hvNextJuz : null;
      }

      if (parsed.prayerSettings && typeof parsed.prayerSettings === 'object') {
        const ps = parsed.prayerSettings;
        if (['manual', 'gps'].includes(ps.prayerSource)) appState.prayerSource = ps.prayerSource;
        else if (ps.prayerSource === 'fixed') appState.prayerSource = 'manual';
        if (ps.manualPrayerTimes) appState.manualPrayerTimes = { ...appState.manualPrayerTimes, ...ps.manualPrayerTimes };
        if (ps.gpsLocation) appState.gpsLocation = { ...appState.gpsLocation, ...ps.gpsLocation };
        if (PRAYER_METHODS[ps.gpsMethod]) appState.gpsMethod = ps.gpsMethod;
        if (Number.isFinite(Number(ps.subuhOffsetMins))) appState.subuhOffsetMins = Number(ps.subuhOffsetMins);
      }

      if (parsed.appearanceSettings && ['system', 'light', 'dark'].includes(parsed.appearanceSettings.themePreference)) {
        appState.themePreference = parsed.appearanceSettings.themePreference;
      }

      appState.completedDate = getLocalDateString();
      appState.completedBlocksToday = [];
      appState.blockTimers = {};
      appState.primarySubStep = 0;
      appState.gateResultToday = null;
      appState.gateAdvancedDate = null;
      appState.sabaqFrozenForNextDay = false;
      appState.manzilFailedToday = false;
      appState.sabqiFailedToday = false;
      appState.manzilDawnPassedToday = false;
      appState.manzilMaghribPassedToday = false;
      appState.sabqiDawnPassedToday = false;
      appState.undoStack = [];
      // [FIX-IMPORT-UI-NAV-RESET] Reset kursor navigasi Beranda agar tidak membawa posisi span lama pasca-impor.
      bumpStateMutationEpoch();
      setPreviewSubStep(0);
      setActiveSpanIndex(0);
      setLastSpanContextKey('');
      setCustomHifzPartIndex(0);
      setLastCustomHifzContextKey('');
      setPendingNavToLastSpan(false);
      firedAlarmKeys.clear();
      syncWakeLock(false);
      sanitizeLoadedState(appState);
      normalizeHighVolumeCursor();
      applyThemePreference();
      saveState(appState);
      syncSettingsDrawerUI();
      render();
      showDrawerToast('JADWAL DIUPLOAD & TERVALIDASI');
    } catch (err) {
      showDrawerToast('KESALAHAN PARSING JSON');
    }
  };
  reader.readAsText(file);
});

dom.toggleTimerAlarmBtn.addEventListener('click', () => {
  unlockAudioContext();
  appState.timerAlarmEnabled = appState.timerAlarmEnabled === false ? true : false;
  saveState(appState);
  syncSettingsDrawerUI();
  showDrawerToast(appState.timerAlarmEnabled ? 'ALARM TIMER: AKTIF' : 'ALARM TIMER: NONAKTIF');
});

dom.toggleLockScreenSurfaceBtn.addEventListener('click', () => {
  setLockScreenSurfaceEnabledState(!lockScreenSurfaceEnabled);
  try { localStorage.setItem('rutinitas_lockscreen_surface', String(lockScreenSurfaceEnabled)); } catch (_) {}
  const bridge = window.RutinitasAndroid;
  if (bridge && typeof bridge.setLockScreenSurfaceEnabled === 'function') {
    bridge.setLockScreenSurfaceEnabled(lockScreenSurfaceEnabled);
  }
  dom.toggleLockScreenSurfaceBtn.classList.toggle('selected', lockScreenSurfaceEnabled);
  dom.toggleLockScreenSurfaceBtn.textContent = lockScreenSurfaceEnabled
    ? 'TAMPIL DI LAYAR KUNCI · AKTIF'
    : 'TAMPIL DI LAYAR KUNCI · NONAKTIF';
  if (dom.lockScreenActivationHint) {
    dom.lockScreenActivationHint.textContent = lockScreenSurfaceEnabled
      ? 'Layar kunci aktif. Aplikasi dapat ditampilkan langsung saat layar menyala.'
      : 'Layar kunci nonaktif. Aplikasi tetap berada di balik kunci layar Android.';
  }
  showDrawerToast(lockScreenSurfaceEnabled ? 'TAMPIL DI LAYAR KUNCI AKTIF' : 'TAMPIL DI LAYAR KUNCI NONAKTIF');
});

dom.openOverlaySettingsBtn.addEventListener('click', () => {
  const bridge = window.RutinitasAndroid;
  if (bridge && typeof bridge.openOverlaySettings === 'function') {
    bridge.openOverlaySettings();
  } else {
    showDrawerToast('BUKA SETELAN ANDROID · TAMPIL DI ATAS APLIKASI LAIN');
  }
});

dom.toggleNotificationSurfaceBtn.addEventListener('click', () => {
  setNotificationSurfaceEnabledState(!notificationSurfaceEnabled);
  try { localStorage.setItem('rutinitas_notification_surface', String(notificationSurfaceEnabled)); } catch (_) {}
  const bridge = window.RutinitasAndroid;
  if (bridge && typeof bridge.setNotificationSurfaceEnabled === 'function') {
    bridge.setNotificationSurfaceEnabled(notificationSurfaceEnabled);
  }
  dom.toggleNotificationSurfaceBtn.classList.toggle('selected', notificationSurfaceEnabled);
  dom.toggleNotificationSurfaceBtn.textContent = notificationSurfaceEnabled
    ? 'NOTIFIKASI RUTINITAS · AKTIF'
    : 'NOTIFIKASI RUTINITAS · NONAKTIF';
  showDrawerToast(notificationSurfaceEnabled ? 'NOTIFIKASI RUTINITAS AKTIF' : 'NOTIFIKASI RUTINITAS NONAKTIF');
});

dom.openNotificationSettingsBtn.addEventListener('click', () => {
  const bridge = window.RutinitasAndroid;
  if (bridge && typeof bridge.openNotificationSettings === 'function') {
    bridge.openNotificationSettings();
  } else {
    showDrawerToast('BUKA SETELAN ANDROID · APLIKASI · NOTIFIKASI');
  }
});

dom.openDeviceDateTimeSettingsBtn.addEventListener('click', () => {
  const bridge = window.RutinitasAndroid;
  if (bridge && typeof bridge.openDeviceDateTimeSettings === 'function') {
    bridge.openDeviceDateTimeSettings();
  } else {
    showDrawerToast('BUKA SETELAN ANDROID · TANGGAL & WAKTU');
  }
});

dom.themePreferenceSelect.addEventListener('change', () => {
  appState.themePreference = ['system', 'light', 'dark'].includes(dom.themePreferenceSelect.value)
    ? dom.themePreferenceSelect.value
    : 'system';
  applyThemePreference();
  saveState(appState);
});

dom.testTimerAlarmBtn.addEventListener('click', () => {
  playTimerClockChime(true);
  showDrawerToast('ALARM DIBUNYIKAN');
});

dom.resetTodayBtn.addEventListener('click', () => {
  if (Array.isArray(appState.undoStack)) {
    for (let i = appState.undoStack.length - 1; i >= 0; i -= 1) {
      const act = appState.undoStack[i];
      if (act && act.type === 'gate') {
        if (act.prevPhase !== undefined) appState.hifzPhase = act.prevPhase;
        if (act.prevSubStep !== undefined) appState.primarySubStep = act.prevSubStep;
        appState.phaseDay = act.prevDay;
        if (act.prevSabaq) appState.sabaq = normalizeSabaqState(act.prevSabaq);
        if (act.prevHistory) appState.sabqiHistory = act.prevHistory;
        if (act.prevConservedSpans) appState.conservedPartialSpans = act.prevConservedSpans;
        if (act.prevPriorJuzList !== undefined) appState.priorJuzList = [...act.prevPriorJuzList];
        if (act.prevFrozen !== undefined) appState.sabaqFrozen = act.prevFrozen;
        if (act.prevFrozenForNextDay !== undefined) appState.sabaqFrozenForNextDay = act.prevFrozenForNextDay;
        if (act.prevFrozenExternal !== undefined) appState.sabaqFrozenExternal = act.prevFrozenExternal;
        if (act.prevManualFrozen !== undefined) appState.sabaqManualFrozen = act.prevManualFrozen;
        if (act.prevHVNextJuz !== undefined) appState.hvNextJuz = act.prevHVNextJuz;
        if (act.prevLVManzilPage !== undefined) appState.lvManzilPage = act.prevLVManzilPage;
      } else if (act && (act.type === 'sabqi_freeze'|| act.type === 'manzil_freeze'|| act.type === 'sabqi_repeat_complete'|| act.type === 'manzil_maghrib_repeat')) {
        if (act.prevFrozen !== undefined) appState.sabaqFrozen = act.prevFrozen;
        if (act.prevFrozenForNextDay !== undefined) appState.sabaqFrozenForNextDay = act.prevFrozenForNextDay;
        if (act.prevFrozenExternal !== undefined) appState.sabaqFrozenExternal = act.prevFrozenExternal;
        if (act.prevManualFrozen !== undefined) appState.sabaqManualFrozen = act.prevManualFrozen;
      } else if (act && act.type === 'block' && act.prevSabaq) {
        appState.sabaq = normalizeSabaqState(act.prevSabaq);
      }
    }
  }
  appState.completedBlocksToday = [];
  appState.blockTimers = {};
  appState.primarySubStep = 0;
  appState.gateResultToday = null;
  appState.gateAdvancedDate = null;
  appState.manzilFailedToday = false;
  appState.sabqiFailedToday = false;
  appState.manzilDawnPassedToday = false;
  appState.manzilMaghribPassedToday = false;
  appState.sabqiDawnPassedToday = false;
  // [FIX-RESET-FROZEN-OVERFLOW] Jika undoStack (>30 aksi) menimpa entri freeze fajar, pastikan sabaqFrozen tetap dibuka saat reset
  // kecuali jika dikunci secara manual dari Pengaturan.
  appState.sabaqFrozen = Boolean(appState.sabaqManualFrozen || appState.sabaqFrozenExternal);
  if (!appState.sabaqFrozen) appState.sabaqFrozenForNextDay = false;
  appState.undoStack = [];
  firedAlarmKeys.clear();
  syncWakeLock(false);
  saveState(appState);
  syncSettingsDrawerUI();
  render();
  showDrawerToast('PROGRES & TIMER HARI INI DIRESET');
});

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', commitPendingSettingsInputs);
  window.addEventListener('beforeunload', commitPendingSettingsInputs);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { markSettingsPanelsDirty(); render(); }
  else { commitPendingSettingsInputs(); syncWakeLock(false); }
});

(function applyDevicePerformanceClass() {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const isCoarseTouch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  if (!isCoarseTouch) return;
  const mem = Number(navigator && navigator.deviceMemory) || 0;
  const cores = Number(navigator && navigator.hardwareConcurrency) || 0;
  if ((mem > 0 && mem <= 4) || (cores > 0 && cores <= 4)) {
    document.documentElement.classList.add('low-end-device');
  }
})();

applyThemePreference();

restoreFromIndexedDBIfNeeded();

render();

if (typeof window.matchMedia === 'function') {
  const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemThemeChange = () => {
    if (appState.themePreference === 'system') applyThemePreference();
  };
  if (typeof systemThemeQuery.addEventListener === 'function') systemThemeQuery.addEventListener('change', onSystemThemeChange);
  else if (typeof systemThemeQuery.addListener === 'function') systemThemeQuery.addListener(onSystemThemeChange);
}

function maybeRefreshGpsOnBoot() {
  if (startupGpsScheduled) return;
  // [FIX-GPS-BOOT] Hanya refresh GPS otomatis saat boot jika user pernah mengunci GPS (hasFix === true)
  if (appState.prayerSource === 'gps'
      && appState.gpsLocation
      && appState.gpsLocation.hasFix === true
      && window.RutinitasAndroid
      && typeof window.RutinitasAndroid.hasLocationPermission === 'function'
      && window.RutinitasAndroid.hasLocationPermission()) {
    startupGpsScheduled = true;
    setTimeout(() => {
      if (appState.prayerSource === 'gps'
          && appState.gpsLocation
          && appState.gpsLocation.hasFix === true) {
        requestGpsLocation({ silent: true });
      }
    }, 500);
  }
}

maybeRefreshGpsOnBoot();

setInterval(renderHeartbeat, 1000);

const scheduleBgQuranLoad = () => {
  if (!quranMushafData && !quranLoadPromise) {
    ensureQuranAssetsLoaded().then(() => {
      if (!quranReaderDom.root || quranReaderDom.root.classList.contains('hidden')) {
        if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) syncSettingsDrawerUI();
        render();
      }
    }).catch(() => {});
  }
};

if (typeof requestIdleCallback === 'function') {
  requestIdleCallback(scheduleBgQuranLoad, { timeout: 1500 });
} else if (typeof setTimeout === 'function') {
  setTimeout(scheduleBgQuranLoad, 1500);
}

globalThis.SURAHS_114 = SURAHS_114;

globalThis.QURAN_30_JUZ = QURAN_30_JUZ;

globalThis.MUSHAF_PAGE_AYAH_COUNTS = MUSHAF_PAGE_AYAH_COUNTS;

globalThis.MUSHAF_PAGE_START_CUM = MUSHAF_PAGE_START_CUM;

globalThis.__ROUTINE_ENGINE__ = {
  getState: () => _alignProtos(appState),
  setState: (patch) => {
    bumpStateMutationEpoch();
    _captureHostProtos(patch);
    Object.assign(appState, patch);
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'sabaqFrozen')
        && !Object.prototype.hasOwnProperty.call(patch, 'sabaqFrozenExternal')
        && !patch.manzilFailedToday && !patch.sabqiFailedToday) {
      appState.sabaqFrozenExternal = Boolean(patch.sabaqFrozen);
      if (!Object.prototype.hasOwnProperty.call(patch, 'sabaqManualFrozen') && patch.sabaqFrozenForNextDay !== false) {
        appState.sabaqManualFrozen = Boolean(patch.sabaqFrozen);
      }
      if (!patch.sabaqFrozen) {
        appState.sabaqManualFrozen = false;
        appState.manzilFailedToday = false;
        appState.sabqiFailedToday = false;
      }
    }
    if (patch && (patch.sabqiHistory !== undefined || patch.sabaq !== undefined)) {
      appState.sabaq = normalizeSabaqState(appState.sabaq);
      if (Array.isArray(appState.sabqiHistory)) {
        appState.sabqiHistory = appState.sabqiHistory
          .map((item) => normalizeSabqiRecord(item, null))
          .filter(Boolean);
      }
    }
    if (patch && patch.conservedPartialSpans !== undefined) {
      const nextC = {};
      const rawC = appState.conservedPartialSpans || {};
      Object.keys(rawC).forEach((k) => {
        const norm = normalizeConservedPartialSpan(rawC[k], Number(k));
        if (norm) nextC[norm.page] = norm;
      });
      appState.conservedPartialSpans = nextC;
    }
    const shouldSyncConserved = Boolean(
      patch && (patch.sabqiHistory !== undefined || patch.sabaq !== undefined) && patch.conservedPartialSpans === undefined
    );
    syncManzilAndConservedState(appState, { syncConserved: shouldSyncConserved });
    if (patch && patch.customRoutines && !patch.routineProfiles) syncActiveRoutineProfileStore(appState);
    markSettingsPanelsDirty();
    return _alignProtos(appState);
  },
  resetState: (fresh) => {
    bumpStateMutationEpoch();
    // [FIX-RESET-UI-NAV] Bersihkan kursor navigasi UI sementara agar resetState tidak mewarisi indeks span/step lama.
    setPreviewSubStep(0);
    setActiveSpanIndex(0);
    setLastSpanContextKey('');
    setCustomHifzPartIndex(0);
    setLastCustomHifzContextKey('');
    setPendingNavToLastSpan(false);
    _captureHostProtos(fresh);
    firedAlarmKeys.clear();
    const freshObj = fresh ? hydrateCanonicalState(JSON.parse(JSON.stringify(fresh))) : getDefaultState();
    Object.keys(appState).forEach((k) => delete appState[k]);
    Object.assign(appState, freshObj);
    _alignProtos(appState);
    saveState(appState);
    render();
  },
  getSchedule: (now = new Date(), ahead = 0, isPreview = false) => buildDailySchedule(now, ahead, isPreview),
  getSelection: (now = new Date()) => getCurrentOrNextBlock(now),
  getPrescription: (phase, day, now = new Date(), ahead = 0) =>
    getHifzPrescription(phase, day, now, getActivePrayerTimes(now), ahead),
  formatReadingTargetForDisplay,
  evaluateAlarms: (now = new Date()) => evaluateStartGatedAlarms(now),
  render,
  syncSettingsDrawerUI,
  setSettingsCategory
};

if (quranReaderDom.pagePicker) {
  for (let pg = 1; pg <= 604; pg += 1) {
    const edge = getPageEdgeAyah(pg, 'start');
    const option = document.createElement('option');
    option.value = String(pg);
    option.textContent = `Hal. ${pg} · ${getSurahByNumber(edge.s).name} ${edge.s}:${edge.a}`;
    quranReaderDom.pagePicker.appendChild(option);
  }
  quranReaderDom.pagePicker.addEventListener('change', () => {
    const nextPage = Number(quranReaderDom.pagePicker.value);
    if (quranMushafData && nextPage >= 1 && nextPage <= 604) {
      renderQuranPage(nextPage, null);
      closeQuranSearchOverlay();
    }
  });
}

if (quranReaderDom.surahPicker) {
  SURAHS_114.forEach((surah) => {
    const option = document.createElement('option');
    option.value = String(surah.n);
    option.textContent = `${surah.n}. ${surah.name}`;
    quranReaderDom.surahPicker.appendChild(option);
  });
  quranReaderDom.surahPicker.addEventListener('change', () => {
    const nextSurah = Number(quranReaderDom.surahPicker.value);
    if (quranMushafData && nextSurah >= 1 && nextSurah <= 114) {
      renderQuranPage(getSurahByNumber(nextSurah).page, { surah: nextSurah, ayah: 1 });
      closeQuranSearchOverlay();
    }
  });
  const goPrevPage = () => { if (quranCurrentPage > 1) renderQuranPage(quranCurrentPage - 1, null); };
  const goNextPage = () => { if (quranCurrentPage < 604) renderQuranPage(quranCurrentPage + 1, null); };
  if (quranReaderDom.prevPage) quranReaderDom.prevPage.addEventListener('click', goPrevPage);
  if (quranReaderDom.nextPage) quranReaderDom.nextPage.addEventListener('click', goNextPage);
  if (quranReaderDom.headerSearch) quranReaderDom.headerSearch.addEventListener('click', openQuranSearchOverlay);
  if (quranReaderDom.searchClose) quranReaderDom.searchClose.addEventListener('click', closeQuranSearchOverlay);
  if (quranReaderDom.searchOverlay) {
    quranReaderDom.searchOverlay.addEventListener('click', (event) => {
      if (event.target === quranReaderDom.searchOverlay) closeQuranSearchOverlay();
    });
  }
  if (quranReaderDom.targetPicker) {
    quranReaderDom.targetPicker.addEventListener('change', () => {
      if (!quranMushafData) return;
      const rawVal = quranReaderDom.targetPicker.value;
      if (rawVal === '') return;
      let picked = null;
      if (/^\d+$/.test(rawVal)) {
        const spans = (quranActiveHighlight && Array.isArray(quranActiveHighlight.spans)) ? quranActiveHighlight.spans : [];
        picked = spans[Number(rawVal)] || null;
      } else if (rawVal.startsWith('other_')) {
        const otherSpans = (quranActiveHighlight && Array.isArray(quranActiveHighlight.otherSpans)) ? quranActiveHighlight.otherSpans : [];
        picked = otherSpans[Number(rawVal.slice(6))] || null;
      }
      if (picked) renderQuranPage(picked.page, picked.ref || null);
      quranReaderDom.targetPicker.value = '';
      if (typeof syncCustomSelectTriggers === 'function') syncCustomSelectTriggers(quranReaderDom.searchModal || document);
      closeQuranSearchOverlay();
    });
  }
  quranReaderDom.jump.addEventListener('click', jumpToQuranReference);
  quranReaderDom.jumpInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') jumpToQuranReference();
  });
  quranReaderDom.close.addEventListener('click', closeQuranReader);
  quranReaderDom.root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const customSelectPop = document.getElementById('customSelectPopover');
      if (customSelectPop && !customSelectPop.classList.contains('hidden')) { closeCustomSelectPopover(); return; }
      if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')) { closeQuranSearchOverlay(); return; }
      closeQuranReader();
    }
  });
  window.addEventListener('resize', () => {
    if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) fitQuranMushafLines();
  });
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) fitQuranMushafLines();
    }).catch(() => {});
  }
  quranReaderDom.scroll.addEventListener('scroll', () => {
    if (!quranMushafData || quranReaderDom.root.classList.contains('hidden')) return;
    if (Date.now() < quranSuppressScrollSyncUntilMs) return;
    if (quranScrollTimer) clearTimeout(quranScrollTimer);
    quranScrollTimer = setTimeout(() => {
      quranScrollTimer = null;
      if (Date.now() < quranSuppressScrollSyncUntilMs) return;
      const visibleTop = quranReaderDom.scroll.getBoundingClientRect().top + 8;
      const ayahs = quranReaderDom.ayahList.querySelectorAll('.quran-ayah');
      let visible = null;
      for (let i = 0; i < ayahs.length; i++) {
        if (ayahs[i].getBoundingClientRect().bottom > visibleTop) { visible = ayahs[i]; break; }
      }
      if (visible) setQuranCurrentRef({ surah: Number(visible.dataset.surah), ayah: Number(visible.dataset.ayah) });
    }, 180);
  }, { passive: true });
}

(function initPillNavAndSelects() {
  document.querySelectorAll('#appBottomNav .nav-pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.navView;
      const quranOpen = quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden');
      const overlayOpen = dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden');
      const currentView = quranOpen ? 'quran' : (overlayOpen ? activeSettingsCategory : 'home');
      if (view === currentView) return;

      if (view === 'home') {
        if (quranOpen) closeQuranReader({ skipNavSync: true });
        if (overlayOpen) closeSettingsDrawer({ skipNavSync: true });
        syncBottomNavPill();
      } else if (view === 'quran') {
        openQuranReader();
      } else {
        if (quranOpen) closeQuranReader({ skipNavSync: true });
        if (!overlayOpen) {
          openSettingsDrawer(view);
        } else {
          setSettingsCategory(view, true, { skipNavSync: true, skipLazySync: true });
          syncBottomNavPill();
          syncSettingsDrawerUI({ activeOnly: true, skipCategorySync: true, resetScroll: true });
        }
      }
    });
  });

  const bindSelectToButtons = (selectId, btnSelector, attrName) => {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    sel.addEventListener('change', () => {
      const val = String(sel.value);
      const target = Array.from(document.querySelectorAll(btnSelector)).find(
        (b) => String(b.getAttribute(attrName)) === val
      );
      if (target) target.click();
    });
  };

  bindSelectToButtons('selUnifiedDay', '.uday-opt', 'data-uday');
  bindSelectToButtons('selUnifiedAnchor', '.uanchor-opt', 'data-uanchor');
  bindSelectToButtons('selSabaqMode', '.smode-opt', 'data-smode');
  bindSelectToButtons('selSabaqQuarterSlot', '#sabaqQuarterSlotRow .sslot-opt', 'data-sslot');
  bindSelectToButtons('selPrayerSource', '.psrc-opt', 'data-psrc');
  bindSelectToButtons('selSubuhOffset', '.soff-opt', 'data-soff');

  syncBottomNavPill();
  syncCompactSelects();
})();

enhanceAllCustomSelects();
