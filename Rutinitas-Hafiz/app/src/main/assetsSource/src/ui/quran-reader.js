import { QURAN_PREFS_KEY, QURAN_DEFAULT_BASMALA } from '../state/constants.js';
import { SURAHS_114, getSurahByNumber, getCumulativeAyahIndex, MUSHAF_PAGE_START_CUM, getJuzNumberForSurahAyah, getSurahAyahFromCumIndex, estimatePageForSurahAyah, getAyahsOnPage, getPageEdgeAyah } from '../data/mushaf.js';
import { quranMushafData, getMushafPageLines, ensureQuranAssetsLoaded } from '../data/mushaf-loader.js';
import { getStaticPageLineBounds, getStaticLineBoundaryAyah } from '../data/mushaf-line-map.js';
import { normalizeLang } from '../i18n/index.js';
import { store, uiState } from '../state/store.js';
import { mergeCumRanges } from '../domain/interval-math.js';
import { deriveActiveFrontier, resolveMushafLineRangeForPage, getSabaqHighlight, getSabaqCumRanges, describeCurrentSabaqUnit } from '../domain/sabaq-engine.js';
import { getCustomHifzBlockView } from '../domain/manzil-engine.js';
import { getDailyManzilStatus, getDailySabqiStatus, buildDailySchedule, getCurrentOrNextBlock } from '../domain/schedule-engine.js';
import { dom, quranReaderDom } from './dom-refs.js';
import { driveBottomNavVisual, syncBottomNavVisual } from './bottom-nav.js';
import { closeCustomSelectPopover, syncCustomSelectTriggers } from './custom-select.js';
import { closeSettingsDrawer, closePriorJuzPopover } from './settings-drawer.js';
import { closeAyahView } from './quran-ayah-view.js';


export let quranCurrentPage = 1;

export let quranCurrentRef = { surah: 1, ayah: 1 };

let quranOpenBookRef = { surah: 1, ayah: 1 };

export let quranActiveHighlight = { ranges: [], lineRanges: [], ayahCumRanges: [], spans: [], targetPage: 1, firstRef: { s: 1, a: 1 }, badge: '' };

let quranScrollTimer = null;

let quranSuppressScrollSyncUntilMs = 0;

let quranSuppressTapUntilMs = 0;

export let quranLastRenderKey = '';

export let quranLastFitWidth = 0;

let quranPickersPopulated = false;

let quranPickersPopulatedLang = null;

let lastTargetPickerKey = '';

const quranFitCache = new Map();
const quranSwipeDomCache = new Map();
let quranSwipeCacheKey = '';
let quranPrewarmTimerId = 0;
let quranPrewarmIdleId = 0;

function getQuranSwipeCacheKey() {
  const lang = (typeof window !== 'undefined' && window.__NATIVE_QURAN_TARGET__ && (window.__NATIVE_QURAN_TARGET__.lang === 'en' || window.__NATIVE_QURAN_TARGET__.lang === 'id'))
    ? window.__NATIVE_QURAN_TARGET__.lang
    : normalizeLang(store.getState() && store.getState().language);
  const hl = quranActiveHighlight || {};
  const scrollEl = quranReaderDom.scroll;
  const availW = scrollEl ? (Number(scrollEl.clientWidth) || 0) : 0;
  const availH = scrollEl ? (Number(scrollEl.clientHeight) || 0) : 0;
  const hifzKey = quranHifzState.enabled ? `1:${quranHifzState.style}:${quranHifzState.mode}` : '0';
  return `${lang}|${availW}x${availH}|${hifzKey}|${hl.badge || ''}|${JSON.stringify(hl.lineRanges || [])}|${JSON.stringify(hl.ayahCumRanges || [])}`;
}

function cancelAdjacentPrewarm() {
  if (quranPrewarmTimerId) {
    clearTimeout(quranPrewarmTimerId);
    quranPrewarmTimerId = 0;
  }
  if (quranPrewarmIdleId && typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(quranPrewarmIdleId);
    quranPrewarmIdleId = 0;
  }
}

function clearQuranSwipeDomCache() {
  cancelAdjacentPrewarm();
  quranSwipeDomCache.clear();
  quranSwipeCacheKey = '';
}

function syncQuranSwipeCacheKey() {
  const nextKey = getQuranSwipeCacheKey();
  if (nextKey !== quranSwipeCacheKey) {
    quranSwipeDomCache.clear();
    quranSwipeCacheKey = nextKey;
  }
  return nextKey;
}

function pruneQuranSwipeDomCache(centerPage) {
  for (const k of quranSwipeDomCache.keys()) {
    if (Math.abs(k - centerPage) > 1) quranSwipeDomCache.delete(k);
  }
}

function moveChildrenToFragment(el) {
  const frag = document.createDocumentFragment();
  while (el.firstChild) frag.appendChild(el.firstChild);
  return frag;
}

function applyCachedPageEntry(targetEl, entry) {
  targetEl.classList.toggle('is-opening-page', Boolean(entry.isOpeningPage));
  targetEl.classList.toggle('is-full-page', Boolean(entry.isFullPage));
  targetEl.classList.toggle('is-hifz-masked', Boolean(quranHifzState.enabled));
  targetEl.classList.toggle('is-hifz-capsule', Boolean(quranHifzState.enabled && quranHifzState.style !== 'blank'));
  targetEl.classList.toggle('is-hifz-blank', Boolean(quranHifzState.enabled && quranHifzState.style === 'blank'));
  targetEl.classList.toggle('is-hifz-blank-mode', Boolean(quranHifzState.enabled && quranHifzState.mode === 'blank'));
  if (entry.base) targetEl.style.setProperty('--quran-mushaf-base', entry.base);
  if (entry.fit) targetEl.style.setProperty('--quran-mushaf-fit', entry.fit);
  if (typeof targetEl.replaceChildren === 'function') {
    targetEl.replaceChildren(entry.frag);
  } else {
    while (targetEl.firstChild) targetEl.removeChild(targetEl.firstChild);
    targetEl.appendChild(entry.frag);
  }
}

function getStyleProp(el, name) {
  if (!el || !el.style) return '';
  if (typeof el.style.getPropertyValue === 'function') return el.style.getPropertyValue(name) || '';
  return el.style[name] || '';
}

function removeStyleProp(el, name) {
  if (!el || !el.style) return;
  if (typeof el.style.removeProperty === 'function') el.style.removeProperty(name);
  else delete el.style[name];
}

function fmtPx(val) {
  return `${Number(val.toFixed(1)) || 0}px`;
}

function stashContainerPageToCache(sourceEl, pg, ayahOrder, cacheKey) {
  if (!sourceEl || !sourceEl.firstChild || pg < 1 || pg > 604) return;
  if (!cacheKey || cacheKey !== quranSwipeCacheKey) return;
  if (Math.abs(pg - quranCurrentPage) > 1) return;
  quranSwipeDomCache.set(pg, {
    frag: moveChildrenToFragment(sourceEl),
    ayahOrder: Array.isArray(ayahOrder) ? ayahOrder : [],
    isOpeningPage: sourceEl.classList.contains('is-opening-page'),
    isFullPage: sourceEl.classList.contains('is-full-page'),
    base: getStyleProp(sourceEl, '--quran-mushaf-base'),
    fit: getStyleProp(sourceEl, '--quran-mushaf-fit'),
    cacheKey
  });
  pruneQuranSwipeDomCache(quranCurrentPage);
}

function prewarmOneAdjacentPage(targetPage) {
  if (!quranMushafData || !quranReaderDom.root || quranReaderDom.root.classList.contains('hidden')) return;
  if (quranSwipeState.mode !== 'idle') return;
  if (targetPage < 1 || targetPage > 604) return;
  const scrollEl = quranReaderDom.scroll;
  const peekEl = quranReaderDom.swipePeek;
  if (!scrollEl || !peekEl || !(Number(scrollEl.clientWidth) > 0)) return;
  const key = syncQuranSwipeCacheKey();
  if (quranSwipeDomCache.has(targetPage)) return;
  const lines = getMushafPageLines(targetPage);
  if (!lines || !lines.length) return;

  const prevHidden = peekEl.classList.contains('hidden');
  const prevVis = peekEl.style.visibility;
  const prevHeight = peekEl.style.height;
  const prevMinHeight = peekEl.style.minHeight;
  const prevOverflow = peekEl.style.overflow;
  const prevTransform = peekEl.style.transform;
  const prevBase = getStyleProp(peekEl, '--quran-mushaf-base');
  const prevFit = getStyleProp(peekEl, '--quran-mushaf-fit');

  const ayahOrder = renderMushafLinesInto(peekEl, targetPage, lines, true, true);
  peekEl.style.visibility = 'hidden';
  peekEl.style.height = '0';
  peekEl.style.minHeight = '0';
  peekEl.style.overflow = 'hidden';
  peekEl.style.transform = 'translate3d(0, 0, 0)';
  peekEl.classList.remove('hidden');

  fitQuranMushafLines(peekEl, targetPage);

  const entry = {
    frag: moveChildrenToFragment(peekEl),
    ayahOrder,
    isOpeningPage: peekEl.classList.contains('is-opening-page'),
    isFullPage: peekEl.classList.contains('is-full-page'),
    base: getStyleProp(peekEl, '--quran-mushaf-base'),
    fit: getStyleProp(peekEl, '--quran-mushaf-fit'),
    cacheKey: key
  };

  if (prevHidden) peekEl.classList.add('hidden');
  peekEl.style.visibility = prevVis;
  peekEl.style.height = prevHeight;
  peekEl.style.minHeight = prevMinHeight;
  peekEl.style.overflow = prevOverflow;
  peekEl.style.transform = prevTransform;
  if (prevBase) peekEl.style.setProperty('--quran-mushaf-base', prevBase);
  else removeStyleProp(peekEl, '--quran-mushaf-base');
  if (prevFit) peekEl.style.setProperty('--quran-mushaf-fit', prevFit);
  else removeStyleProp(peekEl, '--quran-mushaf-fit');

  quranSwipeDomCache.set(targetPage, entry);
  pruneQuranSwipeDomCache(quranCurrentPage);
}

function scheduleAdjacentPrewarm(centerPage) {
  cancelAdjacentPrewarm();
  if (!quranMushafData || !quranReaderDom.root || quranReaderDom.root.classList.contains('hidden')) return;
  const run = () => {
    quranPrewarmTimerId = 0;
    quranPrewarmIdleId = 0;
    if (quranSwipeState.mode !== 'idle' || centerPage !== quranCurrentPage) return;
    prewarmOneAdjacentPage(centerPage + 1);
    if (quranSwipeState.mode === 'idle' && centerPage === quranCurrentPage) {
      prewarmOneAdjacentPage(centerPage - 1);
    }
  };
  quranPrewarmTimerId = setTimeout(() => {
    quranPrewarmTimerId = 0;
    if (typeof requestIdleCallback === 'function') {
      quranPrewarmIdleId = requestIdleCallback(run, { timeout: 350 });
    } else {
      run();
    }
  }, 120);
}

const VALID_HIFZ_STYLES = ['capsule', 'blank'];
const VALID_HIFZ_MODES = ['two_words', 'marker_only', 'blank'];

function normalizeHifzStyle(val) {
  return VALID_HIFZ_STYLES.includes(val) ? val : 'capsule';
}

function normalizeHifzMode(val) {
  return VALID_HIFZ_MODES.includes(val) ? val : 'two_words';
}

export const quranHifzState = {
  enabled: false,
  style: 'capsule',
  mode: 'two_words',
  page: 0,
  revealedMap: new Map()
};

let quranCurrentPageAyahs = [];

export function isQuranHifzHiddenMode() {
  return Boolean(quranHifzState.enabled);
}

function getHifzBaseVisibleCount(totalWords, mode = quranHifzState.mode) {
  if (mode === 'marker_only' || mode === 'blank') return 0;
  return Math.min(totalWords, 2);
}

function getAyahEffectiveVisibleCount(entry) {
  const total = entry.words.length;
  const base = getHifzBaseVisibleCount(total, quranHifzState.mode);
  const revealed = quranHifzState.revealedMap.get(entry.key);
  if (revealed === undefined) return base;
  return Math.min(total, Math.max(base, revealed));
}

function getQuranHifzHeaderRef() {
  for (let i = 0; i < quranCurrentPageAyahs.length; i += 1) {
    const entry = quranCurrentPageAyahs[i];
    if (getAyahEffectiveVisibleCount(entry) < entry.words.length) {
      return { surah: entry.surah, ayah: entry.ayah };
    }
  }
  if (quranCurrentPageAyahs.length > 0) {
    const last = quranCurrentPageAyahs[quranCurrentPageAyahs.length - 1];
    return { surah: last.surah, ayah: last.ayah };
  }
  const edge = getPageEdgeAyah(quranCurrentPage || 1, 'end');
  return { surah: edge.s, ayah: edge.a };
}

function applyQuranHifzMaskToContainer(containerEl, ayahEntries, useRevealState) {
  if (!containerEl) return;
  const masked = Boolean(quranHifzState.enabled);
  const isBlankStyle = quranHifzState.style === 'blank';
  const isBlankMode = quranHifzState.mode === 'blank';
  containerEl.classList.toggle('is-hifz-masked', masked);
  containerEl.classList.toggle('is-hifz-capsule', masked && !isBlankStyle);
  containerEl.classList.toggle('is-hifz-blank', masked && isBlankStyle);
  containerEl.classList.toggle('is-hifz-blank-mode', masked && isBlankMode);

  if (!Array.isArray(ayahEntries)) return;
  for (let i = 0; i < ayahEntries.length; i += 1) {
    const entry = ayahEntries[i];
    const visCount = masked
      ? (useRevealState ? getAyahEffectiveVisibleCount(entry) : getHifzBaseVisibleCount(entry.words.length, quranHifzState.mode))
      : entry.words.length;
    for (let w = 0; w < entry.words.length; w += 1) {
      entry.words[w].classList.toggle('is-hifz-hidden', masked && w >= visCount);
    }
    if (entry.marker) {
      entry.marker.classList.toggle('is-hifz-marker-revealed', !masked || !isBlankMode || visCount >= entry.words.length);
    }
  }
}

export function applyQuranHifzMask() {
  applyQuranHifzMaskToContainer(quranReaderDom.ayahList, quranCurrentPageAyahs, true);
}

export function syncQuranHifzDock() {
  const readerOpen = Boolean(quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden'));
  const showHifzDock = readerOpen && quranHifzState.enabled;
  const bottomDock = dom.bottomNavDock || (dom.appBottomNav && dom.appBottomNav.parentElement) || document.querySelector('.bottom-nav-dock');
  const bottomNav = dom.appBottomNav || document.getElementById('appBottomNav');

  if (!showHifzDock && quranReaderDom.hifzDock && document.activeElement && quranReaderDom.hifzDock.contains(document.activeElement)) {
    if (readerOpen && quranReaderDom.hifzToggle && typeof quranReaderDom.hifzToggle.focus === 'function') {
      quranReaderDom.hifzToggle.focus();
    } else if (typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
  }

  if (bottomDock) {
    bottomDock.classList.toggle('hidden', showHifzDock);
    bottomDock.setAttribute('aria-hidden', showHifzDock ? 'true' : 'false');
  }
  if (bottomNav) {
    bottomNav.classList.toggle('hidden', showHifzDock);
    bottomNav.setAttribute('aria-hidden', showHifzDock ? 'true' : 'false');
  }
  if (quranReaderDom.hifzDock) {
    quranReaderDom.hifzDock.classList.toggle('hidden', !showHifzDock);
    quranReaderDom.hifzDock.setAttribute('aria-hidden', showHifzDock ? 'false' : 'true');
  }
  if (!showHifzDock) {
    closeQuranHifzModePopover();
  }
}

export function isQuranHifzModePopoverOpen() {
  return Boolean(quranReaderDom.hifzModePopover && !quranReaderDom.hifzModePopover.classList.contains('hidden'));
}

function positionQuranHifzModePopover() {
  const pop = quranReaderDom.hifzModePopover;
  const btn = quranReaderDom.hifzMode;
  if (!pop || !btn || typeof btn.getBoundingClientRect !== 'function') return;
  const rect = btn.getBoundingClientRect();
  const popW = pop.offsetWidth || 148;
  const margin = 12;
  const vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 360;
  const vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 720;
  const left = Math.max(margin, Math.min(vw - popW - margin, rect.right - popW));
  const bottom = Math.max(margin, (vh - rect.top) + 10);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.bottom = `${Math.round(bottom)}px`;
}

export function closeQuranHifzModePopover() {
  const pop = quranReaderDom.hifzModePopover;
  if (pop) {
    pop.classList.add('hidden');
    pop.setAttribute('aria-hidden', 'true');
  }
  if (quranReaderDom.hifzMode) {
    quranReaderDom.hifzMode.setAttribute('aria-expanded', 'false');
  }
}

export function openQuranHifzModePopover() {
  const pop = quranReaderDom.hifzModePopover;
  if (!pop || !quranHifzState.enabled) return false;
  syncQuranHifzUI();
  pop.classList.remove('hidden');
  pop.setAttribute('aria-hidden', 'false');
  // Restart pop-in animation cleanly on every open
  pop.classList.remove('is-open');
  void pop.offsetWidth;
  pop.classList.add('is-open');
  positionQuranHifzModePopover();
  if (quranReaderDom.hifzMode) {
    quranReaderDom.hifzMode.setAttribute('aria-expanded', 'true');
  }
  return true;
}

export function toggleQuranHifzModePopover() {
  if (isQuranHifzModePopoverOpen()) {
    closeQuranHifzModePopover();
    return false;
  }
  return openQuranHifzModePopover();
}

export function syncQuranHifzUI() {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const isHiddenMode = Boolean(quranHifzState.enabled);
  const isBlankStyle = quranHifzState.style === 'blank';
  const curMode = normalizeHifzMode(quranHifzState.mode);

  if (quranReaderDom.hifzToggle) {
    quranReaderDom.hifzToggle.setAttribute('aria-pressed', isHiddenMode ? 'true' : 'false');
    quranReaderDom.hifzToggle.setAttribute(
      'aria-label',
      isEn
        ? (isHiddenMode ? 'Exit memorization test mode' : 'Memorization test mode')
        : (isHiddenMode ? 'Keluar dari mode uji hafalan' : 'Mode uji hafalan')
    );
    quranReaderDom.hifzToggle.classList.toggle('is-active', isHiddenMode);
    const openIcon = quranReaderDom.hifzToggle.querySelector('.is-book-open');
    const closedIcon = quranReaderDom.hifzToggle.querySelector('.is-book-closed');
    if (openIcon) openIcon.classList.toggle('hidden', isHiddenMode);
    if (closedIcon) closedIcon.classList.toggle('hidden', !isHiddenMode);
  }

  if (quranReaderDom.hifzStyle) {
    quranReaderDom.hifzStyle.setAttribute('aria-pressed', isBlankStyle ? 'true' : 'false');
    quranReaderDom.hifzStyle.setAttribute(
      'aria-label',
      isEn
        ? (isBlankStyle ? 'Blank hide style (switch to capsule)' : 'Capsule hide style (switch to blank)')
        : (isBlankStyle ? 'Gaya sembunyi kosong (ganti ke kapsul)' : 'Gaya sembunyi kapsul (ganti ke kosong)')
    );
    // Both icon selectors always remain active emerald green
    quranReaderDom.hifzStyle.classList.add('is-toggle-active');
    const capsuleIcon = quranReaderDom.hifzStyle.querySelector('.is-style-capsule');
    const blankIcon = quranReaderDom.hifzStyle.querySelector('.is-style-blank');
    if (capsuleIcon) capsuleIcon.classList.toggle('hidden', isBlankStyle);
    if (blankIcon) blankIcon.classList.toggle('hidden', !isBlankStyle);
  }

  if (quranReaderDom.hifzMode) {
    const modeAria = isEn
      ? (curMode === 'blank'
        ? 'Blank mode without words or ayah marker (choose mode)'
        : curMode === 'marker_only'
          ? 'Ayah number only mode (choose mode)'
          : 'Show first two words mode (choose mode)')
      : (curMode === 'blank'
        ? 'Mode kosong tanpa kata dan nomor ayat (pilih mode)'
        : curMode === 'marker_only'
          ? 'Mode nomor ayat saja (pilih mode)'
          : 'Mode tampilkan dua kata awal (pilih mode)');
    quranReaderDom.hifzMode.setAttribute('aria-label', modeAria);
    // Both icon selectors always remain active emerald green
    quranReaderDom.hifzMode.classList.add('is-toggle-active');
    const letterEl = quranReaderDom.hifzMode.querySelector('.quran-hifz-mode-letter');
    const rosetteEl = quranReaderDom.hifzMode.querySelector('.is-mode-rosette');
    const blankModeEl = quranReaderDom.hifzMode.querySelector('.is-mode-blank');
    if (letterEl) letterEl.classList.toggle('hidden', curMode !== 'two_words');
    if (rosetteEl) rosetteEl.classList.toggle('hidden', curMode !== 'marker_only');
    if (blankModeEl) blankModeEl.classList.toggle('hidden', curMode !== 'blank');
  }

  if (quranReaderDom.hifzModePopover) {
    const opts = quranReaderDom.hifzModePopover.querySelectorAll('.quran-hifz-mode-opt');
    for (let i = 0; i < opts.length; i += 1) {
      const opt = opts[i];
      const active = opt.dataset && opt.dataset.hifzMode === curMode;
      opt.classList.toggle('is-selected', Boolean(active));
      opt.setAttribute('aria-checked', active ? 'true' : 'false');
    }
  }

  let hasAnyHiddenWord = false;
  let hasAnyExtraRevealed = false;
  if (isHiddenMode && quranMushafData) {
    for (let i = 0; i < quranCurrentPageAyahs.length; i += 1) {
      const entry = quranCurrentPageAyahs[i];
      const total = entry.words.length;
      const base = getHifzBaseVisibleCount(total, quranHifzState.mode);
      const eff = getAyahEffectiveVisibleCount(entry);
      if (eff < total) hasAnyHiddenWord = true;
      if (eff > base) hasAnyExtraRevealed = true;
    }
  }

  if (quranReaderDom.hifzNextAyah) quranReaderDom.hifzNextAyah.disabled = !isHiddenMode || !hasAnyHiddenWord;
  if (quranReaderDom.hifzRevealWord) quranReaderDom.hifzRevealWord.disabled = !isHiddenMode || !hasAnyHiddenWord;
  if (quranReaderDom.hifzPrevAyah) quranReaderDom.hifzPrevAyah.disabled = !isHiddenMode || !hasAnyExtraRevealed;

  if (quranReaderDom.ayahList) {
    const markers = quranReaderDom.ayahList.querySelectorAll('.quran-verse-marker');
    for (let i = 0; i < markers.length; i += 1) {
      markers[i].disabled = !isHiddenMode;
    }
  }

  if (quranMushafData && quranCurrentPageAyahs.length > 0) {
    const displayRef = isHiddenMode ? getQuranHifzHeaderRef() : quranOpenBookRef;
    setQuranCurrentRef(displayRef, false);
  }

  syncQuranHifzDock();
}

export function setQuranHifzHiddenMode(enabled) {
  const nextEnabled = Boolean(enabled);
  if (quranHifzState.enabled === nextEnabled) {
    syncQuranHifzUI();
    return quranHifzState.enabled;
  }
  quranHifzState.enabled = nextEnabled;
  clearQuranSwipeDomCache();
  applyQuranHifzMask();
  syncQuranHifzUI();
  return quranHifzState.enabled;
}

export function toggleQuranHifzHiddenMode() {
  return setQuranHifzHiddenMode(!quranHifzState.enabled);
}

function persistQuranPrefsWithHost() {
  saveQuranPrefs();
  try {
    if (typeof window !== 'undefined' && window.RutinitasQuranHost && typeof window.RutinitasQuranHost.saveQuranPrefs === 'function') {
      window.RutinitasQuranHost.saveQuranPrefs(JSON.stringify(quranPrefs));
    }
  } catch (_) { /* Ignore optional native host errors */ }
}

export function toggleQuranHifzStyle() {
  quranHifzState.style = quranHifzState.style === 'capsule' ? 'blank' : 'capsule';
  quranPrefs.hifzStyle = quranHifzState.style;
  persistQuranPrefsWithHost();
  clearQuranSwipeDomCache();
  applyQuranHifzMask();
  syncQuranHifzUI();
  return quranHifzState.style;
}

export function setQuranHifzMode(mode) {
  const nextMode = normalizeHifzMode(mode);
  quranHifzState.mode = nextMode;
  quranPrefs.hifzMode = nextMode;
  persistQuranPrefsWithHost();
  closeQuranHifzModePopover();
  clearQuranSwipeDomCache();
  applyQuranHifzMask();
  syncQuranHifzUI();
  return quranHifzState.mode;
}

export function toggleQuranHifzMode() {
  const idx = VALID_HIFZ_MODES.indexOf(normalizeHifzMode(quranHifzState.mode));
  const nextMode = VALID_HIFZ_MODES[(idx + 1) % VALID_HIFZ_MODES.length];
  return setQuranHifzMode(nextMode);
}

export function revealNextQuranHifzWord() {
  if (!quranHifzState.enabled || !quranMushafData) return false;
  for (let i = 0; i < quranCurrentPageAyahs.length; i += 1) {
    const entry = quranCurrentPageAyahs[i];
    const total = entry.words.length;
    const eff = getAyahEffectiveVisibleCount(entry);
    if (eff < total) {
      quranHifzState.revealedMap.set(entry.key, eff + 1);
      applyQuranHifzMask();
      syncQuranHifzUI();
      return true;
    }
  }
  return false;
}

export function revealNextQuranHifzAyah() {
  if (!quranHifzState.enabled || !quranMushafData) return false;
  for (let i = 0; i < quranCurrentPageAyahs.length; i += 1) {
    const entry = quranCurrentPageAyahs[i];
    const total = entry.words.length;
    const eff = getAyahEffectiveVisibleCount(entry);
    if (eff < total) {
      quranHifzState.revealedMap.set(entry.key, total);
      applyQuranHifzMask();
      syncQuranHifzUI();
      return true;
    }
  }
  return false;
}

export function rewindPrevQuranHifzAyah() {
  if (!quranHifzState.enabled || !quranMushafData) return false;
  for (let i = quranCurrentPageAyahs.length - 1; i >= 0; i -= 1) {
    const entry = quranCurrentPageAyahs[i];
    const base = getHifzBaseVisibleCount(entry.words.length, quranHifzState.mode);
    const eff = getAyahEffectiveVisibleCount(entry);
    if (eff > base) {
      quranHifzState.revealedMap.delete(entry.key);
      applyQuranHifzMask();
      syncQuranHifzUI();
      return true;
    }
  }
  return false;
}

export function revealUpToQuranHifzWord(surahNum, ayahNum, wordIdx) {
  if (!quranHifzState.enabled || !quranMushafData) return false;
  if (Date.now() < quranSuppressTapUntilMs) return false;
  const targetKey = `${Number(surahNum)}:${Number(ayahNum)}`;
  const targetIdx = quranCurrentPageAyahs.findIndex((entry) => entry.key === targetKey);
  if (targetIdx < 0) return false;

  const wIdx = Math.max(0, Math.floor(Number(wordIdx) || 0));
  for (let i = 0; i < quranCurrentPageAyahs.length; i += 1) {
    const entry = quranCurrentPageAyahs[i];
    if (i < targetIdx) {
      quranHifzState.revealedMap.set(entry.key, entry.words.length);
    } else if (i === targetIdx) {
      const base = getHifzBaseVisibleCount(entry.words.length, quranHifzState.mode);
      const targetCount = Math.min(entry.words.length, wIdx + 1);
      if (targetCount > base) quranHifzState.revealedMap.set(entry.key, targetCount);
      else quranHifzState.revealedMap.delete(entry.key);
    } else {
      quranHifzState.revealedMap.delete(entry.key);
    }
  }
  applyQuranHifzMask();
  syncQuranHifzUI();
  return true;
}

export function revealUpToQuranHifzMarker(surahNum, ayahNum) {
  if (!quranHifzState.enabled || !quranMushafData) return false;
  if (Date.now() < quranSuppressTapUntilMs) return false;
  const sNum = Number(surahNum);
  const aNum = Number(ayahNum);
  const targetKey = `${sNum}:${aNum}`;
  let targetIdx = quranCurrentPageAyahs.findIndex((entry) => entry.key === targetKey);
  if (targetIdx < 0 && quranCurrentPageAyahs.length > 0) {
    const markerCum = getCumulativeAyahIndex(sNum, aNum);
    targetIdx = -1;
    for (let i = 0; i < quranCurrentPageAyahs.length; i += 1) {
      const eCum = getCumulativeAyahIndex(quranCurrentPageAyahs[i].surah, quranCurrentPageAyahs[i].ayah);
      if (eCum <= markerCum) targetIdx = i;
      else break;
    }
  }
  for (let i = 0; i < quranCurrentPageAyahs.length; i += 1) {
    const entry = quranCurrentPageAyahs[i];
    if (i <= targetIdx) {
      quranHifzState.revealedMap.set(entry.key, entry.words.length);
    } else {
      quranHifzState.revealedMap.delete(entry.key);
    }
  }
  applyQuranHifzMask();
  syncQuranHifzUI();
  return true;
}

export function invalidateQuranFitCache() {
  quranFitCache.clear();
  clearQuranSwipeDomCache();
}

export function ensureQuranPickersPopulated(langOverride = null) {
  const lang = normalizeLang(langOverride || (store.getState() && store.getState().language));
  const pgShort = lang === 'en' ? 'Pg.' : 'Hal.';
  if (quranPickersPopulated && quranPickersPopulatedLang === lang) return;
  const pagePicker = quranReaderDom.pagePicker;
  const surahPicker = quranReaderDom.surahPicker;
  if (pagePicker) {
    if (pagePicker.options.length === 0) {
      const frag = document.createDocumentFragment();
      for (let pg = 1; pg <= 604; pg += 1) {
        const edge = getPageEdgeAyah(pg, 'start');
        const option = document.createElement('option');
        option.value = String(pg);
        option.textContent = `${pgShort} ${pg} · ${getSurahByNumber(edge.s).name} ${edge.s}:${edge.a}`;
        frag.appendChild(option);
      }
      pagePicker.appendChild(frag);
    } else if (quranPickersPopulatedLang !== lang) {
      const opts = pagePicker.options;
      for (let pg = 1; pg <= 604 && pg - 1 < opts.length; pg += 1) {
        const edge = getPageEdgeAyah(pg, 'start');
        opts[pg - 1].textContent = `${pgShort} ${pg} · ${getSurahByNumber(edge.s).name} ${edge.s}:${edge.a}`;
      }
    }
  }
  if (surahPicker && surahPicker.options.length === 0) {
    const frag = document.createDocumentFragment();
    SURAHS_114.forEach((surah) => {
      const option = document.createElement('option');
      option.value = String(surah.n);
      option.textContent = `${surah.n}. ${surah.name}`;
      frag.appendChild(option);
    });
    surahPicker.appendChild(frag);
  }
  quranPickersPopulated = Boolean(
    (!pagePicker || pagePicker.options.length > 0)
    && (!surahPicker || surahPicker.options.length > 0)
  );
  if (quranPickersPopulated) quranPickersPopulatedLang = lang;
  if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')
      && typeof syncCustomSelectTriggers === 'function') {
    syncCustomSelectTriggers(quranReaderDom.searchModal || document);
  }
}

function setQuranLoadProgressVisible(visible) {
  if (!quranReaderDom.loadProgress) return;
  quranReaderDom.loadProgress.classList.toggle('hidden', !visible);
  quranReaderDom.loadProgress.setAttribute('aria-hidden', visible ? 'false' : 'true');
}

// [FIX-NAVBAR-SPAN-RELOAD] Simpan span terakhir yang dibuka dari Beranda hanya di memori sesi (bukan localStorage).
// Kursor span di Beranda selalu reset ke 0 saat reload/cold boot; jika disimpan di localStorage,
// reload setelah membaca halaman lanjutan atau perpindahan target akan salah memicu loncatan ke span 0 dan menimpa lastTargetPage.
export let quranLastOpenedHomeSpanKey = '';

export const quranPrefs = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(QURAN_PREFS_KEY) || '{}');
    const lastRead = saved && saved.lastRead ? saved.lastRead : {};
    const lastTargetPage = Number(saved && saved.lastTargetPage);
    const rawTargetRef = saved && saved.lastTargetRef;
    const lastTargetRef = (rawTargetRef && Number(rawTargetRef.surah) >= 1 && Number(rawTargetRef.ayah) >= 1)
      ? { surah: Number(rawTargetRef.surah), ayah: Number(rawTargetRef.ayah) }
      : null;
    return {
      lastRead: { surah: Number(lastRead.surah) || 1, ayah: Number(lastRead.ayah) || 1 },
      lastTargetPage: (Number.isInteger(lastTargetPage) && lastTargetPage >= 1 && lastTargetPage <= 604) ? lastTargetPage : 0,
      lastTargetRef,
      lastTargetKey: typeof (saved && saved.lastTargetKey) === 'string' ? saved.lastTargetKey : '',
      hifzStyle: normalizeHifzStyle(saved && saved.hifzStyle),
      hifzMode: normalizeHifzMode(saved && saved.hifzMode)
    };
  } catch (_) {
    return {
      lastRead: { surah: 1, ayah: 1 },
      lastTargetPage: 0,
      lastTargetRef: null,
      lastTargetKey: '',
      hifzStyle: 'capsule',
      hifzMode: 'two_words'
    };
  }
})();

// Hydrate initial Hifz reader preferences once on boot (zero cost during swipe/render).
quranHifzState.style = normalizeHifzStyle(quranPrefs.hifzStyle);
quranHifzState.mode = normalizeHifzMode(quranPrefs.hifzMode);

export function saveQuranPrefs() {
  try { localStorage.setItem(QURAN_PREFS_KEY, JSON.stringify(quranPrefs)); } catch (_) { /* Private mode may disable storage. */ }
}

export function replaceQuranPrefs(rawPrefs) {
  const src = (rawPrefs && typeof rawPrefs === 'object' && !Array.isArray(rawPrefs)) ? rawPrefs : {};
  const lastRead = (src.lastRead && typeof src.lastRead === 'object') ? src.lastRead : {};
  const surah = Number(lastRead.surah);
  const ayah = Number(lastRead.ayah);
  quranPrefs.lastRead = {
    surah: (Number.isInteger(surah) && surah >= 1 && surah <= 114) ? surah : 1,
    ayah: (Number.isInteger(ayah) && ayah >= 1) ? ayah : 1
  };
  const lastTargetPage = Number(src.lastTargetPage);
  quranPrefs.lastTargetPage = (Number.isInteger(lastTargetPage) && lastTargetPage >= 1 && lastTargetPage <= 604) ? lastTargetPage : 0;
  const rawTargetRef = src.lastTargetRef;
  quranPrefs.lastTargetRef = (rawTargetRef && Number.isInteger(Number(rawTargetRef.surah)) && Number(rawTargetRef.surah) >= 1
    && Number.isInteger(Number(rawTargetRef.ayah)) && Number(rawTargetRef.ayah) >= 1)
    ? { surah: Number(rawTargetRef.surah), ayah: Number(rawTargetRef.ayah) }
    : null;
  quranPrefs.lastTargetKey = typeof src.lastTargetKey === 'string' ? src.lastTargetKey : '';
  quranPrefs.hifzStyle = normalizeHifzStyle(src.hifzStyle);
  quranPrefs.hifzMode = normalizeHifzMode(src.hifzMode);
  quranHifzState.style = quranPrefs.hifzStyle;
  quranHifzState.mode = quranPrefs.hifzMode;
  saveQuranPrefs();
  if (quranReaderDom.ayahList) {
    clearQuranSwipeDomCache();
    applyQuranHifzMask();
    syncQuranHifzUI();
  }
}

export function isCumInRanges(cum, ranges) {
  if (!Array.isArray(ranges) || !ranges.length) return false;
  for (let i = 0; i < ranges.length; i += 1) {
    if (cum >= ranges[i].startCum && cum <= ranges[i].endCum) return true;
  }
  return false;
}

export function getActiveLineSetForPage(pg, lines, lineRanges) {
  const activeSet = new Set();
  if (!Array.isArray(lineRanges) || !lineRanges.length) return activeSet;
  for (let i = 0; i < lineRanges.length; i += 1) {
    const r = lineRanges[i];
    if (!r || Number(r.page) !== pg) continue;
    const resolved = resolveMushafLineRangeForPage(pg, r.startLine, r.endLine);
    for (let ln = resolved.startActual; ln <= resolved.endActual; ln += 1) activeSet.add(ln);
  }
  return activeSet;
}

export function getActiveQuranHifzTarget(now = new Date(), state = store.getState()) {
  const lang = normalizeLang(state && state.language);
  const isEn = lang === 'en';
  const pgShort = isEn ? 'Pg.' : 'Hal.';
  const schedule = buildDailySchedule(state, now);
  const selection = getCurrentOrNextBlock(state, now, schedule);
  const block = selection.block;
  const activeHifz = selection.tomorrowSchedule
    ? selection.tomorrowSchedule.hifz
    : (selection.previewSchedule ? selection.previewSchedule.hifz : schedule.hifz);
  const isSleepLock = block && block.id === 'sleep_block';
  const isActiveNow = selection.status === 'ACTIVE' && !isSleepLock;

  // [FIX-MULTI-SPAN-PICKER] Gabungkan lineRanges berurutan dan ayahCumRanges terpisah menjadi daftar rentang
  // target terurut agar pengguna dapat melompat langsung ke rentang ke-1, ke-2, ke-3, dst lewat dropdown.
  const buildTargetSpans = (lineRanges, ayahCumRanges, ranges) => {
    const mergedLineSpans = [];
    for (let i = 0; i < lineRanges.length; i += 1) {
      const r = lineRanges[i];
      if (!r) continue;
      const pg = Math.max(1, Math.min(604, Math.round(Number(r.page) || 1)));
      const sLn = Math.max(1, Math.min(15, Math.round(Number(r.startLine) || 1)));
      const eLn = Math.max(sLn, Math.min(15, Math.round(Number(r.endLine) || 15)));
      const prev = mergedLineSpans[mergedLineSpans.length - 1];
      const prevTotal = prev ? getStaticPageLineBounds(prev.endPage).totalLines : 15;
      const curBounds = getStaticPageLineBounds(pg);
      if (prev && ((pg === prev.endPage && sLn <= prev.endLine + 1) || (pg === prev.endPage + 1 && prev.endLine >= prevTotal && sLn <= curBounds.firstAyahLine))) {
        if (pg === prev.endPage) prev.endLine = Math.max(prev.endLine, eLn);
        else { prev.endPage = pg; prev.endLine = eLn; }
      } else {
        mergedLineSpans.push({ startPage: pg, startLine: sLn, endPage: pg, endLine: eLn });
      }
    }

    const spans = [];
    mergedLineSpans.forEach((sp) => {
      const sRef = getStaticLineBoundaryAyah(sp.startPage, sp.startLine, true) || getPageEdgeAyah(sp.startPage, 'start');
      const sName = getSurahByNumber(sRef.s).name;
      const startCum = getCumulativeAyahIndex(sRef.s, sRef.a);
      const startPgBounds = getStaticPageLineBounds(sp.startPage);
      const endPgTotal = getStaticPageLineBounds(sp.endPage).totalLines;
      let pagePart;
      if (sp.startPage === sp.endPage) {
        const lineWord = isEn ? (sp.startLine === sp.endLine ? 'Line' : 'Lines') : 'Baris';
        pagePart = (sp.startLine <= startPgBounds.firstAyahLine && sp.endLine >= endPgTotal)
          ? `${pgShort} ${sp.startPage}`
          : `${pgShort} ${sp.startPage} (${lineWord} ${sp.startLine}–${sp.endLine})`;
      } else {
        const lnAbr = isEn ? 'L.' : 'B.';
        const p1Tail = sp.startLine > startPgBounds.firstAyahLine ? ` ${lnAbr}${sp.startLine}` : '';
        const p2Tail = sp.endLine < endPgTotal ? ` ${lnAbr}${sp.endLine}` : '';
        pagePart = `${pgShort} ${sp.startPage}${p1Tail}–${sp.endPage}${p2Tail}`;
      }
      spans.push({
        page: sp.startPage,
        ref: { surah: sRef.s, ayah: sRef.a },
        startCum,
        label: `${pagePart} · ${sName} ${sRef.s}:${sRef.a}`
      });
    });

    ayahCumRanges.forEach((r) => {
      const sRef = getSurahAyahFromCumIndex(r.startCum);
      const eRef = getSurahAyahFromCumIndex(r.endCum);
      const sPage = estimatePageForSurahAyah(sRef.s, sRef.a);
      const ePage = estimatePageForSurahAyah(eRef.s, eRef.a);
      const sName = getSurahByNumber(sRef.s).name;
      const eName = getSurahByNumber(eRef.s).name;
      const ayText = sRef.s === eRef.s
        ? (sRef.a === eRef.a ? `${sName} ${sRef.s}:${sRef.a}` : `${sName} ${sRef.s}:${sRef.a}–${eRef.a}`)
        : `${sName} ${sRef.s}:${sRef.a} → ${eName} ${eRef.s}:${eRef.a}`;
      const pgText = sPage === ePage ? `${pgShort} ${sPage}` : `${pgShort} ${sPage}–${ePage}`;
      spans.push({
        page: sPage,
        ref: { surah: sRef.s, ayah: sRef.a },
        startCum: r.startCum,
        label: `${pgText} · ${ayText}`
      });
    });

    if (spans.length === 0 && Array.isArray(ranges) && ranges.length > 0) {
      ranges.forEach((r) => {
        const sRef = getSurahAyahFromCumIndex(r.startCum);
        const sPage = estimatePageForSurahAyah(sRef.s, sRef.a);
        const sName = getSurahByNumber(sRef.s).name;
        spans.push({
          page: sPage,
          ref: { surah: sRef.s, ayah: sRef.a },
          startCum: r.startCum,
          label: `${pgShort} ${sPage} · ${sName} ${sRef.s}:${sRef.a}`
        });
      });
    }

    spans.sort((a, b) => a.page - b.page || a.startCum - b.startCum);
    return spans.map((sp, idx) => ({
      ...sp,
      label: spans.length > 1 ? `${idx + 1}. ${sp.label}` : sp.label
    }));
  };

  const buildTarget = (obj, badge, sourceKey = '') => {
    if (!obj) return null;
    const ranges = Array.isArray(obj.cumRanges) ? obj.cumRanges : [];
    const rawLineRanges = Array.isArray(obj.lineRanges) ? obj.lineRanges : [];
    const lineRanges = rawLineRanges.slice().sort((a, b) => a.page - b.page || a.startLine - b.startLine || a.endLine - b.endLine);
    const ayahCumRanges = Array.isArray(obj.ayahCumRanges) ? obj.ayahCumRanges : [];
    if (!ranges.length && !lineRanges.length && !ayahCumRanges.length) return null;

    let lineCandidate = null;
    if (lineRanges.length) {
      const lp = Math.max(1, Math.min(604, Number(lineRanges[0].page) || 1));
      const lRef = getStaticLineBoundaryAyah(lp, lineRanges[0].startLine || 1, true) || getPageEdgeAyah(lp, 'start');
      lineCandidate = { page: lp, cum: getCumulativeAyahIndex(lRef.s, lRef.a), ref: lRef };
    }

    let ayahCandidate = null;
    if (ayahCumRanges.length) {
      const aRef = getSurahAyahFromCumIndex(ayahCumRanges[0].startCum);
      const ap = estimatePageForSurahAyah(aRef.s, aRef.a);
      ayahCandidate = { page: ap, cum: ayahCumRanges[0].startCum, ref: aRef };
    }

    let picked = lineCandidate || ayahCandidate;
    if (lineCandidate && ayahCandidate) {
      if (ayahCandidate.page < lineCandidate.page|| (ayahCandidate.page === lineCandidate.page && ayahCandidate.cum < lineCandidate.cum)) {
        picked = ayahCandidate;
      }
    }

    let targetPage = picked ? picked.page : 1;
    let firstRef = picked ? picked.ref : null;
    if (!picked && ranges.length) {
      firstRef = getSurahAyahFromCumIndex(ranges[0].startCum);
      targetPage = estimatePageForSurahAyah(firstRef.s, firstRef.a);
    }
    if (!firstRef) firstRef = getPageEdgeAyah(targetPage, 'start');
    const spans = buildTargetSpans(lineRanges, ayahCumRanges, ranges);
    return {
      ranges,
      lineRanges,
      ayahCumRanges,
      spans,
      otherSpans: [],
      targetPage,
      firstRef,
      badge,
      sourceKey
    };
  };

  // [FIX-TARGET-PICKER-ALL-TODAY] Sertakan semua target hari ini lainnya (status Tidak disorot) di targetPicker
  // agar pengguna dapat melompat ke Manzil, Manzil Maghrib, Sabqi, atau Sabaq kapan saja tanpa mengubah sorotan aktif.
  const attachOtherTodayTargets = (result, hifzCtx) => {
    if (!result) return result;
    if (!state || !state.hifzEnabled || !hifzCtx || hifzCtx.isReadingOnly) {
      result.otherSpans = [];
      return result;
    }
    const activeKey = result.sourceKey || '';
    const hasMaghrib = Boolean(hifzCtx.maghribPart);
    const candidates = [];
    if (hifzCtx.steps && hifzCtx.steps[0]) {
      candidates.push({
        key: 'manzil',
        badge: hasMaghrib ? (isEn ? 'Fajr Manzil' : 'Manzil Subuh') : 'Manzil',
        obj: hifzCtx.steps[0]
      });
    }
    if (hifzCtx.maghribPart) {
      candidates.push({
        key: 'manzil_maghrib',
        badge: isEn ? 'Maghrib Manzil' : 'Manzil Maghrib',
        obj: hifzCtx.maghribPart
      });
    }
    if (hifzCtx.steps && hifzCtx.steps[1]) {
      candidates.push({ key: 'sabqi', badge: 'Sabqi', obj: hifzCtx.steps[1] });
    }
    if (hifzCtx.steps && hifzCtx.steps.length >= 3 && hifzCtx.steps[2]) {
      const isAudit = Boolean(hifzCtx.steps[2].isSundayAudit);
      if (!isAudit) {
        candidates.push({ key: 'sabaq', badge: 'Sabaq', obj: hifzCtx.steps[2] });
      }
    }
    const otherSpans = [];
    candidates.forEach((cand) => {
      if (cand.key === activeKey) return;
      if (activeKey === 'manzil_all' && (cand.key === 'manzil' || cand.key === 'manzil_maghrib')) return;
      if (activeKey === 'audit_sabqi' && cand.key === 'sabqi') return;
      const built = buildTarget(cand.obj, cand.badge, cand.key);
      if (!built || !Array.isArray(built.spans) || !built.spans.length) return;
      built.spans.forEach((sp) => {
        otherSpans.push({
          page: sp.page,
          ref: sp.ref,
          startCum: sp.startCum,
          label: sp.label,
          badge: cand.badge,
          sourceKey: cand.key
        });
      });
    });
    result.otherSpans = otherSpans;
    result.blockId = block ? block.id : '';
    result.status = selection.status;
    return result;
  };

  const readBadge = isEn ? 'Reading Target' : 'Target Bacaan';
  const magManzilBadge = isEn ? 'Maghrib Manzil' : 'Manzil Maghrib';
  const auditSabqiBadge = isEn ? 'Sabqi Audit' : 'Audit Sabqi';

  if (!state || !state.hifzEnabled) {
    const sabaqNorm = deriveActiveFrontier(state);
    const sabaqHl = getSabaqHighlight(sabaqNorm);
    const sabaqCum = getSabaqCumRanges(sabaqNorm);
    const resRead = buildTarget({ cumRanges: sabaqCum, lineRanges: sabaqHl.lineRanges, ayahCumRanges: sabaqHl.ayahCumRanges }, readBadge, 'reading');
    if (resRead) {
      resRead.blockId = block ? block.id : '';
      resRead.status = selection.status;
      return resRead;
    }
    const approxPg = Math.max(1, Math.min(604, Number(describeCurrentSabaqUnit(sabaqNorm, lang).approxPage) || 1));
    return {
      ranges: [],
      lineRanges: [],
      ayahCumRanges: [],
      spans: [],
      otherSpans: [],
      targetPage: approxPg,
      firstRef: getPageEdgeAyah(approxPg, 'start'),
      badge: readBadge,
      sourceKey: 'reading',
      blockId: block ? block.id : '',
      status: selection.status
    };
  }

  if (block && (block.isPrimaryHifz || (isSleepLock && activeHifz))) {
    const idx = isActiveNow
      ? Math.min(state.primarySubStep, activeHifz.totalSteps - 1)
      : (uiState.previewSubStep % activeHifz.totalSteps);
    const stepObj = activeHifz.steps[idx];
    const isAuditStep = Boolean(idx === 2 && stepObj && stepObj.isSundayAudit);
    const names = [
      'Manzil',
      'Sabqi',
      isAuditStep ? auditSabqiBadge : 'Sabaq'
    ];
    const keys = ['manzil', 'sabqi', isAuditStep ? 'audit_sabqi' : 'sabaq'];
    const fallbackName = isEn ? 'Hifz' : 'Hafalan';
    const res = buildTarget(stepObj, names[idx] || fallbackName, keys[idx] || 'manzil');
    if (res) return attachOtherTodayTargets(res, activeHifz);
    const sabaqNorm = deriveActiveFrontier(state);
    const fbPage = idx === 2 ? describeCurrentSabaqUnit(sabaqNorm, lang).approxPage : sabaqNorm.currentPage;
    const clampedFb = Math.max(1, Math.min(604, Number(fbPage) || 1));
    // [FIX-READER-SABAQ-DONE-BADGE] Bedakan Langkah 3 yang sudah tuntas ('Sabaq (selesai)') dari Manzil/Sabqi yang kosong.
    return attachOtherTodayTargets({
      ranges: [],
      lineRanges: [],
      ayahCumRanges: [],
      spans: [],
      otherSpans: [],
      targetPage: clampedFb,
      firstRef: getPageEdgeAyah(clampedFb, 'start'),
      badge: (idx === 2 && !isAuditStep && (sabaqNorm.sabaqCompleted || sabaqNorm.targetCompleted))
        ? `${names[idx]} (${isEn ? 'completed' : 'selesai'})`
        : `${names[idx] || fallbackName} (${isEn ? 'empty' : 'kosong'})`,
      sourceKey: keys[idx] || 'manzil'
    }, activeHifz);
  }

  if (block && (block.id === 'lv_maghrib_manzil' || block.id === 'hv_maghrib_manzil') && activeHifz.maghribPart) {
    const res = buildTarget(activeHifz.maghribPart, magManzilBadge, 'manzil_maghrib');
    if (res) return attachOtherTodayTargets(res, activeHifz);
  }

  const buildCombinedManzilTarget = (hifzCtx) => {
    if (!hifzCtx || !hifzCtx.steps || !hifzCtx.steps[0]) return null;
    const dawnObj = hifzCtx.steps[0];
    const magObj = hifzCtx.maghribPart || null;
    if (!magObj) return buildTarget(dawnObj, 'Manzil', 'manzil');
    const combinedObj = {
      cumRanges: mergeCumRanges([...(dawnObj.cumRanges || []), ...(magObj.cumRanges || [])]),
      lineRanges: [...(dawnObj.lineRanges || []), ...(magObj.lineRanges || [])],
      ayahCumRanges: mergeCumRanges([...(dawnObj.ayahCumRanges || []), ...(magObj.ayahCumRanges || [])])
    };
    const res = buildTarget(combinedObj, 'Manzil', 'manzil_all');
    if (!res) return null;
    // Pertahankan urutan rentang terpisah (Subuh lalu Maghrib) agar selaras dengan kartu Beranda.
    const explicitSpans = [...(dawnObj.spans || []), ...(magObj.spans || [])].map((sp, idx, arr) => ({
      page: sp.startPage || 1,
      ref: sp.startRef || getPageEdgeAyah(sp.startPage || 1, 'start'),
      startCum: sp.startRef ? getCumulativeAyahIndex(sp.startRef.surah, sp.startRef.ayah) : 0,
      label: `${arr.length > 1 ? `${idx + 1}. ` : ''}${sp.startText} → ${sp.finishText}`
    }));
    if (explicitSpans.length) res.spans = explicitSpans;
    return res;
  };

  if (block && block.includeHifzTarget) {
    const isTomPreview = Boolean(selection.tomorrowSchedule || selection.previewSchedule);
    const customView = getCustomHifzBlockView(state, activeHifz, block, isTomPreview);
    if (customView && customView.parts.length > 0) {
      const safeIdx = Math.max(0, Math.min(customView.parts.length - 1, uiState.customHifzPartIndex));
      const activePart = customView.parts[safeIdx];
      if (activePart && activePart.kind === 'manzil') {
        const resMan = buildCombinedManzilTarget(activeHifz);
        if (resMan) return attachOtherTodayTargets(resMan, activeHifz);
      } else if (activePart && activePart.kind === 'sabqi') {
        const resSab = buildTarget(activeHifz.steps[1], 'Sabqi', 'sabqi');
        if (resSab) return attachOtherTodayTargets(resSab, activeHifz);
      }
    }
    if (!state.sabaqFrozen && activeHifz.steps.length >= 3) {
      const isAudit = Boolean(activeHifz.steps[2].isSundayAudit);
      const resSabaq = buildTarget(activeHifz.steps[2], isAudit ? auditSabqiBadge : 'Sabaq', isAudit ? 'audit_sabqi' : 'sabaq');
      if (resSabaq) return attachOtherTodayTargets(resSabaq, activeHifz);
    }
    const resSabqi = buildTarget(activeHifz.steps[1], 'Sabqi', 'sabqi');
    if (resSabqi) return attachOtherTodayTargets(resSabqi, activeHifz);
    const resManzil = buildTarget(activeHifz.steps[0], 'Manzil', 'manzil');
    if (resManzil) return attachOtherTodayTargets(resManzil, activeHifz);
  }

  if (block && block.id === 'presleep_gate' && isActiveNow) {
    const curGateSabaq = deriveActiveFrontier(state);
    const curGateDesc = describeCurrentSabaqUnit(curGateSabaq, lang);
    const sunAuditGate = now.getDay() === 0 && !curGateSabaq.sundayNewSabaq;
    const mGateStatus = getDailyManzilStatus(state, now);
    const sGateStatus = getDailySabqiStatus(state);
    const sabaqStoppedAtGate = Boolean(mGateStatus.manzilNotPassed || sGateStatus.sabqiNotPassed || state.sabaqFrozen);
    if (!sabaqStoppedAtGate && !curGateDesc.isCompleted && schedule.hifz.steps.length >= 3) {
      const gateBadge = sunAuditGate ? auditSabqiBadge : 'Sabaq';
      const gateKey = sunAuditGate ? 'audit_sabqi' : 'sabaq';
      const resGate = buildTarget(schedule.hifz.steps[2], gateBadge, gateKey);
      if (resGate) return attachOtherTodayTargets(resGate, schedule.hifz);
    }
  }

  const sabaqNormDay = deriveActiveFrontier(state);
  const sunAuditDay = now.getDay() === 0 && !sabaqNormDay.sundayNewSabaq;
  if (!state.sabaqFrozen && !sunAuditDay && schedule.hifz.steps.length >= 3) {
    const resSabaqDefault = buildTarget(schedule.hifz.steps[2], 'Sabaq', 'sabaq');
    if (resSabaqDefault) return attachOtherTodayTargets(resSabaqDefault, schedule.hifz);
  }

  const completed = new Set(state.completedBlocksToday || []);
  if (!completed.has('primary_hifz')) {
    const idx = Math.min(state.primarySubStep, schedule.hifz.totalSteps - 1);
    const isAuditStep = Boolean(idx === 2 && schedule.hifz.steps[idx] && schedule.hifz.steps[idx].isSundayAudit);
    const names = ['Manzil', 'Sabqi', isAuditStep ? auditSabqiBadge : 'Sabaq'];
    const keys = ['manzil', 'sabqi', isAuditStep ? 'audit_sabqi' : 'sabaq'];
    const res = buildTarget(schedule.hifz.steps[idx], names[idx] || (isEn ? 'Hifz' : 'Hafalan'), keys[idx] || 'manzil');
    if (res) return attachOtherTodayTargets(res, schedule.hifz);
  }
  if (schedule.hifz.maghribPart && !completed.has('lv_maghrib_manzil') && !completed.has('hv_maghrib_manzil')) {
    const resMag = buildTarget(schedule.hifz.maghribPart, magManzilBadge, 'manzil_maghrib');
    if (resMag) return attachOtherTodayTargets(resMag, schedule.hifz);
  }
  const resSabqi = buildTarget(schedule.hifz.steps[1], 'Sabqi', 'sabqi');
  if (resSabqi) return attachOtherTodayTargets(resSabqi, schedule.hifz);
  const resManzil = buildTarget(schedule.hifz.steps[0], 'Manzil', 'manzil');
  if (resManzil) return attachOtherTodayTargets(resManzil, schedule.hifz);

  const fallbackPg = Math.max(1, Math.min(604, Number(sabaqNormDay.currentPage) || 1));
  return attachOtherTodayTargets({
    ranges: [],
    lineRanges: [],
    ayahCumRanges: [],
    spans: [],
    otherSpans: [],
    targetPage: fallbackPg,
    firstRef: getPageEdgeAyah(fallbackPg, 'start'),
    badge: '',
    sourceKey: ''
  }, schedule.hifz);
}

export function getQuranTargetFingerprint(hl) {
  if (!hl) return '';
  return JSON.stringify([
    hl.badge || '',
    hl.lineRanges || [],
    hl.ayahCumRanges || [],
    hl.targetPage || 1
  ]);
}

// [FIX-TARGET-ONLY-RESUME] Memeriksa apakah halaman atau ayat berada di dalam sorotan target aktif,
// sehingga halaman di luar target tidak pernah menimpa posisi target terakhir yang dilihat.
export function isPageInTargetHighlight(page, hl) {
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 0)));
  if (!pg || !hl) return false;
  if (Array.isArray(hl.lineRanges) && hl.lineRanges.some((r) => Number(r && r.page) === pg)) return true;
  const pageCumStart = MUSHAF_PAGE_START_CUM[pg];
  const pageCumEnd = MUSHAF_PAGE_START_CUM[pg + 1];
  if (Array.isArray(hl.ayahCumRanges) && hl.ayahCumRanges.some(
    (r) => r && r.startCum < pageCumEnd && r.endCum >= pageCumStart
  )) return true;
  if (Array.isArray(hl.ranges) && hl.ranges.some(
    (r) => r && r.startCum < pageCumEnd && r.endCum >= pageCumStart
  )) return true;
  return false;
}

export function isRefInTargetHighlight(surahNum, ayahNum, page, hl) {
  const sNum = Number(surahNum) || 0;
  const aNum = Number(ayahNum) || 0;
  const pg = Number(page) || 0;
  if (!sNum || !aNum || !pg || !hl) return false;
  const cum = getCumulativeAyahIndex(sNum, aNum);
  if (Array.isArray(hl.ayahCumRanges) && isCumInRanges(cum, hl.ayahCumRanges)) return true;
  if (Array.isArray(hl.lineRanges)) {
    const pgLines = hl.lineRanges.filter((r) => Number(r && r.page) === pg);
    if (pgLines.length > 0) {
      const lines = getMushafPageLines(pg);
      if (lines) {
        const activeSet = getActiveLineSetForPage(pg, lines, hl.lineRanges);
        const sorted = lines.slice().sort((a, b) => Number(a.n) - Number(b.n));
        return sorted.some((line) => activeSet.has(Number(line.n)) && line.t === 'ayah' && Array.isArray(line.w)
          && line.w.some((w) => Number(w[0]) === sNum && Number(w[1]) === aNum));
      }
      return true;
    }
  }
  if (Array.isArray(hl.ranges) && isCumInRanges(cum, hl.ranges)) return true;
  return false;
}

export function syncQuranTargetPicker(isHighlighted = false) {
  const sel = quranReaderDom.targetPicker;
  if (!sel) return;
  const lang = (typeof window !== 'undefined' && window.__NATIVE_QURAN_TARGET__ && (window.__NATIVE_QURAN_TARGET__.lang === 'en' || window.__NATIVE_QURAN_TARGET__.lang === 'id'))
    ? window.__NATIVE_QURAN_TARGET__.lang
    : normalizeLang(store.getState() && store.getState().language);
  const isEn = lang === 'en';
  const spans = (quranActiveHighlight && Array.isArray(quranActiveHighlight.spans)) ? quranActiveHighlight.spans : [];
  const otherSpans = (quranActiveHighlight && Array.isArray(quranActiveHighlight.otherSpans)) ? quranActiveHighlight.otherSpans : [];
  const badge = (quranActiveHighlight && quranActiveHighlight.badge) ? quranActiveHighlight.badge : 'Target';
  const hasAnyOption = spans.length > 0 || otherSpans.length > 0;
  const spansKey = spans.map((sp) => sp.label).join('\x00');
  const otherKey = otherSpans.map((sp) => `${sp.badge}\x01${sp.label}`).join('\x00');
  const nextPickerKey = `${lang}\x02${badge}\x02${spansKey}\x02${otherKey}`;

  if (nextPickerKey !== lastTargetPickerKey || sel.options.length === 0) {
    lastTargetPickerKey = nextPickerKey;
    sel.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    if (placeholder.dataset) placeholder.dataset.placeholder = '1';
    else placeholder.setAttribute('data-placeholder', '1');
    if (!hasAnyOption) {
      placeholder.textContent = isEn ? 'No active target range yet' : 'Belum ada rentang target aktif';
      sel.appendChild(placeholder);
      sel.value = '';
      sel.disabled = true;
    } else {
      if (spans.length > 0) {
        placeholder.textContent = isEn
          ? (spans.length > 1 ? `Jump to target · ${badge} (${spans.length} parts)` : `Jump to target · ${badge}`)
          : (spans.length > 1 ? `Loncat kepada target · ${badge} (${spans.length} bagian)` : `Loncat kepada target · ${badge}`);
      } else {
        placeholder.textContent = isEn ? "Jump to today's target" : 'Loncat kepada target hari ini';
      }
      sel.appendChild(placeholder);
      spans.forEach((sp, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        if (opt.dataset) opt.dataset.targetKind = 'active';
        else opt.setAttribute('data-target-kind', 'active');
        opt.textContent = otherSpans.length > 0
          ? `${badge} (${isEn ? 'Highlighted' : 'Disorot'}) · ${sp.label}`
          : sp.label;
        sel.appendChild(opt);
      });
      otherSpans.forEach((sp, idx) => {
        const opt = document.createElement('option');
        opt.value = `other_${idx}`;
        if (opt.dataset) opt.dataset.targetKind = 'other';
        else opt.setAttribute('data-target-kind', 'other');
        opt.textContent = `${sp.badge} (${isEn ? 'Not highlighted' : 'Tidak disorot'}) · ${sp.label}`;
        sel.appendChild(opt);
      });
      sel.value = '';
      sel.disabled = false;
    }
  } else if (sel.value !== '') {
    sel.value = '';
  }

  sel.classList.toggle('is-selected', Boolean(isHighlighted));
  if (sel._cselectTrigger) sel._cselectTrigger.classList.toggle('is-selected', Boolean(isHighlighted));
  if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')
      && typeof syncCustomSelectTriggers === 'function') {
    syncCustomSelectTriggers(quranReaderDom.searchModal || document);
  }
}

export function setQuranCurrentRef(ref, persist = true) {
  const lang = (typeof window !== 'undefined' && window.__NATIVE_QURAN_TARGET__ && (window.__NATIVE_QURAN_TARGET__.lang === 'en' || window.__NATIVE_QURAN_TARGET__.lang === 'id'))
    ? window.__NATIVE_QURAN_TARGET__.lang
    : normalizeLang(store.getState() && store.getState().language);
  const isEn = lang === 'en';
  const surahNum = Math.max(1, Math.min(114, Number(ref.surah) || 1));
  const surah = SURAHS_114[surahNum - 1];
  const ayahNum = Math.max(1, Math.min(surah.ayahs, Number(ref.ayah) || 1));
  quranCurrentRef = { surah: surahNum, ayah: ayahNum };
  const page = quranCurrentPage || estimatePageForSurahAyah(surahNum, ayahNum);
  if (persist) {
    quranPrefs.lastRead = { ...quranCurrentRef };
    if (quranMushafData && isPageInTargetHighlight(page, quranActiveHighlight)) {
      const activeKey = getQuranTargetFingerprint(quranActiveHighlight);
      const samePgKey = quranPrefs.lastTargetKey === activeKey && quranPrefs.lastTargetPage === page;
      quranPrefs.lastTargetPage = page;
      quranPrefs.lastTargetKey = activeKey;
      if (isRefInTargetHighlight(surahNum, ayahNum, page, quranActiveHighlight)) {
        quranPrefs.lastTargetRef = { ...quranCurrentRef };
      } else if (!samePgKey) {
        quranPrefs.lastTargetRef = null;
      }
    }
    saveQuranPrefs();
  }
  // [PAGE-SIDE] Konvensi mushaf Madinah (RTL): halaman ganjil berada di sisi Kanan, halaman genap di sisi Kiri.
  const pageSide = isEn ? (page % 2 === 1 ? 'Right' : 'Left') : (page % 2 === 1 ? 'Kanan' : 'Kiri');
  const juz = getJuzNumberForSurahAyah(surahNum, ayahNum);
  const activeBadge = quranActiveHighlight && quranActiveHighlight.badge
    ? `${isEn ? 'Active' : 'Aktif'}: ${quranActiveHighlight.badge}`
    : '';
  if (quranReaderDom.headerPrimary) {
    quranReaderDom.headerPrimary.textContent = `${isEn ? 'Pg.' : 'Hal.'} ${page} · ${surah.name} ${surahNum}:${ayahNum}`;
  }
  quranReaderDom.location.textContent = activeBadge
    ? `Juz ${juz} · ${pageSide} · ${activeBadge}`
    : `Juz ${juz} · ${pageSide}`;
}

export function quranArabicDigits(value) {
  return String(value).replace(/\d/gu, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

const QURAN_SWIPE_GUTTER_PX = 16;
const QURAN_SWIPE_ANIM_MS = 190;
const QURAN_SWIPE_TRANSITION = `transform ${QURAN_SWIPE_ANIM_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;

const quranSwipeState = {
  mode: 'idle',
  startX: 0,
  startY: 0,
  lastX: 0,
  lastDx: 0,
  pendingDx: 0,
  rafId: 0,
  lastMoveTime: 0,
  velBaseTime: 0,
  velBaseX: 0,
  width: 0,
  dir: 0,
  peekPage: 0,
  peekAyahs: null,
  peekCacheKey: '',
  animTimer: null,
  animEndCleanup: null,
  onAnimDone: null
};

function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (_) {
    return false;
  }
}

function getSwipeContainerWidth() {
  const scrollEl = quranReaderDom.scroll;
  if (!scrollEl) return 360;
  const cw = Number(scrollEl.clientWidth) || 0;
  if (cw > 0) return cw;
  if (typeof scrollEl.getBoundingClientRect === 'function') {
    const rw = Number(scrollEl.getBoundingClientRect().width) || 0;
    if (rw > 0) return rw;
  }
  const ww = (typeof window !== 'undefined' && Number(window.innerWidth)) || 0;
  return ww > 0 ? ww : 360;
}

function getSwipeTouchPoint(ev, useChanged = false) {
  if (!ev) return null;
  if (useChanged && ev.changedTouches && ev.changedTouches.length > 0) return ev.changedTouches[0];
  if (ev.touches && ev.touches.length > 0) return ev.touches[0];
  if (ev.changedTouches && ev.changedTouches.length > 0) return ev.changedTouches[0];
  return null;
}

function getSwipeEventTimestamp(ev) {
  if (ev && Number.isFinite(ev.timeStamp) && ev.timeStamp > 0) return Number(ev.timeStamp);
  return Date.now();
}

function clearSwipeAnimTimer() {
  if (quranSwipeState.animTimer) {
    clearTimeout(quranSwipeState.animTimer);
    quranSwipeState.animTimer = null;
  }
  if (quranSwipeState.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(quranSwipeState.rafId);
    quranSwipeState.rafId = 0;
  }
  if (quranSwipeState.animEndCleanup) {
    quranSwipeState.animEndCleanup();
    quranSwipeState.animEndCleanup = null;
  }
  quranSwipeState.onAnimDone = null;
}

export function resetQuranSwipeState() {
  clearSwipeAnimTimer();
  cancelAdjacentPrewarm();
  if (quranSwipeState.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(quranSwipeState.rafId);
    quranSwipeState.rafId = 0;
  }
  quranSwipeState.mode = 'idle';
  quranSwipeState.startX = 0;
  quranSwipeState.startY = 0;
  quranSwipeState.lastX = 0;
  quranSwipeState.lastDx = 0;
  quranSwipeState.pendingDx = 0;
  quranSwipeState.dir = 0;
  quranSwipeState.peekPage = 0;
  quranSwipeState.peekAyahs = null;
  quranSwipeState.peekCacheKey = '';

  const listEl = quranReaderDom.ayahList;
  if (listEl) {
    listEl.classList.remove('is-swipe-animating', 'is-swiping');
    listEl.style.transition = '';
    listEl.style.transform = '';
  }
  const peekEl = quranReaderDom.swipePeek;
  if (peekEl) {
    peekEl.classList.remove('is-swipe-animating');
    peekEl.classList.add('hidden');
    peekEl.style.transition = '';
    peekEl.style.transform = '';
    peekEl.style.top = '';
    while (peekEl.firstChild) peekEl.removeChild(peekEl.firstChild);
  }
}

export function fitQuranMushafLines(listEl = quranReaderDom.ayahList, pageNum = quranCurrentPage) {
  const list = listEl || quranReaderDom.ayahList;
  const scrollEl = quranReaderDom.scroll;
  if (!list || !scrollEl) return;
  const targetPage = Number(pageNum) || quranCurrentPage;
  const isOpeningPage = list.classList.contains('is-opening-page') || targetPage === 1 || targetPage === 2;
  const baseFit = 0.64;
  const availW = Number(scrollEl.clientWidth) || 0;
  const availH = Number(scrollEl.clientHeight) || 0;
  if (!availW) {
    list.style.setProperty('--quran-mushaf-base', '30px');
    list.style.setProperty('--quran-mushaf-fit', String(baseFit));
    return;
  }

  const cacheKey = `${targetPage}|${availW}|${availH}|${isOpeningPage ? 1 : 0}`;
  const cachedFit = quranFitCache.get(cacheKey);
  if (cachedFit) {
    list.style.setProperty('--quran-mushaf-base', cachedFit.base);
    list.style.setProperty('--quran-mushaf-fit', cachedFit.fit);
    return;
  }

  const innerW = Math.max(0, availW - 6);
  const innerH = Math.max(0, availH - 6);
  const allLines = list.querySelectorAll('.quran-mushaf-line');
  if (allLines.length === 0) return;
  const lineCount = allLines.length || 15;
  const surahCount = list.querySelectorAll('.quran-mushaf-line.is-surah-line').length;
  const textCount = Math.max(1, lineCount - surahCount);

  if (!isOpeningPage) {
    const maxWidthPx = Math.max(20, Math.min(38, innerW / 10.6));
    let targetPx = maxWidthPx;
    if (innerH >= 420) {
      const availTextH = Math.max(120, innerH - (surahCount * 38) - (Math.max(0, lineCount - 1) * 1.5));
      const maxVertPx = Math.max(18, availTextH / (textCount * 1.76));
      targetPx = Math.min(maxWidthPx, maxVertPx);
    }

    const basePx = Number((targetPx / baseFit).toFixed(2));
    const baseVal = `${basePx}px`;
    list.style.setProperty('--quran-mushaf-base', baseVal);
    list.style.setProperty('--quran-mushaf-fit', String(baseFit));

    const measureLines = list.querySelectorAll('.quran-mushaf-line.is-ayah-line, .quran-mushaf-line.is-basmala-line');
    let minRatio = 1;
    for (let i = 0; i < measureLines.length; i += 1) {
      const lineEl = measureLines[i];
      if (lineEl.clientWidth > 0 && lineEl.scrollWidth > lineEl.clientWidth) {
        minRatio = Math.min(minRatio, lineEl.clientWidth / lineEl.scrollWidth);
      }
    }
    let fitVal = String(baseFit);
    if (minRatio < 0.995) {
      fitVal = String(Math.max(0.26, Number((baseFit * minRatio * 0.98).toFixed(3))));
      list.style.setProperty('--quran-mushaf-fit', fitVal);
    }
    quranFitCache.set(cacheKey, { base: baseVal, fit: fitVal });
    return;
  }

  const maxWidthPx = Math.max(18, Math.min(30, innerW / 12.2));
  let targetPx = maxWidthPx;
  if (innerH >= 420) {
    const availTextH = Math.max(120, innerH - (surahCount * 38) - (Math.max(0, lineCount - 1) * 1.5));
    const maxVertPx = Math.max(18, availTextH / (textCount * 1.76));
    targetPx = Math.min(maxWidthPx, maxVertPx);
  }

  const basePx = Number((targetPx / baseFit).toFixed(2));
  const baseVal = `${basePx}px`;
  list.style.setProperty('--quran-mushaf-base', baseVal);
  list.style.setProperty('--quran-mushaf-fit', String(baseFit));

  const measureLines = list.querySelectorAll('.quran-mushaf-line.is-ayah-line, .quran-mushaf-line.is-basmala-line');
  let minRatio = 1;
  for (let i = 0; i < measureLines.length; i += 1) {
    const lineEl = measureLines[i];
    if (lineEl.clientWidth <= 0) continue;
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(lineEl) : null;
    const padX = cs ? ((parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)) : 10;
    const usableW = Math.max(0, lineEl.clientWidth - padX);
    if (usableW <= 0) continue;

    let contentW = Math.max(0, lineEl.scrollWidth - padX);
    if (lineEl.classList.contains('is-basmala-line')) {
      const basmalaEl = lineEl.querySelector('.quran-basmala');
      if (basmalaEl) {
        contentW = Math.max(contentW, basmalaEl.scrollWidth, basmalaEl.getBoundingClientRect().width);
      }
    } else {
      const firstChild = lineEl.firstElementChild;
      const lastChild = lineEl.lastElementChild;
      if (firstChild && lastChild) {
        const firstRect = firstChild.getBoundingClientRect();
        const lastRect = lastChild.getBoundingClientRect();
        const spanW = Math.abs(Math.max(firstRect.right, lastRect.right) - Math.min(firstRect.left, lastRect.left));
        contentW = Math.max(contentW, spanW);
      }
    }

    if (contentW > usableW) {
      minRatio = Math.min(minRatio, usableW / contentW);
    }
  }

  let fitVal = String(baseFit);
  if (minRatio < 1) {
    fitVal = String(Math.max(0.26, Number((baseFit * minRatio * 0.94).toFixed(3))));
    list.style.setProperty('--quran-mushaf-fit', fitVal);
  }
  quranFitCache.set(cacheKey, { base: baseVal, fit: fitVal });
}

export function showQuranSearchFeedback(msg) {
  if (!quranReaderDom.searchFeedback) return;
  const text = String(msg || '').trim();
  quranReaderDom.searchFeedback.textContent = text;
  quranReaderDom.searchFeedback.classList.toggle('hidden', !text);
}

export function openQuranSearchOverlay() {
  if (!quranReaderDom.searchOverlay) return;
  if (quranSwipeState.mode !== 'idle') resetQuranSwipeState();
  ensureQuranPickersPopulated();
  if (quranReaderDom.pagePicker) quranReaderDom.pagePicker.value = String(quranCurrentPage);
  if (quranReaderDom.surahPicker && quranCurrentRef && quranCurrentRef.surah) quranReaderDom.surahPicker.value = String(quranCurrentRef.surah);
  showQuranSearchFeedback('');
  const hasHL = Boolean(quranReaderDom.targetPicker && quranReaderDom.targetPicker.classList.contains('is-selected'));
  syncQuranTargetPicker(hasHL);
  quranReaderDom.searchOverlay.classList.remove('hidden');
  if (typeof syncCustomSelectTriggers === 'function') {
    syncCustomSelectTriggers(quranReaderDom.searchModal || document);
  }
  if (quranReaderDom.headerSearch) quranReaderDom.headerSearch.setAttribute('aria-expanded', 'true');
}

export function closeQuranSearchOverlay() {
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  if (quranReaderDom.jumpInput && document.activeElement === quranReaderDom.jumpInput) {
    quranReaderDom.jumpInput.blur();
  }
  if (quranReaderDom.searchOverlay) quranReaderDom.searchOverlay.classList.add('hidden');
  if (quranReaderDom.headerSearch) quranReaderDom.headerSearch.setAttribute('aria-expanded', 'false');
}

const boundQuranClickContainers = new WeakSet();

function ensureQuranContainerClickDelegation(containerEl) {
  if (!containerEl || boundQuranClickContainers.has(containerEl) || typeof containerEl.addEventListener !== 'function') return;
  boundQuranClickContainers.add(containerEl);
  containerEl.addEventListener('click', (ev) => {
    if (!quranHifzState.enabled) return;
    const target = ev && ev.target;
    if (!target || typeof target.closest !== 'function') return;
    const marker = target.closest('.quran-verse-marker');
    if (marker && (!containerEl.contains || containerEl.contains(marker))) {
      revealUpToQuranHifzMarker(Number(marker.dataset.surah), Number(marker.dataset.ayah));
      return;
    }
    const wordSpan = target.closest('.quran-word');
    if (wordSpan && (!containerEl.contains || containerEl.contains(wordSpan))) {
      revealUpToQuranHifzWord(
        Number(wordSpan.dataset.surah),
        Number(wordSpan.dataset.ayah),
        Number(wordSpan.dataset.ayahWordIdx)
      );
    }
  });
}

function renderMushafLinesInto(containerEl, pg, lines, interactive = true, isPeek = false) {
  if (interactive && !isPeek) ensureQuranContainerClickDelegation(containerEl);
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  while (containerEl.firstChild) containerEl.removeChild(containerEl.firstChild);

  const sortedLines = lines.slice().sort((a, b) => Number(a.n) - Number(b.n));
  containerEl.classList.toggle('is-opening-page', sortedLines.length <= 10);
  containerEl.classList.toggle('is-full-page', sortedLines.length > 10);
  const activeLineSet = getActiveLineSetForPage(pg, sortedLines, quranActiveHighlight && quranActiveHighlight.lineRanges);
  const ayahCumRanges = (quranActiveHighlight && quranActiveHighlight.ayahCumRanges) || [];
  const hasAyahCumRanges = ayahCumRanges.length > 0;
  let lastCumSurah = 0;
  let lastCumAyah = 0;
  let lastInAyahRanges = false;
  const seenAyahStarts = new Set();
  const ayahEntriesMap = new Map();
  const ayahOrder = [];
  const article = document.createDocumentFragment();

  sortedLines.forEach((line) => {
    const lineNum = Number(line.n);
    const lineEl = document.createElement('div');
    lineEl.dataset.line = String(lineNum);
    lineEl.dataset.lineType = String(line.t || 'ayah');

    if (line.t === 'surah_name') {
      const surahNum = Number(line.s);
      const surah = SURAHS_114[surahNum - 1];
      lineEl.className = 'quran-mushaf-line is-surah-line is-centered';
      if (surah) {
        const surahHeading = document.createElement('div');
        surahHeading.className = 'quran-surah-heading';
        const surahName = document.createElement('div');
        surahName.className = 'quran-surah-heading-name';
        surahName.textContent = `${surahNum}. ${surah.name}`;
        const surahMeta = document.createElement('div');
        surahMeta.className = 'quran-surah-heading-meta';
        surahMeta.textContent = isEn
          ? `${surah.ayahs} ${surah.ayahs === 1 ? 'ayah' : 'ayahs'}`
          : `${surah.ayahs} ayat`;
        surahHeading.appendChild(surahName);
        surahHeading.appendChild(surahMeta);
        lineEl.appendChild(surahHeading);
      }
      article.appendChild(lineEl);
      return;
    }

    if (line.t === 'basmallah') {
      lineEl.className = 'quran-mushaf-line is-basmala-line is-centered';
      const basmalaElement = document.createElement('span');
      basmalaElement.className = 'quran-basmala';
      basmalaElement.textContent = (quranMushafData.meta && quranMushafData.meta.basmala) || QURAN_DEFAULT_BASMALA;
      lineEl.appendChild(basmalaElement);
      article.appendChild(lineEl);
      return;
    }

    const isCentered = Boolean(line.c);
    const lineInRange = activeLineSet.has(lineNum);
    const words = Array.isArray(line.w) ? line.w : [];
    let highlightedWordCount = 0;

    lineEl.className = `quran-mushaf-line is-ayah-line${isCentered ? ' is-centered' : ''}`;

    words.forEach((wordTuple, wordIdx) => {
      const surahNum = Number(wordTuple[0]);
      const ayahNum = Number(wordTuple[1]);
      const wordText = String(wordTuple[2] || '');
      let isWordHighlighted = lineInRange;
      if (!isWordHighlighted && hasAyahCumRanges) {
        if (surahNum !== lastCumSurah || ayahNum !== lastCumAyah) {
          lastCumSurah = surahNum;
          lastCumAyah = ayahNum;
          lastInAyahRanges = isCumInRanges(getCumulativeAyahIndex(surahNum, ayahNum), ayahCumRanges);
        }
        isWordHighlighted = lastInAyahRanges;
      }
      if (isWordHighlighted) highlightedWordCount += 1;

      const isMarker = /^[\u06dd\u0660-\u0669]+$/u.test(wordText.trim());
      if (isMarker) {
        const marker = document.createElement(interactive ? 'button' : 'span');
        if (interactive) marker.type = 'button';
        marker.className = `quran-verse-marker${isWordHighlighted ? ' is-current' : ''}`;
        marker.dataset.surah = String(surahNum);
        marker.dataset.ayah = String(ayahNum);
        marker.textContent = wordText;
        if (interactive) {
          marker.disabled = isPeek || !quranHifzState.enabled;
          if (isPeek) marker.setAttribute('tabindex', '-1');
          marker.setAttribute(
            'aria-label',
            isEn
              ? `Reveal up to Surah ${surahNum} ayah ${ayahNum}`
              : `Buka hafalan sampai Surah ${surahNum} ayat ${ayahNum}`
          );
        }
        lineEl.appendChild(marker);
        const markerOwner = ayahEntriesMap.get(`${surahNum}:${ayahNum}`);
        if (markerOwner) {
          markerOwner.marker = marker;
        }
      } else {
        const ayahKey = `${surahNum}:${ayahNum}`;
        let ayahEntry = ayahEntriesMap.get(ayahKey);
        if (!ayahEntry) {
          ayahEntry = { key: ayahKey, surah: surahNum, ayah: ayahNum, words: [] };
          ayahEntriesMap.set(ayahKey, ayahEntry);
          ayahOrder.push(ayahEntry);
        }
        const wordIdxInAyah = ayahEntry.words.length;
        const isFirstOfAyah = !seenAyahStarts.has(ayahKey);
        if (isFirstOfAyah) seenAyahStarts.add(ayahKey);
        const wordSpan = document.createElement('span');
        wordSpan.className = `quran-word${isFirstOfAyah ? ' quran-ayah' : ''}${isWordHighlighted ? ' is-current' : ''}`;
        wordSpan.dataset.surah = String(surahNum);
        wordSpan.dataset.ayah = String(ayahNum);
        wordSpan.dataset.ayahWordIdx = String(wordIdxInAyah);
        wordSpan.textContent = wordText;
        ayahEntry.words.push(wordSpan);
        lineEl.appendChild(wordSpan);
      }
      if (wordIdx < words.length - 1) lineEl.appendChild(document.createTextNode(' '));
    });

    if (words.length > 0 && highlightedWordCount === words.length) {
      lineEl.classList.add('is-current-line');
    }
    article.appendChild(lineEl);
  });

  containerEl.appendChild(article);
  if (containerEl === quranReaderDom.ayahList) {
    quranCurrentPageAyahs = ayahOrder;
    applyQuranHifzMaskToContainer(containerEl, ayahOrder, true);
  } else {
    applyQuranHifzMaskToContainer(containerEl, ayahOrder, false);
  }
  return ayahOrder;
}

function syncQuranPageChrome(pg, pageAyahs, focusRef) {
  if (quranReaderDom.pagePicker) quranReaderDom.pagePicker.value = String(pg);
  if (quranReaderDom.surahPicker) quranReaderDom.surahPicker.value = String(pageAyahs[0].s);
  if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')
      && typeof syncCustomSelectTriggers === 'function') {
    syncCustomSelectTriggers(quranReaderDom.searchModal || document);
  }

  if (quranReaderDom.prevPage) quranReaderDom.prevPage.disabled = pg <= 1;
  if (quranReaderDom.nextPage) quranReaderDom.nextPage.disabled = pg >= 604;

  const pageCumStart = MUSHAF_PAGE_START_CUM[pg];
  const pageCumEnd = MUSHAF_PAGE_START_CUM[pg + 1];
  const hasPageHighlight = Boolean(
    quranActiveHighlight
    && ((quranActiveHighlight.lineRanges && quranActiveHighlight.lineRanges.some((r) => Number(r.page) === pg)) || (quranActiveHighlight.ayahCumRanges && quranActiveHighlight.ayahCumRanges.some(
        (r) => r.startCum < pageCumEnd && r.endCum >= pageCumStart
      )))
  );
  const pageInTarget = Boolean(
    hasPageHighlight || (quranActiveHighlight && quranActiveHighlight.ranges && quranActiveHighlight.ranges.some(
      (r) => r.startCum < pageCumEnd && r.endCum >= pageCumStart
    ))
  );
  syncQuranTargetPicker(pageInTarget);
  quranReaderDom.message.classList.add('hidden');

  const langKey = normalizeLang(store.getState() && store.getState().language);
  const fKey = focusRef ? `${Number(focusRef.surah || focusRef.s) || 0}:${Number(focusRef.ayah || focusRef.a) || 0}` : '';
  const bKey = (quranActiveHighlight && quranActiveHighlight.badge) || '';
  quranLastRenderKey = `${langKey}|${pg}|${fKey}|${bKey}|${JSON.stringify((quranActiveHighlight && quranActiveHighlight.lineRanges) || [])}|${JSON.stringify((quranActiveHighlight && quranActiveHighlight.ayahCumRanges) || [])}`;
}

export function renderQuranPage(page, focusRef = null) {
  if (!quranMushafData) return;
  resetQuranSwipeState();
  setQuranLoadProgressVisible(false);
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const lines = getMushafPageLines(pg);
  const pageAyahs = getAyahsOnPage(pg);
  if (!lines || !lines.length || !pageAyahs.length) return;
  quranCurrentPage = pg;
  if (quranHifzState.page !== pg) {
    quranHifzState.page = pg;
    quranHifzState.revealedMap.clear();
  }

  syncQuranPageChrome(pg, pageAyahs, focusRef);
  renderMushafLinesInto(quranReaderDom.ayahList, pg, lines, true);

  const scrollW = quranReaderDom.scroll ? Number(quranReaderDom.scroll.clientWidth) || 0 : 0;
  if (scrollW > 0) {
    fitQuranMushafLines();
    quranLastFitWidth = scrollW;
  } else if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      fitQuranMushafLines();
      if (quranReaderDom.scroll) quranLastFitWidth = Number(quranReaderDom.scroll.clientWidth) || 0;
    });
  }
  quranReaderDom.scroll.scrollTop = 0;

  const fS = focusRef ? Number(focusRef.surah || focusRef.s) : 0;
  const fA = focusRef ? Number(focusRef.ayah || focusRef.a) : 0;
  const focusValid = fS >= 1 && fA >= 1 && estimatePageForSurahAyah(fS, fA) === pg;
  const initialRef = focusValid ? { surah: fS, ayah: fA } : { surah: pageAyahs[0].s, ayah: pageAyahs[0].a };
  quranOpenBookRef = { ...initialRef };
  setQuranCurrentRef(initialRef, true);
  syncQuranHifzUI();

  if (focusValid && (fS !== pageAyahs[0].s || fA !== pageAyahs[0].a)) {
    const target = quranReaderDom.ayahList.querySelector(`[data-surah="${fS}"][data-ayah="${fA}"]`);
    if (target) {
      quranSuppressScrollSyncUntilMs = Date.now() + 350;
      const targetTop = target.getBoundingClientRect().top;
      const scrollTop = quranReaderDom.scroll.getBoundingClientRect().top;
      quranReaderDom.scroll.scrollTop = Math.max(0, quranReaderDom.scroll.scrollTop + targetTop - scrollTop - 72);
    }
  }

  syncQuranSwipeCacheKey();
  pruneQuranSwipeDomCache(pg);
  scheduleAdjacentPrewarm(pg);
}

function hasValidNativeQuranTarget() {
  const tgt = typeof window !== 'undefined' ? window.__NATIVE_QURAN_TARGET__ : null;
  return Boolean(
    tgt
    && typeof tgt === 'object'
    && !Array.isArray(tgt)
    && (
      Array.isArray(tgt.ranges)
      || Array.isArray(tgt.lineRanges)
      || Array.isArray(tgt.ayahCumRanges)
      || Number(tgt.targetPage) >= 1
    )
  );
}

export function getCurrentHomeSpanFingerprint(meta = uiState.lastRenderedSpanMeta) {
  const sp = meta && meta.activeSpan;
  if (!sp || !sp.startPage) return '';
  const r = sp.startRef ? `${sp.startRef.surah || 0}:${sp.startRef.ayah || 0}` : '';
  return `${meta.partKey || ''}|${meta.spanIndex || 0}|${sp.startPage}|${r}|${sp.startText || ''}|${sp.finishText || ''}`;
}

export async function openQuranReader(opts = {}) {
  if (dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden')) closeSettingsDrawer({ skipNavSync: true });
  closeQuranSearchOverlay();
  resetQuranSwipeState();
  quranActiveHighlight = hasValidNativeQuranTarget()
    ? window.__NATIVE_QURAN_TARGET__
    : getActiveQuranHifzTarget(new Date(), store.getState());
  const prevTargetKey = quranPrefs.lastTargetKey || '';
  const nextTargetKey = getQuranTargetFingerprint(quranActiveHighlight);
  const jumpOverride = opts && opts.jumpOverride && Number(opts.jumpOverride.page) >= 1
    ? {
        openPage: Math.max(1, Math.min(604, Math.round(Number(opts.jumpOverride.page)))),
        focusRef: opts.jumpOverride.ref && Number(opts.jumpOverride.ref.surah) >= 1
          ? { surah: Number(opts.jumpOverride.ref.surah), ayah: Number(opts.jumpOverride.ref.ayah) || 1 }
          : null
      }
    : null;

  // [FIX-NAVBAR-SPAN-SYNC] Periksa apakah span aktif di Beranda masih segar (belum ada mutasi state tanpa render)
  // dan apakah pengguna baru saja berpindah ke span lain (mis. lewat '>', '<', atau 'SABQI').
  // Jika ya, membuka Qur'an lewat navbar bawah otomatis membuka halaman awal span yang sedang dipilih tsb.
  const activeHomeSpanMeta = (opts && opts.homeSpanMeta && typeof opts.homeSpanMeta === 'object')
    ? opts.homeSpanMeta
    : uiState.lastRenderedSpanMeta;
  const homeSpan = (activeHomeSpanMeta && activeHomeSpanMeta.activeSpan && activeHomeSpanMeta.activeSpan.startPage)
    ? activeHomeSpanMeta.activeSpan
    : null;
  const homeSpanFp = getCurrentHomeSpanFingerprint(activeHomeSpanMeta);
  const isHomeSpanFresh = Boolean(
    activeHomeSpanMeta
    && (activeHomeSpanMeta.isFresh === true || activeHomeSpanMeta.renderedAtMutationEpoch === uiState.stateMutationEpoch)
    && activeHomeSpanMeta.renderedBlockId === (quranActiveHighlight.blockId || '')
    && activeHomeSpanMeta.renderedStatus === (quranActiveHighlight.status || '')
  );
  const hasExplicitHomeSpanMove = Boolean(
    isHomeSpanFresh
    && homeSpan
    && homeSpanFp !== quranLastOpenedHomeSpanKey
    && (activeHomeSpanMeta.spanIndex > 0 || Boolean(quranLastOpenedHomeSpanKey))
  );

  // [FIX-TARGET-ONLY-RESUME] Hanya tampilkan halaman target terakhir yang dilihat saat dibuka dari bilah bawah
  // jika span aktif di Beranda tidak berubah; jika berubah atau dibuka dari kotak MULAI, buka awal span aktif.
  const resolveOpenDestination = (hl, isSameTarget) => {
    if (jumpOverride) return jumpOverride;
    if (hasExplicitHomeSpanMove && homeSpan) {
      return {
        openPage: Math.max(1, Math.min(604, Math.round(Number(homeSpan.startPage) || 1))),
        focusRef: homeSpan.startRef && Number(homeSpan.startRef.surah) >= 1
          ? { surah: Number(homeSpan.startRef.surah), ayah: Number(homeSpan.startRef.ayah) || 1 }
          : null
      };
    }
    const targetPage = Math.max(1, Math.min(604, Number(hl.targetPage) || 1));
    const savedTargetPg = Number(quranPrefs.lastTargetPage) || 0;
    if (isSameTarget && savedTargetPg >= 1 && savedTargetPg <= 604 && isPageInTargetHighlight(savedTargetPg, hl)) {
      const savedRef = quranPrefs.lastTargetRef;
      const refValid = savedRef && savedRef.surah >= 1
        && estimatePageForSurahAyah(savedRef.surah, savedRef.ayah) === savedTargetPg
        && isRefInTargetHighlight(savedRef.surah, savedRef.ayah, savedTargetPg, hl);
      return {
        openPage: savedTargetPg,
        focusRef: refValid ? { surah: savedRef.surah, ayah: savedRef.ayah } : null
      };
    }
    if (isHomeSpanFresh && homeSpan) {
      return {
        openPage: Math.max(1, Math.min(604, Math.round(Number(homeSpan.startPage) || 1))),
        focusRef: homeSpan.startRef && Number(homeSpan.startRef.surah) >= 1
          ? { surah: Number(homeSpan.startRef.surah), ayah: Number(homeSpan.startRef.ayah) || 1 }
          : null
      };
    }
    return {
      openPage: targetPage,
      focusRef: hl.firstRef ? { surah: hl.firstRef.s, ayah: hl.firstRef.a } : null
    };
  };

  const lang = (typeof window !== 'undefined' && window.__NATIVE_QURAN_TARGET__ && (window.__NATIVE_QURAN_TARGET__.lang === 'en' || window.__NATIVE_QURAN_TARGET__.lang === 'id'))
    ? window.__NATIVE_QURAN_TARGET__.lang
    : normalizeLang(store.getState() && store.getState().language);
  const isEn = lang === 'en';
  const initialDest = resolveOpenDestination(quranActiveHighlight, Boolean(prevTargetKey && prevTargetKey === nextTargetKey));
  const fKey = initialDest.focusRef ? `${initialDest.focusRef.surah}:${initialDest.focusRef.ayah}` : '';
  const bKey = quranActiveHighlight.badge || '';
  const nextRenderKey = `${lang}|${initialDest.openPage}|${fKey}|${bKey}|${JSON.stringify(quranActiveHighlight.lineRanges || [])}|${JSON.stringify(quranActiveHighlight.ayahCumRanges || [])}`;

  quranReaderDom.root.classList.remove('hidden');
  quranReaderDom.root.setAttribute('aria-hidden', 'false');
  syncBottomNavPill();
  syncQuranHifzUI();

  if (quranMushafData) {
    setQuranLoadProgressVisible(false);
    if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.load === 'function' && (typeof document.fonts.check !== 'function' || !document.fonts.check('30px "UthmanicHafs"'))) {
      document.fonts.load('30px "UthmanicHafs"').then(() => {
        invalidateQuranFitCache();
        if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) fitQuranMushafLines();
      }).catch(() => {});
    }
    // [FIX-MULAI-SCROLL-RESET] Saat dibuka dari kotak MULAI (jumpOverride) atau berpindah span di Beranda, selalu render ulang agar scroll kembali ke awal span.
    if (!jumpOverride && !hasExplicitHomeSpanMove && quranReaderDom.ayahList.childElementCount > 0 && quranCurrentPage === initialDest.openPage && quranLastRenderKey === nextRenderKey) {
      if (isHomeSpanFresh) quranLastOpenedHomeSpanKey = homeSpanFp;
      else if (prevTargetKey !== nextTargetKey) quranLastOpenedHomeSpanKey = '';
      const curW = quranReaderDom.scroll ? Number(quranReaderDom.scroll.clientWidth) || 0 : 0;
      if (curW > 0 && curW !== quranLastFitWidth) {
        fitQuranMushafLines();
        quranLastFitWidth = curW;
      }
      // [FIX-TARGET-PICKER-FASTPATH] Pastikan daftar otherSpans tetap diperbarui walau target aktif sama.
      syncQuranTargetPicker(isPageInTargetHighlight(quranCurrentPage, quranActiveHighlight));
      setQuranCurrentRef(quranOpenBookRef, false);
      syncQuranHifzUI();
      scheduleAdjacentPrewarm(quranCurrentPage);
      return;
    }
    if (isHomeSpanFresh) quranLastOpenedHomeSpanKey = homeSpanFp;
    else if (prevTargetKey !== nextTargetKey) quranLastOpenedHomeSpanKey = '';
    renderQuranPage(initialDest.openPage, initialDest.focusRef);
    return;
  }

  quranLastRenderKey = '';
  if (quranReaderDom.location) {
    quranReaderDom.location.textContent = isEn ? 'Preparing offline mushaf…' : 'Menyiapkan mushaf offline…';
  }
  setQuranLoadProgressVisible(true);
  quranReaderDom.message.className = 'quran-load-message hidden';
  quranReaderDom.message.textContent = '';
  while (quranReaderDom.ayahList.firstChild) quranReaderDom.ayahList.removeChild(quranReaderDom.ayahList.firstChild);
  try {
    if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.load === 'function') {
      document.fonts.load('30px "UthmanicHafs"').then(() => {
        invalidateQuranFitCache();
        if (quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden')) fitQuranMushafLines();
      }).catch(() => {});
    }
    await ensureQuranAssetsLoaded(lang);
    setQuranLoadProgressVisible(false);
    quranActiveHighlight = hasValidNativeQuranTarget()
      ? window.__NATIVE_QURAN_TARGET__
      : getActiveQuranHifzTarget(new Date(), store.getState());
    const loadedTargetKey = getQuranTargetFingerprint(quranActiveHighlight);
    const loadedDest = resolveOpenDestination(quranActiveHighlight, Boolean(prevTargetKey && prevTargetKey === loadedTargetKey));
    if (isHomeSpanFresh) quranLastOpenedHomeSpanKey = homeSpanFp;
    else if (prevTargetKey !== loadedTargetKey) quranLastOpenedHomeSpanKey = '';
    if (!quranReaderDom.root.classList.contains('hidden')) {
      renderQuranPage(loadedDest.openPage, loadedDest.focusRef);
    }
  } catch (error) {
    const errIsEn = normalizeLang(store.getState() && store.getState().language) === 'en';
    setQuranLoadProgressVisible(false);
    quranLastRenderKey = '';
    quranReaderDom.message.className = 'quran-load-message is-error';
    quranReaderDom.message.textContent = error && error.message
      ? error.message : (errIsEn ? 'Offline mushaf could not be opened.' : 'Mushaf offline belum dapat dibuka.');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'quran-retry-btn';
    retry.textContent = errIsEn ? 'Try again' : 'Coba lagi';
    retry.addEventListener('click', () => openQuranReader(opts));
    quranReaderDom.message.appendChild(document.createElement('br'));
    quranReaderDom.message.appendChild(retry);
  }
}

function canStartQuranSwipe(ev) {
  if (!quranMushafData) return false;
  if (!quranReaderDom.root || quranReaderDom.root.classList.contains('hidden')) return false;
  if (quranReaderDom.searchOverlay && !quranReaderDom.searchOverlay.classList.contains('hidden')) return false;
  const customPop = typeof document !== 'undefined' ? document.getElementById('customSelectPopover') : null;
  if (customPop && !customPop.classList.contains('hidden')) return false;
  if (ev && ev.touches && ev.touches.length > 1) return false;
  if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
    const sel = window.getSelection();
    if (sel && String(typeof sel.toString === 'function' ? sel.toString() : sel).trim().length > 0) return false;
  }
  return true;
}

function prepareSwipePeekForDir(dir) {
  const peekEl = quranReaderDom.swipePeek;
  const scrollEl = quranReaderDom.scroll;
  const targetPage = dir > 0 ? quranCurrentPage + 1 : quranCurrentPage - 1;
  quranSwipeState.dir = dir;

  if (!peekEl || targetPage < 1 || targetPage > 604) {
    quranSwipeState.peekPage = 0;
    quranSwipeState.peekAyahs = null;
    quranSwipeState.peekCacheKey = '';
    if (peekEl) {
      peekEl.classList.add('hidden');
      peekEl.style.transform = '';
    }
    return;
  }

  const key = syncQuranSwipeCacheKey();
  const width = quranSwipeState.width || getSwipeContainerWidth();
  const stride = width + QURAN_SWIPE_GUTTER_PX;
  const offscreenX = dir > 0 ? -stride : stride;

  if (quranSwipeState.peekPage === targetPage && quranSwipeState.peekCacheKey === key && !peekEl.classList.contains('hidden')) {
    return;
  }

  if (quranSwipeState.peekPage > 0 && peekEl.firstChild && quranSwipeState.peekCacheKey === key) {
    stashContainerPageToCache(peekEl, quranSwipeState.peekPage, quranSwipeState.peekAyahs, quranSwipeState.peekCacheKey);
  }

  const topOffset = scrollEl ? Math.max(0, Number(scrollEl.scrollTop) || 0) : 0;
  const cached = quranSwipeDomCache.get(targetPage);
  let usedCached = false;

  if (cached && cached.cacheKey === key && cached.frag && cached.frag.firstChild) {
    quranSwipeDomCache.delete(targetPage);
    applyCachedPageEntry(peekEl, cached);
    quranSwipeState.peekAyahs = cached.ayahOrder;
    usedCached = true;
  } else {
    const lines = getMushafPageLines(targetPage);
    if (!lines || !lines.length) {
      quranSwipeState.peekPage = 0;
      quranSwipeState.peekAyahs = null;
      quranSwipeState.peekCacheKey = '';
      peekEl.classList.add('hidden');
      return;
    }
    quranSwipeState.peekAyahs = renderMushafLinesInto(peekEl, targetPage, lines, true, true);
  }

  quranSwipeState.peekPage = targetPage;
  quranSwipeState.peekCacheKey = key;
  peekEl.style.top = topOffset > 0 ? `calc(0.15rem + ${topOffset}px)` : '';
  peekEl.classList.remove('is-swipe-animating');
  peekEl.style.transition = '';
  peekEl.style.transform = `translate3d(${fmtPx(offscreenX)}, 0, 0)`;
  peekEl.classList.remove('hidden');
  if (!usedCached || !getStyleProp(peekEl, '--quran-mushaf-base')) {
    fitQuranMushafLines(peekEl, targetPage);
  }
}

function applySwipeTransforms(dx) {
  const listEl = quranReaderDom.ayahList;
  const peekEl = quranReaderDom.swipePeek;
  if (!listEl) return;
  const width = quranSwipeState.width || 360;
  const stride = width + QURAN_SWIPE_GUTTER_PX;

  if (quranSwipeState.peekPage === 0) {
    const maxPull = Math.min(84, width * 0.22);
    const resisted = Math.sign(dx) * Math.min(maxPull, Math.abs(dx) * 0.28);
    listEl.style.transform = `translate3d(${Math.round(resisted)}px, 0, 0)`;
    return;
  }

  const clampedDx = quranSwipeState.dir > 0
    ? Math.max(0, Math.min(stride, dx))
    : Math.min(0, Math.max(-stride, dx));
  listEl.style.transform = `translate3d(${fmtPx(clampedDx)}, 0, 0)`;
  if (peekEl) {
    const peekX = quranSwipeState.dir > 0
      ? clampedDx - stride
      : clampedDx + stride;
    peekEl.style.transform = `translate3d(${fmtPx(peekX)}, 0, 0)`;
  }
}

function scheduleSwipeTransform(dx) {
  quranSwipeState.pendingDx = dx;
  if (typeof requestAnimationFrame !== 'function') {
    applySwipeTransforms(dx);
    return;
  }
  if (quranSwipeState.rafId) return;
  quranSwipeState.rafId = requestAnimationFrame(() => {
    quranSwipeState.rafId = 0;
    if (quranSwipeState.mode !== 'swipe') return;
    applySwipeTransforms(quranSwipeState.pendingDx);
  });
}

function commitSwipedPeekPage(targetPage) {
  const listEl = quranReaderDom.ayahList;
  const peekEl = quranReaderDom.swipePeek;
  const pageAyahs = getAyahsOnPage(targetPage);
  if (!listEl || !peekEl || !pageAyahs.length) {
    renderQuranPage(targetPage, null);
    return;
  }
  const prevPage = quranCurrentPage;
  const key = quranSwipeState.peekCacheKey;
  const nextAyahOrder = Array.isArray(quranSwipeState.peekAyahs) ? quranSwipeState.peekAyahs : [];
  const peekEntry = {
    frag: moveChildrenToFragment(peekEl),
    ayahOrder: nextAyahOrder,
    isOpeningPage: peekEl.classList.contains('is-opening-page'),
    isFullPage: peekEl.classList.contains('is-full-page'),
    base: getStyleProp(peekEl, '--quran-mushaf-base'),
    fit: getStyleProp(peekEl, '--quran-mushaf-fit')
  };

  if (listEl.firstChild && prevPage >= 1 && prevPage <= 604 && prevPage !== targetPage) {
    if (quranHifzState.enabled) {
      applyQuranHifzMaskToContainer(listEl, quranCurrentPageAyahs, false);
    }
    const prevMarkers = listEl.querySelectorAll('.quran-verse-marker');
    for (let i = 0; i < prevMarkers.length; i += 1) {
      prevMarkers[i].disabled = true;
      prevMarkers[i].setAttribute('tabindex', '-1');
    }
    stashContainerPageToCache(listEl, prevPage, quranCurrentPageAyahs, key);
  }

  peekEl.classList.add('hidden');
  peekEl.style.top = '';
  peekEl.style.transform = '';

  ensureQuranContainerClickDelegation(listEl);
  quranCurrentPage = targetPage;
  if (quranHifzState.page !== targetPage) {
    quranHifzState.page = targetPage;
    quranHifzState.revealedMap.clear();
  }

  applyCachedPageEntry(listEl, peekEntry);
  const nextMarkers = listEl.querySelectorAll('.quran-verse-marker');
  for (let i = 0; i < nextMarkers.length; i += 1) {
    nextMarkers[i].removeAttribute('tabindex');
  }
  quranCurrentPageAyahs = nextAyahOrder;
  if (quranHifzState.enabled) {
    applyQuranHifzMaskToContainer(listEl, nextAyahOrder, true);
  }

  syncQuranPageChrome(targetPage, pageAyahs, null);
  if (quranReaderDom.scroll) {
    quranLastFitWidth = Number(quranReaderDom.scroll.clientWidth) || 0;
    quranReaderDom.scroll.scrollTop = 0;
  }
  if (!peekEntry.base) {
    fitQuranMushafLines(listEl, targetPage);
  }

  const initialRef = { surah: pageAyahs[0].s, ayah: pageAyahs[0].a };
  quranOpenBookRef = { ...initialRef };
  setQuranCurrentRef(initialRef, true);
  syncQuranHifzUI();
  pruneQuranSwipeDomCache(targetPage);
  scheduleAdjacentPrewarm(targetPage);
}

function finishSwipeAnimation(targetPage) {
  clearSwipeAnimTimer();
  if (quranSwipeState.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(quranSwipeState.rafId);
    quranSwipeState.rafId = 0;
  }
  const listEl = quranReaderDom.ayahList;
  const peekEl = quranReaderDom.swipePeek;
  const peekPage = quranSwipeState.peekPage;
  const peekAyahs = quranSwipeState.peekAyahs;
  const peekCacheKey = quranSwipeState.peekCacheKey;
  const canCommitPeek = Boolean(
    targetPage >= 1 && targetPage <= 604
    && targetPage === peekPage
    && peekEl && peekEl.firstChild
    && peekCacheKey && peekCacheKey === syncQuranSwipeCacheKey()
  );

  if (listEl) {
    listEl.classList.remove('is-swipe-animating', 'is-swiping');
    listEl.style.transition = '';
    listEl.style.transform = '';
  }
  if (peekEl) {
    peekEl.classList.remove('is-swipe-animating');
    peekEl.style.transition = '';
    peekEl.style.transform = '';
    peekEl.style.top = '';
  }

  if (canCommitPeek) {
    quranSwipeState.mode = 'idle';
    commitSwipedPeekPage(targetPage);
    quranSwipeState.dir = 0;
    quranSwipeState.peekPage = 0;
    quranSwipeState.peekAyahs = null;
    quranSwipeState.peekCacheKey = '';
    quranSwipeState.lastDx = 0;
    return;
  }

  if (peekEl) {
    if (peekPage > 0 && peekEl.firstChild && peekCacheKey && peekCacheKey === quranSwipeCacheKey) {
      stashContainerPageToCache(peekEl, peekPage, peekAyahs, peekCacheKey);
    } else {
      while (peekEl.firstChild) peekEl.removeChild(peekEl.firstChild);
    }
    peekEl.classList.add('hidden');
  }
  quranSwipeState.mode = 'idle';
  quranSwipeState.dir = 0;
  quranSwipeState.peekPage = 0;
  quranSwipeState.peekAyahs = null;
  quranSwipeState.peekCacheKey = '';
  quranSwipeState.lastDx = 0;
  if (targetPage >= 1 && targetPage <= 604) {
    renderQuranPage(targetPage, null);
  }
}

function startSwipeSettleAnimation(targetPage, exitDir) {
  if (quranSwipeState.rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(quranSwipeState.rafId);
    quranSwipeState.rafId = 0;
  }
  if (prefersReducedMotion()) {
    finishSwipeAnimation(targetPage);
    return;
  }

  const width = quranSwipeState.width || 360;
  const stride = width + QURAN_SWIPE_GUTTER_PX;
  const listEl = quranReaderDom.ayahList;
  const peekEl = quranReaderDom.swipePeek;
  quranSwipeState.mode = 'animating';

  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    finishSwipeAnimation(targetPage);
  };
  quranSwipeState.onAnimDone = settle;

  if (listEl) {
    listEl.classList.add('is-swipe-animating');
    listEl.style.transition = QURAN_SWIPE_TRANSITION;
  }
  if (peekEl && quranSwipeState.peekPage > 0) {
    peekEl.classList.add('is-swipe-animating');
    peekEl.style.transition = QURAN_SWIPE_TRANSITION;
  }

  if (targetPage > 0) {
    const exitX = exitDir > 0 ? stride : -stride;
    if (listEl) listEl.style.transform = `translate3d(${fmtPx(exitX)}, 0, 0)`;
    if (peekEl) peekEl.style.transform = 'translate3d(0px, 0, 0)';
  } else {
    if (listEl) listEl.style.transform = 'translate3d(0px, 0, 0)';
    if (peekEl && quranSwipeState.peekPage > 0) {
      const resetPeekX = quranSwipeState.dir > 0 ? -stride : stride;
      peekEl.style.transform = `translate3d(${fmtPx(resetPeekX)}, 0, 0)`;
    }
  }

  const onTransitionEnd = (tEv) => {
    if (tEv && tEv.target && listEl && tEv.target !== listEl) return;
    if (tEv && tEv.propertyName && tEv.propertyName !== 'transform') return;
    if (quranSwipeState.mode === 'animating') settle();
  };
  if (listEl && typeof listEl.addEventListener === 'function') {
    listEl.addEventListener('transitionend', onTransitionEnd);
    quranSwipeState.animEndCleanup = () => {
      if (typeof listEl.removeEventListener === 'function') {
        listEl.removeEventListener('transitionend', onTransitionEnd);
      }
    };
  }
  quranSwipeState.animTimer = setTimeout(() => {
    if (quranSwipeState.mode === 'animating') settle();
  }, QURAN_SWIPE_ANIM_MS + 20);
}

function onQuranTouchStart(ev) {
  if (quranSwipeState.mode === 'animating' && typeof quranSwipeState.onAnimDone === 'function') {
    const settle = quranSwipeState.onAnimDone;
    clearSwipeAnimTimer();
    settle();
  }
  cancelAdjacentPrewarm();
  if (!canStartQuranSwipe(ev)) {
    quranSwipeState.mode = 'idle';
    return;
  }
  const pt = getSwipeTouchPoint(ev, false);
  if (!pt) return;
  const ts = getSwipeEventTimestamp(ev);
  quranSwipeState.mode = 'pending';
  quranSwipeState.startX = Number(pt.clientX) || 0;
  quranSwipeState.startY = Number(pt.clientY) || 0;
  quranSwipeState.lastX = quranSwipeState.startX;
  quranSwipeState.lastDx = 0;
  quranSwipeState.pendingDx = 0;
  quranSwipeState.lastMoveTime = ts;
  quranSwipeState.velBaseTime = ts;
  quranSwipeState.velBaseX = quranSwipeState.startX;
  quranSwipeState.width = getSwipeContainerWidth();
  quranSwipeState.dir = 0;
  quranSwipeState.peekPage = 0;
  quranSwipeState.peekAyahs = null;
  quranSwipeState.peekCacheKey = '';
}

function onQuranTouchMove(ev) {
  if (quranSwipeState.mode === 'idle' || quranSwipeState.mode === 'scroll' || quranSwipeState.mode === 'animating') return;
  if (ev && ev.touches && ev.touches.length > 1) {
    resetQuranSwipeState();
    return;
  }
  const pt = getSwipeTouchPoint(ev, false);
  if (!pt) return;
  const x = Number(pt.clientX) || 0;
  const y = Number(pt.clientY) || 0;
  const dx = x - quranSwipeState.startX;
  const dy = y - quranSwipeState.startY;
  const ts = getSwipeEventTimestamp(ev);

  let enteredSwipe = false;
  if (quranSwipeState.mode === 'pending') {
    if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
      quranSwipeState.mode = 'scroll';
      return;
    }
    if (Math.abs(dx) <= 10 || Math.abs(dx) <= Math.abs(dy) * 1.25) {
      return;
    }
    quranSwipeState.mode = 'swipe';
    enteredSwipe = true;
    if (quranReaderDom.ayahList) {
      quranReaderDom.ayahList.classList.remove('is-swipe-animating');
      quranReaderDom.ayahList.classList.add('is-swiping');
      quranReaderDom.ayahList.style.transition = '';
    }
    prepareSwipePeekForDir(dx > 0 ? 1 : -1);
  }

  if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();

  if (dx !== 0) {
    const newDir = dx > 0 ? 1 : -1;
    if (newDir !== quranSwipeState.dir) {
      prepareSwipePeekForDir(newDir);
    }
  }

  if (ts - quranSwipeState.velBaseTime > 90) {
    quranSwipeState.velBaseTime = quranSwipeState.lastMoveTime;
    quranSwipeState.velBaseX = quranSwipeState.lastX;
  }
  quranSwipeState.lastX = x;
  quranSwipeState.lastDx = dx;
  quranSwipeState.lastMoveTime = ts;

  if (enteredSwipe) applySwipeTransforms(dx);
  else scheduleSwipeTransform(dx);
}

function onQuranTouchEnd(ev) {
  if (quranSwipeState.mode !== 'swipe') {
    if (quranSwipeState.mode !== 'animating') quranSwipeState.mode = 'idle';
    return;
  }
  quranSuppressTapUntilMs = Date.now() + 200;
  const pt = getSwipeTouchPoint(ev, true);
  const endX = pt ? (Number(pt.clientX) || 0) : quranSwipeState.lastX;
  const dx = pt ? (endX - quranSwipeState.startX) : quranSwipeState.lastDx;
  const ts = getSwipeEventTimestamp(ev);
  const dt = ts - quranSwipeState.velBaseTime;
  const sinceLastMove = ts - quranSwipeState.lastMoveTime;
  const vel = (dt > 0 && sinceLastMove <= 120 && (endX - quranSwipeState.velBaseX) * dx > 0)
    ? Math.abs(endX - quranSwipeState.velBaseX) / dt
    : 0;

  const width = quranSwipeState.width || 360;
  const commitDist = Math.max(56, width * 0.22);
  const shouldCommit = quranSwipeState.peekPage >= 1 && quranSwipeState.peekPage <= 604
    && (Math.abs(dx) >= commitDist || (Math.abs(dx) >= 24 && vel >= 0.35))
    && (dx * quranSwipeState.dir > 0);
  const targetPage = shouldCommit ? quranSwipeState.peekPage : 0;
  startSwipeSettleAnimation(targetPage, quranSwipeState.dir);
}

function onQuranTouchCancel() {
  if (quranSwipeState.mode !== 'swipe') {
    if (quranSwipeState.mode !== 'animating') quranSwipeState.mode = 'idle';
    return;
  }
  quranSuppressTapUntilMs = Date.now() + 200;
  startSwipeSettleAnimation(0, quranSwipeState.dir);
}

export function animateQuranPageStep(dir) {
  if (!quranMushafData) return false;
  const stepDir = dir > 0 ? 1 : -1;
  if (quranSwipeState.mode === 'animating' && typeof quranSwipeState.onAnimDone === 'function') {
    const settle = quranSwipeState.onAnimDone;
    clearSwipeAnimTimer();
    settle();
  }
  const targetPage = quranCurrentPage + stepDir;
  if (targetPage < 1 || targetPage > 604) return false;

  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    renderQuranPage(targetPage, null);
    return true;
  }

  cancelAdjacentPrewarm();
  quranSwipeState.width = getSwipeContainerWidth();
  const listEl = quranReaderDom.ayahList;
  const peekEl = quranReaderDom.swipePeek;
  if (!listEl || !peekEl) {
    renderQuranPage(targetPage, null);
    return true;
  }

  listEl.classList.remove('is-swipe-animating');
  listEl.classList.add('is-swiping');
  listEl.style.transition = '';
  listEl.style.transform = 'translate3d(0px, 0, 0)';
  prepareSwipePeekForDir(stepDir);
  if (quranSwipeState.peekPage !== targetPage) {
    renderQuranPage(targetPage, null);
    return true;
  }

  quranSwipeState.mode = 'animating';
  let settled = false;
  const settleEarly = () => {
    if (settled) return;
    settled = true;
    finishSwipeAnimation(targetPage);
  };
  quranSwipeState.onAnimDone = settleEarly;

  // Two rAF ticks ensure the starting offscreen transform is painted before starting the transition.
  quranSwipeState.rafId = requestAnimationFrame(() => {
    quranSwipeState.rafId = 0;
    if (quranSwipeState.mode !== 'animating' || settled) return;
    quranSwipeState.rafId = requestAnimationFrame(() => {
      quranSwipeState.rafId = 0;
      if (quranSwipeState.mode !== 'animating' || settled) return;
      settled = true;
      startSwipeSettleAnimation(targetPage, stepDir);
    });
  });
  return true;
}

export function bindQuranSwipeEvents() {
  const scrollEl = quranReaderDom.scroll;
  if (!scrollEl || scrollEl._quranSwipeBound) return;
  scrollEl._quranSwipeBound = true;
  scrollEl.addEventListener('touchstart', onQuranTouchStart, { passive: true });
  scrollEl.addEventListener('touchmove', onQuranTouchMove, { passive: false });
  scrollEl.addEventListener('touchend', onQuranTouchEnd, { passive: true });
  scrollEl.addEventListener('touchcancel', onQuranTouchCancel, { passive: true });
}

export function closeQuranReader(opts = {}) {
  closeAyahView({ skipRestore: true });
  resetQuranSwipeState();
  clearQuranSwipeDomCache();
  setQuranLoadProgressVisible(false);
  closeQuranSearchOverlay();
  if (quranHifzState.enabled) {
    quranHifzState.enabled = false;
    applyQuranHifzMask();
  }
  quranReaderDom.root.classList.add('hidden');
  quranReaderDom.root.setAttribute('aria-hidden', 'true');
  syncQuranHifzUI();
  if (typeof closePriorJuzPopover === 'function') closePriorJuzPopover();
  if (!(opts && opts.skipHostCallback) && typeof window !== 'undefined' && window.RutinitasQuranHost && typeof window.RutinitasQuranHost.closeReader === 'function') {
    window.RutinitasQuranHost.closeReader();
    return;
  }
  if (!(opts && opts.skipNavSync) && typeof syncBottomNavPill === 'function') syncBottomNavPill();
}

if (typeof window !== 'undefined') {
  window.__nativeOpenQuranReader = (targetObj, opts = {}) => {
    if (targetObj && typeof targetObj === 'object' && !Array.isArray(targetObj)) {
      const { homeSpanMeta, ...highlightPayload } = targetObj;
      window.__NATIVE_QURAN_TARGET__ = highlightPayload;
      const mergedOpts = { ...(opts && typeof opts === 'object' ? opts : {}) };
      if (!mergedOpts.homeSpanMeta && homeSpanMeta && typeof homeSpanMeta === 'object') {
        mergedOpts.homeSpanMeta = homeSpanMeta;
      }
      return openQuranReader(mergedOpts);
    }
    return openQuranReader(opts && typeof opts === 'object' ? opts : {});
  };
  window.__nativeCloseQuranReader = () => {
    closeQuranReader({ skipNavSync: true, skipHostCallback: true });
  };
}

export function parseQuranPageJump(rawValue) {
  const trimmed = String(rawValue || '').trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  return Number(trimmed);
}

export function jumpToQuranPage() {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const raw = quranReaderDom.pageJumpInput ? quranReaderDom.pageJumpInput.value : '';
  const pg = parseQuranPageJump(raw);
  if (pg === null) {
    showQuranSearchFeedback(isEn
      ? 'Enter a page number between 1 and 604.'
      : 'Isi nomor halaman antara 1 sampai 604.');
    return;
  }
  if (pg < 1 || pg > 604) {
    showQuranSearchFeedback(isEn
      ? 'Page number must be between 1 and 604.'
      : 'Nomor halaman harus di antara 1 sampai 604.');
    return;
  }
  renderQuranPage(pg, null);
  if (quranReaderDom.pageJumpInput) quranReaderDom.pageJumpInput.value = '';
  showQuranSearchFeedback('');
  closeQuranSearchOverlay();
}

export function parseQuranJumpReference(rawValue, selectedSurah = quranCurrentRef.surah) {
  const trimmed = String(rawValue || '').trim();
  const match = trimmed.match(/^(\d{1,3})(?:(?:\s*[:.,/\-]\s*|\s+)(\d{1,3}))?$/u);
  if (!match) return null;
  return match[2] === undefined
    ? { surah: Number(selectedSurah), ayah: Number(match[1]) }
    : { surah: Number(match[1]), ayah: Number(match[2]) };
}

export function jumpToQuranReference() {
  const isEn = normalizeLang(store.getState() && store.getState().language) === 'en';
  const reference = parseQuranJumpReference(quranReaderDom.jumpInput.value);
  if (!reference) {
    showQuranSearchFeedback(isEn
      ? 'Enter an ayah number or surah and ayah (e.g., 15 or 19,1).'
      : 'Isi nomor ayat atau surah dan ayat (contoh: 15 atau 19,1).');
    return;
  }
  const surahNum = reference.surah;
  const ayahNum = reference.ayah;
  if (surahNum < 1 || surahNum > 114 || ayahNum < 1 || ayahNum > SURAHS_114[surahNum - 1].ayahs) {
    showQuranSearchFeedback(isEn
      ? 'Surah or ayah number is not available.'
      : 'Nomor surah atau ayat tidak tersedia.');
    return;
  }
  const targetPg = estimatePageForSurahAyah(surahNum, ayahNum);
  renderQuranPage(targetPg, { surah: surahNum, ayah: ayahNum });
  quranReaderDom.jumpInput.value = '';
  showQuranSearchFeedback('');
  closeQuranSearchOverlay();
}

export function setBottomNavVisualView(view) {
  driveBottomNavVisual(view);
}

export function syncBottomNavPill() {
  syncBottomNavVisual();
}

export function scheduleQuranScrollSync() {
  if (!quranMushafData || quranReaderDom.root.classList.contains('hidden')) return;
  if (quranHifzState.enabled) return;
  if (quranSwipeState.mode === 'swipe' || quranSwipeState.mode === 'animating') return;
  if (Date.now() < quranSuppressScrollSyncUntilMs) return;
  if (quranScrollTimer) clearTimeout(quranScrollTimer);
  quranScrollTimer = setTimeout(() => {
    quranScrollTimer = null;
    if (quranHifzState.enabled || Date.now() < quranSuppressScrollSyncUntilMs) return;
    const visibleTop = quranReaderDom.scroll.getBoundingClientRect().top + 8;
    const ayahs = quranReaderDom.ayahList.querySelectorAll('.quran-ayah');
    let visible = null;
    for (let i = 0; i < ayahs.length; i++) {
      if (ayahs[i].getBoundingClientRect().bottom > visibleTop) { visible = ayahs[i]; break; }
    }
    if (visible) {
      const nextRef = { surah: Number(visible.dataset.surah), ayah: Number(visible.dataset.ayah) };
      quranOpenBookRef = { ...nextRef };
      setQuranCurrentRef(nextRef);
    }
  }, 180);
}

export function suppressQuranReaderTapFor(ms = 350) {
  quranSuppressTapUntilMs = Math.max(quranSuppressTapUntilMs, Date.now() + ms);
}

export function isAyahHiddenInHifz(surah, ayah) {
  if (!quranHifzState.enabled) return false;
  const key = `${Number(surah)}:${Number(ayah)}`;
  const entry = quranCurrentPageAyahs.find((e) => e.key === key);
  if (!entry) return false;
  return getAyahEffectiveVisibleCount(entry) < entry.words.length;
}

export function captureQuranReaderSnapshot() {
  return {
    page: quranCurrentPage,
    scrollTop: quranReaderDom.scroll ? (Number(quranReaderDom.scroll.scrollTop) || 0) : 0,
    ref: { ...quranCurrentRef },
    openBookRef: { ...quranOpenBookRef },
    hifzEnabled: Boolean(quranHifzState.enabled),
    hifzStyle: quranHifzState.style,
    hifzMode: quranHifzState.mode,
    hifzPage: quranHifzState.page,
    revealedEntries: Array.from(quranHifzState.revealedMap.entries())
  };
}

export function syncQuranHeaderChromeAfterAyahView() {
  const pageAyahs = getAyahsOnPage(quranCurrentPage);
  if (pageAyahs && pageAyahs.length > 0) {
    syncQuranPageChrome(quranCurrentPage, pageAyahs, null);
  }
  syncQuranHifzUI();
}

export function restoreQuranReaderSnapshot(snap) {
  if (!snap) return;
  quranHifzState.enabled = Boolean(snap.hifzEnabled);
  quranHifzState.style = normalizeHifzStyle(snap.hifzStyle);
  quranHifzState.mode = normalizeHifzMode(snap.hifzMode);
  quranHifzState.page = Number(snap.hifzPage) || snap.page || quranCurrentPage;
  quranHifzState.revealedMap = new Map(Array.isArray(snap.revealedEntries) ? snap.revealedEntries : []);
  if (snap.page && snap.page !== quranCurrentPage) {
    renderQuranPage(snap.page, snap.ref || null);
  } else {
    quranOpenBookRef = snap.openBookRef ? { ...snap.openBookRef } : { ...quranOpenBookRef };
    applyQuranHifzMask();
    syncQuranHeaderChromeAfterAyahView();
  }
  if (quranReaderDom.scroll) {
    quranReaderDom.scroll.scrollTop = Number(snap.scrollTop) || 0;
  }
}
