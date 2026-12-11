import { store, activeSpanIndex, lastRenderedSpanMeta, setPreviewSubStep, setActiveSpanIndex, setCustomHifzPartIndex, setPendingNavToLastSpan } from '../state/store.js';
import { unlockAudioContext } from '../platform/alarm-wakelock.js';
import { render } from '../ui/home-renderer.js';
import { openQuranReader } from '../ui/quran-reader.js';

export function handleDawnStepPass() {
  unlockAudioContext();
  store.dispatch({ type: 'DAWN_STEP_PASS', now: new Date() });
}

export function handleDawnStepRepeat() {
  unlockAudioContext();
  store.dispatch({ type: 'DAWN_STEP_REPEAT', now: new Date() });
}

export function shiftActiveSpanIndex(delta) {
  const spans = lastRenderedSpanMeta && Array.isArray(lastRenderedSpanMeta.spans)
    ? lastRenderedSpanMeta.spans
    : [];
  if (spans.length <= 1) return;
  const next = Math.max(0, Math.min(spans.length - 1, activeSpanIndex + delta));
  if (next !== activeSpanIndex) {
    setActiveSpanIndex(next);
    render();
  }
}

export function openQuranForActiveSpan() {
  const span = lastRenderedSpanMeta && lastRenderedSpanMeta.activeSpan;
  if (span && span.startPage) {
    openQuranReader({ jumpOverride: { page: span.startPage, ref: span.startRef || null } });
  } else {
    openQuranReader();
  }
}

export function handleNavSpanStep(delta) {
  const meta = lastRenderedSpanMeta;
  if (!meta) return;
  if (meta.previewStepNav) {
    const { totalSteps, curStepIdx } = meta.previewStepNav;
    const spans = Array.isArray(meta.spans) ? meta.spans : [];
    if (delta > 0) {
      if (activeSpanIndex < spans.length - 1) {
        setActiveSpanIndex(activeSpanIndex + 1);
        render();
      } else if (curStepIdx < totalSteps - 1) {
        setPreviewSubStep(curStepIdx + 1);
        setActiveSpanIndex(0);
        render();
      }
    } else if (delta < 0) {
      if (activeSpanIndex > 0) {
        setActiveSpanIndex(activeSpanIndex - 1);
        render();
      } else if (curStepIdx > 0) {
        setPreviewSubStep(curStepIdx - 1);
        setPendingNavToLastSpan(true);
        render();
      }
    }
    return;
  }
  if (meta.customHifzNav) {
    const { parts, curPartIdx } = meta.customHifzNav;
    const spans = Array.isArray(meta.spans) ? meta.spans : [];
    if (delta > 0) {
      if (activeSpanIndex < spans.length - 1) {
        setActiveSpanIndex(activeSpanIndex + 1);
        render();
      } else if (curPartIdx < parts.length - 1) {
        setCustomHifzPartIndex(curPartIdx + 1);
        setActiveSpanIndex(0);
        render();
      }
    } else if (delta < 0) {
      if (activeSpanIndex > 0) {
        setActiveSpanIndex(activeSpanIndex - 1);
        render();
      } else if (curPartIdx > 0) {
        setCustomHifzPartIndex(curPartIdx - 1);
        setPendingNavToLastSpan(true);
        render();
      }
    }
    return;
  }
  shiftActiveSpanIndex(delta);
}

export function handleGateDecision(decisionType) {
  store.dispatch({ type: 'GATE_DECISION', decisionType, now: new Date() });
}