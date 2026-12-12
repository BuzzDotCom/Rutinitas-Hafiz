import { store, uiState, uiStore } from '../state/store.js';
import { dom } from '../ui/dom-refs.js';

export function syncAndroidSurfacePreferences() {
  const bridge = window.RutinitasAndroid;
  try {
    // [LOCKSCREEN-DEFAULT-OFF] Default false jika belum pernah diatur
    if (bridge && typeof bridge.isLockScreenSurfaceEnabled === 'function') {
      uiStore.patch({ lockScreenSurfaceEnabled: Boolean(bridge.isLockScreenSurfaceEnabled()) });
    } else {
      const storedLock = localStorage.getItem('rutinitas_lockscreen_surface');
      uiStore.patch({ lockScreenSurfaceEnabled: storedLock === 'true' });
    }
    if (bridge && typeof bridge.isNotificationSurfaceEnabled === 'function') {
      uiStore.patch({ notificationSurfaceEnabled: Boolean(bridge.isNotificationSurfaceEnabled()) });
    } else {
      const stored = localStorage.getItem('rutinitas_notification_surface');
      uiStore.patch({ notificationSurfaceEnabled: stored === null ? true : stored === 'true' });
    }
  } catch (_) {}
  if (dom.toggleLockScreenSurfaceBtn) {
    dom.toggleLockScreenSurfaceBtn.classList.toggle('selected', uiState.lockScreenSurfaceEnabled);
    dom.toggleLockScreenSurfaceBtn.textContent = uiState.lockScreenSurfaceEnabled
      ? 'TAMPIL DI LAYAR KUNCI · AKTIF'
      : 'TAMPIL DI LAYAR KUNCI · NONAKTIF';
  }
  if (dom.lockScreenActivationHint) {
    dom.lockScreenActivationHint.textContent = uiState.lockScreenSurfaceEnabled
      ? 'Aktif: tampil langsung saat layar kunci menyala. Butuh izin Tampilkan di atas aplikasi lain di Android.'
      : 'Nonaktif: tetap di balik kunci layar Android.';
  }
  if (dom.toggleNotificationSurfaceBtn) {
    dom.toggleNotificationSurfaceBtn.classList.toggle('selected', uiState.notificationSurfaceEnabled);
    dom.toggleNotificationSurfaceBtn.textContent = uiState.notificationSurfaceEnabled
      ? 'NOTIFIKASI RUTINITAS · AKTIF'
      : 'NOTIFIKASI RUTINITAS · NONAKTIF';
  }
}

export function applyThemePreference() {
  const state = store.getState();
  const preference = state && ['system', 'light', 'dark'].includes(state.themePreference)
    ? state.themePreference
    : 'system';

  let systemDark = false;
  const androidBridge = window.RutinitasAndroid;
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
  if (androidBridge && typeof androidBridge.setSystemTheme === 'function') {
    androidBridge.setSystemTheme(isDark);
  }
  return effectiveTheme;
}
