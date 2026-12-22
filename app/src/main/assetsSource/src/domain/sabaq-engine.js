import { QURAN_30_JUZ, getSurahByNumber, getCumulativeAyahIndex, MUSHAF_PAGE_START_CUM, getJuzNumberForSurahAyah, getSurahAyahFromCumIndex, estimatePageForSurahAyah, getAyahsOnPage, getPageEdgeAyah, getSabaqJuzPresetPatch } from '../data/mushaf.js';
import { getStaticPageLineBounds, getRealPageAyahLineBounds, areLinesContiguousOnPage, getStaticLineBoundaryAyah, findStaticAyahLine, toGlobalLineIndex, fromGlobalLineIndex } from '../data/mushaf-line-map.js';
import {
  isPlainObject,
  createDefaultFromSchema,
  normalizeFromSchema
} from '../lib/schema-core.js';
import { normalizeLang } from '../i18n/index.js';
import {
  hasFiniteNumber,
  mergeCumRanges,
  areGlobalLinesContiguous,
  inferLineUnitMode,
  getUnitCoveredLineRanges,
  getMergedCoveredLineRangesForUnits,
  getMergedCoveredAyahRangesForUnits,
  normalizeMemorizedUnit,
  normalizeMemorizedUnits
} from './interval-math.js';

/**
 * ============================================================================
 * 3. MESIN SABAQ, TARGET RENTANG & PEMBENTUK BATAS (HAL. 1-604)
 * ============================================================================
 */

export const SABAQ_MODES = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];

export const TARGET_RANGE_SCHEMA = {
  type: 'object',
  unknownKeys: 'reject',
  required: ['startPage', 'endPage'],
  fields: {
    targetJuz: { type: 'int', min: 0, max: 30, default: 0 },
    startPage: { type: 'int', min: 1, max: 604, default: 1 },
    endPage: {
      type: 'int',
      min: (obj) => (hasFiniteNumber(obj.startPage) ? Math.max(1, Math.min(604, Math.round(Number(obj.startPage)))) : 1),
      max: 604,
      default: 604
    },
    startSurah: { type: 'int', min: 1, max: 114, default: 1 },
    startAyah: {
      type: 'int',
      min: 1,
      max: (obj) => {
        const s = hasFiniteNumber(obj.startSurah) ? Math.max(1, Math.min(114, Math.round(Number(obj.startSurah)))) : 1;
        return getSurahByNumber(s).ayahs;
      },
      default: 1
    },
    endSurah: { type: 'int', min: 1, max: 114, default: 114 },
    endAyah: {
      type: 'int',
      min: 1,
      max: (obj) => {
        const s = hasFiniteNumber(obj.endSurah) ? Math.max(1, Math.min(114, Math.round(Number(obj.endSurah)))) : 114;
        return getSurahByNumber(s).ayahs;
      },
      default: 6
    }
  },
  customNormalize: (raw) => {
    const src = isPlainObject(raw) ? raw : {};
    const toFiniteNum = (v) => (hasFiniteNumber(v) ? Number(v) : null);
    const isPosNum = (v) => {
      const n = toFiniteNum(v);
      return n !== null && n >= 1;
    };
    const cmpAyah = (s1, a1, s2, a2) => (s1 < s2 || (s1 === s2 && a1 < a2) ? -1 : (s1 > s2 || (s1 === s2 && a1 > a2) ? 1 : 0));

    const hasExplicitRS = isPosNum(src.startPage);
    const hasExplicitRE = isPosNum(src.endPage);
    const hasExplicitTS = isPosNum(src.startSurah);
    const hasExplicitTE = isPosNum(src.endSurah);

    let startSurah = hasExplicitTS ? Math.max(1, Math.min(114, Math.round(toFiniteNum(src.startSurah)))) : 1;
    let startAyah = 1;
    if (hasExplicitTS) {
      const rawSA = toFiniteNum(src.startAyah);
      const maxSA = getSurahByNumber(startSurah).ayahs;
      startAyah = Math.max(1, Math.min(maxSA, (rawSA !== null && rawSA >= 1) ? Math.round(rawSA) : 1));
    }

    let endSurah = hasExplicitTE ? Math.max(1, Math.min(114, Math.round(toFiniteNum(src.endSurah)))) : 114;
    let endAyah = 6;
    if (hasExplicitTE) {
      const rawEA = toFiniteNum(src.endAyah);
      const maxEA = getSurahByNumber(endSurah).ayahs;
      endAyah = Math.max(1, Math.min(maxEA, (rawEA !== null && rawEA >= 1) ? Math.round(rawEA) : maxEA));
    }

    const inferredRS = (!hasExplicitRS && hasExplicitTS)
      ? estimatePageForSurahAyah(startSurah, startAyah)
      : (hasExplicitRS ? toFiniteNum(src.startPage) : 1);
    const startPage = Math.max(1, Math.min(604, Math.round(inferredRS)));
    const inferredRE = (!hasExplicitRE && hasExplicitTE)
      ? estimatePageForSurahAyah(endSurah, endAyah)
      : (hasExplicitRE ? toFiniteNum(src.endPage) : 604);
    const endPage = Math.max(startPage, Math.min(604, Math.round(inferredRE)));

    if (!hasExplicitTS) {
      const edgeS = getPageEdgeAyah(startPage, 'start');
      startSurah = edgeS.s;
      startAyah = edgeS.a;
    }
    if (!hasExplicitTE) {
      const edgeE = getPageEdgeAyah(endPage, 'end');
      endSurah = edgeE.s;
      endAyah = edgeE.a;
    }
    if (cmpAyah(startSurah, startAyah, endSurah, endAyah) > 0) {
      startSurah = endSurah;
      startAyah = endAyah;
    }

    const targetJuz = Math.max(0, Math.min(30, Math.round(toFiniteNum(src.targetJuz) || 0)));
    return { targetJuz, startPage, endPage, startSurah, startAyah, endSurah, endAyah };
  },
  validate: (val, path, errors, ctx) => {
    const isEn = Boolean(ctx && ctx.lang === 'en');
    const validSurah = (s) => typeof s === 'number' && Number.isInteger(s) && s >= 1 && s <= 114;
    if (validSurah(val.startSurah) && validSurah(val.endSurah)) {
      const sA = typeof val.startAyah === 'number' && Number.isInteger(val.startAyah) ? val.startAyah : 1;
      const eA = typeof val.endAyah === 'number' && Number.isInteger(val.endAyah) ? val.endAyah : getSurahByNumber(val.endSurah).ayahs;
      if (sA >= 1 && sA <= getSurahByNumber(val.startSurah).ayahs
          && eA >= 1 && eA <= getSurahByNumber(val.endSurah).ayahs
          && getCumulativeAyahIndex(val.startSurah, sA) > getCumulativeAyahIndex(val.endSurah, eA)) {
        errors.push(isEn
          ? `${path}: start ayah exceeds end ayah.`
          : `${path}: batas awal ayat melebihi batas akhir ayat.`);
      }
    }
  }
};

export const TARGET_CONFIG_SCHEMA = {
  type: 'object',
  fields: {
    sabaqMode: {
      type: 'enum',
      values: SABAQ_MODES,
      default: 'half_page',
      customNormalize: (raw, ctx) => {
        const src = (ctx && ctx.rawParent) || {};
        const modeVal = raw !== undefined ? raw : src.mode;
        return SABAQ_MODES.includes(modeVal) ? modeVal : 'half_page';
      }
    },
    targetRange: {
      ...TARGET_RANGE_SCHEMA,
      customNormalize: (raw, ctx) => {
        const src = (ctx && ctx.rawParent) || {};
        return TARGET_RANGE_SCHEMA.customNormalize(raw ? raw : src);
      }
    },
    pagesPerDay: { type: 'int', min: 1, max: 20, fallbackIfZero: true, default: 2 },
    ayahsPerDay: { type: 'int', min: 1, max: 150, fallbackIfZero: true, default: 10 },
    sundayNewSabaq: { type: 'boolean', default: false }
  }
};

export function getDefaultTargetRange() {
  return createDefaultFromSchema(TARGET_RANGE_SCHEMA);
}

export function getDefaultTargetConfig() {
  return createDefaultFromSchema(TARGET_CONFIG_SCHEMA);
}

export function normalizeTargetRange(raw) {
  return normalizeFromSchema(TARGET_RANGE_SCHEMA, raw);
}

export function normalizeTargetConfig(raw) {
  return normalizeFromSchema(TARGET_CONFIG_SCHEMA, raw);
}

export function getTargetRangeFromJuzPreset(juzNumber) {
  const patch = getSabaqJuzPresetPatch(juzNumber);
  return normalizeTargetRange({
    targetJuz: patch.targetJuz,
    startPage: patch.rangeStartPage,
    endPage: patch.rangeEndPage,
    startSurah: patch.targetStartSurahNum,
    startAyah: patch.targetStartAyah,
    endSurah: patch.targetEndSurahNum,
    endAyah: patch.targetEndAyah
  });
}

export function getCustomPageRangePatch(startPage, endPage) {
  const start = Math.max(1, Math.min(604, Math.round(Number(startPage) || 1)));
  const end = Math.max(start, Math.min(604, Math.round(Number(endPage) || 604)));
  const startRef = getPageEdgeAyah(start, 'start');
  const endRef = getPageEdgeAyah(end, 'end');
  return {
    targetRange: {
      targetJuz: 0,
      startPage: start,
      endPage: end,
      startSurah: startRef.s,
      startAyah: startRef.a,
      endSurah: endRef.s,
      endAyah: endRef.a
    }
  };
}

export function getSabaqTargetSummary(stateOrConfig, langOverride = null) {
  const lang = normalizeLang(langOverride || (stateOrConfig && stateOrConfig.language));
  const isEn = lang === 'en';
  const cfg = normalizeTargetConfig(stateOrConfig);
  const tr = cfg.targetRange;
  if (tr.targetJuz > 0) {
    const juz = QURAN_30_JUZ.find((entry) => entry.juz === tr.targetJuz);
    if (juz) {
      return isEn
        ? `Juz ${juz.juz} · Start ${juz.start} · Page ${tr.startPage} → Finish ${juz.end} · Page ${tr.endPage}`
        : `Juz ${juz.juz} · Mulai ${juz.start} · Halaman ${tr.startPage} → Selesai ${juz.end} · Halaman ${tr.endPage}`;
    }
  }
  if (cfg.sabaqMode === 'ayah') {
    const startName = getSurahByNumber(tr.startSurah).name;
    const endName = getSurahByNumber(tr.endSurah).name;
    return isEn
      ? `Ayah target · Start ${startName} ${tr.startSurah}:${tr.startAyah} → Finish ${endName} ${tr.endSurah}:${tr.endAyah}`
      : `Target ayat · Mulai ${startName} ${tr.startSurah}:${tr.startAyah} → Selesai ${endName} ${tr.endSurah}:${tr.endAyah}`;
  }
  if (tr.startPage === 1 && tr.endPage === 604) {
    return isEn
      ? 'Whole mushaf · Al-Fatihah 1:1 to An-Nas 114:6 · Pages 1–604'
      : 'Seluruh mushaf · Al-Fatihah 1:1 sampai An-Nas 114:6 · Halaman 1–604';
  }
  return isEn
    ? `Custom range · Pages ${tr.startPage}–${tr.endPage}`
    : `Rentang pilihan · Halaman ${tr.startPage}–${tr.endPage}`;
}

export function getSabaqTargetNote(stateOrConfig, langOverride = null) {
  const lang = normalizeLang(langOverride || (stateOrConfig && stateOrConfig.language));
  const pgShort = lang === 'en' ? 'Pg.' : 'Hal.';
  const cfg = normalizeTargetConfig(stateOrConfig);
  const tr = cfg.targetRange;
  if (tr.targetJuz > 0) return `Target · Juz ${tr.targetJuz} (${pgShort} ${tr.startPage}–${tr.endPage})`;
  if (cfg.sabaqMode === 'ayah'
      && (tr.startSurah !== 1 || tr.startAyah !== 1 || tr.endSurah !== 114 || tr.endAyah !== 6)) {
    const startName = getSurahByNumber(tr.startSurah).name;
    const endName = getSurahByNumber(tr.endSurah).name;
    return `Target · ${startName} ${tr.startSurah}:${tr.startAyah} → ${endName} ${tr.endSurah}:${tr.endAyah}`;
  }
  if (tr.startPage !== 1 || tr.endPage !== 604) {
    return `Target · ${pgShort} ${tr.startPage}–${tr.endPage}`;
  }
  return '';
}

// [FIX-PG1-PG2-8LINES] Halaman 1 dan 2 pada Mushaf Madinah hanya berisi 8 baris (termasuk judul surah & Basmallah):
// Hal. 1: baris 1 judul Surah, baris 2..8 ayat Al-Fatihah; Hal. 2: baris 1 judul Surah, baris 2 Basmallah, baris 3..8 ayat 2:1..2:5.
export function getPageLineBounds(page) {
  return getStaticPageLineBounds(page);
}

export function getPageDivisionLineRange(page, mode, slot = 0) {
  const bounds = getPageLineBounds(page);
  if (mode === 'quarter_page') {
    const sIdx = Math.max(0, Math.min(3, Math.round(Number(slot) || 0)));
    if (bounds.ayahNums && bounds.ayahNums.length >= 4) {
      const k = bounds.ayahNums.length;
      const i1 = Math.ceil((sIdx * k) / 4);
      const i2 = Math.max(i1, Math.ceil(((sIdx + 1) * k) / 4) - 1);
      return { startLine: bounds.ayahNums[i1], endLine: bounds.ayahNums[Math.min(k - 1, i2)] };
    }
    return { startLine: [1, 5, 9, 13][sIdx], endLine: [4, 8, 12, 15][sIdx] };
  }
  if (mode === 'half_page') {
    const isTop = Number(slot) === 0;
    if (bounds.ayahNums && bounds.ayahNums.length >= 2) {
      const k = bounds.ayahNums.length;
      const mid = Math.ceil(k / 2);
      return isTop
        ? { startLine: bounds.ayahNums[0], endLine: bounds.ayahNums[mid - 1] }
        : { startLine: bounds.ayahNums[mid], endLine: bounds.ayahNums[k - 1] };
    }
    return isTop ? { startLine: 1, endLine: 8 } : { startLine: 9, endLine: 15 };
  }
  return { startLine: 1, endLine: bounds.totalLines };
}

export function formatBarisSpanText(startLine, endLine, lang = 'id') {
  if (lang === 'en') {
    return startLine === endLine ? `Line ${startLine}` : `Lines ${startLine}–${endLine}`;
  }
  return startLine === endLine ? `Baris ${startLine}` : `Baris ${startLine}–${endLine}`;
}

export function resolveMushafLineRangeForPage(pg, startLine, endLine) {
  const bounds = getStaticPageLineBounds(pg);
  const totalLines = bounds.totalLines;
  const sRaw = Math.max(1, Math.round(Number(startLine) || 1));
  const eRaw = Math.max(sRaw, Math.round(Number(endLine) || totalLines));
  if (!bounds.ayahNums || !bounds.ayahNums.length) {
    return { startActual: Math.min(totalLines, sRaw), endActual: Math.min(totalLines, eRaw) };
  }
  const ayahNums = bounds.ayahNums;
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
  const resolved = resolveMushafLineRangeForPage(pg, ln, ln);
  const targetN = isStart ? resolved.startActual : resolved.endActual;
  return getStaticLineBoundaryAyah(pg, targetN, isStart);
}

export function findMushafAyahLine(pg, surahNum, ayahNum, isStart = true) {
  return findStaticAyahLine(pg, surahNum, ayahNum, isStart);
}

export function getBoundaryRefForPageLine(page, line, isStart = true) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const bounds = getStaticPageLineBounds(pg);
  const ln = Math.max(1, Math.min(bounds.totalLines, Math.round(Number(line) || (isStart ? 1 : bounds.totalLines))));
  const resolved = resolveMushafLineRangeForPage(pg, ln, ln);
  const targetN = isStart ? resolved.startActual : resolved.endActual;
  const picked = getStaticLineBoundaryAyah(pg, targetN, isStart) || getPageEdgeAyah(pg, isStart ? 'start' : 'end');
  return { s: Number(picked.s), a: Number(picked.a), page: pg, line: ln };
}

export function formatPageLineBoundary(page, line, isStart = true, lang = 'id') {
  const ref = getBoundaryRefForPageLine(page, line, isStart);
  const surahName = getSurahByNumber(ref.s).name;
  const juzNum = getJuzNumberForSurahAyah(ref.s, ref.a);
  return {
    primary: lang === 'en' ? `Pg. ${ref.page} Line ${ref.line}` : `Hal. ${ref.page} Baris ${ref.line}`,
    secondary: `Juz ${juzNum} · ${surahName} ${ref.a}`
  };
}

export function formatSurahAyahBoundary(surahNum, ayahNum, lang = 'id') {
  const sObj = getSurahByNumber(surahNum);
  const aNum = Math.max(1, Math.min(sObj.ayahs, Math.round(Number(ayahNum) || 1)));
  const estPg = estimatePageForSurahAyah(sObj.n, aNum);
  const juzNum = getJuzNumberForSurahAyah(sObj.n, aNum);
  return {
    primary: `${sObj.name} ${sObj.n}:${aNum}`,
    secondary: `Juz ${juzNum} · ${lang === 'en' ? 'Pg.' : 'Hal.'} ${estPg}`
  };
}

export function buildLineGroupSpans(fullPages, partialSpans, lang = 'id') {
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
      const realBounds = getRealPageAyahLineBounds(p);
      const sLn = getPartialStartLine(ps);
      const eLn = Math.max(sLn, getPartialEndLine(ps));
      segs.push({
        page: p,
        startLine: sLn,
        endLine: eLn,
        isFullStart: sLn <= realBounds.firstAyahLine,
        isFullEnd: eLn >= realBounds.lastAyahLine,
        ayahPartial: null
      });
    }
  });

  if (!segs.length) return [];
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
        canMerge = areLinesContiguousOnPage(seg.page, prev.endLine, seg.startLine);
      }
    } else if (seg.page === prev.page + 1) {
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

  return groups.map((grp) => {
    const first = grp.first;
    const last = grp.last;
    const bStart = formatPageLineBoundary(first.page, first.startLine, true, lang);
    const bFinish = formatPageLineBoundary(last.page, last.endLine, false, lang);
    let startRef;
    if (first.ayahPartial && first.ayahPartial.from) {
      const fs = Number(first.ayahPartial.from.s);
      const fa = Number(first.ayahPartial.from.a);
      startRef = { surah: fs, ayah: fa };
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
}

export function getPageLineCumRange(startPage, startLine, endPage, endLine) {
  const p1 = Math.max(1, Math.min(604, Math.round(Number(startPage) || 1)));
  const p2 = Math.max(p1, Math.min(604, Math.round(Number(endPage) || p1)));
  const b1Bounds = getStaticPageLineBounds(p1);
  const b2Bounds = getStaticPageLineBounds(p2);
  const l1 = Math.max(1, Math.min(b1Bounds.totalLines, Math.round(Number(startLine) || 1)));
  const l2 = Math.max(1, Math.min(b2Bounds.totalLines, Math.round(Number(endLine) || b2Bounds.totalLines)));
  const b1 = getMushafLineBoundaryAyah(p1, l1, true);
  const b2 = getMushafLineBoundaryAyah(p2, l2, false);
  if (b1 && b2) {
    const startCum = getCumulativeAyahIndex(b1.s, b1.a);
    const endCum = getCumulativeAyahIndex(b2.s, b2.a);
    return startCum <= endCum ? [{ startCum, endCum }] : [];
  }
  return [];
}


export function getPartialSpanCumRanges(ps) {
  if (!ps) return [];
  if (ps.from && ps.to && ps.from.s && ps.from.a && ps.to.s && ps.to.a) {
    const startCum = getCumulativeAyahIndex(ps.from.s, ps.from.a);
    const endCum = getCumulativeAyahIndex(ps.to.s, ps.to.a);
    return startCum <= endCum ? [{ startCum, endCum }] : [];
  }
  return getPageLineCumRange(ps.page, getPartialStartLine(ps), ps.page, getPartialEndLine(ps));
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
  return { lineRanges, ayahCumRanges: mergeCumRanges(ayahCumRanges) };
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

export function createLinePartialSpan(page, startLine, endLine, lang = 'id') {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const bounds = getPageLineBounds(pg);
  const sLn = Math.max(1, Math.min(bounds.totalLines, Math.round(Number(startLine) || bounds.firstAyahLine)));
  const eLn = Math.max(sLn, Math.min(bounds.totalLines, Math.round(Number(endLine) || sLn)));
  return {
    page: pg,
    startLine: sLn,
    endLine: eLn,
    from: null,
    to: null,
    label: formatBarisSpanText(sLn, eLn, lang)
  };
}

export function createAyahPartialSpan(page, from, to) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const fS = Math.max(1, Math.min(114, Math.round(Number(from && from.s) || 1)));
  const fA = Math.max(1, Math.min(getSurahByNumber(fS).ayahs, Math.round(Number(from && from.a) || 1)));
  const tS = Math.max(1, Math.min(114, Math.round(Number(to && to.s) || fS)));
  const tA = Math.max(1, Math.min(getSurahByNumber(tS).ayahs, Math.round(Number(to && to.a) || fA)));
  const normFrom = { s: fS, a: fA };
  const normTo = { s: tS, a: tA };
  return {
    page: pg,
    startLine: null,
    endLine: null,
    from: normFrom,
    to: normTo,
    label: formatAyahSpanLabel(normFrom, normTo)
  };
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
  return out;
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

export function getPartialStartLine(ps) {
  if (!ps) return 1;
  const bounds = getStaticPageLineBounds(ps.page || 1);
  if (hasFiniteNumber(ps.startLine)) return Math.max(1, Math.min(bounds.totalLines, Math.round(Number(ps.startLine))));
  if (ps.from && ps.from.s && ps.from.a) {
    const exactLine = findStaticAyahLine(ps.page, ps.from.s, ps.from.a, true);
    if (exactLine !== null) return exactLine;
  }
  return bounds.firstAyahLine;
}

export function getPartialEndLine(ps) {
  if (!ps) return 8;
  const bounds = getStaticPageLineBounds(ps.page || 1);
  if (hasFiniteNumber(ps.endLine)) return Math.max(1, Math.min(bounds.totalLines, Math.round(Number(ps.endLine))));
  if (ps.to && ps.to.s && ps.to.a) {
    const exactLine = findStaticAyahLine(ps.page, ps.to.s, ps.to.a, false);
    if (exactLine !== null) return exactLine;
  }
  return bounds.totalLines;
}


export function nextAyahLineAfter(lineIdx, maxLineIdx) {
  let nxt = lineIdx + 1;
  if (nxt > maxLineIdx) return null;
  const p = fromGlobalLineIndex(nxt);
  const bounds = getPageLineBounds(p.page);
  if (p.line < bounds.firstAyahLine) {
    nxt = toGlobalLineIndex(p.page, bounds.firstAyahLine);
    if (nxt > maxLineIdx) return null;
  }
  return nxt;
}

export function splitCumRangeToSegments(startCum, endCum) {
  const sC = Math.max(0, Math.min(6235, Math.floor(Number(startCum) || 0)));
  const eC = Math.max(sC, Math.min(6235, Math.floor(Number(endCum) || sC)));
  const firstRef = getSurahAyahFromCumIndex(sC);
  const lastRef = getSurahAyahFromCumIndex(eC);
  const segs = [];
  for (let sNum = firstRef.s; sNum <= lastRef.s; sNum += 1) {
    const maxA = getSurahByNumber(sNum).ayahs;
    const sA = sNum === firstRef.s ? firstRef.a : 1;
    const eA = sNum === lastRef.s ? lastRef.a : maxA;
    segs.push({ surahNum: sNum, startAyah: sA, endAyah: eA });
  }
  return segs;
}

export function formatMemorizedUnitShort(unit, includeCount = true, lang = 'id') {
  const isEn = lang === 'en';
  if (!unit || typeof unit !== 'object') return '';
  if (unit.kind === 'ayah') {
    const segs = splitCumRangeToSegments(unit.startCum, unit.endCum);
    const segText = segs.map((seg) => {
      const sObj = getSurahByNumber(seg.surahNum);
      return seg.startAyah === seg.endAyah
        ? `${sObj.name} ${seg.surahNum}:${seg.startAyah}`
        : `${sObj.name} ${seg.surahNum}:${seg.startAyah}–${seg.endAyah}`;
    }).join(' + ');
    if (!includeCount) return segText;
    const total = Math.max(1, (unit.endCum - unit.startCum) + 1);
    return isEn
      ? `${segText} (${total} ${total === 1 ? 'Ayah' : 'Ayahs'})`
      : `${segText} (${total} Ayat)`;
  }
  if (unit.kind === 'line') {
    const p1L1 = fromGlobalLineIndex(unit.startLineIdx);
    const p2L2 = fromGlobalLineIndex(unit.endLineIdx);
    const startPage = p1L1.page;
    const endPage = p2L2.page;
    const uMode = unit.unitMode || (endPage > startPage ? 'multi_page' : 'one_page');
    if (uMode === 'multi_page' || endPage > startPage) {
      if (isEn) {
        return startPage === endPage ? `Page ${startPage}` : `Pages ${startPage}–${endPage}`;
      }
      return startPage === endPage ? `Halaman ${startPage}` : `Halaman ${startPage}–${endPage}`;
    }
    const bounds = getPageLineBounds(startPage);
    if (uMode === 'one_page' && p1L1.line <= bounds.firstAyahLine && p2L2.line >= bounds.totalLines) {
      return isEn ? `Page ${startPage}` : `Halaman ${startPage}`;
    }
    const lineSpan = formatBarisSpanText(p1L1.line, p2L2.line, lang);
    if (uMode === 'half_page') {
      const half0 = getPageDivisionLineRange(startPage, 'half_page', 0);
      const half1 = getPageDivisionLineRange(startPage, 'half_page', 1);
      if (p1L1.line <= half0.startLine && p2L2.line === half0.endLine) {
        return isEn
          ? `Page ${startPage} Top (${lineSpan})`
          : `Halaman ${startPage} Atas (${lineSpan})`;
      }
      if (p1L1.line === half1.startLine && p2L2.line >= half1.endLine) {
        return isEn
          ? `Page ${startPage} Bottom (${lineSpan})`
          : `Halaman ${startPage} Bawah (${lineSpan})`;
      }
    }
    return isEn ? `Page ${startPage} (${lineSpan})` : `Halaman ${startPage} (${lineSpan})`;
  }
  return '';
}


export function deriveActiveFrontier(stateOrConfig) {
  const cfg = normalizeTargetConfig(stateOrConfig);
  const tr = cfg.targetRange;
  const mode = cfg.sabaqMode;
  const fullMushafTarget = tr.startPage === 1 && tr.endPage === 604;
  const src = (stateOrConfig && typeof stateOrConfig === 'object') ? stateOrConfig : {};
  const tStartCum = getCumulativeAyahIndex(tr.startSurah, tr.startAyah);
  const tEndCum = getCumulativeAyahIndex(tr.endSurah, tr.endAyah);
  const rangeStartLineIdx = toGlobalLineIndex(tr.startPage, getPageLineBounds(tr.startPage).firstAyahLine);
  const rangeEndLineIdx = toGlobalLineIndex(tr.endPage, getPageLineBounds(tr.endPage).totalLines);

  const mapPageLineToFrontier = (pg, line) => {
    let subSlot = 0;
    if (mode === 'quarter_page') {
      subSlot = [0, 1, 2, 3].find((sl) => line <= getPageDivisionLineRange(pg, 'quarter_page', sl).endLine) ?? 3;
    } else if (mode === 'half_page') {
      subSlot = line <= getPageDivisionLineRange(pg, 'half_page', 0).endLine ? 0 : 1;
    }
    const rawRef = getStaticLineBoundaryAyah(pg, line, true) || getPageEdgeAyah(pg, 'start');
    let rawCum = getCumulativeAyahIndex(rawRef.s, rawRef.a);
    rawCum = Math.max(tStartCum, Math.min(tEndCum, rawCum));
    const clampedRef = getSurahAyahFromCumIndex(rawCum);
    return {
      mode,
      targetRange: tr,
      currentPage: pg,
      subSlot,
      surahNum: clampedRef.s,
      startAyah: clampedRef.a,
      pagesPerDay: cfg.pagesPerDay,
      ayahsPerDay: cfg.ayahsPerDay,
      sundayNewSabaq: cfg.sundayNewSabaq,
      sabaqCompleted: false,
      targetCompleted: false,
      language: normalizeLang(src.language)
    };
  };

  if (src.hifzEnabled === false) {
    const rc = src.readingCursor;
    if (rc && typeof rc === 'object' && rc.completed) {
      return {
        mode,
        targetRange: tr,
        currentPage: tr.endPage,
        subSlot: 0,
        surahNum: tr.endSurah,
        startAyah: tr.endAyah,
        pagesPerDay: cfg.pagesPerDay,
        ayahsPerDay: cfg.ayahsPerDay,
        sundayNewSabaq: cfg.sundayNewSabaq,
        sabaqCompleted: fullMushafTarget,
        targetCompleted: !fullMushafTarget
      };
    }
    if (rc && typeof rc === 'object' && rc.kind === 'ayah' && hasFiniteNumber(rc.pos)) {
      const c = Math.max(tStartCum, Math.min(tEndCum, Math.round(Number(rc.pos))));
      const ref = getSurahAyahFromCumIndex(c);
      const pg = Math.max(tr.startPage, Math.min(tr.endPage, estimatePageForSurahAyah(ref.s, ref.a)));
      if (mode === 'ayah') {
        return {
          mode,
          targetRange: tr,
          currentPage: pg,
          subSlot: 0,
          surahNum: ref.s,
          startAyah: ref.a,
          pagesPerDay: cfg.pagesPerDay,
          ayahsPerDay: cfg.ayahsPerDay,
          sundayNewSabaq: cfg.sundayNewSabaq,
          sabaqCompleted: false,
          targetCompleted: false
        };
      }
      const exactLine = findStaticAyahLine(pg, ref.s, ref.a, true) || getPageLineBounds(pg).firstAyahLine;
      return mapPageLineToFrontier(pg, exactLine);
    }
    if (rc && typeof rc === 'object' && rc.kind === 'line' && hasFiniteNumber(rc.pos)) {
      const clampedLineIdx = Math.max(rangeStartLineIdx, Math.min(rangeEndLineIdx, Math.round(Number(rc.pos))));
      const pL = fromGlobalLineIndex(clampedLineIdx);
      const b = getPageLineBounds(pL.page);
      const safeLine = Math.max(b.firstAyahLine, pL.line);
      return mapPageLineToFrontier(pL.page, safeLine);
    }
    return {
      mode,
      targetRange: tr,
      currentPage: tr.startPage,
      subSlot: 0,
      surahNum: tr.startSurah,
      startAyah: tr.startAyah,
      pagesPerDay: cfg.pagesPerDay,
      ayahsPerDay: cfg.ayahsPerDay,
      sundayNewSabaq: cfg.sundayNewSabaq,
      sabaqCompleted: false,
      targetCompleted: false
    };
  }

  const units = Array.isArray(src.memorizedUnits) ? src.memorizedUnits : [];
  if (mode === 'ayah') {
    const merged = getMergedCoveredAyahRangesForUnits(units, tStartCum, tEndCum);
    if (merged.length === 1 && merged[0][0] <= tStartCum && merged[0][1] >= tEndCum) {
      return {
        mode,
        targetRange: tr,
        currentPage: tr.endPage,
        subSlot: 0,
        surahNum: tr.endSurah,
        startAyah: tr.endAyah,
        pagesPerDay: cfg.pagesPerDay,
        ayahsPerDay: cfg.ayahsPerDay,
        sundayNewSabaq: cfg.sundayNewSabaq,
        sabaqCompleted: fullMushafTarget,
        targetCompleted: !fullMushafTarget
      };
    }
    let nextCum = tStartCum;
    if (merged.length > 0) {
      const last = merged[merged.length - 1];
      if (last[1] < tEndCum) nextCum = last[1] + 1;
      else nextCum = merged[0][0] > tStartCum ? tStartCum : merged[0][1] + 1;
    }
    nextCum = Math.max(tStartCum, Math.min(tEndCum, nextCum));
    const ref = getSurahAyahFromCumIndex(nextCum);
    const pg = Math.max(tr.startPage, Math.min(tr.endPage, estimatePageForSurahAyah(ref.s, ref.a)));
    return {
      mode,
      targetRange: tr,
      currentPage: pg,
      subSlot: 0,
      surahNum: ref.s,
      startAyah: ref.a,
      pagesPerDay: cfg.pagesPerDay,
      ayahsPerDay: cfg.ayahsPerDay,
      sundayNewSabaq: cfg.sundayNewSabaq,
      sabaqCompleted: false,
      targetCompleted: false
    };
  }

  const mergedLines = getMergedCoveredLineRangesForUnits(units, tr.startPage, tr.endPage);
  if (mergedLines.length === 1 && mergedLines[0][0] <= rangeStartLineIdx && mergedLines[0][1] >= rangeEndLineIdx) {
    return {
      mode,
      targetRange: tr,
      currentPage: tr.endPage,
      subSlot: 0,
      surahNum: tr.endSurah,
      startAyah: tr.endAyah,
      pagesPerDay: cfg.pagesPerDay,
      ayahsPerDay: cfg.ayahsPerDay,
      sundayNewSabaq: cfg.sundayNewSabaq,
      sabaqCompleted: fullMushafTarget,
      targetCompleted: !fullMushafTarget
    };
  }
  let nextLineIdx = rangeStartLineIdx;
  if (mergedLines.length > 0) {
    const last = mergedLines[mergedLines.length - 1];
    const afterLast = nextAyahLineAfter(last[1], rangeEndLineIdx);
    if (afterLast !== null) nextLineIdx = afterLast;
    else nextLineIdx = mergedLines[0][0] > rangeStartLineIdx ? rangeStartLineIdx : (nextAyahLineAfter(mergedLines[0][1], rangeEndLineIdx) ?? rangeStartLineIdx);
  }
  const pos = fromGlobalLineIndex(nextLineIdx);
  return mapPageLineToFrontier(pos.page, pos.line);
}

export function getSabaqHighlight(frontierOrState) {
  const s = (frontierOrState && frontierOrState.currentPage !== undefined && frontierOrState.targetRange)
    ? frontierOrState
    : deriveActiveFrontier(frontierOrState);
  const tr = s.targetRange;
  if (s.sabaqCompleted || s.targetCompleted) return { lineRanges: [], ayahCumRanges: [] };
  if (s.mode === 'quarter_page' || s.mode === 'half_page') {
    const div = getPageDivisionLineRange(s.currentPage, s.mode, s.subSlot);
    return {
      lineRanges: [{ page: s.currentPage, startLine: div.startLine, endLine: div.endLine }],
      ayahCumRanges: []
    };
  }
  if (s.mode === 'one_page') {
    return { lineRanges: [{ page: s.currentPage, startLine: 1, endLine: getPageLineBounds(s.currentPage).totalLines }], ayahCumRanges: [] };
  }
  if (s.mode === 'multi_page') {
    const endPg = Math.min(tr.endPage, s.currentPage + s.pagesPerDay - 1);
    return { lineRanges: makePageLineRanges(s.currentPage, 1, endPg, getPageLineBounds(endPg).totalLines), ayahCumRanges: [] };
  }
  return { lineRanges: [], ayahCumRanges: getSabaqCumRanges(s) };
}

export function getSabaqCumRanges(frontierOrState) {
  const s = (frontierOrState && frontierOrState.currentPage !== undefined && frontierOrState.targetRange)
    ? frontierOrState
    : deriveActiveFrontier(frontierOrState);
  const tr = s.targetRange;
  if (s.sabaqCompleted || s.targetCompleted) return [];
  if (s.mode === 'quarter_page' || s.mode === 'half_page') {
    const div = getPageDivisionLineRange(s.currentPage, s.mode, s.subSlot);
    return getPageLineCumRange(s.currentPage, div.startLine, s.currentPage, div.endLine);
  }
  if (s.mode === 'one_page') {
    return getPageLineCumRange(s.currentPage, 1, s.currentPage, getPageLineBounds(s.currentPage).totalLines);
  }
  if (s.mode === 'multi_page') {
    const endPg = Math.min(tr.endPage, s.currentPage + s.pagesPerDay - 1);
    return getPageLineCumRange(s.currentPage, 1, endPg, getPageLineBounds(endPg).totalLines);
  }
  let rem = s.ayahsPerDay;
  let curSNum = s.surahNum;
  let curAyah = s.startAyah;
  let firstS = null;
  let firstA = null;
  let lastS = null;
  let lastA = null;
  const completedTarget = curSNum > tr.endSurah || (curSNum === tr.endSurah && curAyah > tr.endAyah);
  while (rem > 0 && curSNum <= 114 && !completedTarget) {
    const surahObj = getSurahByNumber(curSNum);
    const targetAyahEnd = curSNum === tr.endSurah
      ? Math.min(surahObj.ayahs, tr.endAyah)
      : surahObj.ayahs;
    const avail = Math.max(0, targetAyahEnd - curAyah + 1);
    if (avail <= 0) break;
    const take = Math.min(rem, avail);
    const endAyah = curAyah + take - 1;
    if (firstS === null) { firstS = curSNum; firstA = curAyah; }
    lastS = curSNum;
    lastA = endAyah;
    rem -= take;
    if (curSNum === tr.endSurah && endAyah >= tr.endAyah) break;
    if (endAyah < surahObj.ayahs) break;
    curSNum += 1;
    curAyah = 1;
  }
  if (firstS === null || lastS === null) return [];
  const startCum = getCumulativeAyahIndex(firstS, firstA);
  const endCum = getCumulativeAyahIndex(lastS, lastA);
  return startCum <= endCum ? [{ startCum, endCum }] : [];
}

export function describeCurrentSabaqUnit(frontierOrState, langOverride = null) {
  const s = (frontierOrState && frontierOrState.currentPage !== undefined && frontierOrState.targetRange)
    ? frontierOrState
    : deriveActiveFrontier(frontierOrState);
  const lang = normalizeLang(langOverride || (frontierOrState && frontierOrState.language) || s.language);
  const isEn = lang === 'en';
  const tr = s.targetRange;
  const targetNote = getSabaqTargetNote({ sabaqMode: s.mode, targetRange: tr }, lang);

  if (s.sabaqCompleted) {
    const bStart = formatPageLineBoundary(1, 1, true, lang);
    const bFinish = formatPageLineBoundary(604, 15, false, lang);
    return {
      mode: s.mode,
      isCompleted: true,
      stepTitle: isEn ? '3. KHATAM 30 JUZ COMPLETED · MAINTENANCE' : '3. KHATAM 30 JUZ SELESAI · KONSOLIDASI',
      cue: isEn ? 'Khatam 30 Juz completed · Maintenance Mode.' : 'Khatam 30 Juz selesai · Mode Pemeliharaan.',
      unitShort: isEn ? 'Khatam 30 Juz Completed' : 'Khatam 30 Juz Selesai',
      unitFull: isEn ? 'Khatam 30 Juz Completed (Pages 1–604 · Maintenance Mode)' : 'Khatam 30 Juz Selesai (Halaman 1–604 · Mode Pemeliharaan)',
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: 1,
      startRef: { surah: 1, ayah: 1 },
      approxPage: 604,
      createMemorizedUnit: () => null,
      nextReadingCursor: () => ({ kind: s.mode === 'ayah' ? 'ayah' : 'line', pos: s.mode === 'ayah' ? 6235 : toGlobalLineIndex(604, 15), completed: true }),
      nextFrontier: () => ({ ...s, currentPage: 604, subSlot: 0, sabaqCompleted: true })
    };
  }

  if (s.targetCompleted) {
    const range = getSabaqTargetSummary({ sabaqMode: s.mode, targetRange: tr }, lang);
    const bStart = s.mode === 'ayah'
      ? formatSurahAyahBoundary(tr.startSurah, tr.startAyah, lang)
      : formatPageLineBoundary(tr.startPage, 1, true, lang);
    const bFinish = s.mode === 'ayah'
      ? formatSurahAyahBoundary(tr.endSurah, tr.endAyah, lang)
      : formatPageLineBoundary(tr.endPage, getPageLineBounds(tr.endPage).totalLines, false, lang);
    const tcRef = s.mode === 'ayah'
      ? { surah: tr.startSurah, ayah: tr.startAyah }
      : (() => { const r = getBoundaryRefForPageLine(tr.startPage, 1, true); return { surah: r.s, ayah: r.a }; })();
    return {
      mode: s.mode,
      isCompleted: true,
      stepTitle: isEn ? '3. SELECTED TARGET COMPLETED' : '3. TARGET PILIHAN SELESAI',
      cue: isEn
        ? `Target ${tr.targetJuz > 0 ? `Juz ${tr.targetJuz}` : `Pg. ${tr.startPage}–${tr.endPage}`} completed. Choose a new target to continue.`
        : `Target ${tr.targetJuz > 0 ? `Juz ${tr.targetJuz}` : `Hal. ${tr.startPage}–${tr.endPage}`} selesai. Pilih target baru untuk lanjut.`,
      unitShort: isEn
        ? `Target ${tr.targetJuz > 0 ? `Juz ${tr.targetJuz}` : `Pages ${tr.startPage}–${tr.endPage}`} completed`
        : `Target ${tr.targetJuz > 0 ? `Juz ${tr.targetJuz}` : `Halaman ${tr.startPage}–${tr.endPage}`} selesai`,
      unitFull: isEn ? `${range} · Completed` : `${range} · Selesai`,
      startText: bStart.primary,
      startSub: bStart.secondary,
      finishText: bFinish.primary,
      finishSub: bFinish.secondary,
      startPage: tr.startPage,
      startRef: tcRef,
      approxPage: tr.endPage,
      createMemorizedUnit: () => null,
      nextReadingCursor: () => ({ kind: s.mode === 'ayah' ? 'ayah' : 'line', pos: s.mode === 'ayah' ? getCumulativeAyahIndex(tr.endSurah, tr.endAyah) : toGlobalLineIndex(tr.endPage, getPageLineBounds(tr.endPage).totalLines), completed: true }),
      nextFrontier: () => ({ ...s })
    };
  }

  const fullMushafTarget = tr.startPage === 1 && tr.endPage === 604;
  const finishFrontier = (next) => ({
    ...next,
    currentPage: tr.endPage,
    subSlot: 0,
    sabaqCompleted: fullMushafTarget,
    targetCompleted: !fullMushafTarget
  });
  const finishReadingCursor = (kind, endPos) => ({ kind, pos: endPos, completed: true });
  const targetPrefix = tr.targetJuz > 0
    ? `Juz ${tr.targetJuz} (${QURAN_30_JUZ.find((entry) => entry.juz === tr.targetJuz).start} → ${QURAN_30_JUZ.find((entry) => entry.juz === tr.targetJuz).end}) · `
    : ((tr.startPage !== 1 || tr.endPage !== 604) ? `${isEn ? 'Target pages' : 'Target halaman'} ${tr.startPage}–${tr.endPage} · ` : '');

  if (s.mode === 'quarter_page') {
    const div = getPageDivisionLineRange(s.currentPage, 'quarter_page', s.subSlot);
    const bounds = getPageLineBounds(s.currentPage);
    const slotLbl = formatBarisSpanText(div.startLine, div.endLine, lang);
    const bStart = formatPageLineBoundary(s.currentPage, div.startLine, true, lang);
    const bFinish = formatPageLineBoundary(s.currentPage, div.endLine, false, lang);
    const qRef = getBoundaryRefForPageLine(s.currentPage, div.startLine, true);
    const isFullPage = div.startLine <= bounds.firstAyahLine && div.endLine >= bounds.totalLines;
    const sLineIdx = toGlobalLineIndex(s.currentPage, Math.max(bounds.firstAyahLine, div.startLine));
    const eLineIdx = toGlobalLineIndex(s.currentPage, div.endLine);
    const unitObj = { kind: 'line', startLineIdx: sLineIdx, endLineIdx: eLineIdx, status: 'sabqi', sabqiPasses: 0, unitMode: 'quarter_page' };
    return {
      mode: s.mode,
      isCompleted: false,
      stepTitle: isEn ? '3. SABAQ 1/4 PAGE' : '3. SABAQ 1/4 HALAMAN',
      cue: targetNote,
      unitShort: formatMemorizedUnitShort(unitObj, true, lang),
      unitFull: `${targetPrefix}${isEn ? 'Page' : 'Halaman'} ${s.currentPage} · ${slotLbl}`,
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
      startRef: { surah: qRef.s, ayah: qRef.a },
      approxPage: s.currentPage,
      createMemorizedUnit: () => ({ ...unitObj }),
      nextReadingCursor: () => {
        if (s.subSlot < 3) {
          const nextDiv = getPageDivisionLineRange(s.currentPage, 'quarter_page', s.subSlot + 1);
          return { kind: 'line', pos: toGlobalLineIndex(s.currentPage, nextDiv.startLine), completed: false };
        }
        if (s.currentPage < tr.endPage) {
          const nextBounds = getPageLineBounds(s.currentPage + 1);
          return { kind: 'line', pos: toGlobalLineIndex(s.currentPage + 1, nextBounds.firstAyahLine), completed: false };
        }
        return finishReadingCursor('line', eLineIdx);
      },
      nextFrontier: () => {
        const next = { ...s };
        if (next.subSlot < 3) next.subSlot += 1;
        else if (next.currentPage < tr.endPage) { next.subSlot = 0; next.currentPage += 1; }
        else return finishFrontier(next);
        return next;
      }
    };
  }

  if (s.mode === 'half_page') {
    const isTop = s.subSlot === 0;
    const div = getPageDivisionLineRange(s.currentPage, 'half_page', s.subSlot);
    const bounds = getPageLineBounds(s.currentPage);
    const halfLbl = `${isTop ? (isEn ? 'Top' : 'Atas') : (isEn ? 'Bottom' : 'Bawah')} (${formatBarisSpanText(div.startLine, div.endLine, lang)})`;
    const bStart = formatPageLineBoundary(s.currentPage, div.startLine, true, lang);
    const bFinish = formatPageLineBoundary(s.currentPage, div.endLine, false, lang);
    const hRef = getBoundaryRefForPageLine(s.currentPage, div.startLine, true);
    const sLineIdx = toGlobalLineIndex(s.currentPage, Math.max(bounds.firstAyahLine, div.startLine));
    const eLineIdx = toGlobalLineIndex(s.currentPage, div.endLine);
    const unitObj = { kind: 'line', startLineIdx: sLineIdx, endLineIdx: eLineIdx, status: 'sabqi', sabqiPasses: 0, unitMode: 'half_page' };
    return {
      mode: s.mode,
      isCompleted: false,
      stepTitle: isEn ? '3. SABAQ 1/2 PAGE' : '3. SABAQ 1/2 HALAMAN',
      cue: targetNote,
      unitShort: formatMemorizedUnitShort(unitObj, true, lang),
      unitFull: `${targetPrefix}${isEn ? 'Page' : 'Halaman'} ${s.currentPage} · ${halfLbl}`,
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
      startRef: { surah: hRef.s, ayah: hRef.a },
      approxPage: s.currentPage,
      createMemorizedUnit: () => ({ ...unitObj }),
      nextReadingCursor: () => {
        if (s.subSlot === 0) {
          const nextDiv = getPageDivisionLineRange(s.currentPage, 'half_page', 1);
          return { kind: 'line', pos: toGlobalLineIndex(s.currentPage, nextDiv.startLine), completed: false };
        }
        if (s.currentPage < tr.endPage) {
          const nextBounds = getPageLineBounds(s.currentPage + 1);
          return { kind: 'line', pos: toGlobalLineIndex(s.currentPage + 1, nextBounds.firstAyahLine), completed: false };
        }
        return finishReadingCursor('line', eLineIdx);
      },
      nextFrontier: () => {
        const next = { ...s };
        if (next.subSlot === 0) next.subSlot = 1;
        else if (next.currentPage < tr.endPage) { next.subSlot = 0; next.currentPage += 1; }
        else return finishFrontier(next);
        return next;
      }
    };
  }

  if (s.mode === 'one_page') {
    const oBounds = getPageLineBounds(s.currentPage);
    const bStart = formatPageLineBoundary(s.currentPage, 1, true, lang);
    const bFinish = formatPageLineBoundary(s.currentPage, oBounds.totalLines, false, lang);
    const oRef = getBoundaryRefForPageLine(s.currentPage, 1, true);
    const sLineIdx = toGlobalLineIndex(s.currentPage, oBounds.firstAyahLine);
    const eLineIdx = toGlobalLineIndex(s.currentPage, oBounds.totalLines);
    const unitObj = { kind: 'line', startLineIdx: sLineIdx, endLineIdx: eLineIdx, status: 'sabqi', sabqiPasses: 0, unitMode: 'one_page' };
    return {
      mode: s.mode,
      isCompleted: false,
      stepTitle: isEn ? '3. SABAQ 1 PAGE' : '3. SABAQ 1 HALAMAN',
      cue: targetNote,
      unitShort: formatMemorizedUnitShort(unitObj, true, lang),
      unitFull: `${targetPrefix}${isEn ? 'Page' : 'Halaman'} ${s.currentPage}`,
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
      startRef: { surah: oRef.s, ayah: oRef.a },
      approxPage: s.currentPage,
      createMemorizedUnit: () => ({ ...unitObj }),
      nextReadingCursor: () => {
        if (s.currentPage >= tr.endPage) return finishReadingCursor('line', eLineIdx);
        const nextBounds = getPageLineBounds(s.currentPage + 1);
        return { kind: 'line', pos: toGlobalLineIndex(s.currentPage + 1, nextBounds.firstAyahLine), completed: false };
      },
      nextFrontier: () => {
        if (s.currentPage >= tr.endPage) return finishFrontier(s);
        return { ...s, subSlot: 0, currentPage: s.currentPage + 1, sabaqCompleted: false, targetCompleted: false };
      }
    };
  }

  if (s.mode === 'multi_page') {
    const count = s.pagesPerDay;
    const endPg = Math.min(tr.endPage, s.currentPage + count - 1);
    const actualCount = endPg - s.currentPage + 1;
    const mStartBounds = getPageLineBounds(s.currentPage);
    const mEndBounds = getPageLineBounds(endPg);
    const sLineIdx = toGlobalLineIndex(s.currentPage, mStartBounds.firstAyahLine);
    const eLineIdx = toGlobalLineIndex(endPg, mEndBounds.totalLines);
    const unitObj = { kind: 'line', startLineIdx: sLineIdx, endLineIdx: eLineIdx, status: 'sabqi', sabqiPasses: 0, unitMode: 'multi_page' };
    const label = formatMemorizedUnitShort(unitObj, true, lang);
    const bStart = formatPageLineBoundary(s.currentPage, 1, true, lang);
    const bFinish = formatPageLineBoundary(endPg, mEndBounds.totalLines, false, lang);
    const mRef = getBoundaryRefForPageLine(s.currentPage, 1, true);
    return {
      mode: s.mode,
      isCompleted: false,
      stepTitle: isEn ? `3. SABAQ (${actualCount} ${actualCount === 1 ? 'PAGE' : 'PAGES'})` : `3. SABAQ (${actualCount} HALAMAN)`,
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
      startRef: { surah: mRef.s, ayah: mRef.a },
      approxPage: s.currentPage,
      createMemorizedUnit: () => ({ ...unitObj }),
      nextReadingCursor: () => {
        if (endPg >= tr.endPage) return finishReadingCursor('line', eLineIdx);
        const nextBounds = getPageLineBounds(endPg + 1);
        return { kind: 'line', pos: toGlobalLineIndex(endPg + 1, nextBounds.firstAyahLine), completed: false };
      },
      nextFrontier: () => {
        if (endPg >= tr.endPage) return finishFrontier(s);
        return { ...s, subSlot: 0, currentPage: endPg + 1, sabaqCompleted: false, targetCompleted: false };
      }
    };
  }

  let rem = s.ayahsPerDay;
  let curSNum = s.surahNum;
  let curAyah = s.startAyah;
  const segments = [];
  let totalAssigned = 0;
  let completedTarget = curSNum > tr.endSurah || (curSNum === tr.endSurah && curAyah > tr.endAyah);

  while (rem > 0 && curSNum <= 114 && !completedTarget) {
    const surahObj = getSurahByNumber(curSNum);
    const targetAyahEnd = curSNum === tr.endSurah
      ? Math.min(surahObj.ayahs, tr.endAyah)
      : surahObj.ayahs;
    const avail = Math.max(0, targetAyahEnd - curAyah + 1);
    if (avail <= 0) { completedTarget = true; break; }
    const take = Math.min(rem, avail);
    const endAyah = curAyah + take - 1;
    segments.push({ surahNum: curSNum, surahName: surahObj.name, startAyah: curAyah, endAyah });
    totalAssigned += take;
    rem -= take;
    if (curSNum === tr.endSurah && endAyah >= tr.endAyah) {
      curAyah = tr.endAyah + 1;
      completedTarget = true;
      break;
    }
    if (endAyah < surahObj.ayahs) { curAyah = endAyah + 1; break; }
    curSNum += 1;
    curAyah = 1;
  }

  const completedAll = curSNum > 114;
  const nextSNum = completedAll ? 114 : (completedTarget ? tr.endSurah : curSNum);
  const nextAyah = completedAll
    ? 6
    : (completedTarget ? Math.min(getSurahByNumber(tr.endSurah).ayahs, tr.endAyah) : curAyah);
  const nextEstPage = completedAll
    ? 604
    : (completedTarget
        ? Math.min(tr.endPage, Math.max(s.currentPage, estimatePageForSurahAyah(nextSNum, nextAyah)))
        : Math.max(s.currentPage, estimatePageForSurahAyah(nextSNum, nextAyah)));

  const segText = segments.map((seg) =>
    seg.startAyah === seg.endAyah
      ? `${seg.surahName} ${seg.surahNum}:${seg.startAyah}`
      : `${seg.surahName} ${seg.surahNum}:${seg.startAyah}–${seg.endAyah}`
  ).join(' + ');

  const firstSeg = segments[0];
  const lastSeg = segments[segments.length - 1];
  const segStartPg = firstSeg ? estimatePageForSurahAyah(firstSeg.surahNum, firstSeg.startAyah) : s.currentPage;
  const segEndPg = lastSeg ? Math.max(segStartPg, estimatePageForSurahAyah(lastSeg.surahNum, lastSeg.endAyah)) : segStartPg;
  const startCum = firstSeg ? getCumulativeAyahIndex(firstSeg.surahNum, firstSeg.startAyah) : getCumulativeAyahIndex(s.surahNum, s.startAyah);
  const endCum = lastSeg ? getCumulativeAyahIndex(lastSeg.surahNum, lastSeg.endAyah) : startCum;
  const unitObj = { kind: 'ayah', startCum, endCum, status: 'sabqi', sabqiPasses: 0 };
  const unitShort = formatMemorizedUnitShort(unitObj, true, lang);
  const bStart = firstSeg ? formatSurahAyahBoundary(firstSeg.surahNum, firstSeg.startAyah, lang) : { primary: null, secondary: null };
  const bFinish = lastSeg ? formatSurahAyahBoundary(lastSeg.surahNum, lastSeg.endAyah, lang) : { primary: null, secondary: null };

  return {
    mode: 'ayah',
    isCompleted: false,
    stepTitle: isEn
      ? `3. SABAQ (${totalAssigned} ${totalAssigned === 1 ? 'AYAH' : 'AYAHS'}/DAY)`
      : `3. SABAQ (${totalAssigned} AYAT/HARI)`,
    cue: targetNote,
    unitShort,
    unitFull: isEn
      ? `${targetPrefix}${segText} (${totalAssigned} ${totalAssigned === 1 ? 'Ayah' : 'Ayahs'} · ~Page ${s.currentPage})`
      : `${targetPrefix}${segText} (${totalAssigned} Ayat · ~Halaman ${s.currentPage})`,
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
    startRef: firstSeg ? { surah: firstSeg.surahNum, ayah: firstSeg.startAyah } : null,
    approxPage: s.currentPage,
    createMemorizedUnit: () => (firstSeg ? { ...unitObj } : null),
    nextReadingCursor: () => {
      if (completedTarget || completedAll) return finishReadingCursor('ayah', endCum);
      return { kind: 'ayah', pos: getCumulativeAyahIndex(nextSNum, nextAyah), completed: false };
    },
    nextFrontier: () => ({
      ...s,
      surahNum: nextSNum,
      startAyah: nextAyah,
      currentPage: nextEstPage,
      sabaqCompleted: (completedTarget || completedAll) && fullMushafTarget,
      targetCompleted: (completedTarget || completedAll) && !fullMushafTarget
    })
  };
}

export function synthesizePreviousSabaqUnit(frontierInput, minPageFloor = 1) {
  const tr = normalizeTargetRange(frontierInput && frontierInput.targetRange ? frontierInput.targetRange : frontierInput);
  const s = {
    mode: (frontierInput && frontierInput.mode) || 'half_page',
    targetRange: tr,
    currentPage: Math.max(tr.startPage, Math.min(tr.endPage, Number(frontierInput && frontierInput.currentPage) || tr.startPage)),
    subSlot: Number(frontierInput && frontierInput.subSlot) || 0,
    pagesPerDay: Math.max(1, Math.min(20, Number(frontierInput && frontierInput.pagesPerDay) || 2)),
    surahNum: Math.max(1, Math.min(114, Number(frontierInput && frontierInput.surahNum) || tr.startSurah)),
    startAyah: Math.max(1, Number(frontierInput && frontierInput.startAyah) || tr.startAyah),
    ayahsPerDay: Math.max(1, Math.min(150, Number(frontierInput && frontierInput.ayahsPerDay) || 10)),
    sundayNewSabaq: Boolean(frontierInput && frontierInput.sundayNewSabaq),
    sabaqCompleted: false,
    targetCompleted: false
  };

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

  const tStartS = tr.startSurah || 1;
  const tStartA = tr.startAyah || 1;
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

export function buildBackfilledMemorizedUnits(frontierInput, daysCount = 7) {
  const tr = normalizeTargetRange(frontierInput && frontierInput.targetRange ? frontierInput.targetRange : frontierInput);
  const units = [];
  let cursor = { ...frontierInput, targetRange: tr };
  for (let i = 0; i < daysCount; i += 1) {
    const prev = synthesizePreviousSabaqUnit(cursor, tr.startPage);
    if (!prev) break;
    const desc = describeCurrentSabaqUnit(prev);
    const u = desc.createMemorizedUnit();
    if (u) units.unshift(u);
    cursor = prev;
  }
  const len = units.length;
  return units.map((u, idx) => ({ ...u, status: 'sabqi', sabqiPasses: Math.max(0, Math.min(6, (len - 1) - idx)) }));
}

export function rebuildMemorizedUnitsUpToFrontier(existingUnits, stateOrConfig, jumpFrontier, clearReview = false) {
  const cfg = normalizeTargetConfig(stateOrConfig);
  const tr = cfg.targetRange;
  const mode = (jumpFrontier && jumpFrontier.mode) || cfg.sabaqMode;
  const targetF = {
    mode,
    targetRange: tr,
    currentPage: Math.max(tr.startPage, Math.min(tr.endPage, Number(jumpFrontier && jumpFrontier.currentPage) || tr.startPage)),
    subSlot: Number(jumpFrontier && jumpFrontier.subSlot) || 0,
    pagesPerDay: cfg.pagesPerDay,
    surahNum: Math.max(1, Math.min(114, Number(jumpFrontier && jumpFrontier.surahNum) || tr.startSurah)),
    startAyah: Math.max(1, Number(jumpFrontier && jumpFrontier.startAyah) || tr.startAyah),
    ayahsPerDay: cfg.ayahsPerDay,
    sundayNewSabaq: cfg.sundayNewSabaq
  };

  if (clearReview) {
    // Hapus seluruh item Sabqi dan unit dalam rentang target bila mulai ulang target baru.
    const rStartG = toGlobalLineIndex(tr.startPage, getPageLineBounds(tr.startPage).firstAyahLine);
    const rEndG = toGlobalLineIndex(tr.endPage, getPageLineBounds(tr.endPage).totalLines);
    const rStartC = getCumulativeAyahIndex(tr.startSurah, tr.startAyah);
    const rEndC = getCumulativeAyahIndex(tr.endSurah, tr.endAyah);
    const keptManzil = normalizeMemorizedUnits(existingUnits).filter((u) => {
      if (u.status !== 'manzil') return false;
      if (u.kind === 'line') return u.endLineIdx < rStartG || u.startLineIdx > rEndG;
      return u.endCum < rStartC || u.startCum > rEndC;
    });
    if (mode === 'ayah' && targetF.surahNum === tr.startSurah && targetF.startAyah === tr.startAyah) {
      return keptManzil;
    }
    if (mode !== 'ayah' && targetF.currentPage === tr.startPage && targetF.subSlot === 0) {
      return keptManzil;
    }
  }

  const sabqiBackfill = buildBackfilledMemorizedUnits(targetF, 7);
  const rStartG = toGlobalLineIndex(tr.startPage, getPageLineBounds(tr.startPage).firstAyahLine);
  const rEndG = toGlobalLineIndex(tr.endPage, getPageLineBounds(tr.endPage).totalLines);
  const rStartC = getCumulativeAyahIndex(tr.startSurah, tr.startAyah);
  const rEndC = getCumulativeAyahIndex(tr.endSurah, tr.endAyah);

  const cutLineIdx = (() => {
    if (mode === 'ayah') {
      const cCum = getCumulativeAyahIndex(targetF.surahNum, targetF.startAyah);
      const ref = getSurahAyahFromCumIndex(cCum);
      const pg = Math.max(tr.startPage, estimatePageForSurahAyah(ref.s, ref.a));
      const ln = findStaticAyahLine(pg, ref.s, ref.a, true) || getPageLineBounds(pg).firstAyahLine;
      return toGlobalLineIndex(pg, ln);
    }
    const bounds = getPageLineBounds(targetF.currentPage);
    const divStart = (mode === 'quarter_page' || mode === 'half_page')
      ? getPageDivisionLineRange(targetF.currentPage, mode, targetF.subSlot).startLine
      : bounds.firstAyahLine;
    return toGlobalLineIndex(targetF.currentPage, divStart);
  })();
  const cutCum = getCumulativeAyahIndex(targetF.surahNum, targetF.startAyah);

  let preSabqiLineIdx = cutLineIdx;
  let preSabqiCum = cutCum;
  if (sabqiBackfill.length > 0) {
    const firstSab = sabqiBackfill[0];
    if (firstSab.kind === 'ayah') {
      preSabqiCum = firstSab.startCum;
      const lr = getUnitCoveredLineRanges(firstSab, tr.startPage, tr.endPage);
      if (lr.length > 0) {
        preSabqiLineIdx = lr[0][0];
      } else {
        const ref = getSurahAyahFromCumIndex(preSabqiCum);
        const pg = Math.max(tr.startPage, estimatePageForSurahAyah(ref.s, ref.a));
        const ln = findStaticAyahLine(pg, ref.s, ref.a, true) || getPageLineBounds(pg).firstAyahLine;
        preSabqiLineIdx = toGlobalLineIndex(pg, ln);
      }
    } else {
      preSabqiLineIdx = firstSab.startLineIdx;
      const pPre = fromGlobalLineIndex(preSabqiLineIdx);
      const bPre = getStaticLineBoundaryAyah(pPre.page, pPre.line, true) || getPageEdgeAyah(pPre.page, 'start');
      let cPre = getCumulativeAyahIndex(bPre.s, bPre.a);
      const bPreStart = findStaticAyahLine(pPre.page, bPre.s, bPre.a, true);
      if (pPre.line > getPageLineBounds(pPre.page).firstAyahLine && bPreStart !== null && bPreStart < pPre.line) {
        cPre += 1;
      }
      preSabqiCum = Math.max(rStartC, Math.min(cutCum, cPre));
    }
  }

  const preserved = [];
  let lineUnitClippedInAyahMode = false;
  let ayahUnitClippedInLineMode = false;
  normalizeMemorizedUnits(existingUnits).forEach((u) => {
    if (u.kind === 'line') {
      if (u.endLineIdx < rStartG || u.startLineIdx > rEndG) {
        // Jangan pernah mempertahankan unit 'sabqi' di luar targetRange (hanya 'manzil' yang dipertahankan).
        if (u.status === 'manzil') preserved.push(u);
        return;
      }
      if (u.startLineIdx < preSabqiLineIdx && (u.status === 'manzil' || u.status === 'sabqi')) {
        const clippedEnd = Math.min(u.endLineIdx, preSabqiLineIdx - 1);
        if (mode === 'ayah' && u.endLineIdx >= preSabqiLineIdx) lineUnitClippedInAyahMode = true;
        const norm = normalizeMemorizedUnit({
          ...u,
          status: 'manzil',
          sabqiPasses: 7,
          endLineIdx: clippedEnd,
          unitMode: clippedEnd !== u.endLineIdx ? inferLineUnitMode(u.startLineIdx, clippedEnd) : u.unitMode
        });
        if (norm) preserved.push(norm);
      }
    } else {
      if (u.endCum < rStartC || u.startCum > rEndC) {
        // Jangan pernah mempertahankan unit 'sabqi' di luar targetRange (hanya 'manzil' yang dipertahankan).
        if (u.status === 'manzil') preserved.push(u);
        return;
      }
      if (u.startCum < preSabqiCum && (u.status === 'manzil' || u.status === 'sabqi')) {
        const clippedEnd = Math.min(u.endCum, preSabqiCum - 1);
        if (mode !== 'ayah' && u.endCum >= preSabqiCum) ayahUnitClippedInLineMode = true;
        const norm = normalizeMemorizedUnit({
          ...u,
          status: 'manzil',
          sabqiPasses: 7,
          endCum: clippedEnd
        });
        if (norm) preserved.push(norm);
      }
    }
  });

  if (mode === 'ayah') {
    if (preSabqiCum > rStartC) {
      const priorInRange = preserved.filter((u) => {
        if (u.kind === 'ayah') return u.endCum >= rStartC && u.startCum < preSabqiCum;
        const lr = getUnitCoveredLineRanges(u, tr.startPage, tr.endPage);
        return lr.length > 0;
      });
      if (priorInRange.length === 0) {
        preserved.push({ kind: 'ayah', startCum: rStartC, endCum: preSabqiCum - 1, status: 'manzil', sabqiPasses: 7 });
      } else {
        let maxExistingPg = tr.startPage - 1;
        let maxCoveredCum = rStartC - 1;
        priorInRange.forEach((u) => {
          if (u.kind === 'line') maxExistingPg = Math.max(maxExistingPg, fromGlobalLineIndex(u.endLineIdx).page);
          else {
            const ref = getSurahAyahFromCumIndex(u.endCum);
            maxExistingPg = Math.max(maxExistingPg, estimatePageForSurahAyah(ref.s, ref.a));
          }
        });
        getMergedCoveredAyahRangesForUnits(priorInRange, rStartC, preSabqiCum - 1).forEach(([, eC]) => {
          if (eC > maxCoveredCum) maxCoveredCum = eC;
        });
        const preStartPg = estimatePageForSurahAyah(getSurahAyahFromCumIndex(preSabqiCum).s, getSurahAyahFromCumIndex(preSabqiCum).a);
        if ((maxExistingPg < preStartPg - 1 || lineUnitClippedInAyahMode) && maxCoveredCum < preSabqiCum - 1) {
          preserved.push({ kind: 'ayah', startCum: maxCoveredCum + 1, endCum: preSabqiCum - 1, status: 'manzil', sabqiPasses: 7 });
        }
      }
    }
  } else if (preSabqiLineIdx > rStartG) {
    const priorInRange = preserved.filter((u) => {
      if (u.kind === 'line') return u.endLineIdx >= rStartG && u.startLineIdx < preSabqiLineIdx;
      const ar = getUnitCoveredLineRanges(u, tr.startPage, tr.endPage);
      return ar.length > 0;
    });
    if (priorInRange.length === 0) {
      const normFill = normalizeMemorizedUnit({
        kind: 'line',
        startLineIdx: rStartG,
        endLineIdx: preSabqiLineIdx - 1,
        status: 'manzil',
        sabqiPasses: 7,
        unitMode: inferLineUnitMode(rStartG, preSabqiLineIdx - 1)
      });
      if (normFill) preserved.push(normFill);
    } else {
      let maxExistingPg = tr.startPage - 1;
      let maxCoveredLineIdx = rStartG - 1;
      priorInRange.forEach((u) => {
        if (u.kind === 'line') maxExistingPg = Math.max(maxExistingPg, fromGlobalLineIndex(u.endLineIdx).page);
        else {
          const ref = getSurahAyahFromCumIndex(u.endCum);
          maxExistingPg = Math.max(maxExistingPg, estimatePageForSurahAyah(ref.s, ref.a));
        }
      });
      getMergedCoveredLineRangesForUnits(priorInRange, tr.startPage, tr.endPage).forEach(([, eL]) => {
        if (eL <= preSabqiLineIdx - 1 && eL > maxCoveredLineIdx) maxCoveredLineIdx = eL;
      });
      const preStartPg = fromGlobalLineIndex(preSabqiLineIdx).page;
      if (maxExistingPg < preStartPg - 1 || ayahUnitClippedInLineMode) {
        const fillStartG = nextAyahLineAfter(maxCoveredLineIdx, preSabqiLineIdx - 1);
        if (fillStartG !== null && fillStartG <= preSabqiLineIdx - 1) {
          const normFill = normalizeMemorizedUnit({
            kind: 'line',
            startLineIdx: fillStartG,
            endLineIdx: preSabqiLineIdx - 1,
            status: 'manzil',
            sabqiPasses: 7,
            unitMode: inferLineUnitMode(fillStartG, preSabqiLineIdx - 1)
          });
          if (normFill) preserved.push(normFill);
        }
      }
    }
  }

  const out = normalizeMemorizedUnits([...preserved, ...sabqiBackfill]);
  // Pastikan tidak ada unit 'sabqi' tersisa di luar targetRange maupun melampaui cutLineIdx / cutCum.
  return out.filter((u) => {
    if (u.kind === 'line') {
      if (u.endLineIdx < rStartG || u.startLineIdx > rEndG) return u.status === 'manzil';
      return u.endLineIdx < cutLineIdx;
    }
    if (u.endCum < rStartC || u.startCum > rEndC) return u.status === 'manzil';
    return u.endCum < cutCum;
  });
}

// Menjaga invarian skema agar tidak ada unit 'sabqi' yang tersisa di luar atau menggantung melewati batas targetRange baru
// (sehingga ekspor -> impor via validateAndParseBundle selalu lolos).
export function clipMemorizedUnitsSabqiToRange(units, targetRange) {
  const tr = normalizeTargetRange(targetRange);
  const rStartG = toGlobalLineIndex(tr.startPage, getPageLineBounds(tr.startPage).firstAyahLine);
  const rEndG = toGlobalLineIndex(tr.endPage, getPageLineBounds(tr.endPage).totalLines);
  const rStartC = getCumulativeAyahIndex(tr.startSurah, tr.startAyah);
  const rEndC = getCumulativeAyahIndex(tr.endSurah, tr.endAyah);
  const clipped = [];
  normalizeMemorizedUnits(units).forEach((u) => {
    if (u.status !== 'sabqi') {
      clipped.push(u);
      return;
    }
    if (u.kind === 'line') {
      const s = Math.max(rStartG, u.startLineIdx);
      const e = Math.min(rEndG, u.endLineIdx);
      if (s <= e) {
        const unitMode = (s !== u.startLineIdx || e !== u.endLineIdx)
          ? inferLineUnitMode(s, e)
          : u.unitMode;
        const norm = normalizeMemorizedUnit({ ...u, startLineIdx: s, endLineIdx: e, unitMode });
        if (norm) clipped.push(norm);
      }
      return;
    }
    const s = Math.max(rStartC, u.startCum);
    const e = Math.min(rEndC, u.endCum);
    if (s <= e) {
      const norm = normalizeMemorizedUnit({ ...u, startCum: s, endCum: e });
      if (norm) clipped.push(norm);
    }
  });
  return normalizeMemorizedUnits(clipped);
}

export function computeModeSwitchFrontier(stateOrFrontier, newMode) {
  const cur = (stateOrFrontier && stateOrFrontier.currentPage !== undefined && stateOrFrontier.targetRange)
    ? stateOrFrontier
    : deriveActiveFrontier({ ...(stateOrFrontier || {}), sabaqMode: newMode });
  const tr = cur.targetRange;
  const isTargetDone = Boolean(cur.targetCompleted) && !cur.sabaqCompleted;
  const patch = { mode: newMode, subSlot: 0, targetCompleted: isTargetDone, sabaqCompleted: Boolean(cur.sabaqCompleted) };

  if (cur.sabaqCompleted) {
    if (newMode === 'ayah') {
      patch.surahNum = 114;
      patch.startAyah = 6;
      patch.currentPage = 604;
    } else {
      patch.currentPage = 604;
    }
    return patch;
  }
  if (isTargetDone) {
    if (newMode === 'ayah') {
      patch.surahNum = tr.endSurah;
      patch.startAyah = tr.endAyah;
      patch.currentPage = tr.endPage;
    } else {
      patch.currentPage = tr.endPage;
    }
    return patch;
  }

  // Untuk Mode Hafalan, cukup proyeksikan frontier baru langsung dari memorizedUnits dengan sabaqMode: newMode.
  if (stateOrFrontier && stateOrFrontier.hifzEnabled && Array.isArray(stateOrFrontier.memorizedUnits)) {
    const projected = deriveActiveFrontier({ ...stateOrFrontier, sabaqMode: newMode });
    return {
      mode: newMode,
      currentPage: projected.currentPage,
      subSlot: projected.subSlot,
      surahNum: projected.surahNum,
      startAyah: projected.startAyah,
      sabaqCompleted: projected.sabaqCompleted,
      targetCompleted: projected.targetCompleted
    };
  }

  const slotsOf = (m) => (m === 'half_page' ? 2 : (m === 'quarter_page' ? 4 : 1));
  const curSlot = Number(cur.subSlot) || 0;
  const pageStyleNow = cur.mode !== 'ayah';
  const pageStyleNew = newMode !== 'ayah';
  patch.currentPage = cur.currentPage;
  patch.surahNum = cur.surahNum;
  patch.startAyah = cur.startAyah;

  if (pageStyleNow && pageStyleNew) {
    if (cur.mode === newMode) patch.subSlot = curSlot;
    else if (cur.mode === 'half_page' && newMode === 'quarter_page') patch.subSlot = Math.min(3, curSlot * 2);
    else if (cur.mode === 'quarter_page' && newMode === 'half_page') patch.subSlot = Math.min(1, Math.floor(curSlot / 2));
    return patch;
  }

  if (pageStyleNow && newMode === 'ayah') {
    const slots = slotsOf(cur.mode);
    const slotStartLine = slots > 1
      ? getPageDivisionLineRange(cur.currentPage, cur.mode, curSlot).startLine
      : 1;
    const exactPick = getStaticLineBoundaryAyah(cur.currentPage, slotStartLine, true);
    const isWithinTarget = (x) =>
      (x.s > tr.startSurah || (x.s === tr.startSurah && x.a >= tr.startAyah))
      && (x.s < tr.endSurah || (x.s === tr.endSurah && x.a <= tr.endAyah));
    if (exactPick && isWithinTarget(exactPick)) {
      patch.surahNum = exactPick.s;
      patch.startAyah = exactPick.a;
    } else {
      const onPage = getAyahsOnPage(cur.currentPage);
      const clamped = onPage.filter(isWithinTarget);
      if (clamped.length) {
        const cmpAyah = (a, b) => (a.s !== b.s ? a.s - b.s : a.a - b.a);
        const pick = exactPick && cmpAyah(exactPick, clamped[0]) >= 0
          ? clamped[clamped.length - 1]
          : clamped[0];
        patch.surahNum = pick.s;
        patch.startAyah = pick.a;
      } else {
        patch.surahNum = tr.startSurah;
        patch.startAyah = tr.startAyah;
      }
    }
    return patch;
  }

  if (cur.mode === 'ayah' && pageStyleNew) {
    const pg = Math.max(tr.startPage, Math.min(tr.endPage, estimatePageForSurahAyah(cur.surahNum, cur.startAyah)));
    patch.currentPage = pg;
    const slots = slotsOf(newMode);
    if (slots > 1) {
      const exactLine = findStaticAyahLine(pg, cur.surahNum, cur.startAyah, true);
      if (exactLine !== null) {
        let matchedSlot = 0;
        for (let sl = 0; sl < slots; sl += 1) {
          const div = getPageDivisionLineRange(pg, newMode, sl);
          if (exactLine <= div.endLine) { matchedSlot = sl; break; }
          matchedSlot = sl;
        }
        patch.subSlot = matchedSlot;
      } else {
        const actualPg = estimatePageForSurahAyah(cur.surahNum, cur.startAyah);
        patch.subSlot = actualPg > pg ? slots - 1 : 0;
      }
    }
  }
  return patch;
}

export function buildReadingCursorFromFrontier(frontier) {
  if (!frontier) return null;
  if (frontier.sabaqCompleted || frontier.targetCompleted) {
    const isAy = frontier.mode === 'ayah';
    return {
      kind: isAy ? 'ayah' : 'line',
      pos: isAy
        ? getCumulativeAyahIndex(frontier.targetRange.endSurah, frontier.targetRange.endAyah)
        : toGlobalLineIndex(frontier.targetRange.endPage, getPageLineBounds(frontier.targetRange.endPage).totalLines),
      completed: true
    };
  }
  if (frontier.mode === 'ayah') {
    return { kind: 'ayah', pos: getCumulativeAyahIndex(frontier.surahNum, frontier.startAyah), completed: false };
  }
  const bounds = getPageLineBounds(frontier.currentPage);
  const startLn = (frontier.mode === 'quarter_page' || frontier.mode === 'half_page')
    ? getPageDivisionLineRange(frontier.currentPage, frontier.mode, frontier.subSlot).startLine
    : bounds.firstAyahLine;
    return { kind: 'line', pos: toGlobalLineIndex(frontier.currentPage, startLn), completed: false };
  }

  /**
   * Pure planners for Sabaq target/range/mode controls (keeps UI listeners thin).
   * Note: validSabqiCount is passed in by callers to preserve DAG layering (sabaq-engine -> interval-math).
   */
  export function planSabaqTargetJuzChange(state, rawJuz, validSabqiCount = 0) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const juz = Number(rawJuz) || 0;
    if (state && state.hifzEnabled && cur.targetRange.targetJuz > 0
        && juz !== cur.targetRange.targetJuz && validSabqiCount > 0) {
      return { status: 'confirm_juz_switch', frontier: cur, nextJuz: juz, validSabqiCount };
    }
    const targetRange = getTargetRangeFromJuzPreset(juz);
    return {
      status: 'apply',
      patch: { targetRange },
      rebuildSabqi: true,
      clearReview: true,
      toast: isEn
        ? (juz ? `JUZ ${juz} TARGET SELECTED` : 'WHOLE MUSHAF TARGET SELECTED')
        : (juz ? `TARGET JUZ ${juz} DIPILIH` : 'TARGET SELURUH MUSHAF DIPILIH')
    };
  }

  export function planSabaqRangeStartChange(state, rawStart) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const tr = cur.targetRange;
    let start = Math.round(Number(rawStart));
    if (!Number.isFinite(start)) start = tr.startPage;
    start = Math.max(1, Math.min(tr.endPage, start));
    if (start === tr.startPage) return { status: 'noop' };
    const edgeS = getPageEdgeAyah(start, 'start');
    const nextRange = normalizeTargetRange({
      ...tr,
      targetJuz: 0,
      startPage: start,
      startSurah: edgeS.s,
      startAyah: edgeS.a
    });
    const keepProgress = cur.currentPage >= start && !cur.sabaqCompleted && !(cur.targetCompleted && start < tr.startPage);
    const toast = isEn ? `TARGET START PAGE ${start}` : `TARGET MULAI HALAMAN ${start}`;
    if (keepProgress) {
      const startCum = getCumulativeAyahIndex(nextRange.startSurah, nextRange.startAyah);
      return {
        status: 'apply',
        patch: { targetRange: nextRange, filterSabqiFromStartPage: start, filterSabqiStartCum: startCum },
        rebuildSabqi: false,
        clearReview: false,
        toast
      };
    }
    return {
      status: 'apply',
      patch: {
        targetRange: nextRange,
        jumpFrontier: { mode: cur.mode, currentPage: start, subSlot: 0, surahNum: edgeS.s, startAyah: edgeS.a }
      },
      rebuildSabqi: true,
      clearReview: true,
      toast
    };
  }

  export function planSabaqRangeEndChange(state, rawEnd) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const tr = cur.targetRange;
    let end = Math.round(Number(rawEnd));
    if (!Number.isFinite(end)) end = tr.endPage;
    end = Math.max(tr.startPage, Math.min(604, end));
    if (end === tr.endPage) return { status: 'noop' };
    const edgeE = getPageEdgeAyah(end, 'end');
    const nextRange = normalizeTargetRange({
      ...tr,
      targetJuz: 0,
      endPage: end,
      endSurah: edgeE.s,
      endAyah: edgeE.a
    });
    const toast = isEn ? `TARGET END PAGE ${end}` : `TARGET SAMPAI HALAMAN ${end}`;
    const clamped = cur.currentPage > end;
    if (clamped) {
      const edgeAtEnd = getPageEdgeAyah(end, 'start');
      return {
        status: 'apply',
        patch: {
          targetRange: nextRange,
          jumpFrontier: { mode: cur.mode, currentPage: end, subSlot: 0, surahNum: edgeAtEnd.s, startAyah: edgeAtEnd.a }
        },
        rebuildSabqi: true,
        clearReview: false,
        toast
      };
    }
    const expandedCompleted = !(state && state.hifzEnabled) && cur.targetCompleted && !cur.sabaqCompleted && end > tr.endPage;
    if (expandedCompleted) {
      if (cur.mode === 'ayah') {
        const endSurahObj = getSurahByNumber(tr.endSurah);
        const nextAy = tr.endAyah < endSurahObj.ayahs
          ? { s: tr.endSurah, a: tr.endAyah + 1 }
          : (tr.endSurah < 114 ? { s: tr.endSurah + 1, a: 1 } : { s: 114, a: 6 });
        const nextPg = Math.max(tr.startPage, Math.min(end, estimatePageForSurahAyah(nextAy.s, nextAy.a)));
        return {
          status: 'apply',
          patch: {
            targetRange: nextRange,
            jumpFrontier: { mode: cur.mode, currentPage: nextPg, subSlot: 0, surahNum: nextAy.s, startAyah: nextAy.a }
          },
          rebuildSabqi: false,
          clearReview: false,
          toast
        };
      }
      const resumePg = Math.min(end, cur.currentPage + 1);
      const resumeRef = getPageEdgeAyah(resumePg, 'start');
      return {
        status: 'apply',
        patch: {
          targetRange: nextRange,
          jumpFrontier: { mode: cur.mode, currentPage: resumePg, subSlot: 0, surahNum: resumeRef.s, startAyah: resumeRef.a }
        },
        rebuildSabqi: false,
        clearReview: false,
        toast
      };
    }
    return {
      status: 'apply',
      patch: { targetRange: nextRange },
      rebuildSabqi: false,
      clearReview: false,
      toast
    };
  }

  export function planSabaqPageChange(state, rawPage) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const tr = cur.targetRange;
    let pg = Math.round(Number(rawPage));
    if (!Number.isFinite(pg)) pg = cur.currentPage;
    pg = Math.max(tr.startPage, Math.min(tr.endPage, pg));
    const changedPage = pg !== cur.currentPage;
    const edgeRef = changedPage ? getPageEdgeAyah(pg, 'start') : { s: cur.surahNum, a: cur.startAyah };
    const pagePrefix = isEn
      ? ((state && state.hifzEnabled) ? 'SABAQ PAGE' : 'READING PAGE')
      : ((state && state.hifzEnabled) ? 'HALAMAN SABAQ' : 'HALAMAN BACAAN');
    return {
      status: 'apply',
      patch: {
        jumpFrontier: {
          mode: cur.mode,
          currentPage: pg,
          subSlot: changedPage ? 0 : cur.subSlot,
          surahNum: edgeRef.s,
          startAyah: edgeRef.a
        }
      },
      rebuildSabqi: true,
      clearReview: false,
      toast: isEn ? `${pagePrefix} ${pg} SET` : `${pagePrefix} ${pg} DIATUR`
    };
  }

  export function planSabaqSlotChange(state, rawSlot) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const maxSlot = cur.mode === 'quarter_page' ? 3 : (cur.mode === 'half_page' ? 1 : 0);
    const slot = Math.max(0, Math.min(maxSlot, Math.round(Number(rawSlot) || 0)));
    const posLabel = isEn
      ? ((state && state.hifzEnabled) ? 'SABAQ POSITION UPDATED' : 'READING POSITION UPDATED')
      : ((state && state.hifzEnabled) ? 'POSISI SABAQ DIPERBARUI' : 'POSISI BACAAN DIPERBARUI');
    return {
      status: 'apply',
      patch: {
        jumpFrontier: {
          mode: cur.mode,
          currentPage: cur.currentPage,
          subSlot: slot,
          surahNum: cur.surahNum,
          startAyah: cur.startAyah
        }
      },
      rebuildSabqi: true,
      clearReview: false,
      toast: posLabel
    };
  }

  export function planSabaqPagesPerDayChange(rawPagesPerDay, lang = 'id') {
    let n = Math.round(Number(rawPagesPerDay));
    if (!Number.isFinite(n) || n < 1) n = 1;
    if (n > 20) n = 20;
    return {
      status: 'apply',
      patch: { pagesPerDay: n },
      rebuildSabqi: false,
      clearReview: false,
      toast: lang === 'en' ? `TARGET: ${n} ${n === 1 ? 'PAGE' : 'PAGES'}/DAY` : `TARGET: ${n} HALAMAN/HARI`
    };
  }

  export function planSabaqSurahChange(state, rawSurah) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const tr = cur.targetRange;
    const sNum = Math.max(1, Math.min(114, Math.round(Number(rawSurah) || 1)));
    if (sNum > tr.endSurah || (sNum === tr.endSurah && 1 > tr.endAyah)) {
      return {
        status: 'reject',
        toast: isEn ? 'START SURAH MUST BE BEFORE TARGET END SURAH' : 'SURAH MULAI HARUS SEBELUM SURAH AKHIR TARGET'
      };
    }
    const estPg = estimatePageForSurahAyah(sNum, 1);
    const inTarget = sNum > tr.startSurah || (sNum === tr.startSurah && 1 >= tr.startAyah);
    const nextRange = normalizeTargetRange({
      ...tr,
      targetJuz: inTarget ? tr.targetJuz : 0,
      startPage: inTarget ? tr.startPage : Math.max(1, Math.min(tr.endPage, estPg)),
      startSurah: inTarget ? tr.startSurah : sNum,
      startAyah: inTarget ? tr.startAyah : 1
    });
    return {
      status: 'apply',
      patch: {
        targetRange: nextRange,
        jumpFrontier: {
          mode: cur.mode,
          currentPage: Math.max(nextRange.startPage, Math.min(nextRange.endPage, estPg)),
          subSlot: 0,
          surahNum: sNum,
          startAyah: 1
        }
      },
      rebuildSabqi: true,
      clearReview: !inTarget,
      toast: isEn
        ? `${getSurahByNumber(sNum).name.toUpperCase()} SELECTED`
        : `${getSurahByNumber(sNum).name.toUpperCase()} DIPILIH`
    };
  }

  export function planSabaqStartAyahChange(state, rawStartAyah) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const tr = cur.targetRange;
    const maxA = getSurahByNumber(cur.surahNum).ayahs;
    let a = Math.round(Number(rawStartAyah));
    if (!Number.isFinite(a) || a < 1) a = 1;
    if (a > maxA) a = maxA;
    if (cur.surahNum > tr.endSurah || (cur.surahNum === tr.endSurah && a > tr.endAyah)) {
      return {
        status: 'reject',
        toast: isEn ? 'START AYAH MUST BE BEFORE TARGET END AYAH' : 'AYAT MULAI HARUS SEBELUM AYAT AKHIR TARGET'
      };
    }
    const estPg = estimatePageForSurahAyah(cur.surahNum, a);
    const inTarget = cur.surahNum > tr.startSurah || (cur.surahNum === tr.startSurah && a >= tr.startAyah);
    const nextRange = normalizeTargetRange({
      ...tr,
      targetJuz: inTarget ? tr.targetJuz : 0,
      startPage: inTarget ? tr.startPage : Math.max(1, Math.min(tr.endPage, estPg)),
      startSurah: inTarget ? tr.startSurah : cur.surahNum,
      startAyah: inTarget ? tr.startAyah : a
    });
    return {
      status: 'apply',
      patch: {
        targetRange: nextRange,
        jumpFrontier: {
          mode: cur.mode,
          currentPage: Math.max(nextRange.startPage, Math.min(nextRange.endPage, estPg)),
          subSlot: 0,
          surahNum: cur.surahNum,
          startAyah: a
        }
      },
      rebuildSabqi: true,
      clearReview: !inTarget,
      toast: isEn ? `START AYAH ${a} SET` : `AYAT MULAI ${a} DIATUR`
    };
  }

  export function planSabaqEndSurahChange(state, rawEndSurah) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const tr = cur.targetRange;
    const endSurah = Math.max(1, Math.min(114, Math.round(Number(rawEndSurah) || 114)));
    const maxAyah = getSurahByNumber(endSurah).ayahs;
    const endAyah = endSurah === tr.endSurah ? Math.min(tr.endAyah, maxAyah) : maxAyah;
    const beforeStart = endSurah < tr.startSurah || (endSurah === tr.startSurah && endAyah < tr.startAyah);
    const beforeCur = cur.mode === 'ayah' && (endSurah < cur.surahNum || (endSurah === cur.surahNum && endAyah < cur.startAyah));
    if (beforeStart || beforeCur) {
      return {
        status: 'reject',
        toast: isEn ? 'END SURAH MUST BE AFTER CURRENT POSITION' : 'SURAH AKHIR HARUS SETELAH POSISI SAAT INI'
      };
    }
    const endPage = estimatePageForSurahAyah(endSurah, endAyah);
    const unchangedEnd = endSurah === tr.endSurah && endAyah === tr.endAyah;
    const nextRange = normalizeTargetRange({
      ...tr,
      targetJuz: unchangedEnd ? tr.targetJuz : 0,
      endSurah,
      endAyah,
      endPage: unchangedEnd ? tr.endPage : Math.max(tr.startPage, endPage)
    });
    const expandedDone = !(state && state.hifzEnabled) && cur.targetCompleted && !cur.sabaqCompleted
      && (endSurah > tr.endSurah || (endSurah === tr.endSurah && endAyah > tr.endAyah));
    const patch = { targetRange: nextRange };
    if (expandedDone) {
      const sPrev = getSurahByNumber(tr.endSurah);
      const nxt = tr.endAyah < sPrev.ayahs
        ? { s: tr.endSurah, a: tr.endAyah + 1 }
        : (tr.endSurah < 114 ? { s: tr.endSurah + 1, a: 1 } : null);
      if (nxt) {
        patch.jumpFrontier = {
          mode: cur.mode,
          currentPage: estimatePageForSurahAyah(nxt.s, nxt.a),
          subSlot: 0,
          surahNum: nxt.s,
          startAyah: nxt.a
        };
      }
    }
    return {
      status: 'apply',
      patch,
      rebuildSabqi: false,
      clearReview: false,
      toast: isEn
        ? `TARGET END ${getSurahByNumber(endSurah).name.toUpperCase()} SET`
        : `TARGET AKHIR ${getSurahByNumber(endSurah).name.toUpperCase()} DIATUR`
    };
  }

  export function planSabaqEndAyahChange(state, rawEndAyah) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const tr = cur.targetRange;
    const maxAyah = getSurahByNumber(tr.endSurah).ayahs;
    let endAyah = Math.round(Number(rawEndAyah));
    if (!Number.isFinite(endAyah) || endAyah < 1) endAyah = 1;
    endAyah = Math.min(maxAyah, endAyah);
    const beforeStart = tr.endSurah < tr.startSurah || (tr.endSurah === tr.startSurah && endAyah < tr.startAyah);
    const beforeCur = cur.mode === 'ayah' && (tr.endSurah < cur.surahNum || (tr.endSurah === cur.surahNum && endAyah < cur.startAyah));
    if (beforeStart || beforeCur) {
      return {
        status: 'reject',
        toast: isEn ? 'END AYAH MUST BE AFTER CURRENT POSITION' : 'AYAT AKHIR HARUS SETELAH POSISI SAAT INI'
      };
    }
    const endPage = estimatePageForSurahAyah(tr.endSurah, endAyah);
    const unchangedEnd = endAyah === tr.endAyah;
    const nextRange = normalizeTargetRange({
      ...tr,
      targetJuz: unchangedEnd ? tr.targetJuz : 0,
      endAyah,
      endPage: unchangedEnd ? tr.endPage : Math.max(tr.startPage, endPage)
    });
    const patch = { targetRange: nextRange };
    if (!(state && state.hifzEnabled) && cur.targetCompleted && !cur.sabaqCompleted && endAyah > tr.endAyah) {
      const sPrev = getSurahByNumber(tr.endSurah);
      const nxt = tr.endAyah < sPrev.ayahs
        ? { s: tr.endSurah, a: tr.endAyah + 1 }
        : (tr.endSurah < 114 ? { s: tr.endSurah + 1, a: 1 } : null);
      if (nxt) {
        patch.jumpFrontier = {
          mode: cur.mode,
          currentPage: estimatePageForSurahAyah(nxt.s, nxt.a),
          subSlot: 0,
          surahNum: nxt.s,
          startAyah: nxt.a
        };
      }
    }
    return {
      status: 'apply',
      patch,
      rebuildSabqi: false,
      clearReview: false,
      toast: isEn ? `END AYAH ${endAyah} SET` : `AYAT AKHIR ${endAyah} DIATUR`
    };
  }

  export function planSabaqAyahsPerDayChange(rawAyahsPerDay, lang = 'id') {
    let n = Math.round(Number(rawAyahsPerDay));
    if (!Number.isFinite(n) || n < 1) n = 1;
    if (n > 150) n = 150;
    return {
      status: 'apply',
      patch: { ayahsPerDay: n },
      rebuildSabqi: false,
      clearReview: false,
      toast: lang === 'en' ? `TARGET: ${n} ${n === 1 ? 'AYAH' : 'AYAHS'}/DAY` : `TARGET: ${n} AYAT/HARI`
    };
  }

  export function planSabaqApproxPageChange(state, rawApproxPage) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const cur = deriveActiveFrontier(state);
    const tr = cur.targetRange;
    let pg = Math.round(Number(rawApproxPage));
    if (!Number.isFinite(pg)) pg = cur.currentPage;
    pg = Math.max(tr.startPage, Math.min(tr.endPage, pg));
    const toast = isEn ? `APPROXIMATE PAGE ${pg} SET` : `HALAMAN PERKIRAAN ${pg} DIATUR`;
    if (cur.mode === 'ayah') {
      const onPage = getAyahsOnPage(pg);
      if (onPage.length > 0) {
        const clamped = onPage.filter((x) =>
          (x.s > tr.startSurah || (x.s === tr.startSurah && x.a >= tr.startAyah))
          && (x.s < tr.endSurah || (x.s === tr.endSurah && x.a <= tr.endAyah))
        );
        const pick = clamped.length
          ? clamped[0]
          : (pg <= estimatePageForSurahAyah(tr.startSurah, tr.startAyah)
              ? { s: tr.startSurah, a: tr.startAyah }
              : { s: tr.endSurah, a: tr.endAyah });
        return {
          status: 'apply',
          patch: {
            jumpFrontier: { mode: cur.mode, currentPage: pg, subSlot: 0, surahNum: pick.s, startAyah: pick.a }
          },
          rebuildSabqi: true,
          clearReview: false,
          toast
        };
      }
    }
    return {
      status: 'apply',
      patch: {
        jumpFrontier: { mode: cur.mode, currentPage: pg, subSlot: 0, surahNum: cur.surahNum, startAyah: cur.startAyah }
      },
      rebuildSabqi: true,
      clearReview: false,
      toast
    };
  }

  export function planSabaqModeChange(state, rawMode) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const newMode = String(rawMode || 'half_page');
    const modePrefix = isEn
      ? ((state && state.hifzEnabled) ? 'SABAQ MODE' : 'READING MODE')
      : ((state && state.hifzEnabled) ? 'MODE SABAQ' : 'MODE BACAAN');
    const switched = computeModeSwitchFrontier(state, newMode);
    const patch = { sabaqMode: newMode };
    if (!(state && state.hifzEnabled)) {
      patch.jumpFrontier = switched;
    }
    return {
      status: 'apply',
      patch,
      rebuildSabqi: false,
      clearReview: false,
      toast: `${modePrefix}: ${newMode.replace('_', ' ').toUpperCase()}`
    };
  }

  export function planSundaySabaqToggle(state) {
    const isEn = normalizeLang(state && state.language) === 'en';
    const nextSun = !Boolean(state && state.sundayNewSabaq);
    return {
      status: 'apply',
      patch: { sundayNewSabaq: nextSun },
      rebuildSabqi: false,
      clearReview: false,
      toast: isEn
        ? (nextSun ? 'SUNDAY: NEW SABAQ ON' : 'SUNDAY: AUDIT ONLY')
        : (nextSun ? 'MINGGU: SABAQ BARU AKTIF' : 'MINGGU: EVALUASI SAJA')
    };
  }
