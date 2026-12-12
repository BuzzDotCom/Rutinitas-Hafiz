import { getLocalDateString, toMinutes, minutesToHHMM, escapeHtml } from './lib/time.js';
import { ROUTINE_PROFILE_IDS } from './state/constants.js';
import { SURAHS_114, QURAN_30_JUZ, getSurahByNumber, getCumulativeAyahIndex, getSurahAyahFromCumIndex, MUSHAF_PAGE_AYAH_COUNTS, MUSHAF_PAGE_START_CUM, estimatePageForSurahAyah, getAyahsOnPage, getPageEdgeAyah } from './data/mushaf.js';
import { quranMushafData, quranLoadPromise, parseQuranMushafAsset, ensureQuranAssetsLoaded } from './data/mushaf-loader.js';
import { toGlobalLineIndex, fromGlobalLineIndex, setMushafLineMapFromPagesForTest } from './data/mushaf-line-map.js';
import { store, lockScreenSurfaceEnabled, notificationSurfaceEnabled, previewSubStep, activeSettingsCategory, setLockScreenSurfaceEnabledState, setNotificationSurfaceEnabledState, setPreviewSubStep, setActiveSpanIndex, setLastSpanContextKey, setCustomHifzPartIndex, setLastCustomHifzContextKey, setPendingNavToLastSpan, setActiveHifzListTabState, setSelectedScheduleDay, markSettingsPanelsDirty } from './state/store.js';
import { pushUndo } from './state/reducer.js';
import { syncActiveRoutineProfileStore } from './domain/routine-model.js';
import { computeAstronomicalPrayerTimes } from './domain/prayer-calc.js';
import { parsePriorJuzList, getDefaultTargetRange, normalizeTargetRange, normalizeTargetConfig, getTargetRangeFromJuzPreset, getCustomPageRangePatch, getPageLineBounds, getPageDivisionLineRange, resolveMushafLineRangeForPage, getMushafLineBoundaryAyah, findMushafAyahLine, getBoundaryRefForPageLine, formatPageLineBoundary, formatSurahAyahBoundary, buildLineGroupSpans, getPartialSpanCumRanges, getPagesAndPartialsHighlight, stepAyahBack, getPartialStartLine, getPartialEndLine, areGlobalLinesContiguous, formatMemorizedUnitShort, getUnitCoveredLineRanges, getUnitCoveredAyahRanges, normalizeMemorizedUnit, normalizeMemorizedUnits, insertMemorizedUnit, deriveActiveFrontier, getSabaqHighlight, describeCurrentSabaqUnit, synthesizePreviousSabaqUnit, buildBackfilledMemorizedUnits, computeModeSwitchFrontier } from './domain/sabaq-engine.js';
import { getSabqiUnitPageSpan, getSabqiUnitLineRange, getSabqiUnitCumRanges, getSabqiUnits, extractSabqiUnitBound, getSabqiSpans, getSabqiCoveredPageSet, projectManzilFromMemorizedUnits, getAllPartialPageSpans, getPartialPageSpan, getGraduatedFullPages, getUnclampedGraduatedNewPage, getMaxGraduatedNewPage, graduateAgedSabqiUnits } from './domain/sabqi-engine.js';
import { resolveAutoHifzPhase, getActiveLVPace, getLVManzilContext, getManzilPageCursor, getManzilJuzCursor, getLVManzilSlice, advanceLowVolumeManzilCursor, shiftLowVolumeManzilCursor, getHighVolumeMemorizedJuzList, getHVContext, getHighVolumeDailyRange, getHighVolumePrevCursor, hvPace, getSabaqPaceWarning, getHifzPrescription, formatReadingTargetForDisplay } from './domain/manzil-engine.js';
import { getDailySabqiStatus, buildDailySchedule, getBlockTimerKey, getCurrentOrNextBlock } from './domain/schedule-engine.js';
import { saveState, loadState, restoreFromIndexedDBIfNeeded } from './state/persistence.js';
import { createDefaultState, normalizeState, validateAndParseBundle, buildExportBundle } from './state/schema.js';
import { dom, quranReaderDom } from './ui/dom-refs.js';
import { applyThemePreference } from './platform/android-bridge.js';
import { firedAlarmKeys, unlockAudioContext, playTimerClockChime, syncWakeLock, evaluateStartGatedAlarms } from './platform/alarm-wakelock.js';
import { cancelPendingGpsRequest, applyGpsCoordinates, requestGpsLocation, setGpsToastHandler, maybeRefreshGpsOnBoot } from './platform/gps.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers, enhanceAllCustomSelects, setPriorJuzPopoverCloser } from './ui/custom-select.js';
import { render, renderHeartbeat, setOnAfterRender } from './ui/home-renderer.js';
import { pendingDeleteRoutineId, closeUnifiedBlockEditor, setUnifiedEditorAnchorType, toggleUnifiedEditorDay, toggleUnifiedEditorFlexible, toggleUnifiedEditorStartGated, toggleUnifiedEditorHifz, toggleUnifiedEditorCommute, syncUnifiedEditorSubUI, openUnifiedBlockEditor, saveUnifiedBlockFromEditor, closeDeleteConfirmModal, deleteCustomRoutineById, renderUnifiedScheduleTab, setScheduleEditorUiCallbacks } from './ui/schedule-editor.js';
import { sabaqAccordionOpen, manzilAccordionOpen, priorJuzCheckboxEls, pendingJuzSwitch, showDrawerToast, setSettingsCategory, syncSettingsDrawerUI, applySabqiFreezeToggle, commitPendingSettingsInputs, openSettingsDrawer, closeJuzSwitchConfirmModal, openJuzSwitchConfirmModal, closeSettingsDrawer, setHifzAccordion, syncPriorJuzCheckboxesUI, applyPriorJuzList, closePriorJuzPopover, openPriorJuzPopover, setManzilDayDirect, updateDetachedSabaq, syncCompactSelects, setSettingsDrawerUiCallbacks } from './ui/settings-drawer.js';
import { quranCurrentPage, quranActiveHighlight, getActiveQuranHifzTarget, fitQuranMushafLines, openQuranSearchOverlay, closeQuranSearchOverlay, renderQuranPage, openQuranReader, closeQuranReader, jumpToQuranReference, syncBottomNavPill, scheduleQuranScrollSync } from './ui/quran-reader.js';
import { handleDawnStepPass, handleDawnStepRepeat, shiftActiveSpanIndex, openQuranForActiveSpan, handleNavSpanStep, handleGateDecision } from './actions/hifz-actions.js';

store.init(loadState());
store.setPersistHandler((nextState) => saveState(nextState));

setPriorJuzPopoverCloser(closePriorJuzPopover);
setGpsToastHandler(showDrawerToast);
setScheduleEditorUiCallbacks({
  onOpenHifzSettings: () => setSettingsCategory('hifz'),
  onClosePriorJuzPopover: closePriorJuzPopover,
  onToast: showDrawerToast
});
setSettingsDrawerUiCallbacks({
  onSyncBottomNavPill: syncBottomNavPill
});
setOnAfterRender(() => {
  if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) {
    syncSettingsDrawerUI({ activeOnly: true, skipCategorySync: true });
  }
});

store.subscribe((_nextState, _prevState, action) => {
  const type = action && action.type;
  if (type === 'SET_THEME' || type === 'IMPORT_STATE' || type === 'RESTORE_IDB_STATE') {
    applyThemePreference();
  }
  syncSettingsDrawerUI({ activeOnly: Boolean(action && action.meta && action.meta.activeOnlySettings) });
  render();
});

if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.addEventListener('click', handleDawnStepPass);

if (dom.dawnStepRepeatBtn) dom.dawnStepRepeatBtn.addEventListener('click', handleDawnStepRepeat);

if (dom.dawnSpanPrevBtn) dom.dawnSpanPrevBtn.addEventListener('click', () => shiftActiveSpanIndex(-1));

if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.addEventListener('click', () => shiftActiveSpanIndex(1));

if (dom.primaryInlinePrevBtn) dom.primaryInlinePrevBtn.addEventListener('click', () => handleNavSpanStep(-1));

if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.addEventListener('click', () => handleNavSpanStep(1));

if (dom.previewSpanPrevBtn) dom.previewSpanPrevBtn.addEventListener('click', () => handleNavSpanStep(-1));

if (dom.previewSpanNextBtn) dom.previewSpanNextBtn.addEventListener('click', () => handleNavSpanStep(1));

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

dom.substepCard.addEventListener('click', () => {
  const now = new Date();
  const state = store.getState();
  const selection = getCurrentOrNextBlock(state, now);
  const isPreviewable = selection.status !== 'ACTIVE' || (selection.block && selection.block.id === 'sleep_block');
  if (isPreviewable) {
    const hifz = selection.tomorrowSchedule
      ? selection.tomorrowSchedule.hifz
      : (selection.previewSchedule ? selection.previewSchedule.hifz : buildDailySchedule(state, now).hifz);
    if (hifz && hifz.totalSteps > 1) {
      setPreviewSubStep((previewSubStep + 1) % hifz.totalSteps);
      render();
    }
  }
});

dom.resetTimerBtn.addEventListener('click', () => {
  const now = new Date();
  const state = store.getState();
  const selection = getCurrentOrNextBlock(state, now);
  const block = selection.block;
  if (!block || (!block.isPrimaryHifz && !block.startGated)) return;

  const tKey = getBlockTimerKey(state, block);
  const prevRec = state.blockTimers && state.blockTimers[tKey];
  if (!prevRec || !prevRec.startedAtMs) return;

  firedAlarmKeys.delete(`${tKey}_${prevRec.startedAtMs}`);
  store.dispatch({ type: 'RESET_TIMER', now });
});

dom.primaryActionBtn.addEventListener('click', () => {
  unlockAudioContext();
  const now = new Date();
  const state = store.getState();
  const schedule = buildDailySchedule(state, now);
  const selection = getCurrentOrNextBlock(state, now, schedule);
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
    store.dispatch({ type: 'START_TIMER', now, startedAtMs: Date.now() });
    return;
  }

  if (block.isPrimaryHifz && state.primarySubStep < 2 && state.primarySubStep < schedule.hifz.totalSteps - 1) {
    handleDawnStepPass();
    return;
  }

  store.dispatch({ type: 'COMPLETE_BLOCK', now });
});

dom.gatePassBtn.addEventListener('click', () => handleGateDecision('passed'));

dom.gateFailBtn.addEventListener('click', () => handleGateDecision('sabaq_repeat'));

dom.undoBtn.addEventListener('click', () => {
  const state = store.getState();
  if (!state || !Array.isArray(state.undoStack) || state.undoStack.length === 0) return;
  store.dispatch({ type: 'UNDO' });
});

if (dom.scheduleWarnBanner) {
  dom.scheduleWarnBanner.addEventListener('click', () => openSettingsDrawer('schedule'));
}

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
    const targetRange = getTargetRangeFromJuzPreset(pending.nextJuz);
    updateDetachedSabaq({ targetRange }, true, pending.nextJuz ? `TARGET JUZ ${pending.nextJuz} DIPILIH` : 'TARGET SELURUH MUSHAF DIPILIH', true);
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
  const nextState = store.dispatch({ type: 'SET_MANZIL_CURSOR', mode: 'shift', delta: -1 });
  const p = resolveAutoHifzPhase(nextState);
  if (p === 3) {
    const lvCtx = getLVManzilContext(nextState);
    const curPg = getManzilPageCursor(nextState);
    const slice = getLVManzilSlice(lvCtx, curPg, 0, getActiveLVPace(nextState));
    showDrawerToast(slice.startPage ? `MANZIL PUTARAN ${slice.passNo}/${slice.cycleDays} · HALAMAN ${curPg}` : 'MANZIL HARI 1/1');
    return;
  }
  const curJ = getManzilJuzCursor(nextState);
  showDrawerToast(curJ ? `MANZIL · JUZ ${curJ}` : 'MANZIL HARI 1/1');
});

dom.incDayBtn.addEventListener('click', () => {
  const nextState = store.dispatch({ type: 'SET_MANZIL_CURSOR', mode: 'shift', delta: 1 });
  const p = resolveAutoHifzPhase(nextState);
  if (p === 3) {
    const lvCtx = getLVManzilContext(nextState);
    const curPg = getManzilPageCursor(nextState);
    const slice = getLVManzilSlice(lvCtx, curPg, 0, getActiveLVPace(nextState));
    showDrawerToast(slice.startPage ? `MANZIL PUTARAN ${slice.passNo}/${slice.cycleDays} · HALAMAN ${curPg}` : 'MANZIL HARI 1/1');
    return;
  }
  const curJ = getManzilJuzCursor(nextState);
  showDrawerToast(curJ ? `MANZIL · JUZ ${curJ}` : 'MANZIL HARI 1/1');
});

dom.settingsPhaseDayInput.addEventListener('change', () => setManzilDayDirect(dom.settingsPhaseDayInput.value));

dom.selSabaqTargetJuz.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const juz = Number(dom.selSabaqTargetJuz.value) || 0;
  const validSabqi = getSabqiUnits(state, cur.targetRange, cur);
  if (state.hifzEnabled && cur.targetRange.targetJuz > 0 && juz !== cur.targetRange.targetJuz && validSabqi.length > 0) {
    openJuzSwitchConfirmModal(cur, juz, validSabqi.length);
    return;
  }
  const targetRange = getTargetRangeFromJuzPreset(juz);
  updateDetachedSabaq({ targetRange }, true, juz ? `TARGET JUZ ${juz} DIPILIH` : 'TARGET SELURUH MUSHAF DIPILIH', true);
});

dom.inpSabaqRangeStart.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const tr = cur.targetRange;
  let start = Math.round(Number(dom.inpSabaqRangeStart.value));
  if (!Number.isFinite(start)) start = tr.startPage;
  start = Math.max(1, Math.min(tr.endPage, start));
  if (start === tr.startPage) { syncSettingsDrawerUI(); return; }
  const edgeS = getPageEdgeAyah(start, 'start');
  const nextRange = normalizeTargetRange({
    ...tr,
    targetJuz: 0,
    startPage: start,
    startSurah: edgeS.s,
    startAyah: edgeS.a
  });
  const keepProgress = cur.currentPage >= start && !cur.sabaqCompleted && !(cur.targetCompleted && start < tr.startPage);
  if (keepProgress) {
    const startCum = getCumulativeAyahIndex(nextRange.startSurah, nextRange.startAyah);
    updateDetachedSabaq(
      { targetRange: nextRange, filterSabqiFromStartPage: start, filterSabqiStartCum: startCum },
      false,
      `TARGET MULAI HALAMAN ${start}`,
      false
    );
    return;
  }
  updateDetachedSabaq({
    targetRange: nextRange,
    jumpFrontier: { mode: cur.mode, currentPage: start, subSlot: 0, surahNum: edgeS.s, startAyah: edgeS.a }
  }, true, `TARGET MULAI HALAMAN ${start}`, true);
});

dom.inpSabaqRangeEnd.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const tr = cur.targetRange;
  let end = Math.round(Number(dom.inpSabaqRangeEnd.value));
  if (!Number.isFinite(end)) end = tr.endPage;
  end = Math.max(tr.startPage, Math.min(604, end));
  if (end === tr.endPage) { syncSettingsDrawerUI(); return; }
  const edgeE = getPageEdgeAyah(end, 'end');
  const nextRange = normalizeTargetRange({
    ...tr,
    targetJuz: 0,
    endPage: end,
    endSurah: edgeE.s,
    endAyah: edgeE.a
  });
  const clamped = cur.currentPage > end;
  if (clamped) {
    const edgeAtEnd = getPageEdgeAyah(end, 'start');
    updateDetachedSabaq({
      targetRange: nextRange,
      jumpFrontier: { mode: cur.mode, currentPage: end, subSlot: 0, surahNum: edgeAtEnd.s, startAyah: edgeAtEnd.a }
    }, true, `TARGET SAMPAI HALAMAN ${end}`, false);
    return;
  }
  const expandedCompleted = !state.hifzEnabled && cur.targetCompleted && !cur.sabaqCompleted && end > tr.endPage;
  if (expandedCompleted) {
    if (cur.mode === 'ayah') {
      const endSurahObj = getSurahByNumber(tr.endSurah);
      const nextAy = tr.endAyah < endSurahObj.ayahs
        ? { s: tr.endSurah, a: tr.endAyah + 1 }
        : (tr.endSurah < 114 ? { s: tr.endSurah + 1, a: 1 } : { s: 114, a: 6 });
      const nextPg = Math.max(tr.startPage, Math.min(end, estimatePageForSurahAyah(nextAy.s, nextAy.a)));
      updateDetachedSabaq({
        targetRange: nextRange,
        jumpFrontier: { mode: cur.mode, currentPage: nextPg, subSlot: 0, surahNum: nextAy.s, startAyah: nextAy.a }
      }, false, `TARGET SAMPAI HALAMAN ${end}`, false);
    } else {
      const resumePg = Math.min(end, cur.currentPage + 1);
      const resumeRef = getPageEdgeAyah(resumePg, 'start');
      updateDetachedSabaq({
        targetRange: nextRange,
        jumpFrontier: { mode: cur.mode, currentPage: resumePg, subSlot: 0, surahNum: resumeRef.s, startAyah: resumeRef.a }
      }, false, `TARGET SAMPAI HALAMAN ${end}`, false);
    }
    return;
  }
  updateDetachedSabaq({ targetRange: nextRange }, false, `TARGET SAMPAI HALAMAN ${end}`, false);
});

dom.inpSabaqPage.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const tr = cur.targetRange;
  let pg = Math.round(Number(dom.inpSabaqPage.value));
  if (!Number.isFinite(pg)) pg = cur.currentPage;
  pg = Math.max(tr.startPage, Math.min(tr.endPage, pg));
  const changedPage = pg !== cur.currentPage;
  const edgeRef = changedPage ? getPageEdgeAyah(pg, 'start') : { s: cur.surahNum, a: cur.startAyah };
  const pagePrefix = state.hifzEnabled ? 'HALAMAN SABAQ' : 'HALAMAN BACAAN';
  updateDetachedSabaq({
    jumpFrontier: {
      mode: cur.mode,
      currentPage: pg,
      subSlot: changedPage ? 0 : cur.subSlot,
      surahNum: edgeRef.s,
      startAyah: edgeRef.a
    }
  }, true, `${pagePrefix} ${pg} DIATUR`);
});

document.querySelectorAll('#sabaqHalfSlotRow .sslot-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const state = store.getState();
    const cur = deriveActiveFrontier(state);
    const slot = Number(btn.getAttribute('data-sslot')) || 0;
    const posLabel = state.hifzEnabled ? 'POSISI SABAQ DIPERBARUI' : 'POSISI BACAAN DIPERBARUI';
    updateDetachedSabaq({
      jumpFrontier: { mode: cur.mode, currentPage: cur.currentPage, subSlot: slot, surahNum: cur.surahNum, startAyah: cur.startAyah }
    }, true, posLabel);
  });
});

dom.inpSabaqPagesPerDay.addEventListener('change', () => {
  let n = Math.round(Number(dom.inpSabaqPagesPerDay.value));
  if (!Number.isFinite(n) || n < 1) n = 1;
  if (n > 20) n = 20;
  updateDetachedSabaq({ pagesPerDay: n }, false, `TARGET: ${n} HALAMAN/HARI`);
});

dom.selSabaqSurah.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const tr = cur.targetRange;
  const sNum = Number(dom.selSabaqSurah.value) || 1;
  if (sNum > tr.endSurah || (sNum === tr.endSurah && 1 > tr.endAyah)) {
    showDrawerToast('SURAH MULAI HARUS SEBELUM SURAH AKHIR TARGET');
    syncSettingsDrawerUI();
    return;
  }
  const estPg = estimatePageForSurahAyah(sNum, 1);
  const inTarget = sNum > tr.startSurah || (sNum === tr.startSurah && 1 >= tr.startAyah);
  const nextRange = normalizeTargetRange({
    ...tr,
    targetJuz: inTarget ? tr.targetJuz : 0,
    startPage: inTarget ? tr.startPage : Math.max(1, Math.min(tr.endPage, estPg)),
    startSurah: inTarget ? tr.startSurah : sNum,
    startAyah: inTarget ? tr.startAyah : 1
  });
  updateDetachedSabaq({
    targetRange: nextRange,
    jumpFrontier: {
      mode: cur.mode,
      currentPage: Math.max(nextRange.startPage, Math.min(nextRange.endPage, estPg)),
      subSlot: 0,
      surahNum: sNum,
      startAyah: 1
    }
  }, true, `${getSurahByNumber(sNum).name.toUpperCase()} DIPILIH`, !inTarget);
});

dom.inpSabaqStartAyah.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const tr = cur.targetRange;
  const maxA = getSurahByNumber(cur.surahNum).ayahs;
  let a = Math.round(Number(dom.inpSabaqStartAyah.value));
  if (!Number.isFinite(a) || a < 1) a = 1;
  if (a > maxA) a = maxA;
  if (cur.surahNum > tr.endSurah || (cur.surahNum === tr.endSurah && a > tr.endAyah)) {
    showDrawerToast('AYAT MULAI HARUS SEBELUM AYAT AKHIR TARGET');
    syncSettingsDrawerUI();
    return;
  }
  const estPg = estimatePageForSurahAyah(cur.surahNum, a);
  const inTarget = cur.surahNum > tr.startSurah || (cur.surahNum === tr.startSurah && a >= tr.startAyah);
  const nextRange = normalizeTargetRange({
    ...tr,
    targetJuz: inTarget ? tr.targetJuz : 0,
    startPage: inTarget ? tr.startPage : Math.max(1, Math.min(tr.endPage, estPg)),
    startSurah: inTarget ? tr.startSurah : cur.surahNum,
    startAyah: inTarget ? tr.startAyah : a
  });
  updateDetachedSabaq({
    targetRange: nextRange,
    jumpFrontier: {
      mode: cur.mode,
      currentPage: Math.max(nextRange.startPage, Math.min(nextRange.endPage, estPg)),
      subSlot: 0,
      surahNum: cur.surahNum,
      startAyah: a
    }
  }, true, `AYAT MULAI ${a} DIATUR`, !inTarget);
});

dom.selSabaqEndSurah.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const tr = cur.targetRange;
  const endSurah = Number(dom.selSabaqEndSurah.value) || 114;
  const maxAyah = getSurahByNumber(endSurah).ayahs;
  const endAyah = endSurah === tr.endSurah ? Math.min(tr.endAyah, maxAyah) : maxAyah;
  const beforeStart = endSurah < tr.startSurah || (endSurah === tr.startSurah && endAyah < tr.startAyah);
  const beforeCur = cur.mode === 'ayah' && (endSurah < cur.surahNum || (endSurah === cur.surahNum && endAyah < cur.startAyah));
  if (beforeStart || beforeCur) {
    showDrawerToast('SURAH AKHIR HARUS SETELAH POSISI SAAT INI');
    syncSettingsDrawerUI();
    return;
  }
  const endPage = estimatePageForSurahAyah(endSurah, endAyah);
  const unchangedEnd = endSurah === tr.endSurah && endAyah === tr.endAyah;
  const nextRange = normalizeTargetRange({
    ...tr,
    targetJuz: unchangedEnd ? tr.targetJuz : 0,
    endSurah,
    endAyah,
    endPage: unchangedEnd ? tr.endPage : Math.max(tr.startPage, endPage)
  });
  const expandedDone = !state.hifzEnabled && cur.targetCompleted && !cur.sabaqCompleted
    && (endSurah > tr.endSurah || (endSurah === tr.endSurah && endAyah > tr.endAyah));
  const patch = { targetRange: nextRange };
  if (expandedDone) {
    const sPrev = getSurahByNumber(tr.endSurah);
    const nxt = tr.endAyah < sPrev.ayahs
      ? { s: tr.endSurah, a: tr.endAyah + 1 }
      : (tr.endSurah < 114 ? { s: tr.endSurah + 1, a: 1 } : null);
    if (nxt) {
      patch.jumpFrontier = {
        mode: cur.mode,
        currentPage: estimatePageForSurahAyah(nxt.s, nxt.a),
        subSlot: 0,
        surahNum: nxt.s,
        startAyah: nxt.a
      };
    }
  }
  updateDetachedSabaq(patch, false, `TARGET AKHIR ${getSurahByNumber(endSurah).name.toUpperCase()} DIATUR`, false);
});

dom.inpSabaqEndAyah.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const tr = cur.targetRange;
  const maxAyah = getSurahByNumber(tr.endSurah).ayahs;
  let endAyah = Math.round(Number(dom.inpSabaqEndAyah.value));
  if (!Number.isFinite(endAyah) || endAyah < 1) endAyah = 1;
  endAyah = Math.min(maxAyah, endAyah);
  const beforeStart = tr.endSurah < tr.startSurah || (tr.endSurah === tr.startSurah && endAyah < tr.startAyah);
  const beforeCur = cur.mode === 'ayah' && (tr.endSurah < cur.surahNum || (tr.endSurah === cur.surahNum && endAyah < cur.startAyah));
  if (beforeStart || beforeCur) {
    showDrawerToast('AYAT AKHIR HARUS SETELAH POSISI SAAT INI');
    syncSettingsDrawerUI();
    return;
  }
  const endPage = estimatePageForSurahAyah(tr.endSurah, endAyah);
  const unchangedEnd = endAyah === tr.endAyah;
  const nextRange = normalizeTargetRange({
    ...tr,
    targetJuz: unchangedEnd ? tr.targetJuz : 0,
    endAyah,
    endPage: unchangedEnd ? tr.endPage : Math.max(tr.startPage, endPage)
  });
  const patch = { targetRange: nextRange };
  if (!state.hifzEnabled && cur.targetCompleted && !cur.sabaqCompleted && endAyah > tr.endAyah) {
    const sPrev = getSurahByNumber(tr.endSurah);
    const nxt = tr.endAyah < sPrev.ayahs
      ? { s: tr.endSurah, a: tr.endAyah + 1 }
      : (tr.endSurah < 114 ? { s: tr.endSurah + 1, a: 1 } : null);
    if (nxt) {
      patch.jumpFrontier = {
        mode: cur.mode,
        currentPage: estimatePageForSurahAyah(nxt.s, nxt.a),
        subSlot: 0,
        surahNum: nxt.s,
        startAyah: nxt.a
      };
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
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const tr = cur.targetRange;
  let pg = Math.round(Number(dom.inpSabaqApproxPage.value));
  if (!Number.isFinite(pg)) pg = cur.currentPage;
  pg = Math.max(tr.startPage, Math.min(tr.endPage, pg));
  if (cur.mode === 'ayah') {
    const onPage = getAyahsOnPage(pg);
    if (onPage.length > 0) {
      const clamped = onPage.filter((x) =>
        (x.s > tr.startSurah || (x.s === tr.startSurah && x.a >= tr.startAyah))
        && (x.s < tr.endSurah || (x.s === tr.endSurah && x.a <= tr.endAyah))
      );
      const pick = clamped.length
        ? clamped[0]
        : (pg <= estimatePageForSurahAyah(tr.startSurah, tr.startAyah)
            ? { s: tr.startSurah, a: tr.startAyah }
            : { s: tr.endSurah, a: tr.endAyah });
      updateDetachedSabaq({
        jumpFrontier: { mode: cur.mode, currentPage: pg, subSlot: 0, surahNum: pick.s, startAyah: pick.a }
      }, true, `HALAMAN PERKIRAAN ${pg} DIATUR`);
      return;
    }
  }
  updateDetachedSabaq({
    jumpFrontier: { mode: cur.mode, currentPage: pg, subSlot: 0, surahNum: cur.surahNum, startAyah: cur.startAyah }
  }, true, `HALAMAN PERKIRAAN ${pg} DIATUR`);
});

dom.toggleSundaySabaqBtn.addEventListener('click', () => {
  const nextSun = !Boolean(store.getState().sundayNewSabaq);
  updateDetachedSabaq({ sundayNewSabaq: nextSun }, false, nextSun ? 'MINGGU: SABAQ BARU AKTIF' : 'MINGGU: EVALUASI SAJA');
});

const hifzModeToggleBtnEl = document.getElementById('hifzModeToggleBtn');

if (hifzModeToggleBtnEl) {
  hifzModeToggleBtnEl.addEventListener('click', () => {
    const nextState = store.dispatch({ type: 'TOGGLE_HIFZ_MODE' });
    showDrawerToast(nextState.hifzEnabled ? 'MODE HAFALAN' : 'MODE BACAAN');
  });
}

if (dom.sabaqFreezeToggleBtn) {
  dom.sabaqFreezeToggleBtn.addEventListener('click', () => applySabqiFreezeToggle(!store.getState().sabaqFrozen));
}

dom.lvMaghribToggle.addEventListener('click', () => {
  const nextState = store.dispatch({ type: 'UPDATE_MANZIL_SETTINGS', op: 'toggle_lv_maghrib' });
  showDrawerToast(nextState.lvMaghribEnabled ? 'MANZIL MAGHRIB AKTIF' : 'MANZIL MAGHRIB NONAKTIF');
});

document.querySelectorAll('.lvpace-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextPace = Number(btn.getAttribute('data-lvpace')) === 20 ? 20 : 10;
    if (nextPace === 20 && !store.getState().lvMaghribEnabled) {
      showDrawerToast('AKTIFKAN MANZIL MAGHRIB UNTUK 20 HALAMAN/HARI');
      return;
    }
    store.dispatch({ type: 'UPDATE_MANZIL_SETTINGS', op: 'set_lv_pace', pace: nextPace });
    showDrawerToast(`TARGET MANZIL < 7 JUZ: ${nextPace} HALAMAN/HARI`);
  });
});

dom.hvMaghribToggle.addEventListener('click', () => {
  if (hvPace(store.getState()) === 2) { showDrawerToast('2 JUZ/HARI MEWAJIBKAN MANZIL MAGHRIB'); return; }
  const nextState = store.dispatch({ type: 'UPDATE_MANZIL_SETTINGS', op: 'toggle_hv_maghrib' });
  showDrawerToast(nextState.HighVolumeMaghribOn ? 'MANZIL MAGHRIB (> 7 JUZ) AKTIF' : 'MANZIL MAGHRIB NONAKTIF');
});

document.querySelectorAll('.hvpace-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const pace = Number(btn.getAttribute('data-hvpace')) === 2 ? 2 : 1;
    store.dispatch({ type: 'UPDATE_MANZIL_SETTINGS', op: 'set_hv_pace', pace });
    showDrawerToast(`TARGET > 7 JUZ: ${pace} JUZ/HARI`);
  });
});

function bindPrayerTimeInput(el, key) {
  el.addEventListener('change', () => {
    if (!el.value) return;
    store.dispatch({
      type: 'UPDATE_PRAYER',
      manualTimeKey: key,
      manualTimeVal: el.value,
      meta: { activeOnlySettings: true }
    });
    showDrawerToast(`${key.toUpperCase()} DIATUR KE ${el.value}`);
  });
}

bindPrayerTimeInput(dom.inpSubuh, 'subuh');
bindPrayerTimeInput(dom.inpDzuhur, 'dzuhur');
bindPrayerTimeInput(dom.inpAshar, 'ashar');
bindPrayerTimeInput(dom.inpMaghrib, 'maghrib');
bindPrayerTimeInput(dom.inpIsya, 'isya');

dom.gpsMethodSelect.addEventListener('change', () => {
  store.dispatch({
    type: 'UPDATE_PRAYER',
    gpsMethod: dom.gpsMethodSelect.value,
    meta: { activeOnlySettings: true }
  });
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

const selRoutineProfileEl = document.getElementById('selRoutineProfile');

if (selRoutineProfileEl) {
  selRoutineProfileEl.addEventListener('change', () => {
    const prevState = store.getState();
    const nextId = ROUTINE_PROFILE_IDS.includes(selRoutineProfileEl.value) ? selRoutineProfileEl.value : 'profile_1';
    if (nextId === prevState.activeRoutineProfileId) return;
    closeUnifiedBlockEditor();
    const nextState = store.dispatch({ type: 'SWITCH_PROFILE', profileId: nextId });
    const profName = (nextState.routineProfiles[nextId] && nextState.routineProfiles[nextId].name) || nextId;
    showDrawerToast(`PROFIL AKTIVITAS: ${profName.toUpperCase()}`);
  });
}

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
    toggleUnifiedEditorDay(btn.dataset.ucday);
  });
});

document.getElementById('selUnifiedAfterBlock').addEventListener('change', syncUnifiedEditorSubUI);

document.getElementById('inpUnifiedWindowMins').addEventListener('change', syncUnifiedEditorSubUI);

document.getElementById('selUnifiedConflictPolicy').addEventListener('change', syncUnifiedEditorSubUI);

document.getElementById('toggleUnifiedFlexBtn').addEventListener('click', toggleUnifiedEditorFlexible);

document.getElementById('toggleUnifiedStartGatedBtn').addEventListener('click', toggleUnifiedEditorStartGated);

document.getElementById('toggleUnifiedHifzBtn').addEventListener('click', toggleUnifiedEditorHifz);

document.getElementById('toggleUnifiedCommuteBtn').addEventListener('click', toggleUnifiedEditorCommute);

dom.exportScheduleBtn.addEventListener('click', () => {
  const syncedState = syncActiveRoutineProfileStore(store.getState());
  const exportPayload = buildExportBundle(syncedState, getActiveLVPace(syncedState));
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
      const result = validateAndParseBundle(parsed, { getSabqiUnits });
      if (!result.ok) { showDrawerToast(`UPLOAD GAGAL: ${result.errors[0]}`); return; }

      setPreviewSubStep(0);
      setActiveSpanIndex(0);
      setLastSpanContextKey('');
      setCustomHifzPartIndex(0);
      setLastCustomHifzContextKey('');
      setPendingNavToLastSpan(false);
      firedAlarmKeys.clear();
      syncWakeLock(false);
      store.dispatch({ type: 'IMPORT_STATE', bundle: parsed, parsedPatch: result.statePatch, now: new Date() });
      showDrawerToast('JADWAL DIUPLOAD & TERVALIDASI');
    } catch (err) {
      showDrawerToast('KESALAHAN PARSING JSON');
    }
  };
  reader.readAsText(file);
});

dom.toggleTimerAlarmBtn.addEventListener('click', () => {
  unlockAudioContext();
  const nextState = store.dispatch({ type: 'TOGGLE_TIMER_ALARM' });
  showDrawerToast(nextState.timerAlarmEnabled ? 'ALARM TIMER: AKTIF' : 'ALARM TIMER: NONAKTIF');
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
  store.dispatch({ type: 'SET_THEME', themePreference: dom.themePreferenceSelect.value });
});

dom.testTimerAlarmBtn.addEventListener('click', () => {
  playTimerClockChime(true);
  showDrawerToast('ALARM DIBUNYIKAN');
});

dom.resetTodayBtn.addEventListener('click', () => {
  firedAlarmKeys.clear();
  syncWakeLock(false);
  store.dispatch({ type: 'RESET_TODAY' });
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

restoreFromIndexedDBIfNeeded(() => {
  applyThemePreference();
  render();
  if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) syncSettingsDrawerUI();
  maybeRefreshGpsOnBoot();
});

render();

if (typeof window.matchMedia === 'function') {
  const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemThemeChange = () => {
    if (store.getState().themePreference === 'system') applyThemePreference();
  };
  if (typeof systemThemeQuery.addEventListener === 'function') systemThemeQuery.addEventListener('change', onSystemThemeChange);
  else if (typeof systemThemeQuery.addListener === 'function') systemThemeQuery.addListener(onSystemThemeChange);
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
  getState: () => store.getState(),
  dispatch: (action) => store.dispatch(action),
  setState: (patch) => store.dispatch({
    type: 'PATCH_ENGINE_STATE',
    patch,
    meta: { skipPersist: true, skipNotify: true }
  }),
  resetState: (fresh) => {
    setPreviewSubStep(0);
    setActiveSpanIndex(0);
    setLastSpanContextKey('');
    setCustomHifzPartIndex(0);
    setLastCustomHifzContextKey('');
    setPendingNavToLastSpan(false);
    firedAlarmKeys.clear();
    return store.dispatch({ type: 'RESET_ENGINE_STATE', fresh });
  },
  getSchedule: (now = new Date(), ahead = 0, isPreview = false) => buildDailySchedule(store.getState(), now, ahead, isPreview),
  getSelection: (now = new Date()) => getCurrentOrNextBlock(store.getState(), now),
  getPrescription: (now = new Date(), ahead = 0, isPreview = false) => getHifzPrescription(store.getState(), now, ahead, isPreview),
  formatReadingTargetForDisplay,
  evaluateAlarms: (now = new Date()) => evaluateStartGatedAlarms(now),
  render,
  syncSettingsDrawerUI,
  setSettingsCategory
};

if (typeof __DEV__ !== 'undefined' && __DEV__) {
  globalThis.estimatePageForSurahAyah = estimatePageForSurahAyah;
  globalThis.__ROUTINE_ENGINE__._testCtx = {
    toMinutes,
    minutesToHHMM,
    escapeHtml,
    SURAHS_114,
    QURAN_30_JUZ,
    MUSHAF_PAGE_AYAH_COUNTS,
    MUSHAF_PAGE_START_CUM,
    getSurahByNumber,
    getCumulativeAyahIndex,
    getSurahAyahFromCumIndex,
    estimatePageForSurahAyah,
    getAyahsOnPage,
    getPageEdgeAyah,
    toGlobalLineIndex,
    fromGlobalLineIndex,
    setMushafLineMapFromPagesForTest,
    parseQuranMushafAsset,
    pushUndo,
    createDefaultState,
    normalizeState,
    buildExportBundle,
    validateAndParseBundle,
    saveState,
    computeAstronomicalPrayerTimes,
    parsePriorJuzList,
    getDefaultTargetRange,
    normalizeTargetRange,
    normalizeTargetConfig,
    getTargetRangeFromJuzPreset,
    getCustomPageRangePatch,
    getPageLineBounds,
    getPageDivisionLineRange,
    resolveMushafLineRangeForPage,
    getMushafLineBoundaryAyah,
    findMushafAyahLine,
    getBoundaryRefForPageLine,
    formatPageLineBoundary,
    formatSurahAyahBoundary,
    buildLineGroupSpans,
    getPartialSpanCumRanges,
    getPagesAndPartialsHighlight,
    stepAyahBack,
    getPartialStartLine,
    getPartialEndLine,
    areGlobalLinesContiguous,
    formatMemorizedUnitShort,
    getUnitCoveredLineRanges,
    getUnitCoveredAyahRanges,
    normalizeMemorizedUnit,
    normalizeMemorizedUnits,
    insertMemorizedUnit,
    deriveActiveFrontier,
    getSabaqHighlight,
    describeCurrentSabaqUnit,
    synthesizePreviousSabaqUnit,
    buildBackfilledMemorizedUnits,
    computeModeSwitchFrontier,
    getSabqiUnitPageSpan,
    getSabqiUnitLineRange,
    getSabqiUnitCumRanges,
    getSabqiUnits,
    extractSabqiUnitBound,
    getSabqiSpans,
    getSabqiCoveredPageSet,
    projectManzilFromMemorizedUnits,
    getAllPartialPageSpans,
    getPartialPageSpan,
    getGraduatedFullPages,
    getUnclampedGraduatedNewPage,
    getMaxGraduatedNewPage,
    graduateAgedSabqiUnits,
    getActiveLVPace,
    getLVManzilContext,
    getLVManzilSlice,
    advanceLowVolumeManzilCursor,
    shiftLowVolumeManzilCursor,
    getHighVolumeMemorizedJuzList,
    getHVContext,
    getHighVolumeDailyRange,
    getHighVolumePrevCursor,
    getSabaqPaceWarning,
    getHifzPrescription,
    getDailySabqiStatus,
    getActiveQuranHifzTarget,
    fitQuranMushafLines
  };
}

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
  quranReaderDom.scroll.addEventListener('scroll', scheduleQuranScrollSync, { passive: true });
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

  const selUnifiedDayEl = document.getElementById('selUnifiedDay');
  if (selUnifiedDayEl) {
    selUnifiedDayEl.addEventListener('change', () => {
      setSelectedScheduleDay(Number(selUnifiedDayEl.value) || 0);
      closeUnifiedBlockEditor();
      renderUnifiedScheduleTab();
    });
  }

  const selUnifiedAnchorEl = document.getElementById('selUnifiedAnchor');
  if (selUnifiedAnchorEl) {
    selUnifiedAnchorEl.addEventListener('change', () => {
      setUnifiedEditorAnchorType(selUnifiedAnchorEl.value || 'fixed');
      syncUnifiedEditorSubUI();
    });
  }

  const selSabaqModeEl = document.getElementById('selSabaqMode');
  if (selSabaqModeEl) {
    selSabaqModeEl.addEventListener('change', () => {
      const state = store.getState();
      const newMode = selSabaqModeEl.value;
      const modePrefix = state.hifzEnabled ? 'MODE SABAQ' : 'MODE BACAAN';
      const switched = computeModeSwitchFrontier(state, newMode);
      const patch = { sabaqMode: newMode };
      if (!state.hifzEnabled) {
        patch.jumpFrontier = switched;
      }
      updateDetachedSabaq(patch, false, `${modePrefix}: ${newMode.replace('_', ' ').toUpperCase()}`);
    });
  }

  const selSabaqQuarterSlotEl = document.getElementById('selSabaqQuarterSlot');
  if (selSabaqQuarterSlotEl) {
    selSabaqQuarterSlotEl.addEventListener('change', () => {
      const state = store.getState();
      const cur = deriveActiveFrontier(state);
      const slot = Number(selSabaqQuarterSlotEl.value) || 0;
      const posLabel = state.hifzEnabled ? 'POSISI SABAQ DIPERBARUI' : 'POSISI BACAAN DIPERBARUI';
      updateDetachedSabaq({
        jumpFrontier: { mode: cur.mode, currentPage: cur.currentPage, subSlot: slot, surahNum: cur.surahNum, startAyah: cur.startAyah }
      }, true, posLabel);
    });
  }

  const selPrayerSourceEl = document.getElementById('selPrayerSource');
  if (selPrayerSourceEl) {
    selPrayerSourceEl.addEventListener('change', () => {
      const prevSource = store.getState().prayerSource;
      const nextSrc = selPrayerSourceEl.value === 'gps' ? 'gps' : 'manual';
      if (nextSrc !== 'gps') cancelPendingGpsRequest();
      store.dispatch({
        type: 'UPDATE_PRAYER',
        prayerSource: nextSrc,
        meta: { activeOnlySettings: true }
      });
      showDrawerToast(`SUMBER SHALAT: ${nextSrc.toUpperCase()}`);
      if (nextSrc === 'gps' && prevSource !== 'gps' && window.RutinitasAndroid) {
        requestGpsLocation({ silent: false });
      }
    });
  }

  const selSubuhOffsetEl = document.getElementById('selSubuhOffset');
  if (selSubuhOffsetEl) {
    selSubuhOffsetEl.addEventListener('change', () => {
      const off = Number(selSubuhOffsetEl.value);
      const nextState = store.dispatch({
        type: 'UPDATE_PRAYER',
        subuhOffsetMins: Number.isFinite(off) ? off : 15,
        meta: { activeOnlySettings: true }
      });
      showDrawerToast(`JEDA SUBUH: +${nextState.subuhOffsetMins} MENIT`);
    });
  }

  syncBottomNavPill();
  syncCompactSelects();
})();

enhanceAllCustomSelects();