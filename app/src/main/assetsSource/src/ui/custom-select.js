import { dom } from './dom-refs.js';

let priorJuzPopoverCloser = null;

export function setPriorJuzPopoverCloser(fn) {
  priorJuzPopoverCloser = typeof fn === 'function' ? fn : null;
}

/* Custom Select Dropdown Controller (Zero-Dependency, Synced 2-Arah dengan <select>) */
export let activeCustomSelect = null;

export let activeCustomTrigger = null;

export function closeCustomSelectPopover() {
  const pop = document.getElementById('customSelectPopover');
  if (pop) pop.classList.add('hidden');
  if (activeCustomTrigger) {
    activeCustomTrigger.classList.remove('is-open');
    activeCustomTrigger.setAttribute('aria-expanded', 'false');
  }
  activeCustomSelect = null;
  activeCustomTrigger = null;
}

export function syncCustomSelectTriggers(scopeEl = document) {
  const root = scopeEl && typeof scopeEl.querySelectorAll === 'function' ? scopeEl : document;
  root.querySelectorAll('select[data-cselect-ready="1"]').forEach((sel) => {
    const trigger = sel._cselectTrigger;
    if (!trigger) return;
    const labelEl = trigger.querySelector('.cselect-trigger-text');
    const opts = sel.options;
    let matched = (opts && sel.selectedIndex >= 0) ? opts[sel.selectedIndex] : null;
    if (!matched || String(matched.value) !== String(sel.value)) {
      matched = null;
      if (opts) {
        for (let i = 0; i < opts.length; i += 1) {
          if (String(opts[i].value) === String(sel.value)) { matched = opts[i]; break; }
        }
        if (!matched) matched = opts[0] || null;
      }
    }
    const nextText = matched ? matched.textContent : '';
    if (labelEl && labelEl.textContent !== nextText) labelEl.textContent = nextText;
    const nextDisabled = Boolean(sel.disabled);
    if (trigger.disabled !== nextDisabled) trigger.disabled = nextDisabled;
  });
}

export function openCustomSelectPopover(sel, trigger) {
  const pop = document.getElementById('customSelectPopover');
  if (!pop || !sel || !trigger || sel.disabled || trigger.disabled) return;

  if (activeCustomSelect === sel && !pop.classList.contains('hidden')) {
    closeCustomSelectPopover();
    return;
  }

  closeCustomSelectPopover();
  if (priorJuzPopoverCloser) priorJuzPopoverCloser();
  activeCustomSelect = sel;
  activeCustomTrigger = trigger;
  trigger.classList.add('is-open');
  trigger.setAttribute('aria-expanded', 'true');

  pop.innerHTML = '';
  const opts = sel.options ? Array.from(sel.options) : [];
  let selectedItemEl = null;

  opts.forEach((opt) => {
    if ((opt.dataset && opt.dataset.placeholder === '1') || opt.getAttribute('data-placeholder') === '1') return;
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'option');
    const isSel = String(opt.value) === String(sel.value);
    item.className = `cselect-option${isSel ? ' is-selected' : ''}`;
    item.setAttribute('aria-selected', isSel ? 'true' : 'false');

    const lbl = document.createElement('span');
    lbl.className = 'cselect-option-label';
    lbl.textContent = opt.textContent;
    item.appendChild(lbl);

    if (isSel) {
      const check = document.createElement('span');
      check.innerHTML = '<svg class="cselect-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
      item.appendChild(check.firstChild);
      selectedItemEl = item;
    }

    item.addEventListener('click', (ev) => {
      ev.stopPropagation();
      sel.value = opt.value;
      try {
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (_) {
        if (typeof sel.onchange === 'function') sel.onchange();
      }
      syncCustomSelectTriggers();
      closeCustomSelectPopover();
      if (typeof trigger.focus === 'function') trigger.focus();
    });

    pop.appendChild(item);
  });

  // [FIX-CSELECT-SCROLL-RESET] Kembalikan scrollTop ke awal saat membuka popover agar daftar pendek tidak mewarisi posisi gulir daftar sebelumnya.
  pop.scrollTop = 0;
  pop.classList.remove('hidden');

  if (typeof trigger.getBoundingClientRect === 'function') {
    const rect = trigger.getBoundingClientRect();
    const vh = window.innerHeight || 720;
    const vw = window.innerWidth || 420;
    const sideGap = 12;
    const availableWidth = Math.max(0, vw - sideGap * 2);
    const menuW = Math.min(availableWidth, Math.max(rect.width, Math.min(180, availableWidth)));
    const clampedLeft = Math.max(sideGap, Math.min(rect.left, vw - menuW - sideGap));
    pop.style.width = `${menuW}px`;
    pop.style.left = `${clampedLeft}px`;

    // [FIX-LONG-AFTER-DROPDOWN] Di dalam modal (.confirm-overlay seperti #unifiedBlockEditorOverlay),
    // overlay berada di atas navbar bawah sehingga hanya menyisakan margin 16px, bukan 88px.
    // Pembagi lebar karakter 8px + tinggi hasil render nyata (pop.scrollHeight) mencegah popover salah memposisikan diri.
    const inModalOverlay = Boolean(trigger.closest && trigger.closest('.confirm-overlay'));
    const bottomReserve = inModalOverlay ? 16 : 88;
    const spaceBelow = Math.max(0, vh - rect.bottom - bottomReserve);
    const spaceAbove = Math.max(0, rect.top - 16);
    const charsPerLine = Math.max(12, Math.floor((menuW - 58) / 8));
    const visibleOpts = opts.filter(
      (opt) => !((opt.dataset && opt.dataset.placeholder === '1') || opt.getAttribute('data-placeholder') === '1')
    );
    const estimatedContentHeight = visibleOpts.reduce((height, opt) => {
      const lineCount = Math.max(1, Math.ceil(String(opt.textContent || '').length / charsPerLine));
      return height + Math.max(40, lineCount * 19 + 18) + 4;
    }, 12);
    pop.style.maxHeight = '';
    const renderedContentHeight = Number(pop.scrollHeight) || 0;
    const estHeight = Math.min(256, Math.max(renderedContentHeight, estimatedContentHeight));

    if (spaceBelow < estHeight && spaceAbove > spaceBelow) {
      const maxH = Math.max(80, Math.min(256, spaceAbove));
      pop.style.maxHeight = `${maxH}px`;
      pop.style.top = 'auto';
      pop.style.bottom = `${Math.max(12, vh - rect.top + 6)}px`;
    } else {
      const maxH = Math.max(80, Math.min(256, spaceBelow));
      pop.style.maxHeight = `${maxH}px`;
      pop.style.bottom = 'auto';
      pop.style.top = `${rect.bottom + 6}px`;
    }
  }

  if (selectedItemEl && typeof selectedItemEl.scrollIntoView === 'function') {
    selectedItemEl.scrollIntoView({ block: 'nearest' });
  }
}

function lockAndForwardNativeSelect(sel, trigger) {
  if (!sel || !trigger) return;
  if (sel.style) sel.style.pointerEvents = 'none';
  if (typeof sel.setAttribute === 'function') {
    sel.setAttribute('aria-hidden', 'true');
    sel.setAttribute('tabindex', '-1');
  }
  if (
    (sel.dataset && sel.dataset.cselectTrapBound === '1')
    || (typeof sel.getAttribute === 'function' && sel.getAttribute('data-cselect-trap-bound') === '1')
  ) {
    return;
  }
  if (sel.dataset) sel.dataset.cselectTrapBound = '1';
  else if (typeof sel.setAttribute === 'function') sel.setAttribute('data-cselect-trap-bound', '1');

  const onDirectSelectInteraction = (ev) => {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    const pop = document.getElementById('customSelectPopover');
    const alreadyOpenForThis = activeCustomSelect === sel && pop && !pop.classList.contains('hidden');
    if (!alreadyOpenForThis && !sel.disabled && !trigger.disabled && typeof trigger.click === 'function') {
      trigger.click();
    }
  };

  ['mousedown', 'pointerdown', 'touchstart', 'click'].forEach((evtType) => {
    sel.addEventListener(evtType, onDirectSelectInteraction, evtType === 'touchstart' ? { passive: false } : false);
  });
}

function bindCustomSelectLabels(sel, trigger, labelsByFor) {
  if (!sel || !sel.id || !trigger || !labelsByFor) return;
  const matchedLabels = labelsByFor.get(sel.id);
  if (!matchedLabels || matchedLabels.length === 0) return;

  matchedLabels.forEach((lbl) => {
    if (typeof trigger.getAttribute === 'function' && !trigger.getAttribute('aria-label') && typeof trigger.setAttribute === 'function') {
      if (!lbl.id) lbl.id = `${sel.id}Label`;
      const curLabelledBy = trigger.getAttribute('aria-labelledby');
      if (!curLabelledBy) {
        trigger.setAttribute('aria-labelledby', lbl.id);
      } else if (!curLabelledBy.split(/\s+/).includes(lbl.id)) {
        trigger.setAttribute('aria-labelledby', `${curLabelledBy} ${lbl.id}`);
      }
    }

    if (
      (lbl.dataset && lbl.dataset.cselectLabelBound === '1')
      || (typeof lbl.getAttribute === 'function' && lbl.getAttribute('data-cselect-label-bound') === '1')
    ) {
      return;
    }
    if (lbl.dataset) lbl.dataset.cselectLabelBound = '1';
    else if (typeof lbl.setAttribute === 'function') lbl.setAttribute('data-cselect-label-bound', '1');

    lbl.addEventListener('click', (ev) => {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      if (!trigger.disabled && !sel.disabled && typeof trigger.click === 'function') {
        trigger.click();
      }
    });
  });
}

export function enhanceAllCustomSelects() {
  if (typeof window === 'undefined' || typeof document.createElement !== 'function') return;

  const labelsByFor = new Map();
  if (typeof document.querySelectorAll === 'function') {
    document.querySelectorAll('label[for]').forEach((lbl) => {
      const targetFor = lbl && typeof lbl.getAttribute === 'function' ? lbl.getAttribute('for') : '';
      if (!targetFor) return;
      if (!labelsByFor.has(targetFor)) labelsByFor.set(targetFor, []);
      labelsByFor.get(targetFor).push(lbl);
    });
  }

  document.querySelectorAll('select.dark-select, select:not([data-native-select])').forEach((sel) => {
    if (typeof sel.getAttribute === 'function' && sel.getAttribute('data-native-select') !== null) return;
    if (sel.dataset && sel.dataset.cselectReady === '1') {
      if (sel._cselectTrigger) {
        lockAndForwardNativeSelect(sel, sel._cselectTrigger);
        bindCustomSelectLabels(sel, sel._cselectTrigger, labelsByFor);
      }
      return;
    }
    if (!sel.parentNode || typeof sel.parentNode.insertBefore !== 'function') return;

    const wrap = document.createElement('div');
    wrap.className = 'cselect-wrap';
    if (sel.style && sel.style.width) {
      wrap.style.width = sel.style.width;
    }
    if (sel.style && sel.style.minWidth) {
      wrap.style.minWidth = sel.style.minWidth;
    }
    if (sel.style && sel.style.flexShrink) {
      wrap.style.flexShrink = sel.style.flexShrink;
    }

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'cselect-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    const ariaLbl = sel.getAttribute('aria-label');
    if (ariaLbl) trigger.setAttribute('aria-label', ariaLbl);

    const textSpan = document.createElement('span');
    textSpan.className = 'cselect-trigger-text';
    trigger.appendChild(textSpan);

    const chevWrap = document.createElement('span');
    chevWrap.innerHTML = '<svg class="cselect-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    if (chevWrap.firstChild) trigger.appendChild(chevWrap.firstChild);

    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    wrap.appendChild(trigger);

    sel.classList.add('sr-only');
    if (sel.dataset) sel.dataset.cselectReady = '1';
    else if (typeof sel.setAttribute === 'function') sel.setAttribute('data-cselect-ready', '1');
    sel._cselectTrigger = trigger;
    lockAndForwardNativeSelect(sel, trigger);
    bindCustomSelectLabels(sel, trigger, labelsByFor);

    trigger.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openCustomSelectPopover(sel, trigger);
    });

    sel.addEventListener('change', () => syncCustomSelectTriggers());
  });

  syncCustomSelectTriggers();

  if (!window._cselectGlobalsBound) {
    window._cselectGlobalsBound = true;
    document.addEventListener('click', (ev) => {
      const pop = document.getElementById('customSelectPopover');
      if (pop && !pop.classList.contains('hidden')) {
        const insideSelect = (pop.contains && pop.contains(ev.target))|| (activeCustomTrigger && activeCustomTrigger.contains && activeCustomTrigger.contains(ev.target));
        if (!insideSelect) closeCustomSelectPopover();
      }
      const pjPop = document.getElementById('priorJuzPopover');
      if (pjPop && !pjPop.classList.contains('hidden')) {
        const insidePj = (pjPop.contains && pjPop.contains(ev.target))|| (dom.priorJuzDropdownBtn && dom.priorJuzDropdownBtn.contains && dom.priorJuzDropdownBtn.contains(ev.target));
        if (!insidePj && priorJuzPopoverCloser) priorJuzPopoverCloser();
      }
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') closeCustomSelectPopover();
    });
    if (dom.drawerScrollBody) {
      dom.drawerScrollBody.addEventListener('scroll', () => {
        closeCustomSelectPopover();
        if (priorJuzPopoverCloser) priorJuzPopoverCloser();
      }, { passive: true });
    }
    const quranScroll = document.getElementById('quranReaderScroll');
    if (quranScroll) quranScroll.addEventListener('scroll', () => closeCustomSelectPopover(), { passive: true });
    window.addEventListener('resize', () => {
      closeCustomSelectPopover();
      if (priorJuzPopoverCloser) priorJuzPopoverCloser();
    });
  }
}
