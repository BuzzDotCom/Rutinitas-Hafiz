/**
 * Pure word-level Mutashabihat phrase alignment & semantic diff engine.
 *
 * All 6,236 ayahs in quran-mushaf.json (1421H) align 1-to-1 with QUL's
 * 1-indexed word numbering (excluding end-of-ayah markers).
 *
 * Diff states for phrase words:
 *   - 'exact'   : strict match ignoring only waqf/pause marks, tatweel (ـ), and stray spaces.
 *   - 'trap'    : same consonantal skeleton (harakat stripped, أ/إ/آ/ٱ -> ا only; distinct letters
 *                 like ت/ي or ة/ه preserved), OR exact strict word transposed/reordered in span.
 *   - 'diff'    : different, extra, or missing word inside the phrase range.
 *   - 'context' : outer surrounding boundary words outside [from, to] (neutral muted text).
 */

const AYAH_MARKER_RE = /^[\u06dd\u0660-\u0669]+$/u;
// Waqf/pause/annotation marks + tatweel + whitespace (preserves harakat & hamza seats أ/إ/آ/ٱ)
const WAQF_AND_TATWEEL_RE = /[\u0615-\u061a\u0640\u06d6-\u06dc\u06df\u06e0\u06e2-\u06e8\u06ea-\u06ed\s]+/gu;
// Harakat/diacritics + waqf/pause marks + tatweel + whitespace (for consonantal skeleton)
const HARAKAT_AND_WAQF_RE = /[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed\s]+/gu;
const ALEF_SEATS_RE = /[أإآٱ]/gu;

let cachedMushafRef = null;
let ayahArabicIndex = null;

export function isAyahMarkerToken(wordText) {
  return AYAH_MARKER_RE.test(String(wordText || '').trim());
}

/**
 * Strict comparison normalizer: ignores ONLY waqf/pause marks, tatweel `ـ`, and stray spaces.
 * Keeps all harakat and hamza seats (`أ/إ/آ/ٱ`).
 */
export function normalizeStrict(word) {
  return String(word || '').replace(WAQF_AND_TATWEEL_RE, '');
}

/**
 * Skeleton comparison normalizer: strips harakat/waqf/tatweel and folds ONLY `أ/إ/آ/ٱ` -> `ا`.
 * Deliberately does NOT fold distinct letters such as `ت/ي`, `ة/ه`, or `ى/ي`.
 */
export function normalizeSkeleton(word) {
  return String(word || '').replace(HARAKAT_AND_WAQF_RE, '').replace(ALEF_SEATS_RE, 'ا');
}

function ensureAyahArabicIndex(mushafData) {
  if (!mushafData || !Array.isArray(mushafData.pages)) return null;
  if (cachedMushafRef === mushafData && ayahArabicIndex) return ayahArabicIndex;
  const map = new Map();
  for (let p = 0; p < mushafData.pages.length; p += 1) {
    const lines = mushafData.pages[p];
    if (!Array.isArray(lines)) continue;
    for (let l = 0; l < lines.length; l += 1) {
      const line = lines[l];
      if (!line || line.t !== 'ayah' || !Array.isArray(line.w)) continue;
      for (let i = 0; i < line.w.length; i += 1) {
        const tuple = line.w[i];
        if (!Array.isArray(tuple)) continue;
        const s = Number(tuple[0]);
        const a = Number(tuple[1]);
        const txt = String(tuple[2] || '').trim();
        if (!s || !a || !txt) continue;
        const key = `${s}:${a}`;
        let rec = map.get(key);
        if (!rec) {
          rec = { words: [], marker: '', page: p + 1 };
          map.set(key, rec);
        }
        if (isAyahMarkerToken(txt)) {
          rec.marker = txt;
        } else {
          rec.words.push(txt);
        }
      }
    }
  }
  cachedMushafRef = mushafData;
  ayahArabicIndex = map;
  return map;
}

export function getAyahArabicEntry(mushafData, surah, ayah) {
  const idx = ensureAyahArabicIndex(mushafData);
  if (!idx) return null;
  return idx.get(`${Number(surah)}:${Number(ayah)}`) || null;
}

function parseAyahKey(key) {
  const parts = String(key || '').split(':');
  const s = Number(parts[0]);
  const a = Number(parts[1]);
  if (!Number.isInteger(s) || s < 1 || s > 114 || !Number.isInteger(a) || a < 1) return null;
  return { surah: s, ayah: a };
}

function clampRange(range, len) {
  if (!Array.isArray(range) || range.length < 2 || len <= 0) return null;
  const from = Math.max(1, Math.min(len, Math.floor(Number(range[0]) || 1)));
  const to = Math.max(from, Math.min(len, Math.floor(Number(range[1]) || from)));
  return [from, to];
}

/**
 * Word-level LCS diff comparing `sibWords` (sibling phrase span) against `refWords`
 * (selected ayah's phrase span). Returns an array of state tags aligned to `sibWords`:
 * `'exact' | 'trap' | 'diff'`.
 */
export function diffPhraseWords(refWords, sibWords) {
  const n = refWords.length;
  const m = sibWords.length;
  if (m === 0) return [];
  if (n === 0) return new Array(m).fill('diff');

  const refStrict = refWords.map(normalizeStrict);
  const sibStrict = sibWords.map(normalizeStrict);
  const refSkel = refWords.map(normalizeSkeleton);
  const sibSkel = sibWords.map(normalizeSkeleton);

  // 1. LCS DP on strict normalized tokens
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (refStrict[i] && refStrict[i] === sibStrict[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        const a = dp[i + 1][j];
        const b = dp[i][j + 1];
        dp[i][j] = a >= b ? a : b;
      }
    }
  }

  const states = new Array(m).fill('diff');
  const refUsed = new Uint8Array(n);
  const sibMatched = new Uint8Array(m);

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (refStrict[i] && refStrict[i] === sibStrict[j]) {
      states[j] = 'exact';
      refUsed[i] = 1;
      sibMatched[j] = 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }

  // 2. Unmatched strict tokens present elsewhere in the unmatched ref span -> transposed ('trap')
  const unmatchedStrictCounts = new Map();
  for (let r = 0; r < n; r += 1) {
    if (refUsed[r] || !refStrict[r]) continue;
    unmatchedStrictCounts.set(refStrict[r], (unmatchedStrictCounts.get(refStrict[r]) || 0) + 1);
  }
  for (let c = 0; c < m; c += 1) {
    if (sibMatched[c]) continue;
    const tok = sibStrict[c];
    const cnt = unmatchedStrictCounts.get(tok) || 0;
    if (cnt > 0) {
      states[c] = 'trap';
      sibMatched[c] = 1;
      unmatchedStrictCounts.set(tok, cnt - 1);
    }
  }

  // 3. Remaining unmatched tokens: consonantal skeleton match against any unmatched ref word -> 'trap'
  const unmatchedSkelCounts = new Map();
  for (let r = 0; r < n; r += 1) {
    if (refUsed[r] || !refSkel[r]) continue;
    unmatchedSkelCounts.set(refSkel[r], (unmatchedSkelCounts.get(refSkel[r]) || 0) + 1);
  }
  for (let c = 0; c < m; c += 1) {
    if (sibMatched[c]) continue;
    const sk = sibSkel[c];
    const cnt = unmatchedSkelCounts.get(sk) || 0;
    if (cnt > 0) {
      states[c] = 'trap';
      sibMatched[c] = 1;
      unmatchedSkelCounts.set(sk, cnt - 1);
    }
  }

  // Also flag exact same-word skeleton match against ANY ref word (e.g. duplicated subtle spelling inside span)
  // only when the sibling span contains at least one other match; otherwise keep strict 'diff' for unrelated words.
  const hasAnyExactOrTrap = states.some((st) => st !== 'diff');
  if (hasAnyExactOrTrap) {
    const allRefSkels = new Set(refSkel.filter(Boolean));
    for (let c = 0; c < m; c += 1) {
      if (states[c] === 'diff' && sibSkel[c] && allRefSkels.has(sibSkel[c])) {
        states[c] = 'trap';
      }
    }
  }

  return states;
}

/**
 * Returns a Set of 1-indexed word positions in `surah:ayah` that belong to any Mutashabihat phrase.
 */
export function getMutashabihatWordIndexSet(mutData, mushafData, surah, ayah) {
  const highlighted = new Set();
  if (!mutData || !mutData.phrases || !mutData.phraseVerses) return highlighted;
  const key = `${Number(surah)}:${Number(ayah)}`;
  const pids = mutData.phraseVerses[key];
  if (!Array.isArray(pids) || pids.length === 0) return highlighted;
  const entry = getAyahArabicEntry(mushafData, surah, ayah);
  const wordCount = entry ? entry.words.length : 0;
  for (let i = 0; i < pids.length; i += 1) {
    const phrase = mutData.phrases[String(pids[i])];
    const ranges = phrase && phrase.ayah ? phrase.ayah[key] : null;
    if (!Array.isArray(ranges)) continue;
    for (let r = 0; r < ranges.length; r += 1) {
      const clamped = wordCount > 0 ? clampRange(ranges[r], wordCount) : ranges[r];
      if (!clamped) continue;
      for (let w = clamped[0]; w <= clamped[1]; w += 1) {
        highlighted.add(w);
      }
    }
  }
  return highlighted;
}

/**
 * Builds grouped Mutashabihat comparisons for the selected ayah `surah:ayah`.
 * Sorts sibling matches with same-surah first, then mushaf order.
 */
export function buildMutashabihatGroups(mutData, mushafData, surah, ayah, getCumIndex, contextPad = 2) {
  if (!mutData || !mutData.phrases || !mutData.phraseVerses) return [];
  const sNum = Number(surah);
  const aNum = Number(ayah);
  const key = `${sNum}:${aNum}`;
  const pids = mutData.phraseVerses[key];
  if (!Array.isArray(pids) || pids.length === 0) return [];
  const selEntry = getAyahArabicEntry(mushafData, sNum, aNum);
  if (!selEntry || selEntry.words.length === 0) return [];

  const groups = [];
  for (let pIdx = 0; pIdx < pids.length; pIdx += 1) {
    const pid = String(pids[pIdx]);
    const phrase = mutData.phrases[pid];
    if (!phrase || !phrase.ayah) continue;

    const selRanges = Array.isArray(phrase.ayah[key]) ? phrase.ayah[key] : [];
    const primarySelRange = clampRange(selRanges[0], selEntry.words.length);
    if (!primarySelRange) continue;
    const refSpanWords = selEntry.words.slice(primarySelRange[0] - 1, primarySelRange[1]);

    const siblings = [];
    for (const [sibKey, rawRanges] of Object.entries(phrase.ayah)) {
      if (sibKey === key) continue;
      const parsed = parseAyahKey(sibKey);
      if (!parsed) continue;
      const sibEntry = getAyahArabicEntry(mushafData, parsed.surah, parsed.ayah);
      if (!sibEntry || sibEntry.words.length === 0) continue;
      const sibRange = clampRange(Array.isArray(rawRanges) ? rawRanges[0] : null, sibEntry.words.length);
      if (!sibRange) continue;

      const ctxStart = Math.max(1, sibRange[0] - contextPad);
      const ctxEnd = Math.min(sibEntry.words.length, sibRange[1] + contextPad);
      const sibSpanWords = sibEntry.words.slice(sibRange[0] - 1, sibRange[1]);
      const spanStates = diffPhraseWords(refSpanWords, sibSpanWords);

      const tokens = [];
      for (let w = ctxStart; w <= ctxEnd; w += 1) {
        if (w < sibRange[0] || w > sibRange[1]) {
          tokens.push({ text: sibEntry.words[w - 1], state: 'context' });
        } else {
          tokens.push({ text: sibEntry.words[w - 1], state: spanStates[w - sibRange[0]] || 'diff' });
        }
      }

      siblings.push({
        key: sibKey,
        surah: parsed.surah,
        ayah: parsed.ayah,
        page: sibEntry.page,
        sameSurah: parsed.surah === sNum,
        cumIndex: typeof getCumIndex === 'function' ? getCumIndex(parsed.surah, parsed.ayah) : (parsed.surah * 1000 + parsed.ayah),
        clippedStart: ctxStart > 1,
        clippedEnd: ctxEnd < sibEntry.words.length,
        tokens,
        fullWords: sibEntry.words,
        marker: sibEntry.marker,
        range: sibRange
      });
    }

    if (siblings.length === 0) continue;
    siblings.sort((a, b) => {
      if (a.sameSurah !== b.sameSurah) return a.sameSurah ? -1 : 1;
      return a.cumIndex - b.cumIndex;
    });

    groups.push({
      phraseId: pid,
      refText: refSpanWords.join(' '),
      refRange: primarySelRange,
      totalMatches: siblings.length,
      siblings
    });
  }

  return groups;
}
