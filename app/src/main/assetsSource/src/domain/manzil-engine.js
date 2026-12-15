import { toMinutes, minutesToHHMM, formatStepDur } from '../lib/time.js';
import {
  DEFAULT_MANUAL_PRAYER_TIMES,
  DEFAULT_MANZIL_MINS,
  DEFAULT_SABQI_MINS,
  DEFAULT_SABAQ_MINS,
  DEFAULT_HIFZ_WINDOW_MINS,
  DEFAULT_READING_DURATION_MINS
} from '../state/constants.js';
import { QURAN_30_JUZ, getSurahByNumber, getPageEdgeAyah } from '../data/mushaf.js';
import { getActivePrayerTimes } from './prayer-calc.js';
import { parsePriorJuzList, mergeCumRanges } from './interval-math.js';
import { normalizeTargetRange, getPageLineBounds, getPageDivisionLineRange, getBoundaryRefForPageLine, buildLineGroupSpans, getPageLineCumRange, getPagesAndPartialsHighlight, getPagesAndPartialsCumRanges, createLinePartialSpan, makePageLineRanges, deriveActiveFrontier, getSabaqHighlight, getSabaqCumRanges, getSabaqTargetNote, describeCurrentSabaqUnit, getPartialStartLine, getPartialEndLine } from './sabaq-engine.js';
import { getSabqiUnits, getSabqiListHighlight, getSabqiListCumRanges, formatRolling7DaySabqi, getSabqiRangeSummary, projectManzilFromMemorizedUnits, getGraduatedFullPages } from './sabqi-engine.js';

/**
 * ============================================================================
 * 4. MESIN HIFZ UMUM (< 7 JUZ & > 7 JUZ, PRIOR JUZ, PACE 10/20P & 1J/2J)
 * ============================================================================
 */
export function getManzilPageCursor(state) {
  return (state && state.manzilCursor && state.manzilCursor.kind === 'page')
    ? state.manzilCursor.value
    : null;
}

export function getManzilJuzCursor(state) {
  return (state && state.manzilCursor && state.manzilCursor.kind === 'juz')
    ? state.manzilCursor.value
    : null;
}

export function resolveAutoHifzPhase(state) {
  const refState = state || {};
  const frontier = deriveActiveFrontier(refState);
  const tr = frontier.targetRange;
  const sabaqDesc = describeCurrentSabaqUnit(frontier);
  const gradFullPages = getGraduatedFullPages(refState, tr);
  const moreThanSevenJuz = hasMoreThan141MemorizedPages(
    tr,
    gradFullPages,
    refState.priorJuzList || []
  );
  const fullMushafTarget = tr.startPage === 1 && tr.endPage === 604;
  if (moreThanSevenJuz || (fullMushafTarget && Number(sabaqDesc.approxPage) > 141)) return 'high';
  return 'low';
}

export function getActiveLVPace(state) {
  return (state && state.lvMaghribEnabled && Number(state.lvPace) === 20) ? 20 : 10;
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

export function getLVManzilContext(state) {
  const refState = state || {};
  const tr = normalizeTargetRange(refState.targetRange);
  const proj = projectManzilFromMemorizedUnits(refState, tr);
  const gradFullPages = proj.fullPages;
  const maxGrad = gradFullPages.length ? gradFullPages[gradFullPages.length - 1] : 0;
  const priorList = parsePriorJuzList(refState.priorJuzList);
  const priorPages = getMemorizedPageSet(tr, [], priorList);
  const partials = proj.partials.filter((ps) => ps && ps.page >= tr.startPage && ps.page <= tr.endPage && !priorPages.has(ps.page));
  const partial = partials[0] || null;
  return {
    maxGrad,
    gradFullPages,
    partial,
    partials,
    priorList,
    rangeStartPage: tr.startPage,
    rangeEndPage: tr.endPage,
    pool: buildLVManzilPool(gradFullPages, priorList, tr.startPage, tr.endPage)
  };
}

export function getMemorizedPageSet(rangeOrState, graduatedPageOrList, priorJuzList = []) {
  const tr = normalizeTargetRange(rangeOrState && rangeOrState.targetRange ? rangeOrState.targetRange : rangeOrState);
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
      if (Number.isFinite(pg) && pg >= tr.startPage && pg <= tr.endPage) pages.add(pg);
    });
  } else {
    const graduatedEnd = Math.min(tr.endPage, Math.max(0, Number(graduatedPageOrList) || 0));
    for (let page = tr.startPage; page <= graduatedEnd; page += 1) pages.add(page);
  }
  return pages;
}

export function hasMoreThan141MemorizedPages(rangeOrState, graduatedPageOrList, priorJuzList = []) {
  const tr = normalizeTargetRange(rangeOrState && rangeOrState.targetRange ? rangeOrState.targetRange : rangeOrState);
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
      .filter((pg) => Number.isFinite(pg) && pg >= tr.startPage && pg <= tr.endPage)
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
    const graduatedEnd = Math.min(tr.endPage, Math.max(0, Number(graduatedPageOrList) || 0));
    if (graduatedEnd >= tr.startPage) ranges.push([tr.startPage, graduatedEnd]);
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

export function getLVManzilSlice(ctx, cursorPage, ahead = 0, pace = 10) {
  const pool = ctx.pool;
  const len = pool.length;
  const resolvedPace = Number(pace) === 20 ? 20 : 10;
  if (len === 0) {
    return { pages: [], startPage: null, endPage: null, count: 0, pace: resolvedPace, poolSize: 0, totalPages: 0, cycleDays: 1, passNo: 1, nextPage: null, wraps: false };
  }
  const cycleDays = Math.max(1, Math.ceil(len / resolvedPace));
  let idx = resolveLVManzilIndex(ctx, cursorPage);
  const steps = Math.max(0, Math.round(Number(ahead) || 0));
  for (let s = 0; s < steps; s += 1) {
    const nxt = idx + resolvedPace;
    idx = nxt >= len ? 0 : nxt;
  }
  const endIdx = Math.min(len, idx + resolvedPace);
  const pages = pool.slice(idx, endIdx);
  const nextIdx = (idx + resolvedPace >= len) ? 0 : idx + resolvedPace;
  const passNo = Math.min(cycleDays, Math.floor(idx / resolvedPace) + 1);
  return {
    pages,
    startPage: pages[0],
    endPage: pages[pages.length - 1],
    count: pages.length,
    pace: resolvedPace,
    poolSize: len,
    totalPages: len,
    cycleDays,
    passNo,
    nextPage: pool[nextIdx],
    wraps: false
  };
}

export function alignLVManzilCursor(ctx, cursorPage, pace = 10) {
  if (!ctx || !Array.isArray(ctx.pool) || ctx.pool.length === 0) return null;
  const resolvedPace = Number(pace) === 20 ? 20 : 10;
  const idx = resolveLVManzilIndex(ctx, cursorPage);
  return ctx.pool[Math.floor(idx / resolvedPace) * resolvedPace];
}

export function advanceLowVolumeManzilCursor(state) {
  const ctx = getLVManzilContext(state);
  const len = ctx.pool.length;
  if (len === 0) return null;
  const pace = getActiveLVPace(state);
  const idx = resolveLVManzilIndex(ctx, getManzilPageCursor(state));
  const nextIdx = (idx + pace >= len) ? 0 : Math.floor((idx + pace) / pace) * pace;
  return { kind: 'page', value: ctx.pool[nextIdx] };
}

export function shiftLowVolumeManzilCursor(state, delta) {
  const ctx = getLVManzilContext(state);
  const len = ctx.pool.length;
  if (len === 0) return null;
  const pace = getActiveLVPace(state);
  const cycleDays = Math.max(1, Math.ceil(len / pace));
  const idx = resolveLVManzilIndex(ctx, getManzilPageCursor(state));
  const aligned = Math.floor(idx / pace) * pace;
  let targetIdx;
  if (delta >= 0) {
    const nxt = aligned + delta * pace;
    targetIdx = nxt >= len ? 0 : nxt;
  } else {
    targetIdx = aligned === 0 ? (cycleDays - 1) * pace : Math.max(0, aligned + delta * pace);
  }
  return { kind: 'page', value: ctx.pool[targetIdx] };
}

export function getHighVolumeMemorizedJuzList(graduatedPagesOrEnd, partialSpan = null, priorJuzList = [], targetRange = null) {
  const roster = [];
  const priorSet = new Set(parsePriorJuzList(priorJuzList));
  const tr = targetRange ? normalizeTargetRange(targetRange) : null;
  const rangeStartPage = Math.max(1, Math.min(604, Math.round(Number(tr && tr.startPage) || 1)));
  const rangeEndPage = Math.max(rangeStartPage, Math.min(604, Math.round(Number(tr && tr.endPage) || 604)));
  const partialList = Array.isArray(partialSpan)
    ? partialSpan.filter(Boolean)
    : (partialSpan ? [partialSpan] : []);

  const partialsByPage = new Map();
  partialList.forEach((ps) => {
    if (!ps || ps.page < rangeStartPage || ps.page > rangeEndPage) return;
    if (!partialsByPage.has(ps.page)) partialsByPage.set(ps.page, []);
    partialsByPage.get(ps.page).push(ps);
  });

  const fullPageSet = new Set();
  if (Array.isArray(graduatedPagesOrEnd)) {
    graduatedPagesOrEnd.forEach((p) => {
      const pg = Number(p);
      if (Number.isFinite(pg) && pg >= rangeStartPage && pg <= rangeEndPage && !partialsByPage.has(pg)) {
        fullPageSet.add(pg);
      }
    });
  } else {
    const graduatedEnd = Math.min(rangeEndPage, Math.max(0, Number(graduatedPagesOrEnd) || 0));
    for (let p = rangeStartPage; p <= graduatedEnd; p += 1) {
      if (!partialsByPage.has(p)) fullPageSet.add(p);
    }
  }

  for (let i = 0; i < 30; i += 1) {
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

    const fullPages = [];
    for (let p = Math.max(startPg, rangeStartPage); p <= Math.min(endPg, rangeEndPage); p += 1) {
      if (fullPageSet.has(p)) fullPages.push(p);
    }
    const jPartials = [];
    for (let p = startPg; p <= endPg; p += 1) {
      if (!fullPageSet.has(p) && partialsByPage.has(p)) {
        partialsByPage.get(p).forEach((sp) => jPartials.push(sp));
      }
    }

    if (fullPages.length) {
      const firstPg = fullPages[0];
      const lastPg = fullPages[fullPages.length - 1];
      const hasGap = fullPages.length !== (lastPg - firstPg + 1);
      const isFullJuz = firstPg === startPg && lastPg >= endPg && !hasGap && jPartials.length === 0;
      const hasEarlierPartial = jPartials.some((ps) => ps.page < firstPg);
      const hasLaterPartial = jPartials.some((ps) => ps.page > lastPg);
      let startLabel = formatHighVolumePageEdgeAyah(firstPg, 'start', jObj);
      if (hasEarlierPartial) {
        const firstPs = jPartials[0];
        const firstRef = firstPs.from || getBoundaryRefForPageLine(firstPs.page, getPartialStartLine(firstPs), true);
        startLabel = (firstPs.page === startPg && getPartialStartLine(firstPs) <= getPageLineBounds(startPg).firstAyahLine)
          ? jObj.start
          : formatHighVolumeAyahRef(firstRef.s, firstRef.a);
      }
      let endLabel = formatHighVolumePageEdgeAyah(lastPg, 'end', jObj);
      if (hasLaterPartial) {
        const lastPs = jPartials[jPartials.length - 1];
        const lastRef = lastPs.to || getBoundaryRefForPageLine(lastPs.page, getPartialEndLine(lastPs), false);
        endLabel = (lastPs.page === endPg && getPartialEndLine(lastPs) >= getPageLineBounds(endPg).totalLines)
          ? jObj.end
          : formatHighVolumeAyahRef(lastRef.s, lastRef.a);
      }
      roster.push({
        juz: jObj.juz,
        pages: groupPageRuns(fullPages),
        fullPagesList: fullPages,
        start: startLabel,
        end: endLabel,
        hasGap,
        isPartial: !isFullJuz,
        partialSpans: jPartials,
        partialSpan: jPartials.length ? jPartials[jPartials.length - 1] : undefined
      });
    } else if (jPartials.length) {
      const firstPs = jPartials[0];
      const lastPs = jPartials[jPartials.length - 1];
      const firstRef = firstPs.from || getBoundaryRefForPageLine(firstPs.page, getPartialStartLine(firstPs), true);
      const startLabel = (firstPs.page === startPg && getPartialStartLine(firstPs) <= getPageLineBounds(startPg).firstAyahLine)
        ? jObj.start
        : formatHighVolumeAyahRef(firstRef.s, firstRef.a);
      roster.push({
        juz: jObj.juz,
        pages: Array.from(new Set(jPartials.map((ps) => ps.page))).join(' & '),
        fullPagesList: [],
        start: startLabel,
        end: `Halaman ${lastPs.page} (${lastPs.label})`,
        hasGap: jPartials.length > 1,
        isPartial: true,
        onlyPartialPage: jPartials.length === 1,
        partialSpans: jPartials,
        partialSpan: lastPs
      });
    }
  }

  return roster.sort((a, b) => a.juz - b.juz);
}

function formatHighVolumeAyahRef(surahNum, ayahNum) {
  return `${getSurahByNumber(surahNum).name} ${surahNum}:${ayahNum}`;
}

function formatHighVolumePageEdgeAyah(pg, edge, juzObj) {
  if (juzObj) {
    const [jStartPg, jEndPg] = String(juzObj.pages || '').split('–').map(Number);
    if (edge === 'start' && pg === jStartPg && juzObj.start) return juzObj.start;
    if (edge === 'end' && pg === jEndPg && juzObj.end) return juzObj.end;
  }
  const ref = getPageEdgeAyah(pg, edge);
  return formatHighVolumeAyahRef(ref.s, ref.a);
}

// [FIX-HIGH-VOLUME-CROSS-GAP] Format setiap segmen halaman penuh berurutan dan halaman parsial
// menurut urutan halaman agar celah di dalam Juz parsial tidak pernah menghasilkan "→" lintas celah.
function formatHighVolumePagesAndPartialsAyahRange(pages, partials, juzObj) {
  const sortedPages = Array.from(new Set((pages || []).map(Number).filter((n) => Number.isFinite(n)))).sort((a, b) => a - b);
  const runs = [];
  sortedPages.forEach((pg) => {
    const last = runs[runs.length - 1];
    if (last && pg === last[1] + 1) last[1] = pg;
    else runs.push([pg, pg]);
  });

  const psList = (partials || []).filter(Boolean).slice().sort((a, b) => a.page - b.page || getPartialStartLine(a) - getPartialStartLine(b));
  if (runs.length === 0 && psList.length > 0) {
    return psList.map((x) => `halaman ${x.page} · ${x.label}`).join(' & ');
  }

  const entries = [];
  runs.forEach(([rStart, rEnd]) => {
    const startTxt = formatHighVolumePageEdgeAyah(rStart, 'start', juzObj);
    const endTxt = formatHighVolumePageEdgeAyah(rEnd, 'end', juzObj);
    entries.push({
      page: rStart,
      line: 1,
      text: startTxt === endTxt ? startTxt : `${startTxt} → ${endTxt}`
    });
  });
  psList.forEach((ps) => {
    entries.push({
      page: ps.page,
      line: getPartialStartLine(ps),
      text: `halaman ${ps.page} · ${ps.label}`
    });
  });

  entries.sort((a, b) => a.page - b.page || a.line - b.line);
  return entries.map((e) => e.text).join(' + ');
}

export function getHVContext(state) {
  const refState = state || {};
  const tr = normalizeTargetRange(refState.targetRange);
  const proj = projectManzilFromMemorizedUnits(refState, tr);
  const priorList = parsePriorJuzList(refState.priorJuzList);
  const priorPages = getMemorizedPageSet(tr, [], priorList);
  const partials = proj.partials.filter((ps) => ps && ps.page >= tr.startPage && ps.page <= tr.endPage && !priorPages.has(ps.page));
  return {
    fullPages: proj.fullPages,
    partial: partials,
    priorList,
    targetRange: tr
  };
}

export function getHighVolumeDailyRange(dayNumber, juzPerDay, graduatedPagesOrEnd = 141, nextJuz = null, partialSpan = null, manzilAhead = 0, priorJuzList = [], targetRange = null) {
  const pace = Number(juzPerDay) === 2 ? 2 : 1;
  const roster = getHighVolumeMemorizedJuzList(graduatedPagesOrEnd, partialSpan, priorJuzList, targetRange);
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
    const jObj = QURAN_30_JUZ[j.juz - 1] || j;
    return formatHighVolumePagesAndPartialsAyahRange(
      isOnlyPartialPages(j) ? [] : getFullPagesOf(j),
      getPartialsOf(j),
      jObj
    );
  };
  const juzName = (j) => (j.isPartial ? `Juz ${j.juz} (halaman ${j.pages}${partialTail(j)})` : `Juz ${j.juz}`);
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
      if (!ps.length) {
        const dDiv = getPageDivisionLineRange(p, 'half_page', 0);
        const mDiv = getPageDivisionLineRange(p, 'half_page', 1);
        const dawnSpans = buildLineGroupSpans([], [createLinePartialSpan(p, dDiv.startLine, dDiv.endLine)]);
        const magSpans = buildLineGroupSpans([], [createLinePartialSpan(p, mDiv.startLine, mDiv.endLine)]);
        return {
          dawnPart: { label: `Juz ${j.juz} · halaman ${p} Atas`, pages: `Halaman ${p} Atas`, ayahRange: `${j.start} → Tengah halaman ${p}`, partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPageLineCumRange(p, dDiv.startLine, p, dDiv.endLine), lineRanges: makePageLineRanges(p, dDiv.startLine, p, dDiv.endLine), ayahCumRanges: [] },
          maghribPart: { label: `Juz ${j.juz} · halaman ${p} Bawah`, pages: `Halaman ${p} Bawah`, ayahRange: `Tengah halaman ${p} → ${j.end}`, partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPageLineCumRange(p, mDiv.startLine, p, mDiv.endLine), lineRanges: makePageLineRanges(p, mDiv.startLine, p, mDiv.endLine), ayahCumRanges: [] }
        };
      }
      const jObjSingle = QURAN_30_JUZ[j.juz - 1] || j;
      const lead = ps.filter((x) => x.page < p);
      const trail = ps.filter((x) => x.page > p);
      if (lead.length && !trail.length) {
        const dList = lead.map((x) => x.page).join(' & ');
        const dawnSpans = buildLineGroupSpans([], lead);
        const magSpans = buildLineGroupSpans([p], []);
        return {
          dawnPart: { label: `Juz ${j.juz} · halaman ${dList}`, pages: `Halaman ${dList}`, ayahRange: formatHighVolumePagesAndPartialsAyahRange([], lead, jObjSingle), partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPagesAndPartialsCumRanges([], lead), ...getPagesAndPartialsHighlight([], lead) },
          maghribPart: { label: `Juz ${j.juz} · halaman ${p}`, pages: `Halaman ${p}`, ayahRange: formatHighVolumePagesAndPartialsAyahRange([p], [], jObjSingle), partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPagesAndPartialsCumRanges([p], []), ...getPagesAndPartialsHighlight([p], []) }
        };
      }
      if (trail.length && !lead.length) {
        const mList = trail.map((x) => x.page).join(' & ');
        const dawnSpans = buildLineGroupSpans([p], []);
        const magSpans = buildLineGroupSpans([], trail);
        return {
          dawnPart: { label: `Juz ${j.juz} · halaman ${p}`, pages: `Halaman ${p}`, ayahRange: formatHighVolumePagesAndPartialsAyahRange([p], [], jObjSingle), partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPagesAndPartialsCumRanges([p], []), ...getPagesAndPartialsHighlight([p], []) },
          maghribPart: { label: `Juz ${j.juz} · halaman ${mList}`, pages: `Halaman ${mList}`, ayahRange: formatHighVolumePagesAndPartialsAyahRange([], trail, jObjSingle), partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPagesAndPartialsCumRanges([], trail), ...getPagesAndPartialsHighlight([], trail) }
        };
      }
      const leadList = lead.map((x) => x.page).join(' & ');
      const trailList = trail.map((x) => x.page).join(' & ');
      const dawnSpans = buildLineGroupSpans([p], lead);
      const magSpans = buildLineGroupSpans([], trail);
      return {
        dawnPart: { label: `Juz ${j.juz} · halaman ${leadList} + ${p}`, pages: `Halaman ${leadList} + ${p}`, ayahRange: formatHighVolumePagesAndPartialsAyahRange([p], lead, jObjSingle), partialCue: '', startText: dawnSpans[0].startText, startSub: dawnSpans[0].startSub, finishText: dawnSpans[0].finishText, finishSub: dawnSpans[0].finishSub, spans: dawnSpans, cumRanges: getPagesAndPartialsCumRanges([p], lead), ...getPagesAndPartialsHighlight([p], lead) },
        maghribPart: { label: `Juz ${j.juz} · halaman ${trailList}`, pages: `Halaman ${trailList}`, ayahRange: formatHighVolumePagesAndPartialsAyahRange([], trail, jObjSingle), partialCue: '', startText: magSpans[0].startText, startSub: magSpans[0].startSub, finishText: magSpans[0].finishText, finishSub: magSpans[0].finishSub, spans: magSpans, cumRanges: getPagesAndPartialsCumRanges([], trail), ...getPagesAndPartialsHighlight([], trail) }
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
    const jObjSplit = QURAN_30_JUZ[j.juz - 1] || j;
    const dawnAyah = formatHighVolumePagesAndPartialsAyahRange(dawnPages, dawnPs, jObjSplit);
    const magAyah = formatHighVolumePagesAndPartialsAyahRange(magPages, magPs, jObjSplit);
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

export function getHighVolumePrevCursor(juzPerDay, graduatedPagesOrEnd, cursor, partialSpan = null, priorJuzList = [], targetRange = null) {
  const pace = Number(juzPerDay) === 2 ? 2 : 1;
  const roster = getHighVolumeMemorizedJuzList(graduatedPagesOrEnd, partialSpan, priorJuzList, targetRange);
  if (!roster.length) return null;
  let idx = roster.findIndex((jObj) => jObj.juz >= Number(cursor));
  if (idx === -1) idx = 0;
  const prev = (((idx - pace) % roster.length) + roster.length) % roster.length;
  return roster[prev].juz;
}

export function advanceHighVolumeManzilCursor(state) {
  const ctx = getHVContext(state);
  const r = getHighVolumeDailyRange(state.phaseDay, state.HighVolumeJuzPerDay, ctx.fullPages, getManzilJuzCursor(state), ctx.partial, 0, ctx.priorList, ctx.targetRange);
  const candidate = r.nextJuz ? { kind: 'juz', value: r.nextJuz } : null;
  return normalizeManzilCursor({ ...state, manzilCursor: candidate });
}

export function normalizeManzilCursor(state) {
  if (!state) return null;
  const phase = resolveAutoHifzPhase(state);
  if (phase === 'high') {
    const ctx = getHVContext(state);
    const roster = getHighVolumeMemorizedJuzList(ctx.fullPages, ctx.partial, ctx.priorList, ctx.targetRange);
    if (!roster.length) return null;
    if (!state.manzilCursor || state.manzilCursor.kind !== 'juz') {
      return { kind: 'juz', value: roster[0].juz };
    }
    const cur = Number(state.manzilCursor.value);
    if (!Number.isFinite(cur) || cur < 1) {
      return { kind: 'juz', value: roster[0].juz };
    }
    if (!roster.some((j) => j.juz === cur)) {
      const nextEntry = roster.find((j) => j.juz > cur);
      return { kind: 'juz', value: nextEntry ? nextEntry.juz : roster[0].juz };
    }
    return { kind: 'juz', value: cur };
  }

  const lvCtx = getLVManzilContext(state);
  if (!lvCtx.pool.length) return null;
  if (!state.manzilCursor || state.manzilCursor.kind !== 'page') {
    return { kind: 'page', value: lvCtx.pool[0] };
  }
  const pg = Math.round(Number(state.manzilCursor.value));
  if (!Number.isFinite(pg) || pg < 1 || pg > 604) {
    return { kind: 'page', value: lvCtx.pool[0] };
  }
  return { kind: 'page', value: pg };
}

export function hvPace(state) { return Number(state && state.HighVolumeJuzPerDay) === 2 ? 2 : 1; }

export function hvHasMaghribManzil(state) {
  return resolveAutoHifzPhase(state) === 'high' && (hvPace(state) === 2 || Boolean(state && state.HighVolumeMaghribOn));
}

// [ADVANCED-SETTINGS] Helper murni durasi Bacaan Subuh (5..480 menit).
export function getReadingDurationMins(state) {
  const raw = Number(state && state.readingDurationMins);
  if (!Number.isFinite(raw)) return DEFAULT_READING_DURATION_MINS;
  return Math.max(5, Math.min(480, Math.round(raw)));
}

// [ADVANCED-SETTINGS] Helper murni total rentang utama Hafalan/Bacaan Subuh.
export function getPrimaryHifzWindowMins(state) {
  const ref = state || {};
  if (!ref.hifzEnabled) return getReadingDurationMins(ref);
  if (ref.hifzWindowAuto === false) {
    const rawWin = Number(ref.hifzWindowMins);
    return Number.isFinite(rawWin) ? Math.max(5, Math.min(480, Math.round(rawWin))) : DEFAULT_HIFZ_WINDOW_MINS;
  }
  if (ref.autoSubstepDurations === false) {
    const m = Number.isFinite(Number(ref.manzilMins)) ? Math.max(1, Math.min(240, Math.round(Number(ref.manzilMins)))) : DEFAULT_MANZIL_MINS;
    const s = Number.isFinite(Number(ref.sabqiMins)) ? Math.max(1, Math.min(240, Math.round(Number(ref.sabqiMins)))) : DEFAULT_SABQI_MINS;
    const b = Number.isFinite(Number(ref.sabaqMins)) ? Math.max(1, Math.min(240, Math.round(Number(ref.sabaqMins)))) : DEFAULT_SABAQ_MINS;
    return m + s + b;
  }
  return DEFAULT_HIFZ_WINDOW_MINS;
}

// [ADVANCED-SETTINGS] Durasi sub-langkah Fajar (otomatis/manual + redistribusi proporsional saat Sabaq berhenti).
export function getDawnHifzStepDurations(state, phase = 'low', hasMaghrib = false, skipSabaq = false) {
  const ref = state || {};
  if (!ref.hifzEnabled) {
    const readMins = getReadingDurationMins(ref);
    return { manzilMins: readMins, sabqiMins: 0, sabaqMins: 0, windowMins: readMins, baseSabaqMins: readMins };
  }
  const autoSubsteps = ref.autoSubstepDurations !== false;
  const autoWindow = ref.hifzWindowAuto !== false;

  let m;
  let s;
  let b;
  if (autoSubsteps) {
    if (phase === 'high') {
      m = hasMaghrib ? 40 : 45;
      s = 20;
      b = hasMaghrib ? 30 : 25;
    } else {
      m = 30;
      s = 30;
      b = 30;
    }
  } else {
    m = Number.isFinite(Number(ref.manzilMins)) ? Math.max(1, Math.min(240, Math.round(Number(ref.manzilMins)))) : DEFAULT_MANZIL_MINS;
    s = Number.isFinite(Number(ref.sabqiMins)) ? Math.max(1, Math.min(240, Math.round(Number(ref.sabqiMins)))) : DEFAULT_SABQI_MINS;
    b = Number.isFinite(Number(ref.sabaqMins)) ? Math.max(1, Math.min(240, Math.round(Number(ref.sabaqMins)))) : DEFAULT_SABAQ_MINS;
  }

  const totalWindow = autoWindow
    ? (m + s + b)
    : (Number.isFinite(Number(ref.hifzWindowMins)) ? Math.max(5, Math.min(480, Math.round(Number(ref.hifzWindowMins)))) : DEFAULT_HIFZ_WINDOW_MINS);

  if (!skipSabaq) {
    return { manzilMins: m, sabqiMins: s, sabaqMins: b, windowMins: totalWindow, baseSabaqMins: b };
  }

  // Pertahankan rasio baku 45/45 & 55/35 saat pengaturan otomatis bawaan aktif.
  if (autoSubsteps && autoWindow) {
    if (phase === 'high' && !hasMaghrib) {
      return { manzilMins: 55, sabqiMins: 35, sabaqMins: 0, windowMins: 90, baseSabaqMins: b };
    }
    return { manzilMins: 45, sabqiMins: 45, sabaqMins: 0, windowMins: 90, baseSabaqMins: b };
  }

  const mDur = Math.max(1, Math.round((totalWindow * m) / (m + s)));
  const sDur = Math.max(1, totalWindow - mDur);
  return { manzilMins: mDur, sabqiMins: sDur, sabaqMins: 0, windowMins: totalWindow, baseSabaqMins: b };
}

export function getSabaqPaceWarning(s, sabaqMins = 30) {
  const mode = (s && (s.mode || s.sabaqMode)) || 'half_page';
  const ppd = Math.max(1, Math.min(20, Math.round(Number(s && s.pagesPerDay) || 2)));
  const apd = Math.max(1, Math.min(150, Math.round(Number(s && s.ayahsPerDay) || 10)));
  const stepMins = Math.max(1, Math.round(Number(sabaqMins) || 30));
  if (mode === 'multi_page' && ppd > 1) {
    return ` ⚠ ${ppd} halaman dalam satu langkah ${stepMins} menit (~${Math.round(stepMins / ppd)} menit per halaman): rawan tidak lancar.`;
  }
  if (mode === 'ayah' && apd > 15) {
    return ` ⚠ ${apd} ayat melebihi ~1 halaman dalam ${stepMins} menit: pertimbangkan turunkan target.`;
  }
  return '';
}

export function getDawnHifzWindow(state, prayerTimes) {
  const durationMins = getPrimaryHifzWindowMins(state);
  const subuhMins = toMinutes(prayerTimes.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh);
  const rawOff = Number(state && state.subuhOffsetMins);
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

export function getHifzPrescription(state, dateObj = new Date(), manzilAhead = 0, isPreview = false) {
  const refState = state || {};
  const prayerTimes = getActivePrayerTimes(refState, dateObj);
  const day = Math.max(1, Number(refState.phaseDay) || 1);
  const isHifzActive = Boolean(refState.hifzEnabled);
  const dawnWin = getDawnHifzWindow(refState, prayerTimes);
  const frontier = deriveActiveFrontier(refState);
  const sabaqDesc = describeCurrentSabaqUnit(frontier);
  const targetNote = getSabaqTargetNote({ sabaqMode: frontier.mode, targetRange: frontier.targetRange });
  const formatFrozenTargetShort = (hasManzilTarget) => {
    const validSabqiCnt = getSabqiUnits(refState, frontier.targetRange, frontier).length;
    const mFailToday = !isPreview && Boolean(refState.manzilFailedToday) && Boolean(hasManzilTarget);
    const sFailToday = !isPreview && Boolean(refState.sabqiFailedToday) && validSabqiCnt > 0;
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
    const readMins = getReadingDurationMins(refState);
    const readPaceWarn = getSabaqPaceWarning(frontier, readMins).trim();
    const sabaqCumRanges = getSabaqCumRanges(frontier);
    const sabaqHl = getSabaqHighlight(frontier);
    const readingCue = [sabaqDesc.cue, readPaceWarn].filter(Boolean).join(' ');
    return {
      phase: 'low',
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
          duration: formatStepDur(readMins),
          durationMins: readMins,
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

  const p = resolveAutoHifzPhase(refState);
  const isSunday = dateObj.getDay() === 0;
  const isFrozen = Boolean(refState.sabaqFrozen) && (!isPreview || Boolean(refState.sabaqFrozenForNextDay));

  const sabqiText = formatRolling7DaySabqi(refState, frontier.targetRange, frontier);
  const sabqiInfo = getSabqiRangeSummary(refState, frontier.targetRange, frontier);
  const sabqiSpans = sabqiInfo.spans || [];
  const sunAuditOnly = isSunday && !frontier.sundayNewSabaq;

  if (p === 'low') {
    const lvCtx = getLVManzilContext(refState);
    const lvMagOn = Boolean(refState.lvMaghribEnabled);
    const lvPace = getActiveLVPace(refState);
    const lvPage = getManzilPageCursor(refState);
    const curLvCursor = lvPage !== null ? lvPage : (lvCtx.pool.length ? lvCtx.pool[0] : null);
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

    const sabqiCumRanges = getSabqiListCumRanges(refState, frontier.targetRange, frontier);
    const sabqiHl = getSabqiListHighlight(refState, frontier.targetRange, frontier);
    const sabaqCumRanges = getSabaqCumRanges(frontier);
    const sabaqHl = getSabaqHighlight(frontier);
    let stelvLabel = sabaqDesc.stepTitle;
    let stelvTarget = sabaqDesc.unitFull;
    let stelvStart = sabaqDesc.startText;
    let stelvStartSub = sabaqDesc.startSub;
    let stelvFinish = sabaqDesc.finishText;
    let stelvFinishSub = sabaqDesc.finishSub;
    let stelvSpans = sabaqSingleSpan;
    const previewDurLow = getDawnHifzStepDurations(refState, 'low', false, isFrozen);
    const paceWarnLow = getSabaqPaceWarning(frontier, previewDurLow.baseSabaqMins).trim();
    let stelvCue = [sabaqDesc.cue, paceWarnLow].filter(Boolean).join(' ');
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
    const validSabqiCount = getSabqiUnits(refState, frontier.targetRange, frontier).length;
    const totalSteps = skipStelv ? 2 : 3;
    const durLow = getDawnHifzStepDurations(refState, 'low', false, skipStelv);
    const mDur = durLow.manzilMins;
    const sDur = durLow.sabqiMins;
    const bDur = durLow.sabaqMins;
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
        duration: formatStepDur(bDur),
        durationMins: bDur,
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

    return { phase: 'low', windowStart: dawnWin.windowStart, windowEnd: dawnWin.windowEnd, targetShort, targetStart: rxTargetStart, targetStartSub: rxTargetStartSub, targetFinish: rxTargetFinish, targetFinishSub: rxTargetFinishSub, targetSpans: rxTargetSpans, maxDays: slice.cycleDays, displayDay: slice.passNo, totalSteps, manzilSlice: slice, maghribPart, steps };
  }

  const pace = hvPace(refState);
  const hvc = getHVContext(refState);
  const hv = getHighVolumeDailyRange(day, pace, hvc.fullPages, getManzilJuzCursor(refState), hvc.partial, manzilAhead, hvc.priorList, hvc.targetRange);
  const hasMaghrib = hvHasMaghribManzil(refState) && hv.count > 0;

  const sabqiCumRanges = getSabqiListCumRanges(refState, frontier.targetRange, frontier);
  const sabqiHl = getSabqiListHighlight(refState, frontier.targetRange, frontier);
  const sabaqCumRanges = getSabaqCumRanges(frontier);
  const sabaqHl = getSabaqHighlight(frontier);
  let stelvLabel = sabaqDesc.stepTitle;
  let stelvTarget = sabaqDesc.unitFull;
  let stelvStart = sabaqDesc.startText;
  let stelvStartSub = sabaqDesc.startSub;
  let stelvFinish = sabaqDesc.finishText;
  let stelvFinishSub = sabaqDesc.finishSub;
  let stelvSpans = sabaqSingleSpan;
  const durHigh = getDawnHifzStepDurations(refState, 'high', hasMaghrib, isFrozen);
  const paceWarnHigh = getSabaqPaceWarning(frontier, durHigh.baseSabaqMins).trim();
  let stelvCue = [sabaqDesc.cue, paceWarnHigh].filter(Boolean).join(' ');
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
    targetShort = hv.count > 0 ? `Audit Minggu + Manzil ${hv.juzLabel}` : 'Audit Minggu (Belum ada Manzil)';
    rxTargetStart = sabqiInfo.startText;
    rxTargetStartSub = sabqiInfo.startSub;
    rxTargetFinish = sabqiInfo.finishText;
    rxTargetFinishSub = sabqiInfo.finishSub;
    rxTargetSpans = sabqiSpans;
  } else {
    targetShort = hv.count > 0 ? `${sabaqDesc.unitShort} + Manzil ${hv.juzLabel}` : sabaqDesc.unitShort;
  }

  const stepDurHigh = getDawnHifzStepDurations(refState, 'high', hasMaghrib, skipStelv);
  const m1Dur = stepDurHigh.manzilMins;
  const sDur = stepDurHigh.sabqiMins;
  const sabaqDur = stepDurHigh.sabaqMins;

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
  const validSabqiCountHv = getSabqiUnits(refState, frontier.targetRange, frontier).length;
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

  return { phase: 'high', windowStart: dawnWin.windowStart, windowEnd: dawnWin.windowEnd, targetShort, targetStart: rxTargetStart, targetStartSub: rxTargetStartSub, targetFinish: rxTargetFinish, targetFinishSub: rxTargetFinishSub, targetSpans: rxTargetSpans, maxDays: hv.cycleTotal, displayDay: hv.cycleDay, totalSteps: skipStelv ? 2 : 3, hvRange: hv, maghribPart: hasMaghrib ? hv.maghribPart : null, steps };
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

export function getCustomHifzBlockView(state, hifz, block, isTomorrowPreview) {
  if (!block || !block.includeHifzTarget || !state || !state.hifzEnabled || !hifz) return null;
  const isFrozen = Boolean(state.sabaqFrozen) && (!isTomorrowPreview || Boolean(state.sabaqFrozenForNextDay));
  if (!isFrozen) return null;

  const dawnSpans = (hifz.steps && hifz.steps[0] && Array.isArray(hifz.steps[0].spans)) ? hifz.steps[0].spans : [];
  const magSpans = (hifz.maghribPart && Array.isArray(hifz.maghribPart.spans)) ? hifz.maghribPart.spans : [];
  const manzilSpans = [...dawnSpans, ...magSpans];
  const sabqiSpans = (hifz.steps && hifz.steps[1] && Array.isArray(hifz.steps[1].spans)) ? hifz.steps[1].spans : [];

  const mFailToday = !isTomorrowPreview && Boolean(state.manzilFailedToday) && manzilSpans.length > 0;
  const sFailToday = !isTomorrowPreview && Boolean(state.sabqiFailedToday) && sabqiSpans.length > 0;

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