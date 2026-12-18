import { store, uiState, uiStore } from '../state/store.js';
import { firedAlarmKeys, unlockAudioContext } from '../platform/alarm-wakelock.js';
import { renderHome } from '../ui/home-renderer.js';
import { openQuranReader } from '../ui/quran-reader.js';

export function handleDawnStepPass() {
  unlockAudioContext();
  store.dispatch({ type: 'DAWN_STEP_PASS', now: new Date() });
}

export function handleDawnStepRepeat() {
  unlockAudioContext();
  store.dispatch({ type: 'DAWN_STEP_REPEAT', now: new Date() });
}

export function handleStepBack() {
  unlockAudioContext();
  const state = store.getState();
  const curKey = `primary_hifz_step_${state.primarySubStep}`;
  const curRec = state.blockTimers && state.blockTimers[curKey];
  if (curRec && curRec.startedAtMs) {
    firedAlarmKeys.delete(`${curKey}_${curRec.startedAtMs}`);
  }
  store.dispatch({ type: 'STEP_BACK', now: new Date() });
}

export function shiftActiveSpanIndex(delta) {
  const spans = uiState.lastRenderedSpanMeta && Array.isArray(uiState.lastRenderedSpanMeta.spans)
    ? uiState.lastRenderedSpanMeta.spans
    : [];
  if (spans.length <= 1) return;
  const next = Math.max(0, Math.min(spans.length - 1, uiState.activeSpanIndex + delta));
  if (next !== uiState.activeSpanIndex) {
    uiStore.patch({ activeSpanIndex: next });
    renderHome();
  }
}

export function openQuranForActiveSpan() {
  const span = uiState.lastRenderedSpanMeta && uiState.lastRenderedSpanMeta.activeSpan;
  if (span && span.startPage) {
    openQuranReader({ jumpOverride: { page: span.startPage, ref: span.startRef || null } });
  } else {
    openQuranReader();
  }
}

export function handleNavSpanStep(delta) {
  const meta = uiState.lastRenderedSpanMeta;
  if (!meta) return;
  if (delta < 0 && meta.leftBtnAction === 'step_back') {
    handleStepBack();
    return;
  }
  if (meta.previewStepNav) {
    const { totalSteps, curStepIdx } = meta.previewStepNav;
    const spans = Array.isArray(meta.spans) ? meta.spans : [];
    if (delta > 0) {
      if (uiState.activeSpanIndex < spans.length - 1) {
        uiStore.patch({ activeSpanIndex: uiState.activeSpanIndex + 1 });
        renderHome();
      } else if (curStepIdx < totalSteps - 1) {
        uiStore.patch({ previewSubStep: curStepIdx + 1, activeSpanIndex: 0 });
        renderHome();
      }
    } else if (delta < 0) {
      if (uiState.activeSpanIndex > 0) {
        uiStore.patch({ activeSpanIndex: uiState.activeSpanIndex - 1 });
        renderHome();
      } else if (curStepIdx > 0) {
        uiStore.patch({ previewSubStep: curStepIdx - 1, pendingNavToLastSpan: true });
        renderHome();
      }
    }
    return;
  }
  if (meta.customHifzNav) {
    const { parts, curPartIdx } = meta.customHifzNav;
    const spans = Array.isArray(meta.spans) ? meta.spans : [];
    if (delta > 0) {
      if (uiState.activeSpanIndex < spans.length - 1) {
        uiStore.patch({ activeSpanIndex: uiState.activeSpanIndex + 1 });
        renderHome();
      } else if (curPartIdx < parts.length - 1) {
        uiStore.patch({ customHifzPartIndex: curPartIdx + 1, activeSpanIndex: 0 });
        renderHome();
      }
    } else if (delta < 0) {
      if (uiState.activeSpanIndex > 0) {
        uiStore.patch({ activeSpanIndex: uiState.activeSpanIndex - 1 });
        renderHome();
      } else if (curPartIdx > 0) {
        uiStore.patch({ customHifzPartIndex: curPartIdx - 1, pendingNavToLastSpan: true });
        renderHome();
      }
    }
    return;
  }
  shiftActiveSpanIndex(delta);
}

export function handleGateDecision(decisionType) {
  store.dispatch({ type: 'GATE_DECISION', decisionType, now: new Date() });
}