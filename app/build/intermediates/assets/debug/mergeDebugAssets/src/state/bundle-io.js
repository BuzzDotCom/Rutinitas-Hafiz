import { SCHEMA_VERSION, ROUTINE_PROFILE_IDS, PRAYER_METHODS } from './constants.js';
import { getSurahByNumber, getCumulativeAyahIndex } from '../data/mushaf.js';
import { normalizeSabaqState, getPageLineBounds, normalizeConservedPartialSpan } from '../domain/sabaq-engine.js';
import { normalizeSabqiRecord, getValidSabqiHistory } from '../domain/sabqi-engine.js';

// [FIX-STRICT-BUNDLE-VALIDATION] Helper lintas-realm (aman terhadap VM/test harness tanpa instanceof Object).
export function isPlainJsonObject(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

export function validateScheduleBundle(bundle) {
  const errors = [];
  if (!isPlainJsonObject(bundle)) {
    return ['Bundel JSON tidak valid: diharapkan objek JSON.'];
  }
  if (typeof bundle.schemaVersion !== 'number' || bundle.schemaVersion !== SCHEMA_VERSION) {
    return [`Versi skema JSON tidak didukung (wajib v${SCHEMA_VERSION}).`];
  }

  // [FIX-STRICT-BUNDLE-VALIDATION] Tolak kunci teratas yang tidak dikenal (mis. hifz/sabaq yang salah ditempatkan di root)
  // agar JSON berstruktur salah tidak pernah dianggap valid sambil mengabaikan progres Hifz.
  const ALLOWED_BUNDLE_KEYS = new Set([
    'schemaVersion', 'exportedAt', 'appearanceSettings', 'activeRoutineProfileId',
    'routineProfiles', 'customRoutines', 'hifzProgress', 'prayerSettings'
  ]);
  const unknownTop = Object.keys(bundle).filter((k) => !ALLOWED_BUNDLE_KEYS.has(k));
  if (unknownTop.length > 0) {
    errors.push(`Kunci teratas JSON tidak dikenal: ${unknownTop.join(', ')}.`);
  }

  if (bundle.customRoutines === undefined && bundle.routineProfiles === undefined
      && bundle.hifzProgress === undefined && bundle.prayerSettings === undefined) {
    errors.push('File JSON tidak memuat data profil aktivitas, rutinitas, atau progres Hifz.');
  }

  const isStrictInt = (v, lo, hi) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
  const isStrictFiniteNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

  if (bundle.exportedAt !== undefined && (typeof bundle.exportedAt !== 'string' || !bundle.exportedAt.trim())) {
    errors.push('exportedAt harus berupa string tanggal ISO yang tidak kosong.');
  }
  if (bundle.activeRoutineProfileId !== undefined && !ROUTINE_PROFILE_IDS.includes(bundle.activeRoutineProfileId)) {
    errors.push('activeRoutineProfileId harus bernilai profile_1, profile_2, atau profile_3.');
  }

  if (bundle.appearanceSettings !== undefined) {
    if (!isPlainJsonObject(bundle.appearanceSettings) || Object.keys(bundle.appearanceSettings).length === 0) {
      errors.push('appearanceSettings harus berupa objek tidak kosong.');
    } else {
      const unknownApp = Object.keys(bundle.appearanceSettings).filter((k) => k !== 'themePreference');
      if (unknownApp.length > 0) errors.push(`appearanceSettings: kunci tidak dikenal (${unknownApp.join(', ')}).`);
      if (bundle.appearanceSettings.themePreference !== undefined
          && !['system', 'light', 'dark'].includes(bundle.appearanceSettings.themePreference)) {
        errors.push('appearanceSettings.themePreference harus bernilai system, light, atau dark.');
      }
    }
  }

  const ALLOWED_ROUTINE_KEYS = new Set([
    'id', 'title', 'protocol', 'anchor', 'windowMins', 'durationMins',
    'isFlexible', 'startGated', 'includeHifzTarget', 'isCommute',
    'conflictPolicy', 'layer', 'daysOfWeek', 'enabled'
  ]);
  const ALLOWED_ANCHOR_KEYS = {
    fixed: new Set(['type', 'time']),
    prayer: new Set(['type', 'prayer', 'offsetMins']),
    after_block: new Set(['type', 'blockId', 'offsetMins'])
  };

  const checkRoutineArray = (arr, label) => {
    const seen = new Set();
    arr.forEach((r, idx) => {
      if (!isPlainJsonObject(r) || typeof r.id !== 'string' || !r.id.trim() || typeof r.title !== 'string' || !r.title.trim()) {
        errors.push(`${label}[${idx}]: wajib memiliki id dan title bertipe string tidak kosong.`);
        return;
      }
      const unknownR = Object.keys(r).filter((k) => !ALLOWED_ROUTINE_KEYS.has(k));
      if (unknownR.length > 0) errors.push(`${label}[${idx}] (${r.id}): kunci tidak dikenal (${unknownR.join(', ')}).`);
      if (r.protocol !== undefined && typeof r.protocol !== 'string') {
        errors.push(`${label}[${idx}] (${r.id}): protocol harus bertipe string.`);
      }
      if (!isPlainJsonObject(r.anchor) || !['fixed', 'prayer', 'after_block'].includes(r.anchor.type)) {
        errors.push(`${label}[${idx}] (${r.id}): wajib memiliki objek anchor kanonik.`);
      } else {
        const aType = r.anchor.type;
        const unknownA = Object.keys(r.anchor).filter((k) => !ALLOWED_ANCHOR_KEYS[aType].has(k));
        if (unknownA.length > 0) errors.push(`${label}[${idx}] (${r.id}): kunci anchor tidak dikenal (${unknownA.join(', ')}).`);
        if (aType === 'fixed') {
          if (typeof r.anchor.time !== 'string' || !HHMM_RE.test(r.anchor.time)) {
            errors.push(`${label}[${idx}] (${r.id}): anchor.time harus berformat HH:MM.`);
          }
        } else if (aType === 'prayer') {
          if (!['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'].includes(r.anchor.prayer)) {
            errors.push(`${label}[${idx}] (${r.id}): anchor.prayer tidak valid.`);
          }
          if (r.anchor.offsetMins !== undefined && !isStrictInt(r.anchor.offsetMins, -120, 240)) {
            errors.push(`${label}[${idx}] (${r.id}): anchor.offsetMins harus bilangan bulat -120..240.`);
          }
        } else if (aType === 'after_block') {
          if (typeof r.anchor.blockId !== 'string' || !r.anchor.blockId.trim()) {
            errors.push(`${label}[${idx}] (${r.id}): anchor.blockId wajib string tidak kosong.`);
          }
          if (r.anchor.offsetMins !== undefined && !isStrictInt(r.anchor.offsetMins, 0, 240)) {
            errors.push(`${label}[${idx}] (${r.id}): anchor.offsetMins harus bilangan bulat 0..240.`);
          }
        }
      }
      if (seen.has(r.id)) errors.push(`${label} (${r.id}): duplikasi id aktivitas.`);
      else seen.add(r.id);
      if (r.windowMins !== undefined && !isStrictInt(r.windowMins, 5, 480)) {
        errors.push(`${label}[${idx}] (${r.id}): windowMins harus bilangan bulat 5..480.`);
      }
      if (r.durationMins !== undefined && !isStrictInt(r.durationMins, 1, 480)) {
        errors.push(`${label}[${idx}] (${r.id}): durationMins harus bilangan bulat 1..480.`);
      }
      if (isStrictInt(r.windowMins, 5, 480) && isStrictInt(r.durationMins, 1, 480) && r.durationMins > r.windowMins) {
        errors.push(`${label}[${idx}] (${r.id}): durationMins tidak boleh melebihi windowMins.`);
      }
      ['isFlexible', 'startGated', 'includeHifzTarget', 'isCommute', 'enabled'].forEach((bk) => {
        if (r[bk] !== undefined && typeof r[bk] !== 'boolean') {
          errors.push(`${label}[${idx}] (${r.id}): ${bk} harus bertipe boolean.`);
        }
      });
      if (r.conflictPolicy !== undefined && !['shift', 'skip_if_busy', 'strict'].includes(r.conflictPolicy)) {
        errors.push(`${label}[${idx}] (${r.id}): conflictPolicy tidak valid.`);
      }
      if (r.layer !== undefined && r.layer !== 'custom') {
        errors.push(`${label}[${idx}] (${r.id}): layer harus bernilai custom.`);
      }
      if (r.daysOfWeek !== undefined) {
        const validDays = Array.isArray(r.daysOfWeek) && r.daysOfWeek.length > 0
          && r.daysOfWeek.every((d) => isStrictInt(d, 0, 6))
          && new Set(r.daysOfWeek).size === r.daysOfWeek.length;
        if (!validDays) errors.push(`${label}[${idx}] (${r.id}): daysOfWeek harus array angka unik 0–6 yang tidak kosong.`);
      }
    });
  };

  if (bundle.routineProfiles !== undefined) {
    if (!isPlainJsonObject(bundle.routineProfiles) || Object.keys(bundle.routineProfiles).length === 0) {
      errors.push('routineProfiles harus berupa objek tidak kosong.');
    } else {
      Object.entries(bundle.routineProfiles).forEach(([pid, prof]) => {
        if (!ROUTINE_PROFILE_IDS.includes(pid)) {
          errors.push(`routineProfiles.${pid}: kunci profil tidak dikenal.`);
          return;
        }
        if (!isPlainJsonObject(prof) || !Array.isArray(prof.customRoutines)) {
          errors.push(`routineProfiles.${pid}: harus memiliki array customRoutines.`);
          return;
        }
        const unknownProf = Object.keys(prof).filter((k) => k !== 'name' && k !== 'customRoutines');
        if (unknownProf.length > 0) errors.push(`routineProfiles.${pid}: kunci tidak dikenal (${unknownProf.join(', ')}).`);
        if (prof.name !== undefined && (typeof prof.name !== 'string' || !prof.name.trim())) {
          errors.push(`routineProfiles.${pid}.name harus berupa string tidak kosong.`);
        }
        checkRoutineArray(prof.customRoutines, `routineProfiles.${pid}.customRoutines`);
      });
      if (bundle.activeRoutineProfileId !== undefined
          && ROUTINE_PROFILE_IDS.includes(bundle.activeRoutineProfileId)
          && !Object.prototype.hasOwnProperty.call(bundle.routineProfiles, bundle.activeRoutineProfileId)) {
        errors.push(`routineProfiles harus memuat profil aktif ${bundle.activeRoutineProfileId}.`);
      }
    }
  }
  if (bundle.customRoutines !== undefined) {
    if (!Array.isArray(bundle.customRoutines)) errors.push('customRoutines harus berupa array.');
    else checkRoutineArray(bundle.customRoutines, 'customRoutines');
  }

  // [FIX-STRICT-BUNDLE-VALIDATION] Validasi menyeluruh hifzProgress (kunci, tipe, rentang, sabqiHistory, conservedPartialSpans)
  // agar JSON yang keliru tidak pernah lolos validasi lalu hilang diam-diam saat di-import/di-sanitize.
  if (bundle.hifzProgress !== undefined) {
    const hp = bundle.hifzProgress;
    const ALLOWED_HIFZ_KEYS = new Set([
      'hifzEnabled', 'phaseDay', 'sabaq', 'sabqiHistory', 'conservedPartialSpans',
      'priorJuzList', 'sabaqFrozen', 'sabaqManualFrozen',
      'lvPace', 'lvMaghribEnabled', 'HighVolumeJuzPerDay', 'HighVolumeMaghribOn',
      'lvManzilPage', 'hvNextJuz'
    ]);
    const ALLOWED_SABAQ_KEYS = new Set([
      'mode', 'currentPage', 'subSlot', 'pagesPerDay', 'surahNum', 'startAyah',
      'targetStartSurahNum', 'targetStartAyah', 'targetEndSurahNum', 'targetEndAyah',
      'targetJuz', 'rangeStartPage', 'rangeEndPage', 'ayahsPerDay',
      'sundayNewSabaq', 'sabaqCompleted', 'targetCompleted'
    ]);
    const ALLOWED_SABQI_KEYS = new Set([
      'mode', 'approxPage', 'startPage', 'endPage', 'startLine', 'endLine',
      'subSlot', 'isFullPage', 'segments', 'ayahCount', 'sabqiDays', 'unitShort'
    ]);
    const ALLOWED_SPAN_KEYS = new Set(['page', 'startLine', 'endLine', 'from', 'to', 'label']);
    const VALID_MODES = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];

    if (!isPlainJsonObject(hp) || Object.keys(hp).length === 0) {
      errors.push('hifzProgress harus berupa objek tidak kosong.');
    } else {
      const unknownHp = Object.keys(hp).filter((k) => !ALLOWED_HIFZ_KEYS.has(k));
      if (unknownHp.length > 0) errors.push(`hifzProgress: kunci tidak dikenal (${unknownHp.join(', ')}).`);

      ['hifzEnabled', 'sabaqFrozen', 'sabaqManualFrozen', 'lvMaghribEnabled', 'HighVolumeMaghribOn'].forEach((bk) => {
        if (hp[bk] !== undefined && typeof hp[bk] !== 'boolean') {
          errors.push(`hifzProgress.${bk} harus bertipe boolean.`);
        }
      });
      if (hp.phaseDay !== undefined && !isStrictInt(hp.phaseDay, 1, 9999)) {
        errors.push('hifzProgress.phaseDay harus bilangan bulat 1..9999.');
      }
      if (hp.lvPace !== undefined && hp.lvPace !== 10 && hp.lvPace !== 20) {
        errors.push('hifzProgress.lvPace harus bernilai 10 atau 20.');
      }
      if (hp.HighVolumeJuzPerDay !== undefined && hp.HighVolumeJuzPerDay !== 1 && hp.HighVolumeJuzPerDay !== 2) {
        errors.push('hifzProgress.HighVolumeJuzPerDay harus bernilai 1 atau 2.');
      }
      if (hp.lvManzilPage !== undefined && hp.lvManzilPage !== null && !isStrictInt(hp.lvManzilPage, 1, 604)) {
        errors.push('hifzProgress.lvManzilPage harus null atau bilangan bulat 1..604.');
      }
      if (hp.hvNextJuz !== undefined && hp.hvNextJuz !== null && !isStrictInt(hp.hvNextJuz, 1, 31)) {
        errors.push('hifzProgress.hvNextJuz harus null atau bilangan bulat 1..31.');
      }
      if (hp.priorJuzList !== undefined) {
        const validPrior = Array.isArray(hp.priorJuzList)
          && hp.priorJuzList.every((j) => isStrictInt(j, 1, 30))
          && new Set(hp.priorJuzList).size === hp.priorJuzList.length;
        if (!validPrior) errors.push('hifzProgress.priorJuzList harus array bilangan bulat unik 1..30.');
      }

      if (!isPlainJsonObject(hp.sabaq) || Object.keys(hp.sabaq).length === 0) {
        errors.push('hifzProgress.sabaq wajib berupa objek yang valid.');
      } else {
        const sb = hp.sabaq;
        const unknownSb = Object.keys(sb).filter((k) => !ALLOWED_SABAQ_KEYS.has(k));
        if (unknownSb.length > 0) errors.push(`hifzProgress.sabaq: kunci tidak dikenal (${unknownSb.join(', ')}).`);
        if (typeof sb.mode !== 'string' || !VALID_MODES.includes(sb.mode)) {
          errors.push('hifzProgress.sabaq.mode tidak valid.');
        } else {
          const maxSlot = sb.mode === 'quarter_page' ? 3 : (sb.mode === 'half_page' ? 1 : 0);
          if (sb.subSlot !== undefined && !isStrictInt(sb.subSlot, 0, maxSlot)) {
            errors.push(`hifzProgress.sabaq.subSlot tidak valid untuk mode ${sb.mode}.`);
          }
        }
        if (sb.currentPage === undefined && sb.surahNum === undefined && sb.rangeStartPage === undefined
            && !isStrictInt(sb.targetJuz, 1, 30)) {
          errors.push('hifzProgress.sabaq wajib memuat posisi hafalan (currentPage/surahNum/rangeStartPage/targetJuz).');
        }
        ['currentPage', 'rangeStartPage', 'rangeEndPage'].forEach((pk) => {
          if (sb[pk] !== undefined && !isStrictInt(sb[pk], 1, 604)) {
            errors.push(`hifzProgress.sabaq.${pk} harus bilangan bulat 1..604.`);
          }
        });
        if (sb.pagesPerDay !== undefined && !isStrictInt(sb.pagesPerDay, 1, 20)) {
          errors.push('hifzProgress.sabaq.pagesPerDay harus bilangan bulat 1..20.');
        }
        if (sb.ayahsPerDay !== undefined && !isStrictInt(sb.ayahsPerDay, 1, 150)) {
          errors.push('hifzProgress.sabaq.ayahsPerDay harus bilangan bulat 1..150.');
        }
        if (sb.targetJuz !== undefined && !isStrictInt(sb.targetJuz, 0, 30)) {
          errors.push('hifzProgress.sabaq.targetJuz harus bilangan bulat 0..30.');
        }
        ['surahNum', 'targetStartSurahNum', 'targetEndSurahNum'].forEach((sk) => {
          if (sb[sk] !== undefined && !isStrictInt(sb[sk], 1, 114)) {
            errors.push(`hifzProgress.sabaq.${sk} harus bilangan bulat 1..114.`);
          }
        });
        [
          ['startAyah', 'surahNum'],
          ['targetStartAyah', 'targetStartSurahNum'],
          ['targetEndAyah', 'targetEndSurahNum']
        ].forEach(([ak, sk]) => {
          if (sb[ak] !== undefined) {
            const maxA = isStrictInt(sb[sk], 1, 114) ? getSurahByNumber(sb[sk]).ayahs : 286;
            if (!isStrictInt(sb[ak], 1, maxA)) errors.push(`hifzProgress.sabaq.${ak} harus bilangan bulat 1..${maxA}.`);
          }
        });
        ['sundayNewSabaq', 'sabaqCompleted', 'targetCompleted'].forEach((bk) => {
          if (sb[bk] !== undefined && typeof sb[bk] !== 'boolean') {
            errors.push(`hifzProgress.sabaq.${bk} harus bertipe boolean.`);
          }
        });
      }

      if (hp.sabqiHistory !== undefined) {
        if (!Array.isArray(hp.sabqiHistory)) {
          errors.push('hifzProgress.sabqiHistory harus berupa array.');
        } else if (hp.sabqiHistory.length > 7) {
          errors.push('hifzProgress.sabqiHistory maksimal 7 item.');
        } else {
          hp.sabqiHistory.forEach((item, idx) => {
            if (!isPlainJsonObject(item)) {
              errors.push(`hifzProgress.sabqiHistory[${idx}]: harus berupa objek.`);
              return;
            }
            const unknownIt = Object.keys(item).filter((k) => !ALLOWED_SABQI_KEYS.has(k));
            if (unknownIt.length > 0) errors.push(`hifzProgress.sabqiHistory[${idx}]: kunci tidak dikenal (${unknownIt.join(', ')}).`);
            if (typeof item.mode !== 'string' || !VALID_MODES.includes(item.mode)) {
              errors.push(`hifzProgress.sabqiHistory[${idx}].mode tidak valid.`);
            } else {
              const maxItemSlot = item.mode === 'quarter_page' ? 3 : (item.mode === 'half_page' ? 1 : 0);
              if (item.subSlot !== undefined && !isStrictInt(item.subSlot, 0, maxItemSlot)) {
                errors.push(`hifzProgress.sabqiHistory[${idx}].subSlot tidak valid.`);
              }
            }
            ['approxPage', 'startPage', 'endPage'].forEach((pk) => {
              if (item[pk] !== undefined && !isStrictInt(item[pk], 1, 604)) {
                errors.push(`hifzProgress.sabqiHistory[${idx}].${pk} tidak valid.`);
              }
            });
            if (item.sabqiDays !== undefined && !isStrictInt(item.sabqiDays, 0, 6)) {
              errors.push(`hifzProgress.sabqiHistory[${idx}].sabqiDays harus bilangan bulat 0..6.`);
            }
            if (item.unitShort !== undefined && (typeof item.unitShort !== 'string' || !item.unitShort.trim())) {
              errors.push(`hifzProgress.sabqiHistory[${idx}].unitShort harus string tidak kosong.`);
            }
            if (item.isFullPage !== undefined && typeof item.isFullPage !== 'boolean') {
              errors.push(`hifzProgress.sabqiHistory[${idx}].isFullPage harus bertipe boolean.`);
            }
            if (item.ayahCount !== undefined && !isStrictInt(item.ayahCount, item.mode === 'ayah' ? 1 : 0, 6236)) {
              errors.push(`hifzProgress.sabqiHistory[${idx}].ayahCount tidak valid.`);
            }
            if (item.mode === 'ayah') {
              if ((item.startLine !== undefined && item.startLine !== null) || (item.endLine !== undefined && item.endLine !== null)) {
                errors.push(`hifzProgress.sabqiHistory[${idx}]: mode ayah tidak memakai startLine/endLine.`);
              }
              if (!Array.isArray(item.segments) || item.segments.length === 0) {
                errors.push(`hifzProgress.sabqiHistory[${idx}]: mode ayah wajib memiliki array segments tidak kosong.`);
              } else {
                item.segments.forEach((seg, sIdx) => {
                  if (!isPlainJsonObject(seg)) {
                    errors.push(`hifzProgress.sabqiHistory[${idx}].segments[${sIdx}] harus objek.`);
                    return;
                  }
                  const unkSeg = Object.keys(seg).filter((k) => !['surahNum', 'startAyah', 'endAyah'].includes(k));
                  if (unkSeg.length > 0) errors.push(`hifzProgress.sabqiHistory[${idx}].segments[${sIdx}] kunci tidak dikenal.`);
                  if (!isStrictInt(seg.surahNum, 1, 114)) {
                    errors.push(`hifzProgress.sabqiHistory[${idx}].segments[${sIdx}].surahNum tidak valid.`);
                    return;
                  }
                  const maxA = getSurahByNumber(seg.surahNum).ayahs;
                  if (!isStrictInt(seg.startAyah, 1, maxA) || !isStrictInt(seg.endAyah, seg.startAyah, maxA)) {
                    errors.push(`hifzProgress.sabqiHistory[${idx}].segments[${sIdx}] rentang ayat tidak valid.`);
                  }
                });
              }
            } else {
              if (item.segments !== undefined && item.segments !== null) {
                errors.push(`hifzProgress.sabqiHistory[${idx}]: mode non-ayah tidak memakai segments.`);
              }
              const sPg = item.startPage !== undefined ? item.startPage : item.approxPage;
              if (!isStrictInt(sPg, 1, 604)) {
                errors.push(`hifzProgress.sabqiHistory[${idx}]: wajib memiliki startPage atau approxPage 1..604.`);
              } else {
                const pgTotal = getPageLineBounds(sPg).totalLines;
                if (item.mode === 'multi_page') {
                  if (!isStrictInt(item.endPage, sPg, 604)) {
                    errors.push(`hifzProgress.sabqiHistory[${idx}]: mode multi_page wajib memiliki endPage >= startPage.`);
                  }
                } else if (item.mode === 'quarter_page' || item.mode === 'half_page') {
                  const hasLines = isStrictInt(item.startLine, 1, pgTotal) && isStrictInt(item.endLine, item.startLine, pgTotal);
                  const maxSlot = item.mode === 'quarter_page' ? 3 : 1;
                  const hasSlot = isStrictInt(item.subSlot, 0, maxSlot);
                  if (!hasLines && !hasSlot) {
                    errors.push(`hifzProgress.sabqiHistory[${idx}]: mode ${item.mode} wajib memiliki koordinat baris/slot yang valid.`);
                  }
                  if ((item.startLine !== undefined && item.startLine !== null && !isStrictInt(item.startLine, 1, pgTotal))
                      || (item.endLine !== undefined && item.endLine !== null && !isStrictInt(item.endLine, 1, pgTotal))) {
                    errors.push(`hifzProgress.sabqiHistory[${idx}]: baris melebihi batas halaman.`);
                  }
                }
              }
            }
            if (!normalizeSabqiRecord(item, null)) {
              errors.push(`hifzProgress.sabqiHistory[${idx}]: format entri Sabqi v10 tidak valid.`);
            }
          });
        }
      }

      if (hp.conservedPartialSpans !== undefined) {
        if (!isPlainJsonObject(hp.conservedPartialSpans)) {
          errors.push('hifzProgress.conservedPartialSpans harus berupa objek.');
        } else {
          Object.entries(hp.conservedPartialSpans).forEach(([pgKey, spVal]) => {
            if (!/^[1-9]\d*$/.test(pgKey) || !isStrictInt(Number(pgKey), 1, 604)) {
              errors.push(`hifzProgress.conservedPartialSpans.${pgKey}: kunci halaman harus 1..604.`);
              return;
            }
            const pg = Number(pgKey);
            const pgTotal = getPageLineBounds(pg).totalLines;
            if (!isPlainJsonObject(spVal)) {
              errors.push(`hifzProgress.conservedPartialSpans.${pgKey}: nilai harus berupa objek.`);
              return;
            }
            const unkSp = Object.keys(spVal).filter((k) => !ALLOWED_SPAN_KEYS.has(k));
            if (unkSp.length > 0) errors.push(`hifzProgress.conservedPartialSpans.${pgKey}: kunci tidak dikenal (${unkSp.join(', ')}).`);
            if (spVal.page !== undefined && spVal.page !== pg) {
              errors.push(`hifzProgress.conservedPartialSpans.${pgKey}.page tidak cocok dengan kunci.`);
            }
            if (spVal.label !== undefined && (typeof spVal.label !== 'string' || !spVal.label.trim())) {
              errors.push(`hifzProgress.conservedPartialSpans.${pgKey}.label tidak valid.`);
            }
            const hasLineBounds = isStrictInt(spVal.startLine, 1, pgTotal) && isStrictInt(spVal.endLine, spVal.startLine, pgTotal)
              && (spVal.from === undefined || spVal.from === null) && (spVal.to === undefined || spVal.to === null);
            let hasAyahBounds = false;
            if (isPlainJsonObject(spVal.from) && isPlainJsonObject(spVal.to)
                && Object.keys(spVal.from).every((k) => k === 's' || k === 'a')
                && Object.keys(spVal.to).every((k) => k === 's' || k === 'a')
                && (spVal.startLine === undefined || spVal.startLine === null)
                && (spVal.endLine === undefined || spVal.endLine === null)
                && isStrictInt(spVal.from.s, 1, 114) && isStrictInt(spVal.to.s, 1, 114)) {
              const maxFromA = getSurahByNumber(spVal.from.s).ayahs;
              const maxToA = getSurahByNumber(spVal.to.s).ayahs;
              if (isStrictInt(spVal.from.a, 1, maxFromA) && isStrictInt(spVal.to.a, 1, maxToA)
                  && getCumulativeAyahIndex(spVal.from.s, spVal.from.a) <= getCumulativeAyahIndex(spVal.to.s, spVal.to.a)) {
                hasAyahBounds = true;
              }
            }
            if ((!hasLineBounds && !hasAyahBounds) || !normalizeConservedPartialSpan(spVal, pg)) {
              errors.push(`hifzProgress.conservedPartialSpans.${pgKey}: wajib memiliki rentang baris atau ayat yang valid.`);
            }
          });
        }
      }

      if (errors.length === 0 && isPlainJsonObject(hp.sabaq) && VALID_MODES.includes(hp.sabaq.mode)) {
        const rawRS = hp.sabaq.rangeStartPage;
        const rawRE = hp.sabaq.rangeEndPage;
        const canCheckScope = (rawRS === undefined && rawRE === undefined)
          || (isStrictInt(rawRS, 1, 604) && isStrictInt(rawRE, rawRS, 604));
        if (canCheckScope) {
          const normSabaq = normalizeSabaqState(hp.sabaq);
          if (Array.isArray(hp.sabqiHistory) && hp.sabqiHistory.length > 0) {
            const normSabqi = hp.sabqiHistory.map((item) => normalizeSabqiRecord(item, null)).filter(Boolean);
            if (normSabqi.length !== hp.sabqiHistory.length
                || getValidSabqiHistory(normSabqi, normSabaq).length !== hp.sabqiHistory.length) {
              errors.push('hifzProgress.sabqiHistory tidak konsisten dengan rentang atau posisi sabaq.');
            }
          }
          if (isPlainJsonObject(hp.conservedPartialSpans)) {
            const maxConservedPg = (normSabaq.sabaqCompleted || normSabaq.targetCompleted)
              ? normSabaq.rangeEndPage
              : normSabaq.currentPage;
            Object.keys(hp.conservedPartialSpans).forEach((pgKey) => {
              const pg = Number(pgKey);
              if (isStrictInt(pg, 1, 604) && (pg < normSabaq.rangeStartPage || pg > maxConservedPg)) {
                errors.push(`hifzProgress.conservedPartialSpans.${pgKey}: berada di luar posisi hafalan sabaq (${normSabaq.rangeStartPage}–${maxConservedPg}).`);
              }
            });
          }
        }
      }
    }
  }

  if (bundle.prayerSettings !== undefined) {
    const ps = bundle.prayerSettings;
    const ALLOWED_PRAYER_KEYS = new Set(['prayerSource', 'manualPrayerTimes', 'gpsLocation', 'gpsMethod', 'subuhOffsetMins']);
    if (!isPlainJsonObject(ps) || Object.keys(ps).length === 0) {
      errors.push('prayerSettings harus berupa objek tidak kosong.');
    } else {
      const unkPs = Object.keys(ps).filter((k) => !ALLOWED_PRAYER_KEYS.has(k));
      if (unkPs.length > 0) errors.push(`prayerSettings: kunci tidak dikenal (${unkPs.join(', ')}).`);
      if (ps.prayerSource !== undefined && !['manual', 'gps', 'fixed'].includes(ps.prayerSource)) {
        errors.push('prayerSettings.prayerSource tidak valid.');
      }
      if (ps.gpsMethod !== undefined && (typeof ps.gpsMethod !== 'string' || !PRAYER_METHODS[ps.gpsMethod])) {
        errors.push('prayerSettings.gpsMethod tidak valid.');
      }
      if (ps.subuhOffsetMins !== undefined && !isStrictInt(ps.subuhOffsetMins, 0, 120)) {
        errors.push('prayerSettings.subuhOffsetMins harus bilangan bulat 0..120.');
      }
      if (ps.manualPrayerTimes !== undefined) {
        if (!isPlainJsonObject(ps.manualPrayerTimes) || Object.keys(ps.manualPrayerTimes).length === 0) {
          errors.push('prayerSettings.manualPrayerTimes harus objek tidak kosong.');
        } else {
          Object.entries(ps.manualPrayerTimes).forEach(([pk, pv]) => {
            if (!['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'].includes(pk)) {
              errors.push(`prayerSettings.manualPrayerTimes.${pk}: kunci tidak dikenal.`);
            } else if (typeof pv !== 'string' || !HHMM_RE.test(pv)) {
              errors.push(`prayerSettings.manualPrayerTimes.${pk}: format jam harus HH:MM.`);
            }
          });
        }
      }
      if (ps.gpsLocation !== undefined) {
        if (!isPlainJsonObject(ps.gpsLocation) || Object.keys(ps.gpsLocation).length === 0) {
          errors.push('prayerSettings.gpsLocation harus objek tidak kosong.');
        } else {
          const unkGps = Object.keys(ps.gpsLocation).filter((k) => !['lat', 'lon', 'label', 'tzOffsetHours', 'hasFix'].includes(k));
          if (unkGps.length > 0) errors.push(`prayerSettings.gpsLocation: kunci tidak dikenal (${unkGps.join(', ')}).`);
          if (!isStrictFiniteNum(ps.gpsLocation.lat, -90, 90) || !isStrictFiniteNum(ps.gpsLocation.lon, -180, 180)) {
            errors.push('prayerSettings.gpsLocation wajib memiliki lat (-90..90) dan lon (-180..180) numerik.');
          }
          if (ps.gpsLocation.label !== undefined && typeof ps.gpsLocation.label !== 'string') {
            errors.push('prayerSettings.gpsLocation.label harus string.');
          }
          if (ps.gpsLocation.tzOffsetHours !== undefined && !isStrictFiniteNum(ps.gpsLocation.tzOffsetHours, -12, 14)) {
            errors.push('prayerSettings.gpsLocation.tzOffsetHours tidak valid.');
          }
          if (ps.gpsLocation.hasFix !== undefined && typeof ps.gpsLocation.hasFix !== 'boolean') {
            errors.push('prayerSettings.gpsLocation.hasFix harus boolean.');
          }
        }
      }
    }
  }

  return errors;
}
