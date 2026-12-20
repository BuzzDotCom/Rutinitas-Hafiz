import { getLocalDateString, toMinutes, formatDisplayTime } from '../lib/time.js';
import { store } from '../state/store.js';
import { t, normalizeLang, getPrayerLabel, getDayName, getMonthName } from '../i18n/index.js';
import { getActivePrayerTimes } from '../domain/prayer-calc.js';
import {
  IBADAH_PRAYER_KEYS,
  IBADAH_QUALITY_CODES,
  IBADAH_SUNNAH_IDS,
  IBADAH_RAWATIB_MAX,
  hasAnyIbadahPresetEnabled,
  getIbadahPresetsForDay,
  getActivePrayerWindowKey,
  getElapsedPrayerKeysForDate,
  computeIbadahStats,
  normalizeIbadahPresets
} from '../domain/ibadah.js';
import { dom } from './dom-refs.js';
import { closeCustomSelectPopover } from './custom-select.js';

let activeIbadahTab = 'today';
let activeStatsRange = '30d';
let selectedDayStr = null;
let selectedMonthKey = null;
let ibadahEventsBound = false;
let ibadahUiCallbacks = {
  onBeforeOpen: null,
  onOpenIbadahSettings: null
};

function escapeSvgAttr(val) {
  return String(val == null ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getQualityLabel(code, lang) {
  if (code === 'j') return t(lang, 'ibadahModal.qualJ');
  if (code === 'a') return t(lang, 'ibadahModal.qualA');
  if (code === 'l') return t(lang, 'ibadahModal.qualL');
  return t(lang, 'ibadahModal.qualNone');
}

function getSunnahTimeDetail(item, lang, tf) {
  const s = formatDisplayTime(item.start, tf);
  const e = formatDisplayTime(item.end, tf);
  if (item.id === 'tahajjud') return t(lang, 'ibadahModal.sunnahTimeTahajjud', { start: s, end: e });
  if (item.id === 'dzikir_pagi') return t(lang, 'ibadahModal.sunnahTimeDzikirPagi', { start: s, end: e });
  if (item.id === 'dhuha') return t(lang, 'ibadahModal.sunnahTimeDhuha', { start: s, end: e });
  if (item.id === 'rawatib') return t(lang, 'ibadahModal.sunnahTimeRawatib', { start: s });
  if (item.id === 'dzikir_petang') return t(lang, 'ibadahModal.sunnahTimeDzikirPetang', { start: s, end: e });
  if (item.id === 'puasa_senin_kamis') return t(lang, 'ibadahModal.sunnahTimePuasa', { start: s, end: e });
  return `${s}–${e}`;
}

function formatDateBadgeText(dateStr, dow, lang) {
  const parts = String(dateStr || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return String(dateStr || '');
  const [year, monthNum, dayNum] = parts;
  const dayAbbr = getDayName(dow, lang, 'short');
  const monthAbbr = getMonthName(monthNum - 1, lang).slice(0, 3);
  return `${dayAbbr}, ${dayNum} ${monthAbbr} ${year}`;
}

function buildQualityPill(code, currentQuality, disabled, lang, onPick) {
  const isSelected = currentQuality === code;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `ibadah-qual-pill is-qual-${code}${isSelected ? ' is-selected' : ''}`;
  btn.textContent = getQualityLabel(code, lang);
  btn.disabled = Boolean(disabled);
  btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
  btn.setAttribute('aria-disabled', disabled ? 'true' : 'false');
  btn.dataset.quality = code;
  btn.addEventListener('click', () => {
    if (btn.disabled) return;
    onPick(code);
  });
  return btn;
}

function clearPanelContent(panel) {
  if (!panel) return;
  if (typeof panel.replaceChildren === 'function') {
    panel.replaceChildren();
  } else {
    while (panel.firstChild) panel.removeChild(panel.firstChild);
  }
}

function commitPanelContent(panel, frag) {
  if (!panel || !frag) return;
  const scroller = dom.ibadahStatsScroll;
  const prevScrollTop = scroller ? scroller.scrollTop : 0;
  if (typeof panel.replaceChildren === 'function') {
    panel.replaceChildren(frag);
  } else {
    clearPanelContent(panel);
    panel.appendChild(frag);
  }
  if (scroller) scroller.scrollTop = prevScrollTop;
}

function renderTodayTab(state, now) {
  const panel = dom.ibadahTodayPanel;
  if (!panel) return;
  const frag = document.createDocumentFragment();

  const lang = normalizeLang(state && state.language);
  const tf = (state && state.timeFormat === '24h') ? '24h' : '12h';
  const presets = normalizeIbadahPresets(state && state.ibadahPresets);

  if (!hasAnyIbadahPresetEnabled(state)) {
    const emptyCard = document.createElement('div');
    emptyCard.className = 'ibadah-empty-card';

    const noteEl = document.createElement('p');
    noteEl.className = 'ibadah-empty-note';
    noteEl.textContent = t(lang, 'ibadahModal.emptyTodayNote');

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'opt-btn full-width selected ibadah-goto-settings-btn';
    jumpBtn.textContent = t(lang, 'ibadahModal.openWorshipSettings');
    jumpBtn.addEventListener('click', () => {
      closeIbadahStats();
      if (typeof ibadahUiCallbacks.onOpenIbadahSettings === 'function') {
        ibadahUiCallbacks.onOpenIbadahSettings();
      }
    });

    emptyCard.appendChild(noteEl);
    emptyCard.appendChild(jumpBtn);
    frag.appendChild(emptyCard);
    commitPanelContent(panel, frag);
    return;
  }

  const todayStr = getLocalDateString(now);
  const dow = now.getDay();
  const prayerTimes = getActivePrayerTimes(state, now);
  const activePrayerKey = getActivePrayerWindowKey(prayerTimes, now);
  const elapsedList = getElapsedPrayerKeysForDate(todayStr, todayStr, prayerTimes, now);
  const elapsedSet = new Set(elapsedList);

  const logs = (state && state.ibadahLogs && typeof state.ibadahLogs === 'object') ? state.ibadahLogs : {};
  const todayEntry = logs[todayStr] || null;
  const todayPrayers = (todayEntry && todayEntry.p) ? todayEntry.p : {};
  const todaySunnah = (todayEntry && Array.isArray(todayEntry.n)) ? todayEntry.n : [];
  const todayRawatib = (todayEntry && Number.isInteger(todayEntry.r)) ? todayEntry.r : 0;

  if (presets.prayer_5) {
    // 1. Featured Active Prayer Card
    const activeCard = document.createElement('div');
    activeCard.className = `ibadah-active-card${activePrayerKey ? '' : ' is-before-subuh'}`;

    if (activePrayerKey) {
      const topRow = document.createElement('div');
      topRow.className = 'ibadah-active-top';

      const leftCol = document.createElement('div');
      leftCol.className = 'ibadah-active-head';

      const kicker = document.createElement('span');
      kicker.className = 'ibadah-section-kicker';
      kicker.textContent = t(lang, 'ibadahModal.activePrayerKicker');

      const nameRow = document.createElement('div');
      nameRow.className = 'ibadah-active-title-row';

      const pName = document.createElement('span');
      pName.className = 'ibadah-active-name';
      pName.textContent = getPrayerLabel(activePrayerKey, lang, false);

      const pTime = document.createElement('span');
      pTime.className = 'font-mono-tabular ibadah-active-time';
      pTime.textContent = formatDisplayTime(prayerTimes[activePrayerKey], tf);

      nameRow.appendChild(pName);
      nameRow.appendChild(pTime);
      leftCol.appendChild(kicker);
      leftCol.appendChild(nameRow);

      const badge = document.createElement('span');
      const activeQ = todayPrayers[activePrayerKey] || null;
      badge.className = `ibadah-status-badge${activeQ ? ` is-qual-${activeQ}` : ' is-unrecorded'}`;
      badge.textContent = activeQ ? getQualityLabel(activeQ, lang) : t(lang, 'ibadahModal.activeBadge');

      topRow.appendChild(leftCol);
      topRow.appendChild(badge);
      activeCard.appendChild(topRow);

      const qualGrid = document.createElement('div');
      qualGrid.className = 'ibadah-qual-grid';
      IBADAH_QUALITY_CODES.forEach((qCode) => {
        qualGrid.appendChild(buildQualityPill(qCode, activeQ, false, lang, (picked) => {
          store.dispatch({
            type: 'SET_PRAYER_QUALITY',
            dateStr: todayStr,
            prayerKey: activePrayerKey,
            quality: picked,
            now: new Date()
          });
        }));
      });
      activeCard.appendChild(qualGrid);
    } else {
      const kicker = document.createElement('span');
      kicker.className = 'ibadah-section-kicker';
      kicker.textContent = t(lang, 'ibadahModal.beforeSubuhKicker');

      const note = document.createElement('p');
      note.className = 'ibadah-before-subuh-note';
      note.textContent = t(lang, 'ibadahModal.beforeSubuhNote', {
        time: formatDisplayTime(prayerTimes.subuh, tf)
      });

      activeCard.appendChild(kicker);
      activeCard.appendChild(note);
    }
    frag.appendChild(activeCard);

    // 2. Compact 5-Prayer Rows Today (catch up earlier elapsed prayers; disable future prayers today)
    const prayerSec = document.createElement('div');
    prayerSec.className = 'ibadah-sec-block';

    const secLbl = document.createElement('div');
    secLbl.className = 'ibadah-section-kicker';
    secLbl.textContent = t(lang, 'ibadahModal.todayPrayersLabel');
    prayerSec.appendChild(secLbl);

    const listWrap = document.createElement('div');
    listWrap.className = 'ibadah-prayer-list';

    IBADAH_PRAYER_KEYS.forEach((pk) => {
      const isElapsed = elapsedSet.has(pk);
      const isCurrent = pk === activePrayerKey;
      const curQ = todayPrayers[pk] || null;

      const row = document.createElement('div');
      row.className = `ibadah-prayer-row${isCurrent ? ' is-current-prayer' : ''}${!isElapsed ? ' is-upcoming' : ''}`;
      row.dataset.prayerKey = pk;

      const rowHead = document.createElement('div');
      rowHead.className = 'ibadah-prayer-row-head';

      const info = document.createElement('div');
      info.className = 'ibadah-prayer-info';

      const lbl = document.createElement('span');
      lbl.className = 'ibadah-prayer-name';
      lbl.textContent = getPrayerLabel(pk, lang, false);

      const tm = document.createElement('span');
      tm.className = 'font-mono-tabular ibadah-prayer-time';
      tm.textContent = formatDisplayTime(prayerTimes[pk], tf);

      info.appendChild(lbl);
      info.appendChild(tm);
      if (isCurrent) {
        const curTag = document.createElement('span');
        curTag.className = 'ibadah-mini-tag is-active-tag';
        curTag.textContent = t(lang, 'ibadahModal.activeBadge');
        info.appendChild(curTag);
      }

      const statusEl = document.createElement('span');
      if (!isElapsed) {
        statusEl.className = 'ibadah-mini-tag is-upcoming-tag';
        statusEl.textContent = t(lang, 'ibadahModal.upcomingBadge');
      } else {
        statusEl.className = `ibadah-mini-tag${curQ ? ` is-qual-${curQ}` : ' is-unrecorded-tag'}`;
        statusEl.textContent = getQualityLabel(curQ, lang);
      }

      rowHead.appendChild(info);
      rowHead.appendChild(statusEl);
      row.appendChild(rowHead);

      const rowGrid = document.createElement('div');
      rowGrid.className = 'ibadah-qual-grid is-compact';
      IBADAH_QUALITY_CODES.forEach((qCode) => {
        rowGrid.appendChild(buildQualityPill(qCode, isElapsed ? curQ : null, !isElapsed, lang, (picked) => {
          if (!elapsedSet.has(pk)) return;
          store.dispatch({
            type: 'SET_PRAYER_QUALITY',
            dateStr: todayStr,
            prayerKey: pk,
            quality: picked,
            now: new Date()
          });
        }));
      });
      row.appendChild(rowGrid);
      listWrap.appendChild(row);
    });

    prayerSec.appendChild(listWrap);
    frag.appendChild(prayerSec);
  }

  // 3. Today's Active Sunnah Checklist
  const anySunnahOn = IBADAH_SUNNAH_IDS.some((sid) => Boolean(presets[sid]));
  if (anySunnahOn) {
    const sunnahSec = document.createElement('div');
    sunnahSec.className = 'ibadah-sec-block';

    const secLbl = document.createElement('div');
    secLbl.className = 'ibadah-section-kicker';
    secLbl.textContent = t(lang, 'ibadahModal.todaySunnahLabel');
    sunnahSec.appendChild(secLbl);

    const sunnahItems = getIbadahPresetsForDay(state, now, prayerTimes).filter((item) => item.kind === 'sunnah');
    const list = document.createElement('div');
    list.className = 'ibadah-sunnah-list';

    sunnahItems.forEach((item) => {
      const sid = item.id;
      if (sid === 'rawatib') {
        const row = document.createElement('div');
        row.className = `ibadah-rawatib-row${todayRawatib > 0 ? ' is-checked' : ''}`;
        row.dataset.sunnahId = 'rawatib';

        const txtCol = document.createElement('div');
        txtCol.className = 'ibadah-sunnah-text';

        const titleEl = document.createElement('span');
        titleEl.className = 'ibadah-sunnah-title';
        titleEl.textContent = item.title;

        const subEl = document.createElement('span');
        subEl.className = 'ibadah-sunnah-sub';
        subEl.textContent = getSunnahTimeDetail(item, lang, tf);

        txtCol.appendChild(titleEl);
        txtCol.appendChild(subEl);

        const ctrWrap = document.createElement('div');
        ctrWrap.className = 'ibadah-rawatib-counter';

        const minusBtn = document.createElement('button');
        minusBtn.type = 'button';
        minusBtn.className = 'stepper-btn ibadah-rawatib-step-btn is-minus';
        minusBtn.dataset.rawatibStep = '-1';
        minusBtn.textContent = '−';
        minusBtn.disabled = todayRawatib <= 0;
        minusBtn.setAttribute('aria-disabled', todayRawatib <= 0 ? 'true' : 'false');
        minusBtn.setAttribute('aria-label', t(lang, 'ibadahModal.rawatibStepMinusAria'));
        minusBtn.addEventListener('click', () => {
          if (minusBtn.disabled) return;
          store.dispatch({ type: 'STEP_RAWATIB_LOG', dateStr: todayStr, delta: -1, now: new Date() });
        });

        const valEl = document.createElement('span');
        valEl.className = 'font-mono-tabular ibadah-rawatib-val';
        valEl.textContent = `${todayRawatib} / ${IBADAH_RAWATIB_MAX}`;

        const plusBtn = document.createElement('button');
        plusBtn.type = 'button';
        plusBtn.className = 'stepper-btn ibadah-rawatib-step-btn is-plus';
        plusBtn.dataset.rawatibStep = '1';
        plusBtn.textContent = '+';
        plusBtn.disabled = todayRawatib >= IBADAH_RAWATIB_MAX;
        plusBtn.setAttribute('aria-disabled', todayRawatib >= IBADAH_RAWATIB_MAX ? 'true' : 'false');
        plusBtn.setAttribute('aria-label', t(lang, 'ibadahModal.rawatibStepPlusAria'));
        plusBtn.addEventListener('click', () => {
          if (plusBtn.disabled) return;
          store.dispatch({ type: 'STEP_RAWATIB_LOG', dateStr: todayStr, delta: 1, now: new Date() });
        });

        ctrWrap.appendChild(minusBtn);
        ctrWrap.appendChild(valEl);
        ctrWrap.appendChild(plusBtn);
        row.appendChild(txtCol);
        row.appendChild(ctrWrap);
        list.appendChild(row);
        return;
      }

      const checked = todaySunnah.includes(sid);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ibadah-sunnah-btn${checked ? ' is-checked' : ''}`;
      btn.dataset.sunnahId = sid;
      btn.setAttribute('aria-pressed', checked ? 'true' : 'false');

      const box = document.createElement('span');
      box.className = 'ibadah-check-box';
      box.setAttribute('aria-hidden', 'true');
      box.textContent = checked ? '✓' : '';

      const txtCol = document.createElement('span');
      txtCol.className = 'ibadah-sunnah-text';

      const titleEl = document.createElement('span');
      titleEl.className = 'ibadah-sunnah-title';
      titleEl.textContent = item.title;

      const subEl = document.createElement('span');
      subEl.className = 'ibadah-sunnah-sub';
      subEl.textContent = getSunnahTimeDetail(item, lang, tf);

      txtCol.appendChild(titleEl);
      txtCol.appendChild(subEl);
      btn.appendChild(box);
      btn.appendChild(txtCol);

      btn.addEventListener('click', () => {
        store.dispatch({
          type: 'TOGGLE_SUNNAH_LOG',
          dateStr: todayStr,
          sunnahId: sid,
          now: new Date()
        });
      });
      list.appendChild(btn);
    });

    if (presets.puasa_senin_kamis && dow !== 1 && dow !== 4) {
      const lockedBtn = document.createElement('button');
      lockedBtn.type = 'button';
      lockedBtn.className = 'ibadah-sunnah-btn is-day-locked';
      lockedBtn.dataset.sunnahId = 'puasa_senin_kamis';
      lockedBtn.disabled = true;
      lockedBtn.setAttribute('aria-disabled', 'true');

      const box = document.createElement('span');
      box.className = 'ibadah-check-box';
      box.setAttribute('aria-hidden', 'true');
      box.textContent = '';

      const txtCol = document.createElement('span');
      txtCol.className = 'ibadah-sunnah-text';

      const titleEl = document.createElement('span');
      titleEl.className = 'ibadah-sunnah-title';
      titleEl.textContent = t(lang, 'ibadahModal.sunnahName.puasa_senin_kamis');

      const subEl = document.createElement('span');
      subEl.className = 'ibadah-sunnah-sub';
      subEl.textContent = t(lang, 'ibadahModal.monThuOnly');

      txtCol.appendChild(titleEl);
      txtCol.appendChild(subEl);
      lockedBtn.appendChild(box);
      lockedBtn.appendChild(txtCol);
      list.appendChild(lockedBtn);
    }

    sunnahSec.appendChild(list);
    frag.appendChild(sunnahSec);
  }
  commitPanelContent(panel, frag);
}

function renderSummaryLegend(parent, stats, lang) {
  const sec = document.createElement('div');
  sec.className = 'ibadah-sec-block';

  const headRow = document.createElement('div');
  headRow.className = 'ibadah-sec-head';

  const lbl = document.createElement('div');
  lbl.className = 'ibadah-section-kicker';
  lbl.textContent = t(lang, 'ibadahModal.summaryKicker');

  const meta = document.createElement('div');
  meta.className = 'font-mono-tabular ibadah-sec-meta';
  const sum = stats.summary;
  meta.textContent = sum.elapsedTotal > 0
    ? t(lang, 'ibadahModal.summaryCounts', {
        logged: sum.loggedTotal,
        elapsed: sum.elapsedTotal,
        unrecorded: sum.unrecorded
      })
    : t(lang, 'ibadahModal.noPrayerRecords');

  headRow.appendChild(lbl);
  headRow.appendChild(meta);
  sec.appendChild(headRow);

  const legendGrid = document.createElement('div');
  legendGrid.className = 'ibadah-legend-grid';

  const loggedDenom = sum.loggedTotal;
  const pctLogged = (n) => (loggedDenom > 0 ? Math.round((n / loggedDenom) * 100) : 0);
  const pctElapsed = (n) => (sum.elapsedTotal > 0 ? Math.round((n / sum.elapsedTotal) * 100) : 0);

  const items = [
    {
      cls: 'is-j',
      label: getQualityLabel('j', lang),
      valText: `${sum.congregation} (${pctLogged(sum.congregation)}%)`
    },
    {
      cls: 'is-a',
      label: getQualityLabel('a', lang),
      valText: `${sum.onTime} (${pctLogged(sum.onTime)}%)`
    },
    {
      cls: 'is-l',
      label: getQualityLabel('l', lang),
      valText: `${sum.endTime} (${pctLogged(sum.endTime)}%)`
    },
    {
      cls: 'is-u',
      label: getQualityLabel(null, lang),
      valText: sum.elapsedTotal > 0 ? `${sum.unrecorded}/${sum.elapsedTotal} (${pctElapsed(sum.unrecorded)}%)` : '0'
    }
  ];

  items.forEach((it) => {
    const card = document.createElement('div');
    card.className = 'ibadah-legend-card';

    const top = document.createElement('div');
    top.className = 'ibadah-legend-top';

    const swatch = document.createElement('span');
    swatch.className = `ibadah-swatch ${it.cls}`;
    swatch.setAttribute('aria-hidden', 'true');

    const title = document.createElement('span');
    title.className = 'ibadah-legend-label';
    title.textContent = it.label;

    top.appendChild(swatch);
    top.appendChild(title);

    const val = document.createElement('div');
    val.className = 'font-mono-tabular ibadah-legend-val';
    val.textContent = it.valText;

    card.appendChild(top);
    card.appendChild(val);
    legendGrid.appendChild(card);
  });

  sec.appendChild(legendGrid);
  parent.appendChild(sec);
}

function getHeatmapTierClass(day) {
  if (day.elapsedCount === 0) {
    return (day.sunnahChecked && day.sunnahChecked.length > 0) || day.rawatibCount > 0
      ? 'is-sunnah-only'
      : 'is-empty-history';
  }
  if (day.loggedCount === 0) return 'is-unrecorded';
  const score = ((day.counts.j * 3) + (day.counts.a * 2) + (day.counts.l * 1)) / day.loggedCount;
  const partialCls = day.counts.unrecorded > 0 ? ' has-unrecorded' : '';
  if (score >= 2.5) return `is-tier-j${partialCls}`;
  if (score >= 1.75) return `is-tier-a${partialCls}`;
  return `is-tier-l${partialCls}`;
}

function renderDayDetailBox(container, day, state, now, lang) {
  while (container.firstChild) container.removeChild(container.firstChild);
  if (!day) return;

  const todayStr = getLocalDateString(now);
  const prayerTimes = getActivePrayerTimes(state, now);
  const elapsedTodaySet = day.isToday
    ? new Set(getElapsedPrayerKeysForDate(todayStr, todayStr, prayerTimes, now))
    : null;

  const head = document.createElement('div');
  head.className = 'ibadah-detail-head';

  const title = document.createElement('span');
  title.className = 'ibadah-detail-date';
  title.textContent = formatDateBadgeText(day.dateStr, day.dow, lang);

  head.appendChild(title);
  if (day.isToday) {
    const todayPill = document.createElement('span');
    todayPill.className = 'ibadah-mini-tag is-active-tag';
    todayPill.textContent = t(lang, 'ibadahModal.todayTag');
    head.appendChild(todayPill);
  }
  container.appendChild(head);

  if (day.elapsedCount === 0 && day.loggedCount === 0
      && (!day.sunnahChecked || day.sunnahChecked.length === 0) && !(day.rawatibCount > 0)) {
    const emptyNote = document.createElement('p');
    emptyNote.className = 'ibadah-detail-note';
    emptyNote.textContent = day.isToday
      ? t(lang, 'ibadahModal.noElapsedToday')
      : t(lang, 'ibadahModal.trackingNotStarted');
    container.appendChild(emptyNote);
  }

  const prayerGrid = document.createElement('div');
  prayerGrid.className = 'ibadah-detail-prayers';

  IBADAH_PRAYER_KEYS.forEach((pk) => {
    const q = day.prayers[pk] || null;
    const isUpcoming = Boolean(day.isToday && elapsedTodaySet && !elapsedTodaySet.has(pk));

    const pill = document.createElement('div');
    let cls = 'is-unrecorded';
    let statusText = getQualityLabel(null, lang);
    if (isUpcoming) {
      cls = 'is-upcoming';
      statusText = t(lang, 'ibadahModal.upcomingBadge');
    } else if (day.elapsedCount === 0 && !q) {
      cls = 'is-inactive';
      statusText = '—';
    } else if (q) {
      cls = `is-qual-${q}`;
      statusText = getQualityLabel(q, lang);
    }
    pill.className = `ibadah-detail-prayer-chip ${cls}`;

    const nameEl = document.createElement('span');
    nameEl.className = 'ibadah-detail-prayer-name';
    nameEl.textContent = getPrayerLabel(pk, lang, false);

    const valEl = document.createElement('span');
    valEl.className = 'ibadah-detail-prayer-val';
    valEl.textContent = statusText;

    pill.appendChild(nameEl);
    pill.appendChild(valEl);
    prayerGrid.appendChild(pill);
  });
  container.appendChild(prayerGrid);

  const sunnahRow = document.createElement('div');
  sunnahRow.className = 'ibadah-detail-sunnah';
  const sunnahKicker = document.createElement('span');
  sunnahKicker.className = 'ibadah-detail-sunnah-kicker';
  sunnahKicker.textContent = `${t(lang, 'ibadahModal.sunnahRecordedLabel')}: `;

  const sunnahNames = (day.sunnahChecked || []).map((sid) => t(lang, `ibadahModal.sunnahName.${sid}`));
  if (day.rawatibCount > 0) {
    sunnahNames.push(t(lang, 'ibadahModal.rawatibDetailChip', {
      count: day.rawatibCount,
      max: IBADAH_RAWATIB_MAX
    }));
  }
  const sunnahVal = document.createElement('span');
  sunnahVal.className = 'ibadah-detail-sunnah-val';
  sunnahVal.textContent = sunnahNames.length > 0 ? sunnahNames.join(' · ') : t(lang, 'ibadahModal.noSunnahThatDay');

  sunnahRow.appendChild(sunnahKicker);
  sunnahRow.appendChild(sunnahVal);
  container.appendChild(sunnahRow);
}

function renderHeatmap30Days(parent, stats, state, now, lang) {
  const sec = document.createElement('div');
  sec.className = 'ibadah-sec-block';

  const headRow = document.createElement('div');
  headRow.className = 'ibadah-sec-head';

  const lbl = document.createElement('div');
  lbl.className = 'ibadah-section-kicker';
  lbl.textContent = t(lang, 'ibadahModal.heatmapKicker');

  const hint = document.createElement('div');
  hint.className = 'ibadah-sec-meta';
  hint.textContent = t(lang, 'ibadahModal.tapDayHint');

  headRow.appendChild(lbl);
  headRow.appendChild(hint);
  sec.appendChild(headRow);

  const card = document.createElement('div');
  card.className = 'ibadah-chart-card';

  const weekdaysRow = document.createElement('div');
  weekdaysRow.className = 'ibadah-heatmap-weekdays';
  [1, 2, 3, 4, 5, 6, 0].forEach((dow) => {
    const wEl = document.createElement('span');
    wEl.className = 'ibadah-heatmap-wday';
    wEl.textContent = getDayName(dow, lang, 'short');
    weekdaysRow.appendChild(wEl);
  });
  card.appendChild(weekdaysRow);

  const grid = document.createElement('div');
  grid.className = 'ibadah-heatmap-grid';

  const days = stats.days30;
  const fallbackDay = days[days.length - 1];
  const matchedDay = days.find((d) => d.dateStr === selectedDayStr) || fallbackDay;
  if (matchedDay) selectedDayStr = matchedDay.dateStr;

  if (days.length > 0) {
    const startPad = (days[0].dow + 6) % 7;
    for (let i = 0; i < startPad; i += 1) {
      const sp = document.createElement('span');
      sp.className = 'ibadah-heatmap-spacer';
      sp.setAttribute('aria-hidden', 'true');
      grid.appendChild(sp);
    }
  }

  days.forEach((day) => {
    const isSel = matchedDay && day.dateStr === matchedDay.dateStr;
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = `ibadah-heatmap-cell ${getHeatmapTierClass(day)}${day.isToday ? ' is-today' : ''}${isSel ? ' is-selected' : ''}`;
    cell.dataset.dateStr = day.dateStr;
    cell.textContent = String(Number(day.dateStr.slice(8, 10)));
    cell.setAttribute('aria-pressed', isSel ? 'true' : 'false');
    cell.setAttribute('aria-label', `${formatDateBadgeText(day.dateStr, day.dow, lang)} · ${day.loggedCount}/${day.elapsedCount}`);
    cell.addEventListener('click', () => {
      selectedDayStr = day.dateStr;
      renderStatsTab(store.getState(), new Date());
    });
    grid.appendChild(cell);
  });

  card.appendChild(grid);

  const detailBox = document.createElement('div');
  detailBox.className = 'ibadah-detail-box';
  renderDayDetailBox(detailBox, matchedDay, state, now, lang);
  card.appendChild(detailBox);

  sec.appendChild(card);
  parent.appendChild(sec);
}

function renderMonthDetailBox(container, monthObj, lang) {
  while (container.firstChild) container.removeChild(container.firstChild);
  if (!monthObj) return;

  const head = document.createElement('div');
  head.className = 'ibadah-detail-head';

  const title = document.createElement('span');
  title.className = 'ibadah-detail-date';
  title.textContent = `${getMonthName(monthObj.monthIdx, lang)} ${monthObj.year}`;

  const logged = monthObj.counts.j + monthObj.counts.a + monthObj.counts.l;
  const meta = document.createElement('span');
  meta.className = 'font-mono-tabular ibadah-detail-meta';
  meta.textContent = monthObj.elapsedTotal > 0
    ? `${logged}/${monthObj.elapsedTotal}`
    : t(lang, 'ibadahModal.noElapsedMonth');

  head.appendChild(title);
  head.appendChild(meta);
  container.appendChild(head);

  const pctLog = (n) => (logged > 0 ? Math.round((n / logged) * 100) : 0);
  const pctEl = (n) => (monthObj.elapsedTotal > 0 ? Math.round((n / monthObj.elapsedTotal) * 100) : 0);

  const grid = document.createElement('div');
  grid.className = 'ibadah-month-metrics';

  [
    { cls: 'is-j', lbl: getQualityLabel('j', lang), txt: `${monthObj.counts.j} (${pctLog(monthObj.counts.j)}%)` },
    { cls: 'is-a', lbl: getQualityLabel('a', lang), txt: `${monthObj.counts.a} (${pctLog(monthObj.counts.a)}%)` },
    { cls: 'is-l', lbl: getQualityLabel('l', lang), txt: `${monthObj.counts.l} (${pctLog(monthObj.counts.l)}%)` },
    {
      cls: 'is-u',
      lbl: getQualityLabel(null, lang),
      txt: monthObj.elapsedTotal > 0
        ? `${monthObj.counts.unrecorded} (${pctEl(monthObj.counts.unrecorded)}%)`
        : '0 (0%)'
    }
  ].forEach((row) => {
    const item = document.createElement('div');
    item.className = `ibadah-month-metric-chip ${row.cls}`;

    const lEl = document.createElement('span');
    lEl.className = 'ibadah-month-metric-lbl';
    lEl.textContent = row.lbl;

    const vEl = document.createElement('span');
    vEl.className = 'font-mono-tabular ibadah-month-metric-val';
    vEl.textContent = row.txt;

    item.appendChild(lEl);
    item.appendChild(vEl);
    grid.appendChild(item);
  });

  container.appendChild(grid);
}

function renderStackedBarChart12Months(parent, stats, lang) {
  const sec = document.createElement('div');
  sec.className = 'ibadah-sec-block';

  const headRow = document.createElement('div');
  headRow.className = 'ibadah-sec-head';

  const lbl = document.createElement('div');
  lbl.className = 'ibadah-section-kicker';
  lbl.textContent = t(lang, 'ibadahModal.chart12mKicker');

  const hint = document.createElement('div');
  hint.className = 'ibadah-sec-meta';
  hint.textContent = t(lang, 'ibadahModal.tapMonthHint');

  headRow.appendChild(lbl);
  headRow.appendChild(hint);
  sec.appendChild(headRow);

  const card = document.createElement('div');
  card.className = 'ibadah-chart-card';

  const months = stats.months12;
  const fallbackMonth = months[months.length - 1];
  const matchedMonth = months.find((m) => m.monthKey === selectedMonthKey) || fallbackMonth;
  if (matchedMonth) selectedMonthKey = matchedMonth.monthKey;

  const maxCap = Math.max(1, ...months.map((m) => m.elapsedTotal));
  const svgW = 360;
  const svgH = 156;
  const padL = 28;
  const padR = 6;
  const padT = 10;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const baseY = padT + plotH;
  const colW = plotW / 12;
  const barW = 16;

  const midCap = Math.round(maxCap / 2);
  const midY = (baseY - (midCap / maxCap) * plotH).toFixed(2);
  const hasRealMax = months.some((m) => m.elapsedTotal > 0);
  const topLabel = hasRealMax ? String(maxCap) : '0';
  const midLabel = hasRealMax && midCap > 0 ? String(midCap) : '';

  const parts = [];
  parts.push(`<svg class="ibadah-svg-chart" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="${escapeSvgAttr(t(lang, 'ibadahModal.chart12mKicker'))}">`);
  parts.push(`<line class="ibadah-svg-grid" x1="${padL}" y1="${padT}" x2="${svgW - padR}" y2="${padT}" stroke-dasharray="3 3"/>`);
  if (midLabel) {
    parts.push(`<line class="ibadah-svg-grid" x1="${padL}" y1="${midY}" x2="${svgW - padR}" y2="${midY}" stroke-dasharray="3 3"/>`);
    parts.push(`<text class="ibadah-svg-ylabel" x="${padL - 5}" y="${Number(midY) + 3}" text-anchor="end">${midLabel}</text>`);
  }
  parts.push(`<text class="ibadah-svg-ylabel" x="${padL - 5}" y="${padT + 4}" text-anchor="end">${topLabel}</text>`);
  parts.push(`<line class="ibadah-svg-axis" x1="${padL}" y1="${baseY}" x2="${svgW - padR}" y2="${baseY}"/>`);
  parts.push(`<text class="ibadah-svg-ylabel" x="${padL - 5}" y="${baseY + 3}" text-anchor="end">0</text>`);

  months.forEach((m, idx) => {
    const colX = padL + idx * colW;
    const barX = colX + (colW - barW) / 2;
    const isSel = matchedMonth && m.monthKey === matchedMonth.monthKey;
    const shortMonth = getMonthName(m.monthIdx, lang).slice(0, 3);
    const logged = m.counts.j + m.counts.a + m.counts.l;
    const ariaTxt = `${getMonthName(m.monthIdx, lang)} ${m.year}: ${logged}/${m.elapsedTotal}`;

    parts.push(`<g class="ibadah-month-col${isSel ? ' is-selected' : ''}">`);
    parts.push(`<rect class="ibadah-month-col-bg${isSel ? ' is-selected' : ''}" x="${(colX + 1).toFixed(2)}" y="${padT - 2}" width="${(colW - 2).toFixed(2)}" height="${plotH + 20}" rx="5" pointer-events="none"/>`);

    if (m.elapsedTotal > 0) {
      const totalH = Math.max(4, (m.elapsedTotal / maxCap) * plotH);
      const countsArr = [m.counts.j, m.counts.a, m.counts.l, m.counts.unrecorded];
      const rawH = countsArr.map((cnt) => (cnt > 0 ? Math.max(1.5, (cnt / m.elapsedTotal) * totalH) : 0));
      const rawSum = rawH.reduce((a, b) => a + b, 0) || 1;
      const scale = totalH / rawSum;
      const heights = rawH.map((h) => h * scale);

      let curY = baseY;
      // Stack bottom -> top: Berjamaah (j) -> Awal Waktu (a) -> Akhir Waktu (l) -> Tidak Terdata (unrecorded)
      if (heights[0] > 0) {
        curY -= heights[0];
        parts.push(`<rect x="${barX.toFixed(2)}" y="${curY.toFixed(2)}" width="${barW}" height="${heights[0].toFixed(2)}" fill="var(--accent)" pointer-events="none"/>`);
      }
      if (heights[1] > 0) {
        curY -= heights[1];
        parts.push(`<rect x="${barX.toFixed(2)}" y="${curY.toFixed(2)}" width="${barW}" height="${heights[1].toFixed(2)}" fill="var(--ibadah-ontime)" pointer-events="none"/>`);
      }
      if (heights[2] > 0) {
        curY -= heights[2];
        parts.push(`<rect x="${barX.toFixed(2)}" y="${curY.toFixed(2)}" width="${barW}" height="${heights[2].toFixed(2)}" fill="var(--border-strong)" pointer-events="none"/>`);
      }
      if (heights[3] > 0) {
        curY -= heights[3];
        parts.push(`<rect x="${barX.toFixed(2)}" y="${curY.toFixed(2)}" width="${barW}" height="${heights[3].toFixed(2)}" rx="1.5" fill="var(--bg-subtle)" stroke="var(--border-mid)" stroke-width="1" stroke-dasharray="2.5 2" pointer-events="none"/>`);
      }
    } else {
      parts.push(`<rect x="${barX.toFixed(2)}" y="${baseY - 2}" width="${barW}" height="2" rx="1" fill="var(--border-hairline)" pointer-events="none"/>`);
    }

    parts.push(`<text class="ibadah-svg-xlabel${isSel ? ' is-selected' : ''}" x="${(colX + colW / 2).toFixed(2)}" y="${baseY + 14}" text-anchor="middle" pointer-events="none">${escapeSvgAttr(shortMonth)}</text>`);
    parts.push(`<rect class="ibadah-month-hit${isSel ? ' is-selected' : ''}" data-month-idx="${idx}" data-month-key="${m.monthKey}" x="${colX.toFixed(2)}" y="${padT - 4}" width="${colW.toFixed(2)}" height="${plotH + 24}" rx="4" fill="transparent" pointer-events="all" role="button" tabindex="0" aria-label="${escapeSvgAttr(ariaTxt)}"/>`);
    parts.push('</g>');
  });
  parts.push('</svg>');

  const svgWrap = document.createElement('div');
  svgWrap.className = 'ibadah-svg-wrap';
  svgWrap.innerHTML = parts.join('');

  svgWrap.querySelectorAll('.ibadah-month-hit').forEach((hitEl) => {
    const mKey = hitEl.getAttribute('data-month-key');
    const selectMonth = () => {
      if (!mKey) return;
      selectedMonthKey = mKey;
      renderStatsTab(store.getState(), new Date());
    };
    hitEl.addEventListener('click', selectMonth);
    hitEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        selectMonth();
      }
    });
  });

  card.appendChild(svgWrap);

  const detailBox = document.createElement('div');
  detailBox.className = 'ibadah-detail-box';
  renderMonthDetailBox(detailBox, matchedMonth, lang);
  card.appendChild(detailBox);

  sec.appendChild(card);
  parent.appendChild(sec);
}

function renderPerPrayerBars(parent, stats, lang) {
  const sec = document.createElement('div');
  sec.className = 'ibadah-sec-block';

  const lbl = document.createElement('div');
  lbl.className = 'ibadah-section-kicker';
  lbl.textContent = t(lang, 'ibadahModal.byPrayerKicker');
  sec.appendChild(lbl);

  const card = document.createElement('div');
  card.className = 'ibadah-chart-card ibadah-hbar-list';

  IBADAH_PRAYER_KEYS.forEach((pk) => {
    const item = stats.byPrayer[pk] || { j: 0, a: 0, l: 0, unrecorded: 0, elapsedTotal: 0 };
    const total = item.elapsedTotal;
    const logged = item.j + item.a + item.l;

    const row = document.createElement('div');
    row.className = 'ibadah-hbar-row';
    row.dataset.prayerKey = pk;

    const top = document.createElement('div');
    top.className = 'ibadah-hbar-head';

    const nameEl = document.createElement('span');
    nameEl.className = 'ibadah-hbar-name';
    nameEl.textContent = getPrayerLabel(pk, lang, false);

    const numsEl = document.createElement('span');
    numsEl.className = 'font-mono-tabular ibadah-hbar-nums';
    if (total > 0) {
      numsEl.textContent = `${item.j}/${item.a}/${item.l} · ${item.unrecorded} (${logged}/${total})`;
    } else {
      numsEl.textContent = '0/0';
    }

    top.appendChild(nameEl);
    top.appendChild(numsEl);
    row.appendChild(top);

    const track = document.createElement('div');
    track.className = 'ibadah-hbar-track';
    if (total > 0) {
      [
        { cls: 'is-seg-j', val: item.j },
        { cls: 'is-seg-a', val: item.a },
        { cls: 'is-seg-l', val: item.l },
        { cls: 'is-seg-u', val: item.unrecorded }
      ].forEach((seg) => {
        if (seg.val <= 0) return;
        const el = document.createElement('span');
        el.className = `ibadah-hbar-seg ${seg.cls}`;
        el.style.width = `${((seg.val / total) * 100).toFixed(2)}%`;
        track.appendChild(el);
      });
    }
    row.appendChild(track);
    card.appendChild(row);
  });

  sec.appendChild(card);
  parent.appendChild(sec);
}

function renderSunnahConsistencyCards(parent, stats, rangeMode, lang) {
  const sec = document.createElement('div');
  sec.className = 'ibadah-sec-block';

  const lbl = document.createElement('div');
  lbl.className = 'ibadah-section-kicker';
  lbl.textContent = t(lang, 'ibadahModal.sunnahStatsKicker');
  sec.appendChild(lbl);

  if (!stats.sunnahStats || stats.sunnahStats.length === 0) {
    const emptyCard = document.createElement('div');
    emptyCard.className = 'ibadah-chart-card';
    const note = document.createElement('p');
    note.className = 'ibadah-detail-note';
    note.textContent = t(lang, 'ibadahModal.noSunnahRecords');
    emptyCard.appendChild(note);
    sec.appendChild(emptyCard);
    parent.appendChild(sec);
    return;
  }

  const list = document.createElement('div');
  list.className = 'ibadah-sunnah-stats-list';

  stats.sunnahStats.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'ibadah-chart-card ibadah-sunnah-stat-card';
    card.dataset.sunnahId = item.id;

    const top = document.createElement('div');
    top.className = 'ibadah-hbar-head';

    const titleEl = document.createElement('span');
    titleEl.className = 'ibadah-hbar-name';
    titleEl.textContent = t(lang, `ibadahModal.sunnahName.${item.id}`);

    const targetDenom = Number.isFinite(Number(item.targetTotal))
      ? Number(item.targetTotal)
      : (item.id === 'rawatib' ? item.applicableDays * IBADAH_RAWATIB_MAX : item.applicableDays);
    const pct = targetDenom > 0 ? Math.round((item.doneCount / targetDenom) * 100) : 0;
    const ratioEl = document.createElement('span');
    ratioEl.className = 'font-mono-tabular ibadah-hbar-nums';
    if (item.id === 'rawatib') {
      ratioEl.textContent = t(lang, 'ibadahModal.rawatibRatio', {
        done: item.doneCount,
        target: targetDenom,
        pct
      });
    } else {
      const baseText = t(lang, 'ibadahModal.sunnahRatio', {
        done: item.doneCount,
        applicable: item.applicableDays,
        pct
      });
      ratioEl.textContent = item.id === 'puasa_senin_kamis'
        ? `${baseText} · ${t(lang, 'ibadahModal.monThuTag')}`
        : baseText;
    }

    top.appendChild(titleEl);
    top.appendChild(ratioEl);
    card.appendChild(top);

    const track = document.createElement('div');
    track.className = 'ibadah-hbar-track';
    if (targetDenom > 0 && item.doneCount > 0) {
      const fill = document.createElement('span');
      fill.className = 'ibadah-hbar-seg is-seg-j';
      fill.style.width = `${Math.min(100, Math.max(2, (item.doneCount / targetDenom) * 100)).toFixed(2)}%`;
      track.appendChild(fill);
    }
    card.appendChild(track);

    if (rangeMode === '12m' && Array.isArray(item.monthlySeries)) {
      const dotsWrap = document.createElement('div');
      dotsWrap.className = 'ibadah-dots-wrap';

      const dotsCaption = document.createElement('span');
      dotsCaption.className = 'ibadah-dots-caption';
      dotsCaption.textContent = t(lang, 'ibadahModal.trend12mLabel');

      const dotsRow = document.createElement('div');
      dotsRow.className = 'ibadah-dots-row';

      item.monthlySeries.forEach((mPt) => {
        const mTarget = Number.isFinite(Number(mPt.targetTotal))
          ? Number(mPt.targetTotal)
          : (item.id === 'rawatib' ? mPt.applicableDays * IBADAH_RAWATIB_MAX : mPt.applicableDays);
        const dot = document.createElement('span');
        let dotCls = 'is-dot-empty';
        if (mTarget > 0) {
          if (mPt.doneCount === 0) dotCls = 'is-dot-zero';
          else {
            const ratio = mPt.doneCount / mTarget;
            if (ratio >= 0.7) dotCls = 'is-dot-high';
            else if (ratio >= 0.3) dotCls = 'is-dot-mid';
            else dotCls = 'is-dot-low';
          }
        }
        dot.className = `ibadah-month-dot ${dotCls}`;
        const mName = getMonthName(mPt.monthIdx, lang).slice(0, 3);
        const dotTitle = `${mName} ${mPt.year}: ${mPt.doneCount}/${mTarget}`;
        dot.setAttribute('title', dotTitle);
        dot.setAttribute('aria-label', dotTitle);
        dotsRow.appendChild(dot);
      });

      dotsWrap.appendChild(dotsCaption);
      dotsWrap.appendChild(dotsRow);
      card.appendChild(dotsWrap);
    }

    list.appendChild(card);
  });

  sec.appendChild(list);
  parent.appendChild(sec);
}

function renderStatsTab(state, now) {
  const panel = dom.ibadahStatsPanel;
  if (!panel) return;
  const frag = document.createDocumentFragment();

  const lang = normalizeLang(state && state.language);
  const rangeMode = activeStatsRange === '12m' ? '12m' : '30d';
  const stats = computeIbadahStats(state, now, rangeMode);

  // Range Toggle [ 30 Hari | 12 Bulan ]
  const rangeRow = document.createElement('div');
  rangeRow.className = 'ibadah-range-tabs';
  rangeRow.setAttribute('role', 'tablist');
  rangeRow.setAttribute('aria-label', t(lang, 'ibadahModal.rangeTabsAria'));

  [
    { id: '30d', label: t(lang, 'ibadahModal.range30d') },
    { id: '12m', label: t(lang, 'ibadahModal.range12m') }
  ].forEach((rOpt) => {
    const isSel = rangeMode === rOpt.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `help-book-tab ibadah-range-btn${isSel ? ' is-active' : ''}`;
    btn.dataset.ibadahRange = rOpt.id;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', isSel ? 'true' : 'false');
    btn.textContent = rOpt.label;
    btn.addEventListener('click', () => {
      if (activeStatsRange === rOpt.id) return;
      selectIbadahStatsRange(rOpt.id, new Date());
    });
    rangeRow.appendChild(btn);
  });

  frag.appendChild(rangeRow);

  renderSummaryLegend(frag, stats, lang);

  if (rangeMode === '12m') {
    renderStackedBarChart12Months(frag, stats, lang);
  } else {
    renderHeatmap30Days(frag, stats, state, now, lang);
  }

  renderPerPrayerBars(frag, stats, lang);
  renderSunnahConsistencyCards(frag, stats, rangeMode, lang);
  commitPanelContent(panel, frag);
}

export function setIbadahStatsUiCallbacks(cbs) {
  ibadahUiCallbacks = { ...ibadahUiCallbacks, ...(cbs || {}) };
}

export function renderIbadahStatsModal(now = new Date()) {
  const state = store.getState();
  const lang = normalizeLang(state && state.language);

  if (dom.ibadahStatsHeading) {
    dom.ibadahStatsHeading.textContent = t(lang, 'ibadahModal.title');
  }
  if (dom.ibadahTabTodayBtn) {
    const isToday = activeIbadahTab === 'today';
    dom.ibadahTabTodayBtn.textContent = t(lang, 'ibadahModal.tabToday');
    dom.ibadahTabTodayBtn.classList.toggle('is-active', isToday);
    dom.ibadahTabTodayBtn.setAttribute('aria-selected', isToday ? 'true' : 'false');
  }
  if (dom.ibadahTabStatsBtn) {
    const isStats = activeIbadahTab === 'stats';
    dom.ibadahTabStatsBtn.textContent = t(lang, 'ibadahModal.tabStats');
    dom.ibadahTabStatsBtn.classList.toggle('is-active', isStats);
    dom.ibadahTabStatsBtn.setAttribute('aria-selected', isStats ? 'true' : 'false');
  }

  if (dom.ibadahTodayPanel) {
    dom.ibadahTodayPanel.classList.toggle('hidden', activeIbadahTab !== 'today');
  }
  if (dom.ibadahStatsPanel) {
    dom.ibadahStatsPanel.classList.toggle('hidden', activeIbadahTab !== 'stats');
  }

  if (activeIbadahTab === 'today') {
    clearPanelContent(dom.ibadahStatsPanel);
    renderTodayTab(state, now);
  } else {
    clearPanelContent(dom.ibadahTodayPanel);
    renderStatsTab(state, now);
  }
}

export function renderIbadahStatsIfOpen(now = new Date()) {
  if (!dom.ibadahStatsOverlay || dom.ibadahStatsOverlay.classList.contains('hidden')) return;
  renderIbadahStatsModal(now);
}

export function selectIbadahStatsTab(tabId, now = new Date()) {
  activeIbadahTab = tabId === 'stats' ? 'stats' : 'today';
  renderIbadahStatsModal(now);
  if (dom.ibadahStatsScroll) dom.ibadahStatsScroll.scrollTop = 0;
}

export function selectIbadahStatsRange(rangeMode, now = new Date()) {
  activeStatsRange = rangeMode === '12m' ? '12m' : '30d';
  renderIbadahStatsModal(now);
}

export function openIbadahStats(now = new Date()) {
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  if (typeof ibadahUiCallbacks.onBeforeOpen === 'function') ibadahUiCallbacks.onBeforeOpen();

  const state = store.getState();
  const todayStr = getLocalDateString(now);
  activeIbadahTab = hasAnyIbadahPresetEnabled(state) ? 'today' : 'stats';
  selectedDayStr = todayStr;
  selectedMonthKey = todayStr.slice(0, 7);

  renderIbadahStatsModal(now);
  if (dom.ibadahStatsOverlay) {
    dom.ibadahStatsOverlay.classList.remove('hidden');
    dom.ibadahStatsOverlay.setAttribute('aria-hidden', 'false');
  }
  if (dom.openIbadahStatsBtn) {
    dom.openIbadahStatsBtn.setAttribute('aria-expanded', 'true');
  }
  if (dom.ibadahStatsScroll) dom.ibadahStatsScroll.scrollTop = 0;
}

export function closeIbadahStats() {
  if (dom.ibadahStatsOverlay) {
    dom.ibadahStatsOverlay.classList.add('hidden');
    dom.ibadahStatsOverlay.setAttribute('aria-hidden', 'true');
  }
  if (dom.openIbadahStatsBtn) {
    dom.openIbadahStatsBtn.setAttribute('aria-expanded', 'false');
  }
}

export function bindIbadahStatsEvents() {
  if (ibadahEventsBound) return;
  ibadahEventsBound = true;

  if (dom.closeIbadahStatsBtn) {
    if (!dom.closeIbadahStatsBtn.textContent) dom.closeIbadahStatsBtn.textContent = '✕';
    dom.closeIbadahStatsBtn.addEventListener('click', closeIbadahStats);
  }
  if (dom.ibadahStatsOverlay) {
    dom.ibadahStatsOverlay.addEventListener('click', (e) => {
      if (e.target === dom.ibadahStatsOverlay) closeIbadahStats();
    });
  }
  if (dom.ibadahTabTodayBtn) {
    dom.ibadahTabTodayBtn.addEventListener('click', () => selectIbadahStatsTab('today', new Date()));
  }
  if (dom.ibadahTabStatsBtn) {
    dom.ibadahTabStatsBtn.addEventListener('click', () => selectIbadahStatsTab('stats', new Date()));
  }
}