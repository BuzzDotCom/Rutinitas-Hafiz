import { getSurahByNumber, getCumulativeAyahIndex, MUSHAF_PAGE_START_CUM, getSurahAyahFromCumIndex, estimatePageForSurahAyah, getJuzNumberForPage } from '../data/mushaf.js';
import { getStaticPageLineBounds, getRealPageAyahLineBounds, areLinesContiguousOnPage, findStaticAyahLine, toGlobalLineIndex, fromGlobalLineIndex } from '../data/mushaf-line-map.js';
import { normalizeLang } from '../i18n/index.js';
import { parsePriorJuzList, mergeCumRanges, getUnitCoveredAyahRanges, normalizeMemorizedUnit, normalizeMemorizedUnits } from './interval-math.js';
import { normalizeTargetRange, getPageLineBounds, getPageDivisionLineRange, getBoundaryRefForPageLine, formatPageLineBoundary, getPageLineCumRange, createLinePartialSpan, createAyahPartialSpan, makePageLineRanges, getPartialStartLine, getPartialEndLine, formatMemorizedUnitShort, deriveActiveFrontier } from './sabaq-engine.js';

function resolveUnitsAndScope(stateOrUnits, targetRangeOverride = null, frontierOverride = null) {
  const isStateObj = stateOrUnits && !Array.isArray(stateOrUnits) && typeof stateOrUnits === 'object';
  const refState = isStateObj ? stateOrUnits : {};
  const units = Array.isArray(stateOrUnits)
    ? stateOrUnits.map(normalizeMemorizedUnit).filter(Boolean)
    : (Array.isArray(refState.memorizedUnits) ? refState.memorizedUnits : []);
  const targetRange = targetRangeOverride
    ? normalizeTargetRange(targetRangeOverride)
    : normalizeTargetRange(refState.targetRange);
  const frontier = frontierOverride || (isStateObj
    ? deriveActiveFrontier({ ...refState, memorizedUnits: units, targetRange })
    : {
        mode: refState.sabaqMode || 'half_page',
        targetRange,
        currentPage: targetRange.endPage,
        subSlot: 0,
        surahNum: targetRange.endSurah,
        startAyah: targetRange.endAyah,
        sabaqCompleted: true,
        targetCompleted: false
      });
  return { units, targetRange, frontier };
}

export function getSabqiUnitPageSpan(unit) {
  const norm = normalizeMemorizedUnit(unit);
  if (!norm) return { startPage: 1, endPage: 1 };
  if (norm.kind === 'ayah') {
    const fRef = getSurahAyahFromCumIndex(norm.startCum);
    const lRef = getSurahAyahFromCumIndex(norm.endCum);
    const startPage = estimatePageForSurahAyah(fRef.s, fRef.a);
    const endPage = Math.max(startPage, estimatePageForSurahAyah(lRef.s, lRef.a));
    return { startPage, endPage };
  }
  const p1 = fromGlobalLineIndex(norm.startLineIdx).page;
  const p2 = fromGlobalLineIndex(norm.endLineIdx).page;
  return { startPage: p1, endPage: Math.max(p1, p2) };
}

export function getSabqiUnitLineRange(unit) {
  const norm = normalizeMemorizedUnit(unit);
  if (!norm || norm.kind !== 'line') {
    const bounds = getPageLineBounds(getSabqiUnitPageSpan(unit).startPage);
    return { startLine: 1, endLine: bounds.totalLines };
  }
  const p1L1 = fromGlobalLineIndex(norm.startLineIdx);
  const p2L2 = fromGlobalLineIndex(norm.endLineIdx);
  if (norm.unitMode === 'one_page' || norm.unitMode === 'multi_page') {
    const b1 = getPageLineBounds(p1L1.page);
    const b2 = getPageLineBounds(p2L2.page);
    const isSinglePartial = p1L1.page === p2L2.page && (p1L1.line > b1.firstAyahLine || p2L2.line < b2.totalLines);
    if (!isSinglePartial) {
      return {
        startLine: p1L1.line <= b1.firstAyahLine ? 1 : p1L1.line,
        endLine: p1L1.page === p2L2.page ? b1.totalLines : p2L2.line
      };
    }
  }
  return {
    startLine: p1L1.line,
    endLine: p1L1.page === p2L2.page ? p2L2.line : getPageLineBounds(p1L1.page).totalLines
  };
}

export function getSabqiUnitCumRanges(unit) {
  const norm = normalizeMemorizedUnit(unit);
  if (!norm) return [];
  if (norm.kind === 'ayah') {
    return [{ startCum: norm.startCum, endCum: norm.endCum }];
  }
  const p1L1 = fromGlobalLineIndex(norm.startLineIdx);
  const p2L2 = fromGlobalLineIndex(norm.endLineIdx);
  return getPageLineCumRange(p1L1.page, p1L1.line, p2L2.page, p2L2.line);
}

export function getSabqiUnits(stateOrUnits, targetRangeOverride = null, frontierOverride = null) {
  const { units, targetRange, frontier } = resolveUnitsAndScope(stateOrUnits, targetRangeOverride, frontierOverride);
  const tStartCum = getCumulativeAyahIndex(targetRange.startSurah, targetRange.startAyah);
  const tEndCum = getCumulativeAyahIndex(targetRange.endSurah, targetRange.endAyah);
  const isTargetDone = Boolean(frontier.sabaqCompleted || frontier.targetCompleted);
  const fEndLine = (frontier.mode === 'quarter_page' || frontier.mode === 'half_page')
    ? getPageDivisionLineRange(frontier.currentPage, frontier.mode, frontier.subSlot).endLine
    : 1;
  const fCum = getCumulativeAyahIndex(frontier.surahNum, frontier.startAyah);

  const filtered = units.filter((u) => {
    if (!u || u.status !== 'sabqi') return false;
    if (u.kind === 'ayah') {
      if (u.endCum < tStartCum || u.startCum > tEndCum) return false;
      if (!isTargetDone && frontier.mode === 'ayah' && u.endCum >= fCum) return false;
      if (!isTargetDone && frontier.mode !== 'ayah') {
        const sp = getSabqiUnitPageSpan(u);
        if (sp.startPage > frontier.currentPage) return false;
      }
      return true;
    }
    const p1L1 = fromGlobalLineIndex(u.startLineIdx);
    const p2L2 = fromGlobalLineIndex(u.endLineIdx);
    if (p2L2.page < targetRange.startPage || p1L1.page > targetRange.endPage) return false;
    if (!isTargetDone) {
      if (frontier.mode === 'ayah') {
        if (p1L1.page > frontier.currentPage) return false;
      } else if (u.unitMode === 'one_page' || u.unitMode === 'multi_page') {
        if (p2L2.page >= frontier.currentPage) return false;
      } else if (p1L1.page > frontier.currentPage) {
        return false;
      } else if (p1L1.page === frontier.currentPage) {
        if (frontier.mode === 'one_page' || frontier.mode === 'multi_page') return true;
        if (p2L2.line >= fEndLine) return false;
      }
    }
    return true;
  });

  // Kembalikan maks 7 item urut dari terlama (sabqiPasses tertinggi) ke terbaru (0).
  return filtered
    .slice()
    .sort((a, b) => (b.sabqiPasses - a.sabqiPasses) || ((a.startLineIdx ?? a.startCum) - (b.startLineIdx ?? b.startCum)))
    .slice(-7);
}

export function getSabqiListHighlight(stateOrUnits, targetRangeOverride = null, frontierOverride = null) {
  const list = getSabqiUnits(stateOrUnits, targetRangeOverride, frontierOverride);
  const lineRanges = [];
  const ayahCumRanges = [];
  list.forEach((item) => {
    if (item.kind === 'ayah') {
      ayahCumRanges.push({ startCum: item.startCum, endCum: item.endCum });
      return;
    }
    const p1L1 = fromGlobalLineIndex(item.startLineIdx);
    const p2L2 = fromGlobalLineIndex(item.endLineIdx);
    if (item.unitMode === 'multi_page' || (item.unitMode === 'one_page' && p1L1.line <= getPageLineBounds(p1L1.page).firstAyahLine && p2L2.line >= getPageLineBounds(p2L2.page).totalLines)) {
      makePageLineRanges(p1L1.page, 1, p2L2.page, getPageLineBounds(p2L2.page).totalLines).forEach((r) => lineRanges.push(r));
    } else if (p1L1.page === p2L2.page) {
      lineRanges.push({ page: p1L1.page, startLine: p1L1.line, endLine: p2L2.line });
    } else {
      makePageLineRanges(p1L1.page, p1L1.line, p2L2.page, p2L2.line).forEach((r) => lineRanges.push(r));
    }
  });
  lineRanges.sort((a, b) => a.page - b.page || a.startLine - b.startLine || a.endLine - b.endLine);
  return { lineRanges, ayahCumRanges: mergeCumRanges(ayahCumRanges) };
}

export function getSabqiListCumRanges(stateOrUnits, targetRangeOverride = null, frontierOverride = null) {
  const list = getSabqiUnits(stateOrUnits, targetRangeOverride, frontierOverride);
  const out = [];
  list.forEach((item) => getSabqiUnitCumRanges(item).forEach((r) => out.push(r)));
  return mergeCumRanges(out);
}

export function extractSabqiUnitBound(unit, isStart, lang = 'id') {
  const item = normalizeMemorizedUnit(unit);
  if (!item) return null;
  if (item.kind === 'ayah') {
    const ref = getSurahAyahFromCumIndex(isStart ? item.startCum : item.endCum);
    const sObj = getSurahByNumber(ref.s);
    const estPg = estimatePageForSurahAyah(ref.s, ref.a);
    const estBounds = getStaticPageLineBounds(estPg);
    const juzNum = getJuzNumberForPage(estPg);
    let estLine = findStaticAyahLine(estPg, ref.s, ref.a, isStart);
    if (estLine === null) estLine = isStart ? estBounds.firstAyahLine : estBounds.totalLines;
    return {
      primary: lang === 'en' ? `Pg. ${estPg} Line ${estLine}` : `Hal. ${estPg} Baris ${estLine}`,
      secondary: `Juz ${juzNum} · ${sObj.name} ${ref.a}`
    };
  }
  const p1L1 = fromGlobalLineIndex(item.startLineIdx);
  const p2L2 = fromGlobalLineIndex(item.endLineIdx);
  if (item.unitMode === 'multi_page' || item.unitMode === 'one_page') {
    const b1 = getStaticPageLineBounds(p1L1.page);
    const b2 = getStaticPageLineBounds(p2L2.page);
    const sLn = p1L1.line <= b1.firstAyahLine ? 1 : p1L1.line;
    const eLn = p2L2.line >= b2.totalLines ? b2.totalLines : p2L2.line;
    return isStart
      ? formatPageLineBoundary(p1L1.page, sLn, true, lang)
      : formatPageLineBoundary(p2L2.page, eLn, false, lang);
  }
  return isStart
    ? formatPageLineBoundary(p1L1.page, p1L1.line, true, lang)
    : formatPageLineBoundary(p2L2.page, p2L2.line, false, lang);
}

export function extractSabqiStartRef(unit) {
  const item = normalizeMemorizedUnit(unit);
  if (!item) return { page: 1, ref: { surah: 1, ayah: 1 } };
  if (item.kind === 'ayah') {
    const first = getSurahAyahFromCumIndex(item.startCum);
    return {
      page: estimatePageForSurahAyah(first.s, first.a),
      ref: { surah: first.s, ayah: first.a }
    };
  }
  const p1L1 = fromGlobalLineIndex(item.startLineIdx);
  const startLn = (item.unitMode === 'half_page' || item.unitMode === 'quarter_page') ? p1L1.line : 1;
  const ref = getBoundaryRefForPageLine(p1L1.page, startLn, true);
  return { page: p1L1.page, ref: { surah: ref.s, ayah: ref.a } };
}

export function formatRolling7DaySabqi(stateOrUnits, targetRangeOverride = null, frontierOverride = null, langOverride = null) {
  const { frontier } = resolveUnitsAndScope(stateOrUnits, targetRangeOverride, frontierOverride);
  const lang = normalizeLang(langOverride || (stateOrUnits && !Array.isArray(stateOrUnits) && stateOrUnits.language) || frontier.language);
  const isEn = lang === 'en';
  const list = getSabqiUnits(stateOrUnits, targetRangeOverride, frontier);
  if (!list.length) {
    if (frontier.sabaqCompleted) {
      return isEn ? 'All 30 Juz have graduated to Manzil (0 Sabqi)' : 'Seluruh 30 Juz telah lulus ke Manzil (0 Sabqi)';
    }
    return isEn
      ? `No Sabqi yet\nStart · Juz ${getJuzNumberForPage(frontier.currentPage)} · Page ${frontier.currentPage}`
      : `Belum ada Sabqi\nMulai · Juz ${getJuzNumberForPage(frontier.currentPage)} · Halaman ${frontier.currentPage}`;
  }
  const count = list.length;
  if (count === 1) {
    const sp = getSabqiUnitPageSpan(list[0]);
    return isEn
      ? `Day 1 · Juz ${getJuzNumberForPage(sp.startPage)} · ${formatMemorizedUnitShort(list[0], true, lang)}`
      : `Hari ke-1 · Juz ${getJuzNumberForPage(sp.startPage)} · ${formatMemorizedUnitShort(list[0], true, lang)}`;
  }
  const first = list[0];
  const last = list[count - 1];
  const fSp = getSabqiUnitPageSpan(first);
  const lSp = getSabqiUnitPageSpan(last);
  return [
    `${isEn ? 'Start' : 'Mulai'} · Juz ${getJuzNumberForPage(fSp.startPage)} · ${formatMemorizedUnitShort(first, false, lang)}`,
    `${isEn ? 'Finish' : 'Selesai'} · Juz ${getJuzNumberForPage(lSp.startPage)} · ${formatMemorizedUnitShort(last, false, lang)}`,
    isEn ? `Last ${count} ${count === 1 ? 'day' : 'days'}` : `${count} hari terakhir`
  ].join('\n');
}

export function getSabqiSpans(stateOrUnits, targetRangeOverride = null, frontierOverride = null, langOverride = null) {
  const lang = normalizeLang(langOverride || (stateOrUnits && !Array.isArray(stateOrUnits) && stateOrUnits.language) || (frontierOverride && frontierOverride.language));
  const { targetRange, frontier } = resolveUnitsAndScope(stateOrUnits, targetRangeOverride, frontierOverride);
  const list = getSabqiUnits(stateOrUnits, targetRange, frontier);
  if (!list.length) return [];

  const entries = list.map((item) => {
    const cums = getSabqiUnitCumRanges(item);
    const startCum = cums.length ? cums[0].startCum : 0;
    const endCum = cums.length ? cums[cums.length - 1].endCum : 0;
    const exactCums = getUnitCoveredAyahRanges(item, 0, 6235);
    const exactStartCum = exactCums.length ? exactCums[0][0] : null;
    const exactEndCum = exactCums.length ? exactCums[exactCums.length - 1][1] : null;
    const sp = getSabqiUnitPageSpan(item);
    const isLineItem = item.kind === 'line';
    let startLine = 1;
    let endLine = getPageLineBounds(sp.endPage).totalLines;
    if (isLineItem) {
      const p1L1 = fromGlobalLineIndex(item.startLineIdx);
      const p2L2 = fromGlobalLineIndex(item.endLineIdx);
      startLine = p1L1.line;
      endLine = p2L2.line;
    } else {
      const fRef = getSurahAyahFromCumIndex(item.startCum);
      const lRef = getSurahAyahFromCumIndex(item.endCum);
      startLine = getPartialStartLine({ page: sp.startPage, from: fRef });
      endLine = getPartialEndLine({ page: sp.endPage, to: lRef });
    }
    const rStartBounds = getRealPageAyahLineBounds(sp.startPage);
    const rEndBounds = getRealPageAyahLineBounds(sp.endPage);
    return {
      item,
      isLineItem,
      startPage: sp.startPage,
      endPage: sp.endPage,
      startLine,
      endLine,
      isFullStart: isLineItem ? (startLine <= rStartBounds.firstAyahLine) : (startCum <= MUSHAF_PAGE_START_CUM[sp.startPage]),
      isFullEnd: isLineItem ? (endLine >= rEndBounds.lastAyahLine) : (endCum >= MUSHAF_PAGE_START_CUM[sp.endPage + 1] - 1),
      startCum,
      endCum,
      exactStartCum,
      exactEndCum
    };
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
      if (cur.startPage === prev.endPage) canMerge = areLinesContiguousOnPage(cur.startPage, prev.endLine, cur.startLine);
      else if (cur.startPage === prev.endPage + 1) canMerge = prev.isFullEnd && cur.isFullStart;
    } else if (!prev.isLineItem && !cur.isLineItem) {
      canMerge = cur.startCum <= prev.endCum + 1;
    } else {
      // Pada gabungan line + ayah, wajib periksa kesinambungan ayat utuh sekaligus baris fisik
      // agar celah pada ayat terbelah (mis. L1-L8 + 2:151 tanpa 2:150) tidak tergabung palsu.
      const linesContig = cur.startPage === prev.endPage
        ? areLinesContiguousOnPage(cur.startPage, prev.endLine, cur.startLine)
        : (cur.startPage === prev.endPage + 1 && prev.isFullEnd && cur.isFullStart);
      const ayahsContig = prev.exactEndCum !== null && cur.exactStartCum !== null
        ? cur.exactStartCum <= prev.exactEndCum + 1
        : cur.startCum <= prev.endCum + 1;
      canMerge = linesContig && ayahsContig;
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

  return groups.map((grp) => {
    const bStart = extractSabqiUnitBound(grp.first.item, true, lang);
    const bFinish = extractSabqiUnitBound(grp.last.item, false, lang);
    const sr = extractSabqiStartRef(grp.first.item);
    const hl = getSabqiListHighlight(grp.items, targetRange, frontier);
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
  });
}

export function getSabqiRangeSummary(stateOrUnits, targetRangeOverride = null, frontierOverride = null, langOverride = null) {
  const { targetRange, frontier } = resolveUnitsAndScope(stateOrUnits, targetRangeOverride, frontierOverride);
  const lang = normalizeLang(langOverride || (stateOrUnits && !Array.isArray(stateOrUnits) && stateOrUnits.language) || frontier.language);
  const isEn = lang === 'en';
  const list = getSabqiUnits(stateOrUnits, targetRange, frontier);
  if (!list.length) {
    return {
      summary: frontier.sabaqCompleted
        ? (isEn ? 'All 30 Juz have graduated to Manzil (0 Sabqi)' : 'Seluruh 30 Juz telah lulus ke Manzil (0 Sabqi)')
        : (frontier.targetCompleted
            ? (isEn ? 'Selected target completed · No Sabqi yet' : 'Target pilihan selesai · Belum ada Sabqi')
            : (isEn ? `No Sabqi yet · Starting from Pg. ${frontier.currentPage}` : `Belum ada Sabqi · Mulai dari Hal. ${frontier.currentPage}`)),
      startText: null,
      startSub: null,
      finishText: null,
      finishSub: null,
      spans: []
    };
  }
  const spans = getSabqiSpans(stateOrUnits, targetRange, frontier, lang);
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

export function getSabqiCoveredPageSet(stateOrUnits, targetRangeOverride = null) {
  const { units, targetRange } = resolveUnitsAndScope(stateOrUnits, targetRangeOverride);
  const out = new Set();
  units.forEach((u) => {
    if (!u || u.status !== 'sabqi') return;
    const sp = getSabqiUnitPageSpan(u);
    const s = Math.max(targetRange.startPage, sp.startPage);
    const e = Math.min(targetRange.endPage, sp.endPage);
    for (let p = s; p <= e; p += 1) out.add(p);
  });
  return out;
}

// [PROYEKSI MANZIL KANONIK] Menghasilkan fullPages[] dan partials[] secara murni dari entri status === 'manzil' di memorizedUnits.
export function projectManzilFromMemorizedUnits(stateOrUnits, targetRangeOverride = null, langOverride = null) {
  const lang = normalizeLang(langOverride || (stateOrUnits && !Array.isArray(stateOrUnits) && stateOrUnits.language));
  const { units, targetRange } = resolveUnitsAndScope(stateOrUnits, targetRangeOverride);
  const rStartPg = targetRange.startPage;
  const rEndPg = targetRange.endPage;
  const rStartCum = getCumulativeAyahIndex(targetRange.startSurah, targetRange.startAyah);
  const rEndCum = getCumulativeAyahIndex(targetRange.endSurah, targetRange.endAyah);
  const rStartG = toGlobalLineIndex(rStartPg, getPageLineBounds(rStartPg).firstAyahLine);
  const rEndG = toGlobalLineIndex(rEndPg, getPageLineBounds(rEndPg).totalLines);

  const fullPageSet = new Set();
  const perPagePieces = new Map();
  const getBag = (pg) => {
    if (!perPagePieces.has(pg)) perPagePieces.set(pg, { lineSegs: [], ayahSegs: [] });
    return perPagePieces.get(pg);
  };

  units.forEach((u) => {
    if (!u || u.status !== 'manzil') return;
    if (u.kind === 'line') {
      const sIdx = Math.max(rStartG, u.startLineIdx);
      const eIdx = Math.min(rEndG, u.endLineIdx);
      if (sIdx > eIdx) return;
      const p1L1 = fromGlobalLineIndex(sIdx);
      const p2L2 = fromGlobalLineIndex(eIdx);
      if (p1L1.page === p2L2.page) {
        getBag(p1L1.page).lineSegs.push([p1L1.line, p2L2.line]);
      } else {
        const b1 = getPageLineBounds(p1L1.page);
        if (p1L1.line <= b1.firstAyahLine) fullPageSet.add(p1L1.page);
        else getBag(p1L1.page).lineSegs.push([p1L1.line, b1.totalLines]);

        for (let p = p1L1.page + 1; p < p2L2.page; p += 1) fullPageSet.add(p);

        const b2 = getPageLineBounds(p2L2.page);
        if (p2L2.line >= b2.totalLines) fullPageSet.add(p2L2.page);
        else getBag(p2L2.page).lineSegs.push([b2.firstAyahLine, p2L2.line]);
      }
      return;
    }

    if (u.kind === 'ayah') {
      const sCum = Math.max(rStartCum, u.startCum);
      const eCum = Math.min(rEndCum, u.endCum);
      if (sCum > eCum) return;
      const fRef = getSurahAyahFromCumIndex(sCum);
      const lRef = getSurahAyahFromCumIndex(eCum);
      const p1 = Math.max(rStartPg, estimatePageForSurahAyah(fRef.s, fRef.a));
      const p2 = Math.min(rEndPg, estimatePageForSurahAyah(lRef.s, lRef.a));
      for (let pg = p1; pg <= p2; pg += 1) {
        const pgStartC = MUSHAF_PAGE_START_CUM[pg];
        const pgEndC = MUSHAF_PAGE_START_CUM[pg + 1] - 1;
        const cs = Math.max(sCum, pgStartC);
        const ce = Math.min(eCum, pgEndC);
        if (cs > ce) continue;
        if (cs <= pgStartC && ce >= pgEndC) fullPageSet.add(pg);
        else getBag(pg).ayahSegs.push([cs, ce]);
      }
    }
  });

  const mergePairs = (pairs) => {
    if (!pairs.length) return [];
    const sorted = pairs.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const res = [[sorted[0][0], sorted[0][1]]];
    for (let i = 1; i < sorted.length; i += 1) {
      const last = res[res.length - 1];
      if (sorted[i][0] <= last[1] + 1) last[1] = Math.max(last[1], sorted[i][1]);
      else res.push([sorted[i][0], sorted[i][1]]);
    }
    return res;
  };

  const partials = [];
  Array.from(perPagePieces.keys()).sort((a, b) => a - b).forEach((pg) => {
    if (fullPageSet.has(pg)) return;
    const bag = perPagePieces.get(pg);
    const lineSegs = mergePairs(bag.lineSegs);
    const ayahSegs = mergePairs(bag.ayahSegs);
    const bounds = getPageLineBounds(pg);
    const pgStartC = MUSHAF_PAGE_START_CUM[pg];
    const pgEndC = MUSHAF_PAGE_START_CUM[pg + 1] - 1;

    if (lineSegs.length > 0 && ayahSegs.length === 0) {
      if (lineSegs.length === 1 && lineSegs[0][0] <= bounds.firstAyahLine && lineSegs[0][1] >= bounds.totalLines) {
        fullPageSet.add(pg);
      } else {
        lineSegs.forEach(([s, e]) => partials.push(createLinePartialSpan(pg, s, e, lang)));
      }
      return;
    }

    if (ayahSegs.length > 0 && lineSegs.length === 0) {
      if (ayahSegs.length === 1 && ayahSegs[0][0] <= pgStartC && ayahSegs[0][1] >= pgEndC) {
        fullPageSet.add(pg);
      } else {
        ayahSegs.forEach(([cs, ce]) => partials.push(createAyahPartialSpan(pg, getSurahAyahFromCumIndex(cs), getSurahAyahFromCumIndex(ce))));
      }
      return;
    }

    // Gabungkan potongan line + ayah pada halaman yang sama
    const combined = [];
    lineSegs.forEach(([s, e]) => combined.push({ kind: 'line', sLn: s, eLn: e, cStart: null, cEnd: null }));
    ayahSegs.forEach(([cs, ce]) => {
      const from = getSurahAyahFromCumIndex(cs);
      const to = getSurahAyahFromCumIndex(ce);
      const sLn = getPartialStartLine({ page: pg, from });
      const eLn = Math.max(sLn, getPartialEndLine({ page: pg, to }));
      combined.push({ kind: 'ayah', sLn, eLn, cStart: cs, cEnd: ce, from, to });
    });
    combined.sort((a, b) => a.sLn - b.sLn || a.eLn - b.eLn);

    const realBounds = getRealPageAyahLineBounds(pg);
    const groups = [];
    combined.forEach((seg) => {
      const lastG = groups[groups.length - 1];
      if (!lastG || !areLinesContiguousOnPage(pg, lastG.eLn, seg.sLn)) {
        groups.push({ head: seg, tail: seg, sLn: seg.sLn, eLn: seg.eLn });
      } else {
        if (seg.eLn > lastG.eLn || (seg.eLn === lastG.eLn && seg.kind === 'ayah')) {
          lastG.tail = seg;
        }
        lastG.eLn = Math.max(lastG.eLn, seg.eLn);
      }
    });

    const coversTop = groups.length === 1 && groups[0].sLn <= realBounds.firstAyahLine;
    const coversBot = groups.length === 1 && groups[0].eLn >= realBounds.lastAyahLine
      && (groups[0].tail.kind === 'line' || groups[0].tail.cEnd >= pgEndC);
    if (coversTop && coversBot) {
      fullPageSet.add(pg);
      return;
    }

    groups.forEach((g) => {
      if (g.tail.kind === 'ayah' && g.sLn <= realBounds.firstAyahLine) {
        const fromRef = g.head.kind === 'ayah' ? g.head.from : getSurahAyahFromCumIndex(pgStartC);
        partials.push(createAyahPartialSpan(pg, fromRef, g.tail.to));
      } else {
        partials.push(createLinePartialSpan(pg, g.sLn, g.eLn, lang));
      }
    });
  });

  const fullPages = Array.from(fullPageSet).sort((a, b) => a - b);
  return { fullPages, partials };
}

export function getAllPartialPageSpans(stateOrUnits, targetRangeOverride = null, langOverride = null) {
  return projectManzilFromMemorizedUnits(stateOrUnits, targetRangeOverride, langOverride).partials;
}

export function getPartialPageSpan(stateOrUnits, targetRangeOverride = null, langOverride = null) {
  return getAllPartialPageSpans(stateOrUnits, targetRangeOverride, langOverride)[0] || null;
}

export function getGraduatedFullPages(stateOrUnits, targetRangeOverride = null) {
  return projectManzilFromMemorizedUnits(stateOrUnits, targetRangeOverride).fullPages;
}

export function getUnclampedGraduatedNewPage(stateOrUnits, targetRangeOverride = null) {
  const proj = projectManzilFromMemorizedUnits(stateOrUnits, targetRangeOverride);
  const maxFull = proj.fullPages.length ? proj.fullPages[proj.fullPages.length - 1] : 0;
  const maxPart = proj.partials.length ? proj.partials[proj.partials.length - 1].page : 0;
  return Math.max(maxFull, maxPart);
}

export function getMaxGraduatedNewPage(stateOrUnits, targetRangeOverride = null) {
  const proj = projectManzilFromMemorizedUnits(stateOrUnits, targetRangeOverride);
  if (!proj.fullPages.length) return 0;
  let maxGrad = proj.fullPages[proj.fullPages.length - 1];
  proj.partials.forEach((ps) => {
    if (ps.page <= maxGrad) maxGrad = Math.min(maxGrad, ps.page - 1);
  });
  return Math.max(0, maxGrad);
}

export function graduateAgedSabqiUnits(stateOrUnits) {
  const rawUnits = Array.isArray(stateOrUnits)
    ? stateOrUnits
    : (stateOrUnits && Array.isArray(stateOrUnits.memorizedUnits) ? stateOrUnits.memorizedUnits : []);
  if (!rawUnits.length) return [];
  const next = rawUnits.map((u) => {
    if (!u || u.status !== 'sabqi') return u;
    const nextPasses = (Number(u.sabqiPasses) || 0) + 1;
    if (nextPasses >= 7) {
      return { ...u, status: 'manzil', sabqiPasses: 7 };
    }
    return { ...u, status: 'sabqi', sabqiPasses: nextPasses };
  });
  return normalizeMemorizedUnits(next);
}

export function finalizeTargetJuzGraduationIfDrained(prevSabqiCount, state) {
  if (!state) return { priorJuzList: [], graduatedJuz: null };
  const frontier = deriveActiveFrontier(state);
  const curSabqiCount = getSabqiUnits(state, state.targetRange, frontier).length;
  const tr = frontier.targetRange;
  const basePrior = parsePriorJuzList(state.priorJuzList);
  if (frontier.targetCompleted && !frontier.sabaqCompleted && tr.targetJuz > 0
      && prevSabqiCount > 0 && curSabqiCount === 0) {
    const nextPrior = new Set(basePrior);
    nextPrior.add(tr.targetJuz);
    return { priorJuzList: Array.from(nextPrior).sort((a, b) => a - b), graduatedJuz: tr.targetJuz };
  }
  return { priorJuzList: basePrior, graduatedJuz: null };
}