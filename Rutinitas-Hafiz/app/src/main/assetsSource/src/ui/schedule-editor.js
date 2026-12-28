import { toMinutes, minutesToHHMM, formatDisplayTime, getLocalDateString } from '../lib/time.js';
import { DEFAULT_MANUAL_PRAYER_TIMES } from '../state/constants.js';
import { t, normalizeLang, getDayName, formatDurationMins, formatProfileDisplayName } from '../i18n/index.js';
import { store, uiState, nextRoutineUid } from '../state/store.js';
import { normalizeCustomRoutine, syncActiveRoutineProfileStore, resolveAnchorStartMins, formatDaysShortLabel, getAfterBlockDescendantIds, getAfterBlockParentInfo, cascadeSyncAfterBlockChildren, getEffectiveRoutineDisplay, formatAnchorHuman } from '../domain/routine-model.js';
import { getDayBounds, getWakeAnchorMins, buildDailySchedule } from '../domain/schedule-engine.js';
import {
  IBADAH_QUALITY_CODES,
  IBADAH_RAWATIB_MAX,
  hasAnyIbadahPresetEnabled,
  getIbadahPresetsForDay,
  getActivePrayerWindowKey,
  getElapsedPrayerKeysForDate,
  normalizeIbadahLogs
} from '../domain/ibadah.js';

let timelineFlashTimeout = null;
let activeScheduleFilter = 'all';

export function getScheduleCategoryFilter() {
  return activeScheduleFilter;
}

export function setScheduleCategoryFilter(nextFilter, shouldRender = true) {
  const valid = ['all', 'hifz', 'ibadah', 'custom'];
  const next = valid.includes(nextFilter) ? nextFilter : 'all';
  if (activeScheduleFilter === next && !shouldRender) return activeScheduleFilter;
  activeScheduleFilter = next;
  if (shouldRender) renderUnifiedScheduleTab();
  return activeScheduleFilter;
}

function getRawatibTrackSlots(prayerTimes) {
  const pt = prayerTimes || DEFAULT_MANUAL_PRAYER_TIMES;
  const subuhMins = toMinutes(pt.subuh || DEFAULT_MANUAL_PRAYER_TIMES.subuh);
  const dzuhurMins = toMinutes(pt.dzuhur || DEFAULT_MANUAL_PRAYER_TIMES.dzuhur);
  const asharMins = toMinutes(pt.ashar || DEFAULT_MANUAL_PRAYER_TIMES.ashar);
  const maghribMins = toMinutes(pt.maghrib || DEFAULT_MANUAL_PRAYER_TIMES.maghrib);
  const isyaMins = toMinutes(pt.isya || DEFAULT_MANUAL_PRAYER_TIMES.isya);

  const clampSlot = (rawStart, rawEnd) => {
    const s = Math.max(0, Math.min(1436, Math.round(rawStart)));
    const e = Math.max(s + 4, Math.min(1440, Math.round(rawEnd)));
    return { startMins: s, endMins: e };
  };

  const magEnd = maghribMins + 20;
  const magIshaGap = isyaMins - magEnd;
  let postMaghribSlot;
  let preIshaSlot;
  if (magIshaGap >= 68) {
    postMaghribSlot = clampSlot(maghribMins + 36, maghribMins + 46);
    preIshaSlot = clampSlot(isyaMins - 30, isyaMins - 20);
  } else if (magIshaGap >= 34) {
    const edgeGap = Math.max(4, Math.floor(magIshaGap * 0.21));
    const postMagStart = magEnd + edgeGap;
    const preIshaEnd = isyaMins - edgeGap;
    const preIshaStart = Math.max(postMagStart + 16, preIshaEnd - 13);
    postMaghribSlot = clampSlot(postMagStart, postMagStart + 10);
    preIshaSlot = clampSlot(preIshaStart, Math.min(preIshaEnd, preIshaStart + 10));
  } else {
    const safeGap = Math.max(8, magIshaGap);
    const mid = magEnd + Math.floor(safeGap / 2);
    postMaghribSlot = clampSlot(magEnd + 2, Math.max(magEnd + 6, mid - 2));
    preIshaSlot = clampSlot(Math.min(isyaMins - 6, mid + 2), Math.max(mid + 6, isyaMins - 2));
  }

  return [
    clampSlot(subuhMins - 30, subuhMins - 20),
    clampSlot(dzuhurMins - 30, dzuhurMins - 20),
    clampSlot(dzuhurMins + 36, dzuhurMins + 46),
    clampSlot(asharMins - 30, asharMins - 20),
    clampSlot(maghribMins - 30, maghribMins - 20),
    postMaghribSlot,
    preIshaSlot,
    clampSlot(isyaMins + 36, isyaMins + 46)
  ];
}
import { dom } from './dom-refs.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers } from './custom-select.js';
import { getRenderMinuteKey } from './home-renderer.js';

export let lastSyncedScheduleKey = '';

let lastScheduleComputeCache = null;

let lastScheduleTrackBaseSig = '';

let lastScheduleListSig = '';

let lastScheduleStructSig = '';

let lastScheduleIbadahRefs = null;

let lastScheduleListStateRef = null;

let lastScheduleListMutationEpoch = -1;

let lastVizBreakSig = '';

export let unifiedEditingBlockId = null;

export let unifiedEditorAnchorType = 'fixed';

let unifiedEditorFlexible = true;

let unifiedEditorStartGated = true;

let unifiedEditorHifz = false;

let unifiedEditorCommute = false;

let unifiedEditorDays = [0, 1, 2, 3, 4, 5, 6];

export let pendingDeleteRoutineId = null;

let scheduleEditorUiCallbacks = {
  onOpenHifzSettings: () => {},
  onClosePriorJuzPopover: () => {},
  onToast: () => {}
};

export function setScheduleEditorUiCallbacks(cbs) {
  scheduleEditorUiCallbacks = { ...scheduleEditorUiCallbacks, ...(cbs || {}) };
}

export function getDateForScheduleDow(dow) {
  const now = new Date();
  const todayDow = now.getDay();
  if (dow === todayDow) return now;
  const diff = (dow - todayDow + 7) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff, 0, 0, 0);
}

export function showUnifiedEditorFeedback(msg) {
  const fb = document.getElementById('unifiedEditorFeedback');
  if (!fb) return;
  const txt = String(msg || '').trim();
  fb.textContent = txt;
  fb.classList.toggle('hidden', !txt);
}

export function setUnifiedEditorAnchorType(nextType) {
  unifiedEditorAnchorType = nextType || 'fixed';
}

export function toggleUnifiedEditorDay(day) {
  const d = Number(day);
  if (unifiedEditorDays.includes(d)) {
    if (unifiedEditorDays.length > 1) {
      const idx = unifiedEditorDays.indexOf(d);
      if (idx >= 0) unifiedEditorDays.splice(idx, 1);
    }
  } else {
    unifiedEditorDays.push(d);
    unifiedEditorDays.sort();
  }
  syncUnifiedEditorSubUI();
}

export function toggleUnifiedEditorFlexible() {
  if (unifiedEditorCommute) return;
  unifiedEditorFlexible = !unifiedEditorFlexible;
  syncUnifiedEditorSubUI();
}

export function toggleUnifiedEditorStartGated() {
  if (unifiedEditorCommute) return;
  unifiedEditorStartGated = !unifiedEditorStartGated;
  syncUnifiedEditorSubUI();
}

export function toggleUnifiedEditorHifz() {
  if (unifiedEditorCommute) return;
  unifiedEditorHifz = !unifiedEditorHifz;
  syncUnifiedEditorSubUI();
}

export function toggleUnifiedEditorCommute() {
  unifiedEditorCommute = !unifiedEditorCommute;
  syncUnifiedEditorSubUI();
}

export function closeUnifiedBlockEditor() {
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  showUnifiedEditorFeedback('');
  const overlay = document.getElementById('unifiedBlockEditorOverlay');
  if (overlay) overlay.classList.add('hidden');
  const card = document.getElementById('unifiedBlockEditorCard');
  if (card) card.classList.add('hidden');
  unifiedEditingBlockId = null;
}

export function syncUnifiedEditorSubUI() {
  const state = store.getState();
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const afterSel = document.getElementById('selUnifiedAfterBlock');
  const hintEl = document.getElementById('unifiedAfterDaysHint');

  let allowedDays = [0, 1, 2, 3, 4, 5, 6];
  if (unifiedEditorAnchorType === 'after_block' && afterSel) {
    const pInfo = getAfterBlockParentInfo(state, afterSel.value);
    allowedDays = pInfo.allowedDays;
    unifiedEditorDays = unifiedEditorDays.filter((d) => allowedDays.includes(d));
    if (unifiedEditorDays.length === 0 && allowedDays.length > 0) {
      unifiedEditorDays = [...allowedDays];
    }
    if (hintEl) {
      if (!pInfo.parentExists) {
        hintEl.textContent = isEn
          ? 'Parent activity not found. Choose another parent activity.'
          : 'Aktivitas induk tidak ditemukan. Pilih aktivitas induk lain.';
        hintEl.classList.remove('hidden');
      } else if (pInfo.isCustom && !pInfo.parentEnabled) {
        hintEl.textContent = isEn
          ? `Parent "${pInfo.parentTitle}" is disabled. Days restricted to: ${formatDaysShortLabel(allowedDays, lang)}.`
          : `Induk "${pInfo.parentTitle}" sedang nonaktif. Hari dibatasi: ${formatDaysShortLabel(allowedDays, lang)}.`;
        hintEl.classList.remove('hidden');
      } else if (pInfo.isCustom && allowedDays.length < 7) {
        hintEl.textContent = isEn
          ? `Active days restricted to match "${pInfo.parentTitle}" (${formatDaysShortLabel(allowedDays, lang)}).`
          : `Hari aktif dibatasi mengikuti "${pInfo.parentTitle}" (${formatDaysShortLabel(allowedDays, lang)}).`;
        hintEl.classList.remove('hidden');
      } else {
        hintEl.textContent = '';
        hintEl.classList.add('hidden');
      }
    }
  } else if (hintEl) {
    hintEl.textContent = '';
    hintEl.classList.add('hidden');
  }

  document.querySelectorAll('.ucday-opt').forEach((btn) => {
    const d = Number(btn.dataset.ucday);
    const isAllowed = allowedDays.includes(d);
    btn.disabled = !isAllowed;
    btn.classList.toggle('selected', isAllowed && unifiedEditorDays.includes(d));
  });
  const selUnifiedAnchorEl = document.getElementById('selUnifiedAnchor');
  if (selUnifiedAnchorEl) selUnifiedAnchorEl.value = unifiedEditorAnchorType;
  document.getElementById('uAnchorFixedRow').classList.toggle('hidden', unifiedEditorAnchorType !== 'fixed');
  document.getElementById('uAnchorPrayerRow').classList.toggle('hidden', unifiedEditorAnchorType !== 'prayer');
  document.getElementById('uAnchorBlockRow').classList.toggle('hidden', unifiedEditorAnchorType !== 'after_block');

  const curWin = Math.max(5, Math.min(480, Math.round(Number(document.getElementById('inpUnifiedWindowMins').value) || 60)));
  const timEl = document.getElementById('inpUnifiedTimerMins');
  timEl.max = String(curWin);
  if (Number(timEl.value) > curWin) timEl.value = String(curWin);

  const flexBtn = document.getElementById('toggleUnifiedFlexBtn');
  const startGatedBtn = document.getElementById('toggleUnifiedStartGatedBtn');
  const timerRow = document.getElementById('unifiedTimerRow');
  const hifzBtn = document.getElementById('toggleUnifiedHifzBtn');
  const commBtn = document.getElementById('toggleUnifiedCommuteBtn');
  const policySel = document.getElementById('selUnifiedConflictPolicy');
  const summaryEl = document.getElementById('unifiedBehaviorSummary');

  if (unifiedEditorCommute) {
    unifiedEditorFlexible = false;
    unifiedEditorStartGated = false;
    unifiedEditorHifz = false;
    policySel.value = 'strict';
  }
  policySel.disabled = unifiedEditorCommute;

  flexBtn.disabled = unifiedEditorCommute;
  flexBtn.classList.toggle('selected', unifiedEditorFlexible);
  flexBtn.setAttribute('aria-pressed', unifiedEditorFlexible ? 'true' : 'false');
  flexBtn.textContent = isEn
    ? (unifiedEditorFlexible ? 'FLEXIBLE (CAN BE TRIMMED)' : 'FIXED (NOT TRIMMED)')
    : (unifiedEditorFlexible ? 'FLEKSIBEL (BISA DIPANGKAS)' : 'TETAP (TIDAK DIPANGKAS)');

  if (startGatedBtn) {
    startGatedBtn.disabled = unifiedEditorCommute;
    startGatedBtn.classList.toggle('selected', unifiedEditorStartGated);
    startGatedBtn.setAttribute('aria-pressed', unifiedEditorStartGated ? 'true' : 'false');
    startGatedBtn.textContent = isEn
      ? (unifiedEditorStartGated ? 'MANUAL START (TAP START)' : 'AUTOMATIC BY SCHEDULE')
      : (unifiedEditorStartGated ? 'MULAI MANUAL (KETUK MULAI)' : 'OTOMATIS IKUT JAM');
  }
  if (timerRow) {
    const showTimer = !unifiedEditorCommute && unifiedEditorStartGated;
    timerRow.classList.toggle('hidden', !showTimer);
    if (!showTimer) timEl.value = String(curWin);
  }

  hifzBtn.disabled = unifiedEditorCommute;
  hifzBtn.classList.toggle('selected', unifiedEditorHifz);
  hifzBtn.setAttribute('aria-pressed', unifiedEditorHifz ? 'true' : 'false');
  hifzBtn.textContent = t(lang, 'editor.flagHifz');

  commBtn.classList.toggle('selected', unifiedEditorCommute);
  commBtn.setAttribute('aria-pressed', unifiedEditorCommute ? 'true' : 'false');
  commBtn.textContent = t(lang, 'editor.flagCommute');

  if (summaryEl) {
    if (unifiedEditorCommute) {
      summaryEl.textContent = isEn
        ? 'Commute: used to block travel time.'
        : 'Perjalanan: untuk mengatur waktu perjalanan.';
    } else if (isEn) {
      const durDesc = unifiedEditorFlexible
        ? 'Flexible duration (can be trimmed when tight).'
        : 'Fixed duration (never trimmed).';
      const polDesc = policySel.value === 'shift'
        ? 'Shifts to an open slot on conflict.'
        : (policySel.value === 'skip_if_busy'
          ? 'Skips that day if start time conflicts.'
          : 'Keeps start time even if it conflicts.');
      const timerDesc = unifiedEditorStartGated
        ? 'Timer starts when you tap START.'
        : 'Timer runs automatically on schedule.';
      const hifzDesc = unifiedEditorHifz ? ' Shows memorization target.' : '';
      summaryEl.textContent = `${durDesc} ${polDesc} ${timerDesc}${hifzDesc}`;
    } else {
      const durDesc = unifiedEditorFlexible
        ? 'Durasi fleksibel (dapat dipangkas jika padat/terbatas).'
        : 'Durasi tetap (tidak dipangkas).';
      const polDesc = policySel.value === 'shift'
        ? 'Jika bentrok akan digeser ke slot kosong.'
        : (policySel.value === 'skip_if_busy'
          ? 'Jika bentrok pada jam mulai akan dilewati hari itu.'
          : 'Jam mulai tetap meski bentrok.');
      const timerDesc = unifiedEditorStartGated
        ? 'Timer berjalan saat mengetuk MULAI.'
        : 'Timer berjalan otomatis mengikuti jam jadwal.';
      const hifzDesc = unifiedEditorHifz ? ' Menampilkan target hafalan.' : '';
      summaryEl.textContent = `${durDesc} ${polDesc} ${timerDesc}${hifzDesc}`;
    }
  }
  if (typeof syncCustomSelectTriggers === 'function') {
    syncCustomSelectTriggers(document.getElementById('unifiedBlockEditorCard') || document);
  }
}

export function openUnifiedBlockEditor(opts = null) {
  const state = store.getState();
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  scheduleEditorUiCallbacks.onClosePriorJuzPopover();
  showUnifiedEditorFeedback('');

  const overlay = document.getElementById('unifiedBlockEditorOverlay');
  const card = document.getElementById('unifiedBlockEditorCard');
  if (overlay) overlay.classList.remove('hidden');
  if (card) {
    card.classList.remove('hidden');
    card.scrollTop = 0;
  }

  const editingId = (opts && opts.routine) ? opts.routine.id : null;
  const excludedIds = editingId ? getAfterBlockDescendantIds(state, editingId) : new Set();

  const afterSel = document.getElementById('selUnifiedAfterBlock');
  if (afterSel) {
    const primaryOpt = afterSel.querySelector('option[value="primary_hifz"]');
    if (primaryOpt) {
      primaryOpt.textContent = isEn
        ? ((state && state.hifzEnabled) ? 'AFTER FAJR MEMORIZATION' : 'AFTER FAJR READING')
        : ((state && state.hifzEnabled) ? 'SETELAH HAFALAN SUBUH' : 'SETELAH BACAAN SUBUH');
    }
    const magOpt = afterSel.querySelector('option[value="hv_maghrib_manzil"]');
    if (magOpt) {
      magOpt.textContent = isEn ? 'AFTER MAGHRIB MANZIL' : 'SETELAH MANZIL MAGHRIB';
    }
    Array.from(afterSel.querySelectorAll('option[data-dynamic-after="1"]')).forEach((o) => { if (o.parentNode) o.parentNode.removeChild(o); });
    ((state && state.customRoutines) || []).forEach((cr) => {
      const normCr = normalizeCustomRoutine(cr);
      if (editingId && (normCr.id === editingId || excludedIds.has(normCr.id))) return;
      const dispCr = getEffectiveRoutineDisplay(state, normCr);
      const opt = document.createElement('option');
      opt.value = normCr.id;
      opt.setAttribute('value', normCr.id);
      const daysNote = formatDaysShortLabel(normCr.daysOfWeek, lang);
      const statusNote = normCr.enabled ? daysNote : `${isEn ? 'DISABLED' : 'NONAKTIF'} · ${daysNote}`;
      opt.textContent = `${isEn ? 'AFTER' : 'SETELAH'} ${String(dispCr.title || normCr.id).toUpperCase()} (${statusNote.toUpperCase()})`;
      if (opt.dataset) opt.dataset.dynamicAfter = '1';
      else opt.setAttribute('data-dynamic-after', '1');
      afterSel.appendChild(opt);
    });
  }
  if (opts && opts.routine) {
    const r = normalizeCustomRoutine(opts.routine);
    unifiedEditingBlockId = r.id;
    document.getElementById('unifiedEditorHeading').textContent = isEn ? 'EDIT ACTIVITY' : 'UBAH AKTIVITAS';
    document.getElementById('inpUnifiedTitle').value = r.title;
    document.getElementById('inpUnifiedProtocol').value = r.protocol || '';
    unifiedEditorAnchorType = r.anchor.type || 'fixed';
    if (unifiedEditorAnchorType === 'fixed') document.getElementById('inpUnifiedFixedTime').value = r.anchor.time || '09:00';
    else if (unifiedEditorAnchorType === 'prayer') {
      document.getElementById('selUnifiedPrayer').value = r.anchor.prayer || 'dzuhur';
      document.getElementById('inpUnifiedPrayerOffset').value = String(r.anchor.offsetMins ?? 15);
    } else {
      const desiredParent = r.anchor.blockId === 'lv_maghrib_manzil' ? 'hv_maghrib_manzil' : (r.anchor.blockId || 'primary_hifz');
      afterSel.value = desiredParent;
      if (!afterSel.value || afterSel.value !== desiredParent) afterSel.value = 'primary_hifz';
      document.getElementById('inpUnifiedBlockOffset').value = String(r.anchor.offsetMins ?? 15);
    }
    document.getElementById('inpUnifiedWindowMins').value = String(r.windowMins || 30);
    document.getElementById('inpUnifiedTimerMins').value = String(r.durationMins || r.windowMins || 30);
    const rawPolicy = r.conflictPolicy || 'shift';
    unifiedEditorFlexible = r.isCommute ? false : Boolean(r.isFlexible);
    document.getElementById('selUnifiedConflictPolicy').value = r.isCommute ? 'strict' : rawPolicy;
    unifiedEditorStartGated = r.isCommute ? false : Boolean(r.startGated);
    unifiedEditorHifz = Boolean(r.includeHifzTarget);
    unifiedEditorCommute = Boolean(r.isCommute);
    unifiedEditorDays = [...(r.daysOfWeek || [0, 1, 2, 3, 4, 5, 6])];
  } else {
    unifiedEditingBlockId = null;
    document.getElementById('unifiedEditorHeading').textContent = isEn ? 'ADD NEW ACTIVITY' : 'TAMBAH AKTIVITAS BARU';
    document.getElementById('inpUnifiedTitle').value = '';
    document.getElementById('inpUnifiedProtocol').value = '';
    unifiedEditorAnchorType = 'fixed';
    document.getElementById('inpUnifiedFixedTime').value = '09:00';
    document.getElementById('selUnifiedPrayer').value = 'dzuhur';
    document.getElementById('inpUnifiedPrayerOffset').value = '15';
    document.getElementById('selUnifiedAfterBlock').value = 'primary_hifz';
    document.getElementById('inpUnifiedBlockOffset').value = '15';
    document.getElementById('inpUnifiedWindowMins').value = '60';
    document.getElementById('inpUnifiedTimerMins').value = '60';
    unifiedEditorFlexible = true;
    unifiedEditorStartGated = true;
    document.getElementById('selUnifiedConflictPolicy').value = 'shift';
    unifiedEditorHifz = false;
    unifiedEditorCommute = false;
    unifiedEditorDays = [0, 1, 2, 3, 4, 5, 6];
  }
  syncUnifiedEditorSubUI();
}

export function saveUnifiedBlockFromEditor() {
  const state = store.getState();
  const isEn = normalizeLang(state && state.language) === 'en';
  showUnifiedEditorFeedback('');
  const title = document.getElementById('inpUnifiedTitle').value.trim();
  if (!title) {
    showUnifiedEditorFeedback(isEn ? 'Activity title is required.' : 'Judul aktivitas wajib diisi.');
    return;
  }

  let anchor;
  if (unifiedEditorAnchorType === 'prayer') {
    anchor = { type: 'prayer', prayer: document.getElementById('selUnifiedPrayer').value, offsetMins: Math.max(-120, Math.min(240, Math.round(Number(document.getElementById('inpUnifiedPrayerOffset').value) || 0))) };
  } else if (unifiedEditorAnchorType === 'after_block') {
    const rawBlockOff = Number(document.getElementById('inpUnifiedBlockOffset').value);
    const safeBlockOff = Number.isFinite(rawBlockOff) ? rawBlockOff : 15;
    anchor = { type: 'after_block', blockId: document.getElementById('selUnifiedAfterBlock').value, offsetMins: Math.max(0, Math.min(240, Math.round(safeBlockOff))) };
  } else {
    anchor = { type: 'fixed', time: document.getElementById('inpUnifiedFixedTime').value || '09:00' };
  }

  let finalDays = [...unifiedEditorDays];
  if (anchor.type === 'after_block') {
    const pInfo = getAfterBlockParentInfo(state, anchor.blockId);
    if (!pInfo.parentExists || pInfo.allowedDays.length === 0) {
      showUnifiedEditorFeedback(isEn
        ? 'Parent activity unavailable. Choose another parent activity.'
        : 'Aktivitas induk tidak tersedia. Pilih aktivitas induk lain.');
      return;
    }
    finalDays = finalDays.filter((d) => pInfo.allowedDays.includes(d));
  }
  if (finalDays.length === 0) {
    showUnifiedEditorFeedback(anchor.type === 'after_block'
      ? (isEn
          ? 'Select at least 1 active day shared with the parent activity.'
          : 'Pilih minimal 1 hari aktif yang sama dengan aktivitas induk.')
      : (isEn ? 'Select at least 1 active day.' : 'Pilih minimal 1 hari aktif.'));
    return;
  }

  const winMins = Math.max(5, Math.min(480, Math.round(Number(document.getElementById('inpUnifiedWindowMins').value) || 60)));
  const timMins = Math.max(1, Math.min(winMins, Math.round(Number(document.getElementById('inpUnifiedTimerMins').value) || winMins)));
  const protocol = document.getElementById('inpUnifiedProtocol').value.trim()
    || (isEn ? 'Focus on completing within the scheduled window.' : 'Kerjakan dengan fokus sesuai rentang jadwal.');
  const conflictPolicy = unifiedEditorCommute
    ? 'strict'
    : document.getElementById('selUnifiedConflictPolicy').value;

  const existing = (state.customRoutines || []).find((r) => r.id === unifiedEditingBlockId);
  const uniqueId = unifiedEditingBlockId || `custom_${Date.now().toString(36)}_${nextRoutineUid().toString(36)}`;
  const effFlexible = unifiedEditorCommute ? false : unifiedEditorFlexible;
  const effStartGated = unifiedEditorCommute ? false : unifiedEditorStartGated;
  const builtCustom = normalizeCustomRoutine({
    id: uniqueId,
    title, protocol, anchor, windowMins: winMins,
    durationMins: (!unifiedEditorCommute && effStartGated) ? timMins : winMins,
    isFlexible: effFlexible,
    startGated: effStartGated,
    includeHifzTarget: unifiedEditorCommute ? false : unifiedEditorHifz,
    isCommute: unifiedEditorCommute,
    conflictPolicy,
    daysOfWeek: finalDays,
    enabled: existing ? existing.enabled : true
  });

  const previewList = Array.isArray(state.customRoutines) ? [...state.customRoutines] : [];
  const pIdx = previewList.findIndex((r) => r.id === builtCustom.id);
  if (pIdx >= 0) previewList[pIdx] = builtCustom;
  else previewList.push(builtCustom);
  const cascadeRes = cascadeSyncAfterBlockChildren({ ...state, customRoutines: previewList }, builtCustom.id);

  closeUnifiedBlockEditor();
  store.dispatch({ type: 'SAVE_ROUTINE', routine: builtCustom });
  if (cascadeRes.disabledCount > 0) {
    scheduleEditorUiCallbacks.onToast(isEn
      ? `SAVED · ${cascadeRes.disabledCount} CHILD ${cascadeRes.disabledCount === 1 ? 'ACTIVITY' : 'ACTIVITIES'} DISABLED`
      : `TERSIMPAN · ${cascadeRes.disabledCount} AKTIVITAS TURUNAN DINONAKTIFKAN`);
  } else if (cascadeRes.narrowedCount > 0) {
    scheduleEditorUiCallbacks.onToast(isEn
      ? `SAVED · DAYS ADJUSTED FOR ${cascadeRes.narrowedCount} CHILD ${cascadeRes.narrowedCount === 1 ? 'ACTIVITY' : 'ACTIVITIES'}`
      : `TERSIMPAN · HARI ${cascadeRes.narrowedCount} AKTIVITAS TURUNAN DISESUAIKAN`);
  } else {
    scheduleEditorUiCallbacks.onToast(isEn ? 'ACTIVITY SAVED' : 'AKTIVITAS TERSIMPAN');
  }
}

export function openDeleteConfirmModal(routineObj) {
  if (!routineObj || !dom.confirmDeleteOverlay) return;
  pendingDeleteRoutineId = routineObj.id;
  const st = store.getState();
  const displayTitle = getEffectiveRoutineDisplay(st, routineObj).title || routineObj.title;
  if (dom.confirmDeleteName) dom.confirmDeleteName.textContent = `"${displayTitle}"`;
  dom.confirmDeleteOverlay.classList.remove('hidden');
}

export function closeDeleteConfirmModal() {
  pendingDeleteRoutineId = null;
  if (dom.confirmDeleteOverlay) dom.confirmDeleteOverlay.classList.add('hidden');
}

export function deleteCustomRoutineById(targetId) {
  if (!targetId) return;
  if (String(unifiedEditingBlockId) === String(targetId)) {
    closeUnifiedBlockEditor();
  }
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  store.dispatch({ type: 'DELETE_ROUTINE', id: targetId });
  scheduleEditorUiCallbacks.onToast(isEn ? 'ACTIVITY DELETED' : 'AKTIVITAS DIHAPUS');
}

export function getRoutineScheduleClassification(state, b, rawRoutine, prayerTimes) {
  const isEn = normalizeLang(state && state.language) === 'en';
  const srcObj = rawRoutine || b;
  const layer = b.layer || 'custom';
  const isGate = b.id === 'presleep_gate';

  let scheduleType = isEn ? 'Clock Time' : 'Jadwal Jam';
  let scheduleTypeKey = 'fixed';
  if (!isGate) {
    if (layer === 'hifz') {
      scheduleType = isEn ? 'At Prayer Time' : 'Pada Waktu Shalat';
      scheduleTypeKey = 'prayer';
    } else {
      const anchor = b.anchor || (srcObj && srcObj.anchor) || { type: 'fixed', time: '09:00' };
      if (anchor.type === 'after_block') {
        scheduleType = isEn ? 'After Activity' : 'Setelah Aktivitas';
        scheduleTypeKey = 'after_block';
      } else if (anchor.type === 'prayer') {
        scheduleType = isEn ? 'At Prayer Time' : 'Pada Waktu Shalat';
        scheduleTypeKey = 'prayer';
      } else {
        scheduleType = isEn ? 'Clock Time' : 'Jadwal Jam';
        scheduleTypeKey = 'fixed';
      }
    }
  }

  const policyKey = isGate ? 'strict' : (b.conflictPolicy || (srcObj && srcObj.conflictPolicy) || 'shift');
  const policyMap = isEn
    ? {
        shift: 'Shift on Conflict',
        skip_if_busy: 'Skip on Conflict',
        strict: 'Keep on Conflict'
      }
    : {
        shift: 'Geser Jika Bentrok',
        skip_if_busy: 'Lewati Jika Bentrok',
        strict: 'Tetap Meski Bentrok'
      };
  const conflictPolicyLabel = b.id === 'primary_hifz'
    ? (isEn ? 'Priority' : 'Prioritas')
    : (policyMap[policyKey] || (isEn ? 'Keep on Conflict' : 'Tetap Meski Bentrok'));

  let isTrimmable = false;
  if (b.id !== 'primary_hifz' && !b.isPrimaryHifz && !isGate) {
    isTrimmable = typeof b.isFlexible === 'boolean'
      ? b.isFlexible
      : Boolean(srcObj && srcObj.isFlexible);
  }
  const isStartGated = !isGate && Boolean(b.startGated || (srcObj && srcObj.startGated));
  const flexibilityLabel = isTrimmable
    ? (isEn ? 'Flexible Duration (Trimmable)' : 'Durasi Fleksibel (Bisa Dipangkas)')
    : (isEn ? 'Fixed Duration' : 'Durasi Tetap');

  const effAnchor = b.anchor || (srcObj && srcObj.anchor) || null;
  let leftSubNote = '';
  if (layer === 'hifz' && !isGate) {
    leftSubNote = isEn
      ? ((state && state.hifzEnabled) ? 'Hifz Schedule' : 'Reading Schedule')
      : ((state && state.hifzEnabled) ? 'Jadwal Hafalan' : 'Jadwal Bacaan');
  } else if (scheduleTypeKey === 'after_block' && effAnchor) {
    leftSubNote = formatAnchorHuman(state, effAnchor, prayerTimes);
  }

  return {
    scheduleType,
    scheduleTypeKey,
    policyKey,
    conflictPolicyLabel,
    flexibilityLabel,
    timerModeLabel: !isGate
      ? (isEn
          ? (isStartGated ? 'Manual Timer' : 'Automatic Timer')
          : (isStartGated ? 'Timer Manual' : 'Timer Otomatis'))
      : null,
    leftSubNote,
    isCommute: Boolean(b.isCommute || (srcObj && srcObj.isCommute))
  };
}

export function buildRoutineTimePillEl(classes, kickerText, valText, subText, valExtraClass = '') {
  const pill = document.createElement('div');
  pill.className = classes.join(' ');
  const kicker = document.createElement('span');
  kicker.className = 'rt-pill-kicker';
  kicker.textContent = kickerText;
  const val = document.createElement('span');
  val.className = `rt-pill-val${valExtraClass ? ` ${valExtraClass}` : ''}`;
  if (valText && typeof valText === 'object' && valText.start !== undefined) {
    const startTok = document.createElement('span');
    startTok.className = 'rt-time-tok';
    startTok.textContent = String(valText.start);
    const sepTok = document.createElement('span');
    sepTok.textContent = '–';
    const endTok = document.createElement('span');
    endTok.className = 'rt-time-tok';
    endTok.textContent = String(valText.end);
    val.appendChild(startTok);
    val.appendChild(sepTok);
    val.appendChild(endTok);
  } else {
    val.textContent = valText;
  }
  const sub = document.createElement('span');
  sub.className = 'rt-pill-sub';
  sub.textContent = subText;
  pill.appendChild(kicker);
  pill.appendChild(val);
  pill.appendChild(sub);
  return pill;
}

function buildIbadahCardEl(item, ctx) {
  const {
    lang,
    tf,
    dow,
    isToday,
    todayStr,
    todayPrayers,
    todaySunnah,
    todayRawatib,
    activePrayerKey,
    elapsedSet
  } = ctx;

  const row = document.createElement('div');
  row.dataset.blockId = `ibadah_${item.id}`;

  if (item.kind === 'prayer') {
    const pk = item.prayerKey;
    const isElapsed = !isToday || Boolean(elapsedSet && elapsedSet.has(pk));
    const isCurrent = isToday && pk === activePrayerKey;
    const curQ = isToday ? (todayPrayers[pk] || null) : null;

    row.className = `routine-item timeline-row is-ibadah-card${isToday && !isElapsed ? ' is-ibadah-upcoming' : ''}${isCurrent ? ' is-current-prayer' : ''}`;

    const head = document.createElement('div');
    head.className = 'ibadah-card-head';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'ibadah-card-title-group';

    const titleEl = document.createElement('span');
    titleEl.className = 'ibadah-card-title';
    titleEl.textContent = item.title;

    const badgeEl = document.createElement('span');
    badgeEl.className = 'ibadah-card-badge';
    badgeEl.textContent = t(lang, 'sched.ibadahBadgePrayer');

    titleGroup.appendChild(titleEl);
    titleGroup.appendChild(badgeEl);

    if (isToday && isCurrent) {
      const activeTag = document.createElement('span');
      activeTag.className = 'ibadah-mini-tag is-active-tag';
      activeTag.textContent = t(lang, 'ibadahModal.activeBadge');
      titleGroup.appendChild(activeTag);
    } else if (isToday && !isElapsed) {
      const upTag = document.createElement('span');
      upTag.className = 'ibadah-mini-tag is-upcoming-tag';
      upTag.textContent = t(lang, 'ibadahModal.upcomingBadge');
      titleGroup.appendChild(upTag);
    }

    const rightEl = document.createElement('div');
    rightEl.className = 'ibadah-card-right';

    const timeEl = document.createElement('span');
    timeEl.className = 'ibadah-card-time';
    timeEl.textContent = formatDisplayTime(item.start, tf);
    rightEl.appendChild(timeEl);

    head.appendChild(titleGroup);
    head.appendChild(rightEl);
    row.appendChild(head);

    if (isToday) {
      const qualGrid = document.createElement('div');
      qualGrid.className = 'ibadah-qual-grid is-compact';
      const qualKeys = { j: 'ibadahModal.qualJ', a: 'ibadahModal.qualA', l: 'ibadahModal.qualL' };
      const qualBtns = [];
      IBADAH_QUALITY_CODES.forEach((qCode) => {
        const isSel = isElapsed && curQ === qCode;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ibadah-qual-pill is-qual-${qCode}${isSel ? ' is-selected' : ''}`;
        btn.textContent = t(lang, qualKeys[qCode]);
        btn.disabled = !isElapsed;
        btn.dataset.quality = qCode;
        btn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        btn.setAttribute('aria-disabled', !isElapsed ? 'true' : 'false');
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          store.dispatch({
            type: 'SET_PRAYER_QUALITY',
            dateStr: todayStr,
            prayerKey: pk,
            quality: qCode,
            now: new Date(),
            meta: { activeOnlySettings: true }
          });
        });
        qualBtns.push({ code: qCode, btn });
        qualGrid.appendChild(btn);
      });
      if (ctx.ibadahRefsMap) {
        ctx.ibadahRefsMap.set(item.id, { kind: 'prayer', prayerKey: pk, qualBtns });
      }
      row.appendChild(qualGrid);
    }

    return row;
  }

  row.className = 'routine-item timeline-row is-ibadah-card';

  const body = document.createElement('div');
  body.className = 'ibadah-sunnah-compact-body';

  const info = document.createElement('div');
  info.className = 'ibadah-sunnah-compact-info';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'ibadah-card-title-group';

  const titleEl = document.createElement('span');
  titleEl.className = 'ibadah-card-title';
  titleEl.textContent = item.title;

  const isFast = item.id === 'puasa_senin_kamis';
  const badgeEl = document.createElement('span');
  badgeEl.className = `ibadah-card-badge${isFast ? ' is-fasting' : ''}`;
  badgeEl.textContent = t(lang, isFast ? 'sched.ibadahBadgeFast' : 'sched.ibadahBadgeSunnah');

  titleGroup.appendChild(titleEl);
  titleGroup.appendChild(badgeEl);

  const timeEl = document.createElement('span');
  timeEl.className = 'ibadah-card-time';
  timeEl.textContent = item.id === 'rawatib'
    ? t(lang, 'sched.rawatibSummary')
    : `${formatDisplayTime(item.start, tf)}–${formatDisplayTime(item.end, tf)}`;

  info.appendChild(titleGroup);
  info.appendChild(timeEl);
  body.appendChild(info);

  if (isToday) {
    if (item.id === 'rawatib') {
      const ctrWrap = document.createElement('div');
      ctrWrap.className = 'ibadah-rawatib-counter';

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.className = 'stepper-btn ibadah-rawatib-step-btn is-minus';
      minusBtn.dataset.rawatibStep = '-1';
      minusBtn.textContent = '−';
      minusBtn.disabled = todayRawatib <= 0;
      minusBtn.setAttribute('aria-disabled', todayRawatib <= 0 ? 'true' : 'false');
      minusBtn.setAttribute('aria-label', t(lang, 'ibadahModal.rawatibStepMinusAria'));
      minusBtn.addEventListener('click', () => {
        if (minusBtn.disabled) return;
        store.dispatch({
          type: 'STEP_RAWATIB_LOG',
          dateStr: todayStr,
          delta: -1,
          now: new Date(),
          meta: { activeOnlySettings: true }
        });
      });

      const valEl = document.createElement('span');
      valEl.className = 'font-mono-tabular ibadah-rawatib-val';
      valEl.textContent = `${todayRawatib} / ${IBADAH_RAWATIB_MAX}`;

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'stepper-btn ibadah-rawatib-step-btn is-plus';
      plusBtn.dataset.rawatibStep = '1';
      plusBtn.textContent = '+';
      plusBtn.disabled = todayRawatib >= IBADAH_RAWATIB_MAX;
      plusBtn.setAttribute('aria-disabled', todayRawatib >= IBADAH_RAWATIB_MAX ? 'true' : 'false');
      plusBtn.setAttribute('aria-label', t(lang, 'ibadahModal.rawatibStepPlusAria'));
      plusBtn.addEventListener('click', () => {
        if (plusBtn.disabled) return;
        store.dispatch({
          type: 'STEP_RAWATIB_LOG',
          dateStr: todayStr,
          delta: 1,
          now: new Date(),
          meta: { activeOnlySettings: true }
        });
      });

      if (ctx.ibadahRefsMap) {
        ctx.ibadahRefsMap.set(item.id, { kind: 'rawatib', minusBtn, plusBtn, valEl });
      }
      ctrWrap.appendChild(minusBtn);
      ctrWrap.appendChild(valEl);
      ctrWrap.appendChild(plusBtn);
      body.appendChild(ctrWrap);
    } else {
      const checked = todaySunnah.includes(item.id);
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = `ibadah-sunnah-btn is-compact-toggle${checked ? ' is-checked' : ''}`;
      toggleBtn.dataset.sunnahId = item.id;
      toggleBtn.setAttribute('aria-pressed', checked ? 'true' : 'false');

      const box = document.createElement('span');
      box.className = 'ibadah-check-box';
      box.setAttribute('aria-hidden', 'true');
      box.textContent = checked ? '✓' : '';

      const lbl = document.createElement('span');
      lbl.className = 'ibadah-sunnah-toggle-lbl';
      lbl.textContent = t(lang, checked ? 'sched.sunnahDone' : 'sched.sunnahMark');

      toggleBtn.appendChild(box);
      toggleBtn.appendChild(lbl);
      toggleBtn.addEventListener('click', () => {
        store.dispatch({
          type: 'TOGGLE_SUNNAH_LOG',
          dateStr: todayStr,
          sunnahId: item.id,
          now: new Date(),
          meta: { activeOnlySettings: true }
        });
      });
      if (ctx.ibadahRefsMap) {
        ctx.ibadahRefsMap.set(item.id, { kind: 'sunnah', btn: toggleBtn, box, lbl });
      }
      body.appendChild(toggleBtn);
    }
  }

  row.appendChild(body);
  return row;
}

export function renderUnifiedScheduleTab(prebuiltTodaySchedule = null, opts = {}) {
  const state = store.getState();
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  const nowRef = new Date();
  const dow = uiState.selectedScheduleDay;
  const isToday = dow === nowRef.getDay();
  const todayStr = getLocalDateString(nowRef);
  const minuteOrPreviewKey = isToday ? getRenderMinuteKey(nowRef) : 'preview';
  const computeCacheKey = `${dow}|${todayStr}|${minuteOrPreviewKey}|${lang}|${tf}`;
  const isHifzActive = Boolean(state && state.hifzEnabled);
  const hasIbadah = hasAnyIbadahPresetEnabled(state);
  if (!hasIbadah && activeScheduleFilter === 'ibadah') {
    activeScheduleFilter = 'all';
  }

  const scrollEl = dom.drawerScrollBody;
  const prevScrollTop = (scrollEl && !(opts && opts.resetScroll)) ? scrollEl.scrollTop : 0;

  const selUnifiedDayEl = document.getElementById('selUnifiedDay');
  if (selUnifiedDayEl) selUnifiedDayEl.value = String(dow);
  if (!(opts && opts.skipSelectSync) && typeof syncCustomSelectTriggers === 'function') {
    const schedPanel = (dom.protocolCatPanelMap && dom.protocolCatPanelMap.get('schedule'))
      || document.querySelector('.protocol-cat-panel[data-cat-panel="schedule"]');
    syncCustomSelectTriggers(schedPanel || document);
  }

  // [PERF-CACHE-SCHED-COMPUTE] Reuse computed schedule & combinedItems when filtering or viewing static days on unchanged state.
  let schedule;
  let mutedDisabledCustom;
  let ibadahItems;
  let bounds;
  let dayActiveBlocks;
  let gateBlock;
  let sleepBlk;
  let combinedItems;

  const canReuseCompute = !prebuiltTodaySchedule
    && lastScheduleComputeCache
    && lastScheduleComputeCache.stateRef === state
    && lastScheduleComputeCache.mutationEpoch === uiState.stateMutationEpoch
    && lastScheduleComputeCache.key === computeCacheKey;

  if (canReuseCompute) {
    ({
      schedule,
      mutedDisabledCustom,
      ibadahItems,
      bounds,
      dayActiveBlocks,
      gateBlock,
      sleepBlk,
      combinedItems
    } = lastScheduleComputeCache);
  } else {
    const targetDate = isToday ? nowRef : getDateForScheduleDow(dow);
    schedule = (isToday && prebuiltTodaySchedule)
      ? prebuiltTodaySchedule
      : buildDailySchedule(state, targetDate, 0, !isToday);

    const resolvedMap = {};
    schedule.blocks.forEach((b) => { resolvedMap[b.id] = b; });

    const previewMap = { ...resolvedMap };
    const mutedPending = (state.customRoutines || [])
      .map(normalizeCustomRoutine)
      .filter((r) => !r.enabled && r.daysOfWeek.includes(dow));
    const mutedOrdered = [];
    const remMuted = [...mutedPending];
    const mutedKnown = new Set(Object.keys(previewMap));
    while (remMuted.length > 0) {
      const idx = remMuted.findIndex((r) => !r.anchor || r.anchor.type !== 'after_block' || mutedKnown.has(r.anchor.blockId) || (r.anchor.blockId === 'hv_maghrib_manzil' && mutedKnown.has('lv_maghrib_manzil')));
      const picked = idx >= 0 ? remMuted.splice(idx, 1)[0] : remMuted.shift();
      mutedOrdered.push(picked);
      mutedKnown.add(picked.id);
    }
    mutedDisabledCustom = mutedOrdered.map((r) => {
      const disp = getEffectiveRoutineDisplay(state, r);
      const startMins = resolveAnchorStartMins(r, schedule.prayerTimes, previewMap, 390);
      const endMins = startMins + r.windowMins;
      const mObj = { ...r, title: disp.title, protocol: disp.protocol, startMins, endMins, start: minutesToHHMM(startMins), end: minutesToHHMM(endMins), origStart: minutesToHHMM(startMins), origEnd: minutesToHHMM(endMins), origWindowMins: r.windowMins, isMutedDisabled: true };
      previewMap[r.id] = mObj;
      return mObj;
    });

    ibadahItems = hasIbadah ? getIbadahPresetsForDay(state, targetDate, schedule.prayerTimes) : [];
    bounds = getDayBounds(state);
    dayActiveBlocks = schedule.blocks.filter((b) => b.id !== 'presleep_gate' && b.id !== 'sleep_block');
    gateBlock = isHifzActive ? schedule.blocks.find((b) => b.id === 'presleep_gate') : null;
    sleepBlk = schedule.blocks.find((b) => b.id === 'sleep_block');
    const getRoutineCategory = (b) => ((b.layer === 'hifz' || Boolean(b.includeHifzTarget)) ? 'hifz' : 'custom');

    combinedItems = [
      ...dayActiveBlocks.map((b) => ({ kind: 'active', category: getRoutineCategory(b), start: b.startMins, sortOrder: 0, data: b })),
      ...schedule.deferredBlocks.map((d) => ({ kind: 'deferred', category: getRoutineCategory(d), start: typeof d.startMins === 'number' ? d.startMins : toMinutes(d.origStart), sortOrder: 0, data: { ...d, isDeferred: true } })),
      ...mutedDisabledCustom.map((m) => ({ kind: 'muted', category: getRoutineCategory(m), start: m.startMins, sortOrder: 0, data: m })),
      ...schedule.skippedBlocks.map((s) => {
        const rawSkipped = (state.customRoutines || []).find((r) => r.id === s.id);
        const isHifzSkipped = Boolean(rawSkipped && rawSkipped.includeHifzTarget);
        return { kind: 'skipped', category: isHifzSkipped ? 'hifz' : 'custom', start: toMinutes(s.origStart), sortOrder: 0, data: s };
      }),
      ...ibadahItems.map((ib) => ({
        kind: 'ibadah',
        category: 'ibadah',
        start: ib.startMins,
        sortOrder: ib.isSpanning ? -1 : 0,
        data: ib
      }))
    ];

    if (isHifzActive) {
      combinedItems.push({
        kind: 'gate',
        category: 'hifz',
        start: bounds.evalStartMins,
        sortOrder: 0,
        data: {
          ...(gateBlock || {}),
          id: 'presleep_gate',
          layer: 'hifz',
          title: isEn ? 'Pre-Sleep Evaluation & Sleep Lock' : 'Evaluasi Sebelum Tidur & Kunci Tidur',
          origStart: bounds.evalStartTime,
          origEnd: bounds.sleepStartTime,
          start: bounds.evalStartTime,
          end: bounds.sleepStartTime,
          windowMins: bounds.gateWindowMins,
          origWindowMins: bounds.gateWindowMins,
          effectiveDurationMins: bounds.gateWindowMins,
          shiftMins: 0,
          compressedFromMins: null,
          isDeferred: false,
          isCompleted: Boolean(isToday && gateBlock && gateBlock.isCompleted),
          conflictPolicy: 'strict',
          isFlexible: false
        }
      });
    }

    combinedItems.sort((a, b) => (a.start - b.start) || ((a.sortOrder || 0) - (b.sortOrder || 0)));

    lastScheduleComputeCache = {
      stateRef: state,
      mutationEpoch: uiState.stateMutationEpoch,
      key: computeCacheKey,
      schedule,
      mutedDisabledCustom,
      ibadahItems,
      bounds,
      dayActiveBlocks,
      gateBlock,
      sleepBlk,
      combinedItems
    };
  }

  const allFilterBtn = dom.schedFilterAllBtn || document.getElementById('schedFilterAllBtn');
  const hifzFilterBtn = dom.schedFilterHifzBtn || document.getElementById('schedFilterHifzBtn');
  const ibadahFilterBtn = dom.schedFilterIbadahBtn || document.getElementById('schedFilterIbadahBtn');
  const customFilterBtn = dom.schedFilterCustomBtn || document.getElementById('schedFilterCustomBtn');

  if (allFilterBtn) {
    const isSel = activeScheduleFilter === 'all';
    allFilterBtn.textContent = t(lang, 'sched.filterAll');
    allFilterBtn.classList.toggle('is-selected', isSel);
    allFilterBtn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
  }
  if (hifzFilterBtn) {
    const isSel = activeScheduleFilter === 'hifz';
    hifzFilterBtn.textContent = t(lang, isHifzActive ? 'sched.filterHifz' : 'sched.filterReading');
    hifzFilterBtn.classList.toggle('is-selected', isSel);
    hifzFilterBtn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
  }
  if (ibadahFilterBtn) {
    const isSel = hasIbadah && activeScheduleFilter === 'ibadah';
    ibadahFilterBtn.textContent = t(lang, 'sched.filterIbadah');
    ibadahFilterBtn.classList.toggle('hidden', !hasIbadah);
    ibadahFilterBtn.classList.toggle('is-selected', isSel);
    ibadahFilterBtn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
  }
  if (customFilterBtn) {
    const isSel = activeScheduleFilter === 'custom';
    customFilterBtn.textContent = t(lang, 'sched.filterCustom');
    customFilterBtn.classList.toggle('is-selected', isSel);
    customFilterBtn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
  }

  const logs = hasIbadah && isToday ? normalizeIbadahLogs(state && state.ibadahLogs) : {};
  const todayEntry = isToday ? (logs[todayStr] || null) : null;
  const todayPrayers = (todayEntry && todayEntry.p) ? todayEntry.p : {};
  const todaySunnah = (todayEntry && Array.isArray(todayEntry.n)) ? todayEntry.n : [];
  const todayRawatib = (todayEntry && Number.isInteger(todayEntry.r)) ? todayEntry.r : 0;
  const activePrayerKey = (hasIbadah && isToday) ? getActivePrayerWindowKey(schedule.prayerTimes, nowRef) : null;
  const elapsedKeys = (hasIbadah && isToday)
    ? getElapsedPrayerKeysForDate(todayStr, todayStr, schedule.prayerTimes, nowRef)
    : [];
  const elapsedSet = (hasIbadah && isToday) ? new Set(elapsedKeys) : null;
  const ceilingMins = bounds.dayCeilingMins;
  const trackEl = document.getElementById('dayBlockTrack');
  const vizLabelEl = document.getElementById('vizDayLabel');
  const vizBadgeEl = document.getElementById('vizLoadBadge');
  const vizBreakEl = document.getElementById('vizLoadBreakdown');

  const dayFullLabel = getDayName(dow, lang, 'full');
  if (vizLabelEl) vizLabelEl.textContent = `${dayFullLabel}${isToday ? (isEn ? ' (TODAY)' : ' (HARI INI)') : ''} · ${formatDisplayTime('00:00', tf)}–${formatDisplayTime('23:59', tf)}`;

  const isHifzLoadBlock = (b) => b.layer === 'hifz' || Boolean(b.includeHifzTarget);
  const activePreGateBlocks = dayActiveBlocks.filter((b) => b.startMins < ceilingMins);
  const totalHifz = activePreGateBlocks.filter(isHifzLoadBlock).reduce((s, b) => s + (b.effectiveDurationMins || 0), 0);
  const totalCustom = activePreGateBlocks.filter((b) => !isHifzLoadBlock(b)).reduce((s, b) => s + (b.effectiveDurationMins || 0), 0);

  const cutPct = schedule.trimmedPct > 0
    ? schedule.trimmedPct
    : (schedule.compressionRatio < 1 ? Math.max(1, Math.round((1 - schedule.compressionRatio) * 100)) : 0);

  const warnFlags = [];
  if (schedule.conflicts.length > 0) warnFlags.push(`${isEn ? 'CONFLICTS' : 'BENTROK'} ${schedule.conflicts.length}`);
  if (cutPct > 0) warnFlags.push(`${isEn ? 'TRIMMED' : 'DIPANGKAS'} ${cutPct}%`);
  if (schedule.deferredBlocks.length > 0) warnFlags.push(`${isEn ? 'EXCEEDS BEDTIME' : 'MELEBIHI WAKTU TIDUR'} ${schedule.deferredBlocks.length}`);

  const hasBoxWarning = schedule.conflicts.length > 0 || schedule.deferredBlocks.length > 0;
  if (vizBadgeEl) {
    if (hasBoxWarning) {
      vizBadgeEl.classList.add('hidden');
      vizBadgeEl.textContent = '';
    } else {
      vizBadgeEl.classList.remove('hidden');
      vizBadgeEl.textContent = cutPct > 0
        ? `${isEn ? 'TRIMMED' : 'DIPANGKAS'} ${cutPct}%`
        : (isEn ? 'SAFE' : 'AMAN');
    }
  }

  if (vizBreakEl) {
    const metricParts = [
      `${isHifzActive ? (isEn ? 'HIFZ' : 'HAFALAN') : (isEn ? 'READING' : 'BACAAN')} ${formatDurationMins(totalHifz, lang, 'upper')}`,
      `${isEn ? 'ACTIVITIES' : 'AKTIVITAS'} ${formatDurationMins(totalCustom, lang, 'upper')}`,
      `${isHifzActive
        ? `${isEn ? 'BUFFER' : 'JEDA'} ${formatDisplayTime(bounds.evalStartTime, tf)}`
        : `${isEn ? 'BEDTIME BUFFER' : 'JEDA TIDUR'} ${formatDisplayTime(bounds.sleepStartTime, tf)}`}: ${formatDurationMins(schedule.slackBeforeGateMins, lang, 'upper')}`
    ];
    const nextVizBreakSig = metricParts.join(' · ');
    if (nextVizBreakSig !== lastVizBreakSig || vizBreakEl.children.length !== metricParts.length) {
      lastVizBreakSig = nextVizBreakSig;
      vizBreakEl.textContent = '';
      metricParts.forEach((txt, idx) => {
        if (idx > 0) vizBreakEl.appendChild(document.createTextNode(' · '));
        const span = document.createElement('span');
        span.className = 'viz-metric-item';
        span.textContent = txt;
        vizBreakEl.appendChild(span);
      });
    }
  }

  const axisEl = document.querySelector('.day-block-axis');
  if (axisEl) {
    const axisTimes = ['00:00', '06:00', '12:00', '18:00', '00:00'];
    const axisSpans = axisEl.querySelectorAll('span');
    axisTimes.forEach((tm, idx) => {
      if (axisSpans[idx]) {
        const txt = formatDisplayTime(tm, tf);
        if (axisSpans[idx].textContent !== txt) axisSpans[idx].textContent = txt;
      }
    });
  }

  if (trackEl) {
    trackEl.classList.toggle('is-three-lanes', hasIbadah);
    // [TIMELINE-24H-2LANE / 3LANE] Sumbu penuh 24 jam (00:00..23:59) tanpa teks di dalam segmen:
    // Mode 2-jalur saat preset Ibadah mati; mode 3-jalur saat minimal 1 preset Ibadah aktif.
    const spanStart = 0;
    const spanEnd = 1440;
    const spanTotal = spanEnd - spanStart;
    const wakeMins = sleepBlk ? toMinutes(sleepBlk.end) : getWakeAnchorMins(schedule && schedule.prayerTimes);
    const allDayAndDeferred = [...dayActiveBlocks, ...schedule.deferredBlocks];

    const topLaneItems = [
      ...allDayAndDeferred.filter((b) => isHifzLoadBlock(b)),
      ...mutedDisabledCustom.filter((m) => Boolean(m.includeHifzTarget))
    ];
    if (isHifzActive) {
      topLaneItems.push({
        id: 'presleep_gate',
        title: isEn ? 'Pre-Sleep Evaluation' : 'Evaluasi Sebelum Tidur',
        startMins: bounds.evalStartMins,
        endMins: bounds.sleepStartMins,
        isGate: true,
        isCompleted: Boolean(gateBlock && gateBlock.isCompleted)
      });
    }
    const bottomLaneItems = [
      ...allDayAndDeferred.filter((b) => b.layer === 'custom' && !b.includeHifzTarget),
      ...mutedDisabledCustom.filter((m) => !m.includeHifzTarget)
    ];

    const trackSig = [
      hasIbadah ? 1 : 0,
      isHifzActive ? 1 : 0,
      isToday ? 1 : 0,
      isEn ? 'en' : 'id',
      wakeMins,
      bounds.sleepStartMins,
      ceilingMins,
      topLaneItems.map((b) => `${b.id}:${b.startMins}-${b.endMins}:${b.isCompleted ? 1 : 0}:${b.isDeferred ? 1 : 0}:${b.isMutedDisabled ? 1 : 0}:${b.layer || ''}`).join(','),
      bottomLaneItems.map((b) => `${b.id}:${b.startMins}-${b.endMins}:${b.isCompleted ? 1 : 0}:${b.isDeferred ? 1 : 0}:${b.isMutedDisabled ? 1 : 0}`).join(','),
      hasIbadah ? `${todayRawatib}|${todaySunnah.join(',')}|${Object.entries(todayPrayers).map(([k, v]) => `${k}:${v}`).join(',')}|${ibadahItems.map((i) => `${i.id}:${i.startMins}-${i.endMins}`).join(',')}` : ''
    ].join('|');

    const dimByCat = {
      hifz: activeScheduleFilter !== 'all' && activeScheduleFilter !== 'hifz',
      ibadah: activeScheduleFilter !== 'all' && activeScheduleFilter !== 'ibadah',
      custom: activeScheduleFilter !== 'all' && activeScheduleFilter !== 'custom'
    };

    if (trackSig === lastScheduleTrackBaseSig && trackEl.children.length > 0) {
      // [PERF-TRACK-INPLACE] When segments are unchanged (filter switch or minute tick), update dimming and now-pin in place.
      trackEl.querySelectorAll('.day-block-seg').forEach((segEl) => {
        const cat = segEl.dataset && segEl.dataset.schedCat;
        if (cat) segEl.classList.toggle('is-lane-dimmed', Boolean(dimByCat[cat]));
      });
      const existingPin = trackEl.querySelector('.day-block-now-pin');
      if (isToday) {
        const nowMins = nowRef.getHours() * 60 + nowRef.getMinutes();
        const pinLeft = `${(((nowMins - spanStart) / spanTotal) * 100).toFixed(2)}%`;
        if (existingPin) {
          if (existingPin.style.left !== pinLeft) existingPin.style.left = pinLeft;
        } else {
          const pin = document.createElement('div');
          pin.className = 'day-block-now-pin';
          pin.style.left = pinLeft;
          trackEl.appendChild(pin);
        }
      } else if (existingPin && existingPin.parentNode) {
        existingPin.parentNode.removeChild(existingPin);
      }
    } else {
      lastScheduleTrackBaseSig = trackSig;
      const trackFrag = document.createDocumentFragment();
      const dimHifz = dimByCat.hifz;
      const dimIbadah = dimByCat.ibadah;
      const dimCustom = dimByCat.custom;

      const addSleepZone = (startM, endM, edgeCls = '') => {
        const s = Math.max(spanStart, Math.min(spanEnd, startM));
        const e = Math.max(s, Math.min(spanEnd, endM));
        if (e <= s) return;
        const leftPct = ((s - spanStart) / spanTotal) * 100;
        const widthPct = ((e - s) / spanTotal) * 100;
        const zone = document.createElement('div');
        zone.className = `day-block-sleep-zone${edgeCls ? ` ${edgeCls}` : ''}`;
        zone.style.left = `${leftPct.toFixed(2)}%`;
        zone.style.width = `${widthPct.toFixed(2)}%`;
        zone.setAttribute('aria-label', isEn ? 'Bedtime' : 'Waktu Tidur');
        trackFrag.appendChild(zone);
      };
      addSleepZone(0, wakeMins, 'is-sleep-morning');
      addSleepZone(bounds.sleepStartMins, 1440, 'is-sleep-night');

      const scrollToTimelineCard = (blockId) => {
        if (!blockId) return;
        let timelineListEl = document.getElementById('unifiedTimelineList');
        if (!timelineListEl) return;
        let cards = Array.from(timelineListEl.children || []);
        let targetRow = cards.find((rowEl) => rowEl && rowEl.dataset && rowEl.dataset.blockId === blockId);
        if (!targetRow && activeScheduleFilter !== 'all') {
          activeScheduleFilter = 'all';
          renderUnifiedScheduleTab();
          timelineListEl = document.getElementById('unifiedTimelineList');
          if (!timelineListEl) return;
          cards = Array.from(timelineListEl.children || []);
          targetRow = cards.find((rowEl) => rowEl && rowEl.dataset && rowEl.dataset.blockId === blockId);
        }
        if (!targetRow) return;
        cards.forEach((c) => c.classList && c.classList.remove('is-flash-highlight'));
        if (timelineFlashTimeout) {
          clearTimeout(timelineFlashTimeout);
          timelineFlashTimeout = null;
        }
        if (typeof targetRow.scrollIntoView === 'function') {
          targetRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        targetRow.classList.add('is-flash-highlight');
        timelineFlashTimeout = setTimeout(() => {
          targetRow.classList.remove('is-flash-highlight');
          timelineFlashTimeout = null;
        }, 1400);
      };

      const addSeg = (startM, endM, cls, blockId = null, titleHint = '', styleOverrides = null, extraAttrs = null) => {
        const s = Math.max(spanStart, Math.min(spanEnd - 4, startM));
        const e = Math.max(s + 4, Math.min(spanEnd, endM));
        const leftPct = ((s - spanStart) / spanTotal) * 100;
        const widthPct = ((e - s) / spanTotal) * 100;
        const seg = document.createElement('button');
        seg.type = 'button';
        seg.className = `day-block-seg ${cls}`;
        seg.style.left = `${leftPct.toFixed(2)}%`;
        seg.style.width = `${widthPct.toFixed(2)}%`;
        if (styleOverrides) {
          if (styleOverrides.top !== undefined) seg.style.top = styleOverrides.top;
          if (styleOverrides.height !== undefined) seg.style.height = styleOverrides.height;
        }
        if (blockId) seg.dataset.blockId = String(blockId);
        if (extraAttrs) {
          Object.entries(extraAttrs).forEach(([k, v]) => { seg.dataset[k] = String(v); });
        }
        if (titleHint) seg.setAttribute('aria-label', titleHint);
        if (blockId) seg.addEventListener('click', () => scrollToTimelineCard(String(blockId)));
        trackFrag.appendChild(seg);
        return seg;
      };

      const layoutLaneSegments = (items, laneTopPx, laneHeightPx, laneCls, schedCat, buildItemClasses) => {
        const prepared = items.map((b) => {
          const rawS = Math.max(spanStart, Math.min(spanEnd - 4, b.startMins));
          const rawE = Math.max(rawS + 4, Math.min(spanEnd, b.endMins));
          return { block: b, rawS, rawE, laneIdx: 0 };
        }).sort((a, b) => a.rawS - b.rawS || a.rawE - b.rawE);

        const clusters = [];
        prepared.forEach((item) => {
          const lastCluster = clusters[clusters.length - 1];
          if (!lastCluster || item.rawS >= lastCluster.maxEnd) {
            clusters.push({ items: [item], maxEnd: item.rawE });
          } else {
            lastCluster.items.push(item);
            lastCluster.maxEnd = Math.max(lastCluster.maxEnd, item.rawE);
          }
        });

        clusters.forEach((cluster) => {
          const laneEnds = [];
          cluster.items.forEach((item) => {
            let assigned = laneEnds.findIndex((endVal) => endVal <= item.rawS);
            if (assigned < 0) {
              assigned = laneEnds.length;
              laneEnds.push(item.rawE);
            } else {
              laneEnds[assigned] = item.rawE;
            }
            item.laneIdx = assigned;
          });
          const totalLanes = laneEnds.length;
          cluster.items.forEach((item) => {
            const b = item.block;
            const clsList = [...buildItemClasses(b), laneCls];
            if (totalLanes > 1) clsList.push('split-lane');

            let styleOv = null;
            const extraAttrs = { schedCat };
            if (totalLanes > 1) {
              const gap = 1;
              const subH = Math.max(4, Math.floor((laneHeightPx - gap * (totalLanes - 1)) / totalLanes));
              const topPx = laneTopPx + item.laneIdx * (subH + gap);
              styleOv = { top: `${topPx}px`, height: `${subH}px` };
              extraAttrs.sublane = item.laneIdx;
              extraAttrs.sublanes = totalLanes;
            }
            addSeg(b.startMins, b.endMins, clsList.join(' '), b.id, b.title, styleOv, extraAttrs);
          });
        });
      };

      // Jalur Atas (Lane 1): Blok Hafalan/Bacaan bawaan + kustom bertarget hafalan (includeHifzTarget) + Evaluasi
      layoutLaneSegments(topLaneItems, 3, hasIbadah ? 18 : 19, 'is-lane-top', 'hifz', (b) => {
        if (b.isGate) {
          return ['is-gate', ...(b.isCompleted ? ['is-completed'] : []), ...(dimHifz ? ['is-lane-dimmed'] : [])];
        }
        const isOverflow = Boolean(b.isDeferred || (!b.isMutedDisabled && !b.isCompleted && b.endMins > ceilingMins));
        const cls = b.layer === 'hifz' ? ['is-hifz'] : ['is-custom', 'is-custom-hifz'];
        if (b.isMutedDisabled) cls.push('is-disabled');
        if (isOverflow) cls.push('is-deferred');
        if (b.isCompleted) cls.push('is-completed');
        if (dimHifz) cls.push('is-lane-dimmed');
        return cls;
      });

      // Jalur Tengah (Lane 2): Sunnah & Shalat saat mode 3-jalur aktif
      if (hasIbadah) {
        const rawatibSlots = getRawatibTrackSlots(schedule.prayerTimes);
        const rawatibDoneCount = isToday ? Math.min(todayRawatib, rawatibSlots.length) : 0;

        ibadahItems.forEach((item) => {
          if (item.id === 'puasa_senin_kamis') {
            const isDone = isToday && todaySunnah.includes('puasa_senin_kamis');
            const cls = ['is-ibadah', 'is-ibadah-spanning', 'is-lane-mid'];
            if (isDone) cls.push('is-ibadah-done');
            if (dimIbadah) cls.push('is-lane-dimmed');
            addSeg(item.startMins, item.endMins, cls.join(' '), 'ibadah_puasa_senin_kamis', item.title, null, { schedCat: 'ibadah' });
            return;
          }
          if (item.id === 'rawatib') {
            rawatibSlots.forEach((slot, slotIdx) => {
              const isDone = isToday && slotIdx < rawatibDoneCount;
              const cls = ['is-ibadah', 'is-rawatib-pip', 'is-lane-mid'];
              if (isDone) cls.push('is-rawatib-done');
              if (dimIbadah) cls.push('is-lane-dimmed');
              addSeg(slot.startMins, slot.endMins, cls.join(' '), 'ibadah_rawatib', item.title, null, { rawatibSlot: slotIdx, schedCat: 'ibadah' });
            });
            return;
          }
          const isDone = item.kind === 'prayer'
            ? (isToday && Boolean(todayPrayers[item.prayerKey]))
            : (isToday && todaySunnah.includes(item.id));
          const cls = ['is-ibadah', 'is-lane-mid'];
          if (isDone) cls.push('is-ibadah-done');
          if (dimIbadah) cls.push('is-lane-dimmed');
          addSeg(item.startMins, item.endMins, cls.join(' '), `ibadah_${item.id}`, item.title, null, { schedCat: 'ibadah' });
        });
      }

      // Jalur Bawah: Aktivitas kustom non-Hafalan (aktif + tertunda + nonaktif)
      layoutLaneSegments(bottomLaneItems, hasIbadah ? 51 : 25, hasIbadah ? 18 : 20, 'is-lane-bottom', 'custom', (b) => {
        const isOverflow = Boolean(b.isDeferred || (!b.isMutedDisabled && !b.isCompleted && b.endMins > ceilingMins));
        const cls = ['is-custom'];
        if (b.isMutedDisabled) cls.push('is-disabled');
        if (isOverflow) cls.push('is-deferred');
        if (b.isCompleted) cls.push('is-completed');
        if (dimCustom) cls.push('is-lane-dimmed');
        return cls;
      });

      if (isToday) {
        const nowMins = nowRef.getHours() * 60 + nowRef.getMinutes();
        if (nowMins >= spanStart && nowMins <= spanEnd) {
          const pin = document.createElement('div');
          pin.className = 'day-block-now-pin';
          pin.style.left = `${(((nowMins - spanStart) / spanTotal) * 100).toFixed(2)}%`;
          trackFrag.appendChild(pin);
        }
      }
      if (typeof trackEl.replaceChildren === 'function') {
        trackEl.replaceChildren(trackFrag);
      } else {
        trackEl.innerHTML = '';
        trackEl.appendChild(trackFrag);
      }
    }
  }

  const conflictBox = document.getElementById('unifiedConflictBox');
  if (conflictBox) {
    if (hasBoxWarning) {
      conflictBox.classList.remove('hidden');
      const summaryLine = `⚠ ${warnFlags.join(' · ')}`;
      const extraReasons = Array.isArray(schedule.nonDeferredConflicts) ? schedule.nonDeferredConflicts : [];
      conflictBox.textContent = extraReasons.length > 0
        ? `${summaryLine}\n${extraReasons.map((reason) => `• ${reason}`).join('\n')}`
        : summaryLine;
    } else {
      conflictBox.classList.add('hidden');
      conflictBox.textContent = '';
    }
  }

  const listEl = document.getElementById('unifiedTimelineList');
  if (!listEl) return;

  const visibleItems = activeScheduleFilter === 'all'
    ? combinedItems
    : combinedItems.filter((item) => item.category === activeScheduleFilter);

  const structSig = [
    activeScheduleFilter,
    isToday ? 1 : 0,
    todayStr,
    lang,
    tf,
    dow,
    ceilingMins,
    activePrayerKey || '',
    elapsedKeys.join(','),
    visibleItems.map((it) => {
      const d = it.data;
      if (it.kind === 'ibadah') return `ib:${d.id}:${d.start}-${d.end}:${d.title}`;
      return `${it.kind}:${d.id}:${d.title}:${d.origStart}-${d.origEnd}:${d.start}-${d.end}:${d.shiftMins || 0}:${d.compressedFromMins || ''}:${d.effectiveDurationMins || ''}:${d.isCompleted ? 1 : 0}:${d.isDeferred ? 1 : 0}:${d.isParentSkipped ? 1 : 0}:${d.reason || ''}`;
    }).join(';')
  ].join('|');

  const listSig = `${structSig}|${todayRawatib}|${todaySunnah.join(',')}|${Object.entries(todayPrayers).map(([k, v]) => `${k}:${v}`).join(',')}`;

  const canSkipListRebuild = lastScheduleListStateRef === state
    && lastScheduleListMutationEpoch === uiState.stateMutationEpoch
    && listSig === lastScheduleListSig
    && listEl.children.length === visibleItems.length;

  const canPatchIbadahInPlace = !canSkipListRebuild
    && hasIbadah
    && isToday
    && Boolean(lastScheduleIbadahRefs)
    && lastScheduleStructSig === structSig
    && listEl.children.length === visibleItems.length;

  if (canPatchIbadahInPlace) {
    lastScheduleListStateRef = state;
    lastScheduleListMutationEpoch = uiState.stateMutationEpoch;
    lastScheduleListSig = listSig;
    lastScheduleIbadahRefs.forEach((ref, itemId) => {
      if (ref.kind === 'prayer') {
        const isElapsed = !isToday || Boolean(elapsedSet && elapsedSet.has(ref.prayerKey));
        const curQ = isToday ? (todayPrayers[ref.prayerKey] || null) : null;
        ref.qualBtns.forEach(({ code, btn }) => {
          const isSel = isElapsed && curQ === code;
          btn.classList.toggle('is-selected', isSel);
          btn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        });
      } else if (ref.kind === 'rawatib') {
        ref.valEl.textContent = `${todayRawatib} / ${IBADAH_RAWATIB_MAX}`;
        ref.minusBtn.disabled = todayRawatib <= 0;
        ref.minusBtn.setAttribute('aria-disabled', todayRawatib <= 0 ? 'true' : 'false');
        ref.plusBtn.disabled = todayRawatib >= IBADAH_RAWATIB_MAX;
        ref.plusBtn.setAttribute('aria-disabled', todayRawatib >= IBADAH_RAWATIB_MAX ? 'true' : 'false');
      } else if (ref.kind === 'sunnah') {
        const checked = todaySunnah.includes(itemId);
        ref.btn.classList.toggle('is-checked', checked);
        ref.btn.setAttribute('aria-pressed', checked ? 'true' : 'false');
        ref.box.textContent = checked ? '✓' : '';
        ref.lbl.textContent = t(lang, checked ? 'sched.sunnahDone' : 'sched.sunnahMark');
      }
    });
  } else if (!canSkipListRebuild) {
    const ibadahRefsMap = new Map();
    lastScheduleListStateRef = state;
    lastScheduleListMutationEpoch = uiState.stateMutationEpoch;
    lastScheduleListSig = listSig;
    lastScheduleStructSig = structSig;
    lastScheduleIbadahRefs = ibadahRefsMap;

    const listFrag = document.createDocumentFragment();
    const ibadahRenderCtx = {
      lang,
      tf,
      dow,
      isToday,
      todayStr,
      todayPrayers,
      todaySunnah,
      todayRawatib,
      activePrayerKey,
      elapsedSet,
      ibadahRefsMap
    };

    visibleItems.forEach((item) => {
    if (item.kind === 'ibadah') {
      listFrag.appendChild(buildIbadahCardEl(item.data, ibadahRenderCtx));
      return;
    }

    const b = item.data;
    const row = document.createElement('div');
    const isMuted = item.kind === 'muted';
    const isSkip = item.kind === 'skipped';
    const isGate = item.kind === 'gate';
    const isDef = Boolean(b.isDeferred);

    row.className = `routine-item timeline-row${isMuted ? ' is-muted-disabled' : ''}${isDef ? ' is-deferred' : ''}${isSkip ? ' is-skipped' : ''}${b.isCompleted ? ' is-completed' : ''}`;
    if (b.id) row.dataset.blockId = String(b.id);

    const rawRoutine = b.layer === 'custom'
      ? (state.customRoutines || []).find((r) => r.id === b.id)
      : null;
    const normRaw = rawRoutine ? normalizeCustomRoutine(rawRoutine) : null;
    const clsInfo = getRoutineScheduleClassification(state, b, normRaw, schedule.prayerTimes);

    const origStart = b.origStart || b.start || '00:00';
    const origEnd = b.origEnd || b.end || '00:00';
    const actualStart = isSkip ? origStart : (b.start || origStart);
    const actualEnd = isSkip ? origEnd : (b.end || origEnd);
    const origWin = Number(b.origWindowMins || b.windowMins || (normRaw && normRaw.windowMins) || Math.max(0, toMinutes(origEnd) - toMinutes(origStart)));
    const actualWin = Number(b.windowMins || origWin);
    const effDur = Number(b.effectiveDurationMins || b.durationMins || (normRaw && normRaw.durationMins) || actualWin);
    const shiftMins = Math.max(0, Number(b.shiftMins) || 0);
    const compFrom = b.compressedFromMins ? Number(b.compressedFromMins) : null;
    const isTimeChanged = !isSkip && !isMuted && (
      isDef || shiftMins > 0 || Boolean(compFrom) || (actualStart !== origStart) || (actualEnd !== origEnd)
    );

    const headEl = document.createElement('div');
    headEl.className = 'routine-card-head';

    const titleEl = document.createElement('div');
    titleEl.className = 'routine-item-title timeline-name';
    if (b.isCompleted) {
      titleEl.classList.add('is-completed');
      const mark = document.createElement('span');
      mark.className = 'completion-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '✓';
      const titleText = document.createElement('span');
      titleText.className = 'routine-item-title-text';
      titleText.textContent = b.title;
      titleEl.appendChild(mark);
      titleEl.appendChild(titleText);
    } else {
      titleEl.textContent = b.title;
    }

    const headRight = document.createElement('div');
    headRight.className = 'routine-card-head-right';

    const durEl = document.createElement('span');
    durEl.className = 'routine-dur-text';
    if (isSkip || isMuted) {
      durEl.textContent = formatDurationMins(origWin, lang, 'upper');
    } else if (compFrom) {
      durEl.textContent = `${compFrom} → ${formatDurationMins(actualWin, lang, 'upper')}`;
    } else if (b.isPrimaryHifz && actualWin !== origWin) {
      durEl.textContent = `TARGET ${effDur}M · ${isEn ? 'WINDOW' : 'RENTANG'} ${actualWin}M`;
    } else if (effDur !== actualWin) {
      durEl.textContent = `${formatDurationMins(actualWin, lang, 'upper')} · TIMER ${effDur}M`;
    } else {
      durEl.textContent = formatDurationMins(actualWin, lang, 'upper');
    }
    headRight.appendChild(durEl);

    if (isGate) {
      const gateTag = document.createElement('span');
      gateTag.className = 'layer-tag';
      gateTag.textContent = isEn ? 'EVALUATION' : 'EVALUASI';
      headRight.appendChild(gateTag);
    }
    if (isMuted) {
      const st = document.createElement('span');
      st.className = 'rcat-pill is-status-muted';
      st.textContent = isEn ? 'DISABLED' : 'NONAKTIF';
      headRight.appendChild(st);
    }
    if (isDef) {
      const st = document.createElement('span');
      st.className = 'rcat-pill is-status-warn';
      st.textContent = isEn ? 'Exceeds Bedtime' : 'Melebihi Waktu Tidur';
      headRight.appendChild(st);
    }
    if (isSkip) {
      const st = document.createElement('span');
      st.className = 'rcat-pill is-status-muted';
      st.textContent = isEn
        ? (b.isParentSkipped ? 'SKIPPED (PARENT)' : 'SKIPPED (BUSY)')
        : (b.isParentSkipped ? 'DILEWATI (INDUK)' : 'DILEWATI (SIBUK)');
      headRight.appendChild(st);
    }
    if (!isDef && !isSkip && !isMuted && !isGate && !b.isCompleted && typeof b.endMins === 'number' && b.endMins > ceilingMins) {
      const st = document.createElement('span');
      st.className = 'rcat-pill is-status-warn';
      st.textContent = isEn ? 'Exceeds Bedtime' : 'Melebihi Waktu Tidur';
      headRight.appendChild(st);
    }

    headEl.appendChild(titleEl);
    headEl.appendChild(headRight);
    row.appendChild(headEl);

    const catRow = document.createElement('div');
    catRow.className = 'routine-cat-pills routine-item-meta';

    const typePill = document.createElement('span');
    const typeCls = clsInfo.scheduleTypeKey === 'prayer'
      ? 'is-type-prayer'
      : (clsInfo.scheduleTypeKey === 'after_block' ? 'is-type-after' : 'is-type-fixed');
    typePill.className = `rcat-pill ${typeCls}`;
    typePill.textContent = clsInfo.scheduleType;
    catRow.appendChild(typePill);

    const policyPill = document.createElement('span');
    const polCls = clsInfo.policyKey === 'strict'
      ? 'is-policy-strict'
      : (clsInfo.policyKey === 'skip_if_busy' ? 'is-policy-skip' : '');
    policyPill.className = `rcat-pill${polCls ? ` ${polCls}` : ''}`;
    policyPill.textContent = clsInfo.conflictPolicyLabel;
    catRow.appendChild(policyPill);

    const flexPill = document.createElement('span');
    flexPill.className = 'rcat-pill';
    flexPill.textContent = clsInfo.flexibilityLabel;
    catRow.appendChild(flexPill);

    if (clsInfo.timerModeLabel) {
      const timerPill = document.createElement('span');
      timerPill.className = 'rcat-pill';
      timerPill.textContent = clsInfo.timerModeLabel;
      catRow.appendChild(timerPill);
    }

    if (clsInfo.isCommute) {
      const commPill = document.createElement('span');
      commPill.className = 'rcat-pill';
      commPill.textContent = isEn ? 'Commute' : 'Perjalanan';
      catRow.appendChild(commPill);
    }
    row.appendChild(catRow);

    const timeGrid = document.createElement('div');
    const showRightCompare = isTimeChanged || isSkip || isMuted;
    timeGrid.className = `routine-time-grid${showRightCompare ? '' : ' is-single'}`;

    const leftClasses = ['rt-pill', 'is-intended'];
    if (showRightCompare) leftClasses.push('is-overridden');
    else leftClasses.push('is-ontime');

    const leftKicker = showRightCompare
      ? (isEn ? 'PLANNED SCHEDULE' : 'JADWAL RENCANA')
      : (b.isCompleted
          ? (isEn ? 'SCHEDULE · DONE' : 'JADWAL · SELESAI')
          : (isEn ? 'SCHEDULE' : 'JADWAL'));

    timeGrid.appendChild(buildRoutineTimePillEl(
      leftClasses,
      leftKicker,
      { start: formatDisplayTime(origStart, tf), end: formatDisplayTime(origEnd, tf) },
      clsInfo.leftSubNote,
      isGate ? 'timeline-time' : ''
    ));

    if (showRightCompare) {
      const rightClasses = ['rt-pill', 'is-actual'];
      let rightKicker = isEn ? 'RUNNING TIME' : 'WAKTU BERJALAN';
      let rightVal = { start: formatDisplayTime(actualStart, tf), end: formatDisplayTime(actualEnd, tf) };
      let rightSub = '';

      if (isSkip) {
        rightClasses.push('is-skipped');
        rightKicker = isToday
          ? (isEn ? "TODAY'S STATUS" : 'STATUS HARI INI')
          : (isEn ? 'SCHEDULE STATUS' : 'STATUS JADWAL');
        rightVal = isEn ? 'Skipped' : 'Dilewati';
        rightSub = b.reason || (isEn ? 'Conflicts with fixed schedule' : 'Bentrok dengan jadwal tetap');
      } else if (isMuted) {
        rightClasses.push('is-muted');
        rightKicker = isEn ? 'ACTIVITY STATUS' : 'STATUS AKTIVITAS';
        rightVal = isEn ? 'Disabled' : 'Nonaktif';
        rightSub = isEn ? 'Inactive in schedule' : 'Tidak aktif pada jadwal';
      } else {
        rightClasses.push(isDef ? 'is-deferred' : 'is-shifted');
        if (shiftMins > 0 && compFrom) rightKicker = isEn ? 'TIME SHIFTED & TRIMMED' : 'WAKTU BERGESER & DIPANGKAS';
        else if (shiftMins > 0) rightKicker = isEn ? 'TIME SHIFTED' : 'WAKTU BERGESER';
        else if (compFrom) rightKicker = isEn ? 'DURATION TRIMMED' : 'DURASI DIPANGKAS';
        else rightKicker = isDef
          ? (isEn ? 'RUNNING TIME' : 'WAKTU BERJALAN')
          : (isEn ? 'ACTUAL TIME' : 'WAKTU AKTUAL');

        if (shiftMins > 0) {
          rightSub = isEn
            ? `Shifted ${formatDurationMins(shiftMins, lang, 'lower')}`
            : `Geser ${shiftMins} menit`;
        }
      }

      timeGrid.appendChild(buildRoutineTimePillEl(
        rightClasses,
        rightKicker,
        rightVal,
        rightSub
      ));
    }
    row.appendChild(timeGrid);

    if (!isGate) {
      const actions = document.createElement('div');
      actions.className = 'routine-item-actions';

      if (b.layer === 'hifz') {
        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'mini-chip-btn';
        jumpBtn.textContent = isEn ? 'EDIT' : 'ATUR';
        jumpBtn.classList.add('has-arrow');
        jumpBtn.addEventListener('click', () => scheduleEditorUiCallbacks.onOpenHifzSettings());
        actions.appendChild(jumpBtn);
      } else if (b.layer === 'custom' && rawRoutine) {
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = `mini-chip-btn${rawRoutine.enabled ? ' is-on' : ''}`;
        toggleBtn.textContent = isEn
          ? (rawRoutine.enabled ? 'ACTIVE' : 'ENABLE')
          : (rawRoutine.enabled ? 'AKTIF' : 'AKTIFKAN');
        toggleBtn.addEventListener('click', () => store.dispatch({ type: 'TOGGLE_ROUTINE', id: rawRoutine.id }));

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'mini-chip-btn';
        editBtn.textContent = isEn ? 'EDIT' : 'UBAH';
        editBtn.addEventListener('click', () => openUnifiedBlockEditor({ routine: rawRoutine }));

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'mini-chip-btn';
        delBtn.textContent = isEn ? 'DELETE' : 'HAPUS';
        delBtn.addEventListener('click', () => openDeleteConfirmModal(rawRoutine));

        actions.appendChild(toggleBtn);
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
      }
      if (actions.children.length > 0) row.appendChild(actions);
    }

      listFrag.appendChild(row);
    });

    if (typeof listEl.replaceChildren === 'function') {
      listEl.replaceChildren(listFrag);
    } else {
      listEl.innerHTML = '';
      listEl.appendChild(listFrag);
    }
    if (scrollEl && prevScrollTop > 0 && !(opts && opts.resetScroll)) {
      scrollEl.scrollTop = prevScrollTop;
    }
  }

  const selProf = document.getElementById('selRoutineProfile');
  const hintProf = document.getElementById('routineProfileHint');
  if (selProf) {
    const synced = syncActiveRoutineProfileStore(state);
    selProf.value = synced.activeRoutineProfileId;
    if (hintProf) {
      const cnt = (synced.customRoutines || []).length;
      const rawName = (synced.routineProfiles[synced.activeRoutineProfileId] && synced.routineProfiles[synced.activeRoutineProfileId].name) || 'Profil 1';
      const label = formatProfileDisplayName(rawName, lang);
      hintProf.textContent = isEn
        ? `${label} active (${cnt} ${cnt === 1 ? 'activity' : 'activities'}). Switching profiles only changes the activity list; memorization and prayer times stay the same.`
        : `${label} aktif (${cnt} aktivitas). Pergantian profil hanya mengubah daftar aktivitas; hafalan dan shalat tetap sama.`;
    }
  }
  uiState.dirtySettingsPanels.schedule = false;
  lastSyncedScheduleKey = `${getRenderMinuteKey(nowRef)}|${dow}|${lang}|${tf}`;
}
