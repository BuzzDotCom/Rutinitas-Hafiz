import { normalizeLang } from '../i18n/index.js';
import { store } from '../state/store.js';
import { dom } from '../ui/dom-refs.js';
import { getAndroidBridge } from './android-native.js';

let gpsToastHandler = null;

export function setGpsToastHandler(fn) {
  gpsToastHandler = typeof fn === 'function' ? fn : null;
}

function notifyGpsToast(msg) {
  if (gpsToastHandler) gpsToastHandler(msg);
}

export let activeGpsRequestId = 0;

export let activeGpsWatchId = null;

export let gpsRefineTimer = null;

let startupGpsScheduled = false;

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
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  if (dom.detectGpsBtn) {
    dom.detectGpsBtn.disabled = false;
    dom.detectGpsBtn.removeAttribute('aria-busy');
    dom.detectGpsBtn.textContent = isEn ? 'DETECT GPS' : 'DETEKSI GPS';
  }
}

export function applyGpsCoordinates(lat, lon, label, hasFix) {
  const estimatedTz = Math.max(-12, Math.min(14, Math.round(Number(lon) / 15)));
  const tzOffsetHours = hasFix ? (-new Date().getTimezoneOffset() / 60) : estimatedTz;
  if (dom.inpGpsLat && document.activeElement !== dom.inpGpsLat) dom.inpGpsLat.value = Number(lat).toFixed(4);
  if (dom.inpGpsLon && document.activeElement !== dom.inpGpsLon) dom.inpGpsLon.value = Number(lon).toFixed(4);
  store.dispatch({
    type: 'UPDATE_PRAYER',
    gpsLocation: { lat, lon, label, tzOffsetHours, hasFix },
    meta: { activeOnlySettings: true }
  });
}

export function requestGpsLocation({ silent = false } = {}) {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  if (!navigator.geolocation) {
    if (!silent) notifyGpsToast(isEn ? 'GPS NOT SUPPORTED ON THIS DEVICE' : 'GPS TIDAK DIDUKUNG PERANGKAT INI');
    return;
  }
  if (!window.isSecureContext) {
    if (!silent) {
      notifyGpsToast(isEn
        ? 'BLOCKED ON LOCAL FILE · USE HTTPS/LOCALHOST OR ENTER LATITUDE/LONGITUDE'
        : 'DIBLOKIR FILE LOKAL · GUNAKAN HTTPS/LOCALHOST ATAU INPUT LINTANG/BUJUR');
    }
    return;
  }
  if (dom.detectGpsBtn && dom.detectGpsBtn.disabled) return;
  clearActiveGpsHandles();
  const reqId = ++activeGpsRequestId;
  if (!silent && dom.detectGpsBtn) {
    dom.detectGpsBtn.disabled = true;
    dom.detectGpsBtn.setAttribute('aria-busy', 'true');
    dom.detectGpsBtn.textContent = isEn ? 'SEARCHING...' : 'MENCARI...';
  }
  let settled = false;
  let bestFallbackPos = null;
  const finishGpsSearch = () => {
    if (reqId !== activeGpsRequestId) return;
    clearActiveGpsHandles();
    if (!silent && dom.detectGpsBtn) {
      const curEn = normalizeLang(store.getState() && store.getState().language) === 'en';
      dom.detectGpsBtn.disabled = false;
      dom.detectGpsBtn.removeAttribute('aria-busy');
      dom.detectGpsBtn.textContent = curEn ? 'DETECT GPS' : 'DETEKSI GPS';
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
    const curEn = normalizeLang(store.getState() && store.getState().language) === 'en';
    if (err && err.code === 1) notifyGpsToast(curEn ? 'GPS PERMISSION DENIED · ENABLE LOCATION ACCESS' : 'IZIN GPS DITOLAK · BUKA IZIN LOKASI');
    else if (err && err.code === 2) notifyGpsToast(curEn ? 'LOCATION UNAVAILABLE · TURN ON DEVICE LOCATION' : 'LOKASI TIDAK TERSEDIA · NYALAKAN LOKASI PERANGKAT');
    else if (err && err.code === 3) notifyGpsToast(curEn ? 'GPS TIMED OUT · TRY AGAIN OR ENTER COORDINATES' : 'PENCARIAN HABIS WAKTU · COBA LAGI ATAU ISI KOORDINAT');
    else notifyGpsToast(curEn ? 'GPS FAILED · TRY AGAIN OR ENTER COORDINATES MANUALLY' : 'GPS GAGAL · COBA LAGI ATAU ISI KOORDINAT MANUAL');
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
    const state = store.getState();
    if (silent && (!state || state.prayerSource !== 'gps' || !state.gpsLocation || state.gpsLocation.hasFix !== true)) return;
    applyGpsCoordinates(lat, lon, 'GPS Perangkat', true);
    if (!silent) {
      const curEn = normalizeLang(store.getState() && store.getState().language) === 'en';
      notifyGpsToast(curEn ? 'GPS COORDINATES LOCKED' : 'KOORDINAT GPS TERKUNCI');
    }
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

export function maybeRefreshGpsOnBoot() {
  if (startupGpsScheduled) return;
  const state = store.getState();
  const bridge = getAndroidBridge();
  if (state.prayerSource === 'gps'
      && state.gpsLocation
      && state.gpsLocation.hasFix === true
      && bridge
      && typeof bridge.hasLocationPermission === 'function'
      && bridge.hasLocationPermission()) {
    startupGpsScheduled = true;
    setTimeout(() => {
      const curState = store.getState();
      if (curState.prayerSource === 'gps'
          && curState.gpsLocation
          && curState.gpsLocation.hasFix === true) {
        requestGpsLocation({ silent: true });
      }
    }, 500);
  }
}
