#!/usr/bin/env node
'use strict';

/**
 * Layer 1: Static + Contract Validator between Jetpack Compose Kotlin UI,
 * CoreEngineClient.java, core-entry.js, reducer.js, and Headless Core ViewModels.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const assetsSourceDir = __dirname;
const corePath = path.resolve(assetsSourceDir, '..', 'assets', 'core.js');
const coreEntryPath = path.join(assetsSourceDir, 'src', 'core-entry.js');
const reducerPath = path.join(assetsSourceDir, 'src', 'state', 'reducer.js');
const ibadahPath = path.join(assetsSourceDir, 'src', 'domain', 'ibadah.js');
const constantsPath = path.join(assetsSourceDir, 'src', 'lib', 'constants.js');
const composeDir = path.resolve(assetsSourceDir, '..', 'java', 'com', 'rutinitas', 'hafiz', 'ui', 'compose');
const coreClientPath = path.resolve(assetsSourceDir, '..', 'java', 'com', 'rutinitas', 'hafiz', 'core', 'CoreEngineClient.java');

assert.ok(fs.existsSync(corePath), `Missing ${corePath}. Run "npm run build:core" first.`);
assert.ok(fs.existsSync(coreEntryPath), `Missing ${coreEntryPath}`);
assert.ok(fs.existsSync(reducerPath), `Missing ${reducerPath}`);
assert.ok(fs.existsSync(ibadahPath), `Missing ${ibadahPath}`);
assert.ok(fs.existsSync(constantsPath), `Missing ${constantsPath}`);
assert.ok(fs.existsSync(composeDir), `Missing ${composeDir}`);
assert.ok(fs.existsSync(coreClientPath), `Missing ${coreClientPath}`);

// 1. Parse canonical reducer action cases
const reducerSrc = fs.readFileSync(reducerPath, 'utf8');
const reducerCases = new Set();
for (const m of reducerSrc.matchAll(/case\s+'([A-Z0-9_]+)'\s*:/g)) {
  reducerCases.add(m[1]);
}
assert.ok(reducerCases.size >= 30, 'Expected >= 30 action cases in reducer.js');

// 2. Parse canonical enum lists from source (prevents hardcoded allowlist drift)
const ibadahSrc = fs.readFileSync(ibadahPath, 'utf8');
const parseStrArrayConst = (src, name) => {
  const m = src.match(new RegExp(`export const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
  assert.ok(m, `Could not parse ${name}`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
};
const IBADAH_PRAYER_KEYS = parseStrArrayConst(ibadahSrc, 'IBADAH_PRAYER_KEYS');
const IBADAH_QUALITY_CODES = parseStrArrayConst(ibadahSrc, 'IBADAH_QUALITY_CODES');
const IBADAH_BOOLEAN_SUNNAH_IDS = parseStrArrayConst(ibadahSrc, 'IBADAH_BOOLEAN_SUNNAH_IDS');
const IBADAH_SUNNAH_IDS = parseStrArrayConst(ibadahSrc, 'IBADAH_SUNNAH_IDS');
const IBADAH_PRESET_IDS = ['prayer_5', ...IBADAH_SUNNAH_IDS];
const rawatibMaxMatch = ibadahSrc.match(/export const IBADAH_RAWATIB_MAX\s*=\s*(\d+)/);
assert.ok(rawatibMaxMatch, 'Could not parse IBADAH_RAWATIB_MAX');
const IBADAH_RAWATIB_MAX = Number(rawatibMaxMatch[1]);

const constantsSrc = fs.readFileSync(constantsPath, 'utf8');
const prayerMethodsBlock = constantsSrc.match(/export const PRAYER_METHODS\s*=\s*\{([\s\S]*?)\};/);
assert.ok(prayerMethodsBlock, 'Could not parse PRAYER_METHODS');
const PRAYER_METHODS = [...prayerMethodsBlock[1].matchAll(/^\s*([a-z]+)\s*:/gm)].map((x) => x[1]);
assert.ok(PRAYER_METHODS.length >= 5, 'Expected >= 5 prayer calculation methods');

// 3. Verify DIRTY_PANELS_BY_ACTION keys in core-entry.js all exist in reducer.js
const coreEntrySrc = fs.readFileSync(coreEntryPath, 'utf8');
const dirtyBlock = coreEntrySrc.match(/const DIRTY_PANELS_BY_ACTION\s*=\s*\{([\s\S]*?)\};/);
assert.ok(dirtyBlock, 'Could not parse DIRTY_PANELS_BY_ACTION');
const validPanels = new Set(['schedule', 'hifz', 'prayer', 'system']);
let dirtyKeyCount = 0;
for (const m of dirtyBlock[1].matchAll(/^\s*([A-Z0-9_]+)\s*:\s*\[([^\]]*)\]/gm)) {
  dirtyKeyCount += 1;
  assert.ok(reducerCases.has(m[1]), `DIRTY_PANELS_BY_ACTION key "${m[1]}" missing in reducer.js`);
  for (const pm of m[2].matchAll(/'([^']+)'/g)) {
    assert.ok(validPanels.has(pm[1]), `Invalid dirty panel "${pm[1]}" for action "${m[1]}"`);
  }
}
assert.ok(dirtyKeyCount >= 15, `Expected >= 15 DIRTY_PANELS_BY_ACTION entries, found ${dirtyKeyCount}`);

// 4. Scan all Kotlin Compose files for action dispatches & enum payloads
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
  assert.ok(
    ['passed', 'sabaq_repeat', 'stopped_done'].includes(m[1]),
    `Invalid GATE_DECISION.decisionType="${m[1]}" in HomeScreen.kt`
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
const sabaqSrc = fs.readFileSync(path.join(assetsSourceDir, 'src', 'domain', 'sabaq-engine.js'), 'utf8');
const SABAQ_MODES = parseStrArrayConst(sabaqSrc, 'SABAQ_MODES');
for (const m of hifzKt.matchAll(/"sabaqMode"\s*,\s*"([^"]+)"/g)) {
  assert.ok(SABAQ_MODES.includes(m[1]), `Invalid UPDATE_SABAQ.sabaqMode="${m[1]}" in HifzScreen.kt`);
}

const sysKt = ktFiles.find((f) => f.name === 'SystemScreen.kt').src;
for (const m of sysKt.matchAll(/"SET_THEME"[\s\S]{0,80}?"themePreference"\s*,\s*"([^"]+)"/g)) {
  assert.ok(['system', 'light', 'dark'].includes(m[1]), `Invalid SET_THEME="${m[1]}"`);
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
  for (const m of file.src.matchAll(/"UPDATE_PRAYER"[\s\S]{0,120}?"gpsMethod"\s*,\s*"([^"]+)"/g)) {
    assert.ok(PRAYER_METHODS.includes(m[1]), `Invalid UPDATE_PRAYER.gpsMethod="${m[1]}" in ${file.name}`);
  }
  for (const m of file.src.matchAll(/"TOGGLE_IBADAH_PRESET"[\s\S]{0,100}?"presetId"\s*,\s*"([^"]+)"/g)) {
    assert.ok(IBADAH_PRESET_IDS.includes(m[1]), `Invalid TOGGLE_IBADAH_PRESET.presetId="${m[1]}" in ${file.name}`);
  }
  for (const m of file.src.matchAll(/"SET_PRAYER_QUALITY"[\s\S]{0,140}?"prayerKey"\s*,\s*"([^"]+)"/g)) {
    assert.ok(IBADAH_PRAYER_KEYS.includes(m[1]), `Invalid SET_PRAYER_QUALITY.prayerKey="${m[1]}" in ${file.name}`);
  }
  for (const m of file.src.matchAll(/"SET_PRAYER_QUALITY"[\s\S]{0,180}?"quality"\s*,\s*"([^"]+)"/g)) {
    assert.ok(IBADAH_QUALITY_CODES.includes(m[1]), `Invalid SET_PRAYER_QUALITY.quality="${m[1]}" in ${file.name}`);
  }
  for (const m of file.src.matchAll(/"TOGGLE_SUNNAH_LOG"[\s\S]{0,140}?"sunnahId"\s*,\s*"([^"]+)"/g)) {
    assert.ok(IBADAH_BOOLEAN_SUNNAH_IDS.includes(m[1]), `Invalid TOGGLE_SUNNAH_LOG.sunnahId="${m[1]}" in ${file.name}`);
  }
}

// 5. Verify ScheduleScreen Rawatib stepper buttons explicitly override contentPadding so glyphs never ellipsize
const schedKt = ktFiles.find((f) => f.name === 'ScheduleScreen.kt').src;
const rawatibStart = schedKt.indexOf('if (kind == "ibadah_rawatib")');
assert.ok(rawatibStart >= 0, 'Missing ibadah_rawatib branch in ScheduleScreen.kt');
const rawatibEnd = schedKt.indexOf('} else {', rawatibStart);
const rawatibSection = schedKt.slice(rawatibStart, rawatibEnd > rawatibStart ? rawatibEnd : rawatibStart + 2000);
assert.ok(
  rawatibSection.includes('text = "−"') && rawatibSection.includes('text = "+"'),
  'ScheduleScreen Rawatib section must render minus and plus buttons'
);
assert.strictEqual(
  (rawatibSection.match(/contentPadding\s*=\s*PaddingValues\(0\.dp\)/g) || []).length,
  2,
  'ScheduleScreen Rawatib +/- buttons must set contentPadding = PaddingValues(0.dp) to prevent ellipsis truncation'
);

// 5b. Verify QuranWebViewPane.kt storage keys match src/state/constants.js exactly
const quranPaneKt = ktFiles.find((f) => f.name === 'QuranWebViewPane.kt').src;
const stateConstSrc = fs.readFileSync(path.join(assetsSourceDir, 'src', 'state', 'constants.js'), 'utf8');
const quranPrefsKeyMatch = stateConstSrc.match(/export const QURAN_PREFS_KEY\s*=\s*'([^']+)'/);
const storageKeyMatch = stateConstSrc.match(/export const STORAGE_KEY\s*=\s*'([^']+)'/);
assert.ok(quranPrefsKeyMatch && storageKeyMatch, 'Missing QURAN_PREFS_KEY or STORAGE_KEY in state/constants.js');
assert.ok(
  quranPaneKt.includes(`QURAN_PREFS_STORAGE_KEY = "${quranPrefsKeyMatch[1]}"`),
  `QuranWebViewPane.kt QURAN_PREFS_STORAGE_KEY must match "${quranPrefsKeyMatch[1]}"`
);
assert.ok(
  quranPaneKt.includes(`APP_STATE_STORAGE_KEY = "${storageKeyMatch[1]}"`),
  `QuranWebViewPane.kt APP_STATE_STORAGE_KEY must match "${storageKeyMatch[1]}"`
);

// 6. Verify core.js loads cleanly in QuickJS-like sandbox & exposes every method called by CoreEngineClient.java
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

const coreClientSrc = fs.readFileSync(coreClientPath, 'utf8');
const bridgeMethods = new Set([...coreClientSrc.matchAll(/RutinitasCore\.([A-Za-z0-9_]+)/g)].map((m) => m[1]));
assert.ok(bridgeMethods.size >= 14, `Expected >= 14 RutinitasCore bridge methods, found ${bridgeMethods.size}`);
for (const fnName of bridgeMethods) {
  assert.strictEqual(
    typeof Core[fnName],
    'function',
    `CoreEngineClient.java calls RutinitasCore.${fnName}() which is not exported as a function`
  );
}

// 7. Validate all 6 ViewModels + Quran highlight + HelpBooks across 10 diverse states
const TZ_WIB = 420;
const MON_0510 = Date.parse('2026-11-16T05:10:00+07:00');
const MON_1820 = Date.parse('2026-11-16T18:20:00+07:00');
const MON_2130 = Date.parse('2026-11-16T21:30:00+07:00');
const SUN_0510 = Date.parse('2026-11-22T05:10:00+07:00');

const dispatchSeq = (baseJson, nowMs, actions) => {
  let s = baseJson;
  for (const a of actions) {
    s = Core.dispatch(s, JSON.stringify(a), nowMs, TZ_WIB).stateJson;
  }
  return s;
};

const sDefault = Core.createDefaultState(MON_0510, TZ_WIB);
const sEn24h = dispatchSeq(sDefault, MON_0510, [
  { type: 'SET_LANGUAGE', language: 'en' },
  { type: 'SET_TIME_FORMAT', timeFormat: '24h' },
  { type: 'SET_THEME', themePreference: 'dark' }
]);
const sHifzIdle = dispatchSeq(sDefault, MON_0510, [
  { type: 'TOGGLE_HIFZ_MODE' },
  { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] },
  { type: 'TOGGLE_IBADAH_PRESET', presetId: 'prayer_5' },
  { type: 'TOGGLE_IBADAH_PRESET', presetId: 'rawatib' }
]);
const sHifzManzil = dispatchSeq(sHifzIdle, MON_0510, [{ type: 'START_TIMER' }]);
const sHifzSabqi = dispatchSeq(sHifzManzil, MON_0510 + 60000, [{ type: 'DAWN_STEP_PASS' }]);
const sHifzSabaq = dispatchSeq(sHifzSabqi, MON_0510 + 120000, [
  { type: 'START_TIMER' },
  { type: 'DAWN_STEP_PASS' }
]);
const sHifzFrozen = dispatchSeq(sHifzIdle, MON_0510, [{ type: 'TOGGLE_FREEZE' }]);
const sHv2Juz = dispatchSeq(sDefault, MON_0510, [
  { type: 'TOGGLE_HIFZ_MODE' },
  { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8] },
  { type: 'UPDATE_MANZIL_SETTINGS', op: 'set_hv_pace', pace: 2 }
]);
const sWorshipAll = dispatchSeq(sDefault, MON_1820, [
  ...IBADAH_PRESET_IDS.map((presetId) => ({ type: 'TOGGLE_IBADAH_PRESET', presetId })),
  { type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'subuh', quality: 'j' },
  { type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', count: 4 },
  { type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-16', sunnahId: 'dhuha' },
  {
    type: 'SAVE_ROUTINE',
    routine: {
      id: 'contract_custom_1',
      title: 'Kajian Ba\'da Maghrib',
      anchor: { type: 'prayer', prayer: 'maghrib', offsetMins: 15 },
      durationMins: 30,
      windowMins: 30,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  }
]);

const states = [
  ['reading_default_id', sDefault, MON_0510],
  ['reading_en_24h', sEn24h, MON_0510],
  ['hifz_lv_idle', sHifzIdle, MON_0510],
  ['hifz_lv_running_manzil', sHifzManzil, MON_0510],
  ['hifz_lv_sabqi', sHifzSabqi, MON_0510 + 60000],
  ['hifz_lv_sabaq', sHifzSabaq, MON_0510 + 120000],
  ['hifz_lv_frozen', sHifzFrozen, MON_0510],
  ['hifz_lv_sunday_audit', sHifzIdle, SUN_0510],
  ['hifz_lv_gate', sHifzManzil, MON_2130],
  ['hifz_hv_8juz_2juz_day', sHv2Juz, MON_1820],
  ['worship_all_presets_custom', sWorshipAll, MON_1820]
];

const assertJsonClean = (label, obj) => {
  const serialized = JSON.stringify(obj, (k, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) {
      throw new Error(`[${label}] non-finite number at key "${k}": ${v}`);
    }
    return v;
  });
  return JSON.parse(serialized);
};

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
  const home = assertJsonClean(`${label}.home`, Core.selectHomeViewModel(stJson, JSON.stringify({ hasAndroidBridge: true }), nowMs, TZ_WIB));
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

  const sched = assertJsonClean(`${label}.sched`, Core.selectScheduleViewModel(stJson, new Date(nowMs).getDay(), 'all', nowMs, TZ_WIB));
  for (const k of ['cards', 'topLane', 'midLane', 'bottomLane', 'sleepZones', 'filters', 'profile', 'hasThreeLanes']) {
    assert.ok(Object.prototype.hasOwnProperty.call(sched, k), `[${label}] scheduleVm missing key "${k}"`);
  }
  if (label === 'worship_all_presets_custom') {
    const rawatibCard = sched.cards.find((c) => c.kind === 'ibadah_rawatib');
    assert.ok(rawatibCard, 'Missing ibadah_rawatib card in scheduleVm');
    assert.strictEqual(rawatibCard.rawatibCount, 4);
    assert.strictEqual(rawatibCard.rawatibMax, IBADAH_RAWATIB_MAX);
  }

  const hifz = assertJsonClean(`${label}.hifz`, Core.selectHifzViewModel(stJson, 'sabqi', nowMs, TZ_WIB));
  for (const k of ['hifzEnabled', 'phase', 'sabaqTitle', 'sabaqSummary', 'manzilSummary', 'frontier', 'controls', 'corpus', 'manzil']) {
    assert.ok(Object.prototype.hasOwnProperty.call(hifz, k), `[${label}] hifzVm missing key "${k}"`);
  }

  const ibadah = assertJsonClean(`${label}.ibadah`, Core.selectIbadahTodayViewModel(stJson, nowMs, TZ_WIB));
  for (const k of ['anyEnabled', 'presets', 'prayers', 'sunnah']) {
    assert.ok(Object.prototype.hasOwnProperty.call(ibadah, k), `[${label}] ibadahTodayVm missing key "${k}"`);
  }

  for (const range of ['30d', '12m']) {
    const stats = assertJsonClean(`${label}.stats.${range}`, Core.selectIbadahStatsViewModel(stJson, range, nowMs, TZ_WIB));
    for (const k of ['lang', 'rangeMode', 'summary', 'summaryMetaText', 'legend', 'weekdays', 'days30', 'months12', 'byPrayer', 'sunnahStats']) {
      assert.ok(Object.prototype.hasOwnProperty.call(stats, k), `[${label}] ibadahStatsVm(${range}) missing key "${k}"`);
    }
  }

  const sys = assertJsonClean(`${label}.sys`, Core.selectSystemViewModel(stJson, nowMs, TZ_WIB));
  for (const k of ['lang', 'timeFormat', 'themePreference', 'tapFeedbackMode', 'advanced', 'prayer', 'headings', 'timerAlarmEnabled']) {
    assert.ok(Object.prototype.hasOwnProperty.call(sys, k), `[${label}] systemVm missing key "${k}"`);
  }

  const quranHl = assertJsonClean(`${label}.quran`, Core.selectQuranTargetHighlight(stJson, '{}', nowMs, TZ_WIB));
  assert.ok(quranHl && typeof quranHl === 'object', `[${label}] selectQuranTargetHighlight must return object`);
}

for (const lang of ['id', 'en']) {
  const books = assertJsonClean(`helpBooks.${lang}`, Core.getHelpBooks(lang));
  assert.ok(Array.isArray(books) && books.length > 0, `getHelpBooks(${lang}) must be non-empty array`);
}

console.log(`native_action_contract_test: ${dispatchedTypes.length} Kotlin dispatches, ${bridgeMethods.size} bridge methods, ${dirtyKeyCount} dirty-panel entries & ${states.length} ViewModel contracts PASSED.`);
