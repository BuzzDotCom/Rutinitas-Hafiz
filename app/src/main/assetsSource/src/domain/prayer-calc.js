import { minutesToHHMM } from '../lib/time.js';
import { DEFAULT_MANUAL_PRAYER_TIMES, PRAYER_METHODS } from '../state/constants.js';

// [PERF-ASTRO-CACHE] 16-entry cache for astronomical prayer times keyed strictly by (date, tz, lat, lon, method).
const ASTRO_CACHE_LIMIT = 16;
const astroPrayerCache = new Map();

export function computeAstronomicalPrayerTimes(dateObj, lat, lon, methodKey = 'kemenag', tzOverride = null) {
  const origYear = dateObj.getFullYear();
  const origMonth = dateObj.getMonth() + 1;
  const day = dateObj.getDate();
  const tzHours = typeof tzOverride === 'number' && Number.isFinite(tzOverride)
    ? tzOverride
    : (-dateObj.getTimezoneOffset() / 60);
  const resolvedMethod = PRAYER_METHODS[methodKey] ? methodKey : 'kemenag';
  const cacheKey = `${origYear}-${origMonth}-${day}|${tzHours}|${lat}|${lon}|${resolvedMethod}`;
  const cached = astroPrayerCache.get(cacheKey);
  if (cached) return { ...cached };

  const d2r = (d) => (d * Math.PI) / 180;
  const r2d = (r) => (r * 180) / Math.PI;
  const fixAngle = (a) => a - 360 * Math.floor(a / 360);
  const fixHour = (a) => a - 24 * Math.floor(a / 24);
  const clamp = (v) => Math.max(-1, Math.min(1, v));

  let year = origYear;
  let month = origMonth;

  if (month <= 2) { year -= 1; month += 12; }
  const A = Math.floor(year / 100);
  const B = 2 - A + Math.floor(A / 4);
  const jd = Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + B - 1524.5;

  const d = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * d);
  const q = fixAngle(280.459 + 0.98564736 * d);
  const L = fixAngle(q + 1.915 * Math.sin(d2r(g)) + 0.020 * Math.sin(d2r(2 * g)));
  const e = 23.439 - 0.00000036 * d;

  const ra = r2d(Math.atan2(Math.cos(d2r(e)) * Math.sin(d2r(L)), Math.cos(d2r(L)))) / 15;
  const decl = r2d(Math.asin(Math.sin(d2r(e)) * Math.sin(d2r(L))));
  const eqt = fixHour((q / 15) - fixHour(ra) + 12) - 12;
  const solarNoon = 12 + tzHours - (lon / 15) - eqt;
  const method = PRAYER_METHODS[methodKey] || PRAYER_METHODS.kemenag;
  const ihtiyatHrs = (method.ihtiyat || 0) / 60;

  function sunAngleHour(angleDeg, isMorning) {
    const cosH = clamp(
      (-Math.sin(d2r(angleDeg)) - Math.sin(d2r(lat)) * Math.sin(d2r(decl))) /
      (Math.cos(d2r(lat)) * Math.cos(d2r(decl)))
    );
    const h = r2d(Math.acos(cosH)) / 15;
    return isMorning ? (solarNoon - h) : (solarNoon + h);
  }

  const asrAlt = r2d(Math.atan(1 / (1 + Math.tan(d2r(Math.abs(lat - decl))))));
  const cosHAsr = clamp(
    (Math.sin(d2r(asrAlt)) - Math.sin(d2r(lat)) * Math.sin(d2r(decl))) /
    (Math.cos(d2r(lat)) * Math.cos(d2r(decl)))
  );
  const asrHrs = solarNoon + r2d(Math.acos(cosHAsr)) / 15 + ihtiyatHrs;

  const rawSubuh = sunAngleHour(method.fajr, true) + ihtiyatHrs;
  const dzuhurHrs = Math.max(0.85, Math.min(22.6, solarNoon + ihtiyatHrs));
  const rawMaghrib = sunAngleHour(0.833, false) + ihtiyatHrs;
  const maghribHrs = Math.min(23.25, Math.max(dzuhurHrs + 0.25, rawMaghrib));
  const clampedAsrHrs = Math.max(dzuhurHrs + 0.1, Math.min(maghribHrs - 0.1, asrHrs));
  const rawIsya = method.ishaMin > 0
    ? (maghribHrs + method.ishaMin / 60)
    : (sunAngleHour(method.isha, false) + ihtiyatHrs);

  const subuhHrs = Math.max(0.25, Math.min(dzuhurHrs - 0.5, rawSubuh));
  const isyaHrs = Math.min(23.75, Math.max(maghribHrs + 0.5, rawIsya));

  const result = {
    subuh: minutesToHHMM(Math.round(subuhHrs * 60)),
    dzuhur: minutesToHHMM(Math.round(dzuhurHrs * 60)),
    ashar: minutesToHHMM(Math.round(clampedAsrHrs * 60)),
    maghrib: minutesToHHMM(Math.round(maghribHrs * 60)),
    isya: minutesToHHMM(Math.round(isyaHrs * 60))
  };
  if (astroPrayerCache.size >= ASTRO_CACHE_LIMIT) {
    astroPrayerCache.delete(astroPrayerCache.keys().next().value);
  }
  astroPrayerCache.set(cacheKey, result);
  return { ...result };
}

export function getActivePrayerTimes(state, dateObj = new Date()) {
  const src = (state && state.prayerSource) || 'manual';
  if (src === 'gps') {
    const loc = (state && state.gpsLocation) || { lat: -6.9175, lon: 107.6191, tzOffsetHours: 7, hasFix: false };
    const tz = loc.hasFix ? null : (typeof loc.tzOffsetHours === 'number' ? loc.tzOffsetHours : 7);
    return computeAstronomicalPrayerTimes(dateObj, loc.lat, loc.lon, (state && state.gpsMethod) || 'kemenag', tz);
  }
  const m = (state && state.manualPrayerTimes) || {};
  return {
    subuh: m.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh,
    dzuhur: m.dzuhur || DEFAULT_MANUAL_PRAYER_TIMES.dzuhur,
    ashar: m.ashar || DEFAULT_MANUAL_PRAYER_TIMES.ashar,
    maghrib: m.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib,
    isya: m.isya || DEFAULT_MANUAL_PRAYER_TIMES.isya
  };
}
