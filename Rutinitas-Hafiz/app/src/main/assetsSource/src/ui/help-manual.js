import { dom } from './dom-refs.js';
import { closeCustomSelectPopover } from './custom-select.js';
import { store } from '../state/store.js';
import { normalizeLang } from '../i18n/index.js';
import { HELP_BOOKS, getHelpBooks, getHelpBookForSettingsTab } from '../i18n/help-data.js';

export { HELP_BOOKS, getHelpBookForSettingsTab };

let activeHelpBookId = 'hafalan';
let expandedChapterIndices = new Set([0]);
let helpManualCallbacks = {
  onBeforeOpen: null
};
let helpEventsBound = false;
let helpChevTemplate = null;

function createHelpChevronNode() {
  if (!helpChevTemplate) {
    const chevWrap = document.createElement('span');
    chevWrap.innerHTML = '<svg class="cselect-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    helpChevTemplate = chevWrap.firstChild;
  }
  return helpChevTemplate ? helpChevTemplate.cloneNode(true) : null;
}

export function setHelpManualUiCallbacks(cbs) {
  helpManualCallbacks = { ...helpManualCallbacks, ...(cbs || {}) };
}

function appendRichText(parent, parts) {
  const list = Array.isArray(parts) ? parts : [parts];
  list.forEach((part) => {
    if (Array.isArray(part) && part[0] === 'b') {
      const strong = document.createElement('strong');
      strong.textContent = String(part[1] || '');
      parent.appendChild(strong);
    } else if (part !== null && part !== undefined) {
      parent.appendChild(document.createTextNode(String(part)));
    }
  });
}

function renderHelpChapterBlock(block) {
  if (!block || typeof block !== 'object') return null;
  if (block.type === 'p') {
    const p = document.createElement('p');
    p.className = 'help-p';
    appendRichText(p, block.parts);
    return p;
  }
  if (block.type === 'ul' || block.type === 'ol') {
    const listEl = document.createElement(block.type);
    listEl.className = `help-list${block.type === 'ol' ? ' is-ordered' : ''}`;
    (block.items || []).forEach((itemParts) => {
      const li = document.createElement('li');
      appendRichText(li, itemParts);
      listEl.appendChild(li);
    });
    return listEl;
  }
  if (block.type === 'example') {
    const box = document.createElement('div');
    box.className = 'help-example';
    if (block.title) {
      const ttl = document.createElement('div');
      ttl.className = 'help-example-title';
      ttl.textContent = block.title;
      box.appendChild(ttl);
    }
    if (block.parts) {
      const p = document.createElement('p');
      p.className = 'help-example-text';
      appendRichText(p, block.parts);
      box.appendChild(p);
    }
    if (Array.isArray(block.items) && block.items.length) {
      const ul = document.createElement('ul');
      ul.className = 'help-example-list';
      block.items.forEach((itemParts) => {
        const li = document.createElement('li');
        appendRichText(li, itemParts);
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    return box;
  }
  if (block.type === 'note') {
    const note = document.createElement('div');
    note.className = 'help-note';
    appendRichText(note, block.parts);
    return note;
  }
  return null;
}

export function getActiveHelpBooks(langOverride = null) {
  return getHelpBooks(langOverride || (store.getState() && store.getState().language));
}

export function renderHelpManual() {
  const lang = normalizeLang(store.getState() && store.getState().language);
  const books = getActiveHelpBooks(lang);
  const book = books.find((b) => b.id === activeHelpBookId) || books[0];
  if (!book) return;

  const headingEl = typeof document !== 'undefined' ? document.getElementById('helpManualHeading') : null;
  if (headingEl) {
    headingEl.textContent = lang === 'en' ? 'App Guide' : 'Panduan Aplikasi';
  }

  if (dom.helpBookTabs) {
    dom.helpBookTabs.querySelectorAll('.help-book-tab').forEach((btn) => {
      const bookId = btn.dataset && btn.dataset.helpBook;
      const matched = books.find((b) => b.id === bookId);
      if (matched) btn.textContent = matched.tabLabel;
      const isSelected = bookId === book.id;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (isSelected && typeof btn.scrollIntoView === 'function') {
        btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      }
    });
  }

  if (!dom.helpChaptersList) return;
  // [PERF-HELP-FRAGMENT] Batch chapter cards into 1 DocumentFragment.
  const listFrag = document.createDocumentFragment();

  book.chapters.forEach((ch, idx) => {
    const isOpen = expandedChapterIndices.has(idx);
    const card = document.createElement('div');
    card.className = `help-chapter-card${isOpen ? ' is-open' : ''}`;
    card.dataset.chapterIndex = String(idx);

    const bodyId = `helpChapBody_${book.id}_${idx}`;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = `help-chapter-trigger${isOpen ? ' is-open' : ''}`;
    trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    trigger.setAttribute('aria-controls', bodyId);

    const head = document.createElement('span');
    head.className = 'help-chapter-head';

    const titleEl = document.createElement('span');
    titleEl.className = 'help-chapter-title';
    titleEl.textContent = ch.title;
    head.appendChild(titleEl);

    const subEl = document.createElement('span');
    subEl.className = 'help-chapter-sub';
    subEl.textContent = ch.subtitle;
    head.appendChild(subEl);

    trigger.appendChild(head);
    const chevNode = createHelpChevronNode();
    if (chevNode) trigger.appendChild(chevNode);

    const body = document.createElement('div');
    body.id = bodyId;
    body.className = `help-chapter-body${isOpen ? '' : ' hidden'}`;
    (ch.blocks || []).forEach((blk) => {
      const node = renderHelpChapterBlock(blk);
      if (node) body.appendChild(node);
    });

    trigger.addEventListener('click', () => {
      toggleHelpChapter(idx);
    });

    card.appendChild(trigger);
    card.appendChild(body);
    listFrag.appendChild(card);
  });

  if (typeof dom.helpChaptersList.replaceChildren === 'function') {
    dom.helpChaptersList.replaceChildren(listFrag);
  } else {
    while (dom.helpChaptersList.firstChild) {
      dom.helpChaptersList.removeChild(dom.helpChaptersList.firstChild);
    }
    dom.helpChaptersList.appendChild(listFrag);
  }
}

export function toggleHelpChapter(chapterIdx) {
  const idx = Number(chapterIdx);
  if (!Number.isInteger(idx) || idx < 0) return;
  if (expandedChapterIndices.has(idx)) expandedChapterIndices.delete(idx);
  else expandedChapterIndices.add(idx);

  const isOpen = expandedChapterIndices.has(idx);
  if (!dom.helpChaptersList) return;
  const card = dom.helpChaptersList.querySelector(`.help-chapter-card[data-chapter-index="${idx}"]`);
  if (!card) return;
  card.classList.toggle('is-open', isOpen);
  const trigger = card.querySelector('.help-chapter-trigger');
  const body = card.querySelector('.help-chapter-body');
  if (trigger) {
    trigger.classList.toggle('is-open', isOpen);
    trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }
  if (body) body.classList.toggle('hidden', !isOpen);
}

export function selectHelpBook(bookId) {
  const books = getActiveHelpBooks();
  const matched = books.find((b) => b.id === bookId);
  activeHelpBookId = matched ? matched.id : books[0].id;
  expandedChapterIndices = new Set([0]);
  renderHelpManual();
  if (dom.helpManualScroll) dom.helpManualScroll.scrollTop = 0;
}

export function openHelpManual(settingsTab = 'hifz') {
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  if (typeof helpManualCallbacks.onBeforeOpen === 'function') helpManualCallbacks.onBeforeOpen();

  selectHelpBook(getHelpBookForSettingsTab(settingsTab));
  if (dom.helpManualOverlay) {
    dom.helpManualOverlay.classList.remove('hidden');
    dom.helpManualOverlay.setAttribute('aria-hidden', 'false');
  }
  if (dom.openHelpManualBtn) dom.openHelpManualBtn.setAttribute('aria-expanded', 'true');
  if (dom.helpManualScroll) dom.helpManualScroll.scrollTop = 0;
}

export function closeHelpManual() {
  if (dom.helpManualOverlay) {
    dom.helpManualOverlay.classList.add('hidden');
    dom.helpManualOverlay.setAttribute('aria-hidden', 'true');
  }
  if (dom.openHelpManualBtn) dom.openHelpManualBtn.setAttribute('aria-expanded', 'false');
}

export function bindHelpManualEvents() {
  if (helpEventsBound) return;
  helpEventsBound = true;

  if (dom.openHelpManualBtn && dom.openHelpManualBtn.textContent.trim() !== '?') {
    dom.openHelpManualBtn.textContent = '?';
  }
  if (dom.closeHelpManualBtn) {
    if (!dom.closeHelpManualBtn.textContent) dom.closeHelpManualBtn.textContent = '✕';
    dom.closeHelpManualBtn.addEventListener('click', closeHelpManual);
  }
  if (dom.helpManualOverlay) {
    dom.helpManualOverlay.addEventListener('click', (e) => {
      if (e.target === dom.helpManualOverlay) closeHelpManual();
    });
  }
  if (dom.helpBookTabs) {
    dom.helpBookTabs.querySelectorAll('.help-book-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset && btn.dataset.helpBook) selectHelpBook(btn.dataset.helpBook);
      });
    });
  }
}