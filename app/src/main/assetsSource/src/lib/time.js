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
