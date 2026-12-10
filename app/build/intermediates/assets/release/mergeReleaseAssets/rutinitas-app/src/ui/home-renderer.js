import { toMinutes, formatHMS } from '../lib/time.js';
import { PRIMARY_HIFZ_WINDOW_SECS, SHOW_SPAN_NAV_BEFORE_START } from '../state/constants.js';
import { uiHooks } from '../state/ui-hooks.js';
import { appState, storageWarning, previewSubStep, activeSpanIndex, lastSpanContextKey, customHifzPartIndex, lastCustomHifzContextKey, pendingNavToLastSpan, stateMutationEpoch, lastRenderedSpanMeta, setPreviewSubStep, setActiveSpanIndex, setLastSpanContextKey, setCustomHifzPartIndex, setLastCustomHifzContextKey, setPendingNavToLastSpan, setLastRenderedSpanMeta } from '../state/store.js';
import { normalizeSabaqState, describeCurrentSabaqUnit } from '../domain/sabaq-engine.js';
import { formatReadingTargetForDisplay, getCustomHifzBlockView } from '../domain/manzil-engine.js';
import { getDailyManzilStatus, getDailySabqiStatus, buildDailySchedule, getBlockDurationSecs, getBlockTimerKey, getPrimaryHifzWindowStatus, getCurrentOrNextBlock } from '../domain/schedule-engine.js';
import { rolloverIfNewDay } from '../domain/rollover.js';
import { saveState } from '../state/persistence.js';
import { dom } from './dom-refs.js';
import { evaluateStartGatedAlarms } from '../platform/alarm-wakelock.js';

 export let lastRenderedBlockId = null;

export let lastRenderContext = null;

export let lastRenderedMinuteKey = '';

export function render() {
  const now = new Date();
  if (rolloverIfNewDay(appState, now)) saveState(appState);

  const schedule = buildDailySchedule(now);
  const selection = getCurrentOrNextBlock(now, schedule);
  const block = selection.block;
  const activeHifz = selection.tomorrowSchedule
    ? selection.tomorrowSchedule.hifz
    : (selection.previewSchedule ? selection.previewSchedule.hifz : schedule.hifz);

  evaluateStartGatedAlarms(now);

  dom.topLiveClock.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const pt = schedule.prayerTimes;
  const prayerOrder = [
    { name: 'SUBUH',   time: pt.subuh,   mins: toMinutes(pt.subuh) },
    { name: 'DZUHUR',  time: pt.dzuhur,  mins: toMinutes(pt.dzuhur) },
    { name: 'ASHAR',   time: pt.ashar,   mins: toMinutes(pt.ashar) },
    { name: 'MAGHRIB', time: pt.maghrib, mins: toMinutes(pt.maghrib) },
    { name: 'ISYA',    time: pt.isya,    mins: toMinutes(pt.isya) }
  ];
  const curMins = (now.getHours() * 60) + now.getMinutes();
  let prevPrayer = prayerOrder[prayerOrder.length - 1];
  let nextPrayer = prayerOrder[0];
  for (let i = 0; i < prayerOrder.length; i++) {
    if (curMins < prayerOrder[i].mins) {
      nextPrayer = prayerOrder[i];
      prevPrayer = i === 0 ? prayerOrder[prayerOrder.length - 1] : prayerOrder[i - 1];
      break;
    }
  }
  dom.topPrevPrayer.textContent = `${prevPrayer.name} ${prevPrayer.time}`;
  dom.topNextPrayer.textContent = `${nextPrayer.name} ${nextPrayer.time}`;

  const isActive = selection.status === 'ACTIVE';
  const isTomorrow = selection.status === 'TOMORROW';
  const isSleepLock = block.id === 'sleep_block';
  const isStartGatedBlock = Boolean(block.isPrimaryHifz || block.startGated);

  // [UI-STATUS-STRIP] Gunakan pil status tetap di bawah garis header untuk menampilkan rentang waktu efektif aktivitas (hh:mm -> hh:mm),
  // menggantikan teks #blockWindow yang sebelumnya menduplikasi "LANGKAH X/Y" dan "RENTANG 90 MENIT".
  const timeSpanText = `${block.start} → ${block.end}`;
  if (isSleepLock) {
    dom.stateBadge.classList.add('is-next');
    dom.stateDot.classList.add('hidden');
    dom.stateLabel.textContent = `TERKUNCI · ${timeSpanText}`;
  } else if (isActive) {
    dom.stateBadge.classList.remove('is-next');
    dom.stateDot.classList.remove('hidden');
    dom.stateLabel.textContent = block.shiftMins > 0
      ? `BERGESER · ${timeSpanText}`
      : `AKTIF · ${timeSpanText}`;
  } else if (isTomorrow) {
    dom.stateBadge.classList.add('is-next');
    dom.stateDot.classList.add('hidden');
    dom.stateLabel.textContent = `BESOK · ${timeSpanText}`;
  } else {
    dom.stateBadge.classList.add('is-next');
    dom.stateDot.classList.add('hidden');
    dom.stateLabel.textContent = `BERIKUTNYA · ${timeSpanText}`;
  }

  const isHifzActive = Boolean(appState && appState.hifzEnabled);
  const gateState = isHifzActive ? appState.gateResultToday : null;
  const isSabaqFrozenNow = isHifzActive && Boolean(appState.sabaqFrozen);
  const isContentUri = typeof window !== 'undefined' && window.location && window.location.protocol === 'content:';

  // [FIX-FREEZE-BANNER-ACCURACY]
  // 1. Pisahkan gateState === 'failed' (malam yang sama -> 'SABAQ DIULANG BESOK') dari 'failed_prev' (esok pagi -> 'KEMARIN').
  // 2. Prioritaskan isSabaqFrozenNow di atas 'failed_prev'/'unlogged_prev' agar henti/ulang Manzil-Sabqi hari ini
  //    tidak tertutupi oleh spanduk kemarin.
  // 3. Peringatan jadwal dipindahkan ke #scheduleWarnBanner agar tidak tertimpa oleh status Hifz.
  if (gateState === 'failed') {
    dom.freezeBanner.classList.remove('hidden', 'is-sabaq-only');
    dom.freezeReasonText.textContent = 'SABAQ DIULANG BESOK';
    dom.freezeDayText.textContent = 'ULANGI BESOK';
  } else if (isSabaqFrozenNow) {
    dom.freezeBanner.classList.remove('hidden');
    dom.freezeBanner.classList.add('is-sabaq-only');
    // [FIX-BANNER-TARGET-EXISTENCE] Selaraskan #freezeBanner dengan Dzuhur & gerbang 21:15 agar flag gagal yang usang
    // (misal. setelah Juz Hafalan Lama dikosongkan / rentang target dipersempit) tidak menampilkan klaim ulang untuk target kosong.
    const hasBannerManzil = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[0] && schedule.hifz.steps[0].hasManzilTarget);
    const hasBannerSabqi = Boolean(schedule.hifz && schedule.hifz.steps && schedule.hifz.steps[1] && schedule.hifz.steps[1].hasSabqiTarget);
    const effBannerManzilFail = Boolean(appState.manzilFailedToday) && hasBannerManzil;
    const effBannerSabqiFail = Boolean(appState.sabqiFailedToday) && hasBannerSabqi;
    if (effBannerManzilFail && effBannerSabqiFail) {
      dom.freezeReasonText.textContent = 'MANZIL & SABQI DIULANG BESOK';
      dom.freezeDayText.textContent = 'SABAQ DIHENTIKAN';
    } else if (effBannerManzilFail) {
      dom.freezeReasonText.textContent = 'MANZIL DIULANG BESOK';
      dom.freezeDayText.textContent = 'SABAQ DIHENTIKAN';
    } else if (effBannerSabqiFail) {
      dom.freezeReasonText.textContent = 'SABQI DIULANG BESOK';
      dom.freezeDayText.textContent = 'SABAQ DIHENTIKAN';
    } else {
      dom.freezeReasonText.textContent = 'SABAQ DIHENTIKAN';
      dom.freezeDayText.textContent = 'UBAH DI PENGATURAN';
    }
  } else if (gateState === 'failed_prev') {
    dom.freezeBanner.classList.remove('hidden', 'is-sabaq-only');
    dom.freezeReasonText.textContent = 'SABAQ KEMARIN BELUM LANCAR';
    dom.freezeDayText.textContent = 'ULANGI SABAQ';
  } else if (gateState === 'unlogged_prev') {
    dom.freezeBanner.classList.remove('hidden', 'is-sabaq-only');
    dom.freezeReasonText.textContent = 'KEMARIN BELUM DICATAT · TAHAN HARI';
    dom.freezeDayText.textContent = 'ISI EVALUASI!';
  } else if (storageWarning) {
    dom.freezeBanner.classList.remove('hidden', 'is-sabaq-only');
    dom.freezeReasonText.textContent = 'PENYIMPANAN PENUH · BACKUP JADWAL';
    dom.freezeDayText.textContent = 'CADANGKAN';
  } else if (isContentUri) {
    dom.freezeBanner.classList.remove('hidden');
    dom.freezeBanner.classList.add('is-sabaq-only');
    dom.freezeReasonText.textContent = 'VIEWER TERBATAS (content://) · BUKA DI CHROME';
    dom.freezeDayText.textContent = 'DOWNLOAD JSON';
  } else {
    dom.freezeBanner.classList.add('hidden');
  }

  // [UI-SCHED-BANNER] Spanduk peringatan jadwal tersendiri di bawah #freezeBanner (melebihi tidur / dipangkas / bentrok)
  if (dom.scheduleWarnBanner && dom.scheduleWarnText && dom.scheduleWarnActionText) {
    const schedWarnParts = [];
    if (schedule.deferredBlocks && schedule.deferredBlocks.length > 0) {
      schedWarnParts.push(`${schedule.deferredBlocks.length} AKTIVITAS MELEBIHI WAKTU TIDUR`);
    }
    if (schedule.trimmedPct > 0 || schedule.compressionRatio < 1) {
      const cutPct = schedule.trimmedPct > 0 ? schedule.trimmedPct : Math.max(1, Math.round((1 - schedule.compressionRatio) * 100));
      schedWarnParts.push(`DIPANGKAS ${cutPct}%`);
    }
    const nonDeferredConflictCnt = Array.isArray(schedule.nonDeferredConflicts)
      ? schedule.nonDeferredConflicts.length
      : ((schedule.conflicts && schedule.conflicts.length) || 0);
    if (schedWarnParts.length === 0 && schedule.conflicts && schedule.conflicts.length > 0) {
      schedWarnParts.push(`BENTROK: ${schedule.conflicts.length} JADWAL`);
    } else if (schedWarnParts.length > 0 && nonDeferredConflictCnt > 0) {
      schedWarnParts.push(`BENTROK ${nonDeferredConflictCnt}`);
    }
    if (schedWarnParts.length > 0) {
      dom.scheduleWarnBanner.classList.remove('hidden');
      dom.scheduleWarnText.textContent = schedWarnParts.join(' · ');
      dom.scheduleWarnActionText.textContent = 'CEK JADWAL';
    } else {
      dom.scheduleWarnBanner.classList.add('hidden');
    }
  }

  dom.blockTitle.textContent = block.title;

  const showStepperPreview = isHifzActive && (block.isPrimaryHifz || (isSleepLock && Boolean(activeHifz)));
  let currentDisplaySpans = [];
  let isAuditStep3Displayed = false;
  let previewStepNavMeta = null;
  let customHifzNavMeta = null;

  if (showStepperPreview) {
    setCustomHifzPartIndex(0);
    setLastCustomHifzContextKey('');
    dom.hifzStepperContainer.classList.remove('hidden');
    dom.standardDetailContainer.classList.add('hidden');
    dom.blockProtocol.classList.add('hidden');
    // [FIX-CLEAR-STALE-RX] Kosongkan teks resep standar saat beralih ke stepper agar teks dari blok sebelumnya (mis. gerbang 21:15) tidak tertinggal di DOM.
    if (dom.hifzPrescriptionText) dom.hifzPrescriptionText.textContent = '';

    const isPreviewingNext = !isActive || isSleepLock;
    const shownStepIdx = isPreviewingNext
      ? (previewSubStep % activeHifz.totalSteps)
      : Math.min(appState.primarySubStep, activeHifz.totalSteps - 1);

    const stepData = activeHifz.steps[shownStepIdx];
    isAuditStep3Displayed = Boolean(shownStepIdx === 2 && String(stepData.label || '').includes('AUDIT'));
    dom.subStepLabel.textContent = isPreviewingNext
      ? `${stepData.label} · PRATINJAU ${shownStepIdx + 1}/${activeHifz.totalSteps}`
      : stepData.label;

    dom.substepCard.classList.toggle('is-preview-tap', isPreviewingNext && activeHifz.totalSteps > 1);

    const stepSpans = Array.isArray(stepData.spans) && stepData.spans.length
      ? stepData.spans
      : (stepData.startText && stepData.finishText
          ? [{ startText: stepData.startText, startSub: stepData.startSub, finishText: stepData.finishText, finishSub: stepData.finishSub, startPage: null, startRef: null }]
          : []);
    const spanCtxKey = `step:${block.id}:${selection.status}:${shownStepIdx}:${stepSpans.map((sp) => `${sp.startText}->${sp.finishText}`).join('|')}`;
    if (spanCtxKey !== lastSpanContextKey) {
      setActiveSpanIndex(pendingNavToLastSpan ? Math.max(0, stepSpans.length - 1) : 0);
      setPendingNavToLastSpan(false);
      setLastSpanContextKey(spanCtxKey);
    }
    if (activeSpanIndex >= stepSpans.length) setActiveSpanIndex(Math.max(0, stepSpans.length - 1));
    const curSpan = stepSpans[activeSpanIndex] || null;
    currentDisplaySpans = stepSpans;
    if (isPreviewingNext) {
      previewStepNavMeta = { totalSteps: activeHifz.totalSteps, curStepIdx: shownStepIdx, steps: activeHifz.steps };
    }
    setLastRenderedSpanMeta({
      spans: stepSpans,
      spanIndex: activeSpanIndex,
      activeSpan: curSpan,
      stepOrBlock: 'step',
      partKey: `step:${shownStepIdx}`,
      previewStepNav: previewStepNavMeta,
      customHifzNav: null
    });

    const hasStepBounds = Boolean(curSpan && curSpan.startText && curSpan.finishText);
    if (hasStepBounds) {
      dom.subStepStartVal.textContent = curSpan.startText;
      if (dom.subStepStartSub) dom.subStepStartSub.textContent = curSpan.startSub || '';
      dom.subStepFinishVal.textContent = curSpan.finishText;
      if (dom.subStepFinishSub) dom.subStepFinishSub.textContent = curSpan.finishSub || '';
      dom.subStepStartFinish.classList.remove('hidden');
    } else {
      dom.subStepStartFinish.classList.add('hidden');
    }
    if (dom.subStepNote) {
      const cueStr = String(stepData.cue || '').trim();
      // [MULTI-SPAN-NOTE] Catatan khusus halaman parsial dihapus karena tiap rentang terpisah tampil pada layarnya sendiri;
      // pertahankan hanya catatan penting non-parsial (kosong, ⚠ pace, Target ·, Maghrib ·, atau selesai).
      const shouldShowNote = !hasStepBounds || cueStr.includes('⚠') || cueStr.startsWith('Target ·') || cueStr.startsWith('Maghrib ·') || cueStr.includes('selesai');
      const rawNoteText = !hasStepBounds
        ? (cueStr || stepData.target || 'Belum ada antrean baru')
        : cueStr;
      // [UI-B2C] Buang prefiks berulang "Belum ada Manzil · " karena judul langkah sudah mencantumkan "(BELUM ADA)".
      const noteText = !hasStepBounds
        ? rawNoteText.replace(/^Belum ada (?:Juz di )?Manzil\s*·\s*/u, '')
        : rawNoteText;
      dom.subStepNote.textContent = noteText;
      dom.subStepNote.classList.toggle('hidden', !shouldShowNote || !noteText);
    }
  } else {
    dom.hifzStepperContainer.classList.add('hidden');
    if (dom.subStepStartFinish) dom.subStepStartFinish.classList.add('hidden');
    if (dom.subStepNote) dom.subStepNote.classList.add('hidden');
    dom.standardDetailContainer.classList.remove('hidden');
    const isStdPreview = !isActive || isTomorrow || isSleepLock;
    dom.hifzPrescriptionBox.classList.toggle('is-preview-box', isStdPreview);

    if (block.id === 'presleep_gate' && isActive) {
      // [FIX-CUSTOM-HIFZ-RESET] Bersihkan status navigasi blok kustom Hifz saat memasuki gerbang evaluasi.
      setCustomHifzPartIndex(0);
      setLastCustomHifzContextKey('');
      // [FIX-GATE-DISPLAY] Gerbang 21:15 mewajibkan Manzil (Subuh & Maghrib) dan Sabqi (bila ada antrean) selesai sebelum evaluasi Sabaq.
      const curGateSabaq = normalizeSabaqState(appState.sabaq);
      const curGateDesc = describeCurrentSabaqUnit(curGateSabaq);
      const sunAuditOnly = now.getDay() === 0 && !curGateSabaq.sundayNewSabaq;
      const mGateStatus = getDailyManzilStatus(appState, now);
      const sGateStatus = getDailySabqiStatus(appState);
      const validSabqiCount = sGateStatus.validSabqiCount;
      const manualFrozen = Boolean(appState.sabaqManualFrozen);
      const frozenNow = Boolean(appState.sabaqFrozen);
      const sabaqStopped = mGateStatus.manzilNotPassed || sGateStatus.sabqiNotPassed || frozenNow;

      dom.hifzPrescriptionBox.classList.remove('hidden');
      dom.blockProtocol.classList.toggle('is-preview-box', false);

      const hasAnyManzilToday = mGateStatus.hasDawnManzil || mGateStatus.hasMaghribManzil;
      const effManzilNotPassed = hasAnyManzilToday && mGateStatus.manzilNotPassed;
      const effSabqiNotPassed = validSabqiCount > 0 && sGateStatus.sabqiNotPassed;
      if (sabaqStopped) {
        setLastRenderedSpanMeta({ spans: [], spanIndex: 0, activeSpan: null, stepOrBlock: 'rx' });
        setLastSpanContextKey(`gate:stopped:${block.id}`);
        setActiveSpanIndex(0);
        dom.rxStartFinish.classList.add('hidden');
        dom.hifzPrescriptionText.classList.remove('hidden');
        dom.prescriptionKicker.textContent = 'HAFALAN BARU DIHENTIKAN';
        dom.blockProtocol.textContent = '';
        const manualSuffix = manualFrozen ? ' Aktifkan kembali hafalan baru di Pengaturan saat siap lanjut.' : '';
        if (!effManzilNotPassed && !effSabqiNotPassed) {
          const coreMsg = (sGateStatus.sabqiDone && validSabqiCount > 0)
            ? (hasAnyManzilToday ? 'Manzil dan Sabqi maju.' : 'Sabqi maju.')
            : (hasAnyManzilToday ? 'Manzil maju.' : '');
          const tailMsg = manualFrozen
            ? 'Aktifkan kembali hafalan baru di Pengaturan saat siap lanjut.'
            : 'Hafalan baru dihentikan hari ini.';
          dom.hifzPrescriptionText.textContent = coreMsg
            ? `${coreMsg} ${manualFrozen ? tailMsg : ''}`.trim()
            : tailMsg;
        } else if (effManzilNotPassed && !effSabqiNotPassed) {
          const coreMsg = (sGateStatus.sabqiDone && validSabqiCount > 0)
            ? 'Manzil diulang besok, sedangkan Sabqi maju.'
            : 'Manzil diulang besok.';
          dom.hifzPrescriptionText.textContent = `${coreMsg}${manualSuffix}`;
        } else if (!effManzilNotPassed && effSabqiNotPassed) {
          const coreMsg = hasAnyManzilToday
            ? 'Manzil maju, sedangkan Sabqi diulang besok.'
            : 'Sabqi diulang besok.';
          dom.hifzPrescriptionText.textContent = `${coreMsg}${manualSuffix}`;
        } else {
          const coreMsg = hasAnyManzilToday
            ? 'Manzil dan Sabqi diulang besok.'
            : 'Sabqi diulang besok.';
          dom.hifzPrescriptionText.textContent = `${coreMsg}${manualSuffix}`;
        }
      } else if (curGateDesc.isCompleted) {
        setLastRenderedSpanMeta({ spans: [], spanIndex: 0, activeSpan: null, stepOrBlock: 'rx' });
        setLastSpanContextKey(`gate:done:${block.id}`);
        setActiveSpanIndex(0);
        dom.rxStartFinish.classList.add('hidden');
        dom.hifzPrescriptionText.classList.remove('hidden');
        dom.prescriptionKicker.textContent = curGateSabaq.sabaqCompleted ? 'KHATAM 30 JUZ SELESAI' : 'TARGET HAFALAN SELESAI';
        dom.hifzPrescriptionText.textContent = validSabqiCount > 0
          ? (hasAnyManzilToday
              ? 'Tidak ada hafalan baru. Menutup hari ini, memajukan Manzil dan Sabqi.'
              : 'Tidak ada hafalan baru. Menutup hari ini, memajukan Sabqi.')
          : (curGateSabaq.sabaqCompleted
              ? 'Semua target hafalan dan Sabqi sudah lulus ke Manzil.'
              : 'Target hafalan dan Sabqi sudah lulus ke Manzil.');
        dom.blockProtocol.textContent = 'Pilih target baru di Pengaturan Hafalan kapan saja jika ingin menambah hafalan baru.';
      } else if (sunAuditOnly) {
        setLastRenderedSpanMeta({ spans: [], spanIndex: 0, activeSpan: null, stepOrBlock: 'rx' });
        setLastSpanContextKey(`gate:audit:${block.id}`);
        setActiveSpanIndex(0);
        dom.rxStartFinish.classList.add('hidden');
        dom.hifzPrescriptionText.classList.remove('hidden');
        dom.prescriptionKicker.textContent = 'EVALUASI PEKANAN MINGGU';
        dom.hifzPrescriptionText.textContent = 'Hari Minggu: Evaluasi pekanan Sabqi (tanpa hafalan baru).';
        if (hasAnyManzilToday && validSabqiCount > 0) dom.blockProtocol.textContent = 'Manzil dan Sabqi maju.';
        else if (hasAnyManzilToday) dom.blockProtocol.textContent = 'Manzil maju.';
        else if (validSabqiCount > 0) dom.blockProtocol.textContent = 'Sabqi maju.';
        else dom.blockProtocol.textContent = 'Belum ada antrean Sabqi atau Manzil.';
      } else {
        const hasGateRxBounds = Boolean(curGateDesc.startText && curGateDesc.finishText);
        const gateSpan = hasGateRxBounds
          ? [{ startText: curGateDesc.startText, startSub: curGateDesc.startSub, finishText: curGateDesc.finishText, finishSub: curGateDesc.finishSub, startPage: curGateDesc.startPage || curGateDesc.approxPage || 1, startRef: curGateDesc.startRef || null }]
          : [];
        setLastSpanContextKey(`gate:sabaq:${curGateDesc.startText}:${curGateDesc.finishText}`);
        setActiveSpanIndex(0);
        setLastRenderedSpanMeta({ spans: gateSpan, spanIndex: 0, activeSpan: gateSpan[0] || null, stepOrBlock: 'rx' });
        dom.prescriptionKicker.textContent = 'EVALUASI HAFALAN BARU (SABAQ)';
        dom.hifzPrescriptionText.textContent = formatReadingTargetForDisplay(curGateDesc.unitFull || curGateDesc.unitShort);
        dom.hifzPrescriptionText.classList.toggle('hidden', hasGateRxBounds);
        if (hasGateRxBounds) {
          dom.rxStartVal.textContent = curGateDesc.startText;
          if (dom.rxStartSub) dom.rxStartSub.textContent = curGateDesc.startSub || '';
          dom.rxFinishVal.textContent = curGateDesc.finishText;
          if (dom.rxFinishSub) dom.rxFinishSub.textContent = curGateDesc.finishSub || '';
          dom.rxStartFinish.classList.remove('hidden');
        } else {
          dom.rxStartFinish.classList.add('hidden');
        }
        dom.blockProtocol.textContent = '';
      }
    } else {
      const isTomPreview = Boolean(selection.tomorrowSchedule || selection.previewSchedule);
      const customView = getCustomHifzBlockView(activeHifz, block, isTomPreview);

      if (customView && customView.parts.length >= 1) {
        const customCtxKey = `chv:${block.id}:${selection.status}:${customView.mode}:${customView.parts.map((pt) => `${pt.kind}:${pt.spans.map((sp) => `${sp.startText}->${sp.finishText}`).join('|')}`).join('||')}`;
        if (customCtxKey !== lastCustomHifzContextKey) {
          // [FIX-CUSTOM-HIFZ-PART-SYNC] Saat mode/bagian customView berubah (mis. repeat_manzil -> repeat_both),
          // reset activeSpanIndex & pendingNavToLastSpan bersama customHifzPartIndex agar span akhir mode lama
          // tidak terbawa ke part 0 mode baru.
          setCustomHifzPartIndex(0);
          setActiveSpanIndex(0);
          setPendingNavToLastSpan(false);
          setLastCustomHifzContextKey(customCtxKey);
        }
        if (customHifzPartIndex >= customView.parts.length) setCustomHifzPartIndex(Math.max(0, customView.parts.length - 1));
        const activeCustomPart = customView.parts[customHifzPartIndex];
        const rxSpans = Array.isArray(activeCustomPart.spans) ? activeCustomPart.spans : [];
        // [FIX-CUSTOM-HIFZ-PART-SYNC] Sertakan customView.mode di rxCtxKey agar pergantian mode dengan spans part0 identik tetap memperbarui lastSpanContextKey.
        const rxCtxKey = `rx:${block.id}:${selection.status}:${customView.mode}:part${customHifzPartIndex}:${rxSpans.map((sp) => `${sp.startText}->${sp.finishText}`).join('|')}`;
        if (rxCtxKey !== lastSpanContextKey) {
          setActiveSpanIndex(pendingNavToLastSpan ? Math.max(0, rxSpans.length - 1) : 0);
          setPendingNavToLastSpan(false);
          setLastSpanContextKey(rxCtxKey);
        }
        if (activeSpanIndex >= rxSpans.length) setActiveSpanIndex(Math.max(0, rxSpans.length - 1));
        const curRxSpan = rxSpans[activeSpanIndex] || null;
        currentDisplaySpans = rxSpans;
        customHifzNavMeta = { mode: customView.mode, parts: customView.parts, curPartIdx: customHifzPartIndex };
        setLastRenderedSpanMeta({
          spans: rxSpans,
          spanIndex: activeSpanIndex,
          activeSpan: curRxSpan,
          stepOrBlock: 'rx',
          partKey: `custom:${customView.mode}:${customHifzPartIndex}`,
          previewStepNav: null,
          customHifzNav: customHifzNavMeta
        });

        dom.blockProtocol.classList.toggle('is-preview-box', false);
        dom.blockProtocol.textContent = block.protocol;
        dom.hifzPrescriptionBox.classList.remove('hidden');
        dom.prescriptionKicker.textContent = activeCustomPart.kicker;
        dom.hifzPrescriptionText.textContent = '';
        dom.hifzPrescriptionText.classList.add('hidden');
        if (curRxSpan && curRxSpan.startText && curRxSpan.finishText) {
          dom.rxStartVal.textContent = curRxSpan.startText;
          if (dom.rxStartSub) dom.rxStartSub.textContent = curRxSpan.startSub || '';
          dom.rxFinishVal.textContent = curRxSpan.finishText;
          if (dom.rxFinishSub) dom.rxFinishSub.textContent = curRxSpan.finishSub || '';
          dom.rxStartFinish.classList.remove('hidden');
        } else {
          dom.rxStartFinish.classList.add('hidden');
        }
      } else {
        setCustomHifzPartIndex(0);
        setLastCustomHifzContextKey('');
        const sleepReadPreview = isSleepLock && !isHifzActive && Boolean(activeHifz);
        const effTarget = sleepReadPreview ? activeHifz.targetShort : block.hifzTarget;
        const effTargetStart = sleepReadPreview ? activeHifz.targetStart : block.hifzTargetStart;
        const effTargetStartSub = sleepReadPreview ? activeHifz.targetStartSub : block.hifzTargetStartSub;
        const effTargetFinish = sleepReadPreview ? activeHifz.targetFinish : block.hifzTargetFinish;
        const effTargetFinishSub = sleepReadPreview ? activeHifz.targetFinishSub : block.hifzTargetFinishSub;
        const rawRxSpans = sleepReadPreview
          ? (Array.isArray(activeHifz.targetSpans) ? activeHifz.targetSpans : [])
          : (Array.isArray(block.hifzTargetSpans) ? block.hifzTargetSpans : []);
        const rxSpans = rawRxSpans.length
          ? rawRxSpans
          : (effTargetStart && effTargetFinish
              ? [{ startText: effTargetStart, startSub: effTargetStartSub, finishText: effTargetFinish, finishSub: effTargetFinishSub, startPage: null, startRef: null }]
              : []);
        const rxCtxKey = `rx:${block.id}:${selection.status}:${isHifzActive ? 1 : 0}:${sleepReadPreview ? 1 : 0}:${rxSpans.map((sp) => `${sp.startText}->${sp.finishText}`).join('|')}`;
        if (rxCtxKey !== lastSpanContextKey) {
          setActiveSpanIndex(0);
          setPendingNavToLastSpan(false);
          setLastSpanContextKey(rxCtxKey);
        }
        if (activeSpanIndex >= rxSpans.length) setActiveSpanIndex(Math.max(0, rxSpans.length - 1));
        const curRxSpan = rxSpans[activeSpanIndex] || null;
        currentDisplaySpans = rxSpans;
        setLastRenderedSpanMeta({
          spans: rxSpans,
          spanIndex: activeSpanIndex,
          activeSpan: curRxSpan,
          stepOrBlock: 'rx',
          partKey: 'rx',
          previewStepNav: null,
          customHifzNav: null
        });

        // [FIX-BACAAN-DONE-LABEL] Tampilkan status selesai pada Mode Bacaan ketika target rentang atau khatam 30 Juz telah tuntas.
        const readSabaqNorm = !isHifzActive ? normalizeSabaqState(appState.sabaq) : null;
        const readSabaqDesc = readSabaqNorm ? describeCurrentSabaqUnit(readSabaqNorm) : null;
        const isReadBlockDone = Boolean(readSabaqDesc && readSabaqDesc.isCompleted && (block.id === 'primary_hifz' || sleepReadPreview));

        dom.blockProtocol.classList.toggle('is-preview-box', isStdPreview && !effTarget);
        dom.blockProtocol.textContent = isReadBlockDone ? (readSabaqDesc.cue || block.protocol) : block.protocol;

        if (effTarget) {
          const hasRxBounds = Boolean(curRxSpan && curRxSpan.startText && curRxSpan.finishText);
          dom.hifzPrescriptionBox.classList.remove('hidden');
          dom.prescriptionKicker.textContent = sleepReadPreview
            ? (isReadBlockDone
                ? (readSabaqNorm.sabaqCompleted ? 'PRATINJAU · KHATAM 30 JUZ SELESAI' : 'PRATINJAU · TARGET BACAAN SELESAI')
                : 'PRATINJAU TARGET BACAAN BESOK')
            : (!isHifzActive
                ? (isReadBlockDone
                    ? (readSabaqNorm.sabaqCompleted ? 'KHATAM 30 JUZ SELESAI' : 'TARGET BACAAN SELESAI')
                    : 'TARGET BACAAN')
                : ((block.id === 'hv_maghrib_manzil' || block.id === 'lv_maghrib_manzil')
                    ? 'TARGET MANZIL MAGHRIB'
                    : 'TARGET HAFALAN'));
          dom.hifzPrescriptionText.textContent = formatReadingTargetForDisplay(effTarget);
          dom.hifzPrescriptionText.classList.toggle('hidden', hasRxBounds);
          if (hasRxBounds) {
            dom.rxStartVal.textContent = curRxSpan.startText;
            if (dom.rxStartSub) dom.rxStartSub.textContent = curRxSpan.startSub || '';
            dom.rxFinishVal.textContent = curRxSpan.finishText;
            if (dom.rxFinishSub) dom.rxFinishSub.textContent = curRxSpan.finishSub || '';
            dom.rxStartFinish.classList.remove('hidden');
          } else {
            dom.rxStartFinish.classList.add('hidden');
          }
        } else {
          dom.hifzPrescriptionBox.classList.add('hidden');
          dom.hifzPrescriptionText.textContent = '';
          dom.hifzPrescriptionText.classList.remove('hidden');
          dom.rxStartFinish.classList.add('hidden');
        }
      }
    }
    dom.standardDetailContainer.classList.toggle('hidden', dom.hifzPrescriptionBox.classList.contains('hidden'));
    dom.blockProtocol.classList.toggle('hidden', !String(dom.blockProtocol.textContent || '').trim());
  }

  // [UI-HOME-FIXED-BLOCK] Sembunyikan wrapper Block saat kedua kontainer kosong (aktivitas non-target)
  // agar tidak menambah jarak ganda di atas kotak log .shell-main.
  if (dom.shellBlockFixed) {
    const hasVisibleBlock = !dom.hifzStepperContainer.classList.contains('hidden')
      || !dom.standardDetailContainer.classList.contains('hidden');
    dom.shellBlockFixed.classList.toggle('hidden', !hasVisibleBlock);
  }

  // [UI-LOG-WELL] Sembunyikan kartu log sepenuhnya bila seluruh isi log/spanduk sedang tersembunyi.
  if (dom.shellLogBox) {
    const hasVisibleLog = Boolean(
      (dom.subStepNote && !dom.subStepNote.classList.contains('hidden'))
      || (dom.blockProtocol && !dom.blockProtocol.classList.contains('hidden'))
      || (dom.freezeBanner && !dom.freezeBanner.classList.contains('hidden'))
      || (dom.scheduleWarnBanner && !dom.scheduleWarnBanner.classList.contains('hidden'))
    );
    dom.shellLogBox.classList.toggle('hidden', !hasVisibleLog);
  }

  const isReadyFlex = isActive && !isSleepLock && isStartGatedBlock && !selection.timerRunning;
  const isRunningFlex = isActive && !isSleepLock && isStartGatedBlock && selection.timerRunning;
  const tKey = getBlockTimerKey(block);
  const timerRec = appState.blockTimers && appState.blockTimers[tKey];
  const hasResettableTimer = Boolean(!isSleepLock && isStartGatedBlock && timerRec && timerRec.startedAtMs);

  // [UI-CONTINUOUS-STEPPER] Atur mode garis langkah:
  // 1. Hafalan Subuh aktif -> 2/3 segmen langkah diskret.
  // 2. Menunggu / pratinjau / tidur -> bilah kontinu mengisi kiri->kanan (0% -> 100%).
  // 3. Timer aktif non-Hafalan Subuh -> bilah kontinu mengosong kanan->kiri (100% -> 0%).
  const isDiscreteDawnStepper = Boolean(isHifzActive && block.isPrimaryHifz && isActive && !isSleepLock);
  const isDiscreteCustomHifzStepper = Boolean(!isDiscreteDawnStepper && customHifzNavMeta && customHifzNavMeta.parts.length === 2);
  let continuousBarMeta = { active: false, mode: 'discrete', totalSecs: 0 };
  dom.stepperBars.classList.remove('hidden');
  if (isDiscreteDawnStepper) {
    dom.stepperBars.classList.remove('is-continuous');
    if (activeHifz.totalSteps === 2) {
      dom.stepperBars.classList.add('two-steps');
      dom.stepBars[2].classList.add('hidden');
    } else {
      dom.stepperBars.classList.remove('two-steps');
      dom.stepBars[2].classList.remove('hidden');
    }
    const activeStepIdx = Math.min(appState.primarySubStep, activeHifz.totalSteps - 1);
    dom.stepBars.forEach((bar, idx) => {
      if (idx < activeHifz.totalSteps) bar.classList.toggle('active', idx <= activeStepIdx);
    });
  } else if (isDiscreteCustomHifzStepper) {
    // [CUSTOM-HIFZ-STEPPER] Tampilkan stepper 2-bar diskret (Bar 1: 1. ULANGI MANZIL, Bar 2: 2. ULANGI SABQI)
    // persis seperti Fajar saat blok kustom Hafalan sedang menampilkan 'Ulangi Manzil & Sabqi'.
    dom.stepperBars.classList.remove('is-continuous');
    dom.stepperBars.classList.add('two-steps');
    dom.stepBars[2].classList.add('hidden');
    dom.stepBars.forEach((bar, idx) => {
      if (idx < 2) bar.classList.toggle('active', idx <= customHifzNavMeta.curPartIdx);
    });
  } else {
    dom.stepperBars.classList.remove('two-steps');
    dom.stepperBars.classList.add('is-continuous');
    dom.stepBars.forEach((bar) => bar.classList.remove('active'));
    if (isSleepLock || !isActive) {
      let totalWaitSecs = 60;
      if (isSleepLock) {
        const wakeM = typeof block.endMins === 'number' ? block.endMins : toMinutes(block.end);
        totalWaitSecs = Math.max(60, ((1440 - 1320) + wakeM) * 60);
      } else if (isTomorrow) {
        const dayCeil = isHifzActive ? 1275 : 1320;
        const nextStart = typeof block.startMins === 'number' ? block.startMins : toMinutes(block.start);
        totalWaitSecs = Math.max(60, ((1440 - dayCeil) + nextStart) * 60);
      } else {
        const blockStartM = typeof block.startMins === 'number' ? block.startMins : toMinutes(block.start);
        const nonSleepToday = schedule.blocks.filter((b) => b.id !== 'presleep_gate' && b.id !== 'sleep_block');
        const wakeBoundary = nonSleepToday.length
          ? Math.min(toMinutes('04:30'), ...nonSleepToday.map((b) => (typeof b.origStartMins === 'number' ? b.origStartMins : toMinutes(b.start))))
          : toMinutes('04:30');
        const prevEndList = schedule.blocks
          .filter((b) => b.id !== 'sleep_block' && typeof b.endMins === 'number' && b.endMins <= blockStartM)
          .map((b) => b.endMins);
        const waitStartM = prevEndList.length ? Math.max(...prevEndList) : Math.min(wakeBoundary, blockStartM);
        totalWaitSecs = Math.max(1, (blockStartM - waitStartM) * 60);
      }
      const waitPct = totalWaitSecs <= 1 ? 1 : Math.max(0, Math.min(1, 1 - (selection.targetSecs / totalWaitSecs)));
      if (dom.stepBarFill) dom.stepBarFill.style.width = `${(waitPct * 100).toFixed(2)}%`;
      continuousBarMeta = { active: true, mode: 'wait', totalSecs: totalWaitSecs };
    } else {
      let totalTimerSecs = 60;
      if (isStartGatedBlock) {
        totalTimerSecs = Math.max(1, (timerRec && Number(timerRec.durSecs) > 0) ? Number(timerRec.durSecs) : getBlockDurationSecs(block, activeHifz));
      } else {
        const bStartM = typeof block.startMins === 'number' ? block.startMins : toMinutes(block.start);
        const bEndM = typeof block.endMins === 'number' ? block.endMins : toMinutes(block.end);
        totalTimerSecs = Math.max(60, (bEndM - bStartM) * 60);
      }
      const timerPct = isReadyFlex ? 1 : Math.max(0, Math.min(1, selection.targetSecs / totalTimerSecs));
      if (dom.stepBarFill) dom.stepBarFill.style.width = `${(timerPct * 100).toFixed(2)}%`;
      continuousBarMeta = { active: true, mode: 'timer', totalSecs: totalTimerSecs };
    }
  }

  dom.resetTimerBtn.classList.toggle('hidden', !hasResettableTimer);

  const showDualSubtimer = Boolean(block.isPrimaryHifz && !isTomorrow);
  if (dom.timersGrid) dom.timersGrid.classList.toggle('is-single', !showDualSubtimer);
  if (showDualSubtimer) {
    const winStatus = getPrimaryHifzWindowStatus(now);
    dom.windowSubtimerBox.classList.remove('hidden');
    dom.windowSubtimerBox.classList.toggle('is-overrun', winStatus.running && winStatus.overrunSecs > 0);
    if (winStatus.running) {
      if (winStatus.overrunSecs > 0) {
        dom.windowSubtimerKicker.textContent = 'RENTANG 90 MENIT · LEWAT';
        dom.windowSubtimerVal.textContent = `+${formatHMS(winStatus.overrunSecs)}`;
      } else {
        dom.windowSubtimerKicker.textContent = 'SISA RENTANG 90 MENIT';
        dom.windowSubtimerVal.textContent = formatHMS(winStatus.remainingSecs);
      }
    } else {
      // [UI-B1B] Buang ' · SIAP' pada rentang 90 menit agar kotak kanan tetap ringkas.
      dom.windowSubtimerKicker.textContent = 'RENTANG 90 MENIT';
      dom.windowSubtimerVal.textContent = formatHMS(PRIMARY_HIFZ_WINDOW_SECS);
    }
  } else {
    dom.windowSubtimerBox.classList.add('hidden');
    dom.windowSubtimerBox.classList.remove('is-overrun');
  }

  const safeDawnStepIdx = activeHifz ? Math.min(appState.primarySubStep, activeHifz.totalSteps - 1) : 0;
  const isMaghribManzilBlock = Boolean(block && (block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil'));
  const isDawnChoiceStep = Boolean(
    block.isPrimaryHifz
    && isActive
    && !isSleepLock
    && selection.timerRunning
    && safeDawnStepIdx < 2
    && activeHifz
    && activeHifz.steps[safeDawnStepIdx]
  );
  // [FIX-MAGHRIB-MANZIL-CHOICE] Sesi Manzil Maghrib juga memakai pilihan MANZIL SELESAI / ULANGI MANZIL BESOK
  // agar Manzil hanya maju bila lulus di kedua sesi (Subuh + Maghrib).
  const isMaghribChoiceBlock = Boolean(
    isMaghribManzilBlock
    && isActive
    && !isSleepLock
    && selection.timerRunning
  );
  const isChoicePromptActive = isDawnChoiceStep || isMaghribChoiceBlock;

  const isTimerExpired = isRunningFlex && selection.targetSecs === 0;
  dom.liveTimer.classList.toggle('is-expired', isTimerExpired);
  dom.timerModeLabel.classList.toggle('is-expired', isTimerExpired);

  // [UI-TIMER-LABEL-1A-1B] Sembunyikan #timerModeLabel pada blok aktif (siap/berjalan/habis & SISA WAKTU) agar kotak timer ringkas
  // dan tingginya konsisten; tampilkan hanya saat menunggu mulai / besok / tidur (1b).
  if (isReadyFlex) {
    const durSecs = getBlockDurationSecs(block, activeHifz);
    dom.timerModeLabel.classList.add('hidden');
    dom.timerModeLabel.textContent = '';
    dom.liveTimer.textContent = formatHMS(durSecs);
  } else if (isRunningFlex) {
    dom.timerModeLabel.classList.add('hidden');
    dom.timerModeLabel.textContent = '';
    dom.liveTimer.textContent = isTimerExpired ? '00:00' : formatHMS(selection.targetSecs);
  } else if (isActive && !isSleepLock) {
    dom.timerModeLabel.classList.add('hidden');
    dom.timerModeLabel.textContent = '';
    dom.liveTimer.textContent = formatHMS(selection.targetSecs);
  } else {
    dom.timerModeLabel.classList.remove('hidden');
    dom.timerModeLabel.textContent = isSleepLock
      ? 'BANGUN BERIKUTNYA DALAM'
      : 'MULAI DALAM';
    dom.liveTimer.textContent = formatHMS(selection.targetSecs);
  }

  const curSabaqGate = normalizeSabaqState(appState.sabaq);
  const curSabaqDescGate = describeCurrentSabaqUnit(curSabaqGate);
  const sunAuditGate = now.getDay() === 0 && !curSabaqGate.sundayNewSabaq;
  const mGateFooterStatus = getDailyManzilStatus(appState, now);
  const sGateFooterStatus = getDailySabqiStatus(appState);
  const sabaqStoppedAtGate = Boolean(mGateFooterStatus.manzilNotPassed || sGateFooterStatus.sabqiNotPassed || appState.sabaqFrozen);

  const hasMultiSpan = currentDisplaySpans.length > 1;
  const isLastSpan = !hasMultiSpan || activeSpanIndex >= currentDisplaySpans.length - 1;
  const isPreviewFooterState = isSleepLock || !isActive;

  // [FIX-SPAN-BTN-TEXT] Tetapkan label '<' / '>' lewat JS agar konsisten di DOM nyata maupun mock DOM pengujian.
  if (dom.previewSpanPrevBtn) dom.previewSpanPrevBtn.textContent = '<';
  if (dom.previewSpanNextBtn) {
    dom.previewSpanNextBtn.textContent = '>';
    dom.previewSpanNextBtn.classList.remove('is-step-label');
  }
  if (dom.primaryInlinePrevBtn) dom.primaryInlinePrevBtn.textContent = '<';
  if (dom.primaryInlineNextBtn) {
    dom.primaryInlineNextBtn.textContent = '>';
    dom.primaryInlineNextBtn.classList.remove('is-step-label');
  }
  if (dom.dawnSpanPrevBtn) dom.dawnSpanPrevBtn.textContent = '<';
  if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.textContent = '>';

  // Reset visibilitas baris navigasi rentang sebelum memilih mode footer aktif.
  if (dom.previewSpanNavRow) dom.previewSpanNavRow.classList.add('hidden');
  if (dom.primaryActionRow) dom.primaryActionRow.classList.remove('has-pass-btn');
  if (dom.primaryInlinePrevBtn) dom.primaryInlinePrevBtn.classList.add('hidden');
  if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.classList.add('hidden');
  if (dom.dawnChoicePrimaryRow) dom.dawnChoicePrimaryRow.classList.remove('has-pass-btn');
  if (dom.dawnSpanPrevBtn) dom.dawnSpanPrevBtn.classList.add('hidden');
  if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.classList.add('hidden');
  if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.disabled = false;

  if (block.id === 'presleep_gate' && isActive) {
    if (dom.dawnStepChoiceGroup) dom.dawnStepChoiceGroup.classList.add('hidden');
    if (sabaqStoppedAtGate) {
      // Saat Sabaq berhenti karena Manzil/Sabqi gagal atau Pengaturan, gerbang hanya menampilkan
      // alasan berhenti + satu tombol tutup hari (tanpa pilihan lulus/ulangi Sabaq).
      dom.gateActionGroup.classList.add('hidden');
      dom.primaryActionBtn.classList.remove('hidden', 'is-preview-inspect');
      dom.primaryActionBtn.disabled = false;
      dom.primaryActionBtn.textContent = 'TANDAI SELESAI';
    } else {
      dom.primaryActionBtn.classList.add('hidden');
      dom.gateActionGroup.classList.remove('hidden');
      if (curSabaqDescGate.isCompleted) {
        dom.gatePassBtn.textContent = 'TANDAI SELESAI';
        dom.gateFailBtn.classList.add('hidden');
      } else if (sunAuditGate) {
        dom.gatePassBtn.textContent = 'SELESAIKAN AUDIT MINGGU';
        dom.gateFailBtn.classList.add('hidden');
      } else {
        dom.gatePassBtn.textContent = 'SABAQ SELESAI';
        dom.gateFailBtn.classList.remove('hidden');
        dom.gateFailBtn.textContent = 'ULANGI SABAQ BESOK';
      }
    }
  } else if (isDawnChoiceStep || isMaghribChoiceBlock) {
    // [MULTI-SPAN-CHOICE] Saat timer berjalan & rentang >1: tampilkan < | > di posisi tombol SELESAI;
    // di rentang terakhir, tampilkan < | MANZIL/SABQI SELESAI.
    dom.gateActionGroup.classList.add('hidden');
    dom.primaryActionBtn.classList.add('hidden');
    if (dom.dawnStepChoiceGroup) dom.dawnStepChoiceGroup.classList.remove('hidden');
    if (hasMultiSpan) {
      if (dom.dawnSpanPrevBtn) {
        dom.dawnSpanPrevBtn.classList.remove('hidden');
        dom.dawnSpanPrevBtn.disabled = activeSpanIndex <= 0;
      }
      if (isLastSpan) {
        if (dom.dawnChoicePrimaryRow) dom.dawnChoicePrimaryRow.classList.add('has-pass-btn');
        if (dom.dawnStepPassBtn) {
          dom.dawnStepPassBtn.classList.remove('hidden');
          dom.dawnStepPassBtn.disabled = false;
        }
        if (dom.dawnSpanNextBtn) dom.dawnSpanNextBtn.classList.add('hidden');
      } else {
        if (dom.dawnStepPassBtn) {
          dom.dawnStepPassBtn.classList.add('hidden');
          // [GUARD-HIDDEN-PASS] Cegah pemicuan selesai sebelum menelusuri semua span.
          dom.dawnStepPassBtn.disabled = true;
        }
        if (dom.dawnSpanNextBtn) {
          dom.dawnSpanNextBtn.classList.remove('hidden');
          dom.dawnSpanNextBtn.disabled = false;
        }
      }
    } else if (dom.dawnStepPassBtn) {
      dom.dawnStepPassBtn.classList.remove('hidden');
    }
    if (isMaghribChoiceBlock || safeDawnStepIdx === 0) {
      const hasManzilOpt = isMaghribChoiceBlock || Boolean(activeHifz && activeHifz.steps[0] && activeHifz.steps[0].hasManzilTarget);
      if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.textContent = 'MANZIL SELESAI';
      if (dom.dawnStepRepeatBtn) {
        dom.dawnStepRepeatBtn.textContent = 'ULANGI MANZIL BESOK';
        dom.dawnStepRepeatBtn.classList.toggle('hidden', !hasManzilOpt);
      }
    } else {
      if (dom.dawnStepPassBtn) dom.dawnStepPassBtn.textContent = 'SABQI SELESAI';
      if (dom.dawnStepRepeatBtn) {
        dom.dawnStepRepeatBtn.textContent = 'ULANGI SABQI BESOK';
        dom.dawnStepRepeatBtn.classList.toggle('hidden', !Boolean(activeHifz.steps[1].hasSabqiTarget));
      }
    }
  } else {
    if (dom.dawnStepChoiceGroup) dom.dawnStepChoiceGroup.classList.add('hidden');
    dom.gateActionGroup.classList.add('hidden');
    dom.primaryActionBtn.classList.remove('hidden');
    dom.primaryActionBtn.classList.remove('is-preview-inspect');

    // [PREVIEW-NAV-SABQI] Saat pratinjau (atau sebelum MULAI jika SHOW_SPAN_NAV_BEFORE_START aktif), tampilkan baris < | >
    // dan ganti '>' di akhir Manzil/Sabqi dengan tombol navigasi langkah ('SABQI', 'SABAQ', atau 'AUDIT MINGGU')
    // agar pengguna dapat meninjau seluruh langkah & rentang tanpa menandai kelulusan evaluasi Fajar.
    const canShowPreviewNavSlot = isPreviewFooterState || (SHOW_SPAN_NAV_BEFORE_START && isReadyFlex);
    const showPreviewSpanNav = Boolean(canShowPreviewNavSlot && (
      (previewStepNavMeta && (previewStepNavMeta.totalSteps > 1 || currentDisplaySpans.length > 1))
      || (customHifzNavMeta && (customHifzNavMeta.parts.length > 1 || currentDisplaySpans.length > 1))
      || hasMultiSpan
    ));
    if (showPreviewSpanNav && dom.previewSpanNavRow && dom.previewSpanPrevBtn && dom.previewSpanNextBtn) {
      dom.previewSpanNavRow.classList.remove('hidden');
      if (previewStepNavMeta) {
        const curStep = previewStepNavMeta.curStepIdx;
        const totalSteps = previewStepNavMeta.totalSteps;
        const hasNextInStep = activeSpanIndex < currentDisplaySpans.length - 1;
        const hasNextStep = curStep < totalSteps - 1;
        dom.previewSpanPrevBtn.disabled = curStep === 0 && activeSpanIndex <= 0;
        if (hasNextInStep) {
          dom.previewSpanNextBtn.disabled = false;
          dom.previewSpanNextBtn.textContent = '>';
        } else if (hasNextStep) {
          const nextStepObj = previewStepNavMeta.steps && previewStepNavMeta.steps[curStep + 1];
          const nextLabel = curStep === 0
            ? 'SABQI'
            : (nextStepObj && String(nextStepObj.label || '').includes('AUDIT') ? 'AUDIT MINGGU' : 'SABAQ');
          dom.previewSpanNextBtn.disabled = false;
          dom.previewSpanNextBtn.textContent = nextLabel;
          dom.previewSpanNextBtn.classList.add('is-step-label');
        } else {
          dom.previewSpanNextBtn.disabled = true;
          dom.previewSpanNextBtn.textContent = '>';
        }
      } else if (customHifzNavMeta) {
        const curPart = customHifzNavMeta.curPartIdx;
        const totalParts = customHifzNavMeta.parts.length;
        const hasNextInPart = activeSpanIndex < currentDisplaySpans.length - 1;
        const hasNextPart = curPart < totalParts - 1;
        dom.previewSpanPrevBtn.disabled = curPart === 0 && activeSpanIndex <= 0;
        if (hasNextInPart) {
          dom.previewSpanNextBtn.disabled = false;
          dom.previewSpanNextBtn.textContent = '>';
        } else if (hasNextPart) {
          dom.previewSpanNextBtn.disabled = false;
          dom.previewSpanNextBtn.textContent = 'SABQI';
          dom.previewSpanNextBtn.classList.add('is-step-label');
        } else {
          dom.previewSpanNextBtn.disabled = true;
          dom.previewSpanNextBtn.textContent = '>';
        }
      } else {
        dom.previewSpanPrevBtn.disabled = activeSpanIndex <= 0;
        dom.previewSpanNextBtn.disabled = activeSpanIndex >= currentDisplaySpans.length - 1;
      }
    }

    // [LOCKED-LABEL-TERKUNCI] Seluruh status terkunci/menunggu memakai 'TERKUNCI' tanpa '(SAMPAI ...)'
    // karena rentang jam sudah tertera pada pil status atas.
    if (isSleepLock || !isActive) {
      dom.primaryActionBtn.disabled = true;
      dom.primaryActionBtn.textContent = 'TERKUNCI';
    } else if (isReadyFlex) {
      dom.primaryActionBtn.disabled = false;
      // [UI-B1A] Hapus pengulangan durasi di tombol mulai karena angka timer sudah tertera di kotak waktu.
      dom.primaryActionBtn.textContent = block.isPrimaryHifz
        ? `MULAI LANGKAH ${appState.primarySubStep + 1}`
        : 'MULAI TIMER';
    } else if (block.isPrimaryHifz) {
      dom.primaryActionBtn.disabled = false;
      dom.primaryActionBtn.textContent = appState.primarySubStep < activeHifz.totalSteps - 1
        ? `SELESAIKAN LANGKAH ${appState.primarySubStep + 1} DARI ${activeHifz.totalSteps}`
        : 'SELESAIKAN AKTIVITAS HAFALAN';

      // Langkah 3 Audit Pekanan Minggu (Sabqi 7 hari): tampilkan < / > menggantikan SELESAIKAN AKTIVITAS HAFALAN jika >1 rentang.
      if (isAuditStep3Displayed && hasMultiSpan) {
        if (dom.primaryInlinePrevBtn) {
          dom.primaryInlinePrevBtn.classList.remove('hidden');
          dom.primaryInlinePrevBtn.disabled = activeSpanIndex <= 0;
        }
        if (isLastSpan) {
          if (dom.primaryActionRow) dom.primaryActionRow.classList.add('has-pass-btn');
          dom.primaryActionBtn.classList.remove('hidden');
          dom.primaryActionBtn.disabled = false;
          if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.classList.add('hidden');
        } else {
          dom.primaryActionBtn.classList.add('hidden');
          // [GUARD-HIDDEN-PASS] Cegah pemicuan selesai Audit Minggu sebelum menelusuri semua span.
          dom.primaryActionBtn.disabled = true;
          if (dom.primaryInlineNextBtn) {
            dom.primaryInlineNextBtn.classList.remove('hidden');
            dom.primaryInlineNextBtn.disabled = false;
          }
        }
      }
    } else {
      // [CUSTOM-HIFZ-OPTION-A] Pada blok aktif non-Fajar (mis. Dzuhur Ulangi Manzil & Sabqi atau multi-span),
      // gunakan Option A: < | > atau < | SABQI sampai rentang terakhir, lalu < | SELESAI (50/50).
      const customPartsCount = customHifzNavMeta ? customHifzNavMeta.parts.length : 1;
      const customCurPart = customHifzNavMeta ? customHifzNavMeta.curPartIdx : 0;
      const showCustomInlineNav = customPartsCount > 1 || hasMultiSpan;
      if (showCustomInlineNav) {
        const isFirstSpanAll = customCurPart === 0 && activeSpanIndex <= 0;
        const isLastSpanAll = customCurPart >= customPartsCount - 1 && activeSpanIndex >= currentDisplaySpans.length - 1;
        if (dom.primaryInlinePrevBtn) {
          dom.primaryInlinePrevBtn.classList.remove('hidden');
          dom.primaryInlinePrevBtn.disabled = isFirstSpanAll;
        }
        if (isLastSpanAll) {
          if (dom.primaryActionRow) dom.primaryActionRow.classList.add('has-pass-btn');
          dom.primaryActionBtn.classList.remove('hidden');
          dom.primaryActionBtn.disabled = false;
          dom.primaryActionBtn.textContent = 'SELESAI';
          if (dom.primaryInlineNextBtn) dom.primaryInlineNextBtn.classList.add('hidden');
        } else {
          dom.primaryActionBtn.classList.add('hidden');
          dom.primaryActionBtn.disabled = true;
          if (dom.primaryInlineNextBtn) {
            const isSwitchingToSabqi = activeSpanIndex >= currentDisplaySpans.length - 1 && customCurPart < customPartsCount - 1;
            dom.primaryInlineNextBtn.classList.remove('hidden');
            dom.primaryInlineNextBtn.disabled = false;
            dom.primaryInlineNextBtn.textContent = isSwitchingToSabqi ? 'SABQI' : '>';
            dom.primaryInlineNextBtn.classList.toggle('is-step-label', isSwitchingToSabqi);
          }
        }
      } else {
        dom.primaryActionBtn.disabled = false;
        dom.primaryActionBtn.textContent = 'TANDAI SELESAI';
      }
    }
  }

  const undoCount = Array.isArray(appState.undoStack) ? appState.undoStack.length : 0;
  if (undoCount > 0) {
    const topAct = appState.undoStack[undoCount - 1];
    const shortLabel = topAct.label ? ` · ${topAct.label}` : '';
    dom.undoBtn.textContent = undoCount > 1 ? `BATALKAN AKSI (${undoCount})${shortLabel}` : `BATALKAN AKSI TERAKHIR${shortLabel}`;
    dom.undoBtn.classList.remove('hidden');
  } else {
    dom.undoBtn.classList.add('hidden');
  }

  if (dom.scheduleHandleSummary) {
    const dayOnly = schedule.blocks.filter((b) => b.id !== 'sleep_block');
    const doneCnt = dayOnly.filter((b) => b.isCompleted).length;
    const nextPending = dayOnly.find((b) => !b.isCompleted && (!isActive || b.id !== block.id) && b.startMins > curMins)|| dayOnly.find((b) => !b.isCompleted && b.startMins > curMins);
    let nextTag = '';
    if (isTomorrow && selection.tomorrowSchedule && selection.tomorrowSchedule.blocks[0]) nextTag = ` · BESOK ${selection.tomorrowSchedule.blocks[0].start}`;
    else if (nextPending) nextTag = ` · BERIKUTNYA ${nextPending.start}`;
    dom.scheduleHandleSummary.textContent = `▲ PENGATURAN · JADWAL (${doneCnt}/${dayOnly.length})${nextTag}`;
  }

  lastRenderedSpanMeta.renderedAtMutationEpoch = stateMutationEpoch;
  lastRenderedSpanMeta.renderedBlockId = block.id;
  lastRenderedSpanMeta.renderedStatus = selection.status;

  if (lastRenderedBlockId !== block.id) {
    lastRenderedBlockId = block.id;
    setPreviewSubStep(0);
    setCustomHifzPartIndex(0);
    setPendingNavToLastSpan(false);
    const mainEl = document.querySelector('.shell-main-inner');
    if (mainEl) mainEl.scrollTop = 0;
  }

  const androidBridge = window.RutinitasAndroid;
  if (androidBridge && typeof androidBridge.updateLockScreen === 'function') {
    const isLockScreenActive = isActive && (!isSleepLock || Boolean(activeHifz));
    const nextPrayerLabel = `${nextPrayer.name} ${nextPrayer.time}`;
    // [FIX-LOCKSCREEN-MAGHRIB-TARGET] Sertakan rentang Mulai → Selesai Manzil Maghrib di layar kunci saat blok Maghrib aktif.
    const hifzTargetText = isHifzActive && (block.isPrimaryHifz || (isSleepLock && activeHifz))
      ? (dom.subStepStartFinish && !dom.subStepStartFinish.classList.contains('hidden')
          ? `Mulai ${dom.subStepStartVal.textContent}${dom.subStepStartSub && dom.subStepStartSub.textContent ? ` (${dom.subStepStartSub.textContent})` : ''} → Selesai ${dom.subStepFinishVal.textContent}${dom.subStepFinishSub && dom.subStepFinishSub.textContent ? ` (${dom.subStepFinishSub.textContent})` : ''}`
          : String((dom.subStepNote && dom.subStepNote.textContent) || '').replace(/\s*\n\s*/gu, ' · ').trim())
      : ((((!isHifzActive && (block.id === 'primary_hifz' || (isSleepLock && activeHifz))) || (isHifzActive && isMaghribManzilBlock))
          && dom.rxStartFinish && !dom.rxStartFinish.classList.contains('hidden'))
          ? `Mulai ${dom.rxStartVal.textContent}${dom.rxStartSub && dom.rxStartSub.textContent ? ` (${dom.rxStartSub.textContent})` : ''} → Selesai ${dom.rxFinishVal.textContent}${dom.rxFinishSub && dom.rxFinishSub.textContent ? ` (${dom.rxFinishSub.textContent})` : ''}`
          : '');
    const lockScreenText = hifzTargetText
      ? hifzTargetText
      : selection.timerRunning
      ? (selection.targetSecs > 0 ? `Timer berjalan · ${nextPrayerLabel}` : `Timer selesai · ${nextPrayerLabel}`)
      : `Sampai ${block.end} · ${nextPrayerLabel}`;
    const lockScreenTitle = isSleepLock && activeHifz
      ? (isHifzActive ? 'Hafalan Subuh' : 'Bacaan Subuh')
      : String(dom.blockTitle.textContent || 'Rutinitas').trim();
    const lockScreenSeconds = selection.timerRunning ? Math.max(0, Math.floor(selection.targetSecs)) : 0;
    const lockScreenTimerRunning = Boolean(selection.timerRunning && selection.targetSecs > 0);
    const lockScreenFingerprint = JSON.stringify([
      lockScreenTitle,
      lockScreenText,
      isLockScreenActive,
      lockScreenTimerRunning,
      lockScreenTimerRunning ? Math.floor(lockScreenSeconds / 60) : 0
    ]);
    if (window.__rutinitasAndroidLockFingerprint !== lockScreenFingerprint) {
      window.__rutinitasAndroidLockFingerprint = lockScreenFingerprint;
      androidBridge.updateLockScreen(
        lockScreenTitle,
        lockScreenText,
        lockScreenSeconds,
        isLockScreenActive,
        lockScreenTimerRunning
      );
    }

  }

  lastRenderContext = {
    renderedAtMs: now.getTime(),
    selection,
    activeHifz,
    block,
    isActive,
    isTomorrow,
    isSleepLock,
    isReadyFlex,
    isRunningFlex,
    isChoicePrompt: isChoicePromptActive,
    continuousProgress: continuousBarMeta
  };
  lastRenderedMinuteKey = getRenderMinuteKey(now);
  // [FIX-RENDER-SETTINGS-SYNC] Jika panel Pengaturan terbuka saat render() memicu rollover hari atau resetState(),
  // sinkronkan tab aktif lewat dirtySettingsPanels agar status tombol & tanggal tidak usang.
  if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) {
    uiHooks.syncSettingsDrawerUI({ activeOnly: true, skipCategorySync: true });
  }
}

export function getRenderMinuteKey(now) {
  return `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
}

export function renderHeartbeat() {
  if (document.visibilityState !== 'visible') return;

  const now = new Date();
  const context = lastRenderContext;
  if (!context|| getRenderMinuteKey(now) !== lastRenderedMinuteKey|| now.getTime() < context.renderedAtMs|| now.getTime() - context.renderedAtMs >= 60000) {
    render();
    return;
  }

  evaluateStartGatedAlarms(now);

  const elapsedSecs = Math.max(0, Math.floor((now.getTime() - context.renderedAtMs) / 1000));
  const targetSecs = Math.max(0, Math.floor(context.selection.targetSecs - elapsedSecs));
  if (context.isRunningFlex && context.selection.targetSecs > 0 && targetSecs === 0) {
    render();
    return;
  }
  if (context.continuousProgress && context.continuousProgress.active && context.continuousProgress.mode === 'wait'
      && context.selection.targetSecs > 0 && targetSecs === 0) {
    render();
    return;
  }

  if (!context.isReadyFlex) {
    dom.liveTimer.textContent = formatHMS(targetSecs);
  }

  if (context.continuousProgress && context.continuousProgress.active && dom.stepBarFill) {
    let pct;
    if (context.isReadyFlex) pct = 1;
    else if (context.continuousProgress.mode === 'wait') {
      pct = context.continuousProgress.totalSecs <= 1
        ? 1
        : Math.max(0, Math.min(1, 1 - (targetSecs / context.continuousProgress.totalSecs)));
    } else {
      pct = Math.max(0, Math.min(1, targetSecs / Math.max(1, context.continuousProgress.totalSecs)));
    }
    dom.stepBarFill.style.width = `${(pct * 100).toFixed(2)}%`;
  }

  const isTimerExpired = context.isRunningFlex && targetSecs === 0;
  dom.liveTimer.classList.toggle('is-expired', isTimerExpired);
  dom.timerModeLabel.classList.toggle('is-expired', isTimerExpired);
  if (context.isRunningFlex) {
    dom.timerModeLabel.classList.add('hidden');
    dom.timerModeLabel.textContent = '';
  }

  if (context.block.isPrimaryHifz && !context.isTomorrow) {
    const winStatus = getPrimaryHifzWindowStatus(now);
    dom.windowSubtimerBox.classList.toggle('is-overrun', winStatus.running && winStatus.overrunSecs > 0);
    if (winStatus.running && winStatus.overrunSecs > 0) {
      dom.windowSubtimerKicker.textContent = 'RENTANG 90 MENIT · LEWAT';
      dom.windowSubtimerVal.textContent = `+${formatHMS(winStatus.overrunSecs)}`;
    } else if (winStatus.running) {
      dom.windowSubtimerKicker.textContent = 'SISA RENTANG 90 MENIT';
      dom.windowSubtimerVal.textContent = formatHMS(winStatus.remainingSecs);
    } else {
      dom.windowSubtimerKicker.textContent = 'RENTANG 90 MENIT';
      dom.windowSubtimerVal.textContent = formatHMS(PRIMARY_HIFZ_WINDOW_SECS);
    }
  }
}
