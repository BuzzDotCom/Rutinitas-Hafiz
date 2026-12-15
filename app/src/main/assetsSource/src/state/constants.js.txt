/**
 * ============================================================================
 * RUTIN TERPADU: HIFZ UMUM (<7 JUZ / >7 JUZ) + PROFIL 1-3 + UI TERPADU (v6.0.0)
 * Skema Kanonik v10 Murni (Nol Migrasi Lintas-Versi, Nol Fallback Kunci Lama)
 * ============================================================================
 */

export const STORAGE_KEY = 'rutin_hifz_state_v10';

export const WINDOW_NAME_PREFIX = 'RUTIN_V10:';

export const SCHEMA_VERSION = 10;

export const MAX_UNDO_STACK = 30;

export const PRIMARY_HIFZ_WINDOW_KEY = 'primary_hifz_window';

export const PRIMARY_HIFZ_WINDOW_SECS = 90 * 60;

export const ROUTINE_PROFILE_IDS = ['profile_1', 'profile_2', 'profile_3'];

export const DEFAULT_CUSTOM_ROUTINES = [
  {
    id: 'daily_dzuhur_hifz',
    title: 'Dzuhur + Penguatan Hafalan Siang',
    protocol: 'Shalat Dzuhur, 15 menit cek hafalan.',
    anchor: { type: 'prayer', prayer: 'dzuhur', offsetMins: 15 },
    windowMins: 30,
    durationMins: 15,
    isFlexible: true,
    includeHifzTarget: true,
    isCommute: false,
    conflictPolicy: 'shift',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    enabled: true
  }
];

/**
 * ============================================================================
 * 1. WAKTU, NORMALISASI KANONIK, VALIDASI & PROFIL 1-3
 * ============================================================================
 */

export const DEFAULT_MANUAL_PRAYER_TIMES = {
  subuh: '04:30',
  dzuhur: '11:50',
  ashar: '15:10',
  maghrib: '17:55',
  isya: '19:08'
};

// [ADVANCED-SETTINGS] Konfigurasi bawaan dan rentang aman Pengaturan Lanjutan.
export const DEFAULT_EVAL_START_TIME = '21:15';
export const DEFAULT_SLEEP_START_TIME = '22:00';
export const MIN_EVAL_START_MINS = 18 * 60;       // 18:00 (1080)
export const MAX_EVAL_START_MINS = 23 * 60 + 40;  // 23:40 (1420)
export const MIN_SLEEP_START_MINS = 19 * 60;      // 19:00 (1140)
export const MAX_SLEEP_START_MINS = 23 * 60 + 59; // 23:59 (1439)
export const MIN_EVAL_SLEEP_GAP_MINS = 15;
export const DEFAULT_MANZIL_MINS = 30;
export const DEFAULT_SABQI_MINS = 30;
export const DEFAULT_SABAQ_MINS = 30;
export const DEFAULT_HIFZ_WINDOW_MINS = 90;
export const DEFAULT_READING_DURATION_MINS = 30;

export const PRAYER_METHODS = {
  kemenag: { label: 'Kemenag RI', fajr: 20, isha: 18, ishaMin: 0, ihtiyat: 2 },
  mwl:     { label: 'MWL',        fajr: 18, isha: 17, ishaMin: 0, ihtiyat: 0 },
  isna:    { label: 'ISNA',       fajr: 15, isha: 15, ishaMin: 0, ihtiyat: 0 },
  makkah:  { label: 'Makkah',     fajr: 18.5, isha: 0, ishaMin: 90, ihtiyat: 0 },
  egypt:   { label: 'Mesir',      fajr: 19.5, isha: 17.5, ishaMin: 0, ihtiyat: 0 }
};

export const IDB_DB_NAME = 'RutinHifzID_BackupDB';

export const IDB_STORE_NAME = 'state_kv';

// [MULTI-SPAN-STATE] Menyimpan indeks rentang yang sedang dilihat pada langkah/blok saat ini (direset ke 0 tiap ganti konteks).
// Ubah SHOW_SPAN_NAV_BEFORE_START ke true jika ingin menampilkan < / > juga saat menunggu ketuk MULAI LANGKAH.
export const SHOW_SPAN_NAV_BEFORE_START = false;

export const QURAN_PREFS_KEY = 'rutinitas_quran_reader_v1';

export const QURAN_DEFAULT_BASMALA = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';
