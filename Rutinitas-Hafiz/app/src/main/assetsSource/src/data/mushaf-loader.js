import { QURAN_DEFAULT_BASMALA } from '../state/constants.js';
import { SURAHS_114 } from './mushaf.js';

export let quranMushafData = null;

export let quranLoadPromise = null;

export function getMushafPageLines(page) {
  if (typeof quranMushafData === 'undefined' || !quranMushafData || !Array.isArray(quranMushafData.pages)) return null;
  const pg = Math.max(1, Math.min(604, Math.round(Number(page) || 1)));
  const lines = quranMushafData.pages[pg - 1];
  return Array.isArray(lines) && lines.length ? lines : null;
}

export function getMushafAyahLineNums(lines) {
  if (!Array.isArray(lines)) return [];
  return lines
    .filter((line) => line && line.t === 'ayah' && Array.isArray(line.w) && line.w.length > 0)
    .map((line) => Number(line.n))
    .sort((a, b) => a - b);
}

export function parseQuranMushafAsset(rawText, options) {
  const strict = !options || options.strict !== false;
  const isEn = Boolean(options && options.lang === 'en');
  if (typeof rawText !== 'string' || !rawText) {
    throw new Error(isEn ? 'Offline mushaf data is empty.' : 'Data mushaf offline kosong.');
  }
  const cleanText = rawText.charCodeAt(0) === 0xFEFF ? rawText.slice(1) : rawText;
  let parsed;
  try {
    parsed = JSON.parse(cleanText);
  } catch (_) {
    throw new Error(isEn ? 'Invalid offline mushaf JSON format.' : 'Format JSON mushaf offline tidak valid.');
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.pages) || parsed.pages.length !== 604) {
    throw new Error(isEn ? 'Mushaf page count does not match metadata (must be 604).' : 'Jumlah halaman mushaf tidak sesuai metadata (harus 604).');
  }
  if (strict) {
    for (let p = 0; p < 604; p += 1) {
      const lines = parsed.pages[p];
      if (!Array.isArray(lines) || !lines.length) {
        throw new Error(isEn ? `Mushaf page ${p + 1} is empty or invalid.` : `Halaman mushaf ${p + 1} kosong atau tidak valid.`);
      }
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (!line || !Number.isInteger(Number(line.n)) || Number(line.n) < 1) {
          throw new Error(isEn ? `Invalid line number on page ${p + 1}.` : `Nomor baris tidak valid pada halaman ${p + 1}.`);
        }
        if (line.t === 'surah_name') {
          const s = Number(line.s);
          if (!Number.isInteger(s) || s < 1 || s > 114) {
            throw new Error(isEn ? `Invalid surah number on page ${p + 1}.` : `Nomor surah tidak valid pada halaman ${p + 1}.`);
          }
        } else if (line.t === 'basmallah') {
          // valid header line
        } else if (line.t === 'ayah') {
          if (!Array.isArray(line.w) || !line.w.length) {
            throw new Error(isEn ? `Empty word list on page ${p + 1} line ${line.n}.` : `Daftar kata kosong pada halaman ${p + 1} baris ${line.n}.`);
          }
          for (let k = 0; k < line.w.length; k += 1) {
            const word = line.w[k];
            const s = Array.isArray(word) ? Number(word[0]) : 0;
            const a = Array.isArray(word) ? Number(word[1]) : 0;
            const txt = Array.isArray(word) ? word[2] : '';
            if (!Number.isInteger(s) || s < 1 || s > 114 || !Number.isInteger(a) || a < 1 || a > SURAHS_114[s - 1].ayahs || typeof txt !== 'string' || !txt) {
              throw new Error(isEn ? `Invalid word data on page ${p + 1} line ${line.n}.` : `Data kata tidak valid pada halaman ${p + 1} baris ${line.n}.`);
            }
          }
        } else {
          throw new Error(isEn ? `Unknown line type on page ${p + 1}.` : `Jenis baris tidak dikenal pada halaman ${p + 1}.`);
        }
      }
    }
  }
  const meta = parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {};
  return {
    meta: {
      name: String(meta.name || 'QCF V2 (1421H print)'),
      script: String(meta.script || 'KFGQPC Hafs'),
      basmala: typeof meta.basmala === 'string' && meta.basmala.trim() ? meta.basmala.trim() : QURAN_DEFAULT_BASMALA
    },
    pages: parsed.pages
  };
}

function parseQuranMushafOffMainThread(rawText, lang) {
  const isDev = typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
  const isEn = lang === 'en';
  if (isDev || typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(parseQuranMushafAsset(rawText, { strict: isDev, lang: isEn ? 'en' : 'id' }));
  }
  return new Promise((resolve) => {
    let worker = null;
    let url = '';
    const cleanup = () => {
      if (worker) { try { worker.terminate(); } catch (_) {} worker = null; }
      if (url) { try { URL.revokeObjectURL(url); } catch (_) {} url = ''; }
    };
    try {
      const src = 'self.onmessage=function(e){try{var t=e.data;if(t&&t.charCodeAt(0)===0xFEFF)t=t.slice(1);var p=JSON.parse(t);self.postMessage({ok:true,data:p});}catch(err){self.postMessage({ok:false});}};';
      url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      worker = new Worker(url);
      worker.onmessage = (ev) => {
        cleanup();
        const msg = ev && ev.data;
        if (msg && msg.ok && msg.data && Array.isArray(msg.data.pages) && msg.data.pages.length === 604) {
          const meta = msg.data.meta && typeof msg.data.meta === 'object' ? msg.data.meta : {};
          resolve({
            meta: {
              name: String(meta.name || 'QCF V2 (1421H print)'),
              script: String(meta.script || 'KFGQPC Hafs'),
              basmala: typeof meta.basmala === 'string' && meta.basmala.trim() ? meta.basmala.trim() : QURAN_DEFAULT_BASMALA
            },
            pages: msg.data.pages
          });
        } else {
          resolve(parseQuranMushafAsset(rawText, { strict: false, lang: isEn ? 'en' : 'id' }));
        }
      };
      worker.onerror = () => { cleanup(); resolve(parseQuranMushafAsset(rawText, { strict: false, lang: isEn ? 'en' : 'id' })); };
      worker.postMessage(rawText);
    } catch (_) {
      cleanup();
      resolve(parseQuranMushafAsset(rawText, { strict: false, lang: isEn ? 'en' : 'id' }));
    }
  });
}

export async function ensureQuranAssetsLoaded(lang = 'id') {
  if (quranMushafData) return quranMushafData;
  const isEn = lang === 'en';
  if (!quranLoadPromise) {
    quranLoadPromise = fetch('quran-mushaf.json', { cache: 'force-cache' })
      .then((response) => {
        if (!response.ok) {
          throw new Error(isEn ? `Offline mushaf failed to open (${response.status}).` : `Mushaf offline gagal dibuka (${response.status}).`);
        }
        return response.text();
      })
      .then((rawText) => {
        return parseQuranMushafOffMainThread(rawText, isEn ? 'en' : 'id');
      })
      .then((parsed) => {
        quranMushafData = parsed;
        return quranMushafData;
      })
      .catch((error) => {
        quranLoadPromise = null;
        throw error;
      });
  }
  return quranLoadPromise;
}
