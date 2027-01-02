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
  if (pop) {
    pop.classList.add('hidden');
    pop.classList.remove('is-open-above', 'is-open-below');
  }
  if (activeCustomTrigger) {
    activeCustomTrigger.classList.remove('is-open');
    activeCustomTrigger.setAttribute('aria-expanded', 'false');
  }
  activeCustomSelect = null;
  activeCustomTrigger = null;
}

let checkIconTemplate = null;

function createCheckIconNode() {
  if (!checkIconTemplate) {
    const tmp = document.createElement('span');
    tmp.innerHTML = '<svg class="cselect-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    checkIconTemplate = tmp.firstChild;
  }
  return checkIconTemplate ? checkIconTemplate.cloneNode(true) : null;
}

export function syncCustomSelectTrigger(sel) {
  if (!sel) return;
  const trigger = sel._cselectTrigger;
  if (!trigger) return;
  const labelEl = trigger._cselectLabelEl || trigger.querySelector('.cselect-trigger-text');
  if (labelEl && !trigger._cselectLabelEl) trigger._cselectLabelEl = labelEl;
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
}

export function syncCustomSelectTriggers(scopeEl = document) {
  const root = scopeEl && typeof scopeEl.querySelectorAll === 'function' ? scopeEl : document;
  root.querySelectorAll('select[data-cselect-ready="1"]').forEach((sel) => {
    syncCustomSelectTrigger(sel);
  });
}

function bindCustomSelectPopoverDelegation(pop) {
  if (!pop || pop._cselectClickBound) return;
  pop._cselectClickBound = true;
  pop.addEventListener('click', (ev) => {
    const item = ev && ev.target && typeof ev.target.closest === 'function'
      ? ev.target.closest('.cselect-option')
      : null;
    if (!item || !activeCustomSelect) return;
    ev.stopPropagation();
    const sel = activeCustomSelect;
    const trigger = activeCustomTrigger;
    const optIdx = Number(item.dataset && item.dataset.optIndex);
    const opt = (sel.options && Number.isInteger(optIdx)) ? sel.options[optIdx] : null;
    if (!opt) return;
    sel.value = opt.value;
    try {
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (_) {
      if (typeof sel.onchange === 'function') sel.onchange();
    }
    syncCustomSelectTrigger(sel);
    closeCustomSelectPopover();
    if (trigger && typeof trigger.focus === 'function') trigger.focus();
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
  bindCustomSelectPopoverDelegation(pop);

  // [PERF-CSELECT-READ-BEFORE-WRITE] Read trigger bounds before mutating popover DOM to avoid forced reflows.
  const rect = typeof trigger.getBoundingClientRect === 'function' ? trigger.getBoundingClientRect() : null;
  const inModalOverlay = Boolean(rect && trigger.closest && trigger.closest('.confirm-overlay'));

  activeCustomSelect = sel;
  activeCustomTrigger = trigger;
  trigger.classList.add('is-open');
  trigger.setAttribute('aria-expanded', 'true');

  const isEn = typeof document !== 'undefined' && document.documentElement && document.documentElement.lang === 'en';
  const titleText = String(sel.getAttribute('aria-label') || '').trim();
  const opts = sel.options ? Array.from(sel.options) : [];
  const curVal = String(sel.value);
  let selectedItemEl = null;

  const listFrag = document.createDocumentFragment();
  const visibleEntries = [];
  for (let idx = 0; idx < opts.length; idx += 1) {
    const opt = opts[idx];
    if ((opt.dataset && opt.dataset.placeholder === '1') || opt.getAttribute('data-placeholder') === '1') continue;

    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'option');
    if (item.dataset) item.dataset.optIndex = String(idx);
    else item.setAttribute('data-opt-index', String(idx));

    const isSel = String(opt.value) === curVal;
    item.className = `cselect-option${isSel ? ' is-selected' : ''}`;
    item.setAttribute('aria-selected', isSel ? 'true' : 'false');

    const lbl = document.createElement('span');
    lbl.className = 'cselect-option-label';
    lbl.textContent = opt.textContent;
    item.appendChild(lbl);

    if (isSel) {
      const checkNode = createCheckIconNode();
      if (checkNode) item.appendChild(checkNode);
      selectedItemEl = item;
    }

    visibleEntries.push({
      el: item,
      opt,
      searchLower: `${opt.textContent || ''} ${opt.value || ''}`.toLowerCase()
    });
    listFrag.appendChild(item);
  }

  const searchable = visibleEntries.length >= 15;
  const maxMenuCap = searchable ? 304 : 264;
  const popFrag = document.createDocumentFragment();

  if (titleText) {
    const head = document.createElement('div');
    head.className = 'cselect-pop-head';
    head.textContent = titleText;
    popFrag.appendChild(head);
  }

  let searchInput = null;
  if (searchable) {
    const searchWrap = document.createElement('div');
    searchWrap.className = 'cselect-pop-search';
    searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'text-input cselect-search-input';
    searchInput.autocomplete = 'off';
    searchInput.autocapitalize = 'none';
    searchInput.spellcheck = false;
    searchInput.enterKeyHint = 'go';
    searchInput.placeholder = isEn ? 'Search...' : 'Cari...';
    searchInput.setAttribute('aria-label', isEn ? 'Filter options' : 'Cari pilihan');
    searchWrap.appendChild(searchInput);
    popFrag.appendChild(searchWrap);
  }

  const listWrap = document.createElement('div');
  listWrap.className = 'cselect-pop-list-wrap';
  const topFade = document.createElement('div');
  topFade.className = 'cselect-fade is-top hidden';
  const listEl = document.createElement('div');
  listEl.className = 'cselect-pop-list';
  listEl.appendChild(listFrag);
  const emptyEl = document.createElement('div');
  emptyEl.className = 'cselect-empty hidden';
  emptyEl.textContent = '—';
  listEl.appendChild(emptyEl);
  const bottomFade = document.createElement('div');
  bottomFade.className = 'cselect-fade is-bottom hidden';

  listWrap.appendChild(topFade);
  listWrap.appendChild(listEl);
  listWrap.appendChild(bottomFade);
  popFrag.appendChild(listWrap);

  const syncFades = () => {
    topFade.classList.toggle('hidden', listEl.scrollTop <= 2);
    bottomFade.classList.toggle('hidden', listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 2);
  };
  listEl.addEventListener('scroll', syncFades, { passive: true });

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      const q = String(searchInput.value || '').trim().toLowerCase();
      let shown = 0;
      for (let i = 0; i < visibleEntries.length; i += 1) {
        const match = !q || visibleEntries[i].searchLower.includes(q);
        visibleEntries[i].el.classList.toggle('hidden', !match);
        if (match) shown += 1;
      }
      emptyEl.classList.toggle('hidden', shown > 0);
      listEl.scrollTop = 0;
      syncFades();
    });
    searchInput.addEventListener('keydown', (ev) => {
      if (ev && (ev.key === 'Enter' || ev.keyCode === 13)) {
        ev.preventDefault();
        const firstMatch = listEl.querySelector('.cselect-option:not(.hidden)');
        if (firstMatch && typeof firstMatch.click === 'function') firstMatch.click();
      }
    });
  }

  if (rect) {
    const vh = window.innerHeight || 720;
    const vw = window.innerWidth || 420;
    const sideGap = 12;
    const availableWidth = Math.max(0, vw - sideGap * 2);
    const menuW = Math.min(availableWidth, Math.max(rect.width, Math.min(188, availableWidth)));
    const clampedLeft = Math.max(sideGap, Math.min(rect.left, vw - menuW - sideGap));
    pop.style.width = `${menuW}px`;
    pop.style.left = `${clampedLeft}px`;
    pop.style.maxHeight = '';

    if (typeof pop.replaceChildren === 'function') {
      pop.replaceChildren(popFrag);
    } else {
      pop.innerHTML = '';
      pop.appendChild(popFrag);
    }
    listEl.scrollTop = 0;
    pop.classList.remove('hidden', 'is-open-above', 'is-open-below');

    const bottomReserve = inModalOverlay ? 16 : 88;
    const spaceBelow = Math.max(0, vh - rect.bottom - bottomReserve);
    const spaceAbove = Math.max(0, rect.top - 16);
    const chromeH = (titleText ? 32 : 0) + (searchable ? 46 : 0);
    const charsPerLine = Math.max(12, Math.floor((menuW - 58) / 8));
    let estimatedContentHeight = 14 + chromeH;
    for (let i = 0; i < visibleEntries.length; i += 1) {
      const lineCount = Math.max(1, Math.ceil(String(visibleEntries[i].opt.textContent || '').length / charsPerLine));
      estimatedContentHeight += Math.max(40, lineCount * 19 + 18) + 4;
      if (estimatedContentHeight >= maxMenuCap) break;
    }
    const estHeight = Math.min(maxMenuCap, Math.max(Number(pop.scrollHeight) || 0, estimatedContentHeight));

    if (spaceBelow < estHeight && spaceAbove > spaceBelow) {
      const maxH = Math.max(searchable ? 124 : 84, Math.min(maxMenuCap, spaceAbove));
      pop.style.maxHeight = `${maxH}px`;
      pop.style.top = 'auto';
      pop.style.bottom = `${Math.max(12, vh - rect.top + 6)}px`;
      pop.classList.add('is-open-above');
    } else {
      const maxH = Math.max(searchable ? 124 : 84, Math.min(maxMenuCap, spaceBelow));
      pop.style.maxHeight = `${maxH}px`;
      pop.style.bottom = 'auto';
      pop.style.top = `${rect.bottom + 6}px`;
      pop.classList.add('is-open-below');
    }
  } else {
    if (typeof pop.replaceChildren === 'function') {
      pop.replaceChildren(popFrag);
    } else {
      pop.innerHTML = '';
      pop.appendChild(popFrag);
    }
    listEl.scrollTop = 0;
    pop.classList.remove('hidden');
  }

  if (selectedItemEl) {
    const itemTop = Number(selectedItemEl.offsetTop) || 0;
    const itemH = Number(selectedItemEl.offsetHeight) || 0;
    const listH = Number(listEl.clientHeight) || 0;
    listEl.scrollTop = Math.max(0, itemTop - Math.round((listH - itemH) / 2));
  }
  syncFades();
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

export function enhanceAllCustomSelects(scopeEl = document) {
  if (typeof window === 'undefined' || typeof document.createElement !== 'function') return;

  const root = scopeEl && typeof scopeEl.querySelectorAll === 'function' ? scopeEl : document;
  const isFullDoc = root === document;

  const labelsByFor = new Map();
  if (typeof root.querySelectorAll === 'function') {
    root.querySelectorAll('label[for]').forEach((lbl) => {
      const targetFor = lbl && typeof lbl.getAttribute === 'function' ? lbl.getAttribute('for') : '';
      if (!targetFor) return;
      if (!labelsByFor.has(targetFor)) labelsByFor.set(targetFor, []);
      labelsByFor.get(targetFor).push(lbl);
    });
  }

  root.querySelectorAll('select.dark-select, select:not([data-native-select])').forEach((sel) => {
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

    sel.addEventListener('change', () => syncCustomSelectTrigger(sel));
  });

  syncCustomSelectTriggers(root);

  if (!window._cselectGlobalsBound) {
    window._cselectGlobalsBound = true;
    document.addEventListener('click', (ev) => {
      const pop = document.getElementById('customSelectPopover');
      if (pop && !pop.classList.contains('hidden')) {
        const insideSelect = (pop.contains && pop.contains(ev.target))|| (activeCustomTrigger && activeCustomTrigger.contains && activeCustomTrigger.contains(ev.target));
        if (!insideSelect) closeCustomSelectPopover();
      }
      if (priorJuzPopoverCloser) {
        const pjPop = dom.priorJuzPopover || document.getElementById('priorJuzPopover');
        if (pjPop && !pjPop.classList.contains('hidden')) {
          const insidePj = (pjPop.contains && pjPop.contains(ev.target))|| (dom.priorJuzDropdownBtn && dom.priorJuzDropdownBtn.contains && dom.priorJuzDropdownBtn.contains(ev.target));
          if (!insidePj) priorJuzPopoverCloser();
        }
      }
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && (activeCustomSelect || activeCustomTrigger)) closeCustomSelectPopover();
    });
    // [PERF-SCROLL-EARLY-EXIT] Skip DOM queries during scrolling when popovers are closed.
    if (isFullDoc && dom.drawerScrollBody) {
      dom.drawerScrollBody.addEventListener('scroll', () => {
        if (activeCustomSelect || activeCustomTrigger) closeCustomSelectPopover();
        const pjPop = dom.priorJuzPopover;
        if (pjPop && !pjPop.classList.contains('hidden') && priorJuzPopoverCloser) priorJuzPopoverCloser();
      }, { passive: true });
    }
    const quranScroll = document.getElementById('quranReaderScroll');
    if (quranScroll) {
      quranScroll.addEventListener('scroll', () => {
        if (activeCustomSelect || activeCustomTrigger) closeCustomSelectPopover();
      }, { passive: true });
    }
    let lastCselectWinW = window.innerWidth || 0;
    window.addEventListener('resize', () => {
      const nextW = window.innerWidth || 0;
      if (nextW === lastCselectWinW) return;
      lastCselectWinW = nextW;
      if (activeCustomSelect || activeCustomTrigger) closeCustomSelectPopover();
      if (priorJuzPopoverCloser) {
        const pjPop = dom.priorJuzPopover;
        if (pjPop && !pjPop.classList.contains('hidden')) priorJuzPopoverCloser();
      }
    });
  }
}
