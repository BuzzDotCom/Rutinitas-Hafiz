import { reduce } from './reducer.js';

let storeCurrentState = null;

let storePersistHandler = null;

const storeListeners = new Set();

let routineUidCounter = 0;

export function nextRoutineUid() {
  routineUidCounter += 1;
  return routineUidCounter;
}

/**
 * Ephemeral UI/runtime state slice separated cleanly from persisted appState.
 * Initialized without wall-clock calls at import time (selectedScheduleDay is set in main.js boot).
 */
export const uiState = {
  // [LOCKSCREEN-DEFAULT-OFF] Default false saat instalasi baru agar user tidak langsung diminta izin overlay/wake
  lockScreenSurfaceEnabled: false,
  notificationSurfaceEnabled: true,
  dirtySettingsPanels: { _meta: true, schedule: true, hifz: true, prayer: true, system: true },
  storageWarning: false,
  idbAvailable: false,
  restoredFromBackup: null,
  lastBackupMeta: null,
  // [MULTI-SPAN-STATE] Menyimpan indeks rentang yang sedang dilihat pada langkah/blok saat ini (direset ke 0 tiap ganti konteks).
  previewSubStep: 0,
  activeSpanIndex: 0,
  lastSpanContextKey: '',
  customHifzPartIndex: 0,
  lastCustomHifzContextKey: '',
  pendingNavToLastSpan: false,
  lastRenderedBlockId: null,
  stateMutationEpoch: 0,
  lastRenderedSpanMeta: {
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
  },
  activeSettingsCategory: 'schedule',
  activeHifzListTab: 'sabqi',
  selectedScheduleDay: 0
};

export const uiStore = {
  getState() {
    return uiState;
  },
  patch(partial) {
    if (!partial || typeof partial !== 'object') return uiState;
    if (partial.lockScreenSurfaceEnabled !== undefined) uiState.lockScreenSurfaceEnabled = Boolean(partial.lockScreenSurfaceEnabled);
    if (partial.notificationSurfaceEnabled !== undefined) uiState.notificationSurfaceEnabled = Boolean(partial.notificationSurfaceEnabled);
    if (partial.storageWarning !== undefined) uiState.storageWarning = Boolean(partial.storageWarning);
    if (partial.idbAvailable !== undefined) uiState.idbAvailable = Boolean(partial.idbAvailable);
    if (partial.restoredFromBackup !== undefined) uiState.restoredFromBackup = partial.restoredFromBackup;
    if (partial.lastBackupMeta !== undefined) uiState.lastBackupMeta = partial.lastBackupMeta;
    if (partial.previewSubStep !== undefined) uiState.previewSubStep = partial.previewSubStep;
    if (partial.activeSpanIndex !== undefined) uiState.activeSpanIndex = partial.activeSpanIndex;
    if (partial.lastSpanContextKey !== undefined) uiState.lastSpanContextKey = partial.lastSpanContextKey;
    if (partial.customHifzPartIndex !== undefined) uiState.customHifzPartIndex = partial.customHifzPartIndex;
    if (partial.lastCustomHifzContextKey !== undefined) uiState.lastCustomHifzContextKey = partial.lastCustomHifzContextKey;
    if (partial.pendingNavToLastSpan !== undefined) uiState.pendingNavToLastSpan = Boolean(partial.pendingNavToLastSpan);
    if (partial.lastRenderedBlockId !== undefined) uiState.lastRenderedBlockId = partial.lastRenderedBlockId;
    if (partial.lastRenderedSpanMeta !== undefined) uiState.lastRenderedSpanMeta = partial.lastRenderedSpanMeta;
    if (partial.activeSettingsCategory !== undefined) uiState.activeSettingsCategory = partial.activeSettingsCategory;
    if (partial.activeHifzListTab !== undefined) uiState.activeHifzListTab = partial.activeHifzListTab;
    if (partial.selectedScheduleDay !== undefined) uiState.selectedScheduleDay = partial.selectedScheduleDay;
    return uiState;
  },
  markSettingsPanels(panels) {
    if (!Array.isArray(panels) || panels.length === 0) return;
    panels.forEach((p) => {
      if (p === 'schedule' || p === 'hifz' || p === 'prayer' || p === 'system') {
        uiState.dirtySettingsPanels[p] = true;
      }
    });
  },
  markSettingsPanelsDirty() {
    uiState.dirtySettingsPanels._meta = true;
    uiState.dirtySettingsPanels.schedule = true;
    uiState.dirtySettingsPanels.hifz = true;
    uiState.dirtySettingsPanels.prayer = true;
    uiState.dirtySettingsPanels.system = true;
  },
  bumpStateMutationEpoch() {
    uiState.stateMutationEpoch += 1;
    return uiState.stateMutationEpoch;
  },
  resetSpanNavigation() {
    uiState.previewSubStep = 0;
    uiState.activeSpanIndex = 0;
    uiState.lastSpanContextKey = '';
    uiState.customHifzPartIndex = 0;
    uiState.lastCustomHifzContextKey = '';
    uiState.pendingNavToLastSpan = false;
    uiState.lastRenderedBlockId = null;
  }
};

const DIRTY_PANELS_BY_ACTION = {
  MARK_ALARMS_FIRED: [],
  START_TIMER: ['schedule'],
  RESET_TIMER: ['schedule'],
  COMPLETE_BLOCK: ['schedule', 'hifz'],
  DAWN_STEP_PASS: ['schedule', 'hifz'],
  DAWN_STEP_REPEAT: ['schedule', 'hifz'],
  STEP_BACK: ['schedule', 'hifz'],
  TOGGLE_FREEZE: ['schedule', 'hifz'],
  SAVE_ROUTINE: ['schedule'],
  DELETE_ROUTINE: ['schedule'],
  TOGGLE_ROUTINE: ['schedule'],
  SWITCH_PROFILE: ['schedule'],
  SET_PRAYER_QUALITY: ['schedule'],
  TOGGLE_SUNNAH_LOG: ['schedule'],
  STEP_RAWATIB_LOG: ['schedule'],
  TOGGLE_IBADAH_PRESET: ['schedule', 'prayer'],
  UPDATE_PRAYER: ['schedule', 'prayer'],
  SET_THEME: ['system'],
  SET_TAP_FEEDBACK: ['system'],
  TOGGLE_TIMER_ALARM: ['system'],
  UPDATE_ADVANCED_SETTINGS: ['schedule', 'system'],
  RESET_ADVANCED_SETTINGS: ['schedule', 'system']
};

export const store = {
  init(initialState) {
    storeCurrentState = initialState;
    uiStore.markSettingsPanelsDirty();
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
    const dirtyTargets = DIRTY_PANELS_BY_ACTION[action.type];
    if (dirtyTargets) uiStore.markSettingsPanels(dirtyTargets);
    else uiStore.markSettingsPanelsDirty();
    if (action.type === 'PATCH_ENGINE_STATE' || action.type === 'RESET_ENGINE_STATE'
        || action.type === 'IMPORT_STATE' || action.type === 'RESTORE_IDB_STATE') {
      uiStore.bumpStateMutationEpoch();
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
