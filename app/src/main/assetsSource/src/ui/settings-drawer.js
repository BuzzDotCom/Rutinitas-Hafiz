import { escapeHtml } from '../lib/time.js';
import { DEFAULT_MANUAL_PRAYER_TIMES } from '../state/constants.js';
import { SURAHS_114, getSurahByNumber, getJuzNumberForPage, getJuzNumberForSurahAyah, getPageEdgeAyah } from '../data/mushaf.js';
import { store, uiState, uiStore } from '../state/store.js';
import { parsePriorJuzList } from '../domain/interval-math.js';
import { getActivePrayerTimes } from '../domain/prayer-calc.js';
import { normalizeTargetRange, getPageDivisionLineRange, formatBarisSpanText, formatMemorizedUnitShort, buildLineGroupSpans, deriveActiveFrontier } from '../domain/sabaq-engine.js';
import { getSabqiUnits, getSabqiUnitPageSpan } from '../domain/sabqi-engine.js';
import {
  resolveAutoHifzPhase,
  getActiveLVPace,
  getLVManzilContext,
  getManzilPageCursor,
  getManzilJuzCursor,
  getMemorizedPageSet,
  groupPageRuns,
  getLVManzilSlice,
  getHighVolumeMemorizedJuzList,
  getHVContext,
  getHighVolumeDailyRange,
  hvPace,
  hvHasMaghribManzil,
  getHifzPrescription,
  getPrimaryHifzWindowMins,
  getDawnHifzStepDurations,
  getReadingDurationMins
} from '../domain/manzil-engine.js';
import { getDayBounds, buildDailySchedule } from '../domain/schedule-engine.js';
import { dom } from './dom-refs.js';
import { syncAndroidSurfacePreferences } from '../platform/android-bridge.js';
import { firedAlarmKeys } from '../platform/alarm-wakelock.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers } from './custom-select.js';
import { closeHelpManual } from './help-manual.js';
import { getRenderMinuteKey } from './home-renderer.js';
import { lastSyncedScheduleKey, unifiedEditorAnchorType, closeUnifiedBlockEditor, renderUnifiedScheduleTab } from './schedule-editor.js';

const SETTINGS_TAB_TITLES = {
  schedule: 'Jadwal Harian',
  hifz: 'Pengaturan Hafalan',
  prayer: 'Waktu Shalat',
  system: 'Sistem & Tampilan'
};

export let toastTimeout = null;

let settingsDrawerUiCallbacks = {
  onSyncBottomNavPill: () => {}
};

export function setSettingsDrawerUiCallbacks(cbs) {
  settingsDrawerUiCallbacks = { ...settingsDrawerUiCallbacks, ...(cbs || {}) };
}

export function populateSurahDropdown() {
  [dom.selSabaqSurah, dom.selSabaqEndSurah].forEach((select) => {
    if (!select) return;
    const existingCount = select.options
      ? select.options.length
      : (select.children ? select.children.length : 0);
    if (existingCount > 0) return;
    SURAHS_114.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = String(s.n);
      opt.textContent = `${s.n}. ${s.name} (${s.ayahs} Ayat · halaman ${s.page})`;
      select.appendChild(opt);
    });
  });
}

export function clearDrawerToast() {
  if (toastTimeout) {
    clearTimeout(toastTimeout);
    toastTimeout = null;
  }
  if (dom.drawerFeedback) dom.drawerFeedback.classList.add('hidden');
}

export function showDrawerToast(msg) {
  if (!dom.drawerFeedback) return;
  dom.drawerFeedback.textContent = msg;
  if (dom.settingsOverlay && dom.settingsOverlay.classList.contains('hidden')) return;
  dom.drawerFeedback.classList.remove('hidden');
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastTimeout = null;
    if (dom.drawerFeedback) dom.drawerFeedback.classList.add('hidden');
  }, 2400);
}

export let pendingJuzSwitch = null;

export function setSettingsCategory(cat, resetScroll = true, opts = {}) {
  const valid = ['schedule', 'hifz', 'prayer', 'system'];
  const prevCategory = uiState.activeSettingsCategory;
  const nextCategory = valid.includes(cat) ? cat : 'schedule';
  const categoryChanged = prevCategory !== nextCategory;
  if (categoryChanged && dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) {
    commitPendingSettingsInputs();
  }
  uiStore.patch({ activeSettingsCategory: nextCategory });
  if (resetScroll && dom.drawerScrollBody && dom.drawerScrollBody.scrollTop !== 0) dom.drawerScrollBody.scrollTop = 0;
  if (dom.settingsModalTitle) {
    dom.settingsModalTitle.textContent = SETTINGS_TAB_TITLES[uiState.activeSettingsCategory] || SETTINGS_TAB_TITLES.schedule;
  }
  document.querySelectorAll('.protocol-cat-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.catPanel !== uiState.activeSettingsCategory);
  });
  if (resetScroll || categoryChanged) {
    if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
    if (typeof closePriorJuzPopover === 'function') closePriorJuzPopover();
  }
  if (!(opts && opts.skipNavSync)) settingsDrawerUiCallbacks.onSyncBottomNavPill();
  if (!(opts && opts.skipLazySync) && dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) {
    const wasSystemDirty = Boolean(uiState.dirtySettingsPanels && uiState.dirtySettingsPanels.system);
    syncSettingsDrawerUI({ activeOnly: true, skipCategorySync: true, resetScroll });
    if (nextCategory === 'system' && !wasSystemDirty) {
      syncAndroidSurfacePreferences();
    }
  }
}

function parseManzilSpanBoundarySub(subText) {
  const raw = String(subText || '').trim();
  const match = raw.match(/^Juz\s+(\d+)\s*·\s*(.+)$/i);
  if (match) return { juz: Number(match[1]), label: match[2].trim() };
  return { juz: null, label: raw };
}

function collectDistinctJuzFromSpans(spans) {
  const juzSet = new Set();
  (spans || []).forEach((sp) => {
    const sInfo = parseManzilSpanBoundarySub(sp && sp.startSub);
    const fInfo = parseManzilSpanBoundarySub(sp && sp.finishSub);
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

function formatManzilCardJuzHeader(juzNums) {
  const list = Array.from(new Set((juzNums || []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30))).sort((a, b) => a - b);
  if (!list.length) return 'JUZ —';
  if (list.length === 1) return `JUZ ${list[0]}`;
  if (list.length === 2) return `JUZ ${list[0]} & ${list[1]}`;
  return `JUZ ${list.slice(0, -1).join(', ')} & ${list[list.length - 1]}`;
}

function formatManzilCardPagesHeader(fullPages, partialSpans) {
  const full = Array.from(new Set((fullPages || []).map(Number).filter((pg) => Number.isFinite(pg) && pg >= 1))).sort((a, b) => a - b);
  const partialPages = Array.from(new Set((partialSpans || []).map((ps) => Number(ps && ps.page)).filter((pg) => Number.isFinite(pg) && pg >= 1))).sort((a, b) => a - b);
  if (full.length && partialPages.length) {
    return `HALAMAN ${groupPageRuns(full)} + PARSIAL ${groupPageRuns(partialPages)} (${full.length} HAL. + ${partialPages.length} PARSIAL)`;
  }
  if (full.length) {
    return `HALAMAN ${groupPageRuns(full)} (${full.length} HALAMAN)`;
  }
  if (partialPages.length) {
    return `HALAMAN PARSIAL ${groupPageRuns(partialPages)} (${partialPages.length} PARSIAL)`;
  }
  return '—';
}

function formatManzilSpanPagesText(sp) {
  if (!sp) return '';
  return sp.startText === sp.finishText ? sp.startText : `${sp.startText} → ${sp.finishText}`;
}

function formatManzilSpanAyahText(sp, showJuzPrefix) {
  const s = parseManzilSpanBoundarySub(sp && sp.startSub);
  const f = parseManzilSpanBoundarySub(sp && sp.finishSub);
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

function buildManzilCardSpansHtml(spans, showJuzPrefix, overrideAyahText = null) {
  const itemsHtml = (spans || []).map((sp, idx) => {
    const pagesLine = formatManzilSpanPagesText(sp);
    const ayahLine = (overrideAyahText && idx === 0 && spans.length === 1)
      ? overrideAyahText
      : formatManzilSpanAyahText(sp, showJuzPrefix);
    return `<div class="hv-span-row"><div class="hv-span-pages">${escapeHtml(pagesLine)}</div><div class="hv-span-ayah">${escapeHtml(ayahLine)}</div></div>`;
  }).join('');
  return `<div class="hv-span-list">${itemsHtml}</div>`;
}

export function renderHifzCorpusList(schedule) {
  if (!dom.hifzCorpusListBox || !dom.btnShowSabqiList || !dom.btnShowManzilList) return;
  const state = store.getState();
  dom.btnShowSabqiList.classList.toggle('selected', uiState.activeHifzListTab === 'sabqi');
  dom.btnShowManzilList.classList.toggle('selected', uiState.activeHifzListTab === 'manzil');
  dom.hifzCorpusListBox.innerHTML = '';

  const p = resolveAutoHifzPhase(state);
  const hintEl = dom.hifzCorpusHint;

  if (uiState.activeHifzListTab === 'sabqi') {
    if (hintEl) hintEl.textContent = 'Sabqi hari ini: nomor 1-7.';
    const list = getSabqiUnits(state);
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'field-hint';
      empty.style.marginTop = '0';
      empty.textContent = 'Belum ada Sabqi 7 hari. Selesaikan Sabaq hari ini untuk mulai mengisi daftar 1–7.';
      dom.hifzCorpusListBox.appendChild(empty);
      return;
    }

    //! [PERF-CORPUS-FRAGMENT] Batch .hv-row insertions into a single DocumentFragment append.
    const sabqiFrag = document.createDocumentFragment();
    list.forEach((item, idx) => {
      const pg = getSabqiUnitPageSpan(item).startPage;
      const juzNo = getJuzNumberForPage(pg);
      const ageDays = Math.max(0, Math.min(6, Math.round(Number(item.sabqiPasses) || 0)));
      const div = document.createElement('div');
      div.className = 'hv-row' + (idx === list.length - 1 ? ' is-current-hv' : '');
      div.innerHTML = `<div class="hv-row-top"><span>SABQI #${idx + 1} · HARI ${ageDays + 1}/7${idx === list.length - 1 ? ' · TERBARU' : ''}</span><span>JUZ ${juzNo} · HALAMAN ${pg}</span></div><div class="hv-span-list"><div class="hv-span-row"><div class="hv-span-ayah">${escapeHtml(formatMemorizedUnitShort(item))}</div></div></div>`;
      sabqiFrag.appendChild(div);
    });
    dom.hifzCorpusListBox.appendChild(sabqiFrag);
    return;
  }

  // [FIX-MANZIL-CARD-SPANS] Bangun kartu Manzil memakai buildLineGroupSpans(...) agar halaman penuh + parsial
  // yang bersambung otomatis tergabung dan tiap segmen terpisah dirender pada sub-barisnya sendiri tanpa panah "→" lintas celah.
  if (p === 'low') {
    const lvCtx = getLVManzilContext(state);
    const pace = getActiveLVPace(state);
    if (lvCtx.pool.length === 0) {
      if (hintEl) hintEl.textContent = 'Daftar Manzil (< 7 Juz): belum ada halaman. Halaman masuk Manzil setelah lulus Sabqi 7 hari atau setelah mengisi Juz Hafalan Lama.';
      const emptyPartials = (lvCtx.partials && lvCtx.partials.length) ? lvCtx.partials : (lvCtx.partial ? [lvCtx.partial] : []);
      if (emptyPartials.length) {
        const spans = buildLineGroupSpans([], emptyPartials);
        const juzList = collectDistinctJuzFromSpans(spans);
        const juzHeader = formatManzilCardJuzHeader(juzList);
        const pagesHeader = formatManzilCardPagesHeader([], emptyPartials);
        const div = document.createElement('div');
        div.className = 'hv-row is-current-hv';
        div.innerHTML = `<div class="hv-row-top"><span>HARI 1/1 · ${escapeHtml(juzHeader)} · PARSIAL</span><span>${escapeHtml(pagesHeader)}</span></div>${buildManzilCardSpansHtml(spans, juzList.length > 1)}`;
        dom.hifzCorpusListBox.appendChild(div);
      } else {
        const empty = document.createElement('div');
        empty.className = 'field-hint';
        empty.style.marginTop = '0';
        empty.textContent = 'Belum ada halaman di daftar Manzil (< 7 Juz). Isi Juz Hafalan Lama di atas atau selesaikan 7 hari Sabqi.';
        dom.hifzCorpusListBox.appendChild(empty);
      }
      return;
    }
    if (hintEl) hintEl.textContent = `Daftar Manzil < 7 Juz (${pace} halaman/hari): memutar ${lvCtx.pool.length} halaman lulus Sabqi 7 hari & Juz Hafalan Lama.`;
    const totalDays = Math.max(1, Math.ceil(lvCtx.pool.length / pace));
    const todayPages = new Set((schedule.hifz.manzilSlice && schedule.hifz.manzilSlice.pages) || []);
    const unlistedPs = (lvCtx.partials || (lvCtx.partial ? [lvCtx.partial] : [])).filter((ps) => ps && !lvCtx.pool.includes(ps.page));
    const attachOf = (psPage) => {
      let anchor = null;
      for (let i = 0; i < lvCtx.pool.length; i += 1) {
        if (lvCtx.pool[i] <= psPage) anchor = lvCtx.pool[i];
        else break;
      }
      return anchor !== null ? anchor : lvCtx.pool[0];
    };
    const lvFrag = document.createDocumentFragment();
    for (let dIdx = 0; dIdx < totalDays; dIdx += 1) {
      const chunk = lvCtx.pool.slice(dIdx * pace, (dIdx + 1) * pace);
      if (!chunk.length) continue;
      const isToday = chunk.some((pg) => todayPages.has(pg)) && (dIdx + 1 === schedule.hifz.displayDay);
      const chunkPartials = unlistedPs.filter((ps) => chunk.includes(attachOf(ps.page)));
      const spans = buildLineGroupSpans(chunk, chunkPartials);
      const juzList = collectDistinctJuzFromSpans(spans);
      const juzSpan = formatManzilCardJuzHeader(juzList);
      const pagesHeader = formatManzilCardPagesHeader(chunk, chunkPartials);
      const div = document.createElement('div');
      div.className = `hv-row${isToday ? ' is-current-hv' : ''}`;
      div.innerHTML = `<div class="hv-row-top"><span>HARI ${dIdx + 1}/${totalDays} · ${escapeHtml(juzSpan)}${isToday ? ' · HARI INI' : ''}</span><span>${escapeHtml(pagesHeader)}</span></div>${buildManzilCardSpansHtml(spans, juzList.length > 1)}`;
      lvFrag.appendChild(div);
    }
    dom.hifzCorpusListBox.appendChild(lvFrag);
    return;
  }

  if (hintEl) hintEl.textContent = 'Daftar Manzil (> 7 Juz): mengulang juz yang sudah hafal.';
  const hvc = getHVContext(state);
  const roster = getHighVolumeMemorizedJuzList(hvc.fullPages, hvc.partial, hvc.priorList, hvc.targetRange);
  if (roster.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'field-hint';
    empty.style.marginTop = '0';
    empty.textContent = 'Belum ada Juz yang lulus ke Manzil. Selesaikan Sabaq & Sabqi 7 hari atau isi Juz Hafalan Lama.';
    dom.hifzCorpusListBox.appendChild(empty);
    return;
  }
  const pace = hvPace(state);
  const curIdx = Math.max(0, roster.findIndex((j) => j.juz === (schedule.hifz.hvRange && schedule.hifz.hvRange.firstJuz)));
  const activeSet = new Set();
  if (schedule.hifz.hvRange && schedule.hifz.hvRange.firstJuz) {
    activeSet.add(roster[curIdx].juz);
    if (pace === 2 && roster.length >= 2) activeSet.add(roster[(curIdx + 1) % roster.length].juz);
  }
  const hvFrag = document.createDocumentFragment();
  roster.forEach((item) => {
    const isToday = activeSet.has(item.juz);
    const ps = (Array.isArray(item.partialSpans) && item.partialSpans.length) ? item.partialSpans : (item.partialSpan ? [item.partialSpan] : []);
    const fullPages = Array.isArray(item.fullPagesList) ? item.fullPagesList : [];
    const spans = buildLineGroupSpans(fullPages, ps);
    const pagesHeader = formatManzilCardPagesHeader(fullPages, ps);
    const overrideAyahText = (!item.isPartial && spans.length === 1) ? `${item.start} → ${item.end}` : null;
    const div = document.createElement('div');
    div.className = `hv-row${isToday ? ' is-current-hv' : ''}`;
    div.innerHTML = `<div class="hv-row-top"><span>JUZ ${item.juz}${item.isPartial ? ' · PARSIAL' : ''}${isToday ? ' · HARI INI' : ''}</span><span>${escapeHtml(pagesHeader)}</span></div>${buildManzilCardSpansHtml(spans, false, overrideAyahText)}`;
    hvFrag.appendChild(div);
  });
  dom.hifzCorpusListBox.appendChild(hvFrag);
}

export function syncSettingsDrawerUI(opts = {}) {
  //! [PERF-SKIP-HIDDEN-SETTINGS] Only mark panels dirty when #settingsOverlay is closed unless opts.force === true.
  if (dom.settingsOverlay && dom.settingsOverlay.classList.contains('hidden') && !(opts && opts.force === true)) {
    uiStore.markSettingsPanelsDirty();
    return;
  }
  const state = store.getState();
  const activeOnly = Boolean(opts && opts.activeOnly);
  const now = new Date();
  if (!activeOnly) uiStore.markSettingsPanelsDirty();

  const targetCat = uiState.activeSettingsCategory;
  const scheduleKeyNow = `${getRenderMinuteKey(now)}|${uiState.selectedScheduleDay}`;
  const needSchedule = (!activeOnly || targetCat === 'schedule') && (uiState.dirtySettingsPanels.schedule || lastSyncedScheduleKey !== scheduleKeyNow);
  const needHifz = !activeOnly || (targetCat === 'hifz' && uiState.dirtySettingsPanels.hifz);
  const needPrayer = !activeOnly || (targetCat === 'prayer' && uiState.dirtySettingsPanels.prayer);
  const needSystem = !activeOnly || (targetCat === 'system' && uiState.dirtySettingsPanels.system);

  if (!(opts && opts.skipCategorySync)) {
    setSettingsCategory(uiState.activeSettingsCategory, false, { skipNavSync: true, skipLazySync: true });
  }
  if (!needSchedule && !needHifz && !needPrayer && !needSystem) return;

  const scrollEl = dom.drawerScrollBody;
  const prevScrollTop = (scrollEl && !(opts && opts.resetScroll)) ? scrollEl.scrollTop : 0;
  let schedule = null;
  if (needSchedule && uiState.selectedScheduleDay === now.getDay()) {
    schedule = buildDailySchedule(state, now);
  } else if (needHifz || needPrayer) {
    const prayerTimes = getActivePrayerTimes(state, now);
    schedule = {
      prayerTimes,
      hifz: getHifzPrescription(state, now, 0, false)
    };
  }

  const isHifzActive = Boolean(state && state.hifzEnabled);

  if (needHifz) {
    const p = schedule.hifz.phase;
    const catShort = p === 'high' ? '> 7 JUZ' : '< 7 JUZ';
    const s = deriveActiveFrontier(state);
    const tr = s.targetRange;

    const hifzModeBtn = document.getElementById('hifzModeToggleBtn');
    const hifzCorpusSec = document.getElementById('hifzCorpusSection');
    const sabaqAccTitle = document.getElementById('sabaqAccordionTitle');
    const lblSabaqTargetJuz = document.getElementById('lblSabaqTargetJuz');
    const manzilAccSec = document.getElementById('manzilAccordionSection');

    if (hifzModeBtn) {
      hifzModeBtn.classList.toggle('selected', isHifzActive);
      hifzModeBtn.setAttribute('aria-pressed', isHifzActive ? 'true' : 'false');
      hifzModeBtn.textContent = isHifzActive ? 'MODE HAFALAN' : 'MODE BACAAN';
    }
    if (sabaqAccTitle) sabaqAccTitle.textContent = isHifzActive ? 'Hafalan Baru (Sabaq)' : 'Target Bacaan';
    if (lblSabaqTargetJuz) lblSabaqTargetJuz.textContent = isHifzActive ? 'Cakupan hafalan' : 'Cakupan bacaan';

    if (dom.selSabaqTargetJuz) dom.selSabaqTargetJuz.value = String(tr.targetJuz);
    if (dom.inpSabaqRangeStart && document.activeElement !== dom.inpSabaqRangeStart) dom.inpSabaqRangeStart.value = String(tr.startPage);
    if (dom.inpSabaqRangeEnd && document.activeElement !== dom.inpSabaqRangeEnd) dom.inpSabaqRangeEnd.value = String(tr.endPage);
    const lvCtx = getLVManzilContext(state);
    const memorizedPageCount = getMemorizedPageSet(tr, lvCtx.gradFullPages, lvCtx.priorList).size;
    const progPages = Math.min(141, memorizedPageCount);

    if (dom.autoPhaseBadge) dom.autoPhaseBadge.textContent = p === 'high' ? 'OTOMATIS · HAFALAN > 7 JUZ' : 'OTOMATIS · HAFALAN < 7 JUZ';
    if (dom.autoPhaseProgressText) dom.autoPhaseProgressText.textContent = p === 'high' ? `${memorizedPageCount} HALAMAN HAFALAN` : `${progPages} / 141 HALAMAN LULUS`;
    if (typeof syncPriorJuzCheckboxesUI === 'function') syncPriorJuzCheckboxesUI();

    if (dom.sabaqDropdownSummary) {
      const modeLabels = {
        quarter_page: '1/4 Hal.',
        half_page: '1/2 Hal.',
        one_page: '1 Hal.',
        multi_page: `${s.pagesPerDay} Hal.`,
        ayah: `${s.ayahsPerDay} Ayat`
      };
      const posLabel = s.sabaqCompleted
        ? 'Khatam'
        : (s.targetCompleted ? 'Target selesai' : (s.mode === 'ayah' ? `${getSurahByNumber(s.surahNum).name} ${s.surahNum}:${s.startAyah}` : `Hal. ${s.currentPage}`));
      const scopeLabel = tr.targetJuz > 0 ? `Juz ${tr.targetJuz} · ` : '';
      const frozenTag = (isHifzActive && state.sabaqFrozen) ? ' · Ditahan' : '';
      dom.sabaqDropdownSummary.textContent = `${scopeLabel}${modeLabels[s.mode] || 'Sabaq'} · ${posLabel}${frozenTag}`;
    }
    if (dom.manzilDropdownSummary) {
      const paceLabel = p === 'high' ? `${hvPace(state)} Juz/Hari` : `${getActiveLVPace(state)} Hal/Hari`;
      dom.manzilDropdownSummary.textContent = isHifzActive
        ? `${catShort} · Hari ${schedule.hifz.displayDay}/${schedule.hifz.maxDays} · ${paceLabel}`
        : 'Nonaktif · Mode Bacaan';
    }

    dom.phaseDescHint.textContent = p === 'high'
      ? 'Hafalan > 7 Juz: muraja\'ah hafalan lama (Manzil) 1 atau 2 Juz/hari + hafalan 1–7 hari terakhir (Sabqi) + hafalan baru (Sabaq).'
      : `Hafalan < 7 Juz: muraja'ah hafalan lama (Manzil) ${getActiveLVPace(state)} halaman/hari + hafalan 1–7 hari terakhir (Sabqi) + hafalan baru (Sabaq).`;

    if (hifzCorpusSec) {
      hifzCorpusSec.classList.toggle('is-section-disabled', !isHifzActive);
      hifzCorpusSec.classList.toggle('hidden', !isHifzActive);
    }
    dom.btnShowSabqiList.disabled = !isHifzActive;
    dom.btnShowManzilList.disabled = !isHifzActive;
    if (isHifzActive) {
      renderHifzCorpusList(schedule);
    } else {
      dom.hifzCorpusListBox.innerHTML = '<div class="field-hint" style="margin-top:0;">Daftar Sabqi &amp; Manzil nonaktif pada Mode Bacaan.</div>';
      if (dom.hifzCorpusHint) dom.hifzCorpusHint.textContent = 'Aktifkan Mode Hafalan di atas untuk membuka daftar Sabqi & Manzil.';
    }

    if (p === 'high') {
      const hvc = getHVContext(state);
      const r = getHighVolumeDailyRange(state.phaseDay, state.HighVolumeJuzPerDay, hvc.fullPages, getManzilJuzCursor(state), hvc.partial, 0, hvc.priorList, hvc.targetRange);
      if (document.activeElement !== dom.settingsPhaseDayInput) dom.settingsPhaseDayInput.value = String(r.cycleDay);
      dom.settingsPhaseDayMax.textContent = `/ ${r.cycleTotal} (putaran)`;
    } else {
      if (document.activeElement !== dom.settingsPhaseDayInput) dom.settingsPhaseDayInput.value = String(schedule.hifz.displayDay);
      dom.settingsPhaseDayMax.textContent = `/ ${schedule.hifz.maxDays}`;
    }

    populateSurahDropdown();

    if (s.mode === 'ayah') {
      dom.sabaqPageControls.classList.add('hidden');
      dom.sabaqPageRangeFields.classList.add('hidden');
      dom.sabaqAyahControls.classList.remove('hidden');
      dom.selSabaqSurah.value = String(s.surahNum);
      if (document.activeElement !== dom.inpSabaqStartAyah) dom.inpSabaqStartAyah.value = String(s.startAyah);
      dom.inpSabaqStartAyah.max = String(getSurahByNumber(s.surahNum).ayahs);
      if (dom.selSabaqEndSurah) dom.selSabaqEndSurah.value = String(tr.endSurah);
      if (dom.inpSabaqEndAyah && document.activeElement !== dom.inpSabaqEndAyah) dom.inpSabaqEndAyah.value = String(tr.endAyah);
      if (dom.inpSabaqEndAyah) dom.inpSabaqEndAyah.max = String(getSurahByNumber(tr.endSurah).ayahs);
      if (document.activeElement !== dom.inpSabaqAyahsPerDay) dom.inpSabaqAyahsPerDay.value = String(s.ayahsPerDay);
      if (document.activeElement !== dom.inpSabaqApproxPage) dom.inpSabaqApproxPage.value = String(s.currentPage);
    } else {
      dom.sabaqPageControls.classList.remove('hidden');
      dom.sabaqPageRangeFields.classList.remove('hidden');
      dom.sabaqAyahControls.classList.add('hidden');
      if (document.activeElement !== dom.inpSabaqPage) dom.inpSabaqPage.value = String(s.currentPage);
      dom.sabaqHalfSlotRow.classList.toggle('hidden', s.mode !== 'half_page');
      dom.sabaqQuarterSlotRow.classList.toggle('hidden', s.mode !== 'quarter_page');
      const qSelEl = document.getElementById('selSabaqQuarterSlot');
      if (qSelEl && qSelEl.options) {
        Array.from(qSelEl.options).forEach((opt, idx) => {
          const div = getPageDivisionLineRange(s.currentPage, 'quarter_page', idx);
          opt.textContent = formatBarisSpanText(div.startLine, div.endLine);
        });
      }
      dom.sabaqMultiPageRow.classList.toggle('hidden', s.mode !== 'multi_page');
      if (s.mode === 'multi_page' && document.activeElement !== dom.inpSabaqPagesPerDay) dom.inpSabaqPagesPerDay.value = String(s.pagesPerDay);
      document.querySelectorAll('#sabaqHalfSlotRow .sslot-opt').forEach((btn) => btn.classList.toggle('selected', Number(btn.getAttribute('data-sslot')) === s.subSlot));
    }

    const sundayRowEl = dom.toggleSundaySabaqBtn && dom.toggleSundaySabaqBtn.parentElement;
    if (sundayRowEl) sundayRowEl.classList.toggle('hidden', !isHifzActive);
    dom.toggleSundaySabaqBtn.disabled = !isHifzActive;
    dom.toggleSundaySabaqBtn.classList.toggle('selected', isHifzActive && s.sundayNewSabaq);
    dom.toggleSundaySabaqBtn.textContent = !isHifzActive
      ? 'MINGGU: BACAAN HARIAN AKTIF'
      : (s.sundayNewSabaq ? 'MINGGU: SABAQ BARU AKTIF' : 'MINGGU: EVALUASI SAJA');

    const isSabaqFrozen = Boolean(state.sabaqFrozen);
    const hasSetManzil = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[0] && schedule.hifz.steps[0].hasManzilTarget);
    const hasSetSabqi = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[1] && schedule.hifz.steps[1].hasSabqiTarget);
    const effSetManzilFail = Boolean(state.manzilFailedToday) && hasSetManzil;
    const effSetSabqiFail = Boolean(state.sabqiFailedToday) && hasSetSabqi;
    const lockedByDawnFail = isHifzActive && (effSetManzilFail || effSetSabqiFail);
    if (dom.sabaqFreezeSection) {
      dom.sabaqFreezeSection.classList.toggle('is-section-disabled', !isHifzActive);
      dom.sabaqFreezeSection.classList.toggle('hidden', !isHifzActive);
    }
    if (dom.sabaqFreezeToggleBtn) {
      dom.sabaqFreezeToggleBtn.disabled = !isHifzActive || lockedByDawnFail;
      dom.sabaqFreezeToggleBtn.classList.toggle('selected', isHifzActive && !isSabaqFrozen);
      dom.sabaqFreezeToggleBtn.textContent = !isHifzActive
        ? 'STOP HAFALAN (NONAKTIF)'
        : (isSabaqFrozen ? 'TAHAN HAFALAN BARU' : 'TAMBAH HAFALAN BARU');
      dom.sabaqFreezeToggleBtn.setAttribute('aria-pressed', (isHifzActive && !isSabaqFrozen) ? 'true' : 'false');
    }
    const failSubject = (effSetManzilFail && effSetSabqiFail)
      ? 'Manzil dan Sabqi'
      : (effSetManzilFail ? 'Manzil' : 'Sabqi');
    dom.sabaqProgressHint.textContent = !isHifzActive
      ? 'Tidak tersedia pada Mode Bacaan.'
      : (lockedByDawnFail
          ? `DIHENTIKAN HARI INI: ${failSubject} belum lancar (diulang besok). Gunakan Batalkan Aksi Terakhir di Beranda jika salah ketuk.`
          : '');

    if (!isHifzActive && manzilAccordionOpen) setHifzAccordion('manzil', false);
    if (manzilAccSec) {
      manzilAccSec.classList.toggle('is-section-disabled', !isHifzActive);
      manzilAccSec.classList.toggle('hidden', !isHifzActive);
    }
    if (dom.manzilDropdownToggleBtn) dom.manzilDropdownToggleBtn.disabled = !isHifzActive;
    if (dom.priorJuzDropdownBtn) dom.priorJuzDropdownBtn.disabled = !isHifzActive;
    if (dom.decDayBtn) dom.decDayBtn.disabled = !isHifzActive;
    if (dom.incDayBtn) dom.incDayBtn.disabled = !isHifzActive;
    if (dom.settingsPhaseDayInput) dom.settingsPhaseDayInput.disabled = !isHifzActive;
    if (dom.lvMaghribToggle) dom.lvMaghribToggle.disabled = !isHifzActive;
    if (dom.hvMaghribToggle) dom.hvMaghribToggle.disabled = !isHifzActive;

    dom.LowVolumeControlsSection.classList.toggle('hidden', p !== 'low');
    if (p === 'low') {
      const lvMagOn = Boolean(state.lvMaghribEnabled);
      const lvPace = getActiveLVPace(state);
      dom.lvMaghribToggle.classList.toggle('selected', lvMagOn);
      dom.lvMaghribToggle.textContent = 'MANZIL MAGHRIB';
      dom.lvSlotHint.textContent = lvMagOn
        ? `Membagi ${lvPace} halaman pada Subuh & Maghrib.`
        : 'Subuh: Manzil 10 halaman.';
      document.querySelectorAll('.lvpace-opt').forEach((btn) => {
        const val = Number(btn.getAttribute('data-lvpace'));
        btn.classList.toggle('selected', val === lvPace);
        btn.disabled = !isHifzActive || (val === 20 && !lvMagOn);
      });
    }

    dom.HighVolumeControlsSection.classList.toggle('hidden', p !== 'high');
    if (p === 'high') {
      const pace = hvPace(state);
      const maghribOn = hvHasMaghribManzil(state);
      dom.hvMaghribToggle.classList.toggle('selected', maghribOn);
      dom.hvMaghribToggle.textContent = 'MANZIL MAGHRIB';
      dom.hvSlotHint.textContent = pace === 2
        ? '2 Juz dibagi pada Subuh dan Maghrib.'
        : (maghribOn
          ? 'Membagi 1 Juz pada Subuh & Maghrib.'
          : 'Subuh: 1 Juz.');
      document.querySelectorAll('.hvpace-opt').forEach((btn) => {
        btn.classList.toggle('selected', Number(btn.getAttribute('data-hvpace')) === pace);
        btn.disabled = !isHifzActive;
      });
    }

    [dom.settingsPhaseDayInput, dom.inpSabaqRangeStart, dom.inpSabaqRangeEnd, dom.inpSabaqPage, dom.inpSabaqPagesPerDay, dom.inpSabaqStartAyah, dom.inpSabaqEndAyah, dom.inpSabaqAyahsPerDay, dom.inpSabaqApproxPage]
      .forEach((el) => { if (el && el.dataset && document.activeElement !== el) el.dataset.lastSyncedVal = String(el.value); });
    uiState.dirtySettingsPanels.hifz = false;
  }

  if (needPrayer) {
    const pSrc = state.prayerSource === 'gps' ? 'gps' : 'manual';
    const activePT = schedule.prayerTimes;
    if (dom.prayerReadOnlyPills) dom.prayerReadOnlyPills.classList.toggle('hidden', pSrc === 'manual');
    dom.dispSubuh.textContent = activePT.subuh;
    dom.dispDzuhur.textContent = activePT.dzuhur;
    dom.dispAshar.textContent = activePT.ashar;
    dom.dispMaghrib.textContent = activePT.maghrib;
    dom.dispIsya.textContent = activePT.isya;

    dom.manualPrayerPanel.classList.toggle('hidden', pSrc !== 'manual');
    dom.gpsPrayerPanel.classList.toggle('hidden', pSrc !== 'gps');
    dom.subuhOffsetSection.classList.remove('hidden');

    if (pSrc === 'manual') {
      const m = state.manualPrayerTimes || {};
      dom.inpSubuh.value = m.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh;
      dom.inpDzuhur.value = m.dzuhur || DEFAULT_MANUAL_PRAYER_TIMES.dzuhur;
      dom.inpAshar.value = m.ashar || DEFAULT_MANUAL_PRAYER_TIMES.ashar;
      dom.inpMaghrib.value = m.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib;
      dom.inpIsya.value = m.isya || DEFAULT_MANUAL_PRAYER_TIMES.isya;
    } else {
      const loc = state.gpsLocation || { lat: -6.9175, lon: 107.6191, label: 'Default Bandung', tzOffsetHours: 7, hasFix: false };
      if (dom.inpGpsLat && document.activeElement !== dom.inpGpsLat) dom.inpGpsLat.value = Number(loc.lat).toFixed(4);
      if (dom.inpGpsLon && document.activeElement !== dom.inpGpsLon) dom.inpGpsLon.value = Number(loc.lon).toFixed(4);
      dom.gpsMethodSelect.value = state.gpsMethod || 'kemenag';
      const tzVal = loc.hasFix ? (-now.getTimezoneOffset() / 60) : (loc.tzOffsetHours ?? 7);
      dom.gpsCoordsText.textContent = `Status: ${loc.label || 'Tersimpan'} · UTC${tzVal >= 0 ? '+' : ''}${tzVal} · Offline`;
    }

    const dawnModeLabel = isHifzActive ? 'Hafalan Subuh' : 'Bacaan Subuh';
    const hasMaghribManzilHint = isHifzActive && Boolean(schedule.hifz.maghribPart);
    const rawOff = Number(state.subuhOffsetMins);
    const curOff = Number.isFinite(rawOff) ? rawOff : 15;
    dom.prayerTimingHint.textContent = hasMaghribManzilHint
      ? `${dawnModeLabel} mulai pukul ${schedule.hifz.windowStart} (Subuh +${curOff} menit). Dzuhur & Manzil Maghrib mengikuti otomatis.`
      : `${dawnModeLabel} mulai pukul ${schedule.hifz.windowStart} (Subuh +${curOff} menit). Aktivitas yang mengikuti waktu shalat menyesuaikan otomatis.`;

    uiState.dirtySettingsPanels.prayer = false;
  }

  if (needSchedule) {
    renderUnifiedScheduleTab(uiState.selectedScheduleDay === now.getDay() ? schedule : null, { skipSelectSync: true });
  }

  if (needSystem) {
    if (dom.themePreferenceSelect) dom.themePreferenceSelect.value = state.themePreference || 'system';
    syncAndroidSurfacePreferences();

    const alarmOn = state.timerAlarmEnabled !== false;
    dom.toggleTimerAlarmBtn.classList.toggle('selected', alarmOn);
    dom.toggleTimerAlarmBtn.setAttribute('aria-pressed', alarmOn ? 'true' : 'false');
    dom.toggleTimerAlarmBtn.textContent = alarmOn ? 'ALARM: AKTIF' : 'ALARM: NONAKTIF';

    const bounds = getDayBounds(state);
    const hifzPreviewState = { ...state, hifzEnabled: true };
    const phaseNow = resolveAutoHifzPhase(hifzPreviewState);
    const hvcNow = phaseNow === 'high' ? getHVContext(hifzPreviewState) : null;
    const hasMagNow = Boolean(
      phaseNow === 'high' && hvHasMaghribManzil(hifzPreviewState) && hvcNow
      && getHighVolumeMemorizedJuzList(hvcNow.fullPages, hvcNow.partial, hvcNow.priorList, hvcNow.targetRange).length > 0
    );
    const stepDursNow = getDawnHifzStepDurations(hifzPreviewState, phaseNow, hasMagNow, false);
    const autoSubstepsOn = state.autoSubstepDurations !== false;
    const hifzWinAutoOn = state.hifzWindowAuto !== false;
    const effHifzWinMins = getPrimaryHifzWindowMins(hifzPreviewState);
    const effReadMins = getReadingDurationMins(state);

    if (dom.advancedSettingsSummary) {
      dom.advancedSettingsSummary.textContent = isHifzActive
        ? `${bounds.evalStartTime}–${bounds.sleepStartTime} · ${effHifzWinMins}m Subuh`
        : `Tidur ${bounds.sleepStartTime} · Bacaan ${effReadMins}m`;
    }
    if (dom.inpAdvEvalStart && document.activeElement !== dom.inpAdvEvalStart) {
      dom.inpAdvEvalStart.value = bounds.evalStartTime;
    }
    if (dom.inpAdvSleepStart && document.activeElement !== dom.inpAdvSleepStart) {
      dom.inpAdvSleepStart.value = bounds.sleepStartTime;
    }
    if (dom.toggleAdvAutoSubstepsBtn) {
      dom.toggleAdvAutoSubstepsBtn.classList.toggle('selected', autoSubstepsOn);
      dom.toggleAdvAutoSubstepsBtn.setAttribute('aria-pressed', autoSubstepsOn ? 'true' : 'false');
      dom.toggleAdvAutoSubstepsBtn.textContent = autoSubstepsOn
        ? 'DURASI LANGKAH FAJAR: OTOMATIS'
        : 'DURASI LANGKAH FAJAR: MANUAL';
    }
    if (dom.inpAdvManzilMins) {
      dom.inpAdvManzilMins.disabled = autoSubstepsOn;
      if (document.activeElement !== dom.inpAdvManzilMins) {
        dom.inpAdvManzilMins.value = String(autoSubstepsOn ? stepDursNow.manzilMins : state.manzilMins);
      }
    }
    if (dom.inpAdvSabqiMins) {
      dom.inpAdvSabqiMins.disabled = autoSubstepsOn;
      if (document.activeElement !== dom.inpAdvSabqiMins) {
        dom.inpAdvSabqiMins.value = String(autoSubstepsOn ? stepDursNow.sabqiMins : state.sabqiMins);
      }
    }
    if (dom.inpAdvSabaqMins) {
      dom.inpAdvSabaqMins.disabled = autoSubstepsOn;
      if (document.activeElement !== dom.inpAdvSabaqMins) {
        dom.inpAdvSabaqMins.value = String(autoSubstepsOn ? stepDursNow.sabaqMins : state.sabaqMins);
      }
    }
    if (dom.toggleAdvHifzWindowAutoBtn) {
      dom.toggleAdvHifzWindowAutoBtn.classList.toggle('selected', hifzWinAutoOn);
      dom.toggleAdvHifzWindowAutoBtn.setAttribute('aria-pressed', hifzWinAutoOn ? 'true' : 'false');
      dom.toggleAdvHifzWindowAutoBtn.textContent = hifzWinAutoOn
        ? 'RENTANG TOTAL HAFALAN: OTOMATIS'
        : 'RENTANG TOTAL HAFALAN: MANUAL';
    }
    if (dom.inpAdvHifzWindowMins) {
      dom.inpAdvHifzWindowMins.disabled = hifzWinAutoOn;
      if (document.activeElement !== dom.inpAdvHifzWindowMins) {
        dom.inpAdvHifzWindowMins.value = String(hifzWinAutoOn ? effHifzWinMins : state.hifzWindowMins);
      }
    }
    if (dom.inpAdvReadingDurMins && document.activeElement !== dom.inpAdvReadingDurMins) {
      dom.inpAdvReadingDurMins.value = String(effReadMins);
    }
    [
      dom.inpAdvEvalStart,
      dom.inpAdvSleepStart,
      dom.inpAdvManzilMins,
      dom.inpAdvSabqiMins,
      dom.inpAdvSabaqMins,
      dom.inpAdvHifzWindowMins,
      dom.inpAdvReadingDurMins
    ].forEach((el) => {
      if (el && el.dataset && document.activeElement !== el) el.dataset.lastSyncedVal = String(el.value);
    });

    if (dom.storageEngineStatus) {
      const isContentUri = typeof window !== 'undefined' && window.location && window.location.protocol === 'content:';
      if (isContentUri || uiState.storageWarning) {
        dom.storageEngineStatus.textContent = 'Status Penyimpanan: TERBATAS (Viewer Sementara / Penuh) · BACKUP JADWAL secara berkala.';
      } else {
        dom.storageEngineStatus.textContent = `Status Penyimpanan: AKTIF (v10 · localStorage + ${uiState.idbAvailable ? 'IndexedDB' : 'window.name'})`;
      }
    }
    uiState.dirtySettingsPanels.system = false;
  }

  if ((needSchedule || needHifz || needPrayer || needSystem) && typeof syncCompactSelects === 'function') {
    const activePanel = activeOnly ? document.querySelector(`.protocol-cat-panel[data-cat-panel="${targetCat}"]`) : null;
    syncCompactSelects(activePanel);
  }
  if (scrollEl && prevScrollTop > 0 && scrollEl.scrollTop !== prevScrollTop) scrollEl.scrollTop = prevScrollTop;
}

export function applySabqiFreezeToggle(targetState) {
  const prevSt = store.getState();
  const nowFreeze = new Date();
  const curFreezeSched = buildDailySchedule(prevSt, nowFreeze);
  const hasManzilNow = Boolean(curFreezeSched.hifz && curFreezeSched.hifz.steps && curFreezeSched.hifz.steps[0] && curFreezeSched.hifz.steps[0].hasManzilTarget);
  const hasSabqiNow = Boolean(curFreezeSched.hifz && curFreezeSched.hifz.steps && curFreezeSched.hifz.steps[1] && curFreezeSched.hifz.steps[1].hasSabqiTarget);
  const effManzilFail = Boolean(prevSt.manzilFailedToday) && hasManzilNow;
  const effSabqiFail = Boolean(prevSt.sabqiFailedToday) && hasSabqiNow;
  if (effManzilFail || effSabqiFail) {
    showDrawerToast('TERKUNCI HARI INI KARENA MANZIL/SABQI DIULANG BESOK');
    return;
  }
  ['primary_hifz_step_0', 'primary_hifz_step_1'].forEach((k) => {
    const r = prevSt.blockTimers && prevSt.blockTimers[k];
    if (r && r.startedAtMs) firedAlarmKeys.delete(`${k}_${r.startedAtMs}`);
  });
  const nextSt = store.dispatch({ type: 'TOGGLE_FREEZE', targetState, now: nowFreeze });
  if (nextSt === prevSt) return;
  ['primary_hifz_step_0', 'primary_hifz_step_1'].forEach((k) => {
    const r = nextSt.blockTimers && nextSt.blockTimers[k];
    if (r && r.alarmFired === false && r.startedAtMs) {
      firedAlarmKeys.delete(`${k}_${r.startedAtMs}`);
    }
  });
  showDrawerToast(nextSt.sabaqFrozen ? 'SABAQ DITAHAN' : 'SABAQ DILANJUTKAN');
}

export function commitPendingSettingsInputs() {
  if (dom.settingsOverlay && dom.settingsOverlay.classList.contains('hidden')) return;
  const candidates = [
    dom.settingsPhaseDayInput,
    dom.inpSabaqRangeStart,
    dom.inpSabaqRangeEnd,
    dom.inpSabaqPage,
    dom.inpSabaqPagesPerDay,
    dom.inpSabaqStartAyah,
    dom.inpSabaqEndAyah,
    dom.inpSabaqAyahsPerDay,
    dom.inpSabaqApproxPage,
    dom.inpAdvEvalStart,
    dom.inpAdvSleepStart,
    dom.inpAdvManzilMins,
    dom.inpAdvSabqiMins,
    dom.inpAdvSabaqMins,
    dom.inpAdvHifzWindowMins,
    dom.inpAdvReadingDurMins
  ];
  const pending = [];
  candidates.forEach((el) => {
    if (!el || el.disabled) return;
    const isFocused = document.activeElement === el;
    const lastSynced = el.dataset && el.dataset.lastSyncedVal;
    const hasVal = String(el.value).trim() !== '';
    const isDirty = lastSynced !== undefined && hasVal && String(el.value) !== lastSynced;
    if ((isFocused && hasVal) || isDirty) {
      pending.push({ el, value: String(el.value) });
    }
  });
  pending.forEach(({ el, value }) => {
    el.value = value;
    el.dispatchEvent(typeof Event === 'function' ? new Event('change') : { type: 'change' });
  });
}

export function openSettingsDrawer(initialTab = 'schedule') {
  uiStore.patch({ selectedScheduleDay: new Date().getDay() });
  if (dom.settingsSheetModal && dom.settingsSheetModal.style.transform) dom.settingsSheetModal.style.transform = '';
  if (typeof clearDrawerToast === 'function') clearDrawerToast();
  setSettingsCategory(initialTab, true, { skipNavSync: true, skipLazySync: true });
  dom.settingsOverlay.classList.remove('hidden');
  settingsDrawerUiCallbacks.onSyncBottomNavPill();
  const wasSystemDirty = Boolean(uiState.dirtySettingsPanels && uiState.dirtySettingsPanels.system);
  syncSettingsDrawerUI({ activeOnly: true, skipCategorySync: true, resetScroll: true });
  if (uiState.activeSettingsCategory === 'system' && !wasSystemDirty) {
    syncAndroidSurfacePreferences();
  }
}

export function closeJuzSwitchConfirmModal(restoreDropdown = true) {
  const pending = pendingJuzSwitch;
  pendingJuzSwitch = null;
  if (dom.confirmJuzSwitchOverlay) dom.confirmJuzSwitchOverlay.classList.add('hidden');
  if (restoreDropdown && dom.selSabaqTargetJuz) {
    const curJuz = pending ? pending.prevJuz : normalizeTargetRange(store.getState().targetRange).targetJuz;
    dom.selSabaqTargetJuz.value = String(curJuz);
    if (typeof syncCustomSelectTriggers === 'function') syncCustomSelectTriggers();
  }
}

export function openJuzSwitchConfirmModal(curFrontier, nextJuz, sabqiCount) {
  if (!dom.confirmJuzSwitchOverlay) return;
  const curJuz = curFrontier.targetRange.targetJuz;
  pendingJuzSwitch = { prevJuz: curJuz, nextJuz };
  const nextLabel = nextJuz > 0 ? `Juz ${nextJuz}` : 'Seluruh mushaf';
  if (curFrontier.targetCompleted && !curFrontier.sabaqCompleted) {
    if (dom.confirmJuzSwitchHeading) dom.confirmJuzSwitchHeading.textContent = `Juz ${curJuz} Belum Lulus ke Manzil`;
    if (dom.confirmJuzSwitchBody) {
      dom.confirmJuzSwitchBody.textContent = `Target Juz ${curJuz} sudah selesai, tetapi masih tersisa ${sabqiCount} hari Sabqi sebelum masuk ke Manzil secara otomatis. Jika pindah ke ${nextLabel} sekarang, antrean Sabqi Juz ${curJuz} akan dikosongkan.`;
    }
  } else {
    if (dom.confirmJuzSwitchHeading) dom.confirmJuzSwitchHeading.textContent = `Pindah dari Juz ${curJuz}?`;
    if (dom.confirmJuzSwitchBody) {
      dom.confirmJuzSwitchBody.textContent = `Masih ada ${sabqiCount} item Sabqi aktif pada Juz ${curJuz}. Pindah ke ${nextLabel} akan mengosongkan antrean Sabqi Juz ini.`;
    }
  }
  dom.confirmJuzSwitchOverlay.classList.remove('hidden');
}

export function closeSettingsDrawer(opts = {}) {
  commitPendingSettingsInputs();
  closeHelpManual();
  closeJuzSwitchConfirmModal(true);
  closeUnifiedBlockEditor();
  if (typeof clearDrawerToast === 'function') clearDrawerToast();
  dom.settingsOverlay.classList.add('hidden');
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  if (typeof closePriorJuzPopover === 'function') closePriorJuzPopover();
  if (!(opts && opts.skipNavSync)) settingsDrawerUiCallbacks.onSyncBottomNavPill();
}

export let sabaqAccordionOpen = false;

export let manzilAccordionOpen = false;

export let advancedSettingsAccordionOpen = false;

export const priorJuzCheckboxEls = [];

export function setHifzAccordion(which, open) {
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  if (typeof closePriorJuzPopover === 'function') closePriorJuzPopover();
  if (!open && typeof commitPendingSettingsInputs === 'function') commitPendingSettingsInputs();
  if (which === 'sabaq') {
    sabaqAccordionOpen = Boolean(open);
    if (dom.sabaqDropdownBody) dom.sabaqDropdownBody.classList.toggle('hidden', !sabaqAccordionOpen);
    if (dom.sabaqDropdownToggleBtn) {
      dom.sabaqDropdownToggleBtn.classList.toggle('is-open', sabaqAccordionOpen);
      dom.sabaqDropdownToggleBtn.setAttribute('aria-expanded', sabaqAccordionOpen ? 'true' : 'false');
    }
  } else if (which === 'manzil') {
    manzilAccordionOpen = Boolean(open);
    if (dom.manzilDropdownBody) dom.manzilDropdownBody.classList.toggle('hidden', !manzilAccordionOpen);
    if (dom.manzilDropdownToggleBtn) {
      dom.manzilDropdownToggleBtn.classList.toggle('is-open', manzilAccordionOpen);
      dom.manzilDropdownToggleBtn.setAttribute('aria-expanded', manzilAccordionOpen ? 'true' : 'false');
    }
  } else if (which === 'advanced') {
    advancedSettingsAccordionOpen = Boolean(open);
    if (dom.advancedSettingsBody) dom.advancedSettingsBody.classList.toggle('hidden', !advancedSettingsAccordionOpen);
    if (dom.advancedSettingsToggleBtn) {
      dom.advancedSettingsToggleBtn.classList.toggle('is-open', advancedSettingsAccordionOpen);
      dom.advancedSettingsToggleBtn.setAttribute('aria-expanded', advancedSettingsAccordionOpen ? 'true' : 'false');
    }
  }
}

export function formatPriorJuzSummary(rawList) {
  const list = parsePriorJuzList(rawList);
  if (!list.length) return 'Belum dipilih';
  if (list.length === 30) return 'Semua 30 Juz';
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

export function syncPriorJuzCheckboxesUI() {
  const state = store.getState();
  const activeSet = new Set(parsePriorJuzList(state && state.priorJuzList));
  priorJuzCheckboxEls.forEach((cb) => {
    const jNum = Number(cb.value);
    const isChecked = activeSet.has(jNum);
    cb.checked = isChecked;
    if (cb.parentElement && cb.parentElement.classList) {
      cb.parentElement.classList.toggle('is-checked', isChecked);
    }
  });
  if (dom.priorJuzDropdownText) {
    dom.priorJuzDropdownText.textContent = formatPriorJuzSummary(Array.from(activeSet).sort((a, b) => a - b));
  }
}

export function applyPriorJuzList(rawList, silent = false) {
  const prevState = store.getState();
  const nextState = store.dispatch({ type: 'UPDATE_PRIOR_JUZ', priorJuzList: rawList });
  if (nextState === prevState) {
    syncPriorJuzCheckboxesUI();
    return;
  }
  if (!silent) showDrawerToast('JUZ HAFALAN LAMA TERSIMPAN');
}

export function applyPriorJuzInput(rawStr, silent = false) {
  applyPriorJuzList(parsePriorJuzList(rawStr), silent);
}

export function closePriorJuzPopover() {
  if (dom.priorJuzPopover) dom.priorJuzPopover.classList.add('hidden');
  if (dom.priorJuzDropdownBtn) {
    dom.priorJuzDropdownBtn.classList.remove('is-open');
    dom.priorJuzDropdownBtn.setAttribute('aria-expanded', 'false');
  }
}

export function openPriorJuzPopover() {
  if (!dom.priorJuzPopover || !dom.priorJuzDropdownBtn) return;
  if (!dom.priorJuzPopover.classList.contains('hidden')) {
    closePriorJuzPopover();
    return;
  }
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  syncPriorJuzCheckboxesUI();
  dom.priorJuzDropdownBtn.classList.add('is-open');
  dom.priorJuzDropdownBtn.setAttribute('aria-expanded', 'true');
  dom.priorJuzPopover.classList.remove('hidden');

  if (typeof dom.priorJuzDropdownBtn.getBoundingClientRect === 'function') {
    const rect = dom.priorJuzDropdownBtn.getBoundingClientRect();
    const vh = window.innerHeight || 720;
    const vw = window.innerWidth || 420;
    const sideGap = 12;
    const availableWidth = Math.max(0, vw - sideGap * 2);
    const menuW = Math.min(availableWidth, Math.max(rect.width, Math.min(316, availableWidth)));
    const clampedLeft = Math.max(sideGap, Math.min(rect.right - menuW, vw - menuW - sideGap));
    dom.priorJuzPopover.style.width = `${menuW}px`;
    dom.priorJuzPopover.style.left = `${clampedLeft}px`;

    const spaceBelow = Math.max(0, vh - rect.bottom - 88);
    const spaceAbove = Math.max(0, rect.top - 16);
    const estHeight = 290;
    if (spaceBelow < estHeight && spaceAbove > spaceBelow) {
      dom.priorJuzPopover.style.maxHeight = `${Math.max(120, Math.min(290, spaceAbove))}px`;
      dom.priorJuzPopover.style.top = 'auto';
      dom.priorJuzPopover.style.bottom = `${Math.max(12, vh - rect.top + 6)}px`;
    } else {
      dom.priorJuzPopover.style.maxHeight = `${Math.max(120, Math.min(290, spaceBelow))}px`;
      dom.priorJuzPopover.style.bottom = 'auto';
      dom.priorJuzPopover.style.top = `${rect.bottom + 6}px`;
    }
  }
}

export function setManzilDayDirect(rawVal) {
  const nextState = store.dispatch({ type: 'SET_MANZIL_CURSOR', mode: 'direct_day', day: rawVal });
  const p = resolveAutoHifzPhase(nextState);
  if (p === 'low') {
    const lvCtx = getLVManzilContext(nextState);
    if (lvCtx.pool.length === 0) {
      showDrawerToast('SIKLUS MANZIL 1 HARI (BELUM ADA HALAMAN LULUS SABQI)');
      return;
    }
    const pace = getActiveLVPace(nextState);
    const slice = getLVManzilSlice(lvCtx, getManzilPageCursor(nextState), 0, pace);
    showDrawerToast(`MANZIL PUTARAN ${slice.passNo}/${slice.cycleDays} · HALAMAN ${getManzilPageCursor(nextState)}`);
    return;
  }
  showDrawerToast(`MANZIL HARI ${nextState.phaseDay} DIATUR`);
}

export function updateDetachedSabaq(patch, rebuildSabqi = true, toastText = null, clearReview = false) {
  const nextState = store.dispatch({ type: 'UPDATE_SABAQ', patch, rebuildSabqi, clearReview });
  const resolvedToast = toastText === null ? (nextState.hifzEnabled ? 'SABAQ DIPERBARUI' : 'BACAAN DIPERBARUI') : toastText;
  if (resolvedToast) showDrawerToast(resolvedToast);
}

export function syncCompactSelects(scopeEl = null) {
  const state = store.getState();
  const panelCat = scopeEl && scopeEl.dataset ? scopeEl.dataset.catPanel : null;

  if (!panelCat || panelCat === 'schedule') {
    const selDay = document.getElementById('selUnifiedDay');
    if (selDay) selDay.value = String(uiState.selectedScheduleDay);
  }

  if (!panelCat) {
    const selAnchor = document.getElementById('selUnifiedAnchor');
    if (selAnchor) selAnchor.value = unifiedEditorAnchorType;
  }

  if (!panelCat || panelCat === 'hifz') {
    const frontier = deriveActiveFrontier(state);
    const tr = frontier.targetRange;
    const selMode = document.getElementById('selSabaqMode');
    if (selMode) selMode.value = frontier.mode;
    const selTargetJuz = document.getElementById('selSabaqTargetJuz');
    if (selTargetJuz) selTargetJuz.value = String(tr.targetJuz);
    const selSabaqEndSurah = document.getElementById('selSabaqEndSurah');
    if (selSabaqEndSurah) selSabaqEndSurah.value = String(tr.endSurah);
    const selQSlot = document.getElementById('selSabaqQuarterSlot');
    if (selQSlot) selQSlot.value = String(frontier.subSlot);
  }

  if (!panelCat || panelCat === 'prayer') {
    const selPsrc = document.getElementById('selPrayerSource');
    if (selPsrc && state.prayerSource) selPsrc.value = state.prayerSource;

    const selSoff = document.getElementById('selSubuhOffset');
    if (selSoff && typeof state.subuhOffsetMins === 'number') selSoff.value = String(state.subuhOffsetMins);
  }

  if (typeof syncCustomSelectTriggers === 'function') syncCustomSelectTriggers(scopeEl || document);
}