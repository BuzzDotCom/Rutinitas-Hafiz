import { STORAGE_KEY, WINDOW_NAME_PREFIX, IDB_DB_NAME, IDB_STORE_NAME, ROUTINE_PROFILE_IDS } from './constants.js';
import { isCanonicalSchemaObject, buildFullBackupEnvelope, verifyAndParseFullBackupEnvelope } from './schema.js';
import { store, uiStore } from './store.js';
import { syncActiveRoutineProfileStore } from '../domain/routine-model.js';
import { rolloverIfNewDay } from '../domain/rollover.js';
import { getDefaultState, hydrateCanonicalState } from './hydration.js';
import { getAndroidBridge } from '../platform/android-native.js';

export let idbHydrationComplete = false;

const IDB_BACKUP_DEBOUNCE_MS = 250;
const NATIVE_BACKUP_DEBOUNCE_MS = 2000;
let pendingIdbTimer = null;
let pendingIdbSerialized = null;
let pendingNativeTimer = null;
let pendingNativeState = null;
let nativeMirrorUnlocked = false;
let lastNativePayloadSig = '';
let extraStoresProvider = null;
let extraStoresRestorer = null;

export function configureBackupExtraStores({ provider = null, restorer = null } = {}) {
  extraStoresProvider = typeof provider === 'function' ? provider : null;
  extraStoresRestorer = typeof restorer === 'function' ? restorer : null;
}

function fastStringSig(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${str.length}:${(h >>> 0).toString(16)}`;
}

export function getNativeBackupStatusMeta() {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.getNativeBackupMeta !== 'function') return null;
  try {
    const parsed = JSON.parse(String(bridge.getNativeBackupMeta() || '{}'));
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) {
    return null;
  }
}

export function archiveBackupBeforeReset() {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.archiveBeforeReset !== 'function') return 'none';
  try {
    lastNativePayloadSig = '';
    if (pendingNativeTimer !== null) {
      clearTimeout(pendingNativeTimer);
      pendingNativeTimer = null;
    }
    pendingNativeState = null;
    return String(bridge.archiveBeforeReset() || '');
  } catch (_) {
    return 'error';
  }
}

export function archiveBackupBeforeImport() {
  const bridge = getAndroidBridge();
  if (!bridge || typeof bridge.archiveSnapshotForImport !== 'function') return 'none';
  try {
    return String(bridge.archiveSnapshotForImport() || '');
  } catch (_) {
    return 'error';
  }
}

export function buildCurrentStoresPayload(state = store.getState()) {
  const synced = syncActiveRoutineProfileStore(state || getDefaultState());
  const extras = extraStoresProvider ? (extraStoresProvider() || {}) : {};
  return {
    appState: synced,
    quranPrefs: extras.quranPrefs || null,
    nativePrefs: extras.nativePrefs || null
  };
}

function pushNativeBackupNow(state = store.getState()) {
  const bridge = getAndroidBridge();
  if (!nativeMirrorUnlocked || !bridge || typeof bridge.saveNativeBackup !== 'function' || !state) return false;
  try {
    const extras = extraStoresProvider ? (extraStoresProvider() || {}) : {};
    const stores = {
      appState: state,
      quranPrefs: extras.quranPrefs || { lastRead: { surah: 1, ayah: 1 }, lastTargetPage: 0, lastTargetRef: null, lastTargetKey: '' },
      nativePrefs: extras.nativePrefs || { favoriteItems: [], lockScreenSurfaceEnabled: false, notificationSurfaceEnabled: true }
    };
    const storesJson = JSON.stringify(stores);
    const sig = fastStringSig(storesJson);
    if (sig === lastNativePayloadSig) return false;
    const savedAtIso = new Date().toISOString();
    const res = String(bridge.saveNativeBackup(storesJson, savedAtIso) || '');
    if (res === 'queued' || res === 'ok') {
      lastNativePayloadSig = sig;
      const prevMeta = getNativeBackupStatusMeta();
      uiStore.patch({
        lastBackupMeta: prevMeta && prevMeta.exists ? { ...prevMeta, savedAt: savedAtIso } : { exists: true, savedAt: savedAtIso, fileUsed: 'snapshot_latest.json' }
      });
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

export function scheduleNativeBackup(state = store.getState()) {
  const bridge = getAndroidBridge();
  if (!nativeMirrorUnlocked || !bridge || typeof bridge.saveNativeBackup !== 'function') return;
  pendingNativeState = state;
  if (pendingNativeTimer !== null) clearTimeout(pendingNativeTimer);
  pendingNativeTimer = setTimeout(() => {
    pendingNativeTimer = null;
    const target = pendingNativeState;
    pendingNativeState = null;
    if (target) pushNativeBackupNow(target);
  }, NATIVE_BACKUP_DEBOUNCE_MS);
}

export function flushPendingNativeBackup() {
  if (pendingNativeTimer !== null) {
    clearTimeout(pendingNativeTimer);
    pendingNativeTimer = null;
  }
  const target = pendingNativeState || store.getState();
  pendingNativeState = null;
  if (target) pushNativeBackupNow(target);
}

export function applyRestoredStores(stores) {
  if (!stores || !stores.appState) return null;
  const hydrated = hydrateCanonicalState(stores.appState);
  const rolled = rolloverIfNewDay(hydrated);
  const finalState = rolled !== hydrated
    ? { ...syncActiveRoutineProfileStore(rolled), updatedAt: Date.now() }
    : hydrated;
  const serialized = JSON.stringify(finalState);
  try { localStorage.setItem(STORAGE_KEY, serialized); } catch (_) {}
  try { if (typeof window !== 'undefined') window.name = WINDOW_NAME_PREFIX + serialized; } catch (_) {}
  writeBackupIDB(serialized);
  if (extraStoresRestorer) {
    try { extraStoresRestorer(stores); } catch (_) {}
  }
  return finalState;
}

export function unlockNativeMirroring() {
  nativeMirrorUnlocked = true;
}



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
  scheduleNativeBackup(toPersist);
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

export function runStartupRecoveryGate() {
  const bridge = getAndroidBridge();
  const hasNative = Boolean(bridge && typeof bridge.loadNativeBackup === 'function');
  const meta = hasNative ? getNativeBackupStatusMeta() : null;
  if (meta) uiStore.patch({ lastBackupMeta: meta });

  const liveObj = readCanonicalPersistedObject();
  const resetActive = Boolean(meta && meta.resetActive);

  if (!hasNative) {
    return loadState();
  }

  // Case A: WebView primary state missing/corrupt and reset not active -> try native backup BEFORE unlocking writes.
  if (!liveObj && !resetActive) {
    try {
      const rawNative = String(bridge.loadNativeBackup() || '');
      if (rawNative) {
        const verified = verifyAndParseFullBackupEnvelope(rawNative, 'id');
        if (verified && verified.ok && verified.stores) {
          const restored = applyRestoredStores(verified.stores);
          if (restored) {
            const refreshedMeta = getNativeBackupStatusMeta();
            uiStore.patch({
              restoredFromBackup: {
                savedAt: verified.savedAt || (refreshedMeta && refreshedMeta.savedAt) || '',
                fileUsed: (refreshedMeta && refreshedMeta.fileUsed) || 'snapshot_latest.json'
              },
              lastBackupMeta: refreshedMeta || meta
            });
            unlockNativeMirroring();
            return restored;
          }
        }
      }
    } catch (_) {}
  }

  const state = loadState();
  unlockNativeMirroring();

  // Case B: Live state valid and native backup missing (and not post-reset) -> seed native storage immediately.
  if (liveObj && !resetActive && (!meta || !meta.exists)) {
    scheduleNativeBackup(state);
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