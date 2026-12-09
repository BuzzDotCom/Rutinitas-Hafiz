import { _alignProtos } from '../lib/vm-compat.js';
import { getSurahByNumber, getCumulativeAyahIndex, MUSHAF_PAGE_START_CUM, getSurahAyahFromCumIndex, estimatePageForSurahAyah, getAyahsOnPage, getPageEdgeAyah, getJuzNumberForPage } from '../data/mushaf.js';
import { appState } from '../state/store.js';
import { parsePriorJuzList, getDefaultSabaqState, normalizeSabaqState, getPageLineBounds, getPageDivisionLineRange, findMushafAyahLine, getBoundaryRefForPageLine, formatPageLineBoundary, getPageLineCumRange, mergeCumRanges, createLinePartialSpan, createAyahPartialSpan, hasFiniteNumber, normalizeConservedPartialSpan, formatSabqiUnitShort, makePageLineRanges, describeCurrentSabaqUnit, synthesizePreviousSabaqUnit, stepAyahBack, getPartialStartLine, getPartialEndLine } from './sabaq-engine.js';

// [STRUCTURED-SABQI-NO-REGEX] Memastikan setiap entri sabqiHistory menyimpan koordinat numerik lengkap (tanpa regex fallback).
// Menggunakan segments[] (bukan surah tunggal) agar target ayat lintas-surah tetap akurat.
export function normalizeSabqiRecord(raw, defaultSabqiDays = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const validModes = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
  if (!validModes.includes(raw.mode)) return null;
  const mode = raw.mode;
  const hasRawDays = hasFiniteNumber(raw.sabqiDays);
  const sabqiDays = hasRawDays
    ? Math.max(0, Math.min(6, Math.round(Number(raw.sabqiDays))))
    : (defaultSabqiDays === null ? null : Math.max(0, Math.min(6, Math.round(Number(defaultSabqiDays) || 0))));

  if (mode === 'ayah') {
    if (!Array.isArray(raw.segments) || raw.segments.length === 0) return null;
    const segments = raw.segments
      .filter((seg) => seg && hasFiniteNumber(seg.surahNum) && hasFiniteNumber(seg.startAyah) && hasFiniteNumber(seg.endAyah))
      .map((seg) => {
        const sNum = Math.max(1, Math.min(114, Math.round(Number(seg.surahNum))));
        const maxA = getSurahByNumber(sNum).ayahs;
        const sA = Math.max(1, Math.min(maxA, Math.round(Number(seg.startAyah))));
        const eA = Math.max(sA, Math.min(maxA, Math.round(Number(seg.endAyah))));
        return { surahNum: sNum, startAyah: sA, endAyah: eA };
      });
    if (!segments.length) return null;
    const firstSeg = segments[0];
    const lastSeg = segments[segments.length - 1];
    const calcStartPage = estimatePageForSurahAyah(firstSeg.surahNum, firstSeg.startAyah);
    const calcEndPage = Math.max(calcStartPage, estimatePageForSurahAyah(lastSeg.surahNum, lastSeg.endAyah));
    const startPage = hasFiniteNumber(raw.startPage)
      ? Math.max(1, Math.min(604, Math.round(Number(raw.startPage))))
      : calcStartPage;
    const endPage = hasFiniteNumber(raw.endPage)
      ? Math.max(startPage, Math.min(604, Math.round(Number(raw.endPage))))
      : Math.max(startPage, calcEndPage);
    const approxPage = hasFiniteNumber(raw.approxPage)
      ? Math.max(1, Math.min(604, Math.round(Number(raw.approxPage))))
      : startPage;
    const ayahCount = hasFiniteNumber(raw.ayahCount) && Number(raw.ayahCount) > 0
      ? Math.round(Number(raw.ayahCount))
      : segments.reduce((sum, seg) => sum + (seg.endAyah - seg.startAyah + 1), 0);
    const out = {
      mode: 'ayah',
      approxPage,
      startPage,
      endPage,
      startLine: null,
      endLine: null,
      subSlot: 0,
      isFullPage: false,
      segments,
      ayahCount,
      sabqiDays
    };
    out.unitShort = (typeof raw.unitShort === 'string' && raw.unitShort.trim()) ? raw.unitShort : formatSabqiUnitShort(out);
    return _alignProtos(out);
  }

  const rawStartPg = hasFiniteNumber(raw.startPage) ? raw.startPage : raw.approxPage;
  if (!hasFiniteNumber(rawStartPg)) return null;
  const startPage = Math.max(1, Math.min(604, Math.round(Number(rawStartPg))));
  let endPage = startPage;
  if (mode === 'multi_page') {
    if (!hasFiniteNumber(raw.endPage)) return null;
    endPage = Math.max(startPage, Math.min(604, Math.round(Number(raw.endPage))));
  }
  const approxPage = hasFiniteNumber(raw.approxPage)
    ? Math.max(startPage, Math.min(endPage, Math.round(Number(raw.approxPage))))
    : startPage;

  if (mode === 'one_page' || mode === 'multi_page') {
    const out = {
      mode,
      approxPage,
      startPage,
      endPage,
      startLine: 1,
      endLine: getPageLineBounds(endPage).totalLines,
      subSlot: 0,
      isFullPage: true,
      segments: null,
      ayahCount: 0,
      sabqiDays
    };
    out.unitShort = (typeof raw.unitShort === 'string' && raw.unitShort.trim()) ? raw.unitShort : formatSabqiUnitShort(out);
    return _alignProtos(out);
  }

  const bounds = getPageLineBounds(startPage);
  let subSlot = 0;
  let startLine;
  let endLine;
  if (hasFiniteNumber(raw.startLine) && hasFiniteNumber(raw.endLine)) {
    startLine = Math.max(1, Math.min(bounds.totalLines, Math.round(Number(raw.startLine))));
    endLine = Math.max(startLine, Math.min(bounds.totalLines, Math.round(Number(raw.endLine))));
    if (hasFiniteNumber(raw.subSlot)) {
      subSlot = mode === 'quarter_page'
        ? Math.max(0, Math.min(3, Math.round(Number(raw.subSlot))))
        : Math.max(0, Math.min(1, Math.round(Number(raw.subSlot))));
    } else {
      subSlot = mode === 'quarter_page'
        ? ([0, 1, 2, 3].find((sl) => startLine <= getPageDivisionLineRange(startPage, 'quarter_page', sl).endLine) ?? 3)
        : (startLine <= getPageDivisionLineRange(startPage, 'half_page', 0).endLine ? 0 : 1);
    }
  } else if (hasFiniteNumber(raw.subSlot)) {
    subSlot = mode === 'quarter_page'
      ? Math.max(0, Math.min(3, Math.round(Number(raw.subSlot))))
      : Math.max(0, Math.min(1, Math.round(Number(raw.subSlot))));
    const div = getPageDivisionLineRange(startPage, mode, subSlot);
    startLine = div.startLine;
    endLine = div.endLine;
  } else {
    return null;
  }

  const isFullPage = startLine <= bounds.firstAyahLine && endLine >= bounds.totalLines;
  const out = {
    mode,
    approxPage,
    startPage,
    endPage: startPage,
    startLine,
    endLine,
    subSlot,
    isFullPage,
    segments: null,
    ayahCount: 0,
    sabqiDays
  };
  out.unitShort = (typeof raw.unitShort === 'string' && raw.unitShort.trim()) ? raw.unitShort : formatSabqiUnitShort(out);
  return _alignProtos(out);
}

export function createSabqiRecord(descOrRaw, sabqiDays = 0) {
  if (!descOrRaw || typeof descOrRaw !== 'object') return null;
  return normalizeSabqiRecord({
    mode: descOrRaw.mode,
    approxPage: hasFiniteNumber(descOrRaw.approxPage) ? descOrRaw.approxPage : descOrRaw.startPage,
    startPage: hasFiniteNumber(descOrRaw.startPage) ? descOrRaw.startPage : descOrRaw.approxPage,
    endPage: descOrRaw.endPage,
    startLine: descOrRaw.startLine,
    endLine: descOrRaw.endLine,
    subSlot: descOrRaw.subSlot,
    isFullPage: descOrRaw.isFullPage,
    segments: descOrRaw.segments,
    ayahCount: descOrRaw.ayahCount,
    unitShort: descOrRaw.unitShort
  }, sabqiDays);
}

// [FIX-ALIGN-PROTOS] Selaraskan prototipe objek agar perbandingan deepStrictEqual lintas VM di Node test lulus.
export function getSabqiLineRange(item) {
  const rawPg = item && (hasFiniteNumber(item.startPage) ? item.startPage : item.approxPage);
  const pg = Math.max(1, Math.min(604, Math.round(Number(rawPg) || 1)));
  const bounds = getPageLineBounds(pg);
  if (item && hasFiniteNumber(item.startLine) && hasFiniteNumber(item.endLine)) {
    const sLn = Math.max(1, Math.min(bounds.totalLines, Math.round(Number(item.startLine))));
    const eLn = Math.max(sLn, Math.min(bounds.totalLines, Math.round(Number(item.endLine))));
    return _alignProtos({ startLine: sLn, endLine: eLn });
  }
  if (item && (item.mode === 'quarter_page' || item.mode === 'half_page') && hasFiniteNumber(item.subSlot)) {
    return getPageDivisionLineRange(pg, item.mode, item.subSlot);
  }
  return _alignProtos({ startLine: 1, endLine: bounds.totalLines });
}

export function getSabqiItemCumRanges(rawItem) {
  const item = normalizeSabqiRecord(rawItem, null);
  if (!item) return _alignProtos([]);
  if (item.mode === 'ayah') {
    const first = item.segments[0];
    const last = item.segments[item.segments.length - 1];
    const startCum = getCumulativeAyahIndex(first.surahNum, first.startAyah);
    const endCum = getCumulativeAyahIndex(last.surahNum, last.endAyah);
    return _alignProtos(startCum <= endCum ? [{ startCum, endCum }] : []);
  }
  if (item.mode === 'multi_page' || item.mode === 'one_page') {
    return _alignProtos(getPageLineCumRange(item.startPage, 1, item.endPage, getPageLineBounds(item.endPage).totalLines));
  }
  return _alignProtos(getPageLineCumRange(item.startPage, item.startLine, item.startPage, item.endLine));
}

export function getSabqiListHighlight(sabqiHistory, currentSabaqState) {
  const normalized = normalizeSabaqState(currentSabaqState);
  const list = getValidSabqiHistory(sabqiHistory, normalized);
  const lineRanges = [];
  const ayahCumRanges = [];
  list.forEach((rawItem) => {
    const item = normalizeSabqiRecord(rawItem, null);
    if (!item) return;
    if (item.mode === 'quarter_page' || item.mode === 'half_page') {
      lineRanges.push({ page: item.startPage, startLine: item.startLine, endLine: item.endLine });
    } else if (item.mode === 'multi_page') {
      makePageLineRanges(item.startPage, 1, item.endPage, getPageLineBounds(item.endPage).totalLines).forEach((r) => lineRanges.push(r));
    } else if (item.mode === 'ayah') {
      item.segments.forEach((seg) => {
        const startCum = getCumulativeAyahIndex(seg.surahNum, seg.startAyah);
        const endCum = getCumulativeAyahIndex(seg.surahNum, seg.endAyah);
        if (startCum <= endCum) ayahCumRanges.push({ startCum, endCum });
      });
    } else {
      lineRanges.push({ page: item.startPage, startLine: 1, endLine: getPageLineBounds(item.startPage).totalLines });
    }
  });
  lineRanges.sort((a, b) => a.page - b.page || a.startLine - b.startLine || a.endLine - b.endLine);
  return _alignProtos({ lineRanges, ayahCumRanges: mergeCumRanges(ayahCumRanges) });
}

export function getSabqiListCumRanges(sabqiHistory, currentSabaqState) {
  const normalized = normalizeSabaqState(currentSabaqState);
  const list = getValidSabqiHistory(sabqiHistory, normalized);
  const out = [];
  list.forEach((item) => getSabqiItemCumRanges(item).forEach((r) => out.push(r)));
  return mergeCumRanges(out);
}

export function buildBackfilledSabqiHistory(sabaqInput, daysCount = 7) {
  const normalized = normalizeSabaqState(sabaqInput);
  const items = [];
  let cursor = normalized;
  for (let i = 0; i < daysCount; i++) {
    const prev = synthesizePreviousSabaqUnit(cursor, normalized.rangeStartPage);
    if (!prev) break;
    const desc = describeCurrentSabaqUnit(prev);
    const rec = createSabqiRecord(desc, 0);
    if (rec) items.unshift(rec);
    cursor = prev;
  }
  // Tetapkan usia sabqiDays berurutan (tertua = len-1, terbaru = 0) agar graduasi tetap tepat 7 hari.
  const len = items.length;
  return items.map((item, idx) => ({ ...item, sabqiDays: Math.max(0, Math.min(6, (len - 1) - idx)) }));
}

export function formatRolling7DaySabqi(sabqiHistory, currentSabaqState) {
  const normalized = normalizeSabaqState(currentSabaqState);
  const list = getValidSabqiHistory(sabqiHistory, normalized);

  if (!list || list.length === 0) {
    if (normalized.sabaqCompleted) return 'Seluruh 30 Juz telah lulus ke Manzil (0 Sabqi)';
    return `Belum ada Sabqi\nMulai · Juz ${getJuzNumberForPage(normalized.currentPage)} · Halaman ${normalized.currentPage}`;
  }

  const count = list.length;
  if (count === 1) {
    const item = list[0];
    return `Hari ke-1 · Juz ${getJuzNumberForPage(item.approxPage)} · ${item.unitShort}`;
  }

  const first = list[0];
  const last = list[count - 1];
  const firstClean = first.mode === 'ayah' ? formatSabqiUnitShort(first, false) : first.unitShort;
  const lastClean = last.mode === 'ayah' ? formatSabqiUnitShort(last, false) : last.unitShort;
  return [
    `Mulai · Juz ${getJuzNumberForPage(first.approxPage)} · ${firstClean}`,
    `Selesai · Juz ${getJuzNumberForPage(last.approxPage)} · ${lastClean}`,
    `${count} hari terakhir`
  ].join('\n');
}

export function extractSabqiUnitBound(rawItem, isStart) {
  const item = normalizeSabqiRecord(rawItem, null);
  if (!item) return null;
  if (item.mode === 'ayah') {
    const seg = isStart ? item.segments[0] : item.segments[item.segments.length - 1];
    const sNum = seg.surahNum;
    const aNum = isStart ? seg.startAyah : seg.endAyah;
    const sObj = getSurahByNumber(sNum);
    const estPg = estimatePageForSurahAyah(sNum, aNum);
    const estBounds = getPageLineBounds(estPg);
    const juzNum = getJuzNumberForPage(estPg);
    let estLine = findMushafAyahLine(estPg, sNum, aNum, isStart);
    if (estLine === null) {
      const onPg = getAyahsOnPage(estPg);
      const idx = onPg.findIndex((x) => x.s === sNum && x.a === aNum);
      if (estBounds.ayahNums && estBounds.ayahNums.length) {
        const k = estBounds.ayahNums.length;
        if (idx >= 0 && onPg.length > 0) {
          const slotIdx = isStart
            ? Math.min(k - 1, Math.floor((idx / onPg.length) * k))
            : Math.min(k - 1, Math.max(0, Math.ceil(((idx + 1) / onPg.length) * k) - 1));
          estLine = estBounds.ayahNums[slotIdx];
        } else {
          estLine = isStart ? estBounds.firstAyahLine : estBounds.totalLines;
        }
      } else {
        estLine = idx >= 0 && onPg.length > 0
          ? (isStart ? Math.max(1, Math.floor((idx / onPg.length) * 15) + 1) : Math.min(15, Math.ceil(((idx + 1) / onPg.length) * 15)))
          : (isStart ? 1 : 15);
      }
    }
    return {
      primary: `Hal. ${estPg} Baris ${estLine}`,
      secondary: `Juz ${juzNum} · ${sObj.name} ${aNum}`
    };
  }
  if (item.mode === 'multi_page' || item.mode === 'one_page') {
    return isStart
      ? formatPageLineBoundary(item.startPage, 1, true)
      : formatPageLineBoundary(item.endPage, getPageLineBounds(item.endPage).totalLines, false);
  }
  return formatPageLineBoundary(item.startPage, isStart ? item.startLine : item.endLine, isStart);
}

export function extractSabqiStartRef(rawItem) {
  const item = normalizeSabqiRecord(rawItem, null);
  if (!item) return { page: 1, ref: { surah: 1, ayah: 1 } };
  if (item.mode === 'ayah') {
    const first = item.segments[0];
    return {
      page: estimatePageForSurahAyah(first.surahNum, first.startAyah),
      ref: { surah: first.surahNum, ayah: first.startAyah }
    };
  }
  const startLn = (item.mode === 'half_page' || item.mode === 'quarter_page') ? item.startLine : 1;
  const ref = getBoundaryRefForPageLine(item.startPage, startLn, true);
  return { page: item.startPage, ref: { surah: ref.s, ayah: ref.a } };
}

// [MULTI-SPAN-SABQI] Mengelompokkan antrean Sabqi 7 hari menjadi span kontigu; hanya memisah jika terdapat celah halaman/baris/ayat.
export function getSabqiSpans(sabqiHistory, currentSabaqState) {
  const normalized = normalizeSabaqState(currentSabaqState);
  const list = getValidSabqiHistory(sabqiHistory, normalized);
  if (!list || !list.length) return _alignProtos([]);

  const entries = list.map((item) => {
    const cums = getSabqiItemCumRanges(item);
    const startCum = cums.length ? cums[0].startCum : 0;
    const endCum = cums.length ? cums[cums.length - 1].endCum : 0;
    const isLineItem = item.mode !== 'ayah';
    let startLine = 1;
    let endLine = getPageLineBounds(item.endPage).totalLines;
    if (item.mode === 'quarter_page' || item.mode === 'half_page') {
      startLine = item.startLine;
      endLine = item.endLine;
    } else if (!isLineItem) {
      // [FIX-SABQI-AYAH-ENDLINE] Hitung startLine & endLine fisik untuk item ayah agar curExtends tidak memicu overwrite palsu dengan endLine=15.
      const firstSeg = item.segments[0];
      const lastSeg = item.segments[item.segments.length - 1];
      startLine = getPartialStartLine({ page: item.startPage, from: { s: firstSeg.surahNum, a: firstSeg.startAyah } });
      endLine = getPartialEndLine({ page: item.endPage, to: { s: lastSeg.surahNum, a: lastSeg.endAyah } });
    }
    const bStart = getPageLineBounds(item.startPage);
    const bEnd = getPageLineBounds(item.endPage);
    return {
      item,
      isLineItem,
      startPage: item.startPage,
      endPage: item.endPage,
      startLine,
      endLine,
      isFullStart: isLineItem ? (startLine <= bStart.firstAyahLine) : (startCum <= MUSHAF_PAGE_START_CUM[item.startPage]),
      isFullEnd: isLineItem ? (endLine >= bEnd.totalLines) : (endCum >= MUSHAF_PAGE_START_CUM[item.endPage + 1] - 1),
      startCum,
      endCum
    };
  // [FIX-SABQI-MIXED-SORT] Urutkan terutama berdasarkan startCum agar item campuran mode baris + ayat pada halaman yang sama selalu urut mushaf.
  }).sort((a, b) => a.startCum - b.startCum || a.startPage - b.startPage || a.startLine - b.startLine);

  const groups = [];
  entries.forEach((cur) => {
    const lastGrp = groups[groups.length - 1];
    if (!lastGrp) {
      groups.push({ items: [cur.item], first: cur, last: cur });
      return;
    }
    const prev = lastGrp.last;
    let canMerge = false;
    if (prev.isLineItem && cur.isLineItem) {
      if (cur.startPage === prev.endPage) canMerge = cur.startLine <= prev.endLine + 1;
      else if (cur.startPage === prev.endPage + 1) canMerge = prev.isFullEnd && cur.isFullStart;
    } else if (!prev.isLineItem && !cur.isLineItem) {
      canMerge = cur.startCum <= prev.endCum + 1;
    } else {
      canMerge = cur.startCum <= prev.endCum + 1 && cur.startPage <= prev.endPage + 1;
    }
    if (canMerge) {
      lastGrp.items.push(cur.item);
      const curExtends = cur.endPage > prev.endPage
        || (cur.endPage === prev.endPage && cur.endLine > prev.endLine)
        || cur.endCum > prev.endCum;
      if (curExtends) lastGrp.last = cur;
    } else {
      groups.push({ items: [cur.item], first: cur, last: cur });
    }
  });

  return _alignProtos(groups.map((grp) => {
    const bStart = extractSabqiUnitBound(grp.first.item, true);
    const bFinish = extractSabqiUnitBound(grp.last.item, false);
    const sr = extractSabqiStartRef(grp.first.item);
    const hl = getSabqiListHighlight(grp.items, normalized);
    return {
      startText: bStart ? bStart.primary : null,
      startSub: bStart ? bStart.secondary : null,
      finishText: bFinish ? bFinish.primary : null,
      finishSub: bFinish ? bFinish.secondary : null,
      startPage: sr.page,
      startRef: sr.ref,
      endPage: grp.last.endPage,
      lineRanges: hl.lineRanges,
      ayahCumRanges: hl.ayahCumRanges
    };
  }));
}

export function getSabqiRangeSummary(sabqiHistory, currentSabaqState) {
  const normalized = normalizeSabaqState(currentSabaqState);
  const list = getValidSabqiHistory(sabqiHistory, normalized);
  if (!list || list.length === 0) {
    return {
      summary: normalized.sabaqCompleted
        ? 'Seluruh 30 Juz telah lulus ke Manzil (0 Sabqi)'
        : (normalized.targetCompleted
            ? 'Target pilihan selesai · Belum ada Sabqi'
            : `Belum ada Sabqi · Mulai dari Hal. ${normalized.currentPage}`),
      startText: null,
      startSub: null,
      finishText: null,
      finishSub: null,
      spans: []
    };
  }
  const spans = getSabqiSpans(sabqiHistory, normalized);
  const firstSpan = spans[0] || {};
  return {
    summary: '',
    startText: firstSpan.startText || null,
    startSub: firstSpan.startSub || null,
    finishText: firstSpan.finishText || null,
    finishSub: firstSpan.finishSub || null,
    spans
  };
}

// [FIX-MULTIPAGE-BACKWARD-OVERLAP] Pada mode halaman penuh, periksa item.endPage < normalized.currentPage
// agar lompat mundur ke tengah rentang multi_page tidak menyimpan halaman yang belum dihafal.
export function getValidSabqiHistory(sabqiHistory, currentSabaqState) {
  const normalized = normalizeSabaqState(currentSabaqState);
  const rawHistory = Array.isArray(sabqiHistory) ? sabqiHistory.slice(-7) : [];
  const history = rawHistory.map((item) => normalizeSabqiRecord(item, null)).filter(Boolean);
  const inTarget = history.filter((item) => {
    const page = Number(item.approxPage);
    return Number.isFinite(page) && page >= normalized.rangeStartPage && page <= normalized.rangeEndPage;
  });
  if (normalized.sabaqCompleted || normalized.targetCompleted) return inTarget;
  return inTarget.filter((item) => {
    const page = Number(item.approxPage);
    if (page < normalized.currentPage) {
      if ((item.mode === 'one_page' || item.mode === 'multi_page') && item.endPage >= normalized.currentPage) return false;
      return true;
    }
    if (page > normalized.currentPage) return false;
    if (normalized.mode === 'ayah') {
      if (item.mode === 'ayah') {
        const lastSeg = item.segments[item.segments.length - 1];
        return lastSeg.surahNum < normalized.surahNum
          || (lastSeg.surahNum === normalized.surahNum && lastSeg.endAyah < normalized.startAyah);
      }
      return true;
    }
    if (normalized.mode === 'one_page' || normalized.mode === 'multi_page') {
      return item.mode === 'ayah' || item.mode === 'quarter_page' || item.mode === 'half_page';
    }
    if (item.mode === 'one_page' || item.mode === 'multi_page') return false;
    if (item.mode === 'ayah') return true;
    const curEndLine = getPageDivisionLineRange(normalized.currentPage, normalized.mode, normalized.subSlot).endLine;
    const span = getSabqiLineRange(item);
    return span.endLine < curEndLine;
  });
}

export function getSabqiItemPageSpan(item) {
  const norm = normalizeSabqiRecord(item, null);
  if (norm) return _alignProtos({ startPage: norm.startPage, endPage: norm.endPage });
  const rawPg = item && (hasFiniteNumber(item.startPage) ? item.startPage : item.approxPage);
  const fallback = hasFiniteNumber(rawPg) ? Math.max(1, Math.min(604, Math.round(Number(rawPg)))) : 1;
  return _alignProtos({ startPage: fallback, endPage: fallback });
}

export function getSabqiCoveredPageSet(sabqiHistory, rangeStartPage = 1, rangeEndPage = 604) {
  const out = new Set();
  if (!Array.isArray(sabqiHistory)) return out;
  const start = Math.max(1, Math.min(604, Math.round(Number(rangeStartPage) || 1)));
  const end = Math.max(start, Math.min(604, Math.round(Number(rangeEndPage) || 604)));
  sabqiHistory.forEach((item) => {
    if (!item) return;
    const span = getSabqiItemPageSpan(item);
    const s = Math.max(start, span.startPage);
    const e = Math.min(end, span.endPage);
    for (let p = s; p <= e; p += 1) out.add(p);
  });
  return out;
}

export function getOldestSabqiPage(sabqiHistory, memorizedFrontier, minPageFloor = 1) {
  if (!Array.isArray(sabqiHistory) || sabqiHistory.length === 0) return null;
  const floor = Math.max(1, Number(minPageFloor) || 1);
  const spans = [];
  sabqiHistory.forEach((item) => {
    if (!item) return;
    const rawPg = Number(item.approxPage);
    if (!Number.isFinite(rawPg)) return;
    const span = getSabqiItemPageSpan(item);
    const s = Math.max(floor, span.startPage);
    const e = Math.max(s, span.endPage);
    if (rawPg >= floor && rawPg <= memorizedFrontier) {
      spans.push([s, e]);
    }
  });
  if (!spans.length) return null;
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [spans[0]];
  for (let i = 1; i < spans.length; i += 1) {
    const last = merged[merged.length - 1];
    if (spans[i][0] <= last[1] + 1) {
      last[1] = Math.max(last[1], spans[i][1]);
    } else {
      merged.push(spans[i]);
    }
  }
  return merged[merged.length - 1][0];
}

// [PURE-CONSERVED-SPANS] Menghitung peta conservedPartialSpans secara murni tanpa memutasi appState,
// sehingga seluruh jalur pembacaan jadwal/Mushaf deterministik dan bebas efek samping.
export function computeConservedPartialSpans(sabqiHistory, resolvedDesc, baseConservedMap = null, sabaqInput = null) {
  if (!Array.isArray(sabqiHistory)) return _alignProtos({});
  const tBounds = normalizeSabaqState(sabaqInput || getDefaultSabaqState());
  const rawFrontier = resolvedDesc
    ? (resolvedDesc.isCompleted ? tBounds.rangeEndPage : Math.min(tBounds.rangeEndPage, Math.max(tBounds.rangeStartPage, Number(resolvedDesc.approxPage) || tBounds.rangeStartPage)))
    : tBounds.rangeEndPage;

  const map = {};
  if (baseConservedMap && typeof baseConservedMap === 'object' && !Array.isArray(baseConservedMap)) {
    Object.keys(baseConservedMap).forEach((k) => {
      const pg = Number(k);
      if (!Number.isInteger(pg) || pg < tBounds.rangeStartPage || pg > rawFrontier) return;
      const normSpan = normalizeConservedPartialSpan(baseConservedMap[k], pg);
      if (normSpan) map[pg] = normSpan;
    });
  }

  const byPage = new Map();
  sabqiHistory.forEach((rawItem) => {
    const item = normalizeSabqiRecord(rawItem, null);
    if (!item) return;
    const pg = item.startPage;
    if (!Number.isFinite(pg) || pg < 1 || pg > 604) return;
    if (!byPage.has(pg)) byPage.set(pg, []);
    byPage.get(pg).push(item);
  });

  // [FIX-BYPAGE-SORT] Iterasi halaman dalam urutan menaik agar entri lintas-halaman yang tak terurut tidak saling menimpa.
  const sortedPages = Array.from(byPage.keys()).sort((a, b) => a - b);
  sortedPages.forEach((pg) => {
    const onPage = byPage.get(pg);
    const first = onPage[0];
    const last = onPage[onPage.length - 1];

    const fullMulti = onPage.filter((x) => x.mode === 'one_page' || x.mode === 'multi_page');
    if (fullMulti.length > 0) {
      fullMulti.forEach((x) => {
        for (let p = x.startPage; p <= x.endPage; p += 1) delete map[p];
      });
      delete map[pg];
      return;
    }

    if (last.mode === 'half_page' || last.mode === 'quarter_page') {
      const bounds = getPageLineBounds(pg);
      const firstSpan = getSabqiLineRange(first);
      const lastSpan = getSabqiLineRange(last);
      const firstSeg = (first.mode === 'ayah' && Array.isArray(first.segments)) ? first.segments[0] : null;
      const pageStartEdge = firstSeg ? getPageEdgeAyah(pg, 'start') : null;
      const startedAtAyahTop = Boolean(
        firstSeg && pageStartEdge && firstSeg.surahNum === pageStartEdge.s && firstSeg.startAyah === pageStartEdge.a
      );
      const startedAtTop = (first.mode !== 'ayah' && firstSpan.startLine <= bounds.firstAyahLine)
        || startedAtAyahTop;
      const finishedBottom = Boolean(last.isFullPage || lastSpan.endLine >= bounds.totalLines);
      if (finishedBottom) {
        if (startedAtTop || Boolean(map[pg])) delete map[pg];
      } else if (startedAtTop || Boolean(map[pg])) {
        const startLn = map[pg] ? getPartialStartLine(map[pg]) : bounds.firstAyahLine;
        const endLn = Math.min(bounds.totalLines - 1, Math.max(startLn, lastSpan.endLine));
        map[pg] = createLinePartialSpan(pg, startLn, endLn);
      }
      return;
    }

    if (last.mode === 'ayah') {
      if (!Array.isArray(last.segments) || !last.segments.length) return;
      const lastSeg = last.segments[last.segments.length - 1];
      const to = { s: lastSeg.surahNum, a: lastSeg.endAyah };
      const endPg = estimatePageForSurahAyah(to.s, to.a);
      for (let p = pg; p < endPg; p += 1) delete map[p];
      const sObj = getSurahByNumber(to.s);
      const nextAyah = to.a < sObj.ayahs
        ? { s: to.s, a: to.a + 1 }
        : (to.s < 114 ? { s: to.s + 1, a: 1 } : null);
      if (!nextAyah || estimatePageForSurahAyah(nextAyah.s, nextAyah.a) > endPg) {
        delete map[endPg];
      } else if (endPg >= tBounds.rangeStartPage && endPg <= tBounds.rangeEndPage) {
        let from = to;
        let probe = stepAyahBack(to.s, to.a);
        while (probe && estimatePageForSurahAyah(probe.s, probe.a) >= endPg
            && (probe.s > tBounds.targetStartSurahNum || (probe.s === tBounds.targetStartSurahNum && probe.a >= tBounds.targetStartAyah))) {
          from = probe;
          probe = stepAyahBack(probe.s, probe.a);
        }
        map[endPg] = createAyahPartialSpan(endPg, from, to);
      }
    }
  });

  return _alignProtos(map);
}

export function syncConservedPartialSpans(sabqiHistory, resolvedDesc, targetState = appState) {
  if (!targetState || !Array.isArray(sabqiHistory)) return;
  targetState.conservedPartialSpans = computeConservedPartialSpans(
    sabqiHistory,
    resolvedDesc,
    targetState.conservedPartialSpans,
    targetState.sabaq
  );
}

// [FIX-SABQI-OVERLAP] Pengurangan interval tertutup [a, b] - [subFrom, subTo] dalam ruang baris atau indeks ayat kumulatif.
// Dipakai agar sisa halaman yang sudah lulus ke Manzil tetap muncul tanpa menduplikasi baris/ayat yang masih aktif di sabqiHistory.
export function subtractClosedIntervals(intervals, subFrom, subTo) {
  const out = [];
  for (let i = 0; i < intervals.length; i += 1) {
    const [a, b] = intervals[i];
    if (subTo < a || subFrom > b) {
      out.push([a, b]);
    } else {
      if (a < subFrom) out.push([a, subFrom - 1]);
      if (b > subTo) out.push([subTo + 1, b]);
    }
  }
  return out;
}

export function getAllPartialPageSpans(sabqiHistory, sabaqDesc, stateOverride = null) {
  if (!Array.isArray(sabqiHistory)) return _alignProtos([]);
  const refState = stateOverride || appState;
  const targetScope = normalizeSabaqState((refState && refState.sabaq) || getDefaultSabaqState());
  const resolvedDesc = sabaqDesc
    ? (sabaqDesc.approxPage !== undefined
      ? sabaqDesc
      : describeCurrentSabaqUnit(normalizeSabaqState(sabaqDesc)))
    : describeCurrentSabaqUnit(targetScope);
  if (!resolvedDesc) return _alignProtos([]);

  const rawFrontier = Number(resolvedDesc.approxPage) || 1;
  const memorizedFrontier = resolvedDesc.isCompleted
    ? 604
    : Math.min(604, Math.max(1, rawFrontier));
  const baseConservedMap = (refState && refState.conservedPartialSpans) || {};
  const conservedMap = computeConservedPartialSpans(sabqiHistory, resolvedDesc, baseConservedMap, targetScope);
  const gradCeiling = getUnclampedGraduatedNewPage(sabqiHistory, resolvedDesc, targetScope);
  const oldestPage = getOldestSabqiPage(sabqiHistory, memorizedFrontier, targetScope.rangeStartPage);
  // [FIX-PARTIAL-GRAD] Jika paruh awal halaman (mis. Baris 1-8) bergraduasi 1 per 1 dari Sabqi saat Sabaq
  // berada pada bagian lanjutan halaman yang sama (subSlot > 0 / ayat lanjutan), tetap tampilkan paruh awal tsb
  // di Manzil tanpa membocorkannya saat Sabaq berada di awal halaman (subSlot === 0).
  const isConservedPartialBehindSabaq = (ps, sabaqNorm) => {
    if (!ps || !sabaqNorm) return false;
    if (sabaqNorm.sabaqCompleted || sabaqNorm.targetCompleted) return true;
    if (ps.page < sabaqNorm.currentPage) return true;
    if (ps.page > sabaqNorm.currentPage) return false;
    if (sabaqNorm.mode === 'ayah') {
      if (ps.to && ps.to.s && ps.to.a) {
        return sabaqNorm.surahNum > ps.to.s || (sabaqNorm.surahNum === ps.to.s && sabaqNorm.startAyah > ps.to.a);
      }
      const endLn = getPartialEndLine(ps);
      const curLn = findMushafAyahLine(ps.page, sabaqNorm.surahNum, sabaqNorm.startAyah, true);
      if (curLn !== null) return curLn > endLn;
      // [FIX-8LINE-AYAH-BEHIND] Gunakan getPageLineBounds agar Hal. 1 & 2 (8 baris) sebelum quran-mushaf.json termuat
      // tidak dihitung dengan skala 15 baris yang memicu kebocoran parsial prematur ke Manzil.
      const bounds = getPageLineBounds(ps.page);
      const onPg = getAyahsOnPage(ps.page);
      const idx = onPg.findIndex((x) => x.s === sabaqNorm.surahNum && x.a === sabaqNorm.startAyah);
      if (idx > 0 && onPg.length > 0) {
        if (bounds.ayahNums && bounds.ayahNums.length) {
          const k = bounds.ayahNums.length;
          return bounds.ayahNums[Math.min(k - 1, Math.floor((idx / onPg.length) * k))] > endLn;
        }
        return (Math.floor((idx / onPg.length) * bounds.totalLines) + 1) > endLn;
      }
      return false;
    }
    if (sabaqNorm.mode === 'half_page' || sabaqNorm.mode === 'quarter_page') {
      const curStartLn = getPageDivisionLineRange(ps.page, sabaqNorm.mode, sabaqNorm.subSlot).startLine;
      return getPartialEndLine(ps) < curStartLn;
    }
    return false;
  };

  const normalizedSabqi = sabqiHistory
    .map((item) => normalizeSabqiRecord(item, null))
    .filter((item) => item && item.endPage >= targetScope.rangeStartPage && item.startPage <= targetScope.rangeEndPage);
  const coveringItemsByPage = new Map();
  normalizedSabqi.forEach((item) => {
    const sPg = Math.max(targetScope.rangeStartPage, item.startPage);
    const ePg = Math.min(targetScope.rangeEndPage, item.endPage);
    for (let p = sPg; p <= ePg; p += 1) {
      if (!coveringItemsByPage.has(p)) coveringItemsByPage.set(p, []);
      coveringItemsByPage.get(p).push(item);
    }
  });

  // [FIX-SABQI-OVERLAP] Halaman yang disentuh sabqiHistory diproses eksklusif lewat pengurangan interval di bawah;
  // conservedPages hanya mengambil halaman yang bebas dari item Sabqi aktif (mencegah bocornya watermark
  // computeConservedPartialSpans saat sabqiHistory tidak urut atau memiliki paruh halaman aktif).
  const conservedPages = Object.keys(conservedMap)
    .map(Number)
    .filter((pg) => Number.isFinite(pg) && pg >= targetScope.rangeStartPage
      && !coveringItemsByPage.has(pg)
      && (oldestPage === null || pg < oldestPage)
      && (pg <= Math.min(targetScope.rangeEndPage, gradCeiling) || (pg <= targetScope.rangeEndPage && pg === rawFrontier
          && isConservedPartialBehindSabaq(conservedMap[pg], targetScope))))
    .sort((a, b) => a - b);
  const partialList = conservedPages.map((pg) => conservedMap[pg]);

  const candidatePages = Array.from(coveringItemsByPage.keys()).sort((a, b) => a - b);
  if (!candidatePages.length) return _alignProtos(partialList);

  const targetStartCum = getCumulativeAyahIndex(targetScope.targetStartSurahNum, targetScope.targetStartAyah);
  candidatePages.forEach((pg) => {
    const rawBase = baseConservedMap[pg];
    const normBase = rawBase ? normalizeConservedPartialSpan(rawBase, pg) : null;
    const isEligible = (pg === oldestPage || pg <= gradCeiling)
      || (pg <= targetScope.rangeEndPage && pg === rawFrontier && normBase && isConservedPartialBehindSabaq(normBase, targetScope));
    if (!isEligible) return;

    const coveringItems = coveringItemsByPage.get(pg) || [];
    if (!coveringItems.length) return;

    const bounds = getPageLineBounds(pg);
    const pageStartCum = MUSHAF_PAGE_START_CUM[pg];
    const pageEndCum = MUSHAF_PAGE_START_CUM[pg + 1] - 1;
    const sabqiCumIntervals = [];
    const sabqiLineIntervals = [];
    let hasAyahSabqi = false;

    coveringItems.forEach((item) => {
      if (item.mode === 'ayah') {
        hasAyahSabqi = true;
        getSabqiItemCumRanges(item).forEach((r) => {
          const cStart = Math.max(pageStartCum, r.startCum);
          const cEnd = Math.min(pageEndCum, r.endCum);
          if (cStart <= cEnd) {
            sabqiCumIntervals.push([cStart, cEnd]);
            const fRef = getSurahAyahFromCumIndex(cStart);
            const tRef = getSurahAyahFromCumIndex(cEnd);
            const sLn = getPartialStartLine({ page: pg, from: fRef });
            const eLn = Math.max(sLn, getPartialEndLine({ page: pg, to: tRef }));
            sabqiLineIntervals.push([sLn, eLn]);
          }
        });
      } else if (item.mode === 'one_page' || item.mode === 'multi_page') {
        sabqiLineIntervals.push([1, bounds.totalLines]);
        sabqiCumIntervals.push([pageStartCum, pageEndCum]);
      } else {
        const lr = getSabqiLineRange(item);
        sabqiLineIntervals.push([lr.startLine, lr.endLine]);
        getSabqiItemCumRanges(item).forEach((r) => {
          const cStart = Math.max(pageStartCum, r.startCum);
          const cEnd = Math.min(pageEndCum, r.endCum);
          if (cStart <= cEnd) sabqiCumIntervals.push([cStart, cEnd]);
        });
      }
    });

    // Jika baseConservedMap[pg] sudah ada, kurangi seluruh interval Sabqi aktif pada halaman pg dari normBase
    // sehingga bagian yang masih di Sabqi tidak pernah ikut masuk ke Manzil.
    if (normBase) {
      if (normBase.from && normBase.to) {
        let remCum = [[
          Math.max(pageStartCum, getCumulativeAyahIndex(normBase.from.s, normBase.from.a)),
          Math.min(pageEndCum, getCumulativeAyahIndex(normBase.to.s, normBase.to.a))
        ]];
        if (remCum[0][0] <= remCum[0][1]) {
          sabqiCumIntervals.forEach(([sC, eC]) => {
            remCum = subtractClosedIntervals(remCum, sC, eC);
          });
          remCum.forEach(([aC, bC]) => {
            partialList.push(createAyahPartialSpan(pg, getSurahAyahFromCumIndex(aC), getSurahAyahFromCumIndex(bC)));
          });
        }
      } else {
        let remLines = [[getPartialStartLine(normBase), getPartialEndLine(normBase)]];
        if (remLines[0][0] <= remLines[0][1]) {
          sabqiLineIntervals.forEach(([sL, eL]) => {
            remLines = subtractClosedIntervals(remLines, sL, eL);
          });
          remLines.forEach(([aL, bL]) => {
            partialList.push(createLinePartialSpan(pg, aL, bL));
          });
        }
      }
      return;
    }

    // Jika baseConservedMap[pg] kosong, hanya boleh mengembalikan prefiks yang berada SEBELUM item Sabqi paling awal
    // (untuk kompatibilitas uji unit in-memory saat awal halaman sudah tereviksi dari sabqiHistory tanpa syncConservedPartialSpans).
    // Jangan pernah memancarkan ulang item Sabqi aktif yang mulai di awal halaman (akar bug tumpang tindih Hal. 5 Baris 1-8).
    if (!hasAyahSabqi) {
      if (!sabqiLineIntervals.length) return;
      const minSabqiStartLine = Math.min(...sabqiLineIntervals.map(([sL]) => sL));
      if (minSabqiStartLine > bounds.firstAyahLine) {
        partialList.push(createLinePartialSpan(pg, bounds.firstAyahLine, minSabqiStartLine - 1));
      }
      return;
    }

    if (!sabqiCumIntervals.length) return;
    const minSabqiStartCum = Math.min(...sabqiCumIntervals.map(([sC]) => sC));
    const floorCum = pg === targetScope.rangeStartPage ? Math.max(pageStartCum, targetStartCum) : pageStartCum;
    if (minSabqiStartCum > floorCum) {
      const from = getSurahAyahFromCumIndex(floorCum);
      const to = getSurahAyahFromCumIndex(minSabqiStartCum - 1);
      if (estimatePageForSurahAyah(to.s, to.a) === pg) {
        partialList.push(createAyahPartialSpan(pg, from, to));
      }
    }
  });
  return _alignProtos(partialList.sort((a, b) => a.page - b.page || (a.startLine || 0) - (b.startLine || 0)));
}

export function getPartialPageSpan(sabqiHistory, sabaqDesc, stateOverride = null) {
  return getAllPartialPageSpans(sabqiHistory, sabaqDesc, stateOverride)[0] || null;
}

// [PURE-CONSERVED-SPANS] Membaca batas halaman lulus tanpa memutasi appState.conservedPartialSpans.
export function getUnclampedGraduatedNewPage(sabqiHistory, sabaqDesc, sabaqInput = null, stateOverride = null) {
  const refState = stateOverride || appState;
  const target = normalizeSabaqState(sabaqInput || (refState && refState.sabaq) || getDefaultSabaqState());
  const resolvedDesc = sabaqDesc
    ? (sabaqDesc.approxPage !== undefined
      ? sabaqDesc
      : describeCurrentSabaqUnit(normalizeSabaqState(sabaqDesc)))
    : describeCurrentSabaqUnit(target);
  const rawFrontier = Number(resolvedDesc && resolvedDesc.approxPage) || 1;
  const fullMushafCompleted = target.sabaqCompleted
    && target.rangeStartPage === 1
    && target.rangeEndPage === 604;
  const memorizedFrontier = fullMushafCompleted
    ? 604
    : (resolvedDesc && resolvedDesc.isCompleted)
      ? Math.min(target.rangeEndPage, rawFrontier)
      : Math.min(target.rangeEndPage, Math.max(target.rangeStartPage - 1, rawFrontier - 1));
  const oldestSabqiPage = getOldestSabqiPage(sabqiHistory, Math.max(memorizedFrontier, rawFrontier), target.rangeStartPage);
  return Math.max(0, oldestSabqiPage === null ? memorizedFrontier : oldestSabqiPage - 1);
}

export function getGraduatedFullPages(sabqiHistory, sabaqDesc, sabaqInput = null, stateOverride = null) {
  const refState = stateOverride || appState;
  const target = normalizeSabaqState(sabaqInput || (refState && refState.sabaq) || getDefaultSabaqState());
  const resolvedDesc = sabaqDesc
    ? (sabaqDesc.approxPage !== undefined
      ? sabaqDesc
      : describeCurrentSabaqUnit(normalizeSabaqState(sabaqDesc)))
    : describeCurrentSabaqUnit(target);
  const maxCeiling = getUnclampedGraduatedNewPage(sabqiHistory, resolvedDesc, target, refState);
  const conservedMap = computeConservedPartialSpans(
    sabqiHistory,
    resolvedDesc,
    (refState && refState.conservedPartialSpans) || {},
    target
  );
  const sabqiPages = getSabqiCoveredPageSet(sabqiHistory, target.rangeStartPage, target.rangeEndPage);
  const end = Math.min(target.rangeEndPage, maxCeiling);
  const pages = [];
  for (let p = target.rangeStartPage; p <= end; p += 1) {
    if (!Object.prototype.hasOwnProperty.call(conservedMap, p) && !sabqiPages.has(p)) pages.push(p);
  }
  return pages;
}

export function getMaxGraduatedNewPage(sabqiHistory, sabaqDesc, sabaqInput = null, stateOverride = null) {
  const refState = stateOverride || appState;
  const target = normalizeSabaqState(sabaqInput || (refState && refState.sabaq) || getDefaultSabaqState());
  const resolvedDesc = sabaqDesc
    ? (sabaqDesc.approxPage !== undefined
      ? sabaqDesc
      : describeCurrentSabaqUnit(normalizeSabaqState(sabaqDesc)))
    : describeCurrentSabaqUnit(target);
  let maxGrad = getUnclampedGraduatedNewPage(sabqiHistory, resolvedDesc, target, refState);
  const conservedMap = computeConservedPartialSpans(
    sabqiHistory,
    resolvedDesc,
    (refState && refState.conservedPartialSpans) || {},
    target
  );
  for (const pgKey of Object.keys(conservedMap)) {
    const pg = Number(pgKey);
    if (Number.isFinite(pg)
        && pg >= target.rangeStartPage
        && pg <= target.rangeEndPage
        && pg <= maxGrad) maxGrad = Math.min(maxGrad, pg - 1);
  }
  return Math.max(0, maxGrad);
}

// [FIX-SABQI-7DAY] Graduasi Sabqi dipisahkan (decoupled) dari lulus/gagal/stop Sabaq:
// setiap item Sabqi bergraduasi ke Manzil tepat setelah melewati 7 hari lancar di Sabqi (sabqiDays >= 7),
// sehingga item hari ke-1/ke-2 tidak pernah lulus prematur saat Sabaq diulang atau dihentikan.
export function graduateAgedSabqiItems(targetState = appState) {
  if (!targetState) return 0;
  const rawHist = Array.isArray(targetState.sabqiHistory) ? targetState.sabqiHistory.slice(-7) : [];
  if (rawHist.length === 0) return 0;
  const len = rawHist.length;
  const aged = rawHist.map((item, idx) => {
    const hasAge = item && item.sabqiDays !== undefined && item.sabqiDays !== null && typeof item.sabqiDays !== 'boolean' && Number.isFinite(Number(item.sabqiDays));
    const baseDays = hasAge ? Math.max(0, Math.round(Number(item.sabqiDays))) : Math.max(0, (len - 1) - idx);
    return { ...item, sabqiDays: baseDays + 1 };
  });
  const graduated = aged.filter((item) => item.sabqiDays >= 7);
  const remaining = aged.filter((item) => item.sabqiDays < 7);
  graduated.forEach((ev) => conserveEvictedSabqiSpan(ev, remaining, targetState));
  targetState.sabqiHistory = remaining;
  return graduated.length;
}

// [STRUCTURED-SABQI-NO-REGEX] Memproses konservasi halaman parsial saat item Sabqi keluar setelah 7 hari murni via field numerik.
// [FIX-CROSSPAGE-AYAH-EVICT] Item ayah lintas-halaman juga membersihkan conservedPartialSpans pada startPg <= p < endPg.
export function conserveEvictedSabqiSpan(evicted, remainingHist, targetState = appState) {
  const ev = normalizeSabqiRecord(evicted, null);
  if (!ev || !targetState) return;
  if (!targetState.conservedPartialSpans || typeof targetState.conservedPartialSpans !== 'object') {
    targetState.conservedPartialSpans = {};
  }
  const remCoversPage = (pg) => remainingHist.some((x) => {
    const sp = getSabqiItemPageSpan(x);
    return pg >= sp.startPage && pg <= sp.endPage;
  });

  if (ev.mode === 'one_page' || ev.mode === 'multi_page') {
    for (let p = ev.startPage; p <= ev.endPage; p += 1) {
      if (!remCoversPage(p)) delete targetState.conservedPartialSpans[p];
    }
    return;
  }

  if (ev.mode === 'quarter_page' || ev.mode === 'half_page') {
    if (!remCoversPage(ev.startPage)) {
      const evBounds = getPageLineBounds(ev.startPage);
      const finishesPage = Boolean(ev.isFullPage || ev.endLine >= evBounds.totalLines);
      if (finishesPage) {
        delete targetState.conservedPartialSpans[ev.startPage];
      } else {
        const prevSpan = targetState.conservedPartialSpans[ev.startPage];
        const sLn = prevSpan ? getPartialStartLine(prevSpan) : evBounds.firstAyahLine;
        targetState.conservedPartialSpans[ev.startPage] = createLinePartialSpan(ev.startPage, sLn, Math.max(sLn, ev.endLine));
      }
    }
    return;
  }

  if (ev.mode === 'ayah' && Array.isArray(ev.segments) && ev.segments.length > 0) {
    const firstSeg = ev.segments[0];
    const lastSeg = ev.segments[ev.segments.length - 1];
    const startPg = estimatePageForSurahAyah(firstSeg.surahNum, firstSeg.startAyah);
    const to = { s: lastSeg.surahNum, a: lastSeg.endAyah };
    const endPg = estimatePageForSurahAyah(to.s, to.a);
    for (let p = startPg; p < endPg; p += 1) {
      if (!remCoversPage(p)) delete targetState.conservedPartialSpans[p];
    }
    const sObj = getSurahByNumber(to.s);
    const nextAyah = to.a < sObj.ayahs ? { s: to.s, a: to.a + 1 } : (to.s < 114 ? { s: to.s + 1, a: 1 } : null);
    const tBounds = normalizeSabaqState((targetState && targetState.sabaq) || getDefaultSabaqState());
    if (endPg <= tBounds.rangeEndPage && !remCoversPage(endPg)) {
      if (!nextAyah || estimatePageForSurahAyah(nextAyah.s, nextAyah.a) > endPg) {
        delete targetState.conservedPartialSpans[endPg];
      } else {
        let from = to;
        let probe = stepAyahBack(to.s, to.a);
        while (probe && estimatePageForSurahAyah(probe.s, probe.a) >= endPg
            && (probe.s > tBounds.targetStartSurahNum || (probe.s === tBounds.targetStartSurahNum && probe.a >= tBounds.targetStartAyah))) {
          from = probe;
          probe = stepAyahBack(probe.s, probe.a);
        }
        targetState.conservedPartialSpans[endPg] = createAyahPartialSpan(endPg, from, to);
      }
    }
  }
}

export function finalizeTargetJuzGraduationIfDrained(prevHistLen, targetState = appState) {
  let autoGraduatedJuz = null;
  if (!targetState) return null;
  const sabaqAfter = normalizeSabaqState(targetState.sabaq);
  if (sabaqAfter.targetCompleted && !sabaqAfter.sabaqCompleted && sabaqAfter.targetJuz > 0
      && prevHistLen > 0 && Array.isArray(targetState.sabqiHistory) && targetState.sabqiHistory.length === 0) {
    const nextPrior = new Set(parsePriorJuzList(targetState.priorJuzList));
    nextPrior.add(sabaqAfter.targetJuz);
    targetState.priorJuzList = Array.from(nextPrior).sort((a, b) => a - b);
    autoGraduatedJuz = sabaqAfter.targetJuz;
    if (targetState.conservedPartialSpans) {
      for (let p = sabaqAfter.rangeStartPage; p <= sabaqAfter.rangeEndPage; p += 1) {
        delete targetState.conservedPartialSpans[p];
      }
    }
  }
  return autoGraduatedJuz;
}
