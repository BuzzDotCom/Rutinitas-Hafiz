import { QURAN_PREFS_KEY, QURAN_DEFAULT_BASMALA } from '../state/constants.js';
import { SURAHS_114, getSurahByNumber, getCumulativeAyahIndex, MUSHAF_PAGE_START_CUM, getJuzNumberForSurahAyah, getSurahAyahFromCumIndex, estimatePageForSurahAyah, getAyahsOnPage, getPageEdgeAyah } from '../data/mushaf.js';
import { quranMushafData, getMushafPageLines, ensureQuranAssetsLoaded } from '../data/mushaf-loader.js';
import { getStaticPageLineBounds, getStaticLineBoundaryAyah } from '../data/mushaf-line-map.js';
import { store, uiState } from '../state/store.js';
import { mergeCumRanges } from '../domain/interval-math.js';
import { deriveActiveFrontier, resolveMushafLineRangeForPage, getSabaqHighlight, getSabaqCumRanges, describeCurrentSabaqUnit } from '../domain/sabaq-engine.js';
import { getCustomHifzBlockView } from '../domain/manzil-engine.js';
import { getDailyManzilStatus, getDailySabqiStatus, buildDailySchedule, getCurrentOrNextBlock } from '../domain/schedule-engine.js';
import { dom, quranReaderDom } from './dom-refs.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers } from './custom-select.js';
import { closeSettingsDrawer, closePriorJuzPopover, syncCompactSelects } from './settings-drawer.js';


export let quranCurrentPage = 1;

export let quranCurrentRef = { surah: 1, ayah: 1 };

export let quranActiveHighlight = { ranges: [], lineRanges: [], ayahCumRanges: [], spans: [], targetPage: 1, firstRef: { s: 1, a: 1 }, badge: '' };

let quranScrollTimer = null;

let quranSuppressScrollSyncUntilMs = 0;

export let quranLastRenderKey = '';

export let quranLastFitWidth = 0;

// [FIX-NAVBAR-SPAN-RELOAD] Simpan span terakhir yang dibuka dari Beranda hanya di memori sesi (bukan localStorage).
// Kursor span di Beranda selalu reset ke 0 saat reload/cold boot; jika disimpan di localStorage,
// reload setelah membaca halaman lanjutan atau perpindahan target akan salah memicu loncatan ke span 0 dan menimpa lastTargetPage.
export let quranLastOpenedHomeSpanKey = '';

export const quranPrefs = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(QURAN_PREFS_KEY) || '{}');
    const lastRead = saved && saved.lastRead ? saved.lastRead : {};
    const lastTargetPage = Number(saved && saved.lastTargetPage);
    const rawTargetRef = saved && saved.lastTargetRef;
    const lastTargetRef = (rawTargetRef && Number(rawTargetRef.surah) >= 1 && Number(rawTargetRef.ayah) >= 1)
      ? { surah: Number(rawTargetRef.surah), ayah: Number(rawTargetRef.ayah) }
      : null;
    return {
      lastRead: { surah: Number(lastRead.surah) || 1, ayah: Number(lastRead.ayah) || 1 },
      lastTargetPage: (Number.isInteger(lastTargetPage) && lastTargetPage >= 1 && lastTargetPage <= 604) ? lastTargetPage : 0,
      lastTargetRef,
      lastTargetKey: typeof (saved && saved.lastTargetKey) === 'string' ? saved.lastTargetKey : ''
    };
  } catch (_) {
    return { lastRead: { surah: 1, ayah: 1 }, lastTargetPage: 0, lastTargetRef: null, lastTargetKey: '' };
  }
})();

export function saveQuranPrefs() {
  try { localStorage.setItem(QURAN_PREFS_KEY, JSON.stringify(quranPrefs)); } catch (_) { /* Private mode may disable storage. */ }
}

export function isCumInRanges(cum, ranges) {
  if (!Array.isArray(ranges) || !ranges.length) return false;
  for (let i = 0; i < ranges.length; i += 1) {
    if (cum >= ranges[i].startCum && cum <= ranges[i].endCum) return true;
  }
  return false;
}

export function getActiveLineSetForPage(pg, lines, lineRanges) {
  const activeSet = new Set();
  if (!Array.isArray(lineRanges) || !lineRanges.length) return activeSet;
  for (let i = 0; i < lineRanges.length; i += 1) {
    const r = lineRanges[i];
    if (!r || Number(r.page) !== pg) continue;
    const resolved = resolveMushafLineRangeForPage(pg, r.startLine, r.endLine);
    for (let ln = resolved.startActual; ln <= resolved.endActual; ln += 1) activeSet.add(ln);
  }
  return activeSet;
}

export function getActiveQuranHifzTarget(now = new Date(), state = store.getState()) {
  const schedule = buildDailySchedule(state, now);
  const selection = getCurrentOrNextBlock(state, now, schedule);
  const block = selection.block;
  const activeHifz = selection.tomorrowSchedule
    ? selection.tomorrowSchedule.hifz
    : (selection.previewSchedule ? selection.previewSchedule.hifz : schedule.hifz);
  const isSleepLock = block && block.id === 'sleep_block';
  const isActiveNow = selection.status === 'ACTIVE' && !isSleepLock;

  // [FIX-MULTI-SPAN-PICKER] Gabungkan lineRanges berurutan dan ayahCumRanges terpisah menjadi daftar rentang
  // target terurut agar pengguna dapat melompat langsung ke rentang ke-1, ke-2, ke-3, dst lewat dropdown.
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
        pagePart = (sp.startLine <= startPgBounds.firstAyahLine && sp.endLine >= endPgTotal)
          ? `Hal. ${sp.startPage}`
          : `Hal. ${sp.startPage} (Baris ${sp.startLine}–${sp.endLine})`;
      } else {
        const p1Tail = sp.startLine > startPgBounds.firstAyahLine ? ` B.${sp.startLine}` : '';
        const p2Tail = sp.endLine < endPgTotal ? ` B.${sp.endLine}` : '';
        pagePart = `Hal. ${sp.startPage}${p1Tail}–${sp.endPage}${p2Tail}`;
      }
      spans.push({
        page: sp.startPage,
        ref: { surah: sRef.s, ayah: sRef.a },
        startCum,
        label: `${pagePart} · ${sName} ${sRef.s}:${sRef.a}`
      });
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
      const pgText = sPage === ePage ? `Hal. ${sPage}` : `Hal. ${sPage}–${ePage}`;
      spans.push({
        page: sPage,
        ref: { surah: sRef.s, ayah: sRef.a },
        startCum: r.startCum,
        label: `${pgText} · ${ayText}`
      });
    });

    if (spans.length === 0 && Array.isArray(ranges) && ranges.length > 0) {
      ranges.forEach((r) => {
        const sRef = getSurahAyahFromCumIndex(r.startCum);
        const sPage = estimatePageForSurahAyah(sRef.s, sRef.a);
        const sName = getSurahByNumber(sRef.s).name;
        spans.push({
          page: sPage,
          ref: { surah: sRef.s, ayah: sRef.a },
          startCum: r.startCum,
          label: `Hal. ${sPage} · ${sName} ${sRef.s}:${sRef.a}`
        });
      });
    }

    spans.sort((a, b) => a.page - b.page || a.startCum - b.startCum);
    return spans.map((sp, idx) => ({
      ...sp,
      label: spans.length > 1 ? `${idx + 1}. ${sp.label}` : sp.label
    }));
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
    if (lineCandidate && ayahCandidate) {
      if (ayahCandidate.page < lineCandidate.page|| (ayahCandidate.page === lineCandidate.page && ayahCandidate.cum < lineCandidate.cum)) {
        picked = ayahCandidate;
      }
    }

    let targetPage = picked ? picked.page : 1;
    let firstRef = picked ? picked.ref : null;
    if (!picked && ranges.length) {
      firstRef = getSurahAyahFromCumIndex(ranges[0].startCum);
      targetPage = estimatePageForSurahAyah(firstRef.s, firstRef.a);
    }
    if (!firstRef) firstRef = getPageEdgeAyah(targetPage, 'start');
    const spans = buildTargetSpans(lineRanges, ayahCumRanges, ranges);
    return {
      ranges,
      lineRanges,
      ayahCumRanges,
      spans,
      otherSpans: [],
      targetPage,
      firstRef,
      badge,
      sourceKey
    };
  };

  // [FIX-TARGET-PICKER-ALL-TODAY] Sertakan semua target hari ini lainnya (status Tidak disorot) di targetPicker
  // agar pengguna dapat melompat ke Manzil, Manzil Maghrib, Sabqi, atau Sabaq kapan saja tanpa mengubah sorotan aktif.
  const attachOtherTodayTargets = (result, hifzCtx) => {
    if (!result) return result;
    if (!state || !state.hifzEnabled || !hifzCtx || hifzCtx.isReadingOnly) {
      result.otherSpans = [];
      return result;
    }
    const activeKey = result.sourceKey || '';
    const hasMaghrib = Boolean(hifzCtx.maghribPart);
    const candidates = [];
    if (hifzCtx.steps && hifzCtx.steps[0]) {
      candidates.push({ key: 'manzil', badge: hasMaghrib ? 'Manzil Subuh' : 'Manzil', obj: hifzCtx.steps[0] });
    }
    if (hifzCtx.maghribPart) {
      candidates.push({ key: 'manzil_maghrib', badge: 'Manzil Maghrib', obj: hifzCtx.maghribPart });
    }
    if (hifzCtx.steps && hifzCtx.steps[1]) {
      candidates.push({ key: 'sabqi', badge: 'Sabqi', obj: hifzCtx.steps[1] });
    }
    if (hifzCtx.steps && hifzCtx.steps.length >= 3 && hifzCtx.steps[2]) {
      const isAudit = String(hifzCtx.steps[2].label || '').includes('AUDIT');
      if (!isAudit) {
        candidates.push({ key: 'sabaq', badge: 'Sabaq', obj: hifzCtx.steps[2] });
      }
    }
    const otherSpans = [];
    candidates.forEach((cand) => {
      if (cand.key === activeKey) return;
      if (activeKey === 'manzil_all' && (cand.key === 'manzil' || cand.key === 'manzil_maghrib')) return;
      if (activeKey === 'audit_sabqi' && cand.key === 'sabqi') return;
      const built = buildTarget(cand.obj, cand.badge, cand.key);
      if (!built || !Array.isArray(built.spans) || !built.spans.length) return;
      built.spans.forEach((sp) => {
        otherSpans.push({
          page: sp.page,
          ref: sp.ref,
          startCum: sp.startCum,
          label: sp.label,
          badge: cand.badge,
          sourceKey: cand.key
        });
      });
    });
    result.otherSpans = otherSpans;
    result.blockId = block ? block.id : '';
    result.status = selection.status;
    return result;
  };

  if (!state || !state.hifzEnabled) {
    const sabaqNorm = deriveActiveFrontier(state);
    const sabaqHl = getSabaqHighlight(sabaqNorm);
    const sabaqCum = getSabaqCumRanges(sabaqNorm);
    const resRead = buildTarget({ cumRanges: sabaqCum, lineRanges: sabaqHl.lineRanges, ayahCumRanges: sabaqHl.ayahCumRanges }, 'Target Bacaan', 'reading');
    if (resRead) {
      resRead.blockId = block ? block.id : '';
      resRead.status = selection.status;
      return resRead;
    }
    const approxPg = Math.max(1, Math.min(604, Number(describeCurrentSabaqUnit(sabaqNorm).approxPage) || 1));
    return {
      ranges: [],
      lineRanges: [],
      ayahCumRanges: [],
      spans: [],
      otherSpans: [],
      targetPage: approxPg,
      firstRef: getPageEdgeAyah(approxPg, 'start'),
      badge: 'Target Bacaan',
      sourceKey: 'reading',
      blockId: block ? block.id : '',
      status: selection.status
    };
  }

  if (block && (block.isPrimaryHifz || (isSleepLock && activeHifz))) {
    const idx = isActiveNow
      ? Math.min(state.primarySubStep, activeHifz.totalSteps - 1)
      : (uiState.previewSubStep % activeHifz.totalSteps);
    const stepObj = activeHifz.steps[idx];
    const isAuditStep = idx === 2 && String((stepObj && stepObj.label) || '').includes('AUDIT');
    const names = [
      'Manzil',
      'Sabqi',
      isAuditStep ? 'Audit Sabqi' : 'Sabaq'
    ];
    const keys = ['manzil', 'sabqi', isAuditStep ? 'audit_sabqi' : 'sabaq'];
    const res = buildTarget(stepObj, names[idx] || 'Hafalan', keys[idx] || 'manzil');
    if (res) return attachOtherTodayTargets(res, activeHifz);
    const sabaqNorm = deriveActiveFrontier(state);
    const fbPage = idx === 2 ? describeCurrentSabaqUnit(sabaqNorm).approxPage : sabaqNorm.currentPage;
    const clampedFb = Math.max(1, Math.min(604, Number(fbPage) || 1));
    // [FIX-READER-SABAQ-DONE-BADGE] Bedakan Langkah 3 yang sudah tuntas ('Sabaq (selesai)') dari Manzil/Sabqi yang kosong.
    return attachOtherTodayTargets({
      ranges: [],
      lineRanges: [],
      ayahCumRanges: [],
      spans: [],
      otherSpans: [],
      targetPage: clampedFb,
      firstRef: getPageEdgeAyah(clampedFb, 'start'),
      badge: (idx === 2 && !isAuditStep && (sabaqNorm.sabaqCompleted || sabaqNorm.targetCompleted))
        ? `${names[idx]} (selesai)`
        : `${names[idx] || 'Hafalan'} (kosong)`,
      sourceKey: keys[idx] || 'manzil'
    }, activeHifz);
  }

  if (block && (block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil') && activeHifz.maghribPart) {
    const res = buildTarget(activeHifz.maghribPart, 'Manzil Maghrib', 'manzil_maghrib');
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
    // Pertahankan urutan rentang terpisah (Subuh lalu Maghrib) agar selaras dengan kartu Beranda.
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
      const safeIdx = Math.max(0, Math.min(customView.parts.length - 1, uiState.customHifzPartIndex));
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
      const isAudit = String(activeHifz.steps[2].label || '').includes('AUDIT');
      const resSabaq = buildTarget(activeHifz.steps[2], isAudit ? 'Audit Sabqi' : 'Sabaq', isAudit ? 'audit_sabqi' : 'sabaq');
      if (resSabaq) return attachOtherTodayTargets(resSabaq, activeHifz);
    }
    const resSabqi = buildTarget(activeHifz.steps[1], 'Sabqi', 'sabqi');
    if (resSabqi) return attachOtherTodayTargets(resSabqi, activeHifz);
    const resManzil = buildTarget(activeHifz.steps[0], 'Manzil', 'manzil');
    if (resManzil) return attachOtherTodayTargets(resManzil, activeHifz);
  }

  if (block && block.id === 'presleep_gate' && isActiveNow) {
    const curGateSabaq = deriveActiveFrontier(state);
    const curGateDesc = describeCurrentSabaqUnit(curGateSabaq);
    const sunAuditGate = now.getDay() === 0 && !curGateSabaq.sundayNewSabaq;
    const mGateStatus = getDailyManzilStatus(state, now);
    const sGateStatus = getDailySabqiStatus(state);
    const sabaqStoppedAtGate = Boolean(mGateStatus.manzilNotPassed || sGateStatus.sabqiNotPassed || state.sabaqFrozen);
    if (!sabaqStoppedAtGate && !curGateDesc.isCompleted && schedule.hifz.steps.length >= 3) {
      const gateBadge = sunAuditGate ? 'Audit Sabqi' : 'Sabaq';
      const gateKey = sunAuditGate ? 'audit_sabqi' : 'sabaq';
      const resGate = buildTarget(schedule.hifz.steps[2], gateBadge, gateKey);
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
    const isAuditStep = idx === 2 && String((schedule.hifz.steps[idx] && schedule.hifz.steps[idx].label) || '').includes('AUDIT');
    const names = ['Manzil', 'Sabqi', isAuditStep ? 'Audit Sabqi' : 'Sabaq'];
    const keys = ['manzil', 'sabqi', isAuditStep ? 'audit_sabqi' : 'sabaq'];
    const res = buildTarget(schedule.hifz.steps[idx], names[idx] || 'Hafalan', keys[idx] || 'manzil');
    if (res) return attachOtherTodayTargets(res, schedule.hifz);
  }
  if (schedule.hifz.maghribPart && !completed.has('lv_maghrib_manzil') && !completed.has('hv_maghrib_manzil')) {
    const resMag = buildTarget(schedule.hifz.maghribPart, 'Manzil Maghrib', 'manzil_maghrib');
    if (resMag) return attachOtherTodayTargets(resMag, schedule.hifz);
  }
  const resSabqi = buildTarget(schedule.hifz.steps[1], 'Sabqi', 'sabqi');
  if (resSabqi) return attachOtherTodayTargets(resSabqi, schedule.hifz);
  const resManzil = buildTarget(schedule.hifz.steps[0], 'Manzil', 'manzil');
  if (resManzil) return attachOtherTodayTargets(resManzil, schedule.hifz);

  const fallbackPg = Math.max(1, Math.min(604, Number(sabaqNormDay.currentPage) || 1));
  return attachOtherTodayTargets({
    ranges: [],
    lineRanges: [],
    ayahCumRanges: [],
    spans: [],
    otherSpans: [],
    targetPage: fallbackPg,
    firstRef: getPageEdgeAyah(fallbackPg, 'start'),
    badge: '',
    sourceKey: ''
  }, schedule.hifz);
}

export function getQuranTargetFingerprint(hl) {
  if (!hl) return '';
  return JSON.stringify([
    hl.badge || '',
    hl.lineRanges || [],
    hl.ayahCumRanges || [],
    hl.targetPage || 1
  ]);
}

// [FIX-TARGET-ONLY-RESUME] Memeriksa apakah halaman atau ayat berada di dalam sorotan target aktif,
// sehingga halaman di luar target tidak pernah menimpa posisi target terakhir yang dilihat.
export function isPageInTargetHighlight(page, hl) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 0)));
  if (!pg || !hl) return false;
  if (Array.isArray(hl.lineRanges) && hl.lineRanges.some((r) => Number(r && r.page) === pg)) return true;
  const pageCumStart = MUSHAF_PAGE_START_CUM[pg];
  const pageCumEnd = MUSHAF_PAGE_START_CUM[pg + 1];
  if (Array.isArray(hl.ayahCumRanges) && hl.ayahCumRanges.some(
    (r) => r && r.startCum < pageCumEnd && r.endCum >= pageCumStart
  )) return true;
  if (Array.isArray(hl.ranges) && hl.ranges.some(
    (r) => r && r.startCum < pageCumEnd && r.endCum >= pageCumStart
  )) return true;
  return false;
}

export function isRefInTargetHighlight(surahNum, ayahNum, page, hl) {
  const sNum = Number(surahNum) || 0;
  const aNum = Number(ayahNum) || 0;
  const pg = Number(page) || 0;
  if (!sNum || !aNum || !pg || !hl) return false;
  const cum = getCumulativeAyahIndex(sNum, aNum);
  if (Array.isArray(hl.ayahCumRanges) && isCumInRanges(cum, hl.ayahCumRanges)) return true;
  if (Array.isArray(hl.lineRanges)) {
    const pgLines = hl.lineRanges.filter((r) => Number(r && r.page) === pg);
    if (pgLines.length > 0) {
      const lines = getMushafPageLines(pg);
      if (lines) {
        const activeSet = getActiveLineSetForPage(pg, lines, hl.lineRanges);
        const sorted = lines.slice().sort((a, b) => Number(a.n) - Number(b.n));
        return sorted.some((line) => activeSet.has(Number(line.n)) && line.t === 'ayah' && Array.isArray(line.w)
          && line.w.some((w) => Number(w[0]) === sNum && Number(w[1]) === aNum));
      }
      return true;
    }
  }
  if (Array.isArray(hl.ranges) && isCumInRanges(cum, hl.ranges)) return true;
  return false;
}

export function syncQuranTargetPicker(isHighlighted = false) {
  const sel = quranReaderDom.targetPicker;
  if (!sel) return;
  const spans = (quranActiveHighlight && Array.isArray(quranActiveHighlight.spans)) ? quranActiveHighlight.spans : [];
  const otherSpans = (quranActiveHighlight && Array.isArray(quranActiveHighlight.otherSpans)) ? quranActiveHighlight.otherSpans : [];
  const badge = (quranActiveHighlight && quranActiveHighlight.badge) ? quranActiveHighlight.badge : 'Target';
  const hasAnyOption = spans.length > 0 || otherSpans.length > 0;
  sel.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  if (placeholder.dataset) placeholder.dataset.placeholder = '1';
  else placeholder.setAttribute('data-placeholder', '1');
  if (!hasAnyOption) {
    placeholder.textContent = 'Belum ada rentang target aktif';
    sel.appendChild(placeholder);
    sel.value = '';
    sel.disabled = true;
  } else {
    if (spans.length > 0) {
      placeholder.textContent = spans.length > 1
        ? `Loncat kepada target · ${badge} (${spans.length} bagian)`
        : `Loncat kepada target · ${badge}`;
    } else {
      placeholder.textContent = 'Loncat kepada target hari ini';
    }
    sel.appendChild(placeholder);
    spans.forEach((sp, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      if (opt.dataset) opt.dataset.targetKind = 'active';
      else opt.setAttribute('data-target-kind', 'active');
      opt.textContent = otherSpans.length > 0
        ? `${badge} (Disorot) · ${sp.label}`
        : sp.label;
      sel.appendChild(opt);
    });
    otherSpans.forEach((sp, idx) => {
      const opt = document.createElement('option');
      opt.value = `other_${idx}`;
      if (opt.dataset) opt.dataset.targetKind = 'other';
      else opt.setAttribute('data-target-kind', 'other');
      opt.textContent = `${sp.badge} (Tidak disorot) · ${sp.label}`;
      sel.appendChild(opt);
    });
    sel.value = '';
    sel.disabled = false;
  }
  sel.classList.toggle('is-selected', Boolean(isHighlighted));
  if (sel._cselectTrigger) sel._cselectTrigger.classList.toggle('is-selected', Boolean(isHighlighted));
  if (typeof syncCustomSelectTriggers === 'function') syncCustomSelectTriggers(quranReaderDom.searchModal || document);
}

export function setQuranCurrentRef(ref, persist = true) {
  const surahNum = Math.max(1, Math.min(114, Number(ref.surah) || 1));
  const surah = SURAHS_114[surahNum - 1];
  const ayahNum = Math.max(1, Math.min(surah.ayahs, Number(ref.ayah) || 1));
  quranCurrentRef = { surah: surahNum, ayah: ayahNum };
  const page = quranCurrentPage || estimatePageForSurahAyah(surahNum, ayahNum);
  if (persist) {
    quranPrefs.lastRead = { ...quranCurrentRef };
    if (quranMushafData && isPageInTargetHighlight(page, quranActiveHighlight)) {
      const activeKey = getQuranTargetFingerprint(quranActiveHighlight);
      const samePgKey = quranPrefs.lastTargetKey === activeKey && quranPrefs.lastTargetPage === page;
      quranPrefs.lastTargetPage = page;
      quranPrefs.lastTargetKey = activeKey;
      if (isRefInTargetHighlight(surahNum, ayahNum, page, quranActiveHighlight)) {
        quranPrefs.lastTargetRef = { ...quranCurrentRef };
      } else if (!samePgKey) {
        quranPrefs.lastTargetRef = null;
      }
    }
    saveQuranPrefs();
  }
  // [PAGE-SIDE] Konvensi mushaf Madinah (RTL): halaman ganjil berada di sisi Kanan, halaman genap di sisi Kiri.
  const pageSide = page % 2 === 1 ? 'Kanan' : 'Kiri';
  const juz = getJuzNumberForSurahAyah(surahNum, ayahNum);
  const activeBadge = quranActiveHighlight && quranActiveHighlight.badge ? `Aktif: ${quranActiveHighlight.badge}` : '';
  if (quranReaderDom.headerPrimary) {
    quranReaderDom.headerPrimary.textContent = `Hal. ${page} · ${surah.name} ${surahNum}:${ayahNum}`;
  }
  quranReaderDom.location.textContent = activeBadge
    ? `Juz ${juz} · ${pageSide} · ${activeBadge}`
    : `Juz ${juz} · ${pageSide}`;
}

export function quranArabicDigits(value) {
  return String(value).replace(/\d/gu, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

export function fitQuranMushafLines() {
  const list = quranReaderDom.ayahList;
  const scrollEl = quranReaderDom.scroll;
  if (!list || !scrollEl) return;
  const isOpeningPage = list.classList.contains('is-opening-page') || quranCurrentPage === 1 || quranCurrentPage === 2;
  const baseFit = 0.64;
  const availW = Number(scrollEl.clientWidth) || 0;
  const availH = Number(scrollEl.clientHeight) || 0;
  if (!availW) {
    list.style.setProperty('--quran-mushaf-base', '30px');
    list.style.setProperty('--quran-mushaf-fit', String(baseFit));
    return;
  }

  const innerW = Math.max(0, availW - 6);
  const innerH = Math.max(0, availH - 6);
  const allLines = list.querySelectorAll('.quran-mushaf-line');
  const lineCount = allLines.length || 15;
  const surahCount = list.querySelectorAll('.quran-mushaf-line.is-surah-line').length;
  const textCount = Math.max(1, lineCount - surahCount);

  if (!isOpeningPage) {
    const maxWidthPx = Math.max(20, Math.min(38, innerW / 10.6));
    let targetPx = maxWidthPx;
    if (innerH >= 420) {
      const availTextH = Math.max(120, innerH - (surahCount * 38) - (Math.max(0, lineCount - 1) * 1.5));
      const maxVertPx = Math.max(18, availTextH / (textCount * 1.76));
      targetPx = Math.min(maxWidthPx, maxVertPx);
    }

    const basePx = Number((targetPx / baseFit).toFixed(2));
    list.style.setProperty('--quran-mushaf-base', `${basePx}px`);
    list.style.setProperty('--quran-mushaf-fit', String(baseFit));

    const measureLines = list.querySelectorAll('.quran-mushaf-line.is-ayah-line, .quran-mushaf-line.is-basmala-line');
    let minRatio = 1;
    for (let i = 0; i < measureLines.length; i += 1) {
      const lineEl = measureLines[i];
      if (lineEl.clientWidth > 0 && lineEl.scrollWidth > lineEl.clientWidth) {
        minRatio = Math.min(minRatio, lineEl.clientWidth / lineEl.scrollWidth);
      }
    }
    if (minRatio < 0.995) {
      const adjusted = Math.max(0.26, Number((baseFit * minRatio * 0.98).toFixed(3)));
      list.style.setProperty('--quran-mushaf-fit', String(adjusted));
    }
    return;
  }

  const maxWidthPx = Math.max(18, Math.min(30, innerW / 12.2));
  let targetPx = maxWidthPx;
  if (innerH >= 420) {
    const availTextH = Math.max(120, innerH - (surahCount * 38) - (Math.max(0, lineCount - 1) * 1.5));
    const maxVertPx = Math.max(18, availTextH / (textCount * 1.76));
    targetPx = Math.min(maxWidthPx, maxVertPx);
  }

  const basePx = Number((targetPx / baseFit).toFixed(2));
  list.style.setProperty('--quran-mushaf-base', `${basePx}px`);
  list.style.setProperty('--quran-mushaf-fit', String(baseFit));

  const measureLines = list.querySelectorAll('.quran-mushaf-line.is-ayah-line, .quran-mushaf-line.is-basmala-line');
  let minRatio = 1;
  for (let i = 0; i < measureLines.length; i += 1) {
    const lineEl = measureLines[i];
    if (lineEl.clientWidth <= 0) continue;
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(lineEl) : null;
    const padX = cs ? ((parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)) : 10;
    const usableW = Math.max(0, lineEl.clientWidth - padX);
    if (usableW <= 0) continue;

    let contentW = Math.max(0, lineEl.scrollWidth - padX);
    if (lineEl.classList.contains('is-basmala-line')) {
      const basmalaEl = lineEl.querySelector('.quran-basmala');
      if (basmalaEl) {
        contentW = Math.max(contentW, basmalaEl.scrollWidth, basmalaEl.getBoundingClientRect().width);
      }
    } else {
      const firstChild = lineEl.firstElementChild;
      const lastChild = lineEl.lastElementChild;
      if (firstChild && lastChild) {
        const firstRect = firstChild.getBoundingClientRect();
        const lastRect = lastChild.getBoundingClientRect();
        const spanW = Math.abs(Math.max(firstRect.right, lastRect.right) - Math.min(firstRect.left, lastRect.left));
        contentW = Math.max(contentW, spanW);
      }
    }

    if (contentW > usableW) {
      minRatio = Math.min(minRatio, usableW / contentW);
    }
  }

  if (minRatio < 1) {
    const adjusted = Math.max(0.26, Number((baseFit * minRatio * 0.94).toFixed(3)));
    list.style.setProperty('--quran-mushaf-fit', String(adjusted));
  }
}

export function showQuranSearchFeedback(msg) {
  if (!quranReaderDom.searchFeedback) return;
  const text = String(msg || '').trim();
  quranReaderDom.searchFeedback.textContent = text;
  quranReaderDom.searchFeedback.classList.toggle('hidden', !text);
}

export function openQuranSearchOverlay() {
  if (!quranReaderDom.searchOverlay) return;
  showQuranSearchFeedback('');
  const hasHL = Boolean(quranReaderDom.targetPicker && quranReaderDom.targetPicker.classList.contains('is-selected'));
  syncQuranTargetPicker(hasHL);
  syncCompactSelects();
  quranReaderDom.searchOverlay.classList.remove('hidden');
  if (quranReaderDom.headerSearch) quranReaderDom.headerSearch.setAttribute('aria-expanded', 'true');
}

export function closeQuranSearchOverlay() {
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  if (quranReaderDom.jumpInput && document.activeElement === quranReaderDom.jumpInput) {
    quranReaderDom.jumpInput.blur();
  }
  if (quranReaderDom.searchOverlay) quranReaderDom.searchOverlay.classList.add('hidden');
  if (quranReaderDom.headerSearch) quranReaderDom.headerSearch.setAttribute('aria-expanded', 'false');
}

export function renderQuranPage(page, focusRef = null) {
  if (!quranMushafData) return;
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const lines = getMushafPageLines(pg);
  const pageAyahs = getAyahsOnPage(pg);
  if (!lines || !lines.length || !pageAyahs.length) return;
  quranCurrentPage = pg;

  if (quranReaderDom.pagePicker) quranReaderDom.pagePicker.value = String(pg);
  if (quranReaderDom.surahPicker) quranReaderDom.surahPicker.value = String(pageAyahs[0].s);
  if (typeof syncCustomSelectTriggers === 'function') syncCustomSelectTriggers();

  if (quranReaderDom.prevPage) quranReaderDom.prevPage.disabled = pg <= 1;
  if (quranReaderDom.nextPage) quranReaderDom.nextPage.disabled = pg >= 604;

  const pageCumStart = MUSHAF_PAGE_START_CUM[pg];
  const pageCumEnd = MUSHAF_PAGE_START_CUM[pg + 1];
  const hasPageHighlight = Boolean(
    quranActiveHighlight
    && ((quranActiveHighlight.lineRanges && quranActiveHighlight.lineRanges.some((r) => Number(r.page) === pg))|| (quranActiveHighlight.ayahCumRanges && quranActiveHighlight.ayahCumRanges.some(
        (r) => r.startCum < pageCumEnd && r.endCum >= pageCumStart
      )))
  );
  const pageInTarget = Boolean(
    hasPageHighlight || (quranActiveHighlight && quranActiveHighlight.ranges && quranActiveHighlight.ranges.some(
      (r) => r.startCum < pageCumEnd && r.endCum >= pageCumStart
    ))
  );
  syncQuranTargetPicker(pageInTarget);

  quranReaderDom.message.classList.add('hidden');
  while (quranReaderDom.ayahList.firstChild) quranReaderDom.ayahList.removeChild(quranReaderDom.ayahList.firstChild);

  const sortedLines = lines.slice().sort((a, b) => Number(a.n) - Number(b.n));
  quranReaderDom.ayahList.classList.toggle('is-opening-page', sortedLines.length <= 10);
  quranReaderDom.ayahList.classList.toggle('is-full-page', sortedLines.length > 10);
  const activeLineSet = getActiveLineSetForPage(pg, sortedLines, quranActiveHighlight && quranActiveHighlight.lineRanges);
  const ayahCumRanges = (quranActiveHighlight && quranActiveHighlight.ayahCumRanges) || [];
  const seenAyahStarts = new Set();
  const article = document.createDocumentFragment();

  sortedLines.forEach((line) => {
    const lineNum = Number(line.n);
    const lineEl = document.createElement('div');
    lineEl.dataset.line = String(lineNum);
    lineEl.dataset.lineType = String(line.t || 'ayah');

    if (line.t === 'surah_name') {
      const surahNum = Number(line.s);
      const surah = SURAHS_114[surahNum - 1];
      lineEl.className = 'quran-mushaf-line is-surah-line is-centered';
      if (surah) {
        const surahHeading = document.createElement('div');
        surahHeading.className = 'quran-surah-heading';
        const surahName = document.createElement('div');
        surahName.className = 'quran-surah-heading-name';
        surahName.textContent = `${surahNum}. ${surah.name}`;
        const surahMeta = document.createElement('div');
        surahMeta.className = 'quran-surah-heading-meta';
        surahMeta.textContent = `${surah.ayahs} ayat`;
        surahHeading.appendChild(surahName);
        surahHeading.appendChild(surahMeta);
        lineEl.appendChild(surahHeading);
      }
      article.appendChild(lineEl);
      return;
    }

    if (line.t === 'basmallah') {
      lineEl.className = 'quran-mushaf-line is-basmala-line is-centered';
      const basmalaElement = document.createElement('span');
      basmalaElement.className = 'quran-basmala';
      basmalaElement.textContent = (quranMushafData.meta && quranMushafData.meta.basmala) || QURAN_DEFAULT_BASMALA;
      lineEl.appendChild(basmalaElement);
      article.appendChild(lineEl);
      return;
    }

    const isCentered = Boolean(line.c);
    const lineInRange = activeLineSet.has(lineNum);
    const words = Array.isArray(line.w) ? line.w : [];
    let highlightedWordCount = 0;

    lineEl.className = `quran-mushaf-line is-ayah-line${isCentered ? ' is-centered' : ''}`;

    words.forEach((wordTuple, wordIdx) => {
      const surahNum = Number(wordTuple[0]);
      const ayahNum = Number(wordTuple[1]);
      const wordText = String(wordTuple[2] || '');
      const cum = getCumulativeAyahIndex(surahNum, ayahNum);
      const isWordHighlighted = lineInRange || isCumInRanges(cum, ayahCumRanges);
      if (isWordHighlighted) highlightedWordCount += 1;

      const isMarker = /^[\u06dd\u0660-\u0669]+$/u.test(wordText.trim());
      if (isMarker) {
        const marker = document.createElement('button');
        marker.type = 'button';
        marker.className = `quran-verse-marker${isWordHighlighted ? ' is-current' : ''}`;
        marker.dataset.surah = String(surahNum);
        marker.dataset.ayah = String(ayahNum);
        marker.textContent = wordText;
        marker.setAttribute('aria-label', `Tandai Surah ${surahNum} ayat ${ayahNum}`);
        marker.addEventListener('click', () => setQuranCurrentRef({ surah: surahNum, ayah: ayahNum }));
        lineEl.appendChild(marker);
      } else {
        const ayahKey = `${surahNum}:${ayahNum}`;
        const isFirstOfAyah = !seenAyahStarts.has(ayahKey);
        if (isFirstOfAyah) seenAyahStarts.add(ayahKey);
        const wordSpan = document.createElement('span');
        wordSpan.className = `quran-word${isFirstOfAyah ? ' quran-ayah' : ''}${isWordHighlighted ? ' is-current' : ''}`;
        wordSpan.dataset.surah = String(surahNum);
        wordSpan.dataset.ayah = String(ayahNum);
        wordSpan.textContent = wordText;
        lineEl.appendChild(wordSpan);
      }
      if (wordIdx < words.length - 1) lineEl.appendChild(document.createTextNode(' '));
    });

    if (words.length > 0 && highlightedWordCount === words.length) {
      lineEl.classList.add('is-current-line');
    }
    article.appendChild(lineEl);
  });

  const fKey = focusRef ? `${Number(focusRef.surah || focusRef.s) || 0}:${Number(focusRef.ayah || focusRef.a) || 0}` : '';
  const bKey = (quranActiveHighlight && quranActiveHighlight.badge) || '';
  quranLastRenderKey = `${pg}|${fKey}|${bKey}|${JSON.stringify((quranActiveHighlight && quranActiveHighlight.lineRanges) || [])}|${JSON.stringify((quranActiveHighlight && quranActiveHighlight.ayahCumRanges) || [])}`;
  quranReaderDom.ayahList.appendChild(article);
  const scrollW = quranReaderDom.scroll ? Number(quranReaderDom.scroll.clientWidth) || 0 : 0;
  if (scrollW > 0) {
    fitQuranMushafLines();
    quranLastFitWidth = scrollW;
  } else if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      fitQuranMushafLines();
      if (quranReaderDom.scroll) quranLastFitWidth = Number(quranReaderDom.scroll.clientWidth) || 0;
    });
  }
  quranReaderDom.scroll.scrollTop = 0;

  const fS = focusRef ? Number(focusRef.surah || focusRef.s) : 0;
  const fA = focusRef ? Number(focusRef.ayah || focusRef.a) : 0;
  const focusValid = fS >= 1 && fA >= 1 && estimatePageForSurahAyah(fS, fA) === pg;
  const initialRef = focusValid ? { surah: fS, ayah: fA } : { surah: pageAyahs[0].s, ayah: pageAyahs[0].a };
  setQuranCurrentRef(initialRef, true);

  if (focusValid && (fS !== pageAyahs[0].s || fA !== pageAyahs[0].a)) {
    const target = quranReaderDom.ayahList.querySelector(`[data-surah="${fS}"][data-ayah="${fA}"]`);
    if (target) {
      quranSuppressScrollSyncUntilMs = Date.now() + 350;
      const targetTop = target.getBoundingClientRect().top;
      const scrollTop = quranReaderDom.scroll.getBoundingClientRect().top;
      quranReaderDom.scroll.scrollTop = Math.max(0, quranReaderDom.scroll.scrollTop + targetTop - scrollTop - 72);
    }
  }
}

export function getCurrentHomeSpanFingerprint() {
  const sp = uiState.lastRenderedSpanMeta && uiState.lastRenderedSpanMeta.activeSpan;
  if (!sp || !sp.startPage) return '';
  const r = sp.startRef ? `${sp.startRef.surah || 0}:${sp.startRef.ayah || 0}` : '';
  return `${uiState.lastRenderedSpanMeta.partKey || ''}|${uiState.lastRenderedSpanMeta.spanIndex || 0}|${sp.startPage}|${r}|${sp.startText || ''}|${sp.finishText || ''}`;
}

export async function openQuranReader(opts = {}) {
  if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) closeSettingsDrawer({ skipNavSync: true });
  closeQuranSearchOverlay();
  quranActiveHighlight = getActiveQuranHifzTarget(new Date(), store.getState());
  const prevTargetKey = quranPrefs.lastTargetKey || '';
  const nextTargetKey = getQuranTargetFingerprint(quranActiveHighlight);
  const jumpOverride = opts && opts.jumpOverride && Number(opts.jumpOverride.page) >= 1
    ? {
        openPage: Math.max(1, Math.min(604, Math.round(Number(opts.jumpOverride.page)))),
        focusRef: opts.jumpOverride.ref && Number(opts.jumpOverride.ref.surah) >= 1
          ? { surah: Number(opts.jumpOverride.ref.surah), ayah: Number(opts.jumpOverride.ref.ayah) || 1 }
          : null
      }
    : null;

  // [FIX-NAVBAR-SPAN-SYNC] Periksa apakah span aktif di Beranda masih segar (belum ada mutasi state tanpa render)
  // dan apakah pengguna baru saja berpindah ke span lain (mis. lewat '>', '<', atau 'SABQI').
  // Jika ya, membuka Qur'an lewat navbar bawah otomatis membuka halaman awal span yang sedang dipilih tsb.
  const homeSpan = (uiState.lastRenderedSpanMeta && uiState.lastRenderedSpanMeta.activeSpan && uiState.lastRenderedSpanMeta.activeSpan.startPage)
    ? uiState.lastRenderedSpanMeta.activeSpan
    : null;
  const homeSpanFp = getCurrentHomeSpanFingerprint();
  const isHomeSpanFresh = Boolean(
    uiState.lastRenderedSpanMeta
    && uiState.lastRenderedSpanMeta.renderedAtMutationEpoch === uiState.stateMutationEpoch
    && uiState.lastRenderedSpanMeta.renderedBlockId === (quranActiveHighlight.blockId || '')
    && uiState.lastRenderedSpanMeta.renderedStatus === (quranActiveHighlight.status || '')
  );
  const hasExplicitHomeSpanMove = Boolean(
    isHomeSpanFresh
    && homeSpan
    && homeSpanFp !== quranLastOpenedHomeSpanKey
    && (uiState.lastRenderedSpanMeta.spanIndex > 0 || Boolean(quranLastOpenedHomeSpanKey))
  );

  // [FIX-TARGET-ONLY-RESUME] Hanya tampilkan halaman target terakhir yang dilihat saat dibuka dari bilah bawah
  // jika span aktif di Beranda tidak berubah; jika berubah atau dibuka dari kotak MULAI, buka awal span aktif.
  const resolveOpenDestination = (hl, isSameTarget) => {
    if (jumpOverride) return jumpOverride;
    if (hasExplicitHomeSpanMove && homeSpan) {
      return {
        openPage: Math.max(1, Math.min(604, Math.round(Number(homeSpan.startPage) || 1))),
        focusRef: homeSpan.startRef && Number(homeSpan.startRef.surah) >= 1
          ? { surah: Number(homeSpan.startRef.surah), ayah: Number(homeSpan.startRef.ayah) || 1 }
          : null
      };
    }
    const targetPage = Math.max(1, Math.min(604, Number(hl.targetPage) || 1));
    const savedTargetPg = Number(quranPrefs.lastTargetPage) || 0;
    if (isSameTarget && savedTargetPg >= 1 && savedTargetPg <= 604 && isPageInTargetHighlight(savedTargetPg, hl)) {
      const savedRef = quranPrefs.lastTargetRef;
      const refValid = savedRef && savedRef.surah >= 1
        && estimatePageForSurahAyah(savedRef.surah, savedRef.ayah) === savedTargetPg
        && isRefInTargetHighlight(savedRef.surah, savedRef.ayah, savedTargetPg, hl);
      return {
        openPage: savedTargetPg,
        focusRef: refValid ? { surah: savedRef.surah, ayah: savedRef.ayah } : null
      };
    }
    if (isHomeSpanFresh && homeSpan) {
      return {
        openPage: Math.max(1, Math.min(604, Math.round(Number(homeSpan.startPage) || 1))),
        focusRef: homeSpan.startRef && Number(homeSpan.startRef.surah) >= 1
          ? { surah: Number(homeSpan.startRef.surah), ayah: Number(homeSpan.startRef.ayah) || 1 }
          : null
      };
    }
    return {
      openPage: targetPage,
      focusRef: hl.firstRef ? { surah: hl.firstRef.s, ayah: hl.firstRef.a } : null
    };
  };

  const initialDest = resolveOpenDestination(quranActiveHighlight, Boolean(prevTargetKey && prevTargetKey === nextTargetKey));
  const fKey = initialDest.focusRef ? `${initialDest.focusRef.surah}:${initialDest.focusRef.ayah}` : '';
  const bKey = quranActiveHighlight.badge || '';
  const nextRenderKey = `${initialDest.openPage}|${fKey}|${bKey}|${JSON.stringify(quranActiveHighlight.lineRanges || [])}|${JSON.stringify(quranActiveHighlight.ayahCumRanges || [])}`;

  quranReaderDom.root.classList.remove('hidden');
  quranReaderDom.root.setAttribute('aria-hidden', 'false');
  syncBottomNavPill();

  if (quranMushafData) {
    if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.load === 'function' && (typeof document.fonts.check !== 'function' || !document.fonts.check('30px "UthmanicHafs"'))) {
      document.fonts.load('30px "UthmanicHafs"').then(() => {
        if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) fitQuranMushafLines();
      }).catch(() => {});
    }
    // [FIX-MULAI-SCROLL-RESET] Saat dibuka dari kotak MULAI (jumpOverride) atau berpindah span di Beranda, selalu render ulang agar scroll kembali ke awal span.
    if (!jumpOverride && !hasExplicitHomeSpanMove && quranReaderDom.ayahList.childElementCount > 0 && quranCurrentPage === initialDest.openPage && quranLastRenderKey === nextRenderKey) {
      if (isHomeSpanFresh) quranLastOpenedHomeSpanKey = homeSpanFp;
      else if (prevTargetKey !== nextTargetKey) quranLastOpenedHomeSpanKey = '';
      const curW = quranReaderDom.scroll ? Number(quranReaderDom.scroll.clientWidth) || 0 : 0;
      if (curW > 0 && curW !== quranLastFitWidth) {
        fitQuranMushafLines();
        quranLastFitWidth = curW;
      }
      // [FIX-TARGET-PICKER-FASTPATH] Pastikan daftar otherSpans tetap diperbarui walau target aktif sama.
      syncQuranTargetPicker(isPageInTargetHighlight(quranCurrentPage, quranActiveHighlight));
      setQuranCurrentRef(quranCurrentRef, false);
      return;
    }
    if (isHomeSpanFresh) quranLastOpenedHomeSpanKey = homeSpanFp;
    else if (prevTargetKey !== nextTargetKey) quranLastOpenedHomeSpanKey = '';
    renderQuranPage(initialDest.openPage, initialDest.focusRef);
    return;
  }

  quranLastRenderKey = '';
  quranReaderDom.message.className = 'quran-load-message';
  quranReaderDom.message.textContent = 'Memuat mushaf offline…';
  while (quranReaderDom.ayahList.firstChild) quranReaderDom.ayahList.removeChild(quranReaderDom.ayahList.firstChild);
  try {
    if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.load === 'function') {
      document.fonts.load('30px "UthmanicHafs"').then(() => {
        if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) fitQuranMushafLines();
      }).catch(() => {});
    }
    await ensureQuranAssetsLoaded();
    quranActiveHighlight = getActiveQuranHifzTarget(new Date(), store.getState());
    const loadedTargetKey = getQuranTargetFingerprint(quranActiveHighlight);
    const loadedDest = resolveOpenDestination(quranActiveHighlight, Boolean(prevTargetKey && prevTargetKey === loadedTargetKey));
    if (isHomeSpanFresh) quranLastOpenedHomeSpanKey = homeSpanFp;
    else if (prevTargetKey !== loadedTargetKey) quranLastOpenedHomeSpanKey = '';
    renderQuranPage(loadedDest.openPage, loadedDest.focusRef);
  } catch (error) {
    quranLastRenderKey = '';
    quranReaderDom.message.className = 'quran-load-message is-error';
    quranReaderDom.message.textContent = error && error.message
      ? error.message : 'Mushaf offline belum dapat dibuka.';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'quran-retry-btn';
    retry.textContent = 'Coba lagi';
    retry.addEventListener('click', () => openQuranReader(opts));
    quranReaderDom.message.appendChild(document.createElement('br'));
    quranReaderDom.message.appendChild(retry);
  }
}

export function closeQuranReader(opts = {}) {
  closeQuranSearchOverlay();
  quranReaderDom.root.classList.add('hidden');
  quranReaderDom.root.setAttribute('aria-hidden', 'true');
  if (typeof closePriorJuzPopover === 'function') closePriorJuzPopover();
  if (!(opts && opts.skipNavSync) && typeof syncBottomNavPill === 'function') syncBottomNavPill();
}

export function parseQuranJumpReference(rawValue, selectedSurah = quranCurrentRef.surah) {
  const trimmed = String(rawValue || '').trim();
  const pageMatch = trimmed.match(/^(?:h(?:al(?:aman)?)?|p(?:age)?)\s*(\d{1,3})$/iu);
  if (pageMatch) return { page: Number(pageMatch[1]) };
  const match = trimmed.match(/^(\d{1,3})(?:(?:\s*[:.,/\-]\s*|\s+)(\d{1,3}))?$/u);
  if (!match) return null;
  return match[2] === undefined
    ? { surah: Number(selectedSurah), ayah: Number(match[1]) }
    : { surah: Number(match[1]), ayah: Number(match[2]) };
}

export function jumpToQuranReference() {
  const reference = parseQuranJumpReference(quranReaderDom.jumpInput.value);
  if (!reference) {
    showQuranSearchFeedback('Isi nomor ayat, surah dan ayat (19,1), atau halaman (h23).');
    return;
  }
  if (reference.page !== undefined) {
    const pg = Number(reference.page);
    if (pg < 1 || pg > 604) {
      showQuranSearchFeedback('Nomor halaman harus di antara 1 sampai 604.');
      return;
    }
    renderQuranPage(pg, null);
    quranReaderDom.jumpInput.value = '';
    showQuranSearchFeedback('');
    closeQuranSearchOverlay();
    return;
  }
  const surahNum = reference.surah;
  const ayahNum = reference.ayah;
  if (surahNum < 1 || surahNum > 114 || ayahNum < 1 || ayahNum > SURAHS_114[surahNum - 1].ayahs) {
    showQuranSearchFeedback('Nomor surah atau ayat tidak tersedia.');
    return;
  }
  const targetPg = estimatePageForSurahAyah(surahNum, ayahNum);
  renderQuranPage(targetPg, { surah: surahNum, ayah: ayahNum });
  quranReaderDom.jumpInput.value = '';
  showQuranSearchFeedback('');
  closeQuranSearchOverlay();
}

export function syncBottomNavPill() {
  const overlayOpen = dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden');
  const quranOpen = quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden');
  const activeView = quranOpen ? 'quran' : (overlayOpen ? uiState.activeSettingsCategory : 'home');
  document.querySelectorAll('#appBottomNav .nav-pill-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.navView === activeView);
  });
}

export function scheduleQuranScrollSync() {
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
}
