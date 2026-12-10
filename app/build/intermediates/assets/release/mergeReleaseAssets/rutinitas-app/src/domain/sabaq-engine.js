import { _alignProtos } from '../lib/vm-compat.js';
import { SURAHS_114, QURAN_30_JUZ, getSurahByNumber, getCumulativeAyahIndex, MUSHAF_PAGE_AYAH_COUNTS, MUSHAF_PAGE_START_CUM, getJuzNumberForSurahAyah, estimatePageForSurahAyah, getAyahsOnPage, getPageEdgeAyah } from '../data/mushaf.js';
import { getMushafPageLines, getMushafAyahLineNums } from '../data/mushaf-loader.js';

export function getSabaqTargetSummary(sabaqInput) {
  const s = normalizeSabaqState(sabaqInput);
  if (s.targetJuz > 0) {
    const juz = QURAN_30_JUZ.find((entry) => entry.juz === s.targetJuz);
    if (juz) return `Juz ${juz.juz} · Mulai ${juz.start} · Halaman ${s.rangeStartPage} → Selesai ${juz.end} · Halaman ${s.rangeEndPage}`;
  }
  if (s.mode === 'ayah') {
    const startName = getSurahByNumber(s.targetStartSurahNum).name;
    const endName = getSurahByNumber(s.targetEndSurahNum).name;
    return `Target ayat · Mulai ${startName} ${s.targetStartSurahNum}:${s.targetStartAyah} → Selesai ${endName} ${s.targetEndSurahNum}:${s.targetEndAyah}`;
  }
  if (s.rangeStartPage === 1 && s.rangeEndPage === 604) return 'Seluruh mushaf · Al-Fatihah 1:1 sampai An-Nas 114:6 · Halaman 1–604';
  return `Rentang pilihan · Halaman ${s.rangeStartPage}–${s.rangeEndPage}`;
}

/**
 * ============================================================================
 * 3. MESIN SABAQ UMUM (HAL. 1-604), KONSERVASI PARSIAL & SABQI 7 HARI
 * ============================================================================
 */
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

export function getDefaultSabaqState() {
  return {
    mode: 'half_page',
    currentPage: 1,
    subSlot: 0,
    pagesPerDay: 2,
    surahNum: 1,
    startAyah: 1,
    targetStartSurahNum: 1,
    targetStartAyah: 1,
    targetEndSurahNum: 114,
    targetEndAyah: 6,
    targetJuz: 0,
    rangeStartPage: 1,
    rangeEndPage: 604,
    ayahsPerDay: 10,
    sundayNewSabaq: false,
    sabaqCompleted: false,
    targetCompleted: false
  };
}

export function normalizeSabaqState(raw) {
  const base = { ...getDefaultSabaqState(), ...(raw || {}) };
  const validModes = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
  if (!validModes.includes(base.mode)) base.mode = 'half_page';
const toFiniteNum = (v) => {
    if (v === undefined || v === null || typeof v === 'boolean' || (typeof v === 'string' && !v.trim())) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const isPosNum = (v) => {
    const n = toFiniteNum(v);
    return n !== null && n >= 1;
  };
  const cmpAyah = (s1, a1, s2, a2) => (s1 < s2 || (s1 === s2 && a1 < a2) ? -1 : (s1 > s2 || (s1 === s2 && a1 > a2) ? 1 : 0));

  const rawRS = raw ? raw.rangeStartPage : null;
  const rawRE = raw ? raw.rangeEndPage : null;
  const hasExplicitRS = isPosNum(rawRS);
  const hasExplicitRE = isPosNum(rawRE);
  const hasExplicitTS = Boolean(raw && isPosNum(raw.targetStartSurahNum));
  const hasExplicitTE = Boolean(raw && isPosNum(raw.targetEndSurahNum));

  base.pagesPerDay = Math.max(1, Math.min(20, Math.round(toFiniteNum(base.pagesPerDay) || 2)));
  base.surahNum = Math.max(1, Math.min(114, Math.round(toFiniteNum(base.surahNum) || 1)));
  const surahObj = getSurahByNumber(base.surahNum);
  base.startAyah = Math.max(1, Math.min(surahObj.ayahs, Math.round(toFiniteNum(base.startAyah) || 1)));

  if (hasExplicitTS) {
    base.targetStartSurahNum = Math.max(1, Math.min(114, Math.round(toFiniteNum(raw.targetStartSurahNum))));
    const rawTSA = toFiniteNum(raw.targetStartAyah);
    const maxTS = getSurahByNumber(base.targetStartSurahNum).ayahs;
    base.targetStartAyah = Math.max(1, Math.min(maxTS, (rawTSA !== null && rawTSA >= 1) ? Math.round(rawTSA) : 1));
  }
  if (hasExplicitTE) {
    base.targetEndSurahNum = Math.max(1, Math.min(114, Math.round(toFiniteNum(raw.targetEndSurahNum))));
    const rawTEA = toFiniteNum(raw.targetEndAyah);
    const maxTE = getSurahByNumber(base.targetEndSurahNum).ayahs;
    base.targetEndAyah = Math.max(1, Math.min(maxTE, (rawTEA !== null && rawTEA >= 1) ? Math.round(rawTEA) : maxTE));
  }

  const inferredRS = (!hasExplicitRS && hasExplicitTS)
    ? estimatePageForSurahAyah(base.targetStartSurahNum, base.targetStartAyah)
    : (hasExplicitRS ? toFiniteNum(rawRS) : 1);
  base.rangeStartPage = Math.max(1, Math.min(604, Math.round(inferredRS)));
  const inferredRE = (!hasExplicitRE && hasExplicitTE)
    ? estimatePageForSurahAyah(base.targetEndSurahNum, base.targetEndAyah)
    : (hasExplicitRE ? toFiniteNum(rawRE) : 604);
  base.rangeEndPage = Math.max(base.rangeStartPage, Math.min(604, Math.round(inferredRE)));

  if (!hasExplicitTS) {
    const edgeS = getPageEdgeAyah(base.rangeStartPage, 'start');
    base.targetStartSurahNum = edgeS.s;
    base.targetStartAyah = edgeS.a;
  }
  if (!hasExplicitTE) {
    const edgeE = getPageEdgeAyah(base.rangeEndPage, 'end');
    base.targetEndSurahNum = edgeE.s;
    base.targetEndAyah = edgeE.a;
  }
  if (cmpAyah(base.targetStartSurahNum, base.targetStartAyah, base.targetEndSurahNum, base.targetEndAyah) > 0) {
    base.targetStartSurahNum = base.targetEndSurahNum;
    base.targetStartAyah = base.targetEndAyah;
  }

  base.sabaqCompleted = Boolean(base.sabaqCompleted);
  base.targetCompleted = Boolean(base.targetCompleted) && !base.sabaqCompleted;

  if (base.mode === 'ayah') {
    if (cmpAyah(base.surahNum, base.startAyah, base.targetStartSurahNum, base.targetStartAyah) < 0) {
      base.surahNum = base.targetStartSurahNum;
      base.startAyah = base.targetStartAyah;
    }
    if (cmpAyah(base.surahNum, base.startAyah, base.targetEndSurahNum, base.targetEndAyah) > 0) {
      base.surahNum = base.targetEndSurahNum;
      base.startAyah = base.targetEndAyah;
    }
  }

  const hasExplicitPage = Boolean(raw && isPosNum(raw.currentPage));
  const inferredPage = (base.mode === 'ayah' && !hasExplicitPage)
    ? estimatePageForSurahAyah(base.surahNum, base.startAyah)
    : (hasExplicitPage ? toFiniteNum(raw.currentPage) : base.rangeStartPage);
  base.currentPage = Math.max(base.rangeStartPage, Math.min(base.rangeEndPage, Math.round(inferredPage)));
  base.targetJuz = Math.max(0, Math.min(30, Math.round(toFiniteNum(base.targetJuz) || 0)));
  base.ayahsPerDay = Math.max(1, Math.min(150, Math.round(toFiniteNum(base.ayahsPerDay) || 10)));
  base.sundayNewSabaq = Boolean(base.sundayNewSabaq);

  if (base.mode === 'quarter_page') base.subSlot = Math.max(0, Math.min(3, Math.round(Number(base.subSlot) || 0)));
  else if (base.mode === 'half_page') base.subSlot = Math.max(0, Math.min(1, Math.round(Number(base.subSlot) || 0)));
  else base.subSlot = 0;
  return base;
}

// [FIX-PG1-PG2-8LINES] Halaman 1 dan 2 pada Mushaf Madinah hanya berisi 8 baris (termasuk judul surah & Basmallah):
// Hal. 1: baris 1 judul Surah, baris 2..8 ayat Al-Fatihah; Hal. 2: baris 1 judul Surah, baris 2 Basmallah, baris 3..8 ayat 2:1..2:5.
export function getPageLineBounds(page) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const lines = getMushafPageLines(pg);
  if (lines && lines.length > 0 && lines.length < 15) {
    const totalLines = Math.max(...lines.map((l) => Number(l.n) || 0), lines.length);
    const ayahNums = getMushafAyahLineNums(lines);
    const firstAyahLine = ayahNums.length ? ayahNums[0] : 1;
    const lastAyahLine = ayahNums.length ? ayahNums[ayahNums.length - 1] : totalLines;
    return _alignProtos({ totalLines, firstAyahLine, lastAyahLine, ayahNums });
  }
  if (pg === 1) return _alignProtos({ totalLines: 8, firstAyahLine: 2, lastAyahLine: 8, ayahNums: [2, 3, 4, 5, 6, 7, 8] });
  if (pg === 2) return _alignProtos({ totalLines: 8, firstAyahLine: 3, lastAyahLine: 8, ayahNums: [3, 4, 5, 6, 7, 8] });
  return _alignProtos({ totalLines: 15, firstAyahLine: 1, lastAyahLine: 15, ayahNums: null });
}

export function getPageDivisionLineRange(page, mode, slot = 0) {
  const bounds = getPageLineBounds(page);
  if (mode === 'quarter_page') {
    const sIdx = Math.max(0, Math.min(3, Math.round(Number(slot) || 0)));
    if (bounds.ayahNums && bounds.ayahNums.length >= 4) {
      const k = bounds.ayahNums.length;
      const i1 = Math.ceil((sIdx * k) / 4);
      const i2 = Math.max(i1, Math.ceil(((sIdx + 1) * k) / 4) - 1);
      return _alignProtos({ startLine: bounds.ayahNums[i1], endLine: bounds.ayahNums[Math.min(k - 1, i2)] });
    }
    return _alignProtos({ startLine: [1, 5, 9, 13][sIdx], endLine: [4, 8, 12, 15][sIdx] });
  }
  if (mode === 'half_page') {
    const isTop = Number(slot) === 0;
    if (bounds.ayahNums && bounds.ayahNums.length >= 2) {
      const k = bounds.ayahNums.length;
      const mid = Math.ceil(k / 2);
      return _alignProtos(isTop
        ? { startLine: bounds.ayahNums[0], endLine: bounds.ayahNums[mid - 1] }
        : { startLine: bounds.ayahNums[mid], endLine: bounds.ayahNums[k - 1] });
    }
    return _alignProtos(isTop ? { startLine: 1, endLine: 8 } : { startLine: 9, endLine: 15 });
  }
  return _alignProtos({ startLine: 1, endLine: bounds.totalLines });
}

export function formatBarisSpanText(startLine, endLine) {
  return startLine === endLine ? `Baris ${startLine}` : `Baris ${startLine}–${endLine}`;
}

export function resolveMushafLineRangeForPage(pg, startLine, endLine, linesOverride = null) {
  const lines = linesOverride || getMushafPageLines(pg);
  const sRaw = Math.max(1, Math.round(Number(startLine) || 1));
  const eRaw = Math.max(sRaw, Math.round(Number(endLine) || 15));
  if (!lines) return { startActual: sRaw, endActual: eRaw };
  if (lines.length >= 15) {
    const maxN = Math.max(...lines.map((line) => Number(line.n) || 0), 15);
    return { startActual: Math.min(maxN, sRaw), endActual: Math.min(maxN, eRaw) };
  }
  // Pada halaman < 15 baris (Hal. 1 & 2 = 8 baris), gunakan nomor baris fisik aktual (bukan penskalaan /15).
  const totalLines = Math.max(...lines.map((line) => Number(line.n) || 0), lines.length);
  const ayahNums = getMushafAyahLineNums(lines);
  if (!ayahNums.length) return { startActual: Math.min(totalLines, sRaw), endActual: Math.min(totalLines, eRaw) };
  const sLn = Math.min(totalLines, sRaw);
  const eLn = Math.max(sLn, Math.min(totalLines, eRaw));
  let startActual = ayahNums.find((n) => n >= sLn);
  if (startActual === undefined) startActual = ayahNums[ayahNums.length - 1];
  let endActual = null;
  for (let i = ayahNums.length - 1; i >= 0; i -= 1) {
    if (ayahNums[i] <= eLn) { endActual = ayahNums[i]; break; }
  }
  if (endActual === null) endActual = ayahNums[0];
  if (endActual < startActual) endActual = startActual;
  return { startActual, endActual };
}

export function getMushafLineBoundaryAyah(pg, ln, isStart = true) {
  const lines = getMushafPageLines(pg);
  if (!lines) return null;
  const resolved = resolveMushafLineRangeForPage(pg, ln, ln, lines);
  const targetN = isStart ? resolved.startActual : resolved.endActual;
  const sorted = lines.slice().sort((a, b) => a.n - b.n);
  if (isStart) {
    for (let i = 0; i < sorted.length; i += 1) {
      if (sorted[i].n >= targetN && sorted[i].t === 'ayah' && Array.isArray(sorted[i].w) && sorted[i].w.length) {
        const w = sorted[i].w[0];
        return { s: Number(w[0]), a: Number(w[1]) };
      }
    }
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      if (sorted[i].t === 'ayah' && Array.isArray(sorted[i].w) && sorted[i].w.length) {
        const w = sorted[i].w[0];
        return { s: Number(w[0]), a: Number(w[1]) };
      }
    }
  } else {
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      if (sorted[i].n <= targetN && sorted[i].t === 'ayah' && Array.isArray(sorted[i].w) && sorted[i].w.length) {
        const w = sorted[i].w[sorted[i].w.length - 1];
        return { s: Number(w[0]), a: Number(w[1]) };
      }
    }
    for (let i = 0; i < sorted.length; i += 1) {
      if (sorted[i].t === 'ayah' && Array.isArray(sorted[i].w) && sorted[i].w.length) {
        const w = sorted[i].w[sorted[i].w.length - 1];
        return { s: Number(w[0]), a: Number(w[1]) };
      }
    }
  }
  return null;
}

export function findMushafAyahLine(pg, surahNum, ayahNum, isStart = true) {
  const lines = getMushafPageLines(pg);
  if (!lines) return null;
  const sorted = lines.slice().sort((a, b) => a.n - b.n);
  const totalLines = Math.max(...sorted.map((l) => Number(l.n) || 0), sorted.length >= 15 ? 15 : sorted.length);
  let foundActual = null;
  if (isStart) {
    for (let i = 0; i < sorted.length; i += 1) {
      const line = sorted[i];
      if (line.t === 'ayah' && Array.isArray(line.w)
          && line.w.some((w) => Number(w[0]) === surahNum && Number(w[1]) === ayahNum)) {
        foundActual = Number(line.n);
        break;
      }
    }
  } else {
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      const line = sorted[i];
      if (line.t === 'ayah' && Array.isArray(line.w)
          && line.w.some((w) => Number(w[0]) === surahNum && Number(w[1]) === ayahNum)) {
        foundActual = Number(line.n);
        break;
      }
    }
  }
  if (foundActual === null) return null;
  return Math.max(1, Math.min(totalLines, foundActual));
}

export function mapLinePosToAyahIndex(pg, ln, isStart, ayahCount) {
  if (ayahCount <= 0) return 0;
  const bounds = getPageLineBounds(pg);
  const effLn = Math.max(1, Math.min(bounds.totalLines, ln));
  if (bounds.ayahNums && bounds.ayahNums.length) {
    const k = bounds.ayahNums.length;
    let posIdx = 0;
    if (isStart) {
      const found = bounds.ayahNums.findIndex((n) => n >= effLn);
      posIdx = found >= 0 ? found : k - 1;
      return Math.min(ayahCount - 1, Math.floor((posIdx / k) * ayahCount));
    }
    for (let i = k - 1; i >= 0; i -= 1) {
      if (bounds.ayahNums[i] <= effLn) { posIdx = i; break; }
    }
    return effLn >= bounds.totalLines
      ? ayahCount - 1
      : Math.min(ayahCount - 1, Math.max(0, Math.ceil(((posIdx + 1) / k) * ayahCount) - 1));
  }
  if (isStart) return effLn <= 1 ? 0 : Math.min(ayahCount - 1, Math.floor(((effLn - 1) / bounds.totalLines) * ayahCount));
  if (effLn >= bounds.totalLines) return ayahCount - 1;
  return Math.min(ayahCount - 1, Math.max(0, Math.ceil((effLn / bounds.totalLines) * ayahCount) - 1));
}

export function getBoundaryRefForPageLine(page, line, isStart = true) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const bounds = getPageLineBounds(pg);
  const ln = Math.max(1, Math.min(bounds.totalLines, Math.round(Number(line) || (isStart ? 1 : bounds.totalLines))));
  let picked = getMushafLineBoundaryAyah(pg, ln, isStart);
  if (!picked) {
    const onPage = getAyahsOnPage(pg);
    picked = onPage.length > 0 ? onPage[mapLinePosToAyahIndex(pg, ln, isStart, onPage.length)] : { s: 1, a: 1 };
  }
  return { s: Number(picked.s), a: Number(picked.a), page: pg, line: ln };
}

export function formatPageLineBoundary(page, line, isStart = true) {
  // [FIX-LINE-BOUNDS-CLAMP] Batasi label baris ke bounds.totalLines (mis. 8 untuk Hal. 1–2)
  // agar tidak pernah menampilkan baris fiktif seperti "Hal. 1 Baris 9..15".
  const ref = getBoundaryRefForPageLine(page, line, isStart);
  const surahName = getSurahByNumber(ref.s).name;
  const juzNum = getJuzNumberForSurahAyah(ref.s, ref.a);
  return {
    primary: `Hal. ${ref.page} Baris ${ref.line}`,
    secondary: `Juz ${juzNum} · ${surahName} ${ref.a}`
  };
}

export function formatSurahAyahBoundary(surahNum, ayahNum) {
  const sObj = getSurahByNumber(surahNum);
  const aNum = Math.max(1, Math.min(sObj.ayahs, Math.round(Number(ayahNum) || 1)));
  const estPg = estimatePageForSurahAyah(sObj.n, aNum);
  const juzNum = getJuzNumberForSurahAyah(sObj.n, aNum);
  return {
    primary: `${sObj.name} ${sObj.n}:${aNum}`,
    secondary: `Juz ${juzNum} · Hal. ${estPg}`
  };
}

/**
 * [MULTI-SPAN-BUILDER] Mengelompokkan halaman penuh dan halaman parsial menjadi array spans[] kontigu.
 * - Halaman parsial yang menyambung mulus tanpa celah ke halaman penuh di sebelahnya otomatis digabung
 *   (mis. Hal. 1–4 + Hal. 5 Baris 1–8 -> 1 span Hal. 1 Baris 1 -> Hal. 5 Baris 8).
 * - Celah halaman/baris (mis. Hal. 21 + Hal. 562–564, atau Hal. 5 Baris 1–8 lalu Hal. 6–11) dipisah menjadi
 *   elemen spans[] tersendiri agar kartu beranda tidak menyamarkan jeda antar-halaman.
 */
export function buildLineGroupSpans(fullPages, partialSpans) {
  const segs = [];
  (fullPages || []).forEach((pg) => {
    const p = Math.max(1, Math.min(604, Math.round(Number(pg) || 1)));
    const bounds = getPageLineBounds(p);
    segs.push({
      page: p,
      startLine: 1,
      endLine: bounds.totalLines,
      isFullStart: true,
      isFullEnd: true,
      ayahPartial: null
    });
  });
  (partialSpans || []).forEach((ps) => {
    if (!ps || !ps.page) return;
    const p = Math.max(1, Math.min(604, Math.round(Number(ps.page) || 1)));
    const bounds = getPageLineBounds(p);
    if (ps.from && ps.to && ps.from.s && ps.from.a && ps.to.s && ps.to.a) {
      const sLn = getPartialStartLine(ps);
      const eLn = Math.max(sLn, getPartialEndLine(ps));
      const startCum = getCumulativeAyahIndex(ps.from.s, ps.from.a);
      const endCum = getCumulativeAyahIndex(ps.to.s, ps.to.a);
      const pageStartCum = MUSHAF_PAGE_START_CUM[p];
      const pageEndCum = MUSHAF_PAGE_START_CUM[p + 1] - 1;
      segs.push({
        page: p,
        startLine: sLn,
        endLine: eLn,
        isFullStart: startCum <= pageStartCum || sLn <= bounds.firstAyahLine,
        isFullEnd: endCum >= pageEndCum && eLn >= bounds.totalLines,
        ayahPartial: { startCum, endCum, from: ps.from, to: ps.to }
      });
    } else {
      const sLn = getPartialStartLine(ps);
      const eLn = Math.max(sLn, getPartialEndLine(ps));
      segs.push({
        page: p,
        startLine: sLn,
        endLine: eLn,
        isFullStart: sLn <= bounds.firstAyahLine,
        isFullEnd: eLn >= bounds.totalLines,
        ayahPartial: null
      });
    }
  });

  if (!segs.length) return _alignProtos([]);
  segs.sort((a, b) => a.page - b.page || a.startLine - b.startLine || a.endLine - b.endLine);

  const groups = [];
  segs.forEach((seg) => {
    const lastGrp = groups[groups.length - 1];
    if (!lastGrp) {
      groups.push({ segs: [seg], first: seg, last: seg });
      return;
    }
    const prev = lastGrp.last;
    let canMerge = false;
    if (seg.page === prev.page) {
      if (prev.ayahPartial && seg.ayahPartial) {
        canMerge = seg.ayahPartial.startCum <= prev.ayahPartial.endCum + 1;
      } else {
        canMerge = seg.startLine <= prev.endLine + 1;
      }
    } else if (seg.page === prev.page + 1) {
      // [INTENDED-PAGE-MERGE] Penggabungan lintas halaman hanya terjadi jika halaman prev berakhir di batas
      // bawah fisik (bounds.totalLines: 8 untuk Hal. 1-2, 15 untuk Hal. 3-604) DAN halaman seg dimulai pada
      // baris ayat pertamanya (bounds.firstAyahLine: 2 untuk Hal. 1, 3 untuk Hal. 2 karena baris 1-2 judul+Basmalah,
      // 1 untuk Hal. 3-604). Karena itu Hal. 1 (1-8) + Hal. 2 (3-6/3-8) sengaja digabung tanpa celah ayat.
      canMerge = Boolean(prev.isFullEnd && seg.isFullStart);
    }
    if (canMerge) {
      lastGrp.segs.push(seg);
      const segExtends = seg.page > prev.page
        || (seg.page === prev.page && (
          (seg.ayahPartial && prev.ayahPartial && seg.ayahPartial.endCum > prev.ayahPartial.endCum)
          || (!seg.ayahPartial && seg.endLine > prev.endLine)
        ));
      if (segExtends) lastGrp.last = seg;
    } else {
      groups.push({ segs: [seg], first: seg, last: seg });
    }
  });

  const spans = groups.map((grp) => {
    const first = grp.first;
    const last = grp.last;
    const bStart = formatPageLineBoundary(first.page, first.startLine, true);
    const bFinish = formatPageLineBoundary(last.page, last.endLine, false);
    let startRef;
    if (first.ayahPartial && first.ayahPartial.from) {
      const fs = Number(first.ayahPartial.from.s);
      const fa = Number(first.ayahPartial.from.a);
      startRef = { surah: fs, ayah: fa };
      // [FIX-AYAH-PARTIAL-SUB] Gunakan surah/ayat persis dari conservedPartialSpans agar label sekunder akurat walau quranMushafData belum termuat.
      bStart.secondary = `Juz ${getJuzNumberForSurahAyah(fs, fa)} · ${getSurahByNumber(fs).name} ${fa}`;
    } else {
      const ref = getBoundaryRefForPageLine(first.page, first.startLine, true);
      startRef = { surah: ref.s, ayah: ref.a };
    }
    if (last.ayahPartial && last.ayahPartial.to) {
      const ts = Number(last.ayahPartial.to.s);
      const ta = Number(last.ayahPartial.to.a);
      bFinish.secondary = `Juz ${getJuzNumberForSurahAyah(ts, ta)} · ${getSurahByNumber(ts).name} ${ta}`;
    }
    const lineRanges = [];
    const ayahCumRanges = [];
    grp.segs.forEach((sg) => {
      if (sg.ayahPartial) {
        ayahCumRanges.push({ startCum: sg.ayahPartial.startCum, endCum: sg.ayahPartial.endCum });
      } else {
        lineRanges.push({ page: sg.page, startLine: sg.startLine, endLine: sg.endLine });
      }
    });
    return {
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: first.page,
      startRef,
      endPage: last.page,
      lineRanges,
      ayahCumRanges: mergeCumRanges(ayahCumRanges)
    };
  });
  return _alignProtos(spans);
}

export function getPageLineCumRange(startPage, startLine, endPage, endLine) {
  const p1 = Math.max(1, Math.min(604, Math.round(Number(startPage) || 1)));
  const p2 = Math.max(p1, Math.min(604, Math.round(Number(endPage) || p1)));
  const b1Bounds = getPageLineBounds(p1);
  const b2Bounds = getPageLineBounds(p2);
  const l1 = Math.max(1, Math.min(b1Bounds.totalLines, Math.round(Number(startLine) || 1)));
  const l2 = Math.max(1, Math.min(b2Bounds.totalLines, Math.round(Number(endLine) || b2Bounds.totalLines)));
  const b1 = getMushafLineBoundaryAyah(p1, l1, true);
  const b2 = getMushafLineBoundaryAyah(p2, l2, false);
  if (b1 && b2) {
    const startCum = getCumulativeAyahIndex(b1.s, b1.a);
    const endCum = getCumulativeAyahIndex(b2.s, b2.a);
    return _alignProtos(startCum <= endCum ? [{ startCum, endCum }] : []);
  }
  const n1 = MUSHAF_PAGE_AYAH_COUNTS[p1 - 1];
  const n2 = MUSHAF_PAGE_AYAH_COUNTS[p2 - 1];
  const off1 = mapLinePosToAyahIndex(p1, l1, true, n1);
  const off2 = mapLinePosToAyahIndex(p2, l2, false, n2);
  const startCum = MUSHAF_PAGE_START_CUM[p1] + off1;
  const endCum = MUSHAF_PAGE_START_CUM[p2] + off2;
  return _alignProtos(startCum <= endCum ? [{ startCum, endCum }] : []);
}

export function mergeCumRanges(ranges) {
  if (!Array.isArray(ranges) || !ranges.length) return _alignProtos([]);
  const sorted = ranges
    .filter((r) => r && Number.isFinite(r.startCum) && Number.isFinite(r.endCum) && r.startCum <= r.endCum)
    .map((r) => ({ startCum: Math.max(0, Math.floor(r.startCum)), endCum: Math.min(6235, Math.floor(r.endCum)) }))
    .sort((a, b) => a.startCum - b.startCum || a.endCum - b.endCum);
  if (!sorted.length) return _alignProtos([]);
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const last = merged[merged.length - 1];
    if (sorted[i].startCum <= last.endCum + 1) {
      last.endCum = Math.max(last.endCum, sorted[i].endCum);
    } else {
      merged.push(sorted[i]);
    }
  }
  return _alignProtos(merged);
}

export function getPartialSpanCumRanges(ps) {
  if (!ps) return _alignProtos([]);
  if (ps.from && ps.to && ps.from.s && ps.from.a && ps.to.s && ps.to.a) {
    const startCum = getCumulativeAyahIndex(ps.from.s, ps.from.a);
    const endCum = getCumulativeAyahIndex(ps.to.s, ps.to.a);
    return _alignProtos(startCum <= endCum ? [{ startCum, endCum }] : []);
  }
  return _alignProtos(getPageLineCumRange(ps.page, getPartialStartLine(ps), ps.page, getPartialEndLine(ps)));
}

export function getPagesAndPartialsHighlight(fullPages, partialSpans) {
  const lineRanges = [];
  const ayahCumRanges = [];
  (fullPages || []).forEach((pg) => {
    const p = Math.max(1, Math.min(604, Math.round(Number(pg) || 1)));
    lineRanges.push({ page: p, startLine: 1, endLine: 15 });
  });
  (partialSpans || []).forEach((ps) => {
    if (!ps || !ps.page) return;
    const p = Math.max(1, Math.min(604, Math.round(Number(ps.page) || 1)));
    if (ps.from && ps.to && ps.from.s && ps.from.a && ps.to.s && ps.to.a) {
      const startCum = getCumulativeAyahIndex(ps.from.s, ps.from.a);
      const endCum = getCumulativeAyahIndex(ps.to.s, ps.to.a);
      if (startCum <= endCum) ayahCumRanges.push({ startCum, endCum });
    } else {
      const startLn = getPartialStartLine(ps);
      const endLn = getPartialEndLine(ps);
      lineRanges.push({ page: p, startLine: startLn, endLine: endLn });
    }
  });
  lineRanges.sort((a, b) => a.page - b.page || a.startLine - b.startLine || a.endLine - b.endLine);
  return _alignProtos({ lineRanges, ayahCumRanges: mergeCumRanges(ayahCumRanges) });
}

export function getPagesAndPartialsCumRanges(fullPages, partialSpans) {
  const out = [];
  (fullPages || []).forEach((pg) => {
    const p = Math.max(1, Math.min(604, Math.round(Number(pg) || 1)));
    out.push({ startCum: MUSHAF_PAGE_START_CUM[p], endCum: MUSHAF_PAGE_START_CUM[p + 1] - 1 });
  });
  (partialSpans || []).forEach((ps) => {
    getPartialSpanCumRanges(ps).forEach((r) => out.push(r));
  });
  return mergeCumRanges(out);
}

// [STRUCTURED-SABQI-NO-REGEX] Seluruh koordinat Sabqi dan parsial disimpan sebagai field numerik terstruktur.
// unitShort dan label hanya dibentuk satu arah untuk tampilan (display-only) dan tidak pernah di-parsing ulang via regex.
export function createLinePartialSpan(page, startLine, endLine) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const bounds = getPageLineBounds(pg);
  const sLn = Math.max(1, Math.min(bounds.totalLines, Math.round(Number(startLine) || bounds.firstAyahLine)));
  const eLn = Math.max(sLn, Math.min(bounds.totalLines, Math.round(Number(endLine) || sLn)));
  return _alignProtos({
    page: pg,
    startLine: sLn,
    endLine: eLn,
    from: null,
    to: null,
    label: formatBarisSpanText(sLn, eLn)
  });
}

export function createAyahPartialSpan(page, from, to) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const fS = Math.max(1, Math.min(114, Math.round(Number(from && from.s) || 1)));
  const fA = Math.max(1, Math.min(getSurahByNumber(fS).ayahs, Math.round(Number(from && from.a) || 1)));
  const tS = Math.max(1, Math.min(114, Math.round(Number(to && to.s) || fS)));
  const tA = Math.max(1, Math.min(getSurahByNumber(tS).ayahs, Math.round(Number(to && to.a) || fA)));
  const normFrom = { s: fS, a: fA };
  const normTo = { s: tS, a: tA };
  return _alignProtos({
    page: pg,
    startLine: null,
    endLine: null,
    from: normFrom,
    to: normTo,
    label: formatAyahSpanLabel(normFrom, normTo)
  });
}

// [FIX-NUMBER-NULL-GUARD] Menolak null, undefined, boolean, dan string kosong karena Number(null) === 0 bersifat finite di JS.
// Mencegah startLine: null pada entri ayah dianggap sebagai baris 0 -> Baris 1 oleh getPartialStartLine/getPartialEndLine.
export function hasFiniteNumber(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return false;
  if (typeof v === 'string' && !v.trim()) return false;
  return Number.isFinite(Number(v));
}

export function normalizeConservedPartialSpan(raw, keyPage = null) {
  if (!raw || typeof raw !== 'object') return null;
  const rawPg = hasFiniteNumber(raw.page) ? raw.page : keyPage;
  const pg = Math.max(1, Math.min(604, Math.round(Number(rawPg) || 0)));
  if (!pg || pg < 1 || pg > 604) return null;
  if (raw.from && raw.to && hasFiniteNumber(raw.from.s) && hasFiniteNumber(raw.from.a)
      && hasFiniteNumber(raw.to.s) && hasFiniteNumber(raw.to.a)) {
    return createAyahPartialSpan(pg, raw.from, raw.to);
  }
  if (hasFiniteNumber(raw.startLine) && hasFiniteNumber(raw.endLine)) {
    return createLinePartialSpan(pg, raw.startLine, raw.endLine);
  }
  return null;
}

export function formatSabqiUnitShort(rec, includeCount = true) {
  if (!rec || typeof rec !== 'object') return '';
  const mode = rec.mode;
  const startPage = Math.max(1, Math.min(604, Math.round(Number(rec.startPage || rec.approxPage) || 1)));
  const endPage = Math.max(startPage, Math.min(604, Math.round(Number(rec.endPage || startPage) || startPage)));
  if (mode === 'ayah' && Array.isArray(rec.segments) && rec.segments.length > 0) {
    const segText = rec.segments.map((seg) => {
      const sObj = getSurahByNumber(seg.surahNum);
      return seg.startAyah === seg.endAyah
        ? `${sObj.name} ${seg.surahNum}:${seg.startAyah}`
        : `${sObj.name} ${seg.surahNum}:${seg.startAyah}–${seg.endAyah}`;
    }).join(' + ');
    if (!includeCount) return segText;
    const total = Number(rec.ayahCount) > 0
      ? Number(rec.ayahCount)
      : rec.segments.reduce((sum, seg) => sum + Math.max(0, (Number(seg.endAyah) || 1) - (Number(seg.startAyah) || 1) + 1), 0);
    return `${segText} (${total} Ayat)`;
  }
  if (mode === 'multi_page') {
    return startPage === endPage ? `Halaman ${startPage}` : `Halaman ${startPage}–${endPage}`;
  }
  if (mode === 'one_page') return `Halaman ${startPage}`;
  const bounds = getPageLineBounds(startPage);
  const lineSpan = formatBarisSpanText(rec.startLine || bounds.firstAyahLine, rec.endLine || bounds.totalLines);
  if (mode === 'half_page') {
    return `Halaman ${startPage} ${Number(rec.subSlot) === 0 ? 'Atas' : 'Bawah'} (${lineSpan})`;
  }
  return `Halaman ${startPage} (${lineSpan})`;
}

export function makePageLineRanges(startPage, startLine, endPage, endLine) {
  const p1 = Math.max(1, Math.min(604, Math.round(Number(startPage) || 1)));
  const p2 = Math.max(p1, Math.min(604, Math.round(Number(endPage) || p1)));
  const l1 = Math.max(1, Math.min(15, Math.round(Number(startLine) || 1)));
  const l2 = Math.max(1, Math.min(15, Math.round(Number(endLine) || 15)));
  const out = [];
  for (let p = p1; p <= p2; p += 1) {
    const pMax = getPageLineBounds(p).totalLines;
    const sLn = p === p1 ? Math.min(pMax, l1) : 1;
    const eLn = p === p2 ? Math.min(pMax, l2) : pMax;
    if (sLn <= eLn) out.push({ page: p, startLine: sLn, endLine: eLn });
  }
  return _alignProtos(out);
}

export function getSabaqHighlight(sabaqInput) {
  const s = normalizeSabaqState(sabaqInput);
  if (s.sabaqCompleted || s.targetCompleted) return _alignProtos({ lineRanges: [], ayahCumRanges: [] });
  if (s.mode === 'quarter_page' || s.mode === 'half_page') {
    const div = getPageDivisionLineRange(s.currentPage, s.mode, s.subSlot);
    return _alignProtos({
      lineRanges: [{ page: s.currentPage, startLine: div.startLine, endLine: div.endLine }],
      ayahCumRanges: []
    });
  }
  if (s.mode === 'one_page') {
    return _alignProtos({ lineRanges: [{ page: s.currentPage, startLine: 1, endLine: getPageLineBounds(s.currentPage).totalLines }], ayahCumRanges: [] });
  }
  if (s.mode === 'multi_page') {
    const endPg = Math.min(s.rangeEndPage, s.currentPage + s.pagesPerDay - 1);
    return _alignProtos({ lineRanges: makePageLineRanges(s.currentPage, 1, endPg, getPageLineBounds(endPg).totalLines), ayahCumRanges: [] });
  }
  return _alignProtos({ lineRanges: [], ayahCumRanges: getSabaqCumRanges(s) });
}

export function getSabaqCumRanges(sabaqInput) {
  const s = normalizeSabaqState(sabaqInput);
  if (s.sabaqCompleted || s.targetCompleted) return _alignProtos([]);
  if (s.mode === 'quarter_page' || s.mode === 'half_page') {
    const div = getPageDivisionLineRange(s.currentPage, s.mode, s.subSlot);
    return _alignProtos(getPageLineCumRange(s.currentPage, div.startLine, s.currentPage, div.endLine));
  }
  if (s.mode === 'one_page') {
    return _alignProtos(getPageLineCumRange(s.currentPage, 1, s.currentPage, getPageLineBounds(s.currentPage).totalLines));
  }
  if (s.mode === 'multi_page') {
    const endPg = Math.min(s.rangeEndPage, s.currentPage + s.pagesPerDay - 1);
    return _alignProtos(getPageLineCumRange(s.currentPage, 1, endPg, getPageLineBounds(endPg).totalLines));
  }
  let rem = s.ayahsPerDay;
  let curSNum = s.surahNum;
  let curAyah = s.startAyah;
  let firstS = null;
  let firstA = null;
  let lastS = null;
  let lastA = null;
  const completedTarget = curSNum > s.targetEndSurahNum || (curSNum === s.targetEndSurahNum && curAyah > s.targetEndAyah);
  while (rem > 0 && curSNum <= 114 && !completedTarget) {
    const surahObj = getSurahByNumber(curSNum);
    const targetAyahEnd = curSNum === s.targetEndSurahNum
      ? Math.min(surahObj.ayahs, s.targetEndAyah)
      : surahObj.ayahs;
    const avail = Math.max(0, targetAyahEnd - curAyah + 1);
    if (avail <= 0) break;
    const take = Math.min(rem, avail);
    const endAyah = curAyah + take - 1;
    if (firstS === null) { firstS = curSNum; firstA = curAyah; }
    lastS = curSNum;
    lastA = endAyah;
    rem -= take;
    if (curSNum === s.targetEndSurahNum && endAyah >= s.targetEndAyah) break;
    if (endAyah < surahObj.ayahs) break;
    curSNum += 1;
    curAyah = 1;
  }
  if (firstS === null || lastS === null) return _alignProtos([]);
  const startCum = getCumulativeAyahIndex(firstS, firstA);
  const endCum = getCumulativeAyahIndex(lastS, lastA);
  return _alignProtos(startCum <= endCum ? [{ startCum, endCum }] : []);
}

export function getSabaqTargetNote(sabaqInput) {
  const s = normalizeSabaqState(sabaqInput);
  if (s.targetJuz > 0) return `Target · Juz ${s.targetJuz} (Hal. ${s.rangeStartPage}–${s.rangeEndPage})`;
  if (s.mode === 'ayah'
      && (s.targetStartSurahNum !== 1 || s.targetStartAyah !== 1|| s.targetEndSurahNum !== 114 || s.targetEndAyah !== 6)) {
    const startName = getSurahByNumber(s.targetStartSurahNum).name;
    const endName = getSurahByNumber(s.targetEndSurahNum).name;
    return `Target · ${startName} ${s.targetStartSurahNum}:${s.targetStartAyah} → ${endName} ${s.targetEndSurahNum}:${s.targetEndAyah}`;
  }
  if (s.rangeStartPage !== 1 || s.rangeEndPage !== 604) {
    return `Target · Hal. ${s.rangeStartPage}–${s.rangeEndPage}`;
  }
  return '';
}

export function describeCurrentSabaqUnit(sabaqInput) {
  const s = normalizeSabaqState(sabaqInput);
  const targetNote = getSabaqTargetNote(s);

   if (s.sabaqCompleted) {
    const bStart = formatPageLineBoundary(1, 1, true);
    const bFinish = formatPageLineBoundary(604, 15, false);
    return {
      mode: s.mode,
      isCompleted: true,
      stepTitle: '3. KHATAM 30 JUZ SELESAI · KONSOLIDASI',
      cue: 'Khatam 30 Juz selesai · Mode Pemeliharaan.',
      unitShort: 'Khatam 30 Juz Selesai',
      unitFull: 'Khatam 30 Juz Selesai (Halaman 1–604 · Mode Pemeliharaan)',
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: 1,
      startRef: { surah: 1, ayah: 1 },
      approxPage: 604,
      nextState: () => ({ ...s, currentPage: 604, subSlot: 0, sabaqCompleted: true })
    };
  }

  if (s.targetCompleted) {
    const range = getSabaqTargetSummary(s);
    const bStart = s.mode === 'ayah'
      ? formatSurahAyahBoundary(s.targetStartSurahNum, s.targetStartAyah)
      : formatPageLineBoundary(s.rangeStartPage, 1, true);
    // [FIX-LINE-BOUNDS-CLAMP] Gunakan totalLines fisik halaman rangeEndPage (8 untuk Hal. 1–2).
    const bFinish = s.mode === 'ayah'
      ? formatSurahAyahBoundary(s.targetEndSurahNum, s.targetEndAyah)
      : formatPageLineBoundary(s.rangeEndPage, getPageLineBounds(s.rangeEndPage).totalLines, false);
    const tcRef = s.mode === 'ayah'
      ? { surah: s.targetStartSurahNum, ayah: s.targetStartAyah }
      : (() => { const r = getBoundaryRefForPageLine(s.rangeStartPage, 1, true); return { surah: r.s, ayah: r.a }; })();
    return {
      mode: s.mode,
      isCompleted: true,
      stepTitle: '3. TARGET PILIHAN SELESAI',
      cue: `Target ${s.targetJuz > 0 ? `Juz ${s.targetJuz}` : `Hal. ${s.rangeStartPage}–${s.rangeEndPage}`} selesai. Pilih target baru untuk lanjut.`,
      unitShort: `Target ${s.targetJuz > 0 ? `Juz ${s.targetJuz}` : `Halaman ${s.rangeStartPage}–${s.rangeEndPage}`} selesai`,
      unitFull: `${range} · Selesai`,
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: s.rangeStartPage,
      startRef: tcRef,
      approxPage: s.rangeEndPage,
      nextState: () => ({ ...s })
    };
  }

  const fullMushafTarget = s.rangeStartPage === 1 && s.rangeEndPage === 604;
  const finishTarget = (state) => ({
    ...state,
    currentPage: s.rangeEndPage,
    subSlot: 0,
    sabaqCompleted: fullMushafTarget,
    targetCompleted: !fullMushafTarget
  });
  const targetPrefix = s.targetJuz > 0
    ? `Juz ${s.targetJuz} (${QURAN_30_JUZ.find((entry) => entry.juz === s.targetJuz).start} → ${QURAN_30_JUZ.find((entry) => entry.juz === s.targetJuz).end}) · `
    : ((s.rangeStartPage !== 1 || s.rangeEndPage !== 604) ? `Target halaman ${s.rangeStartPage}–${s.rangeEndPage} · ` : '');

  if (s.mode === 'quarter_page') {
    const div = getPageDivisionLineRange(s.currentPage, 'quarter_page', s.subSlot);
    const bounds = getPageLineBounds(s.currentPage);
    const slotLbl = formatBarisSpanText(div.startLine, div.endLine);
    const bStart = formatPageLineBoundary(s.currentPage, div.startLine, true);
    const bFinish = formatPageLineBoundary(s.currentPage, div.endLine, false);
    const qRef = getBoundaryRefForPageLine(s.currentPage, div.startLine, true);
    const isFullPage = div.startLine <= bounds.firstAyahLine && div.endLine >= bounds.totalLines;
    return {
      mode: s.mode,
      isCompleted: false,
      stepTitle: '3. SABAQ 1/4 HALAMAN',
      cue: targetNote,
      unitShort: formatSabqiUnitShort({
        mode: 'quarter_page',
        startPage: s.currentPage,
        startLine: div.startLine,
        endLine: div.endLine,
        subSlot: s.subSlot
      }),
      unitFull: `${targetPrefix}Halaman ${s.currentPage} · ${slotLbl}`,
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: s.currentPage,
      endPage: s.currentPage,
      startLine: div.startLine,
      endLine: div.endLine,
      subSlot: s.subSlot,
      isFullPage,
      segments: null,
      ayahCount: 0,
      startRef: { surah: qRef.s, ayah: qRef.a },
      approxPage: s.currentPage,
      nextState: () => {
        const next = { ...s };
        if (next.subSlot < 3) next.subSlot += 1;
        else if (next.currentPage < s.rangeEndPage) {
          next.subSlot = 0;
          next.currentPage += 1;
        } else {
          return finishTarget(next);
        }
        return next;
      }
    };
  }

  if (s.mode === 'half_page') {
    const isTop = s.subSlot === 0;
    const div = getPageDivisionLineRange(s.currentPage, 'half_page', s.subSlot);
    const halfLbl = `${isTop ? 'Atas' : 'Bawah'} (${formatBarisSpanText(div.startLine, div.endLine)})`;
    const bStart = formatPageLineBoundary(s.currentPage, div.startLine, true);
    const bFinish = formatPageLineBoundary(s.currentPage, div.endLine, false);
    const hRef = getBoundaryRefForPageLine(s.currentPage, div.startLine, true);
    return {
      mode: s.mode,
      isCompleted: false,
      stepTitle: '3. SABAQ 1/2 HALAMAN',
      cue: targetNote,
      unitShort: formatSabqiUnitShort({
        mode: 'half_page',
        startPage: s.currentPage,
        startLine: div.startLine,
        endLine: div.endLine,
        subSlot: s.subSlot
      }),
      unitFull: `${targetPrefix}Halaman ${s.currentPage} · ${halfLbl}`,
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: s.currentPage,
      endPage: s.currentPage,
      startLine: div.startLine,
      endLine: div.endLine,
      subSlot: s.subSlot,
      isFullPage: false,
      segments: null,
      ayahCount: 0,
      startRef: { surah: hRef.s, ayah: hRef.a },
      approxPage: s.currentPage,
      nextState: () => {
        const next = { ...s };
        if (next.subSlot === 0) next.subSlot = 1;
        else if (next.currentPage < s.rangeEndPage) {
          next.subSlot = 0;
          next.currentPage += 1;
        } else {
          return finishTarget(next);
        }
        return next;
      }
    };
  }

  if (s.mode === 'one_page') {
    const oBounds = getPageLineBounds(s.currentPage);
    const bStart = formatPageLineBoundary(s.currentPage, 1, true);
    const bFinish = formatPageLineBoundary(s.currentPage, oBounds.totalLines, false);
    const oRef = getBoundaryRefForPageLine(s.currentPage, 1, true);
    return {
      mode: s.mode,
      isCompleted: false,
      stepTitle: '3. SABAQ 1 HALAMAN',
      cue: targetNote,
      unitShort: formatSabqiUnitShort({ mode: 'one_page', startPage: s.currentPage }),
      unitFull: `${targetPrefix}Halaman ${s.currentPage}`,
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: s.currentPage,
      endPage: s.currentPage,
      startLine: 1,
      endLine: oBounds.totalLines,
      subSlot: 0,
      isFullPage: true,
      segments: null,
      ayahCount: 0,
      startRef: { surah: oRef.s, ayah: oRef.a },
      approxPage: s.currentPage,
      nextState: () => {
        if (s.currentPage >= s.rangeEndPage) return finishTarget(s);
        return { ...s, subSlot: 0, currentPage: s.currentPage + 1, sabaqCompleted: false };
      }
    };
  }

  if (s.mode === 'multi_page') {
    const count = s.pagesPerDay;
    const endPg = Math.min(s.rangeEndPage, s.currentPage + count - 1);
    const actualCount = endPg - s.currentPage + 1;
    const mEndBounds = getPageLineBounds(endPg);
    const label = formatSabqiUnitShort({ mode: 'multi_page', startPage: s.currentPage, endPage: endPg });
    const bStart = formatPageLineBoundary(s.currentPage, 1, true);
    const bFinish = formatPageLineBoundary(endPg, mEndBounds.totalLines, false);
    const mRef = getBoundaryRefForPageLine(s.currentPage, 1, true);
    return {
      mode: s.mode,
      isCompleted: false,
      stepTitle: `3. SABAQ (${actualCount} HALAMAN)`,
      cue: targetNote,
      unitShort: label,
      unitFull: `${targetPrefix}${label}`,
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: s.currentPage,
      endPage: endPg,
      startLine: 1,
      endLine: mEndBounds.totalLines,
      subSlot: 0,
      isFullPage: true,
      segments: null,
      ayahCount: 0,
      startRef: { surah: mRef.s, ayah: mRef.a },
      approxPage: s.currentPage,
      nextState: () => {
        if (endPg >= s.rangeEndPage) return finishTarget(s);
        return { ...s, subSlot: 0, currentPage: endPg + 1, sabaqCompleted: false };
      }
    };
  }

  let rem = s.ayahsPerDay;
  let curSNum = s.surahNum;
  let curAyah = s.startAyah;
  const segments = [];
  let totalAssigned = 0;
  let completedTarget = curSNum > s.targetEndSurahNum|| (curSNum === s.targetEndSurahNum && curAyah > s.targetEndAyah);

  while (rem > 0 && curSNum <= 114 && !completedTarget) {
    const surahObj = getSurahByNumber(curSNum);
    const targetAyahEnd = curSNum === s.targetEndSurahNum
      ? Math.min(surahObj.ayahs, s.targetEndAyah)
      : surahObj.ayahs;
    const avail = Math.max(0, targetAyahEnd - curAyah + 1);
    if (avail <= 0) { completedTarget = true; break; }
    const take = Math.min(rem, avail);
    const endAyah = curAyah + take - 1;
    segments.push({ surahNum: curSNum, surahName: surahObj.name, startAyah: curAyah, endAyah });
    totalAssigned += take;
    rem -= take;
    if (curSNum === s.targetEndSurahNum && endAyah >= s.targetEndAyah) {
      curAyah = s.targetEndAyah + 1;
      completedTarget = true;
      break;
    }
    if (endAyah < surahObj.ayahs) { curAyah = endAyah + 1; break; }
    curSNum += 1;
    curAyah = 1;
  }

  const completedAll = curSNum > 114;
  const nextSNum = completedAll ? 114 : (completedTarget ? s.targetEndSurahNum : curSNum);
  const nextAyah = completedAll
    ? 6
    : (completedTarget ? Math.min(getSurahByNumber(s.targetEndSurahNum).ayahs, s.targetEndAyah) : curAyah);
  const nextEstPage = completedAll
    ? 604
    : (completedTarget
        ? Math.min(s.rangeEndPage, Math.max(s.currentPage, estimatePageForSurahAyah(nextSNum, nextAyah)))
        : Math.max(s.currentPage, estimatePageForSurahAyah(nextSNum, nextAyah)));

  const segText = segments.map((seg) =>
    seg.startAyah === seg.endAyah
      ? `${seg.surahName} ${seg.surahNum}:${seg.startAyah}`
      : `${seg.surahName} ${seg.surahNum}:${seg.startAyah}–${seg.endAyah}`
  ).join(' + ');

  const segRecords = segments.map((seg) => ({
    surahNum: seg.surahNum,
    startAyah: seg.startAyah,
    endAyah: seg.endAyah
  }));
  const firstSeg = segments[0];
  const lastSeg = segments[segments.length - 1];
  const segStartPg = firstSeg ? estimatePageForSurahAyah(firstSeg.surahNum, firstSeg.startAyah) : s.currentPage;
  const segEndPg = lastSeg ? Math.max(segStartPg, estimatePageForSurahAyah(lastSeg.surahNum, lastSeg.endAyah)) : segStartPg;
  const unitShort = formatSabqiUnitShort({
    mode: 'ayah',
    startPage: segStartPg,
    endPage: segEndPg,
    segments: segRecords,
    ayahCount: totalAssigned
  });
  const bStart = firstSeg ? formatSurahAyahBoundary(firstSeg.surahNum, firstSeg.startAyah) : { primary: null, secondary: null };
  const bFinish = lastSeg ? formatSurahAyahBoundary(lastSeg.surahNum, lastSeg.endAyah) : { primary: null, secondary: null };

  return {
    mode: 'ayah',
    isCompleted: false,
    stepTitle: `3. SABAQ (${totalAssigned} AYAT/HARI)`,
    cue: targetNote,
    unitShort,
    unitFull: `${targetPrefix}${segText} (${totalAssigned} Ayat · ~Halaman ${s.currentPage})`,
    startText: bStart.primary,
    startSub: bStart.secondary,
    finishText: bFinish.primary,
    finishSub: bFinish.secondary,
    startPage: segStartPg,
    endPage: segEndPg,
    startLine: null,
    endLine: null,
    subSlot: 0,
    isFullPage: false,
    segments: segRecords,
    ayahCount: totalAssigned,
    startRef: firstSeg ? { surah: firstSeg.surahNum, ayah: firstSeg.startAyah } : null,
    approxPage: s.currentPage,
    nextState: () => ({
      ...s,
      surahNum: nextSNum,
      startAyah: nextAyah,
      currentPage: nextEstPage,
      sabaqCompleted: (completedTarget || completedAll) && fullMushafTarget,
      targetCompleted: (completedTarget || completedAll) && !fullMushafTarget
    })
  };
}

export function synthesizePreviousSabaqUnit(sabaqInput, minPageFloor = 1) {
  // [FIX-SYNTH-PREV-COMPLETED] Bersihkan sabaqCompleted & targetCompleted agar backfill Sabqi selalu menggambarkan unit sebenarnya.
  const s = normalizeSabaqState({ ...sabaqInput, sabaqCompleted: false, targetCompleted: false });

  if (s.mode === 'quarter_page') {
    const prev = { ...s };
    if (prev.subSlot > 0) prev.subSlot -= 1;
    else if (prev.currentPage > minPageFloor) { prev.currentPage -= 1; prev.subSlot = 3; }
    else return null;
    return prev;
  }

  if (s.mode === 'half_page') {
    const prev = { ...s };
    if (prev.subSlot > 0) prev.subSlot = 0;
    else if (prev.currentPage > minPageFloor) { prev.currentPage -= 1; prev.subSlot = 1; }
    else return null;
    return prev;
  }

  if (s.mode === 'one_page') {
    if (s.currentPage <= minPageFloor) return null;
    return { ...s, subSlot: 0, currentPage: s.currentPage - 1 };
  }

  if (s.mode === 'multi_page') {
    if (s.currentPage <= minPageFloor) return null;
    const prevStart = Math.max(minPageFloor, s.currentPage - s.pagesPerDay);
    const actualSpan = s.currentPage - prevStart;
    if (actualSpan <= 0) return null;
    return { ...s, subSlot: 0, currentPage: prevStart, pagesPerDay: actualSpan };
  }

  const tStartS = s.targetStartSurahNum || 1;
  const tStartA = s.targetStartAyah || 1;
  if (s.surahNum < tStartS || (s.surahNum === tStartS && s.startAyah <= tStartA)) return null;

  let rem = s.ayahsPerDay;
  let curSNum = s.surahNum;
  let curAyah = s.startAyah;
  let taken = 0;

  while (rem > 0) {
    if (curSNum === tStartS && curAyah <= tStartA) break;
    if (curSNum === tStartS) {
      const step = Math.min(rem, curAyah - tStartA);
      curAyah -= step;
      rem -= step;
      taken += step;
      break;
    } else if (curAyah > 1) {
      const step = Math.min(rem, curAyah - 1);
      curAyah -= step;
      rem -= step;
      taken += step;
    } else if (curSNum > 1) {
      curSNum -= 1;
      curAyah = getSurahByNumber(curSNum).ayahs;
      rem -= 1;
      taken += 1;
      if (curSNum === tStartS && curAyah < tStartA) return null;
    } else {
      break;
    }
  }

  if (taken <= 0) return null;
  const estPg = estimatePageForSurahAyah(curSNum, curAyah);
  if (estPg < minPageFloor) return null;
  return { ...s, surahNum: curSNum, startAyah: curAyah, ayahsPerDay: taken, currentPage: estPg };
}

export function stepAyahBack(sNum, aNum) {
  if (aNum > 1) return { s: sNum, a: aNum - 1 };
  if (sNum <= 1) return null;
  return { s: sNum - 1, a: getSurahByNumber(sNum - 1).ayahs };
}

export function formatAyahSpanLabel(from, to) {
  const f = getSurahByNumber(from.s);
  const t = getSurahByNumber(to.s);
  if (from.s === to.s) {
    return from.a === to.a ? `${f.name} ${from.s}:${from.a}` : `${f.name} ${from.s}:${from.a}–${to.a}`;
  }
  return `${f.name} ${from.s}:${from.a} → ${t.name} ${to.s}:${to.a}`;
}

export function getCustomPageRangePatch(startPage, endPage) {
  const start = Math.max(1, Math.min(604, Math.round(Number(startPage) || 1)));
  const end = Math.max(start, Math.min(604, Math.round(Number(endPage) || 604)));
  const startRef = getPageEdgeAyah(start, 'start');
  const endRef = getPageEdgeAyah(end, 'end');
  return {
    targetJuz: 0,
    rangeStartPage: start,
    rangeEndPage: end,
    currentPage: start,
    surahNum: startRef.s,
    startAyah: startRef.a,
    targetStartSurahNum: startRef.s,
    targetStartAyah: startRef.a,
    targetEndSurahNum: endRef.s,
    targetEndAyah: endRef.a,
    subSlot: 0,
    sabaqCompleted: false,
    targetCompleted: false
  };
}

export function computeModeSwitchPatch(cur, newMode) {
  const isTargetDone = Boolean(cur.targetCompleted) && !cur.sabaqCompleted;
  const patch = { mode: newMode, subSlot: 0, targetCompleted: isTargetDone };
  if (cur.sabaqCompleted) {
    patch.sabaqCompleted = true;
    if (newMode === 'ayah') {
      patch.surahNum = 114;
      patch.startAyah = 6;
      patch.currentPage = 604;
    }
    return patch;
  }
  if (isTargetDone) {
    if (newMode === 'ayah') {
      patch.surahNum = cur.targetEndSurahNum;
      patch.startAyah = cur.targetEndAyah;
    } else {
      patch.currentPage = cur.rangeEndPage;
    }
    return patch;
  }
  const slotsOf = (m) => (m === 'half_page' ? 2 : (m === 'quarter_page' ? 4 : 1));
  const curSlot = Number(cur.subSlot) || 0;
  const pageStyleNow = cur.mode !== 'ayah';
  const pageStyleNew = newMode !== 'ayah';

  if (pageStyleNow && pageStyleNew) {
    if (cur.mode === newMode) patch.subSlot = curSlot;
    else if (cur.mode === 'half_page' && newMode === 'quarter_page') patch.subSlot = Math.min(3, curSlot * 2);
    else if (cur.mode === 'quarter_page' && newMode === 'half_page') patch.subSlot = Math.min(1, Math.floor(curSlot / 2));
    return patch;
  }

  if (pageStyleNow && newMode === 'ayah') {
    const approxSurah = SURAHS_114.reduce((best, sObj) => (sObj.page <= cur.currentPage ? sObj : best), SURAHS_114[0]);
    patch.surahNum = approxSurah.n;
    const slots = slotsOf(cur.mode);
    const slotStartLine = slots > 1
      ? getPageDivisionLineRange(cur.currentPage, cur.mode, curSlot).startLine
      : 1;
    const exactPick = getMushafLineBoundaryAyah(cur.currentPage, slotStartLine, true);
    const isWithinTarget = (x) =>
      (x.s > cur.targetStartSurahNum || (x.s === cur.targetStartSurahNum && x.a >= cur.targetStartAyah))
      && (x.s < cur.targetEndSurahNum || (x.s === cur.targetEndSurahNum && x.a <= cur.targetEndAyah));
    if (exactPick && isWithinTarget(exactPick)) {
      patch.surahNum = exactPick.s;
      patch.startAyah = exactPick.a;
    } else {
      const frac = slots > 1 ? curSlot / slots : 0;
      const onPage = getAyahsOnPage(cur.currentPage);
      if (onPage.length) {
        const clamped = onPage.filter(isWithinTarget);
        const pool = clamped.length ? clamped : onPage;
        const pick = pool[Math.min(pool.length - 1, Math.round(frac * pool.length))];
        patch.surahNum = pick.s;
        patch.startAyah = pick.a;
      } else {
        let landing = approxSurah.ayahs;
        for (let a = 1; a <= approxSurah.ayahs; a++) {
          if (estimatePageForSurahAyah(approxSurah.n, a) >= cur.currentPage) { landing = a; break; }
        }
        patch.startAyah = landing;
      }
    }
    return patch;
  }

  if (cur.mode === 'ayah' && pageStyleNew) {
    const pg = Math.max(cur.rangeStartPage, Math.min(cur.rangeEndPage, estimatePageForSurahAyah(cur.surahNum, cur.startAyah)));
    patch.currentPage = pg;
    const slots = slotsOf(newMode);
    if (slots > 1) {
      const exactLine = findMushafAyahLine(pg, cur.surahNum, cur.startAyah, true);
      if (exactLine !== null) {
        let matchedSlot = 0;
        for (let sl = 0; sl < slots; sl += 1) {
          const div = getPageDivisionLineRange(pg, newMode, sl);
          if (exactLine <= div.endLine) { matchedSlot = sl; break; }
          matchedSlot = sl;
        }
        patch.subSlot = matchedSlot;
      } else {
        const onPage = getAyahsOnPage(pg);
        const idx = onPage.findIndex((x) => x.s === cur.surahNum && x.a === cur.startAyah);
        if (idx >= 0) patch.subSlot = Math.min(slots - 1, Math.floor(((idx + 0.5) / onPage.length) * slots));
      }
    }
  }
  return patch;
}

export function getPartialStartLine(ps) {
  if (!ps) return 1;
  const bounds = getPageLineBounds(ps.page || 1);
  if (hasFiniteNumber(ps.startLine)) return Math.max(1, Math.min(bounds.totalLines, Math.round(Number(ps.startLine))));
  if (ps.from && ps.from.s && ps.from.a) {
    const exactLine = findMushafAyahLine(ps.page, ps.from.s, ps.from.a, true);
    if (exactLine !== null) return exactLine;
    // [FIX-PARTIAL-STARTLINE-FALLBACK] Mirror getPartialEndLine saat quranMushafData belum termuat agar ayat tengah halaman tidak jatuh ke Baris 1.
    const onPg = getAyahsOnPage(ps.page);
    const idx = onPg.findIndex((x) => x.s === ps.from.s && x.a === ps.from.a);
    if (idx >= 0 && onPg.length > 0) {
      if (bounds.ayahNums && bounds.ayahNums.length) {
        const k = bounds.ayahNums.length;
        return bounds.ayahNums[Math.min(k - 1, Math.max(0, Math.floor((idx / onPg.length) * k)))];
      }
      return Math.max(1, Math.min(bounds.totalLines, Math.floor((idx / onPg.length) * bounds.totalLines) + 1));
    }
  }
  return bounds.firstAyahLine;
}

export function getPartialEndLine(ps) {
  if (!ps) return 8;
  const bounds = getPageLineBounds(ps.page || 1);
  if (hasFiniteNumber(ps.endLine)) return Math.max(1, Math.min(bounds.totalLines, Math.round(Number(ps.endLine))));
  if (ps.to && ps.to.s && ps.to.a) {
    const exactLine = findMushafAyahLine(ps.page, ps.to.s, ps.to.a, false);
    if (exactLine !== null) return exactLine;
    const onPg = getAyahsOnPage(ps.page);
    const idx = onPg.findIndex((x) => x.s === ps.to.s && x.a === ps.to.a);
    if (idx >= 0 && onPg.length > 0) {
      if (bounds.ayahNums && bounds.ayahNums.length) {
        const k = bounds.ayahNums.length;
        return bounds.ayahNums[Math.min(k - 1, Math.max(0, Math.ceil(((idx + 1) / onPg.length) * k) - 1))];
      }
      return Math.max(1, Math.min(bounds.totalLines, Math.ceil(((idx + 1) / onPg.length) * bounds.totalLines)));
    }
  }
  return bounds.totalLines;
}
