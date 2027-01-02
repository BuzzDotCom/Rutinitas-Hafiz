import { getLocalDateString, toMinutes, minutesToHHMM, escapeHtml, formatDisplayTime } from './lib/time.js';
import { ROUTINE_PROFILE_IDS, STORAGE_KEY } from './state/constants.js';
import { SURAHS_114, QURAN_30_JUZ, getSurahByNumber, getCumulativeAyahIndex, getSurahAyahFromCumIndex, MUSHAF_PAGE_AYAH_COUNTS, MUSHAF_PAGE_START_CUM, estimatePageForSurahAyah, getAyahsOnPage, getPageEdgeAyah } from './data/mushaf.js';
import { quranMushafData, parseQuranMushafAsset } from './data/mushaf-loader.js';
import { toGlobalLineIndex, fromGlobalLineIndex, getRealPageAyahLineBounds, areLinesContiguousOnPage, setMushafLineMapFromPagesForTest } from './data/mushaf-line-map.js';
import { store, uiState, uiStore } from './state/store.js';
import { pushUndo } from './state/reducer.js';
import { syncActiveRoutineProfileStore, formatAnchorHuman } from './domain/routine-model.js';
import { computeAstronomicalPrayerTimes } from './domain/prayer-calc.js';
import { parsePriorJuzList, areGlobalLinesContiguous, inferLineUnitMode, getUnitCoveredLineRanges, getUnitCoveredAyahRanges, getMergedCoveredLineRangesForUnits, getMergedCoveredAyahRangesForUnits, normalizeMemorizedUnit, normalizeMemorizedUnits, insertMemorizedUnit } from './domain/interval-math.js';
import { getDefaultTargetRange, normalizeTargetRange, normalizeTargetConfig, getTargetRangeFromJuzPreset, getCustomPageRangePatch, getPageLineBounds, getPageDivisionLineRange, resolveMushafLineRangeForPage, getMushafLineBoundaryAyah, findMushafAyahLine, getBoundaryRefForPageLine, formatPageLineBoundary, formatSurahAyahBoundary, buildLineGroupSpans, getPartialSpanCumRanges, getPagesAndPartialsHighlight, stepAyahBack, getPartialStartLine, getPartialEndLine, formatMemorizedUnitShort, deriveActiveFrontier, getSabaqHighlight, describeCurrentSabaqUnit, synthesizePreviousSabaqUnit, buildBackfilledMemorizedUnits, computeModeSwitchFrontier, clipMemorizedUnitsSabqiToRange, planSabaqTargetJuzChange, planSabaqRangeStartChange, planSabaqRangeEndChange, planSabaqPageChange, planSabaqSlotChange, planSabaqPagesPerDayChange, planSabaqSurahChange, planSabaqStartAyahChange, planSabaqEndSurahChange, planSabaqEndAyahChange, planSabaqAyahsPerDayChange, planSabaqApproxPageChange, planSabaqModeChange, planSundaySabaqToggle } from './domain/sabaq-engine.js';
import { getSabqiUnitPageSpan, getSabqiUnitLineRange, getSabqiUnitCumRanges, getSabqiUnits, getSabqiListHighlight, getSabqiRangeSummary, extractSabqiUnitBound, getSabqiSpans, getSabqiCoveredPageSet, projectManzilFromMemorizedUnits, getAllPartialPageSpans, getPartialPageSpan, getGraduatedFullPages, getUnclampedGraduatedNewPage, getMaxGraduatedNewPage, graduateAgedSabqiUnits } from './domain/sabqi-engine.js';
import {
  resolveAutoHifzPhase,
  getActiveLVPace,
  getLVManzilContext,
  getManzilPageCursor,
  getManzilJuzCursor,
  getLVManzilSlice,
  advanceLowVolumeManzilCursor,
  shiftLowVolumeManzilCursor,
  getHighVolumeMemorizedJuzList,
  getHVContext,
  getHighVolumeDailyRange,
  getHighVolumePrevCursor,
  hvPace,
  getSabaqPaceWarning,
  getHifzPrescription,
  formatReadingTargetForDisplay,
  getPrimaryHifzWindowMins,
  getDawnHifzStepDurations,
  getReadingDurationMins
} from './domain/manzil-engine.js';
import { getDayBounds, getDailySabqiStatus, buildDailySchedule, getBlockTimerKey, getCurrentOrNextBlock } from './domain/schedule-engine.js';
import {
  IBADAH_PRESETS,
  IBADAH_PRESET_IDS,
  IBADAH_PRAYER_KEYS,
  IBADAH_SUNNAH_IDS,
  IBADAH_MAX_LOG_DAYS,
  hasAnyIbadahPresetEnabled,
  getIbadahPresetsForDay,
  getActivePrayerWindowKey,
  getElapsedPrayerKeysForDate,
  pruneIbadahLogs,
  computeIbadahStats,
  normalizeIbadahPresets,
  normalizeIbadahLogs
} from './domain/ibadah.js';
import { saveState, loadState, runStartupRecoveryGate, restoreFromIndexedDBIfNeeded, flushPendingIDBBackup, flushPendingNativeBackup, configureBackupExtraStores, archiveBackupBeforeReset, archiveBackupBeforeImport, getNativeBackupStatusMeta } from './state/persistence.js';
import { createDefaultState, normalizeState, validateAndParseBundle, buildExportBundle, buildFullBackupEnvelope, verifyAndParseFullBackupEnvelope, sha256Hex } from './state/schema.js';
import { hydrateCanonicalState } from './state/hydration.js';
import { t, applyStaticDomTranslations, normalizeLang, getPrayerLabel, formatProfileDisplayName } from './i18n/index.js';
import { dom, quranReaderDom } from './ui/dom-refs.js';
import { getAndroidBridge, hasAndroidBridge } from './platform/android-native.js';
import { applyThemePreference, syncLanguageToAndroid, syncTimerAlarmsToAndroid, forgetSyncedTimerAlarm, renderLockScreenActivationHint, getLauncherBridgeState, syncLauncherModeUI, syncAndroidSurfacePreferences, syncAndroidSurfacePreferencesOnResume, syncAndroidSurfacePreferencesOnCheck, syncAlarmAudioWarningOnly, triggerTapFeedback } from './platform/android-bridge.js';
import { firedAlarmKeys, unlockAudioContext, playTimerClockChime, syncWakeLock, evaluateStartGatedAlarms, consumeAndroidFiredAlarms, suppressExpiredTimersSilently, setForegroundTimerCancelHandler } from './platform/alarm-wakelock.js';
import { cancelPendingGpsRequest, applyGpsCoordinates, requestGpsLocation, setGpsToastHandler, maybeRefreshGpsOnBoot } from './platform/gps.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers, enhanceAllCustomSelects, setPriorJuzPopoverCloser } from './ui/custom-select.js';
import { bindHelpManualEvents, openHelpManual, closeHelpManual, renderHelpManual, setHelpManualUiCallbacks } from './ui/help-manual.js';
import { bindIbadahStatsEvents, openIbadahStats, closeIbadahStats, renderIbadahStatsIfOpen, setIbadahStatsUiCallbacks } from './ui/ibadah-stats.js';
import { renderHome, renderHeartbeat, flushHomeRenderIfDirty } from './ui/home-renderer.js';
import { pendingDeleteRoutineId, unifiedEditingBlockId, closeUnifiedBlockEditor, setUnifiedEditorAnchorType, toggleUnifiedEditorDay, toggleUnifiedEditorFlexible, toggleUnifiedEditorStartGated, toggleUnifiedEditorHifz, toggleUnifiedEditorCommute, syncUnifiedEditorSubUI, openUnifiedBlockEditor, saveUnifiedBlockFromEditor, closeDeleteConfirmModal, deleteCustomRoutineById, renderUnifiedScheduleTab, setScheduleCategoryFilter, setScheduleEditorUiCallbacks } from './ui/schedule-editor.js';
import { sabaqAccordionOpen, manzilAccordionOpen, advancedSettingsAccordionOpen, priorJuzCheckboxEls, pendingJuzSwitch, showDrawerToast, setSettingsCategory, syncSettingsDrawerUI, syncTimerAlarmDesc, refreshHifzCorpusTab, prewarmHifzCorpusIfIdle, populateSurahDropdown, applySabqiFreezeToggle, commitPendingSettingsInputs, openSettingsDrawer, closeJuzSwitchConfirmModal, openJuzSwitchConfirmModal, closeSettingsDrawer, setHifzAccordion, syncPriorJuzCheckboxesUI, applyPriorJuzList, closePriorJuzPopover, openPriorJuzPopover, setManzilDayDirect, updateDetachedSabaq, syncCompactSelects, setSettingsDrawerUiCallbacks } from './ui/settings-drawer.js';
import { quranCurrentPage, quranActiveHighlight, quranPrefs, replaceQuranPrefs, isQuranHifzHiddenMode, setQuranHifzHiddenMode, toggleQuranHifzHiddenMode, toggleQuranHifzStyle, setQuranHifzMode, toggleQuranHifzMode, isQuranHifzModePopoverOpen, toggleQuranHifzModePopover, closeQuranHifzModePopover, revealNextQuranHifzWord, revealNextQuranHifzAyah, rewindPrevQuranHifzAyah, getActiveQuranHifzTarget, fitQuranMushafLines, invalidateQuranFitCache, ensureQuranPickersPopulated, openQuranSearchOverlay, closeQuranSearchOverlay, renderQuranPage, animateQuranPageStep, openQuranReader, closeQuranReader, jumpToQuranReference, scheduleQuranScrollSync, bindQuranSwipeEvents, syncQuranHifzUI, suppressQuranReaderTapFor, isAyahHiddenInHifz, captureQuranReaderSnapshot, restoreQuranReaderSnapshot, syncQuranHeaderChromeAfterAyahView } from './ui/quran-reader.js';
import { isAyahViewOpen, openAyahView, closeAyahView, stepAyahView, setAyahViewCallbacks } from './ui/quran-ayah-view.js';
import { NAV_ORDER, getRealCurrentNavView, driveBottomNavVisual, syncBottomNavVisual } from './ui/bottom-nav.js';
import { handleDawnStepPass, handleDawnStepRepeat, handleStepBack, shiftActiveSpanIndex, openQuranForActiveSpan, handleNavSpanStep, handleGateDecision } from './actions/hifz-actions.js';

const isQuranOnlyMode = (() => {
  try {
    if (typeof window === 'undefined' || !window.location || typeof window.location.search !== 'string') return false;
    return new URLSearchParams(window.location.search).get('quranOnly') === '1';
  } catch (_) {
    return false;
  }
})();

let lastKeySubmitFeedbackAtMs = 0;

function triggerKeySubmitFeedback() {
  const nowMs = Date.now();
  if (nowMs - lastKeySubmitFeedbackAtMs < 150) return;
  const st = store.getState();
  const mode = (st && st.tapFeedbackMode) || 'haptic';
  if (mode === 'off') return;
  lastKeySubmitFeedbackAtMs = nowMs;
  triggerTapFeedback(mode, false);
}

function applyThemeAndClearBootBg() {
  applyThemePreference();
  if (typeof document !== 'undefined' && document.documentElement && document.documentElement.style) {
    document.documentElement.style.backgroundColor = '';
  }
}

function applyDevicePerformanceClass() {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const cls = document.documentElement.classList;
  const isApk = hasAndroidBridge();
  cls.toggle('is-android-apk', isApk);
  // [PERF-ANDROID-WEBVIEW-CLASS] Activate android-webview CSS fast paths whenever RutinitasAndroid is present.
  if (isApk) {
    cls.add('android-webview');
  }
  cls.remove('low-end-device', 'mid-low-device');
  const metrics = (typeof window !== 'undefined' && window.__ANDROID_DEVICE_METRICS__) || null;
  if (metrics && typeof metrics === 'object') {
    const isLowRam = Boolean(metrics.isLowRam);
    const memClass = Number(metrics.memoryClass) || 0;
    const lowEnd = isLowRam || (memClass > 0 && memClass <= 128);
    const midLow = !lowEnd && memClass > 0 && memClass <= 256;
    if (lowEnd) {
      cls.add('low-end-device');
    } else if (midLow) {
      cls.add('mid-low-device');
    }
    return;
  }
  const isCoarseTouch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  if (!isCoarseTouch) {
    return;
  }
  const mem = Number(navigator && navigator.deviceMemory) || 0;
  const cores = Number(navigator && navigator.hardwareConcurrency) || 0;
  if ((mem > 0 && mem <= 4) || (cores > 0 && cores <= 4)) {
    cls.add('low-end-device');
  }
}
if (typeof window !== 'undefined') {
  window.__applyDevicePerformanceClass = applyDevicePerformanceClass;
}

function bindQuranReaderEvents() {
  if (quranReaderDom.pagePicker) {
    quranReaderDom.pagePicker.addEventListener('change', () => {
      const nextPage = Number(quranReaderDom.pagePicker.value);
      if (quranMushafData && nextPage >= 1 && nextPage <= 604) {
        renderQuranPage(nextPage, null);
        closeQuranSearchOverlay();
      }
    });
  }

  if (quranReaderDom.surahPicker) {
    quranReaderDom.surahPicker.addEventListener('change', () => {
      const nextSurah = Number(quranReaderDom.surahPicker.value);
      if (quranMushafData && nextSurah >= 1 && nextSurah <= 114) {
        renderQuranPage(getSurahByNumber(nextSurah).page, { surah: nextSurah, ayah: 1 });
        closeQuranSearchOverlay();
      }
    });
    const goPrevPage = () => {
      if (isAyahViewOpen()) { stepAyahView(-1); return; }
      if (quranCurrentPage > 1) animateQuranPageStep(-1);
    };
    const goNextPage = () => {
      if (isAyahViewOpen()) { stepAyahView(1); return; }
      if (quranCurrentPage < 604) animateQuranPageStep(1);
    };
    if (quranReaderDom.prevPage) quranReaderDom.prevPage.addEventListener('click', goPrevPage);
    if (quranReaderDom.nextPage) quranReaderDom.nextPage.addEventListener('click', goNextPage);
    if (quranReaderDom.ayahClose) quranReaderDom.ayahClose.addEventListener('click', () => closeAyahView());
    setAyahViewCallbacks({
      onCloseRestore: restoreQuranReaderSnapshot,
      onHeaderReset: syncQuranHeaderChromeAfterAyahView,
      onJumpToMushaf: (page, ref) => {
        if (quranMushafData && page >= 1 && page <= 604) {
          renderQuranPage(page, ref || null);
        }
      }
    });
    // Long-press (~450ms, canceled on scroll/move) on any ayah opens single-ayah inspection view
    if (quranReaderDom.ayahList) {
      const LONG_PRESS_MS = 450;
      const MOVE_CANCEL_PX = 10;
      let lpTimer = 0;
      let lpStartX = 0;
      let lpStartY = 0;
      let lpTarget = null;
      let lpFired = false;
      const clearLp = () => {
        if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; }
        lpTarget = null;
        if (quranReaderDom.scroll) quranReaderDom.scroll.classList.remove('is-longpress-holding');
      };
      quranReaderDom.ayahList.addEventListener('pointerdown', (ev) => {
        if (isAyahViewOpen()) return;
        if (ev.button !== undefined && ev.button !== 0) return;
        const tEl = ev.target;
        const hit = tEl && typeof tEl.closest === 'function'
          ? (tEl.closest('.quran-word') || tEl.closest('.quran-verse-marker'))
          : null;
        if (!hit || !hit.dataset) return;
        const sNum = Number(hit.dataset.surah);
        const aNum = Number(hit.dataset.ayah);
        if (!sNum || !aNum) return;
        clearLp();
        lpFired = false;
        lpStartX = Number(ev.clientX) || 0;
        lpStartY = Number(ev.clientY) || 0;
        lpTarget = { surah: sNum, ayah: aNum };
        if (quranReaderDom.scroll) quranReaderDom.scroll.classList.add('is-longpress-holding');
        lpTimer = setTimeout(() => {
          lpTimer = 0;
          const picked = lpTarget;
          lpTarget = null;
          if (!picked || isAyahViewOpen()) return;
          if (isAyahHiddenInHifz(picked.surah, picked.ayah)) {
            if (quranReaderDom.scroll) quranReaderDom.scroll.classList.remove('is-longpress-holding');
            return;
          }
          lpFired = true;
          suppressQuranReaderTapFor(450);
          if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
            try { window.getSelection().removeAllRanges(); } catch (_) { /* ignore */ }
          }
          if (quranReaderDom.scroll) quranReaderDom.scroll.classList.remove('is-longpress-holding');
          openAyahView(picked.surah, picked.ayah, captureQuranReaderSnapshot());
        }, LONG_PRESS_MS);
      });
      quranReaderDom.ayahList.addEventListener('pointermove', (ev) => {
        if (!lpTimer) return;
        const dx = Math.abs((Number(ev.clientX) || 0) - lpStartX);
        const dy = Math.abs((Number(ev.clientY) || 0) - lpStartY);
        if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) clearLp();
      });
      quranReaderDom.ayahList.addEventListener('pointerup', clearLp);
      quranReaderDom.ayahList.addEventListener('pointercancel', clearLp);
      quranReaderDom.ayahList.addEventListener('contextmenu', (ev) => {
        if (lpTimer || lpFired) ev.preventDefault();
      });
      quranReaderDom.ayahList.addEventListener('click', (ev) => {
        if (lpFired) {
          lpFired = false;
          ev.preventDefault();
          ev.stopPropagation();
        }
      }, true);
      if (quranReaderDom.scroll) {
        quranReaderDom.scroll.addEventListener('scroll', clearLp, { passive: true });
      }
    }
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
    const isEnterSubmitKey = (event) => Boolean(
      event && (
        event.key === 'Enter'
        || event.key === 'Go'
        || event.key === 'Search'
        || event.code === 'Enter'
        || event.code === 'NumpadEnter'
        || event.keyCode === 13
      )
    );
    if (quranReaderDom.jumpForm) {
      quranReaderDom.jumpForm.addEventListener('submit', (event) => {
        event.preventDefault();
        triggerKeySubmitFeedback();
        jumpToQuranReference();
      });
    }
    quranReaderDom.jump.addEventListener('click', (event) => {
      event.preventDefault();
      jumpToQuranReference();
    });
    quranReaderDom.jumpInput.addEventListener('keydown', (event) => {
      if (isEnterSubmitKey(event)) {
        event.preventDefault();
        triggerKeySubmitFeedback();
        jumpToQuranReference();
      }
    });
    if (quranReaderDom.hifzToggle) quranReaderDom.hifzToggle.addEventListener('click', toggleQuranHifzHiddenMode);
    if (quranReaderDom.hifzStyle) quranReaderDom.hifzStyle.addEventListener('click', toggleQuranHifzStyle);
    if (quranReaderDom.hifzMode) quranReaderDom.hifzMode.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleQuranHifzModePopover();
    });
    if (quranReaderDom.hifzModePopover) {
      quranReaderDom.hifzModePopover.addEventListener('click', (event) => {
        const opt = event.target && typeof event.target.closest === 'function'
          ? event.target.closest('.quran-hifz-mode-opt')
          : null;
        if (opt && opt.dataset && opt.dataset.hifzMode) {
          event.stopPropagation();
          setQuranHifzMode(opt.dataset.hifzMode);
        }
      });
    }
    document.addEventListener('pointerdown', (event) => {
      if (!isQuranHifzModePopoverOpen()) return;
      const target = event.target;
      if (quranReaderDom.hifzModePopover && quranReaderDom.hifzModePopover.contains(target)) return;
      if (quranReaderDom.hifzMode && quranReaderDom.hifzMode.contains(target)) return;
      closeQuranHifzModePopover();
    });
    if (quranReaderDom.hifzNextAyah) quranReaderDom.hifzNextAyah.addEventListener('click', revealNextQuranHifzAyah);
    if (quranReaderDom.hifzRevealWord) quranReaderDom.hifzRevealWord.addEventListener('click', revealNextQuranHifzWord);
    if (quranReaderDom.hifzPrevAyah) quranReaderDom.hifzPrevAyah.addEventListener('click', rewindPrevQuranHifzAyah);
    quranReaderDom.root.addEventListener('keydown', (event) => {
      if (isAyahViewOpen()) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          stepAyahView(1); // RTL: left arrow = next ayah
          return;
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          stepAyahView(-1); // RTL: right arrow = previous ayah
          return;
        }
      }
      if (event.key === 'Escape') {
        if (!isQuranOnlyMode && dom.languageOnboardingOverlay && !dom.languageOnboardingOverlay.classList.contains('hidden')) return;
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
        if (isAyahViewOpen()) { closeAyahView(); return; }
        if (isQuranHifzModePopoverOpen()) { closeQuranHifzModePopover(); return; }
        const customSelectPop = document.getElementById('customSelectPopover');
        if (customSelectPop && !customSelectPop.classList.contains('hidden')) { closeCustomSelectPopover(); return; }
        if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')) { closeQuranSearchOverlay(); return; }
        if (isQuranHifzHiddenMode()) {
          setQuranHifzHiddenMode(false);
          return;
        }
        closeQuranReader({ skipNavSync: true });
        if (!isQuranOnlyMode) {
          syncBottomNavVisual();
          flushHomeRenderIfDirty(new Date());
        }
      }
    });
    let lastQuranResizeW = typeof window !== 'undefined' ? window.innerWidth : 0;
    let quranResizeTimer = 0;
    window.addEventListener('resize', () => {
      const searchOpen = quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden');
      if (searchOpen) return;
      const nextW = typeof window !== 'undefined' ? window.innerWidth : 0;
      const widthChanged = nextW !== lastQuranResizeW;
      lastQuranResizeW = nextW;
      if (quranResizeTimer) clearTimeout(quranResizeTimer);
      quranResizeTimer = setTimeout(() => {
        quranResizeTimer = 0;
        if (widthChanged) invalidateQuranFitCache();
        if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) {
          fitQuranMushafLines();
        }
      }, 120);
    });
    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        invalidateQuranFitCache();
        if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) fitQuranMushafLines();
      }).catch(() => {});
    }
    quranReaderDom.scroll.addEventListener('scroll', scheduleQuranScrollSync, { passive: true });
    bindQuranSwipeEvents();
  }
}

const FULL_TACTILE_SELECTOR = [
  '.btn-primary',
  '.btn-gate-pass',
  '.btn-gate-freeze',
  '.btn-span-nav',
  '.btn-reset-timer',
  '.btn-undo',
  '.sf-pill.is-jumpable',
  '.substep-card.is-preview-tap',
  '.freeze-banner.is-schedule-warn',
  '.sabqi-freeze-inline-btn',
  '.close-btn',
  '.opt-btn',
  '.opt-btn-sm',
  '.mini-chip-btn',
  '.stepper-btn',
  '.btn-reset',
  '.day-block-seg',
  '.sched-filter-pill',
  '.privacy-policy-details summary',
  '.cselect-trigger',
  '.cselect-option',
  '.top-prayer-chip',
  '.app-launcher-btn',
  '.app-launcher-item',
  '.help-circle-btn',
  '.help-book-tab',
  '.help-chapter-trigger',
  '.ibadah-qual-pill',
  '.ibadah-sunnah-btn',
  '.ibadah-heatmap-cell',
  '.ibadah-month-bar-btn',
  '.ibadah-goto-settings-btn',
  '.hifz-accordion-trigger',
  '.prior-juz-check-item',
  '.quran-header-search-btn',
  '.quran-reader-small-btn',
  '.quran-retry-btn',
  '.quran-hifz-btn',
  '.quran-hifz-mode-opt',
  '.quran-source-link',
  '.nav-pill-btn'
].join(', ');

const QURAN_TACTILE_SELECTOR = [
  '#quranSearchOverlay .close-btn',
  '.cselect-trigger',
  '.cselect-option',
  '.quran-header-search-btn',
  '.quran-reader-small-btn',
  '.quran-retry-btn',
  '.quran-hifz-btn',
  '.quran-hifz-mode-opt'
].join(', ');

function initAppTactileButtons(tactileSelector = FULL_TACTILE_SELECTOR) {
  if (typeof document === 'undefined') return;
  const MIN_PRESS_MS = 105;
  const pressedSince = new WeakMap();
  const releaseTimers = new WeakMap();

  const isDisabledTarget = (el) => Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true');

  const clearTimer = (btn) => {
    const tid = releaseTimers.get(btn);
    if (tid) {
      clearTimeout(tid);
      releaseTimers.delete(btn);
    }
  };

  const releaseBtn = (btn, immediate = false) => {
    if (!btn) return;
    clearTimer(btn);
    if (immediate || isDisabledTarget(btn)) {
      pressedSince.delete(btn);
      btn.removeAttribute('data-tactile-pressed');
      return;
    }
    const downAt = pressedSince.get(btn) || 0;
    const remain = MIN_PRESS_MS - (Date.now() - downAt);
    if (remain > 8) {
      releaseTimers.set(btn, setTimeout(() => {
        releaseTimers.delete(btn);
        pressedSince.delete(btn);
        btn.removeAttribute('data-tactile-pressed');
      }, remain));
    } else {
      pressedSince.delete(btn);
      btn.removeAttribute('data-tactile-pressed');
    }
  };

  const SCROLLABLE_ANCESTOR_SEL = '.drawer-scroll, .help-manual-scroll, .hv-table-box, .cselect-popover, .unified-editor-modal, .quran-reader-scroll, .app-launcher-list';
  const isInScrollableContainer = (el) => Boolean(el && typeof el.closest === 'function' && el.closest(SCROLLABLE_ANCESTOR_SEL));
  let lastFeedbackBtn = null;
  let lastFeedbackAtMs = 0;
  const fireTapFeedbackFor = (el) => {
    const nowMs = Date.now();
    if (el && el === lastFeedbackBtn && (nowMs - lastFeedbackAtMs) < 45) return;
    const st = store.getState();
    const mode = (st && st.tapFeedbackMode) || 'haptic';
    if (mode === 'off') return;
    lastFeedbackBtn = el;
    lastFeedbackAtMs = nowMs;
    const isPrimary = Boolean(el && el.classList && (el.classList.contains('btn-primary') || el.classList.contains('btn-gate-pass')));
    triggerTapFeedback(mode, isPrimary);
  };

  const POINTER_DOWN_CLICK_GUARD_MS = 650;
  let lastPointerDownFeedbackBtn = null;
  let lastPointerDownFeedbackAtMs = 0;
  let activeBtn = null;
  let activePointerId = null;
  let startX = 0;
  let startY = 0;

  document.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest(tactileSelector) : null;
    if (!btn || isDisabledTarget(btn)) return;
    if (activeBtn && activeBtn !== btn) releaseBtn(activeBtn, true);
    clearTimer(btn);
    activeBtn = btn;
    activePointerId = e.pointerId;
    startX = e.clientX || 0;
    startY = e.clientY || 0;
    pressedSince.set(btn, Date.now());
    btn.setAttribute('data-tactile-pressed', '1');
    if (!isInScrollableContainer(btn)) {
      lastPointerDownFeedbackBtn = btn;
      lastPointerDownFeedbackAtMs = Date.now();
      fireTapFeedbackFor(btn);
    } else {
      lastPointerDownFeedbackBtn = null;
      lastPointerDownFeedbackAtMs = 0;
    }
  }, { passive: true });

  document.addEventListener('pointermove', (e) => {
    if (!activeBtn || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    const dx = Math.abs((e.clientX || 0) - startX);
    const dy = Math.abs((e.clientY || 0) - startY);
    if (dx > 14 || dy > 14) {
      const target = activeBtn;
      activeBtn = null;
      activePointerId = null;
      releaseBtn(target, true);
    }
  }, { passive: true });

  const onPointerEnd = (e, immediate) => {
    if (!activeBtn) return;
    if (e && activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
    const target = activeBtn;
    activeBtn = null;
    activePointerId = null;
    if (!immediate && !isDisabledTarget(target) && isInScrollableContainer(target)) {
      fireTapFeedbackFor(target);
    }
    releaseBtn(target, immediate);
  };

  document.addEventListener('pointerup', (e) => onPointerEnd(e, false), { passive: true });
  document.addEventListener('pointercancel', (e) => onPointerEnd(e, true), { passive: true });
  document.addEventListener('click', (e) => {
    const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest(tactileSelector) : null;
    if (!btn || isDisabledTarget(btn)) return;
    if (!isInScrollableContainer(btn)
        && btn === lastPointerDownFeedbackBtn
        && (Date.now() - lastPointerDownFeedbackAtMs) < POINTER_DOWN_CLICK_GUARD_MS) {
      lastPointerDownFeedbackBtn = null;
      lastPointerDownFeedbackAtMs = 0;
      return;
    }
    fireTapFeedbackFor(btn);
  }, { passive: true });
  if (typeof window !== 'undefined') {
    window.addEventListener('blur', () => onPointerEnd(null, true), { passive: true });
  }
}

function readQuranOnlyInitialState() {
  const base = createDefaultState();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : '';
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (parsed.language === 'en' || parsed.language === 'id') {
          base.language = parsed.language;
        }
        if (parsed.themePreference === 'system' || parsed.themePreference === 'light' || parsed.themePreference === 'dark') {
          base.themePreference = parsed.themePreference;
        }
        if (['off', 'haptic', 'sound', 'both'].includes(parsed.tapFeedbackMode)) {
          base.tapFeedbackMode = parsed.tapFeedbackMode;
        }
      }
    }
  } catch (_) {}
  base.languageSelected = true;
  return base;
}

function bootQuranOnlyMode() {
  store.init(readQuranOnlyInitialState());

  const quranI18nScopes = [
    quranReaderDom.root,
    quranReaderDom.searchOverlay,
    quranReaderDom.hifzDock,
    typeof document !== 'undefined' ? document.getElementById('customSelectPopover') : null
  ];
  const applyQuranOnlyLanguage = (state) => {
    const lang = state && state.language === 'en' ? 'en' : 'id';
    const changed = applyStaticDomTranslations(lang, false, quranI18nScopes);
    if (changed) {
      syncCustomSelectTriggers(quranReaderDom.searchModal || document);
      syncQuranHifzUI();
    }
  };

  store.subscribe((nextState, prevState, action) => {
    const type = action && action.type;
    const themeChanged = (nextState && nextState.themePreference) !== (prevState && prevState.themePreference);
    if (type === 'SET_THEME' || themeChanged) {
      applyThemeAndClearBootBg();
    }
    const langChanged = (nextState && nextState.language) !== (prevState && prevState.language);
    if (type === 'SET_LANGUAGE' || langChanged) {
      applyQuranOnlyLanguage(nextState);
    }
  });

  if (typeof window !== 'undefined') {
    window.__onAndroidBack = () => {
      if (isAyahViewOpen()) {
        closeAyahView();
        return 'closed';
      }
      if (isQuranHifzModePopoverOpen()) {
        closeQuranHifzModePopover();
        return 'closed';
      }
      if (isQuranHifzModePopoverOpen()) { closeQuranHifzModePopover(); return 'closed'; }
  const customSelectPop = document.getElementById('customSelectPopover');
      if (customSelectPop && !customSelectPop.classList.contains('hidden')) {
        closeCustomSelectPopover();
        return 'closed';
      }
      if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')) {
        closeQuranSearchOverlay();
        return 'closed';
      }
      if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) {
        if (isQuranHifzHiddenMode()) {
          setQuranHifzHiddenMode(false);
          return 'closed';
        }
        closeQuranReader({ skipNavSync: true });
        return 'closed';
      }
      return 'exit';
    };
  }

  applyDevicePerformanceClass();
  applyThemeAndClearBootBg();
  applyQuranOnlyLanguage(store.getState());

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemThemeChange = () => {
      if (store.getState().themePreference === 'system') applyThemeAndClearBootBg();
    };
    if (typeof systemThemeQuery.addEventListener === 'function') systemThemeQuery.addEventListener('change', onSystemThemeChange);
    else if (typeof systemThemeQuery.addListener === 'function') systemThemeQuery.addListener(onSystemThemeChange);
  }

  bindQuranReaderEvents();

  const searchRoot = quranReaderDom.searchModal || quranReaderDom.searchOverlay;
  ['quranPagePicker', 'quranSurahPicker'].forEach((pickerId) => {
    const lbl = searchRoot && typeof searchRoot.querySelector === 'function'
      ? searchRoot.querySelector(`label[for="${pickerId}"]`)
      : document.querySelector(`label[for="${pickerId}"]`);
    if (lbl) lbl.addEventListener('click', () => ensureQuranPickersPopulated());
  });
  enhanceAllCustomSelects(searchRoot);
  initAppTactileButtons(QURAN_TACTILE_SELECTOR);

  globalThis.__ROUTINE_ENGINE__ = {
    getState: () => store.getState(),
    dispatch: (action) => store.dispatch(action)
  };
}

if (isQuranOnlyMode) {
  bootQuranOnlyMode();
} else {


let cachedInstalledApps = null;
let cachedAppRowNodes = null;
let filteredInstalledApps = [];
let lastInstalledAppsVersion = -1;
let launcherInputFocused = false;
let favoriteAppPkgs = null;
let launcherMenuTargetApp = null;
let suppressNextLauncherClickPkg = '';

function applyRestoredNativePrefs(nativePrefs) {
  if (!nativePrefs || typeof nativePrefs !== 'object') return;
  const bridge = getAndroidBridge();
  if (Array.isArray(nativePrefs.favoriteItems)) {
    const favList = Array.from(new Set(
      nativePrefs.favoriteItems
        .filter((x) => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim())
    ));
    if (bridge && typeof bridge.setFavoriteAppsJson === 'function') {
      try { bridge.setFavoriteAppsJson(JSON.stringify(favList)); } catch (_) {}
    }
    favoriteAppPkgs = new Set(favList);
    cachedInstalledApps = null;
    cachedAppRowNodes = null;
    if (dom.appLauncherOverlay && !dom.appLauncherOverlay.classList.contains('hidden')) {
      renderAppLauncherList(dom.appLauncherSearchInput ? dom.appLauncherSearchInput.value : '');
    }
  }
  if (typeof nativePrefs.lockScreenSurfaceEnabled === 'boolean') {
    const nextLock = Boolean(nativePrefs.lockScreenSurfaceEnabled);
    uiStore.patch({ lockScreenSurfaceEnabled: nextLock });
    try { localStorage.setItem('rutinitas_lockscreen_surface', String(nextLock)); } catch (_) {}
    if (bridge && typeof bridge.setLockScreenSurfaceEnabled === 'function') {
      try { bridge.setLockScreenSurfaceEnabled(nextLock); } catch (_) {}
    }
  }
  if (typeof nativePrefs.notificationSurfaceEnabled === 'boolean') {
    const nextNotif = Boolean(nativePrefs.notificationSurfaceEnabled);
    uiStore.patch({ notificationSurfaceEnabled: nextNotif });
    try { localStorage.setItem('rutinitas_notification_surface', String(nextNotif)); } catch (_) {}
    if (bridge && typeof bridge.setNotificationSurfaceEnabled === 'function') {
      try { bridge.setNotificationSurfaceEnabled(nextNotif); } catch (_) {}
    }
  }
}

configureBackupExtraStores({
  provider: () => {
    const favs = [];
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.getFavoriteAppsJson === 'function') {
      try {
        const parsed = JSON.parse(String(bridge.getFavoriteAppsJson() || '[]'));
        if (Array.isArray(parsed)) parsed.forEach((p) => { if (typeof p === 'string' && p.trim()) favs.push(p.trim()); });
      } catch (_) {}
    }
    return {
      quranPrefs: { ...quranPrefs },
      nativePrefs: {
        favoriteItems: favs,
        lockScreenSurfaceEnabled: Boolean(uiState.lockScreenSurfaceEnabled),
        notificationSurfaceEnabled: uiState.notificationSurfaceEnabled !== false
      }
    };
  },
  restorer: (stores) => {
    if (stores && stores.quranPrefs) replaceQuranPrefs(stores.quranPrefs);
    if (stores && stores.nativePrefs) applyRestoredNativePrefs(stores.nativePrefs);
  }
});

store.init(runStartupRecoveryGate());
store.setPersistHandler((nextState) => saveState(nextState));
setForegroundTimerCancelHandler((tKey) => forgetSyncedTimerAlarm(tKey));

setPriorJuzPopoverCloser(closePriorJuzPopover);
setGpsToastHandler(showDrawerToast);
setScheduleEditorUiCallbacks({
  onOpenHifzSettings: () => setSettingsCategory('hifz'),
  onClosePriorJuzPopover: closePriorJuzPopover,
  onToast: showDrawerToast
});

setSettingsDrawerUiCallbacks({
  onSyncBottomNavPill: syncBottomNavVisual
});
setHelpManualUiCallbacks({
  onBeforeOpen: () => closePriorJuzPopover()
});
bindHelpManualEvents();
if (dom.openHelpManualBtn) {
  dom.openHelpManualBtn.addEventListener('click', () => {
    openHelpManual(uiState.activeSettingsCategory);
  });
}
setIbadahStatsUiCallbacks({
  onBeforeOpen: () => closePriorJuzPopover(),
  onOpenIbadahSettings: () => openSettingsDrawer('prayer')
});
bindIbadahStatsEvents();
if (dom.openIbadahStatsBtn) {
  dom.openIbadahStatsBtn.addEventListener('click', () => {
    openIbadahStats(new Date());
  });
}

/**
 * Clock-driven lifecycle sync: handles midnight rollover & start-gated alarm evaluation
 * outside render(), keeping render() strictly a pure DOM projection.
 */
function syncTime(now = new Date()) {
  const prevState = store.getState();
  const nextState = store.dispatch({ type: 'BOOT_ROLLOVER', now, meta: { skipNotify: true } });
  const rolledOver = nextState !== prevState;
  evaluateStartGatedAlarms(now);
  if (rolledOver) {
    syncTimerAlarmsToAndroid(store.getState(), now, { type: 'BOOT_ROLLOVER' });
  }
  const drawerOpen = dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden');
  if (drawerOpen) {
    syncSettingsDrawerUI({ activeOnly: !rolledOver, skipCategorySync: true });
  } else if (rolledOver) {
    uiStore.markSettingsPanelsDirty();
  }
  renderIbadahStatsIfOpen(now);
  return store.getState();
}

let cachedHeartbeatDayStartMs = 0;
let cachedHeartbeatNextMidnightMs = 0;
let cachedHeartbeatDateStr = '';

function getFastLocalDateString(now) {
  const ms = now.getTime();
  if (ms < cachedHeartbeatDayStartMs || ms >= cachedHeartbeatNextMidnightMs) {
    cachedHeartbeatDayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    cachedHeartbeatNextMidnightMs = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    cachedHeartbeatDateStr = getLocalDateString(now);
  }
  return cachedHeartbeatDateStr;
}

function tickHeartbeat() {
  if (document.visibilityState !== 'visible') return;
  const now = new Date();
  if (getFastLocalDateString(now) !== store.getState().completedDate) {
    syncTime(now);
    renderHome(now);
    return;
  }
  evaluateStartGatedAlarms(now);
  renderHeartbeat(now, (tickNow) => {
    syncTime(tickNow);
    renderHome(tickNow);
  });
}

function syncOnboardingDisplayPlacement(state = store.getState()) {
  const showOnboarding = !Boolean(state && state.languageSelected);
  if (dom.languageOnboardingOverlay) {
    dom.languageOnboardingOverlay.classList.toggle('hidden', !showOnboarding);
    dom.languageOnboardingOverlay.setAttribute('aria-hidden', showOnboarding ? 'false' : 'true');
  }
  if (dom.sysDisplayControls) {
    const targetParent = showOnboarding ? dom.onboardingDisplaySlot : dom.sysDisplayControlsHost;
    if (targetParent && dom.sysDisplayControls.parentElement !== targetParent) {
      targetParent.appendChild(dom.sysDisplayControls);
    }
    if (dom.languageSelect) dom.languageSelect.value = state && state.language === 'en' ? 'en' : 'id';
    if (dom.timeFormatSelect) dom.timeFormatSelect.value = state && state.timeFormat === '24h' ? '24h' : '12h';
    if (dom.themePreferenceSelect) dom.themePreferenceSelect.value = (state && state.themePreference) || 'system';
    if (dom.tapFeedbackSelect) dom.tapFeedbackSelect.value = (state && state.tapFeedbackMode) || 'haptic';
    syncCustomSelectTriggers(dom.sysDisplayControls);
  }
}

function applyLanguagePreference(state = store.getState()) {
  const lang = state && state.language === 'en' ? 'en' : 'id';
  const changed = applyStaticDomTranslations(lang);
  const sysHeadings = {
    data: lang === 'en' ? 'DATA & BACKUP' : 'DATA & CADANGAN',
    display: lang === 'en' ? 'DISPLAY & DEVICE' : 'TAMPILAN & PERANGKAT',
    alerts: hasAndroidBridge()
      ? (lang === 'en' ? 'LOCK SCREEN, NOTIFICATIONS & ALARM' : 'LAYAR KUNCI, NOTIFIKASI & ALARM')
      : 'ALARM',
    advanced: lang === 'en' ? 'ADVANCED' : 'LANJUTAN'
  };
  document.querySelectorAll('[data-sys-cat]').forEach((el) => {
    const key = el.getAttribute('data-sys-cat');
    if (sysHeadings[key]) el.textContent = sysHeadings[key];
  });
  syncTimerAlarmDesc(lang);
  syncLauncherModeUI(lang);
  if (dom.appLauncherOverlay && !dom.appLauncherOverlay.classList.contains('hidden')) {
    renderAppLauncherList(dom.appLauncherSearchInput ? dom.appLauncherSearchInput.value : '');
  }
  if (dom.languageSelect) dom.languageSelect.value = lang;
  if (changed) syncCustomSelectTriggers(document);
  if (dom.helpManualOverlay && !dom.helpManualOverlay.classList.contains('hidden')) {
    renderHelpManual();
  }
  syncLanguageToAndroid(lang);
  syncOnboardingDisplayPlacement(state);
}

function applyTimeFormatPreference(state = store.getState()) {
  const fmt = state && state.timeFormat === '24h' ? '24h' : '12h';
  if (dom.timeFormatSelect) {
    dom.timeFormatSelect.value = fmt;
    syncCustomSelectTriggers(dom.timeFormatSelect.parentNode || document);
  }
}

store.subscribe((nextState, prevState, action) => {
  const type = action && action.type;
  if (type === 'SET_THEME' || type === 'IMPORT_STATE' || type === 'RESTORE_IDB_STATE') {
    applyThemeAndClearBootBg();
  }
  const langChanged = (nextState && nextState.language) !== (prevState && prevState.language);
  const langSelChanged = Boolean(nextState && nextState.languageSelected) !== Boolean(prevState && prevState.languageSelected);
  if (type === 'SET_LANGUAGE' || type === 'COMPLETE_ONBOARDING' || type === 'IMPORT_STATE' || type === 'RESTORE_IDB_STATE' || type === 'RESET_ENGINE_STATE' || langChanged || langSelChanged) {
    applyLanguagePreference(nextState);
  }
  const tfChanged = (nextState && nextState.timeFormat) !== (prevState && prevState.timeFormat);
  if (type === 'SET_TIME_FORMAT' || type === 'IMPORT_STATE' || type === 'RESTORE_IDB_STATE' || type === 'RESET_ENGINE_STATE' || tfChanged) {
    applyTimeFormatPreference(nextState);
  }
  //! [PERF-SKIP-HIDDEN-SETTINGS] Skip rebuilding hidden settings tabs; markSettingsPanelsDirty() handles lazy sync on tab switch.
  if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) {
    syncSettingsDrawerUI({ activeOnly: !(action && action.meta && action.meta.activeOnlySettings === false) });
  } else {
    uiStore.markSettingsPanelsDirty();
  }
  const now = new Date();
  if (type === 'UNDO') {
    suppressExpiredTimersSilently(now);
  }
  evaluateStartGatedAlarms(now);
  syncTimerAlarmsToAndroid(store.getState(), now, action);
  renderHome(now);
  renderIbadahStatsIfOpen(now);
});

if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.addEventListener('click', handleDawnStepPass);

if (dom.dawnStepRepeatBtn) dom.dawnStepRepeatBtn.addEventListener('click', handleDawnStepRepeat);

if (dom.dawnSpanPrevBtn) {
  dom.dawnSpanPrevBtn.addEventListener('click', () => {
    if (uiState.lastRenderedSpanMeta && uiState.lastRenderedSpanMeta.leftBtnAction === 'step_back') {
      handleStepBack();
    } else {
      shiftActiveSpanIndex(-1);
    }
  });
}

if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.addEventListener('click', () => shiftActiveSpanIndex(1));

if (dom.primaryInlinePrevBtn) dom.primaryInlinePrevBtn.addEventListener('click', () => handleNavSpanStep(-1));

if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.addEventListener('click', () => handleNavSpanStep(1));

if (dom.previewSpanPrevBtn) dom.previewSpanPrevBtn.addEventListener('click', () => handleNavSpanStep(-1));

if (dom.previewSpanNextBtn) dom.previewSpanNextBtn.addEventListener('click', () => handleNavSpanStep(1));

if (dom.subStepStartPill) {
  dom.subStepStartPill.addEventListener('click', (e) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    openQuranForActiveSpan();
    syncBottomNavVisual();
  });
}

if (dom.rxStartPill) {
  dom.rxStartPill.addEventListener('click', (e) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    openQuranForActiveSpan();
    syncBottomNavVisual();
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
      uiStore.patch({ previewSubStep: (uiState.previewSubStep + 1) % hifz.totalSteps });
      renderHome(now);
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
      if (hifz.totalSteps > 1) {
        uiStore.patch({ previewSubStep: (uiState.previewSubStep + 1) % hifz.totalSteps });
        renderHome(now);
      }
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
    applySabaqPlan(planSabaqTargetJuzChange(store.getState(), pending.nextJuz, 0));
  });
}

// [SINGLE-BACK-HANDLER] Single source of truth for Escape key and Android Back button overlay closing order.
function handleBackOrEscape({ fromAndroidBack = false } = {}) {
  if (isQuranHifzModePopoverOpen()) { closeQuranHifzModePopover(); return 'closed'; }
  const customSelectPop = document.getElementById('customSelectPopover');
  if (customSelectPop && !customSelectPop.classList.contains('hidden')) { closeCustomSelectPopover(); return 'closed'; }
  if (dom.languageOnboardingOverlay && !dom.languageOnboardingOverlay.classList.contains('hidden')) {
    return fromAndroidBack ? 'exit' : 'blocked';
  }
  if (dom.appLauncherMenuOverlay && !dom.appLauncherMenuOverlay.classList.contains('hidden')) { closeAppLauncherMenu(); return 'closed'; }
  if (dom.appLauncherOverlay && !dom.appLauncherOverlay.classList.contains('hidden')) { closeAppLauncher(); return 'closed'; }
  if (dom.priorJuzPopover && !dom.priorJuzPopover.classList.contains('hidden')) { closePriorJuzPopover(); return 'closed'; }
  if (dom.helpManualOverlay && !dom.helpManualOverlay.classList.contains('hidden')) { closeHelpManual(); return 'closed'; }
  if (dom.ibadahStatsOverlay && !dom.ibadahStatsOverlay.classList.contains('hidden')) { closeIbadahStats(); return 'closed'; }
  if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')) { closeQuranSearchOverlay(); return 'closed'; }
  if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) {
    if (isAyahViewOpen()) {
      closeAyahView();
      return 'closed';
    }
    if (isQuranHifzHiddenMode()) {
      setQuranHifzHiddenMode(false);
      return 'closed';
    }
    closeQuranReader({ skipNavSync: true });
    syncBottomNavVisual();
    flushHomeRenderIfDirty(new Date());
    return 'closed';
  }
  if (dom.confirmJuzSwitchOverlay && !dom.confirmJuzSwitchOverlay.classList.contains('hidden')) { closeJuzSwitchConfirmModal(true); return 'closed'; }
  if (dom.confirmDeleteOverlay && !dom.confirmDeleteOverlay.classList.contains('hidden')) { closeDeleteConfirmModal(); return 'closed'; }
  const unifiedEditorOverlay = document.getElementById('unifiedBlockEditorOverlay');
  if (unifiedEditorOverlay && !unifiedEditorOverlay.classList.contains('hidden')) { closeUnifiedBlockEditor(); return 'closed'; }
  if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) { closeSettingsDrawer(); return 'closed'; }
  return 'exit';
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    handleBackOrEscape({ fromAndroidBack: false });
  }
});

// [PERF-CORPUS-TAB-ONLY] Only refresh Sabqi/Manzil corpus list without rebuilding all 4 settings tabs.
dom.btnShowSabqiList.addEventListener('click', () => { uiStore.patch({ activeHifzListTab: 'sabqi' }); refreshHifzCorpusTab(); });

dom.btnShowManzilList.addEventListener('click', () => { uiStore.patch({ activeHifzListTab: 'manzil' }); refreshHifzCorpusTab(); });

if (dom.sabaqDropdownToggleBtn) {
  dom.sabaqDropdownToggleBtn.addEventListener('click', () => setHifzAccordion('sabaq', !sabaqAccordionOpen));
}

if (dom.manzilDropdownToggleBtn) {
  dom.manzilDropdownToggleBtn.addEventListener('click', () => setHifzAccordion('manzil', !manzilAccordionOpen));
}

(function populatePriorJuzCheckboxes() {
  if (!dom.priorJuzCheckboxList) return;
  // [PERF-BATCH-PRIOR-JUZ] Batch 30 Prior Juz checkboxes in 1 fragment with a single delegated change listener.
  const frag = document.createDocumentFragment();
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

    const txt = document.createElement('span');
    txt.className = 'prior-juz-cb-text';
    txt.textContent = `Juz ${j}`;

    lbl.appendChild(cb);
    lbl.appendChild(txt);
    frag.appendChild(lbl);
    priorJuzCheckboxEls.push(cb);
  }
  dom.priorJuzCheckboxList.appendChild(frag);
  dom.priorJuzCheckboxList.addEventListener('change', (ev) => {
    const tgt = ev && ev.target;
    if (!tgt || !tgt.classList || !tgt.classList.contains('prior-juz-cb')) return;
    const picked = priorJuzCheckboxEls.filter((el) => el.checked).map((el) => Number(el.value));
    applyPriorJuzList(picked, false);
  });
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
  const lang = normalizeLang(nextState && nextState.language);
  const isEn = lang === 'en';
  const p = resolveAutoHifzPhase(nextState);
  if (p === 'low') {
    const lvCtx = getLVManzilContext(nextState, lang);
    const curPg = getManzilPageCursor(nextState);
    const slice = getLVManzilSlice(lvCtx, curPg, 0, getActiveLVPace(nextState));
    showDrawerToast(slice.startPage
      ? (isEn ? `MANZIL CYCLE ${slice.passNo}/${slice.cycleDays} · PAGE ${curPg}` : `MANZIL PUTARAN ${slice.passNo}/${slice.cycleDays} · HALAMAN ${curPg}`)
      : (isEn ? 'MANZIL DAY 1/1' : 'MANZIL HARI 1/1'));
    return;
  }
  const curJ = getManzilJuzCursor(nextState);
  showDrawerToast(curJ ? `MANZIL · JUZ ${curJ}` : (isEn ? 'MANZIL DAY 1/1' : 'MANZIL HARI 1/1'));
});

dom.incDayBtn.addEventListener('click', () => {
  const nextState = store.dispatch({ type: 'SET_MANZIL_CURSOR', mode: 'shift', delta: 1 });
  const lang = normalizeLang(nextState && nextState.language);
  const isEn = lang === 'en';
  const p = resolveAutoHifzPhase(nextState);
  if (p === 'low') {
    const lvCtx = getLVManzilContext(nextState, lang);
    const curPg = getManzilPageCursor(nextState);
    const slice = getLVManzilSlice(lvCtx, curPg, 0, getActiveLVPace(nextState));
    showDrawerToast(slice.startPage
      ? (isEn ? `MANZIL CYCLE ${slice.passNo}/${slice.cycleDays} · PAGE ${curPg}` : `MANZIL PUTARAN ${slice.passNo}/${slice.cycleDays} · HALAMAN ${curPg}`)
      : (isEn ? 'MANZIL DAY 1/1' : 'MANZIL HARI 1/1'));
    return;
  }
  const curJ = getManzilJuzCursor(nextState);
  showDrawerToast(curJ ? `MANZIL · JUZ ${curJ}` : (isEn ? 'MANZIL DAY 1/1' : 'MANZIL HARI 1/1'));
});

dom.settingsPhaseDayInput.addEventListener('change', () => setManzilDayDirect(dom.settingsPhaseDayInput.value));

function applySabaqPlan(plan) {
  if (!plan || plan.status === 'noop') {
    syncSettingsDrawerUI({ activeOnly: true });
    return;
  }
  if (plan.status === 'reject') {
    if (plan.toast) showDrawerToast(plan.toast);
    syncSettingsDrawerUI({ activeOnly: true });
    return;
  }
  if (plan.status === 'confirm_juz_switch') {
    openJuzSwitchConfirmModal(plan.frontier, plan.nextJuz, plan.validSabqiCount);
    return;
  }
  if (plan.status === 'apply') {
    updateDetachedSabaq(plan.patch, plan.rebuildSabqi, plan.toast, plan.clearReview);
  }
}

dom.selSabaqTargetJuz.addEventListener('change', () => {
  const state = store.getState();
  const cur = deriveActiveFrontier(state);
  const validCount = getSabqiUnits(state, cur.targetRange, cur).length;
  applySabaqPlan(planSabaqTargetJuzChange(state, dom.selSabaqTargetJuz.value, validCount));
});

dom.inpSabaqRangeStart.addEventListener('change', () => {
  applySabaqPlan(planSabaqRangeStartChange(store.getState(), dom.inpSabaqRangeStart.value));
});

dom.inpSabaqRangeEnd.addEventListener('change', () => {
  applySabaqPlan(planSabaqRangeEndChange(store.getState(), dom.inpSabaqRangeEnd.value));
});

dom.inpSabaqPage.addEventListener('change', () => {
  applySabaqPlan(planSabaqPageChange(store.getState(), dom.inpSabaqPage.value));
});

document.querySelectorAll('#sabaqHalfSlotRow .sslot-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    applySabaqPlan(planSabaqSlotChange(store.getState(), btn.getAttribute('data-sslot')));
  });
});

dom.inpSabaqPagesPerDay.addEventListener('change', () => {
  applySabaqPlan(planSabaqPagesPerDayChange(dom.inpSabaqPagesPerDay.value, store.getState().language));
});

dom.selSabaqSurah.addEventListener('change', () => {
  applySabaqPlan(planSabaqSurahChange(store.getState(), dom.selSabaqSurah.value));
});

dom.inpSabaqStartAyah.addEventListener('change', () => {
  applySabaqPlan(planSabaqStartAyahChange(store.getState(), dom.inpSabaqStartAyah.value));
});

dom.selSabaqEndSurah.addEventListener('change', () => {
  applySabaqPlan(planSabaqEndSurahChange(store.getState(), dom.selSabaqEndSurah.value));
});

dom.inpSabaqEndAyah.addEventListener('change', () => {
  applySabaqPlan(planSabaqEndAyahChange(store.getState(), dom.inpSabaqEndAyah.value));
});

dom.inpSabaqAyahsPerDay.addEventListener('change', () => {
  applySabaqPlan(planSabaqAyahsPerDayChange(dom.inpSabaqAyahsPerDay.value, store.getState().language));
});

dom.inpSabaqApproxPage.addEventListener('change', () => {
  applySabaqPlan(planSabaqApproxPageChange(store.getState(), dom.inpSabaqApproxPage.value));
});

dom.toggleSundaySabaqBtn.addEventListener('click', () => {
  applySabaqPlan(planSundaySabaqToggle(store.getState()));
});

const hifzModeToggleBtnEl = document.getElementById('hifzModeToggleBtn');

if (hifzModeToggleBtnEl) {
  hifzModeToggleBtnEl.addEventListener('click', () => {
    const nextState = store.dispatch({ type: 'TOGGLE_HIFZ_MODE', now: new Date() });
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    showDrawerToast(isEn
      ? (nextState.hifzEnabled ? 'HIFZ MODE' : 'READING MODE')
      : (nextState.hifzEnabled ? 'MODE HAFALAN' : 'MODE BACAAN'));
  });
}

if (dom.sabaqFreezeToggleBtn) {
  dom.sabaqFreezeToggleBtn.addEventListener('click', () => applySabqiFreezeToggle(!store.getState().sabaqFrozen));
}

dom.lvMaghribToggle.addEventListener('click', () => {
  const nextState = store.dispatch({ type: 'UPDATE_MANZIL_SETTINGS', op: 'toggle_lv_maghrib' });
  const isEn = normalizeLang(nextState && nextState.language) === 'en';
  showDrawerToast(isEn
    ? (nextState.lvMaghribEnabled ? 'MAGHRIB MANZIL ON' : 'MAGHRIB MANZIL OFF')
    : (nextState.lvMaghribEnabled ? 'MANZIL MAGHRIB AKTIF' : 'MANZIL MAGHRIB NONAKTIF'));
});

document.querySelectorAll('.lvpace-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const st = store.getState();
    const isEn = normalizeLang(st && st.language) === 'en';
    const nextPace = Number(btn.getAttribute('data-lvpace')) === 20 ? 20 : 10;
    if (nextPace === 20 && !st.lvMaghribEnabled) {
      showDrawerToast(isEn
        ? 'ENABLE MAGHRIB MANZIL FOR 20 PAGES/DAY'
        : 'AKTIFKAN MANZIL MAGHRIB UNTUK 20 HALAMAN/HARI');
      return;
    }
    store.dispatch({ type: 'UPDATE_MANZIL_SETTINGS', op: 'set_lv_pace', pace: nextPace });
    showDrawerToast(isEn
      ? `MANZIL < 7 JUZ TARGET: ${nextPace} PAGES/DAY`
      : `TARGET MANZIL < 7 JUZ: ${nextPace} HALAMAN/HARI`);
  });
});

dom.hvMaghribToggle.addEventListener('click', () => {
  const st = store.getState();
  const isEn = normalizeLang(st && st.language) === 'en';
  if (hvPace(st) === 2) {
    showDrawerToast(isEn ? '2 JUZ/DAY REQUIRES MAGHRIB MANZIL' : '2 JUZ/HARI MEWAJIBKAN MANZIL MAGHRIB');
    return;
  }
  const nextState = store.dispatch({ type: 'UPDATE_MANZIL_SETTINGS', op: 'toggle_hv_maghrib' });
  showDrawerToast(isEn
    ? (nextState.HighVolumeMaghribOn ? 'MAGHRIB MANZIL (> 7 JUZ) ON' : 'MAGHRIB MANZIL OFF')
    : (nextState.HighVolumeMaghribOn ? 'MANZIL MAGHRIB (> 7 JUZ) AKTIF' : 'MANZIL MAGHRIB NONAKTIF'));
});

document.querySelectorAll('.hvpace-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const pace = Number(btn.getAttribute('data-hvpace')) === 2 ? 2 : 1;
    const nextState = store.dispatch({ type: 'UPDATE_MANZIL_SETTINGS', op: 'set_hv_pace', pace });
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    showDrawerToast(isEn ? `> 7 JUZ TARGET: ${pace} JUZ/DAY` : `TARGET > 7 JUZ: ${pace} JUZ/HARI`);
  });
});

function bindPrayerTimeInput(el, key) {
  el.addEventListener('change', () => {
    if (!el.value) return;
    const nextState = store.dispatch({
      type: 'UPDATE_PRAYER',
      manualTimeKey: key,
      manualTimeVal: el.value,
      meta: { activeOnlySettings: true }
    });
    const lang = normalizeLang(nextState && nextState.language);
    const dispTime = formatDisplayTime(el.value, nextState && nextState.timeFormat);
    showDrawerToast(lang === 'en'
      ? `${getPrayerLabel(key, 'en', true)} SET TO ${dispTime}`
      : `${key.toUpperCase()} DIATUR KE ${dispTime}`);
  });
}

bindPrayerTimeInput(dom.inpSubuh, 'subuh');
bindPrayerTimeInput(dom.inpDzuhur, 'dzuhur');
bindPrayerTimeInput(dom.inpAshar, 'ashar');
bindPrayerTimeInput(dom.inpMaghrib, 'maghrib');
bindPrayerTimeInput(dom.inpIsya, 'isya');

dom.gpsMethodSelect.addEventListener('change', () => {
  const nextState = store.dispatch({
    type: 'UPDATE_PRAYER',
    gpsMethod: dom.gpsMethodSelect.value,
    meta: { activeOnlySettings: true }
  });
  const isEn = normalizeLang(nextState && nextState.language) === 'en';
  showDrawerToast(isEn ? 'CALCULATION METHOD UPDATED' : 'METODE HISAB DIPERBARUI');
});

dom.applyManualCoordsBtn.addEventListener('click', () => {
  cancelPendingGpsRequest();
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const lat = parseFloat(dom.inpGpsLat.value);
  const lon = parseFloat(dom.inpGpsLon.value);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
    showDrawerToast(isEn
      ? 'INVALID COORDINATES (-90..90 / -180..180)'
      : 'KOORDINAT TIDAK VALID (-90..90 / -180..180)');
    return;
  }
  applyGpsCoordinates(lat, lon, 'Koordinat Manual', false);
  showDrawerToast(isEn ? 'MANUAL COORDINATES APPLIED' : 'KOORDINAT MANUAL DITERAPKAN');
});

dom.detectGpsBtn.addEventListener('click', () => requestGpsLocation({ silent: false }));

document.querySelectorAll('.ibadah-preset-btn[data-ibadah-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const pid = btn.getAttribute('data-ibadah-preset');
    if (!IBADAH_PRESET_IDS.includes(pid)) return;
    const nextState = store.dispatch({
      type: 'TOGGLE_IBADAH_PRESET',
      presetId: pid,
      meta: { activeOnlySettings: true }
    });
    const lang = normalizeLang(nextState && nextState.language);
    const isEn = lang === 'en';
    const isOn = Boolean(nextState.ibadahPresets && nextState.ibadahPresets[pid]);
    const presetTitle = t(lang, `ibadah.preset.${pid}`);
    showDrawerToast(isEn
      ? `${presetTitle}: ${isOn ? 'ON' : 'OFF'}`
      : `${presetTitle}: ${isOn ? 'AKTIF' : 'NONAKTIF'}`);
  });
});

const selRoutineProfileEl = document.getElementById('selRoutineProfile');

if (selRoutineProfileEl) {
  selRoutineProfileEl.addEventListener('change', () => {
    const prevState = store.getState();
    const nextId = ROUTINE_PROFILE_IDS.includes(selRoutineProfileEl.value) ? selRoutineProfileEl.value : 'profile_1';
    if (nextId === prevState.activeRoutineProfileId) return;
    closeUnifiedBlockEditor();
    const nextState = store.dispatch({ type: 'SWITCH_PROFILE', profileId: nextId });
    const lang = normalizeLang(nextState && nextState.language);
    const rawProfName = (nextState.routineProfiles[nextId] && nextState.routineProfiles[nextId].name) || nextId;
    const dispProfName = formatProfileDisplayName(rawProfName, lang);
    showDrawerToast(lang === 'en'
      ? `ACTIVITY PROFILE: ${dispProfName.toUpperCase()}`
      : `PROFIL AKTIVITAS: ${dispProfName.toUpperCase()}`);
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
  const favs = Array.from(loadFavoriteAppPkgs(true));
  const env = buildFullBackupEnvelope({
    appState: syncedState,
    quranPrefs: { ...quranPrefs },
    nativePrefs: {
      favoriteItems: favs,
      lockScreenSurfaceEnabled: Boolean(uiState.lockScreenSurfaceEnabled),
      notificationSurfaceEnabled: uiState.notificationSurfaceEnabled !== false
    }
  });
  const filename = `rutin-schedule-${getLocalDateString()}.json`;
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.saveJson === 'function') {
    bridge.saveJson(filename, env.json);
    return;
  }
  const blob = new Blob([env.json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  const isEnExport = normalizeLang(store.getState() && store.getState().language) === 'en';
  showDrawerToast(isEnExport ? 'BACKUP DOWNLOADED' : 'CADANGAN SUDAH DIUNDUH');
});

dom.importScheduleBtn.addEventListener('click', () => { dom.importScheduleFileInput.value = ''; dom.importScheduleFileInput.click(); });

dom.importScheduleFileInput.addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const curLang = normalizeLang(store.getState() && store.getState().language);
    const curIsEn = curLang === 'en';
    const rawText = String(reader.result || '');
    const verified = verifyAndParseFullBackupEnvelope(rawText, curLang);
    if (!verified.ok) {
      showDrawerToast(`${curIsEn ? 'UPLOAD FAILED' : 'UPLOAD GAGAL'}: ${verified.errors[0]}`);
      return;
    }
    archiveBackupBeforeImport();
    uiStore.resetSpanNavigation();
    firedAlarmKeys.clear();
    syncWakeLock(false);
    const importedState = verified.stores.appState;
    const bundlePatch = {
      ...importedState,
      completedDate: getLocalDateString(),
      completedBlocksToday: [],
      primarySubStep: 0,
      hifzCarriedRemainingSecs: null,
      gateResultToday: null,
      gateAdvancedDate: null,
      manzilFailedToday: false,
      sabqiFailedToday: false,
      manzilDawnPassedToday: false,
      manzilMaghribPassedToday: false,
      sabqiDawnPassedToday: false,
      blockTimers: {},
      undoStack: []
    };
    const nextState = store.dispatch({
      type: 'IMPORT_STATE',
      bundle: { schemaVersion: importedState.schemaVersion },
      parsedPatch: bundlePatch,
      now: new Date()
    });
    if (verified.stores.quranPrefs) replaceQuranPrefs(verified.stores.quranPrefs);
    if (verified.stores.nativePrefs) applyRestoredNativePrefs(verified.stores.nativePrefs);
    const nextIsEn = normalizeLang(nextState && nextState.language) === 'en';
    showDrawerToast(nextIsEn ? 'BACKUP RESTORED & VERIFIED' : 'CADANGAN DIPULIHKAN & TERVERIFIKASI');
  };
  reader.readAsText(file);
});

dom.toggleTimerAlarmBtn.addEventListener('click', () => {
  unlockAudioContext();
  const nextState = store.dispatch({ type: 'TOGGLE_TIMER_ALARM' });
  const isEn = normalizeLang(nextState && nextState.language) === 'en';
  showDrawerToast(isEn
    ? (nextState.timerAlarmEnabled ? 'TIMER ALARM: ON' : 'TIMER ALARM: OFF')
    : (nextState.timerAlarmEnabled ? 'ALARM TIMER: AKTIF' : 'ALARM TIMER: NONAKTIF'));
});

dom.toggleLockScreenSurfaceBtn.addEventListener('click', () => {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const nextLock = !uiState.lockScreenSurfaceEnabled;
  uiStore.patch({ lockScreenSurfaceEnabled: nextLock });
  try { localStorage.setItem('rutinitas_lockscreen_surface', String(nextLock)); } catch (_) {}
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.setLockScreenSurfaceEnabled === 'function') {
    bridge.setLockScreenSurfaceEnabled(nextLock);
  }
  dom.toggleLockScreenSurfaceBtn.classList.toggle('selected', nextLock);
  dom.toggleLockScreenSurfaceBtn.textContent = isEn
    ? (nextLock ? 'SHOW ON LOCK SCREEN · ON' : 'SHOW ON LOCK SCREEN · OFF')
    : (nextLock ? 'TAMPIL DI LAYAR KUNCI · AKTIF' : 'TAMPIL DI LAYAR KUNCI · NONAKTIF');
  renderLockScreenActivationHint(nextLock, store.getState() && store.getState().language);
  showDrawerToast(isEn
    ? (nextLock ? 'SHOW ON LOCK SCREEN ON' : 'SHOW ON LOCK SCREEN OFF')
    : (nextLock ? 'TAMPIL DI LAYAR KUNCI AKTIF' : 'TAMPIL DI LAYAR KUNCI NONAKTIF'));
});

dom.openOverlaySettingsBtn.addEventListener('click', () => {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.openOverlaySettings === 'function') {
    bridge.openOverlaySettings();
    syncAndroidSurfacePreferences();
  } else {
    showDrawerToast(isEn
      ? 'OPEN ANDROID SETTINGS · DISPLAY OVER OTHER APPS'
      : 'BUKA SETELAN ANDROID · TAMPIL DI ATAS APLIKASI LAIN');
  }
});

dom.toggleNotificationSurfaceBtn.addEventListener('click', () => {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const nextNotif = !uiState.notificationSurfaceEnabled;
  uiStore.patch({ notificationSurfaceEnabled: nextNotif });
  try { localStorage.setItem('rutinitas_notification_surface', String(nextNotif)); } catch (_) {}
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.setNotificationSurfaceEnabled === 'function') {
    bridge.setNotificationSurfaceEnabled(nextNotif);
  }
  dom.toggleNotificationSurfaceBtn.classList.toggle('selected', nextNotif);
  dom.toggleNotificationSurfaceBtn.textContent = isEn
    ? (nextNotif ? 'ROUTINE NOTIFICATION · ON' : 'ROUTINE NOTIFICATION · OFF')
    : (nextNotif ? 'NOTIFIKASI RUTINITAS · AKTIF' : 'NOTIFIKASI RUTINITAS · NONAKTIF');
  showDrawerToast(isEn
    ? (nextNotif ? 'ROUTINE NOTIFICATION ON' : 'ROUTINE NOTIFICATION OFF')
    : (nextNotif ? 'NOTIFIKASI RUTINITAS AKTIF' : 'NOTIFIKASI RUTINITAS NONAKTIF'));
});

dom.openNotificationSettingsBtn.addEventListener('click', () => {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.openNotificationSettings === 'function') {
    bridge.openNotificationSettings();
    syncAndroidSurfacePreferences();
  } else {
    showDrawerToast(isEn
      ? 'OPEN ANDROID SETTINGS · APPS · NOTIFICATIONS'
      : 'BUKA SETELAN ANDROID · APLIKASI · NOTIFIKASI');
  }
});

dom.openDeviceDateTimeSettingsBtn.addEventListener('click', () => {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.openDeviceDateTimeSettings === 'function') {
    bridge.openDeviceDateTimeSettings();
  } else {
    showDrawerToast(isEn
      ? 'OPEN ANDROID SETTINGS · DATE & TIME'
      : 'BUKA SETELAN ANDROID · TANGGAL & WAKTU');
  }
});

function loadFavoriteAppPkgs(force = false) {
  if (!force && favoriteAppPkgs instanceof Set) return favoriteAppPkgs;
  const next = new Set();
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.getFavoriteAppsJson === 'function') {
    try {
      const parsed = JSON.parse(String(bridge.getFavoriteAppsJson() || '[]'));
      if (Array.isArray(parsed)) {
        parsed.forEach((p) => { if (typeof p === 'string' && p.trim()) next.add(p.trim()); });
      }
    } catch (_) {}
  }
  favoriteAppPkgs = next;
  return next;
}

// [LAUNCHER-SORT-HOOK] Dedicated sort helper so pinned/favorite apps & shortcuts float to the top without categories.
function getLauncherItemFavKey(item) {
  if (!item) return '';
  return item.kind === 'shortcut' && item.id ? item.id : item.pkg;
}

function isLauncherItemFavorite(favs, item) {
  if (!favs || !item) return false;
  const key = getLauncherItemFavKey(item);
  return key ? favs.has(key) : false;
}

function sortAppLauncherItems(items) {
  const favs = loadFavoriteAppPkgs();
  return items.sort((a, b) => {
    const aFav = isLauncherItemFavorite(favs, a) ? 1 : 0;
    const bFav = isLauncherItemFavorite(favs, b) ? 1 : 0;
    if (aFav !== bFav) return bFav - aFav;
    const cmp = a.label.toLowerCase().localeCompare(b.label.toLowerCase());
    if (cmp !== 0) return cmp;
    return String(a.id || a.pkg).localeCompare(String(b.id || b.pkg));
  });
}

function openAppLauncherMenu(app, x = 0, y = 0) {
  if (!dom.appLauncherMenuOverlay || !app) return;
  launcherMenuTargetApp = app;
  const lang = normalizeLang(store.getState() && store.getState().language);
  const favs = loadFavoriteAppPkgs();
  const isFav = isLauncherItemFavorite(favs, app);
  const isShortcut = app.kind === 'shortcut';
  if (dom.appLauncherMenuTitle) dom.appLauncherMenuTitle.textContent = app.label;
  if (dom.appLauncherMenuPinBtn) dom.appLauncherMenuPinBtn.textContent = t(lang, isFav ? 'launcher.unpin' : 'launcher.pin');
  if (dom.appLauncherMenuUninstallBtn) {
    dom.appLauncherMenuUninstallBtn.textContent = t(lang, isShortcut ? 'launcher.removeShortcut' : 'launcher.uninstall');
  }
  dom.appLauncherMenuOverlay.classList.remove('hidden');
  const menuEl = dom.appLauncherMenuModal;
  if (menuEl && menuEl.style) {
    const pad = 8;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 360;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 640;
    const rect = typeof menuEl.getBoundingClientRect === 'function' ? menuEl.getBoundingClientRect() : null;
    const mw = (rect && rect.width) || 184;
    const mh = (rect && rect.height) || 148;
    const left = Math.max(pad, Math.min(vw - mw - pad, x));
    const top = Math.max(pad, Math.min(vh - mh - pad, y));
    menuEl.style.left = `${Math.round(left)}px`;
    menuEl.style.top = `${Math.round(top)}px`;
  }
}

function closeAppLauncherMenu() {
  launcherMenuTargetApp = null;
  if (dom.appLauncherMenuOverlay) dom.appLauncherMenuOverlay.classList.add('hidden');
}

function invalidateInstalledAppsCache() {
  cachedInstalledApps = null;
  cachedAppRowNodes = null;
  lastInstalledAppsVersion = -1;
  if (dom.appLauncherOverlay && !dom.appLauncherOverlay.classList.contains('hidden')) {
    renderAppLauncherList(dom.appLauncherSearchInput ? dom.appLauncherSearchInput.value : '');
  }
}

function loadInstalledApps() {
  if (Array.isArray(cachedInstalledApps)) return cachedInstalledApps;
  cachedAppRowNodes = null;
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.getInstalledAppsJson !== 'function') {
    cachedInstalledApps = [];
    return cachedInstalledApps;
  }
  try {
    const raw = bridge.getInstalledAppsJson();
    // [PERF-NONBLOCKING-APPS] null means native bgExecutor is warming the cache; wait for window.__onInstalledAppsReady().
    if (raw === null || raw === undefined) {
      return [];
    }
    if (typeof bridge.getInstalledAppsVersion === 'function') {
      const ver = Number(bridge.getInstalledAppsVersion());
      if (Number.isFinite(ver)) lastInstalledAppsVersion = ver;
    }
    const parsed = JSON.parse(String(raw || '[]'));
    if (!Array.isArray(parsed)) {
      cachedInstalledApps = [];
      return cachedInstalledApps;
    }
    cachedInstalledApps = sortAppLauncherItems(
      parsed
        .filter((item) => item && typeof item.pkg === 'string' && item.pkg.trim().length > 0)
        .map((item) => {
          const pkg = item.pkg.trim();
          const kind = item.kind === 'shortcut' && typeof item.shortcutId === 'string' && item.shortcutId.trim()
            ? 'shortcut'
            : 'app';
          const shortcutId = kind === 'shortcut' ? item.shortcutId.trim() : '';
          const userSerial = kind === 'shortcut' && Number.isFinite(Number(item.userSerial)) ? Number(item.userSerial) : 0;
          const id = (typeof item.id === 'string' && item.id.trim())
            ? item.id.trim()
            : (kind === 'shortcut' ? `sc:${userSerial}:${pkg}:${shortcutId}` : `app:${pkg}`);
          const label = (typeof item.label === 'string' && item.label.trim().length > 0) ? item.label.trim() : pkg;
          return kind === 'shortcut'
            ? { id, kind, label, pkg, shortcutId, userSerial }
            : { id, kind, label, pkg };
        })
    );
  } catch (_) {
    cachedInstalledApps = [];
  }
  return cachedInstalledApps;
}

function getAppLauncherRowNodes(allApps) {
  if (Array.isArray(cachedAppRowNodes)) return cachedAppRowNodes;
  const favs = loadFavoriteAppPkgs();
  cachedAppRowNodes = allApps.map((app) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isFav = isLauncherItemFavorite(favs, app);
    btn.className = 'app-launcher-item' + (isFav ? ' is-favorite' : '');
    btn.setAttribute('role', 'listitem');
    btn.setAttribute('data-pkg', app.pkg);
    btn.setAttribute('data-item-id', app.id || app.pkg);
    btn.dataset.pkg = app.pkg;
    btn.dataset.itemId = app.id || app.pkg;
    btn.textContent = app.label;
    return {
      app,
      btn,
      labelLower: app.label.toLowerCase()
    };
  });
  return cachedAppRowNodes;
}

function renderAppLauncherList(rawQuery = '') {
  if (!dom.appLauncherList) return;
  const lang = normalizeLang(store.getState() && store.getState().language);
  const allApps = loadInstalledApps();
  const rowNodes = getAppLauncherRowNodes(allApps);
  const q = String(rawQuery || '').trim().toLowerCase();
  const nextFiltered = [];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < rowNodes.length; i += 1) {
    const row = rowNodes[i];
    if (q && !row.labelLower.includes(q)) continue;
    const isTop = Boolean(q && nextFiltered.length === 0);
    if (row.btn.classList.contains('is-top-match') !== isTop) {
      row.btn.classList.toggle('is-top-match', isTop);
    }
    nextFiltered.push(row.app);
    frag.appendChild(row.btn);
  }
  filteredInstalledApps = nextFiltered;

  if (typeof dom.appLauncherList.replaceChildren === 'function') {
    dom.appLauncherList.replaceChildren(frag);
  } else {
    dom.appLauncherList.innerHTML = '';
    dom.appLauncherList.appendChild(frag);
  }

  if (dom.appLauncherEmptyHint) {
    const isEmpty = filteredInstalledApps.length === 0;
    dom.appLauncherEmptyHint.classList.toggle('hidden', !isEmpty);
    if (isEmpty) {
      dom.appLauncherEmptyHint.textContent = t(lang, allApps.length === 0 ? 'launcher.empty' : 'launcher.noMatch');
    }
  }
}

function openAppLauncher() {
  if (!dom.appLauncherOverlay) return;
  closeCustomSelectPopover();
  closePriorJuzPopover();
  launcherInputFocused = false;
  dom.appLauncherOverlay.classList.remove('hidden');
  if (dom.openAppLauncherBtn) dom.openAppLauncherBtn.setAttribute('aria-expanded', 'true');
  if (dom.appLauncherSearchInput) dom.appLauncherSearchInput.value = '';
  renderAppLauncherList('');
}

function closeAppLauncher() {
  closeAppLauncherMenu();
  if (!dom.appLauncherOverlay) return;
  const wasOpen = !dom.appLauncherOverlay.classList.contains('hidden');
  const hadFocus = launcherInputFocused || Boolean(
    dom.appLauncherSearchInput
    && typeof document !== 'undefined'
    && document.activeElement === dom.appLauncherSearchInput
  );
  launcherInputFocused = false;
  if (hadFocus && dom.appLauncherSearchInput && typeof dom.appLauncherSearchInput.blur === 'function') {
    dom.appLauncherSearchInput.blur();
  }
  dom.appLauncherOverlay.classList.add('hidden');
  if (dom.openAppLauncherBtn) dom.openAppLauncherBtn.setAttribute('aria-expanded', 'false');
  if (wasOpen) {
    if (dom.appLauncherList) {
      if (typeof dom.appLauncherList.replaceChildren === 'function') {
        dom.appLauncherList.replaceChildren();
      } else {
        dom.appLauncherList.innerHTML = '';
      }
    }
    filteredInstalledApps = [];
    if (hadFocus) {
      const bridge = getAndroidBridge();
      if (bridge && typeof bridge.hideSoftKeyboard === 'function') {
        try { bridge.hideSoftKeyboard(); } catch (_) {}
      }
    }
  }
}

function launchAppFromLauncher(target) {
  const item = (target && typeof target === 'object') ? target : null;
  const safePkg = item ? String(item.pkg || '').trim() : String(target || '').trim();
  if (!safePkg) return;
  const bridge = getAndroidBridge();
  if (item && item.kind === 'shortcut' && item.shortcutId && bridge && typeof bridge.launchShortcut === 'function') {
    bridge.launchShortcut(safePkg, item.shortcutId, Number(item.userSerial) || 0);
  } else if (bridge && typeof bridge.launchApp === 'function') {
    bridge.launchApp(safePkg);
  }
  closeAppLauncher();
}

if (dom.toggleLauncherModeBtn) {
  dom.toggleLauncherModeBtn.addEventListener('click', () => {
    const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
    const cur = getLauncherBridgeState();
    const nextEnabled = !cur.isDefault;
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setLauncherModeEnabled === 'function') {
      bridge.setLauncherModeEnabled(nextEnabled);
    }
    if (nextEnabled) {
      if (bridge && typeof bridge.openHomeLauncherSettings === 'function') {
        bridge.openHomeLauncherSettings();
      } else {
        showDrawerToast(isEn
          ? 'OPEN ANDROID SETTINGS · DEFAULT HOME APP'
          : 'BUKA SETELAN ANDROID · APLIKASI LAYAR UTAMA');
      }
    } else {
      cachedInstalledApps = null;
      cachedAppRowNodes = null;
      showDrawerToast(isEn ? 'LAUNCHER MODE OFF' : 'MODE LAUNCHER NONAKTIF');
    }
    syncLauncherModeUI(store.getState() && store.getState().language, {
      enabled: nextEnabled,
      isDefault: false
    });
  });
}

if (dom.openHomeSettingsBtn) {
  dom.openHomeSettingsBtn.addEventListener('click', () => {
    const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.openHomeLauncherSettings === 'function') {
      bridge.openHomeLauncherSettings();
    } else {
      showDrawerToast(isEn
        ? 'OPEN ANDROID SETTINGS · DEFAULT HOME APP'
        : 'BUKA SETELAN ANDROID · APLIKASI LAYAR UTAMA');
    }
  });
}

if (dom.openAppLauncherBtn) {
  dom.openAppLauncherBtn.addEventListener('click', openAppLauncher);
}

if (dom.closeAppLauncherBtn) {
  dom.closeAppLauncherBtn.addEventListener('click', closeAppLauncher);
}

if (dom.appLauncherOverlay) {
  dom.appLauncherOverlay.addEventListener('click', (e) => {
    if (e.target === dom.appLauncherOverlay) closeAppLauncher();
  });
}

if (dom.appLauncherSearchInput) {
  dom.appLauncherSearchInput.addEventListener('focus', () => {
    launcherInputFocused = true;
  });
  dom.appLauncherSearchInput.addEventListener('blur', () => {
    launcherInputFocused = false;
  });
  dom.appLauncherSearchInput.addEventListener('input', () => {
    renderAppLauncherList(dom.appLauncherSearchInput.value);
  });
  dom.appLauncherSearchInput.addEventListener('keydown', (e) => {
    const isEnter = e && (e.key === 'Enter' || e.key === 'Go' || e.key === 'Search' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.keyCode === 13);
    if (!isEnter) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (filteredInstalledApps.length > 0) {
      triggerKeySubmitFeedback();
      launchAppFromLauncher(filteredInstalledApps[0]);
    }
  });
}

if (dom.appLauncherList) {
  let lpTimer = 0;
  let lpItemId = '';
  let lpStartX = 0;
  let lpStartY = 0;
  const clearLongPress = () => {
    if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; }
    lpItemId = '';
  };
  const findLauncherItem = (idOrPkg) => {
    if (!idOrPkg) return null;
    const apps = loadInstalledApps();
    return apps.find((a) => a.id === idOrPkg) || apps.find((a) => a.pkg === idOrPkg) || null;
  };
  dom.appLauncherList.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    const itemBtn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.app-launcher-item') : null;
    const itemId = itemBtn && ((itemBtn.dataset && (itemBtn.dataset.itemId || itemBtn.dataset.pkg))
      || (typeof itemBtn.getAttribute === 'function' && (itemBtn.getAttribute('data-item-id') || itemBtn.getAttribute('data-pkg'))));
    if (!itemId) return;
    clearLongPress();
    lpItemId = itemId;
    lpStartX = Number(e.clientX) || 0;
    lpStartY = Number(e.clientY) || 0;
    lpTimer = setTimeout(() => {
      const targetId = lpItemId;
      lpTimer = 0;
      lpItemId = '';
      const app = findLauncherItem(targetId);
      if (app) {
        suppressNextLauncherClickPkg = targetId;
        openAppLauncherMenu(app, lpStartX, lpStartY);
      }
    }, 500);
  }, { passive: true });
  dom.appLauncherList.addEventListener('pointermove', (e) => {
    if (!lpTimer) return;
    if (Math.abs((Number(e.clientX) || 0) - lpStartX) > 10 || Math.abs((Number(e.clientY) || 0) - lpStartY) > 10) {
      clearLongPress();
    }
  }, { passive: true });
  dom.appLauncherList.addEventListener('pointerup', clearLongPress, { passive: true });
  dom.appLauncherList.addEventListener('pointercancel', clearLongPress, { passive: true });
  dom.appLauncherList.addEventListener('contextmenu', (e) => {
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('.app-launcher-item')) {
      e.preventDefault();
    }
  });
  dom.appLauncherList.addEventListener('click', (e) => {
    const target = e && e.target;
    const itemBtn = (target && typeof target.closest === 'function')
      ? target.closest('.app-launcher-item')
      : target;
    const itemId = itemBtn && ((itemBtn.dataset && (itemBtn.dataset.itemId || itemBtn.dataset.pkg))
      || (typeof itemBtn.getAttribute === 'function' && (itemBtn.getAttribute('data-item-id') || itemBtn.getAttribute('data-pkg'))));
    if (itemId && itemId === suppressNextLauncherClickPkg) {
      suppressNextLauncherClickPkg = '';
      return;
    }
    if (itemId) {
      const item = findLauncherItem(itemId);
      launchAppFromLauncher(item || itemId);
    }
  });
}

if (dom.appLauncherMenuOverlay) {
  dom.appLauncherMenuOverlay.addEventListener('click', (e) => {
    if (e.target === dom.appLauncherMenuOverlay) closeAppLauncherMenu();
  });
}
if (dom.appLauncherMenuPinBtn) {
  dom.appLauncherMenuPinBtn.addEventListener('click', () => {
    const app = launcherMenuTargetApp;
    closeAppLauncherMenu();
    if (!app) return;
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.toggleFavoriteApp === 'function') {
      try { bridge.toggleFavoriteApp(getLauncherItemFavKey(app)); } catch (_) {}
    }
    loadFavoriteAppPkgs(true);
    cachedInstalledApps = null;
    cachedAppRowNodes = null;
    renderAppLauncherList(dom.appLauncherSearchInput ? dom.appLauncherSearchInput.value : '');
  });
}
if (dom.appLauncherMenuInfoBtn) {
  dom.appLauncherMenuInfoBtn.addEventListener('click', () => {
    const app = launcherMenuTargetApp;
    closeAppLauncherMenu();
    if (!app) return;
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.openAppInfo === 'function') { try { bridge.openAppInfo(app.pkg); } catch (_) {} }
  });
}
if (dom.appLauncherMenuUninstallBtn) {
  dom.appLauncherMenuUninstallBtn.addEventListener('click', () => {
    const app = launcherMenuTargetApp;
    closeAppLauncherMenu();
    if (!app) return;
    const bridge = getAndroidBridge();
    if (app.kind === 'shortcut' && app.shortcutId && bridge && typeof bridge.unpinShortcut === 'function') {
      try { bridge.unpinShortcut(app.pkg, app.shortcutId, Number(app.userSerial) || 0); } catch (_) {}
      invalidateInstalledAppsCache();
      return;
    }
    if (bridge && typeof bridge.uninstallApp === 'function') { try { bridge.uninstallApp(app.pkg); } catch (_) {} }
  });
}

(function bindLauncherSwipeUp() {
  const topFixed = document.querySelector('.shell-top-fixed');
  if (!topFixed) return;
  let touchStartX = 0;
  let touchStartY = 0;
  let tracking = false;
  topFixed.addEventListener('touchstart', (e) => {
    const t0 = e && e.touches && e.touches[0];
    if (!t0 || !dom.openAppLauncherBtn || dom.openAppLauncherBtn.classList.contains('hidden')) {
      tracking = false;
      return;
    }
    tracking = true;
    touchStartX = Number(t0.clientX) || 0;
    touchStartY = Number(t0.clientY) || 0;
  }, { passive: true });
  topFixed.addEventListener('touchend', (e) => {
    if (!tracking) return;
    tracking = false;
    if (!dom.openAppLauncherBtn || dom.openAppLauncherBtn.classList.contains('hidden')) return;
    const tEnd = e && e.changedTouches && e.changedTouches[0];
    if (!tEnd) return;
    const dx = (Number(tEnd.clientX) || 0) - touchStartX;
    const dy = (Number(tEnd.clientY) || 0) - touchStartY;
    if (dy < -50 && Math.abs(dy) > Math.abs(dx) * 1.4) {
      openAppLauncher();
    }
  }, { passive: true });
})();

if (dom.onboardingSaveBtn) {
  dom.onboardingSaveBtn.addEventListener('click', () => {
    if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
    store.dispatch({ type: 'COMPLETE_ONBOARDING' });
  });
}

const languageOnboardingModalEl = document.getElementById('languageOnboardingModal');
if (languageOnboardingModalEl) {
  languageOnboardingModalEl.addEventListener('scroll', () => {
    if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  }, { passive: true });
}

if (dom.languageSelect) {
  dom.languageSelect.addEventListener('change', () => {
    store.dispatch({ type: 'SET_LANGUAGE', language: dom.languageSelect.value === 'en' ? 'en' : 'id' });
  });
}

if (dom.timeFormatSelect) {
  dom.timeFormatSelect.addEventListener('change', () => {
    const nextFmt = dom.timeFormatSelect.value === '24h' ? '24h' : '12h';
    const nextState = store.dispatch({ type: 'SET_TIME_FORMAT', timeFormat: nextFmt });
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    showDrawerToast(isEn
      ? `TIME FORMAT: ${nextState.timeFormat === '24h' ? '24-HOUR' : '12-HOUR (AM/PM)'}`
      : `FORMAT WAKTU: ${nextState.timeFormat === '24h' ? '24 JAM' : '12 JAM (AM/PM)'}`);
  });
}

dom.themePreferenceSelect.addEventListener('change', () => {
  store.dispatch({ type: 'SET_THEME', themePreference: dom.themePreferenceSelect.value });
});

if (dom.tapFeedbackSelect) {
  dom.tapFeedbackSelect.addEventListener('change', () => {
    const nextState = store.dispatch({ type: 'SET_TAP_FEEDBACK', tapFeedbackMode: dom.tapFeedbackSelect.value });
    const mode = (nextState && nextState.tapFeedbackMode) || 'haptic';
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    triggerTapFeedback(mode, false);
    const labels = isEn
      ? { off: 'OFF', haptic: 'SOFT HAPTIC', sound: 'CLICK SOUND', both: 'HAPTIC + SOUND' }
      : { off: 'MATI', haptic: 'GETAR RINGAN', sound: 'SUARA KLIK', both: 'GETAR + SUARA' };
    showDrawerToast(`${isEn ? 'TAP FEEDBACK' : 'RESPONS KETUKAN'}: ${labels[mode] || labels.haptic}`);
  });
}

if (dom.openTimerNotifPermissionBtn) {
  dom.openTimerNotifPermissionBtn.addEventListener('click', () => {
    const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.requestNotificationPermission === 'function') {
      bridge.requestNotificationPermission();
      syncAndroidSurfacePreferences();
    } else if (bridge && typeof bridge.openNotificationSettings === 'function') {
      bridge.openNotificationSettings();
      syncAndroidSurfacePreferences();
    } else {
      showDrawerToast(isEn ? 'OPEN ANDROID SETTINGS · ALLOW NOTIFICATIONS' : 'BUKA SETELAN ANDROID · IZINKAN NOTIFIKASI');
    }
  });
}

if (dom.openExactAlarmSettingsBtn) {
  dom.openExactAlarmSettingsBtn.addEventListener('click', () => {
    const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.openExactAlarmSettings === 'function') {
      bridge.openExactAlarmSettings();
      syncAndroidSurfacePreferences();
    } else {
      showDrawerToast(isEn ? 'OPEN ANDROID SETTINGS · ALLOW EXACT ALARMS' : 'BUKA SETELAN ANDROID · IZINKAN ALARM TEPAT WAKTU');
    }
  });
}

dom.testTimerAlarmBtn.addEventListener('click', () => {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  playTimerClockChime(true);
  const bridge = getAndroidBridge();
  if (bridge && typeof bridge.testTimerAlarmNotification === 'function') {
    bridge.testTimerAlarmNotification();
  }
  syncAndroidSurfacePreferences();
  const audioWarning = (bridge && typeof bridge.getAlarmAudioWarning === 'function')
    ? String(bridge.getAlarmAudioWarning() || '').trim()
    : ((bridge && typeof bridge.isAlarmVolumeZero === 'function' && bridge.isAlarmVolumeZero())
      ? (isEn ? 'Android alarm volume is 0.' : 'Volume Alarm Android masih 0.')
      : '');
  if (audioWarning) {
    showDrawerToast(`${isEn ? 'ALARM PLAYED' : 'ALARM DIBUNYIKAN'} · ${audioWarning.toUpperCase()}`);
  } else if (bridge && typeof bridge.canPostNotifications === 'function' && !bridge.canPostNotifications()) {
    showDrawerToast(isEn
      ? 'ALARM PLAYED · ALLOW NOTIFICATIONS FOR SCREEN OFF'
      : 'ALARM DIBUNYIKAN · IZINKAN NOTIFIKASI UNTUK LAYAR MATI');
  } else if (bridge && typeof bridge.canScheduleExactAlarms === 'function' && !bridge.canScheduleExactAlarms()) {
    showDrawerToast(isEn
      ? 'ALARM PLAYED · ALLOW EXACT ALARMS'
      : 'ALARM DIBUNYIKAN · IZINKAN ALARM TEPAT WAKTU');
  } else {
    showDrawerToast(isEn ? 'ALARM PLAYED' : 'ALARM DIBUNYIKAN');
  }
});

dom.resetTodayBtn.addEventListener('click', () => {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  firedAlarmKeys.clear();
  syncWakeLock(false);
  store.dispatch({ type: 'RESET_TODAY' });
  showDrawerToast(isEn ? "TODAY'S PROGRESS & TIMERS RESET" : 'PROGRES & TIMER HARI INI DIRESET');
});

// [ADVANCED-SETTINGS] Pengikatan UI Pengaturan Lanjutan (lipat bawaan, validasi jam/durasi, timer aktif & reset).
function clearPrimaryAlarmDedupe(stateObj, forceRunning = false) {
  const timers = stateObj && stateObj.blockTimers;
  if (!timers) return;
  ['primary_hifz', 'primary_hifz_step_0', 'primary_hifz_step_1', 'primary_hifz_step_2'].forEach((k) => {
    const r = timers[k];
    if (r && r.startedAtMs && (forceRunning || r.alarmFired === false)) {
      firedAlarmKeys.delete(`${k}_${r.startedAtMs}`);
    }
  });
}

function formatStepOverflowRejectionToast(stateObj, patch) {
  const isEn = normalizeLang(stateObj && stateObj.language) === 'en';
  const autoSub = patch.autoSubstepDurations !== undefined ? Boolean(patch.autoSubstepDurations) : (stateObj.autoSubstepDurations !== false);
  const winAuto = patch.hifzWindowAuto !== undefined ? Boolean(patch.hifzWindowAuto) : (stateObj.hifzWindowAuto !== false);
  const m = patch.manzilMins !== undefined ? Math.max(1, Math.min(240, Math.round(Number(patch.manzilMins) || 30))) : stateObj.manzilMins;
  const s = patch.sabqiMins !== undefined ? Math.max(1, Math.min(240, Math.round(Number(patch.sabqiMins) || 30))) : stateObj.sabqiMins;
  const b = patch.sabaqMins !== undefined ? Math.max(1, Math.min(240, Math.round(Number(patch.sabaqMins) || 30))) : stateObj.sabaqMins;
  const subSum = autoSub ? 90 : (m + s + b);
  const totalHifz = winAuto ? 480 : (patch.hifzWindowMins !== undefined ? Math.max(5, Math.min(480, Math.round(Number(patch.hifzWindowMins) || 90))) : stateObj.hifzWindowMins);
  if (isEn) {
    if (patch.hifzWindowMins !== undefined && !winAuto && subSum > totalHifz) {
      return `REJECTED: HIFZ WINDOW (${totalHifz}M) IS LESS THAN MANZIL+SABQI+SABAQ (${subSum}M)`;
    }
    return `REJECTED: MANZIL+SABQI+SABAQ (${subSum}M) EXCEEDS HIFZ WINDOW (${totalHifz}M)`;
  }
  if (patch.hifzWindowMins !== undefined && !winAuto && subSum > totalHifz) {
    return `DITOLAK: RENTANG HAFALAN (${totalHifz}M) KURANG DARI MANZIL+SABQI+SABAQ (${subSum}M)`;
  }
  return `DITOLAK: MANZIL+SABQI+SABAQ (${subSum}M) MELEBIHI RENTANG HAFALAN (${totalHifz}M)`;
}

function applyAdvancedPatchAndSyncInput(patch, el, stateKey, toastMsg) {
  const prevState = store.getState();
  // Hapus dedupe SEBELUM dispatch karena store.subscribe memanggil evaluateStartGatedAlarms secara sinkron.
  clearPrimaryAlarmDedupe(prevState, true);
  const nextState = store.dispatch({ type: 'UPDATE_ADVANCED_SETTINGS', patch, now: new Date() });
  clearPrimaryAlarmDedupe(nextState, false);
  if (el && stateKey && nextState[stateKey] !== undefined) {
    el.value = String(nextState[stateKey]);
    if (el.dataset) el.dataset.lastSyncedVal = String(nextState[stateKey]);
  }
  const rejected = nextState === prevState
    && stateKey && patch[stateKey] !== undefined
    && Number(patch[stateKey]) !== Number(prevState[stateKey]);
  if (rejected) {
    showDrawerToast(formatStepOverflowRejectionToast(prevState, patch));
    return nextState;
  }
  if (toastMsg) showDrawerToast(toastMsg);
  return nextState;
}

if (dom.advancedSettingsToggleBtn) {
  dom.advancedSettingsToggleBtn.addEventListener('click', () => {
    setHifzAccordion('advanced', !advancedSettingsAccordionOpen);
  });
}

if (dom.inpAdvEvalStart) {
  dom.inpAdvEvalStart.addEventListener('change', () => {
    const rawVal = String(dom.inpAdvEvalStart.value || '').trim();
    if (!rawVal) { syncSettingsDrawerUI({ activeOnly: true }); return; }
    const nextState = applyAdvancedPatchAndSyncInput({ evalStartTime: rawVal }, dom.inpAdvEvalStart, 'evalStartTime', null);
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    const dispEval = formatDisplayTime(nextState.evalStartTime, nextState && nextState.timeFormat);
    showDrawerToast(isEn
      ? (nextState.evalStartTime !== rawVal
          ? `EVALUATION ADJUSTED TO ${dispEval} (AT LEAST 15M BEFORE BEDTIME)`
          : `EVALUATION START: ${dispEval}`)
      : (nextState.evalStartTime !== rawVal
          ? `EVALUASI DISESUAIKAN KE ${dispEval} (MAKS 15M SEBELUM TIDUR)`
          : `MULAI EVALUASI: ${dispEval}`));
  });
}

if (dom.inpAdvSleepStart) {
  dom.inpAdvSleepStart.addEventListener('change', () => {
    const rawVal = String(dom.inpAdvSleepStart.value || '').trim();
    if (!rawVal) { syncSettingsDrawerUI({ activeOnly: true }); return; }
    const nextState = applyAdvancedPatchAndSyncInput({ sleepStartTime: rawVal }, dom.inpAdvSleepStart, 'sleepStartTime', null);
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    const dispSleep = formatDisplayTime(nextState.sleepStartTime, nextState && nextState.timeFormat);
    showDrawerToast(isEn
      ? `BEDTIME START: ${dispSleep}`
      : `MULAI TIDUR: ${dispSleep}`);
  });
}

if (dom.toggleAdvAutoSubstepsBtn) {
  dom.toggleAdvAutoSubstepsBtn.addEventListener('click', () => {
    const nextAuto = !(store.getState().autoSubstepDurations !== false);
    const nextState = applyAdvancedPatchAndSyncInput({ autoSubstepDurations: nextAuto }, null, null, null);
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    showDrawerToast(isEn
      ? (nextState.autoSubstepDurations ? 'FAJR STEP DURATIONS: AUTO' : 'FAJR STEP DURATIONS: MANUAL')
      : (nextState.autoSubstepDurations ? 'DURASI LANGKAH FAJAR: OTOMATIS' : 'DURASI LANGKAH FAJAR: MANUAL'));
  });
}

if (dom.inpAdvManzilMins) {
  dom.inpAdvManzilMins.addEventListener('change', () => {
    const prevState = store.getState();
    const rawVal = Number(dom.inpAdvManzilMins.value);
    const nextState = applyAdvancedPatchAndSyncInput(
      { manzilMins: rawVal },
      dom.inpAdvManzilMins,
      'manzilMins',
      null
    );
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    if (nextState !== prevState || rawVal === prevState.manzilMins) {
      showDrawerToast(isEn
        ? `FAJR MANZIL DURATION: ${nextState.manzilMins} ${nextState.manzilMins === 1 ? 'MIN' : 'MINS'}`
        : `DURASI MANZIL SUBUH: ${nextState.manzilMins} MENIT`);
    }
  });
}

if (dom.inpAdvSabqiMins) {
  dom.inpAdvSabqiMins.addEventListener('change', () => {
    const prevState = store.getState();
    const rawVal = Number(dom.inpAdvSabqiMins.value);
    const nextState = applyAdvancedPatchAndSyncInput(
      { sabqiMins: rawVal },
      dom.inpAdvSabqiMins,
      'sabqiMins',
      null
    );
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    if (nextState !== prevState || rawVal === prevState.sabqiMins) {
      showDrawerToast(isEn
        ? `FAJR SABQI DURATION: ${nextState.sabqiMins} ${nextState.sabqiMins === 1 ? 'MIN' : 'MINS'}`
        : `DURASI SABQI SUBUH: ${nextState.sabqiMins} MENIT`);
    }
  });
}

if (dom.inpAdvSabaqMins) {
  dom.inpAdvSabaqMins.addEventListener('change', () => {
    const prevState = store.getState();
    const rawVal = Number(dom.inpAdvSabaqMins.value);
    const nextState = applyAdvancedPatchAndSyncInput(
      { sabaqMins: rawVal },
      dom.inpAdvSabaqMins,
      'sabaqMins',
      null
    );
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    if (nextState !== prevState || rawVal === prevState.sabaqMins) {
      showDrawerToast(isEn
        ? `FAJR SABAQ DURATION: ${nextState.sabaqMins} ${nextState.sabaqMins === 1 ? 'MIN' : 'MINS'}`
        : `DURASI SABAQ SUBUH: ${nextState.sabaqMins} MENIT`);
    }
  });
}

if (dom.toggleAdvHifzWindowAutoBtn) {
  dom.toggleAdvHifzWindowAutoBtn.addEventListener('click', () => {
    const nextWinAuto = !(store.getState().hifzWindowAuto !== false);
    const nextState = applyAdvancedPatchAndSyncInput({ hifzWindowAuto: nextWinAuto }, null, null, null);
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    showDrawerToast(isEn
      ? (nextState.hifzWindowAuto ? 'TOTAL HIFZ WINDOW: AUTO' : 'TOTAL HIFZ WINDOW: MANUAL')
      : (nextState.hifzWindowAuto ? 'RENTANG TOTAL HAFALAN: OTOMATIS' : 'RENTANG TOTAL HAFALAN: MANUAL'));
  });
}

if (dom.inpAdvHifzWindowMins) {
  dom.inpAdvHifzWindowMins.addEventListener('change', () => {
    const prevState = store.getState();
    const rawVal = Number(dom.inpAdvHifzWindowMins.value);
    const nextState = applyAdvancedPatchAndSyncInput(
      { hifzWindowMins: rawVal },
      dom.inpAdvHifzWindowMins,
      'hifzWindowMins',
      null
    );
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    if (nextState !== prevState || rawVal === prevState.hifzWindowMins) {
      showDrawerToast(isEn
        ? `FAJR HIFZ WINDOW: ${nextState.hifzWindowMins} ${nextState.hifzWindowMins === 1 ? 'MIN' : 'MINS'}`
        : `RENTANG HAFALAN SUBUH: ${nextState.hifzWindowMins} MENIT`);
    }
  });
}

if (dom.inpAdvReadingDurMins) {
  dom.inpAdvReadingDurMins.addEventListener('change', () => {
    const nextState = applyAdvancedPatchAndSyncInput(
      { readingDurationMins: Number(dom.inpAdvReadingDurMins.value) },
      dom.inpAdvReadingDurMins,
      'readingDurationMins',
      null
    );
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    showDrawerToast(isEn
      ? `FAJR READING DURATION: ${nextState.readingDurationMins} ${nextState.readingDurationMins === 1 ? 'MIN' : 'MINS'}`
      : `DURASI BACAAN SUBUH: ${nextState.readingDurationMins} MENIT`);
  });
}

if (dom.resetAdvancedSettingsBtn) {
  dom.resetAdvancedSettingsBtn.addEventListener('click', () => {
    clearPrimaryAlarmDedupe(store.getState(), true);
    const nextState = store.dispatch({ type: 'RESET_ADVANCED_SETTINGS', now: new Date() });
    clearPrimaryAlarmDedupe(nextState, false);
    const isEn = normalizeLang(nextState && nextState.language) === 'en';
    showDrawerToast(isEn
      ? 'ADVANCED SETTINGS RESTORED TO DEFAULTS'
      : 'PENGATURAN LANJUTAN DIKEMBALIKAN KE BAWAAN');
  });
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => {
    commitPendingSettingsInputs();
    flushPendingIDBBackup();
    flushPendingNativeBackup();
  });
  window.addEventListener('beforeunload', () => {
    commitPendingSettingsInputs();
    flushPendingIDBBackup();
    flushPendingNativeBackup();
  });
}

let lastResumeSyncAtMs = -1000;
function getMonotonicSyncMs() {
  return (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now()
    : Date.now();
}
function runResumeSync(now = new Date()) {
  const monoMs = getMonotonicSyncMs();
  if (monoMs - lastResumeSyncAtMs < 180) return;
  lastResumeSyncAtMs = monoMs;
  applyThemeAndClearBootBg();
  uiStore.markSettingsPanels(['system']);
  consumeAndroidFiredAlarms();
  syncTime(now);
  syncTimerAlarmsToAndroid(store.getState(), now);
  syncAndroidSurfacePreferencesOnResume();
  renderHome(now);
}

if (typeof window !== 'undefined') {
  window.__onAndroidBack = () => handleBackOrEscape({ fromAndroidBack: true });
  window.__onAndroidFlushBackup = () => {
    commitPendingSettingsInputs();
    flushPendingIDBBackup();
    flushPendingNativeBackup();
  };
  window.__onAndroidExportResult = (status) => {
    const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
    if (status === 'saved') {
      showDrawerToast(isEn ? 'BACKUP SAVED' : 'CADANGAN TERSIMPAN');
    } else if (status === 'cancelled') {
      showDrawerToast(isEn ? 'EXPORT CANCELLED' : 'EKSPOR DIBATALKAN');
    } else {
      showDrawerToast(isEn ? 'FAILED TO SAVE BACKUP' : 'GAGAL MENYIMPAN CADANGAN');
    }
  };
  window.__onInstalledAppsReady = () => {
    invalidateInstalledAppsCache();
  };
  // [LAUNCHER-READY] Return cleanly to Home screen when system Home intent arrives while in sub-views.
  window.__onAndroidHomeIntent = () => {
    const st = store.getState();
    if (!st || !st.languageSelected) return;
    closeAppLauncher();
    closeCustomSelectPopover();
    closePriorJuzPopover();
    closeHelpManual();
    closeIbadahStats();
    closeJuzSwitchConfirmModal(true);
    closeDeleteConfirmModal();
    closeUnifiedBlockEditor();
    if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) {
      closeQuranReader({ skipNavSync: true });
    }
    if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) {
      closeSettingsDrawer({ skipNavSync: true });
    }
    syncBottomNavVisual();
    flushHomeRenderIfDirty(new Date());
  };
  window.__onAndroidSurfaceCheck = () => {
    if (hasAndroidBridge()) syncAndroidSurfacePreferencesOnCheck();
  };
  window.__onAndroidAppResume = () => {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.getInstalledAppsVersion === 'function') {
      let ver = -1;
      try { ver = Number(bridge.getInstalledAppsVersion()); } catch (_) { ver = -1; }
      if (!Number.isFinite(ver) || ver !== lastInstalledAppsVersion) {
        invalidateInstalledAppsCache();
      }
    } else {
      invalidateInstalledAppsCache();
    }
    runResumeSync(new Date());
  };
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    runResumeSync(new Date());
  } else {
    commitPendingSettingsInputs();
    flushPendingIDBBackup();
    flushPendingNativeBackup();
    syncWakeLock(false);
  }
});

applyDevicePerformanceClass();

uiStore.patch({ selectedScheduleDay: new Date().getDay() });
applyThemeAndClearBootBg();
applyLanguagePreference(store.getState());
applyTimeFormatPreference(store.getState());

restoreFromIndexedDBIfNeeded(() => {
  applyThemeAndClearBootBg();
  applyLanguagePreference(store.getState());
  applyTimeFormatPreference(store.getState());
  const now = new Date();
  consumeAndroidFiredAlarms();
  syncTime(now);
  syncTimerAlarmsToAndroid(store.getState(), now, { type: 'RESTORE_IDB_STATE' });
  syncAndroidSurfacePreferences();
  renderHome(now);
  maybeRefreshGpsOnBoot();
});

const bootNow = new Date();
consumeAndroidFiredAlarms();
syncTime(bootNow);
syncTimerAlarmsToAndroid(store.getState(), bootNow);
syncAndroidSurfacePreferences();
renderHome(bootNow);

if (uiState.restoredFromBackup && typeof showDrawerToast === 'function') {
  const isEnRestored = normalizeLang(store.getState() && store.getState().language) === 'en';
  const rawTs = uiState.restoredFromBackup.savedAt || '';
  let tsLabel = '';
  if (rawTs) {
    try {
      const dt = new Date(rawTs);
      if (Number.isFinite(dt.getTime())) {
        tsLabel = dt.toLocaleString(isEnRestored ? 'en-US' : 'id-ID', {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit'
        });
      }
    } catch (_) {}
  }
  showDrawerToast(isEnRestored
    ? (tsLabel ? `DATA RESTORED FROM BACKUP (${tsLabel})` : 'DATA RESTORED FROM BACKUP')
    : (tsLabel ? `DATA DIPULIHKAN DARI CADANGAN (${tsLabel})` : 'DATA DIPULIHKAN DARI CADANGAN'));
  uiStore.patch({ restoredFromBackup: null });
}

if (typeof window.matchMedia === 'function') {
  const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemThemeChange = () => {
    if (store.getState().themePreference === 'system') applyThemeAndClearBootBg();
  };
  if (typeof systemThemeQuery.addEventListener === 'function') systemThemeQuery.addEventListener('change', onSystemThemeChange);
  else if (typeof systemThemeQuery.addListener === 'function') systemThemeQuery.addListener(onSystemThemeChange);
}

maybeRefreshGpsOnBoot();

setInterval(tickHeartbeat, 1000);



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
    archiveBackupBeforeReset();
    uiStore.resetSpanNavigation();
    firedAlarmKeys.clear();
    return store.dispatch({ type: 'RESET_ENGINE_STATE', fresh });
  },
  getSchedule: (now = new Date(), ahead = 0, isPreview = false) => buildDailySchedule(store.getState(), now, ahead, isPreview),
  getSelection: (now = new Date()) => getCurrentOrNextBlock(store.getState(), now),
  getPrescription: (now = new Date(), ahead = 0, isPreview = false) => getHifzPrescription(store.getState(), now, ahead, isPreview),
  formatReadingTargetForDisplay,
  evaluateAlarms: (now = new Date()) => evaluateStartGatedAlarms(now),
  syncTime,
  render: (now = new Date()) => renderHome(now),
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
    getRealPageAyahLineBounds,
    areLinesContiguousOnPage,
    setMushafLineMapFromPagesForTest,
    parseQuranMushafAsset,
    pushUndo,
    createDefaultState,
    normalizeState,
    buildExportBundle,
    validateAndParseBundle,
    hydrateCanonicalState,
    formatDisplayTime,
    t,
    applyStaticDomTranslations,
    inferLineUnitMode,
    getMergedCoveredLineRangesForUnits,
    getMergedCoveredAyahRangesForUnits,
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
    clipMemorizedUnitsSabqiToRange,
    getSabqiUnitPageSpan,
    getSabqiUnitLineRange,
    getSabqiUnitCumRanges,
    getSabqiUnits,
    getSabqiListHighlight,
    getSabqiRangeSummary,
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
    formatReadingTargetForDisplay,
    getPrimaryHifzWindowMins,
    getDawnHifzStepDurations,
    getReadingDurationMins,
    getDayBounds,
    getDailySabqiStatus,
    buildDailySchedule,
    IBADAH_PRESETS,
    IBADAH_PRESET_IDS,
    IBADAH_PRAYER_KEYS,
    IBADAH_SUNNAH_IDS,
    IBADAH_MAX_LOG_DAYS,
    hasAnyIbadahPresetEnabled,
    getIbadahPresetsForDay,
    getActivePrayerWindowKey,
    getElapsedPrayerKeysForDate,
    pruneIbadahLogs,
    computeIbadahStats,
    normalizeIbadahPresets,
    normalizeIbadahLogs,
    syncAlarmAudioWarningOnly,
    formatAnchorHuman,
    syncAndroidSurfacePreferences,
    getActiveQuranHifzTarget,
    fitQuranMushafLines,
    invalidateQuranFitCache,
    ensureQuranPickersPopulated,
    renderUnifiedScheduleTab,
    buildFullBackupEnvelope,
    verifyAndParseFullBackupEnvelope,
    sha256Hex,
    getNativeBackupStatusMeta,
    archiveBackupBeforeReset
  };
}

bindQuranReaderEvents();
(function initPillNavAndSelects() {
  const VIEW_ENTER_CLASSES = [
    'is-view-entering',
    'is-view-entering-b',
    'is-view-entering-left',
    'is-view-entering-left-b',
    'is-view-flat'
  ];
  const viewEnterTimers = new WeakMap();

  const clearViewEnterClasses = (el) => {
    if (!el || !el.classList) return;
    const tid = viewEnterTimers.get(el);
    if (tid) {
      clearTimeout(tid);
      viewEnterTimers.delete(el);
    }
    el.classList.remove(...VIEW_ENTER_CLASSES);
  };

  const triggerViewEnter = (el, dir = 1, flat = false) => {
    if (!el || !el.classList) return;
    clearViewEnterClasses(el);
    let forceFlat = flat;
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
      const rootCls = document.documentElement.classList;
      if (rootCls.contains('android-webview') || rootCls.contains('low-end-device')) {
        forceFlat = true;
      }
    }
    const useAlt = Boolean(el.dataset && el.dataset.viewAnimAlt === '1');
    if (el.dataset) el.dataset.viewAnimAlt = useAlt ? '0' : '1';
    if (forceFlat) el.classList.add('is-view-flat');
    const cls = dir < 0
      ? (useAlt ? 'is-view-entering-left-b' : 'is-view-entering-left')
      : (useAlt ? 'is-view-entering-b' : 'is-view-entering');
    el.classList.add(cls);
    if (typeof el.addEventListener === 'function' && el.dataset && el.dataset.viewAnimBound !== '1') {
      el.dataset.viewAnimBound = '1';
      el.addEventListener('animationend', (ev) => {
        const name = ev && ev.animationName;
        if (!name || name.indexOf('viewSlide') === 0) {
          clearViewEnterClasses(el);
        }
      });
    }
    if (typeof setTimeout === 'function') {
      viewEnterTimers.set(el, setTimeout(() => {
        viewEnterTimers.delete(el);
        el.classList.remove(...VIEW_ENTER_CLASSES);
      }, 200));
    }
  };

  const triggerHomeEnter = (dir = -1) => {
    if (dom.homeViewShell) {
      triggerViewEnter(dom.homeViewShell, dir, true);
    }
  };

  const getRealCurrentView = () => {
    const quranOpen = quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden');
    const overlayOpen = dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden');
    return quranOpen ? 'quran' : (overlayOpen ? uiState.activeSettingsCategory : 'home');
  };

  const applyBottomNavSwitch = (view) => {
    const quranOpen = quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden');
    const overlayOpen = dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden');
    const currentView = quranOpen ? 'quran' : (overlayOpen ? uiState.activeSettingsCategory : 'home');
    if (view === currentView) {
      driveBottomNavVisual(view);
      return;
    }

    const fromIdx = Object.prototype.hasOwnProperty.call(NAV_ORDER, currentView) ? NAV_ORDER[currentView] : 0;
    const toIdx = Object.prototype.hasOwnProperty.call(NAV_ORDER, view) ? NAV_ORDER[view] : 0;
    const dir = toIdx >= fromIdx ? 1 : -1;

    if (view === 'home') {
      if (quranOpen) closeQuranReader({ skipNavSync: true });
      if (overlayOpen) closeSettingsDrawer({ skipNavSync: true });
      driveBottomNavVisual('home');
      flushHomeRenderIfDirty(new Date());
      triggerHomeEnter(dir);
    } else if (view === 'quran') {
      openQuranReader();
      driveBottomNavVisual('quran');
      triggerViewEnter(
        (quranReaderDom.root && quranReaderDom.root.querySelector('.quran-reader-shell')) || quranReaderDom.root,
        dir,
        true
      );
    } else {
      if (quranOpen) closeQuranReader({ skipNavSync: true });
      if (!overlayOpen) {
        openSettingsDrawer(view, { skipNavSync: true });
        driveBottomNavVisual(view);
        triggerViewEnter(dom.settingsSheetModal || dom.settingsOverlay, dir, true);
      } else {
        const prevPanel = (dom.protocolCatPanelMap && dom.protocolCatPanelMap.get(currentView))
          || document.querySelector(`.protocol-cat-panel[data-cat-panel="${currentView}"]`);
        if (prevPanel) clearViewEnterClasses(prevPanel);
        const wasSystemDirty = Boolean(uiState.dirtySettingsPanels && uiState.dirtySettingsPanels.system);
        setSettingsCategory(view, true, { skipNavSync: true, skipLazySync: true });
        driveBottomNavVisual(view);
        syncSettingsDrawerUI({ activeOnly: true, skipCategorySync: true, resetScroll: true });
        const nextPanel = (dom.protocolCatPanelMap && dom.protocolCatPanelMap.get(view))
          || document.querySelector(`.protocol-cat-panel[data-cat-panel="${view}"]`);
        triggerViewEnter(nextPanel, dir, false);
        if (view === 'system' && !wasSystemDirty) syncAndroidSurfacePreferences();
      }
    }
  };

  const navBtns = (dom.navPillBtns && dom.navPillBtns.length)
    ? dom.navPillBtns
    : Array.from(document.querySelectorAll('#appBottomNav .nav-pill-btn'));
  navBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.navView;
      const currentView = getRealCurrentView();
      if (view === currentView) return;

      // [PERF-SYNC-PILL-AND-VIEW] Mount target view & drive pill in the same commit so Skia raster work never interrupts the pill mid-glide.
      applyBottomNavSwitch(view);
    });
  });

  const selUnifiedDayEl = document.getElementById('selUnifiedDay');
  if (selUnifiedDayEl) {
    selUnifiedDayEl.addEventListener('change', () => {
      uiStore.patch({ selectedScheduleDay: Number(selUnifiedDayEl.value) || 0 });
      closeUnifiedBlockEditor();
      renderUnifiedScheduleTab();
    });
  }

  document.querySelectorAll('#scheduleCategoryFilters .sched-filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextFilter = btn.dataset && btn.dataset.schedFilter ? btn.dataset.schedFilter : 'all';
      setScheduleCategoryFilter(nextFilter);
    });
  });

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
      applySabaqPlan(planSabaqModeChange(store.getState(), selSabaqModeEl.value));
    });
  }

  const selSabaqQuarterSlotEl = document.getElementById('selSabaqQuarterSlot');
  if (selSabaqQuarterSlotEl) {
    selSabaqQuarterSlotEl.addEventListener('change', () => {
      applySabaqPlan(planSabaqSlotChange(store.getState(), selSabaqQuarterSlotEl.value));
    });
  }

  const selPrayerSourceEl = document.getElementById('selPrayerSource');
  if (selPrayerSourceEl) {
    selPrayerSourceEl.addEventListener('change', () => {
      const prevSource = store.getState().prayerSource;
      const nextSrc = selPrayerSourceEl.value === 'gps' ? 'gps' : 'manual';
      if (nextSrc !== 'gps') cancelPendingGpsRequest();
      const nextState = store.dispatch({
        type: 'UPDATE_PRAYER',
        prayerSource: nextSrc,
        meta: { activeOnlySettings: true }
      });
      const isEn = normalizeLang(nextState && nextState.language) === 'en';
      showDrawerToast(isEn
        ? `PRAYER SOURCE: ${nextSrc.toUpperCase()}`
        : `SUMBER SHALAT: ${nextSrc.toUpperCase()}`);
      if (nextSrc === 'gps' && prevSource !== 'gps' && hasAndroidBridge()) {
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
      const isEn = normalizeLang(nextState && nextState.language) === 'en';
      showDrawerToast(isEn
        ? `FAJR DELAY: +${nextState.subuhOffsetMins} ${nextState.subuhOffsetMins === 1 ? 'MIN' : 'MINS'}`
        : `JEDA SUBUH: +${nextState.subuhOffsetMins} MENIT`);
    });
  }

  syncBottomNavVisual();
  syncCompactSelects();
})();

['quranPagePicker', 'quranSurahPicker'].forEach((pickerId) => {
  const lbl = document.querySelector(`label[for="${pickerId}"]`);
  if (lbl) lbl.addEventListener('click', () => ensureQuranPickersPopulated());
});

enhanceAllCustomSelects();

const prewarmScheduleTab = () => {
  if (document.visibilityState !== 'visible') return;
  if (unifiedEditingBlockId !== null) return;
  if (uiState.dirtySettingsPanels && uiState.dirtySettingsPanels.schedule
      && !(dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')
        && uiState.activeSettingsCategory === 'schedule')) {
    renderUnifiedScheduleTab();
  }
  // [PERF-PREWARM-SURAH] Populate 114-surah dropdowns and Hifz corpus list during idle so tab switches stay instant.
  const st = store.getState();
  populateSurahDropdown(st && st.language);
  prewarmHifzCorpusIfIdle();
};

if (typeof requestIdleCallback === 'function') {
  requestIdleCallback(prewarmScheduleTab, { timeout: 600 });
} else if (typeof setTimeout === 'function') {
  setTimeout(prewarmScheduleTab, 450);
}

initAppTactileButtons(FULL_TACTILE_SELECTOR);
}