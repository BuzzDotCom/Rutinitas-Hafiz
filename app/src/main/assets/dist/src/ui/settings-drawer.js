import { getLocalDateString, escapeHtml } from '../lib/time.js';
import { DEFAULT_MANUAL_PRAYER_TIMES } from '../state/constants.js';
import { uiHooks } from '../state/ui-hooks.js';
import { SURAHS_114, getSurahByNumber, getJuzNumberForPage, getSurahRangeForPages } from '../data/mushaf.js';
import { appState, dirtySettingsPanels, markSettingsPanelsDirty, pushUndoAction, storageWarning, idbAvailable, activeSettingsCategory, activeHifzListTab, selectedScheduleDay, setActiveSettingsCategoryState, setSelectedScheduleDay } from '../state/store.js';
import { getActivePrayerTimes } from '../domain/prayer-calc.js';
import { parsePriorJuzList, normalizeTargetRange, normalizeTargetConfig, getPageDivisionLineRange, formatBarisSpanText, formatMemorizedUnitShort, deriveActiveFrontier, rebuildMemorizedUnitsUpToFrontier, buildReadingCursorFromFrontier } from '../domain/sabaq-engine.js';
import { getSabqiUnits, getSabqiUnitPageSpan } from '../domain/sabqi-engine.js';
import { resolveAutoHifzPhase, getActiveLVPace, getLVManzilContext, getManzilPageCursor, getManzilJuzCursor, getMemorizedPageSet, groupPageRuns, getLVManzilSlice, alignLVManzilCursor, getHighVolumeMemorizedJuzList, getHVContext, getHighVolumeDailyRange, hvPace, hvHasMaghribManzil, getHifzPrescription } from '../domain/manzil-engine.js';
import { buildDailySchedule } from '../domain/schedule-engine.js';
import { syncManzilAndCursorState } from '../domain/rollover.js';
import { saveState } from '../state/persistence.js';
import { dom } from './dom-refs.js';
import { syncAndroidSurfacePreferences } from '../platform/android-bridge.js';
import { firedAlarmKeys } from '../platform/alarm-wakelock.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers } from './custom-select.js';
import { render, getRenderMinuteKey } from './home-renderer.js';
import { lastSyncedScheduleKey, unifiedEditorAnchorType, closeUnifiedBlockEditor, renderUnifiedScheduleTab } from './schedule-editor.js';

export let lastSyncedMetaDate = '';

export let toastTimeout = null;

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
  const prevCategory = activeSettingsCategory;
  setActiveSettingsCategoryState(valid.includes(cat) ? cat : 'schedule');
  const categoryChanged = prevCategory !== activeSettingsCategory;
  if (resetScroll && dom.drawerScrollBody && dom.drawerScrollBody.scrollTop !== 0) dom.drawerScrollBody.scrollTop = 0;
  document.querySelectorAll('.protocol-cat-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.catPanel !== activeSettingsCategory);
  });
  if (resetScroll || categoryChanged) {
    if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
    if (typeof closePriorJuzPopover === 'function') closePriorJuzPopover();
  }
  if (!(opts && opts.skipNavSync) && typeof uiHooks.syncBottomNavPill === 'function') uiHooks.syncBottomNavPill();
  if (!(opts && opts.skipLazySync) && dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) {
    syncSettingsDrawerUI({ activeOnly: true, skipCategorySync: true, resetScroll });
  }
}

export function renderHifzCorpusList(schedule) {
  if (!dom.hifzCorpusListBox || !dom.btnShowSabqiList || !dom.btnShowManzilList) return;
  dom.btnShowSabqiList.classList.toggle('selected', activeHifzListTab === 'sabqi');
  dom.btnShowManzilList.classList.toggle('selected', activeHifzListTab === 'manzil');
  dom.hifzCorpusListBox.innerHTML = '';

  const p = resolveAutoHifzPhase(appState);
  const hintEl = dom.hifzCorpusHint;

  if (activeHifzListTab === 'sabqi') {
    if (hintEl) hintEl.textContent = 'Sabqi hari ini: nomor 1-7.';
    const list = getSabqiUnits(appState);
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'field-hint';
      empty.style.marginTop = '0';
      empty.textContent = 'Belum ada Sabqi 7 hari. Selesaikan Sabaq hari ini untuk mulai mengisi daftar 1–7.';
      dom.hifzCorpusListBox.appendChild(empty);
      return;
    }
    list.forEach((item, idx) => {
      const pg = getSabqiUnitPageSpan(item).startPage;
      const juzNo = getJuzNumberForPage(pg);
      const ageDays = Math.max(0, Math.min(6, Math.round(Number(item.sabqiPasses) || 0)));
      const div = document.createElement('div');
      div.className = 'hv-row' + (idx === list.length - 1 ? ' is-current-hv' : '');
      div.innerHTML = `<div class="hv-row-top"><span>SABQI #${idx + 1} · HARI ${ageDays + 1}/7${idx === list.length - 1 ? ' · TERBARU' : ''}</span><span>JUZ ${juzNo} · HALAMAN ${pg}</span></div><div class="hv-row-ayah">${escapeHtml(formatMemorizedUnitShort(item))}</div>`;
      dom.hifzCorpusListBox.appendChild(div);
    });
    return;
  }

  if (p === 3) {
    const lvCtx = getLVManzilContext();
    const pace = getActiveLVPace();
    if (lvCtx.pool.length === 0) {
      if (hintEl) hintEl.textContent = 'Daftar Manzil (< 7 Juz): belum ada halaman. Halaman masuk Manzil setelah lulus Sabqi 7 hari atau setelah mengisi Juz Hafalan Lama.';
      const empty = document.createElement('div');
      empty.className = 'field-hint';
      empty.style.marginTop = '0';
      const emptyPartials = (lvCtx.partials && lvCtx.partials.length) ? lvCtx.partials : (lvCtx.partial ? [lvCtx.partial] : []);
      empty.textContent = emptyPartials.length
        ? `${emptyPartials.map((ps) => `Halaman ${ps.page} (${ps.label})`).join(' & ')} · menunggu kelengkapan halaman.`
        : 'Belum ada halaman di daftar Manzil (< 7 Juz). Isi Juz Hafalan Lama di atas atau selesaikan 7 hari Sabqi.';
      dom.hifzCorpusListBox.appendChild(empty);
      return;
    }
    if (hintEl) hintEl.textContent = `Daftar Manzil < 7 Juz (${pace} halaman/hari): memutar ${lvCtx.pool.length} halaman lulus Sabqi 7 hari & Juz Hafalan Lama.`;
    const totalDays = Math.max(1, Math.ceil(lvCtx.pool.length / pace));
    const todayPages = new Set((schedule.hifz.manzilSlice && schedule.hifz.manzilSlice.pages) || []);
    for (let dIdx = 0; dIdx < totalDays; dIdx += 1) {
      const chunk = lvCtx.pool.slice(dIdx * pace, (dIdx + 1) * pace);
      if (!chunk.length) continue;
      const isToday = chunk.some((pg) => todayPages.has(pg)) && (dIdx + 1 === schedule.hifz.displayDay);
      const firstPg = chunk[0];
      const lastPg = chunk[chunk.length - 1];
      const surahSpan = getSurahRangeForPages(firstPg, lastPg);
      const jStart = getJuzNumberForPage(firstPg);
      const jEnd = getJuzNumberForPage(lastPg);
      const juzSpan = jStart === jEnd ? `JUZ ${jStart}` : `JUZ ${jStart} & ${jEnd}`;
      const unlistedPs = (lvCtx.partials || (lvCtx.partial ? [lvCtx.partial] : [])).filter((ps) => ps && !lvCtx.pool.includes(ps.page));
      const attachOf = (psPage) => {
        let anchor = null;
        for (let i = 0; i < lvCtx.pool.length; i += 1) {
          if (lvCtx.pool[i] <= psPage) anchor = lvCtx.pool[i];
          else break;
        }
        return anchor !== null ? anchor : lvCtx.pool[0];
      };
      const chunkPartials = unlistedPs.filter((ps) => chunk.includes(attachOf(ps.page)));
      const partialTail = chunkPartials.length
        ? ` + ${chunkPartials.map((ps) => `halaman ${ps.page} (${ps.label})`).join(' & ')}`
        : '';
      const div = document.createElement('div');
      div.className = `hv-row${isToday ? ' is-current-hv' : ''}`;
      div.innerHTML = `<div class="hv-row-top"><span>SIKLUS HARI ${dIdx + 1}/${totalDays} · ${juzSpan}${isToday ? ' · HARI INI' : ''}</span><span>HALAMAN ${groupPageRuns(chunk)} (${chunk.length} HALAMAN)</span></div><div class="hv-row-ayah">${escapeHtml(surahSpan)}${escapeHtml(partialTail)}</div>`;
      dom.hifzCorpusListBox.appendChild(div);
    }
    return;
  }

  if (hintEl) hintEl.textContent = 'Daftar Manzil (> 7 Juz): mengulang juz yang sudah hafal.';
  const hvc = getHVContext();
  const roster = getHighVolumeMemorizedJuzList(hvc.fullPages, hvc.partial, hvc.priorList, hvc.targetRange);
  if (roster.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'field-hint';
    empty.style.marginTop = '0';
    empty.textContent = 'Belum ada Juz yang lulus ke Manzil. Selesaikan Sabaq & Sabqi 7 hari atau isi Juz Hafalan Lama.';
    dom.hifzCorpusListBox.appendChild(empty);
    return;
  }
  const pace = hvPace();
  const curIdx = Math.max(0, roster.findIndex((j) => j.juz === (schedule.hifz.hvRange && schedule.hifz.hvRange.firstJuz)));
  const activeSet = new Set();
  if (schedule.hifz.hvRange && schedule.hifz.hvRange.firstJuz) {
    activeSet.add(roster[curIdx].juz);
    if (pace === 2 && roster.length >= 2) activeSet.add(roster[(curIdx + 1) % roster.length].juz);
  }
  roster.forEach((item) => {
    const isToday = activeSet.has(item.juz);
    const ps = (Array.isArray(item.partialSpans) && item.partialSpans.length) ? item.partialSpans : (item.partialSpan ? [item.partialSpan] : []);
    const onlyPs = Boolean(item.onlyPartialPage) || (ps.length > 1 && String(item.pages) === ps.map((x) => x.page).join(' & '));
    const psJoin = ps.map((x) => x.page).join(' & ');
    const pTail = onlyPs ? '' : (ps.length ? ` + halaman ${psJoin}` : '');
    const pMetaTail = onlyPs ? '' : (ps.length ? ` + ${psJoin}` : '');
    const div = document.createElement('div');
    div.className = `hv-row${isToday ? ' is-current-hv' : ''}`;
    div.innerHTML = `<div class="hv-row-top"><span>${item.isPartial ? `JUZ ${item.juz} (HALAMAN ${item.pages}${pTail})` : `JUZ ${item.juz}`}${isToday ? ' · HARI INI' : ''}</span><span>HALAMAN ${item.pages}${pMetaTail}</span></div><div class="hv-row-ayah">${escapeHtml(onlyPs ? ps.map((x) => `halaman ${x.page} · ${x.label}`).join(' & ') : `${item.start} → ${item.end}${ps.length ? ` + ${ps.map((x) => `halaman ${x.page} · ${x.label}`).join(' & ')}` : ''}`)}</div>`;
    dom.hifzCorpusListBox.appendChild(div);
  });
}

export function syncSettingsDrawerUI(opts = {}) {
const activeOnly = Boolean(opts && opts.activeOnly);
const now = new Date();
if (!activeOnly) markSettingsPanelsDirty();
const todayDateStr = getLocalDateString(now);
if (lastSyncedMetaDate !== todayDateStr) markSettingsPanelsDirty();

const targetCat = activeSettingsCategory;
const scheduleKeyNow = `${getRenderMinuteKey(now)}|${selectedScheduleDay}`;
const needMeta = dirtySettingsPanels._meta;
const needSchedule = (!activeOnly || targetCat === 'schedule') && (dirtySettingsPanels.schedule || lastSyncedScheduleKey !== scheduleKeyNow);
const needHifz = !activeOnly || (targetCat === 'hifz' && dirtySettingsPanels.hifz);
const needPrayer = !activeOnly || (targetCat === 'prayer' && dirtySettingsPanels.prayer);
const needSystem = !activeOnly || (targetCat === 'system' && dirtySettingsPanels.system);

if (!(opts && opts.skipCategorySync)) {
  setSettingsCategory(activeSettingsCategory, false, { skipNavSync: true, skipLazySync: true });
}
if (!needMeta && !needSchedule && !needHifz && !needPrayer && !needSystem) return;

const scrollEl = dom.drawerScrollBody;
const prevScrollTop = (scrollEl && !(opts && opts.resetScroll)) ? scrollEl.scrollTop : 0;
let schedule = null;
if (needSchedule && selectedScheduleDay === now.getDay()) {
  schedule = buildDailySchedule(now);
 } else if (needMeta || needHifz || needPrayer) {
  const prayerTimes = getActivePrayerTimes(now);
  const activePhase = resolveAutoHifzPhase(appState);
  schedule = {
    prayerTimes,
    hifz: getHifzPrescription(activePhase, appState.phaseDay, now, prayerTimes, 0, false)
  };
}

const isHifzActive = Boolean(appState && appState.hifzEnabled);

if (needMeta && schedule) {
  const dayNames = ['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'];
  const monthNames = ['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'];
  if (isHifzActive) {
    const pMeta = schedule.hifz.phase;
    const catShortMeta = pMeta === 4 ? '> 7 JUZ' : '< 7 JUZ';
    const hvTag = pMeta === 4 ? ` · ${hvPace()} JUZ/HARI` : '';
    dom.settingsDateMeta.textContent = `${dayNames[now.getDay()]}, ${now.getDate()} ${monthNames[now.getMonth()]} ${now.getFullYear()} · ${catShortMeta} · HARI ${schedule.hifz.displayDay}/${schedule.hifz.maxDays}${hvTag}`;
  } else {
    dom.settingsDateMeta.textContent = `${dayNames[now.getDay()]}, ${now.getDate()} ${monthNames[now.getMonth()]} ${now.getFullYear()} · MODE BACAAN`;
  }
  dirtySettingsPanels._meta = false;
  lastSyncedMetaDate = todayDateStr;
}

if (needHifz) {
  const p = schedule.hifz.phase;
  const catShort = p === 4 ? '> 7 JUZ' : '< 7 JUZ';
  const s = deriveActiveFrontier(appState);
  const tr = s.targetRange;

  const hifzModeBtn = document.getElementById('hifzModeToggleBtn');
  const hifzCorpusSec = document.getElementById('hifzCorpusSection');
  const sabaqAccTitle = document.getElementById('sabaqAccordionTitle');
  const lblSabaqTargetJuz = document.getElementById('lblSabaqTargetJuz');
  const manzilAccSec = document.getElementById('manzilAccordionSection');

  if (hifzModeBtn) {
    hifzModeBtn.classList.toggle('selected', isHifzActive);
    hifzModeBtn.setAttribute('aria-pressed', isHifzActive ? 'true' : 'false');
    hifzModeBtn.textContent = isHifzActive
      ? 'MODE HAFALAN'
      : 'MODE BACAAN';
  }
  if (sabaqAccTitle) sabaqAccTitle.textContent = isHifzActive ? 'Hafalan Baru (Sabaq)' : 'Target Bacaan';
  if (lblSabaqTargetJuz) lblSabaqTargetJuz.textContent = isHifzActive ? 'Cakupan hafalan' : 'Cakupan bacaan';

  if (dom.selSabaqTargetJuz) dom.selSabaqTargetJuz.value = String(tr.targetJuz);
  if (dom.inpSabaqRangeStart && document.activeElement !== dom.inpSabaqRangeStart) dom.inpSabaqRangeStart.value = String(tr.startPage);
  if (dom.inpSabaqRangeEnd && document.activeElement !== dom.inpSabaqRangeEnd) dom.inpSabaqRangeEnd.value = String(tr.endPage);
  const lvCtx = getLVManzilContext();
  const memorizedPageCount = getMemorizedPageSet(tr, lvCtx.gradFullPages, lvCtx.priorList).size;
  const progPages = Math.min(141, memorizedPageCount);

  if (dom.autoPhaseBadge) dom.autoPhaseBadge.textContent = p === 4 ? 'OTOMATIS · HAFALAN > 7 JUZ' : 'OTOMATIS · HAFALAN < 7 JUZ';
  if (dom.autoPhaseProgressText) dom.autoPhaseProgressText.textContent = p === 4 ? `${memorizedPageCount} HALAMAN HAFALAN` : `${progPages} / 141 HALAMAN LULUS`;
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
    const frozenTag = (isHifzActive && appState.sabaqFrozen) ? ' · Ditahan' : '';
    dom.sabaqDropdownSummary.textContent = `${scopeLabel}${modeLabels[s.mode] || 'Sabaq'} · ${posLabel}${frozenTag}`;
  }
  if (dom.manzilDropdownSummary) {
    const paceLabel = p === 4 ? `${hvPace()} Juz/Hari` : `${getActiveLVPace()} Hal/Hari`;
    dom.manzilDropdownSummary.textContent = isHifzActive
      ? `${catShort} · Hari ${schedule.hifz.displayDay}/${schedule.hifz.maxDays} · ${paceLabel}`
      : 'Nonaktif · Mode Bacaan';
  }

  dom.phaseDescHint.textContent = p === 4
    ? 'Hafalan > 7 Juz: muraja\'ah hafalan lama (Manzil) 1 atau 2 Juz/hari + hafalan 1–7 hari terakhir (Sabqi) + hafalan baru (Sabaq).'
    : `Hafalan < 7 Juz: muraja'ah hafalan lama (Manzil) ${getActiveLVPace()} halaman/hari + hafalan 1–7 hari terakhir (Sabqi) + hafalan baru (Sabaq).`;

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

  if (p === 4) {
    const hvc = getHVContext();
    const r = getHighVolumeDailyRange(appState.phaseDay, appState.HighVolumeJuzPerDay, hvc.fullPages, getManzilJuzCursor(appState), hvc.partial, 0, hvc.priorList, hvc.targetRange);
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
    // [FIX-PG1-PG2-QUARTER-LABELS] Sesuaikan label 1/4 halaman di dropdown dengan jumlah baris aktual Hal. 1 & 2 (8 baris) vs 3-604 (15 baris).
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

  const isSabaqFrozen = Boolean(appState.sabaqFrozen);
  // [FIX-SETTINGS-FAIL-EXISTENCE] Hanya kunci sakelar & tampilkan pesan gagal apabila target Manzil/Sabqi terkait benar-benar masih ada hari ini.
  const hasSetManzil = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[0] && schedule.hifz.steps[0].hasManzilTarget);
  const hasSetSabqi = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[1] && schedule.hifz.steps[1].hasSabqiTarget);
  const effSetManzilFail = Boolean(appState.manzilFailedToday) && hasSetManzil;
  const effSetSabqiFail = Boolean(appState.sabqiFailedToday) && hasSetSabqi;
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

  dom.LowVolumeControlsSection.classList.toggle('hidden', p !== 3);
  if (p === 3) {
    const lvMagOn = Boolean(appState.lvMaghribEnabled);
    const lvPace = getActiveLVPace();
    dom.lvMaghribToggle.classList.toggle('selected', lvMagOn);
    // [UI-B4B] Ringkas tombol tanpa teks AKTIF/NONAKTIF berulang; status ditunjukkan warna .selected dan #lvSlotHint.
    dom.lvMaghribToggle.textContent = 'MANZIL MAGHRIB';
    // [FIX-SLOT-HINT-SPELLING] Samakan ejaan 'Subuh' dengan seluruh antarmuka (sebelumnya 'Shubuh').
    dom.lvSlotHint.textContent = lvMagOn
      ? `Membagi ${lvPace} halaman pada Subuh & Maghrib.`
      : 'Subuh: Manzil 10 halaman.';
    document.querySelectorAll('.lvpace-opt').forEach((btn) => {
      const val = Number(btn.getAttribute('data-lvpace'));
      btn.classList.toggle('selected', val === lvPace);
      btn.disabled = !isHifzActive || (val === 20 && !lvMagOn);
    });
  }

  dom.HighVolumeControlsSection.classList.toggle('hidden', p !== 4);
  if (p === 4) {
    const pace = hvPace();
    const maghribOn = hvHasMaghribManzil();
    dom.hvMaghribToggle.classList.toggle('selected', maghribOn);
    dom.hvMaghribToggle.textContent = 'MANZIL MAGHRIB';
    // [FIX-SLOT-HINT-SPELLING] Samakan ejaan 'Subuh' dengan seluruh antarmuka (sebelumnya 'Shubuh').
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

  // [FIX-SYNC-ACTIVE-INPUT] Jangan menimpa lastSyncedVal pada input yang sedang difokuskan
  // agar auto-flush saat blur/pagehide tetap mendeteksi nilai yang belum di-commit.
  [dom.settingsPhaseDayInput, dom.inpSabaqRangeStart, dom.inpSabaqRangeEnd, dom.inpSabaqPage, dom.inpSabaqPagesPerDay, dom.inpSabaqStartAyah, dom.inpSabaqEndAyah, dom.inpSabaqAyahsPerDay, dom.inpSabaqApproxPage]
      .forEach((el) => { if (el && el.dataset && document.activeElement !== el) el.dataset.lastSyncedVal = String(el.value); });
    dirtySettingsPanels.hifz = false;
  }

   if (needPrayer) {
    const pSrc = appState.prayerSource === 'gps' ? 'gps' : 'manual';

  const activePT = schedule.prayerTimes;
  // [UI-B5A] Sembunyikan 5 pil jam shalat baca-saja saat mode Input Manual aktif karena 5 input di bawahnya menampilkan jam yang sama.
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
    const m = appState.manualPrayerTimes || {};
    dom.inpSubuh.value = m.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh;
    dom.inpDzuhur.value = m.dzuhur || DEFAULT_MANUAL_PRAYER_TIMES.dzuhur;
    dom.inpAshar.value = m.ashar || DEFAULT_MANUAL_PRAYER_TIMES.ashar;
    dom.inpMaghrib.value = m.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib;
    dom.inpIsya.value = m.isya || DEFAULT_MANUAL_PRAYER_TIMES.isya;
  } else {
    const loc = appState.gpsLocation || { lat: -6.9175, lon: 107.6191, label: 'Default Bandung', tzOffsetHours: 7, hasFix: false };
    if (dom.inpGpsLat && document.activeElement !== dom.inpGpsLat) dom.inpGpsLat.value = Number(loc.lat).toFixed(4);
    if (dom.inpGpsLon && document.activeElement !== dom.inpGpsLon) dom.inpGpsLon.value = Number(loc.lon).toFixed(4);
    dom.gpsMethodSelect.value = appState.gpsMethod || 'kemenag';
    const tzVal = loc.hasFix ? (-now.getTimezoneOffset() / 60) : (loc.tzOffsetHours ?? 7);
    // [UI-B5B] Ringkas status GPS tanpa mengulang angka Lintang/Bujur yang sudah terisi di input di atasnya.
    dom.gpsCoordsText.textContent = `Status: ${loc.label || 'Tersimpan'} · UTC${tzVal >= 0 ? '+' : ''}${tzVal} · Offline`;
  }

  // [FIX-PRAYER-HINT-MODE] Sesuaikan keterangan waktu shalat dengan Mode Bacaan vs Mode Hafalan serta aktif/tidaknya Manzil Maghrib.
  const dawnModeLabel = isHifzActive ? 'Hafalan Subuh' : 'Bacaan Subuh';
  const hasMaghribManzilHint = isHifzActive && Boolean(schedule.hifz.maghribPart);
  const rawOff = Number(appState.subuhOffsetMins);
  const curOff = Number.isFinite(rawOff) ? rawOff : 15;
  dom.prayerTimingHint.textContent = hasMaghribManzilHint
    ? `${dawnModeLabel} mulai pukul ${schedule.hifz.windowStart} (Subuh +${curOff} menit). Dzuhur & Manzil Maghrib mengikuti otomatis.`
    : `${dawnModeLabel} mulai pukul ${schedule.hifz.windowStart} (Subuh +${curOff} menit). Aktivitas yang mengikuti waktu shalat menyesuaikan otomatis.`;

  dirtySettingsPanels.prayer = false;
  }

  if (needSchedule) {
    renderUnifiedScheduleTab(selectedScheduleDay === now.getDay() ? schedule : null, { skipSelectSync: true });
  }

  if (needSystem) {
    if (dom.themePreferenceSelect) dom.themePreferenceSelect.value = appState.themePreference || 'system';
    syncAndroidSurfacePreferences();

    const alarmOn = appState.timerAlarmEnabled !== false;
    dom.toggleTimerAlarmBtn.classList.toggle('selected', alarmOn);
    dom.toggleTimerAlarmBtn.textContent = alarmOn ? 'ALARM: AKTIF' : 'ALARM: NONAKTIF';

    if (dom.storageEngineStatus) {
      const isContentUri = typeof window !== 'undefined' && window.location && window.location.protocol === 'content:';
      if (isContentUri || storageWarning) {
        dom.storageEngineStatus.textContent = 'Status Penyimpanan: TERBATAS (Viewer Sementara / Penuh) · BACKUP JADWAL secara berkala.';
      } else {
        dom.storageEngineStatus.textContent = `Status Penyimpanan: AKTIF (v10 · localStorage + ${idbAvailable ? 'IndexedDB' : 'window.name'})`;
      }
    }
    dirtySettingsPanels.system = false;
  }

  if ((needSchedule || needHifz || needPrayer || needSystem) && typeof syncCompactSelects === 'function') {
    const activePanel = activeOnly ? document.querySelector(`.protocol-cat-panel[data-cat-panel="${targetCat}"]`) : null;
    syncCompactSelects(activePanel);
  }
  if (scrollEl && prevScrollTop > 0 && scrollEl.scrollTop !== prevScrollTop) scrollEl.scrollTop = prevScrollTop;
}

/**
 * ============================================================================
 * 10. EVENT LISTENERS, GESTUR BOTTOM SHEET & INITIALIZATION
 * ============================================================================
 */
export function resyncRunningDawnTimers() {
  const now = new Date();
  const updatedHifz = getHifzPrescription(
    resolveAutoHifzPhase(appState),
    appState.phaseDay,
    now,
    getActivePrayerTimes(now)
  );
  if (appState.blockTimers && appState.blockTimers.primary_hifz_step_0) {
    const newStep0Secs = (updatedHifz.steps[0]?.durationMins || 30) * 60;
    const rec0 = appState.blockTimers.primary_hifz_step_0;
    rec0.durSecs = newStep0Secs;
    if (Math.floor((now.getTime() - rec0.startedAtMs) / 1000) < newStep0Secs) {
      rec0.alarmFired = false;
      firedAlarmKeys.delete(`primary_hifz_step_0_${rec0.startedAtMs}`);
    }
  }
  if (appState.blockTimers && appState.blockTimers.primary_hifz_step_1) {
    const newStep1Secs = (updatedHifz.steps[1]?.durationMins || 30) * 60;
    const rec1 = appState.blockTimers.primary_hifz_step_1;
    rec1.durSecs = newStep1Secs;
    if (Math.floor((now.getTime() - rec1.startedAtMs) / 1000) < newStep1Secs) {
      rec1.alarmFired = false;
      firedAlarmKeys.delete(`primary_hifz_step_1_${rec1.startedAtMs}`);
    }
  }
}

// [FIX-SETTINGS-FREEZE] Sakelar Pengaturan 'Stop Hafalan Baru' bertahan sampai dimatikan,
// namun terkunci apabila hari ini Manzil atau Sabqi gagal saat Subuh.
export function applySabqiFreezeToggle(targetState) {
  // [FIX-STALE-FAIL-UNLOCK] Selaraskan kunci dengan keberadaan target Manzil/Sabqi hari ini
  // (sama dengan syncSettingsDrawerUI & #freezeBanner) agar penghapusan target tidak meninggalkan kunci usang.
  const nowFreeze = new Date();
  const curFreezeSched = buildDailySchedule(nowFreeze);
  const hasManzilNow = Boolean(curFreezeSched.hifz && curFreezeSched.hifz.steps && curFreezeSched.hifz.steps[0] && curFreezeSched.hifz.steps[0].hasManzilTarget);
  const hasSabqiNow = Boolean(curFreezeSched.hifz && curFreezeSched.hifz.steps && curFreezeSched.hifz.steps[1] && curFreezeSched.hifz.steps[1].hasSabqiTarget);
  const effManzilFail = Boolean(appState.manzilFailedToday) && hasManzilNow;
  const effSabqiFail = Boolean(appState.sabqiFailedToday) && hasSabqiNow;
  if (effManzilFail || effSabqiFail) {
    showDrawerToast('TERKUNCI HARI INI KARENA MANZIL/SABQI DIULANG BESOK');
    return;
  }
  const prevFrozen = Boolean(appState.sabaqFrozen);
  const prevFrozenForNextDay = Boolean(appState.sabaqFrozenForNextDay);
  const prevFrozenExternal = Boolean(appState.sabaqFrozenExternal);
  const prevManualFrozen = Boolean(appState.sabaqManualFrozen);
  const prevManzilFailed = Boolean(appState.manzilFailedToday);
  const prevSabqiFailed = Boolean(appState.sabqiFailedToday);
  const prevSubStep = appState.primarySubStep;
  const nextVal = typeof targetState === 'boolean' ? targetState : !prevFrozen;
  if (nextVal === prevFrozen && nextVal === prevManualFrozen) return;

  let prevStep2Timer = null;
  const hadStep0Timer = Boolean(appState.blockTimers && appState.blockTimers.primary_hifz_step_0);
  const prevStep0Timer = hadStep0Timer ? { ...appState.blockTimers.primary_hifz_step_0 } : null;
  const hadStep1Timer = Boolean(appState.blockTimers && appState.blockTimers.primary_hifz_step_1);
  const prevStep1Timer = hadStep1Timer ? { ...appState.blockTimers.primary_hifz_step_1 } : null;

  appState.sabaqManualFrozen = nextVal;
  appState.sabaqFrozenExternal = nextVal;
  appState.sabaqFrozen = nextVal;
  appState.sabaqFrozenForNextDay = nextVal;
  if (!nextVal) {
    appState.manzilFailedToday = false;
    appState.sabqiFailedToday = false;
  }

  if (appState.primarySubStep >= 2 && nextVal) {
    appState.primarySubStep = 1;
    if (appState.blockTimers && appState.blockTimers.primary_hifz_step_2) prevStep2Timer = { ...appState.blockTimers.primary_hifz_step_2 };
    delete appState.blockTimers.primary_hifz_step_2;
  }

  if ((hadStep0Timer && appState.blockTimers.primary_hifz_step_0) || (hadStep1Timer && appState.blockTimers.primary_hifz_step_1)) {
    resyncRunningDawnTimers();
  }

  pushUndoAction({
    type: 'sabqi_freeze',
    label: nextVal ? 'STOP SABAQ' : 'BUKA SABAQ',
    prevFrozen, prevFrozenForNextDay, prevFrozenExternal, prevManualFrozen, prevManzilFailed, prevSabqiFailed,
    prevSubStep, hadStep0Timer, prevStep0Timer, hadStep1Timer, prevStep1Timer, prevStep2Timer
  });

  saveState(appState);
  syncSettingsDrawerUI();
  render();
  showDrawerToast(nextVal ? 'SABAQ DITAHAN' : 'SABAQ DILANJUTKAN');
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
    dom.inpSabaqApproxPage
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
  setSelectedScheduleDay(new Date().getDay());
  if (dom.settingsSheetModal && dom.settingsSheetModal.style.transform) dom.settingsSheetModal.style.transform = '';
  if (typeof clearDrawerToast === 'function') clearDrawerToast();
  setSettingsCategory(initialTab, true, { skipNavSync: true, skipLazySync: true });
  dom.settingsOverlay.classList.remove('hidden');
  if (typeof uiHooks.syncBottomNavPill === 'function') uiHooks.syncBottomNavPill();
  syncSettingsDrawerUI({ activeOnly: true, skipCategorySync: true, resetScroll: true });
}

export function closeJuzSwitchConfirmModal(restoreDropdown = true) {
  const pending = pendingJuzSwitch;
  pendingJuzSwitch = null;
  if (dom.confirmJuzSwitchOverlay) dom.confirmJuzSwitchOverlay.classList.add('hidden');
  if (restoreDropdown && dom.selSabaqTargetJuz) {
    const curJuz = pending ? pending.prevJuz : normalizeTargetRange(appState.targetRange).targetJuz;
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
  closeJuzSwitchConfirmModal(true);
  closeUnifiedBlockEditor();
  if (typeof clearDrawerToast === 'function') clearDrawerToast();
  dom.settingsOverlay.classList.add('hidden');
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  if (typeof closePriorJuzPopover === 'function') closePriorJuzPopover();
  if (!(opts && opts.skipNavSync) && typeof uiHooks.syncBottomNavPill === 'function') uiHooks.syncBottomNavPill();
}

export let sabaqAccordionOpen = false;

export let manzilAccordionOpen = false;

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
  const activeSet = new Set(parsePriorJuzList(appState && appState.priorJuzList));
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
  const nextPrior = parsePriorJuzList(rawList);
  if (JSON.stringify(nextPrior) === JSON.stringify(parsePriorJuzList(appState.priorJuzList))) {
    syncPriorJuzCheckboxesUI();
    return;
  }
  appState.priorJuzList = nextPrior;
  syncManzilAndCursorState(appState);
  if (appState.hifzPhase === 3) {
    const lvCtx = getLVManzilContext(appState);
    const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(appState));
    appState.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
    const slice = getLVManzilSlice(lvCtx, aligned);
    appState.phaseDay = slice.passNo;
  }
  saveState(appState);
  syncSettingsDrawerUI();
  render();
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
  const p = resolveAutoHifzPhase(appState);
  let val = Math.round(Number(rawVal));
  if (!Number.isFinite(val) || val < 1) val = 1;
  if (p === 3) {
    const lvCtx = getLVManzilContext();
    if (lvCtx.pool.length === 0) {
      appState.phaseDay = 1;
      appState.manzilCursor = null;
      saveState(appState);
      syncSettingsDrawerUI();
      render();
      showDrawerToast('SIKLUS MANZIL 1 HARI (BELUM ADA HALAMAN LULUS SABQI)');
      return;
    }
    const step = Math.min(getActiveLVPace(), lvCtx.pool.length);
    const cycleDays = Math.max(1, Math.ceil(lvCtx.pool.length / step));
    const clampedPass = Math.max(1, Math.min(cycleDays, val));
    const poolIdx = Math.min(lvCtx.pool.length - 1, (clampedPass - 1) * step);
    const nextPg = lvCtx.pool[poolIdx];
    appState.manzilCursor = { kind: 'page', value: nextPg };
    appState.phaseDay = clampedPass;
    saveState(appState);
    syncSettingsDrawerUI();
    render();
    showDrawerToast(`MANZIL PUTARAN ${clampedPass}/${cycleDays} · HALAMAN ${nextPg}`);
    return;
  }

  const pace = hvPace();
  const hvc = getHVContext();
  const roster = getHighVolumeMemorizedJuzList(hvc.fullPages, hvc.partial, hvc.priorList, hvc.targetRange);
  if (roster.length === 0) {
    appState.phaseDay = 1;
    appState.manzilCursor = null;
  } else {
    const curJuz = getManzilJuzCursor(appState);
    const curIdx = Math.max(0, roster.findIndex((jObj) => jObj.juz >= Number(curJuz)));
    const parity = (pace === 2 && roster.length % 2 === 1 && curIdx % 2 === 1) ? 1 : 0;
    const total = parity === 1 ? Math.floor(roster.length / 2) : Math.ceil(roster.length / pace);
    const clamped = Math.max(1, Math.min(total, val));
    const targetIdx = Math.min(roster.length - 1, (clamped - 1) * pace + parity);
    appState.manzilCursor = { kind: 'juz', value: roster[targetIdx].juz };
    appState.phaseDay = clamped;
  }
  saveState(appState);
  syncSettingsDrawerUI();
  render();
  showDrawerToast(`MANZIL HARI ${appState.phaseDay} DIATUR`);
}

export function updateDetachedSabaq(patch, rebuildSabqi = true, toastText = null, clearReview = false) {
  const cfg = normalizeTargetConfig({
    sabaqMode: (patch && (patch.sabaqMode || patch.mode)) || appState.sabaqMode,
    targetRange: (patch && patch.targetRange) ? patch.targetRange : appState.targetRange,
    pagesPerDay: (patch && patch.pagesPerDay !== undefined) ? patch.pagesPerDay : appState.pagesPerDay,
    ayahsPerDay: (patch && patch.ayahsPerDay !== undefined) ? patch.ayahsPerDay : appState.ayahsPerDay,
    sundayNewSabaq: (patch && patch.sundayNewSabaq !== undefined) ? patch.sundayNewSabaq : appState.sundayNewSabaq
  });
  appState.sabaqMode = cfg.sabaqMode;
  appState.targetRange = cfg.targetRange;
  appState.pagesPerDay = cfg.pagesPerDay;
  appState.ayahsPerDay = cfg.ayahsPerDay;
  appState.sundayNewSabaq = cfg.sundayNewSabaq;

  const jumpFrontier = patch && patch.jumpFrontier ? patch.jumpFrontier : null;

  if (!appState.hifzEnabled) {
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'readingCursor')) {
      appState.readingCursor = patch.readingCursor;
    } else if (jumpFrontier) {
      appState.readingCursor = buildReadingCursorFromFrontier({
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
      appState.readingCursor = null;
    }
  } else if (clearReview || rebuildSabqi || jumpFrontier) {
    const targetF = jumpFrontier || {
      mode: cfg.sabaqMode,
      currentPage: cfg.targetRange.startPage,
      subSlot: 0,
      surahNum: cfg.targetRange.startSurah,
      startAyah: cfg.targetRange.startAyah
    };
    appState.memorizedUnits = rebuildMemorizedUnitsUpToFrontier(appState.memorizedUnits, cfg, targetF, clearReview);
  }

  syncManzilAndCursorState(appState);
  if (appState.hifzPhase === 3) {
    const lvCtx = getLVManzilContext(appState);
    const aligned = alignLVManzilCursor(lvCtx, getManzilPageCursor(appState));
    appState.manzilCursor = aligned ? { kind: 'page', value: aligned } : null;
    const slice = getLVManzilSlice(lvCtx, aligned);
    appState.phaseDay = slice.passNo;
  }
  saveState(appState);
  syncSettingsDrawerUI();
  render();
  const resolvedToast = toastText === null ? (appState.hifzEnabled ? 'SABAQ DIPERBARUI' : 'BACAAN DIPERBARUI') : toastText;
  if (resolvedToast) showDrawerToast(resolvedToast);
}

export function syncCompactSelects(scopeEl = null) {
  const panelCat = scopeEl && scopeEl.dataset ? scopeEl.dataset.catPanel : null;

  if (!panelCat || panelCat === 'schedule') {
    const selDay = document.getElementById('selUnifiedDay');
    if (selDay) selDay.value = String(selectedScheduleDay);
  }

  if (!panelCat) {
    const selAnchor = document.getElementById('selUnifiedAnchor');
    if (selAnchor) selAnchor.value = unifiedEditorAnchorType;
  }

  if (!panelCat || panelCat === 'hifz') {
    const frontier = deriveActiveFrontier(appState);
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
    if (selPsrc && appState.prayerSource) selPsrc.value = appState.prayerSource;

    const selSoff = document.getElementById('selSubuhOffset');
    if (selSoff && typeof appState.subuhOffsetMins === 'number') selSoff.value = String(appState.subuhOffsetMins);
  }

  if (typeof syncCustomSelectTriggers === 'function') syncCustomSelectTriggers(scopeEl || document);
}
