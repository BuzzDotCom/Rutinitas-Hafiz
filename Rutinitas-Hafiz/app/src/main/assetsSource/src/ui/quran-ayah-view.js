/**
 * Single-ayah inspection view inside the Al-Qur'an Reader.
 *
 * Replaces the scrollable 1421H mushaf area above the bottom navbar while reusing
 * the fixed reader header (#quranReaderHeader):
 *   - `<` (left arrow, RTL): next ayah
 *   - `>` (right arrow, RTL): previous ayah
 *   - `✕` close button: restores the exact prior 1421H page, scrollTop, and Hifz state
 *
 * Never uses innerHTML; all Arabic text, WBW glosses, translations, and footnote tags
 * are rendered with safe DOM text nodes.
 */

import { SURAHS_114, getSurahByNumber, getCumulativeAyahIndex, getJuzNumberForSurahAyah } from '../data/mushaf.js';
import { quranMushafData } from '../data/mushaf-loader.js';
import { ensureAyahInspectionData } from '../data/qul-loader.js';
import { getAyahArabicEntry, getMutashabihatWordIndexSet, buildMutashabihatGroups } from '../domain/mutashabihat.js';
import { normalizeLang, t } from '../i18n/index.js';
import { store } from '../state/store.js';
import { quranReaderDom } from './dom-refs.js';

let ayahViewOpen = false;
let currentSurah = 1;
let currentAyah = 1;
let renderSeq = 0;
let savedReaderSnapshot = null;
let callbacks = {
  onCloseRestore: null,
  onJumpToMushaf: null,
  onHeaderReset: null
};

export function setAyahViewCallbacks(next) {
  callbacks = { ...callbacks, ...(next || {}) };
}

export function isAyahViewOpen() {
  return ayahViewOpen;
}

function resolveLang() {
  const nativeLang = typeof window !== 'undefined' && window.__NATIVE_QURAN_TARGET__ && window.__NATIVE_QURAN_TARGET__.lang;
  if (nativeLang === 'en' || nativeLang === 'id') return nativeLang;
  return normalizeLang(store.getState() && store.getState().language);
}

function getAdjacentAyah(s, a, delta) {
  const surah = getSurahByNumber(s);
  if (!surah) return null;
  if (delta > 0) {
    if (a < surah.ayahs) return { surah: s, ayah: a + 1 };
    if (s < 114) return { surah: s + 1, ayah: 1 };
    return null;
  }
  if (delta < 0) {
    if (a > 1) return { surah: s, ayah: a - 1 };
    if (s > 1) {
      const prevSurah = getSurahByNumber(s - 1);
      return { surah: s - 1, ayah: prevSurah ? prevSurah.ayahs : 1 };
    }
    return null;
  }
  return { surah: s, ayah: a };
}

function clearNode(el) {
  if (!el) return;
  while (el.firstChild) el.removeChild(el.firstChild);
}

function appendFormattedTranslationText(container, rawText, footnotesMap) {
  const text = String(rawText || '');
  if (!text) return;
  const tagRe = /<sup\s+foot_note="([^"]+)"[^>]*>([^<]*)<\/sup>/gi;
  let lastIdx = 0;
  let match;
  const usedNotes = [];
  while ((match = tagRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      container.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
    }
    const noteId = match[1];
    const label = match[2] || '*';
    const sup = document.createElement('sup');
    sup.className = 'quran-ayah-fn-ref';
    sup.textContent = label;
    container.appendChild(sup);
    if (footnotesMap && Object.prototype.hasOwnProperty.call(footnotesMap, noteId)) {
      usedNotes.push({ label, body: String(footnotesMap[noteId] || '').trim() });
    }
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    container.appendChild(document.createTextNode(text.slice(lastIdx)));
  }
  return usedNotes;
}

function syncHeaderForAyahView(lang) {
  const surahInfo = getSurahByNumber(currentSurah);
  const juz = getJuzNumberForSurahAyah(currentSurah, currentAyah);
  const entry = getAyahArabicEntry(quranMushafData, currentSurah, currentAyah);
  const pgLabel = lang === 'en' ? 'Pg.' : 'Hal.';
  if (quranReaderDom.headerPrimary) {
    quranReaderDom.headerPrimary.textContent = `${surahInfo ? surahInfo.name : `Surah ${currentSurah}`} ${currentSurah}:${currentAyah}`;
  }
  if (quranReaderDom.location) {
    const pgText = entry ? `${pgLabel} ${entry.page} · ` : '';
    quranReaderDom.location.textContent = `${pgText}Juz ${juz}`;
  }
  if (quranReaderDom.hifzToggle) quranReaderDom.hifzToggle.classList.add('hidden');
  if (quranReaderDom.ayahClose) quranReaderDom.ayahClose.classList.remove('hidden');
  if (quranReaderDom.hifzDock) {
    quranReaderDom.hifzDock.classList.add('hidden');
    quranReaderDom.hifzDock.setAttribute('aria-hidden', 'true');
  }
  // Intentionally keep RTL arrow semantics: `<` = next ayah, `>` = previous ayah
  const hasNext = Boolean(getAdjacentAyah(currentSurah, currentAyah, 1));
  const hasPrev = Boolean(getAdjacentAyah(currentSurah, currentAyah, -1));
  if (quranReaderDom.nextPage) {
    quranReaderDom.nextPage.disabled = !hasNext;
    quranReaderDom.nextPage.setAttribute('aria-label', t(lang, 'quran.nextAyahNavAria'));
  }
  if (quranReaderDom.prevPage) {
    quranReaderDom.prevPage.disabled = !hasPrev;
    quranReaderDom.prevPage.setAttribute('aria-label', t(lang, 'quran.prevAyahNavAria'));
  }
  if (quranReaderDom.headerSearch) {
    quranReaderDom.headerSearch.disabled = true;
  }
}

function showStatus(msg, isErr = false) {
  const el = quranReaderDom.ayahStatus;
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    el.classList.remove('is-error');
    return;
  }
  el.textContent = msg;
  el.classList.toggle('is-error', isErr);
  el.classList.remove('hidden');
}

function renderAyahInspection(lang, trMap, wbwMap, mut) {
  const content = quranReaderDom.ayahContent;
  if (!content) return;
  clearNode(content);

  const entry = getAyahArabicEntry(quranMushafData, currentSurah, currentAyah);
  if (!entry || entry.words.length === 0) {
    showStatus(t(lang, 'quran.ayahLoadErr'), true);
    return;
  }
  showStatus('');

  const ayahStr = String(currentAyah);
  const wbwAyah = (wbwMap && wbwMap[ayahStr] && typeof wbwMap[ayahStr] === 'object') ? wbwMap[ayahStr] : {};
  const trRec = trMap && trMap[ayahStr];
  const mutWordIndices = getMutashabihatWordIndexSet(mut, quranMushafData, currentSurah, currentAyah);

  // 1. Clean main ayah + word-by-word translation below each word
  const wbwSection = document.createElement('section');
  wbwSection.className = 'quran-ayah-wbw-card';
  const wbwGrid = document.createElement('div');
  wbwGrid.className = 'quran-ayah-wbw-grid';
  wbwGrid.setAttribute('dir', 'rtl');

  for (let i = 0; i < entry.words.length; i += 1) {
    const wordIdx1 = i + 1;
    const tile = document.createElement('div');
    tile.className = 'quran-ayah-wbw-tile';
    if (mutWordIndices.has(wordIdx1)) {
      tile.classList.add('is-mut-word');
    }
    const ar = document.createElement('span');
    ar.className = 'quran-ayah-wbw-ar';
    ar.textContent = entry.words[i];
    tile.appendChild(ar);

    const glossText = Object.prototype.hasOwnProperty.call(wbwAyah, String(wordIdx1))
      ? String(wbwAyah[String(wordIdx1)] || '').trim()
      : '';
    if (glossText) {
      const gloss = document.createElement('span');
      gloss.className = 'quran-ayah-wbw-gloss';
      gloss.setAttribute('dir', 'ltr');
      gloss.textContent = glossText;
      tile.appendChild(gloss);
    }
    wbwGrid.appendChild(tile);
  }

  if (entry.marker) {
    const markerTile = document.createElement('div');
    markerTile.className = 'quran-ayah-wbw-tile is-marker';
    const mSpan = document.createElement('span');
    mSpan.className = 'quran-ayah-wbw-ar';
    mSpan.textContent = entry.marker;
    markerTile.appendChild(mSpan);
    wbwGrid.appendChild(markerTile);
  }
  wbwSection.appendChild(wbwGrid);
  content.appendChild(wbwSection);

  // 2. Full translation (ID or EN following app language)
  const trSection = document.createElement('section');
  trSection.className = 'quran-ayah-section';
  const trHead = document.createElement('h3');
  trHead.className = 'quran-ayah-section-title';
  trHead.textContent = t(lang, 'quran.ayahTrHeading');
  trSection.appendChild(trHead);

  const trBody = document.createElement('p');
  trBody.className = 'quran-ayah-tr-text';
  const rawTr = trRec && typeof trRec === 'object' ? trRec.t : (typeof trRec === 'string' ? trRec : '');
  const notes = appendFormattedTranslationText(trBody, rawTr, trRec && trRec.f ? trRec.f : null) || [];
  trSection.appendChild(trBody);

  if (notes.length > 0) {
    const fnList = document.createElement('div');
    fnList.className = 'quran-ayah-fn-list';
    for (let i = 0; i < notes.length; i += 1) {
      const fnItem = document.createElement('p');
      fnItem.className = 'quran-ayah-fn-item';
      const fnNum = document.createElement('span');
      fnNum.className = 'quran-ayah-fn-num';
      fnNum.textContent = `${notes[i].label}. `;
      fnItem.appendChild(fnNum);
      fnItem.appendChild(document.createTextNode(notes[i].body));
      fnList.appendChild(fnItem);
    }
    trSection.appendChild(fnList);
  }
  content.appendChild(trSection);

  // 3. Mutashabihat phrases grouped under each phrase heading
  const mutSection = document.createElement('section');
  mutSection.className = 'quran-ayah-section';
  const mutHeadRow = document.createElement('div');
  mutHeadRow.className = 'quran-ayah-mut-header';
  const mutHead = document.createElement('h3');
  mutHead.className = 'quran-ayah-section-title';
  mutHead.textContent = t(lang, 'quran.ayahMutHeading');
  mutHeadRow.appendChild(mutHead);
  mutSection.appendChild(mutHeadRow);

  const groups = buildMutashabihatGroups(mut, quranMushafData, currentSurah, currentAyah, getCumulativeAyahIndex, 2);
  if (groups.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'quran-ayah-mut-empty';
    empty.textContent = t(lang, 'quran.ayahMutEmpty');
    mutSection.appendChild(empty);
  } else {
    // Compact semantic legend (no raw neon, dark-mode safe)
    const legend = document.createElement('div');
    legend.className = 'quran-mut-legend';
    for (const [cls, key] of [
      ['is-exact', 'quran.ayahMutLegendExact'],
      ['is-trap', 'quran.ayahMutLegendTrap'],
      ['is-diff', 'quran.ayahMutLegendDiff']
    ]) {
      const chip = document.createElement('span');
      chip.className = `quran-mut-legend-chip ${cls}`;
      chip.textContent = t(lang, key);
      legend.appendChild(chip);
    }
    mutSection.appendChild(legend);

    for (let g = 0; g < groups.length; g += 1) {
      const grp = groups[g];
      const card = document.createElement('div');
      card.className = 'quran-mut-group';

      const grpHead = document.createElement('div');
      grpHead.className = 'quran-mut-group-head';
      const refAr = document.createElement('span');
      refAr.className = 'quran-mut-group-ref';
      refAr.setAttribute('dir', 'rtl');
      refAr.textContent = grp.refText;
      const countBadge = document.createElement('span');
      countBadge.className = 'quran-mut-group-count';
      countBadge.textContent = `${grp.totalMatches} ${t(lang, 'quran.ayahMatchesSuffix')}`;
      grpHead.appendChild(refAr);
      grpHead.appendChild(countBadge);
      card.appendChild(grpHead);

      for (let s = 0; s < grp.siblings.length; s += 1) {
        const sib = grp.siblings[s];
        const surahInfo = getSurahByNumber(sib.surah);
        const row = document.createElement('div');
        row.className = 'quran-mut-row';

        const rowBtn = document.createElement('button');
        rowBtn.type = 'button';
        rowBtn.className = 'quran-mut-row-btn';
        rowBtn.setAttribute('aria-expanded', 'false');

        const meta = document.createElement('div');
        meta.className = 'quran-mut-row-meta';
        const loc = document.createElement('span');
        loc.className = 'quran-mut-row-loc';
        loc.textContent = `${surahInfo ? surahInfo.name : `Surah ${sib.surah}`} ${sib.surah}:${sib.ayah}`;
        meta.appendChild(loc);
        if (sib.sameSurah) {
          const sameBadge = document.createElement('span');
          sameBadge.className = 'quran-mut-same-badge';
          sameBadge.textContent = t(lang, 'quran.ayahMutSameSurah');
          meta.appendChild(sameBadge);
        }
        const pgChip = document.createElement('span');
        pgChip.className = 'quran-mut-row-pg';
        pgChip.textContent = `${lang === 'en' ? 'Pg.' : 'Hal.'} ${sib.page}`;
        meta.appendChild(pgChip);
        rowBtn.appendChild(meta);

        // Diff snippet (RTL, neutral muted context outside [from, to])
        const snippet = document.createElement('div');
        snippet.className = 'quran-mut-snippet';
        snippet.setAttribute('dir', 'rtl');
        if (sib.clippedStart) {
          const ell = document.createElement('span');
          ell.className = 'quran-mut-tok is-context';
          ell.textContent = '…';
          snippet.appendChild(ell);
        }
        for (let k = 0; k < sib.tokens.length; k += 1) {
          const tok = sib.tokens[k];
          const span = document.createElement('span');
          span.className = `quran-mut-tok is-${tok.state}`;
          span.textContent = tok.text;
          snippet.appendChild(span);
        }
        if (sib.clippedEnd) {
          const ell = document.createElement('span');
          ell.className = 'quran-mut-tok is-context';
          ell.textContent = '…';
          snippet.appendChild(ell);
        }
        rowBtn.appendChild(snippet);

        // Expandable full sibling ayah + Jump to Mushaf action
        const expandedBox = document.createElement('div');
        expandedBox.className = 'quran-mut-expanded hidden';
        const fullAr = document.createElement('p');
        fullAr.className = 'quran-mut-full-ar';
        fullAr.setAttribute('dir', 'rtl');
        for (let w = 0; w < sib.fullWords.length; w += 1) {
          const w1 = w + 1;
          const ws = document.createElement('span');
          ws.className = 'quran-mut-full-word';
          if (w1 >= sib.range[0] && w1 <= sib.range[1]) {
            ws.classList.add('is-in-phrase');
          }
          ws.textContent = sib.fullWords[w];
          fullAr.appendChild(ws);
          if (w < sib.fullWords.length - 1) fullAr.appendChild(document.createTextNode(' '));
        }
        if (sib.marker) {
          fullAr.appendChild(document.createTextNode(` ${sib.marker}`));
        }
        expandedBox.appendChild(fullAr);

        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'quran-reader-small-btn quran-mut-jump-btn';
        jumpBtn.textContent = t(lang, 'quran.ayahJumpReader');
        jumpBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          closeAyahView({ skipRestore: true });
          if (typeof callbacks.onJumpToMushaf === 'function') {
            callbacks.onJumpToMushaf(sib.page, { surah: sib.surah, ayah: sib.ayah });
          }
        });
        expandedBox.appendChild(jumpBtn);

        rowBtn.addEventListener('click', () => {
          const nextOpen = expandedBox.classList.contains('hidden');
          expandedBox.classList.toggle('hidden', !nextOpen);
          rowBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        });

        row.appendChild(rowBtn);
        row.appendChild(expandedBox);
        card.appendChild(row);
      }

      mutSection.appendChild(card);
    }
  }

  content.appendChild(mutSection);
}

function loadAndRenderCurrentAyah() {
  const seq = ++renderSeq;
  const lang = resolveLang();
  syncHeaderForAyahView(lang);
  if (quranReaderDom.ayahView) quranReaderDom.ayahView.scrollTop = 0;
  clearNode(quranReaderDom.ayahContent);
  showStatus(t(lang, 'quran.ayahLoading'), false);

  ensureAyahInspectionData(lang, currentSurah)
    .then(({ trMap, wbwMap, mut }) => {
      if (!ayahViewOpen || seq !== renderSeq) return;
      renderAyahInspection(lang, trMap, wbwMap, mut);
    })
    .catch(() => {
      if (!ayahViewOpen || seq !== renderSeq) return;
      showStatus(t(lang, 'quran.ayahLoadErr'), true);
    });
}

export function openAyahView(surah, ayah, snapshot = null) {
  const s = Number(surah);
  const a = Number(ayah);
  if (!Number.isInteger(s) || s < 1 || s > 114 || !Number.isInteger(a) || a < 1) return false;
  if (!quranReaderDom.ayahView || !quranReaderDom.scroll) return false;

  if (!ayahViewOpen && snapshot) {
    savedReaderSnapshot = snapshot;
  }
  ayahViewOpen = true;
  currentSurah = s;
  currentAyah = a;

  quranReaderDom.scroll.classList.add('hidden');
  quranReaderDom.scroll.setAttribute('aria-hidden', 'true');
  quranReaderDom.ayahView.classList.remove('hidden');
  quranReaderDom.ayahView.setAttribute('aria-hidden', 'false');

  loadAndRenderCurrentAyah();
  return true;
}

export function stepAyahView(delta) {
  if (!ayahViewOpen) return false;
  const target = getAdjacentAyah(currentSurah, currentAyah, delta > 0 ? 1 : -1);
  if (!target) return false;
  currentSurah = target.surah;
  currentAyah = target.ayah;
  loadAndRenderCurrentAyah();
  return true;
}

export function closeAyahView(opts = {}) {
  if (!ayahViewOpen) return false;
  renderSeq += 1;
  ayahViewOpen = false;
  const snap = savedReaderSnapshot;
  savedReaderSnapshot = null;

  if (quranReaderDom.ayahView) {
    quranReaderDom.ayahView.classList.add('hidden');
    quranReaderDom.ayahView.setAttribute('aria-hidden', 'true');
  }
  if (quranReaderDom.scroll) {
    quranReaderDom.scroll.classList.remove('hidden');
    quranReaderDom.scroll.setAttribute('aria-hidden', 'false');
  }
  if (quranReaderDom.ayahClose) quranReaderDom.ayahClose.classList.add('hidden');
  if (quranReaderDom.hifzToggle) quranReaderDom.hifzToggle.classList.remove('hidden');
  if (quranReaderDom.headerSearch) quranReaderDom.headerSearch.disabled = false;

  if (typeof callbacks.onHeaderReset === 'function') {
    callbacks.onHeaderReset();
  }
  if (!(opts && opts.skipRestore) && snap && typeof callbacks.onCloseRestore === 'function') {
    callbacks.onCloseRestore(snap);
  }
  return true;
}
