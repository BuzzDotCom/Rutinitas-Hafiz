// src/data/mushaf-line-map.js
import { MUSHAF_LINE_DATA } from './mushaf-line-data.js';
import {
  getCumulativeAyahIndex,
  getSurahAyahFromCumIndex,
  MUSHAF_PAGE_START_CUM
} from './mushaf.js';

function decodePackedMap(packed) {
  const pages = [null];
  const pageGlobalStart = [0];
  let globalCursor = 0;

  const chunks = String(packed || '').split('|');
  for (let pg = 1; pg <= 604; pg += 1) {
    const baseCum = MUSHAF_PAGE_START_CUM[pg];
    const [totalStr, linesStr = ''] = (chunks[pg - 1] || '15;').split(';');
    const totalLines = Math.max(1, Number(totalStr) || 15);
    const ayahLines = new Map();
    const ayahNums = [];
    if (linesStr) {
      for (const tok of linesStr.split(',')) {
        const [nStr, sStr, eStr] = tok.split(':');
        const n = Number(nStr);
        const startCum = baseCum + Number(sStr);
        const endCum = baseCum + Number(eStr);
        ayahLines.set(n, { startCum, endCum });
        ayahNums.push(n);
      }
    }
    pages.push({
      totalLines,
      firstAyahLine: ayahNums.length ? ayahNums[0] : 1,
      lastAyahLine: ayahNums.length ? ayahNums[ayahNums.length - 1] : totalLines,
      ayahNums,
      ayahLines
    });
    pageGlobalStart.push(globalCursor);
    globalCursor += totalLines;
  }
  return { pages, pageGlobalStart, totalGlobalLines: globalCursor };
}

let activeMap = decodePackedMap(MUSHAF_LINE_DATA);

export function setMushafLineMapFromPagesForTest(pagesArray) {
  if (!pagesArray) { activeMap = decodePackedMap(MUSHAF_LINE_DATA); return; }
  const tokens = pagesArray.map((lines, idx) => {
    const pg = idx + 1;
    const baseCum = MUSHAF_PAGE_START_CUM[pg];
    const totalLines = Math.max(...lines.map((l) => Number(l.n) || 0), lines.length);
    const ayahPairs = lines
      .filter((l) => l && l.t === 'ayah' && Array.isArray(l.w) && l.w.length > 0)
      .sort((a, b) => Number(a.n) - Number(b.n))
      .map((l) => {
        const first = l.w[0];
        const last = l.w[l.w.length - 1];
        return `${Number(l.n)}:${getCumulativeAyahIndex(first[0], first[1]) - baseCum}:${getCumulativeAyahIndex(last[0], last[1]) - baseCum}`;
      });
    return `${totalLines};${ayahPairs.join(',')}`;
  });
  activeMap = decodePackedMap(tokens.join('|'));
}

export function getStaticPageLineBounds(page) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const info = activeMap.pages[pg];
  if (info.totalLines < 15) {
    return {
      totalLines: info.totalLines,
      firstAyahLine: info.firstAyahLine,
      lastAyahLine: info.lastAyahLine,
      ayahNums: [...info.ayahNums]
    };
  }
  return {
    totalLines: info.totalLines,
    firstAyahLine: 1,
    lastAyahLine: info.totalLines,
    ayahNums: null
  };
}

export function getStaticLineBoundaryAyah(page, line, isStart = true) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const info = activeMap.pages[pg];
  const targetN = Math.max(1, Math.min(info.totalLines, Math.round(Number(line) || (isStart ? 1 : info.totalLines))));
  const exact = info.ayahLines.get(targetN);
  if (exact) return getSurahAyahFromCumIndex(isStart ? exact.startCum : exact.endCum);
  const fallbackN = isStart
    ? (info.ayahNums.find((n) => n >= targetN) ?? info.ayahNums[info.ayahNums.length - 1])
    : ([...info.ayahNums].reverse().find((n) => n <= targetN) ?? info.ayahNums[0]);
  const span = fallbackN ? info.ayahLines.get(fallbackN) : null;
  return span ? getSurahAyahFromCumIndex(isStart ? span.startCum : span.endCum) : null;
}

export function findStaticAyahLine(page, surahNum, ayahNum, isStart = true) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const info = activeMap.pages[pg];
  const targetCum = getCumulativeAyahIndex(surahNum, ayahNum);
  const ordered = isStart ? info.ayahNums : [...info.ayahNums].reverse();
  for (const n of ordered) {
    const span = info.ayahLines.get(n);
    if (span && targetCum >= span.startCum && targetCum <= span.endCum) return n;
  }
  return null;
}

export function toGlobalLineIndex(page, line) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const info = activeMap.pages[pg];
  const ln = Math.max(1, Math.min(info.totalLines, Math.round(Number(line) || 1)));
  return activeMap.pageGlobalStart[pg] + (ln - 1);
}

export function fromGlobalLineIndex(globalIdx) {
  const g = Math.max(0, Math.min(activeMap.totalGlobalLines - 1, Math.floor(Number(globalIdx) || 0)));
  let lo = 1;
  let hi = 604;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const start = activeMap.pageGlobalStart[mid];
    const end = start + activeMap.pages[mid].totalLines;
    if (g >= start && g < end) return { page: mid, line: (g - start) + 1 };
    if (g < start) hi = mid - 1;
    else lo = mid + 1;
  }
  return { page: 604, line: activeMap.pages[604].totalLines };
}

// Mengembalikan batas baris ayat aktual pada halaman (termasuk halaman 15 baris yang diawali judul surah / basmalah),
// tanpa mengubah perilaku tampilan 'Baris 1' milik getStaticPageLineBounds.
export function getRealPageAyahLineBounds(page) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const info = activeMap.pages[pg];
  return {
    totalLines: info.totalLines,
    firstAyahLine: info.firstAyahLine,
    lastAyahLine: info.lastAyahLine
  };
}

// Memastikan dua baris ayat pada halaman yang sama dianggap bersambung jika celah di antaranya
// hanya berisi baris non-ayat (judul surah / basmalah).
export function areLinesContiguousOnPage(page, endLineA, startLineB) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const info = activeMap.pages[pg];
  const a = Math.round(Number(endLineA) || 0);
  const b = Math.round(Number(startLineB) || 0);
  if (b <= a + 1) return true;
  return !info.ayahNums.some((n) => n > a && n < b);
}
