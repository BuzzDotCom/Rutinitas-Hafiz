import { getLocalDateString } from '../lib/time.js';
import { SCHEMA_VERSION, MAX_UNDO_STACK, PRIMARY_HIFZ_WINDOW_KEY, PRIMARY_HIFZ_WINDOW_SECS, ROUTINE_PROFILE_IDS, PRAYER_METHODS } from '../state/constants.js';
import { appState, withAppState } from '../state/store.js';
import { normalizeCustomRoutine, getDefaultRoutineProfiles, normalizeRoutineProfilesMap, cloneDefaultCustomRoutines } from './routine-model.js';
import { parsePriorJuzList, getDefaultSabaqState, normalizeSabaqState, normalizeConservedPartialSpan, describeCurrentSabaqUnit } from './sabaq-engine.js';
import { normalizeSabqiRecord, getValidSabqiHistory, syncConservedPartialSpans, finalizeTargetJuzGraduationIfDrained, graduateAgedSabqiItems } from './sabqi-engine.js';
import { resolveAutoHifzPhase, getLVManzilContext, alignLVManzilCursor, advanceLowVolumeManzilCursor, getHighVolumeMemorizedJuzList, getHVContext, advanceHighVolumeManzilCursor, normalizeHighVolumeCursor } from './manzil-engine.js';
import { getDailyManzilStatus } from './schedule-engine.js';

export function reconcileGateLogged(state, now = new Date()) {
  if (state && state.gateAdvancedDate === getLocalDateString(now)) {
    if (!Array.isArray(state.completedBlocksToday)) state.completedBlocksToday = [];
    if (!state.completedBlocksToday.includes('presleep_gate')) state.completedBlocksToday.push('presleep_gate');
    if (!state.gateResultToday) state.gateResultToday = 'passed';
  }
  return state;
}

 // [PURE-READS] Sinkronisasi eksplisit fase Hifz, conservedPartialSpans, dan inisialisasi kursor Manzil saat null pada batas mutasi state.
export function syncManzilAndConservedState(targetState = appState, { syncConserved = true } = {}) {
  if (!targetState) return;
  const sabaqNorm = normalizeSabaqState(targetState.sabaq);
  targetState.sabaq = sabaqNorm;
  if (syncConserved) {
    const desc = describeCurrentSabaqUnit(sabaqNorm);
    syncConservedPartialSpans(targetState.sabqiHistory, desc, targetState);
  }
  targetState.hifzPhase = resolveAutoHifzPhase(sabaqNorm, targetState.sabqiHistory, targetState.priorJuzList, targetState);
  if (targetState.hifzPhase === 4) {
    normalizeHighVolumeCursor(targetState);
  } else if (targetState.lvManzilPage === null || targetState.lvManzilPage === undefined) {
    const lvCtx = getLVManzilContext(targetState);
    if (lvCtx.pool.length > 0) targetState.lvManzilPage = lvCtx.pool[0];
  }
}

// [FIX-ROLLOVER-STOPPED] Menjalankan transisi Manzil (jika semua sesi Manzil lulus) & graduasi Sabqi 7-hari
// (jika Sabqi benar-benar diselesaikan tanpa gagal) dengan aman pada objek state tertentu.
export function applyStoppedDayProgression(targetState, dateObj = new Date()) {
  if (!targetState) return;
  withAppState(targetState, () => {
    const prevPhase = resolveAutoHifzPhase(targetState.sabaq, targetState.sabqiHistory, targetState.priorJuzList, targetState);
    const hadLVPoolBefore = prevPhase === 3 && getLVManzilContext(targetState).pool.length > 0;
    const prevHV = prevPhase === 4 ? getHVContext(targetState) : null;
    const hadHVRosterBefore = prevPhase === 4
      && getHighVolumeMemorizedJuzList(prevHV.grad, prevHV.partial, prevHV.priorList, prevHV.targetRange, prevHV.conservedMap, prevHV.sabqiPages).length > 0;
    const prevHistLen = Array.isArray(targetState.sabqiHistory) ? targetState.sabqiHistory.length : 0;
    const mStatus = getDailyManzilStatus(targetState, dateObj);
    const dawnCompleted = Array.isArray(targetState.completedBlocksToday) && targetState.completedBlocksToday.includes('primary_hifz');
    const sabqiCanAge = !targetState.sabqiFailedToday && Boolean(targetState.sabqiDawnPassedToday || dawnCompleted);
    let autoGraduatedJuz = null;
    if (sabqiCanAge && prevHistLen > 0) {
      graduateAgedSabqiItems(targetState);
      syncConservedPartialSpans(targetState.sabqiHistory, describeCurrentSabaqUnit(normalizeSabaqState(targetState.sabaq)), targetState);
      autoGraduatedJuz = finalizeTargetJuzGraduationIfDrained(prevHistLen, targetState);
    }
    targetState.hifzPhase = resolveAutoHifzPhase(targetState.sabaq, targetState.sabqiHistory, targetState.priorJuzList, targetState);
    if (!mStatus.manzilNotPassed) {
      targetState.phaseDay += 1;
      if (targetState.hifzPhase === 4) {
        if (prevPhase === 3 || !hadHVRosterBefore) {
          targetState.hvNextJuz = null;
          normalizeHighVolumeCursor(targetState);
        } else {
          advanceHighVolumeManzilCursor();
        }
      } else if (!hadLVPoolBefore) {
        // [FIX-FIRST-MANZIL-POOL] Jika kolam Manzil sebelumnya kosong (belum ada sesi Manzil hari ini),
        // inisialisasi kursor tepat ke halaman pertama kolam baru tanpa melompat +pace (mencegah terlewatinya Hal. 1–10 saat multi_page >= 11).
        targetState.lvManzilPage = alignLVManzilCursor(getLVManzilContext(targetState), targetState.lvManzilPage);
      } else {
        if (autoGraduatedJuz !== null) {
          targetState.lvManzilPage = alignLVManzilCursor(getLVManzilContext(targetState), targetState.lvManzilPage);
        }
        advanceLowVolumeManzilCursor();
      }
    } else if (targetState.hifzPhase === 4 && (prevPhase === 3 || !hadHVRosterBefore)) {
      targetState.hvNextJuz = null;
      normalizeHighVolumeCursor(targetState);
    } else if (targetState.hifzPhase === 3 && !hadLVPoolBefore) {
      targetState.lvManzilPage = alignLVManzilCursor(getLVManzilContext(targetState), targetState.lvManzilPage);
    }
      });
}

export function rolloverIfNewDay(state, now = new Date()) {
  const todayStr = getLocalDateString(now);
  if (state.completedDate !== todayStr) {
    const hadStartedYesterday = (Array.isArray(state.completedBlocksToday) && state.completedBlocksToday.length > 0)|| (Number(state.primarySubStep) > 0)|| (state.blockTimers && Object.keys(state.blockTimers).length > 0);
    const prevGate = state.gateResultToday;
    const wasGateCompleted = Array.isArray(state.completedBlocksToday) && state.completedBlocksToday.includes('presleep_gate');
    const finishedDawn = Array.isArray(state.completedBlocksToday) && state.completedBlocksToday.includes('primary_hifz');
    const wasExplicitlyStopped = Boolean(state.manzilFailedToday || state.sabqiFailedToday || state.sabaqManualFrozen);
    // [FIX-ROLLOVER-CARRIED-GATE] Hari yang dimulai dengan status carry-over ('failed_prev' atau 'unlogged_prev')
    // tetap mempertahankan nilai tersebut pada gateResultToday hingga gerbang 21:15 dicatat. Jika Sabaq dihentikan di fajar/Maghrib/Pengaturan
    // dan Subuh telah tuntas (finishedDawn), auto-rollover wajib tetap memfinalisasi progres Manzil/Sabqi serta tidak memicu unlogged_prev palsu.
    const gateWasUnlogged = prevGate === null || prevGate === 'unlogged_prev' || prevGate === 'failed_prev';
    const autoFinalizeStoppedDay = Boolean(
      state.hifzEnabled && gateWasUnlogged && finishedDawn && !wasGateCompleted && wasExplicitlyStopped
    );
    if (autoFinalizeStoppedDay) {
      const yestDate = new Date(now.getTime() - 86400000);
      applyStoppedDayProgression(state, yestDate);
    }
    const wasFailedYesterday = prevGate === 'failed';
    const missedGateYesterday = !autoFinalizeStoppedDay && hadStartedYesterday && gateWasUnlogged;
    const carriedWarning = !hadStartedYesterday && (prevGate === 'unlogged_prev' || prevGate === 'failed_prev') ? prevGate : null;
    state.completedDate = todayStr;
    state.completedBlocksToday = [];
    state.blockTimers = {};
    state.primarySubStep = 0;
    // [FIX-FREEZE-SOURCE] Pembekuan dari Pengaturan (sabaqManualFrozen) bertahan sampai dimatikan;
    // pembekuan akibat gagal Manzil/Sabqi fajar otomatis terbuka esok pagi agar Langkah 1-2 diuji ulang;
    // sedangkan sisa sabaqFrozenForNextDay tanpa sabaqManualFrozen berlaku 1 hari saja lalu terbuka lusa.
    if (state.sabaqManualFrozen) {
      state.sabaqFrozen = true;
      state.sabaqFrozenExternal = true;
      state.sabaqFrozenForNextDay = true;
    } else if (state.sabaqFrozen && !state.sabaqFrozenForNextDay) {
      state.sabaqFrozen = false;
      state.sabaqFrozenExternal = false;
      state.sabaqFrozenForNextDay = false;
    } else if (state.sabaqFrozen) {
      state.sabaqFrozenExternal = true;
      state.sabaqFrozenForNextDay = false;
    } else {
      state.sabaqFrozenExternal = false;
      state.sabaqFrozenForNextDay = false;
    }
    state.manzilFailedToday = false;
    state.sabqiFailedToday = false;
    state.manzilDawnPassedToday = false;
    state.manzilMaghribPassedToday = false;
    state.sabqiDawnPassedToday = false;
    // [NON-HIFZ-MODE] Tidak memunculkan peringatan evaluasi terlewat saat Mode Bacaan (Non-Hifz) aktif.
    state.gateResultToday = state.hifzEnabled
      ? (wasFailedYesterday ? 'failed_prev' : (missedGateYesterday ? 'unlogged_prev' : carriedWarning))
      : null;
    state.undoStack = [];
    reconcileGateLogged(state, now);
    return true;
  }
  reconcileGateLogged(state, now);
  return false;
}

export function getDefaultState() {
  const initialSabaq = getDefaultSabaqState();
  const defRoutines = cloneDefaultCustomRoutines();
  return {
    schemaVersion: SCHEMA_VERSION,
    // [NON-HIFZ-MODE] Default false saat instalasi baru sehingga setiap Subuh hanya membaca Al-Qur'an.
    hifzEnabled: false,
    hifzPhase: 3,
    phaseDay: 1,
    sabaq: initialSabaq,
    sabqiHistory: [],
    conservedPartialSpans: {},
    priorJuzList: [],
    sabaqFrozen: false,
    sabaqFrozenForNextDay: false,
    sabaqFrozenExternal: false,
    sabaqManualFrozen: false,
    manzilFailedToday: false,
    sabqiFailedToday: false,
    manzilDawnPassedToday: false,
    manzilMaghribPassedToday: false,
    sabqiDawnPassedToday: false,
    lvPace: 10,
    lvMaghribEnabled: false,
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    lvManzilPage: null,
    hvNextJuz: null,
    activeRoutineProfileId: 'profile_1',
    routineProfiles: getDefaultRoutineProfiles(defRoutines),
    customRoutines: defRoutines,
    prayerSource: 'manual',
    subuhOffsetMins: 15,
    manualPrayerTimes: { ...DEFAULT_MANUAL_PRAYER_TIMES },
    gpsLocation: { lat: -6.9175, lon: 107.6191, label: 'Default Bandung', tzOffsetHours: 7, hasFix: false },
    gpsMethod: 'kemenag',
    completedDate: getLocalDateString(),
    completedBlocksToday: [],
    primarySubStep: 0,
    gateResultToday: null,
    gateAdvancedDate: null,
    blockTimers: {},
    undoStack: [],
    timerAlarmEnabled: true,
    themePreference: 'system',
    updatedAt: 0
  };
}

export function sanitizeLoadedState(state) {
  const defaults = getDefaultState();
  const int = (v, lo, hi, fallback) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
  };
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

  state.schemaVersion = SCHEMA_VERSION;
  state.hifzEnabled = Boolean(state.hifzEnabled);
  state.sabaq = normalizeSabaqState(state.sabaq);

  const normalizedSabqi = (Array.isArray(state.sabqiHistory) ? state.sabqiHistory : [])
    .map((h) => normalizeSabqiRecord(h, null))
    .filter(Boolean);
  const filteredSabqi = getValidSabqiHistory(normalizedSabqi, state.sabaq).slice(-7);
  const sabqiLen = filteredSabqi.length;
  state.sabqiHistory = filteredSabqi.map((h, idx) => {
    const hasDays = h.sabqiDays !== undefined && h.sabqiDays !== null && typeof h.sabqiDays !== 'boolean' && Number.isFinite(Number(h.sabqiDays));
    const days = hasDays
      ? Math.max(0, Math.min(6, Math.round(Number(h.sabqiDays))))
      : Math.max(0, Math.min(6, (sabqiLen - 1) - idx));
    return { ...h, sabqiDays: days };
  });
  const rawConserved = (state.conservedPartialSpans && typeof state.conservedPartialSpans === 'object' && !Array.isArray(state.conservedPartialSpans))
    ? state.conservedPartialSpans
    : {};
  const nextConserved = {};
  Object.keys(rawConserved).forEach((key) => {
    const page = Number(key);
    if (!Number.isInteger(page) || page < state.sabaq.rangeStartPage || page > state.sabaq.rangeEndPage) return;
    const normSpan = normalizeConservedPartialSpan(rawConserved[key], page);
    if (normSpan) nextConserved[page] = normSpan;
  });
  state.conservedPartialSpans = nextConserved;
  state.priorJuzList = parsePriorJuzList(state.priorJuzList);
  state.phaseDay = int(state.phaseDay, 1, 9999, 1);
  state.lvMaghribEnabled = Boolean(state.lvMaghribEnabled);
  state.lvPace = (state.lvMaghribEnabled && Number(state.lvPace) === 20) ? 20 : 10;
  state.HighVolumeJuzPerDay = Number(state.HighVolumeJuzPerDay) === 2 ? 2 : 1;
  state.HighVolumeMaghribOn = state.HighVolumeJuzPerDay === 2 ? true : Boolean(state.HighVolumeMaghribOn);

  const nj = Math.round(Number(state.hvNextJuz));
  state.hvNextJuz = (state.hvNextJuz !== null && state.hvNextJuz !== undefined && Number.isFinite(nj) && nj >= 1 && nj <= 31) ? nj : null;
  const pm = Math.round(Number(state.lvManzilPage));
  state.lvManzilPage = (state.lvManzilPage !== null && state.lvManzilPage !== undefined && Number.isFinite(pm) && pm >= 1 && pm <= 604) ? pm : null;
  syncManzilAndConservedState(state, { syncConserved: true });

  state.primarySubStep = int(state.primarySubStep, 0, 2, 0);
  if (!state.blockTimers || typeof state.blockTimers !== 'object' || Array.isArray(state.blockTimers)) state.blockTimers = {};
  Object.keys(state.blockTimers).forEach((k) => {
    const t = state.blockTimers[k];
    if (!t || !Number.isFinite(Number(t.startedAtMs)) || !(Number(t.durSecs) > 0)) delete state.blockTimers[k];
  });
  const activeStepTimer = state.blockTimers[`primary_hifz_step_${state.primarySubStep}`];
  if (activeStepTimer && !state.blockTimers[PRIMARY_HIFZ_WINDOW_KEY]) {
    state.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] = { startedAtMs: Number(activeStepTimer.startedAtMs), durSecs: PRIMARY_HIFZ_WINDOW_SECS };
  }

  if (!['manual', 'gps'].includes(state.prayerSource)) state.prayerSource = 'manual';
  if (!PRAYER_METHODS[state.gpsMethod]) state.gpsMethod = 'kemenag';
  state.subuhOffsetMins = int(state.subuhOffsetMins, 0, 120, 15);

  const gl = state.gpsLocation || {};
  const lat = Number(gl.lat), lon = Number(gl.lon);
  state.gpsLocation = {
    ...defaults.gpsLocation,
    ...gl,
    lat: Number.isFinite(lat) && gl.lat !== null && Math.abs(lat) <= 90 ? lat : defaults.gpsLocation.lat,
    lon: Number.isFinite(lon) && gl.lon !== null && Math.abs(lon) <= 180 ? lon : defaults.gpsLocation.lon,
    hasFix: Boolean(gl.hasFix)
  };
  if (typeof state.gpsLocation.tzOffsetHours !== 'number' || Math.abs(state.gpsLocation.tzOffsetHours) > 14) {
    state.gpsLocation.tzOffsetHours = Math.round(state.gpsLocation.lon / 15);
  }

  const mp = {};
  ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'].forEach((k) => {
    const v = state.manualPrayerTimes && state.manualPrayerTimes[k];
    mp[k] = (typeof v === 'string' && timeRe.test(v)) ? v : defaults.manualPrayerTimes[k];
  });
  state.manualPrayerTimes = mp;

  const activeId = ROUTINE_PROFILE_IDS.includes(state.activeRoutineProfileId) ? state.activeRoutineProfileId : 'profile_1';
  state.activeRoutineProfileId = activeId;
  const explicitCustom = Array.isArray(state.customRoutines)
    ? state.customRoutines.map(normalizeCustomRoutine)
    : cloneDefaultCustomRoutines();
  state.routineProfiles = normalizeRoutineProfilesMap(state.routineProfiles, explicitCustom, activeId);
  if (Array.isArray(state.customRoutines)) state.routineProfiles[activeId].customRoutines = explicitCustom.map(normalizeCustomRoutine);
  state.customRoutines = state.routineProfiles[activeId].customRoutines.map(normalizeCustomRoutine);

  if (!Array.isArray(state.completedBlocksToday)) state.completedBlocksToday = [];
  state.completedBlocksToday = state.completedBlocksToday.filter((x) => typeof x === 'string');
  if (![null, 'passed', 'failed', 'sabaq_frozen', 'unlogged_prev', 'failed_prev'].includes(state.gateResultToday)) {
    state.gateResultToday = null;
  }
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  state.manzilFailedToday = Boolean(state.manzilFailedToday);
  state.sabqiFailedToday = Boolean(state.sabqiFailedToday);
  state.manzilDawnPassedToday = Boolean(state.manzilDawnPassedToday);
  state.manzilMaghribPassedToday = Boolean(state.manzilMaghribPassedToday);
  state.sabqiDawnPassedToday = Boolean(state.sabqiDawnPassedToday);
  state.sabaqManualFrozen = Boolean(state.sabaqManualFrozen);
  state.sabaqFrozen = Boolean(state.sabaqFrozen);
  state.sabaqFrozenForNextDay = Boolean(state.sabaqFrozenForNextDay);
  if (state.sabaqManualFrozen) {
    state.sabaqFrozen = true;
    state.sabaqFrozenExternal = true;
    state.sabaqFrozenForNextDay = true;
  } else if (state.manzilFailedToday || state.sabqiFailedToday) {
    state.sabaqFrozen = true;
    state.sabaqFrozenExternal = typeof state.sabaqFrozenExternal === 'boolean' ? state.sabaqFrozenExternal : false;
  } else {
    state.sabaqFrozenExternal = typeof state.sabaqFrozenExternal === 'boolean'
      ? state.sabaqFrozenExternal
      : Boolean(state.sabaqFrozen);
  }
  if (typeof state.completedDate !== 'string' || !dateRe.test(state.completedDate)) state.completedDate = getLocalDateString();
  if (typeof state.gateAdvancedDate !== 'string' || !dateRe.test(state.gateAdvancedDate)) state.gateAdvancedDate = null;
  state.timerAlarmEnabled = state.timerAlarmEnabled !== false;
  if (!['system', 'light', 'dark'].includes(state.themePreference)) state.themePreference = 'system';
  state.updatedAt = Number(state.updatedAt) || 0;
  state.undoStack = (Array.isArray(state.undoStack) ? state.undoStack : [])
    .filter((item) => item && typeof item === 'object' && typeof item.type === 'string')
    .slice(-MAX_UNDO_STACK);
  return state;
}

export function hydrateCanonicalState(parsed) {
  const defaults = getDefaultState();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
  if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== null && Number(parsed.schemaVersion) !== SCHEMA_VERSION) {
    return defaults;
  }
  const sabaqNorm = parsed.sabaq ? normalizeSabaqState(parsed.sabaq) : defaults.sabaq;
  const merged = {
    ...defaults,
    ...parsed,
    schemaVersion: SCHEMA_VERSION,
    sabaq: sabaqNorm,
    sabqiHistory: Array.isArray(parsed.sabqiHistory) ? parsed.sabqiHistory.slice(-7) : defaults.sabqiHistory,
    manualPrayerTimes: { ...defaults.manualPrayerTimes, ...(parsed.manualPrayerTimes || {}) },
    gpsLocation: { ...defaults.gpsLocation, ...(parsed.gpsLocation || {}) }
  };
  return sanitizeLoadedState(merged);
}
