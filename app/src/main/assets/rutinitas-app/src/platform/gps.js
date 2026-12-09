import { uiHooks } from '../state/ui-hooks.js';
import { appState } from '../state/store.js';
import { saveState } from '../state/persistence.js';
import { dom } from '../ui/dom-refs.js';

export let activeGpsRequestId = 0;

export let activeGpsWatchId = null;

export let gpsRefineTimer = null;

export let startupGpsScheduled = false;

export function clearActiveGpsHandles() {
  if (activeGpsWatchId !== null && navigator.geolocation && typeof navigator.geolocation.clearWatch === 'function') {
    try { navigator.geolocation.clearWatch(activeGpsWatchId); } catch (_) {}
  }
  activeGpsWatchId = null;
  if (gpsRefineTimer !== null) {
    clearTimeout(gpsRefineTimer);
    gpsRefineTimer = null;
  }
}

export function cancelPendingGpsRequest() {
  activeGpsRequestId += 1;
  clearActiveGpsHandles();
  if (dom.detectGpsBtn) {
    dom.detectGpsBtn.disabled = false;
    dom.detectGpsBtn.removeAttribute('aria-busy');
    dom.detectGpsBtn.textContent = 'DETEKSI GPS';
  }
}

export function applyGpsCoordinates(lat, lon, label, hasFix) {
  const estimatedTz = Math.max(-12, Math.min(14, Math.round(Number(lon) / 15)));
  const tzOffsetHours = hasFix ? (-new Date().getTimezoneOffset() / 60) : estimatedTz;
  appState.gpsLocation = { lat, lon, label, tzOffsetHours, hasFix };
  if (dom.inpGpsLat && document.activeElement !== dom.inpGpsLat) dom.inpGpsLat.value = Number(lat).toFixed(4);
  if (dom.inpGpsLon && document.activeElement !== dom.inpGpsLon) dom.inpGpsLon.value = Number(lon).toFixed(4);
  saveState(appState);
  if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) {
    uiHooks.syncSettingsDrawerUI({ activeOnly: true });
  }
  uiHooks.render();
}

export function requestGpsLocation({ silent = false } = {}) {
  if (!navigator.geolocation) {
    if (!silent) uiHooks.showDrawerToast('GPS TIDAK DIDUKUNG PERANGKAT INI');
    return;
  }
  if (!window.isSecureContext) {
    if (!silent) uiHooks.showDrawerToast('DIBLOKIR FILE LOKAL · GUNAKAN HTTPS/LOCALHOST ATAU INPUT LINTANG/BUJUR');
    return;
  }
  if (dom.detectGpsBtn && dom.detectGpsBtn.disabled) return;
  clearActiveGpsHandles();
  const reqId = ++activeGpsRequestId;
  if (!silent && dom.detectGpsBtn) {
    dom.detectGpsBtn.disabled = true;
    dom.detectGpsBtn.setAttribute('aria-busy', 'true');
    dom.detectGpsBtn.textContent = 'MENCARI...';
  }
  let settled = false;
  let bestFallbackPos = null;
  const finishGpsSearch = () => {
    if (reqId !== activeGpsRequestId) return;
    clearActiveGpsHandles();
    if (!silent && dom.detectGpsBtn) {
      dom.detectGpsBtn.disabled = false;
      dom.detectGpsBtn.removeAttribute('aria-busy');
      dom.detectGpsBtn.textContent = 'DETEKSI GPS';
    }
  };
  const onError = (err) => {
    if (reqId !== activeGpsRequestId || settled) return;
    if (bestFallbackPos) {
      commitPos(bestFallbackPos);
      return;
    }
    settled = true;
    finishGpsSearch();
    if (silent) return;
    if (err && err.code === 1) uiHooks.showDrawerToast('IZIN GPS DITOLAK · BUKA IZIN LOKASI');
    else if (err && err.code === 2) uiHooks.showDrawerToast('LOKASI TIDAK TERSEDIA · NYALAKAN LOKASI PERANGKAT');
    else if (err && err.code === 3) uiHooks.showDrawerToast('PENCARIAN HABIS WAKTU · COBA LAGI ATAU ISI KOORDINAT');
    else uiHooks.showDrawerToast('GPS GAGAL · COBA LAGI ATAU ISI KOORDINAT MANUAL');
  };
  function commitPos(pos) {
    if (reqId !== activeGpsRequestId || settled) return;
    const rawLat = pos && pos.coords ? pos.coords.latitude : null;
    const rawLon = pos && pos.coords ? pos.coords.longitude : null;
    const lat = rawLat === null || rawLat === undefined || rawLat === '' ? NaN : Number(rawLat);
    const lon = rawLon === null || rawLon === undefined || rawLon === '' ? NaN : Number(rawLon);
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
      onError({ code: 2 });
      return;
    }
    settled = true;
    finishGpsSearch();
    // [FIX-GPS-BOOT] Pertahankan penjaga hasFix === true agar pilihan Default Bandung & Koordinat Manual tidak tertimpa saat boot
    if (silent && (appState.prayerSource !== 'gps' || !appState.gpsLocation || appState.gpsLocation.hasFix !== true)) return;
    applyGpsCoordinates(lat, lon, 'GPS Perangkat', true);
    if (!silent) uiHooks.showDrawerToast('KOORDINAT GPS TERKUNCI');
  }
  const onWatchSuccess = (pos) => {
    if (reqId !== activeGpsRequestId || settled) return;
    const rawLat = pos && pos.coords ? pos.coords.latitude : null;
    const rawLon = pos && pos.coords ? pos.coords.longitude : null;
    const lat = rawLat === null || rawLat === undefined || rawLat === '' ? NaN : Number(rawLat);
    const lon = rawLon === null || rawLon === undefined || rawLon === '' ? NaN : Number(rawLon);
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
      onError({ code: 2 });
      return;
    }
    const rawAcc = pos && pos.coords ? pos.coords.accuracy : null;
    const acc = rawAcc === null || rawAcc === undefined || rawAcc === '' ? NaN : Number(rawAcc);
    const isFine = !Number.isFinite(acc) || acc <= 0 || acc <= 150;
    if (isFine) {
      commitPos(pos);
      return;
    }
    const prevRawAcc = bestFallbackPos && bestFallbackPos.coords ? bestFallbackPos.coords.accuracy : null;
    const prevAcc = (prevRawAcc === null || prevRawAcc === undefined || prevRawAcc === '') ? Infinity : Number(prevRawAcc);
    if (!bestFallbackPos || acc <= (Number.isFinite(prevAcc) && prevAcc > 0 ? prevAcc : Infinity)) {
      bestFallbackPos = pos;
    }
    if (gpsRefineTimer === null) {
      gpsRefineTimer = setTimeout(() => {
        gpsRefineTimer = null;
        if (reqId !== activeGpsRequestId || settled) return;
        if (bestFallbackPos) commitPos(bestFallbackPos);
      }, 5500);
    }
  };
  const onHighAccFail = (err) => {
    if (reqId !== activeGpsRequestId || settled) return;
    if (bestFallbackPos) {
      commitPos(bestFallbackPos);
      return;
    }
    clearActiveGpsHandles();
    if (err && (err.code === 2 || err.code === 3)) {
      try {
        navigator.geolocation.getCurrentPosition(commitPos, onError, {
          enableHighAccuracy: false, timeout: 10000, maximumAge: 600000
        });
      } catch (e) {
        onError(e);
      }
    } else {
      onError(err);
    }
  };
  const hiOpts = {
    enableHighAccuracy: true,
    timeout: 22000,
    maximumAge: silent ? 300000 : 60000
  };
  try {
    if (typeof navigator.geolocation.watchPosition === 'function') {
      activeGpsWatchId = navigator.geolocation.watchPosition(onWatchSuccess, onHighAccFail, hiOpts);
    } else {
      navigator.geolocation.getCurrentPosition(commitPos, onHighAccFail, hiOpts);
    }
  } catch (err) {
    onError(err);
  }
}
