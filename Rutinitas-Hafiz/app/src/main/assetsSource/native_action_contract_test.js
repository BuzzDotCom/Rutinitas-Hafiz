#!/usr/bin/env node
'use strict';

/**
 * Layer 1: Static + Contract Validator between Jetpack Compose Kotlin UI and Headless Core.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const assetsSourceDir = __dirname;
const corePath = path.resolve(assetsSourceDir, '..', 'assets', 'core.js');
const reducerPath = path.join(assetsSourceDir, 'src', 'state', 'reducer.js');
const composeDir = path.resolve(assetsSourceDir, '..', 'java', 'com', 'rutinitas', 'hafiz', 'ui', 'compose');

assert.ok(fs.existsSync(corePath), `Missing ${corePath}. Run "npm run build:core" first.`);
assert.ok(fs.existsSync(reducerPath), `Missing ${reducerPath}`);
assert.ok(fs.existsSync(composeDir), `Missing ${composeDir}`);

const reducerSrc = fs.readFileSync(reducerPath, 'utf8');
const reducerCases = new Set();
for (const m of reducerSrc.matchAll(/case\s+'([A-Z0-9_]+)'\s*:/g)) {
  reducerCases.add(m[1]);
}
assert.ok(reducerCases.size >= 30, 'Expected >= 30 action cases in reducer.js');

const ktFiles = fs.readdirSync(composeDir)
  .filter((f) => f.endsWith('.kt'))
  .sort()
  .map((f) => ({ name: f, path: path.join(composeDir, f), src: fs.readFileSync(path.join(composeDir, f), 'utf8') }));

const dispatchedTypes = [];
for (const file of ktFiles) {
  const lines = file.src.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const mType = line.match(/dispatchType\(\s*"([A-Z0-9_]+)"/);
    if (mType) {
      dispatchedTypes.push({ file: file.name, line: i + 1, type: mType[1], snippet: line.trim() });
    }
    const mPut = line.match(/\.put\(\s*"type"\s*,\s*"([A-Z0-9_]+)"\s*\)/);
    if (mPut) {
      dispatchedTypes.push({ file: file.name, line: i + 1, type: mPut[1], snippet: line.trim() });
    }
  }
}

assert.ok(dispatchedTypes.length >= 20, `Expected >= 20 Kotlin action dispatches, found ${dispatchedTypes.length}`);
for (const d of dispatchedTypes) {
  assert.ok(
    reducerCases.has(d.type),
    `Unknown reducer action "${d.type}" dispatched in ${d.file}:${d.line} (${d.snippet})`
  );
}

const homeKt = ktFiles.find((f) => f.name === 'HomeScreen.kt').src;
for (const m of homeKt.matchAll(/"GATE_DECISION"[\s\S]{0,120}?"decisionType"\s*,\s*"([^"]+)"/g)) {
  const val = m[1];
  assert.ok(
    ['passed', 'sabaq_repeat', 'stopped_done'].includes(val),
    `Invalid GATE_DECISION.decisionType="${val}" in HomeScreen.kt`
  );
}

const hifzKt = ktFiles.find((f) => f.name === 'HifzScreen.kt').src;
for (const m of hifzKt.matchAll(/"UPDATE_MANZIL_SETTINGS"[\s\S]{0,120}?"op"\s*,\s*"([^"]+)"/g)) {
  assert.ok(
    ['toggle_lv_maghrib', 'set_lv_pace', 'toggle_hv_maghrib', 'set_hv_pace'].includes(m[1]),
    `Invalid UPDATE_MANZIL_SETTINGS.op="${m[1]}" in HifzScreen.kt`
  );
}
for (const m of hifzKt.matchAll(/"SET_MANZIL_CURSOR"[\s\S]{0,120}?"mode"\s*,\s*"([^"]+)"/g)) {
  assert.ok(
    ['shift', 'direct_day'].includes(m[1]),
    `Invalid SET_MANZIL_CURSOR.mode="${m[1]}" in HifzScreen.kt`
  );
}

const sysKt = ktFiles.find((f) => f.name === 'SystemScreen.kt').src;
for (const m of sysKt.matchAll(/"SET_THEME"[\s\S]{0,80}?"themePreference"\s*,\s*([A-Za-z0-9_"]+)/g)) {
  if (m[1].startsWith('"')) {
    assert.ok(['"system"', '"light"', '"dark"'].includes(m[1]), `Invalid SET_THEME=${m[1]}`);
  }
}
for (const m of sysKt.matchAll(/"SET_LANGUAGE"[\s\S]{0,80}?"language"\s*,\s*"([^"]+)"/g)) {
  assert.ok(['id', 'en'].includes(m[1]), `Invalid SET_LANGUAGE.language="${m[1]}"`);
}
for (const m of sysKt.matchAll(/"SET_TIME_FORMAT"[\s\S]{0,80}?"timeFormat"\s*,\s*"([^"]+)"/g)) {
  assert.ok(['12h', '24h'].includes(m[1]), `Invalid SET_TIME_FORMAT.timeFormat="${m[1]}"`);
}
for (const m of sysKt.matchAll(/"SET_TAP_FEEDBACK"[\s\S]{0,80}?"tapFeedbackMode"\s*,\s*"([^"]+)"/g)) {
  assert.ok(['off', 'haptic', 'sound', 'both'].includes(m[1]), `Invalid SET_TAP_FEEDBACK.tapFeedbackMode="${m[1]}"`);
}

for (const file of ktFiles) {
  for (const m of file.src.matchAll(/"UPDATE_PRAYER"[\s\S]{0,120}?"prayerSource"\s*,\s*"([^"]+)"/g)) {
    assert.ok(['gps', 'manual'].includes(m[1]), `Invalid UPDATE_PRAYER.prayerSource="${m[1]}" in ${file.name}`);
  }
  for (const m of file.src.matchAll(/"TOGGLE_IBADAH_PRESET"[\s\S]{0,100}?"presetId"\s*,\s*"([^"]+)"/g)) {
    assert.ok(
      ['prayer_5', 'rawatib', 'tahajjud', 'dhuha', 'puasa_senin_kamis', 'witir', 'tilawah', 'dzikir_pagi_petang'].includes(m[1]),
      `Invalid TOGGLE_IBADAH_PRESET.presetId="${m[1]}" in ${file.name}`
    );
  }
  for (const m of file.src.matchAll(/"SET_PRAYER_QUALITY"[\s\S]{0,140}?"prayerKey"\s*,\s*"([^"]+)"/g)) {
    assert.ok(['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'].includes(m[1]), `Invalid SET_PRAYER_QUALITY.prayerKey="${m[1]}" in ${file.name}`);
  }
  for (const m of file.src.matchAll(/"SET_PRAYER_QUALITY"[\s\S]{0,180}?"quality"\s*,\s*"([^"]+)"/g)) {
    assert.ok(['j', 'a', 'l'].includes(m[1]), `Invalid SET_PRAYER_QUALITY.quality="${m[1]}" in ${file.name}`);
  }
}

const coreCode = fs.readFileSync(corePath, 'utf8');
const sandbox = {
  console, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Date, Error,
  TypeError, RangeError, SyntaxError, Set, Map, WeakSet, WeakMap, Promise,
  Uint8Array, Int32Array, ArrayBuffer, DataView, Symbol, Proxy, Reflect,
  parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, encodeURI, decodeURI,
  Intl: undefined
};
sandbox.globalThis = sandbox;
const ctx = vm.createContext(sandbox);
vm.runInContext(coreCode, ctx);
const Core = ctx.RutinitasCore;

const TZ_WIB = 420;
const MON_0510 = Date.parse('2026-11-16T05:10:00+07:00');
const MON_2130 = Date.parse('2026-11-16T21:30:00+07:00');

const states = [];
const sDefault = Core.createDefaultState(MON_0510, TZ_WIB);
states.push(['reading_default', sDefault, MON_0510]);

let sHifz = Core.dispatch(sDefault, JSON.stringify({ type: 'TOGGLE_HIFZ_MODE' }), MON_0510, TZ_WIB).stateJson;
sHifz = Core.dispatch(sHifz, JSON.stringify({ type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] }), MON_0510, TZ_WIB).stateJson;
sHifz = Core.dispatch(sHifz, JSON.stringify({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'prayer_5' }), MON_0510, TZ_WIB).stateJson;
sHifz = Core.dispatch(sHifz, JSON.stringify({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'rawatib' }), MON_0510, TZ_WIB).stateJson;
states.push(['hifz_idle', sHifz, MON_0510]);

const sRunning = Core.dispatch(sHifz, JSON.stringify({ type: 'START_TIMER' }), MON_0510, TZ_WIB).stateJson;
states.push(['hifz_running', sRunning, MON_0510]);
states.push(['hifz_gate', sRunning, MON_2130]);

const requiredHomeKeys = [
  'lang', 'timeFormat', 'dateStr', 'isHifzActive', 'onboardingRequired',
  'prayerChip', 'badge', 'title', 'stepperBars', 'timer',
  'stepperCard', 'prescriptionCard', 'logBox', 'footer', 'undo',
  'navMeta', 'lockScreen', 'nextTransitionMs', 'stepTotalSecs'
];
const requiredTimerKeys = [
  'label', 'labelVisible', 'displayText', 'isExpired', 'targetSecs', 'overrunSecs',
  'hasResettableTimer', 'resetLabel', 'isPrimaryHifzActive'
];
const requiredFooterKeys = [
  'mode', 'previewNav', 'primaryPrevButton', 'primaryButton', 'primaryNextButton',
  'dawnChoiceGroup', 'gateActionGroup'
];

for (const [label, stJson, nowMs] of states) {
  const home = Core.selectHomeViewModel(stJson, JSON.stringify({ hasAndroidBridge: true }), nowMs, TZ_WIB);
  for (const k of requiredHomeKeys) {
    assert.ok(Object.prototype.hasOwnProperty.call(home, k), `[${label}] homeVm missing key "${k}"`);
  }
  for (const k of requiredTimerKeys) {
    assert.ok(Object.prototype.hasOwnProperty.call(home.timer, k), `[${label}] homeVm.timer missing key "${k}"`);
  }
  for (const k of requiredFooterKeys) {
    assert.ok(Object.prototype.hasOwnProperty.call(home.footer, k), `[${label}] homeVm.footer missing key "${k}"`);
  }
  if (Object.prototype.hasOwnProperty.call(home, 'continuousProgress') && home.continuousProgress !== null) {
    assert.strictEqual(typeof home.continuousProgress, 'object', `[${label}] homeVm.continuousProgress must be object`);
  }

  const sched = Core.selectScheduleViewModel(stJson, 1, 'all', nowMs, TZ_WIB);
  for (const k of ['cards', 'topLane', 'midLane', 'bottomLane', 'sleepZones', 'filters', 'profile', 'hasThreeLanes']) {
    assert.ok(Object.prototype.hasOwnProperty.call(sched, k), `[${label}] scheduleVm missing key "${k}"`);
  }

  const hifz = Core.selectHifzViewModel(stJson, 'sabqi', nowMs, TZ_WIB);
  for (const k of ['hifzEnabled', 'phase', 'sabaqTitle', 'sabaqSummary', 'manzilSummary', 'frontier', 'controls', 'corpus', 'manzil']) {
    assert.ok(Object.prototype.hasOwnProperty.call(hifz, k), `[${label}] hifzVm missing key "${k}"`);
  }

  const ibadah = Core.selectIbadahTodayViewModel(stJson, nowMs, TZ_WIB);
  for (const k of ['anyEnabled', 'presets', 'prayers', 'sunnah']) {
    assert.ok(Object.prototype.hasOwnProperty.call(ibadah, k), `[${label}] ibadahTodayVm missing key "${k}"`);
  }

  const sys = Core.selectSystemViewModel(stJson, nowMs, TZ_WIB);
  for (const k of ['lang', 'timeFormat', 'themePreference', 'tapFeedbackMode', 'advanced', 'prayer', 'headings', 'timerAlarmEnabled']) {
    assert.ok(Object.prototype.hasOwnProperty.call(sys, k), `[${label}] systemVm missing key "${k}"`);
  }
}

console.log(`native_action_contract_test: ${dispatchedTypes.length} Kotlin dispatches & ${states.length} ViewModel contracts PASSED.`);
