import { toMinutes, minutesToHHMM, getLocalDateString } from '../lib/time.js';
import { DEFAULT_MANUAL_PRAYER_TIMES } from '../state/constants.js';
import { normalizeLang } from '../i18n/index.js';
import { getActivePrayerTimes } from './prayer-calc.js';

export const IBADAH_PRAYER_KEYS = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];

export const IBADAH_QUALITY_CODES = ['j', 'a', 'l'];

export const IBADAH_RAWATIB_MAX = 8;

export const IBADAH_BOOLEAN_SUNNAH_IDS = [
  'tahajjud',
  'dzikir_pagi',
  'dhuha',
  'dzikir_petang',
  'puasa_senin_kamis'
];

export const IBADAH_SUNNAH_IDS = [
  'tahajjud',
  'dzikir_pagi',
  'dhuha',
  'rawatib',
  'dzikir_petang',
  'puasa_senin_kamis'
];

export const IBADAH_PRESET_IDS = ['prayer_5', ...IBADAH_SUNNAH_IDS];

export const IBADAH_MAX_LOG_DAYS = 370;

export const IBADAH_PRESETS = [
  {
    id: 'prayer_5',
    kind: 'prayer',
    defaultEnabled: false,
    titleKey: 'ibadah.preset.prayer_5',
    subKey: 'ibadah.presetSub.prayer_5'
  },
  {
    id: 'tahajjud',
    kind: 'sunnah',
    defaultEnabled: false,
    durationMins: 30,
    titleKey: 'ibadah.preset.tahajjud',
    subKey: 'ibadah.presetSub.tahajjud'
  },
  {
    id: 'dzikir_pagi',
    kind: 'sunnah',
    defaultEnabled: false,
    durationMins: 15,
    titleKey: 'ibadah.preset.dzikir_pagi',
    subKey: 'ibadah.presetSub.dzikir_pagi'
  },
  {
    id: 'dhuha',
    kind: 'sunnah',
    defaultEnabled: false,
    fixedTime: '08:30',
    durationMins: 15,
    titleKey: 'ibadah.preset.dhuha',
    subKey: 'ibadah.presetSub.dhuha'
  },
  {
    id: 'rawatib',
    kind: 'sunnah',
    defaultEnabled: false,
    fixedTime: '12:15',
    durationMins: 10,
    maxCount: IBADAH_RAWATIB_MAX,
    isSubtleMarker: true,
    titleKey: 'ibadah.preset.rawatib',
    subKey: 'ibadah.presetSub.rawatib'
  },
  {
    id: 'dzikir_petang',
    kind: 'sunnah',
    defaultEnabled: false,
    durationMins: 15,
    titleKey: 'ibadah.preset.dzikir_petang',
    subKey: 'ibadah.presetSub.dzikir_petang'
  },
  {
    id: 'puasa_senin_kamis',
    kind: 'sunnah',
    defaultEnabled: false,
    daysOfWeek: [1, 4],
    isSpanning: true,
    titleKey: 'ibadah.preset.puasa_senin_kamis',
    subKey: 'ibadah.presetSub.puasa_senin_kamis'
  }
];

const DATE_STR_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateObj(d) {
  return Boolean(
    d && typeof d.getTime === 'function' && typeof d.getFullYear === 'function'
    && typeof d.getHours === 'function' && typeof d.getMinutes === 'function'
    && typeof d.getDay === 'function' && !Number.isNaN(d.getTime())
  );
}

const PRAYER_DISPLAY_NAMES = {
  id: { subuh: 'Subuh', dzuhur: 'Dzuhur', ashar: 'Ashar', maghrib: 'Maghrib', isya: 'Isya' },
  en: { subuh: 'Fajr', dzuhur: 'Dhuhr', ashar: 'Asr', maghrib: 'Maghrib', isya: 'Isha' }
};

export function parseDateStrToUtcMs(dateStr) {
  if (typeof dateStr !== 'string' || !DATE_STR_RE.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return ms;
}

export function isValidDateStr(dateStr) {
  return parseDateStrToUtcMs(dateStr) !== null;
}

export function utcMsToDateStr(utcMs) {
  const dt = new Date(utcMs);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateStr(dateStr, deltaDays) {
  const ms = parseDateStrToUtcMs(dateStr);
  if (ms === null) return null;
  return utcMsToDateStr(ms + (Math.round(Number(deltaDays) || 0) * 86400000));
}

export function getDowForDateStr(dateStr) {
  const ms = parseDateStrToUtcMs(dateStr);
  if (ms === null) return -1;
  return new Date(ms).getUTCDay();
}

export function createDefaultIbadahPresets() {
  const out = {};
  IBADAH_PRESET_IDS.forEach((id) => { out[id] = false; });
  return out;
}

export function normalizeIbadahPresets(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const out = {};
  IBADAH_PRESET_IDS.forEach((id) => {
    out[id] = typeof src[id] === 'boolean' ? src[id] : false;
  });
  return out;
}

export function normalizeIbadahLogEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const nextP = {};
  if (raw.p && typeof raw.p === 'object' && !Array.isArray(raw.p)) {
    IBADAH_PRAYER_KEYS.forEach((pk) => {
      const q = raw.p[pk];
      if (IBADAH_QUALITY_CODES.includes(q)) nextP[pk] = q;
    });
  }
  const seenN = new Set();
  const nextN = [];
  if (Array.isArray(raw.n)) {
    raw.n.forEach((sid) => {
      if (IBADAH_BOOLEAN_SUNNAH_IDS.includes(sid) && !seenN.has(sid)) {
        seenN.add(sid);
        nextN.push(sid);
      }
    });
  }
  let nextR = 0;
  if (typeof raw.r === 'number' && Number.isFinite(raw.r)) {
    nextR = Math.max(0, Math.min(IBADAH_RAWATIB_MAX, Math.round(raw.r)));
  }
  if (Object.keys(nextP).length === 0 && nextN.length === 0 && nextR === 0) return null;
  const out = {};
  if (Object.keys(nextP).length > 0) out.p = nextP;
  if (nextN.length > 0) out.n = nextN;
  if (nextR > 0) out.r = nextR;
  return out;
}

export function normalizeIbadahLogs(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const keys = Object.keys(raw).filter((k) => isValidDateStr(k)).sort();
  const out = {};
  keys.forEach((k) => {
    const norm = normalizeIbadahLogEntry(raw[k]);
    if (norm) out[k] = norm;
  });
  return out;
}

export function pruneIbadahLogs(logs, todayStr, maxDays = IBADAH_MAX_LOG_DAYS) {
  const normalized = normalizeIbadahLogs(logs);
  const safeMax = Number.isFinite(Number(maxDays)) && Number(maxDays) >= 1
    ? Math.round(Number(maxDays))
    : IBADAH_MAX_LOG_DAYS;
  const cutoffStr = shiftDateStr(todayStr, -(safeMax - 1));
  if (!cutoffStr) return normalized;
  const out = {};
  Object.keys(normalized).forEach((dStr) => {
    if (dStr >= cutoffStr) {
      out[dStr] = normalized[dStr];
    }
  });
  return out;
}

export function hasAnyIbadahPresetEnabled(state) {
  const presets = state && state.ibadahPresets;
  if (!presets || typeof presets !== 'object') return false;
  return IBADAH_PRESET_IDS.some((id) => Boolean(presets[id]));
}

export function getIbadahPresetsForDay(state, dateObj = new Date(), prayerTimesOverride = null) {
  const ref = state || {};
  const dt = isValidDateObj(dateObj) ? dateObj : new Date();
  const dow = dt.getDay();
  const lang = normalizeLang(ref.language);
  const isEn = lang === 'en';
  const presets = normalizeIbadahPresets(ref.ibadahPresets);
  const pt = prayerTimesOverride || getActivePrayerTimes(ref, dt);

  const subuhMins = toMinutes(pt.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh);
  const dzuhurMins = toMinutes(pt.dzuhur || DEFAULT_MANUAL_PRAYER_TIMES.dzuhur);
  const asharMins = toMinutes(pt.ashar || DEFAULT_MANUAL_PRAYER_TIMES.ashar);
  const maghribMins = toMinutes(pt.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib);
  const isyaMins = toMinutes(pt.isya || DEFAULT_MANUAL_PRAYER_TIMES.isya);

  const items = [];

  if (presets.tahajjud) {
    const startMins = Math.max(0, subuhMins - 45);
    const endMins = Math.min(1440, startMins + 30);
    items.push({
      id: 'tahajjud',
      presetId: 'tahajjud',
      kind: 'sunnah',
      title: isEn ? 'Tahajjud & Witr' : 'Tahajjud & Witir',
      startMins,
      endMins,
      start: minutesToHHMM(startMins),
      end: minutesToHHMM(endMins),
      durationMins: endMins - startMins,
      isSpanning: false,
      isSubtleMarker: false
    });
  }

  if (presets.puasa_senin_kamis && (dow === 1 || dow === 4)) {
    const startMins = subuhMins;
    const endMins = Math.max(subuhMins + 15, maghribMins);
    items.push({
      id: 'puasa_senin_kamis',
      presetId: 'puasa_senin_kamis',
      kind: 'sunnah',
      title: isEn ? 'Mon & Thu Fasting' : 'Puasa Senin-Kamis',
      startMins,
      endMins,
      start: minutesToHHMM(startMins),
      end: minutesToHHMM(endMins),
      durationMins: endMins - startMins,
      isSpanning: true,
      isSubtleMarker: false
    });
  }

  if (presets.prayer_5) {
    const pTimes = {
      subuh: subuhMins,
      dzuhur: dzuhurMins,
      ashar: asharMins,
      maghrib: maghribMins,
      isya: isyaMins
    };
    const names = PRAYER_DISPLAY_NAMES[lang] || PRAYER_DISPLAY_NAMES.id;
    IBADAH_PRAYER_KEYS.forEach((pk) => {
      const startMins = pTimes[pk];
      const endMins = Math.min(1440, startMins + 20);
      items.push({
        id: `prayer_${pk}`,
        presetId: 'prayer_5',
        kind: 'prayer',
        prayerKey: pk,
        title: names[pk],
        startMins,
        endMins,
        start: minutesToHHMM(startMins),
        end: minutesToHHMM(endMins),
        durationMins: endMins - startMins,
        isSpanning: false,
        isSubtleMarker: false
      });
    });
  }

  if (presets.dzikir_pagi) {
    const startMins = Math.min(1425, subuhMins + 25);
    const endMins = Math.min(1440, startMins + 15);
    items.push({
      id: 'dzikir_pagi',
      presetId: 'dzikir_pagi',
      kind: 'sunnah',
      title: isEn ? 'Morning Adhkar' : 'Dzikir Pagi',
      startMins,
      endMins,
      start: minutesToHHMM(startMins),
      end: minutesToHHMM(endMins),
      durationMins: endMins - startMins,
      isSpanning: false,
      isSubtleMarker: false
    });
  }

  if (presets.dhuha) {
    const startMins = toMinutes('08:30');
    const endMins = startMins + 15;
    items.push({
      id: 'dhuha',
      presetId: 'dhuha',
      kind: 'sunnah',
      title: isEn ? 'Dhuha Prayer' : 'Shalat Dhuha',
      startMins,
      endMins,
      start: '08:30',
      end: '08:45',
      durationMins: 15,
      isSpanning: false,
      isSubtleMarker: false
    });
  }

  if (presets.rawatib) {
    const startMins = toMinutes('12:15');
    const endMins = startMins + 10;
    items.push({
      id: 'rawatib',
      presetId: 'rawatib',
      kind: 'sunnah',
      title: isEn ? 'Rawatib Sunnah' : 'Shalat Rawatib',
      startMins,
      endMins,
      start: '12:15',
      end: '12:25',
      durationMins: 10,
      isSpanning: false,
      isSubtleMarker: true
    });
  }

  if (presets.dzikir_petang) {
    const startMins = Math.min(1425, asharMins + 15);
    const endMins = Math.min(1440, startMins + 15);
    items.push({
      id: 'dzikir_petang',
      presetId: 'dzikir_petang',
      kind: 'sunnah',
      title: isEn ? 'Evening Adhkar' : 'Dzikir Petang',
      startMins,
      endMins,
      start: minutesToHHMM(startMins),
      end: minutesToHHMM(endMins),
      durationMins: endMins - startMins,
      isSpanning: false,
      isSubtleMarker: false
    });
  }

  items.sort((a, b) => {
    if (a.startMins !== b.startMins) return a.startMins - b.startMins;
    if (a.isSpanning !== b.isSpanning) return a.isSpanning ? -1 : 1;
    if ((a.kind === 'prayer') !== (b.kind === 'prayer')) return a.kind === 'prayer' ? -1 : 1;
    return 0;
  });

  return items;
}

export function getActivePrayerWindowKey(prayerTimes, now = new Date()) {
  const dt = isValidDateObj(now) ? now : new Date();
  const pt = prayerTimes || DEFAULT_MANUAL_PRAYER_TIMES;
  const nowMins = dt.getHours() * 60 + dt.getMinutes();
  for (let i = IBADAH_PRAYER_KEYS.length - 1; i >= 0; i -= 1) {
    const pk = IBADAH_PRAYER_KEYS[i];
    const startMins = toMinutes(pt[pk] || DEFAULT_MANUAL_PRAYER_TIMES[pk]);
    if (nowMins >= startMins) return pk;
  }
  return null;
}

export function getElapsedPrayerKeysForDate(dateStr, todayStr, prayerTimes, now = new Date()) {
  if (!isValidDateStr(dateStr) || !isValidDateStr(todayStr)) return [];
  if (dateStr > todayStr) return [];
  if (dateStr < todayStr) return [...IBADAH_PRAYER_KEYS];
  const dt = isValidDateObj(now) ? now : new Date();
  const pt = prayerTimes || DEFAULT_MANUAL_PRAYER_TIMES;
  const nowMins = dt.getHours() * 60 + dt.getMinutes();
  return IBADAH_PRAYER_KEYS.filter((pk) => {
    const startMins = toMinutes(pt[pk] || DEFAULT_MANUAL_PRAYER_TIMES[pk]);
    return startMins <= nowMins;
  });
}

function listCalendarMonthsEndingAt(todayStr, count = 12) {
  const todayY = Number(todayStr.slice(0, 4));
  const todayM = Number(todayStr.slice(5, 7)) - 1;
  const months = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const rawM = todayM - offset;
    const year = todayY + Math.floor(rawM / 12);
    const monthIdx = ((rawM % 12) + 12) % 12;
    const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    const lastDayNum = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const startStr = `${monthKey}-01`;
    const endFullStr = `${monthKey}-${String(lastDayNum).padStart(2, '0')}`;
    const endStr = endFullStr > todayStr ? todayStr : endFullStr;
    months.push({ monthKey, year, monthIdx, startStr, endStr, daysCount: lastDayNum });
  }
  return months;
}

export function computeIbadahStats(state, now = new Date(), rangeMode = '30d') {
  const ref = state || {};
  const dt = isValidDateObj(now) ? now : new Date();
  const todayStr = getLocalDateString(dt);
  const mode = rangeMode === '12m' ? '12m' : '30d';
  const presets = normalizeIbadahPresets(ref.ibadahPresets);
  const logs = normalizeIbadahLogs(ref.ibadahLogs);
  const prayerTimes = getActivePrayerTimes(ref, dt);

  const allLogDates = Object.keys(logs).filter((d) => d <= todayStr).sort();
  const earliestAnyLogDate = allLogDates.length > 0 ? allLogDates[0] : null;

  const prayerLogDates = allLogDates.filter((d) => Boolean(logs[d] && logs[d].p && Object.keys(logs[d].p).length > 0));
  const earliestPrayerLogDate = prayerLogDates.length > 0 ? prayerLogDates[0] : null;
  const latestPrayerLogDate = prayerLogDates.length > 0 ? prayerLogDates[prayerLogDates.length - 1] : null;

  let prayerStart = null;
  let prayerEnd = null;
  if (presets.prayer_5) {
    prayerStart = earliestPrayerLogDate || todayStr;
    prayerEnd = todayStr;
  } else if (earliestPrayerLogDate) {
    prayerStart = earliestPrayerLogDate;
    prayerEnd = latestPrayerLogDate;
  }

  const days30 = [];
  for (let i = 29; i >= 0; i -= 1) {
    const dStr = shiftDateStr(todayStr, -i);
    const dow = getDowForDateStr(dStr);
    const isToday = dStr === todayStr;
    const entry = logs[dStr] || null;
    const pMap = (entry && entry.p) ? entry.p : {};
    const prayers = {
      subuh: pMap.subuh || null,
      dzuhur: pMap.dzuhur || null,
      ashar: pMap.ashar || null,
      maghrib: pMap.maghrib || null,
      isya: pMap.isya || null
    };
    const sunnahRaw = (entry && Array.isArray(entry.n)) ? entry.n : [];
    const sunnahChecked = sunnahRaw.filter((sid) => sid !== 'puasa_senin_kamis' || dow === 1 || dow === 4);
    const rawatibCount = (entry && Number.isInteger(entry.r)) ? entry.r : 0;

    const counts = { j: 0, a: 0, l: 0, unrecorded: 0 };
    let elapsedCount = 0;
    let loggedCount = 0;
    if (prayerStart && dStr >= prayerStart && dStr <= prayerEnd) {
      const elapsedKeys = getElapsedPrayerKeysForDate(dStr, todayStr, prayerTimes, dt);
      elapsedCount = elapsedKeys.length;
      elapsedKeys.forEach((pk) => {
        const q = prayers[pk];
        if (q === 'j' || q === 'a' || q === 'l') {
          counts[q] += 1;
          loggedCount += 1;
        } else {
          counts.unrecorded += 1;
        }
      });
    }

    days30.push({
      dateStr: dStr,
      dow,
      isToday,
      elapsedCount,
      loggedCount,
      counts,
      prayers,
      sunnahChecked,
      rawatibCount
    });
  }

  const monthSpecs = listCalendarMonthsEndingAt(todayStr, 12);
  const months12 = monthSpecs.map((spec) => {
    const counts = { j: 0, a: 0, l: 0, unrecorded: 0 };
    let elapsedTotal = 0;
    if (prayerStart && spec.endStr >= prayerStart && spec.startStr <= prayerEnd) {
      const startWalk = spec.startStr > prayerStart ? spec.startStr : prayerStart;
      const endWalk = spec.endStr < prayerEnd ? spec.endStr : prayerEnd;
      for (let dStr = startWalk; dStr && dStr <= endWalk; dStr = shiftDateStr(dStr, 1)) {
        const elapsedKeys = getElapsedPrayerKeysForDate(dStr, todayStr, prayerTimes, dt);
        const pMap = (logs[dStr] && logs[dStr].p) ? logs[dStr].p : {};
        elapsedTotal += elapsedKeys.length;
        elapsedKeys.forEach((pk) => {
          const q = pMap[pk] || null;
          if (q === 'j' || q === 'a' || q === 'l') counts[q] += 1;
          else counts.unrecorded += 1;
        });
      }
    }
    return {
      monthKey: spec.monthKey,
      year: spec.year,
      monthIdx: spec.monthIdx,
      counts,
      elapsedTotal
    };
  });

  const rangeStart = mode === '12m' ? monthSpecs[0].startStr : days30[0].dateStr;
  const rangeEnd = todayStr;

  const summary = {
    congregation: 0,
    onTime: 0,
    endTime: 0,
    unrecorded: 0,
    loggedTotal: 0,
    elapsedTotal: 0
  };
  const byPrayer = {};
  IBADAH_PRAYER_KEYS.forEach((pk) => {
    byPrayer[pk] = { j: 0, a: 0, l: 0, unrecorded: 0, elapsedTotal: 0 };
  });

  if (prayerStart && rangeEnd >= prayerStart && rangeStart <= prayerEnd) {
    const startWalk = rangeStart > prayerStart ? rangeStart : prayerStart;
    const endWalk = rangeEnd < prayerEnd ? rangeEnd : prayerEnd;
    for (let dStr = startWalk; dStr && dStr <= endWalk; dStr = shiftDateStr(dStr, 1)) {
      const elapsedKeys = getElapsedPrayerKeysForDate(dStr, todayStr, prayerTimes, dt);
      const pMap = (logs[dStr] && logs[dStr].p) ? logs[dStr].p : {};
      elapsedKeys.forEach((pk) => {
        const q = pMap[pk] || null;
        byPrayer[pk].elapsedTotal += 1;
        summary.elapsedTotal += 1;
        if (q === 'j') {
          byPrayer[pk].j += 1;
          summary.congregation += 1;
          summary.loggedTotal += 1;
        } else if (q === 'a') {
          byPrayer[pk].a += 1;
          summary.onTime += 1;
          summary.loggedTotal += 1;
        } else if (q === 'l') {
          byPrayer[pk].l += 1;
          summary.endTime += 1;
          summary.loggedTotal += 1;
        } else {
          byPrayer[pk].unrecorded += 1;
          summary.unrecorded += 1;
        }
      });
    }
  }

  const sunnahStats = [];
  IBADAH_SUNNAH_IDS.forEach((sid) => {
    const isRawatib = sid === 'rawatib';
    const unitPerDay = isRawatib ? IBADAH_RAWATIB_MAX : 1;
    const loggedDatesForSid = allLogDates.filter((dStr) => {
      const entry = logs[dStr];
      if (!entry) return false;
      if (isRawatib) return Number.isInteger(entry.r) && entry.r > 0;
      if (!Array.isArray(entry.n) || !entry.n.includes(sid)) return false;
      if (sid === 'puasa_senin_kamis') {
        const dow = getDowForDateStr(dStr);
        return dow === 1 || dow === 4;
      }
      return true;
    });
    const isEnabled = Boolean(presets[sid]);
    if (!isEnabled && loggedDatesForSid.length === 0) return;

    const sStart = isEnabled ? (earliestAnyLogDate || todayStr) : loggedDatesForSid[0];
    const sEnd = isEnabled ? todayStr : loggedDatesForSid[loggedDatesForSid.length - 1];
    const isApplicableDate = (dStr) => {
      if (sid !== 'puasa_senin_kamis') return true;
      const dow = getDowForDateStr(dStr);
      return dow === 1 || dow === 4;
    };
    const getDayContribution = (entry) => {
      if (!entry) return 0;
      if (isRawatib) return Number.isInteger(entry.r) && entry.r > 0 ? entry.r : 0;
      return (Array.isArray(entry.n) && entry.n.includes(sid)) ? 1 : 0;
    };

    const monthlySeries = monthSpecs.map((spec) => {
      let doneCount = 0;
      let applicableDays = 0;
      let recordedDays = 0;
      if (sStart && spec.endStr >= sStart && spec.startStr <= sEnd) {
        const startWalk = spec.startStr > sStart ? spec.startStr : sStart;
        const endWalk = spec.endStr < sEnd ? spec.endStr : sEnd;
        for (let dStr = startWalk; dStr && dStr <= endWalk; dStr = shiftDateStr(dStr, 1)) {
          if (!isApplicableDate(dStr)) continue;
          applicableDays += 1;
          const entry = logs[dStr];
          if (entry) {
            recordedDays += 1;
            doneCount += getDayContribution(entry);
          }
        }
      }
      return {
        monthKey: spec.monthKey,
        year: spec.year,
        monthIdx: spec.monthIdx,
        doneCount,
        applicableDays,
        targetTotal: applicableDays * unitPerDay,
        recordedDays
      };
    });

    let doneCount = 0;
    let applicableDays = 0;
    let recordedDays = 0;
    if (mode === '12m') {
      monthlySeries.forEach((mItem) => {
        doneCount += mItem.doneCount;
        applicableDays += mItem.applicableDays;
        recordedDays += mItem.recordedDays;
      });
    } else if (sStart && rangeEnd >= sStart && rangeStart <= sEnd) {
      const startWalk = rangeStart > sStart ? rangeStart : sStart;
      const endWalk = rangeEnd < sEnd ? rangeEnd : sEnd;
      for (let dStr = startWalk; dStr && dStr <= endWalk; dStr = shiftDateStr(dStr, 1)) {
        if (!isApplicableDate(dStr)) continue;
        applicableDays += 1;
        const entry = logs[dStr];
        if (entry) {
          recordedDays += 1;
          doneCount += getDayContribution(entry);
        }
      }
    }

    sunnahStats.push({
      id: sid,
      doneCount,
      applicableDays,
      unitPerDay,
      targetTotal: applicableDays * unitPerDay,
      recordedDays,
      monthlySeries
    });
  });

  return {
    summary,
    days30,
    months12,
    byPrayer,
    sunnahStats
  };
}