import { toMinutes, minutesToHHMM } from '../lib/time.js';
import { ROUTINE_PROFILE_IDS, DEFAULT_CUSTOM_ROUTINES, DEFAULT_MANUAL_PRAYER_TIMES } from '../state/constants.js';

export function normalizeAnchor(rawBlock) {
  const a = (rawBlock && rawBlock.anchor && typeof rawBlock.anchor === 'object') ? rawBlock.anchor : {};
  if (a.type === 'prayer') {
    const validPrayers = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];
    const prayer = validPrayers.includes(a.prayer) ? a.prayer : 'dzuhur';
    const offsetMins = Number.isFinite(Number(a.offsetMins))
      ? Math.max(-120, Math.min(240, Math.round(Number(a.offsetMins))))
      : 0;
    return { type: 'prayer', prayer, offsetMins };
  }
  if (a.type === 'after_block') {
    const blockId = typeof a.blockId === 'string' && a.blockId.trim() ? a.blockId.trim() : 'primary_hifz';
    const offsetMins = Number.isFinite(Number(a.offsetMins)) ? Math.max(0, Math.min(240, Math.round(Number(a.offsetMins)))) : 10;
    return { type: 'after_block', blockId, offsetMins };
  }
  const t = typeof a.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.time) ? a.time : '09:00';
  return { type: 'fixed', time: t };
}

export function normalizeScheduleBlock(raw, fallbackLayer = 'custom') {
  const b = raw && typeof raw === 'object' ? raw : {};
  const anchor = normalizeAnchor(b);
  let winMins = Number(b.windowMins);
  if (!Number.isFinite(winMins) || winMins <= 0) winMins = 30;
  winMins = Math.max(5, Math.min(480, Math.round(winMins)));

  let durMins = Number(b.durationMins);
  if (!Number.isFinite(durMins) || durMins <= 0) durMins = winMins;
  durMins = Math.max(1, Math.min(winMins, Math.round(durMins)));

  const isCommute = Boolean(b.isCommute);
  const validPolicies = ['shift', 'skip_if_busy', 'strict'];
  const isFlexible = isCommute ? false : (typeof b.isFlexible === 'boolean' ? b.isFlexible : false);
  const conflictPolicy = isCommute
    ? 'strict'
    : (validPolicies.includes(b.conflictPolicy) ? b.conflictPolicy : (isFlexible ? 'shift' : 'strict'));
  const startGated = isCommute
    ? false
    : (typeof b.startGated === 'boolean' ? b.startGated : isFlexible);
  const includeHifzTarget = isCommute ? false : Boolean(b.includeHifzTarget);

  return {
    id: (typeof b.id === 'string' && b.id.trim()) ? b.id.trim() : `blk_${Math.random().toString(36).slice(2, 8)}`,
    title: (typeof b.title === 'string' && b.title.trim()) ? b.title.trim() : 'Aktivitas Tanpa Judul',
    protocol: typeof b.protocol === 'string' ? b.protocol : '',
    anchor,
    windowMins: winMins,
    durationMins: durMins,
    isFlexible,
    startGated,
    includeHifzTarget,
    isCommute,
    conflictPolicy,
    layer: b.layer || fallbackLayer
  };
}

export function normalizeCustomRoutine(raw) {
  const base = normalizeScheduleBlock(raw, 'custom');
  const days = Array.isArray(raw && raw.daysOfWeek)
    ? raw.daysOfWeek.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    : [0, 1, 2, 3, 4, 5, 6];
  return {
    ...base,
    layer: 'custom',
    daysOfWeek: days.length ? Array.from(new Set(days)).sort() : [0, 1, 2, 3, 4, 5, 6],
    enabled: raw && typeof raw.enabled === 'boolean' ? raw.enabled : true
  };
}

export function getDefaultRoutineProfiles(initialProfile1Routines = DEFAULT_CUSTOM_ROUTINES) {
  return {
    profile_1: { name: 'Profil 1', customRoutines: (initialProfile1Routines || []).map(normalizeCustomRoutine) },
    profile_2: { name: 'Profil 2', customRoutines: [] },
    profile_3: { name: 'Profil 3', customRoutines: [] }
  };
}

export function normalizeRoutineProfilesMap(rawProfiles, fallbackActiveRoutines, activeId = 'profile_1') {
  const defaults = getDefaultRoutineProfiles(fallbackActiveRoutines);
  if (!rawProfiles || typeof rawProfiles !== 'object' || Array.isArray(rawProfiles)) {
    return defaults;
  }
  const out = {};
  ROUTINE_PROFILE_IDS.forEach((pid, idx) => {
    const rawP = rawProfiles[pid];
    if (rawP && typeof rawP === 'object' && Array.isArray(rawP.customRoutines)) {
      out[pid] = {
        name: typeof rawP.name === 'string' && rawP.name.trim() ? rawP.name.trim() : `Profil ${idx + 1}`,
        customRoutines: rawP.customRoutines.map(normalizeCustomRoutine)
      };
    } else if (pid === activeId && Array.isArray(fallbackActiveRoutines)) {
      out[pid] = {
        name: `Profil ${idx + 1}`,
        customRoutines: fallbackActiveRoutines.map(normalizeCustomRoutine)
      };
    } else {
      out[pid] = defaults[pid];
    }
  });
  return out;
}

export function cloneDefaultCustomRoutines() {
  return JSON.parse(JSON.stringify(DEFAULT_CUSTOM_ROUTINES)).map(normalizeCustomRoutine);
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

export function formatDaysShortLabel(days) {
  const names = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const sorted = Array.from(new Set((days || []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort();
  if (sorted.length === 7) return 'Setiap hari';
  if (sorted.length === 0) return 'Tidak ada hari';
  return sorted.map((d) => names[d]).join(', ');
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
  const builtInNames = {
    primary_hifz: (state && state.hifzEnabled) ? 'Hafalan Al-Quran Subuh' : 'Bacaan Al-Quran Subuh',
    hv_maghrib_manzil: 'Manzil Maghrib',
    lv_maghrib_manzil: 'Manzil Maghrib'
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
    parentTitle: parent.title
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

// [FIX-A4-DEFAULT-DZUHUR-MODE] Tampilkan teks Mode Bacaan untuk aktivitas bawaan daily_dzuhur_hifz bila belum diedit pengguna,
// tanpa mengubah data tersimpan sehingga Mode Hafalan tetap mempertahankan teks aslinya.
export function getEffectiveRoutineDisplay(state, b) {
  if (!b) return { title: '', protocol: '' };
  if (!state || state.hifzEnabled || b.id !== 'daily_dzuhur_hifz') {
    return { title: b.title, protocol: b.protocol };
  }
  return {
    title: b.title === 'Dzuhur + Penguatan Hafalan Siang' ? 'Dzuhur + Bacaan Al-Quran Siang' : b.title,
    protocol: b.protocol === 'Shalat Dzuhur, 15 menit cek hafalan.' ? 'Shalat Dzuhur, 15 menit baca Al-Quran.' : b.protocol
  };
}

export function formatAnchorHuman(state, anchor, prayerTimes) {
  const a = anchor || { type: 'fixed', time: '09:00' };
  if (a.type === 'prayer') {
    const sign = a.offsetMins >= 0 ? `+${a.offsetMins} MENIT` : `${a.offsetMins} MENIT`;
    const resolved = minutesToHHMM(toMinutes(prayerTimes[a.prayer] || '12:00') + (a.offsetMins || 0));
    return `${String(a.prayer || 'dzuhur').toUpperCase()} ${sign} (${resolved})`;
  }
  if (a.type === 'after_block') {
    // [FIX-ANCHOR-LABEL] Sesuaikan nama induk primary_hifz dengan mode program aktif (Mode Hafalan vs Mode Bacaan).
    const names = {
      primary_hifz: (state && state.hifzEnabled) ? 'Hafalan Subuh' : 'Bacaan Subuh',
      hv_maghrib_manzil: 'Manzil Maghrib',
      lv_maghrib_manzil: 'Manzil Maghrib'
    };
    const customParent = ((state && state.customRoutines) || []).find((r) => r.id === a.blockId);
    const targetName = names[a.blockId] || (customParent ? getEffectiveRoutineDisplay(state, customParent).title : a.blockId);
    const off = Number(a.offsetMins) || 0;
    return `Setelah ${targetName}${off > 0 ? ` +${off}m` : ''}`;
  }
  return `TETAP ${a.time || '09:00'}`;
}