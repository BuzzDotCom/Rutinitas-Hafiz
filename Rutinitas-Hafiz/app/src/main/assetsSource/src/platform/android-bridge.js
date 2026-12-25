import { PRIMARY_HIFZ_WINDOW_KEY } from '../state/constants.js';
import { normalizeLang, t } from '../i18n/index.js';
import { store, uiState, uiStore } from '../state/store.js';
import { buildDailySchedule } from '../domain/schedule-engine.js';
import { firedAlarmKeys } from './alarm-wakelock.js';
import { dom } from '../ui/dom-refs.js';
import { getAndroidBridge } from './android-native.js';

let hasInitializedAlarmSync = false;
let lastSyncedAlarmEnabled = null;
const lastSyncedAlarmSpecs = new Map();

const SURFACE_SYNC_DEDUPE_MS = 250;
let lastResumeSurfaceBridgeRef = null;
let lastResumeSurfaceSyncAtMs = 0;
let lastResumeSurfaceLang = '';

let lastSyncedThemeBridgeRef = null;
let lastSyncedThemeSig = '';

let lastSyncedLangBridgeRef = null;
let lastSyncedLang = '';
let lastLockHintKey = '';

export function forgetSyncedTimerAlarm(tKey) {
  if (tKey) lastSyncedAlarmSpecs.delete(tKey);
}

function resolveAlarmTextForTimerKey(state, tKey, scheduleRef) {
  const isEn = normalizeLang(state && state.language) === 'en';
  const donePrefix = isEn ? 'Timer Finished' : 'Timer Selesai';
  const fallbackStepBody = isEn ? 'Memorization step timer has ended.' : 'Waktu langkah hafalan telah berakhir.';
  const fallbackActBody = isEn ? 'Activity timer has ended.' : 'Waktu aktivitas telah berakhir.';
  const dawnLabelFallback = isEn ? 'Fajr Memorization' : 'Hafalan Subuh';
  const customRoutines = Array.isArray(state && state.customRoutines) ? state.customRoutines : [];
  if (tKey.startsWith('primary_hifz_step_')) {
    const stepIdx = Number(tKey.slice('primary_hifz_step_'.length));
    const hifz = scheduleRef && scheduleRef.hifz;
    const step = hifz && Array.isArray(hifz.steps) ? hifz.steps[stepIdx] : null;
    if (step) {
      const title = `${donePrefix} · ${step.label || dawnLabelFallback}`;
      const body = (step.startText && step.finishText)
        ? `${step.startText} → ${step.finishText}`
        : (step.cue || fallbackStepBody);
      return { title, body };
    }
    return { title: `${donePrefix} · ${dawnLabelFallback}`, body: fallbackStepBody };
  }
  const blocks = scheduleRef && Array.isArray(scheduleRef.blocks) ? scheduleRef.blocks : [];
  const blk = blocks.find((b) => b && b.id === tKey);
  if (blk) {
    const title = `${donePrefix} · ${blk.title}`;
    const body = (blk.hifzTargetStart && blk.hifzTargetFinish)
      ? `${blk.hifzTargetStart} → ${blk.hifzTargetFinish}`
      : (blk.hifzTarget || blk.protocol || fallbackActBody);
    return { title, body };
  }
  const customDef = customRoutines.find((r) => r && r.id === tKey);
  if (customDef) {
    return {
      title: `${donePrefix} · ${customDef.title}`,
      body: customDef.protocol || fallbackActBody
    };
  }
  return { title: `${donePrefix} · ${isEn ? 'Routine' : 'Rutinitas'}`, body: fallbackActBody };
}

export function syncTimerAlarmsToAndroid(state, now = new Date(), action = null) {
  const bridge = getAndroidBridge();
  if (!bridge) return;

  const alarmEnabled = !state || state.timerAlarmEnabled !== false;
  const actionType = action && action.type ? action.type : '';
  const hasEnabledApi = typeof bridge.setTimerAlarmEnabled === 'function';
  const hasScheduleApi = typeof bridge.scheduleTimerAlarm === 'function';
  const hasCancelApi = typeof bridge.cancelTimerAlarm === 'function';
  const hasCancelAllApi = typeof bridge.cancelAllTimerAlarms === 'function';

  const forceResyncMeta = actionType === 'TOGGLE_TIMER_ALARM'
    || actionType === 'IMPORT_STATE'
    || actionType === 'RESET_ENGINE_STATE'
    || actionType === 'RESTORE_IDB_STATE';

  if (hasEnabledApi && (!hasInitializedAlarmSync || lastSyncedAlarmEnabled !== alarmEnabled || forceResyncMeta)) {
    bridge.setTimerAlarmEnabled(alarmEnabled);
  }

  if (!alarmEnabled) {
    if (hasCancelAllApi && (!hasInitializedAlarmSync || lastSyncedAlarmEnabled !== false || lastSyncedAlarmSpecs.size > 0 || actionType === 'RESET_TODAY' || forceResyncMeta)) {
      bridge.cancelAllTimerAlarms();
    }
    lastSyncedAlarmSpecs.clear();
    lastSyncedAlarmEnabled = false;
    hasInitializedAlarmSync = true;
    return;
  }

  const nowMs = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
  const entries = Object.entries((state && state.blockTimers) || {});
  const desired = new Map();

  let scheduleRef = null;
  const getSched = () => {
    if (!scheduleRef) scheduleRef = buildDailySchedule(state, now instanceof Date ? now : new Date(nowMs));
    return scheduleRef;
  };

  for (const [tKey, rec] of entries) {
    if (tKey === PRIMARY_HIFZ_WINDOW_KEY || !rec || !rec.startedAtMs || rec.alarmFired) continue;
    const instanceId = `${tKey}_${rec.startedAtMs}`;
    if (firedAlarmKeys.has(instanceId)) continue;
    const durSecs = Number(rec.durSecs) || 0;
    const triggerAtMs = Number(rec.startedAtMs) + durSecs * 1000;
    if (!(durSecs > 0 && triggerAtMs > nowMs)) continue;

    const { title, body } = resolveAlarmTextForTimerKey(state, tKey, getSched());
    const sig = `${triggerAtMs}|${rec.startedAtMs}|${title}|${body}`;
    desired.set(tKey, { triggerAtMs, startedAtMs: Number(rec.startedAtMs), title, body, sig });
  }

  if (actionType === 'RESET_TODAY' || (!hasInitializedAlarmSync && desired.size === 0)) {
    if (hasCancelAllApi) bridge.cancelAllTimerAlarms();
    lastSyncedAlarmSpecs.clear();
  } else {
    for (const prevKey of Array.from(lastSyncedAlarmSpecs.keys())) {
      if (!desired.has(prevKey)) {
        const recNow = state && state.blockTimers && state.blockTimers[prevKey];
        const alreadyFiredNow = Boolean(recNow && (recNow.alarmFired || firedAlarmKeys.has(`${prevKey}_${recNow.startedAtMs}`)));
        if (!alreadyFiredNow && hasCancelApi) {
          bridge.cancelTimerAlarm(prevKey);
        }
        lastSyncedAlarmSpecs.delete(prevKey);
      }
    }
  }

  if (hasScheduleApi) {
    for (const [tKey, spec] of desired.entries()) {
      if (lastSyncedAlarmSpecs.get(tKey) !== spec.sig) {
        bridge.scheduleTimerAlarm(tKey, spec.triggerAtMs, spec.startedAtMs, spec.title, spec.body);
        lastSyncedAlarmSpecs.set(tKey, spec.sig);
      }
    }
  }

  lastSyncedAlarmEnabled = true;
  hasInitializedAlarmSync = true;
}

export function renderLockScreenActivationHint(enabled, langOverride = null) {
  if (!dom.lockScreenActivationHint) return;
  const lang = normalizeLang(langOverride || (store.getState() && store.getState().language));
  const nextKey = `${enabled ? 1 : 0}|${lang}`;
  if (lastLockHintKey === nextKey && dom.lockScreenActivationHint.childNodes.length > 0) return;
  lastLockHintKey = nextKey;
  const isEn = lang === 'en';
  dom.lockScreenActivationHint.textContent = '';
  if (enabled) {
    dom.lockScreenActivationHint.appendChild(document.createTextNode(t(lang, 'sys.lockHintPrefix')));
    const strongEl = document.createElement('strong');
    strongEl.textContent = t(lang, 'sys.lockHintStrong');
    dom.lockScreenActivationHint.appendChild(strongEl);
    dom.lockScreenActivationHint.appendChild(document.createTextNode(t(lang, 'sys.lockHintSuffix')));
  } else {
    dom.lockScreenActivationHint.textContent = isEn
      ? 'Inactive: stays behind the Android lock screen.'
      : 'Nonaktif: tetap di balik kunci layar Android.';
  }
}

export function getLauncherBridgeState() {
  const bridge = getAndroidBridge();
  if (!bridge) return { enabled: false, isDefault: false };
  let enabled = false;
  let isDefault = false;
  try {
    enabled = typeof bridge.isLauncherModeEnabled === 'function' && Boolean(bridge.isLauncherModeEnabled());
  } catch (_) {}
  try {
    isDefault = typeof bridge.isDefaultHomeApp === 'function' && Boolean(bridge.isDefaultHomeApp());
  } catch (_) {}
  return { enabled, isDefault };
}

export function syncLauncherModeUI(langOverride = null, stateOverride = null) {
  const bridge = getAndroidBridge();
  const st = store.getState();
  const lang = normalizeLang(langOverride || (st && st.language));
  const isEn = lang === 'en';
  const bridgeState = stateOverride ? null : getLauncherBridgeState();
  const enabled = stateOverride ? Boolean(stateOverride.enabled) : bridgeState.enabled;
  const isDefault = stateOverride ? Boolean(stateOverride.isDefault) : bridgeState.isDefault;
  const showTrigger = Boolean(bridge && (enabled || isDefault));

  if (dom.toggleLauncherModeBtn) {
    const nextToggleText = isEn
      ? (enabled ? 'LAUNCHER MODE · ON' : 'LAUNCHER MODE · OFF')
      : (enabled ? 'MODE LAUNCHER · AKTIF' : 'MODE LAUNCHER · NONAKTIF');
    if (dom.toggleLauncherModeBtn.classList.contains('selected') !== enabled) {
      dom.toggleLauncherModeBtn.classList.toggle('selected', enabled);
    }
    const nextPressed = enabled ? 'true' : 'false';
    if (dom.toggleLauncherModeBtn.getAttribute('aria-pressed') !== nextPressed) {
      dom.toggleLauncherModeBtn.setAttribute('aria-pressed', nextPressed);
    }
    if (dom.toggleLauncherModeBtn.textContent !== nextToggleText) {
      dom.toggleLauncherModeBtn.textContent = nextToggleText;
    }
  }
  if (dom.launcherStatusHint) {
    let nextHintText = '';
    if (isDefault) {
      nextHintText = isEn
        ? 'Active as default Home screen. Turning this off clears the default Home role in Android.'
        : 'Aktif sebagai layar utama bawaan. Menonaktifkan mode ini akan melepas peran layar utama bawaan di Android.';
    } else if (enabled) {
      nextHintText = isEn
        ? 'Enabled. Open Home screen settings below to choose Rutinitas as your default launcher.'
        : 'Aktif. Buka setelan layar utama di bawah untuk memilih Rutinitas sebagai launcher bawaan.';
    } else {
      nextHintText = isEn
        ? 'Inactive: Rutinitas runs as a normal app.'
        : 'Nonaktif: Rutinitas berjalan sebagai aplikasi biasa.';
    }
    if (dom.launcherStatusHint.textContent !== nextHintText) {
      dom.launcherStatusHint.textContent = nextHintText;
    }
  }
  if (dom.openAppLauncherBtn && dom.openAppLauncherBtn.classList.contains('hidden') !== !showTrigger) {
    dom.openAppLauncherBtn.classList.toggle('hidden', !showTrigger);
  }
  return { enabled, isDefault, showTrigger };
}

function applyAlarmAudioWarningText(rawWarning) {
  if (!dom.alarmVolumeZeroHint) return;
  const audioWarning = String(rawWarning || '').trim();
  const shouldHide = !audioWarning;
  if (audioWarning && dom.alarmVolumeZeroHint.textContent !== audioWarning) {
    dom.alarmVolumeZeroHint.textContent = audioWarning;
  }
  if (dom.alarmVolumeZeroHint.classList.contains('hidden') !== shouldHide) {
    dom.alarmVolumeZeroHint.classList.toggle('hidden', shouldHide);
  }
}

export function syncAndroidSurfacePreferences() {
  const perfT0 = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : 0;
  const bridge = getAndroidBridge();
  const st = store.getState();
  const lang = normalizeLang(st && st.language);
  const isEn = lang === 'en';
  let snap = null;
  if (bridge && typeof bridge.getSurfaceStateSnapshotJson === 'function') {
    try {
      const parsed = JSON.parse(String(bridge.getSurfaceStateSnapshotJson() || '{}'));
      if (parsed && typeof parsed === 'object') snap = parsed;
    } catch (_) {
      snap = null;
    }
  }
  try {
    // [LOCKSCREEN-DEFAULT-OFF] Default false jika belum pernah diatur
    if (snap && 'lockScreen' in snap) {
      uiStore.patch({ lockScreenSurfaceEnabled: Boolean(snap.lockScreen) });
    } else if (bridge && typeof bridge.isLockScreenSurfaceEnabled === 'function') {
      uiStore.patch({ lockScreenSurfaceEnabled: Boolean(bridge.isLockScreenSurfaceEnabled()) });
    } else {
      const storedLock = localStorage.getItem('rutinitas_lockscreen_surface');
      uiStore.patch({ lockScreenSurfaceEnabled: storedLock === 'true' });
    }
    if (snap && 'notification' in snap) {
      uiStore.patch({ notificationSurfaceEnabled: Boolean(snap.notification) });
    } else if (bridge && typeof bridge.isNotificationSurfaceEnabled === 'function') {
      uiStore.patch({ notificationSurfaceEnabled: Boolean(bridge.isNotificationSurfaceEnabled()) });
    } else {
      const stored = localStorage.getItem('rutinitas_notification_surface');
      uiStore.patch({ notificationSurfaceEnabled: stored === null ? true : stored === 'true' });
    }
  } catch (_) {}
  if (dom.toggleLockScreenSurfaceBtn) {
    const nextLockText = isEn
      ? (uiState.lockScreenSurfaceEnabled ? 'SHOW ON LOCK SCREEN · ON' : 'SHOW ON LOCK SCREEN · OFF')
      : (uiState.lockScreenSurfaceEnabled ? 'TAMPIL DI LAYAR KUNCI · AKTIF' : 'TAMPIL DI LAYAR KUNCI · NONAKTIF');
    if (dom.toggleLockScreenSurfaceBtn.classList.contains('selected') !== uiState.lockScreenSurfaceEnabled) {
      dom.toggleLockScreenSurfaceBtn.classList.toggle('selected', uiState.lockScreenSurfaceEnabled);
    }
    if (dom.toggleLockScreenSurfaceBtn.textContent !== nextLockText) {
      dom.toggleLockScreenSurfaceBtn.textContent = nextLockText;
    }
  }
  renderLockScreenActivationHint(uiState.lockScreenSurfaceEnabled, st && st.language);
  if (dom.toggleNotificationSurfaceBtn) {
    const nextNotifText = isEn
      ? (uiState.notificationSurfaceEnabled ? 'ROUTINE NOTIFICATION · ON' : 'ROUTINE NOTIFICATION · OFF')
      : (uiState.notificationSurfaceEnabled ? 'NOTIFIKASI RUTINITAS · AKTIF' : 'NOTIFIKASI RUTINITAS · NONAKTIF');
    if (dom.toggleNotificationSurfaceBtn.classList.contains('selected') !== uiState.notificationSurfaceEnabled) {
      dom.toggleNotificationSurfaceBtn.classList.toggle('selected', uiState.notificationSurfaceEnabled);
    }
    if (dom.toggleNotificationSurfaceBtn.textContent !== nextNotifText) {
      dom.toggleNotificationSurfaceBtn.textContent = nextNotifText;
    }
  }
  const showNotifPrompt = snap
    ? Boolean(snap.canPost === false || snap.channelBlocked === true)
    : Boolean(
      bridge && (
        (typeof bridge.canPostNotifications === 'function' && !bridge.canPostNotifications())
        || (typeof bridge.isTimerAlarmChannelBlocked === 'function' && bridge.isTimerAlarmChannelBlocked())
      )
    );
  if (dom.timerNotifPermissionHint && dom.timerNotifPermissionHint.classList.contains('hidden') !== !showNotifPrompt) {
    dom.timerNotifPermissionHint.classList.toggle('hidden', !showNotifPrompt);
  }
  if (dom.openTimerNotifPermissionBtn && dom.openTimerNotifPermissionBtn.classList.contains('hidden') !== !showNotifPrompt) {
    dom.openTimerNotifPermissionBtn.classList.toggle('hidden', !showNotifPrompt);
  }

  const showExactAlarmPrompt = snap
    ? Boolean(snap.canExact === false)
    : Boolean(bridge && typeof bridge.canScheduleExactAlarms === 'function' && !bridge.canScheduleExactAlarms());
  if (dom.exactAlarmPermissionHint && dom.exactAlarmPermissionHint.classList.contains('hidden') !== !showExactAlarmPrompt) {
    dom.exactAlarmPermissionHint.classList.toggle('hidden', !showExactAlarmPrompt);
  }
  if (dom.openExactAlarmSettingsBtn && dom.openExactAlarmSettingsBtn.classList.contains('hidden') !== !showExactAlarmPrompt) {
    dom.openExactAlarmSettingsBtn.classList.toggle('hidden', !showExactAlarmPrompt);
  }

  if (snap) {
    syncLauncherModeUI(st && st.language, { enabled: snap.launcherEnabled, isDefault: snap.isDefaultHome });
    applyAlarmAudioWarningText(snap.audioWarning);
  } else {
    syncLauncherModeUI(st && st.language);
    syncAlarmAudioWarningOnly();
  }
  if (perfT0 > 0) {
    const dt = performance.now() - perfT0;
    if (dt >= 2 && typeof console !== 'undefined' && typeof console.log === 'function') {
      console.log(`[PERF] surface_sync ms=${dt.toFixed(1)} snap=${snap ? 1 : 0}`);
    }
  }
}

// [PERF-SURFACE-DEDUPE] Dedupe back-to-back onResume/visibility -> onWindowFocusChanged(true) calls without throttling explicit actions or standalone checks.
export function syncAndroidSurfacePreferencesOnResume() {
  const bridge = getAndroidBridge();
  const st = store.getState();
  const curLang = normalizeLang(st && st.language);
  const nowMs = Date.now();
  if (bridge === lastResumeSurfaceBridgeRef
      && curLang === lastResumeSurfaceLang
      && (nowMs - lastResumeSurfaceSyncAtMs) < SURFACE_SYNC_DEDUPE_MS) {
    return;
  }
  lastResumeSurfaceBridgeRef = bridge;
  lastResumeSurfaceSyncAtMs = nowMs;
  lastResumeSurfaceLang = curLang;
  syncAndroidSurfacePreferences();
}

export function syncAndroidSurfacePreferencesOnCheck() {
  const bridge = getAndroidBridge();
  const st = store.getState();
  const curLang = normalizeLang(st && st.language);
  const nowMs = Date.now();
  if (bridge === lastResumeSurfaceBridgeRef
      && curLang === lastResumeSurfaceLang
      && (nowMs - lastResumeSurfaceSyncAtMs) < SURFACE_SYNC_DEDUPE_MS) {
    return;
  }
  syncAndroidSurfacePreferences();
}

//! [PERF-ALARM-AUDIO-HINT] Lightweight check for audio warning only; updates DOM only when text or visibility changes.
export function syncAlarmAudioWarningOnly() {
  if (!dom.alarmVolumeZeroHint) return;
  const bridge = getAndroidBridge();
  const st = store.getState();
  const isEn = normalizeLang(st && st.language) === 'en';
  const fallbackVolWarn = isEn
    ? 'Android alarm volume is 0. Raise alarm volume using your phone volume buttons so it is audible while the screen is off.'
    : 'Volume Alarm Android sedang 0. Naikkan volume alarm di tombol volume HP agar bunyi terdengar saat layar mati.';
  const audioWarning = (bridge && typeof bridge.getAlarmAudioWarning === 'function')
    ? String(bridge.getAlarmAudioWarning() || '').trim()
    : ((bridge && typeof bridge.isAlarmVolumeZero === 'function' && bridge.isAlarmVolumeZero())
      ? fallbackVolWarn
      : '');
  applyAlarmAudioWarningText(audioWarning);
}

export function triggerTapFeedback(mode, isPrimary = false) {
  if (!mode || mode === 'off') return;
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.triggerTapFeedback !== 'function') return;
  try {
    bridge.triggerTapFeedback(String(mode), Boolean(isPrimary));
  } catch (_) {}
}

// [NATIVE-I18N-SYNC] Sync active language to Android host so native toasts/channels/warnings match ID/EN.
export function syncLanguageToAndroid(langOverride = null) {
  const androidBridge = getAndroidBridge();
  if (!androidBridge || typeof androidBridge.setLanguage !== 'function') return;
  const safeLang = normalizeLang(langOverride || (store.getState() && store.getState().language));
  if (lastSyncedLangBridgeRef === androidBridge && lastSyncedLang === safeLang) return;
  lastSyncedLangBridgeRef = androidBridge;
  lastSyncedLang = safeLang;
  try {
    androidBridge.setLanguage(safeLang);
  } catch (_) {}
}

export function applyThemePreference() {
  const state = store.getState();
  const preference = state && ['system', 'light', 'dark'].includes(state.themePreference)
    ? state.themePreference
    : 'system';

  let systemDark = false;
  const androidBridge = getAndroidBridge();
  if (androidBridge && typeof androidBridge.isSystemDarkMode === 'function') {
    systemDark = Boolean(androidBridge.isSystemDarkMode());
  } else if (typeof window.matchMedia === 'function') {
    systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  const isDark = preference === 'dark' || (preference === 'system' && systemDark);
  const effectiveTheme = isDark ? 'dark' : 'light';
  if (document.documentElement) document.documentElement.setAttribute('data-theme', effectiveTheme);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', isDark ? '#0F1612' : '#F5F7F3');
  if (dom.themePreferenceSelect && dom.themePreferenceSelect.value !== preference) {
    dom.themePreferenceSelect.value = preference;
  }
  // [PERF-THEME-BRIDGE-CACHE] Only cross the JS->Java bridge when theme preference or dark state changed.
  if (androidBridge) {
    const themeSig = `${preference}|${isDark ? 1 : 0}`;
    if (lastSyncedThemeBridgeRef !== androidBridge || lastSyncedThemeSig !== themeSig) {
      lastSyncedThemeBridgeRef = androidBridge;
      lastSyncedThemeSig = themeSig;
      if (typeof androidBridge.setThemePreference === 'function') {
        androidBridge.setThemePreference(preference);
      }
      if (typeof androidBridge.setSystemTheme === 'function') {
        androidBridge.setSystemTheme(isDark);
      }
    }
  }
  return effectiveTheme;
}
