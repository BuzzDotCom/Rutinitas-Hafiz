/**
 * ============================================================================
 * 2. METADATA 114 SURAH & 30 JUZ (MUSHAF MADINAH 1421H 604 HALAMAN)
 * ============================================================================
 */
// [FIX-1421H-MUSHAF-SYNC] Seluruh halaman awal surah disinkronkan dengan Mushaf Madinah 1421H (MUSHAF_PAGE_AYAH_COUNTS & quran-mushaf.json).
export const SURAHS_114 = [
  { n: 1,  name: "Al-Fatihah",   ayahs: 7,  page: 1 },
  { n: 2,  name: "Al-Baqarah",   ayahs: 286,page: 2 },
  { n: 3,  name: "Ali 'Imran",   ayahs: 200,page: 50 },
  { n: 4,  name: "An-Nisa'",     ayahs: 176,page: 77 },
  { n: 5,  name: "Al-Ma'idah",   ayahs: 120,page: 106 },
  { n: 6,  name: "Al-An'am",     ayahs: 165,page: 128 },
  { n: 7,  name: "Al-A'raf",     ayahs: 206,page: 151 },
  { n: 8,  name: "Al-Anfal",     ayahs: 75, page: 177 },
  { n: 9,  name: "At-Tawbah",    ayahs: 129,page: 187 },
  { n: 10, name: "Yunus",        ayahs: 109,page: 208 },
  { n: 11, name: "Hud",          ayahs: 123,page: 221 },
  { n: 12, name: "Yusuf",        ayahs: 111,page: 235 },
  { n: 13, name: "Ar-Ra'd",      ayahs: 43, page: 249 },
  { n: 14, name: "Ibrahim",      ayahs: 52, page: 255 },
  { n: 15, name: "Al-Hijr",      ayahs: 99, page: 262 },
  { n: 16, name: "An-Nahl",      ayahs: 128,page: 267 },
  { n: 17, name: "Al-Isra'",     ayahs: 111,page: 282 },
  { n: 18, name: "Al-Kahf",      ayahs: 110,page: 293 },
  { n: 19, name: "Maryam",       ayahs: 98, page: 305 },
  { n: 20, name: "Ta-Ha",        ayahs: 135,page: 312 },
  { n: 21, name: "Al-Anbiya'",   ayahs: 112,page: 322 },
  { n: 22, name: "Al-Hajj",      ayahs: 78, page: 332 },
  { n: 23, name: "Al-Mu'minun",  ayahs: 118,page: 342 },
  { n: 24, name: "An-Nur",       ayahs: 64, page: 350 },
  { n: 25, name: "Al-Furqan",    ayahs: 77, page: 359 },
  { n: 26, name: "Ash-Shu'ara'", ayahs: 227,page: 367 },
  { n: 27, name: "An-Naml",      ayahs: 93, page: 377 },
  { n: 28, name: "Al-Qasas",     ayahs: 88, page: 385 },
  { n: 29, name: "Al-'Ankabut",  ayahs: 69, page: 396 },
  { n: 30, name: "Ar-Rum",       ayahs: 60, page: 404 },
  { n: 31, name: "Luqman",       ayahs: 34, page: 411 },
  { n: 32, name: "As-Sajdah",    ayahs: 30, page: 415 },
  { n: 33, name: "Al-Ahzab",     ayahs: 73, page: 418 },
  { n: 34, name: "Saba'",        ayahs: 54, page: 428 },
  { n: 35, name: "Fatir",        ayahs: 45, page: 434 },
  { n: 36, name: "Ya-Sin",       ayahs: 83, page: 440 },
  { n: 37, name: "As-Saffat",    ayahs: 182,page: 446 },
  { n: 38, name: "Sad",          ayahs: 88, page: 453 },
  { n: 39, name: "Az-Zumar",     ayahs: 75, page: 458 },
  { n: 40, name: "Ghafir",       ayahs: 85, page: 467 },
  { n: 41, name: "Fussilat",     ayahs: 54, page: 477 },
  { n: 42, name: "Ash-Shura",    ayahs: 53, page: 483 },
  { n: 43, name: "Az-Zukhruf",   ayahs: 89, page: 489 },
  { n: 44, name: "Ad-Dukhan",    ayahs: 59, page: 496 },
  { n: 45, name: "Al-Jathiyah",  ayahs: 37, page: 499 },
  { n: 46, name: "Al-Ahqaf",     ayahs: 35, page: 502 },
  { n: 47, name: "Muhammad",     ayahs: 38, page: 507 },
  { n: 48, name: "Al-Fath",      ayahs: 29, page: 511 },
  { n: 49, name: "Al-Hujurat",   ayahs: 18, page: 515 },
  { n: 50, name: "Qaf",          ayahs: 45, page: 518 },
  { n: 51, name: "Adh-Dhariyat", ayahs: 60, page: 520 },
  { n: 52, name: "At-Tur",       ayahs: 49, page: 523 },
  { n: 53, name: "An-Najm",      ayahs: 62, page: 526 },
  { n: 54, name: "Al-Qamar",     ayahs: 55, page: 528 },
  { n: 55, name: "Ar-Rahman",    ayahs: 78, page: 531 },
  { n: 56, name: "Al-Waqi'ah",   ayahs: 96, page: 534 },
  { n: 57, name: "Al-Hadid",     ayahs: 29, page: 537 },
  { n: 58, name: "Al-Mujadilah", ayahs: 22, page: 542 },
  { n: 59, name: "Al-Hashr",     ayahs: 24, page: 545 },
  { n: 60, name: "Al-Mumtahanah",ayahs: 13, page: 549 },
  { n: 61, name: "As-Saff",      ayahs: 14, page: 551 },
  { n: 62, name: "Al-Jumu'ah",   ayahs: 11, page: 553 },
  { n: 63, name: "Al-Munafiqun", ayahs: 11, page: 554 },
  { n: 64, name: "At-Taghabun",  ayahs: 18, page: 556 },
  { n: 65, name: "At-Talaq",     ayahs: 12, page: 558 },
  { n: 66, name: "At-Tahrim",    ayahs: 12, page: 560 },
  { n: 67, name: "Al-Mulk",      ayahs: 30, page: 562 },
  { n: 68, name: "Al-Qalam",     ayahs: 52, page: 564 },
  { n: 69, name: "Al-Haqqah",    ayahs: 52, page: 566 },
  { n: 70, name: "Al-Ma'arij",   ayahs: 44, page: 568 },
  { n: 71, name: "Nuh",          ayahs: 28, page: 570 },
  { n: 72, name: "Al-Jinn",      ayahs: 28, page: 572 },
  { n: 73, name: "Al-Muzzammil", ayahs: 20, page: 574 },
  { n: 74, name: "Al-Muddaththir",ayahs: 56, page: 575 },
  { n: 75, name: "Al-Qiyamah",   ayahs: 40, page: 577 },
  { n: 76, name: "Al-Insan",     ayahs: 31, page: 578 },
  { n: 77, name: "Al-Mursalat",  ayahs: 50, page: 580 },
  { n: 78, name: "An-Naba'",     ayahs: 40, page: 582 },
  { n: 79, name: "An-Nazi'at",   ayahs: 46, page: 583 },
  { n: 80, name: "'Abasa",       ayahs: 42, page: 585 },
  { n: 81, name: "At-Takwir",    ayahs: 29, page: 586 },
  { n: 82, name: "Al-Infitar",   ayahs: 19, page: 587 },
  { n: 83, name: "Al-Mutaffifin",ayahs: 36, page: 587 },
  { n: 84, name: "Al-Inshiqaq",  ayahs: 25, page: 589 },
  { n: 85, name: "Al-Buruj",     ayahs: 22, page: 590 },
  { n: 86, name: "At-Tariq",     ayahs: 17, page: 591 },
  { n: 87, name: "Al-A'la",      ayahs: 19, page: 591 },
  { n: 88, name: "Al-Ghashiyah", ayahs: 26, page: 592 },
  { n: 89, name: "Al-Fajr",      ayahs: 30, page: 593 },
  { n: 90, name: "Al-Balad",     ayahs: 20, page: 594 },
  { n: 91, name: "Ash-Shams",    ayahs: 15, page: 595 },
  { n: 92, name: "Al-Layl",      ayahs: 21, page: 595 },
  { n: 93, name: "Ad-Duha",      ayahs: 11, page: 596 },
  { n: 94, name: "Ash-Sharh",    ayahs: 8,  page: 596 },
  { n: 95, name: "At-Tin",       ayahs: 8,  page: 597 },
  { n: 96, name: "Al-'Alaq",     ayahs: 19, page: 597 },
  { n: 97, name: "Al-Qadr",      ayahs: 5,  page: 598 },
  { n: 98, name: "Al-Bayyinah",  ayahs: 8,  page: 598 },
  { n: 99, name: "Az-Zalzalah",  ayahs: 8,  page: 599 },
  { n: 100,name: "Al-'Adiyat",   ayahs: 11, page: 599 },
  { n: 101,name: "Al-Qari'ah",   ayahs: 11, page: 600 },
  { n: 102,name: "At-Takathur",  ayahs: 8,  page: 600 },
  { n: 103,name: "Al-'Asr",      ayahs: 3,  page: 601 },
  { n: 104,name: "Al-Humazah",   ayahs: 9,  page: 601 },
  { n: 105,name: "Al-Fil",       ayahs: 5,  page: 601 },
  { n: 106,name: "Quraysh",      ayahs: 4,  page: 602 },
  { n: 107,name: "Al-Ma'un",     ayahs: 7,  page: 602 },
  { n: 108,name: "Al-Kawthar",   ayahs: 3,  page: 602 },
  { n: 109,name: "Al-Kafirun",   ayahs: 6,  page: 603 },
  { n: 110,name: "An-Nasr",      ayahs: 3,  page: 603 },
  { n: 111,name: "Al-Masad",     ayahs: 5,  page: 603 },
  { n: 112,name: "Al-Ikhlas",    ayahs: 4,  page: 604 },
  { n: 113,name: "Al-Falaq",     ayahs: 5,  page: 604 },
  { n: 114,name: "An-Nas",       ayahs: 6,  page: 604 }
];

export const QURAN_30_JUZ = [
  { juz: 1,  pages: '1–21',   start: 'Al-Fatihah 1:1',     end: 'Al-Baqarah 2:141' },
  { juz: 2,  pages: '22–41',  start: 'Al-Baqarah 2:142',   end: 'Al-Baqarah 2:252' },
  { juz: 3,  pages: '42–61',  start: 'Al-Baqarah 2:253',   end: "Ali 'Imran 3:92" },
  { juz: 4,  pages: '62–81',  start: "Ali 'Imran 3:93",    end: "An-Nisa' 4:23" },
  { juz: 5,  pages: '82–101', start: "An-Nisa' 4:24",      end: "An-Nisa' 4:147" },
  { juz: 6,  pages: '102–120',start: "An-Nisa' 4:148",     end: "Al-Ma'idah 5:81" },
  { juz: 7,  pages: '121–141',start: "Al-Ma'idah 5:82",    end: "Al-An'am 6:110" },
  { juz: 8,  pages: '142–161',start: "Al-An'am 6:111",     end: "Al-A'raf 7:87" },
  { juz: 9,  pages: '162–181',start: "Al-A'raf 7:88",      end: 'Al-Anfal 8:40' },
  { juz: 10, pages: '182–201',start: 'Al-Anfal 8:41',      end: 'At-Tawbah 9:92' },
  { juz: 11, pages: '201–221',start: 'At-Tawbah 9:93',     end: 'Hud 11:5' },
  { juz: 12, pages: '222–241',start: 'Hud 11:6',           end: 'Yusuf 12:52' },
  { juz: 13, pages: '242–261',start: 'Yusuf 12:53',        end: 'Ibrahim 14:52' },
  { juz: 14, pages: '262–281',start: 'Al-Hijr 15:1',       end: 'An-Nahl 16:128' },
  { juz: 15, pages: '282–301',start: "Al-Isra' 17:1",      end: 'Al-Kahf 18:74' },
  { juz: 16, pages: '302–321',start: 'Al-Kahf 18:75',      end: 'Ta-Ha 20:135' },
  { juz: 17, pages: '322–341',start: "Al-Anbiya' 21:1",    end: 'Al-Hajj 22:78' },
  { juz: 18, pages: '342–361',start: "Al-Mu'minun 23:1",   end: 'Al-Furqan 25:20' },
  { juz: 19, pages: '362–381',start: 'Al-Furqan 25:21',    end: 'An-Naml 27:55' },
  { juz: 20, pages: '382–401',start: 'An-Naml 27:56',      end: "Al-'Ankabut 29:45" },
  { juz: 21, pages: '402–421',start: "Al-'Ankabut 29:46",  end: 'Al-Ahzab 33:30' },
  { juz: 22, pages: '422–441',start: 'Al-Ahzab 33:31',     end: 'Ya-Sin 36:27' },
  { juz: 23, pages: '442–461',start: 'Ya-Sin 36:28',       end: 'Az-Zumar 39:31' },
  { juz: 24, pages: '462–481',start: 'Az-Zumar 39:32',     end: 'Fussilat 41:46' },
  { juz: 25, pages: '482–502',start: 'Fussilat 41:47',     end: 'Al-Jathiyah 45:37' },
  { juz: 26, pages: '502–521',start: 'Al-Ahqaf 46:1',      end: 'Adh-Dhariyat 51:30' },
  { juz: 27, pages: '522–541',start: 'Adh-Dhariyat 51:31', end: 'Al-Hadid 57:29' },
  { juz: 28, pages: '542–561',start: 'Al-Mujadilah 58:1',  end: 'At-Tahrim 66:12' },
  { juz: 29, pages: '562–581',start: 'Al-Mulk 67:1',       end: 'Al-Mursalat 77:50' },
  { juz: 30, pages: '582–604',start: "An-Naba' 78:1",      end: 'An-Nas 114:6' }
];

export function getSurahByNumber(num) {
  const idx = Math.max(0, Math.min(113, (Number(num) || 1) - 1));
  return SURAHS_114[idx];
}

export function parseQuranReference(reference) {
  const match = String(reference || '').match(/(\d+):(\d+)$/);
  return match ? { surahNum: Number(match[1]), ayah: Number(match[2]) } : null;
}

export function getSabaqJuzPresetPatch(juzNumber) {
  const juz = QURAN_30_JUZ.find((entry) => entry.juz === Number(juzNumber));
  if (!juz) {
    return {
      targetJuz: 0, rangeStartPage: 1, rangeEndPage: 604, currentPage: 1,
      surahNum: 1, startAyah: 1, targetStartSurahNum: 1, targetStartAyah: 1,
      targetEndSurahNum: 114, targetEndAyah: 6,
      subSlot: 0, sabaqCompleted: false, targetCompleted: false
    };
  }
  const pages = juz.pages.match(/\d+/g).map(Number);
  const start = parseQuranReference(juz.start) || { surahNum: 1, ayah: 1 };
  const end = parseQuranReference(juz.end) || { surahNum: 114, ayah: 6 };
  return {
    targetJuz: juz.juz,
    rangeStartPage: pages[0],
    rangeEndPage: pages[pages.length - 1],
    currentPage: pages[0],
    surahNum: start.surahNum,
    startAyah: start.ayah,
    targetStartSurahNum: start.surahNum,
    targetStartAyah: start.ayah,
    targetEndSurahNum: end.surahNum,
    targetEndAyah: end.ayah,
    subSlot: 0,
    sabaqCompleted: false,
    targetCompleted: false
  };
}

export const SURAH_CUM_AYAHS = (() => {
  const offsets = [0];
  let sum = 0;
  for (let i = 0; i < SURAHS_114.length; i++) {
    offsets.push(sum);
    sum += SURAHS_114[i].ayahs;
  }
  offsets.push(sum);
  return offsets;
})();

export function getCumulativeAyahIndex(surahNum, ayahNum) {
  const sNum = Math.max(1, Math.min(114, Number(surahNum) || 1));
  const sObj = getSurahByNumber(sNum);
  const aNum = Math.max(1, Math.min(sObj.ayahs, Number(ayahNum) || 1));
  return SURAH_CUM_AYAHS[sNum] + (aNum - 1);
}

// Jumlah ayat per halaman Madani Mushaf 1421H (604 halaman, total 6.236 ayat, disinkronkan dengan quran-mushaf.json)
export const MUSHAF_PAGE_AYAH_COUNTS = [
  7,5,11,8,5,8,11,9,4,8,7,7,5,5,8,4,7,7,7,8,
  7,4,8,10,6,7,5,5,4,6,6,8,5,4,5,6,3,4,8,3,
  4,4,3,5,5,5,7,1,4,9,6,7,7,8,8,7,9,9,7,6,
  8,9,8,7,6,11,8,8,5,4,8,8,7,6,8,6,6,5,3,5,
  4,3,7,4,7,7,8,6,9,5,7,5,3,7,4,8,8,6,7,6,
  7,7,8,8,5,3,3,4,4,4,6,8,5,5,4,5,7,7,6,7,
  6,7,5,8,5,5,7,8,10,9,8,9,8,7,9,5,8,9,4,7,
  9,8,6,6,7,5,4,5,6,8,11,11,8,7,6,8,6,10,6,8,
  6,8,9,16,10,7,6,6,6,4,4,7,8,9,8,11,8,8,9,8,
  7,5,7,9,8,6,6,7,7,6,5,5,4,7,7,7,7,4,7,7,
  7,6,7,5,6,5,7,6,8,6,5,8,9,11,8,9,8,10,9,9,
  8,7,7,9,9,8,8,9,9,10,7,9,11,9,10,10,8,8,7,6,
  9,11,6,9,8,9,8,8,5,8,5,10,6,8,6,5,8,6,9,9,
  10,15,16,20,19,20,15,8,12,8,8,12,10,8,7,8,6,9,8,8,
  10,7,10,10,11,11,9,8,9,11,10,8,11,11,5,7,7,11,8,8,
  13,9,14,13,11,14,13,13,13,12,19,15,25,14,13,12,11,11,15,12,
  10,10,14,11,9,13,15,9,9,11,11,5,10,8,7,8,8,9,9,8,
  6,17,10,15,17,15,15,15,14,10,10,7,4,5,7,10,5,3,5,9,
  9,12,11,12,12,10,19,20,21,23,28,25,23,24,23,21,13,9,13,9,
  11,8,13,12,10,8,8,7,7,8,7,9,11,7,7,10,8,9,7,8,
  7,7,11,11,10,9,8,9,9,10,11,8,9,6,11,9,10,6,9,7,
  8,5,8,7,4,8,11,7,7,8,9,8,9,9,8,7,12,8,6,13,
  15,13,14,16,13,24,27,25,26,24,27,29,16,10,16,19,22,10,5,11,
  10,9,7,9,11,7,8,9,9,8,7,9,9,8,11,8,11,9,9,9,
  8,8,10,5,7,9,13,7,12,12,11,14,13,13,16,18,21,20,13,9,
  10,10,9,6,8,7,11,8,10,9,9,6,8,5,5,7,7,15,20,16,
  24,21,23,17,18,26,18,24,21,22,24,23,28,25,34,26,23,8,7,6,
  5,6,5,10,4,6,7,8,5,6,7,9,8,7,7,9,9,5,7,7,
  5,12,14,20,26,18,27,27,30,14,18,13,15,19,19,29,28,26,20,25,
  31,30,26,30,40,31,23,29,27,23,27,31,26,26,26,25,26,17,16,25,
  17,14,14,15
];

// Indeks 1-based: [MUSHAF_PAGE_START_CUM[page], MUSHAF_PAGE_START_CUM[page + 1]) untuk halaman 1..604
export const MUSHAF_PAGE_START_CUM = (() => {
  const starts = [0, 0];
  let sum = 0;
  for (let i = 0; i < MUSHAF_PAGE_AYAH_COUNTS.length; i += 1) {
    sum += MUSHAF_PAGE_AYAH_COUNTS[i];
    starts.push(sum);
  }
  return starts;
})();

export const JUZ_START_CUM = (() => {
  const starts = [0];
  for (let i = 0; i < QURAN_30_JUZ.length; i += 1) {
    const ref = parseQuranReference(QURAN_30_JUZ[i].start);
    starts.push(ref ? getCumulativeAyahIndex(ref.surahNum, ref.ayah) : 0);
  }
  starts.push(6236);
  return starts;
})();

export function getJuzNumberForSurahAyah(surahNum, ayahNum) {
  const c = getCumulativeAyahIndex(surahNum, ayahNum);
  let lo = 1;
  let hi = 30;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (JUZ_START_CUM[mid] <= c && c < JUZ_START_CUM[mid + 1]) return mid;
    if (c < JUZ_START_CUM[mid]) hi = mid - 1;
    else lo = mid + 1;
  }
  return 30;
}

export function getSurahAyahFromCumIndex(cumIdx) {
  const c = Math.max(0, Math.min(6235, Math.floor(Number(cumIdx) || 0)));
  let lo = 1;
  let hi = 114;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (SURAH_CUM_AYAHS[mid] <= c && c < SURAH_CUM_AYAHS[mid + 1]) {
      return { s: mid, a: (c - SURAH_CUM_AYAHS[mid]) + 1 };
    }
    if (c < SURAH_CUM_AYAHS[mid]) hi = mid - 1;
    else lo = mid + 1;
  }
  return { s: 114, a: 6 };
}

export function estimatePageForSurahAyah(surahNum, ayahNum) {
  const targetCum = getCumulativeAyahIndex(surahNum, ayahNum);
  let lo = 1;
  let hi = 604;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (MUSHAF_PAGE_START_CUM[mid] <= targetCum && targetCum < MUSHAF_PAGE_START_CUM[mid + 1]) {
      return mid;
    }
    if (targetCum < MUSHAF_PAGE_START_CUM[mid]) hi = mid - 1;
    else lo = mid + 1;
  }
  return 604;
}

export function getAyahsOnPage(page) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const startCum = MUSHAF_PAGE_START_CUM[pg];
  const endCum = MUSHAF_PAGE_START_CUM[pg + 1];
  const list = [];
  const first = getSurahAyahFromCumIndex(startCum);
  let sNum = first.s;
  let aNum = first.a;
  let maxA = getSurahByNumber(sNum).ayahs;
  for (let c = startCum; c < endCum; c += 1) {
    list.push({ s: sNum, a: aNum });
    aNum += 1;
    if (aNum > maxA && sNum < 114) {
      sNum += 1;
      aNum = 1;
      maxA = getSurahByNumber(sNum).ayahs;
    }
  }
  return list;
}

export function getPageEdgeAyah(page, edge) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const startCum = MUSHAF_PAGE_START_CUM[pg];
  const endCum = MUSHAF_PAGE_START_CUM[pg + 1];
  if (endCum > startCum) {
    return getSurahAyahFromCumIndex(edge === 'end' ? endCum - 1 : startCum);
  }
  const nearest = SURAHS_114.reduce((best, surah) => surah.page <= pg ? surah : best, SURAHS_114[0]);
  return { s: nearest.n, a: edge === 'end' ? nearest.ayahs : 1 };
}

export function getJuzNumberForPage(pg) {
  const found = QURAN_30_JUZ.find((j) => {
    const [a, b] = j.pages.split('–').map(Number);
    return pg >= a && pg <= b;
  });
  return found ? found.juz : 1;
}

// [FIX-SHARED-PAGE-SURAH-RANGE] Gunakan batas ayat aktual awal/akhir halaman agar halaman bersama
// (mis. Hal. 293 yang diawali Al-Isra' sebelum Al-Kahf, atau Hal. 604) tidak kehilangan surah pembuka.
export function getSurahRangeForPages(firstPg, lastPg) {
  const p1 = Math.max(1, Math.min(604, Math.round(Number(firstPg) || 1)));
  const p2 = Math.max(p1, Math.min(604, Math.round(Number(lastPg) || p1)));
  const firstS = getSurahByNumber(getPageEdgeAyah(p1, 'start').s);
  const lastS = getSurahByNumber(getPageEdgeAyah(p2, 'end').s);
  return firstS.n === lastS.n ? firstS.name : `${firstS.name} → ${lastS.name}`;
}
