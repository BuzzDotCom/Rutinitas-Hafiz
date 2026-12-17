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

export function formatDisplayTime(hhmmOrDate, timeFormat = '24h') {
  let h = null;
  let m = null;
  if (hhmmOrDate && typeof hhmmOrDate === 'object' && typeof hhmmOrDate.getHours === 'function' && typeof hhmmOrDate.getMinutes === 'function') {
    if (typeof hhmmOrDate.getTime === 'function' && Number.isNaN(hhmmOrDate.getTime())) return '';
    h = hhmmOrDate.getHours();
    m = hhmmOrDate.getMinutes();
  } else if (typeof hhmmOrDate === 'string') {
    const match = hhmmOrDate.trim().match(/^(\d{1,2})[:.](\d{2})$/);
    if (!match) return hhmmOrDate;
    h = Number(match[1]);
    m = Number(match[2]);
    if (h === 24 && m === 0) h = 0;
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return hhmmOrDate;
    }
  } else {
    return hhmmOrDate == null ? '' : String(hhmmOrDate);
  }

  if (timeFormat !== '12h') {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = (h % 12) || 12;
  if (m === 0) return `${h12} ${ampm}`;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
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
