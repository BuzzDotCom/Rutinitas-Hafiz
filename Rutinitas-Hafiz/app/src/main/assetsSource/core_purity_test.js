#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const corePath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(__dirname, '..', 'assets', 'core.js');

if (!fs.existsSync(corePath)) {
  console.error(`Missing core bundle at ${corePath}. Run "npm run build:core" first.`);
  process.exit(1);
}

const coreCode = fs.readFileSync(corePath, 'utf8');

// Static sanity check: DOM-only helpers must not leak into core.js
const forbiddenSnippets = [
  'applyStaticDomTranslations',
  'document.querySelectorAll',
  'document.getElementById',
  'window.localStorage',
  'window.indexedDB',
  'toLocaleString',
  'Intl.'
];
for (const snippet of forbiddenSnippets) {
  assert.strictEqual(
    coreCode.includes(snippet),
    false,
    `core.js must not contain DOM snippet: ${snippet}`
  );
}

// Create a strict QuickJS-like VM context with ZERO browser/Node globals
const sandbox = {
  console,
  Math,
  JSON,
  Number,
  String,
  Boolean,
  Array,
  Object,
  RegExp,
  Date,
  Error,
  TypeError,
  RangeError,
  SyntaxError,
  Set,
  Map,
  WeakSet,
  WeakMap,
  Promise,
  Uint8Array,
  Int32Array,
  ArrayBuffer,
  DataView,
  Symbol,
  Proxy,
  Reflect,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  encodeURIComponent,
  decodeURIComponent,
  encodeURI,
  decodeURI,
  // Explicitly shadow JS engine built-in Intl so QuickJS-without-Intl purity is enforced
  Intl: undefined
};
sandbox.globalThis = sandbox;

const ctx = vm.createContext(sandbox);

// Double-check forbidden globals are strictly undefined inside the VM
const forbiddenGlobals = [
  'window', 'document', 'localStorage', 'indexedDB', 'fetch',
  'Worker', 'Blob', 'URL', 'FileReader', 'TextEncoder',
  'crypto', 'Intl', 'navigator'
];
for (const name of forbiddenGlobals) {
  const typeStr = vm.runInContext(`typeof ${name}`, ctx);
  assert.strictEqual(typeStr, 'undefined', `Global "${name}" must be undefined in pure VM sandbox`);
}

vm.runInContext(coreCode, ctx, { filename: 'core.js' });
const Core = ctx.RutinitasCore;
assert.ok(Core && typeof Core === 'object', 'globalThis.RutinitasCore must be exposed');
assert.strictEqual(Core.STORAGE_KEY, 'rutin_hifz_state_v10');
assert.strictEqual(Core.SCHEMA_VERSION, 10);

function assertJsonRoundTrip(label, value) {
  assert.doesNotThrow(() => JSON.stringify(value), `${label} must be JSON-serializable`);
  return JSON.parse(JSON.stringify(value));
}

// Fixed timestamps in WIB (UTC+7 => tzOffsetMins = +420)
// 2026-11-16 is a Monday
const TZ_WIB = 420;
const MON_0500_WIB = Date.parse('2026-11-16T05:00:00+07:00');
const MON_0510_WIB = Date.parse('2026-11-16T05:10:00+07:00');
const MON_2130_WIB = Date.parse('2026-11-16T21:30:00+07:00');
const TUE_0500_WIB = Date.parse('2026-11-17T05:00:00+07:00');

// Also test a timestamp where UTC date differs from WIB date (2026-11-16 01:00 WIB = 2026-11-15 18:00 UTC)
const MON_0100_WIB = Date.parse('2026-11-16T01:00:00+07:00');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

test('createDefaultState + hydrateState respect explicit tzOffsetMins', () => {
  const sJson = Core.createDefaultState(MON_0100_WIB, TZ_WIB);
  const s = JSON.parse(sJson);
  assert.strictEqual(s.completedDate, '2026-11-16', 'Must use WIB local date, not UTC date 2026-11-15');
  assert.strictEqual(s.schemaVersion, 10);

  const hydratedJson = Core.hydrateState(sJson, MON_0100_WIB, TZ_WIB);
  const hydrated = JSON.parse(hydratedJson);
  assert.strictEqual(hydrated.completedDate, '2026-11-16');

  // Verify same instant in UTC yields 2026-11-15
  const sUtc = JSON.parse(Core.createDefaultState(MON_0100_WIB, 0));
  assert.strictEqual(sUtc.completedDate, '2026-11-15');
});

test('bootRollover advances date cleanly across midnight in WIB', () => {
  const s0 = Core.createDefaultState(MON_0500_WIB, TZ_WIB);
  const sameDay = Core.bootRollover(s0, MON_2130_WIB, TZ_WIB);
  assert.strictEqual(sameDay.rolledOver, false);

  const nextDay = Core.bootRollover(s0, TUE_0500_WIB, TZ_WIB);
  assert.strictEqual(nextDay.rolledOver, true);
  assert.strictEqual(JSON.parse(nextDay.stateJson).completedDate, '2026-11-17');
});

test('TOGGLE_HIFZ_MODE, START_TIMER, DAWN_STEP_PASS, GATE_DECISION, UNDO lifecycle', () => {
  let stateJson = Core.createDefaultState(MON_0500_WIB, TZ_WIB);

  // Switch Reading -> Hifz mode
  let r = Core.dispatch(stateJson, JSON.stringify({ type: 'TOGGLE_HIFZ_MODE' }), MON_0500_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(JSON.parse(r.stateJson).hifzEnabled, true);
  stateJson = r.stateJson;

  // Give prior Juz so Manzil has content
  r = Core.dispatch(stateJson, JSON.stringify({ type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] }), MON_0500_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  stateJson = r.stateJson;

  // START_TIMER on Fajr Hifz
  r = Core.dispatch(stateJson, JSON.stringify({ type: 'START_TIMER' }), MON_0500_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  stateJson = r.stateJson;

  const homeRunning = assertJsonRoundTrip('selectHomeViewModel(running)', Core.selectHomeViewModel(stateJson, '{}', MON_0500_WIB, TZ_WIB));
  assert.strictEqual(homeRunning.isRunningFlex, true);
  assert.strictEqual(typeof homeRunning.timerEndsAtMs, 'number');
  assert.strictEqual(typeof homeRunning.windowEndsAtMs, 'number');
  assert.strictEqual(typeof homeRunning.nextTransitionMs, 'number');
  assert.strictEqual(typeof homeRunning.stepTotalSecs, 'number');
  assert.ok(homeRunning.timerEndsAtMs > MON_0500_WIB);
  assert.ok(homeRunning.nextTransitionMs > MON_0500_WIB);
  assert.strictEqual(homeRunning.footer.mode, 'dawn_choice');
  assert.strictEqual(homeRunning.undo.visible, true);

  // DAWN_STEP_PASS (step 0 -> step 1)
  r = Core.dispatch(stateJson, JSON.stringify({ type: 'DAWN_STEP_PASS' }), MON_0510_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  stateJson = r.stateJson;
  assert.strictEqual(JSON.parse(stateJson).primarySubStep, 1);
  assert.strictEqual(JSON.parse(stateJson).manzilDawnPassedToday, true);

  // UNDO (back to step 0)
  r = Core.dispatch(stateJson, JSON.stringify({ type: 'UNDO' }), MON_0510_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  stateJson = r.stateJson;
  assert.strictEqual(JSON.parse(stateJson).primarySubStep, 0);

  // Pass Manzil, start Sabqi, pass Sabqi
  stateJson = Core.dispatch(stateJson, JSON.stringify({ type: 'DAWN_STEP_PASS' }), MON_0510_WIB, TZ_WIB).stateJson;
  stateJson = Core.dispatch(stateJson, JSON.stringify({ type: 'START_TIMER' }), MON_0510_WIB, TZ_WIB).stateJson;
  stateJson = Core.dispatch(stateJson, JSON.stringify({ type: 'DAWN_STEP_PASS' }), MON_0510_WIB, TZ_WIB).stateJson;
  assert.strictEqual(JSON.parse(stateJson).primarySubStep, 2);

  // GATE_DECISION passed at 21:30 WIB
  const preGateUnits = JSON.parse(stateJson).memorizedUnits.length;
  r = Core.dispatch(stateJson, JSON.stringify({ type: 'GATE_DECISION', decisionType: 'passed' }), MON_2130_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  stateJson = r.stateJson;
  const postGateState = JSON.parse(stateJson);
  assert.strictEqual(postGateState.gateResultToday, 'passed');
  assert.ok(postGateState.memorizedUnits.length > preGateUnits);

  // UNDO gate decision
  r = Core.dispatch(stateJson, JSON.stringify({ type: 'UNDO' }), MON_2130_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  stateJson = r.stateJson;
  assert.strictEqual(JSON.parse(stateJson).gateResultToday, null);
});

test('SET_PRAYER_QUALITY + STEP_RAWATIB_LOG + Ibadah view-models', () => {
  let stateJson = Core.createDefaultState(MON_0500_WIB, TZ_WIB);
  stateJson = Core.dispatch(stateJson, JSON.stringify({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'prayer_5' }), MON_0500_WIB, TZ_WIB).stateJson;
  stateJson = Core.dispatch(stateJson, JSON.stringify({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'rawatib' }), MON_0500_WIB, TZ_WIB).stateJson;
  stateJson = Core.dispatch(stateJson, JSON.stringify({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'puasa_senin_kamis' }), MON_0500_WIB, TZ_WIB).stateJson;

  let r = Core.dispatch(stateJson, JSON.stringify({ type: 'SET_PRAYER_QUALITY', prayerKey: 'subuh', quality: 'j' }), MON_0500_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  stateJson = r.stateJson;

  r = Core.dispatch(stateJson, JSON.stringify({ type: 'STEP_RAWATIB_LOG', delta: 3 }), MON_0500_WIB, TZ_WIB);
  assert.strictEqual(r.changed, true);
  stateJson = r.stateJson;
  assert.strictEqual(JSON.parse(stateJson).ibadahLogs['2026-11-16'].r, 3);

  const todayVm = assertJsonRoundTrip('selectIbadahTodayViewModel', Core.selectIbadahTodayViewModel(stateJson, MON_0500_WIB, TZ_WIB));
  assert.strictEqual(todayVm.anyEnabled, true);
  assert.strictEqual(todayVm.prayers.length, 5);
  assert.strictEqual(todayVm.prayers[0].currentQuality, 'j');

  const stats30 = assertJsonRoundTrip('selectIbadahStatsViewModel(30d)', Core.selectIbadahStatsViewModel(stateJson, '30d', MON_0500_WIB, TZ_WIB));
  assert.strictEqual(stats30.days30.length, 30);

  const stats12 = assertJsonRoundTrip('selectIbadahStatsViewModel(12m)', Core.selectIbadahStatsViewModel(stateJson, '12m', MON_0500_WIB, TZ_WIB));
  assert.strictEqual(stats12.months12.length, 12);

  // Schedule VM has 3 lanes + 8 rawatib pips + Monday fasting band
  const schedVm = assertJsonRoundTrip('selectScheduleViewModel', Core.selectScheduleViewModel(stateJson, 1, 'all', MON_0500_WIB, TZ_WIB));
  assert.strictEqual(schedVm.hasThreeLanes, true);
  assert.strictEqual(schedVm.rawatibPips.length, 8);
  assert.ok(schedVm.rawatibPips[0].done && schedVm.rawatibPips[2].done && !schedVm.rawatibPips[3].done);
  assert.ok(schedVm.fastingBand && schedVm.fastingBand.startMins < schedVm.fastingBand.endMins);
  assert.ok(Array.isArray(schedVm.sleepZones) && schedVm.sleepZones.length >= 1);
  assert.ok(Array.isArray(schedVm.cards) && schedVm.cards.length > 0);
  assert.ok(schedVm.profile && schedVm.profile.activeId === 'profile_1');
});

test('selectHifzViewModel, selectSystemViewModel, selectQuranTargetHighlight, computePrayerTimes, t, getHelpBooks', () => {
  let stateJson = Core.createDefaultState(MON_0500_WIB, TZ_WIB);
  stateJson = Core.dispatch(stateJson, JSON.stringify({ type: 'TOGGLE_HIFZ_MODE' }), MON_0500_WIB, TZ_WIB).stateJson;
  stateJson = Core.dispatch(stateJson, JSON.stringify({ type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] }), MON_0500_WIB, TZ_WIB).stateJson;

  const hifzSabqi = assertJsonRoundTrip('selectHifzViewModel(sabqi)', Core.selectHifzViewModel(stateJson, 'sabqi', MON_0500_WIB, TZ_WIB));
  assert.strictEqual(hifzSabqi.hifzEnabled, true);
  assert.strictEqual(hifzSabqi.phase, 'low');

  const hifzManzil = assertJsonRoundTrip('selectHifzViewModel(manzil)', Core.selectHifzViewModel(stateJson, 'manzil', MON_0500_WIB, TZ_WIB));
  assert.ok(hifzManzil.corpus.manzilList.length > 0);

  const sysVm = assertJsonRoundTrip('selectSystemViewModel', Core.selectSystemViewModel(stateJson, MON_0500_WIB, TZ_WIB));
  assert.ok(sysVm.advanced && sysVm.prayer && sysVm.headings);

  const hl = assertJsonRoundTrip('selectQuranTargetHighlight', Core.selectQuranTargetHighlight(stateJson, '{}', MON_0500_WIB, TZ_WIB));
  assert.ok(typeof hl.targetPage === 'number' && hl.targetPage >= 1 && hl.targetPage <= 604);
  assert.ok(Array.isArray(hl.spans) && Array.isArray(hl.otherSpans));

  const pt = assertJsonRoundTrip('computePrayerTimes', Core.computePrayerTimes(stateJson, MON_0500_WIB, TZ_WIB));
  assert.ok(pt.subuh && pt.dzuhur && pt.ashar && pt.maghrib && pt.isya);

  assert.strictEqual(Core.t('en', 'app.title'), 'Hafiz Routine');
  assert.strictEqual(Core.t('id', 'app.title'), 'Rutinitas Hafiz');
  assert.strictEqual(Core.t('id', 'home.start'), 'MULAI');
  assert.strictEqual(Core.t('en', 'home.start'), 'START');

  const booksId = assertJsonRoundTrip('getHelpBooks(id)', Core.getHelpBooks('id'));
  const booksEn = assertJsonRoundTrip('getHelpBooks(en)', Core.getHelpBooks('en'));
  assert.strictEqual(booksId.length, 5);
  assert.strictEqual(booksEn.length, 5);
});

test('buildFullBackupEnvelope + verifyAndParseFullBackupEnvelope without TextEncoder/crypto', () => {
  const stateJson = Core.createDefaultState(MON_0500_WIB, TZ_WIB);
  const env = assertJsonRoundTrip(
    'buildFullBackupEnvelope',
    Core.buildFullBackupEnvelope(JSON.stringify({ appState: JSON.parse(stateJson) }), '1.3.2', '2026-11-16T05:00:00.000Z')
  );
  assert.strictEqual(typeof env.json, 'string');
  assert.strictEqual(env.sha256.length, 64);

  const okRes = assertJsonRoundTrip(
    'verifyAndParseFullBackupEnvelope(ok)',
    Core.verifyAndParseFullBackupEnvelope(env.json, 'en')
  );
  assert.strictEqual(okRes.ok, true);
  assert.strictEqual(okRes.stores.appState.schemaVersion, 10);

  const tampered = env.json.replace('"1.3.2"', '"9.9.9"').replace('"subuh":"04:30"', '"subuh":"04:31"');
  const badRes = assertJsonRoundTrip(
    'verifyAndParseFullBackupEnvelope(bad)',
    Core.verifyAndParseFullBackupEnvelope(tampered, 'en')
  );
  assert.strictEqual(badRes.ok, false);
  assert.ok(badRes.errors.length > 0);
});

console.log(`\ncore_purity_test: ${passed} passed, 0 failed.`);
