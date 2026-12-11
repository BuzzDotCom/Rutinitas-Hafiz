import { SCHEMA_VERSION, ROUTINE_PROFILE_IDS, PRAYER_METHODS } from './constants.js';
import { getSurahByNumber, getCumulativeAyahIndex } from '../data/mushaf.js';
import { toGlobalLineIndex } from '../data/mushaf-line-map.js';
import { normalizeTargetRange, getPageLineBounds, normalizeMemorizedUnit, normalizeMemorizedUnits, getUnitSortKey } from '../domain/sabaq-engine.js';
import { getSabqiUnits } from '../domain/sabqi-engine.js';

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

  if (bundle.hifzProgress !== undefined) {
    const hp = bundle.hifzProgress;
    const ALLOWED_HIFZ_KEYS = new Set([
      'hifzEnabled', 'phaseDay', 'sabaqMode', 'targetRange', 'pagesPerDay',
      'ayahsPerDay', 'sundayNewSabaq', 'memorizedUnits', 'readingCursor',
      'priorJuzList', 'sabaqFrozen', 'sabaqManualFrozen',
      'lvPace', 'lvMaghribEnabled', 'HighVolumeJuzPerDay', 'HighVolumeMaghribOn',
      'manzilCursor'
    ]);
    const ALLOWED_RANGE_KEYS = new Set([
      'targetJuz', 'startPage', 'endPage', 'startSurah', 'startAyah', 'endSurah', 'endAyah'
    ]);
    const ALLOWED_UNIT_KEYS = new Set([
      'kind', 'startLineIdx', 'endLineIdx', 'startCum', 'endCum', 'status', 'sabqiPasses', 'unitMode'
    ]);
    const VALID_MODES = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
    const VALID_LINE_MODES = ['quarter_page', 'half_page', 'one_page', 'multi_page'];
    const maxGlobalLine = toGlobalLineIndex(604, getPageLineBounds(604).totalLines);

    if (!isPlainJsonObject(hp) || Object.keys(hp).length === 0) {
      errors.push('hifzProgress harus berupa objek tidak kosong.');
    } else {
      const unknownHp = Object.keys(hp).filter((k) => !ALLOWED_HIFZ_KEYS.has(k));
      if (unknownHp.length > 0) errors.push(`hifzProgress: kunci tidak dikenal (${unknownHp.join(', ')}).`);

      ['hifzEnabled', 'sundayNewSabaq', 'sabaqFrozen', 'sabaqManualFrozen', 'lvMaghribEnabled', 'HighVolumeMaghribOn'].forEach((bk) => {
        if (hp[bk] !== undefined && typeof hp[bk] !== 'boolean') {
          errors.push(`hifzProgress.${bk} harus bertipe boolean.`);
        }
      });
      if (hp.phaseDay !== undefined && !isStrictInt(hp.phaseDay, 1, 9999)) {
        errors.push('hifzProgress.phaseDay harus bilangan bulat 1..9999.');
      }
      if (typeof hp.sabaqMode !== 'string' || !VALID_MODES.includes(hp.sabaqMode)) {
        errors.push('hifzProgress.sabaqMode wajib bernilai mode target yang valid.');
      }
      if (hp.pagesPerDay !== undefined && !isStrictInt(hp.pagesPerDay, 1, 20)) {
        errors.push('hifzProgress.pagesPerDay harus bilangan bulat 1..20.');
      }
      if (hp.ayahsPerDay !== undefined && !isStrictInt(hp.ayahsPerDay, 1, 150)) {
        errors.push('hifzProgress.ayahsPerDay harus bilangan bulat 1..150.');
      }
      if (hp.lvPace !== undefined && hp.lvPace !== 10 && hp.lvPace !== 20) {
        errors.push('hifzProgress.lvPace harus bernilai 10 atau 20.');
      }
      if (hp.HighVolumeJuzPerDay !== undefined && hp.HighVolumeJuzPerDay !== 1 && hp.HighVolumeJuzPerDay !== 2) {
        errors.push('hifzProgress.HighVolumeJuzPerDay harus bernilai 1 atau 2.');
      }
      if (hp.priorJuzList !== undefined) {
        const validPrior = Array.isArray(hp.priorJuzList)
          && hp.priorJuzList.every((j) => isStrictInt(j, 1, 30))
          && new Set(hp.priorJuzList).size === hp.priorJuzList.length;
        if (!validPrior) errors.push('hifzProgress.priorJuzList harus array bilangan bulat unik 1..30.');
      }

      if (!isPlainJsonObject(hp.targetRange) || Object.keys(hp.targetRange).length === 0) {
        errors.push('hifzProgress.targetRange wajib berupa objek rentang yang valid.');
      } else {
        const tr = hp.targetRange;
        const unknownTr = Object.keys(tr).filter((k) => !ALLOWED_RANGE_KEYS.has(k));
        if (unknownTr.length > 0) errors.push(`hifzProgress.targetRange: kunci tidak dikenal (${unknownTr.join(', ')}).`);
        if (tr.targetJuz !== undefined && !isStrictInt(tr.targetJuz, 0, 30)) {
          errors.push('hifzProgress.targetRange.targetJuz harus bilangan bulat 0..30.');
        }
        if (!isStrictInt(tr.startPage, 1, 604) || !isStrictInt(tr.endPage, tr.startPage, 604)) {
          errors.push('hifzProgress.targetRange.startPage/endPage tidak valid.');
        }
        if (tr.startSurah !== undefined && !isStrictInt(tr.startSurah, 1, 114)) {
          errors.push('hifzProgress.targetRange.startSurah tidak valid.');
        }
        if (tr.endSurah !== undefined && !isStrictInt(tr.endSurah, 1, 114)) {
          errors.push('hifzProgress.targetRange.endSurah tidak valid.');
        }
        if (tr.startAyah !== undefined) {
          const maxSA = isStrictInt(tr.startSurah, 1, 114) ? getSurahByNumber(tr.startSurah).ayahs : 286;
          if (!isStrictInt(tr.startAyah, 1, maxSA)) errors.push('hifzProgress.targetRange.startAyah tidak valid.');
        }
        if (tr.endAyah !== undefined) {
          const maxEA = isStrictInt(tr.endSurah, 1, 114) ? getSurahByNumber(tr.endSurah).ayahs : 286;
          if (!isStrictInt(tr.endAyah, 1, maxEA)) errors.push('hifzProgress.targetRange.endAyah tidak valid.');
        }
        if (isStrictInt(tr.startSurah, 1, 114) && isStrictInt(tr.startAyah, 1, 286)
            && isStrictInt(tr.endSurah, 1, 114) && isStrictInt(tr.endAyah, 1, 286)
            && getCumulativeAyahIndex(tr.startSurah, tr.startAyah) > getCumulativeAyahIndex(tr.endSurah, tr.endAyah)) {
          errors.push('hifzProgress.targetRange: batas awal ayat melebihi batas akhir ayat.');
        }
      }

      if (hp.manzilCursor !== undefined && hp.manzilCursor !== null) {
        if (!isPlainJsonObject(hp.manzilCursor)) {
          errors.push('hifzProgress.manzilCursor harus null atau objek.');
        } else {
          const unkMc = Object.keys(hp.manzilCursor).filter((k) => k !== 'kind' && k !== 'value');
          if (unkMc.length > 0) errors.push(`hifzProgress.manzilCursor: kunci tidak dikenal (${unkMc.join(', ')}).`);
          if (hp.manzilCursor.kind === 'page') {
            if (!isStrictInt(hp.manzilCursor.value, 1, 604)) errors.push('hifzProgress.manzilCursor.value halaman harus 1..604.');
          } else if (hp.manzilCursor.kind === 'juz') {
            if (!isStrictInt(hp.manzilCursor.value, 1, 31)) errors.push('hifzProgress.manzilCursor.value juz harus 1..31.');
          } else {
            errors.push('hifzProgress.manzilCursor.kind harus bernilai page atau juz.');
          }
        }
      }

      if (hp.readingCursor !== undefined && hp.readingCursor !== null) {
        if (!isPlainJsonObject(hp.readingCursor)) {
          errors.push('hifzProgress.readingCursor harus null atau objek.');
        } else {
          const unkRc = Object.keys(hp.readingCursor).filter((k) => !['kind', 'pos', 'completed'].includes(k));
          if (unkRc.length > 0) errors.push(`hifzProgress.readingCursor: kunci tidak dikenal (${unkRc.join(', ')}).`);
          if (hp.readingCursor.kind === 'line') {
            if (!isStrictInt(hp.readingCursor.pos, 0, maxGlobalLine)) errors.push('hifzProgress.readingCursor.pos baris tidak valid.');
          } else if (hp.readingCursor.kind === 'ayah') {
            if (!isStrictInt(hp.readingCursor.pos, 0, 6235)) errors.push('hifzProgress.readingCursor.pos ayat tidak valid.');
          } else {
            errors.push('hifzProgress.readingCursor.kind harus bernilai line atau ayah.');
          }
          if (hp.readingCursor.completed !== undefined && typeof hp.readingCursor.completed !== 'boolean') {
            errors.push('hifzProgress.readingCursor.completed harus boolean.');
          }
        }
      }

      if (hp.memorizedUnits !== undefined) {
        if (!Array.isArray(hp.memorizedUnits)) {
          errors.push('hifzProgress.memorizedUnits harus berupa array.');
        } else {
          let sabqiCount = 0;
          const parsedUnits = [];
          hp.memorizedUnits.forEach((item, idx) => {
            if (!isPlainJsonObject(item)) {
              errors.push(`hifzProgress.memorizedUnits[${idx}]: harus berupa objek.`);
              return;
            }
            const unkU = Object.keys(item).filter((k) => !ALLOWED_UNIT_KEYS.has(k));
            if (unkU.length > 0) errors.push(`hifzProgress.memorizedUnits[${idx}]: kunci tidak dikenal (${unkU.join(', ')}).`);
            if (item.status === 'sabqi') {
              sabqiCount += 1;
              if (!isStrictInt(item.sabqiPasses, 0, 6)) errors.push(`hifzProgress.memorizedUnits[${idx}].sabqiPasses harus 0..6.`);
            } else if (item.status === 'manzil') {
              if (item.sabqiPasses !== 7) errors.push(`hifzProgress.memorizedUnits[${idx}].sabqiPasses wajib 7 untuk status manzil.`);
            } else {
              errors.push(`hifzProgress.memorizedUnits[${idx}].status tidak valid.`);
            }
            if (item.kind === 'line') {
              if (item.startCum !== undefined || item.endCum !== undefined) {
                errors.push(`hifzProgress.memorizedUnits[${idx}]: unit line tidak memakai startCum/endCum.`);
              }
              if (!isStrictInt(item.startLineIdx, 0, maxGlobalLine) || !isStrictInt(item.endLineIdx, item.startLineIdx, maxGlobalLine)) {
                errors.push(`hifzProgress.memorizedUnits[${idx}]: rentang startLineIdx/endLineIdx tidak valid.`);
              }
              if (item.unitMode !== undefined && !VALID_LINE_MODES.includes(item.unitMode)) {
                errors.push(`hifzProgress.memorizedUnits[${idx}].unitMode tidak valid.`);
              }
            } else if (item.kind === 'ayah') {
              if (item.startLineIdx !== undefined || item.endLineIdx !== undefined || item.unitMode !== undefined) {
                errors.push(`hifzProgress.memorizedUnits[${idx}]: unit ayah tidak memakai field baris/unitMode.`);
              }
              if (!isStrictInt(item.startCum, 0, 6235) || !isStrictInt(item.endCum, item.startCum, 6235)) {
                errors.push(`hifzProgress.memorizedUnits[${idx}]: rentang startCum/endCum tidak valid.`);
              }
            } else {
              errors.push(`hifzProgress.memorizedUnits[${idx}].kind harus bernilai line atau ayah.`);
            }
            const normU = normalizeMemorizedUnit(item);
            if (!normU) errors.push(`hifzProgress.memorizedUnits[${idx}]: unit kanonik tidak valid.`);
            else parsedUnits.push(normU);
          });
          if (sabqiCount > 7) {
            errors.push('hifzProgress.memorizedUnits maksimal memuat 7 entri status sabqi.');
          }
          if (errors.length === 0 && parsedUnits.length > 0) {
            let outOfOrder = false;
            for (let i = 1; i < parsedUnits.length; i += 1) {
              const ka = getUnitSortKey(parsedUnits[i - 1]);
              const kb = getUnitSortKey(parsedUnits[i]);
              if (kb.lineIdx < ka.lineIdx || (kb.lineIdx === ka.lineIdx && kb.kindRank < ka.kindRank)) {
                errors.push('hifzProgress.memorizedUnits harus berurutan menaik.');
                outOfOrder = true;
                break;
              }
            }
            if (!outOfOrder) {
              const normalized = normalizeMemorizedUnits(parsedUnits);
              const unitsModified = normalized.length !== parsedUnits.length
                || normalized.some((nu, i) => {
                  const pu = parsedUnits[i];
                  return !pu || nu.kind !== pu.kind || nu.status !== pu.status || nu.sabqiPasses !== pu.sabqiPasses
                    || nu.startLineIdx !== pu.startLineIdx || nu.endLineIdx !== pu.endLineIdx
                    || nu.startCum !== pu.startCum || nu.endCum !== pu.endCum;
                });
              if (unitsModified) {
                errors.push('hifzProgress.memorizedUnits tidak boleh tumpang tindih atau belum tergabung.');
              }
            }
            if (errors.length === 0 && isPlainJsonObject(hp.targetRange)) {
              const normTr = normalizeTargetRange(hp.targetRange);
              if (getSabqiUnits(parsedUnits, normTr).length !== sabqiCount) {
                errors.push('hifzProgress.memorizedUnits (sabqi) berada di luar targetRange.');
              }
            }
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
