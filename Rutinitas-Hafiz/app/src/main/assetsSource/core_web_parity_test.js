#!/usr/bin/env node
'use strict';

/**
 * Layer 2: Differential Functional Parity Test (Headless QuickJS Core vs Web Bundle Engine).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const assetsSourceDir = __dirname;
const corePath = path.resolve(assetsSourceDir, '..', 'assets', 'core.js');
const htmlPath = path.resolve(assetsSourceDir, '..', 'assets', 'Rutinitas.html');

assert.ok(fs.existsSync(corePath), `Missing ${corePath}. Run "npm run build:core" first.`);
assert.ok(fs.existsSync(htmlPath), `Missing ${htmlPath}. Run "npm run build" first.`);

const coreSandbox = {
  console, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Date, Error,
  TypeError, RangeError, SyntaxError, Set, Map, WeakSet, WeakMap, Promise,
  Uint8Array, Int32Array, ArrayBuffer, DataView, Symbol, Proxy, Reflect,
  parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, encodeURI, decodeURI,
  Intl: undefined
};
coreSandbox.globalThis = coreSandbox;
const coreCtx = vm.createContext(coreSandbox);
vm.runInContext(fs.readFileSync(corePath, 'utf8'), coreCtx, { filename: 'core.js' });
const Core = coreCtx.RutinitasCore;
assert.ok(Core && typeof Core.dispatch === 'function', 'RutinitasCore missing');

function createWebEngineHarness(fixedNowMs) {
  let nowMs = fixedNowMs;
  const RealDate = Date;
  class MockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    static now() { return nowMs; }
  }
  const storage = new Map();
  const makeStubEl = (id = '') => {
    const clsSet = new Set();
    const attrs = {};
    return {
      id,
      tagName: 'DIV',
      value: '',
      textContent: '',
      innerHTML: '',
      disabled: false,
      checked: false,
      style: { setProperty() {}, removeProperty() {} },
      dataset: {},
      options: [],
      children: [],
      childNodes: [],
      parentNode: null,
      parentElement: null,
      classList: {
        add(...cs) { cs.forEach((c) => clsSet.add(c)); },
        remove(...cs) { cs.forEach((c) => clsSet.delete(c)); },
        toggle(c, force) {
          if (force === true) { clsSet.add(c); return true; }
          if (force === false) { clsSet.delete(c); return false; }
          if (clsSet.has(c)) { clsSet.delete(c); return false; }
          clsSet.add(c); return true;
        },
        contains(c) { return clsSet.has(c); }
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      removeAttribute(k) { delete attrs[k]; },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return true; },
      appendChild(ch) { this.children.push(ch); return ch; },
      removeChild(ch) { return ch; },
      insertBefore(ch) { this.children.push(ch); return ch; },
      replaceChildren(...cs) { this.children = cs; },
      querySelector() { return makeStubEl(); },
      querySelectorAll() { return []; },
      closest() { return null; },
      contains() { return false; },
      getBoundingClientRect() { return { top: 0, left: 0, right: 360, bottom: 48, width: 360, height: 48 }; },
      focus() {},
      blur() {},
      click() {}
    };
  };
  const byId = new Map();
  const docEl = makeStubEl('html');
  const bodyEl = makeStubEl('body');
  const docMock = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: docEl,
    body: bodyEl,
    getElementById(id) {
      if (!byId.has(id)) byId.set(id, makeStubEl(id));
      return byId.get(id);
    },
    querySelector() { return makeStubEl(); },
    querySelectorAll() { return []; },
    createElement(tag) { const el = makeStubEl(); el.tagName = String(tag).toUpperCase(); return el; },
    createDocumentFragment() { return makeStubEl('#FRAG'); },
    createTextNode(txt) { const el = makeStubEl('#TEXT'); el.textContent = String(txt); return el; },
    addEventListener() {},
    removeEventListener() {}
  };
  const winMock = {
    innerWidth: 412,
    innerHeight: 915,
    location: { search: '', href: 'https://appassets.androidplatform.net/assets/Rutinitas.html' },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    scrollTo() {},
    URL
  };
  const sandbox = {
    window: winMock,
    document: docMock,
    navigator: { language: 'id-ID', userAgent: 'node-parity' },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    location: winMock.location,
    Date: MockDate,
    console, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error,
    TypeError, RangeError, SyntaxError, Set, Map, WeakSet, WeakMap, Promise,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent,
    Event: function Ev(t) { this.type = t; },
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {}
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  winMock.document = docMock;
  winMock.localStorage = sandbox.localStorage;

  const html = fs.readFileSync(htmlPath, 'utf8');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Missing <script> in Rutinitas.html');
  vm.runInContext(scriptMatch[1], vm.createContext(sandbox));
  const engine = sandbox.__ROUTINE_ENGINE__;
  assert.ok(engine, 'Missing __ROUTINE_ENGINE__ in web bundle');
  return {
    engine,
    setNowMs(ms) { nowMs = ms; }
  };
}

function localTzMins(ms) {
  return -new Date(ms).getTimezoneOffset();
}

const CANONICAL_STATE_FIELDS = [
  'schemaVersion', 'hifzEnabled', 'language', 'languageSelected', 'timeFormat', 'themePreference',
  'tapFeedbackMode', 'timerAlarmEnabled', 'completedDate', 'phaseDay', 'primarySubStep', 'sabaqMode',
  'sabaqFrozen', 'sabaqManualFrozen', 'manzilFailedToday', 'sabqiFailedToday',
  'manzilDawnPassedToday', 'manzilMaghribPassedToday', 'sabqiDawnPassedToday',
  'gateResultToday', 'completedBlocksToday', 'priorJuzList', 'memorizedUnits',
  'manzilCursor', 'lvMaghribEnabled', 'lvPace', 'HighVolumeMaghribOn',
  'prayerSource', 'gpsMethod', 'subuhOffsetMins',
  'autoSubstepDurations', 'manzilMins', 'sabqiMins', 'sabaqMins',
  'hifzWindowAuto', 'hifzWindowMins', 'readingDurationMins',
  'ibadahPresets', 'ibadahLogs', 'activeRoutineProfileId'
];

function assertStateParity(label, coreStateJson, webState) {
  const coreState = JSON.parse(coreStateJson);
  const webNorm = JSON.parse(JSON.stringify(webState));
  for (const field of CANONICAL_STATE_FIELDS) {
    assert.deepStrictEqual(
      coreState[field],
      webNorm[field],
      `State parity mismatch on "${field}" at step [${label}]`
    );
  }
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

const DAY0_0510 = Date.parse('2026-11-16T05:10:00+07:00');
const DAY0_1830 = Date.parse('2026-11-16T18:30:00+07:00');
const DAY0_2130 = Date.parse('2026-11-16T21:30:00+07:00');
const DAY1_0510 = Date.parse('2026-11-17T05:10:00+07:00');

test('Parity 1: Reading Mode lifecycle + Timer + Undo + Rollover', () => {
  const web = createWebEngineHarness(DAY0_0510);
  let coreJson = Core.createDefaultState(DAY0_0510, localTzMins(DAY0_0510));
  assertStateParity('init', coreJson, web.engine.getState());

  const runAction = (label, nowMs, action) => {
    web.setNowMs(nowMs);
    const webAction = { ...action, now: new Date(nowMs) };
    if (action.type === 'START_TIMER') webAction.startedAtMs = nowMs;
    web.engine.dispatch(webAction);
    const res = Core.dispatch(coreJson, JSON.stringify(action), nowMs, localTzMins(nowMs));
    coreJson = res.stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  runAction('start_reading', DAY0_0510, { type: 'START_TIMER' });
  runAction('complete_reading', DAY0_0510 + 120000, { type: 'COMPLETE_BLOCK' });
  runAction('undo_reading', DAY0_0510 + 125000, { type: 'UNDO' });
  runAction('complete_reading_again', DAY0_0510 + 130000, { type: 'COMPLETE_BLOCK' });

  web.setNowMs(DAY1_0510);
  web.engine.syncTime(new Date(DAY1_0510));
  coreJson = Core.bootRollover(coreJson, DAY1_0510, localTzMins(DAY1_0510)).stateJson;
  assertStateParity('rollover_day1', coreJson, web.engine.getState());
});

test('Parity 2: Full Hifz Dawn (Manzil -> Sabqi -> Sabaq) + Gate passed/repeat + HV 2-juz/day', () => {
  const web = createWebEngineHarness(DAY0_0510);
  let coreJson = Core.createDefaultState(DAY0_0510, localTzMins(DAY0_0510));

  const runAction = (label, nowMs, action) => {
    web.setNowMs(nowMs);
    const webAction = { ...action, now: new Date(nowMs) };
    if (action.type === 'START_TIMER') webAction.startedAtMs = nowMs;
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), nowMs, localTzMins(nowMs)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());

    const webSel = web.engine.getSelection(new Date(nowMs));
    const coreHome = Core.selectHomeViewModel(coreJson, '{}', nowMs, localTzMins(nowMs));
    const expectedRunningFlex = Boolean(
      webSel.status === 'ACTIVE'
      && webSel.block
      && webSel.block.id !== 'sleep_block'
      && (webSel.block.isPrimaryHifz || webSel.block.startGated)
      && webSel.timerRunning
    );
    assert.strictEqual(coreHome.isHifzActive, Boolean(web.engine.getState().hifzEnabled), `[${label}] isHifzActive mismatch`);
    assert.strictEqual(coreHome.isRunningFlex, expectedRunningFlex, `[${label}] isRunningFlex mismatch`);
  };

  runAction('toggle_hifz', DAY0_0510, { type: 'TOGGLE_HIFZ_MODE' });
  runAction('set_prior_juz_30', DAY0_0510, { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] });
  runAction('start_manzil', DAY0_0510, { type: 'START_TIMER' });
  runAction('pass_manzil', DAY0_0510 + 60000, { type: 'DAWN_STEP_PASS' });
  runAction('start_sabqi', DAY0_0510 + 65000, { type: 'START_TIMER' });
  runAction('pass_sabqi', DAY0_0510 + 125000, { type: 'DAWN_STEP_PASS' });
  runAction('start_sabaq', DAY0_0510 + 130000, { type: 'START_TIMER' });
  runAction('complete_sabaq', DAY0_0510 + 190000, { type: 'COMPLETE_BLOCK' });
  runAction('gate_passed', DAY0_2130, { type: 'GATE_DECISION', decisionType: 'passed' });
  runAction('undo_gate', DAY0_2130 + 5000, { type: 'UNDO' });
  runAction('gate_repeat', DAY0_2130 + 10000, { type: 'GATE_DECISION', decisionType: 'sabaq_repeat' });

  runAction('hv_8_juz', DAY1_0510, { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8] });
  runAction('hv_2_juz', DAY1_0510, { type: 'UPDATE_MANZIL_SETTINGS', op: 'set_hv_pace', pace: 2 });
  assert.strictEqual(JSON.parse(coreJson).HighVolumeMaghribOn, true);
  assert.strictEqual(web.engine.getState().HighVolumeMaghribOn, true);
});

test('Parity 3: Ibadah Presets/Quality/Rawatib, Custom Routines, Display Settings & Backup', () => {
  const web = createWebEngineHarness(DAY0_1830);
  let coreJson = Core.createDefaultState(DAY0_1830, localTzMins(DAY0_1830));

  const runAction = (label, action) => {
    const webAction = { ...action, now: new Date(DAY0_1830) };
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), DAY0_1830, localTzMins(DAY0_1830)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  runAction('enable_p5', { type: 'TOGGLE_IBADAH_PRESET', presetId: 'prayer_5' });
  runAction('enable_rawatib', { type: 'TOGGLE_IBADAH_PRESET', presetId: 'rawatib' });
  runAction('enable_puasa', { type: 'TOGGLE_IBADAH_PRESET', presetId: 'puasa_senin_kamis' });
  runAction('set_subuh_j', { type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'subuh', quality: 'j' });
  runAction('step_rawatib', { type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', delta: 4 });
  runAction('toggle_sunnah', { type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-16', sunnahId: 'dhuha' });
  runAction('save_routine', {
    type: 'SAVE_ROUTINE',
    routine: {
      id: 'parity_custom_1',
      title: 'Kajian Ba\'da Maghrib',
      anchor: { type: 'prayer', prayer: 'maghrib', offsetMins: 15 },
      durationMins: 30,
      windowMins: 30,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  });
  runAction('save_routine_after_block', {
    type: 'SAVE_ROUTINE',
    routine: {
      id: 'parity_custom_2',
      title: 'Review Catatan',
      anchor: { type: 'after_block', blockId: 'parity_custom_1', offsetMins: 5 },
      durationMins: 15,
      windowMins: 15,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  });
  // Fasting guard: 2026-11-16 is Monday (allowed), 2026-11-17 is Tuesday (ignored)
  runAction('fasting_mon', { type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-16', sunnahId: 'puasa_senin_kamis' });
  runAction('fasting_tue_ignored', { type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-17', sunnahId: 'puasa_senin_kamis' });
  assert.ok(JSON.parse(coreJson).ibadahLogs['2026-11-16'].n.includes('puasa_senin_kamis'));
  assert.strictEqual(JSON.parse(coreJson).ibadahLogs['2026-11-17'], undefined);

  runAction('set_lang_en', { type: 'SET_LANGUAGE', language: 'en' });
  runAction('set_tf_24', { type: 'SET_TIME_FORMAT', timeFormat: '24h' });
  runAction('set_theme_dark', { type: 'SET_THEME', themePreference: 'dark' });

  const webSched = web.engine.getSchedule(new Date(DAY0_1830));
  const coreSched = Core.selectScheduleViewModel(coreJson, 1, 'all', DAY0_1830, localTzMins(DAY0_1830));
  assert.strictEqual(coreSched.hasThreeLanes, true);
  assert.ok(Array.isArray(webSched.blocks), 'webSched.blocks must be an array');
  const webCustom1 = webSched.blocks.find((b) => b.id === 'parity_custom_1');
  const webCustom2 = webSched.blocks.find((b) => b.id === 'parity_custom_2');
  assert.ok(webCustom1, 'parity_custom_1 missing in webSched.blocks');
  assert.ok(webCustom2, 'parity_custom_2 missing in webSched.blocks');
  assert.ok(webCustom2.startMins >= webCustom1.endMins + 5, 'after_block cascade must follow parent endMins + offset');
  assert.ok(coreSched.cards.some((c) => c.blockId === 'parity_custom_1'));
  assert.ok(coreSched.cards.some((c) => c.blockId === 'parity_custom_2'));

  // Prayer times parity between core and web schedule engine
  const corePrayer = Core.computePrayerTimes(coreJson, DAY0_1830, localTzMins(DAY0_1830));
  assert.deepStrictEqual(
    {
      subuh: corePrayer.subuh,
      dzuhur: corePrayer.dzuhur,
      ashar: corePrayer.ashar,
      maghrib: corePrayer.maghrib,
      isya: corePrayer.isya
    },
    {
      subuh: webSched.prayerTimes.subuh,
      dzuhur: webSched.prayerTimes.dzuhur,
      ashar: webSched.prayerTimes.ashar,
      maghrib: webSched.prayerTimes.maghrib,
      isya: webSched.prayerTimes.isya
    },
    'prayerTimes mismatch between Core and Web engine'
  );

  const env = Core.buildFullBackupEnvelope(
    JSON.stringify({ appState: JSON.parse(coreJson) }),
    '1.4.0',
    '2026-11-16T11:30:00.000Z'
  );
  const parsed = Core.verifyAndParseFullBackupEnvelope(env.json, 'en');
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.stores.appState.language, 'en');
  assert.strictEqual(parsed.stores.appState.timeFormat, '24h');
  assert.strictEqual(parsed.stores.appState.themePreference, 'dark');
});

test('Parity 4: Freeze + stopped_done Gate + Custom Routine Cycle Guard + Timezone Offsets', () => {
  const web = createWebEngineHarness(DAY0_0510);
  let coreJson = Core.createDefaultState(DAY0_0510, localTzMins(DAY0_0510));

  const runAction = (label, nowMs, action) => {
    web.setNowMs(nowMs);
    const webAction = { ...action, now: new Date(nowMs) };
    if (action.type === 'START_TIMER') webAction.startedAtMs = nowMs;
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), nowMs, localTzMins(nowMs)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  runAction('toggle_hifz', DAY0_0510, { type: 'TOGGLE_HIFZ_MODE' });
  runAction('set_prior_juz', DAY0_0510, { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] });
  runAction('freeze_on', DAY0_0510, { type: 'TOGGLE_FREEZE' });
  assert.strictEqual(JSON.parse(coreJson).sabaqManualFrozen, true);
  assert.strictEqual(JSON.parse(coreJson).sabaqFrozen, true);

  runAction('gate_stopped_done', DAY0_2130, { type: 'GATE_DECISION', decisionType: 'stopped_done' });
  assert.strictEqual(JSON.parse(coreJson).gateResultToday, 'sabaq_frozen');

  runAction('unfreeze_undo', DAY0_2130 + 1000, { type: 'UNDO' });
  runAction('freeze_off', DAY0_2130 + 2000, { type: 'TOGGLE_FREEZE' });
  assert.strictEqual(JSON.parse(coreJson).sabaqManualFrozen, false);

  // Cycle guard: routine A after B and B after A must not infinite-loop in schedule builder
  runAction('cycle_a', DAY0_1830, {
    type: 'SAVE_ROUTINE',
    routine: {
      id: 'cyc_a',
      title: 'Cycle A',
      anchor: { type: 'after_block', blockId: 'cyc_b', offsetMins: 5 },
      durationMins: 10,
      windowMins: 10,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  });
  runAction('cycle_b', DAY0_1830, {
    type: 'SAVE_ROUTINE',
    routine: {
      id: 'cyc_b',
      title: 'Cycle B',
      anchor: { type: 'after_block', blockId: 'cyc_a', offsetMins: 5 },
      durationMins: 10,
      windowMins: 10,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  });
  const webCycleSched = web.engine.getSchedule(new Date(DAY0_1830));
  const coreCycleSched = Core.selectScheduleViewModel(coreJson, 1, 'all', DAY0_1830, localTzMins(DAY0_1830));
  assert.ok(Array.isArray(webCycleSched.blocks));
  assert.ok(Array.isArray(coreCycleSched.cards));

  // Explicit timezone offset parity in headless core (WIB +420, UTC 0, NYC -300)
  const boundaryMs = Date.parse('2026-11-16T01:00:00+07:00'); // 2026-11-15T18:00:00Z / 2026-11-15T13:00:00-05:00
  const sWib = JSON.parse(Core.createDefaultState(boundaryMs, 420));
  const sUtc = JSON.parse(Core.createDefaultState(boundaryMs, 0));
  const sNyc = JSON.parse(Core.createDefaultState(boundaryMs, -300));
  assert.strictEqual(sWib.completedDate, '2026-11-16');
  assert.strictEqual(sUtc.completedDate, '2026-11-15');
  assert.strictEqual(sNyc.completedDate, '2026-11-15');

  // quranTargetHighlight shape check
  const highlight = Core.selectQuranTargetHighlight(coreJson, '{}', DAY0_0510, localTzMins(DAY0_0510));
  assert.ok(highlight && typeof highlight === 'object', 'selectQuranTargetHighlight must return object');
});

test('Parity 5: Low-Volume Maghrib Manzil + Sabqi Graduation + Prior Juz Rotation', () => {
  const web = createWebEngineHarness(DAY0_0510);
  let coreJson = Core.createDefaultState(DAY0_0510, localTzMins(DAY0_0510));

  const runAction = (label, nowMs, action) => {
    web.setNowMs(nowMs);
    const webAction = { ...action, now: new Date(nowMs) };
    if (action.type === 'START_TIMER') webAction.startedAtMs = nowMs;
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), nowMs, localTzMins(nowMs)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  runAction('lv_hifz', DAY0_0510, { type: 'TOGGLE_HIFZ_MODE' });
  runAction('lv_prior_30', DAY0_0510, { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] });
  runAction('lv_maghrib_on', DAY0_0510, { type: 'UPDATE_MANZIL_SETTINGS', op: 'toggle_lv_maghrib' });
  runAction('lv_pace_20', DAY0_0510, { type: 'UPDATE_MANZIL_SETTINGS', op: 'set_lv_pace', pace: 20 });
  assert.strictEqual(JSON.parse(coreJson).lvMaghribEnabled, true);
  assert.strictEqual(JSON.parse(coreJson).lvPace, 20);

  // Day 0 pass -> Day 1 pass -> Day 2 pass (builds Sabqi pool, exercises LV Maghrib Manzil, advances phaseDay)
  let t = DAY0_0510;
  for (let d = 0; d < 3; d += 1) {
    runAction(`lv_day${d}_start_m`, t, { type: 'START_TIMER' });
    runAction(`lv_day${d}_pass_m`, t + 60000, { type: 'DAWN_STEP_PASS' });
    if (JSON.parse(coreJson).primarySubStep === 1) {
      runAction(`lv_day${d}_start_sq`, t + 90000, { type: 'START_TIMER' });
      runAction(`lv_day${d}_pass_sq`, t + 120000, { type: 'DAWN_STEP_PASS' });
    }
    runAction(`lv_day${d}_start_s`, t + 150000, { type: 'START_TIMER' });
    runAction(`lv_day${d}_complete_s`, t + 180000, { type: 'COMPLETE_BLOCK' });
    assert.ok(JSON.parse(coreJson).completedBlocksToday.includes('primary_hifz'), `day ${d} primary_hifz should complete`);
    // Complete Dzuhur block at ~12:10 WIB (t + 7h)
    const tDzuhur = t + 7 * 3600 * 1000;
    runAction(`lv_day${d}_dzuhur_start`, tDzuhur, { type: 'START_TIMER' });
    runAction(`lv_day${d}_dzuhur_done`, tDzuhur + 60000, { type: 'COMPLETE_BLOCK' });
    // Complete Low-Volume Maghrib Manzil at ~18:20 WIB (inside 18:15–18:50 window)
    const tMaghrib = t + (13 * 3600 + 10 * 60) * 1000;
    runAction(`lv_day${d}_maghrib_start`, tMaghrib, { type: 'START_TIMER' });
    runAction(`lv_day${d}_maghrib_pass`, tMaghrib + 60000, { type: 'DAWN_STEP_PASS' });
    assert.strictEqual(JSON.parse(coreJson).manzilMaghribPassedToday, true, `day ${d} manzilMaghribPassedToday`);
    runAction(`lv_day${d}_gate`, t + 16 * 3600 * 1000, { type: 'GATE_DECISION', decisionType: 'passed' });
    t += 24 * 3600 * 1000;
    web.setNowMs(t);
    web.engine.syncTime(new Date(t));
    coreJson = Core.bootRollover(coreJson, t, localTzMins(t)).stateJson;
    assertStateParity(`lv_day${d}_rollover`, coreJson, web.engine.getState());
  }
  assert.ok(JSON.parse(coreJson).memorizedUnits.length >= 2, 'Expected memorized units accumulated');
  assert.ok(JSON.parse(coreJson).phaseDay >= 4, 'Expected phaseDay advanced across 3 passed days');
});

test('Parity 6: DAWN_STEP_REPEAT, STEP_BACK, RESET_TIMER, RESET_TODAY & Multi-Step UNDO', () => {
  const web = createWebEngineHarness(DAY0_0510);
  let coreJson = Core.createDefaultState(DAY0_0510, localTzMins(DAY0_0510));

  const runAction = (label, nowMs, action) => {
    web.setNowMs(nowMs);
    const webAction = { ...action, now: new Date(nowMs) };
    if (action.type === 'START_TIMER') webAction.startedAtMs = nowMs;
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), nowMs, localTzMins(nowMs)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  runAction('setup_hifz', DAY0_0510, { type: 'TOGGLE_HIFZ_MODE' });
  runAction('setup_juz30', DAY0_0510, { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] });
  runAction('setup_ibadah', DAY0_0510, { type: 'TOGGLE_IBADAH_PRESET', presetId: 'prayer_5' });
  runAction('log_subuh', DAY0_1830, { type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'subuh', quality: 'j' });

  // Start Manzil -> repeat -> check manzilFailedToday -> undo -> pass -> step back -> pass
  runAction('start_m', DAY0_0510, { type: 'START_TIMER' });
  runAction('reset_m_timer', DAY0_0510 + 10000, { type: 'RESET_TIMER' });
  assert.strictEqual(Object.keys(JSON.parse(coreJson).blockTimers || {}).length, 0);
  runAction('start_m2', DAY0_0510 + 15000, { type: 'START_TIMER' });
  runAction('repeat_m', DAY0_0510 + 60000, { type: 'DAWN_STEP_REPEAT' });
  assert.strictEqual(JSON.parse(coreJson).manzilFailedToday, true);

  // When manzilFailedToday is true, gate 'passed' must downgrade to 'stopped_done'
  runAction('gate_downgraded', DAY0_2130, { type: 'GATE_DECISION', decisionType: 'passed' });
  assert.ok(JSON.parse(coreJson).completedBlocksToday.includes('presleep_gate'));
  runAction('undo_gate_downgrade', DAY0_2130 + 1000, { type: 'UNDO' });
  runAction('undo_repeat_m', DAY0_2130 + 2000, { type: 'UNDO' });
  assert.strictEqual(JSON.parse(coreJson).manzilFailedToday, false);

  runAction('start_m3', DAY0_0510 + 70000, { type: 'START_TIMER' });
  runAction('pass_m3', DAY0_0510 + 80000, { type: 'DAWN_STEP_PASS' });
  assert.strictEqual(JSON.parse(coreJson).primarySubStep, 1);
  runAction('step_back_to_m', DAY0_0510 + 90000, { type: 'STEP_BACK' });
  assert.strictEqual(JSON.parse(coreJson).primarySubStep, 0);
  runAction('start_m4', DAY0_0510 + 100000, { type: 'START_TIMER' });
  runAction('pass_m4', DAY0_0510 + 110000, { type: 'DAWN_STEP_PASS' });

  // Repeat Sabqi & verify RESET_TODAY clears daily flags while keeping ibadahLogs & priorJuzList
  runAction('start_sq', DAY0_0510 + 120000, { type: 'START_TIMER' });
  runAction('repeat_sq', DAY0_0510 + 130000, { type: 'DAWN_STEP_REPEAT' });
  assert.strictEqual(JSON.parse(coreJson).sabqiFailedToday, true);
  runAction('reset_today', DAY0_0510 + 140000, { type: 'RESET_TODAY' });
  const afterReset = JSON.parse(coreJson);
  assert.strictEqual(afterReset.primarySubStep, 0);
  assert.strictEqual(afterReset.manzilFailedToday, false);
  assert.strictEqual(afterReset.sabqiFailedToday, false);
  assert.deepStrictEqual(afterReset.priorJuzList, [30]);
  assert.strictEqual(afterReset.ibadahLogs['2026-11-16'].p.subuh, 'j');
});

test('Parity 7: UPDATE_SABAQ (page/ayah/Sunday), SET_MANZIL_CURSOR & HV 2-juz Toggle Lock', () => {
  const web = createWebEngineHarness(DAY0_0510);
  let coreJson = Core.createDefaultState(DAY0_0510, localTzMins(DAY0_0510));

  const runAction = (label, nowMs, action) => {
    web.setNowMs(nowMs);
    const webAction = { ...action, now: new Date(nowMs) };
    if (action.type === 'START_TIMER') webAction.startedAtMs = nowMs;
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), nowMs, localTzMins(nowMs)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  runAction('hifz_on', DAY0_0510, { type: 'TOGGLE_HIFZ_MODE' });
  runAction('juz_30', DAY0_0510, { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [30] });
  for (const mode of ['quarter_page', 'one_page', 'multi_page', 'ayah', 'half_page']) {
    runAction(`sabaq_mode_${mode}`, DAY0_0510, { type: 'UPDATE_SABAQ', patch: { sabaqMode: mode } });
    assert.strictEqual(JSON.parse(coreJson).sabaqMode, mode);
  }
  runAction('sabaq_ayahs_per_day', DAY0_0510, { type: 'UPDATE_SABAQ', patch: { sabaqMode: 'ayah', ayahsPerDay: 5 } });
  assert.strictEqual(JSON.parse(coreJson).ayahsPerDay, 5);
  runAction('sabaq_pages_per_day', DAY0_0510, { type: 'UPDATE_SABAQ', patch: { sabaqMode: 'multi_page', pagesPerDay: 2 } });
  assert.strictEqual(JSON.parse(coreJson).pagesPerDay, 2);
  runAction('sabaq_sunday_on', DAY0_0510, { type: 'UPDATE_SABAQ', patch: { sundayNewSabaq: true } });
  assert.strictEqual(JSON.parse(coreJson).sundayNewSabaq, true);

  // Manzil cursor shift + direct_day
  runAction('cursor_shift_plus', DAY0_0510, { type: 'SET_MANZIL_CURSOR', mode: 'shift', delta: 1 });
  runAction('cursor_shift_minus', DAY0_0510, { type: 'SET_MANZIL_CURSOR', mode: 'shift', delta: -1 });
  runAction('cursor_direct', DAY0_0510, { type: 'SET_MANZIL_CURSOR', mode: 'direct_day', day: 2 });

  // High-volume pace=2 locks toggle_hv_maghrib to ON
  runAction('hv_8juz', DAY0_0510, { type: 'UPDATE_PRIOR_JUZ', priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8] });
  runAction('hv_pace_2', DAY0_0510, { type: 'UPDATE_MANZIL_SETTINGS', op: 'set_hv_pace', pace: 2 });
  runAction('hv_toggle_locked', DAY0_0510, { type: 'UPDATE_MANZIL_SETTINGS', op: 'toggle_hv_maghrib' });
  assert.strictEqual(JSON.parse(coreJson).HighVolumeMaghribOn, true);
  runAction('hv_pace_1', DAY0_0510, { type: 'UPDATE_MANZIL_SETTINGS', op: 'set_hv_pace', pace: 1 });
  runAction('hv_toggle_unlocked', DAY0_0510, { type: 'UPDATE_MANZIL_SETTINGS', op: 'toggle_hv_maghrib' });
  assert.strictEqual(JSON.parse(coreJson).HighVolumeMaghribOn, false);
});

test('Parity 8: TOGGLE_ROUTINE, DELETE_ROUTINE, SWITCH_PROFILE & UPDATE_PRAYER Methods', () => {
  const web = createWebEngineHarness(DAY0_1830);
  let coreJson = Core.createDefaultState(DAY0_1830, localTzMins(DAY0_1830));

  const runAction = (label, action) => {
    const webAction = { ...action, now: new Date(DAY0_1830) };
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), DAY0_1830, localTzMins(DAY0_1830)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  runAction('save_strict', {
    type: 'SAVE_ROUTINE',
    routine: {
      id: 'r_strict',
      title: 'Strict Meeting',
      anchor: { type: 'fixed', time: '09:00' },
      durationMins: 30,
      windowMins: 30,
      conflictPolicy: 'strict',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  });
  runAction('save_skip', {
    type: 'SAVE_ROUTINE',
    routine: {
      id: 'r_skip',
      title: 'Optional Reading',
      anchor: { type: 'fixed', time: '09:10' },
      durationMins: 30,
      windowMins: 30,
      conflictPolicy: 'skip_if_busy',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  });
  runAction('toggle_off_skip', { type: 'TOGGLE_ROUTINE', id: 'r_skip' });
  runAction('delete_strict', { type: 'DELETE_ROUTINE', id: 'r_strict' });

  // Switch routine profiles
  runAction('switch_p2', { type: 'SWITCH_PROFILE', profileId: 'profile_2' });
  assert.strictEqual(JSON.parse(coreJson).activeRoutineProfileId, 'profile_2');
  runAction('switch_p3', { type: 'SWITCH_PROFILE', profileId: 'profile_3' });
  assert.strictEqual(JSON.parse(coreJson).activeRoutineProfileId, 'profile_3');
  runAction('switch_p1', { type: 'SWITCH_PROFILE', profileId: 'profile_1' });

  // Prayer methods, GPS location, subuhOffsetMins clamping [0, 120]
  for (const method of ['mwl', 'isna', 'makkah', 'egypt', 'kemenag']) {
    runAction(`prayer_method_${method}`, { type: 'UPDATE_PRAYER', prayerSource: 'gps', gpsMethod: method });
  }
  runAction('prayer_offset_clamp_hi', { type: 'UPDATE_PRAYER', subuhOffsetMins: 999 });
  assert.strictEqual(JSON.parse(coreJson).subuhOffsetMins, 120);
  runAction('prayer_offset_clamp_lo', { type: 'UPDATE_PRAYER', subuhOffsetMins: -10 });
  assert.strictEqual(JSON.parse(coreJson).subuhOffsetMins, 0);
  runAction('prayer_gps_loc', {
    type: 'UPDATE_PRAYER',
    prayerSource: 'gps',
    gpsLocation: { lat: -6.2088, lon: 106.8456, label: 'Jakarta', tzOffsetHours: 7, hasFix: true }
  });
  const corePt = Core.computePrayerTimes(coreJson, DAY0_1830, localTzMins(DAY0_1830));
  const webPt = web.engine.getSchedule(new Date(DAY0_1830)).prayerTimes;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(corePt)), JSON.parse(JSON.stringify(webPt)));
});

test('Parity 9: Display Settings, Advanced Settings Validation/Reset & MARK_ALARMS_FIRED', () => {
  const web = createWebEngineHarness(DAY0_0510);
  let coreJson = Core.createDefaultState(DAY0_0510, localTzMins(DAY0_0510));

  const runAction = (label, nowMs, action) => {
    web.setNowMs(nowMs);
    const webAction = { ...action, now: new Date(nowMs) };
    if (action.type === 'START_TIMER') webAction.startedAtMs = nowMs;
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), nowMs, localTzMins(nowMs)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  runAction('onboard_done', DAY0_0510, { type: 'COMPLETE_ONBOARDING' });
  assert.strictEqual(JSON.parse(coreJson).languageSelected, true);
  for (const mode of ['off', 'sound', 'both', 'haptic']) {
    runAction(`tap_${mode}`, DAY0_0510, { type: 'SET_TAP_FEEDBACK', tapFeedbackMode: mode });
  }
  runAction('tap_invalid_fallback', DAY0_0510, { type: 'SET_TAP_FEEDBACK', tapFeedbackMode: 'invalid' });
  assert.strictEqual(JSON.parse(coreJson).tapFeedbackMode, 'haptic');

  runAction('alarm_off', DAY0_0510, { type: 'TOGGLE_TIMER_ALARM' });
  assert.strictEqual(JSON.parse(coreJson).timerAlarmEnabled, false);
  runAction('alarm_on', DAY0_0510, { type: 'TOGGLE_TIMER_ALARM' });
  assert.strictEqual(JSON.parse(coreJson).timerAlarmEnabled, true);

  // Advanced settings: valid update, invalid sum rejected, timer sync, reset
  runAction('adv_hifz', DAY0_0510, { type: 'TOGGLE_HIFZ_MODE' });
  runAction('adv_valid', DAY0_0510, {
    type: 'UPDATE_ADVANCED_SETTINGS',
    patch: { hifzWindowAuto: false, hifzWindowMins: 120, autoSubstepDurations: false, manzilMins: 40, sabqiMins: 30, sabaqMins: 50 }
  });
  assert.strictEqual(JSON.parse(coreJson).hifzWindowMins, 120);
  // Invalid: 60 + 60 + 60 = 180 > 120 -> must be rejected (no-op)
  runAction('adv_invalid_rejected', DAY0_0510, {
    type: 'UPDATE_ADVANCED_SETTINGS',
    patch: { manzilMins: 60, sabqiMins: 60, sabaqMins: 60 }
  });
  assert.strictEqual(JSON.parse(coreJson).manzilMins, 40);
  runAction('adv_reset', DAY0_0510, { type: 'RESET_ADVANCED_SETTINGS' });
  assert.strictEqual(JSON.parse(coreJson).hifzWindowAuto, true);

  // MARK_ALARMS_FIRED on running timer
  runAction('alarm_start', DAY0_0510, { type: 'START_TIMER' });
  const timerKeys = Object.keys(JSON.parse(coreJson).blockTimers || {});
  assert.ok(timerKeys.length > 0, 'Expected active timer key');
  runAction('alarm_mark', DAY0_0510 + 1000, { type: 'MARK_ALARMS_FIRED', keys: timerKeys });
  assert.strictEqual(JSON.parse(coreJson).blockTimers[timerKeys[0]].alarmFired, true);
});

test('Parity 10: Exhaustive Ibadah Matrix, Leap/Year Rollovers, IST Offset & Backup Tamper Guard', () => {
  const web = createWebEngineHarness(DAY0_1830);
  let coreJson = Core.createDefaultState(DAY0_1830, localTzMins(DAY0_1830));

  const runAction = (label, action) => {
    const webAction = { ...action, now: new Date(DAY0_1830) };
    web.engine.dispatch(webAction);
    coreJson = Core.dispatch(coreJson, JSON.stringify(action), DAY0_1830, localTzMins(DAY0_1830)).stateJson;
    assertStateParity(label, coreJson, web.engine.getState());
  };

  for (const q of ['j', 'a', 'l', 'l']) {
    runAction(`qual_${q}`, { type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'dzuhur', quality: q });
  }
  // Toggling same quality ('l') clears it
  assert.strictEqual(JSON.parse(coreJson).ibadahLogs['2026-11-16'], undefined);

  // Rawatib clamping [0, 8]
  runAction('rawatib_count_99', { type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', count: 99 });
  assert.strictEqual(JSON.parse(coreJson).ibadahLogs['2026-11-16'].r, 8);
  runAction('rawatib_delta_neg', { type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', delta: -99 });
  assert.strictEqual(JSON.parse(coreJson).ibadahLogs['2026-11-16'], undefined);

  // Boolean sunnah IDs + fasting weekday guard (Mon 2026-11-16 & Thu 2026-11-19 allowed; Tue/Wed/Fri/Sat/Sun ignored)
  for (const sid of ['tahajjud', 'dzikir_pagi', 'dhuha', 'dzikir_petang']) {
    runAction(`sunnah_${sid}`, { type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-16', sunnahId: sid });
  }
  for (const [dStr, allowed] of [
    ['2026-11-16', true],  // Monday
    ['2026-11-17', false], // Tuesday
    ['2026-11-18', false], // Wednesday
    ['2026-11-19', true],  // Thursday
    ['2026-11-20', false], // Friday
    ['2026-11-21', false], // Saturday
    ['2026-11-22', false]  // Sunday
  ]) {
    runAction(`fasting_${dStr}`, { type: 'TOGGLE_SUNNAH_LOG', dateStr: dStr, sunnahId: 'puasa_senin_kamis' });
    const entry = JSON.parse(coreJson).ibadahLogs[dStr];
    const hasFast = Boolean(entry && Array.isArray(entry.n) && entry.n.includes('puasa_senin_kamis'));
    assert.strictEqual(hasFast, allowed, `Fasting rule mismatch for ${dStr}`);
  }

  // Leap-year rollover (2024-02-28 -> 2024-02-29 -> 2024-03-01) & year rollover (2026-12-31 -> 2027-01-01)
  const leap28 = Date.parse('2024-02-28T12:00:00+07:00');
  const leap29 = Date.parse('2024-02-29T12:00:00+07:00');
  const mar01 = Date.parse('2024-03-01T12:00:00+07:00');
  let leapState = Core.createDefaultState(leap28, 420);
  leapState = Core.bootRollover(leapState, leap29, 420).stateJson;
  assert.strictEqual(JSON.parse(leapState).completedDate, '2024-02-29');
  leapState = Core.bootRollover(leapState, mar01, 420).stateJson;
  assert.strictEqual(JSON.parse(leapState).completedDate, '2024-03-01');

  const nye = Date.parse('2026-12-31T23:55:00+07:00');
  const nyd = Date.parse('2027-01-01T00:05:00+07:00');
  let yearState = Core.createDefaultState(nye, 420);
  yearState = Core.bootRollover(yearState, nyd, 420).stateJson;
  assert.strictEqual(JSON.parse(yearState).completedDate, '2027-01-01');

  // Half-hour timezone offset (+330 IST): 2026-11-15T19:00:00Z = 2026-11-16 00:30 IST
  const istMs = Date.parse('2026-11-15T19:00:00Z');
  assert.strictEqual(JSON.parse(Core.createDefaultState(istMs, 330)).completedDate, '2026-11-16');
  assert.strictEqual(JSON.parse(Core.createDefaultState(istMs, 0)).completedDate, '2026-11-15');

  // Backup tamper rejection + hydrateState safety for corrupted/empty input
  const env = Core.buildFullBackupEnvelope(JSON.stringify({ appState: JSON.parse(coreJson) }), '1.4.0', '2026-11-16T11:30:00.000Z');
  assert.strictEqual(Core.verifyAndParseFullBackupEnvelope(env.json, 'en').ok, true);
  assert.strictEqual(Core.verifyAndParseFullBackupEnvelope(env.json.replace('"completedDate":"2026-11-16"', '"completedDate":"2026-11-15"'), 'en').ok, false);
  assert.strictEqual(Core.verifyAndParseFullBackupEnvelope('not-json', 'id').ok, false);

  const hydratedEmpty = JSON.parse(Core.hydrateState('{bad json', DAY0_1830, 420));
  assert.strictEqual(hydratedEmpty.schemaVersion, Core.SCHEMA_VERSION);
  assert.strictEqual(hydratedEmpty.completedDate, '2026-11-16');
});

console.log(`\ncore_web_parity_test: ${passed} passed, 0 failed.`);
