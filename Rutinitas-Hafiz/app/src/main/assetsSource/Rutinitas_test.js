#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const rawAssert = require('assert');

function normalizeRealmValue(val, seen = new WeakMap()) {
  if (!val || typeof val !== 'object') return val;
  if (seen.has(val)) return seen.get(val);
  if (typeof val.getAttribute === 'function' && typeof val.appendChild === 'function') return val;
  const tag = Object.prototype.toString.call(val);
  if (val instanceof Date || tag === '[object Date]') return new Date(val.getTime());
  if (val instanceof RegExp || tag === '[object RegExp]') return new RegExp(val.source, val.flags);
  if (tag === '[object Set]') {
    const outSet = new Set();
    seen.set(val, outSet);
    val.forEach((v) => outSet.add(normalizeRealmValue(v, seen)));
    return outSet;
  }
  if (tag === '[object Map]') {
    const outMap = new Map();
    seen.set(val, outMap);
    val.forEach((v, k) => outMap.set(normalizeRealmValue(k, seen), normalizeRealmValue(v, seen)));
    return outMap;
  }
  if (Array.isArray(val) || tag === '[object Array]') {
    const outArr = new Array(val.length);
    seen.set(val, outArr);
    for (let i = 0; i < val.length; i += 1) {
      if (Object.prototype.hasOwnProperty.call(val, i)) {
        outArr[i] = normalizeRealmValue(val[i], seen);
      }
    }
    return outArr;
  }
  const proto = Object.getPrototypeOf(val);
  const isPlain = proto === null || proto === Object.prototype || (proto && Object.getPrototypeOf(proto) === null);
  if (!isPlain) return val;
  const outObj = proto === null ? Object.create(null) : {};
  seen.set(val, outObj);
  for (const key of Object.keys(val)) {
    outObj[key] = normalizeRealmValue(val[key], seen);
  }
  return outObj;
}

const assert = Object.assign(
  (...args) => rawAssert(...args),
  rawAssert,
  {
    deepStrictEqual(actual, expected, message) {
      const a = normalizeRealmValue(actual);
      const b = normalizeRealmValue(expected);
      return message === undefined ? rawAssert.deepStrictEqual(a, b) : rawAssert.deepStrictEqual(a, b, message);
    },
    notDeepStrictEqual(actual, expected, message) {
      const a = normalizeRealmValue(actual);
      const b = normalizeRealmValue(expected);
      return message === undefined ? rawAssert.notDeepStrictEqual(a, b) : rawAssert.notDeepStrictEqual(a, b, message);
    }
  }
);

const candidatePaths = [
  process.argv[2],
  path.join(__dirname, '..', 'assets', 'Rutinitas.html'),
  path.join(__dirname, 'Rutinitas.html')
].filter(Boolean);

const htmlPath = candidatePaths.find((p) => fs.existsSync(p));
if (!htmlPath) {
  console.error('Tidak dapat menemukan Rutinitas.html. Berikan path sebagai argv[2].');
  process.exit(1);
}

const htmlSource = fs.readFileSync(htmlPath, 'utf8');
const scriptMatch = htmlSource.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) {
  console.error('Tag <script> tidak ditemukan di', htmlPath);
  process.exit(1);
}
const appScriptCode = scriptMatch[1];
const compiledAppScript = new vm.Script(appScriptCode, { filename: 'Rutinitas.final.js' });

const STORAGE_KEY = 'rutin_hifz_state_v10';

function parseHtmlTagTokens(html) {
  const tokens = [];
  const tokenRe = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z0-9-]+)\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[5] !== undefined) {
      tokens.push({ type: 'text', text: m[5] });
      continue;
    }
    if (m[2] === undefined) continue;
    const isClose = m[1] === '/';
    const tagName = m[2].toUpperCase();
    const rawAttrs = m[3] || '';
    const attrs = {};
    if (!isClose) {
      const attrRe = /([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let am;
      while ((am = attrRe.exec(rawAttrs)) !== null) {
        const k = am[1];
        const v = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
        attrs[k] = v;
      }
    }
    tokens.push({ type: isClose ? 'close' : 'open', tagName, attrs, selfClose: !isClose && m[4] === '/' });
  }
  return tokens;
}

function extractHtmlIds(html) {
  const cleanHtml = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');
  return parseHtmlTagTokens(cleanHtml)
    .filter((t) => t.type === 'open' && t.attrs.id)
    .map((t) => t.attrs.id);
}

function createAppHarness({
  initialStorage = {},
  initialWindowName = '',
  fixedNowIso = '2026-11-16T05:00:00+07:00',
  isSecureContext = true,
  protocol = null,
  geolocationBehavior = null,
  throwOnSetItem = false,
  initialIdbRaw = undefined,
  prefersDarkMode = false,
  androidBridge = null,
  fetchBehavior = null
} = {}) {
  const storageMap = new Map(
    Object.entries(initialStorage).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );

  const localStorageMock = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => {
      if (throwOnSetItem) throw new Error('QuotaExceededError');
      storageMap.set(k, String(v));
    },
    removeItem: (k) => { storageMap.delete(k); },
    clear: () => { storageMap.clear(); }
  };

  let currentNowMs = new Date(fixedNowIso).getTime();
  const RealDate = Date;
  class MockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(currentNowMs);
      else super(...args);
    }
    static now() { return currentNowMs; }
  }

  const VOID_HTML_TAGS = new Set(['AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT', 'LINK', 'META', 'PARAM', 'SOURCE', 'TRACK', 'WBR']);
  const SVG_SELF_TAGS = new Set(['PATH', 'CIRCLE', 'RECT', 'LINE', 'POLYLINE', 'POLYGON', 'ELLIPSE', 'STOP', 'USE']);
  const elementsById = new Map();
  let documentMock = null;
  let currentPrefersDark = Boolean(prefersDarkMode);
  const mediaListeners = new Set();

  function matchesAtomicSelector(el, token) {
    if (!el || !token) return false;
    let rest = token.trim();
    if (!rest) return false;

    const notChecks = [];
    rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => { notChecks.push(inner); return ''; });

    const attrRe = /\[([^=\]]+)(?:=["']?([^"'\]]*)["']?)?\]/g;
    const attrChecks = [];
    rest = rest.replace(attrRe, (_, k, v) => { attrChecks.push([k, v]); return ''; });

    const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
    if (tagMatch) {
      if (el.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }

    const idMatches = rest.match(/#[a-zA-Z0-9_-]+/g) || [];
    for (const idTok of idMatches) {
      if (el.id !== idTok.slice(1)) return false;
    }
    rest = rest.replace(/#[a-zA-Z0-9_-]+/g, '');

    const classMatches = rest.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const clsTok of classMatches) {
      if (!el.classList.contains(clsTok.slice(1))) return false;
    }

    for (const [k, expectedVal] of attrChecks) {
      const actualVal = el.getAttribute(k);
      if (expectedVal === undefined) {
        if (actualVal === null) return false;
      } else if (actualVal !== expectedVal) {
        return false;
      }
    }

    for (const neg of notChecks) {
      if (matchesAtomicSelector(el, neg)) return false;
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const raw = String(selector || '').trim();
    if (!raw || !el) return false;
    if (raw.includes(',')) return raw.split(',').some((part) => matchesSelector(el, part));
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return false;
    if (!matchesAtomicSelector(el, parts[parts.length - 1])) return false;

    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      let matchedAncestor = false;
      while (cur) {
        if (matchesAtomicSelector(cur, parts[i])) {
          matchedAncestor = true;
          cur = cur.parentElement;
          break;
        }
        cur = cur.parentElement;
      }
      if (!matchedAncestor) return false;
    }
    return true;
  }

  function makeElement({ id = '', tagName = 'DIV', attrs = {} } = {}) {
    const classSet = new Set(String(attrs.class || '').split(/\s+/).map((s) => s.trim()).filter(Boolean));
    const listeners = {};
    const childNodes = [];
    const decodeHtmlEntities = (s) => String(s)
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
    const attrMap = { ...attrs };
    if (id) attrMap.id = id;

    const datasetTarget = {};
    Object.entries(attrMap).forEach(([k, v]) => {
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        datasetTarget[camel] = String(v);
      }
    });
    const dataset = new Proxy(datasetTarget, {
      set(target, prop, val) {
        const str = String(val);
        target[prop] = str;
        const kebab = String(prop).replace(/([A-Z])/g, (ch) => `-${ch.toLowerCase()}`);
        attrMap[`data-${kebab}`] = str;
        return true;
      },
      deleteProperty(target, prop) {
        delete target[prop];
        const kebab = String(prop).replace(/([A-Z])/g, (ch) => `-${ch.toLowerCase()}`);
        delete attrMap[`data-${kebab}`];
        return true;
      }
    });

    let _elId = id ? String(id) : '';
    const el = {
      get id() { return _elId; },
      set id(v) {
        _elId = v === undefined || v === null ? '' : String(v);
        if (_elId) {
          attrMap.id = _elId;
          elementsById.set(_elId, this);
        }
      },
      tagName: String(tagName || 'DIV').toUpperCase(),
      _type: attrMap.type !== undefined ? String(attrMap.type) : '',
      get type() { return this._type || attrMap.type || ''; },
      set type(v) { this._type = String(v); attrMap.type = String(v); },
      _checked: 'checked' in attrMap,
      get checked() { return Boolean(this._checked); },
      set checked(v) { this._checked = Boolean(v); },
      _value: attrMap.value !== undefined ? String(attrMap.value) : '',
      _optionValueSet: attrMap.value !== undefined,
      _selectAssigned: false,
      get value() {
        if (this.tagName === 'SELECT') {
          if (this._selectAssigned) return this._value;
          const opts = this.options;
          return opts.length ? String(opts[0].value) : '';
        }
        if (this.tagName === 'OPTION') {
          return this._optionValueSet ? this._value : this.textContent;
        }
        return this._value;
      },
      set value(v) {
        const str = String(v);
        if (this.tagName === 'SELECT') {
          const opts = this.options;
          const hasOpt = opts.some((o) => String(o.value) === str);
          this._selectAssigned = true;
          this._value = hasOpt ? str : '';
        } else {
          if (this.tagName === 'OPTION') this._optionValueSet = true;
          this._value = str;
        }
      },
      _text: '',
      _innerHTML: '',
      _rectOverride: null,
      get textContent() {
        return childNodes.length > 0
          ? childNodes.map((c) => c.textContent).join('')
          : this._text;
      },
      set textContent(v) {
        childNodes.forEach((ch) => { if (ch) ch.parentElement = null; });
        childNodes.length = 0;
        this._innerHTML = '';
        this._text = v === undefined || v === null ? '' : String(v);
      },
      get innerHTML() { return this._innerHTML; },
      set innerHTML(val) {
        const str = String(val);
        this._innerHTML = str;
        childNodes.forEach((ch) => { if (ch) ch.parentElement = null; });
        childNodes.length = 0;
        this._text = '';
        if (str && str.includes('<')) {
          const innerTokens = parseHtmlTagTokens(str);
          const stack = [el];
          for (const tok of innerTokens) {
            if (tok.type === 'open') {
              const ch = makeElement({ id: tok.attrs.id || '', tagName: tok.tagName, attrs: tok.attrs });
              stack[stack.length - 1].appendChild(ch);
              const isSelf = tok.selfClose || VOID_HTML_TAGS.has(tok.tagName) || SVG_SELF_TAGS.has(tok.tagName);
              if (!isSelf) stack.push(ch);
            } else if (tok.type === 'close') {
              for (let i = stack.length - 1; i >= 1; i -= 1) {
                if (stack[i].tagName === tok.tagName) { stack.length = i; break; }
              }
            } else if (tok.type === 'text') {
              const top = stack[stack.length - 1];
              if (top) {
                const txtNode = makeElement({ tagName: '#TEXT' });
                txtNode.textContent = decodeHtmlEntities(tok.text);
                top.appendChild(txtNode);
              }
            }
          }
        } else if (str) {
          this._text = decodeHtmlEntities(str);
        }
      },
      disabled: 'disabled' in attrMap,
      style: {
        setProperty(k, v) { this[k] = v; }
      },
      dataset,
      files: [],
      scrollTop: 0,
      parentElement: null,
      get parentNode() { return this.parentElement; },
      get childNodes() { return childNodes; },
      get firstChild() { return childNodes[0] || null; },
      get children() { return childNodes.filter((c) => !c.tagName.startsWith('#')); },
      get options() { return childNodes.filter((c) => c.tagName === 'OPTION'); },
      get selectedIndex() {
        const opts = this.options;
        const idx = opts.findIndex((o) => String(o.value) === String(this.value));
        return idx >= 0 ? idx : 0;
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(val) {
        classSet.clear();
        String(val || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
      },
      classList: {
        add: (...cls) => cls.forEach((c) => c && classSet.add(c)),
        remove: (...cls) => cls.forEach((c) => c && classSet.delete(c)),
        toggle: (c, force) => {
          if (force === true) { classSet.add(c); return true; }
          if (force === false) { classSet.delete(c); return false; }
          if (classSet.has(c)) { classSet.delete(c); return false; }
          classSet.add(c);
          return true;
        },
        contains: (c) => classSet.has(c)
      },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrMap, k) ? attrMap[k] : null; },
      setAttribute(k, v) {
        attrMap[k] = String(v);
        if (k === 'class') el.className = v;
        if (k === 'id') { this.id = String(v); elementsById.set(this.id, this); }
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          dataset[camel] = String(v);
        }
      },
      removeAttribute(k) {
        delete attrMap[k];
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          delete datasetTarget[camel];
        }
      },
      appendChild(child) {
        if (!child || typeof child !== 'object') return child;
        if (child.tagName === '#FRAG') {
          const items = [...child.childNodes];
          items.forEach((sub) => el.appendChild(sub));
          return child;
        }
        if (child.parentElement) child.parentElement.removeChild(child);
        child.parentElement = el;
        childNodes.push(child);
        return child;
      },
      insertBefore(newNode, refNode) {
        if (!newNode || typeof newNode !== 'object') return newNode;
        if (newNode.parentElement) newNode.parentElement.removeChild(newNode);
        const idx = refNode ? childNodes.indexOf(refNode) : -1;
        newNode.parentElement = el;
        if (idx >= 0) childNodes.splice(idx, 0, newNode);
        else childNodes.push(newNode);
        return newNode;
      },
      removeChild(child) {
        const idx = childNodes.indexOf(child);
        if (idx >= 0) { childNodes.splice(idx, 1); if (child) child.parentElement = null; }
        return child;
      },
      remove() {
        if (this.parentElement) this.parentElement.removeChild(this);
      },
      cloneNode(deep = false) {
        if (this.tagName === '#TEXT') {
          const txtClone = makeElement({ tagName: '#TEXT' });
          txtClone.textContent = this._text;
          return txtClone;
        }
        const clone = makeElement({ id: this.id, tagName: this.tagName, attrs: { ...attrMap } });
        if (childNodes.length === 0) {
          if (this._innerHTML) clone._innerHTML = this._innerHTML;
          clone._text = this._text;
        } else if (deep) {
          childNodes.forEach((ch) => {
            if (ch && typeof ch.cloneNode === 'function') clone.appendChild(ch.cloneNode(true));
          });
        }
        return clone;
      },
      contains(node) {
        let cur = node;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      getBoundingClientRect() {
        if (typeof el._rectOverride === 'function') return el._rectOverride();
        if (el._rectOverride) return el._rectOverride;
        return { top: 100, bottom: 144, left: 20, right: 320, width: 300, height: 44 };
      },
      scrollIntoView() {},
      addEventListener(type, fn) {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
      },
      dispatchEvent(evt) {
        const eventObj = typeof evt === 'string' ? { type: evt } : { ...(evt || {}) };
        if (!eventObj.target) eventObj.target = el;
        eventObj.defaultPrevented = Boolean(eventObj.defaultPrevented);
        let stopped = false;
        const origPreventDefault = typeof eventObj.preventDefault === 'function' ? eventObj.preventDefault : null;
        eventObj.preventDefault = () => {
          eventObj.defaultPrevented = true;
          if (origPreventDefault) origPreventDefault.call(eventObj);
        };
        const origStopProp = typeof eventObj.stopPropagation === 'function' ? eventObj.stopPropagation : null;
        eventObj.stopPropagation = () => {
          stopped = true;
          if (origStopProp) origStopProp.call(eventObj);
        };
        (listeners[eventObj.type] || []).forEach((fn) => fn.call(el, eventObj));
        const shouldBubble = eventObj.bubbles === true || (eventObj.bubbles !== false && (eventObj.type === 'change' || eventObj.type === 'click'));
        if (!stopped && shouldBubble && el.parentElement && typeof el.parentElement.dispatchEvent === 'function') {
          el.parentElement.dispatchEvent(eventObj);
        }
        return !eventObj.defaultPrevented;
      },
      click(evOverrides = {}) {
        if (el.disabled) return;
        if (documentMock) documentMock.activeElement = el;
        if (el.tagName === 'INPUT' && (el.type === 'checkbox' || attrMap.type === 'checkbox')) {
          el._checked = !el._checked;
          el.dispatchEvent({ type: 'click', target: el, ...evOverrides });
          el.dispatchEvent({ type: 'change', target: el });
          return;
        }
        const notCanceled = el.dispatchEvent({ type: 'click', target: el, ...evOverrides });
        if (notCanceled && el.tagName === 'LABEL' && attrMap.for) {
          const targetEl = elementsById.get(attrMap.for);
          if (targetEl && !targetEl.disabled) targetEl.click();
        }
      },
      focus() { if (documentMock) documentMock.activeElement = el; },
      blur() {
        if (documentMock && documentMock.activeElement === el) documentMock.activeElement = null;
        el.dispatchEvent({ type: 'blur', target: el });
      },
      closest(selector) {
        let cur = el;
        while (cur) {
          if (matchesSelector(cur, selector)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(selector) {
        let found = null;
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (matchesSelector(ch, selector)) { found = ch; return; }
            walk(ch);
            if (found) return;
          }
        };
        walk(el);
        return found || makeElement();
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (node) => {
          (node.children || []).forEach((ch) => {
            if (matchesSelector(ch, selector)) out.push(ch);
            walk(ch);
          });
        };
        walk(el);
        return out;
      }
    };

    if (id && !elementsById.has(id)) elementsById.set(id, el);
    return el;
  }

  const bodyMarkupMatch = htmlSource.match(/<body[^>]*>([\s\S]*?)<script>/i);
  const bodyMarkup = (bodyMarkupMatch ? bodyMarkupMatch[1] : htmlSource).replace(/<style[\s\S]*?<\/style>/gi, '');
  const tokens = parseHtmlTagTokens(bodyMarkup);
  const htmlEl = makeElement({ tagName: 'HTML' });
  const bodyEl = makeElement({ id: 'body', tagName: 'BODY' });
  const metaThemeEl = makeElement({ tagName: 'META', attrs: { name: 'theme-color', content: '#F1F0EC' } });
  bodyEl.appendChild(metaThemeEl);

  const domStack = [bodyEl];
  for (const tok of tokens) {
    if (tok.type === 'open') {
      if (['HTML', 'HEAD', 'BODY', 'META', 'LINK', 'TITLE', 'STYLE', 'SCRIPT'].includes(tok.tagName)) continue;
      const el = makeElement({ id: tok.attrs.id || '', tagName: tok.tagName, attrs: tok.attrs });
      domStack[domStack.length - 1].appendChild(el);
      const isSelfClosing = tok.selfClose || VOID_HTML_TAGS.has(tok.tagName) || SVG_SELF_TAGS.has(tok.tagName);
      if (!isSelfClosing) domStack.push(el);
    } else if (tok.type === 'close') {
      for (let i = domStack.length - 1; i >= 1; i -= 1) {
        if (domStack[i].tagName === tok.tagName) {
          domStack.length = i;
          break;
        }
      }
    } else if (tok.type === 'text') {
      const top = domStack[domStack.length - 1];
      if (top && top.tagName === 'OPTION') top.textContent += tok.text;
    }
  }

  const docListeners = {};
  documentMock = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: htmlEl,
    body: bodyEl,
    getElementById(id) {
      if (elementsById.has(id)) return elementsById.get(id);
      const fallback = makeElement({ id, tagName: 'DIV' });
      bodyEl.appendChild(fallback);
      return fallback;
    },
    querySelector(selector) { return bodyEl.querySelector(selector); },
    querySelectorAll(selector) { return bodyEl.querySelectorAll(selector); },
    createElement(tag) { return makeElement({ tagName: tag }); },
    createTextNode(txt) {
      const node = makeElement({ tagName: '#TEXT' });
      node.textContent = String(txt);
      return node;
    },
    createDocumentFragment() { return makeElement({ tagName: '#FRAG' }); },
    addEventListener(type, fn) {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(fn);
    },
    dispatchEvent(evt) {
      const eventObj = typeof evt === 'string' ? { type: evt } : { ...(evt || {}) };
      (docListeners[eventObj.type] || []).forEach((fn) => fn(eventObj));
    }
  };

  const intervals = [];
  let nextTimeoutId = 1;
  const timeouts = new Map();
  let mockAudioState = 'running';
  const audioLog = { contexts: 0, beeps: 0, resumes: 0 };
  const wakeLockLog = { requests: 0, releases: 0, active: false };
  const vibrateLog = [];
  let lastExportedText = null;

  class MockAudioContext {
    constructor() { audioLog.contexts += 1; this.currentTime = 0; this.destination = {}; }
    get state() { return mockAudioState; }
    resume() { audioLog.resumes += 1; mockAudioState = 'running'; return Promise.resolve(); }
    createOscillator() {
      return { type: 'sine', frequency: { setValueAtTime() {} }, connect() {}, start() { audioLog.beeps += 1; }, stop() {} };
    }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
  }

  class MockBlob {
    constructor(parts, opts = {}) { this.parts = parts; this._text = parts.map((p) => String(p)).join(''); this.type = opts.type || ''; }
  }

  class MockFileReader {
    readAsText(fileObj) {
      this.result = (fileObj && fileObj._text !== undefined) ? fileObj._text : String((fileObj && fileObj.content) || fileObj || '');
      if (typeof this.onload === 'function') this.onload();
    }
  }

  class MockDOMParser {
    parseFromString(xmlStr) {
      const tags = parseHtmlTagTokens(xmlStr).filter((t) => t.type === 'open');
      return {
        getElementsByTagName(name) {
          const target = String(name || '').toLowerCase();
          return tags
            .filter((t) => t.tagName.toLowerCase() === target)
            .map((t) => ({
              getAttribute(k) { return Object.prototype.hasOwnProperty.call(t.attrs, k) ? t.attrs[k] : null; }
            }));
        }
      };
    }
  }

  const navigatorMock = {
    vibrate(pattern) { vibrateLog.push(pattern); return true; },
    wakeLock: {
      async request(kind) {
        assert.strictEqual(kind, 'screen');
        wakeLockLog.requests += 1;
        wakeLockLog.active = true;
        const releaseListeners = [];
        return {
          released: false,
          addEventListener(type, fn) { if (type === 'release') releaseListeners.push(fn); },
          async release() {
            if (!this.released) {
              this.released = true;
              wakeLockLog.releases += 1;
              wakeLockLog.active = false;
              releaseListeners.forEach((fn) => fn());
            }
          }
        };
      }
    }
  };

  if (geolocationBehavior !== null) {
    navigatorMock.geolocation = {
      getCurrentPosition(successCb, errorCb, opts) {
        if (typeof geolocationBehavior === 'function') geolocationBehavior(successCb, errorCb, opts);
      }
    };
  }

  const winListeners = {};
  const windowMock = {
    name: initialWindowName,
    innerWidth: 412,
    innerHeight: 915,
    isSecureContext,
    location: { protocol: protocol || (isSecureContext ? 'https:' : 'file:') },
    AudioContext: MockAudioContext,
    localStorage: localStorageMock,
    navigator: navigatorMock,
    document: documentMock,
    RutinitasAndroid: androidBridge || undefined,
    matchMedia(query) {
      return {
        media: query,
        get matches() { return Boolean(currentPrefersDark); },
        addEventListener(_t, fn) { if (typeof fn === 'function') mediaListeners.add(fn); },
        removeEventListener(_t, fn) { mediaListeners.delete(fn); },
        addListener(fn) { if (typeof fn === 'function') mediaListeners.add(fn); },
        removeListener(fn) { mediaListeners.delete(fn); }
      };
    },
    addEventListener(type, fn) { if (!winListeners[type]) winListeners[type] = []; winListeners[type].push(fn); },
    dispatchEvent(evt) { (winListeners[evt.type] || []).forEach((fn) => fn(evt)); },
    URL: {
      createObjectURL(blob) { lastExportedText = blob && blob._text !== undefined ? blob._text : null; return 'blob:mock'; },
      revokeObjectURL() {}
    }
  };

  const idbStoreMap = new Map();
  if (typeof initialIdbRaw === 'string') idbStoreMap.set(STORAGE_KEY, initialIdbRaw);
  const indexedDBMock = initialIdbRaw === undefined ? undefined : {
    open() {
      const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      const dbObj = {
        objectStoreNames: { contains: () => true },
        createObjectStore() {},
        close() {},
        transaction() {
          const tx = {
            oncomplete: null,
            onerror: null,
            objectStore() {
              return {
                get(k) {
                  const gReq = { result: undefined, onsuccess: null, onerror: null };
                  Promise.resolve().then(() => {
                    gReq.result = idbStoreMap.get(k);
                    if (typeof gReq.onsuccess === 'function') gReq.onsuccess();
                  });
                  return gReq;
                },
                put(v, k) {
                  idbStoreMap.set(k, v);
                  Promise.resolve().then(() => {
                    if (typeof tx.oncomplete === 'function') tx.oncomplete();
                  });
                }
              };
            }
          };
          return tx;
        }
      };
      req.result = dbObj;
      Promise.resolve().then(() => {
        if (typeof req.onupgradeneeded === 'function') req.onupgradeneeded();
        if (typeof req.onsuccess === 'function') req.onsuccess();
      });
      return req;
    }
  };

  const fetchMock = async (url, opts) => {
    if (typeof fetchBehavior === 'function') return fetchBehavior(url, opts);
    return { ok: false, status: 404, async text() { return ''; } };
  };

  const sandbox = {
    window: windowMock,
    isSecureContext,
    document: documentMock,
    navigator: navigatorMock,
    localStorage: localStorageMock,
    ...(indexedDBMock ? { indexedDB: indexedDBMock } : {}),
    Date: MockDate,
    AudioContext: MockAudioContext,
    Blob: MockBlob,
    FileReader: MockFileReader,
    DOMParser: MockDOMParser,
    fetch: fetchMock,
    URL: windowMock.URL,
    console, Math, JSON, Number, String, Boolean, Array, Object, RegExp, TypeError, Set, Map, WeakSet, WeakMap, Promise, Error,
    Event: function MockEvent(type) { this.type = type; },
    parseInt, parseFloat, isNaN, isFinite,
    setInterval(fn, ms) { const id = intervals.length + 1; intervals.push({ id, fn, ms, active: true }); return id; },
    clearInterval(id) { const item = intervals.find((x) => x.id === id); if (item) item.active = false; },
    setTimeout(fn, ms) {
      const id = nextTimeoutId++;
      timeouts.set(id, { id, fn, ms, runAtMs: currentNowMs + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  vm.createContext(sandbox);
  compiledAppScript.runInContext(sandbox);

  const engine = sandbox.__ROUTINE_ENGINE__;
  assert.ok(engine, '__ROUTINE_ENGINE__ harus tersedia pada globalThis');

  return {
    ctx: engine._testCtx ? Object.assign(Object.create(sandbox), engine._testCtx) : sandbox,
    sandbox,
    engine,
    window: windowMock,
    document: documentMock,
    elements: elementsById,
    storageMap,
    audioLog,
    wakeLockLog,
    el(id) { return elementsById.get(id); },
    click(id, evOverrides) {
      const target = elementsById.get(id);
      assert.ok(target, `Elemen #${id} tidak ditemukan`);
      target.click(evOverrides);
    },
    clickSelector(selector, predicate) {
      const matches = documentMock.querySelectorAll(selector);
      const found = predicate ? matches.find(predicate) : matches[0];
      assert.ok(found, `Elemen tidak ditemukan untuk ${selector}`);
      found.click();
      return found;
    },
    setInput(id, value) {
      const target = elementsById.get(id);
      assert.ok(target, `Input #${id} tidak ditemukan`);
      target.value = String(value);
      target.dispatchEvent({ type: 'change', target });
    },
    getState() { return engine.getState(); },
    getChimeCount() { return audioLog.contexts; },
    getOscillatorCount() { return audioLog.beeps; },
    setAudioState(st) { mockAudioState = st; },
    getResumeCalls() { return audioLog.resumes; },
    getLastExportedText() { return lastExportedText; },
    now() { return new MockDate(); },
    setNow(isoOrMs) {
      currentNowMs = typeof isoOrMs === 'number' ? isoOrMs : new RealDate(isoOrMs).getTime();
      const now = new MockDate();
      engine.syncTime(now);
      engine.render(now);
    },
    advanceMs(ms) {
      currentNowMs += ms;
      const now = new MockDate();
      engine.syncTime(now);
      engine.render(now);
    },
    tick() { intervals.filter((x) => x.active).forEach((x) => x.fn()); },
    flushTimeouts(advanceMs = 0) {
      const targetMs = currentNowMs + Math.max(0, Number(advanceMs) || 0);
      while (true) {
        let earliest = null;
        for (const t of timeouts.values()) {
          if (t.runAtMs <= targetMs && (!earliest || t.runAtMs < earliest.runAtMs)) earliest = t;
        }
        if (!earliest) break;
        timeouts.delete(earliest.id);
        if (earliest.runAtMs > currentNowMs) currentNowMs = earliest.runAtMs;
        earliest.fn();
      }
      currentNowMs = Math.max(currentNowMs, targetMs);
    },
    pickCustomSelect(selectId, value) {
      const sel = elementsById.get(selectId);
      assert.ok(sel, `Select #${selectId} tidak ditemukan`);
      const trigger = sel._cselectTrigger;
      assert.ok(trigger, `Custom trigger untuk #${selectId} tidak ditemukan`);
      trigger.click();
      const pop = elementsById.get('customSelectPopover');
      assert.strictEqual(pop.classList.contains('hidden'), false, `Popover untuk #${selectId} harus terbuka`);
      const targetOpt = (sel.options || []).find((o) => String(o.value) === String(value));
      assert.ok(targetOpt, `Option value=${value} tidak ada pada #${selectId}`);
      const popItems = pop.querySelectorAll('.cselect-option');
      const targetBtn = popItems.find((b) => {
        const lbl = b.querySelector('.cselect-option-label');
        return (lbl ? lbl.textContent : b.textContent) === targetOpt.textContent;
      });
      assert.ok(targetBtn, `Item popover untuk value=${value} tidak ditemukan`);
      targetBtn.click();
      assert.strictEqual(pop.classList.contains('hidden'), true, `Popover harus tertutup setelah memilih`);
    },
    setSystemDarkMode(val) {
      currentPrefersDark = Boolean(val);
      const evt = { matches: currentPrefersDark, media: '(prefers-color-scheme: dark)' };
      mediaListeners.forEach((fn) => fn(evt));
    },
    reload() {
      const persisted = {};
      storageMap.forEach((v, k) => { persisted[k] = v; });
      return createAppHarness({
        initialStorage: persisted,
        initialWindowName: windowMock.name,
        fixedNowIso: new RealDate(currentNowMs).toISOString(),
        isSecureContext,
        protocol,
        geolocationBehavior,
        throwOnSetItem,
        prefersDarkMode,
        androidBridge,
        fetchBehavior
      });
    }
  };
}

// [MODE BACAAN] Helper uji untuk skenario Mode Hafalan (hifzEnabled: true),
// sedangkan createAppHarness() menguji default instalasi baru Mode Bacaan (hifzEnabled: false).
function wrapHifzReset(har) {
  const origReset = har.engine.resetState;
  const origReload = har.reload;
  har.engine.resetState = (fresh) => {
    if (fresh && typeof fresh === 'object' && fresh.hifzEnabled === undefined) {
      return origReset({ ...fresh, hifzEnabled: true });
    }
    return origReset(fresh);
  };
  har.reload = () => wrapHifzReset(origReload());
  return har;
}

function passManzilAndSabqiForTest(h, renderNow = false) {
  h.engine.setState({
    manzilDawnPassedToday: true,
    manzilMaghribPassedToday: true,
    sabqiDawnPassedToday: true
  });
  if (renderNow) h.engine.render();
}

function createHifzHarness(opts = {}) {
  const initialStorage = { ...(opts.initialStorage || {}) };
  let needPostEnable = false;
  if (Object.prototype.hasOwnProperty.call(initialStorage, STORAGE_KEY)) {
    const raw = initialStorage[STORAGE_KEY];
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.hifzEnabled === undefined) {
      initialStorage[STORAGE_KEY] = { ...raw, hifzEnabled: true };
    } else if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.hifzEnabled === undefined) {
          parsed.hifzEnabled = true;
          initialStorage[STORAGE_KEY] = JSON.stringify(parsed);
        }
      } catch (_) {}
    }
  } else {
    needPostEnable = true;
  }
  const h = createAppHarness({ ...opts, initialStorage });
  if (needPostEnable) {
    h.engine.setState({ hifzEnabled: true });
    h.engine.dispatch({ type: 'COMPLETE_ONBOARDING' });
    h.engine.render();
  }
  return wrapHifzReset(h);
}

function getQuranDisplayedPage(har) {
  const txt = String((har.el('quranHeaderPrimary') && har.el('quranHeaderPrimary').textContent) || '');
  const m = txt.match(/^(?:Hal\.|Pg\.)\s+(\d+)/);
  return m ? m[1] : '';
}

function tLineUnit(h, p1, l1, p2, l2, status = 'manzil', sabqiPasses = 7, unitMode = undefined) {
  const b1 = h.ctx.getPageLineBounds(p1);
  const b2 = h.ctx.getPageLineBounds(p2);
  const sLn = Math.max(b1.firstAyahLine, Math.min(b1.totalLines, l1));
  const eLn = Math.max(1, Math.min(b2.totalLines, l2));
  return {
    kind: 'line',
    startLineIdx: h.ctx.toGlobalLineIndex(p1, sLn),
    endLineIdx: h.ctx.toGlobalLineIndex(p2, eLn),
    status,
    sabqiPasses,
    ...(unitMode ? { unitMode } : {})
  };
}

function tAyahUnit(h, s1, a1, s2, a2, status = 'manzil', sabqiPasses = 7) {
  return {
    kind: 'ayah',
    startCum: h.ctx.getCumulativeAyahIndex(s1, a1),
    endCum: h.ctx.getCumulativeAyahIndex(s2, a2),
    status,
    sabqiPasses
  };
}

function tFullPages(h, startPg, endPg, status = 'manzil', sabqiPasses = 7) {
  const b1 = h.ctx.getPageLineBounds(startPg);
  const b2 = h.ctx.getPageLineBounds(endPg);
  return tLineUnit(h, startPg, b1.firstAyahLine, endPg, b2.totalLines, status, sabqiPasses, startPg === endPg ? 'one_page' : 'multi_page');
}

function tRangeFromJuz(h, juz) {
  return h.ctx.getTargetRangeFromJuzPreset(juz);
}

function tCustomRange(h, startPg, endPg, extra = {}) {
  return { ...h.ctx.getCustomPageRangePatch(startPg, endPg).targetRange, ...extra };
}

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }


// ===========================================================================
// BAGIAN I: SUITE PENGUJIAN KOMBINATORIAL, ENGINE UMUM & UI RUTINITAS (01 - 21)
// ===========================================================================

test('01. Matriks jadwal kombinatorial <7/>7 Juz x targetJuz x priorJuz x 2 Sumber Shalat x 3 Profil x Freeze x 7 Hari x 24 Jam (32.256 kasus)', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });
  const hours = Array.from({ length: 24 }, (_, hr) => `${String(hr).padStart(2, '0')}:${hr === 3 ? '59' : (hr === 21 ? '14' : '15')}`);
  const hhmmRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  let checks = 0;

  const configs = [
    { day: 1, mode: 'half_page', tr: tCustomRange(h, 1, 604), units: [], sunday: false, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 2, mode: 'quarter_page', tr: tRangeFromJuz(h, 1), units: [tFullPages(h, 1, 14), tLineUnit(h, 15, 1, 15, 4, 'manzil', 7, 'quarter_page')], prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 4, mode: 'one_page', tr: tCustomRange(h, 1, 22), units: [tFullPages(h, 1, 21)], prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 5, mode: 'one_page', tr: tCustomRange(h, 1, 22), units: [tFullPages(h, 1, 22)], prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 3, mode: 'half_page', tr: tRangeFromJuz(h, 30), units: [tFullPages(h, 582, 584)], prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 6, mode: 'multi_page', tr: tCustomRange(h, 1, 604), units: [tFullPages(h, 1, 59)], pagesPerDay: 3, prior: [30], lvPace: 20, lvMag: true, hvJuz: 1, hvMag: false },
    { day: 7, mode: 'ayah', tr: tCustomRange(h, 1, 604), units: [tAyahUnit(h, 1, 1, 6, 110)], ayahsPerDay: 12, prior: [1, 30], lvPace: 20, lvMag: true, hvJuz: 1, hvMag: false },
    { day: 8, mode: 'one_page', tr: tCustomRange(h, 1, 604), units: [tFullPages(h, 1, 140)], prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 1, mode: 'one_page', tr: tCustomRange(h, 1, 604), units: [tFullPages(h, 1, 141)], prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 4, mode: 'quarter_page', tr: tCustomRange(h, 1, 604), units: [tFullPages(h, 1, 164), tLineUnit(h, 165, 1, 165, 8, 'manzil', 7, 'half_page')], prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: true },
    { day: 5, mode: 'half_page', tr: tRangeFromJuz(h, 18), units: [tFullPages(h, 342, 349), tLineUnit(h, 350, 1, 350, 8, 'manzil', 7, 'half_page')], prior: [1, 2, 3, 4, 5, 6, 7, 8], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 6, mode: 'ayah', tr: tCustomRange(h, 1, 604), units: [tAyahUnit(h, 1, 1, 44, 59)], ayahsPerDay: 20, sunday: true, prior: [1, 2, 3, 4, 5, 6, 7, 8], lvPace: 10, lvMag: false, hvJuz: 2, hvMag: true },
    { day: 7, mode: 'ayah', tr: { targetJuz: 0, startPage: 293, endPage: 304, startSurah: 18, startAyah: 1, endSurah: 18, endAyah: 110 }, units: [], ayahsPerDay: 10, prior: [1, 2, 3, 4, 5, 6, 7, 8], lvPace: 10, lvMag: false, hvJuz: 2, hvMag: true },
    { day: 8, mode: 'one_page', tr: tRangeFromJuz(h, 30), units: [tFullPages(h, 582, 589)], prior: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: true },
    { day: 9, mode: 'one_page', tr: tCustomRange(h, 1, 604), units: [tFullPages(h, 1, 604)], prior: [], lvPace: 10, lvMag: false, hvJuz: 2, hvMag: true },
    { day: 2, mode: 'ayah', tr: tRangeFromJuz(h, 1), units: [], ayahsPerDay: 7, prior: [29, 30], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false }
  ];

  for (const cfg of configs) {
    for (const pSrc of ['manual', 'gps']) {
      for (const profId of ['profile_1', 'profile_2', 'profile_3']) {
        for (const frozen of [false, true]) {
          h.engine.setState({
            phaseDay: cfg.day,
            sabaqMode: cfg.mode,
            targetRange: cfg.tr,
            pagesPerDay: cfg.pagesPerDay || 2,
            ayahsPerDay: cfg.ayahsPerDay || 10,
            sundayNewSabaq: Boolean(cfg.sunday),
            memorizedUnits: cfg.units,
            priorJuzList: cfg.prior,
            sabaqFrozen: frozen,
            lvMaghribEnabled: cfg.lvMag,
            lvPace: cfg.lvPace,
            HighVolumeJuzPerDay: cfg.hvJuz,
            HighVolumeMaghribOn: cfg.hvMag,
            activeRoutineProfileId: profId,
            prayerSource: pSrc,
            subuhOffsetMins: 15,
            completedBlocksToday: []
          });
          for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
            const dayStr = String(16 + dayOffset).padStart(2, '0');
            for (const hhmm of hours) {
              const iso = `2026-11-${dayStr}T${hhmm}:00+07:00`;
              const dt = new Date(iso);
              const sched = h.engine.getSchedule(dt);
              const sel = h.engine.getSelection(dt);

              assert.ok(sched.blocks.length >= 3);
              assert.ok(sched.hifz.steps.length >= 2 && sched.hifz.steps.length <= 3);
              assert.ok(sched.compressionRatio >= 0 && sched.compressionRatio <= 1);
              assert.ok(sched.slackBeforeGateMins >= 0);
              assert.ok(sel && sel.block && sel.block.id && Number.isFinite(sel.targetSecs) && sel.targetSecs >= 0);

              for (const st of sched.hifz.steps) {
                if (st.startText || st.finishText) {
                  assert.ok(st.startText && st.startSub && st.finishText && st.finishSub);
                  assert.strictEqual(String(st.startText).includes('undefined') || String(st.finishText).includes('undefined'), false);
                }
              }

              const pt = sched.prayerTimes;
              assert.ok(h.ctx.toMinutes(pt.subuh) < h.ctx.toMinutes(pt.dzuhur));
              assert.ok(h.ctx.toMinutes(pt.dzuhur) < h.ctx.toMinutes(pt.ashar));
              assert.ok(h.ctx.toMinutes(pt.ashar) < h.ctx.toMinutes(pt.maghrib));
              assert.ok(h.ctx.toMinutes(pt.maghrib) < h.ctx.toMinutes(pt.isya));

              for (const blk of sched.blocks) {
                assert.ok(hhmmRe.test(blk.start));
                assert.ok(hhmmRe.test(blk.end));
                assert.ok(blk.endMins > blk.startMins);
              }
              const activeFlex = sched.blocks.slice(0, -2).filter((b) => b.isFlexible && !b.isDeferred);
              for (let i = 0; i < activeFlex.length; i += 1) {
                for (let j = i + 1; j < activeFlex.length; j += 1) {
                  assert.strictEqual(
                    activeFlex[i].startMins < activeFlex[j].endMins && activeFlex[j].startMins < activeFlex[i].endMins,
                    false
                  );
                }
              }
              checks += 1;
            }
          }
          for (const checkTime of ['03:59', '05:15', '21:14', '22:15']) {
            h.setNow(`2026-11-16T${checkTime}:00+07:00`);
            assert.ok(h.el('blockTitle').textContent.length > 0);
            assert.ok(h.el('liveTimer').textContent.length > 0);
          }
        }
      }
    }
  }
  assert.strictEqual(checks, 32256);
});

test('02. Integritas ID DOM Rutinitas, sf-grid Mulai/Selesai, custom select, tema, surface & 4 tab', () => {
  const htmlIds = extractHtmlIds(htmlSource);
  assert.strictEqual(htmlIds.includes('subStepTarget'), false);
  assert.strictEqual(htmlIds.includes('subStepCue'), false);
  assert.strictEqual(htmlIds.includes('inpPriorJuz'), false);
  assert.strictEqual(htmlIds.includes('sabaqActiveBtn'), false);
  assert.strictEqual(htmlIds.includes('sabaqFrozenBtn'), false);
  assert.strictEqual(htmlIds.includes('manzilFreezeInlineBtn'), false);
  assert.strictEqual(htmlIds.includes('sabqiFreezeInlineBtn'), false);
  assert.strictEqual(htmlIds.includes('gateFreezeSabaqBtn'), false);
  assert.strictEqual(htmlIds.includes('gateRepeatManzilBtn'), false);
  assert.strictEqual(htmlIds.includes('quranActiveTargetBtn'), false);

  for (const remId of [
    'quranBookmarkBtn', 'quranFontDownBtn', 'quranFontUpBtn',
    'quranBottomPageBar', 'quranBottomPrevPageBtn', 'quranBottomPageLabel', 'quranBottomNextPageBtn',
    'windowSubtimerBox', 'windowSubtimerKicker', 'windowSubtimerVal',
    'toggleWidgetSurfaceBtn', 'addHomeWidgetBtn', 'widgetActivationHint',
    'blockWindow', 'subStepTime', 'detachedSabaqTitle', 'presetBandungBtn',
    'openScheduleSheetBtn', 'scheduleHandleSummary', 'sheetDragZone',
    'closeSettingsBtn', 'protocolCatBar', 'unifiedDayGroup', 'settingsDateMeta'
  ]) {
    assert.strictEqual(htmlIds.includes(remId), false, `Elemen terhapus #${remId} masih ada di HTML`);
  }
  for (const reqId of [
    'settingsModalTitle', 'openHelpManualBtn',
    'helpManualOverlay', 'helpManualModal', 'closeHelpManualBtn',
    'helpBookTabs', 'helpManualScroll', 'helpChaptersList',
    'openIbadahStatsBtn', 'ibadahStatsOverlay', 'ibadahStatsModal', 'ibadahStatsHeading',
    'closeIbadahStatsBtn', 'ibadahStatsTabs', 'ibadahTabTodayBtn', 'ibadahTabStatsBtn',
    'ibadahStatsScroll', 'ibadahTodayPanel', 'ibadahStatsPanel',
    'scheduleWarnBanner', 'scheduleWarnText', 'scheduleWarnActionText', 'prayerReadOnlyPills',
    'subStepStartFinish', 'subStepStartVal', 'subStepStartSub',
    'subStepFinishVal', 'subStepFinishSub', 'subStepNote',
    'rxStartFinish', 'rxStartVal', 'rxStartSub', 'rxFinishVal', 'rxFinishSub',
    'dawnStepChoiceGroup', 'dawnStepPassBtn', 'dawnStepRepeatBtn', 'gatePassBtn', 'gateFailBtn',
    'sabaqAccordionSection', 'sabaqDropdownToggleBtn', 'sabaqDropdownSummary', 'sabaqDropdownBody',
    'sabaqFreezeToggleBtn',
    'manzilAccordionSection', 'manzilDropdownToggleBtn', 'manzilDropdownSummary', 'manzilDropdownBody',
    'autoPhaseSection', 'manzilCycleSection',
    'priorJuzDropdownWrap', 'priorJuzDropdownBtn', 'priorJuzDropdownText',
    'priorJuzPopover', 'priorJuzSelectAllBtn', 'priorJuzClearAllBtn', 'priorJuzCheckboxList',
    'quranReader', 'quranNextPageBtn', 'quranHeaderSearchBtn', 'quranHeaderPrimary', 'quranLocationStatus',
    'quranHifzToggleBtn', 'quranHifzDock', 'quranHifzStyleBtn', 'quranHifzNextAyahBtn', 'quranHifzRevealWordBtn', 'quranHifzPrevAyahBtn', 'quranHifzModeBtn',
    'quranPrevPageBtn', 'quranSwipePeek', 'quranSearchOverlay', 'quranSearchModal', 'quranSearchHeading', 'quranSearchCloseBtn',
    'quranTargetPicker', 'quranPagePicker', 'quranSurahPicker',
    'quranJumpForm', 'quranJumpInput', 'quranJumpBtn',
    'quranSearchFeedback', 'quranSourceAttribution',
    'timerNotifPermissionHint', 'openTimerNotifPermissionBtn',
    'exactAlarmPermissionHint', 'openExactAlarmSettingsBtn',
    'alarmVolumeZeroHint',
    'languageOnboardingOverlay', 'onboardingDisplaySlot', 'onboardingSaveBtn',
    'sysDisplayControlsHost', 'sysDisplayControls', 'languageSelect', 'timeFormatSelect'
  ]) {
    assert.ok(htmlIds.includes(reqId), `Elemen wajib #${reqId} tidak ada di HTML`);
  }

  const htmlIdSet = new Set(htmlIds);
  const queryIdRe = /document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)/g;
  const missingIds = [];
  let m;
  while ((m = queryIdRe.exec(appScriptCode)) !== null) {
    if (!htmlIdSet.has(m[1])) missingIds.push(m[1]);
  }
  assert.deepStrictEqual(missingIds, []);

  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  for (const id of htmlIds) assert.ok(h.el(id), `Elemen #${id} hilang`);

  const optionCounts = [
    ['.cat-tab-btn', 0], ['.smode-opt', 0], ['.sslot-opt', 2],
    ['.lvpace-opt', 2], ['.hvpace-opt', 2], ['.psrc-opt', 0], ['.soff-opt', 0],
    ['.uday-opt', 0], ['.uanchor-opt', 0], ['.ucday-opt', 7], ['.nav-pill-btn', 6]
  ];
  for (const [sel, expected] of optionCounts) {
    assert.strictEqual(h.document.querySelectorAll(sel).length, expected, `Jumlah elemen salah untuk ${sel}`);
  }
  assert.ok(h.document.querySelectorAll('.cselect-trigger').length >= 5);
  assert.strictEqual(h.el('helpBookTabs').querySelectorAll('.help-book-tab').length, 5);
  const prayerChipCss = htmlSource.match(/\.top-prayer-chip\s*\{[\s\S]*?\}/);
  assert.ok(prayerChipCss && /border-radius:\s*2px\b/i.test(prayerChipCss[0]), '.top-prayer-chip harus memiliki border-radius: 2px');

  assert.strictEqual(h.document.querySelectorAll('.cat-section-kicker').length, 0);
  const expectedTabTitles = {
    schedule: 'Jadwal Harian',
    hifz: 'Pengaturan Hafalan',
    prayer: 'Ibadah',
    system: 'Sistem & Tampilan'
  };
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);
  for (const cat of ['schedule', 'hifz', 'prayer', 'system']) {
    h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === cat);
    const activeNav = h.document.querySelectorAll('.nav-pill-btn').find((b) => b.dataset.navView === cat);
    assert.ok(activeNav && activeNav.classList.contains('is-active'));
    const visiblePanels = h.document.querySelectorAll('.protocol-cat-panel').filter((p) => !p.classList.contains('hidden'));
    assert.strictEqual(visiblePanels.length, 1);
    assert.strictEqual(visiblePanels[0].dataset.catPanel, cat);
    assert.strictEqual(h.el('settingsModalTitle').textContent, expectedTabTitles[cat]);
    assert.strictEqual(h.el('openHelpManualBtn').textContent.trim(), '?');
  }

  assert.strictEqual(h.getState().timeFormat, '12h');
  h.setInput('timeFormatSelect', '24h');
  assert.strictEqual(h.getState().timeFormat, '24h');
  h.setInput('timeFormatSelect', '12h');
  assert.strictEqual(h.getState().timeFormat, '12h');

  h.setInput('themePreferenceSelect', 'dark');
  assert.strictEqual(h.document.documentElement.getAttribute('data-theme'), 'dark');
  h.setInput('themePreferenceSelect', 'light');
  assert.strictEqual(h.document.documentElement.getAttribute('data-theme'), 'light');
  // [LOCKSCREEN-SPLIT / REMOVE-WIDGET] Verify Layar Kunci and Notifikasi toggles
  h.click('toggleLockScreenSurfaceBtn');
  assert.strictEqual(h.el('toggleLockScreenSurfaceBtn').textContent, 'TAMPIL DI LAYAR KUNCI · AKTIF');
  h.click('toggleNotificationSurfaceBtn');

  h.setInput('selPrayerSource', 'manual');
  h.setInput('inpSubuh', '04:18');
  h.setInput('inpDzuhur', '11:44');
  h.setInput('inpAshar', '15:02');
  h.setInput('inpMaghrib', '17:49');
  h.setInput('inpIsya', '19:01');
  assert.deepStrictEqual(h.engine.getState().manualPrayerTimes, {
    subuh: '04:18', dzuhur: '11:44', ashar: '15:02', maghrib: '17:49', isya: '19:01'
  });

  for (const off of ['0', '10', '15', '20', '30']) {
    h.setInput('selSubuhOffset', off);
    assert.strictEqual(h.getState().subuhOffsetMins, Number(off));
  }
  h.setInput('selPrayerSource', 'gps');
  for (const method of ['kemenag', 'mwl', 'isna', 'makkah', 'egypt']) {
    h.setInput('gpsMethodSelect', method);
    assert.strictEqual(h.getState().gpsMethod, method);
  }
  assert.strictEqual(h.el('inpSabaqPage').getAttribute('min'), '1');
  assert.strictEqual(h.el('inpSabaqPage').getAttribute('max'), '604');
  assert.strictEqual(h.el('inpSabaqAyahsPerDay').getAttribute('max'), '150');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);
});

test('03. Kompresor binary-search 24 iterasi, rantai & sirkular after_block, deferral >21:15 valid HH:MM, skip_if_busy & strict guard', () => {
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T18:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        completedBlocksToday: ['primary_hifz'],
        customRoutines: [
          { id: 'flex_a', title: 'Fleksibel A', anchor: { type: 'fixed', time: '18:00' }, windowMins: 120, durationMins: 120, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'strict_mid', title: 'Agenda Ketat', anchor: { type: 'fixed', time: '19:30' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'flex_b', title: 'Fleksibel B', anchor: { type: 'fixed', time: '20:00' }, windowMins: 120, durationMins: 120, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'chain_c', title: 'Rantai C', anchor: { type: 'after_block', blockId: 'flex_a', offsetMins: 5 }, windowMins: 20, durationMins: 20, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'opt_skip', title: 'Opsional Lewati', anchor: { type: 'fixed', time: '19:45' }, windowMins: 30, durationMins: 30, isFlexible: true, conflictPolicy: 'skip_if_busy', daysOfWeek: [1], enabled: true }
        ]
      }
    }
  });
  const sched = h.engine.getSchedule(new Date('2026-11-16T18:00:00+07:00'));
  assert.ok(sched.compressionRatio > 0 && sched.compressionRatio < 1);
  assert.strictEqual(sched.skippedBlocks.some((s) => s.id === 'opt_skip'), true);
  const blockA = sched.blocks.find((b) => b.id === 'flex_a');
  const blockC = sched.blocks.find((b) => b.id === 'chain_c');
  assert.ok(blockA && blockC && blockC.startMins >= blockA.endMins + 5);
  for (const b of sched.blocks.slice(0, -2).filter((x) => !x.isDeferred)) {
    assert.ok(b.endMins <= 21 * 60 + 15);
  }

  const sel = h.engine.getSelection(new Date('2026-11-16T19:40:00+07:00'));
  assert.strictEqual(sel.block.id, 'strict_mid');
  assert.strictEqual(sel.preemptedFlex, true);

  h.setNow('2026-11-16T21:05:00+07:00');
  const schedLate = h.engine.getSchedule(h.now());
  assert.strictEqual(schedLate.compressionRatio, 70 / 260);
  assert.strictEqual(schedLate.trimmedPct, 73);
  assert.ok(schedLate.deferredBlocks.length >= 1);
  for (const defBlk of schedLate.deferredBlocks) {
    assert.ok(/^\d{2}:\d{2}$/.test(defBlk.start));
    assert.ok(/^\d{2}:\d{2}$/.test(defBlk.end));
    assert.ok(/^\d{2}:\d{2}$/.test(defBlk.origStart) && /^\d{2}:\d{2}$/.test(defBlk.origEnd));
  }
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  const deferredRows = h.document.querySelectorAll('#unifiedTimelineList .timeline-row.is-deferred');
  assert.ok(deferredRows.length >= 1);
  const deferredStatus = h.document.querySelectorAll('#unifiedTimelineList .timeline-row.is-deferred .rcat-pill.is-status-warn');
  assert.ok(deferredStatus.some((el) => el.textContent.includes('Melebihi Waktu Tidur')));
  const deferredTimeVals = h.document.querySelectorAll('#unifiedTimelineList .timeline-row.is-deferred .rt-pill-val');
  assert.ok(deferredTimeVals.every((el) => !el.textContent.includes('undefined')));

  h.engine.setState({
    completedBlocksToday: [],
    customRoutines: [
      { id: 'circ_a', title: 'Sirkular A', anchor: { type: 'after_block', blockId: 'circ_b', offsetMins: 10 }, windowMins: 20, durationMins: 20, isFlexible: true, daysOfWeek: [1], enabled: true },
      { id: 'circ_b', title: 'Sirkular B', anchor: { type: 'after_block', blockId: 'circ_a', offsetMins: 10 }, windowMins: 20, durationMins: 20, isFlexible: true, daysOfWeek: [1], enabled: true }
    ]
  });
  const circSched = h.engine.getSchedule(new Date('2026-11-16T04:45:00+07:00'));
  assert.ok(circSched.blocks.some((b) => b.id === 'circ_a') && circSched.blocks.some((b) => b.id === 'circ_b'));

  h.engine.setState({
    completedBlocksToday: [],
    customRoutines: [
      { id: 'strict_am', title: 'Kerja Pagi', anchor: { type: 'fixed', time: '05:00' }, windowMins: 480, durationMins: 480, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
      { id: 'strict_pm', title: 'Kerja Siang', anchor: { type: 'fixed', time: '12:45' }, windowMins: 480, durationMins: 480, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true }
    ]
  });
  const strictSched = h.engine.getSchedule(new Date('2026-11-16T04:45:00+07:00'));
  const strictPrimary = strictSched.blocks.find((b) => b.id === 'primary_hifz');
  assert.ok(strictSched.conflicts.some((c) => c.includes('tidak digeser melewati evaluasi 9:15 PM')));
  assert.strictEqual(strictPrimary.start, '04:45');
  assert.strictEqual(strictPrimary.end, '06:15');
});

test('04. Khatam 1 -> 604 & Target Juz (5 mode), batas pace, 125 mode switch, sapuan 50.900 unit & 24.356 batas sf-grid', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });

  const defTr = h.ctx.getDefaultTargetRange();
  const expectedFull = [
    ['one_page', 1, 604],
    ['half_page', 1, 1208],
    ['quarter_page', 1, 2416],
    ['multi_page', 3, 202]
  ];
  for (const [mode, ppd, steps] of expectedFull) {
    let sim = { hifzEnabled: true, sabaqMode: mode, targetRange: defTr, pagesPerDay: ppd, ayahsPerDay: 10, sundayNewSabaq: false, memorizedUnits: [] };
    for (let i = 0; i < steps; i += 1) {
      const d = h.ctx.describeCurrentSabaqUnit(sim);
      assert.strictEqual(d.isCompleted, false);
      assert.ok(d.startText && d.startSub && d.finishText && d.finishSub);
      sim.memorizedUnits = h.ctx.insertMemorizedUnit(sim.memorizedUnits, d.createMemorizedUnit());
      sim.memorizedUnits = h.ctx.graduateAgedSabqiUnits(sim);
    }
    const cur = h.ctx.deriveActiveFrontier(sim);
    assert.strictEqual(cur.sabaqCompleted, true);
    assert.strictEqual(cur.targetCompleted, false);
    assert.strictEqual(cur.currentPage, 604);
    const afterDone = h.ctx.describeCurrentSabaqUnit(cur);
    assert.strictEqual(afterDone.isCompleted, true);
    assert.strictEqual(afterDone.startText, 'Hal. 1 Baris 1');
    assert.strictEqual(afterDone.finishText, 'Hal. 604 Baris 15');
  }

  let juz30Sim = { hifzEnabled: true, sabaqMode: 'one_page', targetRange: tRangeFromJuz(h, 30), pagesPerDay: 1, ayahsPerDay: 10, sundayNewSabaq: false, memorizedUnits: [] };
  for (let i = 0; i < 23; i += 1) {
    const d = h.ctx.describeCurrentSabaqUnit(juz30Sim);
    assert.strictEqual(d.cue, 'Target · Juz 30 (Hal. 582–604)');
    juz30Sim.memorizedUnits = h.ctx.insertMemorizedUnit(juz30Sim.memorizedUnits, d.createMemorizedUnit());
    juz30Sim.memorizedUnits = h.ctx.graduateAgedSabqiUnits(juz30Sim);
  }
  const juz30Cur = h.ctx.deriveActiveFrontier(juz30Sim);
  assert.strictEqual(juz30Cur.targetCompleted, true);
  assert.strictEqual(juz30Cur.sabaqCompleted, false);
  const juz30Done = h.ctx.describeCurrentSabaqUnit(juz30Cur);
  assert.strictEqual(juz30Done.startText, 'Hal. 582 Baris 1');
  assert.strictEqual(juz30Done.finishText, 'Hal. 604 Baris 15');
  assert.ok(juz30Done.cue.includes('Target Juz 30 selesai'));

  let ayahSim = { hifzEnabled: true, sabaqMode: 'ayah', targetRange: defTr, pagesPerDay: 1, ayahsPerDay: 50, sundayNewSabaq: false, memorizedUnits: [] };
  let ayahSteps = 0;
  while (!h.ctx.deriveActiveFrontier(ayahSim).sabaqCompleted && ayahSteps < 300) {
    const d = h.ctx.describeCurrentSabaqUnit(ayahSim);
    ayahSim.memorizedUnits = h.ctx.insertMemorizedUnit(ayahSim.memorizedUnits, d.createMemorizedUnit());
    ayahSim.memorizedUnits = h.ctx.graduateAgedSabqiUnits(ayahSim);
    ayahSteps += 1;
  }
  const ayahCur = h.ctx.deriveActiveFrontier(ayahSim);
  assert.strictEqual(ayahCur.sabaqCompleted, true);
  assert.strictEqual(ayahCur.surahNum, 114);
  assert.strictEqual(ayahCur.startAyah, 6);

  for (const jNum of [13, 14, 16, 17, 25, 27, 28, 29, 30]) {
    let jSim = { hifzEnabled: true, sabaqMode: 'ayah', targetRange: tRangeFromJuz(h, jNum), pagesPerDay: 1, ayahsPerDay: 25, sundayNewSabaq: false, memorizedUnits: [] };
    let jGuard = 0;
    while (!h.ctx.deriveActiveFrontier(jSim).targetCompleted && !h.ctx.deriveActiveFrontier(jSim).sabaqCompleted && jGuard < 400) {
      const d = h.ctx.describeCurrentSabaqUnit(jSim);
      jSim.memorizedUnits = h.ctx.insertMemorizedUnit(jSim.memorizedUnits, d.createMemorizedUnit());
      jSim.memorizedUnits = h.ctx.graduateAgedSabqiUnits(jSim);
      jGuard += 1;
    }
    const jCur = h.ctx.deriveActiveFrontier(jSim);
    assert.strictEqual(jCur.targetCompleted, true);
    assert.ok(jCur.startAyah <= h.ctx.getSurahByNumber(jCur.surahNum).ayahs);
  }

  assert.strictEqual(h.ctx.getSabaqPaceWarning({ mode: 'multi_page', pagesPerDay: 1 }), '');
  assert.match(h.ctx.getSabaqPaceWarning({ mode: 'multi_page', pagesPerDay: 2 }), /rawan tidak lancar/i);
  assert.strictEqual(h.ctx.getSabaqPaceWarning({ mode: 'ayah', ayahsPerDay: 15 }), '');
  assert.match(h.ctx.getSabaqPaceWarning({ mode: 'ayah', ayahsPerDay: 16 }), /melebihi ~1 halaman/i);

  h.engine.setState({ phaseDay: 1 });
  h.setInput('selSabaqMode', 'multi_page');
  h.setInput('inpSabaqPagesPerDay', 3);
  assert.match(h.engine.getPrescription(h.now()).steps[2].cue, /rawan tidak lancar/i);

  const allModes = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
  const ayahAnchors = {
    1: [1, 1],
    23: [2, 146],
    141: [6, 110],
    302: [18, 75],
    604: [114, 6]
  };
  let switchCount = 0;
  for (const seedPage of [1, 23, 141, 302, 604]) {
    const [sNum, sAyah] = ayahAnchors[seedPage];
    for (const fromMode of allModes) {
      for (const toMode of allModes) {
        let seedUnits = [];
        if (seedPage >= 604) {
          seedUnits = [tFullPages(h, 1, 604)];
        } else if (seedPage > 1) {
          if (fromMode === 'ayah') {
            const prevA = h.ctx.stepAyahBack(sNum, sAyah);
            seedUnits = prevA ? [tAyahUnit(h, 1, 1, prevA.s, prevA.a)] : [];
          } else if (fromMode === 'quarter_page') {
            seedUnits = [tLineUnit(h, 1, 2, seedPage, 8, 'manzil', 7, 'multi_page')];
          } else if (fromMode === 'half_page') {
            seedUnits = [tLineUnit(h, 1, 2, seedPage, 8, 'manzil', 7, 'multi_page')];
          } else {
            seedUnits = [tFullPages(h, 1, seedPage - 1)];
          }
        }
        h.engine.setState({
          sabaqMode: fromMode,
          targetRange: defTr,
          pagesPerDay: 2,
          ayahsPerDay: 10,
          sundayNewSabaq: false,
          memorizedUnits: seedUnits
        });
        h.setInput('selSabaqMode', toMode);
        assert.strictEqual(h.getState().sabaqMode, toMode);
        const fAfter = h.ctx.deriveActiveFrontier(h.getState());
        if (seedPage < 604) assert.ok(Math.abs(fAfter.currentPage - seedPage) <= 1);
        else assert.strictEqual(fAfter.sabaqCompleted, true);
        switchCount += 1;
      }
    }
  }
  assert.strictEqual(switchCount, 125);

  const mkFr = (over) => ({
    targetRange: defTr,
    currentPage: 1,
    subSlot: 0,
    pagesPerDay: 2,
    surahNum: 1,
    startAyah: 1,
    ayahsPerDay: 10,
    sundayNewSabaq: false,
    sabaqCompleted: false,
    targetCompleted: false,
    ...over
  });
  let unitChecks = 0;
  for (let pg = 1; pg <= 604; pg += 1) {
    for (let q = 0; q < 4; q += 1) {
      const d = h.ctx.describeCurrentSabaqUnit(mkFr({ mode: 'quarter_page', currentPage: pg, subSlot: q }));
      const nxt = d.nextFrontier();
      assert.ok(d.unitShort.length > 0 && d.startText && d.startSub && d.finishText && d.finishSub);
      assert.ok(nxt.sabaqCompleted || nxt.currentPage > pg || nxt.subSlot === q + 1);
      unitChecks += 1;
    }
    for (let hf = 0; hf < 2; hf += 1) {
      const d = h.ctx.describeCurrentSabaqUnit(mkFr({ mode: 'half_page', currentPage: pg, subSlot: hf }));
      const nxt = d.nextFrontier();
      assert.ok(d.unitShort.length > 0 && d.startText && d.finishText);
      assert.ok(nxt.sabaqCompleted || nxt.currentPage > pg || nxt.subSlot === hf + 1);
      unitChecks += 1;
    }
    const dOne = h.ctx.describeCurrentSabaqUnit(mkFr({ mode: 'one_page', currentPage: pg }));
    assert.ok(dOne.unitShort.length > 0 && dOne.startText && dOne.finishText && (dOne.nextFrontier().sabaqCompleted || dOne.nextFrontier().currentPage === pg + 1));
    unitChecks += 1;
    for (let ppd = 1; ppd <= 5; ppd += 1) {
      const dMul = h.ctx.describeCurrentSabaqUnit(mkFr({ mode: 'multi_page', currentPage: pg, pagesPerDay: ppd }));
      const nxt = dMul.nextFrontier();
      assert.ok(dMul.startText && dMul.finishText && nxt.currentPage <= 604 && (pg + ppd > 604 ? nxt.sabaqCompleted : nxt.currentPage === pg + ppd));
      unitChecks += 1;
    }
  }
  for (const s of h.sandbox.SURAHS_114) {
    for (let a = 1; a <= s.ayahs; a += 1) {
      for (const apd of [1, 3, 5, 10, 15, 25, 50]) {
        const dAy = h.ctx.describeCurrentSabaqUnit(mkFr({ mode: 'ayah', currentPage: h.sandbox.estimatePageForSurahAyah(s.n, a), surahNum: s.n, startAyah: a, ayahsPerDay: apd }));
        const nxt = dAy.nextFrontier();
        assert.ok(dAy.unitShort.length > 0 && dAy.startText && dAy.finishText && dAy.approxPage >= 1 && dAy.approxPage <= 604);
        assert.ok(nxt.sabaqCompleted || nxt.surahNum > s.n || (nxt.surahNum === s.n && nxt.startAyah > a));
        unitChecks += 1;
      }
    }
  }
  assert.strictEqual(unitChecks, 50900);

  let boundChecks = 0;
  for (let pg = 1; pg <= 604; pg += 1) {
    const pgMax = h.ctx.getPageLineBounds(pg).totalLines;
    for (let ln = 1; ln <= 15; ln += 1) {
      for (const isStart of [true, false]) {
        const b = h.ctx.formatPageLineBoundary(pg, ln, isStart);
        const expLn = Math.min(pgMax, ln);
        assert.ok(b.primary === `Hal. ${pg} Baris ${expLn}` && b.secondary.includes('Juz ') && !b.secondary.includes('undefined'));
        boundChecks += 1;
      }
    }
  }
  for (const s of h.sandbox.SURAHS_114) {
    for (let a = 1; a <= s.ayahs; a += 1) {
      const ba = h.ctx.formatSurahAyahBoundary(s.n, a);
      assert.ok(ba.primary === `${s.name} ${s.n}:${a}` && ba.secondary.startsWith('Juz ') && !ba.secondary.includes('undefined'));
      boundChecks += 1;
    }
  }
  assert.strictEqual(boundChecks, 24356);
});

test('05. Konservasi halaman parsial (quarter/half/campuran/ayah multi-segmen), eviksi gatePassBtn & Sabqi 7 hari + sf-grid di 5 mode', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  const sim = {
    hifzEnabled: true,
    sabaqMode: 'quarter_page',
    targetRange: h.ctx.getDefaultTargetRange(),
    pagesPerDay: 1,
    ayahsPerDay: 10,
    sundayNewSabaq: false,
    memorizedUnits: [tFullPages(h, 1, 23, 'manzil', 7)]
  };
  const expectedLines = [null, null, null, null, null, null, null, 'Baris 1–4', 'Baris 1–8', 'Baris 1–12', null];

  for (let step = 0; step < expectedLines.length; step += 1) {
    sim.memorizedUnits = h.ctx.graduateAgedSabqiUnits(sim);
    const desc = h.ctx.describeCurrentSabaqUnit(sim);
    sim.memorizedUnits = h.ctx.insertMemorizedUnit(sim.memorizedUnits, desc.createMemorizedUnit());
    const partial = h.ctx.getPartialPageSpan(sim);
    const maxGrad = h.ctx.getMaxGraduatedNewPage(sim);
    assert.strictEqual(partial ? partial.label : null, expectedLines[step]);
    assert.strictEqual(maxGrad, step < 10 ? 23 : 24);
  }

  const mixBeforeGrad = [
    tFullPages(h, 1, 24, 'manzil', 7),
    tLineUnit(h, 25, 1, 25, 8, 'sabqi', 1, 'half_page'),
    tLineUnit(h, 25, 9, 25, 12, 'sabqi', 0, 'quarter_page')
  ];
  assert.strictEqual(h.ctx.getPartialPageSpan(mixBeforeGrad), null);

  const mixAfterGrad = [
    tFullPages(h, 1, 24, 'manzil', 7),
    tLineUnit(h, 25, 1, 25, 12, 'manzil', 7, 'quarter_page'),
    ...[26, 27, 28, 29, 30, 31, 32].map((pg, idx) => tFullPages(h, pg, pg, 'sabqi', 6 - idx))
  ];
  const mixSpan = h.ctx.getPartialPageSpan(mixAfterGrad);
  assert.ok(mixSpan && mixSpan.page === 25 && mixSpan.label === 'Baris 1–12');

  const mixComplete = [
    ...mixAfterGrad,
    tLineUnit(h, 25, 13, 25, 15, 'manzil', 7, 'quarter_page')
  ];
  assert.strictEqual(h.ctx.getPartialPageSpan(mixComplete), null);
  assert.ok(h.ctx.getGraduatedFullPages(mixComplete).includes(25));

  h.engine.resetState({
    schemaVersion: 10,
    phaseDay: 1,
    completedDate: '2026-11-16',
    sabaqMode: 'half_page',
    sundayNewSabaq: true,
    memorizedUnits: [tFullPages(h, 1, 24, 'manzil', 7)]
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');

  h.engine.setState({ sabaqMode: 'one_page' });
  for (let d = 0; d < 7; d += 1) {
    h.setNow(`2026-11-${17 + d}T21:20:00+07:00`);
    const u = tFullPages(h, 26 + d, 26 + d, 'sabqi', 0);
    if (d === 0) {





      h.engine.setState({
        memorizedUnits: [
          tFullPages(h, 1, 24, 'manzil', 7),
          tLineUnit(h, 25, 1, 25, 8, 'sabqi', 6, 'half_page'),
          ...[26, 27, 28, 29, 30, 31].map((pg, idx) => tFullPages(h, pg, pg, 'sabqi', 5 - idx))
        ]
      });

      h.setNow('2026-11-23T21:20:00+07:00');
      passManzilAndSabqiForTest(h);


      h.click('gateFailBtn'); // menua 25 Atas -> 7 (Manzil) dan 26..31 -> 6..1
      break;
    }
  }
  const halfSpan = h.ctx.getPartialPageSpan(h.getState());
  assert.ok(halfSpan && halfSpan.page === 25 && halfSpan.label === 'Baris 1–8');
  assert.strictEqual(h.ctx.getMaxGraduatedNewPage(h.getState()), 24);
  h.click('undoBtn');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 7);

  const crossUnits = [
    tAyahUnit(h, 1, 1, 65, 9, 'manzil', 7),
    tAyahUnit(h, 65, 10, 66, 2, 'manzil', 7)
  ];
  const crossPartial = h.ctx.getPartialPageSpan(crossUnits);
  assert.ok(crossPartial && crossPartial.page === 560 && crossPartial.to.s === 66 && crossPartial.to.a === 2);

  for (const testMode of ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah']) {
    h.engine.resetState({
      schemaVersion: 10,
      phaseDay: 1,
      completedDate: '2026-11-16',
      sabaqMode: testMode,
      pagesPerDay: testMode === 'multi_page' ? 2 : 1,
      ayahsPerDay: 15,
      sundayNewSabaq: true,
      memorizedUnits: testMode === 'ayah'
        ? [tAyahUnit(h, 1, 1, 2, 145, 'manzil', 7)]
        : [tFullPages(h, 1, 22, 'manzil', 7)]
    });
    for (let d = 0; d < 7; d += 1) {
      h.setNow(`2026-11-${16 + d}T21:20:00+07:00`);
      passManzilAndSabqiForTest(h);
      h.click('gatePassBtn');
    }
    const st = h.getState();
    assert.strictEqual(h.ctx.getSabqiUnits(st).length, 7, `Sabqi queue terpotong pada mode ${testMode}`);
    const rx = h.engine.getPrescription(h.now());
    assert.ok(rx.steps[1].startText && rx.steps[1].startSub && rx.steps[1].finishText && rx.steps[1].finishSub);

  }
});

test('06. Manzil >7 Juz sapuan penuh (540 grad x 2 parsial x 2 pace x seluruh kursor = 147.120 cek), priorJuz, targetRange & UI', () => {
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T21:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        sabaqMode: 'one_page',
        HighVolumeJuzPerDay: 2,
        HighVolumeMaghribOn: true,
        priorJuzList: [29, 30],
        manzilCursor: { kind: 'juz', value: 1 },
        memorizedUnits: [
          { kind: 'line', startLineIdx: 1, endLineIdx: 2100, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          ...[142, 143, 144, 145, 146, 147, 148].map((p, i) => ({
            kind: 'line',
            startLineIdx: 2101 + i * 15,
            endLineIdx: 2115 + i * 15,
            status: 'sabqi',
            sabqiPasses: 6 - i,
            unitMode: 'one_page'
          }))
        ]
      }
    }
  });
  const seen = [];
  const startHvMs = new Date('2026-11-16T21:20:00+07:00').getTime();
  for (let d = 0; d < 6; d += 1) {
    h.setNow(startHvMs + (d * 86400000));
    seen.push(h.engine.getPrescription(h.now()).hvRange.firstJuz);
    h.engine.setState({
      sabaqManualFrozen: true,
      sabaqFrozen: true,
      sabqiFailedToday: true,
      manzilDawnPassedToday: true,
      manzilMaghribPassedToday: true
    });
    h.engine.render();
    h.click('primaryActionBtn');
  }
  assert.deepStrictEqual(seen, [1, 3, 5, 7, 30, 2]);
  h.engine.setState({ sabaqManualFrozen: false, sabaqFrozen: false, sabqiFailedToday: false });

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  for (let d = 0; d < 6; d += 1) h.click('decDayBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 1);

  h.click('hvMaghribToggle');
  assert.strictEqual(h.getState().HighVolumeMaghribOn, true);

  h.engine.setState({
    HighVolumeJuzPerDay: 2,
    HighVolumeMaghribOn: true,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 29, 30],
    manzilCursor: { kind: 'juz', value: 2 },
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 8),
    memorizedUnits: []
  });
  h.setInput('settingsPhaseDayInput', '1');
  assert.strictEqual(h.getState().manzilCursor.value, 2);

  h.engine.setState({
    manzilCursor: { kind: 'juz', value: 10 },
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 1, 604),
    memorizedUnits: [
      tFullPages(h, 1, 212),
      ...[213, 214, 215, 216, 217, 218, 219].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  h.setInput('inpSabaqPage', 23);
  assert.strictEqual(h.getState().manzilCursor.value, 1);

  let hvChecks = 0;
  for (let grad = 22; grad <= 561; grad += 1) {
    for (const partial of [null, { page: Math.min(561, grad + 1), startLine: 1, endLine: 8, label: 'Baris 1–8' }]) {
      const roster = h.ctx.getHighVolumeMemorizedJuzList(grad, partial, [29, 30], { startPage: 1, endPage: 604 });
      const L = roster.length;
      for (const pace of [1, 2]) {
        for (let startIdx = 0; startIdx < L; startIdx += 1) {
          const curJuz = roster[startIdx].juz;
          const r = h.ctx.getHighVolumeDailyRange(1, pace, grad, curJuz, partial, 0, [29, 30], { startPage: 1, endPage: 604 });
          assert.ok(r.cycleDay >= 1 && r.cycleDay <= r.cycleTotal);
          const prevJuz = h.ctx.getHighVolumePrevCursor(pace, grad, r.nextJuz, partial, [29, 30], { startPage: 1, endPage: 604 });
          assert.strictEqual(prevJuz, curJuz);
          const parity = (pace === 2 && startIdx % 2 === 1) ? 1 : 0;
          const targetIdx = Math.min(L - 1, (r.cycleDay - 1) * pace + parity);
          assert.strictEqual(targetIdx, startIdx);
          assert.ok(r.startText && r.startSub && r.finishText && r.finishSub);
          assert.ok(r.dawnPart.startText && r.dawnPart.finishText && r.maghribPart.startText && r.maghribPart.finishText);
          hvChecks += 4;
        }
      }
    }
  }
  assert.strictEqual(hvChecks, 147120);

  const customScenarios = [
    [10, { page: 11, startLine: 1, endLine: 8, label: 'Baris 1–8' }, [2, 3, 4, 5, 6, 7, 8, 29, 30], { startPage: 1, endPage: 21 }],
    [25, { page: 26, label: 'Al-Baqarah 2:164–169', from: { s: 2, a: 164 }, to: { s: 2, a: 169 } }, [1, 3, 4, 5, 6, 7, 8, 30], { startPage: 22, endPage: 41 }],
    [582, { page: 582, startLine: 1, endLine: 4, label: 'Baris 1–4' }, [1, 2, 3, 4, 5, 6, 7, 8], { startPage: 582, endPage: 604 }]
  ];
  for (const [grad, partial, prior, tr] of customScenarios) {
    for (const pace of [1, 2]) {
      const r = h.ctx.getHighVolumeDailyRange(1, pace, grad, null, partial, 0, prior, tr);
      assert.ok(r.startText && r.finishText && r.dawnPart.startText && r.maghribPart.finishText);
    }
  }
});

test('07. CRUD Rutinitas Terpadu (3 tipe jangkar), 10 ID unik milidetik sama, Profil 1-3 Terisolasi & Modal Hapus', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.engine.setState({
    phaseDay: 4,
    sabaqMode: 'one_page',
    pagesPerDay: 1,
    ayahsPerDay: 10,
    sundayNewSabaq: false,
    memorizedUnits: [tFullPages(h, 1, 43)],
    prayerSource: 'manual'
  });

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.setInput('selRoutineProfile', 'profile_2');
  assert.strictEqual(h.getState().activeRoutineProfileId, 'profile_2');
  assert.strictEqual(h.getState().customRoutines.length, 0);

  const seenIds = new Set();
  for (let i = 0; i < 10; i += 1) {
    h.click('openUnifiedBlockEditorBtn');
    h.setInput('inpUnifiedTitle', `Aktivitas P2 #${i}`);
    if (i % 3 === 0) {
      h.setInput('selUnifiedAnchor', 'fixed');
      h.setInput('inpUnifiedFixedTime', `${String(8 + i).padStart(2, '0')}:00`);
    } else if (i % 3 === 1) {
      h.setInput('selUnifiedAnchor', 'prayer');
      h.setInput('selUnifiedPrayer', 'ashar');
      h.setInput('inpUnifiedPrayerOffset', '20');
    } else {
      h.setInput('selUnifiedAnchor', 'after_block');
      h.setInput('selUnifiedAfterBlock', 'primary_hifz');
      h.setInput('inpUnifiedBlockOffset', '10');
    }
    h.setInput('inpUnifiedWindowMins', '30');
    h.setInput('inpUnifiedTimerMins', '30');
    h.click('saveUnifiedBlockBtn');
    seenIds.add(h.getState().customRoutines[i].id);
  }
  assert.strictEqual(h.getState().customRoutines.length, 10);
  assert.strictEqual(seenIds.size, 10);

  h.setInput('selRoutineProfile', 'profile_3');
  assert.strictEqual(h.getState().customRoutines.length, 0);
  h.setInput('selRoutineProfile', 'profile_1');
  assert.strictEqual(h.getState().customRoutines[0].id, 'daily_dzuhur_hifz');
  h.setInput('selRoutineProfile', 'profile_2');
  assert.strictEqual(h.getState().customRoutines.length, 10);

  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 44);
  assert.strictEqual(h.getState().phaseDay, 4);
  assert.strictEqual(h.getState().prayerSource, 'manual');

  const editBtns = h.document.querySelectorAll('#unifiedTimelineList .mini-chip-btn').filter((b) => b.textContent === 'UBAH');
  editBtns[0].click();
  assert.strictEqual(h.el('unifiedBlockEditorCard').classList.contains('hidden'), false);
  h.setInput('inpUnifiedTitle', 'Aktivitas P2 #0 Diedit');
  h.click('saveUnifiedBlockBtn');
  assert.strictEqual(h.getState().customRoutines[0].title, 'Aktivitas P2 #0 Diedit');

  const toggleBtns = h.document.querySelectorAll('#unifiedTimelineList .mini-chip-btn').filter((b) => b.textContent === 'AKTIF' || b.textContent === 'AKTIFKAN');
  toggleBtns[0].click();
  assert.strictEqual(h.getState().customRoutines[0].enabled, false);
  assert.ok(h.document.querySelectorAll('#unifiedTimelineList .timeline-row.is-muted-disabled').length >= 1);

  const delBtns = h.document.querySelectorAll('#unifiedTimelineList .mini-chip-btn').filter((b) => b.textContent === 'HAPUS');
  delBtns[0].click();
  assert.strictEqual(h.el('confirmDeleteOverlay').classList.contains('hidden'), false);
  h.click('confirmDeleteCancelBtn');
  assert.strictEqual(h.el('confirmDeleteOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.getState().customRoutines.length, 10);

  delBtns[0].click();
  h.el('confirmDeleteOverlay').click();
  assert.strictEqual(h.el('confirmDeleteOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.getState().customRoutines.length, 10);

  delBtns[0].click();
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('confirmDeleteOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.getState().customRoutines.length, 10);

  editBtns[0].click();
  delBtns[0].click();
  h.click('confirmDeleteOkBtn');
  assert.strictEqual(h.el('confirmDeleteOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('unifiedBlockEditorCard').classList.contains('hidden'), true);
  assert.strictEqual(h.getState().customRoutines.length, 9);
});

test('08. Round-trip Ekspor/Impor JSON lengkap (targetJuz + priorJuzList + tema + Profil 1-3 + kursor null) & 10 penolakan ketat', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.engine.setState({
    themePreference: 'dark',
    priorJuzList: [29, 30],
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    memorizedUnits: [
      tFullPages(h, 582, 584),
      tLineUnit(h, 585, 1, 585, 8, 'manzil', 7, 'half_page'),
      tFullPages(h, 586, 589)
    ],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: null,
    prayerSource: 'gps',
    gpsMethod: 'mwl',
    subuhOffsetMins: 20
  });  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.setInput('selRoutineProfile', 'profile_3');
  h.click('openUnifiedBlockEditorBtn');
  h.setInput('inpUnifiedTitle', 'Rutinitas Umum');
  h.click('saveUnifiedBlockBtn');

  h.click('exportScheduleBtn');
  const exported = h.getLastExportedText();
  assert.ok(exported && exported.includes('Rutinitas Umum'));

  const h2 = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  const fi = h2.el('importScheduleFileInput');
  const parsedExportCheck = h2.ctx.verifyAndParseFullBackupEnvelope(exported);
  assert.strictEqual(parsedExportCheck.ok, true);
  assert.strictEqual(parsedExportCheck.errors.length, 0);
  assert.ok(parsedExportCheck.stores && parsedExportCheck.stores.appState.targetRange.targetJuz === 30);

  const badVectors = [
    '{broken',
    '[]',
    'null',
    '{"invalid": true}',
    JSON.stringify({ schemaVersion: 9, customRoutines: [] }),
    JSON.stringify({ schemaVersion: 10 }),
    JSON.stringify({ schemaVersion: 10, customRoutines: 'not-array' }),
    JSON.stringify({ schemaVersion: 10, customRoutines: [{ id: 'no_anchor', title: 'X' }] }),
    JSON.stringify({ schemaVersion: 10, customRoutines: [{ id: 'dup', title: 'A', anchor: { type: 'fixed', time: '09:00' } }, { id: 'dup', title: 'B', anchor: { type: 'fixed', time: '10:00' } }] }),
    JSON.stringify({ schemaVersion: 10, routineProfiles: { profile_1: { customRoutines: [{ id: 'empty_days', title: 'X', anchor: { type: 'fixed', time: '09:00' }, daysOfWeek: [] }] } } })
  ];
  for (const bad of badVectors) {
    fi.files = [{ _text: bad }];
    fi.dispatchEvent({ type: 'change', target: fi });
    assert.ok(h2.el('drawerFeedback').textContent.startsWith('UPLOAD GAGAL:'));
  }

  fi.files = [{ _text: exported }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(h2.getState().themePreference, 'dark');
  assert.deepStrictEqual(Array.from(h2.getState().priorJuzList), [29, 30]);
  assert.strictEqual(h2.getState().targetRange.targetJuz, 30);
  assert.deepStrictEqual(h2.getState().manzilCursor, { kind: 'page', value: 562 });
  assert.strictEqual(h2.getState().prayerSource, 'gps');
  assert.strictEqual(h2.getState().gpsMethod, 'mwl');
  assert.strictEqual(h2.getState().subuhOffsetMins, 20);
  assert.strictEqual(h2.ctx.getPartialPageSpan(h2.getState()).label, 'Baris 1–8');
  assert.strictEqual(h2.getState().activeRoutineProfileId, 'profile_3');
  assert.strictEqual(h2.getState().routineProfiles.profile_3.customRoutines[0].title, 'Rutinitas Umum');

  const emptyBundle = h2.ctx.buildFullBackupEnvelope({
    appState: {
      ...h2.ctx.createDefaultState(),
      phaseDay: 1,
      sabaqMode: 'one_page',
      targetRange: h2.ctx.getDefaultTargetRange(),
      memorizedUnits: [],
      priorJuzList: [],
      manzilCursor: null
    }
  }).json;
  fi.files = [{ _text: emptyBundle }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(h2.getState().manzilCursor, null);
  assert.deepStrictEqual(h2.ctx.buildExportBundle(h2.getState(), h2.ctx.getActiveLVPace(h2.getState())).hifzProgress.manzilCursor, null);
});
test('09. Nol-migrasi v1-v9, tie-break updatedAt window.name vs localStorage, IndexedDB async hydration, content:// & QuotaExceededError', async () => {
  const hLegacyKeys = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: {
      rutinitas_hifz_id_state_v1: { hifzPhase: 'high', phaseDay: 5, activeDate: '2026-11-16', completedIds: ['primary_hifz'], sabaq: { mode: 'one_page', currentPage: 160 } },
      minimalist_hifz_routine_state_v9: { hifzPhase: 'high', phaseDay: 9, completedDate: '2026-11-16' },
      routine_hifz_state_v10: { schemaVersion: 10, hifzPhase: 'high', phaseDay: 9, completedDate: '2026-11-16' },
      [STORAGE_KEY]: { schemaVersion: 9, hifzPhase: 'high', phaseDay: 7, completedDate: '2026-11-16' }
    }
  });
  assert.strictEqual(hLegacyKeys.getState().schemaVersion, 10);
  assert.strictEqual(hLegacyKeys.getState().hifzPhase, 'low');
  assert.strictEqual(hLegacyKeys.ctx.deriveActiveFrontier(hLegacyKeys.getState()).currentPage, 1);
  assert.strictEqual(hLegacyKeys.getState().phaseDay, 1);
  assert.deepStrictEqual(Array.from(hLegacyKeys.getState().completedBlocksToday), []);

  const hOldWin = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialWindowName: `RUTIN_V10:${JSON.stringify({ schemaVersion: 9, phaseDay: 8 })}`
  });
  assert.strictEqual(hOldWin.getState().phaseDay, 1);

  const olderPayload = { schemaVersion: 10, hifzEnabled: true, phaseDay: 2, sabaqMode: 'one_page', memorizedUnits: [{ kind: 'line', startLineIdx: 1, endLineIdx: 121, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' }], completedDate: '2026-11-16', updatedAt: 1000 };
  const newerPayload = { schemaVersion: 10, hifzEnabled: true, phaseDay: 6, sabaqMode: 'one_page', memorizedUnits: [{ kind: 'line', startLineIdx: 1, endLineIdx: 346, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' }], completedDate: '2026-11-16', updatedAt: 5000 };
  const hTie = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: { [STORAGE_KEY]: olderPayload },
    initialWindowName: `RUTIN_V10:${JSON.stringify(newerPayload)}`
  });
  assert.strictEqual(hTie.getState().phaseDay, 6);
  assert.strictEqual(hTie.ctx.deriveActiveFrontier(hTie.getState()).currentPage, 25);

  const idbNewer = JSON.stringify({ schemaVersion: 10, hifzEnabled: true, sabaqMode: 'one_page', memorizedUnits: [{ kind: 'line', startLineIdx: 1, endLineIdx: 1126, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' }], completedDate: '2026-11-16', updatedAt: 999999 });
  const hIdb = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: { [STORAGE_KEY]: olderPayload },
    initialIdbRaw: idbNewer
  });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(hIdb.ctx.deriveActiveFrontier(hIdb.getState()).currentPage, 77);

  for (const raw of ['{broken', 'null', '[]', '"str"']) {
    const hBad = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00', initialStorage: { [STORAGE_KEY]: raw } });
    assert.strictEqual(hBad.getState().hifzPhase, 'low');
  }

  const hContent = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00', protocol: 'content:' });
  assert.strictEqual(hContent.el('freezeBanner').classList.contains('hidden'), false);
  assert.match(hContent.el('freezeReasonText').textContent, /PENAMPIL TERBATAS/);
  assert.strictEqual(hContent.el('freezeReasonText').textContent.includes('content://'), false);

  const hQuota = createAppHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00', throwOnSetItem: true });
  hQuota.click('primaryActionBtn');
  assert.strictEqual(hQuota.el('freezeBanner').classList.contains('hidden'), false);
  assert.match(hQuota.el('freezeReasonText').textContent, /PENYIMPANAN PENUH/);
});

test('10. Multi-step LIFO undoStack seluruh 7 tipe aksi (restorasi mendalam) & batas maksimum 30 aksi', () => {
  const stripMeta = (o) => {
    const c = JSON.parse(JSON.stringify(o));
    delete c.updatedAt;
    return c;
  };
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 2,
        customRoutines: [{ id: 'siang_block', title: 'Siang', anchor: { type: 'fixed', time: '12:30' }, windowMins: 30, durationMins: 30, isFlexible: true, daysOfWeek: [1], enabled: true }]
      }
    }
  });
  const st = h.getState();
  const snap = stripMeta(st);

  h.click('primaryActionBtn');
  h.click('resetTimerBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.setNow('2026-11-16T12:35:00+07:00');
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  h.setNow('2026-11-16T21:20:00+07:00');
  h.click('primaryActionBtn');

  assert.strictEqual(h.getState().undoStack.length, 10);
  const seenTypes = new Set(h.getState().undoStack.map((a) => a.type));
  for (const reqType of ['start_timer', 'reset_timer', 'substep', 'substep_complete', 'block', 'gate', 'sabqi_freeze']) {
    assert.ok(seenTypes.has(reqType), `Tipe undo hilang: ${reqType}`);
  }
  while (h.getState().undoStack.length > 0) h.click('undoBtn');
  assert.deepStrictEqual(stripMeta(h.getState()), snap);
  assert.ok(h.getState().updatedAt > 0);

  let stack = h.getState().undoStack;
  for (let i = 0; i < 35; i += 1) stack = h.ctx.pushUndo(stack, { type: 'block', blockId: `b_${i}` });
  assert.strictEqual(stack.length, 30);
  assert.strictEqual(stack[0].blockId, 'b_5');
  assert.strictEqual(stack[29].blockId, 'b_34');
});

test('11. Batas bangun dinamis (03:59..22:00), hitung mundur Subuh & pratinjau besok 2-step/3-step dengan sf-grid di SLEEP_LOCK/TOMORROW', () => {
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T04:05:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        customRoutines: [
          { id: 'early_tahajjud', title: 'Tahajjud', anchor: { type: 'fixed', time: '04:00' }, windowMins: 30, durationMins: 30, isFlexible: true, daysOfWeek: [1], enabled: true }
        ]
      }
    }
  });
  h.setNow('2026-11-16T03:59:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'sleep_block');
  h.setNow('2026-11-16T04:00:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'early_tahajjud');

  h.engine.setState({
    prayerSource: 'manual',
    manualPrayerTimes: { subuh: '03:50', dzuhur: '11:45', ashar: '15:05', maghrib: '17:50', isya: '19:00' },
    subuhOffsetMins: 10,
    customRoutines: []
  });
  const selNight = h.engine.getSelection(new Date('2026-11-16T23:00:00+07:00'));
  assert.strictEqual(selNight.block.id, 'sleep_block');
  assert.strictEqual(selNight.block.end, '03:50');
  assert.strictEqual(selNight.targetSecs, 290 * 60);
  h.engine.setState({ completedBlocksToday: ['primary_hifz'] });
  assert.strictEqual(h.engine.getSelection(new Date('2026-11-16T21:14:00+07:00')).block.id, 'presleep_gate');
  assert.strictEqual(h.engine.getSelection(new Date('2026-11-16T21:14:00+07:00')).status, 'UPCOMING');
  assert.strictEqual(h.engine.getSelection(new Date('2026-11-16T21:15:00+07:00')).status, 'ACTIVE');
  h.engine.setState({ completedBlocksToday: [] });
  assert.strictEqual(h.engine.getSelection(new Date('2026-11-16T22:00:00+07:00')).block.id, 'sleep_block');

  h.setNow('2026-11-16T21:20:00+07:00');
  h.engine.setState({ sabaqFrozen: true, sabaqManualFrozen: true, sabaqFrozenForNextDay: true });
  h.click('primaryActionBtn');
  const selTom = h.engine.getSelection(h.now());
  assert.strictEqual(selTom.status, 'TOMORROW');
  assert.strictEqual(h.el('hifzStepperContainer').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').disabled, true);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TERKUNCI');
  assert.match(h.el('subStepLabel').textContent, /PRATINJAU 1\/2/);
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI >');
  h.click('previewSpanNextBtn');
  assert.match(h.el('subStepLabel').textContent, /PRATINJAU 2\/2/);
  h.click('previewSpanPrevBtn');
  assert.match(h.el('subStepLabel').textContent, /PRATINJAU 1\/2/);

  h.engine.setState({ sabaqFrozen: false, sabaqMode: 'one_page', memorizedUnits: [tFullPages(h, 1, 22)] });
  h.engine.render();
  assert.match(h.el('subStepLabel').textContent, /PRATINJAU 1\/3/);
  h.click('substepCard');
  assert.match(h.el('subStepLabel').textContent, /PRATINJAU 2\/3/);
  h.click('substepCard');
  assert.match(h.el('subStepLabel').textContent, /PRATINJAU 3\/3/);
  assert.strictEqual(h.el('subStepStartFinish').classList.contains('hidden'), false);
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 23 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 23 Baris 15');
});

test('12. Solver astronomis 366 hari kabisat x 5 metode x 35 lintang x 12 zona (768.600 cek), Bandung preset & semua cabang GPS', () => {
  const h = createAppHarness({ fixedNowIso: '2024-01-01T08:00:00+07:00' });
  const methods = ['kemenag', 'mwl', 'isna', 'makkah', 'egypt'];
  const lats = [
    -89.9, -69.6492, -65, -60, -55, -50, -45, -40, -35, -33.8688,
    -30, -25, -20, -15, -10, -6.9175, -5, 0, 5, 6.9175,
    10, 15, 20, 21.4225, 25, 30, 35, 40, 45, 50,
    51.5074, 55, 60, 69.6492, 89.9
  ];
  const tzZones = [-10, -8, -5, -3, 0, 1, 3, 5, 7, 8, 10, 12];
  const startDay = new Date('2024-01-01T12:00:00Z');
  let astroChecks = 0;
  for (let d = 0; d < 366; d += 1) {
    const dt = new Date(startDay.getTime() + d * 86400000);
    for (const tz of tzZones) {
      const lon = tz * 15 + (tz % 2 === 0 ? 2.5 : -2.5);
      for (const lat of lats) {
        for (const m of methods) {
          const pt = h.ctx.computeAstronomicalPrayerTimes(dt, lat, lon, m, tz);
          const s = h.ctx.toMinutes(pt.subuh), dz = h.ctx.toMinutes(pt.dzuhur), a = h.ctx.toMinutes(pt.ashar), mg = h.ctx.toMinutes(pt.maghrib), i = h.ctx.toMinutes(pt.isya);
          assert.ok(Number.isFinite(s) && Number.isFinite(i));
          assert.ok(s < dz && dz < a && a < mg && mg < i);
          astroChecks += 1;
        }
      }
    }
  }
  assert.strictEqual(astroChecks, 768600);

  const hInsecure = createAppHarness({
    isSecureContext: false,
    geolocationBehavior: () => { throw new Error('Tidak boleh memanggil geolocation pada konteks tidak aman'); }
  });
  hInsecure.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  hInsecure.setInput('selPrayerSource', 'gps');
  hInsecure.click('detectGpsBtn');
  assert.match(hInsecure.el('drawerFeedback').textContent, /DIBLOKIR FILE LOKAL/);

  const hNoGeo = createAppHarness({ isSecureContext: true, geolocationBehavior: null });
  hNoGeo.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  hNoGeo.setInput('selPrayerSource', 'gps');
  hNoGeo.click('detectGpsBtn');
  assert.match(hNoGeo.el('drawerFeedback').textContent, /GPS TIDAK DIDUKUNG/);

  for (const [errCode, expectedPattern] of [[1, /IZIN GPS DITOLAK/], [2, /LOKASI TIDAK TERSEDIA/]]) {
    const hErr = createAppHarness({ isSecureContext: true, geolocationBehavior: (_ok, errCb) => errCb({ code: errCode }) });
    hErr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
    hErr.setInput('selPrayerSource', 'gps');
    hErr.click('detectGpsBtn');
    assert.match(hErr.el('drawerFeedback').textContent, expectedPattern);
  }

  let calls = 0;
  const hRetry = createAppHarness({
    isSecureContext: true,
    geolocationBehavior: (okCb, errCb) => {
      calls += 1;
      if (calls === 1) errCb({ code: 3 });
      else okCb({ coords: { latitude: -6.2088, longitude: 106.8456 } });
    }
  });
  hRetry.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  hRetry.setInput('selPrayerSource', 'gps');
  hRetry.click('detectGpsBtn');
  assert.strictEqual(calls, 2);
  assert.strictEqual(hRetry.getState().gpsLocation.lat, -6.2088);

  for (const [badLat, badLon] of [['95', '107.6'], ['-91', '0'], ['0', '181'], ['abc', '107.6']]) {
    hRetry.el('inpGpsLat').value = badLat;
    hRetry.el('inpGpsLon').value = badLon;
    hRetry.click('applyManualCoordsBtn');
    assert.strictEqual(hRetry.getState().gpsLocation.lat, -6.2088);
    assert.match(hRetry.el('drawerFeedback').textContent, /KOORDINAT TIDAK VALID/);
  }
  hRetry.el('inpGpsLat').value = '-6.9175';
  hRetry.el('inpGpsLon').value = '107.6191';
  hRetry.click('applyManualCoordsBtn');
  assert.strictEqual(hRetry.getState().gpsLocation.lat, -6.9175);
  assert.strictEqual(hRetry.el('gpsCoordsText').textContent, 'Status: Koordinat Manual · UTC+7 · Offline');
});

test('13. Progresi penuh 604 hari: Otomatis <7 Juz -> >7 Juz di Hal. 142 -> Khatam 604, Target Juz & aturan Minggu', () => {
  const startMs = new Date('2026-11-16T21:20:00+07:00').getTime();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T21:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        sabaqMode: 'one_page',
        sundayNewSabaq: true
      }
    }
  });
  assert.strictEqual(h.getState().hifzPhase, 'low');

  h.engine.setState({ sundayNewSabaq: false });
  h.setNow('2026-11-22T21:20:00+07:00');
  h.click('gatePassBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 1);
  h.click('undoBtn');
  h.engine.setState({ sundayNewSabaq: true });

  let dayOffset = 0;
  for (let pg = 1; pg <= 141; pg += 1) {
    h.setNow(startMs + (dayOffset * 86400000));
    dayOffset += 1;
    assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, pg);
    assert.strictEqual(h.getState().hifzPhase, 'low');
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    if (pg <= 7) assert.strictEqual(h.ctx.getLVManzilContext(h.getState()).maxGrad, 0);
    if (pg === 8) {
      assert.strictEqual(h.ctx.getLVManzilContext(h.getState()).maxGrad, 1);
      assert.deepStrictEqual(Array.from(h.ctx.getLVManzilContext(h.getState()).pool), [1]);
    }
  }
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 142);
  assert.strictEqual(h.getState().hifzPhase, 'high');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 7);

  for (let pg = 142; pg <= 604; pg += 1) {
    h.setNow(startMs + (dayOffset * 86400000));
    dayOffset += 1;
    assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, pg);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).sabaqCompleted, true);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 604);

  for (let rem = 6; rem >= 0; rem -= 1) {
    h.setNow(startMs + (dayOffset * 86400000));
    dayOffset += 1;
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, rem);
  }
  assert.strictEqual(h.ctx.getHighVolumeMemorizedJuzList(h.ctx.getGraduatedFullPages(h.getState()), null, [], { startPage: 1, endPage: 604 }).length, 30);

  h.setNow('2026-11-16T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7],
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    sundayNewSabaq: true
  });
  assert.strictEqual(h.getState().hifzPhase, 'low');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    sundayNewSabaq: true
  });
  assert.strictEqual(h.getState().hifzPhase, 'high');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 583);
});

test('14. Freeze saat subStep 2 (alarmFired reset & durSecs dinamis), auto-thaw vs persistensi gerbang & pengosongan pasca-Khatam', () => {
  const startMs = new Date('2026-11-16T05:00:00+07:00').getTime();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T06:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 2,
        sabaqMode: 'one_page',
        memorizedUnits: [{ kind: 'line', startLineIdx: 1, endLineIdx: 346, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' }],
        primarySubStep: 2,
        blockTimers: {
          primary_hifz_window: { startedAtMs: startMs, durSecs: 5400 },
          primary_hifz_step_1: { startedAtMs: startMs + 1800000, durSecs: 1800, alarmFired: true },
          primary_hifz_step_2: { startedAtMs: startMs + 3600000, durSecs: 1800 }
        }
      }
    }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').textContent, 'TAMBAH HAFALAN BARU');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').classList.contains('selected'), true);
  h.click('sabaqFreezeToggleBtn');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.getState().sabaqFrozenForNextDay, true);
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').textContent, 'TAHAN HAFALAN BARU');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').classList.contains('selected'), false);
  assert.strictEqual(h.getState().primarySubStep, 1);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_2, undefined);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_1.durSecs, 2700);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_1.alarmFired, false);

  h.click('sabaqFreezeToggleBtn');
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').textContent, 'TAMBAH HAFALAN BARU');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  h.engine.setState({ memorizedUnits: [tFullPages(h, 1, 23), tFullPages(h, 24, 24, 'sabqi', 0)] });
  h.engine.render();
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().sabqiFailedToday, true);
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.getState().sabaqFrozenForNextDay, false);
  h.setNow('2026-11-17T05:10:00+07:00');
  assert.strictEqual(h.getState().sabaqFrozen, false);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.getState().sabaqManualFrozen, true);
  h.setNow('2026-11-17T21:20:00+07:00');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.getState().sabaqFrozenForNextDay, true);
  h.setNow('2026-11-18T05:10:00+07:00');
  assert.strictEqual(h.getState().sabaqFrozen, true);

  h.engine.setState({
    sabaqFrozen: false,
    sabaqFrozenForNextDay: false,
    sabaqManualFrozen: false,
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 597),
      ...[598, 599, 600, 601, 602, 603, 604].map((pg, idx) => tFullPages(h, pg, pg, 'sabqi', 6 - idx))
    ],
    completedBlocksToday: []
  });
  h.setNow('2026-11-18T21:20:00+07:00');
  for (let rem = 6; rem >= 0; rem -= 1) {
    h.engine.setState({ completedBlocksToday: [] });
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, rem);
  }});

test('15. Manzil <7 Juz sapuan penuh tanpa & dengan priorJuz [30] (49.095 cek), kolam kosong, Maghrib split & stepper', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });

  const rxEmpty = h.engine.getPrescription(h.now());

  assert.strictEqual(rxEmpty.steps[0].startText, null);
  assert.strictEqual(rxEmpty.steps[0].finishText, null);
  assert.ok(rxEmpty.steps[0].cue.includes('Belum ada Manzil'));
  h.engine.render();
  assert.strictEqual(h.el('subStepNote').textContent, 'Selesaikan Sabqi 7 hari atau isi Juz Hafalan Lama.');

  h.engine.setState({
    phaseDay: 1,
    priorJuzList: [29, 30],
    manzilCursor: { kind: 'page', value: 562 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 2),
      ...[3, 4, 5, 6, 7, 8, 9].map((p, idx) => tFullPages(h, p, p, 'sabqi', 6 - idx))
    ],
    customRoutines: [
      { id: 'after_mag', title: 'Doa Malam', anchor: { type: 'after_block', blockId: 'hv_maghrib_manzil', offsetMins: 10 }, windowMins: 20, durationMins: 20, isFlexible: true, daysOfWeek: [1], enabled: true }
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  const btn20 = h.document.querySelector('.lvpace-opt[data-lvpace="20"]');
  assert.strictEqual(btn20.disabled, true);
  assert.strictEqual(h.engine.getSchedule().blocks.some((b) => b.id === 'lv_maghrib_manzil'), false);

  h.click('lvMaghribToggle');
  assert.strictEqual(btn20.disabled, false);
  btn20.click();
  assert.strictEqual(h.getState().lvPace, 20);
  const sched = h.engine.getSchedule();
  const lvMag = sched.blocks.find((b) => b.id === 'lv_maghrib_manzil');
  const afterMag = sched.blocks.find((b) => b.id === 'after_mag');
  assert.ok(lvMag && afterMag && afterMag.startMins >= lvMag.endMins + 10);
  assert.ok(lvMag.hifzTargetStart && lvMag.hifzTargetFinish);

  let lvChecks = 0;
  for (let maxGrad = 1; maxGrad <= 141; maxGrad += 1) {
    for (const pace of [10, 20]) {
      const units = [
        tFullPages(h, 1, maxGrad),
        ...Array.from({ length: 7 }, (_, i) => tFullPages(h, maxGrad + 1 + i, maxGrad + 1 + i, 'sabqi', 6 - i))
      ];
      h.engine.setState({ priorJuzList: [], lvMaghribEnabled: pace === 20, lvPace: pace, manzilCursor: { kind: 'page', value: 1 }, sabaqMode: 'one_page', memorizedUnits: units });
      let simState = { ...h.getState(), manzilCursor: { kind: 'page', value: 1 } };
      const ctx = h.ctx.getLVManzilContext(simState);
      const covered = new Set();
      const cycleDays = Math.ceil(ctx.pool.length / pace);
      for (let d = 0; d < cycleDays; d += 1) {
        const sl = h.ctx.getLVManzilSlice(ctx, simState.manzilCursor.value, 0, pace);
        assert.strictEqual(sl.passNo, d + 1);
        assert.strictEqual(sl.cycleDays, cycleDays);
        sl.pages.forEach((p) => covered.add(p));
        simState = { ...simState, manzilCursor: h.ctx.advanceLowVolumeManzilCursor(simState) };
        lvChecks += 3;
      }
      assert.strictEqual(covered.size, ctx.pool.length);
      for (let idx = 0; idx < ctx.pool.length; idx += 1) {
        const sl = h.ctx.getLVManzilSlice(ctx, ctx.pool[idx], 0, pace);
        assert.strictEqual(sl.pages[0], ctx.pool[idx]);
        lvChecks += 1;
      }
    }
  }
  for (let maxGrad = 1; maxGrad <= 118; maxGrad += 1) {
    for (const pace of [10, 20]) {
      const units = [
        tFullPages(h, 1, maxGrad),
        ...Array.from({ length: 7 }, (_, i) => tFullPages(h, maxGrad + 1 + i, maxGrad + 1 + i, 'sabqi', 6 - i))
      ];
      h.engine.setState({ priorJuzList: [30], lvMaghribEnabled: pace === 20, lvPace: pace, manzilCursor: { kind: 'page', value: 1 }, sabaqMode: 'one_page', memorizedUnits: units });
      let simState = { ...h.getState(), manzilCursor: { kind: 'page', value: 1 } };
      const ctx = h.ctx.getLVManzilContext(simState);
      const covered = new Set();
      const cycleDays = Math.ceil(ctx.pool.length / pace);
      for (let d = 0; d < cycleDays; d += 1) {
        const sl = h.ctx.getLVManzilSlice(ctx, simState.manzilCursor.value, 0, pace);
        assert.strictEqual(sl.passNo, d + 1);
        assert.strictEqual(sl.cycleDays, cycleDays);
        sl.pages.forEach((p) => covered.add(p));
        simState = { ...simState, manzilCursor: h.ctx.advanceLowVolumeManzilCursor(simState) };
        lvChecks += 3;
      }

      assert.strictEqual(covered.size, ctx.pool.length);
      for (let idx = 0; idx < ctx.pool.length; idx += 1) {
        const sl = h.ctx.getLVManzilSlice(ctx, ctx.pool[idx], 0, pace);
        assert.strictEqual(sl.pages[0], ctx.pool[idx]);
        lvChecks += 1;
      }
    }
  }
  assert.strictEqual(lvChecks, 49095);

  h.engine.setState({ priorJuzList: [29, 30], lvMaghribEnabled: false, lvPace: 10, manzilCursor: { kind: 'page', value: 562 }, sabaqMode: 'one_page', memorizedUnits: [], phaseDay: 1 });
  h.click('incDayBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 572);
  h.click('decDayBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 562);
  h.setInput('settingsPhaseDayInput', '999');
  assert.strictEqual(h.getState().phaseDay, 5);
});

test('16. Lonceng WebAudio multi-timer, mute saat nonaktif, resume suspended, WakeLock hidden release & deduplikasi reload', async () => {
  const startMs = new Date('2026-11-16T08:00:00+07:00').getTime();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T08:19:59+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        timerAlarmEnabled: true,
        blockTimers: {
          primary_hifz_window: { startedAtMs: startMs, durSecs: 5400 },
          primary_hifz_step_0: { startedAtMs: startMs, durSecs: 1800 },
          custom_bg_timer: { startedAtMs: startMs, durSecs: 1200 }
        }
      }
    }
  });
  await Promise.resolve();
  await Promise.resolve();

  assert.strictEqual(h.getChimeCount(), 0);
  assert.strictEqual(h.wakeLockLog.requests, 0);
  assert.strictEqual(h.wakeLockLog.active, false);

  h.setNow('2026-11-16T08:20:00+07:00');
  assert.strictEqual(h.getChimeCount(), 1);
  assert.strictEqual(h.getOscillatorCount(), 6);
  assert.strictEqual(h.getState().blockTimers.custom_bg_timer.alarmFired, true);

  h.setNow('2026-11-16T08:30:00+07:00');
  assert.strictEqual(h.getOscillatorCount(), 12);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.alarmFired, true);

  h.click('toggleTimerAlarmBtn');
  assert.strictEqual(h.getState().timerAlarmEnabled, false);
  h.engine.setState({
    blockTimers: {
      ...h.getState().blockTimers,
      extra_mute: { startedAtMs: h.now().getTime() - 70000, durSecs: 60 }
    }
  });
  h.engine.evaluateAlarms(h.now());
  assert.strictEqual(h.getOscillatorCount(), 12);

  h.document.visibilityState = 'hidden';
  h.document.dispatchEvent({ type: 'visibilitychange' });
  await Promise.resolve();
  assert.strictEqual(h.wakeLockLog.requests, 0);
  assert.strictEqual(h.wakeLockLog.active, false);

  const hReload = h.reload();
  assert.strictEqual(hReload.getChimeCount(), 0);

  h.setAudioState('suspended');
  h.click('testTimerAlarmBtn');
  assert.strictEqual(h.getResumeCalls(), 1);
});

test('17. Rollover tengah malam (7 kondisi + rekonsiliasi gateAdvancedDate) & rollback Reset Hari Ini (Pass + Freeze)', () => {
  const cases = [
    { started: true,  gate: 'passed',        expected: null },
    { started: true,  gate: 'failed',        expected: 'failed_prev' },
    { started: true,  gate: 'sabaq_frozen',  expected: null },
    { started: true,  gate: null,            expected: 'unlogged_prev' },
    { started: false, gate: null,            expected: null },
    { started: false, gate: 'unlogged_prev', expected: 'unlogged_prev' },
    { started: false, gate: 'failed_prev',   expected: 'failed_prev' }
  ];
  for (const c of cases) {
    const h = createHifzHarness({
      fixedNowIso: '2026-11-17T05:00:00+07:00',
      initialStorage: {
        [STORAGE_KEY]: {
          schemaVersion: 10,
          completedDate: '2026-11-16',
          completedBlocksToday: c.started ? ['primary_hifz'] : [],
          gateResultToday: c.gate
        }
      }
    });
    assert.strictEqual(h.getState().gateResultToday, c.expected);
  }

  const hRec = createHifzHarness({
    fixedNowIso: '2026-11-16T21:30:00+07:00',
    initialStorage: { [STORAGE_KEY]: { schemaVersion: 10, completedDate: '2026-11-16', gateAdvancedDate: '2026-11-16', completedBlocksToday: [] } }
  });
  assert.ok(hRec.getState().completedBlocksToday.includes('presleep_gate'));
  assert.strictEqual(hRec.getState().gateResultToday, 'passed');

  const hRst = createHifzHarness({
    fixedNowIso: '2026-11-16T21:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 4,
        sabaqMode: 'one_page',
        manzilDawnPassedToday: true,
        sabqiDawnPassedToday: true,
        memorizedUnits: [{ kind: 'line', startLineIdx: 1, endLineIdx: 421, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' }]
      }
    }
  });
  hRst.click('gatePassBtn');
  assert.strictEqual(hRst.getState().phaseDay, 5);
  assert.strictEqual(hRst.ctx.deriveActiveFrontier(hRst.getState()).currentPage, 31);
  hRst.click('resetTodayBtn');
  assert.strictEqual(hRst.getState().phaseDay, 4);
  assert.strictEqual(hRst.ctx.deriveActiveFrontier(hRst.getState()).currentPage, 30);
  assert.strictEqual(hRst.getState().gateResultToday, null);

  hRst.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  hRst.click('sabaqFreezeToggleBtn');
  hRst.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  hRst.click('primaryActionBtn');
  assert.strictEqual(hRst.getState().sabaqFrozen, true);
  assert.strictEqual(hRst.getState().sabaqFrozenForNextDay, true);
  hRst.click('resetTodayBtn');
  assert.strictEqual(hRst.getState().phaseDay, 4);
  assert.strictEqual(hRst.getState().sabaqFrozen, false);
  assert.strictEqual(hRst.getState().sabaqFrozenForNextDay, false);
  assert.strictEqual(hRst.getState().sabaqManualFrozen, false);
});

test('18. Overrun 90m detik-ke-detik (+MM:SS), kunci UPCOMING, pratinjau bebas teks panjang & bridge RutinitasAndroid Mulai/Selesai', () => {

  const lockCalls = [];
  const mockBridge = {
    updateLockScreen: (t, txt, secs, active, running) => lockCalls.push({ t, txt, secs, active, running }),
    isSystemDarkMode: () => false,
    setSystemTheme: () => {}
  };

  const hUp = createHifzHarness({ fixedNowIso: '2026-11-16T13:06:00+07:00', androidBridge: mockBridge });
  hUp.engine.setState({
    completedBlocksToday: ['primary_hifz'],
    customRoutines: [{ id: 'sore_test', title: 'Sesi Sore', anchor: { type: 'fixed', time: '16:00' }, windowMins: 60, durationMins: 60, isFlexible: true, daysOfWeek: [1], enabled: true }]
  });
  hUp.engine.render();
  assert.strictEqual(hUp.el('primaryActionBtn').disabled, true);
  assert.strictEqual(hUp.el('primaryActionBtn').textContent, 'TERKUNCI');
  assert.strictEqual(hUp.el('scheduleHandleSummary'), undefined);
  assert.strictEqual(hUp.engine.getSelection(hUp.now()).block.id, 'sore_test');
  assert.strictEqual(hUp.el('stateLabel').textContent, 'BERIKUTNYA · 4 PM → 5 PM');

  hUp.engine.setState({ completedBlocksToday: ['primary_hifz', 'sore_test'] });
  hUp.setNow('2026-11-16T21:00:00+07:00');
  assert.strictEqual(hUp.engine.getSelection().status, 'UPCOMING');
  assert.strictEqual(hUp.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(hUp.el('primaryActionBtn').disabled, true);
  assert.strictEqual(hUp.el('primaryActionBtn').textContent, 'TERKUNCI');

  hUp.engine.setState({
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(hUp, 1, 199)],
    completedBlocksToday: []
  });
  hUp.setNow('2026-11-16T01:08:00+07:00');
  assert.strictEqual(hUp.el('subStepTarget'), undefined);
  assert.strictEqual(hUp.el('subStepCue'), undefined);
  assert.strictEqual(hUp.el('dawnStepChoiceGroup').classList.contains('hidden'), true);
  assert.strictEqual(hUp.el('subStepStartFinish').classList.contains('hidden'), false);
  assert.strictEqual(hUp.el('subStepStartVal').textContent, 'Hal. 1 Baris 1');
  assert.strictEqual(hUp.el('subStepFinishVal').textContent, 'Hal. 21 Baris 15');
  assert.strictEqual(hUp.el('subStepNote').classList.contains('hidden'), true);
  assert.ok(lockCalls.some((c) => c.txt.includes('Mulai Hal. 1 Baris 1') && c.txt.includes('Selesai Hal. 21 Baris 15')));

  const startMs = new Date('2026-11-16T05:00:00+07:00').getTime();
  const hOv = createHifzHarness({
    fixedNowIso: '2026-11-16T06:29:59+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 2,
        primarySubStep: 2,
        hifzCarriedRemainingSecs: 1800,
        blockTimers: {
          primary_hifz_window: { startedAtMs: startMs, durSecs: 5400 },
          primary_hifz_step_2: { startedAtMs: startMs + 3600000, durSecs: 1800, startRemainingSecs: 1800 }
        }
      }
    }
  });
  assert.strictEqual(hOv.el('windowSubtimerBox'), undefined);
  assert.strictEqual(hOv.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(hOv.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(hOv.el('liveTimer').textContent, '00:01');
  hOv.setNow('2026-11-16T06:30:00+07:00');
  assert.strictEqual(hOv.el('liveTimer').textContent, '00:00');
  assert.strictEqual(hOv.el('liveTimer').classList.contains('is-expired'), true);
  assert.strictEqual(hOv.el('timerModeLabel').textContent, 'BATAS SABAQ HABIS · +00:00');
  hOv.setNow('2026-11-16T06:30:01+07:00');
  assert.strictEqual(hOv.el('timerModeLabel').textContent, 'BATAS SABAQ HABIS · +00:01');
  assert.strictEqual(hOv.el('liveTimer').textContent, '00:00');

  hOv.setNow('2026-11-16T06:40:00+07:00');
  assert.strictEqual(hOv.el('timerModeLabel').textContent, 'BATAS SABAQ HABIS · +10:00');
  hOv.engine.setState({
    primarySubStep: 1,
    hifzCarriedRemainingSecs: 3600,
    blockTimers: {
      primary_hifz_window: { startedAtMs: startMs, durSecs: 5400 },
      primary_hifz_step_1: { startedAtMs: startMs + 1800000, durSecs: 1800, alarmFired: true }
    }
  });
  hOv.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  hOv.click('sabaqFreezeToggleBtn');
  assert.strictEqual(hOv.getState().blockTimers.primary_hifz_step_1.durSecs, 3600);
  hOv.click('sabaqFreezeToggleBtn');
  hOv.engine.setState({
    primarySubStep: 0,
    hifzCarriedRemainingSecs: null,
    blockTimers: {
      primary_hifz_window: { startedAtMs: startMs, durSecs: 5400 },
      primary_hifz_step_0: { startedAtMs: startMs, durSecs: 1800 }
    }
  });
  hOv.click('sabaqFreezeToggleBtn');
  assert.strictEqual(hOv.getState().blockTimers.primary_hifz_step_0.durSecs, 2700);
});

test('19. Daftar Sabqi/Manzil atas untuk <7 Juz & >7 Juz, struktur 3 bagian (Daftar -> Sabaq -> Manzil) & XSS escaping', () => {
  assert.ok(htmlSource.indexOf('id="hifzCorpusSection"') < htmlSource.indexOf('id="manzilCycleSection"'));
  assert.ok(htmlSource.indexOf('id="manzilCycleSection"') < htmlSource.indexOf('id="sabaqAccordionSection"'));
  assert.ok(htmlSource.indexOf('id="sabaqAccordionSection"') < htmlSource.indexOf('id="manzilAccordionSection"'));
  assert.ok(htmlSource.indexOf('id="detachedSabaqSection"') < htmlSource.indexOf('id="sabaqFreezeSection"'));

  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.engine.setState({
    phaseDay: 1,
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 27),
      ...h.ctx.buildBackfilledMemorizedUnits({ mode: 'one_page', currentPage: 35, targetRange: h.getState().targetRange }, 7)
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  const boxHtml = () => h.el('hifzCorpusListBox').children.map((c) => c.innerHTML || c.textContent || '').join(' ');
  assert.ok(boxHtml().includes('Halaman 28'));
  assert.ok(h.el('hifzCorpusListBox').children[0].querySelectorAll('.hv-span-list .hv-span-row .hv-span-ayah').length === 1);
  assert.ok(h.el('hifzCorpusHint').textContent.includes('1-7'));
  assert.strictEqual(h.el('manzilCycleSection').classList.contains('hidden'), true);

  h.click('btnShowManzilList');
  assert.ok(boxHtml().includes('HARI 1/'));
  assert.strictEqual(h.el('manzilCycleSection').classList.contains('hidden'), false);

  h.engine.setState({
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 199)]
  });
  h.engine.syncSettingsDrawerUI();
  assert.ok(boxHtml().includes('JUZ 1'));

  h.click('btnShowSabqiList');
  assert.strictEqual(h.ctx.escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  h.engine.setState({ memorizedUnits: [{ ...tFullPages(h, 25, 25, 'sabqi', 0), unitShort: '<img src=x onerror=alert(1)>' }] });
  h.engine.syncSettingsDrawerUI();
  assert.strictEqual(boxHtml().includes('<img'), false);
});

test('20. Invarian keamanan jalan (isCommute) & clamping batas input editor (termasuk jeda 0 menit after_block)', () => {
  const h = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.click('openUnifiedBlockEditorBtn');

  h.click('toggleUnifiedHifzBtn');
  h.click('toggleUnifiedCommuteBtn');
  assert.strictEqual(h.el('toggleUnifiedFlexBtn').disabled, true);
  assert.strictEqual(h.el('toggleUnifiedHifzBtn').disabled, true);
  h.el('inpUnifiedTitle').value = 'Berkendara ke Masjid';
  h.el('inpUnifiedFixedTime').value = '11:20';
  h.el('inpUnifiedWindowMins').value = '25';
  h.click('saveUnifiedBlockBtn');

  const comm = h.getState().customRoutines.find((r) => r.title === 'Berkendara ke Masjid');
  assert.ok(comm);
  assert.strictEqual(comm.isCommute, true);
  assert.strictEqual(comm.isFlexible, false);
  assert.strictEqual(comm.includeHifzTarget, false);
  assert.strictEqual(comm.conflictPolicy, 'strict');

  h.click('openUnifiedBlockEditorBtn');
  const dayBtns = h.document.querySelectorAll('.ucday-opt');
  dayBtns.forEach((b) => b.click());
  assert.strictEqual(dayBtns.filter((b) => b.classList.contains('selected')).length, 1);

  h.setInput('selUnifiedAnchor', 'prayer');
  h.el('inpUnifiedTitle').value = 'Rutinitas Clamped Max';
  h.el('inpUnifiedPrayerOffset').value = '999';
  h.el('inpUnifiedWindowMins').value = '999';
  h.el('inpUnifiedTimerMins').value = '999';
  h.click('saveUnifiedBlockBtn');
  const clampedMax = h.getState().customRoutines.find((r) => r.title === 'Rutinitas Clamped Max');
  assert.strictEqual(clampedMax.anchor.offsetMins, 240);
  assert.strictEqual(clampedMax.windowMins, 480);
  assert.strictEqual(clampedMax.durationMins, 480);

  h.click('openUnifiedBlockEditorBtn');
  h.setInput('selUnifiedAnchor', 'after_block');
  h.el('inpUnifiedTitle').value = 'Setelah Hifz 0 Menit';
  h.el('inpUnifiedBlockOffset').value = '0';
  h.el('inpUnifiedWindowMins').value = '1';
  h.el('inpUnifiedTimerMins').value = '0';
  h.click('saveUnifiedBlockBtn');
  const zeroOff = h.getState().customRoutines.find((r) => r.title === 'Setelah Hifz 0 Menit');
  assert.strictEqual(zeroOff.anchor.offsetMins, 0);
  assert.strictEqual(zeroOff.windowMins, 5);
  assert.strictEqual(zeroOff.durationMins, 5);
});

test('21. Auto-flush input, partisi 604 hal, 100k fuzz sanitizer/normalizer, 100k parsePriorJuzList & 100k round-trip waktu', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.engine.setState({ sabaqMode: 'one_page', memorizedUnits: [tFullPages(h, 1, 24)] });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  h.click('priorJuzDropdownBtn');
  h.click('priorJuzCheckbox_29');
  h.click('priorJuzCheckbox_30');
  h.el('inpSabaqPage').value = '48';
  h.el('inpSabaqPage').focus();
  h.window.dispatchEvent({ type: 'pagehide' });
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [29, 30]);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 48);

  h.click('priorJuzClearAllBtn');
  h.click('priorJuzDropdownBtn');
  h.el('settingsPhaseDayInput').value = '2';
  h.el('settingsPhaseDayInput').focus();
  h.document.visibilityState = 'hidden';
  h.document.dispatchEvent({ type: 'visibilitychange' });
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  assert.strictEqual(h.getState().phaseDay, 2);

  h.setInput('selSabaqMode', 'multi_page');
  h.el('inpSabaqPagesPerDay').value = '4';
  h.el('inpSabaqPagesPerDay').focus();
  h.window.dispatchEvent({ type: 'beforeunload' });
  assert.strictEqual(h.getState().pagesPerDay, 4);

  h.setInput('selSabaqMode', 'ayah');
  h.el('inpSabaqStartAyah').value = '5';
  h.el('inpSabaqStartAyah').focus();
  h.el('inpSabaqAyahsPerDay').value = '12';
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).startAyah, 5);
  assert.strictEqual(h.getState().ayahsPerDay, 12);
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqApproxPage', '50');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).surahNum, 3);

  let prevPg = 1;
  let totalAyahs = 0;
  const perPageCounts = new Array(605).fill(0);
  for (const s of h.sandbox.SURAHS_114) {
    assert.strictEqual(h.sandbox.estimatePageForSurahAyah(s.n, 1), s.page);
    for (let a = 1; a <= s.ayahs; a += 1) {
      const pg = h.sandbox.estimatePageForSurahAyah(s.n, a);
      assert.ok(pg >= prevPg && pg <= 604);
      prevPg = pg;
      perPageCounts[pg] += 1;
      totalAyahs += 1;
    }
  }
  assert.strictEqual(totalAyahs, 6236);
  for (let pg = 1; pg <= 604; pg += 1) {
    assert.ok(perPageCounts[pg] >= 1, `Halaman ${pg} kosong`);
    assert.strictEqual(h.ctx.getAyahsOnPage(pg).length, perPageCounts[pg], `Partisi getAyahsOnPage halaman ${pg} tidak cocok`);
  }

  let sSeed = 0xCAFE1234;
  const sRand = () => { sSeed = (sSeed * 1664525 + 1013904223) >>> 0; return sSeed; };
  const modes = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah', 'invalid', null];
  const vals = [-5, 0, 1, 23, 141, 604, 999, NaN, 'abc', null];
  for (let k = 0; k < 100000; k += 1) {
    const cfg = h.ctx.normalizeTargetConfig({
      sabaqMode: modes[sRand() % modes.length],
      pagesPerDay: vals[sRand() % vals.length],
      ayahsPerDay: vals[sRand() % vals.length],
      targetJuz: vals[sRand() % vals.length],
      startPage: vals[sRand() % vals.length],
      endPage: vals[sRand() % vals.length],
      startSurah: vals[sRand() % vals.length],
      startAyah: vals[sRand() % vals.length],
      endSurah: vals[sRand() % vals.length],
      endAyah: vals[sRand() % vals.length]
    });
    const norm = h.ctx.deriveActiveFrontier({ ...cfg, hifzEnabled: true, memorizedUnits: [] });
    assert.ok(norm.targetRange.startPage >= 1 && norm.targetRange.startPage <= 604);
    assert.ok(norm.targetRange.endPage >= norm.targetRange.startPage && norm.targetRange.endPage <= 604);
    assert.ok(norm.currentPage >= norm.targetRange.startPage && norm.currentPage <= norm.targetRange.endPage);
    assert.ok(norm.surahNum >= 1 && norm.surahNum <= 114);
    assert.ok(norm.pagesPerDay >= 1 && norm.pagesPerDay <= 20);
    assert.ok(norm.ayahsPerDay >= 1 && norm.ayahsPerDay <= 150);
  }


  let tChecks = 0;
  for (let round = 0; round < 69; round += 1) {
    for (let m = 0; m < 1440; m += 1) {
      const hhmm = h.ctx.minutesToHHMM(m);
      assert.strictEqual(h.ctx.toMinutes(hhmm), m);
      tChecks += 1;
    }
  }
  for (let m = 0; m < 640; m += 1) {
    assert.strictEqual(h.ctx.toMinutes(h.ctx.minutesToHHMM(m).replace(':', '.')), m);
    tChecks += 1;
  }
  assert.strictEqual(tChecks, 100000);

  let pSeed = 0xCAFE1234;
  const pRand = () => { pSeed = (pSeed * 1664525 + 1013904223) >>> 0; return pSeed; };
  const tokens = ['1', '30', '29-30', '0', '31', '-5', 'abc', ';', ',', '15-18', '28..30', ''];
  for (let k = 0; k < 100000; k += 1) {
    const raw = `${tokens[pRand() % tokens.length]} ${tokens[pRand() % tokens.length]} ${tokens[pRand() % tokens.length]}`;
    const parsed = h.ctx.parsePriorJuzList(raw);
    assert.ok(Array.isArray(parsed) && parsed.length <= 30);
    for (let i = 0; i < parsed.length; i += 1) {
      assert.ok(Number.isInteger(parsed[i]) && parsed[i] >= 1 && parsed[i] <= 30);
      if (i > 0) assert.ok(parsed[i] > parsed[i - 1]);
    }
  }
});

// ===========================================================================
// BAGIAN II: REGRESI EKSPLISIT, TARGET JUZ, QURAN READER & FUZZER MULTI-HARI (22 - 30)
// ===========================================================================

test('22. [REGRESI] Clamping Khatam Hal. 604 & Target Juz pada 5 mode Sabaq + ambang >141 halaman', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T21:20:00+07:00' });
  const modeSeeds = [
    { mode: 'multi_page', pagesPerDay: 4, units: [tFullPages(h, 1, 601)] },
    { mode: 'one_page', units: [tFullPages(h, 1, 603)] },
    { mode: 'half_page', units: [tFullPages(h, 1, 603), tLineUnit(h, 604, 1, 604, 8, 'manzil', 7, 'half_page')] },
    { mode: 'quarter_page', units: [tFullPages(h, 1, 603), tLineUnit(h, 604, 1, 604, 12, 'manzil', 7, 'quarter_page')] },
    { mode: 'ayah', ayahsPerDay: 10, units: [tAyahUnit(h, 1, 1, 113, 5)] }
  ];
  for (const seed of modeSeeds) {
    h.setNow('2026-11-16T21:20:00+07:00');
    h.engine.resetState({
      schemaVersion: 10,
      completedDate: '2026-11-16',
      phaseDay: 10,
      sabaqMode: seed.mode,
      pagesPerDay: seed.pagesPerDay || 1,
      ayahsPerDay: seed.ayahsPerDay || 10,
      manzilDawnPassedToday: true,
      sabqiDawnPassedToday: true,
      memorizedUnits: seed.units
    });
    h.click('gatePassBtn');
    const f = h.ctx.deriveActiveFrontier(h.getState());
    assert.strictEqual(f.sabaqCompleted, true);
    assert.strictEqual(f.targetCompleted, false);
    if (seed.mode !== 'ayah') {
      assert.strictEqual(f.currentPage, 604);
      assert.strictEqual(h.ctx.describeCurrentSabaqUnit(f).nextFrontier().currentPage, 604);
    } else {
      assert.strictEqual(f.surahNum, 114);
    }
  }

  const hTj = createHifzHarness({ fixedNowIso: '2026-11-16T21:20:00+07:00' });
  hTj.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(hTj, 1),
    manzilDawnPassedToday: true,
    sabqiDawnPassedToday: true,
    memorizedUnits: [tFullPages(hTj, 1, 20)]
  });
  hTj.click('gatePassBtn');
  const fTj = hTj.ctx.deriveActiveFrontier(hTj.getState());
  assert.strictEqual(fTj.targetCompleted, true);
  assert.strictEqual(fTj.sabaqCompleted, false);
  assert.strictEqual(hTj.getState().hifzPhase, 'low');
});

test('23. [REGRESI] Penjaga kebocoran halaman parsial ke Manzil, eviksi gatePassBtn & konservasi baris/ayat', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  const partialUnits = [
    tFullPages(h, 1, 23, 'manzil', 7),
    tLineUnit(h, 24, 1, 24, 4, 'sabqi', 2, 'quarter_page'),
    tLineUnit(h, 24, 5, 24, 8, 'sabqi', 1, 'quarter_page'),
    tLineUnit(h, 24, 9, 24, 12, 'sabqi', 0, 'quarter_page')
  ];
  assert.strictEqual(h.ctx.getMaxGraduatedNewPage(partialUnits), 23);
  assert.strictEqual(h.ctx.getPartialPageSpan(partialUnits), null);

  const agedUnits = [
    tFullPages(h, 1, 23, 'manzil', 7),
    tLineUnit(h, 24, 1, 24, 12, 'manzil', 7, 'quarter_page'),
    ...[25, 26, 27, 28, 29, 30, 31].map((pg, idx) => tFullPages(h, pg, pg, 'sabqi', 6 - idx))
  ];
  const span = h.ctx.getPartialPageSpan(agedUnits);
  assert.ok(span && span.page === 24 && span.label === 'Baris 1–12');
  assert.strictEqual(h.ctx.getMaxGraduatedNewPage(agedUnits), 23);

  const hGate = createHifzHarness({ fixedNowIso: '2026-11-16T21:20:00+07:00' });
  hGate.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'quarter_page',
    sundayNewSabaq: true,
    memorizedUnits: [tFullPages(hGate, 1, 23, 'manzil', 7)]
  });
  for (let d = 0; d < 3; d += 1) {
    hGate.setNow(`2026-11-${16 + d}T21:20:00+07:00`);
    passManzilAndSabqiForTest(hGate);
    hGate.click('gatePassBtn');
  }
  // Lanjutkan 7 hari Sabaq pada halaman 25–31 (dengan menjaga 24 slot 3 belum disentuh)
  hGate.engine.setState({
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    memorizedUnits: [
      tFullPages(hGate, 1, 23, 'manzil', 7),
      tLineUnit(hGate, 24, 1, 24, 4, 'sabqi', 2, 'quarter_page'),
      tLineUnit(hGate, 24, 5, 24, 8, 'sabqi', 1, 'quarter_page'),
      tLineUnit(hGate, 24, 9, 24, 12, 'sabqi', 0, 'quarter_page')
    ]
  });
  // Simulasikan 7 hari gatePassBtn pada 25..31 dengan memajukan Sabqi 24 melalui 7 hari
  let simUnits = hGate.getState().memorizedUnits;
  for (let d = 0; d < 7; d += 1) {
    hGate.setNow(`2026-11-${19 + d}T21:20:00+07:00`);
    simUnits = hGate.ctx.insertMemorizedUnit(hGate.ctx.graduateAgedSabqiUnits(simUnits), tFullPages(hGate, 25 + d, 25 + d, 'sabqi', 0));
  }
  hGate.engine.setState({ memorizedUnits: simUnits });
  const evSpan = hGate.ctx.getPartialPageSpan(hGate.getState());
  assert.ok(evSpan && evSpan.page === 24 && evSpan.label === 'Baris 1–12');
  assert.strictEqual(hGate.ctx.getMaxGraduatedNewPage(hGate.getState()), 23);

  // Selesaikan slot terakhir halaman 24 (Baris 13–15) dan luluskan 7 hari hingga masuk Manzil -> halaman 24 menjadi penuh
  let finalUnits = hGate.ctx.insertMemorizedUnit(hGate.getState().memorizedUnits, tLineUnit(hGate, 24, 13, 24, 15, 'sabqi', 0, 'quarter_page'));
  for (let d = 0; d < 7; d += 1) {
    finalUnits = hGate.ctx.graduateAgedSabqiUnits(finalUnits);
  }
  hGate.engine.setState({ memorizedUnits: finalUnits });
  assert.strictEqual(hGate.ctx.getPartialPageSpan(hGate.getState()), null);
  assert.ok(hGate.ctx.getGraduatedFullPages(hGate.getState()).includes(24));
});

test('24. [REGRESI] Siklus penuh Langkah 0->1->2, freeze inline, pelestarian rentang 90m & undo LIFO', () => {
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 2,
        primarySubStep: 0,
        sabaqFrozen: false
      }
    }
  });
  h.click('primaryActionBtn');
  assert.ok(h.getState().blockTimers.primary_hifz_window);
  h.click('resetTimerBtn');
  assert.strictEqual(h.getState().blockTimers.primary_hifz_window, undefined);

  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI MANZIL >');
  h.click('dawnStepPassBtn');
  h.advanceMs(1800000);
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI SABQI >');
  h.click('dawnStepPassBtn');
  h.advanceMs(1800000);
  h.click('primaryActionBtn');
  const winStart = h.getState().blockTimers.primary_hifz_window.startedAtMs;

  h.click('resetTimerBtn');
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_2, undefined);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_window.startedAtMs, winStart);

  h.click('primaryActionBtn');
  const s2Start = h.getState().blockTimers.primary_hifz_step_2.startedAtMs;
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.getState().primarySubStep, 1);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_2, undefined);

  h.click('undoBtn');
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.getState().primarySubStep, 2);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_2.startedAtMs, s2Start);
});

test('25. [REGRESI] Batas keras Evaluasi 21:15 pada keterlambatan ekstrem & preemption blok ketat atas flex/Hifz', () => {
  const startMs = new Date('2026-11-16T18:50:00+07:00').getTime();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T19:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        completedBlocksToday: ['primary_hifz'],
        blockTimers: { running_flex: { startedAtMs: startMs, durSecs: 3600 } },
        customRoutines: [
          { id: 'running_flex', title: 'Flex Jalan', anchor: { type: 'fixed', time: '18:50' }, windowMins: 60, durationMins: 60, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'strict_hit', title: 'Kuliah Ketat', anchor: { type: 'fixed', time: '19:00' }, windowMins: 45, durationMins: 45, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'late_flex', title: 'Sore', anchor: { type: 'fixed', time: '14:00' }, windowMins: 60, durationMins: 60, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
        ]
      }
    }
  });
  const preemptSel = h.engine.getSelection(h.now());
  assert.strictEqual(preemptSel.block.id, 'strict_hit');
  assert.strictEqual(preemptSel.preemptedFlex, true);

  h.setNow('2026-11-16T21:05:00+07:00');
  const schedLate = h.engine.getSchedule(h.now());
  assert.strictEqual(schedLate.compressionRatio, 0.25);
  assert.strictEqual(schedLate.trimmedPct, 75);
  assert.ok(schedLate.deferredBlocks.length >= 1);
  for (const b of schedLate.blocks.filter((x) => x.id !== 'presleep_gate' && x.id !== 'sleep_block')) {
    assert.ok(b.endMins <= 21 * 60 + 15);
  }
});

test('26. [REGRESI] Hitung mundur tidur lintas tengah malam, batas bangun dinamis mengikuti Subuh & rollover ganti hari', () => {
  for (const [subuhStr, off, expectedMins] of [['03:20', 10, 230], ['03:50', 10, 260], ['04:11', 15, 281], ['04:45', 15, 315]]) {
    const h = createHifzHarness({
      fixedNowIso: '2026-11-16T23:30:00+07:00',
      initialStorage: {
        [STORAGE_KEY]: {
          schemaVersion: 10,
          completedDate: '2026-11-16',
          completedBlocksToday: ['primary_hifz'],
          gateResultToday: null,
          sabaqFrozen: true,
          prayerSource: 'manual',
          manualPrayerTimes: { subuh: subuhStr, dzuhur: '11:45', ashar: '15:05', maghrib: '17:50', isya: '19:00' },
          subuhOffsetMins: off
        }
      }
    });
    const nightSel = h.engine.getSelection(h.now());
    assert.strictEqual(nightSel.block.id, 'sleep_block');
    assert.strictEqual(nightSel.block.end, subuhStr);
    assert.strictEqual(nightSel.targetSecs, expectedMins * 60);

    if (subuhStr === '04:11') {
      // Pada 04:11 tepat (Subuh) dengan offset 15m -> bangun dulu (UPCOMING menuju Hifz 04:26), bukan langsung mulai Hifz
      h.setNow('2026-11-17T04:11:00+07:00');
      const fajrSel = h.engine.getSelection(h.now());
      assert.strictEqual(fajrSel.block.id, 'primary_hifz');
      assert.strictEqual(fajrSel.status, 'UPCOMING');
      assert.strictEqual(fajrSel.block.start, '04:26');
      assert.strictEqual(fajrSel.targetSecs, 15 * 60);
    }

    h.setNow('2026-11-18T05:05:00+07:00');
    const st = h.getState();
    assert.strictEqual(st.completedDate, '2026-11-18');
    assert.strictEqual(st.gateResultToday, 'unlogged_prev');
    assert.strictEqual(st.sabaqFrozen, false);
    assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'primary_hifz');
  }
});

test('27. [REGRESI] Deduplikasi alarm lintas tick & reload, resume AudioContext & auto-commit input terfokus', () => {
  const startMs = new Date('2026-11-16T08:00:00+07:00').getTime();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T08:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 2,
        timerAlarmEnabled: true,
        blockTimers: { custom_bg_timer: { startedAtMs: startMs, durSecs: 1200 } }
      }
    }
  });
  assert.strictEqual(h.getChimeCount(), 1);
  assert.strictEqual(h.getState().blockTimers.custom_bg_timer.alarmFired, true);
  h.tick();
  h.tick();
  assert.strictEqual(h.getChimeCount(), 1);
  const hReload = h.reload();
  assert.strictEqual(hReload.getChimeCount(), 0);

  h.setAudioState('suspended');
  h.click('testTimerAlarmBtn');
  assert.strictEqual(h.getResumeCalls(), 1);

  h.engine.setState({ phaseDay: 1, priorJuzList: [30], sabaqMode: 'one_page', memorizedUnits: [tFullPages(h, 1, 2), ...[3, 4, 5, 6, 7, 8, 9].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))] });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  const dayInp = h.el('settingsPhaseDayInput');
  assert.strictEqual(dayInp.value, '1');
  dayInp.focus();
  dayInp.value = '2';
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().phaseDay, 2);
});

function buildSyntheticQuranMushafJson() {
  const hTmp = createHifzHarness();
  const arabicDigits = (v) => String(v).replace(/\d/gu, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
  const pages = [];
  for (let pg = 1; pg <= 604; pg += 1) {
    const pageAyahs = hTmp.ctx.getAyahsOnPage(pg);
    if (pg === 23) {
      // Halaman 23 (2:146..2:153, 8 ayat) membelah 2:150 tepat di antara Baris 8 dan Baris 9
      const lines23 = [
        { n: 1, t: 'ayah', c: 0, w: [[2, 146, 'كَلِمَة'], [2, 146, 'أ'], [2, 146, arabicDigits(146)]] },
        { n: 2, t: 'ayah', c: 0, w: [[2, 147, 'كَلِمَة'], [2, 147, 'ب'], [2, 147, arabicDigits(147)]] },
        { n: 3, t: 'ayah', c: 0, w: [[2, 148, 'كَلِمَة'], [2, 148, 'ج']] },
        { n: 4, t: 'ayah', c: 0, w: [[2, 148, 'كَلِمَة'], [2, 148, arabicDigits(148)]] },
        { n: 5, t: 'ayah', c: 0, w: [[2, 149, 'كَلِمَة'], [2, 149, 'د']] },
        { n: 6, t: 'ayah', c: 0, w: [[2, 149, 'كَلِمَة'], [2, 149, 'ه']] },
        { n: 7, t: 'ayah', c: 0, w: [[2, 149, 'كَلِمَة'], [2, 149, arabicDigits(149)]] },
        { n: 8, t: 'ayah', c: 0, w: [[2, 150, 'وَمِنۡ'], [2, 150, 'حَيۡثُ']] },
        { n: 9, t: 'ayah', c: 0, w: [[2, 150, 'خَرَجۡتَ'], [2, 150, arabicDigits(150)]] },
        { n: 10, t: 'ayah', c: 0, w: [[2, 151, 'كَلِمَة'], [2, 151, 'و']] },
        { n: 11, t: 'ayah', c: 0, w: [[2, 151, 'كَلِمَة'], [2, 151, arabicDigits(151)]] },
        { n: 12, t: 'ayah', c: 0, w: [[2, 152, 'كَلِمَة'], [2, 152, 'ز']] },
        { n: 13, t: 'ayah', c: 0, w: [[2, 152, 'كَلِمَة'], [2, 152, arabicDigits(152)]] },
        { n: 14, t: 'ayah', c: 0, w: [[2, 153, 'كَلِمَة'], [2, 153, 'ح']] },
        { n: 15, t: 'ayah', c: 0, w: [[2, 153, 'كَلِمَة'], [2, 153, arabicDigits(153)]] }
      ];
      pages.push(lines23);
      continue;
    }

    const totalTarget = pg <= 2 ? 8 : 15;
    const blocks = [];
    pageAyahs.forEach(({ s, a }) => {
      let blk = blocks[blocks.length - 1];
      if (!blk || blk.surah !== s) {
        const headers = [];
        if (a === 1) {
          headers.push({ t: 'surah_name', c: 1, s });
          if (s > 1 && s !== 9) headers.push({ t: 'basmallah', c: 1, s });
        }
        blk = { surah: s, headers, ayahs: [] };
        blocks.push(blk);
      }
      blk.ayahs.push({ s, a });
    });

    const headerTotal = blocks.reduce((sum, b) => sum + b.headers.length, 0);
    const ayahSlots = Math.max(blocks.length, totalTarget - headerTotal);
    const slotCounts = blocks.map(() => 1);
    let remSlots = ayahSlots - blocks.length;
    const totalAyahsOnPg = Math.max(1, pageAyahs.length);
    for (let i = 0; i < blocks.length && remSlots > 0; i += 1) {
      const share = i === blocks.length - 1
        ? remSlots
        : Math.min(remSlots, Math.floor((blocks[i].ayahs.length / totalAyahsOnPg) * (ayahSlots - blocks.length)));
      slotCounts[i] += share;
      remSlots -= share;
    }

    const pageLines = [];
    let lineNo = 1;
    blocks.forEach((blk, bIdx) => {
      blk.headers.forEach((hdr) => {
        pageLines.push({ n: lineNo++, ...hdr });
      });
      const nLines = slotCounts[bIdx];
      const wordsPerAyah = Math.max(2, Math.ceil((nLines + 1) / blk.ayahs.length));
      const wordPool = [];
      blk.ayahs.forEach(({ s, a }) => {
        for (let wi = 1; wi < wordsPerAyah; wi += 1) wordPool.push([s, a, `كلمة${wi}`]);
        wordPool.push([s, a, arabicDigits(a)]);
      });
      let cursor = 0;
      for (let li = 0; li < nLines; li += 1) {
        const remLines = nLines - li;
        const take = Math.ceil((wordPool.length - cursor) / remLines);
        const slice = wordPool.slice(cursor, cursor + take);
        cursor += take;
        pageLines.push({
          n: lineNo++,
          t: 'ayah',
          c: pg <= 2 ? 1 : 0,
          w: slice
        });
      }
    });
    pages.push(pageLines);
  }
  return JSON.stringify({
    meta: { name: 'QCF V2 (1421H print)', script: 'KFGQPC Hafs', basmala: 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ' },
    pages
  });
}

test('28. Floating Pill Nav (6 tampilan), gestur swipe sheet, Pembaca Al-Quran offline & segmen pita visual aktivitas 04:30-22:00', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);
  const trackChildren = h.el('dayBlockTrack').children;
  assert.ok(trackChildren.some((el) => el.classList.contains('is-hifz')));
  assert.ok(trackChildren.some((el) => el.classList.contains('is-custom')));
  assert.ok(trackChildren.some((el) => el.classList.contains('is-gate')));
  assert.ok(trackChildren.some((el) => el.classList.contains('day-block-now-pin')));

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('openScheduleSheetBtn'), undefined);
  assert.strictEqual(h.el('sheetDragZone'), undefined);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);
  h.el('settingsOverlay').click();
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), false);
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.quran-ayah').length, 7);
  h.click('quranHeaderSearchBtn');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), false);
  h.el('quranJumpInput').value = '2,146';
  h.click('quranJumpBtn');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.match(h.el('quranHeaderPrimary').textContent, /Hal\. 23 · Al-Baqarah 2:146/);
  assert.match(h.el('quranLocationStatus').textContent, /Juz 2/);
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.quran-ayah').length, 8);
  h.click('quranHeaderSearchBtn');
  h.click('quranSearchCloseBtn');
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), true);
});

test('29. [AUDIT PROGRESI LANJUTAN & AUTO-ROLLOVER CARRIED-GATE] Cold-Boot 6 Kasus + Matriks 348 Skenario (prevGate x Fase x Maghrib x Subuh x Sabqi x Stop Pengaturan), Kasus Skipped-Maghrib & 10 Hari Gagal Parsial Beruntun', () => {
  // 1a. Verifikasi cold-boot loadState() -> rolloverIfNewDay() pada VM segar untuk 3 prevGate x 2 fase (6 harnesses)
  let coldBootChecks = 0;
  for (const prevGate of [null, 'unlogged_prev', 'failed_prev']) {
    for (const phase of ['low', 'high']) {
      const isHv = phase === 'high';
      const hCold = createHifzHarness({
        fixedNowIso: '2026-11-17T05:10:00+07:00',
        initialStorage: {
          [STORAGE_KEY]: {
            schemaVersion: 10,
            completedDate: '2026-11-16',
            completedBlocksToday: ['primary_hifz'],
            gateResultToday: prevGate,
            phaseDay: 1,
            sabaqMode: 'one_page',
            sundayNewSabaq: true,
            priorJuzList: isHv ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2],
            manzilCursor: { kind: isHv ? 'juz' : 'page', value: 1 },
            manzilDawnPassedToday: true,
            sabqiFailedToday: true,
            sabaqFrozen: true,
            sabaqFrozenForNextDay: false,
            memorizedUnits: [
              { kind: 'line', startLineIdx: 1, endLineIdx: isHv ? 2385 : 600, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
              { kind: 'line', startLineIdx: isHv ? 2386 : 601, endLineIdx: isHv ? 2400 : 615, status: 'sabqi', sabqiPasses: 6, unitMode: 'one_page' }
            ],
            customRoutines: []
          }
        }
      });
      const stCold = hCold.getState();
      assert.strictEqual(stCold.completedDate, '2026-11-17');
      assert.strictEqual(stCold.gateResultToday, null);
      assert.strictEqual(stCold.phaseDay, 2);
      assert.strictEqual(stCold.manzilCursor.value, isHv ? 2 : 11);
      assert.strictEqual(hCold.ctx.getSabqiUnits(stCold).length, 1);
      assert.strictEqual(stCold.sabaqFrozen, false);
      coldBootChecks += 1;
    }
  }
  assert.strictEqual(coldBootChecks, 6);

  // 1b. Matriks 174 kombinasi hari terhenti x 2 jalur (Jalur A: ketuk TANDAI SELESAI 21:15 vs Jalur B: langsung rollover keesokan hari) = 348 skenario.
  // [FIX-TEST59-VM-HEAP] Gunakan 1 harness bersama via setNow + resetState alih-alih 348 vm.createContext() berurutan,
  // karena masing-masing vm.createContext + compiledAppScript menahan ~11 MB di V8 Old Space (351x -> ~3.87 GB OOM).
  // Urutan wajib: setNow('2026-11-16') HARUS dipanggil sebelum resetState({ completedDate: '2026-11-16' }) agar render() tidak langsung rollover.
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });
  let matrixScenarios = 0;
  for (const prevGate of [null, 'unlogged_prev', 'failed_prev']) {
    for (const phase of ['low', 'high']) {
      for (const magOn of [false, true]) {
        const mManOpts = magOn ? ['pass', 'fail', 'skip'] : ['none'];
        for (const dMan of ['pass', 'fail']) {
          for (const dSab of ['pass', 'fail']) {
            for (const mMan of mManOpts) {
              for (const manualStop of [false, true]) {
                const isStopped = dMan === 'fail' || dSab === 'fail' || mMan === 'fail' || manualStop;
                if (!isStopped) continue;

                const isHv = phase === 'high';
                const runSinglePath = (useAutoRollover) => {
                  h.setNow('2026-11-16T05:10:00+07:00');
                  h.engine.resetState({
                    schemaVersion: 10,
                    completedDate: '2026-11-16',
                    gateResultToday: prevGate,
                    phaseDay: 1,
                    sabaqMode: 'one_page',
                    sundayNewSabaq: true,
                    priorJuzList: isHv ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2],
                    lvMaghribEnabled: !isHv && magOn,
                    lvPace: (!isHv && magOn) ? 20 : 10,
                    HighVolumeJuzPerDay: (isHv && magOn) ? 2 : 1,
                    HighVolumeMaghribOn: isHv && magOn,
                    manzilCursor: { kind: isHv ? 'juz' : 'page', value: 1 },
                    memorizedUnits: [
                      tFullPages(h, 1, isHv ? 160 : 41),
                      tFullPages(h, isHv ? 161 : 42, isHv ? 161 : 42, 'sabqi', 6)
                    ],
                    customRoutines: []
                  });

                  if (manualStop) {
                    h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
                    h.click('sabaqFreezeToggleBtn');
                    h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
                  }

                  h.click('primaryActionBtn');
                  h.click(dMan === 'pass' ? 'dawnStepPassBtn' : 'dawnStepRepeatBtn');
                  h.click('primaryActionBtn');
                  h.click(dSab === 'pass' ? 'dawnStepPassBtn' : 'dawnStepRepeatBtn');
                  if (!manualStop && dMan === 'pass' && dSab === 'pass') {
                    h.click('primaryActionBtn');
                    h.click('primaryActionBtn');
                  }

                  if (magOn && mMan !== 'skip') {
                    h.setNow('2026-11-16T18:35:00+07:00');
                    h.click('primaryActionBtn');
                    h.click(mMan === 'pass' ? 'dawnStepPassBtn' : 'dawnStepRepeatBtn');
                  }

                  if (!useAutoRollover) {
                    h.setNow('2026-11-16T21:20:00+07:00');
                    assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
                    assert.strictEqual(h.el('primaryActionBtn').textContent, 'TANDAI SELESAI');
                    h.click('primaryActionBtn');
                  }
                  h.setNow('2026-11-17T05:10:00+07:00');
                  return JSON.parse(JSON.stringify(h.getState()));
                };

                const stGate = runSinglePath(false);
                const stAuto = runSinglePath(true);

                const expManAdv = (dMan === 'pass') && (mMan === 'none' || mMan === 'pass');
                const expSabAged = dSab === 'pass';
                const startPage = isHv ? 162 : 43;

                assert.strictEqual(stGate.phaseDay, stAuto.phaseDay);
                assert.deepStrictEqual(stGate.manzilCursor, stAuto.manzilCursor);
                assert.deepStrictEqual(stGate.memorizedUnits, stAuto.memorizedUnits);
                assert.strictEqual(stGate.gateResultToday, null);
                assert.strictEqual(stAuto.gateResultToday, null);
                assert.strictEqual(stGate.sabaqFrozen, manualStop);
                assert.strictEqual(stAuto.sabaqFrozen, manualStop);

                assert.strictEqual(stAuto.phaseDay, expManAdv ? 2 : 1);
                assert.strictEqual(stAuto.manzilCursor.value, isHv ? (expManAdv ? (magOn ? 3 : 2) : 1) : (expManAdv ? (magOn ? 21 : 11) : 1));
                assert.strictEqual(h.ctx.getSabqiUnits(stAuto).length, expSabAged ? 0 : 1);
                assert.strictEqual(h.ctx.deriveActiveFrontier(stAuto).currentPage, startPage);
                matrixScenarios += 2;
              }
            }
          }
        }
      }
    }
  }
  assert.strictEqual(matrixScenarios, 348);

  // 2. Kasus non-stopped skipped-Maghrib (Subuh lulus penuh termasuk Sabaq, Maghrib dilewati tanpa log, Pengaturan tidak stop):
  // Jalur B (tanpa ketuk 21:15) wajib menandai 'unlogged_prev' tanpa memajukan Manzil/Sabqi; Jalur A menahan Manzil tetapi menua Sabqi
  for (const useAuto of [false, true]) {
    const hSkip = createHifzHarness({
      fixedNowIso: '2026-11-16T05:10:00+07:00',
      initialStorage: {
        [STORAGE_KEY]: {
          schemaVersion: 10,
          completedDate: '2026-11-16',
          phaseDay: 1,
          sabaqMode: 'one_page',
          sundayNewSabaq: true,
          priorJuzList: [1, 2],
          lvMaghribEnabled: true,
          lvPace: 20,
          manzilCursor: { kind: 'page', value: 1 },
          memorizedUnits: [
            { kind: 'line', startLineIdx: 1, endLineIdx: 600, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
            { kind: 'line', startLineIdx: 601, endLineIdx: 615, status: 'sabqi', sabqiPasses: 6, unitMode: 'one_page' }
          ],
          customRoutines: []
        }
      }
    });
    hSkip.click('primaryActionBtn');
    hSkip.click('dawnStepPassBtn');
    hSkip.click('primaryActionBtn');
    hSkip.click('dawnStepPassBtn');
    hSkip.click('primaryActionBtn');
    hSkip.click('primaryActionBtn');
    if (!useAuto) {
      hSkip.setNow('2026-11-16T21:20:00+07:00');
      hSkip.click('primaryActionBtn');
    }
    hSkip.setNow('2026-11-17T05:10:00+07:00');
    const st = hSkip.getState();
    assert.strictEqual(st.manzilCursor.value, 1);
    assert.strictEqual(st.phaseDay, 1);
    assert.strictEqual(hSkip.ctx.deriveActiveFrontier(st).currentPage, 43);
    if (useAuto) {
      assert.strictEqual(st.gateResultToday, 'unlogged_prev');
      assert.strictEqual(hSkip.ctx.getSabqiUnits(st).length, 1);
    } else {
      assert.strictEqual(st.gateResultToday, null);
      assert.strictEqual(hSkip.ctx.getSabqiUnits(st).length, 0);
    }
  }

  const hSeq = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });
  hSeq.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    sabaqMode: 'quarter_page',
    sundayNewSabaq: true,
    priorJuzList: [],
    manzilCursor: { kind: 'page', value: 1 },
    memorizedUnits: [
      tFullPages(hSeq, 1, 12, 'manzil', 7),
      tFullPages(hSeq, 13, 13, 'sabqi', 5),
      tFullPages(hSeq, 14, 14, 'sabqi', 4)
    ],
    customRoutines: []
  });
  const day0Ms = new Date('2026-11-16T05:10:00+07:00').getTime();
  const plan = ['sabaq_pass', 'sabaq_fail', 'sabqi_fail_auto', 'sabaq_pass', 'manzil_fail_auto', 'sabaq_pass', 'sabaq_fail', 'sabaq_pass', 'sabaq_fail', 'sabaq_pass'];
  for (let i = 0; i < plan.length; i += 1) {
    const curMs = day0Ms + i * 86400000;
    hSeq.setNow(curMs);
    const act = plan[i];
    if (act === 'manzil_fail_auto') {
      hSeq.click('primaryActionBtn');
      hSeq.click('dawnStepRepeatBtn');
      hSeq.click('primaryActionBtn');
      hSeq.click('dawnStepPassBtn');
      continue;
    }
    if (act === 'sabqi_fail_auto') {
      hSeq.click('primaryActionBtn');
      hSeq.click('dawnStepPassBtn');
      hSeq.click('primaryActionBtn');
      hSeq.click('dawnStepRepeatBtn');
      continue;
    }
    hSeq.click('primaryActionBtn');
    hSeq.click('dawnStepPassBtn');
    hSeq.click('primaryActionBtn');
    hSeq.click('dawnStepPassBtn');
    hSeq.click('primaryActionBtn');
    hSeq.click('primaryActionBtn');
    hSeq.setNow(curMs + 16 * 3600000 + 10 * 60000);
    hSeq.click(act === 'sabaq_pass' ? 'gatePassBtn' : 'gateFailBtn');
  }
  hSeq.setNow(day0Ms + plan.length * 86400000);
  const finalSt = hSeq.getState();
  const finalFr = hSeq.ctx.deriveActiveFrontier(finalSt);
  const finalSabqi = hSeq.ctx.getSabqiUnits(finalSt);
  assert.strictEqual(finalFr.currentPage, 16);
  assert.strictEqual(finalFr.subSlot, 1);
  assert.strictEqual(finalSabqi.length, 4);
  assert.strictEqual(hSeq.ctx.getAllPartialPageSpans(finalSt).some((p) => p.page === 15 && p.label === 'Baris 1–4'), true);
  assert.ok(finalSabqi.every((x) => x.sabqiPasses >= 0 && x.sabqiPasses <= 6));
  const finalPool = hSeq.ctx.getLVManzilContext(hSeq.getState()).pool;
  assert.ok(finalPool.includes(13) && finalPool.includes(14));
  assert.strictEqual(finalPool.includes(15), false);

  let untouchedSabqiChecks = 0;
  for (const phase of ['low', 'high']) {
    for (const dMan of ['pass', 'fail']) {
      for (const magMode of ['none', 'pass', 'fail']) {
        const isHv = phase === 'high';
        const magOn = magMode !== 'none';
        h.setNow('2026-11-16T05:10:00+07:00');
        h.engine.resetState({
          schemaVersion: 10,
          completedDate: '2026-11-16',
          phaseDay: 1,
          sabaqMode: 'one_page',
          sundayNewSabaq: true,
          priorJuzList: isHv ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2],
          lvMaghribEnabled: !isHv && magOn,
          lvPace: (!isHv && magOn) ? 20 : 10,
          HighVolumeJuzPerDay: (isHv && magOn) ? 2 : 1,
          HighVolumeMaghribOn: isHv && magOn,
          manzilCursor: { kind: isHv ? 'juz' : 'page', value: 1 },
          memorizedUnits: [
            tFullPages(h, 1, isHv ? 160 : 41),
            tFullPages(h, isHv ? 161 : 42, isHv ? 161 : 42, 'sabqi', 6)
          ],
          customRoutines: []
        });
        h.click('primaryActionBtn');
        h.click(dMan === 'pass' ? 'dawnStepPassBtn' : 'dawnStepRepeatBtn');
        if (magOn) {
          h.setNow('2026-11-16T18:35:00+07:00');
          h.engine.setState(magMode === 'pass' ? { manzilMaghribPassedToday: true } : { manzilFailedToday: true, sabaqFrozen: true });
        }
        h.setNow('2026-11-16T21:40:00+07:00');
        assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'presleep_gate');
        assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
        const manzilAllPass = dMan === 'pass' && (magMode === 'none' || magMode === 'pass');
        assert.strictEqual(
          h.el('hifzPrescriptionText').textContent,
          manzilAllPass ? 'Manzil maju, sedangkan Sabqi diulang besok.' : 'Manzil dan Sabqi diulang besok.'
        );
        h.click('primaryActionBtn');
        const stU = h.getState();
        const sabU = h.ctx.getSabqiUnits(stU);
        assert.strictEqual(stU.phaseDay, manzilAllPass ? 2 : 1);
        assert.strictEqual(sabU.length, 1);
        assert.strictEqual(sabU[0].sabqiPasses, 6);
        assert.strictEqual(h.ctx.deriveActiveFrontier(stU).currentPage, isHv ? 162 : 43);
        untouchedSabqiChecks += 1;
      }
    }
  }
  assert.strictEqual(untouchedSabqiChecks, 12);
});


test('30. [REGRESI] Split Maghrib <7 Juz (non-kontigu + priorJuz), sf-grid Target Juz, rxStartFinish, non-inversi ayat & rollback freeze', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:15:00+07:00' });
  h.engine.setState({
    phaseDay: 1,
    priorJuzList: [30],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 92 },
    sabaqMode: 'quarter_page',
    memorizedUnits: [
      tFullPages(h, 1, 100),
      tLineUnit(h, 101, 1, 101, 4, 'sabqi', 1, 'quarter_page'),
      tLineUnit(h, 102, 1, 102, 4, 'sabqi', 0, 'quarter_page')
    ]
  });
  const rx = h.engine.getPrescription(h.now());
  assert.strictEqual(rx.phase, 'low');
  assert.strictEqual(rx.steps[0].spans.length, 2);
  assert.strictEqual(rx.steps[0].spans[0].startText, 'Hal. 92 Baris 1');
  // [FIX-SABQI-OVERLAP] Hal. 101 Baris 1-4 masih berstatus sabqi sehingga tidak ikut masuk ke Manzil
  assert.strictEqual(rx.steps[0].spans[0].finishText, 'Hal. 100 Baris 15');
  assert.strictEqual(rx.steps[0].spans[1].startText, 'Hal. 582 Baris 1');
  assert.strictEqual(rx.steps[0].spans[1].finishText, 'Hal. 582 Baris 15');
  assert.ok(rx.steps[0].cue.includes('Maghrib ·'));
  assert.strictEqual(rx.steps[1].spans.length, 2);
  assert.strictEqual(rx.steps[1].spans[0].startText, 'Hal. 101 Baris 1');
  assert.strictEqual(rx.steps[1].spans[0].finishText, 'Hal. 101 Baris 4');
  assert.strictEqual(rx.steps[1].spans[1].startText, 'Hal. 102 Baris 1');
  assert.strictEqual(rx.steps[1].spans[1].finishText, 'Hal. 102 Baris 4');

  h.engine.setState({
    priorJuzList: [],
    lvMaghribEnabled: false,
    primarySubStep: 2,
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    memorizedUnits: [
      tFullPages(h, 582, 582),
      ...h.ctx.buildBackfilledMemorizedUnits({ mode: 'one_page', targetRange: tRangeFromJuz(h, 30), currentPage: 590 }, 7)
    ]
  });
  h.engine.render();
  assert.strictEqual(h.el('subStepStartFinish').classList.contains('hidden'), false);
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 590 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 590 Baris 15');
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), false);
  assert.strictEqual(h.el('subStepNote').textContent, 'Target · Juz 30 (Hal. 582–604)');

  h.engine.setState({ completedBlocksToday: ['primary_hifz'] });
  h.setNow('2026-11-16T12:20:00+07:00');
  assert.strictEqual(h.el('hifzPrescriptionBox').classList.contains('hidden'), false);
  assert.strictEqual(h.el('rxStartFinish').classList.contains('hidden'), false);
  assert.strictEqual(h.el('hifzPrescriptionText').classList.contains('hidden'), true);
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 590 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 590 Baris 15');

  h.engine.setState({ sabaqFrozen: true });
  h.engine.render();
  assert.strictEqual(h.el('rxStartFinish').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').classList.contains('hidden'), false);

  for (let pg = 1; pg <= 604; pg += 1) {
    const onPg = h.ctx.getAyahsOnPage(pg);
    assert.ok(onPg.length >= 1);
    const first = onPg[0];
    const last = onPg[onPg.length - 1];
   const sB = h.ctx.extractSabqiUnitBound(tAyahUnit(h, first.s, first.a, first.s, first.a, 'sabqi', 0), true);
    const eB = h.ctx.extractSabqiUnitBound(tAyahUnit(h, last.s, last.a, last.s, last.a, 'sabqi', 0), false);
    const sLn = Number(sB.primary.match(/Baris (\d+)/)[1]);
    const eLn = Number(eB.primary.match(/Baris (\d+)/)[1]);
    assert.ok(sLn <= eLn, `Inversi baris pada halaman ${pg}: ${sLn} > ${eLn}`);
  }

  h.engine.setState({ sabaqFrozen: false, completedBlocksToday: [], primarySubStep: 1 });
  h.setNow('2026-11-16T05:15:00+07:00');
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  h.click('resetTodayBtn');
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.getState().sabqiFailedToday, false);

  h.setNow('2026-11-16T21:20:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  h.click('resetTodayBtn');
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.getState().sabaqFrozenForNextDay, false);
  assert.strictEqual(h.getState().sabaqManualFrozen, false);
});

test('31. [REGRESI BUG-03, BUG-04, BUG-05, BUG-18] Kontrol Range Hafalan, End Surah/Ayah, Mode Switch & Auto-Flush', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  h.el('inpSabaqRangeStart').focus();
  h.el('inpSabaqRangeStart').value = '10';
  h.window.dispatchEvent({ type: 'pagehide' });
  assert.strictEqual(h.getState().targetRange.startPage, 10);

  h.el('inpSabaqRangeEnd').focus();
  h.el('inpSabaqRangeEnd').value = '40';
  h.document.visibilityState = 'hidden';
  h.document.dispatchEvent({ type: 'visibilitychange' });
  assert.strictEqual(h.getState().targetRange.endPage, 40);
  h.document.visibilityState = 'visible';

  h.setInput('selSabaqMode', 'ayah');
  h.el('inpSabaqEndAyah').focus();
  h.el('inpSabaqEndAyah').value = '150';
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().targetRange.endAyah, 150);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.el('inpSabaqEndAyah').focus();
  h.el('inpSabaqEndAyah').value = '4';
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().targetRange.endAyah, 150);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 1, 604),
    memorizedUnits: [tFullPages(h, 1, 99)]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeEnd', '50');
  const fClamped = h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(fClamped.currentPage, 50);
  assert.strictEqual(fClamped.surahNum, 3);
  assert.strictEqual(fClamped.startAyah, 1);
  assert.strictEqual(fClamped.subSlot, 0);

  h.engine.setState({
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 1, 50),
    memorizedUnits: [
      tFullPages(h, 1, 27),
      tFullPages(h, 28, 28, 'sabqi', 1),
      tFullPages(h, 29, 29, 'sabqi', 0)
    ]
  });
  h.setInput('inpSabaqRangeEnd', '100');
  assert.strictEqual(h.getState().targetRange.endPage, 100);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 2);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    targetRange: tCustomRange(h, 1, 604),
    memorizedUnits: [tAyahUnit(h, 1, 1, 2, 49)]
  });
  h.engine.syncSettingsDrawerUI();
  h.setInput('selSabaqEndSurah', '2');
  assert.strictEqual(h.getState().targetRange.endSurah, 2);
  assert.strictEqual(h.getState().targetRange.endAyah, 286);

  h.setInput('inpSabaqStartAyah', '100');
  h.setInput('inpSabaqEndAyah', '50');
  assert.strictEqual(h.getState().targetRange.endAyah, 286);
  assert.match(h.el('drawerFeedback').textContent, /AYAT AKHIR HARUS SETELAH/);

  h.setInput('selSabaqTargetJuz', '30');
  h.setInput('selSabaqMode', 'ayah');
  h.setInput('selSabaqSurah', '80');
  const fSur80 = h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(fSur80.targetRange.targetJuz, 30);
  assert.strictEqual(fSur80.targetRange.startPage, 582);
  assert.strictEqual(fSur80.targetRange.startSurah, 78);
  assert.strictEqual(fSur80.surahNum, 80);
  assert.strictEqual(fSur80.currentPage, 585);

  const p4a = h.ctx.computeModeSwitchFrontier({ hifzEnabled: true, sabaqMode: 'one_page', targetRange: tRangeFromJuz(h, 1), memorizedUnits: [tFullPages(h, 1, 21)] }, 'half_page');
  assert.strictEqual(p4a.targetCompleted, true);
  assert.strictEqual(p4a.currentPage, 21);

  const p4b = h.ctx.computeModeSwitchFrontier({ hifzEnabled: true, sabaqMode: 'one_page', targetRange: tRangeFromJuz(h, 30), memorizedUnits: [tFullPages(h, 582, 589)] }, 'ayah');
  assert.strictEqual(p4b.surahNum, 84);
  assert.strictEqual(p4b.startAyah, 25);

  const p4c = h.ctx.computeModeSwitchFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: tCustomRange(h, 1, 604), memorizedUnits: [tAyahUnit(h, 1, 1, 17, 111)] }, 'one_page');
  assert.strictEqual(p4c.currentPage, 293);

  h.engine.setState({ sabaqMode: 'ayah', targetRange: tCustomRange(h, 1, 604), memorizedUnits: [tAyahUnit(h, 1, 1, 114, 6)] });
  h.setInput('inpSabaqApproxPage', '604');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).targetCompleted, false);

  h.engine.setState({ sabaqMode: 'one_page', targetRange: tRangeFromJuz(h, 1), memorizedUnits: [tFullPages(h, 1, 21)] });
  h.setInput('inpSabaqRangeEnd', '41');
  const fExp1 = h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(fExp1.currentPage, 22);
  assert.strictEqual(fExp1.targetCompleted, false);

  h.engine.setState({
    sabaqMode: 'ayah',
    targetRange: { targetJuz: 0, startPage: 1, endPage: 21, startSurah: 1, startAyah: 1, endSurah: 2, endAyah: 141 },
    memorizedUnits: [tAyahUnit(h, 1, 1, 2, 141)]
  });
  h.setInput('inpSabaqEndAyah', '252');
  const fExp2 = h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(fExp2.surahNum, 2);
  assert.strictEqual(fExp2.startAyah, 142);
  assert.strictEqual(fExp2.targetCompleted, false);

  h.engine.setState({ sabaqMode: 'quarter_page', targetRange: tCustomRange(h, 1, 604), memorizedUnits: [tFullPages(h, 1, 19), tLineUnit(h, 20, 1, 20, 8, 'manzil', 7, 'half_page')] });
  h.setInput('inpSabaqPage', '25');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 0);
  const fKahf = h.ctx.deriveActiveFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: tCustomRange(h, 1, 604), memorizedUnits: [tAyahUnit(h, 1, 1, 17, 111)] });
  assert.strictEqual(fKahf.currentPage, 293);
  assert.strictEqual(fKahf.targetRange.startSurah, 1);
  assert.strictEqual(fKahf.targetRange.startAyah, 1);
});

test('32. [REGRESI BUG-01, BUG-02] Custom Select Popover (#customSelectPopover), Sync 2-Arah & Viewport Flip', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  h.pickCustomSelect('selSabaqMode', 'quarter_page');
  assert.strictEqual(h.getState().sabaqMode, 'quarter_page');

  h.engine.setState({ sabaqMode: 'quarter_page', memorizedUnits: [tFullPages(h, 1, 4), tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page')] });
  h.engine.syncSettingsDrawerUI();
  assert.strictEqual(h.el('selSabaqQuarterSlot').value, '2');
  assert.strictEqual(h.el('selSabaqQuarterSlot')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, 'Baris 9–12');

  h.pickCustomSelect('selSabaqQuarterSlot', '3');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 3);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.click('openUnifiedBlockEditorBtn');
  const polSel = h.el('selUnifiedConflictPolicy');
  assert.strictEqual(polSel.disabled, false);
  assert.strictEqual(polSel._cselectTrigger.disabled, false);
  h.click('toggleUnifiedFlexBtn');
  assert.strictEqual(polSel.disabled, false);
  h.click('toggleUnifiedFlexBtn');
  assert.strictEqual(polSel.disabled, false);
  polSel._cselectTrigger._rectOverride = { top: 850, bottom: 894, left: 20, right: 320, width: 300, height: 44 };
  polSel._cselectTrigger.click();
  const pop = h.el('customSelectPopover');
  assert.strictEqual(pop.classList.contains('hidden'), false);
  assert.strictEqual(pop.style.top, 'auto');
  assert.ok(pop.style.bottom && pop.style.bottom !== 'auto');

  h.document.dispatchEvent({ type: 'click', target: h.document.body });
  assert.strictEqual(pop.classList.contains('hidden'), true);

  polSel._cselectTrigger.click();
  assert.strictEqual(pop.classList.contains('hidden'), false);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(pop.classList.contains('hidden'), true);

  h.click('toggleUnifiedCommuteBtn');
  assert.strictEqual(polSel.value, 'strict');
  assert.strictEqual(polSel.disabled, true);
  assert.strictEqual(polSel._cselectTrigger.disabled, true);
  assert.strictEqual(polSel._cselectTrigger.querySelector('.cselect-trigger-text').textContent, 'Tetap');
  h.click('cancelUnifiedBlockBtn');

  // Pastikan CSS & seluruh 18 <select> pada src/index.html terkunci dan ter-enhance dengan trigger kustom
  const hiddenSelectCss = htmlSource.match(/\.cselect-wrap\s*>\s*select\.sr-only\s*\{[\s\S]*?\}/);
  assert.ok(
    hiddenSelectCss && /pointer-events:\s*none/i.test(hiddenSelectCss[0]) && /visibility:\s*hidden/i.test(hiddenSelectCss[0]),
    'CSS .cselect-wrap > select.sr-only harus memiliki pointer-events: none dan visibility: hidden'
  );
  const cleanBodyHtml = htmlSource.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');
  const htmlSelectIds = parseHtmlTagTokens(cleanBodyHtml)
    .filter((t) => t.type === 'open' && t.tagName === 'SELECT')
    .map((t) => t.attrs.id);
  const domSelects = h.document.querySelectorAll('select');
  assert.strictEqual(domSelects.length, htmlSelectIds.length);
  assert.strictEqual(htmlSelectIds.length, 21);
  for (const selId of htmlSelectIds) {
    assert.ok(selId, 'Setiap <select> harus memiliki id');
    const sel = h.el(selId);
    assert.ok(sel, `<select id="${selId}"> harus ada di DOM`);
    assert.strictEqual(sel.dataset.cselectReady, '1', `<select id="${selId}"> harus ter-enhance`);
    assert.strictEqual(sel.style.pointerEvents, 'none', `<select id="${selId}"> harus pointerEvents === 'none'`);
    assert.strictEqual(sel.getAttribute('aria-hidden'), 'true', `<select id="${selId}"> harus aria-hidden="true"`);
    assert.strictEqual(sel.getAttribute('tabindex'), '-1', `<select id="${selId}"> harus tabindex="-1"`);
    assert.ok(sel._cselectTrigger, `<select id="${selId}"> harus memiliki _cselectTrigger`);
  }

  // Klik <label for="..."> untuk selSabaqMode, themePreferenceSelect, dan quranPagePicker:
  // harus memanggil preventDefault(), tidak memicu native <select>, dan membuka #customSelectPopover lewat trigger
  const labelTargets = [
    { selId: 'selSabaqMode', navView: 'hifz', expectedCount: 5, sampleText: '1/4 Halaman per Hari' },
    { selId: 'themePreferenceSelect', navView: 'system', expectedCount: 3, sampleText: 'Gelap' },
    { selId: 'quranPagePicker', navView: null, expectedCount: 604, sampleText: 'Hal. 1 ' }
  ];
  for (const item of labelTargets) {
    if (item.navView) h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === item.navView);
    const lbl = h.document.querySelector(`label[for="${item.selId}"]`);
    const sel = h.el(item.selId);
    assert.ok(lbl && lbl.tagName === 'LABEL', `Label untuk #${item.selId} harus ada`);
    assert.strictEqual(lbl.getAttribute('data-cselect-label-bound'), '1', `Label untuk #${item.selId} harus terikat`);
    assert.strictEqual(pop.classList.contains('hidden'), true);

    let prevented = false;
    let stopped = false;
    let nativeClicked = false;
    const origClick = sel.click;
    sel.click = (...args) => {
      nativeClicked = true;
      return origClick.apply(sel, args);
    };
    try {
      lbl.click({
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; }
      });
    } finally {
      sel.click = origClick;
    }

    assert.strictEqual(prevented, true, `Klik label[for="${item.selId}"] harus memanggil preventDefault()`);
    assert.strictEqual(stopped, true, `Klik label[for="${item.selId}"] harus memanggil stopPropagation()`);
    assert.strictEqual(nativeClicked, false, `Klik label[for="${item.selId}"] tidak boleh meneruskan ke native <select>`);
    assert.strictEqual(pop.classList.contains('hidden'), false, `Popover harus terbuka saat label[for="${item.selId}"] diklik`);
    assert.strictEqual(h.document.activeElement, sel._cselectTrigger, `Fokus harus diarahkan ke custom trigger #${item.selId}`);
    const popOpts = pop.querySelectorAll('.cselect-option');
    assert.strictEqual(popOpts.length, item.expectedCount);
    assert.ok(popOpts.some((btn) => btn.textContent.includes(item.sampleText)));

    if (item.selId === 'themePreferenceSelect') {
      popOpts.find((btn) => btn.textContent.includes('Gelap')).click();
      assert.strictEqual(h.getState().themePreference, 'dark');
      assert.strictEqual(h.document.documentElement.getAttribute('data-theme'), 'dark');
    } else {
      h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    }
    assert.strictEqual(pop.classList.contains('hidden'), true);
  }

  // Event langsung (mousedown, pointerdown, touchstart, click) pada native <select> diblokir dan diarahkan ke trigger kustom
  // tanpa double-toggle menutup popover dalam satu urutan gesture touch WebView
  const selMode = h.el('selSabaqMode');
  for (const evtType of ['mousedown', 'pointerdown', 'touchstart', 'click']) {
    let evPrevented = false;
    let evStopped = false;
    selMode.dispatchEvent({
      type: evtType,
      target: selMode,
      preventDefault() { evPrevented = true; },
      stopPropagation() { evStopped = true; }
    });
    assert.strictEqual(evPrevented, true, `Event ${evtType} pada native <select> harus memanggil preventDefault()`);
    assert.strictEqual(evStopped, true, `Event ${evtType} pada native <select> harus memanggil stopPropagation()`);
    assert.strictEqual(pop.classList.contains('hidden'), false, `Event ${evtType} pada native <select> harus membuka #customSelectPopover`);
    h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.strictEqual(pop.classList.contains('hidden'), true);
  }

  for (const evtType of ['pointerdown', 'touchstart', 'mousedown', 'click']) {
    let evPrevented = false;
    selMode.dispatchEvent({
      type: evtType,
      target: selMode,
      preventDefault() { evPrevented = true; }
    });
    assert.strictEqual(evPrevented, true);
  }
  assert.strictEqual(pop.classList.contains('hidden'), false, 'Urutan gesture pointerdown->touchstart->mousedown->click harus menjaga popover tetap terbuka');
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(pop.classList.contains('hidden'), true);

  // Label pada <select> yang disabled tetap memanggil preventDefault() tanpa membuka popover
  const lblMode = h.document.querySelector('label[for="selSabaqMode"]');
  selMode.disabled = true;
  selMode._cselectTrigger.disabled = true;
  let disabledPrevented = false;
  lblMode.click({ preventDefault() { disabledPrevented = true; } });
  assert.strictEqual(disabledPrevented, true);
  assert.strictEqual(pop.classList.contains('hidden'), true);
  selMode.disabled = false;
  selMode._cselectTrigger.disabled = false;

  // Pastikan change programatik (h.setInput) tetap berfungsi penuh
  h.setInput('selSabaqMode', 'half_page');
  assert.strictEqual(h.getState().sabaqMode, 'half_page');
  assert.strictEqual(selMode._cselectTrigger.querySelector('.cselect-trigger-text').textContent, '1/2 Halaman per Hari');
});

test('33. [REGRESI BUG-06, BUG-07, BUG-13, BUG-15, BUG-17] Sabqi Lintas Mode, Partial Prior-Juz, Scope Range & Multi-Page Ayah', () => {
  let h = createHifzHarness({ fixedNowIso: '2026-11-16T21:20:00+07:00' });
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'quarter_page',
    sundayNewSabaq: true,
    memorizedUnits: [tFullPages(h, 1, 23)]
  });
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  // Lanjutkan ke halaman 25 Bawah dengan mode half_page (meninggalkan 24 slot 0 di Sabqi), lalu one_page halaman 26
  h.engine.setState({ sabaqMode: 'half_page', sundayNewSabaq: true });
  h.setNow('2026-11-17T21:20:00+07:00');
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  h.engine.setState({ sabaqMode: 'one_page', sundayNewSabaq: true });
  h.setNow('2026-11-18T21:20:00+07:00');
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  h = h.reload();
  const sab3 = h.ctx.getSabqiUnits(h.getState());
  assert.strictEqual(sab3.length, 3);
  assert.strictEqual(sab3[0].unitMode, 'quarter_page');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    manzilCursor: { kind: 'page', value: 582 },
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 5, 'manzil', 7, 'half_page'),
      tFullPages(h, 2, 2, 'sabqi', 0)
    ]
  });
  const rxPartial = h.engine.getPrescription(h.now());
  assert.ok(rxPartial.steps[0].cue.includes('halaman 1') || rxPartial.steps[0].target.includes('halaman 1'));

  h.engine.setState({
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    memorizedUnits: [
      tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page'),
      tLineUnit(h, 585, 1, 585, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 586, 586, 'sabqi', 0)
    ]
  });
  const scopedSpan = h.ctx.getPartialPageSpan(h.getState());
  assert.ok(scopedSpan && scopedSpan.page === 585);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    ayahsPerDay: 25,
    sundayNewSabaq: true,
    memorizedUnits: [tAyahUnit(h, 1, 1, 105, 5)]
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  // Luluskan unit 106:1..111:2 selama 7 hari ke Manzil
  let units603 = h.getState().memorizedUnits;
  for (let d = 0; d < 7; d += 1) {
    units603 = h.ctx.graduateAgedSabqiUnits(units603);
  }
  h.engine.setState({ memorizedUnits: units603 });
  const end603 = h.ctx.getPartialPageSpan(h.getState());
  assert.ok(h.ctx.getGraduatedFullPages(h.getState()).includes(602));
  assert.ok(end603 && end603.page === 603 && end603.label === 'Al-Kafirun 109:1 → Al-Masad 111:2');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    ayahsPerDay: 10,
    targetRange: tRangeFromJuz(h, 30),
    memorizedUnits: [
      tLineUnit(h, 582, 1, 582, 8, 'manzil', 7, 'half_page')
    ]
  });
  const j30Backfill = h.ctx.buildBackfilledMemorizedUnits({ mode: 'ayah', targetRange: tRangeFromJuz(h, 30), surahNum: 78, startAyah: 5, ayahsPerDay: 10 }, 7);
  assert.strictEqual(j30Backfill.length, 1);
  assert.ok(h.ctx.formatMemorizedUnitShort(j30Backfill[0]).includes('78:1–4'));
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqAyahsPerDay', '12');
  assert.strictEqual(h.ctx.getPartialPageSpan(h.getState()).page, 582);

  h.engine.setState({
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    memorizedUnits: [
      tFullPages(h, 5, 5, 'sabqi', 1),
      tFullPages(h, 585, 585, 'sabqi', 0)
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('btnShowSabqiList');
  const htmlList = h.el('hifzCorpusListBox').children.map((c) => c.innerHTML).join(' ');
  assert.strictEqual(htmlList.includes('Halaman 5<'), false);
  assert.ok(htmlList.includes('Halaman 585'));

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    targetRange: { targetJuz: 0, startPage: 603, endPage: 604, startSurah: 111, startAyah: 3, endSurah: 114, endAyah: 6 },
    memorizedUnits: [
      tAyahUnit(h, 111, 1, 111, 2, 'manzil', 7),
      tAyahUnit(h, 111, 3, 111, 5, 'sabqi', 0)
    ]
  });
  assert.strictEqual(h.ctx.getPartialPageSpan(h.getState()), null);

  h.engine.setState({
    targetRange: { targetJuz: 0, startPage: 603, endPage: 604, startSurah: 111, startAyah: 1, endSurah: 114, endAyah: 6 }
  });
  const scopedFallback = h.ctx.getPartialPageSpan(h.getState());
  assert.ok(scopedFallback && scopedFallback.page === 603 && scopedFallback.label === 'Al-Masad 111:1–2');
});

test('34. [REGRESI BUG-09] Koordinat Manual Lintas Zona Waktu & Monotonisitas 5 Metode x 12 Bulan (480 Cek)', () => {
  const h = createAppHarness({ fixedNowIso: '2026-11-26T08:00:00+07:00' });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  h.setInput('selPrayerSource', 'gps');
  h.el('inpGpsLat').value = '40.7128';
  h.el('inpGpsLon').value = '-74.0060';
  h.click('applyManualCoordsBtn');
  assert.strictEqual(h.getState().gpsLocation.tzOffsetHours, -5);

  const ptNyc = h.engine.getSchedule(new Date('2026-11-26T12:00:00+07:00')).prayerTimes;
  assert.ok(h.ctx.toMinutes(ptNyc.subuh) < h.ctx.toMinutes(ptNyc.dzuhur));
  assert.ok(h.ctx.toMinutes(ptNyc.dzuhur) < h.ctx.toMinutes(ptNyc.ashar));
  assert.ok(h.ctx.toMinutes(ptNyc.ashar) < h.ctx.toMinutes(ptNyc.maghrib));
  assert.ok(h.ctx.toMinutes(ptNyc.maghrib) < h.ctx.toMinutes(ptNyc.isya));

  const coords = [
    [40.7128, -74.0060],
    [61.2181, -149.9003],
    [51.5074, -0.1278],
    [21.4225, 39.8262],
    [-6.9175, 107.6191],
    [35.6762, 139.6503],
    [-36.8485, 174.7633],
    [-33.4489, -70.6693]
  ];
  const methods = ['kemenag', 'mwl', 'isna', 'makkah', 'egypt'];
  let checks = 0;
  for (const [lat, lon] of coords) {
    h.el('inpGpsLat').value = String(lat);
    h.el('inpGpsLon').value = String(lon);
    h.click('applyManualCoordsBtn');
    for (const m of methods) {
      h.setInput('gpsMethodSelect', m);
      for (let mo = 0; mo < 12; mo += 1) {
        const dt = new Date(2026, mo, 15, 12, 0, 0);
        const pt = h.engine.getSchedule(dt).prayerTimes;
        assert.ok(h.ctx.toMinutes(pt.subuh) < h.ctx.toMinutes(pt.dzuhur));
        assert.ok(h.ctx.toMinutes(pt.dzuhur) < h.ctx.toMinutes(pt.ashar));
        assert.ok(h.ctx.toMinutes(pt.ashar) < h.ctx.toMinutes(pt.maghrib));
        assert.ok(h.ctx.toMinutes(pt.maghrib) < h.ctx.toMinutes(pt.isya));
        checks += 1;
      }
    }
  }
  assert.strictEqual(checks, 480);
});

test('35. [REGRESI BUG-10, BUG-16] Impor JSON Parsial Tidak Membocorkan State Lama & Menjalankan Sanitizer', () => {
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        completedBlocksToday: ['primary_hifz', 'presleep_gate'],
        gateResultToday: 'passed',
        gateAdvancedDate: '2026-11-16',
        blockTimers: { primary_hifz_window: { startedAtMs: 1000, durSecs: 5400 } },
        conservedPartialSpans: { 585: { page: 585, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } },
        undoStack: [{ type: 'block', blockId: 'primary_hifz' }]
      }
    }
  });
  const fi = h.el('importScheduleFileInput');
  const partialImportObj = {
    schemaVersion: 10,
    hifzProgress: {
      phaseDay: 1,
      sabaqMode: 'one_page',
      targetRange: { startPage: 50, endPage: 50 },
      memorizedUnits: [],
      HighVolumeJuzPerDay: 2,
      HighVolumeMaghribOn: false
    }
  };
  const partialParsed = h.ctx.validateAndParseBundle(partialImportObj);
  assert.strictEqual(partialParsed.ok, true);
  assert.strictEqual(partialParsed.statePatch.HighVolumeMaghribOn, true);

  const partialImportEnvelope = h.ctx.buildFullBackupEnvelope({
    appState: h.ctx.normalizeState({
      ...h.ctx.createDefaultState(),
      ...partialImportObj.hifzProgress
    })
  }).json;
  fi.files = [{ _text: partialImportEnvelope }];
  fi.dispatchEvent({ type: 'change', target: fi });

  const st = h.getState();
  assert.deepStrictEqual(Array.from(st.memorizedUnits), []);
  assert.deepStrictEqual(Array.from(st.undoStack), []);
  assert.deepStrictEqual(Array.from(st.completedBlocksToday), []);
  assert.deepStrictEqual(st.blockTimers, {});
  assert.strictEqual(st.gateResultToday, null);
  assert.strictEqual(st.HighVolumeMaghribOn, true);
  assert.ok(st.targetRange.endPage >= st.targetRange.startPage);
});

test('36. [REGRESI BUG-11] Offline Quran Reader 15-Baris: BOM, Basmala, Layout JSON 604 Hal, Error Retry, Jump Lock & Tombol Nav', async () => {
  const bomPayload = `\uFEFF${buildSyntheticQuranMushafJson()}`;

  // 404 failure -> retry button -> success
  let allowAssets = false;
  const hErr = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    fetchBehavior: async (url) => {
      if (!allowAssets) return { ok: false, status: 404, async text() { return ''; } };
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return bomPayload; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  hErr.ctx.setMushafLineMapFromPagesForTest(JSON.parse(bomPayload.slice(1)).pages);
  hErr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.ok(hErr.el('quranLoadMessage').classList.contains('is-error'));
  const retryBtn = hErr.document.querySelector('.quran-retry-btn');
  assert.ok(retryBtn && retryBtn.textContent === 'Coba lagi');

  allowAssets = true;
  retryBtn.click();
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(hErr.el('quranLoadMessage').classList.contains('hidden'), true);
  assert.throws(() => hErr.ctx.parseQuranMushafAsset('{broken'));
  assert.throws(() => hErr.ctx.parseQuranMushafAsset(JSON.stringify({ pages: [] })));

  // Verify Page 1 (8 lines, 0 basmala) & Page 187 (Surah 9: 15 lines, 0 basmala), Page 2 (8 lines, 1 basmala), prev/next & search modal
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-mushaf-line').length, 8);
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-basmala').length, 0);
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-ayah').length, 7);
  hErr.click('quranNextPageBtn');
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-mushaf-line').length, 8);
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-basmala').length, 1);
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-ayah').length, 5);
  hErr.click('quranPrevPageBtn');
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-basmala').length, 0);

  hErr.click('quranHeaderSearchBtn');
  hErr.pickCustomSelect('quranSurahPicker', '9');
  assert.strictEqual(hErr.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-mushaf-line').length, 15);
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-basmala').length, 0);

  // Invalid ayah syntax stays inside search modal with visible feedback; valid jump 2,147 closes modal & renders Page 23
  hErr.click('quranHeaderSearchBtn');
  hErr.el('quranJumpInput').value = 'h999';
  hErr.click('quranJumpBtn');
  assert.strictEqual(hErr.el('quranSearchOverlay').classList.contains('hidden'), false);
  assert.strictEqual(hErr.el('quranSearchFeedback').textContent, 'Isi nomor ayat atau surah dan ayat (contoh: 15 atau 19,1).');

  hErr.el('quranJumpInput').value = '2,147';
  hErr.click('quranJumpBtn');
  assert.strictEqual(hErr.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(hErr.el('quranAyahList').querySelectorAll('.quran-mushaf-line').length, 15);
  hErr.el('quranReaderScroll')._rectOverride = { top: 100, bottom: 700, left: 0, right: 400, width: 400, height: 600 };
  const ayahNodes = hErr.el('quranAyahList').querySelectorAll('.quran-ayah');
  ayahNodes.forEach((node) => {
    const ayNum = Number(node.dataset.ayah);
    node._rectOverride = ayNum === 146
      ? { top: 60, bottom: 120, left: 0, right: 400, width: 400, height: 60 }
      : { top: 172, bottom: 230, left: 0, right: 400, width: 400, height: 58 };
  });

  hErr.el('quranReaderScroll').dispatchEvent({ type: 'scroll' });
  hErr.flushTimeouts(350);
  assert.match(hErr.el('quranHeaderPrimary').textContent, /Hal\. 23 · Al-Baqarah 2:147/);
  assert.match(hErr.el('quranLocationStatus').textContent, /Juz 2/);
  assert.deepStrictEqual(JSON.parse(hErr.storageMap.get('rutinitas_quran_reader_v1')).lastRead, { surah: 2, ayah: 147 });

  hErr.advanceMs(50);
  hErr.el('quranReaderScroll').dispatchEvent({ type: 'scroll' });
  hErr.flushTimeouts(200);
  assert.deepStrictEqual(JSON.parse(hErr.storageMap.get('rutinitas_quran_reader_v1')).lastRead, { surah: 2, ayah: 146 });
});

test('37. [REGRESI BUG-08, BUG-12, BUG-14, BUG-19] Rantai Transitive after_block, Dynamic Option Editor, Single-Shift HV & Phase 4 Counter', () => {
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T04:45:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        manzilCursor: null,
        phaseDay: 1,
        customRoutines: [
          { id: 'strict_am', title: 'Kerja Pagi', anchor: { type: 'fixed', time: '05:00' }, windowMins: 120, durationMins: 120, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'chain_1', title: 'Rantai 1', anchor: { type: 'after_block', blockId: 'primary_hifz', offsetMins: 0 }, windowMins: 20, durationMins: 20, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'chain_2', title: 'Rantai 2', anchor: { type: 'after_block', blockId: 'chain_1', offsetMins: 10 }, windowMins: 20, durationMins: 20, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'chain_3', title: 'Rantai 3', anchor: { type: 'after_block', blockId: 'chain_2', offsetMins: 5 }, windowMins: 20, durationMins: 20, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
        ]
      }
    }
  });
  const sched = h.engine.getSchedule(h.now());
  const c1 = sched.blocks.find((b) => b.id === 'chain_1');
  const c2 = sched.blocks.find((b) => b.id === 'chain_2');
  const c3 = sched.blocks.find((b) => b.id === 'chain_3');
  assert.strictEqual(c1.start, '08:30');
  assert.strictEqual(c2.start, '09:00');
  assert.strictEqual(c3.start, '09:25');

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  const editChain2 = h.document.querySelectorAll('#unifiedTimelineList .timeline-row')
    .find((row) => row.querySelector('.routine-item-title').textContent === 'Rantai 2')
    .querySelectorAll('.mini-chip-btn')
    .find((btn) => btn.textContent === 'UBAH');
  editChain2.click();
  const afterSel = h.el('selUnifiedAfterBlock');
  assert.ok(afterSel.options.some((o) => o.value === 'chain_1'));
  assert.strictEqual(afterSel.value, 'chain_1');

  const rxTomorrow = h.engine.getPrescription(h.now(), 1);
  assert.strictEqual(rxTomorrow.hvRange.firstJuz, 2);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('autoPhaseProgressText').textContent, '301 HALAMAN HAFALAN');
});

test('38. Android Bridge Lengkap, Live Theme Listener & Micro-Fuzzer Range/Popover', () => {
  const mainActivityCandidates = [
    path.join(__dirname, '..', 'java', 'com', 'rutinitas', 'hafiz', 'MainActivity.java'),
    path.join(__dirname, 'MainActivity.java'),
    path.join(__dirname, '..', 'MainActivity.java')
  ];
  const mainActivityPath = mainActivityCandidates.find((p) => fs.existsSync(p));
  if (mainActivityPath) {
    const mainActivitySrc = fs.readFileSync(mainActivityPath, 'utf8');
    assert.ok(
      mainActivitySrc.includes('window.__onAndroidBack') && appScriptCode.includes('ibadahStatsOverlay'),
      'MainActivity.java harus mendelegasikan handleBackNavigation() ke window.__onAndroidBack dan bundle harus menangani ibadahStatsOverlay'
    );
  }
  const bridgeCalls = [];
  let gpsCalls = 0;
  let exactAllowed = false;
  const h = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    prefersDarkMode: false,
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        prayerSource: 'gps',
        // [FIX-TEST38] Seed hasFix: true to model an existing locked GPS fix (preserving Default Bandung/manual guard)
        gpsLocation: { lat: -6.9175, lon: 107.6191, label: 'GPS Perangkat', tzOffsetHours: 7, hasFix: true },
        themePreference: 'system'
      }
    },
    geolocationBehavior: (okCb) => {
      gpsCalls += 1;
      okCb({ coords: { latitude: -6.9175, longitude: 107.6191 } });
    },
    androidBridge: {
      hasLocationPermission: () => true,
      isSystemDarkMode: () => false,
      setSystemTheme: (dark) => bridgeCalls.push(['theme', dark]),
      saveJson: (fn, body) => bridgeCalls.push(['saveJson', fn, body.length > 0]),
      isLockScreenSurfaceEnabled: () => false,
      setLockScreenSurfaceEnabled: (enabled) => bridgeCalls.push(['lockscreen', enabled]),
      openOverlaySettings: () => bridgeCalls.push(['overlay']),
      openNotificationSettings: () => bridgeCalls.push(['notif']),
      openDeviceDateTimeSettings: () => bridgeCalls.push(['datetime']),
      canScheduleExactAlarms: () => exactAllowed,
      openExactAlarmSettings: () => bridgeCalls.push(['exactAlarm']),
      updateLockScreen: () => {}
    }
  });
  h.flushTimeouts(500);
  assert.strictEqual(gpsCalls, 1);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(h.el('toggleLockScreenSurfaceBtn').textContent, 'TAMPIL DI LAYAR KUNCI · NONAKTIF');
  assert.strictEqual(h.el('openExactAlarmSettingsBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('exactAlarmPermissionHint').classList.contains('hidden'), false);
  h.click('toggleLockScreenSurfaceBtn');
  h.click('openOverlaySettingsBtn');
  h.click('openDeviceDateTimeSettingsBtn');
  h.click('openNotificationSettingsBtn');
  h.click('openExactAlarmSettingsBtn');
  h.click('exportScheduleBtn');
  assert.ok(bridgeCalls.some((c) => c[0] === 'lockscreen' && c[1] === true));
  assert.ok(bridgeCalls.some((c) => c[0] === 'overlay'));
  assert.ok(bridgeCalls.some((c) => c[0] === 'datetime'));
  assert.ok(bridgeCalls.some((c) => c[0] === 'notif'));
  assert.ok(bridgeCalls.some((c) => c[0] === 'exactAlarm'));
  assert.ok(bridgeCalls.some((c) => c[0] === 'saveJson' && c[2] === true));

  exactAllowed = true;
  h.document.visibilityState = 'visible';
  h.document.dispatchEvent({ type: 'visibilitychange' });
  assert.strictEqual(h.el('openExactAlarmSettingsBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('exactAlarmPermissionHint').classList.contains('hidden'), true);

  const hWeb = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00', prefersDarkMode: false });
  assert.strictEqual(hWeb.document.documentElement.getAttribute('data-theme'), 'light');
  hWeb.setSystemDarkMode(true);
  assert.strictEqual(hWeb.document.documentElement.getAttribute('data-theme'), 'dark');
  hWeb.setSystemDarkMode(false);
  assert.strictEqual(hWeb.document.documentElement.getAttribute('data-theme'), 'light');

  // 500-step targeted UI range + popover micro-fuzzer
  let seed = 0x13572468;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
  const rInt = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  hWeb.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  const modes = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
  for (let i = 0; i < 500; i += 1) {
    const act = i % 5;
    if (act === 0) {
      hWeb.pickCustomSelect('selSabaqMode', modes[rInt(0, 4)]);
    } else if (act === 1) {
      hWeb.pickCustomSelect('selSabaqTargetJuz', String([0, 1, 2, 15, 30][rInt(0, 4)]));
    } else if (act === 2) {
      const s = rInt(1, 590);
      const e = rInt(s, Math.min(604, s + 25));
      hWeb.setInput('inpSabaqRangeStart', String(s));
      hWeb.setInput('inpSabaqRangeEnd', String(e));
    } else if (act === 3 && hWeb.getState().sabaqMode === 'ayah') {
      const cur = hWeb.ctx.deriveActiveFrontier(hWeb.getState());
      const maxS = Math.min(114, cur.surahNum + 2);
      hWeb.setInput('selSabaqEndSurah', String(maxS));
      hWeb.setInput('inpSabaqEndAyah', String(hWeb.ctx.getSurahByNumber(maxS).ayahs));
    } else if (hWeb.getState().sabaqMode === 'quarter_page') {
      hWeb.pickCustomSelect('selSabaqQuarterSlot', String(rInt(0, 3)));
    }
    const tr = hWeb.getState().targetRange;
    const f = hWeb.ctx.deriveActiveFrontier(hWeb.getState());
    assert.ok(tr.startPage >= 1 && tr.endPage <= 604 && tr.startPage <= tr.endPage);
    assert.ok(f.currentPage >= tr.startPage && f.currentPage <= tr.endPage);
    assert.ok(hWeb.engine.getSelection(hWeb.now()).targetSecs >= 0);
  }
});

test('39. [REGRESI BUG-28..BUG-34] Normalizer Sync, Partial Sebelum Full Lulus, Slot Unblock, Expand/Unchanged Bounds & Preview Auto-Thaw', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });

  const n1 = h.ctx.normalizeTargetRange({ targetJuz: 30, startPage: 582, endPage: 604 });
  assert.strictEqual(n1.startSurah, 78);
  assert.strictEqual(n1.startAyah, 1);
  assert.strictEqual(n1.endSurah, 114);
  assert.strictEqual(n1.endAyah, 6);

  const n2 = h.ctx.normalizeTargetRange({ startPage: 1, endPage: 21 });
  assert.strictEqual(n2.endSurah, 2);
  assert.strictEqual(n2.endAyah, 141);

  const n3 = h.ctx.normalizeTargetRange({ startSurah: 2, startAyah: 142, endSurah: 2, endAyah: 252 });
  assert.strictEqual(n3.startPage, 22);
  assert.strictEqual(n3.endPage, 41);

  const f4 = h.ctx.deriveActiveFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: { targetJuz: 30, startPage: 582, endPage: 604, startSurah: 78, startAyah: 1, endSurah: 114, endAyah: 6 }, memorizedUnits: [] });
  assert.strictEqual(f4.surahNum, 78);
  assert.strictEqual(f4.startAyah, 1);
  assert.strictEqual(f4.currentPage, 582);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 7),
      ...[8, 9, 10, 11, 12, 13, 14].map((p, idx) => tFullPages(h, p, p, 'sabqi', 6 - idx))
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeStart', '12');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 3);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 2, 10, 'manzil', 7),
      ...[11, 12, 13, 14, 15, 16, 17].map((p, idx) => tFullPages(h, p, p, 'sabqi', 6 - idx))
    ]
  });
  assert.deepStrictEqual(Array.from(h.ctx.getLVManzilContext(h.getState()).pool), [2, 3, 4, 5, 6, 7, 8, 9, 10]);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 2, 143, 'manzil', 7),
      ...[144, 145, 146, 147, 148, 149, 150].map((p, idx) => tFullPages(h, p, p, 'sabqi', 6 - idx))
    ]
  });
  assert.strictEqual(h.getState().hifzPhase, 'high');
  const rxHv = h.engine.getPrescription(h.now());
  assert.strictEqual(rxHv.hvRange.spans.length, 2);
  assert.strictEqual(rxHv.hvRange.spans[0].startText, 'Hal. 1 Baris 2');
  assert.strictEqual(rxHv.hvRange.spans[0].finishText, 'Hal. 1 Baris 4');
  assert.strictEqual(rxHv.hvRange.spans[1].startText, 'Hal. 2 Baris 1');
  assert.strictEqual(rxHv.hvRange.spans[1].finishText, 'Hal. 21 Baris 15');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'quarter_page',
    targetRange: tRangeFromJuz(h, 1),
    memorizedUnits: [tFullPages(h, 1, 21)]
  });
  h.engine.syncSettingsDrawerUI();
  h.pickCustomSelect('selSabaqQuarterSlot', '1');
  const fSlot1 = h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(fSlot1.subSlot, 1);
  assert.strictEqual(fSlot1.targetCompleted, false);

  h.engine.setState({ sabaqMode: 'one_page', targetRange: tRangeFromJuz(h, 30), memorizedUnits: [tFullPages(h, 582, 604)] });
  h.setInput('inpSabaqRangeStart', '562');
  const fExpStart = h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(fExpStart.currentPage, 562);
  assert.strictEqual(fExpStart.targetCompleted, false);

  h.engine.setState({
    sabaqMode: 'ayah',
    targetRange: { targetJuz: 0, startPage: 1, endPage: 21, startSurah: 1, startAyah: 1, endSurah: 2, endAyah: 141 },
    memorizedUnits: [tAyahUnit(h, 1, 1, 2, 141)]
  });
  h.engine.syncSettingsDrawerUI();
  h.setInput('selSabaqEndSurah', '2');
  h.setInput('inpSabaqEndAyah', '141');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).targetCompleted, true);

  h.engine.setState({
    sabaqMode: 'ayah',
    targetRange: { targetJuz: 0, startPage: 1, endPage: 41, startSurah: 2, startAyah: 142, endSurah: 2, endAyah: 252 },
    memorizedUnits: [tAyahUnit(h, 2, 142, 2, 149)]
  });
  h.setInput('inpSabaqApproxPage', '10');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).startAyah, 142);

  const filteredSamePg = h.ctx.getSabqiUnits(
    [tAyahUnit(h, 2, 142, 2, 145, 'sabqi', 1), tAyahUnit(h, 2, 148, 2, 150, 'sabqi', 0)],
    { startPage: 22, endPage: 41, startSurah: 2, startAyah: 142, endSurah: 2, endAyah: 252 },
    { mode: 'ayah', surahNum: 2, startAyah: 146, currentPage: 23, sabaqCompleted: false, targetCompleted: false }
  );
  assert.strictEqual(filteredSamePg.length, 1);
  assert.ok(h.ctx.formatMemorizedUnitShort(filteredSamePg[0]).includes('2:142–145'));

  // BUG-34: 22:00+ bedtime preview reflects midnight auto-thaw for dawn repeat vs persistent Settings freeze
  h.engine.resetState({ schemaVersion: 10, completedDate: '2026-11-16', priorJuzList: [1] });
  h.setNow('2026-11-16T05:15:00+07:00');
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.setNow('2026-11-16T22:05:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).previewSchedule.hifz.totalSteps, 3);

  // Hari berikutnya (2026-11-17) setelah manzilFailedToday otomatis terbuka kembali:
  // aktifkan henti Sabaq dari Pengaturan -> bertahan di preview 22:05 (totalSteps === 2)
  h.setNow('2026-11-17T21:20:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, false);
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('primaryActionBtn');
  h.setNow('2026-11-17T22:05:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).previewSchedule.hifz.totalSteps, 2);
});

test('40. [REGRESI BUG-35..BUG-38] Manzil Non-Wrap Day 2/2 (Hal. 11-14 + 15), Dec Wrap, Pace Align, Multi-Partial, Maghrib & Phase 4->3', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:15:00+07:00' });

  // BUG-35a/c: Screenshot scenario (pool 1..14, graduated partial 15 Baris 1-8, cursor=11, pace=10)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 2,
    lvPace: 10,
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 11 },
    sabaqMode: 'half_page',
    memorizedUnits: [
      tFullPages(h, 1, 14, 'manzil', 7),
      tLineUnit(h, 15, 1, 15, 8, 'manzil', 7, 'half_page'),
      ...[16, 17, 18, 19, 20, 21].map((p, idx) => tFullPages(h, p, p, 'sabqi', 5 - idx))
    ]
  });
  const rxScr = h.engine.getPrescription(h.now());
  assert.deepStrictEqual(Array.from(rxScr.manzilSlice.pages), [11, 12, 13, 14]);
  assert.strictEqual(rxScr.manzilSlice.nextPage, 1);
  assert.strictEqual(rxScr.steps[0].label, '1. MANZIL (4 HALAMAN)');
  assert.strictEqual(rxScr.steps[0].startText, 'Hal. 11 Baris 1');
  assert.strictEqual(rxScr.steps[0].finishText, 'Hal. 15 Baris 8');
  assert.strictEqual(rxScr.steps[0].cue, '');

  // Verify 22:05 sleep preview when manzilCursor=page:1:
  // belum lulus Manzil Subuh -> tetap di Hal. 1–10; setelah Manzil Subuh lulus -> maju ke Day 2/2 (Hal. 11–15)
  h.engine.setState({ manzilCursor: { kind: 'page', value: 1 }, manzilDawnPassedToday: false });
  h.setNow('2026-11-16T22:05:00+07:00');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 1 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 10 Baris 15');

  h.engine.setState({ manzilDawnPassedToday: true });
  h.engine.render();
  assert.strictEqual(h.el('subStepLabel').textContent, '1. MANZIL (4 HALAMAN) · PRATINJAU 1/3');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 11 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 15 Baris 8');

  // BUG-35b: decDayBtn wraps cleanly from Day 1/2 -> Day 2/2 (page 11, not page 5) & matches +1/-1 for len 1..141
  h.setNow('2026-11-16T08:00:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('decDayBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 11);
  h.click('incDayBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 1);

  for (let maxG = 1; maxG <= 141; maxG += 1) {
    for (const pace of [10, 20]) {
      const pool = Array.from({ length: maxG }, (_, i) => i + 1);
      const cycleDays = Math.ceil(pool.length / pace);
      h.engine.setState({
        priorJuzList: [],
        lvMaghribEnabled: pace === 20,
        lvPace: pace,
        manzilCursor: { kind: 'page', value: 1 },
        sabaqMode: 'one_page',
        memorizedUnits: [
          tFullPages(h, 1, maxG),
          ...Array.from({ length: 7 }, (_, i) => tFullPages(h, maxG + 1 + i, maxG + 1 + i, 'sabqi', 6 - i))
        ]
      });
      let simState = { ...h.getState(), manzilCursor: { kind: 'page', value: 1 } };
      const ctx = h.ctx.getLVManzilContext(simState);
      const fwd = [];
      for (let d = 0; d < cycleDays; d += 1) {
        const sl = h.ctx.getLVManzilSlice(ctx, simState.manzilCursor.value, 0, pace);
        assert.ok(sl.startPage <= sl.endPage);
        assert.strictEqual(sl.passNo, d + 1);
        fwd.push(simState.manzilCursor.value);
        simState = { ...simState, manzilCursor: h.ctx.advanceLowVolumeManzilCursor(simState) };
      }
      assert.strictEqual(simState.manzilCursor.value, 1);
      const rev = [];
      for (let d = 0; d < cycleDays; d += 1) {
        simState = { ...simState, manzilCursor: h.ctx.shiftLowVolumeManzilCursor(simState, -1) };
        rev.push(simState.manzilCursor.value);
      }
      assert.deepStrictEqual(rev.reverse(), fwd);
    }
  }

  const btnPace20 = h.document.querySelectorAll('.lvpace-opt').find((b) => b.getAttribute('data-lvpace') === '20');
  assert.strictEqual(btnPace20.disabled, true);
  h.engine.setState({
    priorJuzList: [],
    lvMaghribEnabled: false,
    lvPace: 10,
    manzilCursor: { kind: 'page', value: 11 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 25),
      ...[26, 27, 28, 29, 30, 31, 32].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  h.click('lvMaghribToggle');
  assert.strictEqual(btnPace20.disabled, false);
  h.clickSelector('.lvpace-opt', (b) => b.getAttribute('data-lvpace') === '20');
  assert.strictEqual(h.getState().manzilCursor.value, 1);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    lvPace: 10,
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 582 },
    sabaqMode: 'one_page'
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('priorJuzDropdownBtn');
  h.click('priorJuzCheckbox_1');
  h.click('priorJuzDropdownBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 21);
  const rx39a = h.engine.getPrescription(h.now());
  assert.deepStrictEqual(Array.from(rx39a.manzilSlice.pages), [21, 582, 583, 584, 585, 586, 587, 588, 589, 590]);

  for (const pace of [10, 20]) {
    h.engine.resetState({
      schemaVersion: 10,
      completedDate: '2026-11-16',
      priorJuzList: [30],
      lvMaghribEnabled: pace === 20,
      lvPace: pace,
      manzilCursor: { kind: 'page', value: 582 },
      sabaqMode: 'one_page',
      sundayNewSabaq: true
    });
    for (let d = 0; d < 141; d += 1) {
      h.setNow(new Date('2026-11-16T21:20:00+07:00').getTime() + d * 86400000);
      if (h.getState().hifzPhase === 'low') {
        const ctx = h.ctx.getLVManzilContext(h.getState());
        const sl = h.ctx.getLVManzilSlice(ctx, h.getState().manzilCursor.value, 0, pace);
        const expectedChunk = ctx.pool.slice((sl.passNo - 1) * pace, sl.passNo * pace);
        assert.deepStrictEqual(Array.from(sl.pages), expectedChunk);
      } else {
        assert.strictEqual(h.getState().manzilCursor.kind, 'juz');
      }
      passManzilAndSabqiForTest(h);
      h.click('gatePassBtn');
    }
  }

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 5, 'manzil', 7, 'half_page'),
      tLineUnit(h, 2, 3, 2, 4, 'manzil', 7, 'quarter_page'),
      ...[3, 4, 5, 6, 7, 8, 9].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('btnShowManzilList');
  const partOnlyCard = h.el('hifzCorpusListBox').children[0];
  assert.ok(partOnlyCard.querySelector('.hv-row-top').textContent.includes('HARI 1/1 · JUZ 1 · PARSIAL'));
  assert.ok(partOnlyCard.querySelector('.hv-row-top').textContent.includes('HALAMAN PARSIAL 1–2 (2 PARSIAL)'));
  const partOnlyRows = partOnlyCard.querySelectorAll('.hv-span-row');
  assert.strictEqual(partOnlyRows.length, 2);
  assert.strictEqual(partOnlyRows[0].querySelector('.hv-span-pages').textContent, 'Hal. 1 Baris 2 → Hal. 1 Baris 5');
  assert.strictEqual(partOnlyRows[1].querySelector('.hv-span-pages').textContent, 'Hal. 2 Baris 3 → Hal. 2 Baris 4');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 2, 2, 'manzil', 7),
      tLineUnit(h, 3, 1, 3, 4, 'manzil', 7, 'quarter_page'),
      ...[4, 5, 6, 7, 8, 9].map((p, i) => tFullPages(h, p, p, 'sabqi', 5 - i))
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('btnShowManzilList');
  const mergedGapCard = h.el('hifzCorpusListBox').children[0];
  assert.ok(mergedGapCard.querySelector('.hv-row-top').textContent.includes('HALAMAN 2 + PARSIAL 1 & 3 (1 HAL. + 2 PARSIAL)'));
  const mergedGapRows = mergedGapCard.querySelectorAll('.hv-span-row');
  assert.strictEqual(mergedGapRows.length, 2);
  assert.strictEqual(mergedGapRows[0].querySelector('.hv-span-pages').textContent, 'Hal. 1 Baris 2 → Hal. 1 Baris 4');
  assert.strictEqual(mergedGapRows[1].querySelector('.hv-span-pages').textContent, 'Hal. 2 Baris 1 → Hal. 3 Baris 4');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    lvPace: 10,
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 4, 'manzil', 7),
      tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page'),
      tFullPages(h, 6, 9, 'manzil', 7),
      tLineUnit(h, 10, 1, 10, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 11, 17, 'manzil', 7),
      ...[18, 19, 20, 21, 22, 23, 24].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  const rxMulti3 = h.engine.getPrescription(h.now());
  assert.strictEqual(rxMulti3.steps[0].spans.length, 3);
  assert.strictEqual(rxMulti3.steps[0].spans[0].startText, 'Hal. 1 Baris 1');
  assert.strictEqual(rxMulti3.steps[0].spans[0].finishText, 'Hal. 5 Baris 8');
  assert.strictEqual(rxMulti3.steps[0].spans[1].startText, 'Hal. 6 Baris 1');
  assert.strictEqual(rxMulti3.steps[0].spans[1].finishText, 'Hal. 10 Baris 4');
  assert.strictEqual(rxMulti3.steps[0].spans[2].startText, 'Hal. 11 Baris 1');
  assert.strictEqual(rxMulti3.steps[0].spans[2].finishText, 'Hal. 12 Baris 15');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 2,
    HighVolumeMaghribOn: true,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 4, 'manzil', 7),
      tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page'),
      tFullPages(h, 6, 24, 'manzil', 7),
      tLineUnit(h, 25, 1, 25, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 26, 41, 'manzil', 7),
      ...[42, 43, 44, 45, 46, 47, 48].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  const rxMulti4 = h.engine.getPrescription(h.now());
  assert.strictEqual(rxMulti4.steps[0].spans.length, 2);
  assert.strictEqual(rxMulti4.steps[0].spans[0].finishText, 'Hal. 5 Baris 8');
  assert.strictEqual(rxMulti4.steps[0].spans[1].startText, 'Hal. 6 Baris 1');
  assert.strictEqual(rxMulti4.maghribPart.spans.length, 2);
  assert.strictEqual(rxMulti4.maghribPart.spans[0].finishText, 'Hal. 25 Baris 4');
  assert.strictEqual(rxMulti4.maghribPart.spans[1].startText, 'Hal. 26 Baris 1');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 10, 'manzil', 7),
      tLineUnit(h, 11, 1, 11, 8, 'manzil', 7, 'half_page'),
      ...[12, 13, 14, 15, 16, 17, 18].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  const rxMag = h.engine.getPrescription(h.now());
  assert.strictEqual(rxMag.steps[0].spans.length, 1);
  assert.strictEqual(rxMag.steps[0].finishText, 'Hal. 11 Baris 8');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    manzilCursor: null,
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 149)]
  });
  assert.strictEqual(h.getState().hifzPhase, 'high');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqPage', '25');
  assert.strictEqual(h.getState().hifzPhase, 'low');
  assert.deepStrictEqual(h.getState().manzilCursor, { kind: 'page', value: 1 });
});

test('41. [REGRESI AUDIT] Kebocoran Parsial Aktif, Sinkronisasi Lintas Mode Halaman Sama, splitSingleJuz Parsial/Celah & Khatam RangeEnd', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'half_page',
    targetRange: tCustomRange(h, 25, 604),
    memorizedUnits: [tLineUnit(h, 25, 1, 25, 8, 'sabqi', 0, 'half_page')]
  });
  assert.deepStrictEqual(h.ctx.getAllPartialPageSpans(h.getState()), []);
  assert.strictEqual(h.ctx.getLVManzilContext(h.getState()).partials.length, 0);

  const pg299Ayahs = h.ctx.getAyahsOnPage(299);
  const pg299Start = pg299Ayahs[0];
  const pg299Mid = pg299Ayahs[Math.floor(pg299Ayahs.length / 2)];
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    targetRange: { targetJuz: 0, startPage: 294, endPage: 299, startSurah: h.ctx.getPageEdgeAyah(294, 'start').s, startAyah: h.ctx.getPageEdgeAyah(294, 'start').a, endSurah: pg299Mid.s, endAyah: pg299Mid.a },
    memorizedUnits: [tFullPages(h, 294, 298), tAyahUnit(h, pg299Start.s, pg299Start.a, pg299Mid.s, pg299Mid.a, 'manzil', 7)]
  });
  assert.strictEqual(h.ctx.getAllPartialPageSpans(h.getState()).length, 1);

  const defScope41 = h.ctx.getDefaultTargetRange();
  const pg25Ayahs = h.ctx.getAyahsOnPage(25);
  const ayUpTo8 = pg25Ayahs.filter((x) => {
    const eLn = h.ctx.findMushafAyahLine(25, x.s, x.a, false);
    return eLn !== null && eLn <= 8;
  });
  const endAy8 = ayUpTo8.length ? ayUpTo8[ayUpTo8.length - 1] : pg25Ayahs[0];
  const endAy8Line = h.ctx.findMushafAyahLine(25, endAy8.s, endAy8.a, false) || 8;
  const mixAUnits = [
    tAyahUnit(h, pg25Ayahs[0].s, pg25Ayahs[0].a, endAy8.s, endAy8.a, 'manzil', 7),
    tLineUnit(h, 25, endAy8Line + 1, 25, 12, 'manzil', 7, 'quarter_page')
  ];
  const mixAPartial = h.ctx.getAllPartialPageSpans(mixAUnits, defScope41);
  assert.strictEqual(mixAPartial.length, 1);
  assert.strictEqual(mixAPartial[0].label, 'Baris 1–12');
  const mixAComplete = [...mixAUnits, tLineUnit(h, 25, 13, 25, 15, 'manzil', 7, 'quarter_page')];
  assert.strictEqual(h.ctx.getAllPartialPageSpans(mixAComplete, defScope41).length, 0);
  assert.ok(h.ctx.getGraduatedFullPages(mixAComplete, defScope41).includes(25));

  const last25 = pg25Ayahs[pg25Ayahs.length - 1];
  const afterSlot0 = pg25Ayahs.find((x) => {
    const sLn = h.ctx.findMushafAyahLine(25, x.s, x.a, true);
    return sLn !== null && sLn >= 5;
  }) || pg25Ayahs[Math.min(1, pg25Ayahs.length - 1)];
  const afterSlot0Idx = pg25Ayahs.indexOf(afterSlot0);
  const mid25 = pg25Ayahs[Math.min(pg25Ayahs.length - 2, Math.max(afterSlot0Idx, 1))];
  const slot0EndLn = Math.max(1, (h.ctx.findMushafAyahLine(25, afterSlot0.s, afterSlot0.a, true) || 5) - 1);
  const mixBUnits = [
    tLineUnit(h, 25, 1, 25, slot0EndLn, 'manzil', 7, 'quarter_page'),
    tAyahUnit(h, afterSlot0.s, afterSlot0.a, mid25.s, mid25.a, 'manzil', 7)
  ];
  const mixBPartial = h.ctx.getAllPartialPageSpans(mixBUnits, defScope41);
  assert.ok(mixBPartial[0] && mixBPartial[0].to && mixBPartial[0].to.a === mid25.a);
  const afterMid = h.ctx.getSurahAyahFromCumIndex(h.ctx.getCumulativeAyahIndex(mid25.s, mid25.a) + 1);
  const mixBComplete = [...mixBUnits, tAyahUnit(h, afterMid.s, afterMid.a, last25.s, last25.a, 'manzil', 7)];
  assert.strictEqual(h.ctx.getAllPartialPageSpans(mixBComplete, defScope41).length, 0);
  assert.ok(h.ctx.getGraduatedFullPages(mixBComplete, defScope41).includes(25));

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 8, 'manzil', 7, 'one_page'),
      tLineUnit(h, 2, 3, 2, 6, 'manzil', 7, 'half_page'),
      ...[3, 4, 5, 6, 7, 8, 9].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  assert.strictEqual(h.getState().hifzPhase, 'low');
  assert.strictEqual(h.engine.getPrescription(h.now()).hvRange, undefined);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8, 9],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 5, 'manzil', 7, 'half_page'),
      tLineUnit(h, 2, 3, 2, 4, 'manzil', 7, 'quarter_page'),
      ...[3, 4, 5, 6, 7, 8, 9].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  assert.strictEqual(h.getState().hifzPhase, 'high');
  const rxPartialOnly = h.engine.getPrescription(h.now());
  assert.strictEqual(rxPartialOnly.hvRange.dawnPart.startText, 'Hal. 1 Baris 2');
  assert.strictEqual(rxPartialOnly.hvRange.dawnPart.finishText, 'Hal. 1 Baris 5');
  assert.strictEqual(rxPartialOnly.hvRange.maghribPart.startText, 'Hal. 2 Baris 3');
  assert.strictEqual(rxPartialOnly.hvRange.maghribPart.finishText, 'Hal. 2 Baris 4');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 4, 'manzil', 7),
      tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page'),
      tFullPages(h, 6, 21, 'manzil', 7),
      ...[22, 23, 24, 25, 26, 27, 28].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  const rxGap = h.engine.getPrescription(h.now());
  assert.strictEqual(rxGap.hvRange.dawnPart.label, 'Juz 1 · halaman 1–4 & 6–11 + halaman 5');
  assert.ok(rxGap.hvRange.dawnPart.ayahRange.includes('halaman 5 · Baris 1–8'));
  assert.strictEqual(rxGap.hvRange.maghribPart.label, 'Juz 1 · halaman 12–21');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 604)]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeEnd', '604');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).sabaqCompleted, true);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    memorizedUnits: [tAyahUnit(h, 1, 1, 114, 6)]
  });
  h.engine.syncSettingsDrawerUI();
  h.setInput('inpSabaqEndAyah', '6');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).sabaqCompleted, true);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'quarter_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 3, 'sabqi', 2, 'quarter_page'),
      tLineUnit(h, 1, 4, 1, 5, 'sabqi', 1, 'quarter_page'),
      tLineUnit(h, 1, 6, 1, 7, 'sabqi', 0, 'quarter_page')
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqMode', 'half_page');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 3);
});



test('42. [REGRESI] Pemetaan Tepat Madani Mushaf (604 Hal. x 6.236 Ayat), Monotonisitas 9.060 Batas & 4 Halaman Bersama Antar-Juz', () => {
  const h = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  assert.strictEqual(h.ctx.MUSHAF_PAGE_AYAH_COUNTS.length, 604);
  assert.strictEqual(h.ctx.MUSHAF_PAGE_AYAH_COUNTS.reduce((a, b) => a + b, 0), 6236);
  assert.strictEqual(h.ctx.MUSHAF_PAGE_START_CUM[1], 0);
  assert.strictEqual(h.ctx.MUSHAF_PAGE_START_CUM[605], 6236);

  // Verifikasi bijective round-trip seluruh 6.236 ayat dan 604 halaman
  let seen = 0;
  for (let pg = 1; pg <= 604; pg += 1) {
    const ayahs = h.ctx.getAyahsOnPage(pg);
    assert.strictEqual(ayahs.length, h.ctx.MUSHAF_PAGE_AYAH_COUNTS[pg - 1]);
    for (const ref of ayahs) {
      assert.strictEqual(h.sandbox.estimatePageForSurahAyah(ref.s, ref.a), pg);
      seen += 1;
    }
  }
  assert.strictEqual(seen, 6236);

  // Verifikasi monotonisitas ketat pada seluruh 604 x 15 batas baris & ketepatan 4 halaman perbatasan Juz (62, 121, 201, 502)
  let prevStartCum = -1;
  let prevEndCum = -1;
  for (let pg = 1; pg <= 604; pg += 1) {
    for (let ln = 1; ln <= 15; ln += 1) {
      const bStart = h.ctx.formatPageLineBoundary(pg, ln, true);
      const bEnd = h.ctx.formatPageLineBoundary(pg, ln, false);
      const mStart = bStart.secondary.match(/^Juz (\d+) · (.+) (\d+)$/);
      const mEnd = bEnd.secondary.match(/^Juz (\d+) · (.+) (\d+)$/);
      assert.ok(mStart && mEnd);
    }
    const pageList = h.ctx.getAyahsOnPage(pg);
    const cFirst = h.ctx.getCumulativeAyahIndex(pageList[0].s, pageList[0].a);
    const cLast = h.ctx.getCumulativeAyahIndex(pageList[pageList.length - 1].s, pageList[pageList.length - 1].a);
    assert.ok(cFirst > prevStartCum && cLast > prevEndCum);
    prevStartCum = cFirst;
    prevEndCum = cLast;
  }

  // Halaman bersama Juz 3/4 (62), 6/7 (121), 10/11 (201), 25/26 (502)
  const assertBoundary = (pg, ln, isStart, primary, secondary) => {
    const b = h.ctx.formatPageLineBoundary(pg, ln, isStart);
    assert.strictEqual(b.primary, primary);
    assert.strictEqual(b.secondary, secondary);
  };
  assertBoundary(61, 15, false, 'Hal. 61 Baris 15', "Juz 3 · Ali 'Imran 91");
  assertBoundary(62, 1, true, 'Hal. 62 Baris 1', "Juz 3 · Ali 'Imran 92");
  assertBoundary(62, 15, false, 'Hal. 62 Baris 15', "Juz 4 · Ali 'Imran 100");
  assertBoundary(121, 1, true, 'Hal. 121 Baris 1', "Juz 6 · Al-Ma'idah 78");
  assertBoundary(121, 15, false, 'Hal. 121 Baris 15', "Juz 7 · Al-Ma'idah 83");
  assertBoundary(201, 1, true, 'Hal. 201 Baris 1', 'Juz 10 · At-Tawbah 87');
  assertBoundary(201, 15, false, 'Hal. 201 Baris 15', 'Juz 11 · At-Tawbah 93');
  assertBoundary(502, 1, true, 'Hal. 502 Baris 1', 'Juz 25 · Al-Jathiyah 33');
  assertBoundary(502, 15, false, 'Hal. 502 Baris 15', 'Juz 26 · Al-Ahqaf 5');
});

test('43. [REGRESI] Auto-Graduasi Mode 1-Juz ke priorJuzList saat Sabqi Kosong, Checkbox Dropdown, Undo/Reset & Lintas Juz', () => {
  const startMs = new Date('2026-11-16T21:20:00+07:00').getTime();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T21:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        priorJuzList: [],
        sabaqMode: 'one_page',
        sundayNewSabaq: true,
        targetRange: {
          targetJuz: 30,
          startPage: 582,
          endPage: 604,
          startSurah: 78,
          startAyah: 1,
          endSurah: 114,
          endAyah: 6
        }
      }
    }
  });

  let dayIdx = 0;
  for (let p = 582; p <= 604; p += 1) {
    h.setNow(startMs + dayIdx * 86400000);
    dayIdx += 1;
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).targetCompleted, true);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 7);
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);

  for (let i = 0; i < 6; i += 1) {
    h.setNow(startMs + dayIdx * 86400000);
    dayIdx += 1;
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 6 - i);
    assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  }

  h.setNow(startMs + dayIdx * 86400000);
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 0);
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [30]);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('priorJuzCheckbox_30').checked, true);
  assert.strictEqual(h.el('priorJuzDropdownText').textContent, 'Juz 30');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  h.click('undoBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('priorJuzCheckbox_30').checked, false);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  h.click('gatePassBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [30]);
  h.click('resetTodayBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [30]);

  // 5. Pindah ke target Juz 29 tidak menghapus Juz 30 dari Manzil
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqTargetJuz', '29');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [30]);
  assert.ok(h.ctx.getLVManzilContext(h.getState()).pool.includes(582) && h.ctx.getLVManzilContext(h.getState()).pool.includes(604));

  // 6. Uji checkbox dropdown: Pilih Semua, Uncheck manual tidak dipaksa re-add, & tutup klik luar
  h.click('priorJuzDropdownBtn');
  assert.strictEqual(h.el('priorJuzPopover').classList.contains('hidden'), false);
  h.click('priorJuzSelectAllBtn');
  assert.strictEqual(h.getState().priorJuzList.length, 30);
  assert.strictEqual(h.el('priorJuzDropdownText').textContent, 'Semua 30 Juz');
  h.click('priorJuzClearAllBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  assert.strictEqual(h.el('priorJuzDropdownText').textContent, 'Belum dipilih');

  h.click('priorJuzCheckbox_1');
  h.click('priorJuzCheckbox_2');
  h.click('priorJuzCheckbox_29');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [1, 2, 29]);
  assert.strictEqual(h.el('priorJuzDropdownText').textContent, 'Juz 1–2, 29');
  assert.strictEqual(h.el('priorJuzPopover').classList.contains('hidden'), false);
  h.document.dispatchEvent({ type: 'click', target: h.document.body });
  assert.strictEqual(h.el('priorJuzPopover').classList.contains('hidden'), true);

  // 7. Pastikan Juz 3 dalam ayah mode dengan batas halaman bersama (Page 62 untuk 3:92) lulus setelah 7 hari Sabqi
  h.setNow('2026-11-16T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    sabaqMode: 'ayah',
    ayahsPerDay: 5,
    sundayNewSabaq: true,
    targetRange: tRangeFromJuz(h, 3),
    memorizedUnits: [tAyahUnit(h, 2, 253, 3, 91, 'manzil', 7)]
  });
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).targetCompleted, true);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
  const j3StartMs = new Date('2026-11-17T21:20:00+07:00').getTime();
  for (let d = 0; d < 6; d += 1) {
    h.setNow(j3StartMs + (d * 86400000));
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
    assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  }
  h.setNow(j3StartMs + (6 * 86400000));
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 0);
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [3]);
});

test('44. [REGRESI] Quran Reader Mushaf 15-Baris, Urutan Multi-Surah (Hal. 293 & 604) & Sorotan Baris Tepat Manzil/Sabqi/Sabaq/Maghrib', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        manzilCursor: { kind: 'page', value: 1 },
        lvMaghribEnabled: true,
        lvPace: 20,
        primarySubStep: 0,
        sabaqMode: 'half_page',
        memorizedUnits: [
          { kind: 'line', startLineIdx: 1, endLineIdx: 300, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          { kind: 'line', startLineIdx: 301, endLineIdx: 308, status: 'sabqi', sabqiPasses: 2, unitMode: 'half_page' },
          { kind: 'line', startLineIdx: 309, endLineIdx: 315, status: 'sabqi', sabqiPasses: 1, unitMode: 'half_page' },
          { kind: 'line', startLineIdx: 316, endLineIdx: 323, status: 'sabqi', sabqiPasses: 0, unitMode: 'half_page' }
        ]
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 1. Langkah 0 (Manzil Subuh: Hal. 1–10 dari pool 1..21 dengan Maghrib split Hal. 11–21)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '1');
  const p1Ayahs = h.el('quranAyahList').querySelectorAll('.quran-ayah');
  assert.strictEqual(p1Ayahs.length, 7);
  assert.strictEqual(p1Ayahs.every((n) => n.classList.contains('is-current')), true);

  // Buka Hal. 11 (bagian Manzil Maghrib, BUKAN Manzil Subuh) -> tidak boleh tersorot!
  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '11');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  const p11Lines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
  assert.strictEqual(p11Lines.length, 15);
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.is-current, .is-current-line').length, 0);

  // Dropdown Loncat Kepada Target di dalam modal pencarian kembali ke Hal. 1
  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranTargetPicker', '0');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranPagePicker').value, '1');
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  // 2. Langkah 1 (Sabqi: Hal. 22 penuh + Hal. 23 Atas Baris 1–8, membelah ayat 2:150 tepat antara Baris 8 dan Baris 9)
  h.engine.setState({ primarySubStep: 1 });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '22');
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-current-line').length, 15);
  assert.strictEqual(h.el('quranBottomPageBar'), undefined);
  const headerChildren = h.el('quranNextPageBtn').parentElement.children;
  assert.strictEqual(headerChildren[0].id, 'quranNextPageBtn');
  assert.strictEqual(headerChildren[1].id, 'quranHeaderSearchBtn');
  assert.strictEqual(headerChildren[2].id, 'quranHifzToggleBtn');
  assert.strictEqual(headerChildren[3].id, 'quranPrevPageBtn');
  assert.ok(htmlSource.includes('id="quranNextPageBtn" type="button" class="quran-reader-small-btn quran-header-arrow-btn" aria-label="Halaman berikutnya">‹</button>'));
  assert.ok(htmlSource.includes('id="quranPrevPageBtn" type="button" class="quran-reader-small-btn quran-header-arrow-btn" aria-label="Halaman sebelumnya">›</button>'));

  h.click('quranNextPageBtn');
  assert.strictEqual(h.el('quranPagePicker').value, '23');
  const p23SabqiLines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
  assert.strictEqual(p23SabqiLines.length, 15);
  for (let ln = 1; ln <= 15; ln += 1) {
    assert.strictEqual(p23SabqiLines[ln - 1].classList.contains('is-current-line'), ln <= 8, `Baris ${ln} salah sorot saat Sabqi`);
  }
  assert.strictEqual(p23SabqiLines[7].querySelectorAll('.quran-word.is-current').length, 2);
  assert.strictEqual(p23SabqiLines[8].querySelectorAll('.is-current').length, 0);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  // 3. Langkah 2 (Sabaq: Hal. 23 Bawah Baris 9–15 -> sorot paruh bawah Baris 9–15 termasuk paruh kedua 2:150 saja!)
  h.engine.setState({ primarySubStep: 2 });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '23');
  const p23SabaqLines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
  assert.strictEqual(p23SabaqLines.length, 15);
  for (let ln = 1; ln <= 15; ln += 1) {
    assert.strictEqual(p23SabaqLines[ln - 1].classList.contains('is-current-line'), ln >= 9, `Baris ${ln} salah sorot saat Sabaq`);
  }
  assert.strictEqual(p23SabaqLines[7].querySelectorAll('.is-current').length, 0);
  assert.strictEqual(p23SabaqLines[8].querySelectorAll('.is-current').length, 2);

  // Pastikan scroll pada mode per-halaman TIDAK menghapus atau memindahkan sorotan Hifz aktif
  const p23Sabaq = h.el('quranAyahList').querySelectorAll('.quran-ayah');
  const highlightedBefore = p23Sabaq.filter((n) => n.classList.contains('is-current')).map((n) => n.dataset.ayah);
  h.el('quranReaderScroll')._rectOverride = { top: 100, bottom: 700, left: 0, right: 400, width: 400, height: 600 };
  p23Sabaq.forEach((n, idx) => {
    n._rectOverride = idx === 0
      ? { top: 120, bottom: 180, left: 0, right: 400, width: 400, height: 60 }
      : { top: 200 + idx * 40, bottom: 240 + idx * 40, left: 0, right: 400, width: 400, height: 40 };
  });
  h.advanceMs(500);
  h.el('quranReaderScroll').dispatchEvent({ type: 'scroll' });
  h.flushTimeouts(250);
  const highlightedAfter = h.el('quranAyahList').querySelectorAll('.quran-ayah.is-current').map((n) => n.dataset.ayah);
  assert.deepStrictEqual(highlightedAfter, highlightedBefore);

  // 4. Verifikasi urutan 15-baris multi-surah pada Hal. 293 (17:105..111 lalu Surah 18 Heading, Basmala, 18:1..4) & Hal. 604 (3 basmala berurutan)
  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '293');
  const lines293 = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
  assert.strictEqual(lines293.length, 15);
  const idxLastIsra = lines293.findIndex((row) => row.querySelector('[data-surah="17"][data-ayah="111"]').tagName !== 'DIV');
  const idxKahfHead = lines293.findIndex((row) => row.dataset.lineType === 'surah_name');
  const idxKahfBas = lines293.findIndex((row) => row.dataset.lineType === 'basmallah');
  const idxKahf1 = lines293.findIndex((row) => row.querySelector('[data-surah="18"][data-ayah="1"]').tagName !== 'DIV');
  assert.ok(idxLastIsra >= 0 && idxLastIsra < idxKahfHead && idxKahfHead < idxKahfBas && idxKahfBas < idxKahf1);

  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '604');
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.quran-mushaf-line').length, 15);
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.quran-surah-heading').length, 3);
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.quran-basmala').length, 3);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  // 5. Saat Maghrib -> langsung membuka Manzil Maghrib (Hal. 11–20)
  h.engine.setState({ completedBlocksToday: ['primary_hifz', 'daily_dzuhur_hifz'] });
  h.setNow('2026-11-16T18:30:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '11');
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-current-line').length, 15);
});

test('45. [REGRESI] Struktur 3 Bagian Pengaturan Hafalan, Dropdown Sabaq/Manzil & Tombol Gabungan sabaqFreezeToggleBtn', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  // 1. Kedua dropdown tertutup secara default untuk menghindari kepadatan tampilan
  assert.strictEqual(h.el('sabaqDropdownBody').classList.contains('hidden'), true);
  assert.strictEqual(h.el('manzilDropdownBody').classList.contains('hidden'), true);
  assert.strictEqual(h.el('sabaqDropdownToggleBtn').getAttribute('aria-expanded'), 'false');
  assert.strictEqual(h.el('manzilDropdownToggleBtn').getAttribute('aria-expanded'), 'false');

  // 2. Buka dan tutup dropdown Sabaq serta cek tombol gabungan
  h.click('sabaqDropdownToggleBtn');
  assert.strictEqual(h.el('sabaqDropdownBody').classList.contains('hidden'), false);
  assert.strictEqual(h.el('sabaqDropdownToggleBtn').getAttribute('aria-expanded'), 'true');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').textContent, 'TAMBAH HAFALAN BARU');
  h.click('sabaqFreezeToggleBtn');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').textContent, 'TAHAN HAFALAN BARU');
  assert.ok(h.el('sabaqDropdownSummary').textContent.includes('Ditahan'));
  h.click('sabaqFreezeToggleBtn');
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').textContent, 'TAMBAH HAFALAN BARU');

  // 3. Buka dropdown Manzil dan pastikan daftar sub-bagian aktif lengkap
  h.click('manzilDropdownToggleBtn');
  assert.strictEqual(h.el('manzilDropdownBody').classList.contains('hidden'), false);
  assert.strictEqual(h.el('manzilDropdownToggleBtn').getAttribute('aria-expanded'), 'true');
  assert.ok(h.el('manzilDropdownSummary').textContent.includes('10 Hal/Hari'));
  h.click('sabaqDropdownToggleBtn');
  h.click('manzilDropdownToggleBtn');
  assert.strictEqual(h.el('sabaqDropdownBody').classList.contains('hidden'), true);
  assert.strictEqual(h.el('manzilDropdownBody').classList.contains('hidden'), true);
});

test('46. [MUSHAF 15-BARIS] Sorotan Tepat 1/4 & 1/2 Halaman (Baris 1–4/5–8/9–12/13–15 & 1–8/9–15), Pembelahan Ayat, Hal. 1–2 (8 Baris) & Mode Ayat', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  let fetchCalls = 0;
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        primarySubStep: 2,
        sabaqMode: 'quarter_page'
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) {
        fetchCalls += 1;
        return { ok: true, status: 200, async text() { return mushafJson; } };
      }
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  const snapshotDomainBoundaries = () => ({
    bounds1: h.ctx.getPageLineBounds(1),
    bounds2: h.ctx.getPageLineBounds(2),
    bounds23: h.ctx.getPageLineBounds(23),
    bounds582: h.ctx.getPageLineBounds(582),
    res1: h.ctx.resolveMushafLineRangeForPage(1, 1, 8),
    res23: h.ctx.resolveMushafLineRangeForPage(23, 5, 8),
    bAyah23End8: h.ctx.getMushafLineBoundaryAyah(23, 8, false),
    bAyah23Start9: h.ctx.getMushafLineBoundaryAyah(23, 9, true),
    find150Start: h.ctx.findMushafAyahLine(23, 2, 150, true),
    find150End: h.ctx.findMushafAyahLine(23, 2, 150, false),
    find78Start: h.ctx.findMushafAyahLine(582, 78, 1, true),
    ref23_8: h.ctx.getBoundaryRefForPageLine(23, 8, false),
    pStart582: h.ctx.getPartialStartLine({ page: 582, from: { s: 78, a: 1 } }),
    pEnd23: h.ctx.getPartialEndLine({ page: 23, to: { s: 2, a: 150 } }),
    sabqiBound: h.ctx.extractSabqiUnitBound(tAyahUnit(h, 2, 150, 2, 150, 'sabqi', 0), true),
    modeSwitchToAyah: h.ctx.computeModeSwitchFrontier({ hifzEnabled: true, sabaqMode: 'quarter_page', targetRange: h.ctx.getDefaultTargetRange(), memorizedUnits: [tLineUnit(h, 1, 2, 23, 8, 'manzil', 7)] }, 'ayah'),
    modeSwitchFromAyah: h.ctx.computeModeSwitchFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: h.ctx.getDefaultTargetRange(), memorizedUnits: [tAyahUnit(h, 1, 1, 2, 150, 'manzil', 7)] }, 'quarter_page'),
    activeTarget: h.ctx.getActiveQuranHifzTarget(h.now())
  });

  // Verifikasi kalkulasi domain tetap identik sebelum vs. sesudah fetch('quran-mushaf.json') selesai
  assert.strictEqual(fetchCalls, 0);
  const realMapBeforeFetch = snapshotDomainBoundaries();
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);
  const synthBeforeFetch = snapshotDomainBoundaries();
  h.ctx.setMushafLineMapFromPagesForTest(null);

  // Muat aset mushaf sekali
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(fetchCalls, 1);
  assert.deepStrictEqual(snapshotDomainBoundaries(), realMapBeforeFetch);

  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);
  assert.deepStrictEqual(snapshotDomainBoundaries(), synthBeforeFetch);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  // 1. Uji semua 4 slot 1/4 halaman pada Hal. 23 (15 baris, ayat 2:150 terbelah antara baris 8 & 9)
  const quarterExpected = [
    [0, [1, 2, 3, 4], 2, 146, 2, 148],
    [1, [5, 6, 7, 8], 2, 149, 2, 150],
    [2, [9, 10, 11, 12], 2, 150, 2, 152],
    [3, [13, 14, 15], 2, 152, 2, 153]
  ];
  for (const [slot, expectedLines, _sS, sA, _fS, fA] of quarterExpected) {
    h.engine.setState({
      primarySubStep: 2,
      sabaqMode: 'quarter_page',
      memorizedUnits: slot === 0
        ? [tFullPages(h, 1, 22)]
        : [tLineUnit(h, 1, 2, 23, [0, 4, 8, 12][slot], 'manzil', 7)]
    });
    h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    const lines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
    assert.strictEqual(lines.length, 15);
    const activeLines = lines.filter((el) => el.classList.contains('is-current-line')).map((el) => Number(el.dataset.line));
    assert.deepStrictEqual(activeLines, expectedLines, `Sorotan 1/4 halaman slot ${slot} tidak cocok`);

    if (slot === 1) {
      assert.strictEqual(lines[7].querySelectorAll('.quran-word.is-current').length, 2);
      assert.strictEqual(lines[8].querySelectorAll('.is-current').length, 0);
    } else if (slot === 2) {
      assert.strictEqual(lines[7].querySelectorAll('.is-current').length, 0);
      assert.strictEqual(lines[8].querySelectorAll('.is-current').length, 2);
    }

    const bStart = h.ctx.formatPageLineBoundary(23, expectedLines[0], true);
    const bEnd = h.ctx.formatPageLineBoundary(23, expectedLines[expectedLines.length - 1], false);
    assert.strictEqual(bStart.secondary, `Juz 2 · Al-Baqarah ${sA}`);
    assert.strictEqual(bEnd.secondary, `Juz 2 · Al-Baqarah ${fA}`);
    assert.strictEqual(bStart.primary, `Hal. 23 Baris ${expectedLines[0]}`);
    assert.strictEqual(bEnd.primary, `Hal. 23 Baris ${expectedLines[expectedLines.length - 1]}`);
    h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  }

  // 2. Uji 1/2 halaman Atas (1..8) dan Bawah (9..15) pada Hal. 23
  for (const [slot, expectedLines] of [[0, [1, 2, 3, 4, 5, 6, 7, 8]], [1, [9, 10, 11, 12, 13, 14, 15]]]) {
    h.engine.setState({
      primarySubStep: 2,
      sabaqMode: 'half_page',
      memorizedUnits: slot === 0 ? [tFullPages(h, 1, 22)] : [tLineUnit(h, 1, 2, 23, 8, 'manzil', 7)]
    });
    h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    const lines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
    const activeLines = lines.filter((el) => el.classList.contains('is-current-line')).map((el) => Number(el.dataset.line));
    assert.deepStrictEqual(activeLines, expectedLines);
    h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  }

  // 3. Uji halaman pembuka 8 baris (Hal. 1 & Hal. 2) pada mode 1/4, 1/2, & 1 halaman:
  // pastikan batas MULAI-SELESAI tidak pernah menyebut baris fiktif 9-15 dan cocok 1:1 dengan baris yang disorot di Pembaca.
  const expectedOpenBoundaries = {
    1: {
      quarter: [[2, 3], [4, 5], [6, 7], [8, 8]],
      half: [[2, 5], [6, 8]]
    },
    2: {
      quarter: [[3, 4], [5, 5], [6, 7], [8, 8]],
      half: [[3, 5], [6, 8]]
    }
  };
  for (const pg of [1, 2]) {
    const seenQuarterLines = [];
    for (let q = 0; q < 4; q += 1) {
      const prevDivEnd = q > 0 ? h.ctx.getPageDivisionLineRange(pg, 'quarter_page', q - 1).endLine : 0;
      const units = pg === 1
        ? (q === 0 ? [] : [tLineUnit(h, 1, 2, 1, prevDivEnd, 'manzil', 7)])
        : (q === 0 ? [tFullPages(h, 1, pg - 1)] : [tLineUnit(h, 1, 2, pg, prevDivEnd, 'manzil', 7)]);
      h.engine.setState({ primarySubStep: 2, sabaqMode: 'quarter_page', memorizedUnits: units });
      h.engine.render();
      const [expS, expE] = expectedOpenBoundaries[pg].quarter[q];
      assert.strictEqual(h.el('subStepStartVal').textContent, `Hal. ${pg} Baris ${expS}`);
      assert.strictEqual(h.el('subStepFinishVal').textContent, `Hal. ${pg} Baris ${expE}`);
      h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
      const lines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
      assert.strictEqual(lines.length, 8);
      const activeAyahLines = lines
        .filter((el) => el.dataset.lineType === 'ayah' && el.classList.contains('is-current-line'))
        .map((el) => Number(el.dataset.line));
      const expectedSlice = Array.from({ length: expE - expS + 1 }, (_, idx) => expS + idx);
      assert.deepStrictEqual(activeAyahLines, expectedSlice, `Hal. ${pg} 1/4 slot ${q} salah sorot`);
      activeAyahLines.forEach((ln) => {
        assert.strictEqual(seenQuarterLines.includes(ln), false, `Hal. ${pg} baris ${ln} tumpang tindih`);
        seenQuarterLines.push(ln);
      });
      h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    }
    const expectedAyahLines = pg === 1 ? [2, 3, 4, 5, 6, 7, 8] : [3, 4, 5, 6, 7, 8];
    assert.deepStrictEqual(seenQuarterLines, expectedAyahLines);

    const seenHalfLines = [];
    for (let hf = 0; hf < 2; hf += 1) {
      const prevDivEnd = hf > 0 ? h.ctx.getPageDivisionLineRange(pg, 'half_page', 0).endLine : 0;
      const units = pg === 1
        ? (hf === 0 ? [] : [tLineUnit(h, 1, 2, 1, prevDivEnd, 'manzil', 7)])
        : (hf === 0 ? [tFullPages(h, 1, pg - 1)] : [tLineUnit(h, 1, 2, pg, prevDivEnd, 'manzil', 7)]);
      h.engine.setState({ primarySubStep: 2, sabaqMode: 'half_page', memorizedUnits: units });
      h.engine.render();
      const [expS, expE] = expectedOpenBoundaries[pg].half[hf];
      assert.strictEqual(h.el('subStepStartVal').textContent, `Hal. ${pg} Baris ${expS}`);
      assert.strictEqual(h.el('subStepFinishVal').textContent, `Hal. ${pg} Baris ${expE}`);
      h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
      const activeAyahLines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line')
        .filter((el) => el.dataset.lineType === 'ayah' && el.classList.contains('is-current-line'))
        .map((el) => Number(el.dataset.line));
      const expectedSlice = Array.from({ length: expE - expS + 1 }, (_, idx) => expS + idx);
      assert.deepStrictEqual(activeAyahLines, expectedSlice, `Hal. ${pg} 1/2 slot ${hf} salah sorot`);
      activeAyahLines.forEach((ln) => seenHalfLines.push(ln));
      h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    }
    assert.deepStrictEqual(seenHalfLines, expectedAyahLines);

    h.engine.setState({ primarySubStep: 2, sabaqMode: 'one_page', memorizedUnits: pg === 1 ? [] : [tFullPages(h, 1, pg - 1)] });
    h.engine.render();
    assert.strictEqual(h.el('subStepStartVal').textContent, `Hal. ${pg} Baris 1`);
    assert.strictEqual(h.el('subStepFinishVal').textContent, `Hal. ${pg} Baris 8`);
  }

  const p2Switch = h.ctx.computeModeSwitchFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: h.ctx.getDefaultTargetRange(), memorizedUnits: [tAyahUnit(h, 1, 1, 2, 3, 'manzil', 7)] }, 'half_page');
  assert.strictEqual(p2Switch.subSlot, 1);
  h.engine.setState({ sabaqMode: 'quarter_page', memorizedUnits: [tFullPages(h, 1, 1)] });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.deepStrictEqual(h.el('selSabaqQuarterSlot').options.map((o) => o.textContent), ['Baris 3–4', 'Baris 5', 'Baris 6–7', 'Baris 8']);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  assert.strictEqual(h.ctx.parseSabqiPageLineSpan, undefined);
  assert.deepStrictEqual(
    h.ctx.getSabqiUnitLineRange(tLineUnit(h, 1, 2, 1, 5, 'sabqi', 0, 'half_page')),
    { startLine: 2, endLine: 5 }
  );
  assert.deepStrictEqual(
    h.ctx.getSabqiUnitLineRange(tLineUnit(h, 2, 5, 2, 5, 'sabqi', 0, 'quarter_page')),
    { startLine: 5, endLine: 5 }
  );

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    sabaqMode: 'quarter_page',
    sundayNewSabaq: true,
    memorizedUnits: []
  });
  const base46Ms = new Date('2026-11-16T21:20:00+07:00').getTime();
  const expectedPartialTrace = {
    7: [{ page: 1, label: 'Baris 2–3' }],
    8: [{ page: 1, label: 'Baris 2–5' }],
    9: [{ page: 1, label: 'Baris 2–7' }],
    10: [],
    11: [{ page: 2, label: 'Baris 3–4' }],
    12: [{ page: 2, label: 'Baris 3–5' }],
    13: [{ page: 2, label: 'Baris 3–7' }],
    14: []
  };
  for (let d = 0; d < 15; d += 1) {
    h.setNow(base46Ms + d * 86400000);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    if (Object.prototype.hasOwnProperty.call(expectedPartialTrace, d)) {
      const lv = h.ctx.getLVManzilContext(h.getState());
      assert.deepStrictEqual(
        Array.from(lv.partials).map((p) => ({ page: p.page, label: p.label })),
        expectedPartialTrace[d],
        `Konservasi Hal. 1-2 salah pada hari indeks ${d}`
      );
      if (d >= 10 && d < 14) assert.deepStrictEqual(Array.from(lv.pool), [1]);
      if (d === 14) assert.deepStrictEqual(Array.from(lv.pool), [1, 2]);
    }
  }

  // 4. Uji mode Ayat (Sabaq 2:150 saja, 1 ayat) -> menyorot kata 2:150 pada baris 8 & 9 tanpa menyorot 2:149 atau 2:151
  // [FIX-TEST46-RESET-DAYTIME] Kembalikan waktu ke 05:10 dan bersihkan presleep_gate pasca-simulasi 15 hari
  // agar Pembaca membuka Langkah 3 (Sabaq Hal. 23), bukan pratinjau besok Langkah 1 (Manzil Hal. 1).
  h.setNow('2026-11-16T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    primarySubStep: 2,
    sabaqMode: 'ayah',
    ayahsPerDay: 1,
    memorizedUnits: [tAyahUnit(h, 1, 1, 2, 149)]
  });

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
  const linesAy = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
  assert.strictEqual(linesAy[7].classList.contains('is-current-line'), true);
  assert.strictEqual(linesAy[8].classList.contains('is-current-line'), true);
  assert.strictEqual(linesAy[6].querySelectorAll('.is-current').length, 0);
  assert.strictEqual(linesAy[9].querySelectorAll('.is-current').length, 0);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  const pToAy = h.ctx.computeModeSwitchFrontier({ hifzEnabled: true, sabaqMode: 'quarter_page', targetRange: h.ctx.getDefaultTargetRange(), memorizedUnits: [tLineUnit(h, 1, 2, 23, 8, 'manzil', 7)] }, 'ayah');
  assert.strictEqual(pToAy.surahNum, 2);
  assert.strictEqual(pToAy.startAyah, 150);
  const pToQ = h.ctx.computeModeSwitchFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: h.ctx.getDefaultTargetRange(), memorizedUnits: [tAyahUnit(h, 1, 1, 2, 150)] }, 'quarter_page');
  assert.strictEqual(pToQ.subSlot, 2);
});

test('47. [AUDIT HIGHLIGHT] getSabqiUnitCumRanges, getPartialSpanCumRanges, Urutan lineRanges, Campuran Ayah+Baris & Multi-Halaman ayahCumRanges', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  const qItem = h.ctx.getSabqiUnitCumRanges(tLineUnit(h, 23, 5, 23, 8, 'sabqi', 0, 'quarter_page'));
  assert.strictEqual(qItem.length, 1);
  assert.ok(qItem[0].startCum <= qItem[0].endCum);

  const ayCross = h.ctx.getSabqiUnitCumRanges(tAyahUnit(h, 65, 10, 66, 2, 'sabqi', 0));
  assert.deepStrictEqual(ayCross, [{
    startCum: h.ctx.getCumulativeAyahIndex(65, 10),
    endCum: h.ctx.getCumulativeAyahIndex(66, 2)
  }]);

  // 2. Uji langsung getPartialSpanCumRanges untuk from/to dan startLine/endLine
  const psAyah = h.ctx.getPartialSpanCumRanges({ page: 603, from: { s: 109, a: 1 }, to: { s: 111, a: 2 } });
  assert.deepStrictEqual(psAyah, [{
    startCum: h.ctx.getCumulativeAyahIndex(109, 1),
    endCum: h.ctx.getCumulativeAyahIndex(111, 2)
  }]);
  const psLines = h.ctx.getPartialSpanCumRanges({ page: 23, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' });
  assert.strictEqual(psLines.length, 1);
  assert.ok(psLines[0].startCum === h.ctx.getCumulativeAyahIndex(2, 146) && psLines[0].endCum === h.ctx.getCumulativeAyahIndex(2, 150));

  // 3. Uji getPagesAndPartialsHighlight mengurutkan lineRanges sehingga partial page awal (Hal. 1) menjadi targetPage (bukan Hal. 2)
  const hlSorted = h.ctx.getPagesAndPartialsHighlight([2, 3], [{ page: 1, startLine: 1, endLine: 4, label: 'Baris 1–4' }]);
  assert.strictEqual(hlSorted.lineRanges[0].page, 1);
  assert.strictEqual(hlSorted.lineRanges[0].endLine, 4);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    primarySubStep: 0,
    manzilCursor: { kind: 'page', value: 2 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 2, 4, 'manzil', 7),
      ...[5, 6, 7, 8, 9, 10, 11].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '1');
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    primarySubStep: 1,
    sabaqMode: 'half_page',
    memorizedUnits: [
      tFullPages(h, 1, 21),
      tAyahUnit(h, 2, 142, 2, 145, 'sabqi', 1),
      tLineUnit(h, 23, 1, 23, 8, 'sabqi', 0, 'half_page')
    ]
  });
  const mixedTarget = h.ctx.getActiveQuranHifzTarget(h.now());
  assert.strictEqual(mixedTarget.targetPage, 22);
  assert.strictEqual(mixedTarget.firstRef.s, 2);
  assert.strictEqual(mixedTarget.firstRef.a, 142);

  h.engine.setState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    primarySubStep: 2,
    sabaqMode: 'ayah',
    ayahsPerDay: 8,
    memorizedUnits: [tAyahUnit(h, 1, 1, 2, 142)]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '22');
  assert.strictEqual(h.el('quranTargetPicker')._cselectTrigger.classList.contains('is-selected'), true);
  h.click('quranNextPageBtn');
  assert.strictEqual(getQuranDisplayedPage(h), '23');
  assert.strictEqual(h.el('quranTargetPicker')._cselectTrigger.classList.contains('is-selected'), true);
  assert.deepStrictEqual(hlSorted, {
    lineRanges: [
      { page: 1, startLine: 1, endLine: 4 },
      { page: 2, startLine: 1, endLine: 15 },
      { page: 3, startLine: 1, endLine: 15 }
    ],
    ayahCumRanges: []
  });
  assert.deepStrictEqual(h.ctx.getSabaqHighlight(h.getState()), {
    lineRanges: [],
    ayahCumRanges: [{
      startCum: h.ctx.getCumulativeAyahIndex(2, 143),
      endCum: h.ctx.getCumulativeAyahIndex(2, 150)
    }]
  });
});

test('48. [REGRESI UI READER] Header Fullscreen, Search Modal (Loncat Kepada Target, Escape/Backdrop), Anti-Crop Auto-Fit & Sumber QUL di Sistem', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        priorJuzList: [1]
      },
      rutinitas_quran_reader_v1: JSON.stringify({ lastRead: { surah: 2, ayah: 146 }, fontSize: 42 })
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 1. Verifikasi penempatan Sumber QUL di bagian akhir panel 04 · Tampilan & Pengaturan, dan label Loncat Kepada Target
  const sysIdx = htmlSource.indexOf('data-cat-panel="system"');
  const storageIdx = htmlSource.indexOf('id="storageEngineStatus"', sysIdx);
  const sysEndIdx = htmlSource.indexOf('</section>', sysIdx);
  const qulIdx = htmlSource.indexOf('id="quranSourceAttribution"');
  assert.ok(sysIdx >= 0 && storageIdx > sysIdx && qulIdx > storageIdx && qulIdx < sysEndIdx);
  assert.strictEqual(htmlSource.indexOf('Sumber: QUL · KFGQPC V2', htmlSource.indexOf('id="quranReader"')), -1);
  assert.ok(htmlSource.includes('id="quranTargetPicker"'));
  assert.ok(htmlSource.includes('id="quranSwipePeek"'));
  assert.strictEqual(htmlSource.includes('Lompat ke ayat atau halaman'), false);
  assert.strictEqual(htmlSource.includes('id="quranPageJumpInput"'), false);
  assert.strictEqual(htmlSource.includes('id="quranActiveTargetBtn"'), false);

  // 2. Buka reader & verifikasi header menampilkan halaman, Surah:Ayah, sisi Kanan/Kiri, dan Aktif: Manzil, serta peek idle tersembunyi
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.match(h.el('quranHeaderPrimary').textContent, /^Hal\. \d+ · .+ \d+:\d+$/);
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 1 · Kanan · Aktif: Manzil');
  assert.strictEqual(h.el('quranReaderScroll').classList.contains('is-zoomed'), false);
  assert.strictEqual(h.el('quranSwipePeek').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranSwipePeek').getAttribute('aria-hidden'), 'true');
  assert.strictEqual(h.el('quranJumpInput').getAttribute('placeholder'), 'Ayat / Surah,ayat');

  // 3. Simulasikan viewport sempit (scrollWidth > clientWidth) dan pastikan fitQuranMushafLines mengecilkan --quran-mushaf-fit tanpa is-zoomed
  assert.ok(htmlSource.includes('.quran-reader-shell {\n      width: 100%;\n      max-width: 100%;'));
  assert.strictEqual(h.el('quranAyahList').classList.contains('is-opening-page'), true);
  assert.strictEqual(h.el('quranAyahList').classList.contains('is-full-page'), false);

  const scrollEl = h.el('quranReaderScroll');
  scrollEl.clientWidth = 340;
  const ayahLines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-ayah-line');
  ayahLines.forEach((lineEl, idx) => {
    lineEl.clientWidth = 340;
    lineEl.scrollWidth = idx === 0 ? 450 : 340;
  });
  h.ctx.fitQuranMushafLines();
  const fittedRatio = Number(h.el('quranAyahList').style['--quran-mushaf-fit']);
  assert.ok(fittedRatio > 0.32 && fittedRatio < 0.64);
  assert.strictEqual(scrollEl.classList.contains('is-zoomed'), false);

  // 3b. Verifikasi halaman 15-baris (Hal. 19) memakai .is-full-page dan menskalakan --quran-mushaf-base untuk 393x852 & tablet 768x1024
  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '19');
  assert.strictEqual(h.el('quranAyahList').classList.contains('is-full-page'), true);
  assert.strictEqual(h.el('quranAyahList').classList.contains('is-opening-page'), false);

  const lines19 = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-ayah-line');
  lines19.forEach((lineEl) => {
    lineEl.clientWidth = 375;
    lineEl.scrollWidth = 375;
  });
  scrollEl.clientWidth = 381;
  scrollEl.clientHeight = 725;
  h.ctx.fitQuranMushafLines();
  const phoneBasePx = parseFloat(h.el('quranAyahList').style['--quran-mushaf-base']);
  assert.ok(phoneBasePx > 38, `Font dasar ponsel seharusnya >38px, dapat ${phoneBasePx}`);
  assert.strictEqual(h.el('quranAyahList').style['--quran-mushaf-fit'], '0.64');

  scrollEl.clientWidth = 756;
  scrollEl.clientHeight = 896;
  h.ctx.fitQuranMushafLines();
  const tabletBasePx = parseFloat(h.el('quranAyahList').style['--quran-mushaf-base']);
  assert.ok(tabletBasePx > 48, `Font dasar tablet seharusnya >48px, dapat ${tabletBasePx}`);

  // 4. Uji Escape berlapis: customSelectPopover -> quranSearchOverlay -> quranReader
  h.click('quranHeaderSearchBtn');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), false);
  h.el('quranPagePicker')._cselectTrigger.click();
  assert.strictEqual(h.el('customSelectPopover').classList.contains('hidden'), false);

  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('customSelectPopover').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), false);
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), false);

  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), false);

  // Klik backdrop menutup modal pencarian tanpa menutup reader
  h.click('quranHeaderSearchBtn');
  h.el('quranSearchOverlay').click();
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), false);

  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), true);

  // 5. Hanya simpan halaman jika merupakan target; menelusuri halaman non-target (Hal. 293 / Hal. 500)
  // tidak menimpa posisi target terakhir, dan saat membuka reader kembali langsung menampilkan target terakhir (termasuk setelah reload)
  let hr = h;
  hr.engine.setState({
    primarySubStep: 0,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(hr, 5, 5, 'sabqi', 3),
      tLineUnit(hr, 12, 1, 12, 8, 'sabqi', 2, 'half_page'),
      tAyahUnit(hr, 2, 142, 2, 145, 'sabqi', 1),
      tFullPages(hr, 23, 24, 'manzil', 7)
    ]
  });

  hr.ctx.saveState(hr.getState());
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(hr), '1');

  // Buka Hal. 12 (bagian dari Manzil Juz 1) -> lastTargetPage tersimpan sebagai 12
  hr.click('quranHeaderSearchBtn');
  hr.pickCustomSelect('quranPagePicker', '12');
  assert.strictEqual(JSON.parse(hr.storageMap.get('rutinitas_quran_reader_v1')).lastTargetPage, 12);

  // Buka Hal. 293 (bukan target Manzil Juz 1) -> lastTargetPage tetap 12 (tidak tertimpa 293)
  hr.click('quranHeaderSearchBtn');
  hr.pickCustomSelect('quranPagePicker', '293');
  assert.strictEqual(hr.el('quranPagePicker').value, '293');
  assert.strictEqual(JSON.parse(hr.storageMap.get('rutinitas_quran_reader_v1')).lastTargetPage, 12);

  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(hr.el('quranReader').classList.contains('hidden'), true);

  // Kembali ke Al-Qur'an -> langsung menampilkan target terakhir dilihat (Hal. 12), bukan Hal. 293 atau Hal. 1
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(hr), '12');

  // Buka non-target lagi lalu reload penuh -> saat membuka Al-Qur'an tetap langsung menampilkan Hal. 12
  hr.click('quranHeaderSearchBtn');
  hr.pickCustomSelect('quranPagePicker', '500');
  assert.strictEqual(JSON.parse(hr.storageMap.get('rutinitas_quran_reader_v1')).lastTargetPage, 12);
  hr = hr.reload();
  hr.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(hr), '12');
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Pindah ke Langkah 2 (Sabqi dengan 3 rentang berbeda) -> target berubah -> otomatis buka rentang ke-1 (Hal. 5),
  // pilih rentang ke-2 (Hal. 12) lewat dropdown quranTargetPicker, lalu jelajah ke Hal. 500 (non-target) ->
  // keluar & buka lagi tetap menampilkan target terakhir dilihat (Hal. 12)
  hr.engine.setState({ primarySubStep: 1 });
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(hr), '5');
  hr.click('quranHeaderSearchBtn');
  const spanOpts = hr.el('quranTargetPicker').options.filter((o) => o.value !== '' && (!o.dataset || o.dataset.targetKind === 'active'));
  assert.strictEqual(spanOpts.length, 3);
  const otherOpts = hr.el('quranTargetPicker').options.filter((o) => o.dataset && o.dataset.targetKind === 'other');
  assert.ok(otherOpts.some((o) => o.textContent.includes('Manzil') && o.textContent.includes('Tidak disorot')));
  assert.ok(otherOpts.some((o) => o.textContent.includes('Sabaq') && o.textContent.includes('Tidak disorot')));
  hr.pickCustomSelect('quranTargetPicker', '1');
  assert.strictEqual(hr.el('quranPagePicker').value, '12');
  hr.click('quranHeaderSearchBtn');
  hr.pickCustomSelect('quranTargetPicker', '2');
  assert.strictEqual(hr.el('quranPagePicker').value, '22');
  hr.click('quranHeaderSearchBtn');
  hr.pickCustomSelect('quranTargetPicker', '1');
  assert.strictEqual(hr.el('quranPagePicker').value, '12');
  hr.click('quranHeaderSearchBtn');
  hr.pickCustomSelect('quranPagePicker', '500');
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(hr), '12');
});

test('49. [REGRESI] BUG-SCHED-1..3, startGated Editor Decoupling, Juz-Switch Confirmation (BUG-PROG-1) & Out-of-Order Sabqi (BUG-PROG-2)', () => {
  // 1. BUG-SCHED-1 & startGated editor decoupling
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T08:55:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        completedBlocksToday: ['primary_hifz']
      }
    }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.click('openUnifiedBlockEditorBtn');
  assert.strictEqual(h.el('toggleUnifiedHifzBtn').textContent, 'Hafalan');
  assert.strictEqual(h.el('toggleUnifiedCommuteBtn').textContent, 'Perjalanan');
  assert.strictEqual(h.el('unifiedTimerRow').classList.contains('hidden'), false);
  assert.strictEqual(h.el('toggleUnifiedStartGatedBtn').disabled, false);

  // Durasi Tetap + Geser otomatis + Timer Otomatis Ikut Jam
  h.setInput('inpUnifiedTitle', 'Belajar Tetap Auto');
  h.setInput('inpUnifiedFixedTime', '09:00');
  h.setInput('inpUnifiedWindowMins', '60');
  h.click('toggleUnifiedFlexBtn');
  h.click('toggleUnifiedStartGatedBtn');
  assert.strictEqual(h.el('unifiedTimerRow').classList.contains('hidden'), true);
  h.click('saveUnifiedBlockBtn');

  // Durasi Tetap + Geser otomatis + Timer Mulai Manual
  h.click('openUnifiedBlockEditorBtn');
  h.setInput('inpUnifiedTitle', 'Belajar Tetap Manual');
  h.setInput('inpUnifiedFixedTime', '10:30');
  h.setInput('inpUnifiedWindowMins', '60');
  h.click('toggleUnifiedFlexBtn');
  assert.strictEqual(h.el('unifiedTimerRow').classList.contains('hidden'), false);
  h.setInput('inpUnifiedTimerMins', '45');
  h.click('saveUnifiedBlockBtn');

  // Durasi Fleksibel + Tetap pada jam + Otomatis Ikut Jam
  h.click('openUnifiedBlockEditorBtn');
  h.setInput('inpUnifiedTitle', 'Fleksibel Strict Auto');
  h.setInput('inpUnifiedFixedTime', '20:30');
  h.setInput('inpUnifiedWindowMins', '60');
  h.setInput('selUnifiedConflictPolicy', 'strict');
  h.click('toggleUnifiedStartGatedBtn');
  h.click('saveUnifiedBlockBtn');
  const strictFlexSaved = h.getState().customRoutines.find((r) => r.title === 'Fleksibel Strict Auto');
  assert.strictEqual(strictFlexSaved.isFlexible, true);
  assert.strictEqual(strictFlexSaved.conflictPolicy, 'strict');
  assert.strictEqual(strictFlexSaved.startGated, false);

  // Durasi Fleksibel + Lewati saat sibuk
  h.click('openUnifiedBlockEditorBtn');
  h.setInput('inpUnifiedTitle', 'Fleksibel Skip Trim');
  h.setInput('inpUnifiedFixedTime', '18:00');
  h.setInput('inpUnifiedWindowMins', '60');
  h.setInput('selUnifiedConflictPolicy', 'skip_if_busy');
  h.click('toggleUnifiedStartGatedBtn');
  h.click('saveUnifiedBlockBtn');
  const skipTrimSaved = h.getState().customRoutines.find((r) => r.title === 'Fleksibel Skip Trim');
  assert.strictEqual(skipTrimSaved.isFlexible, true);
  assert.strictEqual(skipTrimSaved.conflictPolicy, 'skip_if_busy');
  assert.strictEqual(skipTrimSaved.startGated, false);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Isolated checks: Fleksibel+Strict trim (20:30->21:15), Fleksibel+Skip trim (18:00->18:40), & <10m duration non-inflation
  const hIso = createHifzHarness({
    fixedNowIso: '2026-11-16T18:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        completedBlocksToday: ['primary_hifz'],
        customRoutines: [
          strictFlexSaved,
          skipTrimSaved,
          { id: 'strict_1840', title: 'Strict 1840', anchor: { type: 'fixed', time: '18:40' }, windowMins: 30, durationMins: 30, isFlexible: false, startGated: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'short_flex', title: 'Short 6m', anchor: { type: 'fixed', time: '19:20' }, windowMins: 20, durationMins: 6, isFlexible: true, startGated: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'late_push', title: 'Late Push', anchor: { type: 'fixed', time: '20:05' }, windowMins: 40, durationMins: 40, isFlexible: true, startGated: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
        ]
      }
    }
  });
  const schedIso = hIso.engine.getSchedule(new Date('2026-11-16T18:00:00+07:00'));
  const isoStrictFlex = schedIso.blocks.find((b) => b.title === 'Fleksibel Strict Auto');
  const isoSkipTrim = schedIso.blocks.find((b) => b.title === 'Fleksibel Skip Trim');
  const isoShort = schedIso.blocks.find((b) => b.id === 'short_flex');
  assert.strictEqual(isoStrictFlex.start, '20:30');
  assert.strictEqual(isoStrictFlex.end, '21:15');
  assert.strictEqual(isoStrictFlex.windowMins, 45);
  assert.strictEqual(isoStrictFlex.compressedFromMins, 60);
  assert.strictEqual(isoSkipTrim.start, '18:00');
  assert.strictEqual(isoSkipTrim.end, '18:40');
  assert.strictEqual(isoSkipTrim.windowMins, 40);
  assert.strictEqual(isoSkipTrim.compressedFromMins, 60);
  assert.ok(isoShort.effectiveDurationMins <= 6 && isoShort.effectiveDurationMins >= 1);

  h.setNow('2026-11-16T09:15:00+07:00');
  const autoBlock = h.engine.getSchedule(h.now()).blocks.find((b) => b.title === 'Belajar Tetap Auto');
  assert.strictEqual(autoBlock.start, '09:00');
  assert.strictEqual(autoBlock.end, '10:00');
  const selAuto = h.engine.getSelection(h.now());
  assert.strictEqual(selAuto.block.title, 'Belajar Tetap Auto');
  assert.strictEqual(selAuto.timerRunning, true);
  assert.strictEqual(selAuto.targetSecs, 45 * 60);

  h.setNow('2026-11-16T10:40:00+07:00');
  const selManual = h.engine.getSelection(h.now());
  assert.strictEqual(selManual.block.title, 'Belajar Tetap Manual');
  assert.strictEqual(selManual.timerRunning, false);
  assert.strictEqual(selManual.targetSecs, 45 * 60);
  h.click('primaryActionBtn');
  assert.strictEqual(h.engine.getSelection(h.now()).timerRunning, true);

  // 2. BUG-SCHED-2: partial overflow must not crush earlier non-colliding flexible block
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    completedBlocksToday: ['primary_hifz'],
    customRoutines: [
      { id: 'flex_ok', title: 'Flex Awal', anchor: { type: 'fixed', time: '19:00' }, windowMins: 60, durationMins: 60, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
      { id: 'fixed_late', title: 'Tetap Malam', anchor: { type: 'fixed', time: '20:30' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
    ]
  });
  h.setNow('2026-11-16T19:00:00+07:00');
  const schedPartial = h.engine.getSchedule(h.now());
  const flexOk = schedPartial.blocks.find((b) => b.id === 'flex_ok');
  assert.strictEqual(flexOk.windowMins, 60);
  assert.strictEqual(flexOk.compressedFromMins, null);
  assert.strictEqual(schedPartial.deferredBlocks.length, 1);
  assert.strictEqual(schedPartial.deferredBlocks[0].id, 'fixed_late');

  // 3. BUG-SCHED-3: shift & strict children of skipped skip_if_busy parents are skipped
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    completedBlocksToday: ['primary_hifz'],
    customRoutines: [
      { id: 'kuliah', title: 'Kuliah', anchor: { type: 'fixed', time: '09:00' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
      { id: 'olahraga', title: 'Olahraga', anchor: { type: 'fixed', time: '09:00' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'skip_if_busy', daysOfWeek: [1], enabled: true },
      { id: 'sarapan', title: 'Sarapan', anchor: { type: 'after_block', blockId: 'olahraga', offsetMins: 0 }, windowMins: 30, durationMins: 30, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
    ]
  });
  h.setNow('2026-11-16T08:00:00+07:00');
  const schedOrphan = h.engine.getSchedule(h.now());
  assert.strictEqual(schedOrphan.blocks.some((b) => b.id === 'sarapan'), false);
  assert.ok(schedOrphan.skippedBlocks.some((s) => s.id === 'sarapan' && s.isParentSkipped));

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    memorizedUnits: [
      tFullPages(h, 582, 597),
      ...[598, 599, 600, 601, 602, 603, 604].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqTargetJuz', '29');
  assert.strictEqual(h.el('confirmJuzSwitchOverlay').classList.contains('hidden'), false);
  h.click('confirmJuzSwitchCancelBtn');
  assert.strictEqual(h.el('confirmJuzSwitchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.getState().targetRange.targetJuz, 30);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 7);

  h.setInput('selSabaqTargetJuz', '29');
  h.click('confirmJuzSwitchOkBtn');
  assert.strictEqual(h.getState().targetRange.targetJuz, 29);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 0);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 24),
      tLineUnit(h, 25, 1, 25, 8, 'manzil', 7, 'half_page'),
      tLineUnit(h, 25, 9, 25, 15, 'sabqi', 6, 'half_page'),
      tFullPages(h, 26, 33),
      ...[34, 35, 36, 37, 38, 39].map((p, i) => tFullPages(h, p, p, 'sabqi', 5 - i))
    ]
  });
  const lvOut = h.ctx.getLVManzilContext(h.getState());
  assert.ok(lvOut.pool.includes(24) && !lvOut.pool.includes(25) && lvOut.pool.includes(26) && lvOut.pool.includes(33));
  assert.ok(lvOut.partials.some((ps) => ps.page === 25 && ps.label === 'Baris 1–8'));

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    ayahsPerDay: 3,
    sundayNewSabaq: true,
    targetRange: tRangeFromJuz(h, 3),
    memorizedUnits: [tAyahUnit(h, 2, 253, 3, 89)]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqEndAyah', '92');
  assert.strictEqual(h.getState().targetRange.endPage, 61);
  assert.strictEqual(h.getState().targetRange.targetJuz, 3);
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).targetCompleted, true);
  assert.strictEqual(h.ctx.getAllPartialPageSpans(h.getState()).some((p) => p.page === 62), false);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    lvPace: 10,
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 2 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 2, 4),
      ...[5, 6, 7, 8, 9, 10, 11].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  const rxP3Lead = h.engine.getPrescription(h.now());
  assert.strictEqual(rxP3Lead.steps[0].startText, 'Hal. 1 Baris 2');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 9],
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 4),
      tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page'),
      tFullPages(h, 6, 145),
      tLineUnit(h, 146, 1, 146, 8, 'manzil', 7, 'half_page'),
      ...[147, 148, 149, 150, 151, 152].map((p, i) => tFullPages(h, p, p, 'sabqi', 5 - i))
    ]
  });
  const hvcMulti = h.ctx.getHVContext(h.getState());
  const hvRosterMulti = h.ctx.getHighVolumeMemorizedJuzList(
    hvcMulti.fullPages, hvcMulti.partial, hvcMulti.priorList, hvcMulti.targetRange
  );
  const j1Entry = hvRosterMulti.find((j) => j.juz === 1);
  const j8Entry = hvRosterMulti.find((j) => j.juz === 8);
  assert.ok(j1Entry && j1Entry.partialSpans.some((ps) => ps.page === 5));
  assert.ok(j8Entry && j8Entry.partialSpans.some((ps) => ps.page === 146));
});

test('50. [BACAAN DEFAULT] Instalasi Baru Mode Bacaan, Rename Target Bacaan, Grey-Out Hifz, Kemajuan/Undo/Reset & Toggle Mode Hafalan', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createAppHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 1. Default fresh install harus Mode Bacaan
  assert.strictEqual(h.getState().hifzEnabled, false);
  const sched = h.engine.getSchedule(h.now());
  const dawnBlk = sched.blocks.find((b) => b.id === 'primary_hifz');
  assert.ok(dawnBlk);
  assert.strictEqual(dawnBlk.title, 'Bacaan Al-Quran Subuh');
  assert.strictEqual(dawnBlk.windowMins, 30);
  assert.strictEqual(dawnBlk.isPrimaryHifz, false);
  assert.strictEqual(sched.blocks.some((b) => b.id === 'presleep_gate'), false);
  assert.strictEqual(h.el('hifzStepperContainer').classList.contains('hidden'), true);
  assert.strictEqual(h.el('windowSubtimerBox'), undefined);
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'TARGET BACAAN');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 1 Baris 2');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 1 Baris 5');

  // 2. Pengaturan Hafalan: sakelar nonaktif, judul Target Bacaan, & bagian Hifz lain greyed-out/disabled
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('hifzModeToggleBtn').getAttribute('aria-pressed'), 'false');
  assert.strictEqual(h.el('sabaqAccordionTitle').textContent, 'Target Bacaan');
  assert.strictEqual(h.el('detachedSabaqTitle'), undefined);
  assert.strictEqual(h.el('hifzCorpusSection').classList.contains('hidden'), true);
  assert.strictEqual(h.el('manzilAccordionSection').classList.contains('hidden'), true);
  assert.strictEqual(h.el('sabaqFreezeSection').classList.contains('hidden'), true);
  assert.strictEqual(h.el('toggleSundaySabaqBtn').parentElement.classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzCorpusSection').classList.contains('is-section-disabled'), true);
  assert.strictEqual(h.el('btnShowSabqiList').disabled, true);
  assert.strictEqual(h.el('btnShowManzilList').disabled, true);
  assert.strictEqual(h.el('manzilAccordionSection').classList.contains('is-section-disabled'), true);
  assert.strictEqual(h.el('manzilDropdownToggleBtn').disabled, true);
  assert.strictEqual(h.el('toggleSundaySabaqBtn').disabled, true);
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, true);
  assert.strictEqual(h.el('priorJuzDropdownBtn').disabled, true);

  // Verifikasi aktivitas bawaan Dzuhur tampil sesuai Mode Bacaan tanpa memutasi data tersimpan
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  const dzuhurReadRow = h.document.querySelectorAll('#unifiedTimelineList .timeline-row')
    .find((r) => r.querySelector('.routine-item-title').textContent === 'Dzuhur + Bacaan Al-Quran Siang');
  assert.ok(dzuhurReadRow);
  assert.strictEqual(h.getState().customRoutines[0].title, 'Dzuhur + Penguatan Hafalan Siang');

  // 3. Jadwal 21:20 tidak memunculkan Evaluasi 21:15; 22:05 menampilkan pratinjau target bacaan besok & protokol non-Hafalan
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.setNow('2026-11-16T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  h.setNow('2026-11-16T22:05:00+07:00');
  assert.strictEqual(h.el('hifzStepperContainer').classList.contains('hidden'), true);
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'PRATINJAU TARGET BACAAN BESOK');
  assert.strictEqual(h.el('blockProtocol').textContent, 'Tidur teratur menjaga kebugaran dan fokus ibadah harian.');

  // 4. Pembaca Al-Qur'an di Mode Bacaan menyorot Target Bacaan aktif
  h.setNow('2026-11-16T05:05:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 1 · Kanan · Aktif: Target Bacaan');
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  // 5. Memulai & menyelesaikan Bacaan Subuh memajukan sabaq; Undo & Reset mengembalikannya dengan bersih
  h.click('primaryActionBtn');
  assert.strictEqual(h.engine.getSelection(h.now()).timerRunning, true);
  h.click('primaryActionBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 1);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 1);
  assert.ok(h.getState().completedBlocksToday.includes('primary_hifz'));
  h.click('undoBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 0);
  assert.strictEqual(h.getState().completedBlocksToday.includes('primary_hifz'), false);

  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 1);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.click('resetTodayBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 0);

  // 6. Toggle ke Mode Hafalan (Hifz) mengaktifkan kembali semua pengaturan & ekspor/impor menyimpan hifzEnabled
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  assert.strictEqual(h.getState().hifzEnabled, true);
  assert.strictEqual(h.el('sabaqAccordionTitle').textContent, 'Hafalan Baru (Sabaq)');
  assert.strictEqual(h.el('hifzCorpusSection').classList.contains('hidden'), false);
  assert.strictEqual(h.el('manzilAccordionSection').classList.contains('hidden'), false);
  assert.strictEqual(h.el('sabaqFreezeSection').classList.contains('hidden'), false);
  assert.strictEqual(h.el('toggleSundaySabaqBtn').parentElement.classList.contains('hidden'), false);
  assert.strictEqual(h.el('manzilDropdownToggleBtn').disabled, false);
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, false);

  h.click('exportScheduleBtn');
  const exportedJson = JSON.parse(h.getLastExportedText());
  assert.strictEqual(exportedJson.format, 'rutinitas_backup');
  assert.strictEqual(exportedJson.stores.appState.hifzEnabled, true);
});

test('51. [PAGE-SIDE] Header Pembaca Al-Qur\'an Menampilkan Kanan (Ganjil) & Kiri (Genap) di Seluruh Jalur Navigasi', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.ok(h.el('quranLocationStatus').textContent.includes(' · Kanan · '));

  h.click('quranNextPageBtn');
  assert.ok(h.el('quranLocationStatus').textContent.includes(' · Kiri · '));

  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '23');
  assert.ok(h.el('quranLocationStatus').textContent.includes(' · Kanan · '));

  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '604');
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 30 · Kiri · Aktif: Target Bacaan');

  h.click('quranPrevPageBtn');
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 30 · Kanan · Aktif: Target Bacaan');
});

test('52. [REGRESI BUG PROGRESI] Sabqi Lintas Mode (BUG-SABQI-SWITCH), Wrap Hari Evaluasi (BUG-GATE-CYCLE-WRAP) & Lompat Mundur Parsial (BUG-CONSERVED-JUMP)', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T21:20:00+07:00' });
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'quarter_page',
    sundayNewSabaq: true,
    memorizedUnits: [tFullPages(h, 1, 22)]
  });
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 1);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqMode', 'half_page');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 0);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
  assert.ok(h.ctx.formatMemorizedUnitShort(h.ctx.getSabqiUnits(h.getState())[0]).includes('Baris 1–4'));

  h.setInput('selSabaqMode', 'one_page');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    memorizedUnits: [tAyahUnit(h, 1, 1, 2, 145), tAyahUnit(h, 2, 146, 2, 149, 'sabqi', 0)]
  });
  h.setInput('selSabaqMode', 'one_page');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    sabaqMode: 'one_page'
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  assert.strictEqual(h.el('gatePassBtn').textContent, 'SABAQ SELESAI');
  assert.strictEqual(h.el('gateFailBtn').textContent, 'ULANGI SABAQ BESOK');

  h.engine.setState({
    priorJuzList: [],
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    targetRange: tCustomRange(h, 1, 8),
    memorizedUnits: [
      tFullPages(h, 1, 1, 'manzil', 7),
      ...[2, 3, 4, 5, 6, 7].map((p, i) => tFullPages(h, p, p, 'sabqi', 5 - i))
    ]
  });
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 1);
  assert.strictEqual(h.engine.getPrescription(h.now()).displayDay, 1);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2],
    manzilCursor: { kind: 'page', value: 32 },
    sabaqMode: 'one_page',
    sundayNewSabaq: true
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 22);
  assert.strictEqual(h.engine.getPrescription(h.now()).displayDay, 1);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    manzilCursor: { kind: 'page', value: 11 },
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    memorizedUnits: [tFullPages(h, 1, 21)]
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 21);
  assert.strictEqual(h.engine.getPrescription(h.now()).displayDay, 3);
  h.setNow('2026-11-17T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 1);
  assert.strictEqual(h.engine.getPrescription(h.now()).displayDay, 1);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 5, 'manzil', 7, 'half_page'),
      tFullPages(h, 2, 7, 'manzil', 7),
      tLineUnit(h, 9, 1, 9, 8, 'sabqi', 1, 'half_page'),
      tLineUnit(h, 12, 1, 12, 4, 'sabqi', 0, 'quarter_page')
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqPage', '9');
  const partialsAfterJump = h.ctx.getAllPartialPageSpans(h.getState());
  assert.ok(partialsAfterJump.some((p) => p.page === 1));
  assert.strictEqual(partialsAfterJump.some((p) => p.page >= 9), false);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 9);
});

test('53. [PROGRESI MODE BACAAN MULTI-HARI] 5 Mode Target Bacaan, Minggu Tetap Baca, & Rollover Tanpa Peringatan Evaluasi', () => {
  const h = createAppHarness({ fixedNowIso: '2026-11-22T05:10:00+07:00' }); // Minggu
  assert.strictEqual(h.getState().hifzEnabled, false);

  // Hari Minggu tetap menampilkan Bacaan Al-Quran Subuh (bukan Audit Pekanan)
  const sunSel = h.engine.getSelection(h.now());
  assert.strictEqual(sunSel.block.title, 'Bacaan Al-Quran Subuh');
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).subSlot, 1);

  // Rollover ke Senin meskipun kemarin tidak ada evaluasi 21:15 tidak memicu unlogged_prev
  h.setNow('2026-11-23T05:10:00+07:00');
  assert.strictEqual(h.getState().gateResultToday, null);
  assert.strictEqual(h.el('freezeBanner').classList.contains('hidden'), true);

  // Target Juz 30 di Mode Bacaan selesai setelah 23 hari pemakaian blok Subuh
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqMode', 'one_page');
  h.setInput('selSabaqTargetJuz', '30');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  const startMs = new Date('2026-11-24T05:10:00+07:00').getTime();
  for (let d = 0; d < 23; d += 1) {
    h.setNow(startMs + d * 86400000);
    h.click('primaryActionBtn');
    h.click('primaryActionBtn');
  }
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).targetCompleted, true);
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
});

test('54. [DAWN 2-TOMBOL & GATE SABAQ STRICT] Pilihan MANZIL/SABQI Fajar, Alasan Stop di Gerbang, Auto-Rollover, SABAQ SELESAI/ULANGI, Parsial & Fase 4', () => {
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        sabaqMode: 'one_page',
        sundayNewSabaq: true,
        priorJuzList: [2],
        manzilCursor: { kind: 'page', value: 1 },
        memorizedUnits: [
          { kind: 'line', startLineIdx: 1, endLineIdx: 15, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          ...[3, 4, 5, 6, 7, 8, 9].map((p, i) => ({
            kind: 'line',
            startLineIdx: 16 + i * 15,
            endLineIdx: 30 + i * 15,
            status: 'sabqi',
            sabqiPasses: 6 - i,
            unitMode: 'one_page'
          }))
        ]
      }
    }
  });

  // 1. Sebelum timer mulai hanya primaryActionBtn tampil; setelah timer jalan muncul tepat 2 tombol: MANZIL SELESAI & ULANGI MANZIL BESOK
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), false);
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI MANZIL >');
  assert.strictEqual(h.el('dawnStepRepeatBtn').textContent, 'ULANGI MANZIL BESOK');
  assert.strictEqual(h.el('dawnStepRepeatBtn').classList.contains('hidden'), false);

  // Pilih ULANGI MANZIL BESOK -> sembunyikan Sabaq, lompat ke Langkah 2 Sabqi, kunci sakelar Pengaturan
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().manzilFailedToday, true);
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.getState().sabaqFrozenForNextDay, false);
  assert.strictEqual(h.getState().primarySubStep, 1);
  assert.strictEqual(h.el('stepperBars').classList.contains('two-steps'), true);
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), false);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, true);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Mulai timer Langkah 2 -> tampil SELESAI SABQI > & ULANGI SABQI BESOK (plus < MANZIL di kiri)
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI SABQI >');
  assert.strictEqual(h.el('dawnStepRepeatBtn').textContent, 'ULANGI SABQI BESOK');

  // Uji ULANGI SABQI BESOK + Undo LIFO kembali ke Langkah 2 -> lalu pilih SABQI SELESAI
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().sabqiFailedToday, true);
  assert.ok(h.getState().completedBlocksToday.includes('primary_hifz'));
  h.click('undoBtn');
  assert.strictEqual(h.getState().sabqiFailedToday, false);
  assert.strictEqual(h.getState().primarySubStep, 1);
  assert.strictEqual(h.getState().completedBlocksToday.includes('primary_hifz'), false);
  assert.ok(h.getState().blockTimers.primary_hifz_step_1);
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().sabqiFailedToday, false);
  assert.ok(h.getState().completedBlocksToday.includes('primary_hifz'));

  // 2. Gerbang 21:15 (Manzil gagal di fajar): tampil alasan berhenti + TANDAI SELESAI; gateActionGroup tersembunyi
  h.setNow('2026-11-16T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionBox').classList.contains('hidden'), false);
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'HAFALAN BARU DIHENTIKAN');
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil diulang besok, sedangkan Sabqi maju.');
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TANDAI SELESAI');

  h.click('primaryActionBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 10);
  assert.strictEqual(h.getState().manzilCursor.value, 1);
  assert.strictEqual(h.getState().phaseDay, 1);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 6);
  assert.strictEqual(h.getState().sabaqFrozen, false);

  h.setNow('2026-11-17T05:10:00+07:00');
  assert.strictEqual(h.el('stepperBars').classList.contains('two-steps'), false);
  h.click('primaryActionBtn');
  h.click('dawnSpanNextBtn');
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().sabqiFailedToday, true);
  assert.ok(h.getState().completedBlocksToday.includes('primary_hifz'));

  h.setNow('2026-11-17T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil maju, sedangkan Sabqi diulang besok.');

  h.setNow('2026-11-18T05:10:00+07:00');
  assert.strictEqual(h.getState().gateResultToday, null);
  assert.strictEqual(h.getState().manzilCursor.value, 29);
  assert.strictEqual(h.getState().phaseDay, 2);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 6);
  assert.strictEqual(h.getState().sabqiFailedToday, false);
  assert.strictEqual(h.getState().sabaqFrozen, false);

  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.setNow('2026-11-18T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil dan Sabqi diulang besok.');
  assert.strictEqual(h.el('blockProtocol').textContent, '');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 29);
  assert.strictEqual(h.getState().phaseDay, 2);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 6);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 10);

  h.setNow('2026-11-19T05:10:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().sabaqManualFrozen, true);

  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.setNow('2026-11-19T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil dan Sabqi maju. Aktifkan kembali hafalan baru di Pengaturan saat siap lanjut.');
  h.click('primaryActionBtn');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 5);
  assert.strictEqual(h.getState().manzilCursor.value, 38);
  assert.strictEqual(h.getState().sabaqManualFrozen, true);
  assert.strictEqual(h.getState().sabaqFrozen, true);

  // Pastikan tetap beku lintas hari ke 2026-11-20 sebelum dimatikan di Pengaturan,
  // lalu selesaikan Subuh (MANZIL SELESAI, SABQI SELESAI, SABAQ) agar evaluasi gerbang 21:15 terbuka
  h.setNow('2026-11-20T05:10:00+07:00');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().sabaqManualFrozen, false);
  assert.strictEqual(h.getState().sabaqFrozen, false);
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');

  // 6. Gerbang aktif 21:15: tepat 2 tombol (SABAQ SELESAI & ULANGI SABAQ BESOK);
  // pada unit sabqi [5..9] dengan sabqiPasses [6, 5, 4, 3, 2], ULANGI SABAQ BESOK menggraduasi item hari ke-7 (Hal. 5 -> status 'manzil' saat sabqiPasses === 7)
  // namun item yang belum genap 7 hari tetap di Sabqi, serta memajukan Manzil ke hari berikutnya
  h.setNow('2026-11-20T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('gatePassBtn').textContent, 'SABAQ SELESAI');
  assert.strictEqual(h.el('gateFailBtn').textContent, 'ULANGI SABAQ BESOK');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 10 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 10 Baris 15');

  h.click('gateFailBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 10);
  const sabAfterFail = h.ctx.getSabqiUnits(h.getState());
  assert.strictEqual(sabAfterFail.length, 4);
  assert.strictEqual(h.ctx.getSabqiUnitPageSpan(sabAfterFail[0]).startPage, 6);
  assert.strictEqual(sabAfterFail[0].sabqiPasses, 6);
  assert.strictEqual(h.getState().manzilCursor.value, 1);
  assert.strictEqual(h.getState().gateResultToday, 'failed');

  h.click('undoBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 38);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 5);
  assert.strictEqual(h.getState().gateResultToday, null);
  h.click('gateFailBtn');
  assert.strictEqual(h.el('freezeBanner').classList.contains('hidden'), false);
  assert.strictEqual(h.el('freezeReasonText').textContent, 'SABAQ DIULANG BESOK');
  assert.strictEqual(h.el('freezeDayText').textContent, 'ULANGI BESOK');

  h.setNow('2026-11-21T05:10:00+07:00');
  assert.strictEqual(h.getState().gateResultToday, 'failed_prev');
  assert.strictEqual(h.el('freezeBanner').classList.contains('hidden'), false);
  assert.strictEqual(h.el('freezeReasonText').textContent, 'SABAQ KEMARIN BELUM LANCAR');
  assert.strictEqual(h.el('freezeDayText').textContent, 'ULANGI SABAQ');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 10);
  assert.strictEqual(h.getState().sabaqFrozen, false);

  h.setNow('2026-11-21T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-21',
    sabqiDawnPassedToday: true,
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 1, 'sabqi', 0)]
  });
  h.click('gateFailBtn');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState())[0].sabqiPasses, 1);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 2);

  h.setNow('2026-11-22T05:10:00+07:00');
  h.engine.resetState({ schemaVersion: 10, completedDate: '2026-11-22', sabaqMode: 'one_page' });
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI MANZIL >');
  assert.strictEqual(h.el('dawnStepRepeatBtn').classList.contains('hidden'), true);
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI SABQI >');
  assert.strictEqual(h.el('dawnStepRepeatBtn').classList.contains('hidden'), true);

  h.setNow('2026-11-23T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-23',
    phaseDay: 1,
    priorJuzList: [],
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'half_page',
    memorizedUnits: [
      tFullPages(h, 1, 9),
      tLineUnit(h, 10, 1, 10, 8, 'sabqi', 6, 'half_page')
    ],
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true
  });
  h.click('primaryActionBtn');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 0);
  assert.strictEqual(h.ctx.getPartialPageSpan(h.getState()).label, 'Baris 1–8');
  assert.strictEqual(h.getState().manzilCursor.value, 1);

  h.setNow('2026-11-24T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-24',
    phaseDay: 3,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    manzilCursor: { kind: 'juz', value: 3 },
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 9),
    memorizedUnits: [
      tFullPages(h, 162, 180),
      tFullPages(h, 181, 181, 'sabqi', 6)
    ],
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true
  });
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 3);
  assert.strictEqual(h.getState().phaseDay, 3);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 0);
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [1, 2, 3, 4, 5, 6, 7, 8, 9]);

  h.setNow('2026-11-25T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-25',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 22 },
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 41)],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().manzilDawnPassedToday, true);
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().sabqiDawnPassedToday, true);
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');

  h.setNow('2026-11-25T18:35:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'lv_maghrib_manzil');
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI MANZIL >');
  assert.strictEqual(h.el('dawnStepRepeatBtn').textContent, 'ULANGI MANZIL BESOK');

  // Pilih ULANGI MANZIL BESOK di Maghrib -> set manzilFailedToday & sabaqFrozen, cek Undo, lalu pilih lagi
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().manzilFailedToday, true);
  assert.strictEqual(h.getState().manzilMaghribPassedToday, false);
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.ok(h.getState().completedBlocksToday.includes('lv_maghrib_manzil'));
  h.click('undoBtn');
  assert.strictEqual(h.getState().manzilFailedToday, false);
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.getState().completedBlocksToday.includes('lv_maghrib_manzil'), false);

  h.click('dawnStepRepeatBtn');
  h.setNow('2026-11-25T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  // [FIX-TEST54-SEC9] Pada 2026-11-25 belum ada unit sabqi aktif, sehingga teks gerbang adalah 'Manzil diulang besok.' (tanpa 'sedangkan Sabqi maju').
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil diulang besok.');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 22);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 42);

  h.setNow('2026-11-26T05:10:00+07:00');
  h.engine.setState({ priorJuzList: [1, 2], manzilCursor: { kind: 'page', value: 1 } });
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  h.setNow('2026-11-26T18:35:00+07:00');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().manzilFailedToday, false);
  assert.strictEqual(h.getState().manzilMaghribPassedToday, true);
  h.setNow('2026-11-26T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('gatePassBtn').textContent, 'SABAQ SELESAI');
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 21);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 43);

  h.setNow('2026-11-27T05:10:00+07:00');
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.setNow('2026-11-27T18:35:00+07:00');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().manzilFailedToday, true);
  assert.strictEqual(h.getState().sabaqFrozen, true);

  h.setNow('2026-11-28T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-28',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 22 },
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 41), tFullPages(h, 42, 42, 'sabqi', 6)]
  });
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil dan Sabqi diulang besok.');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TANDAI SELESAI');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 22);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 43);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState())[0].sabqiPasses, 6);

  h.setNow('2026-11-29T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-29',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 22 },
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    memorizedUnits: [tFullPages(h, 1, 41), tFullPages(h, 42, 42, 'sabqi', 6)]
  });
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  h.setNow('2026-11-29T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil diulang besok, sedangkan Sabqi maju.');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 22);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 43);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 0);

  h.setNow('2026-11-30T12:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-30',
    completedBlocksToday: ['primary_hifz'],
    priorJuzList: [2],
    manzilCursor: { kind: 'page', value: 22 },
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true,
    gateResultToday: 'failed_prev',
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 8), tFullPages(h, 9, 9, 'sabqi', 0)]
  });
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'daily_dzuhur_hifz');
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'ULANGI MANZIL');
  assert.strictEqual(h.el('rxStartFinish').classList.contains('hidden'), false);
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 22 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 31 Baris 15');
  assert.strictEqual(h.el('freezeReasonText').textContent, 'MANZIL DIULANG BESOK');
  assert.strictEqual(h.el('freezeDayText').textContent, 'SABAQ DIHENTIKAN');

  h.setNow('2026-11-30T21:20:00+07:00');
  h.engine.setState({ sabaqManualFrozen: true, sabaqFrozenForNextDay: true });
  h.engine.render();
  assert.ok(h.el('hifzPrescriptionText').textContent.includes('Manzil diulang besok, sedangkan Sabqi maju.'));
  assert.ok(h.el('hifzPrescriptionText').textContent.includes('Aktifkan kembali hafalan baru di Pengaturan saat siap lanjut.'));

  h.setNow('2026-12-01T12:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    completedBlocksToday: ['primary_hifz'],
    priorJuzList: [],
    sabaqManualFrozen: true,
    sabaqFrozen: true,
    sabaqFrozenForNextDay: true,
    sabaqMode: 'one_page'
  });
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'daily_dzuhur_hifz');
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Sabaq Dihentikan');

  let frozenMatrixChecks = 0;
  for (const hasManzil of [false, true]) {
    for (const sabqiCnt of [0, 1, 7]) {
      const units = Array.from({ length: sabqiCnt }, (_, idx) => tFullPages(h, idx + 1, idx + 1, 'sabqi', (sabqiCnt - 1) - idx));
      const priorSeed = hasManzil ? [30] : [];
      for (const mFail of [false, true]) {
        for (const sFail of [false, true]) {
          for (const manualStop of [false, true]) {
            if (!mFail && !sFail && !manualStop) continue;
            h.setNow('2026-12-01T12:20:00+07:00');
            h.engine.resetState({
              schemaVersion: 10,
              completedDate: '2026-12-01',
              completedBlocksToday: ['primary_hifz'],
              priorJuzList: priorSeed,
              manzilCursor: hasManzil ? { kind: 'page', value: 582 } : null,
              manzilFailedToday: mFail,
              sabqiFailedToday: sFail,
              sabqiDawnPassedToday: !sFail && sabqiCnt > 0,
              sabaqManualFrozen: manualStop,
              sabaqFrozenExternal: manualStop,
              sabaqFrozenForNextDay: manualStop,
              sabaqFrozen: true,
              sabaqMode: 'one_page',
              sundayNewSabaq: true,
              memorizedUnits: units
            });
            assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'daily_dzuhur_hifz');
            const effM = mFail && hasManzil;
            const effS = sFail && sabqiCnt > 0;
            const expectedFrozenText = (effM && effS)
              ? 'Ulangi Manzil & Sabqi'
              : (effM ? 'Ulangi Manzil' : (effS ? 'Ulangi Sabqi' : 'Sabaq Dihentikan'));
            assert.strictEqual(h.engine.getSchedule(h.now()).hifz.targetShort, expectedFrozenText);
            if (!effM && !effS) {
              assert.strictEqual(h.el('rxStartFinish').classList.contains('hidden'), true);
              assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Sabaq Dihentikan');
            } else {
              assert.strictEqual(h.el('rxStartFinish').classList.contains('hidden'), false);
              assert.strictEqual(h.el('prescriptionKicker').textContent, (effM && effS) ? '1. ULANGI MANZIL' : (effM ? 'ULANGI MANZIL' : 'ULANGI SABQI'));
              assert.ok(h.el('rxStartVal').textContent && h.el('rxFinishVal').textContent);
            }
            frozenMatrixChecks += 1;

            if (manualStop) {
              const prevSched = h.engine.getSchedule(new Date('2026-12-02T05:00:00+07:00'), 0, true);
              assert.strictEqual(prevSched.hifz.targetShort, 'Sabaq Dihentikan');
              frozenMatrixChecks += 1;
            }
          }
        }
      }
    }
  }
  assert.strictEqual(frozenMatrixChecks, 66);

  h.setNow('2026-12-01T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    manzilDawnPassedToday: false,
    sabqiDawnPassedToday: true,
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 1, 5),
    memorizedUnits: [1, 2, 3, 4, 5].map((p, idx) => tFullPages(h, p, p, 'sabqi', 4 - idx))
  });
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Tidak ada hafalan baru. Menutup hari ini, memajukan Sabqi.');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    manzilDawnPassedToday: true,
    sabqiDawnPassedToday: true,
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 1, 5),
    memorizedUnits: [tFullPages(h, 1, 4), tFullPages(h, 5, 5, 'sabqi', 0)]
  });
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Tidak ada hafalan baru. Menutup hari ini, memajukan Manzil dan Sabqi.');

  h.setNow('2026-12-06T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-06',
    priorJuzList: [],
    sabaqMode: 'one_page',
    sundayNewSabaq: false
  });
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'EVALUASI PEKANAN MINGGU');
  assert.strictEqual(h.el('blockProtocol').textContent, 'Belum ada antrean Sabqi atau Manzil.');

  h.setNow('2026-12-07T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-07',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 22 },
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    targetRange: tCustomRange(h, 42, 61),
    memorizedUnits: [tFullPages(h, 42, 42, 'sabqi', 6)],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.setNow('2026-12-07T21:40:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'presleep_gate');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil maju, sedangkan Sabqi diulang besok.');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TANDAI SELESAI');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 32);
  assert.strictEqual(h.getState().phaseDay, 2);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState())[0].sabqiPasses, 6);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 43);
  assert.strictEqual(h.engine.getSelection(h.now()).status, 'TOMORROW');

  h.setNow('2026-12-08T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-08',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 22 },
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    targetRange: tCustomRange(h, 42, 61),
    memorizedUnits: [tFullPages(h, 42, 42, 'sabqi', 6)],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.setNow('2026-12-08T21:40:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'presleep_gate');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil dan Sabqi diulang besok.');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().manzilCursor.value, 22);
  assert.strictEqual(h.getState().phaseDay, 1);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState())[0].sabqiPasses, 6);
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 43);

  h.setNow('2026-12-09T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-09',
    phaseDay: 1,
    priorJuzList: [],
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 1, 'sabqi', 6)],
    customRoutines: []
  });
  h.setNow('2026-12-09T21:40:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Sabqi diulang besok.');
  h.click('primaryActionBtn');
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState()).length, 1);
  assert.strictEqual(h.ctx.getSabqiUnits(h.getState())[0].sabqiPasses, 6);
});

test('55. [READER TARGET DEFAULT SABAQ & TARGET PICKER SEMUA TARGET] Prioritas Sabaq saat Tanpa Prompt, In-Between Maghrib, Target Picker Non-Highlight & Matriks 240 Kasus', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T10:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        phaseDay: 1,
        priorJuzList: [1],
        lvMaghribEnabled: true,
        lvPace: 20,
        sabaqMode: 'half_page',
        sundayNewSabaq: true,
        manzilCursor: { kind: 'page', value: 1 },
        completedBlocksToday: ['primary_hifz'],
        memorizedUnits: [
          { kind: 'line', startLineIdx: 1, endLineIdx: 330, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          { kind: 'line', startLineIdx: 331, endLineIdx: 345, status: 'sabqi', sabqiPasses: 0, unitMode: 'one_page' }
        ],
        customRoutines: [
          {
            id: 'kerja_siang',
            title: 'Kerja Siang',
            protocol: 'Fokus pekerjaan.',
            anchor: { type: 'fixed', time: '08:00' },
            windowMins: 480,
            durationMins: 480,
            isFlexible: false,
            startGated: false,
            includeHifzTarget: false,
            conflictPolicy: 'strict',
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            enabled: true
          },
          {
            id: 'olahraga_sore',
            title: 'Olahraga Sore',
            protocol: 'Latihan fisik.',
            anchor: { type: 'fixed', time: '16:30' },
            windowMins: 60,
            durationMins: 60,
            isFlexible: false,
            startGated: false,
            includeHifzTarget: false,
            conflictPolicy: 'strict',
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            enabled: true
          }
        ]
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 1. Pukul 10:00 (Kerja Siang aktif, ada aktivitas jeda Olahraga sebelum Manzil Maghrib 18:30, tidak ada prompt Hifz di Beranda):
  // pembaca default ke Sabaq (Hal. 25 Baris 1-8), BUKAN Manzil Maghrib, serta targetPicker menampilkan target hari ini lainnya.
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'kerja_siang');
  assert.strictEqual(h.el('hifzPrescriptionBox').classList.contains('hidden'), true);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();

  assert.strictEqual(getQuranDisplayedPage(h), '25');
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 2 · Kanan · Aktif: Sabaq');
  const p25Lines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
  for (let ln = 1; ln <= 15; ln += 1) {
    assert.strictEqual(p25Lines[ln - 1].classList.contains('is-current-line'), ln <= 8);
  }

  h.click('quranHeaderSearchBtn');
  const activeOpts1 = h.el('quranTargetPicker').options.filter((o) => o.dataset && o.dataset.targetKind === 'active');
  const otherOpts1 = h.el('quranTargetPicker').options.filter((o) => o.dataset && o.dataset.targetKind === 'other');
  assert.strictEqual(activeOpts1.length, 1);
  assert.ok(activeOpts1[0].textContent.includes('Sabaq (Disorot)'));
  assert.ok(otherOpts1.some((o) => o.textContent.includes('Manzil Subuh (Tidak disorot)')));
  assert.ok(otherOpts1.some((o) => o.textContent.includes('Manzil Maghrib (Tidak disorot)')));
  assert.ok(otherOpts1.some((o) => o.textContent.includes('Sabqi (Tidak disorot)')));

  // Melompat ke Manzil Maghrib (tidak disorot) membuka Hal. 11 TANPA menyorot barisnya dan TANPA menimpa lastTargetPage (25)
  const magOpt = otherOpts1.find((o) => o.textContent.includes('Manzil Maghrib'));
  h.pickCustomSelect('quranTargetPicker', magOpt.value);
  assert.strictEqual(h.el('quranPagePicker').value, '11');
  assert.strictEqual(h.el('quranAyahList').querySelectorAll('.is-current, .is-current-line').length, 0);
  assert.strictEqual(h.el('quranTargetPicker')._cselectTrigger.classList.contains('is-selected'), false);
  assert.strictEqual(JSON.parse(h.storageMap.get('rutinitas_quran_reader_v1')).lastTargetPage, 25);

  // Keluar ke Beranda lalu buka kembali -> kembali ke Sabaq Hal. 25, bukan Hal. 11
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '25');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 2. Pukul 16:05 (Kerja selesai, Olahraga Sore UPCOMING sebagai aktivitas jeda): tetap default ke Sabaq
  h.setNow('2026-11-16T16:05:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'olahraga_sore');
  assert.strictEqual(h.ctx.getActiveQuranHifzTarget(h.now()).badge, 'Sabaq');

  // 3. Pukul 10:00 saat primary_hifz BELUM selesai namun tertindih blok strict Kerja Siang -> tetap default ke Sabaq
  h.engine.setState({ completedBlocksToday: [], primarySubStep: 0 });
  h.setNow('2026-11-16T10:00:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'kerja_siang');
  assert.strictEqual(h.ctx.getActiveQuranHifzTarget(h.now()).badge, 'Sabaq');

  // 4. Pukul 18:35 saat Maghrib Manzil benar-benar tampil/aktif (tanpa aktivitas jeda) -> menyorot Manzil Maghrib;
  // namun jika ada aktivitas strict non-Hifz yang menindih pukul 18:00-19:30 -> tetap default ke Sabaq
  h.engine.setState({ completedBlocksToday: ['primary_hifz', 'kerja_siang', 'olahraga_sore'] });
  h.setNow('2026-11-16T18:35:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'lv_maghrib_manzil');
  const magActiveTarget = h.ctx.getActiveQuranHifzTarget(h.now());
  assert.strictEqual(magActiveTarget.badge, 'Manzil Maghrib');
  assert.ok(magActiveTarget.otherSpans.some((s) => s.badge === 'Sabaq'));
  assert.ok(magActiveTarget.otherSpans.some((s) => s.badge === 'Manzil Subuh'));

  h.engine.setState({
    customRoutines: [
      ...h.getState().customRoutines,
      {
        id: 'kuliah_malam',
        title: 'Kuliah Malam',
        anchor: { type: 'fixed', time: '18:00' },
        windowMins: 90,
        durationMins: 90,
        isFlexible: false,
        startGated: false,
        includeHifzTarget: false,
        conflictPolicy: 'strict',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true
      }
    ]
  });
  h.setNow('2026-11-16T18:35:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'kuliah_malam');
  assert.strictEqual(h.ctx.getActiveQuranHifzTarget(h.now()).badge, 'Sabaq');

  // 5. presleep_gate UPCOMING (pukul 20:00 setelah Maghrib selesai) -> default ke Sabaq;
  // presleep_gate ACTIVE (pukul 21:20 setelah Manzil & Sabqi lulus) -> sorot Sabaq + tampilkan target lain di picker
  h.engine.setState({
    completedBlocksToday: ['primary_hifz', 'kerja_siang', 'olahraga_sore', 'kuliah_malam', 'lv_maghrib_manzil'],
    manzilDawnPassedToday: true,
    manzilMaghribPassedToday: true,
    sabqiDawnPassedToday: true
  });
  h.setNow('2026-11-16T20:00:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'presleep_gate');
  assert.strictEqual(h.engine.getSelection(h.now()).status, 'UPCOMING');
  assert.strictEqual(h.ctx.getActiveQuranHifzTarget(h.now()).badge, 'Sabaq');
  h.setNow('2026-11-16T21:20:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).status, 'ACTIVE');
  assert.strictEqual(h.ctx.getActiveQuranHifzTarget(h.now()).badge, 'Sabaq');

  // 6. Hari ke-1 saat Manzil kosong (priorJuzList: [], primarySubStep: 0): targetPicker tetap aktif karena Sabaq ada
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    primarySubStep: 0,
    sabaqMode: 'half_page',
    memorizedUnits: [],
    priorJuzList: []
  });  h.setNow('2026-11-16T05:10:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 1 · Kanan · Aktif: Manzil (kosong)');
  h.click('quranHeaderSearchBtn');
  assert.strictEqual(h.el('quranTargetPicker').disabled, false);
  const day1Other = h.el('quranTargetPicker').options.filter((o) => o.dataset && o.dataset.targetKind === 'other');
  assert.strictEqual(day1Other.length, 1);
  assert.ok(day1Other[0].textContent.includes('Sabaq (Tidak disorot)'));
  h.pickCustomSelect('quranTargetPicker', day1Other[0].value);
  assert.strictEqual(h.el('quranPagePicker').value, '1');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 7. Matriks 240 skenario: 5 mode Sabaq x 2 Fase x 2 Maghrib x 2 Freeze x 2 Minggu x 3 jam jeda non-Hifz
  // [FIX-TEST55-WINDOW-CLAMP] SCHEDULE_BLOCK_SCHEMA membatasi windowMins maksimum 480 menit (8 jam),
  // sehingga rentang 08:00-20:00 dipecah menjadi dua blok berurutan (08:00-16:00 dan 16:00-20:00).
  const allModes = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
  const nonHifzRoutine = [
    {
      id: 'blok_jeda_1',
      title: 'Aktivitas Jeda Siang',
      anchor: { type: 'fixed', time: '08:00' },
      windowMins: 480,
      durationMins: 480,
      isFlexible: false,
      startGated: false,
      includeHifzTarget: false,
      conflictPolicy: 'strict',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    },
    {
      id: 'blok_jeda_2',
      title: 'Aktivitas Jeda Sore',
      anchor: { type: 'fixed', time: '16:00' },
      windowMins: 240,
      durationMins: 240,
      isFlexible: false,
      startGated: false,
      includeHifzTarget: false,
      conflictPolicy: 'strict',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }
  ];
  let matrixChecks = 0;
  for (const mode of allModes) {
    for (const phaseFlag of ['low', 'high']) {
      for (const magOn of [false, true]) {
        for (const frozen of [false, true]) {
          for (const sunAudit of [false, true]) {
            const isoDay = sunAudit ? '2026-11-22' : '2026-11-16';
            const prior = phaseFlag === 'high' ? [1, 2, 3, 4, 5, 6, 7, 8] : [1];
            for (const hh of ['09:00', '14:00', '18:35']) {
              h.engine.resetState({
                schemaVersion: 10,
                completedDate: isoDay,
                phaseDay: 1,
                priorJuzList: prior,
                lvMaghribEnabled: magOn,
                lvPace: magOn ? 20 : 10,
                HighVolumeJuzPerDay: magOn ? 2 : 1,
                HighVolumeMaghribOn: magOn,
                manzilCursor: { kind: phaseFlag === 'high' ? 'juz' : 'page', value: 1 },
                sabaqFrozen: frozen,
                sabaqManualFrozen: frozen,
                sabaqMode: mode,
                pagesPerDay: 2,
                ayahsPerDay: 5,
                sundayNewSabaq: false,
                memorizedUnits: mode === 'ayah'
                  ? [tAyahUnit(h, 1, 1, 2, 152), tAyahUnit(h, 2, 153, 2, 153, 'sabqi', 0)]
                  : [tFullPages(h, 1, 22), tFullPages(h, 23, 23, 'sabqi', 0), tFullPages(h, 24, 24)],
                completedBlocksToday: ['primary_hifz'],
                customRoutines: nonHifzRoutine
              });
              h.setNow(`${isoDay}T${hh}:00+07:00`);
              const selNow = h.engine.getSelection(h.now());
              assert.strictEqual(selNow.block.id, hh === '18:35' ? 'blok_jeda_2' : 'blok_jeda_1');
              const tgt = h.ctx.getActiveQuranHifzTarget(h.now());
              const hasSabaqToday = !frozen && !sunAudit;
              if (hasSabaqToday) {
                assert.strictEqual(tgt.badge, 'Sabaq', `Harus default ke Sabaq pada ${mode} P${phaseFlag} mag=${magOn} ${hh}`);
                assert.strictEqual(tgt.otherSpans.some((s) => s.sourceKey === 'sabaq'), false);
                if (magOn) assert.ok(tgt.otherSpans.some((s) => s.sourceKey === 'manzil_maghrib'));
              } else {
                assert.notStrictEqual(tgt.badge, 'Sabaq');
                assert.ok(tgt.targetPage >= 1 && tgt.targetPage <= 604);
              }
              matrixChecks += 1;
            }
          }
        }
      }
    }
  }
  assert.strictEqual(matrixChecks, 240);
});

test('56. [AUDIT PROGRESI MENYELURUH] Matriks 16 Kombinasi Subuh x Maghrib x Sabqi x Gerbang, Sync Pengaturan Rollover & Simulasi Konservasi 200 Hari', () => {
  // 1. Matriks kombinasi status Subuh x Maghrib x Sabqi x Gerbang pada Fase 3 (dengan & tanpa Maghrib) & Fase 4 (2 Juz/hari)
  const cases = [
    // [phase, magOn, dawnManzil, magManzil, sabqi, gateAction, expManzilAdv, expSabqiAged, expSabaqAdv]
    ['low',  false, 'pass', 'none', 'pass', 'pass', true, true, true],
    ['low',  false, 'pass', 'none', 'pass', 'repeat', true, true, false],
    ['low',  false, 'fail', 'none', 'pass', 'stopped', false, true, false],
    ['low',  false, 'pass', 'none', 'fail', 'stopped', true, false, false],
    ['low',  false, 'fail', 'none', 'fail', 'stopped', false, false, false],
    ['low',  false, 'skip', 'none', 'skip', 'stopped', false, false, false],
    ['low',  true,  'pass', 'pass', 'pass', 'pass', true, true, true],
    ['low',  true,  'pass', 'fail', 'pass', 'stopped', false, true, false],
    ['low',  true,  'fail', 'pass', 'pass', 'stopped', false, true, false],
    ['low',  true,  'pass', 'skip', 'pass', 'stopped', false, true, false],
    ['low',  true,  'pass', 'pass', 'fail', 'auto', true, false, false],
    ['low',  true,  'pass', 'fail', 'pass', 'auto', false, true, false],
    ['high', true,  'pass', 'pass', 'pass', 'pass', true, true, true],
    ['high', true,  'pass', 'fail', 'pass', 'stopped', false, true, false],
    ['high', true,  'pass', 'skip', 'pass', 'stopped', false, true, false],
    ['high', true,  'pass', 'pass', 'fail', 'stopped', true, false, false]
  ];

  for (let ci = 0; ci < cases.length; ci += 1) {
    const [phase, magOn, dMan, mMan, sab, gateAct, expManAdv, expSabAged, expSabaqAdv] = cases[ci];
    const isHv = phase === 'high';
    const h = createHifzHarness({
      fixedNowIso: '2026-11-16T05:10:00+07:00',
      initialStorage: {
        [STORAGE_KEY]: {
          schemaVersion: 10,
          completedDate: '2026-11-16',
          phaseDay: 1,
          sabaqMode: 'one_page',
          sundayNewSabaq: true,
          priorJuzList: isHv ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2],
          lvMaghribEnabled: !isHv && magOn,
          lvPace: (!isHv && magOn) ? 20 : 10,
          HighVolumeJuzPerDay: (isHv && magOn) ? 2 : 1,
          HighVolumeMaghribOn: isHv && magOn,
          manzilCursor: { kind: isHv ? 'juz' : 'page', value: 1 },
          memorizedUnits: [
            { kind: 'line', startLineIdx: 1, endLineIdx: isHv ? 2385 : 600, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
            { kind: 'line', startLineIdx: isHv ? 2386 : 601, endLineIdx: isHv ? 2400 : 615, status: 'sabqi', sabqiPasses: 6, unitMode: 'one_page' }
          ],
          customRoutines: []
        }
      }
    });

    if (dMan !== 'skip') {
      h.click('primaryActionBtn');
      h.click(dMan === 'pass' ? 'dawnStepPassBtn' : 'dawnStepRepeatBtn');
    }
    if (sab !== 'skip') {
      h.click('primaryActionBtn');
      h.click(sab === 'pass' ? 'dawnStepPassBtn' : 'dawnStepRepeatBtn');
    }
    if (dMan === 'pass' && sab === 'pass') {
      h.click('primaryActionBtn');
      h.click('primaryActionBtn');
    }
    if (magOn && mMan !== 'skip') {
      h.setNow('2026-11-16T18:35:00+07:00');
      h.click('primaryActionBtn');
      h.click(mMan === 'pass' ? 'dawnStepPassBtn' : 'dawnStepRepeatBtn');
    }

    if (gateAct === 'auto') {
      h.setNow('2026-11-17T05:10:00+07:00');
    } else {
      h.setNow('2026-11-16T21:20:00+07:00');
      if (gateAct === 'pass') h.click('gatePassBtn');
      else if (gateAct === 'repeat') h.click('gateFailBtn');
      else h.click('primaryActionBtn');
    }

    const st = h.getState();
    assert.strictEqual(st.phaseDay === 2, expManAdv, `phaseDay salah pada kasus indeks ${ci}`);
    assert.strictEqual(st.manzilCursor.value !== 1, expManAdv, `manzilCursor salah pada kasus indeks ${ci}`);
    const startPage = isHv ? 162 : 43;
    const sabUnits = h.ctx.getSabqiUnits(st);
    if (expSabAged && expSabaqAdv) {
      assert.strictEqual(sabUnits.length, 1, `sabqi length salah pada kasus indeks ${ci}`);
      assert.strictEqual(h.ctx.getSabqiUnitPageSpan(sabUnits[0]).startPage, startPage, `sabqi page salah pada kasus indeks ${ci}`);
      assert.strictEqual(sabUnits[0].sabqiPasses, 0, `sabqiPasses salah pada kasus indeks ${ci}`);
    } else if (expSabAged && !expSabaqAdv) {
      assert.strictEqual(sabUnits.length, 0, `sabqi harus kosong pada kasus indeks ${ci}`);
    } else {
      assert.strictEqual(sabUnits.length, 1, `sabqi harus tertahan pada kasus indeks ${ci}`);
      assert.strictEqual(h.ctx.getSabqiUnitPageSpan(sabUnits[0]).startPage, startPage - 1, `sabqi tertahan page salah pada kasus indeks ${ci}`);
      assert.strictEqual(sabUnits[0].sabqiPasses, 6, `sabqiPasses tertahan salah pada kasus indeks ${ci}`);
    }
    assert.strictEqual(h.ctx.deriveActiveFrontier(st).currentPage === startPage + 1, expSabaqAdv, `frontier.currentPage salah pada kasus indeks ${ci}`);
  }

  const hUi = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  hUi.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(hUi, 1, 9)],
    priorJuzList: [1]
  });
  hUi.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(hUi.el('settingsDateMeta'), undefined);
  assert.strictEqual(hUi.el('settingsModalTitle').textContent, 'Jadwal Harian');
  assert.strictEqual(hUi.el('openHelpManualBtn').textContent, '?');
  assert.ok(hUi.el('vizDayLabel').textContent.includes('SENIN (HARI INI)'));
  hUi.setNow('2026-11-17T08:00:00+07:00');
  assert.strictEqual(hUi.el('vizDayLabel').textContent.includes('(HARI INI)'), false);

  hUi.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  hUi.click('sabaqDropdownToggleBtn');
  hUi.el('inpSabaqPage').focus();
  hUi.el('inpSabaqPage').value = '14';
  hUi.engine.render();
  assert.strictEqual(hUi.el('inpSabaqPage').value, '14');
  hUi.window.dispatchEvent({ type: 'pagehide' });
  assert.strictEqual(hUi.ctx.deriveActiveFrontier(hUi.getState()).currentPage, 14);

  const hSim = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        priorJuzList: [],
        sabaqMode: 'one_page',
        sundayNewSabaq: true
      }
    }
  });
  const baseDayMs = new Date('2026-11-16T05:10:00+07:00').getTime();

  for (let d = 0; d < 200; d += 1) {
    const dayStartMs = baseDayMs + d * 86400000;
    hSim.setNow(dayStartMs);
    const before = JSON.parse(JSON.stringify(hSim.getState()));
    const prevPage = hSim.ctx.deriveActiveFrontier(before).currentPage;
    const prevManzilCursor = before.manzilCursor;
    const prevPhaseDay = before.phaseDay;
    const prevSabqiSnap = hSim.ctx.getSabqiUnits(before);
    const hadManzil = before.hifzPhase === 'high'
      ? hSim.ctx.getHVContext(before).fullPages.length > 0
      : hSim.ctx.getLVManzilContext(before).pool.length > 0;
    const hadSabqi = prevSabqiSnap.length > 0;

    const wantManualStop = (d % 29 === 10);
    const wantManzilFail = !wantManualStop && (d % 17 === 5) && hadManzil;
    const wantSabqiFail = !wantManualStop && !wantManzilFail && (d % 19 === 7) && hadSabqi;
    const wantSabaqRepeat = !wantManualStop && !wantManzilFail && !wantSabqiFail && (d % 13 === 4);

    if (wantManualStop) {
      hSim.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
      hSim.click('sabaqFreezeToggleBtn');
      hSim.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
    }

    hSim.click('primaryActionBtn');
    if (wantManzilFail) hSim.click('dawnStepRepeatBtn');
    else hSim.click('dawnStepPassBtn');

    hSim.click('primaryActionBtn');
    if (wantSabqiFail) hSim.click('dawnStepRepeatBtn');
    else hSim.click('dawnStepPassBtn');

    if (!wantManualStop && !wantManzilFail && !wantSabqiFail) {
      hSim.click('primaryActionBtn');
      hSim.click('primaryActionBtn');
    }

    const testAutoRollover = (wantManzilFail || wantSabqiFail) && (d % 2 === 1);
    if (!testAutoRollover) {
      hSim.setNow(dayStartMs + 16 * 3600000 + 10 * 60000);
      if (wantManualStop || wantManzilFail || wantSabqiFail) hSim.click('primaryActionBtn');
      else if (wantSabaqRepeat) hSim.click('gateFailBtn');
      else hSim.click('gatePassBtn');
    } else {
      hSim.setNow(dayStartMs + 86400000);
    }

    if (wantManualStop) {
      hSim.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
      if (hSim.getState().sabaqManualFrozen) hSim.click('sabaqFreezeToggleBtn');
      hSim.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
    }

    const after = hSim.getState();
    const afterSabqi = hSim.ctx.getSabqiUnits(after);
    const afterFrontier = hSim.ctx.deriveActiveFrontier(after);
    assert.ok(afterSabqi.length <= 7);
    assert.ok(afterSabqi.every((item) => item.sabqiPasses >= 0 && item.sabqiPasses <= 6));

    if (wantManzilFail) {
      assert.deepStrictEqual(after.manzilCursor, prevManzilCursor, `Hari ${d}: Manzil tidak boleh maju saat gagal`);
      assert.strictEqual(after.phaseDay, prevPhaseDay);
    } else if (before.hifzPhase === 'high' || hadManzil) {
      assert.strictEqual(after.phaseDay, prevPhaseDay + 1);
    }

    if (wantSabqiFail) {
      assert.deepStrictEqual(
        JSON.parse(JSON.stringify(afterSabqi)),
        JSON.parse(JSON.stringify(prevSabqiSnap)),
        `Hari ${d}: Sabqi tidak boleh menua atau lulus saat ULANGI SABQI BESOK`
      );
    }

    if (wantSabaqRepeat || wantManzilFail || wantSabqiFail || wantManualStop) {
      assert.strictEqual(afterFrontier.currentPage, prevPage);
    } else {
      assert.strictEqual(afterFrontier.currentPage, prevPage + 1);
    }

    const gradSet = new Set(hSim.ctx.getGraduatedFullPages(after));
    const sabqiSet = hSim.ctx.getSabqiCoveredPageSet(after.memorizedUnits, after.targetRange);
    for (const p of gradSet) {
      assert.strictEqual(sabqiSet.has(p), false, `Hari ${d}: duplikasi halaman ${p} di Manzil & Sabqi`);
    }
    assert.strictEqual(gradSet.size + sabqiSet.size, afterFrontier.currentPage - 1, `Hari ${d}: total halaman terkonservasi tidak cocok`);
    for (let pg = 1; pg < afterFrontier.currentPage; pg += 1) {
      assert.ok(gradSet.has(pg) || sabqiSet.has(pg), `Hari ${d}: halaman ${pg} hilang dari Manzil & Sabqi`);
    }
  }
  assert.strictEqual(hSim.getState().hifzPhase, 'high');
});

test('57. [AUDIT KARTU JADWAL & TIMER MANUAL] Matriks Klasifikasi Pil 2 Sumber Shalat x 4 Mode Program x 7 Hari + 148 Kombinasi Rutinitas Kustom & Label Mode Bacaan', () => {
  const h = createAppHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');

  const programConfigs = [
    { name: 'reading',   hifz: false, prior: [],                        lvMag: false, lvPace: 10, hvJuz: 1, hvMag: false },
    { name: 'p3_no_mag', hifz: true,  prior: [1],                       lvMag: false, lvPace: 10, hvJuz: 1, hvMag: false },
    { name: 'p3_mag',    hifz: true,  prior: [1, 2],                    lvMag: true,  lvPace: 20, hvJuz: 1, hvMag: false },
    { name: 'p4_mag',    hifz: true,  prior: [1, 2, 3, 4, 5, 6, 7, 8],  lvMag: false, lvPace: 10, hvJuz: 2, hvMag: true }
  ];

  // 1. Audit seluruh blok bawaan (Subuh, Manzil Maghrib, Gerbang 21:15) lintas 2 sumber shalat x 4 mode x 7 hari (56 jadwal)
  let scheduleChecks = 0;
  for (const pSrc of ['manual', 'gps']) {
    for (const cfg of programConfigs) {
      h.engine.setState({
        prayerSource: pSrc,
        hifzEnabled: cfg.hifz,
        priorJuzList: cfg.prior,
        lvMaghribEnabled: cfg.lvMag,
        lvPace: cfg.lvPace,
        HighVolumeJuzPerDay: cfg.hvJuz,
        HighVolumeMaghribOn: cfg.hvMag,
        manzilCursor: { kind: cfg.prior.length > 7 ? 'juz' : 'page', value: 1 },
        sabaqMode: 'one_page',
        memorizedUnits: [tFullPages(h, 1, 24)],
        customRoutines: []
      });
      h.engine.syncSettingsDrawerUI();

      const expectedDawnTitle = cfg.hifz ? 'Hafalan Al-Quran Subuh' : 'Bacaan Al-Quran Subuh';
      for (let dow = 0; dow < 7; dow += 1) {
        h.pickCustomSelect('selUnifiedDay', String(dow));
        const rows = h.document.querySelectorAll('#unifiedTimelineList .timeline-row');
        const dawnRow = rows.find((r) => r.querySelector('.routine-item-title').textContent === expectedDawnTitle);
        assert.ok(dawnRow, `Blok Subuh hilang pada ${pSrc} ${cfg.name} hari ${dow}`);
        const dawnPills = dawnRow.querySelectorAll('.routine-cat-pills .rcat-pill').map((p) => p.textContent);
        assert.deepStrictEqual(
          dawnPills,
          ['Pada Waktu Shalat', 'Prioritas', 'Durasi Tetap', 'Timer Manual'],
          `Pil blok Subuh salah pada ${pSrc} ${cfg.name} hari ${dow}: ${dawnPills.join(', ')}`
        );
        assert.strictEqual(dawnRow.querySelectorAll('.rcat-pill.is-type-prayer').length, 1);
        assert.strictEqual(dawnRow.querySelectorAll('.rcat-pill.is-type-fixed').length, 0);

        const hasMag = cfg.lvMag || cfg.hvMag;
        const magRow = rows.find((r) => r.querySelector('.routine-item-title').textContent.startsWith('Manzil Maghrib'));
        if (hasMag) {
          assert.ok(magRow, `Blok Maghrib hilang pada ${pSrc} ${cfg.name}`);
          const magPills = magRow.querySelectorAll('.routine-cat-pills .rcat-pill').map((p) => p.textContent);
          assert.deepStrictEqual(
            magPills,
            ['Pada Waktu Shalat', 'Geser Jika Bentrok', 'Durasi Fleksibel (Bisa Dipangkas)', 'Timer Manual'],
            `Pil blok Maghrib salah pada ${pSrc} ${cfg.name}: ${magPills.join(', ')}`
          );
          assert.strictEqual(magRow.querySelectorAll('.rcat-pill.is-type-prayer').length, 1);
        } else {
          assert.strictEqual(magRow, undefined);
        }

        const gateRow = rows.find((r) => r.querySelector('.routine-item-title').textContent.includes('Evaluasi Sebelum Tidur'));
        if (cfg.hifz) {
          assert.ok(gateRow, `Gerbang 21:15 harus ada pada Mode Hafalan ${pSrc}`);
          const gatePills = gateRow.querySelectorAll('.routine-cat-pills .rcat-pill').map((p) => p.textContent);
          assert.deepStrictEqual(gatePills, ['Jadwal Jam', 'Tetap Meski Bentrok', 'Durasi Tetap']);
          assert.strictEqual(gateRow.querySelectorAll('.rcat-pill.is-type-fixed').length, 1);
        } else {
          assert.strictEqual(gateRow, undefined);
        }
        scheduleChecks += 1;
      }
    }
  }
  assert.strictEqual(scheduleChecks, 56);

  // 2. Audit seluruh 37 kombinasi rutinitas kustom x 2 sumber shalat x 2 mode program = 148 kartu di #unifiedTimelineList
  const customCombos = [];
  for (const aType of ['fixed', 'prayer', 'after_block']) {
    for (const policy of ['strict', 'shift', 'skip_if_busy']) {
      for (const flex of [false, true]) {
        for (const gated of [false, true]) {
          customCombos.push({
            id: `combo_${aType}_${policy}_${flex ? 'f' : 's'}_${gated ? 'm' : 'a'}`,
            title: `Kustom ${aType} ${policy}`,
            anchor: aType === 'fixed'
              ? { type: 'fixed', time: '14:00' }
              : (aType === 'prayer' ? { type: 'prayer', prayer: 'ashar', offsetMins: 15 } : { type: 'after_block', blockId: 'primary_hifz', offsetMins: 15 }),
            windowMins: 30,
            durationMins: 20,
            isFlexible: flex,
            startGated: gated,
            conflictPolicy: policy,
            isCommute: false,
            daysOfWeek: [1],
            enabled: true
          });
        }
      }
    }
  }
  customCombos.push({
    id: 'combo_commute',
    title: 'Perjalanan Kantor',
    anchor: { type: 'fixed', time: '11:00' },
    windowMins: 45,
    durationMins: 45,
    isFlexible: false,
    startGated: false,
    conflictPolicy: 'strict',
    isCommute: true,
    daysOfWeek: [1],
    enabled: true
  });
  assert.strictEqual(customCombos.length, 37);

  const expectedTypeMap = { fixed: 'Jadwal Jam', prayer: 'Pada Waktu Shalat', after_block: 'Setelah Aktivitas' };
  const expectedPolMap = { strict: 'Tetap Meski Bentrok', shift: 'Geser Jika Bentrok', skip_if_busy: 'Lewati Jika Bentrok' };
  let customCardChecks = 0;

  h.pickCustomSelect('selUnifiedDay', '1');
  for (const pSrc of ['manual', 'gps']) {
    for (const hifzOn of [false, true]) {
      for (const cDef of customCombos) {
        h.engine.setState({
          prayerSource: pSrc,
          hifzEnabled: hifzOn,
          priorJuzList: [],
          customRoutines: [cDef]
        });
        h.engine.syncSettingsDrawerUI();
        const rows = h.document.querySelectorAll('#unifiedTimelineList .timeline-row');
        const cRow = rows.find((r) => r.querySelector('.routine-item-title').textContent === cDef.title);
        assert.ok(cRow, `Kartu ${cDef.title} tidak terender pada ${pSrc} hifz=${hifzOn}`);
        const pills = cRow.querySelectorAll('.routine-cat-pills .rcat-pill').map((p) => p.textContent);
        const expected = [
          expectedTypeMap[cDef.anchor.type],
          expectedPolMap[cDef.conflictPolicy],
          cDef.isFlexible ? 'Durasi Fleksibel (Bisa Dipangkas)' : 'Durasi Tetap',
          cDef.startGated ? 'Timer Manual' : 'Timer Otomatis'
        ];
        if (cDef.isCommute) expected.push('Perjalanan');
        assert.deepStrictEqual(pills, expected);

        if (cDef.anchor.type === 'after_block') {
          const leftSub = cRow.querySelector('.rt-pill.is-intended .rt-pill-sub').textContent;
          assert.strictEqual(leftSub, hifzOn ? 'Setelah Hafalan Subuh +15m' : 'Setelah Bacaan Subuh +15m');
        }
        customCardChecks += 1;
      }
    }
  }
  assert.strictEqual(customCardChecks, 148);

  // 3. Verifikasi Mode Bacaan menyebut batas 'Waktu Tidur 22:00' (bukan 'Evaluasi 21:15') pada bentrok & lewati
  h.engine.setState({
    hifzEnabled: false,
    prayerSource: 'manual',
    customRoutines: [
      { id: 'late_skip', title: 'Baca Malam', anchor: { type: 'fixed', time: '21:30' }, windowMins: 60, durationMins: 60, isFlexible: false, startGated: false, conflictPolicy: 'skip_if_busy', daysOfWeek: [1], enabled: true },
      { id: 'late_defer', title: 'Belajar Malam', anchor: { type: 'fixed', time: '21:40' }, windowMins: 40, durationMins: 40, isFlexible: false, startGated: false, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
    ]
  });
  const readSched = h.engine.getSchedule(new Date('2026-11-16T05:00:00+07:00'));
  assert.strictEqual(readSched.skippedBlocks[0].reason, 'Melewati Waktu Tidur 10 PM');
  assert.ok(readSched.conflicts.some((c) => c.includes('melebihi waktu tidur (10 PM)')));
  assert.strictEqual(readSched.conflicts.some((c) => c.includes('9:15 PM') || c.includes('21:15')), false);
});

test('58. [DROPDOWN NAMA PANJANG & ANTI-TUMPANG-TINDIH] Jaminan CSS Flexbox, 15 Aktivitas Panjang pada #selUnifiedAfterBlock & #quranTargetPicker, Matriks Geometri 48 Viewport & Cascade', async () => {
  // 1. Audit aturan CSS di Rutinitas.html agar opsi multibaris tidak pernah diperas flexbox ke 40px
  const optionCssBlock = htmlSource.match(/\.cselect-option\s*\{[\s\S]*?\}/);
  assert.ok(optionCssBlock && /flex:\s*0\s+0\s+auto/i.test(optionCssBlock[0]), '.cselect-option harus memiliki flex: 0 0 auto');
  assert.ok(/height:\s*auto/i.test(optionCssBlock[0]), '.cselect-option harus memiliki height: auto');
  assert.ok(/white-space:\s*normal/i.test(optionCssBlock[0]), '.cselect-option harus memiliki white-space: normal');

  const optionLabelCss = htmlSource.match(/\.cselect-option-label\s*\{[\s\S]*?\}/);
  assert.ok(optionLabelCss && /overflow-wrap:\s*anywhere/i.test(optionLabelCss[0]) && /word-break:\s*break-word/i.test(optionLabelCss[0]));

  // [FIX-TEST58-TRIGGER-REGEX] Cocokkan aturan dasar .cselect-trigger secara spesifik (bukan modifier seperti .editor-cat-box .cselect-trigger)
  // dan pastikan tidak ada aturan .cselect-trigger mana pun yang mengunci height ke angka tetap.
  const triggerCss = htmlSource.match(/(?:^|\n)\s*\.cselect-trigger\s*\{[\s\S]*?\}/);
  assert.ok(triggerCss && /height:\s*auto/i.test(triggerCss[0]), '.cselect-trigger harus memiliki height: auto');
  const allTriggerCssBlocks = htmlSource.match(/[^\n]*\.cselect-trigger[^{]*\{[\s\S]*?\}/g) || [];
  assert.ok(allTriggerCssBlocks.length >= 2);
  for (const blk of allTriggerCssBlocks) {
    assert.strictEqual(/(?:^|[;\s{])height:\s*\d/i.test(blk), false, `Aturan .cselect-trigger mengunci height numerik: ${blk}`);
  }
  assert.ok(htmlSource.indexOf(triggerCss[0].trim()) < htmlSource.indexOf('.editor-cat-box .cselect-trigger'));
  assert.ok(/\.unified-editor-modal\s*>\s*\*,\s*#uAnchorBlockRow\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/i.test(htmlSource));
  assert.ok(/\.quran-search-modal\s*>\s*\*,\s*\.quran-search-field\s*>\s*\*,\s*\.prior-juz-grid\s*\{[^}]*flex-shrink:\s*0/i.test(htmlSource));

  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 2. Isi 15 aktivitas dengan nama panjang termasuk contoh persis dari laporan pengguna + kata panjang tanpa spasi
  const longRoutines = [
    {
      id: 'tier_1',
      title: 'TIER 1: MATEMATIKA DISKRIT, KALKULUS LANJUT & ALJABAR LINEAR TERAPAN',
      anchor: { type: 'fixed', time: '07:00' }, windowMins: 60, durationMins: 60, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], enabled: true
    },
    {
      id: 'tier_2',
      title: 'TIER 2: BASIS DATA & PEMROGRAMAN DASAR SAINS DATA',
      anchor: { type: 'fixed', time: '08:15' }, windowMins: 60, durationMins: 60, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], enabled: true
    },
    {
      id: 'tier_unbroken',
      title: 'TIER_X_SUPERLONG_UNBROKEN_TOKEN_TANPA_SPASI_PEMROGRAMAN_BASIS_DATA_001',
      anchor: { type: 'fixed', time: '09:30' }, windowMins: 30, durationMins: 30, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1, 3, 5], enabled: false
    }
  ];
  for (let i = 3; i <= 14; i += 1) {
    longRoutines.push({
      id: `tier_${i}`,
      title: `TIER ${i}: REKAYASA PERANGKAT LUNAK, SISTEM TERDISTRIBUSI & KOMPUTASI AWAN LANJUTAN BAGIAN ${i}`,
      anchor: { type: 'fixed', time: '10:30' }, windowMins: 25, durationMins: 25, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], enabled: true
    });
  }
  h.engine.setState({ customRoutines: longRoutines });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.click('openUnifiedBlockEditorBtn');
  h.setInput('selUnifiedAnchor', 'after_block');

  const afterSel = h.el('selUnifiedAfterBlock');
  assert.strictEqual(afterSel.options.length, 17);
  const tier2Opt = afterSel.options.find((o) => o.value === 'tier_2');
  assert.ok(tier2Opt);
  assert.strictEqual(tier2Opt.textContent, 'SETELAH TIER 2: BASIS DATA & PEMROGRAMAN DASAR SAINS DATA (SETIAP HARI)');

  const trigger = afterSel._cselectTrigger;
  const pop = h.el('customSelectPopover');
  trigger.click();
  assert.strictEqual(pop.classList.contains('hidden'), false);
  const popOpts = pop.querySelectorAll('.cselect-option');
  assert.strictEqual(popOpts.length, 17);
  popOpts.forEach((btn, idx) => {
    const lbl = btn.querySelector('.cselect-option-label');
    assert.strictEqual(lbl.textContent, afterSel.options[idx].textContent);
    const isSel = String(afterSel.options[idx].value) === String(afterSel.value);
    assert.strictEqual(btn.classList.contains('is-selected'), isSel);
    assert.strictEqual(btn.querySelectorAll('.cselect-check').length, isSel ? 1 : 0);
  });
  trigger.click();
  assert.strictEqual(pop.classList.contains('hidden'), true);

  // 3. Matriks geometri 48 viewport (4 tinggi x 4 posisi trigger x 3 lebar) di dalam .confirm-overlay (#unifiedBlockEditorOverlay)
  let geoChecks = 0;
  for (const vh of [568, 667, 800, 915]) {
    for (const vw of [320, 360, 412]) {
      for (const tTopRatio of [0.18, 0.38, 0.60, 0.78]) {
        const tTop = Math.round(vh * tTopRatio);
        const rectBottom = Math.min(vh - 24, tTop + 84);
        h.window.innerHeight = vh;
        h.window.innerWidth = vw;
        pop.scrollHeight = 960;
        trigger._rectOverride = { top: tTop, bottom: rectBottom, left: 20, right: vw - 20, width: vw - 40, height: rectBottom - tTop };
        trigger.click();

        const maxH = parseFloat(pop.style.maxHeight);
        const menuW = parseFloat(pop.style.width);
        const left = parseFloat(pop.style.left);
        assert.ok(left >= 12 && left + menuW <= vw - 12, `Overflow horizontal pada ${vw}x${vh}`);
        assert.ok(maxH >= 80 && maxH <= 304, `Tinggi max tidak valid (${maxH}) pada ${vw}x${vh}`);

        const spaceBelow = Math.max(0, vh - rectBottom - 16);
        const spaceAbove = Math.max(0, tTop - 16);
        if (spaceBelow < 304 && spaceAbove > spaceBelow) {
          assert.strictEqual(pop.style.top, 'auto');
          assert.ok(parseFloat(pop.style.bottom) >= 12);
          assert.ok(maxH <= Math.max(80, spaceAbove));
        } else {
          assert.strictEqual(pop.style.bottom, 'auto');
          assert.strictEqual(parseFloat(pop.style.top), rectBottom + 6);
          assert.ok(maxH <= Math.max(80, spaceBelow));
        }

        trigger.click();
        geoChecks += 1;
      }
    }
  }
  assert.strictEqual(geoChecks, 48);

  // 4. Pilih opsi nama panjang TIER 2, simpan aktivitas turunan, uji pelabelan timeline, proteksi siklus & cascade hari
  h.window.innerHeight = 915;
  h.window.innerWidth = 412;
  delete trigger._rectOverride;
  pop.scrollHeight = 0;

  h.pickCustomSelect('selUnifiedAfterBlock', 'tier_2');
  assert.strictEqual(
    trigger.querySelector('.cselect-trigger-text').textContent,
    'SETELAH TIER 2: BASIS DATA & PEMROGRAMAN DASAR SAINS DATA (SETIAP HARI)'
  );
  h.setInput('inpUnifiedTitle', 'Ringkasan Tier 2');
  h.click('saveUnifiedBlockBtn');

  const childRoutine = h.getState().customRoutines.find((r) => r.title === 'Ringkasan Tier 2');
  assert.ok(childRoutine && childRoutine.anchor.type === 'after_block' && childRoutine.anchor.blockId === 'tier_2');
  const childRow = h.document.querySelectorAll('#unifiedTimelineList .timeline-row')
    .find((r) => r.querySelector('.routine-item-title').textContent === 'Ringkasan Tier 2');
  assert.ok(childRow);
  assert.ok(childRow.querySelector('.rt-pill.is-intended .rt-pill-sub').textContent.includes('Setelah TIER 2: BASIS DATA & PEMROGRAMAN DASAR SAINS DATA'));

  // Edit induk TIER 2: anak ('Ringkasan Tier 2') tidak boleh muncul di opsi (anti-siklus), dan membatasi hari induk men-cascade ke anak
  const editTier2 = h.document.querySelectorAll('#unifiedTimelineList .timeline-row')
    .find((r) => r.querySelector('.routine-item-title').textContent === 'TIER 2: BASIS DATA & PEMROGRAMAN DASAR SAINS DATA')
    .querySelectorAll('.mini-chip-btn')
    .find((b) => b.textContent === 'UBAH');
  editTier2.click();
  assert.strictEqual(afterSel.options.some((o) => o.value === 'tier_2' || o.value === childRoutine.id), false);
  for (const d of [0, 2, 4, 5, 6]) {
    h.clickSelector('.ucday-opt', (b) => b.dataset.ucday === String(d));
  }
  h.click('saveUnifiedBlockBtn');
  const cascadedChild = h.getState().customRoutines.find((r) => r.id === childRoutine.id);
  assert.deepStrictEqual(Array.from(cascadedChild.daysOfWeek), [1, 3]);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 5. Verifikasi #quranTargetPicker dengan banyak opsi panjang (spans + otherSpans) di #customSelectPopover
  h.engine.setState({
    primarySubStep: 1,
    priorJuzList: [1, 2],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'half_page',
    memorizedUnits: [
      tFullPages(h, 35, 35, 'sabqi', 6),
      tLineUnit(h, 37, 1, 37, 8, 'sabqi', 5, 'half_page'),
      tFullPages(h, 39, 39, 'sabqi', 4),
      tLineUnit(h, 41, 1, 41, 8, 'sabqi', 3, 'half_page'),
      tFullPages(h, 43, 43, 'sabqi', 2),
      tAyahUnit(h, 2, 260, 2, 262, 'sabqi', 1)
    ]
  });
  h.setNow('2026-11-16T05:10:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  h.click('quranHeaderSearchBtn');
  const tgtSel = h.el('quranTargetPicker');
  assert.ok(tgtSel.options.length >= 10);
  tgtSel._cselectTrigger.click();
  assert.strictEqual(pop.querySelectorAll('.cselect-option').length, tgtSel.options.length - 1);
  pop.querySelector('.cselect-pop-list').scrollTop = 180;
  pop.querySelectorAll('.cselect-option')[7].click();
  assert.strictEqual(pop.classList.contains('hidden'), true);

  // Verifikasi scrollTop di-reset ke 0 saat membuka dropdown pendek berikutnya dan state disabled Perjalanan pada #selUnifiedConflictPolicy
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.click('openUnifiedBlockEditorBtn');
  const polTrigger = h.el('selUnifiedConflictPolicy')._cselectTrigger;
  polTrigger.click();
  assert.strictEqual(pop.querySelector('.cselect-pop-list').scrollTop, 0);
  polTrigger.click();
  h.click('toggleUnifiedCommuteBtn');
  assert.strictEqual(polTrigger.disabled, true);
  h.click('cancelUnifiedBlockBtn');
});

test('59. [AUDIT PROGRESI FIRST-POOL & RESET-OVERFLOW] Matriks 20 Hari multi_page (1–20 Hal/Hari), First-Pool Fase 4, Auto-Rollover, Stale-Text & Reset Overflow >30 Undo', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });
  const day0Ms = new Date('2026-11-16T05:10:00+07:00').getTime();

  let ppdChecks = 0;
  for (let ppd = 1; ppd <= 20; ppd += 1) {
    h.setNow(day0Ms);
    h.engine.resetState({
      schemaVersion: 10,
      completedDate: '2026-11-16',
      phaseDay: 1,
      priorJuzList: [],
      lvMaghribEnabled: false,
      lvPace: 10,
      manzilCursor: null,
      sabaqMode: 'multi_page',
      pagesPerDay: ppd,
      sundayNewSabaq: true,
      customRoutines: []
    });

    for (let d = 0; d < 7; d += 1) {
      h.setNow(day0Ms + d * 86400000);
      h.click('primaryActionBtn');
      h.click('dawnStepPassBtn');
      h.click('primaryActionBtn');
      h.click('dawnStepPassBtn');
      h.click('primaryActionBtn');
      h.click('primaryActionBtn');
      h.setNow(day0Ms + d * 86400000 + 16 * 3600000 + 10 * 60000);
      h.click('gatePassBtn');
      ppdChecks += 1;
    }

    h.setNow(day0Ms + 7 * 86400000);
    assert.strictEqual(h.ctx.getLVManzilContext(h.getState()).pool.length, 0);
    h.click('primaryActionBtn');
    h.click('dawnStepPassBtn');
    h.click('primaryActionBtn');
    h.click('dawnStepPassBtn');
    h.click('primaryActionBtn');
    h.click('primaryActionBtn');
    h.setNow(day0Ms + 7 * 86400000 + 16 * 3600000 + 10 * 60000);
    h.click('gateFailBtn');
    assert.strictEqual(h.getState().hifzPhase, 'low');
    assert.strictEqual(h.getState().manzilCursor.value, 1, `ppd=${ppd} meloncati Hal. 1 pada hari perdana Manzil`);
    ppdChecks += 1;

    const cycleDays = Math.ceil(ppd / 10);
    const seenFirstCycle = new Set();
    for (let c = 0; c < cycleDays; c += 1) {
      const curDayMs = day0Ms + (8 + c) * 86400000;
      h.setNow(curDayMs);
      const rx = h.engine.getPrescription(h.now());
      assert.strictEqual(rx.manzilSlice.passNo, c + 1);
      rx.manzilSlice.pages.forEach((p) => seenFirstCycle.add(p));
      h.click('primaryActionBtn');
      h.click('dawnStepPassBtn');
      h.click('primaryActionBtn');
      h.click('dawnStepPassBtn');
      h.click('primaryActionBtn');
      h.click('primaryActionBtn');
      h.setNow(curDayMs + 16 * 3600000 + 10 * 60000);
      h.click('gateFailBtn');
      ppdChecks += 1;
    }
    for (let p = 1; p <= ppd; p += 1) {
      assert.strictEqual(seenFirstCycle.has(p), true, `ppd=${ppd} gagal mencakup halaman ${p} di putaran Manzil perdana`);
    }
  }
  assert.strictEqual(ppdChecks, 190);

  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    lvMaghribEnabled: false,
    lvPace: 10,
    manzilCursor: null,
    sabaqManualFrozen: true,
    sabaqFrozenExternal: true,
    sabaqFrozenForNextDay: true,
    sabaqFrozen: true,
    sabqiDawnPassedToday: true,
    completedBlocksToday: ['primary_hifz'],
    sabaqMode: 'multi_page',
    pagesPerDay: 14,
    sundayNewSabaq: true,
    memorizedUnits: Array.from({ length: 7 }, (_, i) => tFullPages(h, 1 + i * 14, 14 + i * 14, 'sabqi', 6 - i)),
    customRoutines: []
  });
  h.setNow(day0Ms + 86400000);
  assert.strictEqual(h.getState().manzilCursor.value, 1);
  assert.deepStrictEqual(Array.from(h.engine.getPrescription(h.now()).manzilSlice.pages), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    manzilCursor: null,
    sabqiDawnPassedToday: true,
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    memorizedUnits: [
      tFullPages(h, 1, 20, 'sabqi', 6),
      tFullPages(h, 21, 40, 'sabqi', 6),
      tFullPages(h, 41, 41, 'sabqi', 6),
      tFullPages(h, 42, 141, 'sabqi', 0)
    ],
    customRoutines: []
  });
  // Set agar frontier tepat di 142 (42..141 terisi tanpa mengaktifkan Manzil) -> di gatePassBtn 1..20, 21..40, 41 lulus bersamaan ke Fase 4
  h.engine.setState({
    memorizedUnits: [
      tFullPages(h, 1, 20, 'sabqi', 6),
      tFullPages(h, 21, 40, 'sabqi', 6),
      tFullPages(h, 41, 41, 'sabqi', 6),
      tFullPages(h, 42, 141, 'sabqi', 5)
    ]
  });
  h.setNow(day0Ms + 16 * 3600000 + 10 * 60000);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().hifzPhase, 'high');
  assert.strictEqual(h.getState().manzilCursor.value, 1);

  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 23), tFullPages(h, 24, 24, 'sabqi', 0)]
  });
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  for (let k = 0; k < 16; k += 1) {
    h.click('primaryActionBtn');
    h.click('resetTimerBtn');
  }
  assert.strictEqual(h.getState().undoStack.some((a) => a.type === 'manzil_freeze'), false);
  h.click('resetTodayBtn');
  assert.strictEqual(h.getState().manzilFailedToday, false);
  assert.strictEqual(h.getState().sabaqFrozen, false);

  // Pastikan resetTodayBtn tetap mempertahankan stop manual dari Pengaturan meski > 30 aksi
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  for (let k = 0; k < 16; k += 1) {
    h.click('primaryActionBtn');
    h.click('resetTimerBtn');
  }
  h.click('resetTodayBtn');
  assert.strictEqual(h.getState().sabaqManualFrozen, true);
  assert.strictEqual(h.getState().sabaqFrozen, true);

  // 5. Penjaga teks DOM usang pada #hifzPrescriptionText saat berpindah dari gerbang 21:15 ke stepper (22:10) dan ke blok standar tanpa target (19:35)
  h.setNow(day0Ms + 16 * 3600000 + 10 * 60000);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    manzilCursor: { kind: 'page', value: 1 },
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true,
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 23), tFullPages(h, 24, 24, 'sabqi', 0)],
    customRoutines: [{

      id: 'non_hifz_evening',
      title: 'Aktivitas Non-Hafalan',
      anchor: { type: 'fixed', time: '19:30' },
      windowMins: 30,
      durationMins: 30,
      isFlexible: false,
      startGated: false,
      includeHifzTarget: false,
      conflictPolicy: 'strict',
      daysOfWeek: [1],
      enabled: true
    }]
  });
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil diulang besok, sedangkan Sabqi maju.');
  h.setNow(day0Ms + 17 * 3600000); // 22:10 -> sleep_block dengan showStepperPreview
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, '');
  h.setNow(day0Ms + 16 * 3600000 + 10 * 60000); // Kembali isi DOM dari presleep_gate lalu langsung ke 19:35
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil diulang besok, sedangkan Sabqi maju.');
  h.setNow(day0Ms + 14 * 3600000 + 25 * 60000); // 19:35 -> non_hifz_evening tanpa includeHifzTarget
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, '');
});



test('60. [AUDIT LABEL UI MENYELURUH] Matriks formatFrozenTargetShort (48+ Kasus), Label Manzil <7/>7 Juz, Timer Choice Cue, Stale Gate, Hints Mode Bacaan & LockScreen Maghrib', () => {
  const lockCalls = [];
  const h = createHifzHarness({
    fixedNowIso: '2026-12-01T12:20:00+07:00',
    androidBridge: {
      updateLockScreen: (t, txt, secs, active, running) => lockCalls.push({ t, txt, secs, active, running }),
      isSystemDarkMode: () => false,
      setSystemTheme: () => {}
    }
  });

  // 1. Matriks lengkap formatFrozenTargetShort: 2 hasManzilTarget x 3 sabqiCnt (0,1,7) x 7 kombinasi fail/manual + kasus petang Maghrib (50+ kasus)
  // Memastikan HANYA komponen yang benar-benar gagal & ada yang muncul sebagai 'Ulangi ...', tanpa menambahkan 'Sabaq Dihentikan' ke label gagal.
  let frozenUiChecks = 0;
  for (const hasManzil of [false, true]) {
    for (const sabqiCnt of [0, 1, 7]) {

      const priorSeed = hasManzil ? [30] : [];
      const units = Array.from({ length: sabqiCnt }, (_, idx) => tFullPages(h, idx + 1, idx + 1, 'sabqi', (sabqiCnt - 1) - idx));
      for (const mFail of [false, true]) {
        for (const sFail of [false, true]) {
          for (const manualStop of [false, true]) {
            if (!mFail && !sFail && !manualStop) continue;
            h.setNow('2026-12-01T12:20:00+07:00');
            h.engine.resetState({
              schemaVersion: 10,
              completedDate: '2026-12-01',
              completedBlocksToday: ['primary_hifz'],
              priorJuzList: priorSeed,
              manzilCursor: hasManzil ? { kind: 'page', value: 582 } : null,
              manzilFailedToday: mFail,
              sabqiFailedToday: sFail,
              sabqiDawnPassedToday: !sFail && sabqiCnt > 0,
              sabaqManualFrozen: manualStop,
              sabaqFrozenExternal: manualStop,
              sabaqFrozenForNextDay: manualStop,
              sabaqFrozen: true,
              sabaqMode: 'one_page',
              sundayNewSabaq: true,
              memorizedUnits: units
            });
            assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'daily_dzuhur_hifz');
            const effM = mFail && hasManzil;
            const effS = sFail && sabqiCnt > 0;
            const expected = (effM && effS)
              ? 'Ulangi Manzil & Sabqi'
              : (effM ? 'Ulangi Manzil' : (effS ? 'Ulangi Sabqi' : 'Sabaq Dihentikan'));
            const dispShort = h.engine.getSchedule(h.now()).hifz.targetShort;
            assert.strictEqual(dispShort, expected, `Label Dzuhur salah untuk m=${mFail}, s=${sFail}, hasM=${hasManzil}, sab=${sabqiCnt}`);
            if (!effM && !effS) {
              assert.strictEqual(h.el('rxStartFinish').classList.contains('hidden'), true);
              assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Sabaq Dihentikan');
            } else {
              assert.strictEqual(h.el('rxStartFinish').classList.contains('hidden'), false);
              assert.strictEqual(h.el('prescriptionKicker').textContent, (effM && effS) ? '1. ULANGI MANZIL' : (effM ? 'ULANGI MANZIL' : 'ULANGI SABQI'));
            }
            frozenUiChecks += 1;

            if (manualStop) {
              const prevSched = h.engine.getSchedule(new Date('2026-12-02T05:00:00+07:00'), 0, true);
              assert.strictEqual(prevSched.hifz.targetShort, 'Sabaq Dihentikan');
              frozenUiChecks += 1;
            }
          }
        }
      }
    }
  }
  assert.strictEqual(frozenUiChecks, 66);

  // Uji khusus kartu kustom malam (19:35, includeHifzTarget: true) setelah gagal Manzil Maghrib vs gagal keduanya
  h.setNow('2026-12-01T19:35:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    completedBlocksToday: ['primary_hifz', 'daily_dzuhur_hifz', 'lv_maghrib_manzil'],
    priorJuzList: [2],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 22 },
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true,
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 4, 4, 'sabqi', 0)],
    customRoutines: [{
      id: 'malam_hifz',
      title: 'Penguatan Malam',
      anchor: { type: 'fixed', time: '19:30' },
      windowMins: 30,
      durationMins: 30,
      isFlexible: false,
      startGated: false,
      includeHifzTarget: true,
      conflictPolicy: 'strict',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }]
  });
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'ULANGI MANZIL');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 22 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 31 Baris 15');
  assert.strictEqual(h.el('primaryInlineNextBtn').textContent, '>');
  h.click('primaryInlineNextBtn');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 32 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 41 Baris 15');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI >');

  h.engine.setState({ sabqiFailedToday: true, sabqiDawnPassedToday: false });
  h.engine.render();
  assert.strictEqual(h.el('prescriptionKicker').textContent, '1. ULANGI MANZIL');
  assert.strictEqual(h.el('stepperBars').classList.contains('two-steps'), true);
  assert.strictEqual(h.el('stepBar0').classList.contains('active'), true);
  assert.strictEqual(h.el('stepBar1').classList.contains('active'), false);
  h.click('primaryInlineNextBtn');
  assert.strictEqual(h.el('primaryInlineNextBtn').textContent, 'SABQI >');
  h.click('primaryInlineNextBtn');
  assert.strictEqual(h.el('prescriptionKicker').textContent, '2. ULANGI SABQI');
  assert.strictEqual(h.el('stepBar1').classList.contains('active'), true);
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 4 Baris 1');
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< MANZIL');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI >');

  // 2. Audit label Phase 3 steps[0].label, manzilShort, targetShort & Phase 4 empty roster (40+ kasus)
  h.setNow('2026-12-01T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    sabaqMode: 'one_page'
  });
  const rxP3Empty = h.engine.getPrescription(new Date('2026-12-06T05:10:00+07:00'));
  assert.strictEqual(rxP3Empty.steps[0].label, '1. MANZIL (BELUM ADA)');
  assert.strictEqual(rxP3Empty.targetShort, 'Audit Minggu (Belum ada Manzil)');
  const rxP3EmptyMon = h.engine.getPrescription(new Date('2026-12-07T05:10:00+07:00'));
  assert.strictEqual(rxP3EmptyMon.targetShort, 'Halaman 1');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 5, 'manzil', 7, 'half_page'),
      tLineUnit(h, 2, 3, 2, 4, 'manzil', 7, 'quarter_page'),
      ...[3, 4, 5, 6, 7, 8, 9].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  assert.strictEqual(h.ctx.getLVManzilContext(h.getState()).pool.length, 0);
  const rxP3PartialOnly = h.engine.getPrescription(h.now());
  assert.strictEqual(rxP3PartialOnly.steps[0].label, '1. MANZIL (2 HALAMAN PARSIAL)');
  assert.ok(rxP3PartialOnly.targetShort.includes('+ Manzil Halaman 1 & 2'));
  assert.strictEqual(rxP3PartialOnly.targetShort.includes('Belum ada'), false);
  assert.strictEqual(rxP3PartialOnly.steps[0].spans.length, 2);
  assert.strictEqual(rxP3PartialOnly.steps[0].spans[0].startText, 'Hal. 1 Baris 2');
  assert.strictEqual(rxP3PartialOnly.steps[0].spans[0].finishText, 'Hal. 1 Baris 5');
  assert.strictEqual(rxP3PartialOnly.steps[0].spans[1].startText, 'Hal. 2 Baris 3');
  assert.strictEqual(rxP3PartialOnly.steps[0].spans[1].finishText, 'Hal. 2 Baris 4');
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), true);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 2, 2, 'manzil', 7),
      tLineUnit(h, 3, 1, 3, 4, 'manzil', 7, 'quarter_page'),
      ...[4, 5, 6, 7, 8, 9, 10].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  assert.deepStrictEqual(Array.from(h.ctx.getLVManzilContext(h.getState()).pool), [2]);
  const rxP3MixedGap = h.engine.getPrescription(h.now());
  assert.strictEqual(rxP3MixedGap.steps[0].label, '1. MANZIL (1 HALAMAN)');
  assert.strictEqual(rxP3MixedGap.targetShort, 'Halaman 11 + Manzil Halaman 2 + halaman 1 & halaman 3');
  assert.strictEqual(rxP3MixedGap.steps[0].spans.length, 2);
  assert.strictEqual(rxP3MixedGap.steps[0].spans[0].startText, 'Hal. 1 Baris 2');
  assert.strictEqual(rxP3MixedGap.steps[0].spans[0].finishText, 'Hal. 1 Baris 4');
  assert.strictEqual(rxP3MixedGap.steps[0].spans[1].startText, 'Hal. 2 Baris 1');
  assert.strictEqual(rxP3MixedGap.steps[0].spans[1].finishText, 'Hal. 3 Baris 4');
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), true);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    lvMaghribEnabled: false,
    lvPace: 10,
    manzilCursor: { kind: 'page', value: 2 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 2, 11, 'manzil', 7),
      ...[12, 13, 14, 15, 16, 17, 18].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  const rxP3LeadOnly = h.engine.getPrescription(h.now());
  assert.strictEqual(rxP3LeadOnly.steps[0].spans.length, 2);
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), true);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 2 },
    completedBlocksToday: ['primary_hifz'],
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 1, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 2, 13, 'manzil', 7),
      tLineUnit(h, 14, 1, 14, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 15, 22, 'manzil', 7),
      ...[23, 24, 25, 26, 27, 28, 29].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ],
    customRoutines: []
  });
  const rxP3MagLead = h.engine.getPrescription(h.now());
  assert.strictEqual(rxP3MagLead.steps[0].spans.length, 2);
  assert.ok(rxP3MagLead.steps[0].cue.startsWith('Maghrib · '));
  assert.strictEqual(rxP3MagLead.maghribPart.spans.length, 2);
  assert.strictEqual(rxP3MagLead.maghribPart.spans[0].startText, 'Hal. 12 Baris 1');
  assert.strictEqual(rxP3MagLead.maghribPart.spans[0].finishText, 'Hal. 14 Baris 4');
  assert.strictEqual(rxP3MagLead.maghribPart.spans[1].startText, 'Hal. 15 Baris 1');
  assert.strictEqual(rxP3MagLead.maghribPart.spans[1].finishText, 'Hal. 22 Baris 15');
  h.setNow('2026-12-01T18:35:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'lv_maghrib_manzil');
  assert.strictEqual(h.el('blockProtocol').classList.contains('hidden'), true);
  h.setNow('2026-12-01T05:10:00+07:00');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8, 9],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 4, 'manzil', 7),
      tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page'),
      tFullPages(h, 6, 21, 'manzil', 7),
      ...[22, 23, 24, 25, 26, 27, 28].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  const rxP4GapSpans = h.engine.getPrescription(h.now());
  assert.strictEqual(rxP4GapSpans.steps[0].spans.length, 2);
  assert.strictEqual(rxP4GapSpans.steps[0].spans[0].finishText, 'Hal. 5 Baris 8');
  assert.strictEqual(rxP4GapSpans.steps[0].spans[1].startText, 'Hal. 6 Baris 1');
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), true);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8, 9],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    manzilCursor: { kind: 'juz', value: 1 },
    completedBlocksToday: ['primary_hifz'],
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 14, 'manzil', 7),
      tLineUnit(h, 15, 1, 15, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 16, 21, 'manzil', 7),
      ...[22, 23, 24, 25, 26, 27, 28].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ],
    customRoutines: []
  });
  const rxP4MagInternal = h.engine.getPrescription(h.now());
  assert.strictEqual(rxP4MagInternal.steps[0].spans.length, 1);
  assert.strictEqual(rxP4MagInternal.maghribPart.spans.length, 2);
  assert.strictEqual(rxP4MagInternal.maghribPart.spans[0].finishText, 'Hal. 15 Baris 4');
  assert.strictEqual(rxP4MagInternal.maghribPart.spans[1].startText, 'Hal. 16 Baris 1');
  h.setNow('2026-12-01T18:35:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'hv_maghrib_manzil');
  assert.strictEqual(h.el('blockProtocol').classList.contains('hidden'), true);
  h.setNow('2026-12-01T05:10:00+07:00');

  let splitLabelChecks = 0;
  for (let poolSize = 2; poolSize <= 25; poolSize += 1) {
    for (const pace of [10, 20]) {
      const gradPages = Array.from({ length: poolSize }, (_, i) => i + 1);
      h.engine.resetState({
        schemaVersion: 10,
        completedDate: '2026-12-01',
        priorJuzList: [],
        lvMaghribEnabled: true,
        lvPace: pace,
        manzilCursor: { kind: 'page', value: 1 },
        sabaqMode: 'one_page',
        memorizedUnits: [
          tFullPages(h, 1, poolSize, 'manzil', 7),
          ...Array.from({ length: 7 }, (_, i) => tFullPages(h, poolSize + 1 + i, poolSize + 1 + i, 'sabqi', 6 - i))
        ]
      });
      assert.strictEqual(h.ctx.getLVManzilContext(h.getState()).pool.length, gradPages.length);
      const rxSplit = h.engine.getPrescription(h.now());
      const expectedDawnCount = Math.ceil(Math.min(poolSize, pace) / 2);
      assert.strictEqual(rxSplit.steps[0].label, `1. MANZIL (${expectedDawnCount} HALAMAN · SUBUH)`);
      splitLabelChecks += 1;
    }
  }
  assert.strictEqual(splitLabelChecks, 48);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 141, 'sabqi', 0)]
  });
  const rxP4EmptySun = h.engine.getPrescription(new Date('2026-12-06T05:10:00+07:00'));
  assert.strictEqual(rxP4EmptySun.steps[0].label, '1. MANZIL (BELUM ADA)');
  assert.strictEqual(rxP4EmptySun.targetShort, 'Audit Minggu (Belum ada Manzil)');
  const rxP4EmptyMon = h.engine.getPrescription(new Date('2026-12-07T05:10:00+07:00'));
  assert.strictEqual(rxP4EmptyMon.targetShort, 'Halaman 142');

  h.setNow('2026-12-01T05:00:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [1, 2],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 42, 42, 'sabqi', 0)],
    customRoutines: [{
      id: 'kustom_manual',
      title: 'Belajar Mandiri',
      anchor: { type: 'fixed', time: '14:00' },
      windowMins: 40,
      durationMins: 30,
      isFlexible: false,
      startGated: true,
      conflictPolicy: 'strict',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      enabled: true
    }]
  });
  h.click('primaryActionBtn');
  h.setNow('2026-12-01T05:30:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS MANZIL HABIS · +00:00');
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);
  assert.strictEqual(h.el('liveTimer').textContent, '01:00:00');
  h.tick(); // Uji fast-path renderHeartbeat() mempertahankan status habis & label batas Manzil
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS MANZIL HABIS · +00:00');
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);

  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.setNow('2026-12-01T06:00:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS SABQI HABIS · +00:00');
  assert.strictEqual(h.el('liveTimer').textContent, '30:00');
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);

  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.setNow('2026-12-01T06:30:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS SABAQ HABIS · +00:00');
  assert.strictEqual(h.el('liveTimer').textContent, '00:00');
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);
  h.click('primaryActionBtn');

  h.setNow('2026-12-01T14:00:00+07:00');
  h.click('primaryActionBtn');
  h.setNow('2026-12-01T14:30:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);
  h.click('primaryActionBtn');

  lockCalls.length = 0;
  h.setNow('2026-12-01T18:30:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'lv_maghrib_manzil');
  assert.ok(lockCalls.some((c) => c.txt.includes('Mulai Hal.') && c.txt.includes('Selesai Hal.')));
  h.click('primaryActionBtn');
  h.setNow('2026-12-01T19:05:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);
  h.tick();
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);

  // 4. Stale manzilFailedToday / sabqiFailedToday di gerbang 21:15, #freezeBanner, & Pengaturan saat target dihapus/dikosongkan
  // Pastikan unit sabqi mulai dari Halaman 1 agar benar-benar belum ada halaman yang lulus ke Manzil (pool = []).
  h.setNow('2026-12-01T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true,
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 1, 'sabqi', 0)]
  });
  assert.strictEqual(h.el('hifzPrescriptionText').textContent.includes('Manzil diulang besok'), false);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Sabqi maju.');
  assert.strictEqual(h.el('freezeReasonText').textContent, 'SABAQ DIHENTIKAN');
  assert.strictEqual(h.el('freezeDayText').textContent, 'UBAH DI PENGATURAN');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('sabaqProgressHint').textContent, '');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, false);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [2],
    manzilDawnPassedToday: true,
    sabqiFailedToday: true,
    sabaqFrozen: true,
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 4)]
  });
  assert.strictEqual(h.el('hifzPrescriptionText').textContent.includes('Sabqi diulang besok'), false);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil maju.');
  assert.strictEqual(h.el('freezeReasonText').textContent, 'SABAQ DIHENTIKAN');
  assert.strictEqual(h.el('freezeDayText').textContent, 'UBAH DI PENGATURAN');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('sabaqProgressHint').textContent, '');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, false);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  let hintChecks = 0;
  for (const hifzOn of [false, true]) {
    for (const pSrc of ['manual', 'gps']) {
      for (const phaseFlag of ['low', 'high']) {
        for (const magOn of [false, true]) {
          h.engine.resetState({
            schemaVersion: 10,
            completedDate: '2026-12-01',
            hifzEnabled: hifzOn,
            prayerSource: pSrc,
            priorJuzList: phaseFlag === 'high' ? [1, 2, 3, 4, 5, 6, 7, 8] : [1],
            lvMaghribEnabled: magOn,
            lvPace: magOn ? 20 : 10,
            HighVolumeJuzPerDay: 1,
            HighVolumeMaghribOn: magOn,
            manzilCursor: { kind: phaseFlag === 'high' ? 'juz' : 'page', value: 1 },
            sabaqMode: 'one_page',
            memorizedUnits: [tFullPages(h, 1, phaseFlag === 'high' ? 161 : 24)]
          });
          h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
          assert.strictEqual(h.el('lvSlotHint').textContent.includes('Shubuh'), false);
          assert.strictEqual(h.el('hvSlotHint').textContent.includes('Shubuh'), false);
          h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
          const pHint = h.el('prayerTimingHint').textContent;
          if (!hifzOn) {
            assert.ok(pHint.includes('Bacaan Subuh'));
            assert.strictEqual(pHint.includes('Hafalan Subuh'), false);
            assert.strictEqual(pHint.includes('Manzil Maghrib'), false);
          } else {
            assert.ok(pHint.includes('Hafalan Subuh'));
            assert.strictEqual(pHint.includes('Manzil Maghrib'), magOn);
          }
          h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
          hintChecks += 1;
        }
      }
    }
  }
  assert.strictEqual(hintChecks, 16);
});

test('61. [AUDIT BACAAN & TRANSISI MODE] Anti-Drift Timer Mode Bacaan (30m x 5 Mode x 2 Shalat), Label Target/Khatam Selesai, Modal Juz & Transisi Bacaan -> Hafalan', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  // 1. Uji anti-drift jendela Bacaan Al-Quran Subuh selama timer 30 menit berjalan + efek ke after_block & shift
  const h = createAppHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: false,
        manualPrayerTimes: { subuh: '04:45', dzuhur: '12:00', ashar: '15:15', maghrib: '18:00', isya: '19:15' },
        customRoutines: [
          { id: 'shift_pagi', title: 'Sarapan', anchor: { type: 'fixed', time: '05:25' }, windowMins: 20, durationMins: 20, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'after_bacaan', title: 'Dzikir Pagi', anchor: { type: 'after_block', blockId: 'primary_hifz', offsetMins: 30 }, windowMins: 30, durationMins: 30, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
        ]
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  h.click('primaryActionBtn');
  assert.strictEqual(h.engine.getSelection(h.now()).timerRunning, true);
  for (let m = 1; m < 30; m += 1) {
    h.setNow(`2026-11-16T05:${String(m).padStart(2, '0')}:00+07:00`);
    const sched = h.engine.getSchedule(h.now());
    const pBlk = sched.blocks.find((b) => b.id === 'primary_hifz');
    const shiftBlk = sched.blocks.find((b) => b.id === 'shift_pagi');
    const afterBlk = sched.blocks.find((b) => b.id === 'after_bacaan');
    assert.strictEqual(pBlk.start, '05:00');
    assert.strictEqual(pBlk.end, '05:30', `Jendela Mode Bacaan bergeser di menit ${m}: ${pBlk.end}`);
    assert.strictEqual(shiftBlk.start, '05:35');
    assert.strictEqual(afterBlk.start, '06:00');
    assert.strictEqual(h.el('blockWindow'), undefined);
    assert.strictEqual(h.el('stateLabel').textContent, 'AKTIF · 5 AM → 5:30 AM');
    assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
    assert.strictEqual(h.el('timersGrid').classList.contains('is-single'), false);
    assert.strictEqual(h.el('resetTimerBtn').classList.contains('hidden'), false);
    assert.strictEqual(h.engine.getSelection(h.now()).targetSecs, (30 - m) * 60);
  }
  // Lewat batas timer (05:40 tanpa klik selesai): batas akhir meluas ke 05:40.
  // shift_pagi (startGated: true) mulai tepat pukul 05:40 karena 05:40 >= 05:40 (tanpa overlap),
  // sedangkan blok startGated: false yang asal mulainya bertabrakan (< 05:40) tergeser dengan jeda 5m ke 05:45.
  h.setNow('2026-11-16T05:40:00+07:00');
  const schedOver = h.engine.getSchedule(h.now());
  assert.strictEqual(schedOver.blocks.find((b) => b.id === 'primary_hifz').end, '05:40');
  assert.strictEqual(schedOver.blocks.find((b) => b.id === 'shift_pagi').start, '05:40');
  assert.strictEqual(h.el('stateLabel').textContent, 'AKTIF · 5 AM → 5:40 AM');

  h.engine.setState({
    customRoutines: [
      { id: 'auto_pagi', title: 'Otomatis Pagi', anchor: { type: 'fixed', time: '05:15' }, windowMins: 15, durationMins: 15, isFlexible: true, startGated: false, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
    ]
  });
  assert.strictEqual(h.engine.getSchedule(h.now()).blocks.find((b) => b.id === 'auto_pagi').start, '05:45');

  // Matriks UI #stateBadge (#stateLabel) di luar <main> & pemisahan penuh #freezeBanner vs #scheduleWarnBanner (termasuk kasus 20:38)
  const badgeEl = h.el('stateBadge');
  assert.ok(badgeEl.parentElement && badgeEl.parentElement.classList.contains('shell-status-strip'));
  assert.strictEqual(badgeEl.closest('.shell-main'), null);

  // Skenario screenshot 20:38 (Hafalan Subuh bergeser 20:38 -> 22:08 + Dzuhur melebihi waktu tidur + freeze aktif bersamaan)
  const hBanner = createHifzHarness({
    fixedNowIso: '2026-11-16T20:38:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        sabaqFrozen: true,
        sabaqManualFrozen: true,
        sabaqFrozenForNextDay: true
      }
    }
  });
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'BERGESER · 8:38 PM → 10:08 PM');
  assert.strictEqual(hBanner.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(hBanner.el('timerModeLabel').textContent, 'RENTANG 90 MENIT');
  assert.strictEqual(hBanner.el('windowSubtimerBox'), undefined);
  assert.strictEqual(hBanner.el('liveTimer').textContent, '01:30:00');
  assert.strictEqual(hBanner.el('primaryActionBtn').textContent, 'MULAI MANZIL >');
  assert.strictEqual(hBanner.el('subStepTime'), undefined);
  assert.strictEqual(hBanner.el('freezeBanner').classList.contains('hidden'), false);
  assert.strictEqual(hBanner.el('freezeReasonText').textContent, 'SABAQ DIHENTIKAN');
  assert.strictEqual(hBanner.el('scheduleWarnBanner').classList.contains('hidden'), false);
  assert.ok(hBanner.el('scheduleWarnText').textContent.includes('1 AKTIVITAS MELEBIHI WAKTU TIDUR'));
  assert.ok(hBanner.el('scheduleWarnText').textContent.includes('BENTROK 1'));

  // Ketuk #scheduleWarnBanner -> langsung membuka tab Jadwal, pil overflow di kartu Subuh, & 1 kotak waktu pada kartu yang tidak bergeser
  hBanner.click('scheduleWarnBanner');
  assert.strictEqual(hBanner.el('settingsOverlay').classList.contains('hidden'), false);
  assert.ok(hBanner.document.querySelectorAll('.nav-pill-btn').find((b) => b.dataset.navView === 'schedule').classList.contains('is-active'));
  assert.strictEqual(hBanner.document.querySelector('.protocol-cat-panel[data-cat-panel="schedule"]').classList.contains('hidden'), false);
  const hifzRow = hBanner.document.querySelectorAll('#unifiedTimelineList .timeline-row')
    .find((r) => r.querySelector('.routine-item-title').textContent === 'Hafalan Al-Quran Subuh');
  assert.ok(hifzRow.querySelectorAll('.rcat-pill.is-status-warn').some((p) => p.textContent === 'Melebihi Waktu Tidur'));
  assert.strictEqual(hifzRow.querySelectorAll('.rt-pill').length, 2);
  const gateRow = hBanner.document.querySelectorAll('#unifiedTimelineList .timeline-row')
    .find((r) => r.querySelector('.routine-item-title').textContent.includes('Evaluasi Sebelum Tidur'));
  assert.strictEqual(gateRow.querySelectorAll('.rt-pill').length, 1);
  assert.strictEqual(gateRow.querySelector('.rt-pill-kicker').textContent, 'JADWAL');

  // Lihat hari selain hari ini (Selasa) pada Jadwal -> blok dilewati berlabel 'STATUS JADWAL'
  hBanner.engine.setState({
    customRoutines: [
      { id: 'tue_strict', title: 'Rapat Selasa', anchor: { type: 'fixed', time: '10:00' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [2], enabled: true },
      { id: 'tue_skip', title: 'Olahraga Selasa', anchor: { type: 'fixed', time: '10:00' }, windowMins: 30, durationMins: 30, isFlexible: false, conflictPolicy: 'skip_if_busy', daysOfWeek: [2], enabled: true }
    ]
  });
  hBanner.pickCustomSelect('selUnifiedDay', '2');
  const skipTueRow = hBanner.document.querySelectorAll('#unifiedTimelineList .timeline-row.is-skipped')[0];
  assert.strictEqual(skipTueRow.querySelector('.rt-pill.is-actual .rt-pill-kicker').textContent, 'STATUS JADWAL');

  // Tab Shalat default manual menyembunyikan 5 pil baca-saja, GPS menampilkannya, lalu cek BERIKUTNYA pada manual (04:44 dan 04:45 setelah Subuh diubah)
  hBanner.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  assert.strictEqual(hBanner.el('prayerReadOnlyPills').classList.contains('hidden'), true);
  assert.strictEqual(hBanner.el('subuhOffsetSection').classList.contains('hidden'), false);
  hBanner.setInput('selPrayerSource', 'gps');
  assert.strictEqual(hBanner.el('prayerReadOnlyPills').classList.contains('hidden'), false);
  hBanner.setInput('selPrayerSource', 'manual');
  assert.strictEqual(hBanner.el('prayerReadOnlyPills').classList.contains('hidden'), true);
  hBanner.setNow('2026-11-16T04:44:00+07:00');
  hBanner.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'BERIKUTNYA · 4:45 AM → 6:15 AM');
  hBanner.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  hBanner.setInput('inpSubuh', '04:45');
  hBanner.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Cek status TERKUNCI (22:05), BERIKUTNYA (04:45 saat Subuh 04:45), BESOK (21:30 setelah gate), & presleep_gate tanpa #blockProtocol berulang
  hBanner.setNow('2026-11-16T22:05:00+07:00');
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'TERKUNCI · 10 PM → 4:45 AM');
  hBanner.setNow('2026-11-16T04:45:00+07:00');
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'BERIKUTNYA · 5 AM → 6:30 AM');
  hBanner.engine.setState({ completedBlocksToday: ['primary_hifz'], sabaqFrozen: false, sabaqManualFrozen: false, manzilDawnPassedToday: true, sabqiDawnPassedToday: true, customRoutines: [] });
  hBanner.setNow('2026-11-16T21:20:00+07:00');
  assert.strictEqual(hBanner.el('blockProtocol').classList.contains('hidden'), true);
  hBanner.click('gatePassBtn');
  hBanner.setNow('2026-11-16T21:30:00+07:00');
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'BESOK · 5 AM → 6:30 AM');
  assert.strictEqual(hBanner.el('scheduleWarnBanner').classList.contains('hidden'), true);

  // Sapuan 5 mode target x 2 sumber shalat pada Mode Bacaan saat timer aktif +15 menit
  let modePrayerChecks = 0;
  for (const pSrc of ['manual', 'gps']) {
    for (const mode of ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah']) {
      h.setNow('2026-11-16T04:00:00+07:00');
      h.engine.resetState({
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: false,
        prayerSource: pSrc,
        sabaqMode: mode,
        pagesPerDay: 2,
        ayahsPerDay: 5,
        readingCursor: mode === 'ayah'
          ? { kind: 'ayah', pos: h.ctx.getCumulativeAyahIndex(2, 1), completed: false }
          : { kind: 'line', pos: h.ctx.toGlobalLineIndex(2, 3), completed: false },
        customRoutines: []
      });

      const baseSched = h.engine.getSchedule(h.now());
      const baseStartMins = baseSched.blocks.find((b) => b.id === 'primary_hifz').origStartMins;
      h.setNow(new Date('2026-11-16T00:00:00+07:00').getTime() + baseStartMins * 60000);
      h.click('primaryActionBtn');
      h.advanceMs(15 * 60000);
      const midBlk = h.engine.getSchedule(h.now()).blocks.find((b) => b.id === 'primary_hifz');
      assert.strictEqual(midBlk.endMins, baseStartMins + 30);
      modePrayerChecks += 1;
    }
  }
  assert.strictEqual(modePrayerChecks, 10);

  // 2. Uji konsistensi label Mode Bacaan (toast, penekanan modal Sabqi saat pindah juz, status selesai & badge Quran)
  h.setNow('2026-11-16T05:00:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    hifzEnabled: false,
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    readingCursor: { kind: 'line', pos: h.ctx.toGlobalLineIndex(588, 1), completed: false },
    memorizedUnits: [585, 586, 587].map((p, i) => tFullPages(h, p, p, 'sabqi', 2 - i))
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqTargetJuz', '29');
  assert.strictEqual(h.el('confirmJuzSwitchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.getState().targetRange.targetJuz, 29);

  for (const m of ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah']) {
    h.setInput('selSabaqMode', m);
    assert.strictEqual(h.el('drawerFeedback').textContent.includes('SABAQ'), false);
    assert.ok(h.el('drawerFeedback').textContent.includes('MODE BACAAN'));
  }
  h.setInput('selSabaqMode', 'half_page');
  h.setInput('inpSabaqPage', '565');
  assert.ok(h.el('drawerFeedback').textContent.includes('HALAMAN BACAAN 565'));
  h.clickSelector('#sabaqHalfSlotRow .sslot-opt', (b) => b.getAttribute('data-sslot') === '1');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'POSISI BACAAN DIPERBARUI');

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.engine.setState({ sabaqMode: 'one_page', targetRange: tRangeFromJuz(h, 29), readingCursor: { kind: 'line', pos: h.ctx.toGlobalLineIndex(581, 15), completed: true } });
  h.engine.render();
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'TARGET BACAAN SELESAI');
  assert.ok(h.el('blockProtocol').textContent.includes('Target Juz 29 selesai'));

  h.engine.setState({ sabaqMode: 'one_page', targetRange: tCustomRange(h, 1, 604), readingCursor: { kind: 'line', pos: h.ctx.toGlobalLineIndex(604, 15), completed: true } });
  h.engine.render();
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'KHATAM 30 JUZ SELESAI');
  assert.ok(h.el('blockProtocol').textContent.includes('Khatam 30 Juz selesai'));

  h.engine.setState({
    hifzEnabled: true,
    primarySubStep: 2,
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 29),
    memorizedUnits: [tFullPages(h, 562, 580), tFullPages(h, 581, 581, 'sabqi', 0)]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.ok(h.el('quranLocationStatus').textContent.includes('Aktif: Sabaq (selesai)'));
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  const hTrans = createAppHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });
  hTrans.click('primaryActionBtn');
  hTrans.click('primaryActionBtn');
  assert.ok(hTrans.getState().completedBlocksToday.includes('primary_hifz'));
  assert.strictEqual(hTrans.ctx.deriveActiveFrontier(hTrans.getState()).subSlot, 1);

  hTrans.setNow('2026-11-16T08:00:00+07:00');
  hTrans.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  hTrans.click('hifzModeToggleBtn');
  hTrans.click('manzilDropdownToggleBtn');
  hTrans.click('priorJuzCheckbox_30');
  hTrans.engine.setState({
    memorizedUnits: [tLineUnit(hTrans, 1, 2, 1, 5, 'sabqi', 0, 'half_page')]
  });
  hTrans.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  assert.strictEqual(hTrans.getState().completedBlocksToday.includes('primary_hifz'), false);
  assert.strictEqual(hTrans.engine.getSelection(hTrans.now()).block.id, 'primary_hifz');
  hTrans.click('primaryActionBtn');
  hTrans.click('dawnStepPassBtn');
  hTrans.click('primaryActionBtn');
  hTrans.click('dawnStepPassBtn');
  hTrans.click('primaryActionBtn');
  hTrans.click('primaryActionBtn');
  hTrans.setNow('2026-11-16T21:20:00+07:00');
  assert.strictEqual(hTrans.el('gateActionGroup').classList.contains('hidden'), false);
  hTrans.click('gatePassBtn');
  assert.strictEqual(hTrans.ctx.deriveActiveFrontier(hTrans.getState()).currentPage, 2);
  assert.strictEqual(hTrans.ctx.deriveActiveFrontier(hTrans.getState()).subSlot, 0);
  assert.strictEqual(hTrans.getState().manzilCursor.value, 592);
});

test('62. [AUDIT STALE-FAIL UNLOCK, PHASE 4 MULTI-PARSIAL & STRESS 150 HARI] Pembukaan Kunci Pengaturan, Sorotan Mushaf Multi-Parsial & Konservasi Lintas Mode', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    sabaqMode: 'one_page',
    customRoutines: []
  });
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().manzilFailedToday, true);
  assert.strictEqual(h.getState().sabaqFrozen, true);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqDropdownToggleBtn');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, true);
  h.click('manzilDropdownToggleBtn');
  h.click('priorJuzClearAllBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, false);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('freezeReasonText').textContent, 'SABAQ DIHENTIKAN');
  assert.strictEqual(h.el('freezeDayText').textContent, 'UBAH DI PENGATURAN');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  h.click('sabaqFreezeToggleBtn');
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.getState().manzilFailedToday, false);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('undoBtn');
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.getState().manzilFailedToday, true);

  // Sabqi gagal lalu rentang target dipersempit sehingga Sabqi menjadi kosong
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    primarySubStep: 1,
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 1, 21),
    memorizedUnits: [tFullPages(h, 1, 3), tFullPages(h, 4, 4, 'sabqi', 0)],
    customRoutines: []
  });  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().sabqiFailedToday, true);
  assert.strictEqual(h.getState().sabaqFrozen, true);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeStart', '5');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, false);
  h.click('sabaqFreezeToggleBtn');
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.getState().sabqiFailedToday, false);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 2. Phase 4 (> 7 Juz): Juz berisi 1 atau >=2 halaman parsial tanpa halaman penuh + 2 Juz/hari trailing vs internal partial
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    manzilCursor: { kind: 'juz', value: 9 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 161),
      tLineUnit(h, 162, 1, 162, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 163, 163, 'sabqi', 0)
    ]
  });
  const rxP4SinglePartial = h.engine.getPrescription(h.now());
  assert.strictEqual(rxP4SinglePartial.hvRange.j1PartialNote, '');
  assert.strictEqual(rxP4SinglePartial.steps[0].cue, '');
  assert.strictEqual(rxP4SinglePartial.steps[0].startText, 'Hal. 162 Baris 1');
  assert.strictEqual(rxP4SinglePartial.steps[0].finishText, 'Hal. 162 Baris 4');
  assert.deepStrictEqual(rxP4SinglePartial.steps[0].lineRanges, [{ page: 162, startLine: 1, endLine: 4 }]);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    manzilCursor: { kind: 'juz', value: 9 },
    primarySubStep: 0,
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 161),
      tLineUnit(h, 162, 1, 162, 8, 'manzil', 7, 'half_page'),
      tLineUnit(h, 163, 1, 163, 4, 'manzil', 7, 'quarter_page'),
      tFullPages(h, 164, 164, 'sabqi', 0)
    ]
  });
  const rxP4MultiOnlyPartial = h.engine.getPrescription(h.now());
  assert.deepStrictEqual(rxP4MultiOnlyPartial.steps[0].lineRanges, [
    { page: 162, startLine: 1, endLine: 8 },
    { page: 163, startLine: 1, endLine: 4 }
  ]);
  assert.strictEqual(rxP4MultiOnlyPartial.steps[0].spans.length, 2);
  assert.strictEqual(rxP4MultiOnlyPartial.steps[0].spans[0].startText, 'Hal. 162 Baris 1');
  assert.strictEqual(rxP4MultiOnlyPartial.steps[0].spans[0].finishText, 'Hal. 162 Baris 8');
  assert.strictEqual(rxP4MultiOnlyPartial.steps[0].spans[1].startText, 'Hal. 163 Baris 1');
  assert.strictEqual(rxP4MultiOnlyPartial.steps[0].spans[1].finishText, 'Hal. 163 Baris 4');

  // Buka Pembaca Al-Qur'an pada Langkah 0: Hal. 162 menyorot baris 1-8 (bukan 1-15) & Hal. 163 menyorot baris 1-4 (bukan 1-15)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '162');
  const p162Active = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-current-line').map((el) => Number(el.dataset.line));
  assert.deepStrictEqual(p162Active, [1, 2, 3, 4, 5, 6, 7, 8]);
  h.click('quranNextPageBtn');
  assert.strictEqual(getQuranDisplayedPage(h), '163');
  const p163Active = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-current-line').map((el) => Number(el.dataset.line));
  assert.deepStrictEqual(p163Active, [1, 2, 3, 4]);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });

  // 2 Juz/hari: trailing partial di akhir Juz 1 (Hal. 21 Baris 1-8) tidak diulang di j1PartialNote karena sudah tampil di SELESAI
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 2,
    HighVolumeMaghribOn: true,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 20, 'manzil', 7),
      tLineUnit(h, 21, 1, 21, 8, 'manzil', 7, 'half_page'),
      ...[22, 23, 24, 25, 26, 27, 28].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  const rx2JuzTrail = h.engine.getPrescription(h.now());
  assert.strictEqual(rx2JuzTrail.steps[0].finishText, 'Hal. 21 Baris 8');
  assert.strictEqual(rx2JuzTrail.hvRange.j1PartialNote, '');
  assert.strictEqual(rx2JuzTrail.steps[0].cue, 'Maghrib · Juz 2 · Halaman 22–41.');

  const day0Ms = new Date('2026-11-16T05:10:00+07:00').getTime();
  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    sabaqMode: 'quarter_page',
    ayahsPerDay: 5,
    sundayNewSabaq: false,
    customRoutines: []
  });

  const cycleModes = ['quarter_page', 'half_page', 'ayah', 'one_page'];
  for (let d = 0; d < 150; d += 1) {
    const dayStartMs = day0Ms + d * 86400000;
    h.setNow(dayStartMs);

    if (d > 0 && d % 12 === 0) {
      const targetMode = cycleModes[Math.floor(d / 12) % cycleModes.length];
      h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
      h.setInput('selSabaqMode', targetMode);
      if (targetMode === 'ayah') h.setInput('inpSabaqAyahsPerDay', '5');
      h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
    }

    const before = JSON.parse(JSON.stringify(h.getState()));
    const beforeFrontier = h.ctx.deriveActiveFrontier(before);
    const isSundayAudit = new Date(dayStartMs).getDay() === 0 && !before.sundayNewSabaq;
    const hasManzil = before.hifzPhase === 'high'
      ? h.ctx.getHVContext(before).fullPages.length > 0
      : h.ctx.getLVManzilContext(before).pool.length > 0;
    const prevSabqiSnap = h.ctx.getSabqiUnits(before);
    const hasSabqi = prevSabqiSnap.length > 0;

    const failManzil = (d % 17 === 4) && hasManzil;
    const failSabqi = !failManzil && (d % 19 === 6) && hasSabqi;
    const failSabaq = !failManzil && !failSabqi && !isSundayAudit && (d % 13 === 5);

    h.click('primaryActionBtn');
    h.click(failManzil ? 'dawnStepRepeatBtn' : 'dawnStepPassBtn');
    h.click('primaryActionBtn');
    h.click(failSabqi ? 'dawnStepRepeatBtn' : 'dawnStepPassBtn');
    if (!failManzil && !failSabqi) {
      h.click('primaryActionBtn');
      h.click('primaryActionBtn');
    }

    const useAuto = (failManzil || failSabqi) && (d % 2 === 1);
    if (!useAuto) {
      h.setNow(dayStartMs + 16 * 3600000 + 10 * 60000);
      if (failManzil || failSabqi) h.click('primaryActionBtn');
      else if (failSabaq) h.click('gateFailBtn');
      else h.click('gatePassBtn');
    } else {
      h.setNow(dayStartMs + 86400000);
    }

    const after = h.getState();
    const afterSabqi = h.ctx.getSabqiUnits(after);
    const afterFrontier = h.ctx.deriveActiveFrontier(after);
    assert.ok(afterSabqi.length <= 7);
    assert.ok(afterSabqi.every((x) => x.sabqiPasses >= 0 && x.sabqiPasses <= 6));
    if (failSabqi) assert.deepStrictEqual(JSON.parse(JSON.stringify(afterSabqi)), JSON.parse(JSON.stringify(prevSabqiSnap)));
    if (failManzil || failSabqi || failSabaq || isSundayAudit) {
      assert.strictEqual(afterFrontier.currentPage, beforeFrontier.currentPage);
      assert.strictEqual(afterFrontier.subSlot, beforeFrontier.subSlot);
      assert.strictEqual(afterFrontier.surahNum, beforeFrontier.surahNum);
      assert.strictEqual(afterFrontier.startAyah, beforeFrontier.startAyah);
    }

    const gradSet = new Set(h.ctx.getGraduatedFullPages(after));
    const sabqiSet = h.ctx.getSabqiCoveredPageSet(after.memorizedUnits, after.targetRange);
    const partialsAfter = h.ctx.getAllPartialPageSpans(after);
    const partialSet = new Set(partialsAfter.map((ps) => ps.page));

    for (const gp of gradSet) {
      assert.strictEqual(sabqiSet.has(gp), false, `Hari ${d}: halaman ${gp} duplikat di Manzil dan Sabqi`);
      assert.strictEqual(partialSet.has(gp), false, `Hari ${d}: halaman ${gp} duplikat di Manzil penuh dan parsial`);
      if (!afterFrontier.sabaqCompleted && !afterFrontier.targetCompleted) {
        assert.ok(gp < afterFrontier.currentPage, `Hari ${d}: halaman ${gp} bocor melewati posisi Sabaq ${afterFrontier.currentPage}`);
      }
    }
    partialsAfter.forEach((ps) => {
      assert.ok(ps.page <= afterFrontier.currentPage, `Hari ${d}: parsial ${ps.page} melewati Sabaq ${afterFrontier.currentPage}`);
      const activeOnPg = afterSabqi.filter((x) => {
        const sp = h.ctx.getSabqiUnitPageSpan(x);
        return sp.startPage <= ps.page && ps.page <= sp.endPage;
      });
      if (ps.from && ps.to) {
        const psStartCum = h.ctx.getCumulativeAyahIndex(ps.from.s, ps.from.a);
        const psEndCum = h.ctx.getCumulativeAyahIndex(ps.to.s, ps.to.a);
        activeOnPg.forEach((sabItem) => {
          h.ctx.getSabqiUnitCumRanges(sabItem).forEach((sr) => {
            assert.strictEqual(psStartCum <= sr.endCum && sr.startCum <= psEndCum, false,
              `Hari ${d}: parsial ayah hal. ${ps.page} tumpang tindih dengan Sabqi`);
          });
        });
      } else {
        const psStartLn = h.ctx.getPartialStartLine(ps);
        const psEndLn = h.ctx.getPartialEndLine(ps);
        activeOnPg.filter((x) => x.kind === 'line').forEach((sabItem) => {
          const sr = (sabItem.unitMode === 'one_page' || sabItem.unitMode === 'multi_page')
            ? { startLine: 1, endLine: h.ctx.getPageLineBounds(ps.page).totalLines }
            : h.ctx.getSabqiUnitLineRange(sabItem);
          assert.strictEqual(psStartLn <= sr.endLine && sr.startLine <= psEndLn, false,
            `Hari ${d}: parsial baris hal. ${ps.page} (${psStartLn}-${psEndLn}) tumpang tindih dengan Sabqi (${sr.startLine}-${sr.endLine})`);
        });
      }
    });
    for (let pg = 1; pg < afterFrontier.currentPage; pg += 1) {
      assert.ok(
        gradSet.has(pg) || sabqiSet.has(pg) || partialSet.has(pg),
        `Hari ${d}: halaman ${pg} hilang dari Manzil/Sabqi/Parsial`
      );
    }
  }
});

test('63. [UI LAYOUT FIXED BLOCK, SWAP JUDUL/TIMER, TRIM mm:ss, MONO TIME & NO FIXED PRAYER] Verifikasi Struktur DOM, Aturan CSS Tetap, Font Mono Waktu/Durasi, Transisi hh:mm:ss->mm:ss & Judul Panjang JADWAL_SEKARANGG.json', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T04:40:00+07:00' });

  // 1. Verifikasi urutan DOM tepat di dalam .shell-top-fixed: status -> stepperBars -> .block-title-slot(#blockTitle) -> #timersGrid -> #shellBlockFixed
  const topFixed = h.document.querySelector('.shell-top-fixed');
  assert.ok(topFixed && topFixed.classList.contains('shell-top-fixed'));
  assert.strictEqual(topFixed.children.length, 5);
  assert.ok(topFixed.children[0].classList.contains('shell-status-strip'));
  assert.strictEqual(topFixed.children[1].id, 'stepperBars');
  assert.ok(topFixed.children[2].classList.contains('block-title-slot'));
  assert.strictEqual(topFixed.children[2].children[0].id, 'blockTitle');
  assert.strictEqual(topFixed.children[3].id, 'timersGrid');
  assert.strictEqual(topFixed.children[4].id, 'shellBlockFixed');

  assert.ok(htmlSource.indexOf('id="blockTitle"') < htmlSource.indexOf('id="timersGrid"'));
  assert.ok(htmlSource.indexOf('id="timersGrid"') < htmlSource.indexOf('id="shellBlockFixed"'));
  assert.ok(htmlSource.indexOf('id="shellBlockFixed"') < htmlSource.indexOf('class="shell-main'));

  // 2. Verifikasi seluruh deskripsi & spanduk berada di dalam kotak scroll .shell-main (di bawah #shellBlockFixed, di luar .shell-top-fixed)
  const shellMain = h.document.querySelector('.shell-main');
  assert.ok(shellMain && shellMain.classList.contains('shell-main'));
  for (const elId of ['subStepNote', 'blockProtocol', 'freezeBanner', 'scheduleWarnBanner']) {
    const node = h.el(elId);
    assert.strictEqual(node.closest('.shell-main'), shellMain, `#${elId} harus di dalam .shell-main`);
    assert.strictEqual(node.closest('.shell-top-fixed'), null, `#${elId} tidak boleh berada di .shell-top-fixed`);
  }

  // 3. Audit aturan CSS kunci: fixed title slot, fixed #stepperBars space, trimmed timer-wrap & strictly-rectangular top/bottom-only .shell-main
  const titleSlotCss = htmlSource.match(/\.block-title-slot\s*\{[\s\S]*?\}/);
  assert.ok(titleSlotCss && /height:\s*calc\(var\(--title-fs\)\s*\*\s*2\.4\s*\+\s*2px\)/i.test(titleSlotCss[0]));
  assert.ok(/overflow:\s*hidden/i.test(titleSlotCss[0]) && /flex-shrink:\s*0/i.test(titleSlotCss[0]));

  const titleCss = htmlSource.match(/(?:^|\n)\s*\.block-title\s*\{[\s\S]*?\}/);
  assert.ok(titleCss && /-webkit-line-clamp:\s*2/i.test(titleCss[0]) && /overflow:\s*hidden/i.test(titleCss[0]));

  const hiddenStepperCss = htmlSource.match(/#stepperBars\.hidden\s*\{[\s\S]*?\}/);
  assert.ok(hiddenStepperCss && /display:\s*grid\s*!important/i.test(hiddenStepperCss[0]) && /visibility:\s*hidden/i.test(hiddenStepperCss[0]));

  const timersGridEl = h.el('timersGrid');
  assert.strictEqual(timersGridEl.children[0].classList.contains('timer-card-main'), true);
  assert.strictEqual(timersGridEl.children[1].id, 'resetTimerBtn');

  const timersGridCss = htmlSource.match(/(?:^|\n)\s*\.timers-grid\s*\{[\s\S]*?\}/);
  assert.ok(timersGridCss && /justify-content:\s*flex-end/i.test(timersGridCss[0]) && /flex-direction:\s*row/i.test(timersGridCss[0]) && /direction:\s*ltr/i.test(timersGridCss[0]));

  const timerWrapCss = htmlSource.match(/\.timer-wrap\s*\{[\s\S]*?\}/);
  assert.ok(timerWrapCss && /width:\s*fit-content/i.test(timerWrapCss[0]) && /height:\s*4\.5rem/i.test(timerWrapCss[0]));

  const timerMainCss = htmlSource.match(/\.timer-card-main\s*\{[\s\S]*?\}/);
  assert.ok(timerMainCss && /flex-shrink:\s*0/i.test(timerMainCss[0]));

  const mainSlotCss = htmlSource.match(/\.shell-main-slot\s*\{[\s\S]*?\}/);
    assert.ok(mainSlotCss && /flex:\s*1\s+1\s+0%/i.test(mainSlotCss[0]) && /min-height:\s*0/i.test(mainSlotCss[0]));
    const mainCss = htmlSource.match(/\.shell-main\s*\{[\s\S]*?\}/);
    assert.ok(mainCss && /flex:\s*0\s+1\s+auto/i.test(mainCss[0]) && /overflow:\s*hidden/i.test(mainCss[0]));
    assert.ok(/border-radius:\s*2px\b/i.test(mainCss[0]) && /background-color:\s*#EAEFE9/i.test(mainCss[0]));
    const darkMainCss = htmlSource.match(/html\[data-theme="dark"\]\s+\.shell-main\s*\{[\s\S]*?\}/);
    assert.ok(darkMainCss && /background-color:\s*#1A251E/i.test(darkMainCss[0]));
    const mainInnerCss = htmlSource.match(/\.shell-main-inner\s*\{[\s\S]*?\}/);
    assert.ok(mainInnerCss && /overflow-y:\s*auto/i.test(mainInnerCss[0]) && /padding:\s*0\.65rem\s+0\.85rem/i.test(mainInnerCss[0]));
    const navActiveCss = htmlSource.match(/(?:^|\n)\s*\.nav-pill-btn\.is-active\s*\{[\s\S]*?\}/);
    assert.ok(navActiveCss && /flex:\s*0\s+0\s+auto/i.test(navActiveCss[0]));
    // Saat semua item log tersembunyi (Manzil + Sabqi tanpa cue/banner), #shellLogBox harus otomatis tersembunyi
    h.engine.resetState({
      schemaVersion: 10,
      completedDate: '2026-11-16',
      priorJuzList: [1],
      manzilCursor: { kind: 'page', value: 1 },
      sabaqMode: 'one_page', memorizedUnits: [tFullPages(h, 1, 21)],
      customRoutines: []
    });
    h.setNow('2026-11-16T04:45:00+07:00');
    assert.strictEqual(h.el('shellLogBox').classList.contains('hidden'), true);

  // 3b. Audit font mono konsisten untuk elemen waktu/durasi & penghapusan opsi 'Jadwal Tetap' ('fixed')
  const monoGroupCss = htmlSource.match(/\.font-mono-tabular,[\s\S]*?\{[\s\S]*?\}/);
  assert.ok(monoGroupCss && /#vizDayLabel/.test(monoGroupCss[0]) && /#vizLoadBreakdown/.test(monoGroupCss[0]) && /#selSubuhOffset\s*\+\s*\.cselect-trigger/.test(monoGroupCss[0]));

  const topClockCss = htmlSource.match(/\.top-clock-prayer\s*\{[\s\S]*?\}/);
  assert.ok(topClockCss && /font-family:\s*var\(--font-mono\)/i.test(topClockCss[0]));
  const stateBadgeCss = htmlSource.match(/(?:^|\n)\s*\.state-badge\s*\{[\s\S]*?\}/);
  assert.ok(stateBadgeCss && /font-family:\s*var\(--font-mono\)/i.test(stateBadgeCss[0]));
  const timerLabelCss = htmlSource.match(/(?:^|\n)\s*\.timer-label\s*\{[\s\S]*?\}/);
  assert.ok(timerLabelCss && /font-family:\s*var\(--font-mono\)/i.test(timerLabelCss[0]));
  const resetTimerCss = htmlSource.match(/(?:^|\n)\s*\.btn-reset-timer\s*\{[\s\S]*?\}/);
  assert.ok(resetTimerCss && /font-family:\s*var\(--font-mono\)/i.test(resetTimerCss[0]));

  const conflictBoxCss = htmlSource.match(/\.conflict-box\s*\{[\s\S]*?\}/);
  assert.ok(conflictBoxCss && /font-family:\s*var\(--font-mono\)/i.test(conflictBoxCss[0]));

  // Periksa panel HTML & DOM Sumber Waktu Shalat (kebal terhadap komentar dokumentasi di <script>)
  const prayerPanelHtml = htmlSource.match(/data-cat-panel="prayer"[\s\S]*?<\/section>/);
  assert.ok(prayerPanelHtml && !prayerPanelHtml[0].includes('value="fixed"') && !/Jadwal\s+Tetap/i.test(prayerPanelHtml[0]));
  assert.strictEqual(htmlSource.includes('data-psrc="fixed"'), false);
  assert.strictEqual(h.el('selPrayerSource').options.some((o) => o.value === 'fixed' || /Jadwal Tetap/i.test(o.textContent)), false);
  assert.strictEqual(h.document.querySelectorAll('.psrc-opt').length, 0);
  assert.strictEqual(h.getState().prayerSource, 'manual');

  // Audit animasi navbar ringan: hanya transform & opacity yang ditransisikan (nol reflow max-width/padding/gap/box-shadow)
  const navBtnCss = htmlSource.match(/(?:^|\n)\s*\.nav-pill-btn\s*\{[\s\S]*?\}/);
  assert.ok(navBtnCss && /transition:\s*transform\b/i.test(navBtnCss[0]) && !/(?:max-width|padding|gap|box-shadow)/i.test(navBtnCss[0].match(/transition:[^;]+/i)[0]));
  const navLabelCss = htmlSource.match(/(?:^|\n)\s*\.nav-pill-label\s*\{[\s\S]*?\}/);
  assert.ok(navLabelCss && /opacity:\s*0/i.test(navLabelCss[0]) && !/transition:[^;]*(?:max-width|padding|gap)/i.test(navLabelCss[0]));

  // 4. Transisi Hifz UPCOMING (continuous kiri->kanan) -> ACTIVE Hifz Dawn (discrete 3-step) -> Non-Target (Tier 1 61m continuous kanan->kiri + fast-path hh:mm:ss->mm:ss) -> Dzuhur Hifz -> Sleep Lock
  h.setNow('2026-11-16T04:40:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'MULAI DALAM');
  assert.strictEqual(h.el('timersGrid').classList.contains('is-single'), true);
  assert.strictEqual(h.el('stepperBars').classList.contains('hidden'), false);
  assert.strictEqual(h.el('stepperBars').classList.contains('is-continuous'), true);
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(0.6667)');
  h.flushTimeouts(3000);
  h.tick();
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(0.6700)');
  assert.strictEqual(h.el('shellBlockFixed').classList.contains('hidden'), false);

  h.setNow('2026-11-16T04:45:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'RENTANG 90 MENIT');
  assert.strictEqual(h.el('stepperBars').classList.contains('is-continuous'), false);
  assert.strictEqual(h.el('liveTimer').textContent, '01:30:00');
  assert.strictEqual(h.el('shellBlockFixed').classList.contains('hidden'), false);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    completedBlocksToday: ['primary_hifz'],
    sabaqFrozen: true,
    sabaqManualFrozen: true,
    sabaqFrozenForNextDay: true,
    customRoutines: [
      {
        id: 'tier1_long',
        title: 'Tier 1: Jaringan Komputer, Sistem Operasi & Algoritma',
        protocol: 'Selesaikan 1 lab Packet Tracer/CLI, soal proses/memori OS, atau latihan UTS Algoritma tanpa melihat catatan.',
        anchor: { type: 'fixed', time: '09:00' },
        windowMins: 61,
        durationMins: 61,
        isFlexible: true,
        startGated: true,
        includeHifzTarget: false,
        conflictPolicy: 'shift',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true
      },
      {
        id: 'dzuhur_long_hifz',
        title: 'Dzuhur, Makan Siang, Cek Hifz 15m & Review Catatan',
        protocol: 'Shalat Dzuhur, makan siang, murajaah target hafalan 15 menit tanpa Mushaf, lalu tinjau catatan pagi 20 menit.',
        anchor: { type: 'fixed', time: '12:50' },
        windowMins: 100,
        durationMins: 35,
        isFlexible: true,
        startGated: true,
        includeHifzTarget: true,
        conflictPolicy: 'shift',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true
      },
      {
        id: 'ujian_wed_long',
        title: 'Persiapan Ringan Ujian Rabu (Peng. Sains Data & Basis Data)',
        protocol: 'Tinjau ringkasan 1 halaman Pengantar Sains Data serta ERD, normalisasi, dan SQL. Berhenti tepat pukul 20:30.',
        anchor: { type: 'fixed', time: '19:45' },
        windowMins: 90,
        durationMins: 90,
        isFlexible: false,
        startGated: false,
        includeHifzTarget: false,
        conflictPolicy: 'strict',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true
      },
      {
        id: 'late_overlap',
        title: 'Aktivitas Terlambat',
        anchor: { type: 'fixed', time: '20:55' },
        windowMins: 40,
        durationMins: 40,
        isFlexible: false,
        startGated: true,
        conflictPolicy: 'shift',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true
      }
    ]
  });

  // Aktifkan timer 61m Tier 1 pada 09:00:30 -> continuous stepper penuh 100% lalu menyusut kanan->kiri saat timer jalan & saat transisi 01:00:02 -> 59:59
  h.setNow('2026-11-16T09:00:30+07:00');
  assert.strictEqual(h.el('blockTitle').textContent, 'Tier 1: Jaringan Komputer, Sistem Operasi & Algoritma');
  assert.strictEqual(h.el('liveTimer').textContent, '01:01:00');
  assert.strictEqual(h.el('timersGrid').classList.contains('is-single'), true);
  assert.strictEqual(h.el('stepperBars').classList.contains('hidden'), false);
  assert.strictEqual(h.el('stepperBars').classList.contains('is-continuous'), true);
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(1.0000)');
  assert.strictEqual(h.el('shellBlockFixed').classList.contains('hidden'), true);
  assert.strictEqual(h.el('blockProtocol').classList.contains('hidden'), false);

  h.click('primaryActionBtn');
  h.setNow('2026-11-16T09:01:28+07:00');
  assert.strictEqual(h.el('liveTimer').textContent, '01:00:02');
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(0.9842)');
  h.flushTimeouts(3000);
  h.tick();
  assert.strictEqual(h.el('liveTimer').textContent, '59:59');
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(0.9833)');

  // Selesaikan timer Tier 1 (TANDAI SELESAI) sebelum masuk blok Dzuhur agar tidak menggeser Dzuhur
  h.click('primaryActionBtn');
  assert.ok(h.getState().completedBlocksToday.includes('tier1_long'));

  // Dzuhur 50-char + Block target + deskripsi panjang + #freezeBanner + #scheduleWarnBanner aktif bersamaan
  h.setNow('2026-11-16T12:55:00+07:00');
  assert.strictEqual(h.el('blockTitle').textContent, 'Dzuhur, Makan Siang, Cek Hifz 15m & Review Catatan');
  assert.strictEqual(h.el('shellBlockFixed').classList.contains('hidden'), false);
  assert.strictEqual(h.el('hifzPrescriptionBox').classList.contains('hidden'), false);
  assert.strictEqual(h.el('blockProtocol').classList.contains('hidden'), false);
  assert.strictEqual(h.el('shellLogBox').classList.contains('hidden'), false);
  assert.strictEqual(h.el('freezeBanner').classList.contains('hidden'), false);
  assert.strictEqual(h.el('scheduleWarnBanner').classList.contains('hidden'), false);

  // Mulai dan selesaikan Dzuhur sebelum masuk blok Ujian 19:45
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  assert.ok(h.getState().completedBlocksToday.includes('dzuhur_long_hifz'));

  // Persiapan 59-char title pada 19:50 & verifikasi continuous stepper tidur (22:00 0% -> 01:15 50%)
  h.setNow('2026-11-16T19:50:00+07:00');
  assert.strictEqual(h.el('blockTitle').textContent, 'Persiapan Ringan Ujian Rabu (Peng. Sains Data & Basis Data)');
  assert.strictEqual(h.el('shellBlockFixed').classList.contains('hidden'), true);
  assert.strictEqual(h.el('blockProtocol').classList.contains('hidden'), false);

  h.setNow('2026-11-16T22:00:00+07:00');
  assert.strictEqual(h.el('stepperBars').classList.contains('is-continuous'), true);
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(0.0000)');
  h.setNow('2026-11-17T01:15:00+07:00');
  assert.strictEqual(h.el('stepperBars').classList.contains('is-continuous'), true);
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(0.5000)');
});

test('64. [AUDIT BUG PROGRESI REAL] splitSingleJuz Hal. 582 An-Naba 78:1-5 (13 Hari Penuh Mode Ayat), 8-Baris Pra-Mushaf, Lompat Rollover Multi-Hari, Fase 3->4 & Normalisasi Legacy fixed', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    ayahsPerDay: 2,
    memorizedUnits: [tLineUnit(h, 1, 2, 1, 5, 'sabqi', 0, 'half_page')]
  });
  assert.deepStrictEqual(h.ctx.getAllPartialPageSpans(h.getState()), []);
  h.engine.setState({ memorizedUnits: [tLineUnit(h, 1, 2, 1, 5, 'manzil', 7, 'half_page')] });
  const beforeFetchPartials = h.ctx.getAllPartialPageSpans(h.getState());
  const beforeFetch582Start = h.ctx.getPartialStartLine({ page: 582, from: { s: 78, a: 1 } });
  assert.strictEqual(beforeFetchPartials.length, 1);
  assert.strictEqual(beforeFetch582Start, 3);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.deepStrictEqual(h.ctx.getAllPartialPageSpans(h.getState()), beforeFetchPartials);
  assert.strictEqual(h.ctx.getPartialStartLine({ page: 582, from: { s: 78, a: 1 } }), beforeFetch582Start);

  const day0Ms = new Date('2026-11-16T05:10:00+07:00').getTime();
  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    manzilCursor: { kind: 'juz', value: 30 },
    sabaqMode: 'ayah',
    ayahsPerDay: 5,
    sundayNewSabaq: true,
    targetRange: tRangeFromJuz(h, 30),
    memorizedUnits: [],
    customRoutines: []
  });

  for (let d = 0; d < 13; d += 1) {
    const curStartMs = day0Ms + d * 86400000;
    h.setNow(curStartMs);

    if (d === 8) {
      h.engine.setState({ manzilCursor: { kind: 'juz', value: 30 } });
      const rx9 = h.engine.getPrescription(h.now());
      assert.strictEqual(rx9.hvRange.firstJuz, 30);
      assert.strictEqual(rx9.hvRange.dawnPart.startText, 'Hal. 582 Baris 3');
      assert.ok(rx9.hvRange.dawnPart.lineRanges.every((r) => r.startLine >= 3));
      assert.ok(rx9.hvRange.maghribPart.lineRanges.every((r) => r.startLine >= 4));
    }

    h.click('primaryActionBtn');
    h.click('dawnStepPassBtn');
    h.click('primaryActionBtn');
    h.click('dawnStepPassBtn');
    h.click('primaryActionBtn');
    h.click('primaryActionBtn');

    h.setNow(curStartMs + 13 * 3600000 + 20 * 60000);
    assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'hv_maghrib_manzil');
    h.click('primaryActionBtn');
    h.click('dawnStepPassBtn');

    h.setNow(curStartMs + 16 * 3600000 + 10 * 60000);
    h.click('gatePassBtn');
  }

  const stAfter13 = h.getState();
  assert.strictEqual(h.ctx.getAllPartialPageSpans(stAfter13).some((p) => p.page === 582), false);
  const hvCtx13 = h.ctx.getHVContext(h.getState());
  const juz30Roster = h.ctx.getHighVolumeMemorizedJuzList(
    hvCtx13.fullPages, hvCtx13.partial, hvCtx13.priorList, hvCtx13.targetRange
  ).find((j) => j.juz === 30);
  assert.ok(juz30Roster && juz30Roster.pages === '582' && (!juz30Roster.partialSpans || juz30Roster.partialSpans.length === 0));

  h.setNow('2026-11-16T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 2,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7],
    manzilCursor: { kind: 'page', value: 21 },
    manzilDawnPassedToday: true,
    sabqiDawnPassedToday: true,
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 8),
    memorizedUnits: [tFullPages(h, 142, 161, 'sabqi', 6)],
    customRoutines: []
  });
  assert.strictEqual(h.getState().hifzPhase, 'low');
  h.click('gatePassBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.strictEqual(h.getState().hifzPhase, 'high');
  assert.strictEqual(h.getState().manzilCursor.value, 1);

  const hLegacy = createHifzHarness({
    fixedNowIso: '2026-11-19T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        completedBlocksToday: ['primary_hifz'],
        prayerSource: 'fixed',
        manualPrayerTimes: { subuh: '04:25', dzuhur: '11:48', ashar: '15:08', maghrib: '17:52', isya: '19:05' },
        priorJuzList: [1],
        manzilCursor: { kind: 'page', value: 1 },
        manzilDawnPassedToday: true,
        sabqiFailedToday: true,
        sabaqFrozen: true,
        sabaqFrozenForNextDay: false,
        sabaqMode: 'one_page',
        memorizedUnits: [
          { kind: 'line', startLineIdx: 1, endLineIdx: 330, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          { kind: 'line', startLineIdx: 331, endLineIdx: 345, status: 'sabqi', sabqiPasses: 6, unitMode: 'one_page' }
        ]
      }
    }
  });
  assert.strictEqual(hLegacy.getState().prayerSource, 'manual');
  assert.strictEqual(hLegacy.getState().manualPrayerTimes.subuh, '04:25');
  assert.strictEqual(hLegacy.getState().manzilCursor.value, 11);
  assert.strictEqual(hLegacy.ctx.getSabqiUnits(hLegacy.getState()).length, 1);
  assert.strictEqual(hLegacy.getState().sabaqFrozen, false);
  assert.strictEqual(hLegacy.getState().gateResultToday, null);

  const fi = hLegacy.el('importScheduleFileInput');
  const legacyPrayerEnv = hLegacy.ctx.buildFullBackupEnvelope({
    appState: {
      ...hLegacy.ctx.createDefaultState(),
      customRoutines: [],
      prayerSource: 'fixed',
      manualPrayerTimes: { subuh: '04:20', dzuhur: '11:45', ashar: '15:05', maghrib: '17:50', isya: '19:02' }
    }
  }).json;
  fi.files = [{ _text: legacyPrayerEnv }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(hLegacy.getState().prayerSource, 'manual');
  assert.strictEqual(hLegacy.getState().manualPrayerTimes.subuh, '04:20');

  h.setNow('2026-11-16T05:00:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    targetRange: { targetJuz: 0, startPage: 23, endPage: 23, startSurah: 2, startAyah: 146, endSurah: 2, endAyah: 148 },
    memorizedUnits: [tAyahUnit(h, 2, 146, 2, 148)]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeEnd', '25');
  const fAfterA = h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(fAfterA.surahNum, 2);
  assert.strictEqual(fAfterA.startAyah, 149);
  assert.strictEqual(fAfterA.currentPage, 23);
  assert.strictEqual(fAfterA.targetCompleted, false);

  h.engine.setState({
    sabaqMode: 'ayah',
    targetRange: tRangeFromJuz(h, 3),
    memorizedUnits: [tAyahUnit(h, 2, 253, 3, 92)]
  });
  h.setInput('inpSabaqRangeEnd', '65');
  const fAfterB = h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(fAfterB.surahNum, 3);
  assert.strictEqual(fAfterB.startAyah, 93);
  assert.strictEqual(fAfterB.currentPage, 62);
  assert.strictEqual(fAfterB.targetCompleted, false);

  const synthPrev = h.ctx.synthesizePreviousSabaqUnit({ mode: 'one_page', targetRange: h.ctx.getDefaultTargetRange(), currentPage: 5 }, 1);
  assert.strictEqual(synthPrev.currentPage, 4);
  assert.strictEqual(h.ctx.describeCurrentSabaqUnit(synthPrev).unitShort, 'Halaman 4');

  // Switch Mode Bacaan -> Hafalan membersihkan undoStack lintas mode
  h.click('hifzModeToggleBtn'); // Hafalan -> Bacaan
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  assert.ok(h.getState().undoStack.length >= 1);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn'); // Bacaan -> Hafalan
  assert.strictEqual(h.getState().undoStack.length, 0);
});

test('66. [MULTI-SPAN < / > & KLIK MULAI KE QURAN READER] Kasus Hari ke-3 Prior Juz 1 + Target Juz 29, Navigasi < / > Timer/Pratinjau/Audit Minggu/Maghrib, Tanpa Badge 1/2 & Jump Override', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const lockCalls = [];
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    androidBridge: {
      updateLockScreen: (t, txt, secs, active, running) => lockCalls.push({ t, txt, secs, active, running }),
      isSystemDarkMode: () => false,
      setSystemTheme: () => {}
    },
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        phaseDay: 3,
        priorJuzList: [1],
        lvPace: 10,
        lvMaghribEnabled: false,
        manzilCursor: { kind: 'page', value: 21 },
        sabaqMode: 'one_page',
        sundayNewSabaq: false,
        targetRange: { targetJuz: 29, startPage: 562, endPage: 581, startSurah: 67, startAyah: 1, endSurah: 77, endAyah: 50 },
        memorizedUnits: [
          { kind: 'line', startLineIdx: 8401, endLineIdx: 8445, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          ...[565, 566, 567, 568, 569, 570, 571].map((p, idx) => ({
            kind: 'line', startLineIdx: 8446 + idx * 15, endLineIdx: 8460 + idx * 15, status: 'sabqi', sabqiPasses: 6 - idx, unitMode: 'one_page'
          }))
        ],
        customRoutines: []
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 1. Sebelum timer mulai (menunggu MULAI LANGKAH 1): menampilkan Span 1 (Hal. 21), tidak ada badge 1/2 di kartu,

  //    dan tombol < / > belum tampil (SHOW_SPAN_NAV_BEFORE_START = false)
  assert.strictEqual(h.el('subStepLabel').textContent, '1. MANZIL (4 HALAMAN)');
  assert.strictEqual(h.el('subStepLabel').textContent.includes('1/2'), false);
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 21 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 21 Baris 15');
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), true);
  assert.strictEqual(h.el('previewSpanNavRow').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI MANZIL >');

  // 2. Mulai timer Langkah 1 -> muncul < (disabled) | > (enabled) menggantikan MANZIL SELESAI
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnSpanPrevBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, true);
  assert.strictEqual(h.el('dawnSpanPrevBtn').textContent, '<');
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnSpanNextBtn').disabled, false);
  assert.strictEqual(h.el('dawnSpanNextBtn').textContent, '>');
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), true);

  // Klik kotak MULAI pada Span 1 -> membuka Al-Qur'an tepat di Hal. 21, lalu kembali
  h.click('subStepStartPill');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), false);
  assert.strictEqual(getQuranDisplayedPage(h), '21');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Tekan > -> menampilkan Span 2 (Hal. 562 Baris 1 -> Hal. 564 Baris 15), < sekarang aktif, kanan menjadi MANZIL SELESAI, dan lockscreen ikut Span 2
  lockCalls.length = 0;
  h.click('dawnSpanNextBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 562 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 564 Baris 15');
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI MANZIL >');
  assert.ok(lockCalls.some((c) => c.txt.includes('Mulai Hal. 562 Baris 1') && c.txt.includes('Selesai Hal. 564 Baris 15')));

  // Klik kotak MULAI pada Span 2 -> harus melompat langsung ke Hal. 562 (bukan terjebak di lastTargetPage = Hal. 21)
  h.click('subStepStartPill');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '562');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Tekan < -> kembali ke Span 1, lalu kembali ke Span 2 dan tekan MANZIL SELESAI -> masuk Langkah 2 (Sabqi 1 span -> tanpa < / >)
  h.click('dawnSpanPrevBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 21 Baris 1');
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, true);
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), true);
  h.click('dawnSpanNextBtn');
  h.click('dawnStepPassBtn');

  assert.strictEqual(h.getState().primarySubStep, 1);
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnSpanPrevBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('dawnSpanPrevBtn').textContent, '< MANZIL');
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI SABQI >');

  // 3. Mode Pratinjau (pukul 04:40 sebelum mulai, atau 22:05 tidur): < | > tampil di #previewSpanNavRow tanpa tombol SELESAI,
  //    dan menekan MULAI pada pratinjau juga membuka Al-Qur'an di span yang tepat tanpa memutar langkah pratinjau
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    lvPace: 10,
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 21 },
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 29),
    memorizedUnits: [
      tFullPages(h, 562, 564),
      ...[565, 566, 567, 568, 569, 570, 571].map((p, idx) => tFullPages(h, p, p, 'sabqi', 6 - idx))
    ],
    customRoutines: []
  });

  h.setNow('2026-11-16T04:40:00+07:00');
  assert.strictEqual(h.el('previewSpanNavRow').classList.contains('hidden'), false);
  assert.strictEqual(h.el('previewSpanPrevBtn').disabled, true);
  assert.strictEqual(h.el('previewSpanNextBtn').disabled, false);
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, '>');
  assert.strictEqual(h.el('primaryActionBtn').disabled, true);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TERKUNCI');
  h.click('previewSpanNextBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 562 Baris 1');
  assert.strictEqual(h.el('previewSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('previewSpanNextBtn').disabled, false);
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI >');
  h.click('subStepStartPill');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '562');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 4. Langkah 3 Audit Minggu (Sabqi non-kontigu 2 span) & Manzil Maghrib (2 span):
  //    keduanya menampilkan < | > dan mengubah kanan menjadi SELESAIKAN AKTIVITAS HAFALAN / MANZIL SELESAI di span terakhir
  h.setNow('2026-11-22T05:10:00+07:00'); // Minggu
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-22',
    priorJuzList: [1],
    lvPace: 20,
    lvMaghribEnabled: true,
    manzilCursor: { kind: 'page', value: 1 },
    primarySubStep: 2,
    sabaqMode: 'one_page',
    sundayNewSabaq: false,
    targetRange: tRangeFromJuz(h, 29),
    memorizedUnits: [
      tFullPages(h, 565, 565, 'sabqi', 2),
      tFullPages(h, 568, 568, 'sabqi', 1)
    ],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('primaryInlinePrevBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryInlinePrevBtn').disabled, false);
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  assert.strictEqual(h.el('primaryInlineNextBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 565 Baris 1');
  h.click('primaryInlineNextBtn');
  assert.strictEqual(h.el('primaryInlinePrevBtn').disabled, false);
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '<');
  assert.strictEqual(h.el('primaryInlineNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI AUDIT >');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 568 Baris 1');

  // Manzil Maghrib 2 span (manzil: 11 dari 24 hal -> sisa 14 hal dipecah 7 Subuh [11-17] & 7 Maghrib [18-21, 562-564]) + klik #rxStartPill
  h.engine.setState({
    completedBlocksToday: ['primary_hifz'],
    manzilCursor: { kind: 'page', value: 11 },
    sabaqMode: 'one_page',
    sundayNewSabaq: false,
    targetRange: tRangeFromJuz(h, 29),
    memorizedUnits: [
      tFullPages(h, 562, 564),
      ...[565, 566, 567, 568, 569, 570, 571].map((p, idx) => tFullPages(h, p, p, 'sabqi', 6 - idx))
    ]
  });
  h.setNow('2026-11-22T18:35:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'lv_maghrib_manzil');
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 18 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 21 Baris 15');
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, true);
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), false);
  h.click('dawnSpanNextBtn');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 562 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 564 Baris 15');
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI MANZIL >');
  h.click('rxStartPill');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '562');
  // Simulasikan scroll turun pada Hal. 562, kembali ke Beranda, lalu klik #rxStartPill lagi -> scrollTop wajib kembali ke 0
  h.el('quranReaderScroll').scrollTop = 240;
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('rxStartPill');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '562');
  assert.strictEqual(h.el('quranReaderScroll').scrollTop, 0);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 5. Phase 4 splitSingleJuz pada Hal. 1 (fullPages = [1]): tidak pernah menghasilkan Baris 9..15 (memakai Baris 2–5 & 6–8)
  h.setNow('2026-11-16T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8, 9],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 1),
      ...[2, 3, 4, 5, 6, 7, 8].map((p, idx) => tFullPages(h, p, p, 'sabqi', 6 - idx))
    ],
    customRoutines: []
  });
  const rxHvPg1 = h.engine.getPrescription(h.now());
  assert.strictEqual(rxHvPg1.hvRange.dawnPart.startText, 'Hal. 1 Baris 2');
  assert.strictEqual(rxHvPg1.hvRange.dawnPart.finishText, 'Hal. 1 Baris 5');
  assert.strictEqual(rxHvPg1.hvRange.maghribPart.startText, 'Hal. 1 Baris 6');
  assert.strictEqual(rxHvPg1.hvRange.maghribPart.finishText, 'Hal. 1 Baris 8');

  // 6. Navigasi 3 span (0 -> 1 -> 2 -> 1 -> 0) + ULANGI MANZIL BESOK langsung dari Span 0 + undo kembali ke Span 0
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    lvPace: 10,
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 21 },
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 29),
    memorizedUnits: [
      tFullPages(h, 562, 562, 'manzil', 7),
      tLineUnit(h, 563, 1, 563, 8, 'manzil', 7, 'half_page'),
      tFullPages(h, 564, 565, 'manzil', 7),
      ...[566, 567, 568, 569, 570, 571, 572].map((p, idx) => tFullPages(h, p, p, 'sabqi', 6 - idx))
    ],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  // Span 0: Hal. 21 (< disabled, > enabled)
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 21 Baris 1');
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, true);
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').disabled, true);
  // Span 1 (tengah): Hal. 562 -> Hal. 563 Baris 8 (keduanya < dan > aktif)
  h.click('dawnSpanNextBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 562 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 563 Baris 8');
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), true);
  // Span 2 (terakhir): Hal. 564 -> Hal. 565 (< aktif, MANZIL SELESAI aktif)
  h.click('dawnSpanNextBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 564 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 565 Baris 15');
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').disabled, false);
  // Kembali ke Span 0 lalu ketuk ULANGI MANZIL BESOK + undo
  h.click('dawnSpanPrevBtn');
  h.click('dawnSpanPrevBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 21 Baris 1');
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.getState().manzilFailedToday, true);
  assert.strictEqual(h.getState().primarySubStep, 1);
  h.click('undoBtn');
  assert.strictEqual(h.getState().manzilFailedToday, false);
  assert.strictEqual(h.getState().primarySubStep, 0);
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 21 Baris 1');

  // 7. Sabqi campuran out-of-order pada halaman sama (ayah 2:150 yang membentang Baris 8–9 + quarter_page Baris 5–8 + Hal. 24)
  // harus terurut menurut posisi mushaf (Baris 5–8 -> 2:150 Baris 9 -> Hal. 24) dan tidak menyusutkan endLine jika 2:150 tercakup di Baris 5–12
  const mixedSabqiSpans = h.ctx.getSabqiSpans(
    [
      tAyahUnit(h, 2, 150, 2, 150, 'sabqi', 2),
      tLineUnit(h, 23, 5, 23, 8, 'sabqi', 1, 'quarter_page'),
      tFullPages(h, 24, 24, 'sabqi', 0)
    ],
    h.ctx.getDefaultTargetRange()
  );
  assert.strictEqual(mixedSabqiSpans.length, 2);
  assert.strictEqual(mixedSabqiSpans[0].startText, 'Hal. 23 Baris 5');
  assert.strictEqual(mixedSabqiSpans[0].finishText, 'Hal. 23 Baris 9');
  assert.strictEqual(mixedSabqiSpans[1].startText, 'Hal. 24 Baris 1');
  assert.strictEqual(mixedSabqiSpans[1].finishText, 'Hal. 24 Baris 15');

  const containedSabqiSpans = h.ctx.getSabqiSpans(
    [
      tLineUnit(h, 23, 5, 23, 12, 'sabqi', 1, 'quarter_page'),
      tAyahUnit(h, 2, 150, 2, 150, 'sabqi', 0)
    ],
    h.ctx.getDefaultTargetRange()
  );
  assert.strictEqual(containedSabqiSpans.length, 1);
  assert.strictEqual(containedSabqiSpans[0].startText, 'Hal. 23 Baris 5');
  assert.strictEqual(containedSabqiSpans[0].finishText, 'Hal. 23 Baris 12');
});

test('67. [AUDIT REFACTOR NUMERIC & PURE READS] Zero Regex Fallback, Pure Read/Preview Calls, Eviksi Ayah Lintas-Halaman, Urutan & Gate Reader Parity', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });

  const fakeLabelHalf = h.ctx.normalizeMemorizedUnit({
    ...tLineUnit(h, 25, 1, 25, 8, 'sabqi', 0, 'half_page'),
    unitShort: 'LABEL_ACAK_Bawah_Baris_99-99_K4'
  });
  assert.deepStrictEqual(h.ctx.getSabqiUnitLineRange(fakeLabelHalf), { startLine: 1, endLine: 8 });
  const fakeBounds = h.ctx.extractSabqiUnitBound(fakeLabelHalf, false);
  assert.strictEqual(fakeBounds.primary, 'Hal. 25 Baris 8');

  const fakeAyah = h.ctx.normalizeMemorizedUnit({
    ...tAyahUnit(h, 65, 10, 66, 2, 'sabqi', 0),
    unitShort: 'TEKS_TIDAK_ADA_ANGKA'
  });
  assert.deepStrictEqual(h.ctx.getSabqiUnitPageSpan(fakeAyah), { startPage: 559, endPage: 560 });
  assert.deepStrictEqual(h.ctx.getSabqiUnitCumRanges(fakeAyah), [{
    startCum: h.ctx.getCumulativeAyahIndex(65, 10),
    endCum: h.ctx.getCumulativeAyahIndex(66, 2)
  }]);

  assert.strictEqual(h.ctx.normalizeMemorizedUnit({ mode: 'half_page', approxPage: 25, unitShort: 'Halaman 25 Atas (Baris 1–8)' }), null);
  assert.strictEqual(h.ctx.normalizeMemorizedUnit({ kind: 'ayah', unitShort: 'Al-Baqarah 2:142–145' }), null);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 169),
      tLineUnit(h, 170, 1, 170, 8, 'manzil', 7, 'half_page'),
      tFullPages(h, 171, 199)
    ]
  });
  const snapBeforeReads = JSON.stringify({
    manzilCursor: h.getState().manzilCursor,
    hifzPhase: h.getState().hifzPhase,
    memorizedUnits: h.getState().memorizedUnits
  });
  h.engine.getPrescription(h.now(), 1);
  h.engine.getSchedule(new Date('2026-11-17T05:00:00+07:00'), 1, true);
  h.ctx.getPartialPageSpan(h.getState());
  h.ctx.getUnclampedGraduatedNewPage(h.getState());
  h.ctx.getGraduatedFullPages(h.getState());
  h.ctx.getMaxGraduatedNewPage(h.getState());
  h.ctx.deriveActiveFrontier(h.getState());
  assert.strictEqual(JSON.stringify({
    manzilCursor: h.getState().manzilCursor,
    hifzPhase: h.getState().hifzPhase,
    memorizedUnits: h.getState().memorizedUnits
  }), snapBeforeReads);

  const nullCursorState = { ...h.getState(), manzilCursor: null };
  const rxAhead = h.ctx.getHifzPrescription(nullCursorState, h.now(), 1);
  assert.strictEqual(rxAhead.hvRange.firstJuz, 2);
  assert.strictEqual(nullCursorState.manzilCursor, null);

  const crossGradUnits = h.ctx.normalizeMemorizedUnits([
    tAyahUnit(h, 1, 1, 65, 9, 'manzil', 7),
    { ...fakeAyah, status: 'manzil', sabqiPasses: 7 }
  ]);
  const crossProj = h.ctx.projectManzilFromMemorizedUnits(crossGradUnits);
  assert.ok(crossProj.fullPages.includes(559));
  assert.ok(crossProj.partials.some((ps) => ps.page === 560 && ps.to && ps.to.s === 66 && ps.to.a === 2));

  const outOfOrderFull = h.ctx.normalizeMemorizedUnits([
    tAyahUnit(h, 1, 1, 65, 9, 'manzil', 7),
    tAyahUnit(h, 66, 3, 66, 12, 'manzil', 7),
    { ...fakeAyah, status: 'manzil', sabqiPasses: 7 }
  ]);
  assert.strictEqual(h.ctx.getAllPartialPageSpans(outOfOrderFull).length, 0);
  assert.ok(h.ctx.getGraduatedFullPages(outOfOrderFull).includes(560));

  const multiOverlap = h.ctx.getSabqiUnits(
    [tFullPages(h, 20, 24, 'sabqi', 0)],
    h.ctx.getDefaultTargetRange(),
    { mode: 'one_page', currentPage: 22, subSlot: 0, surahNum: 2, startAyah: 142, sabaqCompleted: false, targetCompleted: false }
  );
  assert.strictEqual(multiOverlap.length, 0);

  h.setNow('2026-11-16T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    manzilDawnPassedToday: true,
    sabqiDawnPassedToday: false,
    sabqiFailedToday: false,
    sabaqFrozen: false,
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 1, 23), tFullPages(h, 24, 24, 'sabqi', 0)]
  });
  assert.strictEqual(h.ctx.getDailySabqiStatus(h.getState()).sabqiNotPassed, true);
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.ctx.getActiveQuranHifzTarget(h.now()).badge, 'Sabaq');
});

test('68. [REGRESI OVERLAP & MERGE HAL 1-2] Skenario Hal. 1-6 (Merge Hal. 1+2 Baris 3-6 Intended, Non-Overlap Hal. 5 Baris 1-8, Mixed/Out-of-Order & Fase 4)', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });

  // 1. Skenario Hal. 1-6:
  // Hal. 1 penuh (1-8), Hal. 2 parsial (3-6), Hal. 3 penuh (1-15), Hal. 4 parsial (1-8),
  // Hal. 5 (1-8, sabqiPasses: 3) & Hal. 6 (5-8, sabqiPasses: 1) berstatus sabqi, Sabaq di Hal. 6 subSlot 2.
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    lvPace: 10,
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'quarter_page',
    memorizedUnits: [
      tLineUnit(h, 1, 2, 2, 6, 'manzil', 7, 'multi_page'),
      tLineUnit(h, 3, 1, 4, 8, 'manzil', 7, 'multi_page'),
      tLineUnit(h, 5, 1, 5, 8, 'sabqi', 3, 'half_page'),
      tLineUnit(h, 6, 5, 6, 8, 'sabqi', 1, 'quarter_page')
    ],
    customRoutines: []
  });


  const rx = h.engine.getPrescription(h.now());
  // Manzil: Hal. 1 (1-8) + Hal. 2 (3-6) sengaja digabung karena Hal. 2 adalah 8 baris dengan ayat pertama di Baris 3;
  // Hal. 3 (1-15) + Hal. 4 (1-8) digabung; Hal. 5 (1-8) dan Hal. 6 (5-8) TIDAK boleh muncul di Manzil.
  assert.strictEqual(rx.steps[0].spans.length, 2);
  assert.strictEqual(rx.steps[0].spans[0].startText, 'Hal. 1 Baris 1');
  assert.strictEqual(rx.steps[0].spans[0].finishText, 'Hal. 2 Baris 6');
  assert.strictEqual(rx.steps[0].spans[1].startText, 'Hal. 3 Baris 1');
  assert.strictEqual(rx.steps[0].spans[1].finishText, 'Hal. 4 Baris 8');
  assert.deepStrictEqual(Array.from(rx.manzilSlice.pages), [1, 3]);
  assert.strictEqual(h.ctx.getLVManzilContext(h.getState()).partials.some((ps) => ps.page === 5 || ps.page === 6), false);

  // Sabqi: hanya Hal. 5 (1-8) dan Hal. 6 (5-8)
  assert.strictEqual(rx.steps[1].spans.length, 2);
  assert.strictEqual(rx.steps[1].spans[0].startText, 'Hal. 5 Baris 1');
  assert.strictEqual(rx.steps[1].spans[0].finishText, 'Hal. 5 Baris 8');
  assert.strictEqual(rx.steps[1].spans[1].startText, 'Hal. 6 Baris 5');
  assert.strictEqual(rx.steps[1].spans[1].finishText, 'Hal. 6 Baris 8');

  // 2. Uji batas non-merge ketika benar-benar ada celah baris:
  // Hal. 1 (1-8) + Hal. 2 (4-6, melewati baris 3) TIDAK digabung; Hal. 3 (1-15) + Hal. 4 (3-6) TIDAK digabung
  const gapPg2 = h.ctx.buildLineGroupSpans([1], [{ page: 2, startLine: 4, endLine: 6 }]);
  assert.strictEqual(gapPg2.length, 2);
  assert.strictEqual(gapPg2[0].finishText, 'Hal. 1 Baris 8');
  assert.strictEqual(gapPg2[1].startText, 'Hal. 2 Baris 4');
  assert.strictEqual(gapPg2[1].finishText, 'Hal. 2 Baris 6');

  const gapPg4 = h.ctx.buildLineGroupSpans([3], [{ page: 4, startLine: 3, endLine: 6 }]);
  assert.strictEqual(gapPg4.length, 2);
  assert.strictEqual(gapPg4[0].finishText, 'Hal. 3 Baris 15');
  assert.strictEqual(gapPg4[1].startText, 'Hal. 4 Baris 3');

  // 3. Pemisahan parsial Manzil vs Sabqi aktif pada halaman sama (Hal. 25) & pengecualian parsial Sabqi aktif di Fase 4 (Hal. 145)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'quarter_page',
    memorizedUnits: [
      tFullPages(h, 1, 24),
      tLineUnit(h, 25, 1, 25, 4, 'manzil', 7, 'quarter_page'),
      tLineUnit(h, 25, 5, 25, 8, 'sabqi', 1, 'quarter_page'),
      tLineUnit(h, 25, 9, 25, 12, 'sabqi', 0, 'quarter_page')
    ]
  });
  const p25Split = h.ctx.getAllPartialPageSpans(h.getState());
  assert.strictEqual(p25Split.length, 1);
  assert.strictEqual(p25Split[0].page, 25);
  assert.strictEqual(p25Split[0].label, 'Baris 1–4');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7],
    HighVolumeJuzPerDay: 1,
    manzilCursor: { kind: 'juz', value: 8 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 142, 144, 'manzil', 7),
      tLineUnit(h, 145, 1, 145, 8, 'sabqi', 6, 'half_page'),
      ...[154, 155, 156, 157, 158, 159].map((p, i) => tFullPages(h, p, p, 'sabqi', 5 - i))
    ]
  });
  const hvCtx145 = h.ctx.getHVContext(h.getState());
  const hvRoster145 = h.ctx.getHighVolumeMemorizedJuzList(
    hvCtx145.fullPages, hvCtx145.partial, hvCtx145.priorList, hvCtx145.targetRange
  );
  const j8 = hvRoster145.find((j) => j.juz === 8);
  assert.ok(j8);
  assert.strictEqual(j8.fullPagesList.includes(145), false);
  assert.strictEqual(j8.partialSpans.some((ps) => ps.page === 145), false);
});

test('69. [MULTI-SPAN 50/50, NAVBAR SPAN SYNC, CUSTOM HIFZ ULANGI & PREVIEW SABQI/SABAQ/TERKUNCI] Verifikasi Lengkap', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T04:40:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        phaseDay: 3,
        priorJuzList: [1],
        lvPace: 10,
        lvMaghribEnabled: false,
        manzilCursor: { kind: 'page', value: 21 },
        sabaqMode: 'one_page',
        sundayNewSabaq: true,
        targetRange: { targetJuz: 29, startPage: 562, endPage: 581, startSurah: 67, startAyah: 1, endSurah: 77, endAyah: 50 },
        memorizedUnits: [
          { kind: 'line', startLineIdx: 8401, endLineIdx: 8445, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          ...[565, 566, 567, 568, 569, 570, 571].map((p, idx) => ({
            kind: 'line', startLineIdx: 8446 + idx * 15, endLineIdx: 8460 + idx * 15, status: 'sabqi', sabqiPasses: 6 - idx, unitMode: 'one_page'
          }))
        ]
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 1. Audit CSS 50/50 untuk .span-nav-row (tidak ada penyusutan 3.75rem lagi)
  assert.strictEqual(/\.span-nav-row\.has-pass-btn\s+\.btn-span-nav\.is-prev\s*\{[^}]*3\.75rem/i.test(htmlSource), false);
  assert.ok(/\.span-nav-row\s*>\s*\.btn-span-nav[\s\S]*?flex:\s*1\s+1\s+0;[\s\S]*?width:\s*0;/i.test(htmlSource));

  // 2. Preview Fajar (04:40): < | > -> < | SABQI -> < | SABAQ -> < | > (disabled), dengan TERKUNCI tanpa '(SAMPAI ...)'
  assert.strictEqual(h.el('primaryActionBtn').disabled, true);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TERKUNCI');
  assert.strictEqual(h.el('previewSpanPrevBtn').disabled, true);
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, '>');
  h.click('previewSpanNextBtn'); // Ke Span 2 Manzil (Hal. 562)
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 562 Baris 1');
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI >');

  // Buka Pembaca Al-Qur'an lewat bottom navbar (bukan tombol MULAI) -> harus otomatis membuka Span 2 (Hal. 562)!
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '562');
  // Pindah halaman di dalam Span 2 (Hal. 563), kembali ke Home tanpa mengubah span, lalu buka Qur'an lagi -> lanjut Hal. 563
  h.click('quranNextPageBtn');
  assert.strictEqual(getQuranDisplayedPage(h), '563');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '563');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Klik '<' kembali ke Span 1 Manzil (Hal. 21), lalu buka Qur'an via navbar -> harus otomatis kembali ke Hal. 21!
  h.click('previewSpanPrevBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 21 Baris 1');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '21');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Navigasi Preview: Manzil Span 1 -> Span 2 -> SABQI -> SABAQ -> kembali '<' ke Sabqi & Manzil Span 2
  h.click('previewSpanNextBtn');
  h.click('previewSpanNextBtn');
  assert.match(h.el('subStepLabel').textContent, /2\. SABQI.*PRATINJAU 2\/3/);
  assert.strictEqual(h.el('previewSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('previewSpanPrevBtn').textContent, '< MANZIL');
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABAQ >');
  h.click('previewSpanNextBtn');
  assert.match(h.el('subStepLabel').textContent, /3\. SABAQ.*PRATINJAU 3\/3/);
  assert.strictEqual(h.el('previewSpanPrevBtn').textContent, '< SABQI');
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, '>');
  assert.strictEqual(h.el('previewSpanNextBtn').disabled, true);
  h.click('previewSpanPrevBtn');
  assert.match(h.el('subStepLabel').textContent, /2\. SABQI/);
  h.click('previewSpanPrevBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 562 Baris 1');

  // Preview 1-span Manzil tetap menampilkan '<' (disabled) | 'SABQI >'
  h.engine.setState({ priorJuzList: [1], manzilCursor: { kind: 'page', value: 1 }, sabaqMode: 'one_page', targetRange: tCustomRange(h, 1, 604), memorizedUnits: [] });
  h.engine.render();
  assert.strictEqual(h.el('previewSpanNavRow').classList.contains('hidden'), false);
  assert.strictEqual(h.el('previewSpanPrevBtn').disabled, true);
  assert.strictEqual(h.el('previewSpanNextBtn').disabled, false);
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI >');

  // 3. Blok kustom Hifz (daily_dzuhur_hifz): Ulangi Manzil & Sabqi + Manzil Split Subuh/Maghrib + Stepper 2-Bar + Option A ('SELESAI')
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    lvPace: 20,
    lvMaghribEnabled: true,
    manzilCursor: { kind: 'page', value: 1 },
    completedBlocksToday: ['primary_hifz'],
    manzilFailedToday: true,
    sabqiFailedToday: true,
    sabaqFrozen: true,
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 29),
    memorizedUnits: [
      tFullPages(h, 565, 565, 'sabqi', 2),
      tFullPages(h, 568, 568, 'sabqi', 1)
    ]
  });

  // Pukul 11:55 (UPCOMING sebelum Dzuhur 12:05): tampilkan Manzil Span 1 (Hal. 1-10) -> Span 2 (Maghrib Hal. 11-20) -> SABQI -> Sabqi Span 1 -> Span 2, plus TERKUNCI & Stepper 2-bar
  h.setNow('2026-11-16T11:55:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'daily_dzuhur_hifz');
  assert.strictEqual(h.el('stepperBars').classList.contains('two-steps'), true);
  assert.strictEqual(h.el('stepBar0').classList.contains('active'), true);
  assert.strictEqual(h.el('stepBar1').classList.contains('active'), false);
  assert.strictEqual(h.el('prescriptionKicker').textContent, '1. ULANGI MANZIL');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 1 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 10 Baris 15');
  assert.strictEqual(h.el('primaryActionBtn').disabled, true);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TERKUNCI');
  h.click('previewSpanNextBtn'); // Ke Maghrib Manzil (Hal. 11-20)
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 11 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 20 Baris 15');
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI >');

  // Buka Al-Qur'an lewat navbar dari Span 2 Manzil blok Dzuhur -> harus langsung membuka Hal. 11!
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '11');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Pukul 12:20 (ACTIVE): sebelum MULAI TIMER hanya tombol MULAI TIMER (SHOW_SPAN_NAV_BEFORE_START=false)
  h.setNow('2026-11-16T12:20:00+07:00');
  assert.strictEqual(h.el('previewSpanNavRow').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI TIMER');

  // Klik MULAI TIMER -> Option A navigasi (< | > -> < | SABQI -> < | > -> < | SELESAI)
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('primaryInlinePrevBtn').disabled, true);
  assert.strictEqual(h.el('primaryInlineNextBtn').textContent, '>');
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), true);

  h.click('primaryInlineNextBtn'); // Ke Span 2 Manzil (Maghrib Hal. 11-20)
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 11 Baris 1');
  assert.strictEqual(h.el('primaryInlineNextBtn').textContent, 'SABQI >');

  h.click('primaryInlineNextBtn'); // Klik SABQI -> navigasi ke Part 2 (2. ULANGI SABQI), TIDAK meluluskan Manzil!
  assert.strictEqual(h.getState().manzilFailedToday, true);
  assert.strictEqual(h.getState().manzilDawnPassedToday, false);
  assert.strictEqual(h.el('prescriptionKicker').textContent, '2. ULANGI SABQI');
  assert.strictEqual(h.el('stepBar0').classList.contains('active'), true);
  assert.strictEqual(h.el('stepBar1').classList.contains('active'), true);
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 565 Baris 1');
  assert.strictEqual(h.el('primaryInlinePrevBtn').disabled, false);
  assert.strictEqual(h.el('primaryInlineNextBtn').textContent, '>');

  // Buka Al-Qur'an lewat navbar dari Sabqi di Dzuhur -> harus otomatis menyorot Sabqi (Hal. 565)!
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '565');
  assert.ok(h.el('quranLocationStatus').textContent.includes('Aktif: Sabqi'));
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  h.click('primaryInlineNextBtn'); // Ke Span 2 Sabqi (Hal. 568)
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 568 Baris 1');
  assert.strictEqual(h.el('primaryInlineNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI >');
  assert.strictEqual(h.el('primaryActionRow').classList.contains('has-pass-btn'), true);

  // Klik '<' dua kali untuk cek navigasi balik dari Sabqi Span 2 -> Sabqi Span 1 -> Manzil Span 2
  h.click('primaryInlinePrevBtn');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 565 Baris 1');
  h.click('primaryInlinePrevBtn');
  assert.strictEqual(h.el('prescriptionKicker').textContent, '1. ULANGI MANZIL');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 11 Baris 1');
  assert.strictEqual(h.el('stepBar1').classList.contains('active'), false);

  // Kembali ke span akhir lalu klik SELESAI -> menyelesaikan blok kustom tanpa mengubah status gagal evaluasi fajar
  h.click('primaryInlineNextBtn');
  h.click('primaryInlineNextBtn');
  h.click('primaryActionBtn');
  assert.ok(h.getState().completedBlocksToday.includes('daily_dzuhur_hifz'));
  assert.strictEqual(h.getState().manzilFailedToday, true);
  assert.strictEqual(h.getState().sabqiFailedToday, true);
});

test('70. [REGRESI VALIDASI JSON KETAT, RELOAD LASTTARGETPAGE & CUSTOM HIFZ MODE TRANSITION] Penolakan Struktur Salah, Resumabilitas Bacaan Lintas Reload & Reset Span Antar-Mode', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();

  // A. Validasi ketat import JSON: menolak seluruh penyimpangan struktur/kunci/tipe tanpa merusak state aktif,
  // namun tetap menerima bundel penuh hasil ekspor & bundel parsial v10 yang sah.
  const hSrc = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        phaseDay: 2,
        priorJuzList: [1],
        lvMaghribEnabled: true,
        lvPace: 20,
        manzilCursor: { kind: 'page', value: 1 },
        sabaqMode: 'half_page',
        memorizedUnits: [
          { kind: 'line', startLineIdx: 316, endLineIdx: 323, status: 'manzil', sabqiPasses: 7, unitMode: 'half_page' },
          { kind: 'line', startLineIdx: 331, endLineIdx: 334, status: 'sabqi', sabqiPasses: 2, unitMode: 'quarter_page' },
          { kind: 'line', startLineIdx: 346, endLineIdx: 353, status: 'sabqi', sabqiPasses: 0, unitMode: 'half_page' }
        ]

      }
    }
  });
  hSrc.click('exportScheduleBtn');
  const fullExportText = hSrc.getLastExportedText();
  const fullExportObj = JSON.parse(fullExportText);

  const hImp = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        sabaqFrozen: true,
        sabaqManualFrozen: true,
        lvMaghribEnabled: true,
        lvPace: 20,
        HighVolumeJuzPerDay: 2,
        HighVolumeMaghribOn: true,
        sabaqMode: 'one_page',
        memorizedUnits: [{ kind: 'line', startLineIdx: 1, endLineIdx: 120, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' }],
        customRoutines: [
          { id: 'keep_me', title: 'Keep Me', anchor: { type: 'fixed', time: '09:00' }, daysOfWeek: [1], enabled: true }
        ]
      }
    }
  });
  const fi = hImp.el('importScheduleFileInput');
  const defTr70 = hImp.ctx.getDefaultTargetRange();

  const malformedBundles = [
    { schemaVersion: '10', customRoutines: [] },
    { schemaVersion: 10, customRoutines: [], hifz: { phaseDay: 1 } },
    { schemaVersion: 10, customRoutines: [], sabaq: { mode: 'one_page', currentPage: 5 } },
    { schemaVersion: 10, exportedAt: 12345, customRoutines: [] },
    { schemaVersion: 10, activeRoutineProfileId: 'profile_99', customRoutines: [] },
    { schemaVersion: 10, activeRoutineProfileId: 'profile_2', routineProfiles: { profile_1: { customRoutines: [] } } },
    { schemaVersion: 10, appearanceSettings: [], customRoutines: [] },
    { schemaVersion: 10, appearanceSettings: {}, customRoutines: [] },
    { schemaVersion: 10, appearanceSettings: { dark: true }, customRoutines: [] },
    { schemaVersion: 10, appearanceSettings: { themePreference: 'sepia' }, customRoutines: [] },
    { schemaVersion: 10, customRoutines: [], hifzProgress: [] },
    { schemaVersion: 10, customRoutines: [], hifzProgress: null },
    { schemaVersion: 10, customRoutines: [], hifzProgress: 'broken' },
    { schemaVersion: 10, customRoutines: [], hifzProgress: {} },
    { schemaVersion: 10, hifzProgress: { phaseDay: 2, priorJuzList: [1] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 } } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, hifzPhase: 'low' } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'wrong_mode', targetRange: defTr70 } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: [] } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: { startPage: 50, endPage: 10 } } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: { startPage: 1, endPage: 605 } } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: { startPage: 1, endPage: 604, startSurah: 5, startAyah: 1, endSurah: 2, endAyah: 10 } } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, memorizedUnits: 'not-array' } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, memorizedUnits: Array.from({ length: 8 }, (_, i) => ({ kind: 'line', startLineIdx: 16 + i * 15, endLineIdx: 30 + i * 15, status: 'sabqi', sabqiPasses: 0 })) } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, memorizedUnits: [{ kind: 'line', startLineIdx: 16, endLineIdx: 30, status: 'sabqi', sabqiPasses: 7 }] } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, memorizedUnits: [{ kind: 'line', startLineIdx: 16, endLineIdx: 30, status: 'manzil', sabqiPasses: 6 }] } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, memorizedUnits: [{ kind: 'line', startLineIdx: 30, endLineIdx: 16, status: 'manzil', sabqiPasses: 7 }] } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, memorizedUnits: [{ kind: 'line', startLineIdx: 16, endLineIdx: 40, status: 'manzil', sabqiPasses: 7 }, { kind: 'line', startLineIdx: 35, endLineIdx: 50, status: 'sabqi', sabqiPasses: 0 }] } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, memorizedUnits: [{ kind: 'ayah', startCum: 10, endCum: 5, status: 'sabqi', sabqiPasses: 0 }] } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: { startPage: 10, endPage: 20 }, memorizedUnits: [{ kind: 'line', startLineIdx: 1, endLineIdx: 7, status: 'sabqi', sabqiPasses: 0 }] } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, priorJuzList: '1,2' } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, priorJuzList: [1, 1] } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, lvPace: 15 } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, manzilCursor: { kind: 'page', value: '5' } } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, manzilCursor: { kind: 'juz', value: 32 } } },
    { schemaVersion: 10, hifzProgress: { sabaqMode: 'one_page', targetRange: defTr70, readingCursor: { kind: 'unknown', pos: 0 } } },
    { schemaVersion: 10, customRoutines: [], prayerSettings: { gpsLocation: { label: 'NoCoords' } } },
    { schemaVersion: 10, customRoutines: [], prayerSettings: { manualPrayerTimes: { subuh: '25:99' } } },
    { schemaVersion: 10, routineProfiles: { profile_99: { customRoutines: [] } } },
    { schemaVersion: 10, customRoutines: [{ id: 'a', title: 'A', anchor: { type: 'fixed', time: '24:00' } }] },
    { schemaVersion: 10, customRoutines: [{ id: 'a', title: 'A', anchor: { type: 'fixed', time: '09:00' }, windowMins: 20, durationMins: 30 }] },
    { schemaVersion: 10, customRoutines: [{ id: 'a', title: 'A', anchor: { type: 'fixed', time: '09:00' }, daysOfWeek: [1, 1] }] }
  ];

  const defFromSchema = hImp.ctx.createDefaultState();
  assert.strictEqual(defFromSchema.schemaVersion, 10);
  assert.strictEqual(defFromSchema.activeRoutineProfileId, 'profile_1');
  const clampedFromSchema = hImp.ctx.normalizeState({
    phaseDay: -5,
    pagesPerDay: 999,
    ayahsPerDay: 0,
    subuhOffsetMins: 300,
    HighVolumeJuzPerDay: 2,
    HighVolumeMaghribOn: false,
    themePreference: 'invalid_theme'
  });
  assert.strictEqual(clampedFromSchema.phaseDay, 1);
  assert.strictEqual(clampedFromSchema.pagesPerDay, 20);
  assert.strictEqual(clampedFromSchema.ayahsPerDay, 10);
  assert.strictEqual(clampedFromSchema.subuhOffsetMins, 120);
  assert.strictEqual(clampedFromSchema.HighVolumeMaghribOn, true);
  assert.strictEqual(clampedFromSchema.themePreference, 'system');

  for (const bad of malformedBundles) {
    const res = hImp.ctx.validateAndParseBundle(bad);
    assert.strictEqual(res.ok, false, `validateAndParseBundle harus menolak: ${JSON.stringify(bad)}`);
    assert.ok(res.errors.length > 0 && typeof res.errors[0] === 'string' && res.errors[0].length > 0);
    fi.files = [{ _text: JSON.stringify(bad) }];
    fi.dispatchEvent({ type: 'change', target: fi });
    assert.ok(
      hImp.el('drawerFeedback').textContent.startsWith('UPLOAD GAGAL:'),
      `Struktur salah seharusnya ditolak: ${JSON.stringify(bad)}`
    );
    assert.strictEqual(hImp.ctx.deriveActiveFrontier(hImp.getState()).currentPage, 10);
    assert.strictEqual(hImp.getState().customRoutines[0].id, 'keep_me');
  }

  const partialValidEnvelope = hImp.ctx.buildFullBackupEnvelope({
    appState: {
      ...hImp.ctx.createDefaultState(),
      hifzEnabled: true,
      activeRoutineProfileId: 'profile_2',
      customRoutines: [],
      phaseDay: 1,
      sabaqMode: 'one_page',
      targetRange: defTr70,
      memorizedUnits: [{ kind: 'line', startLineIdx: 1, endLineIdx: 195, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' }]
    }
  });
  assert.strictEqual(hImp.ctx.verifyAndParseFullBackupEnvelope(partialValidEnvelope.json).ok, true);
  fi.files = [{ _text: partialValidEnvelope.json }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(hImp.el('drawerFeedback').textContent, 'CADANGAN DIPULIHKAN & TERVERIFIKASI');
  assert.strictEqual(hImp.getState().activeRoutineProfileId, 'profile_2');
  assert.strictEqual(hImp.ctx.deriveActiveFrontier(hImp.getState()).currentPage, 15);
  assert.strictEqual(hImp.getState().sabaqFrozen, false);
  assert.strictEqual(hImp.getState().sabaqManualFrozen, false);
  assert.strictEqual(hImp.getState().lvMaghribEnabled, false);
  assert.strictEqual(hImp.getState().lvPace, 10);
  assert.strictEqual(hImp.getState().HighVolumeJuzPerDay, 1);

  fi.files = [{ _text: fullExportText }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(hImp.el('drawerFeedback').textContent, 'CADANGAN DIPULIHKAN & TERVERIFIKASI');
  assert.strictEqual(hImp.getState().sabaqMode, 'half_page');
  const fImp = hImp.ctx.deriveActiveFrontier(hImp.getState());
  assert.strictEqual(fImp.currentPage, 25);
  assert.strictEqual(fImp.subSlot, 1);
  assert.strictEqual(hImp.ctx.getSabqiUnits(hImp.getState()).length, 2);
  assert.strictEqual(hImp.ctx.getPartialPageSpan(hImp.getState()).label, 'Baris 1–8');
  assert.deepStrictEqual(Array.from(hImp.getState().priorJuzList), [1]);

  let hRel = createHifzHarness({
    fixedNowIso: '2026-11-16T04:40:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        phaseDay: 3,
        priorJuzList: [1],
        lvPace: 10,
        lvMaghribEnabled: false,
        manzilCursor: { kind: 'page', value: 21 },
        sabaqMode: 'one_page',
        targetRange: { targetJuz: 29, startPage: 562, endPage: 581, startSurah: 67, startAyah: 1, endSurah: 77, endAyah: 50 },
        memorizedUnits: [
          { kind: 'line', startLineIdx: 8401, endLineIdx: 8445, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          ...[565, 566, 567, 568, 569, 570, 571].map((p, idx) => ({
            kind: 'line', startLineIdx: 8446 + idx * 15, endLineIdx: 8460 + idx * 15, status: 'sabqi', sabqiPasses: 6 - idx, unitMode: 'one_page'
          }))
        ]
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  hRel.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);
  hRel.click('previewSpanNextBtn');
  assert.strictEqual(hRel.el('subStepStartVal').textContent, 'Hal. 562 Baris 1');
  hRel.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(hRel), '562');
  hRel.click('quranNextPageBtn');
  assert.strictEqual(getQuranDisplayedPage(hRel), '563');
  hRel = hRel.reload();
  hRel.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);
  hRel.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(hRel), '563');

  const hChv = createHifzHarness({
    fixedNowIso: '2026-12-01T19:35:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-12-01',
        completedBlocksToday: ['primary_hifz', 'daily_dzuhur_hifz', 'lv_maghrib_manzil'],
        priorJuzList: [2],
        lvMaghribEnabled: true,
        lvPace: 20,
        manzilCursor: { kind: 'page', value: 22 },
        manzilFailedToday: true,
        sabqiDawnPassedToday: true,
        sabaqFrozen: true,
        sabaqMode: 'one_page',
        memorizedUnits: [{ kind: 'line', startLineIdx: 31, endLineIdx: 45, status: 'sabqi', sabqiPasses: 0, unitMode: 'one_page' }],
        customRoutines: [{
          id: 'malam_hifz',
          title: 'Penguatan Malam',
          anchor: { type: 'fixed', time: '19:30' },
          windowMins: 30,
          durationMins: 30,
          isFlexible: false,
          startGated: false,
          includeHifzTarget: true,
          conflictPolicy: 'strict',
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          enabled: true
        }]
      }
    }
  });
  hChv.click('primaryInlineNextBtn');
  assert.strictEqual(hChv.el('rxStartVal').textContent, 'Hal. 32 Baris 1');
  hChv.engine.setState({ sabqiFailedToday: true, sabqiDawnPassedToday: false });
  hChv.engine.render();
  assert.strictEqual(hChv.el('prescriptionKicker').textContent, '1. ULANGI MANZIL');
  assert.strictEqual(hChv.el('rxStartVal').textContent, 'Hal. 22 Baris 1');
  assert.strictEqual(hChv.el('primaryInlineNextBtn').textContent, '>');
  hChv.click('primaryInlineNextBtn');
  assert.strictEqual(hChv.el('primaryInlineNextBtn').textContent, 'SABQI >');
  hChv.click('primaryInlineNextBtn');
  assert.strictEqual(hChv.el('prescriptionKicker').textContent, '2. ULANGI SABQI');
  hChv.engine.setState({ sabqiFailedToday: false, sabqiDawnPassedToday: true });
  hChv.engine.render();
  assert.strictEqual(hChv.el('prescriptionKicker').textContent, 'ULANGI MANZIL');
  assert.strictEqual(hChv.el('rxStartVal').textContent, 'Hal. 22 Baris 1');
  assert.strictEqual(hChv.el('primaryInlineNextBtn').textContent, '>');
});

test('71. [REGRESI BUG-1 TARGETRANGE SHRINK & EXPORT/IMPORT ROUND-TRIP] Penyusutan inpSabaqRangeStart/End, selSabaqEndSurah, inpSabaqEndAyah & Mode Bacaan Tanpa Meninggalkan Sabqi Luar Range', () => {
  const assertExportRoundTripValid = (har, label) => {
    const st = har.getState();
    const env = har.ctx.buildFullBackupEnvelope({ appState: st });
    const parsed = har.ctx.verifyAndParseFullBackupEnvelope(env.json);
    assert.strictEqual(parsed.ok, true, `${label}: validasi ekspor gagal -> ${parsed.errors && parsed.errors.join('; ')}`);
    const fi = har.el('importScheduleFileInput');
    fi.files = [{ _text: env.json }];
    fi.dispatchEvent({ type: 'change', target: fi });
    assert.strictEqual(har.el('drawerFeedback').textContent, 'CADANGAN DIPULIHKAN & TERVERIFIKASI', `${label}: impor UI gagal`);
  };

  // A. Gap wrap + inpSabaqRangeEnd (!clamped) dan clamped === true dengan sabqi di luar targetRange baru
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T21:20:00+07:00' });
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    sundayNewSabaq: true,
    targetRange: tCustomRange(h, 22, 41),
    memorizedUnits: [
      tFullPages(h, 22, 34, 'manzil', 7),
      ...[35, 36, 37, 38, 39, 40].map((p, i) => tFullPages(h, p, p, 'sabqi', 5 - i))
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeStart', '15');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 15);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeEnd', '30');
  assert.strictEqual(h.getState().memorizedUnits.filter((u) => u.status === 'sabqi').length, 0);
  assertExportRoundTripValid(h, 'inpSabaqRangeEnd gap-wrap');

  // A2. clamped === true dengan sabqi jauh di atas targetRange.endPage baru
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 15, 41),
    memorizedUnits: [
      tFullPages(h, 15, 20, 'manzil', 7),
      ...[35, 36, 37, 38, 39, 40, 41].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).currentPage, 21);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeEnd', '20');
  assert.strictEqual(h.getState().memorizedUnits.some((u) => u.status === 'sabqi' && h.ctx.getSabqiUnitPageSpan(u).endPage > 20), false);
  assertExportRoundTripValid(h, 'inpSabaqRangeEnd clamped');

  // B. inpSabaqRangeStart memangkas unit sabqi multi_page dan ayah yang menggantung melewati awal rentang baru
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'multi_page',
    pagesPerDay: 3,
    targetRange: tCustomRange(h, 1, 30),
    memorizedUnits: [
      tFullPages(h, 1, 9, 'manzil', 7),
      tFullPages(h, 10, 12, 'sabqi', 1),
      tFullPages(h, 13, 15, 'sabqi', 0)
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeStart', '11');
  const clippedMulti = h.getState().memorizedUnits.filter((u) => u.status === 'sabqi');
  assert.strictEqual(clippedMulti.length, 2);
  assert.deepStrictEqual(h.ctx.getSabqiUnitPageSpan(clippedMulti[0]), { startPage: 11, endPage: 12 });
  assert.strictEqual(clippedMulti[0].unitMode, 'multi_page');
  h.setInput('inpSabaqRangeStart', '12');
  const clippedOne = h.getState().memorizedUnits.filter((u) => u.status === 'sabqi');
  assert.deepStrictEqual(h.ctx.getSabqiUnitPageSpan(clippedOne[0]), { startPage: 12, endPage: 12 });
  assert.strictEqual(clippedOne[0].unitMode, 'one_page');
  assertExportRoundTripValid(h, 'inpSabaqRangeStart multi_page overhang');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    targetRange: tCustomRange(h, 22, 41),
    memorizedUnits: [
      tAyahUnit(h, 2, 142, 2, 149, 'sabqi', 0)
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeStart', '23');
  const clippedAyah = h.getState().memorizedUnits.filter((u) => u.status === 'sabqi');
  assert.strictEqual(clippedAyah.length, 1);
  assert.strictEqual(clippedAyah[0].startCum, h.ctx.getCumulativeAyahIndex(2, 146));
  assertExportRoundTripValid(h, 'inpSabaqRangeStart ayah overhang');

  // C. selSabaqEndSurah & inpSabaqEndAyah dengan gap wrap di mode ayah
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'ayah',
    targetRange: { targetJuz: 0, startPage: 15, endPage: 41, startSurah: 2, startAyah: 94, endSurah: 2, endAyah: 252 },
    memorizedUnits: [
      tAyahUnit(h, 2, 142, 2, 244, 'manzil', 7),
      tAyahUnit(h, 2, 245, 2, 252, 'sabqi', 0)
    ]
  });
  assert.strictEqual(h.ctx.deriveActiveFrontier(h.getState()).startAyah, 94);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqEndSurah', '2');
  h.setInput('inpSabaqEndAyah', '200');
  assert.strictEqual(h.getState().memorizedUnits.filter((u) => u.status === 'sabqi').length, 0);
  assertExportRoundTripValid(h, 'inpSabaqEndAyah gap-wrap');

  // D. Mode Bacaan mewarisi sabqi dari Mode Hafalan lalu pindah target Juz 30 -> Juz 29
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    hifzEnabled: true,
    sabaqMode: 'one_page',
    targetRange: tRangeFromJuz(h, 30),
    memorizedUnits: [585, 586, 587].map((p, i) => tFullPages(h, p, p, 'sabqi', 2 - i))
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  h.setInput('selSabaqTargetJuz', '29');
  assert.strictEqual(h.getState().memorizedUnits.filter((u) => u.status === 'sabqi').length, 0);
  assertExportRoundTripValid(h, 'Mode Bacaan targetJuz switch');
  h.click('hifzModeToggleBtn');
  assert.strictEqual(h.getState().hifzEnabled, true);
});

test('72. [REGRESI BUG-2 MERGE PARTIAL LINE UNITMODE] Ketepatan unitMode, getSabqiUnitLineRange, formatMemorizedUnitShort & Hal. 1–2 Pasca-Merge/Clip', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T21:20:00+07:00' });

  // 1. Gabung Baris 1-4 + Baris 5-8 -> 'half_page', bukan 'one_page'
  const mergedHalfTop = h.ctx.normalizeMemorizedUnits([
    tLineUnit(h, 25, 1, 25, 4, 'manzil', 7, 'quarter_page'),
    tLineUnit(h, 25, 5, 25, 8, 'manzil', 7, 'quarter_page')
  ]);
  assert.strictEqual(mergedHalfTop.length, 1);
  assert.strictEqual(mergedHalfTop[0].unitMode, 'half_page');
  assert.deepStrictEqual(h.ctx.getSabqiUnitLineRange(mergedHalfTop[0]), { startLine: 1, endLine: 8 });
  assert.strictEqual(h.ctx.formatMemorizedUnitShort(mergedHalfTop[0]), 'Halaman 25 Atas (Baris 1–8)');

  // 2. Gabung Baris 1-8 + Baris 9-12 -> bukan 'one_page' dan tidak berlabel 'Atas'
  const mergedThreeQuarter = h.ctx.normalizeMemorizedUnits([
    ...mergedHalfTop,
    tLineUnit(h, 25, 9, 25, 12, 'manzil', 7, 'quarter_page')
  ]);
  assert.strictEqual(mergedThreeQuarter.length, 1);
  assert.notStrictEqual(mergedThreeQuarter[0].unitMode, 'one_page');
  assert.deepStrictEqual(h.ctx.getSabqiUnitLineRange(mergedThreeQuarter[0]), { startLine: 1, endLine: 12 });
  assert.strictEqual(h.ctx.formatMemorizedUnitShort(mergedThreeQuarter[0]), 'Halaman 25 (Baris 1–12)');

  // 3. Gabung Baris 5-8 + Baris 9-12 -> bukan 'one_page' dan tidak berlabel 'Atas'
  const mergedMiddleHalf = h.ctx.normalizeMemorizedUnits([
    tLineUnit(h, 25, 5, 25, 8, 'manzil', 7, 'quarter_page'),
    tLineUnit(h, 25, 9, 25, 12, 'manzil', 7, 'quarter_page')
  ]);
  assert.strictEqual(mergedMiddleHalf.length, 1);
  assert.strictEqual(mergedMiddleHalf[0].unitMode, 'half_page');
  assert.deepStrictEqual(h.ctx.getSabqiUnitLineRange(mergedMiddleHalf[0]), { startLine: 5, endLine: 12 });
  assert.strictEqual(h.ctx.formatMemorizedUnitShort(mergedMiddleHalf[0]), 'Halaman 25 (Baris 5–12)');

  // 4. Lengkapi Baris 13-15 -> baru naik menjadi 'one_page'
  const mergedFull = h.ctx.normalizeMemorizedUnits([
    ...mergedThreeQuarter,
    tLineUnit(h, 25, 13, 25, 15, 'manzil', 7, 'quarter_page')
  ]);
  assert.strictEqual(mergedFull.length, 1);
  assert.strictEqual(mergedFull[0].unitMode, 'one_page');
  assert.deepStrictEqual(h.ctx.getSabqiUnitLineRange(mergedFull[0]), { startLine: 1, endLine: 15 });
  assert.strictEqual(h.ctx.formatMemorizedUnitShort(mergedFull[0]), 'Halaman 25');

  // 5. Halaman pembuka 8 baris (Hal. 1 Baris 2-3 + 4-5 -> 'half_page'; lalu + 6-8 -> 'one_page') & perbaikan unitMode palsu
  const p1Half = h.ctx.normalizeMemorizedUnits([
    tLineUnit(h, 1, 2, 1, 3, 'manzil', 7, 'quarter_page'),
    tLineUnit(h, 1, 4, 1, 5, 'manzil', 7, 'quarter_page')
  ]);
  assert.strictEqual(p1Half[0].unitMode, 'half_page');
  assert.strictEqual(h.ctx.formatMemorizedUnitShort(p1Half[0]), 'Halaman 1 Atas (Baris 2–5)');
  const p1Full = h.ctx.normalizeMemorizedUnits([
    ...p1Half,
    tLineUnit(h, 1, 6, 1, 8, 'manzil', 7, 'quarter_page')
  ]);
  assert.strictEqual(p1Full[0].unitMode, 'one_page');

  const bogusNormalized = h.ctx.normalizeMemorizedUnit(tLineUnit(h, 25, 1, 25, 8, 'sabqi', 0, 'one_page'));
  assert.strictEqual(bogusNormalized.unitMode, 'half_page');
  assert.deepStrictEqual(h.ctx.getSabqiUnitLineRange(bogusNormalized), { startLine: 1, endLine: 8 });

  // 6. Alur gatePassBtn 9 hari penuh pada mode quarter_page mulai Hal. 25 (standalone & lanjutan Hal. 1–24) lalu ekspor/impor round-trip
  const baseMs = new Date('2026-11-16T21:20:00+07:00').getTime();
  h.setNow(baseMs);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'quarter_page',
    sundayNewSabaq: true,
    targetRange: tCustomRange(h, 25, 30),
    memorizedUnits: []
  });
  for (let d = 0; d < 9; d += 1) {
    h.setNow(baseMs + d * 86400000);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  const unitsStandalone = h.getState().memorizedUnits;
  const p25PartialManzil = unitsStandalone.find((u) => u.status === 'manzil' && h.ctx.getSabqiUnitPageSpan(u).startPage === 25);
  assert.ok(p25PartialManzil && p25PartialManzil.unitMode === 'half_page');
  assert.deepStrictEqual(h.ctx.getSabqiUnitLineRange(p25PartialManzil), { startLine: 1, endLine: 8 });
  const bundle = h.ctx.buildExportBundle(h.getState(), h.ctx.getActiveLVPace(h.getState()));
  assert.strictEqual(h.ctx.validateAndParseBundle(bundle).ok, true);

  h.setNow(baseMs);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaqMode: 'quarter_page',
    sundayNewSabaq: true,
    memorizedUnits: [tFullPages(h, 1, 24, 'manzil', 7)]
  });
  for (let d = 0; d < 9; d += 1) {
    h.setNow(baseMs + d * 86400000);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  const p25PartialSpan = h.ctx.getPartialPageSpan(h.getState());
  assert.ok(p25PartialSpan && p25PartialSpan.page === 25 && p25PartialSpan.label === 'Baris 1–8');
  assert.strictEqual(h.ctx.getGraduatedFullPages(h.getState()).includes(25), false);
});

test('73. [REGRESI BUG-3 REAL MUSHAF_LINE_DATA 604 HAL & MIXED SPLIT-LINE / SHARED-LINE / HEADER GAPS] Verifikasi Lintas Mode Tanpa Masking Sintetis', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });
  h.ctx.setMushafLineMapFromPagesForTest(null);

  // Part A: Pindai MUSHAF_LINE_DATA asli di seluruh 604 halaman untuk menemukan ayat terbelah, baris bersama, & halaman ber-header
  let splitLineTests = 0;
  let sharedLineTests = 0;
  let headerContigTests = 0;

  for (let pg = 1; pg <= 604; pg += 1) {
    const ayahs = h.ctx.getAyahsOnPage(pg);
    const realB = h.ctx.getRealPageAyahLineBounds(pg);
    const pgStartCum = h.sandbox.MUSHAF_PAGE_START_CUM[pg];
    const pgEndCum = h.sandbox.MUSHAF_PAGE_START_CUM[pg + 1] - 1;

    // 1. Uji semua batas baris pemisah pada halaman yang memiliki ayat terbelah multi-baris (khususnya Hal. 23, 48, dll.)
    for (let i = 0; i < ayahs.length; i += 1) {
      const ref = ayahs[i];
      const sLn = h.ctx.findMushafAyahLine(pg, ref.s, ref.a, true);
      const eLn = h.ctx.findMushafAyahLine(pg, ref.s, ref.a, false);
      if (sLn !== null && eLn !== null && sLn < eLn && (pg === 23 || pg === 48 || splitLineTests < 12)) {
        const cutLn = Math.floor((sLn + eLn) / 2);
        const splitUnits = [
          tLineUnit(h, pg, realB.firstAyahLine, pg, cutLn, 'manzil', 7),
          tLineUnit(h, pg, cutLn + 1, pg, realB.lastAyahLine, 'sabqi', 0)
        ];
        const covAy = h.ctx.getMergedCoveredAyahRangesForUnits(splitUnits, pgStartCum, pgEndCum);
        assert.deepStrictEqual(covAy, [[pgStartCum, pgEndCum]], `Real Hal. ${pg} (${ref.s}:${ref.a}) hilang saat disatukan lintas Manzil/Sabqi`);

        const withPrefix = pg === 1 ? splitUnits : [tFullPages(h, 1, pg - 1, 'manzil', 7), ...splitUnits];
        const fAyah = h.ctx.deriveActiveFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: h.ctx.getDefaultTargetRange(), memorizedUnits: withPrefix });
        assert.ok(fAyah.sabaqCompleted || fAyah.currentPage > pg, `Real Hal. ${pg} tertahan di mode ayah setelah batas baris ${cutLn}`);
        splitLineTests += 1;
      }
    }

    // 2. Uji baris bersama (dua ayat berbagi satu baris fisik) pada halaman asli (mis. Hal. 582, 603, 604)
    for (let i = 0; i < ayahs.length - 1; i += 1) {
      const a1 = ayahs[i];
      const a2 = ayahs[i + 1];
      const e1 = h.ctx.findMushafAyahLine(pg, a1.s, a1.a, false);
      const s2 = h.ctx.findMushafAyahLine(pg, a2.s, a2.a, true);
      if (e1 !== null && s2 !== null && e1 === s2 && (pg === 582 || pg === 603 || pg === 604 || sharedLineTests < 12)) {
        const firstRef = ayahs[0];
        const lastRef = ayahs[ayahs.length - 1];
        const bStatic = h.ctx.getPageLineBounds(pg);
        const ayMan = tAyahUnit(h, firstRef.s, firstRef.a, a1.s, a1.a, 'manzil', 7);
        const aySab = tAyahUnit(h, a2.s, a2.a, lastRef.s, lastRef.a, 'sabqi', 0);
        const covLines = h.ctx.getMergedCoveredLineRangesForUnits([ayMan, aySab], pg, pg);
        assert.deepStrictEqual(covLines, [[
          h.ctx.toGlobalLineIndex(pg, bStatic.firstAyahLine),
          h.ctx.toGlobalLineIndex(pg, bStatic.totalLines)
        ]], `Real Hal. ${pg} kehilangan baris bersama ${e1} antara ${a1.s}:${a1.a} & ${a2.s}:${a2.a}`);
        const sharedGlobal = h.ctx.toGlobalLineIndex(pg, e1);
        assert.ok(covLines[0][0] <= sharedGlobal && sharedGlobal <= covLines[0][1]);

        const inserted = h.ctx.insertMemorizedUnit([ayMan], tLineUnit(h, pg, realB.firstAyahLine, pg, realB.lastAyahLine, 'sabqi', 0));
        const mergedAyAfter = h.ctx.getMergedCoveredAyahRangesForUnits(inserted, pgStartCum, pgEndCum);
        assert.deepStrictEqual(mergedAyAfter, [[pgStartCum, pgEndCum]], `Real Hal. ${pg} gagal konservasi ayah setelah insertMemorizedUnit campuran`);
        const manCov = h.ctx.getUnitCoveredAyahRanges(inserted.find((u) => u.status === 'manzil'), pgStartCum, pgEndCum);
        const sabUnits = inserted.filter((u) => u.status === 'sabqi');
        const sabCov = h.ctx.getMergedCoveredAyahRangesForUnits(sabUnits, pgStartCum, pgEndCum);
        manCov.forEach(([ms, me]) => sabCov.forEach(([ss, se]) => {
          assert.strictEqual(ms <= se && ss <= me, false, `Real Hal. ${pg} tumpang tindih Manzil/Sabqi di ${a1.s}:${a1.a}`);
        }));
        sharedLineTests += 1;
        break;
      }
    }

    // 3. Uji halaman 15 baris dengan baris pembuka > 1 atau celah header surah di tengah halaman (mis. Hal. 187, 582, 603, 604)
    if (pg > 2 && realB.firstAyahLine > 1 && ayahs.length >= 2) {
      const prevUnits = [
        tFullPages(h, 1, pg - 1, 'manzil', 7),
        tAyahUnit(h, ayahs[0].s, ayahs[0].a, ayahs[0].s, ayahs[0].a, 'sabqi', 0)
      ];
      const mergedL = h.ctx.getMergedCoveredLineRangesForUnits(prevUnits, 1, pg);
      assert.strictEqual(mergedL.length, 1, `Real Hal. ${pg} terputus antar halaman karena header baris 1..${realB.firstAyahLine - 1}`);
      headerContigTests += 1;
    }
    for (let ln = realB.firstAyahLine + 1; ln <= realB.lastAyahLine; ln += 1) {

      const prevAy = h.ctx.getMushafLineBoundaryAyah(pg, ln - 1, false);
      const curAy = h.ctx.getMushafLineBoundaryAyah(pg, ln, true);
      if (prevAy && curAy && curAy.s > prevAy.s) {
        const sAfterHeader = h.ctx.findMushafAyahLine(pg, curAy.s, curAy.a, true);
        const eBeforeHeader = h.ctx.findMushafAyahLine(pg, prevAy.s, prevAy.a, false);
        if (sAfterHeader !== null && eBeforeHeader !== null && sAfterHeader > eBeforeHeader + 1) {
          assert.strictEqual(h.ctx.areLinesContiguousOnPage(pg, eBeforeHeader, sAfterHeader), true);
          const u1 = tAyahUnit(h, ayahs[0].s, ayahs[0].a, prevAy.s, prevAy.a, 'manzil', 7);
          const u2 = tLineUnit(h, pg, sAfterHeader, pg, realB.lastAyahLine, 'manzil', 7);
          const proj = h.ctx.projectManzilFromMemorizedUnits([u1, u2], tCustomRange(h, pg, pg));
          assert.ok(proj.fullPages.includes(pg), `Real Hal. ${pg} gagal penuh melintasi judul surah+basmalah (${eBeforeHeader} -> ${sAfterHeader})`);
          headerContigTests += 1;
          break;
        }
      }

    }
  }
  assert.ok(splitLineTests > 0 && sharedLineTests > 0 && headerContigTests > 0);

  // Part B: Fixture adversarial deterministik (2:150 berbagi Baris 9 dengan 2:151, 78:1+78:2 berbagi Baris 3 Hal. 582, & celah header Hal. 603)
  const advPages = JSON.parse(buildSyntheticQuranMushafJson()).pages;
  const arabicDigits = (v) => String(v).replace(/\d/gu, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
  advPages[22] = [
    { n: 1, t: 'ayah', c: 0, w: [[2, 146, 'ك'], [2, 146, arabicDigits(146)]] },
    { n: 2, t: 'ayah', c: 0, w: [[2, 147, 'ك'], [2, 147, arabicDigits(147)]] },
    { n: 3, t: 'ayah', c: 0, w: [[2, 148, 'ك']] },
    { n: 4, t: 'ayah', c: 0, w: [[2, 148, arabicDigits(148)]] },
    { n: 5, t: 'ayah', c: 0, w: [[2, 149, 'ك']] },
    { n: 6, t: 'ayah', c: 0, w: [[2, 149, 'ك']] },
    { n: 7, t: 'ayah', c: 0, w: [[2, 149, arabicDigits(149)]] },
    { n: 8, t: 'ayah', c: 0, w: [[2, 150, 'وَمِنۡ']] },
    { n: 9, t: 'ayah', c: 0, w: [[2, 150, arabicDigits(150)], [2, 151, 'ك']] },
    { n: 10, t: 'ayah', c: 0, w: [[2, 151, arabicDigits(151)]] },
    { n: 11, t: 'ayah', c: 0, w: [[2, 152, 'ك']] },
    { n: 12, t: 'ayah', c: 0, w: [[2, 152, arabicDigits(152)]] },
    { n: 13, t: 'ayah', c: 0, w: [[2, 153, 'ك']] },
    { n: 14, t: 'ayah', c: 0, w: [[2, 153, 'ك']] },
    { n: 15, t: 'ayah', c: 0, w: [[2, 153, arabicDigits(153)]] }
  ];
  advPages[581] = [
    { n: 1, t: 'surah_name', c: 1, s: 78 },
    { n: 2, t: 'basmallah', c: 1, s: 78 },
    { n: 3, t: 'ayah', c: 0, w: [[78, 1, 'عَمَّ'], [78, 1, arabicDigits(1)], [78, 2, 'عَنِ'], [78, 2, arabicDigits(2)]] },
    { n: 4, t: 'ayah', c: 0, w: [[78, 3, 'ك'], [78, 3, arabicDigits(3)], [78, 4, 'ك']] },
    { n: 5, t: 'ayah', c: 0, w: [[78, 4, arabicDigits(4)], [78, 5, 'ك'], [78, 5, arabicDigits(5)]] },
    ...Array.from({ length: 10 }, (_, idx) => {
      const a = 6 + idx * 3;
      return { n: 6 + idx, t: 'ayah', c: 0, w: [[78, a, 'ك'], [78, Math.min(40, a + 2), arabicDigits(Math.min(40, a + 2))]] };
    })
  ];
  advPages[602] = [
    { n: 1, t: 'ayah', c: 0, w: [[109, 1, 'قُلۡ'], [109, 3, arabicDigits(3)]] },
    { n: 2, t: 'ayah', c: 0, w: [[109, 4, 'ك'], [109, 6, arabicDigits(6)]] },
    { n: 3, t: 'surah_name', c: 1, s: 110 },
    { n: 4, t: 'basmallah', c: 1, s: 110 },
    { n: 5, t: 'ayah', c: 0, w: [[110, 1, 'إِذَا'], [110, 3, arabicDigits(3)]] },
    { n: 6, t: 'surah_name', c: 1, s: 111 },
    { n: 7, t: 'basmallah', c: 1, s: 111 },
    ...Array.from({ length: 8 }, (_, idx) => {
      const a = Math.min(5, 1 + Math.floor(idx / 2));
      return { n: 8 + idx, t: 'ayah', c: 0, w: [[111, a, 'ك'], ...(idx % 2 === 1 ? [[111, a, arabicDigits(a)]] : [])] };
    })
  ];

  try {
    h.ctx.setMushafLineMapFromPagesForTest(advPages);

    // B1: 2:150 terbelah L8–L9 berbagi L9 dengan 2:151; L9–L11 berhenti di tengah 2:152 (->152), L9–L12 menuntaskan 2:152 (->153)
    const u23Base = [tFullPages(h, 1, 22, 'manzil', 7), tLineUnit(h, 23, 1, 23, 8, 'manzil', 7, 'half_page')];
    const u23With150 = h.ctx.insertMemorizedUnit(u23Base, tAyahUnit(h, 2, 150, 2, 150, 'sabqi', 1));
    const u23Partial152 = h.ctx.insertMemorizedUnit(u23With150, tLineUnit(h, 23, 9, 23, 11, 'sabqi', 0, 'quarter_page'));
    assert.strictEqual(
      h.ctx.deriveActiveFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: h.ctx.getDefaultTargetRange(), memorizedUnits: u23Partial152 }).startAyah,
      152
    );
    const u23 = h.ctx.insertMemorizedUnit(u23With150, tLineUnit(h, 23, 9, 23, 12, 'sabqi', 0, 'quarter_page'));
    const f23Ayah = h.ctx.deriveActiveFrontier({ hifzEnabled: true, sabaqMode: 'ayah', targetRange: h.ctx.getDefaultTargetRange(), memorizedUnits: u23 });
    assert.strictEqual(f23Ayah.startAyah, 153);
    // getSabqiSpans TIDAK boleh menggabungkan L1-L8 dengan 2:151 ketika 2:150 belum dihafal
    const spansWithGap = h.ctx.getSabqiSpans(
      [tLineUnit(h, 23, 1, 23, 8, 'sabqi', 1, 'half_page'), tAyahUnit(h, 2, 151, 2, 151, 'sabqi', 0)],
      h.ctx.getDefaultTargetRange()
    );
    assert.strictEqual(spansWithGap.length, 2);

    // B2: 78:1 + 78:2 berbagi L3 pada Hal. 582: insert line(582 L3..L6) setelah ayah(78:1) tanpa duplikasi & tanpa celah
    let u582 = [tFullPages(h, 1, 581, 'manzil', 7), tAyahUnit(h, 78, 1, 78, 1, 'manzil', 7)];
    u582 = h.ctx.insertMemorizedUnit(u582, tLineUnit(h, 582, 3, 582, 6, 'sabqi', 0, 'quarter_page'));
    const c582Start = h.ctx.getCumulativeAyahIndex(78, 1);
    const c582End = h.ctx.getCumulativeAyahIndex(78, 8);
    assert.deepStrictEqual(h.ctx.getMergedCoveredAyahRangesForUnits(u582, c582Start, c582End), [[c582Start, c582End]]);
    const raw582Man = u582.filter((u) => u.status === 'manzil').flatMap((u) => h.ctx.getUnitCoveredAyahRanges(u, c582Start, c582End));
    const raw582Sab = u582.filter((u) => u.status === 'sabqi').flatMap((u) => h.ctx.getUnitCoveredAyahRanges(u, c582Start, c582End));
    raw582Man.forEach(([ms, me]) => raw582Sab.forEach(([ss, se]) => assert.strictEqual(ms <= se && ss <= me, false)));
    assert.strictEqual(h.ctx.validateAndParseBundle(
      h.ctx.buildExportBundle({ ...h.getState(), memorizedUnits: u582 }, 10)
    ).ok, true);

    // B3: Hal. 603 celah header L3..L4 (surah 110 + basmalah) meluluskan halaman penuh & menggabung span Sabqi
    const u603Man = [tAyahUnit(h, 109, 1, 109, 6, 'manzil', 7), tLineUnit(h, 603, 5, 603, 15, 'manzil', 7)];
    const proj603 = h.ctx.projectManzilFromMemorizedUnits(u603Man, tCustomRange(h, 603, 603));
    assert.ok(proj603.fullPages.includes(603));
    assert.strictEqual(proj603.partials.length, 0);
    const sab603Spans = h.ctx.getSabqiSpans(
      [tAyahUnit(h, 109, 1, 109, 6, 'sabqi', 1), tLineUnit(h, 603, 5, 603, 15, 'sabqi', 0)],
      tCustomRange(h, 603, 603)
    );
    assert.strictEqual(sab603Spans.length, 1);
  } finally {
    h.ctx.setMushafLineMapFromPagesForTest(null);
  }
});

test('74. [REGRESI BUG-4 ROLLOVER reconcileGateLogged, TOGGLE_FREEZE, TRANSISI FASE 3<->4 & KURZOR PARSIAL] Penjagaan Mode Bacaan & Transisi Manzil', () => {
  // 1. reconcileGateLogged tidak boleh menyuntikkan kembali 'presleep_gate' ke Mode Bacaan setelah gerbang selesai lalu toggle mode
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T21:20:00+07:00' });
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.ok(h.getState().completedBlocksToday.includes('presleep_gate'));
  assert.strictEqual(h.getState().gateAdvancedDate, '2026-11-16');

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().hifzEnabled, false);
  assert.strictEqual(h.getState().gateResultToday, null);
  assert.strictEqual(h.getState().completedBlocksToday.includes('presleep_gate'), false);

  // TOGGLE_FREEZE langsung saat Mode Bacaan wajib ditolak
  h.engine.dispatch({ type: 'TOGGLE_FREEZE', targetState: true, now: h.now() });
  assert.strictEqual(h.getState().sabaqFrozen, false);

  // Kembali ke Mode Hafalan di hari yang sama -> gerbang tetap terkunci agar tidak double-advance
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().hifzEnabled, true);
  assert.strictEqual(h.getState().completedBlocksToday.includes('presleep_gate'), true);
  assert.strictEqual(h.getState().gateResultToday, 'passed');

  // 2. Transisi Fase 3 -> Fase 4 saat Manzil gagal di fajar namun Sabqi lulus melengkapi halaman ke-142 via auto-rollover
  h.setNow('2026-11-17T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-17',
    phaseDay: 1,
    priorJuzList: [],
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tFullPages(h, 1, 141, 'manzil', 7),
      tFullPages(h, 142, 142, 'sabqi', 6)
    ],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  h.setNow('2026-11-18T05:10:00+07:00');
  assert.strictEqual(h.getState().hifzPhase, 'high');
  assert.deepStrictEqual(h.getState().manzilCursor, { kind: 'juz', value: 1 });

  // 3. Transisi Fase high -> Fase low via UPDATE_PRIOR_JUZ dan Fase low dengan pool kosong + hanya halaman parsial
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-18',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    manzilCursor: { kind: 'juz', value: 5 },
    sabaqMode: 'one_page'
  });
  assert.strictEqual(h.getState().hifzPhase, 'high');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('manzilDropdownToggleBtn');
  h.click('priorJuzCheckbox_8');
  assert.strictEqual(h.getState().hifzPhase, 'low');
  assert.strictEqual(h.getState().manzilCursor.kind, 'page');
  assert.strictEqual(h.getState().manzilCursor.value, 1);

  h.click('priorJuzClearAllBtn');
  h.engine.setState({
    memorizedUnits: [tLineUnit(h, 1, 2, 1, 5, 'manzil', 7, 'half_page')],
    sabaqMode: 'half_page'
  });
  assert.strictEqual(h.getState().manzilCursor, null);
  const rxPartOnly = h.engine.getPrescription(h.now());
  assert.strictEqual(rxPartOnly.steps[0].hasManzilTarget, true);
  assert.strictEqual(rxPartOnly.steps[0].startText, 'Hal. 1 Baris 2');
  assert.strictEqual(rxPartOnly.steps[0].finishText, 'Hal. 1 Baris 5');
});

test('75. [DAFTAR MANZIL PER-SPAN & AKURASI JUZ/SURAH] Anti Cross-Gap Lintas Juz (Hal. 97+98 & 582–590), Merge Parsial Awal (Hal. 2,4,5,6 + 7–16), 3+ Juz/Halaman Bersama 293, serta Fase 3 & Fase 4', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  const stripJuz = (s) => String(s || '').replace(/^Juz\s+\d+\s*·\s*/i, '');

  // 1 & 2. Replikasi persis skenario dua screenshot:
  // Hal. 2 (B.3–6), Hal. 4 (B.1–8), Hal. 5 (B.1–8), Hal. 6 (B.5–15), Hal. 7–97 penuh, Hal. 98 (B.1–4), priorJuzList: [30]
  // -> 114 halaman penuh (91 + 23) = 12 hari siklus; Hari 1/12 = Hal. 7–16 + parsial 2, 4, 5, 6; Hari 10/12 = Hal. 97 & 582–590 + parsial 98.
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    lvPace: 10,
    lvMaghribEnabled: false,
    manzilCursor: { kind: 'page', value: 97 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 2, 3, 2, 6, 'manzil', 7, 'half_page'),
      tLineUnit(h, 4, 1, 4, 8, 'manzil', 7, 'half_page'),
      tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page'),
      tLineUnit(h, 6, 5, 6, 15, 'manzil', 7, 'half_page'),
      tFullPages(h, 7, 97, 'manzil', 7),
      tLineUnit(h, 98, 1, 98, 4, 'manzil', 7, 'quarter_page'),
      ...[99, 100, 101, 102, 103, 104, 105].map((p, i) => tFullPages(h, p, p, 'sabqi', 6 - i))
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  // Cek DAFTAR SABQI memakai struktur kartu bertumpuk yang sama persis tanpa mengubah teks
  h.click('btnShowSabqiList');
  const sabqiCards = h.el('hifzCorpusListBox').children;
  assert.strictEqual(sabqiCards.length, 7);
  const sabqiTop0 = sabqiCards[0].querySelectorAll('.hv-row-top span');
  assert.strictEqual(sabqiTop0[0].textContent, 'SABQI #1 · HARI 7/7');
  assert.strictEqual(sabqiTop0[1].textContent, 'JUZ 5 · HALAMAN 99');
  assert.strictEqual(sabqiCards[0].querySelectorAll('.hv-span-list .hv-span-row .hv-span-ayah')[0].textContent, 'Halaman 99');
  assert.ok(sabqiCards[6].classList.contains('is-current-hv'));
  const sabqiTop6 = sabqiCards[6].querySelectorAll('.hv-row-top span');
  assert.strictEqual(sabqiTop6[0].textContent, 'SABQI #7 · HARI 1/7 · TERBARU');
  assert.strictEqual(sabqiTop6[1].textContent, 'JUZ 6 · HALAMAN 105');
  assert.strictEqual(sabqiCards[6].querySelectorAll('.hv-span-list .hv-span-row .hv-span-ayah')[0].textContent, 'Halaman 105');

  h.click('btnShowManzilList');
  const cards = h.el('hifzCorpusListBox').children;
  assert.strictEqual(cards.length, 12);

  // Screenshot 2: Hari 1/12 — parsial Hal. 6 B.5–15 wajib bergabung dengan Hal. 7–16 menjadi Hal. 6 Baris 5 → Hal. 16 Baris 15
  const day1Card = cards[0];
  const day1Top = day1Card.querySelector('.hv-row-top').textContent;
  assert.ok(day1Top.includes('HARI 1/12 · JUZ 1'));
  assert.strictEqual(day1Top.includes('SIKLUS HARI'), false);
  assert.ok(day1Top.includes('HALAMAN 7–16 + PARSIAL 2 & 4–6 (10 HAL. + 4 PARSIAL)'));
  assert.strictEqual(day1Card.textContent.includes('+ halaman 2'), false);
  const day1Spans = day1Card.querySelectorAll('.hv-span-row');
  assert.strictEqual(day1Spans.length, 4);
  assert.strictEqual(day1Spans[0].querySelector('.hv-span-pages').textContent, 'Hal. 2 Baris 3 → Hal. 2 Baris 6');
  assert.strictEqual(day1Spans[1].querySelector('.hv-span-pages').textContent, 'Hal. 4 Baris 1 → Hal. 4 Baris 8');
  assert.strictEqual(day1Spans[2].querySelector('.hv-span-pages').textContent, 'Hal. 5 Baris 1 → Hal. 5 Baris 8');
  assert.strictEqual(day1Spans[3].querySelector('.hv-span-pages').textContent, 'Hal. 6 Baris 5 → Hal. 16 Baris 15');
  const b6Start = h.ctx.formatPageLineBoundary(6, 5, true);
  const b16End = h.ctx.formatPageLineBoundary(16, 15, false);
  assert.strictEqual(
    day1Spans[3].querySelector('.hv-span-ayah').textContent,
    `${stripJuz(b6Start.secondary)} → ${stripJuz(b16End.secondary)}`
  );

  // Screenshot 1: Hari 10/12 — dua rentang terpisah (Hal. 97–98 B.4 & Hal. 582–590) tanpa bug "An-Nisa' → Al-Buruj"
  const day10Card = cards[9];
  assert.ok(day10Card.classList.contains('is-current-hv'));
  const day10Top = day10Card.querySelector('.hv-row-top').textContent;
  assert.ok(day10Top.includes('HARI 10/12 · JUZ 5 & 30 · HARI INI'));
  assert.strictEqual(day10Top.includes('SIKLUS HARI'), false);
  assert.ok(day10Top.includes('HALAMAN 97 & 582–590 + PARSIAL 98 (10 HAL. + 1 PARSIAL)'));
  assert.strictEqual(day10Card.textContent.includes("An-Nisa' → Al-Buruj"), false);
  assert.strictEqual(day10Card.textContent.includes('+ halaman 98'), false);
  const day10Spans = day10Card.querySelectorAll('.hv-span-row');
  assert.strictEqual(day10Spans.length, 2);
  assert.strictEqual(day10Spans[0].querySelector('.hv-span-pages').textContent, 'Hal. 97 Baris 1 → Hal. 98 Baris 4');
  assert.ok(day10Spans[0].querySelector('.hv-span-ayah').textContent.startsWith('Juz 5 · An-Nisa\' '));
  assert.strictEqual(day10Spans[0].querySelector('.hv-span-ayah').textContent.includes('Al-Buruj'), false);
  assert.strictEqual(day10Spans[1].querySelector('.hv-span-pages').textContent, 'Hal. 582 Baris 1 → Hal. 590 Baris 15');
  assert.strictEqual(day10Spans[1].querySelector('.hv-span-ayah').textContent, "Juz 30 · An-Naba' 1 → Al-Buruj 22");

  // 3a. 3+ Juz berbeda dalam 1 hari siklus (Juz 1, Juz 2, dan Juz 30 -> "JUZ 1, 2 & 30")
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    lvPace: 10,
    manzilCursor: { kind: 'page', value: 17 },
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 17, 30),
    memorizedUnits: [
      tFullPages(h, 17, 22, 'manzil', 7),
      tFullPages(h, 23, 23, 'sabqi', 0)
    ]
  });
  h.engine.syncSettingsDrawerUI();
  const multiJuzCard = h.el('hifzCorpusListBox').children[0];
  assert.ok(multiJuzCard.querySelector('.hv-row-top').textContent.includes('HARI 1/3 · JUZ 1, 2 & 30 · HARI INI'));
  const multiJuzSpans = multiJuzCard.querySelectorAll('.hv-span-row');
  assert.strictEqual(multiJuzSpans.length, 2);
  assert.strictEqual(multiJuzSpans[0].querySelector('.hv-span-pages').textContent, 'Hal. 17 Baris 1 → Hal. 22 Baris 15');
  assert.ok(multiJuzSpans[0].querySelector('.hv-span-ayah').textContent.includes('Juz 1 · '));
  assert.ok(multiJuzSpans[0].querySelector('.hv-span-ayah').textContent.includes('→ Juz 2 · '));
  assert.strictEqual(multiJuzSpans[1].querySelector('.hv-span-pages').textContent, 'Hal. 582 Baris 1 → Hal. 585 Baris 15');
  assert.ok(multiJuzSpans[1].querySelector('.hv-span-ayah').textContent.startsWith('Juz 30 · '));

  // 3b. Akurasi surah pada halaman bersama (Hal. 293 dimulai dari Al-Isra' sebelum Al-Kahf, Hal. 604 Al-Ikhlas → An-Nas)
  if (typeof h.ctx.getSurahRangeForPages === 'function') {
    assert.strictEqual(h.ctx.getSurahRangeForPages(293, 293), "Al-Isra' → Al-Kahf");
    assert.strictEqual(h.ctx.getSurahRangeForPages(293, 301), "Al-Isra' → Al-Kahf");
    assert.strictEqual(h.ctx.getSurahRangeForPages(604, 604), 'Al-Ikhlas → An-Nas');
  }
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    lvPace: 10,
    manzilCursor: { kind: 'page', value: 293 },
    sabaqMode: 'one_page',
    targetRange: tCustomRange(h, 293, 304),
    memorizedUnits: [
      tFullPages(h, 293, 301, 'manzil', 7),
      tFullPages(h, 302, 302, 'sabqi', 0)
    ]
  });
  h.engine.syncSettingsDrawerUI();
  const sharedCard = h.el('hifzCorpusListBox').children[0];
  const sharedSpan = sharedCard.querySelectorAll('.hv-span-row')[0];
  assert.strictEqual(sharedSpan.querySelector('.hv-span-pages').textContent, 'Hal. 293 Baris 1 → Hal. 301 Baris 15');
  assert.ok(sharedSpan.querySelector('.hv-span-ayah').textContent.startsWith("Al-Isra' "));
  assert.ok(sharedSpan.querySelector('.hv-span-ayah').textContent.endsWith('→ Al-Kahf 74'));

  // 4. Fase 4 (> 7 Juz): tampilan DAFTAR MANZIL per-span & tanpa panah lintas celah pada Juz parsial
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8, 9],
    HighVolumeJuzPerDay: 1,
    manzilCursor: { kind: 'juz', value: 1 },
    sabaqMode: 'one_page',
    memorizedUnits: [
      tLineUnit(h, 2, 3, 2, 6, 'manzil', 7, 'half_page'),
      tLineUnit(h, 4, 1, 4, 8, 'manzil', 7, 'half_page'),
      tLineUnit(h, 5, 1, 5, 8, 'manzil', 7, 'half_page'),
      tLineUnit(h, 6, 5, 6, 15, 'manzil', 7, 'half_page'),
      tFullPages(h, 7, 16, 'manzil', 7),
      tFullPages(h, 18, 21, 'manzil', 7)
    ]
  });
  h.engine.syncSettingsDrawerUI();
  const hvCards = h.el('hifzCorpusListBox').children;
  assert.strictEqual(hvCards.length, 9);

  // Juz 1 parsial (celah di Hal. 17 + parsial awal bergabung Hal. 6 B.5–15 + Hal. 7–16)
  const j1Card = hvCards[0];
  assert.ok(j1Card.classList.contains('is-current-hv'));
  const j1Top = j1Card.querySelector('.hv-row-top').textContent;
  assert.ok(j1Top.includes('JUZ 1 · PARSIAL · HARI INI'));
  assert.ok(j1Top.includes('HALAMAN 7–16 & 18–21 + PARSIAL 2 & 4–6 (14 HAL. + 4 PARSIAL)'));
  assert.strictEqual(j1Card.textContent.includes('Al-Fatihah 1:1'), false);
  const j1Spans = j1Card.querySelectorAll('.hv-span-row');
  assert.strictEqual(j1Spans.length, 5);
  assert.strictEqual(j1Spans[0].querySelector('.hv-span-pages').textContent, 'Hal. 2 Baris 3 → Hal. 2 Baris 6');
  assert.strictEqual(j1Spans[1].querySelector('.hv-span-pages').textContent, 'Hal. 4 Baris 1 → Hal. 4 Baris 8');
  assert.strictEqual(j1Spans[2].querySelector('.hv-span-pages').textContent, 'Hal. 5 Baris 1 → Hal. 5 Baris 8');
  assert.strictEqual(j1Spans[3].querySelector('.hv-span-pages').textContent, 'Hal. 6 Baris 5 → Hal. 16 Baris 15');
  assert.strictEqual(j1Spans[4].querySelector('.hv-span-pages').textContent, 'Hal. 18 Baris 1 → Hal. 21 Baris 15');
  assert.strictEqual(j1Spans[4].querySelector('.hv-span-ayah').textContent, 'Al-Baqarah 113 → Al-Baqarah 141');

  // Juz 2 lengkap
  const j2Card = hvCards[1];
  assert.ok(j2Card.querySelector('.hv-row-top').textContent.includes('JUZ 2'));
  assert.ok(j2Card.querySelector('.hv-row-top').textContent.includes('HALAMAN 22–41 (20 HALAMAN)'));
  const j2Spans = j2Card.querySelectorAll('.hv-span-row');
  assert.strictEqual(j2Spans.length, 1);
  assert.strictEqual(j2Spans[0].querySelector('.hv-span-pages').textContent, 'Hal. 22 Baris 1 → Hal. 41 Baris 15');
  assert.strictEqual(j2Spans[0].querySelector('.hv-span-ayah').textContent, 'Al-Baqarah 2:142 → Al-Baqarah 2:252');

  // Verifikasi getHighVolumeDailyRange tidak menarik panah lintas celah pada ayahRange
  const rxHvP4 = h.engine.getPrescription(h.now());
  assert.strictEqual(rxHvP4.hvRange.ayahRange.includes('Al-Fatihah 1:1'), false);
  assert.ok(rxHvP4.hvRange.ayahRange.includes('halaman 2 · Baris 3–6'));
  assert.ok(rxHvP4.hvRange.ayahRange.includes('Al-Baqarah 2:38 → Al-Baqarah 2:105'));
  assert.ok(rxHvP4.hvRange.ayahRange.includes('Al-Baqarah 2:113 → Al-Baqarah 2:141'));

  // Fase 4 dengan halaman bersama 293 pada Juz 15 parsial
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    manzilCursor: { kind: 'juz', value: 15 },
    sabaqMode: 'one_page',
    memorizedUnits: [tFullPages(h, 293, 301, 'manzil', 7)]
  });
  h.engine.syncSettingsDrawerUI();
  const hvSharedRoster = h.ctx.getHighVolumeMemorizedJuzList([293, 294, 295, 296, 297, 298, 299, 300, 301], null, [1, 2, 3, 4, 5, 6, 7, 8]);
  const j15Roster = hvSharedRoster.find((j) => j.juz === 15);
  assert.strictEqual(j15Roster.start, "Al-Isra' 17:105");
  assert.strictEqual(j15Roster.end, "Al-Kahf 18:74");
  const j15Card = h.el('hifzCorpusListBox').children[8];
  assert.ok(j15Card.querySelector('.hv-row-top').textContent.includes('JUZ 15 · PARSIAL · HARI INI'));
  assert.ok(j15Card.querySelector('.hv-span-ayah').textContent.startsWith("Al-Isra' "));
  assert.ok(j15Card.querySelector('.hv-span-ayah').textContent.endsWith('→ Al-Kahf 74'));
});

test('76. [HEADER PENGATURAN & BUKU PANDUAN] Desain Ulang Header, Tombol ?, Ketiadaan ? di Pembaca Qur\'an, 4 Buku Kontekstual, Bab Akordeon, Escape/Backdrop & Audit Bebas Jargon', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });

  // 1. Pastikan tidak ada tombol '?' di dalam #quranReader (HTML maupun DOM)
  const quranReaderHtmlMatch = htmlSource.match(/<section id="quranReader"[\s\S]*?<\/section>/);
  assert.ok(quranReaderHtmlMatch);
  assert.strictEqual(quranReaderHtmlMatch[0].includes('?'), false);
  assert.strictEqual(quranReaderHtmlMatch[0].includes('openHelpManualBtn'), false);
  const quranButtons = h.el('quranReader').querySelectorAll('button');
  assert.strictEqual(quranButtons.some((b) => b.textContent.includes('?')), false);
  assert.strictEqual(h.el('quranReader').querySelectorAll('#openHelpManualBtn, .help-circle-btn').length, 0);

  // 2. Pastikan CSS .modal-header dan .shell-header selaras serta aturan judul 1-baris hijau berlaku
  const shellHeaderCss = htmlSource.match(/\.shell-header\s*\{[\s\S]*?\}/);
  const modalHeaderCssBlocks = htmlSource.match(/(?:^|\n)\s*\.modal-header\s*\{[\s\S]*?\}/g) || [];
  assert.ok(shellHeaderCss && /padding:\s*0\.4rem\s+0\s+0\.85rem/i.test(shellHeaderCss[0]));
  assert.ok(modalHeaderCssBlocks.length >= 2);
  assert.ok(/padding:\s*0\.4rem\s+0\s+0\.85rem/i.test(modalHeaderCssBlocks[modalHeaderCssBlocks.length - 1]));
  const modalTitleCss = htmlSource.match(/(?:^|\n)\s*\.modal-title\s*\{[\s\S]*?\}/);
  assert.ok(modalTitleCss && /color:\s*var\(--accent-text\)/i.test(modalTitleCss[0]) && /white-space:\s*nowrap/i.test(modalTitleCss[0]));
  assert.strictEqual(h.document.querySelectorAll('.cat-section-kicker').length, 0);

  // 3. Pemetaan pembukaan Buku Panduan dari keempat tab Pengaturan + scroll horizontal tab panduan + penutupan via ✕, backdrop, dan Escape
  const helpTabsCss = htmlSource.match(/(?:^|\n)\s*\.help-book-tabs\s*\{[\s\S]*?\}/);
  assert.ok(helpTabsCss && /overflow-x:\s*auto/i.test(helpTabsCss[0]) && /display:\s*flex/i.test(helpTabsCss[0]));
  assert.ok(/\.help-book-tabs:not\(\.ibadah-main-tabs\)\s*>\s*\.help-book-tab\s*\{[^}]*flex:\s*0\s+0\s+calc\(/i.test(htmlSource));

  const tabExpectations = [
    ['schedule', 'Jadwal Harian', 'jadwal', 'backdrop'],
    ['hifz', 'Pengaturan Hafalan', 'hafalan', 'close'],
    ['prayer', 'Ibadah', 'ibadah', 'escape'],
    ['system', 'Sistem & Tampilan', 'cadangan', 'close']
  ];

  for (const [tab, expectedHeaderTitle, expectedBook, dismissMode] of tabExpectations) {
    h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === tab);
    assert.strictEqual(h.el('settingsModalTitle').textContent, expectedHeaderTitle);
    assert.strictEqual(h.el('openHelpManualBtn').closest('.modal-header') !== null, true);

    h.click('openHelpManualBtn');
    assert.strictEqual(h.el('helpManualOverlay').classList.contains('hidden'), false);
    assert.strictEqual(h.el('openHelpManualBtn').getAttribute('aria-expanded'), 'true');

    const tabs = h.el('helpBookTabs').querySelectorAll('.help-book-tab');
    assert.strictEqual(tabs.length, 5);
    const activeTabs = tabs.filter((t) => t.classList.contains('is-active'));
    assert.strictEqual(activeTabs.length, 1);
    assert.strictEqual(activeTabs[0].dataset.helpBook, expectedBook);
    assert.strictEqual(activeTabs[0].getAttribute('aria-selected'), 'true');

    if (dismissMode === 'close') {
      h.click('closeHelpManualBtn');
    } else if (dismissMode === 'backdrop') {
      h.el('helpManualModal').click();
      assert.strictEqual(h.el('helpManualOverlay').classList.contains('hidden'), false);
      h.el('helpManualOverlay').click();
    } else {
      h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);
    }
    assert.strictEqual(h.el('helpManualOverlay').classList.contains('hidden'), true);
    assert.strictEqual(h.el('openHelpManualBtn').getAttribute('aria-expanded'), 'false');
  }

  // 4. Prioritas Escape & penutupan popover lain saat membuka Panduan
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('manzilDropdownToggleBtn');
  h.click('priorJuzDropdownBtn');
  assert.strictEqual(h.el('priorJuzPopover').classList.contains('hidden'), false);
  h.click('openHelpManualBtn');
  assert.strictEqual(h.el('priorJuzPopover').classList.contains('hidden'), true);
  assert.strictEqual(h.el('helpManualOverlay').classList.contains('hidden'), false);

  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('helpManualOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);

  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);

  // 5. Verifikasi semua 5 Buku, jumlah bab, akordeon (Bab 1 terbuka otomatis saat ganti buku), dan audit anti-jargon
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('openHelpManualBtn');

  const expectedChapterCounts = {
    hafalan: 8,
    jadwal: 5,
    quran: 4,
    cadangan: 2,
    ibadah: 4
  };
  const forbiddenWordsRe = /\b(JSON|schema|state|localStorage|IndexedDB|DOM|timerKey|reducer|cursor|interval|payload|parse|string|array|fallback|snapshot|sync|WebView|overlay|token|hifzEnabled|manzilCursor|gatePassBtn|primary_hifz|after_block|skip_if_busy|startGated|sabqiPasses|quarter_page|lastTargetPage|undoStack)\b/i;
  const skippedTopicsRe = /(Tes Suara Alarm|Tampil di Layar Kunci|Metode Hisab|Koordinat Manual|Ikuti perangkat|Setelan Notifikasi)/i;
  const allManualText = [];

  for (const [bookId, expCount] of Object.entries(expectedChapterCounts)) {
    const tabBtn = h.el('helpBookTabs').querySelector(`.help-book-tab[data-help-book="${bookId}"]`);
    h.el('helpManualScroll').scrollTop = 180;
    tabBtn.click();
    assert.strictEqual(h.el('helpManualScroll').scrollTop, 0);

    const cards = h.el('helpChaptersList').querySelectorAll('.help-chapter-card');
    assert.strictEqual(cards.length, expCount, `Jumlah bab salah pada buku ${bookId}`);

    cards.forEach((card, idx) => {
      const trig = card.querySelector('.help-chapter-trigger');
      const body = card.querySelector('.help-chapter-body');
      const title = card.querySelector('.help-chapter-title').textContent.trim();
      const sub = card.querySelector('.help-chapter-sub').textContent.trim();

      assert.ok(title.length > 5 && sub.length > 5);
      assert.strictEqual(/^bab\s+\d+/i.test(title), false, `Judul tidak boleh memakai prefiks Bab X: ${title}`);
      assert.strictEqual(trig.getAttribute('aria-expanded'), idx === 0 ? 'true' : 'false');
      assert.strictEqual(body.classList.contains('hidden'), idx !== 0);

      const fullCardText = `${title} ${sub} ${body.textContent}`;
      assert.strictEqual(forbiddenWordsRe.test(fullCardText), false, `Istilah teknis ditemukan di ${bookId}: ${fullCardText.match(forbiddenWordsRe)}`);
      assert.strictEqual(skippedTopicsRe.test(fullCardText), false, `Topik yang dilarang ditemukan di ${bookId}: ${fullCardText.match(skippedTopicsRe)}`);
      allManualText.push(fullCardText);
    });

    if (cards.length > 1) {
      const trig0 = cards[0].querySelector('.help-chapter-trigger');
      const body0 = cards[0].querySelector('.help-chapter-body');
      const trig1 = cards[1].querySelector('.help-chapter-trigger');
      const body1 = cards[1].querySelector('.help-chapter-body');

      trig1.click();
      assert.strictEqual(trig1.getAttribute('aria-expanded'), 'true');
      assert.strictEqual(body1.classList.contains('hidden'), false);

      trig0.click();
      assert.strictEqual(trig0.getAttribute('aria-expanded'), 'false');
      assert.strictEqual(body0.classList.contains('hidden'), true);

      trig1.click();
      assert.strictEqual(trig1.getAttribute('aria-expanded'), 'false');
      assert.strictEqual(body1.classList.contains('hidden'), true);
    }
  }

  // Kembali ke buku Hafalan -> Bab 1 otomatis terbuka kembali dan Bab 2 tertutup
  h.el('helpBookTabs').querySelector('.help-book-tab[data-help-book="hafalan"]').click();
  const hafalanCards = h.el('helpChaptersList').querySelectorAll('.help-chapter-card');
  assert.strictEqual(hafalanCards[0].querySelector('.help-chapter-body').classList.contains('hidden'), false);
  assert.strictEqual(hafalanCards[1].querySelector('.help-chapter-body').classList.contains('hidden'), true);

  const combinedText = allManualText.join('\n');
  for (const requiredPhrase of [
    'Sabaq', 'Sabqi', 'Manzil', '90 menit', '141 halaman',
    'Waktu Evaluasi', 'Waktu Tidur', 'Kanan', 'Kiri',
    'Disorot', 'Tidak disorot', 'Loncat kepada target', 'file cadangan'
  ]) {
    assert.ok(combinedText.includes(requiredPhrase), `Frasa wajib "${requiredPhrase}" tidak ditemukan di buku panduan`);
  }

  // 5b. Pastikan Bab 4 Al-Qur'an (Mode Uji Hafalan) hadir dalam bahasa Indonesia & bebas istilah teknis
  h.el('helpBookTabs').querySelector('.help-book-tab[data-help-book="quran"]').click();
  const idQuranCards = h.el('helpChaptersList').querySelectorAll('.help-chapter-card');
  assert.strictEqual(idQuranCards.length, 4);
  assert.ok(idQuranCards[3].querySelector('.help-chapter-title').textContent.includes('Mode Uji Hafalan'));
  h.click('closeHelpManualBtn');

  // 5c. Verifikasi Panduan Aplikasi dalam bahasa Inggris ("en"): judul, 4 tab, jumlah bab, anti-jargon & bebas kata Indonesia
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.pickCustomSelect('languageSelect', 'en');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('openHelpManualBtn');
  assert.strictEqual(h.document.getElementById('helpManualHeading').textContent, 'App Guide');

  const enTabs = h.el('helpBookTabs').querySelectorAll('.help-book-tab');
  assert.deepStrictEqual(enTabs.map((b) => b.textContent), ['Hifz', 'Schedule', "Qur'an", 'Backup', 'Worship']);

  const skippedEnTopicsRe = /(Test Alarm Sound|Show on Lock Screen|Calculation Method|Manual Coordinates|Follow device|Notification Settings)/i;
  const leakedManualIdRe = /\b(Panduan|Hafalan|Jadwal|Cadangan|Subuh|Dzuhur|Ashar|Isya|Halaman|Hal\.|Baris|Putaran|Menit|Hari|Minggu|Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Mulai|Selesai|Aktif|Berikutnya|Terkunci|Bergeser|Besok|Rentang|Ulangi|Tetap|Geser|Lewati|Batal|Hapus|Ubah|Simpan|Atur|Nonaktif|Tahan|Tambah|Pengaturan|Waktu|Evaluasi|Tidur|Pratinjau|Kanan|Kiri|Disorot|Tidak disorot|Loncat|Lompat|Buka|Kembali|Coba|Gagal|Kosong|Belum|Sudah|Dilewati|Sibuk|Dipangkas|Bentrok|Melebihi|Unduh|Unggah|Setelan|Notifikasi|Layar|Kunci|Tersimpan|Otomatis|Bagian|Atas|Bawah|Semua|Terbaru|Pilihan|Cakupan|Mode Bacaan|Mode Hafalan|Batalkan|Ayat)\b/i;
  const allEnManualText = [];

  for (const [bookId, expCount] of Object.entries(expectedChapterCounts)) {
    const tabBtn = h.el('helpBookTabs').querySelector(`.help-book-tab[data-help-book="${bookId}"]`);
    tabBtn.click();
    const cards = h.el('helpChaptersList').querySelectorAll('.help-chapter-card');
    assert.strictEqual(cards.length, expCount, `Jumlah bab EN salah pada buku ${bookId}`);

    cards.forEach((card, idx) => {
      const trig = card.querySelector('.help-chapter-trigger');
      const body = card.querySelector('.help-chapter-body');
      const title = card.querySelector('.help-chapter-title').textContent.trim();
      const sub = card.querySelector('.help-chapter-sub').textContent.trim();

      assert.ok(title.length > 5 && sub.length > 5);
      assert.strictEqual(trig.getAttribute('aria-expanded'), idx === 0 ? 'true' : 'false');
      assert.strictEqual(body.classList.contains('hidden'), idx !== 0);

      const fullCardText = `${title} ${sub} ${body.textContent}`;
      assert.strictEqual(forbiddenWordsRe.test(fullCardText), false, `Istilah teknis ditemukan di EN ${bookId}: ${fullCardText.match(forbiddenWordsRe)}`);
      assert.strictEqual(skippedEnTopicsRe.test(fullCardText), false, `Topik terlarang ditemukan di EN ${bookId}: ${fullCardText.match(skippedEnTopicsRe)}`);
      const idLeak = fullCardText.match(leakedManualIdRe);
      assert.strictEqual(idLeak, null, `Kata Indonesia ditemukan di EN ${bookId}: "${idLeak && idLeak[0]}" dalam "${fullCardText}"`);
      allEnManualText.push(fullCardText);
    });
  }

  const combinedEnText = allEnManualText.join('\n');
  for (const reqEn of [
    'What Are Sabaq, Sabqi, and Manzil?',
    '90-minute', '141 pages',
    'START MANZIL >', 'DONE MANZIL >', 'RESET',
    'Evaluation Time', 'Bedtime', 'Right', 'Left',
    'Highlighted', 'Not highlighted', 'Jump to target',
    'Memorization Test Mode', 'Capsule', 'Blank',
    'Worship', 'Rawatib Sunnah', 'Congregation', 'Not Recorded',
    'backup file'
  ]) {
    assert.ok(combinedEnText.includes(reqEn), `Frasa wajib EN "${reqEn}" tidak ditemukan di buku panduan`);
  }

  // 6. Penutupan pengaturan via bottom nav (home) juga memastikan #helpManualOverlay tertutup
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('helpManualOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);
});

test('77. [PENGATURAN LANJUTAN: WAKTU EVALUASI & TIDUR] Clamping 18:00..23:40 & 19:00..23:59, Jarak >=15m, Penolakan JSON, Langit-Langit Jadwal, Progress Bar Tidur, Rollover & Backup', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });

  // 1. Akordeon Pengaturan Lanjutan terlipat secara default di tab Sistem dengan kontrol awal terkunci otomatis
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(h.el('advancedSettingsBody').classList.contains('hidden'), true);
  assert.strictEqual(h.el('advancedSettingsToggleBtn').getAttribute('aria-expanded'), 'false');
  h.click('advancedSettingsToggleBtn');
  assert.strictEqual(h.el('advancedSettingsBody').classList.contains('hidden'), false);
  assert.strictEqual(h.el('advancedSettingsToggleBtn').getAttribute('aria-expanded'), 'true');
  assert.strictEqual(h.el('inpAdvEvalStart').value, '21:15');
  assert.strictEqual(h.el('inpAdvSleepStart').value, '22:00');
  assert.strictEqual(h.el('inpAdvManzilMins').disabled, true);
  assert.strictEqual(h.el('inpAdvSabqiMins').disabled, true);
  assert.strictEqual(h.el('inpAdvSabaqMins').disabled, true);
  assert.strictEqual(h.el('inpAdvHifzWindowMins').disabled, true);

  // 2. Uji clamping batas min/maks & aturan jarak minimal 15 menit (eval <= sleep - 15m)
  h.setInput('inpAdvEvalStart', '17:00');
  assert.strictEqual(h.getState().evalStartTime, '18:00');
  assert.strictEqual(h.el('inpAdvEvalStart').value, '18:00');

  h.setInput('inpAdvSleepStart', '18:30');
  assert.strictEqual(h.getState().sleepStartTime, '19:00');
  assert.strictEqual(h.el('inpAdvSleepStart').value, '19:00');

  h.setInput('inpAdvEvalStart', '23:50');
  assert.strictEqual(h.getState().evalStartTime, '18:45');
  assert.strictEqual(h.el('inpAdvEvalStart').value, '18:45');

  h.setInput('inpAdvSleepStart', '23:59');
  h.setInput('inpAdvEvalStart', '23:50');
  assert.strictEqual(h.getState().sleepStartTime, '23:59');
  assert.strictEqual(h.getState().evalStartTime, '23:40');

  h.setInput('inpAdvSleepStart', '20:00');
  assert.strictEqual(h.getState().sleepStartTime, '20:00');
  assert.strictEqual(h.getState().evalStartTime, '19:45');

  // 3. Uji commitPendingSettingsInputs saat mengetik tanpa blur lalu berpindah tab/menutup Pengaturan
  h.el('inpAdvSleepStart').focus();
  h.el('inpAdvSleepStart').value = '23:30';
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.getState().sleepStartTime, '23:30');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.setInput('inpAdvEvalStart', '20:30');
  assert.strictEqual(h.getState().evalStartTime, '20:30');

  // 4. Verifikasi langit-langit jadwal, blok Evaluasi dinamis, defer past evalStartTime, countdown tidur & progress bar
  h.engine.setState({
    completedBlocksToday: ['primary_hifz'],
    customRoutines: [
      { id: 'flex_late', title: 'Belajar Malam', anchor: { type: 'fixed', time: '20:15' }, windowMins: 40, durationMins: 40, isFlexible: false, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
    ]
  });
  const schedCustom = h.engine.getSchedule(new Date('2026-11-16T08:00:00+07:00'));
  const gateBlk = schedCustom.blocks.find((b) => b.id === 'presleep_gate');
  const sleepBlk = schedCustom.blocks.find((b) => b.id === 'sleep_block');
  assert.strictEqual(gateBlk.start, '20:30');
  assert.strictEqual(gateBlk.end, '23:30');
  assert.strictEqual(gateBlk.windowMins, 180);
  assert.strictEqual(sleepBlk.start, '23:30');
  assert.strictEqual(sleepBlk.windowMins, 300);
  assert.strictEqual(schedCustom.deferredBlocks.some((d) => d.id === 'flex_late'), true);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.ok(h.el('vizLoadBreakdown').textContent.includes('JEDA 8:30 PM'));
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  h.setNow('2026-11-16T20:29:00+07:00');
  const selUp = h.engine.getSelection(h.now());
  assert.strictEqual(selUp.block.id, 'presleep_gate');
  assert.strictEqual(selUp.status, 'UPCOMING');

  h.setNow('2026-11-16T20:30:00+07:00');
  const selGate = h.engine.getSelection(h.now());
  assert.strictEqual(selGate.block.id, 'presleep_gate');
  assert.strictEqual(selGate.status, 'ACTIVE');
  assert.strictEqual(selGate.targetSecs, 180 * 60);

  h.setNow('2026-11-16T23:30:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'sleep_block');
  assert.strictEqual(h.engine.getSelection(h.now()).targetSecs, 5 * 3600);
  assert.strictEqual(h.el('stateLabel').textContent, 'TERKUNCI · 11:30 PM → 4:30 AM');
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(0.0000)');

  h.setNow('2026-11-17T02:00:00+07:00');
  assert.strictEqual(h.getState().gateResultToday, 'unlogged_prev');
  assert.strictEqual(h.el('stepBarFill').style.transform, 'scaleX(0.5000)');

  // 5. Mode Bacaan menggunakan sleepStartTime sebagai langit-langit jadwal
  h.setNow('2026-11-17T08:00:00+07:00');
  h.engine.setState({
    hifzEnabled: false,
    evalStartTime: '20:30',
    sleepStartTime: '23:30',
    customRoutines: [
      { id: 'late_read_skip', title: 'Baca Malam Lewat', anchor: { type: 'fixed', time: '23:20' }, windowMins: 30, durationMins: 30, isFlexible: false, conflictPolicy: 'skip_if_busy', daysOfWeek: [2], enabled: true }
    ]
  });
  const readSched = h.engine.getSchedule(h.now());
  assert.strictEqual(readSched.skippedBlocks[0].reason, 'Melewati Waktu Tidur 11:30 PM');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.ok(h.el('vizLoadBreakdown').textContent.includes('JEDA TIDUR 11:30 PM'));
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 6. Penolakan upload JSON bila rentang waktu salah atau eval > sleep - 15m, serta round-trip backup valid
  const invalidAdvBundles = [
    { schemaVersion: 10, advancedSettings: { evalStartTime: '17:59', sleepStartTime: '22:00' } },
    { schemaVersion: 10, advancedSettings: { evalStartTime: '23:41', sleepStartTime: '23:59' } },
    { schemaVersion: 10, advancedSettings: { evalStartTime: '18:00', sleepStartTime: '18:59' } },
    { schemaVersion: 10, advancedSettings: { evalStartTime: '21:50', sleepStartTime: '22:00' } },
    { schemaVersion: 10, advancedSettings: { unknownKey: true } },
    { schemaVersion: 10, advancedSettings: { manzilMins: 0 } },
    { schemaVersion: 10, advancedSettings: { hifzWindowMins: 4 } }
  ];
  const fi = h.el('importScheduleFileInput');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  for (const bad of invalidAdvBundles) {
    assert.strictEqual(h.ctx.validateAndParseBundle(bad).ok, false);
    fi.files = [{ _text: JSON.stringify(bad) }];
    fi.dispatchEvent({ type: 'change', target: fi });
    assert.ok(h.el('drawerFeedback').textContent.startsWith('UPLOAD GAGAL:'));
  }

  h.click('exportScheduleBtn');
  const exported = h.getLastExportedText();
  const h2 = createHifzHarness({ fixedNowIso: '2026-11-17T08:00:00+07:00' });
  const fi2 = h2.el('importScheduleFileInput');
  fi2.files = [{ _text: exported }];
  fi2.dispatchEvent({ type: 'change', target: fi2 });
  assert.strictEqual(h2.getState().evalStartTime, '20:30');
  assert.strictEqual(h2.getState().sleepStartTime, '23:30');
});

test('78. [PENGATURAN LANJUTAN: DURASI FAJAR, RENTANG TOTAL, BACAAN & LIVE TIMER] Mode Otomatis/Manual, Redistribusi Proporsional, Reset Bawaan & Round-Trip', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });

  // 1. Pertahankan pembagian baku 45/45 & 55/35 saat default otomatis aktif
  assert.deepStrictEqual(h.ctx.getDawnHifzStepDurations(h.getState(), 'low', false, true), { manzilMins: 45, sabqiMins: 45, sabaqMins: 0, windowMins: 90, baseSabaqMins: 30 });
  assert.deepStrictEqual(h.ctx.getDawnHifzStepDurations(h.getState(), 'high', false, true), { manzilMins: 55, sabqiMins: 35, sabaqMins: 0, windowMins: 90, baseSabaqMins: 25 });
  assert.deepStrictEqual(h.ctx.getDawnHifzStepDurations(h.getState(), 'high', true, true), { manzilMins: 45, sabqiMins: 45, sabaqMins: 0, windowMins: 90, baseSabaqMins: 30 });

  // 2. Matikan autoSubstepDurations -> set 40/20/15 dengan hifzWindowAuto = true (total 75m)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.click('advancedSettingsToggleBtn');
  h.click('toggleAdvAutoSubstepsBtn');
  assert.strictEqual(h.el('inpAdvManzilMins').disabled, false);
  assert.strictEqual(h.el('inpAdvSabqiMins').disabled, false);
  assert.strictEqual(h.el('inpAdvSabaqMins').disabled, false);
  h.setInput('inpAdvManzilMins', '40');
  h.setInput('inpAdvSabqiMins', '20');
  h.setInput('inpAdvSabaqMins', '15');

  assert.strictEqual(h.el('inpAdvHifzWindowMins').value, '75');
  assert.strictEqual(h.ctx.getPrimaryHifzWindowMins(h.getState()), 75);
  assert.deepStrictEqual(h.ctx.getDawnHifzStepDurations(h.getState(), 'low', false, false), { manzilMins: 40, sabqiMins: 20, sabaqMins: 15, windowMins: 75, baseSabaqMins: 15 });
  assert.deepStrictEqual(h.ctx.getDawnHifzStepDurations(h.getState(), 'low', false, true), { manzilMins: 50, sabqiMins: 25, sabaqMins: 0, windowMins: 75, baseSabaqMins: 15 });

  h.engine.setState({ sabaqMode: 'multi_page', pagesPerDay: 3 });
  assert.match(h.engine.getPrescription(h.now()).steps[2].cue, /15 menit/);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('windowSubtimerBox'), undefined);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'RENTANG 75 MENIT');
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');

  // 3. Matikan hifzWindowAuto -> set 100m & cek redistribusi proporsional saat Sabaq dihentikan (100 * 40 / 60 = 67 & 33)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.click('toggleAdvHifzWindowAutoBtn');
  assert.strictEqual(h.el('inpAdvHifzWindowMins').disabled, false);
  h.setInput('inpAdvHifzWindowMins', '100');
  assert.strictEqual(h.ctx.getPrimaryHifzWindowMins(h.getState()), 100);
  assert.deepStrictEqual(h.ctx.getDawnHifzStepDurations(h.getState(), 'low', false, true), { manzilMins: 67, sabqiMins: 33, sabaqMins: 0, windowMins: 100, baseSabaqMins: 15 });

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'RENTANG 100 MENIT');
  assert.strictEqual(h.el('liveTimer').textContent, '01:40:00');

  // 4. Uji rekalkulasi durSecs timer aktif secara langsung (termasuk reset alarmFired & Mode Bacaan)
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.durSecs, 40 * 60);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_window.durSecs, 100 * 60);

  // Majukan 45 menit (melebihi 40m -> alarm berbunyi dan alarmFired === true)
  h.setNow('2026-11-16T05:45:00+07:00');
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.alarmFired, true);
  assert.strictEqual(h.getChimeCount(), 1);
  assert.strictEqual(h.el('liveTimer').textContent, '01:00:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS MANZIL HABIS · +05:00');

  // Naikkan manzilMins ke 60 & hifzWindowMins ke 120 saat timer aktif -> alarmFired kembali false dan berbunyi lagi pada menit 60!
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.setInput('inpAdvManzilMins', '60');
  h.setInput('inpAdvHifzWindowMins', '120');
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.durSecs, 60 * 60);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.alarmFired, false);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_window.durSecs, 120 * 60);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 120 MENIT');

  h.setNow('2026-11-16T06:00:00+07:00');
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.alarmFired, true);
  assert.strictEqual(h.getOscillatorCount(), 12);

  // Reset ke Bawaan saat timer berjalan mengembalikan seluruh setelan & durSecs ke 30m/90m
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.click('resetAdvancedSettingsBtn');
  assert.strictEqual(h.getState().autoSubstepDurations, true);
  assert.strictEqual(h.getState().hifzWindowAuto, true);
  assert.strictEqual(h.getState().manzilMins, 30);
  assert.strictEqual(h.getState().hifzWindowMins, 90);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.durSecs, 30 * 60);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_window.durSecs, 90 * 60);

  // 5. Mode Bacaan: readingDurationMins mengatur jadwal dan timer aktif primary_hifz
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  h.setNow('2026-11-16T05:00:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().blockTimers.primary_hifz.durSecs, 30 * 60);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.setInput('inpAdvReadingDurMins', '50');
  assert.strictEqual(h.getState().blockTimers.primary_hifz.durSecs, 50 * 60);
  assert.strictEqual(h.engine.getSchedule(h.now()).blocks.find((b) => b.id === 'primary_hifz').windowMins, 50);

  // 5b. Penolakan keras jika manzil + sabqi + sabaq > total hifz (UI, reducer & JSON upload)
  h.click('resetAdvancedSettingsBtn');
  h.click('toggleAdvHifzWindowAutoBtn'); // hifzWindowAuto: false (90m)
  h.setInput('inpAdvHifzWindowMins', '80'); // ditolak karena langkah otomatis 90m > 80m
  assert.strictEqual(h.getState().hifzWindowMins, 90);
  assert.strictEqual(h.el('inpAdvHifzWindowMins').value, '90');
  assert.ok(h.el('drawerFeedback').textContent.startsWith('DITOLAK:'));

  h.click('toggleAdvAutoSubstepsBtn'); // autoSubstepDurations: false (30/30/30 = 90m)
  h.setInput('inpAdvManzilMins', '40'); // 40+30+30=100 > 90 -> ditolak
  assert.strictEqual(h.getState().manzilMins, 30);
  assert.strictEqual(h.el('inpAdvManzilMins').value, '30');
  assert.ok(h.el('drawerFeedback').textContent.startsWith('DITOLAK:'));

  h.setInput('inpAdvSabqiMins', '40'); // 30+40+30=100 > 90 -> ditolak
  assert.strictEqual(h.getState().sabqiMins, 30);
  h.setInput('inpAdvSabaqMins', '40'); // 30+30+40=100 > 90 -> ditolak
  assert.strictEqual(h.getState().sabaqMins, 30);
  h.setInput('inpAdvHifzWindowMins', '85'); // 90 > 85 -> ditolak
  assert.strictEqual(h.getState().hifzWindowMins, 90);

  // Dengan hifzWindowAuto = true, jumlah melebihi batas maksimum 480m juga ditolak
  h.click('toggleAdvHifzWindowAutoBtn'); // hifzWindowAuto: true
  h.setInput('inpAdvManzilMins', '200');
  h.setInput('inpAdvSabqiMins', '200');
  h.setInput('inpAdvSabaqMins', '100'); // 200+200+100=500 > 480 -> ditolak
  assert.strictEqual(h.getState().sabaqMins, 30);
  assert.ok(h.el('drawerFeedback').textContent.startsWith('DITOLAK:'));

  // Validasi JSON menolak bundel dengan manzil + sabqi + sabaq > total hifz
  for (const badDurBundle of [
    { schemaVersion: 10, advancedSettings: { autoSubstepDurations: false, manzilMins: 40, sabqiMins: 30, sabaqMins: 30, hifzWindowAuto: false, hifzWindowMins: 90 } },
    { schemaVersion: 10, advancedSettings: { autoSubstepDurations: true, hifzWindowAuto: false, hifzWindowMins: 75 } },
    { schemaVersion: 10, advancedSettings: { autoSubstepDurations: false, manzilMins: 200, sabqiMins: 200, sabaqMins: 100, hifzWindowAuto: true } }
  ]) {
    assert.strictEqual(h.ctx.validateAndParseBundle(badDurBundle).ok, false);
  }

  // 6. Round-trip Ekspor/Impor JSON untuk seluruh 9 field advancedSettings
  h.click('resetAdvancedSettingsBtn');
  h.setInput('inpAdvReadingDurMins', '50');
  h.click('toggleAdvAutoSubstepsBtn');
  h.setInput('inpAdvManzilMins', '25');
  h.setInput('inpAdvSabqiMins', '35');
  h.setInput('inpAdvSabaqMins', '20');
  h.click('toggleAdvHifzWindowAutoBtn');
  h.setInput('inpAdvHifzWindowMins', '95');
  h.setInput('inpAdvEvalStart', '20:45');
  h.setInput('inpAdvSleepStart', '22:30');
  h.click('exportScheduleBtn');
  const exported = h.getLastExportedText();

  const h2 = createHifzHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });
  const fi2 = h2.el('importScheduleFileInput');
  fi2.files = [{ _text: exported }];
  fi2.dispatchEvent({ type: 'change', target: fi2 });
  assert.strictEqual(h2.getState().evalStartTime, '20:45');
  assert.strictEqual(h2.getState().sleepStartTime, '22:30');
  assert.strictEqual(h2.getState().autoSubstepDurations, false);
  assert.strictEqual(h2.getState().manzilMins, 25);
  assert.strictEqual(h2.getState().sabqiMins, 35);
  assert.strictEqual(h2.getState().sabaqMins, 20);
  assert.strictEqual(h2.getState().hifzWindowAuto, false);
  assert.strictEqual(h2.getState().hifzWindowMins, 95);
  assert.strictEqual(h2.getState().readingDurationMins, 50);
});

test('79. [MINI-TIMELINE 24 JAM #dayBlockTrack: 2 JALUR, ZONA TIDUR, SPLIT-LANE, DEFERRED & TAP-TO-SCROLL] Lengkap', () => {
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        evalStartTime: '21:15',
        sleepStartTime: '22:30',
        customRoutines: [
          { id: 'c_early', title: 'Tahajjud Awal', anchor: { type: 'fixed', time: '03:00' }, windowMins: 30, durationMins: 30, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'c_col_a', title: 'Kuliah A', anchor: { type: 'fixed', time: '10:00' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'c_col_b', title: 'Kuliah B', anchor: { type: 'fixed', time: '10:30' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'c_hifz_dzuhur', title: 'Murajaah Siang', anchor: { type: 'fixed', time: '12:30' }, windowMins: 30, durationMins: 30, isFlexible: true, includeHifzTarget: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'c_iso', title: 'Rapat Terpisah', anchor: { type: 'fixed', time: '14:00' }, windowMins: 60, durationMins: 60, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'c_def_strict', title: 'Kajian Ketat Malam', anchor: { type: 'fixed', time: '20:45' }, windowMins: 30, durationMins: 30, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'c_def_shift', title: 'Bacaan Tertunda', anchor: { type: 'fixed', time: '20:50' }, windowMins: 40, durationMins: 40, isFlexible: false, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
        ]
      }
    }
  });

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');

  // 1. Sumbu statis 00:00..23:59 + aturan CSS tick vertikal pada posisi waktu sebenarnya
  const axisMatch = htmlSource.match(/<div class="day-block-axis">([\s\S]*?)<\/div>/);
  assert.ok(axisMatch);
  const axisHtmlTexts = Array.from(axisMatch[1].matchAll(/<span>([^<]+)<\/span>/g), (m) => m[1].trim());
  assert.deepStrictEqual(axisHtmlTexts, ['12 AM', '6 AM', '12 PM', '6 PM', '12 AM'], 'Sumbu default 12h harus 12 AM..12 AM');
  assert.strictEqual(h.document.querySelectorAll('.day-block-axis span').length, 5);
  assert.ok(/\.day-block-axis\s*>\s*span::before\s*\{[^}]*width:\s*1px/i.test(htmlSource));
  assert.ok(/\.day-block-axis\s*>\s*span:nth-child\(2\)\s*\{[^}]*left:\s*25%/i.test(htmlSource));
  assert.ok(/\.day-block-axis\s*>\s*span:nth-child\(3\)\s*\{[^}]*left:\s*50%/i.test(htmlSource));
  assert.ok(/\.day-block-axis\s*>\s*span:nth-child\(4\)\s*\{[^}]*left:\s*75%/i.test(htmlSource));
  assert.ok(h.el('vizDayLabel').textContent.includes('12 AM–11:59 PM'));

  // 2. Zona Tidur bereaksi terhadap Tahajjud 03:00 (0..180m = 12.50%) dan sleepStartTime 22:30 (1350..1440m = 6.25%)
  const sleepZones = h.el('dayBlockTrack').children.filter((el) => el.classList.contains('day-block-sleep-zone'));
  assert.strictEqual(sleepZones.length, 2);
  assert.strictEqual(sleepZones[0].style.left, '0.00%');
  assert.strictEqual(sleepZones[0].style.width, '12.50%');
  assert.strictEqual(sleepZones[1].style.left, '93.75%');
  assert.strictEqual(sleepZones[1].style.width, '6.25%');

  // 3. Pemisahan 2 jalur: Hifz bawaan + kustom Hifz (includeHifzTarget) + Evaluasi di .is-lane-top, kustom non-Hifz di .is-lane-bottom; tanpa teks di dalam segmen
  const segs = h.el('dayBlockTrack').children.filter((el) => el.classList.contains('day-block-seg'));
  assert.strictEqual(sleepZones.every((z) => z.textContent === ''), true, 'Zona tidur tidak boleh berisi teks');
  assert.strictEqual(segs.every((s) => s.textContent === ''), true, 'Segmen visualizer tidak boleh berisi teks');

  const hifzSeg = segs.find((s) => s.dataset.blockId === 'primary_hifz');
  const customHifzSeg = segs.find((s) => s.dataset.blockId === 'c_hifz_dzuhur');
  const gateSeg = segs.find((s) => s.dataset.blockId === 'presleep_gate');
  assert.ok(hifzSeg && hifzSeg.classList.contains('is-hifz') && hifzSeg.classList.contains('is-lane-top'));
  assert.ok(customHifzSeg && customHifzSeg.classList.contains('is-custom') && customHifzSeg.classList.contains('is-custom-hifz') && customHifzSeg.classList.contains('is-lane-top'));
  assert.strictEqual(customHifzSeg.classList.contains('is-lane-bottom'), false);
  assert.ok(gateSeg && gateSeg.classList.contains('is-gate') && gateSeg.classList.contains('is-lane-top'));

  // 4. Split-lane untuk aktivitas bertabrakan (10:00 & 10:30), non-split untuk aktivitas terpisah (14:00), dan deferred dashed
  const segColA = segs.find((s) => s.dataset.blockId === 'c_col_a');
  const segColB = segs.find((s) => s.dataset.blockId === 'c_col_b');
  const segIso = segs.find((s) => s.dataset.blockId === 'c_iso');
  const segDef = segs.find((s) => s.dataset.blockId === 'c_def_shift');

  assert.ok(segColA.classList.contains('is-lane-bottom') && segColA.classList.contains('split-lane'));
  assert.ok(segColB.classList.contains('is-lane-bottom') && segColB.classList.contains('split-lane'));
  assert.notStrictEqual(segColA.dataset.sublane, segColB.dataset.sublane);
  assert.strictEqual(segColA.dataset.sublanes, '2');

  assert.ok(segIso.classList.contains('is-lane-bottom') && !segIso.classList.contains('split-lane'));
  assert.ok(segDef && segDef.classList.contains('is-custom') && segDef.classList.contains('is-lane-bottom') && segDef.classList.contains('is-deferred'));

  // 5. Tap-to-scroll pada segmen #dayBlockTrack menggulirkan & menyorot kartu di #unifiedTimelineList lalu menghapus sorotan
  const targetCard = h.el('unifiedTimelineList').children.find((r) => r.dataset.blockId === 'c_col_b');
  let scrolledArgs = null;
  targetCard.scrollIntoView = (opts) => { scrolledArgs = opts; };
  segColB.click();
  assert.deepStrictEqual(scrolledArgs, { behavior: 'smooth', block: 'nearest' }, 'Tap segmen harus memanggil scrollIntoView');
  assert.strictEqual(targetCard.classList.contains('is-flash-highlight'), true);
  h.flushTimeouts(1500);
  assert.strictEqual(targetCard.classList.contains('is-flash-highlight'), false);
});

test('80. [ANDROID BACKGROUND TIMER ALARMS & EXACT ALARM UI] Sinkronisasi Jadwal/Pembatalan Alarm Android, Anti-Duplikat Boot/Visibility, & Tombol Izin Alarm Tepat Waktu', () => {
  const alarmCalls = [];
  let exactAllowed = false;
  let notifAllowed = false;
  let alarmAudioWarn = 'Volume Media & Alarm 0/bisu. Naikkan volume agar alarm terdengar.';
  let firedQueue = [];
  const createTimerBridge = () => ({
    isSystemDarkMode: () => false,
    setSystemTheme: () => {},
    updateLockScreen: () => {},
    setTimerAlarmEnabled: (enabled) => alarmCalls.push(['setEnabled', enabled]),
    scheduleTimerAlarm: (timerKey, triggerAtMs, startedAtMs, title, body) => alarmCalls.push(['schedule', timerKey, triggerAtMs, startedAtMs, title, body]),
    cancelTimerAlarm: (timerKey) => alarmCalls.push(['cancel', timerKey]),
    cancelAllTimerAlarms: () => alarmCalls.push(['cancelAll']),
    consumeFiredTimerAlarms: () => {
      const out = JSON.stringify(firedQueue);
      firedQueue = [];
      return out;
    },
    canPostNotifications: () => notifAllowed,
    isTimerAlarmChannelBlocked: () => false,
    requestNotificationPermission: () => alarmCalls.push(['requestNotif']),
    getAlarmAudioWarning: () => alarmAudioWarn,
    isAlarmVolumeZero: () => Boolean(alarmAudioWarn),
    canScheduleExactAlarms: () => exactAllowed,
    openExactAlarmSettings: () => alarmCalls.push(['openExact'])
  });

  // 1. Siklus START_TIMER -> RESET_TIMER -> UNDO -> DAWN_STEP_PASS -> COMPLETE_BLOCK -> TOGGLE_TIMER_ALARM -> RESET_TODAY -> Foreground Expiry
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    androidBridge: createTimerBridge()
  });
  assert.ok(alarmCalls.some((c) => c[0] === 'setEnabled' && c[1] === true));
  assert.ok(alarmCalls.some((c) => c[0] === 'cancelAll'));
  alarmCalls.length = 0;

  // START_TIMER (Langkah 1: primary_hifz_step_0)
  h.click('primaryActionBtn');
  const startStep0 = h.getState().blockTimers.primary_hifz_step_0;
  assert.ok(startStep0 && startStep0.startedAtMs);
  assert.strictEqual(alarmCalls.filter((c) => c[0] === 'schedule' && c[1] === 'primary_hifz_window').length, 0);
  const schedStep0 = alarmCalls.find((c) => c[0] === 'schedule' && c[1] === 'primary_hifz_step_0');
  assert.ok(schedStep0);
  assert.strictEqual(schedStep0[2], startStep0.startedAtMs + startStep0.durSecs * 1000);
  assert.strictEqual(schedStep0[3], startStep0.startedAtMs);
  assert.ok(typeof schedStep0[4] === 'string' && schedStep0[4].length > 0);
  assert.ok(typeof schedStep0[5] === 'string' && schedStep0[5].length > 0);

  // RESET_TIMER memanggil cancelTimerAlarm('primary_hifz_step_0')
  alarmCalls.length = 0;
  h.click('resetTimerBtn');
  assert.deepStrictEqual(alarmCalls.filter((c) => c[0] === 'cancel').map((c) => c[1]), ['primary_hifz_step_0']);

  // UNDO dari RESET_TIMER menjadwalkan ulang primary_hifz_step_0
  alarmCalls.length = 0;
  h.click('undoBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'schedule' && c[1] === 'primary_hifz_step_0'));

  // DAWN_STEP_PASS membatalkan primary_hifz_step_0
  alarmCalls.length = 0;
  h.click('dawnStepPassBtn');
  assert.deepStrictEqual(alarmCalls.filter((c) => c[0] === 'cancel').map((c) => c[1]), ['primary_hifz_step_0']);

  // Langkah 2 & 3 (COMPLETE_BLOCK membatalkan primary_hifz_step_2)
  h.click('primaryActionBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'schedule' && c[1] === 'primary_hifz_step_1'));
  alarmCalls.length = 0;
  h.click('dawnStepPassBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'cancel' && c[1] === 'primary_hifz_step_1'));
  alarmCalls.length = 0;
  h.click('primaryActionBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'schedule' && c[1] === 'primary_hifz_step_2'));
  alarmCalls.length = 0;
  h.click('primaryActionBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'cancel' && c[1] === 'primary_hifz_step_2'));

  // TOGGLE_TIMER_ALARM nonaktif -> setTimerAlarmEnabled(false) + cancelAllTimerAlarms()
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(h.el('openTimerNotifPermissionBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerNotifPermissionHint').classList.contains('hidden'), false);
  assert.strictEqual(h.el('openExactAlarmSettingsBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('exactAlarmPermissionHint').classList.contains('hidden'), false);
  assert.strictEqual(h.el('alarmVolumeZeroHint').classList.contains('hidden'), false);
  alarmCalls.length = 0;
  h.click('openTimerNotifPermissionBtn');
  h.click('openExactAlarmSettingsBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'requestNotif'));
  assert.ok(alarmCalls.some((c) => c[0] === 'openExact'));

  alarmAudioWarn = 'Mode Senyap/Getar aktif. Pastikan alarm tidak dibisukan.';
  h.window.__onAndroidSurfaceCheck();
  assert.strictEqual(h.el('alarmVolumeZeroHint').classList.contains('hidden'), false);
  assert.ok(h.el('alarmVolumeZeroHint').textContent.includes('Mode Senyap/Getar aktif'));
  h.click('testTimerAlarmBtn');
  assert.ok(h.el('drawerFeedback').textContent.includes('MODE SENYAP/GETAR AKTIF'));

  notifAllowed = true;
  exactAllowed = true;
  alarmAudioWarn = '';
  h.window.__onAndroidSurfaceCheck();
  assert.strictEqual(h.el('openTimerNotifPermissionBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('timerNotifPermissionHint').classList.contains('hidden'), true);
  assert.strictEqual(h.el('openExactAlarmSettingsBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('exactAlarmPermissionHint').classList.contains('hidden'), true);
  assert.strictEqual(h.el('alarmVolumeZeroHint').classList.contains('hidden'), true);

  alarmCalls.length = 0;
  h.click('toggleTimerAlarmBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'setEnabled' && c[1] === false));
  assert.ok(alarmCalls.some((c) => c[0] === 'cancelAll'));

  // Re-aktifkan alarm, mulai timer lagi, lalu RESET_TODAY -> cancelAllTimerAlarms()
  h.click('toggleTimerAlarmBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'setEnabled' && c[1] === true));
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('resetTodayBtn');
  h.click('primaryActionBtn');
  alarmCalls.length = 0;
  h.click('resetTodayBtn');
  assert.ok(alarmCalls.some((c) => c[0] === 'cancelAll'));

  // Foreground expiry: WebAudio berbunyi dan membatalkan alarm Android agar tidak duplikat
  h.click('primaryActionBtn');
  const oscBeforeExpiry = h.getOscillatorCount();
  alarmCalls.length = 0;
  h.setNow('2026-11-16T05:30:00+07:00');
  assert.strictEqual(h.getChimeCount(), 1);
  assert.strictEqual(h.getOscillatorCount(), oscBeforeExpiry + 6);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.alarmFired, true);
  assert.ok(alarmCalls.some((c) => c[0] === 'cancel' && c[1] === 'primary_hifz_step_0'));

  // Regresi UNDO setelah timer selesai (termasuk setelah reload saat firedAlarmKeys kosong): TIDAK boleh berbunyi saat UNDO
  h.click('resetTimerBtn');
  const hUndoReload = h.reload();
  hUndoReload.click('undoBtn');
  assert.strictEqual(hUndoReload.getOscillatorCount(), 0);
  assert.strictEqual(hUndoReload.getChimeCount(), 0);
  assert.strictEqual(hUndoReload.getState().blockTimers.primary_hifz_step_0.alarmFired, true);

  hUndoReload.click('resetTimerBtn');
  const stUndoNoFlag = JSON.parse(JSON.stringify(hUndoReload.getState()));
  if (stUndoNoFlag.undoStack.length > 0 && stUndoNoFlag.undoStack[stUndoNoFlag.undoStack.length - 1].prevTimer) {
    delete stUndoNoFlag.undoStack[stUndoNoFlag.undoStack.length - 1].prevTimer.alarmFired;
  }
  hUndoReload.engine.setState({ undoStack: stUndoNoFlag.undoStack });
  hUndoReload.click('undoBtn');
  assert.strictEqual(hUndoReload.getOscillatorCount(), 0);
  assert.strictEqual(hUndoReload.getState().blockTimers.primary_hifz_step_0.alarmFired, true);

  // 2. Boot dengan timer kadaluarsa yang sudah berbunyi di background via Android -> WebAudio TIDAK bunyi ulang
  const bootStartMs = new Date('2026-11-16T05:00:00+07:00').getTime();
  firedQueue = [`primary_hifz_step_0_${bootStartMs}`];
  const hBoot = createHifzHarness({
    fixedNowIso: '2026-11-16T05:35:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        timerAlarmEnabled: true,
        blockTimers: {
          primary_hifz_window: { startedAtMs: bootStartMs, durSecs: 5400 },
          primary_hifz_step_0: { startedAtMs: bootStartMs, durSecs: 1800 }
        }
      }
    },
    androidBridge: createTimerBridge()
  });
  assert.strictEqual(hBoot.getChimeCount(), 0);
  assert.strictEqual(hBoot.getOscillatorCount(), 0);
  assert.strictEqual(hBoot.getState().blockTimers.primary_hifz_step_0.alarmFired, true);

  // 3. visibilitychange === 'visible' setelah timer selesai saat layar mati/latar belakang -> WebAudio TIDAK bunyi ulang
  const hVis = createHifzHarness({
    fixedNowIso: '2026-11-16T12:05:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        timerAlarmEnabled: true,
        completedBlocksToday: ['primary_hifz']
      }
    },
    androidBridge: createTimerBridge()
  });
  hVis.click('primaryActionBtn');
  const dzuhurStartMs = hVis.getState().blockTimers.daily_dzuhur_hifz.startedAtMs;
  const contextsBeforeHide = hVis.getChimeCount();
  assert.strictEqual(hVis.getOscillatorCount(), 0);
  hVis.document.visibilityState = 'hidden';
  hVis.document.dispatchEvent({ type: 'visibilitychange' });
  firedQueue = [`daily_dzuhur_hifz_${dzuhurStartMs}`];
  hVis.flushTimeouts(20 * 60 * 1000);
  hVis.document.visibilityState = 'visible';
  hVis.document.dispatchEvent({ type: 'visibilitychange' });
  assert.strictEqual(hVis.getOscillatorCount(), 0);
  assert.strictEqual(hVis.getChimeCount(), contextsBeforeHide);
  assert.strictEqual(hVis.getState().blockTimers.daily_dzuhur_hifz.alarmFired, true);
});

test('81. [READER SPLIT SEARCH] Lompat ke Halaman (1..604 tanpa prefiks h, Enter & Validasi) + Lompat ke Ayat (15, 19,1, 2:255 & Tolak h23)', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();

  // 1. Verifikasi Lompat ke Halaman via picker (#quranPagePicker)
  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '23');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranPagePicker').value, '23');
  assert.match(h.el('quranHeaderPrimary').textContent, /^Hal\. 23 · Al-Baqarah 2:146$/);

  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '19');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranPagePicker').value, '19');

  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '20');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranPagePicker').value, '20');

  // 3. Lompat ke Ayat menolak sintaks halaman h23/p19 secara eksplisit
  h.click('quranHeaderSearchBtn');
  for (const legacyRef of ['h23', 'p19', 'hal 5', 'abc']) {
    h.el('quranJumpInput').value = legacyRef;
    h.click('quranJumpBtn');
    assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), false);
    assert.strictEqual(h.el('quranSearchFeedback').textContent, 'Isi nomor ayat atau surah dan ayat (contoh: 15 atau 19,1).');
  }

  // 4. Lompat ke Ayat: nomor ayat di surah aktif (150 di Al-Baqarah), Surah,ayat (19,1), Surah:ayat (2:255), & batas invalid
  h.el('quranJumpInput').value = '150';
  h.el('quranJumpInput').dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranJumpInput').value, '');
  assert.strictEqual(h.el('quranPagePicker').value, '23');
  assert.match(h.el('quranHeaderPrimary').textContent, /^Hal\. 23 · Al-Baqarah 2:150$/);

  h.click('quranHeaderSearchBtn');
  h.el('quranJumpInput').value = '19,1';
  h.click('quranJumpBtn');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranPagePicker').value, '305');
  assert.match(h.el('quranHeaderPrimary').textContent, /^Hal\. 305 · Maryam 19:1$/);

  h.click('quranHeaderSearchBtn');
  h.el('quranJumpInput').value = '2:255';
  h.click('quranJumpBtn');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranPagePicker').value, '42');
  assert.match(h.el('quranHeaderPrimary').textContent, /^Hal\. 42 · Al-Baqarah 2:255$/);

  h.click('quranHeaderSearchBtn');
  h.el('quranJumpInput').value = '18,1';
  const ayahSubmitNotPrevented = h.el('quranJumpForm').dispatchEvent({ type: 'submit' });
  assert.strictEqual(ayahSubmitNotPrevented, false);
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranPagePicker').value, '293');

  h.click('quranHeaderSearchBtn');
  for (const outRef of ['115,1', '2,287']) {
    h.el('quranJumpInput').value = outRef;
    h.click('quranJumpBtn');
    assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), false);
    assert.strictEqual(h.el('quranSearchFeedback').textContent, 'Nomor surah atau ayat tidak tersedia.');
  }
});

test('82. [READER RTL SWIPE] Navigasi Geser Live-Tracking (Kanan->Next, Kiri->Prev, Peek Sekali per Drag, Flick, Batal, Batas Hal 1/604 & Scroll Vertikal)', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();

  const scrollEl = h.el('quranReaderScroll');
  const listEl = h.el('quranAyahList');
  const peekEl = h.el('quranSwipePeek');
  scrollEl.clientWidth = 360;

  assert.strictEqual(getQuranDisplayedPage(h), '1');
  assert.strictEqual(peekEl.classList.contains('hidden'), true);

  // 1. Batas Hal. 1: geser kanan->kiri (dx < 0) memakai rubber-band tanpa menampilkan peek dan tetap di Hal. 1
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 260, clientY: 200 }], timeStamp: 100 });
  const boundaryPrevented = !scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 140, clientY: 202 }], timeStamp: 150 });
  assert.strictEqual(boundaryPrevented, true);
  assert.strictEqual(peekEl.classList.contains('hidden'), true);
  assert.strictEqual(listEl.style.transform, 'translate3d(-34px, 0, 0)');
  scrollEl.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 140, clientY: 202 }], timeStamp: 180 });
  h.flushTimeouts(250);
  assert.strictEqual(getQuranDisplayedPage(h), '1');
  assert.strictEqual(listEl.style.transform, '');

  // 2. Scroll vertikal (dy > dx) tidak memicu swipe maupun preventDefault dan tidak mengubah halaman
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 200, clientY: 320 }], timeStamp: 300 });
  const vert1Allowed = scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 205, clientY: 230 }], timeStamp: 330 });
  const vert2Allowed = scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 310, clientY: 160 }], timeStamp: 360 });
  assert.strictEqual(vert1Allowed, true);
  assert.strictEqual(vert2Allowed, true);
  assert.strictEqual(peekEl.classList.contains('hidden'), true);
  assert.strictEqual(listEl.style.transform, '');
  scrollEl.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 310, clientY: 160 }], timeStamp: 390 });
  h.flushTimeouts(250);
  assert.strictEqual(getQuranDisplayedPage(h), '1');

  // 3. RTL Hal. 1 -> Hal. 2: seret kiri->kanan (dx > 0) merender peek 1x per drag dan menggeser transform live
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 60, clientY: 250 }], timeStamp: 1000 });
  const move1Allowed = scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 140, clientY: 252 }], timeStamp: 1030 });
  assert.strictEqual(move1Allowed, false);
  assert.strictEqual(peekEl.classList.contains('hidden'), false);
  assert.strictEqual(peekEl.querySelectorAll('.quran-mushaf-line').length, 8);
  assert.strictEqual(peekEl.querySelectorAll('.quran-basmala').length, 1);
  assert.strictEqual(listEl.style.transform, 'translate3d(80px, 0, 0)');
  assert.strictEqual(peekEl.style.transform, 'translate3d(-296px, 0, 0)');

  const peekFirstChildRef = peekEl.firstChild;
  scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 200, clientY: 253 }], timeStamp: 1060 });
  assert.strictEqual(peekEl.firstChild, peekFirstChildRef);
  assert.strictEqual(listEl.style.transform, 'translate3d(140px, 0, 0)');
  assert.strictEqual(peekEl.style.transform, 'translate3d(-236px, 0, 0)');

  scrollEl.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 200, clientY: 253 }], timeStamp: 1090 });
  h.flushTimeouts(250);
  assert.strictEqual(getQuranDisplayedPage(h), '2');
  assert.strictEqual(listEl.style.transform, '');
  assert.strictEqual(peekEl.classList.contains('hidden'), true);
  assert.strictEqual(peekEl.children.length, 0);

  // 4. RTL Hal. 2 -> Hal. 1: seret kanan->kiri (dx < 0) kembali ke halaman sebelumnya
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 300, clientY: 250 }], timeStamp: 2000 });
  scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 190, clientY: 251 }], timeStamp: 2040 });
  assert.strictEqual(peekEl.classList.contains('hidden'), false);
  assert.strictEqual(peekEl.querySelectorAll('.quran-basmala').length, 0);
  assert.strictEqual(listEl.style.transform, 'translate3d(-110px, 0, 0)');
  assert.strictEqual(peekEl.style.transform, 'translate3d(266px, 0, 0)');
  scrollEl.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 190, clientY: 251 }], timeStamp: 2080 });
  h.flushTimeouts(250);
  assert.strictEqual(getQuranDisplayedPage(h), '1');
  assert.strictEqual(peekEl.classList.contains('hidden'), true);

  // 5. Tarikan pendek lambat (<56px dan vel <0.35) memantul balik ke Hal. 1; flick cepat (>=24px & vel >=0.35) pindah ke Hal. 2
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 100, clientY: 250 }], timeStamp: 3000 });
  scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 135, clientY: 250 }], timeStamp: 3250 });
  scrollEl.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 135, clientY: 250 }], timeStamp: 3260 });
  h.flushTimeouts(250);
  assert.strictEqual(getQuranDisplayedPage(h), '1');
  assert.strictEqual(listEl.style.transform, '');
  assert.strictEqual(peekEl.classList.contains('hidden'), true);

  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 100, clientY: 250 }], timeStamp: 4000 });
  scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 132, clientY: 250 }], timeStamp: 4040 });
  scrollEl.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 132, clientY: 250 }], timeStamp: 4050 });
  h.flushTimeouts(250);
  assert.strictEqual(getQuranDisplayedPage(h), '2');

  // 6. Batas Hal. 604: geser kiri->kanan (dx > 0) rubber-band tanpa melewati 604
  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '604');
  assert.strictEqual(h.el('quranPagePicker').value, '604');
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 60, clientY: 250 }], timeStamp: 5000 });
  scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 180, clientY: 250 }], timeStamp: 5050 });
  assert.strictEqual(peekEl.classList.contains('hidden'), true);
  assert.strictEqual(listEl.style.transform, 'translate3d(34px, 0, 0)');
  scrollEl.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 180, clientY: 250 }], timeStamp: 5090 });
  h.flushTimeouts(250);
  assert.strictEqual(h.el('quranPagePicker').value, '604');

  // 7. Penjagaan multi-touch, teks terpilih, search overlay terbuka & touchcancel
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 80, clientY: 200 }, { clientX: 120, clientY: 200 }], timeStamp: 6000 });
  const multiAllowed = scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 200, clientY: 200 }], timeStamp: 6020 });
  assert.strictEqual(multiAllowed, true);
  assert.strictEqual(peekEl.classList.contains('hidden'), true);

  h.window.getSelection = () => ({ toString: () => 'بِسْمِ' });
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 80, clientY: 200 }], timeStamp: 6100 });
  const selAllowed = scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 200, clientY: 200 }], timeStamp: 6120 });
  assert.strictEqual(selAllowed, true);
  assert.strictEqual(peekEl.classList.contains('hidden'), true);
  delete h.window.getSelection;

  h.click('quranHeaderSearchBtn');
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 280, clientY: 200 }], timeStamp: 6200 });
  const modalAllowed = scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 140, clientY: 200 }], timeStamp: 6220 });
  assert.strictEqual(modalAllowed, true);
  h.click('quranSearchCloseBtn');

  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 280, clientY: 200 }], timeStamp: 6300 });
  scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 160, clientY: 200 }], timeStamp: 6330 });
  assert.strictEqual(peekEl.classList.contains('hidden'), false);
  scrollEl.dispatchEvent({ type: 'touchcancel', timeStamp: 6340 });
  h.flushTimeouts(250);
  assert.strictEqual(h.el('quranPagePicker').value, '604');
  assert.strictEqual(peekEl.classList.contains('hidden'), true);
  assert.strictEqual(listEl.style.transform, '');
});

test('83. [LOADING BAR, O(1) EDGE AYAH, LAZY PICKERS & FIT CACHE] On-Demand Fetch, Progress Bar, Fast Parse, Parity 604 Hal, Lazy Pop & Cache Invalidasi', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();

  // 1. Option L1: quran-mushaf.json tidak di-fetch saat boot / idle / navigasi Home-Settings;
  //    hanya di-fetch on-demand saat membuka Qur'an atau menekan tombol MULAI (subStepStartPill).
  let fetchCalls = 0;
  let resolvePendingFetch = null;
  let rejectPendingFetch = null;
  const hPending = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    fetchBehavior: (url) => {
      if (String(url).includes('quran-mushaf.json')) {
        fetchCalls += 1;
        return new Promise((res, rej) => {
          resolvePendingFetch = res;
          rejectPendingFetch = rej;
        });
      }
      return Promise.resolve({ ok: false, status: 404, async text() { return ''; } });
    }
  });

  // Boot & flush timer idle > 1500ms + buka tab Settings -> 0 fetch & 0 opsi picker di boot
  hPending.flushTimeouts(3000);
  hPending.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  hPending.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(fetchCalls, 0);
  assert.strictEqual(hPending.el('quranPagePicker').options.length, 0);
  assert.strictEqual(hPending.el('quranSurahPicker').options.length, 0);
  assert.strictEqual(hPending.el('quranLoadProgress').classList.contains('hidden'), true);
  assert.strictEqual(hPending.el('quranLoadMessage').classList.contains('hidden'), true);

  // Buka pembaca Al-Qur'an: fetch #1 dimulai, #quranLoadProgress tampil, #quranLoadMessage tetap tersembunyi,
  // dan lazy picker tetap kosong (0 opsi) sampai modal pencarian dibuka.
  hPending.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  assert.strictEqual(fetchCalls, 1);
  assert.strictEqual(hPending.el('quranReader').classList.contains('hidden'), false);
  assert.strictEqual(hPending.el('quranLoadProgress').classList.contains('hidden'), false);
  assert.strictEqual(hPending.el('quranLoadProgress').getAttribute('aria-hidden'), 'false');
  assert.strictEqual(hPending.el('quranLoadMessage').classList.contains('hidden'), true);
  assert.strictEqual(hPending.el('quranPagePicker').options.length, 0);
  assert.strictEqual(hPending.el('quranSurahPicker').options.length, 0);

  // Gagal fetch #1 -> #quranLoadProgress bersembunyi, #quranLoadMessage.is-error + tombol 'Coba lagi' tampil
  rejectPendingFetch(new Error('Koneksi terputus'));
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(hPending.el('quranLoadProgress').classList.contains('hidden'), true);
  assert.strictEqual(hPending.el('quranLoadProgress').getAttribute('aria-hidden'), 'true');
  assert.strictEqual(hPending.el('quranLoadMessage').classList.contains('hidden'), false);
  assert.strictEqual(hPending.el('quranLoadMessage').classList.contains('is-error'), true);
  const retryBtn = hPending.document.querySelector('.quran-retry-btn');
  assert.ok(retryBtn && retryBtn.textContent === 'Coba lagi');

  // Tekan 'Coba lagi': fetch #2 dimulai, #quranLoadProgress tampil kembali, #quranLoadMessage tersembunyi
  retryBtn.click();
  assert.strictEqual(fetchCalls, 2);
  assert.strictEqual(hPending.el('quranLoadProgress').classList.contains('hidden'), false);
  assert.strictEqual(hPending.el('quranLoadMessage').classList.contains('hidden'), true);

  // Selesaikan fetch #2 -> #quranLoadProgress bersembunyi, #quranLoadMessage tetap tersembunyi, halaman ter-render
  resolvePendingFetch({ ok: true, status: 200, async text() { return mushafJson; } });
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(hPending.el('quranLoadProgress').classList.contains('hidden'), true);
  assert.strictEqual(hPending.el('quranLoadProgress').getAttribute('aria-hidden'), 'true');
  assert.strictEqual(hPending.el('quranLoadMessage').classList.contains('hidden'), true);
  assert.strictEqual(hPending.el('quranAyahList').querySelectorAll('.quran-ayah').length, 7);

  // 1b. Ketuk kotak MULAI (subStepStartPill) pada harness segar memuat mushaf secara on-demand & menampilkan progress bar
  let jumpFetchCalls = 0;
  let resolveJumpFetch = null;
  const hJump = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        priorJuzList: [2],
        manzilCursor: { kind: 'page', value: 22 }
      }
    },
    fetchBehavior: (url) => {
      if (String(url).includes('quran-mushaf.json')) {
        jumpFetchCalls += 1;
        return new Promise((res) => { resolveJumpFetch = res; });
      }
      return Promise.resolve({ ok: false, status: 404, async text() { return ''; } });
    }
  });
  hJump.flushTimeouts(3000);
  assert.strictEqual(jumpFetchCalls, 0);
  hJump.click('subStepStartPill');
  assert.strictEqual(jumpFetchCalls, 1);
  assert.strictEqual(hJump.el('quranLoadProgress').classList.contains('hidden'), false);
  assert.strictEqual(hJump.el('quranLoadMessage').classList.contains('hidden'), true);
  resolveJumpFetch({ ok: true, status: 200, async text() { return mushafJson; } });
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(hJump.el('quranLoadProgress').classList.contains('hidden'), true);
  assert.strictEqual(getQuranDisplayedPage(hJump), '22');

  // 2. Uji opsi parseQuranMushafAsset: strict default (true) vs fast bundled parse (strict: false)
  const badWordPages = JSON.parse(mushafJson);
  badWordPages.pages[0] = [{ n: 1, t: 'ayah', c: 0, w: [[999, 1, 'bad']] }];
  const badWordJson = JSON.stringify(badWordPages);
  assert.throws(() => hPending.ctx.parseQuranMushafAsset(badWordJson));
  const fastParsed = hPending.ctx.parseQuranMushafAsset(badWordJson, { strict: false });
  assert.strictEqual(fastParsed.pages.length, 604);
  assert.throws(() => hPending.ctx.parseQuranMushafAsset(JSON.stringify({ pages: [] }), { strict: false }));
  assert.throws(() => hPending.ctx.parseQuranMushafAsset('', { strict: false }));

  // 3. Paritas O(1) getPageEdgeAyah vs getAyahsOnPage di seluruh 604 halaman (1..604) + clamping batas
  for (let pg = 1; pg <= 604; pg += 1) {
    const ayahs = hPending.ctx.getAyahsOnPage(pg);
    assert.deepStrictEqual(hPending.ctx.getPageEdgeAyah(pg, 'start'), ayahs[0], `Mismatch start edge hal ${pg}`);
    assert.deepStrictEqual(hPending.ctx.getPageEdgeAyah(pg, 'end'), ayahs[ayahs.length - 1], `Mismatch end edge hal ${pg}`);
  }
  assert.deepStrictEqual(hPending.ctx.getPageEdgeAyah(0, 'start'), { s: 1, a: 1 });
  assert.deepStrictEqual(hPending.ctx.getPageEdgeAyah(999, 'end'), { s: 114, a: 6 });

  // 4. Lazy picker population lewat openQuranSearchOverlay() & idempotensi
  const hLazy = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  assert.strictEqual(hLazy.el('quranPagePicker').options.length, 0);
  assert.strictEqual(hLazy.el('quranSurahPicker').options.length, 0);
  hLazy.click('quranHeaderSearchBtn');
  assert.strictEqual(hLazy.el('quranSearchOverlay').classList.contains('hidden'), false);
  assert.strictEqual(hLazy.el('quranPagePicker').options.length, 604);
  assert.strictEqual(hLazy.el('quranSurahPicker').options.length, 114);
  assert.strictEqual(hLazy.el('quranPagePicker').options[0].textContent, 'Hal. 1 · Al-Fatihah 1:1');
  assert.strictEqual(hLazy.el('quranSurahPicker').options[113].textContent, '114. An-Nas');
  hLazy.ctx.ensureQuranPickersPopulated();
  assert.strictEqual(hLazy.el('quranPagePicker').options.length, 604);
  assert.strictEqual(hLazy.el('quranSurahPicker').options.length, 114);

  // 5. Cache fitQuranMushafLines(): konsistensi revisits, reuse #quranSwipePeek (0 reflow), & invalidasi saat resize
  const hCache = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        priorJuzList: [1],
        manzilCursor: { kind: 'page', value: 1 },
        sabaqMode: 'one_page'
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  hCache.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);
  hCache.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();

  // Pindah ke Hal. 19 (full-page 15 baris) sebelum menyetel lebar scroll agar pengukuran awal Hal. 19 bisa diuji
  hCache.click('quranHeaderSearchBtn');
  hCache.pickCustomSelect('quranPagePicker', '19');
  const scrollEl = hCache.el('quranReaderScroll');
  scrollEl.clientWidth = 360;
  scrollEl.clientHeight = 700;

  let scrollWidthReads = 0;
  const lineWidths = new Array(15).fill(360);
  lineWidths[0] = 440;
  const attachWidthSpy = () => {
    const lines = hCache.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-ayah-line');
    lines.forEach((lineEl, idx) => {
      lineEl.clientWidth = 360;
      Object.defineProperty(lineEl, 'scrollWidth', {
        configurable: true,
        get() {
          scrollWidthReads += 1;
          return lineWidths[idx] ?? 360;
        }
      });
    });
  };
  attachWidthSpy();

  hCache.ctx.fitQuranMushafLines();
  assert.ok(scrollWidthReads > 0);
  const firstBase = hCache.el('quranAyahList').style['--quran-mushaf-base'];
  const firstFit = hCache.el('quranAyahList').style['--quran-mushaf-fit'];
  assert.ok(Number(firstFit) < 0.64);

  // Revisit & reuse pada #quranSwipePeek -> cache hit (0 pembacaan scrollWidth) & nilai CSS identik
  scrollWidthReads = 0;
  hCache.ctx.fitQuranMushafLines();
  hCache.ctx.fitQuranMushafLines(hCache.el('quranSwipePeek'), 19);
  assert.strictEqual(scrollWidthReads, 0);
  assert.strictEqual(hCache.el('quranSwipePeek').style['--quran-mushaf-base'], firstBase);
  assert.strictEqual(hCache.el('quranSwipePeek').style['--quran-mushaf-fit'], firstFit);

  // Resize (debounced 120ms, dipicu saat lebar berubah) membatalkan cache & mengukur ulang
  lineWidths[0] = 360;
  scrollWidthReads = 0;
  hCache.window.innerWidth = (hCache.window.innerWidth || 0) + 12;
  hCache.window.dispatchEvent({ type: 'resize' });
  hCache.flushTimeouts(150);
  assert.ok(scrollWidthReads > 0);
  assert.strictEqual(hCache.el('quranAyahList').style['--quran-mushaf-fit'], '0.64');

  // Invalidasi saat quranReader sedang tertutup juga membersihkan cache
  lineWidths[0] = 440;
  hCache.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  hCache.window.innerWidth = (hCache.window.innerWidth || 0) - 12;
  hCache.window.dispatchEvent({ type: 'resize' });
  hCache.flushTimeouts(150);
  scrollWidthReads = 0;
  hCache.ctx.fitQuranMushafLines();
  assert.ok(scrollWidthReads > 0);
  assert.ok(Number(hCache.el('quranAyahList').style['--quran-mushaf-fit']) < 0.64);

  // 6. syncQuranTargetPicker tidak membongkar <option> saat berpindah halaman dengan target sama,
  //    dan #quranPagePicker trigger disinkronkan saat #quranSearchOverlay dibuka.
  hCache.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  hCache.click('quranHeaderSearchBtn');
  hCache.pickCustomSelect('quranPagePicker', '9'); // Di dalam slice Manzil Juz 1 (Hal. 1–10)
  const firstTargetOptRef = hCache.el('quranTargetPicker').options[0];
  hCache.click('quranNextPageBtn'); // Hal. 10 (masih dalam slice Manzil 1–10)
  assert.strictEqual(hCache.el('quranTargetPicker').options[0], firstTargetOptRef);
  assert.strictEqual(hCache.el('quranTargetPicker')._cselectTrigger.classList.contains('is-selected'), true);
  hCache.click('quranNextPageBtn'); // Hal. 11 (di luar slice Manzil 1–10)
  assert.strictEqual(hCache.el('quranTargetPicker').options[0], firstTargetOptRef);
  assert.strictEqual(hCache.el('quranTargetPicker')._cselectTrigger.classList.contains('is-selected'), false);
  hCache.click('quranHeaderSearchBtn');
  assert.ok(hCache.el('quranPagePicker')._cselectTrigger.querySelector('.cselect-trigger-text').textContent.startsWith('Hal. 11 '));
});

test('84. [JADWAL PERF: IDLE PRE-WARM, FLAT SLEEP ZONE, TIME-GRID .is-single & FRAGMENT BATCH] Pre-Warm, CSS Optimizations & Render Tab Jadwal', () => {
  // 1. Verifikasi aturan CSS anti-stall pada Rutinitas.html terkompilasi
  const sleepZoneCss = htmlSource.match(/(?:^|\n)\s*\.day-block-sleep-zone\s*\{[\s\S]*?\}/);
  assert.ok(sleepZoneCss, '.day-block-sleep-zone CSS harus ada');
  assert.strictEqual(sleepZoneCss[0].includes('repeating-linear-gradient'), false);
  assert.ok(/background-color:\s*var\(--bg-hover\)/i.test(sleepZoneCss[0]));
  assert.ok(/\.day-block-sleep-zone\.is-sleep-morning\s*\{[^}]*border-right:/i.test(htmlSource));
  assert.ok(/\.day-block-sleep-zone\.is-sleep-night\s*\{[^}]*border-left:/i.test(htmlSource));

  const timeGridCss = htmlSource.match(/(?:^|\n)\s*\.routine-time-grid\s*\{[\s\S]*?\}/);
  assert.ok(timeGridCss && /repeat\(2,\s*minmax\(0,\s*1fr\)\)/i.test(timeGridCss[0]));
  assert.strictEqual(timeGridCss[0].includes('auto-fit'), false);
  assert.ok(/\.routine-time-grid\.is-single\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/i.test(htmlSource));
  assert.ok(/html\.low-end-device[\s\S]*?\.timeline-row[\s\S]*?html\.android-webview[\s\S]*?box-shadow:\s*none/i.test(htmlSource));

  // 2. Idle pre-warm membangun #dayBlockTrack & #unifiedTimelineList setelah boot saat visible
  const hPre = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  assert.strictEqual(hPre.el('dayBlockTrack').children.length, 0);
  assert.strictEqual(hPre.el('unifiedTimelineList').children.length, 0);
  hPre.flushTimeouts(500);
  assert.ok(hPre.el('dayBlockTrack').children.length > 0);
  assert.ok(hPre.el('unifiedTimelineList').children.length > 0);

  // Guard: jika tab tidak visible, idle pre-warm no-op
  const hHidden = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  hHidden.document.visibilityState = 'hidden';
  hHidden.flushTimeouts(500);
  assert.strictEqual(hHidden.el('dayBlockTrack').children.length, 0);
  assert.strictEqual(hHidden.el('unifiedTimelineList').children.length, 0);

  // Guard: jika pengguna sudah membuka tab Jadwal sebelum timer idle jalan, idle pre-warm no-op (tidak rebuild ulang DOM)
  const hEarly = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  hEarly.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  const firstRowBeforeIdle = hEarly.el('unifiedTimelineList').children[0];
  assert.ok(firstRowBeforeIdle);
  hEarly.flushTimeouts(500);
  assert.strictEqual(hEarly.el('unifiedTimelineList').children[0], firstRowBeforeIdle);

  // 3. .routine-time-grid.is-single pada baris 1-pil & dihilangkan pada baris 2-pil (shifted/skipped/muted),
  //    serta renderUnifiedScheduleTab() mereset/mengisi ulang #dayBlockTrack & #unifiedTimelineList secara bersih.
  const hGrid = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        customRoutines: [
          { id: 'on_time_blk', title: 'Tepat Waktu', anchor: { type: 'fixed', time: '09:00' }, windowMins: 30, durationMins: 30, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'strict_wall', title: 'Kuliah Ketat', anchor: { type: 'fixed', time: '14:00' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
          { id: 'shifted_blk', title: 'Bergeser Flex', anchor: { type: 'fixed', time: '14:15' }, windowMins: 30, durationMins: 30, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
          { id: 'skipped_blk', title: 'Dilewati Sibuk', anchor: { type: 'fixed', time: '14:20' }, windowMins: 20, durationMins: 20, isFlexible: false, conflictPolicy: 'skip_if_busy', daysOfWeek: [1], enabled: true },
          { id: 'muted_blk', title: 'Nonaktif Uji', anchor: { type: 'fixed', time: '16:00' }, windowMins: 30, durationMins: 30, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: false }
        ]
      }
    }
  });
  hGrid.ctx.renderUnifiedScheduleTab();
  const trackCount1 = hGrid.el('dayBlockTrack').children.length;
  const listCount1 = hGrid.el('unifiedTimelineList').children.length;
  assert.ok(trackCount1 > 0 && listCount1 >= 6);

  // Panggil kedua kalinya untuk memastikan reset + repopulasi bersih tanpa duplikasi node
  hGrid.ctx.renderUnifiedScheduleTab();
  assert.strictEqual(hGrid.el('dayBlockTrack').children.length, trackCount1);
  assert.strictEqual(hGrid.el('unifiedTimelineList').children.length, listCount1);

  const sleepZones = hGrid.el('dayBlockTrack').children.filter((el) => el.classList.contains('day-block-sleep-zone'));
  assert.strictEqual(sleepZones.length, 2);
  assert.strictEqual(sleepZones[0].classList.contains('is-sleep-morning'), true);
  assert.strictEqual(sleepZones[1].classList.contains('is-sleep-night'), true);

  const rowById = (id) => hGrid.el('unifiedTimelineList').children.find((r) => r.dataset && r.dataset.blockId === id);

  const onTimeGrid = rowById('on_time_blk').querySelector('.routine-time-grid');
  assert.strictEqual(onTimeGrid.classList.contains('is-single'), true);
  assert.strictEqual(onTimeGrid.querySelectorAll('.rt-pill').length, 1);

  const gateGrid = rowById('presleep_gate').querySelector('.routine-time-grid');
  assert.strictEqual(gateGrid.classList.contains('is-single'), true);
  assert.strictEqual(gateGrid.querySelectorAll('.rt-pill').length, 1);

  for (const twoPillId of ['shifted_blk', 'skipped_blk', 'muted_blk']) {
    const grid = rowById(twoPillId).querySelector('.routine-time-grid');
    assert.strictEqual(grid.classList.contains('is-single'), false, `${twoPillId} seharusnya tidak memakai .is-single`);
    assert.strictEqual(grid.querySelectorAll('.rt-pill').length, 2, `${twoPillId} harus memiliki 2 .rt-pill`);
  }
});

test('85. [PERF REGRESI] Memoization LRU buildDailySchedule, Skip Pengaturan Tersembunyi + Re-open Sistem & Polling Ringan Peringatan Audio', () => {
  // 1. Verifikasi LRU 4-entri buildDailySchedule: cache hit per (state, minute, ahead, isPreview) & invalidasi penuh
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  const st1 = h.getState();
  const dt0800 = new Date('2026-11-16T08:00:05+07:00');
  const dt0800SameMin = new Date('2026-11-16T08:00:59+07:00');
  const dt0801 = new Date('2026-11-16T08:01:00+07:00');
  const dtNextDay0800 = new Date('2026-11-17T08:00:00+07:00');

  const sA = h.ctx.buildDailySchedule(st1, dt0800, 0, false);
  const sB = h.ctx.buildDailySchedule(st1, dt0800SameMin, 0, false);
  assert.strictEqual(sB, sA);
  assert.strictEqual(h.ctx.buildDailySchedule(st1, dt0800), sA);

  const sMin = h.ctx.buildDailySchedule(st1, dt0801, 0, false);
  assert.notStrictEqual(sMin, sA);
  const sAhead = h.ctx.buildDailySchedule(st1, dt0800, 1, false);
  assert.notStrictEqual(sAhead, sA);
  const sPrev = h.ctx.buildDailySchedule(st1, dt0800, 0, true);
  assert.notStrictEqual(sPrev, sA);

  // Sentuh kembali sA agar menjadi MRU sebelum menambah entri ke-5 (dtNextDay0800) yang menggeser sMin keluar dari LRU 4-entri
  assert.strictEqual(h.ctx.buildDailySchedule(st1, dt0800, 0, false), sA);
  const sNextDay = h.ctx.buildDailySchedule(st1, dtNextDay0800, 0, false);
  assert.notStrictEqual(sNextDay, sA);
  assert.strictEqual(h.ctx.buildDailySchedule(st1, dt0800, 0, false), sA);
  assert.notStrictEqual(h.ctx.buildDailySchedule(st1, dt0801, 0, false), sMin);

  // Perubahan state mereferensikan objek baru & menginvalidasi cache; input non-objek tidak masuk cache
  h.engine.setState({ sabaqFrozen: !st1.sabaqFrozen });
  const st2 = h.getState();
  assert.notStrictEqual(st2, st1);
  const sNewState = h.ctx.buildDailySchedule(st2, dt0800, 0, false);
  assert.notStrictEqual(sNewState, sA);
  assert.strictEqual(h.ctx.buildDailySchedule(st2, dt0800SameMin, 0, false), sNewState);

  const sNull1 = h.ctx.buildDailySchedule(null, dt0800, 0, false);
  const sNull2 = h.ctx.buildDailySchedule(null, dt0800, 0, false);
  assert.notStrictEqual(sNull1, sNull2);

  // 2. Skip rebuild panel pengaturan saat #settingsOverlay tertutup + refresh penuh saat Sistem dibuka kembali meski dirty=false
  let lockEnabled = false;
  let exactAllowed = false;
  let alarmAudioWarn = '';
  let lockCheckCalls = 0;
  let exactCheckCalls = 0;
  let notifCheckCalls = 0;
  let warnCalls = 0;

  const hSys = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    androidBridge: {
      isSystemDarkMode: () => false,
      setSystemTheme: () => {},
      updateLockScreen: () => {},
      isLockScreenSurfaceEnabled: () => { lockCheckCalls += 1; return lockEnabled; },
      canScheduleExactAlarms: () => { exactCheckCalls += 1; return exactAllowed; },
      canPostNotifications: () => { notifCheckCalls += 1; return true; },
      getAlarmAudioWarning: () => { warnCalls += 1; return alarmAudioWarn; },
      isAlarmVolumeZero: () => { warnCalls += 1; return Boolean(alarmAudioWarn); }
    }
  });
  lockCheckCalls = 0;
  exactCheckCalls = 0;
  notifCheckCalls = 0;
  warnCalls = 0;

  assert.strictEqual(hSys.el('settingsOverlay').classList.contains('hidden'), true);
  assert.strictEqual(hSys.el('unifiedTimelineList').children.length, 0);
  assert.strictEqual(hSys.el('hifzCorpusListBox').children.length, 0);

  // Aksi di Beranda saat pengaturan tertutup tidak membangun panel tersembunyi atau memanggil bridge surface check
  hSys.click('primaryActionBtn');
  hSys.click('dawnStepPassBtn');
  assert.strictEqual(hSys.el('unifiedTimelineList').children.length, 0);
  assert.strictEqual(hSys.el('hifzCorpusListBox').children.length, 0);
  assert.strictEqual(lockCheckCalls, 0);
  assert.strictEqual(exactCheckCalls, 0);

  // Buka Jadwal & Hafalan sekali, lalu tutup kembali ke Beranda
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  const timelineRow0 = hSys.el('unifiedTimelineList').children[0];
  assert.ok(timelineRow0);
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  const corpusChild0 = hSys.el('hifzCorpusListBox').children[0];
  assert.ok(corpusChild0);
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Aksi di Beranda & panggilan langsung syncSettingsDrawerUI() saat tertutup tidak membangun ulang node panel
  hSys.click('primaryActionBtn');
  hSys.engine.syncSettingsDrawerUI();
  assert.strictEqual(hSys.el('unifiedTimelineList').children[0], timelineRow0);
  assert.strictEqual(hSys.el('hifzCorpusListBox').children[0], corpusChild0);
  assert.strictEqual(lockCheckCalls, 0);
  assert.strictEqual(exactCheckCalls, 0);

  // Membuka Jadwal setelah kotor membangun ulang DOM; membuka Hafalan setelah START_TIMER memakai cache korpus karena Sabqi/Manzil tidak berubah
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.notStrictEqual(hSys.el('unifiedTimelineList').children[0], timelineRow0);
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(hSys.el('hifzCorpusListBox').children[0], corpusChild0);

  // Mengubah memorizedUnits / priorJuzList saat pengaturan tertutup menandai kotor tanpa rebuild, lalu membangun ulang #hifzCorpusListBox saat Hafalan dibuka kembali
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  hSys.engine.setState({ memorizedUnits: [tFullPages(hSys, 1, 1, 'sabqi', 0)] });
  assert.strictEqual(hSys.el('hifzCorpusListBox').children[0], corpusChild0);
  assert.strictEqual(lockCheckCalls, 0);
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  const corpusSabqi1 = hSys.el('hifzCorpusListBox').children[0];
  assert.notStrictEqual(corpusSabqi1, corpusChild0);

  hSys.click('btnShowManzilList');
  const corpusManzilEmpty = hSys.el('hifzCorpusListBox').children[0];
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  hSys.engine.dispatch({ type: 'UPDATE_PRIOR_JUZ', priorJuzList: [1] });
  assert.strictEqual(hSys.el('hifzCorpusListBox').children[0], corpusManzilEmpty);
  assert.strictEqual(lockCheckCalls, 0);
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.notStrictEqual(hSys.el('hifzCorpusListBox').children[0], corpusManzilEmpty);

  // Masuk Sistem -> membersihkan dirtySettingsPanels.system dan memanggil syncAndroidSurfacePreferences()
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(lockCheckCalls, 1);
  assert.strictEqual(exactCheckCalls, 1);
  assert.strictEqual(hSys.el('openExactAlarmSettingsBtn').classList.contains('hidden'), false);
  assert.strictEqual(hSys.el('toggleLockScreenSurfaceBtn').textContent, 'TAMPIL DI LAYAR KUNCI · NONAKTIF');

  // Tutup ke Beranda tanpa mutasi state (dirtySettingsPanels.system tetap false), ubah izin mock, lalu buka kembali Sistem
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  lockEnabled = true;
  exactAllowed = true;
  lockCheckCalls = 0;
  exactCheckCalls = 0;

  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(lockCheckCalls, 1);
  assert.strictEqual(exactCheckCalls, 1);
  assert.strictEqual(hSys.el('openExactAlarmSettingsBtn').classList.contains('hidden'), true);
  assert.strictEqual(hSys.el('toggleLockScreenSurfaceBtn').textContent, 'TAMPIL DI LAYAR KUNCI · AKTIF');

  // Pindah tab internal Sistem -> Jadwal -> Sistem tanpa mutasi state juga tetap menyegarkan permukaan Sistem
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  exactAllowed = false;
  lockCheckCalls = 0;
  exactCheckCalls = 0;
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(lockCheckCalls, 1);
  assert.strictEqual(exactCheckCalls, 1);
  assert.strictEqual(hSys.el('openExactAlarmSettingsBtn').classList.contains('hidden'), false);

  // 3. tickHeartbeat() di tab Sistem tidak melakukan polling bridge; syncAlarmAudioWarningOnly() hanya memanggil getAlarmAudioWarning()
  //    tanpa check surface/permission lain, serta hanya memutasi DOM ketika teks atau visibilitas berubah
  const hintEl = hSys.el('alarmVolumeZeroHint');
  const origHintToggle = hintEl.classList.toggle;
  let hintToggleCalls = 0;
  hintEl.classList.toggle = (cls, force) => {
    hintToggleCalls += 1;
    return origHintToggle(cls, force);
  };

  lockCheckCalls = 0;
  exactCheckCalls = 0;
  notifCheckCalls = 0;
  warnCalls = 0;

  alarmAudioWarn = 'Volume Media & Alarm 0/bisu. Naikkan volume agar alarm terdengar.';
  hSys.tick();
  assert.strictEqual(warnCalls, 0);
  assert.strictEqual(lockCheckCalls, 0);
  assert.strictEqual(exactCheckCalls, 0);
  assert.strictEqual(notifCheckCalls, 0);

  hSys.ctx.syncAlarmAudioWarningOnly();
  assert.strictEqual(warnCalls, 1);
  assert.strictEqual(lockCheckCalls, 0);
  assert.strictEqual(exactCheckCalls, 0);
  assert.strictEqual(notifCheckCalls, 0);
  assert.strictEqual(hintToggleCalls, 1);
  assert.strictEqual(hintEl.classList.contains('hidden'), false);
  assert.strictEqual(hintEl.textContent, alarmAudioWarn);

  // Pemanggilan berikutnya dengan peringatan identik: tidak memicu classList.toggle lagi
  hSys.ctx.syncAlarmAudioWarningOnly();
  assert.strictEqual(warnCalls, 2);
  assert.strictEqual(hintToggleCalls, 1);
  assert.strictEqual(lockCheckCalls, 0);
  assert.strictEqual(exactCheckCalls, 0);

  // Perubahan teks peringatan ke mode senyap tanpa mengubah status hidden
  alarmAudioWarn = 'Mode Senyap/Getar aktif. Pastikan alarm tidak dibisukan.';
  hSys.ctx.syncAlarmAudioWarningOnly();
  assert.strictEqual(warnCalls, 3);
  assert.strictEqual(hintToggleCalls, 1);
  assert.strictEqual(hintEl.textContent, alarmAudioWarn);

  // Peringatan hilang -> menyembunyikan hint sekali saja
  alarmAudioWarn = '';
  hSys.ctx.syncAlarmAudioWarningOnly();
  assert.strictEqual(warnCalls, 4);
  assert.strictEqual(hintToggleCalls, 2);
  assert.strictEqual(hintEl.classList.contains('hidden'), true);
  hSys.ctx.syncAlarmAudioWarningOnly();
  assert.strictEqual(warnCalls, 5);
  assert.strictEqual(hintToggleCalls, 2);

  // syncAndroidSurfacePreferences() penuh tetap memanggil check permukaan lain saat dipanggil langsung
  hSys.ctx.syncAndroidSurfacePreferences();
  assert.strictEqual(lockCheckCalls, 1);
  assert.strictEqual(exactCheckCalls, 1);

  // Saat pindah ke tab lain (bukan Sistem), tickHeartbeat tidak memanggil check audio alarm
  warnCalls = 0;
  hSys.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  hSys.tick();
  assert.strictEqual(warnCalls, 0);

  // Fallback isAlarmVolumeZero() ketika bridge tidak menyediakan getAlarmAudioWarning()
  let volZero = false;
  let volLockCalls = 0;
  let volExactCalls = 0;
  let volZeroCalls = 0;
  const hVol = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    androidBridge: {
      isSystemDarkMode: () => false,
      setSystemTheme: () => {},
      updateLockScreen: () => {},
      isLockScreenSurfaceEnabled: () => { volLockCalls += 1; return false; },
      canScheduleExactAlarms: () => { volExactCalls += 1; return true; },
      isAlarmVolumeZero: () => { volZeroCalls += 1; return volZero; }
    }
  });
  hVol.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(hVol.el('alarmVolumeZeroHint').classList.contains('hidden'), true);
  volLockCalls = 0;
  volExactCalls = 0;
  volZeroCalls = 0;

  volZero = true;
  hVol.ctx.syncAlarmAudioWarningOnly();
  assert.strictEqual(volZeroCalls, 1);
  assert.strictEqual(volLockCalls, 0);
  assert.strictEqual(volExactCalls, 0);
  assert.strictEqual(hVol.el('alarmVolumeZeroHint').classList.contains('hidden'), false);
  assert.ok(hVol.el('alarmVolumeZeroHint').textContent.includes('Volume Alarm Android sedang 0'));

  volZero = false;
  hVol.ctx.syncAlarmAudioWarningOnly();
  assert.strictEqual(volZeroCalls, 2);
  assert.strictEqual(volLockCalls, 0);
  assert.strictEqual(volExactCalls, 0);
  assert.strictEqual(hVol.el('alarmVolumeZeroHint').classList.contains('hidden'), true);
});

test('86. [HIFZ-MUSHAF HIDE & REVEAL] Flow B Header/Dock Swap, Escape/Close Restorasi, A/Rosette, +1/</>, Capsule/Blank + Sorotan, Persistensi Halaman Sama & Reset Swipe Peek', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        primarySubStep: 2,
        sabaqMode: 'half_page',
        memorizedUnits: [
          { kind: 'line', startLineIdx: 1, endLineIdx: 323, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' }
        ]
      }
    },
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 0. Audit CSS: pastikan tidak memakai opacity: 0, tetap pakai color: transparent, dan menjaga sorotan .is-current / .is-current-line di Kapsul & Kosong
  assert.strictEqual(/\.is-hifz-hidden[\s\S]*?opacity:\s*0/i.test(htmlSource), false);
  assert.ok(/\.quran-ayah-list\.is-hifz-masked\s+\.quran-word\.is-hifz-hidden\s*\{[^}]*color:\s*transparent\s*!important/i.test(htmlSource));
  assert.ok(/\.quran-ayah-list\.is-hifz-masked\.is-hifz-capsule\s+\.quran-word\.is-hifz-hidden\.is-current,\s*\.quran-ayah-list\.is-hifz-masked\.is-hifz-capsule\s+\.quran-mushaf-line\.is-current-line\s+\.quran-word\.is-hifz-hidden\s*\{[^}]*background-color:\s*var\(--accent-border\)/i.test(htmlSource));

  const bottomDock = h.document.querySelector('.bottom-nav-dock');
  const hifzDock = h.el('quranHifzDock');
  const toggleBtn = h.el('quranHifzToggleBtn');
  const styleBtn = h.el('quranHifzStyleBtn');
  const nextAyahBtn = h.el('quranHifzNextAyahBtn');
  const revealWordBtn = h.el('quranHifzRevealWordBtn');
  const prevAyahBtn = h.el('quranHifzPrevAyahBtn');
  const modeBtn = h.el('quranHifzModeBtn');
  const listEl = h.el('quranAyahList');

  // Verifikasi urutan 5 tombol tepat di dalam #quranHifzDock
  const dockPill = hifzDock.querySelector('.floating-pill-nav');
  assert.deepStrictEqual(
    dockPill.children.map((c) => c.id),
    ['quranHifzStyleBtn', 'quranHifzNextAyahBtn', 'quranHifzRevealWordBtn', 'quranHifzPrevAyahBtn', 'quranHifzModeBtn']
  );

  // Buka reader di Hal. 23 Bawah (Baris 9–15: 2:150 terbelah B8-B9 dengan B9 .is-current, B10-B15 .is-current-line)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(getQuranDisplayedPage(h), '23');

  // 1. Flow B Normal Mode (Book Open)
  assert.strictEqual(toggleBtn.getAttribute('aria-pressed'), 'false');
  assert.strictEqual(toggleBtn.classList.contains('is-active'), false);
  assert.strictEqual(toggleBtn.querySelector('.is-book-open').classList.contains('hidden'), false);
  assert.strictEqual(toggleBtn.querySelector('.is-book-closed').classList.contains('hidden'), true);
  assert.strictEqual(bottomDock.classList.contains('hidden'), false);
  assert.strictEqual(h.el('appBottomNav').classList.contains('hidden'), false);
  assert.strictEqual(hifzDock.classList.contains('hidden'), true);
  assert.strictEqual(listEl.classList.contains('is-hifz-masked'), false);

  // Klik #quranHifzToggleBtn -> Hidden Mode ON (Book Closed)
  h.click('quranHifzToggleBtn');
  assert.strictEqual(toggleBtn.getAttribute('aria-pressed'), 'true');
  assert.strictEqual(toggleBtn.classList.contains('is-active'), true);
  assert.strictEqual(toggleBtn.querySelector('.is-book-open').classList.contains('hidden'), true);
  assert.strictEqual(toggleBtn.querySelector('.is-book-closed').classList.contains('hidden'), false);
  assert.strictEqual(bottomDock.classList.contains('hidden'), true);
  assert.strictEqual(h.el('appBottomNav').classList.contains('hidden'), true);
  assert.strictEqual(hifzDock.classList.contains('hidden'), false);
  assert.strictEqual(listEl.classList.contains('is-hifz-masked'), true);
  assert.strictEqual(listEl.classList.contains('is-hifz-capsule'), true);
  assert.strictEqual(listEl.classList.contains('is-hifz-blank'), false);

  // Escape saat Search Overlay terbuka di Hidden Mode -> tutup search, tetap di Hidden Mode; Escape ke-2 -> keluar Hidden Mode; Escape ke-3 -> tutup reader
  h.click('quranHeaderSearchBtn');
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), false);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('quranSearchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), false);
  assert.strictEqual(toggleBtn.getAttribute('aria-pressed'), 'true');

  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), false);
  assert.strictEqual(toggleBtn.getAttribute('aria-pressed'), 'false');
  assert.strictEqual(bottomDock.classList.contains('hidden'), false);
  assert.strictEqual(hifzDock.classList.contains('hidden'), true);
  assert.strictEqual(listEl.classList.contains('is-hifz-masked'), false);

  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), true);

  // Re-open, aktifkan Hidden Mode, lalu tutup via navigasi Beranda -> harus memulihkan .bottom-nav-dock cleanly
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  h.click('quranHifzToggleBtn');
  assert.strictEqual(bottomDock.classList.contains('hidden'), true);
  h.click('quranHeaderSearchBtn');
  h.click('quranSearchCloseBtn');
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), true);
  assert.strictEqual(bottomDock.classList.contains('hidden'), false);
  assert.strictEqual(h.el('appBottomNav').classList.contains('hidden'), false);
  assert.strictEqual(hifzDock.classList.contains('hidden'), true);
  assert.strictEqual(toggleBtn.getAttribute('aria-pressed'), 'false');

  // 2. Uji Open-Book default ke ayat pertama halaman tanpa kemampuan tekan marker, header Closed-Book dinamis, & tap-to-override
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  // Buka Hal. 23 penuh via pemilih halaman agar defaultnya ayat pertama (2:146)
  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '23');
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:146');

  // Di mode Open-Book: seluruh .quran-verse-marker nonaktif, dan menekan marker/kata tidak mengubah header
  const openMarkers23 = listEl.querySelectorAll('.quran-verse-marker');
  assert.strictEqual(openMarkers23.every((m) => m.disabled === true), true);
  openMarkers23[3].click();
  openMarkers23[3].dispatchEvent({ type: 'click', target: openMarkers23[3] });
  listEl.querySelectorAll('.quran-word')[6].click();
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:146');

  // Aktifkan Closed-Book (mode A): marker aktif, header menampilkan ayat pertama yg masih tersembunyi (2:148 karena 2:146 & 2:147 hanya 2 kata)
  h.click('quranHifzToggleBtn');
  assert.strictEqual(openMarkers23.every((m) => m.disabled === false), true);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:148');

  const getAyahWords = (s, a) => listEl.querySelectorAll(`.quran-word[data-surah="${s}"][data-ayah="${a}"]`)
    .sort((x, y) => Number(x.dataset.ayahWordIdx) - Number(y.dataset.ayahWordIdx));
  const countHiddenWords = (s, a) => getAyahWords(s, a).filter((w) => w.classList.contains('is-hifz-hidden')).length;

  assert.deepStrictEqual(getAyahWords(2, 146).map((w) => w.dataset.ayahWordIdx), ['0', '1']);
  assert.deepStrictEqual(getAyahWords(2, 149).map((w) => w.dataset.ayahWordIdx), ['0', '1', '2', '3', '4']);
  assert.deepStrictEqual(getAyahWords(2, 150).map((w) => w.dataset.ayahWordIdx), ['0', '1', '2']);

  // Semua marker ayat tidak pernah disembunyikan
  const markers23 = listEl.querySelectorAll('.quran-verse-marker');
  assert.strictEqual(markers23.length, 8);
  assert.strictEqual(markers23.some((m) => m.classList.contains('is-hifz-hidden')), false);

  // Sorotan target .is-current dan .is-current-line tetap utuh pada kata tersembunyi
  const p23Lines = listEl.querySelectorAll('.quran-mushaf-line');
  assert.strictEqual(p23Lines[7].classList.contains('is-current-line'), false);
  assert.strictEqual(p23Lines[8].classList.contains('is-current-line'), true);
  assert.strictEqual(p23Lines[8].querySelectorAll('.quran-word.is-current.is-hifz-hidden').length, 1);
  assert.strictEqual(p23Lines[9].classList.contains('is-current-line'), true);
  assert.strictEqual(p23Lines[10].classList.contains('is-current-line'), true);
  assert.strictEqual(p23Lines[10].querySelectorAll('.quran-word.is-current.is-hifz-hidden').length, 1);

  // Mode A awal: 2:146 & 2:147 (2 kata) sudah terlihat semua; 2:148 (1 tersembunyi), 2:149 (3 tersembunyi), 2:150..2:153 (masing-masing 1 tersembunyi)
  assert.strictEqual(countHiddenWords(2, 146), 0);
  assert.strictEqual(countHiddenWords(2, 147), 0);
  assert.strictEqual(countHiddenWords(2, 148), 1);
  assert.strictEqual(countHiddenWords(2, 149), 3);
  assert.strictEqual(countHiddenWords(2, 150), 1);
  assert.strictEqual(prevAyahBtn.disabled, true);
  assert.strictEqual(nextAyahBtn.disabled, false);
  assert.strictEqual(revealWordBtn.disabled, false);

  // 3. Stepping +1, < (Advance 1 Ayah), > (Rewind 1 Ayah) + ambang header
  h.click('quranHifzRevealWordBtn'); // +1 melewati 2:146 & 2:147, membuka 2:148 sepenuhnya -> header maju ke 2:149
  assert.strictEqual(countHiddenWords(2, 148), 0);
  assert.strictEqual(countHiddenWords(2, 149), 3);
  assert.strictEqual(prevAyahBtn.disabled, false);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:149');

  h.click('quranHifzRevealWordBtn'); // +1 membuka kata ke-3 pada 2:149 (sisa 2 tersembunyi) -> header TETAP 2:149
  assert.strictEqual(countHiddenWords(2, 149), 2);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:149');

  h.click('quranHifzNextAyahBtn'); // < menuntaskan sisa kata 2:149 -> header maju ke 2:150
  assert.strictEqual(countHiddenWords(2, 149), 0);
  assert.strictEqual(countHiddenWords(2, 150), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:150');

  h.click('quranHifzRevealWordBtn'); // +1 menuntaskan kata terbelah 2:150 di Baris 9 -> header maju ke 2:151
  assert.strictEqual(countHiddenWords(2, 150), 0);
  assert.strictEqual(countHiddenWords(2, 151), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:151');

  const hifzModePopover = h.el('quranHifzModePopover');
  const pickHifzMode = (mode) => {
    h.click('quranHifzModeBtn');
    assert.strictEqual(hifzModePopover.classList.contains('hidden'), false);
    assert.strictEqual(modeBtn.getAttribute('aria-expanded'), 'true');
    const opt = hifzModePopover.querySelectorAll('.quran-hifz-mode-opt').find((el) => el.dataset.hifzMode === mode);
    assert.ok(opt, `Missing hifz mode option: ${mode}`);
    opt.click();
    assert.strictEqual(hifzModePopover.classList.contains('hidden'), true);
    assert.strictEqual(modeBtn.getAttribute('aria-expanded'), 'false');
  };

  // Both icon selectors are ALWAYS active green
  assert.strictEqual(styleBtn.classList.contains('is-toggle-active'), true);
  assert.strictEqual(modeBtn.classList.contains('is-toggle-active'), true);

  // Escape closes floating mode popover first before exiting Hidden Mode
  h.click('quranHifzModeBtn');
  assert.strictEqual(hifzModePopover.classList.contains('hidden'), false);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(hifzModePopover.classList.contains('hidden'), true);
  assert.strictEqual(toggleBtn.getAttribute('aria-pressed'), 'true');

  // Beralih ke Mode ۝ (marker_only): ayat yang sudah dibuka penuh (2:148, 2:149, 2:150) tetap terbuka; ayat dasar berubah 2 -> 0
  pickHifzMode('marker_only');
  assert.strictEqual(modeBtn.classList.contains('is-toggle-active'), true);
  assert.strictEqual(modeBtn.querySelector('.quran-hifz-mode-letter').classList.contains('hidden'), true);
  assert.strictEqual(modeBtn.querySelector('.is-mode-rosette').classList.contains('hidden'), false);
  assert.strictEqual(modeBtn.querySelector('.is-mode-blank').classList.contains('hidden'), true);
  assert.strictEqual(listEl.classList.contains('is-hifz-blank-mode'), false);
  assert.strictEqual(JSON.parse(h.storageMap.get('rutinitas_quran_reader_v1')).hifzMode, 'marker_only');
  assert.strictEqual(countHiddenWords(2, 146), 2);
  assert.strictEqual(countHiddenWords(2, 147), 2);
  assert.strictEqual(countHiddenWords(2, 148), 0);
  assert.strictEqual(countHiddenWords(2, 149), 0);
  assert.strictEqual(countHiddenWords(2, 150), 0);
  assert.strictEqual(countHiddenWords(2, 151), 3);
  assert.strictEqual(markers23.some((m) => m.classList.contains('is-hifz-hidden')), false);

  // Beralih ke Mode Blank: menyembunyikan kata & marker ayat yang belum terbuka penuh, dan tetap menyimpan preferensi
  pickHifzMode('blank');
  assert.strictEqual(modeBtn.classList.contains('is-toggle-active'), true);
  assert.strictEqual(modeBtn.querySelector('.quran-hifz-mode-letter').classList.contains('hidden'), true);
  assert.strictEqual(modeBtn.querySelector('.is-mode-rosette').classList.contains('hidden'), true);
  assert.strictEqual(modeBtn.querySelector('.is-mode-blank').classList.contains('hidden'), false);
  assert.strictEqual(listEl.classList.contains('is-hifz-blank-mode'), true);
  assert.strictEqual(JSON.parse(h.storageMap.get('rutinitas_quran_reader_v1')).hifzMode, 'blank');
  assert.strictEqual(markers23[0].classList.contains('is-hifz-marker-revealed'), false); // 2:146 tersembunyi
  assert.strictEqual(markers23[2].classList.contains('is-hifz-marker-revealed'), true);  // 2:148 sudah terbuka penuh

  // Kembali ke Mode A: 2:148..2:150 tetap terbuka, ayat dasar kembali ke 2 kata awal
  pickHifzMode('two_words');
  assert.strictEqual(modeBtn.classList.contains('is-toggle-active'), true);
  assert.strictEqual(listEl.classList.contains('is-hifz-blank-mode'), false);
  assert.strictEqual(JSON.parse(h.storageMap.get('rutinitas_quran_reader_v1')).hifzMode, 'two_words');
  assert.strictEqual(countHiddenWords(2, 146), 0);
  assert.strictEqual(countHiddenWords(2, 147), 0);
  assert.strictEqual(countHiddenWords(2, 148), 0);
  assert.strictEqual(countHiddenWords(2, 149), 0);
  assert.strictEqual(countHiddenWords(2, 150), 0);
  assert.strictEqual(countHiddenWords(2, 151), 1);

  // Uji > rewind parsial lalu ayah sebelumnya
  h.click('quranHifzNextAyahBtn'); // buka 2:151 penuh
  h.click('quranHifzPrevAyahBtn'); // tutup kembali 2:151 ke dasar (1 tersembunyi)
  assert.strictEqual(countHiddenWords(2, 151), 1);
  assert.strictEqual(countHiddenWords(2, 150), 0);

  h.click('quranHifzPrevAyahBtn'); // tutup 2:150
  h.click('quranHifzPrevAyahBtn'); // tutup 2:149
  h.click('quranHifzPrevAyahBtn'); // tutup 2:148 -> kembali ke nol ekstra
  assert.strictEqual(prevAyahBtn.disabled, true);

  // Buka 2:148 penuh & 2:149 parsial (3/5), lalu pastikan > mundur ke 2:149 dulu baru 2:148
  h.click('quranHifzNextAyahBtn'); // buka 2:148
  h.click('quranHifzRevealWordBtn'); // 2:149 jadi 3/5 (2 tersembunyi)
  assert.strictEqual(countHiddenWords(2, 148), 0);
  assert.strictEqual(countHiddenWords(2, 149), 2);
  h.click('quranHifzPrevAyahBtn'); // mundurkan 2:149 yang parsial kembali ke dasar (3 tersembunyi)
  assert.strictEqual(countHiddenWords(2, 149), 3);
  assert.strictEqual(countHiddenWords(2, 148), 0);

  // 4. Gaya Kapsul <-> Kosong & Buku Terbuka <-> Buku Tertutup pada halaman sama menjaga progres buka
  h.click('quranHifzRevealWordBtn'); // 2:149 jadi 3/5 (2 tersembunyi), 2:148 tetap terbuka
  h.click('quranHifzStyleBtn');
  assert.strictEqual(styleBtn.getAttribute('aria-pressed'), 'true');
  assert.strictEqual(styleBtn.classList.contains('is-toggle-active'), true);
  assert.strictEqual(JSON.parse(h.storageMap.get('rutinitas_quran_reader_v1')).hifzStyle, 'blank');
  assert.strictEqual(listEl.classList.contains('is-hifz-capsule'), false);
  assert.strictEqual(listEl.classList.contains('is-hifz-blank'), true);
  assert.strictEqual(countHiddenWords(2, 148), 0);
  assert.strictEqual(countHiddenWords(2, 149), 2);
  assert.strictEqual(p23Lines[8].querySelectorAll('.quran-word.is-current.is-hifz-hidden').length, 1);

  h.click('quranHifzToggleBtn'); // Book Open -> seluruh kata terlihat
  assert.strictEqual(listEl.classList.contains('is-hifz-masked'), false);
  assert.strictEqual(countHiddenWords(2, 149), 0);
  h.click('quranHifzToggleBtn'); // Book Closed pada Hal. 23 sama -> progres 2:148 & 2:149 tetap terjaga!
  assert.strictEqual(listEl.classList.contains('is-hifz-masked'), true);
  assert.strictEqual(listEl.classList.contains('is-hifz-blank'), true);
  assert.strictEqual(countHiddenWords(2, 148), 0);
  assert.strictEqual(countHiddenWords(2, 149), 2);

  // 4b. Tap-to-override pada marker, kapsul tersembunyi, kata terlihat (mundur/maju), & gaya Blank
  // Ketuk marker 2:152 -> buka semua hingga 2:152 penuh, tutup 2:153 ke dasar, header = 2:153
  markers23[6].click();
  assert.strictEqual(countHiddenWords(2, 151), 0);
  assert.strictEqual(countHiddenWords(2, 152), 0);
  assert.strictEqual(countHiddenWords(2, 153), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:153');

  // Ketuk mundur pada kata ke-4 (idx 3, sudah terbuka!) pada 2:149 -> 2:149 menyisakan 1 tersembunyi, 2:150..2:153 tertutup kembali, header = 2:149
  getAyahWords(2, 149)[3].click();
  assert.strictEqual(countHiddenWords(2, 148), 0);
  assert.strictEqual(countHiddenWords(2, 149), 1);
  assert.strictEqual(countHiddenWords(2, 150), 1);
  assert.strictEqual(countHiddenWords(2, 152), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:149');

  // Ketuk area kata tersembunyi (Blank) pada kata ke-3 (idx 2) pada 2:151 -> buka semua hingga 2:151 penuh, header maju ke 2:152
  getAyahWords(2, 151)[2].click();
  assert.strictEqual(countHiddenWords(2, 149), 0);
  assert.strictEqual(countHiddenWords(2, 150), 0);
  assert.strictEqual(countHiddenWords(2, 151), 0);
  assert.strictEqual(countHiddenWords(2, 152), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:152');

  // Ketuk mundur ke kata dasar (idx 1) pada 2:148 -> seluruh 2:148..2:153 kembali ke dasar, header = 2:148, > disabled
  getAyahWords(2, 148)[1].click();
  assert.strictEqual(countHiddenWords(2, 148), 1);
  assert.strictEqual(countHiddenWords(2, 149), 3);
  assert.strictEqual(prevAyahBtn.disabled, true);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:148');

  // Selesaikan seluruh sisa ayat pada Hal. 23 -> tombol < dan +1 otomatis disabled, header berhenti di ayat terakhir (2:153)
  for (let guard = 0; guard < 10 && !nextAyahBtn.disabled; guard += 1) {
    h.click('quranHifzNextAyahBtn');
  }
  assert.strictEqual(nextAyahBtn.disabled, true);
  assert.strictEqual(revealWordBtn.disabled, true);
  assert.strictEqual(prevAyahBtn.disabled, false);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:153');

  // Keluar ke Open-Book pada halaman sama -> header kembali ke ayat pertama halaman (2:146), dan lastRead tetap 2:146
  h.click('quranHifzToggleBtn');
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:146');
  assert.deepStrictEqual(JSON.parse(h.storageMap.get('rutinitas_quran_reader_v1')).lastRead, { surah: 2, ayah: 146 });
  h.click('quranHifzToggleBtn');
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 23 · Al-Baqarah 2:153');

  // 5. Geser (Swipe) Hal. 23 -> Hal. 22 (prev RTL): #quranSwipePeek harus ikut tersembunyi dengan gaya aktif (Blank), lalu Hal. 22 mulai bersih dari 0 ekstra
  const scrollEl = h.el('quranReaderScroll');
  const peekEl = h.el('quranSwipePeek');
  scrollEl.clientWidth = 360;
  scrollEl.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 300, clientY: 240 }], timeStamp: 1000 });
  scrollEl.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 170, clientY: 242 }], timeStamp: 1040 });
  assert.strictEqual(peekEl.classList.contains('hidden'), false);
  assert.strictEqual(peekEl.classList.contains('is-hifz-masked'), true);
  assert.strictEqual(peekEl.classList.contains('is-hifz-blank'), true);
  assert.strictEqual(peekEl.querySelectorAll('.quran-word.is-hifz-hidden').length, 4);
  scrollEl.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 170, clientY: 242 }], timeStamp: 1080 });
  h.flushTimeouts(250);

  assert.strictEqual(h.el('quranPagePicker').value, '22');
  assert.strictEqual(prevAyahBtn.disabled, true);
  assert.strictEqual(nextAyahBtn.disabled, false);
  assert.strictEqual(countHiddenWords(2, 142), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 22 · Al-Baqarah 2:142');

  // 6. Halaman dengan surah_name + basmallah (Hal. 2 dan Hal. 604) tidak menyembunyikan judul surah, basmalah, atau marker ayat;
  //    dan pada ayat 1 kata di mode ۝ yang sudah dibuka penuh tetap terlihat setelah bolak-balik ۝ -> A -> ۝.
  h.click('quranHifzStyleBtn'); // kembali ke Kapsul
  pickHifzMode('marker_only'); // ke mode ۝ (marker_only)
  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '2');
  assert.strictEqual(listEl.querySelectorAll('.quran-surah-heading .is-hifz-hidden, .quran-basmala.is-hifz-hidden, .quran-verse-marker.is-hifz-hidden').length, 0);
  assert.strictEqual(countHiddenWords(2, 1), 1);
  assert.strictEqual(countHiddenWords(2, 2), 1);

  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 2 · Al-Baqarah 2:1');
  h.click('quranHifzRevealWordBtn'); // buka 2:1 (1 kata) penuh di mode ۝ -> header maju ke 2:2
  assert.strictEqual(countHiddenWords(2, 1), 0);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 2 · Al-Baqarah 2:2');
  pickHifzMode('two_words'); // ke A -> semua ayat 1-kata tampil; header berhenti di ayat terakhir (2:5)
  assert.strictEqual(nextAyahBtn.disabled, true);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 2 · Al-Baqarah 2:5');
  pickHifzMode('marker_only'); // kembali ke ۝ -> 2:1 yang sudah tuntas tetap terlihat, 2:2..2:5 kembali tersembunyi, header = 2:2
  assert.strictEqual(countHiddenWords(2, 1), 0);
  assert.strictEqual(countHiddenWords(2, 2), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 2 · Al-Baqarah 2:2');
  // Ketuk marker 2:3 di mode ۝ -> buka 2:1..2:3, sembunyikan 2:4..2:5, header = 2:4; lalu ketuk kata 0 pada 2:1 -> mundur ke 2:2
  const markersPg2 = listEl.querySelectorAll('.quran-verse-marker');
  markersPg2[2].click();
  assert.strictEqual(countHiddenWords(2, 3), 0);
  assert.strictEqual(countHiddenWords(2, 4), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 2 · Al-Baqarah 2:4');
  getAyahWords(2, 1)[0].click();
  assert.strictEqual(countHiddenWords(2, 1), 0);
  assert.strictEqual(countHiddenWords(2, 2), 1);
  assert.strictEqual(h.el('quranHeaderPrimary').textContent, 'Hal. 2 · Al-Baqarah 2:2');

  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '604');
  assert.strictEqual(listEl.querySelectorAll('.quran-surah-heading').length, 3);
  assert.strictEqual(listEl.querySelectorAll('.quran-basmala').length, 3);
  assert.strictEqual(listEl.querySelectorAll('.is-hifz-hidden').length, listEl.querySelectorAll('.quran-word').length);
  assert.strictEqual(listEl.querySelectorAll('.quran-verse-marker.is-hifz-hidden').length, 0);
});

test('87. [I18N LANGKAH 1] Onboarding Awal (Bahasa, Format Waktu, Tema, Ketukan; Memblokir Backdrop & Escape Hingga Simpan), Reuse di Sistem, Reload, Ekspor/Impor, IDB & isSundayAudit', async () => {
  // 1. Fresh install (createDefaultState & empty initialStorage)
  const h = createAppHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });
  const def = h.ctx.createDefaultState();
  assert.strictEqual(def.language, 'id');
  assert.strictEqual(def.languageSelected, false);

  assert.strictEqual(h.getState().language, 'id');
  assert.strictEqual(h.getState().languageSelected, false);
  assert.strictEqual(h.document.documentElement.lang, 'id');
  assert.strictEqual(h.document.documentElement.getAttribute('lang'), 'id');

  const onb = h.el('languageOnboardingOverlay');
  assert.strictEqual(onb.classList.contains('hidden'), false);
  assert.strictEqual(onb.getAttribute('aria-hidden'), 'false');
  assert.strictEqual(h.el('sysDisplayControls').parentElement, h.el('onboardingDisplaySlot'));
  assert.strictEqual(h.el('onboardingSaveBtn').textContent, 'Simpan');

  // Clicking backdrop or pressing Escape MUST NOT dismiss #languageOnboardingOverlay
  onb.click();
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  h.el('quranReader').dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(onb.classList.contains('hidden'), false);
  assert.strictEqual(h.getState().languageSelected, false);

  // Opening a dropdown inside onboarding and pressing Escape closes only the popover, NOT onboarding
  h.el('themePreferenceSelect')._cselectTrigger.click();
  assert.strictEqual(h.el('customSelectPopover').classList.contains('hidden'), false);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('customSelectPopover').classList.contains('hidden'), true);
  assert.strictEqual(onb.classList.contains('hidden'), false);

  // Changing language, time format, theme, and tap feedback updates live WITHOUT closing onboarding
  h.pickCustomSelect('languageSelect', 'en');
  assert.strictEqual(h.getState().language, 'en');
  assert.strictEqual(h.getState().languageSelected, false);
  assert.strictEqual(onb.classList.contains('hidden'), false);
  assert.strictEqual(h.document.getElementById('languageOnboardingHeading').textContent, 'Initial Setup');
  assert.strictEqual(h.el('onboardingSaveBtn').textContent, 'Save');

  h.pickCustomSelect('timeFormatSelect', '24h');
  h.pickCustomSelect('themePreferenceSelect', 'dark');
  h.pickCustomSelect('tapFeedbackSelect', 'sound');
  assert.strictEqual(h.getState().timeFormat, '24h');
  assert.strictEqual(h.getState().themePreference, 'dark');
  assert.strictEqual(h.document.documentElement.getAttribute('data-theme'), 'dark');
  assert.strictEqual(h.getState().tapFeedbackMode, 'sound');
  assert.strictEqual(onb.classList.contains('hidden'), false);
  assert.strictEqual(h.getState().languageSelected, false);

  // Pressing Save completes onboarding and moves #sysDisplayControls back to Tampilan & Perangkat
  h.click('onboardingSaveBtn');
  assert.strictEqual(h.getState().languageSelected, true);
  assert.strictEqual(onb.classList.contains('hidden'), true);
  assert.strictEqual(onb.getAttribute('aria-hidden'), 'true');
  assert.strictEqual(h.el('sysDisplayControls').parentElement, h.el('sysDisplayControlsHost'));
  assert.strictEqual(h.document.documentElement.lang, 'en');
  assert.strictEqual(h.document.documentElement.getAttribute('lang'), 'en');
  assert.strictEqual(h.document.title, 'Hafiz Routine');

  // Verify static HTML translations (text, option labels, custom triggers, placeholders, aria-labels)
  assert.strictEqual(h.document.querySelector('[data-nav-view="home"] .nav-pill-label').textContent, 'Home');
  assert.strictEqual(h.document.querySelector('[data-nav-view="hifz"] .nav-pill-label').textContent, 'Hifz');
  assert.strictEqual(h.document.querySelector('[data-nav-view="prayer"] .nav-pill-label').textContent, 'Worship');
  assert.strictEqual(h.el('resetTimerBtn').textContent, 'RESET');
  assert.strictEqual(h.el('openUnifiedBlockEditorBtn').textContent, '+ Add Activity');
  assert.strictEqual(h.el('quranJumpInput').getAttribute('placeholder'), 'Ayah / Surah,ayah');
  assert.strictEqual(h.el('inpUnifiedTitle').getAttribute('placeholder'), 'Activity title (e.g. Evening Exercise / Self-Study)');
  assert.strictEqual(h.el('quranNextPageBtn').getAttribute('aria-label'), 'Next page');
  assert.strictEqual(h.el('quranPrevPageBtn').getAttribute('aria-label'), 'Previous page');
  assert.strictEqual(h.el('themePreferenceSelect').options[0].textContent, 'Follow device');
  assert.strictEqual(h.el('themePreferenceSelect')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, 'Dark');
  assert.strictEqual(h.el('selSabaqMode').options[1].textContent, '1/2 Page per Day');
  assert.strictEqual(h.el('selSabaqMode')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, '1/2 Page per Day');
  assert.strictEqual(h.el('selPrayerSource').options[0].textContent, 'Manual Input');
  assert.strictEqual(h.el('selUnifiedPrayer').options[0].textContent, 'AT FAJR');

  // Reload persists all 4 display choices, keeps onboarding hidden, and keeps #sysDisplayControls in System tab
  const hReload = h.reload();
  assert.strictEqual(hReload.getState().language, 'en');
  assert.strictEqual(hReload.getState().timeFormat, '24h');
  assert.strictEqual(hReload.getState().themePreference, 'dark');
  assert.strictEqual(hReload.getState().tapFeedbackMode, 'sound');
  assert.strictEqual(hReload.getState().languageSelected, true);
  assert.strictEqual(hReload.el('languageOnboardingOverlay').classList.contains('hidden'), true);
  assert.strictEqual(hReload.el('sysDisplayControls').parentElement, hReload.el('sysDisplayControlsHost'));
  assert.strictEqual(hReload.document.documentElement.lang, 'en');
  assert.strictEqual(hReload.document.documentElement.getAttribute('data-theme'), 'dark');
  assert.strictEqual(hReload.document.querySelector('[data-nav-view="home"] .nav-pill-label').textContent, 'Home');

  // 2. Switch via #languageSelect in Sistem tab & verify order right below Waktu perangkat
  const sysPanel = hReload.document.querySelector('.protocol-cat-panel[data-cat-panel="system"]');
  const sysHtml = htmlSource.match(/data-cat-panel="system"[\s\S]*?<\/section>/)[0];
  assert.ok(sysPanel);

  hReload.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(hReload.el('languageSelect').value, 'en');
  assert.strictEqual(hReload.el('languageSelect')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, 'English');

  hReload.pickCustomSelect('languageSelect', 'id');
  assert.strictEqual(hReload.getState().language, 'id');
  assert.strictEqual(hReload.getState().languageSelected, true);
  assert.strictEqual(hReload.document.documentElement.lang, 'id');
  assert.strictEqual(hReload.document.querySelector('[data-nav-view="home"] .nav-pill-label').textContent, 'Beranda');
  assert.strictEqual(hReload.document.querySelector('[data-nav-view="prayer"] .nav-pill-label').textContent, 'Ibadah');
  assert.strictEqual(hReload.el('themePreferenceSelect').options[0].textContent, 'Ikuti perangkat');
  assert.strictEqual(hReload.el('themePreferenceSelect')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, 'Gelap');
  assert.strictEqual(hReload.el('selSabaqMode')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, '1/2 Halaman per Hari');
  assert.strictEqual(hReload.el('quranJumpInput').getAttribute('placeholder'), 'Ayat / Surah,ayat');

  hReload.setInput('languageSelect', 'en');
  assert.strictEqual(hReload.getState().language, 'en');
  assert.strictEqual(hReload.el('languageSelect')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, 'English');

  // 3. t(lang, key, vars) + fallback
  assert.strictEqual(hReload.ctx.t('en', 'nav.home'), 'Home');
  assert.strictEqual(hReload.ctx.t('id', 'nav.home'), 'Beranda');
  assert.strictEqual(hReload.ctx.t('en', 'nonexistent.key'), 'nonexistent.key');

  // 4. JSON Export / Import round-trip + schema validation
  hReload.click('exportScheduleBtn');
  const exportedText = hReload.getLastExportedText();
  const exportedObj = JSON.parse(exportedText);
  assert.strictEqual(exportedObj.stores.appState.language, 'en');
  assert.strictEqual(hReload.ctx.verifyAndParseFullBackupEnvelope(JSON.stringify({ format: 'rutinitas_backup', envelopeVersion: 1, schemaVersion: 10 })).ok, false);
  assert.strictEqual(hReload.ctx.verifyAndParseFullBackupEnvelope(exportedText).ok, true);

  const hImportFresh = createAppHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });
  assert.strictEqual(hImportFresh.el('languageOnboardingOverlay').classList.contains('hidden'), false);
  const fi = hImportFresh.el('importScheduleFileInput');
  fi.files = [{ _text: exportedText }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(hImportFresh.getState().language, 'en');
  assert.strictEqual(hImportFresh.getState().languageSelected, true);
  assert.strictEqual(hImportFresh.el('languageOnboardingOverlay').classList.contains('hidden'), true);
  assert.strictEqual(hImportFresh.document.documentElement.lang, 'en');

  const hImportPartial = createAppHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });
  const fiPartial = hImportPartial.el('importScheduleFileInput');
  const partialEnv = hImportPartial.ctx.buildFullBackupEnvelope({
    appState: { ...hImportPartial.ctx.createDefaultState(), languageSelected: true, customRoutines: [] }
  });
  fiPartial.files = [{ _text: partialEnv.json }];
  fiPartial.dispatchEvent({ type: 'change', target: fiPartial });
  assert.strictEqual(hImportPartial.getState().languageSelected, true);
  assert.strictEqual(hImportPartial.el('languageOnboardingOverlay').classList.contains('hidden'), true);

  // 5. hydrateCanonicalState, resetState({}), and RESTORE_IDB_STATE
  assert.strictEqual(hImportFresh.ctx.hydrateCanonicalState({}).languageSelected, false);
  assert.strictEqual(hImportFresh.ctx.hydrateCanonicalState({ phaseDay: 3 }).languageSelected, true);
  assert.strictEqual(hImportFresh.ctx.hydrateCanonicalState({ phaseDay: 3, languageSelected: false }).languageSelected, false);

  hImportFresh.engine.resetState({});
  assert.strictEqual(hImportFresh.getState().languageSelected, false);
  assert.strictEqual(hImportFresh.el('languageOnboardingOverlay').classList.contains('hidden'), false);
  assert.strictEqual(hImportFresh.el('sysDisplayControls').parentElement, hImportFresh.el('onboardingDisplaySlot'));

  const idbStored = JSON.stringify({
    schemaVersion: 10,
    language: 'en',
    completedDate: '2026-11-16',
    updatedAt: 50000
  });
  const hIdb = createAppHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    initialIdbRaw: idbStored
  });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(hIdb.getState().language, 'en');
  assert.strictEqual(hIdb.getState().languageSelected, true);
  assert.strictEqual(hIdb.el('languageOnboardingOverlay').classList.contains('hidden'), true);
  assert.strictEqual(hIdb.document.documentElement.lang, 'en');

  // 6. isSundayAudit & formatReadingTargetForDisplay
  const hAudit = createHifzHarness({
    fixedNowIso: '2026-11-22T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-22',
        sundayNewSabaq: false,
        sabaqMode: 'one_page',
        memorizedUnits: [
          { kind: 'line', startLineIdx: 1, endLineIdx: 300, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          { kind: 'line', startLineIdx: 301, endLineIdx: 315, status: 'sabqi', sabqiPasses: 0, unitMode: 'one_page' }
        ]
      }
    }
  });
  const rxSunLow = hAudit.engine.getPrescription(new Date('2026-11-22T05:10:00+07:00'));
  assert.strictEqual(rxSunLow.steps[2].isSundayAudit, true);
  const rxMonLow = hAudit.engine.getPrescription(new Date('2026-11-23T05:10:00+07:00'));
  assert.strictEqual(rxMonLow.steps[2].isSundayAudit, false);

  hAudit.engine.setState({ priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8] });
  const rxSunHigh = hAudit.engine.getPrescription(new Date('2026-11-22T05:10:00+07:00'));
  assert.strictEqual(rxSunHigh.steps[2].isSundayAudit, true);
  const tgtSun = hAudit.ctx.getActiveQuranHifzTarget(new Date('2026-11-22T05:10:00+07:00'));
  assert.strictEqual(tgtSun.otherSpans.some((s) => s.sourceKey === 'sabaq'), false);

  assert.strictEqual(
    hAudit.ctx.formatReadingTargetForDisplay('Target halaman 1–20 · Halaman 1'),
    'Target · Halaman 1–20\nHari ini · Halaman 1'
  );
  assert.strictEqual(
    hAudit.ctx.formatReadingTargetForDisplay('Target pages 1–20 · Page 1', 'en'),
    'Target · Pages 1–20\nToday · Page 1'
  );
  assert.strictEqual(
    hAudit.ctx.formatReadingTargetForDisplay('Juz 1 (Al-Fatihah 1:1 → Al-Baqarah 2:141) · Hal. 1', 'en'),
    'Juz 1 · Pages 1–21\nStart · Al-Fatihah 1:1\nFinish · Al-Baqarah 2:141\nToday · Hal. 1'
  );
});

test('88. [I18N LANGKAH 2] Audit Penuh Bahasa Inggris ("en"): Beranda (Semua Status & Undo), Jadwal, Hafalan, Shalat, Sistem, Alarm/LockScreen, Reader & Upload JSON', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const leakedIdRe = /\b(Beranda|Jadwal|Hafalan|Shalat|Sistem|Subuh|Dzuhur|Ashar|Isya|Halaman|Hal\.|Baris|Putaran|Menit|Hari|Minggu|Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Mulai|Selesai|Aktif|Berikutnya|Terkunci|Bergeser|Besok|Rentang|Sisa|Lewat|Ulangi|Tetap|Geser|Lewati|Batal|Hapus|Ubah|Simpan|Atur|Nonaktif|Tahan|Tambah|Pengaturan|Waktu|Evaluasi|Tidur|Pratinjau|Kanan|Kiri|Disorot|Loncat|Lompat|Buka|Kembali|Coba|Gagal|Berhasil|Kosong|Belum|Sudah|Dilewati|Sibuk|Dipangkas|Bentrok|Melebihi|Cadangan|Unduh|Unggah|Setelan|Notifikasi|Layar|Kunci|Tersimpan|Direset|Otomatis|Bagian|Atas|Bawah|Semua|Terbaru|Pilihan|Cakupan|Batalkan|Mushaf offline|Format JSON|Jumlah halaman|Nomor baris|Nomor surah|Daftar kata|Data kata|Jenis baris)\b/i;

  const assertNoIndonesianLeak = (txt, label) => {
    const str = String(txt || '');
    const m = str.match(leakedIdRe);
    assert.strictEqual(m, null, `Kata Indonesia terdeteksi di ${label}: "${m && m[0]}" dalam "${str}"`);
  };

  const lockCalls = [];
  const alarmCalls = [];
  const mockBridge = {
    isSystemDarkMode: () => false,
    setSystemTheme: () => {},
    updateLockScreen: (t, txt, secs, active, running) => lockCalls.push({ t, txt, secs, active, running }),
    setTimerAlarmEnabled: (en) => alarmCalls.push(['enabled', en]),
    scheduleTimerAlarm: (k, trig, st, title, body) => alarmCalls.push(['sched', k, title, body]),
    cancelTimerAlarm: () => {},
    cancelAllTimerAlarms: () => {},
    consumeFiredTimerAlarms: () => '[]',
    isLockScreenSurfaceEnabled: () => false,
    isNotificationSurfaceEnabled: () => true,
    canPostNotifications: () => true,
    isTimerAlarmChannelBlocked: () => false,
    canScheduleExactAlarms: () => true,
    isAlarmVolumeZero: () => true
  };

  const h = createAppHarness({
    fixedNowIso: '2026-11-16T04:45:00+07:00',
    geolocationBehavior: () => {},
    androidBridge: mockBridge,
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // Pilih English saat onboarding lalu tekan Simpan
  h.pickCustomSelect('languageSelect', 'en');
  h.click('onboardingSaveBtn');
  assert.strictEqual(h.getState().language, 'en');
  assert.strictEqual(h.document.title, 'Hafiz Routine');

  // 1. Beranda Mode Bacaan (Reading Mode): Active -> Shifted -> Running -> Completed (Next block)
  assert.strictEqual(h.el('topPrevPrayer').textContent, 'FAJR 4:30 AM');
  assert.strictEqual(h.el('topNextPrayer').textContent, 'DHUHR 11:50 AM');
  assert.strictEqual(h.el('stateLabel').textContent, 'ACTIVE · 4:45 AM → 5:15 AM');
  h.setNow('2026-11-16T05:00:00+07:00');
  assert.strictEqual(h.el('stateLabel').textContent, 'SHIFTED · 5 AM → 5:30 AM');
  assert.strictEqual(h.el('blockTitle').textContent, "Fajr Qur'an Reading");
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'READING TARGET');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Pg. 1 Line 2');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Pg. 1 Line 5');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'START TIMER');
  assertNoIndonesianLeak(h.el('blockProtocol').textContent, 'reading protocol');

  h.click('primaryActionBtn');
  assert.strictEqual(h.el('resetTimerBtn').textContent, 'RESET');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MARK DONE');
  assert.strictEqual(h.el('undoBtn').textContent, 'UNDO LAST ACTION · START TIMER');
  assert.ok(alarmCalls.some((c) => c[0] === 'sched' && c[2].startsWith('Timer Finished ·') && !leakedIdRe.test(c[2]) && !leakedIdRe.test(c[3])));

  h.click('primaryActionBtn');
  assert.strictEqual(h.el('blockTitle').textContent, "Dhuhr + Afternoon Qur'an Reading");
  assert.ok(h.el('stateLabel').textContent.startsWith('NEXT ·'));
  assert.strictEqual(h.el('timerModeLabel').textContent, 'STARTS IN');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'LOCKED');

  // 2. Beralih ke Mode Hafalan (Hifz) + cek semua tab Pengaturan dan Beranda (Active, Repeat, Gate, Frozen, Sleep, Warn)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'HIFZ MODE');
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'Hifz Settings');
  assert.strictEqual(h.el('hifzModeToggleBtn').textContent, 'HIFZ MODE');
  assert.strictEqual(h.el('sabaqAccordionTitle').textContent, 'New Memorization (Sabaq)');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    language: 'en',
    languageSelected: true,
    hifzEnabled: true,
    phaseDay: 1,
    priorJuzList: [1],
    lvMaghribEnabled: true,
    lvPace: 20,
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'half_page',
    sundayNewSabaq: false,
    memorizedUnits: [
      tFullPages(h, 1, 21, 'manzil', 7),
      tLineUnit(h, 22, 1, 22, 8, 'manzil', 7, 'half_page'),
      tLineUnit(h, 23, 1, 23, 8, 'sabqi', 1, 'half_page'),
      tLineUnit(h, 23, 9, 23, 15, 'sabqi', 0, 'half_page')
    ],
    customRoutines: [
      { id: 'daily_dzuhur_hifz', title: 'Dzuhur + Penguatan Hafalan Siang', protocol: 'Shalat Dzuhur, 15 menit cek hafalan.', anchor: { type: 'prayer', prayer: 'dzuhur', offsetMins: 15 }, windowMins: 30, durationMins: 15, isFlexible: true, includeHifzTarget: true, conflictPolicy: 'shift', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], enabled: true },
      { id: 'late_en_overflow', title: 'Late Reading Block', anchor: { type: 'fixed', time: '21:10' }, windowMins: 30, durationMins: 30, isFlexible: false, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
    ]
  });

  // Beranda 05:00 -> Fajar Hafalan Aktif + scheduleWarnBanner + LockScreen
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.setNow('2026-11-16T05:00:00+07:00');
  assert.strictEqual(h.el('blockTitle').textContent, "Fajr Qur'an Memorization");
  assert.strictEqual(h.el('timerModeLabel').textContent, '90-MIN WINDOW');
  assert.strictEqual(h.el('liveTimer').textContent, '01:30:00');
  assert.strictEqual(h.el('resetTimerBtn').classList.contains('hidden'), true);
  assert.ok(h.el('subStepLabel').textContent.startsWith('1. MANZIL'));
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Pg. 1 Line 1');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'START MANZIL >');
  assert.strictEqual(h.el('scheduleWarnBanner').classList.contains('hidden'), false);
  assertNoIndonesianLeak(h.el('scheduleWarnText').textContent, 'scheduleWarnText');
  assertNoIndonesianLeak(h.el('scheduleWarnActionText').textContent, 'scheduleWarnActionText');
  assertNoIndonesianLeak(h.el('subStepNote').textContent, 'subStepNote');
  assertNoIndonesianLeak(h.el('subStepLabel').textContent, 'subStepLabel');
  assert.ok(lockCalls.some((c) => c.txt.includes('Start Pg. 1 Line 1') && c.txt.includes('Finish Pg.')));

  h.click('primaryActionBtn');
  assert.strictEqual(h.el('timerModeLabel').textContent, '90-MIN WINDOW LEFT');
  assert.strictEqual(h.el('resetTimerBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('resetTimerBtn').textContent, 'RESET');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'DONE MANZIL >');
  assert.strictEqual(h.el('dawnStepRepeatBtn').textContent, 'REPEAT MANZIL TOMORROW');
  h.click('dawnStepRepeatBtn');
  assert.strictEqual(h.el('freezeReasonText').textContent, 'REPEAT MANZIL TOMORROW');
  assert.strictEqual(h.el('freezeDayText').textContent, 'SABAQ PAUSED');
  assert.strictEqual(h.el('undoBtn').textContent, 'UNDO ACTION (2) · REPEAT MANZIL TOMORROW');
  h.click('undoBtn');
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.el('subStepLabel').textContent, '2. SABQI (LAST 7 DAYS)');
  assert.strictEqual(h.el('timerModeLabel').textContent, '90-MIN WINDOW LEFT');
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< MANZIL');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'START SABQI >');
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnSpanPrevBtn').textContent, '< MANZIL');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'DONE SABQI >');
  assert.strictEqual(h.el('dawnStepRepeatBtn').textContent, 'REPEAT SABQI TOMORROW');
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.el('subStepLabel').textContent, '3. SABAQ 1/2 PAGE');
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'START SABAQ >');
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'DONE SABAQ >');

  // Overrun window (06:35)
  h.setNow('2026-11-16T06:35:00+07:00');
  assert.strictEqual(h.el('liveTimer').textContent, '00:00');
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SABAQ TIME UP · +05:00');

  // Waiting / Preview (04:40)
  h.setNow('2026-11-16T04:40:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'STARTS IN');
  assert.ok(h.el('subStepLabel').textContent.includes('PREVIEW 1/'));
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI >');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'LOCKED');

  // Gate 21:20 (Active Sabaq, Stopped, Sunday Audit)
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  assert.strictEqual(h.el('blockTitle').textContent, 'Pre-Sleep Evaluation');
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'NEW MEMORIZATION EVALUATION (SABAQ)');
  assert.strictEqual(h.el('gatePassBtn').textContent, 'SABAQ PASSED');
  assert.strictEqual(h.el('gateFailBtn').textContent, 'REPEAT SABAQ TOMORROW');

  h.engine.setState({ sabaqFrozen: true, sabaqManualFrozen: true, sabaqFrozenForNextDay: true });
  h.engine.render(h.now());
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'NEW MEMORIZATION PAUSED');
  assertNoIndonesianLeak(h.el('hifzPrescriptionText').textContent, 'gate stopped');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MARK DONE');

  // Sleep Lock (22:05)
  h.setNow('2026-11-16T22:05:00+07:00');
  assert.ok(h.el('stateLabel').textContent.startsWith('LOCKED · 10 PM →'));
  assert.strictEqual(h.el('timerModeLabel').textContent, 'NEXT WAKE IN');
  assert.strictEqual(h.el('blockTitle').textContent, 'Rest & Protected Sleep');
  assertNoIndonesianLeak(h.el('blockProtocol').textContent, 'sleep protocol');

  // Sunday Audit Gate
  h.setNow('2026-11-22T21:20:00+07:00');
  h.engine.setState({ sabaqFrozen: false, sabaqManualFrozen: false, sabaqFrozenForNextDay: false, manzilDawnPassedToday: true, manzilMaghribPassedToday: true, sabqiDawnPassedToday: true });
  h.engine.render(h.now());
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'SUNDAY WEEKLY AUDIT');
  assertNoIndonesianLeak(h.el('hifzPrescriptionText').textContent, 'sunday audit rx');
  assert.strictEqual(h.el('gatePassBtn').textContent, 'COMPLETE SUNDAY AUDIT');

  // 3. Tab Jadwal (Schedule) + Editor Modal
  h.setNow('2026-11-16T08:00:00+07:00');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'Daily Schedule');
  assert.ok(h.el('vizDayLabel').textContent.includes('MONDAY (TODAY) · 12 AM–11:59 PM'));
  assertNoIndonesianLeak(h.el('vizLoadBreakdown').textContent, 'vizLoadBreakdown');
  assertNoIndonesianLeak(h.el('unifiedConflictBox').textContent, 'unifiedConflictBox');
  assertNoIndonesianLeak(h.el('routineProfileHint').textContent, 'routineProfileHint');
  const timelineHtmlText = h.el('unifiedTimelineList').children.map((c) => c.textContent).join(' | ');
  assertNoIndonesianLeak(timelineHtmlText, 'unifiedTimelineList');
  assert.ok(timelineHtmlText.includes("Dhuhr + Afternoon Hifz Review"));
  assert.ok(timelineHtmlText.includes('Exceeds Bedtime'));

  h.click('openUnifiedBlockEditorBtn');
  assert.strictEqual(h.document.getElementById('unifiedEditorHeading').textContent, 'ADD NEW ACTIVITY');
  assertNoIndonesianLeak(h.document.getElementById('unifiedBehaviorSummary').textContent, 'editor summary');
  h.setInput('selUnifiedAnchor', 'after_block');
  const afterOptsText = h.el('selUnifiedAfterBlock').options.map((o) => o.textContent).join(' | ');
  assertNoIndonesianLeak(afterOptsText, 'selUnifiedAfterBlock options');
  h.setInput('inpUnifiedTitle', 'Study Block');
  h.click('saveUnifiedBlockBtn');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'ACTIVITY SAVED');

  // 4. Tab Hafalan (Hifz): Daftar Sabqi, Daftar Manzil, Dropdowns, Modal Konfirmasi Juz
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'Hifz Settings');
  h.click('btnShowSabqiList');
  assertNoIndonesianLeak(h.el('hifzCorpusHint').textContent, 'sabqi hint');
  assertNoIndonesianLeak(h.el('hifzCorpusListBox').children.map((c) => c.textContent).join(' | '), 'sabqi cards');
  h.click('btnShowManzilList');
  assertNoIndonesianLeak(h.el('hifzCorpusHint').textContent, 'manzil hint');
  assertNoIndonesianLeak(h.el('hifzCorpusListBox').children.map((c) => c.textContent).join(' | '), 'manzil cards');
  h.click('sabaqDropdownToggleBtn');
  h.click('manzilDropdownToggleBtn');
  const hifzPanelText = h.document.querySelector('.protocol-cat-panel[data-cat-panel="hifz"]').textContent;
  assertNoIndonesianLeak(hifzPanelText, 'hifz panel');

  // 5. Tab Ibadah (Worship)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'Worship');
  assertNoIndonesianLeak(h.document.querySelector('.protocol-cat-panel[data-cat-panel="prayer"]').textContent, 'worship panel');
  h.setInput('selPrayerSource', 'gps');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'PRAYER SOURCE: GPS');
  assert.strictEqual(h.el('detectGpsBtn').textContent, 'SEARCHING...');
  assertNoIndonesianLeak(h.el('gpsCoordsText').textContent, 'gpsCoordsText');
  assertNoIndonesianLeak(h.el('prayerTimingHint').textContent, 'prayerTimingHint');
  h.el('inpGpsLat').value = '999';
  h.click('applyManualCoordsBtn');
  assert.strictEqual(h.el('detectGpsBtn').textContent, 'DETECT GPS');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'INVALID COORDINATES (-90..90 / -180..180)');

  const hNoGpsEn = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    geolocationBehavior: null,
    initialStorage: {
      [STORAGE_KEY]: { schemaVersion: 10, completedDate: '2026-11-16', language: 'en', languageSelected: true }
    }
  });
  hNoGpsEn.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  hNoGpsEn.setInput('selPrayerSource', 'gps');
  hNoGpsEn.click('detectGpsBtn');
  assert.strictEqual(hNoGpsEn.el('drawerFeedback').textContent, 'GPS NOT SUPPORTED ON THIS DEVICE');

  // 6. Tab Sistem (System) & Upload JSON Error
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'System & Display');
  h.click('advancedSettingsToggleBtn');
  const sysPanelNoLangSelect = h.document.querySelector('.protocol-cat-panel[data-cat-panel="system"]')
    .children.map((c) => c.textContent)
    .join(' | ')
    .replace(/Bahasa Indonesia/g, '');
  assertNoIndonesianLeak(sysPanelNoLangSelect, 'system panel');
  assert.strictEqual(h.el('toggleLockScreenSurfaceBtn').textContent, 'SHOW ON LOCK SCREEN · OFF');
  assert.strictEqual(h.el('toggleNotificationSurfaceBtn').textContent, 'ROUTINE NOTIFICATION · ON');
  assert.strictEqual(h.el('toggleTimerAlarmBtn').textContent, 'ALARM: ON');
  assert.ok(h.el('alarmVolumeZeroHint').textContent.includes('Android alarm volume is 0'));

  h.click('testTimerAlarmBtn');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'ALARM PLAYED · ANDROID ALARM VOLUME IS 0.');

  const fi = h.el('importScheduleFileInput');
  for (const badJson of ['{broken', JSON.stringify({ schemaVersion: 9 }), JSON.stringify({ schemaVersion: 10, customRoutines: [{ id: 'a', title: 'A' }] })]) {
    fi.files = [{ _text: badJson }];
    fi.dispatchEvent({ type: 'change', target: fi });
    assertNoIndonesianLeak(h.el('drawerFeedback').textContent, `upload error (${badJson})`);
    assert.ok(h.el('drawerFeedback').textContent.startsWith('UPLOAD FAILED:') || h.el('drawerFeedback').textContent === 'JSON PARSING ERROR');
  }

  // 7. Pembaca Al-Qur'an (Qur'an Reader)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.match(h.el('quranHeaderPrimary').textContent, /^Pg\. \d+ · .+ \d+:\d+$/);
  assert.match(h.el('quranLocationStatus').textContent, /^Juz \d+ · (Right|Left) · Active: /);
  assertNoIndonesianLeak(h.el('quranHeaderPrimary').textContent, 'quranHeaderPrimary');
  assertNoIndonesianLeak(h.el('quranLocationStatus').textContent, 'quranLocationStatus');

  h.click('quranHeaderSearchBtn');
  const tgtOpts = h.el('quranTargetPicker').options.map((o) => o.textContent).join(' | ');
  assert.ok(tgtOpts.includes('(Highlighted)') && tgtOpts.includes('(Not highlighted)'));
  assertNoIndonesianLeak(tgtOpts, 'quranTargetPicker');
  assert.ok(h.el('quranPagePicker').options[0].textContent.startsWith('Pg. 1 · '));
  assertNoIndonesianLeak(h.el('quranPagePicker').options[0].textContent, 'quranPagePicker');

  h.el('quranJumpInput').value = 'abc';
  h.click('quranJumpBtn');
  assert.strictEqual(h.el('quranSearchFeedback').textContent, 'Enter an ayah number or surah and ayah (e.g., 15 or 19,1).');
  h.click('quranSearchCloseBtn');

  // Kembalikan ke Mode Bacaan + bahasa Indonesia dan pastikan 'id' berfungsi normal kembali
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.pickCustomSelect('languageSelect', 'id');
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'Sistem & Tampilan');
});

test('89. [FORMAT WAKTU 12 JAM AM/PM & 24 JAM] Penghilangan :00 saat Tepat Jam, Default 12h, Switch #timeFormatSelect (ID & EN), Seluruh Tampilan & Round-Trip JSON', () => {
  const lockCalls = [];
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    androidBridge: {
      isSystemDarkMode: () => false,
      setSystemTheme: () => {},
      updateLockScreen: (t, txt, secs, active, running) => lockCalls.push({ t, txt, secs, active, running })
    }
  });

  // 1. Unit test formatDisplayTime (string & Date, ':00' omission in 12h, leading zero & 24h mode)
  const fdt = h.ctx.formatDisplayTime;
  assert.strictEqual(typeof fdt, 'function');
  const expected12 = [
    ['00:00', '12 AM'],
    ['01:00', '1 AM'],
    ['06:00', '6 AM'],
    ['09:00', '9 AM'],
    ['12:00', '12 PM'],
    ['13:00', '1 PM'],
    ['18:00', '6 PM'],
    ['22:00', '10 PM'],
    ['00:05', '12:05 AM'],
    ['04:30', '4:30 AM'],
    ['12:30', '12:30 PM'],
    ['19:15', '7:15 PM'],
    ['21:15', '9:15 PM'],
    ['23:59', '11:59 PM'],
    ['9:05', '9:05 AM']
  ];
  for (const [inp, exp12] of expected12) {
    assert.strictEqual(fdt(inp, '12h'), exp12, `12h gagal untuk ${inp}`);
    const [hh, mm] = inp.split(':').map((n) => String(Number(n)).padStart(2, '0'));
    assert.strictEqual(fdt(inp, '24h'), `${hh}:${mm}`, `24h gagal untuk ${inp}`);
    assert.strictEqual(fdt(inp), `${hh}:${mm}`, `Default arg formatDisplayTime harus 24h untuk ${inp}`);
  }
  assert.strictEqual(fdt(new Date('2026-11-16T00:00:00+07:00'), '12h'), '12 AM');
  assert.strictEqual(fdt(new Date('2026-11-16T06:00:00+07:00'), '12h'), '6 AM');
  assert.strictEqual(fdt(new Date('2026-11-16T12:00:00+07:00'), '12h'), '12 PM');
  assert.strictEqual(fdt(new Date('2026-11-16T21:15:00+07:00'), '12h'), '9:15 PM');
  assert.strictEqual(fdt(new Date('2026-11-16T23:59:00+07:00'), '24h'), '23:59');
  assert.strictEqual(fdt(new Date('2026-11-16T00:00:05+07:00'), '12h', true), '12:00:05 AM');
  assert.strictEqual(fdt(new Date('2026-11-16T12:00:00+07:00'), '12h', true), '12:00:00 PM');
  assert.strictEqual(fdt(new Date('2026-11-16T21:15:09+07:00'), '12h', true), '9:15:09 PM');
  assert.strictEqual(fdt(new Date('2026-11-16T08:05:09+07:00'), '24h', true), '08:05:09');

  // 2. Verifikasi default schema, early boot-theme script, penghapusan themeHint, urutan Sistem & CSS responsif
  assert.strictEqual(h.ctx.createDefaultState().timeFormat, '12h');
  assert.strictEqual(h.getState().timeFormat, '12h');
  assert.ok(/<script data-boot-theme="1">[\s\S]*data-theme[\s\S]*<\/script>/.test(htmlSource));
  const sysHtml = htmlSource.match(/data-cat-panel="system"[\s\S]*?<\/section>/)[0];
  assert.strictEqual(sysHtml.includes('sys.themeHint'), false);
  assert.strictEqual(sysHtml.includes('Pilihan tema tersimpan hanya di perangkat ini'), false);
  assert.ok(
    sysHtml.indexOf('languageSelect') < sysHtml.indexOf('timeFormatSelect')
    && sysHtml.indexOf('timeFormatSelect') < sysHtml.indexOf('themePreferenceSelect'),
    '#timeFormatSelect harus tepat di bawah #languageSelect dan di atas #themePreferenceSelect'
  );
  assert.ok(/\.rt-time-tok\s*\{[^}]*white-space:\s*nowrap/i.test(htmlSource));
  assert.ok(/\.prayer-pill-val\s*\{[^}]*white-space:\s*nowrap/i.test(htmlSource));

  // 3. Siapkan skenario jadwal beragam (fixed o'clock, prayer+offset, strict, skipped, deferred) pada 12h default
  h.engine.setState({
    completedBlocksToday: ['primary_hifz'],
    manualPrayerTimes: { subuh: '04:30', dzuhur: '11:50', ashar: '15:10', maghrib: '17:55', isya: '19:08' },
    subuhOffsetMins: 15,
    customRoutines: [
      { id: 'fixed_oclock', title: 'Belajar Pagi', anchor: { type: 'fixed', time: '09:00' }, windowMins: 60, durationMins: 60, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
      { id: 'prayer_ashar', title: 'Murajaah Ashar', anchor: { type: 'prayer', prayer: 'ashar', offsetMins: 15 }, windowMins: 30, durationMins: 30, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true },
      { id: 'strict_wall', title: 'Kuliah Ketat', anchor: { type: 'fixed', time: '18:00' }, windowMins: 60, durationMins: 60, isFlexible: false, conflictPolicy: 'strict', daysOfWeek: [1], enabled: true },
      { id: 'skip_busy', title: 'Agenda Lewati', anchor: { type: 'fixed', time: '18:15' }, windowMins: 30, durationMins: 30, isFlexible: false, conflictPolicy: 'skip_if_busy', daysOfWeek: [1], enabled: true },
      { id: 'after_late', title: 'Agenda Malam', anchor: { type: 'fixed', time: '21:00' }, windowMins: 45, durationMins: 45, isFlexible: false, conflictPolicy: 'shift', daysOfWeek: [1], enabled: true }
    ]
  });
  h.engine.render(h.now());

  // 3a. Beranda & LockScreen dalam 'id' + '12h' (termasuk detik pada #topLiveClock & update 1 detik heartbeat)
  assert.strictEqual(h.el('topLiveClock').textContent, '8:00:00 AM');
  h.advanceMs(1000);
  h.tick();
  assert.strictEqual(h.el('topLiveClock').textContent, '8:00:01 AM');
  assert.strictEqual(h.el('topPrevPrayer').textContent, 'SUBUH 4:30 AM');
  assert.strictEqual(h.el('topNextPrayer').textContent, 'DZUHUR 11:50 AM');
  assert.strictEqual(h.el('stateLabel').textContent, 'BERIKUTNYA · 9 AM → 10 AM');
  assert.strictEqual(lockCalls[lockCalls.length - 1].txt, 'Sampai 10 AM · DZUHUR 11:50 AM');

  // 3b. Matematika jadwal internal tetap 24h 'HH:MM', sementara string tampilan konflik & anchor menjadi 12h
  const sched12 = h.engine.getSchedule(h.now());
  assert.strictEqual(sched12.blocks.find((b) => b.id === 'fixed_oclock').start, '09:00');
  assert.strictEqual(sched12.blocks.find((b) => b.id === 'fixed_oclock').end, '10:00');
  assert.strictEqual(sched12.skippedBlocks[0].origStart, '18:15');
  assert.ok(sched12.conflicts.some((c) => c.includes('9 PM–9:45 PM') && c.includes('9:15 PM')));
  assert.strictEqual(h.ctx.formatAnchorHuman(h.getState(), { type: 'fixed', time: '09:00' }, sched12.prayerTimes), 'TETAP 9 AM');
  assert.strictEqual(h.ctx.formatAnchorHuman(h.getState(), { type: 'prayer', prayer: 'ashar', offsetMins: 15 }, sched12.prayerTimes), 'ASHAR +15 MENIT (3:25 PM)');

  // 3c. Tab Jadwal dalam 'id' + '12h'
  const rowFor = (id) => h.el('unifiedTimelineList').children.find((r) => r.dataset && r.dataset.blockId === id);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('vizDayLabel').textContent, 'SENIN (HARI INI) · 12 AM–11:59 PM');
  assert.deepStrictEqual(h.document.querySelectorAll('.day-block-axis span').map((s) => s.textContent), ['12 AM', '6 AM', '12 PM', '6 PM', '12 AM']);
  assert.ok(h.el('vizLoadBreakdown').textContent.includes('JEDA 9:15 PM'));
  assert.strictEqual(rowFor('fixed_oclock').querySelector('.rt-pill-val').textContent, '9 AM–10 AM');
  assert.strictEqual(rowFor('prayer_ashar').querySelector('.rt-pill-val').textContent, '3:25 PM–3:55 PM');
  assert.strictEqual(rowFor('strict_wall').querySelector('.rt-pill-val').textContent, '6 PM–7 PM');
  assert.strictEqual(rowFor('skip_busy').querySelector('.rt-pill.is-intended .rt-pill-val').textContent, '6:15 PM–6:45 PM');
  assert.strictEqual(rowFor('presleep_gate').querySelector('.rt-pill-val').textContent, '9:15 PM–10 PM');

  // 3d. Tab Shalat & Pengaturan Lanjutan dalam '12h' (input type="time" tetap 24h, tampilan & toast 12h)
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  h.setInput('selPrayerSource', 'gps');
  for (const dispId of ['dispSubuh', 'dispDzuhur', 'dispAshar', 'dispMaghrib', 'dispIsya']) {
    assert.match(h.el(dispId).textContent, /(AM|PM)$/);
  }
  h.setInput('selPrayerSource', 'manual');
  assert.ok(h.el('prayerTimingHint').textContent.includes('4:45 AM'));
  h.setInput('inpSubuh', '04:00');
  assert.strictEqual(h.el('inpSubuh').value, '04:00');
  assert.strictEqual(h.getState().manualPrayerTimes.subuh, '04:00');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'SUBUH DIATUR KE 4 AM');
  assert.ok(h.el('prayerTimingHint').textContent.includes('4:15 AM'));

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.click('advancedSettingsToggleBtn');
  assert.strictEqual(h.el('advancedSettingsSummary').textContent, '9:15 PM–10 PM · 90m Subuh');
  assert.strictEqual(h.el('inpAdvEvalStart').value, '21:15');
  assert.strictEqual(h.el('inpAdvSleepStart').value, '22:00');

  h.setInput('inpAdvEvalStart', '21:00');
  assert.strictEqual(h.el('inpAdvEvalStart').value, '21:00');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'MULAI EVALUASI: 9 PM');
  h.setInput('inpAdvSleepStart', '23:00');
  assert.strictEqual(h.el('inpAdvSleepStart').value, '23:00');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'MULAI TIDUR: 11 PM');
  assert.strictEqual(h.el('advancedSettingsSummary').textContent, '9 PM–11 PM · 90m Subuh');

  // 4. Ubah ke 24h lewat #timeFormatSelect dalam bahasa Indonesia
  h.pickCustomSelect('timeFormatSelect', '24h');
  assert.strictEqual(h.getState().timeFormat, '24h');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'FORMAT WAKTU: 24 JAM');
  assert.strictEqual(h.el('advancedSettingsSummary').textContent, '21:00–23:00 · 90m Subuh');

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('vizDayLabel').textContent, 'SENIN (HARI INI) · 00:00–23:59');
  assert.deepStrictEqual(h.document.querySelectorAll('.day-block-axis span').map((s) => s.textContent), ['00:00', '06:00', '12:00', '18:00', '00:00']);
  assert.ok(h.el('vizLoadBreakdown').textContent.includes('JEDA 21:00'));
  assert.strictEqual(rowFor('fixed_oclock').querySelector('.rt-pill-val').textContent, '09:00–10:00');
  assert.strictEqual(rowFor('prayer_ashar').querySelector('.rt-pill-val').textContent, '15:25–15:55');
  assert.strictEqual(h.ctx.formatAnchorHuman(h.getState(), { type: 'fixed', time: '09:00' }, sched12.prayerTimes), 'TETAP 09:00');
  assert.strictEqual(h.ctx.formatAnchorHuman(h.getState(), { type: 'prayer', prayer: 'ashar', offsetMins: 15 }, sched12.prayerTimes), 'ASHAR +15 MENIT (15:25)');
  assert.strictEqual(rowFor('presleep_gate').querySelector('.rt-pill-val').textContent, '21:00–23:00');

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  assert.ok(h.el('prayerTimingHint').textContent.includes('04:15'));

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('topLiveClock').textContent, '08:00:01');
  assert.strictEqual(h.el('topPrevPrayer').textContent, 'SUBUH 04:00');
  assert.strictEqual(h.el('topNextPrayer').textContent, 'DZUHUR 11:50');
  assert.strictEqual(h.el('stateLabel').textContent, 'BERIKUTNYA · 09:00 → 10:00');
  assert.strictEqual(lockCalls[lockCalls.length - 1].txt, 'Sampai 10:00 · DZUHUR 11:50');

  // 5. Ubah bahasa ke English ('en') & uji pergantian 24h <-> 12h di semua tampilan
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.pickCustomSelect('languageSelect', 'en');
  assert.strictEqual(h.el('timeFormatSelect').options[0].textContent, '24-hour (19:15)');
  assert.strictEqual(h.el('timeFormatSelect').options[1].textContent, '12-hour (7:15 PM)');
  assert.strictEqual(h.el('timeFormatSelect')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, '24-hour (19:15)');
  assert.strictEqual(h.el('advancedSettingsSummary').textContent, '21:00–23:00 · 90m Fajr');
  assert.strictEqual(h.ctx.formatAnchorHuman(h.getState(), { type: 'prayer', prayer: 'ashar', offsetMins: 15 }, sched12.prayerTimes), 'ASR +15 MINS (15:25)');

  h.pickCustomSelect('timeFormatSelect', '12h');
  assert.strictEqual(h.getState().timeFormat, '12h');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'TIME FORMAT: 12-HOUR (AM/PM)');
  assert.strictEqual(h.el('advancedSettingsSummary').textContent, '9 PM–11 PM · 90m Fajr');
  assert.strictEqual(h.ctx.formatAnchorHuman(h.getState(), { type: 'fixed', time: '09:00' }, sched12.prayerTimes), 'FIXED 9 AM');
  assert.strictEqual(h.ctx.formatAnchorHuman(h.getState(), { type: 'prayer', prayer: 'ashar', offsetMins: 15 }, sched12.prayerTimes), 'ASR +15 MINS (3:25 PM)');

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('vizDayLabel').textContent, 'MONDAY (TODAY) · 12 AM–11:59 PM');
  assert.deepStrictEqual(h.document.querySelectorAll('.day-block-axis span').map((s) => s.textContent), ['12 AM', '6 AM', '12 PM', '6 PM', '12 AM']);
  assert.ok(h.el('vizLoadBreakdown').textContent.includes('BUFFER 9 PM'));
  assert.strictEqual(rowFor('prayer_ashar').querySelector('.rt-pill-val').textContent, '3:25 PM–3:55 PM');

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.el('topLiveClock').textContent, '8:00:01 AM');
  assert.strictEqual(h.el('topPrevPrayer').textContent, 'FAJR 4 AM');
  assert.strictEqual(h.el('topNextPrayer').textContent, 'DHUHR 11:50 AM');
  assert.strictEqual(h.el('stateLabel').textContent, 'NEXT · 9 AM → 10 AM');
  assert.strictEqual(lockCalls[lockCalls.length - 1].txt, 'Until 10 AM · DHUHR 11:50 AM');

  // 6. Persistensi reload & Ekspor/Impor JSON round-trip + validasi skema timeFormat
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.pickCustomSelect('timeFormatSelect', '24h');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'TIME FORMAT: 24-HOUR');
  h.click('exportScheduleBtn');
  const exported24 = h.getLastExportedText();
  assert.strictEqual(JSON.parse(exported24).stores.appState.timeFormat, '24h');

  const hReload = h.reload();
  assert.strictEqual(hReload.getState().timeFormat, '24h');
  assert.strictEqual(hReload.el('topLiveClock').textContent, '08:00:01');
  hReload.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(hReload.el('timeFormatSelect').value, '24h');

  const hFresh = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  assert.strictEqual(hFresh.getState().timeFormat, '12h');
  assert.strictEqual(hFresh.ctx.validateAndParseBundle({ schemaVersion: 10, appearanceSettings: { timeFormat: 'invalid' } }).ok, false);
  const oldBackupRes = hFresh.ctx.validateAndParseBundle({ schemaVersion: 10, appearanceSettings: { themePreference: 'dark' } });
  assert.strictEqual(oldBackupRes.ok, true);
  assert.strictEqual(oldBackupRes.statePatch.timeFormat, '12h');

  const fiFresh = hFresh.el('importScheduleFileInput');
  fiFresh.files = [{ _text: exported24 }];
  fiFresh.dispatchEvent({ type: 'change', target: fiFresh });
  assert.strictEqual(hFresh.getState().timeFormat, '24h');
  assert.strictEqual(hFresh.el('topLiveClock').textContent, '08:00:00');
  assert.strictEqual(hFresh.el('timeFormatSelect').value, '24h');
});

test('90. [UNIFIED TIMER, RESET R1 & SMART < MANZIL / < SABQI] Checkpoints 90m, Overrun Hold, Early Rollover, Step-Back Snapshot, Multi-Span & ID/EN', () => {
  // 1. Verifikasi struktur DOM & CSS: #resetTimerBtn di #timersGrid sebelah kanan .timer-card-main, #dawnStepRepeatBtn di atas #dawnChoicePrimaryRow
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        language: 'id',
        languageSelected: true,
        priorJuzList: [1],
        lvPace: 10,
        lvMaghribEnabled: true,
        manzilCursor: { kind: 'page', value: 1 },
        sabaqMode: 'one_page',
        memorizedUnits: [
          { kind: 'line', startLineIdx: 1, endLineIdx: 300, status: 'manzil', sabqiPasses: 7, unitMode: 'multi_page' },
          { kind: 'line', startLineIdx: 301, endLineIdx: 315, status: 'sabqi', sabqiPasses: 1, unitMode: 'one_page' },
          { kind: 'line', startLineIdx: 331, endLineIdx: 345, status: 'sabqi', sabqiPasses: 0, unitMode: 'one_page' }
        ],
        customRoutines: [
          { id: 'morning_after', title: 'Setelah Hafalan', anchor: { type: 'after_block', blockId: 'primary_hifz', offsetMins: 5 }, windowMins: 30, durationMins: 30, isFlexible: true, conflictPolicy: 'shift', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], enabled: true }
        ]
      }
    }
  });

  const timersGridEl = h.el('timersGrid');
  assert.strictEqual(timersGridEl.children[0].classList.contains('timer-card-main'), true);
  assert.strictEqual(timersGridEl.children[1].id, 'resetTimerBtn');
  assert.strictEqual(h.el('windowSubtimerBox'), undefined);
  const choiceGroup = h.el('dawnStepChoiceGroup');
  assert.strictEqual(choiceGroup.children[0].id, 'dawnStepRepeatBtn');
  assert.strictEqual(choiceGroup.children[1].id, 'dawnChoicePrimaryRow');
  assert.ok(/\.btn-span-nav\.is-spacer\s*\{[^}]*visibility:\s*hidden/i.test(htmlSource));

  // Step 0 Ready: clock 01:30:00, timerModeLabel 'RENTANG 90 MENIT', RESET hidden (.is-single), left spacer + MULAI MANZIL >
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'RENTANG 90 MENIT');
  assert.strictEqual(h.el('liveTimer').textContent, '01:30:00');
  assert.strictEqual(h.el('resetTimerBtn').classList.contains('hidden'), true);
  assert.strictEqual(timersGridEl.classList.contains('is-single'), true);
  assert.strictEqual(h.el('primaryInlinePrevBtn').classList.contains('is-spacer'), true);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI MANZIL >');

  // 2. Start Manzil at 05:00:00 -> finish 15m early at 05:15:00 (01:15:00 carried)
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(h.el('resetTimerBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('resetTimerBtn').textContent, 'RESET');
  assert.strictEqual(timersGridEl.classList.contains('is-single'), false);
  assert.strictEqual(h.el('dawnSpanPrevBtn').classList.contains('is-spacer'), true);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI MANZIL >');

  h.setNow('2026-11-16T05:15:00+07:00');
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(h.engine.getSelection(h.now()).targetSecs, 900);

  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().primarySubStep, 1);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, 4500);

  // Waiting on Step 1 Ready (MULAI SABQI >): clock holds paused at 01:15:00 even as wall clock ticks
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  assert.strictEqual(h.el('resetTimerBtn').classList.contains('hidden'), true);
  assert.strictEqual(timersGridEl.classList.contains('is-single'), true);
  assert.strictEqual(h.el('primaryInlinePrevBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryInlinePrevBtn').classList.contains('is-spacer'), false);
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< MANZIL');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI SABQI >');

  h.setNow('2026-11-16T05:20:00+07:00');
  h.tick();
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');

  // 3. Smart < MANZIL from Step 1 Ready -> restores Step 0 running with exact 15m left (01:15:00)!
  h.click('primaryInlinePrevBtn');
  assert.strictEqual(h.getState().primarySubStep, 0);
  assert.strictEqual(h.getState().manzilDawnPassedToday, false);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, null);
  assert.strictEqual(h.engine.getSelection(h.now()).timerRunning, true);
  assert.strictEqual(h.engine.getSelection(h.now()).targetSecs, 900);
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI MANZIL >');
  assert.strictEqual(h.getState().undoStack.length, 1);
  assert.strictEqual(h.getState().undoStack[0].type, 'start_timer');

  // Re-pass Manzil immediately at 05:20:00 (still 15m left -> 01:15:00), then test multi-span Sabqi (< MANZIL -> > -> < -> SELESAI SABQI >)
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, 4500);
  h.click('primaryActionBtn'); // MULAI SABQI > at 05:20:00 (durSecs = 4500 - 1800 = 2700s -> 30:00 checkpoint at 06:05:00)
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_1.durSecs, 2700);
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  // Sabqi has 2 non-contiguous spans (pg 21 & pg 23): Span 1 shows [< MANZIL | >]
  assert.strictEqual(h.el('dawnSpanPrevBtn').textContent, '< MANZIL');
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), true);
  h.click('dawnSpanNextBtn'); // Span 2 shows [< | SELESAI SABQI >]
  assert.strictEqual(h.el('dawnSpanPrevBtn').textContent, '<');
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SELESAI SABQI >');
  h.click('dawnSpanPrevBtn'); // Back to Span 1: [< MANZIL | >]
  assert.strictEqual(h.el('dawnSpanPrevBtn').textContent, '< MANZIL');

  // Test RESET on Step 1 after 10m -> cancels step_1 timer but preserves hifzCarriedRemainingSecs (01:15:00 paused)
  h.setNow('2026-11-16T05:30:00+07:00');
  assert.strictEqual(h.el('liveTimer').textContent, '01:05:00');
  h.click('resetTimerBtn');
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_1, undefined);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, 4500);
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI SABQI >');

  // Re-start Sabqi at 05:30:00 -> advance 48m15s to 06:18:15 (+03:15 past 30:00 checkpoint) -> test heartbeat overrun & schedule shift
  h.click('primaryActionBtn');
  h.setNow('2026-11-16T06:18:15+07:00');
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_1.alarmFired, true);
  assert.strictEqual(h.el('liveTimer').textContent, '30:00');
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS SABQI HABIS · +03:15');
  h.advanceMs(1000);
  h.tick();
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS SABQI HABIS · +03:16');
  assert.strictEqual(h.el('liveTimer').textContent, '30:00');
  // Real elapsed overrun shifts downstream after_block ('Setelah Hafalan')
  const schedShift = h.engine.getSchedule(h.now());
  assert.ok(schedShift.blocks.find((b) => b.id === 'morning_after').startMins >= (6 * 60 + 48 + 5));

  // Finish Sabqi late (+03:16 overrun eats into remaining 30m -> 26:44 left)
  h.click('dawnSpanNextBtn');
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().primarySubStep, 2);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, 1604);
  assert.strictEqual(h.el('liveTimer').textContent, '26:44');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI SABAQ >');

  // Start Sabaq at 06:18:16, run 3m, then tap < SABQI from Step 2 Running -> rewinds back to Step 1 Running (at 30:00 + +03:16 overrun)!
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI SABAQ >');
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  h.setNow('2026-11-16T06:21:16+07:00');
  assert.strictEqual(h.el('liveTimer').textContent, '23:44');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  h.click('primaryInlinePrevBtn');
  assert.strictEqual(h.getState().primarySubStep, 1);
  assert.strictEqual(h.getState().sabqiDawnPassedToday, false);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_2, undefined);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, 4500);
  assert.strictEqual(h.el('liveTimer').textContent, '30:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS SABQI HABIS · +03:16');

  // Tap < MANZIL from Step 1 Running -> rewinds back to Step 0 Running with exact 15m left (01:15:00), then UNDO pops start_timer(0) -> Ready 01:30:00!
  h.click('dawnSpanPrevBtn');
  assert.strictEqual(h.getState().primarySubStep, 0);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_1, undefined);
  assert.strictEqual(h.getState().manzilDawnPassedToday, false);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, null);
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(h.getState().undoStack.length, 1);
  h.click('undoBtn');
  assert.strictEqual(h.getState().undoStack.length, 0);
  assert.strictEqual(h.el('liveTimer').textContent, '01:30:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'RENTANG 90 MENIT');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI MANZIL >');

  // 4. Test RESET on Step 0 resets hifzCarriedRemainingSecs & test extreme overrun (> next checkpoint: 65m -> 25:00 -> durSecs=60)
  h.setNow('2026-11-16T05:00:00+07:00');
  h.click('primaryActionBtn');
  h.setNow('2026-11-16T06:05:00+07:00'); // 65m elapsed on Manzil
  assert.strictEqual(h.el('liveTimer').textContent, '01:00:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS MANZIL HABIS · +35:00');
  h.click('dawnStepPassBtn');
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, 1500); // 25:00 < 30:00 checkpoint
  assert.strictEqual(h.el('liveTimer').textContent, '25:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  h.click('primaryActionBtn'); // MULAI SABQI > -> durSecs = 60, smooth 25:00 -> 24:00 without jumping up
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_1.durSecs, 60);
  assert.strictEqual(h.el('liveTimer').textContent, '25:00');
  h.setNow('2026-11-16T06:05:30+07:00');
  assert.strictEqual(h.el('liveTimer').textContent, '24:30');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'SISA RENTANG 90 MENIT');
  h.setNow('2026-11-16T06:06:00+07:00');
  assert.strictEqual(h.el('liveTimer').textContent, '24:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'BATAS SABQI HABIS · +00:00');

  // 5. Test ULANGI MANZIL BESOK carryover into 2-step frozen Sabqi (01:15:00 -> 00:00) + < MANZIL unfreezes cleanly
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    hifzEnabled: true,
    language: 'id',
    languageSelected: true,
    priorJuzList: [1]
  });
  h.setNow('2026-11-16T05:00:00+07:00');
  h.click('primaryActionBtn');
  h.setNow('2026-11-16T05:15:00+07:00');
  h.click('dawnStepRepeatBtn'); // ULANGI MANZIL BESOK at 15m -> 01:15:00 carried to 2-step frozen Sabqi
  assert.strictEqual(h.getState().sabaqFrozen, true);
  assert.strictEqual(h.getState().manzilFailedToday, true);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, 4500);
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  h.click('primaryActionBtn'); // MULAI SABQI > -> targets 00:00 (durSecs = 4500)
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_1.durSecs, 4500);
  h.click('dawnSpanPrevBtn'); // < MANZIL unfreezes and restores Step 0 Running with 15m left (01:15:00)!
  assert.strictEqual(h.getState().sabaqFrozen, false);
  assert.strictEqual(h.getState().manzilFailedToday, false);
  assert.strictEqual(h.getState().primarySubStep, 0);
  assert.strictEqual(h.el('liveTimer').textContent, '01:15:00');
  h.click('resetTimerBtn');
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, null);
  assert.strictEqual(h.el('liveTimer').textContent, '01:30:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'RENTANG 90 MENIT');

  // Fallback < MANZIL when undoStack is empty & BOOT_ROLLOVER / RESET_TODAY clears hifzCarriedRemainingSecs
  h.engine.setState({ primarySubStep: 1, hifzCarriedRemainingSecs: 4500, manzilDawnPassedToday: true, undoStack: [] });
  h.engine.render(h.now());
  h.click('primaryInlinePrevBtn');
  assert.strictEqual(h.getState().primarySubStep, 0);
  assert.strictEqual(h.getState().manzilDawnPassedToday, false);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, null);
  assert.strictEqual(h.el('liveTimer').textContent, '01:30:00');

  h.engine.setState({ primarySubStep: 1, hifzCarriedRemainingSecs: 4500 });
  h.click('resetTodayBtn');
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, null);

  // Midnight rollover clears hifzCarriedRemainingSecs even if primarySubStep was 0 or 1
  h.engine.setState({ primarySubStep: 1, hifzCarriedRemainingSecs: 4500 });
  h.setNow('2026-11-17T05:00:00+07:00');
  assert.strictEqual(h.getState().primarySubStep, 0);
  assert.strictEqual(h.getState().hifzCarriedRemainingSecs, null);

  // 6. Test Preview step labels (< MANZIL / SABQI > / < SABQI / AUDIT MINGGU > / SUNDAY AUDIT >) & Sunday Audit multi-span + EN
  h.setNow('2026-11-22T04:40:00+07:00'); // Sunday Preview before 05:00
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-22',
    hifzEnabled: true,
    language: 'id',
    languageSelected: true,
    priorJuzList: [1],
    lvPace: 20,
    lvMaghribEnabled: true,
    manzilCursor: { kind: 'page', value: 1 },
    sabaqMode: 'one_page',
    sundayNewSabaq: false,
    targetRange: tRangeFromJuz(h, 29),
    memorizedUnits: [
      tFullPages(h, 565, 565, 'sabqi', 2),
      tFullPages(h, 568, 568, 'sabqi', 1)
    ],
    customRoutines: []
  });
  assert.strictEqual(h.el('previewSpanPrevBtn').textContent, '<');
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI >');
  h.click('previewSpanNextBtn'); // Step 1 Sabqi Span 1
  assert.strictEqual(h.el('previewSpanPrevBtn').textContent, '< MANZIL');
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, '>');
  h.click('previewSpanNextBtn'); // Step 1 Sabqi Span 2
  assert.strictEqual(h.el('previewSpanPrevBtn').textContent, '<');
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'AUDIT MINGGU >');
  h.click('previewSpanNextBtn'); // Step 2 Audit Span 1
  assert.strictEqual(h.el('previewSpanPrevBtn').textContent, '< SABQI');
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, '>');

  h.setNow('2026-11-22T05:00:00+07:00'); // Sunday Active
  h.click('primaryActionBtn'); // Start Manzil
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn'); // Start Sabqi
  h.click('dawnSpanNextBtn');
  h.click('dawnStepPassBtn'); // Now Step 2 Sunday Audit Ready
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI AUDIT >');
  h.click('primaryActionBtn'); // Audit Running Span 1 -> [< SABQI | >]
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  assert.strictEqual(h.el('primaryInlineNextBtn').classList.contains('hidden'), false);
  h.click('primaryInlineNextBtn'); // Audit Running Span 2 -> [< | SELESAI AUDIT >]
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '<');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI AUDIT >');

  // Switch to EN -> check Audit EN labels + overrun label
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.pickCustomSelect('languageSelect', 'en');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  // Language switch resets spanCtxKey to Span 1: [< SABQI | >]
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  h.click('primaryInlineNextBtn'); // Span 2
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '<');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'DONE AUDIT >');
  h.click('primaryInlinePrevBtn'); // Back to Span 1
  assert.strictEqual(h.el('primaryInlinePrevBtn').textContent, '< SABQI');
  h.setNow('2026-11-22T05:35:00+07:00'); // 35m elapsed of 90m rolled into Audit -> 55:00 left
  assert.strictEqual(h.el('timerModeLabel').textContent, '90-MIN WINDOW LEFT');
  assert.strictEqual(h.el('liveTimer').textContent, '55:00');
  h.setNow('2026-11-22T06:35:00+07:00'); // 95m elapsed -> +05:00 overrun at 00:00
  assert.strictEqual(h.el('liveTimer').textContent, '00:00');
  assert.strictEqual(h.el('timerModeLabel').textContent, 'AUDIT TIME UP · +05:00');
  h.click('primaryInlineNextBtn');
  h.click('primaryActionBtn'); // Complete primary_hifz

  // Verify lv_maghrib_manzil in EN & ID (Ready -> START MANZIL > with spacer, Running -> REPEAT MANZIL TOMORROW above [ spacer | DONE MANZIL > ])
  h.setNow('2026-11-22T18:35:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'lv_maghrib_manzil');
  assert.strictEqual(h.el('primaryInlinePrevBtn').classList.contains('is-spacer'), true);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'START MANZIL >');
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepRepeatBtn').textContent, 'REPEAT MANZIL TOMORROW');
  assert.strictEqual(h.el('dawnSpanPrevBtn').classList.contains('is-spacer'), true);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'DONE MANZIL >');
});

test('91. [IBADAH TRACKING LANGKAH 1] 7 Preset Default False, UI Tab Ibadah/Worship, Jadwal Puasa Senin-Kamis, Kualitas 3-Tier & Tidak Terdata, Statistik 30d/12m, Pruning 370 Hari, RESET_TODAY & Backup JSON', async () => {
  // 1. Instalasi baru: seluruh 7 preset default false, ibadahLogs kosong, dan buildDailySchedule tidak terpengaruh
  const h = createAppHarness({ fixedNowIso: '2026-11-16T14:00:00+07:00' }); // Senin
  assert.deepStrictEqual(h.getState().ibadahPresets, {
    prayer_5: false,
    tahajjud: false,
    dzikir_pagi: false,
    dhuha: false,
    rawatib: false,
    dzikir_petang: false,
    puasa_senin_kamis: false
  });
  assert.deepStrictEqual(h.getState().ibadahLogs, {});
  assert.strictEqual(h.ctx.hasAnyIbadahPresetEnabled(h.getState()), false);
  assert.deepStrictEqual(h.ctx.getIbadahPresetsForDay(h.getState(), h.now()), []);

  const baseScheduleSnap = JSON.stringify(h.engine.getSchedule(h.now()).blocks);

  // 2. UI Tab Ibadah: verifikasi label navbar/header ID & EN, 7 tombol toggle, subjudul dinamis 12h/24h, & persistensi reload
  assert.strictEqual(h.document.querySelector('[data-nav-view="prayer"] .nav-pill-label').textContent, 'Ibadah');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'Ibadah');

  const presetBtns = h.document.querySelectorAll('.ibadah-preset-btn[data-ibadah-preset]');
  assert.strictEqual(presetBtns.length, 7);
  presetBtns.forEach((btn) => {
    assert.strictEqual(btn.classList.contains('opt-btn'), true);
    assert.strictEqual(btn.classList.contains('full-width'), true);
    assert.strictEqual(btn.classList.contains('is-toggle-btn'), true);
    assert.strictEqual(btn.classList.contains('selected'), false);
    assert.strictEqual(btn.getAttribute('aria-pressed'), 'false');
  });
  assert.ok(h.el('subIbadahTahajjud').textContent.includes('3:45 AM'));
  assert.ok(h.el('subIbadahPuasa').textContent.includes('4:30 AM–5:55 PM'));

  h.click('toggleIbadahPrayer5Btn');
  assert.strictEqual(h.getState().ibadahPresets.prayer_5, true);
  assert.strictEqual(h.el('toggleIbadahPrayer5Btn').classList.contains('selected'), true);
  assert.strictEqual(h.el('toggleIbadahPrayer5Btn').getAttribute('aria-pressed'), 'true');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'SHALAT 5 WAKTU: AKTIF');

  h.click('toggleIbadahPuasaBtn');
  h.click('toggleIbadahTahajjudBtn');
  assert.strictEqual(h.ctx.hasAnyIbadahPresetEnabled(h.getState()), true);

  // Mengaktifkan seluruh preset Ibadah TIDAK menggeser/mengubah buildDailySchedule sama sekali
  h.click('toggleIbadahDzikirPagiBtn');
  h.click('toggleIbadahDhuhaBtn');
  h.click('toggleIbadahRawatibBtn');
  h.click('toggleIbadahDzikirPetangBtn');
  assert.strictEqual(JSON.stringify(h.engine.getSchedule(h.now()).blocks), baseScheduleSnap);

  // Cek English + 24h pada tab Worship
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.pickCustomSelect('languageSelect', 'en');
  h.pickCustomSelect('timeFormatSelect', '24h');
  assert.strictEqual(h.document.querySelector('[data-nav-view="prayer"] .nav-pill-label').textContent, 'Worship');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'Worship');
  assert.ok(h.el('subIbadahTahajjud').textContent.includes('03:45'));
  assert.ok(h.el('subIbadahPuasa').textContent.includes('04:30–17:55'));
  h.click('toggleIbadahDhuhaBtn');
  assert.strictEqual(h.el('drawerFeedback').textContent, 'DHUHA PRAYER: OFF');
  h.click('toggleIbadahDhuhaBtn');

  // Reload memulihkan semua preset aktif
  const hAfterReload = h.reload();
  assert.strictEqual(hAfterReload.getState().ibadahPresets.prayer_5, true);
  assert.strictEqual(hAfterReload.getState().ibadahPresets.puasa_senin_kamis, true);
  assert.strictEqual(hAfterReload.getState().ibadahPresets.tahajjud, true);

  // 3. getIbadahPresetsForDay (urutan kronologis + puasa_senin_kamis khusus Senin & Kamis) & helper waktu shalat aktif
  const mondayItems = hAfterReload.ctx.getIbadahPresetsForDay(hAfterReload.getState(), new Date('2026-11-16T08:00:00+07:00')); // Senin
  const tuesdayItems = hAfterReload.ctx.getIbadahPresetsForDay(hAfterReload.getState(), new Date('2026-11-17T08:00:00+07:00')); // Selasa
  const thursdayItems = hAfterReload.ctx.getIbadahPresetsForDay(hAfterReload.getState(), new Date('2026-11-19T08:00:00+07:00')); // Kamis
  const sundayItems = hAfterReload.ctx.getIbadahPresetsForDay(hAfterReload.getState(), new Date('2026-11-22T08:00:00+07:00')); // Minggu

  assert.strictEqual(mondayItems.some((x) => x.id === 'puasa_senin_kamis' && x.start === '04:30' && x.end === '17:55'), true);
  assert.strictEqual(thursdayItems.some((x) => x.id === 'puasa_senin_kamis'), true);
  assert.strictEqual(tuesdayItems.some((x) => x.id === 'puasa_senin_kamis'), false);
  assert.strictEqual(sundayItems.some((x) => x.id === 'puasa_senin_kamis'), false);
  assert.strictEqual(mondayItems.length, 11);
  assert.strictEqual(tuesdayItems.length, 10);
  for (let i = 1; i < mondayItems.length; i += 1) {
    assert.ok(mondayItems[i].startMins >= mondayItems[i - 1].startMins, 'Item Ibadah harus urut kronologis');
  }

  const ptDefault = hAfterReload.engine.getSchedule(hAfterReload.now()).prayerTimes;
  assert.strictEqual(hAfterReload.ctx.getActivePrayerWindowKey(ptDefault, new Date('2026-11-16T04:00:00+07:00')), null);
  assert.strictEqual(hAfterReload.ctx.getActivePrayerWindowKey(ptDefault, new Date('2026-11-16T04:30:00+07:00')), 'subuh');
  assert.strictEqual(hAfterReload.ctx.getActivePrayerWindowKey(ptDefault, new Date('2026-11-16T14:00:00+07:00')), 'dzuhur');
  assert.strictEqual(hAfterReload.ctx.getActivePrayerWindowKey(ptDefault, new Date('2026-11-16T16:00:00+07:00')), 'ashar');
  assert.strictEqual(hAfterReload.ctx.getActivePrayerWindowKey(ptDefault, new Date('2026-11-16T18:30:00+07:00')), 'maghrib');
  assert.strictEqual(hAfterReload.ctx.getActivePrayerWindowKey(ptDefault, new Date('2026-11-16T21:00:00+07:00')), 'isya');

  assert.deepStrictEqual(
    Array.from(hAfterReload.ctx.getElapsedPrayerKeysForDate('2026-11-15', '2026-11-16', ptDefault, new Date('2026-11-16T14:00:00+07:00'))),
    ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya']
  );
  assert.deepStrictEqual(
    Array.from(hAfterReload.ctx.getElapsedPrayerKeysForDate('2026-11-16', '2026-11-16', ptDefault, new Date('2026-11-16T14:00:00+07:00'))),
    ['subuh', 'dzuhur']
  );
  assert.deepStrictEqual(
    Array.from(hAfterReload.ctx.getElapsedPrayerKeysForDate('2026-11-17', '2026-11-16', ptDefault, new Date('2026-11-16T14:00:00+07:00'))),
    []
  );

  // 4. Reducer SET_PRAYER_QUALITY, TOGGLE_SUNNAH_LOG (termasuk toggle-off & guard Senin/Kamis) & RESET_TODAY menjaga ibadahLogs
  const hLog = createAppHarness({ fixedNowIso: '2026-11-16T14:00:00+07:00' });
  hLog.engine.dispatch({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'prayer_5' });
  hLog.engine.dispatch({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'tahajjud' });
  hLog.engine.dispatch({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'puasa_senin_kamis' });

  // Tap quality, lalu tap ulang kualitas yang sama -> toggle off menjadi null dan hapus record kosong
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'subuh', quality: 'j', now: hLog.now() });
  assert.strictEqual(hLog.getState().ibadahLogs['2026-11-16'].p.subuh, 'j');
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'subuh', quality: 'j', now: hLog.now() });
  assert.strictEqual(hLog.getState().ibadahLogs['2026-11-16'], undefined);

  // Guard input invalid tidak merusak state
  const beforeBadLog = hLog.getState();
  assert.strictEqual(hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'invalid_prayer', quality: 'j', now: hLog.now() }), beforeBadLog);
  assert.strictEqual(hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'subuh', quality: 'bad', now: hLog.now() }), beforeBadLog);
  assert.strictEqual(hLog.engine.dispatch({ type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-16', sunnahId: 'prayer_5', now: hLog.now() }), beforeBadLog);
  assert.strictEqual(hLog.engine.dispatch({ type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-17', sunnahId: 'puasa_senin_kamis', now: hLog.now() }), beforeBadLog); // Selasa ditolak

  // Log realistis Nov 12 (Kam) .. Nov 16 (Sen) dengan gap & waktu 14:00
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-12', prayerKey: 'subuh', quality: 'j', now: hLog.now() });
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-12', prayerKey: 'dzuhur', quality: 'a', now: hLog.now() });
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-12', prayerKey: 'ashar', quality: 'l', now: hLog.now() });
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-12', prayerKey: 'maghrib', quality: 'j', now: hLog.now() });
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-12', prayerKey: 'isya', quality: 'a', now: hLog.now() });
  hLog.engine.dispatch({ type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-12', sunnahId: 'tahajjud', now: hLog.now() });
  hLog.engine.dispatch({ type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-12', sunnahId: 'puasa_senin_kamis', now: hLog.now() });

  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-13', prayerKey: 'subuh', quality: 'j', now: hLog.now() });
  hLog.engine.dispatch({ type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-15', sunnahId: 'tahajjud', now: hLog.now() });
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'subuh', quality: 'j', now: hLog.now() });
  hLog.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'ashar', quality: 'j', now: hLog.now() }); // shalat belum masuk waktu

  // RESET_TODAY tidak boleh menghapus ibadahLogs atau ibadahPresets!
  hLog.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  hLog.click('resetTodayBtn');
  assert.strictEqual(hLog.getState().ibadahLogs['2026-11-16'].p.subuh, 'j');
  assert.strictEqual(hLog.getState().ibadahLogs['2026-11-12'].n.includes('puasa_senin_kamis'), true);
  assert.strictEqual(hLog.getState().ibadahPresets.prayer_5, true);

  // 5. Verifikasi computeIbadahStats ('30d' & '12m'):
  //    - Shalat hari ini yang belum masuk waktu tidak dihitung
  //    - Tidak Terdata dipisahkan dari Akhir Waktu (l)
  //    - Hari sebelum log paling awal tidak dianggap gagal atau Tidak Terdata
  //    - Puasa Senin-Kamis hanya menghitung Senin & Kamis
  const stats30 = hLog.ctx.computeIbadahStats(hLog.getState(), hLog.now(), '30d');
  assert.strictEqual(stats30.days30.length, 30);
  assert.strictEqual(stats30.months12.length, 12);
  assert.deepStrictEqual(stats30.summary, {
    congregation: 4,
    onTime: 2,
    endTime: 1,
    unrecorded: 15,
    loggedTotal: 7,
    elapsedTotal: 22
  });
  assert.strictEqual(stats30.days30[0].elapsedCount, 0);
  assert.strictEqual(stats30.days30[0].counts.unrecorded, 0);
  const todayStats = stats30.days30[29];
  assert.strictEqual(todayStats.dateStr, '2026-11-16');
  assert.strictEqual(todayStats.isToday, true);
  assert.strictEqual(todayStats.elapsedCount, 2);
  assert.strictEqual(todayStats.loggedCount, 1);
  assert.deepStrictEqual(todayStats.counts, { j: 1, a: 0, l: 0, unrecorded: 1 });

  assert.deepStrictEqual(stats30.byPrayer.subuh, { j: 3, a: 0, l: 0, unrecorded: 2, elapsedTotal: 5 });
  assert.deepStrictEqual(stats30.byPrayer.dzuhur, { j: 0, a: 1, l: 0, unrecorded: 4, elapsedTotal: 5 });
  assert.deepStrictEqual(stats30.byPrayer.ashar, { j: 0, a: 0, l: 1, unrecorded: 3, elapsedTotal: 4 });
  assert.deepStrictEqual(stats30.byPrayer.maghrib, { j: 1, a: 0, l: 0, unrecorded: 3, elapsedTotal: 4 });
  assert.deepStrictEqual(stats30.byPrayer.isya, { j: 0, a: 1, l: 0, unrecorded: 3, elapsedTotal: 4 });

  const tahajjudStat30 = stats30.sunnahStats.find((s) => s.id === 'tahajjud');
  const puasaStat30 = stats30.sunnahStats.find((s) => s.id === 'puasa_senin_kamis');
  assert.strictEqual(tahajjudStat30.applicableDays, 5);
  assert.strictEqual(tahajjudStat30.recordedDays, 4);
  assert.strictEqual(tahajjudStat30.doneCount, 2);
  assert.strictEqual(puasaStat30.applicableDays, 2);
  assert.strictEqual(puasaStat30.recordedDays, 2);
  assert.strictEqual(puasaStat30.doneCount, 1);
  assert.strictEqual(stats30.sunnahStats.some((s) => s.id === 'dhuha'), false);

  const stats12 = hLog.ctx.computeIbadahStats(hLog.getState(), hLog.now(), '12m');
  assert.deepStrictEqual(stats12.summary, stats30.summary);
  for (let m = 0; m < 11; m += 1) {
    assert.strictEqual(stats12.months12[m].elapsedTotal, 0);
    assert.deepStrictEqual(stats12.months12[m].counts, { j: 0, a: 0, l: 0, unrecorded: 0 });
  }
  assert.strictEqual(stats12.months12[11].monthKey, '2026-11');
  assert.strictEqual(stats12.months12[11].elapsedTotal, 22);
  assert.deepStrictEqual(stats12.months12[11].counts, { j: 4, a: 2, l: 1, unrecorded: 15 });

  // Sunnah yang pernah dicatat lalu dinonaktifkan tetap muncul untuk riwayat tanpa menghukum hari setelah berhenti
  hLog.engine.dispatch({ type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-12', sunnahId: 'dhuha', now: hLog.now() });
  const statsWithDisabledSunnah = hLog.ctx.computeIbadahStats(hLog.getState(), hLog.now(), '30d');
  const dhuhaHist = statsWithDisabledSunnah.sunnahStats.find((s) => s.id === 'dhuha');
  assert.ok(dhuhaHist);
  assert.strictEqual(dhuhaHist.doneCount, 1);
  assert.strictEqual(dhuhaHist.applicableDays, 1);

  // 6. Pemangkasan 370 hari (pruneIbadahLogs, BOOT_ROLLOVER, RESTORE_IDB_STATE, IMPORT_STATE)
  const bulkLogs = {};
  const todayMs = Date.UTC(2026, 10, 16);
  for (let d = 0; d < 400; d += 1) {
    const dt = new Date(todayMs - d * 86400000);
    const k = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    bulkLogs[k] = { p: { subuh: 'j' } };
  }
  const prunedDirect = hLog.ctx.pruneIbadahLogs(bulkLogs, '2026-11-16', 370);
  const prunedKeys = Object.keys(prunedDirect).sort();
  assert.strictEqual(prunedKeys.length, 370);
  assert.strictEqual(prunedKeys[0], '2025-11-12');
  assert.strictEqual(prunedKeys[369], '2026-11-16');
  assert.strictEqual(prunedDirect['2025-11-11'], undefined);

  // BOOT_ROLLOVER pada hari yang sama tanpa log kadaluarsa mengembalikan referensi state persis sama
  const prevStateRef = hLog.getState();
  assert.strictEqual(hLog.engine.syncTime(hLog.now()), prevStateRef);

  const hStaleRoll = createAppHarness({
    fixedNowIso: '2026-11-17T05:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        ibadahPresets: { prayer_5: true },
        ibadahLogs: {
          '2025-11-10': { p: { subuh: 'j' } },
          '2026-11-16': { p: { subuh: 'j' }, n: ['tahajjud'] }
        }
      }
    }
  });
  assert.strictEqual(hStaleRoll.getState().ibadahLogs['2025-11-10'], undefined);
  assert.deepStrictEqual(hStaleRoll.getState().ibadahLogs['2026-11-16'], { p: { subuh: 'j' }, n: ['tahajjud'] });

  const idbOldLogsRaw = JSON.stringify({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    ibadahPresets: { prayer_5: true },
    ibadahLogs: {
      '2025-11-10': { p: { subuh: 'j' } },
      '2026-11-16': { p: { subuh: 'a' } }
    },
    updatedAt: 999999
  });
  const hIdbPrune = createAppHarness({
    fixedNowIso: '2026-11-17T05:00:00+07:00',
    initialIdbRaw: idbOldLogsRaw
  });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(hIdbPrune.getState().ibadahLogs['2025-11-10'], undefined);
  assert.deepStrictEqual(hIdbPrune.getState().ibadahLogs['2026-11-16'], { p: { subuh: 'a' } });

  // 7. Round-trip Ekspor / Impor JSON ibadahData + penolakan validasi ketat jika salah format
  hLog.click('exportScheduleBtn');
  const exportedJsonText = hLog.getLastExportedText();
  const exportedObj = JSON.parse(exportedJsonText);
  assert.strictEqual(exportedObj.format, 'rutinitas_backup');
  assert.ok(exportedObj.stores && exportedObj.stores.appState);
  assert.strictEqual(exportedObj.stores.appState.ibadahPresets.prayer_5, true);
  assert.strictEqual(exportedObj.stores.appState.ibadahLogs['2026-11-12'].p.maghrib, 'j');

  const hImp = createAppHarness({ fixedNowIso: '2026-11-16T14:00:00+07:00' });
  const fi = hImp.el('importScheduleFileInput');

  const invalidIbadahBundles = [
    { schemaVersion: 10, ibadahData: null },
    { schemaVersion: 10, ibadahData: [] },
    { schemaVersion: 10, ibadahData: {} },
    { schemaVersion: 10, ibadahData: { unknown: true } },
    { schemaVersion: 10, ibadahData: { ibadahPresets: {} } },
    { schemaVersion: 10, ibadahData: { ibadahPresets: { unknown_preset: true } } },
    { schemaVersion: 10, ibadahData: { ibadahPresets: { prayer_5: 'yes' } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: 'bad' } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { 'not-a-date': { p: { subuh: 'j' } } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-02-30': { p: { subuh: 'j' } } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': {} } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { extra: 1 } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { p: {} } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { p: { unknown_p: 'j' } } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { p: { subuh: 'x' } } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { n: [] } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { n: ['prayer_5'] } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { n: ['rawatib'] } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { n: ['dhuha', 'dhuha'] } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { r: 0 } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { r: 9 } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { r: 10 } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { r: -1 } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { r: 1.5 } } } },
    { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { r: '3' } } } }
  ];
  for (const bad of invalidIbadahBundles) {
    assert.strictEqual(hImp.ctx.validateAndParseBundle(bad, 'id').ok, false, `Harus ditolak: ${JSON.stringify(bad)}`);
    fi.files = [{ _text: JSON.stringify(bad) }];
    fi.dispatchEvent({ type: 'change', target: fi });
    assert.ok(hImp.el('drawerFeedback').textContent.startsWith('UPLOAD GAGAL:'));
  }

  // Impor valid bundel penuh (termasuk ibadahData dengan .r) + pemangkasan >370 hari saat IMPORT_STATE
  const mutatedIbadahState = {
    ...exportedObj.stores.appState,
    ibadahLogs: {
      ...exportedObj.stores.appState.ibadahLogs,
      '2025-01-01': { p: { subuh: 'a' } },
      '2026-11-15': { r: 7 }
    }
  };
  const validIbadahEnv = hImp.ctx.buildFullBackupEnvelope({
    appState: mutatedIbadahState,
    quranPrefs: exportedObj.stores.quranPrefs,
    nativePrefs: exportedObj.stores.nativePrefs
  }).json;
  fi.files = [{ _text: validIbadahEnv }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(hImp.el('drawerFeedback').textContent, 'CADANGAN DIPULIHKAN & TERVERIFIKASI');
  assert.strictEqual(hImp.getState().ibadahPresets.prayer_5, true);
  assert.strictEqual(hImp.getState().ibadahPresets.puasa_senin_kamis, true);
  assert.strictEqual(hImp.getState().ibadahLogs['2026-11-12'].p.maghrib, 'j');
  assert.strictEqual(hImp.getState().ibadahLogs['2026-11-15'].r, 7);
  assert.strictEqual(hImp.getState().ibadahLogs['2025-01-01'], undefined);

  // Impor bundel parsial yang hanya berisi ibadahData (.r saja) juga diterima
  const partialIbadahOnly = { schemaVersion: 10, ibadahData: { ibadahLogs: { '2026-11-16': { r: 4 } } } };
  assert.strictEqual(hImp.ctx.validateAndParseBundle(partialIbadahOnly, 'en').ok, true);

  // 8. Pengujian domain, reducer, & statistik Rawatib (0..8)
  const hRaw = createAppHarness({ fixedNowIso: '2026-11-16T14:00:00+07:00' });
  hRaw.engine.dispatch({ type: 'TOGGLE_IBADAH_PRESET', presetId: 'rawatib' });

  // TOGGLE_SUNNAH_LOG mengabaikan 'rawatib'
  const beforeIgnore = hRaw.getState();
  assert.strictEqual(hRaw.engine.dispatch({ type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-16', sunnahId: 'rawatib', now: hRaw.now() }), beforeIgnore);

  // Decrement pada 0 -> no-op; increment hingga 8 lalu clamp di 8
  assert.strictEqual(hRaw.engine.dispatch({ type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', delta: -1, now: hRaw.now() }), beforeIgnore);
  for (let step = 1; step <= 8; step += 1) {
    hRaw.engine.dispatch({ type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', delta: 1, now: hRaw.now() });
    assert.strictEqual(hRaw.getState().ibadahLogs['2026-11-16'].r, step);
  }
  const atEight = hRaw.getState();
  assert.strictEqual(hRaw.engine.dispatch({ type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', delta: 1, now: hRaw.now() }), atEight);

  // Mutasi shalat / sunnah lain pada hari sama tidak menghapus .r, dan turun ke 0 menghapus entri kosong
  hRaw.engine.dispatch({ type: 'SET_PRAYER_QUALITY', dateStr: '2026-11-16', prayerKey: 'subuh', quality: 'j', now: hRaw.now() });
  hRaw.engine.dispatch({ type: 'TOGGLE_SUNNAH_LOG', dateStr: '2026-11-16', sunnahId: 'dhuha', now: hRaw.now() });
  assert.strictEqual(hRaw.getState().ibadahLogs['2026-11-16'].r, 8);
  hRaw.engine.dispatch({ type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', count: -4, now: hRaw.now() });
  assert.strictEqual(hRaw.getState().ibadahLogs['2026-11-16'].r, undefined);
  assert.strictEqual(hRaw.getState().ibadahLogs['2026-11-16'].p.subuh, 'j');
  assert.deepStrictEqual(Array.from(hRaw.getState().ibadahLogs['2026-11-16'].n), ['dhuha']);

  hRaw.engine.dispatch({ type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-12', count: 6, now: hRaw.now() });
  hRaw.engine.dispatch({ type: 'STEP_RAWATIB_LOG', dateStr: '2026-11-16', count: 3, now: hRaw.now() });
  const rawNorm = hRaw.ctx.normalizeIbadahLogs({
    '2026-11-10': { r: 15, n: ['rawatib', 'dhuha'] },
    '2026-11-11': { r: 0 },
    '2026-11-12': { r: -2 }
  });
  assert.deepStrictEqual(rawNorm, { '2026-11-10': { n: ['dhuha'], r: 8 } });

  const rawStats30 = hRaw.ctx.computeIbadahStats(hRaw.getState(), hRaw.now(), '30d');
  const rawStat = rawStats30.sunnahStats.find((s) => s.id === 'rawatib');
  assert.ok(rawStat);
  assert.strictEqual(rawStat.doneCount, 9);
  assert.strictEqual(rawStat.applicableDays, 5);
  assert.strictEqual(rawStat.unitPerDay, 8);
  assert.strictEqual(rawStat.targetTotal, 40);
  assert.strictEqual(rawStats30.days30.find((d) => d.dateStr === '2026-11-12').rawatibCount, 6);
  assert.strictEqual(rawStats30.days30.find((d) => d.dateStr === '2026-11-16').rawatibCount, 3);
});

test('92. [IBADAH MODAL, HEATMAP 30 HARI & GRAFIK 12 BULAN 3D] Chip Header, Hari Ini Quick-Log & Guard Masa Depan, Sunnah Senin-Kamis, Tap Heatmap & Batang 3D Taktil, Tidak Terdata, 12h/24h, ID/EN & Bebas Istilah Hifz', () => {
  const hifzTermsRe = /\b(Sabaq|Sabqi|Manzil|Juz|Mushaf|Hafalan|Memorization|Khatam|Muraja['’]?ah|Sura[h]?|Ayat|Ayah)\b/i;
  const leakedIdRe = /\b(Beranda|Jadwal|Hafalan|Shalat|Sistem|Subuh|Dzuhur|Ashar|Isya|Halaman|Hal\.|Baris|Putaran|Menit|Hari|Minggu|Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Mulai|Selesai|Aktif|Berikutnya|Terkunci|Bergeser|Besok|Rentang|Sisa|Lewat|Ulangi|Tetap|Geser|Lewati|Batal|Hapus|Ubah|Simpan|Atur|Nonaktif|Tahan|Tambah|Pengaturan|Waktu|Evaluasi|Tidur|Pratinjau|Kanan|Kiri|Disorot|Loncat|Lompat|Buka|Kembali|Coba|Gagal|Berhasil|Kosong|Belum|Sudah|Dilewati|Sibuk|Dipangkas|Bentrok|Melebihi|Cadangan|Unduh|Unggah|Setelan|Notifikasi|Layar|Kunci|Tersimpan|Direset|Otomatis|Bagian|Atas|Bawah|Semua|Terbaru|Pilihan|Cakupan|Batalkan|Berjamaah|Awal Waktu|Akhir Waktu|Tidak Terdata)\b/i;

  const assertNoHifzInIbadahModal = (label) => {
    const txt = h.el('ibadahStatsOverlay').textContent;
    const hit = txt.match(hifzTermsRe);
    assert.strictEqual(hit, null, `Istilah Hifz "${hit && hit[0]}" muncul di modal Ibadah (${label})`);
  };

  const collectLeafTexts = (node, out = []) => {
    if (!node) return out;
    const ch = node.children || [];
    if (ch.length === 0) {
      const t = String(node.textContent || '').trim();
      if (t) out.push(t);
    } else {
      ch.forEach((c) => collectLeafTexts(c, out));
    }
    return out;
  };

  const h = createAppHarness({ fixedNowIso: '2026-11-16T14:00:00+07:00' }); // Senin
  h.click('onboardingSaveBtn');

  // 1. Chip header tetap dapat diklik saat semua 7 preset NONAKTIF -> otomatis membuka tab Statistik
  assert.strictEqual(h.el('openIbadahStatsBtn').disabled, false);
  assert.strictEqual(h.el('topPrevPrayer').textContent, 'DZUHUR 11:50 AM');
  assert.strictEqual(h.el('topNextPrayer').textContent, 'ASHAR 3:10 PM');

  h.click('openIbadahStatsBtn');
  assert.strictEqual(h.el('ibadahStatsOverlay').classList.contains('hidden'), false);
  assert.strictEqual(h.el('openIbadahStatsBtn').getAttribute('aria-expanded'), 'true');
  assert.strictEqual(h.el('ibadahTabStatsBtn').classList.contains('is-active'), true);
  assert.strictEqual(h.el('ibadahTabTodayBtn').classList.contains('is-active'), false);
  assert.strictEqual(h.el('ibadahStatsPanel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('ibadahTodayPanel').classList.contains('hidden'), true);
  assertNoHifzInIbadahModal('id empty stats');

  // Klik tab Hari Ini saat semua 7 preset OFF -> tampilkan catatan + tombol loncat ke tab Ibadah
  h.click('ibadahTabTodayBtn');
  assert.strictEqual(h.el('ibadahTodayPanel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('ibadahTodayPanel').querySelectorAll('.ibadah-empty-note').length, 1);
  const goWorshipBtn = h.el('ibadahTodayPanel').querySelectorAll('.ibadah-goto-settings-btn')[0];
  assert.ok(goWorshipBtn);
  goWorshipBtn.click();
  assert.strictEqual(h.el('ibadahStatsOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);
  assert.strictEqual(h.el('settingsModalTitle').textContent, 'Ibadah');

  // Aktifkan Shalat 5 Waktu, Tahajjud & Puasa Senin-Kamis lalu tutup ke Beranda
  h.click('toggleIbadahPrayer5Btn');
  h.click('toggleIbadahTahajjudBtn');
  h.click('toggleIbadahPuasaBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 2. Saat ada preset aktif -> membuka modal memilih tab Hari Ini + uji tutup via ✕, backdrop & Escape
  h.click('openIbadahStatsBtn');
  assert.strictEqual(h.el('ibadahTabTodayBtn').classList.contains('is-active'), true);
  assert.strictEqual(h.el('ibadahTodayPanel').classList.contains('hidden'), false);
  assertNoHifzInIbadahModal('id today');

  h.click('closeIbadahStatsBtn');
  assert.strictEqual(h.el('ibadahStatsOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('openIbadahStatsBtn').getAttribute('aria-expanded'), 'false');

  h.click('openIbadahStatsBtn');
  h.el('ibadahStatsModal').click();
  assert.strictEqual(h.el('ibadahStatsOverlay').classList.contains('hidden'), false);
  h.el('ibadahStatsOverlay').click();
  assert.strictEqual(h.el('ibadahStatsOverlay').classList.contains('hidden'), true);

  h.click('openIbadahStatsBtn');
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('ibadahStatsOverlay').classList.contains('hidden'), true);

  // 3. Quick-log shalat aktif (Dzuhur), susulan shalat lebih awal (Subuh), tolak shalat belum masuk waktu (Ashar/Maghrib/Isya), & Sunnah Senin
  h.click('openIbadahStatsBtn');
  const activeCard = h.el('ibadahTodayPanel').querySelectorAll('.ibadah-active-card')[0];
  assert.ok(activeCard);
  assert.strictEqual(activeCard.querySelectorAll('.ibadah-active-name')[0].textContent, 'Dzuhur');
  assert.strictEqual(activeCard.querySelectorAll('.ibadah-active-time')[0].textContent, '11:50 AM');

  const getActiveCardQualBtn = (q) => h.el('ibadahTodayPanel')
    .querySelectorAll('.ibadah-active-card')[0]
    .querySelectorAll(`.ibadah-qual-pill[data-quality="${q}"]`)[0];

  getActiveCardQualBtn('j').click();
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].p.dzuhur, 'j');
  assert.strictEqual(getActiveCardQualBtn('j').classList.contains('is-selected'), true);
  assert.strictEqual(h.el('openIbadahStatsBtn').classList.contains('is-logged-now'), true);

  getActiveCardQualBtn('a').click();
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].p.dzuhur, 'a');
  assert.strictEqual(getActiveCardQualBtn('j').classList.contains('is-selected'), false);
  assert.strictEqual(getActiveCardQualBtn('a').classList.contains('is-selected'), true);

  // Ketuk lagi tombol aktif -> kembali ke Tidak Terdata (null / terhapus jika kosong)
  getActiveCardQualBtn('a').click();
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'], undefined);
  assert.strictEqual(h.el('openIbadahStatsBtn').classList.contains('is-logged-now'), false);

  getActiveCardQualBtn('l').click();
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].p.dzuhur, 'l');

  // Susul Subuh lebih awal hari ini
  const rowForPrayer = (pk) => h.el('ibadahTodayPanel')
    .querySelectorAll('.ibadah-prayer-row')
    .find((r) => r.dataset.prayerKey === pk);

  const subuhRow = rowForPrayer('subuh');
  assert.strictEqual(subuhRow.classList.contains('is-upcoming'), false);
  const subuhJ = subuhRow.querySelectorAll('.ibadah-qual-pill[data-quality="j"]')[0];
  assert.strictEqual(subuhJ.disabled, false);
  subuhJ.click();
  assert.deepStrictEqual(h.getState().ibadahLogs['2026-11-16'].p, { dzuhur: 'l', subuh: 'j' });

  // Shalat yang belum masuk waktu hari ini (Ashar, Maghrib, Isya) wajib disabled dan tidak tercatat jika diklik
  for (const futurePk of ['ashar', 'maghrib', 'isya']) {
    const fRow = rowForPrayer(futurePk);
    assert.strictEqual(fRow.classList.contains('is-upcoming'), true);
    fRow.querySelectorAll('.ibadah-qual-pill').forEach((btn) => {
      assert.strictEqual(btn.disabled, true);
      assert.strictEqual(btn.getAttribute('aria-disabled'), 'true');
      btn.click();
    });
    assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].p[futurePk], undefined);
  }

  // Sunnah Senin: Tahajjud & Puasa Senin-Kamis aktif
  const sunnahBtn = (sid) => h.el('ibadahTodayPanel')
    .querySelectorAll('.ibadah-sunnah-btn')
    .find((b) => b.dataset.sunnahId === sid);
  assert.strictEqual(sunnahBtn('tahajjud').disabled, false);
  assert.strictEqual(sunnahBtn('puasa_senin_kamis').disabled, false);
  sunnahBtn('tahajjud').click();
  sunnahBtn('puasa_senin_kamis').click();
  assert.deepStrictEqual(Array.from(h.getState().ibadahLogs['2026-11-16'].n), ['tahajjud', 'puasa_senin_kamis']);

  // Selasa pagi pukul 03:30 (sebelum Subuh 04:30) -> semua 5 shalat disabled & Puasa Senin-Kamis bertanda khusus Senin & Kamis
  h.setNow('2026-11-17T03:30:00+07:00');
  assert.strictEqual(h.el('ibadahTodayPanel').querySelectorAll('.ibadah-before-subuh-note').length, 1);
  assert.ok(h.el('ibadahTodayPanel').querySelectorAll('.ibadah-before-subuh-note')[0].textContent.includes('4:30 AM'));
  h.el('ibadahTodayPanel').querySelectorAll('.ibadah-prayer-row .ibadah-qual-pill').forEach((btn) => {
    assert.strictEqual(btn.disabled, true);
  });
  const tuePuasa = sunnahBtn('puasa_senin_kamis');
  assert.strictEqual(tuePuasa.disabled, true);
  assert.ok(tuePuasa.textContent.includes('Khusus Senin & Kamis'));
  tuePuasa.click();
  assert.strictEqual(h.getState().ibadahLogs['2026-11-17'], undefined);

  // Verifikasi format waktu 24h di modal Hari Ini
  h.setNow('2026-11-17T14:00:00+07:00');
  h.setInput('timeFormatSelect', '24h');
  assert.strictEqual(h.el('ibadahTodayPanel').querySelectorAll('.ibadah-active-time')[0].textContent, '11:50');
  assert.ok(rowForPrayer('ashar').textContent.includes('15:10'));
  h.setInput('timeFormatSelect', '12h');
  h.click('closeIbadahStatsBtn');

  // 4. Tab Statistik: Heatmap 30 Hari + Tap Tanggal, Grafik 12 Bulan SVG + Tap Batang Bulan, Tidak Terdata, Per-Shalat, Sunnah 12-Dot Trend
  h.setNow('2026-11-16T14:00:00+07:00');
  h.engine.dispatch({ type: 'RESET_TODAY' });
  h.engine.setState({
    ibadahPresets: {
      prayer_5: true,
      tahajjud: true,
      dzikir_pagi: false,
      dhuha: false,
      rawatib: false,
      dzikir_petang: false,
      puasa_senin_kamis: true
    },
    ibadahLogs: {
      '2026-10-15': { p: { subuh: 'j', dzuhur: 'a', ashar: 'l' }, n: ['puasa_senin_kamis'] },
      '2026-11-12': { p: { subuh: 'j', dzuhur: 'j', ashar: 'a', maghrib: 'j', isya: 'a' }, n: ['tahajjud', 'puasa_senin_kamis'] },
      '2026-11-16': { p: { subuh: 'j' } }
    }
  });
  h.click('openIbadahStatsBtn');
  h.click('ibadahTabStatsBtn');
  assertNoHifzInIbadahModal('id stats 30d');

  // 30d: rentang 2026-10-18..2026-11-16 -> 29*5 + 2 = 147 elapsed; Nov 12 (5) + Nov 16 (1) = 6 logged (4 j, 2 a, 0 l) & 141 Tidak Terdata
  const summary30Meta = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-sec-meta')[0].textContent;
  assert.strictEqual(summary30Meta, '6 dari 147 waktu tercatat · 141 Tidak Terdata');
  assert.deepStrictEqual(
    h.el('ibadahStatsPanel').querySelectorAll('.ibadah-heatmap-wday').map((el) => el.textContent),
    ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
  );
  const heatCells = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-heatmap-cell');
  assert.strictEqual(heatCells.length, 30);

  const cellNov12 = heatCells.find((c) => c.dataset.dateStr === '2026-11-12');
  const cellNov13 = heatCells.find((c) => c.dataset.dateStr === '2026-11-13');
  assert.strictEqual(cellNov12.classList.contains('is-tier-j'), true);
  assert.strictEqual(cellNov13.classList.contains('is-unrecorded'), true);

  cellNov12.click();
  const detailNov12 = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-detail-box')[0];
  assert.ok(detailNov12.textContent.includes('Kam, 12 Nov 2026'));
  assert.ok(detailNov12.textContent.includes('Tahajjud & Witir · Puasa Senin-Kamis'));

  cellNov13.click();
  const detailNov13 = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-detail-box')[0];
  assert.ok(detailNov13.textContent.includes('Jum, 13 Nov 2026'));
  assert.ok(detailNov13.textContent.includes('Tidak ada sunnah tercatat'));
  assert.ok(detailNov13.textContent.includes('Tidak Terdata'));

  // Switch ke 12 Bulan -> SVG stacked bar chart + tap batang bulan Oktober (3/85) & November (6/77)
  const btn12m = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-range-btn[data-ibadah-range="12m"]')[0];
  btn12m.click();
  assertNoHifzInIbadahModal('id stats 12m');

  const summary12Meta = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-sec-meta')[0].textContent;
  assert.strictEqual(summary12Meta, '9 dari 162 waktu tercatat · 153 Tidak Terdata');

  const barCharts = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-barchart');
  assert.strictEqual(barCharts.length, 1);
  const monthHits = barCharts[0].querySelectorAll('.ibadah-month-hit');
  assert.strictEqual(monthHits.length, 12);
  assert.strictEqual(monthHits.every((btn) => btn.classList.contains('ibadah-month-bar-btn')), true);
  assert.ok(barCharts[0].querySelectorAll('.ibadah-month-bar-stack.has-bottom-j').length >= 1);
  assert.ok(barCharts[0].querySelectorAll('.ibadah-month-bar-stub').length >= 1);
  assert.ok(barCharts[0].querySelectorAll('.ibadah-bar-seg.is-seg-j').length >= 1);
  assert.ok(barCharts[0].querySelectorAll('.ibadah-bar-seg.is-seg-a').length >= 1);
  assert.ok(barCharts[0].querySelectorAll('.ibadah-bar-seg.is-seg-l').length >= 1);
  assert.ok(barCharts[0].querySelectorAll('.ibadah-bar-seg.is-seg-u').length >= 1);

  const octHit = monthHits.find((m) => m.getAttribute('data-month-key') === '2026-10');
  h.document.dispatchEvent({ type: 'pointerdown', target: octHit, pointerId: 1, button: 0, clientX: 10, clientY: 10 });
  assert.strictEqual(octHit.getAttribute('data-tactile-pressed'), '1');
  h.document.dispatchEvent({ type: 'pointerup', target: octHit, pointerId: 1, button: 0, clientX: 10, clientY: 10 });
  h.flushTimeouts(150);
  assert.strictEqual(octHit.getAttribute('data-tactile-pressed'), null);
  octHit.click();
  assert.strictEqual(octHit.classList.contains('is-selected'), true);
  const detailOct = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-detail-box')[0];
  assert.ok(detailOct.textContent.includes('Oktober 2026'));
  assert.ok(detailOct.textContent.includes('3/85'));

  const novHit = monthHits.find((m) => m.getAttribute('data-month-key') === '2026-11');
  novHit.click();
  assert.strictEqual(octHit.classList.contains('is-selected'), false);
  assert.strictEqual(novHit.classList.contains('is-selected'), true);
  const detailNov = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-detail-box')[0];
  assert.ok(detailNov.textContent.includes('November 2026'));
  assert.ok(detailNov.textContent.includes('6/77'));

  // Per-prayer horizontal stacked bars (5 baris) & Sunnah consistency cards (12-dot trend di mode 12m)
  const hbars = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-hbar-row');
  assert.strictEqual(hbars.length, 5);
  assert.deepStrictEqual(hbars.map((r) => r.dataset.prayerKey), ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya']);
  const sunnahCards12 = h.el('ibadahStatsPanel').querySelectorAll('.ibadah-sunnah-stat-card');
  assert.strictEqual(sunnahCards12.length, 2);
  assert.strictEqual(sunnahCards12[1].querySelectorAll('.ibadah-month-dot').length, 12);
  // Puasa Senin-Kamis dari 2026-10-15 (Kam) .. 2026-11-16 (Sen): tepat 10 hari Senin/Kamis (2 selesai = 20%)
  assert.ok(sunnahCards12[1].textContent.includes('2/10 hari (20%)'));

  // 5. Audit penuh Bahasa Inggris ('en') & nol kebocoran istilah Hifz/Indonesia di modal Ibadah
  h.setInput('languageSelect', 'en');
  assert.strictEqual(h.el('ibadahStatsHeading').textContent, 'Worship & Statistics');
  assert.strictEqual(h.el('ibadahTabTodayBtn').textContent, 'Today');
  assert.strictEqual(h.el('ibadahTabStatsBtn').textContent, 'Statistics');
  assertNoHifzInIbadahModal('en stats 12m');
  for (const leaf of collectLeafTexts(h.el('ibadahStatsOverlay'))) {
    const leak = leaf.match(leakedIdRe);
    assert.strictEqual(leak, null, `Kebocoran kata Indonesia di modal EN (12m): "${leak && leak[0]}" dalam "${leaf}"`);
  }

  h.el('ibadahStatsPanel').querySelectorAll('.ibadah-range-btn[data-ibadah-range="30d"]')[0].click();
  assertNoHifzInIbadahModal('en stats 30d');
  assert.deepStrictEqual(
    h.el('ibadahStatsPanel').querySelectorAll('.ibadah-heatmap-wday').map((el) => el.textContent),
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  );
  for (const leaf of collectLeafTexts(h.el('ibadahStatsOverlay'))) {
    const leak = leaf.match(leakedIdRe);
    assert.strictEqual(leak, null, `Kebocoran kata Indonesia di modal EN (30d): "${leak && leak[0]}" dalam "${leaf}"`);
  }

  h.click('ibadahTabTodayBtn');
  assertNoHifzInIbadahModal('en today');
  assert.ok(h.el('ibadahTodayPanel').textContent.includes('Congregation'));
  assert.ok(h.el('ibadahTodayPanel').textContent.includes('On Time'));
  assert.ok(h.el('ibadahTodayPanel').textContent.includes('End Time'));
  for (const leaf of collectLeafTexts(h.el('ibadahStatsOverlay'))) {
    const leak = leaf.match(leakedIdRe);
    assert.strictEqual(leak, null, `Kebocoran kata Indonesia di modal EN (Today): "${leak && leak[0]}" dalam "${leaf}"`);
  }

  // 6. Uji Rawatib 0..8 di UI Hari Ini, Kalender 30 Hari, Statistik (12m/30d), Ekspor/Impor & Bahasa Inggris
  h.click('closeIbadahStatsBtn');
  h.setInput('languageSelect', 'id');
  h.setNow('2026-11-16T14:00:00+07:00');
  h.engine.setState({
    ibadahPresets: {
      prayer_5: true,
      tahajjud: true,
      dzikir_pagi: false,
      dhuha: false,
      rawatib: true,
      dzikir_petang: false,
      puasa_senin_kamis: false
    },
    ibadahLogs: {
      '2026-11-12': { p: { subuh: 'j' }, r: 5 }
    }
  });
  h.click('openIbadahStatsBtn');
  const getRawatibRow = () => h.el('ibadahTodayPanel').querySelectorAll('.ibadah-rawatib-row')[0];
  assert.ok(getRawatibRow());
  assert.strictEqual(getRawatibRow().querySelectorAll('.ibadah-rawatib-val')[0].textContent, '0 / 8');
  assert.strictEqual(getRawatibRow().querySelectorAll('.ibadah-rawatib-step-btn.is-minus')[0].disabled, true);
  assert.strictEqual(getRawatibRow().querySelectorAll('.ibadah-rawatib-step-btn.is-plus')[0].disabled, false);

  for (let k = 1; k <= 8; k += 1) {
    getRawatibRow().querySelectorAll('.ibadah-rawatib-step-btn.is-plus')[0].click();
    assert.strictEqual(getRawatibRow().querySelectorAll('.ibadah-rawatib-val')[0].textContent, `${k} / 8`);
    assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].r, k);
  }
  assert.strictEqual(getRawatibRow().querySelectorAll('.ibadah-rawatib-step-btn.is-plus')[0].disabled, true);

  for (let k = 7; k >= 4; k -= 1) {
    getRawatibRow().querySelectorAll('.ibadah-rawatib-step-btn.is-minus')[0].click();
    assert.strictEqual(getRawatibRow().querySelectorAll('.ibadah-rawatib-val')[0].textContent, `${k} / 8`);
  }
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].r, 4);

  // Cek Statistik 30d & 12m (Rawatib = 5 + 4 = 9 dari 5 hari * 8 = 40 -> 9/40 (23%)) & Rincian Hari
  h.click('ibadahTabStatsBtn');
  const rawCard30 = h.el('ibadahStatsPanel')
    .querySelectorAll('.ibadah-sunnah-stat-card')
    .find((c) => c.dataset.sunnahId === 'rawatib');
  assert.ok(rawCard30 && rawCard30.textContent.includes('9/40 (23%)'));
  h.el('ibadahStatsPanel').querySelectorAll('.ibadah-heatmap-cell').find((c) => c.dataset.dateStr === '2026-11-12').click();
  assert.ok(h.el('ibadahStatsPanel').querySelectorAll('.ibadah-detail-box')[0].textContent.includes('Rawatib 5/8'));

  h.el('ibadahStatsPanel').querySelectorAll('.ibadah-range-btn[data-ibadah-range="12m"]')[0].click();
  const rawCard12 = h.el('ibadahStatsPanel')
    .querySelectorAll('.ibadah-sunnah-stat-card')
    .find((c) => c.dataset.sunnahId === 'rawatib');
  assert.ok(rawCard12 && rawCard12.textContent.includes('9/40 (23%)'));
  assert.strictEqual(rawCard12.querySelectorAll('.ibadah-month-dot').length, 12);

  // Cek English mode dengan Rawatib aktif pada Statistik & Hari Ini
  h.setInput('languageSelect', 'en');
  assertNoHifzInIbadahModal('en stats rawatib');
  for (const leaf of collectLeafTexts(h.el('ibadahStatsOverlay'))) {
    const leak = leaf.match(leakedIdRe);
    assert.strictEqual(leak, null, `Kebocoran kata Indonesia di modal EN (Rawatib stats): "${leak && leak[0]}" dalam "${leaf}"`);
  }
  h.click('ibadahTabTodayBtn');
  assertNoHifzInIbadahModal('en today rawatib');
  assert.ok(h.el('ibadahTodayPanel').textContent.includes('Rawatib Sunnah'));
  assert.ok(h.el('ibadahTodayPanel').textContent.includes('4 / 8'));
  for (const leaf of collectLeafTexts(h.el('ibadahStatsOverlay'))) {
    const leak = leaf.match(leakedIdRe);
    assert.strictEqual(leak, null, `Kebocoran kata Indonesia di modal EN (Rawatib today): "${leak && leak[0]}" dalam "${leaf}"`);
  }
});

test('93. [JADWAL VISUALIZER 2-LANE <-> 3-LANE, FILTER KATEGORI & KARTU IBADAH INTERAKTIF] Switch Jalur, Rawatib 8-Slot Gap & Option A, Puasa Senin/Kamis, Filter/Tap-to-Scroll, Quick-Log + Scroll Preservation & Bahasa Inggris', () => {
  const leakedIdRe = /\b(Beranda|Jadwal|Hafalan|Shalat|Sistem|Subuh|Dzuhur|Ashar|Isya|Halaman|Hal\.|Baris|Putaran|Menit|Hari|Minggu|Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Mulai|Selesai|Aktif|Berikutnya|Terkunci|Bergeser|Besok|Rentang|Sisa|Lewat|Ulangi|Tetap|Geser|Lewati|Batal|Hapus|Ubah|Simpan|Atur|Nonaktif|Tahan|Tambah|Pengaturan|Waktu|Evaluasi|Tidur|Pratinjau|Kanan|Kiri|Disorot|Loncat|Lompat|Buka|Kembali|Coba|Gagal|Berhasil|Kosong|Belum|Sudah|Dilewati|Sibuk|Dipangkas|Bentrok|Melebihi|Cadangan|Unduh|Unggah|Setelan|Notifikasi|Layar|Kunci|Tersimpan|Direset|Otomatis|Bagian|Atas|Bawah|Semua|Terbaru|Pilihan|Cakupan|Batalkan|Berjamaah|Awal Waktu|Akhir Waktu|Tidak Terdata|Puasa|Ibadah)\b/i;

  const h = createHifzHarness({ fixedNowIso: '2026-11-16T14:00:00+07:00' }); // Senin

  // 1. Mode 2-jalur bawaan saat semua 7 preset Ibadah nonaktif
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  const track = h.el('dayBlockTrack');
  const filterBar = h.el('scheduleCategoryFilters');
  assert.deepStrictEqual(
    filterBar.children.map((b) => b.id),
    ['schedFilterAllBtn', 'schedFilterHifzBtn', 'schedFilterIbadahBtn', 'schedFilterCustomBtn']
  );
  assert.strictEqual(track.classList.contains('is-three-lanes'), false);
  assert.strictEqual(h.el('schedFilterIbadahBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('schedFilterAllBtn').classList.contains('is-selected'), true);
  assert.strictEqual(h.el('schedFilterHifzBtn').textContent, 'Hafalan');

  // Toggle Mode Bacaan mengubah label filter Hifz -> Bacaan
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('schedFilterHifzBtn').textContent, 'Bacaan');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('schedFilterHifzBtn').textContent, 'Hafalan');

  // 2. Aktifkan preset dari tab Ibadah -> pindah ke tab Jadwal -> beralih ke 3-jalur & pil Sunnah & Shalat muncul
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  h.click('toggleIbadahPrayer5Btn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(track.classList.contains('is-three-lanes'), true);
  assert.strictEqual(h.el('schedFilterIbadahBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('schedFilterIbadahBtn').textContent, 'Sunnah & Shalat');

  // Uji reset otomatis filter 'ibadah' -> 'all' saat semua preset dimatikan kembali dari tab Ibadah
  h.click('schedFilterIbadahBtn');
  assert.strictEqual(h.el('schedFilterIbadahBtn').classList.contains('is-selected'), true);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
  h.click('toggleIbadahPrayer5Btn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(track.classList.contains('is-three-lanes'), false);
  assert.strictEqual(h.el('schedFilterIbadahBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('schedFilterAllBtn').classList.contains('is-selected'), true);

  // Aktifkan semua 7 preset dan tambahkan 1 aktivitas non-Hifz agar ketiga jalur terisi penuh
  h.engine.setState({
    ibadahPresets: {
      prayer_5: true,
      tahajjud: true,
      dzikir_pagi: true,
      dhuha: true,
      rawatib: true,
      dzikir_petang: true,
      puasa_senin_kamis: true
    },
    customRoutines: [
      {
        id: 'daily_dzuhur_hifz',
        title: 'Dzuhur + Penguatan Hafalan Siang',
        protocol: 'Shalat Dzuhur, 15 menit cek hafalan.',
        anchor: { type: 'prayer', prayer: 'dzuhur', offsetMins: 15 },
        windowMins: 30,
        durationMins: 15,
        isFlexible: true,
        includeHifzTarget: true,
        isCommute: false,
        conflictPolicy: 'shift',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true
      },
      {
        id: 'work_focus',
        title: 'Fokus Pekerjaan',
        protocol: 'Sesi kerja pagi.',
        anchor: { type: 'fixed', time: '09:00' },
        windowMins: 60,
        durationMins: 60,
        isFlexible: false,
        includeHifzTarget: false,
        isCommute: false,
        conflictPolicy: 'strict',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true
      }
    ]
  });
  h.engine.syncSettingsDrawerUI();
  assert.strictEqual(track.classList.contains('is-three-lanes'), true);

  // Verifikasi semua anak #dayBlockTrack tetap langsung berada di #dayBlockTrack & segmen tanpa teks (Test 28 & 79)
  assert.strictEqual(
    track.children.every((ch) => (
      ch.classList.contains('day-block-sleep-zone')
      || ch.classList.contains('day-block-seg')
      || ch.classList.contains('day-block-now-pin')
    )),
    true
  );
  const segs = () => track.children.filter((ch) => ch.classList.contains('day-block-seg'));
  assert.strictEqual(segs().every((s) => s.textContent === ''), true);

  // 3. Puasa Senin-Kamis hanya pada Senin & Kamis + Rawatib tepat 8 pip setiap hari (termasuk Jumat) dengan jarak bersih dari shalat wajib
  const checkRawatibAndFastForDow = (dow, expectFast) => {
    h.pickCustomSelect('selUnifiedDay', String(dow));
    const curSegs = segs();
    const fastSegs = curSegs.filter((s) => s.classList.contains('is-ibadah-spanning'));
    const rawPips = curSegs.filter((s) => s.classList.contains('is-rawatib-pip'));
    const prayerSegs = curSegs.filter((s) => s.dataset.blockId && s.dataset.blockId.startsWith('ibadah_prayer_'));

    assert.strictEqual(fastSegs.length, expectFast ? 1 : 0, `Status Puasa salah pada hari ${dow}`);
    if (expectFast) {
      assert.strictEqual(fastSegs[0].dataset.blockId, 'ibadah_puasa_senin_kamis');
      assert.strictEqual(fastSegs[0].classList.contains('is-lane-mid'), true);
      assert.strictEqual(
        Boolean(h.el('unifiedTimelineList').children.find((r) => r.dataset.blockId === 'ibadah_puasa_senin_kamis')),
        true
      );
    }
    assert.strictEqual(rawPips.length, 8, `Jumlah pip Rawatib pada hari ${dow} wajib 8 (termasuk Jumat)`);
    assert.strictEqual(rawPips.every((p) => p.dataset.blockId === 'ibadah_rawatib'), true);

    // Pastikan setiap pip Rawatib terpisah dengan jarak minimal >= 10 menit dari setiap segmen shalat wajib
    const toPctMins = (el) => {
      const left = (parseFloat(el.style.left) / 100) * 1440;
      const width = (parseFloat(el.style.width) / 100) * 1440;
      return { left, right: left + width };
    };
    rawPips.forEach((pip) => {
      const rBox = toPctMins(pip);
      prayerSegs.forEach((pSeg) => {
        const pBox = toPctMins(pSeg);
        const gap = Math.max(pBox.left - rBox.right, rBox.left - pBox.right);
        assert.ok(gap >= 10, `Jarak Rawatib ke ${pSeg.dataset.blockId} terlalu sempit (${gap.toFixed(1)}m) pada hari ${dow}`);
      });
    });
  };
  checkRawatibAndFastForDow(1, true);  // Senin
  checkRawatibAndFastForDow(2, false); // Selasa
  checkRawatibAndFastForDow(4, true);  // Kamis
  checkRawatibAndFastForDow(5, false); // Jumat: tetap 8 pip (Post-Jumat = Post-Dzuhur)
  checkRawatibAndFastForDow(0, false); // Minggu

  // Kembali ke hari ini (Senin): saat rawatib count === 0, semua 8 pip seragam tanpa .is-rawatib-done
  h.pickCustomSelect('selUnifiedDay', '1');
  let todayPips = segs().filter((s) => s.classList.contains('is-rawatib-pip'));
  assert.strictEqual(todayPips.length, 8);
  assert.strictEqual(todayPips.filter((p) => p.classList.contains('is-rawatib-done')).length, 0);
  assert.strictEqual(todayPips.every((p) => p.className === 'day-block-seg is-ibadah is-rawatib-pip is-lane-mid'), true);

  // 4. Filter kategori: 'hifz', 'ibadah', 'custom', .is-lane-dimmed & tap-on-seg reset filter + scroll
  const rowIds = () => h.el('unifiedTimelineList').children.map((r) => r.dataset.blockId);

  h.click('schedFilterHifzBtn');
  assert.deepStrictEqual(rowIds(), ['primary_hifz', 'daily_dzuhur_hifz', 'presleep_gate']);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-top')).every((s) => !s.classList.contains('is-lane-dimmed')), true);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-mid')).every((s) => s.classList.contains('is-lane-dimmed')), true);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-bottom')).every((s) => s.classList.contains('is-lane-dimmed')), true);

  h.click('schedFilterIbadahBtn');
  assert.strictEqual(h.el('unifiedTimelineList').children.every((r) => r.classList.contains('is-ibadah-card')), true);
  assert.strictEqual(rowIds().length, 11);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-mid')).every((s) => !s.classList.contains('is-lane-dimmed')), true);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-top')).every((s) => s.classList.contains('is-lane-dimmed')), true);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-bottom')).every((s) => s.classList.contains('is-lane-dimmed')), true);

  h.click('schedFilterCustomBtn');
  assert.deepStrictEqual(rowIds(), ['work_focus']);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-bottom')).every((s) => !s.classList.contains('is-lane-dimmed')), true);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-top')).every((s) => s.classList.contains('is-lane-dimmed')), true);
  assert.strictEqual(segs().filter((s) => s.classList.contains('is-lane-mid')).every((s) => s.classList.contains('is-lane-dimmed')), true);

  // Ketuk pip Rawatib di #dayBlockTrack saat filter 'custom' aktif -> otomatis mereset filter ke 'all' & menyorot kartu Rawatib
  todayPips[3].click();
  assert.strictEqual(h.el('schedFilterAllBtn').classList.contains('is-selected'), true);
  assert.strictEqual(segs().some((s) => s.classList.contains('is-lane-dimmed')), false);
  const rawatibCard = h.el('unifiedTimelineList').children.find((r) => r.dataset.blockId === 'ibadah_rawatib');
  assert.ok(rawatibCard);
  assert.strictEqual(rawatibCard.classList.contains('is-flash-highlight'), true);
  h.flushTimeouts(1500);
  assert.strictEqual(rawatibCard.classList.contains('is-flash-highlight'), false);

  // Tactile check pada .sched-filter-pill
  const customFilterEl = h.el('schedFilterCustomBtn');
  h.document.dispatchEvent({ type: 'pointerdown', target: customFilterEl, pointerId: 2, button: 0, clientX: 10, clientY: 10 });
  assert.strictEqual(customFilterEl.getAttribute('data-tactile-pressed'), '1');
  h.document.dispatchEvent({ type: 'pointerup', target: customFilterEl, pointerId: 2, button: 0, clientX: 10, clientY: 10 });
  h.flushTimeouts(150);
  assert.strictEqual(customFilterEl.getAttribute('data-tactile-pressed'), null);

  // 5. Quick-log langsung di kartu Jadwal hari ini + pelestarian scrollTop #drawerScrollBody
  const rowByBlockId = (id) => h.el('unifiedTimelineList').children.find((r) => r.dataset.blockId === id);
  h.el('drawerScrollBody').scrollTop = 240;

  // Shalat Subuh (sudah masuk) -> Berjamaah
  rowByBlockId('ibadah_prayer_subuh').querySelectorAll('.ibadah-qual-pill[data-quality="j"]')[0].click();
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].p.subuh, 'j');
  assert.strictEqual(h.el('drawerScrollBody').scrollTop, 240);

  // Shalat Ashar (belum masuk pada 14:00) -> seluruh pil disabled & bertanda BELUM MASUK
  const asharRow = rowByBlockId('ibadah_prayer_ashar');
  assert.ok(asharRow.textContent.includes('BELUM MASUK'));
  asharRow.querySelectorAll('.ibadah-qual-pill').forEach((btn) => {
    assert.strictEqual(btn.disabled, true);
    btn.click();
  });
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].p.ashar, undefined);

  // Sunnah Tahajjud toggle & scrollTop tetap terjaga
  rowByBlockId('ibadah_tahajjud').querySelectorAll('.ibadah-sunnah-btn')[0].click();
  assert.deepStrictEqual(Array.from(h.getState().ibadahLogs['2026-11-16'].n), ['tahajjud']);
  assert.strictEqual(h.el('drawerScrollBody').scrollTop, 240);

  // Rawatib + / - (0..8) memperbarui log, counter, dan .is-rawatib-done pada 8 pip
  for (let i = 1; i <= 5; i += 1) {
    rowByBlockId('ibadah_rawatib').querySelectorAll('.ibadah-rawatib-step-btn.is-plus')[0].click();
  }
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].r, 5);
  assert.strictEqual(h.el('drawerScrollBody').scrollTop, 240);
  assert.strictEqual(rowByBlockId('ibadah_rawatib').querySelectorAll('.ibadah-rawatib-val')[0].textContent, '5 / 8');
  todayPips = segs().filter((s) => s.classList.contains('is-rawatib-pip'));
  assert.deepStrictEqual(
    todayPips.map((p) => p.classList.contains('is-rawatib-done')),
    [true, true, true, true, true, false, false, false]
  );
  rowByBlockId('ibadah_rawatib').querySelectorAll('.ibadah-rawatib-step-btn.is-minus')[0].click();
  assert.strictEqual(h.getState().ibadahLogs['2026-11-16'].r, 4);
  assert.strictEqual(h.el('drawerScrollBody').scrollTop, 240);

  // Pratinjau hari lain (Selasa) bersifat baca-saja (tanpa tombol log) & semua 8 pip Rawatib tampil seragam tanpa .is-rawatib-done
  h.pickCustomSelect('selUnifiedDay', '2');
  const tueIbadahCards = h.el('unifiedTimelineList').children.filter((r) => r.classList.contains('is-ibadah-card'));
  assert.strictEqual(tueIbadahCards.length, 10);
  tueIbadahCards.forEach((card) => {
    assert.strictEqual(card.querySelectorAll('.ibadah-qual-pill, .ibadah-sunnah-btn, .ibadah-rawatib-step-btn').length, 0);
  });
  assert.strictEqual(
    segs().filter((s) => s.classList.contains('is-rawatib-pip') && s.classList.contains('is-rawatib-done')).length,
    0
  );

  // 6. Audit penuh Bahasa Inggris ('en') + format 24h pada filter, lencana, kartu Ibadah, & waktu Rawatib (zero Indonesian leaks)
  h.pickCustomSelect('selUnifiedDay', '1');
  h.setInput('languageSelect', 'en');
  h.setInput('timeFormatSelect', '24h');
  assert.strictEqual(h.el('schedFilterAllBtn').textContent, 'All');
  assert.strictEqual(h.el('schedFilterHifzBtn').textContent, 'Hifz');
  assert.strictEqual(h.el('schedFilterIbadahBtn').textContent, 'Worship & Sunnah');
  assert.strictEqual(h.el('schedFilterCustomBtn').textContent, 'Activities');

  const enIbadahCards = h.el('unifiedTimelineList').children.filter((r) => r.classList.contains('is-ibadah-card'));
  const enIbadahText = enIbadahCards.map((c) => c.textContent).join(' | ');
  assert.strictEqual(enIbadahText.match(leakedIdRe), null, `Kebocoran kata Indonesia di kartu Jadwal EN: "${enIbadahText}"`);
  assert.ok(rowByBlockId('ibadah_prayer_subuh').textContent.includes('PRAYER'));
  assert.ok(rowByBlockId('ibadah_prayer_subuh').textContent.includes('04:30'));
  assert.ok(rowByBlockId('ibadah_prayer_subuh').textContent.includes('Congregation'));
  assert.ok(rowByBlockId('ibadah_prayer_ashar').textContent.includes('UPCOMING'));
  assert.ok(rowByBlockId('ibadah_puasa_senin_kamis').textContent.includes('FASTING'));
  assert.ok(rowByBlockId('ibadah_puasa_senin_kamis').textContent.includes('04:30–17:55'));
  assert.ok(rowByBlockId('ibadah_rawatib').textContent.includes('SUNNAH'));
  assert.ok(rowByBlockId('ibadah_rawatib').textContent.includes('8 times · Fajr–Isha'));
  assert.ok(rowByBlockId('ibadah_rawatib').textContent.includes('4 / 8'));

  // Juga pastikan tab filter Bacaan menjadi 'Reading' di EN saat hifzEnabled = false
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('hifzModeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('schedFilterHifzBtn').textContent, 'Reading');
});

test('94. [P0 KEAMANAN & KONTRAK ANDROID] Allowlist Eksternal WebView <-> Tautan HTML & Signing Gradle Bebas Kredensial', () => {
  const repoRoot = path.resolve(__dirname, '..', '..', '..', '..','..');
  const webViewClientPath = path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'web', 'RutinitasWebViewClient.java');
  const buildGradlePath = path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'build.gradle');
  const gitignorePath = path.join(repoRoot, '.gitignore');

  // 1. Kumpulkan seluruh href eksternal dari HTML yang dibundel (abaikan anchor/relatif/appassets).
  const externalHrefs = [];
  const hrefRe = /<a\b[^>]*\bhref="([^"]+)"[^>]*>/gi;
  let hrefMatch;
  while ((hrefMatch = hrefRe.exec(htmlSource)) !== null) {
    const raw = hrefMatch[1].trim();
    if (!raw || raw.startsWith('#') || raw.startsWith('./') || raw.startsWith('../')) continue;
    const parsed = new URL(raw);
    if (parsed.hostname.toLowerCase() === 'appassets.androidplatform.net') continue;
    externalHrefs.push({ raw, parsed });
  }
  assert.ok(externalHrefs.length >= 1, 'Minimal harus ada tautan atribusi eksternal di Rutinitas.html');
  assert.ok(
    externalHrefs.some((entry) => entry.raw === 'https://qul.tarteel.ai/'),
    'Tautan atribusi #quranSourceAttribution harus mengarah ke https://qul.tarteel.ai/'
  );

  // 2. Cocokkan allowlist WebView Android dan penjaga scheme/port/userInfo terhadap seluruh href eksternal.
  assert.ok(fs.existsSync(webViewClientPath), 'RutinitasWebViewClient.java tidak ditemukan');
  const clientSrc = fs.readFileSync(webViewClientPath, 'utf8');
  // Abaikan komentar Java agar dokumentasi penggantian legacy host tidak memicu false positive.
  const clientCodeOnly = clientSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.strictEqual(/tanzil\.net/i.test(clientCodeOnly), false, 'Host lama tanzil.net tidak boleh tersisa di kode allowlist WebView');
  const setDeclMatch = clientSrc.match(/ALLOWED_EXTERNAL_HOSTS\s*=\s*([^;]+);/);
  assert.ok(setDeclMatch, 'ALLOWED_EXTERNAL_HOSTS harus dideklarasikan di RutinitasWebViewClient.java');
  const allowedHosts = new Set(
    Array.from(setDeclMatch[1].matchAll(/"([^"]+)"/g), (m) => m[1].toLowerCase())
  );
  assert.ok(allowedHosts.size >= 1, 'ALLOWED_EXTERNAL_HOSTS tidak boleh kosong');
  assert.ok(
    /public\s+static\s+boolean\s+isAllowedExternalUri\s*\(\s*Uri\s+\w+\s*\)/.test(clientSrc)
      && /"https"\.equalsIgnoreCase\([^)]*\.getScheme\(\)\)/.test(clientSrc)
      && /\.getPort\(\)\s*==\s*-1\s*\|\|\s*\w+\.getPort\(\)\s*==\s*443/.test(clientSrc)
      && /\.getUserInfo\(\)\s*==\s*null/.test(clientSrc)
      && /toLowerCase\(Locale\.ROOT\)/.test(clientSrc),
    'isAllowedExternalUri harus memvalidasi https, host lowercase Locale.ROOT, port default (-1/443), dan userInfo null'
  );
  assert.ok(
    /shouldOverrideUrlLoading[\s\S]*?if\s*\(\s*!isAllowedExternalUri\(url\)\s*\)\s*\{\s*return\s+true;\s*\}/.test(clientSrc),
    'shouldOverrideUrlLoading harus memblokir URL di luar isAllowedExternalUri'
  );

  // Mirror aturan kontrak isAllowedExternalUri untuk menguji kasus valid dan upaya bypass.
  const isAllowedByContract = (rawUrl) => {
    let u;
    try { u = new URL(rawUrl); } catch (_) { return false; }
    if (u.protocol !== 'https:') return false;
    if (!allowedHosts.has(u.hostname.toLowerCase())) return false;
    if (u.port !== '' && u.port !== '443') return false;
    if (u.username !== '' || u.password !== '') return false;
    return true;
  };
  for (const entry of externalHrefs) {
    assert.strictEqual(
      isAllowedByContract(entry.raw),
      true,
      `Tautan eksternal HTML tidak diizinkan oleh allowlist Android WebView: ${entry.raw}`
    );
  }
  const rejectedUrls = [
    'http://qul.tarteel.ai/',
    'https://evil.example/',
    'https://qul.tarteel.ai.evil.example/',
    'https://sub.qul.tarteel.ai/',
    'https://user@qul.tarteel.ai/',
    'https://qul.tarteel.ai:8443/',
    'javascript:alert(1)'
  ];
  for (const bad of rejectedUrls) {
    assert.strictEqual(isAllowedByContract(bad), false, `URL berbahaya/tidak sah harus ditolak: ${bad}`);
  }

  // 3. Pastikan app/build.gradle tidak memuat kredensial plaintext atau path absolut lokal.
  assert.ok(fs.existsSync(buildGradlePath), 'app/build.gradle tidak ditemukan');
  const gradleSrc = fs.readFileSync(buildGradlePath, 'utf8');
  assert.strictEqual(
    /\b(?:storePassword|keyPassword)\s*(?:=|\s)\s*['"][^'"]+['"]/.test(gradleSrc),
    false,
    'app/build.gradle tidak boleh menyimpan storePassword/keyPassword plaintext'
  );
  assert.strictEqual(
    /\bstoreFile\s+(?:file\()?\s*['"](?:\/home\/|\/Users\/|[A-Za-z]:\\)/.test(gradleSrc),
    false,
    'app/build.gradle tidak boleh memakai path absolut lokal untuk keystore'
  );
  for (const token of ['keystore.properties', 'RELEASE_STORE_FILE', 'RELEASE_STORE_PASSWORD', 'RELEASE_KEY_ALIAS', 'RELEASE_KEY_PASSWORD', 'hasReleaseSigning']) {
    assert.ok(gradleSrc.includes(token), `app/build.gradle harus memuat ${token}`);
  }

  // 4. Pastikan .gitignore mengecualikan file kredensial lokal keystore.properties.
  assert.ok(fs.existsSync(gitignorePath), '.gitignore tidak ditemukan');
  const gitignoreLines = fs.readFileSync(gitignorePath, 'utf8').split(/\r?\n/).map((l) => l.trim());
  assert.ok(gitignoreLines.includes('keystore.properties'), '.gitignore harus mencantumkan keystore.properties');
});

test('95. [P1/P2/P3 KONTRAK HOST ANDROID, BACK HANDLER, LOCKSCREEN MURNI, I18N BRIDGE & PWA CI] Integrasi & Statis', async () => {
  const repoRoot = path.resolve(__dirname, '..', '..', '..', '..','..');

  // 1. Uji window.__onAndroidBack terhadap seluruh overlay + prioritas + perilaku onboarding vs Escape.
  const langCalls = [];
  const lockCalls = [];
  const h = createAppHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        languageSelected: false,
        language: 'id',
        hifzEnabled: true,
        priorJuzList: [1]
      }
    },
    androidBridge: {
      setLanguage: (l) => langCalls.push(l),
      updateLockScreen: (t, txt, secs, active, running) => lockCalls.push({ t, txt, secs, active, running }),
      isSystemDarkMode: () => false,
      setThemePreference: () => {},
      setSystemTheme: () => {}
    }
  });
  assert.strictEqual(typeof h.window.__onAndroidBack, 'function');
  assert.ok(langCalls.includes('id'), 'Boot harus menyinkronkan bahasa awal ke Android bridge');

  // Onboarding: Escape diblokir, namun tombol Back Android tetap boleh keluar aplikasi.
  assert.strictEqual(h.el('languageOnboardingOverlay').classList.contains('hidden'), false);
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('languageOnboardingOverlay').classList.contains('hidden'), false);
  assert.strictEqual(h.window.__onAndroidBack(), 'exit');
  h.click('onboardingSaveBtn');
  assert.strictEqual(h.el('languageOnboardingOverlay').classList.contains('hidden'), true);

  // Dedupe & pergantian bahasa ID -> EN -> ID.
  const callsBeforeSwitch = langCalls.length;
  h.engine.render(h.now());
  assert.strictEqual(langCalls.length, callsBeforeSwitch, 'Render ulang tanpa ganti bahasa tidak boleh memanggil setLanguage lagi');
  h.engine.dispatch({ type: 'SET_LANGUAGE', language: 'en' });
  assert.strictEqual(langCalls[langCalls.length - 1], 'en');
  h.engine.dispatch({ type: 'SET_LANGUAGE', language: 'id' });
  assert.strictEqual(langCalls[langCalls.length - 1], 'id');

  // Urutan penutupan overlay lewat __onAndroidBack: settings -> editor -> settings -> exit.
  assert.strictEqual(h.window.__onAndroidBack(), 'exit');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);
  h.click('openUnifiedBlockEditorBtn');
  assert.strictEqual(h.el('unifiedBlockEditorOverlay').classList.contains('hidden'), false);
  assert.strictEqual(h.window.__onAndroidBack(), 'closed');
  assert.strictEqual(h.el('unifiedBlockEditorOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);
  assert.strictEqual(h.window.__onAndroidBack(), 'closed');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.window.__onAndroidBack(), 'exit');

  // Popover & modal berlapis: helpManualOverlay dan ibadahStatsOverlay.
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.click('openHelpManualBtn');
  assert.strictEqual(h.el('helpManualOverlay').classList.contains('hidden'), false);
  assert.strictEqual(h.window.__onAndroidBack(), 'closed');
  assert.strictEqual(h.el('helpManualOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.window.__onAndroidBack(), 'closed');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);

  h.click('openIbadahStatsBtn');
  assert.strictEqual(h.el('ibadahStatsOverlay').classList.contains('hidden'), false);
  assert.strictEqual(h.window.__onAndroidBack(), 'closed');
  assert.strictEqual(h.el('ibadahStatsOverlay').classList.contains('hidden'), true);

  // 2. Pastikan updateLockScreen tetap akurat (tanpa scraping DOM) pada Mode Hafalan & Mode Bacaan.
  lockCalls.length = 0;
  h.engine.dispatch({ type: 'SET_LANGUAGE', language: 'en' });
  h.engine.render(new Date('2026-11-16T05:00:00+07:00'));
  const lastHifzLock = lockCalls[lockCalls.length - 1];
  assert.ok(lastHifzLock && lastHifzLock.active === true && lastHifzLock.txt.includes('Start ') && lastHifzLock.txt.includes(' → Finish '));

  lockCalls.length = 0;
  h.engine.dispatch({ type: 'TOGGLE_HIFZ_MODE', now: new Date('2026-11-16T05:00:00+07:00') });
  const lastReadLock = lockCalls[lockCalls.length - 1];
  assert.ok(lastReadLock && lastReadLock.active === true && lastReadLock.txt.includes('Start ') && lastReadLock.txt.includes(' → Finish '));

  // 3. Pastikan bundle-io.js mati sudah dihapus dan tidak ada direktori decompiled di app/src/main/java.
  const bundleIoPath = path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'assetsSource', 'src', 'state', 'bundle-io.js');
  assert.strictEqual(fs.existsSync(bundleIoPath), false, 'src/state/bundle-io.js harus sudah dihapus');
  for (const legacyDir of ['android', 'androidx', 'defpackage', 'org']) {
    assert.strictEqual(
      fs.existsSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', legacyDir)),
      false,
      `Direktori decompiled app/src/main/java/${legacyDir} harus sudah dihapus`
    );
  }

  // 4. Verifikasi kontrak keamanan & threading native Java + MIME font di RutinitasAssetLoader.
  const assetLoaderSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'web', 'RutinitasAssetLoader.java'), 'utf8');
  for (const token of ['font/woff2', 'font/otf', 'font/ttf', 'no-cache', 'isAppAssetUri', '".."']) {
    assert.ok(assetLoaderSrc.includes(token), `RutinitasAssetLoader.java harus memuat ${token}`);
  }
  const clientSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'web', 'RutinitasWebViewClient.java'), 'utf8');
  assert.ok(clientSrc.includes('extends WebViewClient') && !clientSrc.includes('WebViewClientCompat') && !clientSrc.includes('defpackage'));

  const mainActSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'MainActivity.java'), 'utf8');
  assert.ok(!mainActSrc.includes('defpackage'), 'MainActivity.java tidak boleh mengimpor defpackage');
  assert.ok(mainActSrc.includes('tapSoundLock') && mainActSrc.includes('volatile int tapSoundId'));
  assert.ok(mainActSrc.includes('pending_backup_export.json') && mainActSrc.includes('window.__onAndroidBack'));
  assert.ok(!mainActSrc.includes('customSelectPopover'), 'Daftar ID overlay tidak boleh di-hardcode di MainActivity.java');
  assert.ok(mainActSrc.includes('pickText(') && mainActSrc.includes('COLOR_BG_DARK'));

  const wakeSvcSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'ScreenWakeService.java'), 'utf8');
  assert.ok(wakeSvcSrc.includes('R.drawable.ic_notification') && !wakeSvcSrc.includes('getApplicationInfo().icon'));
  assert.ok(wakeSvcSrc.includes('FOREGROUND_SERVICE_TYPE_SPECIAL_USE'));

  const alarmSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'TimerAlarmReceiver.java'), 'utf8');
  assert.ok(alarmSrc.includes('allocateUniqueAlarmId(') && alarmSrc.includes('CHIME_EXECUTOR') && alarmSrc.includes('stopActiveChime()'));

  const bridgeSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'bridge', 'RutinitasJsBridge.java'), 'utf8');
  assert.ok(bridgeSrc.includes('public void setLanguage(') && bridgeSrc.includes('pickText('));

  // 5. Verifikasi workflow CI PWA membangun dari sumber dengan --minify, tanpa menjalankan suite tes, dan memakai lastIndexOf('</body>').
  const workflowSrc = fs.readFileSync(path.join(repoRoot, '.github', 'workflows', 'deploy-pwa.yml'), 'utf8');
  const buildPwaSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'assetsSource', 'scripts', 'build-pwa.mjs'), 'utf8');
  assert.ok(workflowSrc.includes('app/src/main/assetsSource/**'));
  assert.ok(workflowSrc.includes('esbuild.mjs') && workflowSrc.includes('--minify'));
  assert.strictEqual(workflowSrc.includes('Rutinitas_test.js'), false, 'deploy-pwa.yml tidak boleh menjalankan Rutinitas_test.js');
  assert.ok(buildPwaSrc.includes('lastIndexOf("</body>")') || buildPwaSrc.includes("lastIndexOf('</body>')"));

  // 6. Pastikan seluruh akses JS ke window.RutinitasAndroid terpusat di src/platform/android-native.js.
  const srcRoot = path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'assetsSource', 'src');
  const walkJs = (dir, out = []) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkJs(full, out);
      else if (entry.name.endsWith('.js')) out.push(full);
    }
    return out;
  };
  for (const jsFile of walkJs(srcRoot)) {
    const rel = path.relative(srcRoot, jsFile).replace(/\\/g, '/');
    if (rel === 'platform/android-native.js') continue;
    const codeOnly = fs.readFileSync(jsFile, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.strictEqual(
      /\bwindow\.RutinitasAndroid\b/.test(codeOnly),
      false,
      `${rel} tidak boleh mengakses window.RutinitasAndroid secara langsung; gunakan platform/android-native.js`
    );
  }
});


test('64b. Parity Web/PWA (.is-android-apk/.apk-only/#timerAlarmDesc/heading ALARM) dan CSS mono daftar aplikasi', () => {
  const repoRoot = path.resolve(__dirname, '..', '..', '..', '..','..');

  const webH = createAppHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    initialStorage: { [STORAGE_KEY]: { languageSelected: true, language: 'id' } }
  });
  assert.strictEqual(webH.document.documentElement.classList.contains('is-android-apk'), false);
  assert.strictEqual(webH.el('timerAlarmDesc').textContent, 'Berbunyi selama halaman aplikasi sedang terbuka di layar.');
  assert.strictEqual(webH.document.querySelector('[data-sys-cat="alerts"]').textContent, 'ALARM');
  assert.strictEqual(webH.el('openAppLauncherBtn').classList.contains('hidden'), true);
  webH.engine.dispatch({ type: 'SET_LANGUAGE', language: 'en' });
  assert.strictEqual(webH.el('timerAlarmDesc').textContent, 'Plays sound while the app is open on screen.');
  assert.strictEqual(webH.document.querySelector('[data-sys-cat="alerts"]').textContent, 'ALARM');

  const srcIndexHtml = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'assetsSource', 'src', 'index.html'), 'utf8');
  const settingsCss = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'assetsSource', 'src', 'styles', 'settings.css'), 'utf8');
  const homeCss = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'assetsSource', 'src', 'styles', 'home.css'), 'utf8');
  const modalsCss = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'assetsSource', 'src', 'styles', 'modals-nav.css'), 'utf8');
  assert.ok(settingsCss.includes('html:not(.is-android-apk) .apk-only'), 'settings.css harus menyembunyikan .apk-only pada non-APK');
  assert.ok(homeCss.includes('justify-content: space-between') && homeCss.includes('.app-launcher-btn'));
  assert.ok(/\.app-launcher-item\s*\{[\s\S]*?font-family:\s*var\(--font-mono\)/.test(modalsCss), '.app-launcher-item harus memakai var(--font-mono)');
  assert.ok(/class="sys-card-divider apk-only"/.test(srcIndexHtml));
  assert.ok(webH.el('tapFeedbackSelect').closest('.apk-only') !== null, 'Row #tapFeedbackSelect harus memiliki .apk-only');
  assert.ok(webH.el('openDeviceDateTimeSettingsBtn').closest('.apk-only') !== null, 'Row #openDeviceDateTimeSettingsBtn harus memiliki .apk-only');
  assert.ok(webH.el('toggleLockScreenSurfaceBtn').closest('.sys-sub-section.apk-only') !== null, 'Subsection Layar kunci harus memiliki .apk-only');
  assert.ok(webH.el('toggleNotificationSurfaceBtn').closest('.sys-sub-section.apk-only') !== null, 'Subsection Notifikasi harus memiliki .apk-only');
  assert.ok(webH.el('toggleLauncherModeBtn').closest('.sys-sub-section.apk-only') !== null, 'Subsection Mode Launcher harus memiliki .apk-only');

  const apkH = createAppHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    androidBridge: { isSystemDarkMode: () => false },
    initialStorage: { [STORAGE_KEY]: { languageSelected: true, language: 'id' } }
  });
  assert.strictEqual(apkH.document.documentElement.classList.contains('is-android-apk'), true);
  assert.strictEqual(apkH.el('timerAlarmDesc').textContent, 'Berbunyi walau layar mati atau pindah aplikasi.');
  assert.strictEqual(apkH.document.querySelector('[data-sys-cat="alerts"]').textContent, 'LAYAR KUNCI, NOTIFIKASI & ALARM');
  apkH.engine.dispatch({ type: 'SET_LANGUAGE', language: 'en' });
  assert.strictEqual(apkH.el('timerAlarmDesc').textContent, 'Plays even when the screen is off or in another app.');
  assert.strictEqual(apkH.document.querySelector('[data-sys-cat="alerts"]').textContent, 'LOCK SCREEN, NOTIFICATIONS & ALARM');
});

test('64c. Mode Launcher teks-saja (visibility, A-Z, cari, Enter, swipe, cache resume, Escape/__onAndroidHomeIntent)', () => {
  let launcherEnabled = false;
  let defaultHome = false;
  let openHomeSettingsCalls = 0;
  let getAppsCalls = 0;
  const launchedPkgs = [];
  let appsPayload = [
    { label: 'zeta Notes', pkg: 'com.example.zeta' },
    { label: 'Alpha Mail', pkg: 'com.example.alpha' },
    { label: 'browser Mini', pkg: 'com.example.browser' }
  ];
  const mockBridge = {
    isSystemDarkMode: () => false,
    isLauncherModeEnabled: () => launcherEnabled,
    setLauncherModeEnabled: (v) => { launcherEnabled = Boolean(v); },
    isDefaultHomeApp: () => defaultHome,
    openHomeLauncherSettings: () => { openHomeSettingsCalls += 1; },
    getInstalledAppsJson: () => { getAppsCalls += 1; return JSON.stringify(appsPayload); },
    launchApp: (pkg) => { launchedPkgs.push(pkg); }
  };
  const h = createAppHarness({
    fixedNowIso: '2026-11-16T05:00:00+07:00',
    androidBridge: mockBridge,
    initialStorage: { [STORAGE_KEY]: { languageSelected: true, language: 'id' } }
  });
  assert.strictEqual(h.el('openAppLauncherBtn').classList.contains('hidden'), true);

  const topFixed = h.document.querySelector('.shell-top-fixed');
  topFixed.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 120, clientY: 220 }] });
  topFixed.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 120, clientY: 110 }] });
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), true);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.click('toggleLauncherModeBtn');
  assert.strictEqual(launcherEnabled, true);
  assert.strictEqual(openHomeSettingsCalls, 1, 'Menyalakan Mode Launcher harus langsung membuka setelan layar utama');
  assert.strictEqual(h.el('openAppLauncherBtn').classList.contains('hidden'), true, 'Tidak boleh masuk status pseudo-launcher sebelum dipilih sebagai Home bawaan');
  assert.strictEqual(h.el('toggleLauncherModeBtn').classList.contains('selected'), false);
  h.click('openHomeSettingsBtn');
  assert.strictEqual(openHomeSettingsCalls, 2);

  // Android menetapkan Rutinitas sebagai Home bawaan -> toggle & tombol daftar aplikasi aktif saat resume
  defaultHome = true;
  h.window.__onAndroidAppResume();
  assert.strictEqual(h.el('toggleLauncherModeBtn').classList.contains('selected'), true);
  assert.strictEqual(h.el('openAppLauncherBtn').classList.contains('hidden'), false);

  h.click('openAppLauncherBtn');
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), false);
  assert.notStrictEqual(
    h.document.activeElement && h.document.activeElement.id,
    'appLauncherSearchInput',
    'openAppLauncher tidak boleh auto-focus agar keyboard IME tidak memicu adjustResize'
  );
  const items = h.el('appLauncherList').querySelectorAll('.app-launcher-item');
  assert.deepStrictEqual(items.map((b) => b.textContent), ['Alpha Mail', 'browser Mini', 'zeta Notes']);
  assert.ok(items.every((b) => b.querySelectorAll('img, svg').length === 0));

  const searchEl = h.el('appLauncherSearchInput');
  searchEl.value = 'bro';
  searchEl.dispatchEvent({ type: 'input', target: searchEl });
  const filteredItems = h.el('appLauncherList').querySelectorAll('.app-launcher-item');
  assert.deepStrictEqual(filteredItems.map((b) => b.dataset.pkg), ['com.example.browser']);
  assert.strictEqual(filteredItems[0], items[1], 'Filter daftar aplikasi harus memakai ulang node DOM yang sudah dibuat');
  searchEl.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.deepStrictEqual(launchedPkgs, ['com.example.browser']);
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), true);

  const callsBeforeResume = getAppsCalls;
  appsPayload = [{ label: 'Calendar', pkg: 'com.example.calendar' }];
  h.window.__onAndroidAppResume();
  topFixed.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 100, clientY: 200 }] });
  topFixed.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: 105, clientY: 110 }] });
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), false);
  assert.ok(getAppsCalls > callsBeforeResume);
  const resumedItems = h.el('appLauncherList').querySelectorAll('.app-launcher-item');
  assert.deepStrictEqual(resumedItems.map((b) => b.textContent), ['Calendar']);
  resumedItems[0].click();
  assert.deepStrictEqual(launchedPkgs, ['com.example.browser', 'com.example.calendar']);
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), true);

  h.click('openAppLauncherBtn');
  h.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), true);
  h.click('openAppLauncherBtn');
  h.el('appLauncherOverlay').dispatchEvent({ type: 'click', target: h.el('appLauncherOverlay') });
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), true);
  h.click('openAppLauncherBtn');
  h.click('closeAppLauncherBtn');
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), true);
  h.click('openAppLauncherBtn');
  h.window.__onAndroidHomeIntent();
  assert.strictEqual(h.el('appLauncherOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);

  // Mengganti launcher di setelan Android -> toggle & tombol daftar aplikasi otomatis nonaktif saat resume
  defaultHome = false;
  h.advanceMs(250);
  h.window.__onAndroidAppResume();
  assert.strictEqual(h.el('toggleLauncherModeBtn').classList.contains('selected'), false);
  assert.strictEqual(h.el('toggleLauncherModeBtn').getAttribute('aria-pressed'), 'false');
  assert.strictEqual(h.el('openAppLauncherBtn').classList.contains('hidden'), true);
});

test('64d. Kontrak native Launcher di AndroidManifest.xml, MainActivity.java, dan RutinitasJsBridge.java', () => {
  const repoRoot = path.resolve(__dirname, '..', '..', '..', '..', '..');
  const manifestSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.ok(manifestSrc.includes('<queries>') && manifestSrc.includes('android.intent.category.LAUNCHER'));
  assert.ok(manifestSrc.includes('android:launchMode="singleTask"'));
  assert.ok(manifestSrc.includes('com.rutinitas.hafiz.HomeLauncherAlias') && manifestSrc.includes('android:enabled="false"') && manifestSrc.includes('android.intent.category.HOME'));

  const mainActSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'MainActivity.java'), 'utf8');
  assert.ok(mainActSrc.includes('onNewIntent(') && mainActSrc.includes('window.__onAndroidHomeIntent'));
  assert.ok(mainActSrc.includes('isDefaultHomeApp()') && mainActSrc.includes('FLAG_ACTIVITY_NEW_TASK') && mainActSrc.includes('selfPkg.equals(pkg)'));
  assert.ok(mainActSrc.includes('cachedInstalledAppsJson') && mainActSrc.includes('packageChangeReceiver'), 'MainActivity harus men-cache daftar aplikasi launcher dan menyegarkan via packageChangeReceiver');
  assert.ok(mainActSrc.includes('cachedRingerNormal') && mainActSrc.includes('lastTapSoundMs') && mainActSrc.includes('lastTapHapticMs') && mainActSrc.includes('reinitTapSoundPoolAsync'), 'MainActivity harus men-cache status audio dan memulihkan SoundPool jika streamId == 0');

  const modalsCss = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'assetsSource', 'src', 'styles', 'modals-nav.css'), 'utf8');
  assert.ok(modalsCss.includes('transition-property: transform, background-color, border-color, color, opacity;'), 'modals-nav.css harus menjaga transisi taktil tanpa interpolasi box-shadow di Android WebView');

  const bridgeSrc = fs.readFileSync(path.join(repoRoot,'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'bridge', 'RutinitasJsBridge.java'), 'utf8');
  for (const fn of ['isLauncherModeEnabled', 'setLauncherModeEnabled', 'isDefaultHomeApp', 'openHomeLauncherSettings', 'getInstalledAppsJson', 'launchApp', 'setFavoriteAppsJson']) {
    assert.ok(bridgeSrc.includes(fn + '('), `RutinitasJsBridge.java harus mengekspos ${fn}`);
  }
});

test('96. [ARSITEKTUR BACKUP/RESTORE, FAVORIT, SHORTCUT & PENCARIAN NAMA] Verifikasi Menyeluruh', () => {
  const crypto = require('crypto');
  const nodeSha256 = (s) => crypto.createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');

  // 1. Parity SHA-256 lintas panjang blok & karakter UTF-8/Arab/emoji + raw slice zero double-escaping
  const baseH = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  for (const sample of [
    '',
    'a',
    'abc',
    'x'.repeat(55),
    'x'.repeat(56),
    'x'.repeat(63),
    'x'.repeat(64),
    'x'.repeat(65),
    'x'.repeat(119),
    'x'.repeat(120),
    'x'.repeat(128),
    'Khatam "Juz\\" {1} [2]" السورة 📖',
    JSON.stringify({ a: 'line1\nline2', b: '{not:"an obj"}', c: 'سورة الفاتحة' })
  ]) {
    assert.strictEqual(baseH.ctx.sha256Hex(sample), nodeSha256(sample), `SHA-256 mismatch for len=${sample.length}`);
  }

  const trickyState = baseH.ctx.normalizeState({
    ...baseH.ctx.createDefaultState(),
    hifzEnabled: true,
    language: 'en',
    languageSelected: true,
    phaseDay: 4,
    customRoutines: [{
      id: 'tricky_1',
      title: 'Read "Al-Kahf" {Pg. 293} [Fri] الكهف',
      protocol: 'Quote \\ backslash & braces }]}',
      anchor: { type: 'fixed', time: '09:00' },
      windowMins: 30,
      durationMins: 30,
      daysOfWeek: [5],
      enabled: true
    }]
  });
  const trickyEnv = baseH.ctx.buildFullBackupEnvelope({
    appState: trickyState,
    quranPrefs: { lastRead: { surah: 18, ayah: 1 }, lastTargetPage: 293, lastTargetRef: { surah: 18, ayah: 1 }, lastTargetKey: 'sabaq:1' },
    nativePrefs: {
      favoriteItems: ['com.example.mail', 'sc:0:com.android.chrome:web-quran'],
      lockScreenSurfaceEnabled: true,
      notificationSurfaceEnabled: false
    },
    appVersion: '1.2',
    savedAt: '2026-11-16T01:00:00.000Z'
  });
  assert.strictEqual(trickyEnv.sha256, nodeSha256(trickyEnv.storesJson));
  assert.strictEqual(baseH.ctx.verifyAndParseFullBackupEnvelope(trickyEnv.json, 'en').ok, true);

  // Pretty-printed envelope keeps identical raw "stores" slice hash and verifies cleanly
  const prettyStores = JSON.stringify(JSON.parse(trickyEnv.storesJson), null, 2);
  const prettyEnv = `{\n  "format": "rutinitas_backup",\n  "envelopeVersion": 1,\n  "schemaVersion": 10,\n  "appVersion": "1.2",\n  "savedAt": "2026-11-16T01:00:00.000Z",\n  "sha256": "${nodeSha256(prettyStores)}",\n  "stores": ${prettyStores}\n}`;
  assert.strictEqual(baseH.ctx.verifyAndParseFullBackupEnvelope(prettyEnv, 'en').ok, true);

  // Tamper & envelope rejection matrix (single-byte flip, format/version/sha/size/legacy/missing fields)
  const tamperedJson = trickyEnv.json.replace('"phaseDay":4', '"phaseDay":5');
  assert.strictEqual(baseH.ctx.verifyAndParseFullBackupEnvelope(tamperedJson, 'en').ok, false);
  const tamperedFavJson = trickyEnv.json.replace('com.example.mail', 'com.example.evil');
  assert.strictEqual(baseH.ctx.verifyAndParseFullBackupEnvelope(tamperedFavJson, 'en').ok, false);
  const badEnvelopes = [
    '',
    '   ',
    '{broken',
    '[]',
    JSON.stringify({ format: 'wrong', envelopeVersion: 1, schemaVersion: 10, sha256: trickyEnv.sha256, stores: trickyEnv.stores }),
    JSON.stringify({ format: 'rutinitas_backup', envelopeVersion: 2, schemaVersion: 10, sha256: trickyEnv.sha256, stores: trickyEnv.stores }),
    JSON.stringify({ format: 'rutinitas_backup', envelopeVersion: 1, schemaVersion: 9, sha256: trickyEnv.sha256, stores: trickyEnv.stores }),
    JSON.stringify({ format: 'rutinitas_backup', envelopeVersion: 1, schemaVersion: 10, sha256: 'abc', stores: trickyEnv.stores }),
    JSON.stringify({ format: 'rutinitas_backup', envelopeVersion: 1, schemaVersion: 10, sha256: '0'.repeat(64), stores: trickyEnv.stores }),
    JSON.stringify({ schemaVersion: 10, customRoutines: [] }),
    'x'.repeat(5 * 1024 * 1024 + 10)
  ];
  for (const bad of badEnvelopes) {
    assert.strictEqual(baseH.ctx.verifyAndParseFullBackupEnvelope(bad, 'en').ok, false, `Harus menolak envelope tidak valid: ${bad.slice(0, 80)}`);
  }

  // 2. Full upload round-trip with nativePrefs.favoriteItems, lockscreen, notification, quranPrefs & export callbacks
  const makeLauncherBridge = ({
    initialFavs = [],
    initialLock = false,
    initialNotif = true,
    nativeBackupJson = '',
    nativeMeta = { exists: false, resetActive: false, fileUsed: '', savedAt: '' },
    apps = [
      { id: 'app:com.example.zeta', kind: 'app', label: 'Zeta Notes', pkg: 'com.example.zeta' },
      { id: 'app:com.android.chrome', kind: 'app', label: 'Chrome', pkg: 'com.android.chrome' },
      { id: 'sc:0:com.android.chrome:web-quran', kind: 'shortcut', label: 'Quran Daily', pkg: 'com.android.chrome', shortcutId: 'web-quran', userSerial: 0 },
      { id: 'sc:0:com.android.chrome:web-news', kind: 'shortcut', label: 'News Feed', pkg: 'com.android.chrome', shortcutId: 'web-news', userSerial: 0 },
      { id: 'app:com.example.alpha', kind: 'app', label: 'Alpha Mail', pkg: 'com.example.alpha' }
    ]
  } = {}) => {
    let favs = initialFavs.slice();
    let lockOn = initialLock;
    let notifOn = initialNotif;
    let appsVer = 1;
    const calls = {
      setFavCalls: [],
      archiveImport: 0,
      archiveReset: 0,
      saveNativeCalls: [],
      saveJsonCalls: [],
      launchedApps: [],
      launchedShortcuts: [],
      unpinnedShortcuts: []
    };
    const bridge = {
      isSystemDarkMode: () => false,
      isLauncherModeEnabled: () => true,
      isDefaultHomeApp: () => true,
      getInstalledAppsJson: () => JSON.stringify(apps),
      getInstalledAppsVersion: () => appsVer,
      getFavoriteAppsJson: () => JSON.stringify(favs),
      toggleFavoriteApp: (k) => {
        const idx = favs.indexOf(k);
        if (idx >= 0) favs.splice(idx, 1);
        else favs.push(k);
        return JSON.stringify(favs);
      },
      setFavoriteAppsJson: (jsonArr) => {
        calls.setFavCalls.push(jsonArr);
        const parsed = JSON.parse(jsonArr || '[]');
        favs = Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : [];
        return JSON.stringify(favs);
      },
      isLockScreenSurfaceEnabled: () => lockOn,
      setLockScreenSurfaceEnabled: (v) => { lockOn = Boolean(v); },
      isNotificationSurfaceEnabled: () => notifOn,
      setNotificationSurfaceEnabled: (v) => { notifOn = Boolean(v); },
      getSurfaceStateSnapshotJson: () => JSON.stringify({
        lockScreen: lockOn,
        notification: notifOn,
        canPost: true,
        channelBlocked: false,
        canExact: true,
        launcherEnabled: true,
        isDefaultHome: true,
        audioWarning: '',
        appsVersion: appsVer
      }),
      launchApp: (pkg) => calls.launchedApps.push(pkg),
      launchShortcut: (pkg, scId, serial) => calls.launchedShortcuts.push({ pkg, scId, serial }),
      unpinShortcut: (pkg, scId, serial) => calls.unpinnedShortcuts.push({ pkg, scId, serial }),
      saveJson: (fileName, payload) => calls.saveJsonCalls.push({ fileName, payload }),
      saveNativeBackup: (storesJson, savedAtIso) => {
        calls.saveNativeCalls.push({ storesJson, savedAtIso });
        return 'queued';
      },
      loadNativeBackup: () => nativeBackupJson,
      getNativeBackupMeta: () => JSON.stringify(nativeMeta),
      archiveBeforeReset: () => { calls.archiveReset += 1; return 'ok'; },
      archiveSnapshotForImport: () => { calls.archiveImport += 1; return 'ok'; }
    };
    return {
      bridge,
      calls,
      getFavs: () => favs.slice(),
      getLock: () => lockOn,
      getNotif: () => notifOn,
      bumpAppsVer: () => { appsVer += 1; }
    };
  };

  const bUpload = makeLauncherBridge({ initialFavs: ['com.example.zeta'], initialLock: false, initialNotif: true });
  const hUpload = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    androidBridge: bUpload.bridge,
    initialStorage: { [STORAGE_KEY]: { schemaVersion: 10, languageSelected: true, language: 'id', completedDate: '2026-11-16' } }
  });

  // Upload envelope with favoriteItems (mixed app + shortcut, dupes & blanks) + nativePrefs + quranPrefs
  const uploadEnv = hUpload.ctx.buildFullBackupEnvelope({
    appState: {
      ...trickyState,
      completedDate: '2026-11-15',
      completedBlocksToday: ['primary_hifz'],
      primarySubStep: 2,
      manzilFailedToday: true,
      blockTimers: { primary_hifz_step_0: { startedAtMs: 123, durSecs: 1800 } },
      undoStack: [{ type: 'block', blockId: 'primary_hifz' }]
    },
    quranPrefs: { lastRead: { surah: 18, ayah: 10 }, lastTargetPage: 294, lastTargetRef: { surah: 18, ayah: 10 }, lastTargetKey: 'sabaq:18' },
    nativePrefs: {
      favoriteItems: ['  com.example.alpha  ', 'sc:0:com.android.chrome:web-quran', 'com.example.alpha', '   '],
      lockScreenSurfaceEnabled: true,
      notificationSurfaceEnabled: false
    }
  }).json;

  hUpload.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  const fiUpload = hUpload.el('importScheduleFileInput');
  fiUpload.files = [{ _text: uploadEnv }];
  fiUpload.dispatchEvent({ type: 'change', target: fiUpload });

  assert.strictEqual(bUpload.calls.archiveImport, 1, 'archiveSnapshotForImport harus dipanggil sebelum menimpa data');
  assert.deepStrictEqual(bUpload.getFavs(), ['com.example.alpha', 'sc:0:com.android.chrome:web-quran']);
  assert.strictEqual(bUpload.getLock(), true);
  assert.strictEqual(bUpload.getNotif(), false);
  assert.strictEqual(JSON.parse(hUpload.storageMap.get('rutinitas_quran_reader_v1')).lastTargetPage, 294);
  assert.strictEqual(hUpload.getState().completedDate, '2026-11-16');
  assert.deepStrictEqual(Array.from(hUpload.getState().completedBlocksToday), []);
  assert.deepStrictEqual(hUpload.getState().blockTimers, {});
  assert.deepStrictEqual(Array.from(hUpload.getState().undoStack), []);
  assert.strictEqual(hUpload.getState().manzilFailedToday, false);
  assert.strictEqual(hUpload.el('drawerFeedback').textContent, 'BACKUP RESTORED & VERIFIED');

  // Verify favorites pinned at top (shortcut pin must NOT pin Chrome itself or other Chrome shortcuts)
  hUpload.click('openAppLauncherBtn');
  let launcherBtns = hUpload.el('appLauncherList').querySelectorAll('.app-launcher-item');
  assert.deepStrictEqual(
    launcherBtns.map((b) => b.textContent),
    ['Alpha Mail', 'Quran Daily', 'Chrome', 'News Feed', 'Zeta Notes']
  );
  assert.strictEqual(launcherBtns[0].classList.contains('is-favorite'), true);
  assert.strictEqual(launcherBtns[1].classList.contains('is-favorite'), true);
  assert.strictEqual(launcherBtns[2].classList.contains('is-favorite'), false);
  assert.strictEqual(launcherBtns[3].classList.contains('is-favorite'), false);

  // Strict displayed-name search: package names and shortcut IDs must NOT match
  const searchInput = hUpload.el('appLauncherSearchInput');
  for (const pkgQuery of ['com.android', 'com.example', 'example.alpha', 'web-quran', 'sc:0:']) {
    searchInput.value = pkgQuery;
    searchInput.dispatchEvent({ type: 'input', target: searchInput });
    assert.strictEqual(
      hUpload.el('appLauncherList').querySelectorAll('.app-launcher-item').length,
      0,
      `Pencarian paket/ID "${pkgQuery}" tidak boleh cocok dengan nama tampil`
    );
  }
  searchInput.value = 'quran daily';
  searchInput.dispatchEvent({ type: 'input', target: searchInput });
  const qMatches = hUpload.el('appLauncherList').querySelectorAll('.app-launcher-item');
  assert.strictEqual(qMatches.length, 1);
  assert.strictEqual(qMatches[0].textContent, 'Quran Daily');
  qMatches[0].click();
  assert.strictEqual(bUpload.calls.launchedShortcuts.length, 1);
  assert.deepStrictEqual(bUpload.calls.launchedShortcuts[0], { pkg: 'com.android.chrome', scId: 'web-quran', serial: 0 });
  assert.strictEqual(bUpload.calls.launchedApps.length, 0);

  // Uploading an envelope with empty favoriteItems clears previously pinned favorites
  // Also verify pinning the Chrome app does NOT pin Chrome shortcuts
  const chromeOnlyFavEnv = hUpload.ctx.buildFullBackupEnvelope({
    appState: hUpload.getState(),
    nativePrefs: { favoriteItems: ['com.android.chrome'], lockScreenSurfaceEnabled: false, notificationSurfaceEnabled: true }
  }).json;
  fiUpload.files = [{ _text: chromeOnlyFavEnv }];
  fiUpload.dispatchEvent({ type: 'change', target: fiUpload });
  searchInput.value = '';
  searchInput.dispatchEvent({ type: 'input', target: searchInput });
  hUpload.click('openAppLauncherBtn');
  launcherBtns = hUpload.el('appLauncherList').querySelectorAll('.app-launcher-item');
  assert.deepStrictEqual(
    launcherBtns.map((b) => b.textContent),
    ['Chrome', 'Alpha Mail', 'News Feed', 'Quran Daily', 'Zeta Notes']
  );
  assert.strictEqual(launcherBtns[0].classList.contains('is-favorite'), true);
  assert.strictEqual(launcherBtns[2].classList.contains('is-favorite'), false);
  assert.strictEqual(launcherBtns[3].classList.contains('is-favorite'), false);

  const clearFavEnv = hUpload.ctx.buildFullBackupEnvelope({
    appState: hUpload.getState(),
    nativePrefs: { favoriteItems: [], lockScreenSurfaceEnabled: false, notificationSurfaceEnabled: true }
  }).json;
  fiUpload.files = [{ _text: clearFavEnv }];
  fiUpload.dispatchEvent({ type: 'change', target: fiUpload });
  assert.deepStrictEqual(bUpload.getFavs(), []);
  assert.strictEqual(bUpload.getLock(), false);
  assert.strictEqual(bUpload.getNotif(), true);

  // Android SAF export does NOT show premature toast and responds to __onAndroidExportResult
  hUpload.el('drawerFeedback').textContent = '';
  hUpload.click('exportScheduleBtn');
  assert.strictEqual(bUpload.calls.saveJsonCalls.length, 1);
  assert.strictEqual(hUpload.el('drawerFeedback').textContent, '');
  hUpload.window.__onAndroidExportResult('cancelled');
  assert.strictEqual(hUpload.el('drawerFeedback').textContent, 'EXPORT CANCELLED');
  hUpload.window.__onAndroidExportResult('failed');
  assert.strictEqual(hUpload.el('drawerFeedback').textContent, 'FAILED TO SAVE BACKUP');
  hUpload.window.__onAndroidExportResult('saved');
  assert.strictEqual(hUpload.el('drawerFeedback').textContent, 'BACKUP SAVED');

  // Flush backup dirty-check + archiveBeforeReset hook
  hUpload.window.__onAndroidFlushBackup();
  const flushCountAfterFirst = bUpload.calls.saveNativeCalls.length;
  hUpload.window.__onAndroidFlushBackup();
  assert.strictEqual(bUpload.calls.saveNativeCalls.length, flushCountAfterFirst, 'Flush berulang tanpa perubahan tidak boleh menulis ulang');
  hUpload.engine.resetState({});
  assert.strictEqual(bUpload.calls.archiveReset, 1, 'RESET_ENGINE_STATE harus memanggil archiveBeforeReset()');

  // 3. Startup Recovery Gate: Case A (WebView wiped -> restores appState + favoriteItems + surface prefs without TDZ error)
  const recoveryEnv = baseH.ctx.buildFullBackupEnvelope({
    appState: { ...baseH.ctx.createDefaultState(), hifzEnabled: true, languageSelected: true, language: 'en', phaseDay: 7 },
    quranPrefs: { lastRead: { surah: 2, ayah: 255 }, lastTargetPage: 42, lastTargetRef: { surah: 2, ayah: 255 }, lastTargetKey: 'manzil:42' },
    nativePrefs: { favoriteItems: ['sc:0:com.android.chrome:web-news', 'com.example.zeta'], lockScreenSurfaceEnabled: true, notificationSurfaceEnabled: false },
    savedAt: '2026-11-16T00:30:00.000Z'
  }).json;
  const bRec = makeLauncherBridge({
    nativeBackupJson: recoveryEnv,
    nativeMeta: { exists: true, resetActive: false, fileUsed: 'snapshot_latest.json', savedAt: '2026-11-16T00:30:00.000Z' }
  });
  const hRec = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00', androidBridge: bRec.bridge });
  assert.strictEqual(hRec.getState().phaseDay, 7);
  assert.strictEqual(hRec.getState().hifzEnabled, true);
  assert.deepStrictEqual(bRec.getFavs(), ['sc:0:com.android.chrome:web-news', 'com.example.zeta']);
  assert.strictEqual(bRec.getLock(), true);
  assert.strictEqual(bRec.getNotif(), false);
  assert.strictEqual(JSON.parse(hRec.storageMap.get('rutinitas_quran_reader_v1')).lastTargetPage, 42);
  hRec.click('openAppLauncherBtn');
  assert.deepStrictEqual(
    hRec.el('appLauncherList').querySelectorAll('.app-launcher-item').slice(0, 2).map((b) => b.textContent),
    ['News Feed', 'Zeta Notes']
  );

  // Case A with resetActive: true -> must NOT resurrect snapshot
  const bReset = makeLauncherBridge({
    nativeBackupJson: recoveryEnv,
    nativeMeta: { exists: false, resetActive: true, fileUsed: '', savedAt: '' }
  });
  const hReset = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00', androidBridge: bReset.bridge });
  assert.strictEqual(hReset.getState().phaseDay, 1);
  assert.strictEqual(hReset.getState().languageSelected, false);
  assert.deepStrictEqual(bReset.getFavs(), []);

  // Case A with corrupted snapshot -> must NOT crash or apply partial data
  const bCorrupt = makeLauncherBridge({
    nativeBackupJson: recoveryEnv.replace('"phaseDay":7', '"phaseDay":99'),
    nativeMeta: { exists: true, resetActive: false, fileUsed: 'snapshot_latest.json', savedAt: '2026-11-16T00:30:00.000Z' }
  });
  const hCorrupt = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00', androidBridge: bCorrupt.bridge });
  assert.strictEqual(hCorrupt.getState().phaseDay, 1);
  assert.deepStrictEqual(bCorrupt.getFavs(), []);

  // UI jargon check on storageEngineStatus
  hRec.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  const statusTxt = hRec.el('storageEngineStatus').textContent;
  for (const jargon of ['v10', 'localStorage', 'IndexedDB', 'window.name', 'content://', 'DOWNLOAD JSON']) {
    assert.strictEqual(statusTxt.includes(jargon), false, `storageEngineStatus tidak boleh memuat "${jargon}"`);
  }

  // 4. Native Android contracts for backup, shortcut pin routing, refresh race fix & favorites restore
  const repoRoot = path.resolve(__dirname, '..', '..', '..', '..', '..');
  const manifestSrc = fs.readFileSync(path.join(repoRoot, 'Rutinitas-Hafiz', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert.ok(manifestSrc.includes('android:allowBackup="true"'));
  assert.ok(manifestSrc.includes('android:fullBackupContent="@xml/backup_rules"'));
  assert.ok(manifestSrc.includes('android:dataExtractionRules="@xml/data_extraction_rules"'));
  assert.match(manifestSrc, /<action\s+android:name="android\.content\.pm\.action\.CONFIRM_PIN_SHORTCUT"\s*\/>\s*<category\s+android:name="android\.intent\.category\.DEFAULT"\s*\/>/);

  const backupRulesXml = fs.readFileSync(path.join(repoRoot, 'Rutinitas-Hafiz', 'app', 'src', 'main', 'res', 'xml', 'backup_rules.xml'), 'utf8');
  const dataExtractXml = fs.readFileSync(path.join(repoRoot, 'Rutinitas-Hafiz', 'app', 'src', 'main', 'res', 'xml', 'data_extraction_rules.xml'), 'utf8');
  for (const xml of [backupRulesXml, dataExtractXml]) {
    assert.ok(xml.includes('rutinitas_backups') && xml.includes('routine_surfaces.xml'));
    assert.strictEqual(xml.includes('rutinitas_backups_staging'), false);
    assert.strictEqual(xml.includes('routine_alarms'), false);
  }

  const backupMgrSrc = fs.readFileSync(path.join(repoRoot, 'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'backup', 'NativeBackupManager.java'), 'utf8');
  for (const sym of ['saveSnapshotAsync', 'loadBestSnapshot', 'getMetadataJson', 'archiveBeforeReset', 'archiveSnapshotForImport', 'shutdownGracefully', 'extractRawJsonObjectField', 'sha256Hex', 'isDegradedOverwriteLocked', 'FILE_PREV', 'FILE_DAILY', 'FILE_PRE_RESET', 'FILE_RESET_MARKER']) {
    assert.ok(backupMgrSrc.includes(sym), `NativeBackupManager.java harus memuat ${sym}`);
  }

  const mainActSrc = fs.readFileSync(path.join(repoRoot, 'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'MainActivity.java'), 'utf8');
  for (const sym of ['volatile String pendingBackupJson', 'pendingAppsRefresh', 'becameDefaultHome', 'awaitingHomePickerResult', 'lostDefaultHome', 'if (req.accept())', 'setFavoriteAppsJson(', 'addPinnedShortcutsToEntries(', 'onStop(', 'window.__onAndroidFlushBackup', 'window.__onAndroidExportResult']) {
    assert.ok(mainActSrc.includes(sym), `MainActivity.java harus memuat ${sym}`);
  }

  const jsBridgeSrc = fs.readFileSync(path.join(repoRoot, 'Rutinitas-Hafiz', 'app', 'src', 'main', 'java', 'com', 'rutinitas', 'hafiz', 'bridge', 'RutinitasJsBridge.java'), 'utf8');
  for (const sym of ['saveNativeBackup(', 'loadNativeBackup(', 'getNativeBackupMeta(', 'archiveBeforeReset(', 'archiveSnapshotForImport(', 'launchShortcut(', 'unpinShortcut(', 'setFavoriteAppsJson(']) {
    assert.ok(jsBridgeSrc.includes(sym), `RutinitasJsBridge.java harus memuat ${sym}`);
  }
  assert.match(jsBridgeSrc, /setLockScreenSurfaceEnabled\(boolean z\)\s*\{\s*this\.a\.getSurfacePrefs\(\)\.edit\(\)\.putBoolean\("lockscreen_enabled", z\)\.apply\(\);/);
  assert.match(jsBridgeSrc, /setNotificationSurfaceEnabled\(boolean z\)\s*\{\s*this\.a\.getSurfacePrefs\(\)\.edit\(\)\.putBoolean\("notification_enabled", z\)\.apply\(\);/);
});

/*test('65. (masukkan test sebelum test ini, test ini terlama) Fuzzer properti multi-hari (50.000 langkah acak x konservasi ketat Manzil/Sabqi/Unmemorized + lompat mundur + parsial + targetJuz + range shrink + mode + undo + resetToday + rollover 7 hari + reload + round-trip)', () => {
  let seed = 0x5EED2026;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
  const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

  let h = createHifzHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });
  const profs = ['profile_1', 'profile_2', 'profile_3'];
  const modes = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
  const targetJuzChoices = [0, 1, 2, 5, 8, 29, 30];
  const pSrcs = ['manual', 'gps'];
  const priors = [[], [30], [29, 30], [1, 2, 3, 4, 5, 6, 7, 8]];

  const pageAyahLinePrefix = new Array(605).fill(0);
  for (let pg = 1; pg <= 604; pg += 1) {
    const b = h.ctx.getPageLineBounds(pg);
    pageAyahLinePrefix[pg] = pageAyahLinePrefix[pg - 1] + (b.totalLines - b.firstAyahLine + 1);
  }

  const countPhysicalLines = (gS, gE) => {
    const p1 = h.ctx.fromGlobalLineIndex(gS);
    const p2 = h.ctx.fromGlobalLineIndex(gE);
    if (p1.page === p2.page) return p2.line - p1.line + 1;
    const b1 = h.ctx.getPageLineBounds(p1.page);
    const b2 = h.ctx.getPageLineBounds(p2.page);
    return (b1.totalLines - p1.line + 1)
      + (pageAyahLinePrefix[p2.page - 1] - pageAyahLinePrefix[p1.page])
      + (p2.line - b2.firstAyahLine + 1);
  };

  const assertStrictConservation = (step) => {
    const st = h.getState();
    const tr = st.targetRange;
    const fr = h.ctx.deriveActiveFrontier(st);
    const units = Array.isArray(st.memorizedUnits) ? st.memorizedUnits : [];

    // 1. Structural & non-overlap checks across all memorizedUnits
    let prevLineEnd = -1;
    let prevAyahEnd = -1;
    for (const u of units) {
      if (u.kind === 'line') {
        assert.ok(u.startLineIdx > prevLineEnd, `Step ${step}: overlap/out-of-order line unit`);
        prevLineEnd = u.endLineIdx;
      } else {
        assert.ok(u.startCum > prevAyahEnd, `Step ${step}: overlap/out-of-order ayah unit`);
        prevAyahEnd = u.endCum;
      }
    }

    // 2. Projected Manzil ∩ Sabqi === ∅ (full pages, partial physical lines, partial ayahs)
    const gradSet = new Set(h.ctx.getGraduatedFullPages(st));
    const sabqiUnits = h.ctx.getSabqiUnits(st, tr);
    const sabqiPageSet = h.ctx.getSabqiCoveredPageSet(units, tr);
    const partials = h.ctx.getAllPartialPageSpans(st);

    for (const gp of gradSet) {
      assert.strictEqual(sabqiPageSet.has(gp), false, `Step ${step}: full page ${gp} in both Manzil and Sabqi`);
    }
    // 2b. Verify all 'sabqi' units stay strictly inside targetRange & no partial single-page unit falsely claims unitMode === 'one_page'
    assert.strictEqual(
      units.filter((u) => u.status === 'sabqi').length,
      h.ctx.getSabqiUnits(units, tr).length,
      `Step ${step}: out-of-range sabqi unit leaked outside targetRange`
    );
    for (const u of units) {
      if (u.kind === 'line') {
        const p1 = h.ctx.fromGlobalLineIndex(u.startLineIdx);
        const p2 = h.ctx.fromGlobalLineIndex(u.endLineIdx);
        if (p1.page === p2.page && u.unitMode === 'one_page') {
          const sb = h.ctx.getPageLineBounds(p1.page);
          assert.ok(p1.line <= sb.firstAyahLine && p2.line >= sb.totalLines,
            `Step ${step}: partial single-page unit (${p1.page} ${p1.line}-${p2.line}) mislabeled one_page`);
        }
      }
    }

    const scopeStartCum = st.sabaqMode === 'ayah'
      ? h.ctx.getCumulativeAyahIndex(tr.startSurah, tr.startAyah)
      : h.sandbox.MUSHAF_PAGE_START_CUM[tr.startPage];
    const scopeEndCum = st.sabaqMode === 'ayah'
      ? h.ctx.getCumulativeAyahIndex(tr.endSurah, tr.endAyah)
      : h.sandbox.MUSHAF_PAGE_START_CUM[tr.endPage + 1] - 1;
    const totalAyahScope = scopeEndCum - scopeStartCum + 1;

    for (const ps of partials) {
      assert.strictEqual(gradSet.has(ps.page), false, `Step ${step}: page ${ps.page} in both full Manzil and partial Manzil`);
      const sabOnPg = sabqiUnits.filter((su) => {
        const sp = h.ctx.getSabqiUnitPageSpan(su);
        return sp.startPage <= ps.page && ps.page <= sp.endPage;
      });
      if (ps.from && ps.to) {
        const psS = h.ctx.getCumulativeAyahIndex(ps.from.s, ps.from.a);
        const psE = h.ctx.getCumulativeAyahIndex(ps.to.s, ps.to.a);
        for (const su of sabOnPg) {
          for (const [srS, srE] of h.ctx.getUnitCoveredAyahRanges(su, scopeStartCum, scopeEndCum)) {
            assert.strictEqual(psS <= srE && srS <= psE, false,
              `Step ${step}: partial ayah page ${ps.page} overlaps Sabqi`);
          }
        }
      } else {
        const psSL = h.ctx.getPartialStartLine(ps);
        const psEL = h.ctx.getPartialEndLine(ps);
        const psLineUnit = h.ctx.normalizeMemorizedUnit({
          kind: 'line',
          startLineIdx: h.ctx.toGlobalLineIndex(ps.page, psSL),
          endLineIdx: h.ctx.toGlobalLineIndex(ps.page, psEL),
          status: 'manzil',
          sabqiPasses: 7
        });
        const psWholeAyahs = psLineUnit ? h.ctx.getUnitCoveredAyahRanges(psLineUnit, scopeStartCum, scopeEndCum) : [];
        for (const su of sabOnPg) {
          if (su.kind === 'line') {
            const sr = (su.unitMode === 'one_page' || su.unitMode === 'multi_page')
              ? { startLine: 1, endLine: h.ctx.getPageLineBounds(ps.page).totalLines }
              : h.ctx.getSabqiUnitLineRange(su);
            assert.strictEqual(psSL <= sr.endLine && sr.startLine <= psEL, false,
              `Step ${step}: partial physical lines page ${ps.page} (${psSL}-${psEL}) overlap Sabqi (${sr.startLine}-${sr.endLine})`);
          } else {
            for (const [psS, psE] of psWholeAyahs) {
              for (const [srS, srE] of h.ctx.getUnitCoveredAyahRanges(su, scopeStartCum, scopeEndCum)) {
                assert.strictEqual(psS <= srE && srS <= psE, false,
                  `Step ${step}: partial line page ${ps.page} overlaps ayah Sabqi in ayah space`);
              }
            }
          }
        }
      }
    }

    // 3. Exact Ayah Conservation inside TotalTargetScope: Manzil ∩ Sabqi === ∅ & Manzil ∪ Sabqi ∪ Unmemorized === TotalTargetScope
    const rawManzilAyahs = [];
    const rawSabqiAyahs = [];
    for (const u of units) {
      for (const [s, e] of h.ctx.getUnitCoveredAyahRanges(u, scopeStartCum, scopeEndCum)) {
        if (u.status === 'manzil') rawManzilAyahs.push([s, e]);
        else rawSabqiAyahs.push([s, e]);
      }
    }
    const countDisjoint = (pairs) => {
      pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      let total = 0;
      for (let i = 0; i < pairs.length; i += 1) {
        if (i > 0) assert.ok(pairs[i][0] > pairs[i - 1][1], `Step ${step}: duplicated ayah range`);
        total += (pairs[i][1] - pairs[i][0] + 1);
      }
      return total;
    };
    countDisjoint(rawManzilAyahs);
    countDisjoint(rawSabqiAyahs);

    const manzilMergedAyahs = h.ctx.getMergedCoveredAyahRangesForUnits(
      units.filter((u) => u.status === 'manzil'), scopeStartCum, scopeEndCum
    );
    const sabqiMergedAyahs = h.ctx.getMergedCoveredAyahRangesForUnits(
      units.filter((u) => u.status === 'sabqi'), scopeStartCum, scopeEndCum
    );
    let mi = 0;
    let si = 0;
    while (mi < manzilMergedAyahs.length && si < sabqiMergedAyahs.length) {
      const m = manzilMergedAyahs[mi];
      const s = sabqiMergedAyahs[si];
      assert.strictEqual(m[0] <= s[1] && s[0] <= m[1], false, `Step ${step}: Manzil ∩ Sabqi != ∅ in ayah space`);
      if (m[1] < s[1]) mi += 1;
      else si += 1;
    }
    const manzilAyahCount = manzilMergedAyahs.reduce((sum, [s, e]) => sum + (e - s + 1), 0);
    const sabqiAyahCount = sabqiMergedAyahs.reduce((sum, [s, e]) => sum + (e - s + 1), 0);

    const mergedAyahs = h.ctx.getMergedCoveredAyahRangesForUnits(units, scopeStartCum, scopeEndCum);
    assert.ok(mergedAyahs.length <= 1, `Step ${step}: interior ayah gap detected in TotalTargetScope`);
    if (mergedAyahs.length === 1) {
      assert.strictEqual(mergedAyahs[0][0], scopeStartCum, `Step ${step}: missing ayah prefix at start of TotalTargetScope`);
    }
    const unmemorizedAyahCount = totalAyahScope - (manzilAyahCount + sabqiAyahCount);
    assert.ok(unmemorizedAyahCount >= 0);
    assert.strictEqual(manzilAyahCount + sabqiAyahCount + unmemorizedAyahCount, totalAyahScope);

    // 4. Exact Physical-Line Conservation inside TotalTargetScope: zero lost or duplicated lines
    const totalLineScope = pageAyahLinePrefix[tr.endPage] - pageAyahLinePrefix[tr.startPage - 1];
    const lineKindPairs = [];
    for (const u of units) {
      for (const [s, e] of h.ctx.getUnitCoveredLineRanges(u, tr.startPage, tr.endPage)) {
        if (u.kind === 'line') lineKindPairs.push([s, e]);
      }
    }
    lineKindPairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let i = 1; i < lineKindPairs.length; i += 1) {
      assert.ok(lineKindPairs[i][0] > lineKindPairs[i - 1][1], `Step ${step}: duplicated physical line in line units`);
    }
    const mergedLines = h.ctx.getMergedCoveredLineRangesForUnits(units, tr.startPage, tr.endPage);
    assert.ok(mergedLines.length <= 1, `Step ${step}: interior physical-line gap detected in TotalTargetScope`);
    const coveredLineCount = mergedLines.length === 1 ? countPhysicalLines(mergedLines[0][0], mergedLines[0][1]) : 0;
    const unmemorizedLineCount = totalLineScope - coveredLineCount;
    assert.ok(coveredLineCount >= 0 && unmemorizedLineCount >= 0);
    assert.strictEqual(coveredLineCount + unmemorizedLineCount, totalLineScope);
  };

  for (let step = 0; step < 50000; step += 1) {
    const r = rand();
    if (r < 0.03) {
      h.advanceMs(randInt(1, 7) * 86400000);
      h.tick();
    } else if (r < 0.22) {
      h.advanceMs(randInt(15, 180) * 60 * 1000);
    } else if (r < 0.44) {
      if (!h.el('dawnStepChoiceGroup').classList.contains('hidden')) {
        if (!h.el('dawnSpanNextBtn').classList.contains('hidden')) h.click('dawnSpanNextBtn');
        else if (rand() < 0.8 || h.el('dawnStepRepeatBtn').classList.contains('hidden')) h.click('dawnStepPassBtn');
        else h.click('dawnStepRepeatBtn');
      } else if (!h.el('primaryInlineNextBtn').classList.contains('hidden')) {
        h.click('primaryInlineNextBtn');
      } else {
        const btn = h.el('primaryActionBtn');
        if (!btn.classList.contains('hidden') && !btn.disabled) h.click('primaryActionBtn');
      }
    } else if (r < 0.56) {
      if (!h.el('gateActionGroup').classList.contains('hidden')) {
        if (rand() < 0.72 || h.el('gateFailBtn').classList.contains('hidden')) h.click('gatePassBtn');
        else h.click('gateFailBtn');
      } else if (h.engine.getSelection(h.now()).block.id === 'presleep_gate'
          && !h.el('primaryActionBtn').classList.contains('hidden')
          && !h.el('primaryActionBtn').disabled) {
        h.click('primaryActionBtn');
      }
    } else if (r < 0.64) {
      if (!h.el('undoBtn').classList.contains('hidden')) h.click('undoBtn');
    } else if (r < 0.90) {
      const sub = rand();
      if (sub < 0.14) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
        h.setInput('selRoutineProfile', profs[randInt(0, 2)]);
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.28) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        if ((rand() < 0.5) !== h.getState().sabaqFrozen) h.click('sabaqFreezeToggleBtn');
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.44) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        const nextJuz = targetJuzChoices[randInt(0, targetJuzChoices.length - 1)];
        h.setInput('selSabaqTargetJuz', String(nextJuz));
        if (!h.el('confirmJuzSwitchOverlay').classList.contains('hidden')) {
          h.click(rand() < 0.75 ? 'confirmJuzSwitchOkBtn' : 'confirmJuzSwitchCancelBtn');
        }
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.56) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        h.click('priorJuzClearAllBtn');
        for (const j of priors[randInt(0, priors.length - 1)]) h.click(`priorJuzCheckbox_${j}`);
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.72) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        const nextMode = modes[randInt(0, modes.length - 1)];
        h.setInput('selSabaqMode', nextMode);
        if (nextMode === 'multi_page') h.setInput('inpSabaqPagesPerDay', String(randInt(1, 3)));
        else if (nextMode === 'ayah') h.setInput('inpSabaqAyahsPerDay', String(randInt(1, 15)));
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.86) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        const curSt = h.getState();
        const curTr = curSt.targetRange;
        const curFr = h.ctx.deriveActiveFrontier(curSt);
        if (rand() < 0.25 && curTr.endPage > curTr.startPage + 2) {
          if (curFr.mode !== 'ayah') {
            if (rand() < 0.5) {
              h.setInput('inpSabaqRangeStart', String(randInt(curTr.startPage, Math.min(curTr.endPage, curFr.currentPage))));
            } else {
              h.setInput('inpSabaqRangeEnd', String(randInt(Math.max(curTr.startPage, curFr.currentPage - 2), curTr.endPage)));
            }
          } else if (curTr.endSurah > curFr.surahNum) {
            h.setInput('selSabaqEndSurah', String(randInt(curFr.surahNum, curTr.endSurah)));
          } else if (curTr.endAyah > curFr.startAyah) {
            h.setInput('inpSabaqEndAyah', String(randInt(curFr.startAyah, curTr.endAyah)));
          }
        } else if (!curFr.sabaqCompleted && !curFr.targetCompleted) {
          if (curFr.mode === 'quarter_page' && curFr.subSlot > 0 && (curFr.currentPage === curTr.startPage || rand() < 0.4)) {
            h.setInput('selSabaqQuarterSlot', String(randInt(0, curFr.subSlot - 1)));
          } else if (curFr.mode === 'half_page' && curFr.subSlot > 0 && (curFr.currentPage === curTr.startPage || rand() < 0.4)) {
            h.clickSelector('#sabaqHalfSlotRow .sslot-opt', (b) => b.getAttribute('data-sslot') === '0');
          } else if (curFr.mode !== 'ayah' && curFr.currentPage > curTr.startPage) {
            h.setInput('inpSabaqPage', String(randInt(curTr.startPage, curFr.currentPage - 1)));
          } else if (curFr.mode === 'ayah' && curFr.currentPage > curTr.startPage) {
            h.setInput('inpSabaqApproxPage', String(randInt(curTr.startPage, curFr.currentPage - 1)));
          } else if (curFr.mode === 'ayah' && curFr.startAyah > curTr.startAyah) {
            h.setInput('inpSabaqStartAyah', String(randInt(curTr.startAyah, curFr.startAyah - 1)));
          } else if (curFr.mode === 'ayah' && curFr.surahNum > curTr.startSurah + (curTr.startAyah > 1 ? 1 : 0)) {
            h.setInput('selSabaqSurah', String(randInt(curTr.startSurah + (curTr.startAyah > 1 ? 1 : 0), curFr.surahNum - 1)));
          }
        }
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.93) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
        h.setInput('selPrayerSource', pSrcs[randInt(0, 1)]);
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else {
        if (h.getState().customRoutines.length < 3 || rand() < 0.5) {
          h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
          if (h.getState().customRoutines.length < 4) {
            h.click('openUnifiedBlockEditorBtn');
            h.setInput('inpUnifiedTitle', `Fuzz ${step}`);
            h.setInput('inpUnifiedFixedTime', `${String(randInt(7, 20)).padStart(2, '0')}:00`);
            h.setInput('inpUnifiedWindowMins', String(randInt(15, 60)));
            h.setInput('inpUnifiedTimerMins', '15');
            h.click('saveUnifiedBlockBtn');
          }
        } else {
          h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
          h.click('resetTodayBtn');
        }
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      }
    } else if (r < 0.98) {
      if (!h.el('resetTimerBtn').classList.contains('hidden')) h.click('resetTimerBtn');
      else h.tick();
    } else {
      h.window.dispatchEvent({ type: 'pagehide' });
    }
    if (step > 0 && step % 500 === 0) {
      const bnd = h.ctx.buildExportBundle(h.getState(), h.ctx.getActiveLVPace(h.getState()));
      const bndCheck = h.ctx.validateAndParseBundle(bnd);
      assert.strictEqual(bndCheck.ok, true, `Step ${step}: export validation failed -> ${bndCheck.errors && bndCheck.errors.join('; ')}`);
    }
    if (step > 0 && step % 1000 === 0) h = h.reload();

    const st = h.getState();
    const fr = h.ctx.deriveActiveFrontier(st);
    const sab = h.ctx.getSabqiUnits(st);
    assert.strictEqual(st.schemaVersion, 10);
    assert.ok(st.hifzPhase === 'low' || st.hifzPhase === 'high');
    assert.ok(Number.isInteger(st.phaseDay) && st.phaseDay >= 1);
    assert.ok(st.primarySubStep >= 0 && st.primarySubStep <= 2);
    assert.ok(sab.length <= 7);
    assert.ok(st.undoStack.length <= 30);
    assert.ok(st.targetRange.startPage >= 1 && st.targetRange.endPage <= 604 && st.targetRange.startPage <= st.targetRange.endPage);
    assert.ok(fr.currentPage >= st.targetRange.startPage && fr.currentPage <= st.targetRange.endPage);
    assert.ok(fr.surahNum >= 1 && fr.surahNum <= 114 && fr.startAyah >= 1 && fr.startAyah <= h.ctx.getSurahByNumber(fr.surahNum).ayahs);

    assertStrictConservation(step);

    const sel = h.engine.getSelection(h.now());
    assert.ok(sel && sel.block && Number.isFinite(sel.targetSecs) && sel.targetSecs >= 0);
  }
});*/

// ===========================================================================
// RUNNER
// ===========================================================================

function getTestId(name, idx) {
  const m = String(name || '').match(/^(\d+[a-zA-Z]*)\./);
  return m ? m[1].replace(/^0+(?=\d)/, '') : String(idx + 1);
}

function wrapCommaList(prefix, contIndent, items, maxWidth) {
  if (items.length === 0) return [`${prefix}(none)`];
  const lines = [];
  let line = prefix;
  for (let i = 0; i < items.length; i += 1) {
    const part = i < items.length - 1 ? `${items[i]}, ` : items[i];
    if (line !== prefix && line !== contIndent && (line.length + part.trimEnd().length) > maxWidth) {
      lines.push(line.trimEnd());
      line = contIndent + part;
    } else {
      line += part;
    }
  }
  if (line.trim().length > 0) lines.push(line.trimEnd());
  return lines;
}

function countPhysicalRows(lines, cols) {
  const width = Math.max(1, cols || 80);
  return lines.reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / width)), 0);
}

if (!isMainThread && workerData && workerData.isTestWorker) {
  parentPort.on('message', async (msg) => {
    if (msg.type === 'close') {
      parentPort.close();
      return;
    }
    if (msg.type !== 'run') return;
    const t = tests[msg.idx];
    try {
      await t.fn();
      parentPort.postMessage({ type: 'pass', idx: msg.idx });
    } catch (err) {
      parentPort.postMessage({
        type: 'fail',
        idx: msg.idx,
        name: t.name,
        error: err && err.stack ? err.stack : String(err)
      });
    }
  });
} else {
  (async () => {
    const isTTY = Boolean(process.stdout.isTTY);
    const defaultJobs = typeof os.availableParallelism === 'function'
      ? os.availableParallelism()
      : Math.max(1, (os.cpus() || []).length);
    const envJobs = Number.parseInt(process.env.TEST_JOBS || '', 10);
    const workerCount = Math.max(
      1,
      Math.min(
        Number.isFinite(envJobs) && envJobs > 0 ? envJobs : Math.min(defaultJobs, 4),
        Math.max(1, tests.length)
      )
    );

    let nextPtr = 0;
    let doneCount = 0;
    let failedCount = 0;
    let failHeaderPrinted = false;
    let finished = false;
    let lastLiveLines = [];
    let activeSingleIdx = null;

    const passIndices = [];
    const failures = [];
    const activeByWorker = new Map();

    const clearLive = () => {
      if (!isTTY || lastLiveLines.length === 0) return;
      const rows = countPhysicalRows(lastLiveLines, process.stdout.columns);
      process.stdout.write(`\x1b[${rows}A\r\x1b[J`);
      lastLiveLines = [];
    };

    const renderLive = () => {
      if (!isTTY) return;
      clearLive();
      const maxWidth = Math.max(20, (process.stdout.columns || 80) - 1);
      const passIds = passIndices
        .slice()
        .sort((a, b) => a - b)
        .map((idx) => getTestId(tests[idx].name, idx));
      const runningIndices = workerCount === 1
        ? (activeSingleIdx !== null ? [activeSingleIdx] : [])
        : Array.from(activeByWorker.values()).sort((a, b) => a - b);
      const runningIds = runningIndices.map((idx) => getTestId(tests[idx].name, idx));

      const lines = [
        ...wrapCommaList('pass: ', '      ', passIds, maxWidth),
        ...wrapCommaList(
          `running (${doneCount}/${tests.length}, ${failedCount} fail): `,
          '  ',
          runningIds,
          maxWidth
        )
      ];
      process.stdout.write(`${lines.join('\n')}\n`);
      lastLiveLines = lines;
    };

    const recordResult = (res) => {
      doneCount += 1;
      if (res.type === 'pass') {
        passIndices.push(res.idx);
        return;
      }
      failedCount += 1;
      failures.push(res);
      if (isTTY) {
        clearLive();
        if (!failHeaderPrinted) {
          process.stdout.write('fail:\n\n');
          failHeaderPrinted = true;
        }
        process.stdout.write(`FAIL  ${res.name}\n${res.error}\n\n`);
      }
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      const passIds = passIndices
        .slice()
        .sort((a, b) => a - b)
        .map((idx) => getTestId(tests[idx].name, idx));

      if (isTTY) {
        clearLive();
        const maxWidth = Math.max(20, (process.stdout.columns || 80) - 1);
        process.stdout.write(`${wrapCommaList('pass: ', '      ', passIds, maxWidth).join('\n')}\n`);
      } else {
        process.stdout.write(`pass: ${passIds.join(', ') || '(none)'}\n`);
        if (failures.length > 0) {
          process.stdout.write('\nfail:\n\n');
          for (const f of failures) {
            process.stdout.write(`FAIL  ${f.name}\n${f.error}\n\n`);
          }
        }
      }

      console.log(`\nRingkasan Pengujian Terpadu Rutinitas: ${passIds.length}/${tests.length} LULUS, ${failedCount} GAGAL.`);
      process.exitCode = failedCount > 0 ? 1 : 0;
    };

    if (tests.length === 0) {
      finish();
      return;
    }

    if (workerCount === 1) {
      for (let idx = 0; idx < tests.length; idx += 1) {
        activeSingleIdx = idx;
        if (isTTY) renderLive();
        try {
          await tests[idx].fn();
          recordResult({ type: 'pass', idx });
        } catch (err) {
          recordResult({
            type: 'fail',
            idx,
            name: tests[idx].name,
            error: err && err.stack ? err.stack : String(err)
          });
        }
      }
      activeSingleIdx = null;
      finish();
      return;
    }

    const assignNext = (worker) => {
      if (nextPtr >= tests.length) {
        activeByWorker.delete(worker);
        worker.postMessage({ type: 'close' });
        return;
      }
      const idx = nextPtr++;
      activeByWorker.set(worker, idx);
      worker.postMessage({ type: 'run', idx });
    };

    const spawnWorker = () => {
      const worker = new Worker(__filename, {
        argv: process.argv.slice(2),
        workerData: { isTestWorker: true }
      });

      const handleWorkerCrash = (errMsg) => {
        if (!activeByWorker.has(worker)) return;
        const idx = activeByWorker.get(worker);
        activeByWorker.delete(worker);
        recordResult({
          type: 'fail',
          idx,
          name: tests[idx].name,
          error: errMsg
        });
        if (doneCount === tests.length) {
          finish();
          return;
        }
        if (nextPtr < tests.length) spawnWorker();
        if (isTTY) renderLive();
      };

      worker.on('message', (msg) => {
        activeByWorker.delete(worker);
        recordResult(msg);
        if (doneCount === tests.length) {
          worker.postMessage({ type: 'close' });
          finish();
          return;
        }
        assignNext(worker);
        if (isTTY) renderLive();
      });

      worker.on('error', (err) => {
        handleWorkerCrash(err && err.stack ? err.stack : String(err));
      });

      worker.on('exit', (code) => {
        if (activeByWorker.has(worker)) {
          handleWorkerCrash(`Worker exited unexpectedly with code ${code}`);
        }
      });

      assignNext(worker);
    };

    for (let i = 0; i < workerCount; i += 1) spawnWorker();
    if (isTTY) renderLive();
  })();
}