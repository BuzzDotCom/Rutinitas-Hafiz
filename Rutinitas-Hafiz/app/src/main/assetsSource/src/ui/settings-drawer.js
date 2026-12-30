import { escapeHtml, formatDisplayTime, toMinutes, minutesToHHMM } from '../lib/time.js';
import { DEFAULT_MANUAL_PRAYER_TIMES } from '../state/constants.js';
import { SURAHS_114, getSurahByNumber, getJuzNumberForPage, getJuzNumberForSurahAyah, getPageEdgeAyah } from '../data/mushaf.js';
import { normalizeLang, t, formatProfileDisplayName, formatGpsLabelDisplay } from '../i18n/index.js';
import { normalizeIbadahPresets } from '../domain/ibadah.js';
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
  getDawnHifzWindow,
  getHifzPrescription,
  getPrimaryHifzWindowMins,
  getDawnHifzStepDurations,
  getReadingDurationMins
} from '../domain/manzil-engine.js';
import { getDayBounds, buildDailySchedule } from '../domain/schedule-engine.js';
import { dom } from './dom-refs.js';
import { hasAndroidBridge } from '../platform/android-native.js';
import { syncAndroidSurfacePreferences } from '../platform/android-bridge.js';
import { firedAlarmKeys } from '../platform/alarm-wakelock.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers } from './custom-select.js';
import { closeHelpManual } from './help-manual.js';
import { getRenderMinuteKey, flushHomeRenderIfDirty } from './home-renderer.js';
import { lastSyncedScheduleKey, unifiedEditorAnchorType, closeUnifiedBlockEditor, renderUnifiedScheduleTab } from './schedule-editor.js';

const SETTINGS_TAB_TITLES = {
  id: {
    schedule: 'Jadwal Harian',
    hifz: 'Pengaturan Hafalan',
    prayer: 'Ibadah',
    system: 'Sistem & Tampilan'
  },
  en: {
    schedule: 'Daily Schedule',
    hifz: 'Hifz Settings',
    prayer: 'Worship',
    system: 'System & Display'
  }
};

export let toastTimeout = null;

let lastSurahDropdownLang = null;

let lastHifzCorpusCacheKey = '';

let lastQuarterSlotCacheKey = '';

let lastPriorJuzCacheKey = '';

let settingsDrawerUiCallbacks = {
  onSyncBottomNavPill: () => {}
};

export function setSettingsDrawerUiCallbacks(cbs) {
  settingsDrawerUiCallbacks = { ...settingsDrawerUiCallbacks, ...(cbs || {}) };
}

export function populateSurahDropdown(langOverride = null) {
  const lang = normalizeLang(langOverride || (store.getState() && store.getState().language));
  const isEn = lang === 'en';
  const langChanged = lastSurahDropdownLang !== lang;
  [dom.selSabaqSurah, dom.selSabaqEndSurah].forEach((select) => {
    if (!select) return;
    const existingOpts = select.options ? Array.from(select.options) : [];
    if (existingOpts.length > 0 && !langChanged) return;
    if (existingOpts.length === 114 && langChanged) {
      SURAHS_114.forEach((s, idx) => {
        existingOpts[idx].textContent = isEn
          ? `${s.n}. ${s.name} (${s.ayahs} ${s.ayahs === 1 ? 'Ayah' : 'Ayahs'} · page ${s.page})`
          : `${s.n}. ${s.name} (${s.ayahs} Ayat · halaman ${s.page})`;
      });
      return;
    }
    // [PERF-BATCH-SURAH-OPTIONS] Build all 114 surah options inside 1 DocumentFragment.
    const frag = document.createDocumentFragment();
    SURAHS_114.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = String(s.n);
      opt.textContent = isEn
        ? `${s.n}. ${s.name} (${s.ayahs} ${s.ayahs === 1 ? 'Ayah' : 'Ayahs'} · page ${s.page})`
        : `${s.n}. ${s.name} (${s.ayahs} Ayat · halaman ${s.page})`;
      frag.appendChild(opt);
    });
    if (typeof select.replaceChildren === 'function') {
      select.replaceChildren(frag);
    } else {
      select.innerHTML = '';
      select.appendChild(frag);
    }
  });
  lastSurahDropdownLang = lang;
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
  if (dom.settingsModalTitle) {
    const lang = normalizeLang(store.getState() && store.getState().language);
    const titleDict = SETTINGS_TAB_TITLES[lang] || SETTINGS_TAB_TITLES.id;
    dom.settingsModalTitle.textContent = titleDict[uiState.activeSettingsCategory] || titleDict.schedule;
  }
  const panels = (dom.protocolCatPanels && dom.protocolCatPanels.length)
    ? dom.protocolCatPanels
    : document.querySelectorAll('.protocol-cat-panel');
  panels.forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.catPanel !== uiState.activeSettingsCategory);
  });
  if (resetScroll && dom.drawerScrollBody) dom.drawerScrollBody.scrollTop = 0;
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

function formatManzilCardPagesHeader(fullPages, partialSpans, lang = 'id') {
  const isEn = lang === 'en';
  const full = Array.from(new Set((fullPages || []).map(Number).filter((pg) => Number.isFinite(pg) && pg >= 1))).sort((a, b) => a - b);
  const partialPages = Array.from(new Set((partialSpans || []).map((ps) => Number(ps && ps.page)).filter((pg) => Number.isFinite(pg) && pg >= 1))).sort((a, b) => a - b);
  if (isEn) {
    if (full.length && partialPages.length) {
      return `PAGES ${groupPageRuns(full)} + PARTIAL ${groupPageRuns(partialPages)} (${full.length} ${full.length === 1 ? 'PG.' : 'PGS.'} + ${partialPages.length} PARTIAL)`;
    }
    if (full.length) {
      return `${full.length === 1 ? 'PAGE' : 'PAGES'} ${groupPageRuns(full)} (${full.length} ${full.length === 1 ? 'PAGE' : 'PAGES'})`;
    }
    if (partialPages.length) {
      return `PARTIAL ${partialPages.length === 1 ? 'PAGE' : 'PAGES'} ${groupPageRuns(partialPages)} (${partialPages.length} PARTIAL)`;
    }
    return '—';
  }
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

function commitCorpusListFrag(frag) {
  if (!dom.hifzCorpusListBox) return;
  if (typeof dom.hifzCorpusListBox.replaceChildren === 'function') {
    dom.hifzCorpusListBox.replaceChildren(frag);
  } else {
    dom.hifzCorpusListBox.innerHTML = '';
    dom.hifzCorpusListBox.appendChild(frag);
  }
}

export function syncTimerAlarmDesc(langOverride = null) {
  if (!dom.timerAlarmDesc) return;
  const lang = normalizeLang(langOverride || (store.getState() && store.getState().language));
  dom.timerAlarmDesc.textContent = t(lang, hasAndroidBridge() ? 'sys.alarmDesc' : 'sys.alarmDescWeb');
}

export function renderHifzCorpusList(schedule, precomputedLvCtx = null) {
  if (!dom.hifzCorpusListBox || !dom.btnShowSabqiList || !dom.btnShowManzilList) return false;
  const state = store.getState();
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  dom.btnShowSabqiList.classList.toggle('selected', uiState.activeHifzListTab === 'sabqi');
  dom.btnShowManzilList.classList.toggle('selected', uiState.activeHifzListTab === 'manzil');
  const manzilCycleSec = document.getElementById('manzilCycleSection');
  if (manzilCycleSec) {
    manzilCycleSec.classList.toggle('hidden', !Boolean(state && state.hifzEnabled) || uiState.activeHifzListTab !== 'manzil');
  }

  const p = (schedule && schedule.hifz && schedule.hifz.phase) || resolveAutoHifzPhase(state);
  const hintEl = dom.hifzCorpusHint;
  const memUnitsSig = Array.isArray(state && state.memorizedUnits)
    ? state.memorizedUnits.map((u) => `${u.kind}:${u.status}:${u.sabqiPasses}:${u.startLineIdx ?? u.startCum}-${u.endLineIdx ?? u.endCum}:${u.unitMode || ''}`).join(';')
    : '';
  const tr = (state && state.targetRange) || {};
  const trSig = `${tr.targetJuz || 0}:${tr.startPage || 1}-${tr.endPage || 604}:${tr.startSurah || 1}:${tr.startAyah || 1}-${tr.endSurah || 114}:${tr.endAyah || 6}`;

  if (uiState.activeHifzListTab === 'sabqi') {
    if (hintEl) hintEl.textContent = isEn ? "Today's Sabqi: items 1–7." : 'Sabqi hari ini: nomor 1-7.';
    const sabqiKey = `sabqi|${lang}|${trSig}|${memUnitsSig}`;
    if (sabqiKey === lastHifzCorpusCacheKey && dom.hifzCorpusListBox.children.length > 0) return false;

    const list = getSabqiUnits(state);
    const sabqiFrag = document.createDocumentFragment();
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'field-hint';
      empty.style.marginTop = '0';
      empty.textContent = isEn
        ? 'No 7-day Sabqi yet. Complete Sabaq today to start filling items 1–7.'
        : 'Belum ada Sabqi 7 hari. Selesaikan Sabaq hari ini untuk mulai mengisi daftar 1–7.';
      sabqiFrag.appendChild(empty);
      commitCorpusListFrag(sabqiFrag);
      lastHifzCorpusCacheKey = sabqiKey;
      return true;
    }

    //! [PERF-CORPUS-FRAGMENT] Batch .hv-row insertions into a single DocumentFragment append.
    list.forEach((item, idx) => {
      const pg = getSabqiUnitPageSpan(item).startPage;
      const juzNo = getJuzNumberForPage(pg);
      const ageDays = Math.max(0, Math.min(6, Math.round(Number(item.sabqiPasses) || 0)));
      const div = document.createElement('div');
      div.className = 'hv-row' + (idx === list.length - 1 ? ' is-current-hv' : '');
      const dayLbl = isEn ? 'DAY' : 'HARI';
      const latestTag = idx === list.length - 1 ? (isEn ? ' · LATEST' : ' · TERBARU') : '';
      const pgLbl = isEn ? 'PAGE' : 'HALAMAN';
      div.innerHTML = `<div class="hv-row-top"><span>SABQI #${idx + 1} · ${dayLbl} ${ageDays + 1}/7${latestTag}</span><span>JUZ ${juzNo} · ${pgLbl} ${pg}</span></div><div class="hv-span-list"><div class="hv-span-row"><div class="hv-span-ayah">${escapeHtml(formatMemorizedUnitShort(item, true, lang))}</div></div></div>`;
      sabqiFrag.appendChild(div);
    });
    commitCorpusListFrag(sabqiFrag);
    lastHifzCorpusCacheKey = sabqiKey;
    return true;
  }

  // [FIX-MANZIL-CARD-SPANS] Bangun kartu Manzil memakai buildLineGroupSpans(...) agar halaman penuh + parsial
  // yang bersambung otomatis tergabung dan tiap segmen terpisah dirender pada sub-barisnya sendiri tanpa panah "→" lintas celah.
  const priorSig = Array.isArray(state && state.priorJuzList) ? state.priorJuzList.join(',') : '';
  const todayPagesArr = (schedule && schedule.hifz && schedule.hifz.manzilSlice && schedule.hifz.manzilSlice.pages) || [];
  const hvFirstJuz = (schedule && schedule.hifz && schedule.hifz.hvRange && schedule.hifz.hvRange.firstJuz) || '';
  const dispDay = (schedule && schedule.hifz && schedule.hifz.displayDay) || 1;
  const manzilKey = `manzil|${lang}|${p}|${getActiveLVPace(state)}|${Boolean(state.lvMaghribEnabled)}|${hvPace(state)}|${Boolean(state.HighVolumeMaghribOn)}|${dispDay}|${hvFirstJuz}|${todayPagesArr.join(',')}|${priorSig}|${trSig}|${memUnitsSig}`;

  if (p === 'low') {
    const lvCtx = precomputedLvCtx || getLVManzilContext(state, lang);
    const pace = getActiveLVPace(state);
    if (hintEl) {
      hintEl.textContent = lvCtx.pool.length === 0
        ? (isEn
            ? 'Manzil List (< 7 Juz): no pages yet. Pages enter Manzil after passing 7 days of Sabqi or after selecting Previously Memorized Juz.'
            : 'Daftar Manzil (< 7 Juz): belum ada halaman. Halaman masuk Manzil setelah lulus Sabqi 7 hari atau setelah mengisi Juz Hafalan Lama.')
        : (isEn
            ? `Manzil List < 7 Juz (${pace} pages/day): cycling ${lvCtx.pool.length} ${lvCtx.pool.length === 1 ? 'page' : 'pages'} graduated from 7-day Sabqi & Previously Memorized Juz.`
            : `Daftar Manzil < 7 Juz (${pace} halaman/hari): memutar ${lvCtx.pool.length} halaman lulus Sabqi 7 hari & Juz Hafalan Lama.`);
    }
    if (manzilKey === lastHifzCorpusCacheKey && dom.hifzCorpusListBox.children.length > 0) return false;

    const lvFrag = document.createDocumentFragment();
    if (lvCtx.pool.length === 0) {
      const emptyPartials = (lvCtx.partials && lvCtx.partials.length) ? lvCtx.partials : (lvCtx.partial ? [lvCtx.partial] : []);
      if (emptyPartials.length) {
        const spans = buildLineGroupSpans([], emptyPartials, lang);
        const juzList = collectDistinctJuzFromSpans(spans);
        const juzHeader = formatManzilCardJuzHeader(juzList);
        const pagesHeader = formatManzilCardPagesHeader([], emptyPartials, lang);
        const div = document.createElement('div');
        div.className = 'hv-row is-current-hv';
        div.innerHTML = `<div class="hv-row-top"><span>${isEn ? 'DAY' : 'HARI'} 1/1 · ${escapeHtml(juzHeader)} · ${isEn ? 'PARTIAL' : 'PARSIAL'}</span><span>${escapeHtml(pagesHeader)}</span></div>${buildManzilCardSpansHtml(spans, juzList.length > 1)}`;
        lvFrag.appendChild(div);
      } else {
        const empty = document.createElement('div');
        empty.className = 'field-hint';
        empty.style.marginTop = '0';
        empty.textContent = isEn
          ? 'No pages in Manzil (< 7 Juz) yet. Select Previously Memorized Juz above or complete 7 days of Sabqi.'
          : 'Belum ada halaman di daftar Manzil (< 7 Juz). Isi Juz Hafalan Lama di atas atau selesaikan 7 hari Sabqi.';
        lvFrag.appendChild(empty);
      }
      commitCorpusListFrag(lvFrag);
      lastHifzCorpusCacheKey = manzilKey;
      return true;
    }

    const totalDays = Math.max(1, Math.ceil(lvCtx.pool.length / pace));
    const todayPages = new Set(todayPagesArr);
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
      const chunk = lvCtx.pool.slice(dIdx * pace, (dIdx + 1) * pace);
      if (!chunk.length) continue;
      const isToday = chunk.some((pg) => todayPages.has(pg)) && (dIdx + 1 === dispDay);
      const chunkPartials = unlistedPs.filter((ps) => chunk.includes(attachOf(ps.page)));
      const spans = buildLineGroupSpans(chunk, chunkPartials, lang);
      const juzList = collectDistinctJuzFromSpans(spans);
      const juzSpan = formatManzilCardJuzHeader(juzList);
      const pagesHeader = formatManzilCardPagesHeader(chunk, chunkPartials, lang);
      const div = document.createElement('div');
      div.className = `hv-row${isToday ? ' is-current-hv' : ''}`;
      div.innerHTML = `<div class="hv-row-top"><span>${isEn ? 'DAY' : 'HARI'} ${dIdx + 1}/${totalDays} · ${escapeHtml(juzSpan)}${isToday ? (isEn ? ' · TODAY' : ' · HARI INI') : ''}</span><span>${escapeHtml(pagesHeader)}</span></div>${buildManzilCardSpansHtml(spans, juzList.length > 1)}`;
      lvFrag.appendChild(div);
    }
    commitCorpusListFrag(lvFrag);
    lastHifzCorpusCacheKey = manzilKey;
    return true;
  }

  if (hintEl) {
    hintEl.textContent = isEn
      ? 'Manzil List (> 7 Juz): cycling through memorized juz.'
      : 'Daftar Manzil (> 7 Juz): mengulang juz yang sudah hafal.';
  }
  if (manzilKey === lastHifzCorpusCacheKey && dom.hifzCorpusListBox.children.length > 0) return false;

  const hvc = getHVContext(state, lang);
  const roster = getHighVolumeMemorizedJuzList(hvc.fullPages, hvc.partial, hvc.priorList, hvc.targetRange, lang);
  const hvFrag = document.createDocumentFragment();
  if (roster.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'field-hint';
    empty.style.marginTop = '0';
    empty.textContent = isEn
      ? 'No Juz graduated to Manzil yet. Complete Sabaq & 7-day Sabqi or select Previously Memorized Juz.'
      : 'Belum ada Juz yang lulus ke Manzil. Selesaikan Sabaq & Sabqi 7 hari atau isi Juz Hafalan Lama.';
    hvFrag.appendChild(empty);
    commitCorpusListFrag(hvFrag);
    lastHifzCorpusCacheKey = manzilKey;
    return true;
  }
  const pace = hvPace(state);
  const curIdx = Math.max(0, roster.findIndex((j) => j.juz === hvFirstJuz));
  const activeSet = new Set();
  if (hvFirstJuz) {
    activeSet.add(roster[curIdx].juz);
    if (pace === 2 && roster.length >= 2) activeSet.add(roster[(curIdx + 1) % roster.length].juz);
  }
  roster.forEach((item) => {
    const isToday = activeSet.has(item.juz);
    const ps = (Array.isArray(item.partialSpans) && item.partialSpans.length) ? item.partialSpans : (item.partialSpan ? [item.partialSpan] : []);
    const fullPages = Array.isArray(item.fullPagesList) ? item.fullPagesList : [];
    const spans = buildLineGroupSpans(fullPages, ps, lang);
    const pagesHeader = formatManzilCardPagesHeader(fullPages, ps, lang);
    const overrideAyahText = (!item.isPartial && spans.length === 1) ? `${item.start} → ${item.end}` : null;
    const div = document.createElement('div');
    div.className = `hv-row${isToday ? ' is-current-hv' : ''}`;
    div.innerHTML = `<div class="hv-row-top"><span>JUZ ${item.juz}${item.isPartial ? (isEn ? ' · PARTIAL' : ' · PARSIAL') : ''}${isToday ? (isEn ? ' · TODAY' : ' · HARI INI') : ''}</span><span>${escapeHtml(pagesHeader)}</span></div>${buildManzilCardSpansHtml(spans, false, overrideAyahText)}`;
    hvFrag.appendChild(div);
  });
  commitCorpusListFrag(hvFrag);
  lastHifzCorpusCacheKey = manzilKey;
  return true;
}

export function refreshHifzCorpusTab() {
  const state = store.getState();
  if (!state || !state.hifzEnabled) {
    syncSettingsDrawerUI({ activeOnly: true });
    return;
  }
  const now = new Date();
  const schedule = {
    prayerTimes: getActivePrayerTimes(state, now),
    hifz: getHifzPrescription(state, now, 0, false)
  };
  renderHifzCorpusList(schedule);
}

// [PERF-IDLE-PREWARM-CORPUS] Prewarm Hifz corpus list once during idle when Hifz mode is enabled.
export function prewarmHifzCorpusIfIdle() {
  const state = store.getState();
  if (!state || !state.hifzEnabled || !dom.hifzCorpusListBox || dom.hifzCorpusListBox.children.length > 0) return;
  const now = new Date();
  const schedule = {
    prayerTimes: getActivePrayerTimes(state, now),
    hifz: getHifzPrescription(state, now, 0, false)
  };
  renderHifzCorpusList(schedule);
}

export function syncSettingsDrawerUI(opts = {}) {
  //! [PERF-SKIP-HIDDEN-SETTINGS] Only mark panels dirty when #settingsOverlay is closed unless opts.force === true.
  if (dom.settingsOverlay && dom.settingsOverlay.classList.contains('hidden') && !(opts && opts.force === true)) {
    uiStore.markSettingsPanelsDirty();
    return;
  }
  const state = store.getState();
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  const activeOnly = Boolean(opts && opts.activeOnly);
  const now = new Date();
  if (!activeOnly) uiStore.markSettingsPanelsDirty();

  const targetCat = uiState.activeSettingsCategory;
  const scheduleKeyNow = `${getRenderMinuteKey(now)}|${uiState.selectedScheduleDay}|${lang}|${tf}`;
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
  const isHifzActive = Boolean(state && state.hifzEnabled);

  let schedule = null;
  if (needSchedule && uiState.selectedScheduleDay === now.getDay()) {
    schedule = buildDailySchedule(state, now);
  } else if (needHifz || (needPrayer && isHifzActive)) {
    const prayerTimes = getActivePrayerTimes(state, now);
    schedule = {
      prayerTimes,
      hifz: getHifzPrescription(state, now, 0, false)
    };
  } else if (needPrayer) {
    // [PERF-LIGHT-PRAYER-TAB] Avoid full Hifz prescription computation when opening Worship tab in Reading Mode.
    const prayerTimes = getActivePrayerTimes(state, now);
    schedule = {
      prayerTimes,
      hifz: getDawnHifzWindow(state, prayerTimes)
    };
  }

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
      hifzModeBtn.textContent = isEn
        ? (isHifzActive ? 'HIFZ MODE' : 'READING MODE')
        : (isHifzActive ? 'MODE HAFALAN' : 'MODE BACAAN');
    }
    if (sabaqAccTitle) {
      sabaqAccTitle.textContent = isEn
        ? (isHifzActive ? 'New Memorization (Sabaq)' : 'Reading Target')
        : (isHifzActive ? 'Hafalan Baru (Sabaq)' : 'Target Bacaan');
    }
    if (lblSabaqTargetJuz) {
      lblSabaqTargetJuz.textContent = isEn
        ? (isHifzActive ? 'Memorization scope' : 'Reading scope')
        : (isHifzActive ? 'Cakupan hafalan' : 'Cakupan bacaan');
    }

    if (dom.selSabaqTargetJuz) dom.selSabaqTargetJuz.value = String(tr.targetJuz);
    if (dom.inpSabaqRangeStart && document.activeElement !== dom.inpSabaqRangeStart) dom.inpSabaqRangeStart.value = String(tr.startPage);
    if (dom.inpSabaqRangeEnd && document.activeElement !== dom.inpSabaqRangeEnd) dom.inpSabaqRangeEnd.value = String(tr.endPage);
    const lvCtx = getLVManzilContext(state, lang);
    const memorizedPageCount = getMemorizedPageSet(tr, lvCtx.gradFullPages, lvCtx.priorList).size;
    const progPages = Math.min(141, memorizedPageCount);

    if (dom.autoPhaseBadge) {
      dom.autoPhaseBadge.textContent = isEn
        ? (p === 'high' ? 'AUTO · MEMORIZATION > 7 JUZ' : 'AUTO · MEMORIZATION < 7 JUZ')
        : (p === 'high' ? 'OTOMATIS · HAFALAN > 7 JUZ' : 'OTOMATIS · HAFALAN < 7 JUZ');
    }
    if (dom.autoPhaseProgressText) {
      dom.autoPhaseProgressText.textContent = isEn
        ? (p === 'high' ? `${memorizedPageCount} PAGES MEMORIZED` : `${progPages} / 141 PAGES GRADUATED`)
        : (p === 'high' ? `${memorizedPageCount} HALAMAN HAFALAN` : `${progPages} / 141 HALAMAN LULUS`);
    }
    if (typeof syncPriorJuzCheckboxesUI === 'function') syncPriorJuzCheckboxesUI();

    if (dom.sabaqDropdownSummary) {
      const modeLabels = isEn
        ? {
            quarter_page: '1/4 Pg.',
            half_page: '1/2 Pg.',
            one_page: '1 Pg.',
            multi_page: `${s.pagesPerDay} ${s.pagesPerDay === 1 ? 'Pg.' : 'Pgs.'}`,
            ayah: `${s.ayahsPerDay} ${s.ayahsPerDay === 1 ? 'Ayah' : 'Ayahs'}`
          }
        : {
            quarter_page: '1/4 Hal.',
            half_page: '1/2 Hal.',
            one_page: '1 Hal.',
            multi_page: `${s.pagesPerDay} Hal.`,
            ayah: `${s.ayahsPerDay} Ayat`
          };
      const posLabel = s.sabaqCompleted
        ? 'Khatam'
        : (s.targetCompleted
            ? (isEn ? 'Target done' : 'Target selesai')
            : (s.mode === 'ayah'
                ? `${getSurahByNumber(s.surahNum).name} ${s.surahNum}:${s.startAyah}`
                : `${isEn ? 'Pg.' : 'Hal.'} ${s.currentPage}`));
      const scopeLabel = tr.targetJuz > 0 ? `Juz ${tr.targetJuz} · ` : '';
      const frozenTag = (isHifzActive && state.sabaqFrozen) ? (isEn ? ' · Paused' : ' · Ditahan') : '';
      dom.sabaqDropdownSummary.textContent = `${scopeLabel}${modeLabels[s.mode] || 'Sabaq'} · ${posLabel}${frozenTag}`;
    }
    if (dom.manzilDropdownSummary) {
      const paceLabel = p === 'high'
        ? `${hvPace(state)} ${isEn ? 'Juz/Day' : 'Juz/Hari'}`
        : `${getActiveLVPace(state)} ${isEn ? 'Pgs/Day' : 'Hal/Hari'}`;
      dom.manzilDropdownSummary.textContent = isHifzActive
        ? `${catShort} · ${isEn ? 'Day' : 'Hari'} ${schedule.hifz.displayDay}/${schedule.hifz.maxDays} · ${paceLabel}`
        : (isEn ? 'Disabled · Reading Mode' : 'Nonaktif · Mode Bacaan');
    }

    dom.phaseDescHint.textContent = isEn
      ? (p === 'high'
          ? 'Memorization > 7 Juz: review old memorization (Manzil) 1 or 2 Juz/day + last 1–7 days (Sabqi) + new memorization (Sabaq).'
          : `Memorization < 7 Juz: review old memorization (Manzil) ${getActiveLVPace(state)} pages/day + last 1–7 days (Sabqi) + new memorization (Sabaq).`)
      : (p === 'high'
          ? 'Hafalan > 7 Juz: muraja\'ah hafalan lama (Manzil) 1 atau 2 Juz/hari + hafalan 1–7 hari terakhir (Sabqi) + hafalan baru (Sabaq).'
          : `Hafalan < 7 Juz: muraja'ah hafalan lama (Manzil) ${getActiveLVPace(state)} halaman/hari + hafalan 1–7 hari terakhir (Sabqi) + hafalan baru (Sabaq).`);

    if (hifzCorpusSec) {
      hifzCorpusSec.classList.toggle('is-section-disabled', !isHifzActive);
      hifzCorpusSec.classList.toggle('hidden', !isHifzActive);
    }
    dom.btnShowSabqiList.disabled = !isHifzActive;
    dom.btnShowManzilList.disabled = !isHifzActive;
    if (isHifzActive) {
      renderHifzCorpusList(schedule, lvCtx);
    } else {
      lastHifzCorpusCacheKey = '';
      const manzilCycleSec = document.getElementById('manzilCycleSection');
      if (manzilCycleSec) manzilCycleSec.classList.add('hidden');
      dom.hifzCorpusListBox.innerHTML = `<div class="field-hint" style="margin-top:0;">${isEn ? 'Sabqi &amp; Manzil lists are disabled in Reading Mode.' : 'Daftar Sabqi &amp; Manzil nonaktif pada Mode Bacaan.'}</div>`;
      if (dom.hifzCorpusHint) {
        dom.hifzCorpusHint.textContent = isEn
          ? 'Enable Hifz Mode above to view Sabqi & Manzil lists.'
          : 'Aktifkan Mode Hafalan di atas untuk membuka daftar Sabqi & Manzil.';
      }
    }

    if (p === 'high') {
      const hvc = getHVContext(state, lang);
      const r = getHighVolumeDailyRange(state.phaseDay, state.HighVolumeJuzPerDay, hvc.fullPages, getManzilJuzCursor(state), hvc.partial, 0, hvc.priorList, hvc.targetRange, lang);
      if (document.activeElement !== dom.settingsPhaseDayInput) dom.settingsPhaseDayInput.value = String(r.cycleDay);
      dom.settingsPhaseDayMax.textContent = isEn ? `/ ${r.cycleTotal} (cycle)` : `/ ${r.cycleTotal} (putaran)`;
    } else {
      if (document.activeElement !== dom.settingsPhaseDayInput) dom.settingsPhaseDayInput.value = String(schedule.hifz.displayDay);
      dom.settingsPhaseDayMax.textContent = `/ ${schedule.hifz.maxDays}`;
    }

    populateSurahDropdown(lang);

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
      const nextQSlotKey = `${s.currentPage}|${lang}`;
      if (qSelEl && qSelEl.options && nextQSlotKey !== lastQuarterSlotCacheKey) {
        Array.from(qSelEl.options).forEach((opt, idx) => {
          const div = getPageDivisionLineRange(s.currentPage, 'quarter_page', idx);
          opt.textContent = formatBarisSpanText(div.startLine, div.endLine, lang);
        });
        lastQuarterSlotCacheKey = nextQSlotKey;
      }
      dom.sabaqMultiPageRow.classList.toggle('hidden', s.mode !== 'multi_page');
      if (s.mode === 'multi_page' && document.activeElement !== dom.inpSabaqPagesPerDay) dom.inpSabaqPagesPerDay.value = String(s.pagesPerDay);
      document.querySelectorAll('#sabaqHalfSlotRow .sslot-opt').forEach((btn) => btn.classList.toggle('selected', Number(btn.getAttribute('data-sslot')) === s.subSlot));
    }

    const sundayRowEl = dom.toggleSundaySabaqBtn && dom.toggleSundaySabaqBtn.parentElement;
    if (sundayRowEl) sundayRowEl.classList.toggle('hidden', !isHifzActive);
    dom.toggleSundaySabaqBtn.disabled = !isHifzActive;
    dom.toggleSundaySabaqBtn.classList.toggle('selected', isHifzActive && s.sundayNewSabaq);
    dom.toggleSundaySabaqBtn.textContent = isEn
      ? (!isHifzActive
          ? 'SUNDAY: DAILY READING ON'
          : (s.sundayNewSabaq ? 'SUNDAY: NEW SABAQ ON' : 'SUNDAY: AUDIT ONLY'))
      : (!isHifzActive
          ? 'MINGGU: BACAAN HARIAN AKTIF'
          : (s.sundayNewSabaq ? 'MINGGU: SABAQ BARU AKTIF' : 'MINGGU: EVALUASI SAJA'));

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
      dom.sabaqFreezeToggleBtn.textContent = isEn
        ? (!isHifzActive
            ? 'PAUSE MEMORIZATION (DISABLED)'
            : (isSabaqFrozen ? 'NEW MEMORIZATION PAUSED' : 'ADD NEW MEMORIZATION'))
        : (!isHifzActive
            ? 'STOP HAFALAN (NONAKTIF)'
            : (isSabaqFrozen ? 'TAHAN HAFALAN BARU' : 'TAMBAH HAFALAN BARU'));
      dom.sabaqFreezeToggleBtn.setAttribute('aria-pressed', (isHifzActive && !isSabaqFrozen) ? 'true' : 'false');
    }
    const failSubject = (effSetManzilFail && effSetSabqiFail)
      ? (isEn ? 'Manzil and Sabqi' : 'Manzil dan Sabqi')
      : (effSetManzilFail ? 'Manzil' : 'Sabqi');
    dom.sabaqProgressHint.textContent = !isHifzActive
      ? (isEn ? 'Not available in Reading Mode.' : 'Tidak tersedia pada Mode Bacaan.')
      : (lockedByDawnFail
          ? (isEn
              ? `PAUSED TODAY: ${failSubject} not fluent (repeats tomorrow). Use Undo Last Action on Home if tapped by mistake.`
              : `DIHENTIKAN HARI INI: ${failSubject} belum lancar (diulang besok). Gunakan Batalkan Aksi Terakhir di Beranda jika salah ketuk.`)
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
      dom.lvMaghribToggle.textContent = isEn ? 'MAGHRIB MANZIL' : 'MANZIL MAGHRIB';
      dom.lvSlotHint.textContent = isEn
        ? (lvMagOn ? `Splits ${lvPace} pages across Fajr & Maghrib.` : 'Fajr: 10-page Manzil.')
        : (lvMagOn ? `Membagi ${lvPace} halaman pada Subuh & Maghrib.` : 'Subuh: Manzil 10 halaman.');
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
      dom.hvMaghribToggle.textContent = isEn ? 'MAGHRIB MANZIL' : 'MANZIL MAGHRIB';
      dom.hvSlotHint.textContent = isEn
        ? (pace === 2
            ? '2 Juz split across Fajr and Maghrib.'
            : (maghribOn ? 'Splits 1 Juz across Fajr & Maghrib.' : 'Fajr: 1 Juz.'))
        : (pace === 2
            ? '2 Juz dibagi pada Subuh dan Maghrib.'
            : (maghribOn ? 'Membagi 1 Juz pada Subuh & Maghrib.' : 'Subuh: 1 Juz.'));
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
    dom.dispSubuh.textContent = formatDisplayTime(activePT.subuh, tf);
    dom.dispDzuhur.textContent = formatDisplayTime(activePT.dzuhur, tf);
    dom.dispAshar.textContent = formatDisplayTime(activePT.ashar, tf);
    dom.dispMaghrib.textContent = formatDisplayTime(activePT.maghrib, tf);
    dom.dispIsya.textContent = formatDisplayTime(activePT.isya, tf);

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
      const dispLocLabel = formatGpsLabelDisplay(loc.label || 'Tersimpan', lang);
      dom.gpsCoordsText.textContent = `Status: ${dispLocLabel} · UTC${tzVal >= 0 ? '+' : ''}${tzVal} · Offline`;
    }

    const dawnModeLabel = isEn
      ? (isHifzActive ? 'Fajr Memorization' : 'Fajr Reading')
      : (isHifzActive ? 'Hafalan Subuh' : 'Bacaan Subuh');
    const hasMaghribManzilHint = isHifzActive && Boolean(schedule.hifz.maghribPart);
    const rawOff = Number(state.subuhOffsetMins);
    const curOff = Number.isFinite(rawOff) ? rawOff : 15;
    const dispDawnStart = formatDisplayTime(schedule.hifz.windowStart, tf);
    if (isEn) {
      const minUnit = curOff === 1 ? 'min' : 'mins';
      dom.prayerTimingHint.textContent = hasMaghribManzilHint
        ? `${dawnModeLabel} starts at ${dispDawnStart} (Fajr +${curOff} ${minUnit}). Dhuhr & Maghrib Manzil adjust automatically.`
        : `${dawnModeLabel} starts at ${dispDawnStart} (Fajr +${curOff} ${minUnit}). Prayer-anchored activities adjust automatically.`;
    } else {
      dom.prayerTimingHint.textContent = hasMaghribManzilHint
        ? `${dawnModeLabel} mulai pukul ${dispDawnStart} (Subuh +${curOff} menit). Dzuhur & Manzil Maghrib mengikuti otomatis.`
        : `${dawnModeLabel} mulai pukul ${dispDawnStart} (Subuh +${curOff} menit). Aktivitas yang mengikuti waktu shalat menyesuaikan otomatis.`;
    }

    const activePresets = normalizeIbadahPresets(state && state.ibadahPresets);
    const presetBtnPairs = [
      ['prayer_5', dom.toggleIbadahPrayer5Btn],
      ['tahajjud', dom.toggleIbadahTahajjudBtn],
      ['dzikir_pagi', dom.toggleIbadahDzikirPagiBtn],
      ['dhuha', dom.toggleIbadahDhuhaBtn],
      ['rawatib', dom.toggleIbadahRawatibBtn],
      ['dzikir_petang', dom.toggleIbadahDzikirPetangBtn],
      ['puasa_senin_kamis', dom.toggleIbadahPuasaBtn]
    ];
    presetBtnPairs.forEach(([pid, btnEl]) => {
      if (!btnEl) return;
      const isOn = Boolean(activePresets[pid]);
      btnEl.classList.toggle('selected', isOn);
      btnEl.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    });

    const subuhMins = toMinutes(activePT.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh);
    const asharMins = toMinutes(activePT.ashar || DEFAULT_MANUAL_PRAYER_TIMES.ashar);
    const dispTahajjud = formatDisplayTime(minutesToHHMM(Math.max(0, subuhMins - 45)), tf);
    const dispDzPagi = formatDisplayTime(minutesToHHMM(Math.min(1425, subuhMins + 25)), tf);
    const dispDhuha = formatDisplayTime('08:30', tf);
    const dispDzPetang = formatDisplayTime(minutesToHHMM(Math.min(1425, asharMins + 15)), tf);
    const dispFajr = formatDisplayTime(activePT.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh, tf);
    const dispMaghrib = formatDisplayTime(activePT.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib, tf);

    if (dom.subIbadahTahajjud) {
      dom.subIbadahTahajjud.textContent = isEn
        ? `Before Fajr −45 mins (${dispTahajjud}) · 30 mins`
        : `Sebelum Subuh −45 menit (${dispTahajjud}) · 30 menit`;
    }
    if (dom.subIbadahDzikirPagi) {
      dom.subIbadahDzikirPagi.textContent = isEn
        ? `After Fajr +25 mins (${dispDzPagi}) · 15 mins`
        : `Setelah Subuh +25 menit (${dispDzPagi}) · 15 menit`;
    }
    if (dom.subIbadahDhuha) {
      dom.subIbadahDhuha.textContent = isEn
        ? `Morning ${dispDhuha} · 15 mins`
        : `Pagi ${dispDhuha} · 15 menit`;
    }
    if (dom.subIbadahRawatib) {
      dom.subIbadahRawatib.textContent = isEn
        ? `Daily counter (0–8)`
        : `Hitung harian (0–8)`;
    }
    if (dom.subIbadahDzikirPetang) {
      dom.subIbadahDzikirPetang.textContent = isEn
        ? `After Asr +15 mins (${dispDzPetang}) · 15 mins`
        : `Setelah Ashar +15 menit (${dispDzPetang}) · 15 menit`;
    }
    if (dom.subIbadahPuasa) {
      dom.subIbadahPuasa.textContent = isEn
        ? `Mon & Thu only · ${dispFajr}–${dispMaghrib}`
        : `Khusus Senin & Kamis · ${dispFajr}–${dispMaghrib}`;
    }

    uiState.dirtySettingsPanels.prayer = false;
  }

  if (needSchedule) {
    renderUnifiedScheduleTab(
      uiState.selectedScheduleDay === now.getDay() ? schedule : null,
      { skipSelectSync: true, resetScroll: Boolean(opts && opts.resetScroll) }
    );
  }

  if (needSystem) {
    if (dom.languageSelect) dom.languageSelect.value = state.language === 'en' ? 'en' : 'id';
    if (dom.timeFormatSelect) dom.timeFormatSelect.value = tf;
    if (dom.themePreferenceSelect) dom.themePreferenceSelect.value = state.themePreference || 'system';
    if (dom.tapFeedbackSelect) dom.tapFeedbackSelect.value = state.tapFeedbackMode || 'haptic';
    syncAndroidSurfacePreferences();

    const alarmOn = state.timerAlarmEnabled !== false;
    dom.toggleTimerAlarmBtn.classList.toggle('selected', alarmOn);
    dom.toggleTimerAlarmBtn.setAttribute('aria-pressed', alarmOn ? 'true' : 'false');
    dom.toggleTimerAlarmBtn.textContent = isEn
      ? (alarmOn ? 'ALARM: ON' : 'ALARM: OFF')
      : (alarmOn ? 'ALARM: AKTIF' : 'ALARM: NONAKTIF');
    syncTimerAlarmDesc(lang);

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

    if (dom.advancedSettingsSummary) {
      const evalDisp = formatDisplayTime(bounds.evalStartTime, tf);
      const sleepDisp = formatDisplayTime(bounds.sleepStartTime, tf);
      dom.advancedSettingsSummary.textContent = isEn
        ? (isHifzActive
            ? `${evalDisp}–${sleepDisp} · ${effHifzWinMins}m Fajr`
            : `Sleep ${sleepDisp} · Read ${effReadMins}m`)
        : (isHifzActive
            ? `${evalDisp}–${sleepDisp} · ${effHifzWinMins}m Subuh`
            : `Tidur ${sleepDisp} · Bacaan ${effReadMins}m`);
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
      dom.toggleAdvAutoSubstepsBtn.textContent = isEn
        ? (autoSubstepsOn ? 'FAJR STEP DURATIONS: AUTO' : 'FAJR STEP DURATIONS: MANUAL')
        : (autoSubstepsOn ? 'DURASI LANGKAH FAJAR: OTOMATIS' : 'DURASI LANGKAH FAJAR: MANUAL');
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
      dom.toggleAdvHifzWindowAutoBtn.textContent = isEn
        ? (hifzWinAutoOn ? 'TOTAL HIFZ WINDOW: AUTO' : 'TOTAL HIFZ WINDOW: MANUAL')
        : (hifzWinAutoOn ? 'RENTANG TOTAL HAFALAN: OTOMATIS' : 'RENTANG TOTAL HAFALAN: MANUAL');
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
        dom.storageEngineStatus.textContent = isEn
          ? 'Storage limited or full · Download a backup regularly.'
          : 'Penyimpanan terbatas atau penuh · Unduh cadangan secara berkala.';
      } else {
        const meta = uiState.lastBackupMeta;
        const savedAt = meta && meta.exists && typeof meta.savedAt === 'string' ? meta.savedAt : '';
        if (savedAt) {
          let stamp = savedAt;
          try {
            const dt = new Date(savedAt);
            if (Number.isFinite(dt.getTime())) {
              stamp = dt.toLocaleString(isEn ? 'en-US' : 'id-ID', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit'
              });
            }
          } catch (_) {}
          dom.storageEngineStatus.textContent = isEn
            ? `Saved on this device · Last auto-backup: ${stamp}`
            : `Tersimpan di perangkat · Cadangan otomatis terakhir: ${stamp}`;
        } else {
          dom.storageEngineStatus.textContent = isEn
            ? 'Saved on this device'
            : 'Tersimpan di perangkat';
        }
      }
    }
    uiState.dirtySettingsPanels.system = false;
  }

  if ((needSchedule || needHifz || needPrayer || needSystem) && typeof syncCompactSelects === 'function') {
    const activePanel = activeOnly
      ? ((dom.protocolCatPanelMap && dom.protocolCatPanelMap.get(targetCat)) || document.querySelector(`.protocol-cat-panel[data-cat-panel="${targetCat}"]`))
      : null;
    syncCompactSelects(activePanel);
  }
  if (scrollEl && prevScrollTop > 0 && !(opts && opts.resetScroll)) scrollEl.scrollTop = prevScrollTop;
}

export function applySabqiFreezeToggle(targetState) {
  const prevSt = store.getState();
  const isEn = normalizeLang(prevSt && prevSt.language) === 'en';
  const nowFreeze = new Date();
  const curFreezeSched = buildDailySchedule(prevSt, nowFreeze);
  const hasManzilNow = Boolean(curFreezeSched.hifz && curFreezeSched.hifz.steps && curFreezeSched.hifz.steps[0] && curFreezeSched.hifz.steps[0].hasManzilTarget);
  const hasSabqiNow = Boolean(curFreezeSched.hifz && curFreezeSched.hifz.steps && curFreezeSched.hifz.steps[1] && curFreezeSched.hifz.steps[1].hasSabqiTarget);
  const effManzilFail = Boolean(prevSt.manzilFailedToday) && hasManzilNow;
  const effSabqiFail = Boolean(prevSt.sabqiFailedToday) && hasSabqiNow;
  if (effManzilFail || effSabqiFail) {
    showDrawerToast(isEn
      ? 'LOCKED TODAY BECAUSE MANZIL/SABQI REPEATS TOMORROW'
      : 'TERKUNCI HARI INI KARENA MANZIL/SABQI DIULANG BESOK');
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
  showDrawerToast(isEn
    ? (nextSt.sabaqFrozen ? 'SABAQ PAUSED' : 'SABAQ RESUMED')
    : (nextSt.sabaqFrozen ? 'SABAQ DITAHAN' : 'SABAQ DILANJUTKAN'));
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

export function openSettingsDrawer(initialTab = 'schedule', opts = {}) {
  uiStore.patch({ selectedScheduleDay: new Date().getDay() });
  if (dom.settingsSheetModal && dom.settingsSheetModal.style.transform) dom.settingsSheetModal.style.transform = '';
  if (typeof clearDrawerToast === 'function') clearDrawerToast();
  setSettingsCategory(initialTab, true, { skipNavSync: true, skipLazySync: true });
  dom.settingsOverlay.classList.remove('hidden');
  if (dom.drawerScrollBody) dom.drawerScrollBody.scrollTop = 0;
  if (!(opts && opts.skipNavSync)) settingsDrawerUiCallbacks.onSyncBottomNavPill();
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
    if (typeof syncCustomSelectTriggers === 'function') {
      syncCustomSelectTriggers(dom.selSabaqTargetJuz.parentNode || document);
    }
  }
}

export function openJuzSwitchConfirmModal(curFrontier, nextJuz, sabqiCount) {
  if (!dom.confirmJuzSwitchOverlay) return;
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const curJuz = curFrontier.targetRange.targetJuz;
  pendingJuzSwitch = { prevJuz: curJuz, nextJuz };
  const nextLabel = nextJuz > 0 ? `Juz ${nextJuz}` : (isEn ? 'Whole mushaf' : 'Seluruh mushaf');
  if (curFrontier.targetCompleted && !curFrontier.sabaqCompleted) {
    if (dom.confirmJuzSwitchHeading) {
      dom.confirmJuzSwitchHeading.textContent = isEn
        ? `Juz ${curJuz} Not Yet Graduated to Manzil`
        : `Juz ${curJuz} Belum Lulus ke Manzil`;
    }
    if (dom.confirmJuzSwitchBody) {
      dom.confirmJuzSwitchBody.textContent = isEn
        ? `Target Juz ${curJuz} is finished, but ${sabqiCount} Sabqi ${sabqiCount === 1 ? 'day remains' : 'days remain'} before it enters Manzil automatically. Switching to ${nextLabel} now will clear Juz ${curJuz}'s Sabqi queue.`
        : `Target Juz ${curJuz} sudah selesai, tetapi masih tersisa ${sabqiCount} hari Sabqi sebelum masuk ke Manzil secara otomatis. Jika pindah ke ${nextLabel} sekarang, antrean Sabqi Juz ${curJuz} akan dikosongkan.`;
    }
  } else {
    if (dom.confirmJuzSwitchHeading) {
      dom.confirmJuzSwitchHeading.textContent = isEn ? `Switch from Juz ${curJuz}?` : `Pindah dari Juz ${curJuz}?`;
    }
    if (dom.confirmJuzSwitchBody) {
      dom.confirmJuzSwitchBody.textContent = isEn
        ? `${sabqiCount} active Sabqi ${sabqiCount === 1 ? 'item remains' : 'items remain'} in Juz ${curJuz}. Switching to ${nextLabel} will clear this Juz's Sabqi queue.`
        : `Masih ada ${sabqiCount} item Sabqi aktif pada Juz ${curJuz}. Pindah ke ${nextLabel} akan mengosongkan antrean Sabqi Juz ini.`;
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
  flushHomeRenderIfDirty(new Date());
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

export function formatPriorJuzSummary(rawList, lang = 'id') {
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

export function syncPriorJuzCheckboxesUI() {
  const state = store.getState();
  const lang = normalizeLang(state && state.language);
  const activeList = parsePriorJuzList(state && state.priorJuzList);
  const nextKey = `${activeList.join(',')}|${lang}|${priorJuzCheckboxEls.length}`;
  if (nextKey === lastPriorJuzCacheKey) return;
  lastPriorJuzCacheKey = nextKey;

  const activeSet = new Set(activeList);
  priorJuzCheckboxEls.forEach((cb) => {
    const jNum = Number(cb.value);
    const isChecked = activeSet.has(jNum);
    if (cb.checked !== isChecked) cb.checked = isChecked;
    if (cb.parentElement && cb.parentElement.classList) {
      cb.parentElement.classList.toggle('is-checked', isChecked);
    }
  });
  if (dom.priorJuzDropdownText) {
    dom.priorJuzDropdownText.textContent = formatPriorJuzSummary(activeList, lang);
  }
}

export function applyPriorJuzList(rawList, silent = false) {
  const prevState = store.getState();
  const nextState = store.dispatch({ type: 'UPDATE_PRIOR_JUZ', priorJuzList: rawList });
  if (nextState === prevState) {
    syncPriorJuzCheckboxesUI();
    return;
  }
  const isEn = normalizeLang(nextState && nextState.language) === 'en';
  if (!silent) showDrawerToast(isEn ? 'PREVIOUSLY MEMORIZED JUZ SAVED' : 'JUZ HAFALAN LAMA TERSIMPAN');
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
  const lang = normalizeLang(nextState && nextState.language);
  const isEn = lang === 'en';
  const p = resolveAutoHifzPhase(nextState);
  if (p === 'low') {
    const lvCtx = getLVManzilContext(nextState, lang);
    if (lvCtx.pool.length === 0) {
      showDrawerToast(isEn
        ? '1-DAY MANZIL CYCLE (NO PAGES GRADUATED FROM SABQI YET)'
        : 'SIKLUS MANZIL 1 HARI (BELUM ADA HALAMAN LULUS SABQI)');
      return;
    }
    const pace = getActiveLVPace(nextState);
    const slice = getLVManzilSlice(lvCtx, getManzilPageCursor(nextState), 0, pace);
    showDrawerToast(isEn
      ? `MANZIL CYCLE ${slice.passNo}/${slice.cycleDays} · PAGE ${getManzilPageCursor(nextState)}`
      : `MANZIL PUTARAN ${slice.passNo}/${slice.cycleDays} · HALAMAN ${getManzilPageCursor(nextState)}`);
    return;
  }
  showDrawerToast(isEn ? `MANZIL DAY ${nextState.phaseDay} SET` : `MANZIL HARI ${nextState.phaseDay} DIATUR`);
}

export function updateDetachedSabaq(patch, rebuildSabqi = true, toastText = null, clearReview = false) {
  const nextState = store.dispatch({ type: 'UPDATE_SABAQ', patch, rebuildSabqi, clearReview });
  const isEn = normalizeLang(nextState && nextState.language) === 'en';
  const resolvedToast = toastText === null
    ? (isEn
        ? (nextState.hifzEnabled ? 'SABAQ UPDATED' : 'READING UPDATED')
        : (nextState.hifzEnabled ? 'SABAQ DIPERBARUI' : 'BACAAN DIPERBARUI'))
    : toastText;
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

  if (!panelCat || panelCat === 'system') {
    if (dom.languageSelect) dom.languageSelect.value = state.language === 'en' ? 'en' : 'id';
    if (dom.timeFormatSelect) dom.timeFormatSelect.value = state.timeFormat === '24h' ? '24h' : '12h';
    if (dom.themePreferenceSelect) dom.themePreferenceSelect.value = state.themePreference || 'system';
    if (dom.tapFeedbackSelect) dom.tapFeedbackSelect.value = state.tapFeedbackMode || 'haptic';
  }

  if (typeof syncCustomSelectTriggers === 'function') syncCustomSelectTriggers(scopeEl || document);
}