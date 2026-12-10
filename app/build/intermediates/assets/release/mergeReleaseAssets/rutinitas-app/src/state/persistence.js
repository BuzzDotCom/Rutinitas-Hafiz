import { _alignProtos } from '../lib/vm-compat.js';
import { STORAGE_KEY, WINDOW_NAME_PREFIX, SCHEMA_VERSION, IDB_DB_NAME, IDB_STORE_NAME } from './constants.js';
import { uiHooks } from './ui-hooks.js';
import { appState, markSettingsPanelsDirty, setAppState, setStorageWarning, setIdbAvailable } from './store.js';
import { syncActiveRoutineProfileStore } from '../domain/routine-model.js';
import { rolloverIfNewDay, getDefaultState, hydrateCanonicalState } from '../domain/rollover.js';

export let idbHydrationComplete = false;

export function openBackupIDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(IDB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) db.createObjectStore(IDB_STORE_NAME);
    };
    req.onsuccess = () => { setIdbAvailable(true); resolve(req.result); };
    req.onerror = () => reject(req.error || new Error('IDB open error'));
  });
}

export function writeBackupIDB(serialized) {
  openBackupIDB()
    .then((db) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).put(serialized, STORAGE_KEY);
      tx.oncomplete = () => { setIdbAvailable(true); db.close(); };
      tx.onerror = () => db.close();
    })
    .catch(() => {});
}

export function isCanonicalObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  if (obj.schemaVersion !== undefined && obj.schemaVersion !== null && Number(obj.schemaVersion) !== SCHEMA_VERSION) return false;
  return true;
}

export function readCanonicalPersistedObject() {
  const candidates = [];
  try {
    const rawLocal = localStorage.getItem(STORAGE_KEY);
    if (rawLocal) {
      const obj = JSON.parse(rawLocal);
      if (isCanonicalObject(obj)) candidates.push(obj);
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_PREFIX)) {
      const obj = JSON.parse(window.name.slice(WINDOW_NAME_PREFIX.length));
      if (isCanonicalObject(obj)) candidates.push(obj);
    }
  } catch (_) {}

  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestTs = Number(best.updatedAt) || 0;
  for (let i = 1; i < candidates.length; i += 1) {
    const ts = Number(candidates[i].updatedAt) || 0;
    if (ts > bestTs) { bestTs = ts; best = candidates[i]; }
  }
  return best;
}

export function saveState(state = appState) {
  markSettingsPanelsDirty();
  syncActiveRoutineProfileStore(state);
  state.updatedAt = Date.now();
  _alignProtos(state);
  const serialized = JSON.stringify(state);
  try { if (typeof window !== 'undefined') window.name = WINDOW_NAME_PREFIX + serialized; } catch (e) {}
  if (idbHydrationComplete || state.updatedAt > 0) writeBackupIDB(serialized);
  try {
    localStorage.setItem(STORAGE_KEY, serialized);
    const verified = localStorage.getItem(STORAGE_KEY);
    setStorageWarning(!verified);
    return Boolean(verified);
  } catch (err) {
    setStorageWarning(true);
    return false;
  }
}

export function loadState() {
  let state = getDefaultState();
  try {
    const obj = readCanonicalPersistedObject();
    if (obj) state = hydrateCanonicalState(obj);
  } catch (_) {
    state = getDefaultState();
  }
  if (rolloverIfNewDay(state)) saveState(state);
  return state;
}

export function restoreFromIndexedDBIfNeeded() {
  openBackupIDB()
    .then((db) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).get(STORAGE_KEY);
      req.onsuccess = () => {
        const idbRaw = req.result;
        db.close();
        idbHydrationComplete = true;
        if (typeof idbRaw === 'string' && idbRaw.length > 2) {
          try {
            const parsed = JSON.parse(idbRaw);
            if (!isCanonicalObject(parsed)) return;
            const idbHydrated = hydrateCanonicalState(parsed);
            const curTs = Number(appState && appState.updatedAt) || 0;
            const idbTs = Number(idbHydrated.updatedAt) || 0;
            if (curTs === 0 || idbTs > curTs) {
              setAppState(idbHydrated);
              uiHooks.applyThemePreference();
              rolloverIfNewDay(appState);
              _alignProtos(appState);
              markSettingsPanelsDirty();
              try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appState)); } catch (e) {}
              try { window.name = WINDOW_NAME_PREFIX + JSON.stringify(appState); } catch (e) {}
              uiHooks.render();
              if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) uiHooks.syncSettingsDrawerUI();
              if (typeof uiHooks.maybeRefreshGpsOnBoot === 'function') uiHooks.maybeRefreshGpsOnBoot();
            }
          } catch (_) {}
        }
      };
      req.onerror = () => { idbHydrationComplete = true; db.close(); };
    })
    .catch(() => { idbHydrationComplete = true; });
}
