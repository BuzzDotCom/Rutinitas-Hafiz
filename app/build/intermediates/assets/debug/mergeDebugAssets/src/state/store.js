import { MAX_UNDO_STACK, PRIMARY_HIFZ_WINDOW_KEY } from './constants.js';

export let appState = null;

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

export function pushUndoAction(action) {
  if (!action || typeof action !== 'object') return;
  if (!Array.isArray(appState.undoStack)) appState.undoStack = [];
  appState.undoStack.push(action);
  if (appState.undoStack.length > MAX_UNDO_STACK) appState.undoStack = appState.undoStack.slice(-MAX_UNDO_STACK);
}

export function clearPrimaryHifzTimers() {
  if (!appState.blockTimers) return;
  Object.keys(appState.blockTimers).forEach((k) => {
    if (k === PRIMARY_HIFZ_WINDOW_KEY || k.startsWith('primary_hifz_step_')) delete appState.blockTimers[k];
  });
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

export function setAppState(next) { appState = next; return appState; }
export function withAppState(tempState, fn) {
  const prevGlobal = appState;
  appState = tempState;
  try { return fn(); } finally { appState = prevGlobal; }
}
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
export function bumpStateMutationEpoch() { stateMutationEpoch += 1; return stateMutationEpoch; }
export function setLastRenderedSpanMeta(val) { lastRenderedSpanMeta = val; }
export function setActiveSettingsCategoryState(val) { activeSettingsCategory = val; }
export function setActiveHifzListTabState(val) { activeHifzListTab = val; }
export function setSelectedScheduleDay(val) { selectedScheduleDay = val; }
