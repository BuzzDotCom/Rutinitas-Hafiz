/**
 * Lazy, per-surah runtime loader for QUL translations, WBW glosses, and Mutashabihat.
 * Kept strictly out of the initial JS bundle and service-worker precache.
 */

const trCache = new Map();       // `${lang}:${surah}` -> { [ayah]: { t, f? } }
const trPromises = new Map();
const wbwCache = new Map();      // `${lang}:${surah}` -> { [ayah]: { [wordIdx1Based]: gloss } }
const wbwPromises = new Map();
let mutCache = null;             // { phrases, phraseVerses }
let mutPromise = null;

function normLang(lang) {
  return lang === 'en' ? 'en' : 'id';
}

function fetchJson(url) {
  return fetch(url, { cache: 'force-cache' }).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
    return res.json();
  });
}

export function getCachedSurahTranslation(lang, surah) {
  return trCache.get(`${normLang(lang)}:${Number(surah)}`) || null;
}

export function ensureSurahTranslation(lang, surah) {
  const l = normLang(lang);
  const s = Number(surah);
  if (!Number.isInteger(s) || s < 1 || s > 114) return Promise.resolve({});
  const key = `${l}:${s}`;
  if (trCache.has(key)) return Promise.resolve(trCache.get(key));
  if (trPromises.has(key)) return trPromises.get(key);
  const p = fetchJson(`qul/tr/${l}/${s}.json`)
    .then((data) => {
      const safe = (data && typeof data === 'object') ? data : {};
      trCache.set(key, safe);
      trPromises.delete(key);
      return safe;
    })
    .catch((err) => {
      trPromises.delete(key);
      throw err;
    });
  trPromises.set(key, p);
  return p;
}

export function getCachedSurahWbw(lang, surah) {
  return wbwCache.get(`${normLang(lang)}:${Number(surah)}`) || null;
}

export function ensureSurahWbw(lang, surah) {
  const l = normLang(lang);
  const s = Number(surah);
  if (!Number.isInteger(s) || s < 1 || s > 114) return Promise.resolve({});
  const key = `${l}:${s}`;
  if (wbwCache.has(key)) return Promise.resolve(wbwCache.get(key));
  if (wbwPromises.has(key)) return wbwPromises.get(key);
  const p = fetchJson(`qul/wbw/${l}/${s}.json`)
    .then((data) => {
      const safe = (data && typeof data === 'object') ? data : {};
      wbwCache.set(key, safe);
      wbwPromises.delete(key);
      return safe;
    })
    .catch((err) => {
      wbwPromises.delete(key);
      throw err;
    });
  wbwPromises.set(key, p);
  return p;
}

export function getCachedMutashabihat() {
  return mutCache;
}

export function ensureMutashabihat() {
  if (mutCache) return Promise.resolve(mutCache);
  if (mutPromise) return mutPromise;
  mutPromise = Promise.all([
    fetchJson('qul/mutashabihat/phrases.json'),
    fetchJson('qul/mutashabihat/phrase_verses.json')
  ])
    .then(([phrases, phraseVerses]) => {
      mutCache = {
        phrases: (phrases && typeof phrases === 'object') ? phrases : {},
        phraseVerses: (phraseVerses && typeof phraseVerses === 'object') ? phraseVerses : {}
      };
      mutPromise = null;
      return mutCache;
    })
    .catch((err) => {
      mutPromise = null;
      throw err;
    });
  return mutPromise;
}

export function ensureAyahInspectionData(lang, surah) {
  return Promise.all([
    ensureSurahTranslation(lang, surah),
    ensureSurahWbw(lang, surah),
    ensureMutashabihat()
  ]).then(([trMap, wbwMap, mut]) => ({ trMap, wbwMap, mut }));
}
