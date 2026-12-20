#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const inputPath = path.resolve(process.cwd(), process.argv[2] || 'Rutinitas.html');
const outRoot = path.resolve(process.cwd(), process.argv[3] || '.');

if (!fs.existsSync(inputPath)) {
  console.error(`Input HTML not found: ${inputPath}`);
  process.exit(1);
}

const rawHtml = fs.readFileSync(inputPath, 'utf8').replace(/\r\n/g, '\n');

const styleMatch = rawHtml.match(/^[ \t]*<style>\n([\s\S]*?)\n[ \t]*<\/style>/m);
const scriptMatch = rawHtml.match(/^[ \t]*<script>\n([\s\S]*?)\n[ \t]*<\/script>/m);
if (!styleMatch || !scriptMatch) {
  throw new Error('Could not locate <style> or <script> tags in HTML.');
}

const fullCss = styleMatch[1];
const fullJs = scriptMatch[1];

function splitCssByMarkers(cssText) {
  const lines = cssText.split('\n');
  const idxAt = (marker) => {
    const i = lines.findIndex((l) => l.includes(marker));
    if (i < 0) throw new Error(`CSS marker not found: ${marker}`);
    return i;
  };
  const iHome = idxAt('/* Bilah Atas Ringkas & Bersih */');
  const iSettings = idxAt('/* Drag-Up Bottom Sheet Pengaturan */');
  const iModals = idxAt('/* [FIX-CSELECT-CASCADE-ORDER] Aturan dasar Custom Select');
  const iQuran = idxAt('/* Pembaca Al-Qur\'an:');

  return {
    'styles/tokens.css': lines.slice(0, iHome).join('\n'),
    'styles/home.css': lines.slice(iHome, iSettings).join('\n'),
    'styles/settings.css': lines.slice(iSettings, iModals).join('\n'),
    'styles/modals-nav.css': lines.slice(iModals, iQuran).join('\n'),
    'styles/quran-reader.css': lines.slice(iQuran).join('\n')
  };
}

const cssSplits = splitCssByMarkers(fullCss);
const cssFileNames = Object.keys(cssSplits);
const cssLinksBlock = cssFileNames.map((f) => `  <link rel="stylesheet" href="${f}">`).join('\n');

let indexHtml = rawHtml.replace(
  /^[ \t]*<style>\n[\s\S]*?\n[ \t]*<\/style>/m,
  cssLinksBlock
);
indexHtml = indexHtml.replace(
  /^[ \t]*<script>\n[\s\S]*?\n[ \t]*<\/script>/m,
  '  <script type="module" src="main.js"></script>'
);

function splitTopLevelStatements(code) {
  const stmts = [];
  let depth = 0, paren = 0, brack = 0, start = 0, state = 'code';
  const tplStack = [];

  function peekNonCommentWord(pos) {
    let j = pos;
    while (j < code.length) {
      if (/\s/.test(code[j])) { j += 1; continue; }
      if (code[j] === '/' && code[j + 1] === '/') {
        while (j < code.length && code[j] !== '\n') j += 1;
        continue;
      }
      if (code[j] === '/' && code[j + 1] === '*') {
        j += 2;
        while (j < code.length && !(code[j] === '*' && code[j + 1] === '/')) j += 1;
        j += 2;
        continue;
      }
      break;
    }
    return code.slice(j, j + 20);
  }

  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    const nxt = code[i + 1] || '';

    if (state === 'sl') { if (ch === '\n') state = 'code'; continue; }
    if (state === 'ml') { if (ch === '*' && nxt === '/') { state = 'code'; i += 1; } continue; }
    if (state === 'sq' || state === 'dq') {
      const q = state === 'sq' ? "'" : '"';
      if (ch === '\\') { i += 1; continue; }
      if (ch === q) state = 'code';
      continue;
    }
    if (state === 'regex') {
      if (ch === '\\') { i += 1; continue; }
      if (ch === '[') { state = 'regex_cc'; continue; }
      if (ch === '/') state = 'code';
      continue;
    }
    if (state === 'regex_cc') {
      if (ch === '\\') { i += 1; continue; }
      if (ch === ']') state = 'regex';
      continue;
    }
    if (state === 'tpl') {
      if (ch === '\\') { i += 1; continue; }
      if (ch === '$' && nxt === '{') {
        tplStack.push({ depth });
        state = 'code';
        depth += 1;
        i += 1;
        continue;
      }
      if (ch === '`') state = 'code';
      continue;
    }

    if (ch === '/' && nxt === '/') { state = 'sl'; i += 1; continue; }
    if (ch === '/' && nxt === '*') { state = 'ml'; i += 1; continue; }
    if (ch === "'") { state = 'sq'; continue; }
    if (ch === '"') { state = 'dq'; continue; }
    if (ch === '`') { state = 'tpl'; continue; }
    if (ch === '/') {
      const slice = code.slice(Math.max(0, i - 30), i).trimEnd();
      const lastCh = slice[slice.length - 1] || '';
      const lastWordMatch = slice.match(/([A-Za-z0-9_$]+)$/);
      const lastWord = lastWordMatch ? lastWordMatch[1] : '';
      const regexWords = new Set(['return', 'case', 'throw', 'else', 'typeof', 'void', 'delete', 'await', 'in', 'of', 'new', 'yield']);
      if (!lastCh || '([{:;,=!?&|+-*%^<>~'.includes(lastCh) || regexWords.has(lastWord)) {
        state = 'regex';
        continue;
      }
    }

    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      if (tplStack.length > 0 && depth - 1 === tplStack[tplStack.length - 1].depth) {
        depth -= 1;
        tplStack.pop();
        state = 'tpl';
        continue;
      }
      depth -= 1;
      if (depth === 0 && paren === 0 && brack === 0) {
        if (!/^(?:else\b|catch\b|finally\b|;|[),.\[?:]|&&|\|\||\?\?)/.test(peekNonCommentWord(i + 1))) {
          stmts.push(code.slice(start, i + 1));
          start = i + 1;
        }
      }
    } else if (ch === '(') {
      paren += 1;
    } else if (ch === ')') {
      paren -= 1;
    } else if (ch === '[') {
      brack += 1;
    } else if (ch === ']') {
      brack -= 1;
    } else if (ch === ';' && depth === 0 && paren === 0 && brack === 0) {
      stmts.push(code.slice(start, i + 1));
      start = i + 1;
    }
  }
  const tail = code.slice(start);
  if (tail.trim()) stmts.push(tail);
  return stmts;
}

function stripLeadingComments(s) {
  let body = s;
  while (true) {
    const b = body.trimStart();
    if (b.startsWith('//')) { const nl = b.indexOf('\n'); body = nl >= 0 ? b.slice(nl + 1) : ''; continue; }
    if (b.startsWith('/*')) { const end = b.indexOf('*/'); body = end >= 0 ? b.slice(end + 2) : ''; continue; }
    return b;
  }
}

function getStmtDeclarationName(rawStmt) {
  const b = stripLeadingComments(rawStmt);
  const m = b.match(/^(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
  return m ? m[1] : null;
}

function dedent4(str) {
  return str
    .replace(/^\n+/, '')
    .split('\n')
    .map((line) => (line.startsWith('    ') ? line.slice(4) : (line.startsWith('  ') ? line.slice(2) : line)))
    .join('\n')
    .trimEnd();
}

function stripCommentsAndStringsForScan(code) {
  let out = '';
  let state = 'code';
  let depth = 0;
  const tplStack = [];
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    const nxt = code[i + 1] || '';
    if (state === 'sl') { if (ch === '\n') { state = 'code'; out += '\n'; } continue; }
    if (state === 'ml') { if (ch === '*' && nxt === '/') { state = 'code'; i += 1; out += ' '; } continue; }
    if (state === 'sq' || state === 'dq') {
      const q = state === 'sq' ? "'" : '"';
      if (ch === '\\') { i += 1; continue; }
      if (ch === q) { state = 'code'; out += ' '; }
      continue;
    }
    if (state === 'regex') {
      if (ch === '\\') { i += 1; continue; }
      if (ch === '[') { state = 'regex_cc'; continue; }
      if (ch === '/') { state = 'code'; out += ' '; }
      continue;
    }
    if (state === 'regex_cc') {
      if (ch === '\\') { i += 1; continue; }
      if (ch === ']') state = 'regex';
      continue;
    }
    if (state === 'tpl') {
      if (ch === '\\') { i += 1; continue; }
      if (ch === '$' && nxt === '{') {
        tplStack.push({ depth });
        state = 'code';
        depth += 1;
        out += ' ';
        i += 1;
        continue;
      }
      if (ch === '`') { state = 'code'; out += ' '; }
      continue;
    }
    if (ch === '/' && nxt === '/') { state = 'sl'; i += 1; continue; }
    if (ch === '/' && nxt === '*') { state = 'ml'; i += 1; continue; }
    if (ch === "'") { state = 'sq'; continue; }
    if (ch === '"') { state = 'dq'; continue; }
    if (ch === '`') { state = 'tpl'; continue; }
    if (ch === '/') {
      const slice = code.slice(Math.max(0, i - 30), i).trimEnd();
      const lastCh = slice[slice.length - 1] || '';
      const lastWordMatch = slice.match(/([A-Za-z0-9_$]+)$/);
      const lastWord = lastWordMatch ? lastWordMatch[1] : '';
      const regexWords = new Set(['return', 'case', 'throw', 'else', 'typeof', 'void', 'delete', 'await', 'in', 'of', 'new', 'yield']);
      if (!lastCh || '([{:;,=!?&|+-*%^<>~'.includes(lastCh) || regexWords.has(lastWord)) {
        state = 'regex';
        continue;
      }
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      if (tplStack.length > 0 && depth - 1 === tplStack[tplStack.length - 1].depth) {
        depth -= 1;
        tplStack.pop();
        state = 'tpl';
        out += ' ';
        continue;
      }
      depth -= 1;
    }
    out += ch;
  }
  return out;
}

const DECL_TO_FILE = {
  _vmObjProto: 'lib/vm-compat.js',
  _vmArrProto: 'lib/vm-compat.js',
  _hostObjProto: 'lib/vm-compat.js',
  _hostArrProto: 'lib/vm-compat.js',
  _initHostProtos: 'lib/vm-compat.js',
  _captureHostProtos: 'lib/vm-compat.js',
  _alignProtos: 'lib/vm-compat.js',

  toMinutes: 'lib/time.js',
  minutesToHHMM: 'lib/time.js',
  formatStepDur: 'lib/time.js',
  getLocalDateString: 'lib/time.js',
  formatHMS: 'lib/time.js',
  escapeHtml: 'lib/time.js',

  STORAGE_KEY: 'state/constants.js',
  WINDOW_NAME_PREFIX: 'state/constants.js',
  SCHEMA_VERSION: 'state/constants.js',
  MAX_UNDO_STACK: 'state/constants.js',
  PRIMARY_HIFZ_WINDOW_KEY: 'state/constants.js',
  PRIMARY_HIFZ_WINDOW_SECS: 'state/constants.js',
  ROUTINE_PROFILE_IDS: 'state/constants.js',
  DEFAULT_CUSTOM_ROUTINES: 'state/constants.js',
  DEFAULT_MANUAL_PRAYER_TIMES: 'state/constants.js',
  PRAYER_METHODS: 'state/constants.js',
  SHOW_SPAN_NAV_BEFORE_START: 'state/constants.js',
  IDB_DB_NAME: 'state/constants.js',
  IDB_STORE_NAME: 'state/constants.js',
  QURAN_PREFS_KEY: 'state/constants.js',
  QURAN_DEFAULT_BASMALA: 'state/constants.js',

  SURAHS_114: 'data/mushaf.js',
  QURAN_30_JUZ: 'data/mushaf.js',
  getSurahByNumber: 'data/mushaf.js',
  parseQuranReference: 'data/mushaf.js',
  getSabaqJuzPresetPatch: 'data/mushaf.js',
  SURAH_CUM_AYAHS: 'data/mushaf.js',
  getCumulativeAyahIndex: 'data/mushaf.js',
  MUSHAF_PAGE_AYAH_COUNTS: 'data/mushaf.js',
  MUSHAF_PAGE_START_CUM: 'data/mushaf.js',
  JUZ_START_CUM: 'data/mushaf.js',
  getJuzNumberForSurahAyah: 'data/mushaf.js',
  getSurahAyahFromCumIndex: 'data/mushaf.js',
  estimatePageForSurahAyah: 'data/mushaf.js',
  getAyahsOnPage: 'data/mushaf.js',
  getPageEdgeAyah: 'data/mushaf.js',
  getJuzNumberForPage: 'data/mushaf.js',
  getSurahRangeForPages: 'data/mushaf.js',

  quranMushafData: 'data/mushaf-loader.js',
  quranLoadPromise: 'data/mushaf-loader.js',
  getMushafPageLines: 'data/mushaf-loader.js',
  getMushafAyahLineNums: 'data/mushaf-loader.js',
  parseQuranMushafAsset: 'data/mushaf-loader.js',
  ensureQuranAssetsLoaded: 'data/mushaf-loader.js',

  appState: 'state/store.js',
  routineUidCounter: 'state/store.js',
  lockScreenSurfaceEnabled: 'state/store.js',
  notificationSurfaceEnabled: 'state/store.js',
  dirtySettingsPanels: 'state/store.js',
  markSettingsPanelsDirty: 'state/store.js',
  pushUndoAction: 'state/store.js',
  clearPrimaryHifzTimers: 'state/store.js',
  storageWarning: 'state/store.js',
  idbAvailable: 'state/store.js',
  previewSubStep: 'state/store.js',
  activeSpanIndex: 'state/store.js',
  lastSpanContextKey: 'state/store.js',
  customHifzPartIndex: 'state/store.js',
  lastCustomHifzContextKey: 'state/store.js',
  pendingNavToLastSpan: 'state/store.js',
  stateMutationEpoch: 'state/store.js',
  lastRenderedSpanMeta: 'state/store.js',
  activeSettingsCategory: 'state/store.js',
  activeHifzListTab: 'state/store.js',
  selectedScheduleDay: 'state/store.js',

  normalizeAnchor: 'domain/routine-model.js',
  normalizeScheduleBlock: 'domain/routine-model.js',
  normalizeCustomRoutine: 'domain/routine-model.js',
  getDefaultRoutineProfiles: 'domain/routine-model.js',
  normalizeRoutineProfilesMap: 'domain/routine-model.js',
  cloneDefaultCustomRoutines: 'domain/routine-model.js',
  syncActiveRoutineProfileStore: 'domain/routine-model.js',
  getActiveCustomRoutinesForDay: 'domain/routine-model.js',
  resolveAnchorStartMins: 'domain/routine-model.js',
  blocksOverlap: 'domain/routine-model.js',
  formatDaysShortLabel: 'domain/routine-model.js',
  getAfterBlockDescendantIds: 'domain/routine-model.js',
  getAfterBlockParentInfo: 'domain/routine-model.js',
  cascadeSyncAfterBlockChildren: 'domain/routine-model.js',
  getEffectiveRoutineDisplay: 'domain/routine-model.js',
  formatAnchorHuman: 'domain/routine-model.js',

  computeAstronomicalPrayerTimes: 'domain/prayer-calc.js',
  getActivePrayerTimes: 'domain/prayer-calc.js',

  getSabaqTargetSummary: 'domain/sabaq-engine.js',
  parsePriorJuzList: 'domain/sabaq-engine.js',
  getDefaultSabaqState: 'domain/sabaq-engine.js',
  normalizeSabaqState: 'domain/sabaq-engine.js',
  getPageLineBounds: 'domain/sabaq-engine.js',
  getPageDivisionLineRange: 'domain/sabaq-engine.js',
  formatBarisSpanText: 'domain/sabaq-engine.js',
  resolveMushafLineRangeForPage: 'domain/sabaq-engine.js',
  getMushafLineBoundaryAyah: 'domain/sabaq-engine.js',
  findMushafAyahLine: 'domain/sabaq-engine.js',
  mapLinePosToAyahIndex: 'domain/sabaq-engine.js',
  getBoundaryRefForPageLine: 'domain/sabaq-engine.js',
  formatPageLineBoundary: 'domain/sabaq-engine.js',
  formatSurahAyahBoundary: 'domain/sabaq-engine.js',
  buildLineGroupSpans: 'domain/sabaq-engine.js',
  getPageLineCumRange: 'domain/sabaq-engine.js',
  mergeCumRanges: 'domain/sabaq-engine.js',
  getPartialSpanCumRanges: 'domain/sabaq-engine.js',
  getPagesAndPartialsHighlight: 'domain/sabaq-engine.js',
  getPagesAndPartialsCumRanges: 'domain/sabaq-engine.js',
  createLinePartialSpan: 'domain/sabaq-engine.js',
  createAyahPartialSpan: 'domain/sabaq-engine.js',
  hasFiniteNumber: 'domain/sabaq-engine.js',
  normalizeConservedPartialSpan: 'domain/sabaq-engine.js',
  formatSabqiUnitShort: 'domain/sabaq-engine.js',
  makePageLineRanges: 'domain/sabaq-engine.js',
  getSabaqHighlight: 'domain/sabaq-engine.js',
  getSabaqCumRanges: 'domain/sabaq-engine.js',
  getSabaqTargetNote: 'domain/sabaq-engine.js',
  describeCurrentSabaqUnit: 'domain/sabaq-engine.js',
  synthesizePreviousSabaqUnit: 'domain/sabaq-engine.js',
  stepAyahBack: 'domain/sabaq-engine.js',
  formatAyahSpanLabel: 'domain/sabaq-engine.js',
  getCustomPageRangePatch: 'domain/sabaq-engine.js',
  computeModeSwitchPatch: 'domain/sabaq-engine.js',
  getPartialStartLine: 'domain/sabaq-engine.js',
  getPartialEndLine: 'domain/sabaq-engine.js',

  normalizeSabqiRecord: 'domain/sabqi-engine.js',
  createSabqiRecord: 'domain/sabqi-engine.js',
  getSabqiLineRange: 'domain/sabqi-engine.js',
  getSabqiItemCumRanges: 'domain/sabqi-engine.js',
  getSabqiListHighlight: 'domain/sabqi-engine.js',
  getSabqiListCumRanges: 'domain/sabqi-engine.js',
  buildBackfilledSabqiHistory: 'domain/sabqi-engine.js',
  formatRolling7DaySabqi: 'domain/sabqi-engine.js',
  extractSabqiUnitBound: 'domain/sabqi-engine.js',
  extractSabqiStartRef: 'domain/sabqi-engine.js',
  getSabqiSpans: 'domain/sabqi-engine.js',
  getSabqiRangeSummary: 'domain/sabqi-engine.js',
  getValidSabqiHistory: 'domain/sabqi-engine.js',
  getSabqiItemPageSpan: 'domain/sabqi-engine.js',
  getSabqiCoveredPageSet: 'domain/sabqi-engine.js',
  getOldestSabqiPage: 'domain/sabqi-engine.js',
  computeConservedPartialSpans: 'domain/sabqi-engine.js',
  syncConservedPartialSpans: 'domain/sabqi-engine.js',
  subtractClosedIntervals: 'domain/sabqi-engine.js',
  getAllPartialPageSpans: 'domain/sabqi-engine.js',
  getPartialPageSpan: 'domain/sabqi-engine.js',
  getUnclampedGraduatedNewPage: 'domain/sabqi-engine.js',
  getGraduatedFullPages: 'domain/sabqi-engine.js',
  getMaxGraduatedNewPage: 'domain/sabqi-engine.js',
  conserveEvictedSabqiSpan: 'domain/sabqi-engine.js',
  finalizeTargetJuzGraduationIfDrained: 'domain/sabqi-engine.js',
  graduateAgedSabqiItems: 'domain/sabqi-engine.js',

  resolveAutoHifzPhase: 'domain/manzil-engine.js',
  getActiveLVPace: 'domain/manzil-engine.js',
  buildLVManzilPool: 'domain/manzil-engine.js',
  getLVManzilContext: 'domain/manzil-engine.js',
  getMemorizedPageSet: 'domain/manzil-engine.js',
  hasMoreThan141MemorizedPages: 'domain/manzil-engine.js',
  groupPageRuns: 'domain/manzil-engine.js',
  resolveLVManzilIndex: 'domain/manzil-engine.js',
  getLVManzilSlice: 'domain/manzil-engine.js',
  alignLVManzilCursor: 'domain/manzil-engine.js',
  advanceLowVolumeManzilCursor: 'domain/manzil-engine.js',
  shiftLowVolumeManzilCursor: 'domain/manzil-engine.js',
  getHighVolumeMemorizedJuzList: 'domain/manzil-engine.js',
  getHVContext: 'domain/manzil-engine.js',
  getHighVolumeDailyRange: 'domain/manzil-engine.js',
  getHighVolumePrevCursor: 'domain/manzil-engine.js',
  advanceHighVolumeManzilCursor: 'domain/manzil-engine.js',
  normalizeHighVolumeCursor: 'domain/manzil-engine.js',
  hvPace: 'domain/manzil-engine.js',
  hvHasMaghribManzil: 'domain/manzil-engine.js',
  getSabaqPaceWarning: 'domain/manzil-engine.js',
  getDawnHifzWindow: 'domain/manzil-engine.js',
  getMaghribManzilWindow: 'domain/manzil-engine.js',
  getHifzPrescription: 'domain/manzil-engine.js',
  formatManzilTargetHeader: 'domain/manzil-engine.js',
  formatManzilReadingTarget: 'domain/manzil-engine.js',
  formatReadingTargetForDisplay: 'domain/manzil-engine.js',
  getCustomHifzBlockView: 'domain/manzil-engine.js',

  getDailyManzilStatus: 'domain/schedule-engine.js',
  getDailySabqiStatus: 'domain/schedule-engine.js',
  getLivePrimaryHifzWindow: 'domain/schedule-engine.js',
  buildDailySchedule: 'domain/schedule-engine.js',
  getBlockDurationSecs: 'domain/schedule-engine.js',
  getBlockTimerKey: 'domain/schedule-engine.js',
  getPrimaryHifzWindowStatus: 'domain/schedule-engine.js',
  getFlexTimerStatus: 'domain/schedule-engine.js',
  getCurrentOrNextBlock: 'domain/schedule-engine.js',

  syncManzilAndConservedState: 'domain/rollover.js',
  applyStoppedDayProgression: 'domain/rollover.js',
  reconcileGateLogged: 'domain/rollover.js',
  rolloverIfNewDay: 'domain/rollover.js',
  getDefaultState: 'domain/rollover.js',
  sanitizeLoadedState: 'domain/rollover.js',
  hydrateCanonicalState: 'domain/rollover.js',

  idbHydrationComplete: 'state/persistence.js',
  openBackupIDB: 'state/persistence.js',
  writeBackupIDB: 'state/persistence.js',
  isCanonicalObject: 'state/persistence.js',
  readCanonicalPersistedObject: 'state/persistence.js',
  saveState: 'state/persistence.js',
  loadState: 'state/persistence.js',
  restoreFromIndexedDBIfNeeded: 'state/persistence.js',

  isPlainJsonObject: 'state/bundle-io.js',
  validateScheduleBundle: 'state/bundle-io.js',

  dom: 'ui/dom-refs.js',
  quranReaderDom: 'ui/dom-refs.js',

  syncAndroidSurfacePreferences: 'platform/android-bridge.js',
  applyThemePreference: 'platform/android-bridge.js',

  audioCtx: 'platform/alarm-wakelock.js',
  wakeLockSentinel: 'platform/alarm-wakelock.js',
  wakeLockPending: 'platform/alarm-wakelock.js',
  firedAlarmKeys: 'platform/alarm-wakelock.js',
  ensureAudioContext: 'platform/alarm-wakelock.js',
  unlockAudioContext: 'platform/alarm-wakelock.js',
  playTimerClockChime: 'platform/alarm-wakelock.js',
  syncWakeLock: 'platform/alarm-wakelock.js',
  evaluateStartGatedAlarms: 'platform/alarm-wakelock.js',

  activeGpsRequestId: 'platform/gps.js',
  activeGpsWatchId: 'platform/gps.js',
  gpsRefineTimer: 'platform/gps.js',
  startupGpsScheduled: 'platform/gps.js',
  clearActiveGpsHandles: 'platform/gps.js',
  cancelPendingGpsRequest: 'platform/gps.js',
  applyGpsCoordinates: 'platform/gps.js',
  requestGpsLocation: 'platform/gps.js',
  maybeRefreshGpsOnBoot: 'platform/gps.js',

  activeCustomSelect: 'ui/custom-select.js',
  activeCustomTrigger: 'ui/custom-select.js',
  closeCustomSelectPopover: 'ui/custom-select.js',
  syncCustomSelectTriggers: 'ui/custom-select.js',
  openCustomSelectPopover: 'ui/custom-select.js',
  enhanceAllCustomSelects: 'ui/custom-select.js',

  lastRenderedBlockId: 'ui/home-renderer.js',
  lastRenderContext: 'ui/home-renderer.js',
  lastRenderedMinuteKey: 'ui/home-renderer.js',
  render: 'ui/home-renderer.js',
  getRenderMinuteKey: 'ui/home-renderer.js',
  renderHeartbeat: 'ui/home-renderer.js',

  lastSyncedScheduleKey: 'ui/schedule-editor.js',
  unifiedEditingBlockId: 'ui/schedule-editor.js',
  unifiedEditorAnchorType: 'ui/schedule-editor.js',
  unifiedEditorFlexible: 'ui/schedule-editor.js',
  unifiedEditorStartGated: 'ui/schedule-editor.js',
  unifiedEditorHifz: 'ui/schedule-editor.js',
  unifiedEditorCommute: 'ui/schedule-editor.js',
  unifiedEditorDays: 'ui/schedule-editor.js',
  pendingDeleteRoutineId: 'ui/schedule-editor.js',
  getDateForScheduleDow: 'ui/schedule-editor.js',
  showUnifiedEditorFeedback: 'ui/schedule-editor.js',
  closeUnifiedBlockEditor: 'ui/schedule-editor.js',
  syncUnifiedEditorSubUI: 'ui/schedule-editor.js',
  openUnifiedBlockEditor: 'ui/schedule-editor.js',
  saveUnifiedBlockFromEditor: 'ui/schedule-editor.js',
  openDeleteConfirmModal: 'ui/schedule-editor.js',
  closeDeleteConfirmModal: 'ui/schedule-editor.js',
  deleteCustomRoutineById: 'ui/schedule-editor.js',
  getRoutineScheduleClassification: 'ui/schedule-editor.js',
  buildRoutineTimePillEl: 'ui/schedule-editor.js',
  renderUnifiedScheduleTab: 'ui/schedule-editor.js',

  lastSyncedMetaDate: 'ui/settings-drawer.js',
  toastTimeout: 'ui/settings-drawer.js',
  sabaqAccordionOpen: 'ui/settings-drawer.js',
  manzilAccordionOpen: 'ui/settings-drawer.js',
  priorJuzCheckboxEls: 'ui/settings-drawer.js',
  pendingJuzSwitch: 'ui/settings-drawer.js',
  clearDrawerToast: 'ui/settings-drawer.js',
  showDrawerToast: 'ui/settings-drawer.js',
  populateSurahDropdown: 'ui/settings-drawer.js',
  setSettingsCategory: 'ui/settings-drawer.js',
  renderHifzCorpusList: 'ui/settings-drawer.js',
  syncSettingsDrawerUI: 'ui/settings-drawer.js',
  resyncRunningDawnTimers: 'ui/settings-drawer.js',
  applySabqiFreezeToggle: 'ui/settings-drawer.js',
  commitPendingSettingsInputs: 'ui/settings-drawer.js',
  openSettingsDrawer: 'ui/settings-drawer.js',
  closeJuzSwitchConfirmModal: 'ui/settings-drawer.js',
  openJuzSwitchConfirmModal: 'ui/settings-drawer.js',
  closeSettingsDrawer: 'ui/settings-drawer.js',
  setHifzAccordion: 'ui/settings-drawer.js',
  formatPriorJuzSummary: 'ui/settings-drawer.js',
  syncPriorJuzCheckboxesUI: 'ui/settings-drawer.js',
  applyPriorJuzList: 'ui/settings-drawer.js',
  applyPriorJuzInput: 'ui/settings-drawer.js',
  closePriorJuzPopover: 'ui/settings-drawer.js',
  openPriorJuzPopover: 'ui/settings-drawer.js',
  setManzilDayDirect: 'ui/settings-drawer.js',
  updateDetachedSabaq: 'ui/settings-drawer.js',
  syncCompactSelects: 'ui/settings-drawer.js',

  quranCurrentPage: 'ui/quran-reader.js',
  quranCurrentRef: 'ui/quran-reader.js',
  quranActiveHighlight: 'ui/quran-reader.js',
  quranScrollTimer: 'ui/quran-reader.js',
  quranSuppressScrollSyncUntilMs: 'ui/quran-reader.js',
  quranLastRenderKey: 'ui/quran-reader.js',
  quranLastFitWidth: 'ui/quran-reader.js',
  quranLastOpenedHomeSpanKey: 'ui/quran-reader.js',
  quranPrefs: 'ui/quran-reader.js',
  saveQuranPrefs: 'ui/quran-reader.js',
  isCumInRanges: 'ui/quran-reader.js',
  getActiveLineSetForPage: 'ui/quran-reader.js',
  getActiveQuranHifzTarget: 'ui/quran-reader.js',
  getQuranTargetFingerprint: 'ui/quran-reader.js',
  isPageInTargetHighlight: 'ui/quran-reader.js',
  isRefInTargetHighlight: 'ui/quran-reader.js',
  syncQuranTargetPicker: 'ui/quran-reader.js',
  setQuranCurrentRef: 'ui/quran-reader.js',
  quranArabicDigits: 'ui/quran-reader.js',
  fitQuranMushafLines: 'ui/quran-reader.js',
  showQuranSearchFeedback: 'ui/quran-reader.js',
  openQuranSearchOverlay: 'ui/quran-reader.js',
  closeQuranSearchOverlay: 'ui/quran-reader.js',
  renderQuranPage: 'ui/quran-reader.js',
  getCurrentHomeSpanFingerprint: 'ui/quran-reader.js',
  openQuranReader: 'ui/quran-reader.js',
  closeQuranReader: 'ui/quran-reader.js',
  parseQuranJumpReference: 'ui/quran-reader.js',
  jumpToQuranReference: 'ui/quran-reader.js',
  syncBottomNavPill: 'ui/quran-reader.js',

  handleDawnStepPass: 'actions/hifz-actions.js',
  handleDawnStepRepeat: 'actions/hifz-actions.js',
  shiftActiveSpanIndex: 'actions/hifz-actions.js',
  openQuranForActiveSpan: 'actions/hifz-actions.js',
  handleNavSpanStep: 'actions/hifz-actions.js',
  handleGateDecision: 'actions/hifz-actions.js',

  bindPrayerTimeInput: 'main.js',
  maybeRefreshGpsOnBoot: 'main.js',
  scheduleBgQuranLoad: 'main.js',
  hifzModeToggleBtnEl: 'main.js',
  selRoutineProfileEl: 'main.js'
};

const MODULE_ORDER = [
  'lib/vm-compat.js',
  'lib/time.js',
  'state/constants.js',
  'state/ui-hooks.js',
  'data/mushaf.js',
  'data/mushaf-loader.js',
  'state/store.js',
  'domain/routine-model.js',
  'domain/prayer-calc.js',
  'domain/sabaq-engine.js',
  'domain/sabqi-engine.js',
  'domain/manzil-engine.js',
  'domain/schedule-engine.js',
  'domain/rollover.js',
  'state/persistence.js',
  'state/bundle-io.js',
  'ui/dom-refs.js',
  'platform/android-bridge.js',
  'platform/alarm-wakelock.js',
  'platform/gps.js',
  'ui/custom-select.js',
  'ui/home-renderer.js',
  'ui/schedule-editor.js',
  'ui/settings-drawer.js',
  'ui/quran-reader.js',
  'actions/hifz-actions.js',
  'main.js'
];

const stmts = splitTopLevelStatements(fullJs);
const fileBuckets = {};
for (const f of MODULE_ORDER) fileBuckets[f] = [];

const unmappedDecls = [];
for (const rawStmt of stmts) {
  if (!rawStmt.trim()) continue;
  const name = getStmtDeclarationName(rawStmt);
  if (name) {
    const targetFile = DECL_TO_FILE[name];
    if (!targetFile) unmappedDecls.push(name);
    else fileBuckets[targetFile].push({ name, code: dedent4(rawStmt) });
  } else {
    fileBuckets['main.js'].push({ name: null, code: dedent4(rawStmt) });
  }
}
if (unmappedDecls.length > 0) {
  throw new Error(`Unmapped declarations: ${unmappedDecls.join(', ')}`);
}

const STORE_SETTERS = `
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
`.trim();

const UI_HOOKS_SRC = `export const uiHooks = {
  applyThemePreference: () => {},
  render: () => {},
  syncSettingsDrawerUI: () => {},
  showDrawerToast: () => {},
  maybeRefreshGpsOnBoot: () => {},
  syncBottomNavPill: () => {},
  setSettingsCategory: () => {},
  closePriorJuzPopover: () => {}
};
`;

function rewriteModuleCode(file, code) {
  let out = code;

  const hookReplacements = {
    'state/persistence.js': ['applyThemePreference', 'render', 'syncSettingsDrawerUI', 'maybeRefreshGpsOnBoot'],
    'platform/gps.js': ['showDrawerToast', 'syncSettingsDrawerUI', 'render'],
    'ui/home-renderer.js': ['syncSettingsDrawerUI'],
    'ui/custom-select.js': ['closePriorJuzPopover'],
    'ui/schedule-editor.js': ['showDrawerToast', 'syncSettingsDrawerUI', 'setSettingsCategory', 'closePriorJuzPopover', 'render'],
    'ui/settings-drawer.js': ['syncBottomNavPill']
  };
  for (const fnName of (hookReplacements[file] || [])) {
    out = out.replace(
      new RegExp(`(?<!function\\s)(?<![.\\w$])\\b${fnName}\\(`, 'g'),
      `uiHooks.${fnName}(`
    );
    out = out.replace(
      new RegExp(`typeof\\s+${fnName}\\s*===\\s*'function'`, 'g'),
      `typeof uiHooks.${fnName} === 'function'`
    );
  }

  if (file === 'domain/schedule-engine.js') {
    out = out.replace(
      /const prevGlobal = appState;\n\s*appState = targetState;\n\s*try \{\n([\s\S]*?)\n\s*\} finally \{\n\s*appState = prevGlobal;\n\s*\}/g,
      'return withAppState(targetState, () => {\n$1\n      });'
    );
  }
  if (file === 'domain/rollover.js') {
    out = out.replace(
      /const prevGlobal = appState;\n\s*appState = targetState;\n\s*try \{\n([\s\S]*?)\n\s*\} finally \{\n\s*appState = prevGlobal;\n\s*\}/g,
      'withAppState(targetState, () => {\n$1\n      });'
    );
  }
  if (file === 'state/persistence.js') {
    out = out.replace(/\bappState = idbHydrated;/g, 'setAppState(idbHydrated);');
    out = out.replace(/\bstorageWarning = ([^\n;]+);/g, 'setStorageWarning($1);');
    out = out.replace(/\bidbAvailable = ([^\n;]+);/g, 'setIdbAvailable($1);');
  }
  if (file === 'platform/android-bridge.js') {
    out = out.replace(/\blockScreenSurfaceEnabled = ([^\n;]+);/g, 'setLockScreenSurfaceEnabledState($1);');
    out = out.replace(/\bnotificationSurfaceEnabled = ([^\n;]+);/g, 'setNotificationSurfaceEnabledState($1);');
  }
  if (file === 'ui/home-renderer.js') {
    out = out.replace(/\bactiveSpanIndex = ([^\n;]+);/g, 'setActiveSpanIndex($1);');
    out = out.replace(/\bpendingNavToLastSpan = ([^\n;]+);/g, 'setPendingNavToLastSpan($1);');
    out = out.replace(/\blastSpanContextKey = ([^\n;]+);/g, 'setLastSpanContextKey($1);');
    out = out.replace(/\bcustomHifzPartIndex = ([^\n;]+);/g, 'setCustomHifzPartIndex($1);');
    out = out.replace(/\blastCustomHifzContextKey = ([^\n;]+);/g, 'setLastCustomHifzContextKey($1);');
    out = out.replace(/\blastRenderedSpanMeta = (\{[^\n;]+\});/g, 'setLastRenderedSpanMeta($1);');
    out = out.replace(/\blastRenderedSpanMeta = (\{\n[\s\S]*?\n\s*\});/g, 'setLastRenderedSpanMeta($1);');
    out = out.replace(/\bpreviewSubStep = 0;/g, 'setPreviewSubStep(0);');
  }
  if (file === 'ui/schedule-editor.js') {
    out = out.replace(/\(\+\+routineUidCounter\)\.toString\(36\)/g, 'nextRoutineUid().toString(36)');
  }
  if (file === 'ui/settings-drawer.js') {
    out = out.replace(/\bactiveSettingsCategory = ([^\n;]+);/g, 'setActiveSettingsCategoryState($1);');
    out = out.replace(/\bselectedScheduleDay = ([^\n;]+);/g, 'setSelectedScheduleDay($1);');
  }
  if (file === 'actions/hifz-actions.js') {
    out = out.replace(/\bactiveSpanIndex \+= 1;/g, 'setActiveSpanIndex(activeSpanIndex + 1);');
    out = out.replace(/\bactiveSpanIndex -= 1;/g, 'setActiveSpanIndex(activeSpanIndex - 1);');
    out = out.replace(/\bactiveSpanIndex = ([^\n;]+);/g, 'setActiveSpanIndex($1);');
    out = out.replace(/\bpreviewSubStep = ([^\n;]+);/g, 'setPreviewSubStep($1);');
    out = out.replace(/\bcustomHifzPartIndex = ([^\n;]+);/g, 'setCustomHifzPartIndex($1);');
    out = out.replace(/\bpendingNavToLastSpan = ([^\n;]+);/g, 'setPendingNavToLastSpan($1);');
  }
  if (file === 'main.js') {
    out = out.replace(/\bappState = loadState\(\);/g, 'setAppState(loadState());');
    out = out.replace(/\bactiveSpanIndex = next;/g, 'setActiveSpanIndex(next);');
    out = out.replace(/\bactiveSpanIndex \+= 1;/g, 'setActiveSpanIndex(activeSpanIndex + 1);');
    out = out.replace(/\bactiveSpanIndex -= 1;/g, 'setActiveSpanIndex(activeSpanIndex - 1);');
    out = out.replace(/\bactiveSpanIndex = 0;/g, 'setActiveSpanIndex(0);');
    out = out.replace(/\bpreviewSubStep = ([^\n;]+);/g, 'setPreviewSubStep($1);');
    out = out.replace(/\bcustomHifzPartIndex = ([^\n;]+);/g, 'setCustomHifzPartIndex($1);');
    out = out.replace(/\bpendingNavToLastSpan = ([^\n;]+);/g, 'setPendingNavToLastSpan($1);');
    out = out.replace(/\bstateMutationEpoch \+= 1;/g, 'bumpStateMutationEpoch();');
    out = out.replace(/\blastSpanContextKey = ([^\n;]+);/g, 'setLastSpanContextKey($1);');
    out = out.replace(/\blastCustomHifzContextKey = ([^\n;]+);/g, 'setLastCustomHifzContextKey($1);');
    out = out.replace(/\bactiveHifzListTab = ([^\n;]+);/g, 'setActiveHifzListTabState($1);');
    out = out.replace(/\bselectedScheduleDay = ([^\n;]+);/g, 'setSelectedScheduleDay($1);');
    out = out.replace(/\blockScreenSurfaceEnabled = ([^\n;]+);/g, 'setLockScreenSurfaceEnabledState($1);');
    out = out.replace(/\bnotificationSurfaceEnabled = ([^\n;]+);/g, 'setNotificationSurfaceEnabledState($1);');
  }

  return out;
}

const ALL_EXPORTS = { ...DECL_TO_FILE };
[
  'setAppState', 'withAppState', 'nextRoutineUid', 'setLockScreenSurfaceEnabledState',
  'setNotificationSurfaceEnabledState', 'setStorageWarning', 'setIdbAvailable',
  'setPreviewSubStep', 'setActiveSpanIndex', 'setLastSpanContextKey',
  'setCustomHifzPartIndex', 'setLastCustomHifzContextKey', 'setPendingNavToLastSpan',
  'bumpStateMutationEpoch', 'setLastRenderedSpanMeta', 'setActiveSettingsCategoryState',
  'setActiveHifzListTabState', 'setSelectedScheduleDay'
].forEach((s) => { ALL_EXPORTS[s] = 'state/store.js'; });
ALL_EXPORTS.uiHooks = 'state/ui-hooks.js';

const srcDir = path.join(outRoot, 'src');
fs.mkdirSync(srcDir, { recursive: true });
fs.writeFileSync(path.join(srcDir, 'index.html'), indexHtml, 'utf8');
fs.writeFileSync(path.join(srcDir, 'package.json'), '{\n  "type": "module"\n}\n', 'utf8');

for (const [relCss, cssCode] of Object.entries(cssSplits)) {
  const fullPath = path.join(srcDir, relCss);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, cssCode + '\n', 'utf8');
}

fs.mkdirSync(path.join(srcDir, 'state'), { recursive: true });
fs.writeFileSync(path.join(srcDir, 'state', 'ui-hooks.js'), UI_HOOKS_SRC, 'utf8');

const orderIdx = new Map(MODULE_ORDER.map((f, idx) => [f, idx]));

for (const file of MODULE_ORDER) {
  if (file === 'state/ui-hooks.js') continue;
  const items = fileBuckets[file];
  let body = items.map((it) => {
    if (!it.name || file === 'main.js') return it.code;
    return it.code.replace(
      /^(\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*)(?=(?:async\s+function|function|const|let|var|class)\b)/,
      '$1export '
    );
  }).join('\n\n');

  if (file === 'state/store.js') {
    body += '\n\n' + STORE_SETTERS;
  }

  body = rewriteModuleCode(file, body);

  if (file === 'main.js') {
    const hookReg = `Object.assign(uiHooks, {\n  applyThemePreference,\n  render,\n  syncSettingsDrawerUI,\n  showDrawerToast,\n  maybeRefreshGpsOnBoot,\n  syncBottomNavPill,\n  setSettingsCategory,\n  closePriorJuzPopover\n});\n\n`;
    body = body.replace(/^setAppState\(loadState\(\)\);/m, hookReg + 'setAppState(loadState());');
  }

  const scanBody = stripCommentsAndStringsForScan(body);
  const importsByFile = new Map();
  for (const [sym, owner] of Object.entries(ALL_EXPORTS)) {
    if (owner === file) continue;
    if (orderIdx.get(owner) >= orderIdx.get(file)) continue;
    const re = new RegExp(`(?<![.\\w$])\\b${sym}\\b`);
    if (re.test(scanBody)) {
      if (!importsByFile.has(owner)) importsByFile.set(owner, []);
      importsByFile.get(owner).push(sym);
    }
  }

  const importLines = [];
  for (const owner of MODULE_ORDER) {
    if (!importsByFile.has(owner)) continue;
    const syms = importsByFile.get(owner);
    let relPath = path.relative(path.dirname(file), owner).replace(/\\/g, '/');
    if (!relPath.startsWith('.')) relPath = `./${relPath}`;
    importLines.push(`import { ${syms.join(', ')} } from '${relPath}';`);
  }

  const finalJs = (importLines.length ? importLines.join('\n') + '\n\n' : '') + body + '\n';
  const targetPath = path.join(srcDir, file);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, finalJs, 'utf8');
}

console.log(`Split complete -> ${path.relative(process.cwd(), srcDir) || 'src'}/ (${MODULE_ORDER.length} JS modules, ${cssFileNames.length} CSS files, index.html)`);