import { toMinutes, minutesToHHMM, formatDisplayTime } from '../lib/time.js';
import { normalizeLang, getDayName, getPrayerLabel, formatDurationMins } from '../i18n/index.js';
import { ROUTINE_PROFILE_IDS, DEFAULT_CUSTOM_ROUTINES, DEFAULT_MANUAL_PRAYER_TIMES } from '../state/constants.js';
import {
  ANCHOR_SCHEMA,
  SCHEDULE_BLOCK_SCHEMA,
  CUSTOM_ROUTINE_SCHEMA,
  ROUTINE_PROFILES_SCHEMA,
  STATE_FIELDS,
  createDefaultFromSchema,
  normalizeFromSchema
} from '../state/schema.js';

export function normalizeAnchor(rawBlock) {
  const a = (rawBlock && rawBlock.anchor && typeof rawBlock.anchor === 'object') ? rawBlock.anchor : {};
  return normalizeFromSchema(ANCHOR_SCHEMA, a);
}

export function normalizeScheduleBlock(raw, fallbackLayer = 'custom') {
  return normalizeFromSchema(SCHEDULE_BLOCK_SCHEMA, raw, { fallbackLayer });
}

export function normalizeCustomRoutine(raw) {
  return normalizeFromSchema(CUSTOM_ROUTINE_SCHEMA, raw);
}

export function getDefaultRoutineProfiles(initialProfile1Routines = DEFAULT_CUSTOM_ROUTINES) {
  return normalizeFromSchema(ROUTINE_PROFILES_SCHEMA, null, { initialProfile1Routines });
}

export function normalizeRoutineProfilesMap(rawProfiles, fallbackActiveRoutines, activeId = 'profile_1') {
  return normalizeFromSchema(ROUTINE_PROFILES_SCHEMA, rawProfiles, { fallbackActiveRoutines, activeId });
}

export function cloneDefaultCustomRoutines() {
  return createDefaultFromSchema(STATE_FIELDS.customRoutines);
}

export function syncActiveRoutineProfileStore(stateObj) {
  if (!stateObj) return stateObj;
  const activeId = ROUTINE_PROFILE_IDS.includes(stateObj.activeRoutineProfileId)
    ? stateObj.activeRoutineProfileId
    : 'profile_1';
  const nextRoutines = Array.isArray(stateObj.customRoutines)
    ? stateObj.customRoutines.map(normalizeCustomRoutine)
    : [];
  const baseProfiles = normalizeRoutineProfilesMap(stateObj.routineProfiles, nextRoutines, activeId);
  const nextProfiles = {
    ...baseProfiles,
    [activeId]: {
      ...baseProfiles[activeId],
      customRoutines: nextRoutines
    }
  };
  return {
    ...stateObj,
    activeRoutineProfileId: activeId,
    routineProfiles: nextProfiles,
    customRoutines: nextRoutines
  };
}

/**
 * ============================================================================
 * 6. PEMBANGUN JADWAL HARIAN, SLIPPAGE LANGSUNG & KOMPRESOR BINARY-SEARCH 24x
 * ============================================================================
 */
export function getActiveCustomRoutinesForDay(state, dateObj) {
  const dayOfWeek = dateObj.getDay();
  const routines = (state && Array.isArray(state.customRoutines)) ? state.customRoutines : [];
  return routines.map(normalizeCustomRoutine).filter((r) => r.enabled && r.daysOfWeek.includes(dayOfWeek));
}

export function resolveAnchorStartMins(block, prayerTimes, resolvedMap, fallbackEndMins) {
  const a = block.anchor || { type: 'fixed', time: '09:00' };
  if (a.type === 'prayer') {
    const pTime = prayerTimes[a.prayer] || DEFAULT_MANUAL_PRAYER_TIMES[a.prayer] || '12:00';
    return Math.max(0, toMinutes(pTime) + (Number(a.offsetMins) || 0));
  }
  if (a.type === 'after_block') {
    const ref = resolvedMap[a.blockId] || (a.blockId === 'hv_maghrib_manzil' ? resolvedMap.lv_maghrib_manzil : null);
    if (ref) return ref.endMins + (Number(a.offsetMins) || 0);
    if (a.blockId === 'hv_maghrib_manzil' || a.blockId === 'lv_maghrib_manzil') {
      return toMinutes(prayerTimes.maghrib || '18:00') + 20 + (Number(a.offsetMins) || 0);
    }
    if (typeof fallbackEndMins === 'number' && Number.isFinite(fallbackEndMins)) return fallbackEndMins + (Number(a.offsetMins) || 0);
    return toMinutes('09:00') + (Number(a.offsetMins) || 0);
  }
  return toMinutes(a.time || '09:00');
}

export function blocksOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

export function formatDaysShortLabel(days, lang = 'id') {
  const isEn = normalizeLang(lang) === 'en';
  const sorted = Array.from(new Set((days || []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort();
  if (sorted.length === 7) return isEn ? 'Every day' : 'Setiap hari';
  if (sorted.length === 0) return isEn ? 'No days' : 'Tidak ada hari';
  return sorted.map((d) => getDayName(d, lang, 'short')).join(', ');
}

export function getAfterBlockDescendantIds(stateOrRoutines, rootId) {
  const desc = new Set();
  if (!rootId) return desc;
  const queue = [String(rootId)];
  const routines = Array.isArray(stateOrRoutines)
    ? stateOrRoutines
    : ((stateOrRoutines && Array.isArray(stateOrRoutines.customRoutines)) ? stateOrRoutines.customRoutines : []);
  while (queue.length > 0) {
    const cur = queue.shift();
    routines.forEach((r) => {
      if (r && r.anchor && r.anchor.type === 'after_block' && String(r.anchor.blockId) === cur) {
        if (!desc.has(r.id) && String(r.id) !== String(rootId)) {
          desc.add(r.id);
          queue.push(r.id);
        }
      }
    });
  }
  return desc;
}

export function getAfterBlockParentInfo(state, blockId, visited = new Set()) {
  const isEn = normalizeLang(state && state.language) === 'en';
  const builtInNames = {
    primary_hifz: isEn
      ? ((state && state.hifzEnabled) ? "Fajr Qur'an Memorization" : "Fajr Qur'an Reading")
      : ((state && state.hifzEnabled) ? 'Hafalan Al-Quran Subuh' : 'Bacaan Al-Quran Subuh'),
    hv_maghrib_manzil: isEn ? 'Maghrib Manzil' : 'Manzil Maghrib',
    lv_maghrib_manzil: isEn ? 'Maghrib Manzil' : 'Manzil Maghrib'
  };
  if (builtInNames[blockId]) {
    return {
      allowedDays: [0, 1, 2, 3, 4, 5, 6],
      isCustom: false,
      parentExists: true,
      parentEnabled: true,
      parentTitle: builtInNames[blockId]
    };
  }
  const routines = (state && Array.isArray(state.customRoutines)) ? state.customRoutines : [];
  const rawParent = routines.find((r) => r.id === blockId);
  if (!rawParent) {
    return { allowedDays: [], isCustom: true, parentExists: false, parentEnabled: false, parentTitle: blockId || '' };
  }
  const parent = normalizeCustomRoutine(rawParent);
  if (visited.has(parent.id)) {
    return { allowedDays: [], isCustom: true, parentExists: true, parentEnabled: Boolean(parent.enabled), parentTitle: parent.title };
  }
  let allowed = [...parent.daysOfWeek];
  if (parent.anchor && parent.anchor.type === 'after_block') {
    const nextVisited = new Set(visited);
    nextVisited.add(parent.id);
    const sub = getAfterBlockParentInfo(state, parent.anchor.blockId, nextVisited);
    allowed = allowed.filter((d) => sub.allowedDays.includes(d));
  }
  return {
    allowedDays: allowed,
    isCustom: true,
    parentExists: true,
    parentEnabled: Boolean(parent.enabled),
    parentTitle: getEffectiveRoutineDisplay(state, parent).title
  };
}

export function cascadeSyncAfterBlockChildren(stateOrRoutines, parentId) {
  const isStateObj = stateOrRoutines && !Array.isArray(stateOrRoutines) && typeof stateOrRoutines === 'object';
  const rawRoutines = Array.isArray(stateOrRoutines)
    ? stateOrRoutines
    : (isStateObj && Array.isArray(stateOrRoutines.customRoutines) ? stateOrRoutines.customRoutines : []);
  const baseState = isStateObj ? stateOrRoutines : { customRoutines: rawRoutines };
  const routines = rawRoutines.map((r) => ({
    ...r,
    daysOfWeek: Array.isArray(r.daysOfWeek) ? [...r.daysOfWeek] : r.daysOfWeek
  }));
  const normAll = routines.map(normalizeCustomRoutine);
  const queue = [parentId];
  const seen = new Set([parentId]);
  let narrowedCount = 0;
  let disabledCount = 0;

  while (queue.length > 0) {
    const pid = queue.shift();
    const pInfo = getAfterBlockParentInfo({ ...baseState, customRoutines: routines }, pid);
    normAll.forEach((child, idx) => {
      if (child.anchor && child.anchor.type === 'after_block' && child.anchor.blockId === pid) {
        const validDays = child.daysOfWeek.filter((d) => pInfo.allowedDays.includes(d));
        if (validDays.length > 0) {
          if (JSON.stringify(validDays) !== JSON.stringify(child.daysOfWeek)) {
            routines[idx] = { ...routines[idx], daysOfWeek: validDays };
            child.daysOfWeek = validDays;
            narrowedCount += 1;
          }
        } else if (routines[idx].enabled) {
          routines[idx] = { ...routines[idx], enabled: false };
          child.enabled = false;
          disabledCount += 1;
        }
        if (!seen.has(child.id)) {
          seen.add(child.id);
          queue.push(child.id);
        }
      }
    });
  }
  return { customRoutines: routines, narrowedCount, disabledCount };
}

// [FIX-A4-DEFAULT-DZUHUR-MODE] Tampilkan teks Mode Bacaan (serta bahasa aktif) untuk aktivitas bawaan daily_dzuhur_hifz bila belum diedit pengguna,
// tanpa mengubah data tersimpan sehingga Mode Hafalan tetap mempertahankan teks aslinya.
export function getEffectiveRoutineDisplay(state, b) {
  if (!b) return { title: '', protocol: '' };
  const isEn = normalizeLang(state && state.language) === 'en';
  if (b.id !== 'daily_dzuhur_hifz') {
    return { title: b.title, protocol: b.protocol };
  }
  const hifzOn = Boolean(state && state.hifzEnabled);
  if (isEn) {
    return {
      title: b.title === 'Dzuhur + Penguatan Hafalan Siang'
        ? (hifzOn ? 'Dhuhr + Afternoon Hifz Review' : "Dhuhr + Afternoon Qur'an Reading")
        : b.title,
      protocol: b.protocol === 'Shalat Dzuhur, 15 menit cek hafalan.'
        ? (hifzOn ? 'Dhuhr prayer, 15 minutes memorization review.' : "Dhuhr prayer, 15 minutes Qur'an reading.")
        : b.protocol
    };
  }
  if (!state || hifzOn) {
    return { title: b.title, protocol: b.protocol };
  }
  return {
    title: b.title === 'Dzuhur + Penguatan Hafalan Siang' ? 'Dzuhur + Bacaan Al-Quran Siang' : b.title,
    protocol: b.protocol === 'Shalat Dzuhur, 15 menit cek hafalan.' ? 'Shalat Dzuhur, 15 menit baca Al-Quran.' : b.protocol
  };
}

export function formatAnchorHuman(state, anchor, prayerTimes) {
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  const a = anchor || { type: 'fixed', time: '09:00' };
  if (a.type === 'prayer') {
    const offVal = Number(a.offsetMins) || 0;
    const durUnit = formatDurationMins(Math.abs(offVal), lang, 'upper');
    const sign = offVal >= 0 ? `+${durUnit}` : `-${durUnit}`;
    const resolved = minutesToHHMM(toMinutes(prayerTimes[a.prayer] || '12:00') + offVal);
    const prayerName = isEn
      ? getPrayerLabel(a.prayer || 'dzuhur', 'en', true)
      : String(a.prayer || 'dzuhur').toUpperCase();
    return `${prayerName} ${sign} (${formatDisplayTime(resolved, tf)})`;
  }
  if (a.type === 'after_block') {
    // [FIX-ANCHOR-LABEL] Sesuaikan nama induk primary_hifz dengan mode program aktif (Mode Hafalan vs Mode Bacaan).
    const names = isEn
      ? {
          primary_hifz: (state && state.hifzEnabled) ? 'Fajr Memorization' : 'Fajr Reading',
          hv_maghrib_manzil: 'Maghrib Manzil',
          lv_maghrib_manzil: 'Maghrib Manzil'
        }
      : {
          primary_hifz: (state && state.hifzEnabled) ? 'Hafalan Subuh' : 'Bacaan Subuh',
          hv_maghrib_manzil: 'Manzil Maghrib',
          lv_maghrib_manzil: 'Manzil Maghrib'
        };
    const customParent = ((state && state.customRoutines) || []).find((r) => r.id === a.blockId);
    const targetName = names[a.blockId] || (customParent ? getEffectiveRoutineDisplay(state, customParent).title : a.blockId);
    const off = Number(a.offsetMins) || 0;
    return `${isEn ? 'After' : 'Setelah'} ${targetName}${off > 0 ? ` +${off}m` : ''}`;
  }
  return `${isEn ? 'FIXED' : 'TETAP'} ${formatDisplayTime(a.time || '09:00', tf)}`;
}
