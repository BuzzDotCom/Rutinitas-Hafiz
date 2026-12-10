import { _alignProtos } from '../lib/vm-compat.js';
import { toMinutes, minutesToHHMM, formatStepDur } from '../lib/time.js';
import { DEFAULT_MANUAL_PRAYER_TIMES } from '../state/constants.js';
import { QURAN_30_JUZ } from '../data/mushaf.js';
import { appState } from '../state/store.js';
import { parsePriorJuzList, normalizeSabaqState, getPageLineBounds, getPageDivisionLineRange, buildLineGroupSpans, getPageLineCumRange, mergeCumRanges, getPagesAndPartialsHighlight, getPagesAndPartialsCumRanges, createLinePartialSpan, makePageLineRanges, getSabaqHighlight, getSabaqCumRanges, getSabaqTargetNote, describeCurrentSabaqUnit, getPartialStartLine, getPartialEndLine } from './sabaq-engine.js';
import { getSabqiListHighlight, getSabqiListCumRanges, formatRolling7DaySabqi, getSabqiRangeSummary, getValidSabqiHistory, getSabqiCoveredPageSet, computeConservedPartialSpans, getAllPartialPageSpans, getUnclampedGraduatedNewPage, getGraduatedFullPages } from './sabqi-engine.js';

/**
 * ============================================================================
 * 4. MESIN HIFZ UMUM (< 7 JUZ & > 7 JUZ, PRIOR JUZ, PACE 10/20P & 1J/2J)
 * ============================================================================
 */
export function resolveAutoHifzPhase(sabaqState, sabqiHist, priorJuzList = undefined, stateOverride = null) {
  const sabaqNorm = normalizeSabaqState(sabaqState);
  const sabaqDesc = describeCurrentSabaqUnit(sabaqNorm);
  const refState = stateOverride || appState;
  const gradFullPages = getGraduatedFullPages(sabqiHist, sabaqDesc, sabaqNorm, refState);
  const moreThanSevenJuz = hasMoreThan141MemorizedPages(
    sabaqNorm,
    gradFullPages,
    priorJuzList === undefined ? ((refState && refState.priorJuzList) || []) : priorJuzList
  );
  const fullMushafTarget = sabaqNorm.rangeStartPage === 1 && sabaqNorm.rangeEndPage === 604;
  if (moreThanSevenJuz || (fullMushafTarget && Number(sabaqDesc.approxPage) > 141)) return 4;
  return 3;
}

export function getActiveLVPace() {
  return (appState && appState.lvMaghribEnabled && Number(appState.lvPace) === 20) ? 20 : 10;
}

export function buildLVManzilPool(gradOrMaxGrad, priorJuzList, rangeStartPage = 1, rangeEndPage = 604) {
  const pageSet = new Set();
  const start = Math.max(1, Math.min(604, Math.round(Number(rangeStartPage) || 1)));
  const end = Math.max(start, Math.min(604, Math.round(Number(rangeEndPage) || 604)));
  if (Array.isArray(gradOrMaxGrad)) {
    gradOrMaxGrad.forEach((p) => {
      const pg = Number(p);
      if (Number.isFinite(pg) && pg >= start && pg <= end) pageSet.add(pg);
    });
  } else {
    for (let p = start; p <= Math.min(end, Number(gradOrMaxGrad) || 0); p += 1) pageSet.add(p);
  }
  parsePriorJuzList(priorJuzList).forEach((jNum) => {
    const jObj = QURAN_30_JUZ[jNum - 1];
    if (!jObj) return;
    const [a, b] = jObj.pages.split('–').map(Number);
    for (let p = a; p <= b; p += 1) pageSet.add(p);
  });
  return Array.from(pageSet).sort((a, b) => a - b);
}

export function getLVManzilContext(stateOverride = null) {
  const refState = stateOverride || appState;
  const sabaq = normalizeSabaqState(refState.sabaq);
  const sd = describeCurrentSabaqUnit(sabaq);
  const gradFullPages = getGraduatedFullPages(refState.sabqiHistory, sd, sabaq, refState);
  const maxGrad = gradFullPages.length ? gradFullPages[gradFullPages.length - 1] : 0;
  const partials = getAllPartialPageSpans(refState.sabqiHistory, sd, refState)
    .filter((ps) => ps && ps.page >= sabaq.rangeStartPage && ps.page <= sabaq.rangeEndPage);
  const priorList = parsePriorJuzList(refState.priorJuzList);
  const partial = partials[0] || null;
  return _alignProtos({
    maxGrad,
    gradFullPages,
    partial,
    partials,
    priorList,
    rangeStartPage: sabaq.rangeStartPage,
    rangeEndPage: sabaq.rangeEndPage,
    pool: buildLVManzilPool(gradFullPages, priorList, sabaq.rangeStartPage, sabaq.rangeEndPage)
  });
}

export function getMemorizedPageSet(sabaqInput, graduatedPageOrList, priorJuzList = []) {
  const sabaq = normalizeSabaqState(sabaqInput);
  const pages = new Set();
  parsePriorJuzList(priorJuzList).forEach((jNum) => {
    const juz = QURAN_30_JUZ[jNum - 1];
    if (!juz) return;
    const [start, end] = juz.pages.split('–').map(Number);
    for (let page = start; page <= end; page += 1) pages.add(page);
  });
  if (Array.isArray(graduatedPageOrList)) {
    graduatedPageOrList.forEach((p) => {
      const pg = Number(p);
      if (Number.isFinite(pg) && pg >= sabaq.rangeStartPage && pg <= sabaq.rangeEndPage) pages.add(pg);
    });
  } else {
    const graduatedEnd = Math.min(sabaq.rangeEndPage, Math.max(0, Number(graduatedPageOrList) || 0));
    for (let page = sabaq.rangeStartPage; page <= graduatedEnd; page += 1) pages.add(page);
  }
  return pages;
}

export function hasMoreThan141MemorizedPages(sabaqInput, graduatedPageOrList, priorJuzList = []) {
  const sabaq = normalizeSabaqState(sabaqInput);
  const ranges = [];
  parsePriorJuzList(priorJuzList).forEach((jNum) => {
    const juz = QURAN_30_JUZ[jNum - 1];
    if (!juz) return;
    const [start, end] = juz.pages.split('–').map(Number);
    ranges.push([start, end]);
  });
  if (Array.isArray(graduatedPageOrList)) {
    const sorted = graduatedPageOrList
      .map(Number)
      .filter((pg) => Number.isFinite(pg) && pg >= sabaq.rangeStartPage && pg <= sabaq.rangeEndPage)
      .sort((a, b) => a - b);
    let rs = null;
    let re = null;
    sorted.forEach((pg) => {
      if (rs === null) { rs = pg; re = pg; }
      else if (pg <= re + 1) re = Math.max(re, pg);
      else { ranges.push([rs, re]); rs = pg; re = pg; }
    });
    if (rs !== null) ranges.push([rs, re]);
  } else {
    const graduatedEnd = Math.min(sabaq.rangeEndPage, Math.max(0, Number(graduatedPageOrList) || 0));
    if (graduatedEnd >= sabaq.rangeStartPage) ranges.push([sabaq.rangeStartPage, graduatedEnd]);
  }
  ranges.sort((a, b) => a[0] - b[0]);

  let mergedStart = null;
  let mergedEnd = null;
  let count = 0;
  for (const [start, end] of ranges) {
    if (mergedStart === null) {
      mergedStart = start;
      mergedEnd = end;
    } else if (start <= mergedEnd + 1) {
      mergedEnd = Math.max(mergedEnd, end);
    } else {
      count += mergedEnd - mergedStart + 1;
      if (count > 141) return true;
      mergedStart = start;
      mergedEnd = end;
    }
  }
  return mergedStart !== null && count + mergedEnd - mergedStart + 1 > 141;
}

export function groupPageRuns(pages) {
  const runs = [];
  pages.forEach((pg) => {
    const last = runs[runs.length - 1];
    if (last && pg === last[1] + 1) last[1] = pg; else runs.push([pg, pg]);
  });
  return runs.map((r) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`)).join(' & ');
}

export function resolveLVManzilIndex(ctx, cursorPage) {
  const pool = ctx.pool;
  if (!pool.length) return 0;
  const c = Number(cursorPage);
  if (!Number.isFinite(c) || c < 1) return 0;
  const exact = pool.indexOf(c);
  if (exact >= 0) return exact;
  const nextGe = pool.findIndex((p) => p >= c);
  return nextGe >= 0 ? nextGe : 0;
}

export function getLVManzilSlice(ctx, cursorPage, ahead = 0, paceOverride = null) {
  const pool = ctx.pool;
  const len = pool.length;
  const pace = Number.isFinite(Number(paceOverride)) && paceOverride !== null
    ? (Number(paceOverride) === 20 ? 20 : 10)
    : getActiveLVPace();
  if (len === 0) {
    return { pages: [], startPage: null, endPage: null, count: 0, pace, poolSize: 0, totalPages: 0, cycleDays: 1, passNo: 1, nextPage: null, wraps: false };
  }
  const cycleDays = Math.max(1, Math.ceil(len / pace));
  let idx = resolveLVManzilIndex(ctx, cursorPage);
  const steps = Math.max(0, Math.round(Number(ahead) || 0));
  for (let s = 0; s < steps; s += 1) {
    const nxt = idx + pace;
    idx = nxt >= len ? 0 : nxt;
  }
  const endIdx = Math.min(len, idx + pace);
  const pages = pool.slice(idx, endIdx);
  const nextIdx = (idx + pace >= len) ? 0 : idx + pace;
  const passNo = Math.min(cycleDays, Math.floor(idx / pace) + 1);
  return {
    pages,
    startPage: pages[0],
    endPage: pages[pages.length - 1],
    count: pages.length,
    pace,
    poolSize: len,
    totalPages: len,
    cycleDays,
    passNo,
    nextPage: pool[nextIdx],
    wraps: false
  };
}

export function alignLVManzilCursor(ctx, cursorPage, paceOverride = null) {
  if (!ctx || !Array.isArray(ctx.pool) || ctx.pool.length === 0) return null;
  const pace = Number.isFinite(Number(paceOverride)) && paceOverride !== null
    ? (Number(paceOverride) === 20 ? 20 : 10)
    : getActiveLVPace();
  const idx = resolveLVManzilIndex(ctx, cursorPage);
  return ctx.pool[Math.floor(idx / pace) * pace];
}

export function advanceLowVolumeManzilCursor() {
  const ctx = getLVManzilContext();
  const len = ctx.pool.length;
  if (len === 0) { appState.lvManzilPage = null; return; }
  const pace = getActiveLVPace();
  const idx = resolveLVManzilIndex(ctx, appState.lvManzilPage);
  const nextIdx = (idx + pace >= len) ? 0 : Math.floor((idx + pace) / pace) * pace;
  appState.lvManzilPage = ctx.pool[nextIdx];
}

export function shiftLowVolumeManzilCursor(delta) {
  const ctx = getLVManzilContext();
  const len = ctx.pool.length;
  if (len === 0) { appState.lvManzilPage = null; return; }
  const pace = getActiveLVPace();
  const cycleDays = Math.max(1, Math.ceil(len / pace));
  const idx = resolveLVManzilIndex(ctx, appState.lvManzilPage);
  const aligned = Math.floor(idx / pace) * pace;
  let targetIdx;
  if (delta >= 0) {
    const nxt = aligned + delta * pace;
    targetIdx = nxt >= len ? 0 : nxt;
  } else {
    targetIdx = aligned === 0 ? (cycleDays - 1) * pace : Math.max(0, aligned + delta * pace);
  }
  appState.lvManzilPage = ctx.pool[targetIdx];
}

export function getHighVolumeMemorizedJuzList(graduatedPage, partialSpan = null, priorJuzList = [], targetRange = null, conservedMap = null, excludedSabqiPages = null) {
  const roster = [];
  const priorSet = new Set(parsePriorJuzList(priorJuzList));
  const conserved = (conservedMap && typeof conservedMap === 'object') ? conservedMap : {};
  const sabqiExcluded = excludedSabqiPages instanceof Set ? excludedSabqiPages : null;
  const rangeStartPage = Math.max(1, Math.min(604, Math.round(Number(targetRange && targetRange.startPage) || 1)));
  const rangeEndPage = Math.max(rangeStartPage, Math.min(604, Math.round(Number(targetRange && targetRange.endPage) || 604)));
  const partialList = Array.isArray(partialSpan)
    ? partialSpan.filter(Boolean)
    : (partialSpan ? [partialSpan] : []);
  const primaryPartial = partialList.find((ps) => ps.page === graduatedPage) || partialList[0] || null;
  const effectiveGraduatedPage = (primaryPartial && primaryPartial.page === graduatedPage)
    ? graduatedPage - 1
    : graduatedPage;

  const allConserved = {};
  const allConservedLists = {};
  const fromConservedPages = new Set();
  // [FIX-SABQI-OVERLAP-P4] Halaman yang masih tercakup sabqiHistory (sabqiExcluded) tidak boleh mengambil
  // watermark mentah dari conserved (computeConservedPartialSpans); hanya interval sisa hasil pengurangan
  // Sabqi di partialList (dari getAllPartialPageSpans) yang sah masuk ke Manzil Fase 4.
  Object.keys(conserved).forEach((k) => {
    const pg = Number(k);
    if (Number.isFinite(pg) && pg >= rangeStartPage && pg <= rangeEndPage && pg <= graduatedPage
        && !(sabqiExcluded && sabqiExcluded.has(pg)) && conserved[k]) {
      allConserved[pg] = conserved[k];
      allConservedLists[pg] = [conserved[k]];
      fromConservedPages.add(pg);
    }
  });
  partialList.forEach((ps) => {
    if (ps && ps.page >= rangeStartPage && ps.page <= rangeEndPage && !fromConservedPages.has(ps.page)) {
      if (!allConserved[ps.page]) {
        allConserved[ps.page] = ps;
        allConservedLists[ps.page] = [ps];
      } else {
        allConservedLists[ps.page].push(ps);
      }
    }
  });
  const conservedNums = Object.keys(allConservedLists).map(Number).sort((a, b) => a - b);

  for (let i = 0; i < 30; i++) {
    const jObj = QURAN_30_JUZ[i];
    const [startStr, endStr] = jObj.pages.split('–');
    const startPg = Number(startStr);
    const endPg = Number(endStr);

    if (priorSet.has(jObj.juz)) {
      const allJuzPages = [];
      for (let p = startPg; p <= endPg; p += 1) allJuzPages.push(p);
      roster.push({ ...jObj, isPartial: false, fullPagesList: allJuzPages, partialSpans: [] });
      continue;
    }
    const learnedStart = Math.max(startPg, rangeStartPage);
    const learnedEnd = Math.min(endPg, rangeEndPage, effectiveGraduatedPage);
    const fullPages = [];
    if (learnedEnd >= learnedStart) {
      for (let p = learnedStart; p <= learnedEnd; p += 1) {
        if (!Object.prototype.hasOwnProperty.call(conserved, p)
            && !Object.prototype.hasOwnProperty.call(allConservedLists, p)
            && !(sabqiExcluded && sabqiExcluded.has(p))) fullPages.push(p);
      }
    }
    const jPartials = [];
    conservedNums
      .filter((pg) => pg >= startPg && pg <= endPg)
      .forEach((pg) => {
        allConservedLists[pg].forEach((sp) => jPartials.push(sp));
      });

    if (fullPages.length) {
      const firstPg = fullPages[0];
      const lastPg = fullPages[fullPages.length - 1];
      const isFullJuz = firstPg === startPg && lastPg >= endPg && fullPages.length === (endPg - startPg + 1) && jPartials.length === 0;
      roster.push({
        juz: jObj.juz,
        pages: groupPageRuns(fullPages),
        fullPagesList: fullPages,
        start: firstPg === startPg ? jObj.start : `Halaman ${firstPg}`,
        end: lastPg === endPg ? jObj.end : `Halaman ${lastPg}`,
        isPartial: !isFullJuz,
        partialSpans: jPartials,
        partialSpan: jPartials.length ? jPartials[jPartials.length - 1] : undefined
      });
    } else if (jPartials.length) {
      const lastPs = jPartials[jPartials.length - 1];
      roster.push({
        juz: jObj.juz,
        pages: Array.from(new Set(jPartials.map((ps) => ps.page))).join(' & '),
        fullPagesList: [],
        start: jObj.start,
        end: `Halaman ${lastPs.page}`,
        isPartial: true,
        onlyPartialPage: jPartials.length === 1,
        partialSpans: jPartials,
        partialSpan: lastPs
      });
    }
  }

  return roster.sort((a, b) => a.juz - b.juz);
}

export function getHVContext(stateOverride = null) {
  const refState = stateOverride || appState;
  const sabaq = normalizeSabaqState(refState.sabaq);
  const desc = describeCurrentSabaqUnit(sabaq);
  const grad = getUnclampedGraduatedNewPage(refState.sabqiHistory, desc, sabaq, refState);
  const partials = getAllPartialPageSpans(refState.sabqiHistory, desc, refState)
    .filter((ps) => ps && ps.page >= sabaq.rangeStartPage && ps.page <= sabaq.rangeEndPage);
  const mergedConserved = computeConservedPartialSpans(
    refState.sabqiHistory,
    desc,
    (refState && refState.conservedPartialSpans) || {},
    sabaq
  );
  partials.forEach((ps) => { if (ps && ps.page && !mergedConserved[ps.page]) mergedConserved[ps.page] = ps; });
  const sabqiPages = getSabqiCoveredPageSet(refState.sabqiHistory, sabaq.rangeStartPage, sabaq.rangeEndPage);
  return {
    grad,
    partial: partials,
    priorList: parsePriorJuzList(refState.priorJuzList),
    targetRange: { startPage: sabaq.rangeStartPage, endPage: sabaq.rangeEndPage },
    conservedMap: mergedConserved,
    sabqiPages
  };
}

export function getHighVolumeDailyRange(dayNumber, juzPerDay, graduatedPage = 141, nextJuz = null, partialSpan = null, manzilAhead = 0, priorJuzList = [], targetRange = null, conservedMap = null, excludedSabqiPages = null) {
  const pace = Number(juzPerDay) === 2 ? 2 : 1;
  const roster = getHighVolumeMemorizedJuzList(graduatedPage, partialSpan, priorJuzList, targetRange, conservedMap, excludedSabqiPages);
  if (roster.length === 0) {
    return {
      cycleDay: 1, cycleTotal: 1, count: 0, firstJuz: null, nextJuz: null,
      juzLabel: 'Belum ada Juz di Manzil', pagesLabel: '—', ayahRange: 'Selesaikan 7 hari Sabqi atau isi Juz Hafalan Lama',
      startText: null, startSub: null, finishText: null, finishSub: null, j1PartialNote: '',
      dawnPart: { label: 'Manzil Subuh', pages: '—', ayahRange: 'Belum ada', startText: null, startSub: null, finishText: null, finishSub: null },
      maghribPart: { label: 'Manzil Maghrib', pages: '—', ayahRange: 'Belum ada', startText: null, startSub: null, finishText: null, finishSub: null }
    };
  }

  let startIdx;
  const hasCursor = nextJuz !== null && nextJuz !== undefined && Number.isFinite(Number(nextJuz)) && Number(nextJuz) >= 1;
  if (hasCursor) {
    const found = roster.findIndex((jObj) => jObj.juz >= Number(nextJuz));
    startIdx = found === -1 ? 0 : found;
  } else {
    const defaultPassDays = Math.ceil(roster.length / pace);
    startIdx = (((Math.max(1, Number(dayNumber) || 1) - 1) % defaultPassDays)) * pace;
  }
  if (manzilAhead > 0 && roster.length > 0) startIdx = (startIdx + manzilAhead * pace) % roster.length;

  const totalDays = (pace === 2 && roster.length % 2 === 1 && startIdx % 2 === 1)
    ? Math.floor(roster.length / 2)
    : Math.ceil(roster.length / pace);
  const cycleDay = Math.floor(startIdx / pace) + 1;

  const getPartialsOf = (j) => (Array.isArray(j.partialSpans) && j.partialSpans.length
    ? j.partialSpans
    : (j.partialSpan ? [j.partialSpan] : []));
  const getFullPagesOf = (j) => (Array.isArray(j && j.fullPagesList) ? j.fullPagesList : []);
  const isOnlyPartialPages = (j) => Boolean(j.onlyPartialPage) || (getPartialsOf(j).length > 0 && getFullPagesOf(j).length === 0);
  const partialTail = (j) => {
    if (isOnlyPartialPages(j)) return '';
    const ps = getPartialsOf(j);
    return ps.length ? ` + halaman ${ps.map((x) => x.page).join(' & ')}` : '';
  };
  const pagesText = (j) => {
    const ps = getPartialsOf(j);
    if (j.onlyPartialPage) return `Halaman ${j.partialSpan.page}`;
    if (isOnlyPartialPages(j)) return `Halaman ${ps.map((x) => x.page).join(' & ')}`;
    const base = `Halaman ${j.pages}`;
    return ps.length ? `${base} + halaman ${ps.map((x) => x.page).join(' & ')}` : base;
  };
  const ayahText = (j) => {
    const ps = getPartialsOf(j);
    if (j.onlyPartialPage) return `halaman ${j.partialSpan.page} · ${j.partialSpan.label}`;
    if (isOnlyPartialPages(j)) return ps.map((x) => `halaman ${x.page} · ${x.label}`).join(' & ');
    const base = `${j.start} → ${j.end}`;
    return ps.length ? `${base} + ${ps.map((x) => `halaman ${x.page} · ${x.label}`).join(' & ')}` : base;
  };
  const juzName = (j) => (j.isPartial ? `Juz ${j.juz} (halaman ${j.pages}${partialTail(j)})` : `Juz ${j.juz}`);
  // [FIX-P4-MULTI-PARTIAL-HL] Gunakan isOnlyPartialPages(j) agar Juz berisi >=2 halaman parsial tanpa halaman penuh
  // tidak ikut mengekspansi nomor halaman menjadi 15 baris penuh pada cumRanges/lineRanges.
  const fullCumRangesOfJuz = (j) => getPagesAndPartialsCumRanges(
    isOnlyPartialPages(j) ? [] : getFullPagesOf(j),
    getPartialsOf(j)
  );
  const fullHighlightOfJuz = (j) => getPagesAndPartialsHighlight(
    isOnlyPartialPages(j) ? [] : getFullPagesOf(j),
    getPartialsOf(j)
  );
  const buildSpansForRosterJuz = (j) => buildLineGroupSpans(
    isOnlyPartialPages(j) ? [] : getFullPagesOf(j),
    getPartialsOf(j)
  );
  const splitSingleJuz = (j) => {
    const ps = getPartialsOf(j);
    // [FIX-P4-SPLIT-PARTIAL-START] Gunakan getPartialStartLine (bukan hardcoded Baris 1) agar halaman awal surah
    // (mis. Hal. 582 Baris 1-2 judul + Basmalah, ayat mulai Baris 3) tidak memecah bagian Subuh ke baris kosong tanpa ayat.
    if (j.onlyPartialPage) {
      const p = j.partialSpan.page;
      const startLn = getPartialStartLine(j.partialSpan);
      const endLn = Math.max(startLn, getPartialEndLine(j.partialSpan));
      const midLn = Math.max(startLn, Math.floor((startLn + endLn) / 2));
      const magStartLn = startLn < endLn ? Math.min(endLn, midLn + 1) : startLn;
      const dawnSpans = buildLineGroupSpans([], [createLinePartialSpan(p, startLn, midLn)]);
      const magSpans = buildLineGroupSpans([], [createLinePartialSpan(p, magStartLn, endLn)]);
      return {
        dawnPart: { label: `Juz ${j.juz} · halaman ${p} Atas`, pages: `Halaman ${p} (${j.partialSpan.label})`, ayahRange: `halaman ${p} Atas · ${j.partialSpan.label}`, partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPageLineCumRange(p, startLn, p, midLn), lineRanges: makePageLineRanges(p, startLn, p, midLn), ayahCumRanges: [] },
        maghribPart: { label: `Juz ${j.juz} · halaman ${p} Bawah`, pages: `Halaman ${p} (${j.partialSpan.label})`, ayahRange: `halaman ${p} Bawah · ${j.partialSpan.label}`, partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPageLineCumRange(p, magStartLn, p, endLn), lineRanges: makePageLineRanges(p, magStartLn, p, endLn), ayahCumRanges: [] }
      };
    }
    if (isOnlyPartialPages(j) && ps.length >= 2) {
      const splitAt = Math.ceil(ps.length / 2);
      const dPs = ps.slice(0, splitAt);
      const mPs = ps.slice(splitAt);
      const dList = dPs.map((x) => x.page).join(' & ');
      const mList = mPs.map((x) => x.page).join(' & ');
      const dawnSpans = buildLineGroupSpans([], dPs);
      const magSpans = buildLineGroupSpans([], mPs);
      return {
        dawnPart: { label: `Juz ${j.juz} · halaman ${dList}`, pages: `Halaman ${dList}`, ayahRange: dPs.map((x) => `halaman ${x.page} · ${x.label}`).join(' & '), partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPagesAndPartialsCumRanges([], dPs), ...getPagesAndPartialsHighlight([], dPs) },
        maghribPart: { label: `Juz ${j.juz} · halaman ${mList}`, pages: `Halaman ${mList}`, ayahRange: mPs.map((x) => `halaman ${x.page} · ${x.label}`).join(' & '), partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPagesAndPartialsCumRanges([], mPs), ...getPagesAndPartialsHighlight([], mPs) }
      };
    }
    const fullPages = getFullPagesOf(j);
    if (fullPages.length === 1) {
      const p = fullPages[0];
      const pMax = getPageLineBounds(p).totalLines;
      if (!ps.length) {
        // [FIX-LINE-BOUNDS-CLAMP] Gunakan getPageDivisionLineRange alih-alih 8/9/15 hardcoded agar Hal. 1–2 tetap valid (<= 8).
        const dDiv = getPageDivisionLineRange(p, 'half_page', 0);
        const mDiv = getPageDivisionLineRange(p, 'half_page', 1);
        const dawnSpans = buildLineGroupSpans([], [createLinePartialSpan(p, dDiv.startLine, dDiv.endLine)]);
        const magSpans = buildLineGroupSpans([], [createLinePartialSpan(p, mDiv.startLine, mDiv.endLine)]);
        return {
          dawnPart: { label: `Juz ${j.juz} · halaman ${p} Atas`, pages: `Halaman ${p} Atas`, ayahRange: `${j.start} → Tengah halaman ${p}`, partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPageLineCumRange(p, dDiv.startLine, p, dDiv.endLine), lineRanges: makePageLineRanges(p, dDiv.startLine, p, dDiv.endLine), ayahCumRanges: [] },
          maghribPart: { label: `Juz ${j.juz} · halaman ${p} Bawah`, pages: `Halaman ${p} Bawah`, ayahRange: `Tengah halaman ${p} → ${j.end}`, partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPageLineCumRange(p, mDiv.startLine, p, mDiv.endLine), lineRanges: makePageLineRanges(p, mDiv.startLine, p, mDiv.endLine), ayahCumRanges: [] }
        };
      }
      const lead = ps.filter((x) => x.page < p);
      const trail = ps.filter((x) => x.page > p);
      if (lead.length && !trail.length) {
        const dList = lead.map((x) => x.page).join(' & ');
        const dawnSpans = buildLineGroupSpans([], lead);
        const magSpans = buildLineGroupSpans([p], []);
        return {
          dawnPart: { label: `Juz ${j.juz} · halaman ${dList}`, pages: `Halaman ${dList}`, ayahRange: lead.map((x) => `halaman ${x.page} · ${x.label}`).join(' & '), partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPagesAndPartialsCumRanges([], lead), ...getPagesAndPartialsHighlight([], lead) },
          maghribPart: { label: `Juz ${j.juz} · halaman ${p}`, pages: `Halaman ${p}`, ayahRange: `${j.start} → ${j.end}`, partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPagesAndPartialsCumRanges([p], []), ...getPagesAndPartialsHighlight([p], []) }
        };
      }
      if (trail.length && !lead.length) {
        const mList = trail.map((x) => x.page).join(' & ');
        const dawnSpans = buildLineGroupSpans([p], []);
        const magSpans = buildLineGroupSpans([], trail);
        return {
          dawnPart: { label: `Juz ${j.juz} · halaman ${p}`, pages: `Halaman ${p}`, ayahRange: `${j.start} → ${j.end}`, partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPagesAndPartialsCumRanges([p], []), ...getPagesAndPartialsHighlight([p], []) },
          maghribPart: { label: `Juz ${j.juz} · halaman ${mList}`, pages: `Halaman ${mList}`, ayahRange: trail.map((x) => `halaman ${x.page} · ${x.label}`).join(' & '), partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPagesAndPartialsCumRanges([], trail), ...getPagesAndPartialsHighlight([], trail) }
        };
      }
      const leadList = lead.map((x) => x.page).join(' & ');
      const trailList = trail.map((x) => x.page).join(' & ');
      const dawnSpans = buildLineGroupSpans([p], lead);
      const magSpans = buildLineGroupSpans([], trail);
      return {
        dawnPart: { label: `Juz ${j.juz} · halaman ${leadList} + ${p}`, pages: `Halaman ${leadList} + ${p}`, ayahRange: `${lead.map((x) => `halaman ${x.page} · ${x.label}`).join(' & ')} + ${j.start} → ${j.end}`, partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPagesAndPartialsCumRanges([p], lead), ...getPagesAndPartialsHighlight([p], lead) },
        maghribPart: { label: `Juz ${j.juz} · halaman ${trailList}`, pages: `Halaman ${trailList}`, ayahRange: trail.map((x) => `halaman ${x.page} · ${x.label}`).join(' & '), partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPagesAndPartialsCumRanges([], trail), ...getPagesAndPartialsHighlight([], trail) }
      };
    }
    const splitAt = Math.ceil(fullPages.length / 2);
    const dawnPages = fullPages.slice(0, splitAt);
    const magPages = fullPages.slice(splitAt);
    const attachAnchor = (psPage) => {
      let anchor = null;
      for (let i = 0; i < fullPages.length; i += 1) {
        if (fullPages[i] <= psPage) anchor = fullPages[i];
        else break;
      }
      return anchor !== null ? anchor : fullPages[0];
    };
    const dawnPs = ps.filter((x) => dawnPages.includes(attachAnchor(x.page)));
    const magPs = ps.filter((x) => !dawnPs.includes(x));
    const dawnRun = groupPageRuns(dawnPages);
    const magRun = groupPageRuns(magPages);
    const dawnTail = dawnPs.length ? ` + halaman ${dawnPs.map((x) => x.page).join(' & ')}` : '';
    const magTail = magPs.length ? ` + halaman ${magPs.map((x) => x.page).join(' & ')}` : '';
    const dawnSpans = buildLineGroupSpans(dawnPages, dawnPs);
    const magSpans = buildLineGroupSpans(magPages, magPs);
    const dawnAyahBase = `${j.start} → Akhir halaman ${dawnPages[dawnPages.length - 1]}`;
    const dawnAyah = dawnPs.length
      ? `${dawnAyahBase} + ${dawnPs.map((x) => `halaman ${x.page} · ${x.label}`).join(' & ')}`
      : dawnAyahBase;
    const magAyahBase = `Awal halaman ${magPages[0]} → ${j.end}`;
    const magAyah = magPs.length
      ? `${magAyahBase} + ${magPs.map((x) => `halaman ${x.page} · ${x.label}`).join(' & ')}`
      : magAyahBase;
    return {
      dawnPart: { label: `Juz ${j.juz} · halaman ${dawnRun}${dawnTail}`, pages: `Halaman ${dawnRun}${dawnTail}`, ayahRange: dawnAyah, partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPagesAndPartialsCumRanges(dawnPages, dawnPs), ...getPagesAndPartialsHighlight(dawnPages, dawnPs) },
      maghribPart: { label: `Juz ${j.juz} · halaman ${magRun}${magTail}`, pages: `Halaman ${magRun}${magTail}`, ayahRange: magAyah, partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPagesAndPartialsCumRanges(magPages, magPs), ...getPagesAndPartialsHighlight(magPages, magPs) }
    };
  };

  if (pace === 2) {
    const j1 = roster[startIdx];
    let j2 = roster[startIdx + 1] || roster[0];
    if (!j2 || j2.juz === j1.juz) j2 = null;
    if (!j2) {
      const split = splitSingleJuz(j1);
      const spans = buildSpansForRosterJuz(j1);
      return {
        cycleDay, cycleTotal: totalDays, count: 1, firstJuz: j1.juz, nextJuz: j1.juz + 1,
        juzLabel: j1.isPartial ? `Juz ${j1.juz} (halaman ${j1.pages}${partialTail(j1)})` : `Juz ${j1.juz} (1 Juz / ~23 halaman)`,
        pagesLabel: pagesText(j1), ayahRange: ayahText(j1),
        startText: spans[0].startText, startSub: spans[0].startSub,
        finishText: spans[0].finishText, finishSub: spans[0].finishSub,
        spans,
        j1PartialNote: '',
        dawnPartialNote: '',
        cumRanges: fullCumRangesOfJuz(j1),
        ...fullHighlightOfJuz(j1),
        dawnPart: split.dawnPart, maghribPart: split.maghribPart
      };
    }
    const isContiguous = j2.juz === j1.juz + 1 && !j1.isPartial && !j2.isPartial;
    const juzHeader = isContiguous ? `Juz ${j1.juz}–${j2.juz} (2 Juz / ~40 halaman)` : `${juzName(j1)} + ${juzName(j2)}`;
    const pagesHeader = isContiguous
      ? `Halaman ${j1.pages.split('–')[0]}–${j2.pages.split('–')[1]}`
      : `${pagesText(j1)} + ${pagesText(j2).replace('Mushaf ', '')}`;
    const j1Spans = buildSpansForRosterJuz(j1);
    const j2Spans = buildSpansForRosterJuz(j2);
    const combinedSpans = buildLineGroupSpans(
      [...(isOnlyPartialPages(j1) ? [] : getFullPagesOf(j1)), ...(isOnlyPartialPages(j2) ? [] : getFullPagesOf(j2))],
      [...getPartialsOf(j1), ...getPartialsOf(j2)]
    );
    const dawnRanges = fullCumRangesOfJuz(j1);
    const magRanges = fullCumRangesOfJuz(j2);
    const dawnHl = fullHighlightOfJuz(j1);
    const magHl = fullHighlightOfJuz(j2);
    return {
      cycleDay, cycleTotal: totalDays, count: 2, firstJuz: j1.juz, nextJuz: j2.juz + 1,
      juzLabel: juzHeader, pagesLabel: pagesHeader,
      ayahRange: `${ayahText(j1)} | ${ayahText(j2)}`,
      startText: combinedSpans[0].startText, startSub: combinedSpans[0].startSub,
      finishText: combinedSpans[0].finishText, finishSub: combinedSpans[0].finishSub,
      spans: combinedSpans,
      j1PartialNote: '',
      cumRanges: mergeCumRanges([...dawnRanges, ...magRanges]),
      lineRanges: [...dawnHl.lineRanges, ...magHl.lineRanges],
      ayahCumRanges: mergeCumRanges([...dawnHl.ayahCumRanges, ...magHl.ayahCumRanges]),
      dawnPart: { label: juzName(j1), pages: pagesText(j1), ayahRange: ayahText(j1), partialCue: '', startText: j1Spans[0].startText, startSub: j1Spans[0].startSub, finishText: j1Spans[0].finishText, finishSub: j1Spans[0].finishSub, spans: j1Spans, cumRanges: dawnRanges, ...dawnHl },
      maghribPart: { label: juzName(j2), pages: pagesText(j2), ayahRange: ayahText(j2), partialCue: '', startText: j2Spans[0].startText, startSub: j2Spans[0].startSub, finishText: j2Spans[0].finishText, finishSub: j2Spans[0].finishSub, spans: j2Spans, cumRanges: magRanges, ...magHl }
    };
  }

  const j = roster[startIdx];
  const split = splitSingleJuz(j);
  const spans = buildSpansForRosterJuz(j);
  return {
    cycleDay, cycleTotal: totalDays, count: 1, firstJuz: j.juz, nextJuz: j.juz + 1,
    juzLabel: j.isPartial ? `Juz ${j.juz} (halaman ${j.pages}${partialTail(j)})` : `Juz ${j.juz} (1 Juz / ~20 halaman)`,
    pagesLabel: pagesText(j), ayahRange: ayahText(j),
    startText: spans[0].startText, startSub: spans[0].startSub,
    finishText: spans[0].finishText, finishSub: spans[0].finishSub,
    spans,
    j1PartialNote: '',
    dawnPartialNote: '',
    cumRanges: fullCumRangesOfJuz(j),
    ...fullHighlightOfJuz(j),
    dawnPart: split.dawnPart, maghribPart: split.maghribPart
  };
}

export function getHighVolumePrevCursor(juzPerDay, graduatedPage, cursor, partialSpan = null, priorJuzList = [], targetRange = null, conservedMap = null, excludedSabqiPages = null) {
  const pace = Number(juzPerDay) === 2 ? 2 : 1;
  const roster = getHighVolumeMemorizedJuzList(graduatedPage, partialSpan, priorJuzList, targetRange, conservedMap, excludedSabqiPages);
  if (!roster.length) return null;
  let idx = roster.findIndex((jObj) => jObj.juz >= Number(cursor));
  if (idx === -1) idx = 0;
  const prev = (((idx - pace) % roster.length) + roster.length) % roster.length;
  return roster[prev].juz;
}

export function advanceHighVolumeManzilCursor() {
  const ctx = getHVContext();
  const r = getHighVolumeDailyRange(appState.phaseDay, appState.HighVolumeJuzPerDay, ctx.grad, appState.hvNextJuz, ctx.partial, 0, ctx.priorList, ctx.targetRange, ctx.conservedMap, ctx.sabqiPages);
  appState.hvNextJuz = r.nextJuz;
  normalizeHighVolumeCursor();
}

export function normalizeHighVolumeCursor(targetState = appState) {
  if (!targetState || Number(targetState.hifzPhase) !== 4) return;
  const ctx = getHVContext(targetState);
  const roster = getHighVolumeMemorizedJuzList(ctx.grad, ctx.partial, ctx.priorList, ctx.targetRange, ctx.conservedMap, ctx.sabqiPages);
  if (!roster.length) { targetState.hvNextJuz = null; return; }
  const cur = Number(targetState.hvNextJuz);
  if (!Number.isFinite(cur) || cur < 1) { targetState.hvNextJuz = roster[0].juz; return; }
  if (!roster.some((j) => j.juz === cur)) {
    const nextEntry = roster.find((j) => j.juz > cur);
    targetState.hvNextJuz = nextEntry ? nextEntry.juz : roster[0].juz;
  }
}

export function hvPace() { return Number(appState.HighVolumeJuzPerDay) === 2 ? 2 : 1; }

export function hvHasMaghribManzil() {
  return Number(appState.hifzPhase) === 4 && (hvPace() === 2 || Boolean(appState.HighVolumeMaghribOn));
}

export function getSabaqPaceWarning(s) {
  const st = normalizeSabaqState(s);
  if (st.mode === 'multi_page' && st.pagesPerDay > 1) {
    return ` ⚠ ${st.pagesPerDay} halaman dalam satu langkah 30 menit (~${Math.round(30 / st.pagesPerDay)} menit per halaman): rawan tidak lancar.`;
  }
  if (st.mode === 'ayah' && st.ayahsPerDay > 15) {
    return ` ⚠ ${st.ayahsPerDay} ayat melebihi ~1 halaman dalam 30 menit: pertimbangkan turunkan target.`;
  }
  return '';
}

export function getDawnHifzWindow(prayerTimes) {
  // Mode Bacaan hanya memakai blok 30 menit di Subuh; Mode Hafalan memakai 90 menit (3 langkah).
  const durationMins = (appState && appState.hifzEnabled) ? 90 : 30;
  const subuhMins = toMinutes(prayerTimes.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh);
  const rawOff = Number(appState && appState.subuhOffsetMins);
  const offsetMins = Number.isFinite(rawOff) ? rawOff : 15;
  const startMins = subuhMins + offsetMins;
  return { startMins, durationMins, windowStart: minutesToHHMM(startMins), windowEnd: minutesToHHMM(startMins + durationMins) };
}

export function getMaghribManzilWindow(prayerTimes) {
  const magMins = toMinutes(prayerTimes.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib);
  const isyaMins = toMinutes(prayerTimes.isya || DEFAULT_MANUAL_PRAYER_TIMES.isya);
  const startMins = magMins + 20;
  const maxBeforeIsya = Math.max(startMins + 20, isyaMins - 5);
  const endMins = Math.min(startMins + 35, maxBeforeIsya);
  return { startMins, endMins, durationMins: Math.max(20, endMins - startMins), startStr: minutesToHHMM(startMins), endStr: minutesToHHMM(endMins) };
}

export function getHifzPrescription(phase, day, dateObj, prayerTimes, manzilAhead = 0, isPreview = false) {
  const isHifzActive = Boolean(appState && appState.hifzEnabled);
  const dawnWin = getDawnHifzWindow(prayerTimes);
  const sabaqState = normalizeSabaqState(appState.sabaq);
  const sabaqDesc = describeCurrentSabaqUnit(sabaqState);
  const targetNote = getSabaqTargetNote(sabaqState);
  const paceWarn = getSabaqPaceWarning(sabaqState).trim();
  // [FIX-FROZEN-TARGETSHORT] Susun ringkasan status stop Sabaq tanpa spasi ganda/berlebih di ujung,
  // agar tidak salah menulis "Perbaiki Sabqi" ketika Sabqi sudah lulus/kosong atau "Manzil Belum ada" saat kolam kosong.
  // [FIX-FROZEN-TARGETSHORT-ACCURATE] hasManzilTarget menandakan adanya target Manzil hari ini (bukan status selesai).
  // Saat Sabaq dihentikan, ringkasan Dzuhur/kustom hanya meminta 'Ulangi ...' untuk bagian yang benar-benar gagal & ada hari ini,
  // tidak menyeret bagian lain yang sudah lulus (MANZIL SELESAI / SABQI SELESAI) maupun target yang kosong.
  const formatFrozenTargetShort = (hasManzilTarget) => {
    const validSabqiCnt = getValidSabqiHistory(appState.sabqiHistory, sabaqState).length;
    const mFailToday = !isPreview && Boolean(appState.manzilFailedToday) && Boolean(hasManzilTarget);
    const sFailToday = !isPreview && Boolean(appState.sabqiFailedToday) && validSabqiCnt > 0;
    if (mFailToday && sFailToday) return 'Ulangi Manzil & Sabqi';
    if (mFailToday) return 'Ulangi Manzil';
    if (sFailToday) return 'Ulangi Sabqi';
    return 'Sabaq Dihentikan';
  };

  const sabaqSingleSpan = sabaqDesc.startText && sabaqDesc.finishText
    ? [{
        startText: sabaqDesc.startText,
        startSub: sabaqDesc.startSub,
        finishText: sabaqDesc.finishText,
        finishSub: sabaqDesc.finishSub,
        startPage: sabaqDesc.startPage || sabaqDesc.approxPage || 1,
        startRef: sabaqDesc.startRef || null
      }]
    : [];

  if (!isHifzActive) {
    // Mode Bacaan: 1 sesi bacaan Subuh tanpa Manzil, Sabqi, audit Minggu, atau freeze.
    const sabaqCumRanges = getSabaqCumRanges(sabaqState);
    const sabaqHl = getSabaqHighlight(sabaqState);
    const readingCue = [sabaqDesc.cue, paceWarn].filter(Boolean).join(' ');
    return {
      phase: 3,
      isReadingOnly: true,
      windowStart: dawnWin.windowStart,
      windowEnd: dawnWin.windowEnd,
      targetShort: sabaqDesc.unitShort,
      targetStart: sabaqDesc.startText,
      targetStartSub: sabaqDesc.startSub,
      targetFinish: sabaqDesc.finishText,
      targetFinishSub: sabaqDesc.finishSub,
      targetSpans: sabaqSingleSpan,
      maxDays: 1,
      displayDay: 1,
      totalSteps: 1,
      maghribPart: null,
      steps: [
        {
          label: 'BACAAN AL-QURAN HARIAN',
          duration: formatStepDur(30),
          durationMins: 30,
          target: sabaqDesc.unitFull,
          startText: sabaqDesc.startText,
          startSub: sabaqDesc.startSub,
          finishText: sabaqDesc.finishText,
          finishSub: sabaqDesc.finishSub,
          spans: sabaqSingleSpan,
          cue: readingCue,
          cumRanges: sabaqCumRanges,
          lineRanges: sabaqHl.lineRanges,
          ayahCumRanges: sabaqHl.ayahCumRanges
        }
      ]
    };
  }

  const p = resolveAutoHifzPhase(appState.sabaq, appState.sabqiHistory);
  const d = Math.max(1, (Number(day) || 1) + (Number(manzilAhead) || 0));
  const isSunday = dateObj.getDay() === 0;
  const isFrozen = Boolean(appState.sabaqFrozen) && (!isPreview || Boolean(appState.sabaqFrozenForNextDay));

  const sabqiText = formatRolling7DaySabqi(appState.sabqiHistory, sabaqState);
  const sabqiInfo = getSabqiRangeSummary(appState.sabqiHistory, sabaqState);
  const sabqiSpans = sabqiInfo.spans || [];
  const sunAuditOnly = isSunday && !sabaqState.sundayNewSabaq;

  // [PURE-READS] Jangan pernah menulis appState.lvManzilPage / hvNextJuz di dalam getHifzPrescription;
  // pemanggilan pratinjau (manzilAhead > 0) akan merusak kursor aktif jika menulis ke appState.
  if (p === 3) {
    const lvCtx = getLVManzilContext();
    const lvMagOn = Boolean(appState.lvMaghribEnabled);
    const lvPace = getActiveLVPace();
    const curLvCursor = (appState.lvManzilPage !== null && appState.lvManzilPage !== undefined)
      ? appState.lvManzilPage
      : (lvCtx.pool.length ? lvCtx.pool[0] : null);
    const slice = getLVManzilSlice(lvCtx, curLvCursor, manzilAhead, lvPace);

    const unlistedPartials = (lvCtx.partials || (lvCtx.partial ? [lvCtx.partial] : []))
      .filter((ps) => ps && !lvCtx.pool.includes(ps.page));
    const attachPageFor = (psPage) => {
      let anchor = null;
      for (let i = 0; i < lvCtx.pool.length; i += 1) {
        if (lvCtx.pool[i] <= psPage) anchor = lvCtx.pool[i];
        else break;
      }
      return anchor !== null ? anchor : (lvCtx.pool.length > 0 ? lvCtx.pool[0] : null);
    };
    const formatPartialsNote = (list, withLabels = true) => list.length
      ? ` + ${list.map((ps) => (withLabels ? `halaman ${ps.page} (${ps.label})` : `halaman ${ps.page}`)).join(' & ')}`
      : '';

    const sliceAttached = slice.poolSize === 0
      ? unlistedPartials
      : unlistedPartials.filter((ps) => slice.pages.includes(attachPageFor(ps.page)));
    const pagesStr = slice.poolSize === 0 ? '' : groupPageRuns(slice.pages);
    const partialNote = formatPartialsNote(sliceAttached, true);
    const partialShortNote = formatPartialsNote(sliceAttached, false);
    const manzilDesc = slice.poolSize === 0
      ? (unlistedPartials.length
          ? `${unlistedPartials.map((ps) => `Halaman ${ps.page} (${ps.label})`).join(' & ')} · Putaran 1/1`
          : `Belum ada Manzil · Mulai halaman ${sabaqDesc.approxPage}`)
      : `Halaman ${pagesStr}${partialNote} (${slice.count} halaman · Putaran ${slice.passNo}/${slice.cycleDays})`;
    // [FIX-P3-MANZIL-LABEL] manzilShort menyertakan halaman parsial jika ada dan menjadi null saat Manzil kosong agar tidak membentuk "+ Manzil Belum ada".
    const manzilShort = slice.poolSize === 0
      ? (unlistedPartials.length > 0 ? `Halaman ${unlistedPartials.map((ps) => ps.page).join(' & ')}` : null)
      : `Halaman ${pagesStr}${partialShortNote}`;

    let dawnPageCount = slice.pages.length;
    let dawnTarget = manzilDesc;
    let dawnSpans = [];
    let dawnCue = '';
    let dawnCumRanges = [];
    let dawnLineRanges = [];
    let dawnAyahCumRanges = [];
    let maghribPart = null;

    if (slice.poolSize === 0) {
      if (unlistedPartials.length) {
        dawnSpans = buildLineGroupSpans([], unlistedPartials);
        dawnCumRanges = getPagesAndPartialsCumRanges([], unlistedPartials);
        const pHl = getPagesAndPartialsHighlight([], unlistedPartials);
        dawnLineRanges = pHl.lineRanges;
        dawnAyahCumRanges = pHl.ayahCumRanges;
      } else {
        dawnCue = 'Belum ada Manzil · Selesaikan Sabqi 7 hari atau isi Juz Hafalan Lama.';
      }
    } else if (lvMagOn && slice.pages.length >= 2) {
      const splitAt = Math.ceil(slice.pages.length / 2);
      const dawnPages = slice.pages.slice(0, splitAt);
      dawnPageCount = dawnPages.length;
      const magPages = slice.pages.slice(splitAt);
      const dawnRun = groupPageRuns(dawnPages);
      const magRun = groupPageRuns(magPages);
      const dawnAttached = sliceAttached.filter((ps) => dawnPages.includes(attachPageFor(ps.page)));
      const magAttached = sliceAttached.filter((ps) => !dawnAttached.includes(ps));
      const magPartialNote = formatPartialsNote(magAttached, true);
      const magShortNote = formatPartialsNote(magAttached, false);

      dawnSpans = buildLineGroupSpans(dawnPages, dawnAttached);
      const magSpans = buildLineGroupSpans(magPages, magAttached);
      dawnCumRanges = getPagesAndPartialsCumRanges(dawnPages, dawnAttached);
      const dawnHl = getPagesAndPartialsHighlight(dawnPages, dawnAttached);
      dawnLineRanges = dawnHl.lineRanges;
      dawnAyahCumRanges = dawnHl.ayahCumRanges;
      dawnTarget = `Halaman ${dawnRun}${formatPartialsNote(dawnAttached, false)} (${dawnPages.length} halaman)`;
      maghribPart = {
        label: `Halaman ${magRun}${magPartialNote}`,
        pages: `Halaman ${magRun}${magShortNote}`,
        ayahRange: `${magPages.length} halaman setelah Maghrib${magPartialNote}`,
        partialCue: '',
        startText: magSpans.length ? magSpans[0].startText : null,
        startSub: magSpans.length ? magSpans[0].startSub : null,
        finishText: magSpans.length ? magSpans[0].finishText : null,
        finishSub: magSpans.length ? magSpans[0].finishSub : null,
        spans: magSpans,
        cumRanges: getPagesAndPartialsCumRanges(magPages, magAttached),
        ...getPagesAndPartialsHighlight(magPages, magAttached)
      };
      dawnCue = `Maghrib · ${maghribPart.label}.`;
    } else {
      dawnSpans = buildLineGroupSpans(slice.pages, sliceAttached);
      dawnCumRanges = getPagesAndPartialsCumRanges(slice.pages, sliceAttached);
      const fullHl = getPagesAndPartialsHighlight(slice.pages, sliceAttached);
      dawnLineRanges = fullHl.lineRanges;
      dawnAyahCumRanges = fullHl.ayahCumRanges;
      dawnCue = '';
    }

    const dawnStart = dawnSpans.length ? dawnSpans[0].startText : null;
    const dawnStartSub = dawnSpans.length ? dawnSpans[0].startSub : null;
    const dawnFinish = dawnSpans.length ? dawnSpans[0].finishText : null;
    const dawnFinishSub = dawnSpans.length ? dawnSpans[0].finishSub : null;

    const sabqiCumRanges = getSabqiListCumRanges(appState.sabqiHistory, sabaqState);
    const sabqiHl = getSabqiListHighlight(appState.sabqiHistory, sabaqState);
    const sabaqCumRanges = getSabaqCumRanges(sabaqState);
    const sabaqHl = getSabaqHighlight(sabaqState);
    let stelvLabel = sabaqDesc.stepTitle;
    let stelvTarget = sabaqDesc.unitFull;
    let stelvStart = sabaqDesc.startText;
    let stelvStartSub = sabaqDesc.startSub;
    let stelvFinish = sabaqDesc.finishText;
    let stelvFinishSub = sabaqDesc.finishSub;
    let stelvSpans = sabaqSingleSpan;
    let stelvCue = [sabaqDesc.cue, paceWarn].filter(Boolean).join(' ');
    let stelvCumRanges = sabaqCumRanges;
    let stelvLineRanges = sabaqHl.lineRanges;
    let stelvAyahCumRanges = sabaqHl.ayahCumRanges;
    let targetShort = manzilShort ? `${sabaqDesc.unitShort} + Manzil ${manzilShort}` : sabaqDesc.unitShort;
    let skipStelv = false;
    let rxTargetStart = sabaqDesc.startText;
    let rxTargetStartSub = sabaqDesc.startSub;
    let rxTargetFinish = sabaqDesc.finishText;
    let rxTargetFinishSub = sabaqDesc.finishSub;
    let rxTargetSpans = sabaqSingleSpan;

    if (isFrozen) {
      skipStelv = true;
      targetShort = formatFrozenTargetShort(slice.poolSize > 0 || unlistedPartials.length > 0);
      rxTargetStart = null;
      rxTargetStartSub = null;
      rxTargetFinish = null;
      rxTargetFinishSub = null;
      rxTargetSpans = [];
    } else if (sunAuditOnly && !sabaqDesc.isCompleted) {
      stelvLabel = '3. AUDIT PEKANAN MINGGU (0 SABAQ BARU)';
      stelvTarget = `Audit Sabqi 7 Hari (${sabqiText}) · Berikutnya: ${sabaqDesc.unitShort}`;
      stelvStart = sabqiInfo.startText;
      stelvStartSub = sabqiInfo.startSub;
      stelvFinish = sabqiInfo.finishText;
      stelvFinishSub = sabqiInfo.finishSub;
      stelvSpans = sabqiSpans;
      stelvCumRanges = sabqiCumRanges;
      stelvLineRanges = sabqiHl.lineRanges;
      stelvAyahCumRanges = sabqiHl.ayahCumRanges;
      stelvCue = targetNote
        ? `${targetNote} · Audit 7 hari (0 Sabaq baru)`
        : (sabqiInfo.startText ? '' : `${sabqiInfo.summary} · Berikutnya: ${sabaqDesc.unitShort}`);
      targetShort = manzilShort ? `Audit Minggu + Manzil ${manzilShort}` : 'Audit Minggu (Belum ada Manzil)';
      rxTargetStart = sabqiInfo.startText;
      rxTargetStartSub = sabqiInfo.startSub;
      rxTargetFinish = sabqiInfo.finishText;
      rxTargetFinishSub = sabqiInfo.finishSub;
      rxTargetSpans = sabqiSpans;
    }

    const hasManzilTarget = slice.poolSize > 0 || unlistedPartials.length > 0;
    const validSabqiCount = getValidSabqiHistory(appState.sabqiHistory, sabaqState).length;
    const totalSteps = skipStelv ? 2 : 3;
    const mDur = skipStelv ? 45 : 30;
    const sDur = skipStelv ? 45 : 30;
    // [FIX-P3-MANZIL-STEP-LABEL] Tampilkan BELUM ADA / HALAMAN PARSIAL saat pool kosong, dan porsi Subuh yang sebenarnya (dawnPageCount) saat dipecah dengan Maghrib.
    const manzilStepLabel = slice.poolSize === 0
      ? (unlistedPartials.length > 0 ? `1. MANZIL (${unlistedPartials.length} HALAMAN PARSIAL)` : '1. MANZIL (BELUM ADA)')
      : (maghribPart
          ? `1. MANZIL (${dawnPageCount} HALAMAN · SUBUH)`
          : (slice.count < lvPace ? `1. MANZIL (${slice.count} HALAMAN)` : `1. MANZIL (${lvPace} HALAMAN/HARI)`));
    const steps = [
      {
        label: manzilStepLabel,
        duration: formatStepDur(mDur),
        durationMins: mDur,
        target: dawnTarget,
        startText: dawnStart,
        startSub: dawnStartSub,
        finishText: dawnFinish,
        finishSub: dawnFinishSub,
        spans: dawnSpans,
        cue: dawnCue,
        cumRanges: dawnCumRanges,
        lineRanges: dawnLineRanges,
        ayahCumRanges: dawnAyahCumRanges,
        hasManzilTarget
      },
      {
        label: '2. SABQI (7 HARI TERAKHIR)',
        duration: formatStepDur(sDur),
        durationMins: sDur,
        target: sabqiInfo.summary || sabqiText,
        startText: sabqiInfo.startText,
        startSub: sabqiInfo.startSub,
        finishText: sabqiInfo.finishText,
        finishSub: sabqiInfo.finishSub,
        spans: sabqiSpans,
        cue: sabqiInfo.startText ? '' : sabqiInfo.summary,
        cumRanges: sabqiCumRanges,
        lineRanges: sabqiHl.lineRanges,
        ayahCumRanges: sabqiHl.ayahCumRanges,
        hasSabqiTarget: validSabqiCount > 0
      }
    ];
    if (!skipStelv) {
      steps.push({
        label: stelvLabel,
        duration: formatStepDur(30),
        durationMins: 30,
        target: stelvTarget,
        startText: stelvStart,
        startSub: stelvStartSub,
        finishText: stelvFinish,
        finishSub: stelvFinishSub,
        spans: stelvSpans,
        cue: stelvCue,
        cumRanges: stelvCumRanges,
        lineRanges: stelvLineRanges,
        ayahCumRanges: stelvAyahCumRanges
      });
    }

    return { phase: 3, windowStart: dawnWin.windowStart, windowEnd: dawnWin.windowEnd, targetShort, targetStart: rxTargetStart, targetStartSub: rxTargetStartSub, targetFinish: rxTargetFinish, targetFinishSub: rxTargetFinishSub, targetSpans: rxTargetSpans, maxDays: slice.cycleDays, displayDay: slice.passNo, totalSteps, manzilSlice: slice, maghribPart, steps };
  }

  const pace = hvPace();
  const hvc = getHVContext();
  const hv = getHighVolumeDailyRange(Math.max(1, Number(day) || 1), pace, hvc.grad, appState.hvNextJuz, hvc.partial, manzilAhead, hvc.priorList, hvc.targetRange, hvc.conservedMap, hvc.sabqiPages);
  const hasMaghrib = hvHasMaghribManzil() && hv.count > 0;

  const sabqiCumRanges = getSabqiListCumRanges(appState.sabqiHistory, sabaqState);
  const sabqiHl = getSabqiListHighlight(appState.sabqiHistory, sabaqState);
  const sabaqCumRanges = getSabaqCumRanges(sabaqState);
  const sabaqHl = getSabaqHighlight(sabaqState);
  let stelvLabel = sabaqDesc.stepTitle;
  let stelvTarget = sabaqDesc.unitFull;
  let stelvStart = sabaqDesc.startText;
  let stelvStartSub = sabaqDesc.startSub;
  let stelvFinish = sabaqDesc.finishText;
  let stelvFinishSub = sabaqDesc.finishSub;
  let stelvSpans = sabaqSingleSpan;
  let stelvCue = [sabaqDesc.cue, paceWarn].filter(Boolean).join(' ');
  let stelvCumRanges = sabaqCumRanges;
  let stelvLineRanges = sabaqHl.lineRanges;
  let stelvAyahCumRanges = sabaqHl.ayahCumRanges;
  let targetShort = '';
  let skipStelv = false;
  let rxTargetStart = sabaqDesc.startText;
  let rxTargetStartSub = sabaqDesc.startSub;
  let rxTargetFinish = sabaqDesc.finishText;
  let rxTargetFinishSub = sabaqDesc.finishSub;
  let rxTargetSpans = sabaqSingleSpan;

  if (isFrozen) {
    skipStelv = true;
    targetShort = formatFrozenTargetShort(hv.count > 0);
    rxTargetStart = null;
    rxTargetStartSub = null;
    rxTargetFinish = null;
    rxTargetFinishSub = null;
    rxTargetSpans = [];
  } else if (sunAuditOnly && !sabaqDesc.isCompleted) {
    stelvLabel = '3. AUDIT PEKANAN MINGGU (0 SABAQ BARU)';
    stelvTarget = `Audit Sabqi 7 Hari (${sabqiText}) · Berikutnya: ${sabaqDesc.unitShort}`;
    stelvStart = sabqiInfo.startText;
    stelvStartSub = sabqiInfo.startSub;
    stelvFinish = sabqiInfo.finishText;
    stelvFinishSub = sabqiInfo.finishSub;
    stelvSpans = sabqiSpans;
    stelvCumRanges = sabqiCumRanges;
    stelvLineRanges = sabqiHl.lineRanges;
    stelvAyahCumRanges = sabqiHl.ayahCumRanges;
    stelvCue = targetNote
      ? `${targetNote} · Audit 7 hari (0 Sabaq baru)`
      : (sabqiInfo.startText ? '' : `${sabqiInfo.summary} · Berikutnya: ${sabaqDesc.unitShort}`);
    // [FIX-P4-EMPTY-MANZIL-LABEL] Cegah pengulangan 'Manzil Belum ada Juz di Manzil' saat roster Fase 4 kosong.
    targetShort = hv.count > 0 ? `Audit Minggu + Manzil ${hv.juzLabel}` : 'Audit Minggu (Belum ada Manzil)';
    rxTargetStart = sabqiInfo.startText;
    rxTargetStartSub = sabqiInfo.startSub;
    rxTargetFinish = sabqiInfo.finishText;
    rxTargetFinishSub = sabqiInfo.finishSub;
    rxTargetSpans = sabqiSpans;
  } else {
    targetShort = hv.count > 0 ? `${sabaqDesc.unitShort} + Manzil ${hv.juzLabel}` : sabaqDesc.unitShort;
  }

  let m1Dur, sDur, sabaqDur;
  if (skipStelv) { m1Dur = hasMaghrib ? 45 : 55; sDur = hasMaghrib ? 45 : 35; sabaqDur = 0; }
  else if (hasMaghrib) { m1Dur = 40; sDur = 20; sabaqDur = 30; }
  else { m1Dur = 45; sDur = 20; sabaqDur = 25; }

  const manzilStepTarget = hasMaghrib
    ? formatManzilReadingTarget(hv.dawnPart.label, hv.dawnPart.pages, hv.dawnPart.ayahRange)
    : formatManzilReadingTarget(hv.juzLabel, hv.pagesLabel, hv.ayahRange);
  const manzilSpans = hv.count === 0 ? [] : (hasMaghrib ? (hv.dawnPart.spans || []) : (hv.spans || []));
  const manzilStepStart = manzilSpans.length ? manzilSpans[0].startText : null;
  const manzilStepStartSub = manzilSpans.length ? manzilSpans[0].startSub : null;
  const manzilStepFinish = manzilSpans.length ? manzilSpans[0].finishText : null;
  const manzilStepFinishSub = manzilSpans.length ? manzilSpans[0].finishSub : null;
  const manzilCumRanges = hv.count === 0 ? [] : (hasMaghrib ? (hv.dawnPart.cumRanges || []) : (hv.cumRanges || []));
  const manzilLineRanges = hv.count === 0 ? [] : (hasMaghrib ? (hv.dawnPart.lineRanges || []) : (hv.lineRanges || []));
  const manzilAyahCumRanges = hv.count === 0 ? [] : (hasMaghrib ? (hv.dawnPart.ayahCumRanges || []) : (hv.ayahCumRanges || []));
  const manzilStepCue = hv.count === 0
    ? 'Belum ada Juz di Manzil · Selesaikan Sabqi 7 hari atau isi Juz Hafalan Lama.'
    : (hasMaghrib
        ? `Maghrib · ${formatManzilTargetHeader(hv.maghribPart.label, hv.maghribPart.pages)}.`
        : '');

  const hasManzilTargetHv = hv.count > 0;
  const validSabqiCountHv = getValidSabqiHistory(appState.sabqiHistory, sabaqState).length;
  const steps = [
    {
      label: hv.count === 0
        ? '1. MANZIL (BELUM ADA)'
        : `1. MANZIL (${formatManzilTargetHeader(hasMaghrib ? hv.dawnPart.label : hv.juzLabel, hasMaghrib ? hv.dawnPart.pages : hv.pagesLabel).toUpperCase()})`,
      duration: formatStepDur(m1Dur),
      durationMins: m1Dur,
      target: manzilStepTarget,
      startText: manzilStepStart,
      startSub: manzilStepStartSub,
      finishText: manzilStepFinish,
      finishSub: manzilStepFinishSub,
      spans: manzilSpans,
      cue: manzilStepCue,
      cumRanges: manzilCumRanges,
      lineRanges: manzilLineRanges,
      ayahCumRanges: manzilAyahCumRanges,
      hasManzilTarget: hasManzilTargetHv
    },
    {
      label: '2. SABQI',
      duration: formatStepDur(sDur),
      durationMins: sDur,
      target: sabqiInfo.summary || sabqiText,
      startText: sabqiInfo.startText,
      startSub: sabqiInfo.startSub,
      finishText: sabqiInfo.finishText,
      finishSub: sabqiInfo.finishSub,
      spans: sabqiSpans,
      cue: sabqiInfo.startText ? '' : sabqiInfo.summary,
      cumRanges: sabqiCumRanges,
      lineRanges: sabqiHl.lineRanges,
      ayahCumRanges: sabqiHl.ayahCumRanges,
      hasSabqiTarget: validSabqiCountHv > 0
    }
  ];
  if (!skipStelv) {
    steps.push({
      label: stelvLabel,
      duration: formatStepDur(sabaqDur),
      durationMins: sabaqDur,
      target: stelvTarget,
      startText: stelvStart,
      startSub: stelvStartSub,
      finishText: stelvFinish,
      finishSub: stelvFinishSub,
      spans: stelvSpans,
      cue: stelvCue,
      cumRanges: stelvCumRanges,
      lineRanges: stelvLineRanges,
      ayahCumRanges: stelvAyahCumRanges
    });
  }

  return { phase: 4, windowStart: dawnWin.windowStart, windowEnd: dawnWin.windowEnd, targetShort, targetStart: rxTargetStart, targetStartSub: rxTargetStartSub, targetFinish: rxTargetFinish, targetFinishSub: rxTargetFinishSub, targetSpans: rxTargetSpans, maxDays: hv.cycleTotal, displayDay: hv.cycleDay, totalSteps: skipStelv ? 2 : 3, hvRange: hv, maghribPart: hasMaghrib ? hv.maghribPart : null, steps };
}

export function formatManzilTargetHeader(label, pages) {
  const rawLabel = String(label || '').trim().replace(/\s+/gu, ' ');
  const cleanLabel = rawLabel.replace(/\s*\(\s*\d+\s*Juz[^)]*\)/giu, '').trim();
  const juzMatch = cleanLabel.match(/Juz\s+\d+(?:\s*[–-]\s*\d+)?/iu);
  const shortLabel = juzMatch ? juzMatch[0] : cleanLabel;
  const pageText = String(pages || '').trim().replace(/\s+/gu, ' ');
  const labelHasPageNumber = /halaman\s+\d/iu.test(cleanLabel);
  if (labelHasPageNumber) {
    if (!juzMatch) return cleanLabel;
    const pageDetail = cleanLabel.slice(juzMatch.index + juzMatch[0].length)
      .trim().replace(/^[·\s]+/u, '').replace(/^\((.*)\)$/u, '$1');
    return pageDetail ? `${shortLabel} · ${pageDetail}` : shortLabel;
  }
  if (!labelHasPageNumber && pageText && pageText !== '—') return `${shortLabel} · ${pageText}`;
  return shortLabel || pageText || 'Target Manzil';
}

export function formatManzilReadingTarget(label, pages, ayahRange) {
  const lines = [formatManzilTargetHeader(label, pages)];
  const ranges = String(ayahRange || '').split(/\s+\|\s+/u).map((part) => part.trim()).filter(Boolean);
  ranges.forEach((range) => lines.push(`Bacaan · ${range}`));
  return lines.join('\n');
}

export function formatReadingTargetForDisplay(targetText) {
  const lines = String(targetText || '').trim().split(/\r?\n/u)
    .map((line) => line.trim().replace(/\s+/gu, ' '))
    .filter(Boolean);
  if (lines.length === 0) return '';
  if (lines.length > 1) return lines.join('\n');
  const text = lines[0];

  const juzMatch = text.match(/^Juz\s+(\d+)\s+\(([^()]*)\)\s*·\s*(.+)$/u);
  if (juzMatch) {
    const juzNumber = Number(juzMatch[1]);
    const juzInfo = QURAN_30_JUZ.find((entry) => entry.juz === juzNumber);
    const endpoints = juzMatch[2].split(/\s+→\s+/u);
    if (juzInfo && endpoints.length === 2) {
      return [
        `Juz ${juzNumber} · Halaman ${juzInfo.pages}`,
        `Mulai · ${endpoints[0]}`,
        `Selesai · ${endpoints[1]}`,
        `Hari ini · ${juzMatch[3]}`
      ].join('\n');
    }
  }

  const pageTargetMatch = text.match(/^Target halaman\s+([\d–-]+)\s*·\s*(.+)$/iu);
  if (pageTargetMatch) {
    return [`Target · Halaman ${pageTargetMatch[1]}`, `Hari ini · ${pageTargetMatch[2]}`].join('\n');
  }

  return text.replace(/\s+·\s+/gu, '\n');
}

// [CUSTOM-HIFZ-VIEW] Menentukan tampilan aktual pada blok kustom bertanda Hafalan (includeHifzTarget: true).
// - Normal (lancar/belum diulang): null -> tampilkan target Sabaq (atau Audit Minggu).
// - Ulangi Manzil: tampilkan rentang Manzil hari ini (gabungan Subuh + Maghrib jika ada).
// - Ulangi Sabqi: tampilkan rentang Sabqi hari ini.
// - Ulangi Manzil & Sabqi: 2 bagian berurutan (1. ULANGI MANZIL -> tombol navigasi 'SABQI' -> 2. ULANGI SABQI)
//   dengan stepper 2-bar seperti Fajar; tombol 'SABQI' murni navigasi (tidak menilai kelulusan).
// - Stop manual dari Pengaturan tanpa gagal Manzil/Sabqi: pertahankan teks 'Sabaq Dihentikan'.
export function getCustomHifzBlockView(hifz, block, isTomorrowPreview) {
  if (!block || !block.includeHifzTarget || !appState || !appState.hifzEnabled || !hifz) return null;
  const isFrozen = Boolean(appState.sabaqFrozen) && (!isTomorrowPreview || Boolean(appState.sabaqFrozenForNextDay));
  if (!isFrozen) return null;

  const dawnSpans = (hifz.steps && hifz.steps[0] && Array.isArray(hifz.steps[0].spans)) ? hifz.steps[0].spans : [];
  const magSpans = (hifz.maghribPart && Array.isArray(hifz.maghribPart.spans)) ? hifz.maghribPart.spans : [];
  const manzilSpans = [...dawnSpans, ...magSpans];
  const sabqiSpans = (hifz.steps && hifz.steps[1] && Array.isArray(hifz.steps[1].spans)) ? hifz.steps[1].spans : [];

  const mFailToday = !isTomorrowPreview && Boolean(appState.manzilFailedToday) && manzilSpans.length > 0;
  const sFailToday = !isTomorrowPreview && Boolean(appState.sabqiFailedToday) && sabqiSpans.length > 0;

  if (mFailToday && sFailToday) {
    return {
      mode: 'repeat_both',
      parts: [
        { kind: 'manzil', kicker: '1. ULANGI MANZIL', spans: manzilSpans },
        { kind: 'sabqi', kicker: '2. ULANGI SABQI', spans: sabqiSpans }
      ]
    };
  }
  if (mFailToday) {
    return {
      mode: 'repeat_manzil',
      parts: [{ kind: 'manzil', kicker: 'ULANGI MANZIL', spans: manzilSpans }]
    };
  }
  if (sFailToday) {
    return {
      mode: 'repeat_sabqi',
      parts: [{ kind: 'sabqi', kicker: 'ULANGI SABQI', spans: sabqiSpans }]
    };
  }
  return { mode: 'manual_frozen', parts: [] };
}
