import {
  getCumulativeAyahIndex,
  MUSHAF_PAGE_START_CUM,
  getSurahAyahFromCumIndex,
  estimatePageForSurahAyah
} from '../data/mushaf.js';
import {
  getStaticPageLineBounds,
  getRealPageAyahLineBounds,
  areLinesContiguousOnPage,
  getStaticLineBoundaryAyah,
  findStaticAyahLine,
  toGlobalLineIndex,
  fromGlobalLineIndex
} from '../data/mushaf-line-map.js';

/**
 * ============================================================================
 * CANONICAL INTERVAL MATH (SINGLE SOURCE OF TRUTH FOR SCHEMA & HIFZ ENGINES)
 * Pure line/ayah unit normalization, overlap subtraction, and canonicalization.
 * ============================================================================
 */
export const LINE_UNIT_MODES = ['quarter_page', 'half_page', 'one_page', 'multi_page'];

export function hasFiniteNumber(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return false;
  if (typeof v === 'string' && !v.trim()) return false;
  return Number.isFinite(Number(v));
}

export function isPlainObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

export function getMaxGlobalLine() {
  return toGlobalLineIndex(604, getStaticPageLineBounds(604).totalLines);
}

export function parsePriorJuzList(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30))).sort((a, b) => a - b);
  }
  if (typeof raw !== 'string') return [];
  const out = new Set();
  raw.split(/[,\s;]+/).forEach((tok) => {
    const t = tok.trim();
    if (!t) return;
    const rangeMatch = t.match(/^(\d{1,2})[–-](\d{1,2})$/);
    if (rangeMatch) {
      const a = Math.max(1, Math.min(30, Number(rangeMatch[1])));
      const b = Math.max(1, Math.min(30, Number(rangeMatch[2])));
      for (let j = Math.min(a, b); j <= Math.max(a, b); j += 1) out.add(j);
    } else {
      const n = Number(t);
      if (Number.isInteger(n) && n >= 1 && n <= 30) out.add(n);
    }
  });
  return Array.from(out).sort((a, b) => a - b);
}

export function mergeCumRanges(ranges) {
  if (!Array.isArray(ranges) || !ranges.length) return [];
  const sorted = ranges
    .filter((r) => r && Number.isFinite(r.startCum) && Number.isFinite(r.endCum) && r.startCum <= r.endCum)
    .map((r) => ({ startCum: Math.max(0, Math.floor(r.startCum)), endCum: Math.min(6235, Math.floor(r.endCum)) }))
    .sort((a, b) => a.startCum - b.startCum || a.endCum - b.endCum);
  if (!sorted.length) return [];
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const last = merged[merged.length - 1];
    if (sorted[i].startCum <= last.endCum + 1) {
      last.endCum = Math.max(last.endCum, sorted[i].endCum);
    } else {
      merged.push(sorted[i]);
    }
  }
  return merged;
}

export function areGlobalLinesContiguous(endIdxA, startIdxB) {
  if (startIdxB <= endIdxA + 1) return true;
  const pEnd = fromGlobalLineIndex(endIdxA);
  const pStart = fromGlobalLineIndex(startIdxB);
  // Pada halaman sama, izinkan lompatan melintasi judul surah / basmalah;
  // antar halaman, gunakan batas baris ayat aktual agar halaman pembuka surah (mis. Hal. 582 Baris 3) bersambung.
  if (pEnd.page === pStart.page) {
    return areLinesContiguousOnPage(pEnd.page, pEnd.line, pStart.line);
  }
  if (pStart.page !== pEnd.page + 1) return false;
  const bEnd = getRealPageAyahLineBounds(pEnd.page);
  const bStart = getRealPageAyahLineBounds(pStart.page);
  return pEnd.line >= bEnd.lastAyahLine && pStart.line <= bStart.firstAyahLine;
}

// Menentukan unitMode aktual berdasarkan rentang baris fisik agar potongan satu halaman
// tidak pernah keliru dilabeli 'one_page' saat digabung atau dipotong sebagian.
export function inferLineUnitMode(startLineIdx, endLineIdx) {
  const sP = fromGlobalLineIndex(startLineIdx);
  const eP = fromGlobalLineIndex(endLineIdx);
  if (eP.page > sP.page) return 'multi_page';
  const sb = getStaticPageLineBounds(sP.page);
  if (sP.line <= sb.firstAyahLine && eP.line >= sb.totalLines) return 'one_page';
  const ayahLineCount = Math.max(1, sb.totalLines - sb.firstAyahLine + 1);
  const coveredLineCount = Math.max(1, eP.line - sP.line + 1);
  if (coveredLineCount >= Math.floor(ayahLineCount / 2)) return 'half_page';
  return 'quarter_page';
}

export function mergeLineRanges(ranges) {
  if (!Array.isArray(ranges) || !ranges.length) return [];
  const sorted = ranges
    .filter((r) => Array.isArray(r) && Number.isFinite(r[0]) && Number.isFinite(r[1]) && r[0] <= r[1])
    .map((r) => [Math.floor(r[0]), Math.floor(r[1])])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (!sorted.length) return [];
  const out = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const last = out[out.length - 1];
    if (areGlobalLinesContiguous(last[1], sorted[i][0])) {
      last[1] = Math.max(last[1], sorted[i][1]);
    } else {
      out.push(sorted[i]);
    }
  }
  return out;
}

export function getUnitCoveredLineRanges(unit, minPage = 1, maxPage = 604) {
  if (!unit || typeof unit !== 'object') return [];
  const pMin = Math.max(1, Math.min(604, Math.round(Number(minPage) || 1)));
  const pMax = Math.max(pMin, Math.min(604, Math.round(Number(maxPage) || 604)));
  const minG = toGlobalLineIndex(pMin, getStaticPageLineBounds(pMin).firstAyahLine);
  const maxG = toGlobalLineIndex(pMax, getStaticPageLineBounds(pMax).totalLines);
  if (unit.kind === 'line') {
    const s = Math.max(minG, unit.startLineIdx);
    const e = Math.min(maxG, unit.endLineIdx);
    return s <= e ? [[s, e]] : [];
  }
  if (unit.kind === 'ayah') {
    const fRef = getSurahAyahFromCumIndex(unit.startCum);
    const lRef = getSurahAyahFromCumIndex(unit.endCum);
    const pFirst = Math.max(pMin, estimatePageForSurahAyah(fRef.s, fRef.a));
    const pLast = Math.min(pMax, estimatePageForSurahAyah(lRef.s, lRef.a));
    if (pFirst > pLast) return [];
    const out = [];
    for (let pg = pFirst; pg <= pLast; pg += 1) {
      const bounds = getStaticPageLineBounds(pg);
      const pgStartCum = MUSHAF_PAGE_START_CUM[pg];
      const pgEndCum = MUSHAF_PAGE_START_CUM[pg + 1] - 1;
      const cStart = Math.max(unit.startCum, pgStartCum);
      const cEnd = Math.min(unit.endCum, pgEndCum);
      if (cStart > cEnd) continue;
      let sLn;
      if (cStart <= pgStartCum) {
        sLn = bounds.firstAyahLine;
      } else {
        const prevRef = getSurahAyahFromCumIndex(cStart - 1);
        const startRef = getSurahAyahFromCumIndex(cStart);
        const prevEndLn = findStaticAyahLine(pg, prevRef.s, prevRef.a, false);
        const curStartLn = findStaticAyahLine(pg, startRef.s, startRef.a, true);
        sLn = (prevEndLn !== null && curStartLn !== null && prevEndLn === curStartLn)
          ? curStartLn + 1
          : (curStartLn !== null ? curStartLn : bounds.firstAyahLine);
      }
      let eLn;
      if (cEnd >= pgEndCum) {
        eLn = bounds.totalLines;
      } else {
        const endRef = getSurahAyahFromCumIndex(cEnd);
        const nextRef = getSurahAyahFromCumIndex(cEnd + 1);
        const curEndLn = findStaticAyahLine(pg, endRef.s, endRef.a, false);
        const nextStartLn = findStaticAyahLine(pg, nextRef.s, nextRef.a, true);
        eLn = (curEndLn !== null && nextStartLn !== null && curEndLn === nextStartLn)
          ? curEndLn - 1
          : (curEndLn !== null ? curEndLn : bounds.totalLines);
      }
      if (sLn <= eLn) {
        const gS = toGlobalLineIndex(pg, sLn);
        const gE = toGlobalLineIndex(pg, eLn);
        if (out.length && areGlobalLinesContiguous(out[out.length - 1][1], gS)) {
          out[out.length - 1][1] = Math.max(out[out.length - 1][1], gE);
        } else {
          out.push([gS, gE]);
        }
      }
    }
    return out;
  }
  return [];
}

export function getUnitCoveredAyahRanges(unit, minCum = 0, maxCum = 6235) {
  if (!unit || typeof unit !== 'object') return [];
  const lo = Math.max(0, Math.min(6235, Math.floor(Number(minCum) || 0)));
  const hi = Math.max(lo, Math.min(6235, Math.floor(Number(maxCum) || 6235)));
  if (unit.kind === 'ayah') {
    const s = Math.max(lo, unit.startCum);
    const e = Math.min(hi, unit.endCum);
    return s <= e ? [[s, e]] : [];
  }
  if (unit.kind === 'line') {
    const p1L1 = fromGlobalLineIndex(unit.startLineIdx);
    const p2L2 = fromGlobalLineIndex(unit.endLineIdx);
    const b1 = getStaticLineBoundaryAyah(p1L1.page, p1L1.line, true);
    const b2 = getStaticLineBoundaryAyah(p2L2.page, p2L2.line, false);
    if (!b1 || !b2) return [];
    let c1 = getCumulativeAyahIndex(b1.s, b1.a);
    const b1Start = findStaticAyahLine(p1L1.page, b1.s, b1.a, true);
    if (p1L1.line > getStaticPageLineBounds(p1L1.page).firstAyahLine && b1Start !== null && b1Start < p1L1.line) {
      c1 += 1;
    }
    let c2 = getCumulativeAyahIndex(b2.s, b2.a);
    const b2End = findStaticAyahLine(p2L2.page, b2.s, b2.a, false);
    if (b2End !== null && b2End > p2L2.line) {
      c2 -= 1;
    }
    const s = Math.max(lo, c1);
    const e = Math.min(hi, c2);
    return s <= e ? [[s, e]] : [];
  }
  return [];
}

export function getUnitSortKey(unit) {
  if (!unit) return { lineIdx: 0, kindRank: 0, cum: 0 };
  if (unit.kind === 'line') return { lineIdx: unit.startLineIdx, kindRank: 0, cum: 0 };
  const fRef = getSurahAyahFromCumIndex(unit.startCum);
  const pg = estimatePageForSurahAyah(fRef.s, fRef.a);
  const ln = findStaticAyahLine(pg, fRef.s, fRef.a, true) || getStaticPageLineBounds(pg).firstAyahLine;
  return { lineIdx: toGlobalLineIndex(pg, ln), kindRank: 1, cum: unit.startCum };
}

export function normalizeMemorizedUnit(raw) {
  if (!isPlainObject(raw)) return null;
  const maxGlobalLine = getMaxGlobalLine();
  const isManzil = raw.status === 'manzil' || (hasFiniteNumber(raw.sabqiPasses) && Number(raw.sabqiPasses) >= 7);
  const status = isManzil ? 'manzil' : 'sabqi';
  const sabqiPasses = isManzil
    ? 7
    : (hasFiniteNumber(raw.sabqiPasses) ? Math.max(0, Math.min(6, Math.round(Number(raw.sabqiPasses)))) : 0);

  if (raw.kind === 'line') {
    if (!hasFiniteNumber(raw.startLineIdx) || !hasFiniteNumber(raw.endLineIdx)) return null;
    let sIdx = Math.max(0, Math.min(maxGlobalLine, Math.round(Number(raw.startLineIdx))));
    let eIdx = Math.max(0, Math.min(maxGlobalLine, Math.round(Number(raw.endLineIdx))));
    if (sIdx > eIdx) return null;

    const p1L1 = fromGlobalLineIndex(sIdx);
    const b1 = getStaticPageLineBounds(p1L1.page);
    if (p1L1.line < b1.firstAyahLine) {
      sIdx = toGlobalLineIndex(p1L1.page, b1.firstAyahLine);
    }
    const p2L2 = fromGlobalLineIndex(eIdx);
    const b2 = getStaticPageLineBounds(p2L2.page);
    if (p2L2.line < b2.firstAyahLine) {
      if (p2L2.page <= 1) return null;
      const prevB = getStaticPageLineBounds(p2L2.page - 1);
      eIdx = toGlobalLineIndex(p2L2.page - 1, prevB.totalLines);
    }
    if (sIdx > eIdx) return null;

    const normStart = fromGlobalLineIndex(sIdx);
    const normEnd = fromGlobalLineIndex(eIdx);
    let unitMode = LINE_UNIT_MODES.includes(raw.unitMode) ? raw.unitMode : null;
    // Jangan biarkan metadata 'one_page'/'multi_page' bertahan pada potongan parsial satu halaman.
    if (unitMode === 'one_page' && normEnd.page === normStart.page) {
      const sb = getStaticPageLineBounds(normStart.page);
      if (!(normStart.line <= sb.firstAyahLine && normEnd.line >= sb.totalLines)) unitMode = null;
    } else if (unitMode === 'multi_page' && normEnd.page === normStart.page) {
      unitMode = null;
    }
    if (!unitMode) {
      unitMode = inferLineUnitMode(sIdx, eIdx);
    }
    return { kind: 'line', startLineIdx: sIdx, endLineIdx: eIdx, status, sabqiPasses, unitMode };
  }

  if (raw.kind === 'ayah') {
    if (!hasFiniteNumber(raw.startCum) || !hasFiniteNumber(raw.endCum)) return null;
    const sCum = Math.max(0, Math.min(6235, Math.round(Number(raw.startCum))));
    const eCum = Math.max(0, Math.min(6235, Math.round(Number(raw.endCum))));
    if (sCum > eCum) return null;
    return { kind: 'ayah', startCum: sCum, endCum: eCum, status, sabqiPasses };
  }

  return null;
}

export function getMergedCoveredLineRangesForUnits(units, minPage = 1, maxPage = 604) {
  const list = Array.isArray(units) ? units : [];
  const rawLines = [];
  const rawAyahs = [];
  list.forEach((u) => {
    if (!u || typeof u !== 'object') return;
    if (u.kind === 'line') {
      getUnitCoveredLineRanges(u, minPage, maxPage).forEach((r) => rawLines.push(r));
    } else if (u.kind === 'ayah') {
      rawAyahs.push({ startCum: u.startCum, endCum: u.endCum });
    }
  });
  // Gabungkan unit ayah yang bersambung terlebih dahulu agar baris yang dibagi antar-ayat
  // tetap terproyeksi saat dipisah lintas status Manzil/Sabqi.
  mergeCumRanges(rawAyahs).forEach((r) => {
    getUnitCoveredLineRanges({ kind: 'ayah', startCum: r.startCum, endCum: r.endCum }, minPage, maxPage)
      .forEach((lr) => rawLines.push(lr));
  });
  return mergeLineRanges(rawLines);
}

export function getMergedCoveredAyahRangesForUnits(units, minCum = 0, maxCum = 6235) {
  const lo = Math.max(0, Math.min(6235, Math.floor(Number(minCum) || 0)));
  const hi = Math.max(lo, Math.min(6235, Math.floor(Number(maxCum) || 6235)));
  const list = Array.isArray(units) ? units : [];
  const cumObjs = [];
  const rawLines = [];
  list.forEach((u) => {
    if (!u || typeof u !== 'object') return;
    if (u.kind === 'ayah') {
      const s = Math.max(lo, u.startCum);
      const e = Math.min(hi, u.endCum);
      if (s <= e) cumObjs.push({ startCum: s, endCum: e });
    } else if (u.kind === 'line') {
      rawLines.push([u.startLineIdx, u.endLineIdx]);
    }
  });
  // Gabungkan unit baris yang bersambung terlebih dahulu agar ayat yang terbelah di garis batas
  // tetap terhitung utuh lintas unit Manzil/Sabqi.
  mergeLineRanges(rawLines).forEach(([s, e]) => {
    getUnitCoveredAyahRanges({ kind: 'line', startLineIdx: s, endLineIdx: e }, lo, hi)
      .forEach(([cs, ce]) => cumObjs.push({ startCum: cs, endCum: ce }));
  });
  return mergeCumRanges(cumObjs).map((r) => [r.startCum, r.endCum]);
}

export function subtractIntervalPairs(basePairs, cutPairs) {
  let rem = basePairs.map((p) => [p[0], p[1]]);
  cutPairs.forEach(([s, e]) => {
    rem = rem.flatMap((pair) => {
      if (e < pair[0] || s > pair[1]) return [pair];
      const parts = [];
      if (pair[0] < s) parts.push([pair[0], s - 1]);
      if (e < pair[1]) parts.push([e + 1, pair[1]]);
      return parts;
    });
  });
  return rem;
}

export function subtractUnitCoverage(existingUnits, candidate) {
  if (!candidate) return [];
  if (candidate.kind === 'line') {
    const lineRangesClaimed = getMergedCoveredLineRangesForUnits(existingUnits, 1, 604);
    const rem = subtractIntervalPairs([[candidate.startLineIdx, candidate.endLineIdx]], lineRangesClaimed);
    const existingAyahPairs = getMergedCoveredAyahRangesForUnits(existingUnits, 0, 6235);
    const out = [];

    rem.forEach(([s, e]) => {
      const candAyahPairs = getUnitCoveredAyahRanges({ kind: 'line', startLineIdx: s, endLineIdx: e }, 0, 6235);
      const uncoveredAyahPairs = subtractIntervalPairs(candAyahPairs, existingAyahPairs);
      const hasAyahOverlap = candAyahPairs.length !== uncoveredAyahPairs.length
        || candAyahPairs.some((p, i) => p[0] !== uncoveredAyahPairs[i][0] || p[1] !== uncoveredAyahPairs[i][1]);

      if (!hasAyahOverlap) {
        const normLine = normalizeMemorizedUnit({
          kind: 'line',
          startLineIdx: s,
          endLineIdx: e,
          status: candidate.status,
          sabqiPasses: candidate.sabqiPasses,
          unitMode: (s !== candidate.startLineIdx || e !== candidate.endLineIdx)
            ? inferLineUnitMode(s, e)
            : candidate.unitMode
        });
        if (normLine) out.push(normLine);
        return;
      }

      // Bila unit 'ayah' yang sudah ada berbagi baris batas dengan ayat yang belum dihafal
      // (mis. 78:1 + 78:2 di Baris 3 Hal. 582), konversi awalan bersama menjadi unit 'ayah'
      // agar tidak tumpang tindih atau menghilangkan ayat yang belum dihafal.
      const eP = fromGlobalLineIndex(e);
      const b2 = getStaticLineBoundaryAyah(eP.page, eP.line, false);
      const b2EndLn = b2 ? findStaticAyahLine(eP.page, b2.s, b2.a, false) : null;
      const endsMidAyah = b2EndLn !== null && b2EndLn > eP.line;

      if (!endsMidAyah) {
        uncoveredAyahPairs.forEach(([aS, aE]) => {
          const normAy = normalizeMemorizedUnit({
            kind: 'ayah',
            startCum: aS,
            endCum: aE,
            status: candidate.status,
            sabqiPasses: candidate.sabqiPasses
          });
          if (normAy) out.push(normAy);
        });
        return;
      }

      let tailStart = e + 1;
      for (let g = e; g >= s; g -= 1) {
        const testPairs = getUnitCoveredAyahRanges({ kind: 'line', startLineIdx: g, endLineIdx: e }, 0, 6235);
        const cutPairs = subtractIntervalPairs(testPairs, existingAyahPairs);
        const testOverlaps = testPairs.length !== cutPairs.length
          || testPairs.some((p, i) => p[0] !== cutPairs[i][0] || p[1] !== cutPairs[i][1]);
        if (testOverlaps) break;
        tailStart = g;
      }

      if (tailStart <= e) {
        const tailAyahPairs = getUnitCoveredAyahRanges({ kind: 'line', startLineIdx: tailStart, endLineIdx: e }, 0, 6235);
        const prefixAyahPairs = subtractIntervalPairs(uncoveredAyahPairs, tailAyahPairs);
        prefixAyahPairs.forEach(([aS, aE]) => {
          const normAy = normalizeMemorizedUnit({
            kind: 'ayah',
            startCum: aS,
            endCum: aE,
            status: candidate.status,
            sabqiPasses: candidate.sabqiPasses
          });
          if (normAy) out.push(normAy);
        });
        const normTail = normalizeMemorizedUnit({
          kind: 'line',
          startLineIdx: tailStart,
          endLineIdx: e,
          status: candidate.status,
          sabqiPasses: candidate.sabqiPasses,
          unitMode: inferLineUnitMode(tailStart, e)
        });
        if (normTail) out.push(normTail);
      } else {
        uncoveredAyahPairs.forEach(([aS, aE]) => {
          const normAy = normalizeMemorizedUnit({
            kind: 'ayah',
            startCum: aS,
            endCum: aE,
            status: candidate.status,
            sabqiPasses: candidate.sabqiPasses
          });
          if (normAy) out.push(normAy);
        });
      }
    });
    return out;
  }

  if (candidate.kind === 'ayah') {
    const ayahRangesClaimed = getMergedCoveredAyahRangesForUnits(existingUnits, 0, 6235);
    const rem = subtractIntervalPairs([[candidate.startCum, candidate.endCum]], ayahRangesClaimed);
    return rem
      .map(([s, e]) => normalizeMemorizedUnit({
        kind: 'ayah',
        startCum: s,
        endCum: e,
        status: candidate.status,
        sabqiPasses: candidate.sabqiPasses
      }))
      .filter(Boolean);
  }
  return [];
}

export function normalizeMemorizedUnits(list) {
  const rawList = Array.isArray(list) ? list : [];
  const parsed = rawList.map((item) => normalizeMemorizedUnit(item)).filter(Boolean);
  if (!parsed.length) return [];

  const indexed = parsed.map((u, idx) => ({ u, idx }));
  indexed.sort((a, b) => (b.u.sabqiPasses - a.u.sabqiPasses) || (a.idx - b.idx));

  const nonOverlapping = [];
  indexed.forEach(({ u }) => {
    const pieces = subtractUnitCoverage(nonOverlapping, u);
    pieces.forEach((pc) => nonOverlapping.push(pc));
  });

  const mergeManzilList = (arr) => {
    const manzilLines = arr.filter((u) => u.status === 'manzil' && u.kind === 'line').sort((a, b) => a.startLineIdx - b.startLineIdx);
    const mergedLines = [];
    manzilLines.forEach((cur) => {
      const prev = mergedLines[mergedLines.length - 1];
      if (prev && areGlobalLinesContiguous(prev.endLineIdx, cur.startLineIdx)) {
        prev.endLineIdx = Math.max(prev.endLineIdx, cur.endLineIdx);
        // Hitung ulang unitMode berdasarkan rentang hasil penggabungan agar potongan parsial satu halaman
        // (mis. Baris 1-4 + Baris 5-8 atau Baris 1-12) tidak keliru dilabeli 'one_page'.
        prev.unitMode = inferLineUnitMode(prev.startLineIdx, prev.endLineIdx);
      } else {
        mergedLines.push({ ...cur });
      }
    });

    const manzilAyahs = arr.filter((u) => u.status === 'manzil' && u.kind === 'ayah').sort((a, b) => a.startCum - b.startCum);
    const mergedAyahs = [];
    manzilAyahs.forEach((cur) => {
      const prev = mergedAyahs[mergedAyahs.length - 1];
      if (prev && cur.startCum <= prev.endCum + 1) {
        prev.endCum = Math.max(prev.endCum, cur.endCum);
      } else {
        mergedAyahs.push({ ...cur });
      }
    });

    const sabqis = arr.filter((u) => u.status === 'sabqi').map((u) => ({ ...u }));
    return [...mergedLines, ...mergedAyahs, ...sabqis];
  };

  let combined = mergeManzilList(nonOverlapping);
  const sabqis = combined.filter((u) => u.status === 'sabqi');
  if (sabqis.length > 7) {
    sabqis.sort((a, b) => {
      if (b.sabqiPasses !== a.sabqiPasses) return b.sabqiPasses - a.sabqiPasses;
      const ka = getUnitSortKey(a);
      const kb = getUnitSortKey(b);
      return ka.lineIdx - kb.lineIdx || ka.cum - kb.cum;
    });
    const excessCount = sabqis.length - 7;
    const promoteSet = new Set(sabqis.slice(0, excessCount));
    combined = mergeManzilList(combined.map((u) => (promoteSet.has(u) ? { ...u, status: 'manzil', sabqiPasses: 7 } : u)));
  }

  combined.sort((a, b) => {
    const ka = getUnitSortKey(a);
    const kb = getUnitSortKey(b);
    return ka.lineIdx - kb.lineIdx || ka.kindRank - kb.kindRank || ka.cum - kb.cum;
  });
  return combined;
}

export function insertMemorizedUnit(existingUnits, newUnit) {
  const normNew = normalizeMemorizedUnit(newUnit);
  if (!normNew) return normalizeMemorizedUnits(existingUnits);
  const base = normalizeMemorizedUnits(existingUnits);
  const remainders = subtractUnitCoverage(base, normNew);
  if (!remainders.length) return base;
  return normalizeMemorizedUnits([...base, ...remainders]);
}
