export function toMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return 0;
  const cleaned = hhmm.trim().replace('.', ':');
  if (!cleaned.includes(':')) return 0;
  const [h, m] = cleaned.split(':').map(Number);
  return ((h || 0) * 60) + (m || 0);
}

export function minutesToHHMM(totalMins) {
  const wrapped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const h = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const m = String(wrapped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatDisplayTime(hhmmOrDate, timeFormat = '24h', includeSeconds = false) {
  let h = null;
  let m = null;
  let s = 0;
  if (hhmmOrDate && typeof hhmmOrDate === 'object' && typeof hhmmOrDate.getHours === 'function' && typeof hhmmOrDate.getMinutes === 'function') {
    if (typeof hhmmOrDate.getTime === 'function' && Number.isNaN(hhmmOrDate.getTime())) return '';
    h = hhmmOrDate.getHours();
    m = hhmmOrDate.getMinutes();
    s = typeof hhmmOrDate.getSeconds === 'function' ? hhmmOrDate.getSeconds() : 0;
  } else if (typeof hhmmOrDate === 'string') {
    const match = hhmmOrDate.trim().match(/^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/);
    if (!match) return hhmmOrDate;
    h = Number(match[1]);
    m = Number(match[2]);
    s = match[3] !== undefined ? Number(match[3]) : 0;
    if (h === 24 && m === 0 && s === 0) h = 0;
    if (!Number.isInteger(h) || !Number.isInteger(m) || !Number.isInteger(s)
        || h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) {
      return hhmmOrDate;
    }
  } else {
    return hhmmOrDate == null ? '' : String(hhmmOrDate);
  }

  const pad = (n) => String(n).padStart(2, '0');
  if (timeFormat !== '12h') {
    return includeSeconds ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}`;
  }
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = (h % 12) || 12;
  if (includeSeconds) {
    return `${h12}:${pad(m)}:${pad(s)} ${ampm}`;
  }
  if (m === 0) return `${h12} ${ampm}`;
  return `${h12}:${pad(m)} ${ampm}`;
}

export function formatStepDur(mins, lang = 'id') {
  const n = Math.round(mins);
  if (lang === 'en') return n === 1 ? '1 MIN' : `${n} MINS`;
  return `${n} MENIT`;
}

/**
 * ============================================================================
 * 5. PENYIMPANAN 3-LAPIS KANONIK v10 (TANPA MIGRASI VERSI LAMA) & ROLLOVER
 * ============================================================================
 */
export function getLocalDateString(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatHMS(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function makeZonedDate(nowMs, tzOffsetMins = null) {
  const ms = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const baseUtc = new Date(ms);
  if (typeof tzOffsetMins !== 'number' || !Number.isFinite(tzOffsetMins)) {
    return baseUtc;
  }
  const offMins = Math.round(tzOffsetMins);
  const shifted = new Date(ms + offMins * 60000);
  return {
    __tzOffsetMins: offMins,
    getTime: () => ms,
    valueOf: () => ms,
    getFullYear: () => shifted.getUTCFullYear(),
    getMonth: () => shifted.getUTCMonth(),
    getDate: () => shifted.getUTCDate(),
    getDay: () => shifted.getUTCDay(),
    getHours: () => shifted.getUTCHours(),
    getMinutes: () => shifted.getUTCMinutes(),
    getSeconds: () => shifted.getUTCSeconds(),
    getMilliseconds: () => shifted.getUTCMilliseconds(),
    getTimezoneOffset: () => -offMins,
    getUTCFullYear: () => baseUtc.getUTCFullYear(),
    getUTCMonth: () => baseUtc.getUTCMonth(),
    getUTCDate: () => baseUtc.getUTCDate(),
    getUTCDay: () => baseUtc.getUTCDay(),
    getUTCHours: () => baseUtc.getUTCHours(),
    getUTCMinutes: () => baseUtc.getUTCMinutes(),
    getUTCSeconds: () => baseUtc.getUTCSeconds(),
    getUTCMilliseconds: () => baseUtc.getUTCMilliseconds(),
    toISOString: () => baseUtc.toISOString()
  };
}

export function makeDateLike(ms, refDate = null) {
  if (refDate && typeof refDate.__tzOffsetMins === 'number' && Number.isFinite(refDate.__tzOffsetMins)) {
    return makeZonedDate(ms, refDate.__tzOffsetMins);
  }
  return new Date(ms);
}

export function shiftDateByDays(refDate, deltaDays) {
  const days = Math.round(Number(deltaDays) || 0);
  if (refDate && typeof refDate.__tzOffsetMins === 'number' && Number.isFinite(refDate.__tzOffsetMins)) {
    return makeZonedDate(refDate.getTime() + days * 86400000, refDate.__tzOffsetMins);
  }
  const next = new Date(refDate.getTime());
  next.setDate(next.getDate() + days);
  return next;
}
