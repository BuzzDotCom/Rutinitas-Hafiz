import { STORAGE_KEY, WINDOW_NAME_PREFIX, IDB_DB_NAME, IDB_STORE_NAME, ROUTINE_PROFILE_IDS } from './constants.js';
import { isCanonicalSchemaObject } from './schema.js';
import { store, uiStore } from './store.js';
import { syncActiveRoutineProfileStore } from '../domain/routine-model.js';
import { rolloverIfNewDay } from '../domain/rollover.js';
import { getDefaultState, hydrateCanonicalState } from './hydration.js';

export let idbHydrationComplete = false;

const IDB_BACKUP_DEBOUNCE_MS = 250;
let pendingIdbTimer = null;
let pendingIdbSerialized = null;

export function openBackupIDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(IDB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) db.createObjectStore(IDB_STORE_NAME);
    };
    req.onsuccess = () => { uiStore.patch({ idbAvailable: true }); resolve(req.result); };
    req.onerror = () => reject(req.error || new Error('IDB open error'));
  });
}

export function writeBackupIDB(serialized) {
  openBackupIDB()
    .then((db) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).put(serialized, STORAGE_KEY);
      tx.oncomplete = () => { uiStore.patch({ idbAvailable: true }); db.close(); };
      tx.onerror = () => db.close();
    })
    .catch(() => {});
}

// [PERF-IDB-DEBOUNCE] Debounce IndexedDB writes during rapid taps and flush on page hide/unload.
export function flushPendingIDBBackup() {
  if (pendingIdbTimer !== null) {
    clearTimeout(pendingIdbTimer);
    pendingIdbTimer = null;
  }
  if (typeof pendingIdbSerialized === 'string') {
    const payload = pendingIdbSerialized;
    pendingIdbSerialized = null;
    writeBackupIDB(payload);
  }
}

function scheduleBackupIDB(serialized) {
  pendingIdbSerialized = serialized;
  if (pendingIdbTimer !== null) clearTimeout(pendingIdbTimer);
  pendingIdbTimer = setTimeout(() => {
    pendingIdbTimer = null;
    const payload = pendingIdbSerialized;
    pendingIdbSerialized = null;
    if (typeof payload === 'string') writeBackupIDB(payload);
  }, IDB_BACKUP_DEBOUNCE_MS);
}

export function readCanonicalPersistedObject() {
  const candidates = [];
  try {
    const rawLocal = localStorage.getItem(STORAGE_KEY);
    if (rawLocal) {
      const obj = JSON.parse(rawLocal);
      if (isCanonicalSchemaObject(obj)) candidates.push(obj);
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_PREFIX)) {
      const obj = JSON.parse(window.name.slice(WINDOW_NAME_PREFIX.length));
      if (isCanonicalSchemaObject(obj)) candidates.push(obj);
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

export function saveState(state = store.getState()) {
  if (!state) return false;
  uiStore.markSettingsPanelsDirty();
  //! [PERF-PERSIST-SYNC] Skip redundant routine profile sync when active profile already shares customRoutines reference.
  const activeProfId = state.activeRoutineProfileId;
  const alreadySynced = Boolean(
    ROUTINE_PROFILE_IDS.includes(activeProfId)
    && state.routineProfiles
    && state.routineProfiles[activeProfId]
    && state.routineProfiles[activeProfId].customRoutines === state.customRoutines
  );
  const synced = alreadySynced ? state : syncActiveRoutineProfileStore(state);
  const toPersist = {
    ...synced,
    updatedAt: Number(synced.updatedAt) > 0 ? synced.updatedAt : Date.now()
  };
  const serialized = JSON.stringify(toPersist);
  try { if (typeof window !== 'undefined') window.name = WINDOW_NAME_PREFIX + serialized; } catch (e) {}
  if (idbHydrationComplete || toPersist.updatedAt > 0) scheduleBackupIDB(serialized);
  try {
    localStorage.setItem(STORAGE_KEY, serialized);
    // [PERF-PERSIST-NO-READBACK] Treat non-throwing setItem as persisted without synchronous getItem read-back.
    uiStore.patch({ storageWarning: false });
    return true;
  } catch (err) {
    uiStore.patch({ storageWarning: true });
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
  const rolled = rolloverIfNewDay(state);
  if (rolled !== state) {
    state = { ...syncActiveRoutineProfileStore(rolled), updatedAt: Date.now() };
    saveState(state);
  }
  return state;
}

export function restoreFromIndexedDBIfNeeded(onHydrated = null) {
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
            if (!isCanonicalSchemaObject(parsed)) return;
            const idbHydrated = hydrateCanonicalState(parsed);
            const curState = store.getState();
            const curTs = Number(curState && curState.updatedAt) || 0;
            const idbTs = Number(idbHydrated.updatedAt) || 0;
            if (curTs === 0 || idbTs > curTs) {
              if (pendingIdbTimer !== null) {
                clearTimeout(pendingIdbTimer);
                pendingIdbTimer = null;
              }
              pendingIdbSerialized = null;
              const nextState = store.dispatch({
                type: 'RESTORE_IDB_STATE',
                hydratedState: idbHydrated,
                now: new Date(),
                meta: { skipPersist: true, preserveUpdatedAt: true, skipNotify: true }
              });
              uiStore.markSettingsPanelsDirty();
              const serialized = JSON.stringify(nextState);
              try { localStorage.setItem(STORAGE_KEY, serialized); } catch (e) {}
              try { window.name = WINDOW_NAME_PREFIX + serialized; } catch (e) {}
              if (typeof onHydrated === 'function') onHydrated();
            }
          } catch (_) {}
        }
      };
      req.onerror = () => { idbHydrationComplete = true; db.close(); };
    })
    .catch(() => { idbHydrationComplete = true; });
}