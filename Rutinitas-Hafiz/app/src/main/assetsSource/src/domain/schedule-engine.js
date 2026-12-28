import { toMinutes, minutesToHHMM, getLocalDateString, formatDisplayTime } from '../lib/time.js';
import { normalizeLang } from '../i18n/index.js';
import {
  PRIMARY_HIFZ_WINDOW_KEY,
  DEFAULT_MANUAL_PRAYER_TIMES,
  DEFAULT_EVAL_START_TIME,
  DEFAULT_SLEEP_START_TIME,
  MIN_EVAL_START_MINS,
  MAX_EVAL_START_MINS,
  MIN_SLEEP_START_MINS,
  MAX_SLEEP_START_MINS,
  MIN_EVAL_SLEEP_GAP_MINS
} from '../lib/constants.js';
import { normalizeCustomRoutine, getActiveCustomRoutinesForDay, resolveAnchorStartMins, blocksOverlap, getAfterBlockDescendantIds, getEffectiveRoutineDisplay } from './routine-model.js';
import { getActivePrayerTimes } from './prayer-calc.js';
import { deriveActiveFrontier } from './sabaq-engine.js';
import { getSabqiUnits } from './sabqi-engine.js';
import {
  resolveAutoHifzPhase,
  getMaghribManzilWindow,
  getHifzPrescription,
  formatManzilReadingTarget,
  getPrimaryHifzWindowMins,
  getReadingDurationMins
} from './manzil-engine.js';

// [DYNAMIC-WAKE-FAJR] Derive the wake-up boundary from active Fajr time instead of a hardcoded 04:30.
export function getWakeAnchorMins(prayerTimes) {
  const subuhMins = toMinutes((prayerTimes && prayerTimes.subuh) || DEFAULT_MANUAL_PRAYER_TIMES.subuh);
  return Number.isFinite(subuhMins)
    ? Math.max(0, Math.min(1439, Math.round(subuhMins)))
    : toMinutes(DEFAULT_MANUAL_PRAYER_TIMES.subuh);
}

// [ADVANCED-SETTINGS] Mengembalikan batas jam evaluasi & waktu tidur tervalidasi dari state.
export function getDayBounds(state) {
  const ref = state || {};
  let sleepStartMins = toMinutes(ref.sleepStartTime || DEFAULT_SLEEP_START_TIME);
  if (!Number.isFinite(sleepStartMins) || sleepStartMins <= 0) sleepStartMins = toMinutes(DEFAULT_SLEEP_START_TIME);
  sleepStartMins = Math.max(MIN_SLEEP_START_MINS, Math.min(MAX_SLEEP_START_MINS, Math.round(sleepStartMins)));

  let evalStartMins = toMinutes(ref.evalStartTime || DEFAULT_EVAL_START_TIME);
  if (!Number.isFinite(evalStartMins) || evalStartMins <= 0) evalStartMins = toMinutes(DEFAULT_EVAL_START_TIME);
  evalStartMins = Math.max(MIN_EVAL_START_MINS, Math.min(MAX_EVAL_START_MINS, Math.round(evalStartMins)));

  if (evalStartMins > sleepStartMins - MIN_EVAL_SLEEP_GAP_MINS) {
    evalStartMins = sleepStartMins - MIN_EVAL_SLEEP_GAP_MINS;
  }

  const isEn = normalizeLang(ref.language) === 'en';
  const tf = ref.timeFormat === '24h' ? '24h' : '12h';
  const evalStartTime = minutesToHHMM(evalStartMins);
  const sleepStartTime = minutesToHHMM(sleepStartMins);
  const evalStartDisplay = formatDisplayTime(evalStartTime, tf);
  const sleepStartDisplay = formatDisplayTime(sleepStartTime, tf);
  const isHifzActive = Boolean(ref.hifzEnabled);
  const gateWindowMins = Math.max(MIN_EVAL_SLEEP_GAP_MINS, sleepStartMins - evalStartMins);
  const dayCeilingMins = isHifzActive ? evalStartMins : sleepStartMins;
  const dayCeilingClockLabel = isHifzActive ? evalStartDisplay : sleepStartDisplay;
  const dayCeilingLabel = isHifzActive
    ? `${isEn ? 'Evaluation' : 'Evaluasi'} ${evalStartDisplay}`
    : `${isEn ? 'Bedtime' : 'Waktu Tidur'} ${sleepStartDisplay}`;

  return {
    evalStartTime,
    sleepStartTime,
    evalStartMins,
    sleepStartMins,
    gateWindowMins,
    dayCeilingMins,
    dayCeilingLabel,
    dayCeilingClockLabel
  };
}

export function getDailyManzilStatus(state, dateObj = new Date(), hifzOverride = null) {
  if (!state || !state.hifzEnabled) {
    return {
      hasDawnManzil: false,
      hasMaghribManzil: false,
      missingDawnManzil: false,
      missingMaghribManzil: false,
      manzilNotPassed: false
    };
  }
  const hifz = hifzOverride || getHifzPrescription(state, dateObj, 0, false);
  const hasDawnManzil = Boolean(hifz && hifz.steps && hifz.steps[0] && hifz.steps[0].hasManzilTarget);
  const hasMaghribManzil = Boolean(hifz && hifz.maghribPart);
  const hasAnyManzil = hasDawnManzil || hasMaghribManzil;
  const missingDawnManzil = hasDawnManzil && !state.manzilDawnPassedToday;
  const missingMaghribManzil = hasMaghribManzil && !state.manzilMaghribPassedToday;
  const manzilNotPassed = Boolean(hasAnyManzil && (state.manzilFailedToday || missingDawnManzil || missingMaghribManzil));
  return { hasDawnManzil, hasMaghribManzil, missingDawnManzil, missingMaghribManzil, manzilNotPassed };
}

export function getDailySabqiStatus(state) {
  if (!state || !state.hifzEnabled) {
    return { validSabqiCount: 0, sabqiDone: false, missingDawnSabqi: false, sabqiNotPassed: false };
  }
  const frontier = deriveActiveFrontier(state);
  const validSabqiCount = getSabqiUnits(state, frontier.targetRange, frontier).length;
  const dawnCompleted = Array.isArray(state.completedBlocksToday) && state.completedBlocksToday.includes('primary_hifz');
  const sabqiDone = !state.sabqiFailedToday && Boolean(state.sabqiDawnPassedToday || dawnCompleted);
  const missingDawnSabqi = validSabqiCount > 0 && !state.sabqiFailedToday && !sabqiDone;
  const sabqiNotPassed = Boolean(validSabqiCount > 0 && (state.sabqiFailedToday || missingDawnSabqi));
  return { validSabqiCount, sabqiDone, missingDawnSabqi, sabqiNotPassed };
}

export function getLivePrimaryHifzWindow(state, plannedStartMins, plannedEndMins, now, isToday, completedSet, hifz) {
  if (!isToday || completedSet.has('primary_hifz')) {
    return { startMins: plannedStartMins, endMins: plannedEndMins, shiftMins: 0, isCompleted: isToday && completedSet.has('primary_hifz'), isRunning: false };
  }

  const nowMins = now.getHours() * 60 + now.getMinutes();
  const winRec = state.blockTimers && (
    state.blockTimers[PRIMARY_HIFZ_WINDOW_KEY] || (!state.hifzEnabled && state.blockTimers.primary_hifz)
  );
  const stepIdx = Math.min(state.primarySubStep, hifz.totalSteps - 1);
  const remStepsMins = hifz.steps.slice(stepIdx).reduce((sum, s) => sum + (s.durationMins || 30), 0);
  const futureStepsMins = hifz.steps.slice(stepIdx + 1).reduce((sum, s) => sum + (s.durationMins || 30), 0);

  if (winRec && Number.isFinite(Number(winRec.startedAtMs))) {
    const startedDt = new Date(Number(winRec.startedAtMs));
    const startedMins = startedDt.getHours() * 60 + startedDt.getMinutes();
    const stepRec = state.blockTimers && (
      state.blockTimers[`primary_hifz_step_${stepIdx}`]
      || (!state.hifzEnabled && state.blockTimers.primary_hifz)
    );

    let liveFloorEnd;
    if (stepRec && Number.isFinite(Number(stepRec.startedAtMs))) {
      const stepStartedDt = new Date(Number(stepRec.startedAtMs));
      const stepStartedMins = stepStartedDt.getHours() * 60 + stepStartedDt.getMinutes();
      const stepPlannedDurMins = Math.ceil((Number(stepRec.durSecs) || remStepsMins * 60) / 60);
      liveFloorEnd = Math.max(stepStartedMins + stepPlannedDurMins, nowMins) + futureStepsMins;
    } else {
      const hasCarried = state.hifzEnabled
        && state.hifzCarriedRemainingSecs !== null
        && state.hifzCarriedRemainingSecs !== undefined
        && Number.isFinite(Number(state.hifzCarriedRemainingSecs));
      const waitMins = hasCarried ? Math.ceil(Number(state.hifzCarriedRemainingSecs) / 60) : remStepsMins;
      liveFloorEnd = nowMins + waitMins;
    }

    const minDurationMins = Math.max(0, plannedEndMins - plannedStartMins);
    const projectedEnd = Math.max(startedMins + minDurationMins, liveFloorEnd);
    return { startMins: startedMins, endMins: projectedEnd, shiftMins: Math.max(0, startedMins - plannedStartMins), isCompleted: false, isRunning: true };
  }

  const plannedWindowDur = Math.max(0, plannedEndMins - plannedStartMins);
  const effectiveStart = Math.max(plannedStartMins, nowMins);
  const effectiveEnd = effectiveStart + (stepIdx === 0 ? plannedWindowDur : remStepsMins);
  return { startMins: effectiveStart, endMins: effectiveEnd, shiftMins: Math.max(0, effectiveStart - plannedStartMins), isCompleted: false, isRunning: false };
}

// [PERF-SCHEDULE-LRU] 4-entry LRU cache keyed strictly by (stateRef, dateStr, minuteOfDay, manzilAhead, Boolean(isPreview)).
const DAILY_SCHEDULE_CACHE_LIMIT = 4;
const dailyScheduleCache = [];

function buildDailyScheduleUncached(state, dateObj = new Date(), manzilAhead = 0, isPreview = false) {
  const refState = state || {};
  const isEn = normalizeLang(refState.language) === 'en';
  const tf = refState.timeFormat === '24h' ? '24h' : '12h';
  const fmtM = (mins) => formatDisplayTime(minutesToHHMM(mins), tf);
  // [PURE-DOMAIN-DATE] Schedule evaluation depends strictly on (state, dateObj) without implicit wall-clock reads.
  const isLiveSchedule = !isPreview;
  const sameCompletedDate = !isPreview && getLocalDateString(dateObj) === refState.completedDate;
  const nowMins = isPreview ? 0 : (dateObj.getHours() * 60 + dateObj.getMinutes());
  const completedSet = sameCompletedDate ? new Set(refState.completedBlocksToday || []) : new Set();

  const isHifzActive = Boolean(refState.hifzEnabled);
  const bounds = getDayBounds(refState);
  const prayerTimes = getActivePrayerTimes(refState, dateObj);
  const activePhase = resolveAutoHifzPhase(refState);
  const hifz = getHifzPrescription(refState, dateObj, manzilAhead, isPreview);
  const magWin = getMaghribManzilWindow(prayerTimes);
  const gateCeilingMins = bounds.dayCeilingMins;
  const ceilingLabel = bounds.dayCeilingLabel;
  const ceilingClockLabel = bounds.dayCeilingClockLabel;
  const dawnDurMins = isHifzActive ? getPrimaryHifzWindowMins(refState) : getReadingDurationMins(refState);
  const plannedHifzStartMins = toMinutes(hifz.windowStart);
  const plannedHifzEndMins = plannedHifzStartMins + dawnDurMins;
  const liveHifz = getLivePrimaryHifzWindow(refState, plannedHifzStartMins, plannedHifzEndMins, dateObj, isLiveSchedule, completedSet, hifz);

  const primaryHifzBlock = {
    id: 'primary_hifz',
    layer: 'hifz',
    start: minutesToHHMM(liveHifz.startMins),
    end: minutesToHHMM(liveHifz.endMins),
    origStart: minutesToHHMM(plannedHifzStartMins),
    origEnd: minutesToHHMM(plannedHifzEndMins),
    origStartMins: plannedHifzStartMins,
    origEndMins: plannedHifzEndMins,
    startMins: liveHifz.startMins,
    endMins: liveHifz.endMins,
    windowMins: liveHifz.endMins - liveHifz.startMins,
    origWindowMins: dawnDurMins,
    durationMins: dawnDurMins,
    origDurationMins: dawnDurMins,
    effectiveDurationMins: dawnDurMins,
    shiftMins: liveHifz.shiftMins,
    compressedFromMins: null,
    isDeferred: false,
    isCompleted: liveHifz.isCompleted,
    isFlexible: true,
    startGated: true,
    conflictPolicy: 'strict',
    title: isHifzActive
      ? (isEn ? "Fajr Qur'an Memorization" : 'Hafalan Al-Quran Subuh')
      : (isEn ? "Fajr Qur'an Reading" : 'Bacaan Al-Quran Subuh'),
    protocol: isHifzActive
      ? (isEn
          ? `Complete Manzil, Sabqi & Sabaq in order (${dawnDurMins} minutes). Keep phone distractions away until finished.`
          : `Selesaikan Manzil, Sabqi & Sabaq secara berurutan (${dawnDurMins} menit). Tanpa distraksi ponsel sebelum tuntas.`)
      : (isEn
          ? "Read today's Qur'an target calmly with focus."
          : 'Baca target Al-Qur\'an hari ini dengan tartil dan fokus.'),
    hifzTarget: isHifzActive ? null : hifz.targetShort,
    hifzTargetStart: isHifzActive ? null : (hifz.targetStart || null),
    hifzTargetStartSub: isHifzActive ? null : (hifz.targetStartSub || null),
    hifzTargetFinish: isHifzActive ? null : (hifz.targetFinish || null),
    hifzTargetFinishSub: isHifzActive ? null : (hifz.targetFinishSub || null),
    hifzTargetSpans: isHifzActive ? [] : (Array.isArray(hifz.targetSpans) ? hifz.targetSpans : []),
    isPrimaryHifz: isHifzActive
  };

  const resolvedMap = { primary_hifz: primaryHifzBlock };
  const conflicts = [];
  const skippedBlocks = [];
  const deferredBlocks = [];

  let maghribBlock = null;
  if (isHifzActive && hifz.maghribPart) {
    const magBlockId = activePhase === 'high' ? 'hv_maghrib_manzil' : 'lv_maghrib_manzil';
    const magStartMins = magWin.startMins;
    const magDur = magWin.durationMins;
    maghribBlock = {
      id: magBlockId,
      layer: 'hifz',
      origStartMins: magStartMins,
      origEndMins: magStartMins + magDur,
      startMins: magStartMins,
      endMins: magStartMins + magDur,
      windowMins: magDur,
      origWindowMins: magDur,
      durationMins: magDur,
      origDurationMins: magDur,
      effectiveDurationMins: magDur,
      shiftMins: 0,
      compressedFromMins: null,
      isDeferred: false,
      isCompleted: sameCompletedDate && completedSet.has(magBlockId),
      isFlexible: true,
      startGated: true,
      conflictPolicy: 'shift',
      title: `${isEn ? 'Maghrib Manzil' : 'Manzil Maghrib'} · ${hifz.maghribPart.label}`,
      protocol: hifz.maghribPart.partialCue ? `${isEn ? 'Maghrib Manzil' : 'Manzil Maghrib'} · ${hifz.maghribPart.partialCue}` : '',
      hifzTarget: formatManzilReadingTarget(hifz.maghribPart.label, hifz.maghribPart.pages, hifz.maghribPart.ayahRange, normalizeLang(refState.language)),
      hifzTargetStart: hifz.maghribPart.startText || null,
      hifzTargetStartSub: hifz.maghribPart.startSub || null,
      hifzTargetFinish: hifz.maghribPart.finishText || null,
      hifzTargetFinishSub: hifz.maghribPart.finishSub || null,
      hifzTargetSpans: Array.isArray(hifz.maghribPart.spans) ? hifz.maghribPart.spans : []
    };
    resolvedMap[magBlockId] = maghribBlock;
  }

  const rawCustomUnsorted = getActiveCustomRoutinesForDay(refState, dateObj);
  const rawById = new Map(rawCustomUnsorted.map((r) => [r.id, r]));
  const leadsToSelfCycle = (startId) => {
    const startObj = rawById.get(startId);
    let cur = startObj && startObj.anchor && startObj.anchor.type === 'after_block' ? startObj.anchor.blockId : null;
    const seen = new Set([startId]);
    while (cur && rawById.has(cur)) {
      if (cur === startId) return true;
      if (seen.has(cur)) return false;
      seen.add(cur);
      const obj = rawById.get(cur);
      cur = obj && obj.anchor && obj.anchor.type === 'after_block' ? obj.anchor.blockId : null;
    }
    return false;
  };
  const rawCustom = [];
  const remainingCustom = [...rawCustomUnsorted];
  const knownIds = new Set(Object.keys(resolvedMap));
  while (remainingCustom.length > 0) {
    let idx = remainingCustom.findIndex(
      (r) => !r.anchor || r.anchor.type !== 'after_block' || knownIds.has(r.anchor.blockId) || (r.anchor.blockId === 'hv_maghrib_manzil' && knownIds.has('lv_maghrib_manzil'))
    );
    if (idx < 0) idx = remainingCustom.findIndex((r) => leadsToSelfCycle(r.id));
    const next = idx >= 0 ? remainingCustom.splice(idx, 1)[0] : remainingCustom.shift();
    rawCustom.push(next);
    knownIds.add(next.id);
  }

  const allCustomNormMap = {};
  (refState.customRoutines || []).map(normalizeCustomRoutine).forEach((r) => { allCustomNormMap[r.id] = r; });
  const skippedCustomReasons = {};
  const isInActiveCycle = (startId, bid) => {
    let cur = bid;
    const seen = new Set([startId]);
    while (cur) {
      if (cur === startId) return true;
      if (seen.has(cur) || skippedCustomReasons[cur]) return false;
      const p = allCustomNormMap[cur];
      if (!p || !p.enabled || !p.daysOfWeek.includes(dateObj.getDay())) return false;
      seen.add(cur);
      if (!p.anchor || p.anchor.type !== 'after_block') return false;
      cur = p.anchor.blockId;
    }
    return false;
  };
  const resolvePreviewStartForSkipped = (blk, depth = 0) => {
    if (depth > 20 || !blk || !blk.anchor) return toMinutes('09:00');
    if (blk.anchor.type !== 'after_block') return resolveAnchorStartMins(blk, prayerTimes, resolvedMap, liveHifz.endMins);
    const bid = blk.anchor.blockId;
    const activeRef = resolvedMap[bid] || (bid === 'hv_maghrib_manzil' ? resolvedMap.lv_maghrib_manzil : null);
    if (activeRef) return activeRef.endMins + (Number(blk.anchor.offsetMins) || 0);
    if (bid === 'hv_maghrib_manzil' || bid === 'lv_maghrib_manzil') {
      return toMinutes(prayerTimes.maghrib || '18:00') + 20 + (Number(blk.anchor.offsetMins) || 0);
    }
    const parentDef = allCustomNormMap[bid];
    if (!parentDef) return liveHifz.endMins + (Number(blk.anchor.offsetMins) || 0);
    const pStart = resolvePreviewStartForSkipped(parentDef, depth + 1);
    return pStart + parentDef.windowMins + (Number(blk.anchor.offsetMins) || 0);
  };

  const resolvedCustom = [];
  rawCustom.forEach((blk) => {
    if (blk.anchor && blk.anchor.type === 'after_block') {
      const bid = blk.anchor.blockId;
      const isBuiltInHifz = bid === 'primary_hifz' || bid === 'hv_maghrib_manzil' || bid === 'lv_maghrib_manzil';
      const refActive = resolvedMap[bid] || (bid === 'hv_maghrib_manzil' ? resolvedMap.lv_maghrib_manzil : null);
      if (!isBuiltInHifz && !refActive && !isInActiveCycle(blk.id, bid)) {
        const parentDef = allCustomNormMap[bid];
        const parentTitle = parentDef ? getEffectiveRoutineDisplay(refState, parentDef).title : '';
        let reason;
        if (!parentDef) reason = isEn ? 'Parent activity not found' : 'Aktivitas induk tidak ditemukan';
        else if (!parentDef.enabled) reason = isEn ? `Parent activity "${parentTitle}" is disabled` : `Aktivitas induk "${parentTitle}" nonaktif`;
        else if (!parentDef.daysOfWeek.includes(dateObj.getDay())) reason = isEn ? `Parent activity "${parentTitle}" is not scheduled today` : `Aktivitas induk "${parentTitle}" tidak terjadwal hari ini`;
        else if (skippedCustomReasons[bid]) reason = isEn ? `Following skipped "${parentTitle}"` : `Mengikuti "${parentTitle}" yang dilewati`;
        else reason = isEn ? `Parent activity "${parentTitle}" is unavailable` : `Aktivitas induk "${parentTitle}" tidak tersedia`;
        const previewStart = resolvePreviewStartForSkipped(blk);
        const dispSkipped = getEffectiveRoutineDisplay(refState, blk);
        skippedCustomReasons[blk.id] = reason;
        skippedBlocks.push({
          id: blk.id,
          title: dispSkipped.title,
          layer: blk.layer,
          origStart: minutesToHHMM(previewStart),
          origEnd: minutesToHHMM(previewStart + blk.windowMins),
          isParentSkipped: true,
          reason
        });
        return;
      }
    }
    const sMins = resolveAnchorStartMins(blk, prayerTimes, resolvedMap, liveHifz.endMins);
    const eMins = sMins + blk.windowMins;
    const disp = getEffectiveRoutineDisplay(refState, blk);
    const item = {
      ...blk,
      title: disp.title,
      protocol: disp.protocol,
      layer: 'custom',
      origStartMins: sMins,
      origEndMins: eMins,
      startMins: sMins,
      endMins: eMins,
      origWindowMins: blk.windowMins,
      origDurationMins: blk.durationMins,
      effectiveDurationMins: blk.durationMins,
      shiftMins: 0,
      compressedFromMins: null,
      isDeferred: false,
      isCompleted: sameCompletedDate && completedSet.has(blk.id),
      hifzTarget: blk.includeHifzTarget ? hifz.targetShort : null,
      hifzTargetStart: blk.includeHifzTarget ? (hifz.targetStart || null) : null,
      hifzTargetStartSub: blk.includeHifzTarget ? (hifz.targetStartSub || null) : null,
      hifzTargetFinish: blk.includeHifzTarget ? (hifz.targetFinish || null) : null,
      hifzTargetFinishSub: blk.includeHifzTarget ? (hifz.targetFinishSub || null) : null,
      hifzTargetSpans: blk.includeHifzTarget && Array.isArray(hifz.targetSpans) ? hifz.targetSpans : []
    };
    resolvedMap[item.id] = item;
    resolvedCustom.push(item);
  });

  const primaryHifzDescendants = getAfterBlockDescendantIds(refState, 'primary_hifz');
  const layerRank = { hifz: 0, custom: 1 };
  const initialPrimarySnap = { ...primaryHifzBlock };
  const initialMaghribSnap = maghribBlock ? { ...maghribBlock } : null;
  const initialCustomSnaps = resolvedCustom.map((item) => ({ ...item }));
  const initialSkippedSnaps = [...skippedBlocks];
  const forcedSkippedById = {};
  let compressionRatio = 1.0;
  let trimmedPct = 0;
  let nonDeferredConflicts = [];
  let activeDayBlocks = [];
  let keptSkipIfBusy = [];

  for (let layoutPass = 0; layoutPass <= resolvedCustom.length; layoutPass += 1) {
    Object.assign(primaryHifzBlock, initialPrimarySnap);
    resolvedMap.primary_hifz = primaryHifzBlock;
    if (maghribBlock && initialMaghribSnap) {
      Object.assign(maghribBlock, initialMaghribSnap);
      resolvedMap[maghribBlock.id] = maghribBlock;
    }
    resolvedCustom.forEach((item, idx) => {
      Object.assign(item, initialCustomSnaps[idx]);
      resolvedMap[item.id] = item;
    });
    conflicts.length = 0;
    deferredBlocks.length = 0;
    skippedBlocks.length = 0;
    skippedBlocks.push(...initialSkippedSnaps);

    if (!liveHifz.isCompleted && !liveHifz.isRunning) {
      const strictBlocks = resolvedCustom.filter((b) =>
        !b.isCompleted && b.conflictPolicy === 'strict' && !primaryHifzDescendants.has(b.id) && !forcedSkippedById[b.id]
      );
      const hifzDur = primaryHifzBlock.endMins - primaryHifzBlock.startMins;
      const originalHifzStartMins = primaryHifzBlock.startMins;
      let sMins = originalHifzStartMins;
      let guard = 0;
      while (guard < 60) {
        const hits = strictBlocks.filter((o) => blocksOverlap(sMins, sMins + hifzDur, o.startMins, o.endMins));
        if (hits.length === 0) break;
        sMins = Math.max(...hits.map((o) => o.endMins));
        guard += 1;
      }
      if (sMins > originalHifzStartMins && sMins + hifzDur > gateCeilingMins) {
        const originalHits = strictBlocks.filter((o) =>
          blocksOverlap(originalHifzStartMins, originalHifzStartMins + hifzDur, o.startMins, o.endMins)
        );
        conflicts.push(isEn
          ? `${primaryHifzBlock.title} conflicts with ${originalHits.length} fixed ${originalHits.length === 1 ? 'activity' : 'activities'}; not shifted past ${isHifzActive ? `evaluation ${formatDisplayTime(bounds.evalStartTime, tf)}` : `bedtime ${formatDisplayTime(bounds.sleepStartTime, tf)}`}`
          : `${primaryHifzBlock.title} berbenturan dengan ${originalHits.length} aktivitas tetap; jadwal tidak digeser melewati ${isHifzActive ? `evaluasi ${formatDisplayTime(bounds.evalStartTime, tf)}` : `waktu tidur ${formatDisplayTime(bounds.sleepStartTime, tf)}`}`);
        sMins = originalHifzStartMins;
      }
      if (sMins !== primaryHifzBlock.startMins) {
        primaryHifzBlock.startMins = sMins;
        primaryHifzBlock.endMins = sMins + hifzDur;
        primaryHifzBlock.start = minutesToHHMM(sMins);
        primaryHifzBlock.end = minutesToHHMM(sMins + hifzDur);
        primaryHifzBlock.shiftMins = Math.max(0, sMins - plannedHifzStartMins);
        const shiftedIds = new Set(['primary_hifz']);
        resolvedCustom.forEach((item) => {
          if (item.anchor && item.anchor.type === 'after_block') {
            const refId = item.anchor.blockId;
            const refBlock = resolvedMap[refId] || (refId === 'hv_maghrib_manzil' ? resolvedMap.lv_maghrib_manzil : null);
            if (refBlock && shiftedIds.has(refBlock.id)) {
              const newStart = refBlock.endMins + (Number(item.anchor.offsetMins) || 0);
              item.origStartMins = newStart;
              item.origEndMins = newStart + item.windowMins;
              item.startMins = newStart;
              item.endMins = newStart + item.windowMins;
              shiftedIds.add(item.id);
            }
          }
        });
      }
    }

    if (!liveHifz.isCompleted && primaryHifzBlock.endMins > gateCeilingMins) {
      conflicts.push(isEn
        ? `${primaryHifzBlock.title} (${fmtM(primaryHifzBlock.startMins)}–${fmtM(primaryHifzBlock.endMins)}) passes ${ceilingLabel}`
        : `${primaryHifzBlock.title} (${fmtM(primaryHifzBlock.startMins)}–${fmtM(primaryHifzBlock.endMins)}) melewati ${ceilingLabel}`);
    }

    const candidates = [...(maghribBlock ? [maghribBlock] : []), ...resolvedCustom];
    const fixedObstacles = [];
    if (!liveHifz.isCompleted) {
      fixedObstacles.push({ id: 'primary_hifz', title: primaryHifzBlock.title, startMins: primaryHifzBlock.startMins, endMins: primaryHifzBlock.endMins, isStrict: true, isRunning: Boolean(liveHifz.isRunning) });
    }

    const skippedTitleById = {};
    skippedBlocks.forEach((s) => { skippedTitleById[s.id] = s.title; });
    const strictPlaced = [];
    const strictFixedCandidates = [];
    const strictFlexCandidates = [];
    const runningFlexPlaced = [];
    const completedPlaced = [];
    const shiftPool = [];
    const skipIfBusyPool = [];

    candidates.forEach((blk) => {
      if (blk.isCompleted) { completedPlaced.push(blk); return; }
      if (forcedSkippedById[blk.id]) {
        const dispForced = getEffectiveRoutineDisplay(refState, blk);
        skippedTitleById[blk.id] = dispForced.title;
        skippedBlocks.push({
          id: blk.id,
          title: dispForced.title,
          layer: blk.layer,
          origStart: minutesToHHMM(blk.origStartMins),
          origEnd: minutesToHHMM(blk.origEndMins),
          isParentSkipped: true,
          reason: forcedSkippedById[blk.id]
        });
        return;
      }
      if (blk.conflictPolicy === 'skip_if_busy') { skipIfBusyPool.push({ ...blk, conflictPolicy: 'skip_if_busy' }); return; }
      if (blk.conflictPolicy === 'strict') {
        if (blk.isFlexible) strictFlexCandidates.push(blk);
        else strictFixedCandidates.push(blk);
        return;
      }

      const runRec = sameCompletedDate && refState.blockTimers && refState.blockTimers[blk.id];
      if (runRec && Number.isFinite(Number(runRec.startedAtMs))) {
        const startedDt = new Date(runRec.startedAtMs);
        const sMins = startedDt.getHours() * 60 + startedDt.getMinutes();
        const durMins = Math.max(1, Math.ceil((Number(runRec.durSecs) || blk.durationMins * 60) / 60));
        const eMins = Math.max(nowMins + 1, sMins + durMins);
        blk.startMins = sMins;
        blk.endMins = eMins;
        blk.windowMins = eMins - sMins;
        blk.shiftMins = Math.max(0, sMins - blk.origStartMins);
        fixedObstacles.push({ id: blk.id, title: blk.title, startMins: sMins, endMins: eMins, isStrict: false });
        runningFlexPlaced.push(blk);
        return;
      }
      shiftPool.push(blk);
    });

    strictFixedCandidates.forEach((blk) => {
      const hit = fixedObstacles.find(
        (obs) => !(obs.id === 'primary_hifz' && !obs.isRunning) && blocksOverlap(blk.startMins, blk.endMins, obs.startMins, obs.endMins)
      );
      if (hit) {
        conflicts.push(isEn
          ? `${blk.title} (${fmtM(blk.startMins)}–${fmtM(blk.endMins)}) overlaps with ${hit.title} (${fmtM(hit.startMins)}–${fmtM(hit.endMins)})`
          : `${blk.title} (${fmtM(blk.startMins)}–${fmtM(blk.endMins)}) bertabrakan dengan ${hit.title} (${fmtM(hit.startMins)}–${fmtM(hit.endMins)})`);
      }
      fixedObstacles.push({ id: blk.id, title: blk.title, startMins: blk.startMins, endMins: blk.endMins, isStrict: true });
      strictPlaced.push(blk);
    });

    strictFlexCandidates.sort((a, b) => a.origStartMins - b.origStartMins).forEach((blk) => {
      const s = blk.origStartMins;
      const origWin = blk.origWindowMins;
      const origEnd = s + origWin;
      const minFloor = Math.min(origWin, Math.max(10, Math.round(origWin * 0.25)));
      const laterStarts = fixedObstacles
        .filter((obs) => !(obs.id === 'primary_hifz' && !obs.isRunning) && obs.startMins >= s + minFloor && obs.startMins < origEnd)
        .map((obs) => obs.startMins);
      const maxCap = Math.min(gateCeilingMins, ...laterStarts);
      let targetWin = origWin;
      if (origEnd > maxCap) {
        targetWin = maxCap - s >= minFloor ? Math.max(minFloor, maxCap - s) : minFloor;
      }
      const e = s + targetWin;
      const ratio = targetWin / Math.max(1, origWin);
      const durFloor = Math.min(targetWin, blk.origDurationMins, 10);
      const scaledDur = blk.origDurationMins >= origWin
        ? targetWin
        : Math.max(durFloor, Math.min(targetWin, blk.origDurationMins, Math.round(blk.origDurationMins * ratio)));
      const hit = fixedObstacles.find(
        (obs) => !(obs.id === 'primary_hifz' && !obs.isRunning) && blocksOverlap(s, e, obs.startMins, obs.endMins)
      );
      if (hit) {
        conflicts.push(isEn
          ? `${blk.title} (${fmtM(s)}–${fmtM(e)}) overlaps with ${hit.title} (${fmtM(hit.startMins)}–${fmtM(hit.endMins)})`
          : `${blk.title} (${fmtM(s)}–${fmtM(e)}) bertabrakan dengan ${hit.title} (${fmtM(hit.startMins)}–${fmtM(hit.endMins)})`);
      }
      if (e > gateCeilingMins) {
        conflicts.push(isEn
          ? `${blk.title} (${fmtM(s)}–${fmtM(e)}) passes ${ceilingLabel} even after trimming`
          : `${blk.title} (${fmtM(s)}–${fmtM(e)}) melewati ${ceilingLabel} meski sudah dipangkas`);
      }
      blk.startMins = s;
      blk.endMins = e;
      blk.windowMins = targetWin;
      blk.effectiveDurationMins = scaledDur;
      blk.compressedFromMins = targetWin < origWin ? origWin : null;
      if (blk.compressedFromMins) {
        const shiftedChildIds = new Set([blk.id]);
        [...shiftPool, ...skipIfBusyPool].forEach((child) => {
          if (child.anchor && child.anchor.type === 'after_block' && shiftedChildIds.has(child.anchor.blockId)) {
            const refB = resolvedMap[child.anchor.blockId];
            if (refB) {
              const newS = refB.endMins + (Number(child.anchor.offsetMins) || 0);
              child.origStartMins = newS;
              child.origEndMins = newS + child.windowMins;
              child.startMins = newS;
              child.endMins = newS + child.windowMins;
              shiftedChildIds.add(child.id);
            }
          }
        });
      }
      fixedObstacles.push({ id: blk.id, title: blk.title, startMins: s, endMins: e, isStrict: true });
      strictPlaced.push(blk);
    });

    shiftPool.sort((a, b) => (a.origStartMins - b.origStartMins) || ((layerRank[a.layer] ?? 9) - (layerRank[b.layer] ?? 9)));
    const basePlacedForAnchors = [primaryHifzBlock, ...completedPlaced, ...strictPlaced, ...runningFlexPlaced];

    function packShiftPool(blocks, scaleFactor) {
      const obsList = fixedObstacles.map((o) => ({ ...o }));
      const endById = {};
      basePlacedForAnchors.forEach((b) => { endById[b.id] = b.endMins; });

      const baseOrder = blocks.filter((b) => !(b.anchor && b.anchor.type === 'after_block'));
      const depRemaining = blocks.filter((b) => b.anchor && b.anchor.type === 'after_block');
      const resolvedOrderIds = new Set([...Object.keys(endById), ...baseOrder.map((b) => b.id)]);
      const depOrdered = [];
      while (depRemaining.length > 0) {
        const idx = depRemaining.findIndex((b) => {
          const bid = b.anchor && b.anchor.blockId;
          return !depRemaining.some((o) => o.id === bid || (bid === 'hv_maghrib_manzil' && o.id === 'lv_maghrib_manzil')) || resolvedOrderIds.has(bid) || (bid === 'hv_maghrib_manzil' && resolvedOrderIds.has('lv_maghrib_manzil'));
        });
        const picked = idx >= 0 ? depRemaining.splice(idx, 1)[0] : depRemaining.shift();
        depOrdered.push(picked);
        resolvedOrderIds.add(picked.id);
      }
      const ordered = [...baseOrder, ...depOrdered];
      const transitionPad = scaleFactor < 0.9999 ? 0 : 5;
      const packedMap = new Map();

      ordered.forEach((blk) => {
        const canTrim = Boolean(blk.isFlexible);
        const minFloor = Math.min(blk.origWindowMins, Math.max(10, Math.round(blk.origWindowMins * 0.25)));
        const targetWin = (!canTrim || scaleFactor >= 0.9999) ? blk.origWindowMins : Math.max(minFloor, Math.round(blk.origWindowMins * scaleFactor));

        let baseStart = blk.origStartMins;
        if (blk.anchor && blk.anchor.type === 'after_block') {
          const refEnd = endById[blk.anchor.blockId] ?? (blk.anchor.blockId === 'hv_maghrib_manzil' ? endById.lv_maghrib_manzil : undefined);
          if (typeof refEnd === 'number') baseStart = Math.max(blk.origStartMins, refEnd + (Number(blk.anchor.offsetMins) || 0));
        }

        let curStart = (isLiveSchedule && blk.startGated) ? Math.max(baseStart, nowMins) : baseStart;
        let guard = 0;
        while (guard < 60) {
          const overlapping = obsList.filter((o) => blocksOverlap(curStart, curStart + targetWin, o.startMins, o.endMins));
          if (overlapping.length === 0) break;
          curStart = Math.max(...overlapping.map((o) => o.endMins)) + transitionPad;
          guard += 1;
        }

        const curEnd = curStart + targetWin;
        obsList.push({ id: blk.id, title: blk.title, startMins: curStart, endMins: curEnd, isStrict: false });
        endById[blk.id] = curEnd;

        const ratio = targetWin / Math.max(1, blk.origWindowMins);
        const durFloor = Math.min(targetWin, blk.origDurationMins, 10);
        const scaledDur = blk.origDurationMins >= blk.origWindowMins
          ? targetWin
          : Math.max(durFloor, Math.min(targetWin, blk.origDurationMins, Math.round(blk.origDurationMins * ratio)));

        packedMap.set(blk.id, {
          ...blk,
          startMins: curStart,
          endMins: curEnd,
          windowMins: targetWin,
          effectiveDurationMins: scaledDur,
          shiftMins: Math.max(0, curStart - blk.origStartMins),
          compressedFromMins: targetWin < blk.origWindowMins ? blk.origWindowMins : null,
          isDeferred: curEnd > gateCeilingMins
        });
      });

      return blocks.map((blk) => packedMap.get(blk.id));
    }

    function fitShiftPool(pool) {
      const hasTrimmable = pool.some((b) => Boolean(b.isFlexible));
      const pUncomp = packShiftPool(pool, 1.0);
      const maxUncomp = pUncomp.reduce((mx, b) => Math.max(mx, b.endMins), 0);
      if (!pool.length || !hasTrimmable || maxUncomp <= gateCeilingMins) return pUncomp;
      const pMin = packShiftPool(pool, 0.0);
      const maxMin = pMin.reduce((mx, b) => Math.max(mx, b.endMins), 0);
      if (maxMin <= gateCeilingMins) {
        let lo = 0.0;
        let hi = 1.0;
        for (let iter = 0; iter < 24; iter++) {
          const mid = (lo + hi) / 2;
          const attempt = packShiftPool(pool, mid);
          const attemptMaxEnd = attempt.reduce((mx, b) => Math.max(mx, b.endMins), 0);
          if (attemptMaxEnd <= gateCeilingMins) lo = mid;
          else hi = mid;
        }
        return packShiftPool(pool, lo);
      }
      const fitIds = new Set(pMin.filter((b) => !b.isDeferred).map((b) => b.id));
      if (fitIds.size === 0 || fitIds.size === pool.length) return pMin;
      const fitBlocks = pool.filter((b) => fitIds.has(b.id));
      const pFit = fitShiftPool(fitBlocks);
      const byId = new Map(pFit.map((b) => [b.id, b]));
      return pool.map((b) => byId.get(b.id) || pMin.find((x) => x.id === b.id));
    }

    const packedShift = fitShiftPool(shiftPool);
    nonDeferredConflicts = [...conflicts];

    packedShift.forEach((b) => {
      if (b.isDeferred) {
        deferredBlocks.push({
          ...b,
          start: minutesToHHMM(b.startMins),
          end: minutesToHHMM(b.endMins),
          origStart: b.origStart || minutesToHHMM(b.origStartMins ?? b.startMins),
          origEnd: b.origEnd || minutesToHHMM(b.origEndMins ?? b.endMins)
        });
        conflicts.push(isEn
          ? `${b.title} (${fmtM(b.startMins)}–${fmtM(b.endMins)}) exceeds bedtime (${ceilingClockLabel})${b.compressedFromMins ? ' even after trimming' : ''}`
          : `${b.title} (${fmtM(b.startMins)}–${fmtM(b.endMins)}) melebihi waktu tidur (${ceilingClockLabel})${b.compressedFromMins ? ' meski sudah dipangkas' : ''}`);
      }
    });

    activeDayBlocks = [
      primaryHifzBlock,
      ...completedPlaced,
      ...strictPlaced,
      ...runningFlexPlaced,
      ...packedShift.filter((b) => !b.isDeferred)
    ];

    keptSkipIfBusy = [];
    const placedByIdForSkip = {};
    activeDayBlocks.forEach((b) => { placedByIdForSkip[b.id] = b; });
    deferredBlocks.forEach((b) => { placedByIdForSkip[b.id] = b; });

    const orderedSkipPool = [];
    const skipRem = [...skipIfBusyPool].sort((a, b) => a.origStartMins - b.origStartMins);
    const skipKnown = new Set(Object.keys(placedByIdForSkip).concat(Object.keys(skippedTitleById)));
    while (skipRem.length > 0) {
      const idx = skipRem.findIndex((b) =>
        !b.anchor || b.anchor.type !== 'after_block' || skipKnown.has(b.anchor.blockId) || (b.anchor.blockId === 'hv_maghrib_manzil' && skipKnown.has('lv_maghrib_manzil'))
      );
      const picked = idx >= 0 ? skipRem.splice(idx, 1)[0] : skipRem.shift();
      orderedSkipPool.push(picked);
      skipKnown.add(picked.id);
    }

    orderedSkipPool.forEach((blk) => {
      if (blk.anchor && blk.anchor.type === 'after_block') {
        const bid = blk.anchor.blockId;
        const mappedSkippedTitle = skippedTitleById[bid] || (bid === 'hv_maghrib_manzil' ? skippedTitleById.lv_maghrib_manzil : null);
        if (mappedSkippedTitle) {
          skippedTitleById[blk.id] = blk.title;
          skippedBlocks.push({
            id: blk.id,
            title: blk.title,
            layer: blk.layer,
            origStart: minutesToHHMM(blk.origStartMins),
            origEnd: minutesToHHMM(blk.origEndMins),
            isParentSkipped: true,
            reason: isEn
              ? `Following skipped "${mappedSkippedTitle}"`
              : `Mengikuti "${mappedSkippedTitle}" yang dilewati`
          });
          return;
        }
        const parentPlaced = placedByIdForSkip[bid] || (bid === 'hv_maghrib_manzil' ? placedByIdForSkip.lv_maghrib_manzil : null);
        if (parentPlaced) {
          const updatedStart = parentPlaced.endMins + (Number(blk.anchor.offsetMins) || 0);
          blk.origStartMins = updatedStart;
          blk.origEndMins = updatedStart + blk.windowMins;
          blk.startMins = updatedStart;
          blk.endMins = updatedStart + blk.windowMins;
        }
      }
      const activeCheckPool = [...activeDayBlocks, ...keptSkipIfBusy].filter((placed) => !placed.isCompleted);
      if (blk.isFlexible) {
        const minFloor = Math.min(blk.origWindowMins, Math.max(10, Math.round(blk.origWindowMins * 0.25)));
        const hits = activeCheckPool.filter((placed) => blocksOverlap(blk.origStartMins, blk.origEndMins, placed.startMins, placed.endMins));
        const headHit = hits.find((placed) => placed.startMins < blk.origStartMins + minFloor);
        if (headHit) {
          skippedTitleById[blk.id] = blk.title;
          skippedBlocks.push({
            id: blk.id,
            title: blk.title,
            layer: blk.layer,
            origStart: minutesToHHMM(blk.origStartMins),
            origEnd: minutesToHHMM(blk.origEndMins),
            reason: isEn ? `Busy with ${headHit.title}` : `Sibuk dengan ${headHit.title}`
          });
        } else {
          const maxCap = Math.min(
            gateCeilingMins,
            ...hits.filter((placed) => placed.startMins >= blk.origStartMins + minFloor).map((placed) => placed.startMins)
          );
          if (blk.origEndMins <= maxCap) {
            keptSkipIfBusy.push(blk);
            placedByIdForSkip[blk.id] = blk;
          } else if (maxCap - blk.origStartMins >= minFloor) {
            const targetWin = Math.max(minFloor, maxCap - blk.origStartMins);
            const ratio = targetWin / Math.max(1, blk.origWindowMins);
            const durFloor = Math.min(targetWin, blk.origDurationMins, 10);
            const scaledDur = blk.origDurationMins >= blk.origWindowMins
              ? targetWin
              : Math.max(durFloor, Math.min(targetWin, blk.origDurationMins, Math.round(blk.origDurationMins * ratio)));
            blk.windowMins = targetWin;
            blk.endMins = blk.origStartMins + targetWin;
            blk.effectiveDurationMins = scaledDur;
            blk.compressedFromMins = targetWin < blk.origWindowMins ? blk.origWindowMins : null;
            keptSkipIfBusy.push(blk);
            placedByIdForSkip[blk.id] = blk;
          } else {
            skippedTitleById[blk.id] = blk.title;
            skippedBlocks.push({
              id: blk.id,
              title: blk.title,
              layer: blk.layer,
              origStart: minutesToHHMM(blk.origStartMins),
              origEnd: minutesToHHMM(blk.origEndMins),
              reason: isEn ? `Passes ${ceilingLabel}` : `Melewati ${ceilingLabel}`
            });
          }
        }
      } else {
        const overlapping = activeCheckPool.find((placed) =>
          blocksOverlap(blk.origStartMins, blk.origEndMins, placed.startMins, placed.endMins)
        );
        if (overlapping) {
          skippedTitleById[blk.id] = blk.title;
          skippedBlocks.push({
            id: blk.id,
            title: blk.title,
            layer: blk.layer,
            origStart: minutesToHHMM(blk.origStartMins),
            origEnd: minutesToHHMM(blk.origEndMins),
            reason: isEn ? `Busy with ${overlapping.title}` : `Sibuk dengan ${overlapping.title}`
          });
        } else if (blk.origEndMins > gateCeilingMins) {
          skippedTitleById[blk.id] = blk.title;
          skippedBlocks.push({
            id: blk.id,
            title: blk.title,
            layer: blk.layer,
            origStart: minutesToHHMM(blk.origStartMins),
            origEnd: minutesToHHMM(blk.origEndMins),
            reason: isEn ? `Passes ${ceilingLabel}` : `Melewati ${ceilingLabel}`
          });
        } else {
          keptSkipIfBusy.push(blk);
          placedByIdForSkip[blk.id] = blk;
        }
      }
    });

    compressionRatio = 1.0;
    trimmedPct = 0;
    const allTrimmedBlocks = [...strictPlaced, ...packedShift, ...keptSkipIfBusy].filter((b) => Boolean(b.compressedFromMins));
    if (allTrimmedBlocks.length > 0) {
      const origTrimTotal = allTrimmedBlocks.reduce((s, b) => s + (b.compressedFromMins || b.origWindowMins || 0), 0);
      const nowTrimTotal = allTrimmedBlocks.reduce((s, b) => s + (b.windowMins || 0), 0);
      compressionRatio = origTrimTotal > 0 ? (nowTrimTotal / origTrimTotal) : 1.0;
      trimmedPct = Math.max(1, Math.min(99, Math.round((1 - compressionRatio) * 100)));
    }

    let addedOrphanSkip = false;
    [...strictPlaced, ...runningFlexPlaced, ...packedShift].forEach((blk) => {
      if (blk.anchor && blk.anchor.type === 'after_block') {
        const bid = blk.anchor.blockId;
        const mappedTitle = skippedTitleById[bid] || (bid === 'hv_maghrib_manzil' ? skippedTitleById.lv_maghrib_manzil : null);
        if (mappedTitle && !forcedSkippedById[blk.id]) {
          forcedSkippedById[blk.id] = isEn
            ? `Following skipped "${mappedTitle}"`
            : `Mengikuti "${mappedTitle}" yang dilewati`;
          addedOrphanSkip = true;
        }
      }
    });
    if (!addedOrphanSkip) break;
  }

  const dayBlocks = [...activeDayBlocks, ...keptSkipIfBusy].map((b) => ({
    ...b,
    start: minutesToHHMM(b.startMins),
    end: minutesToHHMM(b.endMins),
    origStart: b.origStart || minutesToHHMM(b.origStartMins ?? b.startMins),
    origEnd: b.origEnd || minutesToHHMM(b.origEndMins ?? b.endMins)
  }));

  dayBlocks.sort((a, b) => (a.startMins - b.startMins) || ((layerRank[a.layer] ?? 9) - (layerRank[b.layer] ?? 9)));

  const presleepGate = {
    id: 'presleep_gate',
    layer: 'hifz',
    start: bounds.evalStartTime,
    end: bounds.sleepStartTime,
    origStart: bounds.evalStartTime,
    origEnd: bounds.sleepStartTime,
    startMins: bounds.evalStartMins,
    endMins: bounds.sleepStartMins,
    windowMins: bounds.gateWindowMins,
    origWindowMins: bounds.gateWindowMins,
    durationMins: bounds.gateWindowMins,
    origDurationMins: bounds.gateWindowMins,
    effectiveDurationMins: bounds.gateWindowMins,
    shiftMins: 0,
    compressedFromMins: null,
    isDeferred: false,
    isCompleted: sameCompletedDate && completedSet.has('presleep_gate'),
    isFlexible: false,
    title: isEn ? 'Pre-Sleep Evaluation' : 'Evaluasi Sebelum Tidur',
    protocol: isEn
      ? `Check today's Memorization BEFORE ${formatDisplayTime(bounds.sleepStartTime, tf)}.`
      : `Cek Hafalan hari ini SEBELUM ${formatDisplayTime(bounds.sleepStartTime, tf)}.`
  };

  const fajrWakeMins = getWakeAnchorMins(prayerTimes);
  const earliestDayStartMins = dayBlocks.length
    ? Math.min(...dayBlocks.map((b) => (typeof b.origStartMins === 'number' ? b.origStartMins : b.startMins)))
    : fajrWakeMins;
  const wakeMins = Math.min(fajrWakeMins, earliestDayStartMins);
  const wakeHHMM = minutesToHHMM(wakeMins);
  const sleepDurationMins = (1440 - bounds.sleepStartMins) + wakeMins;

  const sleepBlock = {
    id: 'sleep_block',
    layer: 'hifz',
    start: bounds.sleepStartTime,
    end: wakeHHMM,
    origStart: bounds.sleepStartTime,
    origEnd: wakeHHMM,
    startMins: bounds.sleepStartMins,
    endMins: bounds.sleepStartMins + sleepDurationMins,
    windowMins: sleepDurationMins,
    origWindowMins: sleepDurationMins,
    durationMins: sleepDurationMins,
    origDurationMins: sleepDurationMins,
    effectiveDurationMins: sleepDurationMins,
    shiftMins: 0,
    compressedFromMins: null,
    isDeferred: false,
    isCompleted: false,
    isFlexible: false,
    title: isEn ? 'Rest & Protected Sleep' : 'Pemulihan & Tidur Terjaga',
    protocol: isHifzActive
      ? (isEn ? "Consistent sleep protects Qur'an memorization." : 'Tidur teratur menjaga memori hafalan Al-Quran.')
      : (isEn ? 'Consistent sleep sustains daily energy and worship focus.' : 'Tidur teratur menjaga kebugaran dan fokus ibadah harian.')
  };

  const nonDeferredEnds = dayBlocks.filter((b) => !b.isDeferred).map((b) => b.endMins);
  const lastDayEndMins = nonDeferredEnds.length ? Math.max(...nonDeferredEnds) : 0;
  const slackBeforeGateMins = Math.max(0, gateCeilingMins - lastDayEndMins);

  const finalBlocks = isHifzActive ? [...dayBlocks, presleepGate, sleepBlock] : [...dayBlocks, sleepBlock];
  return { prayerTimes, hifz, blocks: finalBlocks, conflicts, nonDeferredConflicts, skippedBlocks, deferredBlocks, slackBeforeGateMins, compressionRatio, trimmedPct };
}

export function buildDailySchedule(state, dateObj = new Date(), manzilAhead = 0, isPreview = false) {
  if (!state || typeof state !== 'object') {
    return buildDailyScheduleUncached(state, dateObj, manzilAhead, isPreview);
  }
  const dateStr = getLocalDateString(dateObj);
  const minuteOfDay = (dateObj.getHours() * 60) + dateObj.getMinutes();
  const previewKey = Boolean(isPreview);
  const tfKey = state.timeFormat === '24h' ? '24h' : '12h';

  for (let i = dailyScheduleCache.length - 1; i >= 0; i -= 1) {
    const entry = dailyScheduleCache[i];
    if (entry.state === state
        && entry.dateStr === dateStr
        && entry.minuteOfDay === minuteOfDay
        && entry.manzilAhead === manzilAhead
        && entry.isPreview === previewKey
        && entry.timeFormat === tfKey) {
      if (i !== dailyScheduleCache.length - 1) {
        dailyScheduleCache.splice(i, 1);
        dailyScheduleCache.push(entry);
      }
      return entry.value;
    }
  }

  const value = buildDailyScheduleUncached(state, dateObj, manzilAhead, isPreview);
  dailyScheduleCache.push({ state, dateStr, minuteOfDay, manzilAhead, isPreview: previewKey, timeFormat: tfKey, value });
  if (dailyScheduleCache.length > DAILY_SCHEDULE_CACHE_LIMIT) {
    dailyScheduleCache.shift();
  }
  return value;
}

/**
 * ============================================================================
 * 7. RESOLUSI aktivitas TUNGGAL, TIMER START-GATED & ALARM/WAKELOCK
 * ============================================================================
 */
export function getPrimaryHifzMilestoneInfo(state, now = new Date(), hifzOverride = null, stepIdxOverride = null) {
  const ref = state || {};
  const totalSecs = getPrimaryHifzWindowMins(ref) * 60;
  if (!ref.hifzEnabled) {
    return {
      totalSecs,
      stepIdx: 0,
      totalSteps: 1,
      checkpoints: [0],
      checkpointSecs: 0,
      defaultStartRemainingSecs: totalSecs,
      startRemainingSecs: totalSecs,
      durSecs: totalSecs
    };
  }
  const hifz = hifzOverride || getHifzPrescription(ref, now || new Date());
  const steps = Array.isArray(hifz && hifz.steps) ? hifz.steps : [];
  const totalSteps = Math.max(1, steps.length);
  const rawIdx = stepIdxOverride !== null && stepIdxOverride !== undefined
    ? Number(stepIdxOverride)
    : (Number(ref.primarySubStep) || 0);
  const stepIdx = Math.max(0, Math.min(totalSteps - 1, rawIdx));

  const mSecs = (Number(steps[0] && steps[0].durationMins) || 30) * 60;
  const sSecs = (Number(steps[1] && steps[1].durationMins) || 30) * 60;
  const checkpoint0 = Math.max(0, totalSecs - mSecs);
  const checkpoint1 = totalSteps <= 2 ? 0 : Math.max(0, totalSecs - (mSecs + sSecs));
  const checkpoints = totalSteps <= 2 ? [checkpoint0, 0] : [checkpoint0, checkpoint1, 0];

  const checkpointSecs = checkpoints[stepIdx] ?? 0;
  const defaultStartRemainingSecs = stepIdx === 0 ? totalSecs : (checkpoints[stepIdx - 1] ?? totalSecs);
  const tKey = `primary_hifz_step_${stepIdx}`;
  const rec = ref.blockTimers && ref.blockTimers[tKey];

  let startRemainingSecs;
  if (rec && Number.isFinite(Number(rec.startRemainingSecs))) {
    startRemainingSecs = Math.max(0, Math.round(Number(rec.startRemainingSecs)));
  } else if (ref.hifzCarriedRemainingSecs !== null && ref.hifzCarriedRemainingSecs !== undefined
      && Number.isFinite(Number(ref.hifzCarriedRemainingSecs))) {
    startRemainingSecs = Math.max(0, Math.round(Number(ref.hifzCarriedRemainingSecs)));
  } else {
    startRemainingSecs = defaultStartRemainingSecs;
  }

  const durSecs = (rec && Number.isFinite(Number(rec.durSecs)) && Number(rec.durSecs) > 0)
    ? Math.round(Number(rec.durSecs))
    : Math.max(60, startRemainingSecs - checkpointSecs);

  return {
    totalSecs,
    stepIdx,
    totalSteps,
    checkpoints,
    checkpointSecs,
    defaultStartRemainingSecs,
    startRemainingSecs,
    durSecs
  };
}

export function getBlockDurationSecs(state, block, hifz = null) {
  if (block && block.isPrimaryHifz && hifz) {
    return getPrimaryHifzMilestoneInfo(state, null, hifz).durSecs;
  }
  if (block && typeof block.effectiveDurationMins === 'number' && block.effectiveDurationMins > 0) return block.effectiveDurationMins * 60;
  if (block && typeof block.durationMins === 'number' && block.durationMins > 0) return block.durationMins * 60;
  const startMins = typeof block.startMins === 'number' ? block.startMins : toMinutes(block.start);
  let endMins = typeof block.endMins === 'number' ? block.endMins : toMinutes(block.end);
  if (endMins <= startMins) endMins += 1440;
  return Math.max(60, (endMins - startMins) * 60);
}

export function getBlockTimerKey(state, block) {
  if (block && block.isPrimaryHifz) return `primary_hifz_step_${state.primarySubStep}`;
  return block.id;
}

export function getPrimaryHifzWindowStatus(state, now) {
  const defaultWinSecs = getPrimaryHifzWindowMins(state) * 60;
  const rec = state.blockTimers && state.blockTimers[PRIMARY_HIFZ_WINDOW_KEY];
  if (!rec || !Number.isFinite(Number(rec.startedAtMs))) {
    return { running: false, remainingSecs: defaultWinSecs, overrunSecs: 0, windowMins: Math.round(defaultWinSecs / 60) };
  }
  const activeWinSecs = Number(rec.durSecs) > 0 ? Number(rec.durSecs) : defaultWinSecs;
  const elapsedSecs = Math.max(0, Math.floor((now.getTime() - Number(rec.startedAtMs)) / 1000));
  const diff = activeWinSecs - elapsedSecs;
  return {
    running: true,
    remainingSecs: Math.max(0, diff),
    overrunSecs: diff < 0 ? Math.abs(diff) : 0,
    windowMins: Math.round(activeWinSecs / 60)
  };
}

export function getFlexTimerStatus(state, block, now, hifz = null) {
  const tKey = getBlockTimerKey(state, block);
  const durSecs = getBlockDurationSecs(state, block, hifz);
  const rec = state.blockTimers && state.blockTimers[tKey];
  if (!rec || !rec.startedAtMs) {
    return { running: false, remainingSecs: durSecs, durSecs, overrunSecs: 0, elapsedSecs: 0, startRemainingSecs: null };
  }
  const elapsedSecs = Math.max(0, Math.floor((now.getTime() - rec.startedAtMs) / 1000));
  const activeDur = rec.durSecs || durSecs;
  const remainingSecs = Math.max(0, activeDur - elapsedSecs);
  const overrunSecs = elapsedSecs > activeDur ? (elapsedSecs - activeDur) : 0;
  const startRemainingSecs = Number.isFinite(Number(rec.startRemainingSecs)) ? Number(rec.startRemainingSecs) : null;
  return { running: true, remainingSecs, durSecs: activeDur, overrunSecs, elapsedSecs, startRemainingSecs };
}

export function getCurrentOrNextBlock(state, now = new Date(), scheduleOverride = null) {
  if (!now || typeof now.getTime !== 'function' || Number.isNaN(now.getTime())) {
    throw new TypeError('getCurrentOrNextBlock requires a valid Date');
  }
  const refState = state || {};
  const isHifzActive = Boolean(refState.hifzEnabled);
  const bounds = getDayBounds(refState);
  const schedule = scheduleOverride || buildDailySchedule(refState, now);
  const nowSecs = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const completed = new Set(refState.completedBlocksToday);

  const computeWakeBoundary = (schedObj) => {
    const fajrWakeMins = getWakeAnchorMins(schedObj && schedObj.prayerTimes);
    const nonSleep = schedObj.blocks.filter((b) => b.id !== 'presleep_gate' && b.id !== 'sleep_block');
    return nonSleep.length
      ? Math.min(fajrWakeMins, ...nonSleep.map((b) => (typeof b.origStartMins === 'number' ? b.origStartMins : toMinutes(b.start))))
      : fajrWakeMins;
  };

  const mStatusToday = isHifzActive
    ? getDailyManzilStatus(refState, now, scheduleOverride ? null : schedule.hifz)
    : null;
  const canAdvancePreviewManzil = Boolean(
    isHifzActive && !completed.has('presleep_gate') && mStatusToday && !mStatusToday.manzilNotPassed
  );

  const todayWakeMins = computeWakeBoundary(schedule);
  if (nowMins >= bounds.sleepStartMins || nowMins < todayWakeMins) {
    let wakeMins = todayWakeMins;
    let previewSched = schedule;
    if (nowMins >= bounds.sleepStartMins) {
      const tomorrow = new Date(now.getTime());
      tomorrow.setDate(tomorrow.getDate() + 1);
      previewSched = buildDailySchedule(refState, tomorrow, canAdvancePreviewManzil ? 1 : 0, true);
      wakeMins = computeWakeBoundary(previewSched);
    }
    const wakeHHMM = minutesToHHMM(wakeMins);
    const sleepBlk = { ...schedule.blocks[schedule.blocks.length - 1], end: wakeHHMM, endMins: wakeMins };
    const wakeSecs = wakeMins * 60;
    const target = nowMins >= bounds.sleepStartMins ? (24 * 3600 - nowSecs) + wakeSecs : wakeSecs - nowSecs;
    return { block: sleepBlk, status: 'ACTIVE', targetSecs: Math.max(0, target), timerRunning: true, previewSchedule: previewSched };
  }

  if (isHifzActive && nowMins >= bounds.evalStartMins && nowMins < bounds.sleepStartMins) {
    const gateBlk = schedule.blocks.find((b) => b.id === 'presleep_gate');
    if (!completed.has('presleep_gate') && gateBlk) {
      return { block: gateBlk, status: 'ACTIVE', targetSecs: Math.max(0, (bounds.sleepStartMins * 60) - nowSecs), timerRunning: true };
    }
  }

  const dayBlocks = schedule.blocks.filter((b) => b.id !== 'presleep_gate' && b.id !== 'sleep_block');
  const activeStrict = dayBlocks.find((b) => {
    if (completed.has(b.id) || b.isPrimaryHifz || b.id === 'primary_hifz' || b.isDeferred || b.conflictPolicy !== 'strict') return false;
    const s = typeof b.startMins === 'number' ? b.startMins : toMinutes(b.start);
    const e = typeof b.endMins === 'number' ? b.endMins : toMinutes(b.end);
    return nowMins >= s && nowMins < e;
  });
    if (activeStrict) {
      const endMins = typeof activeStrict.endMins === 'number' ? activeStrict.endMins : toMinutes(activeStrict.end);
      if (activeStrict.startGated) {
        const ft = getFlexTimerStatus(refState, activeStrict, now, schedule.hifz);
        return {
          block: activeStrict,
          status: 'ACTIVE',
          targetSecs: ft.remainingSecs,
          timerRunning: ft.running,
          overrunSecs: ft.overrunSecs,
          elapsedSecs: ft.elapsedSecs,
          startRemainingSecs: ft.startRemainingSecs,
          preemptedFlex: true
        };
      }
      return { block: activeStrict, status: 'ACTIVE', targetSecs: Math.max(0, (endMins * 60) - nowSecs), timerRunning: true, preemptedFlex: true };
    }

    const dayCeilingMins = bounds.dayCeilingMins;
    for (let i = 0; i < dayBlocks.length; i++) {
      const b = dayBlocks[i];
      if (completed.has(b.id) || b.isDeferred) continue;
      const startMins = typeof b.startMins === 'number' ? b.startMins : toMinutes(b.start);
      const endMins = typeof b.endMins === 'number' ? b.endMins : toMinutes(b.end);

      if (b.isPrimaryHifz || b.id === 'primary_hifz' || (b.startGated && b.conflictPolicy === 'shift')) {
        if (nowMins < startMins) return { block: b, status: 'UPCOMING', targetSecs: (startMins * 60) - nowSecs, timerRunning: false };
        if (nowMins < dayCeilingMins) {
          const ft = getFlexTimerStatus(refState, b, now, schedule.hifz);
          return {
            block: b,
            status: 'ACTIVE',
            targetSecs: ft.remainingSecs,
            timerRunning: ft.running,
            overrunSecs: ft.overrunSecs,
            elapsedSecs: ft.elapsedSecs,
            startRemainingSecs: ft.startRemainingSecs
          };
        }
      } else if (b.startGated) {
        if (nowMins >= startMins && nowMins < endMins) {
          const ft = getFlexTimerStatus(refState, b, now, schedule.hifz);
          return {
            block: b,
            status: 'ACTIVE',
            targetSecs: ft.remainingSecs,
            timerRunning: ft.running,
            overrunSecs: ft.overrunSecs,
            elapsedSecs: ft.elapsedSecs,
            startRemainingSecs: ft.startRemainingSecs
          };
        }
        if (nowMins < startMins) return { block: b, status: 'UPCOMING', targetSecs: (startMins * 60) - nowSecs, timerRunning: false };
      }else {
          if (nowMins >= startMins && nowMins < endMins) return { block: b, status: 'ACTIVE', targetSecs: (endMins * 60) - nowSecs, timerRunning: true };
          if (nowMins < startMins) return { block: b, status: 'UPCOMING', targetSecs: (startMins * 60) - nowSecs, timerRunning: false };
      }
   }

  const gateBlk = isHifzActive ? schedule.blocks.find((b) => b.id === 'presleep_gate') : null;
  if (gateBlk && !completed.has('presleep_gate') && nowMins < bounds.sleepStartMins) {
    const gateStartSecs = bounds.evalStartMins * 60;
    if (nowSecs < gateStartSecs) return { block: gateBlk, status: 'UPCOMING', targetSecs: gateStartSecs - nowSecs, timerRunning: false };
    return { block: gateBlk, status: 'ACTIVE', targetSecs: Math.max(0, (bounds.sleepStartMins * 60) - nowSecs), timerRunning: true };
  }

  const tomorrow = new Date(now.getTime());
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowSchedule = buildDailySchedule(refState, tomorrow, canAdvancePreviewManzil ? 1 : 0, true);
  const nextMorningBlock = tomorrowSchedule.blocks[0];
  const secsUntilMidnight = (24 * 3600) - nowSecs;
  const startNextSecs = (typeof nextMorningBlock.startMins === 'number' ? nextMorningBlock.startMins : toMinutes(nextMorningBlock.start)) * 60;

  return { block: nextMorningBlock, status: 'TOMORROW', targetSecs: secsUntilMidnight + startNextSecs, timerRunning: false, tomorrowSchedule };
}