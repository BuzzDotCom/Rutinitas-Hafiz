import { normalizeLang, t } from './core.js';

export {
  SUPPORTED_LANGUAGES,
  normalizeLang,
  isEnLang,
  getPrayerLabel,
  getDayName,
  getMonthName,
  formatDurationMins,
  formatProfileDisplayName,
  formatGpsLabelDisplay,
  t
} from './core.js';

let lastAppliedDomLang = null;

export function applyStaticDomTranslations(lang, force = false, scopeEl = null) {
  const safeLang = normalizeLang(lang);
  if (typeof document === 'undefined' || !document.documentElement) return false;

  document.documentElement.lang = safeLang;
  if (typeof document.documentElement.setAttribute === 'function') {
    document.documentElement.setAttribute('lang', safeLang);
  }

  if (!force && lastAppliedDomLang === safeLang) return false;
  lastAppliedDomLang = safeLang;

  document.title = t(safeLang, 'app.title');

  const roots = Array.isArray(scopeEl)
    ? scopeEl.filter(Boolean)
    : [scopeEl || document];

  const forEachAttrMatch = (attr, cb) => {
    const sel = `[${attr}]`;
    for (let i = 0; i < roots.length; i += 1) {
      const root = roots[i];
      if (!root) continue;
      if (root !== document && typeof root.getAttribute === 'function' && root.getAttribute(attr) !== null) {
        cb(root);
      }
      if (typeof root.querySelectorAll === 'function') {
        root.querySelectorAll(sel).forEach(cb);
      }
    }
  };

  forEachAttrMatch('data-i18n', (el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key && el.textContent !== val) {
      el.textContent = val;
    }
  });

  forEachAttrMatch('data-i18n-placeholder', (el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key) {
      el.placeholder = val;
      if (typeof el.setAttribute === 'function') el.setAttribute('placeholder', val);
    }
  });

  forEachAttrMatch('data-i18n-aria', (el) => {
    const key = el.getAttribute('data-i18n-aria');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key && typeof el.setAttribute === 'function') {
      el.setAttribute('aria-label', val);
    }
  });

  return true;
}
