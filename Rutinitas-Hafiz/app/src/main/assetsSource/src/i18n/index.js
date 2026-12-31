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

export function applyStaticDomTranslations(lang, force = false) {
  const safeLang = normalizeLang(lang);
  if (typeof document === 'undefined' || !document.documentElement) return false;

  document.documentElement.lang = safeLang;
  if (typeof document.documentElement.setAttribute === 'function') {
    document.documentElement.setAttribute('lang', safeLang);
  }

  if (!force && lastAppliedDomLang === safeLang) return false;
  lastAppliedDomLang = safeLang;

  document.title = t(safeLang, 'app.title');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key && el.textContent !== val) {
      el.textContent = val;
    }
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key) {
      el.placeholder = val;
      if (typeof el.setAttribute === 'function') el.setAttribute('placeholder', val);
    }
  });

  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key && typeof el.setAttribute === 'function') {
      el.setAttribute('aria-label', val);
    }
  });

  return true;
}
