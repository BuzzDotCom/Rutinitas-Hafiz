/**
 * Headless, DOM-free core bundle entry for QuickJS / native Android UI.
 * All time-dependent methods accept explicit (nowMs, tzOffsetMins) where
 * tzOffsetMins is minutes east of UTC (same as TimeZone.getOffset(nowMs)/60000,
 * e.g. +420 for UTC+7, -300 for UTC-5).
 */

import { STORAGE_KEY, SCHEMA_VERSION } from './state/constants.js';
import {
  createDefaultState as createRawDefaultState,
  buildFullBackupEnvelope as buildRawFullBackupEnvelope,
  verifyAndParseFullBackupEnvelope as verifyRawFullBackupEnvelope
} from './state/schema.js';
import { hydrateCanonicalState } from './state/hydration.js';
import { reduce } from './state/reducer.js';
import { getLocalDateString, makeZonedDate } from './lib/time.js';
import { getActivePrayerTimes } from './domain/prayer-calc.js';
import { rolloverIfNewDay } from './domain/rollover.js';
import { t as i18nT } from './i18n/core.js';
import { getHelpBooks as i18nGetHelpBooks } from './i18n/help-data.js';
import {
  selectHomeViewModel as buildHomeViewModel,
  selectScheduleViewModel as buildScheduleViewModel,
  selectHifzViewModel as buildHifzViewModel,
  selectIbadahTodayViewModel as buildIbadahTodayViewModel,
  selectIbadahStatsViewModel as buildIbadahStatsViewModel,
  selectSystemViewModel as buildSystemViewModel,
  selectQuranTargetHighlight as buildQuranTargetHighlight
} from './core/view-models.js';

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

function parseJsonInput(raw, fallback = null) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'string') return JSON.parse(raw);
  return raw;
}

function resolveNowMs(nowMs) {
  const n = Number(nowMs);
  return Number.isFinite(n) ? n : Date.now();
}

function resolveNowDate(nowMs, tzOffsetMins) {
  return makeZonedDate(resolveNowMs(nowMs), tzOffsetMins);
}

function parseStateArg(stateJson, nowMs, tzOffsetMins) {
  const parsed = parseJsonInput(stateJson, null);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const base = createRawDefaultState();
    const now = resolveNowDate(nowMs, tzOffsetMins);
    return { ...base, completedDate: getLocalDateString(now) };
  }
  return parsed;
}

function getDirtyPanels(actionType) {
  const specific = DIRTY_PANELS_BY_ACTION[actionType];
  return specific ? [...specific] : ['schedule', 'hifz', 'prayer', 'system'];
}

export const RutinitasCore = {
  STORAGE_KEY,
  SCHEMA_VERSION,

  createDefaultState(nowMs, tzOffsetMins) {
    const ms = resolveNowMs(nowMs);
    const now = makeZonedDate(ms, tzOffsetMins);
    const state = {
      ...createRawDefaultState(),
      completedDate: getLocalDateString(now),
      updatedAt: ms
    };
    return JSON.stringify(state);
  },

  hydrateState(rawStateJson, nowMs, tzOffsetMins) {
    const ms = resolveNowMs(nowMs);
    const now = makeZonedDate(ms, tzOffsetMins);
    let parsed = null;
    try {
      parsed = parseJsonInput(rawStateJson, null);
    } catch (_) {
      parsed = null;
    }
    const hydrated = parsed ? hydrateCanonicalState(parsed) : {
      ...createRawDefaultState(),
      completedDate: getLocalDateString(now),
      updatedAt: ms
    };
    if (!hydrated.completedDate) {
      hydrated.completedDate = getLocalDateString(now);
    }
    return JSON.stringify(hydrated);
  },

  bootRollover(stateJson, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const prevState = parseStateArg(stateJson, nowMs, tzOffsetMins);
    const nextState = reduce(prevState, { type: 'BOOT_ROLLOVER', now });
    const rolledOver = nextState !== prevState;
    return {
      stateJson: JSON.stringify(nextState),
      rolledOver
    };
  },

  dispatch(stateJson, actionJson, nowMs, tzOffsetMins) {
    const ms = resolveNowMs(nowMs);
    const now = makeZonedDate(ms, tzOffsetMins);
    const prevState = parseStateArg(stateJson, ms, tzOffsetMins);
    const rawAction = parseJsonInput(actionJson, null);
    if (!rawAction || typeof rawAction !== 'object' || Array.isArray(rawAction)) {
      return { stateJson: JSON.stringify(prevState), changed: false, dirtyPanels: [] };
    }
    const action = { ...rawAction, now };
    if (action.type === 'START_TIMER' && !Number.isFinite(Number(action.startedAtMs))) {
      action.startedAtMs = ms;
    }
    if (action.type === 'RESTORE_IDB_STATE' && action.hydratedState) {
      action.hydratedState = hydrateCanonicalState(action.hydratedState);
    }
    if (action.type === 'BOOT_ROLLOVER') {
      const rolled = rolloverIfNewDay(prevState, now);
      const next = (rolled.hifzCarriedRemainingSecs != null && (
        rolled.completedDate !== prevState.completedDate
        || !rolled.hifzEnabled
        || (rolled.primarySubStep === 0 && !(rolled.blockTimers && rolled.blockTimers.primary_hifz_step_0))
      )) ? { ...rolled, hifzCarriedRemainingSecs: null } : rolled;
      const changed = next !== prevState;
      const finalState = changed ? { ...next, updatedAt: ms } : prevState;
      return {
        stateJson: JSON.stringify(finalState),
        changed,
        dirtyPanels: changed ? getDirtyPanels(action.type) : []
      };
    }

    let nextState = reduce(prevState, action);
    const changed = nextState !== prevState;
    if (changed) {
      const skipPersist = Boolean(action.meta && action.meta.skipPersist);
      if (!skipPersist && !(action.meta && action.meta.preserveUpdatedAt)) {
        nextState = { ...nextState, updatedAt: ms };
      }
    }
    return {
      stateJson: JSON.stringify(nextState),
      changed,
      dirtyPanels: changed ? getDirtyPanels(action.type) : []
    };
  },

  selectHomeViewModel(stateJson, uiCtxJson, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const state = parseStateArg(stateJson, nowMs, tzOffsetMins);
    const uiCtx = parseJsonInput(uiCtxJson, {});
    return buildHomeViewModel(state, uiCtx, now);
  },

  selectScheduleViewModel(stateJson, dayOfWeek, filter, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const state = parseStateArg(stateJson, nowMs, tzOffsetMins);
    const safeDow = (dayOfWeek === null || dayOfWeek === undefined || dayOfWeek === '') ? now.getDay() : Number(dayOfWeek);
    return buildScheduleViewModel(state, safeDow, filter || 'all', now);
  },

  selectHifzViewModel(stateJson, activeListTab, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const state = parseStateArg(stateJson, nowMs, tzOffsetMins);
    return buildHifzViewModel(state, activeListTab || 'sabqi', now);
  },

  selectIbadahTodayViewModel(stateJson, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const state = parseStateArg(stateJson, nowMs, tzOffsetMins);
    return buildIbadahTodayViewModel(state, now);
  },

  selectIbadahStatsViewModel(stateJson, range, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const state = parseStateArg(stateJson, nowMs, tzOffsetMins);
    return buildIbadahStatsViewModel(state, range || '30d', now);
  },

  selectSystemViewModel(stateJson, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const state = parseStateArg(stateJson, nowMs, tzOffsetMins);
    return buildSystemViewModel(state, {}, now);
  },

  selectQuranTargetHighlight(stateJson, uiCtxJson, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const state = parseStateArg(stateJson, nowMs, tzOffsetMins);
    const uiCtx = parseJsonInput(uiCtxJson, {});
    return buildQuranTargetHighlight(state, uiCtx, now);
  },

  computePrayerTimes(stateJson, nowMs, tzOffsetMins) {
    const now = resolveNowDate(nowMs, tzOffsetMins);
    const state = parseStateArg(stateJson, nowMs, tzOffsetMins);
    return getActivePrayerTimes(state, now);
  },

  buildFullBackupEnvelope(storesJson, appVersion, savedAtIso) {
    const stores = parseJsonInput(storesJson, {}) || {};
    const appState = stores.appState || stores;
    return buildRawFullBackupEnvelope({
      appState,
      quranPrefs: stores.quranPrefs || null,
      nativePrefs: stores.nativePrefs || null,
      appVersion: appVersion || '1.2',
      savedAt: savedAtIso || null
    });
  },

  verifyAndParseFullBackupEnvelope(rawJson, lang) {
    return verifyRawFullBackupEnvelope(rawJson, lang || 'id');
  },

  t(lang, key, vars) {
    const parsedVars = typeof vars === 'string' ? parseJsonInput(vars, null) : vars;
    return i18nT(lang, key, parsedVars);
  },

  getHelpBooks(lang) {
    return i18nGetHelpBooks(lang);
  }
};

globalThis.RutinitasCore = RutinitasCore;
