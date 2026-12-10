import { toMinutes, minutesToHHMM, getLocalDateString } from '../lib/time.js';
import { PRIMARY_HIFZ_WINDOW_KEY, PRIMARY_HIFZ_WINDOW_SECS } from '../state/constants.js';
import { appState, withAppState } from '../state/store.js';
import { normalizeCustomRoutine, getActiveCustomRoutinesForDay, resolveAnchorStartMins, blocksOverlap, getAfterBlockDescendantIds, getEffectiveRoutineDisplay } from './routine-model.js';
import { getActivePrayerTimes } from './prayer-calc.js';
import { normalizeSabaqState } from './sabaq-engine.js';
import { getValidSabqiHistory } from './sabqi-engine.js';
import { resolveAutoHifzPhase, getMaghribManzilWindow, getHifzPrescription, formatManzilReadingTarget } from './manzil-engine.js';

// [FIX-MANDATORY-MANZIL] Memeriksa kelengkapan MANZIL SELESAI pada sesi Subuh dan sesi Maghrib (jika ada).
// Evaluasi Sabaq pukul 21:15 dan kemajuan kursor Manzil hanya diizinkan bila tidak ada sesi Manzil yang terlewat atau gagal.
export function getDailyManzilStatus(targetState = appState, dateObj = new Date()) {
  if (!targetState || !targetState.hifzEnabled) {
    return {
      hasDawnManzil: false,
      hasMaghribManzil: false,
      missingDawnManzil: false,
      missingMaghribManzil: false,
      manzilNotPassed: false
    };
  }
  return withAppState(targetState, () => {
    const pt = getActivePrayerTimes(dateObj);
    const phase = resolveAutoHifzPhase(targetState.sabaq, targetState.sabqiHistory, targetState.priorJuzList, targetState);
    const hifz = getHifzPrescription(phase, targetState.phaseDay, dateObj, pt, 0, false);
    const hasDawnManzil = Boolean(hifz && hifz.steps && hifz.steps[0] && hifz.steps[0].hasManzilTarget);
    const hasMaghribManzil = Boolean(hifz && hifz.maghribPart);
    const hasAnyManzil = hasDawnManzil || hasMaghribManzil;
    const missingDawnManzil = hasDawnManzil && !targetState.manzilDawnPassedToday;
    const missingMaghribManzil = hasMaghribManzil && !targetState.manzilMaghribPassedToday;
    const manzilNotPassed = Boolean(hasAnyManzil && (targetState.manzilFailedToday || missingDawnManzil || missingMaghribManzil));
    return { hasDawnManzil, hasMaghribManzil, missingDawnManzil, missingMaghribManzil, manzilNotPassed };
      });
}

// [FIX-MANDATORY-SABQI] Memeriksa kelengkapan SABQI SELESAI di Subuh bila hari ini ada item Sabqi.
// Jika Sabqi tersisa belum dikerjakan hingga gerbang 21:15 (baik Manzil lulus maupun gagal),
// gerbang 21:15 wajib menghentikan evaluasi Sabaq dan menahan Sabqi agar tidak ikut menua/graduasi.
export function getDailySabqiStatus(targetState = appState) {
  if (!targetState || !targetState.hifzEnabled) {
    return { validSabqiCount: 0, sabqiDone: false, missingDawnSabqi: false, sabqiNotPassed: false };
  }
  const sabaqNorm = normalizeSabaqState(targetState.sabaq);
  const validSabqiCount = getValidSabqiHistory(targetState.sabqiHistory, sabaqNorm).length;
  const dawnCompleted = Array.isArray(targetState.completedBlocksToday) && targetState.completedBlocksToday.includes('primary_hifz');
  const sabqiDone = !targetState.sabqiFailedToday && Boolean(targetState.sabqiDawnPassedToday || dawnCompleted);
  const missingDawnSabqi = validSabqiCount > 0 && !targetState.sabqiFailedToday && !sabqiDone;
  const sabqiNotPassed = Boolean(validSabqiCount > 0 && (targetState.sabqiFailedToday || missingDawnSabqi));
  return { validSabqiCount, sabqiDone, missingDawnSabqi, sabqiNotPassed };
}

export function getLivePrimaryHifzWindow(plannedStartMins, plannedEndMins, now, isToday, completedSet, hifz) {
  if (!isToday || completedSet.has('primary_hifz')) {
    return { startMins: plannedStartMins, endMins: plannedEndMins, shiftMins: 0, isCompleted: isToday && completedSet.has('primary_hifz'), isRunning: false };
  }

  const nowMins = now.getHours() * 60 + now.getMinutes();
  const winRec = appState.blockTimers && (
    appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY]|| (!appState.hifzEnabled && appState.blockTimers.primary_hifz)
  );
  const stepIdx = Math.min(appState.primarySubStep, hifz.totalSteps - 1);
  const remStepsMins = hifz.steps.slice(stepIdx).reduce((sum, s) => sum + (s.durationMins || 30), 0);
  const futureStepsMins = hifz.steps.slice(stepIdx + 1).reduce((sum, s) => sum + (s.durationMins || 30), 0);

  if (winRec && Number.isFinite(Number(winRec.startedAtMs))) {
    const startedDt = new Date(Number(winRec.startedAtMs));
    const startedMins = startedDt.getHours() * 60 + startedDt.getMinutes();
    // [FIX-BACAAN-WINDOW-DRIFT] Pada Mode Bacaan, timer berjalan disimpan di blockTimers.primary_hifz (bukan primary_hifz_step_0);
    // fallback diperlukan agar jam selesai tidak bergeser +1 menit setiap menit selama timer aktif.
    const stepRec = appState.blockTimers && (
      appState.blockTimers[`primary_hifz_step_${stepIdx}`]
      || (!appState.hifzEnabled && appState.blockTimers.primary_hifz)
    );

    let liveFloorEnd;
    if (stepRec && Number.isFinite(Number(stepRec.startedAtMs))) {
      const stepStartedDt = new Date(Number(stepRec.startedAtMs));
      const stepStartedMins = stepStartedDt.getHours() * 60 + stepStartedDt.getMinutes();
      liveFloorEnd = Math.max(stepStartedMins + remStepsMins, nowMins + futureStepsMins);
    } else {
      liveFloorEnd = nowMins + remStepsMins;
    }

    const minDurationMins = Math.max(0, plannedEndMins - plannedStartMins);
    const projectedEnd = Math.max(startedMins + minDurationMins, liveFloorEnd);
    return { startMins: startedMins, endMins: projectedEnd, shiftMins: Math.max(0, startedMins - plannedStartMins), isCompleted: false, isRunning: true };
  }

  const effectiveStart = Math.max(plannedStartMins, nowMins);
  const effectiveEnd = effectiveStart + remStepsMins;
  return { startMins: effectiveStart, endMins: effectiveEnd, shiftMins: Math.max(0, effectiveStart - plannedStartMins), isCompleted: false, isRunning: false };
}

export function buildDailySchedule(dateObj = new Date(), manzilAhead = 0, isPreview = false) {
  const wallNow = new Date();
  const isLiveSchedule = !isPreview;
  const sameCompletedDate = !isPreview && (
    getLocalDateString(dateObj) === appState.completedDate ||
    getLocalDateString(dateObj) === getLocalDateString(wallNow)
  );
  const nowMins = isPreview ? 0 : (dateObj.getHours() * 60 + dateObj.getMinutes());
  const completedSet = sameCompletedDate ? new Set(appState.completedBlocksToday || []) : new Set();

  const isHifzActive = Boolean(appState && appState.hifzEnabled);
  const prayerTimes = getActivePrayerTimes(dateObj);
  const activePhase = resolveAutoHifzPhase(appState.sabaq, appState.sabqiHistory);
  const hifz = getHifzPrescription(activePhase, appState.phaseDay, dateObj, prayerTimes, manzilAhead, isPreview);
  const magWin = getMaghribManzilWindow(prayerTimes);
  // [NON-HIFZ-MODE] Tanpa gerbang evaluasi 21:15, batas harian mengikuti waktu tidur 22:00.
  const gateCeilingMins = isHifzActive ? toMinutes('21:15') : toMinutes('22:00');
  const ceilingLabel = isHifzActive ? 'Evaluasi 21:15' : 'Waktu Tidur 22:00';
  const ceilingClockLabel = isHifzActive ? '21:15' : '22:00';
  const dawnDurMins = isHifzActive ? 90 : 30;
  const plannedHifzStartMins = toMinutes(hifz.windowStart);
  const plannedHifzEndMins = plannedHifzStartMins + dawnDurMins;
  const liveHifz = getLivePrimaryHifzWindow(plannedHifzStartMins, plannedHifzEndMins, dateObj, isLiveSchedule, completedSet, hifz);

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
    title: isHifzActive ? 'Hafalan Al-Quran Subuh' : 'Bacaan Al-Quran Subuh',
    protocol: isHifzActive
      ? 'Selesaikan Manzil, Sabqi & Sabaq secara berurutan (90 menit). Tanpa distraksi ponsel sebelum tuntas.'
      : 'Baca target Al-Qur\'an hari ini dengan tartil dan fokus.',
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
  if (isHifzActive && (activePhase === 3 || activePhase === 4) && hifz.maghribPart) {
    const magBlockId = activePhase === 4 ? 'hv_maghrib_manzil' : 'lv_maghrib_manzil';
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
      title: `Manzil Maghrib · ${hifz.maghribPart.label}`,
      // [UI-B2B] Sembunyikan protokol berulang "Manzil Maghrib." saat tidak ada catatan halaman parsial tambahan.
      protocol: hifz.maghribPart.partialCue ? `Manzil Maghrib · ${hifz.maghribPart.partialCue}` : '',
      hifzTarget: formatManzilReadingTarget(hifz.maghribPart.label, hifz.maghribPart.pages, hifz.maghribPart.ayahRange),
      hifzTargetStart: hifz.maghribPart.startText || null,
      hifzTargetStartSub: hifz.maghribPart.startSub || null,
      hifzTargetFinish: hifz.maghribPart.finishText || null,
      hifzTargetFinishSub: hifz.maghribPart.finishSub || null,
      hifzTargetSpans: Array.isArray(hifz.maghribPart.spans) ? hifz.maghribPart.spans : []
    };
    resolvedMap[magBlockId] = maghribBlock;
  }

  const rawCustomUnsorted = getActiveCustomRoutinesForDay(dateObj);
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
  (appState.customRoutines || []).map(normalizeCustomRoutine).forEach((r) => { allCustomNormMap[r.id] = r; });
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
        let reason;
        if (!parentDef) reason = 'Aktivitas induk tidak ditemukan';
        else if (!parentDef.enabled) reason = `Aktivitas induk "${parentDef.title}" nonaktif`;
        else if (!parentDef.daysOfWeek.includes(dateObj.getDay())) reason = `Aktivitas induk "${parentDef.title}" tidak terjadwal hari ini`;
        else if (skippedCustomReasons[bid]) reason = `Mengikuti "${parentDef.title}" yang dilewati`;
        else reason = `Aktivitas induk "${parentDef.title}" tidak tersedia`;
        const previewStart = resolvePreviewStartForSkipped(blk);
        skippedCustomReasons[blk.id] = reason;
        skippedBlocks.push({
          id: blk.id,
          title: blk.title,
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
    const disp = getEffectiveRoutineDisplay(blk);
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

  const primaryHifzDescendants = getAfterBlockDescendantIds('primary_hifz');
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
        conflicts.push(`${primaryHifzBlock.title} berbenturan dengan ${originalHits.length} aktivitas tetap; jadwal tidak digeser melewati ${isHifzActive ? 'evaluasi 21:15' : 'waktu tidur 22:00'}`);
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
      conflicts.push(`${primaryHifzBlock.title} (${minutesToHHMM(primaryHifzBlock.startMins)}–${minutesToHHMM(primaryHifzBlock.endMins)}) melewati ${ceilingLabel}`);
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
        skippedTitleById[blk.id] = blk.title;
        skippedBlocks.push({
          id: blk.id,
          title: blk.title,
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

      const runRec = sameCompletedDate && appState.blockTimers && appState.blockTimers[blk.id];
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
      if (hit) conflicts.push(`${blk.title} (${minutesToHHMM(blk.startMins)}–${minutesToHHMM(blk.endMins)}) bertabrakan dengan ${hit.title} (${minutesToHHMM(hit.startMins)}–${minutesToHHMM(hit.endMins)})`);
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
      if (hit) conflicts.push(`${blk.title} (${minutesToHHMM(s)}–${minutesToHHMM(e)}) bertabrakan dengan ${hit.title} (${minutesToHHMM(hit.startMins)}–${minutesToHHMM(hit.endMins)})`);
      if (e > gateCeilingMins) conflicts.push(`${blk.title} (${minutesToHHMM(s)}–${minutesToHHMM(e)}) melewati ${ceilingLabel} meski sudah dipangkas`);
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
          return !depRemaining.some((o) => o.id === bid || (bid === 'hv_maghrib_manzil' && o.id === 'lv_maghrib_manzil'))|| resolvedOrderIds.has(bid)|| (bid === 'hv_maghrib_manzil' && resolvedOrderIds.has('lv_maghrib_manzil'));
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
        conflicts.push(`${b.title} (${minutesToHHMM(b.startMins)}–${minutesToHHMM(b.endMins)}) melebihi waktu tidur (${ceilingClockLabel})${b.compressedFromMins ? ' meski sudah dipangkas' : ''}`);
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
        !b.anchor || b.anchor.type !== 'after_block'|| skipKnown.has(b.anchor.blockId)|| (b.anchor.blockId === 'hv_maghrib_manzil' && skipKnown.has('lv_maghrib_manzil'))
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
            reason: `Mengikuti "${mappedSkippedTitle}" yang dilewati`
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
          skippedBlocks.push({ id: blk.id, title: blk.title, layer: blk.layer, origStart: minutesToHHMM(blk.origStartMins), origEnd: minutesToHHMM(blk.origEndMins), reason: `Sibuk dengan ${headHit.title}` });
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
            skippedBlocks.push({ id: blk.id, title: blk.title, layer: blk.layer, origStart: minutesToHHMM(blk.origStartMins), origEnd: minutesToHHMM(blk.origEndMins), reason: `Melewati ${ceilingLabel}` });
          }
        }
      } else {
        const overlapping = activeCheckPool.find((placed) =>
          blocksOverlap(blk.origStartMins, blk.origEndMins, placed.startMins, placed.endMins)
        );
        if (overlapping) {
          skippedTitleById[blk.id] = blk.title;
          skippedBlocks.push({ id: blk.id, title: blk.title, layer: blk.layer, origStart: minutesToHHMM(blk.origStartMins), origEnd: minutesToHHMM(blk.origEndMins), reason: `Sibuk dengan ${overlapping.title}` });
        } else if (blk.origEndMins > gateCeilingMins) {
          skippedTitleById[blk.id] = blk.title;
          skippedBlocks.push({ id: blk.id, title: blk.title, layer: blk.layer, origStart: minutesToHHMM(blk.origStartMins), origEnd: minutesToHHMM(blk.origEndMins), reason: `Melewati ${ceilingLabel}` });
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
          forcedSkippedById[blk.id] = `Mengikuti "${mappedTitle}" yang dilewati`;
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
    start: '21:15',
    end: '22:00',
    origStart: '21:15',
    origEnd: '22:00',
    startMins: gateCeilingMins,
    endMins: toMinutes('22:00'),
    windowMins: 45,
    origWindowMins: 45,
    durationMins: 45,
    origDurationMins: 45,
    effectiveDurationMins: 45,
    shiftMins: 0,
    compressedFromMins: null,
    isDeferred: false,
    isCompleted: sameCompletedDate && completedSet.has('presleep_gate'),
    isFlexible: false,
    title: 'Evaluasi Sebelum Tidur',
    protocol: 'Cek Hafalan hari ini SEBELUM 22:00.'
  };

  const earliestDayStartMins = dayBlocks.length
    ? Math.min(...dayBlocks.map((b) => (typeof b.origStartMins === 'number' ? b.origStartMins : b.startMins)))
    : toMinutes('04:30');
  const wakeMins = Math.min(toMinutes('04:30'), earliestDayStartMins);
  const wakeHHMM = minutesToHHMM(wakeMins);
  const sleepDurationMins = (1440 - toMinutes('22:00')) + wakeMins;

  // [FIX-A3-SLEEP-PROTOCOL] Bedakan protokol tidur antara Mode Hafalan dan Mode Bacaan.
  const sleepBlock = {
    id: 'sleep_block',
    layer: 'hifz',
    start: '22:00',
    end: wakeHHMM,
    origStart: '22:00',
    origEnd: wakeHHMM,
    startMins: toMinutes('22:00'),
    endMins: toMinutes('22:00') + sleepDurationMins,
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
    title: 'Pemulihan & Tidur Terjaga',
    protocol: isHifzActive
      ? 'Tidur teratur menjaga memori hafalan Al-Quran.'
      : 'Tidur teratur menjaga kebugaran dan fokus ibadah harian.'
  };

  const nonDeferredEnds = dayBlocks.filter((b) => !b.isDeferred).map((b) => b.endMins);
  const lastDayEndMins = nonDeferredEnds.length ? Math.max(...nonDeferredEnds) : 0;
  const slackBeforeGateMins = Math.max(0, gateCeilingMins - lastDayEndMins);

  const finalBlocks = isHifzActive ? [...dayBlocks, presleepGate, sleepBlock] : [...dayBlocks, sleepBlock];
  return { prayerTimes, hifz, blocks: finalBlocks, conflicts, nonDeferredConflicts, skippedBlocks, deferredBlocks, slackBeforeGateMins, compressionRatio, trimmedPct };
}

/**
 * ============================================================================
 * 7. RESOLUSI aktivitas TUNGGAL, TIMER START-GATED & ALARM/WAKELOCK
 * ============================================================================
 */
export function getBlockDurationSecs(block, hifz = null) {
  if (block && block.isPrimaryHifz && hifz) {
    const idx = Math.min(appState.primarySubStep, hifz.totalSteps - 1);
    return (hifz.steps[idx]?.durationMins || 30) * 60;
  }
  if (block && typeof block.effectiveDurationMins === 'number' && block.effectiveDurationMins > 0) return block.effectiveDurationMins * 60;
  if (block && typeof block.durationMins === 'number' && block.durationMins > 0) return block.durationMins * 60;
  const startMins = typeof block.startMins === 'number' ? block.startMins : toMinutes(block.start);
  let endMins = typeof block.endMins === 'number' ? block.endMins : toMinutes(block.end);
  if (endMins <= startMins) endMins += 1440;
  return Math.max(60, (endMins - startMins) * 60);
}

export function getBlockTimerKey(block) {
  if (block && block.isPrimaryHifz) return `primary_hifz_step_${appState.primarySubStep}`;
  return block.id;
}

export function getPrimaryHifzWindowStatus(now) {
  const rec = appState.blockTimers && appState.blockTimers[PRIMARY_HIFZ_WINDOW_KEY];
  if (!rec || !Number.isFinite(Number(rec.startedAtMs))) {
    return { running: false, remainingSecs: PRIMARY_HIFZ_WINDOW_SECS, overrunSecs: 0 };
  }
  const elapsedSecs = Math.max(0, Math.floor((now.getTime() - Number(rec.startedAtMs)) / 1000));
  const diff = PRIMARY_HIFZ_WINDOW_SECS - elapsedSecs;
  return { running: true, remainingSecs: Math.max(0, diff), overrunSecs: diff < 0 ? Math.abs(diff) : 0 };
}

export function getFlexTimerStatus(block, now, hifz = null) {
  const tKey = getBlockTimerKey(block);
  const durSecs = getBlockDurationSecs(block, hifz);
  const rec = appState.blockTimers && appState.blockTimers[tKey];
  if (!rec || !rec.startedAtMs) return { running: false, remainingSecs: durSecs, durSecs };
  const elapsedSecs = Math.max(0, Math.floor((now.getTime() - rec.startedAtMs) / 1000));
  const activeDur = rec.durSecs || durSecs;
  return { running: true, remainingSecs: Math.max(0, activeDur - elapsedSecs), durSecs: activeDur };
}

export function getCurrentOrNextBlock(now = new Date(), scheduleOverride = null) {
  if (!now || typeof now.getTime !== 'function' || Number.isNaN(now.getTime())) now = new Date(Date.now());
  const isHifzActive = Boolean(appState && appState.hifzEnabled);
  const schedule = scheduleOverride || buildDailySchedule(now);
  const nowSecs = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const completed = new Set(appState.completedBlocksToday);

  const computeWakeBoundary = (schedObj) => {
    const nonSleep = schedObj.blocks.filter((b) => b.id !== 'presleep_gate' && b.id !== 'sleep_block');
    return nonSleep.length
      ? Math.min(toMinutes('04:30'), ...nonSleep.map((b) => (typeof b.origStartMins === 'number' ? b.origStartMins : toMinutes(b.start))))
      : toMinutes('04:30');
  };

  // [FIX-A2-MANZIL-PREVIEW] Pratinjau Manzil besok hanya dimajukan (+1) bila Manzil hari ini memang sudah lulus
  // dan gerbang 21:15 belum mencatat kemajuan kursor.
  const mStatusToday = isHifzActive ? getDailyManzilStatus(appState, now) : null;
  const canAdvancePreviewManzil = Boolean(
    isHifzActive && !completed.has('presleep_gate') && mStatusToday && !mStatusToday.manzilNotPassed
  );

  const todayWakeMins = computeWakeBoundary(schedule);
  if (nowMins >= toMinutes('22:00') || nowMins < todayWakeMins) {
    let wakeMins = todayWakeMins;
    let previewSched = schedule;
    if (nowMins >= toMinutes('22:00')) {
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      previewSched = buildDailySchedule(tomorrow, canAdvancePreviewManzil ? 1 : 0, true);
      wakeMins = computeWakeBoundary(previewSched);
    }
    const wakeHHMM = minutesToHHMM(wakeMins);
    const sleepBlk = { ...schedule.blocks[schedule.blocks.length - 1], end: wakeHHMM, endMins: wakeMins };
    const wakeSecs = wakeMins * 60;
    const target = nowMins >= toMinutes('22:00') ? (24 * 3600 - nowSecs) + wakeSecs : wakeSecs - nowSecs;
    return { block: sleepBlk, status: 'ACTIVE', targetSecs: Math.max(0, target), timerRunning: true, previewSchedule: previewSched };
  }

  if (isHifzActive && nowMins >= toMinutes('21:15') && nowMins < toMinutes('22:00')) {
    const gateBlk = schedule.blocks.find((b) => b.id === 'presleep_gate');
    if (!completed.has('presleep_gate') && gateBlk) {
      return { block: gateBlk, status: 'ACTIVE', targetSecs: Math.max(0, (22 * 3600) - nowSecs), timerRunning: true };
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
      const ft = getFlexTimerStatus(activeStrict, now, schedule.hifz);
      return { block: activeStrict, status: 'ACTIVE', targetSecs: ft.remainingSecs, timerRunning: ft.running, preemptedFlex: true };
    }
    return { block: activeStrict, status: 'ACTIVE', targetSecs: Math.max(0, (endMins * 60) - nowSecs), timerRunning: true, preemptedFlex: true };
  }

  const dayCeilingMins = isHifzActive ? toMinutes('21:15') : toMinutes('22:00');
  for (let i = 0; i < dayBlocks.length; i++) {
    const b = dayBlocks[i];
    if (completed.has(b.id) || b.isDeferred) continue;
    const startMins = typeof b.startMins === 'number' ? b.startMins : toMinutes(b.start);
    const endMins = typeof b.endMins === 'number' ? b.endMins : toMinutes(b.end);

    if (b.isPrimaryHifz || b.id === 'primary_hifz' || (b.startGated && b.conflictPolicy === 'shift')) {
      if (nowMins < startMins) return { block: b, status: 'UPCOMING', targetSecs: (startMins * 60) - nowSecs, timerRunning: false };
      if (nowMins < dayCeilingMins) {
        const ft = getFlexTimerStatus(b, now, schedule.hifz);
        return { block: b, status: 'ACTIVE', targetSecs: ft.remainingSecs, timerRunning: ft.running };
      }
    } else if (b.startGated) {
      if (nowMins >= startMins && nowMins < endMins) {
        const ft = getFlexTimerStatus(b, now, schedule.hifz);
        return { block: b, status: 'ACTIVE', targetSecs: ft.remainingSecs, timerRunning: ft.running };
      }
      if (nowMins < startMins) return { block: b, status: 'UPCOMING', targetSecs: (startMins * 60) - nowSecs, timerRunning: false };
    } else {
      if (nowMins >= startMins && nowMins < endMins) return { block: b, status: 'ACTIVE', targetSecs: (endMins * 60) - nowSecs, timerRunning: true };
      if (nowMins < startMins) return { block: b, status: 'UPCOMING', targetSecs: (startMins * 60) - nowSecs, timerRunning: false };
    }
  }

  const gateBlk = isHifzActive ? schedule.blocks.find((b) => b.id === 'presleep_gate') : null;
  if (gateBlk && !completed.has('presleep_gate') && nowMins < toMinutes('22:00')) {
    const gateStartSecs = toMinutes('21:15') * 60;
    if (nowSecs < gateStartSecs) return { block: gateBlk, status: 'UPCOMING', targetSecs: gateStartSecs - nowSecs, timerRunning: false };
    return { block: gateBlk, status: 'ACTIVE', targetSecs: Math.max(0, (22 * 3600) - nowSecs), timerRunning: true };
  }

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowSchedule = buildDailySchedule(tomorrow, canAdvancePreviewManzil ? 1 : 0, true);
  const nextMorningBlock = tomorrowSchedule.blocks[0];
  const secsUntilMidnight = (24 * 3600) - nowSecs;
  const startNextSecs = (typeof nextMorningBlock.startMins === 'number' ? nextMorningBlock.startMins : toMinutes(nextMorningBlock.start)) * 60;

  return { block: nextMorningBlock, status: 'TOMORROW', targetSecs: secsUntilMidnight + startNextSecs, timerRunning: false, tomorrowSchedule };
}
