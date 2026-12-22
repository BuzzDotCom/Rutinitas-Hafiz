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

export {
  PRIMARY_HIFZ_WINDOW_KEY,
  PRIMARY_HIFZ_WINDOW_SECS,
  ROUTINE_PROFILE_IDS,
  DEFAULT_CUSTOM_ROUTINES,
  DEFAULT_MANUAL_PRAYER_TIMES,
  DEFAULT_EVAL_START_TIME,
  DEFAULT_SLEEP_START_TIME,
  MIN_EVAL_START_MINS,
  MAX_EVAL_START_MINS,
  MIN_SLEEP_START_MINS,
  MAX_SLEEP_START_MINS,
  MIN_EVAL_SLEEP_GAP_MINS,
  DEFAULT_MANZIL_MINS,
  DEFAULT_SABQI_MINS,
  DEFAULT_SABAQ_MINS,
  DEFAULT_HIFZ_WINDOW_MINS,
  DEFAULT_READING_DURATION_MINS,
  PRAYER_METHODS
} from '../lib/constants.js';

export const IDB_DB_NAME = 'RutinHifzID_BackupDB';

export const IDB_STORE_NAME = 'state_kv';

// [MULTI-SPAN-STATE] Menyimpan indeks rentang yang sedang dilihat pada langkah/blok saat ini (direset ke 0 tiap ganti konteks).
// Ubah SHOW_SPAN_NAV_BEFORE_START ke true jika ingin menampilkan < / > juga saat menunggu ketuk MULAI LANGKAH.
export const SHOW_SPAN_NAV_BEFORE_START = false;

export const QURAN_PREFS_KEY = 'rutinitas_quran_reader_v1';

export const QURAN_DEFAULT_BASMALA = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';
