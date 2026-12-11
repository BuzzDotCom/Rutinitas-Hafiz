import { reduce } from './reducer.js';

let storeCurrentState = null;

let storePersistHandler = null;

const storeListeners = new Set();

export let routineUidCounter = 0;

// [LOCKSCREEN-DEFAULT-OFF] Default false saat instalasi baru agar user tidak langsung diminta izin overlay/wake
export let lockScreenSurfaceEnabled = false;

export let notificationSurfaceEnabled = true;

export let dirtySettingsPanels = { _meta: true, schedule: true, hifz: true, prayer: true, system: true };

export function markSettingsPanelsDirty() {
  dirtySettingsPanels._meta = true;
  dirtySettingsPanels.schedule = true;
  dirtySettingsPanels.hifz = true;
  dirtySettingsPanels.prayer = true;
  dirtySettingsPanels.system = true;
}

export let storageWarning = false;

export let idbAvailable = false;

export let previewSubStep = 0;

export let activeSpanIndex = 0;

export let lastSpanContextKey = '';

export let customHifzPartIndex = 0;

export let lastCustomHifzContextKey = '';

export let pendingNavToLastSpan = false;

export let stateMutationEpoch = 0;

export let lastRenderedSpanMeta = {
  spans: [],
  spanIndex: 0,
  activeSpan: null,
  stepOrBlock: 'step',
  partKey: '',
  previewStepNav: null,
  customHifzNav: null,
  renderedAtMutationEpoch: -1,
  renderedBlockId: '',
  renderedStatus: ''
};

export let activeSettingsCategory = 'schedule';

export let activeHifzListTab = 'sabqi';

/**
 * ============================================================================
 * 9. LACI PENGATURAN, DAFTAR SABQI/MANZIL ATAS, EDITOR RUTINITAS & PITA VISUAL
 * ============================================================================
 */
export let selectedScheduleDay = new Date().getDay();

export function bumpStateMutationEpoch() { stateMutationEpoch += 1; return stateMutationEpoch; }

export const store = {
  init(initialState) {
    storeCurrentState = initialState;
    markSettingsPanelsDirty();
    return storeCurrentState;
  },
  getState() {
    return storeCurrentState;
  },
  setPersistHandler(fn) {
    storePersistHandler = typeof fn === 'function' ? fn : null;
  },
  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    storeListeners.add(fn);
    return () => storeListeners.delete(fn);
  },
  dispatch(action) {
    if (!action || typeof action !== 'object') return storeCurrentState;
    const prevState = storeCurrentState;
    let nextState = reduce(prevState, action);
    if (nextState === prevState) return prevState;
    const skipPersist = Boolean(action.meta && action.meta.skipPersist);
    if (!skipPersist && !(action.meta && action.meta.preserveUpdatedAt)) {
      nextState = { ...nextState, updatedAt: Date.now() };
    }
    storeCurrentState = nextState;
    markSettingsPanelsDirty();
    if (action.type === 'PATCH_ENGINE_STATE' || action.type === 'RESET_ENGINE_STATE'
        || action.type === 'IMPORT_STATE' || action.type === 'RESTORE_IDB_STATE') {
      bumpStateMutationEpoch();
    }
    if (!skipPersist && storePersistHandler) {
      storePersistHandler(storeCurrentState);
    }
    if (!(action.meta && action.meta.skipNotify)) {
      storeListeners.forEach((fn) => fn(storeCurrentState, prevState, action));
    }
    return storeCurrentState;
  }
};

export function nextRoutineUid() { routineUidCounter += 1; return routineUidCounter; }
export function setLockScreenSurfaceEnabledState(val) { lockScreenSurfaceEnabled = Boolean(val); }
export function setNotificationSurfaceEnabledState(val) { notificationSurfaceEnabled = Boolean(val); }
export function setStorageWarning(val) { storageWarning = Boolean(val); }
export function setIdbAvailable(val) { idbAvailable = Boolean(val); }
export function setPreviewSubStep(val) { previewSubStep = val; }
export function setActiveSpanIndex(val) { activeSpanIndex = val; }
export function setLastSpanContextKey(val) { lastSpanContextKey = val; }
export function setCustomHifzPartIndex(val) { customHifzPartIndex = val; }
export function setLastCustomHifzContextKey(val) { lastCustomHifzContextKey = val; }
export function setPendingNavToLastSpan(val) { pendingNavToLastSpan = Boolean(val); }
export function setLastRenderedSpanMeta(val) { lastRenderedSpanMeta = val; }
export function setActiveSettingsCategoryState(val) { activeSettingsCategory = val; }
export function setActiveHifzListTabState(val) { activeHifzListTab = val; }
export function setSelectedScheduleDay(val) { selectedScheduleDay = val; }