import { dom, quranReaderDom } from './dom-refs.js';
import { uiState } from '../state/store.js';

export const NAV_ORDER = { home: 0, schedule: 1, hifz: 2, prayer: 3, system: 4, quran: 5 };

export function getRealCurrentNavView() {
  const quranOpen = quranReaderDom.root && !quranReaderDom.root.classList.contains('hidden');
  const overlayOpen = dom.settingsOverlay && !dom.settingsOverlay.classList.contains('hidden');
  return quranOpen ? 'quran' : (overlayOpen ? uiState.activeSettingsCategory : 'home');
}

export function driveBottomNavVisual(view) {
  const idx = Object.prototype.hasOwnProperty.call(NAV_ORDER, view) ? NAV_ORDER[view] : 0;
  const sliderEl = dom.navPillSlider;
  const nextTransform = `translate3d(${idx * 100}%, 0, 0)`;
  if (sliderEl && sliderEl.style && sliderEl.style.transform !== nextTransform) {
    sliderEl.style.transform = nextTransform;
  }
  const btns = (dom.navPillBtns && dom.navPillBtns.length)
    ? dom.navPillBtns
    : (typeof document !== 'undefined' ? Array.from(document.querySelectorAll('#appBottomNav .nav-pill-btn')) : []);
  for (let i = 0; i < btns.length; i += 1) {
    const b = btns[i];
    const isActive = Boolean(b && b.dataset && b.dataset.navView === view);
    if (b && b.classList && b.classList.contains('is-active') !== isActive) {
      b.classList.toggle('is-active', isActive);
    }
    if (b && typeof b.setAttribute === 'function') {
      const hasAttr = b.getAttribute('aria-current') === 'page';
      if (isActive && !hasAttr) b.setAttribute('aria-current', 'page');
      else if (!isActive && hasAttr) b.removeAttribute('aria-current');
    }
  }
}

export function syncBottomNavVisual() {
  driveBottomNavVisual(getRealCurrentNavView());
}
