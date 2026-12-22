import { PRIMARY_HIFZ_WINDOW_KEY } from '../state/constants.js';
import { store } from '../state/store.js';

export let audioCtx = null;

export let wakeLockSentinel = null;

export let wakeLockPending = false;

export const firedAlarmKeys = new Set();

let foregroundTimerCancelHandler = null;

export function setForegroundTimerCancelHandler(fn) {
  foregroundTimerCancelHandler = typeof fn === 'function' ? fn : null;
}

export function consumeAndroidFiredAlarms() {
  const bridge = typeof window !== 'undefined' ? window.RutinitasAndroid : null;
  if (!bridge || typeof bridge.consumeFiredTimerAlarms !== 'function') return [];
  let raw = '[]';
  try {
    raw = bridge.consumeFiredTimerAlarms();
  } catch (_) {
    return [];
  }
  let list;
  try {
    list = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
  } catch (_) {
    return [];
  }
  if (!Array.isArray(list) || list.length === 0) return [];

  const consumed = [];
  list.forEach((item) => {
    const id = typeof item === 'string' ? item.trim() : '';
    if (!id) return;
    firedAlarmKeys.add(id);
    consumed.push(id);
  });

  if (consumed.length === 0) return [];

  const state = store.getState();
  const blockTimers = (state && state.blockTimers) || {};
  const keysToMark = [];
  for (const [tKey, rec] of Object.entries(blockTimers)) {
    if (tKey === PRIMARY_HIFZ_WINDOW_KEY || !rec || !rec.startedAtMs || rec.alarmFired) continue;
    if (firedAlarmKeys.has(`${tKey}_${rec.startedAtMs}`)) {
      keysToMark.push(tKey);
    }
  }
  if (keysToMark.length > 0) {
    store.dispatch({ type: 'MARK_ALARMS_FIRED', keys: keysToMark, meta: { skipNotify: true } });
  }
  return consumed;
}

export function suppressExpiredTimersSilently(now = new Date()) {
  const state = store.getState();
  const entries = Object.entries((state && state.blockTimers) || {});
  if (entries.length === 0) return [];
  const nowMs = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
  const keysToMark = [];
  for (const [tKey, rec] of entries) {
    if (tKey === PRIMARY_HIFZ_WINDOW_KEY || !rec || !rec.startedAtMs || rec.alarmFired) continue;
    const elapsedSecs = Math.floor((nowMs - rec.startedAtMs) / 1000);
    const durSecs = Number(rec.durSecs) || 0;
    if (durSecs > 0 && elapsedSecs >= durSecs) {
      firedAlarmKeys.add(`${tKey}_${rec.startedAtMs}`);
      keysToMark.push(tKey);
    }
  }
  if (keysToMark.length > 0) {
    store.dispatch({ type: 'MARK_ALARMS_FIRED', keys: keysToMark, meta: { skipNotify: true } });
  }
  return keysToMark;
}

export function ensureAudioContext() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    return audioCtx;
  } catch (e) {
    return null;
  }
}

export function unlockAudioContext() {
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  try {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      const res = ctx.resume();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    }
  } catch (e) {}
  return ctx;
}

export function playTimerClockChime(forceTest = false) {
  const state = store.getState();
  if (!forceTest && !(state && state.timerAlarmEnabled)) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try { navigator.vibrate([180, 100, 180, 120, 320]); } catch (_) {}
  }
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const scheduleStrikes = () => {
    const t0 = ctx.currentTime;
    const strikes = [
      { t: 0.00, f1: 880,     f2: 1760,    dur: 0.22, gain: 0.16 },
      { t: 0.28, f1: 880,     f2: 1760,    dur: 0.22, gain: 0.16 },
      { t: 0.62, f1: 1174.66, f2: 2349.32, dur: 0.55, gain: 0.20 }
    ];
    strikes.forEach((s) => {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(s.f1, t0 + s.t);
      osc2.frequency.setValueAtTime(s.f2, t0 + s.t);

      gainNode.gain.setValueAtTime(0.0001, t0 + s.t);
      gainNode.gain.exponentialRampToValueAtTime(s.gain, t0 + s.t + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + s.t + s.dur);

      osc1.connect(gainNode);
      osc2.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc1.start(t0 + s.t);
      osc2.start(t0 + s.t);
      osc1.stop(t0 + s.t + s.dur + 0.02);
      osc2.stop(t0 + s.t + s.dur + 0.02);
    });
  };

  if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    const res = ctx.resume();
    if (res && typeof res.then === 'function') {
      const chained = res.then(scheduleStrikes);
      if (chained && typeof chained.catch === 'function') chained.catch(() => {});
    } else {
      scheduleStrikes();
    }
  } else {
    scheduleStrikes();
  }
}

export async function syncWakeLock(shouldKeepAwake) {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
  try {
    if (shouldKeepAwake && !wakeLockSentinel && !wakeLockPending && document.visibilityState === 'visible') {
      wakeLockPending = true;
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockPending = false;
      const stNow = store.getState();
      const hasActive = stNow && stNow.blockTimers && Object.keys(stNow.blockTimers).length > 0;
      if (document.visibilityState !== 'visible' || !hasActive) {
        await sentinel.release();
        return;
      }
      wakeLockSentinel = sentinel;
      wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
    } else if (!shouldKeepAwake && wakeLockSentinel) {
      const sentinel = wakeLockSentinel;
      wakeLockSentinel = null;
      await sentinel.release();
    }
  } catch (e) {
    wakeLockPending = false;
  }
}

export function evaluateStartGatedAlarms(now) {
  const state = store.getState();
  const blockTimers = (state && state.blockTimers) || null;
  const timerKeys = blockTimers ? Object.keys(blockTimers) : [];
  const hasAnyRunningTimer = timerKeys.length > 0;
  // [PERF-WAKELOCK-GUARD] Skip creating async Promise every 1s when wakeLockSentinel state already matches.
  if (hasAnyRunningTimer ? (!wakeLockSentinel && !wakeLockPending) : Boolean(wakeLockSentinel)) {
    syncWakeLock(hasAnyRunningTimer);
  }

  if (!state || !state.timerAlarmEnabled || !hasAnyRunningTimer) return;
  const entries = Object.entries(blockTimers);

  const hasPotentialDue = entries.some(([tKey, rec]) => {
    if (tKey === PRIMARY_HIFZ_WINDOW_KEY || !rec || !rec.startedAtMs || rec.alarmFired) return false;
    const instanceId = `${tKey}_${rec.startedAtMs}`;
    if (firedAlarmKeys.has(instanceId)) return false;
    const elapsedSecs = Math.floor((now.getTime() - rec.startedAtMs) / 1000);
    const durSecs = Number(rec.durSecs) || 0;
    return durSecs > 0 && elapsedSecs >= durSecs;
  });
  if (hasPotentialDue) {
    consumeAndroidFiredAlarms();
  }

  const latestEntries = Object.entries((store.getState() && store.getState().blockTimers) || {});
  const bridge = typeof window !== 'undefined' ? window.RutinitasAndroid : null;
  const firedKeys = [];
  for (const [tKey, rec] of latestEntries) {
    if (tKey === PRIMARY_HIFZ_WINDOW_KEY || !rec || !rec.startedAtMs || rec.alarmFired) continue;
    const alarmInstanceId = `${tKey}_${rec.startedAtMs}`;
    if (firedAlarmKeys.has(alarmInstanceId)) {
      firedKeys.push(tKey);
      continue;
    }
    const elapsedSecs = Math.floor((now.getTime() - rec.startedAtMs) / 1000);
    const durSecs = Number(rec.durSecs) || 0;
    if (durSecs > 0 && elapsedSecs >= durSecs) {
      firedAlarmKeys.add(alarmInstanceId);
      firedKeys.push(tKey);
      playTimerClockChime(false);
      if (bridge && typeof bridge.cancelTimerAlarm === 'function') {
        bridge.cancelTimerAlarm(tKey);
      }
      if (foregroundTimerCancelHandler) {
        foregroundTimerCancelHandler(tKey);
      }
    }
  }
  if (firedKeys.length > 0) {
    store.dispatch({ type: 'MARK_ALARMS_FIRED', keys: firedKeys, meta: { skipNotify: true } });
  }
}
