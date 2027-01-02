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
  'schemaVersion', 'hifzEnabled', 'language', 'timeFormat', 'themePreference',
  'tapFeedbackMode', 'completedDate', 'phaseDay', 'primarySubStep', 'sabaqMode',
  'sabaqFrozen', 'sabaqManualFrozen', 'manzilFailedToday', 'sabqiFailedToday',
  'manzilDawnPassedToday', 'manzilMaghribPassedToday', 'sabqiDawnPassedToday',
  'gateResultToday', 'completedBlocksToday', 'priorJuzList', 'memorizedUnits',
  'manzilCursor', 'prayerSource', 'ibadahPresets', 'ibadahLogs', 'activeProfileId'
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
      anchor: { type: 'after_prayer', prayer: 'maghrib', offsetMins: 15 },
      durationMins: 30,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  });
  runAction('set_lang_en', { type: 'SET_LANGUAGE', language: 'en' });
  runAction('set_tf_24', { type: 'SET_TIME_FORMAT', timeFormat: '24h' });
  runAction('set_theme_dark', { type: 'SET_THEME', themePreference: 'dark' });

  const webSched = web.engine.getSchedule(new Date(DAY0_1830));
  const coreSched = Core.selectScheduleViewModel(coreJson, 1, 'all', DAY0_1830, localTzMins(DAY0_1830));
  assert.strictEqual(coreSched.hasThreeLanes, true);
  assert.ok(webSched.timeline.some((b) => b.id === 'parity_custom_1'));
  assert.ok(coreSched.cards.some((c) => c.id === 'parity_custom_1'));

  const env = Core.buildFullBackupEnvelope(
    JSON.stringify({ appState: JSON.parse(coreJson) }),
    '1.4.0',
    '2026-11-16T11:30:00.000Z'
  );
  const parsed = Core.verifyAndParseFullBackupEnvelope(env.json, 'en');
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.stores.appState.language, 'en');
  assert.strictEqual(parsed.stores.appState.timeFormat, '24h');
});

console.log(`\ncore_web_parity_test: ${passed} passed, 0 failed.`);
